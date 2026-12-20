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
// Only the top window is moved. Each tab is a page in a frame, and a frame is a window client too: moving the first
// one found (often the My bets frame) loaded the whole app with its tab bar inside that frame, two tab bars on the
// screen (Max, 12-20: "Bugs out when you click notifications").
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/', self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const tops = list.filter(c => c.frameType !== 'nested' && 'navigate' in c);
    const c = tops.find(c => c.focused) || tops[0];
    if (c) return c.navigate(url).then(w => (w || c).focus()).catch(() => self.clients.openWindow(url));
    return self.clients.openWindow(url);
  }));
});
