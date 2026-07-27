const CACHE = "spenza-shell-v4";
const SHELL = [
  "/",
  "/manifest.webmanifest",
  "/apple-touch-icon.png",
  "/favicon.ico",
  "/favicon-16x16.png",
  "/favicon-32x32.png",
  "/favicon-48x48.png",
  "/icon-192.png",
  "/icon-512.png",
  "/maskable-icon-512.png",
  "/spenza-app-icon-1024.png",
  "/spenza-mark-transparent.png",
  "/spenza-logo-dark-transparent.png",
  "/spenza-logo-light-transparent.png",
];

const localImageSource = (url) => {
  if (url.pathname !== "/_next/image") return null;

  const source = url.searchParams.get("url");
  if (!source) return null;

  const sourceUrl = new URL(source, self.location.origin);
  if (sourceUrl.origin !== self.location.origin) return null;

  return sourceUrl.pathname;
};

const cacheAppShell = async () => {
  const cache = await caches.open(CACHE);
  await cache.addAll(SHELL);
  const page = await fetch("/", { cache: "reload" });
  await cache.put("/", page.clone());
  const html = await page.text();
  const assets = [...html.matchAll(/(?:src|href)="([^"]+)"/g)]
    .map((match) => new URL(match[1], self.location.origin))
    .filter(
      (url) =>
        url.origin === self.location.origin &&
        url.pathname.startsWith("/_next/static/"),
    )
    .map((url) => url.href);
  await cache.addAll([...new Set(assets)]);
};

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(cacheAppShell());
});
self.addEventListener("activate", (event) =>
  event.waitUntil(
    Promise.all([
      self.clients.claim(),
      caches
        .keys()
        .then((keys) =>
          Promise.all(
            keys
              .filter((key) => key !== CACHE)
              .map((key) => caches.delete(key)),
          ),
        ),
    ]),
  ),
);
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin)
    return;

  if (event.request.mode === "navigate") {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          const copy = response.clone();
          event.waitUntil(
            caches.open(CACHE).then((cache) => cache.put("/", copy)),
          );
          return response;
        })
        .catch(() => caches.match("/")),
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then(async (cached) => {
      if (cached) return cached;

      const source = localImageSource(url);
      if (source) {
        const original = await caches.match(source);
        if (original) return original;
      }

      try {
        const response = await fetch(event.request);
        if (!response.ok) return response;
        const copy = response.clone();
        event.waitUntil(
          caches.open(CACHE).then((cache) => cache.put(event.request, copy)),
        );
        return response;
      } catch (error) {
        if (source) {
          const original = await caches.match(source);
          if (original) return original;
        }
        throw error;
      }
    }),
  );
});
