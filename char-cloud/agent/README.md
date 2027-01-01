# Char browser agent

This is the Sieve-style reader/forwarder for Uouo. It uses a persistent, normal Chromium profile: you sign in to X and Reddit yourself in the opened browser, and the agent reads visible feed posts and forwards them to the existing Uouo Cloud inbox.

## Run

1. Install Node.js 20 or newer.
2. In this folder run `npm install` and `npx playwright install chromium`.
3. Copy `.env.example` to `.env`, then set `UOUO_QQ`, `CHAR_INGEST_SECRET` and `CHAR_CLOUD_URL`. Keep `.env` and `browser-profile/` private; never commit either.
4. Run `npm start`. A Chromium window opens. Sign in to X and Reddit normally, by hand. The agent never asks for or stores your passwords.
5. Leave the process running on an always-on computer or a private VM to keep collecting.

The browser profile preserves the site's normal login state locally. Do not copy browser cookies into chat or GitHub. To stop, press Ctrl+C.

## Behaviour and limits

- Read-only: no likes, follows, comments, reposts, posts, DMs, or other account actions.
- Reads visible feed cards from X home and Reddit home, up to 40 per round.
- Stops when it encounters a login wall, CAPTCHA, or human-verification page. It does not evade rate limits or access controls.
- Polling defaults to every 30 minutes. Keep the interval conservative and comply with each platform's current terms and account restrictions.
- Duplicate posts are skipped during one process lifetime; the Cloudflare D1 unique key also upserts repeated posts.
- Char's one-line comment is optional. To enable it, configure an OpenAI-compatible chat-completions endpoint, key and model. Without these, posts still arrive with no generated comment.
- This process must run somewhere with a persistent browser profile. A Cloudflare Worker alone cannot run this Playwright browser or retain its interactive login. For a cloud-only always-on setup, deploy this agent to a private VM/container with persistent disk; do not put the browser profile in the Git repository.

This is inspired by Sieve's per-source reader architecture, not a copy of its source code. See https://github.com/VedSoni-dev/sieve.
