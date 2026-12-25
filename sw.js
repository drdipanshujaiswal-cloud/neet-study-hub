/* NEET Study Hub — Offline-First Service Worker v7 (GitHub Pages sub-path safe) */
const CACHE_NAME = 'neet-study-hub-v7';

const PRECACHE_URLS = [
  './',
  './index.html',
  './hub.css?v=7',
  './pdf_viewer.js?v=7',
  './hub.js?v=7',
  './chapter_runtime.js?v=7',
  './catalog.json',
  './drive_links.json',
  './manifest.json',
  './assets/favicon.svg',
  './assets/icon_192.png',
  './assets/icon_512.png',

  /* NEET Chapters (CH01-CH04) */
  './Chapters/01_jeev_jagat/cbt_flow.html',
  './Chapters/01_jeev_jagat/pyq_vault.html',
  './Chapters/01_jeev_jagat/bio_hack_flow.html',
  './Chapters/01_jeev_jagat/ncert_flow.html',
  './Chapters/01_jeev_jagat/memokey_flow.html',
  './Chapters/01_jeev_jagat/chapter_sonic_book.html',

  './Chapters/02_jeev_jagat_ka_vargikaran/cbt_flow.html',
  './Chapters/02_jeev_jagat_ka_vargikaran/pyq_vault.html',
  './Chapters/02_jeev_jagat_ka_vargikaran/bio_hack_flow.html',
  './Chapters/02_jeev_jagat_ka_vargikaran/ncert_flow.html',
  './Chapters/02_jeev_jagat_ka_vargikaran/memokey_flow.html',
  './Chapters/02_jeev_jagat_ka_vargikaran/chapter_sonic_book.html',

  './Chapters/03_vanaspati_jagat/cbt_flow.html',
  './Chapters/03_vanaspati_jagat/pyq_vault.html',
  './Chapters/03_vanaspati_jagat/bio_hack_flow.html',
  './Chapters/03_vanaspati_jagat/ncert_flow.html',
  './Chapters/03_vanaspati_jagat/memokey_flow.html',
  './Chapters/03_vanaspati_jagat/chapter_sonic_book.html',

  './Chapters/04_prani_jagat/cbt_flow.html',
  './Chapters/04_prani_jagat/pyq_vault.html',
  './Chapters/04_prani_jagat/bio_hack_flow.html',
  './Chapters/04_prani_jagat/ncert_flow.html',
  './Chapters/04_prani_jagat/memokey_flow.html',
  './Chapters/04_prani_jagat/chapter_sonic_book.html',

  /* CCH Track */
  './Chapters/cch_01_human_anatomy_and_physiology/ncert_flow.html',
  './Chapters/cch_01_human_anatomy_and_physiology/memokey_flow.html',
  './Chapters/cch_01_human_anatomy_and_physiology/chapter_sonic_book.html',

  /* MBBS Track */
  './Chapters/mbbs_01_osteology_of_head_and_neck/chapter_sonic_book.html',
  './Chapters/mbbs_01_osteology_of_head_and_neck/bio_hack_flow.html'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await Promise.allSettled(
        PRECACHE_URLS.map((url) =>
          fetch(url, { cache: 'reload' }).then((res) => {
            if (res && res.ok) return cache.put(url, res);
          })
        )
      );
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  const isNavOrData =
    req.mode === 'navigate' ||
    url.pathname.endsWith('.html') ||
    url.pathname.endsWith('.json') ||
    url.pathname.endsWith('.css') ||
    url.pathname.endsWith('.js') ||
    url.pathname.endsWith('/');

  if (isNavOrData) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() =>
          caches.match(req, { ignoreSearch: true }).then((cached) => {
            if (cached) return cached;
            if (req.mode === 'navigate') return caches.match('./index.html');
            return Response.error();
          })
        )
    );
    return;
  }

  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, copy));
        }
        return res;
      });
    })
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});
