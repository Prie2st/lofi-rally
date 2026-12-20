// Run with node scripts/test-barriers.mjs. Use the game's actual solver with
// a straight road and synthetic rails, without requiring a browser or WebGL.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const road = {
  P: [{ x: 0, z: 0 }], NRM: [{ x: 1, z: 0 }], HW: 7,
  WALLS: [0], H: [0], TUNL: [0], TUNR: [0],
  car: null, play() {}, emit() {}
};
const source = readFileSync(new URL('../src/js/03-track-collision.js', import.meta.url), 'utf8');
const { addBarrier, resolveBarriers, barrierCells } = runInNewContext(
  source + '\n({ addBarrier, resolveBarriers, barrierCells })', road
);
function drive(from, to, h = 0, offset = 0) {
  const hull = { halfWidth: 1.9, halfLength: 2.7, offset };
  const kart = { idx: 0, rig: { hull }, h, x: to, z: 0, vx: (to - from) * 5, vz: 0, hop: 0 };
  resolveBarriers(kart, from, 0);
  return kart;
}
function near(actual, expected) {
  assert.ok(Math.abs(actual - expected) < .002, `Expected ${expected}, got ${actual}`);
}

// A movement longer than the entire kart, from either side of a panel join.
addBarrier(6, -12, 6, 0, .2);
addBarrier(6, 0, 6, 12, .2);
const out = drive(0, 13), back = drive(13, 0);
near(out.x, 3.9);
near(back.x, 8.1);
assert.ok(out.vx < 0 && back.vx > 0);
near(drive(0, 13, Math.PI / 2, .3).x, 2.8);
near(drive(0, 13, Math.PI / 4).x, 5.8 - 4.6 / Math.SQRT2);
near(drive(3.85, 4.4).x, 3.9); // short shove from another kart

// Posts have no length. Open snow on the opposite side stays accessible.
barrierCells.clear();
addBarrier(-6, 0, -6, 0, .4);
near(drive(0, -12).x, -3.7);
near(drive(0, 12).x, 12);

// Crossing roads must only see their own rails and tunnel limits.
barrierCells.clear();
addBarrier(5, -8, 5, 8, .2, true);
addBarrier(-5, -8, -5, 8, .2);
road.TUNL[0] = 6.5;
near(drive(0, 10).x, 4.6);
near(drive(0, -10).x, -2.9);
road.H[0] = 6;
road.WALLS[0] = 1;
near(drive(0, 10).x, 2.9);
near(drive(0, -10).x, -5.1);
console.log('Barrier checks passed.');
