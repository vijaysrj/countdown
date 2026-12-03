// Called by Vercel Cron once a day (02:00 UTC, i.e. around 7:30-8:30 AM in India).
import { vapidReady, allSubscriptions, sendPush } from "../lib/push.js";

export default async function handler(req, res) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.authorization !== `Bearer ${secret}`) return res.status(401).json({ error: "unauthorized" });
  if (!vapidReady()) return res.status(503).json({ error: "VAPID keys missing" });
  const subs = await allSubscriptions();
  const results = await Promise.all(subs.map((s) => sendPush(s)));
  const tally = results.reduce((t, r) => ((t[r] = (t[r] || 0) + 1), t), {});
  res.status(200).json({ subscribers: subs.length, ...tally });
}
