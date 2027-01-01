/* NOVA AI service worker: opens instantly from the saved copy, works without internet, updates quietly.
   A new index.html is noticed in the background and the page is told, so nobody waits for a download. */
const CACHE = "nova-app-v14.1";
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

// A question has the line for itself: a download of the new version stops and starts again when the answer is there.
let busyTill = 0, loading = null;
self.addEventListener("message", e => { if (!e.data || e.data.k !== "busy") return; busyTill = e.data.on ? Date.now() + 90000 : 0; if (e.data.on && loading) loading.abort(); });
const wait = ms => new Promise(r => setTimeout(r, ms));
async function refreshQuietly() {
  for (let n = 0; n < 4; n++) {
    for (let k = 0; k < 45 && Date.now() < busyTill; k++) await wait(2000);
    loading = new AbortController();
    try { return await refreshPage(true, loading.signal); } catch (e) { if (e.name !== "AbortError") throw e; await wait(3000); } finally { loading = null; }
  }
}

// Asks the server for the page; "no-cache" costs almost nothing when it has not changed.
async function refreshPage(notify, signal) {
  const res = await fetch(PAGE, { cache: "no-cache", signal, priority: notify ? "low" : "auto" });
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
        event.waitUntil(wait(6000).then(refreshQuietly).catch(() => {}));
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
