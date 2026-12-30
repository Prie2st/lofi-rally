// ---------- flow ----------
// yellow-on-navy chevron boards on the outside of sharp corners, facing the drivers coming in
const signTex = {};
function chevronTex(dir) {
  if (signTex[dir]) return signTex[dir];
  const t = canvasTex(256, 128, g => {
    g.fillStyle = '#0b2547'; g.fillRect(0, 0, 256, 128);
    g.fillStyle = '#ffd84a'; g.fillRect(6, 6, 244, 116); g.fillStyle = '#0b2547'; g.fillRect(14, 14, 228, 100);
    g.fillStyle = '#ffd84a';
    for (let k = 0; k < 3; k++) {
      const x = 52 + k * 66;
      g.beginPath();
      if (dir > 0) { g.moveTo(x - 22, 26); g.lineTo(x + 4, 26); g.lineTo(x + 30, 64); g.lineTo(x + 4, 102); g.lineTo(x - 22, 102); g.lineTo(x + 4, 64); }
      else { g.moveTo(x + 22, 26); g.lineTo(x - 4, 26); g.lineTo(x - 30, 64); g.lineTo(x - 4, 102); g.lineTo(x + 22, 102); g.lineTo(x - 4, 64); }
      g.closePath(); g.fill();
    }
    g.fillStyle = '#fff'; g.fillRect(14, 14, 228, 8);   // a strip of snow along the top
  }, 1, 1);
  return (signTex[dir] = t);
}
const signBoardGeo = new THREE.PlaneGeometry(2.6, 1.3), signPostGeo = new THREE.CylinderGeometry(0.08, 0.08, 1.6, 6);
const signPostMat = new THREE.MeshStandardMaterial({ color: 0x0b2547, roughness: 0.8 });
let cornerSigns = null;
function buildCornerSigns() {
  if (cornerSigns && cornerSigns.parent) cornerSigns.parent.remove(cornerSigns);
  cornerSigns = new THREE.Group(); cornerSigns.name = 'cornerSigns';
  if (!S || !trackGroup) return;
  const k = Math.max(2, Math.round(11 / trackPer));
  const ang = i => { const t1 = T[(i - k + S) % S], t2 = T[(i + k) % S]; return Math.atan2(t1.x * t2.z - t1.z * t2.x, t1.x * t2.x + t1.z * t2.z); };
  const sharp = []; let maxA = 0; for (let i = 0; i < S; i++) { const a = ang(i); maxA = Math.max(maxA, Math.abs(a)); sharp.push(Math.abs(a) > 0.5 ? Math.sign(a) : 0); }
  cornerSigns.userData.maxA = maxA;
  const step = Math.max(1, Math.round(9 / trackPer));
  let placed = 0;
  for (let i = 0; i < S && placed < 48; i++) {
    const d = sharp[i]; if (!d) continue;
    if (sharp[(i - 1 + S) % S] !== d) { /* start of a bend */ }
    if (i % step) continue;
    const n = NRM[i], out = -d;                     // NRM is the left normal; d > 0 is a left bend, so its outside is the right
    const off = HW + (WALLS[i] ? 3.2 : 2.2);
    const x = P[i].x + n.x * off * out, z = P[i].z + n.z * off * out;
    const y = groundAt(x, z, H[i] || 0);
    const post = new THREE.Mesh(signPostGeo, signPostMat); post.position.set(x, y + 0.8, z);
    const board = new THREE.Mesh(signBoardGeo, new THREE.MeshBasicMaterial({ map: chevronTex(d), side: THREE.DoubleSide }));
    board.position.set(x, y + 1.9, z);
    board.lookAt(x - T[i].x * 10, y + 1.9, z - T[i].z * 10);
    cornerSigns.add(post, board); placed++;
  }
  trackGroup.add(cornerSigns);
}
function onTrackChanged() {   // called by selectTrack once the new track is in the scene
  sharpen(trackGroup);
  clearItems();
  rebuildMap();
  gridUp();
  loadBest();
  loadGhost();
  clearMarks();
  $('lapTotal').textContent = LAPS; hud.lastLap = null; hud.boardKey = null;
  buildCornerSigns();
  camInit = false;
}
function applyMode() {   // time trial: rivals sit out, no crystals, your best-lap ghost rides along
  const trial = settings.mode === 'trial';
  for (const c of ais) { c.out = trial; c.vis.group.visible = !trial; }
  clearItems();
}
const startBtn = $('start');
// option rows on the menu: mode, rival difficulty, Lofi's kart, sound
$('driverPick').innerHTML = Object.entries(DRIVERS).map(([id, d], index) =>
  `<button type="button" role="radio" data-opt="driver" data-val="${id}"><i aria-hidden="true" style="--pos:${index * 25}%"></i>${d.name}</button>`
).join('');
loadDriver(settings.driver);
function driverPending() { return !driverModels.has(settings.driver); }
function syncOptions() {
  document.querySelectorAll('[data-opt]').forEach(b => {
    const on = settings[b.dataset.opt] === b.dataset.val;
    if (b.dataset.opt === 'driver') b.tabIndex = on ? 0 : -1;
    b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on));
  });
  $('diffRow').hidden = false;
  $('cupNote').hidden = settings.mode !== 'cup';
  const locked = !unlocked('kart', settings.kart);
  startBtn.textContent = startBtn.disabled ? startBtn.textContent : driverPending() ? 'Loading driver…' : locked ? (net.room ? '🔒 Locked' : 'Race to unlock') : net.room ? 'Confirm selection' : settings.mode === 'trial' ? 'Start time trial' : settings.mode === 'cup' ? 'Start Snow Cup' : 'Start race';
  startBtn.classList.toggle('lockedBtn', locked && !!net.room);
  startBtn.setAttribute('aria-disabled', String((locked && !!net.room) || driverPending() || startBtn.disabled));
  $('furRow').hidden = settings.driver !== 'lofi';
  if (!net.racing) car.name = DRIVERS[settings.driver].name;
  document.querySelectorAll('.kartChips [data-val]').forEach(b => {
    const u = UNLOCKS.kart[b.dataset.val], shut = !!u && !u.ok();
    b.classList.toggle('locked', shut);
    if (shut) b.dataset.goal = Math.min(u.at(), u.of) + '/' + u.of; else delete b.dataset.goal;
  });
  const chips = document.querySelector('.kartChips'), chip = chips && chips.querySelector('.on');
  if (chip && chips.scrollWidth > chips.clientWidth) chips.scrollTo({ left: chip.offsetLeft - chips.clientWidth / 2 + chip.offsetWidth / 2, behavior: 'smooth' });   // keep the chosen kart in the sideways row
  syncKartInfo(); syncGarage();
}
document.querySelectorAll('[data-opt]').forEach(b => b.addEventListener('click', () => {
  const k = b.dataset.opt, v = b.dataset.val;
  if (settings[k] === v) return;
  settings[k] = v;
  if (k !== 'kart' || unlocked('kart', v)) saveSettings();
  if (k === 'driver') loadDriver(v);
  if (k === 'kart' || k === 'driver') assignKarts();
  if (k === 'mode') applyMode();
  syncOptions();
}));
$('muteBtn').addEventListener('click', () => { initAudio(); setMuted(!settings.muted); });
addEventListener('keydown', e => { if (e.code === 'KeyM' && !e.repeat && !/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) { initAudio(); setMuted(!settings.muted); } });
setMuted(settings.muted);
document.querySelectorAll('.trk').forEach(b => b.addEventListener('click', async () => {
  const id = b.dataset.track;
  if (id === currentTrack || startBtn.disabled) return;
  $('dailyTab').disabled = $('toKart').disabled = true; $('toKart').textContent = 'Loading…';
  document.querySelectorAll('.trk').forEach(x => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-checked', on); });
  startBtn.disabled = true; startBtn.textContent = 'Loading track…';
  try { await selectTrack(id); startBtn.disabled = false; syncOptions(); }
  catch (e) {
    console.warn('Track failed to load', e);
    startBtn.textContent = 'Track failed to load';
    document.querySelectorAll('.trk').forEach(x => { const on = x.dataset.track === currentTrack; x.classList.toggle('on', on); x.setAttribute('aria-checked', on); });
    setTimeout(syncOptions, 2500);
  }
  startBtn.disabled = false; syncGarage();
}));
function bestFor(id) {
  try { const b = parseFloat(localStorage.getItem(id === 'snow' ? 'lofi-rally-best' : 'lofi-rally-best-' + id)); return b >= TRACKS[id].minLap ? b : null; } catch (e) { return null; }
}
function refreshBests() {
  document.querySelectorAll('[data-best]').forEach(el => {
    const b = bestFor(el.dataset.best);
    el.textContent = b ? 'Best lap ' + fmt(b) : 'No best lap yet'; el.classList.toggle('has', !!b);
  });
}
// Garage and event selection are independent. The online lobby owns its loadout.
const SCREENS = { home: 'scrHome', daily: 'scrDaily', mode: 'scrMode', track: 'scrTrack', kart: 'scrKart', online: 'scrOnline', board: 'scrBoard', settings: 'scrSettings' };
let menuNow = 'home', menuMain = 'home';
function menuParent(screen) {
  if (screen === 'board' || screen === 'settings') return menuMain;
  if (screen === 'kart') return net.room ? 'online' : garage.from === 'cup' ? 'mode' : garage.from;
  return { daily: 'home', mode: 'home', track: 'mode', online: 'home' }[screen] || null;
}
function showMenu(screen) {
  if (menuNow === 'kart' && screen !== 'kart' && !unlocked('kart',settings.kart)) {
    settings.kart = garage.saved; saveSettings(); assignKarts();
  }
  if (ghost.data && ghost.data.friend) loadGhost();   // done racing a friend's ghost: back to your own
  document.body.classList.remove('flyover','starting'); hud.intro = false; $('courseIntro').hidden = true;
  $('menu').dataset.screen = screen; kartView.id = null;
  const active = {home:'garageHome', kart:'garageHome', online:'goOnline', daily:'dailyTab', board:'toBoard', settings:'toSettings'}[screen] || 'raceTab';
  document.querySelectorAll('.skiBar button').forEach(b => {
    b.classList.toggle('current', b.id === active);
    b.disabled = !!net.room && (!!b.closest('.skiNav') || b.id === 'signBtn');   // signing in leaves the page, and the room
  });
  $('menu').hidden = false; $('results').hidden = true;
  if (screen !== menuNow) $('menu').scrollTop = 0;
  document.body.classList.add('inMenu'); document.body.classList.remove('racing');
  for (const [k, id] of Object.entries(SCREENS)) $(id).hidden = k !== screen;
  menuNow = screen; if (screen !== 'board' && screen !== 'settings') menuMain = screen;
  $('menuBack').hidden = !menuParent(screen);
  if (screen === 'daily') renderDaily();
  if (screen === 'board') renderAcct();
  if (screen === 'home') askSignIn();
  if (screen === 'mode') document.querySelectorAll('.modeCard').forEach(b => { const on = b.dataset.mode === settings.mode; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });

  if (screen === 'settings') { settingsHome(); syncSettings(); }
  $('pauseMenu').hidden = true; state.paused = false;
  audio.musicRate = 1;   // quitting on the last lap: back to the normal tempo
  if (screen === 'board') { boardTrack = currentTrack || 'snow'; renderBoard(); }
  if (screen === 'online') renderLobby();
  if (zk.cfg === null && ['online', 'board', 'daily'].includes(screen)) comeOnline();   // opened offline: see if we're back

  if (screen === 'track') {
    document.querySelectorAll('.trk').forEach(b => {
      const on = b.dataset.track === currentTrack;
      b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on));
    });
    refreshBests(); refreshMedals(); }
  syncOptions();
  const focusEl = screen === 'kart' ? $('start') : screen === 'online' ? (net.room ? $('onStart') : $('onQuick')) : screen === 'home' ? $('goOffline') : screen === 'track' ? $('toKart') : null;
  if (focusEl && !focusEl.hidden) focusEl.focus({ preventScroll: true });
}
const KART_IDS = Object.keys(KARTS);
// a kart whose model isn't there (the Scooter isn't in the public repo: its licence doesn't allow sharing it) leaves the picker
function dropKart(id) {
  const i = KART_IDS.indexOf(id); if (i >= 0) KART_IDS.splice(i, 1);
  document.querySelectorAll(`.kartChips [data-val="${id}"]`).forEach(b => b.remove());
  if (id === 'vespa') { const c = document.getElementById('credScooter'); if (c) c.remove(); }
  if (settings.kart === id) { settings.kart = 'green'; assignKarts(); }
  syncOptions();
}
function cycleKart(step) {
  if (garage.page === 'driver') {
    const choices = [...$('driverPick').querySelectorAll('button:enabled')];
    const next = (choices.findIndex(b => b.dataset.val === settings.driver) + step + choices.length) % choices.length;
    choices[next]?.click(); return;
  }
  const i = KART_IDS.indexOf(settings.kart);
  settings.kart = KART_IDS[(i + step + KART_IDS.length) % KART_IDS.length];
  if (unlocked('kart',settings.kart)) saveSettings();
  assignKarts(); syncOptions();
}
function syncKartInfo() {
  const id = KARTS[settings.kart] ? settings.kart : 'green', k = KARTS[id];
  $('kartIndex').textContent = `Kart ${KART_IDS.indexOf(id) + 1} of ${KART_IDS.length}`;
  $('kartName').textContent = k.name; $('kartName').style.color = k.color;
  $('kartTag').textContent = k.tag;

  $('kartStats').innerHTML = Object.entries(STAT_NAMES).map(([key, label]) => {
    const v = k.stats[key];
    return `<dt>${label}</dt><dd class="${v === 5 ? 'best' : ''}" aria-label="${label} ${v} out of 5">${'<i class="on"></i>'.repeat(v)}${'<i></i>'.repeat(5 - v)}</dd>`;
  }).join('');

  const lk = UNLOCKS.kart[id];
  $('kartLock').hidden = !lk || lk.ok();
  if (lk && !lk.ok()) $('kartLock').innerHTML = `<span>🔒 ${lk.need}</span>${unlockBar(lk)}`;
  $('furRow').innerHTML = '<span class="label">Lofi\'s fur</span>' + Object.entries(FURS).map(([fid, f]) => {
    const ok = unlocked('fur', fid), need = UNLOCKS.fur[fid] ? UNLOCKS.fur[fid].need : '';
    return `<button type="button" role="radio" data-fur="${fid}" class="${settings.fur === fid ? 'on' : ''} ${ok ? '' : 'locked'}" aria-checked="${settings.fur === fid}" ${ok ? '' : `title="${need}" aria-disabled="true"`}><i style="background:#${f.skin.toString(16).padStart(6, '0')}"></i>${ok ? f.name : '🔒 ' + f.name}</button>`;
  }).join('');
}
$('toKart').addEventListener('click', () => {
  if (!unlocked('kart',settings.kart)) return openCollection('kart','track');
  if (!driverPending()) startRun();
});
$('goOffline').addEventListener('click', () => { if (settings.mode !== 'race' && settings.mode !== 'trial' && settings.mode !== 'cup') settings.mode = 'race'; showMenu('mode'); });
$('goOnline').addEventListener('click', () => showMenu('online'));
document.querySelectorAll('.modeCard').forEach(b => b.addEventListener('click', () => {
  settings.mode = b.dataset.mode; saveSettings(); applyMode(); syncOptions();
  if (settings.mode === 'cup') openCollection('kart','cup'); else showMenu('track');   // the Snow Cup runs all three tracks
}));
$('menuBack').addEventListener('click', () => {
  if (menuNow === 'online' && net.room) netLeave();
  const p = menuParent(menuNow); if (p) showMenu(p);
});
$('furRow').addEventListener('click', e => {
  const b = e.target.closest('[data-fur]'); if (!b) return;
  const fid = b.dataset.fur;
  if (!unlocked('fur', fid)) { $('kartLock').hidden = false; $('kartLock').innerHTML = `<span>🔒 ${FURS[fid].name} fur · ${UNLOCKS.fur[fid].need}</span>${unlockBar(UNLOCKS.fur[fid])}`; return; }
  settings.fur = fid; saveSettings(); assignKarts(); syncOptions();
});
if (!unlocked('kart', settings.kart)) settings.kart = 'green';
if (!unlocked('fur', settings.fur || 'classic') || !FURS[settings.fur]) settings.fur = 'classic';

$('kartPrev').addEventListener('click', () => cycleKart(-1));
$('kartNext').addEventListener('click', () => cycleKart(1));

// The garage shares the racing models' textures. Only fetch a standing pose on demand.
const standing = new Map(), garage = { page: 'kart', from: 'home', saved: settings.kart };
const stories = {
  lofi: 'The mountain local. He knows every bend on Snow Trail and always saves a snowball for the last lap.',
  chilly: 'An ice fisherman with a lead foot. His favourite corner is the one he can take sideways.',
  boulder: 'The strong, silent type. He came down from the peaks for a quiet ride and stayed for the trophies.',
  wally: 'A harbour regular who trades the sea for the slopes every winter. Those whiskers can sense a tailwind.',
  slush: 'A downhill daredevil. The goggles stay on, even when the snow stops.'
};
const kartAtlas = ['green','pink','red','blue','frame','candy','donut','berry','choc','mint'];
function rideArt(el, id) {
  const n = kartAtlas.indexOf(id);
  el.style.backgroundPosition = (n % 5 * 25) + '% ' + (n >= 5 ? 100 : 0) + '%';
  el.hidden = n < 0;
}
function facePosition(id) { return Math.max(0, Object.keys(DRIVERS).indexOf(id)) * 25 + '%'; }
function openCollection(page, from) {
  garage.from = from; garage.page = page; garage.saved = settings.kart;
  showMenu('kart');
}
// from a locked kart straight to the event that unlocks it (in a kart you do have)
function raceToUnlock() {
  const u = UNLOCKS.kart[settings.kart];
  settings.kart = garage.saved; settings.mode = u.mode; saveSettings();
  assignKarts(); applyMode(); syncOptions();
  if (u.mode === 'cup') openCollection('kart', 'cup'); else showMenu('track');
}
function changeCollection(page) {
  if (!unlocked('kart', settings.kart)) { settings.kart = garage.saved; assignKarts(); }
  garage.page = page; syncOptions();
}
function syncGarage() {
  const driver = DRIVERS[settings.driver], kart = KARTS[settings.kart];
  if (!driver || !kart) return;
  const person = garage.page === 'driver';
  $('scrKart').dataset.page = garage.page;
  $('kartTitle').textContent = person ? driver.name : kart.name;
  $('bio').textContent = stories[settings.driver];
  $('switchKart').setAttribute('aria-pressed', String(!person));
  $('switchDriver').setAttribute('aria-pressed', String(person));
  $('pickRide').querySelector('b').textContent = kart.name;
  $('pickRider').querySelector('b').textContent = driver.name;
  rideArt($('pickRide').querySelector('i'), settings.kart);
  $('pickRider').querySelector('i').style.setProperty('--pos',facePosition(settings.driver));
  $('loadout').textContent = driver.name + '  /  ' + kart.name;
  $('scrTrack').classList.toggle('timed',settings.mode === 'trial');
  $('title').textContent = settings.mode === 'trial' ? 'Time trial' : 'Single race';
  if (!startBtn.disabled && !driverPending() && unlocked('kart', settings.kart) && !net.room) {
    if (garage.from !== 'cup') startBtn.textContent = garage.from === 'track' ? 'Done' : 'Select';
  }
  $('toKart').disabled = startBtn.disabled || driverPending();
  $('dailyTab').disabled = !!net.room || startBtn.disabled || driverPending();
  $('toKart').textContent = startBtn.disabled ? 'Loading…' : driverPending() ? 'Loading driver…' : 'Start race';
  $('cupBrief').hidden = garage.from !== 'cup';
}
for (const b of document.querySelectorAll('.kartChips button')) {
  const icon = b.querySelector('i'); icon.removeAttribute('style'); icon.className = 'rideArt';
  rideArt(icon,b.dataset.val);
}
$('pickRide').onclick = () => openCollection('kart', 'home');
$('pickRider').onclick = () => openCollection('driver', 'home');
$('loadout').onclick = () => openCollection('kart', 'track');
$('switchKart').onclick = () => changeCollection('kart');
$('switchDriver').onclick = () => changeCollection('driver');
$('raceTab').onclick = () => $('goOffline').click();
$('garageHome').onclick = () => showMenu('home');
$('dailyTab').onclick = () => showMenu('daily');

const kartView = { id: null, r: null, w: 0, h: 0, angle: 0, idle: 0 };
function loadPose(id) {
  if (standing.has(id)) return;
  standing.set(id, null);
  fetchGLB('stand-' + id + '-model.txt').then(g => {
    standing.set(id, prepareStand(g, DRIVERS[id]));
  }).catch(e => {
    console.warn('Using race pose for ' + id, e);
    standing.set(id, false);
  }).finally(() => { kartView.id = null; });
}
function previewObject(src, person) {
  const root = src.clone(true);
  if (!person) {
    const pilot = root.getObjectByName('Lofi');
    if (pilot) pilot.parent.remove(pilot);
  } else if (settings.driver === 'lofi') dressLofi(root, settings.fur);
  const bounds = new THREE.Box3().setFromObject(root);
  const size = bounds.getSize(new THREE.Vector3());
  const frame = new THREE.Group(), pivot = new THREE.Group();
  root.position.sub(bounds.getCenter(new THREE.Vector3()));
  root.position.y += size.y / 2;
  pivot.add(root); frame.add(pivot);
  const shadow = addContact(frame);
  shadow.scale.set(size.x * .5, 1, (person ? size.x * .32 : size.z * .35));
  shadow.position.y = .002;
  const inner = addContact(frame);
  inner.scale.set(size.x * .35, 1, (person ? size.x * .22 : size.z * .26));
  inner.position.y = .003;
  return { frame, pivot, size, person };
}
function renderKartView(dt) {
  const kv = kartView, home = !$('scrHome').hidden, cv = $('kartView');
  if ($('menu').hidden || (!home && $('scrKart').hidden)) return;
  const w = cv.clientWidth, h = cv.clientHeight;
  if (!w || !h) return;
  if (!kv.r) {
    kv.r = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true });
    kv.r.outputEncoding = THREE.sRGBEncoding;
    kv.scene = new THREE.Scene();
    kv.scene.add(new THREE.HemisphereLight(0xeef6ff, 0x879acc, 0.78));
    const key = new THREE.DirectionalLight(0xfff3e1, .94); key.position.set(4, 8, 6); kv.scene.add(key);
    const rim = new THREE.DirectionalLight(0xbee3ff, .53); rim.position.set(-5, 4, -6); kv.scene.add(rim);
    kv.cam = new THREE.OrthographicCamera(-10,10,5,-5,.1,100);
    kv.cam.position.set(0,5.8,20); kv.cam.lookAt(0,0,0);
    cv.addEventListener('pointerdown',e => {
      cv.setPointerCapture(e.pointerId); kv.drag = e.clientX; kv.idle = 0;
    });
    cv.addEventListener('pointermove',e => {
      if (!cv.hasPointerCapture(e.pointerId)) return;
      kv.angle += (e.clientX - kv.drag) * 8 / h; kv.drag = e.clientX;
    });
  }
  const ratio = density(w,h,true), span = 10 * w / h;
  if (w !== kv.w || h !== kv.h || ratio !== kv.r.getPixelRatio()) {
    kv.w = w; kv.h = h; kv.r.setDrawingBufferSize(w,h,ratio);
    kv.cam.left = -span/2; kv.cam.right = span/2; kv.cam.updateProjectionMatrix();
    kv.id = null;
  }
  const driver = settings.driver, kart = settings.kart, page = home ? 'both' : garage.page;
  if (page !== 'kart') loadPose(driver);
  const pilot = standing.get(driver) === false ? driverModels.get(driver) : standing.get(driver);
  const ride = kartKit && kartKit[kart];
  const key = [page,kart,driver,settings.fur,!!pilot,!!ride].join('/');
  if (kv.id !== key) {
    for (const m of kv.objects || []) kv.scene.remove(m.frame);
    kv.objects = []; kv.angle = 0; kv.id = key; kv.redraw = true; kv.idle = 0;
    if (page !== 'driver' && ride) kv.objects.push(previewObject(ride,false));
    if (page !== 'kart' && pilot) kv.objects.push(previewObject(pilot,true));
    for (const m of kv.objects) {
      const {frame, size, person} = m;
      const target = person ? (home ? 5.1 : 4.88) : (home ? 3.55 : 3.9);
      const width = person ? size.x : Math.hypot(size.x, size.z);
      const scale = Math.min(target / size.y, span * (person ? .25 : home ? .39 : .43) / width);
      frame.scale.setScalar(scale);
      frame.position.set(span * (home ? (person ? .143 : -.113) : person ? -.213 : .212), home ? (person ? -2.48 : -2.04) : (person ? -2.48 : -1.18), 0);
      kv.scene.add(frame);
    }
    $('kartLoading').hidden = kv.objects.length === (home ? 2 : 1);
  }
  kv.idle += dt;
  if (!kv.redraw && (kv.idle < 1/30 || (reduceMotion && kv.lastAngle === kv.angle))) return;
  kv.lastAngle = kv.angle;
  kv.redraw = false;
  kv.idle = 0;
  const t = reduceMotion ? 0 : performance.now() / 1000;
  for (const {pivot,person} of kv.objects) {
    pivot.rotation.y = kv.angle + (person ? -.24 + Math.sin(t*.74)*.075 : -.69 + Math.sin(t*.51)*.095);
  }
  kv.r.render(kv.scene, kv.cam);
}

function medalFor(id, lap) {
  const [g, sv, b] = TRACKS[id].medals;
  return lap <= g ? 'gold' : lap <= sv ? 'silver' : lap <= b ? 'bronze' : null;
}
function refreshMedals() {
  document.querySelectorAll('[data-medals]').forEach(el => {
    const id = el.dataset.medals, got = progress.medals[id], m = TRACKS[id].medals;
    el.innerHTML = ['gold', 'silver', 'bronze'].map((k, n) =>
      `<span class="${got === k ? 'got' : ''}"><i class="medal ${k}">${got === k ? '✓' : k[0].toUpperCase()}</i>${fmt(m[n]).replace(/^0:/, '')}</span>`).join('') + '<span>lap times · Time Trial</span>';
  });
}

