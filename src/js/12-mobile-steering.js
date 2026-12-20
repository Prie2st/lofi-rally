// The two arrows share capture so a thumb can cross the gap without lifting.
const steerArrows = $('steerArrows');
function arrowDirection(e) {
  if (steerPad.id !== e.pointerId || activeSteering !== 'arrows') return;
  const box = steerArrows.getBoundingClientRect();
  const dx = e.clientX - box.left - box.width / 2;
  const outside = Math.abs(dx) > box.width / 2 + 14 || e.clientY < box.top - 18 || e.clientY > box.bottom + 18;
  const direction = outside || Math.abs(dx) < 3 ? 0 : Math.sign(dx);
  steerPad.target = direction;
  if (!direction) steerPad.v = 0;
  steerArrows.firstElementChild.classList.toggle('on', direction < 0);
  steerArrows.lastElementChild.classList.toggle('on', direction > 0);
}
steerArrows.addEventListener('pointerdown', e => {
  e.preventDefault();
  if (activeSteering !== 'arrows' || steerPad.id !== null || rotationBlocked()) return;
  steerPad.id = e.pointerId;
  try { steerArrows.setPointerCapture(e.pointerId); } catch (err) {}
  arrowDirection(e);
});
steerArrows.addEventListener('pointermove', arrowDirection);
for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  steerArrows.addEventListener(event, e => {
    if (activeSteering !== 'arrows' || steerPad.id !== e.pointerId) return;
    resetSteering();
    for (const b of steerArrows.children) b.classList.remove('on');
  });
}
steerArrows.addEventListener('contextmenu', e => e.preventDefault());

const steeringHelp = {
  slide: 'Slide your thumb to turn. Lift to straighten up.',
  arrows: 'Hold an arrow to turn. Slide across to switch direction.',
  tilt: 'Lower the left or right edge to turn. Tap Centre during a race to reset your grip.'
};
const tilt = { request: 0, timer: null, angle: null, position: 0, centre: 0 };
function setSteering(mode, save) {
  resetControls();
  activeSteering = mode;
  document.body.classList.toggle('steerArrows', mode === 'arrows');
  document.body.classList.toggle('steerTilt', mode === 'tilt');
  if (save) { settings.steering = mode; saveSettings(); }
  $('steerHelp').textContent = steeringHelp[mode];
  syncSettings();
  if (tut.on) tutRender();
}
function centreTilt() {
  tilt.centre = tilt.position;
  resetSteering();
  $('tiltCentre').style.removeProperty('--tilt');
}
$('tiltCentre').addEventListener('click', centreTilt);

// Project gravity onto the display's horizontal axis. Phone and tablet
// screens can have different natural orientations and either edge facing up.
function tiltDegrees(beta, gamma, angle) {
  const rad = Math.PI / 180;
  const down = Math.cos(angle * rad) * Math.cos(beta * rad) * Math.sin(gamma * rad)
    + Math.sin(angle * rad) * Math.sin(beta * rad);
  return Math.asin(clamp(down, -1, 1)) / rad;
}
function onTilt(e) {
  if (document.hidden || rotationBlocked()) return;
  if (!Number.isFinite(e.beta) || !Number.isFinite(e.gamma)) {
    if (activeSteering === 'tilt') tiltUnavailable('Tilt data stopped.');
    return;
  }
  const angle = screen.orientation?.angle ?? window.orientation ?? 90;
  tilt.position = tiltDegrees(e.beta, e.gamma, angle);
  if (tilt.angle !== angle) {
    clearTimeout(tilt.timer);
    tilt.angle = angle;
    if (activeSteering !== 'tilt') setSteering('tilt', true);
    centreTilt();
  }
  if (state.mode !== 'race' || !$('pauseMenu').hidden || !$('results').hidden) return;
  const value = thumbSteer(tilt.position - tilt.centre, 24 / clamp(settings.sens || 1, .5, 1.7), 2.5);
  if (value === steerPad.target) return;
  steerPad.target = value;
  if (!value) steerPad.v = 0;
  $('tiltCentre').style.setProperty('--tilt', (50 + Math.round(46 * value)) + '%');
}
function stopTilt() {
  clearTimeout(tilt.timer);
  removeEventListener('deviceorientation', onTilt);
  tilt.angle = null;
}
function tiltUnavailable(reason) {
  stopTilt();
  if (activeSteering === 'tilt') setSteering('slide', false);
  $('steerHelp').textContent = reason + (activeSteering === 'arrows' ? ' Arrows are active.' : ' Slide is active.') + ' Tap Tilt to retry.';
}
async function chooseSteering(mode, restore = false) {
  const request = ++tilt.request;
  if (mode === 'tilt' && activeSteering === 'tilt') { centreTilt(); return; }
  stopTilt();
  if (mode !== 'tilt') return setSteering(mode === 'arrows' ? 'arrows' : 'slide', !restore);
  // Only change the controls after the first usable sample. Returning players
  // can reuse access, but only an explicit tap may open a permission prompt.
  const sensor = window.DeviceOrientationEvent;
  if (!sensor || !window.isSecureContext) return tiltUnavailable('Tilt is unavailable here.');
  $('steerHelp').textContent = 'Hold your device level while Tilt connects…';
  if (!restore && typeof sensor.requestPermission === 'function') {
    let granted = false;
    try { granted = (await sensor.requestPermission()) === 'granted'; } catch (err) {}
    if (request !== tilt.request) return;
    if (!granted) return tiltUnavailable('Motion access was denied.');
  }
  addEventListener('deviceorientation', onTilt);
  tilt.timer = setTimeout(() => tiltUnavailable('No motion data received.'), 3000);
}
