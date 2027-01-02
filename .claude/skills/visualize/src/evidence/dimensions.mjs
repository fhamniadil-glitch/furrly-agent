// Pure zero-Node-dependency physical dimensional & unit-scale analysis + numerical boundary checker.
// Verifies unit dimension AND scale compatibility across visualize.spec/1 equations, catches
// mixed-unit errors, numeric-literal unit mismatches, non-finite boundary blowups, and extrapolated inputs.
// Note: Torque (N*m) and energy (J) share identical SI base dimensions (L^2 M T^-2); dimensional algebra
// cannot distinguish torque from energy by base exponents alone.
import { evaluateSpecModel, PID_OUTPUT_UNITS, pidContractIssues } from "../spec/integrators.mjs";
import { parseExpr } from "../spec/expr.mjs";

// Base dimension vector: [L (length), M (mass), T (time), I (current), K (temp), N (amount), C (currency)]
export const DIM_NAMES = Object.freeze(["L", "M", "T", "I", "K", "N", "C"]);
const ZERO = Object.freeze([0, 0, 0, 0, 0, 0, 0]);
const u = (dims, scale = 1) => Object.freeze({ dims: Object.freeze(dims), scale });

const UNIT_TABLE = Object.freeze({
  // Dimensionless (with scale for % and deg)
  "1": u(ZERO, 1),
  "%": u(ZERO, 0.01),
  percent: u(ZERO, 0.01),
  ratio: u(ZERO, 1),
  count: u(ZERO, 1),
  items: u(ZERO, 1),
  slots: u(ZERO, 1),
  req: u(ZERO, 1),
  requests: u(ZERO, 1),
  beats: u(ZERO, 1),
  db: u(ZERO, 1),
  deg: u(ZERO, Math.PI / 180),
  "°": u(ZERO, Math.PI / 180),
  rad: u(ZERO, 1),
  x: u(ZERO, 1),
  // Length (SI base: m)
  m: u([1, 0, 0, 0, 0, 0, 0], 1),
  meter: u([1, 0, 0, 0, 0, 0, 0], 1),
  meters: u([1, 0, 0, 0, 0, 0, 0], 1),
  metre: u([1, 0, 0, 0, 0, 0, 0], 1),
  metres: u([1, 0, 0, 0, 0, 0, 0], 1),
  km: u([1, 0, 0, 0, 0, 0, 0], 1000),
  cm: u([1, 0, 0, 0, 0, 0, 0], 0.01),
  mm: u([1, 0, 0, 0, 0, 0, 0], 0.001),
  um: u([1, 0, 0, 0, 0, 0, 0], 1e-6),
  nm: u([1, 0, 0, 0, 0, 0, 0], 1e-9),
  au: u([1, 0, 0, 0, 0, 0, 0], 1.495978707e11),
  "r⊕": u([1, 0, 0, 0, 0, 0, 0], 6.371e6),
  r_earth: u([1, 0, 0, 0, 0, 0, 0], 6.371e6),
  // Volume (SI base: m^3)
  l: u([3, 0, 0, 0, 0, 0, 0], 1e-3),
  ml: u([3, 0, 0, 0, 0, 0, 0], 1e-6),
  // Mass (SI base: kg)
  kg: u([0, 1, 0, 0, 0, 0, 0], 1),
  g: u([0, 1, 0, 0, 0, 0, 0], 0.001),
  mg: u([0, 1, 0, 0, 0, 0, 0], 1e-6),
  m_sun: u([0, 1, 0, 0, 0, 0, 0], 1.98847e30),
  "m⊕": u([0, 1, 0, 0, 0, 0, 0], 5.9722e24),
  m_earth: u([0, 1, 0, 0, 0, 0, 0], 5.9722e24),
  // Time (SI base: s)
  s: u([0, 0, 1, 0, 0, 0, 0], 1),
  sec: u([0, 0, 1, 0, 0, 0, 0], 1),
  second: u([0, 0, 1, 0, 0, 0, 0], 1),
  seconds: u([0, 0, 1, 0, 0, 0, 0], 1),
  ms: u([0, 0, 1, 0, 0, 0, 0], 0.001),
  us: u([0, 0, 1, 0, 0, 0, 0], 1e-6),
  ns: u([0, 0, 1, 0, 0, 0, 0], 1e-9),
  min: u([0, 0, 1, 0, 0, 0, 0], 60),
  h: u([0, 0, 1, 0, 0, 0, 0], 3600),
  hr: u([0, 0, 1, 0, 0, 0, 0], 3600),
  day: u([0, 0, 1, 0, 0, 0, 0], 86400),
  days: u([0, 0, 1, 0, 0, 0, 0], 86400),
  yr: u([0, 0, 1, 0, 0, 0, 0], 31557600),
  year: u([0, 0, 1, 0, 0, 0, 0], 31557600),
  years: u([0, 0, 1, 0, 0, 0, 0], 31557600),
  // Frequency / angular rate (SI base: s^-1)
  hz: u([0, 0, -1, 0, 0, 0, 0], 1),
  khz: u([0, 0, -1, 0, 0, 0, 0], 1e3),
  mhz: u([0, 0, -1, 0, 0, 0, 0], 1e6),
  ghz: u([0, 0, -1, 0, 0, 0, 0], 1e9),
  rpm: u([0, 0, -1, 0, 0, 0, 0], (2 * Math.PI) / 60),
  // Electric current, temperature, amount, currency
  a: u([0, 0, 0, 1, 0, 0, 0], 1),
  ma: u([0, 0, 0, 1, 0, 0, 0], 0.001),
  k: u([0, 0, 0, 0, 1, 0, 0], 1),
  "°c": u([0, 0, 0, 0, 1, 0, 0], 1),
  "°f": u([0, 0, 0, 0, 1, 0, 0], 5 / 9),
  mol: u([0, 0, 0, 0, 0, 1, 0], 1),
  "$": u([0, 0, 0, 0, 0, 0, 1], 1),
  usd: u([0, 0, 0, 0, 0, 0, 1], 1),
  eur: u([0, 0, 0, 0, 0, 0, 1], 1),
  // Derived SI mechanics & electromagnetism
  n: u([1, 1, -2, 0, 0, 0, 0], 1),
  kn: u([1, 1, -2, 0, 0, 0, 0], 1000),
  j: u([2, 1, -2, 0, 0, 0, 0], 1),
  kj: u([2, 1, -2, 0, 0, 0, 0], 1000),
  mj: u([2, 1, -2, 0, 0, 0, 0], 1e6),
  w: u([2, 1, -3, 0, 0, 0, 0], 1),
  kw: u([2, 1, -3, 0, 0, 0, 0], 1000),
  mw: u([2, 1, -3, 0, 0, 0, 0], 1e6),
  pa: u([-1, 1, -2, 0, 0, 0, 0], 1),
  kpa: u([-1, 1, -2, 0, 0, 0, 0], 1000),
  mpa: u([-1, 1, -2, 0, 0, 0, 0], 1e6),
  v: u([2, 1, -3, -1, 0, 0, 0], 1),
  ohm: u([2, 1, -3, -2, 0, 0, 0], 1),
  // Data volume
  b: u(ZERO, 1),
  kb: u(ZERO, 1024),
  mb: u(ZERO, 1024 * 1024),
  gb: u(ZERO, 1024 * 1024 * 1024),
});

const addDims = (a, b, sign = 1) => a.map((v, i) => v + sign * b[i]);
const scaleDims = (a, factor) => a.map(v => v * factor);
export const isDimensionless = dims => dims.every(v => Math.abs(v) < 1e-9);
export const sameDimension = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-9);
const sameScale = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) / Math.max(1e-12, Math.abs(a), Math.abs(b)) < 1e-3;

function mergeScaleCandidates(list) {
  const out = [];
  for (const s of list) {
    if (!Number.isFinite(s) || s <= 0) continue;
    if (!out.some(prev => sameScale(prev, s))) out.push(s);
  }
  return out;
}

export function formatDimension(dims) {
  const parts = [];
  for (let i = 0; i < dims.length; i++) {
    if (Math.abs(dims[i]) < 1e-9) continue;
    const exp = Number(dims[i].toFixed(3));
    parts.push(exp === 1 ? DIM_NAMES[i] : `${DIM_NAMES[i]}^${exp}`);
  }
  return parts.length ? parts.join(" ") : "1";
}

function normalizeUnitString(raw) {
  return String(raw ?? "")
    .trim()
    // Both the Greek letter and the ohm sign.
    .replace(/[\u03a9\u2126]/g, "ohm")
    .replaceAll("²", "^2")
    .replaceAll("³", "^3")
    .replaceAll("⁻¹", "^-1")
    .replaceAll("⁻²", "^-2")
    .replaceAll("·", "*")
    .replaceAll("⋅", "*")
    .replaceAll("×", "*");
}

export function parseUnit(raw) {
  const cleaned = normalizeUnitString(raw);
  if (!cleaned) return { raw: "", canonical: "1", dims: [...ZERO], scale: 1, known: true };
  const slashParts = cleaned.replace(/\/\(([^()]+)\)$/, "/$1").split("/");
  if (slashParts.length > 2) return { raw: cleaned, canonical: cleaned, dims: [...ZERO], scale: 1, known: false };

  let dims = [...ZERO];
  let scale = 1;
  for (let side = 0; side < slashParts.length; side++) {
    const sign = side === 0 ? 1 : -1;
    const tokens = slashParts[side].split("*").map(t => t.trim()).filter(Boolean);
    if (!tokens.length) return { raw: cleaned, canonical: cleaned, dims: [...ZERO], scale: 1, known: false };
    for (const tok of tokens) {
      const m = /^([^\^]+?)(?:\^([-+]?\d+(?:\.\d+)?))?$/.exec(tok);
      if (!m) return { raw: cleaned, canonical: cleaned, dims: [...ZERO], scale: 1, known: false };
      const key = m[1].trim().toLowerCase();
      const exp = m[2] !== undefined ? Number(m[2]) : 1;
      if (!Number.isFinite(exp) || !Object.hasOwn(UNIT_TABLE, key)) {
        return { raw: cleaned, canonical: cleaned, dims: [...ZERO], scale: 1, known: false };
      }
      const entry = UNIT_TABLE[key];
      dims = addDims(dims, scaleDims(entry.dims, exp), sign);
      scale *= Math.pow(entry.scale, sign * exp);
    }
  }
  return { raw: cleaned, canonical: formatDimension(dims), dims, scale, known: true };
}

function evalConstNumber(ast) {
  if (!ast || typeof ast !== "object") return null;
  if (ast.kind === "lit" && typeof ast.value === "number") return ast.value;
  if (ast.kind === "unary" && ast.op === "-") {
    const v = evalConstNumber(ast.arg);
    return v == null ? null : -v;
  }
  if (ast.kind === "unary" && ast.op === "+") return evalConstNumber(ast.arg);
  if (ast.kind === "bin") {
    const l = evalConstNumber(ast.left);
    const r = evalConstNumber(ast.right);
    if (l == null || r == null) return null;
    if (ast.op === "+") return l + r;
    if (ast.op === "-") return l - r;
    if (ast.op === "*") return l * r;
    if (ast.op === "/") return r !== 0 ? l / r : null;
    if (ast.op === "^") return Math.pow(l, r);
  }
  if (ast.kind === "call" && ast.name === "sqrt" && ast.args.length === 1) {
    const v = evalConstNumber(ast.args[0]);
    return v != null && v >= 0 ? Math.sqrt(v) : null;
  }
  return null;
}

function inferExprDim(ast, env, issues, warnings, path) {
  // Numeric/boolean literals are strictly dimensionless (dims = ZERO). They NEVER bypass
  // dimensional checking on declared output units.
  const lit = (numValue = null) => ({
    dims: [...ZERO],
    scales: [1],
    isLiteral: true,
    literalValue: numValue,
    unverifiable: false,
  });
  const typed = (dims, scales = [1], unverifiable = false) => ({
    dims,
    scales: mergeScaleCandidates(scales),
    isLiteral: false,
    literalValue: null,
    unverifiable,
  });

  if (!ast || typeof ast !== "object") return lit();
  if (ast.kind === "lit") return lit(typeof ast.value === "number" ? ast.value : null);
  if (ast.kind === "id") {
    const entry = env.get(ast.name);
    if (!entry) return lit();
    return typed(entry.dims, [entry.scale]);
  }
  if (ast.kind === "unary") {
    const inner = inferExprDim(ast.arg, env, issues, warnings, path);
    if (ast.op === "!") return typed([...ZERO], [1]);
    if (inner.isLiteral && typeof inner.literalValue === "number") {
      return lit(ast.op === "-" ? -inner.literalValue : inner.literalValue);
    }
    return inner;
  }
  if (ast.kind === "ternary") {
    inferExprDim(ast.cond, env, issues, warnings, path);
    const a = inferExprDim(ast.thenNode, env, issues, warnings, path);
    const b = inferExprDim(ast.elseNode, env, issues, warnings, path);
    if (!a.isLiteral && !b.isLiteral) {
      if (!sameDimension(a.dims, b.dims)) {
        issues.push({
          code: "DIMENSIONAL_MISMATCH",
          path,
          message: `Ternary branches have incompatible dimensions (${formatDimension(a.dims)} vs ${formatDimension(b.dims)}).`,
        });
      } else if (!a.scales.some(sa => b.scales.some(sb => sameScale(sa, sb)))) {
        issues.push({
          code: "UNIT_SCALE_MISMATCH",
          path,
          message: `Ternary branches have incompatible unit scales for dimension ${formatDimension(a.dims)}.`,
        });
      }
      return typed(a.dims, [...a.scales, ...b.scales], a.unverifiable || b.unverifiable);
    }
    return a.isLiteral ? b : a;
  }
  if (ast.kind === "call") {
    const args = ast.args.map(arg => inferExprDim(arg, env, issues, warnings, path));
    const fn = ast.name;
    if (["abs", "round", "floor", "ceil"].includes(fn)) return args[0] ?? lit();
    if (["min", "max", "clamp"].includes(fn)) {
      const nonLit = args.filter(a => !a.isLiteral);
      for (let i = 1; i < nonLit.length; i++) {
        if (!sameDimension(nonLit[0].dims, nonLit[i].dims)) {
          issues.push({
            code: "DIMENSIONAL_MISMATCH",
            path,
            message: `${fn}() arguments have incompatible dimensions (${formatDimension(nonLit[0].dims)} vs ${formatDimension(nonLit[i].dims)}).`,
          });
        } else if (!nonLit[0].scales.some(sa => nonLit[i].scales.some(sb => sameScale(sa, sb)))) {
          issues.push({
            code: "UNIT_SCALE_MISMATCH",
            path,
            message: `${fn}() arguments mix incompatible unit scales for dimension ${formatDimension(nonLit[0].dims)}.`,
          });
        }
      }
      return nonLit[0] ?? lit();
    }
    if (fn === "sqrt") {
      const a = args[0] ?? lit();
      if (a.isLiteral) return lit(a.literalValue != null && a.literalValue >= 0 ? Math.sqrt(a.literalValue) : null);
      return typed(scaleDims(a.dims, 0.5), a.scales.map(s => Math.sqrt(s)), a.unverifiable);
    }
    if (fn === "pow") {
      return inferPow(args[0] ?? lit(), args[1] ?? lit(), ast.args[1], issues, warnings, path);
    }
    if (["exp", "log", "log10", "sin", "cos"].includes(fn)) {
      const a = args[0] ?? lit();
      if (!a.isLiteral && !isDimensionless(a.dims)) {
        issues.push({
          code: "TRANSCENDENTAL_NON_DIMENSIONLESS",
          path,
          message: `${fn}() requires a dimensionless argument, got ${formatDimension(a.dims)}.`,
        });
      }
      return typed([...ZERO], [1], a.unverifiable);
    }
    return lit();
  }
  if (ast.kind === "bin") {
    const l = inferExprDim(ast.left, env, issues, warnings, path);
    const r = inferExprDim(ast.right, env, issues, warnings, path);
    const op = ast.op;
    if (op === "+" || op === "-") {
      if (l.isLiteral && r.isLiteral) {
        const lv = l.literalValue, rv = r.literalValue;
        return lit(lv != null && rv != null ? (op === "+" ? lv + rv : lv - rv) : null);
      }
      if (!l.isLiteral && !r.isLiteral) {
        if (!sameDimension(l.dims, r.dims)) {
          issues.push({
            code: "DIMENSIONAL_MISMATCH",
            path,
            message: `Cannot apply "${op}" to incompatible dimensions (${formatDimension(l.dims)} vs ${formatDimension(r.dims)}).`,
          });
        } else if (!l.scales.some(sa => r.scales.some(sb => sameScale(sa, sb)))) {
          issues.push({
            code: "UNIT_SCALE_MISMATCH",
            path,
            message: `Cannot apply "${op}" to mismatched unit scales for dimension ${formatDimension(l.dims)} (convert units explicitly first).`,
          });
        }
        return typed(l.dims, l.scales.filter(sa => r.scales.some(sb => sameScale(sa, sb))).length
          ? l.scales.filter(sa => r.scales.some(sb => sameScale(sa, sb)))
          : l.scales, l.unverifiable || r.unverifiable);
      }
      // Literal + typed variable: valid only if typed side is dimensionless (or literal is 0)
      const typedSide = l.isLiteral ? r : l;
      const litSide = l.isLiteral ? l : r;
      if (!isDimensionless(typedSide.dims) && litSide.literalValue !== 0) {
        issues.push({
          code: "DIMENSIONAL_MISMATCH",
          path,
          message: `Cannot apply "${op}" between dimensional quantity (${formatDimension(typedSide.dims)}) and dimensionless literal.`,
        });
      }
      return typedSide;
    }
    if (op === "*") {
      if (l.isLiteral && r.isLiteral) {
        return lit(l.literalValue != null && r.literalValue != null ? l.literalValue * r.literalValue : null);
      }
      if (l.isLiteral || r.isLiteral) {
        const typedSide = l.isLiteral ? r : l;
        const cVal = Math.abs((l.isLiteral ? l : r).literalValue ?? evalConstNumber(l.isLiteral ? ast.left : ast.right) ?? NaN);
        // Multiplying by literal c !== 1 can either be a geometric factor (keeps scale) or a unit conversion (scale / c).
        // Multiplying by 1 is never a unit conversion!
        const nextScales = Number.isFinite(cVal) && cVal > 0 && !sameScale(cVal, 1)
          ? [...typedSide.scales, ...typedSide.scales.map(s => s / cVal)]
          : typedSide.scales;
        return typed(typedSide.dims, nextScales, typedSide.unverifiable);
      }
      const prodScales = [];
      for (const sa of l.scales) for (const sb of r.scales) prodScales.push(sa * sb);
      return typed(addDims(l.dims, r.dims, 1), prodScales, l.unverifiable || r.unverifiable);
    }
    if (op === "/") {
      if (l.isLiteral && r.isLiteral) {
        return lit(l.literalValue != null && r.literalValue != null && r.literalValue !== 0 ? l.literalValue / r.literalValue : null);
      }
      if (l.isLiteral) {
        // c / typed: dims = -typed.dims; scale is 1/typed.scale or 1/(typed.scale * c) when c !== 1 (e.g. 1000 / req/s -> ms)
        const cVal = Math.abs(l.literalValue ?? evalConstNumber(ast.left) ?? NaN);
        const invScales = r.scales.map(s => 1 / s);
        const nextScales = Number.isFinite(cVal) && cVal > 0 && !sameScale(cVal, 1)
          ? [...invScales, ...invScales.map(s => s / cVal)]
          : invScales;
        return typed(scaleDims(r.dims, -1), nextScales, r.unverifiable);
      }
      if (r.isLiteral) {
        // typed / c: dims = typed.dims; scale is typed.scale (geometric) or typed.scale * c (unit conversion like ms / 1000 -> s)
        const cVal = Math.abs(r.literalValue ?? evalConstNumber(ast.right) ?? NaN);
        const nextScales = Number.isFinite(cVal) && cVal > 0 && !sameScale(cVal, 1)
          ? [...l.scales, ...l.scales.map(s => s * cVal)]
          : l.scales;
        return typed(l.dims, nextScales, l.unverifiable);
      }
      const divScales = [];
      for (const sa of l.scales) for (const sb of r.scales) divScales.push(sa / sb);
      return typed(addDims(l.dims, r.dims, -1), divScales, l.unverifiable || r.unverifiable);
    }
    if (op === "^") {
      return inferPow(l, r, ast.right, issues, warnings, path);
    }
    if (["<", "<=", ">", ">=", "==", "!="].includes(op)) {
      if (!l.isLiteral && !r.isLiteral) {
        if (!sameDimension(l.dims, r.dims)) {
          issues.push({
            code: "DIMENSIONAL_MISMATCH",
            path,
            message: `Cannot compare incompatible dimensions (${formatDimension(l.dims)} ${op} ${formatDimension(r.dims)}).`,
          });
        } else if (!l.scales.some(sa => r.scales.some(sb => sameScale(sa, sb)))) {
          issues.push({
            code: "UNIT_SCALE_MISMATCH",
            path,
            message: `Cannot compare mismatched unit scales for dimension ${formatDimension(l.dims)}.`,
          });
        }
      }
      return typed([...ZERO], [1]);
    }
    if (op === "&&" || op === "||") return typed([...ZERO], [1]);
  }
  return lit();
}

function inferPow(base, exp, expAst, issues, warnings, path) {
  if (base.isLiteral) {
    const bv = base.literalValue;
    const ev = exp.literalValue ?? evalConstNumber(expAst);
    return {
      dims: [...ZERO],
      scales: [1],
      isLiteral: exp.isLiteral,
      literalValue: bv != null && ev != null ? Math.pow(bv, ev) : null,
      unverifiable: false,
    };
  }
  if (isDimensionless(base.dims)) {
    return { dims: [...ZERO], scales: [1], isLiteral: false, literalValue: null, unverifiable: base.unverifiable };
  }
  const constExp = evalConstNumber(expAst);
  if (constExp !== null && Number.isFinite(constExp)) {
    return {
      dims: scaleDims(base.dims, constExp),
      scales: mergeScaleCandidates(base.scales.map(s => Math.pow(s, constExp))),
      isLiteral: false,
      literalValue: null,
      unverifiable: base.unverifiable,
    };
  }
  if (!exp.isLiteral && !isDimensionless(exp.dims)) {
    issues.push({
      code: "EXPONENT_NON_DIMENSIONLESS",
      path,
      message: `Dimensional quantity (${formatDimension(base.dims)}) cannot be raised to a dimensional exponent (${formatDimension(exp.dims)}).`,
    });
  } else {
    warnings.push({
      code: "UNVERIFIABLE_VARIABLE_EXPONENT",
      path,
      message: `Dimensional quantity (${formatDimension(base.dims)}) raised to a variable exponent cannot be statically dimension-checked.`,
    });
  }
  return { dims: base.dims, scales: base.scales, isLiteral: false, literalValue: null, unverifiable: true };
}

export function detectExtrapolation(parameters = [], values = {}) {
  const violations = [];
  for (const p of parameters) {
    if (!Object.hasOwn(values, p.id)) continue;
    const v = values[p.id];
    if (!Number.isFinite(v) || v < p.min || v > p.max) {
      violations.push({
        id: p.id,
        value: v,
        min: p.min,
        max: p.max,
        unit: p.unit ?? "",
      });
    }
  }
  return { extrapolated: violations.length > 0, violations };
}

export function checkNumericalBoundaries(spec, { maxCorners = 256 } = {}) {
  const params = Array.isArray(spec?.parameters) ? spec.parameters : [];
  const equations = Array.isArray(spec?.model?.equations) ? spec.model.equations : [];
  const issues = [];
  const probeSets = [];

  if (!params.length) {
    probeSets.push({});
  } else {
    const defaults = Object.fromEntries(params.map(p => [p.id, p.default]));
    const allMin = Object.fromEntries(params.map(p => [p.id, p.min]));
    const allMax = Object.fromEntries(params.map(p => [p.id, p.max]));
    probeSets.push(defaults, allMin, allMax);
    for (const p of params) {
      probeSets.push({ ...defaults, [p.id]: p.min }, { ...defaults, [p.id]: p.max });
    }
    const cornerCount = 2 ** Math.min(params.length, 8);
    if (params.length <= 8 && cornerCount <= maxCorners) {
      for (let mask = 0; mask < cornerCount; mask++) {
        const pt = {};
        for (let i = 0; i < params.length; i++) {
          pt[params[i].id] = (mask & (1 << i)) ? params[i].max : params[i].min;
        }
        probeSets.push(pt);
      }
    }
  }

  const seen = new Set();
  let evaluated = 0;
  for (const pt of probeSets) {
    const key = JSON.stringify(pt);
    if (seen.has(key)) continue;
    seen.add(key);
    evaluated++;
    try {
      const out = evaluateSpecModel(spec, pt);
      for (const eq of equations) {
        if (out[eq.id] === null && (eq.definedWhen || eq.output === "settlingS") && eq.unavailable) continue;
        if (!Number.isFinite(out[eq.id])) {
          issues.push({
            code: "NON_FINITE_BOUNDARY",
            path: `$.model.equations.${eq.id}`,
            message: `Equation "${eq.id}" produced non-finite value (${out[eq.id]}) at ${key}.`,
          });
        }
      }
    } catch (err) {
      issues.push({
        code: "BOUNDARY_EVAL_ERROR",
        path: "$.model.equations",
        message: `Equation evaluation threw at ${key}: ${err.message}`,
      });
    }
  }
  return { ok: issues.length === 0, evaluated, issues };
}

export function checkSpecDimensions(spec) {
  const issues = [];
  const warnings = [];
  const env = new Map();
  const units = {};

  for (const c of spec?.model?.constants ?? []) {
    const parsed = parseUnit(c.unit ?? "");
    if (!parsed.known) {
      issues.push({
        code: "UNKNOWN_UNIT",
        path: `$.model.constants.${c.id}.unit`,
        message: `Unrecognized unit "${c.unit}" on constant "${c.id}".`,
      });
    }
    env.set(c.id, parsed);
    units[c.id] = { unit: c.unit ?? "", dimension: parsed.canonical, scale: parsed.scale, known: parsed.known };
  }

  for (const p of spec?.parameters ?? []) {
    const parsed = parseUnit(p.unit ?? "");
    if (!parsed.known) {
      issues.push({
        code: "UNKNOWN_UNIT",
        path: `$.parameters.${p.id}.unit`,
        message: `Unrecognized unit "${p.unit}" on parameter "${p.id}".`,
      });
    }
    env.set(p.id, parsed);
    units[p.id] = { unit: p.unit ?? "", dimension: parsed.canonical, scale: parsed.scale, known: parsed.known };
  }

  const pid = spec?.model?.integrator === "pid-second-order-v1";
  if (pid) issues.push(...pidContractIssues(spec));
  const equationChecks = [];
  for (const [i, eq] of (spec?.model?.equations ?? []).entries()) {
    const path = `$.model.equations[${i}](${eq.id})`;
    const declared = parseUnit(eq.unit ?? "");
    if (!declared.known) {
      issues.push({
        code: "UNKNOWN_UNIT",
        path: `${path}.unit`,
        message: `Unrecognized unit "${eq.unit}" on equation "${eq.id}".`,
      });
    }
    if (pid) {
      const expected = PID_OUTPUT_UNITS[eq.output];
      equationChecks.push({
        id: eq.id, declaredUnit: eq.unit, declaredDimension: declared.canonical, declaredScale: declared.scale,
        source: spec.model.integrator, output: eq.output, expectedUnit: expected,
        derivedDimension: null, unverifiable: !Object.hasOwn(PID_OUTPUT_UNITS, eq.output),
      });
      continue;
    }
    let derived = null;
    try {
      if (eq.definedWhen) inferExprDim(parseExpr(eq.definedWhen), env, issues, warnings, path + ".definedWhen");
      const ast = parseExpr(eq.expr);
      derived = inferExprDim(ast, env, issues, warnings, path);
      if (!derived.unverifiable && declared.known) {
        if (!sameDimension(derived.dims, declared.dims)) {
          issues.push({
            code: "UNIT_DECLARATION_MISMATCH",
            path,
            message: `Equation "${eq.id}" derives dimension ${formatDimension(derived.dims)} but declares unit "${eq.unit || "1"}" (${declared.canonical}).`,
          });
        } else if (!derived.isLiteral && !derived.scales.some(s => sameScale(s, declared.scale))) {
          issues.push({
            code: "UNIT_SCALE_MISMATCH",
            path,
            message: `Equation "${eq.id}" has matching dimension ${declared.canonical} but incompatible unit scale for "${eq.unit || "1"}" (expected scale ${declared.scale}, derived ${derived.scales.join(" or ")}).`,
          });
        }
      }
    } catch (err) {
      issues.push({ code: "INVALID_EXPR", path, message: err.message });
    }
    const effective = declared.known ? declared : (derived ? { dims: derived.dims, scale: derived.scales[0] ?? 1, canonical: formatDimension(derived.dims), known: true } : parseUnit(""));
    env.set(eq.id, effective);
    equationChecks.push({
      id: eq.id,
      declaredUnit: eq.unit ?? "",
      declaredDimension: declared.canonical,
      declaredScale: declared.scale,
      derivedDimension: derived ? formatDimension(derived.dims) : null,
      unverifiable: Boolean(derived?.unverifiable),
    });
  }

  const boundaries = checkNumericalBoundaries(spec);
  for (const b of boundaries.issues) issues.push(b);

  return {
    ok: issues.length === 0,
    units,
    equations: equationChecks,
    boundariesEvaluated: boundaries.evaluated,
    warnings,
    issues,
  };
}
