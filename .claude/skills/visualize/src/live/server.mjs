// A local link between one open lesson and the agent that is explaining it.
// It listens on this computer only. The page and the agent have separate secrets,
// and the lesson has neither. Changes are session edits: data, never code.
import { createServer } from "node:http";
import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { livePage } from "./page.mjs";

const MAX_BODY = 64 * 1024;
export const MAX_LESSON = 25 * 1024 * 1024;
const secret = () => randomBytes(24).toString("base64url");
const same = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const clean = (value, max) => {
  if (typeof value !== "string" || !value.trim() || value.length > max) throw Error("Expected text up to " + max + " characters.");
  return value.trim();
};

async function readBytes(req, limit) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Error("Request too large.");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
const readBody = async req => JSON.parse((await readBytes(req, MAX_BODY)).toString("utf8") || "{}");

// narrate(text, lesson), if given, returns recordings of an answer: { sentence: { duration, type, audio } }.
export function createLiveServer({ html, title, timeoutMs = 10_000, graceMs = 5_000, narrate = null }) {
  const page = "/" + secret(), agentKey = secret();
  let lesson = "/" + secret();
  const pending = new Map();
  const questions = [];
  // What the page did by itself since the agent last looked.
  let handled = [], onReady = null;
  let spoken = 0;
  let events = null, ready = false, waiter = null, opened = false, graceTimer = null;

  const emit = (name, data) => events?.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);
  function settleWaiter(value) {
    if (!waiter) return false;
    const { res } = waiter;
    waiter = null;
    emit("listening", false);
    if (value.question) withState(value.question).then(body => send(res, 200, body));
    else send(res, 200, value);
    return true;
  }
  function send(res, status, body) {
    if (res.writableEnded || res.destroyed) return;
    res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" }).end(JSON.stringify(body));
  }
  function pageLeft() {
    ready = false;
    for (const { reject } of pending.values()) reject(Error("The page closed."));
    clearTimeout(graceTimer);
    // A reload reconnects well within this.
    graceTimer = setTimeout(() => { if (!events) { opened = false; settleWaiter({ closed: true }); } }, graceMs);
  }
  // Send the picture along with the question, so the agent can answer in one step.
  async function withState(question) {
    const did = handled;
    handled = [];
    let seen = {};
    try { const { state, lesson: about } = await command({ action: "state" }); seen = { state, lesson: about }; } catch {}
    return { question, ...(did.length ? { alreadyDone: did } : {}), ...seen };
  }
  function command(body) {
    if (!ready) return Promise.reject(Error("The lesson page is not open."));
    const id = randomUUID();
    return new Promise((resolve, reject) => {
      const done = fn => value => { clearTimeout(timer); pending.delete(id); fn(value); };
      const timer = setTimeout(() => pending.get(id)?.reject(Error("The page did not answer.")), timeoutMs);
      pending.set(id, { resolve: done(resolve), reject: done(reject) });
      emit("command", { id, ...body });
    });
  }

  async function agentRequest(req, res, path) {
    if (req.method === "GET" && path === "/wait") {
      if (questions.length) return send(res, 200, await withState(questions.shift()));
      if (!opened && !events && graceTimer) return send(res, 200, { closed: true });
      if (waiter) return send(res, 409, { error: "Another command is already waiting for a question." });
      waiter = { res };
      emit("listening", true);
      res.on("close", () => { if (waiter?.res === res) { waiter = null; emit("listening", false); } });
      return;
    }
    if (req.method === "GET" && path === "/page") return send(res, 200, { open: ready });
    if (req.method === "POST" && path === "/swap") {
      const bytes = await readBytes(req, MAX_LESSON);
      if (!ready) throw Error("The lesson page is not open.");
      html = bytes;
      lesson = "/" + secret();
      ready = false;
      const loaded = new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error("The new lesson did not open.")), timeoutMs * 2);
        onReady = () => { clearTimeout(timer); resolve(); };
      });
      emit("swap", lesson);
      await loaded;
      return send(res, 200, { swapped: true });
    }
    if (req.method !== "POST" || path !== "/send") return send(res, 404, { error: "Unknown request." });
    const { edits = [], undo = 0, say, progress } = await readBody(req);
    if (!Array.isArray(edits) || edits.length > 8 || !Number.isSafeInteger(undo) || undo < 0 || undo > 32) throw Error("Send up to 8 edits.");
    const words = say === undefined ? null : clean(say, 400);
    const note = progress === undefined ? null : clean(progress, 120);
    const actions = [...Array(undo).fill({ action: "undo" }), ...edits.map(edit => ({ action: "edit", edit }))];
    let result = null;
    for (const [i, action] of actions.entries()) {
      result = await command(action);
      if (!result.ok) return send(res, 422, { error: result.error, applied: i, state: result.state });
    }
    result = await command({ action: "state" });
    // Say it only once the picture shows it, and drop words about an older picture.
    if (note) emit("progress", note);
    else if (words || actions.length) emit("say", words ?? "");
    // The words show at once. The voice follows when it is ready, unless something newer was said.
    const turn = ++spoken;
    if (words && narrate) narrate(words, html).then(clips => clips && turn === spoken && ready && command({ action: "speak", text: words, clips })).catch(() => {});
    send(res, 200, { state: result.state, lesson: result.lesson });
  }

  const server = createServer(async (req, res) => {
    const origin = "http://127.0.0.1:" + server.address().port;
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Cache-Control", "no-store");
    try {
      if ("http://" + req.headers.host !== origin) return res.writeHead(404).end();
      const key = (req.headers.authorization ?? "").replace(/^Bearer /, "");
      if (key) return same(key, agentKey) && !req.headers.origin ? await agentRequest(req, res, req.url) : res.writeHead(404).end();
      if (req.method === "GET" && req.url === page) {
        const nonce = secret();
        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8", "X-Frame-Options": "DENY",
          "Content-Security-Policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; frame-src 'self'; base-uri 'none'; form-action 'none'`,
        }).end(livePage({ title, lessonPath: lesson, nonce }));
        return;
      }
      if (req.method === "GET" && req.url === lesson) {
        // On its own the lesson could leave for another site. The page around it stops that.
        if ((req.headers["sec-fetch-dest"] ?? "iframe") !== "iframe") return res.writeHead(403).end();
        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Content-Security-Policy": "sandbox allow-scripts allow-downloads; connect-src 'none'; form-action 'none'; frame-ancestors 'self'",
        }).end(html);
        return;
      }
      if (req.method === "GET" && req.url === page + "/events") {
        const previous = events;
        if (previous) { emit("replaced", true); previous.end(); }
        ready = false;
        opened = true;
        clearTimeout(graceTimer);
        events = res;
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        res.write(": open\n\n");
        emit("listening", Boolean(waiter));
        res.on("close", () => { if (events === res) { events = null; pageLeft(); } });
        return;
      }
      if (req.method === "POST" && req.url.startsWith(page + "/") && req.headers.origin === origin) {
        const body = await readBody(req);
        const action = req.url.slice(page.length);
        if (action === "/ready") { ready = true; onReady?.(); onReady = null; }
        else if (action === "/handled") { spoken++; handled = [...handled.slice(-9), clean(body.text, 500)]; }
        else if (action === "/result") pending.get(body.id)?.resolve(body);
        else if (action === "/ask") {
          const text = clean(body.text, 500);
          spoken++;
          // Tell the page whether the agent has it. The agent stops listening the moment
          // it hears a question, so the page cannot work this out for itself.
          const heard = settleWaiter({ question: text });
          if (!heard) {
            if (questions.length >= 20) throw Error("Too many questions are waiting.");
            questions.push(text);
          }
          return send(res, 200, { heard });
        } else return res.writeHead(404).end();
        return send(res, 200, {});
      }
      res.writeHead(404).end();
    } catch (error) {
      send(res, 400, { error: String(error?.message ?? error) });
    }
  });

  return {
    agentKey,
    listen: () => new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => resolve({ port: server.address().port, url: "http://127.0.0.1:" + server.address().port + page }));
    }),
    close: () => {
      clearTimeout(graceTimer);
      settleWaiter({ closed: true });
      server.closeAllConnections();
      return new Promise(resolve => server.close(resolve));
    },
  };
}
