// ===================================================
//  Service worker: щоб додаток працював без інтернету
// ===================================================
// Коли змінюєте файли додатку, збільште номер версії (v1 → v2),
// тоді телефони точно завантажать оновлення.
const CACHE = 'vchymosia-v1';

// Основні файли, без яких додаток не запуститься
const APP_FILES = [
  './',
  'index.html',
  'css/style.css',
  'js/app.js',
  'data/content.json',
  'manifest.webmanifest',
  'icons/icon-180.png',
  'icons/icon-192.png',
  'icons/icon-512.png'
];

// Встановлення: зберігаємо основні файли, а потім пробуємо зберегти
// всі картинки й аудіо, згадані в content.json (яких немає — пропускаємо)
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(APP_FILES);
    try {
      const content = await (await fetch('data/content.json')).json();
      const extra = [];
      content.themes.forEach(theme => {
        theme.words.forEach(w => {
          if (w.image) extra.push('img/' + w.image);
          if (w.sound) extra.push('sounds/' + w.sound);
          Object.values(w.audio || {}).forEach(p => extra.push('audio/' + p));
        });
        (theme.stories || []).forEach(s => s.pages.forEach(pg =>
          Object.values(pg.audio || {}).forEach(p => extra.push('audio/' + p))));
      });
      Object.values(content.phrases || {}).forEach(ph =>
        Object.values(ph.audio || {}).forEach(p => extra.push('audio/' + p)));
      await Promise.all(extra.map(async url => {
        try {
          const r = await fetch(url);
          if (r.ok) await cache.put(url, r);
        } catch (e) { /* файлу немає — нічого страшного */ }
      }));
    } catch (e) { /* без додаткових файлів теж працює */ }
    self.skipWaiting();
  })());
});

// Активація: прибираємо старі версії кешу
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

// Кожен запит: спершу віддаємо збережене (швидко й офлайн),
// а у фоні оновлюємо його з інтернету, якщо він є.
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (url.origin !== location.origin) return;

  // Додаток перевіряє, чи є аудіофайл, запитом HEAD — відповідаємо з кешу
  if (request.method === 'HEAD') {
    event.respondWith((async () => {
      const cached = await caches.match(url.pathname, { ignoreSearch: true });
      if (cached) return new Response(null, { status: 200 });
      try { return await fetch(request); }
      catch (e) { return new Response(null, { status: 404 }); }
    })());
    return;
  }
  if (request.method !== 'GET') return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(request, { ignoreSearch: true });
    const fromNetwork = fetch(request).then(response => {
      if (response.ok) cache.put(request, response.clone());
      return response;
    }).catch(() => null);

    if (cached) {
      event.waitUntil(fromNetwork);
      // iPhone просить аудіо шматочками (Range) — віддаємо потрібний шматок
      const range = request.headers.get('range');
      if (range) return rangeResponse(cached, range);
      return cached;
    }
    const response = await fromNetwork;
    return response || new Response('', { status: 404 });
  })());
});

// Відповідь «шматочком» (206) для аудіо з кешу
async function rangeResponse(cached, rangeHeader) {
  const data = await cached.arrayBuffer();
  const match = /bytes=(\d*)-(\d*)/.exec(rangeHeader);
  const start = match && match[1] ? parseInt(match[1], 10) : 0;
  const end = match && match[2] ? parseInt(match[2], 10) : data.byteLength - 1;
  return new Response(data.slice(start, end + 1), {
    status: 206,
    headers: {
      'Content-Type': cached.headers.get('Content-Type') || 'audio/mpeg',
      'Content-Range': `bytes ${start}-${end}/${data.byteLength}`,
      'Content-Length': String(end - start + 1),
      'Accept-Ranges': 'bytes'
    }
  });
}
