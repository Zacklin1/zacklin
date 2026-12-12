# Ragic

一个干净的个人技术博客：内容用 Markdown 写，构建成一个零依赖的静态站，另附一个手机端写作后台（Ragic Studio）。

## 结构

```text
ragic/
├─ content/posts/*.md      ← 文章内容（唯一真相来源，你只需要改这里）
├─ content/site.json       ← 页面文字（只保存和默认值不同的字段）
├─ scripts/
│  ├─ build.mjs            ← 构建：Markdown → dist/data.js + 静态站
│  ├─ markdown.mjs         ← 极简 Markdown 渲染器（无依赖）
│  ├─ site-copy.mjs        ← 页面文案的字段、默认值与校验
│  └─ migrate.mjs          ← 一次性迁移脚本（从旧 data.js 转 Markdown）
├─ server/studio.mjs       ← 写作后台服务（Node 内置模块，无依赖）
├─ studio/
│  ├─ index.html           ← 手机写作后台界面
│  └─ edit.html / edit.js  ← 手机改页面文字（走服务器，保存即生效）
├─ index.html              ← 首页（静态）
├─ article.html            ← 文章详情模板（读 ?id=）
├─ style.css               ← 全部样式
├─ app.js                  ← 首页筛选/搜索、文章渲染、页面文案
├─ assets/icon.svg         ← 站点图标（矢量，浏览器标签 / 站点头部共用）
├─ assets/icon-*.png       ← 图标位图（32 / 192）与 iOS 主屏图标
├─ deploy/                 ← Nginx 配置与 systemd 单元示例
└─ .github/workflows/      ← push 后自动构建 + rsync 部署
```

`dist/` 是构建产物（已 gitignore），线上目录里放的就是它：`data.js`（文章）、`site.js`（页面文案）、
`copy.json`（文案快照）、页面与资源。

## 本地预览

```powershell
node scripts/build.mjs            # 生成 dist/
npx serve dist                    # 或 python -m http.server -d dist 4173
```

打开 `http://localhost:3000`（npx serve 默认端口）。注意要访问 `dist/`，仓库根目录没有 `data.js`。

## 写一篇新文章

在 `content/posts/` 新建 `my-post.md`：

```markdown
---
id: my-post
title: 文章标题
topic: 工程
date: 2026-12-01
tags: [架构, 笔记]
excerpt: 首页卡片上的一句话摘要。
draft: false
---

正文第一段。

## 一个小标题

- 列表项
- 另一个列表项

> 引用。

:::callout[一个判断]
提示块的正文。标签可以省略，写成 :::callout 也可以。
:::
```

支持：`#`~`####` 标题、`**粗体**`、`*斜体*`、`` `代码` ``、`[链接](url)`、`![图片](url)`、列表（可嵌套一层）、`>` 引用、` ``` ` 代码块、`---` 分隔线、`:::callout[标签]` 提示块。

`read` 字段可以省略，构建时会按正文长度自动估算。

然后：

```powershell
node scripts/build.mjs
```

## 首屏背景图

首页首屏（hero）用的是一张夜空 / 发光晶体的背景图，文件放在：

```text
assets/
├─ hero-bg.webp   ← 现代浏览器（约 36 KB）
└─ hero-bg.jpg    ← 兜底（约 99 KB）
```

样式在 `style.css` 末尾的「首屏背景」一节：桌面用 `background-size: 118%` 把晶体推到标题右侧，
手机（≤900px）改成 `cover` 铺满并加一层压暗渐变，保证长文案依然好读。

换图只要同名替换这两个文件即可（正方形，建议 ≥1328px）；不要改文件名，CSS 里没有版本号。

## 欢迎页

首页在进站前会先盖一层欢迎页（`index.html` 里的 `.welcome` + `assets/welcome-bg.*`）：

- 同一标签页会话只出现一次（`sessionStorage` 记 `ragic-welcomed`），刷新、从文章页返回都不会再弹；
- 点按钮、点任意处、按 Enter / Esc 都能进入，进入时淡出并解锁滚动；
- 带锚点直达（例如 `index.html#articles`）会跳过欢迎页，直接落到内容；
- 不开 JavaScript 时用 `<noscript>` 隐藏，不会挡住正文；
- 问候语按访问时间自动切换（早上好 / 下午好 / 夜深了…）。

想临时再看一次：浏览器控制台执行 `sessionStorage.removeItem("ragic-welcomed")` 后刷新。
想永久关掉：删掉 `index.html` 里的 `<div class="welcome" …>` 整块即可，脚本拿不到节点会自动跳过。

## 侧边导航

导航分两套形态，共用同一组入口（首页 / 文章 / 关于 / 写信）：

- **≥900px**：左侧固定一条 84px 的侧栏（`.rail`），页面让出 84px，首屏与页头背景随之收窄；
- **<900px**：底部固定一条四格标签栏（`.tabbar`），图标 + 文字，发丝线分隔；`body` 底部留出 66px，避免压住页脚与备案号。

两套都靠 `IntersectionObserver` 跟随滚动高亮，文章页默认点亮「文章」；移动端底部栏用
`env(safe-area-inset-bottom)` 给刘海屏留白。顶部现在只保留品牌与 CTA，原来那组「文章 / 关于」链接已移除。

想让侧栏再窄一点/宽一点：改 `style.css` 里 `padding-left`、`.rail` 的 `width` 和 `@media (min-width: 900px)`
这几处，保持一致即可。

## 页头时钟

页头右侧显示本地时间（`<time data-clock>`），只保留「时:分」，等宽数字 + 一个会呼吸的小圆点：

- `app.js` 的 `setupClock()` 先对齐到下一个整分，再每分钟刷新一次，不跑无意义的秒级定时器；
- 从后台切回标签页时立刻校正；
- 数字用 `font-variant-numeric: tabular-nums`，宽度固定，不会因换数字而抖动。
## 手机写作后台

### 1. 准备密码与配置

```bash
node server/studio.mjs --hash '你的密码'   # 输出 scrypt$... 哈希
cp .env.example .env
# 编辑 .env：填 STUDIO_PASSWORD_HASH、SESSION_SECRET、SITE_ROOT
```

### 2. 启动

```bash
node server/studio.mjs
# Ragic Studio 已启动：http://127.0.0.1:8787/studio/
```

服务只监听 `127.0.0.1`，必须由 Nginx 反代才能外网访问（见 `deploy/nginx.conf.example` 里的 `location ^~ /studio/` 和 `location ^~ /api/`）。

生产环境建议用 systemd 常驻：

```bash
sudo cp deploy/ragic-studio.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now ragic-studio
```

### 3. 手机使用

打开 `https://ragic.cn/studio/` → 输入密码 → 写 → 预览 → 发布。

- 图片走手机相册，自动上传到 `assets/uploads/YYYY/MM/`
- 草稿只写文件、不发布；发布才同步到 `SITE_ROOT`
- 文章列表每行右侧有「删除」，确认后立即下线，并同步删掉仓库里的 Markdown
- 建议把页面「添加到主屏幕」，用起来接近原生 App

## 在手机上改网站上的文字

手机打开 `https://ragic.cn/studio/edit.html`，输入后台密码，改完点「保存并生效」：

```text
手机 edit.html
   ↓ POST /api/copy（带登录 cookie）
server/studio.mjs 写 content/site.json
   ↓ 立即 node build → .publish-tmp
   ↓ 覆盖 SITE_ROOT（/var/www/ragic）
   ↓ git commit && git push（保持仓库与线上一致）
刷新首页即可看到
```

从点击保存到线上可见一般在 1 秒内；`html / js / css` 都是 `no-cache`，手机刷新不会拿到旧文件。

> 这个页面早期是纯静态的 GitHub 令牌版（不经过服务器，等 Actions 约 1 分钟）；
> 现在已并入写作后台，统一用后台密码登录。旧的 `/studio/copy.html` 已删除，请直接用 `edit.html`。

### 能改什么

共 30 项，分成六组：

| 分组 | 内容 |
| --- | --- |
| 首屏 | 小标题、主标题、导语、按钮文字、统计第三项 |
| 文章区 | “/ 文章存档”、标题、说明、搜索框提示、搜不到时的提示 |
| 关于 | 标题、三段正文、“写封信”按钮、“继续阅读” |
| 页脚 | 一句话签名、版权行右侧说明、版权名、ICP 备案号、公安备案号 |
| 联系 | 弹窗小标签、标题、邮箱地址（页面上的 mailto 会自动跟着变） |
| 浏览器标签与分享 | 网页标题、网页摘要（meta description） |

写法：

- 回车换行，直接敲回车即可；
- `**粗体**`；
- `==高亮==`（主标题里那个橙色的“思考”就是这样来的）。

### 数据怎么流

```text
手机编辑页
   ↓ POST /api/copy（带登录 cookie）
server/studio.mjs 写 content/site.json（只存和默认值不同的字段）
   ↓ 立即 node scripts/build.mjs
   ↓ content/site.json + SITE_DEFAULTS → dist/site.js
   ↓ 覆盖 SITE_ROOT，并 git commit && git push
GitHub Actions 兜底：按仓库内容再构建 + rsync
页面：app.js 按 data-copy 属性把文字换掉
```

默认文案在 `scripts/site-copy.mjs` 的 `SITE_DEFAULTS` 里；`content/site.json` 只存改过的字段，
所以以后改默认文案，没被手动改过的字段会自动跟着变。想全部恢复默认，把 `content/site.json` 改成 `{}` 提交即可。

`dist/copy.json` 是构建时导出的文案快照（分组、默认值、当前值），只用于排查问题，不要手改。

## 发布链路

```text
studio 保存（写作后台，仅文章）
   ↓ 写 content/posts/<id>.md
   ↓ build → .publish-tmp/（data.js + site.js + copy.json）
   ↓ 校验 data.js
   ↓ 备份线上 data.js / index.html 到 .publish-backup/
   ↓ 覆盖 SITE_ROOT（/var/www/ragic）
   ↓ （可选）git commit && git push
   ↓ （可选）ESA_PURGE_CMD 刷新缓存
```

构建失败会直接报错，线上保持上一版，不会出现半成品。

## 部署（GitHub Actions）

推送 `main` 后：

1. `actions/setup-node` 装 Node 20；
2. `node scripts/build.mjs` 生成 `dist/`；
3. rsync `dist/` 到服务器 `DEPLOY_PATH`。

仓库 Secrets 需要：`SSH_HOST`、`SSH_PORT`、`SSH_USER`、`SSH_PRIVATE_KEY`、`DEPLOY_PATH`（绝对路径，例如 `/var/www/ragic/`）。

也可以手动一键：

```powershell
powershell -ExecutionPolicy Bypass -File .\deploy.ps1 -Message "post: 新增文章"
```

## 缓存提醒

Nginx 对 `html/js/css` 发的是 `no-cache`，但 ESA 上的规则会覆盖源站策略。请确认：

- HTML 与 `data.js`：遵循源站或 TTL ≤ 1 小时；
- `style.css`、图片：可以长缓存；
- 发布后若手机仍看到旧内容，先清 ESA 缓存（或配置 `ESA_PURGE_CMD` 自动刷新）。

## 迁移记录

`data.js` 已由 `content/posts/*.md` 取代，构建时生成到 `dist/data.js`。旧文件仍可在 git 历史中找回：

```bash
git show <旧提交>:data.js > /tmp/old-data.js
```

`scripts/migrate.mjs` 仅用于从旧数据重新迁移，日常不需要运行。

## 可以继续改的地方

- 联系邮箱在 `content/site.json` / `scripts/site-copy.mjs` 里统一维护，页面上的 mailto 由 `app.js` 自动同步；
- 首屏统计与最新文章编号是运行时计算的，新增主题需在 `index.html` 的筛选项补按钮；
- 想再加一段可编辑文字：在 `scripts/site-copy.mjs` 的 `SITE_DEFAULTS` 和 `SITE_GROUPS` 各加一条，
  再给 `index.html` 里对应的元素加 `data-copy="你的 key"`；
- 站点没有访问统计、评论或数据库，保持纯静态。
