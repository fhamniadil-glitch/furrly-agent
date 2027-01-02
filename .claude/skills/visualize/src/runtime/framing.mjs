// A projection offset keeps the authored camera, lighting, user zoom and
// geometry intact. Measure the unshifted pose, never a previous correction.
export function planFrame(w, h, bounds, anchors = [], challenge = null, reserve = 162, guide = null, reading = false, ceiling = 92) {
  const natural = { scale: 1, x: 0, y: 0 };
  if (!w || !h) return natural;
  const short = w >= 560 && w > h && h <= 500;
  const expansion = short ? h / Math.max(h - 110, h / 1.5) : 1.35 * h / w;
  if (expansion > 1) return { scale: 1 / expansion, x: 0, y: short ? -16 : 0 };
  if (w < 960 || h <= 500 || !bounds) return natural;
  const { left, right, top, bottom } = bounds;
  if (![left, right, top, bottom].every(Number.isFinite) || right <= left || bottom <= top) return natural;

  // A guided lesson recenters the model vertically, so reserve the challenge
  // column even when the original projection clears it.
  const y0 = guide ? guide.top + 4 : ceiling;
  const y1 = h - Math.min(reserve, 0.32 * h);
  const x0 = challenge && challenge.right > 0 && (guide || (top < challenge.bottom && bottom > challenge.top))
    ? Math.min(w * 0.3, challenge.right + 14) : 18;
  const x1 = guide ? guide.left - 14 : w - 18;
  if (guide) {
    // Leave a row above the model for labels and keep the plot unobstructed.
    const start = y0 + 38;
    const end = Math.min(y1, guide.plotTop - 10);
    const scale = Math.min(1, (x1 - x0) / (right - left), (end - start) / (bottom - top));
    return {
      scale,
      x: (x0 + x1 - w - (left + right - w) * scale) / 2,
      y: (start + end - h - (top + bottom - h) * scale) / 2,
    };
  }
  const points = anchors.filter(p => p?.visible && Number.isFinite(p.x) && Number.isFinite(p.y));
  const detail = (right - left) > 1.32 * w || (bottom - top) > 1.28 * h;
  // A cutaway can be many times the size of the viewport. Keep these close
  // shots at full magnification and protect just their named, visible parts.
  if (detail && !points.length) return natural;
  const scale = detail ? 1 : Math.max(0.80, Math.min(1, (x1 - x0) / (right - left), (y1 - y0) / (bottom - top)));
  function offset(start, end, length, min, max, focus, keepStart = false) {
    const project = value => length / 2 + (value - length / 2) * scale;
    let low = min - project(start);
    let high = max - project(end);
    if (detail) low = high = 0;
    // Make only the smallest correction needed. If the overview cannot
    // fit at the minimum scale, balance the remaining crop between edges.
    // Bare text on the left has no backing, so there the crop goes to the far edge.
    let move = low > high ? (keepStart ? low : (low + high) / 2) : Math.max(low, Math.min(0, high));
    if (focus.length) {
      const a = min + 12 - project(Math.min(...focus));
      const b = max - 12 - project(Math.max(...focus));
      if (a <= b) move = Math.max(a, Math.min(move, b));
    }
    return Math.round(Math.max(-0.12 * length, Math.min(move, (keepStart ? 0.2 : 0.12) * length)));
  }
  return {
    scale,
    x: offset(left, right, w, x0, x1, points.map(p => p.x), reading),
    y: offset(top, bottom, h, y0, y1, points.map(p => p.y)),
  };
}

export function installFraming(studio, plan) {
  const canvas = document.getElementById("studio-canvas");
  const stage = canvas.__studioStage;
  const camera = stage?.camera;
  if (!camera?.setViewOffset || camera.view?.enabled) return;
  const challenge = document.getElementById("sd-challenge");
  let frame = { scale: 1, x: 0, y: 0 };
  let target = frame;
  let step = studio.currentStep;
  let manual = false;
  let elapsed = 0;
  let sample = 0;
  let w, h;
  let reserve;
  const caption = document.getElementById("sd-subtitle-text");
  function bottomReserve() {
    if (!caption?.textContent) return 162;
    // Measure the narrower of the two caption layouts even if CC is off.
    // This includes variant narration and the font used by this export.
    const probe = document.createElement("span");
    probe.className = "sd-caption-measure";
    probe.setAttribute("aria-hidden", "true");
    probe.textContent = caption.textContent;
    document.body.append(probe);
    const height = probe.offsetHeight;
    probe.remove();
    return Math.max(162, 72 + 26 + height + 8);
  }
  function apply() {
    const { scale, x, y } = frame;
    if (scale === 1 && !x && !y) {
      if (camera.view?.enabled) camera.clearViewOffset();
      return;
    }
    const width = w / scale, height = h / scale;
    camera.setViewOffset(w, h, (w - width) / 2 - x / scale, (h - height) / 2 - y / scale, width, height);
  }
  function restart() {
    manual = false;
    sample = elapsed = 0;
    step = studio.currentStep;
  }
  function resize() {
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    if (!w || !h) return;
    frame = target = plan(w, h);
    apply();
    if (!manual) restart();
  }
  function measure() {
    if (camera.view?.enabled) camera.clearViewOffset();
    const current = studio.steps[step];
    const anchors = (current?.callouts ?? []).slice(0, 2).map(item => stage.projectAnchor?.(item.target));
    if (sample === 0 || sample === 2) reserve = bottomReserve();
    const text = studio.causes?.rect(), bounds = stage.getSubjectBounds();
    // The depth buttons hang below the title, so a model that reaches under them starts lower.
    const dial = document.querySelector(".sd-depth")?.getBoundingClientRect();
    const ceiling = dial?.width && bounds?.left < dial.right ? dial.bottom + 8 : 92;
    target = plan(w, h, bounds, anchors, text ?? (current?.tryOut && challenge?.getBoundingClientRect()), reserve, studio.learning?.layout(), Boolean(text), ceiling);
  }
  window.addEventListener("resize", resize);
  resize();
  if (!stage.getSubjectBounds || !stage.render) return;
  document.getElementById("sd-reset-btn")?.addEventListener("click", restart);
  stage.reframe = restart;
  stage.controls?.addEventListener("start", () => { manual = true; });

  // Advance on the stage clock, including skipped-draw QA frames. Limit
  // mesh traversal to a few samples during an authored camera/reveal glide.
  // Animated parts and the learner's own orbit must never cause lens drift.
  const render = stage.render.bind(stage);
  const times = [0, 0.28, 0.68, 1.12];
  stage.render = dt => {
    if (step !== studio.currentStep) restart();
    if (!manual && w >= 960 && h > 500 && 1.35 * h <= w) {
      const seconds = Number.isFinite(dt) ? Math.min(0.1, Math.max(0, dt)) : 0.016;
      elapsed += seconds;
      const measuring = elapsed >= times[sample];
      if (measuring) {
        measure();
        sample++;
        if (sample === 1 && frame.scale === 1 && !frame.x && !frame.y) frame = target;
      }
      if (frame !== target) {
        const k = 1 - Math.exp(-seconds * 12);
        const blend = key => frame[key] + (target[key] - frame[key]) * k;
        frame = { x: blend("x"), y: blend("y"), scale: blend("scale") };
        if (Math.max(Math.abs(target.x - frame.x), Math.abs(target.y - frame.y),
          Math.abs(target.scale - frame.scale) * w) < 0.25) frame = target;
        apply();
      } else if (measuring) apply();
    }
    return render(dt);
  };
}
