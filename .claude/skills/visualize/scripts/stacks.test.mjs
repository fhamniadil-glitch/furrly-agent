// The Stacks catalogue stays honest as it grows: every plate shelves, call numbers never move,
// the Reviewed badge needs its proof, and the Commons rejects plates that break the rules.
import { projectPath } from "./lib/projects.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkReviewRecord } from "../src/review/review-record.mjs";
import { communityReview } from "../src/review/status.mjs";
import { ROOT, SITE, sha256, loadTaxonomy, loadPlates, validatePlate, lessonSteps, assignCallNumbers, reviewFor, isVisualizeLesson, reviewCopy } from "./lib/plates.mjs";

test("taxonomy: unique ids and three-letter codes", () => {
  const { raw } = loadTaxonomy();
  const wingIds = new Set(), wingCodes = new Set();
  for (const w of raw.wings) {
    assert.ok(!wingIds.has(w.id) && !wingCodes.has(w.code), `duplicate wing ${w.id}/${w.code}`);
    wingIds.add(w.id); wingCodes.add(w.code);
    assert.match(w.code, /^[A-Z]{3}$/);
    const ids = new Set(), codes = new Set();
    for (const s of w.shelves) {
      assert.ok(!ids.has(s.id) && !codes.has(s.code), `${w.id}: duplicate shelf ${s.id}/${s.code}`);
      ids.add(s.id); codes.add(s.code);
      assert.match(s.code, /^[A-Z]{3}$/);
      assert.ok(s.name && s.blurb, `${w.id}/${s.id} needs a name and a blurb`);
    }
  }
});

test("every plate shelves: valid card, real lesson, steps, preview", () => {
  const tax = loadTaxonomy();
  const plates = loadPlates();
  assert.ok(plates.length > 0);
  const slugs = new Set();
  for (const p of plates) {
    assert.ok(!slugs.has(p.slug), `duplicate slug ${p.slug}`);
    slugs.add(p.slug);
    assert.deepEqual(validatePlate(p, tax), [], `${p.slug}`);
    const html = readFileSync(join(SITE, p.lesson), "utf8");
    assert.ok(isVisualizeLesson(html), `${p.slug}: not a Visualize lesson`);
    assert.ok(lessonSteps(html).length >= 3, `${p.slug}: too few steps`);
  }
  assert.equal(plates.filter((p) => p.featured).length, 1, "exactly one featured plate");
});

test("call numbers are unique and never move when a newer plate joins the shelf", () => {
  const tax = loadTaxonomy();
  const plates = assignCallNumbers(loadPlates(), tax);
  const calls = plates.map((p) => p.call);
  assert.equal(new Set(calls).size, calls.length);
  for (const c of calls) assert.match(c, /^[A-Z]{3}·[A-Z]{3}·\d{3}$/);
  const before = Object.fromEntries(plates.map((p) => [p.slug, p.call]));
  const newcomer = { ...plates[0], slug: "zz-newcomer", added: "2999-01-01", order: undefined };
  const after = assignCallNumbers([...loadPlates(), newcomer], tax);
  for (const p of after) if (p.slug !== "zz-newcomer") assert.equal(p.call, before[p.slug], `${p.slug} moved`);
});

test("the Reviewed badge needs a passing review for this lesson, kept inside gallery/", () => {
  for (const p of loadPlates().filter((x) => x.source === "curated")) {
    const kept = join(SITE, "catalog", "reviews", `${p.slug}.json`);
    const original = join(projectPath(ROOT, p.slug), "review.json");
    // the site's copy must match the original wherever the original is in this checkout
    if (existsSync(original)) assert.ok(existsSync(kept), `${p.slug}: copy ${original} to gallery/catalog/reviews/${p.slug}.json`);
    if (existsSync(original) && existsSync(kept)) assert.equal(readFileSync(kept, "utf8"), readFileSync(original, "utf8"), `${p.slug}: gallery/catalog/reviews/${p.slug}.json is out of date`);
    if (!existsSync(kept)) { assert.equal(reviewFor(p).reviewed, false); continue; }
    const r = JSON.parse(readFileSync(kept, "utf8"));
    const html = readFileSync(join(SITE, p.lesson));
    if (r.htmlSha256 !== sha256(html)) {
      assert.equal(reviewFor(p).reviewed, false, "a pre-voice review must never badge a changed page");
    } else {
      const proof = checkReviewRecord(html, r);
      assert.equal(proof.authenticated, true, p.slug + ' needs both signatures on a current review');
      assert.equal(reviewFor(p).reviewed, true, p.slug);
    }
  }
});

test("a merged community lesson keeps an honest label and never stops the site over a date", () => {
  const label = (status, integrity = "matched") => communityReview({ status, integrity, authenticated: status === "authenticated" })?.label;
  assert.equal(label("unsigned"), "Community · reviewed by maintainer");
  assert.equal(label("authenticated"), "Community · expert verified");
  for (const status of ["expired", "revoked"]) assert.equal(label(status), "Community · reviewed by maintainer");
  assert.equal(label("source_due"), "Community · sources due");
  assert.equal(label("invalid"), "Community · review needs a recheck");
  // a different file from the one reviewed is never published
  assert.equal(label("changed", "changed"), undefined);
  assert.equal(label("missing", "missing"), undefined);
});

test("the copy a maintainer opens keeps a submission inside the sandbox", () => {
  const page = reviewCopy({ _login: "someone", title: "<b>T</b>" }, `<html><head></head><body>"</iframe><script>top.x=1</script>&amp;</body></html>`);
  assert.equal(page.match(/<iframe/g).length, 1);
  assert.equal(page.match(/<\/iframe>/g).length, 1);
  assert.ok(!page.toLowerCase().includes("<script") && !page.includes("<b>T"));
  assert.match(page, /sandbox="allow-scripts allow-pointer-lock"/);
  assert.match(page, /Content-Security-Policy/);
});

test("lesson steps parse, escaped quotes included", () => {
  assert.deepEqual(lessonSteps(`x"tab":"Say \\"hi\\"","title":"A \\"quoted\\" step"y"tab":"B","title":"C"`), [
    { tab: 'Say "hi"', title: 'A "quoted" step' }, { tab: "B", title: "C" },
  ]);
});

test("the Commons rejects a plate that breaks the rules", () => {
  const site = mkdtempSync(join(tmpdir(), "stacks-"));
  cpSync(join(SITE, "catalog"), join(site, "catalog"), { recursive: true });
  const dir = join(site, "commons", "someone", "bad-plate");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "plate.json"), JSON.stringify({
    slug: "other-name", title: "T", summary: "S", prompt: "P", wing: "aerospace", shelf: "kitchens",
    stage: "4d", author: { name: "X", github: "not-someone" }, added: "yesterday",
  }));
  const tax = loadTaxonomy(site);
  const [p] = loadPlates(site).filter((x) => x.source === "community");
  const bad = validatePlate(p, tax, site).join("\n");
  for (const want of ["shelf \"kitchens\"", "stage must be", "author.github must be \"someone\"", "slug must match", "added must be", "lesson file", "preview"]) assert.ok(bad.includes(want), `expected: ${want}\n${bad}`);
});

test("the site build validates the whole catalogue", () => {
  const out = execFileSync(process.execPath, [join(ROOT, "scripts", "build-site.mjs"), "--check"], { encoding: "utf8" });
  assert.match(out, /plates OK/);
});
