// ---------- kart line-up: each kart's stats (1-5, every kart totals 18) tune the physics a little ----------
const KARTS = {
  green: { name: 'Golf Kart', color: '#3f9a4f', tag: 'A comfy all-rounder with chunky tyres that shrug off deep powder.', stats: { speed: 2, accel: 4, handling: 4, drift: 3, offroad: 5 } },
  pink: { name: 'Pink Racer', color: '#de54ff', tag: 'Long, hot drifts that charge boosts fast. Built for show-offs.', stats: { speed: 4, accel: 3, handling: 3, drift: 5, offroad: 3 } },
  red: { name: 'Red Wing', color: '#e2554e', tag: 'The fastest kart on the hill, and that rear wing grips hard. Hates leaving the road.', stats: { speed: 5, accel: 3, handling: 5, drift: 3, offroad: 2 } },
  blue: { name: 'Blue Cruiser', color: '#3e63d8', tag: 'Big balloon tyres and twin exhausts: quick off the line and happy in the snow.', stats: { speed: 3, accel: 4, handling: 3, drift: 4, offroad: 4 } },
  frame: { name: 'Pro Frame', color: '#43c463', tag: 'A featherweight race frame. Explosive launches, sharp turn-in, low ground clearance.', stats: { speed: 4, accel: 5, handling: 4, drift: 3, offroad: 2 } },
  candy: { name: 'Peppermint', color: '#ef4a5a', tag: 'A sugar-light candy racer with peppermint-swirl wheels. Drifts like a dream, hates deep powder.', stats: { speed: 3, accel: 4, handling: 4, drift: 5, offroad: 2 } },
  donut: { name: 'Sprinkles', color: '#c0648a', tag: 'Cookie wheels and a sprinkle-crusted donut body: chunky, steady and happy in deep powder.', stats: { speed: 3, accel: 3, handling: 3, drift: 4, offroad: 5 } },
  berry: { name: 'Strawberry', color: '#e8506b', tag: 'A long, slim strawberry dart. Blistering top speed, but it skates on powder.', stats: { speed: 5, accel: 4, handling: 3, drift: 4, offroad: 2 } },
  choc: { name: 'Fudge Bruiser', color: '#8a5a3a', tag: 'A wide fudge-cake bruiser on cupcake tyres. Slow to get going, unstoppable in the snow.', stats: { speed: 4, accel: 2, handling: 3, drift: 4, offroad: 5 } },
  mint: { name: 'Mint Cake', color: '#7fcf9c', tag: 'A birthday-cake buggy with mint-chip wheels. Tiny, nimble and quick off the line.', stats: { speed: 2, accel: 5, handling: 5, drift: 3, offroad: 3 } },
  vespa: { name: 'Scooter', color: '#9cc3e6', tag: 'A zippy scooter kart that floats over powder. A little twitchy in the turns.', stats: { speed: 3, accel: 5, handling: 2, drift: 4, offroad: 4 } },
};
const STAT_NAMES = { speed: 'Top speed', accel: 'Acceleration', handling: 'Handling', drift: 'Drift', offroad: 'Off-road' };
function kartMods(id) {
  const st = (KARTS[id] || KARTS.green).stats, d = k => st[k] - 3;
  return { top: 1 + d('speed') * 0.035, acc: 1 + d('accel') * 0.09, turn: 1 + d('handling') * 0.05, grip: 1 + d('handling') * 0.08,
    charge: 1 + d('drift') * 0.12, powTop: 1 + d('offroad') * 0.12, powDrag: 1 - d('offroad') * 0.15 };
}

// ---------- karts: Lofi plus three AI rivals ----------
// original rival yetis, each with a kart of their own; if Lofi takes it, they borrow a free one (or a hue-shifted green kart).
// style: aggressive = drifts hard and throws at anything ahead; trickster = lives for items; defensive = guards the lead.
const RIVALS = [
  { name: 'Blizz', style: 'aggressive', color: '#4f8df0', hue: -1.3, kart: 'blue', fur: 0xe3ecf8, skin: 0x4b5fd1, skinDark: 0x34449e, skill: 0.985, lane: -2.5 },
  { name: 'Mochi', style: 'trickster', color: '#f07ab8', hue: 2.7, kart: 'pink', fur: 0xf9dfea, skin: 0xb05ac8, skinDark: 0x84409a, skill: 0.965, lane: 2.5 },
  { name: 'Tundra', style: 'defensive', color: '#f5a524', hue: 2.1, kart: 'red', fur: 0xf3ead2, skin: 0x3e9e8f, skinDark: 0x2c7469, skill: 0.955, lane: 0 },
];
function newKart(name, color, extra) {
  return Object.assign({ name, color, x: 0, y: 0, z: 0, h: 0, pitch: 0, spin: 0, spinAng: 0, item: null, itemT: 0, vx: 0, vz: 0, idx: 0, lat: 0, drifting: false, driftDir: 0, charge: 0,
    boost: 0, hop: 0, powder: false, vf: 0, vl: 0, steer: 0, steerVis: 0, lap: 1, progress: 0, lastIdx: 0, finish: null,
    speedMul: 1, bag: [], km: kartMods('green'), kartId: 'green', stuck: 0, ai: null, rig: null, vis: null, shield: 0, stall: 0, out: false, markD: 0 }, extra || {});
}
const car = newKart(DRIVERS[settings.driver].name, '#e5484d');
car.vis = { group: player, body, prim: [sled, yeti] };
const ais = RIVALS.map(r => newKart(r.name, r.color, { ai: { skill: r.skill, lane: r.lane, phase: rnd() * TAU, rival: r } }));
const karts = [car, ...ais];

function nameTag(text, color) {
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 128;
  const tex = new THREE.CanvasTexture(cv); tex.encoding = THREE.sRGBEncoding; tex.anisotropy = MAX_ANISO;
  const draw = () => {
    const g = cv.getContext('2d'); g.setTransform(2, 0, 0, 2, 0, 0); g.clearRect(0, 0, 256, 64);
    g.font = '800 32px Rubik, system-ui, sans-serif';
    const w = Math.min(240, g.measureText(text).width + 64), x0 = (256 - w) / 2;
    g.fillStyle = 'rgba(12,30,48,.82)'; g.beginPath(); g.moveTo(x0 + 18, 8); g.arcTo(x0 + w, 8, x0 + w, 56, 24); g.arcTo(x0 + w, 56, x0, 56, 24);
    g.arcTo(x0, 56, x0, 8, 24); g.arcTo(x0, 8, x0 + w, 8, 24); g.fill();
    g.fillStyle = color; g.beginPath(); g.arc(x0 + 26, 32, 9, 0, TAU); g.fill();
    g.fillStyle = '#f2f7fb'; g.textBaseline = 'middle'; g.fillText(text, x0 + 44, 34);
    tex.needsUpdate = true;
  };
  draw();
  if (document.fonts) document.fonts.load('800 32px Rubik').then(draw).catch(() => {});
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  s.scale.set(2.6, 0.65, 1); s.position.y = 3.7;
  return s;
}
for (const c of ais) {
  const group = new THREE.Group(); group.rotation.order = 'YXZ'; scene.add(group);
  const b = new THREE.Group(); group.add(b);
  const prim = [sled.clone(true), yeti.clone(true)];   // placeholder until the kart model loads
  prim.forEach(p => b.add(p));
  const tag = nameTag(c.name, c.color); group.add(tag);
  c.vis = { group, body: b, prim, tag };
}
// A small contact shadow keeps tyres grounded even without a full shadow pass.
const contactTex = canvasTex(128, 128, g => {
  const fade = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  fade.addColorStop(0, 'rgba(16,34,64,.66)');
  fade.addColorStop(.58, 'rgba(16,34,64,.37)');
  fade.addColorStop(1, 'rgba(16,34,64,0)');
  g.fillStyle = fade; g.fillRect(0, 0, 128, 128);
}, 1, 1);
const contactGeo = new THREE.PlaneGeometry(3.35, 4.6).rotateX(-Math.PI / 2);
const contactMat = new THREE.MeshBasicMaterial({ map: contactTex, transparent: true, depthWrite: false });
function addContact(group) {
  const m = new THREE.Mesh(contactGeo, contactMat);
  m.position.y = 0.035; group.add(m); return m;
}
for (const c of karts) c.vis.contact = addContact(c.vis.group);
// snow shield: a frosty bubble around the kart while it lasts
const bubbleGeo = new THREE.SphereGeometry(2.3, 20, 14);
for (const c of karts) {
  const m = new THREE.Mesh(bubbleGeo, new THREE.MeshBasicMaterial({ color: 0xbfe8ff, transparent: true, opacity: 0.22, depthWrite: false }));
  m.position.y = 1.3; m.visible = false; c.vis.group.add(m); c.vis.bubble = m;
}

// tyre tracks pressed into the snow while drifting or ploughing powder (a ring buffer of small flat quads)
const MARKS = 900;
const markGeo = new THREE.PlaneGeometry(0.3, 0.9); markGeo.rotateX(-Math.PI / 2);
const marks = new THREE.InstancedMesh(markGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(0x5f7489).convertSRGBToLinear(), transparent: true, opacity: 0.32,
  depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }), MARKS);
marks.count = 0; marks.frustumCulled = false; scene.add(marks);
let markNext = 0;
const m4m = new THREE.Matrix4(), qm = new THREE.Quaternion(), vm = new THREE.Vector3(), sm = new THREE.Vector3(1, 1, 1), upY = new THREE.Vector3(0, 1, 0);
function layMarks(c) {
  const spd = Math.hypot(c.vx, c.vz);
  if (!(c.drifting || (c.powder && spd > 6) || c.spin > 0) || spd < 4) { c.markD = 0; return; }
  c.markD += spd / 60;
  if (c.markD < 0.75) return;
  c.markD = 0;
  const fx = Math.sin(c.h), fz = Math.cos(c.h), rx = -Math.cos(c.h), rz = Math.sin(c.h);
  qm.setFromAxisAngle(upY, Math.atan2(c.vx, c.vz));
  for (const s of [1, -1]) {
    vm.set(c.x - fx * 1.1 + rx * s * 0.8, c.y + (c.sink || 0) + 0.04, c.z - fz * 1.1 + rz * s * 0.8);
    m4m.compose(vm, qm, sm); marks.setMatrixAt(markNext, m4m);
    markNext = (markNext + 1) % MARKS; marks.count = Math.min(MARKS, marks.count + 1);
  }
  marks.instanceMatrix.needsUpdate = true;
}
function clearMarks() { marks.count = 0; markNext = 0; }

// time-trial ghost: a see-through copy of your kart replaying your best lap on this track
const ghost = { group: new THREE.Group(), data: null, rec: [], recT: 0, cut: false };
ghost.group.visible = false; ghost.group.rotation.order = 'YXZ'; scene.add(ghost.group);
const ghostMat = new THREE.MeshBasicMaterial({ color: 0x9fd8ff, transparent: true, opacity: 0.32, depthWrite: false });
const ghostKey = () => 'lofi-rally-ghost-' + (state.daily ? state.daily.key : currentTrack);
function ownGhost() {   // your best lap here, as saved on this device
  try { const g = JSON.parse(localStorage.getItem(ghostKey()) || 'null'); if (g && g.s && g.s.length > 10) return g; } catch (e) {}
  return null;
}
function loadGhost() { ghost.data = ownGhost(); }
function setGhostModel(root) {
  while (ghost.group.children.length) ghost.group.remove(ghost.group.children[0]);
  const m = root.clone(true);
  m.traverse(o => { if (o.isMesh) { if (o.material === outlineMatRef) o.visible = false; else o.material = ghostMat; o.castShadow = false; } });
  ghost.group.add(m);
}
let outlineMatRef = null;
let shake = 0, slowmo = 0, wrongT = 0;

const state = { mode: 'menu', count: 0, lapStart: 0, now: 0, best: null, lastLaps: [], laps: [], msgT: 0, order: [], resultsAt: null, revAt: null };
const bestKey = () => state.daily ? 'lofi-rally-best-' + state.daily.key : currentTrack === 'snow' ? 'lofi-rally-best' : 'lofi-rally-best-' + currentTrack;
function loadBest() {   // laps faster than the track's minimum are not real laps
  state.best = null;
  try { const b = parseFloat(localStorage.getItem(bestKey())); if (b >= TRACKS[currentTrack].minLap) state.best = b; } catch (e) {}
}

function nearestIdx(c, span) {   // span: how far along the track to search from the last known sample
  let best = Infinity, bi = c.idx;
  span = span === true ? Math.floor(S / 2) : span || 40;
  for (let o = -span; o <= span; o++) {
    const i = (c.idx + o + S) % S;
    const dx = c.x - P[i].x, dz = c.z - P[i].z, d = dx * dx + dz * dz;
    if (d < best) { best = d; bi = i; }
  }
  return bi;
}
function placeAt(c, i, back, lane, span) {
  const p = P[i], t = T[i], n = NRM[i];
  c.x = p.x - t.x * back + n.x * lane; c.z = p.z - t.z * back + n.z * lane; c.h = Math.atan2(t.x, t.z);
  c.vx = c.vz = c.vf = c.vl = 0; c.drifting = false; c.charge = 0; c.boost = 0; c.stuck = 0;
  c.idx = i; c.idx = nearestIdx(c, span || 60); c.lastIdx = c.idx;
  c.y = H[c.idx]; c.pitch = 0; c.roll = 0; c.air = false; c.vy = 0; c.vyG = 0; c.trick = false; c.slip = 0; c.draft = 0; c.blind = 0;
  if (c.ai) c.ai.short = null;
}
function resetToTrail(c) {
  // search only nearby track (parallel stretches of the circuit run close together)
  placeAt(c, nearestIdx(c, 200), 0, 0);
  if (c === car) { flash('RESET', 0.6); ghost.cut = true; }   // the jump back makes this lap's replay unusable
}
// starting grid: in the menu Lofi poses up front; for the race it's a staggered grid with Lofi starting last,
// so the rivals are in view ahead and nobody sits right behind the camera
const GRID_MENU = [[car, 6, 1], [ais[0], 6, -1], [ais[1], 14, 1], [ais[2], 14, -1]];
const GRID_RACE = [[ais[0], 4, -1], [ais[1], 9, 1], [ais[2], 14, -1], [car, 19, 1]];
function gridUp(race) {
  const lane = Math.max(2.2, HW * 0.34);
  let len = 0; for (let i = 0; i < S; i++) len += P[i].distanceTo(P[(i + 1) % S]);
  const per = len / S;
  for (const [c, back, side] of race ? GRID_RACE : GRID_MENU) {
    const i = (S - Math.round(back / per)) % S;
    c.idx = i;
    placeAt(c, i, 0, side * lane);
    c.lap = 1; c.finish = null;
    c.progress = c.idx > S / 2 ? c.idx - S : c.idx;   // negative behind the line, so lap 1 ends at the line
  }
}
const total = c => (c.lap - 1) * S + c.progress;
function standings() {
  return karts.filter(c => !c.out).sort((a, b) => {
    if ((a.finish != null) !== (b.finish != null)) return a.finish != null ? -1 : 1;
    return a.finish != null ? a.finish - b.finish : total(b) - total(a);
  });
}
const ord = n => n + (n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th');

// ---------- AI driver ----------
function aiInput(c, dt) {
  const a = c.ai;
  a.phase += dt * 0.25;
  const look = Math.round(10 + Math.max(0, c.vf) * 0.45);
  const j = (c.idx + look) % S;
  const k = HW / 9;   // narrower tracks squeeze the racing lanes
  let want = (a.lane + Math.sin(a.phase) * 2.5) * k;
  const style = a.rival ? a.rival.style : '';
  for (const o of karts) {   // personality: Blizz leans on whoever is just ahead, Tundra covers whoever is just behind
    if (o === c || o.out || Math.abs(o.y - c.y) > 2) continue;
    const gap = total(o) - total(c);
    if (style === 'aggressive' && gap > 2 && gap < 18) want = o.lat;
    if (style === 'defensive' && gap < -2 && gap > -14) want = o.lat * 0.8;
  }
  if (style === 'trickster' && c.bag.length < 2 && settings.mode !== 'trial') {   // Mochi hunts crystals until its bag is full
    let best = 70;
    for (const cr of crystals) {
      if (cr.cool > 0) continue;
      const ahead = (cr.idx - c.idx + S) % S;
      if (ahead > 4 && ahead < best) { best = ahead; want = cr.lat; }
    }
  }
  const lane = clamp(want, -Math.min(HW - 2, wallAt(WR, j) - 2.2), Math.min(HW - 2, wallAt(WL, j) - 2.2));
  let tx = P[j].x + NRM[j].x * lane, tz = P[j].z + NRM[j].z * lane;
  // shortcuts: Blizz takes every one; the others only now and then
  if (!a.short && settings.mode !== 'trial') for (const sc of SHORTCUTS) {
    const before = (sc.i - c.idx + S) % S;
    if (before > 4 && before < 14 && a.shortFor !== sc.i + ':' + c.lap) {
      a.shortFor = sc.i + ':' + c.lap;
      if (style === 'aggressive' || Math.random() < (c.km.powTop > 1 ? 0.5 : 0.25)) a.short = sc;
    }
  }
  if (a.short) {
    const sc = a.short, toEnd = Math.hypot(sc.b.x - c.x, sc.b.z - c.z), toStart = Math.hypot(sc.a.x - c.x, sc.a.z - c.z);
    if (toEnd < 8 || toStart > sc.len + 30) a.short = null;
    else if (segDist(c.x, c.z, sc) > 4 && toStart < 14) { tx = sc.a.x + (sc.b.x - sc.a.x) * 0.15; tz = sc.a.z + (sc.b.z - sc.a.z) * 0.15; }
    else { const k2 = (sc.j + 12) % S; tx = toEnd < 18 ? P[k2].x : sc.b.x; tz = toEnd < 18 ? P[k2].z : sc.b.z; }
  }
  let e = Math.atan2(tx - c.x, tz - c.z) - c.h;
  while (e > Math.PI) e -= TAU; while (e < -Math.PI) e += TAU;
  // how sharply the trail bends over the next ~45 m sets the corner speed
  const t0 = T[c.idx], t1 = T[(c.idx + 45) % S];
  const bend = Math.acos(clamp(t0.x * t1.x + t0.z * t1.z, -1, 1));
  const narrow = HW < 6;   // tight kit corners on a 9 m road need more braking and shorter drifts
  const t2 = T[(c.idx + 8) % S], t3 = T[(c.idx + 28) % S];
  const tight = Math.acos(clamp(t2.x * t3.x + t2.z * t3.z, -1, 1));   // bend just ahead
  const target = 36 * c.km.top * c.speedMul * (1 - clamp((bend - 0.55) * 0.5, 0, narrow ? 0.55 : 0.45) - (narrow ? clamp((tight - 0.5) * 0.35, 0, 0.2) : 0));
  const inp = { throttle: a.short || c.vf < target ? 1 : 0, brake: !a.short && c.vf > target + 4 ? 1 : 0, steer: clamp(-e * 3, -1, 1), drift: false };
  const aggro = style === 'aggressive';   // Blizz drifts into more corners and holds them longer
  if (!a.short && !c.drifting && bend > (aggro ? 0.35 : 0.45) && c.vf > 20 && Math.abs(e) > (aggro ? 0.08 : 0.12)) { inp.drift = true; inp.steer = -Math.sign(e) || 1; }
  if (c.drifting) inp.drift = c.charge < ((aggro || a.skill > 0.97) && !narrow ? 1.95 : 1.0) && bend > 0.2 && Math.abs(c.lat) < HW - 1.5;
  if (c.stall > 0) inp.throttle = 0;
  return inp;
}
function aiTick(c, dt) {
  // mild catch-up: rivals ease off when far ahead of Lofi and push when far behind
  const gap = total(car) - total(c);
  c.speedMul = c.ai.skill * DIFF[settings.diff].skill * clamp(1 + gap * 0.0004, 0.93, 1.07);
  if (c.ai.grudgeT > 0) {   // chasing whoever hit them: a little extra push while they're close ahead
    c.ai.grudgeT -= dt;
    const g = c.ai.grudge, ahead = g ? total(g) - total(c) : 0;
    if (ahead > 0 && ahead < 60) c.speedMul *= 1.025;
  }
  if (c.blind > 0) c.speedMul *= 0.85;   // whiteout: they back off and wander
  aiUseItem(c, dt);
  if (Math.abs(c.vf) < 3) { c.stuck += dt; if (c.stuck > 2.5) resetToTrail(c); } else c.stuck = 0;
}
function kartCollisions() {
  const R = 2.5;
  for (let a = 0; a < karts.length; a++) for (let b = a + 1; b < karts.length; b++) {
    const A = karts[a], B = karts[b];
    if (A.out || B.out) continue;
    const dx = B.x - A.x, dz = B.z - A.z, d2 = dx * dx + dz * dz;
    if (d2 >= R * R || d2 === 0 || Math.abs(A.y - B.y) > 2) continue;   // a kart on the bridge can't hit one below it
    const d = Math.sqrt(d2), nx = dx / d, nz = dz / d, push = (R - d) / 2;
    const ax = A.x, az = A.z, bx = B.x, bz = B.z;
    A.x -= nx * push; A.z -= nz * push; B.x += nx * push; B.z += nz * push;
    const rel = (B.vx - A.vx) * nx + (B.vz - A.vz) * nz;
    if (rel < 0) {
      const j = -(1.3 * rel) / 2;
      A.vx -= nx * j; A.vz -= nz * j; B.vx += nx * j; B.vz += nz * j;
      if ((A === car || B === car) && -rel > 6) { flash('BUMP', 0.35, true); play('bump'); shake = Math.max(shake, 0.25); }
      else if (-rel > 6) play('bump', A.x, A.z);
    }
    // A final pack collision must not leave either kart inside a rail.
    resolveBarriers(A, ax, az);
    resolveBarriers(B, bx, bz);
  }
}
function finishKart(c) {
  c.finish = state.now;
  state.order.push(c);
  if (c === car && settings.mode !== 'trial' && state.order.length === 1) { progress.wins++; saveProgress(); }
  if (c === car && net.racing) netSend({ t: 'ev', k: 'fin', who: netKey(car), time: c.finish });
  if (c.ai && state.order.length === 1 && car.finish == null) taunt(c, 'pass');
  if (c === car) {
    car.ai = { skill: 0.96, lane: 0, phase: 0 };   // autopilot cruises after the flag
    const trial = settings.mode === 'trial';
    flash(trial ? fmt(c.finish) + '<small>TIME TRIAL DONE</small>' : ord(state.order.length) + '<small>FINISHED</small>', 2.5);
    state.resultsAt = state.now + 1.6;
    slowmo = reduceMotion ? 0 : 1.1;   // a beat of slow motion as you cross the line
    play('finish');
    const best = state.best && (state.prevBest == null || state.best < state.prevBest - 0.0005);
    changeMusic((trial ? best || state.newMedal : state.order.length === 1) ? 'win' : 'rest', 1.7);   // once the jingle is over
    saveLaps();
  }
  if (!$('results').hidden) renderResults();
}

// ---------- rival chatter: short lines when they pass you, hit you, or get hit ----------
const LINES = {
  Blizz: { pass: ['Too slow, snowflake!', 'See you at the finish!', 'Eat my powder!'], passed: ['Lucky line…', 'Not for long!'],
    hit: ['Bullseye!', 'Got you!'], gotHit: ['Oh, it is ON.', 'You will regret that!'] },
  Mochi: { pass: ['Bye-bye~', 'Catch me if you can!', 'Wheee!'], passed: ['Hey, no fair!', 'I was sightseeing!'],
    hit: ['Snowball delivery!', 'Hehe, sorry not sorry!'], gotHit: ['Rude!', 'Mochi remembers…'] },
  Tundra: { pass: ['Steady wins it.', 'Mind the gap.'], passed: ['Hmph.', 'I let you have that one.'],
    hit: ['Stay back.', 'Keep your distance.'], gotHit: ['Noted.', 'That changes things.'] },
};
const chat = { t: 0, next: 0, el: null };
function taunt(c, kind) {
  if (!c || !c.ai || settings.mode === 'trial' || state.mode !== 'race') return;
  if (c.net || c.mpHuman) return;   // other players' karts don't use the rivals' lines
  const r = c.ai.rival; if (!r) return;
  const now = state.now;
  if (now < chat.next || now < (c.ai.chatNext || 0)) return;
  const lines = (LINES[r.name] || {})[kind]; if (!lines) return;
  chat.el = chat.el || $('chat');
  chat.el.innerHTML = `<i style="background:${r.color}"></i><b>${r.name}:</b> ${lines[Math.floor(Math.random() * lines.length)]}`;
  chat.el.classList.add('on'); chat.t = 2.6; chat.next = now + 3.5; c.ai.chatNext = now + 9;
  play('taunt');
}
function updateChat(dt) {
  if (chat.t > 0) { chat.t -= dt; if (chat.t <= 0 && chat.el) chat.el.classList.remove('on'); }
  if (state.mode !== 'race' || settings.mode === 'trial' || car.finish != null) return;
  for (const c of ais) {   // overtakes between you and each rival
    if (c.out || c.finish != null || c.net) continue;
    const ahead = total(c) > total(car);
    if (c.ai.wasAhead != null && ahead !== c.ai.wasAhead && Math.abs(total(c) - total(car)) < 25) taunt(c, ahead ? 'pass' : 'passed');
    c.ai.wasAhead = ahead;
  }
}

