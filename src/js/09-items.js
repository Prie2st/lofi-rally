// ---------- items: pick up from crystals, use with E (or the ITEM button) ----------
//   Cocoa boost: a long speed burst.  Snowball: flies ahead and homes on the nearest kart in front; a hit spins it out.
//   Ice patch: dropped behind you; the next kart to drive over it spins out.
const fx = new THREE.Group(); scene.add(fx);
const snowballs = [], patches = [], decoys = [];
const decoyMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0xc7a8ff).convertSRGBToLinear(), emissive: new THREE.Color(0x7a3c9e).convertSRGBToLinear(),
  emissiveIntensity: 0.6, roughness: 0.15, transparent: true, opacity: 0.88, flatShading: true });
const ballGeo = new THREE.SphereGeometry(0.45, 12, 10);
const ballMat = new THREE.MeshStandardMaterial({ color: 0xf6faff, roughness: 0.8 });
const patchGeo = new THREE.CircleGeometry(1.6, 24); patchGeo.rotateX(-Math.PI / 2);
const patchMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0x8fd3f5).convertSRGBToLinear(), roughness: 0.05, metalness: 0.2,
  transparent: true, opacity: 0.75, polygonOffset: true, polygonOffsetFactor: -6 });
function rollItem(c) {
  // catch-up by item odds: how far behind the leader you are picks the table
  const list = standings(), rank = list.indexOf(c), gap = total(list[0]) - total(c);
  const w = rank === 0 ? { cocoa: 1, snowball: 2, ice: 4, shield: 3, decoy: 3, triple: 0, blizzard: 0 }
    : gap > 140 ? { cocoa: 5, snowball: 2, ice: 0, shield: 0, decoy: 0, triple: 4, blizzard: 3 }
    : gap > 50 ? { cocoa: 4, snowball: 3, ice: 1, shield: 1, decoy: 1, triple: 2, blizzard: 1 }
    : { cocoa: 2, snowball: 4, ice: 2, shield: 2, decoy: 2, triple: 1, blizzard: 0 };
  const style = c.ai && c.ai.rival ? c.ai.rival.style : '';
  if (style === 'trickster') { w.snowball += 3; w.ice += 2; }      // Mochi loves throwing things
  if (style === 'defensive') { w.shield += 3; w.ice += 2; }        // Tundra guards its place
  if (style === 'aggressive') { w.snowball += 2; w.cocoa += 2; }   // Blizz attacks
  let r = Math.random() * Object.values(w).reduce((a, b) => a + b, 0);
  for (const k in w) { r -= w[k]; if (r <= 0) return k; }
  return 'cocoa';
}
function spinOut(k, by) {
  if (k.spin > 0) return;
  if (k.shield > 0) {   // the snow shield soaks up one hit
    k.shield = 0;
    play('block', k === car ? null : k.x, k === car ? null : k.z);
    for (let i = 0; i < 16; i++) emit(k.x, k.y + 1.3, k.z, (Math.random() - 0.5) * 9, 1 + Math.random() * 5, (Math.random() - 0.5) * 9);
    if (k === car) flash('BLOCKED!', 0.7, true); else if (by === car) flash(k.name.toUpperCase() + ' BLOCKED IT', 0.8, true);
    return;
  }
  k.spin = 1.2; k.spinAng = 0; k.drifting = false; k.charge = 0; k.boost = 0;
  if (by && by !== k) {
    if (k.ai) { k.ai.grudge = by; k.ai.grudgeT = 25; }   // they'll come after whoever hit them
    if (by.ai && k === car) taunt(by, 'hit');
    else if (k.ai && by === car) taunt(k, 'gotHit');
  }
  if (k === car) { flash('SPUN OUT!', 0.9, true); play('spin'); shake = Math.max(shake, 0.6); }
  else { play('splat', k.x, k.z); if (by === car) flash('HIT ' + k.name.toUpperCase() + '!', 0.8, true); }
}
function useItem(c, netEv) {
  // netEv: another player's (or the host's rival's) item, replayed here from their position
  const it = netEv ? netEv.item : c.item; if (!it) return;
  let saved = null;
  if (netEv) { saved = { x: c.x, y: c.y, z: c.z, h: c.h, vf: c.vf, idx: c.idx }; Object.assign(c, { x: netEv.x, y: netEv.y, z: netEv.z, h: netEv.h, vf: netEv.vf, idx: netEv.idx }); }
  else { c.item = null; c.itemT = 0; }
  const pid = netEv ? netEv.id : (net.racing ? netKey(c) + ':' + (++net.seq) : null);
  let tgtKey = null;
  const fxx = Math.sin(c.h), fzz = Math.cos(c.h);
  const me = c === car, px = me ? null : c.x, pz = me ? null : c.z;
  if (it === 'triple' && !netEv) {   // three throws: the item stays until the last one is gone
    c.ammo = (c.ammo || 3) - 1;
    if (c.ammo > 0) c.item = 'triple';
  }
  if (it === 'snowball' || it === 'triple') {
    const m = new THREE.Mesh(ballGeo, ballMat); m.castShadow = true; fx.add(m);
    const sp = 58 + Math.max(0, c.vf);
    snowballs.push({ id: pid, m, owner: c, x: c.x + fxx * 2.6, z: c.z + fzz * 2.6, y: c.y + 0.9, vx: fxx * sp, vz: fzz * sp, idx: c.idx, t: 3, target: c.ai && c.ai.grudge && c.ai.grudgeT > 0 ? c.ai.grudge : null });
    play('throw', px, pz);
  } else if (it === 'decoy') {
    const m = new THREE.Mesh(crystalGeo, decoyMat); m.castShadow = true; fx.add(m);
    const x = c.x - fxx * 3.4, z = c.z - fzz * 3.4;
    decoys.push({ id: pid, m, owner: c, x, z, y: c.y + 1.2, t: 30, age: 0 });
    m.position.set(x, c.y + 1.2, z);
    play('decoy', px, pz);
  } else if (it === 'blizzard') {   // a whiteout over the race leader (or second place, if that's you)
    const order = standings().filter(k => k.finish == null);
    const target = netEv ? net.keys.get(netEv.tgt) : order[0] !== c ? order[0] : order[1];
    if (target) {
      tgtKey = netKey(target);
      target.blind = 3.2;
      for (let k = 0; k < 40; k++) emit(target.x + (Math.random() - 0.5) * 8, target.y + 1 + Math.random() * 4, target.z + (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 10, Math.random() * 3, (Math.random() - 0.5) * 10);
      if (target === car) { flash('WHITEOUT!', 1.0, true); play('blizzard'); }
      else { play('blizzard', target.x, target.z); if (me) flash('BLIZZARD ON ' + target.name.toUpperCase(), 0.9, true); }
      if (target.ai && c === car) taunt(target, 'gotHit');
    }
  } else if (it === 'cocoa') {
    if (!netEv) c.boost = Math.max(c.boost, 1.8);
    if (me) flash('COCOA BOOST', 0.6, true);
    play('boost', px, pz);
  } else if (it === 'ice') {
    const m = new THREE.Mesh(patchGeo, patchMat); m.receiveShadow = true; fx.add(m);
    const x = c.x - fxx * 3.2, z = c.z - fzz * 3.2;
    patches.push({ id: pid, m, owner: c, x, z, y: c.y + 0.06, t: 25, age: 0 });
    m.position.set(x, c.y + 0.06, z);
    play('ice', px, pz);
  } else if (it === 'shield') {
    if (!netEv) c.shield = 8;
    if (me) flash('SNOW SHIELD', 0.6, true);
    play('shield', px, pz);
  }
  if (netEv) { Object.assign(c, saved); return; }
  if (c === car) tutFlag('used');
  if (net.racing) netSend({ t: 'ev', k: 'use', who: netKey(c), item: it, id: pid, tgt: tgtKey,
    x: +c.x.toFixed(2), y: +c.y.toFixed(2), z: +c.z.toFixed(2), h: +c.h.toFixed(3), vf: +c.vf.toFixed(1), idx: c.idx });
  if (!c.item && c.bag.length) { c.item = c.bag.shift(); c.itemT = 0; c.ammo = 0; }   // next item moves up
}
function clearItems() {
  for (const b of snowballs) fx.remove(b.m);
  for (const p of patches) fx.remove(p.m);
  for (const d of decoys) fx.remove(d.m);
  snowballs.length = 0; patches.length = 0; decoys.length = 0;
  for (const c of karts) { c.item = null; c.itemT = 0; c.spin = 0; c.shield = 0; c.stall = 0; c.ammo = 0; c.bag = []; c.blind = 0; if (c.ai) { c.ai.grudge = null; c.ai.grudgeT = 0; } }
  const trial = settings.mode === 'trial';   // time trials are clean laps: no crystals
  for (const cr of crystals) { cr.cool = 0; cr.mesh.visible = !trial; }
}
function updateItems(dt, time) {
  const racing = state.mode === 'race', trial = settings.mode === 'trial';
  for (const c of karts) {   // snow shields wear off; the bubble shimmers and flickers in its last second
    if (c.shield > 0) c.shield = Math.max(0, c.shield - dt);
    const bub = c.vis.bubble;
    bub.visible = c.shield > 0 && !c.out && (c.shield > 1 || Math.sin(time * 30) > 0);
    if (bub.visible) { const s = 1 + Math.sin(time * 6) * 0.04; bub.scale.set(s, s * 0.85, s * 1.2); }
  }
  // crystals spin and bob; a kart without an item that drives through one picks it up
  for (const cr of crystals) {
    if (trial) { cr.mesh.visible = false; continue; }
    if (cr.cool > 0) { cr.cool -= dt; if (cr.cool <= 0) cr.mesh.visible = true; continue; }
    cr.mesh.rotation.y = time * 1.6 + cr.phase; cr.mesh.position.y = cr.y + Math.sin(time * 2.4 + cr.phase) * 0.25;
    if (!racing) continue;
    for (const c of karts) {
      if (c.out || (c.finish != null && c !== car)) continue;
      const dx = c.x - cr.x, dz = c.z - cr.z;
      if (dx * dx + dz * dz < 4.4 && Math.abs(c.y + 1 - cr.y) < 2.5) {
        cr.cool = 4; cr.mesh.visible = false;
        for (let k = 0; k < 14; k++) emit(cr.x, cr.y, cr.z, (Math.random() - 0.5) * 8, 2 + Math.random() * 5, (Math.random() - 0.5) * 8);
        if (!c.net && (!c.item || c.bag.length < 2) && c.finish == null) {   // up to three items: one ready, two waiting
          const got = rollItem(c);
          if (!c.item) { c.item = got; c.itemT = 0; } else c.bag.push(got);
          if (c === car) { flash(ITEMS[got].label.toUpperCase() + (c.bag.length ? `<small>${c.bag.length + 1} OF 3 ITEMS</small>` : ''), 0.8, true); play('pickup'); }
        }
        break;
      }
    }
  }
  // snowballs: home on the nearest kart ahead of the thrower, stop at barriers and trees
  for (let n = snowballs.length - 1; n >= 0; n--) {
    const b = snowballs[n];
    b.t -= dt;
    let target = b.target && !b.target.out && Math.hypot(b.target.x - b.x, b.target.z - b.z) < 130 ? b.target : null, best = target ? -1 : 130;
    for (const k of karts) {
      if (k === b.owner || k.out) continue;
      const ahead = total(k) - total(b.owner);
      const d = Math.hypot(k.x - b.x, k.z - b.z);
      if (ahead > -3 && d < best) { best = d; target = k; }
    }
    if (target) {
      const sp = Math.hypot(b.vx, b.vz), want = Math.atan2(target.x - b.x, target.z - b.z);
      let ang = Math.atan2(b.vx, b.vz), d = want - ang;
      while (d > Math.PI) d -= TAU; while (d < -Math.PI) d += TAU;
      ang += clamp(d, -4 * dt, 4 * dt);
      b.vx = Math.sin(ang) * sp; b.vz = Math.cos(ang) * sp;
    }
    b.x += b.vx * dt; b.z += b.vz * dt;
    let bi = b.idx, bd = Infinity;
    for (let o = -30; o <= 30; o++) { const i = (b.idx + o + S) % S, dx = b.x - P[i].x, dz = b.z - P[i].z, dd = dx * dx + dz * dz; if (dd < bd) { bd = dd; bi = i; } }
    b.idx = bi;
    const lat = (b.x - P[bi].x) * NRM[bi].x + (b.z - P[bi].z) * NRM[bi].z;
    b.y += (H[bi] + 0.9 - b.y) * Math.min(1, dt * 10);
    b.m.position.set(b.x, b.y, b.z);
    // a snowball bursts on a barricade; over open snow it flies on until it's well off the track
    let gone = b.t <= 0 || lat > Math.min(wallAt(WL, bi) - 0.3, HW + 25) || -lat > Math.min(wallAt(WR, bi) - 0.3, HW + 25);
    for (const k of karts) {
      if (gone) break;
      if (k === b.owner && b.t > 2.7) continue;
      if (k.net) continue;   // another player's kart: their game decides
      if (Math.hypot(k.x - b.x, k.z - b.z) < 1.8 && Math.abs(k.y + 0.9 - b.y) < 2) { spinOut(k, b.owner); gone = true; netGone(b); }
    }
    if (gone) {
      for (let k = 0; k < 10; k++) emit(b.x, b.y, b.z, (Math.random() - 0.5) * 6, 1 + Math.random() * 4, (Math.random() - 0.5) * 6);
      fx.remove(b.m); snowballs.splice(n, 1);
    }
  }
  // ice patches: the first kart over one spins out (the dropper is safe for a moment)
  for (let n = patches.length - 1; n >= 0; n--) {
    const p = patches[n];
    p.t -= dt; p.age += dt;
    let gone = p.t <= 0;
    for (const k of karts) {
      if (gone) break;
      if (k === p.owner && p.age < 1.2) continue;
      if (k.net) continue;
      if (Math.hypot(k.x - p.x, k.z - p.z) < 1.9 && Math.abs(k.y - p.y) < 1.5) { spinOut(k, p.owner); gone = true; netGone(p); }
    }
    if (gone) { fx.remove(p.m); patches.splice(n, 1); }
  }
  // fake crystals: look like a pick-up (but purple, and spinning the wrong way); drive through one and you spin
  for (let n = decoys.length - 1; n >= 0; n--) {
    const d = decoys[n];
    d.t -= dt; d.age += dt;
    d.m.rotation.y = -time * 2.2; d.m.position.y = d.y + Math.sin(time * 3) * 0.2;
    let gone = d.t <= 0;
    for (const k of karts) {
      if (gone) break;
      if (k === d.owner && d.age < 1.2) continue;
      if (k.net) continue;
      if (Math.hypot(k.x - d.x, k.z - d.z) < 2.1 && Math.abs(k.y + 1 - d.y) < 2.5) {
        spinOut(k, d.owner); gone = true; netGone(d);
        for (let q = 0; q < 14; q++) emit(d.x, d.y, d.z, (Math.random() - 0.5) * 8, 2 + Math.random() * 4, (Math.random() - 0.5) * 8);
      }
    }
    if (gone) { fx.remove(d.m); decoys.splice(n, 1); }
  }
  for (const c of karts) if (c.blind > 0) c.blind = Math.max(0, c.blind - dt);
}
function aiUseItem(c, dt) {
  if (!c.item) return;
  c.itemT += dt;
  // on Chill the rivals often fumble the timing and just fire items off at random
  if (Math.random() > DIFF[settings.diff].smart && Math.random() < dt * 0.4) { useItem(c); return; }
  const a = T[c.idx], b = T[(c.idx + 40) % S];
  const straight = a.x * b.x + a.z * b.z > 0.96;
  const gapTo = k => total(k) - total(c);
  const style = c.ai.rival ? c.ai.rival.style : '';
  const reach = style === 'aggressive' ? 90 : style === 'trickster' ? 110 : 70;          // how far ahead they'll throw
  const guard = style === 'defensive' ? 45 : style === 'trickster' ? 40 : 30;            // how close behind before dropping ice
  const others = karts.filter(k => k !== c && !k.out);
  const threatened = snowballs.some(s => s.owner !== c && Math.hypot(s.x - c.x, s.z - c.z) < 45);
  const foe = c.ai.grudge && c.ai.grudgeT > 0 && !c.ai.grudge.out ? c.ai.grudge : null;
  if (c.item === 'cocoa' && straight && !c.powder && c.spin <= 0) useItem(c);
  else if ((c.item === 'snowball' || c.item === 'triple') && (foe ? gapTo(foe) > 4 && gapTo(foe) < reach * 1.3 : others.some(k => gapTo(k) > 4 && gapTo(k) < reach))) useItem(c);
  else if ((c.item === 'ice' || c.item === 'decoy') && (foe ? gapTo(foe) < -3 && gapTo(foe) > -guard * 1.3 : others.some(k => gapTo(k) < -3 && gapTo(k) > -guard))) useItem(c);
  else if (c.item === 'blizzard' && standings()[0] !== c && c.itemT > 1.5) useItem(c);
  else if (c.item === 'shield' && (threatened || others.some(k => gapTo(k) < -2 && gapTo(k) > -20))) useItem(c);
  else if (c.itemT > (style === 'defensive' ? 14 : 10)) useItem(c);
}

