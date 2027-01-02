import { spawnSync } from "node:child_process";
import test from "node:test";
import assert from "node:assert/strict";
import puppeteer from "puppeteer-core";
import { launch } from "./browser.mjs";

test("CI only forces SwiftShader for WebGL consumers", async t => {
  t.mock.method(puppeteer, "launch", async ({args}) => ({args, process: () => null}));
  const saved = process.env.CI;
  process.env.CI = "true";
  try {
    const {args: svg} = await launch();
    assert.deepEqual(svg, ["--allow-file-access-from-files", "--font-render-hinting=none"]);
    const {args: webgl} = await launch({webgl:true});
    assert.ok(webgl.includes("--use-angle=swiftshader"));
    assert.ok(webgl.includes("--enable-unsafe-swiftshader"));
  } finally {
    if (saved === undefined) delete process.env.CI;
    else process.env.CI = saved;
  }
});

test("mixed legacy runs keep SVG and Unfold in distinct reusable browsers", async t => {
  const { sceneBrowsers } = await import("./browser.mjs");
  const closed = [];
  const create = t.mock.fn(async ({webgl}) => ({webgl, close: async () => closed.push(webgl)}));
  const pool = sceneBrowsers(create);
  const svg = await pool.forScene({});
  const unfold = await pool.forScene({look:"paper"});
  assert.equal(svg.webgl,false);
  assert.equal(unfold.webgl,true);
  assert.equal(await pool.forScene({look:"ink"}),unfold);
  assert.equal(await pool.forScene({}),svg);
  assert.equal(create.mock.callCount(),2);
  await pool.close();
  assert.deepEqual(closed,[false,true]);
});

// Google's updater does this to Chrome on macOS: a grandchild keeps the output pipe after its parent exits.
test("a program left behind by Chrome cannot keep a finished check running", { skip: process.platform === "win32" }, () => {
  const script = release => `
    import { spawn } from "node:child_process";
    import { releasePipes } from ${JSON.stringify(new URL("./browser.mjs", import.meta.url).href)};
    const chrome = spawn("sh", ["-c", "sleep 6 & exit 0"]);
    if (${release}) releasePipes({ process: () => chrome });
    chrome.stdout.resume(); chrome.stderr.resume();`;
  const run = release => {
    const started = performance.now();
    const { status, signal } = spawnSync(process.execPath, ["--input-type=module", "-e", script(release)], { timeout: 3000, stdio: "ignore" });
    return { status, signal, ms: performance.now() - started };
  };
  assert.equal(run(false).signal, "SIGTERM", "the fixture must reproduce the hang");
  assert.equal(run(true).status, 0);
});
