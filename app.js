/* Ragic — shared behaviour for the home page and article pages. */

(function () {
  "use strict";

  const TOPIC_CLASS = {
    前端: "frontend",
    AI: "ai",
    工程: "engineering",
    随笔: "notes",
  };

  const pad = (value) => String(value).padStart(2, "0");

  const setYear = () => {
    const year = document.getElementById("year");
    if (year) year.textContent = String(new Date().getFullYear());
  };

  /* ---------------------------------------------------------
     Site copy（页面文案，可在手机后台修改）
     --------------------------------------------------------- */

  const DEFAULT_CONTACT_EMAIL = "b12342008080227@163.com";
  let contactEmail = DEFAULT_CONTACT_EMAIL;

  const escapeHtml = (value) =>
    String(value).replace(/[&<>"']/g, (character) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    })[character]);

  /** 只认三种轻标记：换行、**粗体**、==高亮==，其余一律转义。 */
  function renderCopy(text) {
    return escapeHtml(text)
      .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
      .replace(/==([^=\n]+)==/g, '<span class="highlight">$1</span>')
      .replace(/\n/g, "<br>");
  }

  function applySiteCopy() {
    const copy = typeof SITE_COPY === "object" && SITE_COPY ? SITE_COPY : {};

    document.querySelectorAll("[data-copy]").forEach((element) => {
      const value = copy[element.dataset.copy];
      if (typeof value === "string" && value.trim()) {
        element.innerHTML = renderCopy(value);
      }
    });

    document.querySelectorAll("[data-copy-placeholder]").forEach((element) => {
      const value = copy[element.dataset.copyPlaceholder];
      if (typeof value === "string" && value) element.placeholder = value;
    });

    // 备案号这类“有值才显示、并且要带固定外链”的字段
    document.querySelectorAll("[data-copy-href]").forEach((element) => {
      const value = copy[element.dataset.copy];
      const hasValue = typeof value === "string" && value.trim() !== "";
      if (hasValue) element.href = element.dataset.copyHref;
      element.hidden = !hasValue;
    });

    const email = copy["contact.email"];
    if (typeof email === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      contactEmail = email;
      document.querySelectorAll("[data-copy-email]").forEach((element) => {
        if (element.tagName === "A") {
          const subject = element.dataset.copyEmailSubject;
          element.href = subject
            ? `mailto:${email}?subject=${encodeURIComponent(subject)}`
            : `mailto:${email}`;
        } else {
          element.textContent = email;
        }
      });
    }

    if (document.body.dataset.page !== "home") return;

    const title = copy["meta.title"];
    if (typeof title === "string" && title.trim()) document.title = title.trim();

    const description = document.querySelector('meta[name="description"]');
    const summary = copy["meta.description"];
    if (description && typeof summary === "string" && summary.trim()) {
      description.content = summary.trim();
    }
  }

  /* ---------------------------------------------------------
     Home
     --------------------------------------------------------- */

  function initHome() {
    if (typeof POSTS === "undefined" || !POSTS.length) return;

    const latest = POSTS[0];
    const latestCard = document.getElementById("latest-card");
    const latestNumber = document.getElementById("latest-number");
    const latestMeta = document.getElementById("latest-meta");
    const latestTitle = document.getElementById("latest-title");
    const latestExcerpt = document.getElementById("latest-excerpt");
    const latestDate = document.getElementById("latest-date");
    const statPosts = document.getElementById("stat-posts");
    const statTopics = document.getElementById("stat-topics");

    if (statPosts) statPosts.textContent = pad(POSTS.length);
    if (statTopics) {
      statTopics.textContent = pad(new Set(POSTS.map((post) => post.topic)).size);
    }

    if (latestCard) {
      latestCard.href = `article.html?id=${encodeURIComponent(latest.id)}`;
      latestNumber.textContent = String(POSTS.length).padStart(3, "0");
      latestMeta.textContent = `${latest.topic} · ${latest.read} 分钟阅读`;
      latestTitle.textContent = latest.title;
      latestExcerpt.textContent = latest.excerpt;
      latestDate.textContent = latest.dateLabel;
    }

    const grid = document.getElementById("post-grid");
    const chips = document.getElementById("filter-chips");
    const search = document.getElementById("post-search");
    const count = document.getElementById("post-count");
    const empty = document.getElementById("empty-state");
    const reset = document.getElementById("reset-filters");

    if (!grid || !chips || !search) return;

    let activeTopic = "全部";
    let query = "";

    const cardTemplate = (post, displayIndex) => {
      const index = POSTS.indexOf(post);
      const topicClass = TOPIC_CLASS[post.topic] || "engineering";
      const href = `article.html?id=${encodeURIComponent(post.id)}`;

      return `
        <article class="post-card" style="--i:${displayIndex}">
          <a class="post-card__link" href="${href}">
            <span class="post-card__top">
              <span class="tag tag--${topicClass}">${post.topic}</span>
              <span class="post-card__number">${pad(index + 1)}</span>
            </span>
            <h3>${post.title}</h3>
            <span class="post-card__excerpt">${post.excerpt}</span>
            <span class="post-card__foot">
              <span class="post-card__meta">
                <time datetime="${post.date}">${post.dateLabel}</time>
                <i aria-hidden="true"></i>
                <span>${post.read} 分钟</span>
              </span>
              <span class="post-card__arrow" aria-hidden="true">↗</span>
            </span>
          </a>
        </article>
      `;
    };

    const applyFilters = () => {
      const normalizedQuery = query.trim().toLowerCase();

      const filtered = POSTS.filter((post) => {
        const matchesTopic =
          activeTopic === "全部" || post.topic === activeTopic;
        const haystack = [post.title, post.excerpt, post.topic, ...post.tags]
          .join(" ")
          .toLowerCase();
        return matchesTopic && haystack.includes(normalizedQuery);
      });

      grid.classList.toggle("is-animated", !grid.dataset.rendered);
      grid.innerHTML = filtered
        .map((post, index) => cardTemplate(post, index))
        .join("");
      grid.hidden = filtered.length === 0;
      grid.dataset.rendered = "true";

      if (empty) empty.hidden = filtered.length !== 0;
      if (count) {
        count.textContent = `${filtered.length} 篇文章`;
      }
    };

    chips.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-filter]");
      if (!button) return;

      activeTopic = button.dataset.filter;
      chips.querySelectorAll(".filter-chip").forEach((chip) => {
        const isActive = chip === button;
        chip.classList.toggle("is-active", isActive);
        chip.setAttribute("aria-pressed", String(isActive));
      });
      applyFilters();
    });

    search.addEventListener("input", () => {
      query = search.value;
      applyFilters();
    });

    if (reset) {
      reset.addEventListener("click", () => {
        query = "";
        activeTopic = "全部";
        search.value = "";
        chips.querySelectorAll(".filter-chip").forEach((chip) => {
          const isActive = chip.dataset.filter === "全部";
          chip.classList.toggle("is-active", isActive);
          chip.setAttribute("aria-pressed", String(isActive));
        });
        applyFilters();
        search.focus();
      });
    }

    applyFilters();
  }

  /* ---------------------------------------------------------
     Article
     --------------------------------------------------------- */

  function initArticle() {
    if (typeof POSTS === "undefined" || !POSTS.length) return;

    const params = new URLSearchParams(window.location.search);
    const requestedId = params.get("id");
    const post = requestedId
      ? POSTS.find((item) => item.id === requestedId)
      : POSTS[0];

    if (!post) {
      renderNotFound();
      return;
    }

    const topic = document.getElementById("article-topic");
    const date = document.getElementById("article-date");
    const read = document.getElementById("article-read");
    const title = document.getElementById("article-title");
    const excerpt = document.getElementById("article-excerpt");
    const bylineDate = document.getElementById("article-byline-date");
    const body = document.getElementById("article-body");

    document.title = `${post.title} — Ragic`;
    const metaDescription = document.querySelector('meta[name="description"]');
    if (metaDescription) metaDescription.content = post.excerpt;

    topic.textContent = post.topic;
    topic.className = `tag tag--${TOPIC_CLASS[post.topic] || "engineering"}`;
    date.textContent = post.dateLabel;
    date.dateTime = post.date;
    read.textContent = `${post.read} 分钟阅读`;
    title.textContent = post.title;
    excerpt.textContent = post.excerpt;
    bylineDate.textContent = `写于 ${formatChineseDate(post.date)}`;
    body.innerHTML = post.content;

    buildTableOfContents();
    setupReadingProgress();
    setupCopyLink();
    setupNextPost(post);
  }

  function formatChineseDate(isoDate) {
    const date = new Date(`${isoDate}T00:00:00`);
    if (Number.isNaN(date.getTime())) return isoDate;
    return `${date.getFullYear()} 年 ${date.getMonth() + 1} 月 ${date.getDate()} 日`;
  }

  function buildTableOfContents() {
    const body = document.getElementById("article-body");
    const toc = document.getElementById("toc");
    const aside = document.querySelector(".article-aside");
    if (!body || !toc) return;

    const headings = Array.from(body.querySelectorAll("h2"));
    if (!headings.length) {
      if (aside) aside.hidden = true;
      return;
    }

    headings.forEach((heading, index) => {
      if (!heading.id) heading.id = `section-${index + 1}`;

      const link = document.createElement("a");
      link.href = `#${heading.id}`;
      link.textContent = heading.textContent;
      link.dataset.target = heading.id;
      toc.appendChild(link);
    });

    const links = Array.from(toc.querySelectorAll("a"));

    const activate = (id) => {
      links.forEach((link) => {
        link.classList.toggle("is-active", link.dataset.target === id);
      });
    };

    activate(headings[0].id);

    if (!("IntersectionObserver" in window)) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);

        if (visible.length) activate(visible[0].target.id);
      },
      { rootMargin: "-110px 0px -68% 0px", threshold: 0 }
    );

    headings.forEach((heading) => observer.observe(heading));
  }

  function setupReadingProgress() {
    const bar = document.getElementById("reading-progress-bar");
    if (!bar) return;

    let ticking = false;

    const update = () => {
      const scrollable =
        document.documentElement.scrollHeight - window.innerHeight;
      const progress =
        scrollable > 0 ? Math.min(Math.max(window.scrollY / scrollable, 0), 1) : 0;
      bar.style.width = `${progress * 100}%`;
      ticking = false;
    };

    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(update);
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", update);
    update();
  }

  function setupCopyLink() {
    const button = document.getElementById("copy-link");
    if (!button) return;

    const label = button.querySelector("span");
    let resetTimer;

    button.addEventListener("click", async () => {
      const url = window.location.href;
      let copied = false;

      try {
        await navigator.clipboard.writeText(url);
        copied = true;
      } catch {
        copied = legacyCopy(url);
      }

      if (label) {
        label.textContent = copied ? "链接已复制" : "复制失败";
      }
      button.classList.toggle("is-copied", copied);

      window.clearTimeout(resetTimer);
      resetTimer = window.setTimeout(() => {
        if (label) label.textContent = "复制链接";
        button.classList.remove("is-copied");
      }, 1800);
    });
  }

  function legacyCopy(text) {
    const field = document.createElement("textarea");
    field.value = text;
    field.setAttribute("readonly", "");
    field.style.position = "fixed";
    field.style.opacity = "0";
    document.body.appendChild(field);
    field.select();

    let copied = false;
    try {
      copied = document.execCommand("copy");
    } catch {
      copied = false;
    }

    field.remove();
    return copied;
  }

  function setupNextPost(currentPost) {
    const link = document.getElementById("next-post");
    const meta = document.getElementById("next-post-meta");
    const title = document.getElementById("next-post-title");
    if (!link || !meta || !title) return;

    const currentIndex = POSTS.indexOf(currentPost);
    const nextPost = POSTS[(currentIndex + 1) % POSTS.length];

    link.href = `article.html?id=${encodeURIComponent(nextPost.id)}`;
    meta.textContent = `${nextPost.topic} · ${nextPost.read} 分钟阅读`;
    title.textContent = nextPost.title;
  }

  /* ---------------------------------------------------------
     Contact chooser (首页“写封信”)
     --------------------------------------------------------- */

  const QQ_MAIL_WEB = "https://mail.qq.com/";

  function openQqMail() {
    const isMobile = /Android|iPhone|iPad|iPod|HarmonyOS/i.test(
      navigator.userAgent
    );

    if (!isMobile) {
      window.open(QQ_MAIL_WEB, "_blank", "noopener");
      return;
    }

    // 手机上先尝试打开 QQ 邮箱 App，未安装时回落到网页版。
    let leftPage = false;
    const markLeft = () => {
      if (document.hidden) leftPage = true;
    };
    document.addEventListener("visibilitychange", markLeft);

    window.setTimeout(() => {
      document.removeEventListener("visibilitychange", markLeft);
      if (!leftPage && !document.hidden) {
        window.location.href = QQ_MAIL_WEB;
      }
    }, 1300);

    window.location.href = "qqmail://";
  }

  function setupContact() {
    const trigger = document.getElementById("contact-button");
    const sheet = document.getElementById("contact-sheet");
    if (!trigger || !sheet || typeof sheet.showModal !== "function") return;

    const closeButton = document.getElementById("contact-sheet-close");
    const copyLabel = document.getElementById("contact-copy-label");
    let copyTimer;

    const openSheet = (event) => {
      event.preventDefault();
      sheet.showModal();
    };

    trigger.addEventListener("click", openSheet);

    // 侧边导航里的「写信」复用同一个面板
    document.querySelectorAll("[data-open-contact]").forEach((element) => {
      element.addEventListener("click", openSheet);
    });

    if (closeButton) {
      closeButton.addEventListener("click", () => sheet.close());
    }

    // 点击遮罩关闭
    sheet.addEventListener("click", (event) => {
      if (event.target === sheet) sheet.close();
    });

    sheet.querySelectorAll("[data-contact-action]").forEach((option) => {
      option.addEventListener("click", async () => {
        const action = option.dataset.contactAction;

        if (action === "qqmail") {
          sheet.close();
          openQqMail();
          return;
        }

        if (action === "mail") {
          sheet.close();
          return;
        }

        if (action === "copy") {
          let copied = false;
          try {
            await navigator.clipboard.writeText(contactEmail);
            copied = true;
          } catch {
            copied = legacyCopy(contactEmail);
          }

          if (copyLabel) {
            copyLabel.textContent = copied ? "已复制到剪贴板" : "复制失败，请长按地址";
          }
          window.clearTimeout(copyTimer);
          copyTimer = window.setTimeout(() => {
            if (copyLabel) copyLabel.textContent = "复制邮箱地址";
          }, 2000);
        }
      });
    });
  }

  function renderNotFound() {
    const shell = document.querySelector(".article-shell");
    if (!shell) return;

    document.title = "没有找到这篇文章 — Ragic";
    shell.innerHTML = `
      <div class="not-found">
        <span aria-hidden="true">404</span>
        <h1>这篇文章不存在</h1>
        <p>它可能被移动过，或者链接里藏了一个错字。</p>
        <a class="button button--primary" href="index.html#articles">回到文章列表</a>
      </div>
    `;
  }

  /* ---------------------------------------------------------
     Welcome（进入首页前的问候，同一会话只出现一次）
     --------------------------------------------------------- */

  const WELCOME_KEY = "ragic-welcomed";

  function greetingFor(hour) {
    if (hour < 5 || hour >= 23) return "夜深了";
    if (hour < 9) return "早上好";
    if (hour < 12) return "上午好";
    if (hour < 14) return "中午好";
    if (hour < 18) return "下午好";
    return "晚上好";
  }

  function setupWelcome() {
    const layer = document.getElementById("welcome");
    if (!layer) return;
    if (document.documentElement.getAttribute("data-welcome") === "skip") return;

    const greeting = document.getElementById("welcome-greeting");
    const enterButton = document.getElementById("welcome-enter");
    if (greeting) greeting.textContent = greetingFor(new Date().getHours());

    let closed = false;

    function close() {
      if (closed) return;
      closed = true;
      document.removeEventListener("keydown", onKeydown);
      document.body.classList.remove("welcome-open");
      layer.classList.add("is-leaving");
      try {
        window.sessionStorage.setItem(WELCOME_KEY, "1");
      } catch (error) {
        /* 隐私模式下存不了也不影响进入 */
      }
      window.setTimeout(() => layer.remove(), 620);
    }

    function onKeydown(event) {
      if (event.key === "Escape" || event.key === "Enter") {
        event.preventDefault();
        close();
      } else if (event.key === "Tab" && enterButton) {
        event.preventDefault();
        enterButton.focus({ preventScroll: true });
      }
    }

    document.body.classList.add("welcome-open");
    document.addEventListener("keydown", onKeydown);

    layer.addEventListener("click", close);

    if (enterButton) {
      enterButton.addEventListener("click", close);
    }

    layer.focus({ preventScroll: true });
  }

  /* ---------------------------------------------------------
     Sidebar rail（桌面端侧栏：滚动时高亮当前区块）
     --------------------------------------------------------- */

  const RAIL_SECTIONS = {
    hero: ".hero",
    articles: "#articles",
    about: "#about",
  };

  function setupRail() {
    const items = Array.from(
      document.querySelectorAll(".rail__item[data-section], .tabbar__item[data-section]")
    );
    if (!items.length || typeof IntersectionObserver !== "function") return;

    const targets = items
      .map((item) => {
        const selector = RAIL_SECTIONS[item.dataset.section];
        const target = selector ? document.querySelector(selector) : null;
        return target ? { key: item.dataset.section, target } : null;
      })
      .filter(Boolean);

    if (!targets.length) return;

    const setActive = (key) => {
      items.forEach((item) => {
        item.classList.toggle("is-active", item.dataset.section === key);
      });
    };

    const observer = new IntersectionObserver(
      (entries) => {
        const hit = entries.find((entry) => entry.isIntersecting);
        if (!hit) return;
        const match = targets.find((item) => item.target === hit.target);
        if (match) setActive(match.key);
      },
      { rootMargin: "-42% 0px -42% 0px", threshold: 0 }
    );

    targets.forEach(({ target }) => observer.observe(target));
  }

  /* ---------------------------------------------------------
     Clock（页头实时时钟，只显示时:分）
     --------------------------------------------------------- */

  function setupClock() {
    const clocks = document.querySelectorAll("[data-clock]");
    if (!clocks.length) return;

    const render = () => {
      const now = new Date();
      const time = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
      const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${time}`;

      clocks.forEach((clock) => {
        const label = clock.querySelector("[data-clock-time]");
        if (label && label.textContent !== time) label.textContent = time;
        clock.setAttribute("datetime", stamp);
      });
    };

    render();

    // 先对齐到下一个整分，再每分钟刷新一次
    const msToNextMinute = 60000 - (Date.now() % 60000);
    window.setTimeout(() => {
      render();
      window.setInterval(render, 60000);
    }, msToNextMinute);

    // 从后台切回页面时立刻校正
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) render();
    });
  }

  applySiteCopy();
  setYear();
  setupContact();
  setupWelcome();
  setupRail();
  setupClock();

  const page = document.body.dataset.page;
  if (page === "home") initHome();
  if (page === "article") initArticle();
})();
