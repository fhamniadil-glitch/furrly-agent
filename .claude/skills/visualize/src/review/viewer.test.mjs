import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compileSpecToStudio } from "../spec/compile.mjs";
import { reviewPage } from "./viewer.mjs";

test("unverified artifacts never execute or show an approval in the review viewer",()=>{
  const spec=JSON.parse(readFileSync(new URL("../../examples/specs/gear-pair.spec.json",import.meta.url)));
  const bytes=Buffer.from(compileSpecToStudio(spec,{strictVisual:true}));
  for (const recordBytes of [undefined,Buffer.from("invalid"),Buffer.from(JSON.stringify({htmlSha256:"0".repeat(64)}))]) {
    const page=reviewPage(bytes,{spec,recordBytes,author:"alice"});
    assert.match(page,/data-state="blocked"/);
    assert.doesNotMatch(page,/<iframe|<script|data-state="approved"/);
  }
});
