import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// Keep the shipped asset byte-for-byte aligned with the maintained client source.
test("published Worker client matches the maintained client source", async () => {
  const source = await readFile(new URL("../client.js", import.meta.url), "utf8");
  const published = await readFile(new URL("../public/client.js", import.meta.url), "utf8");
  assert.equal(published, source);
});

test("Wrangler serves the public directory as Worker static assets", async () => {
  const config = await readFile(new URL("../wrangler.jsonc", import.meta.url), "utf8");
  assert.match(config, /"assets"\s*:\s*\{\s*"directory"\s*:\s*"\.\/public"/);
});
