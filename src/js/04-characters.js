// ---------- Lofi + sled (placeholder model built from primitives) ----------
function std(color, extra) { return new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.9, flatShading: true }, extra || {})); }
function part(geo, mat, x, y, z, parent) { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m; }

const player = new THREE.Group();
player.rotation.order = 'YXZ';
scene.add(player);
const body = new THREE.Group(); player.add(body); // tilts for lean / hop

// fallback ride: a primitive sled with the primitive yeti, shown only if the kart model can't load
const sled = new THREE.Group(); body.add(sled);
(function makeSled() {
  const wood = std(0xb7773c), runner = std(0xe5484d, { roughness: 0.5 });
  part(new THREE.BoxGeometry(1.6, 0.18, 3.2), wood, 0, 0.36, 0, sled);
  const curl = part(new THREE.BoxGeometry(1.6, 0.16, 0.6), wood, 0, 0.52, 1.75, sled); curl.rotation.x = -0.75;
  for (const s of [1, -1]) {
    part(new THREE.BoxGeometry(0.12, 0.12, 3.5), runner, s * 0.62, 0.1, 0.1, sled);
    part(new THREE.BoxGeometry(0.1, 0.22, 0.1), runner, s * 0.62, 0.22, 0.9, sled);
    part(new THREE.BoxGeometry(0.1, 0.22, 0.1), runner, s * 0.62, 0.22, -0.9, sled);
    const tip = part(new THREE.BoxGeometry(0.12, 0.12, 0.7), runner, s * 0.62, 0.35, 1.95, sled); tip.rotation.x = -0.9;
  }
})();

const yeti = new THREE.Group(); yeti.position.set(0, 0.45, -0.35); body.add(yeti);
(function makeYeti() {
  const fur = std(0xf4f8fc, { roughness: 1 }), face = std(0x8fc9ec, { roughness: 0.8 });
  const dark = std(0x0f2233, { roughness: 0.35, flatShading: false }), horn = std(0xe9dcc0, { roughness: 0.7 });
  const scarf = std(0xe5484d);
  const torso = part(new THREE.SphereGeometry(0.95, 10, 8), fur, 0, 0.95, 0, yeti); torso.scale.set(1, 1.05, 0.9);
  const head = part(new THREE.SphereGeometry(0.75, 10, 8), fur, 0, 2.05, 0.1, yeti);
  const patch = part(new THREE.SphereGeometry(0.5, 10, 8), face, 0, 2.0, 0.55, yeti); patch.scale.set(1, 0.85, 0.55);
  for (const s of [1, -1]) {
    part(new THREE.SphereGeometry(0.085, 8, 6), dark, s * 0.18, 2.12, 0.8, yeti);
    const h = part(new THREE.ConeGeometry(0.14, 0.5, 6), horn, s * 0.48, 2.62, 0.05, yeti); h.rotation.z = -s * 0.55;
    const arm = part(new THREE.CylinderGeometry(0.2, 0.24, 0.95, 6), fur, s * 0.88, 1.05, 0.45, yeti); arm.rotation.x = -1.1; arm.rotation.z = s * 0.2;
    part(new THREE.SphereGeometry(0.24, 8, 6), face, s * 0.82, 0.9, 0.9, yeti);
    const leg = part(new THREE.CylinderGeometry(0.26, 0.28, 0.9, 6), fur, s * 0.42, 0.35, 0.75, yeti); leg.rotation.x = Math.PI / 2;
    const foot = part(new THREE.SphereGeometry(0.3, 8, 6), face, s * 0.42, 0.35, 1.25, yeti); foot.scale.set(1, 0.8, 0.7);
  }
  part(new THREE.SphereGeometry(0.06, 6, 5), dark, 0, 1.96, 0.85, yeti);
  const sc = part(new THREE.TorusGeometry(0.55, 0.15, 6, 14), scarf, 0, 1.62, 0.05, yeti); sc.rotation.x = Math.PI / 2;
  const tail = part(new THREE.BoxGeometry(0.28, 0.75, 0.1), scarf, -0.35, 1.45, -0.5, yeti); tail.rotation.set(0.5, 0, 0.3);
  yeti.userData.tail = tail;
})();

// Lofi driving the kart (lofi-kart.glb, built by blender/kart_build.py): toon shading + inverted-hull outlines.
// Kart: "Golf Kart | DAE IGP | MoustacheKart" by Felicien Lebegge, CC BY 4.0, modified (credited on the menu).
// Seated GLBs use a common origin. Grip and seat measurements are in model space.
const DRIVERS = {
  lofi: { name: 'Lofi', seat: 0.52, grip: [0.37, 1.42, 0.55], pump: 1.56 },
  chilly: { name: 'Chilly', seat: 0.47, grip: [0.33, 1.40, 0.54], pump: 1.64, light: 0.74 },
  boulder: { name: 'Boulder', seat: 0.51, grip: [0.35, 1.41, 0.53], pump: 1.64, light: 0.60 },
  wally: { name: 'Wally', seat: 0.49, grip: [0.34, 1.41, 0.55], pump: 1.64, light: 0.65 },
  slush: { name: 'Slush', seat: 0.63, grip: [0.34, 1.37, 0.52], pump: 1.19, light: 0.63 }
};
const driverModels = new Map(), driverLoads = new Map();
let prepareStand, kartKit = null, assignKarts = () => {}, dressLofi = root => root, loadDriver = () => {};
function withDriver(root, id = 'lofi', fur = 'classic') {
  const model = driverModels.get(id);
  if (!model) return dressLofi(root, fur);
  const lofi = root.getObjectByName('Lofi'), wheel = root.getObjectByName('Kart_Steer');
  if (!lofi || !wheel) return root;
  const driver = model.clone(true), spec = DRIVERS[id], seat = lofi.parent;
  seat.remove(lofi);
  seat.add(driver);
  root.userData.driver = id;
  // The golf kart's steering pivot is at the foot of the column. Other pivots are at the hub.
  const golf = wheel.position.y < 0.2;
  const hub = golf ? new THREE.Vector3(0, 0.694, 0.423) : wheel.position.clone();
  driver.position.set(0, 0.1 - spec.seat, golf ? 0.07 : 0.22);
  // Fit each arm to the wheel on an independent pivot. Animation acts on the pivot
  // so the neutral grip is restored after a boost, without modifying shared geometry.
  for (const side of [-1, 1]) {
    const arm = driver.getObjectByName(side < 0 ? 'Lofi_ArmR' : spec.name + '_ArmL');
    const reach = new THREE.Vector3(...spec.grip); reach.x *= side;
    const target = hub.clone();
    const radius = golf ? 0.21 : Math.min(0.4, Math.max(0.24, wheel.geometry?.boundingBox?.max.x || 0.3));
    target.x = side * radius;
    target.y += 0.06;
    const shoulder = arm.parent.position.clone().add(arm.position);
    reach.sub(shoulder);
    target.sub(driver.position).sub(shoulder);
    const pivot = new THREE.Group();
    pivot.name = side < 0 ? 'Raise' : 'Steer';
    pivot.rotation.order = 'ZXY';
    pivot.position.copy(arm.position);
    arm.parent.add(pivot);
    pivot.add(arm);
    arm.position.set(0, 0, 0);
    arm.scale.z = target.length() / reach.length();
    reach.z *= arm.scale.z;
    arm.quaternion.setFromUnitVectors(reach.normalize(), target.normalize());
  }
  return id === 'lofi' ? dressLofi(root, fur) : root;
}
function collectRig(root) {
  const rig = { root, head: root.getObjectByName('Lofi_Head'), arm: root.getObjectByName('Lofi_ArmR'),
    steer: root.getObjectByName('Kart_Steer'), wheels: [], pump: 0, spin: 0 };
  if (root.userData.driver) {
    rig.driver = DRIVERS[root.userData.driver];
    const part = suffix => root.getObjectByName(rig.driver.name + '_' + suffix);
    rig.arm = root.getObjectByName('Raise');
    rig.left = root.getObjectByName('Steer');
    rig.tailA = part('ScarfA'); rig.tailB = part('ScarfB');
    rig.pom = part('Pom');
    rig.flapL = part('FlapL'); rig.flapR = part('FlapR');
  }
  if (rig.steer) {
    rig.steerAxis = new THREE.Vector3().fromArray(rig.steer.userData.axis || [0, 0.76, -0.65]).normalize();
    rig.steerRest = rig.steer.quaternion.clone();
  }
  for (const n of ['FL', 'FR', 'RL', 'RR']) {
    const w = root.getObjectByName('Kart_Wheel_' + n);
    if (!w) continue;
    w.rotation.order = 'YXZ';
    rig.wheels.push({ obj: w, front: n[0] === 'F', r: w.userData.radius || 0.25 });
  }
  // where this kart's tyres touch the ground (kart space, +z forward): physics samples the surface there
  root.updateMatrixWorld(true);
  const v = new THREE.Vector3(), foot = { x: 0.6, zf: 0.7, zr: -0.7 };
  for (const w of rig.wheels) {
    w.obj.getWorldPosition(v);
    foot.x = Math.max(foot.x, Math.abs(v.x)); foot.zf = Math.max(foot.zf, v.z); foot.zr = Math.min(foot.zr, v.z);
  }
  rig.foot = foot;
  // Measure after seating the driver. The origin is not necessarily halfway
  // between the nose and the rear bumper. Leave room for tyre steering and lean.
  const box = new THREE.Box3().setFromObject(root);
  rig.hull = {
    halfWidth: Math.max(-box.min.x, box.max.x) + .18,
    halfLength: (box.max.z - box.min.z) * .5 + .13,
    offset: (box.max.z + box.min.z) * .5
  };
  return rig;
}
// rival karts: same model, paint hue-rotated in the shader (white stripes and grey stay as they are)
function hueShifted(base, hue) {
  const m = base.clone();
  m.userData.hue = { value: hue };
  m.onBeforeCompile = sh => {
    sh.uniforms.uHue = m.userData.hue;
    sh.fragmentShader = 'uniform float uHue;\nvec3 hueShift(vec3 c, float a){\n' +
      '  const mat3 toYIQ = mat3(0.299,0.596,0.211, 0.587,-0.274,-0.523, 0.114,-0.322,0.312);\n' +
      '  const mat3 toRGB = mat3(1.0,1.0,1.0, 0.956,-0.272,-1.106, 0.621,-0.647,1.703);\n' +
      '  vec3 q = toYIQ * c; float h = atan(q.z, q.y) + a; float ch = length(q.yz);\n' +
      '  return toRGB * vec3(q.x, ch * cos(h), ch * sin(h));\n}\n' +
      sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n  diffuseColor.rgb = max(hueShift(diffuseColor.rgb, uHue), 0.0);');
  };
  return m;
}
(function loadLofi() {
  if (!THREE.GLTFLoader) return;
  const grad = new THREE.DataTexture(new Uint8Array([125, 205, 255]), 3, 1, THREE.LuminanceFormat);
  grad.minFilter = grad.magFilter = THREE.NearestFilter; grad.generateMipmaps = false; grad.needsUpdate = true;
  const COLORS = { Fur: 0xf4f7fb, Skin: 0x5e8edb, SkinDark: 0x3f6dc2, Muzzle: 0xd3d9e1, EyeWhite: 0xffffff, Pupil: 0x101418 };
  const mats = {};
  for (const k in COLORS) mats[k] = new THREE.MeshToonMaterial({ color: new THREE.Color(COLORS[k]).convertSRGBToLinear(), gradientMap: grad });
  const outlineMat = new THREE.MeshBasicMaterial({ color: 0x0e141c });
  // models ship as base64 text because the host serves text, not .glb:
  //   lofi-kart-model.txt  Lofi in the green MoustacheKart (blender/kart_build.py)
  //   pink-kart-model.txt  a yeti in the pink race kart, Mochi's ride (blender/pink_kart_build.py)
  //   kart-<red|blue|frame|vespa|candy|donut|berry|choc|mint>-model.txt  a yeti in each downloaded kart (blender/any_kart_build.py)
  function toonify(root, light = 1) {
    root.traverse(o => {
      if (!o.isMesh) return;
      const name = ((o.material && o.material.name) || '').replace(/\.\d+$/, '');
      if (name === 'Outline') { o.material = outlineMat; o.castShadow = false; return; }
      o.castShadow = true;
      if (mats[name]) { o.material = mats[name]; return; }
      const map = o.material && o.material.map;
      if (map) {   // the green kart: keep its painted texture, toon-shade it
        map.encoding = THREE.sRGBEncoding;
        o.material = new THREE.MeshToonMaterial({ color: 0xffffff, map, gradientMap: grad });
        o.material.color.setScalar(light);
        o.material.userData.kart = true;
      } else {     // the pink kart: flat colours
        o.material = new THREE.MeshToonMaterial({ color: o.material.color.clone(), gradientMap: grad });
      }
    });
    return root;
  }
  function mount(c, root) {
    if (c.rig) c.vis.body.remove(c.rig.root);
    c.rig = collectRig(root);
    c.vis.body.add(root);
    c.vis.prim.forEach(p => { p.visible = false; });
  }
  const KART_FILES = { green: 'lofi-kart-model.txt', pink: 'pink-kart-model.txt', red: 'kart-red-model.txt',
    blue: 'kart-blue-model.txt', frame: 'kart-frame-model.txt', vespa: 'kart-vespa-model.txt', candy: 'kart-candy-model.txt',
    donut: 'kart-donut-model.txt', berry: 'kart-berry-model.txt', choc: 'kart-choc-model.txt', mint: 'kart-mint-model.txt' };
  const SPARE = ['red', 'blue', 'frame', 'candy', 'berry', 'donut', 'choc', 'mint', 'vespa', 'pink'];
  const loaded = {};
  // Lofi drives the kart picked on the menu; each rival takes their own kart unless Lofi has it, then a free one
  const furMats = {};
  dressLofi = (root, furId) => {   // swap Lofi's fur and skin for a colour set (yours, or another player's online)
    const fid = FURS[furId] ? furId : settings.fur, f = FURS[fid] || FURS.classic;
    if (f === FURS.classic) return root;
    const set = furMats[fid] || (furMats[fid] = new Map([[mats.Fur, f.fur], [mats.Skin, f.skin], [mats.SkinDark, f.skinDark]].map(([m, hex]) =>
      [m, new THREE.MeshToonMaterial({ color: new THREE.Color(hex).convertSRGBToLinear(), gradientMap: grad })])));
    root.traverse(o => { if (o.isMesh && set.has(o.material)) o.material = set.get(o.material); });
    return root;
  };
  assignKarts = () => {
    if (!kartKit) return;
    const mine = loaded[settings.kart] ? settings.kart : 'green';
    const player = withDriver(loaded[mine].clone(true), car.mpDriver || settings.driver, settings.fur);
    mount(car, player);
    car.kartId = mine; car.km = kartMods(mine);
    setGhostModel(player);
    const taken = new Set([mine]);
    for (const c of ais) taken.add(c.ai.rival.kart);
    for (const c of ais) {
      if (c.mpHuman) {   // another player online: their kart and fur
        const kid = loaded[c.mpHuman.kart] ? c.mpHuman.kart : 'green';
        mount(c, withDriver(loaded[kid].clone(true), c.mpHuman.driver, c.mpHuman.fur));
        c.kartId = kid; c.km = kartMods(kid);
        continue;
      }
      const r = c.ai.rival, swap = new Map();
      const tone = hex => new THREE.MeshToonMaterial({ color: new THREE.Color(hex).convertSRGBToLinear(), gradientMap: grad });
      swap.set(mats.Fur, tone(r.fur)); swap.set(mats.Skin, tone(r.skin)); swap.set(mats.SkinDark, tone(r.skinDark));
      let id = r.kart;
      if (id === mine || !loaded[id]) { id = SPARE.find(k => loaded[k] && !taken.has(k)) || 'green'; taken.add(id); }
      let paint = null;
      const clone = withDriver(loaded[id].clone(true), 'lofi');
      clone.traverse(o => {
        if (!o.isMesh) return;
        if (swap.has(o.material)) o.material = swap.get(o.material);
        else if (id === 'green' && o.material.userData.kart) o.material = paint || (paint = hueShifted(o.material, r.hue));
      });
      mount(c, clone);
      c.kartId = id; c.km = kartMods(id);
    }
    kartView.id = null;   // the selector's turntable shows the newly loaded model
  };
  const ready = () => { if (!loaded.green) return; outlineMatRef = outlineMat; kartKit = loaded; assignKarts(); };
  // The new Yeti is also used by the rivals. Keep the kart's built-in driver as a network fallback.
  prepareStand = (g, spec) => sharpen(toonify(g.scene, spec.light));
  loadDriver = id => {
    if (!Object.hasOwn(DRIVERS, id)) return;
    if (driverLoads.has(id)) return driverLoads.get(id);
    const spec = DRIVERS[id];
    const task = fetchGLB('driver-' + id + '-model.txt').then(g => {
      driverModels.set(id, sharpen(toonify(g.scene, spec.light)));
      if (id === 'lofi' || settings.driver === id || car.mpDriver === id || ais.some(c => c.mpHuman?.driver === id)) assignKarts();
    }).catch(e => {
      console.warn('Driver unavailable', id, e);
      if (id === 'lofi') { driverModels.set(id, null); return; }
      const button = document.querySelector('[data-opt="driver"][data-val="' + id + '"]');
      button.disabled = true;
      button.title = spec.name + ' could not load. Reload to retry.';
      if (settings.driver === id) { settings.driver = 'lofi'; saveSettings(); assignKarts(); }
    }).finally(syncOptions);
    driverLoads.set(id, task);
    return task;
  };
  // karts needed for the first race load first (yours and the rivals'); the rest follow once those are in
  const saved = (() => { try { return JSON.parse(localStorage.getItem('lofi-rally-settings') || '{}'); } catch (e) { return {}; } })();
  const FIRST = [...new Set(['green', saved.kart, 'blue', 'pink', 'red'])].filter(k => KART_FILES[k]);
  const loadKart = id => fetchGLB(KART_FILES[id]).then(g => { loaded[id] = sharpen(toonify(g.scene)); ready(); })
    .catch(e => { console.warn(`Kart "${id}" failed to load` + (id === 'green' ? ', using the placeholder sled.' : '.'), e); if (id !== 'green') dropKart(id); });
  Promise.allSettled([loadDriver('lofi'), ...FIRST.map(loadKart)]).then(() => { bootCheck(); for (const id of Object.keys(KART_FILES)) if (!FIRST.includes(id)) loadKart(id); });
})();

