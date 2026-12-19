(() => {
'use strict';
let HW = 9;            // half track width (m), set per track
let LAPS = 3;          // set per track
const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

// seeded random so the forest is the same every load
let seed = 1337;
const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

// ---------- renderer / scene ----------
const canvas = document.getElementById('game');
const MOBILE = /[?&]touch=1/.test(location.search) || matchMedia('(pointer: coarse)').matches;
// Keep the drawing buffer independent of the CSS viewport. Sharp preserves the
// panel resolution up to the pixel budget, even when shadows get expensive.
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
const gl = renderer.getContext();
const maxBuffer = Math.min(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE), ...gl.getParameter(gl.MAX_VIEWPORT_DIMS));
const budgets = { sharp: 8294400, balanced: 3145728, battery: 1572864 };
const quality = { mode: 'sharp', level: 0, min: 0, max: 2, last: 0, frames: 0, ms: 0, good: 0, slow: 0 };
function density(w, h, preview = false) {
  const native = window.devicePixelRatio || 1;
  const limit = quality.mode === 'battery' ? 1.25 : quality.mode === 'balanced' ? 2 : 4;
  const desired = preview ? Math.min(3, Math.max(1.5, native))
    : Math.min(native, limit, quality.level === 4 ? 1 : quality.level === 3 ? 1.5 : Infinity);
  return Math.min(desired, Math.sqrt((preview ? 1600000 : budgets[quality.mode]) / (w * h)), maxBuffer / Math.max(w, h));
}
const MAX_ANISO = renderer.capabilities.getMaxAnisotropy();
// crisp textures when seen at a low angle (the road and snow stretching away), on every texture in a model
function sharpen(root) {
  root.traverse(o => {
    if (!o.isMesh && !o.isSprite) return;
    for (const m of [].concat(o.material || [])) {
      for (const key of ['map', 'normalMap', 'roughnessMap', 'emissiveMap', 'alphaMap']) {
        const t = m[key];
        if (t && t.anisotropy !== MAX_ANISO && t.magFilter !== THREE.NearestFilter) { t.anisotropy = MAX_ANISO; t.needsUpdate = true; }
      }
      // cut-out leaves and billboards: smooth their edges with MSAA instead of a hard jagged cut
      if (m.alphaTest > 0 && 'alphaToCoverage' in m && !m.alphaToCoverage) { m.alphaToCoverage = true; m.needsUpdate = true; }
    }
  });
  return root;
}
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputEncoding = THREE.sRGBEncoding;

const scene = new THREE.Scene();
const SKY = 0xb5dffa;
scene.background = new THREE.Color(SKY);
scene.fog = new THREE.Fog(SKY, 60, MOBILE ? 300 : 330);

const camera = new THREE.PerspectiveCamera(68, 1, 0.24, 1200);

// A cooler fill leaves headroom for snow detail and the drivers' white fur.
scene.add(new THREE.HemisphereLight(0xe6f2ff, 0x9ab9d8, 0.64));
const sun = new THREE.DirectionalLight(0xfff1dc, 0.78);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
const sc = sun.shadow.camera; sc.left = -34; sc.right = 34; sc.top = 34; sc.bottom = -34; sc.near = 1; sc.far = 200;
sun.shadow.bias = -0.00032;
sun.shadow.normalBias = 0.022;
scene.add(sun, sun.target);
const lightOffset = new THREE.Vector3(40, 70, 25);
const lightRight = new THREE.Vector3().crossVectors(camera.up, lightOffset).normalize();
const lightUp = new THREE.Vector3().crossVectors(lightOffset, lightRight).normalize();
function followSun(x, y, z) {
  const target = sun.target.position.set(x, y, z);
  // Keep the shadow grid stationary in light space as the kart moves.
  const step = (sc.right - sc.left) / sun.shadow.mapSize.x;
  for (const axis of [lightRight, lightUp]) {
    const d = axis.dot(target);
    target.addScaledVector(axis, Math.round(d / step) * step - d);
  }
  sun.position.copy(target).add(lightOffset);
}

// Draw the sky only in uncovered pixels. The horizon matches the track fog.
const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false,
  uniforms: { horizon: { value: scene.fog.color }, zenith: { value: new THREE.Color(0x0872df) } },
  vertexShader: `varying vec3 direction;
    void main() {
      direction = position;
      gl_Position = (projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0)).xyww;
    }`,
  fragmentShader: `uniform vec3 horizon, zenith;
    varying vec3 direction;
    void main() {
      vec3 ray = normalize(direction);
      float t = smoothstep(-0.05, 0.55, ray.y);
      vec3 shade = mix(horizon, zenith, t);
      vec2 uv = ray.xz / max(ray.y, 0.04);
      vec2 wave = sin(uv * 4.1 + cos(uv.yx * 2.9)) + 0.36 * sin(uv * 11.0);
      float clouds = smoothstep(0.73, 1.38, wave.x + wave.y);
      float day = smoothstep(.6, .93, zenith.b) * (1.0 - smoothstep(.25,.6,zenith.r));
      shade = mix(shade, vec3(1.,.988,.96), day * clouds * smoothstep(.13,.48,ray.y) * .8);
      gl_FragColor = vec4(shade, 1.0);
    }`
}));
sky.frustumCulled = false; sky.renderOrder = 100; scene.add(sky);

function resetTiming() {
  quality.frames = quality.ms = quality.last = quality.good = quality.slow = 0;
}
function applyQuality(level) {
  quality.level = clamp(level, quality.min, quality.max);
  const size = Math.min(quality.level ? 1024 : 2048, renderer.capabilities.maxTextureSize);
  if (size !== sun.shadow.mapSize.x) {
    sun.shadow.mapSize.set(size, size);
    if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  }
  sun.castShadow = quality.level < 2;
  resetTiming();
  resize();
}
// Sample active driving only. Ignore isolated stalls, loads, pause and tab switches.
// Require two slow windows to shed detail and four healthy ones to recover on 60 Hz.
function sampleFrame(now, racing) {
  if (!racing || document.hidden) { resetTiming(); return; }
  const dt = now - quality.last;
  if (!quality.last || dt > 1000) { resetTiming(); quality.last = now; return; }
  quality.last = now;
  quality.ms += Math.min(dt, 125);
  quality.frames++;
  if (quality.ms < 1500) return;
  const mean = quality.ms / quality.frames;
  quality.ms = quality.frames = 0;
  quality.slow = mean > 23 ? quality.slow + 1 : 0;
  quality.good = mean < 18.5 ? quality.good + 1 : 0;
  if (quality.slow >= 2 && quality.level < quality.max) applyQuality(quality.level + 1);
  else if (quality.good >= 4 && quality.level > quality.min) applyQuality(quality.level - 1);
}
let viewW = 0, viewH = 0, screenDensity = 0;
function resize() {
  const w = Math.max(1, canvas.clientWidth), h = Math.max(1, canvas.clientHeight);
  const ratio = density(w, h);
  screenDensity = window.devicePixelRatio || 1;
  if (w === viewW && h === viewH && ratio === renderer.getPixelRatio()) return;
  viewW = w; viewH = h;
  renderer.setDrawingBufferSize(w, h, ratio);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  resetTiming();
}
addEventListener('resize', resize);
if (window.ResizeObserver) new ResizeObserver(resize).observe(canvas);
resize();

// ---------- canvas textures ----------
function canvasTex(w, h, draw, repX, repY) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repX, repY);
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  t.encoding = THREE.sRGBEncoding;
  return t;
}
const powderTex = canvasTex(512, 512, (g, w, h) => {
  g.fillStyle = '#dae8f6'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 1400; i++) {
    const v = 225 + Math.floor(rnd() * 30);
    g.fillStyle = `rgba(${v - 20},${v - 6},${v},${0.35 + rnd() * 0.4})`;
    const r = rnd() * 3.0 + 0.6;
    g.beginPath(); g.arc(rnd() * w, rnd() * h, r, 0, TAU); g.fill();
  }
}, 90, 90);
const trailTex = canvasTex(1024, 2048, (g, w, h) => {
  g.fillStyle = '#9fbad3'; g.fillRect(0, 0, w, h);
  // soft edges blend into powder
  const edge = g.createLinearGradient(0, 0, w, 0);
  edge.addColorStop(0, '#dae8f6'); edge.addColorStop(.1, 'rgba(218,232,246,0)');
  edge.addColorStop(.9, 'rgba(218,232,246,0)'); edge.addColorStop(1, '#dae8f6');
  g.fillStyle = edge; g.fillRect(0, 0, w, h);
  // groomer grooves and runner tracks
  for (let x = 120; x < w - 120; x += 12) {
    g.fillStyle = 'rgba(53,94,135,.105)'; g.fillRect(x, 0, 2, h);
    g.fillStyle = 'rgba(236,249,255,.16)'; g.fillRect(x + 2, 0, 2, h);
  }
  for (const x of [0.32, 0.38, 0.62, 0.68]) {
    g.fillStyle = 'rgba(65,104,146,.22)'; g.fillRect(x * w, 0, 11, h);
    g.fillStyle = 'rgba(244,250,255,.32)'; g.fillRect(x * w + 11, 0, 3, h);
  }
  for (let i = 0; i < 5000; i++) {
    g.fillStyle = `rgba(255,255,255,${rnd() * 0.5})`;
    g.fillRect(rnd() * w, rnd() * h, 2, 2);
  }
}, 1, 1);

