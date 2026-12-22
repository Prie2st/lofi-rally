// ---------- barriers: only where a real barricade stands ----------
// WL/WR: lateral distance from the centreline to the barricade on the left (+normal) / right, per sample, or 0 where
// there is none. Bridge Circuit brings its barricade lines (blender/walls_build.py); everywhere else the track edge is
// open and karts can drive out into the snow (deep powder slows them, trees and rocks still block).
let WL = [], WR = [];
function buildWalls(g, def, data) {
  const srcL = (data && data.wallL) || [], srcR = (data && data.wallR) || [];
  WL = []; WR = [];
  // Keep the AI, pickup placement and snowball limits in the widened road's units.
  const scale = def === TRACKS.bridge ? BRIDGE_WIDEN : 1;
  const widened = d => d ? d + Math.min(d, BRIDGE_STRETCH) * (scale - 1) : 0;
  for (let i = 0; i < S; i++) { WL[i] = widened(srcL[i]); WR[i] = widened(srcR[i]); }
  indexBarriers(g, def === TRACKS.bridge);
}
const wallAt = (W, i) => W[i] > 0 ? W[i] : Infinity;   // distance to a barricade, Infinity where the edge is open

// ---------- power-ups: ice crystals in rows along the track; driving through one gives an item ----------
const ITEMS = {
  triple: { label: 'Triple snowball', color: '#f6faff', glyph: '❄️' },
  decoy: { label: 'Fake crystal', color: '#e58fae', glyph: '💎' },
  blizzard: { label: 'Blizzard', color: '#9fb6cc', glyph: '🌨️' },
  cocoa: { label: 'Cocoa boost', color: '#c47a3c', glyph: '☕' },
  snowball: { label: 'Snowball', color: '#eef5ff', glyph: '❄️' },
  ice: { label: 'Ice patch', color: '#6fc3ef', glyph: '🧊' },
  shield: { label: 'Snow shield', color: '#d9f1ff', glyph: '🛡️' },
};
const crystals = [];
const crystalGeo = new THREE.OctahedronGeometry(.84, 0);
const crystalMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0x5affff).convertSRGBToLinear(), emissive: new THREE.Color(0x005bcf).convertSRGBToLinear(),
  emissiveIntensity: 0.7, roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.88, flatShading: true });
function placeCrystals(g) {
  crystals.length = 0;
  let len = 0;
  for (let i = 0; i < S; i++) len += P[i].distanceTo(P[(i + 1) % S]);
  const rows = Math.max(3, Math.round(len / 200));
  for (let r = 0; r < rows; r++) {
    const i = Math.round((r + 0.5) * S / rows) % S;
    const room = Math.min(HW - 1.2, wallAt(WL, i) - 2.2, wallAt(WR, i) - 2.2), n = room > 4 ? 4 : 3;
    for (let k = 0; k < n; k++) {
      const lat = n === 1 ? 0 : -room + (2 * room) * k / (n - 1);
      const m = new THREE.Mesh(crystalGeo, crystalMat);
      const x = P[i].x + NRM[i].x * lat, z = P[i].z + NRM[i].z * lat, y = H[i] + 1.2;
      m.position.set(x, y, z); m.castShadow = true; g.add(m);
      crystals.push({ x, y, z, mesh: m, cool: 0, phase: k + r, idx: i, lat });
    }
  }
}
async function selectTrack(id) {
  const def = TRACKS[id];
  await treeKitReady;
  let asset = null;
  if (id === 'circuit') asset = await loadCircuit();
  if (id === 'bridge') asset = await loadLowpoly();
  if (trackGroup) {
    scene.remove(trackGroup);
    trackGroup.traverse(o => {
      if (o.isInstancedMesh) o.dispose();
      if (o.geometry && !(o.isInstancedMesh && treeKit)) o.geometry.dispose();
    });
    forestBatches.length = 0;
  }
  seed = id === 'snow' ? 1337 : id === 'bridge' ? 2024 : 4242;   // same forest every time
  trees.length = 0;
  trackGroup = new THREE.Group();
  if (id === 'snow') buildSnowTrail(trackGroup);
  else if (id === 'bridge') buildLowpoly(trackGroup, asset[0], asset[1]);
  else buildCircuit(trackGroup, asset[0], asset[1]);
  HW = def.hw;
  buildWalls(trackGroup, def, asset && asset[0]);
  // a shortcut needs open road edges at both ends (no barricade on the side it leaves from)
  SHORTCUTS = SHORTCUTS.filter(sc => {
    const side = i => Math.sign((sc[i === sc.i ? 'b' : 'a'].x - P[i].x) * NRM[i].x + (sc[i === sc.i ? 'b' : 'a'].z - P[i].z) * NRM[i].z);
    return [sc.i, sc.j].every(i => !(side(i) > 0 ? WL[i] : WR[i]));
  });
  buildShortcuts(trackGroup);
  RAMPS = pickRamps(id === 'bridge' ? 0 : 3);
  buildRamps(trackGroup);
  buildSurface(trackGroup);
  addRaceDecor(trackGroup, id);
  addRaceSigns(trackGroup, id);
  placeCrystals(trackGroup);
  scene.add(trackGroup);
  currentTrack = id; HW = def.hw; LAPS = def.laps;
  const bb = trackBounds();
  world = { x0: bb.x0 - 60, x1: bb.x1 + 60, z0: bb.z0 - 60, z1: bb.z1 + 60 };
  buildVillage(trackGroup,bb);
  mountains.position.set(bb.cx, Math.min(...H) - 2, bb.cz);
  mountains.scale.setScalar(Math.max(1, (bb.r + 160) / 470));
  camera.far = Math.max(1200, bb.r + 800 * mountains.scale.x);
  onTrackChanged();
}

// distant mountains (one ring, moved and scaled to fit each track)
const mountains = new THREE.Group(); scene.add(mountains);
(function makeMountains() {
  // The peaks are beyond the normal fog range. Retain a little facet shading
  // above the treeline, fading completely into the mist at the base.
  function peakMaterial() {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true });
    m.onBeforeCompile = shader => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <fog_fragment>', `
        float relief = smoothstep(0.025, 0.28, dot(-normalize(vViewPosition), viewMatrix[1].xyz));
        float clearDay = smoothstep(180.0, 300.0, fogFar);
        gl_FragColor.rgb = mix(fogColor, gl_FragColor.rgb, 0.82 * relief * clearDay);
      `);
    };
    return m;
  }
  // Join the snowline to the rock faces so there are no coplanar shells
  // flickering at distance. Batch the entire ring into one draw.
  const pos = [], colors = [];
  const rock = new THREE.Color(0x305690), snow = new THREE.Color(0xe9f5ff);
  function face(a, b, c, tint) {
    for (const v of [a, b, c]) {
      pos.push(v.x, v.y, v.z);
      colors.push(tint.r, tint.g, tint.b);
    }
  }
  for (let i = 0; i < 26; i++) {
    const a = i / 26 * TAU + rnd() * 0.2, r = 470 + rnd() * 120;
    const h = 90 + rnd() * 110, w = 80 + rnd() * 60;
    const x = Math.cos(a) * r, z = Math.sin(a) * r, phase = rnd() * TAU;
    const summit = new THREE.Vector3(x + Math.sin(phase) * w * 0.23, h, z);
    const base = [], ridge = [];
    for (let j = 0; j < 10; j++) {
      const angle = phase + j * TAU / 10;
      const radius = w * (j % 2 ? 0.81 : 1.14);
      const foot = new THREE.Vector3(x + Math.cos(angle) * radius, -2, z + Math.sin(angle) * radius);
      base.push(foot);
      ridge.push(foot.clone().lerp(summit, 0.66 + 0.095 * Math.sin(j * 2.37 + phase)));
    }
    for (let j = 0; j < 10; j++) {
      const k = (j + 1) % 10;
      face(base[j], ridge[j], base[k], rock);
      face(base[k], ridge[j], ridge[k], rock);
      face(ridge[j], summit, ridge[k], snow);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  mountains.add(new THREE.Mesh(geo, peakMaterial()));
})();

