/**
 * 一次性迁移脚本：data.js（HTML 内容）-> content/posts/*.md
 *
 *   node scripts/migrate.mjs            # 生成 Markdown 并打印校验结果
 *   node scripts/migrate.mjs --dry-run  # 只打印，不写文件
 *
 * 迁移完成后可以删除本脚本（保留也无害，方便以后从旧数据重新迁移）。
 */

import { promises as fs } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { REPO_ROOT, buildDataJs } from "./build.mjs";

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", nbsp: " " };
const decode = (text) =>
  text.replace(/&(#?\w+);/g, (match, name) => (ENTITIES[name] !== undefined ? ENTITIES[name] : match));

function parseHtml(html) {
  const root = { children: [] };
  const stack = [root];
  const token = /<\/?([a-zA-Z][\w-]*)((?:\s+[^>]*)?)\/?>|([^<]+)/g;
  let match;

  while ((match = token.exec(html))) {
    const [, tagName, attrs, text] = match;
    if (text !== undefined) {
      stack[stack.length - 1].children.push({ type: "text", value: decode(text) });
      continue;
    }
    const closing = match[0].startsWith("</");
    if (closing) {
      if (stack.length > 1) stack.pop();
      continue;
    }
    const node = { type: "tag", name: tagName.toLowerCase(), attrs: attrs || "", children: [] };
    stack[stack.length - 1].children.push(node);
    if (!/\/>$/.test(match[0])) stack.push(node);
  }
  return root.children;
}

const squash = (text) => text.replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, " ");

function inline(nodes) {
  return nodes
    .map((node) => {
      if (node.type === "text") return squash(node.value);
      switch (node.name) {
        case "strong":
        case "b":
          return `**${inline(node.children).trim()}**`;
        case "em":
        case "i":
          return `*${inline(node.children).trim()}*`;
        case "code": {
          const code = node.children.map((child) => child.value || "").join("");
          return `\`${code}\``;
        }
        case "a":
          return `[${inline(node.children).trim()}](${(node.attrs.match(/href="([^"]*)"/) || [])[1] || ""})`;
        case "br":
          return "\n";
        default:
          return inline(node.children);
      }
    })
    .join("");
}

function textOf(nodes) {
  return nodes
    .map((node) => (node.type === "text" ? node.value : textOf(node.children)))
    .join("");
}

function renderBlocks(nodes, indent = "") {
  const blocks = [];

  for (const node of nodes) {
    if (node.type === "text") {
      const value = node.value.trim();
      if (value) blocks.push(value);
      continue;
    }

    switch (node.name) {
      case "h1":
      case "h2":
      case "h3":
      case "h4": {
        const level = Number(node.name[1]);
        blocks.push(`${"#".repeat(level)} ${inline(node.children).trim()}`);
        break;
      }
      case "p": {
        const value = inline(node.children).trim();
        if (value) blocks.push(value);
        break;
      }
      case "blockquote": {
        const inner = renderBlocks(node.children);
        blocks.push(
          inner
            .join("\n\n")
            .split("\n")
            .map((line) => `> ${line}`.trimEnd())
            .join("\n")
        );
        break;
      }
      case "pre": {
        const code = node.children.find((child) => child.name === "code") || node;
        const raw = textOf(code.children);
        blocks.push(`\`\`\`\n${raw.replace(/\n+$/, "")}\n\`\`\``);
        break;
      }
      case "ul":
      case "ol": {
        const items = node.children
          .filter((child) => child.name === "li")
          .map((item, index) => {
            const marker = node.name === "ol" ? `${index + 1}.` : "-";
            const inner = item.children.filter((child) => child.name !== "ul" && child.name !== "ol");
            const nested = item.children.filter((child) => child.name === "ul" || child.name === "ol");
            const line = `${marker} ${inline(inner).trim()}`;
            if (!nested.length) return line;
            const sub = renderBlocks(nested)
              .join("\n")
              .split("\n")
              .map((entry) => `  ${entry}`)
              .join("\n");
            return `${line}\n${sub}`;
          });
        blocks.push(items.join("\n"));
        break;
      }
      case "div": {
        if (/class="callout"/.test(node.attrs)) {
          const labelNode = node.children.find(
            (child) => child.name === "span" && /callout-label/.test(child.attrs)
          );
          const label = labelNode ? inline(labelNode.children).trim() : "";
          const rest = node.children.filter((child) => child !== labelNode);
          const inner = renderBlocks(rest).join("\n\n");
          blocks.push(`:::callout${label ? `[${label}]` : ""}\n${inner}\n:::`);
          break;
        }
        blocks.push(renderBlocks(node.children).join("\n\n"));
        break;
      }
      case "hr":
        blocks.push("---");
        break;
      default:
        blocks.push(renderBlocks(node.children).join("\n\n"));
    }
  }

  return blocks.filter((block) => block && block.trim());
}

export function htmlToMarkdown(html) {
  return renderBlocks(parseHtml(html)).join("\n\n").replace(/\n{3,}/g, "\n\n").trim();
}

function yamlValue(value) {
  return /^[\w\u4e00-\u9fa5.,，、:：/()（）\-\s]+$/.test(value) && !/^[\s]|[\s]$/.test(value)
    ? value
    : JSON.stringify(value);
}

function toMarkdown(post) {
  const tags = post.tags?.length ? `[${post.tags.join(", ")}]` : "[]";
  const front = [
    "---",
    `id: ${yamlValue(post.id)}`,
    `title: ${yamlValue(post.title)}`,
    `topic: ${yamlValue(post.topic)}`,
    `date: ${post.date}`,
    `read: ${post.read}`,
    `tags: ${tags}`,
    `excerpt: ${yamlValue(post.excerpt)}`,
    "draft: false",
    "---",
    "",
  ].join("\n");
  return `${front}${htmlToMarkdown(post.content)}\n`;
}

const normalize = (html) =>
  decode(html)
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const source = await fs.readFile(path.join(REPO_ROOT, "data.js"), "utf8");
  const sandbox = {};
  vm.runInNewContext(`${source}\n__posts = POSTS;`, sandbox, { timeout: 5000 });
  const posts = sandbox.__posts;

  const outDir = path.join(REPO_ROOT, "content", "posts");
  if (!dryRun) await fs.mkdir(outDir, { recursive: true });

  const markdownPosts = [];
  for (const post of posts) {
    const markdown = toMarkdown(post);
    markdownPosts.push({ ...post, markdown });
    if (!dryRun) {
      await fs.writeFile(path.join(outDir, `${post.id}.md`), markdown, "utf8");
    }
  }

  // 校验：Markdown 重新渲染后的纯文本必须与原始 HTML 的纯文本一致
  const { renderMarkdown } = await import("./markdown.mjs");
  let failures = 0;
  for (const post of markdownPosts) {
    const body = post.markdown.replace(/^---[\s\S]*?---\n/, "");
    const before = normalize(post.content);
    const after = normalize(renderMarkdown(body));
    const same = before === after;
    if (!same) {
      failures += 1;
      console.log(`✗ ${post.id} 文本不一致`);
      let index = 0;
      while (index < Math.min(before.length, after.length) && before[index] === after[index]) index += 1;
      console.log(`   原始: …${before.slice(Math.max(0, index - 30), index + 60)}`);
      console.log(`   回渲: …${after.slice(Math.max(0, index - 30), index + 60)}`);
    } else {
      console.log(`✓ ${post.id} (${post.title})`);
    }
  }

  // 生成后的 data.js 结构校验（不写盘）
  const rebuilt = buildDataJs(
    markdownPosts.map((post) => ({
      ...post,
      content: renderMarkdown(post.markdown.replace(/^---[\s\S]*?---\n/, "")),
      draft: false,
      dateLabel: post.dateLabel,
    }))
  );
  new vm.Script(rebuilt);

  console.log(
    failures
      ? `\n迁移完成，但 ${failures} 篇文本有差异，请人工检查。`
      : `\n迁移完成：${markdownPosts.length} 篇，文本逐字一致。`
  );
  process.exit(failures ? 1 : 0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});