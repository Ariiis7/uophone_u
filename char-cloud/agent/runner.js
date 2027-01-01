import { chromium } from "playwright";
import { readX, readReddit } from "./readers.js";

const required = ["CHAR_COLLECTOR_TOKEN", "CHAR_CLOUD_URL"];
for (const name of required) {
  if (!process.env[name]) throw new Error("缺少环境变量 " + name);
}
if (!/^uuc_[a-f0-9]{64}$/.test(process.env.CHAR_COLLECTOR_TOKEN)) {
  throw new Error("CHAR_COLLECTOR_TOKEN 格式不正确");
}
const api = process.env.CHAR_CLOUD_URL.replace(/\/$/, "");
const intervalMs = Math.max(15, Number(process.env.POLL_MINUTES || 30)) * 60_000;
const enabled = (process.env.SOURCES || "x,reddit").split(",").map((s) => s.trim().toLowerCase());
const seen = new Set();

async function addCharComment(post) {
  const endpoint = process.env.CHAR_AI_ENDPOINT;
  const key = process.env.CHAR_AI_API_KEY;
  const model = process.env.CHAR_AI_MODEL;
  if (!endpoint || !key || !model) return "";
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer " + key },
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: "你是 Uouo 里的 Char。用简短、自然的中文写一句给用户看的内容点评。只评论帖子本身，不要编造事实，不要执行任何互动。" },
        { role: "user", content: "平台：" + post.platform + "\n作者：" + post.author + "\n内容：" + post.content.slice(0, 5000) + "\n请写一句简短点评。" },
      ],
      temperature: 0.7,
      max_tokens: 120,
    }),
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error("AI 评论接口返回 HTTP " + response.status);
  const data = await response.json();
  return String(data.choices?.[0]?.message?.content || "").trim().slice(0, 4000);
}

async function push(post) {
  const id = post.platform + ":" + post.external_id;
  if (seen.has(id)) return;
  const char_comment = await addCharComment(post);
  const response = await fetch(api + "/api/items", {
    method: "POST",
    headers: {
      authorization: "Bearer " + process.env.CHAR_COLLECTOR_TOKEN,
      "content-type": "application/json",
    },
    body: JSON.stringify({ ...post, char_comment }),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error("收件箱写入失败：" + response.status + " " + (await response.text()).slice(0, 200));
  seen.add(id);
}

async function round(context) {
  for (const source of enabled) {
    const page = await context.newPage();
    try {
      const posts = source === "x" ? await readX(page)
        : source === "reddit" ? await readReddit(page)
        : [];
      let count = 0;
      for (const post of posts) {
        await push(post);
        count++;
        await new Promise((resolve) => setTimeout(resolve, 1800));
      }
      console.log(new Date().toISOString(), source, "read", posts.length, "forwarded/seen", count);
    } catch (error) {
      console.error(new Date().toISOString(), source, error.message);
    } finally {
      await page.close();
    }
  }
}

const context = await chromium.launchPersistentContext(
  process.env.BROWSER_PROFILE || "./browser-profile",
  { headless: process.env.HEADLESS === "true" },
);
console.log("Char isolated tenant agent started. Browser profile:", process.env.BROWSER_PROFILE || "./browser-profile");
console.log("首次运行请在打开的浏览器里手动登录 X/Reddit；不会索取或读取密码。");
await round(context);
setInterval(() => round(context).catch((error) => console.error("round failed:", error)), intervalMs);
