// Networking for Song Quiz Buzzer.
// The host's TV browser runs the game. Phones talk to it through free public MQTT relays over
// secure WebSockets (no accounts, works on Wi-Fi or cellular). The host listens on every relay
// at once; each phone uses the first relay that answers.
// Add ?local=1 to every URL to use a same-browser BroadcastChannel instead (for testing).
(function () {
  const LOCAL = new URLSearchParams(location.search).get('local') === '1';
  const BROKERS = [
    'wss://broker.emqx.io:8084/mqtt',
    'wss://broker.hivemq.com:8884/mqtt',
    'wss://test.mosquitto.org:8081/mqtt',
  ];
  const topicBase = (code) => 'songquizbuzzer/v2/' + code;
  const rid = () => Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
  const enc = (o) => JSON.stringify(o);
  const dec = (b) => { try { return JSON.parse(typeof b === 'string' ? b : new TextDecoder().decode(b)); } catch (_) { return null; } };

  // ---------- host side ----------
  function createHost(code, h) {
    // h: { onReady(), onMessage(cid, msg), onOpen(cid), onClose(cid), onError(kind, err) }
    const T = topicBase(code);
    if (LOCAL) {
      const ch = new BroadcastChannel('sqb-' + code);
      const conns = new Set();
      ch.onmessage = (e) => {
        const d = e.data || {};
        if (d.to !== 'host') return;
        if (d.kind === 'probe') { ch.postMessage({ from: 'host', to: d.from, kind: 'probeAck' }); if (!conns.has(d.from)) { conns.add(d.from); h.onOpen && h.onOpen(d.from); } return; }
        if (d.msg) h.onMessage(d.from, d.msg);
      };
      setTimeout(() => h.onReady && h.onReady(), 0);
      return {
        send(cid, msg) { ch.postMessage({ from: 'host', to: cid, msg }); },
        broadcast(msg) { ch.postMessage({ from: 'host', to: '*', msg }); },
        destroy() { ch.close(); },
      };
    }

    const clients = []; // one per broker
    const route = new Map(); // cid -> broker client that cid talks through
    let readyFired = false, anyUp = false;
    BROKERS.forEach((url) => {
      const c = mqtt.connect(url, { clientId: 'sqbh_' + rid(), clean: true, reconnectPeriod: 2000, connectTimeout: 8000, keepalive: 30 });
      clients.push(c);
      c.on('connect', () => {
        anyUp = true;
        c.subscribe(T + '/up', { qos: 0 });
        if (!readyFired) { readyFired = true; h.onReady && h.onReady(); }
        else h.onError && h.onError('ok');
      });
      c.on('message', (topic, payload) => {
        const d = dec(payload); if (!d || !d.from) return;
        route.set(d.from, c);
        if (d.kind === 'probe') { c.publish(T + '/c/' + d.from, enc({ kind: 'probeAck' })); h.onOpen && h.onOpen(d.from); return; }
        if (d.msg) h.onMessage(d.from, d.msg);
      });
      c.on('error', () => {});
    });
    // Report if no relay is reachable
    setTimeout(() => { if (!anyUp) h.onError && h.onError('network'); }, 9000);
    setInterval(() => {
      const up = clients.some((c) => c.connected);
      if (!up) h.onError && h.onError('network'); else if (readyFired) h.onError && h.onError('ok');
    }, 5000);

    return {
      send(cid, msg) {
        const c = route.get(cid) && route.get(cid).connected ? route.get(cid) : clients.find((x) => x.connected);
        if (c) c.publish(T + '/c/' + cid, enc({ msg }));
      },
      broadcast(msg) { const p = enc({ msg }); for (const c of clients) if (c.connected) c.publish(T + '/all', p); },
      destroy() { clients.forEach((c) => c.end(true)); },
    };
  }

  // ---------- client side (players and host remote) ----------
  function createClient(code, h) {
    // h: { onMessage(msg), onStatus('connecting'|'connected'|'no-host'|'offline'), onConnect() }
    const T = topicBase(code);
    const me = rid();
    const pending = new Map();
    const queue = [];
    let reqSeq = 0, hostSeen = false, probeTimer = null, raw = null;
    const status = (s) => h.onStatus && h.onStatus(s);

    function handle(d) {
      if (!d) return;
      if (d.kind === 'probeAck') {
        clearInterval(probeTimer); probeTimer = null;
        if (!hostSeen) {
          hostSeen = true; status('connected');
          h.onConnect && h.onConnect();
          while (queue.length) raw(queue.shift());
        }
        return;
      }
      const msg = d.msg; if (!msg) return;
      if (msg.id && pending.has(msg.id)) { const r = pending.get(msg.id); pending.delete(msg.id); r(msg); return; }
      h.onMessage(msg);
    }

    function startProbing(sendProbe) {
      hostSeen = false;
      clearInterval(probeTimer);
      let tries = 0;
      sendProbe();
      probeTimer = setInterval(() => { tries += 1; if (tries === 2) status('no-host'); sendProbe(); }, 2000);
    }

    if (LOCAL) {
      const ch = new BroadcastChannel('sqb-' + code);
      ch.onmessage = (e) => { const d = e.data || {}; if (d.to === me || d.to === '*') handle(d.kind ? { kind: d.kind } : { msg: d.msg }); };
      raw = (msg) => ch.postMessage({ from: me, to: 'host', msg });
      setTimeout(() => startProbing(() => ch.postMessage({ from: me, to: 'host', kind: 'probe' })), 30);
    } else {
      let idx = 0, client = null;
      function connectBroker() {
        status('connecting');
        const url = BROKERS[idx % BROKERS.length];
        const c = mqtt.connect(url, { clientId: 'sqbc_' + rid(), clean: true, reconnectPeriod: 0, connectTimeout: 6000, keepalive: 30 });
        client = c;
        let opened = false;
        c.on('connect', () => {
          opened = true;
          c.subscribe([T + '/c/' + me, T + '/all'], { qos: 0 }, () => {
            startProbing(() => c.publish(T + '/up', enc({ from: me, kind: 'probe' })));
          });
        });
        c.on('message', (topic, payload) => handle(dec(payload)));
        const fail = () => {
          if (client !== c) return;
          clearInterval(probeTimer); probeTimer = null;
          if (!opened) idx += 1; // couldn't reach this relay: try the next one
          hostSeen = false;
          status(navigator.onLine === false ? 'offline' : 'connecting');
          try { c.end(true); } catch (_) {}
          setTimeout(() => { if (client === c) connectBroker(); }, opened ? 500 : 300);
        };
        c.on('close', fail);
        c.on('error', fail);
      }
      raw = (msg) => { if (client && client.connected) client.publish(T + '/up', enc({ from: me, msg })); else queue.push(msg); };
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && (!client || !client.connected)) connectBroker();
      });
      connectBroker();
    }

    return {
      send(msg) { if (hostSeen) raw(msg); else queue.push(msg); },
      request(msg, timeoutMs = 6000) {
        const id = 'r' + (++reqSeq) + rid().slice(0, 4);
        return new Promise((resolve) => {
          pending.set(id, resolve);
          const m = { ...msg, id };
          if (hostSeen) raw(m); else queue.push(m);
          setTimeout(() => { if (pending.has(id)) { pending.delete(id); resolve({ ok: false, reason: 'timeout' }); } }, timeoutMs);
        });
      },
      isConnected() { return hostSeen; },
    };
  }

  // Base URL of the site folder, e.g. https://user.github.io/song-quiz-buzzer/
  function siteBase() { return location.href.replace(/[?#].*$/, '').replace(/[^/]*$/, ''); }
  function localSuffix() { return LOCAL ? '&local=1' : ''; }

  function qrSvg(text, px) {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    const cell = Math.max(2, Math.floor(px / (n + 2)));
    return qr.createSvgTag({ cellSize: cell, margin: cell, scalable: true });
  }

  window.SQNet = { createHost, createClient, siteBase, localSuffix, qrSvg, LOCAL };
})();
