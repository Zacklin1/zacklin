#!/usr/bin/env node
/**
 * Ragic Studio —— 手机端写作后台 + 发布服务
 *
 * 只依赖 Node 内置模块（Node 18+），不需要 npm install。
 *
 *   node server/studio.mjs                  # 启动服务（默认 127.0.0.1:8787）
 *   node server/studio.mjs --hash 你的密码   # 生成 STUDIO_PASSWORD_HASH
 *
 * 环境变量（可写入 .env）：
 *   STUDIO_PORT=8787                 监听端口
 *   STUDIO_HOST=127.0.0.1            监听地址（务必只监听本机，由 Nginx 反代）
 *   STUDIO_PASSWORD_HASH=scrypt$...  登录密码哈希（用 --hash 生成）
 *   SESSION_SECRET=随机字符串         会话签名密钥
 *   SITE_ROOT=/var/www/ragic         发布目录；留空则只构建到 dist/，不改线上
 *   GIT_PUSH=1                       发布后自动 git commit && git push
 *   ESA_PURGE_CMD="..."              发布后执行的刷新缓存命令（可选）
 */

import http from "node:http";
import { createHmac, randomBytes, scryptSync, timingSafeEqual, createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  REPO_ROOT,
  buildSite,
  parseFrontMatter,
  countReadMinutes,
  dateLabel,
} from "../scripts/build.mjs";
import { renderMarkdown } from "../scripts/markdown.mjs";
import {
  SITE_DEFAULTS,
  loadSiteCopy,
  saveSiteCopy,
  publicSiteGroups,
} from "../scripts/site-copy.mjs";

const execFileAsync = promisify(execFile);
const HERE = path.dirname(fileURLToPath(import.meta.url));

/* ---------------------------------------------------------
   配置
   --------------------------------------------------------- */

async function loadEnvFile() {
  const file = path.join(REPO_ROOT, ".env");
  try {
    const raw = await fs.readFile(file, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      let value = trimmed.slice(eq + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (process.env[key] === undefined) process.env[key] = value;
    }
  } catch {
    /* .env 可选 */
  }
}

await loadEnvFile();

const CONFIG = {
  port: Number(process.env.STUDIO_PORT || 8787),
  host: process.env.STUDIO_HOST || "127.0.0.1",
  passwordHash: process.env.STUDIO_PASSWORD_HASH || "",
  secret: process.env.SESSION_SECRET || randomBytes(32).toString("hex"),
  siteRoot: process.env.SITE_ROOT || "",
  gitPush: process.env.GIT_PUSH === "1",
  purgeCmd: process.env.ESA_PURGE_CMD || "",
  sessionDays: 7,
};

const CONTENT_DIR = path.join(REPO_ROOT, "content", "posts");
const UPLOAD_DIR = path.join(REPO_ROOT, "assets", "uploads");
const STUDIO_DIR = path.join(REPO_ROOT, "studio");
const DIST_DIR = path.join(REPO_ROOT, "dist");

const MAX_BODY = 512 * 1024;
const MAX_UPLOAD = 8 * 1024 * 1024;

/* ---------------------------------------------------------
   工具
   --------------------------------------------------------- */

function json(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "content-length": Buffer.byteLength(body),
  });
  res.end(body);
}

function fail(res, status, message) {
  json(res, status, { ok: false, error: message });
}

async function readBody(req, limit = MAX_BODY) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) {
      const error = new Error("请求体过大");
      error.status = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function readJson(req) {
  const buffer = await readBody(req);
  if (!buffer.length) return {};
  try {
    return JSON.parse(buffer.toString("utf8"));
  } catch {
    const error = new Error("请求体不是合法的 JSON");
    error.status = 400;
    throw error;
  }
}

const slugify = (value) =>
  String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/-{2,}/g, "-")
    .replace(/^-|-$/g, "");

function hashPassword(password) {
  const salt = randomBytes(16);
  const key = scryptSync(String(password), salt, 64);
  return `scrypt$${salt.toString("hex")}$${key.toString("hex")}`;
}

function verifyPassword(password, stored) {
  const parts = String(stored || "").split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const salt = Buffer.from(parts[1], "hex");
  const expected = Buffer.from(parts[2], "hex");
  const actual = scryptSync(String(password), salt, expected.length);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

const sign = (value) => createHmac("sha256", CONFIG.secret).update(value).digest("base64url");

function createSession() {
  const expires = Date.now() + CONFIG.sessionDays * 24 * 60 * 60 * 1000;
  return `${expires}.${sign(String(expires))}`;
}

function sessionValid(cookieHeader) {
  const match = String(cookieHeader || "").match(/(?:^|;\s*)ragic_session=([^;]+)/);
  if (!match) return false;
  const [expires, signature] = match[1].split(".");
  if (!expires || !signature) return false;
  if (Number(expires) < Date.now()) return false;
  const expected = sign(expires);
  return (
    expected.length === signature.length &&
    timingSafeEqual(Buffer.from(expected), Buffer.from(signature))
  );
}

const cookieHeader = (req) => {
  const proto = req.headers["x-forwarded-proto"] || "http";
  const secure = proto === "https" ? "; Secure" : "";
  const maxAge = CONFIG.sessionDays * 24 * 60 * 60;
  return `ragic_session=${createSession()}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`;
};

/* 登录失败限流：同一 IP 10 分钟内最多 5 次 */
const attempts = new Map();
function tooManyAttempts(ip) {
  const record = attempts.get(ip);
  if (!record) return false;
  if (Date.now() > record.resetAt) {
    attempts.delete(ip);
    return false;
  }
  return record.count >= 5;
}
function recordFailure(ip) {
  const now = Date.now();
  const record = attempts.get(ip) || { count: 0, resetAt: now + 10 * 60 * 1000 };
  record.count += 1;
  attempts.set(ip, record);
}

/* ---------------------------------------------------------
   文章读写
   --------------------------------------------------------- */

function composeMarkdown({ id, title, topic, date, tags, excerpt, body, draft }) {
  const read = countReadMinutes(body);
  const tagList = (Array.isArray(tags) ? tags : String(tags || "").split(/[,，]/))
    .map((tag) => String(tag).trim())
    .filter(Boolean);
  const quote = (value) => JSON.stringify(String(value));
  return `---
id: ${id}
title: ${quote(title)}
topic: ${quote(topic || "随笔")}
date: ${date}
read: ${read}
tags: [${tagList.map((tag) => quote(tag)).join(", ")}]
excerpt: ${quote(excerpt)}
draft: ${draft ? "true" : "false"}
---
${String(body).replace(/\s+$/, "")}
`;
}

async function listPosts() {
  const entries = await fs.readdir(CONTENT_DIR).catch(() => []);
  const posts = [];
  for (const entry of entries) {
    if (!entry.endsWith(".md")) continue;
    const file = path.join(CONTENT_DIR, entry);
    const raw = await fs.readFile(file, "utf8");
    const { data } = parseFrontMatter(raw);
    const stat = await fs.stat(file);
    posts.push({
      id: data.id || entry.replace(/\.md$/, ""),
      file: entry,
      title: data.title || entry,
      topic: data.topic || "",
      date: data.date || "",
      draft: String(data.draft).toLowerCase() === "true",
      updatedAt: stat.mtime.toISOString(),
    });
  }
  return posts.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

async function readPost(id) {
  const file = path.join(CONTENT_DIR, `${id}.md`);
  const raw = await fs.readFile(file, "utf8");
  const { data, body } = parseFrontMatter(raw);
  return {
    id: data.id || id,
    title: data.title || "",
    topic: data.topic || "随笔",
    date: data.date || new Date().toISOString().slice(0, 10),
    tags: Array.isArray(data.tags) ? data.tags : [],
    excerpt: data.excerpt || "",
    draft: String(data.draft).toLowerCase() === "true",
    body,
  };
}

/* ---------------------------------------------------------
   发布
   --------------------------------------------------------- */

async function copyDir(from, to) {
  await fs.mkdir(to, { recursive: true });
  const entries = await fs.readdir(from, { withFileTypes: true });
  for (const entry of entries) {
    const source = path.join(from, entry.name);
    const target = path.join(to, entry.name);
    if (entry.isDirectory()) await copyDir(source, target);
    else await fs.copyFile(source, target);
  }
}

async function gitCommitAndPush(message) {
  const run = (args) => execFileAsync("git", args, { cwd: REPO_ROOT, timeout: 30_000 });
  // 用 add -A：assets/ 这类目录可能还不存在（第一次上传图片前），写死路径会让 git 报错
  await run(["add", "-A"]);
  const status = await run(["status", "--porcelain"]);
  if (!status.stdout.trim()) return false;
  await run(["commit", "-m", message]);
  await run(["push", "origin", "HEAD"]);
  return true;
}

async function publish({ message = "content: 发布新文章", syncSite = true } = {}) {
  const tmp = path.join(REPO_ROOT, ".publish-tmp");
  const result = await buildSite({ root: REPO_ROOT, outDir: ".publish-tmp", quiet: true });

  // 写盘前先确认产物完整，避免把半成品推到线上
  const dataJs = await fs.readFile(path.join(tmp, "data.js"), "utf8");
  if (!dataJs.includes("const POSTS = [")) {
    throw new Error("构建产物校验失败：data.js 内容异常");
  }

  let backup = "";
  if (syncSite && CONFIG.siteRoot) {
    backup = path.join(REPO_ROOT, ".publish-backup", String(Date.now()));
    await fs.mkdir(backup, { recursive: true });
    for (const file of ["data.js", "index.html"]) {
      await fs
        .copyFile(path.join(CONFIG.siteRoot, file), path.join(backup, file))
        .catch(() => {});
    }
    await copyDir(tmp, CONFIG.siteRoot);
  }

  await fs.rm(tmp, { recursive: true, force: true });

  let pushed = false;
  if (CONFIG.gitPush) {
    try {
      pushed = await gitCommitAndPush(message);
    } catch (error) {
      pushed = false;
      console.error("git 提交失败：", error.message);
    }
  }

  if (CONFIG.purgeCmd) {
    try {
      await execFileAsync(CONFIG.purgeCmd, { shell: true, timeout: 60_000 });
    } catch (error) {
      console.error("刷新缓存失败：", error.message);
    }
  }

  return { ...result, backup, pushed };
}

/* ---------------------------------------------------------
   上传
   --------------------------------------------------------- */

const SIGNATURES = [
  { ext: "jpg", test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { ext: "png", test: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { ext: "gif", test: (b) => b.subarray(0, 4).toString() === "GIF8" },
  {
    ext: "webp",
    test: (b) => b.subarray(0, 4).toString() === "RIFF" && b.subarray(8, 12).toString() === "WEBP",
  },
];

async function saveUpload(buffer) {
  const signature = SIGNATURES.find((item) => item.test(buffer));
  if (!signature) {
    const error = new Error("只支持 jpg / png / gif / webp 图片");
    error.status = 415;
    throw error;
  }
  const now = new Date();
  const dir = path.join(UPLOAD_DIR, String(now.getFullYear()), String(now.getMonth() + 1).padStart(2, "0"));
  await fs.mkdir(dir, { recursive: true });
  const digest = createHash("sha256").update(buffer).digest("hex").slice(0, 10);
  const name = `${Date.now().toString(36)}-${digest}.${signature.ext}`;
  await fs.writeFile(path.join(dir, name), buffer);
  return `/assets/uploads/${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, "0")}/${name}`;
}

/* ---------------------------------------------------------
   静态文件（本地开发用；线上由 Nginx 直接托管 studio/）
   --------------------------------------------------------- */

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".json": "application/json; charset=utf-8",
};

async function serveStatic(req, res, pathname) {
  let base = DIST_DIR;
  let relative = pathname;

  if (pathname.startsWith("/studio")) {
    base = STUDIO_DIR;
    relative = pathname.replace(/^\/studio/, "") || "/index.html";
  } else if (pathname.startsWith("/assets")) {
    // 本地开发时，刚上传的图片还没构建进 dist，直接从仓库读
    base = REPO_ROOT;
    relative = pathname;
  } else if (pathname === "/") {
    res.writeHead(302, { location: "/studio/" });
    res.end();
    return;
  }

  const safe = path.posix
    .normalize(relative.replace(/\\/g, "/"))
    .replace(/^(\.\.[/])+/, "")
    .replace(/^\/+/, "");
  const file = path.join(base, safe.endsWith("/") || safe === "" ? `${safe}index.html` : safe);

  if (file !== base && !file.startsWith(base + path.sep)) {
    fail(res, 403, "禁止访问");
    return;
  }

  try {
    const data = await fs.readFile(file);
    res.writeHead(200, {
      "content-type": MIME[path.extname(file)] || "application/octet-stream",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "strict-origin-when-cross-origin",
    });
    res.end(data);
  } catch {
    fail(res, 404, "文件不存在");
  }
}

/* ---------------------------------------------------------
   路由
   --------------------------------------------------------- */

async function route(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const pathname = decodeURIComponent(url.pathname);
  const method = req.method || "GET";
  // Nginx 反代时 remoteAddress 永远是 127.0.0.1，限流要按真实客户端 IP 算
  const forwarded = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
  const ip = forwarded || req.socket.remoteAddress || "unknown";

  if (!pathname.startsWith("/api/")) {
    await serveStatic(req, res, pathname);
    return;
  }

  if (method !== "GET" && method !== "HEAD") {
    const origin = req.headers.origin;
    if (origin && new URL(origin).host !== req.headers.host) {
      fail(res, 403, "请求来源不合法");
      return;
    }
  }

  if (pathname === "/api/session" && method === "GET") {
    json(res, 200, { ok: true, authed: sessionValid(req.headers.cookie) });
    return;
  }

  if (pathname === "/api/login" && method === "POST") {
    if (tooManyAttempts(ip)) {
      fail(res, 429, "尝试次数过多，请 10 分钟后再试");
      return;
    }
    const { password } = await readJson(req);
    if (!CONFIG.passwordHash || !verifyPassword(password, CONFIG.passwordHash)) {
      recordFailure(ip);
      fail(res, 401, "密码不正确");
      return;
    }
    attempts.delete(ip);
    res.setHeader("set-cookie", cookieHeader(req));
    json(res, 200, { ok: true });
    return;
  }

  if (!sessionValid(req.headers.cookie)) {
    fail(res, 401, "请先登录");
    return;
  }

  if (pathname === "/api/logout" && method === "POST") {
    res.setHeader("set-cookie", "ragic_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0");
    json(res, 200, { ok: true });
    return;
  }

  if (pathname === "/api/posts" && method === "GET") {
    json(res, 200, { ok: true, posts: await listPosts() });
    return;
  }

  const postMatch = pathname.match(/^\/api\/post\/([a-z0-9-]+)$/);
  if (postMatch && method === "GET") {
    try {
      json(res, 200, { ok: true, post: await readPost(postMatch[1]) });
    } catch {
      fail(res, 404, "文章不存在");
    }
    return;
  }

  /* ---- 删除文章：删文件 + 立即重建发布 + 同步仓库 ---- */
  if (postMatch && method === "DELETE") {
    const id = postMatch[1];
    const file = path.join(CONTENT_DIR, `${id}.md`);
    let title = id;

    try {
      const raw = await fs.readFile(file, "utf8");
      const { data } = parseFrontMatter(raw);
      title = String(data.title || id);
    } catch {
      fail(res, 404, "文章不存在");
      return;
    }

    await fs.unlink(file);
    const result = await publish({ message: `content: 删除《${title}》`, syncSite: true });
    json(res, 200, { ok: true, deleted: id, pushed: result.pushed });
    return;
  }

  /* ---- 页面文案：读 ---- */
  if (pathname === "/api/copy" && method === "GET") {
    json(res, 200, {
      ok: true,
      groups: publicSiteGroups(),
      defaults: SITE_DEFAULTS,
      copy: await loadSiteCopy(REPO_ROOT),
    });
    return;
  }

  /* ---- 页面文案：存 + 立即发布到线上 ---- */
  if (pathname === "/api/copy" && method === "POST") {
    const input = await readJson(req);
    const payload = input && input.copy && typeof input.copy === "object" ? input.copy : input || {};
    const saved = await saveSiteCopy(REPO_ROOT, payload);

    if (saved.errors && saved.errors.length) {
      json(res, 400, { ok: false, errors: saved.errors, error: saved.errors[0] });
      return;
    }

    const result = await publish({ message: "content: 更新页面文案", syncSite: true });
    json(res, 200, { ok: true, published: true, pushed: result.pushed, copy: saved.copy });
    return;
  }

  if (pathname === "/api/preview" && method === "POST") {
    const input = await readJson(req);
    json(res, 200, {
      ok: true,
      html: renderMarkdown(String(input.body || "")),
      read: countReadMinutes(String(input.body || "")),
    });
    return;
  }

  if (pathname === "/api/save" && method === "POST") {
    const input = await readJson(req);
    const title = String(input.title || "").trim();
    const body = String(input.body || "");
    const date = String(input.date || "").trim();

    if (!title) return fail(res, 400, "标题不能为空");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return fail(res, 400, "日期格式必须是 YYYY-MM-DD");
    if (!body.trim()) return fail(res, 400, "正文不能为空");

    const id = slugify(input.id) || `post-${date.replace(/-/g, "")}-${Date.now().toString(36)}`;
    const draft = Boolean(input.draft);
    const markdown = composeMarkdown({
      id,
      title,
      topic: input.topic,
      date,
      tags: input.tags,
      excerpt: input.excerpt,
      body,
      draft,
    });

    await fs.mkdir(CONTENT_DIR, { recursive: true });
    await fs.writeFile(path.join(CONTENT_DIR, `${id}.md`), markdown, "utf8");

    const result = await publish({
      message: `content: ${draft ? "保存草稿" : "发布"}《${title}》`,
      syncSite: !draft,
    });

    json(res, 200, {
      ok: true,
      id,
      draft,
      url: draft ? "" : `https://ragic.cn/article.html?id=${id}`,
      published: !draft,
      pushed: result.pushed,
    });
    return;
  }

  if (pathname === "/api/upload" && method === "POST") {
    const buffer = await readBody(req, MAX_UPLOAD);
    const url = await saveUpload(buffer);
    json(res, 200, { ok: true, url });
    return;
  }

  if (pathname === "/api/health" && method === "GET") {
    json(res, 200, {
      ok: true,
      posts: (await listPosts()).length,
      siteRoot: CONFIG.siteRoot || null,
      gitPush: CONFIG.gitPush,
    });
    return;
  }

  fail(res, 404, "接口不存在");
}

/* ---------------------------------------------------------
   启动
   --------------------------------------------------------- */

const isHash = process.argv.indexOf("--hash");
if (isHash !== -1) {
  const password = process.argv[isHash + 1];
  if (!password) {
    console.error("用法：node server/studio.mjs --hash 你的密码");
    process.exit(1);
  }
  console.log(hashPassword(password));
  process.exit(0);
}

if (!CONFIG.passwordHash) {
  console.warn("⚠ 未设置 STUDIO_PASSWORD_HASH，所有登录都会失败。");
  console.warn("  先运行：node server/studio.mjs --hash 你的密码");
}

if (CONFIG.siteRoot && path.resolve(CONFIG.siteRoot) === REPO_ROOT) {
  console.error("SITE_ROOT 不能指向仓库根目录，请指向独立目录，例如 /var/www/ragic。");
  process.exit(1);
}

const server = http.createServer((req, res) => {
  route(req, res).catch((error) => {
    console.error(error);
    if (!res.headersSent) fail(res, error.status || 500, error.message || "服务器错误");
    else res.end();
  });
});

server.listen(CONFIG.port, CONFIG.host, () => {
  console.log(`Ragic Studio 已启动：http://${CONFIG.host}:${CONFIG.port}/studio/`);
  console.log(`发布目录：${CONFIG.siteRoot || "（未设置 SITE_ROOT，只构建到 dist/）"}`);
});

process.on("SIGINT", () => server.close(() => process.exit(0)));
process.on("SIGTERM", () => server.close(() => process.exit(0)));

export { CONFIG, publish, composeMarkdown };