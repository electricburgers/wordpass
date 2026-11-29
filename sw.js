// Offline cache. Bump CACHE on each release.
const CACHE = "wordpass-v1.17.0";
const ASSETS = [
  "./", "index.html", "style.css", "app.js", "theme.js", "gen.js", "words.js", "words-short1.js", "words-short2.js", "words-fil.js", "manifest.webmanifest",
  "icons/icon.svg", "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png",
  "fonts/inter-400.woff2", "fonts/inter-600.woff2",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS.map((a) => new Request(a, { cache: "reload" })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      // Other apps can share this origin (e.g. user.github.io/*), so only delete our own caches.
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("wordpass-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== self.location.origin) return;
  // Navigations ignore the query string so "./?copy=1" also works offline.
  const options = { ignoreSearch: e.request.mode === "navigate" };
  e.respondWith(
    caches.open(CACHE).then((c) => c.match(e.request, options)).then((hit) => hit || fetch(e.request))
  );
});
