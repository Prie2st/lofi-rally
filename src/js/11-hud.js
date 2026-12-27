// ---------- HUD ----------
const $ = id => document.getElementById(id);
const API = ((document.querySelector('meta[name="lofi-api"]') || {}).content || '').replace(/\/$/, '');   // game server, when the page is hosted elsewhere
const hud = { gauge: $('gFill'), dash: $('dash'), pips: $('lapPips'), board: $('board'), time: $('time'), best: $('best'), lap: $('lapNo'), last: $('last'), speed: $('speed'), fill: $('driftFill'), dlabel: $('driftLabel'), surface: $('surface'), msg: $('msg'), pos: $('pos') };
function fmt(t) { const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s.toFixed(2).padStart(5, '0')}`; }
function flash(html, dur, small) { hud.msg.classList.toggle('signal', /^(1|2|3|GO!)$/.test(html)); hud.msg.innerHTML = html; hud.msg.style.fontSize = small ? 'clamp(28px,6vw,52px)' : ''; state.msgT = dur; }

const mapC = $('map'), mapG = mapC.getContext('2d');
let mapDensity = 0;
let mapT = { x0: 0, z0: 0, k: 1, ox: 0, oz: 0 }, mapPath = null;
const mx = x => mapT.ox + (x - mapT.x0) * mapT.k;
const mz = z => mapT.oz + (z - mapT.z0) * mapT.k;
function rebuildMap() {   // fit the current track into the 280px map canvas
  { let len = 0; for (let i = 0; i < S; i++) len += P[i].distanceTo(P[(i + 1) % S]); trackPer = len / Math.max(1, S); }
  const bb = trackBounds(), k = 240 / Math.max(bb.x1 - bb.x0, bb.z1 - bb.z0);
  mapT = { x0: bb.x0, z0: bb.z0, k, ox: 20 + (240 - (bb.x1 - bb.x0) * k) / 2, oz: 20 + (240 - (bb.z1 - bb.z0) * k) / 2 };
  mapPath = new Path2D();
  P.forEach((p, i) => i ? mapPath.lineTo(mx(p.x), mz(p.z)) : mapPath.moveTo(mx(p.x), mz(p.z)));
  mapPath.closePath();
}
function drawMap() {
  if (!mapPath || settings.map === 'off' || state.mode === 'menu') return;
  if (mapDensity !== screenDensity) {
    mapDensity = screenDensity;
    const size = Math.ceil(Math.max(280, Math.min(512, 120 * mapDensity)));
    mapC.width = mapC.height = size;
    mapG.setTransform(size / 280, 0, 0, size / 280, 0, 0);
  }
  mapG.clearRect(0, 0, 280, 280);
  mapG.lineJoin = 'round'; mapG.lineCap = 'round';
  mapG.strokeStyle = 'rgba(255,255,255,.25)'; mapG.lineWidth = 18; mapG.stroke(mapPath);
  mapG.strokeStyle = '#f2f7fb'; mapG.lineWidth = 6; mapG.stroke(mapPath);
  mapG.fillStyle = '#ffc53d'; mapG.fillRect(mx(P[0].x) - 6, mz(P[0].z) - 6, 12, 12);
  for (const c of [...ais, car]) {  // Lofi drawn last, on top and a little bigger
    if (c.out) continue;
    mapG.fillStyle = c.color; mapG.beginPath(); mapG.arc(mx(c.x), mz(c.z), c === car ? 10 : 7, 0, TAU); mapG.fill();
    mapG.strokeStyle = '#0f2233'; mapG.lineWidth = 3; mapG.stroke();
  }
}

function updateBoard(trial) {   // live standings under the map
  const list = trial ? [] : standings();
  const key = list.map(c => c.name + (c.finish != null ? '*' : '')).join(',');
  if (key === hud.boardKey) return;
  hud.boardKey = key;
  hud.board.innerHTML = list.map((c, k) =>
    `<li class="${c === car ? 'me' : ''}${c.finish != null ? ' done' : ''}"><b>${k + 1}</b><i style="background:${c.color}"></i><span>${c.name}</span></li>`).join('');
}
// turn hints: a big arrow on the side of a sharp bend coming up
let trackPer = 4;
function bendAhead() {
  if (!S) return 0;
  const a = (car.idx + Math.round(14 / trackPer)) % S, b = (car.idx + Math.round(46 / trackPer)) % S;
  const t1 = T[a], t2 = T[b];
  return Math.atan2(t1.x * t2.z - t1.z * t2.x, t1.x * t2.x + t1.z * t2.z);   // > 0: bends to the driver's left
}
function updateTurnHint() {
  const el = $('turnHint');
  const ang = state.mode === 'race' && car.finish == null && Math.abs(car.vf) > 9 ? bendAhead() : 0;
  const on = Math.abs(ang) > 0.6;
  const cls = on ? (ang > 0 ? 'l' : 'r') + (Math.abs(ang) > 1.35 ? ' sharp' : '') : '';
  if (cls !== hud.turnCls) { hud.turnCls = cls; el.className = 'hud turnHint ' + cls; }
}
function setHudText(element, value) {
  const text = String(value);
  if (element.textContent !== text) element.textContent = text;
}
// Distance along the sampled centreline, including completed laps.
function pinStyle(c) {
  const driver = c === car ? car.mpDriver || settings.driver : c.mpHuman?.driver;
  const tint = driver ? 'transparent' : ['#4a4fe0','#d84ad0','#35c49a'][ais.indexOf(c)] || 'transparent';   // rivals: Lofi's face in another colour
  return '--pos:' + facePosition(driver) + ';--tint:' + tint + ';--rim:' + (c === car ? '#ffce32' : c.color);
}
function itemArt(id) {
  return id && Object.hasOwn(ITEMS,id)
    ? '<svg viewBox="0 0 64 64" aria-hidden="true"><use href="#power-' + id + '"/></svg>' : '';
}
function updateRail() {
  for (const c of karts) {
    if (!c.pin) {
      c.pin = document.createElement('i');
      c.pin.className = 'pinFace' + (c === car ? ' mine' : '');
      $('pins').appendChild(c.pin);
    }
    if (c.pin.hidden !== !!c.out) c.pin.hidden = !!c.out;
    if (c.out) continue;
    const style = pinStyle(c);
    if (style !== c.pinStyle || c.pin.title !== c.name) { c.pin.style.cssText = c.pinStyle = style; c.pin.title = c.name; }
    const pct = c.finish != null ? 100 : clamp(total(c) * 100 / (S * LAPS),0,100);
    const x = pct.toFixed(2) + '%';
    if (c.pin.style.left !== x) c.pin.style.left = x;
    if (c === car) $('distanceFill').style.width = x;
  }
  const intro = state.mode === 'count' && state.count > 3.25;
  if (intro !== hud.intro) {
    hud.intro = intro; $('courseIntro').hidden = !intro;
    document.body.classList.toggle('flyover',intro);
    if (intro) {
      $('courseIntro').querySelector('b').textContent = TRACKS[currentTrack].name;
      const event = state.daily ? 'Daily challenge' : net.racing ? 'Online race' : settings.mode === 'cup' ? 'Snow Cup' : settings.mode === 'trial' ? 'Time trial' : 'Single race';
      $('courseIntro').querySelector('small').textContent = event + '  •  ' + LAPS + ' laps';
    }
  }
  document.body.classList.toggle('starting', state.mode === 'count');
}
function updateHud(dt) {
  updateRail();
  if (!$('results').hidden) updateStillRacing();
  const t = state.mode === 'race' && car.finish == null ? state.now - state.lapStart : 0;
  const trialNow = settings.mode === 'trial';
  if (hud.trialCls !== trialNow) { hud.trialCls = trialNow; document.body.classList.toggle('trialMode', trialNow); }
  updateTurnHint();
  setHudText(hud.time, car.finish != null ? fmt(car.finish) : fmt(t));
  setHudText(hud.best, state.best ? fmt(state.best) : '--:--.--');
  setHudText(hud.lap, Math.min(car.lap, LAPS));
  const trial = settings.mode === 'trial';
  const place = trial ? 'TT' : String(standings().indexOf(car) + 1);
  setHudText($('placeLabel'), trial ? 'Trial' : 'Place');
  if (hud.pos.firstChild.nodeValue !== place) hud.pos.firstChild.nodeValue = place;
  setHudText(hud.pos.lastChild, trial ? '' : '/' + standings().length);
  setHudText(hud.last, state.lastLaps.length ? 'Last ' + state.lastLaps.map(fmt).join(' · ') : '');
  const kmh = Math.round(Math.abs(car.vf) * 3.3);
  setHudText(hud.speed, kmh);
  hud.gauge.style.strokeDasharray = (clamp(kmh / 160, 0, 1) * 226.2).toFixed(1) + ' 301.6';
  hud.dash.classList.toggle('boost', car.boost > 0);
  const lapNow = Math.min(car.lap, LAPS);
  if (hud.lastLap !== lapNow + '/' + LAPS + (car.finish != null)) {
    hud.lastLap = lapNow + '/' + LAPS + (car.finish != null);
    hud.pips.innerHTML = Array.from({ length: LAPS }, (_, k) =>
      `<i class="${k < lapNow - 1 || car.finish != null ? 'done' : k === lapNow - 1 ? 'now' : ''}"></i>`).join('');
  }
  updateBoard(trial);
  const c = car.drifting ? clamp(car.charge / 1.9, 0, 1) : 0;
  hud.dash.style.setProperty('--charge', (car.boost > 0 ? 100 : c * 100) + '%');
  hud.dash.classList.toggle('sliding', !!car.drifting);
  hud.fill.style.width = (c * 100) + '%';
  hud.fill.style.background = car.charge > 1.9 ? '#e5484d' : car.charge > 0.9 ? '#ffc53d' : '#7cc4e8';
  setHudText(hud.dlabel, car.boost > 0 ? 'Boost!' : car.drifting ? (car.charge > 1.9 ? 'Super boost ready' : car.charge > 0.9 ? 'Boost ready' : 'Drifting') : 'Drift');
  setHudText(hud.surface, car.slip > 0 ? 'SLIPSTREAM!' : car.draft > 0.15 ? 'IN THE TOW…' : car.air ? (car.trick ? 'TRICK!' : 'AIR · PRESS DRIFT FOR A TRICK') : car.packed ? 'SHORTCUT · PACKED SNOW' : car.powder ? 'DEEP POWDER · SLOW' : '');
  const it = car.item ? ITEMS[car.item] : null;
  if (hud.lastItem !== car.item + (car.ammo || 0) + car.bag.join()) {
    hud.lastItem = car.item + (car.ammo || 0) + car.bag.join();
    [...$('bag').children].forEach((el, n) => {
      const b = car.bag[n] ? ITEMS[car.bag[n]] : null;
      el.innerHTML = itemArt(car.bag[n]); el.title = b ? b.label : ''; el.classList.toggle('has', !!b);
    });
    $('itemName').textContent = it ? it.label + (car.item === 'triple' ? ' ×' + (car.ammo || 3) : '') : 'No item';
    const art = itemArt(car.item);
    $('itemIco').innerHTML = art;
    $('tItemIco').innerHTML = art;
    $('tItem').classList.toggle('has', !!it);
    $('tItemN').textContent = car.item === 'triple' ? (car.ammo || 3) : '';
    $('tItem').setAttribute('aria-label', it ? 'Use ' + it.label : 'No item');
    $('slot').title = it ? it.label + ' (E)' : 'No item';
    $('slot').classList.toggle('has', !!it);
  }
  if (state.msgT > 0) { state.msgT -= dt; if (state.msgT <= 0) hud.msg.innerHTML = ''; }
  tutTick(dt); updateStuck(dt);
  if (TOUCH) {
    const go = state.mode === 'count';
    if (hud.goState !== go) { hud.goState = go; $('tDrift').textContent = go ? 'GO!' : 'DRIFT'; $('tDrift').classList.toggle('go', go); }
  }
  drawMap();
}

