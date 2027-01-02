import { test } from "node:test";
import assert from "node:assert/strict";
import { request } from "node:http";
import { createLiveServer } from "./server.mjs";

async function start(t, options = {}) {
  const live = createLiveServer({ html: Buffer.from("<p>lesson</p>"), title: "A <b> lesson", timeoutMs: 200, graceMs: 30, ...options });
  const { url, port } = await live.listen();
  t.after(() => live.close());
  const origin = "http://127.0.0.1:" + port;
  const agent = (path, body, headers = {}) => fetch(origin + path, {
    method: body ? "POST" : "GET", headers: { Authorization: "Bearer " + live.agentKey, ...headers }, ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const page = (path, body, headers = { Origin: origin }) => fetch(url + path, { method: "POST", headers, body: JSON.stringify(body) });
  return { live, url, port, origin, agent, page };
}

// Stands in for the browser page: answers every command the server emits.
async function connect({ url, page }, answer = () => ({ ok: true, state: { revision: 1 } })) {
  const abort = new AbortController(), seen = [];
  const res = await fetch(url + "/events", { signal: abort.signal });
  (async () => {
    const decoder = new TextDecoder();
    let text = "";
    for await (const chunk of res.body) {
      text += decoder.decode(chunk, { stream: true });
      for (let end; (end = text.indexOf("\n\n")) >= 0; text = text.slice(end + 2)) {
        const [, name, data] = text.slice(0, end).match(/^event: (\w+)\ndata: (.*)$/s) ?? [];
        if (!name) continue;
        const value = JSON.parse(data);
        seen.push([name, value]);
        if (name === "command") await page("/result", { id: value.id, ...answer(value) });
      }
    }
  })().catch(() => {});
  await page("/ready", {});
  return { seen, close: () => abort.abort() };
}

test("strangers cannot read or change the lesson", async t => {
  const s = await start(t);
  const status = async promise => (await promise).status;
  assert.equal(await status(fetch(s.origin + "/")), 404);
  assert.equal(await status(fetch(s.origin + "/wait")), 404);
  assert.equal(await status(s.agent("/send", {}, { Authorization: "Bearer nope" })), 404);
  assert.equal(await status(s.agent("/send", {}, { Origin: "https://evil.example" })), 404, "a website cannot act as the agent");
  assert.equal(await status(s.page("/ask", { text: "hi" }, { Origin: "https://evil.example" })), 404);
  assert.equal(await status(s.page("/ask", { text: "hi" }, {})), 404);
  assert.equal(await status(s.page("/ask", { text: "x".repeat(501) })), 400);
  assert.equal(await status(s.page("/ask", { text: "x".repeat(70_000) })), 400);
  // A name that resolves to this computer must not reach the page.
  const rebound = await new Promise(resolve => request({ host: "127.0.0.1", port: s.port, path: new URL(s.url).pathname, headers: { Host: "evil.example" } }, r => resolve(r.statusCode)).end());
  assert.equal(rebound, 404);
});

test("the lesson is sandboxed, offline and never sees a secret", async t => {
  const s = await start(t);
  const shell = await fetch(s.url), html = await shell.text();
  assert.match(shell.headers.get("content-security-policy"), /default-src 'none'.*frame-src 'self'/);
  assert.ok(html.includes("A &lt;b&gt; lesson") && !html.includes(s.live.agentKey));
  const [, path] = html.match(/src="(\/[^"#]+)#live"/);
  assert.ok(!path.includes(new URL(s.url).pathname.slice(1)), "the lesson address does not reveal the page address");
  const lesson = await fetch(s.origin + path);
  assert.match(lesson.headers.get("content-security-policy"), /sandbox allow-scripts allow-downloads; connect-src 'none'/);
  assert.doesNotMatch(lesson.headers.get("content-security-policy"), /allow-same-origin/);
  assert.equal(await lesson.text(), "<p>lesson</p>");
  assert.equal((await fetch(s.origin + path, { headers: { "Sec-Fetch-Dest": "document" } })).status, 403);
});

test("changes run in order, stop at the first refusal, and words follow the picture", async t => {
  const s = await start(t);
  assert.match((await (await s.agent("/send", {})).json()).error, /not open/);
  const page = await connect(s, c => c.edit?.bad ? { ok: false, error: "No such part.", state: {} } : { ok: true, state: { revision: 2 } });
  const good = await s.agent("/send", { undo: 1, edits: [{ op: "set_view" }], say: "Done." });
  assert.equal(good.status, 200);
  await new Promise(r => setTimeout(r, 30));
  assert.deepEqual(page.seen.filter(([n]) => n !== "listening").map(([n, v]) => v.action ?? n + " " + v), ["undo", "edit", "state", "say Done."]);
  const bad = await s.agent("/send", { edits: [{ bad: true }, { op: "set_view" }], say: "Never shown." });
  assert.equal(bad.status, 422);
  assert.equal((await bad.json()).error, "No such part.");
  await new Promise(r => setTimeout(r, 30));
  assert.ok(!page.seen.some(([, v]) => v === "Never shown."));
  assert.equal((await s.agent("/send", { edits: Array(9).fill({}) })).status, 400);
  page.close();
});

test("questions reach a waiting agent, queue when nobody waits, and end when the page closes", async t => {
  const s = await start(t);
  const page = await connect(s);
  const next = s.agent("/wait").then(r => r.json());
  await new Promise(r => setTimeout(r, 30));
  assert.equal((await s.agent("/wait")).status, 409);
  assert.deepEqual(await (await s.page("/ask", { text: " Take the casing off " })).json(), { heard: true });
  assert.deepEqual(await next, { question: "Take the casing off", state: { revision: 1 } });
  await s.page("/handled", { text: "undo" });
  assert.deepEqual(await (await s.page("/ask", { text: "Only the compressor" })).json(), { heard: false });
  assert.deepEqual(await (await s.agent("/wait")).json(), { question: "Only the compressor", alreadyDone: ["undo"], state: { revision: 1 } }, "the agent learns what the page did without it");
  const last = s.agent("/wait").then(r => r.json());
  await new Promise(r => setTimeout(r, 30));
  page.close();
  assert.deepEqual(await last, { closed: true });
  assert.deepEqual(await (await s.agent("/wait")).json(), { closed: true });
});

test("a rebuilt lesson takes over the open page, and only the agent can send one", async t => {
  const s = await start(t);
  const html = { method: "POST", body: Buffer.from("<p>new</p>") };
  assert.equal((await s.agent("/swap", {})).status, 400, "nothing is open");
  const page = await connect(s);
  assert.equal((await fetch(s.url + "/swap", { ...html, headers: { Origin: s.origin } })).status, 400, "the page cannot replace the lesson");
  assert.ok(!page.seen.some(([name]) => name === "swap"));
  const swap = fetch(s.origin + "/swap", { ...html, headers: { Authorization: "Bearer " + s.live.agentKey } });
  await new Promise(r => setTimeout(r, 40));
  const [, path] = page.seen.find(([name]) => name === "swap");
  assert.equal((await (await s.agent("/page")).json()).open, false);
  await s.page("/ready", {});
  assert.equal((await swap).status, 200);
  assert.equal(await (await fetch(s.origin + path)).text(), "<p>new</p>");
  page.close();
});

test("an answer is spoken only while it is still the latest thing said", async t => {
  const waiting = [];
  const s = await start(t, { narrate: (text, lesson) => new Promise(done => waiting.push({ text, lesson: String(lesson), done })) });
  const page = await connect(s), spoken = () => page.seen.filter(([, v]) => v.action === "speak").map(([, v]) => v.text);
  const settle = () => new Promise(r => setTimeout(r, 40));
  await s.agent("/send", { say: "First answer." });
  await s.agent("/send", { say: "Second answer." });
  assert.deepEqual(waiting.map(w => w.text), ["First answer.", "Second answer."]);
  assert.equal(waiting[1].lesson, "<p>lesson</p>");
  waiting[1].done({ "Second answer.": {} });
  waiting[0].done({ "First answer.": {} });
  await settle();
  assert.deepEqual(spoken(), ["Second answer."]);
  await s.agent("/send", { say: "Third answer." });
  await s.page("/ask", { text: "Wait, why?" });
  waiting[2].done({ "Third answer.": {} });
  await settle();
  assert.deepEqual(spoken(), ["Second answer."], "a new question silences the old answer");
  page.close();
});
