import { createEditorialStage } from "../../src/studio/engine-c.ts";
import { withShortKeys } from "../../src/studio/short-keys.ts";

export function createCacheStage(canvas, options) {
  return withShortKeys(createEditorialStage(canvas, options), options.cameraPresets, {
    heading: "RECENCY",
    direction: "MRU → LRU",
  });
}
