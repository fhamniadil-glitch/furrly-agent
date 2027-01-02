// Compiles a validated visualize.spec/1 JSON into a standalone offline dual-view HTML page.
import { createHash } from "node:crypto";
import { dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";
import { checkSpecDimensions } from "../evidence/dimensions.mjs";
import { numberOrigins } from "../evidence/numbers.mjs";
import { drawingMark, pictureNotes, readDrawing } from "../evidence/picture.mjs";
import { requireResearch } from "../evidence/research.mjs";
import { evaluateVisualQuality } from "../validation/visual-quality.mjs";
import { studioPage } from "../compiler/studio-page.mjs";
import { createComponentRegistry } from "./components.mjs";
import { evaluateSpecModel } from "./integrators.mjs";
import { assessVisualFeasibility } from "./planning.mjs";
import { validateSpec } from "./schema.mjs";
import { voiceFor } from "./speech.mjs";
import { guidedMoves } from "../validation/guided-scenarios.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const runtimes = new Map();

// Only trusted, statically registered modules enter the browser bundle.
function specRuntimeBundle(view) {
  if (runtimes.has(view)) return runtimes.get(view);
  if (!["topology","mesh","flow","orbit","curve","weights","feedback"].includes(view)) throw Error("Unknown visual plan");
  const contents = view === "topology" ? 'import "./runtime.mjs";' : `
    import {mount} from "./views/${view}.mjs";
    import {installModel} from "./model.mjs";
    const spec = globalThis.STUDIO_SPEC;
    installModel(spec);
    globalThis.STUDIO_SCENE = {engineKind:spec.engine, mount(canvas,opts){
      const controller = mount(canvas,opts,spec);
      canvas.__studioVisual = () => controller.inspectVisual();
      return controller;
    }};`;
  const runtime = buildSync({
    stdin: {contents, resolveDir: HERE, sourcefile: "visual-runtime.mjs"},
    bundle: true, write: false, platform: "browser", format: "iife",
    target: "es2022", minify: true, legalComments: "none",
  }).outputFiles[0].text;
  runtimes.set(view, runtime);
  return runtime;
}

// The scene is code, so it comes from the caller and never from the spec. It may use
// the public 3D engine and its own files, and nothing else from this repository.
const SRC = resolve(HERE, "..");
function sceneBundle(scenePath) {
  const { outputFiles, metafile } = buildSync({
    stdin: { contents: `
      import { mount } from ${JSON.stringify(resolve(scenePath))};
      import { adaptScene, installSceneModel } from "./scene.mjs";
      installSceneModel(globalThis.STUDIO_SPEC);
      globalThis.STUDIO_SCENE = adaptScene(mount, globalThis.STUDIO_SPEC);`,
    resolveDir: HERE, sourcefile: "scene-runtime.mjs" },
    bundle: true, write: false, platform: "browser", format: "iife", absWorkingDir: resolve(SRC, ".."),
    nodePaths: [resolve(SRC, "../node_modules")], // For a lesson saved outside this repository.
    target: "es2022", minify: true, legalComments: "none", metafile: true,
  });
  for (const [file, { imports }] of Object.entries(metafile.inputs)) {
    const from = relative(SRC, resolve(SRC, "..", file));
    if (!from.startsWith("..") || file.includes("node_modules") || file === "scene-runtime.mjs" || file === "<stdin>") continue;
    for (const { path } of imports) {
      const to = relative(SRC, resolve(SRC, "..", path)).split(sep).join("/");
      if (!to.startsWith("..") && to !== "studio/engine-a.ts") throw Error("A scene may import src/studio/engine-a.ts only, not src/" + to + ".");
    }
  }
  return outputFiles[0].text;
}

function safeJson(data) {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export function compileSpecToStudio(spec, { registry = createComponentRegistry(), strictVisual = false, scenePath = null, voice = null } = {}) {
  const valid = validateSpec(spec, { knownKinds: registry.kinds() });
  const plan = assessVisualFeasibility(valid);
  if (plan.status === "needs-design" || (strictVisual && plan.status !== "ready")) {
    throw Error("Visual design required. " + plan.reason);
  }
  if (strictVisual) {
    const audit = checkSpecDimensions(valid);
    if (!audit.ok) throw Error("Visual model audit failed. " + audit.issues[0].message);
    const quality = evaluateVisualQuality(valid);
    if (!quality.ok) {
      throw Error("Visual quality gate failed. " + quality.blockers.map(b => `${b.code}: ${b.message}`).join("; "));
    }
    // Every strict page goes through here, so no caller can leave the research out.
    requireResearch(valid, { scene: scenePath ? readDrawing(resolve(scenePath)) : undefined });
  }
  const spoken = voice && voiceFor(valid, voice);
  if (strictVisual && spoken?.missing.length) throw Error(`${spoken.missing.length} sentences have no recording. Run studio-voice.mjs --from-spec again. First: ${spoken.missing[0]}`);
  const defaults = Object.fromEntries(valid.parameters.map(p => [p.id, p.default]));
  const variants = valid.variants?.length
    ? valid.variants.map(v => ({ name: v.name, label: v.label || v.name, defaults: { ...defaults, ...(v.defaults ?? {}) } }))
    : [{ name: "default", label: "Default", defaults }];

  // A unit in letters needs a space, such as 130 mL. A lone x, as in 8x, does not.
  const displayUnit = unit => unit && unit !== "%" && (valid.model.integrator || /^[a-z]/i.test(unit) && unit !== "x") ? " " + unit : unit ?? "";
  const controls = valid.parameters.map(p => ({
    id: p.id, label: p.label, min: p.min, max: p.max, step: p.step, unit: displayUnit(p.unit),
    ...(p.slider === false ? { hidden: true } : {}), ...(p.showWhen ? { showWhen: p.showWhen } : {}), ...(p.states ? { states: p.states } : {}),
  }));

  const telemetry = (valid.model.equations ?? []).filter(eq => eq.readout !== false).map(eq => ({
    id: eq.id,
    label: eq.label || eq.id,
    formatSrc: `s => s && s[${JSON.stringify(eq.id)}] != null ? String(s[${JSON.stringify(eq.id)}]) + ${JSON.stringify(displayUnit(eq.unit))} : ${JSON.stringify(eq.unavailable ?? "")}`,
  }));

  const steps = valid.steps.map((s, idx) => ({
    step: idx,
    tab: s.tab || `Step ${idx + 1}`,
    title: s.title,
    narration: s.narration,
    ...(s.variant ? { variant: s.variant } : {}),
    focus: s.focus ?? valid.entities.map(e => e.id),
    callouts: (s.callouts ?? []).slice(0, 2),
    ...(plan.view === "scene" ? {
      reveal: s.reveal ?? valid.entities.map(e => e.id),
      camera: { zoom: 1, preset: valid.visual.scene.cameras[0], ...s.camera },
      ...(s.accents ? { accents: s.accents } : {}),
    } : {}),
    // The Director already seeds the chosen preset. Reapplying all model
    // defaults here erases its distinguishing values on a step transition.
    sim: valid.visual ? { ...s.sim } : { ...defaults, ...(s.sim ?? {}) },
    ...(s.tryOut ? {
      tryOut: {
        prompt: s.tryOut.prompt,
        successText: s.tryOut.successText || "Verified against the model.",
        checkSrc: `(sim) => globalThis.__specEvalExpr(globalThis.STUDIO_SPEC.steps[${idx}].tryOut.expr, sim)`,
      },
    } : {}),
  }));

  const builtInKinds = createComponentRegistry().kinds();
  const seenCustom = new Set();
  const customComponents = [];
  for (const e of valid.entities) {
    if (builtInKinds.has(e.kind) || seenCustom.has(e.kind)) continue;
    const def = registry.get(e.kind);
    if (!def) continue;
    seenCustom.add(e.kind);
    const { kind, family, shape, accent, summary, defaultProps } = def;
    customComponents.push({ kind, family, shape, accent, summary, defaultProps });
  }

  const moves = guidedMoves(valid);
  // What somebody wrote down while looking is for the author. A rebuild from this copy gives the same page.
  const embeddedSpec = { ...valid, ...(valid.picture ? { picture: { parts: valid.picture.parts } } : {}), engine: plan.engine, customComponents, ...(moves ? { guidedMoves: moves } : {}) };
  if (plan.view === "scene" && !scenePath) throw Error("This lesson has a custom scene. Supply its scene module to build it.");
  if (plan.view !== "scene" && scenePath) throw Error("Only a spec with visual.view \"scene\" accepts a scene module.");
  const runtime = scenePath ? sceneBundle(scenePath) : specRuntimeBundle(plan.view);
  const engineBundle = `globalThis.STUDIO_SPEC = ${safeJson(embeddedSpec)};\n${runtime}`;
  const modelSrc = `function simModel(params) { return globalThis.__specEvalModel(params); }`;

  // Verify default simulation runs cleanly before emitting HTML.
  evaluateSpecModel(valid, defaults);

  // Like new-studio.mjs, a preview may open before its evidence is complete. A strict build may not.
  const draft = !strictVisual && valid.evidence?.draft === true;
  return studioPage({
    title: (draft ? "Draft · " : "") + valid.title,
    about: valid.about || `${valid.intent} · ${valid.domain}`,
    sceneId: valid.id,
    ...(scenePath ? { drawing: drawingMark(readDrawing(resolve(scenePath))) } : {}),
    engine: plan.engine,
    shortTitle: valid.visual?.shortTitle,
    mode: valid.mode ?? "interactive",
    muted: !voice && !valid.tone,
    ...(valid.tone ? { tone: valid.tone } : {}),
    ...(voice ? { voice: spoken.voice } : {}),
    cues: valid.steps.some(s => s.cues),
    themeDefault: valid.themeDefault === "dark" ? "dark" : "light",
    hint: valid.model.provenance?.kind === "synthetic" ? valid.model.provenance.disclosure : plan.hint,
    ...(valid.evidence && !draft ? { evidence: {
      ...valid.evidence, domain: valid.domain, claims: valid.claims,
      ...(valid.numbers ? { numbers: numberOrigins(valid) } : {}),
      ...(valid.picture ? { picture: pictureNotes(valid) } : {}),
      limits: [...(valid.model.provenance ? [valid.model.provenance.disclosure] : []), ...valid.model.limits],
    }} : {}),
    variants,
    controls,
    telemetry,
    steps,
    modelSrc,
    engineBundle,
    answers: Boolean(valid.whatIfs || valid.comparisons || valid.depths || valid.parameters.some(p => p.showWhen)),
    spec: {
      buildStatus: strictVisual === true ? "strict" : "preview",
      schema: valid.schema,
      schemaVersion: valid.schemaVersion,
      id: valid.id,
      title: valid.title,
      intent: valid.intent,
      domain: valid.domain,
      ...(valid.visual ? { visual:valid.visual, visualPlan:plan } : {}),
      ...(scenePath ? { sceneSha256: createHash("sha256").update(runtime).digest("hex") } : {}),
      ...(valid.learningLoop ? { learningLoop: valid.learningLoop } : {}),
      ...(valid.mechanism ? { mechanism:valid.mechanism } : {}),
      ...(valid.concept ? { concept: valid.concept } : {}),
      entities: valid.entities,
      relationships: valid.relationships,
      ...(valid.whatIfs ? { whatIfs: valid.whatIfs } : {}),
      ...(valid.comparisons ? { comparisons: valid.comparisons } : {}),
      ...(valid.depths ? { depths: valid.depths } : {}),
      parameters: valid.parameters,
      model: valid.model,
      steps: valid.steps.map(({ tryOut }) => tryOut ? { tryOut } : {}),
      claims: valid.claims ?? [],
    },
    inferredNote: valid.entities.some(e => e.inferred) ? (plan.engine === "A" ? "Translucent parts inferred" : "Dashed components are inferred") : undefined,
  });
}
