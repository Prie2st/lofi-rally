// ---------- particles ----------
const dotTex = (() => {   // round, soft-edged dot so snowflakes and spray aren't square
  const c = document.createElement('canvas'); c.width = c.height = 32;
  const g = c.getContext('2d'), gr = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.6, 'rgba(255,255,255,.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
})();
// drift sparks: blue while charging, gold at boost, pink at super boost
const SPARKS = 400;
const sparks = { pos: new Float32Array(SPARKS * 3), vel: new Float32Array(SPARKS * 3), col: new Float32Array(SPARKS * 3), life: new Float32Array(SPARKS), next: 0 };
for (let i = 0; i < SPARKS; i++) sparks.pos[i * 3 + 1] = -1000;
const sparkGeo = new THREE.BufferGeometry();
sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparks.pos, 3)); sparkGeo.setAttribute('color', new THREE.BufferAttribute(sparks.col, 3));
const sparkPts = new THREE.Points(sparkGeo, new THREE.PointsMaterial({ size: 0.32, map: null, vertexColors: true, transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending }));
sparkPts.frustumCulled = false;
const SPARK_COL = [new THREE.Color(0x6fd0ff), new THREE.Color(0xffc53d), new THREE.Color(0xff5fa2)];
function emitSpark(x, y, z, vx, vy, vz, tier) {
  const i = sparks.next; sparks.next = (sparks.next + 1) % SPARKS;
  const b = i * 3, col = SPARK_COL[tier];
  sparks.pos[b] = x; sparks.pos[b + 1] = y; sparks.pos[b + 2] = z;
  sparks.vel[b] = vx; sparks.vel[b + 1] = vy; sparks.vel[b + 2] = vz;
  sparks.col[b] = col.r; sparks.col[b + 1] = col.g; sparks.col[b + 2] = col.b;
  sparks.life[i] = 0.35 + Math.random() * 0.2;
}
let camKick = 0, lastCarBoost = 0;
const SPRAY = 500;
const spray = { pos: new Float32Array(SPRAY * 3), vel: new Float32Array(SPRAY * 3), life: new Float32Array(SPRAY), next: 0 };
for (let i = 0; i < SPRAY; i++) spray.pos[i * 3 + 1] = -100;
const sprayGeo = new THREE.BufferGeometry(); sprayGeo.setAttribute('position', new THREE.BufferAttribute(spray.pos, 3));
scene.add(sparkPts);
const sprayPts = new THREE.Points(sprayGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 0.45, map: dotTex, transparent: true, opacity: 0.9, depthWrite: false }));
sprayPts.frustumCulled = false; scene.add(sprayPts);
function emit(x, y, z, vx, vy, vz) {
  const i = spray.next; spray.next = (i + 1) % SPRAY;
  spray.pos.set([x, y, z], i * 3); spray.vel.set([vx, vy, vz], i * 3); spray.life[i] = 0.5 + Math.random() * 0.4;
}

const FLAKES = reduceMotion ? 0 : MOBILE ? 500 : 1600;
const flakePos = new Float32Array(FLAKES * 3), flakeSpd = new Float32Array(FLAKES);
for (let i = 0; i < FLAKES; i++) {
  flakePos[i * 3] = (Math.random() - 0.5) * 140; flakePos[i * 3 + 1] = Math.random() * 50; flakePos[i * 3 + 2] = (Math.random() - 0.5) * 140;
  flakeSpd[i] = 2 + Math.random() * 3;
}
const flakeGeo = new THREE.BufferGeometry(); flakeGeo.setAttribute('position', new THREE.BufferAttribute(flakePos, 3));
const flakes = new THREE.Points(flakeGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 0.28, map: dotTex, transparent: true, opacity: 0.85, depthWrite: false }));
flakes.frustumCulled = false; scene.add(flakes);

// ---------- settings (remembered in this browser) ----------
const settings = { mode: 'race', diff: 'normal', kart: 'green', driver: 'lofi', fur: 'classic', muted: false, gfx: 'sharp', cam: 'normal', map: 'on', steering: 'slide', sens: 1, autoGas: true, lefty: false, music: 0.8, sfx: 1 };
// online race state (see the online section further down)
const net = { ws: null, you: null, room: null, offset: 0, rtt: Infinity, racing: false, keys: new Map(), seq: 0, sendT: 0, host: false, pilot: false, key: null, lost: null, pingAt: 0, beat: 0, note: '', err: false, grid: null };
try { Object.assign(settings, JSON.parse(localStorage.getItem('lofi-rally-settings') || '{}')); } catch (e) {}
if (!Object.hasOwn(DRIVERS, settings.driver)) settings.driver = 'lofi';
function saveSettings() { try { localStorage.setItem('lofi-rally-settings', JSON.stringify(settings)); } catch (e) {} }
// ---------- progress: unlocks and medals, kept between visits ----------
const progress = { wins: 0, cups: 0, cupPodiums: 0, medals: {} };
try { Object.assign(progress, JSON.parse(localStorage.getItem('lofi-rally-progress') || '{}')); } catch (e) {}
function saveProgress() { try { localStorage.setItem('lofi-rally-progress', JSON.stringify(progress)); } catch (e) {} }
const MEDAL_RANK = { gold: 3, silver: 2, bronze: 1 };
const medalCount = () => Object.values(progress.medals).filter(Boolean).length;
const goldCount = () => Object.values(progress.medals).filter(m => m === 'gold').length;
// what unlocks each kart and fur colour (anything not listed is free from the start). at/of: progress so far; mode: where to earn it
const UNLOCKS = {
  kart: {
    red: { need: 'Win any race', mode: 'race', of: 1, at: () => progress.wins },
    frame: { need: 'Earn a gold medal in Time Trial', mode: 'trial', of: 1, at: goldCount },
    vespa: { need: 'Win the Snow Cup', mode: 'cup', of: 1, at: () => progress.cups },
    choc: { need: 'Win 3 races', mode: 'race', of: 3, at: () => progress.wins },
    mint: { need: 'Earn 3 Time Trial medals', mode: 'trial', of: 3, at: medalCount },
  },
  fur: {
    frost: { need: 'Earn any Time Trial medal', mode: 'trial', of: 1, at: medalCount },
    sunset: { need: 'Finish a Snow Cup on the podium', mode: 'cup', of: 1, at: () => progress.cupPodiums },
    midnight: { need: 'Gold medals on all three tracks', mode: 'trial', of: 3, at: goldCount },
  },
};
for (const kind in UNLOCKS) for (const u of Object.values(UNLOCKS[kind])) u.ok = () => u.at() >= u.of;
const unlocked = (kind, id) => !UNLOCKS[kind][id] || UNLOCKS[kind][id].ok();
// how far along, as text and a bar
const unlockBar = u => `<span class="goalBar"><i style="--p:${Math.round(100 * Math.min(u.at(), u.of) / u.of)}%"></i></span><b>${Math.min(u.at(), u.of)} of ${u.of}</b>`;
const FURS = {
  classic: { name: 'Classic', fur: 0xf4f7fb, skin: 0x5e8edb, skinDark: 0x3f6dc2 },
  frost: { name: 'Frost', fur: 0xd8f1ff, skin: 0x3fb6c9, skinDark: 0x2a8a9b },
  sunset: { name: 'Sunset', fur: 0xffe2c7, skin: 0xe0704f, skinDark: 0xb8513a },
  midnight: { name: 'Midnight', fur: 0x39415a, skin: 0x8f7ae6, skinDark: 0x6b58c4 },
};
// list unlocks that happened since the last check (shown on the results card)
let knownUnlocks = null;
function newUnlocks() {
  const now = [];
  for (const kind of ['kart', 'fur']) for (const id in UNLOCKS[kind]) if (UNLOCKS[kind][id].ok()) now.push(kind + ':' + id);
  if (!knownUnlocks) { knownUnlocks = new Set(now); return []; }
  const fresh = now.filter(k => !knownUnlocks.has(k));
  fresh.forEach(k => knownUnlocks.add(k));
  return fresh;
}
newUnlocks();

const DIFF = {   // rival pace, item cleverness and how often they nail the rocket start
  chill: { skill: 0.93, smart: 0.5, rocket: 0.2 },
  normal: { skill: 1.0, smart: 1.0, rocket: 0.45 },
  blizzard: { skill: 1.035, smart: 1.0, rocket: 0.75 },
};

