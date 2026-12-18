/* NOVA AI service worker: makes the app installable, fast to open, and able to open without internet.
   The page itself is always fetched fresh when online, so new versions arrive immediately. */
const CACHE = "nova-app-v6.1";
const SHELL = ["./", "./index.html", "./manifest.json", "./icon-192.png", "./icon-512.png", "./icon-maskable-512.png", "./apple-touch-icon.png"];
const CDN = [
  "https://cdn.jsdelivr.net/npm/marked@12.0.2/marked.min.js",
  "https://cdn.jsdelivr.net/npm/dompurify@3.1.6/dist/purify.min.js"
];

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(SHELL);
    await Promise.all(CDN.map(u => cache.add(new Request(u, { mode: "cors" })).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  if (url.origin === self.location.origin) {
    // The page: network first (always the newest version), saved copy when offline.
    if (req.mode === "navigate" || url.pathname.endsWith("/") || url.pathname.endsWith(".html")) {
      event.respondWith((async () => {
        try {
          const res = await fetch(req, { cache: "no-store" });
          if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put("./index.html", copy)); }
          return res;
        } catch {
          return (await caches.match("./index.html")) || (await caches.match("./")) || Response.error();
        }
      })());
      return;
    }
    // Icons, manifest: saved copy first, refreshed in the background.
    event.respondWith((async () => {
      const hit = await caches.match(req);
      const net = fetch(req).then(res => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); } return res; }).catch(() => hit);
      return hit || net;
    })());
    return;
  }

  // Markdown and sanitizer libraries: saved copy, so chats render offline. Everything else (AI, web) goes to the network.
  if (CDN.includes(req.url)) {
    event.respondWith(caches.match(req.url).then(hit => hit || fetch(req)));
  }
});
