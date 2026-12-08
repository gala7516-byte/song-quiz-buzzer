// Networking for Song Quiz Buzzer.
// The host's TV browser runs the game; phones connect to it directly (WebRTC via PeerJS).
// Add ?local=1 to every URL to use a same-browser BroadcastChannel instead (for testing).
(function () {
  const PREFIX = 'songquizbuzzer-v1-';
  const LOCAL = new URLSearchParams(location.search).get('local') === '1';

  // ---------- host side ----------
  function createHost(code, h) {
    // h: { onReady(), onMessage(cid, msg), onOpen(cid), onClose(cid), onError(kind, err) }
    const conns = new Map();
    if (LOCAL) {
      const ch = new BroadcastChannel('sqb-' + code);
      ch.onmessage = (e) => {
        const { from, to, msg, kind } = e.data || {};
        if (to !== 'host') return;
        if (kind === 'open') { conns.set(from, true); h.onOpen && h.onOpen(from); return; }
        if (kind === 'close') { conns.delete(from); h.onClose && h.onClose(from); return; }
        if (!conns.has(from)) { conns.set(from, true); h.onOpen && h.onOpen(from); }
        h.onMessage(from, msg);
      };
      setTimeout(() => h.onReady && h.onReady(), 0);
      return {
        send(cid, msg) { ch.postMessage({ from: 'host', to: cid, msg }); },
        broadcast(msg) { ch.postMessage({ from: 'host', to: '*', msg }); },
        count() { return conns.size; },
        destroy() { ch.close(); },
      };
    }

    let peer = null, destroyed = false, attempts = 0;
    function start() {
      peer = new Peer(PREFIX + code, { debug: 1 });
      peer.on('open', () => { attempts = 0; h.onReady && h.onReady(); });
      peer.on('connection', (conn) => {
        const cid = conn.connectionId;
        conn.on('open', () => { conns.set(cid, conn); h.onOpen && h.onOpen(cid); });
        conn.on('data', (d) => h.onMessage(cid, d));
        conn.on('close', () => { conns.delete(cid); h.onClose && h.onClose(cid); });
        conn.on('error', () => { conns.delete(cid); });
      });
      peer.on('disconnected', () => { if (!destroyed) setTimeout(() => { try { peer.reconnect(); } catch (_) {} }, 1000); });
      peer.on('error', (err) => {
        if (err.type === 'unavailable-id') {
          // Usually our own previous tab that hasn't been released yet (after a reload). Retry.
          attempts += 1;
          h.onError && h.onError('id-taken', err, attempts);
          try { peer.destroy(); } catch (_) {}
          if (!destroyed && attempts < 25) setTimeout(start, 3000);
        } else if (err.type === 'network' || err.type === 'server-error' || err.type === 'socket-error') {
          h.onError && h.onError('network', err);
        } else {
          h.onError && h.onError(err.type, err);
        }
      });
    }
    start();
    return {
      send(cid, msg) { const c = conns.get(cid); if (c && c.open) c.send(msg); },
      broadcast(msg) { for (const c of conns.values()) if (c.open) c.send(msg); },
      count() { return conns.size; },
      destroy() { destroyed = true; try { peer.destroy(); } catch (_) {} },
    };
  }

  // ---------- client side (players and host remote) ----------
  function createClient(code, h) {
    // h: { onMessage(msg), onStatus('connecting'|'connected'|'no-host'|'offline') , onConnect() }
    const queue = [];
    let connected = false;
    const pending = new Map();
    let reqSeq = 0;

    function handle(msg) {
      if (msg && msg.id && pending.has(msg.id)) { const r = pending.get(msg.id); pending.delete(msg.id); r(msg); return; }
      h.onMessage(msg);
    }

    let api;
    if (LOCAL) {
      const me = 'c' + Math.random().toString(36).slice(2, 10);
      const ch = new BroadcastChannel('sqb-' + code);
      ch.onmessage = (e) => { const { to, msg } = e.data || {}; if (to === me || to === '*') handle(msg); };
      setTimeout(() => {
        ch.postMessage({ from: me, to: 'host', kind: 'open' });
        connected = true; h.onStatus && h.onStatus('connected'); h.onConnect && h.onConnect();
      }, 50);
      window.addEventListener('pagehide', () => ch.postMessage({ from: me, to: 'host', kind: 'close' }));
      api = { raw(msg) { ch.postMessage({ from: me, to: 'host', msg }); } };
    } else {
      let peer = null, conn = null, retryTimer = null;
      function status(s) { h.onStatus && h.onStatus(s); }
      function ensurePeer() {
        if (peer && !peer.destroyed) {
          if (peer.disconnected) { try { peer.reconnect(); } catch (_) {} }
          return;
        }
        peer = new Peer({ debug: 1 });
        peer.on('open', connect);
        peer.on('disconnected', () => setTimeout(() => { try { peer.reconnect(); } catch (_) {} }, 1000));
        peer.on('error', (err) => {
          if (err.type === 'peer-unavailable') { status('no-host'); scheduleRetry(2500); }
          else if (err.type === 'network' || err.type === 'server-error' || err.type === 'socket-error') { status('offline'); scheduleRetry(3000); }
        });
      }
      function scheduleRetry(ms) {
        clearTimeout(retryTimer);
        retryTimer = setTimeout(() => { if (!connected) { if (peer && peer.open) connect(); else ensurePeer(); } }, ms);
      }
      function connect() {
        if (connected) return;
        status('connecting');
        try { if (conn) conn.close(); } catch (_) {}
        conn = peer.connect(PREFIX + code, { reliable: true });
        const thisConn = conn;
        const openTimeout = setTimeout(() => { if (!thisConn.open) { status('no-host'); scheduleRetry(1000); } }, 8000);
        conn.on('open', () => {
          clearTimeout(openTimeout);
          connected = true; status('connected');
          h.onConnect && h.onConnect();
          while (queue.length) conn.send(queue.shift());
        });
        conn.on('data', handle);
        conn.on('close', () => { if (thisConn !== conn) return; connected = false; status('connecting'); scheduleRetry(800); });
        conn.on('error', () => { if (thisConn !== conn) return; connected = false; scheduleRetry(1500); });
      }
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && !connected) { ensurePeer(); if (peer && peer.open) connect(); }
      });
      window.addEventListener('online', () => { if (!connected) ensurePeer(); });
      ensurePeer();
      api = { raw(msg) { if (connected && conn && conn.open) conn.send(msg); else queue.push(msg); } };
    }

    return {
      send(msg) { api.raw(msg); },
      request(msg, timeoutMs = 6000) {
        const id = 'r' + (++reqSeq) + Math.random().toString(36).slice(2, 6);
        return new Promise((resolve) => {
          pending.set(id, resolve);
          api.raw({ ...msg, id });
          setTimeout(() => { if (pending.has(id)) { pending.delete(id); resolve({ ok: false, reason: 'timeout' }); } }, timeoutMs);
        });
      },
      isConnected() { return connected; },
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
