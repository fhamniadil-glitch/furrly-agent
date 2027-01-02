import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { validateExportArtifact } from "../src/validation/export-gate.mjs";
import { buildReviewBrief, verifyReviewFile } from "./studio-review.mjs";
import { extractStudioConfigFromHtml } from "./studio-voice.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const NEW_STUDIO = join(ROOT, "scripts", "new-studio.mjs");
const TMP_ROOT = mkdtempSync(join(tmpdir(), "viz-studio-test-"));

after(() => {
  rmSync(TMP_ROOT, { recursive: true, force: true });
});

describe("scripts/new-studio.mjs 2-Engine scaffolder", () => {
  const cases = [
    {
      engine: "A",
      slug: "perfume-atomizer-demo",
      topic: "Perfume Venturi atomizer",
      kit: "engine-a.ts",
      hint: "Drag to orbit · Scroll to zoom",
      primitives: ["createStudioStage", "cutawayCylinder", "baseMount"],
    },
    {
      engine: "A",
      slug: "planetary-gear-demo",
      topic: "Planetary gear transmission",
      kit: "engine-a.ts",
      hint: "Drag to orbit · Scroll to zoom",
      primitives: ["createStudioStage", "cutawayCylinder", "baseMount"],
    },
    {
      engine: "C",
      slug: "raft-demo",
      topic: "Walk me through the Raft consensus protocol",
      kit: "engine-c.ts",
      hint: "",
      primitives: ["createEditorialStage", "withShortKeys", "setStep", "strip", "track", "arcLink"],
    },
  ];

  for (const tc of cases) {
    it(`scaffolds and builds a valid Engine ${tc.engine} project for "${tc.topic}"`, () => {
      const projDir = join(TMP_ROOT, tc.slug);
      const stdout = execFileSync(
        process.execPath,
        [NEW_STUDIO, tc.slug, "--topic", tc.topic, "--dir", projDir],
        { encoding: "utf8", cwd: ROOT },
      );

      assert.match(stdout, new RegExp(`Engine ${tc.engine}`), `Expected Engine ${tc.engine} in output:\n${stdout}`);
      assert.match(stdout, /Primitives:/);
      // Next steps must print exact resolved absolute paths to <skill>/scripts/...
      assert.ok(
        stdout.includes(join(ROOT, "scripts", "check-studio.mjs")),
        `Expected resolved check-studio.mjs path in Next steps:\n${stdout}`,
      );
      assert.ok(
        stdout.includes(join(ROOT, "scripts", "studio-review.mjs")),
        `Expected resolved studio-review.mjs path in Next steps:\n${stdout}`,
      );
      assert.ok(
        stdout.includes(join(ROOT, "scripts", "studio-voice.mjs")),
        `Expected resolved studio-voice.mjs path in Next steps:\n${stdout}`,
      );
      assert.match(stdout, /check-studio\.mjs .* --shots /);
      assert.match(stdout, /studio-review\.mjs brief /);
      assert.match(stdout, /studio-review\.mjs verify /);
      assert.match(stdout, /studio-voice\.mjs --from-html /);

      for (const file of ["model.mjs", "model.test.mjs", "scene.mjs", "build.mjs"]) {
        assert.ok(existsSync(join(projDir, file)), `Missing generated ${file}`);
      }

      // 1. Generated model.test.mjs must pass cleanly under node --test
      execFileSync(process.execPath, ["--test", join(projDir, "model.test.mjs")], {
        stdio: "pipe",
        cwd: ROOT,
      });

      // 2. Generated scene.mjs and build.mjs must pass syntax checks and satisfy Studio contract
      execFileSync(process.execPath, ["--check", join(projDir, "scene.mjs")], { stdio: "pipe" });
      execFileSync(process.execPath, ["--check", join(projDir, "build.mjs")], { stdio: "pipe" });

      const sceneSrc = readFileSync(join(projDir, "scene.mjs"), "utf8");
      assert.ok(sceneSrc.includes(tc.kit), `scene.mjs must import ${tc.kit}`);
      assert.ok(sceneSrc.includes("globalThis.STUDIO_SCENE = { mount }"), "scene.mjs must export STUDIO_SCENE");
      assert.ok(
        sceneSrc.includes(`engineKind: ${JSON.stringify(tc.engine)}`),
        `scene.mjs must expose engineKind: "${tc.engine}"`,
      );
      assert.ok(sceneSrc.includes("getRegisteredIds()"), "scene.mjs must expose getRegisteredIds()");
      assert.ok(sceneSrc.includes("getCameraPresets()"), "scene.mjs must expose getCameraPresets()");
      for (const prim of tc.primitives) {
        assert.ok(sceneSrc.includes(prim), `scene.mjs for Engine ${tc.engine} must use ${prim}`);
      }

      const buildSrc = readFileSync(join(projDir, "build.mjs"), "utf8");
      assert.ok(!buildSrc.includes(JSON.stringify(ROOT)), "Builds must not embed a local checkout path");
      assert.ok(buildSrc.includes(`hint: ${JSON.stringify(tc.hint)}`), `build.mjs must set hint to ${JSON.stringify(tc.hint)}`);

      // Without sources the build stops and says what is missing.
      assert.throws(() => execFileSync(process.execPath, [join(projDir, "build.mjs")], { stdio: "pipe" }),
        err => /Finish the research before building/.test(String(err.stderr)));

      // 3. Running build.mjs WITHOUT --out for an external --dir must write into <dir>/dist/<slug>.html (never repo dist/)
      execFileSync(process.execPath, [join(projDir, "build.mjs"), "--preview"], {
        stdio: "pipe",
        cwd: TMP_ROOT,
      });
      const defaultExternalOut = join(projDir, "dist", `${tc.slug}.html`);
      assert.ok(existsSync(defaultExternalOut), `Expected default external HTML at ${defaultExternalOut}`);

      // 4. Also verify explicit --out works and inspect extracted STUDIO_CONFIG
      const outHtml = join(TMP_ROOT, `${tc.slug}.html`);
      execFileSync(process.execPath, [join(projDir, "build.mjs"), "--preview", "--out", outHtml], {
        stdio: "pipe",
        cwd: ROOT,
      });
      assert.ok(existsSync(outHtml), `Expected built HTML at ${outHtml}`);

      const html = readFileSync(outHtml, "utf8");
      assert.ok(html.startsWith("<!doctype html>"));
      assert.ok(html.includes("STUDIO_CONFIG"));
      assert.ok(html.includes("STUDIO_SCENE"));
      assert.ok(html.includes("simModel"));
      const query = tc.engine === "C" ? "(max-width: 959px)" : "(max-width: 700px)";
      assert.ok(html.includes("@media " + query), "Compact controls have a responsive layout");
      assert.ok(html.includes('matchMedia("' + query), "Challenge dialog follows the controls");
      if (tc.hint) {
        assert.ok(html.includes(tc.hint), `Expected HTML to include hint "${tc.hint}"`);
      } else {
        assert.ok(!html.includes("Drag to orbit"), "Engine C HTML must not include 3D orbit hint");
      }

      const cfg = extractStudioConfigFromHtml(html);
      assert.equal(cfg.sceneId, tc.slug);
      assert.equal(cfg.engine, tc.engine);
      assert.equal(cfg.mode, tc.slug === "raft-demo" ? "studio" : "interactive");
      if (tc.slug === "raft-demo") {
        execFileSync(process.execPath, [join(projDir, "build.mjs"), "--preview", "--mode", "interactive", "--out", outHtml]);
        const other = extractStudioConfigFromHtml(readFileSync(outHtml, "utf8"));
        assert.deepEqual(other, { ...cfg, mode: "interactive" });
      }
      assert.match(cfg.title, /^Draft · /);
      assert.equal(cfg.evidence, undefined);
      const evidence = JSON.parse(readFileSync(join(projDir, "evidence.json"), "utf8"));
      assert.equal(evidence.draft, true);
      assert.deepEqual(evidence.picture, { parts: [] }, "a new project starts with an empty picture note");
      assert.equal(evidence.version, 2);
      assert.deepEqual(evidence.coverage, []);
      assert.deepEqual(evidence.cases, []);
      assert.match(stdout, /evidence-sources\.mjs .* --sources /);
      assert.match(stdout, /--evidence --shots/);
      assert.equal(cfg.steps.length, 3);
      assert.equal(cfg.variants.length, 2);
      assert.ok(cfg.telemetry.length >= 2);
      assert.ok(cfg.controls.length >= 1);
      assert.ok(cfg.steps.some((s) => Boolean(s.tryOut)), "Expected at least one verified micro-challenge");

      if (tc.engine === "C") {
        for (const step of cfg.steps) {
          assert.ok(
            Array.isArray(step.callouts) && step.callouts.length <= 1,
            `Engine C starter step ${step.step} must use max 1 callout, got ${step.callouts?.length}`,
          );
          for (const c of step.callouts) {
            assert.ok(
              c.place === "top" || c.place === "bottom",
              `Engine C starter callout "${c.label}" must specify place: "top" or "bottom", got ${c.place}`,
            );
          }
        }
      }
    });
  }

  it("refuses silent low-confidence guessing without --engine and succeeds when --engine C is passed", () => {
    const dirFail = join(TMP_ROOT, "flib-fail");
    assert.throws(
      () =>
        execFileSync(
          process.execPath,
          [NEW_STUDIO, "flib-fail", "--topic", "flibbertigibbet", "--dir", dirFail],
          { stdio: "pipe", cwd: ROOT },
        ),
      (err) =>
        err.status !== 0 &&
        /--engine A/i.test(String(err.stderr || "")) &&
        /--engine C/i.test(String(err.stderr || "")),
    );
    assert.equal(existsSync(dirFail), false, "Refused scaffold must not create target directory");

    const dirOk = join(TMP_ROOT, "flib-ok");
    const stdout = execFileSync(
      process.execPath,
      [NEW_STUDIO, "flib-ok", "--topic", "flibbertigibbet", "--engine", "C", "--dir", dirOk],
      { encoding: "utf8", cwd: ROOT },
    );
    assert.match(stdout, /Engine C/);
    assert.ok(existsSync(join(dirOk, "scene.mjs")));
    execFileSync(process.execPath, ["--test", join(dirOk, "model.test.mjs")], { stdio: "pipe", cwd: ROOT });
    execFileSync(process.execPath, [join(dirOk, "build.mjs"), "--preview"], { stdio: "pipe", cwd: TMP_ROOT });
    assert.ok(existsSync(join(dirOk, "dist", "flib-ok.html")));
  });

  it("honors explicit --engine overrides including 3d/2d aliases and rejects retired Engine B", () => {
    const dir3d = join(TMP_ROOT, "override-3d");
    const out3d = execFileSync(
      process.execPath,
      [NEW_STUDIO, "override-3d", "--topic", "LRU cache", "--engine", "3d", "--dir", dir3d],
      { encoding: "utf8", cwd: ROOT },
    );
    assert.match(out3d, /Engine A/);
    assert.ok(readFileSync(join(dir3d, "scene.mjs"), "utf8").includes("engine-a.ts"));

    const dir2d = join(TMP_ROOT, "override-2d");
    const out2d = execFileSync(
      process.execPath,
      [NEW_STUDIO, "override-2d", "--topic", "Turbofan jet engine", "--engine", "2d", "--dir", dir2d],
      { encoding: "utf8", cwd: ROOT },
    );
    assert.match(out2d, /Engine C/);
    assert.ok(readFileSync(join(dir2d, "scene.mjs"), "utf8").includes("engine-c.ts"));

    const dirB = join(TMP_ROOT, "override-b");
    assert.throws(
      () =>
        execFileSync(
          process.execPath,
          [NEW_STUDIO, "override-b", "--topic", "Heat pump", "--engine", "B", "--dir", dirB],
          { stdio: "pipe", cwd: ROOT },
        ),
      (err) => err.status !== 0 && /2-Engine architecture/i.test(String(err.stderr || "")),
    );
  });
});

describe("opening view flags", () => {
  it("keeps a silent walkthrough free of cached voice clips unless explicitly enabled", () => {
    const folder = join(TMP_ROOT, "silent-guide");
    const out = join(folder, "lesson.html");
    const instructions = execFileSync(process.execPath, [NEW_STUDIO, "silent-guide", "--topic",
      "Walk me through an LRU cache without narration", "--dir", folder], { cwd: ROOT, encoding: "utf8" });
    assert.match(instructions, /silently|silent guide/i);
    assert.doesNotMatch(instructions, /studio-voice\.mjs/);
    writeFileSync(join(folder, "voice.json"), JSON.stringify({ marker: "cached-voice-fixture" }));
    const build = (...args) => {
      execFileSync(process.execPath, [join(folder, "build.mjs"), "--preview", "--out", out, ...args], { cwd: ROOT });
      return extractStudioConfigFromHtml(readFileSync(out, "utf8"));
    };
    const silent = build();
    assert.equal(silent.mode, "studio");
    assert.equal(silent.muted, true);
    assert.equal(silent.voice, null);
    assert.doesNotMatch(readFileSync(out, "utf8"), /cached-voice-fixture/);
    assert.equal(build("--voice").voice.marker, "cached-voice-fixture");
    assert.equal(build("--voice", "--no-voice").voice, null);
  });
  it("accepts both CLI spellings for scaffolds, generated builds and existing builders", () => {
    const folder = join(TMP_ROOT, "mode-options");
    const run = (entry, ...args) => execFileSync(process.execPath, [entry, ...args], { cwd: ROOT, encoding: "utf8" });
    const out = join(folder, "lesson.html");
    const config = () => extractStudioConfigFromHtml(readFileSync(out, "utf8"));
    const stdout = run(NEW_STUDIO, "mode-options", "--topic", "LRU cache", "--mode=studio", "--dir", folder);
    assert.match(stdout, /Mode:\s+studio/);
    const generated = join(folder, "build.mjs");
    run(generated, "--preview", "--out", out);
    assert.equal(config().mode, "studio");
    run(generated, "--preview", "--mode=interactive", "--out", out);
    assert.equal(config().mode, "interactive");
    const existing = join(ROOT, "examples/lru-studio/build.mjs");
    run(existing, "--mode=studio", "--out", out);
    assert.equal(config().mode, "studio");
    run(existing, "--mode", "interactive", "--out", out);
    assert.equal(config().mode, "interactive");
    run(existing, "--out", out);
    assert.equal(config().mode, undefined);
  });
  it("rejects invalid modes before writing and explains auto is for scaffolding", async () => {
    const { parseArgs } = await import("./new-studio.mjs");
    const { buildMode } = await import("./lib/presentation.mjs");
    assert.equal(parseArgs(["--mode=auto"]).mode, "auto");
    for (const flags of [["--mode"], ["--mode="], ["--mode=fast"], ["--mode","quick"]]) {
      assert.throws(() => parseArgs(flags), /auto.*interactive.*studio/);
      assert.throws(() => buildMode(flags), /interactive.*studio/);
    }
    assert.throws(() => buildMode(["--mode=auto"]), /interactive.*studio/);
  });
});

// One finished lesson, made only with the commands an author runs. Each case spoils its own copy.
describe("the research gate in a generated build", () => {
  const DONE = join(TMP_ROOT, "gate-done"), SOURCES = join(ROOT, "scripts/evidence-sources.mjs");
  const run = (...args) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, args, { cwd: TMP_ROOT, encoding: "utf8" });
    return { status, stdout, stderr };
  };
  const ok = (...args) => {
    const result = run(...args);
    assert.equal(result.status, 0, result.stderr);
    return result;
  };
  const build = (dir, ...flags) => run(join(dir, "build.mjs"), ...flags);
  const edit = (dir, file, from, to) => {
    const before = readFileSync(join(dir, file), "utf8"), after = before.replace(from, to);
    assert.notEqual(after, before, `${file} holds ${from}`);
    writeFileSync(join(dir, file), after);
  };
  const editEvidence = (dir, change) => {
    const file = join(dir, "evidence.json"), doc = JSON.parse(readFileSync(file, "utf8"));
    change(doc);
    writeFileSync(file, JSON.stringify(doc, null, 2) + "\n");
  };
  // Read what is due, then name every line of it.
  const recheck = dir => {
    const args = [SOURCES, "--recheck", join(dir, "evidence.json"), "--page", join(dir, "preview.html")];
    const ids = [...ok(...args).stdout.matchAll(/^(\S+) \((?:new|changed|reworded)\)$/gm)].map(m => m[1]);
    assert.match(ok(...args, ...ids.flatMap(id => ["--line", id])).stdout, / 0 still due/);
    return ids;
  };
  // Stands in for critique.mjs look, which needs a browser.
  const looked = dir => {
    const preview = join(dir, "preview.html"), round = join(dir, "critique/round-1");
    ok(join(dir, "build.mjs"), "--preview", "--out", preview);
    mkdirSync(round, { recursive: true });
    writeFileSync(join(round, "facts.json"), JSON.stringify({ drawing: extractStudioConfigFromHtml(readFileSync(preview, "utf8")).drawing, findings: [] }));
    writeFileSync(join(round, "notes.json"), "{}");
    ok(SOURCES, "--picture", join(dir, "evidence.json"), "--saw", "The rail holds its tiles and one arc joins the key to its tile.", "--look", join(dir, "critique"));
  };
  const spoiled = name => {
    const dir = join(TMP_ROOT, "gate-" + name);
    cpSync(DONE, dir, { recursive: true });
    rmSync(join(dir, "dist"), { recursive: true, force: true });
    return dir;
  };
  // The build stops for exactly these reasons, and writes no page.
  const stops = (dir, ...reasons) => {
    const { status, stderr } = build(dir);
    assert.equal(status, 1, "The build must stop. " + stderr);
    assert.match(stderr, /^Finish the research before building\./);
    const found = [...stderr.matchAll(/^ {2}- (.*)$/gm)].map(m => m[1]);
    assert.equal(found.length, reasons.length, stderr);
    reasons.forEach((reason, i) => assert.match(found[i], reason));
    assert.equal(existsSync(join(dir, "dist")), false, "A stopped build writes no page");
  };

  before(() => {
    ok(NEW_STUDIO, "gate-done", "--topic", "Gate fixture", "--engine", "C", "--dir", DONE);
    edit(DONE, "build.mjs", "push intensity into the peak operating zone", "push intensity to 85% or more");
    const evidence = join(DONE, "evidence.json"), preview = join(DONE, "preview.html"), saved = join(DONE, ".sources");
    ok(join(DONE, "build.mjs"), "--preview", "--out", preview);
    const { coverage } = JSON.parse(ok(SOURCES, "--outline", preview).stdout);
    for (const fields of coverage) for (const field of Object.keys(fields)) {
      fields[field] = Object.hasOwn(fields, "prompt") && field !== "title" ? ["rail", "peak"] : ["rail"];
    }
    mkdirSync(saved);
    writeFileSync(join(saved, "bench.txt"), "Invented text for this test.\nThe rail follows its input directly.\nThe bench ran at 60 units.\n");
    const sha256 = ok(SOURCES, "--hash", join(saved, "bench.txt")).stdout.trim();
    const gain = { field: "gain", min: 1.4 };
    const origins = ["1.45", "10", "100", "0.5", "90", "1.2", "94", "65", "0.28", "42", "96", "0.45", "1.15", "40", "80"];
    writeFileSync(evidence, JSON.stringify({
      version: 2,
      sources: [{ id: "bench", title: "Invented bench notes", location: "Whole text", url: "https://www.nasa.gov/visualize-test-fixture",
        accessed: "2026-01-02", recheckBy: "2999-01-01", sha256 }],
      limits: ["This lesson only exists for a test."],
      claims: [
        { id: "rail", kind: "sourced", text: "The rail follows its input.", basis: "The notes say so.", steps: [0, 1, 2],
          sources: ["bench"], passages: { bench: "The rail follows its input directly." } },
        { id: "peak", kind: "derived", text: "High-Output at 85% or more reaches the peak.", basis: "The challenge asks for both.", steps: [2],
          when: "success", checks: [gain, { field: "intensity", min: 85 }] },
      ],
      numbers: { 60: { source: "bench", passage: "The bench ran at 60 units." },
        ...Object.fromEntries(origins.map(n => [n, { chosen: "Chosen to keep the test model simple." }])) },
      picture: { parts: [{ part: "core", shows: "The rail with its tiles.", claims: ["rail"] },
        { part: "flow", shows: "A link from key to tile.", simplified: "The link is drawn as one plain arc." }] },
      coverage,
      cases: [["passes", "boosted", 1.45, true], ["fails", "baseline", 1, false]].map(([id, variant, eq, accepted]) => (
        { id, claim: "peak", step: 2, variant, params: { intensity: 90 }, accepted, basis: "Set by the preset.", checks: [{ field: "gain", eq }] })),
    }, null, 2) + "\n");
    assert.match(ok(SOURCES, "--ready", evidence, "--sources", saved).stdout, /Every quotation is in its saved source/);
    ok(join(DONE, "build.mjs"), "--preview", "--out", preview);
    assert.ok(recheck(DONE).includes("step.2.narration"));
    looked(DONE);
    const { status, stderr } = build(DONE);
    assert.equal(status, 0, stderr);
  });

  it("builds a finished lesson that the source check and the export gate accept", () => {
    const page = join(DONE, "dist/gate-done.html"), config = extractStudioConfigFromHtml(readFileSync(page, "utf8"));
    assert.equal(config.title, "Gate fixture");
    assert.equal(config.preview, undefined);
    assert.equal(JSON.parse(ok(SOURCES, page, "--sources", join(DONE, ".sources")).stdout).matches.length, 1);
    assert.deepEqual(validateExportArtifact(readFileSync(page)).errors, []);
  });

  it("titles a preview Draft, and no final check takes it", () => {
    const page = join(DONE, "preview.html"), config = extractStudioConfigFromHtml(readFileSync(page, "utf8"));
    assert.equal(config.title, "Draft · Gate fixture");
    const { status, stderr } = run(SOURCES, page, "--sources", join(DONE, ".sources"));
    assert.equal(status, 1);
    assert.match(stderr, /This page is a preview/);
    assert.deepEqual(validateExportArtifact(readFileSync(page)).errors.map(e => e.code), ["STUDIO_PREVIEW"]);
    assert.throws(() => buildReviewBrief({ htmlPath: page }), /This page is a preview/);
    assert.match(verifyReviewFile(page, null).errors[0], /This page is a preview/);
  });

  it("stops until every line has been read against its evidence", () => {
    const dir = spoiled("unread");
    editEvidence(dir, doc => { delete doc.trace; });
    stops(dir, /^\d+ lines are due for a check against the evidence/);
  });

  it("stops for a model number without an origin", () => {
    const dir = spoiled("number");
    edit(dir, "model.mjs", "intensity * gain * 1.2", "intensity * gain * 1.2 + 7.25");
    recheck(dir);
    stops(dir, /^The number 7\.25 \(model\.mjs\) has no origin/);
  });

  for (const [name, from, to, line] of [
    ["sentence", "push intensity to 85% or more", "push intensity to 95% or more", "step\\.2\\.narration"],
    ["label", 'label: "Intensity"', 'label: "Intensity, tested to 500"', "controls"],
    ["default", "defaults: { gain: 1.45,", "defaults: { gain: 1.5,", "controls"],
  ]) {
    it(`stops when a ${name} changes under a line that was already read`, () => {
      const dir = spoiled(name);
      edit(dir, "build.mjs", from, to);
      stops(dir, new RegExp(`^1 line is due for a check against the evidence: ${line}\\.`));
    });
  }

  it("only reminds the author when a label is reworded without a figure", () => {
    const dir = spoiled("reworded");
    edit(dir, "build.mjs", 'label: "Intensity"', 'label: "Strength"');
    const { status, stderr } = build(dir);
    assert.equal(status, 0, stderr);
    assert.match(stderr, /Reminder\. Reworded .*: controls\./);
  });

  it("stops for an invented quotation, with or without the saved source", () => {
    const dir = spoiled("quotation");
    editEvidence(dir, doc => { doc.claims[0].passages.bench = "The rail never fails anywhere."; });
    recheck(dir);
    const unread = /^The quotations from bench have not been compared with its saved text/;
    stops(dir, unread, /^rail quotes bench, but its saved text does not say that/);
    rmSync(join(dir, ".sources"), { recursive: true });
    stops(dir, unread);
  });

  it("stops without a picture note", () => {
    const dir = spoiled("picture");
    editEvidence(dir, doc => { delete doc.picture; });
    stops(dir, /^Add a picture note/);
  });

  it("lists on a draft what the finished build will ask for", () => {
    const dir = spoiled("early");
    writeFileSync(join(dir, "model.mjs"), readFileSync(join(dir, "model.mjs"), "utf8") + "\nexport const unexplained = 47.3;\n");
    const draft = run(join(dir, "build.mjs"), "--preview", "--out", join(dir, "early.html"));
    assert.equal(draft.status, 0, draft.stderr);
    assert.match(draft.stderr, /Still needed for the finished build:[^]*47\.3 \(model\.mjs\) has no origin/);
  });

  it("stops when the drawing changes after somebody looked at it", () => {
    const dir = spoiled("drawing");
    writeFileSync(join(dir, "scene.mjs"), readFileSync(join(dir, "scene.mjs"), "utf8") + "\nglobalThis.moved = true;\n");
    stops(dir, /^The drawing or its evidence has changed since somebody last looked at it/);
    assert.match(run(SOURCES, "--picture", join(dir, "evidence.json"), "--saw", "I did not look at it again, but I am sure that it is fine.", "--look", join(dir, "critique")).stderr, /not of this drawing/);
    looked(dir);
    assert.equal(build(dir).status, 0);
  });
});
