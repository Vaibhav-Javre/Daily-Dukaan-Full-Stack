const CACHE_NAME = 'dailydukaan-v3';
const SHELL_ASSETS = [
  '/',
  '/index.html',
  '/dashboard.html',
  '/customer.html',
  '/shopkeeper-login.html',
  '/customer-login.html',
  '/css/dashboard.css',
  '/css/AddProduct.css',
  '/css/Homepage.css',
  '/css/login.css',
  '/css/signup.css',
  '/css/style.css',
  '/js/dataManager.js',
  '/js/navigation.js',
  '/js/AddProduct.js',
  '/js/translations.js',
  '/images/logo3.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.pathname.startsWith('/api/')) {
    return;
  }
  event.respondWith(
    fetch(event.request)
      .then((res) => {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(event.request))
  );
});
