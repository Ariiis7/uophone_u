# Char browser agent

This is the cloud reader/forwarder for Uouo. It runs Chromium in a private Railway container and keeps its browser profile on the attached persistent volume. You open the protected noVNC page to sign in to X and Reddit yourself; the agent then reads visible feed posts and forwards them to the existing Uouo Cloud inbox.

## Cloud deployment

The Railway service uses this folder as its root directory and its Dockerfile as the runtime. It needs a persistent volume mounted at `/data`.

Set these variables in Railway service Variables (never commit them):

- `UOUO_QQ`: the QQ number attached to your Uouo account.
- `CHAR_INGEST_SECRET`: the exact same ingest secret configured on the Cloudflare Worker.
- `CHAR_CLOUD_URL`: `https://uouo-cloud.nyaniii7.workers.dev`.
- `VNC_WEB_USER`: a new username used only for the private browser page.
- `VNC_WEB_PASSWORD`: a new random password of at least 20 characters. Do not reuse a social, email, or Uouo password.
- `BROWSER_PROFILE`: `/data/browser-profile`.
- `HEADLESS`: `false`.

After the service deploys and its Railway domain is enabled, open `https://YOUR-RAILWAY-DOMAIN/vnc.html?autoconnect=true&resize=remote&path=websockify`. The browser page is protected by HTTP Basic Authentication. Sign in with `VNC_WEB_USER` and `VNC_WEB_PASSWORD`, then use the noVNC connection to access Chromium. Log in to X and Reddit manually inside that Chromium window. The site login cookies remain in the private `/data/browser-profile` volume; they are not sent to Uouo or committed to GitHub.

## Local development

1. Install Node.js 20 or newer.
2. In this folder run `npm install` and `npx playwright install chromium`.
3. Copy `.env.example` to `.env`, fill in the required settings, then run `npm start`.
4. Sign in to X and Reddit normally in the opened Chromium window.

## Behaviour and limits

- Read-only: no likes, follows, comments, reposts, posts, DMs, or other account actions.
- Reads visible feed cards from X home and Reddit home, up to 40 per round.
- Stops on login walls, CAPTCHA, or human-verification pages. It does not evade rate limits or access controls.
- Polling defaults to every 30 minutes. Keep the interval conservative and comply with each platform's current terms and account restrictions.
- Duplicate posts are skipped during one process lifetime; the Cloudflare D1 unique key also upserts repeated posts.
- Char's one-line comment is optional. To enable it, configure an OpenAI-compatible chat-completions endpoint, key and model. Without these, posts still arrive with no generated comment.
- The cloud browser endpoint is protected by HTTP Basic Authentication. Keep its credentials private and use a unique long password.
- Site markup and platform rules can change; browser automation may stop working without notice.

This follows a per-source reader pattern inspired by the MIT-licensed [Sieve project](https://github.com/VedSoni-dev/sieve), but is a small Uouo-specific implementation rather than a copy of its code.
