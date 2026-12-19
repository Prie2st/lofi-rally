// ---------- physics (any kart) ----------
const BOOSTS = [0, 0.75, 1.5];
const COND = { grip: 1, top: 1, acc: 1 };   // the daily challenge's twist (ice, turbo…); all 1 normally
const SPUN = { throttle: 0, brake: 0, steer: 0, drift: false };
function physics(c, dt, inp) {
  const me = c === car;
  const fx = Math.sin(c.h), fz = Math.cos(c.h);
  const rx = -Math.cos(c.h), rz = Math.sin(c.h);
  let vf = c.vx * fx + c.vz * fz;
  let vl = c.vx * rx + c.vz * rz;
  if (c.spin > 0) {   // spun out by a snowball or an ice patch: no control, speed scrubs off
    c.spin = Math.max(0, c.spin - dt); c.spinAng += 13 * dt;
    vf *= Math.exp(-2.4 * dt); vl *= Math.exp(-3 * dt);
    inp = SPUN;
  }
  if (c.stall > 0) {   // jumped the start: the engine bogs down for a moment
    c.stall = Math.max(0, c.stall - dt);
    inp = { throttle: 0, brake: 0, steer: inp.steer, drift: false };
  }

  const i = c.idx = nearestIdx(c, false);
  c.lat = (c.x - P[i].x) * NRM[i].x + (c.z - P[i].z) * NRM[i].z;
  c.powder = Math.abs(c.lat) > HW + 0.5;

  const boosting = c.boost > 0;
  const km = c.km;
  // packed snow on a shortcut is much quicker than deep powder
  c.packed = c.powder && SHORTCUTS.some(sc => segDist(c.x, c.z, sc) < 3.4);
  if (c.powder && !c.powderPrev && !c.packed && Math.abs(vf) > 10) {   // ploughing into powder: a burst of snow
    for (let k = 0; k < (me ? 22 : 8); k++) emit(c.x + fx * 1.5, c.y + 0.4, c.z + fz * 1.5, (Math.random() - 0.5) * 8 + fx * vf * 0.2, 3 + Math.random() * 5, (Math.random() - 0.5) * 8 + fz * vf * 0.2);
    if (me) { play('powder'); shake = Math.max(shake, 0.25); }
  }
  c.powderPrev = c.powder;
  // slipstream: tuck in behind a kart for a second and you get a short tow
  {
    let tuck = false;
    for (const o of karts) {
      if (o === c || o.out || Math.abs(o.y - c.y) > 2 || vf < 15) continue;
      const dx = o.x - c.x, dz = o.z - c.z, along = dx * fx + dz * fz, side = Math.abs(dx * rx + dz * rz);
      if (along > 3 && along < 15 && side < 1.7) { tuck = true; break; }
    }
    c.draft = tuck ? c.draft + dt : Math.max(0, c.draft - dt * 2);
    if (c.draft > 1.0) {
      c.draft = 0; c.slip = 1.4;
      if (me) { flash('SLIPSTREAM', 0.6, true); play('slip'); } else play('slip', c.x, c.z);
    }
    if (c.slip > 0) c.slip = Math.max(0, c.slip - dt);
  }
  const offTop = c.packed ? 25 * km.powTop : 16 * km.powTop;
  const maxF = (c.powder ? offTop : 36 * km.top * COND.top) * c.speedMul + (boosting ? 12 : 0) + (c.slip > 0 ? 6 : 0);
  if (inp.throttle) vf += (boosting ? 38 : 26 * km.acc * COND.acc * (c.slip > 0 ? 1.4 : 1)) * (1 - clamp(vf / maxF, -1, 1)) * dt;
  else if (boosting) vf += 30 * dt;
  if (vf > maxF) vf += (maxF - vf) * (c.powder ? 2.2 : 1.2) * dt;
  if (inp.brake) vf -= (vf > 0 ? 38 : 10) * dt;
  if (vf < -9) vf = -9;
  if (!inp.throttle && !inp.brake) vf -= vf * (c.powder ? (c.packed ? 0.6 : 1.2) * km.powDrag : 0.35) * dt;
  vf -= 9.8 * Math.sin(c.pitch) * 0.6 * dt;   // hills: slower uphill, faster downhill

  // drift state
  // tricks: press drift in the air (the AI pulls one off when it's good enough); land it for a boost
  if (c.air && inp.drift && !c.trick && c.airT > 0.05) { c.trick = true; c.trickT = 0; if (me) play('trick'); }
  if (c.air && c.ai && !c.trick && c.airT > 0.12 && Math.random() < c.ai.skill * 0.5 * dt * 20) { c.trick = true; c.trickT = 0; }
  c.driftHeld = inp.drift;
  if (inp.drift && !c.drifting && !c.air && Math.abs(inp.steer) > 0 && vf > 13 && !c.powder) {
    c.drifting = true; c.driftDir = Math.sign(inp.steer); c.charge = 0; c.hop = 1;
    if (me) play('drift');
  }
  if (c.drifting && (!inp.drift || vf < 8 || c.powder)) {
    const tier = c.charge > 1.9 ? 2 : c.charge > 0.9 ? 1 : 0;
    if (tier && !c.powder && vf >= 8) {
      c.boost = BOOSTS[tier];
      if (me) tutFlag('drift');
      if (me) { flash(tier === 2 ? 'SUPER BOOST' : 'BOOST', 0.6, true); play('boost'); } else play('boost', c.x, c.z);
    }
    c.drifting = false; c.charge = 0;
  }

  c.steer = inp.steer;
  let steer = inp.steer * (c.air ? 0.4 : 1);
  if (c.blind > 0 && c.ai) steer = clamp(steer + Math.sin(state.now * 3 + c.x) * 0.5, -1, 1);   // a whiteout makes rivals wander
  if (c.drifting) { steer = c.driftDir * (1 + 0.5 * inp.steer * c.driftDir); c.charge += dt * km.charge; }
  const speedFactor = clamp(Math.abs(vf) / 10, 0, 1) * (1 - 0.25 * clamp(vf / 40, 0, 1));
  const rate = (c.drifting ? 1.55 : 1.75) * km.turn;
  c.h -= steer * rate * speedFactor * Math.sign(vf || 1) * dt;
  const nfx = Math.sin(c.h), nfz = Math.cos(c.h), nrx = -Math.cos(c.h), nrz = Math.sin(c.h);

  if (c.drifting) {
    // controlled powerslide: keep speed, hold the velocity at a fixed slip angle outside the heading
    let sp = Math.hypot(vf, vl);
    sp += (inp.throttle ? 6 : -6) * dt - sp * 0.08 * dt;
    sp = Math.min(sp, maxF);
    const target = c.h + c.driftDir * 0.38;
    let ang = Math.atan2(c.vx, c.vz);
    let d = target - ang; while (d > Math.PI) d -= TAU; while (d < -Math.PI) d += TAU;
    ang += d * Math.min(1, 6 * dt);
    c.vx = Math.sin(ang) * sp; c.vz = Math.cos(ang) * sp;
  } else {
    const grip = (c.powder ? 4 : 8.5) * km.grip * COND.grip;
    vl *= Math.exp(-grip * dt);
    // velocity stays in the old frame, so a heading change creates slip that grip then removes
    c.vx = fx * vf + rx * vl; c.vz = fz * vf + rz * vl;
  }
  vf = c.vx * nfx + c.vz * nfz; vl = c.vx * nrx + c.vz * nrz;

  c.x += c.vx * dt; c.z += c.vz * dt;

  // collisions with trees and rocks
  for (const t of trees) {
    const dx = c.x - t.x, dz = c.z - t.z, rr = (t.cr != null ? t.cr : 1.1 * t.s) + 1.0;
    const d2 = dx * dx + dz * dz;
    if (d2 < rr * rr) {
      const d = Math.sqrt(d2) || 0.001, nx = dx / d, nz = dz / d;
      c.x = t.x + nx * rr; c.z = t.z + nz * rr;
      const vn = c.vx * nx + c.vz * nz;
      if (vn < 0) { c.vx -= 1.5 * vn * nx; c.vz -= 1.5 * vn * nz; c.vx *= 0.55; c.vz *= 0.55; }
      if (c.drifting) { c.drifting = false; c.charge = 0; }
      if (me && Math.abs(vn) > 8) { flash('BONK', 0.4); play('bonk'); shake = Math.max(shake, clamp(Math.abs(vn) / 30, 0.2, 0.8)); }
      if (Math.abs(vn) > 6 && !t.rock) for (let k = 0; k < (me ? 26 : 10); k++)   // snow shaken off the branches
        emit(t.x + (Math.random() - 0.5) * 3, c.y + 3 + Math.random() * 5, t.z + (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, -1 - Math.random() * 2, (Math.random() - 0.5) * 3);
    }
  }
  const W = world;   // invisible fence well outside the current track
  if (c.x < W.x0 || c.x > W.x1 || c.z < W.z0 || c.z > W.z1) {
    c.x = clamp(c.x, W.x0, W.x1); c.z = clamp(c.z, W.z0, W.z1); c.vx *= 0.3; c.vz *= 0.3;
  }

  // barricades: karts bounce off them (about half the impact speed comes back) from either side;
  // where the edge is open (no barricade) nothing stops them and they can drive out into the snow
  {
    const n = NRM[i], R = 1.15;
    const lat = (c.x - P[i].x) * n.x + (c.z - P[i].z) * n.z, sgn = lat >= 0 ? 1 : -1;
    const W = sgn > 0 ? WL[i] : WR[i], before = Math.abs(c.lat);   // c.lat: where the kart was before this step
    const fromOutside = W > 0 && before >= W && Math.abs(lat) < W + R;   // coming back in from the snow beyond
    if (fromOutside) {
      const over = W + R - Math.abs(lat);
      c.x += n.x * over * sgn; c.z += n.z * over * sgn;
      const vin = -(c.vx * n.x + c.vz * n.z) * sgn;
      if (vin > 0) {
        c.vx += n.x * sgn * vin * 1.5; c.vz += n.z * sgn * vin * 1.5;
        if (vin > 4) { c.drifting = false; c.charge = 0; if (me) { flash('BONK', 0.4); play('bonk'); shake = Math.max(shake, 0.3); } }
      }
      c.lat = (W + R) * sgn;
    }
    const lim = W - R;
    if (!fromOutside && W > 0 && before < W && Math.abs(lat) > lim) {
      const over = Math.abs(lat) - lim;
      c.x -= n.x * over * sgn; c.z -= n.z * over * sgn;
      const vout = (c.vx * n.x + c.vz * n.z) * sgn;   // speed into the barrier
      if (vout > 0) {
        c.vx -= n.x * sgn * vout * 1.5; c.vz -= n.z * sgn * vout * 1.5;
        c.vx *= 0.93; c.vz *= 0.93;
        if (vout > 4) {
          c.drifting = false; c.charge = 0; c.hop = Math.max(c.hop, 0.6);
          if (me) { flash('BONK', 0.4); play('bonk'); shake = Math.max(shake, clamp(vout / 25, 0.2, 0.8)); }
          else play('bump', c.x, c.z);
          for (let k = 0; k < (me ? 24 : 10); k++) emit(c.x + n.x * sgn * 1.2, c.y + 0.6, c.z + n.z * sgn * 1.2, (Math.random() - 0.5) * 5 - n.x * sgn * 3, 2 + Math.random() * 3, (Math.random() - 0.5) * 5 - n.z * sgn * 3);
        }
      }
      c.lat = lim * sgn;
    }
  }
  // bridge walls: on raised road, keep the kart between the barriers and scrub off the sideways speed
  if (WALLS[i]) c.lat = (c.x - P[i].x) * NRM[i].x + (c.z - P[i].z) * NRM[i].z;
  if (WALLS[i] && Math.abs(c.lat) > HW - 1.0) {
    const n = NRM[i], over = Math.abs(c.lat) - (HW - 1.0), sgn = Math.sign(c.lat);
    c.x -= n.x * over * sgn; c.z -= n.z * over * sgn;
    const vn = c.vx * n.x + c.vz * n.z;
    if (vn * sgn > 0) { c.vx -= n.x * vn * 1.3; c.vz -= n.z * vn * 1.3; c.vx *= 0.9; c.vz *= 0.9; }
    c.lat = (HW - 1.0) * sgn;
    if (c.drifting && me && Math.abs(vn) > 6) flash('BONK', 0.4);
  }
  // tunnel walls (the road under the bridge): keep the kart inside, scrubbing off the sideways speed
  if (TUNL[i] || TUNR[i]) {
    const n = NRM[i], lat = (c.x - P[i].x) * n.x + (c.z - P[i].z) * n.z;
    const hi = TUNL[i] ? TUNL[i] - 1.1 : Infinity, lo = TUNR[i] ? -(TUNR[i] - 1.1) : -Infinity;
    if (lat > hi || lat < lo) {
      const tgt = clamp(lat, lo, hi), over = lat - tgt;
      c.x -= n.x * over; c.z -= n.z * over;
      const vn = c.vx * n.x + c.vz * n.z;
      if (vn * over > 0) { c.vx -= n.x * vn * 1.3; c.vz -= n.z * vn * 1.3; c.vx *= 0.92; c.vz *= 0.92; if (me && Math.abs(vn) > 7) flash('BONK', 0.4); }
      c.lat = tgt;
    }
  }
  // ride the surface: sample the real ground under the four wheels, sit the kart on them, and tilt it to match
  {
    // On the bridge and its ramps the road is always there: count its centreline height as reachable (a long frame at
    // speed can move a kart several metres up the ramp in one step) and never let a kart sink below it into the deck.
    const yRef = Math.max(c.y != null && isFinite(c.y) ? c.y : H[i], WALLS[i] ? H[i] - 0.2 : -Infinity);
    const ft = (c.rig && c.rig.foot) || { x: 0.85, zf: 0.95, zr: -0.95 };   // this kart's tyre contact points
    const g = (fz, s) => { const y = groundAt(c.x + nfx * fz + nrx * s * ft.x, c.z + nfz * fz + nrz * s * ft.x, yRef); return WALLS[i] && y < H[i] - 1.2 ? H[i] : y; };
    const fl = g(ft.zf, -1), fr = g(ft.zf, 1), rl = g(ft.zr, -1), rr = g(ft.zr, 1);   // nr points to the kart's right
    const front = (fl + fr) / 2, rear = (rl + rr) / 2, left = (fl + rl) / 2, right = (fr + rr) / 2;
    const base = ft.zf - ft.zr, k = -ft.zr / base;   // where the kart's origin sits between the axles
    // the four points rarely lie on one plane: lift the kart by the worst corner so no tyre goes under
    const twist = Math.abs((fl + rr) - (fr + rl)) / 4;
    const gy = rear + (front - rear) * k + twist;
    const GRAV = 26;
    if (c.air) {
      c.airT += dt; c.vy -= GRAV * dt; c.y += c.vy * dt;
      if (c.trick) c.trickT += dt;
      c.pitch += (clamp(c.vy * 0.035, -0.3, 0.3) - c.pitch) * Math.min(1, dt * 6);
      c.roll *= Math.exp(-6 * dt);
      if (c.y <= gy) {   // touchdown
        const hard = -c.vy;
        c.air = false; c.y = gy - (c.sink || 0); c.vy = 0; c.vyG = 0;
        c.pitch = Math.atan((front - rear) / base); c.roll = Math.atan((left - right) / (2 * ft.x));
        for (let q = 0; q < (me ? 18 : 6); q++) emit(c.x + (Math.random() - 0.5) * 2, c.y + 0.2, c.z + (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 7, 1 + Math.random() * 3, (Math.random() - 0.5) * 7);
        if (c.trick && c.trickT > 0.42) {
          c.boost = Math.max(c.boost, 0.9);
          if (me) { flash('TRICK BOOST!', 0.7, true); play('boost'); } else play('boost', c.x, c.z);
        } else if (c.trick) {   // landed mid-spin: wobble, no boost
          vf *= 0.75; if (me) flash('SLOPPY LANDING', 0.6, true);
        }
        if (me && hard > 5) { play('land'); shake = Math.max(shake, clamp(hard / 25, 0.15, 0.5)); }
        c.trick = false; c.trickT = 0; c.airT = 0;
      }
    } else {
      const climb = (gy - c.y) / Math.max(dt, 1e-3);
      // the ground under you was rising fast and has just stopped (a ramp lip or a sharp crest): take off
      if (c.vyG > 4 && climb < -1 && vf > 12) {
        c.air = true; c.airT = 0; c.vy = c.vyG * 0.95; c.y += c.vy * dt; c.drifting = false; c.trick = false;
      } else {
        c.vyG += (clamp(climb, -20, 20) - c.vyG) * 0.15;   // slow average: a kerb's one-step bump doesn't count
        // snow is softer than the road: the tyres settle into deep powder, a little less on packed shortcut snow
        const sinkTo = c.powder ? (c.packed ? 0.07 : 0.17) : 0;
        c.sink = (c.sink || 0) + (sinkTo - (c.sink || 0)) * Math.min(1, dt * 7);
        c.y = gy - c.sink;
        c.pitch = Math.atan((front - rear) / base);
        c.roll = Math.atan((left - right) / (2 * ft.x));
      }
    }
  }

  c.vf = vf; c.vl = vl;
  if (c.boost > 0) c.boost = Math.max(0, c.boost - dt);
  c.hop = Math.max(0, c.hop - dt * 5);

  // spray (fewer particles for rivals)
  const spd = Math.hypot(c.vx, c.vz);
  const n = (c.drifting ? 5 : c.powder ? 3 : 0) * clamp(spd / 20, 0, 1.4) * (me ? 1 : 0.5);
  for (let k = 0; k < n; k++) {
    const side = c.drifting ? c.driftDir : (Math.random() < 0.5 ? -1 : 1);
    const bx = c.x - nfx * 1.6 + nrx * side * 0.7, bz = c.z - nfz * 1.6 + nrz * side * 0.7;
    emit(bx, c.y + 0.3, bz,
      -nfx * spd * 0.25 + nrx * side * (3 + Math.random() * 4) + (Math.random() - 0.5) * 3,
      2 + Math.random() * 4,
      -nfz * spd * 0.25 + nrz * side * (3 + Math.random() * 4) + (Math.random() - 0.5) * 3);
  }
  if (c.boost > 0) for (let k = 0; k < 2; k++) emit(c.x - nfx * 2, c.y + 0.5, c.z - nfz * 2, (Math.random() - 0.5) * 2, 1 + Math.random() * 2, (Math.random() - 0.5) * 2);
  if (c.drifting && c.charge > 0.35 && !c.air) {   // sparks from the rear tyres, coloured by charge
    const tier = c.charge > 1.9 ? 2 : c.charge > 0.9 ? 1 : 0, ns = me ? 3 : 1;
    for (let k = 0; k < ns; k++) for (const sd of [-1, 1]) {
      emitSpark(c.x - nfx * 1.1 + nrx * sd * 0.8, c.y + 0.15, c.z - nfz * 1.1 + nrz * sd * 0.8,
        -nfx * 4 + nrx * sd * 2 + (Math.random() - 0.5) * 4, 2 + Math.random() * 3, -nfz * 4 + nrz * sd * 2 + (Math.random() - 0.5) * 4, tier);
    }
  }
  if (me && (c.draft > 0.2 || c.slip > 0)) {   // wind streaks rushing past while you're in someone's tow
    for (let k = 0; k < 2; k++) {
      const a = Math.random() * TAU, r = 1.4 + Math.random() * 1.2;
      emit(c.x + nfx * 4 + nrx * Math.cos(a) * r, c.y + 1.2 + Math.sin(a) * r, c.z + nfz * 4 + nrz * Math.cos(a) * r, -nfx * 30, 0.5, -nfz * 30);
    }
  }

  // lap progress
  let delta = i - c.lastIdx;
  if (delta > S / 2) delta -= S; if (delta < -S / 2) delta += S;
  c.lastIdx = i;
  if (state.mode === 'race' && c.finish == null) {
    c.progress += delta;
    if (c.progress >= S) {
      c.progress -= S;
      c.lap++;
      if (me) {
        const lapTime = state.now - state.lapStart;
        state.lapStart = state.now;
        state.lastLaps.unshift(lapTime); state.lastLaps.length = Math.min(state.lastLaps.length, 3);
        const isBest = lapTime >= TRACKS[currentTrack].minLap && (state.best == null || lapTime < state.best);
        if (isBest) { state.best = lapTime; try { localStorage.setItem(bestKey(), String(lapTime)); } catch (e) {} }
        if (settings.mode === 'trial' && lapTime >= TRACKS[currentTrack].minLap) {
          const m = medalFor(currentTrack, lapTime), had = progress.medals[currentTrack];
          if (m && (!had || MEDAL_RANK[m] > MEDAL_RANK[had])) { progress.medals[currentTrack] = m; saveProgress(); state.newMedal = m; flash(m.toUpperCase() + ' MEDAL<small>' + fmt(lapTime) + '</small>', 1.8); }
        }
        state.laps.push(lapTime);
        // time trial: a lap faster than the stored ghost becomes the new ghost
        if (settings.mode === 'trial' && lapTime >= TRACKS[currentTrack].minLap && ghost.rec.length > 10 && (!ghost.data || lapTime < ghost.data.time)) {
          ghost.data = { time: lapTime, s: ghost.rec };
          try { localStorage.setItem(ghostKey(), JSON.stringify(ghost.data)); } catch (e) {}
        }
        if (settings.mode === 'trial' && isBest && ghost.rec.length > 10) chainLap(state.daily ? state.daily.key : currentTrack, lapTime, ghost.rec.slice());
        ghost.rec = []; ghost.recT = 0;
        if (c.lap === LAPS) {   // final lap: big banner, a jingle, and the music picks up a little
          flash('FINAL LAP<small>' + fmt(lapTime) + (isBest ? ' · NEW BEST LAP' : '') + '</small>', 2.2);
          play('finalLap'); audio.musicRate = 1.12;
        } else if (c.lap < LAPS) {
          flash(fmt(lapTime) + (isBest ? '<small>NEW BEST LAP</small>' : `<small>LAP ${c.lap}</small>`), 2);
          play('lap');
        }
      }
      if (c.lap > LAPS) finishKart(c);
    }
  }
}

