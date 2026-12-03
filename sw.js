// Offline shell + daily push notifications. Bump VERSION to ship updates.
importScripts("/idb.js");
const VERSION = "v2";
const SHELL = ["/", "/index.html", "/styles.css", "/app.js", "/idb.js", "/manifest.webmanifest", "/icons/icon-192.png", "/icons/icon-512.png", "/icons/apple-touch-icon.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// Stale-while-revalidate for the app shell; never cache /api.
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.pathname.startsWith("/api/")) return;
  if (url.origin !== location.origin && !url.host.includes("fonts.")) return;
  e.respondWith(
    caches.open(VERSION).then(async (cache) => {
      const hit = await cache.match(req, { ignoreSearch: url.origin === location.origin });
      const net = fetch(req).then((res) => { if (res.ok || res.type === "opaque") cache.put(req, res.clone()); return res; }).catch(() => hit);
      return hit || net;
    })
  );
});

// ---------- notifications ----------
const DAY = 86400000;
const parse = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const today = () => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); };
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function messagesFor(items) {
  const now = today();
  return items
    .map((it) => ({ it, left: Math.round((parse(it.date) - now) / DAY) }))
    .filter((x) => x.left >= 0)
    .sort((a, b) => a.left - b.left)
    .map(({ it, left }) => {
      const goals = (it.goals || []).filter(Boolean);
      if (left === 0) return { tag: it.id, left, title: `Today's the day: ${it.title}`, body: "You made it. Good luck!" };
      return {
        tag: it.id, left,
        title: `${plural(left, "day")} to go until ${it.title}`,
        body: goals.length ? `Today: ${goals.map((g, i) => (i ? g.charAt(0).toLowerCase() + g.slice(1) : cap(g))).join(" · ")}` : "One day closer.",
      };
    });
}

self.addEventListener("push", (e) => {
  let data = {};
  try { data = e.data ? e.data.json() : {}; } catch {}
  e.waitUntil((async () => {
    const items = (await self.cdStore.get("items").catch(() => null)) || [];
    const msgs = messagesFor(items);
    const opts = { icon: "/icons/icon-192.png", badge: "/icons/icon-192.png", data: { url: "/" } };
    if (self.navigator.setAppBadge) {
      try { msgs.length ? await self.navigator.setAppBadge(msgs[0].left) : await self.navigator.clearAppBadge(); } catch {}
    }
    if (!msgs.length) {
      return self.registration.showNotification("Countdown", {
        ...opts,
        body: data.kind === "test" ? "Notifications are on. You'll hear from me each morning." : "Nothing on the horizon. Tap to start a new countdown.",
      });
    }
    await Promise.all(msgs.map((m) => self.registration.showNotification(m.title, { ...opts, body: m.body, tag: m.tag, renotify: true })));
  })());
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    if (all.length) return all[0].focus();
    return self.clients.openWindow("/");
  })());
});
