/* MP attendance service worker: offline support + daily reminder check */
const CACHE = 'mp-attendance-v11';
const FILES = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('mp-attendance-') && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

/* Show the saved copy first, and quietly fetch a fresh copy for next time. */
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(
    caches.open(CACHE).then(cache =>
      cache.match(req, { ignoreSearch: true }).then(hit => {
        const fresh = fetch(req).then(res => {
          if (res && res.ok) cache.put(req, res.clone());
          return res;
        }).catch(() => hit);
        return hit || fresh.then(r => r || cache.match('./index.html'));
      })
    )
  );
});

/* ---------- daily reminder ---------- */
const pad = n => String(n).padStart(2, '0');
const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
async function readJSON(name) {
  const c = await caches.open('mp-settings');
  const r = await c.match(name);
  return r ? r.json() : null;
}
async function writeJSON(name, obj) {
  const c = await caches.open('mp-settings');
  await c.put(name, new Response(JSON.stringify(obj), { headers: { 'Content-Type': 'application/json' } }));
}
async function checkReminder() {
  const st = await readJSON('settings.json');
  if (!st || !st.on) return;
  const now = new Date(), today = ymd(now);
  const done = (await readJSON('notified.json')) || {};
  if (done.date === today) return;
  const parts = String(st.time || '17:00').split(':').map(Number);
  if (now.getHours() * 60 + now.getMinutes() < parts[0] * 60 + parts[1]) return;
  if ((st.start && today < st.start) || (st.end && today > st.end)) return;
  const classes = (st.hol && st.hol[today] ? 0 : ((st.tt && st.tt[now.getDay()]) || 0)) + ((st.ex && st.ex[today]) || 0);
  if (!classes) return;
  if (st.ticked && st.ticked[today]) return;
  await self.registration.showNotification('MP attendance', {
    body: 'Did you attend class today? Tap to tick your classes.',
    icon: 'icon-192.png', badge: 'icon-192.png', tag: 'mp-daily'
  });
  await writeJSON('notified.json', { date: today });
}
self.addEventListener('periodicsync', e => {
  if (e.tag === 'mp-daily') e.waitUntil(checkReminder());
});
self.addEventListener('message', e => {
  if (e.data === 'check-reminder') e.waitUntil(checkReminder());
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
      if (list.length) return list[0].focus();
      return self.clients.openWindow('./');
    })
  );
});
