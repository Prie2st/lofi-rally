// ---------- daily challenge: same track, kart and twist for everyone today; its own on-chain board ----------
const DAILY_CONDS = {
  ice: { label: 'Black ice', desc: 'Grip is way down. Brake early, drift gently.', grip: 0.55, top: 1, acc: 1 },
  turbo: { label: 'Turbo snow', desc: 'Every kart is 15% faster. Hold on.', grip: 1, top: 1.15, acc: 1.25 },
  blizzard: { label: 'Blizzard', desc: 'Thick snow and fog. Learn the corners.', grip: 0.9, top: 1, acc: 1 },
  night: { label: 'Night run', desc: 'Race by headlight under the stars.', grip: 1, top: 1, acc: 1 },
};
// Today's pick comes from lofi_rally::daily on Sui: a number drawn once a day by sui::random (server/daily.mjs makes
// sure it is drawn). Without the game server it falls back to a hash of the date.
let dailyChain = null, dailyPending = true;
function dailyDef(d = new Date()) {
  const ymd = d.toISOString().slice(0, 10).replace(/-/g, ''), day = Math.floor(d.getTime() / 86400000);
  const onChain = !!(dailyChain && dailyChain.day === day);
  let h = 2166136261;
  if (onChain) h = Number(BigInt(dailyChain.seed) & 0xffffffffn);   // keep in step with dailyTrack in server/daily.mjs
  else for (const ch of 'lofi' + ymd) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  const track = ['snow', 'bridge', 'circuit'][h % 3], kart = ['green', 'pink', 'red', 'blue', 'frame'][(h >>> 4) % 5], cond = Object.keys(DAILY_CONDS)[(h >>> 8) % 4];
  return { ymd, track, kart, cond, key: `d${ymd}:${track}`, onChain, tx: onChain ? dailyChain.tx : '' };
}
async function loadDailyDraw() {
  try {
    const r = await fetch(API + '/api/daily', { cache: 'no-store' });
    if (r.ok) { const d = await r.json(); if (d && d.seed != null) dailyChain = d; }
  } catch (e) {}
  dailyPending = false;
  if (!state.daily) renderDaily();
}
const COND_DEFAULT = { grip: 1, top: 1, acc: 1 };
let headlight = null, condSaved = null;
function applyCond(id) {
  const c = id ? DAILY_CONDS[id] : null;
  Object.assign(COND, c ? { grip: c.grip, top: c.top, acc: c.acc } : COND_DEFAULT);
  const hemi = scene.children.find(o => o.isHemisphereLight);
  if (!condSaved) condSaved = { bg: scene.background.clone(), fogC: scene.fog.color.clone(), near: scene.fog.near, far: scene.fog.far, hemi: hemi.intensity, sun: sun.intensity };
  scene.background.copy(condSaved.bg); scene.fog.color.copy(condSaved.fogC); scene.fog.near = condSaved.near; scene.fog.far = condSaved.far;
  hemi.intensity = condSaved.hemi; sun.intensity = condSaved.sun;
  if (headlight) { headlight.parent && headlight.parent.remove(headlight); headlight = null; }
  sky.material.uniforms.zenith.value.set(id === 'night' ? 0x030915 : id === 'blizzard' ? 0xadc7db : 0x0872df);
  if (id === 'blizzard') { scene.background.set(0xdfe8f0); scene.fog.color.set(0xdfe8f0); scene.fog.near = 12; scene.fog.far = 110; }
  if (id === 'night') {
    scene.background.set(0x0b1626); scene.fog.color.set(0x0b1626); scene.fog.near = 25; scene.fog.far = 170; hemi.intensity = 0.28; sun.intensity = 0.18;
    headlight = new THREE.SpotLight(0xfff1d6, 2.2, 70, 0.55, 0.5, 1.2); headlight.position.set(0, 2, 1.5);
    headlight.target.position.set(0, 0, 20); car.vis.group.add(headlight, headlight.target);
  }
}
function renderDaily() {
  if (dailyPending) { $('dailyCard').innerHTML = '<p class="dayWait">🎲 Drawing today\'s challenge on Sui…</p>'; return; }
  const d = dailyDef(), c = DAILY_CONDS[d.cond];
  let best = null; try { best = parseFloat(localStorage.getItem('lofi-rally-best-' + d.key)); } catch (e) {}
  $('dailyCard').innerHTML = `<div class="dayScene" style="--scene:url(track-${d.track}.jpg)"><span class="dayCond">${DAILY_ICONS[d.cond]} ${c.label}</span><b>${TRACKS[d.track].name}</b></div>
    <div class="dayInfo"><p>${c.desc}</p><div class="dayKart"><i class="rideArt"></i><span>Everyone drives the<b>${(KARTS[d.kart] || KARTS.green).name}</b></span></div>
      <div class="dayFacts"><span>Your best<b>${best ? fmt(best) : '--:--'}</b></span><span>Ends in<b id="dayClock">${dayLeft()}</b></span></div></div>
    <div class="dayBoard"><h3>Today's top three</h3><ol id="dayTop"></ol></div>
    ${d.onChain ? `<small class="dayDraw">🎲 Drawn on Sui, so nobody can pick an easy one${d.tx ? ` · <a href="https://suiscan.xyz/testnet/tx/${d.tx}" target="_blank" rel="noopener">see the draw</a>` : ''}</small>` : '<small class="dayDraw"></small>'}
    <button type="button" class="go" id="dailyGo">Play</button>`;
  rideArt($('dailyCard').querySelector('.rideArt'), d.kart);
  $('dailyGo').addEventListener('click', () => startDaily());
  if (menuNow === 'daily') renderDailyTop(d.key);
}
const DAILY_ICONS = { ice: '🧊', turbo: '⚡', blizzard: '🌨️', night: '🌙' };
function dayLeft() {
  const s = Math.max(0, Math.floor((86400000 - Date.now() % 86400000) / 1000));
  return [s / 3600, s / 60 % 60, s % 60].map(v => String(Math.floor(v)).padStart(2, '0')).join(':');
}
async function renderDailyTop(key) {
  const list = $('dayTop'), line = (n, name, t, cls = '') => `<li class="${cls}"><span>${n}</span><b>${name}</b><i>${t}</i></li>`;
  const show = rows => { if (list.isConnected) list.innerHTML = [0, 1, 2].map(i => rows[i] ? line(i + 1, rows[i].name.replace(/[<&]/g, ''), fmt(rows[i].lapMs / 1000), zk.session && rows[i].player === zk.session.address ? 'me' : '') : line(i + 1, 'Open spot', '--:--', 'open')).join(''); };
  show((boardCache && boardCache[key]) || []);
  if (!chain()) return;
  try { boardCache = await readBoards(); show(boardCache[key] || []); } catch (e) {}   // offline: keep what we have
}
let dayShown = Math.floor(Date.now() / 86400000);
setInterval(() => {
  const clock = $('dayClock'), day = Math.floor(Date.now() / 86400000);
  if (clock) clock.textContent = dayLeft();
  if (day !== dayShown && !state.daily) { dayShown = day; dailyPending = true; renderDaily(); loadDailyDraw(); }   // midnight UTC: a new challenge
}, 1000);
async function startDaily(ghostData) {
  if (dailyPending) return;
  const rival = ghostData || (state.daily && ghost.data && ghost.data.friend ? ghost.data : null);   // racing again keeps a friend's ghost
  const d = dailyDef();
  if (!state.daily) state.dailyPrev = { kart: settings.kart, mode: settings.mode };
  state.daily = d;
  settings.kart = d.kart; settings.mode = 'trial';
  if (currentTrack !== d.track) { startBtn.disabled = true; try { await selectTrack(d.track); } finally { startBtn.disabled = false; } }
  assignKarts(); applyCond(d.cond); applyMode(); loadBest(); loadGhost();
  if (rival) ghost.data = { ...rival, friend: true };
  startRun();
  flash(`DAILY CHALLENGE<small>${DAILY_CONDS[d.cond].label} · ${(KARTS[d.kart] || KARTS.green).name}</small>`, 2.4);
}
function clearDaily() {
  if (!state.daily) return;
  const p = state.dailyPrev || {}; state.daily = null;
  settings.kart = p.kart || settings.kart; settings.mode = p.mode || 'race';
  applyCond(null); assignKarts(); applyMode(); loadBest(); loadGhost(); syncOptions(); renderDaily();
}
renderDaily();

