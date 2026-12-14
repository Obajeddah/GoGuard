// Service worker for the GoGuard Guard app (gate phone).
// It only handles the gate scanner, so a guard's phone still opens straight to
// the scanner with no admin pages behind it.

const CACHE_NAME = "goguard-guard-v2";
const SCOPE_PATH = "/gate-scanner";
const SHELL = "/gate-scanner";
const PRECACHE = ["/guard-manifest.json", "/icons/icon-192x192.png", "/icons/icon-512x512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await Promise.allSettled(PRECACHE.map((url) => cache.add(url)));
      // The scanner needs a session, so a signed-out visit answers with a
      // redirect to sign-in. Only a real scanner page can be the offline shell.
      try {
        const shell = await fetch(SHELL, { redirect: "follow" });
        if (shell.ok && !shell.redirected) await cache.put(SHELL, shell.clone());
      } catch {
        // Installing while offline is fine; the first online visit fills this.
      }
    }),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      // Only retire old copies of this app. Deleting every other cache used to
      // wipe the parent and bus apps' offline copies on the same phone.
      .then((names) =>
        Promise.all(
          names
            .filter((n) => n.startsWith("goguard-guard-") && n !== CACHE_NAME)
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
    url.pathname === "/guard-manifest.json"
  );
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || !isMine(url)) return;

  // Always try the network first for pages: passes must be checked against the
  // live school list, never against a copy saved yesterday.
  const acceptsHtml = (request.headers.get("accept") || "").includes("text/html");
  if (request.mode === "navigate" || acceptsHtml) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok && !response.redirected) {
            const copy = response.clone();
            void caches.open(CACHE_NAME).then((cache) => cache.put(SHELL, copy));
          }
          return response;
        })
        .catch(() => caches.match(SHELL).then((cached) => cached || new Response("Offline", { status: 503 }))),
    );
    return;
  }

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
