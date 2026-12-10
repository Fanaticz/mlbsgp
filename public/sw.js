// The service worker for phone alerts (pushAlerts.js on the server, utils/push.js on the page; Max, 12-10).
// It only shows the notifications the server pushes and opens the app on a tap. It keeps no copy of any page:
// every page still comes fresh from the server, as before.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('push', e => {
  let m = {};
  try { m = e.data ? e.data.json() : {}; } catch (_) { m = { title: 'Big4Bot', body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(m.title || 'Big4Bot', {
    body: m.body || '',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag: m.topic || undefined,
    data: { url: m.url || '/' },
  }));
});

// A tap opens the tab the slip is on: the app's window if one is open, else a new one.
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/', self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) if ('navigate' in c) return c.navigate(url).then(w => (w || c).focus()).catch(() => c.focus());
    return self.clients.openWindow(url);
  }));
});
