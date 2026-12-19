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
import { chainConfig, handleLap, handleCup, handleSponsor } from './chain.mjs';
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
    if (['/api/lap', '/api/cup', '/api/sponsor'].includes(url.pathname)) {
      if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
      if (limited(req.socket.remoteAddress || '')) return send(res, 429, { error: 'Too many requests, wait a minute' });
      const body = await readBody(req, url.pathname === '/api/lap' ? 512 * 1024 : 32 * 1024);
      const [code, out] = url.pathname === '/api/lap' ? await handleLap(body) : url.pathname === '/api/cup' ? await handleCup(body) : await handleSponsor(body);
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
  const conn = { socket, buf: Buffer.alloc(0), open: true, onmsg: null, onclose: null };
  conn.send = obj => { if (!conn.open) return; const f = wsFrame(JSON.stringify(obj)); if (f) socket.write(f); };
  conn.close = () => { if (!conn.open) return; conn.open = false; try { socket.end(Buffer.from([0x88, 0])); } catch {} conn.onclose && conn.onclose(); };
  socket.on('data', chunk => {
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
const rooms = new Map();   // code -> { code, host, track, diff, state, players: Map(id -> player), started }
const COLORS = ['#e5484d', '#2ec4b6', '#9b5de5', '#ffb703'];
const TRACK_IDS = new Set(['snow', 'bridge', 'circuit']), DIFFS = new Set(['chill', 'normal', 'blizzard']);
const DRIVER_IDS = new Set(['lofi', 'chilly', 'boulder', 'wally', 'slush']);
const KART_IDS = new Set(['green', 'pink', 'red', 'blue', 'frame', 'vespa', 'candy', 'donut', 'berry', 'choc', 'mint']), FUR_IDS = new Set(['classic', 'frost', 'sunset', 'midnight']);
let nextId = 1;
// Online races stay peer-driven (each game runs its own kart), but the server refuses what no real kart can do:
// malformed states, flooding, teleporting, finishing faster than the track allows, and item spam.
const RACE = { snow: { laps: 3, minLap: 15000 }, bridge: { laps: 3, minLap: 18000 }, circuit: { laps: 2, minLap: 60000 } };
const MAX_SPEED = 80;       // m/s, above any boost
const RESET_JUMP = 70;      // m: "reset to the trail" may move a kart this far
const STATE_KEYS = ['x', 'y', 'z', 'h', 'vf', 'vl'];
const okState = s => !!s && typeof s === 'object' && STATE_KEYS.every(k => typeof s[k] === 'number' && isFinite(s[k])) &&
  Math.abs(s.x) < 5000 && Math.abs(s.z) < 5000 && Math.abs(s.y) < 500 && Math.abs(s.vf) < 120 &&
  (s.lap == null || (Number.isInteger(s.lap) && s.lap >= 0 && s.lap <= 10));
/** true if this kart state is believable after the last one we relayed for the same kart */
function plausible(track, key, st, ts, now) {
  const last = track.get(key);
  if (!last) { track.set(key, { x: st.x, z: st.z, ts, now, jumps: 0, refused: 0 }); return true; }
  const dt = Math.max(0.05, (ts - last.ts) / 1000, (now - last.now) / 1000);
  const d = Math.hypot(st.x - last.x, st.z - last.z);
  if (d > MAX_SPEED * dt + 4) {
    if (d > RESET_JUMP && ++last.refused < 4) return false;   // a teleport: refuse (a few in a row means real lag: accept)
    last.jumps++;
  }
  Object.assign(last, { x: st.x, z: st.z, ts, now, refused: 0 });
  return true;
}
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
  return { code: room.code, host: room.host, track: room.track, diff: room.diff, state: room.state, public: !!room.public,
    players: [...room.players.values()].map(p => ({ id: p.id, name: p.name, kart: p.kart, driver: p.driver, fur: p.fur, addr: p.addr, ready: p.ready, color: p.color })) };
}
function broadcast(room, msg, except) { for (const p of room.players.values()) if (p !== except) p.conn.send(msg); }
const sendRoom = room => broadcast(room, { t: 'room', room: roomView(room) });
function playerFrom(conn, msg) {
  return { id: nextId++, conn, name: clean(msg.name, 18) || 'Guest', kart: KART_IDS.has(msg.kart) ? msg.kart : 'green',
    driver: DRIVER_IDS.has(msg.driver) ? msg.driver : 'lofi',
    fur: FUR_IDS.has(msg.fur) ? msg.fur : 'classic', addr: /^0x[0-9a-f]{64}$/.test(msg.addr || '') ? msg.addr : '', ready: false, color: COLORS[0] };
}
function leave(player) {
  const room = player.room; if (!room) return;
  room.players.delete(player.id); player.room = null;
  if (!room.players.size) { rooms.delete(room.code); return; }
  if (room.host === player.id) room.host = room.players.keys().next().value;   // the next player becomes host
  if (room.state === 'racing' && room.finished && [...room.players.keys()].every(id => room.finished.has(id))) {
    clearTimeout(room.timer); room.state = 'lobby'; for (const p of room.players.values()) p.ready = false;
  }
  broadcast(room, { t: 'left', id: player.id });
  sendRoom(room);
}
function maybeBackToLobby(room) {   // everyone is home: back to the lobby
  if (![...room.players.keys()].every(id => room.finished.has(id))) return;
  clearTimeout(room.timer);
  room.timer = setTimeout(() => { room.state = 'lobby'; for (const p of room.players.values()) p.ready = false; sendRoom(room); }, 1500);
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
        r = { code, host: player.id, track: TRACK_IDS.has(msg.track) ? msg.track : 'snow', diff: 'normal', state: 'lobby', players: new Map(), public: !!msg.public };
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
      conn.send({ t: 'joined', you: player.id, room: roomView(r) });
      return sendRoom(r);
    }
    case 'leave': return leave(player);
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
      const humans = [...room.players.values()];
      // grid spots front to back: AI rivals first, then the players in the order they joined
      const ai = Array.from({ length: 4 - humans.length }, (_, k) => 'ai' + k);
      room.state = 'racing'; room.finished = new Set(); room.startAt = Date.now() + 6500; room.karts = new Map(); room.itemsAt = new Map();
      for (const p of room.players.values()) p.suspect = false;
      broadcast(room, { t: 'start', track: room.track, diff: room.diff, startAt: room.startAt, grid: [...ai, ...humans.map(p => 'p' + p.id)], room: roomView(room) });
      clearTimeout(room.timer);
      room.timer = setTimeout(() => { room.state = 'lobby'; for (const p of room.players.values()) p.ready = false; sendRoom(room); }, 12 * 60 * 1000);
      return;
    }
    case 's': {   // kart states, 20 per second: relay the believable ones
      if (room.state !== 'racing') return;
      const now = Date.now();
      if (!rateOk(player, now) || typeof msg.ts !== 'number' || Math.abs(msg.ts - now) > 5000 || !okState(msg.me)) return;
      if (!plausible(room.karts, 'p' + player.id, msg.me, msg.ts, now)) return;
      const kartState = room.karts.get('p' + player.id);
      if (kartState.jumps > 8) player.suspect = true;
      let ai;
      if (room.host === player.id && Array.isArray(msg.ai))
        ai = msg.ai.slice(0, 4).filter(a => a && /^ai[0-3]$/.test(a.k) && okState(a) && plausible(room.karts, a.k, a, msg.ts, now));
      return broadcast(room, { t: 's', id: player.id, ts: msg.ts, me: msg.me, ai }, player);
    }
    case 'ev':    // item and race events
      if (room.state !== 'racing') return;
      if (msg.k === 'use') {   // one item every 0.3 s per kart at most
        const k = String(msg.who), now = Date.now();
        if ((room.itemsAt.get(k) || 0) > now - 300) return;
        room.itemsAt.set(k, now);
      }
      if (msg.k === 'fin' && !(typeof msg.who === 'string' && msg.who.startsWith('ai'))) {
        room.finished.add(player.id);
        // no one finishes faster than every lap at the track's minimum, and a kart that kept teleporting doesn't finish
        const r = RACE[room.track], elapsed = Date.now() - room.startAt;
        if (player.suspect || (r && elapsed < r.laps * r.minLap * 0.95)) { maybeBackToLobby(room); return; }
        maybeBackToLobby(room);
      }
      return broadcast(room, Object.assign({}, msg, { t: 'ev', from: player.id }), player);
    case 'lobby': // the host takes everyone back to the lobby early
      if (room.host !== player.id) return;
      room.state = 'lobby'; for (const p of room.players.values()) p.ready = false; clearTimeout(room.timer);
      return sendRoom(room);
  }
}
server.on('upgrade', (req, socket) => {
  if (new URL(req.url, 'http://localhost').pathname !== '/ws') return socket.destroy();
  const conn = wsAccept(req, socket); if (!conn) return;
  const player = { id: nextId++, conn, room: null };
  let budget = 60, last = Date.now();   // at most ~60 messages per second per player
  conn.onmsg = msg => {
    const now = Date.now(); budget = Math.min(60, budget + (now - last) * 0.06); last = now;
    if (budget < 1) return; budget--;
    try { handle(conn, player, msg); } catch (e) { console.error('room error', e); }
  };
  conn.onclose = () => leave(player);
  conn.send({ t: 'hello' });
});

server.listen(PORT, () => {
  warmStatic();
  console.log(`Lofi Snow Rally on http://localhost:${PORT}/  (zkLogin ${KEY && GOOGLE_CLIENT_ID ? 'ready' : 'NOT configured: set SHINAMI_WALLET_KEY and GOOGLE_CLIENT_ID in .env'})`);
});
