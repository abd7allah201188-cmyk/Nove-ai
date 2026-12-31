/* NOVA AI service worker: opens instantly from the saved copy, works without internet, updates quietly.
   A new index.html is noticed in the background and the page is told, so nobody waits for a download. */
const CACHE = "nova-app-v13.1";
const PAGE = "./index.html";
const SHELL = [PAGE, "./manifest.json", "./icon-192.png", "./icon-512.png", "./icon-maskable-512.png", "./apple-touch-icon.png"];
const LIBS = /^https:\/\/cdn\.jsdelivr\.net\/npm\/codemirror@/; // the code editor: fixed version, safe to keep

const isNova = t => t.length > 100000 && t.includes("NOVA AI") && t.trimEnd().endsWith("</html>");

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // While index.html is missing on the server, GitHub shows another page there: keep the copy this phone already has.
    const res = await fetch(new Request(PAGE, { cache: "no-cache" })).catch(() => null);
    if (res && res.ok && isNova(await res.clone().text())) await cache.put(PAGE, res);
    else { const old = await caches.match(PAGE); if (!old || !isNova(await old.clone().text())) throw new Error("NOVA page not found"); await cache.put(PAGE, old); }
    // A missing icon must not stop the app from installing.
    await Promise.all(SHELL.slice(1).map(u => cache.add(new Request(u, { cache: "no-cache" })).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith("nova-app-") && key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

// Asks the server for the page; "no-cache" costs almost nothing when it has not changed.
async function refreshPage(notify) {
  const res = await fetch(PAGE, { cache: "no-cache" });
  if (!res.ok) return res;
  const cache = await caches.open(CACHE), old = await cache.match(PAGE);
  const fresh = await res.clone().text();
  if (!isNova(fresh)) return res;
  if (old && (await old.text()) === fresh) return res;
  await cache.put(PAGE, res.clone());
  if (old && notify) for (const c of await self.clients.matchAll({ type: "window" })) c.postMessage({ type: "nova-update" });
  return res;
}

self.addEventListener("fetch", event => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  if (url.origin === self.location.origin) {
    const scope = new URL(self.registration.scope).pathname;
    if (req.mode === "navigate" && (url.pathname === scope || url.pathname === scope + "index.html")) {
      event.respondWith((async () => {
        const hit = await (await caches.open(CACHE)).match(PAGE);
        if (!hit) return refreshPage(false);
        event.waitUntil(new Promise(r => setTimeout(r, 1500)).then(() => refreshPage(true)).catch(() => {}));
        return hit;
      })());
      return;
    }
    if (!url.pathname.startsWith(scope) || req.mode === "navigate") return;
    // Icons and manifest: saved copy first, refreshed in the background.
    event.respondWith((async () => {
      const cache = await caches.open(CACHE), hit = await cache.match(req, { ignoreSearch: true });
      const net = fetch(req).then(res => { if (res.ok) cache.put(req, res.clone()); return res; });
      if (!hit) return net;
      event.waitUntil(net.catch(() => {}));
      return hit;
    })());
    return;
  }
  if (LIBS.test(req.url)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE), hit = await cache.match(req.url);
      if (hit) return hit;
      const res = await fetch(req.url, { mode: "cors" });
      if (res.ok) await cache.put(req.url, res.clone());
      return res;
    })());
  }
});
