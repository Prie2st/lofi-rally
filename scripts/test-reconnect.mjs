// Run with node scripts/test-reconnect.mjs. Players lose their connection in the middle of an online race on the real
// server: their place is kept, only they can take it back, and someone always drives the rivals. No keys needed.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { gates } from '../server/course.mjs';

const PORT = 9000 + Math.floor(Math.random() * 900), sleep = ms => new Promise(r => setTimeout(r, ms));
const server = spawn(process.execPath, ['server/zklogin-server.mjs'], { cwd: fileURLToPath(new URL('..', import.meta.url)), env: { ...process.env, PORT }, stdio: 'ignore' });
const [x, z] = gates('snow')[0], me = more => Object.assign({ x, y: 0, z, h: 0, vf: 0, vl: 0, lap: 1, pr: 0, fin: null }, more);
async function join(first) {
  const ws = new WebSocket(`ws://localhost:${PORT}/ws`), c = { ws, got: [], send: o => ws.send(JSON.stringify(o)) };
  c.last = t => c.got.findLast(m => m.t === t);
  c.until = async f => { for (let i = 0; i < 100; i++) { const m = c.got.find(f); if (m) return m; await sleep(20); } throw new Error('never came: ' + f); };
  ws.onmessage = e => c.got.push(JSON.parse(e.data)); ws.onclose = () => { c.closed = true; };
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  c.send(first);
  return c;
}
try {
  for (let i = 0; ; i++) { try { await fetch(`http://localhost:${PORT}/api/config`); break; } catch (e) { if (i > 50) throw e; await sleep(100); } }
  const A = await join({ t: 'create', name: 'Ann', track: 'snow' }), a = await A.until(m => m.t === 'joined'), code = a.room.code;
  const B = await join({ t: 'join', code, name: 'Bo' }), b = await B.until(m => m.t === 'joined');
  assert.ok(a.key && b.key && a.key !== b.key); assert.ok(!JSON.stringify(A.got.filter(m => m.t === 'room')).includes(b.key), 'keys stay private');
  A.send({ t: 'start' }); await B.until(m => m.t === 'start');

  // the guest's network drops: the others are told, the place is kept
  B.ws.close();
  assert.equal((await A.until(m => m.t === 'away')).on, true);
  assert.equal(A.last('room').room.players.find(p => p.id === b.you).away, true); assert.ok(!A.last('left'));

  // nobody else can take it
  const thief = await join({ t: 'resume', code, id: b.you, key: a.key });
  await thief.until(m => m.t === 'resume-fail');

  // the guest comes back to the same race and is heard again
  const B2 = await join({ t: 'resume', code, id: b.you, key: b.key }), back = await B2.until(m => m.t === 'resumed');
  assert.equal(back.you, b.you); assert.equal(back.room.state, 'racing'); assert.equal(back.startAt, B.last('start').startAt);
  await A.until(m => m.t === 'away' && m.on === false);
  B2.send({ t: 's', ts: Date.now(), me: me() }); await A.until(m => m.t === 's' && m.id === b.you);

  // the player driving the rivals drops: the other one takes over, and stays the driver when they return
  assert.equal(back.room.pilot, a.you);
  A.ws.close();
  await B2.until(m => m.t === 'room' && m.room.pilot === b.you && m.room.host === b.you);
  const A2 = await join({ t: 'resume', code, id: a.you, key: a.key });
  assert.equal((await A2.until(m => m.t === 'resumed')).room.pilot, b.you);
  B2.send({ t: 's', ts: Date.now(), me: me(), ai: [{ k: 'ai0', ...me() }] }); await A2.until(m => m.t === 's' && m.ai?.length === 1);

  // coming back while the server still thinks the old connection is alive
  const A3 = await join({ t: 'resume', code, id: a.you, key: a.key });
  await A3.until(m => m.t === 'resumed'); await sleep(100);
  assert.ok(A2.closed); assert.equal(A3.last('room').room.players.length, 2);

  // leaving the race for the lobby frees everyone else to finish
  B2.send({ t: 'retire' });
  await A3.until(m => m.t === 'away' && m.quit); await A3.until(m => m.t === 'room' && m.room.pilot === a.you);
  A3.send({ t: 'ev', k: 'fin', who: 'p' + a.you, time: 1 });
  await A3.until(m => m.t === 'room' && m.room.state === 'lobby');

  // alone against the rivals: the race waits; once you leave, there is nothing to come back to
  const C = await join({ t: 'create', name: 'Cy', track: 'snow' }), c = await C.until(m => m.t === 'joined');
  C.send({ t: 'start' }); await C.until(m => m.t === 'start'); C.ws.close(); await sleep(200);
  const C2 = await join({ t: 'resume', code: c.room.code, id: c.you, key: c.key });
  assert.equal((await C2.until(m => m.t === 'resumed')).room.pilot, c.you);
  C2.send({ t: 'leave' }); await sleep(100);
  await (await join({ t: 'resume', code: c.room.code, id: c.you, key: c.key })).until(m => m.t === 'resume-fail');
} finally { server.kill(); }
console.log('Reconnect checks passed.');
process.exit(0);
