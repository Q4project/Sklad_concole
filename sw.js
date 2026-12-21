const CACHE_NAME = 'sklad-v1';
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
});

self.addEventListener('fetch', (e) => {
    e.respondWith(
        caches.match(e.request).then((response) => response || fetch(e.request))
    );
});
