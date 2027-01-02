// Typeset one of the model's own equations as MathML, so what an engineer reads
// is what the page computes.
import { parseExpr } from "../spec/expr.mjs";

const NS = "http://www.w3.org/1998/Math/MathML";
const el = (tag, ...kids) => { const n = document.createElementNS(NS, tag); n.append(...kids); return n; };
const op = s => el("mo", s), num = v => el("mn", String(Number(v.toPrecision(6))));
const level = n => n.kind === "bin" ? { "+": 1, "-": 1, "*": 2, "/": 4, "^": 3 }[n.op] : n.kind === "unary" ? 1 : 4;

const GREEK = { alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", eta: "η", theta: "θ", kappa: "κ", lambda: "λ", mu: "μ", nu: "ν", pi: "π", rho: "ρ", sigma: "σ", tau: "τ", phi: "φ", omega: "ω" };
export const letter = name => Object.hasOwn(GREEK, name) ? GREEK[name] : name;

// "F_fan" is F with the subscript "fan". "lambda" is λ.
export function symbol(name) {
  const [main, sub] = name.split("_");
  return sub ? el("msub", el("mi", letter(main)), el("mtext", sub)) : el("mi", letter(main));
}

export function formula(equation, symbols, constants) {
  const wrap = (n, min) => level(n) < min ? el("mrow", op("("), draw(n), op(")")) : draw(n);
  function draw(n) {
    if (n.kind === "lit") return num(n.value);
    if (n.kind === "id") return symbols[n.name] ? symbol(symbols[n.name]) : num(constants.find(c => c.id === n.name).value);
    if (n.kind === "unary") return el("mrow", op("−"), wrap(n.arg, 2));
    if (n.kind === "call") {
      if (n.name === "round") return draw(n.args[0]);
      if (n.name === "sqrt") return el("msqrt", draw(n.args[0]));
      if (n.name === "exp") return el("msup", el("mi", "e"), draw(n.args[0]));
      return el("mrow", el("mi", n.name), op("("), ...n.args.flatMap((a, i) => i ? [op(","), draw(a)] : [draw(a)]), op(")"));
    }
    if (n.op === "/") return el("mfrac", draw(n.left), draw(n.right));
    if (n.op === "^") {
      // A fraction in an exponent is too small to read when it is stacked.
      const power = n.right.kind === "bin" && n.right.op === "/" ? el("mrow", wrap(n.right.left, 2), op("/"), wrap(n.right.right, 3)) : draw(n.right);
      return el("msup", wrap(n.left, 4), power);
    }
    if (n.op === "*") {
      // A leading minus reads as part of the product.
      const left = n.left.kind === "unary" ? draw(n.left) : wrap(n.left, 2), right = wrap(n.right, 2);
      const number = n.right.kind === "lit" || (n.right.kind === "id" && !symbols[n.right.name]);
      return number ? el("mrow", left, op("×"), right) : el("mrow", left, op("\u2062"), right);
    }
    return el("mrow", draw(n.left), op(n.op === "-" ? "−" : "+"), wrap(n.right, n.op === "-" ? 2 : 1));
  }
  const ast = parseExpr(equation.expr);
  const math = el("math", symbol(symbols[equation.id]), op(ast.kind === "call" && ast.name === "round" ? "≈" : "="), draw(ast));
  math.setAttribute("display", "block");
  return math;
}
