/* MŌMENT – Service Worker: App-Dateien und Schriften für den Offline-Betrieb. */
const VERSION = 'moment-v1.0.1';
const CORE = [
  './',
  'index.html',
  'app.css',
  'app.js',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png'
];
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

/* Liest die Schrift-Stylesheets aus index.html und legt die lateinischen Schriftdateien ab,
   damit schon der erste Offline-Start vollständig aussieht. */
async function precacheFonts(cache) {
  const html = await (await fetch('index.html', { cache: 'no-cache' })).text();
  const sheets = [];
  const re = /href="(https:\/\/fonts\.googleapis\.com\/[^"]+)"/g;
  let m;
  while ((m = re.exec(html))) { if (m[1].indexOf('css2') > -1) sheets.push(m[1].replace(/&amp;/g, '&')); }
  for (const url of sheets) {
    try {
      const res = await fetch(url);
      if (!res.ok) continue;
      await cache.put(url, res.clone());
      const css = await res.text();
      const files = [];
      css.split('@font-face').slice(1).forEach(block => {
        const src = /url\((https:[^)]+)\)/.exec(block);
        if (!src) return;
        const range = /unicode-range:\s*([^;]+)/.exec(block);
        if (range && !/U\+0000-00FF/i.test(range[1])) return;
        files.push(src[1]);
      });
      await Promise.all(files.map(f => fetch(f).then(r => (r.ok ? cache.put(f, r) : null)).catch(() => null)));
    } catch (e) { /* Schriften werden dann beim nächsten Online-Start abgelegt */ }
  }
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    await cache.addAll(CORE);
    await precacheFonts(cache).catch(() => {});
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const isFont = FONT_HOSTS.indexOf(url.hostname) > -1;
  if (url.origin !== self.location.origin && !isFont) return;

  event.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const cached = await cache.match(req, { ignoreSearch: req.mode === 'navigate' });
    const refresh = () => fetch(req).then(res => {
      if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone()).catch(() => {});
      return res;
    });
    if (cached) {
      /* Sofort aus dem Speicher antworten; eigene Dateien und Stylesheets im Hintergrund auffrischen. */
      if (url.hostname !== 'fonts.gstatic.com') event.waitUntil(refresh().catch(() => {}));
      return cached;
    }
    try {
      return await refresh();
    } catch (err) {
      if (req.mode === 'navigate') {
        const shell = (await cache.match('index.html')) || (await cache.match('./'));
        if (shell) return shell;
      }
      throw err;
    }
  })());
});
