// Countdown: everything lives on this device (localStorage, mirrored to IndexedDB for the service worker).
import "/idb.js";
const STORE_KEY = "countdown.v1";
const DAY = 86400000;

export const THEMES = {
  dawn:   { a: "#ff9a76", b: "#ff5e8a", c: "#7b4bff", glow: "#ffc6a8", name: "Dawn" },
  ocean:  { a: "#2ec5ff", b: "#2b6cff", c: "#00d4a6", glow: "#9ee7ff", name: "Ocean" },
  forest: { a: "#3fd18a", b: "#0f8f6a", c: "#d6c84b", glow: "#b6f5c9", name: "Forest" },
  ember:  { a: "#ffb03a", b: "#ff4d2e", c: "#b0123d", glow: "#ffd58a", name: "Ember" },
  dusk:   { a: "#a77bff", b: "#5b3cff", c: "#ff6fb5", glow: "#d9c4ff", name: "Dusk" },
  moon:   { a: "#c9d2e3", b: "#6b7a99", c: "#3b4560", glow: "#eef2fa", name: "Moon" },
};

// ---------- storage ----------
function load() {
  try { return JSON.parse(localStorage.getItem(STORE_KEY)) || []; } catch { return []; }
}
function save(list) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(list)); } catch {}
  self.cdStore?.set("items", list).catch(() => {});
  updateBadge(list);
}
function updateBadge(list) {
  if (!navigator.setAppBadge) return;
  const lefts = list.map((it) => daysBetween(today(), parse(it.date))).filter((n) => n > 0);
  (lefts.length ? navigator.setAppBadge(Math.min(...lefts)) : navigator.clearAppBadge()).catch(() => {});
}
let items = load();

// ---------- date helpers (all in local time, by calendar day) ----------
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const parse = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const today = () => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); };
const daysBetween = (a, b) => Math.round((b - a) / DAY);
const fmtDate = (s) => parse(s).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

export function status(item, now = today()) {
  const target = parse(item.date);
  const start = parse(item.createdAt && item.createdAt <= item.date ? item.createdAt : iso(now));
  const left = daysBetween(now, target);
  const total = Math.max(1, daysBetween(start, target));
  const elapsed = Math.min(total, Math.max(0, total - left));
  return { left, total, elapsed, pct: Math.round((elapsed / total) * 100) };
}

// ---------- rendering ----------
const track = document.getElementById("track");
const pager = document.getElementById("dots");
let active = 0;

function dialSVG(s) {
  // One dot per day (or per week for long countdowns), arranged in a ring.
  const perWeek = s.total > 120;
  const n = perWeek ? Math.ceil(s.total / 7) : s.total;
  const done = perWeek ? Math.floor(s.elapsed / 7) : s.elapsed;
  const r = 46, cx = 50, cy = 50;
  const size = Math.max(0.55, Math.min(1.5, 60 / n));
  let dots = "";
  for (let i = 0; i < n; i++) {
    const ang = -Math.PI / 2 + (i / n) * Math.PI * 2;
    const x = (cx + r * Math.cos(ang)).toFixed(2), y = (cy + r * Math.sin(ang)).toFixed(2);
    const cls = i < done ? "day" : i === done && s.left > 0 ? "day today" : "day left";
    dots += `<circle class="${cls}" cx="${x}" cy="${y}" r="${(cls.includes("today") ? size * 1.25 : size).toFixed(2)}"/>`;
  }
  return `<svg viewBox="0 0 100 100" aria-hidden="true">${dots}</svg>`;
}

function slideHTML(item) {
  const s = status(item);
  const title = esc(item.title);
  let big, unit, sentence;
  if (s.left > 0) {
    big = s.left; unit = s.left === 1 ? "day to go" : "days to go";
    sentence = `<b>${plural(s.left, "day")}</b> to go until <i>${title}</i>`;
  } else if (s.left === 0) {
    big = "Today"; unit = "is the day";
    sentence = `The day is here: <i>${title}</i>. You made it.`;
  } else {
    big = -s.left; unit = s.left === -1 ? "day ago" : "days ago";
    sentence = `<i>${title}</i> was ${plural(-s.left, "day")} ago`;
  }
  const weeks = Math.floor(s.left / 7), rem = s.left % 7;
  const weekLine = s.left >= 7 ? `${plural(weeks, "week")}${rem ? `, ${plural(rem, "day")}` : ""} · ` : "";
  const meta = s.left > 0
    ? `${weekLine}${s.elapsed === 0 ? "Day one. Let's go" : `${s.pct}% of the way there`}<span class="bar"><span style="width:${Math.max(2, s.pct)}%"></span></span>`
    : "";
  const goals = (item.goals || []).filter(Boolean);
  return `
    <section class="slide ${s.left <= 0 ? "arrived" : ""}" data-id="${item.id}" aria-label="${title}">
      <div class="dial">
        ${dialSVG(s)}
        <div class="center"><div class="big">${big}</div><div class="big-unit">${unit}</div></div>
      </div>
      <div class="copy">
        <div class="when">${fmtDate(item.date)}</div>
        <h1 class="sentence">${sentence}</h1>
        ${meta ? `<div class="meta">${meta}</div>` : ""}
        ${goals.length ? `<ul class="reminders">${goals.map((g) => `<li>${esc(g)}</li>`).join("")}</ul>` : ""}
        <button class="edit-link" data-edit="${item.id}">Edit</button>
      </div>
    </section>`;
}

function emptyHTML() {
  return `
    <section class="slide empty">
      <div class="when">Your next big day</div>
      <h1 class="sentence">What are you <i>counting down</i> to?</h1>
      <p>A blood test, a trip, a race, a birthday. Pick a day and the reminders that will get you there.</p>
      <button class="primary" data-new>Create a countdown</button>
    </section>`;
}

function render() {
  items.sort((a, b) => a.date.localeCompare(b.date));
  track.innerHTML = items.length ? items.map(slideHTML).join("") : emptyHTML();
  pager.innerHTML = items.length > 1 ? items.map((it, i) => `<button aria-label="${esc(it.title)}" data-go="${i}"></button>`).join("") : "";
  active = Math.min(active, Math.max(0, items.length - 1));
  track.scrollTo({ left: active * track.clientWidth, behavior: "instant" });
  setActive(active, true);
}

function setActive(i, force) {
  if (i === active && !force) return;
  active = i;
  const item = items[i];
  applyTheme(item ? item.theme : "dawn");
  [...pager.children].forEach((b, j) => b.classList.toggle("on", j === i));
  if (item && status(item).left === 0) sparkle();
}

function applyTheme(key) {
  const t = THEMES[key] || THEMES.dawn;
  const r = document.documentElement.style;
  for (const k of ["a", "b", "c", "glow"]) r.setProperty(`--${k}`, t[k]);
}

let scrollRaf;
track.addEventListener("scroll", () => {
  cancelAnimationFrame(scrollRaf);
  scrollRaf = requestAnimationFrame(() => setActive(Math.round(track.scrollLeft / track.clientWidth)));
});
pager.addEventListener("click", (e) => {
  const i = e.target.dataset.go;
  if (i != null) track.scrollTo({ left: +i * track.clientWidth, behavior: "smooth" });
});
document.addEventListener("keydown", (e) => {
  if (!sheet.hidden) { if (e.key === "Escape") closeSheet(); return; }
  if (e.key === "ArrowRight") track.scrollBy({ left: track.clientWidth, behavior: "smooth" });
  if (e.key === "ArrowLeft") track.scrollBy({ left: -track.clientWidth, behavior: "smooth" });
});

function sparkle() {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  for (let i = 0; i < 36; i++) {
    const s = document.createElement("div");
    s.className = "spark";
    s.style.left = "50%"; s.style.top = "42%";
    const a = Math.random() * Math.PI * 2, d = 120 + Math.random() * 260;
    s.style.setProperty("--dx", `${Math.cos(a) * d}px`);
    s.style.setProperty("--dy", `${Math.sin(a) * d}px`);
    s.style.animationDelay = `${Math.random() * 0.3}s`;
    document.body.appendChild(s);
    setTimeout(() => s.remove(), 2600);
  }
}

// ---------- create / edit sheet ----------
const sheet = document.getElementById("sheet");
const scrim = document.getElementById("scrim");
const fTitle = document.getElementById("fTitle");
const fDate = document.getElementById("fDate");
const fGoals = document.getElementById("fGoals");
const fThemes = document.getElementById("fThemes");
const deleteBtn = document.getElementById("deleteBtn");
let editingId = null, pickedTheme = "dawn";

fThemes.innerHTML = Object.entries(THEMES).map(([k, t]) =>
  `<button type="button" class="swatch" role="radio" aria-label="${t.name}" data-theme="${k}" style="background:linear-gradient(135deg,${t.a},${t.b})"></button>`).join("");
fThemes.addEventListener("click", (e) => { const k = e.target.dataset.theme; if (k) pickTheme(k); });
function pickTheme(k) {
  pickedTheme = k;
  [...fThemes.children].forEach((b) => b.setAttribute("aria-checked", b.dataset.theme === k));
  applyTheme(k); // live preview
}

function openSheet(id) {
  editingId = id || null;
  const it = items.find((x) => x.id === id);
  document.getElementById("sheetTitle").textContent = it ? "Edit countdown" : "New countdown";
  document.getElementById("saveBtn").textContent = it ? "Save" : "Start counting";
  deleteBtn.hidden = !it;
  fTitle.value = it ? it.title : "";
  fDate.value = it ? it.date : iso(new Date(today().getTime() + 42 * DAY));
  fDate.min = it ? "" : iso(today());
  fGoals.value = it ? (it.goals || []).join("\n") : "";
  const used = new Set(items.map((x) => x.theme));
  pickTheme(it ? it.theme : Object.keys(THEMES).find((k) => !used.has(k)) || "dawn");
  sheet.hidden = scrim.hidden = false;
  if (!it) setTimeout(() => fTitle.focus(), 350);
}
function closeSheet() {
  sheet.hidden = scrim.hidden = true;
  setActive(active, true); // restore theme after preview
}

sheet.addEventListener("submit", (e) => {
  e.preventDefault();
  const data = {
    title: fTitle.value.trim(),
    date: fDate.value,
    goals: fGoals.value.split("\n").map((s) => s.trim()).filter(Boolean),
    theme: pickedTheme,
  };
  if (!data.title || !data.date) return;
  let id = editingId;
  if (id) Object.assign(items.find((x) => x.id === id), data);
  else { id = crypto.randomUUID?.() || String(Date.now()); items.push({ id, createdAt: iso(today()), ...data }); }
  save(items);
  sheet.hidden = scrim.hidden = true;
  items.sort((a, b) => a.date.localeCompare(b.date));
  active = items.findIndex((x) => x.id === id);
  render();
});
deleteBtn.addEventListener("click", () => {
  if (!editingId) return;
  items = items.filter((x) => x.id !== editingId);
  save(items); closeSheet(); render();
});
document.getElementById("cancelBtn").addEventListener("click", closeSheet);
scrim.addEventListener("click", closeSheet);
document.getElementById("addBtn").addEventListener("click", () => openSheet());
track.addEventListener("click", (e) => {
  if (e.target.closest("[data-new]")) openSheet();
  const ed = e.target.closest("[data-edit]");
  if (ed) openSheet(ed.dataset.edit);
});

// ---------- stay fresh: re-render when the calendar day changes ----------
let lastDay = iso(today());
const tick = () => { const d = iso(today()); if (d !== lastDay) { lastDay = d; render(); } };
setInterval(tick, 60000);
document.addEventListener("visibilitychange", () => !document.hidden && tick());
addEventListener("resize", () => track.scrollTo({ left: active * track.clientWidth, behavior: "instant" }));

// ---------- iPhone "Add to Home Screen" hint ----------
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
const standalone = navigator.standalone || matchMedia("(display-mode: standalone)").matches;
const hint = document.getElementById("install");
let hintDismissed = false;
try { hintDismissed = localStorage.getItem("countdown.hint") === "1"; } catch {}
if (isIOS && !standalone && !hintDismissed) hint.hidden = false;
document.getElementById("installClose").addEventListener("click", () => {
  hint.hidden = true;
  try { localStorage.setItem("countdown.hint", "1"); } catch {}
});

// ---------- daily notifications ----------
const bellBtn = document.getElementById("bellBtn");
const bellDot = bellBtn.querySelector(".bell-dot");
const notifySheet = document.getElementById("notifySheet");
const notifyCopy = document.getElementById("notifyCopy");
const notifyActions = document.getElementById("notifyActions");
const toastEl = document.getElementById("toast");
const pushSupported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const swReady = "serviceWorker" in navigator ? navigator.serviceWorker.register("/sw.js").then(() => navigator.serviceWorker.ready) : Promise.reject();
swReady.catch(() => {});

let toastTimer;
function toast(msg) {
  toastEl.textContent = msg; toastEl.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (toastEl.hidden = true), 4200);
}
const b64ToBytes = (b64) => {
  const s = atob((b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};
async function currentSub() {
  if (!pushSupported) return null;
  try { return await (await swReady).pushManager.getSubscription(); } catch { return null; }
}
async function api(method, body) {
  const r = await fetch("/api/subscribe", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Server said ${r.status}`);
  return j;
}
async function turnOn() {
  const perm = await Notification.requestPermission();
  if (perm !== "granted") throw new Error("Notifications are blocked. Allow them in Settings > Notifications > Countdown.");
  const r = await fetch("/api/vapid"); const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "Couldn't reach the server.");
  const reg = await swReady;
  const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(j.publicKey) });
  await api("POST", { subscription: sub.toJSON(), test: true });
}
async function turnOff() {
  const sub = await currentSub();
  if (sub) { await api("DELETE", { endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe(); }
}
async function sendTest() {
  const sub = await currentSub();
  if (sub) await api("POST", { subscription: sub.toJSON(), test: true });
}
async function refreshBell() { bellDot.hidden = !(await currentSub()); }

function button(label, cls, fn) {
  const b = document.createElement("button"); b.type = "button"; b.className = cls; b.textContent = label;
  b.addEventListener("click", async () => {
    b.disabled = true;
    try { await fn(); } catch (err) { toast(err.message); } finally { b.disabled = false; }
  });
  return b;
}
async function openNotify() {
  notifyActions.replaceChildren();
  const close = () => { notifySheet.hidden = scrim.hidden = true; };
  if (!pushSupported) {
    notifyCopy.innerHTML = isIOS && !standalone
      ? "On iPhone, reminders work once Countdown is on your Home Screen. Tap <b>Share</b>, then <b>Add to Home Screen</b>, and open it from there."
      : "This browser can't receive notifications. Try Safari on iPhone (from the Home Screen) or Chrome.";
    notifyActions.append(button("Got it", "primary", close));
  } else if (await currentSub()) {
    notifyCopy.innerHTML = "You're all set. Every morning, around <b>8 AM</b>, you'll get your countdown and today's reminders. Your countdowns never leave this phone: the message is written right here on the device.";
    notifyActions.append(
      button("Turn off", "ghost danger", async () => { await turnOff(); close(); refreshBell(); toast("Morning nudges are off."); }),
      Object.assign(document.createElement("span"), { className: "spacer" }),
      button("Send a test", "primary", async () => { await sendTest(); toast("Test sent. It should arrive in a few seconds."); }),
    );
  } else {
    notifyCopy.innerHTML = "Get a gentle nudge every morning, around <b>8 AM</b>: how many days are left and today's reminders. Like “<b>29 days to go until the blood test</b>. Today: cut down on sugar · go to the gym”.";
    notifyActions.append(
      button("Not now", "ghost", async () => close()),
      Object.assign(document.createElement("span"), { className: "spacer" }),
      button("Turn on", "primary", async () => { await turnOn(); close(); refreshBell(); toast("Done! A test nudge is on its way."); }),
    );
  }
  notifySheet.hidden = scrim.hidden = false;
}
bellBtn.addEventListener("click", openNotify);
scrim.addEventListener("click", () => (notifySheet.hidden = true));

save(items); // mirror to IndexedDB + refresh app badge on every launch
refreshBell();
render();
