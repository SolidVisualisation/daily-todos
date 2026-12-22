const V = 'daily-todos-8b685c65ef';
const FILES = ['./', 'platform.js', 'manifest.webmanifest', 'icon-192.png', 'jura-latin-wght-normal.woff2', 'noto-sans-latin-wght-normal.woff2'];
addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => skipWaiting())));
addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('daily-todos-') && n !== V).map(n => caches.delete(n)))).then(() => clients.claim())));
addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  const store = async res => { if (res.ok) (await caches.open(V)).put(r.mode === 'navigate' ? './' : r, res.clone()); return res; };
  // The page and its script always come from the network when there is one, so updates arrive together.
  if (r.mode === 'navigate' || r.url.endsWith('platform.js')) e.respondWith(fetch(r).then(store).catch(() => caches.match(r.mode === 'navigate' ? './' : r)));
  else e.respondWith(caches.match(r).then(m => m || fetch(r).then(store)));
});
addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: 'window' }).then(l => l.length ? l.find(c => !c.url.endsWith('#widget'))?.focus() : clients.openWindow('./')));
});
