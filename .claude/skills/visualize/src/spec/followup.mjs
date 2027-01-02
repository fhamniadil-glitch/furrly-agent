// Deterministic, offline Follow-Up Reasoning engine over visualize.spec/1 + visualize.session/1.
// Grounded strictly in declared entities, relationships, equations, assumptions, claims, and live deltas.
import { evaluateExpr, ExprError, collectExprIdentifiers, parseExpr } from "./expr.mjs";
import { evaluateSpecModel, pidStability } from "./integrators.mjs";

function suffix(unit) {
  return unit && unit !== "%" && unit !== "°" ? " " + unit.trim() : unit || "";
}

function norm(s) {
  return String(s ?? "").toLowerCase().replace(/[^a-z0-9_-]+/g, " ").trim();
}

function findEntity(spec, qNorm) {
  const words = new Set(qNorm.split(/\s+/));
  return (spec.entities ?? []).find(e =>
    words.has(e.id.toLowerCase()) ||
    qNorm.includes(e.label.toLowerCase()) ||
    e.id.toLowerCase().split(/[-_]/).every(p => p.length >= 3 && words.has(p)),
  ) ?? null;
}

function findEquation(spec, qNorm) {
  const words = new Set(qNorm.split(/\s+/));
  return (spec.model?.equations ?? []).find(eq =>
    words.has(eq.id.toLowerCase()) || (eq.label && norm(eq.label) && (" " + qNorm + " ").includes(" " + norm(eq.label) + " ")),
  ) ?? null;
}

const QUESTION_WORDS = new Set(["what", "why", "how", "when", "where", "which", "who", "does", "do", "is", "are", "can", "will", "the"]);

function findClaim(spec, qNorm) {
  const words = new Set(qNorm.split(/\s+/));
  // A claim may be called "what" or "how". Those words open most questions, so they never name a claim.
  const exact = (spec.claims ?? []).find(c => words.has(c.id.toLowerCase()) && !QUESTION_WORDS.has(c.id.toLowerCase()));
  if (exact) return exact;
  // Keyword overlap match for conceptual "why/how" questions
  const queryTerms = [...words].filter(w => w.length >= 4 && !["does", "what", "when", "where", "which", "with", "from", "that", "this", "into", "about", "current", "value", "compared", "baseline"].includes(w));
  if (!queryTerms.length) return null;
  let best = null, bestScore = 0;
  for (const c of spec.claims ?? []) {
    const hay = norm(`${c.id} ${c.text} ${c.basis}`);
    const score = queryTerms.filter(w => hay.includes(w)).length;
    if (score >= 2 && score > bestScore) { best = c; bestScore = score; }
  }
  return best;
}

function findParameter(spec, qNorm) {
  const words = new Set(qNorm.split(/\s+/));
  return (spec.parameters ?? []).find(p =>
    words.has(p.id.toLowerCase()) ||
    (p.label && qNorm.includes(norm(p.label))) ||
    p.id.toLowerCase().split(/[-_]/).every(part => part.length >= 3 && words.has(part)),
  ) ?? null;
}

export function answerFollowUp(spec, question, { session = null, sim = null, baselineSim = null } = {}) {
  const q = String(question ?? "").trim();
  const qNorm = norm(q);
  const equations = Array.isArray(spec.model?.equations) ? spec.model.equations : [];
  const hasEquations = equations.length > 0;
  const readoutsUnavailable = spec.model?.readoutsAvailable === false || (!hasEquations && sim == null);
  const defaults = Object.fromEntries((spec.parameters ?? []).map(p => [p.id, p.default]));
  const currentParams = { ...defaults, ...session?.view?.params };
  const baselineParams = session?.baseline ? { ...defaults, ...session.baseline.params } : null;
  const reading = (s, eq) => s[eq.id] == null
    ? eq.unavailable || "unavailable"
    : String(s[eq.id]) + suffix(eq.unit);
  const liveSim = sim ?? (hasEquations ? evaluateSpecModel(spec, currentParams) : { ...currentParams });
  const baseSim = baselineSim ?? (session?.baseline && hasEquations
    ? evaluateSpecModel(spec, baselineParams)
    : (session?.baseline ? { ...session.baseline.params } : null));

  const source = spec.model?.provenance;
  if (source?.kind === "synthetic" && (/\b(?:synthetic|provenance)\b/.test(qNorm) ||
      /\b(?:real|measured|trained|generated|production|actual)\b/.test(qNorm) &&
      /\b(?:data|weights?|inputs?|logits?|model|tokens?|examples?)\b/.test(qNorm))) {
    return {kind:"assumptions",answer:[source.disclosure,source.limitation].filter(Boolean).join(" "),
      citations:[{type:"assumption",text:source.disclosure}],highlightEntities:[]};
  }
  if (/\b(?:(?:did|do|have|can) (?:i|we) (?:pass|passed|succeed|succeeded|solve|solved)|(?:pass|passed|solve|solved|complete|completed|meet) (?:the |this )?challenge|challenge (?:status|progress|result|solved|complete|passed)|is (?:the |this )?challenge (?:solved|complete|passed))\b/.test(qNorm)) {
    const goals = (spec.steps ?? []).filter(s => s.tryOut?.expr);
    if (goals.length && !readoutsUnavailable) {
      const answers = goals.map(({tryOut}) => {
        let passed = false;
        try { passed = Boolean(evaluateExpr(tryOut.expr,liveSim)); }
        catch (err) {
          if (!(err instanceof ExprError && /outside its domain/i.test(err.message))) throw err;
        }
        return (passed ? "Passed" : "Not yet") + " at the current settings. " + tryOut.prompt;
      });
      return {kind:"challenge",answer:answers.join(" "),citations:goals.map(({tryOut}) =>
        ({type:"challenge",text:tryOut.prompt})),highlightEntities:[]};
    }
  }

  // 1. Assumptions & model limits
  if (/\b(?:assumptions?|limits?|limitations?|caveats?|valid|approx)\b/.test(qNorm)) {
    const assumptions = spec.model?.assumptions ?? [];
    const limits = spec.model?.limits ?? [];
    return {
      kind: "assumptions",
      answer: `Model "${spec.model?.id ?? spec.id}" assumes: ${assumptions.join("; ")}. Limits: ${limits.join("; ")}.`,
      citations: [
        ...assumptions.map(text => ({ type: "assumption", text })),
        ...limits.map(text => ({ type: "limit", text })),
      ],
      highlightEntities: [],
    };
  }

  // 1b. Learning loop guidance (predict / discover / transfer / experiment)
  if (spec.learningLoop && /\b(?:predict|prediction|transfer|apply|new situation|experiment|discover|learning)\b/.test(qNorm)) {
    const loop = spec.learningLoop;
    const requested = /\b(?:transfer|apply|new situation)\b/.test(qNorm) && loop.transfer
      ? [["Transfer", loop.transfer]]
      : /\b(?:predict|prediction)\b/.test(qNorm) && loop.predict
        ? [["Predict", loop.predict], ...(loop.manipulate ? [["Manipulate", loop.manipulate]] : [])]
        : Object.entries(loop).filter(([, v]) => typeof v === "string").map(([k, v]) => [k[0].toUpperCase() + k.slice(1), v]);
    return {
      kind: "learning-loop",
      answer: requested.map(([k, v]) => `${k}: ${v}`).join(" "),
      citations: requested.map(([stage, text]) => ({ type: "learning-loop", stage: stage.toLowerCase(), text })),
      highlightEntities: [],
    };
  }

  // 2. Baseline comparison / "why did X change?"
  const eq = findEquation(spec, qNorm);
  const asksAboutDelta = /\b(?:change|changed|delta|baseline|compare|compared|diff|differ|difference|higher|lower|spike|drop|rose|fell|increas\w*|decreas\w*)\b/.test(qNorm)
    || /\bwhy\s+did\b/.test(qNorm)
    || (Boolean(eq) && /\bwhy\b/.test(qNorm));
  const pid = spec.model?.integrator === "pid-second-order-v1";
  const b = spec.visual?.bindings;
  function stability(params) {
    const { status, margin } = pidStability(params[b.kp], params[b.ki], params[b.kd]);
    return `${status} (Routh margin ${Number(margin.toPrecision(8))})`;
  }
  function cite(field) {
    if (field.output) return {
      type: "integrator", id: field.id, integrator: spec.model.integrator, output: field.output,
      dependsOn: (field.output === "damping" ? ["kp", "kd"] : ["kp", "ki", "kd", "target"]).map(k => b[k]),
    };
    const dependsOn = [...new Set([
      ...collectExprIdentifiers(parseExpr(field.expr)),
      ...(field.definedWhen ? collectExprIdentifiers(parseExpr(field.definedWhen)) : []),
    ])];
    return { type: "equation", id: field.id, expr: field.expr, dependsOn };
  }
  const stabilitySource = () => ({ type: "integrator", integrator: spec.model.integrator,
    output: "routhMargin", dependsOn: [b.kp, b.ki, b.kd] });
  if (asksAboutDelta && (eq || session?.baseline || /\b(?:baseline|compare|compared|delta|changed?)\b/.test(qNorm))) {
    const targetEq = eq ?? (pid ? equations.find(e => e.output === "overshootPct") : equations.find(e => e.id === b?.outputVal) ?? equations[0]);
    const lines = [];
    if (pid) lines.push(baselineParams
      ? `Baseline loop ${stability(baselineParams)} → current loop ${stability(currentParams)}.`
      : `The loop is ${stability(currentParams)}.`);
    if (targetEq) {
      if (!eq && targetEq.id === b?.outputVal) lines.push("Weighted output is currently " + reading(liveSim, targetEq) + ".");
      else lines.push(spec.model?.integrator
        ? `${targetEq.label || targetEq.id} via ${spec.model.integrator} (currently ${reading(liveSim, targetEq)}).`
        : `${targetEq.label || targetEq.id} = ${targetEq.expr} (currently ${reading(liveSim, targetEq)}).`);
    }
    if (session?.baseline) {
      const changedInputs = (spec.parameters ?? [])
        .filter(p => baselineParams[p.id] !== currentParams[p.id])
        .map(p => `${p.label}: ${baselineParams[p.id]}${suffix(p.unit)} → ${currentParams[p.id]}${suffix(p.unit)}`);
      if (targetEq && baseSim) {
        lines.push(`Compared to baseline "${session.baseline.label}": ${reading(baseSim, targetEq)} → ${reading(liveSim, targetEq)}.`);
      } else if (!hasEquations && sim && baselineSim && Array.isArray(spec.model?.telemetryLabels)) {
        const readoutDeltas = spec.model.telemetryLabels
          .filter(t => Object.hasOwn(sim, t.id) && Object.hasOwn(baselineSim, t.id))
          .map(t => `${t.label}: ${baselineSim[t.id]} → ${sim[t.id]}`);
        if (readoutDeltas.length) lines.push(`Observed readouts vs baseline "${session.baseline.label}": ${readoutDeltas.join(", ")}.`);
      }
      lines.push(changedInputs.length
        ? `Changed inputs vs baseline "${session.baseline.label}": ${changedInputs.join(", ")}.`
        : `No input parameters differ from the pinned baseline "${session.baseline.label}".`);
      if (readoutsUnavailable) {
        lines.push("Computed model readouts are unavailable without executing the lesson.");
      }
    } else {
      if (readoutsUnavailable) lines.push("Computed model readouts are unavailable without executing the lesson.");
      lines.push("No baseline is pinned yet. Pin a baseline in Compare to inspect scenario deltas.");
    }
    return {
      kind: "delta",
      answer: lines.join(" "),
      citations: [
        ...(pid ? [stabilitySource()] : []),
        ...(targetEq ? [cite(targetEq)] : []),
      ],
      highlightEntities: (spec.entities ?? []).filter(e => e.props?.metric === targetEq?.id).map(e => e.id),
    };
  }

  if (!/\b(?:claims?|evidence|sources?|proof|verified)\b/.test(qNorm)) {
    if (pid && /\b(?:stable|unstable|stability|marginal|routh margin)\b/.test(qNorm)) {
      return {
        kind: "readout",
        answer: `The loop is ${stability(currentParams)}. Stability requires (0.4 + Kd) × Kp > Ki.`,
        citations: [stabilitySource()], highlightEntities: [b.controller],
      };
    }
    if (eq && !readoutsUnavailable && !/\b(?:affect|impact|depend|drive|influence)\w*\b/.test(qNorm)) {
      return {
        kind: "readout",
        answer: `${eq.label || eq.id} is currently ${reading(liveSim, eq)}.`,
        citations: [cite(eq)],
        highlightEntities: (spec.entities ?? []).filter(e => e.props?.metric === eq.id).map(e => e.id),
      };
    }
  }

  // 2b. Parameter / control state query ("What is the current capacity?")
  const param = findParameter(spec, qNorm);
  // A switch on the page may share its name with the switch in the picture. "What does it do?" asks about the part.
  const asksThePart = param && /\bwhat\s+does\b/.test(qNorm) && (spec.entities ?? []).some(e => e.label?.toLowerCase() === param.label.toLowerCase());
  if (param && !asksThePart && (/\b(?:current|value|setting|set|now|what\s+is|range|min|max)\b/.test(qNorm) || !/\b(?:claims?|evidence|sources?|proof|verified)\b/.test(qNorm))) {
    const curVal = currentParams[param.id] ?? param.default;
    const unit = suffix(param.unit);
    const named = value => param.states?.[Math.round((value - param.min) / param.step)] ?? `${value}${unit}`;
    const parts = [`${param.label} (${param.id}) is currently ${named(curVal)}`];
    if (param.states) parts[0] += ` (${param.states.join(" or ")}).`;
    else if (Number.isFinite(param.min) && Number.isFinite(param.max)) {
      parts[0] += ` (range ${param.min}..${param.max}${unit}).`;
    } else {
      parts[0] += ".";
    }
    if (session?.baseline && Object.hasOwn(session.baseline.params ?? {}, param.id)) {
      const baseVal = session.baseline.params[param.id];
      parts.push(baseVal === curVal
        ? `Matches baseline "${session.baseline.label}" (${named(baseVal)}).`
        : `Compared to baseline "${session.baseline.label}": ${named(baseVal)} → ${named(curVal)}.`);
    }
    if (readoutsUnavailable) {
      parts.push("Computed model readouts are unavailable without executing the lesson.");
    }
    return {
      kind: "parameter",
      answer: parts.join(" "),
      citations: [{ type: "parameter", id: param.id, value: curVal, unit: param.unit || "" }],
      highlightEntities: [],
    };
  }

  // 3. Claim / evidence inquiry
  const asksForEvidence = /\b(?:claims?|evidence|sources?|proof|verified)\b/.test(qNorm);
  const found = findClaim(spec, qNorm);
  // A claim may be named after the part it is about. "What does the wedge do?" asks about the part.
  const sharesPartName = found && (spec.entities ?? []).some(e => e.id === found.id);
  const claim = sharesPartName && !asksForEvidence ? null : found;
  if (claim || asksForEvidence) {
    const step = session?.view?.step ?? 0;
    const matched = claim ? [claim] : (spec.claims ?? []).filter(c => !c.steps || c.steps.includes(step));
    if (!matched.length) {
      return {
        kind: "evidence",
        answer: "No explicit claims are attached to this step. Check model assumptions and limits.",
        citations: [],
        highlightEntities: [],
      };
    }
    return {
      kind: "evidence",
      answer: matched.map(c => `[${c.id} · ${c.kind}] ${c.text} (Basis: ${c.basis})`).join(" "),
      citations: matched.map(c => ({ type: "claim", id: c.id, kind: c.kind, basis: c.basis, sources: c.sources ?? [] })),
      highlightEntities: [...new Set(matched.flatMap(c => c.entityIds ?? []))],
    };
  }

  // 4. Entity & dependency inquiry
  const entity = findEntity(spec, qNorm)
    ?? (session?.view?.focusEntity ? (spec.entities ?? []).find(e => e.id === session.view.focusEntity) : null);
  if (entity) {
    const incoming = (spec.relationships ?? []).filter(r => r.to === entity.id);
    const outgoing = (spec.relationships ?? []).filter(r => r.from === entity.id);
    const linkedClaims = (spec.claims ?? []).filter(c =>
      (entity.claimIds ?? []).includes(c.id) || (c.entityIds ?? []).includes(entity.id));
    const parts = [
      `${entity.label} (${entity.kind}${entity.inferred ? ", inferred" : ""}): ${entity.description || "Declared component."}`,
    ];
    if (incoming.length) parts.push("Receives from: " + incoming.map(r => `${r.from} (${r.kind}${r.label ? ": " + r.label : ""})`).join(", ") + ".");
    if (outgoing.length) parts.push("Feeds/affects: " + outgoing.map(r => `${r.to} (${r.kind}${r.label ? ": " + r.label : ""})`).join(", ") + ".");
    if (!readoutsUnavailable && entity.props?.metric && Object.hasOwn(liveSim, entity.props.metric)) {
      parts.push(`Live readout ${entity.props.metric} = ${liveSim[entity.props.metric] ?? equations.find(e => e.id === entity.props.metric)?.unavailable ?? "unavailable"}.`);
    }
    if (linkedClaims.length) parts.push("Linked claims: " + linkedClaims.map(c => c.id).join(", ") + ".");
    const highlights = /\b(?:depend|upstream|downstream|feed|connect|impact|affect)/.test(qNorm)
      ? [...new Set([entity.id, ...incoming.map(r => r.from), ...outgoing.map(r => r.to)])]
      : [entity.id];
    return {
      kind: "entity",
      answer: parts.join(" "),
      citations: [
        { type: "entity", id: entity.id, kind: entity.kind },
        ...incoming.map(r => ({ type: "relationship", from: r.from, to: r.to, kind: r.kind })),
        ...outgoing.map(r => ({ type: "relationship", from: r.from, to: r.to, kind: r.kind })),
        ...linkedClaims.map(c => ({ type: "claim", id: c.id, kind: c.kind })),
      ],
      highlightEntities: highlights,
    };
  }

  // 5. Fallback overview (never invents unsupported claims)
  return {
    kind: "overview",
    answer: `${spec.title} (${spec.intent} · ${spec.entities.length} entities, ${spec.relationships.length} relationships). Ask about a specific entity (${spec.entities.map(e => e.id).join(", ")}), model assumptions, claims, or baseline deltas.`,
    citations: [{ type: "spec", id: spec.id, intent: spec.intent }],
    highlightEntities: [],
  };
}
