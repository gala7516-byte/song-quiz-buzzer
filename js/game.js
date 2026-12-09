// Game rules for Song Quiz Buzzer. Runs only in the host's TV browser, which is the referee.
(function () {
  const COLORS = ['#e63946', '#2a9d8f', '#f4a261', '#457b9d', '#9b5de5', '#06d6a0', '#ff006e', '#ffbe0b'];
  const DEFAULT_TEAMS = ['Red Rockets', 'Teal Tigers', 'Orange Crush', 'Blue Notes', 'Purple Haze'];
  const BEATEN_WINDOW_MS = 1500;

  function rand(n) { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % n; }
  function randomCode() { const L = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; let s = ''; for (let i = 0; i < 4; i++) s += L[rand(L.length)]; return s; }
  function randomKey(len) { const C = 'abcdefghijkmnpqrstuvwxyz23456789'; let s = ''; for (let i = 0; i < len; i++) s += C[rand(C.length)]; return s; }

  function freshState() {
    return {
      code: randomCode(),
      hostKey: randomKey(10),
      title: 'Song Quiz',
      playlist: '',
      teams: DEFAULT_TEAMS.map((name, i) => ({ id: 't' + (i + 1), name, color: COLORS[i], score: 0 })),
      nextTeamNum: DEFAULT_TEAMS.length + 1,
      players: {}, // pid -> { name, teamId }
      status: 'idle', // idle | open | answering | closed | solved
      song: 0,
      answeringTeam: null,
      answeringPlayer: null,
      turnClaims: 0,
      winnerAt: 0,
      deadline: 0,
      lockedOut: [],
      claimed: { artist: null, song: null },
      buzzes: [],
      openedAt: 0,
      penalty: true,
      answerSecs: 5,
      musicCue: 'none', // what the host should do with the music: play | pause | next | none
    };
  }

  function Game(saved, emit) {
    const s = saved || freshState();
    // Never resume mid-answer after a reload
    if (s.status === 'answering') { s.status = 'closed'; s.answeringTeam = null; s.answeringPlayer = null; }
    this.s = s;
    this.emit = emit || function () {};
  }

  Game.prototype.team = function (id) {
    const t = this.s.teams.find((x) => x.id === id);
    if (t && !t.stats) t.stats = { artist: 0, song: 0, wrong: 0 };
    return t;
  };

  Game.prototype.publicState = function () {
    const s = this.s;
    const byTeam = {};
    for (const p of Object.values(s.players)) (byTeam[p.teamId || 'none'] ||= []).push(p.name);
    return {
      code: s.code, title: s.title, playlist: s.playlist, status: s.status, song: s.song, penalty: s.penalty,
      answerSecs: s.answerSecs,
      answerRemainingMs: s.status === 'answering' && s.answerSecs ? Math.max(0, s.deadline - Date.now()) : null,
      teams: s.teams.map((t) => ({ ...t, stats: t.stats || { artist: 0, song: 0, wrong: 0 }, players: byTeam[t.id] || [] })),
      answeringTeam: s.answeringTeam,
      answeringPlayerName: s.answeringPlayer ? (s.players[s.answeringPlayer] || {}).name : null,
      lockedOut: s.lockedOut.slice(),
      claimed: { ...s.claimed },
      buzzes: s.buzzes.slice(-12),
      playerCount: Object.keys(s.players).length,
      musicCue: s.musicCue,
      reveal: s.reveal && s.reveal.song === s.song ? s.reveal : null,
      revealWanted: s.revealWanted || 0,
    };
  };

  Game.prototype.changed = function () { this.emit('state'); };

  Game.prototype.join = function (pid, name, teamId) {
    const s = this.s;
    name = String(name || '').trim().slice(0, 20) || 'Player';
    if (!this.team(teamId)) teamId = null;
    if (!pid || !s.players[pid]) pid = randomKey(12);
    s.players[pid] = { name, teamId };
    this.changed();
    return pid;
  };

  Game.prototype.me = function (pid) { return this.s.players[pid] || null; };

  Game.prototype.open = function () {
    const s = this.s;
    s.status = 'open'; s.answeringTeam = null; s.answeringPlayer = null; s.turnClaims = 0; s.openedAt = Date.now();
  };
  Game.prototype.resetSong = function () {
    const s = this.s; s.lockedOut = []; s.claimed = { artist: null, song: null }; s.buzzes = []; s.reveal = null; s.revealWanted = 0;
  };

  Game.prototype.buzz = function (pid) {
    const s = this.s;
    const p = s.players[pid];
    if (!p) return { ok: false, reason: 'unknown-player' };
    if (!p.teamId || !this.team(p.teamId)) return { ok: false, reason: 'no-team' };
    const now = Date.now();
    if (s.status === 'answering') {
      if (p.teamId !== s.answeringTeam) {
        const behindMs = now - s.winnerAt;
        if (behindMs <= BEATEN_WINDOW_MS && !s.buzzes.some((b) => b.teamId === p.teamId && b.behindMs !== undefined)) {
          s.buzzes.push({ teamId: p.teamId, player: p.name, behindMs });
          this.changed();
        }
        return { ok: false, reason: 'beaten', behindMs, team: (this.team(s.answeringTeam) || {}).name };
      }
      return { ok: false, reason: 'teammate-answering' };
    }
    if (s.status !== 'open') return { ok: false, reason: s.status };
    if (s.lockedOut.includes(p.teamId)) return { ok: false, reason: 'locked-out' };

    s.status = 'answering'; s.answeringTeam = p.teamId; s.answeringPlayer = pid; s.turnClaims = 0;
    s.winnerAt = now; s.deadline = now + s.answerSecs * 1000;
    s.buzzes.push({ teamId: p.teamId, player: p.name, ms: now - s.openedAt });
    s.musicCue = 'pause';
    const t = this.team(p.teamId);
    this.changed();
    this.emit('shout', { teamId: t.id, team: t.name, player: p.name });
    return { ok: true, won: true, team: t.name };
  };

  Game.prototype.action = function (b) {
    const s = this.s;
    const a = b.action;
    const t = b.teamId ? this.team(b.teamId) : null;
    switch (a) {
      case 'start':
        this.resetSong(); if (s.song === 0) s.song = 1; this.open(); s.musicCue = 'play'; break;
      case 'reopen':
        if (s.status === 'answering') { this.action({ action: 'wrong' }); return { ok: true }; }
        this.open(); s.musicCue = 'play'; break;
      case 'artist':
      case 'song': {
        if (s.status !== 'answering' || s.claimed[a]) return { ok: false, reason: 'not-available' };
        s.claimed[a] = s.answeringTeam;
        this.team(s.answeringTeam).score += 1;
        this.team(s.answeringTeam).stats[a] += 1;
        s.turnClaims += 1;
        this.emit('award', { teamId: s.answeringTeam, kind: a, delta: 1 });
        if (s.claimed.artist && s.claimed.song) {
          // Both parts answered: music back on to fill the gap, buzzers stay closed until Next song
          s.status = 'solved'; s.answeringTeam = null; s.answeringPlayer = null; s.musicCue = 'play';
        }
        break;
      }
      case 'wrong': {
        if (s.status !== 'answering') return { ok: false, reason: 'no-one-answering' };
        const penalized = s.penalty && s.turnClaims === 0;
        if (penalized) this.team(s.answeringTeam).score -= 1;
        this.team(s.answeringTeam).stats.wrong += 1;
        this.emit('award', { teamId: s.answeringTeam, kind: 'wrong', delta: penalized ? -1 : 0 });
        if (!s.lockedOut.includes(s.answeringTeam)) s.lockedOut.push(s.answeringTeam);
        // Lock them out, then straight back to the music with buzzers open for everyone else
        this.open(); s.musicCue = 'play';
        break;
      }
      case 'next':
        s.song += 1; this.resetSong(); this.open(); s.musicCue = 'next'; break;
      case 'close':
        s.status = 'closed'; s.answeringTeam = null; s.answeringPlayer = null; break;
      case 'score':
        if (!t) return { ok: false };
        t.score += Math.max(-5, Math.min(5, parseInt(b.delta, 10) || 0)); break;
      case 'rename':
        if (!t) return { ok: false };
        t.name = String(b.name || '').trim().slice(0, 24) || t.name; break;
      case 'addTeam': {
        if (s.teams.length >= 8) return { ok: false, reason: 'max-8-teams' };
        const used = new Set(s.teams.map((x) => x.color));
        s.teams.push({ id: 't' + s.nextTeamNum++, name: String(b.name || 'New Team').slice(0, 24), color: COLORS.find((c) => !used.has(c)) || COLORS[0], score: 0 });
        break;
      }
      case 'removeTeam':
        if (!t) return { ok: false };
        s.teams = s.teams.filter((x) => x !== t);
        for (const p of Object.values(s.players)) if (p.teamId === t.id) p.teamId = null;
        s.lockedOut = s.lockedOut.filter((id) => id !== t.id);
        if (s.answeringTeam === t.id) { s.status = 'closed'; s.answeringTeam = null; s.answeringPlayer = null; }
        break;
      case 'penalty': s.penalty = !!b.on; break;
      case 'answerSecs': s.answerSecs = Math.max(0, Math.min(30, parseInt(b.secs, 10) || 0)); break;
      case 'unlockAll': s.lockedOut = []; break;
      case 'reveal': s.revealWanted = s.song; break; // the TV looks up the track and fills in s.reveal
      case 'setReveal': s.reveal = b.reveal ? { ...b.reveal, song: s.song } : null; break;
      case 'playlist': s.playlist = String(b.url || '').trim().slice(0, 300); break;
      case 'title': s.title = String(b.title || '').trim().slice(0, 40) || 'Song Quiz'; break;
      case 'resetScores':
        for (const x of s.teams) { x.score = 0; x.stats = { artist: 0, song: 0, wrong: 0 }; }
        s.song = 0; this.resetSong(); s.status = 'idle'; s.answeringTeam = null; s.answeringPlayer = null; s.musicCue = 'none';
        break;
      default: return { ok: false, reason: 'unknown-action' };
    }
    this.changed();
    return { ok: true };
  };

  window.SQGame = { Game, freshState, COLORS };
})();
