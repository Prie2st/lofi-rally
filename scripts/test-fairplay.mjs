// Run with node scripts/test-fairplay.mjs. Checks that the server passes on honest races and Snow Cup wins and refuses
// faked ones: first the rules with a pretend clock, then the real server over WebSocket and HTTP. No keys needed.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { gates, RACE } from '../server/course.mjs';
import { checkCup, checkRace, cupTicket, CUP_TRACKS } from '../server/cup.mjs';
import { Referee } from '../server/race.mjs';

/** positions of a kart driving whole laps at a steady speed, `hz` a second; `side` wobbles it across the road */
function drive(track, laps, speed, hz, side = 0) {
  const g = gates(track), out = [], step = speed / hz;
  let carry = -15;   // the grid is a little behind the line
  for (let l = 0; l < laps; l++) for (let i = 0; i < g.length; i++) {
    const a = g[i], b = g[(i + 1) % g.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]), tx = (b[0] - a[0]) / len, tz = (b[1] - a[1]) / len;
    for (; carry < len; carry += step) {
      const w = Math.sin(out.length / hz) * side;
      out.push([a[0] + tx * carry - tz * w, a[1] + tz * carry + tx * w]);
    }
    carry -= len;
  }
  return out;
}
const state = ([x, z], more) => Object.assign({ x, y: 0, z, h: 0, vf: 30, vl: 0, lap: 1, pr: 0, fin: null }, more);
/** sends a whole drive to a referee; keep(i) false = that packet was lost */
function race(track, path, hz, claim, keep = () => true) {
  const ref = new Referee(track, 0);
  path.forEach((p, i) => { if (keep(i)) ref.state('p1', state(p), i / hz * 1000, i / hz * 1000); });
  const end = path.length / hz * 1000;
  return { ref, end, fin: ref.state('p1', state(path.at(-1), { fin: claim ?? end / 1000 }), end, end)?.fin };
}

// ----- online finishes -----
for (const track of CUP_TRACKS) {
  const { laps } = RACE[track], path = drive(track, laps, 32, 20, 5);
  const honest = race(track, path, 20);
  assert.equal(honest.fin, +(honest.end / 1000).toFixed(3), track + ': an honest finish is passed on unchanged');
  assert.notEqual(race(track, path, 20, null, i => i % 3 !== 0 && i % 200 > 25).fin, null, track + ': lost packets and one-second gaps do not cost a finish');
  assert.equal(race(track, drive(track, laps - 1, 20, 20), 20).fin, null, track + ': a lap short is not a finish');
  assert.equal(race(track, path, 20, 3).fin, +(honest.end / 1000 - 2).toFixed(3), track + ': an understated time is corrected');
}
{
  const ref = new Referee('snow', 0), at = gates('snow')[0];
  assert.equal(ref.state('p1', state(at, { fin: 3, lap: 4 }), 3000, 3000).fin, null, 'a finish seconds after the start');
  assert.equal(ref.state('p1', state(at, { fin: 90 }), 90000, 90000).fin, null, 'a finish without moving');
  assert.equal(ref.state('p1', state(at, { lap: 9 }), 90050, 90050).lap, 1, 'the lap shown cannot run ahead');
  assert.equal(ref.state('p1', state([at[0] + 400, at[1]]), 90100, 90100), null, 'a teleport');
  assert.equal(ref.state('p1', state(at, { x: 'NaN' }), 90150, 90150), null, 'a malformed state');
  assert.ok(ref.item('p1', 1000) && !ref.item('p1', 1200) && ref.item('p1', 1400), 'item spam');
}

// ----- Snow Cup claims -----
const SECRET = '11'.repeat(32), ME = '0x' + 'a1'.repeat(32), OTHER = '0x' + 'b2'.repeat(32), T0 = 1_800_000_000_000;
const races = CUP_TRACKS.map(track => {
  const s = drive(track, RACE[track].laps, 32, 10, 5).map(p => p.map(v => +v.toFixed(1)));
  return { track, ms: s.length * 100, place: 1, s };
});
const total = races.reduce((n, r) => n + r.ms, 0), ticket = cupTicket(SECRET, ME, T0), now = T0 + total + 30_000;
const claim = (more, at = now) => checkCup(SECRET, Object.assign({ address: ME, ticket, races }, more), at);
const swap = (i, more) => races.map((r, k) => k === i ? Object.assign({}, r, more) : r);
assert.equal(claim(), null, 'an honest win');
assert.equal(claim(), null, 'the same player may retry after a failed transaction');
assert.match(claim({ ticket: undefined, races: undefined }), /signed in/);                 // what the old server accepted
assert.match(claim({ ticket: cupTicket('22'.repeat(32), ME, T0) }), /signed in/);          // forged
assert.match(claim({ address: OTHER }), /signed in/);                                      // someone else's ticket
assert.match(claim({}, T0 + 7 * 3600_000), /signed in/);                                   // too old
assert.match(claim({}, T0 + 60_000), /longer than the time/);                              // claimed a minute after starting
assert.match(claim({ races: races.slice(0, 2) }), /all three/);
assert.match(claim({ races: swap(1, races[0]) }), /bad race result/);
assert.match(claim({ races: races.map(r => ({ ...r, place: 3 })) }), /do not win/);
assert.match(claim({ races: swap(2, { ms: 20_000 }) }), /race 3: race time/);
assert.match(claim({ address: OTHER, ticket: cupTicket(SECRET, OTHER, T0) }), /already used/);
const n = races[0].s.length, circle = Array.from({ length: n }, (_, i) => [160 + 30 * Math.cos(i / 10), 30 * Math.sin(i / 10)]);
assert.match(checkRace('snow', races[0].ms, circle), /follow the track/);
assert.match(checkRace('snow', races[0].ms, races[0].s.map((p, i) => i % 40 < 2 ? [p[0] + 60, p[1]] : p)), /impossibly fast/);

// ----- the real server -----
const PORT = 8000 + Math.floor(Math.random() * 900), base = 'http://localhost:' + PORT, sleep = ms => new Promise(r => setTimeout(r, ms));
const server = spawn(process.execPath, ['server/zklogin-server.mjs'], { cwd: fileURLToPath(new URL('..', import.meta.url)),
  env: { ...process.env, PORT, RESULTS_SIGNING_SEED: SECRET }, stdio: 'ignore' });
try {
  for (let i = 0; ; i++) { try { await fetch(base + '/api/config'); break; } catch (e) { if (i > 50) throw e; await sleep(100); } }
  const post = async (path, body) => { const r = await fetch(base + path, { method: 'POST', body: JSON.stringify(body) }); return [r.status, await r.json()]; };
  const bare = await post('/api/cup', { address: ME, name: 'Cheat' });
  assert.equal(bare[0], 400); assert.equal(bare[1].sig, undefined);
  const [code, start] = await post('/api/cup/start', { address: ME });
  assert.equal(code, 200);
  const early = await post('/api/cup', { address: ME, name: 'Cheat', ticket: start.ticket, races });   // a full-size replay gets read
  assert.equal(early[0], 400); assert.match(early[1].error, /longer than the time/);

  const join = async () => {
    const ws = new WebSocket(`ws://localhost:${PORT}/ws`), got = [];
    ws.onmessage = e => got.push(JSON.parse(e.data));
    await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
    return { got, send: o => ws.send(JSON.stringify(o)), find: f => got.find(f) };
  };
  const A = await join(), B = await join();
  A.send({ t: 'create', name: 'A', track: 'snow' }); await sleep(150);
  const a = A.find(m => m.t === 'joined'); B.send({ t: 'join', code: a.room.code, name: 'B' }); await sleep(150);
  const b = B.find(m => m.t === 'joined');
  A.send({ t: 'start' }); await sleep(150);
  B.send({ t: 's', ts: Date.now(), me: state(gates('snow')[0], { fin: 3 }), ai: [{ k: 'ai0', ...state([0, 0]) }] });
  B.send({ t: 'ev', k: 'use', who: 'p' + a.you, item: 'ball' });
  B.send({ t: 'ev', k: 'use', who: 'ai0', item: 'ball' });
  B.send({ t: 'ev', k: 'use', who: 'p' + b.you, item: 'ball' });
  A.send({ t: 'ev', k: 'use', who: 'ai0', item: 'ball' });
  await sleep(250);
  const seen = A.find(m => m.t === 's');
  assert.ok(seen && seen.me.fin === null && seen.ai === undefined, 'the state arrives without the fake finish or rivals');
  assert.deepEqual(A.got.filter(m => m.k === 'use').map(m => m.who), ['p' + b.you], 'a guest acts only for their own kart');
  assert.deepEqual(B.got.filter(m => m.k === 'use').map(m => m.who), ['ai0'], 'the host acts for the rivals');
} finally { server.kill(); }
console.log('Fair play checks passed.');
process.exit(0);
