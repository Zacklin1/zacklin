(function () {
  "use strict";

  var REPO = "Zacklin1/zacklin";
  var FILE = "content/site.json";
  var BRANCH = "main";
  var TOKEN_KEY = "ragic.gh_token";
  // 两个入口：直连 GitHub（需要 CSP 放行），或站点的同源代理 /gh/（CSP 只允许同源时用）
  var API_BASES = ["https://api.github.com", "/gh"];
  var apiBase = 0;

  var $ = function (id) { return document.getElementById(id); };
  var schema = null;       // { groups, defaults }
  var sha = "";            // 当前文件 sha
  var token = "";
  var dirty = false;
  var busy = false;
  var toastTimer = null;

  // 脚本只要跑起来，就先撤掉「脚本没运行」的提示
  if ($("js-warn")) $("js-warn").hidden = true;

  /* ---------- 小工具 ---------- */

  function toast(message) {
    var element = $("toast");
    element.textContent = message;
    element.classList.add("is-show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { element.classList.remove("is-show"); }, 3600);
  }

  function encodeBase64(text) {
    var bytes = new TextEncoder().encode(text);
    var binary = "";
    for (var i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
    return btoa(binary);
  }

  function decodeBase64(value) {
    var binary = atob(String(value || "").replace(/\s+/g, ""));
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function parseOverrides(fileContent) {
    try {
      var parsed = JSON.parse(decodeBase64(fileContent));
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch (error) {
      return {};
    }
  }

  function friendly(status, data) {
    if (status === 401) return "令牌无效或已过期，请重新填一个";
    if (status === 403) return "令牌没有权限，需要这个仓库的 Contents 读写权限";
    if (status === 404) return "找不到仓库或文件，令牌可能看不到这个仓库";
    if (status === 409 || status === 422) return "仓库刚被改过，请点「重新载入」再提交";
    return (data && data.message) || "请求失败（" + status + "）";
  }

  function gh(path, options) {
    var settings = options || {};
    var headers = { accept: "application/vnd.github+json" };
    if (token) headers.authorization = "Bearer " + token;
    if (settings.body) headers["content-type"] = "application/json";

    return fetch(API_BASES[apiBase] + path, {
      method: settings.method || "GET",
      headers: headers,
      body: settings.body,
      cache: "no-store"
    }).then(function (response) {
      var type = response.headers.get("content-type") || "";
      return response.text().then(function (text) {
        var data = null;
        try {
          data = text ? JSON.parse(text) : null;
        } catch (error) {
          data = null;
        }

        if (!response.ok) {
          // 代理没配好时 /gh/ 会返回站点的 404 HTML，这时换下一个入口
          var proxyMissing = response.status === 404 && type.indexOf("json") === -1;
          if (proxyMissing) {
            if (apiBase + 1 < API_BASES.length) {
              apiBase += 1;
              return gh(path, settings);
            }
            throw new Error(
              "服务器的 /gh 代理还没配置。按说明在 nginx 加 location /gh/，或在 CSP 里放行 api.github.com。"
            );
          }

          var error = new Error(friendly(response.status, data));
          error.status = response.status;
          throw error;
        }
        return data;
      });
    }).catch(function (error) {
      if (error && error.status) throw error;
      // 网络层失败（含被 CSP 拦截）：换下一个入口再试一次
      if (apiBase + 1 < API_BASES.length) {
        apiBase += 1;
        return gh(path, settings);
      }
      throw new Error(cspBlocked || "连不上 GitHub，检查一下网络再试");
    });
  }

  /* ---------- 页面状态 ---------- */

  function show(name) {
    $("setup").hidden = name !== "setup";
    $("editor").hidden = name !== "editor";
    $("bar").hidden = name !== "editor";
    $("signout").hidden = name !== "editor";
  }


  /* ---------- 字段说明 ---------- */

  function loadSchema() {
    // 正常情况：字段说明已经由构建内嵌在页面里，不需要任何网络请求
    var embedded = $("copy-schema");
    var raw = embedded ? embedded.textContent.trim() : "";
    if (raw && raw.charAt(0) === "{") {
      try {
        var parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.groups)) return Promise.resolve(parsed);
      } catch (error) {
        /* 解析失败就退回下面的网络兜底 */
      }
    }

    // 兜底：直接双击打开仓库里的 studio/edit.html（没走构建）时
    var candidates = ["/copy.json", "copy.json", "../copy.json"];
    var stamp = "?v=" + Date.now();
    return candidates.reduce(function (promise, url) {
      return promise.then(function (found) {
        if (found) return found;
        return fetch(url + stamp, { cache: "no-store" })
          .then(function (response) { return response.ok ? response.json() : null; })
          .then(function (json) {
            return json && Array.isArray(json.groups) ? json : null;
          })
          .catch(function () { return null; });
      });
    }, Promise.resolve(null));
  }

  /* ---------- 渲染 ---------- */

  function render(values) {
    var container = $("fields");
    container.innerHTML = "";

    schema.groups.forEach(function (group) {
      var section = document.createElement("section");
      section.className = "group";

      var head = document.createElement("div");
      head.className = "group-title";
      var title = document.createElement("strong");
      title.textContent = group.title;
      head.appendChild(title);
      section.appendChild(head);

      if (group.note) {
        var note = document.createElement("p");
        note.className = "hint";
        note.textContent = group.note;
        note.style.margin = "0 0 12px";
        section.appendChild(note);
      }

      group.fields.forEach(function (field) {
        var label = document.createElement("label");
        label.className = "field";

        var caption = document.createElement("span");
        caption.textContent = field.label;
        label.appendChild(caption);

        var control;
        if (field.multiline) {
          control = document.createElement("textarea");
          control.rows = 2;
          control.className = "textarea";
        } else {
          control = document.createElement("input");
          control.type = "text";
          control.className = "input";
        }
        control.value = values[field.key] || "";
        control.maxLength = field.max;
        control.dataset.key = field.key;
        control.dataset.max = String(field.max);
        control.dataset.label = field.label;
        label.appendChild(control);

        if (field.hint) {
          var hint = document.createElement("p");
          hint.className = "hint";
          hint.textContent = field.hint;
          label.appendChild(hint);
        }

        section.appendChild(label);
      });

      container.appendChild(section);
    });

    container.querySelectorAll("textarea[data-key]").forEach(autosize);
    dirty = false;
    updateSubmit();
  }

  function autosize(field) {
    field.style.height = "auto";
    field.style.height = field.scrollHeight + 2 + "px";
  }

  function collect() {
    var values = {};
    $("fields").querySelectorAll("[data-key]").forEach(function (field) {
      values[field.dataset.key] = field.value;
    });
    return values;
  }

  function validate(values) {
    var fields = [];
    schema.groups.forEach(function (group) {
      group.fields.forEach(function (field) { fields.push(field); });
    });

    for (var i = 0; i < fields.length; i += 1) {
      var field = fields[i];
      var value = String(values[field.key] || "").replace(/\r\n?/g, "\n").trim();
      if (!value) return "「" + field.label + "」不能为空";
      if (value.length > field.max) return "「" + field.label + "」最多 " + field.max + " 个字";
      if (field.key === "contact.email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
        return "邮箱地址格式不对";
      }
    }
    return "";
  }

  function updateSubmit() {
    var button = $("submit");
    button.textContent = dirty ? "提交修改 ●" : "提交修改";
  }

  /* ---------- 读取与保存 ---------- */

  function readFile() {
    return gh("/repos/" + REPO + "/contents/" + FILE + "?ref=" + BRANCH)
      .then(function (file) {
        sha = file.sha || "";
        return parseOverrides(file.content);
      });
  }

  function readFileOrEmpty() {
    return readFile().catch(function (error) {
      if (error.status !== 404) throw error;
      sha = "";
      return {};
    });
  }

  function enterEditor(overrides) {
    var values = {};
    Object.keys(schema.defaults).forEach(function (key) {
      values[key] = schema.defaults[key];
    });
    Object.keys(overrides).forEach(function (key) {
      if (key in values && typeof overrides[key] === "string") values[key] = overrides[key];
    });
    $("done").hidden = true;
    render(values);
    show("editor");
  }

  function connect() {
    var value = $("token").value.trim();
    if (!value) {
      $("setup-error").textContent = "先粘贴令牌";
      return;
    }

    var button = $("connect");
    button.disabled = true;
    button.textContent = "连接中…";
    $("setup-error").textContent = "";

    schemaPromise
      .then(function (loaded) {
        if (!loaded) throw new Error("页面还没准备好，刷新一下");
        token = value;
        return gh("/user");
      })
      .then(function (user) {
        var saved = saveToken(token);
        $("who").textContent = "已连接 GitHub：" + user.login;
        return readFileOrEmpty().then(function (overrides) {
          $("token").value = "";
          enterEditor(overrides);
          if (!saved) toast("浏览器不让保存令牌：这次能用，下次打开要重新粘贴");
        });
      })
      .catch(function (error) {
        token = "";
        $("setup-error").textContent = error.message;
        show("setup");
      })
      .then(function () {
        button.disabled = false;
        button.textContent = "连接";
      });
  }

  function reload() {
    if (!token) return;
    if (dirty && !confirm("放弃这次修改，重新载入？")) return;
    $("done").hidden = true;
    $("reload").disabled = true;
    readFile()
      .then(function (overrides) { enterEditor(overrides); toast("已重新载入"); })
      .catch(function (error) {
        if (error.status === 401) {
          token = "";
          forgetToken();
          $("setup-error").textContent = error.message;
          show("setup");
          return;
        }
        toast(error.message);
      })
      .then(function () { $("reload").disabled = false; });
  }

  function submit() {
    if (busy) return;

    var values = collect();
    var problem = validate(values);
    if (problem) {
      toast(problem);
      return;
    }

    var overrides = {};
    Object.keys(values).forEach(function (key) {
      var value = values[key].replace(/\r\n?/g, "\n").trim();
      if (value !== schema.defaults[key]) overrides[key] = value;
    });

    busy = true;
    var button = $("submit");
    button.disabled = true;
    button.textContent = "提交中…";

    var body = {
      message: "content: 更新页面文案（手机）",
      content: encodeBase64(JSON.stringify(overrides, null, 2) + "\n"),
      branch: BRANCH
    };
    if (sha) body.sha = sha;

    gh("/repos/" + REPO + "/contents/" + FILE, {
      method: "PUT",
      body: JSON.stringify(body)
    })
      .then(function (result) {
        sha = (result.content && result.content.sha) || sha;
        dirty = false;
        updateSubmit();
        $("done").hidden = false;
        $("done-text").textContent = "正在等 GitHub 构建，约 1 分钟后网站更新。";
        toast("已提交");
        window.scrollTo({ top: 0, behavior: "smooth" });
      })
      .catch(function (error) {
        if (error.status === 401) {
          token = "";
          forgetToken();
          $("setup-error").textContent = error.message;
          show("setup");
          return;
        }
        toast(error.message);
      })
      .then(function () {
        busy = false;
        button.disabled = false;
        updateSubmit();
      });
  }

  /* ---------- 事件 ---------- */

  $("connect").addEventListener("click", connect);
  $("token").addEventListener("keydown", function (event) {
    if (event.key === "Enter") connect();
  });

  $("signout").addEventListener("click", function () {
    if (!confirm("清除这台手机上保存的令牌？")) return;
    forgetToken();
    token = "";
    sha = "";
    $("who").textContent = "";
    show("setup");
  });

  $("fields").addEventListener("input", function (event) {
    var field = event.target.closest("[data-key]");
    if (!field) return;
    dirty = true;
    updateSubmit();
    if (field.tagName === "TEXTAREA") autosize(field);
  });

  $("reload").addEventListener("click", reload);
  $("submit").addEventListener("click", submit);

  window.addEventListener("beforeunload", function (event) {
    if (dirty) {
      event.preventDefault();
      event.returnValue = "";
    }
  });

  /* ---------- 启动 ---------- */

  var VERSION = "2026-12-06.3";
  var schemaPromise = null;

  function readToken() {
    try {
      return window.localStorage.getItem(TOKEN_KEY) || "";
    } catch (error) {
      return "";
    }
  }

  function saveToken(value) {
    try {
      window.localStorage.setItem(TOKEN_KEY, value);
      return true;
    } catch (error) {
      return false;
    }
  }

  function forgetToken() {
    try {
      window.localStorage.removeItem(TOKEN_KEY);
    } catch (error) {
      /* 浏览器禁用存储时忽略 */
    }
  }

  function reportError(message) {
    if (!$("editor").hidden) {
      toast(message);
      return;
    }
    $("setup-error").textContent = message;
    show("setup");
  }

  function resume() {
    gh("/user")
      .then(function (user) {
        $("who").textContent = "已连接 GitHub：" + user.login;
        return readFileOrEmpty();
      })
      .then(function (overrides) { enterEditor(overrides); })
      .catch(function (error) {
        if (error.status === 401) {
          token = "";
          forgetToken();
          $("setup-error").textContent = error.message;
          show("setup");
          return;
        }
        reportError(error.message);
      });
  }

  function start() {
    $("version").textContent = "页面版本 " + VERSION + " · " + String(navigator.userAgent).slice(0, 120);
    token = readToken();

    var inWeChat = /MicroMessenger|QQ\//i.test(navigator.userAgent);
    var wechatHint = "你像是在微信 / QQ 里打开的：点右上角 ⋯ → 在浏览器中打开，令牌和跳转才正常。";
    if (inWeChat) $("boot-hint").textContent = wechatHint;

    if (typeof window.fetch !== "function") {
      $("boot-hint").textContent = "";
      $("setup-error").textContent = "这个浏览器太旧（不支持 fetch）。请用最新版 Chrome 或 Safari 打开。";
      return;
    }

    schemaPromise = loadSchema()
      .then(function (loaded) {
        if (!loaded) {
          $("boot-hint").textContent = "";
          $("setup-error").textContent =
            "字段说明没有加载出来：站点资源还没部署好，或者脚本被拦截了。刷新一次，还不行就换个浏览器。";
          return null;
        }
        schema = loaded;
        $("boot-hint").textContent = inWeChat
          ? wechatHint
          : "共 " + loaded.groups.reduce(function (sum, group) { return sum + group.fields.length; }, 0) +
            " 项文案。令牌只保存在这台手机的浏览器里。";
        $("connect").disabled = false;
        $("connect").textContent = "连接";
        return loaded;
      })
      .catch(function (error) {
        $("boot-hint").textContent = "";
        $("setup-error").textContent = "加载失败：" + ((error && error.message) || error);
        return null;
      });

    schemaPromise.then(function (loaded) {
      if (!loaded) return;
      if (!token) {
        show("setup");
        return;
      }
      resume();
    });
  }

  window.addEventListener("error", function (event) {
    reportError("页面出错了：" + (event.message || "未知错误") + "（" + VERSION + "）");
  });

  // 如果服务器的 CSP 不让访问 GitHub API，先记下来；只有连 /gh 代理也不可用时才会显示
  var cspBlocked = "";
  document.addEventListener("securitypolicyviolation", function (event) {
    if ((event.blockedURI || "").indexOf("api.github.com") !== -1) {
      cspBlocked =
        "网站的 CSP 不允许直接访问 api.github.com，服务器上的 /gh 代理也没配置好。二选一：在 CSP 的 connect-src 里加 https://api.github.com，或者按说明在 nginx 加 /gh 反向代理。";
    }
  }, true);

  window.addEventListener("unhandledrejection", function (event) {
    var reason = event.reason;
    reportError("页面出错了：" + ((reason && reason.message) || reason || "未知错误") + "（" + VERSION + "）");
  });


  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
})();
