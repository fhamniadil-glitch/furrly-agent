import assert from "node:assert/strict";
import { test } from "node:test";
import { logicalToViewport } from "./motion.ts";
import { shortKeyLayout } from "./short-keys.ts";

const logical = { width: 1120, height: 640 };
const camera = { x: 560, y: 312, zoom: 1 };

test("the key layout leaves an authored desktop composition alone", () => {
  for (const view of [{ width: 1440, height: 900 }, { width: 1200, height: 768 },
    { width: 1100, height: 760 }, { width: 960, height: 720 }]) {
    assert.equal(shortKeyLayout(view, logical, camera, true, true, false), null);
  }
});

test("the strip clears the rail across cameras, panel states and both layout boundaries", () => {
  const views = [[320, 480], [375, 540], [320, 568], [360, 640], [390, 844],
    [430, 600], [480, 320], [540, 540], [560, 320], [568, 300], [600, 540],
    [700, 501], [700, 700], [720, 354], [740, 355], [844, 390], [900, 500],
    [720, 540], [768, 1024], [900, 590], [950, 768], [959, 820]] as const;
  for (const [width, height] of views) {
    const view = { width, height };
    for (const [y, zoom] of [[244, 1.08], [344, 1.04], [312, .98]] as const) {
      const cam = { ...camera, y, zoom };
      const at = (row: number) => logicalToViewport({ x: 0, y: row }, cam, view, logical).y;
      for (const top of [true, false]) for (const tune of [true, false]) for (const cc of [true, false]) {
        const layout = shortKeyLayout(view, logical, cam, top, tune, cc);
        const label = JSON.stringify({ view, cam, top, tune, cc });
        assert.ok(layout, label);
        const { strip, rail, pointFromAbove } = layout;
        const landscape = width > height && height <= 500;
        assert.ok(at(strip.y) >= (landscape ? 78 : 150), label);
        assert.ok(at(strip.y + strip.itemH) + 5 <= at(rail.y), label);
        assert.ok(at(rail.y + rail.slotH) <= height - 110, label);
        assert.equal(pointFromAbove, landscape && !top && tune, label);
      }
    }
  }
});
