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
  if (dailyPending) { $('dailyCard').innerHTML = '<span>🎲 Drawing today\'s challenge on Sui…</span>'; return; }
  const d = dailyDef(), c = DAILY_CONDS[d.cond], left = 24 - new Date().getUTCHours();
  let best = null; try { best = parseFloat(localStorage.getItem('lofi-rally-best-' + d.key)); } catch (e) {}
  $('dailyCard').innerHTML = `<span>❄️ <b>Daily challenge</b> · ${TRACKS[d.track].name} · ${(KARTS[d.kart] || KARTS.green).name} · <b>${c.label}</b><br><small>${c.desc} ${best ? 'Your best today: ' + fmt(best) + '. ' : ''}New challenge in ${left} h.</small>` +
    (d.onChain ? `<br><small>🎲 Drawn on Sui by <code>sui::random</code>${d.tx ? ` · <a href="https://suiscan.xyz/testnet/tx/${d.tx}" target="_blank" rel="noopener">see the draw</a>` : ''}</small>` : '') + `</span>` +
    `<button type="button" class="go" id="dailyGo">Play</button>`;
  $('dailyGo').addEventListener('click', () => startDaily());
}
async function startDaily(ghostData) {
  if (dailyPending) return;
  const d = dailyDef();
  if (!state.daily) state.dailyPrev = { kart: settings.kart, mode: settings.mode };
  state.daily = d;
  settings.kart = d.kart; settings.mode = 'trial';
  if (currentTrack !== d.track) { startBtn.disabled = true; try { await selectTrack(d.track); } finally { startBtn.disabled = false; } }
  assignKarts(); applyCond(d.cond); applyMode(); loadBest(); loadGhost();
  if (ghostData) ghost.data = ghostData;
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

