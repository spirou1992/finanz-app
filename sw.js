const CACHE = "finanz-app-v1";
const DATEIEN = ["./", "./index.html", "./app.js", "./manifest.webmanifest", "./icon.svg"];
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(DATEIEN)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (url.hostname === "api.github.com") return; // API niemals cachen
  e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request).then((res) => {
    const kopie = res.clone();
    caches.open(CACHE).then((c) => c.put(e.request, kopie));
    return res;
  }).catch(() => r)));
});
