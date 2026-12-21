const CACHE_NAME = 'sklad-v4';
const ASSETS = [
    '/Sklad_concole/',
    '/Sklad_concole/index.html',
    '/Sklad_concole/css/app.css',
    '/Sklad_concole/manifest.json',
    '/Sklad_concole/js/core/constants.js',
    '/Sklad_concole/js/core/storage.js',
    '/Sklad_concole/js/core/app.js',
    '/Sklad_concole/js/core/tests.js',
    '/Sklad_concole/js/mobile/entry.js',
    '/Sklad_concole/icons/icon-512.png',
    '/Sklad_concole/icons/qr-mobile.png'
];
self.addEventListener('install', (e) => {
    e.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)));
    self.skipWaiting();
});
self.addEventListener('activate', (e) => {
    e.waitUntil(
        caches.keys().then((keys) => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))).then(() => self.clients.claim())
    );
});
self.addEventListener('fetch', (e) => {
    e.respondWith(caches.match(e.request).then((response) => response || fetch(e.request)));
});
