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
│  ├─ copy.html / copy.js  ← 手机改页面文案（走服务器，保存即生效）
│  └─ edit.html            ← 手机改字页面（纯静态，走 GitHub API）
├─ index.html              ← 首页（静态）
├─ article.html            ← 文章详情模板（读 ?id=）
├─ style.css               ← 全部样式
├─ app.js                  ← 首页筛选/搜索、文章渲染、页面文案
├─ deploy/                 ← Nginx 配置与 systemd 单元示例
└─ .github/workflows/      ← push 后自动构建 + rsync 部署
```

`dist/` 是构建产物（已 gitignore），线上目录里放的就是它：`data.js`（文章）、`site.js`（页面文案）、
`copy.json`（改字页面的字段说明）、页面与资源。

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
- 建议把页面「添加到主屏幕」，用起来接近原生 App

## 在手机上改网站上的文字

### 方式一：走服务器，保存即生效（推荐）

部署好写作后台后，手机打开 `https://ragic.cn/studio/copy.html`，输入密码，改完点「保存并生效」：

```text
手机 copy.html
   ↓ POST /api/copy（带登录 cookie）
server/studio.mjs 写 content/site.json
   ↓ 立即 node build → .publish-tmp
   ↓ 覆盖 SITE_ROOT（/var/www/ragic）
   ↓ git commit && git push（保持仓库与线上一致）
刷新首页即可看到
```

从点击保存到线上可见一般在 1 秒内；`html / js / css` 都是 `no-cache`，手机刷新不会拿到旧文件。

### 方式二：纯静态，走 GitHub（服务器挂了也能用）

打开 `https://ragic.cn/studio/edit.html`，粘贴一次 GitHub 令牌，之后就能像填表一样改首页和页脚上的文字。

它不走服务器：改完点「提交修改」，页面直接用 GitHub API 把 `content/site.json` 写进仓库，
push 到 `main`，GitHub Actions 自动构建部署，大约 1 分钟后线上更新。

> 为什么不复用写作后台？写作后台需要 Nginx 把 `/api/` 反代到本机 Node 服务；这个改字页面是纯静态的，
> 不依赖后台是否在跑，服务器换机器、服务挂了也照样能用。

> 站点若开了 CSP（`connect-src 'self'`，浏览器禁止页面直连 `api.github.com`），把
> `deploy/nginx.conf.example` 里的 `location ^~ /gh/` 段加进 nginx，页面会自动改走
> `https://ragic.cn/gh/...` 这个同源代理，不需要动 CSP。两条路只要通一条就能用。

### 第一次用：创建令牌

1. 打开 <https://github.com/settings/tokens/new?scopes=repo&description=Ragic%20手机改字>；
2. Note 随便填，Expiration 选 90 天；
3. 勾选 **repo**，Generate token，复制那一串（`ghp_…`）；
4. 回到改字页面，粘贴，点「连接」。

令牌只保存在这台手机的 `localStorage` 里，不会发给别人，也不会进仓库。公共设备用完点右上角「退出」。
想更保险，可以建 Fine-grained token，只给 `Zacklin1/zacklin` 这个仓库的 **Contents: Read and write**，
把令牌粘到同一个输入框即可。

### 能改什么

共 28 项，分成六组：

| 分组 | 内容 |
| --- | --- |
| 首屏 | 小标题、主标题、导语、按钮文字、统计第三项 |
| 文章区 | “/ 文章存档”、标题、说明、搜索框提示、搜不到时的提示 |
| 关于 | 标题、三段正文、“写封信”按钮、“继续阅读” |
| 页脚 | 一句话签名、版权行右侧说明、版权名 |
| 联系 | 弹窗小标签、标题、邮箱地址（页面上的 mailto 会自动跟着变） |
| 浏览器标签与分享 | 网页标题、网页摘要（meta description） |

写法：

- 回车换行，直接敲回车即可；
- `**粗体**`；
- `==高亮==`（主标题里那个橙色的“思考”就是这样来的）。

### 数据怎么流

```text
手机改字页
   ↓ GitHub API 写 content/site.json（只存和默认值不同的字段）
   ↓ push main
GitHub Actions：node scripts/build.mjs
   ↓ content/site.json + SITE_DEFAULTS → dist/site.js
   ↓ rsync dist/ 到服务器
页面：app.js 按 data-copy 属性把文字换掉
```

默认文案在 `scripts/site-copy.mjs` 的 `SITE_DEFAULTS` 里；`content/site.json` 只存改过的字段，
所以以后改默认文案，没被手动改过的字段会自动跟着变。想全部恢复默认，把 `content/site.json` 改成 `{}` 提交即可。

`dist/copy.json` 是构建时给改字页面用的字段说明（分组、默认值、当前值），不要手改。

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