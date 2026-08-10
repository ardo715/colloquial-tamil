// Service worker — offline support + installable PWA.
//
// Strategy:
//  • App shell (HTML/CSS/JS/JSON/icons): precached on install, served cache-first,
//    so every study mode works fully offline.
//  • Audio (audio/*.mp3): cached ON DEMAND — a track is stored the first time you
//    play it, so replays work offline without a big up-front download.
//  • Cross-origin (PDF.js CDN, Google Fonts): cached on demand too.
//  • Navigations fall back to the cached app when offline (it's a hash-routed SPA).

const VERSION = "v41";
const SHELL = `shell-${VERSION}`;
const RUNTIME = `runtime-${VERSION}`;

const SHELL_ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./css/styles.css",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable.png",
  "./js/app.js",
  "./js/state.js",
  "./js/srs.js",
  "./js/storage.js",
  "./js/transliterate.js",
  "./js/tts.js",
  "./js/flashcards.js",
  "./js/arcade.js",
  "./js/sync.js",
  "./js/welcome.js",
  "./js/timetrack.js",
  "./js/overview.js",
  "./js/dashboard.js",
  "./js/reader.js",
  "./js/listen.js",
  "./js/listenquiz.js",
  "./js/build.js",
  "./js/wordlookup.js",
  "./js/player.js",
  "./js/scriptdata.js",
  "./js/scriptdrill.js",
  "./js/surprise.js",
  "./js/examples.js",
  "./js/dialogueview.js",
  "./js/dictionary.js",
  "./js/progress.js",
  "./js/ui.js",
  "./js/data/vocab.json",
  "./js/data/lessons.json",
  "./js/data/audio.json",
  "./js/data/sentences.json",
  "./js/data/grammar.json",
  "./js/data/dialogues.json",
  "./js/data/categories.json",
  "./js/data/formal.json",
  "./js/data/answers.json",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SHELL && k !== RUNTIME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Cache-first with background fill for a request, stored in the given cache.
async function cacheFirst(request, cacheName) {
  const cached = await caches.match(request);
  if (cached) return cached;
  try {
    const resp = await fetch(request);
    if (resp && (resp.ok || resp.type === "opaque")) {
      const cache = await caches.open(cacheName);
      cache.put(request, resp.clone());
    }
    return resp;
  } catch (err) {
    return cached || Response.error();
  }
}

self.addEventListener("fetch", (e) => {
  const { request } = e;
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  // Never intercept Firebase/Google auth+Firestore traffic (let it hit the
  // network directly). Google Fonts (fonts.gstatic/googleapis) stay cacheable.
  if (
    url.hostname === "identitytoolkit.googleapis.com" ||
    url.hostname === "securetoken.googleapis.com" ||
    url.hostname === "firestore.googleapis.com" ||
    url.hostname.endsWith("firebaseapp.com") ||
    url.hostname.endsWith("firebaseio.com") ||
    (url.hostname === "www.gstatic.com" && url.pathname.includes("/firebasejs/"))
  ) {
    return;
  }

  // SPA navigations: network-first, fall back to the cached app shell.
  if (request.mode === "navigate") {
    e.respondWith(
      fetch(request).catch(() => caches.match("./index.html").then((r) => r || caches.match("./")))
    );
    return;
  }

  // Audio: on-demand caching (option C).
  if (url.pathname.includes("/audio/") && url.pathname.endsWith(".mp3")) {
    e.respondWith(cacheFirst(request, RUNTIME));
    return;
  }

  // Cross-origin (PDF.js CDN, fonts): cache on demand.
  if (url.origin !== self.location.origin) {
    e.respondWith(cacheFirst(request, RUNTIME));
    return;
  }

  // Same-origin shell/data: cache-first.
  e.respondWith(cacheFirst(request, SHELL));
});
