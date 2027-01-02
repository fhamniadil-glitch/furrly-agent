// Says where every number in a model comes from. A number is quoted from a source,
// worked out, or chosen for the lesson. Code checks that the origin exists and adds
// up. A reviewer still judges whether a chosen value is a fair one.
import { numbersInCode } from "../codebase/syntax.mjs";
import { evaluateExpr, parseExpr } from "../spec/expr.mjs";
import { classifySource } from "./credibility.mjs";
import { statedNumbers } from "./figures.mjs";

const filled = (v, n) => typeof v === "string" && v.trim().length >= n;
const same = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));

// 0, 1 and 2 count, switch, halve and square. They carry no measurement of their own.
const structural = new Set([0, 1, 2]);

// The numbers an expression brings with it. Rounding digits only set the display, and
// 100 only converts when it divides, or when the result is a percentage.
export function literals(expr, unit) {
  const found = new Set();
  const visit = (node, exempt = false) => {
    if (!node || typeof node !== "object") return;
    if (node.kind === "lit") {
      if (typeof node.value === "number" && !exempt && !structural.has(node.value) && !(node.value === 100 && unit === "%")) found.add(node.value);
    } else if (node.kind === "call") node.args.forEach((a, i) => visit(a, node.name === "round" && i === 1));
    else if (node.kind === "bin") {
      visit(node.left);
      visit(node.right, node.op === "/" && node.right.kind === "lit" && node.right.value === 100);
    } else for (const part of [node.arg, node.cond, node.thenNode, node.elseNode]) visit(part);
  };
  try { visit(parseExpr(expr)); } catch { /* The spec validator reports a broken expression. */ }
  return [...found];
}

// Every number literal in a Studio model file, leaving out comments, text and rounding digits.
export function sourceLiterals(code) {
  const found = new Set();
  for (const { value, role } of numbersInCode(String(code))) {
    if (role !== "digits" && !(role === "divisor" && value === 100) && Number.isFinite(value) && !structural.has(Math.abs(value))) found.add(value);
  }
  return [...found];
}

/**
 * Every number that needs an origin, as { key, value, label, unit, where }.
 * A constant or a slider goes by its ID, a preset's own value by preset.slider, and
 * a number inside a formula by the number itself.
 */
export function modelNumbers(doc, { model } = {}) {
  const rows = [];
  if (doc?.schema !== "visualize.spec/1") {
    return sourceLiterals(model ?? "").map(value => ({ key: String(value), value, label: "The number " + value, unit: "", where: "model.mjs" }));
  }
  const add = (key, value, label, unit, where) => rows.push({ key, value, label, unit: unit ?? "", where });
  for (const c of doc.model?.constants ?? []) add(c.id, c.value, c.label ?? c.id, c.unit, "constant " + c.id);
  const inside = new Map();
  for (const eq of doc.model?.equations ?? []) {
    for (const value of new Set([...literals(eq.expr, eq.unit), ...(eq.definedWhen ? literals(eq.definedWhen, eq.unit) : [])])) {
      if (!inside.has(value)) inside.set(value, []);
      inside.get(value).push(eq);
    }
  }
  for (const [value, eqs] of inside) {
    rows.push({ key: String(value), value, label: "In " + eqs.map(e => e.label ?? e.id).join(", "), unit: "", where: "equation " + eqs.map(e => e.id).join(", "), in: eqs.map(e => e.id) });
  }
  // A slider without a unit picks a view or counts things on screen. One with a unit is a quantity.
  const measured = new Map((doc.parameters ?? []).filter(p => p.unit?.trim()).map(p => [p.id, p]));
  // Nothing at all, or all of it, is where a slider ends rather than a measurement.
  const end = (p, value) => value === 0 || (value === 100 && p.unit.trim() === "%");
  for (const p of measured.values()) if (!end(p, p.default)) add(p.id, p.default, p.label ?? p.id, p.unit, "starting value of " + p.id);
  for (const v of doc.variants ?? []) {
    for (const [id, value] of Object.entries(v.defaults ?? {})) {
      const p = measured.get(id);
      if (p && value !== p.default && !end(p, value)) add(v.name + "." + id, value, (p.label ?? id) + ", " + (v.label ?? v.name), p.unit, "preset " + v.name);
    }
  }
  return rows;
}

// Pi and e are mathematics, the others define a scale or a unit, and a whole number with few digits is a count or a
// conversion. A long decimal, or a very large or small number that is not a power of ten, was measured by somebody.
const DEFINED = [Math.PI, Math.E, 273.15, 0.3048, 0.0254, 1.609344, 1609.344, 0.45359237, 4.184, 365.25];
const defined = value => DEFINED.some(k => Math.abs(k - value) < 1e-4 * Math.min(1, k));
const measured = value => !defined(value) && !powerOfTen(value) && (Math.abs(value) >= 1e7 || Math.abs(value) < 1e-3
  || (!Number.isInteger(value) && String(value).replace(/^0?\.?0*|\./g, "").length >= 4));
const powerOfTen = value => value > 0 && same(Math.log10(value), Math.round(Math.log10(value)));

// A result matches when it rounds to the value as written: 6.2832 stands for 2 * pi.
function rounds(result, value) {
  const [digits, power = "0"] = String(value).toLowerCase().split("e");
  const step = 10 ** (Number(power) - (digits.split(".")[1]?.length ?? 0));
  return Number.isFinite(result) && Math.abs(result - value) <= step / 2 + 1e-9 * Math.abs(value);
}

// The spec validator reports an address that cannot be read.
const sourceStatus = s => { try { return classifySource(s); } catch { return { status: "undeclared", reason: `${s.id} needs a valid address.` }; } };

function originIssue(row, n, doc, sources) {
  const name = `${row.label} (${row.where})`;
  if (!n || typeof n !== "object" || Array.isArray(n)) return row.where === "model.mjs" ? `${name} has no origin. Say where it comes from.` : `${name} is ${row.value}${row.unit ? " " + row.unit.trim() : ""}, and nothing says where that comes from.`;
  const extra = Object.keys(n).find(k => !["source", "passage", "calculated", "chosen", "why", "in"].includes(k));
  if (extra) return `${name} has an unknown field ${extra}.`;
  if (n.chosen !== undefined) {
    if (n.source !== undefined || n.calculated !== undefined) return `${name} is either chosen, or taken from a source or a calculation. Keep one.`;
    if (!filled(n.chosen, 20)) return `${name} is chosen for the lesson. Say why this value.`;
  } else if (n.source === undefined && n.calculated === undefined) return `${name} needs a source with its passage, a calculation, or a reason it was chosen.`;
  if (row.in && (!Array.isArray(n.in) || row.in.some(id => !n.in.includes(id)) || n.in.some(id => !row.in.includes(id)))) {
    return `${name} must list the equations that use it: in ${JSON.stringify(row.in)}.`;
  }
  if (n.source !== undefined) {
    if (!sources.has(n.source)) return `${name} cites ${n.source}, which is not in the source list.`;
    const { status, reason } = sourceStatus(sources.get(n.source));
    if (status !== "credible") return `${name} needs a credible source. ${reason}`;
    if (!filled(n.passage, 8) || n.passage.length > 350) return `${name} needs a short exact passage from ${n.source}.`;
  }
  const stated = n.source !== undefined ? statedNumbers(n.passage) : [];
  if (n.calculated === undefined) {
    return n.chosen !== undefined || stated.some(v => same(v, row.value)) ? null
      : `${name} is ${row.value}, but the passage from ${n.source} does not say so. Quote the number, or show the calculation.`;
  }
  if (!filled(n.why, 8)) return `${name} is worked out. Say in why what the calculation means.`;
  const repeats = literals(n.calculated, "").some(v => same(v, Math.abs(row.value)));
  if (repeats && n.source === undefined && !powerOfTen(row.value) && !defined(row.value)) {
    return `${name} only repeats the number in calculated. Show the calculation, quote a source, or say why it was chosen.`;
  }
  let result;
  try {
    const known = Object.fromEntries((doc.model?.constants ?? []).filter(c => c.id !== row.key).map(c => [c.id, c.value]));
    result = evaluateExpr(n.calculated, known);
  } catch (err) { return `${name} has a calculation that does not run. ${err.message}`; }
  if (!rounds(result, row.value)) return `${name} is ${row.value}, but ${n.calculated} gives ${Number(result.toPrecision(6))}.`;
  if (n.source === undefined) {
    const found = literals(n.calculated, "").find(measured);
    if (found !== undefined) return `${name} is worked out from ${found}, which looks measured. Give the source it comes from, with its passage.`;
  } else {
    const used = literals(n.calculated, "").concat([...n.calculated.matchAll(/(?<![\w.])[12](?![\w.])/g)].map(m => Number(m[0])));
    if (!used.some(v => stated.some(s => same(Math.abs(s), v)))) return `${name} says it is worked out from ${n.source}, but the calculation uses no number from that passage.`;
  }
  return null;
}

/** Name every model number without a sound origin, and every origin that no longer has a number. */
export function numberIssues(doc, options = {}) {
  const record = doc?.evidence ?? doc ?? {};
  const origins = doc?.numbers ?? {};
  const sources = new Map((record.sources ?? []).map(s => [s?.id, s]));
  const rows = modelNumbers(doc, options);
  const issues = rows.map(row => originIssue(row, Object.hasOwn(origins, row.key) ? origins[row.key] : null, doc, sources)).filter(Boolean);
  const known = new Set(rows.map(r => r.key));
  for (const key of Object.keys(origins)) if (!known.has(key)) issues.push(`numbers.${key} describes a number the model does not use. Remove it.`);
  return issues;
}

/** What the reader sees: each number, its value, and where it comes from. */
export function numberOrigins(doc, options = {}) {
  const origins = doc?.numbers;
  if (!origins) return [];
  return modelNumbers(doc, options).filter(r => origins[r.key]).map(({ key, label, value, unit }) => {
    const { source, passage, calculated, chosen, why } = origins[key];
    return { label, value: String(value) + (unit.trim() ? (/^[%°]/.test(unit.trim()) ? "" : " ") + unit.trim() : ""),
      from: source ? (calculated ? "worked out from a source" : "from a source") : calculated ? (/^[\d.]+$/.test(calculated.trim()) ? "a conversion" : "worked out") : "chosen for this lesson",
      note: [source || !/^[\d.]+$/.test(calculated?.trim() ?? "") ? calculated : "", chosen ?? why].filter(Boolean).join(" · "), ...(source ? { source, passage } : {}) };
  });
}
