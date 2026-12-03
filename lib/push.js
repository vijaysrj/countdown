// Shared server helpers: VAPID setup and the subscription store.
import webpush from "web-push";
import { put, list, del, get } from "@vercel/blob";
import { createHash } from "node:crypto";
import { neon } from "@neondatabase/serverless";

const PREFIX = "subs/";

export function vapidReady() {
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = process.env;
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) return false;
  webpush.setVapidDetails(VAPID_SUBJECT || "https://countdown.vercel.app", VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
  return true;
}

const keyFor = (endpoint) => createHash("sha256").update(endpoint).digest("hex").slice(0, 32);

// Storage, first one configured wins: Postgres (DATABASE_URL, e.g. Neon), Upstash Redis, private Vercel Blob.
// Postgres uses its own table, so it can safely share a database with other apps.
const PG_URL = process.env.DATABASE_URL || process.env.POSTGRES_URL;
let pgReady;
function pg() {
  const sql = neon(PG_URL);
  pgReady ||= sql`CREATE TABLE IF NOT EXISTS countdown_push_subs (id text PRIMARY KEY, sub jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())`;
  return pgReady.then(() => sql);
}

const REDIS_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const REDIS_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
async function redis(...cmd) {
  const r = await fetch(REDIS_URL, { method: "POST", headers: { Authorization: `Bearer ${REDIS_TOKEN}` }, body: JSON.stringify(cmd) });
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return j.result;
}
const useRedis = () => Boolean(REDIS_URL && REDIS_TOKEN);

export function isValidSubscription(s) {
  return s && typeof s.endpoint === "string" && /^https:\/\//.test(s.endpoint) && s.endpoint.length < 1000 &&
    s.keys && typeof s.keys.p256dh === "string" && typeof s.keys.auth === "string";
}

export async function saveSubscription(sub) {
  const clean = JSON.stringify({ endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } });
  if (PG_URL) {
    const sql = await pg();
    return sql`INSERT INTO countdown_push_subs (id, sub) VALUES (${keyFor(sub.endpoint)}, ${clean}::jsonb)
      ON CONFLICT (id) DO UPDATE SET sub = EXCLUDED.sub, updated_at = now()`;
  }
  if (useRedis()) return redis("HSET", "countdown:subs", keyFor(sub.endpoint), clean);
  await put(PREFIX + keyFor(sub.endpoint) + ".json", clean, {
    access: "private", addRandomSuffix: false, allowOverwrite: true, contentType: "application/json",
  });
}

export async function removeSubscription(endpoint) {
  if (PG_URL) { const sql = await pg(); return sql`DELETE FROM countdown_push_subs WHERE id = ${keyFor(endpoint)}`; }
  if (useRedis()) return redis("HDEL", "countdown:subs", keyFor(endpoint));
  await del(PREFIX + keyFor(endpoint) + ".json");
}

export async function allSubscriptions() {
  if (PG_URL) { const sql = await pg(); return (await sql`SELECT sub FROM countdown_push_subs`).map((r) => r.sub); }
  if (useRedis()) {
    const flat = (await redis("HGETALL", "countdown:subs")) || [];
    return flat.filter((_, i) => i % 2 === 1).map((v) => JSON.parse(v));
  }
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
