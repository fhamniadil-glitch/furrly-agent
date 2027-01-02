// Small DOM constructors. Repository and author strings enter as text only.
export const $ = id => document.getElementById(id);

export function el(tag, cls, ...children) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  node.append(...children);
  return node;
}

export function button(label, handler, cls = "") {
  const node = el("button", cls, label);
  node.type = "button";
  node.addEventListener("click", handler);
  return node;
}

export function svg(tag, attrs) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  return node;
}

const shapes = {
  download: "M12 3v12m-4-4 4 4 4-4M4 15v5h16v-5",
  search: "M17 10a7 7 0 1 0-14 0 7 7 0 1 0 14 0Zm-2 5 6 6",
  home: "M4 11 12 4l8 7v9h-6v-6h-4v6H4Z",
  close: "m6 6 12 12M6 18 18 6",
  arrow: "M4 12h15m-5-5 5 5-5 5",
  file: "M6 3h8l5 5v13H6ZM14 3v6h5M9 13h6M9 16h4",
  ok: "m5 12 4 4L19 6",
  info: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 8h.01M12 11v5",
  commit: "M17 12a5 5 0 1 0-10 0 5 5 0 1 0 10 0ZM2 12h5m10 0h5",
  fork: "M8 6a2 2 0 1 1-4 0 2 2 0 0 1 4 0Zm12 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM6 8v2q0 3 3 3h6q3 0 3-3V8M12 13v4m2 2a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z",
};

export function icon(name, size = 16) {
  const node = svg("svg", { width: size, height: size, viewBox: "0 0 24 24", "aria-hidden": "true",
    stroke: "currentColor", fill: "none", "stroke-width": 1.9, "stroke-linecap": "round", "stroke-linejoin": "round" });
  node.append(svg("path", { d: shapes[name] }));
  return node;
}

export function strip(id, options, value, select) {
  $(id).replaceChildren(...options.map(([key, label, count]) => {
    const b = button(label, () => {
      if (key === value) return;
      select(key);
      $(id).querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
    });
    b.setAttribute("aria-pressed", String(key === value));
    if (count != null) b.append(el("span", "number", count));
    return b;
  }));
}

export const leaf = path => path.split("/").at(-1);
export const folder = path => path.split("/").slice(0, -1).join("/") || "root";
export const cap = text => text[0].toUpperCase() + text.slice(1);
export const ref = (path, line) => path + (line ? ":" + line : "");
export const span = symbol => symbol.line + (symbol.end === symbol.line ? "" : "–" + symbol.end);
export const count = (n, label, plural = /[^aeiou]y$/i.test(label) ? label.slice(0, -1) + "ies" : label + "s") => n + " " + (n === 1 ? label : plural);
export const text = value => el("p", "", value);
export const code = value => el("code", "", value);
export const digest = value => el("code", "digest", value);
export const marker = (kind, short = false) => {
  const node = el("span", "mark " + kind, short ? cap(kind)[0] : cap(kind));
  node.title = cap(kind);
  return node;
};

export function dialog(title, ...children) {
  $("dialog-title").textContent = title;
  $("dialog-body").replaceChildren(el("div", "stack", ...children));
  if (!$("modal").open) $("modal").showModal();
  $("modal").scrollTop = 0;
  $("close").focus({ preventScroll: true });
}

export function grouped(items, render, pageSize = 40) {
  const host = el("div");
  let i = 0;
  function add() {
    const end = Math.min(i + pageSize, items.length);
    while (i < end) host.append(render(items[i++]));
    if (i < items.length) {
      const more = button("Show more · " + (items.length - i) + " remaining", () => {
        const start = host.childElementCount - 1;
        more.remove();
        add();
        host.children[start]?.focus();
      }, "secondary");
      host.append(more);
    }
  }
  add();
  return host;
}
