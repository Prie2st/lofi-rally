// Lofi Snow Rally server: serves the game, runs online race rooms, and handles zkLogin through Shinami.
//
// Online rooms (WebSocket at /ws, no packages needed): players create a room and get a 4-letter code, up to 4 join,
// the host picks the track and starts. Each player's game runs its own kart and sends its state ~20 times a second;
// the server relays it to the room, keeps the start time and the room list, and passes on item and finish events.
// The host's game also drives the AI rivals that fill empty grid spots.
//
// Shinami's zkLogin wallet and prover APIs must be called from a backend: they don't accept browser (CORS) requests,
// and a Wallet Services key could sign transactions for your players, so it must never reach the browser.
// This server keeps the key in an environment variable and forwards exactly two calls:
//   POST /api/zklogin/wallet  { jwt }                                              -> shinami_zkw_getOrCreateZkLoginWallet
//   POST /api/zklogin/proof   { jwt, maxEpoch, extendedEphemeralPublicKey, jwtRandomness, salt } -> shinami_zkp_createZkLoginProof
//   GET  /api/config          -> { googleClientId, network } for the game's sign-in button
//
// Setup (see .env.example):
//   SHINAMI_WALLET_KEY  a Shinami access key for Sui Testnet with Wallet Services (backend only)
//   GOOGLE_CLIENT_ID    a Google OAuth web client ID; add http://localhost:8787/ as an authorized redirect URI
//   PORT                optional, default 8787
// Run: node server/zklogin-server.mjs   (no npm install needed; Node 18+)
import http from 'node:http';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { chainConfig, handleLap, handleCup, handleCupStart, handleSponsor } from './chain.mjs';
import { Referee } from './race.mjs';
import { currentDaily } from './daily.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// tiny .env loader (KEY=value lines), so no dependency is needed
const envFile = path.join(ROOT, '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && !line.trim().startsWith('#') && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
const PORT = Number(process.env.PORT || 8787);
const KEY = process.env.SHINAMI_WALLET_KEY || '';
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '';
const NETWORK = 'testnet';
const WALLET_URL = 'https://api.us1.shinami.com/sui/zkwallet/v1';
const PROVER_URL = 'https://api.us1.shinami.com/sui/zkprover/v1';
const GOOGLE_ISS = new Set(['https://accounts.google.com', 'accounts.google.com']);

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json',
  '.css': 'text/css; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.glb': 'model/gltf-binary', '.webmanifest': 'application/manifest+json' };

function send(res, code, body, type = 'application/json') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}
function readBody(req, limit = 16 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > limit) { reject(new Error('body too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { reject(new Error('bad JSON')); } });
    req.on('error', reject);
  });
}
// Only forward JWTs that Google issued for this game's client ID. This stops anyone using the server as an open proxy
// for your Shinami key. (Shinami itself verifies the JWT signature before creating a wallet or a proof.)
function checkJwt(jwt) {
  if (typeof jwt !== 'string' || jwt.split('.').length !== 3 || jwt.length > 4096) return 'malformed token';
  let claims;
  try { claims = JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString('utf8')); } catch { return 'unreadable token'; }
  if (!GOOGLE_ISS.has(claims.iss)) return 'token is not from Google';
  if (claims.aud !== GOOGLE_CLIENT_ID) return 'token is for a different app';
  if (typeof claims.exp === 'number' && claims.exp * 1000 < Date.now() - 60_000) return 'token expired: sign in again';
  return null;
}
async function shinami(url, method, params) {
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-API-Key': KEY },
    body: JSON.stringify({ jsonrpc: '2.0', method, params, id: 1 }),
  });
  const data = await r.json().catch(() => ({}));
  if (data.error) {
    const e = new Error(data.error.message || 'Shinami error'); e.code = data.error.code; throw e;
  }
  if (!r.ok) throw new Error('Shinami HTTP ' + r.status);
  return data.result;
}
// a light per-IP limit (Shinami also allows only two proofs per address per minute)
const hits = new Map();
function limited(ip) {
  const now = Date.now(), list = (hits.get(ip) || []).filter(t => now - t < 60_000);
  list.push(now); hits.set(ip, list);
  return list.length > 20;
}

// Static files: compressed once (Brotli, else gzip) and kept in memory, with ETags and caching. The 3D models are
// base64 text (the artifact host can't serve binary), which compresses back down to roughly binary size.
// Compression runs on zlib's thread pool (never blocking the server), and every file is warmed up at start, so a
// freshly woken instance keeps answering (a blocked event loop is what made Render return 502s).
const staticCache = new Map();
const brAsync = (buf, q) => new Promise((ok, no) => zlib.brotliCompress(buf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: q, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: buf.length } }, (e, r) => e ? no(e) : ok(r)));
const gzAsync = buf => new Promise((ok, no) => zlib.gzip(buf, { level: 6 }, (e, r) => e ? no(e) : ok(r)));
function loadStatic(file) {   // -> promise of the cache entry (shared while it is being built)
  return new Promise((ok, no) => fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return ok(null);
    const c = staticCache.get(file);
    if (c && c.mtime === st.mtimeMs) return c.ready.then(() => ok(c), no);
    const entry = { mtime: st.mtimeMs, etag: '"' + st.size.toString(36) + '-' + Math.round(st.mtimeMs).toString(36) + '"' };
    entry.ready = fs.promises.readFile(file).then(async raw => {
      const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
      const squeeze = /^(text|application\/json|image\/svg)/.test(type) && raw.length > 1024;
      Object.assign(entry, { raw, type, br: null, gz: null });
      if (squeeze) {
        const [br, gz] = await Promise.all([brAsync(raw, raw.length > 2e6 ? 7 : 9), gzAsync(raw)]);
        entry.br = br; entry.gz = gz;
      }
    });
    staticCache.set(file, entry);
    entry.ready.then(() => ok(entry), e => { staticCache.delete(file); no(e); });
  }));
}
function serveStatic(req, res, file) {
  loadStatic(file).then(c => {
    if (!c) return send(res, 404, 'not found', 'text/plain');
    const cache = /(\.html|sw\.js|\.webmanifest)$/.test(file) ? 'no-cache' : /(-model\.txt|\.json|\.png)$/.test(file) ? 'public, max-age=86400, stale-while-revalidate=604800' : 'public, max-age=3600';
    const headers = { 'Content-Type': c.type, 'Cache-Control': cache, ETag: c.etag, Vary: 'Accept-Encoding', 'X-Raw-Length': String(c.raw.length),
      'Access-Control-Expose-Headers': 'X-Raw-Length' };
    if (req.headers['if-none-match'] === c.etag) { res.writeHead(304, headers); return res.end(); }
    const ae = String(req.headers['accept-encoding'] || '');
    let body = c.raw;
    if (c.br && /\bbr\b/.test(ae)) { body = c.br; headers['Content-Encoding'] = 'br'; }
    else if (c.gz && /\bgzip\b/.test(ae)) { body = c.gz; headers['Content-Encoding'] = 'gzip'; }
    headers['Content-Length'] = body.length;
    res.writeHead(200, headers);
    res.end(req.method === 'HEAD' ? undefined : body);
  }, () => send(res, 500, 'read error', 'text/plain'));
}
// warm up: compress the page and every model one after another in the background right after start
function warmStatic() {
  const files = [];
  for (const dir of [ROOT, path.join(ROOT, 'tracks')]) {
    try { for (const f of fs.readdirSync(dir)) if (/(\.html|\.css|-model\.txt|\.json)$/.test(f) && !/^package/.test(f)) files.push(path.join(dir, f)); } catch (e) {}
  }
  const t0 = Date.now();
  files.sort((a, b) => (/\.html$/.test(b) - /\.html$/.test(a)));   // the page first
  files.reduce((p, f) => p.then(() => loadStatic(f).catch(() => {})), Promise.resolve())
    .then(() => console.log(`warmed ${files.length} static files in ${((Date.now() - t0) / 1000).toFixed(1)} s`));
}

// the game can also be served from elsewhere (its Walrus Site): those pages may call the API across origins
const ALLOW = (process.env.ALLOW_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
const allowedOrigin = o => !!o && (ALLOW.includes(o) || /^https:\/\/[a-z0-9-]+\.wal\.app$/.test(o) || /^http:\/\/(localhost|127\.0\.0\.1|[a-z0-9-]+\.localhost)(:\d+)?$/.test(o));

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.startsWith('/api/') && allowedOrigin(req.headers.origin)) {
    res.setHeader('Access-Control-Allow-Origin', req.headers.origin); res.setHeader('Vary', 'Origin');
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' });
      return res.end();
    }
  }
  try {
    if (url.pathname === '/api/config' && req.method === 'GET') {
      return send(res, 200, { googleClientId: GOOGLE_CLIENT_ID, network: NETWORK, ready: !!(KEY && GOOGLE_CLIENT_ID), chain: chainConfig() });
    }
    // today's daily challenge, drawn by sui::random (rolled here first if nobody has drawn today yet)
    if (url.pathname === '/api/daily' && req.method === 'GET') {
      const d = await currentDaily().catch(e => { console.warn('daily:', e.message); return null; });
      return d ? send(res, 200, d) : send(res, 503, { error: 'The on-chain daily draw is not set up' });
    }
    // on-chain leaderboard: checked laps (ghost stored on Walrus) and cup wins get a signed result; Shinami pays the gas
    const chainRoutes = { '/api/lap': handleLap, '/api/cup/start': handleCupStart, '/api/cup': handleCup, '/api/sponsor': handleSponsor };
    if (Object.hasOwn(chainRoutes, url.pathname)) {
      if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
      if (limited(req.socket.remoteAddress || '')) return send(res, 429, { error: 'Too many requests, wait a minute' });
      const body = await readBody(req, url.pathname === '/api/lap' || url.pathname === '/api/cup' ? 512 * 1024 : 32 * 1024);   // these two carry replays
      const [code, out] = await chainRoutes[url.pathname](body);
      return send(res, code, out);
    }
    if (url.pathname === '/api/zklogin/wallet' || url.pathname === '/api/zklogin/proof') {
      if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
      if (!KEY || !GOOGLE_CLIENT_ID) return send(res, 503, { error: 'Server is missing SHINAMI_WALLET_KEY or GOOGLE_CLIENT_ID' });
      if (limited(req.socket.remoteAddress || '')) return send(res, 429, { error: 'Too many requests, wait a minute' });
      const body = await readBody(req);
      const bad = checkJwt(body.jwt);
      if (bad) return send(res, 400, { error: bad });
      if (url.pathname.endsWith('/wallet')) {
        const w = await shinami(WALLET_URL, 'shinami_zkw_getOrCreateZkLoginWallet', [body.jwt]);
        return send(res, 200, { address: w.address, salt: String(w.salt), subWallet: w.subWallet });
      }
      const { maxEpoch, extendedEphemeralPublicKey, jwtRandomness, salt } = body;
      if (![maxEpoch, extendedEphemeralPublicKey, jwtRandomness, salt].every(v => typeof v === 'string' && v.length < 200))
        return send(res, 400, { error: 'missing proof inputs' });
      const p = await shinami(PROVER_URL, 'shinami_zkp_createZkLoginProof', [body.jwt, maxEpoch, extendedEphemeralPublicKey, jwtRandomness, salt]);
      return send(res, 200, { zkProof: p.zkProof });
    }
    // static files from the project folder; "/" is the game
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'not allowed' });
    let rel = decodeURIComponent(url.pathname);
    if (rel === '/' || rel === '/index.html') rel = '/lofi-snow-rally.html';
    const file = path.join(ROOT, rel);
    if (!file.startsWith(ROOT + path.sep) || /[\\/]\.(env|git|claude)/.test(rel) || rel.includes('/server/')) return send(res, 404, 'not found', 'text/plain');
    return serveStatic(req, res, file);
  } catch (e) {
    const code = e.code === -32012 ? 429 : 502;
    send(res, code, { error: e.message, code: e.code });
  }
});
// ---------------------------------------------------------------------------------------------------------------
// Minimal WebSocket server (RFC 6455): text frames, ping/pong, close. Messages here are small JSON objects.
// ---------------------------------------------------------------------------------------------------------------
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const SILENT = 70_000;   // ms without a word from a browser before its connection counts as lost
function wsFrame(str) {
  const data = Buffer.from(str, 'utf8'), n = data.length;
  const head = n < 126 ? Buffer.from([0x81, n]) : n < 65536 ? Buffer.from([0x81, 126, n >> 8, n & 255]) : null;
  if (!head) return null;   // nothing we send is that big
  return Buffer.concat([head, data]);
}
function wsAccept(req, socket) {
  const key = req.headers['sec-websocket-key'];
  if (!key || (req.headers.upgrade || '').toLowerCase() !== 'websocket') { socket.destroy(); return null; }
  const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  socket.setNoDelay(true);
  const conn = { socket, buf: Buffer.alloc(0), open: true, seen: Date.now(), onmsg: null, onclose: null };
  conn.send = obj => { if (!conn.open) return; const f = wsFrame(JSON.stringify(obj)); if (f) socket.write(f); };
  conn.close = () => { if (!conn.open) return; conn.open = false; try { socket.end(Buffer.from([0x88, 0])); setTimeout(() => socket.destroy(), 2000).unref(); } catch {} conn.onclose && conn.onclose(); };
  // ping every 25 s: keeps proxies from closing a quiet connection, and finds players whose network is gone (browsers
  // answer pings by themselves, even in a background tab)
  const beat = setInterval(() => {
    if (!conn.open) return clearInterval(beat);
    if (Date.now() - conn.seen > SILENT) return conn.close();
    socket.write(Buffer.from([0x89, 0]));
  }, 25_000);
  beat.unref();
  socket.on('data', chunk => {
    conn.seen = Date.now();
    conn.buf = Buffer.concat([conn.buf, chunk]);
    if (conn.buf.length > 64 * 1024) return conn.close();   // a client flooding us
    while (conn.buf.length >= 2) {
      const b0 = conn.buf[0], b1 = conn.buf[1], op = b0 & 15, masked = b1 & 128;
      let len = b1 & 127, off = 2;
      if (len === 126) { if (conn.buf.length < 4) return; len = conn.buf.readUInt16BE(2); off = 4; }
      else if (len === 127) return conn.close();
      if (!masked) return conn.close();   // browsers always mask
      if (conn.buf.length < off + 4 + len) return;
      const mask = conn.buf.subarray(off, off + 4), payload = Buffer.from(conn.buf.subarray(off + 4, off + 4 + len));
      for (let i = 0; i < len; i++) payload[i] ^= mask[i & 3];
      conn.buf = conn.buf.subarray(off + 4 + len);
      if (op === 8) return conn.close();
      if (op === 9) { socket.write(Buffer.concat([Buffer.from([0x8a, payload.length]), payload])); continue; }
      if (op !== 1) continue;
      let msg; try { msg = JSON.parse(payload.toString('utf8')); } catch { continue; }
      conn.onmsg && conn.onmsg(msg);
    }
  });
  socket.on('close', () => { if (conn.open) { conn.open = false; conn.onclose && conn.onclose(); } });
  socket.on('error', () => {});
  return conn;
}

// ---------------------------------------------------------------------------------------------------------------
// Rooms
// ---------------------------------------------------------------------------------------------------------------
// host: who runs the lobby. pilot: whose game drives the AI rivals during a race.
const rooms = new Map();   // code -> { code, host, pilot, track, diff, state, players: Map(id -> player), startAt, ref, finished }
const COLORS = ['#e5484d', '#2ec4b6', '#9b5de5', '#ffb703'];
const TRACK_IDS = new Set(['snow', 'bridge', 'circuit']), DIFFS = new Set(['chill', 'normal', 'blizzard']);
const DRIVER_IDS = new Set(['lofi', 'chilly', 'boulder', 'wally', 'slush']);
const KART_IDS = new Set(['green', 'pink', 'red', 'blue', 'frame', 'vespa', 'candy', 'donut', 'berry', 'choc', 'mint']), FUR_IDS = new Set(['classic', 'frost', 'sunset', 'midnight']);
let nextId = 1;
// Online races stay peer-driven (each game runs its own kart); race.mjs refuses what no real kart can do.
function rateOk(player, now) {   // at most ~40 messages a second per player
  if (now - (player.rateT || 0) > 1000) { player.rateT = now; player.rateN = 0; }
  return ++player.rateN <= 40;
}
const clean = (v, n) => String(v == null ? '' : v).replace(/[<>&"'`]/g, '').trim().slice(0, n);
function newCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  for (let k = 0; k < 50; k++) { const c = Array.from({ length: 4 }, () => A[crypto.randomInt(A.length)]).join(''); if (!rooms.has(c)) return c; }
  return null;
}
function roomView(room) {
  return { code: room.code, host: room.host, pilot: room.pilot, track: room.track, diff: room.diff, state: room.state, public: !!room.public,
    players: [...room.players.values()].map(p => ({ id: p.id, name: p.name, kart: p.kart, driver: p.driver, fur: p.fur, addr: p.addr, ready: p.ready, color: p.color, away: !!(p.gone || p.retired) })) };
}
function broadcast(room, msg, except) { for (const p of room.players.values()) if (p !== except) p.conn.send(msg); }
const sendRoom = room => broadcast(room, { t: 'room', room: roomView(room) });
function playerFrom(conn, msg) {
  return { id: nextId++, conn, name: clean(msg.name, 18) || 'Guest', kart: KART_IDS.has(msg.kart) ? msg.kart : 'green',
    driver: DRIVER_IDS.has(msg.driver) ? msg.driver : 'lofi',
    fur: FUR_IDS.has(msg.fur) ? msg.fur : 'classic', addr: /^0x[0-9a-f]{64}$/.test(msg.addr || '') ? msg.addr : '', ready: false, color: COLORS[0],
    key: crypto.randomBytes(16).toString('hex'), gone: 0, retired: false };   // key: proves it's the same player coming back
}
function leave(player) {
  const room = player.room; if (!room) return;
  room.players.delete(player.id); player.room = null;
  if (!room.players.size) { clearTimeout(room.timer); rooms.delete(room.code); return; }
  pickRoles(room);
  broadcast(room, { t: 'left', id: player.id });
  sendRoom(room);
  maybeBackToLobby(room);
}
// someone who is here must run the lobby, and someone still on the track must drive the rivals
function pickRoles(room) {
  const here = [...room.players.values()].filter(p => !p.gone);
  if (!here.length) return;   // nobody is connected: keep the roles for whoever comes back
  if (!here.some(p => p.id === room.host)) room.host = here[0].id;
  if (!here.some(p => p.id === room.pilot && !p.retired)) room.pilot = (here.find(p => !p.retired) || here[0]).id;
}
function toLobby(room) {
  clearTimeout(room.timer); room.state = 'lobby';
  for (const p of room.players.values()) { p.ready = false; p.retired = false; }
  sendRoom(room);
}
function maybeBackToLobby(room) {   // everyone is home (or has been gone too long to wait for): back to the lobby
  if (room.state !== 'racing') return;
  const all = [...room.players.values()], here = all.filter(p => !p.gone);
  const waiting = all.some(p => !room.finished.has(p.id) && (!p.gone || Date.now() - p.gone < WAIT_FOR));
  if (!here.length || waiting) return;
  clearTimeout(room.timer);
  room.timer = setTimeout(() => toLobby(room), 1500);
}
// ----- a dropped connection: the player keeps their place while the race is on, and can come back with `resume` -----
const WAIT_FOR = 20_000, KEEP_IN_LOBBY = 30_000, KEEP_ALONE = 180_000;
function drop(player) {
  const room = player.room; if (!room) return;
  if (room.state !== 'racing') return leave(player);
  player.gone = Date.now();
  pickRoles(room);
  broadcast(room, { t: 'away', id: player.id, on: true });
  sendRoom(room);
  const check = () => {
    if (!player.gone || player.room !== room) return;   // back, or already removed
    const away = Date.now() - player.gone, anyone = [...room.players.values()].some(p => !p.gone);
    if (room.state === 'racing' ? !anyone && away > KEEP_ALONE : away > KEEP_IN_LOBBY) return leave(player);
    maybeBackToLobby(room);
    player.check = setTimeout(check, 5000);
  };
  clearTimeout(player.check); player.check = setTimeout(check, 5000);
}
function resume(conn, msg) {
  const room = rooms.get(clean(msg.code, 4).toUpperCase()), player = room && room.players.get(msg.id);
  if (!player || typeof msg.key !== 'string' || msg.key !== player.key) return conn.send({ t: 'resume-fail' });
  const old = player.conn;
  if (old !== conn) {
    old.player = { id: 0, conn: old, room: null };   // the old connection may not have noticed it is dead yet
    old.close();
  }
  conn.player = player; player.conn = conn; player.gone = 0; clearTimeout(player.check);
  pickRoles(room);
  conn.send({ t: 'resumed', you: player.id, startAt: room.startAt, room: roomView(room) });
  if (!player.retired) broadcast(room, { t: 'away', id: player.id, on: false }, player);
  sendRoom(room);
}
function handle(conn, player, msg) {
  if (!msg || typeof msg.t !== 'string') return;
  const room = player.room;
  switch (msg.t) {
    case 'time': return conn.send({ t: 'time', c: msg.c, s: Date.now() });   // clock sync
    case 'quick':   // join any public room with space, else open a new public one
    case 'create': case 'join': {
      if (msg.t === 'quick') {
        const open = [...rooms.values()].find(x => x.public && x.state === 'lobby' && x.players.size < 4);
        msg = open ? Object.assign({}, msg, { t: 'join', code: open.code }) : Object.assign({}, msg, { t: 'create', public: true });
      }
      if (room) leave(player);
      Object.assign(player, playerFrom(conn, msg), { id: player.id });
      let r;
      if (msg.t === 'create') {
        const code = newCode(); if (!code) return conn.send({ t: 'error', msg: 'Could not make a room, try again' });
        r = { code, host: player.id, pilot: player.id, track: TRACK_IDS.has(msg.track) ? msg.track : 'snow', diff: 'normal', state: 'lobby', players: new Map(), public: !!msg.public };
        rooms.set(code, r);
      } else {
        r = rooms.get(clean(msg.code, 4).toUpperCase());
        if (!r) return conn.send({ t: 'error', msg: 'No room with that code' });
        if (r.players.size >= 4) return conn.send({ t: 'error', msg: 'That room is full (4 players)' });
        if (r.state === 'racing') return conn.send({ t: 'error', msg: 'That room is mid-race, try again in a moment' });
      }
      const used = new Set([...r.players.values()].map(p => p.color));
      player.color = COLORS.find(c => !used.has(c)) || COLORS[0];
      r.players.set(player.id, player); player.room = r;
      conn.send({ t: 'joined', you: player.id, key: player.key, room: roomView(r) });
      return sendRoom(r);
    }
    case 'leave': return leave(player);
    case 'resume': return room ? undefined : resume(conn, msg);
  }
  if (!room) return;
  switch (msg.t) {
    case 'set':   // a player's own choices
      if (KART_IDS.has(msg.kart)) player.kart = msg.kart;
      if (DRIVER_IDS.has(msg.driver)) player.driver = msg.driver;
      if (FUR_IDS.has(msg.fur)) player.fur = msg.fur;
      if (typeof msg.ready === 'boolean') player.ready = msg.ready;
      if (msg.name != null) player.name = clean(msg.name, 18) || player.name;
      return sendRoom(room);
    case 'host':  // the host's choices
      if (room.host !== player.id || room.state !== 'lobby') return;
      if (TRACK_IDS.has(msg.track)) room.track = msg.track;
      if (DIFFS.has(msg.diff)) room.diff = msg.diff;
      for (const p of room.players.values()) p.ready = false;
      return sendRoom(room);
    case 'start': {
      if (room.host !== player.id || room.state !== 'lobby') return;
      for (const p of [...room.players.values()]) if (p.gone) leave(p);   // no empty karts on the grid
      const humans = [...room.players.values()];
      room.pilot = player.id;
      // grid spots front to back: AI rivals first, then the players in the order they joined
      const ai = Array.from({ length: 4 - humans.length }, (_, k) => 'ai' + k);
      room.state = 'racing'; room.finished = new Set(); room.startAt = Date.now() + 6500; room.ref = new Referee(room.track, room.startAt);
      broadcast(room, { t: 'start', track: room.track, diff: room.diff, startAt: room.startAt, grid: [...ai, ...humans.map(p => 'p' + p.id)], room: roomView(room) });
      clearTimeout(room.timer);
      room.timer = setTimeout(() => toLobby(room), 12 * 60 * 1000);
      return;
    }
    case 's': {   // kart states, 20 per second: relay the believable ones
      if (room.state !== 'racing') return;
      const now = Date.now();
      if (!rateOk(player, now) || typeof msg.ts !== 'number' || Math.abs(msg.ts - now) > 5000) return;
      // a finish time the server had to correct also goes back to the game that sent it, so everyone sees one result
      const check = (key, st) => {
        const seen = room.ref.karts.get(key), before = seen ? seen.fin : null, out = room.ref.state(key, st, msg.ts, now);
        const k = room.ref.karts.get(key);
        if (out && before == null && out.fin != null && k.adjusted) conn.send({ t: 'fin', k: key, time: out.fin });
        return out;
      };
      const me = check('p' + player.id, msg.me);
      if (!me) return;
      let ai;
      if (room.pilot === player.id && Array.isArray(msg.ai))
        ai = msg.ai.slice(0, 4).filter(a => a && /^ai[0-2]$/.test(a.k)).map(a => check(a.k, a)).filter(Boolean);
      return broadcast(room, { t: 's', id: player.id, ts: msg.ts, me, ai }, player);
    }
    case 'ev':    // item and race events
      if (room.state !== 'racing') return;
      if (!['use', 'emote', 'gone', 'fin'].includes(msg.k)) return;
      // players act only for their own kart; the pilot also acts for the rivals its game drives
      if (msg.k !== 'gone' && msg.who !== 'p' + player.id && !(msg.k === 'use' && room.pilot === player.id && /^ai[0-2]$/.test(msg.who))) return;
      if (msg.k === 'use' && !room.ref.item(msg.who, Date.now())) return;
      if (msg.k === 'fin') {   // only says this player is done, for the lobby; the time others see comes from the checked states
        room.finished.add(player.id);
        return maybeBackToLobby(room);
      }
      return broadcast(room, Object.assign({}, msg, { t: 'ev', from: player.id }), player);
    case 'lobby': // the host takes everyone back to the lobby early
      if (room.host !== player.id) return;
      return toLobby(room);
    case 'retire':   // left the race but not the room: their kart goes, and someone else drives the rivals
      if (room.state !== 'racing' || player.retired) return;
      player.retired = true; room.finished.add(player.id);
      pickRoles(room);
      broadcast(room, { t: 'away', id: player.id, on: true, quit: true }, player);
      sendRoom(room);
      return maybeBackToLobby(room);
  }
}
server.on('upgrade', (req, socket) => {
  if (new URL(req.url, 'http://localhost').pathname !== '/ws') return socket.destroy();
  const conn = wsAccept(req, socket); if (!conn) return;
  conn.player = { id: nextId++, conn, room: null };
  let budget = 60, last = Date.now();   // at most ~60 messages per second per player
  conn.onmsg = msg => {
    const now = Date.now(); budget = Math.min(60, budget + (now - last) * 0.06); last = now;
    if (budget < 1) return; budget--;
    try { handle(conn, conn.player, msg); } catch (e) { console.error('room error', e); }
  };
  conn.onclose = () => drop(conn.player);
  conn.send({ t: 'hello' });
});

server.listen(PORT, () => {
  warmStatic();
  console.log(`Lofi Snow Rally on http://localhost:${PORT}/  (zkLogin ${KEY && GOOGLE_CLIENT_ID ? 'ready' : 'NOT configured: set SHINAMI_WALLET_KEY and GOOGLE_CLIENT_ID in .env'})`);
});
