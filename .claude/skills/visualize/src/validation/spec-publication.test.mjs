import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createHash, generateKeyPairSync } from "node:crypto";
import { spawnSync } from "node:child_process";

import { attest } from "../review/attestation.mjs";
import { EXPECTED_SHOTS } from "../review/review-record.mjs";
import { validateExportArtifact } from "./export-gate.mjs";

const digest = input => createHash("sha256").update(input).digest("hex");
const root = resolve(import.meta.dirname, "../..");
const spec = JSON.parse(readFileSync(join(root,"examples/specs/transformer-attention.spec.json")));


test("only the exact strict page and independent signed record can pass publication", async t => {
  // Never change the checkout registry. Load the verifier from a separate trust root.
  const dir = mkdtempSync(join(tmpdir(),"publication-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  for (const p of ["src","domains","scripts","gallery/catalog/taxonomy.json"]) {
    cpSync(join(root,p),join(dir,p),{recursive:true});
  }
  symlinkSync(join(root,"node_modules"),join(dir,"node_modules"),"dir");
  mkdirSync(join(dir,"trust"));
  const write = (file,value) => writeFileSync(join(dir,file),JSON.stringify(value));
  const {compileSpecToStudio} = await import(pathToFileURL(join(dir,"src/spec/compile.mjs")));
  const html = Buffer.from(compileSpecToStudio(spec,{strictVisual:true}));
  const {validateSpecPublication,verifyCommonsSpec} = await import(pathToFileURL(join(dir,"src/validation/spec-publication.mjs")));
  const roles=["conceptual","visual"];
  const keys=roles.map(()=>generateKeyPairSync("ed25519"));
  const owners=roles.map((role,i)=>({
    id:role,github:role+"-gh",roles:[role],domains:["general"],validFrom:"2000-01-01",expires:"2099-01-01",
    publicKey:keys[i].publicKey.export({type:"spki",format:"pem"}),
  }));
  const author="publisher";
  const record={
    publicationAuthor:author,sceneId:spec.id,reviewer:"independent",round:1,
    htmlSha256:digest(html),modelSha256:digest(JSON.stringify(spec)),
    shotSha256s:Object.fromEntries(EXPECTED_SHOTS.map(name=>[name,digest(name)])),
    visual:{status:"pass",summary:"Labels and geometry checked",blockers:[]},
    conceptual:{
      status:"pass",summary:"References checked",blockers:[],
      claimChecks:Object.fromEntries(spec.claims.map(c=>[c.id,{verdict:"supported",reason:"Tested reference for "+c.id}])),
      caseChecks:Object.fromEntries(spec.evidence.cases.map(c=>[c.id,"Recalculated state "+c.id])),
      stepChecks:spec.steps.map((s,i)=>"Verified step "+i+" against the model"),
      meaning:{},
    },
  };
  function sign(body) {
    return {...body,signatures:roles.map((role,i)=>attest(body,role,"general",keys[i].privateKey,"2020-01-01T00:00:00Z"))};
  }
  const signed=sign(record);
  function check(body,registration={},bytes=html,login=author) {
    write("trust/reviewers.json",{reviewers:[{...owners[0],...registration},owners[1]]});
    return validateSpecPublication(bytes,{spec,recordBytes:Buffer.from(JSON.stringify(body)),author:login});
  }
  const result=check(signed);
  const scene = JSON.parse(readFileSync(join(root,"examples/specs/cache.spec.json")));
  assert.match(validateSpecPublication(html,{spec:scene,recordBytes:Buffer.from(JSON.stringify(record)),author,signatures:"optional"}).errors.map(e=>e.message).join(),
    /own scene file cannot be published to the gallery yet/);
  assert.ok(result.ok,JSON.stringify(result));
  assert.equal(result.review.authenticated,true);
  const {reviewPage} = await import(pathToFileURL(join(dir,"src/review/viewer.mjs")));
  assert.match(reviewPage(html,{spec,recordBytes:Buffer.from(JSON.stringify(signed)),author}), /data-state="approved"/);
  assert.match(reviewPage(Buffer.concat([html,Buffer.from(" ")]),{spec,recordBytes:Buffer.from(JSON.stringify(signed)),author}), /data-state="blocked"/);
  assert.doesNotMatch(reviewPage(Buffer.concat([html,Buffer.from(" ")]),{spec,recordBytes:Buffer.from(JSON.stringify(signed)),author}), /<iframe/);
  assert.ok(verifyCommonsSpec(html,Buffer.from(JSON.stringify(signed)),author).ok);
  assert.equal(result.warnings.some(w=>w.code==="HUMAN_REVIEW_PENDING"),false);
  assert.equal(check(record).ok,false);
  // Commons takes the unsigned record to the maintainer, but never calls it a release.
  const intake=(body,login=author,bytes=html)=>verifyCommonsSpec(bytes,Buffer.from(JSON.stringify(body)),login);
  assert.equal(intake(record).releaseApproved,false);
  assert.ok(intake(record).warnings.some(w=>w.code==="HUMAN_REVIEW_PENDING"));
  assert.equal(intake(signed).releaseApproved,true);
  assert.throws(()=>intake(record,"someone-else"),/must match the submitting/);
  assert.throws(()=>intake(record,author,Buffer.concat([html,Buffer.from(" ")])),/different version/);
  assert.throws(()=>intake({...signed,round:2}),/Invalid signature/);
  assert.equal(check({...signed,signatures:signed.signatures.slice(0,1)}).ok,false);
  assert.equal(check(signed,{revoked:true}).review.status,"revoked");
  assert.equal(check(signed,{expires:"2021-01-01"}).review.status,"expired");
  assert.equal(check(signed,{domains:["other"]}).ok,false);
  assert.equal(check(signed,{id:"PUBLISHER"}).ok,false);
  assert.equal(check(signed,{github:"Publisher"}).ok,false);
  assert.equal(check(signed,{github:"VISUAL"}).ok,false);
  // A reviewer without a login could be the author under another name.
  for (const github of [undefined,null,"","not a login"]) {
    assert.ok(check(signed,{github}).errors.some(e=>e.code==="REVIEWER_IDENTITY"),String(github));
  }
  // The same person cannot fill both roles under two registry IDs.
  assert.ok(check(signed,{github:"Visual-GH"}).errors.some(e=>e.code==="REVIEWER_IDENTITY"));
  // An older key row for the same person still reveals their login.
  const rotated=generateKeyPairSync("ed25519").publicKey.export({type:"spki",format:"pem"});
  write("trust/reviewers.json",{reviewers:[...owners,{...owners[0],github:"Publisher",publicKey:rotated}]});
  assert.ok(validateSpecPublication(html,{spec,recordBytes:Buffer.from(JSON.stringify(signed)),author})
    .errors.some(e=>e.code==="AUTHOR_REVIEW"));

  // The page holds its steps in both the config and the spec. The card counts them once.
  const {lessonSteps}=await import(pathToFileURL(join(dir,"scripts/lib/plates.mjs")));
  assert.deepEqual(lessonSteps(html.toString("utf8")),spec.steps.map(({tab,title})=>({tab,title})));

  // A page that hides its spec marks still cannot be approved by its author.
  const disguised=Buffer.from(html.toString("utf8")
    .replaceAll("globalThis.STUDIO_SPEC = {","globalThis['STUDIO_'+'SPEC']={")
    .replaceAll("data-spec-build","data-build").replace('"spec":{','"hidden":{'));
  const {isSpecPage,extractStudioConfigFromHtml}=await import(pathToFileURL(join(dir,"src/contracts/embedded.mjs")));
  assert.equal(isSpecPage(disguised.toString("utf8"),extractStudioConfigFromHtml(disguised.toString("utf8"))),false);
  for (const mark of ["STUDIO_SPEC={}","globalThis['STUDIO_SPEC'] = {}",'<body data-spec-build="strict">']) assert.ok(isSpecPage(mark),mark);
  assert.equal(isSpecPage("if (globalThis.STUDIO_SPEC === null) x"),false);
  write("trust/reviewers.json",{reviewers:owners});
  const oneSignature=body=>({...sign(body),signatures:sign(body).signatures.slice(0,1)});
  for (const [login,seal,blocked,column] of [
    ["conceptual-gh",sign,true,/Expert verified \|/],["outsider",sign,false,/Expert verified \|/],
    // Nobody signs their own lesson, even with one signature. No signature at all is fine.
    ["Conceptual-GH",oneSignature,true,/maintainer's review \|/],["newcomer",body=>body,false,/maintainer's review \|/],
    ["forger",body=>({...sign(body),round:2}),false,/Record rejected/],
  ]) {
    const site=mkdtempSync(join(dir,"site-")), folder=join(site,"commons",login,spec.id);
    mkdirSync(folder,{recursive:true});
    mkdirSync(join(site,"catalog"));
    cpSync(join(root,"gallery/catalog/taxonomy.json"),join(site,"catalog/taxonomy.json"));
    writeFileSync(join(site,"catalog/plates.json"),"[]");
    writeFileSync(join(folder,"lesson.html"),disguised);
    writeFileSync(join(folder,"plate.json"),JSON.stringify({slug:spec.id,title:"Attention",summary:"Test",prompt:"attention",wing:"computing",shelf:"networks",
      stage:"3d",variants:[],voiced:false,author:{name:"c",github:login},added:"2026-12-22",builtFrom:null}));
    writeFileSync(join(folder,"review.json"),JSON.stringify(seal({...record,publicationAuthor:login,htmlSha256:digest(disguised)})));
    const {stdout,stderr}=spawnSync(process.execPath,["scripts/check-commons.mjs","--site",site],{cwd:dir,encoding:"utf8"});
    assert.match(stdout+stderr,column);
    assert.equal(/The submitting author cannot sign either review/.test(stdout+stderr),blocked,stdout+stderr);
  }
  // Repeated spec marks must not stall the checker.
  const started=performance.now();
  assert.throws(()=>verifyCommonsSpec(Buffer.from("globalThis.STUDIO_SPEC = {".repeat(40000)),Buffer.from("{}"),author));
  assert.ok(performance.now()-started<2000);
  assert.equal(check(signed,{id:"VISUAL"}).ok,false);
  assert.equal(check(signed,{},html,"other").ok,false);
  assert.equal(check(signed,{},Buffer.concat([html,Buffer.from(" ")])).ok,false);
  assert.equal(check(sign({...record,publicationAuthor:undefined})).ok,false);
  const forged=Buffer.from(compileSpecToStudio(spec)
    .replace('"buildStatus":"preview"','"buildStatus":"strict"')
    .replace('data-spec-build="preview"','data-spec-build="strict"'));
  assert.equal(validateExportArtifact(forged).ok,true);
  const fake=check(sign({...record,htmlSha256:digest(forged)}),{},forged);
  assert.ok(fake.errors.some(e=>e.code==="STRICT_REBUILD_MISMATCH"));
  write("review.json",signed);
  write("spec.json",spec);
  writeFileSync(join(dir,"lesson.html"),html);
  function cli(args) {
    return spawnSync(process.execPath,["scripts/export-check.mjs","lesson.html",...args],{cwd:dir,encoding:"utf8"});
  }
  const args=["--publication","--review","review.json","--spec","spec.json","--author","publisher"];
  const ok=cli(args);
  assert.equal(ok.status,0,ok.stderr+ok.stdout);
  assert.equal(JSON.parse(ok.stdout).releaseApproved,true);
  // Simulate browser receipts in the disposable checkout. The preflight
  // must validate all local files as well as the detached signatures.
  const project="examples/studio/"+spec.id;
  const shots=project+"/shots";
  mkdirSync(join(dir,shots),{recursive:true});
  mkdirSync(join(dir,"dist"));
  writeFileSync(join(dir,"dist",spec.id+".html"),html);
  for(const name of EXPECTED_SHOTS) writeFileSync(join(dir,shots,name),name);
  write(shots+"/.studio-check.json",{
    status:"passed",htmlSha256:record.htmlSha256,shotSha256s:record.shotSha256s,
    full:true,evidenceVersion:2,evidenceAudits:["1440x900","1280x800"].map(viewport=>({
      viewport,tested:672,replayed:2,references:2,sampled:false,
    })),
  });
  write(project+"/review.json",signed);
  function preflight(login) {
    return spawnSync(process.execPath,["scripts/publish.mjs",spec.id,"--preflight","--model","spec.json","--author",login],{cwd:dir,encoding:"utf8"});
  }
  const pre=preflight(author);
  assert.equal(pre.status,0,pre.stderr);
  assert.equal(preflight("other").status,1);
  write("review.json",record);
  assert.equal(cli(args).status,1);
  assert.equal(cli([]).status,0);
});
