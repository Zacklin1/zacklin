/**
 * 页面文案（站点上可见的文字）的定义、默认值、校验与生成。
 *
 * 数据流：
 *   SITE_DEFAULTS（本文件，代码里的默认文案）
 *        +  content/site.json（只保存被改过的字段，可选）
 *        ↓  scripts/build.mjs
 *   dist/site.js  →  app.js 在浏览器里按 data-copy 属性替换文字
 *
 * 为什么要有一份默认值：site.json 里只存“和默认值不同”的字段，
 * 这样以后改默认文案，没被手动改过的字段会自动跟着变。
 */

import { promises as fs } from "node:fs";
import path from "node:path";

/* ---------------------------------------------------------
   默认文案
   --------------------------------------------------------- */

export const SITE_DEFAULTS = {
  "hero.eyebrow": "一个写技术的地方",
  "hero.title": "把技术写清楚，\n也把==思考==留下来。",
  "hero.lead":
    "这里记录前端、AI 与软件工程里的实践、踩坑和一点不成熟的判断。尽量少说黑话，多讲人话。",
  "hero.primary": "读点东西",
  "hero.secondary": "这个博客在写什么？",
  "hero.status": "不定期更新",

  "archive.kicker": "/ 文章存档",
  "archive.title": "最近写下的",
  "archive.intro": "关于代码、系统，以及如何把事情做清楚。",
  "archive.search": "搜索标题或关键词…",
  "archive.emptyTitle": "没有找到相关文章",
  "archive.emptyText": "换个关键词，或者看看全部文章。",
  "archive.reset": "清除筛选",

  "about.kicker": "/ 关于",
  "about.title": "这里不追热点，\n只记录想明白的事。",
  "about.lead": "Ragic 是一个个人技术分享博客，也是一个公开的备忘录。",
  "about.body1":
    "写前端，也写 AI 应用和软件工程。比起“最新”，更关心“为什么”；比起“最佳实践”，更想讲清楚它在什么前提下成立。",
  "about.body2":
    "文章会犯错，也会过时。如果某篇内容帮到了你，或者你有不同看法，欢迎写信。",
  "about.cta": "写封信",
  "about.more": "继续阅读",

  "footer.tagline": "把技术写清楚，也把思考留下来。",
  "footer.note": "用 HTML、CSS 和一点好奇心手工搭建",
  "footer.brand": "Ragic",
  "footer.icp": "浙ICP备2026107255号-1",
  "footer.police": "浙公网安备33021202004768号",

  "contact.kicker": "/ 写封信",
  "contact.title": "选择发送方式",
  "contact.email": "b12342008080227@163.com",

  "meta.title": "Ragic — 把技术写清楚，也把思考留下来",
  "meta.description":
    "Ragic 是一个关于前端、AI 与软件工程的个人技术分享博客。把复杂的技术讲得简单一点，也把思考留下来。",
};

/* ---------------------------------------------------------
   手机后台里的分组与字段
   --------------------------------------------------------- */

export const SITE_GROUPS = [
  {
    id: "hero",
    title: "首屏",
    note: "打开首页第一眼看到的内容。",
    fields: [
      { key: "hero.eyebrow", label: "小标题", max: 40 },
      {
        key: "hero.title",
        label: "主标题",
        max: 100,
        multiline: true,
        hint: "回车换行；==两个等号==包住的字会高亮。",
      },
      { key: "hero.lead", label: "导语", max: 220, multiline: true },
      { key: "hero.primary", label: "主按钮文字", max: 24 },
      { key: "hero.secondary", label: "次要链接文字", max: 40 },
      { key: "hero.status", label: "统计第三项", max: 24 },
    ],
  },
  {
    id: "archive",
    title: "文章区",
    note: "首页“文章存档”这一块。",
    fields: [
      { key: "archive.kicker", label: "小标签", max: 30 },
      { key: "archive.title", label: "标题", max: 40 },
      { key: "archive.intro", label: "一句话说明", max: 80 },
      { key: "archive.search", label: "搜索框提示", max: 40 },
      { key: "archive.emptyTitle", label: "搜不到时的标题", max: 40 },
      { key: "archive.emptyText", label: "搜不到时的说明", max: 80 },
      { key: "archive.reset", label: "“清除筛选”按钮", max: 24 },
    ],
  },
  {
    id: "about",
    title: "关于",
    note: "首页底部的“关于”版块。",
    fields: [
      { key: "about.kicker", label: "小标签", max: 30 },
      { key: "about.title", label: "标题", max: 80, multiline: true },
      { key: "about.lead", label: "第一段（加粗那句）", max: 120 },
      { key: "about.body1", label: "第二段", max: 300, multiline: true },
      { key: "about.body2", label: "第三段", max: 220, multiline: true },
      { key: "about.cta", label: "“写封信”按钮", max: 24 },
      { key: "about.more", label: "“继续阅读”链接", max: 24 },
    ],
  },
  {
    id: "footer",
    title: "页脚",
    note: "每页最底下的文字。",
    fields: [
      { key: "footer.tagline", label: "一句话签名", max: 60 },
      { key: "footer.note", label: "版权行右侧说明", max: 60 },
      { key: "footer.brand", label: "版权名", max: 40 },
      {
        key: "footer.icp",
        label: "ICP 备案号",
        max: 40,
        optional: true,
        hint: "页脚会显示成一个链接，指向工信部备案系统；留空则隐藏。",
      },
      {
        key: "footer.police",
        label: "公安备案号",
        max: 60,
        optional: true,
        hint: "公安联网备案通过后填，例如「浙公网安备3302XXXXXXXX号」；留空则隐藏。",
      },
    ],
  },
  {
    id: "contact",
    title: "联系",
    note: "“写封信”弹窗里的内容。",
    fields: [
      { key: "contact.kicker", label: "小标签", max: 30 },
      { key: "contact.title", label: "弹窗标题", max: 40 },
      {
        key: "contact.email",
        label: "邮箱地址",
        max: 120,
        pattern: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
        error: "邮箱地址格式不对",
      },
    ],
  },
  {
    id: "meta",
    title: "浏览器标签与分享",
    note: "浏览器标签页标题、搜索引擎和分享卡片用到的摘要。",
    fields: [
      { key: "meta.title", label: "网页标题", max: 80 },
      { key: "meta.description", label: "网页摘要", max: 220, multiline: true },
    ],
  },
];

/* ---------------------------------------------------------
   字段表自检：分组里的每个字段都要有默认值，反之亦然
   --------------------------------------------------------- */

const FIELD_INDEX = new Map();
for (const group of SITE_GROUPS) {
  for (const field of group.fields) {
    if (FIELD_INDEX.has(field.key)) throw new Error(`站点文案字段重复：${field.key}`);
    FIELD_INDEX.set(field.key, field);
  }
}

for (const key of Object.keys(SITE_DEFAULTS)) {
  if (!FIELD_INDEX.has(key)) throw new Error(`站点文案缺少字段定义：${key}`);
}
for (const key of FIELD_INDEX.keys()) {
  if (!(key in SITE_DEFAULTS)) throw new Error(`站点文案缺少默认值：${key}`);
}

/* ---------------------------------------------------------
   读写与校验
   --------------------------------------------------------- */

const normalizeText = (value) => String(value).replace(/\r\n?/g, "\n").trim();

/**
 * 校验一份文案（可以只给一部分字段），返回补全默认值后的完整文案。
 * 校验失败的字段保持默认值，并把错误列在 errors 里。
 */
export function validateSiteCopy(input) {
  const copy = { ...SITE_DEFAULTS };
  const errors = [];

  if (input && typeof input === "object" && !Array.isArray(input)) {
    for (const [key, raw] of Object.entries(input)) {
      const field = FIELD_INDEX.get(key);
      if (!field) continue; // 未知字段直接忽略，方便以后加字段时兼容旧数据

      if (typeof raw !== "string") {
        errors.push(`${field.label}必须是文字`);
        continue;
      }

      const value = normalizeText(raw);
      if (!value) {
        if (field.optional) {
          copy[key] = "";
          continue;
        }
        errors.push(`${field.label}不能为空`);
        continue;
      }
      if (value.length > field.max) {
        errors.push(`${field.label}最多 ${field.max} 个字（现在 ${value.length} 个）`);
        continue;
      }
      if (field.pattern && !field.pattern.test(value)) {
        errors.push(field.error || `${field.label}格式不对`);
        continue;
      }

      copy[key] = value;
    }
  }

  return { copy, errors };
}

const SITE_FILE = (root) => path.join(root, "content", "site.json");

/** 读 content/site.json，并把默认值补齐；文件不存在或坏了都退回默认文案。 */
export async function loadSiteCopy(root) {
  let saved = {};
  try {
    const raw = await fs.readFile(SITE_FILE(root), "utf8");
    const parsed = JSON.parse(raw.replace(/^\uFEFF/, ""));
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) saved = parsed;
  } catch {
    /* 文件可选：没有就全用默认值 */
  }
  return validateSiteCopy(saved).copy;
}

/**
 * 写入 content/site.json：只保存和默认值不同的字段，写临时文件再改名，避免写一半。
 * 返回 { copy, overrides, file } 或 { errors }。
 */
export async function saveSiteCopy(root, input) {
  const { copy, errors } = validateSiteCopy(input);
  if (errors.length) return { errors };

  const overrides = {};
  for (const [key, value] of Object.entries(copy)) {
    if (value !== SITE_DEFAULTS[key]) overrides[key] = value;
  }

  const file = SITE_FILE(root);
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(temp, `${JSON.stringify(overrides, null, 2)}\n`, "utf8");
  await fs.rename(temp, file);

  return { copy, overrides, file };
}

/* ---------------------------------------------------------
   生成 dist/site.js
   --------------------------------------------------------- */

export function buildSiteJs(copy) {
  const lines = Object.keys(copy)
    .map((key) => `  ${JSON.stringify(key)}: ${JSON.stringify(copy[key])},`)
    .join("\n");

  return `/* 本文件由 scripts/build.mjs 根据 content/site.json 自动生成，请勿手改。
   改文案请打开 /studio/ 里的「页面文案」。 */

const SITE_COPY = {
${lines}
};
`;
}

/** 给后台前端用的字段说明（去掉正则等只适合服务端的东西）。 */
export function publicSiteGroups() {
  return SITE_GROUPS.map((group) => ({
    id: group.id,
    title: group.title,
    note: group.note || "",
    fields: group.fields.map((field) => ({
      key: field.key,
      label: field.label,
      max: field.max,
      multiline: Boolean(field.multiline),
      hint: field.hint || "",
    })),
  }));
}