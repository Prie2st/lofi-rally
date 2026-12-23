// Builds lofi-snow-rally.html (the page the server and the Walrus Site serve) from the sources in src/:
//   src/00-head.html     <head> up to <style>
//   src/css/*.css        the styles, in file-name order
//   src/10-body.html     </style> … the page markup … the opening <script>
//   src/js/*.js          the game, one file per part, in file-name order (they share one scope: the page's IIFE)
//   src/99-tail.html     the closing tags
//
//   node scripts/build.mjs            write the page
//   node scripts/build.mjs --check    fail if the page is not up to date with src/ (run before committing)
//   node scripts/build.mjs --watch    rebuild whenever a file in src/ changes
// No packages needed. Edit src/, not the built page.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const SRC = path.join(ROOT, 'src'), OUT = path.join(ROOT, 'lofi-snow-rally.html');
const lf = s => s.replace(/\r\n/g, '\n');
const read = f => lf(fs.readFileSync(path.join(SRC, f), 'utf8'));
const dir = (d, ext) => fs.readdirSync(path.join(SRC, d)).filter(f => f.endsWith(ext)).sort().map(f => path.join(d, f));

function build() {
  const parts = ['00-head.html', ...dir('css', '.css'), '10-body.html', ...dir('js', '.js')];
  // the page always comes fresh but its stylesheet is cached: a version in the link keeps the two in step
  const version = createHash('sha1').update(lf(fs.readFileSync(path.join(ROOT, 'alpine.css'), 'utf8'))).digest('hex').slice(0, 8);
  return (parts.map(read).join('') + read('99-tail.html')).replace('href="alpine.css"', `href="alpine.css?v=${version}"`);
}
const mode = process.argv[2];
if (mode === '--check') {
  const same = fs.existsSync(OUT) && lf(fs.readFileSync(OUT, 'utf8')) === build();
  console.log(same ? 'lofi-snow-rally.html is up to date with src/' : 'lofi-snow-rally.html is out of date: run node scripts/build.mjs');
  process.exit(same ? 0 : 1);
}
const write = () => { const html = build(); fs.writeFileSync(OUT, html); console.log(`built lofi-snow-rally.html (${(html.length / 1024).toFixed(0)} KB)`); };
write();
if (mode === '--watch') {
  let t = 0;
  fs.watch(SRC, { recursive: true }, () => { clearTimeout(t); t = setTimeout(() => { try { write(); } catch (e) { console.error(e.message); } }, 100); });
  console.log('watching src/ …');
}
