// Says the lesson aloud and keeps the model in step with the words. Clips are
// looked up by the sentence on screen. With no clip, or no sound, the same
// clock runs at reading speed, so the picture still follows.
import { placeCues, reached, sentences } from "../contracts/speech.mjs";

const RAMP_MS = 1500;

function installSpeech(config, studio) {
  const recorded = config.voice?.lines ?? {};
  const caption = document.getElementById("sd-subtitle-text");
  let run = null;

  function finish(r, completed) {
    if (run !== r) return;
    run = null;
    cancelAnimationFrame(r.frame);
    clearTimeout(r.timer);
    if (r.audio) { r.audio.onended = r.audio.onerror = null; r.audio.pause(); }
    r.ended?.();
    if (completed) r.done?.();
  }
  const stop = () => { if (run) finish(run, false); };

  // Say these texts in order. at(part, character) follows the voice.
  function say(texts, { at, ended, done, clips } = {}) {
    stop();
    const known = clips ? { ...recorded, ...clips } : recorded;
    const line = (text, part) => {
      let from = 0;
      return sentences(text).map(s => {
        const start = text.indexOf(s, from);
        from = start + s.length;
        const clip = Object.hasOwn(known, s) ? known[s] : null;
        return { s, part, start, clip, seconds: clip?.duration ?? Math.max(1.4, s.length / 15) };
      });
    };
    const queue = texts.flatMap(line);
    const total = queue.reduce((sum, q) => sum + q.seconds, 0) || 1;
    const r = run = { queue, i: -1, before: 0, ended, done, total };
    const element = q => {
      if (!q?.clip) return null;
      const audio = new Audio(`data:${q.clip.type};base64,${q.clip.audio}`);
      audio.preload = "auto";
      return audio;
    };
    const clock = () => r.audio ? r.audio.currentTime : (performance.now() - r.since) / 1000;
    const follow = () => {
      if (run !== r) return;
      const q = r.queue[r.i], t = Math.min(q.seconds, clock());
      r.seconds = r.before + t;
      at?.(q.part, q.start + reached(q.s, (t - 0.08) / Math.max(q.seconds / 3, q.seconds - 0.6)));
      r.frame = requestAnimationFrame(follow);
    };
    const next = again => {
      if (run !== r) return;
      clearTimeout(r.timer);
      const was = r.queue[r.i];
      if (was && again !== true) { r.before += was.seconds; at?.(was.part, was.start + was.s.length); }
      if (run !== r) return;
      const q = r.queue[++r.i];
      if (!q) return finish(r, true);
      const audio = r.audio = r.ready ?? element(q);
      r.ready = element(r.queue[r.i + 1]);
      r.since = performance.now();
      const silent = () => {
        if (run !== r || r.audio !== audio) return;
        r.audio = null;
        r.since = performance.now();
        r.timer = setTimeout(() => next(), q.seconds * 1000);
      };
      if (!audio) return silent();
      audio.muted = !studio.state().soundOn;
      audio.onended = () => next();
      audio.onerror = silent;
      audio.play()?.catch(silent);
    };
    // The model changed while it was being talked about. Never finish a sentence that no longer holds.
    r.revise = now => {
      const part = r.queue[r.i]?.part ?? 0, first = now.findIndex((text, p) => p >= part && text !== texts[p]);
      if (run !== r || first < 0) return;
      const spoken = first === part;
      r.queue = [...r.queue.filter(q => q.part < first), ...now.flatMap((text, p) => p < first ? [] : line(text, p))];
      texts = now;
      r.ready = null;
      if (!spoken) return;
      if (r.audio) { r.audio.onended = r.audio.onerror = null; r.audio.pause(); }
      r.i = r.queue.findIndex(q => q.part === first) - 1;
      next(true);
    };
    next();
    if (run === r) r.frame = requestAnimationFrame(follow);
    return r;
  }

  // Move controls to their new values over a moment, one slider stop at a time.
  function glide(target, moved, frames) {
    const from = studio.state().params, began = performance.now();
    let frame = 0;
    for (const id of Object.keys(target)) if (!moved.has(id)) moved.set(id, { first: from[id], last: from[id] });
    const move = () => {
      frames.delete(frame);
      const k = Math.min(1, (performance.now() - began) / RAMP_MS), eased = k * k * (3 - 2 * k), patch = {};
      for (const [id, to] of Object.entries(target)) {
        const own = moved.get(id), c = config.controls.find(x => x.id === id);
        // The reader took this control. Leave it with them.
        if (!own || studio.state().params[id] !== own.last) { moved.delete(id); continue; }
        const value = k === 1 ? to : Number((c.min + Math.round((from[id] + (to - from[id]) * eased - c.min) / c.step) * c.step).toFixed(6));
        if (value !== own.last) patch[id] = own.last = value;
      }
      if (Object.keys(patch).length) studio.setSim(patch);
      if (k < 1) frames.add(frame = requestAnimationFrame(move));
    };
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) { for (const [id, to] of Object.entries(target)) moved.get(id).last = to; studio.setSim(target); }
    else move();
  }

  // The step's narration. Returns what the player needs to treat it like one audio clip.
  function step(index, done) {
    const spoken = caption.textContent, moved = new Map(), frames = new Set();
    const cues = placeCues(spoken, (studio.causes?.words() ?? globalThis.STUDIO_SPEC)?.steps[index]?.cues ?? []);
    speech.narrating = true;
    studio.setReading?.(true);
    document.body.toggleAttribute("data-narrating", true);
    const r = say([spoken], {
      at: (_, character) => {
        while (cues.length && character >= cues[0].at) {
          const cue = cues.shift();
          if (cue.part) studio.setFocusEntity(cue.part);
          else if (cue.hear) studio.tone?.play(2.2);
          else glide(cue.set, moved, frames);
        }
      },
      ended: () => {
        speech.narrating = false;
        document.body.removeAttribute("data-narrating");
        frames.forEach(cancelAnimationFrame);
        studio.setReading?.(false);
        studio.setFocusEntity(studio.session?.get().view.focusEntity ?? null);
        // Put back what the narration moved, unless the reader has moved it since.
        const { params } = studio.state(), back = Object.fromEntries([...moved].filter(([id, m]) => params[id] === m.last && m.first !== m.last).map(([id, m]) => [id, m.first]));
        if (Object.keys(back).length) studio.setSim(back);
        studio.refreshCaption();
      },
      done,
    });
    return { get currentTime() { return r.seconds ?? 0; }, set currentTime(_) {}, duration: r.total, pause: stop, get muted() { return !studio.state().soundOn; }, set muted(on) { mute(on); } };
  }
  function mute(on) { if (run?.audio) run.audio.muted = on; }

  const speech = studio.speech = {
    say, step, stop, mute, narrating: false,
    revise: texts => run?.revise(texts),
    get active() { return Boolean(run); },
    get now() { return run && { text: run.queue[run.i]?.s ?? null, recorded: Boolean(run.audio), share: run.queue[run.i] ? Math.max(0, (run.seconds ?? 0) - run.before) / run.queue[run.i].seconds : 0 }; },
    // Whether the reader will hear anything.
    get audible() { return Boolean(config.voice?.lines) && studio.state().soundOn; },
  };
}

if (typeof STUDIO_CONFIG === "object" && globalThis.__studio) installSpeech(STUDIO_CONFIG, globalThis.__studio);
