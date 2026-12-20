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
const source = readFileSync(new URL('../src/js/07-input.js', import.meta.url), 'utf8');
const { readInput, resetControls } = runInNewContext(source + '\n({ readInput, resetControls })', {
  document: {
    body: { classList: { contains: () => true } },
    getElementById: id => id === 'steerZone' ? zone : knob,
    querySelectorAll: () => []
  },
  settings, matchMedia: () => ({ matches: false }), initAudio() {}, addEventListener() {},
  clamp: (v, lo, hi) => Math.max(lo, Math.min(v, hi))
});
function pointer(type, x, pointerId = 1) {
  events[type]({ clientX: x, pointerId, preventDefault() {} });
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
console.log('Touch steering checks passed.');
