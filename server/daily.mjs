// The daily challenge's draw on Sui. lofi_rally::daily::roll takes a number from Sui's random beacon once per UTC
// day; the game turns it into the day's track, kart and weather. This server makes sure today's draw exists: the
// first time someone asks after midnight UTC it sends the roll transaction itself (its own ed25519 key signs,
// Shinami Gas Station pays). Anyone could call roll; the contract only draws once a day. No packages needed:
// the transaction is BCS-encoded by hand and hashed with a small BLAKE2b below.
import crypto from 'node:crypto';
import { signerFromSeed } from './attest.mjs';

const DEFAULTS = {
  DAILY_PACKAGE_ID: '0x4d812c776be0033cc4ce86339cc00f5bea140dfa15fcbdc3c896d5f497f007d8',   // the upgrade that added daily
  DAILY_OBJECT_ID: '0x8900808f48b892412d5e2640f1de86ac8d041747b31066c410bbfb37701709ad',
  DAILY_OBJECT_VERSION: '1124159773',
};
const env = k => process.env[k] || DEFAULTS[k] || '';
const GRAPHQL = 'https://graphql.testnet.sui.io/graphql';
const GAS_URL = 'https://api.us1.shinami.com/sui/gas/v1';
const RANDOM = { id: '0x8', version: 43342337 };   // Sui's shared Random object on testnet
const CLOCK = { id: '0x6', version: 1 };
const DAY_MS = 86400000;

// ----- BLAKE2b-256 (RFC 7693); Node's crypto only has the 512-bit variant -----
const IV = [0x6a09e667f3bcc908n, 0xbb67ae8584caa73bn, 0x3c6ef372fe94f82bn, 0xa54ff53a5f1d36f1n,
  0x510e527fade682d1n, 0x9b05688c2b3e6c1fn, 0x1f83d9abfb41bd6bn, 0x5be0cd19137e2179n];
const SIGMA = [[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15],[14,10,4,8,9,15,13,6,1,12,0,2,11,7,5,3],[11,8,12,0,5,2,15,13,10,14,3,6,7,1,9,4],
  [7,9,3,1,13,12,11,14,2,6,5,10,4,0,15,8],[9,0,5,7,2,4,10,15,14,1,11,12,6,8,3,13],[2,12,6,10,0,11,8,3,4,13,7,5,15,14,1,9],
  [12,5,1,15,14,13,4,10,0,7,6,3,9,2,8,11],[13,11,7,14,12,1,3,9,5,0,15,4,8,6,2,10],[6,15,14,9,11,3,0,8,12,2,13,7,1,4,10,5],
  [10,2,8,4,7,6,1,5,15,11,9,14,3,12,13,0]];
const M64 = (1n << 64n) - 1n;
const rotr = (x, n) => ((x >> BigInt(n)) | (x << BigInt(64 - n))) & M64;
export function blake2b256(data) {
  data = Buffer.from(data);
  const h = IV.slice(); h[0] ^= 0x01010000n ^ 32n;
  const blocks = Math.max(1, Math.ceil(data.length / 128));
  for (let b = 0; b < blocks; b++) {
    const chunk = Buffer.alloc(128); data.copy(chunk, 0, b * 128, Math.min(data.length, b * 128 + 128));
    const m = []; for (let i = 0; i < 16; i++) m.push(chunk.readBigUInt64LE(i * 8));
    const last = b === blocks - 1, t = BigInt(last ? data.length : (b + 1) * 128);
    const v = [...h, ...IV]; v[12] ^= t; if (last) v[14] ^= M64;
    const G = (a, bb, c, d, x, y) => {
      v[a] = (v[a] + v[bb] + x) & M64; v[d] = rotr(v[d] ^ v[a], 32); v[c] = (v[c] + v[d]) & M64; v[bb] = rotr(v[bb] ^ v[c], 24);
      v[a] = (v[a] + v[bb] + y) & M64; v[d] = rotr(v[d] ^ v[a], 16); v[c] = (v[c] + v[d]) & M64; v[bb] = rotr(v[bb] ^ v[c], 63);
    };
    for (let r = 0; r < 12; r++) {
      const s = SIGMA[r % 10];
      G(0, 4, 8, 12, m[s[0]], m[s[1]]); G(1, 5, 9, 13, m[s[2]], m[s[3]]); G(2, 6, 10, 14, m[s[4]], m[s[5]]); G(3, 7, 11, 15, m[s[6]], m[s[7]]);
      G(0, 5, 10, 15, m[s[8]], m[s[9]]); G(1, 6, 11, 12, m[s[10]], m[s[11]]); G(2, 7, 8, 13, m[s[12]], m[s[13]]); G(3, 4, 9, 14, m[s[14]], m[s[15]]);
    }
    for (let i = 0; i < 8; i++) h[i] ^= v[i] ^ v[i + 8];
  }
  const out = Buffer.alloc(64); h.forEach((x, i) => out.writeBigUInt64LE(x, i * 8));
  return out.subarray(0, 32);
}

// ----- BCS for one Move call with shared-object inputs -----
const uleb = n => { const o = []; do { let b = n & 0x7f; n >>>= 7; if (n) b |= 0x80; o.push(b); } while (n); return Buffer.from(o); };
const str = s => Buffer.concat([uleb(Buffer.byteLength(s)), Buffer.from(s)]);
const addr = a => Buffer.from(a.replace(/^0x/, '').padStart(64, '0'), 'hex');
const u64 = n => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
const u16 = n => Buffer.from([n & 255, n >> 8]);
const shared = (o, mutable) => Buffer.concat([Buffer.from([1, 1]), addr(o.id), u64(o.version), Buffer.from([mutable ? 1 : 0])]);   // CallArg::Object(SharedObject)
/** TransactionKind::ProgrammableTransaction calling pkg::mod::fn(inputs...) */
export function moveCallKind(pkg, mod, fn, inputs) {
  return Buffer.concat([Buffer.from([0]), uleb(inputs.length), ...inputs,
    uleb(1), Buffer.from([0]), addr(pkg), str(mod), str(fn), uleb(0), uleb(inputs.length), ...inputs.map((_, i) => Buffer.concat([Buffer.from([1]), u16(i)]))]);
}

async function gql(query, variables) {
  const r = await fetch(GRAPHQL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query, variables }) });
  const d = await r.json();
  if (d.errors && d.errors.length) throw new Error(d.errors[0].message);
  return d.data;
}
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const base58 = bytes => { let n = BigInt('0x' + (Buffer.from(bytes).toString('hex') || '0')), s = ''; while (n > 0n) { s = B58[Number(n % 58n)] + s; n /= 58n; } for (const b of bytes) { if (b) break; s = '1' + s; } return s; };

async function readDaily() {
  const d = await gql('query($id: SuiAddress!) { object(address: $id) { asMoveObject { contents { json } } } }', { id: env('DAILY_OBJECT_ID') });
  const j = d.object && d.object.asMoveObject && d.object.asMoveObject.contents.json;
  if (!j) throw new Error('Daily object not found');
  const dig = typeof j.digest === 'string' ? Buffer.from(j.digest, 'base64') : Buffer.from(j.digest || []);
  return { day: Number(j.day), seed: String(j.seed), rolls: Number(j.rolls), tx: dig.length ? base58(dig) : '' };
}

let signer = null;
const getSigner = () => signer || (signer = signerFromSeed(env('RESULTS_SIGNING_SEED')));
export const serverAddress = () => '0x' + blake2b256(Buffer.concat([Buffer.from([0]), getSigner().publicKey])).toString('hex');

async function roll() {
  const kind = moveCallKind(env('DAILY_PACKAGE_ID'), 'daily', 'roll',
    [shared({ id: env('DAILY_OBJECT_ID'), version: env('DAILY_OBJECT_VERSION') }, true), shared(RANDOM, false), shared(CLOCK, false)]);
  const sender = serverAddress();
  const r = await fetch(GAS_URL, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-API-Key': env('SHINAMI_GAS_KEY') },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'gas_sponsorTransactionBlock', params: [kind.toString('base64'), sender, 20000000] }) });
  const sp = await r.json();
  if (sp.error) throw new Error('Shinami: ' + (sp.error.message || 'sponsorship failed'));
  const txBytes = Buffer.from(sp.result.txBytes, 'base64');
  const sig = getSigner().sign(blake2b256(Buffer.concat([Buffer.from([0, 0, 0]), txBytes])));   // intent: TransactionData, V0, Sui
  const userSig = Buffer.concat([Buffer.from([0]), sig, getSigner().publicKey]).toString('base64');
  const d = await gql('mutation($t: String!, $s: [String!]!) { executeTransaction(transactionDataBcs: $t, signatures: $s) { effects { status digest executionError { message } } } }',
    { t: sp.result.txBytes, s: [userSig, sp.result.signature] });
  const e = d.executeTransaction;
  if (!e || !e.effects || String(e.effects.status).toUpperCase() !== 'SUCCESS') throw new Error('roll failed: ' + JSON.stringify(e && e.effects).slice(0, 200));
  return e.effects.digest;
}

let cache = null, cacheAt = 0, rolling = null;
/** today's draw: { day, seed, rolls, tx, objectId, packageId }; rolls it first if nobody has today */
export async function currentDaily() {
  if (!env('DAILY_OBJECT_ID') || !env('DAILY_PACKAGE_ID')) return null;
  const today = Math.floor(Date.now() / DAY_MS);
  if (cache && cache.day === today && Date.now() - cacheAt < 10 * 60000) return cache;
  let d = await readDaily();
  if (d.day !== today && env('SHINAMI_GAS_KEY') && env('RESULTS_SIGNING_SEED')) {
    rolling = rolling || roll().finally(() => { rolling = null; });
    try { await rolling; } catch (e) { console.warn('daily roll:', e.message); }
    for (let i = 0; i < 5 && d.day !== today; i++) { d = await readDaily(); if (d.day !== today) await new Promise(r => setTimeout(r, 800)); }
  }
  cache = Object.assign(d, { objectId: env('DAILY_OBJECT_ID'), packageId: env('DAILY_PACKAGE_ID') }); cacheAt = Date.now();
  return cache;
}
/** the same choice the game makes from the seed (keep in step with dailyDef in the page) */
export const dailyTrack = seed => ['snow', 'bridge', 'circuit'][Number(BigInt(seed) & 0xffffffffn) % 3];
export const ymdOf = day => new Date(day * DAY_MS).toISOString().slice(0, 10).replace(/-/g, '');
