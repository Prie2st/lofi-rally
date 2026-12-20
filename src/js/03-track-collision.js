// Static track geometry, in world metres after any widening. Index short rail
// spans by cell so even a busy corner only tests the pieces next to the kart.
const barrierCells = new Map();
const barrierCell = v => Math.floor(v / 5);
function addBarrier(x, z, bx, bz, pad, deck = false) {
  const dx = bx - x, dz = bz - z, len = Math.hypot(dx, dz);
  const span = { x: (x + bx) / 2, z: (z + bz) / 2, dx: dx / 2, dz: dz / 2,
    nx: len ? -dz / len : 0, nz: len ? dx / len : 0, pad, deck };
  // Four metres covers the furthest corner from the centre of every fitted rig.
  const reach = 4 + pad;
  for (let i = barrierCell(Math.min(x, bx) - reach); i <= barrierCell(Math.max(x, bx) + reach); i++) {
    for (let j = barrierCell(Math.min(z, bz) - reach); j <= barrierCell(Math.max(z, bz) + reach); j++) {
      const key = i * 100003 + j;
      if (!barrierCells.has(key)) barrierCells.set(key, []);
      barrierCells.get(key).push(span);
    }
  }
}

function indexBarriers(group, bridge) {
  barrierCells.clear();
  group.updateMatrixWorld(true);
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  group.traverse(o => {
    if (!o.isMesh) return;
    if (o.userData.gatePost) {
      o.getWorldPosition(a);
      addBarrier(a.x, a.z, a.x, a.z, .43);
      return;
    }
    if (!bridge) return;
    const name = o.parent.name, pos = o.geometry.attributes.position;
    if (/^(startLights|finish)/.test(name)) {
      // Only the two feet of the overhead structure obstruct the road.
      for (const side of [-1, 1]) {
        const foot = new THREE.Box3();
        for (let j = 0; j < pos.count; j++) {
          a.fromBufferAttribute(pos, j).applyMatrix4(o.matrixWorld);
          if (a.y < H[0] + 1 && a.x * side > 0) foot.expandByPoint(a);
        }
        if (!foot.isEmpty()) {
          foot.getCenter(a);
          addBarrier(a.x, a.z, a.x, a.z, .25);
        }
      }
      return;
    }
    if (/^(pneuWall|[13][BW]?pneu|barrel)/.test(name)) {
      // The kit's tyre rows are axis aligned. Use the complete stack, including
      // low and isolated tyres that are absent from the centreline samples.
      const { min, max } = new THREE.Box3().setFromObject(o);
      const pad = Math.min(max.x - min.x, max.z - min.z) * .5;
      addBarrier(min.x + pad, min.z + pad, max.x - pad, max.z - pad, pad);
      return;
    }
    if (!/^(barriers|bridgeBarriers|arrowsLeft)/.test(name)) return;
    const index = o.geometry.index, seen = new Set();
    const read = (v, i) => v.fromBufferAttribute(pos, index ? index.getX(i) : i).applyMatrix4(o.matrixWorld);
    // Project the edges of the actual guardrails and chevron boards. Merge
    // stacked edges on the same line and allow for posts at panel joins.
    const key = v => Math.round(v.x * 8) * 100003 + Math.round(v.z * 8);
    for (let j = 0; j < (index ? index.count : pos.count); j += 3) {
      for (let k = 0; k < 3; k++) {
        read(a, j + k); read(b, j + (k + 1) % 3);
        if ((a.x - b.x) ** 2 + (a.z - b.z) ** 2 < .04) continue;
        const u = key(a), v = key(b), id = Math.min(u,v) + '/' + Math.max(u,v);
        if (seen.has(id)) continue;
        seen.add(id);
        addBarrier(a.x, a.z, b.x, b.z, .16, name.startsWith('bridgeBarriers') && Math.min(a.y,b.y) > 3);
      }
    }
  });
}

const fallbackHull = { halfWidth: 1.25, halfLength: 1.7, offset: 0 };
// Separating axes of a rectangle and a segment: both kart axes and the
// rail normal. Taking the deepest contact first keeps adjoining spans smooth.
function resolveBarriers(c, oldX, oldZ) {
  const { halfWidth: w, halfLength: l, offset } = c.rig?.hull || fallbackHull;
  const yaw = c.h + (c.spin > 0 ? c.spinAng : 0) + (c.air && c.trick ? Math.min(1, c.trickT / .42) ** .8 * TAU : 0);
  const fx = Math.sin(yaw), fz = Math.cos(yaw), rx = fz, rz = -fx;
  const i = c.idx, n = NRM[i], deck = !!WALLS[i];
  const dx = c.x - oldX, dz = c.z - oldZ;
  // Include motion from another kart pushing us. Each step is shorter than
  // the narrowest half-width so the contact normal stays on the entry side.
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / .6));
  let x = oldX + fx * offset, z = oldZ + fz * offset, impact = 0, hitX = 0, hitZ = 0;
  for (let step = 0; step < steps; step++) {
    x += dx / steps; z += dz / steps;
    for (let pass = 0; pass < 6; pass++) {
      let depth = 0, nx = 0, nz = 0;
      if (deck || TUNL[i] || TUNR[i]) {
        const lat = (x - P[i].x) * n.x + (z - P[i].z) * n.z;
        const reach = l * Math.abs(fx*n.x + fz*n.z) + w * Math.abs(rx*n.x + rz*n.z);
        const side = lat >= 0 ? 1 : -1;
        const limit = deck ? HW : (side > 0 ? TUNL[i] : TUNR[i]);
        if (limit && Math.abs(lat) + reach > limit) {
          depth = Math.abs(lat) + reach - limit;
          nx = -side*n.x; nz = -side*n.z;
        }
      }
      const nearby = barrierCells.get(barrierCell(x) * 100003 + barrierCell(z));
      if (nearby) for (const s of nearby) {
        if (s.deck && !deck) continue;
        if (!s.deck && deck && H[i] > 3) continue;
        const ax = x - s.x, az = z - s.z;
        const side = ax*rx + az*rz, along = ax*fx + az*fz;
        const across = w + s.pad + Math.abs(s.dx*rx + s.dz*rz) - Math.abs(side);
        if (across <= depth) continue;
        const end = l + s.pad + Math.abs(s.dx*fx + s.dz*fz) - Math.abs(along);
        if (end <= depth) continue;
        const d = ax*s.nx + az*s.nz;
        const normal = s.dx || s.dz ? s.pad + w*Math.abs(rx*s.nx + rz*s.nz)
          + l*Math.abs(fx*s.nx + fz*s.nz) - Math.abs(d) : Infinity;
        if (normal <= depth) continue;
        depth = Math.min(normal, across, end);
        const sign = (depth === normal ? d : depth === across ? side : along) < 0 ? -1 : 1;
        nx = sign * (depth === normal ? s.nx : depth === across ? rx : fx);
        nz = sign * (depth === normal ? s.nz : depth === across ? rz : fz);
      }
      if (depth <= 1e-6) break;
      x += nx * (depth + .001); z += nz * (depth + .001);
      const speed = -(c.vx * nx + c.vz * nz);
      if (speed > 0 && !c.net) {
        c.vx += 1.4 * speed * nx; c.vz += 1.4 * speed * nz;
        if (speed > impact) { impact = speed; hitX = nx; hitZ = nz; }
      }
    }
  }
  c.x = x - fx * offset; c.z = z - fz * offset;
  c.lat = (c.x - P[i].x) * n.x + (c.z - P[i].z) * n.z;
  if (impact > 4) {
    c.drifting = false; c.charge = 0; c.hop = Math.max(c.hop, .6);
    if (c === car) { flash('BONK', .4); play('bonk'); shake = Math.max(shake, clamp(impact / 25, .2, .8)); }
    else play('bump', c.x, c.z);
    for (let k = 0; k < (c === car ? 24 : 10); k++)
      emit(c.x - hitX*w, c.y + .6, c.z - hitZ*w, (Math.random()-.5)*5 + hitX*3, 2 + Math.random()*3, (Math.random()-.5)*5 + hitZ*3);
  }
}
