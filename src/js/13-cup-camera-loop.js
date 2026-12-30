// ---------- Snow Cup: three races, points for each finish ----------
const CUP_TRACKS = ['snow', 'bridge', 'circuit'], CUP_POINTS = [10, 7, 5, 3];
let cup = null;   // { round, pts: {name: n}, scored: [], races: [], rec: [], ticket }
const CUP_HZ = 10;   // positions a second in the replays that prove a cup win (server/cup.mjs)
async function startCupRace() {
  if (!cup) cup = { round: 0, pts: Object.fromEntries(karts.map(k => [k.name, 0])), scored: [], races: [], rec: [], ticket: cupTicket() };
  const id = CUP_TRACKS[cup.round];
  if (currentTrack !== id) {
    startBtn.disabled = true; startBtn.textContent = 'Loading track…'; $('again').disabled = true;
    try { await selectTrack(id); } finally { startBtn.disabled = false; $('again').disabled = false; }
  }
  startRun();
  cup.rec = [];
  flash(`CUP RACE ${cup.round + 1}/3<small>${TRACKS[id].name}</small>`, 2);
}
function scoreCupRace() {
  if (!cup || cup.scored[cup.round]) return;
  cup.scored[cup.round] = true;
  standings().forEach((k, n) => { cup.pts[k.name] += CUP_POINTS[n] || 0; });
  cup.races[cup.round] = { track: CUP_TRACKS[cup.round], ms: Math.round(car.finish * 1000), place: standings().indexOf(car) + 1, s: cup.rec };
}

function startRun() {
  if (startBtn.disabled) return;
  if (!unlocked('kart', settings.kart) && !state.daily) return;
  if (askSteering()) return;
  stuckT = 0; $('toTrack').hidden = true;
  initAudio();
  $('menu').hidden = true; $('results').hidden = true;
  document.body.classList.remove('inMenu'); document.body.classList.add('racing');
  enterFullscreen();
  if (activeSteering === 'tilt') centreTilt();
  car.ai = null;
  applyMode();
  gridUp(true);
  clearMarks();
  state.newMedal = null; for (const c of ais) c.ai.wasAhead = null;
  state.prevBest = state.best; state.ghostTime = settings.mode === 'trial' && ghost.data ? ghost.data.time : null;
  audio.song = ((audio.song || 0) + 1) % SONGS.length;   // a new loop each race
  changeMusic(null, 0.3);
  state.paused = false; $('pauseMenu').hidden = true;
  document.body.classList.toggle('online', !!net.racing);
  tutStart();
  camInit = false;
  state.mode = 'count'; state.count = reduceMotion ? 3.2 : 5.05; state.now = 0; state.lapStart = 0; state.lastLaps = []; state.laps = []; state.order = []; state.resultsAt = null;
  state.revAt = null; state.beeped = 4; audio.musicRate = 1; slowmo = 0; wrongT = 0;
  ghost.rec = []; ghost.recT = 0; ghost.cut = false; lapSave.shown = null;
  renderer.domElement.focus?.();
}
$('start').addEventListener('click', () => {
  if (driverPending()) return;
  if (!unlocked('kart', settings.kart)) { if (!net.room) raceToUnlock(); return; }
  if (!net.room && garage.from !== 'cup') return showMenu(garage.from);
  if (net.room) {   // online: the kart screen just sets your kart, then back to the lobby
    if (!unlocked('kart', settings.kart)) return;
    netSend({ t: 'set', kart: settings.kart, driver: settings.driver, fur: settings.fur }); return showMenu('online');
  }
  if (settings.mode === 'cup') { cup = null; startCupRace(); } else startRun();
});
$('again').addEventListener('click', () => {
  if (state.daily) return startDaily();
  if (net.room) {   // rematch: back to the lobby, already marked ready
    netRetire(); netEndRace(); showMenu('online');
    if (net.room.host !== net.you) netSend({ t: 'set', ready: true });
    return;
  }
  if (settings.mode !== 'cup') return startRun();
  if (cup && cup.round < CUP_TRACKS.length - 1) { cup.round++; startCupRace(); }
  else { cup = null; startCupRace(); }
});
// the unlock you're closest to, from what this kind of race can earn
function nextGoal() {
  const mode = settings.mode, all = [];
  for (const [kind, names] of [['kart', KARTS], ['fur', FURS]]) for (const [id, u] of Object.entries(UNLOCKS[kind]))
    if (!u.ok() && u.mode === mode && (kind === 'fur' || KART_IDS.includes(id))) all.push({ u, name: names[id].name + (kind === 'fur' ? ' fur' : '') });
  return all.sort((a, b) => b.u.at() / b.u.of - a.u.at() / a.u.of || a.u.of - b.u.of)[0];
}
const stillRacing = c => `Lap ${Math.min(c.lap, LAPS)} · ${Math.round(clamp(total(c) / (S * LAPS), 0, .99) * 100)}%`;
function updateStillRacing() {   // the others keep driving behind the results card
  document.querySelectorAll('#resList [data-racing]').forEach(el => { const c = karts[+el.dataset.racing]; if (c.finish == null) setHudText(el, c.out ? 'Left' : stillRacing(c)); });
}
$('nextBtn').addEventListener('click', async () => {
  const id = CUP_TRACKS[(CUP_TRACKS.indexOf(currentTrack) + 1) % CUP_TRACKS.length], b = $('nextBtn');
  if (startBtn.disabled) return;
  b.disabled = startBtn.disabled = true; b.textContent = 'Loading…';
  try { await selectTrack(id); startBtn.disabled = b.disabled = false; startRun(); }
  catch (e) { console.warn('Track failed to load', e); startBtn.disabled = b.disabled = false; b.textContent = 'Could not load. Try again'; }
});
function renderResults() {
  const extra = [];
  const fresh = newUnlocks();
  if (fresh.length) { play('unlock'); }
  for (const k of fresh) {
    const [kind, id] = k.split(':');
    extra.push(`<div class="unlock">🔓 New ${kind === 'kart' ? 'kart' : 'fur colour'} unlocked: <b>${kind === 'kart' ? KARTS[id].name : FURS[id].name}</b></div>`);
  }
  $('again').textContent = 'Race again'; $('homeBtn').textContent = 'Menu';
  $('menuBtn').hidden = settings.mode === 'cup' || !!net.room || !!state.daily;
  if (net.room) { $('again').textContent = 'Rematch'; $('homeBtn').textContent = 'Leave room'; }
  if (settings.mode === 'cup' && cup) {
    scoreCupRace();
    const done = cup.round === CUP_TRACKS.length - 1;
    const table = Object.entries(cup.pts).sort((a, b) => b[1] - a[1]);
    const myPlace = table.findIndex(([n]) => n === car.name) + 1;
    if (done && !cup.recorded) {
      cup.recorded = true;
      if (myPlace === 1) { progress.cups++; chainCup(cup); }
      if (myPlace <= 3) progress.cupPodiums++;
      saveProgress();
      for (const k of newUnlocks()) { const [kind, id] = k.split(':'); extra.push(`<div class="unlock">🔓 New ${kind === 'kart' ? 'kart' : 'fur colour'} unlocked: <b>${kind === 'kart' ? KARTS[id].name : FURS[id].name}</b></div>`); play('unlock'); }
    }
    if (done) extra.unshift(`<div class="trophy">${myPlace === 1 ? '🏆' : myPlace === 2 ? '🥈' : myPlace === 3 ? '🥉' : '❄️'}</div>`);
    extra.push(`<h2>${done ? 'Snow Cup final standings' : `Snow Cup after race ${cup.round + 1} of 3`}</h2><ol class="standings">` + table.map(([n, p], k) => {
      const kk = karts.find(x => x.name === n);
      return `<li class="${n === car.name ? 'me' : ''}"><span class="p">${ord(k + 1)}</span><span class="dot" style="background:${kk.color}"></span><span>${n}</span><span class="t">${p} pts</span></li>`;
    }).join('') + '</ol>');
    $('again').textContent = done ? 'New Snow Cup' : `Next race: ${TRACKS[CUP_TRACKS[cup.round + 1]].name} →`;
    $('homeBtn').textContent = done ? 'Menu' : 'Quit cup';
  }
  // what improved this race
  if (state.best && (state.prevBest == null || state.best < state.prevBest - 0.0005))
    extra.unshift(`<div class="unlock">⚡ ${state.prevBest == null ? 'First best lap here: ' + fmt(state.best) : 'New best lap: ' + fmt(state.best) + ' (−' + (state.prevBest - state.best).toFixed(2) + ' s)'}</div>`);
  if (state.ghostTime && state.laps.length && Math.min(...state.laps) < state.ghostTime)
    extra.unshift(`<div class="unlock">👻 Ghost beaten by ${(state.ghostTime - Math.min(...state.laps)).toFixed(2)} s</div>`);
  if (state.daily) extra.unshift(`<div class="unlock">❄️ Daily challenge · ${TRACKS[state.daily.track].name} · ${DAILY_CONDS[state.daily.cond].label}</div>`);
  if (settings.mode === 'trial' && state.newMedal) extra.unshift(`<div class="unlock">🏅 ${state.newMedal[0].toUpperCase() + state.newMedal.slice(1)} medal on ${TRACKS[currentTrack].name}!</div>`);
  const plain = settings.mode !== 'cup' && !net.room && !state.daily;
  $('nextBtn').hidden = !plain;
  if (plain) $('nextBtn').textContent = 'Next: ' + TRACKS[CUP_TRACKS[(CUP_TRACKS.indexOf(currentTrack) + 1) % CUP_TRACKS.length]].name;
  if (settings.mode !== 'cup') {
    const chips = [], goal = plain && nextGoal();
    if (state.laps.length && !(state.best && (state.prevBest == null || state.best < state.prevBest - 0.0005))) chips.push(`<span>⏱ Best lap <b>${fmt(Math.min(...state.laps))}</b></span>`);
    if (goal) chips.push(`<span>🔒 ${goal.name}: ${goal.u.need.toLowerCase()} ${unlockBar(goal.u)}</span>`);
    if (chips.length) extra.push(`<div class="resChips">${chips.join('')}</div>`);
  }
  $('resExtra').innerHTML = extra.join('');
  {   // 3 stars for a win (or gold), 2 for second (silver), 1 for third (bronze)
    let n = 0;
    if (settings.mode === 'trial') { const m = state.laps.length ? medalFor(currentTrack, Math.min(...state.laps)) : null; n = m === 'gold' ? 3 : m === 'silver' ? 2 : m === 'bronze' ? 1 : 0; }
    else { const pl = standings().indexOf(car) + 1; n = pl > 0 && pl <= 3 ? 4 - pl : 0; }
    $('resStars').innerHTML = [0, 1, 2].map(i => `<i class="${i < n ? 'on' : ''}" style="--d:${(0.15 + i * 0.22).toFixed(2)}s"></i>`).join('');
  }
  if (settings.mode === 'trial') {   // lap list, best lap highlighted
    const best = Math.min(...state.laps);
    $('resTitle').textContent = 'Time trial ' + fmt(car.finish || 0);
    $('resList').innerHTML = state.laps.map((t, k) =>
      `<li class="${t === best ? 'me' : ''}"><span class="p">L${k + 1}</span><span class="dot" style="background:${t === best ? '#ffc53d' : '#7cc4e8'}"></span>` +
      `<span>${t === best ? 'Best lap' : 'Lap ' + (k + 1)}</span><span class="t">${fmt(t)}</span></li>`).join('') +
      `<li><span class="p">G</span><span class="dot" style="background:#9fd8ff"></span><span>Ghost on this track</span><span class="t">${ghost.data ? fmt(ghost.data.time) : '—'}</span></li>`;
    return;
  }
  const list = standings();
  const place = list.indexOf(car) + 1;
  $('resTitle').textContent = (settings.mode === 'cup' && cup ? `Race ${cup.round + 1}: ` : '') + (place === 1 ? 'You won!' : `You finished ${ord(place)}`);
  $('resList').innerHTML = list.map((c, k) =>
    `<li class="${c === car ? 'me' : ''}"><span class="p">${ord(k + 1)}</span><i class="pinFace" style="${pinStyle(c)}"></i>` +
    `<span>${c.name}</span><span class="t" ${c.finish == null ? `data-racing="${karts.indexOf(c)}"` : ''}>${c.finish != null ? fmt(c.finish) : stillRacing(c)}</span></li>`).join('');
}
// a share card: an image of the result, shared with the phone's share sheet (or downloaded, with a ready-made post)
async function shareResult() {
  const W = 1200, H = 630, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const bg = g.createLinearGradient(0, 0, W, H); bg.addColorStop(0, '#0f2233'); bg.addColorStop(1, '#1d4f7a'); g.fillStyle = bg; g.fillRect(0, 0, W, H);
  g.fillStyle = 'rgba(255,255,255,.06)'; for (let i = 0; i < 120; i++) { g.beginPath(); g.arc((i * 97) % W, (i * 53) % H, 2 + (i % 4), 0, TAU); g.fill(); }
  const trial = settings.mode === 'trial', place = standings().indexOf(car) + 1;
  const big = trial ? fmt(Math.min(...(state.laps.length ? state.laps : [car.finish || 0]))) : ord(place);
  try { await document.fonts.load('80px Bungee'); } catch (e) {}
  g.fillStyle = '#7cc4e8'; g.font = '40px Bungee, Impact, sans-serif'; g.fillText('LOFI RALLY', 60, 92);
  g.fillStyle = '#ffc53d'; g.font = '170px Bungee, Impact, sans-serif'; g.fillText(big, 56, 300);
  g.fillStyle = '#f2f7fb'; g.font = '800 44px Rubik, system-ui, sans-serif';
  g.fillText(`${state.daily ? 'Daily challenge · ' : ''}${TRACKS[currentTrack].name} · ${trial ? 'best lap' : 'place'}`, 60, 380);
  g.font = '600 34px Rubik, system-ui, sans-serif'; g.fillStyle = '#d6e6f2';
  g.fillText(`${myName()} · ${(KARTS[settings.kart] || KARTS.green).name}${state.best ? ' · best lap ' + fmt(state.best) : ''}`, 60, 440);
  g.fillStyle = '#7cc4e8'; g.font = '600 30px Rubik, system-ui, sans-serif'; g.fillText(location.host || 'lofi-snow-rally', 60, 560);
  g.fillStyle = '#a9c2d6'; g.font = '26px Rubik, system-ui, sans-serif'; g.fillText('Race me on Sui ❄️', 60, 600);
  const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
  const text = `${trial ? 'Lap of ' + big : 'Finished ' + big} on ${TRACKS[currentTrack].name} in Lofi Rally ❄️🏎️`, url = location.origin;
  const file = new File([blob], 'lofi-snow-rally.png', { type: 'image/png' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file], text, url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'lofi-snow-rally.png'; a.click();
  window.open('https://x.com/intent/post?text=' + encodeURIComponent(text) + '&url=' + encodeURIComponent(url), '_blank', 'noopener');
}
$('shareBtn').addEventListener('click', shareResult);
function showResults() { renderResults(); renderLapSave(); if (lapSave.shown && toast.el) toast.el.style.opacity = '0'; $('results').hidden = false; document.body.classList.remove('racing'); resetControls(); $('again').focus(); }
function leaveResults(screen) {
  clearDaily();
  if (net.room) netLeave();
  cup = null;
  showMenu(screen);
  state.mode = 'menu'; car.ai = null; gridUp(); camInit = false;
}
$('menuBtn').addEventListener('click', () => leaveResults('track'));
$('homeBtn').addEventListener('click', () => leaveResults('home'));

// ---------- camera / visuals ----------
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), tmp = new THREE.Vector3(), tmpQ = new THREE.Quaternion();
let camInit = false;
function poseKart(c, dt, time) {
  const { group, body: b } = c.vis;
  // up: instantly (tyres never sink into a climb or a kerb); down: a quick settle, like suspension
  c.yVis = c.yVis == null || Math.abs(c.y - c.yVis) > 3 || c.y > c.yVis || c.air ? c.y : c.yVis + (c.y - c.yVis) * Math.min(1, dt * 20);
  group.position.set(c.x, c.yVis, c.z);
  group.rotation.y = c.h + (c.spin > 0 ? c.spinAng : 0);
  group.rotation.x += (-c.pitch - group.rotation.x) * Math.min(1, dt * 16);
  group.rotation.z += ((c.roll || 0) - group.rotation.z) * Math.min(1, dt * 16);
  const lean = clamp(-c.vl * 0.014, -0.13, 0.13);
  b.rotation.z += (lean - b.rotation.z) * Math.min(1, dt * 8);
  // the lean pivots on the low-side tyres, so lift the body by what the lean would push them under the ground
  const halfTrack = c.rig ? (c.rig.halfTrack || (c.rig.halfTrack = Math.max(0.6, ...c.rig.wheels.map(w => Math.abs(w.obj.position.x) + 0.1)))) : 0.9;
  b.rotation.y = c.air && c.trick ? Math.min(1, c.trickT / 0.42) ** 0.8 * TAU : 0;   // trick: a full spin in the air
  b.position.y = Math.abs(Math.sin(b.rotation.z)) * halfTrack + Math.sin(c.hop * Math.PI) * 0.5
    + (c.powder ? Math.abs(Math.sin(time * 18 + c.x)) * 0.04 * clamp(Math.abs(c.vf) / 10, 0, 1) : 0);
  c.vis.contact.visible = !c.air;
  c.vis.contact.position.y = 0.035 + (c.sink || 0);
  c.steerVis += (c.steer - c.steerVis) * Math.min(1, dt * 6);
  const rig = c.rig;
  if (!rig) return;
  if (rig.head) {
    rig.head.rotation.y = -c.steerVis * 0.35 + (state.mode === 'menu' ? Math.sin(time * 0.7 + c.x) * 0.25 : 0);
    rig.head.rotation.x = Math.sin(time * 9) * 0.03 * clamp(Math.abs(c.vf) / 20, 0, 1);
  }
  if (rig.driver) {
    const speed = reduceMotion ? 0 : clamp(Math.abs(c.vf) / 34, 0, 1);
    rig.pump += ((c.boost > 0 ? 1 : 0) - rig.pump) * Math.min(1, dt * 10);
    const k = rig.pump, turn = c.steerVis;
    rig.left.rotation.x = 0.095 * turn;
    rig.arm.rotation.x = -0.095 * turn * (1 - k) - k * (rig.driver.pump + speed * 0.06 * Math.sin(time * 17));
    rig.arm.rotation.z = 0.96 * k;
    if (rig.tailA && rig.tailB) {
      const lift = speed * 0.06 + k * 0.08;
      rig.tailA.rotation.x = lift + speed * 0.06 * Math.sin(time * 11);
      rig.tailB.rotation.x = lift + speed * 0.06 * Math.sin(time * 11 - 1.15);
      rig.tailA.rotation.y = rig.tailB.rotation.y = -0.15 * turn * speed;
    }
    if (rig.pom) {
      rig.pom.rotation.x = speed * 0.14 * Math.sin(time * 10) - 0.33 * k;
      rig.pom.rotation.z = 0.23 * turn;
    }
    if (rig.flapL && rig.flapR) {
      const wind = speed * (0.12 + 0.08 * Math.sin(time * 12)) + 0.22 * k;
      rig.flapL.rotation.x = rig.flapR.rotation.x = wind;
      rig.flapL.rotation.z = wind * 0.63 + 0.115 * turn;
      rig.flapR.rotation.z = -wind * 0.63 + 0.115 * turn;
    }
  } else if (rig.arm) {  // fist pump while boosting
    rig.pump += ((c.boost > 0 ? 1 : 0) - rig.pump) * Math.min(1, dt * 10);
    const k = rig.pump;
    rig.arm.rotation.x = -2.5 * k + Math.sin(time * 18) * 0.12 * k;
    rig.arm.rotation.z = -0.35 * k;
  }
  // Tyres roll with the kart. The true rate (over a radian per frame at race speed) makes patterned tyres strobe and look
  // frozen or backwards (the wagon-wheel effect), so each frame turns them at most 0.3 rad: always visibly rolling forward.
  rig.spin += c.vf * dt;
  for (const w of rig.wheels) {
    w.ang = (w.ang || 0) + clamp(c.vf * dt / w.r, -0.3, 0.3);
    w.obj.rotation.x = w.ang;
    w.obj.rotation.y = w.front ? -c.steerVis * 0.45 : 0;
  }
  if (rig.steer) rig.steer.quaternion.copy(rig.steerRest).multiply(tmpQ.setFromAxisAngle(rig.steerAxis, -c.steerVis * 1.6));
}
function updateVisuals(dt, time) {
  for (const c of karts) { if (!c.out) { poseKart(c, dt, time); if (!c.air) layMarks(c); } }
  // name tags fade out when a rival is right next to the camera (and far away)
  for (const c of ais) {
    const tag = c.vis.tag; if (!tag) continue;
    const d = camera.position.distanceTo(c.vis.group.position);
    tag.material.opacity = clamp((d - 6) / 7, 0, 1) * clamp((120 - d) / 30, 0, 1);
    tag.visible = tag.material.opacity > 0.02;
  }
  // a kick of the camera whenever Lofi gets a fresh boost
  if (car.boost > lastCarBoost + 0.2 && !reduceMotion) camKick = 1;
  lastCarBoost = car.boost;
  camKick = Math.max(0, camKick - dt * 2.5);
  // sparks
  for (let i = 0; i < SPARKS; i++) {
    if (sparks.life[i] <= 0) continue;
    sparks.life[i] -= dt;
    const b = i * 3;
    sparks.vel[b + 1] -= 12 * dt;
    sparks.pos[b] += sparks.vel[b] * dt; sparks.pos[b + 1] += sparks.vel[b + 1] * dt; sparks.pos[b + 2] += sparks.vel[b + 2] * dt;
    if (sparks.life[i] <= 0) sparks.pos[b + 1] = -1000;
  }
  sparkGeo.attributes.position.needsUpdate = true; sparkGeo.attributes.color.needsUpdate = true;
  // whiteout overlay when a blizzard hits you
  const wo = $('whiteout'); if (wo) wo.style.opacity = car.blind > 0 ? String(clamp(car.blind / 0.6, 0, 1) * 0.92) : '0';
  // ghost: replay the stored best lap against the current lap clock (time trial only)
  const showGhost = settings.mode === 'trial' && ghost.data && (state.mode === 'race' || state.mode === 'count') && car.finish == null;
  ghost.group.visible = false;
  if (showGhost) {
    const s = ghost.data.s, t = state.mode === 'race' ? state.now - state.lapStart : 0;
    let k = Math.min(s.length - 2, Math.max(0, Math.floor(t * 20)));
    if (t * 20 < s.length - 1) {
      const a = s[k], b = s[k + 1], u = clamp(t * 20 - k, 0, 1);
      let dh = b[4] - a[4]; while (dh > Math.PI) dh -= TAU; while (dh < -Math.PI) dh += TAU;
      ghost.group.position.set(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u);
      ghost.group.rotation.y = a[4] + dh * u;
      ghost.group.visible = Math.hypot(ghost.group.position.x - car.x, ghost.group.position.z - car.z) > 1.5;
    }
  }
  yeti.rotation.z = -body.rotation.z * 0.6;
  yeti.userData.tail.rotation.x = 0.5 + clamp(Math.abs(car.vf) / 36, 0, 1) * 0.9 + Math.sin(time * 14) * 0.1;

  const fx = Math.sin(car.h), fz = Math.cos(car.h);
  const spd = Math.hypot(car.vx, car.vz);
  let dx = fx, dz = fz;
  if (spd > 3) { dx = fx * 0.7 + car.vx / spd * 0.3; dz = fz * 0.7 + car.vz / spd * 0.3; const l = Math.hypot(dx, dz); dx /= l; dz /= l; }
  const CAM = { close: [-1.6, -0.5], normal: [0, 0], far: [2.8, 1.0] }[settings.cam] || [0, 0];
  const portrait = clamp((1 - camera.aspect) * 2, 0, 1);
  const launch = !reduceMotion && state.mode === 'count' ? clamp((state.count - .15) / 2.65, 0, 1) : 0;
  const dist = 6.35 + CAM[0] + 1.45 * portrait - launch * (settings.cam === 'close' ? .25 : 1.5) + clamp(spd / 36, 0, 1) * 1.2 + camKick * 1.4;
  const cy = car.yVis || 0;
  tmp.set(car.x - dx * dist, cy + 3.05 - launch * .47 + CAM[1] + clamp(spd / 36, 0, 1) * 0.5, car.z - dz * dist);
  const lookBack = (state.mode === 'race' || state.mode === 'count') && (keys.KeyQ || keys.KeyC || touch.look);
  if (lookBack) tmp.set(car.x + fx * 7, cy + 3.4, car.z + fz * 7);   // a quick look behind
  if (!camInit || state.mode === 'menu') {
    if (state.mode === 'menu') {
      const a = car.h + Math.sin(time * 0.35) * 0.75;   // swing back and forth in front of Lofi
      tmp.set(car.x + Math.sin(a) * 8, cy + 3.0, car.z + Math.cos(a) * 8);
    }
    camPos.copy(tmp); camInit = true;
  } else if (lookBack || camera.userData.wasBack) { camPos.copy(tmp); } else camPos.lerp(tmp, 1 - Math.exp(-6 * dt));
  camera.userData.wasBack = lookBack;
  camera.position.copy(camPos);
  if (shake > 0 && !reduceMotion) {   // impacts shake the camera briefly
    camera.position.x += (Math.random() - 0.5) * shake; camera.position.y += (Math.random() - 0.5) * shake * 0.6; camera.position.z += (Math.random() - 0.5) * shake;
  }
  shake = Math.max(0, shake - dt * 2.2);
  camLook.set(car.x + fx * 7, cy + 2.04, car.z + fz * 7);
  if (lookBack) camLook.set(car.x - fx * 12, cy + 1.2, car.z - fz * 12);
  if (state.mode === 'menu') {
    const wide = innerWidth >= 900;
    camLook.set(car.x, cy + (wide ? 1.6 : 0.6), car.z);
    if (wide) { // put Lofi to the right of the menu card
      const right = tmp.subVectors(camLook, camPos).cross(camera.up).normalize();
      camLook.addScaledVector(right, -3.0);
    }
  }
  // The starting grid stays live underneath the short course reveal.
  if (!reduceMotion && state.mode === 'count' && state.count > 3.25 && !lookBack) {
    const t = clamp((state.count - 3.25) / 1.8, 0, 1), ease = t*t*(3-2*t);
    camera.position.addScaledVector(tmp.set(5.6*fz-7*fx,7.5,-5.6*fx-7*fz),ease);
    camLook.y += ease*.8;
  }
  camera.lookAt(camLook);
  const fov = 65 - launch * 4 + 12 * portrait + (car.boost > 0 ? 10 : 0) + clamp(spd / 36, 0, 1) * 4 + camKick * 8 + (car.slip > 0 ? 4 : 0);
  camera.fov += (fov - camera.fov) * Math.min(1, dt * 4); camera.updateProjectionMatrix();

  followSun(car.x, cy, car.z);
  cullForest();

  // spray
  for (let i = 0; i < SPRAY; i++) {
    if (spray.life[i] <= 0) continue;
    spray.life[i] -= dt;
    const b = i * 3;
    spray.vel[b + 1] -= 14 * dt;
    spray.pos[b] += spray.vel[b] * dt; spray.pos[b + 1] += spray.vel[b + 1] * dt; spray.pos[b + 2] += spray.vel[b + 2] * dt;
    if (spray.life[i] <= 0) { spray.life[i] = 0; spray.pos[b + 1] = -1000; }
  }
  sprayGeo.attributes.position.needsUpdate = true;

  // snowfall follows the camera
  for (let i = 0; i < FLAKES; i++) {
    const b = i * 3;
    flakePos[b + 1] -= flakeSpd[i] * dt;
    flakePos[b] += Math.sin(time + i) * 0.3 * dt;
    if (flakePos[b + 1] < 0) flakePos[b + 1] += 50;
  }
  flakes.position.set(camPos.x, camPos.y - 10, camPos.z);
  if (FLAKES) flakeGeo.attributes.position.needsUpdate = true;
}

// ---------- loop ----------
let last = performance.now(), time = 0;
function frame(now) {
  if ((window.devicePixelRatio || 1) !== screenDensity) resize();
  const realDt = clamp((now - last) / 1000, 0, 0.05); last = Math.max(last, now);
  if (rotationBlocked() && !net.racing) {
    // This also covers a solo race that finishes loading after the device turned.
    if (!state.paused && $('results').hidden && (state.mode === 'count' || state.mode === 'race')) togglePause(true);
    resetTiming(); requestAnimationFrame(frame); return;
  }
  if (state.mode === 'menu' || !S || !WL.length) {
    // The full-screen garage covers the course. Avoid rendering both scenes.
    updateAudio();   // the engine stops when you leave a race
    renderKartView(realDt); requestAnimationFrame(frame); return;
  }
  if (state.paused || net.lost) { resetTiming(); renderer.render(scene, camera); requestAnimationFrame(frame); return; }
  // slow motion for a beat after you cross the finish line
  const dt = slowmo > 0 ? realDt * 0.35 : realDt;
  if (slowmo > 0) slowmo = Math.max(0, slowmo - realDt);
  time += dt;
  const noInput = { throttle: 0, brake: 0, steer: 0, drift: false };
  if (state.mode === 'count') {
    const before = Math.ceil(state.count);
    state.count -= dt;
    if (net.racing && net.startAt) state.count = (net.startAt - serverNow()) / 1000;   // online: everyone's GO is the same moment
    const after = Math.ceil(state.count);
    // start-line boost: first press the gas while "1" is showing; pressing earlier bogs the engine down
    if (state.count <= 3.2 && state.revAt == null && gasHeld()) state.revAt = state.count;
    if (state.count <= 0) {
      state.mode = 'race'; state.lapStart = 0;
      state.now = net.racing && net.startAt ? Math.max(0, (serverNow() - net.startAt) / 1000) : 0;   // online: one clock for everyone
      flash('GO!', 0.8); play('go');
      if (state.revAt != null && state.revAt <= 1.0) { car.boost = 1.3; flash('ROCKET START!', 1, true); play('rocket'); shake = 0.2; }
      else if (state.revAt != null && state.revAt > 1.0) { car.stall = 0.9; flash('TOO EARLY!', 0.9, true); play('stall'); }
      for (const c of ais) if (!c.out && Math.random() < DIFF[settings.diff].rocket) c.boost = 1.0;
    } else if (after !== before || !hud.msg.innerHTML) {
      flash(after > 3 ? '' : String(after), 1);
      if (after !== before && after < state.beeped) { state.beeped = after; play('beep'); }
    }
  }
  const racing = state.mode === 'race';
  if (racing) {
    state.now += dt;
    for (const c of ais) if (!c.out && !c.net) aiTick(c, dt);
    if (state.resultsAt != null && state.now >= state.resultsAt) { state.resultsAt = null; showResults(); }
    if (car.finish == null) {
      // wrong-way warning when you're driving against the track direction for more than a second
      const tdot = Math.sin(car.h) * T[car.idx].x + Math.cos(car.h) * T[car.idx].z;
      wrongT = tdot < -0.4 && Math.abs(car.vf) > 3 ? wrongT + dt : 0;
      if (wrongT > 1.0) { flash('WRONG WAY', 0.25, true); if (Math.floor(wrongT * 2) !== Math.floor((wrongT - dt) * 2)) play('wrong'); }
      // your drive at 20 samples per second: the time trial ghost, and the proof of a lap for the leaderboard
      {
        ghost.recT += dt;
        while (ghost.rec.length < (state.now - state.lapStart) * 20 && ghost.rec.length < 6000)
          ghost.rec.push([+car.x.toFixed(2), +(car.yVis || car.y).toFixed(2), +car.z.toFixed(2), 0, +car.h.toFixed(3)]);
      }
      if (settings.mode === 'cup' && cup)
        while (cup.rec.length < state.now * CUP_HZ && cup.rec.length < 9000) cup.rec.push([+car.x.toFixed(1), +car.z.toFixed(1)]);
    }
  }
  if (net.racing) netApply(realDt);   // other players' karts (and the host's rivals) from their latest states
  const steps = 2, h = dt / steps;
  for (let s = 0; s < steps; s++) {
    for (const c of karts) if (!c.out && !c.net) physics(c, h, !racing ? noInput : c.ai ? aiInput(c, h) : readInput(h));
    kartCollisions();
  }
  if (net.racing) netTick(realDt);
  updateItems(dt, time);
  updateVisuals(dt, time);
  updateAudio(realDt);
  if (state.mode !== 'menu') updateHud(realDt);
  updateChat(realDt);
  sampleFrame(now, state.mode === 'race');
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
startBtn.disabled = true; startBtn.textContent = 'Loading…';
syncOptions();
