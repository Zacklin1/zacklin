/**
 * 极简 Markdown 渲染器（无第三方依赖）。
 *
 * 只支持这个博客实际用到的语法，保证构建结果稳定、可预测：
 *   - 标题 # ~ ####
 *   - 段落、换行
 *   - **粗体**、*斜体*、`行内代码`
 *   - [链接](url)、![图片](url)
 *   - 无序 / 有序列表（支持一层嵌套）
 *   - > 引用
 *   - ``` 代码块
 *   - --- 分隔线
 *   - :::callout[标签] ... ::: 自定义提示块
 */

const ESCAPE = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };

/** 文本节点转义：只处理 & < >，引号原样保留（与手写 HTML 的输出一致）。 */
export function escapeHtml(value) {
  return String(value).replace(/[&<>]/g, (ch) => ESCAPE[ch]);
}

/** 属性值转义：额外处理双引号，避免属性被截断。 */
export function escapeAttr(value) {
  return String(value).replace(/[&<>"]/g, (ch) => ESCAPE[ch]);
}

function renderInline(text) {
  const codes = [];
  let out = String(text).replace(/`([^`]+)`/g, (_, code) => {
    codes.push(code);
    return `\u0000${codes.length - 1}\u0000`;
  });

  out = escapeHtml(out);

  out = out.replace(
    /!\[([^\]]*)\]\(([^)\s]+)\)/g,
    (_, alt, src) => `<img src="${escapeAttr(src)}" alt="${escapeAttr(alt)}" loading="lazy">`
  );
  out = out.replace(
    /\[([^\]]+)\]\(([^)\s]+)\)/g,
    (_, label, href) => `<a href="${escapeAttr(href)}">${label}</a>`
  );
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/(^|[\s（(])\*([^*\s][^*]*)\*(?=[\s）)。，,、]|$)/g, "$1<em>$2</em>");
  out = out.replace(/(^|[\s（(])_([^_\s][^_]*)_(?=[\s）)。，,、]|$)/g, "$1<em>$2</em>");

  out = out.replace(/\u0000(\d+)\u0000/g, (_, index) => {
    return `<code>${escapeHtml(codes[Number(index)])}</code>`;
  });

  return out;
}

const LIST_ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const HEADING = /^(#{1,6})\s+(.+?)\s*#*\s*$/;
const FENCE = /^```([\w+-]*)\s*$/;
const CALLOUT = /^:::callout(?:\[([^\]]*)\])?\s*$/;
const HR = /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/;
const QUOTE = /^>\s?(.*)$/;
const HTML_BLOCK = /^<([a-zA-Z][\w-]*)(\s|>|\/)/;

function isBlockStart(line) {
  return (
    FENCE.test(line) ||
    CALLOUT.test(line) ||
    HEADING.test(line) ||
    HR.test(line) ||
    QUOTE.test(line) ||
    LIST_ITEM.test(line) ||
    HTML_BLOCK.test(line)
  );
}

function parseList(lines, start) {
  const first = lines[start].match(LIST_ITEM);
  const baseIndent = first[1].length;
  const ordered = /^\d/.test(first[2]);
  const items = [];
  let index = start;

  while (index < lines.length) {
    const match = lines[index].match(LIST_ITEM);
    if (!match) {
      const line = lines[index];
      if (items.length && line.trim() && !isBlockStart(line)) {
        items[items.length - 1].text += ` ${line.trim()}`;
        index += 1;
        continue;
      }
      break;
    }

    const indent = match[1].length;
    if (indent < baseIndent) break;

    if (indent > baseIndent) {
      const nested = parseList(lines, index);
      if (items.length) items[items.length - 1].children.push(nested.html);
      index = nested.next;
      continue;
    }

    items.push({ text: match[3], children: [] });
    index += 1;
  }

  const tag = ordered ? "ol" : "ul";
  const body = items
    .map((item) => {
      const nested = item.children.length ? `\n${item.children.join("\n")}` : "";
      return `<li>${renderInline(item.text)}${nested}</li>`;
    })
    .join("\n");

  return { html: `<${tag}>\n${body}\n</${tag}>`, next: index };
}

export function renderMarkdown(source) {
  const lines = String(source).replace(/\r\n?/g, "\n").split("\n");
  const blocks = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];

    if (!line.trim()) {
      index += 1;
      continue;
    }

    const fence = line.match(FENCE);
    if (fence) {
      const lang = fence[1];
      const code = [];
      index += 1;
      while (index < lines.length && !/^```\s*$/.test(lines[index])) {
        code.push(lines[index]);
        index += 1;
      }
      index += 1;
      const cls = lang ? ` class="language-${escapeAttr(lang)}"` : "";
      blocks.push(`<pre><code${cls}>${escapeHtml(code.join("\n"))}</code></pre>`);
      continue;
    }

    const callout = line.match(CALLOUT);
    if (callout) {
      const label = callout[1] || "";
      const body = [];
      index += 1;
      while (index < lines.length && lines[index].trim() !== ":::") {
        body.push(lines[index]);
        index += 1;
      }
      index += 1;
      const inner = renderMarkdown(body.join("\n"));
      const labelHtml = label
        ? `\n  <span class="callout-label">${renderInline(label)}</span>`
        : "";
      blocks.push(`<div class="callout">${labelHtml}\n${inner}\n</div>`);
      continue;
    }

    const heading = line.match(HEADING);
    if (heading) {
      const level = heading[1].length;
      blocks.push(`<h${level}>${renderInline(heading[2])}</h${level}>`);
      index += 1;
      continue;
    }

    if (HR.test(line)) {
      blocks.push("<hr>");
      index += 1;
      continue;
    }

    if (QUOTE.test(line)) {
      const body = [];
      while (index < lines.length && QUOTE.test(lines[index])) {
        body.push(lines[index].match(QUOTE)[1]);
        index += 1;
      }
      blocks.push(`<blockquote>${renderMarkdown(body.join("\n"))}</blockquote>`);
      continue;
    }

    if (LIST_ITEM.test(line)) {
      const list = parseList(lines, index);
      blocks.push(list.html);
      index = list.next;
      continue;
    }

    if (HTML_BLOCK.test(line)) {
      const body = [];
      while (index < lines.length && lines[index].trim()) {
        body.push(lines[index]);
        index += 1;
      }
      blocks.push(body.join("\n"));
      continue;
    }

    const paragraph = [];
    while (index < lines.length && lines[index].trim() && !isBlockStart(lines[index])) {
      paragraph.push(lines[index].trim());
      index += 1;
    }
    if (paragraph.length) {
      blocks.push(`<p>${renderInline(paragraph.join(" "))}</p>`);
    }
  }

  return blocks.join("\n");
}