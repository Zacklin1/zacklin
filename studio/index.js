(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const views = { login: $("view-login"), list: $("view-list"), edit: $("view-edit") };
  let posts = [];
  let current = null;
  let dirty = false;

  function show(name) {
    Object.entries(views).forEach(([key, element]) => {
      element.classList.toggle("is-active", key === name);
    });
  }

  function toast(message, url) {
    const element = $("toast");
    element.innerHTML = url ? `${message} <a href="${url}" target="_blank" rel="noopener">查看</a>` : message;
    element.classList.add("is-show");
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => element.classList.remove("is-show"), 3200);
  }

  async function api(path, options = {}) {
    const response = await fetch(path, {
      credentials: "same-origin",
      headers: options.body && !(options.body instanceof Blob) ? { "content-type": "application/json" } : undefined,
      ...options,
    });
    let payload = {};
    try {
      payload = await response.json();
    } catch {
      /* 非 JSON 响应 */
    }
    if (!response.ok) {
      const error = new Error(payload.error || `请求失败（${response.status}）`);
      error.status = response.status;
      throw error;
    }
    return payload;
  }

  /* ---------- 登录 ---------- */

  $("login-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = $("login-submit");
    $("login-error").textContent = "";
    button.disabled = true;
    try {
      await api("/api/login", { method: "POST", body: JSON.stringify({ password: $("password").value }) });
      $("password").value = "";
      await enterList();
    } catch (error) {
      $("login-error").textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });

  $("logout").addEventListener("click", async () => {
    await api("/api/logout", { method: "POST" }).catch(() => {});
    show("login");
  });

  /* ---------- 列表 ---------- */

  async function enterList() {
    show("list");
    await refreshPosts();
  }

  async function refreshPosts() {
    try {
      const { posts: list } = await api("/api/posts");
      posts = list;
      renderPosts();
    } catch (error) {
      if (error.status === 401) show("login");
      else toast(error.message);
    }
  }

  function renderPosts() {
    const container = $("post-list");
    $("post-count").textContent = `${posts.length} 篇文章`;
    if (!posts.length) {
      container.innerHTML = '<div class="empty">还没有文章，点右上角写第一篇。</div>';
      return;
    }
    container.innerHTML = posts
      .map(
        (post) => `
        <div class="post-row">
          <button class="post-item" type="button" data-id="${post.id}">
            <span class="post-item__body">
              <span class="post-item__title">${escapeHtml(post.title)}</span>
              <span class="post-item__meta">
                ${escapeHtml(post.date)} · ${escapeHtml(post.topic)}
                ${post.draft ? '<span class="badge badge--draft">草稿</span>' : ""}
              </span>
            </span>
            <span aria-hidden="true">→</span>
          </button>
          <button class="post-del" type="button" data-del="${post.id}" data-title="${escapeHtml(post.title)}" aria-label="删除《${escapeHtml(post.title)}》">删除</button>
        </div>`
      )
      .join("");
  }

  async function deletePost(id, title, button) {
    const ok = window.confirm(`删除《${title}》？\n\n删除后线上立即消失，GitHub 历史里还能找回。`);
    if (!ok) return;

    button.disabled = true;
    button.textContent = "…";
    try {
      await api(`/api/post/${id}`, { method: "DELETE" });
      toast("已删除");
      await refreshPosts();
    } catch (error) {
      toast(error.message);
      button.disabled = false;
      button.textContent = "删除";
    }
  }

  $("post-list").addEventListener("click", (event) => {
    const del = event.target.closest("[data-del]");
    if (del) {
      deletePost(del.dataset.del, del.dataset.title, del);
      return;
    }
    const item = event.target.closest("[data-id]");
    if (item) openPost(item.dataset.id);
  });

  $("new-post").addEventListener("click", () => {
    current = {
      id: "",
      title: "",
      topic: "工程",
      date: new Date().toISOString().slice(0, 10),
      tags: [],
      excerpt: "",
      body: "",
      draft: true,
    };
    fillEditor();
    show("edit");
  });

  /* ---------- 编辑器 ---------- */

  async function openPost(id) {
    try {
      const { post } = await api(`/api/post/${id}`);
      current = post;
      fillEditor();
      show("edit");
    } catch (error) {
      toast(error.message);
    }
  }

  function fillEditor() {
    $("f-title").value = current.title || "";
    $("f-date").value = current.date || "";
    $("f-topic").value = current.topic || "工程";
    $("f-excerpt").value = current.excerpt || "";
    $("f-tags").value = (current.tags || []).join(", ");
    $("f-body").value = current.body || "";
    $("edit-mode").textContent = current.id ? "编辑" : "新文章";
    dirty = false;
  }

  function readEditor() {
    return {
      id: current.id,
      title: $("f-title").value.trim(),
      date: $("f-date").value,
      topic: $("f-topic").value,
      excerpt: $("f-excerpt").value.trim(),
      tags: $("f-tags").value.split(/[,，]/).map((tag) => tag.trim()).filter(Boolean),
      body: $("f-body").value,
    };
  }

  $("view-edit").addEventListener("input", () => {
    dirty = true;
  });

  $("back-to-list").addEventListener("click", async () => {
    if (dirty && !confirm("还没保存，确定离开吗？")) return;
    show("list");
    await refreshPosts();
  });

  document.querySelectorAll("[data-insert]").forEach((button) => {
    button.addEventListener("click", () => insert(button.dataset.insert));
  });

  document.querySelectorAll("[data-block]").forEach((button) => {
    button.addEventListener("click", () => {
      const body = $("f-body");
      const { selectionStart, selectionEnd, value } = body;
      const selected = value.slice(selectionStart, selectionEnd);
      const block =
        button.dataset.block === "code"
          ? "```\n" + (selected || "代码") + "\n```"
          : ":::callout[提示]\n" + (selected || "写点提醒自己的话。") + "\n:::";
      insertBlock(body, selectionStart, selectionEnd, block);
    });
  });

  function insert(text) {
    const body = $("f-body");
    insertBlock(body, body.selectionStart, body.selectionEnd, text);
    body.focus();
  }

  function insertBlock(body, start, end, text) {
    const value = body.value;
    body.value = value.slice(0, start) + text + value.slice(end);
    const caret = start + text.length;
    body.setSelectionRange(caret, caret);
  }

  /* ---------- 图片 ---------- */

  $("upload-image").addEventListener("click", () => $("file-input").click());

  $("file-input").addEventListener("change", async (event) => {
    const file = event.target.files && event.target.files[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      toast("图片不能超过 8MB");
      return;
    }
    toast("上传中…");
    try {
      const { url } = await api("/api/upload", {
        method: "POST",
        headers: { "content-type": "application/octet-stream" },
        body: file,
      });
      insert(`\n![](${url})\n`);
      toast("图片已插入");
    } catch (error) {
      toast(error.message);
    }
  });

  /* ---------- 预览 ---------- */

  $("open-preview").addEventListener("click", async () => {
    const { body } = readEditor();
    try {
      const { html } = await api("/api/preview", { method: "POST", body: JSON.stringify({ body }) });
      $("preview-body").innerHTML =
        `<h1>${escapeHtml($("f-title").value || "未命名")}</h1>` + html;
      $("preview").classList.add("is-open");
      $("preview").setAttribute("aria-hidden", "false");
    } catch (error) {
      toast(error.message);
    }
  });

  $("close-preview").addEventListener("click", () => {
    $("preview").classList.remove("is-open");
    $("preview").setAttribute("aria-hidden", "true");
  });

  /* ---------- 保存 / 发布 ---------- */

  async function save(draft) {
    const payload = readEditor();
    if (!payload.title) return toast("先写个标题");
    if (!payload.body.trim()) return toast("正文还是空的");

    const buttons = [$("save-draft"), $("publish")];
    buttons.forEach((button) => (button.disabled = true));
    try {
      const result = await api("/api/save", {
        method: "POST",
        body: JSON.stringify({ ...payload, draft }),
      });
      current.id = result.id;
      dirty = false;
      $("edit-mode").textContent = "编辑";
      toast(draft ? "草稿已保存" : "已发布", result.url || undefined);
      if (!draft) await refreshPosts();
    } catch (error) {
      toast(error.message);
    } finally {
      buttons.forEach((button) => (button.disabled = false));
    }
  }

  $("save-draft").addEventListener("click", () => save(true));
  $("publish").addEventListener("click", () => {
    if (!confirm("确认发布到线上？")) return;
    save(false);
  });

  function escapeHtml(value) {
    return String(value).replace(/[&<>"]/g, (character) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
    })[character]);
  }

  /* ---------- 启动 ---------- */

  (async function boot() {
    try {
      const { authed } = await api("/api/session");
      if (authed) await enterList();
      else show("login");
    } catch {
      show("login");
    }
  })();

  window.addEventListener("beforeunload", (event) => {
    if (dirty && views.edit.classList.contains("is-active")) {
      event.preventDefault();
      event.returnValue = "";
    }
  });
})();
