// POST /api/subscribe {subscription}            -> remember this phone
// POST /api/subscribe {subscription, test:true} -> also send a test notification right now
// DELETE /api/subscribe {endpoint}              -> forget this phone
import { vapidReady, isValidSubscription, saveSubscription, removeSubscription, sendPush, readJson } from "../lib/push.js";

export default async function handler(req, res) {
  if (!vapidReady()) return res.status(503).json({ error: "Notifications are not configured yet." });
  const body = await readJson(req);

  if (req.method === "DELETE") {
    if (typeof body.endpoint !== "string") return res.status(400).json({ error: "endpoint required" });
    await removeSubscription(body.endpoint);
    return res.status(200).json({ ok: true });
  }
  if (req.method !== "POST") return res.status(405).json({ error: "method not allowed" });

  const sub = body.subscription;
  if (!isValidSubscription(sub)) return res.status(400).json({ error: "invalid subscription" });
  if (body.test) {
    await saveSubscription(sub);
    return res.status(200).json({ ok: true, result: await sendPush(sub, { kind: "test" }) });
  }
  await saveSubscription(sub);
  res.status(200).json({ ok: true });
}
