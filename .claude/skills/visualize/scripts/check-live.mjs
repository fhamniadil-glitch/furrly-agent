#!/usr/bin/env node
// Talk to an open lesson through the real command, the real page and Chrome.
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { compileSpecToStudio } from "../src/spec/compile.mjs";
import { launch } from "./lib/browser.mjs";

const ROOT = join(import.meta.dirname, "..");
const tmp = mkdtempSync(join(tmpdir(), "vz-check-live-"));
// A private folder, so this check never takes over a lesson you have open.
const env = { ...process.env, TMPDIR: tmp, TEMP: tmp, TMP: tmp };
const run = promisify(execFile);
const shots = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;

async function live(...args) {
  try { return JSON.parse((await run(process.execPath, [join(ROOT, "scripts/live.mjs"), ...args], { env })).stdout); }
  catch (error) { return { refused: String(error.stdout + error.stderr) }; }
}
const edit = value => ["--edit", JSON.stringify(value)];
const view = value => edit({ op: "set_view", ...value });

async function withLesson(browser, name, check) {
  const spec = JSON.parse(readFileSync(join(ROOT, "examples/specs", name + ".spec.json"), "utf8"));
  const scenePath = spec.visual.view === "scene" ? join(ROOT, "examples/specs", name + ".scene.mjs") : null;
  const html = join(tmp, name + ".html");
  const built = compileSpecToStudio(spec, { strictVisual: true, scenePath });
  writeFileSync(html, built);
  const server = spawn(process.execPath, [join(ROOT, "scripts/live.mjs"), "open", html, "--no-browser"], { env, stdio: ["ignore", "pipe", "inherit"] });
  const page = await browser.newPage();
  page.setDefaultTimeout(process.env.CI ? 30_000 : 8_000);
  try {
    const url = await new Promise((resolve, reject) => {
      server.stdout.on("data", data => { const found = String(data).match(/http:\S+/); if (found) resolve(found[0]); });
      server.once("exit", () => reject(Error("The live server stopped early.")));
    });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    // Chrome logs this for any sandboxed frame that contains an autofocus button.
    page.on("console", m => { if (m.type() === "error" && !/Blocked autofocusing/.test(m.text())) errors.push(m.text()); });
    page.on("request", r => { if (!/^(http:\/\/127\.0\.0\.1:|data:|blob:)/.test(r.url())) errors.push("Unexpected request: " + r.url()); });
    await page.setViewport({ width: 1280, height: 720 });
    await page.goto(url);
    await page.waitForFunction(() => /agent is not listening/.test(document.getElementById("reply").dataset.hint));
    const frame = page.frames().find(f => f !== page.mainFrame());
    await check({ page, frame, spec });
    assert.deepEqual(errors, [], name + " errors");
    assert.equal(readFileSync(html, "utf8"), built, "the saved lesson never changes");
  } finally {
    await page.close();
    const gone = new Promise(resolve => server.once("exit", resolve));
    server.kill();
    await gone;
  }
}

let browser;
try {
  browser = await launch({ webgl: true });
  await withLesson(browser, "jet-engine", async ({ page, frame }) => {
    const settle = () => frame.evaluate(() => { window.__studio.settle(40, 0.08); });
    const labels = () => frame.$$eval('.sd-callout-chip[data-visible="true"]', chips => chips.map(c => c.textContent));
    const shown = async () => {
      await settle();
      return frame.evaluate(() => {
        const stage = document.getElementById("studio-canvas").__studioStage;
        return { bounds: stage.getSubjectBounds(), parts: stage.getRegisteredIds().filter(id => stage.projectAnchor(id).visible), w: innerWidth, h: innerHeight };
      });
    };
    const shot = async name => { if (shots) { await settle(); await page.screenshot({ path: join(shots, name + ".png") }); } };

    const current = async () => (await live("state")).state;
    const solid = () => frame.evaluate(() => {
      let least = 1;
      document.getElementById("studio-canvas").__studioStage.scene.getObjectByName("part_shaft").traverse(o => { if (o.material?.metalness !== undefined) least = Math.min(least, o.material.opacity); });
      return least;
    });
    const typed = async text => { await page.type("#ask", text); await page.keyboard.press("Enter"); };
    const replied = text => page.waitForFunction(want => document.getElementById("reply").textContent === want, {}, text);
    const all = (await current()).parts.map(p => p.id);

    // Plain requests need no agent. Nobody is listening here.
    await typed("Take the casting off");
    await replied("Bypass cowling and Core casing are off.");
    assert.deepEqual((await shown()).parts.sort(), all.filter(id => !["nacelle", "core_casing"].includes(id)).sort());
    await shot("casing");
    await typed("Put the casing back on");
    await replied("Bypass cowling and Core casing are back.");
    assert.equal((await current()).scene, null);
    await typed("throttle to 40");
    await frame.waitForFunction(() => window.__studio.state().params.throttlePct === 40);
    await typed("undo");
    await frame.waitForFunction(() => window.__studio.state().params.throttlePct === 85);

    // A what-if shows its causes in order, with numbers from the model, clear of everything else.
    await typed("What if airflow is restricted?");
    await frame.waitForSelector("#sd-causes .sd-cause[data-on]");
    assert.equal(await frame.$$eval(".sd-cause[data-on]", n => n.length < 5), true, "the chain unfolds");
    await frame.waitForFunction(() => document.querySelectorAll(".sd-cause[data-on]").length === 5, { timeout: 20_000 });
    assert.deepEqual((await current()).whatIf.links.map(l => l.before + " " + l.after), ["100% 70%", "22.3 g/kg 31.9 g/kg", "1,589 K 1,919 K", "100% 80%", "100% 75%"]);
    const overlaps = () => frame.evaluate(() => {
      window.__studio.settle(60, 0.08);
      const mine = document.getElementById("sd-causes").getBoundingClientRect();
      const hits = r => r.width && r.left < mine.right && r.right > mine.left && r.top < mine.bottom && r.bottom > mine.top;
      const model = document.getElementById("studio-canvas").__studioStage.getSubjectBounds();
      return [...document.querySelectorAll(".sd-brand,.sd-challenge,.sd-tune,.sd-dock,.sd-callout-chip,.sd-steps")].filter(n => hits(n.getBoundingClientRect())).map(n => n.className)
        .concat(hits({ ...model, width: 1 }) ? ["model"] : []);
    });
    await frame.evaluate(() => window.__studio.toggleControls(true));
    assert.deepEqual(await overlaps(), []);
    await shot("what-if");
    await live("send", ...view({ step: 6 }));
    assert.deepEqual(await overlaps(), [], "also beside the challenge");
    await live("send", "--undo", "1", ...view({ params: { inletBlockedPct: 10 } }));
    assert.match(await frame.$eval(".sd-cause[data-same]", n => n.textContent), /100%The gas stays within the limit/);
    await live("send", "--undo", "1");
    await typed("undo");
    await frame.waitForSelector("#sd-causes", { hidden: true });
    assert.equal((await current()).whatIf, null);

    // The one just asked about shows, even while another is still on. The engine really stops.
    await live("send", ...view({ params: { inletBlockedPct: 20 } }));
    await typed("What if one of the turbine stop moving?");
    await frame.waitForFunction(() => /turbine stops/.test(document.getElementById("sd-causes").textContent));
    await frame.waitForFunction(() => document.querySelectorAll(".sd-cause[data-on]").length === 4, { timeout: 20_000 });
    const stopped = await current();
    assert.deepEqual(stopped.whatIf.links.map(l => l.after), ["0%", "0%", "0%", "0%"]);
    assert.deepEqual(stopped.readouts.map(r => r.value), ["none", "none", "1x", "none"]);
    assert.deepEqual(await overlaps(), []);
    await shot("stopped");
    await typed("undo");
    await frame.waitForFunction(() => /intake is blocked/.test(document.getElementById("sd-causes").textContent));
    await live("send", "--undo", "1");

    // Two engines side by side. The table, the picture and the sliders all follow.
    assert.ok(!all.includes("propeller"), "a part that is not here is not offered");
    await typed("Only the compressor");
    await replied("Compressor. Raises the pressure of the air entering the core.");
    await typed("Compare it with a turboprop");
    await frame.waitForSelector(".sd-versus");
    const beside = await current();
    assert.equal(beside.variant, "turboprop");
    assert.equal(beside.scene, null);
    assert.ok(beside.parts.some(p => p.id === "propeller"));
    assert.deepEqual(beside.whatIf.rows.map(r => [r.a, r.b]), [["142 kg/s", "1,020 kg/s"], ["304 km/h", "42 km/h"], ["77%", "96%"], ["in a casing", "90%"]]);
    assert.deepEqual(await overlaps(), []);
    assert.deepEqual((await labels()).sort(), ["1.3 m fan in a casing", "3.9 m open propeller"]);
    assert.deepEqual(await frame.$$eval(".sd-control", nodes => nodes.filter(n => n.offsetWidth).map(n => n.textContent.trim().split(" km")[0])), ["Flight speed500"]);
    const wide = (await shown()).bounds;
    assert.ok(wide.left > 300 && wide.right < 1280, "both engines are in view");
    await shot("turboprop");
    // A step that shows only some parts must not hide the second engine.
    await live("send", ...view({ step: 4, variant: "turboprop" }));
    assert.ok((await shown()).parts.includes("propeller") && (await shown()).parts.includes("nacelle"));
    assert.deepEqual(await overlaps(), []);
    await live("send", "--undo", "1");
    await typed("flight speed to 850");
    await frame.waitForFunction(() => /shock losses/.test(document.querySelector(".sd-versus").textContent) && !document.querySelector(".sd-versus-wins"));

    // The same picture and numbers in other words.
    const numbers = async () => (await current()).whatIf.rows.map(r => [r.a, r.b].map(v => /\d/.test(v) && v));
    const before = await numbers();
    // The reader can ask for another level, so its buttons wait until someone does.
    assert.equal(await frame.$(".sd-depth"), null, "no level buttons before anyone asks");
    await typed("Explain it like I'm twelve");
    await frame.waitForFunction(() => /Fan or propeller/.test(document.getElementById("sd-causes").textContent));
    assert.deepEqual(await numbers(), before);
    assert.equal(await frame.$eval('.sd-depth [aria-pressed="true"]', n => n.dataset.depth), "twelve", "the buttons lead back");
    await shot("twelve-turboprop");
    await live("send", ...view({ variant: "airliner", step: 3 }));
    await frame.waitForFunction(() => /this much of the push now: 80%/.test(document.querySelector(".sd-depth-words")?.textContent));
    await typed("air around to 1");
    await frame.waitForFunction(() => /this much of the push now: 35%/.test(document.querySelector(".sd-depth-words").textContent));
    assert.deepEqual(await overlaps(), []);
    assert.deepEqual((await labels()).sort(), ["Outer cover", "Push from the fan"]);
    await shot("twelve");
    await typed("Only the air squeezer");
    await frame.waitForFunction(() => document.querySelector(".sd-callout-chip")?.textContent === "Air squeezer");
    await typed("undo");
    await typed("Show me the equations");
    await frame.waitForSelector(".sd-formula math mfrac");
    for (let step = 0; step < 7; step++) {
      await live("send", ...view({ step }));
      assert.deepEqual(await overlaps(), [], "engineer, step " + (step + 1));
      assert.equal(await frame.$$eval(".sd-formula math", nodes => nodes.every(n => n.getBoundingClientRect().width < 288)), true, "the equations fit");
    }
    await shot("engineer");
    await typed("explain it normally");
    await frame.waitForSelector("#sd-causes", { hidden: true });
    assert.equal(await frame.$eval(".sd-step-name", n => n.textContent), "Overview");
    await live("send", ...view({ variant: "airliner", step: 0 }));

    // Anything else goes to the agent, with the picture and what was already done.
    const question = live("wait");
    await new Promise(resolve => setTimeout(resolve, 400));
    await typed("Why is there a shaft?");
    const heard = await question;
    assert.equal(heard.question, "Why is there a shaft?");
    assert.deepEqual(heard.alreadyDone, ["undo", "Only the compressor", "Compare it with a turboprop", "flight speed to 850", "Explain it like I'm twelve", "air around to 1", "Only the air squeezer", "undo", "Show me the equations", "explain it normally"], "the last ten");
    assert.equal(heard.state.parts.length, all.length);
    assert.equal(heard.lesson.steps.length, 7);
    const hinted = text => page.waitForFunction(want => document.getElementById("reply").dataset.hint === want, {}, text);
    await hinted("“Why is there a shaft?” Working on it…");
    await settle();
    assert.ok(await solid() < 0.5, "the engine is drawn as outlines while the agent works");
    await shot("working");
    await live("send", "--progress", "Tracing the shaft…");
    await hinted("“Why is there a shaft?” Tracing the shaft…");
    // A second question while the agent is busy must not look unheard.
    await typed("And the turbine?");
    await hinted("“And the turbine?” Working on it…");
    assert.equal((await live("wait")).question, "And the turbine?");
    await live("send", "--say", "The turbine turns the fan through it.");
    await replied("The turbine turns the fan through it.");
    await frame.evaluate(() => window.__studio.settle(90, 0.08));
    assert.equal(await solid(), 1, "and is solid again with the answer");

    const only = { hidden: all.filter(id => id !== "compressor"), frame: ["compressor"] };
    await live("send", ...view({ scene: only }));
    const { bounds, parts, w, h } = await shown();
    assert.deepEqual(parts, ["compressor"]);
    assert.ok(bounds.left > 0 && bounds.right < w && bounds.top > 60 && bounds.bottom < h - 100, "the framed part is clear of the controls " + JSON.stringify(bounds));
    assert.ok(bounds.h > 0.4 * h, "the framed part fills the page");
    assert.deepEqual(await labels(), ["Axial compressor"]);
    await shot("compressor");

    // Moving a slider must not pull the camera back.
    const pose = () => frame.evaluate(() => document.getElementById("studio-canvas").__studioStage.camera.position.toArray().map(n => n.toFixed(3)));
    const held = await pose();
    await live("send", ...view({ params: { throttlePct: 40 } }));
    await settle();
    assert.deepEqual(await pose(), held);

    // One press undoes one change, on the page or from the agent.
    await live("send", "--say", "Throttle down.");
    await page.waitForFunction(() => document.getElementById("reply").textContent === "Throttle down.");
    await page.click("#undo");
    assert.equal(await page.$eval("#reply", n => n.textContent), "", "words about the old picture are gone");
    await frame.waitForFunction(() => window.__studio.state().params.throttlePct === 85);
    assert.equal((await live("send", "--undo", "1")).scene ?? null, null);
    assert.deepEqual((await shown()).parts.sort(), [...all].sort());

    const compared = await live("send", ...edit({ op: "set_baseline", label: "Airliner" }), ...view({ params: { bypassRatio: 1 } }));
    assert.equal(compared.readouts.find(r => r.id === "fanPushPct").value, "35%");
    assert.match(await page.$eval("#changes", n => n.textContent), /Fan push 80% → 35%/);
    await shot("compare");

    // The finish changes the solid parts and comes back exactly.
    const metal = () => frame.evaluate(() => {
      const found = [];
      document.getElementById("studio-canvas").__studioStage.scene.getObjectByName("part_shaft").traverse(o => { if (o.material?.metalness !== undefined) found.push([o.material.metalness, o.material.color.getHex()]); });
      return found[0];
    });
    await settle();
    const clay = await metal();
    await live("send", ...view({ theme: "dark", scene: { finish: "steel" } }));
    await settle();
    assert.ok((await metal())[0] > 0.75);
    await shot("steel");
    await live("send", "--undo", "1");
    await settle();
    assert.deepEqual(await metal(), clay);
    const { revision } = await current();

    // Bad requests change nothing and say why.
    for (const [bad, reason] of [
      [{ op: "set_view", scene: { hidden: ["wings"] } }, /must list parts from: .*nacelle/],
      [{ op: "set_view", params: { bypassRatio: 99 } }, /ranges and steps/],
      [{ op: "run_code", code: "alert(1)" }, /supported op/],
    ]) {
      const answer = await live("send", "--say", "Never shown", ...edit(bad));
      assert.match(answer.refused, reason);
    }
    assert.equal((await current()).revision, revision);
    assert.doesNotMatch(await page.$eval("#reply", n => n.textContent), /Never shown/);

    // The reader moving on returns to the authored picture.
    await live("send", ...view({ scene: only }));
    await frame.evaluate(() => window.__studio.seekStep(5));
    const moved = (await live("state")).state;
    assert.equal(moved.step, 5);
    assert.equal(moved.scene, null);
    assert.ok((await shown()).parts.includes("turbine"));
    // A rebuilt lesson replaces this one in the same tab and keeps the settings.
    await live("send", ...view({ step: 0, theme: "dark", params: { bypassRatio: 3 }, scene: { hidden: ["fan"] } }));
    await run(process.execPath, [join(ROOT, "scripts/live.mjs"), "open", join(tmp, "jet-engine.html")], { env });
    const kept = await current();
    assert.deepEqual([kept.theme, kept.params.bypassRatio, kept.scene, kept.canUndo], ["dark", 3, { hidden: ["fan"] }, true]);
    console.log("live: passed · jet engine instant requests, outlines, swap, question, answer, frame, compare, undo and refusals");
  });

  // A flat chart has no parts to frame. It must refuse and stay as it was.
  await withLesson(browser, "compound-growth", async () => {
    const { state } = await live("state");
    const answer = await live("send", ...view({ scene: { frame: [state.parts[0].id] } }));
    assert.match(answer.refused, /cannot (hide or )?frame parts/);
    const after = (await live("state")).state;
    assert.equal(after.scene, null);
    assert.deepEqual(after.params, state.params);
    console.log("live: passed · a chart refuses to frame parts and keeps its state");
  });
} finally {
  await browser?.close();
  rmSync(tmp, { recursive: true, force: true });
}
