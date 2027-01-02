#!/usr/bin/env node
// Open a signed lesson in the real review viewer and prove that it runs.
// Uses throwaway keys in a disposable trust root, never the checkout registry.
import { spawn } from "node:child_process";
import { get } from "node:http";
import { createHash, generateKeyPairSync } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { launch } from "./lib/browser.mjs";

const ROOT = resolve(import.meta.dirname, "..");
const AUTHOR = "publisher";
const digest = input => createHash("sha256").update(input).digest("hex");
function must(ok, message) { if (!ok) throw Error("review viewer: " + message); }

const dir = mkdtempSync(join(tmpdir(), "vz-review-viewer-"));
const load = path => import(pathToFileURL(join(dir, path)));
let browser;

async function open(args, inspect) {
  const child = spawn(process.execPath, ["scripts/review-viewer.mjs", ...args], { cwd: dir, stdio: ["ignore", "pipe", "inherit"] });
  try {
    const url = await new Promise((ok, fail) => {
      child.stdout.once("data", data => ok(String(data).trim()));
      child.once("exit", code => fail(Error("viewer exited with " + code)));
      setTimeout(() => fail(Error("viewer did not start")), 20_000).unref();
    });
    return await inspect(url);
  } finally { child.kill(); }
}

try {
  for (const path of ["src", "domains", "scripts", "gallery/catalog/taxonomy.json"]) {
    cpSync(join(ROOT, path), join(dir, path), { recursive: true });
  }
  symlinkSync(join(ROOT, "node_modules"), join(dir, "node_modules"), "dir");
  mkdirSync(join(dir, "trust"));
  const { compileSpecToStudio } = await load("src/spec/compile.mjs");
  const { attest } = await load("src/review/attestation.mjs");
  const { benchmarkStatus } = await load("src/review/benchmarks.mjs");
  const { EXPECTED_SHOTS } = await load("src/review/review-record.mjs");
  browser = await launch({ webgl: true });

  // One lesson with a registered domain benchmark and one without.
  for (const name of ["transformer-attention", "pid-control"]) {
    const spec = JSON.parse(readFileSync(join(ROOT, "examples/specs", name + ".spec.json"), "utf8"));
    const html = Buffer.from(compileSpecToStudio(spec, { strictVisual: true }));
    const domain = spec.domain ?? "general";
    const reviewers = ["conceptual", "visual"].map(role => ({ role, ...generateKeyPairSync("ed25519") }));
    writeFileSync(join(dir, "trust/reviewers.json"), JSON.stringify({ reviewers: reviewers.map(({ role, publicKey }) => ({
      id: "tester-" + role, github: "tester-" + role + "-gh", roles: [role], domains: [domain], validFrom: "2000-01-01", expires: "2099-01-01",
      publicKey: publicKey.export({ type: "spki", format: "pem" }),
    })) }));
    const benchmark = spec.domain ? benchmarkStatus(spec.domain)?.digest : null;
    const record = {
      publicationAuthor: AUTHOR, sceneId: spec.id, reviewer: "independent", round: 1,
      ...(benchmark ? { benchmarkDigest: benchmark } : {}),
      htmlSha256: digest(html), modelSha256: digest(JSON.stringify(spec)),
      shotSha256s: Object.fromEntries(EXPECTED_SHOTS.map(shot => [shot, digest(shot)])),
      visual: { status: "pass", summary: "Labels and geometry checked", blockers: [] },
      conceptual: {
        status: "pass", summary: "References checked", blockers: [], meaning: {},
        claimChecks: Object.fromEntries(spec.claims.map(c => [c.id, { verdict: "supported", reason: "Tested reference for " + c.id }])),
        caseChecks: Object.fromEntries((spec.evidence?.cases ?? []).map(c => [c.id, "Recalculated state " + c.id])),
        stepChecks: spec.steps.map((_, i) => "Verified step " + i + " against the model"),
      },
    };
    const signatures = reviewers.map(({ role, privateKey }) => attest(record, role, domain, privateKey, "2020-01-01T00:00:00Z"));
    writeFileSync(join(dir, "lesson.html"), html);
    writeFileSync(join(dir, "tampered.html"), Buffer.concat([html, Buffer.from(" ")]));
    writeFileSync(join(dir, "spec.json"), JSON.stringify(spec));
    writeFileSync(join(dir, "review.json"), JSON.stringify({ ...record, signatures }));

    await open(["lesson.html", "spec.json", "review.json", AUTHOR], async url => {
      const lesson = url + "/" + record.htmlSha256;
      must((await fetch(lesson)).status === 404, "served a lesson before verifying it");
      const status = headers => new Promise((ok, fail) => get(url, { headers }, res => { res.resume(); ok(res.statusCode); }).on("error", fail));
      must(await status({ host: "attacker.example" }) === 404, "answered to another host name");
      const page = await browser.newPage(), errors = [];
      page.on("pageerror", error => errors.push(error.message));
      page.on("console", message => /Content Security Policy/i.test(message.text()) && errors.push(message.text().slice(0, 200)));
      await page.setViewport({ width: 1440, height: 900 });
      await page.goto(url, { waitUntil: "load" });
      must(await page.$eval("body", body => body.dataset.state) === "approved", name + " was not approved");
      const frame = page.frames().find(f => f !== page.mainFrame());
      must(frame, name + " has no lesson frame");
      // A blocked script leaves the page chrome in place, so wait for the player itself.
      await frame.waitForFunction(() => globalThis.__studio?.state().telemetry.length > 0, { timeout: 20_000 })
        .catch(() => { throw Error("review viewer: " + name + " never started. " + errors.join(" | ")); });
      must(await page.$eval("iframe", el => el.getAttribute("sandbox")) === "allow-scripts", "lesson frame has extra permissions");
      must(!errors.length, name + ": " + errors.join(" | "));
      must(await frame.evaluate(() => {
        try { return !parent.document; } catch { return true; }
      }), name + " can reach the viewer page");
      await page.close();

      must((await fetch(lesson, { headers: { "sec-fetch-dest": "document" } })).status === 403, "opened a lesson outside the viewer");
      const first = await fetch(lesson);
      must(/^sandbox allow-scripts;/.test(first.headers.get("content-security-policy") ?? ""), "lesson address is not sandboxed");
      must(digest(Buffer.from(await first.arrayBuffer())) === record.htmlSha256, "served bytes differ from the signed lesson");
      // Editing the file afterwards must not swap in an unverified page.
      writeFileSync(join(dir, "lesson.html"), readFileSync(join(dir, "tampered.html")));
      const later = Buffer.from(await (await fetch(lesson)).arrayBuffer());
      must(digest(later) === record.htmlSha256, "served an edited lesson after approval");
      must(/data-state="blocked"/.test(await (await fetch(url)).text()), "approved an edited lesson on reload");
      must((await fetch(lesson)).status === 404, "kept serving a lesson after verification failed");
      writeFileSync(join(dir, "lesson.html"), html);
      must(/data-state="approved"/.test(await (await fetch(url)).text()), "refused the restored lesson");
      writeFileSync(join(dir, "spec.json"), "{");
      must((await fetch(url)).status === 400 && (await fetch(lesson)).status === 404, "kept serving a lesson after a failed check");
      writeFileSync(join(dir, "spec.json"), JSON.stringify(spec));
    });

    await open(["tampered.html", "spec.json", "review.json", AUTHOR], async url => {
      const text = await (await fetch(url)).text();
      must(/data-state="blocked"/.test(text) && !/<iframe|<script/.test(text), "opened a tampered " + name);
      must((await fetch(url + "/" + digest(readFileSync(join(dir, "tampered.html"))))).status === 404, "served a tampered " + name);
    });
  }
  console.log("review viewer: passed · 2 signed lessons run in the viewer, exact bytes served, tampering blocked before and after approval");
} finally {
  await browser?.close();
  rmSync(dir, { recursive: true, force: true });
}
