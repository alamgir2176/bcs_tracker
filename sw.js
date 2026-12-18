// Offline cache. Bump VERSION whenever any file changes so phones pick up the new copy.
const VERSION = "v62";
const CACHE = "bcs-tracker-" + VERSION;
const FILES = [
  "./",
  "index.html",
  "privacy.html",
  "icons/google.svg",
  "css/style.css",
  "js/app.js",
  "js/cal.js",
  "js/vocab333.js",
  "js/plan.js",
  "js/habit.js",
  "js/habit-data.js",
  "js/dict.js",
  "js/dict-data.js",
  "js/qa.js",
  "js/book.js",
  "js/qa-calc.js",
  "js/qdata.js",
  "js/qbank.js",
  "js/deck-data.js",
  "js/qb-sci.js", "js/qb-ict.js", "js/qb-geo.js", "js/qb-bd.js", "js/qb-intl.js", "js/qb-bn-gr.js", "js/qb-bn-lit.js", "js/qb-math.js", "js/qb-mental.js", "js/qb-moral.js",
  "js/plan-data.js",
  "js/cal-data.js",
  "js/holidays.js",
  "js/logic.js",
  "js/store.js",
  "js/ui.js",
  "js/blueprint.js",
  "js/forms.js",
  "js/dash.js",
  "data/important-topics.json",
  "data/full-100-days.json",
  "data/micro-140-days.json",
  "data/course-prelim-written.json",
  "data/syllabus.json",
  "js/heat.js",
  "js/search.js",
  "js/boot-theme.js",
  "js/sync.js",
  "js/tools.js",
  "js/notify.js",
  "js/tools-data.js",
  "js/cloud.js",
  "manifest.webmanifest",
  "icons/icon.svg",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon-maskable-512.png",
  "icons/apple-touch-icon.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("bcs-tracker-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Network first (so updates arrive), cache as the offline fallback.
self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  // Firebase's own scripts: keep a copy so a signed-in phone still starts offline
  if (req.method === "GET" && url.host === "www.gstatic.com" && url.pathname.startsWith("/firebasejs/")) {
    e.respondWith(caches.open(CACHE).then((c) => c.match(req).then((hit) => hit || fetch(req).then((res) => { if (res.ok) c.put(req, res.clone()); return res; }))));
    return;
  }
  if (req.method !== "GET" || url.origin !== location.origin) return;
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit || caches.match("index.html"))),
  );
});
