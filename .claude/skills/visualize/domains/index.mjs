import { cacheTrace } from "./lru-trace/cases.mjs";
import { fanSplit } from "./turbofan-split/cases.mjs";
import { horizonScale } from "./schwarzschild/cases.mjs";
import { externalGearPair } from "./gear-pair/cases.mjs";
import { pidPlantBenchmarks } from "./pid-control/cases.mjs";

// Explicit allowlist of trusted, independent case generators.
const packs = new Map([
  ["schwarzschild", horizonScale],
  ["lru-trace", cacheTrace],
  ["turbofan-split", fanSplit],
  ["gear-pair", externalGearPair],
  ["pid-control", pidPlantBenchmarks],
]);

export const DOMAIN_IDS = Object.freeze([...packs.keys()]);

export function benchmarkCases(domain) {
  if (!domain || domain === "general") return [];
  if (!packs.has(domain)) throw Error("Unknown benchmark domain " + domain);
  return packs.get(domain)();
}
