// Read-only, visible-page adapters inspired by Sieve's source-per-site design.
// These readers do not click, post, like, follow, message, or bypass login walls.

const clean = (value, max = 12000) =>
  String(value || "").replace(/\\s+/g, " ").trim().slice(0, max);

export function extractXPosts(rows) {
  return rows.map((row) => {
    const url = row.url || "";
    const match = url.match(/\/status\/(\d+)/);
    if (!match || !/^https:\/\/(?:x\.com|twitter\.com)\//i.test(url)) return null;
    return {
      platform: "x",
      external_id: match[1],
      author: clean(row.author, 200),
      content: clean(row.content),
      url,
      published_at: clean(row.published_at, 64) || null,
    };
  }).filter((item) => item && item.content);
}

export function extractRedditPosts(rows) {
  return rows.map((row) => {
    const url = row.url || "";
    const match = url.match(/\/comments\/([a-z0-9]+)/i);
    if (!match || !/^https:\/\/(?:www\.)?reddit\.com\//i.test(url)) return null;
    return {
      platform: "reddit",
      external_id: match[1],
      author: clean(row.author, 200),
      content: clean(row.content),
      url,
      published_at: clean(row.published_at, 64) || null,
    };
  }).filter((item) => item && item.content);
}

export async function readX(page) {
  await page.goto("https://x.com/home", { waitUntil: "domcontentloaded", timeout: 45000 });
  await page.waitForTimeout(3500);
  const state = await page.evaluate(() => ({
    title: document.title,
    body: document.body?.innerText?.slice(0, 5000) || "",
    posts: Array.from(document.querySelectorAll('article[data-testid="tweet"], article'))
      .slice(0, 40).map((article) => {
        const link = article.querySelector('a[href*="/status/"]');
        const time = article.querySelector("time");
        const user = Array.from(article.querySelectorAll('a[href^="/"]'))
          .map((a) => a.getAttribute("href") || "")
          .find((href) => /^\/[A-Za-z0-9_]{1,15}$/.test(href));
        return {
          url: link?.href || "",
          author: user ? user.slice(1) : "",
          content: article.innerText || "",
          published_at: time?.getAttribute("datetime") || "",
        };
      }),
  }));
  if (/captcha|verify you are human|unusual activity/i.test(state.body)) {
    throw new Error("X 显示了验证/风控页面，已停止读取；请在浏览器中手动处理后重试。");
  }
  if (/log in|sign in|create account/i.test(state.body) && state.posts.length === 0) {
    throw new Error("X 当前浏览器未登录。请在打开的浏览器中正常登录 X。");
  }
  return extractXPosts(state.posts);
}

export async function readReddit(page) {
  await page.goto("https://www.reddit.com/", { waitUntil: "domcontentloaded", timeout: 45000 });
  await page.waitForTimeout(3000);
  const state = await page.evaluate(() => ({
    title: document.title,
    body: document.body?.innerText?.slice(0, 5000) || "",
    posts: Array.from(document.querySelectorAll("shreddit-post, article"))
      .slice(0, 40).map((post) => {
        const permalink = post.getAttribute("permalink") || post.querySelector('a[href*="/comments/"]')?.getAttribute("href") || "";
        const title = post.getAttribute("post-title") || post.querySelector("h3")?.innerText || "";
        const author = post.getAttribute("author") || "";
        const body = post.innerText || "";
        const time = post.querySelector("time");
        const absolute = permalink.startsWith("http") ? permalink : new URL(permalink, location.origin).href;
        return { url: absolute, author, content: [title, body].filter(Boolean).join("\\n"), published_at: time?.getAttribute("datetime") || "" };
      }),
  }));
  if (/captcha|verify you are human|unusual traffic/i.test(state.body)) {
    throw new Error("Reddit 显示了验证/风控页面，已停止读取；请在浏览器中手动处理后重试。");
  }
  if (/log in|sign up/i.test(state.body) && state.posts.length === 0) {
    throw new Error("Reddit 当前浏览器未登录或未显示公开内容。");
  }
  return extractRedditPosts(state.posts);
}
