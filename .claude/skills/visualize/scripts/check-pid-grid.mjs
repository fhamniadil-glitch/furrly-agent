import { launch } from "./lib/browser.mjs";
import { referencePid } from "../domains/pid-control/reference.mjs";
import { pathToFileURL } from "node:url";
if (!process.argv[2])
  throw new Error("Usage: node scripts/check-pid-grid.mjs <pid-control.html>");
const browser = await launch({ webgl: true });
try {
  const p = await browser.newPage(),
    errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.setViewport({ width: 1280, height: 800 });
  await p.setOfflineMode(true);
  await p.goto(pathToFileURL(process.argv[2]).href);
  await p.evaluate(() => {
    __studio.setMode("studio");
    __studio.seekStep(1);
  });
  let total = 0,
    fail = 0,
    success = 0;
  for (let kp = 1; kp <= 12; kp++) {
    // One round trip per gain. Read the actual page before consulting the independent solver.
    const rows = await p.evaluate((kp) => {
      const results = [],
        canvas = document.getElementById("studio-canvas");
      for (let ki = 0; ki <= 4; ki += 0.5)
        for (let kd = 0; kd <= 5; kd += 0.5)
          for (let target = 0.5; target <= 1.5; target += 0.25) {
            __studio.setSim({ kp, ki, kd, target });
            __studio.settle(2, 0.05);
            const { sim, telemetry, challenge } = __studio.state();
            const plot = document.querySelector(
              "[data-feedback-plot] text:nth-of-type(2)",
            ).textContent;
            results.push({
              ki,
              kd,
              target,
              sim,
              visual: canvas.__studioVisual(),
              plot,
              passed: challenge.verified,
              tel: Object.fromEntries(
                telemetry.map((t) => [t.id, String(t.value).replace(/\s/g, "")]),
              ),
            });
          }
      return results;
    }, kp);
    for (const r of rows) {
      const n = referencePid(kp, r.ki, r.kd, r.target);
      total++;
      const margin = (0.4 + r.kd) * kp - r.ki;
      const label =
        Math.abs(margin) < 1e-10
          ? "MARGINAL (Routh = 0)"
          : margin < 0
            ? "UNSTABLE (Routh < 0)"
            : n.settlingS == null
              ? "Unsettled within 6 s"
              : "Settles " + n.settlingS.toFixed(2) + " s";
      const plot =
        "Overshoot " +
        n.overshootPct.toFixed(1) +
        "% · Err " +
        n.steadyError.toFixed(3) +
        " · " +
        label;
      const pass =
        n.overshootPct <= 5 &&
        n.steadyError <= 0.02 &&
        n.settlingS != null &&
        n.settlingS <= 5;
      if (pass) success++;
      if (
        pass !== r.passed ||
        plot !== r.plot ||
        r.tel.overshootPct !== n.overshootPct + "%" ||
        r.tel.steadyError !== n.steadyError + "m" ||
        r.tel.settlingS !== (n.settlingS == null ? "Unsettled" : n.settlingS + "s") ||
        ["overshootPct", "steadyError", "settlingS"].some((k) =>
          [r.sim, r.visual].some((s) => s[k] !== n[k]),
        )
      )
        if (++fail <= 2) console.log({ kp, r, n, plot });
    }
    console.log({ kp, total, fail, success });
  }
  if (fail || total !== 5940 || errors.length)
    throw Error(JSON.stringify({ fail, total, errors: errors.slice(0, 3) }));
} finally {
  await browser.close();
}
