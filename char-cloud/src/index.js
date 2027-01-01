const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", ...headers },
  });

function cors(request, env) {
  const origin = request.headers.get("Origin") || "";
  // Use an explicit origin allowlist. Never fall back to "*" in production.
  const allowedOrigins = (env.ALLOWED_ORIGIN || "https://ariiis7.github.io")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  const allowOrigin = allowedOrigins.includes(origin) ? origin : "null";
  return {
    "access-control-allow-origin": allowOrigin,
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "authorization, content-type, x-uouo-qq, x-uouo-device",
    "access-control-max-age": "86400",
    "vary": "Origin",
  };
}

async function verifyUouo(request, env) {
  const auth = request.headers.get("Authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  const qq = request.headers.get("X-Uouo-QQ") || "";
  const device = request.headers.get("X-Uouo-Device") || "";

  if (!token || !/^[1-9]\d{4,11}$/.test(qq) || !device) return null;
  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) return null;

  try {
    const response = await fetch(env.SUPABASE_URL.replace(/\/$/, "") + "/rest/v1/rpc/uu_check", {
      method: "POST",
      headers: {
        // Match the existing Uouo client: send the publishable key as apikey.
        // Do not treat a publishable key as a user access token.
        "apikey": env.SUPABASE_ANON_KEY,
        "content-type": "application/json",
      },
      body: JSON.stringify({ p_qq: qq, p_token: token, p_device: device }),
      // Do not let a slow identity provider hold a Worker request indefinitely.
      signal: AbortSignal.timeout(8000),
    });

    if (!response.ok) return null;
    const result = await response.json();
    return result && result.ok === true ? qq : null;
  } catch {
    // Network failures, timeouts, and invalid JSON must fail closed.
    return null;
  }
}

async function getInbox(request, env) {
  const qq = await verifyUouo(request, env);
  if (!qq) return json({ ok: false, error: "unauthorized" }, 401);

  const url = new URL(request.url);
  const limit = Math.max(1, Math.min(50, Number(url.searchParams.get("limit")) || 20));
  const rows = await env.DB.prepare(
    "SELECT id, platform, external_id, author, content, url, published_at, char_comment, created_at FROM char_items WHERE qq = ? ORDER BY created_at DESC LIMIT ?"
  ).bind(qq, limit).all();

  return json({ ok: true, items: rows.results || [] });
}

async function ingest(request, env) {
  const secret = env.CHAR_INGEST_SECRET;
  const auth = request.headers.get("Authorization") || "";
  if (!secret || auth !== "Bearer " + secret) return json({ ok: false, error: "unauthorized" }, 401);

  const declaredLength = Number(request.headers.get("Content-Length") || 0);
  if (declaredLength > 65536) return json({ ok: false, error: "payload_too_large" }, 413);

  let raw;
  try { raw = await request.text(); } catch { return json({ ok: false, error: "invalid_json" }, 400); }
  if (new TextEncoder().encode(raw).byteLength > 65536) {
    return json({ ok: false, error: "payload_too_large" }, 413);
  }

  let body;
  try { body = JSON.parse(raw); } catch { return json({ ok: false, error: "invalid_json" }, 400); }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ ok: false, error: "invalid_item" }, 400);
  }

  const qq = String(body.qq || "");
  const platform = String(body.platform || "");
  const externalId = String(body.external_id || "").slice(0, 256);
  const content = String(body.content || "").trim().slice(0, 12000);
  const url = String(body.url || "").slice(0, 2048);
  const author = String(body.author || "").slice(0, 200);
  const comment = String(body.char_comment || "").slice(0, 4000);
  const publishedAt = body.published_at ? String(body.published_at).slice(0, 64) : null;

  let parsedUrl;
  try { parsedUrl = new URL(url); } catch { return json({ ok: false, error: "invalid_item" }, 400); }
  const allowedHosts = platform === "x"
    ? ["x.com", "www.x.com", "twitter.com", "www.twitter.com"]
    : platform === "reddit"
      ? ["reddit.com", "www.reddit.com", "old.reddit.com"]
      : [];
  if (!/^[1-9]\d{4,11}$/.test(qq) || !["x", "reddit"].includes(platform) ||
      !externalId || !content || parsedUrl.protocol !== "https:" ||
      !allowedHosts.includes(parsedUrl.hostname.toLowerCase()) || parsedUrl.username || parsedUrl.password) {
    return json({ ok: false, error: "invalid_item" }, 400);
  }

  await env.DB.prepare(
    "INSERT INTO char_items (qq, platform, external_id, author, content, url, published_at, char_comment) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(qq, platform, external_id) DO UPDATE SET author=excluded.author, content=excluded.content, url=excluded.url, published_at=excluded.published_at, char_comment=excluded.char_comment"
  ).bind(qq, platform, externalId, author, content, url, publishedAt, comment).run();

  return json({ ok: true });
}

async function route(request, env) {
  const headers = cors(request, env);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });

  const url = new URL(request.url);
  try {
    if (request.method === "GET" && url.pathname === "/health") {
      return json({ ok: true, service: "uouo-char-cloud" }, 200, headers);
    }
    if (request.method === "GET" && url.pathname === "/api/inbox") {
      const response = await getInbox(request, env);
      const payload = await response.json();
      return json(payload, response.status, headers);
    }
    if (request.method === "POST" && url.pathname === "/api/items") {
      const response = await ingest(request, env);
      const payload = await response.json();
      return json(payload, response.status, headers);
    }
    return json({ ok: false, error: "not_found" }, 404, headers);
  } catch (error) {
    console.error("Char API error:", error);
    return json({ ok: false, error: "server_error" }, 500, headers);
  }
}

export default {
  fetch(request, env) {
    return route(request, env);
  },

  async scheduled(controller, env, ctx) {
    // Collection is intentionally disabled until official platform access
    // and the user's source preferences are configured.
    console.log("Char scheduled check:", controller.cron, "collector not configured yet");
  },
};
