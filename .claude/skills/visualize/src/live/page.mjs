import { quickCommand } from "./commands.mjs";

// The local page around an open lesson. It holds the connection, so the lesson
// itself stays offline. Everything shown here is set as text, never as HTML.
const STYLE = `
:root{--bg:#e2e1de;--card:#f7f7f4;--ink:#16171a;--ink-2:#5b5e66;--line:#16171a1f}
:root[data-theme=dark]{--bg:#111317;--card:#1b1e24;--ink:#f2f2ef;--ink-2:#a0a4ad;--line:#f2f2ef24}
*{box-sizing:border-box}
body{margin:0;height:100vh;display:grid;grid-template-rows:1fr auto;background:var(--bg);color:var(--ink);font:14px/20px ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}
iframe{width:100%;height:100%;border:0;display:block}
footer{position:relative;overflow:hidden;display:grid;gap:8px;justify-items:center;padding:10px 24px 14px;border-top:1px solid var(--line);background:var(--bg)}
#reply{max-width:920px;min-height:20px;text-align:center;text-wrap:pretty}
#reply:empty::before{content:attr(data-hint);color:var(--ink-2)}
#changes{display:flex;flex-wrap:wrap;gap:4px 18px;justify-content:center;color:var(--ink-2);font-variant-numeric:tabular-nums}
#changes:empty{display:none}
#changes b{color:var(--ink);font-weight:600}
form{display:flex;gap:8px;width:min(720px,100%)}
input{flex:1;min-width:0;height:40px;padding:0 14px;border:1px solid var(--line);border-radius:10px;background:var(--card);color:inherit;font:inherit}
button{height:40px;padding:0 16px;border:1px solid var(--line);border-radius:10px;background:var(--card);color:inherit;font:inherit;cursor:pointer}
button[type=submit]{background:var(--ink);color:var(--bg);border-color:var(--ink)}
button:disabled{opacity:.45;cursor:default}
[data-working] footer::before{content:"";position:absolute;top:-1px;left:0;width:28%;height:2px;background:linear-gradient(90deg,transparent,var(--ink),transparent);animation:sweep 1.6s ease-in-out infinite}
@keyframes sweep{from{transform:translateX(-100%)}to{transform:translateX(460%)}}
@media (prefers-reduced-motion:reduce){[data-working] footer::before{animation:none;width:100%;opacity:.4}}
:focus-visible{outline:2px solid var(--ink);outline-offset:2px}
`;

// Serialized into the page.
function client(quickCommand) {
  const $ = id => document.getElementById(id);
  const frame = $("lesson");
  const calls = new Map();
  let ready = false, state = null, lesson = null, met = false, listening = false, next = 1;
  let asked = null, note = null, late = false, slow = 0, restore = null;
  const post = (path, body) => fetch(location.pathname + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const ask = message => new Promise(resolve => {
    const id = message.id ?? "page-" + next++;
    calls.set(id, resolve);
    frame.contentWindow.postMessage({ schema: "visualize.live/1", ...message, id }, "*");
  });
  function hint() {
    $("reply").dataset.hint = !ready ? "Opening the lesson…"
      : asked && met && !late ? "“" + asked + "” " + (note ?? "Working on it…")
      : asked ? "“" + asked + "” is waiting for your agent."
      : listening || met ? "Ask a question, or say what to show, hide or change." : "Your agent is not listening yet. Your question will wait here.";
    document.body.toggleAttribute("data-working", Boolean(asked && met && !late));
  }
  function say(text) { $("reply").textContent = text; }
  function show(now) {
    if (!now) return;
    state = now;
    document.documentElement.dataset.theme = now.theme;
    $("undo").disabled = !now.canUndo;
    const list = $("changes");
    list.replaceChildren();
    for (const read of now.baseline ? now.readouts : []) {
      const was = now.baseline.readouts.find(r => r.id === read.id);
      if (!was || was.value === read.value) continue;
      const item = document.createElement("span"), value = document.createElement("b");
      value.textContent = was.value + " → " + read.value;
      item.append(read.label + " ", value);
      list.append(item);
    }
  }
  // The model turns to outlines while the agent works and builds back when it is done.
  function work(on) {
    clearTimeout(slow);
    late = false;
    if (on) slow = setTimeout(() => { late = true; ask({ action: "working", on: false }); hint(); }, 180_000);
    else asked = note = null;
    ask({ action: "working", on });
    hint();
  }
  async function opened() {
    ready = true;
    const first = await ask({ action: "state" });
    lesson = first.lesson;
    if (restore) {
      // A rebuilt lesson takes the place of the old one and assembles in front of the reader.
      const { step, variant, params, theme, scene } = restore;
      restore = null;
      ask({ action: "working", on: true });
      const kept = await ask({ action: "edit", edit: { op: "set_view", step, variant, params, theme, ...(scene ? { scene } : {}) } });
      if (!kept.ok) await ask({ action: "edit", edit: { op: "set_view", theme } });
      if (!asked) setTimeout(() => ask({ action: "working", on: false }), 700);
    }
    hint();
    post("/ready", {});
  }
  window.addEventListener("message", event => {
    const data = event.data;
    if (event.source !== frame.contentWindow || data?.schema !== "visualize.live/1") return;
    if (data.id === "ready") { opened(); return; }
    const done = calls.get(data.id);
    // The id comes from the lesson. Call only what this page put there itself.
    if (typeof done !== "function") return;
    calls.delete(data.id);
    show(data.state);
    done(data);
  });
  const events = new EventSource(location.pathname + "/events");
  events.addEventListener("command", async event => post("/result", await ask(JSON.parse(event.data))));
  events.addEventListener("say", event => { say(JSON.parse(event.data)); work(false); });
  events.addEventListener("progress", event => { note = JSON.parse(event.data); if (asked) { const text = note; work(true); note = text; say(""); hint(); } else say(note); });
  events.addEventListener("swap", event => { restore = state; ready = false; calls.clear(); hint(); frame.src = JSON.parse(event.data) + "#live"; });
  events.addEventListener("listening", event => { listening = JSON.parse(event.data); met ||= listening; hint(); });
  events.addEventListener("replaced", () => { events.close(); ready = false; say("This lesson is open in another tab."); $("ask").disabled = $("send").disabled = $("undo").disabled = true; });
  events.addEventListener("error", () => { if (events.readyState === EventSource.CLOSED) say("The live link closed. The lesson still works."); });

  // Plain requests happen at once. Returns false when the agent is needed.
  async function handle(text) {
    if (!ready) return false;
    const { state: now } = await ask({ action: "state" });
    const quick = quickCommand(text, now, lesson);
    if (!quick) return false;
    let applied = 0;
    for (const action of [...Array(quick.undo ?? 0).fill({ action: "undo" }), ...(quick.edits ?? []).map(edit => ({ action: "edit", edit }))]) {
      if (!(await ask({ ...action })).ok) {
        for (; applied > 0; applied--) await ask({ action: "undo" });
        return false;
      }
      applied++;
    }
    say(quick.say);
    post("/handled", { text });
    return true;
  }
  $("form").addEventListener("submit", async event => {
    event.preventDefault();
    const text = $("ask").value.trim();
    if (!text) return;
    $("ask").value = "";
    if (await handle(text)) return;
    const res = await post("/ask", { text }).catch(() => null);
    if (!res?.ok) { $("ask").value = text; say("The live link closed. Ask your agent to open it again."); return; }
    say("");
    // The agent stops listening while it works, so once met, it has this or gets it next.
    asked = text;
    note = null;
    met ||= (await res.json()).heard;
    if (met) work(true);
    hint();
  });
  $("undo").addEventListener("click", () => { say(""); ask({ action: "undo" }); });
  hint();
}

export function livePage({ title, lessonPath, nonce }) {
  const text = String(title).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${text} · live</title>
<style nonce="${nonce}">${STYLE}</style></head>
<body><iframe id="lesson" title="${text}" sandbox="allow-scripts allow-downloads" allow="autoplay *" src="${lessonPath}#live"></iframe>
<footer><div id="reply" role="status"></div><div id="changes" aria-label="Changes from the pinned settings"></div>
<form id="form"><input id="ask" maxlength="500" autocomplete="off" aria-label="Ask or change something" placeholder="Take the casing off. What if…?"><button id="send" type="submit">Ask</button><button id="undo" type="button" disabled>Undo</button></form></footer>
<script nonce="${nonce}">(${client.toString()})(${quickCommand.toString()});</script></body></html>`;
}
