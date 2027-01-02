import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { studioPage } from "../compiler/studio-page.mjs";
import { createCatalog, CatalogError } from "./catalog.mjs";
import { createSessionState } from "../contracts/session.mjs";
import {
  createSession, bindSession, editSession, undoSession,
  inspectSessionImpact, resolveSessionLink, catalogForArtifact,
} from "./session.mjs";

function makeDualViewHtml(overrides = {}) {
  return studioPage({
    title: "Session Demo",
    sceneId: "session-demo",
    engine: "A",
    mode: "interactive",
    variants: [
      { name: "airliner", label: "Airliner", defaults: { bypassRatio: 8 } },
      { name: "fighter", label: "Fighter", defaults: { bypassRatio: 1 } },
    ],
    controls: [{ id: "bypassRatio", label: "Bypass ratio", min: 1, max: 12, step: 0.5, unit: ":1" }],
    telemetry: [{ id: "tsfc", label: "Fuel burn" }],
    steps: [
      {
        tab: "Intro", title: "High bypass", narration: "Bypass air carries most thrust.",
        focus: ["fan"], sim: { bypassRatio: 8 }, callouts: [{ target: "fan", label: "Fan" }],
      },
    ],
    sceneBundle: "globalThis.STUDIO_SCENE = { mount() { return {}; } };",
    ...overrides,
  });
}

test("new dual-view builds advertise sessionVersion 1 while legacy no-mode builds omit it", () => {
  const dualCat = catalogForArtifact(Buffer.from(makeDualViewHtml()), { id: "session-demo", filePath: "dist/session-demo.html" });
  assert.equal(dualCat.load("session-demo").manifest.sessionVersion, 1);

  const legacyCat = catalogForArtifact(Buffer.from(makeDualViewHtml({ mode: undefined })), { id: "session-demo", filePath: "dist/legacy.html" });
  assert.equal(legacyCat.load("session-demo").manifest.sessionVersion, null);
  assert.equal(legacyCat.load("session-demo").manifest.mode, null);
});

test("multi-agent session workflow: create, pin baseline, edit, inspect impact, undo, redo, and link", () => {
  const cat = catalogForArtifact(Buffer.from(makeDualViewHtml()), { id: "session-demo", filePath: "dist/session-demo.html" });
  const created = createSession(cat, {
    lessonId: "session-demo",
    controls: { bypassRatio: 6 },
    baseline: { label: "Cruise", variant: "airliner", params: { bypassRatio: 8 } },
    focusEntity: "fan",
  });
  assert.equal(created.linkSupport, "full");
  assert.equal(created.requiresSessionFile, false);
  assert.match(created.href, /b\.variant=airliner/);
  assert.match(created.href, /focus=fan/);
  assert.equal(created.impact.baselineParamDeltas[0].delta, -2);

  // Agent B deserializes JSON and applies a scoped copy edit
  const wire = JSON.parse(JSON.stringify(created.session));
  const edited = editSession(cat, {
    session: wire,
    edit: { baseRevision: 0, op: "update_step_copy", step: 0, narration: "Edited narration for review." },
  });
  assert.equal(edited.session.revision, 1);
  assert.equal(edited.impact.reviewInvalidated, true);
  assert.equal(edited.requiresSessionFile, true);
  assert.deepEqual(edited.impact.audioInvalidatedSteps, [0]);

  const inspected = inspectSessionImpact(cat, { session: edited.session });
  assert.equal(inspected.impact.reviewInvalidated, true);

  const undone = undoSession(cat, { session: edited.session, baseRevision: 1, direction: "undo" });
  assert.equal(undone.session.revision, 2);
  assert.equal(undone.impact.reviewInvalidated, false);

  const redone = undoSession(cat, { session: undone.session, baseRevision: 2, direction: "redo" });
  assert.equal(redone.session.revision, 3);
  assert.equal(redone.impact.reviewInvalidated, true);
});

test("rejects stale lesson bytes and unbound browser sessions until explicitly bound", () => {
  const htmlA = Buffer.from(makeDualViewHtml());
  const htmlB = Buffer.from(makeDualViewHtml({ title: "Session Demo Rebuilt" }));
  const catA = catalogForArtifact(htmlA, { id: "session-demo", filePath: "dist/session-demo.html" });
  const catB = catalogForArtifact(htmlB, { id: "session-demo", filePath: "dist/session-demo.html" });

  const { session } = createSession(catA, { lessonId: "session-demo" });
  assert.throws(() => editSession(catB, {
    session, edit: { baseRevision: 0, op: "set_view", params: { bypassRatio: 4 } },
  }), err => err instanceof CatalogError && err.code === "STALE_ARTIFACT");

  // Browser-created session has htmlSha256: null
  const browserSession = createSessionState(catA.load("session-demo").config, { lessonId: "session-demo", htmlSha256: null });
  assert.throws(() => inspectSessionImpact(catA, { session: browserSession }),
    err => err instanceof CatalogError && err.code === "UNBOUND_SESSION");

  const bound = bindSession(catA, { session: browserSession, lessonId: "session-demo" });
  assert.equal(bound.session.htmlSha256, catA.load("session-demo").manifest.review.sha256);
  assert.equal(resolveSessionLink(catA, { session: bound.session }).linkSupport, "full");
});

test("works on curated legacy gallery lessons with honest step-only linkSupport", () => {
  const catalog = createCatalog();
  const created = createSession(catalog, {
    lessonId: "turbofan-studio",
    baseline: { label: "Airliner" },
    controls: { bypassRatio: 4 },
  });
  assert.equal(created.session.view.mode, null);
  assert.equal(created.linkSupport, "step-only");
  assert.equal(created.requiresSessionFile, true);
  assert.ok(!created.href.includes("b.variant"));
  assert.equal(created.impact.baselineParamDeltas.length >= 1, true);
});
