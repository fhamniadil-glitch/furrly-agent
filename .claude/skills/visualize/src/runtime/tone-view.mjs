// Plays the note the model describes, so a lesson about sound can be heard. The
// spec names the values that hold its pitch and its level. A change is heard for
// a moment, never as a drone, and it drops under the voice while someone speaks.
const FADE = 0.05, AFTER_CHANGE = 0.9, LOUDEST = 0.2;

// Quiet and loud are drawn closer together than in life, so a laptop can play
// both. Nothing at or below 0 dB is played, since nobody could hear it.
export const toneLevel = db => db > 0 ? Math.min(LOUDEST, LOUDEST * 10 ** ((db - 90) / 60)) : 0;

function installTone({ hz, db }, studio) {
  let context = null, osc = null, gain = null, until = 0, timer = 0, last = null;
  const read = () => { const { sim, params } = studio.state(), at = id => Number(sim?.[id] ?? params[id]); return { hz: at(hz), db: at(db) }; };

  function silence() {
    clearTimeout(timer);
    until = 0;
    if (!osc) return;
    const o = osc;
    osc = null;
    gain.gain.setTargetAtTime(0, context.currentTime, FADE);
    o.stop(context.currentTime + FADE * 6);
  }
  function tune() {
    const now = read(), level = studio.state().soundOn && Number.isFinite(now.hz) ? toneLevel(now.db) * (studio.speech?.active ? 0.4 : 1) : 0;
    osc.frequency.setTargetAtTime(now.hz, context.currentTime, 0.03);
    gain.gain.setTargetAtTime(level, context.currentTime, FADE);
  }
  async function play(seconds = AFTER_CHANGE) {
    const { soundOn } = studio.state(), Context = globalThis.AudioContext ?? globalThis.webkitAudioContext;
    if (!soundOn || !Context) return;
    until = performance.now() + seconds * 1000;
    context ??= new Context();
    // Browsers hold sound back until the reader has clicked something.
    if (context.state !== "running") { await Promise.race([context.resume(), new Promise(r => setTimeout(r, 300))]); if (context.state !== "running") { until = 0; return; } }
    if (!until) return;
    if (!osc) {
      osc = context.createOscillator();
      gain = context.createGain();
      gain.gain.value = 0;
      osc.frequency.value = read().hz;
      osc.connect(gain).connect(context.destination);
      osc.start();
    }
    tune();
    clearTimeout(timer);
    (function hold() {
      const left = until - performance.now();
      if (left <= 0) return silence();
      tune();
      timer = setTimeout(hold, Math.min(left, 60));
    })();
  }

  studio.tone = { play, stop: silence, get now() { return osc && { ...read(), level: gain.gain.value }; } };
  (function watch() {
    const now = read(), key = now.hz + " " + now.db;
    if (last !== null && key !== last) play();
    last = key;
    if (osc && !studio.state().soundOn) silence();
    requestAnimationFrame(watch);
  })();
}

if (typeof STUDIO_CONFIG === "object" && globalThis.__studio && STUDIO_CONFIG.tone) installTone(STUDIO_CONFIG.tone, globalThis.__studio);
