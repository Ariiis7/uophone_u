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
   - `SUPABASE_ANON_KEY`: the existing Uouo Supabase publishable/anon key.
   - `CHAR_INGEST_SECRET`: a new long random secret used only by the collector.
6. Deploy this folder as the Worker project.

## API authentication

The inbox endpoint expects these headers from the logged-in Uouo app:

- `Authorization: Bearer <Uouo account token>`
- `X-Uouo-QQ: <account QQ number>`
- `X-Uouo-Device: <this device ID>`

The Worker verifies these values by calling the existing `uu_check` RPC. It does not accept the QQ number alone as identity.

The collector must send `Authorization: Bearer <CHAR_INGEST_SECRET>` to `POST /api/items`. Never put this collector secret in the PWA or commit it to Git.

## Platform access status (2027-01-01)

- X's official API is pay-per-use. Current published pricing lists Post reads at USD $0.005 per resource. Set a spending limit before enabling it.
- Reddit's current policy requires explicit approval for API access. Reddit says it will begin removing access for apps that have not registered/responded from January 12, 2027, with remaining public API access ending in March 2027. Do not scrape Reddit or work around its access controls; wait for approved access or an explicitly permitted integration.

The scheduled collector remains off until valid platform credentials/approval and an AI summarization provider are configured.
