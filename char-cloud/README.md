# Uouo · Char Cloud

This folder contains the Uouo Cloud inbox plus a separate, Sieve-style browser reader. The collector identity is now bound to each Uouo account through a server-issued credential; the browser agent must be deployed with an isolated profile for one tenant.

## Architecture

- **Cloudflare Worker + D1**: authenticated Uouo inbox, per-account collector credentials, and tenant-bound item ingestion.
- **Char browser agent** (`agent/`): a persistent Chromium browser dedicated to one Uouo account. It reads that account's visible X and Reddit feeds after normal sign-in, then forwards posts using that account's collector credential.
- **PWA client**: reads the inbox after the existing Uouo account session is verified.

The browser agent is deliberately separate from the Cloudflare Worker: a Worker cannot keep an interactive signed-in browser profile. To run continuously in the cloud, the agent needs a private VM/container with persistent disk. The same agent can also run on an always-on computer.

## Worker setup

1. Create a Cloudflare D1 database named `uouo-char`.
2. Set the database ID in `wrangler.jsonc`.
3. For a new database, run `npx wrangler d1 execute uouo-char --remote --file=./schema.sql`. For an existing database, apply migrations in order before deploying the updated Worker: `npx wrangler d1 execute uouo-char --remote --file=./migrations/0002_collector_credentials.sql` then `npx wrangler d1 execute uouo-char --remote --file=./migrations/0003_char_provisioning.sql`.
4. Set Worker variables/secrets:
   - `SUPABASE_URL`: the existing Uouo Supabase project URL.
   - `SUPABASE_ANON_KEY`: the existing Uouo Supabase publishable key (same value used by the PWA as its `apikey` header). Never use a service-role key.
   - `RAILWAY_API_TOKEN`: a Railway workspace token stored as a Worker secret (never in the PWA or Git).
   - `RAILWAY_PROJECT_ID`, `RAILWAY_ENVIRONMENT_ID`, `RAILWAY_REPO`, `RAILWAY_BRANCH`: the dedicated production project, environment, repository and reviewed branch.
   - `PROVISIONING_SECRET`: a long random Worker secret used to derive each account's private browser password.
   - `CHAR_CLOUD_URL`: this Worker URL; `DEFAULT_POLL_MINUTES` and `DEFAULT_SOURCES` are optional.
   - Do not configure `CHAR_INGEST_SECRET`; ingestion now uses per-account credentials issued by the Worker.
5. Keep `ALLOWED_ORIGIN` set to the exact PWA origin and deploy this folder.

## Browser agent setup

See [agent/README.md](agent/README.md) for the manual single-tenant setup and [PROVISIONING.md](PROVISIONING.md) for the per-account architecture. The Worker exposes authenticated `POST /api/provisioning/start` and `GET /api/provisioning/status` routes; each verified account receives a separate Railway service, volume, collector token, and protected browser URL. In brief: each Uouo account needs its own Railway service/container, persistent volume, noVNC credentials, browser profile, and `CHAR_COLLECTOR_TOKEN`. The signed-in Uouo client obtains the token from `POST /api/collector/credential`; store it only in that account's dedicated service Variables. Never share browser profiles or tokens between users.

Optional AI commentary can be enabled with an OpenAI-compatible chat-completions endpoint, API key and model. Without those settings, Char forwards posts without adding a generated comment.

## API authentication

The inbox endpoint expects:
- `Authorization: Bearer <Uouo account token>`
- `X-Uouo-QQ: <account QQ number>`
- `X-Uouo-Device: <device ID>`

The Worker verifies the existing Uouo session through the `uu_check` Supabase RPC. `POST /api/collector/credential` verifies the existing Uouo session and issues a random per-account credential. `POST /api/items` derives the destination QQ from the credential's server-side mapping and ignores any QQ in the submitted body.

## Safety and platform limits

The agent is read-only. It does not like, follow, repost, comment, post, or send messages. It reads visible feed cards only, stops at login walls/CAPTCHAs/human-verification pages, and does not bypass access controls or rate limits. Site markup and platform rules can change; use conservative polling and comply with current platform terms. Browser automation may be restricted by platform terms and can stop working without notice.

This follows the per-source reader pattern documented by the MIT-licensed [Sieve project](https://github.com/VedSoni-dev/sieve), but is a small Uouo-specific implementation rather than a copy of its code.

## Secret hygiene

If a secret has ever been pasted into chat, committed, or reused elsewhere, rotate it before production use. Keep `.env`, collector tokens, and browser profiles private. The current shared Railway browser must remain paused; it is not safe to reuse for multiple users. The provisioning controller is implemented but still requires D1 migration 0003, server-side Railway/Worker secrets, a reviewed deployable branch, and live end-to-end validation before public multi-user launch.
