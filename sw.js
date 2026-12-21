const CACHE_NAME = 'sklad-v3';
const ASSETS = [
    '/Sklad_concole/',
    '/Sklad_concole/index.html',
    '/Sklad_concole/style.css',
    '/Sklad_concole/manifest.json',
    '/Sklad_concole/js/app.js',
    '/Sklad_concole/js/constants.js',
    '/Sklad_concole/js/storage.js',
    '/Sklad_concole/icons/icon-512.png'
];

self.addEventListener('install', (e) => {
    e.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)));
    self.skipWaiting();
});

self.addEventListener('activate', (e) => {
    e.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
        ).then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (e) => {
    e.respondWith(
        caches.match(e.request).then((response) => response || fetch(e.request))
    );
});
