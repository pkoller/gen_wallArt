// Service worker: makes the app installable and lets it run offline.
// - The app's own files: network first (updates show up right away when
//   online), the cached copy when offline.
// - Libraries from the CDNs: their URLs carry a version, so cache first.
// - /api/* and the gallery (behind Cloudflare Access): never cached.
// Bump CACHE when the list below changes in a way old caches should not keep.
const CACHE = 'wallart-v10';

const APP = [
  './', 'index.html', 'style.css', 'manifest.webmanifest', 'impressum.html', 'datenschutz.html', 'legal.css',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png',
  'src/main.js', 'src/presets.js', 'src/board.js', 'src/csg.js', 'src/export.js', 'src/fields.js', 'src/filaments.js', 'src/filament-brands.js', 'src/filename.js',
  'src/geometry.js', 'src/human.js', 'src/joints.js', 'src/layout.js', 'src/noise.js', 'src/pricing.js', 'src/randomize.js',
  'src/shapes.js', 'src/silhouette.js', 'src/template.js', 'src/tiles.js', 'src/tilings.js', 'src/bambu-a1.json', 'presets/ice-cream.png', 'presets/burger.png',
  'presets/thumbs/big-autumn-circle.jpg', 'presets/thumbs/ice-cream-cone.jpg', 'presets/thumbs/ice-ice-baby.jpg', 'presets/thumbs/white-lava.jpg', 'presets/thumbs/monochrome-flower.jpg', 'presets/thumbs/square-ring.jpg', 'presets/thumbs/burger.jpg', 'presets/thumbs/lava.jpg',
];
const LIBS = [
  'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js',
  'https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/controls/OrbitControls.js',
  'https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/environments/RoomEnvironment.js',
  'https://cdn.jsdelivr.net/npm/manifold-3d@2.5.1/manifold.js',
  'https://cdn.jsdelivr.net/npm/manifold-3d@2.5.1/manifold.wasm',
  'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js',
];
const LIB_HOSTS = ['cdn.jsdelivr.net', 'cdnjs.cloudflare.com'];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await c.addAll(APP);
    await c.addAll(LIBS.map((u) => new Request(u, { mode: 'cors' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === self.location.origin) {
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/gallery') || url.pathname.startsWith('/cdn-cgi/')) return;
    e.respondWith(networkFirst(req));
  } else if (LIB_HOSTS.includes(url.hostname)) {
    e.respondWith(cacheFirst(req));
  }
});

// Online: the fresh file (and the cache is updated). Offline or a stalled
// network after 4 s: the cached copy. Page loads fall back to the app itself.
async function networkFirst(req) {
  const c = await caches.open(CACHE);
  const net = fetch(req).then((res) => {
    if (res.ok && res.type === 'basic') c.put(req, res.clone());
    return res;
  });
  const timeout = new Promise((resolve) => setTimeout(resolve, 4000));
  try {
    const res = await Promise.race([net, timeout]);
    if (res) return res;
  } catch { /* offline */ }
  const hit = await c.match(req, { ignoreSearch: true }) || (req.mode === 'navigate' ? await c.match('index.html') : null);
  return hit || net; // nothing cached: wait for the network after all
}

async function cacheFirst(req) {
  const c = await caches.open(CACHE);
  const hit = await c.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) c.put(req, res.clone());
  return res;
}
