// Shared server helpers: VAPID setup and the subscription store (private Vercel Blob).
import webpush from "web-push";
import { put, list, del, get } from "@vercel/blob";
import { createHash } from "node:crypto";

const PREFIX = "subs/";

export function vapidReady() {
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = process.env;
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) return false;
  webpush.setVapidDetails(VAPID_SUBJECT || "https://countdown.vercel.app", VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
  return true;
}

const keyFor = (endpoint) => PREFIX + createHash("sha256").update(endpoint).digest("hex").slice(0, 32) + ".json";

export function isValidSubscription(s) {
  return s && typeof s.endpoint === "string" && /^https:\/\//.test(s.endpoint) && s.endpoint.length < 1000 &&
    s.keys && typeof s.keys.p256dh === "string" && typeof s.keys.auth === "string";
}

export async function saveSubscription(sub) {
  const clean = { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } };
  await put(keyFor(sub.endpoint), JSON.stringify(clean), {
    access: "private", addRandomSuffix: false, allowOverwrite: true, contentType: "application/json",
  });
}

export async function removeSubscription(endpoint) {
  await del(keyFor(endpoint));
}

export async function hasSubscription(endpoint) {
  return (await get(keyFor(endpoint), { access: "private", useCache: false })) !== null;
}

export async function allSubscriptions() {
  const out = [];
  let cursor, hasMore = true;
  while (hasMore) {
    const page = await list({ prefix: PREFIX, cursor });
    for (const b of page.blobs) {
      const r = await get(b.pathname, { access: "private", useCache: false });
      if (r) out.push(JSON.parse(await new Response(r.stream).text()));
    }
    hasMore = page.hasMore; cursor = page.cursor;
  }
  return out;
}

// Sends one push. The service worker builds the text from the countdowns stored on the phone,
// so the server never sees what you are counting down to.
export async function sendPush(sub, payload = { kind: "daily" }) {
  try {
    await webpush.sendNotification(sub, JSON.stringify(payload), { TTL: 6 * 3600, urgency: "normal" });
    return "sent";
  } catch (e) {
    if (e.statusCode === 404 || e.statusCode === 410) { await removeSubscription(sub.endpoint); return "expired"; }
    return `error ${e.statusCode || e.message}`;
  }
}

export async function readJson(req) {
  if (req.body && typeof req.body === "object") return req.body;
  const chunks = []; for await (const c of req) chunks.push(c);
  try { return JSON.parse(Buffer.concat(chunks).toString() || "{}"); } catch { return {}; }
}
