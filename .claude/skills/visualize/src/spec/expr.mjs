// Safe, deterministic, zero-eval constrained expression parser and evaluator.
// Works identically in Node and offline browser builds without Function/eval.
const MAX_TOKENS = 160;
const MAX_DEPTH = 24;
const FORBIDDEN = new Set(["__proto__", "constructor", "prototype"]);

const FUNCS = Object.freeze({
  min: (...a) => Math.min(...a),
  max: (...a) => Math.max(...a),
  abs: x => Math.abs(x),
  sqrt: x => Math.sqrt(x),
  round: (x, d = 0) => { const f = 10 ** Math.max(0, Math.min(8, Math.trunc(d))); return Math.round(x * f) / f; },
  floor: x => Math.floor(x),
  ceil: x => Math.ceil(x),
  log: x => Math.log(x),
  log10: x => Math.log10(x),
  exp: x => Math.exp(x),
  pow: (a, b) => Math.pow(a, b),
  clamp: (x, lo, hi) => Math.min(hi, Math.max(lo, x)),
  sin: x => Math.sin(x),
  cos: x => Math.cos(x),
});

export class ExprError extends Error {
  constructor(message) {
    super(message);
    this.name = "ExprError";
  }
}

export function tokenize(src) {
  if (typeof src !== "string" || !src.trim() || src.length > 512) {
    throw new ExprError("Expression must be nonempty text up to 512 characters.");
  }
  const tokens = [];
  let i = 0;
  while (i < src.length) {
    if (tokens.length >= MAX_TOKENS) throw new ExprError("Expression exceeds token limit.");
    const ch = src[i];
    if (/\s/.test(ch)) { i++; continue; }
    const two = src.slice(i, i + 2);
    if (["<=", ">=", "==", "!=", "&&", "||"].includes(two)) {
      tokens.push({ type: "op", value: two });
      i += 2;
      continue;
    }
    if ("+-*/^?:(),<>!".includes(ch)) {
      tokens.push({ type: "op", value: ch });
      i++;
      continue;
    }
    if (/\d/.test(ch) || (ch === "." && /\d/.test(src[i + 1] ?? ""))) {
      const m = /^\d*(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(src.slice(i));
      const num = Number(m[0]);
      if (!m[0] || !Number.isFinite(num)) throw new ExprError("Invalid number in expression.");
      tokens.push({ type: "num", value: num });
      i += m[0].length;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i));
      if (FORBIDDEN.has(m[0])) throw new ExprError("Forbidden identifier: " + m[0]);
      tokens.push({ type: "id", value: m[0] });
      i += m[0].length;
      continue;
    }
    throw new ExprError("Unexpected character in expression: " + ch);
  }
  return tokens;
}

export function parseExpr(src) {
  const tokens = tokenize(src);
  let pos = 0;
  const peek = () => tokens[pos];
  const take = () => tokens[pos++];
  const match = op => peek()?.type === "op" && peek().value === op ? (pos++, true) : false;

  function expr(depth) {
    if (depth > MAX_DEPTH) throw new ExprError("Expression nesting too deep.");
    return ternary(depth);
  }
  function ternary(d) {
    const cond = orExpr(d);
    if (!match("?")) return cond;
    const thenNode = expr(d + 1);
    if (!match(":")) throw new ExprError("Expected ':' in ternary expression.");
    const elseNode = expr(d + 1);
    return { kind: "ternary", cond, thenNode, elseNode };
  }
  function orExpr(d) {
    let left = andExpr(d);
    while (match("||")) left = { kind: "bin", op: "||", left, right: andExpr(d + 1) };
    return left;
  }
  function andExpr(d) {
    let left = eqExpr(d);
    while (match("&&")) left = { kind: "bin", op: "&&", left, right: eqExpr(d + 1) };
    return left;
  }
  function eqExpr(d) {
    let left = relExpr(d);
    while (peek()?.type === "op" && (peek().value === "==" || peek().value === "!=")) {
      left = { kind: "bin", op: take().value, left, right: relExpr(d + 1) };
    }
    return left;
  }
  function relExpr(d) {
    let left = addExpr(d);
    while (peek()?.type === "op" && ["<", "<=", ">", ">="].includes(peek().value)) {
      left = { kind: "bin", op: take().value, left, right: addExpr(d + 1) };
    }
    return left;
  }
  function addExpr(d) {
    let left = mulExpr(d);
    while (peek()?.type === "op" && (peek().value === "+" || peek().value === "-")) {
      left = { kind: "bin", op: take().value, left, right: mulExpr(d + 1) };
    }
    return left;
  }
  function mulExpr(d) {
    let left = unaryExpr(d);
    while (peek()?.type === "op" && (peek().value === "*" || peek().value === "/")) {
      left = { kind: "bin", op: take().value, left, right: unaryExpr(d + 1) };
    }
    return left;
  }
  function unaryExpr(d) {
    if (peek()?.type === "op" && ["-", "+", "!"].includes(peek().value)) {
      return { kind: "unary", op: take().value, arg: unaryExpr(d + 1) };
    }
    return powExpr(d);
  }
  function powExpr(d) {
    const base = primary(d);
    if (match("^")) return { kind: "bin", op: "^", left: base, right: unaryExpr(d + 1) };
    return base;
  }
  function primary(d) {
    const t = peek();
    if (!t) throw new ExprError("Unexpected end of expression.");
    if (t.type === "num") { take(); return { kind: "lit", value: t.value }; }
    if (t.type === "id") {
      take();
      if (t.value === "true") return { kind: "lit", value: true };
      if (t.value === "false") return { kind: "lit", value: false };
      if (t.value === "PI") return { kind: "lit", value: Math.PI };
      if (match("(")) {
        if (!Object.hasOwn(FUNCS, t.value)) throw new ExprError("Unknown function: " + t.value);
        const args = [];
        if (!match(")")) {
          do { args.push(expr(d + 1)); } while (match(","));
          if (!match(")")) throw new ExprError("Expected ')' after function arguments.");
        }
        return { kind: "call", name: t.value, args };
      }
      return { kind: "id", name: t.value };
    }
    if (match("(")) {
      const inner = expr(d + 1);
      if (!match(")")) throw new ExprError("Expected ')'.");
      return inner;
    }
    throw new ExprError("Unexpected token: " + t.value);
  }

  const ast = expr(0);
  if (pos !== tokens.length) throw new ExprError("Unexpected trailing token: " + tokens[pos].value);
  return ast;
}

export function collectExprIdentifiers(ast, out = new Set()) {
  if (!ast) return out;
  if (ast.kind === "id") out.add(ast.name);
  else if (ast.kind === "unary") collectExprIdentifiers(ast.arg, out);
  else if (ast.kind === "bin") { collectExprIdentifiers(ast.left, out); collectExprIdentifiers(ast.right, out); }
  else if (ast.kind === "ternary") {
    collectExprIdentifiers(ast.cond, out);
    collectExprIdentifiers(ast.thenNode, out);
    collectExprIdentifiers(ast.elseNode, out);
  } else if (ast.kind === "call") {
    for (const a of ast.args) collectExprIdentifiers(a, out);
  }
  return out;
}

function finiteNum(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) throw new ExprError("Expression produced a non-finite number.");
  return n;
}

function evalNode(node, scope) {
  if (node.kind === "lit") return node.value;
  if (node.kind === "id") {
    if (!Object.hasOwn(scope, node.name)) throw new ExprError("Unknown variable: " + node.name);
    if (scope[node.name] == null) throw new ExprError("Readout is outside its domain: " + node.name);
    const v = scope[node.name];
    if (typeof v === "number" && !Number.isFinite(v)) throw new ExprError("Non-finite variable value: " + node.name);
    return v;
  }
  if (node.kind === "unary") {
    const v = evalNode(node.arg, scope);
    if (node.op === "!") return !v;
    return node.op === "-" ? -finiteNum(v) : finiteNum(v);
  }
  if (node.kind === "ternary") {
    return evalNode(node.cond, scope) ? evalNode(node.thenNode, scope) : evalNode(node.elseNode, scope);
  }
  if (node.kind === "bin") {
    if (node.op === "&&") return Boolean(evalNode(node.left, scope)) && Boolean(evalNode(node.right, scope));
    if (node.op === "||") return Boolean(evalNode(node.left, scope)) || Boolean(evalNode(node.right, scope));
    const l = evalNode(node.left, scope);
    const r = evalNode(node.right, scope);
    switch (node.op) {
      case "+": return finiteNum(finiteNum(l) + finiteNum(r));
      case "-": return finiteNum(finiteNum(l) - finiteNum(r));
      case "*": return finiteNum(finiteNum(l) * finiteNum(r));
      case "/": {
        const denom = finiteNum(r);
        if (denom === 0) throw new ExprError("Division by zero in expression.");
        return finiteNum(finiteNum(l) / denom);
      }
      case "^": return finiteNum(Math.pow(finiteNum(l), finiteNum(r)));
      case "<": return finiteNum(l) < finiteNum(r);
      case "<=": return finiteNum(l) <= finiteNum(r);
      case ">": return finiteNum(l) > finiteNum(r);
      case ">=": return finiteNum(l) >= finiteNum(r);
      case "==": return l === r;
      case "!=": return l !== r;
    }
  }
  if (node.kind === "call") {
    if (typeof node.name !== "string" || !Object.hasOwn(FUNCS, node.name) || !Array.isArray(node.args)) {
      throw new ExprError("Unknown function or malformed call: " + String(node.name));
    }
    const fn = FUNCS[node.name];
    const args = node.args.map(a => finiteNum(evalNode(a, scope)));
    return finiteNum(fn(...args));
  }
  throw new ExprError("Unsupported AST node.");
}

// A model runs the same few expressions many thousands of times, so each is read once.
const parsed = new Map();
function parseOnce(src) {
  let ast = parsed.get(src);
  if (!ast) {
    if (parsed.size >= 512) parsed.clear();
    parsed.set(src, ast = parseExpr(src));
  }
  return ast;
}

export function evaluateExpr(src, scope = {}) {
  const ast = typeof src === "string" ? parseOnce(src) : src;
  const val = evalNode(ast, scope);
  if (typeof val === "number" && !Number.isFinite(val)) {
    throw new ExprError("Expression produced a non-finite number.");
  }
  return val;
}

export function evaluateModelEquations(equations, params = {}, constants = []) {
  const scope = Object.create(null);
  for (const c of constants ?? []) {
    if (c && typeof c.id === "string" && !FORBIDDEN.has(c.id) && Number.isFinite(c.value)) {
      scope[c.id] = c.value;
    }
  }
  for (const [k, v] of Object.entries(params)) {
    if (FORBIDDEN.has(k)) continue;
    if (typeof v === "number") {
      if (!Number.isFinite(v)) throw new ExprError("Parameter must be a finite number: " + k);
      scope[k] = v;
    } else if (typeof v === "boolean") {
      scope[k] = v;
    }
  }
  for (const eq of equations ?? []) {
    if (!eq || typeof eq.id !== "string" || FORBIDDEN.has(eq.id)) {
      throw new ExprError("Invalid or forbidden equation identifier.");
    }
    const defined = eq.definedWhen === undefined ? true : evaluateExpr(eq.definedWhen, scope);
    if (typeof defined !== "boolean") throw new ExprError("definedWhen must evaluate to a boolean.");
    scope[eq.id] = defined ? evaluateExpr(eq.expr, scope) : null;
  }
  return { ...scope };
}
