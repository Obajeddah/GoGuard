// Service worker for the GoGuard Bus app (driver phone).
// It only ever handles the bus app, so saving it never affects the parent or
// guard apps on the same phone. The saved copies make the app open instantly
// and still open when the signal drops on the road.

const CACHE_NAME = "goguard-bus-v1";
const SCOPE_PATH = "/bus-app";
const SHELL = "/bus-app";
const PRECACHE = [
  SHELL,
  "/bus-manifest.json",
  "/icons/icon-192x192.png",
  "/icons/icon-512x512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      // One missing file must not stop the app being saved for offline use.
      Promise.allSettled(PRECACHE.map((url) => cache.add(url))),
    ),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      // Only retire old copies of this app. Deleting every other cache used to
      // wipe the parent and guard apps' offline copies on the same phone.
      .then((names) =>
        Promise.all(
          names
            .filter((n) => n.startsWith("goguard-bus-") && n !== CACHE_NAME)
            .map((n) => caches.delete(n)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

function isMine(url) {
  return (
    url.pathname === SCOPE_PATH ||
    url.pathname.startsWith(`${SCOPE_PATH}/`) ||
    url.pathname.startsWith("/assets/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname === "/bus-manifest.json"
  );
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || !isMine(url)) return;

  // Pages come from the network first so a newly released app is used straight
  // away; the saved copy is only for when the phone is genuinely offline.
  const acceptsHtml = (request.headers.get("accept") || "").includes("text/html");
  if (request.mode === "navigate" || acceptsHtml) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            void caches.open(CACHE_NAME).then((cache) => cache.put(SHELL, copy));
          }
          return response;
        })
        .catch(() => caches.match(SHELL).then((cached) => cached || new Response("Offline", { status: 503 }))),
    );
    return;
  }

  // Scripts, styles and icons: use the saved copy and refresh it quietly.
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) {
        event.waitUntil(
          fetch(request)
            .then((response) => {
              if (response.ok) {
                return caches.open(CACHE_NAME).then((cache) => cache.put(request, response.clone()));
              }
            })
            .catch(() => {
              // Offline: the saved copy is already being used.
            }),
        );
        return cached;
      }
      return fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            void caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => new Response("Offline", { status: 503 }));
    }),
  );
});
