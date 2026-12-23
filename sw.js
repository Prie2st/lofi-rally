// Lofi Rally service worker: makes the game installable and lets it start without a connection.
//  - the page: network first (always the newest game), the cached copy when offline
//  - models, images, styles: served from the cache at once and refreshed in the background
//  - Three.js and the fonts from their CDNs: cached once
//  - the game server's API, online rooms, Sui and Walrus: always live, never cached
// the cache names keep the game's first name, so players don't download everything again
const SHELL = 'yeti-shell-v1', ASSETS = 'yeti-assets-v1', EXT = 'yeti-ext-v1';
const KEEP = [SHELL, ASSETS, EXT];
const CDN = [
  'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js',
  'https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/loaders/GLTFLoader.js',
];
const PRECACHE = ['./', 'alpine.css', 'manifest.webmanifest', 'icons/icon-192.png', 'karts.png', 'driver-faces.png', 'lodge.jpg',
  'track-snow.jpg', 'track-bridge.jpg', 'track-circuit.jpg'];
const EXT_HOSTS = /^(cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net|fonts\.googleapis\.com|fonts\.gstatic\.com)$/;

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const shell = await caches.open(SHELL);
    await shell.addAll(PRECACHE).catch(() => {});
    const ext = await caches.open(EXT);
    // the page loads these with plain <script> tags (no-cors), so store them the same way (cache.add refuses opaque replies)
    await Promise.all(CDN.map(u => fetch(u, { mode: 'no-cors' }).then(r => ext.put(u, r)).catch(() => {})));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (!KEEP.includes(k)) await caches.delete(k);
    await self.clients.claim();
  })());
});

async function networkFirst(req) {
  const cache = await caches.open(SHELL);
  try {
    const res = await fetch(req);
    if (res.ok) cache.put('./', res.clone());
    return res;
  } catch (e) {
    return (await cache.match('./')) || Response.error();
  }
}
async function staleWhileRevalidate(req) {
  const cache = await caches.open(ASSETS);
  const hit = await cache.match(req) || await caches.match(req);
  const fresh = fetch(req).then(res => { if (res.ok) cache.put(req, res.clone()); return res; }).catch(() => null);
  return hit || (await fresh) || Response.error();
}
// alpine.css?v=…: that exact version from the cache, else the network; offline, any version is better than none
async function versioned(req) {
  const cache = await caches.open(ASSETS), hit = await cache.match(req);
  if (hit) return hit;
  try {
    const res = await fetch(req);
    if (res.ok) { await cache.delete(req, { ignoreSearch: true }); cache.put(req, res.clone()); }
    return res;
  } catch (e) { return (await caches.match(req, { ignoreSearch: true })) || Response.error(); }
}
async function cacheFirst(req) {
  const cache = await caches.open(EXT);
  const hit = await cache.match(req, { ignoreVary: true });
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok || res.type === 'opaque') cache.put(req, res.clone());
  return res;
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    if (url.pathname.startsWith('/api/') || url.pathname === '/ws' || url.pathname.endsWith('/sw.js')) return;
    if (req.mode === 'navigate') return e.respondWith(networkFirst(req));
    if (url.pathname.endsWith('.css') && url.search) return e.respondWith(versioned(req));
    if (url.search) return;   // nothing else the game loads has a query string
    return e.respondWith(staleWhileRevalidate(req));
  }
  if (EXT_HOSTS.test(url.hostname)) return e.respondWith(cacheFirst(req));
});
