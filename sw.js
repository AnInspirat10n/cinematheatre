/* HIDDEN: первоначальная версия кешировала только оболочку приложения.
   Запросы к Apps Script и постеры шли мимо кеша. */
const VERSION = 'ct-2026.12.14-8';   // = APP_VERSION в index.html и version.json
const SHELL = ['./', 'index.html','classic.html', 'capture.js','qr.js','jsQR.js', 'manifest.webmanifest', 'ct-ticket-180.png', 'ct-ticket.svg', 'ct-ticket-192.png', 'ct-ticket-512.png'];
const POSTERS = 'ct-posters-v1';
const OCR = 'ct-ocr-v1';
const POSTER_LIMIT = 240;
const POSTER_HOSTS = new Set(['images.metahub.space','m.media-amazon.com', 'st.kp.yandex.net', 'avatars.mds.yandex.net']);
const OCR_PATH = new URL('ocr/', self.registration.scope).pathname;

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => (key === 'ct-1' || /^ct-\d{4}\./.test(key)) && key !== VERSION)
    .map(key => caches.delete(key)))).then(() => self.clients.claim()));
});

async function cachedResource(request, name, limit) {
  const cache = await caches.open(name);
  const hit = await cache.match(request);
  if (hit) return { response: hit };
  const response = await fetch(request);
  if (!response.ok && response.type !== 'opaque') return { response };
  const saved = cache.put(request, response.clone()).then(async () => {
    if (!limit) return;
    const keys = await cache.keys();
    await Promise.all(keys.slice(0, Math.max(0, keys.length - limit)).map(old => cache.delete(old)));
  }).catch(() => {});
  return { response, saved };
}

self.addEventListener('fetch', e => {
  const request = e.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const poster = request.destination === 'image' && url.protocol === 'https:' && POSTER_HOSTS.has(url.hostname);
  const localOcr = url.origin === location.origin && url.pathname.startsWith(OCR_PATH);
  if (poster || localOcr) {
    const result = cachedResource(request, poster ? POSTERS : OCR, poster ? POSTER_LIMIT : 0);
    e.waitUntil(result.then(({ saved }) => saved).catch(() => {}));
    e.respondWith(result.then(({ response }) => response).catch(() => Response.error()));
    return;
  }
  if (url.origin !== location.origin || url.pathname.endsWith('/version.json')) return;

  // HIDDEN: запрос с параметрами раньше сохранялся под './', в том числе запросы не к документам.
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    // HIDDEN: const key = request.mode === 'navigate' ? './' : request;
    const key = request.mode === 'navigate' ? (url.pathname.endsWith('/classic.html')?'classic.html':'./') : request;
    try {
      const response = await fetch(request, { cache: 'no-cache' });
      if (response.ok && (request.mode === 'navigate' || SHELL.some(path => new URL(path, self.registration.scope).href === url.href))) {
        await cache.put(key, response.clone()).catch(() => {});
      }
      return response;
    } catch (error) {
      return (await cache.match(key)) || Response.error();
    }
  })());
});
