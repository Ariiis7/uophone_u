import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

const env = {
  ALLOWED_ORIGIN: "https://ariiis7.github.io",
  SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_ANON_KEY: "test-publishable-key",
  DB: { prepare() { throw new Error("unexpected D1 access"); } },
};
const authHeaders = { Authorization: "Bearer account-token", "X-Uouo-QQ": "123456", "X-Uouo-Device": "device-1" };
async function withSupabase(result, fn) {
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify(result), { status: 200 });
  try { return await fn(); } finally { globalThis.fetch = original; }
}

test("health endpoint and configured CORS", async () => {
  const res = await worker.fetch(new Request("https://worker.example/health", { headers: { Origin: "https://ariiis7.github.io" } }), env);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("access-control-allow-origin"), "https://ariiis7.github.io");
  assert.deepEqual(await res.json(), { ok: true, service: "uouo-char-cloud" });
});
test("unlisted origins are not granted CORS", async () => {
  const res = await worker.fetch(new Request("https://worker.example/health", { headers: { Origin: "https://evil.example" } }), env);
  assert.equal(res.headers.get("access-control-allow-origin"), "null");
});
test("preflight is answered", async () => {
  const res = await worker.fetch(new Request("https://worker.example/api/inbox", { method: "OPTIONS" }), env);
  assert.equal(res.status, 204);
});
test("inbox rejects missing Uouo credentials", async () => {
  const res = await worker.fetch(new Request("https://worker.example/api/inbox"), env);
  assert.equal(res.status, 401);
});
test("credential issuance verifies Uouo and stores only a hash", async () => {
  let values;
  const db = { prepare(sql) {
    assert.match(sql, /INSERT INTO collector_credentials/);
    return { bind(...args) { values = args; return { run: async () => ({ success: true }) }; } };
  } };
  await withSupabase({ ok: true }, async () => {
    const res = await worker.fetch(new Request("https://worker.example/api/collector/credential", { method: "POST", headers: authHeaders }), { ...env, DB: db });
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.match(body.collector_token, /^uuc_[a-f0-9]{64}$/);
    assert.notEqual(values[0], body.collector_token);
    assert.equal(values[1], "123456");
  });
});
test("credential issuance fails closed on invalid Uouo session", async () => {
  await withSupabase({ ok: false }, async () => {
    const res = await worker.fetch(new Request("https://worker.example/api/collector/credential", { method: "POST", headers: authHeaders }), env);
    assert.equal(res.status, 401);
  });
});
test("old shared ingest secret is rejected", async () => {
  const res = await worker.fetch(new Request("https://worker.example/api/items", {
    method: "POST", headers: { Authorization: "Bearer old-secret" }, body: JSON.stringify({ qq: "123456" }),
  }), env);
  assert.equal(res.status, 401);
});
test("ingest derives account from token and ignores spoofed body QQ", async () => {
  const token = "uuc_" + "a".repeat(64);
  let inserted;
  const db = { prepare(sql) {
    if (sql.startsWith("SELECT qq FROM collector_credentials")) {
      return { bind(hash) { assert.match(hash, /^[a-f0-9]{64}$/); return { first: async () => ({ qq: "123456" }) }; } };
    }
    assert.match(sql, /^INSERT INTO char_items/);
    return { bind(...args) { inserted = args; return { run: async () => ({ success: true }) }; } };
  } };
  const res = await worker.fetch(new Request("https://worker.example/api/items", {
    method: "POST", headers: { Authorization: "Bearer " + token },
    body: JSON.stringify({ qq: "999999", platform: "reddit", external_id: "t3_post", author: "tester", content: " hello ",
      url: "https://www.reddit.com/r/test/comments/post/", char_comment: "Worth a look" }),
  }), { ...env, DB: db });
  assert.equal(res.status, 200);
  assert.equal(inserted[0], "123456");
  assert.equal(inserted[4], "hello");
});
test("ingest rejects a URL from the wrong platform", async () => {
  const token = "uuc_" + "b".repeat(64);
  const db = { prepare() { return { bind() { return { first: async () => ({ qq: "123456" }) }; } }; } };
  const res = await worker.fetch(new Request("https://worker.example/api/items", {
    method: "POST", headers: { Authorization: "Bearer " + token },
    body: JSON.stringify({ platform: "x", external_id: "p1", content: "hello", url: "https://example.com/p1" }),
  }), { ...env, DB: db });
  assert.equal(res.status, 400);
});
test("inbox filters by the authenticated Uouo account", async () => {
  let values;
  const db = { prepare(sql) {
    assert.match(sql, /WHERE qq = \? ORDER BY created_at DESC LIMIT \?/);
    return { bind(...args) { values = args; return { all: async () => ({ results: [{ id: 1, content: "hello" }] }) }; } };
  } };
  await withSupabase({ ok: true }, async () => {
    const res = await worker.fetch(new Request("https://worker.example/api/inbox?limit=999", { headers: authHeaders }), { ...env, DB: db });
    assert.equal(res.status, 200);
    assert.deepEqual(values, ["123456", 50]);
  });
});
test("inbox fails closed when Supabase is unreachable", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("offline"); };
  try {
    const res = await worker.fetch(new Request("https://worker.example/api/inbox", { headers: authHeaders }), env);
    assert.equal(res.status, 401);
  } finally { globalThis.fetch = original; }
});
