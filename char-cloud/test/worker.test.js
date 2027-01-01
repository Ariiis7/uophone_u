import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

const env = {
  ALLOWED_ORIGIN: "https://ariiis7.github.io",
  SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_ANON_KEY: "test-publishable-key",
  DB: { prepare() { throw new Error("unexpected D1 access"); } },
};
const validUouoHeaders = {
  Authorization: "Bearer account-token",
  "X-Uouo-QQ": "123456",
  "X-Uouo-Device": "device-1",
};
async function withSupabase(result, run) {
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify(result), { status: 200 });
  try { return await run(); } finally { globalThis.fetch = original; }
}

test("health endpoint responds with the configured PWA CORS origin", async () => {
  const response = await worker.fetch(new Request("https://worker.example/health", {
    headers: { Origin: "https://ariiis7.github.io" },
  }), env);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), "https://ariiis7.github.io");
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { ok: true, service: "uouo-char-cloud" });
});

test("unlisted origins are not granted CORS access", async () => {
  const response = await worker.fetch(new Request("https://worker.example/health", {
    headers: { Origin: "https://not-uouo.example" },
  }), env);
  assert.equal(response.headers.get("access-control-allow-origin"), "null");
});

test("preflight is answered without touching D1", async () => {
  const response = await worker.fetch(new Request("https://worker.example/api/inbox", { method: "OPTIONS" }), env);
  assert.equal(response.status, 204);
});

test("inbox rejects requests without Uouo credentials", async () => {
  const response = await worker.fetch(new Request("https://worker.example/api/inbox"), env);
  assert.equal(response.status, 401);
});

test("collector credential issuance verifies Uouo session and stores only a hash bound to that account", async () => {
  let inserted;
  const testEnv = { ...env, DB: { prepare(sql) {
    assert.match(sql, /INSERT INTO collector_credentials/);
    return { bind(...values) { inserted = values; return { run: async () => ({ success: true }) }; } };
  } } };
  await withSupabase({ ok: true }, async () => {
    const response = await worker.fetch(new Request("https://worker.example/api/collector/credential", {
      method: "POST", headers: validUouoHeaders,
    }), testEnv);
    const data = await response.json();
    assert.equal(response.status, 200);
    assert.equal(data.ok, true);
    assert.match(data.collector_token, /^uuc_[a-f0-9]{64}$/);
    assert.notEqual(inserted[0], data.collector_token);
    assert.equal(inserted[1], "123456");
  });
});

test("collector credential issuance fails closed for invalid Uouo sessions", async () => {
  await withSupabase({ ok: false }, async () => {
    const response = await worker.fetch(new Request("https://worker.example/api/collector/credential", {
      method: "POST", headers: validUouoHeaders,
    }), env);
    assert.equal(response.status, 401);
  });
});

test("ingest rejects the old shared secret and arbitrary body QQ", async () => {
  const response = await worker.fetch(new Request("https://worker.example/api/items", {
    method: "POST",
    headers: { Authorization: "Bearer old-shared-secret", "Content-Type": "application/json" },
    body: JSON.stringify({ qq: "123456", platform: "x", external_id: "p1", content: "hi", url: "https://x.com/a/status/1" }),
  }), env);
  assert.equal(response.status, 401);
});

test("ingest derives tenant from collector token and ignores a spoofed body QQ", async () => {
  const token = "uuc_" + "a".repeat(64);
  let stored;
  const testEnv = { ...env, DB: { prepare(sql) {
    if (sql.startsWith("SELECT qq FROM collector_credentials")) {
      return { bind(hash) {
        assert.match(hash, /^[a-f0-9]{64}$/);
        return { first: async () => ({ qq: "123456" }) };
      } };
    }
    assert.match(sql, /^INSERT INTO char_items/);
    return { bind(...values) { stored = values; return { run: async () => ({ success: true }) }; };
  } } };
  const response = await worker.fetch(new Request("https://worker.example/api/items", {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({
      qq: "999999", platform: "reddit", external_id: "t3_post",
      author: "tester", content: "  useful post  ", url: "https://www.reddit.com/r/test/comments/post/",
      char_comment: "Worth a look",
    }),
  }), testEnv);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
  assert.equal(stored[0], "123456");
  assert.equal(stored[4], "useful post");
});

test("ingest rejects platform URL mismatch", async () => {
  const token = "uuc_" + "b".repeat(64);
  const testEnv = { ...env, DB: { prepare(sql) {
    assert.match(sql, /SELECT qq FROM collector_credentials/);
    return { bind() { return { first: async () => ({ qq: "123456" }) }; } };
  } } };
  const response = await worker.fetch(new Request("https://worker.example/api/items", {
    method: "POST",
    headers: { Authorization: "Bearer " + token },
    body: JSON.stringify({ platform: "x", external_id: "p1", content: "hi", url: "https://example.com/p1" }),
  }), testEnv);
  assert.equal(response.status, 400);
});

test("inbox verifies Uouo session and filters rows by the verified account", async () => {
  let queryValues;
  const testEnv = { ...env, DB: { prepare(sql) {
    assert.match(sql, /WHERE qq = \\? ORDER BY created_at DESC LIMIT \\?/);
    return { bind(...values) { queryValues = values; return { all: async () => ({ results: [{ id: 1, content: "hello" }] }) }; };
  } } };
  await withSupabase({ ok: true }, async () => {
    const response = await worker.fetch(new Request("https://worker.example/api/inbox?limit=999", {
      headers: { ...validUouoHeaders, Origin: "https://ariiis7.github.io" },
    }), testEnv);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true, items: [{ id: 1, content: "hello" }] });
    assert.deepEqual(queryValues, ["123456", 50]);
  });
});

test("inbox fails closed when Supabase is unreachable", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("network unavailable"); };
  try {
    const response = await worker.fetch(new Request("https://worker.example/api/inbox", { headers: validUouoHeaders }), env);
    assert.equal(response.status, 401);
  } finally { globalThis.fetch = original; }
});
