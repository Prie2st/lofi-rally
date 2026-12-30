// ---------- loading screen: done once the first track and the first karts are in ----------
let bootTrack = false;
function bootCheck() { if (S && kartKit && kartKit.green && driverModels.has('lofi')) { loaderDone(); askSignIn(); } }
setTimeout(loaderDone, 45000);   // never trap anyone behind the loader

// ---------- pause ----------
if (TOUCH) {
  const resetOnRotate = () => {
    if (!rotationBlocked()) {
      if (settings.steering === 'tilt' && activeSteering !== 'tilt') chooseSteering('tilt', true);
      return;
    }
    document.activeElement?.blur?.();
    resetControls();
    if (!net.racing && $('pauseMenu').hidden && $('results').hidden) togglePause(true);
  };
  if (portraitScreen.addEventListener) portraitScreen.addEventListener('change', resetOnRotate);
  else portraitScreen.addListener(resetOnRotate);
  addEventListener('keydown', e => {
    if (rotationBlocked()) e.stopImmediatePropagation();
  }, true);
}
function togglePause(force) {
  if (net.lost) return renderLost();   // the reconnect prompt stays up until you're back or you quit
  const want = force != null ? force : $('pauseMenu').hidden;
  if (want) {
    if (!(state.mode === 'race' || state.mode === 'count')) return;
    const online = !!net.racing;
    state.paused = !online;   // an online race can't stop for one player
    $('pauseTitle').textContent = online ? 'Race menu' : 'Paused';
    $('pauseNote').textContent = online ? 'Online races keep going while this menu is open.' : '';
    $('pRestart').hidden = online; $('pSettings').hidden = $('pResume').hidden = false; $('pResume').textContent = 'Resume';
    $('pQuit').textContent = online ? 'Leave race' : 'Quit to menu';
    $('pauseMenu').hidden = false;
    if (state.paused && audio.ctx) audio.ctx.suspend();
    resetControls();
    $('pResume').focus({ preventScroll: true });
  } else {
    $('pauseMenu').hidden = true; state.paused = false;
    settingsHome();
    if (activeSteering === 'tilt') centreTilt();
    if (audio.ctx) audio.ctx.resume();
  }
}
$('pauseBtn').addEventListener('click', () => togglePause(true));
$('pResume').addEventListener('click', () => net.lost ? netRetry() : togglePause(false));
$('pRestart').addEventListener('click', () => { togglePause(false); if (state.daily) startDaily(); else if (settings.mode === 'cup' && cup) startCupRace(); else startRun(); });
$('pSettings').addEventListener('click', () => { $('pauseSettings').appendChild($('setForm')); if ($('setForm').dataset.tab === 'about') settingsTab('controls'); syncSettings(); });
$('pQuit').addEventListener('click', () => {
  if (net.lost) return netQuitLost();
  togglePause(false); saveLaps();   // laps already driven still count
  if (net.racing) { netRetire(); netEndRace(); return showMenu('online'); }
  cup = null; state.mode = 'menu'; clearDaily(); showMenu('home'); gridUp(); camInit = false;
});
document.addEventListener('visibilitychange', () => {   // switching apps or taking a call pauses the race
  if (document.hidden) resetControls();
  if (document.hidden && (state.mode === 'race' || state.mode === 'count') && !net.racing && $('pauseMenu').hidden && $('results').hidden) togglePause(true);
});

// ---------- first-race tutorial ----------
const tut = { on: false, step: 0, t: 0, flags: {}, endT: 0 };
const TUT_STEPS = () => TOUCH ? [
  [activeSteering === 'tilt' ? 'Tilt left or right to steer' : activeSteering === 'arrows' ? 'Hold the arrows to steer' :
    settings.lefty ? 'Slide your right thumb to steer' : 'Slide your left thumb to steer',
    settings.autoGas ? 'Gas is automatic. BRAKE slows you down.' : 'Hold GAS to go and BRAKE to slow down.'],
  ['Hold DRIFT in a corner, then let go', 'Longer drifts give bigger boosts.'],
  ['Drive through an ice crystal', 'It gives you an item. You can carry three.'],
  ['Tap your item to use it', 'Snowballs chase the kart ahead.'],
] : [
  ['Steer with A / D or ← →', 'W or ↑ is the gas, S or ↓ the brake.'],
  ['Hold Space in a corner, then let go', 'Longer drifts give bigger boosts.'],
  ['Drive through an ice crystal', 'It gives you an item. You can carry three.'],
  ['Press E to use it', 'Snowballs chase the kart ahead.'],
];
function tutStart() {
  let seen = false; try { seen = !!localStorage.getItem('lofi-rally-tutorial'); } catch (e) {}
  if (seen || net.racing || state.daily || settings.mode === 'cup') { tut.on = false; $('tutor').hidden = true; tutPoint(null); return; }
  Object.assign(tut, { on: true, step: 0, t: 0, flags: {}, endT: 0 }); tutRender();
}
// ring the control the current tip is about
function tutPoint(step) {
  document.querySelectorAll('.tutTarget').forEach(e => e.classList.remove('tutTarget'));
  const at = TOUCH ? { 0: activeSteering === 'tilt' ? '#tiltCentre' : activeSteering === 'arrows' ? '#steerArrows' : '.steerHint', 1: '#tDrift', 3: '#tItem' }[step] : { 3: '#slot' }[step];
  if (at) document.querySelector(at).classList.add('tutTarget');
}
function tutDone() { tut.on = false; $('tutor').hidden = true; tutPoint(null); try { localStorage.setItem('lofi-rally-tutorial', '1'); } catch (e) {} }
function tutFlag(k) { if (tut.on) tut.flags[k] = true; }
function tutRender() {
  const steps = TUT_STEPS(), done = tut.step >= steps.length;
  $('tutor').hidden = false; tutPoint(done ? null : tut.step);
  $('tutText').textContent = done ? 'You’re ready! 🎉' : steps[tut.step][0];
  $('tutHint').textContent = done ? (TOUCH ? 'Tip: tap GO when the countdown shows “1” for a rocket start.' : 'Tip: press W when the countdown shows “1” for a rocket start.') : steps[tut.step][1];
  $('tutDots').innerHTML = steps.map((_, i) => `<i class="${i < tut.step ? 'on' : ''}"></i>`).join('');
}
function tutTick(dt) {
  if (!tut.on || state.mode !== 'race' || state.paused) return;
  const trial = settings.mode === 'trial', steps = TUT_STEPS().length;
  if (tut.step >= steps) { tut.endT += dt; if (tut.endT > 4) tutDone(); return; }
  let next = false;
  if (tut.step === 0) { if (Math.abs(car.steer) > 0.35) tut.t += dt; next = tut.t > 0.7; }
  else if (tut.step === 1) next = !!tut.flags.drift;
  else if (tut.step === 2) next = trial || !!car.item;
  else if (tut.step === 3) next = trial || !!tut.flags.used;
  if (next) { tut.step++; tut.t = 0; if (trial && tut.step === 2) tut.step = steps; play('pickup'); tutRender(); }
}
$('tutSkip').addEventListener('click', tutDone);

// ---------- first race on a phone: choose how to steer ----------
const steerAsked = () => { try { return !!(localStorage.getItem('lofi-rally-steer') || localStorage.getItem('lofi-rally-tutorial')); } catch (e) { return true; } };
function askSteering() {   // true: the race waits for an answer, then starts itself
  if (!TOUCH || net.room || steerAsked()) return false;
  $('steerPickNote').textContent = 'You can change this any time in Settings.';
  $('steerPick').hidden = false;
  return true;
}
$('steerPick').addEventListener('click', async e => {
  const b = e.target.closest('[data-steer]'); if (!b) return;
  const mode = b.dataset.steer, cards = [...$('steerPick').querySelectorAll('button')], waiting = () => $('steerHelp').textContent.startsWith('Hold your device');
  cards.forEach(c => { c.disabled = true; });
  if (mode === 'tilt') $('steerPickNote').textContent = 'Hold your phone level for a moment…';
  await chooseSteering(mode);
  for (let i = 0; mode === 'tilt' && i < 35 && activeSteering !== 'tilt' && waiting(); i++) await new Promise(r => setTimeout(r, 100));
  cards.forEach(c => { c.disabled = false; });
  if (activeSteering !== mode) { $('steerPickNote').textContent = $('steerHelp').textContent.split('. ')[0] + '. Pick Slide or Arrows, or try Tilt again.'; return; }
  try { localStorage.setItem('lofi-rally-steer', mode); } catch (err) {}
  $('steerPick').hidden = true;
  startRun();
});

// ---------- stuck in deep snow or against a rail: offer a way back ----------
let stuckT = 0;
function updateStuck(dt) {
  const driving = state.mode === 'race' && car.finish == null && car.spin <= 0 && !car.air;
  const trying = gasHeld() || (TOUCH && settings.autoGas && !touch.brake);
  const slow = Math.abs(car.vf) < 4 && state.now > 3 && (trying || car.powder), off = car.powder && !car.packed;
  stuckT = driving && (slow || off) ? stuckT + dt * (slow ? 1 : .75) : 0;
  const show = stuckT > 2.2;
  if ($('toTrack').hidden === show) $('toTrack').hidden = !show;
}
$('toTrack').addEventListener('click', () => {
  $('toTrack').hidden = true; stuckT = 0;
  if (state.mode === 'race' && !state.paused && car.finish == null) resetToTrail(car);
});
if (!TOUCH) $('toTrack').innerHTML = 'Back to track <kbd>R</kbd>';

// ---------- settings ----------
// one form in tabs, shared by the settings screen and the pause menu
function settingsHome() { if ($('setForm').parentElement !== $('scrSettings')) $('scrSettings').querySelector('.scrHead').after($('setForm')); }
function settingsTab(tab) {
  $('setForm').dataset.tab = tab;
  document.querySelectorAll('[data-tab-to]').forEach(b => { const on = b.dataset.tabTo === tab; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
}
document.querySelectorAll('[data-tab-to]').forEach(b => b.addEventListener('click', () => settingsTab(b.dataset.tabTo)));
settingsTab('controls');
function applyGfx() {
  quality.mode = Object.hasOwn(budgets, settings.gfx) ? settings.gfx : 'sharp';
  quality.min = { sharp: 0, balanced: 1, battery: 4 }[quality.mode];
  quality.max = { sharp: 2, balanced: 4, battery: 4 }[quality.mode];
  applyQuality(quality.min);
  $('gfxHint').textContent = {
    sharp: 'Keeps full resolution up to 4K. Adjusts shadows to keep up with the race.',
    balanced: 'Adjusts shadows and resolution for smoother racing.',
    battery: 'Uses a smaller image and simple shadows to save power.'
  }[quality.mode];
}
function applyLayout() {
  document.body.classList.toggle('lefty', !!(TOUCH && settings.lefty));
  document.body.classList.toggle('manualGas', !!(TOUCH && !settings.autoGas));
}
function applyVolumes() {
  if (!audio.ctx) return;
  audio.music.gain.setTargetAtTime(0.42 * settings.music, audio.ctx.currentTime, 0.05);
  audio.sfx.gain.setTargetAtTime(0.9 * settings.sfx, audio.ctx.currentTime, 0.05);
}
function syncSettings() {
  document.querySelectorAll('[data-set]').forEach(g => {
    const value = g.dataset.set === 'steering' ? activeSteering : settings[g.dataset.set];
    for (const b of g.querySelectorAll('button')) {
      b.classList.toggle('on', value === b.dataset.val);
      b.setAttribute('aria-pressed', String(value === b.dataset.val));
    }
  });
  $('setSens').value = Math.round((settings.sens || 1) * 100); $('setAutoGas').checked = !!settings.autoGas; $('setLefty').checked = !!settings.lefty;
  $('setMusic').value = Math.round(settings.music * 100); $('setSfx').value = Math.round(settings.sfx * 100);
}
document.querySelectorAll('[data-set]').forEach(g => g.addEventListener('click', e => {
  const b = e.target.closest('[data-val]'); if (!b) return;
  if (g.dataset.set === 'steering') return chooseSteering(b.dataset.val);
  settings[g.dataset.set] = b.dataset.val; saveSettings(); syncSettings();
  if (g.dataset.set === 'gfx') applyGfx();
  if (g.dataset.set === 'map') applyMap();
}));
function applyMap() { document.body.classList.toggle('noMap', settings.map === 'off'); }
applyMap();
$('setSens').addEventListener('input', e => { settings.sens = e.target.value / 100; saveSettings(); });
$('setAutoGas').addEventListener('change', e => { settings.autoGas = e.target.checked; saveSettings(); applyLayout(); });
$('setLefty').addEventListener('change', e => { settings.lefty = e.target.checked; saveSettings(); applyLayout(); });
$('setMusic').addEventListener('input', e => { settings.music = e.target.value / 100; saveSettings(); applyVolumes(); });
$('setSfx').addEventListener('input', e => { settings.sfx = e.target.value / 100; saveSettings(); applyVolumes(); });
$('setTutorial').addEventListener('click', () => { try { localStorage.removeItem('lofi-rally-tutorial'); } catch (e) {} $('setTutorial').textContent = 'It plays in your next race ✓'; });
$('toSettings').addEventListener('click', () => showMenu('settings'));
$('setBack').addEventListener('click', () => showMenu(menuMain));
applyGfx(); applyLayout(); syncSettings();
if (TOUCH && !(rotationBlocked() && settings.steering === 'tilt')) chooseSteering(settings.steering, true);

// ---------- online emotes ----------
const emoteTex = {};
function showEmote(c, e) {
  const tex = emoteTex[e] || (emoteTex[e] = (() => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 128; const g = cv.getContext('2d');
    g.font = '96px system-ui, "Apple Color Emoji", "Segoe UI Emoji", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(e, 64, 70);
    const t = new THREE.CanvasTexture(cv); t.encoding = THREE.sRGBEncoding; return t;
  })());
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  sp.scale.set(1.6, 1.6, 1); sp.position.y = 5; c.vis.group.add(sp);
  const t0 = performance.now();
  const rise = () => { const k = (performance.now() - t0) / 2000; sp.position.y = 5 + k * 1.5; sp.material.opacity = 1 - Math.max(0, k - 0.6) / 0.4;
    if (k < 1) requestAnimationFrame(rise); else c.vis.group.remove(sp); };
  requestAnimationFrame(rise);
  play('taunt');
}
function sendEmote(e) {
  if (!net.racing) return;
  showEmote(car, e);
  netSend({ t: 'ev', k: 'emote', who: netKey(car), e });
}
$('emotes').addEventListener('click', e => { const b = e.target.closest('[data-emote]'); if (b) sendEmote(b.dataset.emote); });

