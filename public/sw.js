// Sunday Line service worker (11.43): makes the site installable, shows push
// notifications, and (11.83) keeps the app and kept roads working with no signal.
//
// Online, pages and data always come from the network, so the site is current;
// the copies here are only used when the network doesn't answer.
//   sl-static   the app's own files: /_next/static is named by content, and the
//               map's helper (/maplibre) has its version in the address, so a
//               cached copy is never out of date. Files from old versions of the
//               site go once they've been unused for a week (dropOldFiles)
//   sl-pages    the last copy of the home page, the shell to open offline
//   sl-data     the road index files, for the map offline
//   sl-offline  what "Keep offline" saved for a road: its square, and the map,
//               terrain and label tiles along it (lib/offline.ts writes these)

const STATIC = "sl-static-v1";
const PAGES = "sl-pages-v1";
const DATA = "sl-data-v1";
const OFFLINE = "sl-offline-v1";
const KEEP = new Set([STATIC, PAGES, DATA, OFFLINE]);
// Registered with ?dev=1 by the development server: no saved copies of the app's files.
const DEV = new URL(self.location.href).searchParams.has("dev");
// How long to wait for the network before using a saved copy (weak signal).
const WAIT_MS = 6000;
// How long before a page that isn't coming opens the home page instead.
const WAIT_PAGE_MS = 20000;
// An app file nobody has used for this long is from an old version of the site.
const UNUSED_MS = 7 * 86400000;
// On a saved app file: when it was last used.
const USED = "x-sl-used";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith("sl-") && !KEEP.has(k)) await caches.delete(k);
  await self.clients.claim();
})()));

function timed(promise, ms = WAIT_MS) {
  return Promise.race([promise, new Promise((_, no) => setTimeout(() => no(new Error("slow")), ms))]);
}

// The network first; a saved copy if it fails or is too slow. With no saved
// copy, a slow answer is still better than none, so it keeps waiting.
async function networkFirst(req, cacheName, save) {
  const net = fetch(req).then((res) => {
    if (save && res.ok) {
      const copy = res.clone();
      caches.open(cacheName).then((c) => c.put(req.url, copy)).catch(() => {});
    }
    return res;
  });
  try {
    return await timed(net);
  } catch {
    return (await caches.match(req.url, { cacheName })) || net;
  }
}

// A saved copy first (it never changes); the network otherwise.
async function cacheFirst(req, cacheName) {
  return (await caches.match(req.url, { cacheName })) || fetch(req);
}

// ---- The app's own files ----

function keepStatic(url, res) {
  const headers = new Headers(res.headers);
  headers.set(USED, String(Date.now()));
  return caches.open(STATIC).then((c) => c.put(url, new Response(res.body, { status: res.status, headers }))).catch(() => {});
}

// App files asked for since this worker started, so dropOldFiles can't take one being used now.
const asked = new Set();

// A saved copy first, marked as used (at most once a day); the network otherwise.
async function appFile(req) {
  asked.add(req.url);
  const hit = await caches.match(req.url, { cacheName: STATIC });
  if (hit) {
    if (Date.now() - Number(hit.headers.get(USED)) > 86400000) keepStatic(req.url, hit.clone());
    return hit;
  }
  const res = await fetch(req);
  if (res.ok) keepStatic(req.url, res.clone());
  return res;
}

const appFiles = (html) => new Set(html.match(/\/_next\/static\/[^"'()\s\\]+/g) || []);

// In sl-pages while files from an old version of the site may be left over.
const LEFTOVERS = "/old-files";

/**
 * Saves the home page. When it comes from a new version of the site, the old
 * version's files go too: the ones the new page doesn't name and nobody has
 * used for a week. If another tab is open, which may be running the old
 * version, they wait until the home page is next opened on its own. Kept roads
 * (sl-offline) are never touched.
 */
async function saveHome(res, opening) {
  const pages = await caches.open(PAGES);
  const before = await pages.match("/");
  const was = before ? appFiles(await before.text()) : new Set();
  const now = appFiles(await res.clone().text());
  await pages.put("/", res);
  if ([...now].some((f) => !was.has(f))) await pages.put(LEFTOVERS, new Response(""));
  if (!(await pages.match(LEFTOVERS))) return;
  const tabs = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  if (tabs.some((t) => t.id !== opening)) return;
  await dropOldFiles(now);
  await pages.delete(LEFTOVERS);
}

async function dropOldFiles(now) {
  const files = await caches.open(STATIC);
  for (const req of await files.keys()) {
    const url = new URL(req.url);
    if (now.has(url.pathname + url.search) || asked.has(req.url)) continue;
    const res = await files.match(req);
    const used = Number(res && res.headers.get(USED));
    // Saved before files were marked: its week starts now.
    if (res && !used) await keepStatic(req.url, res);
    else if (Date.now() - used > UNUSED_MS && !asked.has(req.url)) await files.delete(req);
  }
}

const TILE = /(tiles\.openfreemap\.org\/(planet\/|fonts\/)|\/streets\/|elevation-tiles-prod\/terrarium\/)/;
const CELL = /sunday-line-data\/cells\/-?\d+_-?\d+\.json$|\/data\/us\/cells\/-?\d+_-?\d+\.json$/;

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const here = url.origin === self.location.origin;

  if (req.mode === "navigate" && here) {
    // Pages: always the network. With no signal, the home page (the app shell)
    // opens instead. It's the wrong page for any other address, so those wait
    // longer for their own, and signing in never gets it: its address holds the
    // sign-in, which the home page would lose.
    event.respondWith((async () => {
      const home = url.pathname === "/";
      const net = fetch(req);
      if (/^\/(auth|signin)(\/|$)/.test(url.pathname)) return net;
      try {
        const res = await timed(net, home ? WAIT_MS : WAIT_PAGE_MS);
        if (res.ok && home) event.waitUntil(saveHome(res.clone(), event.resultingClientId).catch(() => {}));
        return res;
      } catch {
        return (await caches.match("/", { cacheName: PAGES })) || net;
      }
    })());
    return;
  }
  if (here && (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/maplibre/"))) {
    event.respondWith(DEV ? networkFirst(req, STATIC, true) : appFile(req));
    return;
  }
  if (here && url.pathname.startsWith("/icons/")) {
    // Icons keep their names when the picture changes: current online, the saved copy offline.
    event.respondWith(networkFirst(req, STATIC, true));
    return;
  }
  if (here && /^\/data\/us\/(index|top|road-cells|moved)\.json$/.test(url.pathname)) {
    event.respondWith(networkFirst(req, DATA, url.pathname !== "/data/us/road-cells.json"));
    return;
  }
  if (/^https:\/\/tiles\.openfreemap\.org\/planet$/.test(url.href) || (here && url.pathname === "/streets")) {
    // The street map's tile list: current online, the kept copy offline.
    event.respondWith(networkFirst(req, OFFLINE, false));
    return;
  }
  if (CELL.test(url.href)) {
    // A kept road's square: current online, the kept copy offline.
    event.respondWith(networkFirst(req, OFFLINE, false));
    return;
  }
  if (TILE.test(url.href)) {
    // Map tiles and labels: a kept copy if there is one (they hardly change).
    event.respondWith(cacheFirst(req, OFFLINE));
  }
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }
  // The number on the installed app's icon (11.76), where the phone supports it.
  const badge = typeof data.badge === "number" && self.navigator.setAppBadge
    ? (data.badge > 0 ? self.navigator.setAppBadge(data.badge) : self.navigator.clearAppBadge()).catch(() => {})
    : Promise.resolve();
  event.waitUntil(
    badge.then(() => self.registration.showNotification(data.title || "Sunday Line", {
      body: data.body || "",
      icon: "/icons/icon-192.png",
      badge: "/icons/badge-96.png",
      tag: data.tag,
      renotify: Boolean(data.tag),
      data: { url: data.url || "/notifications" },
    })),
  );
});

// Tapping a notification opens it in an open Sunday Line window, or a new one.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/notifications", self.location.origin);
  const target = url.origin === self.location.origin ? url.href : new URL("/notifications", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((wins) => {
      for (const w of wins) {
        if (new URL(w.url).origin === self.location.origin && "navigate" in w) {
          return w.navigate(target).then((c) => (c || w).focus());
        }
      }
      return self.clients.openWindow(target);
    }),
  );
});
