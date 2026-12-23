// The referee of one online race. Each player's game runs its own kart, so the server passes kart states on, but only
// what a real kart could do: no malformed states, no teleports, and no finish without driving every lap.
import { Course, MAX_SPEED, RACE, RESET_JUMP } from './course.mjs';

const STATE_KEYS = ['x', 'y', 'z', 'h', 'vf', 'vl'];
const okState = s => !!s && typeof s === 'object' && STATE_KEYS.every(k => typeof s[k] === 'number' && isFinite(s[k])) &&
  Math.abs(s.x) < 5000 && Math.abs(s.z) < 5000 && Math.abs(s.y) < 500 && Math.abs(s.vf) < 120 &&
  (s.lap == null || (Number.isInteger(s.lap) && s.lap >= 0 && s.lap <= 10)) &&
  (s.pr == null || (typeof s.pr === 'number' && isFinite(s.pr) && Math.abs(s.pr) < 5000));

export class Referee {
  constructor(track, startAt) { this.track = track; this.startAt = startAt; this.karts = new Map(); this.itemsAt = new Map(); }

  /** Checks one kart state. Returns the state to pass on, or null to drop it. */
  state(key, st, ts, now) {
    if (!okState(st)) return null;
    let k = this.karts.get(key);
    if (!k) this.karts.set(key, k = { x: st.x, z: st.z, ts, now, jumps: 0, refused: 0, fin: null, adjusted: false, course: new Course(this.track) });
    else {
      const dt = Math.max(0.05, (ts - k.ts) / 1000, (now - k.now) / 1000), d = Math.hypot(st.x - k.x, st.z - k.z);
      if (d > MAX_SPEED * dt + 4) {
        if (d > RESET_JUMP && ++k.refused < 4) return null;   // a teleport: refuse (a few in a row means real lag: accept)
        k.jumps++;
      }
      Object.assign(k, { x: st.x, z: st.z, ts, now, refused: 0 });
    }
    k.course.move(st.x, st.z);
    const out = Object.assign({}, st, { fin: this.finish(k, st.fin, now) });
    if (out.lap > k.course.lap) out.lap = k.course.lap;   // the place shown to others can't run ahead of the drive
    return out;
  }

  /** The finish time others may see: null until the kart has really driven the race, then fixed for good. */
  finish(k, claimed, now) {
    if (k.fin != null) return k.fin;
    if (typeof claimed !== 'number' || !isFinite(claimed)) return null;
    const r = RACE[this.track], elapsed = (now - this.startAt) / 1000;
    if (k.jumps > 8 || elapsed < r.laps * r.minLap * 0.95 / 1000 || !k.course.complete()) return null;
    // a game's own clock can be a little off, but not by more than two seconds from this one
    k.fin = +Math.min(Math.max(claimed, elapsed - 2), elapsed + 1).toFixed(3);
    k.adjusted = Math.abs(k.fin - claimed) > 0.001;
    return k.fin;
  }

  /** true if this kart may use an item now (one every 0.3 s at most) */
  item(key, now) {
    if ((this.itemsAt.get(key) || 0) > now - 300) return false;
    this.itemsAt.set(key, now);
    return true;
  }
}
