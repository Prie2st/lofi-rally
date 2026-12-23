// Is this Snow Cup win believable? A trophy needs a ticket this server gave the player when the cup began, enough real
// time since then to have driven it, and a replay of all three races that follows each track lap after lap.
// Rivals run in the player's own game, so the finishing places are still the game's word: this stops trophies for races
// nobody drove, not a player who drives all three and lies about the places.
import crypto from 'node:crypto';
import { Course, MAX_SPEED, RACE, RESET_JUMP } from './course.mjs';

export const CUP_TRACKS = ['snow', 'bridge', 'circuit'];
const POINTS = [10, 7, 5, 3];
const TICKET_LIFE = 6 * 3600_000, HZ = 10;
const used = new Map();   // replay hash -> the address it was used for (memory only; the contract gives one trophy per wallet)

const mac = (secret, text) => crypto.createHmac('sha256', 'snow-cup-ticket:' + secret).update(text).digest('hex');
export function cupTicket(secret, address, now = Date.now()) {
  const text = `${address}.${now}.${crypto.randomBytes(8).toString('hex')}`;
  return `${text}.${mac(secret, text)}`;
}
/** when the ticket was given, or null if it isn't ours, isn't this player's, or is too old */
function ticketTime(secret, ticket, address, now) {
  const m = /^(0x[0-9a-f]{64}\.(\d{13})\.[0-9a-f]{16})\.([0-9a-f]{64})$/.exec(String(ticket));
  if (!m || !m[1].startsWith(address + '.')) return null;
  if (!crypto.timingSafeEqual(Buffer.from(m[3], 'hex'), Buffer.from(mac(secret, m[1]), 'hex'))) return null;
  const at = Number(m[2]);
  return now - at >= 0 && now - at <= TICKET_LIFE ? at : null;
}
/** null if `s` ([[x, z], ...], 10 a second) is a believable drive of the whole race in `ms`, else what's wrong */
export function checkRace(track, ms, s) {
  const r = RACE[track];
  if (!Number.isInteger(ms) || ms < r.laps * r.minLap * 0.95 || ms > 15 * 60_000) return 'race time out of range';
  const want = ms / 1000 * HZ;
  if (!Array.isArray(s) || Math.abs(s.length - want) > Math.max(12, want * 0.05)) return 'replay length does not match the race time';
  const course = new Course(track);
  let jumps = 0;
  for (let i = 0; i < s.length; i++) {
    const p = s[i];
    if (!Array.isArray(p) || p.length !== 2 || !p.every(v => typeof v === 'number' && isFinite(v))) return 'bad replay sample';
    const d = i ? Math.hypot(p[0] - s[i - 1][0], p[1] - s[i - 1][1]) : 0;
    if (d > MAX_SPEED / HZ + 1.5 && (d > RESET_JUMP || ++jumps > 15)) return 'replay moves impossibly fast';
    course.move(p[0], p[1]);
  }
  return course.complete() ? null : 'replay does not follow the track for every lap';
}
/** null if this claim may have a trophy, else why not */
export function checkCup(secret, body, now = Date.now()) {
  const at = ticketTime(secret, body.ticket, body.address, now);
  if (at == null) return 'this cup was not started while signed in';
  const races = body.races;
  if (!Array.isArray(races) || races.length !== CUP_TRACKS.length) return 'all three races are needed';
  let total = 0, points = 0;
  for (let i = 0; i < races.length; i++) {
    const r = races[i] || {};
    if (r.track !== CUP_TRACKS[i] || !Number.isInteger(r.place) || r.place < 1 || r.place > 4) return 'bad race result';
    const bad = checkRace(r.track, r.ms, r.s);
    if (bad) return `race ${i + 1}: ${bad}`;
    total += r.ms; points += POINTS[r.place - 1];
  }
  if (points * 4 < 75) return 'those places do not win the cup';   // 25 points a race are shared by four karts
  if (now - at < total - 20_000) return 'the races took longer than the time since the cup began';
  const hash = crypto.createHash('sha256').update(JSON.stringify(races.map(r => r.s))).digest('hex');
  if (used.has(hash) && used.get(hash) !== body.address) return 'this replay was already used';
  if (used.size > 5000) used.delete(used.keys().next().value);
  used.set(hash, body.address);
  return null;
}
