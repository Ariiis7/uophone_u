# Uouo · Char Cloud

This folder contains the Uouo Cloud inbox plus a separate, Sieve-style browser reader.

## Architecture

- **Cloudflare Worker + D1**: authenticated Uouo inbox and private item-ingest endpoint.
- **Char browser agent** (`agent/`): a persistent Chromium browser that reads the visible X and Reddit feeds after you sign in normally, then forwards posts to the Worker.
- **PWA client**: reads the inbox after the existing Uouo account session is verified.

The browser agent is deliberately separate from the Cloudflare Worker: a Worker cannot keep an interactive signed-in browser profile. To run continuously in the cloud, the agent needs a private VM/container with persistent disk. The same agent can also run on an always-on computer.

## Worker setup

1. Create a Cloudflare D1 database named `uouo-char`.
2. Set the database ID in `wrangler.jsonc`.
3. Run `npx wrangler d1 execute uouo-char --remote --file=./schema.sql`.
4. Set Worker secrets:
   - `SUPABASE_ANON_KEY`: the existing Uouo Supabase publishable key (same value used by the PWA as its `apikey` header). Never use a service-role key.
   - `CHAR_INGEST_SECRET`: a unique random secret of at least 32 bytes, used only by the browser agent.
5. Keep `ALLOWED_ORIGIN` set to the exact PWA origin and deploy this folder.

## Browser agent setup

See [agent/README.md](agent/README.md). In brief: install Node.js 20+, run `npm install` and `npx playwright install chromium` inside `agent/`, copy `.env.example` to `.env`, fill in the Uouo QQ number, Worker ingest secret and Worker URL, then run `npm start`. Sign in to X and Reddit in the opened Chromium window. The browser profile is stored locally and must not be uploaded to GitHub or shared.

Optional AI commentary can be enabled with an OpenAI-compatible chat-completions endpoint, API key and model. Without those settings, Char forwards posts without adding a generated comment.

## API authentication

The inbox endpoint expects:
- `Authorization: Bearer <Uouo account token>`
- `X-Uouo-QQ: <account QQ number>`
- `X-Uouo-Device: <device ID>`

The Worker verifies the existing Uouo session through the `uu_check` Supabase RPC. The collector endpoint accepts only the separate `CHAR_INGEST_SECRET`; never put this secret in the PWA or commit it to Git.

## Safety and platform limits

The agent is read-only. It does not like, follow, repost, comment, post, or send messages. It reads visible feed cards only, stops at login walls/CAPTCHAs/human-verification pages, and does not bypass access controls or rate limits. Site markup and platform rules can change; use conservative polling and comply with current platform terms. Browser automation may be restricted by platform terms and can stop working without notice.

This follows the per-source reader pattern documented by the MIT-licensed [Sieve project](https://github.com/VedSoni-dev/sieve), but is a small Uouo-specific implementation rather than a copy of its code.

## Secret hygiene

If a secret has ever been pasted into chat, committed, or reused elsewhere, rotate it before production use. Keep `.env` and `browser-profile/` private.
