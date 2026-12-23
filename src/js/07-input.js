// ---------- input ----------
// phones and tablets (or ?touch=1 to try the touch layout on a computer)
const TOUCH = document.body.classList.contains('touch');
const portraitScreen = matchMedia('(orientation: portrait)');
const rotationBlocked = () => TOUCH && portraitScreen.matches;
const HAPTIC = { bonk: 40, spin: [60, 40, 60], boost: 25, pickup: 15, splat: 50, land: 30, block: 30 };
async function enterFullscreen() {
  if (!TOUCH) return;
  try { if (!document.fullscreenElement && document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen({ navigationUI: 'hide' }); } catch (e) {}
  // Some browsers only allow locking in fullscreen. The CSS gate works without it.
  try { await screen.orientation?.lock?.('landscape'); } catch (e) {}
}
const keys = {};
const touch = { gas: false, brake: false, drift: false, item: false };
let activeSteering = 'slide';
addEventListener('keydown', e => {
  if (e.target && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;   // typing a name or room code
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  if (net.lost) return;   // the reconnect prompt is up
  keys[e.code] = true;
  if ((e.code === 'Escape' || e.code === 'KeyP') && !e.repeat && (state.mode === 'race' || state.mode === 'count') && $('results').hidden) { togglePause(); return; }
  if (state.paused) return;
  if (e.code === 'KeyR' && state.mode === 'race' && car.finish == null) resetToTrail(car);
  if (state.mode === 'race' && net.racing && /^Digit[123]$/.test(e.code) && !e.repeat) sendEmote(['👋', '❄️', '📯'][+e.code.slice(5) - 1]);
  if (e.code === 'KeyE' && !e.repeat && state.mode === 'race' && car.finish == null && car.spin <= 0) useItem(car);
  if (state.mode === 'menu' && e.code === 'Escape' && !$('menu').hidden && !$('menuBack').hidden && !e.repeat) {
    $('menuBack').click(); return;
  }
  if (e.code === 'Enter' && e.target.tagName !== 'BUTTON') {   // a focused button handles Enter itself
    if (!$('results').hidden) $('again').click();
    else if (state.mode === 'menu' && !$('scrTrack').hidden) $('toKart').click();
    else if (state.mode === 'menu' && !$('scrKart').hidden) $('start').click();
  }
  if (state.mode === 'menu' && !$('menu').hidden && !$('scrKart').hidden && !e.repeat) {
    if (e.target.closest?.('#driverPick') && ['ArrowLeft','ArrowRight'].includes(e.code)) {
      const choices = [...$('driverPick').querySelectorAll('button:enabled')];
      const step = e.code === 'ArrowLeft' ? -1 : 1;
      const next = choices[(choices.indexOf(e.target) + step + choices.length) % choices.length];
      next.focus(); next.click(); return;
    }
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') cycleKart(-1);
    if (e.code === 'ArrowRight' || e.code === 'KeyD') cycleKart(1);
    if (e.code === 'Backspace') showMenu(menuParent('kart'));
  }
});
addEventListener('keyup', e => { keys[e.code] = false; });
// Keep the original thumb as the centre until it lifts. A second finger can
// operate other controls without moving the centre or stealing steering.
const steerPad = { id: null, x0: 0, target: 0, v: 0, travel: 0, range: 70 };
const steerZone = document.getElementById('steerZone'), steerKnob = document.getElementById('steerKnob');
function resetSteering() {
  steerPad.id = null;
  steerPad.target = steerPad.v = 0;
  steerKnob.style.removeProperty('--steer-x');
  steerZone.classList.remove('on');
}
function resetControls() {
  resetSteering();
  for (const k in keys) keys[k] = false;
  for (const k in touch) touch[k] = false;
  document.querySelectorAll('#touch button.on').forEach(b => b.classList.remove('on'));
}
addEventListener('blur', resetControls);
function thumbSteer(dx, range, dead = 6) {
  // Ignore resting thumb movement, then ease into fine course corrections.
  const t = clamp((Math.abs(dx) - dead) / (range - dead), 0, 1);
  return t ? Math.sign(dx) * t * (.55 + .45 * t) : 0;
}
function sampleSteering(dt) {
  const pad = steerPad;
  if (pad.v === pad.target) return pad.v;
  // Smooth the onset over ~30 ms at any frame rate. Unwind faster and
  // never keep steering in the old direction after a countersteer.
  if (pad.v * pad.target < 0) pad.v = 0;
  const tau = activeSteering === 'arrows' ? .065 : activeSteering === 'tilt' ? .055
    : Math.abs(pad.target) < Math.abs(pad.v) ? .014 : .03;
  pad.v += (pad.target - pad.v) * (1 - Math.exp(-dt / tau));
  if (Math.abs(pad.target - pad.v) < .002) pad.v = pad.target;
  return pad.v;
}
{
  steerZone.addEventListener('pointerdown', e => {
    e.preventDefault();
    if (activeSteering !== 'slide' || steerPad.id !== null || rotationBlocked()) return;
    initAudio();
    steerPad.id = e.pointerId;
    steerPad.x0 = e.clientX;
    const width = steerKnob.parentElement.clientWidth;
    steerPad.travel = (width - steerKnob.offsetWidth) / 2 - 4;
    steerPad.range = clamp(width * .41, 58, 82) / clamp(settings.sens || 1, .5, 1.7);
    steerZone.classList.add('on');
    try { steerZone.setPointerCapture(e.pointerId); } catch (err) {}
  });
  steerZone.addEventListener('pointermove', e => {
    if (e.pointerId !== steerPad.id) return;
    const target = thumbSteer(e.clientX - steerPad.x0, steerPad.range);
    if (target === steerPad.target) return;
    steerPad.target = target;
    if (!target) steerPad.v = 0;
    steerKnob.style.setProperty('--steer-x', (target * steerPad.travel) + 'px');
  });
  const end = e => {
    if (e.pointerId === steerPad.id) resetSteering();
  };
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) steerZone.addEventListener(event, end);
}
document.querySelectorAll('#touch button[data-k]').forEach(b => {
  const k = b.dataset.k;
  const on = e => {
    e.preventDefault(); touch[k] = true; b.classList.add('on');
    if (k === 'item' && state.mode === 'race' && car.finish == null && car.spin <= 0) useItem(car);
  };
  const off = e => { e.preventDefault(); touch[k] = false; b.classList.remove('on'); };
  b.addEventListener('pointerdown', e => { try { b.setPointerCapture(e.pointerId); } catch (err) {} on(e); }); b.addEventListener('pointerup', off);
  b.addEventListener('pointercancel', off); b.addEventListener('lostpointercapture', off);
  b.addEventListener('contextmenu', e => e.preventDefault());
});
function readInput(dt) {
  if (rotationBlocked()) return { throttle: 0, brake: 0, steer: 0, drift: false };
  const left = keys.KeyA || keys.ArrowLeft, right = keys.KeyD || keys.ArrowRight;
  const keySteer = (right ? 1 : 0) - (left ? 1 : 0);
  return {
    // on touch screens the gas is automatic (hold BRAKE to slow down or reverse)
    throttle: (keys.KeyW || keys.ArrowUp || touch.gas || (TOUCH && settings.autoGas && !touch.brake)) ? 1 : 0,
    brake: (keys.KeyS || keys.ArrowDown || touch.brake) ? 1 : 0,
    steer: keySteer || sampleSteering(dt),
    drift: !!(keys.Space || keys.ShiftLeft || keys.ShiftRight || touch.drift),
  };
}
// during the countdown the DRIFT button is the GO button: pressing it counts as revving for the rocket start
function gasHeld() { return !!(keys.KeyW || keys.ArrowUp || touch.gas || (TOUCH && touch.drift)); }

