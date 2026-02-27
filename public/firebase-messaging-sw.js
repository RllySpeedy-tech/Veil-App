// firebase-messaging-sw.js
// Place this file in your /public folder

importScripts('https://www.gstatic.com/firebasejs/10.7.1/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.7.1/firebase-messaging-compat.js');

// IMPORTANT: Replace these with your actual Firebase config values
// (same values as in your src/firebase.js)
firebase.initializeApp({
  apiKey:            self.FIREBASE_API_KEY            || "YOUR_API_KEY",
  authDomain:        self.FIREBASE_AUTH_DOMAIN        || "YOUR_AUTH_DOMAIN",
  projectId:         self.FIREBASE_PROJECT_ID         || "YOUR_PROJECT_ID",
  storageBucket:     self.FIREBASE_STORAGE_BUCKET     || "YOUR_STORAGE_BUCKET",
  messagingSenderId: self.FIREBASE_MESSAGING_SENDER_ID || "YOUR_SENDER_ID",
  appId:             self.FIREBASE_APP_ID             || "YOUR_APP_ID",
});

const messaging = firebase.messaging();

// Handle background push messages
messaging.onBackgroundMessage(payload => {
  const { title, body, icon, data } = payload.notification || {};

  self.registration.showNotification(title || 'Veil', {
    body:  body  || 'You have a new notification',
    icon:  icon  || '/logo192.png',
    badge: '/logo192.png',
    tag:   data?.chatId || 'veil-notif',
    data:  data  || {},
    vibrate: [200, 100, 200],
    actions: data?.type === 'call'
      ? [{ action: 'answer', title: '📞 Answer' }, { action: 'decline', title: '❌ Decline' }]
      : [{ action: 'open', title: '💬 Open' }],
  });
});

// Click handler — open the app to the right chat/call
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const data = e.notification.data || {};
  const url  = data.chatId ? `/chat/${data.chatId}` : '/home';

  e.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(all => {
      // Focus existing tab if open
      for (const client of all) {
        if (client.url.includes(self.location.origin)) {
          client.focus();
          client.postMessage({ type: 'NAVIGATE', url });
          return;
        }
      }
      // Otherwise open a new tab
      clients.openWindow(self.location.origin + url);
    })
  );
});