const version = "rajbuild-dpr-v1";
const urls = ["/offline-dpr/entry.html", "/offline-dpr/entry.js"];
self.addEventListener("install", (event) =>
  event.waitUntil(
    (async () => {
      const cache = await caches.open(version);
      await cache.addAll(
        urls.map(
          (url) => new Request(url, { cache: "reload", redirect: "error" }),
        ),
      );
      await self.skipWaiting();
    })(),
  ),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith("rajbuild-dpr-") && key !== version)
          await caches.delete(key);
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (
    event.request.method !== "GET" ||
    url.origin !== self.location.origin ||
    !urls.includes(url.pathname)
  )
    return;
  event.respondWith(
    caches
      .open(version)
      .then(
        async (cache) =>
          (await cache.match(url.pathname)) ?? fetch(event.request),
      ),
  );
});
