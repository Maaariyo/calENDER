// Groupy service worker: keeps the site usable offline, shows push reminders and handles their buttons.
// Bump CACHE when the caching rules change; old caches are deleted on activate.
const CACHE = "groupy-v1";
const PAGES = ["/", "/calendar/", "/lists/", "/together/", "/groups/", "/group/", "/settings/"];
const EXTRA = ["/manifest.webmanifest", "/icon-192.png", "/icon-512.png", "/icon.svg"];

// On install, store every page and the scripts, styles and fonts they load, so the site opens with no signal.
self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      for (const page of PAGES) {
        try {
          const res = await fetch(page, { cache: "no-cache" });
          if (!res.ok) continue;
          const html = await res.clone().text();
          await cache.put(page, res);
          const assets = [...new Set([...html.matchAll(/(?:src|href)="(\/_next\/static\/[^"]+)"/g)].map((m) => m[1]))];
          await Promise.all(assets.map(async (a) => (await cache.match(a)) || cache.add(a).catch(() => {})));
        } catch {
          /* offline during install: runtime caching fills in later */
        }
      }
      await Promise.all(EXTRA.map((u) => cache.add(u).catch(() => {})));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

/** The stored copy of a page: exact path, then with a trailing slash (/calendar -> /calendar/). */
async function cachedPage(url) {
  const path = url.pathname;
  return (
    (await caches.match(path, { ignoreSearch: true })) ||
    (!path.endsWith("/") && !/\.[a-z0-9]+$/i.test(path) ? await caches.match(`${path}/`, { ignoreSearch: true }) : undefined)
  );
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  // Only this site's own files. Data (Supabase) is never cached here; the app keeps its own copy.
  if (req.method !== "GET" || url.origin !== self.location.origin) return;
  // The router's page payloads carry a changing "_rsc" parameter: store them without it so the cache stays small
  // and an offline visit still finds them.
  const key = new URL(req.url);
  key.searchParams.delete("_rsc");
  const save = (res) => {
    if (res.ok && res.type === "basic") {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(key.href, copy));
    }
    return res;
  };
  if (url.pathname.startsWith("/_next/static/")) {
    // File names contain a content hash, so a cached copy is always correct.
    event.respondWith(caches.match(req).then((hit) => hit || fetch(req).then(save)));
    return;
  }
  // Pages and other files: network first so a new deploy shows at once; the stored copy when offline.
  event.respondWith(
    fetch(req)
      .then((res) => {
        // Pages are stored by path alone (the query string is read by the page itself).
        if (req.mode === "navigate" && res.ok && res.type === "basic") {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(url.pathname, copy));
          return res;
        }
        return save(res);
      })
      .catch(async () => (await caches.match(key.href)) || (await cachedPage(url)) || (req.mode === "navigate" && (await caches.match("/"))) || Response.error()),
  );
});

self.addEventListener("push", (event) => {
  let n = {};
  try {
    n = event.data ? event.data.json() : {};
  } catch {
    n = { title: "Groupy", body: event.data ? event.data.text() : "" };
  }
  event.waitUntil(
    self.registration.showNotification(n.title || "Groupy reminder", {
      body: n.body || "",
      tag: n.key || n.id,
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      data: n,
      actions: Array.isArray(n.actions) ? n.actions.slice(0, 2) : [],
    }),
  );
});

/** A button's server address must be the push function on https, never anything else. */
function actionUrl(n) {
  try {
    const u = new URL(n.actUrl);
    return u.protocol === "https:" && u.pathname.endsWith("/functions/v1/push") && u.searchParams.has("id") ? u : null;
  } catch {
    return null;
  }
}

self.addEventListener("notificationclick", (event) => {
  const n = event.notification.data || {};
  event.notification.close();
  // A button (done, snooze): tell the server without opening the site.
  const act = event.action ? actionUrl(n) : null;
  if (act) {
    act.searchParams.set("act", event.action);
    event.waitUntil(fetch(act.href, { method: "POST" }).catch(() => {}));
    return;
  }
  // Only ever open a page of this site.
  const target = new URL(typeof n.url === "string" ? n.url : "/", self.location.origin);
  const url = target.origin === self.location.origin ? target.href : `${self.location.origin}/`;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if ("focus" in c && "navigate" in c) {
          return c
            .navigate(url)
            .then((w) => (w || c).focus())
            .catch(() => self.clients.openWindow(url));
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
