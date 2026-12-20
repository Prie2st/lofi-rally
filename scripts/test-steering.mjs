// Run with node scripts/test-steering.mjs. Exercise touch gestures and physics
// sampling independently of the renderer or the device refresh rate.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const events = {};
const zone = {
  addEventListener(type, listener) { events[type] = listener; },
  setPointerCapture() {}, classList: { add() {}, remove() {} }
};
const knob = {
  offsetWidth: 50, parentElement: { clientWidth: 173 },
  style: { setProperty() {}, removeProperty() {} }
};
const settings = { sens: 1, autoGas: true };
const buttons = [{ classList: { toggle() {}, remove() {} } }, { classList: { toggle() {}, remove() {} } }];
const arrows = {
  ...zone, children: buttons, firstElementChild: buttons[0], lastElementChild: buttons[1],
  addEventListener(type, fn) { events['arrow' + type] = fn; },
  getBoundingClientRect: () => ({ left: 0, width: 160, top: 0, bottom: 60 })
};
const sensor = { requestPermission: async () => 'granted' };
const screen = { orientation: { angle: 90 } };
const source = ['07-input', '12-mobile-steering'].map(name =>
  readFileSync(new URL('../src/js/' + name + '.js', import.meta.url), 'utf8')).join('\n');
const { readInput, resetControls, chooseSteering, centreTilt } = runInNewContext(
  source + '\n({ readInput, resetControls, chooseSteering, centreTilt })', {
  window: { DeviceOrientationEvent: sensor, isSecureContext: true }, screen,
  $: id => id === 'steerArrows' ? arrows : { hidden: true, style: knob.style, addEventListener() {} },
  state: { mode: 'race' }, tut: { on: false }, syncSettings() {}, saveSettings() {},
  addEventListener(type, fn) { events[type] = fn; },
  removeEventListener(type) { delete events[type]; },
  setTimeout(fn) { events.timeout = fn; }, clearTimeout() { delete events.timeout; },
  document: {
    body: { classList: { contains: () => true, toggle() {} } },
    getElementById: id => id === 'steerZone' ? zone : knob,
    querySelectorAll: () => []
  },
  settings, matchMedia: () => ({ matches: false }), initAudio() {},
  clamp: (v, lo, hi) => Math.max(lo, Math.min(v, hi))
});
function pointer(type, x, pointerId = 1) {
  events[type]({ clientX: x, clientY: 30, pointerId, preventDefault() {} });
}
function turn(dx, hz = 60, seconds = .25) {
  resetControls();
  pointer('pointerdown', 100);
  pointer('pointermove', 100 + dx);
  let steer;
  for (let i = 0; i < Math.round(seconds * hz * 2); i++) steer = readInput(1 / (hz * 2)).steer;
  return steer;
}

assert.equal(turn(-6), 0);
assert.equal(turn(6), 0);
const fine = turn(20);
assert.ok(fine > .1 && fine < .2);
assert.equal(turn(-20), -fine);
assert.ok(Math.abs(turn(60, 30, .1) - turn(60, 120, .1)) < 1e-6);
assert.equal(turn(85), 1);
pointer('pointerdown', 40, 2);
pointer('pointermove', 0, 2);
pointer('pointerup', 0, 2);
assert.equal(readInput(.01).steer, 1);
pointer('pointermove', 40);
assert.ok(readInput(.01).steer < 0);
pointer('pointermove', 102);
assert.equal(readInput(.01).steer, 0);
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  assert.equal(turn(-90), -1);
  pointer(type, 10);
  pointer('pointermove', 50);
  assert.equal(readInput(.01).steer, 0);
}
settings.sens = .5;
assert.ok(turn(20) < fine);
settings.sens = 1.7;
assert.ok(turn(20) > fine);

settings.sens = 1;
await chooseSteering('arrows');
pointer('arrowpointerdown', 30);
assert.ok(readInput(.05).steer < 0);
pointer('arrowpointermove', 125);
assert.ok(readInput(.05).steer > 0);
pointer('arrowpointerup', 125);
assert.equal(readInput(.01).steer, 0);
await chooseSteering('tilt');
events.timeout();
assert.equal(settings.steering, 'arrows');
assert.equal(events.deviceorientation, undefined);
await chooseSteering('tilt');
events.deviceorientation({ beta: 3, gamma: 10 });
assert.equal(settings.steering, 'tilt');
assert.equal(readInput(.01).steer, 0);
events.deviceorientation({ beta: 4, gamma: 10 });
assert.equal(readInput(.01).steer, 0);
events.deviceorientation({ beta: 25, gamma: 10 });
assert.ok(readInput(.1).steer > .7);
centreTilt();
assert.equal(readInput(.01).steer, 0);
for (const angle of [270, 0, 180]) {
  screen.orientation.angle = angle;
  events.deviceorientation({ beta: 0, gamma: 0 });
  assert.equal(readInput(.01).steer, 0);
  events.deviceorientation({ beta: 25, gamma: 25 });
  assert.equal(Math.sign(readInput(.1).steer), angle === 0 ? 1 : -1);
}
await chooseSteering('slide');
assert.equal(events.deviceorientation, undefined);
assert.equal(readInput(.01).steer, 0);
sensor.requestPermission = async () => 'denied';
await chooseSteering('tilt');
assert.equal(settings.steering, 'slide');
assert.equal(events.deviceorientation, undefined);
console.log('Touch steering checks passed.');
