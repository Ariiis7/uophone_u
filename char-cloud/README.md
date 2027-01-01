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

- **X:** The official Recent Search API can read Posts from the last 7 days. It requires an approved developer app and Bearer Token. X currently charges USD $0.005 per Post read, so configure a strict spending limit before enabling collection. See the [Recent Search docs](https://docs.x.com/x-api/posts/search/introduction) and [pricing](https://docs.x.com/x-api/getting-started/pricing).
- **Reddit:** Do not assume a new external Data API app can be created. Reddit closed new public Data API access requests on October 31, 2026; it begins removing access for unregistered apps on January 12, 2027, and says remaining public API access ends in March 2027. Existing apps need to be registered and follow Reddit's migration instructions. New external Data API access requires explicit approval; Devvit is primarily for apps hosted inside Reddit and is not a drop-in API credential for an external Cloudflare service. See [Reddit's app registration notice](https://developers.reddit.com/app-registration), [migration FAQ](https://developers.reddit.com/docs/guides/faq), and [access policy](https://support.reddithelp.com/hc/en-us/articles/14945211791892-Developer-Platform-Accessing-Reddit-Data).
- **AI commentary:** No post content is sent to an AI provider until an approved provider and its credentials are explicitly configured. Do not use platform content for model training or any other use prohibited by the source platform's terms.

The scheduled collector remains off until permitted platform access, the user's source/query choices, and an AI summarization provider are configured. Never scrape pages, bypass access controls, or work around platform restrictions.

## Secret hygiene

The collector secret must be a unique, randomly generated value of at least 32 bytes, stored only as a Cloudflare Worker secret. If a secret has ever been pasted into chat, committed, or reused elsewhere, rotate it in Cloudflare before production use. Never copy it into the PWA or repository.
