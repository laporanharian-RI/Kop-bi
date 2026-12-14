// KOPERASI BUMI IMPACT — Service Worker (Zero-Stale Cache & Role Web Push)
const SW_VERSION = "kbi-sw-2026-12-14-v4";
const STATIC_CACHE = "kbi-static-" + SW_VERSION;
const CORE_ASSETS = [
  "./",
  "./index.html",
  "./app_5v2_updated_check_2.js"
];

self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE)
      .then((cache) => cache.addAll(CORE_ASSETS))
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== STATIC_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  const isHtml = req.mode === "navigate" || url.pathname.endsWith(".html") || url.pathname === "/";
  const isScriptOrWorker = url.pathname.endsWith(".js") || url.pathname.endsWith(".json");

  // Selalu utamakan jaringan (Network-First, no-store) untuk HTML, JS, dan SW agar tidak menarik cache lama
  if (isHtml || isScriptOrWorker) {
    event.respondWith(
      fetch(new Request(req, { cache: "no-store" }))
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(STATIC_CACHE).then((cache) => cache.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(req))
    );
    return;
  }

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(STATIC_CACHE).then((cache) => cache.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req))
  );
});

self.addEventListener("push", (event) => {
  let payload = {
    title: "KOPERASI BUMI IMPACT",
    body: "Ada pembaruan notifikasi baru.",
    url: "./index.html",
    tag: "kbi-push-" + Date.now()
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = { ...payload, ...parsed };
    } catch (_) {
      const txt = event.data.text();
      if (txt) payload.body = txt;
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title || "KOPERASI BUMI IMPACT", {
      body: payload.body || "Ada pembaruan baru.",
      tag: payload.tag || ("kbi-push-" + Date.now()),
      icon: payload.icon || "./index.html",
      badge: payload.badge || "./index.html",
      vibrate: [200, 100, 200],
      data: { url: payload.url || "./index.html", extra: payload.data || {} }
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || "./index.html";

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url && "focus" in client) {
          client.navigate(targetUrl).catch(() => {});
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});
