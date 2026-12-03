# Ragic

一个简单、干净的个人技术分享博客，使用原生 HTML、CSS 和 JavaScript 搭建，无构建步骤、无第三方依赖。

## 预览

直接双击 `index.html` 即可浏览。

如果想通过本地服务器访问（推荐，链接复制等功能更稳定）：

```powershell
# 任选一种
npx serve .
# 或
python -m http.server 4173
```

然后打开 `http://localhost:4173`。

## 文件结构

```text
ragic/
├─ index.html      首页：最新文章、筛选、搜索、关于
├─ article.html    文章详情页（通过 ?id= 渲染）
├─ style.css       全部样式与响应式布局
├─ data.js         文章内容源（标题、摘要、正文）
├─ app.js          首页筛选/搜索、文章渲染、目录、阅读进度
└─ favicon.svg     站点图标
```

## 写一篇新文章

打开 `data.js`，在 `POSTS` 数组最前面添加一条：

```js
{
  id: "my-new-post",              // 用作 article.html?id=my-new-post
  title: "文章标题",
  topic: "前端",                  // 前端 / AI / 工程 / 随笔
  date: "2026-12-01",
  dateLabel: "2026.12.01",
  read: 6,                        // 预计阅读分钟数
  tags: ["CSS", "笔记"],
  excerpt: "一句话摘要，会显示在首页卡片上。",
  content: `
    <p>正文第一段。</p>
    <h2>一个小标题</h2>
    <p>正文内容。</p>
  `,
}
```

保存后刷新页面即可，无需重新构建。

## 部署

这是一个纯静态站点，不需要执行构建命令。

### 方式一：GitHub Pages

将本目录作为仓库根目录推到 GitHub，然后在仓库的 **Settings → Pages** 中选择
`Deploy from a branch`，分支选 `main`、目录选 `/ (root)`。适合没有自己服务器的场景。

### 方式二：自有服务器 + GitHub Actions

项目已经包含：

- [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml)：推送 `main` 后通过 rsync 同步到服务器
- [`deploy/nginx.conf.example`](deploy/nginx.conf.example)：Nginx 站点配置示例

在 GitHub 仓库的 **Settings → Secrets and variables → Actions** 中配置
`SSH_HOST`、`SSH_PORT`、`SSH_USER`、`SSH_PRIVATE_KEY`、`DEPLOY_PATH`，并确保服务器上
`DEPLOY_PATH`（例如 `/var/www/ragic/`）已存在且 `SSH_USER` 有写权限。

### 一键更新

修改本地文件后，在本目录运行：

```powershell
powershell -ExecutionPolicy Bypass -File .\deploy.ps1
```

脚本会自动执行 `git add`、`git commit`、`git push`。推送成功后，GitHub Actions 会把最新文件同步到服务器，无需登录服务器操作。

也可以自定义提交说明：

```powershell
powershell -ExecutionPolicy Bypass -File .\deploy.ps1 -Message "post: 新增文章"
```

## 可以继续改的地方

- 联系邮箱目前是 `b12342008080227@163.com`，可在 `index.html` 中替换；对应的深色弹层选项在 `app.js` 的 `CONTACT_EMAIL` 常量里也有一份。
- 首页“写封信”点击后会弹出选择框：QQ 邮箱 App、系统邮箱、复制地址。QQ 邮箱在手机端先尝试 `qqmail://`，1.3 秒内没跳转就回落到 `https://mail.qq.com/`。
- 首页的统计数字和最新文章编号会自动计算；如果新增了新的主题，需要在 `index.html` 的筛选项里补一个按钮。
- 站点没有接入访问统计、评论或后端，保持纯静态。
