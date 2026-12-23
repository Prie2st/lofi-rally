// ---------- sound: everything is synthesised with Web Audio (no audio files) ----------
// Engine hum that follows your speed, a hiss while drifting or ploughing powder, one-shot effects for every game event,
// and a mellow lofi loop (electric-piano chords, round bass, soft swung drums, vinyl crackle).
const audio = { ctx: null, master: null, sfx: null, music: null, noise: null, engine: null, hiss: null, musicRate: 1, song: 0, after: null, bed: null, startAt: 0 };
function initAudio() {
  if (audio.ctx) { if (audio.ctx.state === 'suspended') audio.ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  const ctx = audio.ctx = new AC();
  audio.master = ctx.createGain(); audio.master.gain.value = settings.muted ? 0 : 0.8; audio.master.connect(ctx.destination);
  audio.sfx = ctx.createGain(); audio.sfx.gain.value = 0.9 * (settings.sfx ?? 1); audio.sfx.connect(audio.master);
  const soften = ctx.createBiquadFilter(); soften.type = 'lowpass'; soften.frequency.value = 3200; soften.connect(audio.master);
  audio.music = ctx.createGain(); audio.music.gain.value = 0.42 * (settings.music ?? 0.8); audio.music.connect(soften);
  const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  audio.noise = buf;
  // engine: two detuned waves through a lowpass that opens with speed
  const eg = ctx.createGain(); eg.gain.value = 0;
  const ef = ctx.createBiquadFilter(); ef.type = 'lowpass'; ef.frequency.value = 600; ef.Q.value = 2;
  const o1 = ctx.createOscillator(); o1.type = 'sawtooth'; const o2 = ctx.createOscillator(); o2.type = 'square';
  o1.connect(ef); o2.connect(ef); ef.connect(eg); eg.connect(audio.sfx); o1.start(); o2.start();
  audio.engine = { o1, o2, ef, eg };
  // hiss: looping noise through a band-pass (drifts, powder)
  const hs = ctx.createBufferSource(); hs.buffer = buf; hs.loop = true;
  const hf = ctx.createBiquadFilter(); hf.type = 'bandpass'; hf.frequency.value = 1400; hf.Q.value = 0.8;
  const hg = ctx.createGain(); hg.gain.value = 0; hs.connect(hf); hf.connect(hg); hg.connect(audio.sfx); hs.start();
  audio.hiss = { hf, hg };
  // vinyl crackle under the music
  const cs = ctx.createBufferSource(); cs.buffer = buf; cs.loop = true; cs.playbackRate.value = 0.37;
  const cf = ctx.createBiquadFilter(); cf.type = 'highpass'; cf.frequency.value = 2500;
  const cg = ctx.createGain(); cg.gain.value = 0.018; cs.connect(cf); cf.connect(cg); cg.connect(audio.music); cs.start();
  startMusic();
}
addEventListener('pointerdown', initAudio);
addEventListener('keydown', initAudio);
function setMuted(m) {
  settings.muted = m; saveSettings();
  if (audio.master) audio.master.gain.setTargetAtTime(m ? 0 : 0.8, audio.ctx.currentTime, 0.05);
  const b = document.getElementById('muteBtn');
  if (b) { b.textContent = m ? 'Sound off' : 'Sound on'; b.setAttribute('aria-pressed', String(!m)); }
}
function tone(freq, dur, opt = {}) {   // a single enveloped oscillator note, optionally sliding to opt.to
  const ctx = audio.ctx; if (!ctx) return;
  const t = (opt.at || ctx.currentTime), o = ctx.createOscillator(), g = ctx.createGain();
  o.type = opt.type || 'sine'; o.frequency.setValueAtTime(freq, t);
  if (opt.to) o.frequency.exponentialRampToValueAtTime(opt.to, t + dur);
  if (opt.detune) o.detune.value = opt.detune;
  const v = (opt.vol || 0.2) * (opt.gain == null ? 1 : opt.gain);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(v, 0.0002), t + (opt.attack || 0.008));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  let node = o;
  if (opt.lp) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = opt.lp; o.connect(f); node = f; }
  node.connect(g); g.connect(opt.dest || audio.sfx); o.start(t); o.stop(t + dur + 0.05);
}
function noiseHit(dur, opt = {}) {      // filtered noise burst (whooshes, thuds, snares, hats)
  const ctx = audio.ctx; if (!ctx) return;
  const t = opt.at || ctx.currentTime, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = audio.noise; s.playbackRate.value = opt.rate || 1;
  f.type = opt.filter || 'bandpass'; f.frequency.setValueAtTime(opt.f || 1000, t); f.Q.value = opt.q || 0.9;
  if (opt.fTo) f.frequency.exponentialRampToValueAtTime(opt.fTo, t + dur);
  const v = (opt.vol || 0.2) * (opt.gain == null ? 1 : opt.gain);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(v, 0.0002), t + (opt.attack || 0.005));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(opt.dest || audio.sfx); s.start(t, Math.random() * 1.5); s.stop(t + dur + 0.05);
}
const SFX = {
  beep: g => tone(440, 0.22, { type: 'square', vol: 0.12, lp: 2400, gain: g }),
  go: g => { tone(880, 0.5, { type: 'square', vol: 0.13, lp: 3000, gain: g }); tone(1320, 0.45, { vol: 0.08, gain: g }); },
  boost: g => { noiseHit(0.55, { f: 500, fTo: 3800, vol: 0.32, gain: g }); tone(220, 0.5, { to: 660, type: 'sawtooth', vol: 0.06, lp: 1800, gain: g }); },
  rocket: g => { SFX.boost(g); tone(988, 0.18, { vol: 0.1, gain: g }); tone(1319, 0.3, { vol: 0.1, at: audio.ctx.currentTime + 0.1, gain: g }); },
  stall: g => { for (let i = 0; i < 4; i++) noiseHit(0.08, { f: 300, vol: 0.25, at: audio.ctx.currentTime + i * 0.13, filter: 'lowpass', gain: g }); },
  bonk: g => { tone(140, 0.22, { to: 48, vol: 0.4, gain: g }); noiseHit(0.12, { f: 700, filter: 'lowpass', vol: 0.3, gain: g }); },
  bump: g => { tone(220, 0.12, { to: 90, vol: 0.22, gain: g }); noiseHit(0.08, { f: 1200, vol: 0.15, gain: g }); },
  drift: g => tone(1400, 0.12, { to: 1800, vol: 0.05, gain: g }),
  pickup: g => [1047, 1319, 1568, 2093].forEach((f, i) => tone(f, 0.18, { type: 'triangle', vol: 0.1, at: audio.ctx.currentTime + i * 0.05, gain: g })),
  throw: g => noiseHit(0.3, { f: 2200, fTo: 500, vol: 0.28, gain: g }),
  ice: g => { tone(2637, 0.25, { vol: 0.07, gain: g }); tone(3520, 0.3, { vol: 0.05, at: audio.ctx.currentTime + 0.06, gain: g }); noiseHit(0.15, { f: 6000, filter: 'highpass', vol: 0.06, gain: g }); },
  shield: g => { tone(660, 0.6, { vol: 0.07, gain: g }); tone(990, 0.6, { vol: 0.06, detune: 8, gain: g }); tone(1320, 0.5, { vol: 0.04, at: audio.ctx.currentTime + 0.1, gain: g }); },
  block: g => { tone(1760, 0.2, { to: 880, vol: 0.12, gain: g }); noiseHit(0.2, { f: 5000, filter: 'highpass', vol: 0.12, gain: g }); },
  splat: g => { noiseHit(0.22, { f: 900, filter: 'lowpass', vol: 0.35, gain: g }); tone(300, 0.15, { to: 120, vol: 0.12, gain: g }); },
  spin: g => tone(700, 0.8, { to: 140, type: 'sawtooth', vol: 0.12, lp: 1500, gain: g }),
  lap: g => { tone(784, 0.18, { type: 'triangle', vol: 0.14, gain: g }); tone(1175, 0.35, { type: 'triangle', vol: 0.14, at: audio.ctx.currentTime + 0.14, gain: g }); },
  finalLap: g => [784, 988, 1175, 1568, 1175, 1568].forEach((f, i) => tone(f, 0.16, { type: 'square', vol: 0.07, lp: 2600, at: audio.ctx.currentTime + i * 0.09, gain: g })),
  finish: g => [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => tone(f, i === 6 ? 0.8 : 0.2, { type: 'triangle', vol: 0.13, at: audio.ctx.currentTime + i * 0.12, gain: g })),
  wrong: g => tone(180, 0.3, { type: 'square', vol: 0.06, lp: 900, gain: g }),
  slip: g => { noiseHit(0.6, { f: 300, fTo: 2600, vol: 0.22, gain: g }); tone(392, 0.35, { to: 784, type: 'triangle', vol: 0.07, gain: g }); },
  trick: g => [659, 880, 1175].forEach((f, i) => tone(f, 0.12, { type: 'triangle', vol: 0.1, at: audio.ctx.currentTime + i * 0.06, gain: g })),
  land: g => { tone(110, 0.18, { to: 50, vol: 0.3, gain: g }); noiseHit(0.15, { f: 500, filter: 'lowpass', vol: 0.25, gain: g }); },
  powder: g => noiseHit(0.35, { f: 900, fTo: 300, filter: 'lowpass', vol: 0.3, gain: g }),
  decoy: g => { tone(220, 0.25, { to: 110, type: 'square', vol: 0.08, lp: 1200, gain: g }); },
  blizzard: g => { noiseHit(1.4, { f: 400, fTo: 1800, vol: 0.35, attack: 0.2, gain: g }); tone(98, 1.2, { type: 'sawtooth', vol: 0.05, lp: 500, gain: g }); },
  taunt: g => { tone(988, 0.07, { type: 'triangle', vol: 0.08, gain: g }); tone(1319, 0.09, { type: 'triangle', vol: 0.08, at: audio.ctx.currentTime + 0.07, gain: g }); },
  unlock: g => [523, 784, 1047, 1568].forEach((f, i) => tone(f, 0.3, { type: 'triangle', vol: 0.12, at: audio.ctx.currentTime + i * 0.1, gain: g })),
};
function play(name, x, z) {   // events away from Lofi fade with distance (and are skipped when far)
  if (state.mode === 'race' && car.finish != null && name !== 'finish' && name !== 'unlock') return;   // the karts drive on behind the results, silently
  if (x == null && TOUCH && HAPTIC[name] && navigator.vibrate) try { navigator.vibrate(HAPTIC[name]); } catch (e) {}   // a buzz on phones
  if (!audio.ctx || settings.muted) return;
  let g = 1;
  if (x != null) { const d = Math.hypot(x - car.x, z - car.z); if (d > 70) return; g = Math.max(0.15, 1 - d / 70); }
  SFX[name](g);
}
function updateAudio(dt) {
  const ctx = audio.ctx; if (!ctx || !audio.engine) return;
  const t = ctx.currentTime, racing = (state.mode === 'race' || state.mode === 'count') && car.finish == null;   // over the line (and in the menus): only music
  const spd = Math.abs(car.vf), e = audio.engine;
  const f = 48 + spd * 4.2 + (car.boost > 0 ? 35 : 0) + (state.mode === 'count' && gasHeld() ? 40 : 0);
  e.o1.frequency.setTargetAtTime(f, t, 0.05); e.o2.frequency.setTargetAtTime(f * 0.502, t, 0.05);
  e.ef.frequency.setTargetAtTime(500 + spd * 45 + (car.boost > 0 ? 900 : 0), t, 0.08);
  e.eg.gain.setTargetAtTime(racing && car.spin <= 0 ? 0.045 + clamp(spd / 36, 0, 1) * 0.05 : 0, t, 0.1);
  const hiss = (car.drifting ? 0.12 : 0) + (car.powder && spd > 4 ? 0.07 : 0) + (car.spin > 0 ? 0.05 : 0);
  audio.hiss.hg.gain.setTargetAtTime(racing ? hiss : 0, t, 0.06);
  audio.hiss.hf.frequency.setTargetAtTime(car.drifting ? 1800 : 700, t, 0.1);
}
// music: four-bar loops in swung eighths; the scheduler queues notes a little ahead
// three lofi loops for racing; a new one each race
const SONGS = [
  { name: 'Snowfall', bpm: 76, chords: [[53, 57, 60, 64], [52, 55, 59, 62], [50, 53, 57, 60], [48, 52, 55, 59]] },   // Fmaj7 Em7 Dm7 Cmaj7
  { name: 'Pine Lights', bpm: 82, chords: [[50, 53, 57, 60], [55, 59, 62, 65], [48, 52, 55, 59], [57, 60, 64, 67]] },   // Dm7 G7 Cmaj7 Am7
  { name: 'Yeti Nap', bpm: 70, chords: [[57, 60, 64, 67], [53, 57, 60, 64], [55, 59, 62, 65], [52, 55, 59, 64]] },   // Am7 Fmaj7 G7 Em
];
// After a race: a bright one for a win (or a best lap in a time trial), a slow one by the fire for everything else.
// lead: a melody over the four bars, one note per eighth (0 = rest). soft: no kick or snare.
const AFTER_RACE = {
  win: { name: 'Podium', bpm: 98, chords: [[48, 52, 55, 59], [55, 59, 62, 67], [57, 60, 64, 67], [53, 57, 60, 64]],   // Cmaj7 G Am7 Fmaj7
    lead: [[76, 0, 79, 0, 84, 0, 79, 76], [74, 0, 79, 0, 83, 0, 79, 74], [76, 0, 81, 0, 84, 0, 81, 76], [77, 0, 81, 0, 84, 83, 81, 79]] },
  rest: { name: 'Cocoa by the Fire', bpm: 62, soft: true, chords: [[53, 57, 60, 64], [50, 53, 57, 60], [58, 62, 65, 69], [48, 52, 58, 62]],   // Fmaj7 Dm7 Bbmaj7 C9
    lead: [[72, 0, 0, 69, 0, 0, 67, 0], [65, 0, 0, 0, 69, 0, 0, 0], [74, 0, 0, 72, 0, 0, 69, 0], [67, 0, 0, 0, 0, 0, 64, 0]] },
};
const midi = n => 440 * Math.pow(2, (n - 69) / 12);
const songNow = () => AFTER_RACE[audio.after] || SONGS[audio.song || 0];
function playBeat(song, step, next, eighth, dest) {
  const bar = Math.floor(step / 8) % 4, beat = step % 8, ch = song.chords[bar], at = next + (beat % 2 ? eighth * 0.33 : 0);   // swung eighths
  if (beat === 0 || beat === 3) ch.forEach((n, i) => {   // electric-piano chord: soft sine + triangle stack
    tone(midi(n), 1.6, { at: at + i * 0.012, vol: 0.05, attack: 0.02, dest });
    tone(midi(n + 12), 1.0, { at: at + i * 0.012, type: 'triangle', vol: 0.012, lp: 1800, dest });
  });
  if (beat === 0 || beat === 5) tone(midi(ch[0] - 12), 0.7, { at, vol: 0.16, attack: 0.02, dest });   // bass
  if (!song.soft) {
    if (beat === 0 || beat === 4 || (beat === 3 && bar % 2)) tone(110, 0.3, { at, to: 42, vol: 0.32, dest });   // kick
    if (beat === 2 || beat === 6) { noiseHit(0.16, { at, f: 1800, vol: 0.07, dest }); tone(190, 0.1, { at, vol: 0.04, dest }); }   // snare
  }
  noiseHit(0.035, { at, f: 8000, filter: 'highpass', vol: (beat % 2 ? 0.02 : 0.035) * (song.soft ? 0.5 : 1), dest });   // hat
  const note = song.lead && song.lead[bar][beat];
  if (note) {   // a small music-box bell
    tone(midi(note), song.soft ? 1.4 : 0.6, { at, type: 'triangle', vol: 0.05, lp: 2600, dest });
    tone(midi(note + 12), song.soft ? 0.9 : 0.35, { at, vol: 0.014, dest });
  }
  if (!song.lead && beat === 7 && bar === 3) tone(midi(ch[3] + 12), 0.5, { at: at + eighth * 0.5, type: 'triangle', vol: 0.03, lp: 2200, dest });
}
// fade out whatever is playing and start the current song from its first bar after `wait` seconds
function changeMusic(after, wait) {
  audio.after = after; audio.musicRate = 1;
  const ctx = audio.ctx; if (!ctx) return;
  const old = audio.bed, bed = audio.bed = ctx.createGain();
  bed.connect(audio.music);   // each song has its own fader, so the last notes of the old one fade with it
  if (old) { old.gain.setTargetAtTime(0, ctx.currentTime, 0.18); setTimeout(() => old.disconnect(), 2500); }
  audio.startAt = ctx.currentTime + wait;
}
function startMusic() {
  let next = 0, step = 0;
  changeMusic(audio.after || null, 0.1);
  setInterval(() => {
    const ctx = audio.ctx;
    if (!ctx || ctx.state !== 'running') return;
    if (audio.startAt) { next = audio.startAt; step = 0; audio.startAt = 0; }
    if (next < ctx.currentTime) next = ctx.currentTime + 0.05;   // this tab was asleep: carry on from here, don't play what was missed
    const song = songNow(), eighth = 60 / (song.bpm * audio.musicRate) / 2;
    while (next < ctx.currentTime + 0.25) { playBeat(song, step, next, eighth, audio.bed); next += eighth; step++; }
  }, 50);
}
