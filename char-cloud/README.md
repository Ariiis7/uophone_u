# Uouo · Char Cloud

This folder is a separate Cloudflare Worker backend. It does not change the existing PWA UI.

## What is included

- `GET /health`: deployment health check.
- `GET /api/inbox`: returns inbox items after validating the existing Uouo account using the same `uu_check` Supabase RPC as the app.
- `POST /api/items`: private ingestion endpoint for the future collector.
- A 30-minute Cron Trigger placeholder. Collection is deliberately disabled until platform access is configured.

## Cloudflare setup

1. Create a Cloudflare account and open Workers & Pages.
2. Create a D1 database named `uouo-char`.
3. Replace `database_id` in `wrangler.jsonc` with the D1 database ID.
4. Run `npx wrangler d1 execute uouo-char --remote --file=./schema.sql`.
5. Set Worker secrets:
   - `SUPABASE_ANON_KEY`: the existing Uouo Supabase publishable key (the same value used by the PWA as its `apikey` header). Do not use a service-role key.
   - `CHAR_INGEST_SECRET`: a new long random secret used only by the collector.
6. Keep `ALLOWED_ORIGIN` set to the exact PWA origin. The default in `wrangler.jsonc` is `https://ariiis7.github.io`; add another comma-separated origin only if the PWA is actually served from it.
7. Deploy this folder as the Worker project.

## API authentication

The inbox endpoint expects these headers from the logged-in Uouo app:

- `Authorization: Bearer <Uouo account token>`
- `X-Uouo-QQ: <account QQ number>`
- `X-Uouo-Device: <this device ID>`

The Worker verifies these values by calling the existing `uu_check` RPC with the same `p_qq`, `p_token`, and `p_device` values used by the PWA. The publishable key is sent only as the Supabase `apikey` header, matching the current PWA client; it is not treated as a user access token. It does not accept the QQ number alone as identity.

The browser client source is in `char-cloud/client.js` and is published as a Worker static asset at `/client.js` from `char-cloud/public/client.js`. It reads the existing `uouo_acc` and `uouo_dev` records from localStorage/IndexedDB, then renders a small Char inbox and calls this Worker. It does not persist the account token separately. Once the Worker has redeployed with static assets, the PWA can load it with `<script src="https://uouo-cloud.nyaniii7.workers.dev/client.js"></script>` immediately before `</body>`. This one-line PWA edit is intentionally left for the owner to make in the encrypted source file.

The collector must send `Authorization: Bearer <CHAR_INGEST_SECRET>` to `POST /api/items`. Never put this collector secret in the PWA or commit it to Git. The endpoint accepts HTTPS links only from `x.com`/`twitter.com` for X items and `reddit.com` for Reddit items, and limits each JSON request to 64 KiB. Content and comment fields are truncated to safe display lengths.

## Platform access status (2027-01-01)

- X's official API is pay-per-use. Current published pricing lists Post reads at USD $0.005 per resource. Set a spending limit before enabling it.
- Reddit's Data API terms require use of approved access information (such as OAuth tokens), prohibit bypassing access controls, and restrict using Reddit content for AI training without rightsholder permission. Use only an access method and use case Reddit permits; do not scrape pages or evade controls.

The scheduled collector remains off until valid platform credentials/approval and an AI summarization provider are configured.
