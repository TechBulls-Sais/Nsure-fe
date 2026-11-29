// Nsure service worker (BP-OFFLINE). Generated at build time by vite.config.js from pwa/sw-template.js: the
// placeholders below are replaced with this build's version and app-shell files.
//
// What it caches: the app shell (index.html, the entry script and styles, the vendor chunks), screen chunks and
// static images the first time they are used, and the web fonts. What it NEVER caches: anything under /api/ (every
// record is authenticated data), any request carrying an Authorization header, and anything that is not a GET.
const VERSION = "__NSURE_SW_VERSION__";
const SHELL = __NSURE_SW_SHELL__;
const STATIC_CACHE = "nsure-static-" + VERSION;
const FONT_CACHE = "nsure-fonts-v1";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) =>
                key.startsWith("nsure-") &&
                key !== STATIC_CACHE &&
                key !== FONT_CACHE,
            )
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

function isApi(url) {
  return (
    url.origin === self.location.origin &&
    (url.pathname === "/api" || url.pathname.startsWith("/api/"))
  );
}

function isStatic(url) {
  return (
    url.origin === self.location.origin &&
    (url.pathname.startsWith("/assets/") ||
      url.pathname.startsWith("/brand/") ||
      url.pathname.startsWith("/products/") ||
      url.pathname === "/manifest.webmanifest")
  );
}

function isFont(url) {
  return (
    url.hostname === "fonts.googleapis.com" ||
    url.hostname === "fonts.gstatic.com"
  );
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || request.headers.has("Authorization")) return;
  const url = new URL(request.url);
  // Authenticated data goes straight to the network, never into a cache.
  if (isApi(url)) return;

  if (request.mode === "navigate") {
    // The page itself: the network first, so a new release shows at once; offline, the cached shell.
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches
              .open(STATIC_CACHE)
              .then((cache) => cache.put("/index.html", copy));
          }
          return response;
        })
        .catch(() =>
          caches
            .match("/index.html")
            .then((cached) => cached || caches.match("/")),
        ),
    );
    return;
  }

  if (isStatic(url)) {
    // Built files are content-hashed, so a cached copy is always the right one.
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            if (response.ok && response.type === "basic") {
              const copy = response.clone();
              caches
                .open(STATIC_CACHE)
                .then((cache) => cache.put(request, copy));
            }
            return response;
          }),
      ),
    );
    return;
  }

  if (isFont(url)) {
    // Fonts: the cached copy at once, refreshed in the background.
    event.respondWith(
      caches.open(FONT_CACHE).then((cache) =>
        cache.match(request).then((cached) => {
          const network = fetch(request)
            .then((response) => {
              if (response.ok || response.type === "opaque")
                cache.put(request, response.clone());
              return response;
            })
            .catch(() => cached);
          return cached || network;
        }),
      ),
    );
  }
});
