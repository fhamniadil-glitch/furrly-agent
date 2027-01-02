import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { authenticate } from "./attestation.mjs";

import { benchmarkCases } from "../../domains/index.mjs";
export { benchmarkCases };

export function packRecord(domain) {
  const cases = benchmarkCases(domain);
  if (!cases.length) throw Error("A registered benchmark is required");
  const digest = createHash("sha256").update(JSON.stringify(cases)).digest("hex");
  return {type:"visualize-benchmark-v1",domain,digest};
}
export function benchmarkStatus(domain) {
  if (!domain || domain === "general") return null;
  const record = packRecord(domain);
  const path = new URL("../../trust/"+domain+".json",import.meta.url);
  if (!existsSync(path)) return {...record, endorsed:false};
  const saved = JSON.parse(readFileSync(path,"utf8"));
  if (saved.type!==record.type || saved.digest!==record.digest || saved.domain!==domain) throw Error("Stale benchmark approval");
  return {...record,endorsed:authenticate(saved,domain,undefined,undefined,["maintainer"]).authenticated};
}
// Serialized into the browser with cases generated above.
export function runBenchmarks(cases,variants,model=simModel) {
  let count = 0;
  for (const variant of variants) for (const {params,expected} of cases) {
    const result = model({...variant.defaults,...params},variant.name,0);
    for (const [field,want] of Object.entries(expected)) {
      if (JSON.stringify(result[field]) !== JSON.stringify(want)) {
        throw Error("Benchmark mismatch "+field+" for "+JSON.stringify(params)+" expected "+JSON.stringify(want)+" received "+JSON.stringify(result[field]));
      }
    }
    count++;
  }
  return count;
}
