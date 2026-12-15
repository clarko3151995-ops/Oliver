// Push test worker: receives pushes from Firebase Cloud Messaging while the page is closed.
importScripts('config.js');
importScripts('https://www.gstatic.com/firebasejs/13.5.1/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/13.5.1/firebase-messaging-compat.js');

if (self.FIREBASE_CONFIG.apiKey) {
  firebase.initializeApp(self.FIREBASE_CONFIG);
  // Messages with a "notification" part are shown by the SDK itself; this adds the icon badge.
  firebase.messaging().onBackgroundMessage(() => {
    if (self.navigator.setAppBadge) self.navigator.setAppBadge(1).catch(() => {});
  });
}

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (all.length) return all[0].focus();
    return self.clients.openWindow('./');
  })());
});
