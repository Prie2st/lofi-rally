// Builds the folder to publish the game as a Walrus Site: the page and its public assets, with the page pointed at
// the game server for sign-in, online rooms and the leaderboard (those stay on the server; Walrus Sites are static).
//
//   node scripts/walrus-site.mjs [server-url]        default: https://lofi-snow-rally.onrender.com
//   site-builder --context=mainnet deploy ./walrus-site --epochs 30
//
// Only files tracked by git are copied, so nothing private or unlicensed (.env, the Scooter model) is published.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const API = (process.argv[2] || 'https://lofi-snow-rally.onrender.com').replace(/\/$/, '');
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const OUT = path.join(ROOT, 'walrus-site');
const SKIP = /^(server|move|blender|scripts|src|docs)\/|^\.|(^|\/)(README\.md|package\.json|render\.yaml)$/;

fs.rmSync(OUT, { recursive: true, force: true });
const files = execSync('git ls-files', { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(f => f && !SKIP.test(f));
let bytes = 0;
for (const f of files) {
  const dest = path.join(OUT, f === 'lofi-snow-rally.html' ? 'index.html' : f);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  if (f === 'lofi-snow-rally.html') {
    const html = fs.readFileSync(path.join(ROOT, f), 'utf8');
    if (!html.includes('<meta name="lofi-api" content="">')) throw new Error('lofi-api meta tag not found in the page');
    fs.writeFileSync(dest, html.replace('<meta name="lofi-api" content="">', `<meta name="lofi-api" content="${API}">`));
  } else fs.copyFileSync(path.join(ROOT, f), dest);
  bytes += fs.statSync(dest).size;
}
// Walrus Sites settings: cache the big model files, keep the page fresh
fs.writeFileSync(path.join(OUT, 'ws-resources.json'), JSON.stringify({
  headers: {
    '/index.html': { 'Cache-Control': 'no-cache' },
    ...Object.fromEntries(files.filter(f => /-model\.txt$|\.json$/.test(f)).map(f => ['/' + f, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=86400' }])),
  },
  site_name: 'Lofi Rally',
  metadata: { description: 'A 3D kart racer on Sui: zkLogin, on-chain leaderboard, Walrus ghost replays.', project_url: 'https://github.com/Prie2st/lofi-rally' },
}, null, 2));
console.log(`walrus-site/: ${files.length} files, ${(bytes / 1048576).toFixed(1)} MB, API -> ${API}`);
