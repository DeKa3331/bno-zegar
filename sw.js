// Offline cache for the start clock. Bump VERSION whenever a file changes, so phones fetch the new copy.
const VERSION = "zegar-v38";
const FILES = [
  "./",
  "./index.html",
  "./app.js",
  "./manifest.webmanifest",
  "./zegar.html",
  "./zegar.css",
  "./zegar.js",
  "./rtc.js",
  "./sync.js",
  "./pilot.html",
  "./pilot.js",
  "./pilot.css",
  "./lib/qrcode.js",
  "./lib/jsQR.js",
  "./przyklady/lista-startowa-przyklad.csv",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png",
  "./zegary/zegar-z-minutami.html",
  "./zegary/zegar-z-czasem-rzeczywistym.html",
  "./zegary/zegar-z-minutami-i-lista-startowa.html",
  "./zegary/zegar-z-czasem-rzeczywistym-i-lista-startowa.html",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Cache first (the clock must work in the forest), refreshed in the background when online.
// network first (so a new version shows up on the next load), cache when offline or the network is slow
self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET" || new URL(event.request.url).origin !== location.origin) return;
  event.respondWith(
    caches.open(VERSION).then(async (cache) => {
      const network = fetch(event.request, { cache: "no-cache" }).then((res) => {
        if (res.ok) cache.put(event.request, res.clone());
        return res;
      });
      const timeout = new Promise((resolve) => setTimeout(resolve, 3000));
      try {
        const res = await Promise.race([network, timeout]);
        if (res) return res;
      } catch {
        /* offline */
      }
      const cached = await cache.match(event.request, { ignoreSearch: true });
      return cached ?? network;
    }),
  );
});
