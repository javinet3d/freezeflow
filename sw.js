/* FreezeFlow Service Worker */
const CACHE_NAME = 'freezeflow-v1.4.0';
const REQUIRED_ASSETS = ['./index.html', './manifest.json'];
const OPTIONAL_ASSETS = ['./icon-192.png', './icon-512.png', './icon-maskable-512.png'];

function isCacheableStatic(url) {
  if (url.origin === self.location.origin) return true;
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') return true;
  if (url.hostname.endsWith('.gstatic.com')) return true;
  return false;
}

function shouldBypass(url) {
  const host = url.hostname;
  if (host.endsWith('firebaseio.com') || host.endsWith('firebaseapp.com')) return true;
  if (host === 'googleapis.com' || (host.endsWith('.googleapis.com') && host !== 'fonts.googleapis.com')) return true;
  if (!isCacheableStatic(url)) return true;
  return false;
}

async function normalizeRedirected(res) {
  if (!res || !res.redirected) return res;
  const blob = await res.blob();
  const headers = new Headers(res.headers);
  return new Response(blob, {
    status: res.status,
    statusText: res.statusText,
    headers
  });
}

self.addEventListener('install', event => {
  self.skipWaiting();
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    for (const url of REQUIRED_ASSETS) {
      await cache.add(new Request(url, { cache: 'reload' }));
    }
    const idxMatch = await cache.match('./index.html', { ignoreSearch: true });
    if (idxMatch) {
      await cache.put('./', idxMatch.clone());
    }
    await Promise.all(
      OPTIONAL_ASSETS.map(url =>
        cache.add(new Request(url, { cache: 'reload' })).catch(() => {})
      )
    );
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    try {
      const newCache = await caches.open(CACHE_NAME);
      const hasIndex = await newCache.match('./index.html', { ignoreSearch: true });
      if (hasIndex) {
        const keys = await caches.keys();
        await Promise.all(
          keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))
        );
      }
    } catch (_) {}
    await self.clients.claim();
  })());
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of list) {
      if ('focus' in client) return client.focus();
    }
    if (self.clients.openWindow) return self.clients.openWindow('./index.html');
  })());
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try {
    url = new URL(req.url);
  } catch (_) {
    return;
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
  if (shouldBypass(url)) return;

  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached =
        (await cache.match('./index.html', { ignoreSearch: true })) ||
        (await cache.match('./', { ignoreSearch: true })) ||
        (await cache.match('index.html', { ignoreSearch: true }));

      const refreshPromise = fetch(req, { cache: 'no-store' })
        .then(async res => {
          if (res && res.status === 200 && !res.redirected) {
            const clone1 = res.clone();
            const clone2 = res.clone();
            await cache.put('./index.html', clone1);
            await cache.put('./', clone2);
          }
          return res;
        })
        .catch(() => null);

      if (cached) {
        event.waitUntil(refreshPromise);
        return normalizeRedirected(cached);
      }

      const netRes = await refreshPromise;
      if (netRes) {
        return normalizeRedirected(netRes);
      }
      return new Response('Sin conexión y sin copia en caché de FreezeFlow.', {
        status: 503,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' }
      });
    })());
    return;
  }

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(req, { ignoreSearch: true });

    const netPromise = fetch(req)
      .then(async res => {
        if (res && res.status === 200 && !res.redirected) {
          await cache.put(req, res.clone());
        }
        return res;
      })
      .catch(() => null);

    if (cached) {
      event.waitUntil(netPromise);
      return cached;
    }

    const netRes = await netPromise;
    if (netRes) return netRes;
    return new Response('Recurso no disponible sin conexión.', {
      status: 504,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' }
    });
  })());
});
