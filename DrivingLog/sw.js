/* ========================================
   DrivingLog
   Service Worker (offline support)

   Serves the app from the phone's cache so it opens
   with no signal, and quietly fetches newer files in
   the background when online. After you push an update
   to GitHub, open the app once with signal and the new
   version appears the next time you open it.

   Change CACHE_VERSION (and APP_VERSION in app.js)
   whenever you publish a new version.
======================================== */

const CACHE_VERSION = "2.0.0";
const CACHE_NAME = `drivinglog-${CACHE_VERSION}`;

const APP_FILES = [
    "./",
    "./index.html",
    "./manifest.json",
    "./css/style.css",
    "./js/database.js",
    "./js/records.js",
    "./js/places.js",
    "./js/ui.js",
    "./js/camera.js",
    "./js/history.js",
    "./js/jszip.min.js",
    "./js/backup.js",
    "./js/settings.js",
    "./js/app.js",
    "./icons/icon-192.png",
    "./icons/icon-512.png",
    "./icons/icon-maskable-512.png"
];


/* ========================================
   INSTALL
   Each file is cached on its own, so one missing
   file can't stop the rest from being saved.
======================================== */

self.addEventListener("install", event => {

    event.waitUntil(
        caches.open(CACHE_NAME)
            .then(cache => Promise.all(
                APP_FILES.map(file =>
                    cache.add(new Request(file, { cache: "reload" }))
                        .catch(error => console.warn("Not cached:", file, error))
                )
            ))
            .then(() => self.skipWaiting())
    );

});


/* ========================================
   ACTIVATE: remove older caches
======================================== */

self.addEventListener("activate", event => {

    event.waitUntil(
        caches.keys()
            .then(names => Promise.all(
                names
                    .filter(name => name.startsWith("drivinglog-") && name !== CACHE_NAME)
                    .map(name => caches.delete(name))
            ))
            .then(() => self.clients.claim())
    );

});


/* ========================================
   FETCH: cached copy first, refresh in background
======================================== */

self.addEventListener("fetch", event => {

    const request = event.request;

    if (request.method !== "GET") {
        return;
    }

    const url = new URL(request.url);

    if (url.origin !== self.location.origin) {
        return;
    }

    event.respondWith((async () => {

        const cache = await caches.open(CACHE_NAME);
        const cached = await cache.match(request, { ignoreSearch: true })
            || (request.mode === "navigate" ? await cache.match("./index.html") : undefined);

        const network = fetch(request)
            .then(response => {
                if (response && response.status === 200 && response.type === "basic") {
                    cache.put(request, response.clone());
                }
                return response;
            })
            .catch(() => null);

        if (cached) {
            event.waitUntil(network);
            return cached;
        }

        const response = await network;

        if (response) {
            return response;
        }

        return new Response("Offline and not cached.", {
            status: 503,
            headers: { "Content-Type": "text/plain" }
        });

    })());

});
