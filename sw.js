/* Kérdéskereső service worker: HÁLÓZAT ELŐSZÖR.
 * Minden használatkor megpróbálja a legfrissebb fájlt lekérni (cache: "no-store"),
 * így a főképernyőre tett app változtatás után sem kell újra kitenni.
 * Ha nincs net (vagy 3 mp alatt nem válaszol), a legutóbb mentett példányt adja – offline is megy. */
const CACHE = "kk-v1";
const CORE = ["./", "index.html", "assets/style.css", "assets/app.js", "assets/data.js", "assets/katex/katex.min.css",
  "assets/icon-180.png", "assets/icon-512.png", "manifest.webmanifest"];
const TIMEOUT = 3000;

self.addEventListener("install", e => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(CORE.map(u =>
    fetch(u, { cache: "no-store" }).then(r => r.ok && c.put(u, r)).catch(() => {})))));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const key = req.mode === "navigate" ? "index.html" : req;
    const net = fetch(req.mode === "navigate" ? new Request(url.pathname.replace(/[^/]*$/, "") + "index.html", { cache: "no-store" }) : new Request(req, { cache: "no-store" }))
      .then(r => { if (r.ok) cache.put(key, r.clone()); return r; });
    const cached = await cache.match(key, { ignoreSearch: true });
    if (!cached) return net;
    const timer = new Promise(res => setTimeout(() => res(null), TIMEOUT));
    try { const r = await Promise.race([net, timer]); return r || cached; }
    catch (err) { return cached; }
  })());
});
