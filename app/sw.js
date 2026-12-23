// Offline: aplicația, baza și fișierele OCR rămân în cache după prima deschidere.
const CACHE = "hw-scanner-v17";
const SHELL = ["./", "index.html", "style.css", "app.js", "match.js", "vision.js", "rec.js", "drive.js", "premium.js", "db.json", "premium.json", "prices.json", "manifest.webmanifest", "icon.svg"];
self.addEventListener("install", (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(
  caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const sameOrigin = new URL(req.url).origin === location.origin;
  if (sameOrigin) {
    // rețea întâi (ca să vină actualizările), cache dacă nu e semnal
    e.respondWith(fetch(req).then((r) => { const cp = r.clone(); caches.open(CACHE).then((c) => c.put(req, cp)); return r; })
      .catch(() => caches.match(req, { ignoreSearch: true })));
  } else {
    // CDN-uri (OCR, fonturi, poze): cache întâi
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((r) => {
      const cp = r.clone(); caches.open(CACHE).then((c) => c.put(req, cp)); return r;
    })));
  }
});
