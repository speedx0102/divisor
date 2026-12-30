// Abre aunque la señal esté mala. Siempre busca primero la versión nueva.
const CACHE = "aflex-escaner-v4", BASE = ["./", "./index.html", "./estilo.css?v=4", "./logica.js?v=4", "./app.js?v=4", "./vendor/zxing.js?v=4", "./vendor/zxing_reader.wasm", "./manifest.webmanifest", "./iconos/icon-192.png"];
self.addEventListener("install", (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(BASE)).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith("aflex-escaner-") && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request, { cache: "no-cache" }).then((r) => { if (r.ok) { const c = r.clone(); caches.open(CACHE).then((x) => x.put(e.request, c)); } return r; }).catch(() => caches.match(e.request).then((r) => r || (e.request.mode === "navigate" ? caches.match("./index.html") : Response.error()))));
});
