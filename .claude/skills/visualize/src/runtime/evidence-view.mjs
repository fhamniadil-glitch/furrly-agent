// Serialized with the Director. Only create text nodes for author-provided copy.
export function installEvidence(config, studio, pause, labels = {}) {
  const dialog = document.getElementById("sd-evidence");
  const button = document.getElementById("sd-evidence-btn");
  const body = document.getElementById("sd-evidence-body");
  const { sources, limits, claims } = config.evidence;
  function add(tag, content, parent = body) {
    const el = document.createElement(tag);
    el.textContent = content;
    parent.appendChild(el);
    return el;
  }
  button.addEventListener("click", () => {
    pause();
    const { step, stepTitle, sim, variant } = studio.state();
    body.replaceChildren();
    add("h3", stepTitle);
    add("small", "Step " + (step + 1) + " · " + variant + " · Values at opening");
    const today = new Date().toISOString().slice(0, 10);
    const coverage = config.evidence.coverage?.[step];
    for (const c of claims.filter(c => c.steps.includes(step))) {
      const block = add("article", "");
      add("small", [c.kind, c.when === "success" ? "challenge goal" : c.when, c.variant].filter(Boolean).join(" · "), block);
      add("strong", c.text, block);
      add("p", c.basis, block);
      if (coverage) {
        const fields = Object.entries(coverage).filter(([, ids]) => ids.includes(c.id))
          .map(([field]) => field.startsWith("callout.") ? "label " + (Number(field.split(".")[1]) + 1) : field);
        if (fields.length) add("small", "Applies to " + fields.join(" · "), block);
      }
      for (const r of c.checks ?? []) {
        const label = [...config.controls, ...config.telemetry].find(f => f.id === r.field)?.label
          ?? r.field.replace(/([a-z])([A-Z])/g, "$1 $2");
        const goal = r.eq ?? [r.min !== undefined ? "≥ " + r.min : "", r.max !== undefined ? "≤ " + r.max : ""].filter(Boolean).join(" and ");
        add("code", label + " · current " + String(sim?.[r.field] ?? "unavailable") + " · target " + goal, block);
      }
      for (const ref of c.sources ?? []) {
        const s = sources.find(s => s.id === ref);
        const link = add(s.url ? "a" : "p", s.title + " · " + s.location + " · " + (s.accessed || s.revision), block);
        const about = [labels[s.id], s.publisher].filter(Boolean).join(" · ");
        if (about) add("small", about, block);
        if (c.passages?.[ref]) add("blockquote", "“" + c.passages[ref] + "”", block);
        if (s.recheckBy && today >= s.recheckBy) add("strong", "Source due for recheck since " + s.recheckBy, block);
        if (s.url) {
          link.href = s.url;
          link.target = "_blank";
          link.rel = "noreferrer noopener";
        }
      }
      const cases = config.evidence.cases?.filter(t => t.claim === c.id && t.step === step) ?? [];
      if (cases.length) {
        const details = add("details", "", block);
        add("summary", "Reference cases (" + cases.length + ")", details);
        for (const t of cases) {
          const outcome = t.accepted === undefined ? "" : t.accepted ? " · should pass" : " · should fail";
          add("strong", t.variant + outcome, details);
          add("code", Object.entries(t.params).map(([key, value]) => key + " = " + value).join(", ") + " · t = " + (t.time ?? 0), details);
          add("p", t.basis, details);
          for (const rule of t.checks) add("code", rule.field + " " + (rule.eq !== undefined ? "= " + rule.eq :
            "in [" + (rule.min ?? "−∞") + ", " + (rule.max ?? "∞") + "]"), details);
        }
      }
    }
    const picture = config.evidence.picture;
    if (Array.isArray(picture) && picture.length) {
      add("h3", "What’s real, what’s simplified");
      for (const p of picture) {
        const block = add("article", "");
        add("strong", p.label, block);
        add("p", p.shows, block);
        const from = p.sources.map(id => sources.find(s => s.id === id)?.title).filter(Boolean);
        if (from.length) add("small", "Follows " + from.join(" · "), block);
        if (p.simplified) add("p", "Simplified. " + p.simplified, block);
      }
    }
    const numbers = config.evidence.numbers;
    if (Array.isArray(numbers) && numbers.length) {
      add("h3", "Numbers in the model");
      const details = add("details", "");
      add("summary", "Where all " + numbers.length + " come from", details);
      for (const n of numbers) {
        add("strong", n.label + " · " + n.value, details);
        const s = sources.find(s => s.id === n.source);
        add("small", n.from, details);
        if (n.note) add("p", n.note, details);
        if (s) add("p", s.title + " · “" + n.passage + "”", details);
      }
    }
    add("h3", "Model limits");
    for (const limit of limits) add("p", limit);
    dialog.showModal();
    dialog.scrollTop = 0;
  });
  dialog.addEventListener("close", () => button.focus());
  dialog.addEventListener("keydown", e => e.stopPropagation());
}
