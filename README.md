# Countdown

Beautiful countdowns for the days that matter: "50 days to go until the blood test".

## How it works
- Static PWA front end (`index.html`, `styles.css`, `app.js`, `sw.js`). No build step.
- Countdowns live only on the device (localStorage, mirrored to IndexedDB so the service worker can read them).
- Daily nudge: a Vercel Cron job (`/api/cron`, 02:00 UTC ≈ 8 AM IST, ±1h on the Hobby plan) sends an empty Web Push to every saved phone. The service worker writes the text from the on-device countdowns, so the server never sees them. It also sets the Home Screen badge to the days left.
- Push subscriptions are stored in Postgres (`DATABASE_URL`, table `countdown_push_subs`, safe to share a DB), else Upstash Redis (hash `countdown:subs`, via `KV_REST_API_URL`/`KV_REST_API_TOKEN`) or, if those are absent, as private blobs in Vercel Blob (`subs/*.json`).

## iPhone
Open the site in Safari, tap Share > Add to Home Screen, open it from the Home Screen, then tap the bell to turn on morning nudges (iOS 16.4+).

## Deploy (Vercel)
Env vars:
- `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` (generate with `npx web-push generate-vapid-keys`), optional `VAPID_SUBJECT` (`mailto:` or `https:` URL)
- `CRON_SECRET` (any long random string; Vercel sends it to the cron route)
- storage: an Upstash Redis database connected to the project (Vercel Storage tab), or a private Vercel Blob store

## Local
`python3 -m http.server` serves the front end; the `/api` routes need `vercel dev`.
