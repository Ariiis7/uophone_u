# Uouo · Char Cloud

Cloud inbox and browser reader for Uouo. The intended system is multi-tenant: every Uouo account has a distinct collector credential, browser deployment/profile, social login session, inbox partition, and AI configuration.

## Components

- **Cloudflare Worker + D1**: verifies Uouo sessions, issues per-account collector credentials, and stores inbox items under the account bound to each credential.
- **Char browser agent**: currently packaged as a one-tenant Railway service/container with its own persistent volume. It reads visible X and Reddit feeds after that account owner signs in normally.
- **PWA client**: reads only the authenticated Uouo account's inbox.

## Worker setup and migration

1. Create the D1 database and apply the original `schema.sql` when setting up a new database.
2. For an existing deployment, apply `migrations/0002_collector_credentials.sql` before deploying the updated Worker:
   `npx wrangler d1 execute uouo-char --remote --file=./migrations/0002_collector_credentials.sql`.
3. Set `SUPABASE_URL`, `SUPABASE_ANON_KEY` (the same publishable key used by the PWA, never a service-role key), and exact `ALLOWED_ORIGIN`.
4. Deploy the Worker.
5. Do not configure or use a shared `CHAR_INGEST_SECRET`. Collector ingestion uses per-account credentials.

## Per-account onboarding flow

1. The signed-in Uouo client calls `POST /api/collector/credential` with its normal Uouo bearer token, QQ header, and device header.
2. The Worker verifies that session using the existing `uu_check` RPC, generates a random 256-bit credential, and stores only its SHA-256 hash bound to that QQ. The plaintext token is returned once.
3. Provision one dedicated Railway service/container and volume for that account. Store the token only in that service's `CHAR_COLLECTOR_TOKEN` variable.
4. The account owner signs into X/Reddit through that service's protected noVNC browser.
5. The agent sends content without a QQ field. The Worker derives the tenant identity from the credential mapping and writes to that tenant's inbox.

A credential rotation replaces the active token for that Uouo account. Never share tokens, browser profiles, cookies, or AI context. The existing shared Railway browser is not a multi-user deployment and must remain paused until the per-account isolation path is provisioned. The current repository changes establish tenant-bound ingestion; automatic per-user browser provisioning and in-app onboarding remain to be implemented before this is a turnkey public multi-user service.

## API

- `GET /api/inbox`: requires the existing Uouo session headers and returns only that account's items.
- `POST /api/collector/credential`: requires the existing Uouo session headers and issues/rotates that account's collector token.
- `POST /api/items`: requires the per-account collector token; destination QQ is derived server-side and any body QQ is ignored.

## Platform boundaries

Read-only visible-feed collection. No likes, follows, comments, reposts, posts, DMs, CAPTCHA bypass, login-wall bypass, or rate-limit evasion. Automation may be restricted by platform terms and can stop working without notice. Use conservative polling and comply with current rules.

## Secret hygiene

If any secret was exposed in chat, committed, or reused, rotate it. Never commit `.env`, tokens, cookies, or browser profiles.
