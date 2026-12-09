// Optional Spotify control for the host TV screen (Authorization Code + PKCE, no server needed).
// Needs: the host's own Spotify developer app (Client ID) with this page's URL as a redirect URI,
// and Spotify Premium. Everything is stored only in this browser.
(function () {
  const LS = 'sqb_spotify';
  const SCOPES = 'user-read-playback-state user-modify-playback-state';
  const API = 'https://api.spotify.com/v1';

  function load() { try { return JSON.parse(localStorage.getItem(LS) || '{}'); } catch (_) { return {}; } }
  function save(d) { try { localStorage.setItem(LS, JSON.stringify(d)); } catch (_) {} }
  const DEFAULT_CLIENT_ID = '6a308138e76745cdb29fe1c2c5058066'; // Mehul's Spotify app (Client IDs are not secret)
  let cfg = load(); // { clientId, access, refresh, expires, deviceId, deviceName, shuffle }
  if (!cfg.clientId) cfg.clientId = DEFAULT_CLIENT_ID;

  function redirectUri() { return location.origin + location.pathname; }

  function b64url(buf) { return btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function randomString(n) { const a = new Uint8Array(n); crypto.getRandomValues(a); return b64url(a).slice(0, n); }

  async function login(clientId) {
    cfg.clientId = clientId.trim(); save(cfg);
    const verifier = randomString(64);
    const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
    const st = randomString(16);
    sessionStorage.setItem('sqb_pkce', JSON.stringify({ verifier, state: st }));
    const q = new URLSearchParams({ client_id: cfg.clientId, response_type: 'code', redirect_uri: redirectUri(),
      code_challenge_method: 'S256', code_challenge: challenge, scope: SCOPES, state: st });
    location.href = 'https://accounts.spotify.com/authorize?' + q;
  }

  // Call on page load. Returns {ok, error} if we just came back from Spotify, else null.
  async function handleRedirect() {
    const p = new URLSearchParams(location.search);
    if (!p.has('code') && !p.has('error')) return null;
    const clean = () => history.replaceState(null, '', redirectUri());
    if (p.get('error')) { clean(); return { ok: false, error: 'Spotify said: ' + p.get('error') }; }
    let pk = {}; try { pk = JSON.parse(sessionStorage.getItem('sqb_pkce') || '{}'); } catch (_) {}
    if (!pk.verifier || pk.state !== p.get('state')) { clean(); return { ok: false, error: 'Login got mixed up. Try Connect Spotify again.' }; }
    const r = await fetch('https://accounts.spotify.com/api/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', code: p.get('code'), redirect_uri: redirectUri(), client_id: cfg.clientId, code_verifier: pk.verifier }) });
    clean(); sessionStorage.removeItem('sqb_pkce');
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return { ok: false, error: 'Token exchange failed: ' + (j.error_description || j.error || r.status) };
    setTokens(j); return { ok: true };
  }

  function setTokens(j) {
    cfg.access = j.access_token;
    if (j.refresh_token) cfg.refresh = j.refresh_token;
    cfg.expires = Date.now() + (j.expires_in || 3600) * 1000 - 60000;
    save(cfg);
  }

  async function token() {
    if (cfg.access && Date.now() < cfg.expires) return cfg.access;
    if (!cfg.refresh) throw new Error('not-connected');
    const r = await fetch('https://accounts.spotify.com/api/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: cfg.refresh, client_id: cfg.clientId }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { cfg.access = cfg.refresh = null; save(cfg); throw new Error('Spotify login expired. Connect again.'); }
    setTokens(j); return cfg.access;
  }

  async function call(method, path, body) {
    const t = await token();
    const r = await fetch(API + path, { method, headers: { Authorization: 'Bearer ' + t, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    if (r.status === 204 || r.status === 202) return {};
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const reason = (j.error && (j.error.reason || j.error.message)) || r.status;
      if (reason === 'NO_ACTIVE_DEVICE' || r.status === 404) throw new Error('No Spotify device found. Open Spotify on the speaker device, play any song for a second, then pick it under Spotify device.');
      if (r.status === 403 && /restriction|command/i.test(String(reason))) return {}; // e.g. pausing when already paused
      if (r.status === 403) throw new Error('Spotify refused (' + reason + '). Premium is required, and your account may need adding under User Management in your Spotify app.');
      throw new Error('Spotify error: ' + reason);
    }
    return j;
  }

  function dev() { return cfg.deviceId ? '?device_id=' + encodeURIComponent(cfg.deviceId) : ''; }
  function playlistUri(url) {
    const m = String(url || '').match(/playlist[/:]([A-Za-z0-9]+)/);
    return m ? 'spotify:playlist:' + m[1] : null;
  }

  const api = {
    isConnected: () => !!(cfg.refresh || (cfg.access && Date.now() < cfg.expires)),
    clientId: () => cfg.clientId || '',
    deviceId: () => cfg.deviceId || '',
    shuffle: () => cfg.shuffle !== false,
    setShuffle(v) { cfg.shuffle = !!v; save(cfg); },
    setDevice(id, name) { cfg.deviceId = id || ''; cfg.deviceName = name || ''; save(cfg); },
    disconnect() { cfg = { clientId: cfg.clientId }; save(cfg); },
    login, handleRedirect, redirectUri,
    async devices() { const j = await call('GET', '/me/player/devices'); return j.devices || []; },
    async startPlaylist(url) {
      const uri = playlistUri(url);
      if (!uri) throw new Error('Paste a Spotify playlist link in Game setup first.');
      try { await call('PUT', '/me/player/shuffle?state=' + (api.shuffle() ? 'true' : 'false') + (cfg.deviceId ? '&device_id=' + encodeURIComponent(cfg.deviceId) : '')); } catch (_) { /* shuffle can fail before playback starts; fine */ }
      await call('PUT', '/me/player/play' + dev(), { context_uri: uri });
    },
    async nowPlaying() {
      const j = await call('GET', '/me/player?additional_types=track');
      const it = j && j.item; if (!it) return null;
      const imgs = (it.album && it.album.images) || [];
      return { title: it.name, artist: (it.artists || []).map((a) => a.name).join(', '), album: it.album ? it.album.name : '',
        art: imgs.length ? imgs[0].url : '', year: it.album && it.album.release_date ? it.album.release_date.slice(0, 4) : '' };
    },
    pause: () => call('PUT', '/me/player/pause' + dev()),
    resume: () => call('PUT', '/me/player/play' + dev()),
    async next() { await call('POST', '/me/player/next' + dev()); try { await call('PUT', '/me/player/play' + dev()); } catch (_) {} },
  };
  window.SQSpotify = api;
})();
