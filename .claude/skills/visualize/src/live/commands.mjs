// Requests the page can carry out by itself, without waiting for the agent.
// It acts only when the whole sentence is understood. Anything else goes to the
// agent, so a misread request is never guessed at. This function is serialized
// into the live page, so it must not use anything outside itself.
export function quickCommand(text, state, lesson) {
  const words = s => String(s).toLowerCase().replace(/[^a-z0-9%.\s-]/g, " ").replace(/\.(?!\d)/g, " ").split(/\s+/).filter(Boolean);
  const filler = new Set(["please", "the", "a", "an", "just", "now", "again", "it", "its", "s", "can", "could", "you", "me", "whole", "all", "of"]);
  const parts = state.parts;
  const near = (a, b) => {
    if (a === b || a + "s" === b || b + "s" === a) return true;
    // One slip in a longer word, such as "casting" for "casing".
    if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1) return false;
    let i = 0;
    while (i < Math.min(a.length, b.length) && a[i] === b[i]) i++;
    return a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i);
  };
  const shell = ["casing", "casings", "case", "cover", "covers", "shell", "housing", "cowling", "body"];

  // Every part these words name, or null when a word is unknown or unclear.
  function find(list) {
    const query = list.filter(w => !filler.has(w));
    if (!query.length) return null;
    if (query.length === 1 && shell.some(w => near(w, query[0]))) {
      const outer = parts.filter(p => p.kind === "boundary").map(p => p.id);
      if (outer.length) return outer;
    }
    const groups = query.join(" ").split(" and ").map(g => g.split(" "));
    const found = [];
    for (const group of groups) {
      const named = parts.filter(p => p.names.some(name => {
        const own = words(name);
        return group.every(w => own.some(o => near(o, w)));
      }));
      // An exact name wins over parts that only share a word with it.
      const exact = named.filter(p => p.names.some(name => words(name).join(" ") === group.join(" ")));
      const pick = exact.length === 1 ? exact : named;
      if (pick.length !== 1) return null;
      found.push(pick[0].id);
    }
    return [...new Set(found)];
  }
  const label = ids => ids.map(id => parts.find(p => p.id === id).label).join(" and ");
  const hidden = parts.filter(p => p.hidden).map(p => p.id);
  const scene = patch => {
    const next = { ...(state.scene ?? {}), ...patch };
    for (const key of Object.keys(next)) if (next[key] == null || (key === "hidden" && !next[key].length)) delete next[key];
    return Object.keys(next).length ? next : null;
  };
  const view = (patch, say) => ({ edits: [{ op: "set_view", ...patch }], say });

  function parse(list) {
    const s = list.filter(w => !["please", "just", "now", "can", "could", "you", "again"].includes(w)).join(" ");
    let m;
    if (/^(undo|undo (that|it)|go back)$/.test(s)) return state.canUndo ? { undo: 1, say: "Undone." } : { say: "There is nothing to undo." };
    if (/^(reset|start over|put (it|everything) back( together)?|show (me )?(everything|the whole thing|all( the)? parts)|bring everything back)$/.test(s)) return view({ scene: null }, "Everything is back.");
    if (/^(next|next step)$/.test(s) && lesson.steps[state.step + 1]) return view({ step: state.step + 1 }, lesson.steps[state.step + 1].title);
    if (/^(previous|previous step|last step)$/.test(s) && state.step > 0) return view({ step: state.step - 1 }, lesson.steps[state.step - 1].title);
    if ((m = s.match(/^(?:go to |show (?:me )?)?step (\d+)$/)) && lesson.steps[m[1] - 1]) return view({ step: m[1] - 1 }, lesson.steps[m[1] - 1].title);
    if ((m = s.match(/^(?:make it |go |switch to |use )?(dark|light)(?: mode| theme)?$/))) return view({ theme: m[1] }, m[1] === "dark" ? "Dark." : "Light.");
    if (state.canFinish) {
      if (/^(?:make (?:it|everything) |make it look )?(?:like )?(?:bare |shiny |brushed )?(?:silver|silverish|steel|metal|metallic|chrome)$/.test(s)) return view({ scene: scene({ finish: "steel" }) }, "Bare metal.");
      if (/^(?:bring back |use |show )?(?:the )?(?:original|normal) (?:colou?rs|look)$/.test(s)) return view({ scene: scene({ finish: null }) }, "Original colours.");
    }

    // "What if airflow is restricted?", in the ways the lesson says a reader may ask.
    const plain = list => list.filter(w => !filler.has(w) && !["what", "if", "happens", "when", "would", "is", "are", "was", "were", "gets", "get", "got"].includes(w));
    const asked = plain(list);
    const answers = list => asked.length && (list ?? []).find(w => [w.question ?? "", ...w.asks].some(ask => {
      const own = plain(words(ask));
      return own.length === asked.length && asked.every(a => own.some(o => near(o, a))) && own.every(o => asked.some(a => near(o, a)));
    }));
    // "Like I'm 10" and "to a five year old" mean the wording for a child, whichever age it names.
    const child = list => {
      const m = list.join(" ").match(/^(?:explain|say|teach|tell)(?: me)?(?: (?:it|this|that))?(?: (?:to|like|as if))? (?:(?:i am|i m|im) )?(?:an? )?(?:(\d+|five|six|seven|eight|nine|ten|eleven|twelve|thirteen)(?: years? old)?|kid|child)$/);
      return Boolean(m) && !(Number(m[1]) > 13);
    };
    const depth = answers(lesson.depths) || (child(s.split(" ")) && lesson.depths?.find(d => d.asks.some(ask => child(words(ask)))));
    if (depth) return view({ depth: depth.id }, depth.asWritten ? "Back to the lesson as written." : "The same model and numbers, in different words.");
    const pair = answers(lesson.comparisons), whatIf = answers(lesson.whatIfs);
    if (pair) return view({ variant: pair.variant, ...(state.scene ? { scene: scene({ hidden: null, frame: null, camera: null }) } : {}) }, "Side by side, in the same conditions.");
    if (whatIf) {
      const preset = whatIf.variant && (state.variant === lesson.variants[0]?.name || state.whatIf?.rows);
      return view(preset ? { variant: whatIf.variant } : { params: whatIf.set }, "Follow it on the left, from cause to effect.");
    }

    // A control and a value inside its own range.
    for (const c of lesson.controls) {
      const called = c.names ?? [c.label], own = [...called.map(words), words(c.id)];
      if (!Number.isFinite(c.min) || !Number.isFinite(c.max)) continue;
      const hit = (m = s.match(/^(?:set |turn |put |change )?(?:the )?(.+?) (?:to |at |up to |down to )?(\d+(?:\.\d+)?|max|maximum|full|min|minimum)(?: ?(?:%|percent|x|to 1))?$/)) ? [m[1], m[2]]
        : (m = s.match(/^(full|max|maximum|minimum|min) (.+)$/)) ? [m[2], m[1]] : null;
      if (!hit) break;
      const name = hit[0].split(" ");
      if (!own.some(o => name.length <= o.length && name.every(w => o.includes(w))) || (name.length === 1 && lesson.controls.filter(k => (k.names ?? [k.label]).some(n => words(n).includes(name[0]))).length > 1)) continue;
      const value = /^(max|full)/.test(hit[1]) ? c.max : /^min/.test(hit[1]) ? c.min : Number(hit[1].replace("%", ""));
      const steps = (value - c.min) / (c.step || 1);
      if (value < c.min || value > c.max || Math.abs(steps - Math.round(steps)) > 1e-6) return null;
      return view({ params: { [c.id]: value } }, `${called.find(n => name.every(w => words(n).includes(w))) ?? c.label}: ${value}${c.unit ?? ""}.`);
    }

    // "Compare it with a fighter jet"
    if ((m = s.match(/^compare (?:(?:it|this) )?(?:with|to|against) (?:the |an? )?(.+)$/))) {
      const query = m[1].split(" ").filter(w => !["jet", "engine", "one", "version"].includes(w));
      const match = query.length ? lesson.variants.filter(v => query.every(w => words(v.label + " " + v.name).includes(w))) : [];
      if (match.length !== 1 || match[0].name === state.variant) return null;
      const now = lesson.variants.find(v => v.name === state.variant)?.label ?? "Before";
      return { edits: [{ op: "set_baseline", label: now }, { op: "set_view", variant: match[0].name }], say: `${now} → ${match[0].label}.` };
    }

    // Hiding, showing and isolating parts.
    const all = "(?:the )?";
    if ((m = s.match(new RegExp(`^(?:take|pull|lift) ${all}(.+?) (?:off|away|out)$|^(?:take|pull|lift) (?:off|away|out) ${all}(.+)$|^(?:hide|remove|lose|drop|get rid of|without) ${all}(.+)$`)))) {
      const ids = find((m[1] ?? m[2] ?? m[3]).split(" "));
      if (!ids) return null;
      const gone = [...new Set([...hidden, ...ids])];
      if (gone.length >= parts.length) return null;
      if (ids.every(id => hidden.includes(id))) return { say: label(ids) + (ids.length > 1 ? " are" : " is") + " already off." };
      const frame = state.scene?.frame?.filter(id => !gone.includes(id));
      return view({ scene: scene({ hidden: gone, frame: frame?.length ? frame : null }) }, label(ids) + (ids.length > 1 ? " are off." : " is off."));
    }
    if ((m = s.match(new RegExp(`^(?:put|add|bring|turn) ${all}(.+?) (?:back|on|back on|in)$|^(?:put|add|bring) (?:back|on|back on) ${all}(.+)$`)))) {
      const ids = find((m[1] ?? m[2]).split(" "));
      if (!ids) return null;
      return view({ scene: scene({ hidden: hidden.filter(id => !ids.includes(id)), frame: null }) }, label(ids) + (ids.length > 1 ? " are back." : " is back."));
    }
    if ((m = s.match(new RegExp(`^(?:show )?(?:me )?only ${all}(.+)$|^(?:isolate|zoom in on|zoom into|focus on) ${all}(.+)$`)))) {
      const ids = find((m[1] ?? m[2]).split(" "));
      if (!ids) return null;
      const alone = m[1] !== undefined || s.startsWith("isolate");
      const only = ids.length === 1 ? parts.find(p => p.id === ids[0]) : null;
      return view({ scene: scene({ hidden: alone ? parts.map(p => p.id).filter(id => !ids.includes(id)) : hidden.filter(id => !ids.includes(id)), frame: ids, camera: null }) },
        only?.description ? `${only.label}. ${only.description}` : label(ids) + ".");
    }
    return null;
  }

  const list = words(String(text).replace(/&/g, " and "));
  // "Only…" must keep "just the compressor" as a request to isolate it.
  const normal = list[0] === "just" ? ["only", ...list.slice(1)] : list;
  if (!normal.length || normal.length > 16) return null;
  return state.parts && lesson ? parse(normal) : null;
}
