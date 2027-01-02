#!/usr/bin/env node
// Browser smoke test against a disposable history. Never opens caller HTML.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { comparison } from "../test/fixtures/codebase.mjs";
import { prepareCodeReview } from "../src/codebase/report.mjs";
import { renderReview } from "../src/codebase/render.mjs";
import { launch } from "./lib/browser.mjs";

let browser, clean;
try {
  const fixture = comparison({ after: fn => { clean = fn; } });
  const report = await prepareCodeReview(fixture);
  const html = join(fixture.repo, "review.html");
  writeFileSync(html, renderReview(report));
  browser = await launch();
  const page = await browser.newPage();
  const errors = [];
  page.setDefaultTimeout(process.env.CI ? 20000 : 5000);
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
  const url = pathToFileURL(html).href;
  page.on("request", r => {
    if (r.url() !== url && !r.url().startsWith("data:")) errors.push("Unexpected request " + r.url().slice(0, 80));
  });
  await page.setOfflineMode(true);
  await page.goto(url);
  await page.evaluate(() => document.fonts.ready.then(() => true));
  for (const [width, height] of [[1440, 900], [1280, 800], [1280, 720], [1100, 760]]) {
    await page.setViewport({ width, height });
    const findings = await page.evaluate(async () => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const box = s => document.querySelector(s).getBoundingClientRect();
      const issues = [];
      if (document.body.scrollWidth > innerWidth || box(".map-footer").bottom > innerHeight) issues.push("page fit");
      for (const [item, parent] of [[".search", ".files-head"], ["#filter", ".files-head"], ['[aria-current="true"]', "#tree"]]) {
        const a = box(item), b = box(parent);
        if (a.left < b.left - 1 || a.right > b.right + 1 || a.top < b.top - 1 || a.bottom > b.bottom + 1) issues.push(item);
      }
      const nodes = [...document.querySelectorAll(".node")].map(n => n.getBoundingClientRect());
      if (nodes.length !== 5) issues.push("wrong node count");
      for (const a of nodes) for (const b of nodes) {
        if (a !== b && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) issues.push("overlap");
      }
      for (const n of document.querySelectorAll(".tabs,.node span,.node small,.canvas-wrap")) {
        if (n.scrollWidth > n.clientWidth + 1) issues.push(n.className);
      }
      return issues;
    });
    assert.deepEqual(findings, [], width + "px " + findings.join(", "));
  }
  const count = selector => page.$$eval(selector, nodes => nodes.length);
  assert.equal(await count("#wires > path"), 4);
  await page.click("#revision button:first-child");
  assert.equal(await count("#wires > path"), 3);
  assert.equal(await count(".node.absent"), 1);
  await page.click("#revision button:last-child");
  await page.select("#scenario", "1");
  assert.equal(await count(".missing"), 1);
  await page.click(".node.focus");
  const upload = await page.waitForSelector(".local-source input");
  await upload.uploadFile(join(fixture.repo, "src/intake.ts"));
  await page.waitForFunction(() => document.querySelector(".local-source").textContent.includes("do not match"));
  assert.equal(await count("pre"), 0);
  await upload.uploadFile(join(fixture.repo, "src/boundary.ts"));
  await page.waitForSelector("pre .hit");
  await page.keyboard.press("Escape");
  await page.waitForSelector("pre", { hidden: true });
  await page.keyboard.press("/");
  await page.keyboard.type("wrapper.ts");
  await page.keyboard.press("Enter");
  assert.equal(await page.$eval("#path", n => n.textContent), "src/wrapper.ts");
  await page.keyboard.press("Escape");
  assert.equal(await page.$eval("#symbol", n => n.value), "allowed");

  // Exercise the Architecture Map tab and subsystem drill-down dialog.
  await page.click("#views button:last-child");
  await page.waitForSelector(".node[data-subsystem]");
  await page.click(".node[data-subsystem]");
  await page.waitForSelector("#modal[open]");
  await page.keyboard.press("Escape");

  // Second offline page: single-revision Architecture Map + Runtime Trace overlay.
  const traceReport = await prepareCodeReview({
    repo: fixture.repo,
    head: fixture.head,
    trace: {
      schema: "visualize.trace/1",
      commit: fixture.head,
      scenario: "Intake check runtime trace",
      redaction: "Inputs redacted",
      spans: [
        { file: "src/intake.ts", symbol: "intake", count: 3, status: "ok" },
        { file: "src/boundary.ts", symbol: "allowed", callerFile: "src/intake.ts", count: 3, status: "error" },
      ],
    },
  });
  const archHtml = join(fixture.repo, "arch-trace.html");
  writeFileSync(archHtml, renderReview(traceReport));
  const archUrl = pathToFileURL(archHtml).href;
  const page2 = await browser.newPage();
  page2.setDefaultTimeout(5000);
  page2.on("pageerror", e => errors.push(e.message));
  page2.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
  await page2.setOfflineMode(true);
  await page2.goto(archUrl);
  await page2.setViewport({ width: 1280, height: 800 });
  await page2.waitForSelector(".node[data-subsystem]");
  assert.ok(await page2.$$eval(".node.trace-err, .node.observed", n => n.length) >= 1, "expected observed/error trace highlight");
  assert.match(await page2.$eval("#panel", n => n.textContent), /Intake check runtime trace/);

  // V5 Demo Sequence: ask "Which paths actually ran?" -> simulate unavailable dependency -> undo -> redo -> add note -> resume in second browser tab
  const ranAns = await page2.evaluate(() => window.__codebase.ask("Which paths actually ran?"));
  assert.equal(ranAns.intent, "runtime-trace");
  assert.match(ranAns.answer, /src\/intake\.ts -> src\/boundary\.ts/);

  await page2.evaluate(() => {
    window.__codebase.simulateFault("src/boundary.ts");
    window.__codebase.act({ op: "add_note", text: "Verify boundary fallback when unavailable", author: "user" });
  });
  await page2.waitForSelector(".node.fault-source");
  assert.ok(await page2.$$eval(".fault-card", n => n.length) >= 1, "expected failure lab card");

  // Undo note & fault, then redo both
  await page2.evaluate(() => { window.__codebase.undo(); window.__codebase.undo(); });
  assert.equal(await page2.$eval("#canvas", () => window.__codebase.state().faultTarget), null);
  await page2.evaluate(() => { window.__codebase.redo(); window.__codebase.redo(); });
  const resumeHash = await page2.evaluate(() => window.__codebase.sessionHash());
  assert.ok(resumeHash.startsWith("#v5s="));
  await page2.close();

  // Second client / tab resumes exact fault simulation + note offline via portable hash
  const page3 = await browser.newPage();
  page3.setDefaultTimeout(5000);
  page3.on("pageerror", e => errors.push(e.message));
  page3.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
  await page3.setOfflineMode(true);
  await page3.goto(archUrl + resumeHash);
  await page3.setViewport({ width: 1280, height: 800 });
  await page3.waitForSelector(".node.fault-source");
  const resumedState = await page3.evaluate(() => window.__codebase.state());
  assert.equal(resumedState.faultTarget, "src/boundary.ts");
  assert.equal(resumedState.notes.length, 1);
  assert.equal(resumedState.notes[0].text, "Verify boundary fallback when unavailable");
  await page3.close();

  assert.deepEqual(errors, []);
  console.log("codebase: passed · four laptop viewports, exact revision links, outcomes, local evidence, architecture map, runtime trace, V5 Q&A/fault lab, undo/redo and cross-tab session resume");
} finally {
  try { await browser?.close(); } finally { clean?.(); }
}
