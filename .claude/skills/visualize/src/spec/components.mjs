// Extensible declarative component registry for visualize.spec/1.
// Contributors can register new component types using only registerComponent().
const KIND_RE = /^[a-z][a-z0-9_-]{0,47}$/;
const SHAPES = new Set(["card", "rail", "pill", "vessel", "ring", "metric"]);

const BUILT_INS = [
  { kind: "service-node", family: "systems", shape: "card", accent: "#4f46e5", summary: "Active computational or network service stage." },
  { kind: "queue", family: "systems", shape: "rail", accent: "#d97706", summary: "Ordered buffer absorbing bursts between producer and consumer." },
  { kind: "cache-rail", family: "systems", shape: "rail", accent: "#0284c7", summary: "Bounded fast-lookup memory slots with eviction order." },
  { kind: "datastore", family: "systems", shape: "vessel", accent: "#0f766e", summary: "Persistent state store or ledger." },
  { kind: "gate", family: "systems", shape: "pill", accent: "#b45309", summary: "Threshold, admission check, or backpressure valve." },
  { kind: "stage", family: "physics", shape: "card", accent: "#2563eb", summary: "Physical assembly or process stage." },
  { kind: "rotor", family: "physics", shape: "ring", accent: "#0d9488", summary: "Rotating mechanical or fluid-compression element." },
  { kind: "reservoir", family: "physics", shape: "vessel", accent: "#059669", summary: "Conserved quantity, energy, or capital accumulator." },
  { kind: "field-source", family: "physics", shape: "ring", accent: "#7c3aed", summary: "Central gravitational, electric, or magnetic source." },
  { kind: "boundary", family: "physics", shape: "pill", accent: "#dc2626", summary: "Critical threshold, horizon, or phase boundary." },
  { kind: "metric-card", family: "math", shape: "metric", accent: "#4338ca", summary: "Live computed readout driven by model equations." },
  { kind: "transform", family: "math", shape: "card", accent: "#0891b2", summary: "Deterministic mathematical operator or rate transformation." },
  { kind: "distribution", family: "math", shape: "rail", accent: "#9333ea", summary: "Probability or value distribution across bins." },
];

const BUILT_IN_KINDS = new Set(BUILT_INS.map(b => b.kind));

export function createComponentRegistry(extra = [], { allowOverrideBuiltIns = false } = {}) {
  const map = new Map();
  let seeding = true;
  function register(def) {
    if (!def || typeof def !== "object" || typeof def.kind !== "string" || !KIND_RE.test(def.kind)) {
      throw new Error("Component requires a lowercase kind identifier.");
    }
    if (!seeding && !allowOverrideBuiltIns && BUILT_IN_KINDS.has(def.kind)) {
      throw new Error(`Cannot overwrite built-in component kind "${def.kind}".`);
    }
    if (typeof def.family !== "string" || !def.family.trim()) throw new Error("Component requires a family.");
    const shape = def.shape ?? "card";
    if (!SHAPES.has(shape)) throw new Error("Component shape must be one of " + [...SHAPES].join(", "));
    const record = Object.freeze({
      kind: def.kind,
      family: def.family.trim(),
      shape,
      accent: typeof def.accent === "string" && /^#[0-9a-f]{3,8}$/i.test(def.accent) ? def.accent : "#4f46e5",
      summary: typeof def.summary === "string" && def.summary.trim() ? def.summary.trim() : def.kind,
      defaultProps: def.defaultProps && typeof def.defaultProps === "object" ? { ...def.defaultProps } : {},
      validateProps: typeof def.validateProps === "function" ? def.validateProps : () => true,
      describe: typeof def.describe === "function"
        ? def.describe
        : (entity, sim) => {
          const metricKey = entity.props?.metric;
          const val = metricKey && sim && Object.hasOwn(sim, metricKey) ? ` (${metricKey} = ${sim[metricKey]})` : "";
          return `${entity.label} [${def.kind}]${val}: ${entity.description || def.summary || def.kind}`;
        },
    });
    map.set(record.kind, record);
    return record;
  }

  for (const item of BUILT_INS) register(item);
  seeding = false;
  for (const item of extra) register(item);

  return {
    register,
    get: kind => map.get(kind) ?? null,
    list: () => [...map.values()].map(({ kind, family, shape, accent, summary, defaultProps }) =>
      ({ kind, family, shape, accent, summary, defaultProps })),
    kinds: () => new Set(map.keys()),
  };
}

const defaultRegistry = createComponentRegistry();
export const registerComponent = def => defaultRegistry.register(def);
export const getComponent = kind => defaultRegistry.get(kind);
export const listComponents = () => defaultRegistry.list();
export const knownComponentKinds = () => defaultRegistry.kinds();
