(function () {
  "use strict";

  var $ = function (id) { return document.getElementById(id); };

  var schema = null;        // { groups, defaults, copy }
  var values = {};          // 当前编辑中的值
  var dirty = false;
  var busy = false;
  var toastTimer = null;

  /* ---------- 小工具 ---------- */

  function toast(message, muted) {
    var element = $("toast");
    element.innerHTML = muted ? message : message;
    element.style.background = muted ? "var(--ink-soft)" : "";
    element.classList.add("is-show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { element.classList.remove("is-show"); }, 3600);
  }

  function setDirty(next) {
    dirty = next;
    document.title = (next ? "● " : "") + "页面文案 — Ragic";
  }

  function friendly(status, data) {
    if (status === 401) return "登录已过期，请重新登录";
    if (status === 429) return "尝试次数太多，等 10 分钟再试";
    if (data && data.errors && data.errors.length) return data.errors.join("；");
    return (data && data.error) || "请求失败（" + status + "）";
  }

  function api(path, options) {
    var settings = options || {};
    var init = {
      method: settings.method || "GET",
      credentials: "same-origin",
      cache: "no-store",
      headers: {}
    };
    if (settings.body !== undefined) {
      init.headers["content-type"] = "application/json";
      init.body = JSON.stringify(settings.body);
    }

    return fetch(path, init).then(function (response) {
      return response.text().then(function (text) {
        var data = null;
        try { data = text ? JSON.parse(text) : null; } catch (error) { data = null; }
        if (!response.ok) {
          var error = new Error(friendly(response.status, data));
          error.status = response.status;
          error.data = data;
          throw error;
        }
        return data;
      });
    });
  }

  function autosize(element) {
    element.style.height = "auto";
    element.style.height = element.scrollHeight + "px";
  }

  /* ---------- 登录 ---------- */

  function showLogin() {
    $("login-view").hidden = false;
    $("editor-view").hidden = true;
    $("bar").hidden = true;
    $("signout").hidden = true;
    setTimeout(function () { $("password").focus(); }, 50);
  }

  $("login-form").addEventListener("submit", function (event) {
    event.preventDefault();
    var button = $("login-submit");
    if (busy) return;
    busy = true;
    button.disabled = true;
    button.textContent = "正在登录…";
    $("login-error").textContent = "";

    api("/api/login", { method: "POST", body: { password: $("password").value } })
      .then(function () {
        $("password").value = "";
        return loadEditor();
      })
      .catch(function (error) {
        $("login-error").textContent = error.message;
      })
      .then(function () {
        busy = false;
        button.disabled = false;
        button.textContent = "进入";
      });
  });

  /* ---------- 载入与渲染 ---------- */

  function makeField(field) {
    var wrap = document.createElement("label");
    wrap.className = "field";
    wrap.dataset.key = field.key;

    var head = document.createElement("div");
    head.className = "field-head";
    var label = document.createElement("span");
    label.textContent = field.label;
    var count = document.createElement("span");
    count.className = "count";
    head.appendChild(label);
    head.appendChild(count);
    wrap.appendChild(head);

    var control;
    if (field.multiline) {
      control = document.createElement("textarea");
      control.className = "textarea";
      control.rows = 2;
    } else {
      control = document.createElement("input");
      control.className = "input";
      control.type = "text";
      control.autocomplete = "off";
      control.spellcheck = false;
    }
    control.value = values[field.key] || "";
    control.addEventListener("input", function () {
      values[field.key] = control.value;
      setDirty(true);
      updateCount(field, count, control.value);
      if (field.multiline) autosize(control);
    });
    wrap.appendChild(control);

    if (field.hint) {
      var hint = document.createElement("p");
      hint.className = "hint";
      hint.textContent = field.hint;
      wrap.appendChild(hint);
    }

    updateCount(field, count, control.value);
    if (field.multiline) setTimeout(function () { autosize(control); }, 0);

    // 当前值和默认值不同时，给一个一键恢复默认的小按钮
    if (schema.defaults && values[field.key] !== schema.defaults[field.key]) {
      var reset = document.createElement("button");
      reset.type = "button";
      reset.className = "use-default";
      reset.textContent = "恢复默认";
      reset.addEventListener("click", function () {
        values[field.key] = schema.defaults[field.key];
        control.value = values[field.key];
        updateCount(field, count, control.value);
        if (field.multiline) autosize(control);
        setDirty(true);
        reset.hidden = true;
      });
      head.appendChild(reset);
      control.addEventListener("input", function () {
        reset.hidden = values[field.key] === schema.defaults[field.key];
      });
    }

    return wrap;
  }

  function updateCount(field, element, value) {
    var length = String(value || "").length;
    element.textContent = length + " / " + field.max;
    element.classList.toggle("over", length > field.max);
  }

  function render() {
    var fields = $("fields");
    fields.innerHTML = "";

    schema.groups.forEach(function (group) {
      var section = document.createElement("section");
      section.className = "group";

      var title = document.createElement("div");
      title.className = "group-title";
      var strong = document.createElement("strong");
      strong.textContent = group.title;
      title.appendChild(strong);
      if (group.note) {
        var note = document.createElement("span");
        note.textContent = group.note;
        title.appendChild(note);
      }
      section.appendChild(title);

      group.fields.forEach(function (field) {
        section.appendChild(makeField(field));
      });
      fields.appendChild(section);
    });
  }

  function loadEditor() {
    return api("/api/copy").then(function (data) {
      schema = data;
      values = {};
      Object.keys(data.defaults || {}).forEach(function (key) {
        values[key] = (data.copy && data.copy[key] !== undefined) ? data.copy[key] : data.defaults[key];
      });

      $("login-view").hidden = true;
      $("editor-view").hidden = false;
      $("bar").hidden = false;
      $("signout").hidden = false;
      $("status").textContent = "共 " + Object.keys(values).length + " 项文字，改完保存即刻生效。";
      $("done").hidden = true;
      render();
      setDirty(false);
    });
  }

  /* ---------- 保存 ---------- */

  function save() {
    if (busy) return;
    var button = $("submit");
    busy = true;
    button.disabled = true;
    button.textContent = "正在发布…";

    api("/api/copy", { method: "POST", body: { copy: values } })
      .then(function (result) {
        $("done").hidden = false;
        $("done-text").textContent = result.pushed
          ? "线上已更新，同时提交到了 GitHub。"
          : "线上已更新。";
        setDirty(false);
        toast("已生效，刷新首页就能看到");
      })
      .catch(function (error) {
        toast(error.message);
      })
      .then(function () {
        busy = false;
        button.disabled = false;
        button.textContent = "保存并生效";
      });
  }

  $("submit").addEventListener("click", save);

  $("reload").addEventListener("click", function () {
    if (dirty && !window.confirm("有还没保存的修改，确定重新载入吗？")) return;
    loadEditor().catch(function (error) { toast(error.message); });
  });

  $("signout").addEventListener("click", function () {
    api("/api/logout", { method: "POST" })
      .catch(function () {})
      .then(function () {
        setDirty(false);
        showLogin();
      });
  });

  window.addEventListener("beforeunload", function (event) {
    if (!dirty) return;
    event.preventDefault();
    event.returnValue = "";
  });

  /* ---------- 启动 ---------- */

  api("/api/session")
    .then(function (data) {
      if (data && data.authed) return loadEditor();
      showLogin();
    })
    .catch(function () {
      showLogin();
      $("login-error").textContent = "连不上后台服务，确认服务在运行。";
    });
})();