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
const touch = { left: false, right: false, gas: false, brake: false, drift: false, item: false };
addEventListener('keydown', e => {
  if (e.target && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;   // typing a name or room code
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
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
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
// slide-to-steer: the first touch on the left half sets the centre; sliding ±70 px is full lock
const steerPad = { id: null, x0: 0, v: 0 };
{
  const zone = document.getElementById('steerZone'), knob = document.getElementById('steerKnob');   // ($ isn't defined yet here)
  const move = e => {
    if (e.pointerId !== steerPad.id) return;
    steerPad.v = clamp((e.clientX - steerPad.x0) / (70 / (settings.sens || 1)), -1, 1);
    const travel = Math.max(1, (knob.parentElement.clientWidth - knob.offsetWidth) / 2 - 5);
    knob.style.transform = `translateX(${steerPad.v * travel}px)`;
  };
  const end = e => {
    if (e.pointerId !== steerPad.id) return;
    steerPad.id = null; steerPad.v = 0; knob.style.transform = ''; zone.classList.remove('on');
  };
  zone.addEventListener('pointerdown', e => {
    e.preventDefault(); initAudio();
    steerPad.id = e.pointerId; steerPad.x0 = e.clientX; steerPad.v = 0; zone.classList.add('on');
    try { zone.setPointerCapture(e.pointerId); } catch (err) {}
  });
  zone.addEventListener('pointermove', move);
  zone.addEventListener('pointerup', end); zone.addEventListener('pointercancel', end);
}
document.querySelectorAll('#touch button').forEach(b => {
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
function readInput() {
  if (rotationBlocked()) return { throttle: 0, brake: 0, steer: 0, drift: false };
  const left = keys.KeyA || keys.ArrowLeft || touch.left, right = keys.KeyD || keys.ArrowRight || touch.right;
  const keySteer = (right ? 1 : 0) - (left ? 1 : 0);
  return {
    // on touch screens the gas is automatic (hold BRAKE to slow down or reverse)
    throttle: (keys.KeyW || keys.ArrowUp || touch.gas || (TOUCH && settings.autoGas && !touch.brake)) ? 1 : 0,
    brake: (keys.KeyS || keys.ArrowDown || touch.brake) ? 1 : 0,
    steer: keySteer || steerPad.v,
    drift: !!(keys.Space || keys.ShiftLeft || keys.ShiftRight || touch.drift),
  };
}
// during the countdown the DRIFT button is the GO button: pressing it counts as revving for the rocket start
function gasHeld() { return !!(keys.KeyW || keys.ArrowUp || touch.gas || (TOUCH && touch.drift)); }

