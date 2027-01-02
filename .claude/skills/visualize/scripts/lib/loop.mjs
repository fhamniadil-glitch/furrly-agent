// Card loops: a few seconds of a lesson's own model, running live, cut like its preview and joined
// end-to-start so it plays forever without a seam. Used by scripts/render-loops.mjs (curated
// lessons) and scripts/publish.mjs (community lessons).
//
// A 3D lesson is filmed while the camera sways a few degrees left and right (a held drag, one sway
// per loop), so even a machine that is still at rest reads as an object in space. The last
// `fade` seconds are cross-faded into the first, so whatever the machine itself is doing (a fan,
// a flame, a pulse along a thread) carries across the join.
//
// The loop's paper is lifted to pure white, and the site lays it on the page with
// mix-blend-mode: multiply. White × paper is exactly the page's paper in every browser, where a
// video's own paper would land a level or two off and show as a box; colours darker than the paper
// come back as they were drawn.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

export const LOOP = { w: 760, h: 460, seconds: 6, fade: 0.8, fps: 30, maxBytes: 4 * 1024 * 1024 };
export const PAPER = [246, 245, 240];

/** Hides the lesson's own chrome and paints the page paper, the same as the site's inline preview. */
const QUIET = `.sd-top,.sd-right,.sd-telemetry,.sd-steps,.sd-subtitle-wrap,.sd-dock,.sd-hint,.sd-challenge,.sd-brand,.sd-utils,.sd-tune,.sd-variants,.sd-callouts,#sd-callout-svg{display:none!important}html,body{background:#f6f5f0!important}`;

export function hasFfmpeg() {
  try { execFileSync("ffmpeg", ["-version"], { stdio: "ignore" }); return true; } catch { return false; }
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** The box that holds everything drawn, over every frame given: [x0, y0, x1, y1], or null. */
// Image work happens in a blank scratch page. It is opened before the lesson's page: a page opened
// after the lesson's sends the lesson to the background, and Chrome then films it at half size.
function drawnBox(scratch, shots, bg) {
  return scratch.evaluate(async (list, bg) => {
      let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
      for (const b64 of list) {
        const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode();
        const W = img.naturalWidth, H = img.naturalHeight;
        const c = new OffscreenCanvas(W, H), g = c.getContext("2d"); g.drawImage(img, 0, 0);
        const px = g.getImageData(0, 0, W, H).data;
        for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) {
          const o = (y * W + x) * 4;
          if (Math.hypot(px[o] - bg[0], px[o + 1] - bg[1], px[o + 2] - bg[2]) > 20) { // the faint floor ring and soft shadows don't count
            if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
          }
        }
      }
      return x1 < 0 ? null : [x0, y0, x1, y1];
  }, shots, bg);
}

/**
 * The loop's first frame as a WebP, decoded by Chrome itself so it matches the video to the level.
 * Chromium builds without H.264 fall back to ffmpeg's decode of the frame (`png`).
 */
async function posterOf(scratch, mp4, png) {
  const b64 = await scratch.evaluate(async (video, still) => {
    const c = document.createElement("canvas"), g = c.getContext("2d");
    try {
      const v = document.createElement("video"); v.muted = true; v.src = `data:video/mp4;base64,${video}`;
      await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = rej; });
      const late = new Promise((_, rej) => setTimeout(() => rej(new Error("no frame")), 8000));
      await Promise.race([v.play().then(() => new Promise((res) => v.requestVideoFrameCallback(res))), late]); v.pause(); v.currentTime = 0;
      await Promise.race([new Promise((res) => { v.onseeked = res; }), late]);
      c.width = v.videoWidth; c.height = v.videoHeight; g.drawImage(v, 0, 0);
    } catch {
      const img = new Image(); img.src = `data:image/png;base64,${still}`; await img.decode();
      c.width = img.naturalWidth; c.height = img.naturalHeight; g.drawImage(img, 0, 0);
    }
    return c.toDataURL("image/webp", 0.88).split(",")[1];
  }, readFileSync(mp4).toString("base64"), readFileSync(png).toString("base64"));
  return Buffer.from(b64, "base64");
}

/**
 * The backdrop's tone along the crop's edge, per channel. Most lessons show the page's paper, but
 * some paint their own: a 2D lesson a radial wash a little darker at the rim (take a low
 * percentile, `q` 0.03, so a sparse dot grid doesn't count), an older 3D lesson a flat grey (take
 * the median, `q` 0.5, so a shadow running off the edge doesn't count).
 */
function edgeTone(scratch, shot, c, q) {
  return scratch.evaluate(async (b64, c, q) => {
    const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode();
    const cv = new OffscreenCanvas(img.naturalWidth, img.naturalHeight), g = cv.getContext("2d"); g.drawImage(img, 0, 0);
    const px = g.getImageData(c.x, c.y, c.w, c.h).data, ch = [[], [], []];
    const take = (x, y) => { const o = (y * c.w + x) * 4; for (let k = 0; k < 3; k++) ch[k].push(px[o + k]); };
    for (let x = 0; x < c.w; x += 2) { take(x, 2); take(x, c.h - 3); }
    for (let y = 0; y < c.h; y += 2) { take(2, y); take(c.w - 3, y); }
    return ch.map((v) => v.sort((a, b) => a - b)[Math.floor(v.length * q)]);
  }, shot, c, q);
}

/** A crop of the viewport with the output's aspect, centred on the box with a margin. */
function cropFor(box, vw, vh, w, h) {
  const pad = 0.07 * Math.max(box[2] - box[0], box[3] - box[1]);
  let cw = box[2] - box[0] + 2 * pad, ch = box[3] - box[1] + 2 * pad;
  if (cw / ch > w / h) ch = cw * h / w; else cw = ch * w / h;
  if (cw > vw) { cw = vw; ch = cw * h / w; }
  if (ch > vh) { ch = vh; cw = ch * w / h; }
  const cx = (box[0] + box[2]) / 2, cy = (box[1] + box[3]) / 2;
  const x = Math.min(Math.max(0, cx - cw / 2), vw - cw), y = Math.min(Math.max(0, cy - ch / 2), vh - ch);
  const even = (n) => Math.max(2, Math.round(n / 2) * 2);
  return { x: Math.round(x), y: Math.round(y), w: even(cw), h: even(ch) };
}

/**
 * Films one lesson and writes an H.264 loop (`mp4`) and its first frame (`poster`, WebP).
 * Options:
 *   stage    "3d" sways the camera; "2d" holds still
 *   step     the step to film (default 0, the lesson's opening view)
 *   viewport [w, h] of the page while filming (default 1520 × 920)
 *   size     [w, h] of the output (default 760 × 460)
 *   whole    film the whole page with its own controls instead of the model alone
 *   captions show the captions while filming (only with whole)
 * Returns { bytes, crop }.
 */
export async function renderLoop(browser, url, { mp4, poster, stage = "3d", step = 0, viewport = [1520, 920], size = [LOOP.w, LOOP.h], whole = false, captions = false, seconds = LOOP.seconds, fade = LOOP.fade, crf = 27 } = {}) {
  const [VW, VH] = viewport, [W, H] = size;
  const scratch = await browser.newPage();
  const page = await browser.newPage();
  const tmp = mkdtempSync(join(tmpdir(), "visualize-loop-"));
  let swaying = false;
  try {
    await page.setViewport({ width: VW, height: VH, deviceScaleFactor: 1 });
    await page.goto(url, { waitUntil: "load" });
    await page.waitForFunction(() => window.__studio?.steps?.length > 0, { timeout: 30000 });
    if (!whole) await page.addStyleTag({ content: QUIET });
    if (step) await page.evaluate((k) => window.__studio.seekStep(k), step);
    if (whole && captions) await page.evaluate(() => { const b = document.getElementById("sd-subtitle"); if (b?.dataset.collapsed === "true") b.click(); });
    await wait(2200); // the camera settles on the step

    // the sway: a held left-drag from an empty corner, its x driven by the wall clock, so it repeats exactly every `seconds`
    const sway = stage === "3d";
    const period = seconds * 1000, amp = Math.round(VH * 0.022), x0 = Math.round(VW * 0.04), y0 = Math.round(VH * 0.5);
    let t0 = 0, busy = false, timer = null;
    if (sway) {
      await page.mouse.move(x0, y0);
      await page.mouse.down();
      swaying = true;
      t0 = Date.now();
      timer = setInterval(() => {
        if (busy) return;
        busy = true;
        const x = x0 + amp * Math.sin((2 * Math.PI * (Date.now() - t0)) / period);
        page.mouse.move(x, y0).catch(() => {}).finally(() => { busy = false; });
      }, 16);
    }

    // where the model is drawn, across one full sway
    let crop = { x: 0, y: 0, w: VW, h: VH }, white = null;
    if (!whole) {
      const shots = [];
      for (let i = 0; i < 6; i++) { shots.push(Buffer.from(await page.screenshot({ type: "png" })).toString("base64")); await wait(period / 6 - 150); }
      const bg = await edgeTone(scratch, shots[0], { x: 0, y: 0, w: VW, h: VH }, 0.5);
      const box = await drawnBox(scratch, shots, bg);
      if (!box) throw new Error("the lesson drew nothing to film");
      crop = cropFor(box, VW, VH, W, H);
      // the white point: the backdrop, a few levels under it so JPEG and chroma noise still clips to white
      white = (await edgeTone(scratch, shots.at(-1), crop, stage === "2d" ? 0.03 : 0.5)).map((v) => Math.max(200, v) - 6);
    } else if (sway) await wait(period);

    // film: the page's own compositor frames, timestamped, from a whole number of sways in
    const cdp = await page.createCDPSession();
    const frames = [];
    cdp.on("Page.screencastFrame", (f) => {
      frames.push({ t: f.metadata.timestamp, data: f.data });
      cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
    });
    if (sway) { const into = (Date.now() - t0) % period; await wait(period - into); }
    await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: VW, maxHeight: VH, everyNthFrame: 1 });
    await wait((seconds + fade + 0.6) * 1000);
    await cdp.send("Page.stopScreencast");
    if (timer) clearInterval(timer);
    if (frames.length < (seconds + fade) * 12) throw new Error(`only ${frames.length} frames came back; the browser is too slow to film this lesson`);

    // frames → a constant-rate clip: each frame lasts until the next one arrived
    const list = [];
    frames.forEach((f, i) => {
      const file = join(tmp, `f${String(i).padStart(5, "0")}.jpg`);
      writeFileSync(file, Buffer.from(f.data, "base64"));
      const next = frames[i + 1]?.t ?? f.t + 1 / LOOP.fps;
      list.push(`file '${file}'`, `duration ${Math.max(0.001, next - f.t).toFixed(5)}`);
    });
    list.push(`file '${join(tmp, `f${String(frames.length - 1).padStart(5, "0")}.jpg`)}'`);
    writeFileSync(join(tmp, "frames.txt"), list.join("\n"));

    // trim from the first frame, cut, scale, then fade the last `fade` seconds into the first
    const L = seconds, X = fade;
    const graph = [
      `[0:v]scale=${VW}:${VH},fps=${LOOP.fps},trim=start=0:duration=${L + X},setpts=PTS-STARTPTS,crop=${crop.w}:${crop.h}:${crop.x}:${crop.y},scale=${W}:${H}:flags=lanczos,setsar=1,${whole ? "" : `format=gbrp,colorlevels=rimax=${(white[0] / 255).toFixed(4)}:gimax=${(white[1] / 255).toFixed(4)}:bimax=${(white[2] / 255).toFixed(4)},`}format=yuv444p,split=3[a][b][c]`,
      `[a]trim=0:${X},setpts=PTS-STARTPTS[head]`,
      `[b]trim=${X}:${L},setpts=PTS-STARTPTS[body]`,
      `[c]trim=${L}:${L + X},setpts=PTS-STARTPTS[tail]`,
      `[tail][head]blend=all_expr='A*(1-T/${X})+B*(T/${X})'[mix]`,
      `[mix][body]concat=n=2:v=1,scale=out_color_matrix=bt601:out_range=tv,format=yuv420p[out]`,
    ].join(";");
    mkdirSync(dirname(mp4), { recursive: true });
    execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", join(tmp, "frames.txt"), "-filter_complex", graph, "-map", "[out]",
      "-c:v", "libx264", "-preset", "slow", "-crf", String(crf), "-profile:v", "high", "-tune", "animation",
      // BT.601: Chrome decodes its white as 255, 255, 255 (a BT.709 tag comes back as 253, 255, 255)
      "-color_primaries", "smpte170m", "-color_trc", "smpte170m", "-colorspace", "smpte170m", "-color_range", "tv",
      "-movflags", "+faststart", "-an", mp4]);
    if (poster) {
      await page.close(); // the scratch page comes to the front; a background tab never paints a video frame
      mkdirSync(dirname(poster), { recursive: true });
      const first = join(tmp, "first.png");
      execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-i", mp4, "-frames:v", "1", first]);
      writeFileSync(poster, await posterOf(scratch, mp4, first));
    }
    return { bytes: statSync(mp4).size, crop, white };
  } finally {
    if (swaying) await page.mouse.up().catch(() => {});
    await page.close().catch(() => {});
    await scratch.close().catch(() => {});
    rmSync(tmp, { recursive: true, force: true });
  }
}
