import { requireMode } from "./presentation.mjs";
import { validateEvidence } from "../evidence/validate.mjs";

function normalizeSteps(steps) {
  return (Array.isArray(steps) ? steps : []).map((s, idx) => {
    const rawCallouts = Array.isArray(s?.callouts) ? s.callouts : [];
    // HARD LABEL BUDGET: strictly cap at max 2 callouts per step in serialized output.
    const callouts = rawCallouts.slice(0, 2).map((c) => ({
      target: String(c?.target ?? ""),
      label: String(c?.label ?? ""),
      ...(c?.place ? { place: String(c.place) } : {}),
    }));

    let tryOut = null;
    if (s?.tryOut && typeof s.tryOut === "object") {
      const fnSrc =
        typeof s.tryOut.checkSrc === "function"
          ? s.tryOut.checkSrc.toString()
          : typeof s.tryOut.check === "function"
            ? s.tryOut.check.toString()
            : s.tryOut.checkSrc != null
              ? String(s.tryOut.checkSrc)
              : "() => false";
      tryOut = {
        prompt: String(s.tryOut.prompt ?? ""),
        successText: String(s.tryOut.successText ?? ""),
        checkSrc: fnSrc,
      };
    }

    return {
      step: typeof s?.step === "number" ? s.step : idx,
      tab: String(s?.tab ?? `Step ${idx + 1}`),
      title: String(s?.title ?? s?.tab ?? `Step ${idx + 1}`),
      narration: String(s?.narration ?? ""),
      ...(s?.variant ? { variant: s.variant } : {}),
      ...(s?.narrationByVariant ? { narrationByVariant: s.narrationByVariant } : {}),
      focus: Array.isArray(s?.focus) ? s.focus.map(String) : null,
      accents: s?.accents && typeof s.accents === "object" ? { ...s.accents } : null,
      reveal: Array.isArray(s?.reveal) ? s.reveal.map(String) : null,
      camera: s?.camera && typeof s.camera === "object"
        ? { preset: String(s.camera.preset ?? "hero"), zoom: Number(s.camera.zoom ?? 1) }
        : { preset: "hero", zoom: 1 },
      sim: s?.sim && typeof s.sim === "object" ? { ...s.sim } : {},
      rawCalloutCount: rawCallouts.length,
      callouts,
      tryOut,
    };
  });
}

function normalizeTelemetry(telemetry) {
  return (Array.isArray(telemetry) ? telemetry : []).map((t) => ({
    id: String(t?.id ?? ""),
    label: String(t?.label ?? t?.id ?? ""),
    formatSrc:
      typeof t?.formatSrc === "function"
        ? t.formatSrc.toString()
        : typeof t?.format === "function"
          ? t.format.toString()
          : t?.formatSrc != null
            ? String(t.formatSrc)
            : null,
  }));
}

function normalizeVariants(variants) {
  return (Array.isArray(variants) ? variants : []).map((v) => ({
    name: String(v?.name ?? "default"),
    label: String(v?.label ?? v?.name ?? "Default"),
    defaults: v?.defaults && typeof v.defaults === "object" ? { ...v.defaults } : {},
  }));
}

function discreteStops(c) {
  if (!Array.isArray(c.values) || !c.values.every(Number.isFinite)) throw new Error(c.id + " requires numeric stops");
  const values = [...new Set(c.values)].sort((a, b) => a - b);
  if (values.length < 2) throw new Error(c.id + " requires at least two stops");
  return { values, min: values[0], max: values.at(-1), step: 1 };
}

function normalizeControls(controls) {
  return (Array.isArray(controls) ? controls : []).map((c) => ({
    id: String(c?.id ?? ""),
    label: String(c?.label ?? c?.id ?? ""),
    min: Number(c?.min ?? 0),
    max: Number(c?.max ?? 1),
    step: Number(c?.step ?? 0.01),
    unit: String(c?.unit ?? ""),
    ...(c?.values === undefined ? {} : discreteStops(c)),
    ...(c?.hidden === true ? { hidden: true } : {}),
    ...(typeof c?.showWhen === "string" ? { showWhen: c.showWhen } : {}),
    ...(Array.isArray(c?.states) ? { states: c.states.map(String) } : {}),
  }));
}

// "{pitchHz}" in a label follows a slider or a reading, so it has to name one.
function checkLiveLabels({ steps, controls, telemetry, spec }) {
  const live = new Set([...controls, ...telemetry].map(r => r.id));
  const labels = [...steps, ...(spec?.whatIfs ?? []), ...(spec?.comparisons ?? [])].flatMap(s => (s.callouts ?? []).map(c => c.label))
    .concat((spec?.depths ?? []).flatMap(d => [...(d.steps ?? []), ...Object.values(d.answers ?? {})].flatMap(s => s.callouts ?? [])));
  for (const label of labels) for (const [token, id] of String(label).matchAll(/\{(\w+)\}/g)) {
    if (!live.has(id)) throw new Error(`The label “${label}” reads ${token}, which is not a slider or a reading.`);
  }
}

const DRAFT = "Draft · ";

/** The parts of a page a reader works with, in the form the finished page holds them. */
export const normalizeLesson = ({ title, about, steps, variants, controls, telemetry } = {}) => ({
  title: String(title ?? "").replace(DRAFT, ""), about: String(about ?? ""),
  steps: normalizeSteps(steps), variants: normalizeVariants(variants), controls: normalizeControls(controls), telemetry: normalizeTelemetry(telemetry),
});

export function normalizeStudioConfig(o = {}) {
  if ("subtitle" in o && !("about" in o)) {
    throw new Error("studioPage: use 'about' (not 'subtitle').");
  }
  if (Array.isArray(o.variants)) {
    for (const v of o.variants) {
      if (v && "id" in v && !("name" in v)) {
        throw new Error(`studioPage: variant "${v.id}" must use 'name' (not 'id').`);
      }
    }
  }
  if (Array.isArray(o.controls)) {
    for (const c of o.controls) {
      if (c && "key" in c && !("id" in c)) {
        throw new Error(`studioPage: control "${c.key}" must use 'id' (not 'key').`);
      }
    }
  }
  if (Array.isArray(o.steps)) {
    for (const s of o.steps) {
      if (s && "focusAccents" in s) {
        throw new Error(`studioPage: step "${s.tab ?? s.title ?? ""}" must use 'accents' (not 'focusAccents').`);
      }
    }
  }
  // The file has to say it is a draft, whatever its evidence looks like.
  const title = (o.preview === true ? DRAFT : "") + String(o.title ?? "Studio");
  const about = String(o.about ?? "");
  if (o.engine !== undefined && !["A", "C"].includes(o.engine)) {
    throw new Error("studioPage: engine must be A or C.");
  }
  const sceneId = String(o.sceneId ?? "studio");
  if (o.muted !== undefined && (typeof o.muted !== "boolean" || o.mode === undefined)) {
    throw new Error("studioPage: muted must be a boolean and requires a presentation mode.");
  }
  const themeDefault = o.themeDefault === "dark" ? "dark" : "light";
  const variants = normalizeVariants(o.variants);
  const controls = normalizeControls(o.controls);
  const steps = normalizeSteps(o.steps);
  const telemetry = normalizeTelemetry(o.telemetry);

  const config = {
    title,
    about,
    sceneId,
    ...(o.preview === true ? { preview: true } : {}),
    ...(o.drawing ? { drawing: String(o.drawing) } : {}),
    ...(o.mode !== undefined ? { mode: requireMode(o.mode), controlLinkVersion: 1, sessionVersion: 1, muted: o.muted ?? false } : {}),
    ...(o.engine ? { engine: o.engine } : {}),
    themeDefault,
    variants,
    controls,
    steps,
    telemetry,
    voice: o.voice ?? null,
    ...(o.tone ? { tone: { hz: String(o.tone.hz), db: String(o.tone.db) } } : {}),
    ...(o.inferredNote ? { inferredNote: String(o.inferredNote) } : {}),
    ...(o.evidence ? { evidence: o.evidence } : {}),
    ...(o.spec && typeof o.spec === "object" ? { spec: o.spec } : {}),
  };

  for (const step of steps) {
    if (step.variant && !variants.some(v => v.name === step.variant)) throw new Error("Unknown step variant " + step.variant);
  }
  checkLiveLabels(config);
  if (config.evidence) validateEvidence(config);
  return config;
}
