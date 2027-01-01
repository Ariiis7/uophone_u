import test from "node:test";
import assert from "node:assert/strict";
import { extractXPosts, extractRedditPosts } from "../agent/readers.js";

test("X reader accepts only canonical X status URLs and normalizes text", () => {
  const posts = extractXPosts([
    { url: "https://x.com/example/status/123", author: "@example", content: " hello\\n world " },
    { url: "https://evil.example/status/456", content: "not allowed" },
    { url: "https://x.com/example", content: "no status id" },
  ]);
  assert.equal(posts.length, 1);
  assert.equal(posts[0].platform, "x");
  assert.equal(posts[0].external_id, "123");
  assert.equal(posts[0].content, "hello world");
});

test("Reddit reader accepts only Reddit comment permalinks", () => {
  const posts = extractRedditPosts([
    { url: "https://www.reddit.com/r/test/comments/abc123/title/", author: "tester", content: "A post" },
    { url: "https://evil.example/r/test/comments/nope/", content: "not allowed" },
  ]);
  assert.equal(posts.length, 1);
  assert.equal(posts[0].platform, "reddit");
  assert.equal(posts[0].external_id, "abc123");
});
