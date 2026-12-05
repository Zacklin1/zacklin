/**
 * 构建脚本：content/posts/*.md  ->  dist/data.js + 静态站点
 *
 * 用法：
 *   node scripts/build.mjs                 # 输出到 dist/
 *   node scripts/build.mjs --out preview   # 自定义输出目录
 *   node scripts/build.mjs --quiet         # 只输出摘要
 *
 * 无第三方依赖，Node 18+ 即可运行。
 */

import { promises as fs } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { renderMarkdown } from "./markdown.mjs";
import { loadSiteCopy, buildSiteJs, publicSiteGroups, SITE_DEFAULTS } from "./site-copy.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(HERE, "..");

const STATIC_FILES = ["index.html", "article.html", "style.css", "app.js", "favicon.svg"];
const STATIC_DIRS = ["studio", "assets"];

const unquote = (value) => {
  const text = String(value).trim();
  if (
    (text.startsWith('"') && text.endsWith('"')) ||
    (text.startsWith("'") && text.endsWith("'"))
  ) {
    return text.slice(1, -1).replace(/\\(["'])/g, "$1");
  }
  return text;
};

/** 解析 [a, "b,c", 'd'] 这类简单数组，引号内的逗号不切分。 */
function parseArrayValue(inner) {
  const items = [];
  let index = 0;
  while (index < inner.length) {
    while (index < inner.length && (inner[index] === "," || /\s/.test(inner[index]))) index += 1;
    if (index >= inner.length) break;

    const quote = inner[index];
    if (quote === '"' || quote === "'") {
      index += 1;
      const start = index;
      while (index < inner.length && inner[index] !== quote) index += 1;
      items.push(inner.slice(start, index));
      index += 1;
    } else {
      const start = index;
      while (index < inner.length && inner[index] !== ",") index += 1;
      items.push(inner.slice(start, index).trim());
    }
  }
  return items.filter(Boolean);
}

export function parseFrontMatter(raw) {
  const match = raw.replace(/^\uFEFF/, "").match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!match) return { data: {}, body: raw };

  const data = {};
  for (const line of match[1].split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const colon = trimmed.indexOf(":");
    if (colon === -1) continue;

    const key = trimmed.slice(0, colon).trim();
    let value = trimmed.slice(colon + 1).trim();

    if (value.startsWith("[") && value.endsWith("]")) {
      value = parseArrayValue(value.slice(1, -1));
    } else {
      value = unquote(value);
    }
    data[key] = value;
  }
  return { data, body: raw.slice(match[0].length) };
}

export function countReadMinutes(markdown) {
  const text = markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/[#>*_`>-]/g, " ");
  const cjk = (text.match(/[\u4e00-\u9fa5]/g) || []).length;
  const words = (text.match(/[A-Za-z0-9]+/g) || []).length;
  return Math.max(3, Math.round(cjk / 400 + words / 200));
}

const pad = (value) => String(value).padStart(2, "0");

export function dateLabel(isoDate) {
  const match = String(isoDate).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return String(isoDate);
  return `${match[1]}.${match[2]}.${match[3]}`;
}

export async function loadPosts(root = REPO_ROOT) {
  const dir = path.join(root, "content", "posts");
  let entries;
  try {
    entries = await fs.readdir(dir);
  } catch {
    throw new Error(`找不到内容目录：${path.relative(root, dir)}`);
  }

  const posts = [];
  for (const entry of entries) {
    if (!entry.endsWith(".md")) continue;
    const file = path.join(dir, entry);
    const raw = await fs.readFile(file, "utf8");
    const { data, body } = parseFrontMatter(raw);
    const slug = entry.replace(/\.md$/, "");

    if (!data.title) throw new Error(`${entry}: front matter 缺少 title`);
    if (!data.date || !/^\d{4}-\d{2}-\d{2}$/.test(data.date)) {
      throw new Error(`${entry}: date 必须是 YYYY-MM-DD`);
    }

    posts.push({
      id: String(data.id || slug),
      title: String(data.title),
      topic: String(data.topic || "随笔"),
      date: data.date,
      dateLabel: dateLabel(data.date),
      read: Number(data.read) || countReadMinutes(body),
      tags: Array.isArray(data.tags) ? data.tags.map(String) : [],
      excerpt: String(data.excerpt || "").trim(),
      content: renderMarkdown(body).trim(),
      draft: String(data.draft).toLowerCase() === "true",
    });
  }

  return posts.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.id.localeCompare(b.id)));
}

/** 生成 data.js 文本；内容用模板字符串输出，保证可读、diff 友好。 */
export function buildDataJs(posts) {
  const published = posts.filter((post) => !post.draft);
  const fields = published
    .map((post) => {
      const content = post.content.replace(/\\/g, "\\\\").replace(/`/g, "\\`").replace(/\$\{/g, "\\${");
      const tags = post.tags.map((tag) => JSON.stringify(tag)).join(", ");
      return `  {
    id: ${JSON.stringify(post.id)},
    title: ${JSON.stringify(post.title)},
    topic: ${JSON.stringify(post.topic)},
    date: ${JSON.stringify(post.date)},
    dateLabel: ${JSON.stringify(post.dateLabel)},
    read: ${post.read},
    tags: [${tags}],
    excerpt: ${JSON.stringify(post.excerpt)},
    content: \`
${content}
    \`,
  }`;
    })
    .join(",\n");

  return `/* 本文件由 scripts/build.mjs 自动生成，请勿手动修改。
   内容源：content/posts/*.md */

const POSTS = [
${fields}
];
`;
}

export function assertDataJs(dataJs, expectedCount) {
  const sandbox = {};
  vm.runInNewContext(`${dataJs}\n__result = POSTS;`, sandbox, { timeout: 5000 });
  const posts = sandbox.__result;
  if (!Array.isArray(posts)) throw new Error("生成的 data.js 中 POSTS 不是数组");
  if (posts.length !== expectedCount) {
    throw new Error(`生成的 data.js 文章数量不符：${posts.length} != ${expectedCount}`);
  }
  for (const post of posts) {
    for (const key of ["id", "title", "topic", "date", "dateLabel", "read", "excerpt", "content"]) {
      if (post[key] === undefined) throw new Error(`文章 ${post.id || "?"} 缺少字段 ${key}`);
    }
  }
}

async function copyRecursive(from, to) {
  await fs.cp(from, to, { recursive: true });
}

export async function buildSite({ root = REPO_ROOT, outDir = "dist", quiet = false } = {}) {
  const started = Date.now();
  const target = path.resolve(root, outDir);

  const posts = await loadPosts(root);
  const dataJs = buildDataJs(posts);
  assertDataJs(dataJs, posts.filter((post) => !post.draft).length);

  // 页面文案：content/site.json + 默认值 → dist/site.js
  const siteCopy = await loadSiteCopy(root);
  const siteJs = buildSiteJs(siteCopy);
  // 给手机改字页面用的字段说明（分组、默认值、当前值）
  const copyJson = `${JSON.stringify(
    { groups: publicSiteGroups(), defaults: SITE_DEFAULTS, copy: siteCopy },
    null,
    2
  )}\n`;

  await fs.rm(target, { recursive: true, force: true });
  await fs.mkdir(target, { recursive: true });

  for (const file of STATIC_FILES) {
    await fs.copyFile(path.join(root, file), path.join(target, file));
  }
  for (const dir of STATIC_DIRS) {
    const from = path.join(root, dir);
    try {
      await fs.access(from);
      await copyRecursive(from, path.join(target, dir));
    } catch {
      /* 可选目录，不存在就跳过 */
    }
  }

  await fs.writeFile(path.join(target, "data.js"), dataJs, "utf8");
  await fs.writeFile(path.join(target, "site.js"), siteJs, "utf8");
  await fs.writeFile(path.join(target, "copy.json"), copyJson, "utf8");

  // 把字段说明内嵌进改字页面：手机打开时不用再请求 copy.json，少一个失败点
  const editorFile = path.join(target, "studio", "edit.html");
  try {
    const editorHtml = await fs.readFile(editorFile, "utf8");
    if (editorHtml.includes("__COPY_SCHEMA__")) {
      const inline = JSON.stringify({
        groups: publicSiteGroups(),
        defaults: SITE_DEFAULTS,
        copy: siteCopy,
      }).replace(/</g, "\\u003c");
      await fs.writeFile(editorFile, editorHtml.replace("__COPY_SCHEMA__", inline), "utf8");
    }
  } catch {
    /* 没有改字页面就跳过 */
  }

  const result = {
    outDir: target,
    posts: posts.filter((post) => !post.draft).length,
    drafts: posts.filter((post) => post.draft).length,
    copyFields: Object.keys(siteCopy).length,
    ms: Date.now() - started,
  };

  if (!quiet) {
    console.log(
      `构建完成：${result.posts} 篇文章，${result.drafts} 篇草稿，${result.copyFields} 条页面文案，用时 ${result.ms}ms`
    );
    console.log(`输出目录：${path.relative(root, target)}`);
  }
  return result;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const args = process.argv.slice(2);
  const option = (name, fallback) => {
    const index = args.indexOf(`--${name}`);
    return index === -1 ? fallback : args[index + 1];
  };

  buildSite({
    root: path.resolve(option("root", REPO_ROOT)),
    outDir: option("out", "dist"),
    quiet: args.includes("--quiet"),
  }).catch((error) => {
    console.error(`构建失败：${error.message}`);
    process.exit(1);
  });
}