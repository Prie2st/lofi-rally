// ---------- tracks ----------
// Everything that depends on the track lives in trackGroup and is rebuilt when the track changes.
let P = [], T = [], NRM = [], H = [], S = 0;   // centreline points (x, 0, z), tangents, left normals, road heights
let TUNL = [], TUNR = [];                        // where the road runs through a tunnel (under the bridge): its side walls, per sample (0 = none)
let WALLS = [];                                 // 1 where the road is raised (bridge): side walls keep karts on it
let terrainH = () => 0;                         // snow ground height at (x, z)
// Drivable surfaces (road, kerbs, bridge deck, snow terrain meshes) indexed by a 2 m grid of their upward-facing
// triangles, so the height under any point is exact, layers included (the bridge passes over the road below it).
const surf = { cell: 2, map: new Map(), tri: null };
function buildSurface(root) {
  surf.map.clear();
  const tris = [];
  root.updateMatrixWorld(true);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  root.traverse(o => {
    if (!o.isMesh || !o.userData.surface) return;
    const g = o.geometry, pos = g.attributes.position, idx = g.index, n = idx ? idx.count : pos.count;
    for (let k = 0; k < n; k += 3) {
      const i0 = idx ? idx.getX(k) : k, i1 = idx ? idx.getX(k + 1) : k + 1, i2 = idx ? idx.getX(k + 2) : k + 2;
      a.fromBufferAttribute(pos, i0).applyMatrix4(o.matrixWorld);
      b.fromBufferAttribute(pos, i1).applyMatrix4(o.matrixWorld);
      c.fromBufferAttribute(pos, i2).applyMatrix4(o.matrixWorld);
      e1.subVectors(b, a); e2.subVectors(c, a);
      const ny = e1.z * e2.x - e1.x * e2.z, len = e1.clone().cross(e2).length();   // y of the face normal (either winding)
      if (!len || Math.abs(ny) / len < 0.5) continue;                               // walls and kerb sides are not ground
      tris.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    }
  });
  surf.tri = new Float32Array(tris);
  const C = surf.cell;
  for (let t = 0; t < surf.tri.length; t += 9) {
    const T = surf.tri;
    const x0 = Math.floor(Math.min(T[t], T[t + 3], T[t + 6]) / C), x1 = Math.floor(Math.max(T[t], T[t + 3], T[t + 6]) / C);
    const z0 = Math.floor(Math.min(T[t + 2], T[t + 5], T[t + 8]) / C), z1 = Math.floor(Math.max(T[t + 2], T[t + 5], T[t + 8]) / C);
    if ((x1 - x0 + 1) * (z1 - z0 + 1) > 400) continue;   // a giant ground plane: terrainH covers it
    for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) {
      const key = i * 100003 + j, l = surf.map.get(key);
      if (l) l.push(t); else surf.map.set(key, [t]);
    }
  }
}
// the highest surface at (x, z) that a kart at height yRef can step onto (kerbs yes, tyre walls and decks overhead no)
function groundAt(x, z, yRef) {
  const l = surf.map.get(Math.floor(x / surf.cell) * 100003 + Math.floor(z / surf.cell));
  let best = -Infinity;
  if (l) {
    const T = surf.tri;
    for (const t of l) {
      const ax = T[t], az = T[t + 2], bx = T[t + 3], bz = T[t + 5], cx = T[t + 6], cz = T[t + 8];
      const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (!d) continue;
      const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d, v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d, w = 1 - u - v;
      if (u < -1e-4 || v < -1e-4 || w < -1e-4) continue;
      const y = u * T[t + 1] + v * T[t + 4] + w * T[t + 7];
      if (y <= yRef + 0.7 && y > best) best = y;
    }
  }
  const g = terrainH(x, z);
  return best > -Infinity ? best : g;   // the meshes win; the terrain function only fills in beyond them
}
let trackGroup = null, currentTrack = null;
let world = { x0: -300, x1: 300, z0: -250, z1: 250 };   // drivable area, set per track
const trees = [];                               // collision circles (trees and rocks) for the current track
const wood = new THREE.MeshStandardMaterial({ color: 0x6b4226, roughness: 0.9, flatShading: true });
const checkTex = canvasTex(64, 16, (g) => {
  for (let x = 0; x < 8; x++) for (let y = 0; y < 2; y++) { g.fillStyle = (x + y) % 2 ? '#0f2233' : '#f2f7fb'; g.fillRect(x * 8, y * 8, 8, 8); }
}, 3, 1);
checkTex.magFilter = THREE.NearestFilter;

function setCenterline(points, heights, walls) {
  P = points; S = P.length; H = heights; WALLS = walls || new Array(S).fill(0); TUNL = new Array(S).fill(0); TUNR = new Array(S).fill(0);
  T = []; NRM = [];
  for (let i = 0; i < S; i++) {
    const a = P[(i - 1 + S) % S], b = P[(i + 1) % S];
    const t = new THREE.Vector3().subVectors(b, a).setY(0).normalize();
    T.push(t); NRM.push(new THREE.Vector3(-t.z, 0, t.x));
  }
}
let SHORTCUTS = [];   // { i, j, a:{x,z}, b:{x,z}, len, saved }: cut from sample i to sample j across the snow
function segDist(x, z, sc) {
  const ax = sc.a.x, az = sc.a.z, dx = sc.b.x - ax, dz = sc.b.z - az, L2 = dx * dx + dz * dz;
  const u = clamp(((x - ax) * dx + (z - az) * dz) / L2, 0, 1);
  return Math.hypot(x - ax - dx * u, z - az - dz * u);
}
const nearShortcut = (x, z, r) => SHORTCUTS.some(sc => segDist(x, z, sc) < r);
function findShortcuts(hw) {
  const cum = [0];
  for (let i = 1; i < S; i++) cum.push(cum[i - 1] + P[i].distanceTo(P[i - 1]));
  const step = S > 1500 ? 6 : 3, found = [];
  for (let i = 40; i < S - 60; i += step) {
    if (WALLS[i]) continue;
    for (let j = i + 20; j < S - 30; j += step) {
      const along = cum[j] - cum[i];
      if (along < 70) continue;
      if (along > 320) break;
      if (WALLS[j]) continue;
      const d = P[i].distanceTo(P[j]);
      const gain = along / 28 - d / 22;   // seconds saved on packed snow versus staying on the road
      const edge = hw + 10;   // past this far along the cut it has left the road behind
      if (d < edge * 2 + 6 || d > 150 || gain < 1.0 || gain > 3.2) continue;
      // in the middle the cut must stay well clear of every other stretch of road
      let clear = true;
      for (let u = edge; u < d - edge && clear; u += 3) {
        const x = P[i].x + (P[j].x - P[i].x) * u / d, z = P[i].z + (P[j].z - P[i].z) * u / d;
        if (distToTrack(x, z) < hw + 5) clear = false;
      }
      if (!clear) continue;
      found.push({ i, j, d, along, saved: along - d * 1.6, gain });
    }
  }
  found.sort((p, q) => Math.abs(p.gain - 2) - Math.abs(q.gain - 2));   // closest to a 2 s gain
  const out = [];
  for (const f of found) {
    if (out.length >= 2) break;
    if (out.some(o => !(f.j + 40 < o.i || f.i > o.j + 40))) continue;
    out.push({ i: f.i, j: f.j, a: { x: P[f.i].x, z: P[f.i].z }, b: { x: P[f.j].x, z: P[f.j].z }, len: f.d, saved: f.saved });
  }
  return out;
}
const shortcutMat = new THREE.MeshStandardMaterial({ map: trailTex, color: 0xdfe9f2, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2 });
const flagMat = new THREE.MeshStandardMaterial({ color: 0xff8a1f, roughness: 0.6, side: THREE.DoubleSide });
function buildShortcuts(g) {
  for (const sc of SHORTCUTS) {
    const dx = sc.b.x - sc.a.x, dz = sc.b.z - sc.a.z, L = Math.hypot(dx, dz), tx = dx / L, tz = dz / L, nx = -tz, nz = tx;
    const n = Math.ceil(L / 3), pos = [], uv = [], idx = [], W = 2.6;
    for (let k = 0; k <= n; k++) {
      const x = sc.a.x + dx * k / n, z = sc.a.z + dz * k / n;
      for (const s of [1, -1]) {
        const px = x + nx * W * s, pz = z + nz * W * s;
        pos.push(px, terrainH(px, pz) + 0.05, pz); uv.push(s > 0 ? 0 : 1, (L * k / n) / 22);
      }
      if (k < n) { const a = k * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx); geo.computeVertexNormals();
    const strip = new THREE.Mesh(geo, shortcutMat); strip.receiveShadow = true; strip.userData.surface = true; g.add(strip);
    // orange flags down both sides, and a sign at the way in
    const pole = new THREE.CylinderGeometry(0.07, 0.07, 1.8, 5); pole.translate(0, 0.9, 0);
    const flag = new THREE.PlaneGeometry(0.7, 0.45); flag.translate(0.35, 1.55, 0);
    for (let u = 6; u < L - 4; u += 10) for (const s of [1, -1]) {
      const x = sc.a.x + tx * u + nx * (W + 0.8) * s, z = sc.a.z + tz * u + nz * (W + 0.8) * s, y = terrainH(x, z);
      const p = new THREE.Mesh(pole, wood); p.position.set(x, y, z); g.add(p);
      const f = new THREE.Mesh(flag, flagMat); f.position.set(x, y, z); f.rotation.y = Math.atan2(tx, tz) + Math.PI / 2; f.castShadow = true; g.add(f);
    }
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 96;
    const tex = new THREE.CanvasTexture(cv); tex.encoding = THREE.sRGBEncoding;
    const draw = () => { const c = cv.getContext('2d'); c.fillStyle = '#ff8a1f'; c.fillRect(0, 0, 256, 96); c.fillStyle = '#0f2233';
      c.font = '34px Bungee, Impact, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('SHORTCUT', 128, 50); tex.needsUpdate = true; };
    draw(); if (document.fonts) document.fonts.load('34px Bungee').then(draw).catch(() => {});
    const sign = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex })); sign.scale.set(3.2, 1.2, 1);
    const sx = sc.a.x + tx * 5, sz = sc.a.z + tz * 5; sign.position.set(sx, terrainH(sx, sz) + 3.4, sz); g.add(sign);
  }
}

// ---------- 5. ramps: kickers on straights for jumps (and tricks) ----------
const rampTex = canvasTex(64, 64, (c, w, h) => {
  c.fillStyle = '#ffc53d'; c.fillRect(0, 0, w, h); c.fillStyle = '#0f2233';
  for (let k = -2; k < 4; k++) { c.beginPath(); c.moveTo(k * 32, h); c.lineTo(k * 32 + 16, h); c.lineTo(k * 32 + 48, 0); c.lineTo(k * 32 + 32, 0); c.fill(); }
}, 1, 1);
const rampMat = new THREE.MeshStandardMaterial({ map: rampTex, roughness: 0.7 });
const rampSide = new THREE.MeshStandardMaterial({ color: 0x6b4226, roughness: 0.9 });
let RAMPS = [];
function pickRamps(n) {
  if (!n) return [];
  let len = 0; for (let i = 0; i < S; i++) len += P[i].distanceTo(P[(i + 1) % S]);
  const rows = Math.max(3, Math.round(len / 200)), avoid = [];
  for (let r = 0; r < rows; r++) avoid.push(Math.round((r + 0.5) * S / rows) % S);   // crystal rows
  const per = len / S, cand = [];
  for (let i = Math.round(70 / per); i < S - Math.round(50 / per); i += 3) {
    if (WALLS[i] || avoid.some(a => Math.abs(a - i) * per < 30)) continue;
    const a = T[(i - Math.round(25 / per) + S) % S], b = T[(i + Math.round(25 / per)) % S];
    if (a.x * b.x + a.z * b.z < 0.985) continue;   // straight road only
    if (SHORTCUTS.some(sc => Math.abs(sc.i - i) * per < 40 || Math.abs(sc.j - i) * per < 40)) continue;
    cand.push(i);
  }
  const out = [];
  for (let k = 0; k < n; k++) {   // spread them round the lap
    const want = Math.round((k + 0.3) * S / n);
    let best = null;
    for (const i of cand) if (!out.some(o => Math.abs(o.i - i) * per < 120) && (best == null || Math.abs(i - want) < Math.abs(best - want))) best = i;
    if (best != null) out.push({ i: best, side: k % 2 ? 1 : -1 });
  }
  return out;
}
function buildRamps(g) {
  const per = (() => { let L = 0; for (let i = 0; i < S; i++) L += P[i].distanceTo(P[(i + 1) % S]); return L / S; })();
  for (const r of RAMPS) {
    const len = Math.max(3, Math.round(6.5 / per)), i0 = r.i, i1 = (r.i + len) % S;
    const width = Math.min(6.5, HW * 1.1), off = r.side * Math.max(0, HW - width / 2 - 0.6);
    const pos = [], idx = [], uv = [];
    const at = (i, l, up) => { const p = P[i], n = NRM[i]; return [p.x + n.x * l, H[i] + up, p.z + n.z * l]; };
    // top face rising from the road to a 1.3 m lip, then the back drops straight down
    for (let k = 0; k <= len; k++) {
      const i = (i0 + k) % S, up = 0.03 + 1.3 * Math.pow(k / len, 1.4);
      pos.push(...at(i, off - width / 2, up), ...at(i, off + width / 2, up)); uv.push(0, k / len * 2, 1, k / len * 2);
      if (k < len) { const a = k * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    }
    const top = new THREE.BufferGeometry();
    top.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); top.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    top.setIndex(idx); top.computeVertexNormals();
    const m = new THREE.Mesh(top, rampMat); m.material.side = THREE.DoubleSide; m.castShadow = true; m.receiveShadow = true; m.userData.surface = true; g.add(m);
    // back and sides
    const bp = [], bi = [];
    const lipL = at(i1, off - width / 2, 1.33), lipR = at(i1, off + width / 2, 1.33), botL = at(i1, off - width / 2, 0), botR = at(i1, off + width / 2, 0);
    bp.push(...lipL, ...lipR, ...botL, ...botR); bi.push(0, 2, 1, 1, 2, 3);
    for (const sgn of [-1, 1]) for (let k = 0; k < len; k++) {
      const ia = (i0 + k) % S, ib = (i0 + k + 1) % S, l = off + sgn * width / 2;
      const ua = 0.03 + 1.3 * Math.pow(k / len, 1.4), ub = 0.03 + 1.3 * Math.pow((k + 1) / len, 1.4), base = bp.length / 3;
      bp.push(...at(ia, l, 0), ...at(ib, l, 0), ...at(ia, l, ua), ...at(ib, l, ub)); bi.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
    const sideG = new THREE.BufferGeometry(); sideG.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3)); sideG.setIndex(bi); sideG.computeVertexNormals();
    const sm = new THREE.Mesh(sideG, rampSide); sm.material.side = THREE.DoubleSide; sm.castShadow = true; g.add(sm);
    r.lat = off;
  }
}

function distToTrack(x, z) {
  let best = Infinity;
  const step = S > 1500 ? 4 : 2;
  for (let i = 0; i < S; i += step) {
    const dx = x - P[i].x, dz = z - P[i].z, d = dx * dx + dz * dz;
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}
function trackBounds() {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const p of P) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }
  return { x0, x1, z0, z1, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, r: Math.hypot(x1 - x0, z1 - z0) / 2 };
}

// Clearance is measured from the driving surface to the bottom of the sign.
const GATE_CLEARANCE = 6.5;
function buildGate(g, hw) {
  const p = P[0], n = NRM[0], t = T[0], y = H[0];
  const line = new THREE.Mesh(new THREE.PlaneGeometry(hw * 2, 2), new THREE.MeshStandardMaterial({ map: checkTex, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -4 }));
  line.rotation.x = -Math.PI / 2; line.rotation.z = Math.atan2(t.x, t.z);
  line.position.set(p.x, y + 0.07, p.z); g.add(line);
  for (const s of [1, -1]) {
    const height = GATE_CLEARANCE + 1.6;
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.6, height, 0.6), wood);
    post.position.set(p.x + n.x * (hw + 1) * s, y + height / 2, p.z + n.z * (hw + 1) * s);
    post.userData.gatePost = true;
    post.castShadow = true; g.add(post);
  }
  const bc = document.createElement('canvas'); bc.width = 2048; bc.height = 256;
  const banner = new THREE.CanvasTexture(bc); banner.anisotropy = MAX_ANISO; banner.encoding = THREE.sRGBEncoding;
  const draw = () => {
    const c = bc.getContext('2d');
    c.setTransform(2, 0, 0, 2, 0, 0);
    c.fillStyle = '#0f2233'; c.fillRect(0, 0, 1024, 128);
    c.fillStyle = '#7cc4e8'; c.fillRect(0, 0, 1024, 10); c.fillRect(0, 118, 1024, 10);
    c.fillStyle = '#f2f7fb'; c.font = '64px Bungee, Impact, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    for (let col=0;col<8;col++) for (let row=0;row<4;row++) {
      c.fillStyle = (row + col) % 2 ? '#f8fdff' : '#0e2036';
      for (const edge of [0,808]) c.fillRect(edge + col*27,10 + row*27,27,27);
    }
    c.fillStyle = '#ffffff'; c.fillText('YETI', 412, 68);
    c.fillStyle = '#ffca22'; c.fillText('SLIDE', 607, 68);
    banner.needsUpdate = true;
  };
  draw();
  if (document.fonts) document.fonts.load('64px Bungee').then(draw).catch(() => {});
  const bMat = new THREE.MeshStandardMaterial({ map: banner, roughness: 0.7 });
  const b = new THREE.Mesh(new THREE.BoxGeometry((hw + 1) * 2 + 0.6, 1.6, 0.3), [wood, wood, wood, wood, bMat, bMat]);
  b.position.set(p.x, y + GATE_CLEARANCE + .8, p.z); b.rotation.y = Math.atan2(t.x, t.z);
  b.castShadow = true; g.add(b);
}

// Instanced meshes in r128 submit the entire forest. Compact only their draw
// lists, keeping the same trees and collision data for every player.
// Instanced, snow-capped pines at existing collision points, one shared mesh.
function triangleBatch() {
  const pos = [], rgb = [];
  function tri(a,b,c,color) {
    const shade = new THREE.Color(color).convertSRGBToLinear();
    pos.push(...a,...b,...c);
    for (let k=0;k<3;k++) rgb.push(shade.r,shade.g,shade.b);
  }
  function quad(a,b,c,d,color) { tri(a,b,c,color); tri(c,d,a,color); }
  function finish() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
    geo.setAttribute('color',new THREE.Float32BufferAttribute(rgb,3));
    geo.computeVertexNormals(); geo.computeBoundingSphere(); return geo;
  }
  return {tri,quad,finish};
}
const alpineMaterial = new THREE.MeshLambertMaterial({vertexColors:true,side:THREE.DoubleSide});
let firShape;
function plantSpruce(group,trees) {
  if (!trees.length) return;
  if (!firShape) {
    const {tri,quad,finish} = triangleBatch();
    const ring = (r,y,phase,drop=0) => Array.from({length:10},(_,j)=>{
      const a = j*TAU/10 + phase, radius = r*(j%2 ? .85 : 1);
      return [radius*Math.cos(a),y-(j%2 ? 0 : drop),radius*Math.sin(a)];
    });
    const band = (a,b,color) => a.forEach((p,i)=>quad(p,b[i],b[(i+1)%10],a[(i+1)%10],color));
    band(ring(.32,-.2,0),ring(.21,3,0),0x753927);
    for (let i=0;i<4;i++) {
      const y = 1.45 + i*1.78, r = 2.36-i*.405, a = .33*i;
      const hem = ring(r,y,a,.44), edge = ring(r*.88,y+.74,a,.27);
      const snow = ring(r*.97,y+.58,a,.29);
      band(hem,edge,[0x004b48,0x056258,0x07746a,0x0f8980][i]);
      band(edge,snow,0xb1d7fc);
      for (let k=0;k<10;k++) {
        const j=(k+1)%10;
        tri(hem[k],hem[j],[0,y+.55,0],0x052c34);
        tri(snow[k],[.06,y+3.18,.1],snow[j],k%2 ? 0xd0edff : 0xeffbff);
      }
    }
    firShape = finish();
  }
  const mesh = new THREE.InstancedMesh(firShape,alpineMaterial,trees.length);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.castShadow = mesh.receiveShadow = true;
  group.add(mesh);
  const instances = trees.map(t=>{
    const s = .54+t.grow*.97;
    const matrix = new THREE.Matrix4().makeRotationY(t.r).scale(new THREE.Vector3(s,s,s)).setPosition(t.x,t.y,t.z);
    return {matrix,bounds:firShape.boundingSphere.clone().applyMatrix4(matrix)};
  });
  forestBatches.push({meshes:[mesh],instances,near:true,slots:[]});
}
// One batch of pennants and cloth course markers, independent of physics.
function addRaceDecor(group,id) {
  const {tri,quad,finish} = triangleBatch();
  const hw = TRACKS[id].hw, colors = [0xff393e,0xffaf08,0x0079f8,0xffffff];
  let meters = 0, interval = 0;
  for (let i=0;i<S;i++) {
    if (i) meters += P[i].distanceTo(P[i-1]);
    if (i && (meters < (id === 'circuit' ? 34 : 24) || WALLS[i])) continue;
    meters = 0;
    const point = (l,y,s=0)=>[P[i].x+NRM[i].x*l+T[i].x*s,H[i]+y,P[i].z+NRM[i].z*l+T[i].z*s];
    // Keep transverse strings off jump approaches, landings and both levels of the crossover.
    const span = interval % 8 === 0 && !(id === 'bridge' && !i) && !TUNL[i] && !TUNR[i]
      && !RAMPS.some(r => P[r.i].distanceToSquared(P[i]) < 80 * 80);
    const height = span ? GATE_CLEARANCE + (i ? 2.1 : 3.7) : interval%4===0 ? 5.8 : 2.8;
    const width = hw + (i ? 1.25 : 2.4);
    for (const side of [-1,1]) {
      const offset = width * side, col = colors[(interval + (side>0?0:2))%4];
      const v = (x,h,layer=0)=>point(offset+side*x,h,-layer);
      quad(v(-.065,-.8),v(.065,-.8),v(.065,height),v(-.065,height),0x12294b);
      quad(v(.064,height*.34),v(.86,height*.34+.32),v(1.12,height-.2),v(.064,height),col);
      quad(v(.064,height*.47,.025),v(.89,height*.47+.32,.025),v(.92,height*.47+.58,.025),v(.064,height*.47+.26,.025),0xffffff);
    }
    if (span) {
      const count = Math.round(2*width/1.05);
      const loc = (t,down=0)=>point((2*t-1)*width,height-.8*Math.sin(t*Math.PI)-down);
      for(let j=0;j<count;j++){
        const a=j/count,b=(j+1)/count;
        quad(loc(a),loc(b),loc(b,.05),loc(a,.05),0x162c46);
        tri(loc(a+.004),loc(b-.004),loc((a+b)/2,.9),colors[(j+interval)%4]);
      }
    }
    interval++;
  }
  const m = new THREE.Mesh(finish(),alpineMaterial); m.receiveShadow=true; group.add(m);
}
// A distant ski village outside the drivable boundary. One static draw, no
// random-number consumption (the race seed must stay identical online).
function buildVillage(group,bb) {
  const {quad,tri,finish} = triangleBatch();
  const snow = 0xe6f6ff, trim = 0x462635;
  function lodge(ox,oz,angle,s,seed) {
    const oy = terrainH(ox,oz), dx = Math.cos(angle)*s, dz = Math.sin(angle)*s;
    const v = (x,y,z)=>[ox+x*dx-z*dz,oy+y*s,oz+x*dz+z*dx];
    const body = [0xca572f,0xe1a040,0x256998,0xb34231][seed%4];
    const roof = [0x872e35,0x1a3859,0x164d59][seed%3];
    function box(x0,y0,z0,x1,y1,z1,col) {
      const a=v(x0,y0,z0),b=v(x1,y0,z0),c=v(x1,y0,z1),d=v(x0,y0,z1);
      const e=v(x0,y1,z0),f=v(x1,y1,z0),g=v(x1,y1,z1),h=v(x0,y1,z1);
      quad(a,e,f,b,col);quad(b,f,g,c,col);quad(c,g,h,d,col);quad(d,h,e,a,col);quad(e,h,g,f,col);
    }
    box(-5,-8,-4,5,6,4,body);
    box(-5.1,2.7,-4.1,5.1,3.1,4.1,trim);
    for(const side of [-1,1]){
      const front = (a,b,c,d,col,depth)=>quad(v(a,b,side*depth),v(c,b,side*depth),v(c,d,side*depth),v(a,d,side*depth),col);
      tri(v(-5,6,4*side),v(5,6,4*side),v(0,9,4*side),body);
      for(const y of [1,4,6.5])for(const x of (y>6?[0]:[-3,0,3])){
        front(x-1,y-.2,x+1,y+1.5,trim,4.14);
        front(x-.69,y,x+.69,y+1.24,0xffdb66,4.2);
        front(x-.06,y,x+.06,y+1.24,trim,4.24);
        front(x-1.1,y-.24,x+1.1,y-.05,snow,4.26);
      }
      const eave=6*side;
      quad(v(0,9,-5),v(0,9,5),v(eave,5.4,5),v(eave,5.4,-5),roof);
      quad(v(0,9.55,-5),v(0,9.55,5),v(eave,5.95,5),v(eave,5.95,-5),snow);
      quad(v(eave,5.4,-5),v(eave,5.4,5),v(eave,5.95,5),v(eave,5.95,-5),snow);
      for(const z of [-5,5])quad(v(0,9,z),v(eave,5.4,z),v(eave,5.95,z),v(0,9.55,z),snow);
    }
    box(2,7,-2,3,10,-1,trim);box(1.82,10,-2.18,3.18,10.42,-.82,snow);
  }
  for(let side=0;side<4;side++) {
    const alongZ = side%2, sign = side<2 ? 1 : -1;
    const length = alongZ ? bb.z1-bb.z0 : bb.x1-bb.x0;
    for(let i=0;i<length/74;i++){
      const d = (i+.23)*74, offset = (73+12*Math.sin(i*1.65))*sign;
      const x = alongZ ? (sign>0 ? bb.x1 : bb.x0)+offset : bb.x0+d;
      const z = alongZ ? bb.z0+d : (sign>0 ? bb.z1 : bb.z0)+offset;
      lodge(x,z,alongZ*Math.PI/2 + .25*Math.sin(i),1.65+.4*Math.cos(i),i+side);
      lodge(x+(alongZ ? 12*sign : 22),z+(alongZ ? 22 : 12*sign),alongZ*Math.PI/2-.23,1.25,i+side+2);
    }
  }
  group.add(new THREE.Mesh(finish(),alpineMaterial));
}
const forestBatches = [], viewFrustum = new THREE.Frustum(), viewMatrix = new THREE.Matrix4();
function cullForest() {
  camera.updateMatrixWorld();
  viewFrustum.setFromProjectionMatrix(viewMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  for (const batch of forestBatches) {
    let count = 0, changed = false;
    for (const tree of batch.instances) {
      const keepShadow = batch.near && sun.castShadow && tree.bounds.center.distanceToSquared(sun.target.position) < 65 * 65;
      if (!keepShadow && (!viewFrustum.intersectsSphere(tree.bounds) ||
        tree.bounds.center.distanceToSquared(camera.position) > (scene.fog.far + tree.bounds.radius) ** 2)) continue;
      if (batch.slots[count] !== tree) {
        for (const mesh of batch.meshes) mesh.setMatrixAt(count, tree.matrix);
        batch.slots[count] = tree;
        changed = true;
      }
      count++;
    }
    for (const mesh of batch.meshes) {
      mesh.count = count;
      mesh.visible = count > 0;
      if (changed) mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
function buildForest(g, hw, count) {
  SHORTCUTS = findShortcuts(hw);
  const bb = trackBounds(), padX = 70, padZ = 70;
  const list = [];
  for (let k = 0; k < count * 7 && list.length < count; k++) {
    const x = bb.x0 - padX + rnd() * (bb.x1 - bb.x0 + padX * 2), z = bb.z0 - padZ + rnd() * (bb.z1 - bb.z0 + padZ * 2);
    const d = distToTrack(x, z);
    if (d < hw + 7) continue;
    if (nearShortcut(x, z, 7)) continue;   // the shortcuts stay open
    if (d > 26 && rnd() < 0.6) continue;   // denser near the trail
    if (list.some(t => (t.x - x) ** 2 + (t.z - z) ** 2 < 16)) continue;
    list.push({ x, z, y: terrainH(x, z), s: 0.8 + rnd() * 0.9, r: rnd() * TAU, d, pick: rnd(), grow: rnd() });
  }
  if (treeKit) {   // the fir kit: close-range trees by the track, billboards further back
    const NEAR = 24;   // metres from the centreline inside which the full trees are used (billboards beyond)
    const types = treeKit.types;
    const bySize = { large: types.filter(t => t.size === 'large'), medium: types.filter(t => t.size === 'medium'), small: types.filter(t => t.size === 'small') };
    const height = { large: [11, 16], medium: [7, 11], small: [2.5, 4.5] };   // metres when planted
    for (const t of list) {
      const size = t.pick < 0.4 ? 'large' : t.pick < 0.8 ? 'medium' : 'small';
      const pool = bySize[size].length ? bySize[size] : types;
      t.type = pool[Math.floor(t.grow * 997) % pool.length];
      const [h0, h1] = height[t.type.size];
      t.scale = (h0 + (h1 - h0) * t.grow) / t.type.h;
      t.near = t.d < NEAR;
      t.cr = t.type.size === 'small' ? 0.6 : 0.5 + 0.06 * t.scale * (t.type.size === 'large' ? 4 : 3);   // trunk, not canopy
    }
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sv = new THREE.Vector3(), pv = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    plantSpruce(g, list.filter(t => t.spruce = t.d < 55 || t.pick < .5));
    for (const kt of types) {
      for (const near of [true, false]) {
        const mine = list.filter(t => !t.spruce && t.type === kt && t.near === near);
        if (!mine.length) continue;
        const meshes = near
          ? [kt.bark && new THREE.InstancedMesh(kt.bark, treeKit.barkMat, mine.length), new THREE.InstancedMesh(kt.leaf, treeKit.leafMat, mine.length)].filter(Boolean)
          : [new THREE.InstancedMesh(kt.far, kt.farMat, mine.length)];
        const box = new THREE.Box3();
        for (const m of meshes) {
          m.geometry.computeBoundingBox();
          box.union(m.geometry.boundingBox);
          m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
          m.castShadow = near; m.receiveShadow = true; g.add(m);
        }
        const sphere = box.getBoundingSphere(new THREE.Sphere());
        const instances = mine.map(t => {
          q.setFromAxisAngle(up, t.r); sv.setScalar(t.scale); pv.set(t.x, t.y - 0.1, t.z);
          const matrix = m4.compose(pv, q, sv).clone();
          return { matrix, bounds: sphere.clone().applyMatrix4(matrix) };
        });
        forestBatches.push({ meshes, instances, near, slots: [] });
      }
    }
    trees.push(...list);
    return buildRocks(g, hw, count, bb);
  }
  const mk = (geo, color) => new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.9, flatShading: true }), list.length);
  const trunkG = new THREE.CylinderGeometry(0.25, 0.35, 1.6, 6); trunkG.translate(0, 0.8, 0);
  const c1 = new THREE.ConeGeometry(1.9, 3.2, 7); c1.translate(0, 2.9, 0);
  const c2 = new THREE.ConeGeometry(1.35, 2.6, 7); c2.translate(0, 4.5, 0);
  const cap = new THREE.ConeGeometry(0.75, 1.3, 7); cap.translate(0, 5.5, 0);
  const meshes = [mk(trunkG, 0x5a3a22), mk(c1, 0x2f6b55), mk(c2, 0x3a7d63), mk(cap, 0xf4f8fc)];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sv = new THREE.Vector3(), pv = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  list.forEach((t, i) => {
    q.setFromAxisAngle(up, t.r); sv.set(t.s, t.s * (0.9 + (i % 5) * 0.06), t.s); pv.set(t.x, t.y - 0.2, t.z);
    m4.compose(pv, q, sv); meshes.forEach(m => m.setMatrixAt(i, m4));
  });
  meshes.forEach(m => { m.castShadow = true; m.receiveShadow = true; g.add(m); });
  trees.push(...list);
  buildRocks(g, hw, count, bb);
}
function buildRocks(g, hw, count, bb) {
  // rocks scattered in the powder near the trail
  const geo = new THREE.DodecahedronGeometry(1, 0);
  const mat = new THREE.MeshStandardMaterial({ color: 0x8d9aa8, roughness: 1, flatShading: true });
  for (let k = 0, n = 0; k < 600 && n < Math.round(count / 10); k++) {
    const x = bb.x0 - 40 + rnd() * (bb.x1 - bb.x0 + 80), z = bb.z0 - 40 + rnd() * (bb.z1 - bb.z0 + 80);
    const d = distToTrack(x, z);
    if (d < hw + 5 || d > 40 || nearShortcut(x, z, 6)) continue;
    const s = 0.6 + rnd() * 1.2, r = new THREE.Mesh(geo, mat);
    r.scale.set(s * 1.3, s * 0.7, s); r.position.set(x, terrainH(x, z) + s * 0.25, z); r.rotation.set(rnd(), rnd() * TAU, rnd());
    r.castShadow = true; g.add(r);
    trees.push({ x, z, s: s * 0.9, rock: true });
    n++;
  }
}

// Snow Trail: the original track, generated here (flat, wide groomed trail, marker poles)
function buildSnowTrail(g) {
  const ctrl = [];
  for (let i = 0; i < 18; i++) {
    const t = i / 18 * TAU, r = 120 + 34 * Math.sin(2 * t) + 18 * Math.cos(3 * t + 0.6);
    ctrl.push(new THREE.Vector3(Math.cos(t) * r * 1.2, 0, Math.sin(t) * r));
  }
  const pts = new THREE.CatmullRomCurve3(ctrl, true, 'centripetal').getSpacedPoints(800).slice(0, 800);
  setCenterline(pts, new Array(800).fill(0));
  terrainH = () => 0;
  const hw = 9;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400), new THREE.MeshStandardMaterial({ map: powderTex, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; g.add(ground);
  const pos = [], nor = [], uv = [], idx = [];
  let acc = 0;
  for (let i = 0; i <= S; i++) {
    const k = i % S, p = P[k], n = NRM[k];
    if (i > 0) acc += P[k].distanceTo(P[(i - 1) % S]);
    pos.push(p.x + n.x * (hw + 1.5), 0.04, p.z + n.z * (hw + 1.5), p.x - n.x * (hw + 1.5), 0.04, p.z - n.z * (hw + 1.5));
    nor.push(0, 1, 0, 0, 1, 0); uv.push(0, acc / 22, 1, acc / 22);
    if (i < S) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  const ribbon = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: trailTex, roughness: 0.85, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 }));
  ribbon.receiveShadow = true; ribbon.userData.surface = true; g.add(ribbon);
  const pg = new THREE.CylinderGeometry(0.12, 0.12, 2.2, 6); pg.translate(0, 1.1, 0);
  const count = Math.floor(S / 16);
  const mr = new THREE.InstancedMesh(pg, new THREE.MeshStandardMaterial({ color: 0xe5484d, roughness: 0.6 }), count);
  const mb = new THREE.InstancedMesh(pg, new THREE.MeshStandardMaterial({ color: 0x2b7bb9, roughness: 0.6 }), count);
  const m4 = new THREE.Matrix4();
  for (let j = 0; j < count; j++) {
    const i = j * 16, p = P[i], n = NRM[i], o = hw + 2;
    m4.makeTranslation(p.x + n.x * o, 0, p.z + n.z * o); mr.setMatrixAt(j, m4);
    m4.makeTranslation(p.x - n.x * o, 0, p.z - n.z * o); mb.setMatrixAt(j, m4);
  }
  mr.castShadow = mb.castShadow = true; g.add(mr, mb);
  buildGate(g, hw);
  buildForest(g, hw, 420);
}

// Circuit C: "Race Track - C .001 - 3.3km" by Kristo.V, CC BY-NC 4.0 (see credits). Centreline, road heights and
// snow terrain were extracted by blender/circuit_build.py into tracks/circuit.json + circuit-model.txt (GLB as base64).
let circuitAsset = null;
// loading screen: real progress from the server's X-Raw-Length header (bytes after decompression), tips meanwhile
const LOAD = { files: new Map(), best: 0, done: false };
const LOAD_TIPS = ['Hold DRIFT through a corner and let go for a boost: blue, gold, then pink sparks.', 'Tap GO on “1” for a rocket start.',
  'Drive through ice crystals for items. You can carry three.', 'Tuck in behind a kart for a slipstream boost.',
  'Press DRIFT in the air over a ramp for a trick boost.', 'Orange flags mark shortcuts across packed snow.',
  'Sign in with Google for a Sui wallet: your best laps go on the global leaderboard.', 'Race anyone’s ghost from the leaderboard. Replays live on Walrus.'];
function loadProgress() {
  let got = 0, total = 0;
  for (const f of LOAD.files.values()) { got += Math.min(f.got, f.total); total += f.total; }
  const p = total ? Math.min(0.99, got / total) : 0;
  LOAD.best = Math.max(LOAD.best, p);
  const fill = document.getElementById('loadFill'), pct = document.getElementById('loadPct');
  if (fill) fill.style.width = (LOAD.best * 100).toFixed(1) + '%';
  if (pct) pct.textContent = Math.round(LOAD.best * 100) + '%';
}
function loaderDone() {
  if (LOAD.done) return; LOAD.done = true;
  const el = document.getElementById('loader'); if (!el) return;
  document.getElementById('loadFill').style.width = '100%'; document.getElementById('loadPct').textContent = '100%';
  el.classList.add('gone'); setTimeout(() => el.remove(), 700);
}
{ let i = 0; const tip = () => { const t = document.getElementById('loadTip'); if (!t || LOAD.done) return; t.textContent = LOAD_TIPS[i++ % LOAD_TIPS.length]; setTimeout(tip, 3200); }; setTimeout(tip, 900); }
async function fetchText(url) {
  const r = await fetch(url); if (!r.ok) throw new Error(url + ' ' + r.status);
  const total = +(r.headers.get('X-Raw-Length') || 0) || 2e6;
  const f = { got: 0, total }; LOAD.files.set(url, f);
  if (!r.body || !r.body.getReader) { const t = await r.text(); f.got = total; loadProgress(); return t; }
  const reader = r.body.getReader(), parts = [];
  for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); f.got += value.length; loadProgress(); }
  f.got = total; loadProgress();
  let n = 0; for (const p of parts) n += p.length;
  const all = new Uint8Array(n); let o = 0; for (const p of parts) { all.set(p, o); o += p.length; }
  return new TextDecoder().decode(all);
}
function fetchGLB(url) {
  return fetchText(url).then(b64 => new Promise((res, rej) => {
    const bin = atob(b64.trim()), buf = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
    new THREE.GLTFLoader().parse(buf.buffer, '', res, rej);
  }));
}
function loadCircuit() {
  if (!circuitAsset) {
    circuitAsset = Promise.all([fetch('circuit.json').then(r => { if (!r.ok) throw new Error('circuit.json ' + r.status); return r.json(); }), fetchGLB('circuit-model.txt')]);
    circuitAsset.catch(() => { circuitAsset = null; });
  }
  return circuitAsset;
}
function buildCircuit(g, data, gltf) {
  setCenterline(data.points.map(p => new THREE.Vector3(p[0], 0, p[2])), data.points.map(p => p[1]));
  const tr = data.terrain, th = tr.h;
  terrainH = (x, z) => {
    const fx = clamp((x - tr.x0) / tr.step, 0, tr.nx - 1.001), fz = clamp((z - tr.z0) / tr.step, 0, tr.nz - 1.001);
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
    const a = th[i * tr.nz + j], b = th[(i + 1) * tr.nz + j], c = th[i * tr.nz + j + 1], d = th[(i + 1) * tr.nz + j + 1];
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
  };
  const col = hex => new THREE.Color(hex).convertSRGBToLinear();
  const DS = THREE.DoubleSide;   // the source road mesh is wound downwards, so draw both faces
  const MAT = {
    Asphalt: new THREE.MeshStandardMaterial({ color: col(0x3b414b), roughness: 0.9, side: DS }),
    KerbRed: new THREE.MeshStandardMaterial({ color: col(0xd8343a), roughness: 0.7, side: DS }),
    KerbWhite: new THREE.MeshStandardMaterial({ color: col(0xf2f4f7), roughness: 0.7, side: DS }),
    Shoulder: new THREE.MeshStandardMaterial({ color: col(0x23272e), roughness: 0.95, side: DS }),
    Snow: new THREE.MeshStandardMaterial({ color: col(0xd4e2ef), roughness: 1 }),
  };
  const root = gltf.scene;
  root.traverse(o => {
    if (!o.isMesh) return;
    const n = ((o.material && o.material.name) || '').replace(/\.\d+$/, '');
    o.material = MAT[n] || MAT.Snow;
    o.receiveShadow = true; o.userData.surface = true;
    o.castShadow = n !== 'Snow';
  });
  g.add(root);
  // a wide snowfield under everything, out to the mountains
  const bb = trackBounds();
  const field = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000), new THREE.MeshStandardMaterial({ map: powderTex, roughness: 1 }));
  field.rotation.x = -Math.PI / 2; field.position.set(bb.cx, Math.min(...th) - 0.5, bb.cz); field.receiveShadow = true; g.add(field);
  buildGate(g, data.halfWidth + 0.5);
  buildForest(g, data.halfWidth, 650);
}

// Bridge Circuit: "Lowpoly Racetrack" by FSkala, CC BY 4.0 (see credits). A figure-of-eight kit circuit with a bridge;
// blender/lowpoly_build.py traced its centreline and dropped the spare kit pieces (tracks/lowpoly.json + lowpoly-model.txt).
let lowpolyAsset = null;
function loadLowpoly() {
  if (!lowpolyAsset) {
    lowpolyAsset = Promise.all([fetch('lowpoly.json').then(r => { if (!r.ok) throw new Error('lowpoly.json ' + r.status); return r.json(); }), fetchGLB('lowpoly-model.txt')]);
    lowpolyAsset.catch(() => { lowpolyAsset = null; });
  }
  return lowpolyAsset;
}
// The kit road is only 9.2 m wide, so every piece is pushed sideways away from the centreline by BRIDGE_WIDEN: the road,
// kerbs, barriers and the bridge itself get wider, scenery further out just moves over, and the lap length is unchanged.
// Each piece follows its own stretch of road (picked by its centre and its top height), so the bridge and the road
// passing under it are widened separately and nothing tears.
const BRIDGE_WIDEN = 1.5, BRIDGE_STRETCH = 7.5;   // stretch up to 7.5 m out (road, kerbs, barrier), shift beyond that
// These three end pieces point into the racing line at the bend before the
// bridge. Continue the adjacent tyre row instead, preserving each prop's size.
const BRIDGE_ROW_END = { barrelY001_81: -75.2, '3pneu001_72': -74.4, barrelRed001_84: -73.4 };
function widenKit(root, k) {
  root.updateMatrixWorld(true);
  const v = new THREE.Vector3(), c = new THREE.Vector3(), inv = new THREE.Matrix4(), seen = new Set();
  const anchorOf = (x, y, z) => {
    let best = Infinity, bi = 0;
    for (let i = 0; i < S; i += 2) { const dx = x - P[i].x, dz = z - P[i].z, dy = (y - H[i]) * 2.5, d = dx * dx + dz * dz + dy * dy; if (d < best) { best = d; bi = i; } }
    return bi;
  };
  root.traverse(o => {
    if (!o.isMesh || seen.has(o)) return;
    seen.add(o);
    o.geometry = o.geometry.clone();
    const pos = o.geometry.attributes.position;
    o.geometry.computeBoundingBox();
    const top = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld).max.y;   // a piece belongs to the road at its top: the bridge to the upper road
    o.geometry.boundingBox.getCenter(c).applyMatrix4(o.matrixWorld);
    const a = anchorOf(c.x, top, c.z);
    const rowX = BRIDGE_ROW_END[o.parent.name];
    inv.copy(o.matrixWorld).invert();
    // This kit has TWO separate overhead meshes. Each contains the uprights
    // as well as the sign or lamps. Extend the posts, keeping their feet fixed
    // and translating the entire upper assembly without stretching its artwork.
    const gantry = /^(startLights|finish)/.test(o.parent.name);
    let lift = 0;
    if (gantry) {
      let bottom = Infinity;
      for (let n = 0; n < pos.count; n++) {
        v.fromBufferAttribute(pos, n).applyMatrix4(o.matrixWorld);
        if (v.y > H[0] + 1) bottom = Math.min(bottom, v.y);
      }
      lift = Math.max(0, H[0] + GATE_CLEARANCE - bottom);
    }
    for (let n = 0; n < pos.count; n++) {
      v.fromBufferAttribute(pos, n).applyMatrix4(o.matrixWorld);
      if (gantry && v.y > H[0] + 1) v.y += lift;
      if (rowX != null) {
        v.x += rowX - c.x; v.z += -49.15 - c.z;
        v.applyMatrix4(inv); pos.setXYZ(n, v.x, v.y, v.z);
        continue;
      }
      let best = Infinity, bi = a;
      for (let off = -90; off <= 90; off++) { const i = (a + off + S) % S, dx = v.x - P[i].x, dz = v.z - P[i].z, d = dx * dx + dz * dz; if (d < best) { best = d; bi = i; } }
      const lat = (v.x - P[bi].x) * NRM[bi].x + (v.z - P[bi].z) * NRM[bi].z;
      const push = Math.sign(lat) * Math.min(Math.abs(lat), BRIDGE_STRETCH) * (k - 1);
      v.x += NRM[bi].x * push; v.z += NRM[bi].z * push;
      v.applyMatrix4(inv); pos.setXYZ(n, v.x, v.y, v.z);
    }
    pos.needsUpdate = true; o.geometry.computeBoundingBox(); o.geometry.computeBoundingSphere();
  });
}
// Where something stands over the road (the bridge), cast rays to both sides to find the tunnel walls, then open the
// limits out over a few metres before and after it so karts on the outside are funnelled in rather than stopped dead.
function findTunnels(root) {
  root.updateMatrixWorld(true);
  // Only the solid deck has tunnel walls. A sign above the road is not a tunnel.
  const ms = []; root.traverse(m => { if (m.isMesh && /^bridge\d/.test(m.parent.name)) ms.push(m); });
  const rc = new THREE.Raycaster(), o = new THREE.Vector3(), d = new THREE.Vector3(), hit = [];
  for (let i = 0; i < S; i++) {
    if (WALLS[i]) continue;
    o.set(P[i].x, H[i] + 1, P[i].z);
    rc.set(o, d.set(0, 1, 0)); rc.far = 12;
    if (!rc.intersectObjects(ms, false).length) continue;
    for (const sg of [1, -1]) {
      rc.set(o, d.set(NRM[i].x * sg, 0, NRM[i].z * sg)); rc.far = 20;
      const h = rc.intersectObjects(ms, false);
      if (h.length) (sg > 0 ? TUNL : TUNR)[i] = h[0].distance;
    }
    if (TUNL[i] || TUNR[i]) hit.push(i);
  }
  const FUN = 8;   // funnel length (samples, about a metre each)
  for (const i of hit) for (let k = 1; k <= FUN; k++) for (const j of [(i - k + S) % S, (i + k) % S]) {
    if (hit.includes(j)) continue;
    const grow = k * 0.45;
    if (TUNL[i]) TUNL[j] = TUNL[j] ? Math.min(TUNL[j], TUNL[i] + grow) : TUNL[i] + grow;
    if (TUNR[i]) TUNR[j] = TUNR[j] ? Math.min(TUNR[j], TUNR[i] + grow) : TUNR[i] + grow;
  }
}
function buildLowpoly(g, data, gltf) {
  setCenterline(data.points.map(p => new THREE.Vector3(p[0], 0, p[2])), data.points.map(p => p[1]), data.walls);
  if (!gltf.scene.userData.widened) { widenKit(gltf.scene, BRIDGE_WIDEN); gltf.scene.userData.widened = true; }
  terrainH = () => 0;   // the kit sits on flat ground; only the bridge and its ramps rise
  gltf.scene.traverse(o => {
    if (!o.isMesh) return;
    const m = o.material;
    // Retain the authored palette texels close up, filter the mip chain in the distance.
    if (m && m.map) {
      m.map.magFilter = THREE.NearestFilter;
      m.map.minFilter = THREE.LinearMipmapLinearFilter;
      m.map.generateMipmaps = true; m.map.anisotropy = MAX_ANISO; m.map.needsUpdate = true;
    }
    o.castShadow = true; o.receiveShadow = true;
    // Tyre stacks, rail caps and lights must never become wheel contact surfaces.
    o.userData.surface = /^(straight|\d+Turn|bridge\d|start\d|FinishStart)/.test(o.parent.name);
  });
  g.add(gltf.scene);
  findTunnels(gltf.scene);
  const bb = trackBounds();
  const field = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000), new THREE.MeshStandardMaterial({ map: powderTex, roughness: 1 }));
  field.rotation.x = -Math.PI / 2; field.position.set(bb.cx, 0.0, bb.cz); field.receiveShadow = true; g.add(field);
  buildForest(g, data.halfWidth * BRIDGE_WIDEN + 1, 520);   // the kit has its own start gantry, so no Lofi gate here
}

// Trees: "Realistic fir trees pack (LODS, gameready)" by LOLIPOP, CC BY 4.0 (see credits), slimmed by blender/fir_build.py.
// Nine firs (three large, three medium, three small). Each has a close-range version (bark + branch cards) and a
// 20-triangle billboard; trees near the track use the close-range one, the forest further back uses billboards.
let treeKit = null;
// Snow on the branches, added in the shader. Close-range branch cards: whatever faces up (in the tree's own space,
// which the forest only turns about the vertical) is dusted white, plus a light frost everywhere. Billboards are flat
// pictures, so there the snow sits on the top edge of each branch: an opaque texel with sky just above it.
const SNOW_RGB = 'vec3(0.92, 0.95, 0.99)';
function snowify(mat, billboard) {
  mat.onBeforeCompile = sh => {
    sh.vertexShader = 'varying float vSnowNy;\n' + sh.vertexShader.replace('#include <beginnormal_vertex>',
      '#include <beginnormal_vertex>\n  vSnowNy = normalize(objectNormal).y;');
    sh.fragmentShader = 'varying float vSnowNy;\n' + sh.fragmentShader.replace('#include <map_fragment>', billboard ? `#include <map_fragment>
  {
    float above = texture2D(map, vUv - vec2(0.0, 0.018)).a, above2 = texture2D(map, vUv - vec2(0.0, 0.036)).a;
    float edge = clamp((1.0 - above) * 0.9 + (1.0 - above2) * 0.5, 0.0, 1.0);
    float n = fract(sin(dot(floor(vUv * 220.0), vec2(12.9898, 78.233))) * 43758.5453);
    diffuseColor.rgb = mix(diffuseColor.rgb, ${SNOW_RGB}, clamp(edge * (0.75 + 0.25 * n) + 0.16, 0.0, 0.95));
  }` : `#include <map_fragment>
  {
    float ny = gl_FrontFacing ? vSnowNy : -vSnowNy;
    float n = fract(sin(dot(floor(vUv * 160.0), vec2(12.9898, 78.233))) * 43758.5453);
    float snow = smoothstep(0.0, 0.5, ny + (n - 0.5) * 0.35);
    diffuseColor.rgb = mix(diffuseColor.rgb, ${SNOW_RGB}, clamp(snow * 0.85 + 0.12, 0.0, 0.92));
  }`);
  };
  mat.customProgramCacheKey = () => billboard ? 'snow-far' : 'snow-leaf';
  return mat;
}
const treeKitReady = fetchGLB('firs-model.txt').then(gltf => {
  const root = gltf.scene; root.updateMatrixWorld(true);
  const parts = {};   // k -> { bark, leaf, far, farMat }
  let barkSrc = null, leafSrc = null;
  root.traverse(o => {
    if (!o.isMesh) return;
    let a = o, m = null;
    while (a && !(m = /^Fir_(\d+)_(bark|leaf|far)/.exec(a.name))) a = a.parent;
    if (!m) return;
    const k = +m[1], part = m[2], p = parts[k] || (parts[k] = {});
    p[part] = o.geometry.clone().applyMatrix4(o.matrixWorld);
    if (part === 'bark') barkSrc = o.material;
    if (part === 'leaf') leafSrc = o.material;
    if (part === 'far') p.farMat = new THREE.MeshStandardMaterial({ map: o.material.map, roughness: 0.9, alphaTest: 0.5, side: THREE.DoubleSide });
  });
  const types = [];
  for (const k of Object.keys(parts).map(Number).sort((a, b) => a - b)) {
    const p = parts[k];
    if (!p.leaf || !p.far) continue;
    p.leaf.computeBoundingBox();
    const h = p.leaf.boundingBox.max.y;
    // the pack lays each tree's detail levels out side by side, so its billboard sits 10-30 m off to one side:
    // stand the billboard on its own centre so it lands exactly where the tree is planted
    p.far.computeBoundingBox();
    const fb = p.far.boundingBox;
    p.far.translate(-(fb.min.x + fb.max.x) / 2, -fb.min.y, -(fb.min.z + fb.max.z) / 2);
    // size class: 1-3 large firs, 4-6 medium, 7-9 small saplings
    types.push({ k, bark: p.bark || null, leaf: p.leaf, far: p.far, farMat: p.farMat, h, size: k <= 3 ? 'large' : k <= 6 ? 'medium' : 'small' });
  }
  if (!types.length) throw new Error('no trees found in the kit');
  treeKit = {
    types,
    barkMat: new THREE.MeshStandardMaterial({ map: barkSrc && barkSrc.map, roughness: 0.95 }),
    leafMat: snowify(new THREE.MeshStandardMaterial({ map: leafSrc.map, roughness: 0.85, alphaTest: 0.45, side: THREE.DoubleSide }), false),
  };
  for (const t of types) snowify(t.farMat, true);
}).catch(err => { console.warn('Tree kit failed to load, using simple cone trees.', err); });

// wall: how far from the centreline the snowbank barrier runs where a track has no barrier of its own
const TRACKS = {
  snow: { name: 'Snow Trail', laps: 3, hw: 9, minLap: 15, medals: [25.5, 27.5, 30] },
  bridge: { name: 'Bridge Circuit', laps: 3, hw: 6.9, minLap: 18, medals: [37, 41, 46] },
  circuit: { name: 'Circuit C', laps: 2, hw: 4.5, minLap: 60, medals: [97, 104, 112] },
};

