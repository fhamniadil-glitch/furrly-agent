// Serialized into dual-view pages (sessionVersion: 1). Uses textContent only.
import {
  MAX_SESSION_BYTES, createSessionState, validateSession, applySessionEdit,
  undoSessionEdit, redoSessionEdit, computeSessionImpact, encodeSessionHash,
  decodeSessionHash, knownCalloutTargets, knownFocusEntities, resolveVariantRecord,
} from "../contracts/session.mjs";
import { spokenClips } from "../contracts/speech.mjs";
import { answerFollowUp } from "../spec/followup.mjs";

function el(tag, cls, ...children) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  for (const child of children) {
    if (child == null || child === false) continue;
    node.append(typeof child === "string" ? document.createTextNode(child) : child);
  }
  return node;
}

function btn(label, onClick, cls = "sd-util-btn") {
  const b = el("button", cls, label);
  b.type = "button";
  b.addEventListener("click", onClick);
  return b;
}

function formatNum(n) {
  if (!Number.isFinite(n)) return "—";
  if (Math.abs(n) >= 1000 || (Math.abs(n) > 0 && Math.abs(n) < 0.01)) return n.toPrecision(4);
  return String(Number(n.toPrecision(4)));
}

function formatDelta(base, cur, unit = "") {
  if (!Number.isFinite(base) || !Number.isFinite(cur)) return "—";
  const d = Number((cur - base).toPrecision(6));
  if (d === 0) return "0" + unit;
  return (d > 0 ? "+" : "−") + formatNum(Math.abs(d)) + unit;
}

function ruleMet(rule, value) {
  if (rule.eq !== undefined) return value === rule.eq;
  if (!Number.isFinite(value)) return false;
  if (rule.min !== undefined && value < rule.min) return false;
  if (rule.max !== undefined && value > rule.max) return false;
  return true;
}

function installSessionView(config, studio) {
  const trigger = document.getElementById("sd-session-btn");
  const dialog = document.getElementById("sd-session");
  const body = document.getElementById("sd-session-body");
  if (!trigger || !dialog || !body || !studio) return;

  const partTargets = knownCalloutTargets(config);
  const allFocus = [...knownFocusEntities(config)].sort();
  let applying = false;
  let shownScene = "null";
  let statusMessage = "";
  let lastFollowUp = null;

  function activeSpec() {
    if (typeof globalThis.STUDIO_SPEC === "object" && globalThis.STUDIO_SPEC) return globalThis.STUDIO_SPEC;
    return {
      id: config.sceneId,
      title: config.title,
      intent: "simulate",
      entities: [...partTargets].map(id => ({ id, kind: "stage", label: id, description: "Visible scene component." })),
      relationships: [],
      parameters: (config.controls ?? []).map(c => ({ id: c.id, label: c.label, unit: c.unit || "", default: c.min ?? 0 })),
      model: {
        id: config.sceneId,
        readoutsAvailable: true,
        assumptions: ["Interactive offline simulation model."],
        equations: [],
        telemetryLabels: (config.telemetry ?? []).map(t => ({ id: t.id, label: t.label ?? t.id })),
        limits: config.evidence?.limits ?? ["See Evidence panel for model scope."],
      },
      claims: config.evidence?.claims ?? [],
    };
  }

  function liveSnapshot() {
    const s = studio.state();
    const params = {};
    for (const c of config.controls ?? []) {
      if (Number.isFinite(s.params?.[c.id])) params[c.id] = s.params[c.id];
    }
    return {
      step: s.step,
      variant: s.variant,
      mode: s.mode || config.mode || null,
      muted: !s.soundOn,
      theme: s.theme === "dark" ? "dark" : "light",
      params,
    };
  }

  let session = createSessionState(config, {
    lessonId: config.sceneId,
    htmlSha256: null,
    ...liveSnapshot(),
  });

  function syncDraftBadge() {
    const impact = computeSessionImpact(config, session);
    trigger.dataset.draft = String(impact.reviewInvalidated);
    trigger.dataset.comparing = String(Boolean(session.baseline));
    const label = trigger.querySelector("span");
    if (label) {
      label.textContent = impact.reviewInvalidated ? "Compare · Draft"
        : session.baseline ? "Compare · On" : "Compare";
    }
  }

  function syncOverlayVariantsDom() {
    const host = document.querySelector(".sd-variants");
    if (!host) return;
    for (const old of host.querySelectorAll('[data-session-overlay="true"]')) old.remove();
    for (const v of session.overlays.variants) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "sd-variant-btn sd-variant-overlay";
      b.dataset.variant = v.name;
      b.dataset.sessionOverlay = "true";
      b.setAttribute("aria-pressed", String(session.view.variant === v.name));
      b.textContent = v.label + " (Draft)";
      b.addEventListener("click", () => {
        runEdit({ baseRevision: session.revision, op: "set_view", variant: v.name });
      });
      host.appendChild(b);
    }
  }

  function applySessionToPlayer(next) {
    applying = true;
    try {
      const s = studio.state();
      if (next.view.theme !== s.theme) studio.setTheme(next.view.theme);
      if (next.view.mode && next.view.mode !== s.mode && studio.setMode) studio.setMode(next.view.mode);
      if (next.view.step !== s.step) {
        studio.seekStep(next.view.step);
        shownScene = "null";
      }
      const rec = resolveVariantRecord(config, next.overlays, next.view.variant);
      if (rec.baseVariant !== studio.state().variant) studio.setVariant(rec.baseVariant);
      if (Object.keys(next.view.params).length) studio.setSim(next.view.params);
      if (Boolean(next.view.muted) === studio.state().soundOn) {
        document.getElementById("sd-sound-btn")?.click();
      }
      studio.setSessionOverlays?.(next.overlays);
      const focusPart = next.view.focusEntity && partTargets.has(next.view.focusEntity)
        ? next.view.focusEntity : null;
      studio.setFocusEntity?.(focusPart);
      // Only on a real change, so moving a slider never pulls the camera back.
      const scene = JSON.stringify(next.view.scene ?? null);
      if (scene !== shownScene) {
        studio.setScene?.(next.view.scene ?? null);
        shownScene = scene;
      }
      if (studio.causes?.depth !== (next.view.depth ?? null)) studio.causes?.setDepth?.(next.view.depth ?? null);
      syncOverlayVariantsDom();
      for (const b of document.querySelectorAll('.sd-variant-btn[data-session-overlay="true"]')) {
        b.setAttribute("aria-pressed", String(b.dataset.variant === next.view.variant));
      }
    } finally {
      applying = false;
    }
    syncDraftBadge();
  }

  function captureLiveViewIfChanged() {
    if (applying) return;
    const live = liveSnapshot();
    const cur = session.view;
    const rec = resolveVariantRecord(config, session.overlays, cur.variant);
    const sameParams = Object.keys(live.params).every(k => live.params[k] === cur.params[k]);
    const sameVariant = live.variant === rec.baseVariant;
    if (live.step === cur.step && sameVariant && live.mode === cur.mode &&
        live.muted === cur.muted && live.theme === cur.theme && sameParams) return;
    const nextVariant = sameVariant && !rec.builtIn && sameParams ? cur.variant : live.variant;
    try {
      const res = applySessionEdit(config, session, {
        baseRevision: session.revision,
        op: "set_view",
        step: live.step,
        variant: nextVariant,
        mode: live.mode,
        muted: live.muted,
        theme: live.theme,
        params: live.params,
      });
      session = res.session;
      if (live.step !== cur.step) shownScene = "null";
      syncDraftBadge();
    } catch {
      // Ignore transient mid-transition values outside grid stops.
    }
  }

  function runEdit(edit, opts = {}) {
    captureLiveViewIfChanged();
    const payload = { ...edit, baseRevision: edit.baseRevision ?? session.revision };
    const res = applySessionEdit(config, session, payload, opts);
    if (!opts.dryRun) {
      session = res.session;
      applySessionToPlayer(session);
      if (dialog.open) renderDialog();
    }
    return res;
  }

  function runHistory(direction) {
    captureLiveViewIfChanged();
    const res = direction === "redo"
      ? redoSessionEdit(config, session, { baseRevision: session.revision })
      : undoSessionEdit(config, session, { baseRevision: session.revision });
    session = res.session;
    applySessionToPlayer(session);
    statusMessage = (direction === "redo" ? "Redid" : "Undid") + " to revision " + session.revision + ".";
    if (dialog.open) renderDialog();
    return res;
  }

  function loadSessionObject(candidate) {
    const validated = validateSession(config, candidate);
    session = structuredClone(validated);
    applySessionToPlayer(session);
    statusMessage = "Loaded session revision " + session.revision + ".";
    if (dialog.open) renderDialog();
    return session;
  }

  function renderDialog() {
    captureLiveViewIfChanged();
    const impact = computeSessionImpact(config, session);
    body.replaceChildren();

    const meta = el("div", "sd-sess-meta",
      el("span", "sd-sess-pill", "Rev " + session.revision),
      el("span", "sd-sess-pill", "Step " + (session.view.step + 1) + " · " + session.view.variant),
      impact.reviewInvalidated ? el("span", "sd-sess-pill sd-sess-warn", "Unreviewed draft") : null,
      session.htmlSha256 ? el("span", "sd-sess-pill", "Claimed " + session.htmlSha256.slice(0, 8) + " (unverified offline)") : el("span", "sd-sess-pill", "Browser draft"),
    );
    body.append(meta);

    if (statusMessage) {
      const out = el("output", "sd-sess-status", statusMessage);
      out.setAttribute("aria-live", "polite");
      body.append(out);
    }

    if (impact.reviewInvalidated) {
      const warn = el("div", "sd-sess-banner",
        el("strong", "", "Modified in session — unreviewed draft"),
        el("p", "", impact.scopeNote + (impact.affectedClaims.length ? " Affected claims: " + impact.affectedClaims.join(", ") + "." : "")),
        impact.audioInvalidatedSteps.length
          ? el("p", "", "Pre-recorded narration suppressed on edited step(s): " + impact.audioInvalidatedSteps.map(i => i + 1).join(", ") + ".")
          : null,
      );
      const clearBtn = btn("Clear overlays", () => {
        const clean = {
          ...structuredClone(session),
          view: { ...session.view, variant: resolveVariantRecord(config, session.overlays, session.view.variant).baseVariant },
          baseline: session.baseline ? {
            ...session.baseline,
            variant: resolveVariantRecord(config, session.overlays, session.baseline.variant).baseVariant,
          } : null,
          overlays: { variants: [], stepCopy: {}, notes: session.overlays.notes.filter(n => n.target.kind !== "variant" || (config.variants ?? []).some(v => v.name === n.target.id)) },
          revision: session.revision + 1,
          history: { past: [], future: [] },
        };
        session = validateSession(config, clean);
        applySessionToPlayer(session);
        statusMessage = "Cleared in-session overlays.";
        renderDialog();
      });
      warn.append(clearBtn);
      body.append(warn);
    }

    // Toolbar: Baseline & Undo/Redo
    const actions = el("div", "sd-sess-actions");
    actions.append(btn(session.baseline ? "Update baseline" : "Pin current as baseline", () => {
      runEdit({ baseRevision: session.revision, op: "set_baseline", label: session.baseline?.label || "Baseline" });
      statusMessage = "Pinned current experiment as baseline.";
      renderDialog();
    }));
    const clearBase = btn("Clear baseline", () => {
      runEdit({ baseRevision: session.revision, op: "clear_baseline" });
      statusMessage = "Cleared baseline.";
      renderDialog();
    });
    clearBase.disabled = !session.baseline;
    actions.append(clearBase);

    if (session.baseline) {
      actions.append(btn("Swap with baseline", () => {
        const oldBase = structuredClone(session.baseline);
        const oldView = structuredClone(session.view);
        runEdit({ baseRevision: session.revision, op: "set_baseline", label: oldBase.label, variant: oldView.variant, params: oldView.params });
        try {
          runEdit({ baseRevision: session.revision, op: "set_view", variant: oldBase.variant, params: oldBase.params });
          statusMessage = "Swapped live experiment with baseline.";
        } catch (err) {
          statusMessage = err.message;
        }
        renderDialog();
      }));
    }

    const undoBtn = btn("Undo", () => { try { runHistory("undo"); } catch (e) { statusMessage = e.message; renderDialog(); } });
    undoBtn.disabled = !session.history.past.length;
    const redoBtn = btn("Redo", () => { try { runHistory("redo"); } catch (e) { statusMessage = e.message; renderDialog(); } });
    redoBtn.disabled = !session.history.future.length;
    actions.append(undoBtn, redoBtn);
    body.append(actions);

    // Baseline vs. Current live comparison
    if (session.baseline) {
      const baseRec = resolveVariantRecord(config, session.overlays, session.baseline.variant);
      const curRec = resolveVariantRecord(config, session.overlays, session.view.variant);
      const baseEval = studio.evalSim?.(session.baseline.params, baseRec.baseVariant, 0) ?? { sim: null, telemetry: [] };
      const curEval = studio.evalSim?.(session.view.params, curRec.baseVariant, 0) ?? { sim: null, telemetry: [] };

      const cmpSec = el("section", "sd-sess-section",
        el("h3", "", "Baseline vs. Current (" + session.baseline.label + " · " + session.baseline.variant + " → " + session.view.variant + ")"),
      );

      if ((config.controls ?? []).length) {
        const pTable = el("table", "sd-sess-table",
          el("thead", "", el("tr", "", el("th", "", "Parameter"), el("th", "", "Baseline"), el("th", "", "Current"), el("th", "", "Delta"))),
        );
        const tb = el("tbody");
        for (const c of config.controls) {
          const bVal = session.baseline.params[c.id];
          const cVal = session.view.params[c.id];
          const unit = c.unit || "";
          tb.append(el("tr", bVal !== cVal ? "sd-sess-changed" : "",
            el("td", "", c.label),
            el("td", "", formatNum(bVal) + unit),
            el("td", "", formatNum(cVal) + unit),
            el("td", "", formatDelta(bVal, cVal, unit)),
          ));
        }
        pTable.append(tb);
        cmpSec.append(pTable);
      }

      if (curEval.telemetry.length) {
        const tTable = el("table", "sd-sess-table",
          el("thead", "", el("tr", "", el("th", "", "Live model readout"), el("th", "", "Baseline"), el("th", "", "Current"), el("th", "", "Delta"))),
        );
        const tb = el("tbody");
        for (let i = 0; i < curEval.telemetry.length; i++) {
          const tCur = curEval.telemetry[i];
          const tBase = baseEval.telemetry[i] || { value: "—" };
          const bRaw = baseEval.sim?.[tCur.id];
          const cRaw = curEval.sim?.[tCur.id];
          const delta = Number.isFinite(bRaw) && Number.isFinite(cRaw)
            ? formatDelta(bRaw, cRaw)
            : (tBase.value === tCur.value ? "same" : "changed");
          tb.append(el("tr", tBase.value !== tCur.value ? "sd-sess-changed" : "",
            el("td", "", tCur.label),
            el("td", "", tBase.value || "—"),
            el("td", "", tCur.value || "—"),
            el("td", "", delta),
          ));
        }
        tTable.append(tb);
        cmpSec.append(tTable);
      }

      const stepClaims = (config.evidence?.claims ?? []).filter(c => c.steps?.includes(session.view.step) && c.checks?.length);
      if (stepClaims.length) {
        const cTable = el("table", "sd-sess-table",
          el("thead", "", el("tr", "", el("th", "", "Claim target"), el("th", "", "Baseline"), el("th", "", "Current"), el("th", "", "Rule"))),
        );
        const tb = el("tbody");
        for (const claim of stepClaims) {
          for (const rule of claim.checks) {
            const bVal = baseEval.sim?.[rule.field] ?? session.baseline.params[rule.field];
            const cVal = curEval.sim?.[rule.field] ?? session.view.params[rule.field];
            const target = rule.eq !== undefined ? "= " + rule.eq
              : [rule.min !== undefined ? "≥ " + rule.min : "", rule.max !== undefined ? "≤ " + rule.max : ""].filter(Boolean).join(" & ");
            tb.append(el("tr", "",
              el("td", "", claim.id + " · " + rule.field),
              el("td", "", String(bVal ?? "—") + (ruleMet(rule, bVal) ? " ✓" : " ✕")),
              el("td", "", String(cVal ?? "—") + (ruleMet(rule, cVal) ? " ✓" : " ✕")),
              el("td", "", target),
            ));
          }
        }
        cTable.append(tb);
        cmpSec.append(cTable);
      }
      body.append(cmpSec);
    } else {
      body.append(el("p", "sd-sess-hint", "Pin the current settings as a baseline, then adjust Tune sliders or presets to compare live model outputs and claim targets side by side."));
    }

    // Offline Follow-Up Reasoning panel (grounded strictly in spec/evidence/live model)
    const askSec = el("section", "sd-sess-section", el("h3", "", "Ask about this visualization"));
    const askInput = el("input", "sd-sess-input");
    askInput.id = "sd-followup-input";
    askInput.type = "text";
    askInput.maxLength = 240;
    askInput.placeholder = "Ask what an entity does, what depends on it, assumptions, or why a value changed…";
    askInput.setAttribute("aria-label", "Follow-up question");
    const runAsk = query => {
      const q = String(query ?? askInput.value).trim();
      if (!q) return;
      const curRec = resolveVariantRecord(config, session.overlays, session.view.variant);
      const curSim = studio.evalSim?.(session.view.params, curRec.baseVariant, 0)?.sim ?? studio.state().sim;
      const baseSim = session.baseline
        ? studio.evalSim?.(session.baseline.params, resolveVariantRecord(config, session.overlays, session.baseline.variant).baseVariant, 0)?.sim
        : null;
      lastFollowUp = { q, ...answerFollowUp(activeSpec(), q, { session, sim: curSim, baselineSim: baseSim }) };
      if (lastFollowUp.highlightEntities?.length && partTargets.has(lastFollowUp.highlightEntities[0])) {
        studio.setFocusEntity?.(lastFollowUp.highlightEntities[0]);
      }
      renderDialog();
    };
    const askBtn = btn("Ask", () => runAsk(askInput.value));
    askBtn.id = "sd-followup-btn";
    askInput.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); runAsk(askInput.value); } });
    const chips = el("div", "sd-sess-actions",
      btn("Assumptions & limits", () => runAsk("What are the assumptions?")),
      btn("Claims", () => runAsk("Which claims cover this step?")),
      session.baseline ? btn("Why did it change?", () => runAsk("Why did it change?")) : null,
    );
    askSec.append(el("div", "sd-sess-actions", askInput, askBtn), chips);
    if (lastFollowUp) {
      const card = el("div", "sd-sess-note",
        el("small", "", "Grounded answer · " + lastFollowUp.kind),
        el("p", "sd-followup-answer", lastFollowUp.answer),
      );
      if (lastFollowUp.highlightEntities?.length) {
        card.append(btn("Highlight " + lastFollowUp.highlightEntities.join(", "), () => {
          const target = lastFollowUp.highlightEntities[0];
          if (target && knownFocusEntities(config).has(target)) {
            runEdit({ baseRevision: session.revision, op: "set_view", focusEntity: target });
          }
          dialog.close();
        }));
      }
      askSec.append(card);
    }
    body.append(askSec);

    // Focus inspector
    const focusSec = el("section", "sd-sess-section", el("h3", "", "Focus entity"));
    const focusRow = el("div", "sd-sess-actions");
    const select = el("select", "sd-sess-select");
    select.setAttribute("aria-label", "Focus entity");
    select.add(new Option("None (step default)", ""));
    for (const id of allFocus) select.add(new Option(id, id));
    select.value = session.view.focusEntity || "";
    select.addEventListener("change", () => {
      runEdit({ baseRevision: session.revision, op: "set_view", focusEntity: select.value || null });
      statusMessage = select.value ? "Focused " + select.value + "." : "Cleared focus entity.";
      renderDialog();
    });
    focusRow.append(select);
    if (session.view.focusEntity) {
      focusRow.append(btn("Clear focus", () => {
        runEdit({ baseRevision: session.revision, op: "set_view", focusEntity: null });
        statusMessage = "Cleared focus entity.";
        renderDialog();
      }));
    }
    focusSec.append(focusRow);

    if (session.view.focusEntity) {
      const f = session.view.focusEntity;
      const ctrl = (config.controls ?? []).find(c => c.id === f);
      const claim = (config.evidence?.claims ?? []).find(c => c.id === f);
      if (ctrl) {
        focusSec.append(el("p", "sd-sess-hint", "Control: " + ctrl.label + " = " + formatNum(session.view.params[f]) + (ctrl.unit || "")));
        focusSec.append(btn("Jump to slider in Tune", () => {
          dialog.close();
          studio.toggleControls(true);
          document.getElementById("sd-ctrl-" + f)?.focus();
        }));
      } else if (claim) {
        focusSec.append(el("div", "sd-sess-note",
          el("strong", "", claim.id + " (" + claim.kind + ")"),
          el("p", "", claim.text),
          el("small", "", claim.basis),
        ));
      } else if (partTargets.has(f)) {
        focusSec.append(el("p", "sd-sess-hint", "Scene part highlighted on stage: " + f));
      }
    }
    body.append(focusSec);

    // Notes section
    const notesSec = el("section", "sd-sess-section", el("h3", "", "Follow-up notes (" + session.overlays.notes.length + ")"));
    for (const note of session.overlays.notes) {
      const card = el("div", "sd-sess-note",
        el("small", "", (note.author === "agent" ? "Agent note" : "User note") + " · " + note.target.kind + ":" + note.target.id),
        el("p", "", note.text),
        btn("Remove", () => {
          runEdit({ baseRevision: session.revision, op: "remove_note", id: note.id });
          statusMessage = "Removed " + note.id + ".";
          renderDialog();
        }),
      );
      notesSec.append(card);
    }
    const noteInput = el("input", "sd-sess-input");
    noteInput.type = "text";
    noteInput.maxLength = 600;
    noteInput.placeholder = "Add a note on this step (not verified evidence)…";
    noteInput.setAttribute("aria-label", "Follow-up note");
    const addNoteBtn = btn("Add note", () => {
      if (!noteInput.value.trim()) return;
      try {
        runEdit({
          baseRevision: session.revision, op: "add_note",
          target: { kind: "step", id: String(session.view.step) },
          text: noteInput.value, author: "user",
        });
        statusMessage = "Added note.";
        renderDialog();
      } catch (err) {
        statusMessage = err.message;
        renderDialog();
      }
    });
    notesSec.append(el("div", "sd-sess-actions", noteInput, addNoteBtn));
    body.append(notesSec);

    // Save / Load / Copy link handoff
    const handoff = el("section", "sd-sess-section", el("h3", "", "Portable session handoff"));
    const fileInput = el("input");
    fileInput.type = "file";
    fileInput.accept = ".json,application/json";
    fileInput.hidden = true;
    fileInput.addEventListener("change", async () => {
      const [file] = fileInput.files;
      fileInput.value = "";
      if (!file) return;
      try {
        if (file.size > MAX_SESSION_BYTES + 16 * 1024) throw new Error("Session file exceeds 48 KiB limit.");
        const parsed = JSON.parse(await file.text());
        loadSessionObject(parsed);
      } catch (err) {
        statusMessage = "Rejected session file: " + (err?.message || "Invalid JSON.");
        renderDialog();
      }
    });
    const handoffActions = el("div", "sd-sess-actions",
      btn("Save session.json", () => {
        captureLiveViewIfChanged();
        const json = JSON.stringify(session, null, 2) + "\n";
        const blob = new Blob([json], { type: "application/json" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "session-" + config.sceneId + "-r" + session.revision + ".json";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
        statusMessage = "Saved session.json (rev " + session.revision + ").";
        renderDialog();
      }),
      btn("Load session.json", () => fileInput.click()),
      btn("Copy resume link", async () => {
        captureLiveViewIfChanged();
        const { hash, requiresSessionFile } = encodeSessionHash(config, session, {
          sessionVersion: 1, controlLinkVersion: 1, mode: config.mode,
        });
        const url = location.href.split("#")[0] + (hash ? "#" + hash : "");
        try { await navigator.clipboard?.writeText(url); } catch {}
        statusMessage = requiresSessionFile
          ? "Resume link copied (save session.json to preserve overlays/notes)."
          : "Resume link copied.";
        renderDialog();
      }),
      fileInput,
    );
    handoff.append(handoffActions);
    body.append(handoff);
  }

  const evidenceDialog = document.getElementById("sd-evidence");
  const evidenceBtn = document.getElementById("sd-evidence-btn");
  let resizeRaf = 0;

  function syncInspectorLayout() {
    const active = dialog.open ? "session" : (evidenceDialog?.open ? "evidence" : "");
    if (active) document.body.dataset.inspector = active;
    else delete document.body.dataset.inspector;
    trigger.setAttribute("aria-expanded", String(Boolean(dialog.open)));
    evidenceBtn?.setAttribute("aria-expanded", String(Boolean(evidenceDialog?.open)));
    window.dispatchEvent(new Event("resize"));
    if (resizeRaf) cancelAnimationFrame(resizeRaf);
    resizeRaf = requestAnimationFrame(() => {
      resizeRaf = 0;
      window.dispatchEvent(new Event("resize"));
    });
  }

  function closeInspector(targetDialog) {
    if (targetDialog?.open) HTMLDialogElement.prototype.close.call(targetDialog);
    syncInspectorLayout();
  }

  function openInspector(targetDialog) {
    if (targetDialog === dialog && evidenceDialog?.open) closeInspector(evidenceDialog);
    if (targetDialog === evidenceDialog && dialog.open) closeInspector(dialog);
    if (!targetDialog.open) HTMLDialogElement.prototype.show.call(targetDialog);
    syncInspectorLayout();
    targetDialog.scrollTop = 0;
  }

  dialog.close = () => closeInspector(dialog);

  if (evidenceDialog && evidenceBtn) {
    evidenceDialog.showModal = () => openInspector(evidenceDialog);
    evidenceDialog.close = () => closeInspector(evidenceDialog);
    evidenceBtn.addEventListener("click", (e) => {
      if (evidenceDialog.open) {
        e.stopImmediatePropagation();
        evidenceDialog.close();
      }
    }, true);
    evidenceDialog.addEventListener("close", syncInspectorLayout);
  }

  trigger.addEventListener("click", () => {
    if (dialog.open) {
      dialog.close();
      return;
    }
    studio.pause();
    renderDialog();
    openInspector(dialog);
  });
  dialog.addEventListener("close", () => {
    syncInspectorLayout();
    if (!document.activeElement || document.activeElement === document.body || dialog.contains(document.activeElement)) {
      trigger.focus();
    }
  });
  dialog.addEventListener("keydown", e => {
    if (e.key === "Escape" && dialog.open) {
      e.preventDefault();
      dialog.close();
      return;
    }
    e.stopPropagation();
  });
  evidenceDialog?.addEventListener("keydown", e => {
    if (e.key === "Escape" && evidenceDialog.open) {
      e.preventDefault();
      evidenceDialog.close();
      return;
    }
    e.stopPropagation();
  });

  // Track user slider, step & preset commits into session history and keep Compare live
  function syncFromStage() {
    captureLiveViewIfChanged();
    if (dialog.open && !dialog.contains(document.activeElement)) renderDialog();
  }
  document.getElementById("sd-tune")?.addEventListener("change", syncFromStage);
  document.getElementById("sd-steps")?.addEventListener("click", () => queueMicrotask(syncFromStage));
  document.querySelector(".sd-variants")?.addEventListener("click", () => queueMicrotask(syncFromStage));

  // Escape closes any open split-view inspector rail; Ctrl/Cmd+Z undo/redo outside form controls
  window.addEventListener("keydown", e => {
    if (e.key === "Escape") {
      if (dialog.open) { e.preventDefault(); dialog.close(); return; }
      if (evidenceDialog?.open) { e.preventDefault(); evidenceDialog.close(); return; }
    }
    if (e.target.closest?.("input, select, textarea, dialog, [contenteditable=true]")) return;
    if (!(e.metaKey || e.ctrlKey) || e.altKey || e.key.toLowerCase() !== "z") return;
    e.preventDefault();
    try { runHistory(e.shiftKey ? "redo" : "undo"); } catch {}
  });

  // Hydrate baseline & focusEntity from URL hash (b.variant, b.label, b.p.*, focus)
  function hydrateHash() {
    const { baseline, focusEntity } = decodeSessionHash(config, location.hash);
    captureLiveViewIfChanged();
    if (baseline) {
      try {
        session = applySessionEdit(config, session, {
          baseRevision: session.revision, op: "set_baseline",
          label: baseline.label, variant: baseline.variant, params: baseline.params,
        }).session;
      } catch {}
    }
    if (focusEntity) {
      try {
        session = applySessionEdit(config, session, {
          baseRevision: session.revision, op: "set_view", focusEntity,
        }).session;
      } catch {}
    }
    applySessionToPlayer(session);
  }
  queueMicrotask(hydrateHash);
  window.addEventListener("hashchange", () => queueMicrotask(hydrateHash));

  studio.session = {
    get: () => { captureLiveViewIfChanged(); return structuredClone(session); },
    load: loadSessionObject,
    edit: (edit, opts) => runEdit(edit, opts),
    undo: () => runHistory("undo"),
    redo: () => runHistory("redo"),
    open: () => { studio.pause(); renderDialog(); if (!dialog.open) openInspector(dialog); },
    close: () => { if (dialog.open) dialog.close(); },
  };
}

// A local live page can frame this lesson and send it session edits. The lesson
// has no network access. It answers only its parent, and only when opened with
// #live. Every change goes through the same checks and undo as the panel.
function installLive(config, studio) {
  if (window.parent === window || location.hash !== "#live") return;
  const readouts = view => (studio.evalSim(view.params, view.variant).telemetry ?? []).map(({ id, label, value }) => ({ id, label, value }));
  const base = (session, v) => ({ params: v.params, variant: resolveVariantRecord(config, session.overlays, v.variant).baseVariant });
  function describe() {
    const session = studio.session.get();
    const { view, baseline } = session;
    const said = studio.causes?.words() ?? globalThis.STUDIO_SPEC;
    const entities = new Map((said?.entities ?? []).map(e => [e.id, e]));
    const callouts = [...config.steps, ...(said?.steps ?? [])].flatMap(s => s.callouts ?? []);
    const original = new Map((globalThis.STUDIO_SPEC?.entities ?? []).map(e => [e.id, e.label]));
    const stage = document.getElementById("studio-canvas")?.__studioStage;
    // Leave out parts the model is not showing now, such as an engine kept for a comparison.
    const absent = stage?.getAbsentIds?.() ?? [];
    const parts = (studio.diagnostics().registeredIds ?? []).filter(id => !absent.includes(id));
    const hidden = view.scene?.hidden ?? parts.filter(id => config.steps[view.step].reveal && !config.steps[view.step].reveal.includes(id));
    return {
      revision: session.revision, title: config.title, theme: view.theme,
      step: view.step, stepTitle: config.steps[view.step].title, variant: view.variant, params: view.params,
      parts: parts.map(id => {
        const entity = entities.get(id), label = entity?.label ?? id.replace(/[-_]/g, " ");
        return {
          id, label, hidden: hidden.includes(id), kind: entity?.kind, description: entity?.description,
          names: [...new Set([label, original.get(id) ?? label, id.replace(/[-_]/g, " "), ...callouts.filter(c => c.target === id).map(c => c.label)])],
        };
      }),
      canFinish: Boolean(stage?.setFinish),
      scene: view.scene ?? null, readouts: readouts(base(session, view)),
      baseline: baseline && { label: baseline.label, params: baseline.params, readouts: readouts(base(session, baseline)) },
      canUndo: session.history.past.length > 0,
      whatIf: studio.causes?.current() ?? null,
      depth: studio.causes?.depth ?? null,
    };
  }
  const lesson = () => ({
    steps: config.steps.map((s, i) => ({ step: i, title: s.title, camera: s.camera?.preset ?? null })),
    controls: (config.controls ?? []).map(({ id, label, min, max, step, unit, values }) => ({
      id, label, min, max, step, unit, values,
      // What each depth calls it.
      names: [label, ...(globalThis.STUDIO_SPEC?.depths ?? []).map(d => d.labels?.[id]).filter(Boolean)],
    })),
    variants: (config.variants ?? []).map(({ name, label }) => ({ name, label })),
    whatIfs: (globalThis.STUDIO_SPEC?.whatIfs ?? []).map(({ id, question, asks, set, variant }) => ({ id, question, asks, set, variant })),
    comparisons: (globalThis.STUDIO_SPEC?.comparisons ?? []).map(({ question, asks, variant }) => ({ question, asks, variant })),
    depths: (globalThis.STUDIO_SPEC?.depths ?? []).map(({ id, label, asks, steps }) => ({ id, label, asks, asWritten: !steps })),
  });
  window.addEventListener("message", event => {
    const data = event.data;
    if (event.source !== window.parent || data?.schema !== "visualize.live/1" || typeof data.id !== "string") return;
    const reply = body => window.parent.postMessage({ schema: "visualize.live/1", id: data.id, ...body }, "*");
    const before = studio.session.get().revision;
    try {
      if (data.action === "edit") studio.session.edit({ ...data.edit, baseRevision: undefined });
      else if (data.action === "undo" || data.action === "redo") studio.session[data.action]();
      else if (data.action === "working") {
        // Outlines move. Leave the picture alone for readers who asked for less motion.
        if (!matchMedia("(prefers-reduced-motion: reduce)").matches) document.getElementById("studio-canvas")?.__studioStage?.setWorking?.(Boolean(data.on));
      } else if (data.action === "speak") {
        if (typeof data.text !== "string" || data.text.length > 400) throw Error("Expected text up to 400 characters.");
        const clips = spokenClips(data.text, data.clips);
        if (studio.speech && studio.state().soundOn) { studio.pause(); studio.speech.say([data.text], { clips }); }
      } else if (data.action !== "state") throw Error("Unknown live action.");
      reply({ ok: true, state: describe(), ...(data.action === "state" ? { lesson: lesson() } : {}) });
    } catch (error) {
      // The session accepted it but the picture could not show it. Take it back.
      if (data.action === "edit" && studio.session.get().revision !== before) {
        try { studio.session.undo(); } catch {}
      }
      reply({ ok: false, error: String(error?.message ?? error).slice(0, 600), state: describe() });
    }
  });
  window.parent.postMessage({ schema: "visualize.live/1", id: "ready" }, "*");
}

if (typeof STUDIO_CONFIG === "object" && globalThis.__studio) {
  installSessionView(STUDIO_CONFIG, globalThis.__studio);
  installLive(STUDIO_CONFIG, globalThis.__studio);
}
