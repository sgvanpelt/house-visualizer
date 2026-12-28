const CACHE_VERSION = 'v1';
const PAGE_CACHE = `townhouse-pages-${CACHE_VERSION}`;
const ASSET_CACHE = `townhouse-assets-${CACHE_VERSION}`;
const STATIC_CACHE = `townhouse-static-${CACHE_VERSION}`;
const ACTIVE_CACHES = new Set([PAGE_CACHE, ASSET_CACHE, STATIC_CACHE]);

const PRECACHE_STATIC = [
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then(cache => cache.addAll(PRECACHE_STATIC))
      .catch(() => undefined)
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches
      .keys()
      .then(keys =>
        Promise.all(keys.filter(k => !ACTIVE_CACHES.has(k)).map(k => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

function isNavigationOrHtml(request) {
  if (request.mode === 'navigate' || request.destination === 'document') return true;
  const accept = request.headers.get('accept') || '';
  return accept.includes('text/html');
}

function isImmutableAsset(url) {
  return url.pathname.includes('/assets/');
}

function isStaticShellAsset(url) {
  return (
    url.pathname.endsWith('/manifest.webmanifest') ||
    url.pathname.includes('/icons/')
  );
}

async function networkFirst(request) {
  const cache = await caches.open(PAGE_CACHE);
  try {
    const response = await fetch(request);
    if (response && response.ok && response.type === 'basic') {
      cache.put('./index.html', response.clone()).catch(() => undefined);
    }
    return response;
  } catch {
    const cached = (await cache.match(request)) || (await cache.match('./index.html'));
    if (cached) return cached;
    return new Response('Offline — unable to load page.', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' }
    });
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(ASSET_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response && response.ok && response.type === 'basic') {
    cache.put(request, response.clone()).catch(() => undefined);
  }
  return response;
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(STATIC_CACHE);
  const cached = await cache.match(request);
  const networkPromise = fetch(request)
    .then(response => {
      if (response && response.ok && response.type === 'basic') {
        cache.put(request, response.clone()).catch(() => undefined);
      }
      return response;
    })
    .catch(() => null);

  if (cached) return cached;
  const fresh = await networkPromise;
  return (
    fresh ||
    new Response('', {
      status: 504,
      statusText: 'Gateway Timeout'
    })
  );
}

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/__dev/') || url.pathname.includes('/__dev/')) return;

  if (isNavigationOrHtml(request)) {
    event.respondWith(networkFirst(request));
    return;
  }

  if (isImmutableAsset(url)) {
    event.respondWith(cacheFirst(request));
    return;
  }

  if (isStaticShellAsset(url)) {
    event.respondWith(staleWhileRevalidate(request));
  }
});
