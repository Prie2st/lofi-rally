// ---------- Sui account: zkLogin with Google, through Shinami on this game's own server ----------
// The browser makes a throwaway key pair and puts its public key (with an expiry epoch and randomness) in the Google
// sign-in nonce. Google returns a signed token; our server asks Shinami for this player's salt and Sui address, then
// for a zero-knowledge proof. The player's address stays the same every time they sign in with the same Google account.
// Shinami's key never reaches the browser (server/zklogin-server.mjs holds it).
const SUI_SDK = 'https://esm.sh/@mysten/sui@1.45.2';
const SUI_GRAPHQL = 'https://graphql.testnet.sui.io/graphql';   // public JSON-RPC on fullnodes is retired
const ZK_STORE = 'lofi-rally-zklogin';
const zk = { cfg: null, session: null, busy: false, msg: '', err: false, finish: null };   // cfg null: not reached yet, false: this server has none
// some browsers remember a module that failed to load, so a second try goes to a slightly different address
let sdkTry = 0;
const sdk = part => import(SUI_SDK + '/' + part).catch(() => import(SUI_SDK + '/' + part + '?retry=' + (++sdkTry)));
const suiLib = () => Promise.all([sdk('keypairs/ed25519'), sdk('zklogin')]);
// a lost connection reads differently in every browser; players get one plain sentence
const isOffline = e => !navigator.onLine || /failed to fetch|load failed|networkerror|network error|dynamically imported|importing a module|timed out/i.test(String(e && e.message || e));
const offlineText = () => navigator.onLine ? 'Could not connect. Check your internet and try again.' : 'You\'re offline. Check your internet and try again.';
const reason = e => isOffline(e) ? offlineText() : String(e && e.message || e).replace(/[<&]/g, '').slice(0, 90);
const within = (secs, p) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('timed out')), secs * 1000))]);
async function zkConfig() {
  if (zk.cfg !== null) return zk.cfg;
  try { const r = await fetch(API + '/api/config', { cache: 'no-store' }); if (r.ok) zk.cfg = await r.json(); else if (r.status < 500) zk.cfg = false; } catch (e) {}   // offline or still waking up: ask again later
  return zk.cfg;
}
async function suiEpoch() {
  const r = await fetch(SUI_GRAPHQL, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: '{ epoch { epochId } }' }) });
  const d = await r.json();
  const e = Number(d && d.data && d.data.epoch && d.data.epoch.epochId);
  if (!isFinite(e)) throw new Error('could not read the Sui epoch');
  return e;
}
const b64ToBig = (b64, little) => {   // Shinami returns the salt in Base64; the SDK wants a number
  const bytes = Uint8Array.from(atob(b64), ch => ch.charCodeAt(0));
  if (little) bytes.reverse();
  return bytes.reduce((n, b) => (n << 8n) | BigInt(b), 0n);
};
const G_BTN = $('acctBtn').innerHTML;   // the Google button, restored after signing out
function renderAcct() {
  const box = $('acct'), txt = $('acctText'), btn = $('acctBtn');
  const usable = zk.cfg && zk.cfg.ready;
  box.hidden = !usable && !zk.session;
  if (zk.session) {
    const a = zk.session.address;
    txt.innerHTML = `Signed in${zk.session.name ? ' as <b>' + zk.session.name.replace(/[<&]/g, '') + '</b>' : ''} · Sui wallet <code>${whoHtml(a)}</code> (testnet)`;
    if (!suiNames.has(a)) resolveNames([a]).then(() => { if (suiNames.get(a)) renderAcct(); });
    btn.textContent = 'Sign out'; btn.className = 'ghost';
  } else {
    txt.innerHTML = zk.busy ? 'Signing in… creating your Sui wallet and proof' : zk.msg ? `<span class="${zk.err ? 'err' : ''}">${zk.msg}</span>` : 'Save your laps and win trophies. No wallet app needed.';
    btn.className = 'gbtn'; btn.disabled = zk.busy; btn.innerHTML = G_BTN;
  }
  renderSign();
}
// ---------- the sign-in button beside Settings, and the pop-up new players get once ----------
const SIGN_ASKED = 'lofi-rally-signin-asked';
let signAsked = false; try { signAsked = !!localStorage.getItem(SIGN_ASKED); } catch (e) {}
$('signGo').innerHTML = G_BTN;
function renderSign() {
  const b = $('signBtn'), name = zk.session && (zk.session.name || 'Player').trim();
  b.hidden = !zk.session && !(zk.cfg && zk.cfg.ready);
  b.classList.toggle('in', !!zk.session);
  b.querySelector('i').textContent = name ? [...name][0].toUpperCase() : '';
  b.querySelector('b').textContent = name ? name.split(/\s+/)[0] : zk.busy ? 'Wait…' : 'Sign in';
  if (name) b.setAttribute('aria-label', 'Signed in as ' + name + '. Open your account'); else b.removeAttribute('aria-label');
  $('signGo').disabled = zk.busy;
  $('signNote').className = zk.err ? 'err' : '';
  $('signNote').textContent = zk.busy ? (zk.finish ? 'Signing you in…' : 'Opening Google…') : zk.err ? zk.msg
    : inAppBrowser() ? 'If Google blocks it here, open this page in ' + (/Android/.test(navigator.userAgent) ? 'Chrome' : 'Safari') + ' and try again.'
    : 'It\'s free, and you don\'t need a crypto wallet.';
  if (zk.session) { closeSign(); }
}
// Google refuses to sign people in from browsers built into other apps (Telegram, X…)
const inAppBrowser = () => !standalone() && (/; wv\)/.test(navigator.userAgent) || /iPhone|iPad|iPod/.test(navigator.userAgent) && !/Safari\//.test(navigator.userAgent));
function openSign() { renderSign(); $('signPop').hidden = false; $('signGo').focus({ preventScroll: true }); }
function closeSign() {   // answered, one way or the other: don't ask by itself again
  $('signPop').hidden = true; signAsked = true;
  try { localStorage.setItem(SIGN_ASKED, '1'); } catch (e) {}
}
// On the home screen once everything has loaded. Someone who followed a friend's link sees that first.
function askSignIn() {
  if (signAsked || !booted || !LOAD.done || menuNow !== 'home' || $('menu').hidden || !navigator.onLine) return;
  if (!zk.cfg || !zk.cfg.ready || zk.session || zk.busy || zk.finish || net.room || !$('challenge').hidden) return;
  openSign();
}
$('signBtn').addEventListener('click', () => { if (zk.session) return showMenu('board'); openSign(); zkSignIn(); });
$('signGo').addEventListener('click', zkSignIn);
$('signLater').addEventListener('click', closeSign);
$('signPop').addEventListener('click', e => { if (e.target === $('signPop')) closeSign(); });
$('signPop').addEventListener('keydown', e => {   // the menu behind it doesn't get the keys
  e.stopPropagation();
  if (e.key === 'Escape') closeSign();
  if (e.key === 'Tab') { e.preventDefault(); (document.activeElement === $('signGo') ? $('signLater') : $('signGo')).focus(); }
});
async function zkSignIn() {
  if (zk.busy) return;
  if (zk.finish) {   // Google already said yes, only the last step was cut off
    await zkFinish();
    if (zk.session) { keepOldBests(); saveLaps(); }
    return;
  }
  zk.busy = true; zk.msg = ''; zk.err = false; renderAcct();
  try {
    const cfg = await within(60, zkConfig());
    if (cfg === null) throw new Error('timed out');
    if (!cfg || !cfg.ready) throw new Error('this server has no sign-in');
    const [{ Ed25519Keypair }, { generateNonce, generateRandomness }] = await within(30, suiLib());
    const maxEpoch = (await within(20, suiEpoch())) + 2;   // the sign-in lasts about two days (one epoch is roughly a day)
    const kp = new Ed25519Keypair(), randomness = generateRandomness();
    const nonce = generateNonce(kp.getPublicKey(), maxEpoch, randomness);
    sessionStorage.setItem(ZK_STORE + '-pending', JSON.stringify({ sk: kp.getSecretKey(), maxEpoch, randomness: String(randomness) }));
    const q = new URLSearchParams({ client_id: cfg.googleClientId, response_type: 'id_token', redirect_uri: location.origin + '/', scope: 'openid email profile', nonce });
    location.href = 'https://accounts.google.com/o/oauth2/v2/auth?' + q;
  } catch (e) {
    console.warn('sign-in', e);
    zk.busy = false; zk.msg = isOffline(e) ? offlineText() : 'Could not start sign-in: ' + reason(e); zk.err = true; renderAcct();
  }
}
async function zkFinish() {   // back from Google with #id_token=… in the address
  const m = /[#&]id_token=([^&]+)/.exec(location.hash);
  if (m) {
    history.replaceState(null, '', location.pathname + location.search);   // keep the token out of the address bar
    const pending = JSON.parse(sessionStorage.getItem(ZK_STORE + '-pending') || 'null');
    sessionStorage.removeItem(ZK_STORE + '-pending');
    if (!pending) { zk.msg = 'That sign-in expired. Please try again.'; zk.err = true; return renderAcct(); }
    zk.finish = { jwt: decodeURIComponent(m[1]), pending };
  }
  if (!zk.finish || zk.busy) return;
  const { jwt, pending } = zk.finish;
  zk.busy = true; zk.err = false; renderAcct();
  try {
    const post = (u, body) => fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(async r => { const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || 'HTTP ' + r.status); return d; });
    const [{ Ed25519Keypair }, { getExtendedEphemeralPublicKey, jwtToAddress }] = await suiLib();
    const kp = Ed25519Keypair.fromSecretKey(pending.sk);
    const w = await post(API + '/api/zklogin/wallet', { jwt });
    // work out the salt as a number, and check it gives the address Shinami reported
    const tries = /^\d+$/.test(w.salt) ? [BigInt(w.salt)] : [b64ToBig(w.salt, false), b64ToBig(w.salt, true)];
    let salt = null;
    for (const t of tries) for (const legacy of [false, true]) { try { if (!salt && jwtToAddress(jwt, t, legacy) === w.address) salt = t; } catch (e) {} }
    if (salt == null) throw new Error('the wallet address did not check out');
    const p = await post(API + '/api/zklogin/proof', { jwt, maxEpoch: String(pending.maxEpoch),
      extendedEphemeralPublicKey: String(getExtendedEphemeralPublicKey(kp.getPublicKey())), jwtRandomness: pending.randomness, salt: salt.toString() });
    const claims = JSON.parse(atob(jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    zk.session = { address: w.address, salt: salt.toString(), maxEpoch: pending.maxEpoch, sk: pending.sk, proof: p.zkProof,
      sub: claims.sub, aud: claims.aud, name: claims.given_name || claims.name || '' };
    try { localStorage.setItem(ZK_STORE, JSON.stringify(zk.session)); } catch (e) {}
    zk.msg = ''; zk.finish = null;
  } catch (e) {
    console.warn('sign-in', e);
    if (isOffline(e)) zk.msg = 'Almost signed in, but the connection dropped. ' + offlineText();   // zk.finish stays, to pick up from here
    else { zk.finish = null; zk.msg = 'Sign-in failed: ' + reason(e); }
    zk.err = true;
  }
  zk.busy = false; renderAcct();
}
// sign a transaction as this player (for the leaderboard to come): ephemeral signature + proof = zkLogin signature
async function zkSign(txBytes) {
  const s = zk.session; if (!s) throw new Error('not signed in');
  const [{ Ed25519Keypair }, { genAddressSeed, getZkLoginSignature }] = await suiLib();
  const kp = Ed25519Keypair.fromSecretKey(s.sk);
  const { signature: userSignature } = await kp.signTransaction(txBytes);
  const addressSeed = genAddressSeed(BigInt(s.salt), 'sub', s.sub, s.aud).toString();
  return getZkLoginSignature({ inputs: { ...s.proof, addressSeed }, maxEpoch: s.maxEpoch, userSignature });
}
window.lofiZk = { sign: zkSign, get address() { return zk.session && zk.session.address; } };

// ---------- on-chain leaderboard and trophies (Sui testnet) + ghost replays (Walrus) ----------
// A Time Trial personal best goes to the server, which checks the replay, stores it on Walrus and signs the result.
// The game builds the Move call, Shinami pays the gas, the player's zkLogin key signs, and Sui GraphQL executes it.
const chain = () => (zk.cfg && zk.cfg.chain) || null;
const b64 = bytes => btoa(String.fromCharCode(...bytes));
const unb64 = str => Uint8Array.from(atob(str), ch => ch.charCodeAt(0));
const hexBytes = h => Uint8Array.from(h.match(/../g).map(x => parseInt(x, 16)));
async function gql(query, variables) {
  const r = await fetch(SUI_GRAPHQL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query, variables }) });
  const d = await r.json();
  if (d.errors && d.errors.length) throw new Error(d.errors[0].message);
  return d.data;
}
const apiPost = (u, body) => fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  .then(async r => { const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || 'HTTP ' + r.status); return d; });
const toast = { t: 0, el: null };
function chainToast(msg, secs) {
  toast.el = toast.el || $('chainToast');
  toast.el.innerHTML = msg; toast.el.style.opacity = '1'; clearTimeout(toast.t);
  toast.el.style.pointerEvents = /<(button|a) /.test(msg) ? 'auto' : 'none';
  if (secs) toast.t = setTimeout(() => { toast.el.style.opacity = '0'; toast.el.style.pointerEvents = 'none'; }, secs * 1000);
}
// a link anyone can open to check something on chain for themselves
const onSui = (kind, id, text) => `<a href="https://suiscan.xyz/testnet/${kind}/${id}" target="_blank" rel="noopener">${text}</a>`;
// build -> sponsor -> sign -> execute; returns the transaction digest
async function chainCall(fn, args) {
  const cfg = chain(); if (!cfg || !zk.session) throw new Error('not signed in');
  const { Transaction } = await sdk('transactions');
  const tx = new Transaction();
  const rally = tx.sharedObjectRef({ objectId: cfg.rallyId, initialSharedVersion: cfg.rallyVersion, mutable: true });
  const clock = tx.sharedObjectRef({ objectId: '0x6', initialSharedVersion: 1, mutable: false });
  tx.moveCall({ target: `${cfg.packageId}::rally::${fn}`, arguments: [rally, ...args(tx), clock] });
  const kind = await tx.build({ onlyTransactionKind: true });
  const sp = await apiPost(API + '/api/sponsor', { txKind: b64(kind), sender: zk.session.address });
  const userSig = await zkSign(unb64(sp.txBytes));
  const d = await gql('mutation($t: String!, $s: [String!]!) { executeTransaction(transactionDataBcs: $t, signatures: $s) { effects { status digest } } }',
    { t: sp.txBytes, s: [userSig, sp.signature] });
  const eff = d.executeTransaction && d.executeTransaction.effects;
  if (!eff || String(eff.status).toUpperCase() !== 'SUCCESS') throw new Error('transaction failed (' + (eff && eff.status) + ')');
  return eff.digest;
}
// ----- saving laps: every good lap is kept on this device until it is confirmed on the leaderboard -----
// Laps wait here when you're not signed in, offline, or something fails, and go up at the next chance.
// One slot per track, plus one for Time Trial laps (only those can earn the gold-medal trophy).
const UNSAVED = 'lofi-rally-unsaved';
let unsaved = {};
try { unsaved = JSON.parse(localStorage.getItem(UNSAVED) || '{}') || {}; } catch (e) {}
function storeUnsaved() { try { localStorage.setItem(UNSAVED, JSON.stringify(unsaved)); } catch (e) {} }
const lapSave = { busy: false, shown: null };   // shown: { kind, text, button } on the results card
function keepLap(track, lapTime, rec) {
  const trial = settings.mode === 'trial', slot = track + (trial ? '#trial' : ''), ms = Math.round(lapTime * 1000), had = unsaved[slot];
  if (had && had.ms <= ms) return;
  unsaved[slot] = { track, ms, trial, kart: settings.kart, rec }; storeUnsaved();
}
// best laps this device already had, from Time Trials driven before signing in
function keepOldBests() {
  for (const track of CUP_TRACKS) try {
    const g = JSON.parse(localStorage.getItem('lofi-rally-ghost-' + track) || 'null'), mark = 'lofi-rally-sent-' + track;
    if (!g || !g.s || g.s.length < 20 || unsaved[track + '#trial'] || localStorage.getItem(mark) === String(g.time)) continue;
    localStorage.setItem(mark, String(g.time));
    unsaved[track + '#trial'] = { track, ms: Math.round(g.time * 1000), trial: true, kart: settings.kart, rec: g.s };
  } catch (e) {}
  storeUnsaved();
}
function renderLapSave() {
  const box = $('lapSave'), m = lapSave.shown;
  box.hidden = !m || (zk.cfg !== null && !chain());
  if (box.hidden) return;
  box.className = m.kind;
  box.innerHTML = `<span>${m.text}</span>` + (m.button || '');
}
function showLapSave(kind, text, button) {
  lapSave.shown = { kind, text, button };
  renderLapSave();
  if (!$('results').hidden || kind === 'signin' || kind === 'offline') return;   // the results card has it
  chainToast(text + (kind === 'failed' ? '' : button || ''), kind === 'saving' ? 25 : 7);
}
async function saveLaps() {
  if (lapSave.busy || (zk.cfg !== null && !chain()) || !Object.keys(unsaved).length) return;
  const best = Object.values(unsaved).sort((a, b) => (b.track === currentTrack) - (a.track === currentTrack) || a.ms - b.ms)[0];
  if (!navigator.onLine || zk.cfg === null)
    return showLapSave('offline', `${navigator.onLine ? 'Could not connect' : 'You\'re offline'}. Your <b>${fmt(best.ms / 1000)}</b> is kept on this device${zk.session ? ' and goes on the leaderboard when you\'re back online.' : '. Sign in when you\'re back online to put it on the leaderboard.'}`, '<button type="button" data-lap="retry">Try again</button>');
  if (!zk.session) {
    return showLapSave('signin', `Sign in to put your <b>${fmt(best.ms / 1000)}</b> on the leaderboard.`, '<button type="button" data-lap="signin">Sign in</button>');
  }
  lapSave.busy = true;
  let tried = null, ok = false;
  try {
    if ((await suiEpoch()) > zk.session.maxEpoch) {   // a sign-in lasts about two days
      zk.session = null; localStorage.removeItem(ZK_STORE); renderAcct();
      return showLapSave('signin', 'Your sign-in expired. Sign in again and your lap is saved.', '<button type="button" data-lap="signin">Sign in</button>');
    }
    const me = zk.session.address;
    for (const slot of Object.keys(unsaved).sort((a, b) => b.includes('#') - a.includes('#'))) {
      const lap = tried = unsaved[slot], where = TRACKS[lap.track] ? TRACKS[lap.track].name : 'Daily challenge';
      const board = (await readBoards())[lap.track] || [], mine = board.find(e => e.player === me);
      const goldKey = `lofi-rally-gold-${lap.track}-${me}`, gold = lap.trial && TRACKS[lap.track] && lap.ms <= TRACKS[lap.track].medals[0] * 1000 && !localStorage.getItem(goldKey);
      const done = () => { if (unsaved[slot] === lap) { delete unsaved[slot]; storeUnsaved(); } };
      if (mine && mine.lapMs <= lap.ms && !gold) {
        done(); showLapSave('kept', `Your best on the ${where} board is still <b>${fmt(mine.lapMs / 1000)}</b> (#${board.indexOf(mine) + 1}).`); continue;
      }
      if (!mine && board.length >= 10 && lap.ms >= board[9].lapMs && !gold) {
        done(); showLapSave('kept', `<b>${fmt(lap.ms / 1000)}</b>: beat ${fmt(board[9].lapMs / 1000)} to reach the ${where} top ten.`); continue;
      }
      showLapSave('saving', `Saving your <b>${fmt(lap.ms / 1000)}</b> to the leaderboard… this takes about 15 seconds.`);
      let a;
      try {
        a = await apiPost(API + '/api/lap', { address: me, track: lap.track, lapMs: lap.ms, kart: lap.kart, name: myName(), trial: lap.trial, ghost: lap.rec });
      } catch (e) {
        if (!/not accepted|challenge is over|daily track/.test(e.message)) throw e;
        done(); showLapSave('kept', `That lap can't go on the board: ${String(e.message).replace('Lap not accepted: ', '')}.`); continue;   // trying again won't change it
      }
      const digest = await chainCall('submit_lap', tx => [tx.pure.string(a.track), tx.pure.u64(a.lapMs), tx.pure.string(a.kart), tx.pure.string(a.name), tx.pure.string(a.ghost),
        tx.pure.u8(a.medal), tx.pure.vector('u8', [...hexBytes(a.nonce)]), tx.pure.u64(a.expiresMs), tx.pure.vector('u8', [...hexBytes(a.sig)])]);
      done(); if (a.medal) localStorage.setItem(goldKey, '1');
      let rank = 0; try { boardCache = await readBoards(); rank = (boardCache[lap.track] || []).findIndex(e => e.player === me) + 1; } catch (e) {}
      showLapSave('saved', `Saved: <b>${rank ? '#' + rank + ' on ' : ''}${where}</b> with ${fmt(lap.ms / 1000)}${a.medal ? ' · gold trophy' : ''}${rank === 1 ? ' · record trophy' : ''}`,
        `<button type="button" data-shareblob="${a.ghost}" data-ms="${a.lapMs}" data-track="${a.track}">Challenge a friend</button>${onSui('tx', digest, 'View on Sui')}`);
    }
    ok = true;
  } catch (e) {
    console.warn('lap not saved', e);
    showLapSave('failed', `Your ${tried ? fmt(tried.ms / 1000) : 'lap'} isn't on the board yet, but it's kept on this device. ${reason(e)}`, '<button type="button" data-lap="retry">Try again</button>');
  } finally { lapSave.busy = false; }
  if (ok) saveLaps();   // a faster lap may have come in meanwhile
}
$('lapSave').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.lap === 'signin') {
    showLapSave('saving', 'Opening Google sign-in…');
    zkSignIn().then(() => { if (zk.err) showLapSave('failed', zk.msg + ' Your lap is kept on this device.', '<button type="button" data-lap="signin">Try again</button>'); });
  } else if (b.dataset.lap === 'retry') { showLapSave('saving', 'Connecting…'); comeOnline(); }
  else if (b.dataset.shareblob) shareGhost(b.dataset.shareblob, myName(), +b.dataset.ms, b.dataset.track);
});
// the connection is back, or the game was opened without one: catch up on everything that needed it
let booted = false, coming = null;
function comeOnline() {
  if (!booted) return;
  return coming = coming || (async () => {
    const late = zk.cfg === null, cfg = await zkConfig();
    renderAcct(); renderLobby();
    if (cfg) {
      if (!dailyChain && !state.daily) loadDailyDraw();
      if (late && menuNow === 'board') renderBoard();
      if (zk.finish) await zkFinish();
      if (zk.session) keepOldBests();
    }
    saveLaps();
  })().finally(() => { coming = null; });
}
addEventListener('online', comeOnline);
addEventListener('pageshow', e => { if (e.persisted && zk.busy && !zk.finish) { zk.busy = false; renderAcct(); saveLaps(); } });   // Back from Google's page without signing in
// The server only signs a cup it saw begin, so ask for a ticket at the first race. null when not signed in or offline.
async function cupTicket() {
  try {
    await zkConfig();
    if (!chain() || !zk.session) return null;
    return (await apiPost(API + '/api/cup/start', { address: zk.session.address })).ticket || null;
  } catch (e) { return null; }
}
async function chainCup(won) {
  if (!chain() || !zk.session) return;
  try {
    const ticket = await won.ticket;
    if (!ticket) throw new Error('the server could not be reached when this cup began');
    const a = await apiPost(API + '/api/cup', { address: zk.session.address, name: myName(), ticket, races: won.races });
    const digest = await chainCall('claim_cup', tx => [tx.pure.string(a.name), tx.pure.vector('u8', [...hexBytes(a.nonce)]), tx.pure.u64(a.expiresMs), tx.pure.vector('u8', [...hexBytes(a.sig)])]);
    chainToast('🏆 Snow Cup trophy minted to your Sui wallet · ' + onSui('tx', digest, 'View on Sui'), 9);
  } catch (e) { chainToast('⚠️ Cup trophy not minted: ' + reason(e), 6); }
}
// SuiNS: show a player's .sui name instead of their address when they have set one
const suiNames = new Map();
async function resolveNames(addrs) {
  const todo = [...new Set(addrs)].filter(a => a && !suiNames.has(a)).slice(0, 50);
  if (!todo.length) return;
  try {
    const d = await gql('query($k: [AddressKey!]!) { multiGetAddresses(keys: $k) { address defaultNameRecord { domain } } }', { k: todo.map(address => ({ address })) });
    for (const a of d.multiGetAddresses || []) if (a) suiNames.set(a.address, (a.defaultNameRecord && a.defaultNameRecord.domain) || '');
  } catch (e) {}
  for (const a of todo) if (!suiNames.has(a)) suiNames.set(a, '');
}
const shortAddr = a => a.slice(0, 6) + '…' + a.slice(-4);
const whoHtml = a => suiNames.get(a) ? `<span class="sns" title="${a}">${suiNames.get(a).replace(/[<&]/g, '')}</span>` : `<span title="${a}">${shortAddr(a)}</span>`;
async function readBoards() {
  const cfg = chain(); const out = { snow: [], bridge: [], circuit: [] };
  if (!cfg) return out;
  const d = await gql('query($id: SuiAddress!) { object(address: $id) { asMoveObject { contents { json } } } }', { id: cfg.rallyId });
  const j = d.object && d.object.asMoveObject && d.object.asMoveObject.contents.json;
  if (j) chainTotals = { laps: Number(j.laps_recorded), trophies: Number(j.trophies_awarded) };
  for (const b of (j && j.boards) || []) out[b.track] = b.entries.map(e => ({ player: e.player, name: e.name, kart: e.kart, lapMs: Number(e.lap_ms), ghost: e.ghost }));
  return out;
}
async function readTrophies() {
  const cfg = chain(); if (!cfg || !zk.session) return [];
  const d = await gql('query($a: SuiAddress!, $t: String!) { address(address: $a) { objects(filter: { type: $t }) { nodes { contents { json } } } } }',
    { a: zk.session.address, t: `${cfg.packageId}::rally::Trophy` });
  return ((d.address && d.address.objects && d.address.objects.nodes) || []).map(n => n.contents.json);
}
// ----- the leaderboard screen -----
let boardTrack = 'snow', boardCache = null, chainTotals = null;
function renderTotals() {
  const box = $('chainTotals'), n = (k, one, many) => `<b>${k.toLocaleString('en')}</b> ${k === 1 ? one : many}`;
  box.hidden = !chainTotals;
  if (chainTotals) box.innerHTML = `${n(chainTotals.laps, 'lap', 'laps')} and ${n(chainTotals.trophies, 'trophy', 'trophies')} recorded on Sui · ${onSui('object', chain().rallyId, 'See it on Sui')}`;
}
async function renderBoard() {
  document.querySelectorAll('[data-board]').forEach(b => { const on = b.dataset.board === boardTrack; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
  const list = $('gboard'), cfg = chain();
  if (zk.cfg === null) { list.innerHTML = `<li class="empty">${booted ? 'The leaderboard needs an internet connection. ' + offlineText() : 'Connecting…'}</li>`; return; }
  if (!cfg) { list.innerHTML = '<li class="empty">The global leaderboard needs the game server with the Sui package set up.</li>'; return; }
  if (!boardCache) list.innerHTML = '<li class="empty">Loading from Sui…</li>';
  try { boardCache = await readBoards(); } catch (e) { list.innerHTML = `<li class="empty">Could not read the leaderboard. ${reason(e)}</li>`; return; }
  renderTotals();
  const key = boardTrack === 'daily' ? dailyDef().key : boardTrack;
  await resolveNames(Object.values(boardCache).flat().map(e => e.player));
  const rows = boardCache[key] || [], me = zk.session && zk.session.address, gold = TRACKS[boardTrack] ? TRACKS[boardTrack].medals[0] * 1000 : -1;
  list.innerHTML = rows.length ? rows.map((e, i) => `<li class="${e.player === me ? 'me' : ''}"><span class="rk">${i + 1}</span>` +
    `<span>${e.name.replace(/[<&]/g, '')}${e.player === me ? ' <small>(you)</small>' : ''} <small>${(KARTS[e.kart] || KARTS.green).name} · ${whoHtml(e.player)}</small></span>` +
    `<span>${e.lapMs <= gold ? '🥇 ' : ''}${fmt(e.lapMs / 1000)}</span><button type="button" data-ghost="${i}">👻 Race</button>` +
    `<button type="button" data-share="${i}" title="Copy a link that challenges a friend to race this ghost" aria-label="Share challenge link">🔗</button></li>`).join('')
    : '<li class="empty">No laps yet. Set one in Time Trial while signed in and you could be first.</li>';
  const shelf = $('trophyShelf');
  if (!zk.session) { shelf.innerHTML = ''; return; }
  try {
    const ts = await readTrophies();
    shelf.innerHTML = ts.length ? '<span>Your trophies:</span>' + ts.map(t => `<figure>${onSui('object', t.id, `<img src="${t.image_url}" alt="${t.name}" loading="lazy" title="View on Sui">`)}<figcaption>${t.name}${t.track !== 'cup' ? ' · ' + (TRACKS[t.track] ? TRACKS[t.track].name : /^d\d{8}:/.test(t.track) ? 'Daily ' + t.track.slice(1, 5) + '-' + t.track.slice(5, 7) + '-' + t.track.slice(7, 9) : t.track) : ''}</figcaption></figure>`).join('')
      : 'No trophies yet: a gold-medal lap, a track record or a Snow Cup win mints one to your wallet.';
  } catch (e) { shelf.textContent = ''; }
}
async function raceGhost(i) {   // download the lap's replay from Walrus and race it in Time Trial
  const key = boardTrack === 'daily' ? dailyDef().key : boardTrack;
  const e = boardCache && boardCache[key] && boardCache[key][i], cfg = chain(); if (!e || !cfg) return;
  $('gboard').querySelector(`[data-ghost="${i}"]`).textContent = 'Loading…';
  try {
    const g = await fetch(`${cfg.aggregator}/v1/blobs/${e.ghost}`).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
    await raceGhostData(boardTrack, { time: g.time, s: g.s }, e.name, e.lapMs);
  } catch (err) { $('gboard').querySelector(`[data-ghost="${i}"]`).textContent = 'Failed'; }
}
async function raceGhostData(track, g, name, lapMs) {
  if (track === 'daily') return startDaily(g);
  settings.mode = 'trial'; saveSettings();
  if (currentTrack !== track) await selectTrack(track);
  ghost.data = { ...g, friend: true };   // rides along until you go back to the menu
  startRun();
  flash(`GHOST: ${name.toUpperCase()}<small>${fmt(lapMs / 1000)} · loaded from Walrus</small>`, 2.2);
}
// ----- ghost challenge links: ?ghost=<Walrus blob id>&by=<name> lets a friend race that exact lap -----
const WALRUS_AGG = 'https://aggregator.walrus-testnet.walrus.space';
const trackLabel = k => TRACKS[k] ? TRACKS[k].name : /^d\d{8}:/.test(k) ? 'the daily challenge' : k;
function ghostLink(blob, name) {
  const u = new URL(location.href.split(/[?#]/)[0]);
  u.searchParams.set('ghost', blob); if (name) u.searchParams.set('by', name.slice(0, 18));
  return u.toString();
}
async function shareGhost(blob, name, lapMs, track) {
  const url = ghostLink(blob, name), text = `Can you beat ${name}'s ${fmt(lapMs / 1000)} on ${trackLabel(track)} in Lofi Rally?`;
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ title: 'Lofi Rally ghost challenge', text, url }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText(url); chainToast('🔗 Challenge link copied. Send it to a friend!', 3.5); }
  catch (e) { window.prompt('Copy this challenge link:', url); }
}
async function openChallenge() {
  const q = new URLSearchParams(location.search), blob = q.get('ghost');
  if (!blob) return;
  q.delete('ghost'); const by = (q.get('by') || 'A friend').replace(/[<&>"]/g, '').slice(0, 18) || 'A friend'; q.delete('by');
  history.replaceState(null, '', location.pathname + (String(q) ? '?' + q : '') + location.hash);
  const card = $('challenge'), done = html => { card.innerHTML = html + '<button type="button" class="ghost" id="chNo" aria-label="Dismiss">✕</button>'; $('chNo').onclick = () => { card.hidden = true; }; };
  card.hidden = false; card.innerHTML = `<span>👻 Loading ${by}'s ghost from Walrus…</span>`;
  try {
    if (!/^[A-Za-z0-9_-]{20,100}$/.test(blob)) throw new Error('bad link');
    const agg = (chain() && chain().aggregator) || WALRUS_AGG;
    const g = await fetch(`${agg}/v1/blobs/${blob}`).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
    if (!g || g.game !== 'lofi-snow-rally' || !Array.isArray(g.s) || !(g.time > 0)) throw new Error('not a ghost from this game');
    const daily = /^d\d{8}:/.test(g.track || '');
    if (daily && g.track !== dailyDef().key) throw new Error('that daily challenge is over');
    const track = daily ? 'daily' : g.track;
    if (!daily && !TRACKS[track]) throw new Error('unknown track');
    done(`<span>👻 <b>${by}</b> challenges you: beat <b>${fmt(g.time)}</b> on ${daily ? "today's daily challenge" : TRACKS[track].name}<br><small>Their lap replay is stored on Walrus. Race it as a ghost in Time Trial.</small></span>` +
      `<button type="button" class="go" id="chGo">Race</button>`);
    $('chGo').onclick = async () => { $('chGo').disabled = true; await bootReady; card.hidden = true; raceGhostData(track, { time: g.time, s: g.s }, by, g.time * 1000); };
  } catch (e) { done(`<span>⚠️ Could not load that ghost. ${reason(e)}</span>`); }
}
$('toBoard').addEventListener('click', () => showMenu('board'));
$('boardBack').addEventListener('click', () => showMenu(menuMain));
document.querySelectorAll('[data-board]').forEach(b => b.addEventListener('click', () => { boardTrack = b.dataset.board; renderBoard(); }));
$('gboard').addEventListener('click', e => {
  const b = e.target.closest('[data-ghost]'); if (b) return raceGhost(+b.dataset.ghost);
  const s = e.target.closest('[data-share]'), key = boardTrack === 'daily' ? dailyDef().key : boardTrack;
  const row = s && boardCache && boardCache[key] && boardCache[key][+s.dataset.share];
  if (row) shareGhost(row.ghost, row.name, row.lapMs, key);
});
$('chainToast').addEventListener('click', e => { const b = e.target.closest('[data-shareblob]'); if (b) shareGhost(b.dataset.shareblob, myName(), +b.dataset.ms, b.dataset.track); });
$('acctBtn').addEventListener('click', () => {
  if (zk.session) { zk.session = null; try { localStorage.removeItem(ZK_STORE); } catch (e) {} zk.msg = 'Signed out.'; zk.err = false; renderAcct(); }
  else zkSignIn();
});
(async () => {
  try { const s = JSON.parse(localStorage.getItem(ZK_STORE) || 'null'); if (s && s.address) zk.session = s; } catch (e) {}
  await zkConfig();
  booted = true;
  renderAcct(); renderLobby();
  if (menuNow === 'board') renderBoard();
  loadDailyDraw();
  openChallenge();
  const invite = new URLSearchParams(location.search).get('room');
  if (invite && /^[A-Za-z]{4}$/.test(invite)) { $('onCode').value = invite.toUpperCase(); showMenu('online'); }
  if (zk.finish || /[#&]id_token=/.test(location.hash)) {   // back from Google
    await zkFinish();
    if (zk.session) chainToast('✅ Signed in' + (zk.session.name ? ' as <b>' + zk.session.name.replace(/[<&]/g, '') + '</b>' : '') + '. Your best laps now go on the leaderboard.', 6);
    else if (zk.err) openSign();
  }
  askSignIn();
  if (zk.session) {   // a stored sign-in only lasts until its expiry epoch
    try { if ((await suiEpoch()) > zk.session.maxEpoch) { zk.session = null; localStorage.removeItem(ZK_STORE); zk.msg = 'Your sign-in expired. Sign in again to keep saving your laps.'; renderAcct(); } } catch (e) {}
  }
  if (zk.session) { keepOldBests(); saveLaps(); }   // anything that hasn't reached the leaderboard yet
})();

// ---------- install as an app, and start offline (sw.js) ----------
// Not on a Walrus Site: its portal runs its own service worker for the site.
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost') && !/\.wal\.app$/.test(location.hostname))
  addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
let installEvt = null;
const standalone = () => matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches || navigator.standalone;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; $('installBtn').hidden = false; });
addEventListener('appinstalled', () => { installEvt = null; $('installBtn').hidden = true; });
$('installBtn').addEventListener('click', async () => {
  if (!installEvt) return;
  installEvt.prompt(); await installEvt.userChoice.catch(() => {}); installEvt = null; $('installBtn').hidden = true;
});
if (!standalone() && /iPhone|iPad|iPod/.test(navigator.userAgent)) {
  $('installNote').hidden = false;
  $('installNote').textContent = 'Play it like an app: tap Share (it may be under •••), then "Add to Home Screen". After the first visit it starts even without a connection.';
}

// ---------- full screen on phones ----------
// Browsers only allow it from a tap, so Android goes full screen on the first one, and again at each race start.
if (TOUCH && document.fullscreenEnabled && !standalone()) {
  const btn = $('fsBtn'); btn.hidden = false;
  btn.addEventListener('click', () => { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); else enterFullscreen(); });
  document.addEventListener('fullscreenchange', () => btn.setAttribute('aria-label', document.fullscreenElement ? 'Leave full screen' : 'Full screen'));
  if (/Android/.test(navigator.userAgent)) document.addEventListener('click', function first(e) {
    if (e.target.closest?.('a,input,select,textarea,#fsBtn,#installBtn,#signBtn,#signGo,#acctBtn')) return;   // these need the tap for themselves
    document.removeEventListener('click', first, true); enterFullscreen();
  }, true);
}
// iPhones have no full screen for web pages: only the Home Screen version hides the browser's bars.
if (!standalone() && /iPhone|iPod/.test(navigator.userAgent)) {
  const tip = $('homeTip'), KEY = 'lofi-rally-home-tip'; let closed = false;
  try { closed = !!localStorage.getItem(KEY); } catch (e) {}
  tip.hidden = closed;
  // browsers inside other apps (Telegram, X…) can't add to the Home Screen
  tip.firstElementChild.innerHTML = /Safari\//.test(navigator.userAgent)
    ? '<b>Full screen?</b> Tap Share (or •••), then <b>Add to Home Screen</b>.'
    : '<b>Full screen?</b> Open in Safari, tap Share, then <b>Add to Home Screen</b>.';
  tip.querySelector('button').addEventListener('click', () => { tip.hidden = true; try { localStorage.setItem(KEY, '1'); } catch (e) {} });
}

showMenu('home');
const bootReady = selectTrack('snow').then(() => { startBtn.disabled = false; applyMode(); syncOptions(); refreshBests(); bootCheck(); });
requestAnimationFrame(frame);
})();
