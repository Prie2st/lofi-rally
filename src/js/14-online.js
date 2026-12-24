// ---------- online races: rooms on this game's server, karts relayed between players ----------
// Each game runs its own kart and sends its state 20 times a second; other karts are drawn ~110 ms in the past,
// smoothly between the two states around that moment. One player's game also drives the rivals filling empty grid spots.
// Items are replayed from where they were used, and a kart's own game decides when it gets hit.
const serverNow = () => Date.now() + net.offset;
const netSend = o => { if (net.ws && net.ws.readyState === 1) net.ws.send(JSON.stringify(o)); };
function netKey(c) { return c === car ? 'p' + net.you : c.net ? c.net.key : c.aiKey || ''; }
function netGone(p) { if (net.racing && p.id) netSend({ t: 'ev', k: 'gone', id: p.id }); }
const myName = () => (($('onName').value || '').trim() || (zk.session && zk.session.name) || localStorage.getItem('lofi-rally-name') || 'Guest').slice(0, 18);
function netNote(msg, err) { net.note = msg; net.err = !!err; renderLobby(); }
function netConnect() {
  if (net.ws && net.ws.readyState <= 1) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const ws = new WebSocket((API ? API.replace(/^http/, 'ws') : (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host) + '/ws');
    net.ws = ws;
    ws.onopen = () => { for (let k = 0; k < 5; k++) setTimeout(() => netSend({ t: 'time', c: Date.now() }), k * 120); resolve(); };
    ws.onerror = () => reject(new Error('Could not reach the game server'));
    ws.onclose = () => { if (net.ws === ws) netClosed(); };
    ws.onmessage = e => { net.pingAt = 0; let m; try { m = JSON.parse(e.data); } catch (err) { return; } netMsg(m); };
  });
}
function netClosed() {
  net.ws = null; net.pingAt = 0;
  if (net.racing && net.room && net.key) return net.lost ? netRetryFailed() : netLost();   // the server keeps our place
  const was = net.room;
  net.room = null; net.you = null;
  netTeardown();
  if (was) netNote('Disconnected from the room.', true);
}
// forget a connection without waiting for it to close (a dead network can take minutes to say so)
function netHangUp() {
  const ws = net.ws; net.ws = null;
  if (ws) { ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null; try { ws.close(); } catch (e) {} }
}
// a heartbeat every 2 s while in a room; no answer for 8 s means the connection is dead, even if the browser hasn't noticed
setInterval(() => {
  const now = Date.now(), steady = now - net.beat < 4000; net.beat = now;   // not steady: this tab was asleep, give it a moment
  if (!net.ws || net.ws.readyState !== 1 || !net.room) { net.pingAt = 0; return; }
  if (!net.pingAt) { net.pingAt = now; netSend({ t: 'time', c: now }); }
  else if (steady && now - net.pingAt > 8000) { netHangUp(); netClosed(); }
}, 2000);

// ----- lost the connection mid-race: the race waits behind a prompt, retries by itself, and picks up where it stopped -----
const RETRY_AFTER = [1, 2, 3, 5, 8, 12];   // seconds between automatic tries; after that it's up to the Retry button
function netLost() {
  togglePause(false);
  net.lost = { tries: 0, busy: false, over: false, timer: 0 };
  resetControls();
  if (audio.ctx) audio.ctx.suspend();
  netRetrySoon();
}
function netRetrySoon() {
  const L = net.lost, wait = RETRY_AFTER[L.tries];
  clearTimeout(L.timer);
  if (wait) L.timer = setTimeout(netRetry, wait * 1000);
  renderLost();
}
function netRetryFailed() {
  const L = net.lost; if (!L || !L.busy) return;
  L.busy = false; netRetrySoon();
}
async function netRetry() {
  const L = net.lost; if (!L || L.busy || L.over) return;
  clearTimeout(L.timer); L.busy = true; L.tries++; renderLost();
  L.timer = setTimeout(() => { if (net.lost === L && L.busy) { netHangUp(); netRetryFailed(); } }, 10000);
  try {
    await netConnect();
    if (net.lost === L) netSend({ t: 'resume', code: net.room.code, id: net.you, key: net.key });
  } catch (e) { if (net.lost === L) { netHangUp(); netRetryFailed(); } }
}
function renderLost() {
  const L = net.lost, gaveUp = !L.over && !L.busy && L.tries >= RETRY_AFTER.length;
  $('pauseTitle').textContent = L.over ? 'Race over' : 'Connection lost';
  $('pauseNote').textContent = L.over ? 'This race is no longer running, so there is nothing to go back to.' :
    L.busy ? 'Reconnecting…' : gaveUp ? 'Still no connection. Check your internet, then tap Retry.' :
    'Your place in the race is saved. Trying again in a moment, or tap Retry.';
  $('pResume').hidden = L.over; $('pResume').disabled = L.busy; $('pResume').textContent = L.busy ? 'Reconnecting…' : 'Retry';
  $('pRestart').hidden = $('pSettings').hidden = true;
  $('pQuit').textContent = 'Quit to menu';
  if ($('pauseMenu').hidden) { $('pauseMenu').hidden = false; $(L.over ? 'pQuit' : 'pResume').focus({ preventScroll: true }); }
}
function netLostDone() {
  clearTimeout(net.lost.timer); net.lost = null;
  $('pauseMenu').hidden = true; $('pResume').disabled = false;
  if (audio.ctx) audio.ctx.resume();
}
function netQuitLost() {
  netLostDone();
  netSend({ t: 'leave' }); netHangUp();
  netLeave(); showMenu('home');
}
function netResumed(m) {
  if (!net.lost) return;
  netLostDone();
  net.you = m.you; net.room = m.room; net.host = m.room.host === net.you;
  if (m.room.state !== 'racing') { netEndRace(); netNote('The race finished while you were away.'); return showMenu('online'); }
  net.startAt = m.startAt;
  if (state.mode === 'race') state.now = Math.max(state.now, (serverNow() - net.startAt) / 1000);   // the race clock kept running
  netPilot(m.room.pilot === net.you);
  for (const [key, c] of net.keys) {
    if (c === car || !c.net) continue;
    c.net.buf = []; c.net.drawn = false;
    if (c.mpHuman) { const p = m.room.players.find(q => 'p' + q.id === key); netAway(c, !p || p.away); }
  }
  flash('BACK IN THE RACE', 1.2, true);
}
addEventListener('online', () => { if (net.lost) netRetry(); });
// the rivals are driven by one player's game; when that player drops out, another one takes the wheel
function netPilot(on) {
  net.pilot = on;
  for (const c of ais) {
    if (!c.aiKey) continue;
    if (on && c.net) { c.net = null; c.vx = Math.sin(c.h) * c.vf; c.vz = Math.cos(c.h) * c.vf; c.vyG = 0; c.stuck = 0; c.lastIdx = c.idx; }
    else if (!on && !c.net) c.net = { key: c.aiKey, buf: [] };
  }
}
// a player who is gone: off the track, but a finish they already have stays in the results
function netAway(c, away) {
  c.out = away && c.finish == null;
  c.vis.group.visible = !away;
  if (!away && c.net) { c.net.buf = []; c.net.drawn = false; }
}
function netRetire() { netSend({ t: 'retire' }); }   // leaving the race but not the room

function netMsg(m) {
  if (m.t === 'time') {
    const rtt = Date.now() - m.c;
    if (rtt < net.rtt) { net.rtt = rtt; net.offset = m.s + rtt / 2 - Date.now(); }
  } else if (m.t === 'joined') {
    net.you = m.you; net.key = m.key; net.room = m.room; net.note = ''; net.err = false;
    history.replaceState(null, '', location.pathname + '?room=' + m.room.code);
    showMenu('online');
  } else if (m.t === 'room') {
    const prev = net.room;
    net.room = m.room; net.host = m.room.host === net.you;
    if (m.room.state === 'lobby' && !net.racing && m.room.track !== currentTrack && !startBtn.disabled) selectTrack(m.room.track).then(syncOptions).catch(() => {});
    if (prev && prev.host !== m.room.host && net.racing && m.room.host === net.you) flash('YOU ARE NOW THE HOST', 1.2, true);
    if (net.racing && !net.lost && m.room.state === 'racing') netPilot(m.room.pilot === net.you);
    renderLobby();
  } else if (m.t === 'resumed') {
    netResumed(m);
  } else if (m.t === 'resume-fail') {
    if (net.lost) { clearTimeout(net.lost.timer); Object.assign(net.lost, { busy: false, over: true }); renderLost(); }
  } else if (m.t === 'error') {
    netNote(m.msg, true);
  } else if (m.t === 'start') {
    beginOnlineRace(m);
  } else if (m.t === 's') {
    if (!net.racing) return;
    const push = (key, st) => {
      const c = net.keys.get(key); if (!c || !c.net || !st) return;
      const buf = c.net.buf, e = Object.assign({ ts: m.ts }, st);
      let n = buf.length; while (n > 0 && buf[n - 1].ts > e.ts) n--;   // keep time order if packets arrive out of order
      if (n > 0 && buf[n - 1].ts === e.ts) return;
      buf.splice(n, 0, e); if (buf.length > 40) buf.shift();
      // how late this kart's states arrive, and how much that varies: sets how far in the past we draw it
      const late = serverNow() - m.ts, j = c.net;
      j.late = j.late == null ? late : j.late + (late - j.late) * 0.1;
      j.jit = j.jit == null ? 15 : j.jit + (Math.abs(late - j.late) - j.jit) * 0.1;
    };
    push('p' + m.id, m.me);
    if (Array.isArray(m.ai)) for (const a of m.ai) push(a.k, a);
  } else if (m.t === 'fin') {   // the server corrected a finish time this game sent
    const c = net.keys.get(m.k);
    if (net.racing && c && c.finish != null) { c.finish = m.time; if (!$('results').hidden) renderResults(); }
  } else if (m.t === 'ev') {
    if (!net.racing) return;
    if (m.k === 'use') { const c = net.keys.get(m.who); if (c && c !== car && c.net) useItem(c, m); }
    else if (m.k === 'emote' && typeof m.e === 'string' && ['👋', '❄️', '📯'].includes(m.e)) { const c = net.keys.get(m.who); if (c) showEmote(c, m.e); }
    else if (m.k === 'gone') {
      for (const list of [snowballs, patches, decoys]) {
        const n = list.findIndex(p => p.id === m.id);
        if (n >= 0) { const p = list[n]; for (let q = 0; q < 10; q++) emit(p.x, p.y, p.z, (Math.random() - 0.5) * 6, 1 + Math.random() * 4, (Math.random() - 0.5) * 6); fx.remove(p.m); list.splice(n, 1); }
      }
    }
  } else if (m.t === 'left') {
    const c = net.keys.get('p' + m.id);
    if (c && c !== car && net.racing) { if (c.vis.group.visible) flash((c.name || 'A PLAYER').toUpperCase() + ' LEFT', 1, true); netAway(c, true); }
  } else if (m.t === 'away') {
    const c = net.keys.get('p' + m.id);
    if (c && c !== car && net.racing) { netAway(c, m.on); flash((c.name || 'A PLAYER').toUpperCase() + (m.quit ? ' LEFT THE RACE' : m.on ? ' LOST CONNECTION' : ' IS BACK'), 1.2, true); }
  }
}
// which kart slot is whose: rivals keep the front slots (Blizz first), other players take the rest
const RIVAL_TAGS = new Map();
function setTag(c, text, color) {
  const g = c.vis.group;
  if (c.vis.tag) g.remove(c.vis.tag);
  c.vis.tag = nameTag(text, color); g.add(c.vis.tag);
}
function netSetupSlots(room) {
  const humans = room.players, others = humans.filter(p => p.id !== net.you);
  const aiCount = 4 - humans.length;
  net.keys.clear(); net.host = room.host === net.you; net.pilot = room.pilot === net.you;
  const me = humans.find(p => p.id === net.you);
  car.mpDriver = me?.driver;
  car.color = me ? me.color : '#e5484d'; car.name = me ? me.name : 'Lofi';
  net.keys.set('p' + net.you, car);
  ais.forEach((c, k) => {
    c.out = false; c.vis.group.visible = true; c.finish = null;
    if (k < aiCount) {   // a rival: driven by one player's game (the pilot)
      c.mpHuman = null; c.aiKey = 'ai' + k; c.name = c.ai.rival.name; c.color = c.ai.rival.color;
      c.net = net.pilot ? null : { key: c.aiKey, buf: [] };
      setTag(c, c.name, c.color);
      net.keys.set(c.aiKey, c);
    } else {             // another player
      const p = others[k - aiCount];
      if (!p) { c.out = true; c.vis.group.visible = false; return; }
      loadDriver(p.driver);
      c.mpHuman = p; c.aiKey = null; c.name = p.name; c.color = p.color;
      c.net = { key: 'p' + p.id, buf: [] };
      setTag(c, p.name + (p.addr ? ' ✓' : ''), p.color);
      net.keys.set(c.net.key, c);
    }
  });
  assignKarts();
}
function netTeardown() {   // back to single player: rivals are rivals again
  net.keys.clear();
  car.mpDriver = null;
  car.color = '#e5484d'; car.name = DRIVERS[settings.driver].name;
  for (const c of ais) {
    c.net = null; c.aiKey = null;
    if (c.mpHuman || c.name !== c.ai.rival.name) { c.mpHuman = null; c.name = c.ai.rival.name; c.color = c.ai.rival.color; setTag(c, c.name, c.color); }
  }
  assignKarts();
}
async function beginOnlineRace(m) {
  net.room = m.room;
  settings.diff = m.diff; settings.mode = 'race';
  if (currentTrack !== m.track) {
    startBtn.disabled = true;
    try { await selectTrack(m.track); } finally { startBtn.disabled = false; }
    if (!net.room) return;   // the connection dropped while the track was loading
  }
  startRun();
  netSetupSlots(m.room);
  net.racing = true; net.seq = 0; net.sendT = 0; net.grid = m.grid;
  document.body.classList.add('online');
  // grid spots front to back, shared by everyone: rivals first, then players in the order they joined
  let len = 0; for (let i = 0; i < S; i++) len += P[i].distanceTo(P[(i + 1) % S]);
  const per = len / S, lane = Math.max(2.2, HW * 0.34), SPOTS = [[4, -1], [9, 1], [14, -1], [19, 1]];
  m.grid.forEach((key, n) => {
    const c = net.keys.get(key); if (!c) return;
    const i = (S - Math.round(SPOTS[n][0] / per)) % S;
    c.idx = i; placeAt(c, i, 0, SPOTS[n][1] * lane);
    c.lap = 1; c.finish = null; c.progress = c.idx > S / 2 ? c.idx - S : c.idx;
  });
  net.startAt = m.startAt;
  state.count = Math.max(0.6, (m.startAt - serverNow()) / 1000);   // everyone's countdown ends at the same moment
  state.beeped = 4;
}
function netEndRace() {
  net.racing = false; net.startAt = 0; document.body.classList.remove('online');
  if (state.mode !== 'menu') { state.mode = 'menu'; car.ai = null; }
}
function netLeave() {
  netSend({ t: 'leave' });
  netEndRace(); net.room = null; net.you = null;
  history.replaceState(null, '', location.pathname);
  netTeardown(); gridUp(); camInit = false;
}
const pack = c => ({ x: +c.x.toFixed(2), y: +c.y.toFixed(2), z: +c.z.toFixed(2), h: +c.h.toFixed(3), p: +(c.pitch || 0).toFixed(3), r: +(c.roll || 0).toFixed(3),
  vf: +c.vf.toFixed(1), vl: +c.vl.toFixed(1), st: +c.steer.toFixed(2), d: c.drifting ? c.driftDir : 0, ch: +c.charge.toFixed(2), b: +c.boost.toFixed(2),
  a: c.air ? 1 : 0, tk: c.trick ? 1 : 0, tt: +(c.trickT || 0).toFixed(2), sp: +c.spin.toFixed(2), sa: +c.spinAng.toFixed(2), sh: +c.shield.toFixed(1),
  lap: c.lap, pr: c.progress, fin: c.finish, pw: c.powder ? 1 : 0, sk: +(c.sink || 0).toFixed(2), bl: +(c.blind || 0).toFixed(1) });
function netTick(dt) {
  net.sendT += dt;
  if (net.sendT < 0.05) return;
  net.sendT = 0;
  netSend({ t: 's', ts: serverNow(), me: pack(car), ai: net.pilot ? ais.filter(c => !c.net && c.aiKey && !c.out).map(c => Object.assign({ k: c.aiKey }, pack(c))) : undefined });
}
const lerpAng = (a, b, u) => { let d = b - a; while (d > Math.PI) d -= TAU; while (d < -Math.PI) d += TAU; return a + d * u; };
// Each remote kart is drawn a little in the past (its own delay: arrival lag + 2x jitter + one send interval), between
// the two states around that moment. When states are late it carries on along its last motion for up to 0.3 s instead
// of freezing, and when a fresh state disagrees with where we drew it, it glides over instead of snapping.
function netApply(dt) {
  const now = serverNow();
  for (const c of karts) {
    if (!c.net || c.out) continue;
    const buf = c.net.buf; if (!buf.length) continue;
    const j = c.net, delay = clamp((j.late || 60) + 2 * (j.jit || 15) + 50, 90, 320);
    j.delay = j.delay == null ? delay : j.delay + (delay - j.delay) * Math.min(1, dt * 2);   // change it gently
    const at = now - j.delay;
    let a = buf[0], b = buf[buf.length - 1];
    for (let n = buf.length - 1; n > 0; n--) if (buf[n - 1].ts <= at) { a = buf[n - 1]; b = buf[n]; break; }
    if (a === b && buf.length > 1) a = buf[buf.length - 2];
    const span = b.ts - a.ts;
    // past the newest state: extrapolate along the last motion, at most 0.3 s
    const u = span > 0 ? Math.min((at - a.ts) / span, 1 + 300 / span) : 1;
    const tx = a.x + (b.x - a.x) * u, ty = a.y + (b.y - a.y) * Math.min(u, 1), tz = a.z + (b.z - a.z) * u;
    const err = Math.hypot(tx - c.x, tz - c.z), k = err > 6 || !j.drawn ? 1 : Math.min(1, dt * 14);
    const oldX = c.x, oldZ = c.z;
    c.x += (tx - c.x) * k; c.y += (ty - c.y) * k; c.z += (tz - c.z) * k; j.drawn = true;
    c.h = lerpAng(c.h, lerpAng(a.h, b.h, Math.min(u, 1)), k); const v = Math.min(u, 1); c.pitch = a.p + (b.p - a.p) * v; c.roll = a.r + (b.r - a.r) * v;
    c.vf = b.vf; c.vl = b.vl; c.steer = b.st; c.drifting = !!b.d; c.driftDir = b.d || 0; c.charge = b.ch; c.boost = b.b;
    c.air = !!b.a; c.trick = !!b.tk; c.trickT = b.tt; c.spin = b.sp; c.spinAng = a.sa + (b.sa - a.sa) * Math.min(u, 1); c.shield = b.sh;
    c.lap = b.lap; c.progress = b.pr; c.powder = !!b.pw; c.sink = b.sk; c.blind = b.bl;
    c.idx = nearestIdx(c, 80); c.lastIdx = c.idx;
    // Constrain local prediction, but never sweep a reset across the entire track.
    resolveBarriers(c, k === 1 ? c.x : oldX, k === 1 ? c.z : oldZ);
    if (b.fin != null && c.finish == null) { c.finish = b.fin; state.order.push(c); if (!$('results').hidden) renderResults(); }
    while (buf.length > 2 && buf[1].ts < at - 500) buf.shift();
  }
}
// ----- the lobby screen -----
function renderLobby() {
  const inRoom = !!net.room;
  $('onJoin').hidden = inRoom; $('onLobby').hidden = !inRoom; $('onLobbyBtns').hidden = !inRoom;
  $('onJoin').style.display = inRoom ? 'none' : 'grid'; $('onLobby').style.display = inRoom ? 'grid' : 'none';
  const usable = !!zk.cfg;
  $('onBack').textContent = inRoom ? 'Leave room' : '← Menu';
  $('onCreate').disabled = $('onJoinBtn').disabled = $('onQuick').disabled = !usable;
  if (!inRoom) {
    const n = $('onNote');
    n.textContent = zk.cfg === null ? (booted ? 'Online races need an internet connection. ' + offlineText() : 'Connecting…') : !usable ? 'Online races need the game server: run  node server/zklogin-server.mjs  and open http://localhost:8787/' :
      net.note || 'Race up to 3 friends. Empty grid spots are filled by Blizz, Mochi and Tundra. Share the room code or the invite link.';
    n.classList.toggle('err', (!usable && (booted || zk.cfg !== null)) || net.err);
    return;
  }
  const r = net.room, host = r.host === net.you, me = r.players.find(p => p.id === net.you) || {};
  $('onRoomCode').textContent = r.code;
  for (const p of r.players) loadDriver(p.driver);
  const ai = Array.from({ length: 4 - r.players.length }, (_, k) => RIVALS[k]);
  $('onPlayers').innerHTML = r.players.map(p => `<li class="${p.id === net.you ? 'me' : ''}"><span class="dot" style="background:${p.color}"></span>` +
    `<span>${p.name.replace(/[<&]/g, '')}${p.id === r.host ? ' 👑' : ''}${p.id === net.you ? ' <small>(you)</small>' : ''}${p.addr ? ` <small title="${p.addr}">✓ Sui ${p.addr.slice(0, 6)}…</small>` : ''}</span>` +
    `<small>${DRIVERS[p.driver]?.name || 'Lofi'} · ${(KARTS[p.kart] || KARTS.green).name}</small><span class="st ${p.ready || p.id === r.host ? 'ok' : ''}">${p.id === r.host ? 'HOST' : p.ready ? 'READY' : 'NOT READY'}</span></li>`).join('') +
    ai.map(rv => `<li class="ai"><span class="dot" style="background:${rv.color}"></span><span>${rv.name} <small>(rival)</small></span><small>${KARTS[rv.kart].name}</small><span class="st">AI</span></li>`).join('');
  $('onTrack').value = r.track; $('onDiff').value = r.diff;
  $('onTrack').disabled = $('onDiff').disabled = !host || r.state !== 'lobby';
  const allReady = r.players.every(p => p.ready || p.id === r.host);
  $('onStart').hidden = !host; $('onReady').hidden = host;
  $('onStart').disabled = !allReady || r.state !== 'lobby' || startBtn.disabled;
  $('onReady').textContent = me.ready ? 'Not ready' : "I'm ready";
  const n = $('onLobbyNote');
  n.textContent = r.state === 'racing' ? 'Race in progress… the lobby opens again when everyone has finished.' :
    r.public && r.players.length < 2 ? 'Public room: waiting for someone to join through Quick race… (or start now against the rivals)' :
    host ? (allReady ? 'Everyone is ready. Start when you like.' : 'Waiting for players to get ready…') : 'The host picks the track and starts the race.';
  n.classList.toggle('err', false);
}
$('onName').value = (localStorage.getItem('lofi-rally-name') || '').slice(0, 18);
async function netEnter(kind) {
  const name = myName(); try { localStorage.setItem('lofi-rally-name', name); } catch (e) {}
  const code = $('onCode').value.trim().toUpperCase();
  if (kind === 'join' && !/^[A-Z]{4}$/.test(code)) return netNote('Room codes are 4 letters.', true);
  netNote('Connecting…');
  try { await netConnect(); } catch (e) { return netNote(e.message, true); }
  netSend({ t: kind, code, name, kart: unlocked('kart', settings.kart) ? settings.kart : 'green', driver: settings.driver, fur: settings.fur, addr: zk.session ? zk.session.address : '', track: currentTrack });
}
$('onBack').addEventListener('click', () => { if (net.room) netLeave(); showMenu('home'); });
$('onCreate').addEventListener('click', () => netEnter('create'));
$('onQuick').addEventListener('click', () => netEnter('quick'));
$('onQuick').disabled = false;
$('onJoinBtn').addEventListener('click', () => netEnter('join'));
$('onCode').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); netEnter('join'); } });
$('onCopy').addEventListener('click', async () => {
  const link = location.origin + '/?room=' + net.room.code;
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try { return await navigator.share({ title: 'Lofi Rally', text: 'Race me in Lofi Rally! Room ' + net.room.code, url: link }); } catch (e) { if (e.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText(link); $('onCopy').textContent = 'Copied ✓'; setTimeout(() => { $('onCopy').textContent = 'Invite friends'; }, 2500); } catch (e) { netNote('Invite link: ' + link); }
});
$('onKart').addEventListener('click', () => openCollection('kart','online'));
$('onReady').addEventListener('click', () => { const me = net.room && net.room.players.find(p => p.id === net.you); netSend({ t: 'set', ready: !(me && me.ready) }); });
$('onStart').addEventListener('click', () => netSend({ t: 'start' }));
$('onTrack').addEventListener('change', e => netSend({ t: 'host', track: e.target.value }));
$('onDiff').addEventListener('change', e => netSend({ t: 'host', diff: e.target.value }));

