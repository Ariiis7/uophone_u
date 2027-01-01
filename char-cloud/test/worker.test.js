import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

const env = {
  ALLOWED_ORIGIN: "https://ariiis7.github.io",
  SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_ANON_KEY: "test-publishable-key",
  CHAR_INGEST_SECRET: "test-ingest-secret",
  DB: { prepare() { throw new Error("D1 should not be reached in this test"); } },
};

test("health endpoint responds and allows the configured PWA origin", async () => {
  const response = await worker.fetch(new Request("https://worker.example/health", {
    headers: { Origin: "https://ariiis7.github.io" },
  }), env);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), "https://ariiis7.github.io");
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.deepEqual(await response.json(), { ok: true, service: "uouo-char-cloud" });
});

test("unlisted origins are not granted CORS access", async () => {
  const response = await worker.fetch(new Request("https://worker.example/health", {
    headers: { Origin: "https://not-uouo.example" },
  }), env);
  assert.equal(response.headers.get("access-control-allow-origin"), "null");
});

test("preflight is answered without touching D1", async () => {
  const response = await worker.fetch(new Request("https://worker.example/api/inbox", {
    method: "OPTIONS",
    headers: { Origin: "https://ariiis7.github.io" },
  }), env);
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("access-control-allow-origin"), "https://ariiis7.github.io");
});

test("inbox rejects requests without Uouo credentials", async () => {
  const response = await worker.fetch(new Request("https://worker.example/api/inbox"), env);
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { ok: false, error: "unauthorized" });
});

test("ingest rejects an incorrect collector secret", async () => {
  const response = await worker.fetch(new Request("https://worker.example/api/items", {
    method: "POST",
    headers: { Authorization: "Bearer wrong-secret", "Content-Type": "application/json" },
    body: JSON.stringify({}),
  }), env);
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { ok: false, error: "unauthorized" });
});


test("ingest rejects links outside the selected platform", async () => {
  const token = "uuc_" + "a".repeat(64);
  const testEnv = {
    ...env,
    DB: { prepare(sql) {
      assert.match(sql, /SELECT qq FROM collector_credentials/);
      return { bind() { return { first: async () => ({ qq: "123456" }) }; } };
    } },
  };
  const response = await worker.fetch(new Request("https://worker.example/api/items", {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({ qq: "999999", platform: "x", external_id: "post-1", content: "hello", url: "https://example.com/not-x" }),
  }), testEnv);
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { ok: false, error: "invalid_item" });
});
test("ingest rejects oversized payloads before parsing", async () => {
  const token = "uuc_" + "b".repeat(64);
  const testEnv = {
    ...env,
    DB: { prepare() {
      return { bind() { return { first: async () => ({ qq: "123456" }) }; } };
    } },
  };
  const response = await worker.fetch(new Request("https://worker.example/api/items", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
      "Content-Length": "70000",
    },
    body: "{}",
  }), testEnv);
  assert.equal(response.status, 413);
  assert.deepEqual(await response.json(), { ok: false, error: "payload_too_large" });
});
test("ingest accepts a valid platform URL and stores a bounded item under the credential account", async () => {
  const token = "uuc_" + "c".repeat(64);
  let stored;
  const testEnv = {
    ...env,
    DB: {
      prepare(sql) {
        if (sql.startsWith("SELECT qq FROM collector_credentials")) {
          return { bind(hash) {
            assert.match(hash, /^[a-f0-9]{64}$/);
            return { first: async () => ({ qq: "123456" }) };
          } };
        }
        assert.match(sql, /^INSERT INTO char_items/);
        return {
          bind(...values) {
            stored = values;
            return { run: async () => ({ success: true }) };
          },
        };
      },
    },
  };
  const response = await worker.fetch(new Request("https://worker.example/api/items", {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({
      qq: "999999", platform: "reddit", external_id: "t3_example",
      author: "tester", content: "  useful post  ",
      url: "https://www.reddit.com/r/test/comments/example/",
      char_comment: "Worth a look",
    }),
  }), testEnv);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
  assert.equal(stored[0], "123456");
  assert.equal(stored[4], "useful post");
});

test("collector credential issuance verifies the Uouo session and stores only a hash", async () => {
  const originalFetch = globalThis.fetch;
  let stored;
  globalThis.fetch = async () => new Response(JSON.stringify({ ok: true }), { status: 200 });
  const testEnv = {
    ...env,
    DB: { prepare(sql) {
      assert.match(sql, /INSERT INTO collector_credentials/);
      return { bind(...values) { stored = values; return { run: async () => ({ success: true }) }; } };
    } },
  };
  try {
    const response = await worker.fetch(new Request("https://worker.example/api/collector/credential", {
      method: "POST",
      headers: {
        Authorization: "Bearer account-token",
        "X-Uouo-QQ": "123456",
        "X-Uouo-Device": "device-1",
      },
    }), testEnv);
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.match(body.collector_token, /^uuc_[a-f0-9]{64}$/);
    assert.notEqual(stored[0], body.collector_token);
    assert.equal(stored[1], "123456");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("collector credential issuance rejects an invalid Uouo session", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("{}", { status: 401 });
  try {
    const response = await worker.fetch(new Request("https://worker.example/api/collector/credential", {
      method: "POST",
      headers: {
        Authorization: "Bearer invalid-token",
        "X-Uouo-QQ": "123456",
        "X-Uouo-Device": "device-1",
      },
    }), env);
    assert.equal(response.status, 401);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("old shared ingest secret cannot write items or choose a QQ", async () => {
  const response = await worker.fetch(new Request("https://worker.example/api/items", {
    method: "POST",
    headers: { Authorization: "Bearer test-ingest-secret", "Content-Type": "application/json" },
    body: JSON.stringify({ qq: "123456", platform: "x", external_id: "post-1", content: "hello", url: "https://x.com/a/status/1" }),
  }), env);
  assert.equal(response.status, 401);
});


test("reissuing a collector credential invalidates the previous token", async () => {
  const originalFetch = globalThis.fetch;
  let currentHash = null;
  globalThis.fetch = async () => new Response(JSON.stringify({ ok: true }), { status: 200 });
  const testEnv = {
    ...env,
    DB: { prepare(sql) {
      if (sql.startsWith("INSERT INTO collector_credentials")) {
        return { bind(hash) {
          currentHash = hash;
          return { run: async () => ({ success: true }) };
        } };
      }
      if (sql.startsWith("SELECT qq FROM collector_credentials")) {
        return { bind(hash) {
          return { first: async () => hash === currentHash ? ({ qq: "123456" }) : null };
        } };
      }
      throw new Error("Unexpected D1 query: " + sql);
    } },
  };
  async function issue() {
    const response = await worker.fetch(new Request("https://worker.example/api/collector/credential", {
      method: "POST",
      headers: {
        Authorization: "Bearer account-token",
        "X-Uouo-QQ": "123456",
        "X-Uouo-Device": "device-1",
      },
    }), testEnv);
    assert.equal(response.status, 200);
    return (await response.json()).collector_token;
  }
  try {
    const firstToken = await issue();
    const secondToken = await issue();
    assert.notEqual(firstToken, secondToken);
    const response = await worker.fetch(new Request("https://worker.example/api/items", {
      method: "POST",
      headers: { Authorization: "Bearer " + firstToken, "Content-Type": "application/json" },
      body: JSON.stringify({ platform: "x", external_id: "old", content: "old token", url: "https://x.com/a/status/1" }),
    }), testEnv);
    assert.equal(response.status, 401);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("collector credential revocation only deletes the verified account mapping", async () => {
  const originalFetch = globalThis.fetch;
  let deletedFor = null;
  globalThis.fetch = async () => new Response(JSON.stringify({ ok: true }), { status: 200 });
  const testEnv = {
    ...env,
    DB: { prepare(sql) {
      assert.match(sql, /DELETE FROM collector_credentials WHERE qq = \?/);
      return { bind(qq) {
        deletedFor = qq;
        return { run: async () => ({ success: true }) };
      } };
    } },
  };
  try {
    const response = await worker.fetch(new Request("https://worker.example/api/collector/revoke", {
      method: "POST",
      headers: {
        Authorization: "Bearer account-token",
        "X-Uouo-QQ": "123456",
        "X-Uouo-Device": "device-1",
      },
    }), testEnv);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true, revoked: true });
    assert.equal(deletedFor, "123456");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("collector credential revocation rejects an invalid Uouo session", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("{}", { status: 401 });
  try {
    const response = await worker.fetch(new Request("https://worker.example/api/collector/revoke", {
      method: "POST",
      headers: {
        Authorization: "Bearer invalid-token",
        "X-Uouo-QQ": "123456",
        "X-Uouo-Device": "device-1",
      },
    }), env);
    assert.equal(response.status, 401);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("inbox verifies the Uouo session before returning that account's items", async () => {
  const originalFetch = globalThis.fetch;
  let rpcRequest;
  let queryValues;
  globalThis.fetch = async (url, init) => {
    rpcRequest = { url: String(url), init };
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };
  const testEnv = {
    ...env,
    DB: {
      prepare(sql) {
        assert.match(sql, /WHERE qq = \? ORDER BY created_at DESC LIMIT \?/);
        return {
          bind(...values) {
            queryValues = values;
            return { all: async () => ({ results: [{ id: 1, content: "hello" }] }) };
          },
        };
      },
    },
  };
  try {
    const response = await worker.fetch(new Request("https://worker.example/api/inbox?limit=999", {
      headers: {
        Authorization: "Bearer account-token",
        "X-Uouo-QQ": "123456",
        "X-Uouo-Device": "device-1",
        Origin: "https://ariiis7.github.io",
      },
    }), testEnv);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true, items: [{ id: 1, content: "hello" }] });
    assert.equal(rpcRequest.url, "https://example.supabase.co/rest/v1/rpc/uu_check");
    assert.equal(rpcRequest.init.headers.apikey, "test-publishable-key");
    assert.deepEqual(JSON.parse(rpcRequest.init.body), {
      p_qq: "123456", p_token: "account-token", p_device: "device-1",
    });
    assert.deepEqual(queryValues, ["123456", 50]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("inbox fails closed when Supabase rejects the Uouo session", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("{}", { status: 401 });
  try {
    const response = await worker.fetch(new Request("https://worker.example/api/inbox", {
      headers: {
        Authorization: "Bearer invalid-token",
        "X-Uouo-QQ": "123456",
        "X-Uouo-Device": "device-1",
      },
    }), env);
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { ok: false, error: "unauthorized" });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("inbox fails closed when Supabase is unreachable", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("network unavailable"); };
  try {
    const response = await worker.fetch(new Request("https://worker.example/api/inbox", {
      headers: {
        Authorization: "Bearer account-token",
        "X-Uouo-QQ": "123456",
        "X-Uouo-Device": "device-1",
      },
    }), env);
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { ok: false, error: "unauthorized" });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("inbox fails closed when Supabase returns malformed JSON", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("not-json", { status: 200 });
  try {
    const response = await worker.fetch(new Request("https://worker.example/api/inbox", {
      headers: {
        Authorization: "Bearer account-token",
        "X-Uouo-QQ": "123456",
        "X-Uouo-Device": "device-1",
      },
    }), env);
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { ok: false, error: "unauthorized" });
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("provisioning route requires a verified Uouo session", async () => {
  const response = await worker.fetch(new Request("https://worker.example/api/provisioning/start", {
    method: "POST",
  }), env);
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { ok: false, error: "unauthorized" });
});

test("provisioning route fails closed until Railway settings are configured", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ ok: true }), { status: 200 });
  try {
    const response = await worker.fetch(new Request("https://worker.example/api/provisioning/start", {
      method: "POST",
      headers: {
        Authorization: "Bearer account-token",
        "X-Uouo-QQ": "123456",
        "X-Uouo-Device": "device-1",
      },
    }), env);
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { ok: false, error: "provisioning_not_configured" });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("provisioning status route requires a verified Uouo session", async () => {
  const response = await worker.fetch(new Request("https://worker.example/api/provisioning/status"), env);
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { ok: false, error: "unauthorized" });
});
