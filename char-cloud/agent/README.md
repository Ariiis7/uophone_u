# Char browser agent — one tenant per deployment

Each deployment of this service is for exactly one Uouo account. Give every account its own Railway service/container, persistent volume, noVNC credentials, browser profile, collector token, and optional AI configuration. Never share a browser profile, token, or AI conversation context between accounts. Do not put a global QQ number or shared ingest secret in Railway.

## Required Railway variables

- `CHAR_CLOUD_URL`: `https://uouo-cloud.nyaniii7.workers.dev`
- `CHAR_COLLECTOR_TOKEN`: token issued while signed in to the matching Uouo account via `POST /api/collector/credential`. It is shown once; store it only in that account's dedicated service Variables.
- `VNC_WEB_USER`: unique noVNC username for this tenant.
- `VNC_WEB_PASSWORD`: unique random password, at least 20 characters.
- `BROWSER_PROFILE`: `/data/browser-profile`
- `HEADLESS`: `false`
- `SOURCES`: `x,reddit`
- `POLL_MINUTES`: conservative interval, default 30.

Optional AI commentary uses `CHAR_AI_ENDPOINT`, `CHAR_AI_API_KEY`, and `CHAR_AI_MODEL`. Configure a separate key/context per tenant if enabled.

## Account binding

The Worker authenticates the Uouo session before issuing a random 256-bit collector token. It stores only the token's SHA-256 hash and binds that hash to the authenticated QQ identity server-side. The collector sends no QQ field. The Worker ignores any caller-supplied QQ and derives the destination from the token mapping. Issuing a replacement token rotates and invalidates the previous token for that account.

## Browser setup

Open the Railway noVNC page with the tenant's own Basic Auth credentials and log into X/Reddit normally. The persistent profile is stored on that service's private volume. Never copy the profile between tenants. Do not paste social passwords or cookies into chat, GitHub, or service logs.

## Behaviour and limits

Read-only visible-feed collection only. No likes, follows, comments, reposts, posts, DMs, CAPTCHA bypass, login-wall bypass, or rate-limit evasion. Collection stops when the platform requires verification. Site markup and platform rules can change; comply with current platform terms and restrictions.

## Local development

Node.js 20+, `npm install`, `npx playwright install chromium`; set the same per-tenant environment variables and run `npm start`.
