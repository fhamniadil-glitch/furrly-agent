import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import {
  parseUnit,
  sameDimension,
  checkSpecDimensions,
  checkNumericalBoundaries,
  detectExtrapolation,
} from "./dimensions.mjs";

const root = resolve(import.meta.dirname, "../..");

test("parseUnit handles SI base, compound, Unicode superscript, and derived units", () => {
  const torque = parseUnit("N*m");
  const energy = parseUnit("J");
  const power = parseUnit("W");
  const torqueDotOmega = parseUnit("N·m/s");
  assert.equal(torque.known, true);
  assert.ok(sameDimension(torque.dims, energy.dims));
  assert.ok(sameDimension(power.dims, torqueDotOmega.dims));

  const accel = parseUnit("m/s²");
  const accelCaret = parseUnit("m/s^2");
  assert.ok(sameDimension(accel.dims, accelCaret.dims));

  for (const ohm of ["\u03a9", "\u2126", "ohm", "V/A"]) assert.ok(sameDimension(parseUnit(ohm).dims, parseUnit("W/A^2").dims), ohm);
  assert.equal(parseUnit("k\u03a9").known, false, "a prefix is not guessed");

  const unknown = parseUnit("furlongs/fortnight");
  assert.equal(unknown.known, false);
});

test("all four bundled declarative specs pass dimensional and boundary integrity checks", () => {
  for (const name of ["queue-latency", "orbital-escape", "compound-growth", "gear-pair"]) {
    const spec = JSON.parse(readFileSync(resolve(root, `examples/specs/${name}.spec.json`), "utf8"));
    const report = checkSpecDimensions(spec);
    assert.equal(report.ok, true, `${name} failed dimensional audit: ${JSON.stringify(report.issues)}`);
    assert.ok(report.boundariesEvaluated >= 3);
  }
});

test("checkSpecDimensions catches mixed-unit addition, wrong output unit, transcendental non-dimensionless, and boundary division by zero", () => {
  const base = JSON.parse(readFileSync(resolve(root, "examples/specs/gear-pair.spec.json"), "utf8"));

  // 1. Adding torque (N*m) + speed (rpm)
  const mixedAdd = structuredClone(base);
  mixedAdd.model.equations.push({ id: "nonsense", label: "Bad", unit: "N*m", expr: "inputTorqueNm + inputRpm" });
  const r1 = checkSpecDimensions(mixedAdd);
  assert.equal(r1.ok, false);
  assert.ok(r1.issues.some(i => i.code === "DIMENSIONAL_MISMATCH"));

  // 2. Pure variable product N*m * rad/s = W declared as km
  const wrongUnit = structuredClone(base);
  wrongUnit.model.equations.find(e => e.id === "mechanicalPowerW").unit = "km";
  const r2 = checkSpecDimensions(wrongUnit);
  assert.equal(r2.ok, false);
  assert.ok(r2.issues.some(i => i.code === "UNIT_DECLARATION_MISMATCH"));

  // 3. Transcendental exp(inputTorqueNm)
  const badTrans = structuredClone(base);
  badTrans.model.equations.push({ id: "badExp", label: "Bad", unit: "1", expr: "exp(inputTorqueNm)" });
  const r3 = checkSpecDimensions(badTrans);
  assert.equal(r3.ok, false);
  assert.ok(r3.issues.some(i => i.code === "TRANSCENDENTAL_NON_DIMENSIONLESS"));

  // 4. Division by zero at boundary (min = 0)
  const divZero = structuredClone(base);
  divZero.parameters[0].min = 0;
  const r4 = checkNumericalBoundaries(divZero);
  assert.equal(r4.ok, false);
  assert.ok(r4.issues.some(i => i.code === "NON_FINITE_BOUNDARY" || i.code === "BOUNDARY_EVAL_ERROR"));
});

test("detectExtrapolation flags inputs outside declared parameter ranges", () => {
  const spec = JSON.parse(readFileSync(resolve(root, "examples/specs/gear-pair.spec.json"), "utf8"));
  assert.equal(detectExtrapolation(spec.parameters, { driverTeeth: 16, inputRpm: 600 }).extrapolated, false);
  const ext = detectExtrapolation(spec.parameters, { driverTeeth: 100, inputRpm: 600 });
  assert.equal(ext.extrapolated, true);
  assert.equal(ext.violations[0].id, "driverTeeth");
});

test("M2 regression: numeric literals never bypass declared unit checks, unit scales are verified, and variable exponents warn", () => {
  const mkSpec = (equations, extraParams = [], constants = []) => ({
    parameters: [
      { id: "L", unit: "m", min: 1, max: 10, step: 1, default: 2 },
      { id: "t", unit: "s", min: 1, max: 10, step: 1, default: 2 },
      ...extraParams,
    ],
    model: { constants, equations },
  });

  // 1. Literal bypasses must ALL fail UNIT_DECLARATION_MISMATCH
  for (const expr of ["L / t", "L / t * 1", "L * t * 2", "0.5 * 9.81 * (t ^ 2)"]) {
    const r = checkSpecDimensions(mkSpec([{ id: "bad", unit: "m", expr }]));
    assert.equal(r.ok, false, `expected failure for ${expr}`);
    assert.ok(r.issues.some(i => i.code === "UNIT_DECLARATION_MISMATCH"), `expected UNIT_DECLARATION_MISMATCH for ${expr}, got ${JSON.stringify(r.issues)}`);
  }

  // 2. Typed physical constant makes 0.5 * g * t^2 pass cleanly as meters
  const withConst = checkSpecDimensions(mkSpec(
    [{ id: "dist", unit: "m", expr: "0.5 * g * (t ^ 2)" }],
    [],
    [{ id: "g", value: 9.81, unit: "m/s^2" }],
  ));
  assert.equal(withConst.ok, true, JSON.stringify(withConst.issues));

  // 3. Unit scale mismatches must fail (ms + s, ms declared as s, ms * 1 declared as s)
  const addScale = checkSpecDimensions(mkSpec(
    [{ id: "sumT", unit: "s", expr: "tMs + t" }],
    [{ id: "tMs", unit: "ms", min: 10, max: 1000, step: 10, default: 500 }],
  ));
  assert.equal(addScale.ok, false);
  assert.ok(addScale.issues.some(i => i.code === "UNIT_SCALE_MISMATCH"));

  const declScale = checkSpecDimensions(mkSpec(
    [{ id: "badSec", unit: "s", expr: "tMs" }],
    [{ id: "tMs", unit: "ms", min: 10, max: 1000, step: 10, default: 500 }],
  ));
  assert.equal(declScale.ok, false);
  assert.ok(declScale.issues.some(i => i.code === "UNIT_SCALE_MISMATCH"));

  const litOneScale = checkSpecDimensions(mkSpec(
    [{ id: "badSec1", unit: "s", expr: "tMs * 1" }],
    [{ id: "tMs", unit: "ms", min: 10, max: 1000, step: 10, default: 500 }],
  ));
  assert.equal(litOneScale.ok, false);
  assert.ok(litOneScale.issues.some(i => i.code === "UNIT_SCALE_MISMATCH"));

  // Explicit conversion tMs / 1000 -> s passes cleanly, as does geometric multiplier 2 * L -> m
  const goodConv = checkSpecDimensions(mkSpec(
    [
      { id: "sec", unit: "s", expr: "tMs / 1000" },
      { id: "twice", unit: "m", expr: "2 * L" },
    ],
    [{ id: "tMs", unit: "ms", min: 10, max: 1000, step: 10, default: 500 }],
  ));
  assert.equal(goodConv.ok, true, JSON.stringify(goodConv.issues));

  // 4. Variable exponent pow(L, k) emits explicit UNVERIFIABLE_VARIABLE_EXPONENT warning
  const varExp = checkSpecDimensions(mkSpec(
    [{ id: "p", unit: "m", expr: "pow(L, k)" }],
    [{ id: "k", unit: "1", min: 1, max: 3, step: 1, default: 2 }],
  ));
  assert.ok(varExp.warnings.some(w => w.code === "UNVERIFIABLE_VARIABLE_EXPONENT"), JSON.stringify(varExp));
});
