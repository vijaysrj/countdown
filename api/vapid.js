// GET /api/vapid -> the public key the phone needs to subscribe.
export default function handler(req, res) {
  const key = process.env.VAPID_PUBLIC_KEY;
  if (!key) return res.status(503).json({ error: "Notifications are not configured yet." });
  res.setHeader("Cache-Control", "public, max-age=3600");
  res.status(200).json({ publicKey: key });
}
