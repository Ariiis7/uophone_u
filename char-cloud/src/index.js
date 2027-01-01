import { startTenantProvisioning, getTenantProvisioning } from "../provisioner/controller.js";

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

export async function verifyUouo(request, env) {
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


async function sha256Hex(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function newCredential() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return "uuc_" + Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function issueCollectorCredential(request, env) {
  const qq = await verifyUouo(request, env);
  if (!qq) return json({ ok: false, error: "unauthorized" }, 401);
  if (!env.DB) return json({ ok: false, error: "storage_unavailable" }, 503);

  const token = newCredential();
  const tokenHash = await sha256Hex(token);
  // One active credential per Uouo account. Re-issuing rotates and revokes the old token.
  await env.DB.prepare(
    "INSERT INTO collector_credentials (token_hash, qq, created_at) VALUES (?, ?, datetime('now')) ON CONFLICT(qq) DO UPDATE SET token_hash=excluded.token_hash, created_at=excluded.created_at"
  ).bind(tokenHash, qq).run();

  return json({
    ok: true,
    collector_token: token,
    warning: "请只在该用户自己的云端采集器密钥配置中保存；不要分享或提交到代码仓库。",
  });
}

async function revokeCollectorCredential(request, env) {
  const qq = await verifyUouo(request, env);
  if (!qq) return json({ ok: false, error: "unauthorized" }, 401);
  if (!env.DB) return json({ ok: false, error: "storage_unavailable" }, 503);

  await env.DB.prepare(
    "DELETE FROM collector_credentials WHERE qq = ?"
  ).bind(qq).run();

  return json({ ok: true, revoked: true });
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
  const auth = request.headers.get("Authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!/^uuc_[a-f0-9]{64}$/.test(token) || !env.DB) {
    return json({ ok: false, error: "unauthorized" }, 401);
  }

  const tokenHash = await sha256Hex(token);
  const credential = await env.DB.prepare(
    "SELECT qq FROM collector_credentials WHERE token_hash = ? LIMIT 1"
  ).bind(tokenHash).first();
  if (!credential || !/^[1-9]\d{4,11}$/.test(String(credential.qq || ""))) {
    return json({ ok: false, error: "unauthorized" }, 401);
  }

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

  // Never trust a QQ supplied by the collector; derive it from the server-side credential.
  const qq = String(credential.qq);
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
    if (request.method === "POST" && url.pathname === "/api/provisioning/start") {
      const qq = await verifyUouo(request, env);
      if (!qq) return json({ ok: false, error: "unauthorized" }, 401, headers);
      const response = await startTenantProvisioning(qq, env);
      const payload = await response.json();
      return json(payload, response.status, headers);
    }
    if (request.method === "GET" && url.pathname === "/api/provisioning/status") {
      const qq = await verifyUouo(request, env);
      if (!qq) return json({ ok: false, error: "unauthorized" }, 401, headers);
      const response = await getTenantProvisioning(qq, env);
      const payload = await response.json();
      return json(payload, response.status, headers);
    }
    if (request.method === "GET" && url.pathname === "/api/inbox") {
      const response = await getInbox(request, env);
      const payload = await response.json();
      return json(payload, response.status, headers);
    }
    if (request.method === "POST" && url.pathname === "/api/collector/credential") {
      const response = await issueCollectorCredential(request, env);
      const payload = await response.json();
      return json(payload, response.status, headers);
    }
    if (request.method === "POST" && url.pathname === "/api/collector/revoke") {
      const response = await revokeCollectorCredential(request, env);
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
