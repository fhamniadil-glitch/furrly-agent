// Reusable Engine A + Synchronized Step-Response Plot view for closed-loop feedback control.
// Shares the single authoritative RK4 integrator with telemetry, challenge checks, and follow-up Q&A.
import * as THREE from "three";
import { boxPlate, createStudioStage, shaft } from "../../studio/engine-a.ts";
import { enableInspection } from "./pick.mjs";
import { HORIZON_S, simulatePidResponse } from "../integrators.mjs";

const RAIL_LEFT = -3.4;
const RAIL_RIGHT = 3.4;

// Fix the scale for an entire run, including negative and overshooting travel.
function positionScale(samples, target, minimumSpan) {
  const positions = samples.map(p => p.y);
  const low = Math.min(0, ...positions) * 1.12;
  const high = Math.max(minimumSpan, target * 1.25, Math.max(...positions) * 1.12);
  return value => (value - low) / (high - low);
}

function satin(color, metalness = 0.45, roughness = 0.34) {
  const mat = new THREE.MeshStandardMaterial({ color, metalness, roughness });
  mat.userData.lockColor = true;
  return mat;
}

function mountResponsePlot(canvas) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 680 126");
  svg.setAttribute("role", "img");
  svg.setAttribute("data-feedback-plot", "");
  svg.setAttribute("data-plot", "");
  svg.style.cssText = "position:absolute;left:50%;top:58.5%;transform:translateX(-50%);width:min(82%,90vh,700px);pointer-events:none;font:12.5px var(--sans);color:var(--ink);overflow:visible";
  const ns = svg.namespaceURI;
  const mark = (tag, attrs, txt) => {
    const el = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    if (txt != null) el.textContent = txt;
    svg.append(el);
    return el;
  };
  const mono = { "font-size": 11, "font-family": "var(--mono)" };
  mark("text", { x: 2, y: 14, fill: "currentColor", "font-size": 13, "font-weight": 600 }, "Closed-loop step response y(t)");
  const readout = mark("text", { x: 678, y: 14, fill: "currentColor", "text-anchor": "end", ...mono }, "");

  const left = 44, top = 26, width = 444, height = 56, bottom = top + height;
  mark("line", { x1: left, y1: bottom, x2: left + width, y2: bottom, stroke: "currentColor", opacity: 0.28 });
  mark("line", { x1: left, y1: top, x2: left + width, y2: top, stroke: "currentColor", opacity: 0.14 });
  const targetLine = mark("line", { x1: left, x2: left + width, stroke: "#157a59", "stroke-width": 1.4, "stroke-dasharray": "5 4" });
  const targetLbl = mark("text", { x: left - 6, fill: "#157a59", "text-anchor": "end", ...mono }, "SP");
  const lowerLbl = mark("text", { x: left - 6, y: bottom + 4, fill: "currentColor", "text-anchor": "end", ...mono }, "0");
  mark("text", { x: left, y: 98, fill: "currentColor", opacity: 0.7, ...mono }, "0 s");
  mark("text", { x: left + width / 2, y: 98, fill: "currentColor", opacity: 0.7, "text-anchor": "middle", ...mono }, "RK4 simulation (0–6 s · load 0.15·SP)");
  mark("text", { x: left + width, y: 98, fill: "currentColor", opacity: 0.7, "text-anchor": "end", ...mono }, HORIZON_S + " s");

  const path = mark("path", { fill: "none", "stroke-width": 2.4 });
  const dot = mark("circle", { r: 4.5, stroke: "var(--ink)", "stroke-width": 1.2 });

  // Live P, I, D force contribution bars + accumulated integral on the right side of the plot
  const bx = 508, bw = 112;
  mark("line", { x1: 498, y1: 24, x2: 498, y2: 102, stroke: "currentColor", opacity: 0.16 });
  mark("text", { x: bx, y: 28, fill: "currentColor", opacity: 0.72, ...mono }, "LIVE FORCES (P / I / D)");
  const forceRows = [
    { label: "P", y: 42, color: "#b83b28" },
    { label: "I", y: 60, color: "#157a59" },
    { label: "D", y: 78, color: "#3b6ea5" },
  ].map(r => {
    mark("text", { x: bx, y: r.y + 8, fill: "currentColor", "font-weight": 600, ...mono }, r.label);
    mark("rect", { x: bx + 16, y: r.y, width: bw, height: 10, rx: 3, fill: "currentColor", opacity: 0.08 });
    mark("line", { x1: bx + 16 + bw / 2, y1: r.y - 1, x2: bx + 16 + bw / 2, y2: r.y + 11, stroke: "currentColor", opacity: 0.25 });
    const bar = mark("rect", { x: bx + 16 + bw / 2, y: r.y, width: 2, height: 10, rx: 2, fill: r.color });
    const val = mark("text", { x: 678, y: r.y + 8, fill: "currentColor", "text-anchor": "end", ...mono }, "0.0");
    return { bar, val, y: r.y };
  });
  const intText = mark("text", { x: bx, y: 102, fill: "currentColor", opacity: 0.75, ...mono }, "∫e dt = 0.00");
  canvas.parentElement.append(svg);

  let lastResponse, lastDark, yMap;
  return (simRes, target, sample, dark) => {
    if (lastResponse !== simRes || lastDark !== dark) {
      lastResponse = simRes;
      lastDark = dark;
      const scale = positionScale(simRes.samples, target, 1.2);
      yMap = v => bottom - scale(v) * height;
      lowerLbl.textContent = scale(0) > 0 ? "" : "0";
      const xMap = t => left + (t / HORIZON_S) * width;
      const spY = yMap(target);
      targetLine.setAttribute("y1", String(spY));
      targetLine.setAttribute("y2", String(spY));
      targetLbl.setAttribute("y", String(spY + 4));
      const stroke = simRes.divergent ? (dark ? "#ff6b57" : "#c62828") : (dark ? "#e56b50" : "#b83b28");
      path.setAttribute("stroke", stroke);
      path.setAttribute("d", simRes.samples.map((p, i) => `${i ? "L" : "M"}${xMap(p.t).toFixed(1)},${yMap(p.y).toFixed(1)}`).join(""));
      dot.setAttribute("fill", stroke);
      const statusTxt = simRes.status === "marginal" ? "MARGINAL (Routh = 0)" : simRes.divergent
        ? "UNSTABLE (Routh < 0)"
        : simRes.settlingS == null
          ? "Unsettled within 6 s"
          : `Settles ${simRes.settlingS.toFixed(2)} s`;
      readout.textContent = `Overshoot ${simRes.overshootPct.toFixed(1)}% · Err ${simRes.steadyError.toFixed(3)} · ${statusTxt}`;
      readout.setAttribute("fill", simRes.divergent ? (dark ? "#ff8a75" : "#b83b28") : "currentColor");
      svg.setAttribute("aria-label", `Closed-loop step response toward setpoint ${target}. ${readout.textContent}.`);
    }
    const cx = left + (Math.min(HORIZON_S, Math.max(0, sample.t)) / HORIZON_S) * width;
    const cy = yMap(sample.y);
    dot.setAttribute("cx", cx.toFixed(1));
    dot.setAttribute("cy", cy.toFixed(1));

    const forces = [sample.pForce, sample.iForce, sample.dForce];
    const scale = Math.max(4, ...forces.map(Math.abs));
    const mid = bx + 16 + bw / 2;
    forces.forEach((f, idx) => {
      const w = Math.min(bw / 2, (Math.abs(f) / scale) * (bw / 2));
      forceRows[idx].bar.setAttribute("x", String(f >= 0 ? mid : mid - w));
      forceRows[idx].bar.setAttribute("width", String(Math.max(1.5, w)));
      forceRows[idx].val.textContent = (f >= 0 ? "+" : "") + f.toFixed(1);
    });
    intText.textContent = `∫e dt = ${sample.integral.toFixed(2)} · e = ${sample.err.toFixed(2)}`;
  };
}

export function mount(canvas, opts, spec) {
  const b = spec.visual.bindings;
  const stage = createStudioStage(canvas, {
    theme: opts.theme,
    frustumSize: 7.4,
    pixelRatioCap: 2,
    initialCamera: "hero",
    cameraPresets: { hero: { position: [-2.4, 5.8, 12.6], target: [0, -0.75, 0], zoom: 1 } },
  });

  let railScale;
  const setpointGroup = new THREE.Group();
  const controllerGroup = new THREE.Group();
  const actuatorGroup = new THREE.Group();
  const sensorGroup = new THREE.Group();

  const basePlate = boxPlate({ w: 7.6, h: 0.22, d: 1.35, bevel: 0.05, tintHex: 0xd8d5cb, metalness: 0.25, roughness: 0.5, lockColor: true });
  basePlate.position.set(0, -0.58, 0);
  controllerGroup.add(basePlate);
  for (const z of [-0.36, 0.36]) {
    const rail = shaft({ length: 7.2, r: 0.06, collars: 0, tone: "titanium", metalness: 0.78 });
    rail.position.set(0, -0.22, z);
    controllerGroup.add(rail);
  }
  for (const x of [RAIL_LEFT - 0.3, RAIL_RIGHT + 0.3]) {
    const cap = boxPlate({ w: 0.26, h: 0.72, d: 1.15, bevel: 0.04, tintHex: 0x262930, metalness: 0.5, roughness: 0.35, lockColor: true });
    cap.position.set(x, -0.22, 0);
    controllerGroup.add(cap);
  }

  // Setpoint target ring
  const ringMat = satin(0x157a59, 0.25, 0.32);
  const targetRing = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.055, 16, 64), ringMat);
  targetRing.rotation.y = Math.PI / 2;
  setpointGroup.add(targetRing);

  // Moving actuator carriage + effort collar
  const carriage = boxPlate({ w: 0.86, h: 0.62, d: 0.96, bevel: 0.07, tintHex: 0x353b47, metalness: 0.55, roughness: 0.32, lockColor: true });
  actuatorGroup.add(carriage);
  const effortCollar = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.045, 14, 48), satin(0xb83b28, 0.25, 0.3));
  effortCollar.rotation.y = Math.PI / 2;
  actuatorGroup.add(effortCollar);

  // Visible 3D error vector bar between carriage position and setpoint target
  const errorBar = new THREE.Mesh(new THREE.BoxGeometry(1, 0.07, 0.07), satin(0xb83b28, 0.2, 0.3));
  errorBar.position.set(0, 0.48, 0);
  sensorGroup.add(errorBar);

  // Optical feedback sensor arm behind rail
  const sensorBar = boxPlate({ w: 7.0, h: 0.08, d: 0.14, bevel: 0.02, tintHex: 0x5c6675, metalness: 0.5, roughness: 0.38, lockColor: true });
  sensorBar.position.set(0, -0.1, -0.68);
  const sensorHead = new THREE.Mesh(new THREE.SphereGeometry(0.11, 20, 14), satin(0x157a59, 0.2, 0.3));
  sensorHead.position.set(0, -0.1, -0.58);
  sensorGroup.add(sensorBar, sensorHead);

  for (const [id, obj, anchor, accent] of [
    [b.setpoint, setpointGroup, [0, 0.72, 0], "teal"],
    [b.controller, controllerGroup, [RAIL_LEFT, -0.1, 0.5], "cobalt"],
    [b.actuator, actuatorGroup, [0, 0.52, 0], "orange"],
    [b.sensor, sensorGroup, [0, -0.1, -0.68], "teal"],
  ]) {
    obj.userData.entity = id;
    stage.registerPart(id, obj, { anchor, accent, inferred: Boolean(spec.entities.find(e => e.id === id)?.inferred) });
  }

  enableInspection(canvas, stage);
  canvas.dataset.visual = "feedback";
  const plot = mountResponsePlot(canvas);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");

  let lastParamKey = "";
  let simRes = null;
  let elapsed = 0;
  let dark = opts.theme === "dark";
  let snapshot = null;
  let lastSample = null;

  return {
    engineKind: "A",
    getRegisteredIds: stage.getRegisteredIds,
    getInferredIds: stage.getInferredIds,
    getCameraPresets: stage.getCameraPresets,
    getCalloutPos: stage.projectAnchor,
    setFocus: stage.setFocus,
    setReveal: ids => stage.setReveal(ids ?? null),
    setCamera: stage.goToCamera,
    resetCamera: stage.resetCamera,
    resize: stage.resize,
    setTheme(t) {
      dark = t === "dark";
      stage.setTheme(t);
      if (snapshot && simRes && lastSample) plot(simRes, snapshot.target, lastSample, dark);
    },
    inspectVisual: () => (snapshot ? { ...snapshot } : null),
    update(dt, sim, params) {
      const kp = params[b.kp], ki = params[b.ki], kd = params[b.kd], target = params[b.target];
      const key = `${kp}|${ki}|${kd}|${target}`;
      if (key !== lastParamKey) {
        lastParamKey = key;
        simRes = simulatePidResponse(kp, ki, kd, target);
        railScale = positionScale(simRes.samples, target, 2);
        elapsed = reduced.matches ? HORIZON_S * 0.5 : 0;
      }
      const safeDt = Number.isFinite(dt) ? Math.max(0, Math.min(dt, 0.1)) : 0;
      if (!reduced.matches) elapsed = (elapsed + safeDt) % (HORIZON_S + 0.8);
      const tNow = Math.min(HORIZON_S, elapsed);
      const idx = Math.min(simRes.samples.length - 1, Math.round((tNow / HORIZON_S) * (simRes.samples.length - 1)));
      const sample = simRes.samples[idx];
      lastSample = sample;

      const posToX = val => RAIL_LEFT + railScale(val) * (RAIL_RIGHT - RAIL_LEFT);
      const spX = posToX(target);
      const yX = posToX(sample.y);
      setpointGroup.position.set(spX, 0, 0);
      actuatorGroup.position.set(yX, 0, 0);
      sensorHead.position.x = yX;

      const span = Math.abs(spX - yX);
      errorBar.visible = span > 0.04;
      if (errorBar.visible) {
        errorBar.scale.x = span;
        errorBar.position.x = (spX + yX) / 2;
        errorBar.material.color.setHex(simRes.divergent ? 0xc62828 : 0xb83b28);
      }

      const effortScale = Math.min(1.35, 0.75 + Math.abs(sample.u) * 0.05);
      effortCollar.scale.set(1, effortScale, effortScale);

      plot(simRes, target, sample, dark);

      snapshot = {
        kind: "feedback",
        kp, ki, kd, target,
        t: tNow,
        position: sample.y,
        carriageX: actuatorGroup.position.x,
        setpointX: setpointGroup.position.x,
        damping: sim[b.damping],
        overshootPct: sim[b.overshootPct],
        steadyError: sim[b.steadyError],
        settlingS: sim[b.settlingS],
        stable: simRes.stable,
        routhMargin: simRes.routhMargin,
      };
      stage.render(safeDt);
    },
  };
}
