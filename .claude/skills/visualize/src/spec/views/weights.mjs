// Reusable Engine A + Synchronized Quantitative Matrix view for selection-weighting mechanisms
// (e.g. Transformer attention, MoE routing, Bayesian weighting). Zero 60fps geometry thrash.
import * as THREE from "three";
import { boxPlate, createStudioStage } from "../../studio/engine-a.ts";
import { enableInspection } from "./pick.mjs";
import { DEFAULT_TOKENS } from "./weights-model.mjs";

const KEY_X = [-2.55, -0.85, 0.85, 2.55];
const KEY_Z = -1.85;
const QUERY_Z = 1.15;
const OUT_X = 3.65;
const OUT_Z = -0.35;

function satin(color, metalness = 0.35, roughness = 0.36) {
  const mat = new THREE.MeshStandardMaterial({ color, metalness, roughness });
  mat.userData.lockColor = true;
  return mat;
}

function labelPlate(parent, x, y, z, width, depth, text, bg, fg) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(width * 200);
  canvas.height = Math.ceil(depth * 200);
  const ctx = canvas.getContext("2d");
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(width, depth),
    new THREE.MeshBasicMaterial({ map, toneMapped: false, transparent: true }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(x, y, z);
  parent.add(mesh);
  const draw = (txt, sub = "") => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (bg) {
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.roundRect(0, 0, canvas.width, canvas.height, 18);
      ctx.fill();
    }
    ctx.fillStyle = fg;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "600 " + Math.round(canvas.height * (sub ? 0.34 : 0.44)) + "px sans-serif";
    ctx.fillText(txt, canvas.width / 2, canvas.height * (sub ? 0.36 : 0.52), canvas.width * 0.9);
    if (sub) {
      ctx.font = "500 " + Math.round(canvas.height * 0.24) + "px monospace";
      ctx.fillText(sub, canvas.width / 2, canvas.height * 0.72, canvas.width * 0.9);
    }
    map.needsUpdate = true;
  };
  draw(text);
  return { draw, mesh };
}

function mountMatrix(canvas, labels) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 680 112");
  svg.setAttribute("role", "img");
  svg.setAttribute("data-weights-plot", "");
  svg.setAttribute("data-plot", "");
  svg.style.cssText = "position:absolute;left:50%;top:64%;transform:translateX(-50%);width:min(82%,90vh,700px);pointer-events:none;font:12.5px var(--sans);color:var(--ink);overflow:visible";
  const ns = svg.namespaceURI;
  const mark = (tag, attrs, txt) => {
    const el = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    if (txt != null) el.textContent = txt;
    svg.append(el);
    return el;
  };
  const mono = { "font-size": 11.5, "font-family": "var(--mono)" };
  mark("text", { x: 2, y: 15, fill: "currentColor", "font-size": 13.5, "font-weight": 600 }, "Normalized attention weights (softmax)");
  const summary = mark("text", { x: 678, y: 15, fill: "currentColor", "text-anchor": "end", ...mono }, "");
  const bars = labels.map((tok, i) => {
    const bx = 2 + i * 168;
    mark("rect", { x: bx, y: 28, width: 154, height: 34, rx: 6, fill: "currentColor", opacity: 0.06 });
    const fill = mark("rect", { x: bx, y: 28, width: 10, height: 34, rx: 6, fill: "#b83b28", opacity: 0.82 });
    mark("text", { x: bx + 10, y: 49, fill: "currentColor", "font-weight": 600, "font-size": 12.5 }, tok);
    const pct = mark("text", { x: bx + 144, y: 49, fill: "currentColor", "text-anchor": "end", ...mono }, "0%");
    return { fill, pct, bx };
  });
  mark("text", { x: 2, y: 84, fill: "currentColor", opacity: 0.68, ...mono }, "Synthetic token vectors · illustrative weights (not causal attribution)");
  const outLabel = mark("text", { x: 678, y: 84, fill: "currentColor", "text-anchor": "end", "font-weight": 600, ...mono }, "");
  canvas.parentElement.append(svg);

  let lastKey = "";
  return (weights, peakWeight, entropy, outputVal, dark) => {
    const key = [...weights.map(w => w.toFixed(3)), peakWeight.toFixed(3), entropy.toFixed(2), outputVal.toFixed(3), dark].join("|");
    if (key === lastKey) return;
    lastKey = key;
    const peakIdx = weights.indexOf(Math.max(...weights));
    const accent = dark ? "#e56b50" : "#b83b28";
    const calm = dark ? "#8c9bb0" : "#4a5568";
    weights.forEach((w, i) => {
      const b = bars[i];
      b.fill.setAttribute("width", String(Math.max(4, Math.round(154 * w))));
      b.fill.setAttribute("fill", i === peakIdx ? accent : calm);
      b.fill.setAttribute("opacity", i === peakIdx ? "0.34" : "0.14");
      b.pct.textContent = (w * 100).toFixed(1) + "%";
    });
    summary.textContent = `Peak ${(peakWeight * 100).toFixed(1)}% · Entropy ${entropy.toFixed(2)} bits`;
    outLabel.textContent = `Weighted output ${outputVal.toFixed(3)}`;
    svg.setAttribute("aria-label", `Softmax attention weights: ${labels.map((l, i) => `${l} ${(weights[i] * 100).toFixed(1)}%`).join(", ")}. Entropy ${entropy.toFixed(2)} bits.`);
  };
}

export function mount(canvas, opts, spec) {
  const b = spec.visual.bindings;
  const labels = spec.visual.tokenLabels?.length === 4 ? spec.visual.tokenLabels : DEFAULT_TOKENS;
  const stage = createStudioStage(canvas, {
    theme: opts.theme,
    frustumSize: 7.9,
    pixelRatioCap: 2,
    initialCamera: "hero",
    cameraPresets: { hero: { position: [0.8, 7.8, 11.6], target: [0.45, -1.15, 0], zoom: 1 } },
  });

  const queryGroup = new THREE.Group();
  const keysGroup = new THREE.Group();
  const softmaxGroup = new THREE.Group();
  const outputGroup = new THREE.Group();

  // Architectural deck beneath key bank
  const deck = boxPlate({ w: 7.2, h: 0.22, d: 1.8, bevel: 0.06, tintHex: 0xd8d5cb, metalness: 0.2, roughness: 0.52, lockColor: true });
  deck.position.set(0, -0.15, KEY_Z);
  keysGroup.add(deck);

  // Four sculptural key/value pillars
  const pillars = KEY_X.map((x, i) => {
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.5, 1.0, 40), satin(0x98a4b3, 0.35, 0.35));
    col.position.set(x, 0.5, KEY_Z);
    col.castShadow = col.receiveShadow = true;
    keysGroup.add(col);
    const cap = labelPlate(keysGroup, x, 1.04, KEY_Z, 0.98, 0.62, labels[i], "#181816", "#fbfaf6");
    return { col, cap: cap.draw, capMesh: cap.mesh, x };
  });

  // Query emitter block in front
  const qDeck = boxPlate({ w: 1.9, h: 0.32, d: 1.1, bevel: 0.07, tintHex: 0x262930, metalness: 0.45, roughness: 0.35, lockColor: true });
  qDeck.position.set(0, 0.08, QUERY_Z);
  queryGroup.add(qDeck);
  const qLabel = labelPlate(queryGroup, 0, 0.27, QUERY_Z, 1.65, 0.82, "Query", "#181816", "#fbfaf6");

  // Output aggregated vector tower on the right
  const outBase = boxPlate({ w: 1.35, h: 0.24, d: 1.35, bevel: 0.06, tintHex: 0x262930, metalness: 0.45, roughness: 0.35, lockColor: true });
  outBase.position.set(OUT_X, -0.12, OUT_Z);
  outputGroup.add(outBase);
  const outTower = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.44, 1.0, 40), satin(0xb83b28, 0.25, 0.32));
  outTower.position.set(OUT_X, 0.5, OUT_Z);
  outTower.castShadow = outTower.receiveShadow = true;
  outputGroup.add(outTower);
  const outCap = labelPlate(outputGroup, OUT_X, 1.12, OUT_Z, 1.1, 0.56, "Output", "#181816", "#fbfaf6");

  // Curved Bezier weighted arcs from Query -> Keys -> Output + animated pulses
  const arcs = KEY_X.map((x, i) => {
    const qCurve = new THREE.CubicBezierCurve3(
      new THREE.Vector3(0, 0.26, QUERY_Z - 0.35),
      new THREE.Vector3(x * 0.35, 1.15, 0.5),
      new THREE.Vector3(x * 0.9, 1.25, -0.65),
      new THREE.Vector3(x, 0.65, KEY_Z + 0.45),
    );
    const vCurve = new THREE.CubicBezierCurve3(
      new THREE.Vector3(x, 0.35, KEY_Z - 0.45),
      new THREE.Vector3((x + OUT_X) * 0.5, 0.45 + i * 0.06, KEY_Z - 1.25),
      new THREE.Vector3(OUT_X - 0.2, 0.45, KEY_Z - 0.6),
      new THREE.Vector3(OUT_X, 0.38, OUT_Z - 0.42),
    );
    const qMat = satin(0x4a5568, 0.2, 0.4);
    const vMat = satin(0x157a59, 0.2, 0.4);
    const qTube = new THREE.Mesh(new THREE.TubeGeometry(qCurve, 28, 0.03, 8, false), qMat);
    const vTube = new THREE.Mesh(new THREE.TubeGeometry(vCurve, 28, 0.024, 8, false), vMat);
    const pulse = new THREE.Mesh(
      new THREE.SphereGeometry(0.08, 18, 12),
      new THREE.MeshBasicMaterial({ color: 0xe56b50, toneMapped: false }),
    );
    softmaxGroup.add(qTube, vTube, pulse);
    return { qCurve, vCurve, qTube, vTube, qMat, vMat, pulse, lastW: -1 };
  });

  for (const [id, obj, anchor, accent] of [
    [b.query, queryGroup, [0, 0.45, QUERY_Z], "orange"],
    [b.keys, keysGroup, [-2.55, 0.55, KEY_Z - 0.45], "cobalt"],
    [b.softmax, softmaxGroup, [0, 1.15, -0.2], "teal"],
    [b.output, outputGroup, [OUT_X, 1.3, OUT_Z], "orange"],
  ]) {
    obj.userData.entity = id;
    stage.registerPart(id, obj, { anchor, accent, inferred: Boolean(spec.entities.find(e => e.id === id)?.inferred) });
  }

  enableInspection(canvas, stage);
  canvas.dataset.visual = "weights";
  const plot = mountMatrix(canvas, labels);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let phase = 0.25;
  let dark = opts.theme === "dark";
  let snapshot = null;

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
      if (snapshot) plot(snapshot.weights, snapshot.peakWeight, snapshot.entropy, snapshot.outputVal, dark);
    },
    inspectVisual: () => (snapshot ? { ...snapshot } : null),
    update(dt, sim, params) {
      const weights = [sim[b.w0], sim[b.w1], sim[b.w2], sim[b.w3]];
      const peakWeight = sim[b.peakWeight];
      const entropy = sim[b.entropy];
      const outputVal = sim[b.outputVal];
      const focus = params[b.focus];
      const safeDt = Number.isFinite(dt) ? Math.max(0, Math.min(dt, 0.1)) : 0;
      if (!reduced.matches) phase = (phase + safeDt * 0.55) % 1;

      const peakIdx = weights.indexOf(Math.max(...weights));
      const qX = THREE.MathUtils.lerp(KEY_X[0], KEY_X[3], Math.max(0, Math.min(1, focus / 3)));
      qDeck.position.x = qX;
      qLabel.mesh.position.x = qX;
      qLabel.draw("Query", `focus ${focus.toFixed(1)}`);

      pillars.forEach((p, i) => {
        const w = weights[i];
        const h = 0.35 + w * 1.45;
        p.col.scale.y = h;
        p.col.position.y = h * 0.5;
        p.capMesh.position.y = h + 0.04;
        p.col.material.color.setHex(i === peakIdx ? 0xb83b28 : 0x8a95a5);
        p.cap(labels[i], (w * 100).toFixed(0) + "%");
      });

      const outH = 0.4 + Math.max(0, Math.min(1.25, outputVal * 1.25));
      outTower.scale.y = outH;
      outTower.position.y = outH * 0.5;
      outCap.mesh.position.y = outH + 0.04;
      outCap.draw("Output", outputVal.toFixed(2));

      arcs.forEach((arc, i) => {
        const w = weights[i];
        // Rebuild geometry ONLY when weight or query x actually changed (zero 60fps thrash!)
        const quantized = Math.round(w * 200) + Math.round(qX * 50) * 1000;
        if (quantized !== arc.lastW) {
          arc.lastW = quantized;
          arc.qCurve.v0.x = qX;
          const qRad = 0.015 + w * 0.068;
          const vRad = 0.012 + w * 0.055;
          arc.qTube.geometry.dispose();
          arc.qTube.geometry = new THREE.TubeGeometry(arc.qCurve, 28, qRad, 8, false);
          arc.vTube.geometry.dispose();
          arc.vTube.geometry = new THREE.TubeGeometry(arc.vCurve, 28, vRad, 8, false);
          arc.qMat.color.setHex(i === peakIdx ? 0xb83b28 : 0x6f7785);
          arc.vMat.color.setHex(i === peakIdx ? 0x157a59 : 0x6f7785);
        }
        arc.pulse.visible = w > 0.05;
        if (arc.pulse.visible) {
          const t = (phase + i * 0.17) % 1;
          arc.vCurve.getPoint(t, arc.pulse.position);
          arc.pulse.scale.setScalar(0.55 + w * 1.1);
        }
      });

      plot(weights, peakWeight, entropy, outputVal, dark);
      snapshot = {
        kind: "weights",
        focus,
        temperature: params[b.temperature],
        weights,
        peakWeight,
        entropy,
        outputVal,
      };
      stage.render(safeDt);
    },
  };
}
