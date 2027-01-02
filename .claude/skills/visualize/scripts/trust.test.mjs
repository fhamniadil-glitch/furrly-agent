import {test} from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync} from "node:crypto";
import {authenticate, attest} from "./lib/attestation.mjs";
import {verifyMeaning} from "./lib/meaning.mjs";
import {benchmarkCases,runBenchmarks,packRecord} from "./lib/benchmarks.mjs";
import {simModel} from "../examples/lru-studio/model.mjs";
import {receipt,usageEvents,combineRuns} from "./studio-usage.mjs";

test("signatures bind the complete review, domain, role and registration period",()=>{
  const keys = [0,1].map(()=>generateKeyPairSync("ed25519"));
  const roles=["conceptual","visual"], domain="lru-trace";
  const owners=keys.map((pair,i)=>({id:"reviewer"+i,roles,domains:[domain],validFrom:"2025-01-01",expires:"2028-01-01",publicKey:pair.publicKey.export({type:"spki",format:"pem"})}));
  const record={conceptual:{reason:"checked"},htmlSha256:"test",signatures:[]};
  const verify = (r=record,rs=owners) => authenticate(r,domain,rs,"2026-12-01T00:00:00Z");
  const sign=(i,k=i)=>attest(record,roles[i],domain,keys[k].privateKey,"2026-01-01T00:00:00Z");
  record.signatures.push(sign(0));
  assert.equal(verify().authenticated,false);
  record.signatures.push(sign(1,0));
  assert.throws(()=>verify(),/Distinct/);
  record.signatures[1]=sign(1);
  assert.equal(verify().authenticated,true);
  assert.throws(()=>verify({...record,conceptual:{reason:"edited"}}),/Invalid signature/);
  assert.throws(()=>verify({...record,htmlSha256:"other"}),/Invalid signature/);
  for (const change of [{revoked:true},{roles:["visual"]},{domains:["other"]},{expires:"2026-04-01"},{id:owners[1].id}]) {
    assert.throws(()=>verify(record,[{...owners[0],...change},owners[1]]));
  }
  const pack=packRecord(domain);
  pack.signatures=[attest(pack,"maintainer",domain,keys[0].privateKey,"2026-01-01T00:00:00Z")];
  assert.ok(authenticate(pack,domain,[{...owners[0],roles:["maintainer"]}],"2026-12-01",["maintainer"]).authenticated);
});

test("meaning checks reject a merely related quote, a copied excerpt and a one-sided dispute",()=>{
  const c={kind:"sourced",id:"example",sources:["a"],passages:{a:"A narrowly scoped passage"}};
  const e={claims:[c]}, a={scope:"A particular experiment in a vacuum",context:"Only the airless case applies",challenge:"The claim would fail with drag",relation:"limited"};
  const checks={"example/a":a};
  assert.throws(()=>verifyMeaning(e,checks),/Insufficient/);
  a.relation="supports";
  verifyMeaning(e,checks);
  assert.throws(()=>verifyMeaning(e,{"example/a":{...a,context:c.passages.a}}),/context/);
  c.kind="disputed";
  c.sources.push("b");
  c.passages.b="Another document under different conditions";
  checks["example/b"]={scope:"An object exposed to drag",context:"A different operating regime",challenge:"Revisit the boundary condition",relation:"supports"};
  assert.throws(()=>verifyMeaning(e,checks),/both sides/);
  checks["example/b"].relation="disagrees";
  verifyMeaning(e,checks);
});

test("reference implementations catch a reversed recency rail",()=>{
  const cases=benchmarkCases("lru-trace");
  assert.equal(runBenchmarks(cases,[{name:"balanced"}],simModel),32);
  assert.throws(()=>runBenchmarks(cases,[{}],p=>({...simModel(p),order:simModel(p).order.reverse()})),/Benchmark mismatch/);
  assert.throws(()=>benchmarkCases("../other"),/Unknown/);
});

test("usage excludes idle time, unrelated calls and repeated counters and accounts for cache",()=>{
  const item={input_tokens:100,cached_input_tokens:50,output_tokens:10,total_tokens:110};
  const ev={type:"event_msg",timestamp:new Date(1050).toISOString(),payload:{type:"token_count",info:{last_token_usage:item,total_token_usage:item}}};
  const rows=usageEvents([{type:"turn_context",payload:{model:"toy"}},ev,ev].map(v=>JSON.stringify(v)).join("\n"));
  assert.equal(rows.length,1);
  const result=receipt([[1000,1100],[1200,1250]],[...rows,{...rows[0],at:1101},{...rows[0],at:500}],{toy:{input:2,cached:1,output:4}});
  assert.equal(result.totalTokens,110);
  assert.equal(result.durationMs,150);
  assert.equal(result.estimatedUsd,0.00019);
  const {writes,...external}=rows[0];
  assert.equal(receipt([[1000,1100]],[external]).totalTokens,110);
  assert.equal(receipt([[1000,1100]],rows).estimatedUsd,null);
  assert.equal(receipt([[1000,1100]],[]).totalTokens,null);
  assert.throws(()=>receipt([[1000,1100],[1090,1200]],rows),/overlapping/);
});

test("parallel worker costs add once and their active time is a union",()=>{
  const e={at:15,model:"toy",input:8,cached:3,output:2,total:10,writes:0};
  const result=combineRuns([[10,20],[40,50]],[e,{...e,at:26}],[{name:"helper",ranges:[[11,30]],usage:[e,{...e,at:26}]}]);
  assert.equal(result.totalTokens,30);
  assert.equal(result.durationMs,30);
  assert.equal(result.builder.totalTokens,10);
});

test("a follow-up review excludes the gap between worker turns",()=>{
  const usage=[12,25,45].map(at=>({at,model:"toy",input:8,cached:3,output:2,total:10,writes:0}));
  const result=combineRuns([[10,15],[48,50]],[],[{name:"reviewer",ranges:[[11,20],[40,49]],usage}]);
  assert.equal(result.workers[0].durationMs,18);
  assert.equal(result.totalTokens,20);
  assert.equal(result.durationMs,20);
});

test("a registration must grant exact roles and domains to distinct people and public keys", async () => {
  const roles = ["conceptual", "visual"];
  const keys = roles.map(() => generateKeyPairSync("ed25519"));
  const domain = "abc", now = "2026-01-05T00:00:00Z";
  const reviewers = roles.map((role, i) => ({ id: "person" + i, roles: [role], domains: [domain],
    validFrom: "2025-01-01", expires: "2028-01-01",
    publicKey: keys[i].publicKey.export({ type: "spki", format: "pem" }) }));
  const record = { document: "example" };
  record.signatures = roles.map((role,i) => attest(record,role,domain,keys[i].privateKey,now));
  for (const patch of [{domains:"abc-other"}, {roles:"nonconceptual"}, {id:"PERSON1"},
    {roles:["conceptual","typo"]}, {revoked:"false"}, {expires:"2027-02-30"}, {id:" "}]) {
    assert.throws(() => authenticate(record,domain,[{...reviewers[0],...patch},reviewers[1]],now));
  }
  assert.throws(() => authenticate(record,domain,[...reviewers,reviewers[0]],now));
  assert.throws(() => authenticate(record,domain,reviewers,now,[]));
  const { reviewerCoverage } = await import("../src/review/attestation.mjs");
  assert.deepEqual(reviewerCoverage(domain,reviewers,now), {
    conceptual:1,visual:1,maintainer:0,independentPair:true,
  });
  assert.equal(reviewerCoverage(domain,[{...reviewers[0],roles}],now).independentPair,false);
  assert.equal(reviewerCoverage(domain,[reviewers[0],{...reviewers[1],revoked:true}],now).independentPair,false);
  assert.equal(reviewerCoverage(domain,reviewers,"2030-01-01").independentPair,false);
  assert.ok(authenticate(record,domain,reviewers,now).authenticated);
});

test("semantic review cannot recycle the quote, claim or a placeholder as interpretation", () => {
  const c = {kind:"sourced", id:"x", text:"The force applies to the spring.", sources:["s"],
    passages:{s:"Only an example, in a vacuum."}};
  const a = { scope:"A single test run in a sealed tank", context:"The chamber excludes friction", challenge:"Air changes the outcome",relation:"supports" };
  for (const context of [" ONLY   an example, in a VACUUM. ", "The force applies to the spring.",
    "a single test run in a sealed tank!", "Pending peer verification", "Placeholder for more review"]) {
    assert.throws(() => verifyMeaning({claims:[c]}, {"x/s":{...a,context}}), /context/);
  }
  verifyMeaning({claims:[c]}, {"x/s":a});
});

test("benchmark packs catch plausible diameter and reversed thrust errors", async () => {
  const { simModel: horizon } = await import("../examples/schwarzschild/model.mjs");
  const { simulateEngine, VARIANTS } = await import("../examples/turbofan/model.mjs");
  const engine = p => simulateEngine(VARIANTS.airliner, p.throttlePct, p.bypassRatio);
  const radius = benchmarkCases("schwarzschild"), split = benchmarkCases("turbofan-split");
  assert.equal(runBenchmarks(radius, [{}], horizon), 30);
  assert.throws(() => runBenchmarks(radius, [{}], p => ({ radiusKm: 2 * horizon(p).radiusKm })), /radiusKm/);
  assert.equal(runBenchmarks(split, [{}], engine), 10);
  assert.throws(() => runBenchmarks(split, [{}], p => ({ ...engine(p), fanPushPct: engine(p).corePushPct })), /fanPushPct/);
});
