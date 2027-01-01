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
  const response = await worker.fetch(new Request("https://worker.example/api/items", {
    method: "POST",
    headers: { Authorization: "Bearer test-ingest-secret", "Content-Type": "application/json" },
    body: JSON.stringify({
      qq: "123456", platform: "x", external_id: "post-1",
      content: "hello", url: "https://example.com/not-x",
    }),
  }), env);
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { ok: false, error: "invalid_item" });
});

test("ingest rejects oversized payloads before parsing", async () => {
  const response = await worker.fetch(new Request("https://worker.example/api/items", {
    method: "POST",
    headers: {
      Authorization: "Bearer test-ingest-secret",
      "Content-Type": "application/json",
      "Content-Length": "70000",
    },
    body: "{}",
  }), env);
  assert.equal(response.status, 413);
  assert.deepEqual(await response.json(), { ok: false, error: "payload_too_large" });
});

test("ingest accepts a valid platform URL and stores a bounded item", async () => {
  let stored;
  const testEnv = {
    ...env,
    DB: {
      prepare(sql) {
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
    headers: { Authorization: "Bearer test-ingest-secret", "Content-Type": "application/json" },
    body: JSON.stringify({
      qq: "123456", platform: "reddit", external_id: "t3_example",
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
