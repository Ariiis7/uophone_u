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
