                                     
                                                                                    
                                                                                 
                                                           
const CACHE = 'apex-portal-v227';

                                                                                     
                                                                                  
                                                                            
const PRECACHE = [
  '/',
  '/index.html',
  '/styles.css?b=pwa58&h=1c024938d8b9',
  '/bootstrap.js?b=834d161f34c3',
  '/app.js?b=0ba303de3a8b',
  '/config.js',
  '/manifest.webmanifest',
  '/icon-72.png',
  '/icon-96.png',
  '/icon-128.png',
  '/icon-144.png',
  '/icon-152.png',
  '/icon-192.png',
  '/icon-384.png',
  '/icon-512.png',
  '/icon-maskable-192.png',
  '/icon-maskable-512.png',
  '/apple-touch-icon.png',
  '/vendor/supabase.js',
];

                                                                                  
                                                                               
const PRECACHE_OPTIONAL = [
  '/splash-1290x2796.png',
  '/splash-1179x2556.png',
  '/splash-1170x2532.png',
  '/splash-1125x2436.png',
  '/splash-1242x2688.png',
  '/splash-828x1792.png',
  '/splash-750x1334.png',
  '/splash-1242x2208.png',
  '/splash-1668x2388.png',
  '/splash-2048x2732.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
                                                                                         
    await c.addAll(PRECACHE);
                                                                           
    await Promise.all(PRECACHE_OPTIONAL.map((u) => c.add(u).catch(() => {})));
                                                                                
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

                                                                                 
                                                                                 
self.addEventListener('message', (e) => {
  if (e && e.data && e.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;                                                   

                                                                                  
                                                                                      
                                                                                  
                                                                                 
  if (req.mode === 'navigate') {
    const navigation = (async () => {
      const freshNav = new Request(req.url, { cache: 'no-store' });
      try {
        const res = await fetch(freshNav);
        if (res && res.status === 200) {
          const copy = res.clone();
          await caches.open(CACHE).then((cache) => cache.put('/index.html', copy));
        }
        return res;
      } catch {
        return (await caches.match('/index.html')) || (await caches.match('/')) || Response.error();
      }
    })();
    e.respondWith(navigation);
    e.waitUntil(navigation.then(() => undefined).catch(() => undefined));
    return;
  }

                                                                                
                                                                                 
  e.respondWith((async () => {
    const cached = await caches.match(req);
                                                                                  
                                                                                     
    const fresh = new Request(req.url, { cache: 'no-cache' });
    const network = fetch(fresh).then(async (res) => {
      if (res && res.status === 200) {
        const copy = res.clone();
        await caches.open(CACHE).then((cache) => cache.put(req, copy));
      }
      return res;
    }).catch(() => null);
    e.waitUntil(network.then(() => undefined).catch(() => undefined));
    if (cached) return cached;
    const res = await network;
    return res || Response.error();
  })());
});
