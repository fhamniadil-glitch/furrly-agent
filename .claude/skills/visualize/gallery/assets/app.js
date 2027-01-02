// Visualize site: one script for four pages.
//   rail     constant height; the current page's h2[id] sections, with a scroll-spy dot
//   palette  "/" or "Find a lesson": every lesson and page section from data/lessons.json
//   pages    swap in place (Back and Forward work); lessons open as a bento beside the rail
//   library  domain + 3D/2D filters; the home page's Raptor preview takes a live Throttle
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const main = $("#main"), rail = $("#rail");
  const BASE = new URL(document.baseURI).pathname;
  const abs = (rel) => BASE + rel;
  const relOf = (path) => (path.startsWith(BASE) ? path.slice(BASE.length) : path.replace(/^\//, ""));
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const data = fetch("data/lessons.json").then((r) => r.json());
  const PAGE_HREF = { home: "", library: "library/", community: "community/", how: "how-i-built-it/" };

  // ---------------------------------------------------------------- rail + scroll-spy
  const labelOf = (h) => h.dataset.label ?? [...h.childNodes].filter((n) => !(n.nodeType === 1 && n.classList.contains("soft"))).map((n) => n.textContent).join("").trim();
  // the four page links never move; only the "On this page" list below the hairline changes
  function buildRail() {
    const page = main.dataset.page;
    for (const a of $$(".pages a", rail)) a.dataset.page === page ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current");
    const hs = $$("h2[id]:not([data-nospy])", main);
    const box = $(".onpage", rail);
    $("[data-spy]", box).innerHTML = hs.map((h) => `<li><a href="${PAGE_HREF[page] ?? ""}#${h.id}" data-nav data-spy-id="${h.id}">${esc(labelOf(h))}</a></li>`).join("");
    box.hidden = !hs.length;
    watchSpy();
  }
  let spyIO = null, heads = [];
  function spy() {
    const visible = heads.filter((h) => h.offsetParent !== null);
    let cur = visible[0];
    const line = innerHeight * 0.3;
    for (const h of visible) if (h.getBoundingClientRect().top <= line) cur = h;
    if (innerHeight + scrollY >= document.documentElement.scrollHeight - 4 && visible.length) cur = visible.at(-1);
    for (const a of $$("[data-spy-id]", rail)) a.classList.toggle("on", a.dataset.spyId === cur?.id);
  }
  function watchSpy() {
    spyIO?.disconnect();
    heads = $$("h2[id]:not([data-nospy])", main);
    spyIO = new IntersectionObserver(() => spy(), { rootMargin: "0px 0px -60% 0px", threshold: [0, 1] });
    heads.forEach((h) => spyIO.observe(h));
    spy();
  }
  let spyRaf = 0;
  addEventListener("scroll", () => { cancelAnimationFrame(spyRaf); spyRaf = requestAnimationFrame(spy); }, { passive: true });

  // phone: the rail becomes a drawer
  const menuBtn = $("[data-menu]");
  const setMenu = (open) => { rail.classList.toggle("open", open); document.body.classList.toggle("menu-open", open); menuBtn?.setAttribute("aria-expanded", String(open)); };
  menuBtn?.addEventListener("click", () => setMenu(!rail.classList.contains("open")));
  document.addEventListener("click", (e) => { if (rail.classList.contains("open") && !e.target.closest("#rail, [data-menu]")) setMenu(false); });

  // ---------------------------------------------------------------- page swaps
  let navToken = 0, pageTitle = document.title;
  async function go(url, push = true) {
    const u = new URL(url, location.href);
    if (u.origin !== location.origin) { location.href = url; return; }
    setMenu(false);
    const rel = relOf(u.pathname);
    if (rel === main.dataset.path || (rel === PAGE_HREF[main.dataset.page] && !main.dataset.open)) {
      if (push) history.pushState(null, "", u);
      const t = u.hash && document.getElementById(decodeURIComponent(u.hash.slice(1)));
      t ? t.scrollIntoView({ behavior: reduced ? "auto" : "smooth" }) : scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
      return;
    }
    const token = ++navToken;
    main.classList.add("leaving");
    let html;
    try { const r = await fetch(u.pathname); if (!r.ok) throw 0; html = await r.text(); } catch { location.href = url; return; }
    if (token !== navToken) return;
    const doc = new DOMParser().parseFromString(html, "text/html");
    const next = doc.getElementById("main");
    if (!next) { location.href = url; return; }
    stopLive();
    stopDisk?.();
    stopDisk = null;
    main.innerHTML = next.innerHTML;
    for (const k of ["page", "path", "domain"]) next.dataset[k] != null ? (main.dataset[k] = next.dataset[k]) : delete main.dataset[k];
    delete main.dataset.open;
    document.title = pageTitle = doc.title;
    if (push) history.pushState(null, "", u);
    main.classList.remove("leaving");
    const t = u.hash && document.getElementById(decodeURIComponent(u.hash.slice(1)));
    t ? t.scrollIntoView() : scrollTo({ top: 0 });
    mount();
  }
  document.addEventListener("click", (e) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    const lesson = e.target.closest("a[data-lesson]");
    if (lesson && !lesson.closest(".pal-list")) { e.preventDefault(); setMenu(false); openLesson(lesson.dataset.lesson, lesson.closest(".card, .spot")); return; }
    const a = e.target.closest("a[data-nav]");
    if (a) { e.preventDefault(); if (bento) closeBento({ history: false }); go(a.href); }
  });
  addEventListener("popstate", async () => {
    const rel = relOf(location.pathname);
    const p = (await data).lessons.find((x) => x.url === rel);
    if (p) { openLesson(p.slug, null, { push: false, play: false }); return; }
    if (bento) closeBento({ history: false });
    if (rel !== main.dataset.path) go(location.href, false);
  });

  // ---------------------------------------------------------------- copy + install tabs
  document.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-copy]"); if (!b) return;
    try { await navigator.clipboard.writeText(b.dataset.copy); } catch { return; }
    const l = $("[data-copy-label]", b); if (!l) return;
    l.textContent = "copied"; setTimeout(() => (l.textContent = "copy"), 1300);
  });
  // the exact words from the README's install section
  const INSTALL = { clone: "npx skills add Aaryan1524/Visualize -g -y", deps: "Install the Visualize skill from https://github.com/Aaryan1524/Visualize" };
  const CALLS = { claude: "/visualize", codex: "$visualize", agy: "/visualize" };
  function installTabs() {
    const box = $("[data-agents]", main); if (!box) return;
    const show = (k) => {
      const t = { ...INSTALL, ask: `${CALLS[k]} explain how a jet engine works` };
      for (const d of $$("[data-cmd]", main)) d.innerHTML = `<button type="button" class="cmd" data-copy="${esc(t[d.dataset.cmd])}"><code>${esc(t[d.dataset.cmd])}</code><span data-copy-label>copy</span></button>`;
      for (const b of $$("[data-agent]", box)) b.setAttribute("aria-pressed", String(b.dataset.agent === k));
    };
    box.onclick = (e) => { const b = e.target.closest("[data-agent]"); if (b) show(b.dataset.agent); };
    show("claude");
  }

  // ---------------------------------------------------------------- library filters
  function filters() {
    const bar = $("[data-filters]", main); if (!bar) return;
    const q = new URLSearchParams(location.search);
    const st = { domain: q.get("domain") ?? main.dataset.domain ?? "", mode: q.get("mode") ?? "" };
    const apply = (writeUrl) => {
      for (const b of $$("[data-f-domain]", bar)) b.setAttribute("aria-pressed", String(b.dataset.fDomain === st.domain));
      for (const b of $$("[data-f-mode]", bar)) b.setAttribute("aria-pressed", String(b.dataset.fMode === st.mode));
      const ok = (el) => (!st.domain || el.dataset.domain === st.domain) && (!st.mode || el.dataset.mode === st.mode);
      let shown = 0;
      for (const c of $$(".sec .card[data-domain]", main)) { c.hidden = !ok(c); if (!c.hidden) shown++; }
      for (const s of $$("[data-sub]", main)) s.hidden = !$$(".card", s).some((c) => !c.hidden);
      for (const s of $$("[data-group]", main)) s.hidden = !$$(".card", s).some((c) => !c.hidden);
      const spot = $("[data-spot]", main); if (spot) spot.hidden = !ok(spot);
      $("[data-none]", main).hidden = shown > 0;
      if (writeUrl && !bento) {
        const root = PAGE_HREF[main.dataset.page];
        const qs = new URLSearchParams(Object.entries(st).filter(([, v]) => v)).toString();
        history.replaceState(history.state, "", abs(root) + (qs ? `?${qs}` : ""));
        main.dataset.path = root; delete main.dataset.domain;
      }
      spy();
    };
    bar.onclick = (e) => {
      const d = e.target.closest("[data-f-domain]"), m = e.target.closest("[data-f-mode]");
      if (d) st.domain = d.dataset.fDomain; else if (m) st.mode = m.dataset.fMode; else return;
      apply(true);
    };
    $("[data-f-reset]", main).onclick = () => { st.domain = ""; st.mode = ""; apply(true); };
    apply(false);
  }

  // ---------------------------------------------------------------- the inline Raptor preview
  // The real lesson in a frameless iframe with its own interface hidden; our slider drives its model
  // (window.__studio.setSim) and the readouts are read back from the lesson's own telemetry.
  const QUIET = `.sd-top,.sd-right,.sd-telemetry,.sd-steps,.sd-subtitle-wrap,.sd-dock,.sd-hint,.sd-challenge,.sd-brand,.sd-utils,.sd-tune,.sd-variants,.sd-callouts{display:none!important}html,body{background:#f6f5f0!important}`;
  let live = null;
  function stopLive() { if (live) { clearInterval(live.timer); live.io?.disconnect(); live.frame?.remove(); live = null; } }
  function livePreview() {
    const fig = $("[data-live]", main); if (!fig) return;
    const L = (live = { fig });
    L.io = new IntersectionObserver((es) => {
      if (!es.some((e) => e.isIntersecting) || L.frame) return;
      const frame = (L.frame = document.createElement("iframe"));
      frame.title = "Raptor rocket engine, live preview"; frame.tabIndex = -1; frame.src = fig.dataset.src;
      $(".live-stage", fig).append(frame);
      frame.addEventListener("load", () => {
        let tries = 0;
        const wait = setInterval(() => {
          if (live !== L) { clearInterval(wait); return; }
          const win = frame.contentWindow, doc = frame.contentDocument;
          if (!(win?.__studio && doc?.querySelector(".sd-tel-item"))) { if (++tries > 100) clearInterval(wait); return; }
          clearInterval(wait);
          const style = doc.createElement("style"); style.textContent = QUIET; doc.head.append(style);
          // the page scrolls past the preview; the wheel never zooms it
          win.addEventListener("wheel", (e) => e.stopImmediatePropagation(), { capture: true });
          win.dispatchEvent(new Event("resize"));
          const input = $("[data-throttle]", fig), out = $("[data-throttle-out]", fig);
          input.disabled = false;
          input.oninput = () => { out.textContent = `${input.value} %`; win.__studio.setSim({ throttlePct: +input.value }); };
          const dds = $$("[data-readouts] div", fig);
          L.timer = setInterval(() => {
            const tel = Object.fromEntries($$(".sd-tel-item", doc).map((it) => [$(".sd-tel-label", it)?.textContent.trim().toLowerCase(), $(".sd-tel-val", it)?.textContent.trim()]));
            for (const d of dds) { const v = tel[$("dt", d).textContent.toLowerCase()]; if (v && $("dd", d).textContent !== v) $("dd", d).textContent = v; }
          }, 200);
          setTimeout(() => fig.classList.add("ready"), 300);
        }, 150);
      }, { once: true });
    }, { rootMargin: "200px" });
    L.io.observe(fig);
  }

  // ---------------------------------------------------------------- command palette
  let pal = null;
  function palette() {
    if (pal) return pal;
    const el = document.createElement("div");
    el.className = "palette"; el.hidden = true; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", "Find a lesson");
    el.innerHTML = `<div class="pal-box"><label class="pal-in"><span class="soft">⌕</span><input type="search" placeholder="Find a lesson, a field or a section" autocomplete="off" spellcheck="false" aria-controls="pal-list"></label><ul class="pal-list" id="pal-list" role="listbox"></ul><div class="pal-foot"><span><kbd>↑</kbd> <kbd>↓</kbd> move</span><span><kbd>↵</kbd> open</span><span><kbd>esc</kbd> close</span></div></div>`;
    document.body.append(el);
    const input = $("input", el), list = $(".pal-list", el);
    let items = [], sel = 0;
    const score = (text, title, q) => {
      if (!q) return 1;
      const toks = q.split(/\s+/).filter(Boolean);
      if (!toks.every((t) => text.includes(t))) {
        // fuzzy fallback: the letters in order inside the title
        let i = 0; for (const ch of title) if (ch === q[i]) i++;
        return i === q.length ? 0.2 : 0;
      }
      return (title.startsWith(q) ? 4 : title.includes(q) ? 3 : 1) + toks.filter((t) => title.includes(t)).length * 0.5;
    };
    const render = async () => {
      const d = await data, q = input.value.trim().toLowerCase();
      const lessons = d.lessons.map((p) => ({ kind: "lesson", p, s: score([p.title, p.summary, p.prompt, p.domainName, p.subtopicName, p.mode, p.source, p.author, ...p.stepList.flat()].join(" ").toLowerCase(), p.title.toLowerCase(), q) }));
      const secs = d.sections.map((s) => ({ kind: "section", s: score(`${s.title} ${s.page}`.toLowerCase(), s.title.toLowerCase(), q) * (q ? 0.9 : 0), x: s }));
      items = [...lessons, ...secs].filter((i) => i.s > 0).sort((a, b) => b.s - a.s).slice(0, 14);
      if (!q) items = [...lessons.slice(0, 9), ...["Library", "Community", "How I built it"].map((pg) => ({ kind: "section", x: d.sections.find((s) => s.page === pg) ? { page: pg, title: pg, url: { Library: "library/", Community: "community/", "How I built it": "how-i-built-it/" }[pg] } : null })).filter((i) => i.x)];
      sel = 0;
      list.innerHTML = items.length ? items.map((it, k) => it.kind === "lesson"
        ? `<li role="option" data-k="${k}"><img src="${esc(it.p.thumbnail)}" alt=""><span><b>${esc(it.p.title)}</b><span class="soft">${esc(it.p.domainName)} / ${esc(it.p.subtopicName)} · ${it.p.steps} steps · ${it.p.mode.toUpperCase()}${it.p.source === "community" ? ` · ${esc(it.p.author)}` : ""}</span></span><span class="k">lesson</span></li>`
        : `<li role="option" data-k="${k}"><span class="sec-ico">#</span><span><b>${esc(it.x.title)}</b><span class="soft">${esc(it.x.page)}</span></span><span class="k">page</span></li>`).join("") : `<li class="pal-empty">Nothing matches “${esc(input.value)}”. Try a field, like “aerospace”, or a part, like “turbine”.</li>`;
      mark();
    };
    const mark = () => { $$("li[data-k]", list).forEach((li, k) => { li.classList.toggle("sel", k === sel); li.setAttribute("aria-selected", String(k === sel)); }); $("li.sel", list)?.scrollIntoView({ block: "nearest" }); };
    const choose = (k) => {
      const it = items[k]; if (!it) return;
      close();
      if (it.kind === "lesson") openLesson(it.p.slug);
      else { if (bento) closeBento({ history: false }); go(abs(it.x.url)); }
    };
    const close = () => { el.hidden = true; document.body.classList.remove("locked"); };
    input.addEventListener("input", render);
    input.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") { e.preventDefault(); sel = Math.min(items.length - 1, sel + 1); mark(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); sel = Math.max(0, sel - 1); mark(); }
      else if (e.key === "Enter") { e.preventDefault(); choose(sel); }
      else if (e.key === "Escape") { e.preventDefault(); close(); }
    });
    list.addEventListener("mousemove", (e) => { const li = e.target.closest("li[data-k]"); if (li && +li.dataset.k !== sel) { sel = +li.dataset.k; mark(); } });
    list.addEventListener("click", (e) => { const li = e.target.closest("li[data-k]"); if (li) choose(+li.dataset.k); });
    el.addEventListener("mousedown", (e) => { if (e.target === el) close(); });
    pal = { el, open: () => { setMenu(false); el.hidden = false; document.body.classList.add("locked"); input.value = ""; render(); input.focus(); }, close, get isOpen() { return !el.hidden; } };
    return pal;
  }
  document.addEventListener("click", (e) => { if (e.target.closest("[data-palette]")) { e.preventDefault(); palette().open(); } });

  // ---------------------------------------------------------------- the bento
  let bento = null;
  const placeBento = () => document.documentElement.style.setProperty("--bento-left", `${Math.round(rail.getBoundingClientRect().right + 36)}px`);
  addEventListener("resize", placeBento);
  const rectOf = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; };
  const onScreen = (r) => r && r.width > 0 && r.top < innerHeight && r.top + r.height > 0;
  const figOf = (el) => el && $(".card-fig img, .spot-fig img", el);
  function fly(src, from, to, done) {
    if (reduced || !onScreen(from)) { done(); return; }
    const g = document.createElement("img"); g.src = src;
    Object.assign(g.style, { position: "fixed", left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px`, zIndex: 40, mixBlendMode: "multiply", transformOrigin: "0 0", transition: "transform .6s cubic-bezier(.2,.7,.2,1)", pointerEvents: "none", objectFit: "contain" });
    document.body.append(g);
    requestAnimationFrame(() => requestAnimationFrame(() => { g.style.transform = `translate(${to.left - from.left}px, ${to.top - from.top}px) scale(${to.width / from.width}, ${to.height / from.height})`; }));
    let fin = false; const end = () => { if (fin) return; fin = true; g.remove(); done(); };
    g.addEventListener("transitionend", end, { once: true }); setTimeout(end, 800);
  }
  const clipTo = (R, r) => [r.top - R.top, R.right - r.left - r.width, R.bottom - r.top - r.height, r.left - R.left].map((v) => `${Math.max(0, v)}px`).join(" ");

  async function openLesson(slug, fromEl, { push = true, play = true, instant = false } = {}) {
    const d = await data;
    const p = d.lessons.find((x) => x.slug === slug); if (!p) return;
    if (push && bento) history.replaceState({ bento: slug, pushed: !!history.state?.pushed }, "", abs(p.url));
    else if (push) history.pushState({ bento: slug, pushed: true }, "", abs(p.url));
    else if (!history.state?.bento) history.replaceState({ bento: slug, pushed: !!history.state?.pushed }, "", location.href);
    document.title = `${p.title} · Visualize`;
    if (bento) { fill(p, d, play); return; }
    placeBento();
    const veil = document.createElement("div"); veil.className = "bento-veil"; veil.onclick = () => closeBento();
    const el = document.createElement("div"); el.className = "bento"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true");
    document.body.append(veil, el); document.body.classList.add("locked");
    bento = { el, veil };
    restLoops();
    fill(p, d, play, true);
    const src = fromEl ?? $(`.card[data-lesson="${CSS.escape(slug)}"]:not([hidden])`, main);
    const img = figOf(src), from = img && rectOf(img);
    if (!instant && !reduced && onScreen(from)) {
      el.classList.add("instant"); el.style.setProperty("--clip", clipTo(el.getBoundingClientRect(), from));
      el.getBoundingClientRect(); el.classList.remove("instant"); el.style.setProperty("--clip", "0px");
      const poster = $(".poster", el); poster.style.opacity = "0"; src.classList.add("opening");
      fly(img.currentSrc || img.src, from, rectOf(poster), () => { poster.style.opacity = ""; src.classList.remove("opening"); });
    }
    requestAnimationFrame(() => { veil.classList.add("on"); el.classList.add("shown"); });
    $(".b-close", el)?.focus({ preventScroll: true });
  }

  function fill(p, d, play, first = false) {
    const B = bento; if (!B) return;
    clearInterval(B.timer); B.plate = p; B.studio = null;
    const i = d.lessons.indexOf(p), prev = d.lessons[i - 1], after = d.lessons[i + 1], next = after ?? d.lessons[0];
    const community = p.source === "community";
    const facts = [`${p.steps} steps${p.voiced ? ", narrated" : ""}`, p.mode === "2d" ? "2D rails" : "3D cutaway", p.variants.length > 1 ? p.variants.join(" / ") : null, community ? p.author : null, p.agent, p.buildMinutes ? `${p.buildMinutes} min build` : null, `${p.sizeMB} MB`].filter(Boolean);
    B.el.setAttribute("aria-label", p.title);
    B.el.innerHTML = `
      <div class="cell b-stage"><img class="poster" src="${esc(p.thumbnail)}" alt=""></div>
      <div class="b-side">
        <section class="cell b-about">
          <div class="b-top"><span>${esc(p.domainName)} / ${esc(p.subtopicName)}</span>
            <span class="b-nav"><button type="button" data-go="${prev?.slug ?? ""}" ${prev ? "" : "disabled"} aria-label="Previous lesson" title="Previous lesson  [">←</button><button type="button" data-go="${after?.slug ?? ""}" ${after ? "" : "disabled"} aria-label="Next lesson" title="Next lesson  ]">→</button><button type="button" class="b-close" aria-label="Close" title="Close  esc">✕</button></span></div>
          <h2 class="b-title">${esc(p.title)}</h2>
          <p class="b-sum">${esc(p.summary)}</p>
          <p class="review-note"><strong>${esc(p.review?.label ?? "Review unavailable")}</strong> · ${esc(p.review?.why ?? "No current status for this copy.")}</p>
          <div class="b-facts">${facts.map((f) => `<span>${esc(f)}</span>`).join("")}<a href="${esc(p.lesson)}" target="_blank" rel="noopener">Full page ↗</a></div>
        </section>
        <section class="cell b-steps${community ? " locked" : ""}">
          <h3>${community ? "Steps" : "Steps · click to jump"}</h3>
          <ol>${p.stepList.map(([tab, title], k) => `<li><button type="button" data-seek="${k}"><span class="n">${k + 1}</span><span><span class="t">${esc(tab)}</span><span class="d">${esc(title)}</span></span></button></li>`).join("")}</ol>
        </section>
        <div class="b-stack"><section class="cell b-make"><h3>Made from one line</h3><button type="button" class="cmd" data-copy="/visualize ${esc(p.prompt)}"><code>/visualize ${esc(p.prompt)}</code><span data-copy-label>copy</span></button></section>
        <a class="cell b-next" href="${next.url}" data-lesson="${next.slug}"><img src="${esc(next.thumbnail)}" alt=""><span><span class="soft">Up next</span><b>${esc(next.title)}</b></span></a></div>
      </div>`;
    if (!first) B.el.classList.add("shown");
    B.el.onclick = (e) => {
      const g = e.target.closest("[data-go]"); if (g?.dataset.go) { openLesson(g.dataset.go); return; }
      if (e.target.closest(".b-close")) { closeBento(); return; }
      const s = e.target.closest("[data-seek]"); if (s && B.studio) { B.studio.seekStep(+s.dataset.seek); if (B.play?.dataset.playing !== "true") B.play?.click(); }
    };
    const stage = $(".b-stage", B.el);
    const frame = document.createElement("iframe");
    frame.title = `${p.title}, live lesson`; frame.allow = "autoplay; fullscreen";
    if (community) frame.setAttribute("sandbox", "allow-scripts allow-pointer-lock");
    frame.src = p.lesson; stage.append(frame); B.frame = frame;
    frame.addEventListener("load", () => {
      if (bento !== B || B.frame !== frame) return;
      frame.classList.add("ready"); stage.classList.add("loaded");
      if (community) return;
      let tries = 0;
      const wait = setInterval(() => {
        let win, doc;
        try { win = frame.contentWindow; doc = frame.contentDocument; } catch { clearInterval(wait); return; }
        if (!(win?.__studio && doc?.getElementById("sd-play"))) { if (++tries > 80) clearInterval(wait); return; }
        clearInterval(wait);
        B.studio = win.__studio; B.play = doc.getElementById("sd-play");
        doc.addEventListener("keydown", (e) => { if (e.key === "Escape" && !doc.fullscreenElement) closeBento(); });
        if (play) B.play.click();
        B.timer = setInterval(() => { if (bento === B) $$(".b-steps li", B.el).forEach((li, k) => li.classList.toggle("on", k === B.studio.currentStep)); }, 400);
      }, 150);
    }, { once: true });
  }

  function closeBento({ history: viaHistory = true } = {}) {
    const B = bento; if (!B) return;
    if (viaHistory) {
      if (history.state?.pushed) { history.back(); return; }
      history.pushState(null, "", abs(main.dataset.path));
    }
    bento = null; clearInterval(B.timer); B.frame?.remove();
    restLoops();
    delete main.dataset.open;
    $(".b-stage", B.el)?.classList.remove("loaded");
    document.title = pageTitle;
    const card = $(`.card[data-lesson="${CSS.escape(B.plate.slug)}"]:not([hidden])`, main);
    const img = figOf(card), to = img && rectOf(img);
    const finish = () => { B.el.remove(); B.veil.remove(); document.body.classList.remove("locked"); };
    B.veil.classList.remove("on"); B.el.classList.remove("shown");
    if (!reduced && onScreen(to)) {
      B.el.style.setProperty("--clip", clipTo(B.el.getBoundingClientRect(), to));
      const poster = $(".poster", B.el);
      card.classList.add("opening");
      fly(poster.src, rectOf(poster), to, () => card.classList.remove("opening"));
      poster.style.opacity = "0";
      setTimeout(finish, 600);
    } else { B.el.style.transition = "opacity .25s"; B.el.style.opacity = "0"; setTimeout(finish, 250); }
  }

  // ---------------------------------------------------------------- keyboard
  document.addEventListener("keydown", (e) => {
    const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) && document.activeElement.type !== "range";
    if (e.key === "Escape") {
      if (pal?.isOpen) { pal.close(); return; }
      if (bento) { e.preventDefault(); closeBento(); return; }
      if (rail.classList.contains("open")) { setMenu(false); return; }
    }
    if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "/") { e.preventDefault(); palette().open(); return; }
    if (bento && (e.key === "[" || e.key === "]")) $(`.b-nav [data-go]:nth-child(${e.key === "[" ? 1 : 2})`, bento.el)?.click();
  });

  // ---------------------------------------------------------------- moving pictures
  // Every lesson picture is its first frame with a loop of the model over it. A loop loads as it
  // nears the screen, plays only while it is on screen, and rests while a lesson is open in the
  // bento or the tab is hidden. Under reduced motion the first frame stays.
  let loopIO = null;
  function playLoop(v) {
    if (v._seen && !bento && !document.hidden) {
      if (!v.getAttribute("src")) v.src = v.dataset.loop;
      v.play().catch(() => {});
    } else if (!v.paused) v.pause();
  }
  const restLoops = () => $$("video[data-loop]", main).forEach(playLoop);
  function loops() {
    loopIO?.disconnect();
    if (reduced || !("IntersectionObserver" in window)) return;
    loopIO = new IntersectionObserver((es) => { for (const e of es) { e.target._seen = e.isIntersecting; playLoop(e.target); } }, { rootMargin: "160px 0px" });
    for (const v of $$("video[data-loop]", main)) {
      v.addEventListener("playing", () => v.classList.add("on"), { once: true });
      loopIO.observe(v);
    }
  }
  document.addEventListener("visibilitychange", restLoops);

  // ---------------------------------------------------------------- per page
  let stopDisk;
  function mount() {
    const disk = main.querySelector("[data-disk]");
    if (disk) import(disk.dataset.disk).then(({ mount }) => {
      if (disk.isConnected) stopDisk = mount(disk);
    }).catch(() => { /* Keep the transparent poster if WebGL is unavailable. */ });
    buildRail();
    installTabs();
    filters();
    livePreview();
    loops();
  }
  mount();
  document.fonts?.ready.then(spy);
  if (main.dataset.open) {
    pageTitle = `${{ library: "Library", community: "Community" }[main.dataset.page] ?? "Visualize"} · Visualize`;
    openLesson(main.dataset.open, null, { push: false, play: false, instant: true });
  }
})();
