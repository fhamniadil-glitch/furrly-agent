#!/usr/bin/env node
// CLI for Milestone 4.4 Domain Quality:
//   domains                        List pilot domain packs, digests, endorsement & reviewer coverage
//   graph <html|spec.json>         Build claim dependency graph & reverse impact index
//   dimensions <spec.json>         Run dimensional & numerical boundary integrity audit
//   freshness <html|spec.json|dir> Run deterministic source/review/registry freshness report
//   adversarial                    Run the seeded-defect adversarial evaluation suite
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { extractStudioConfigFromHtml } from "../src/contracts/embedded.mjs";
import { buildClaimGraph, impactOfSource, impactOfField, impactOfClaim, traceOutput, assessEvidenceDimensions } from "../src/evidence/graph.mjs";
import { checkSpecDimensions } from "../src/evidence/dimensions.mjs";
import { evaluateFreshness } from "../src/evidence/freshness.mjs";
import { listDomains, inspectDomain } from "../src/review/domains.mjs";
import { registry } from "../src/review/attestation.mjs";
import { reviewStatus } from "../src/review/status.mjs";
import { runAdversarialSuite } from "../src/validation/adversarial.mjs";
import { simModel as lruModel } from "../examples/lru-studio/model.mjs";
import { simModel as schwarzschildModel } from "../examples/schwarzschild/model.mjs";
import { simulateEngine as turbofanSimulate, VARIANTS as TURBOFAN_VARIANTS } from "../examples/turbofan/model.mjs";
import { isMain } from "./lib/main.mjs";

function loadSubject(filePath) {
  const abs = resolve(filePath);
  const raw = readFileSync(abs);
  if (extname(abs).toLowerCase() === ".json") {
    return { kind: "spec", config: JSON.parse(raw.toString("utf8")), review: null, abs };
  }
  const config = extractStudioConfigFromHtml(raw.toString("utf8"));
  const reviewPath = abs.replace(/\.html$/i, ".review.json");
  const reviewBytes = existsSync(reviewPath) ? readFileSync(reviewPath) : null;
  return { kind: "html", config, review: reviewStatus(raw, reviewBytes), abs };
}

function usage() {
  console.log([
    "Usage: node scripts/domain-quality.mjs <command> [args]",
    "Commands:",
    "  domains [--id <domain>]",
    "  graph <file.html|file.spec.json> [--impact-source <id>] [--impact-field <name>] [--impact-claim <id>] [--trace <target>]",
    "  dimensions <file.spec.json>",
    "  freshness <file.html|file.spec.json|dir> [--as-of YYYY-MM-DD] [--window-days 30]",
    "  adversarial",
  ].join("\n"));
}

export function runCli(argv = process.argv.slice(2)) {
  const [cmd, ...rest] = argv;
  if (!cmd || cmd === "--help" || cmd === "-h") {
    usage();
    return 0;
  }

  if (cmd === "domains") {
    const { values } = parseArgs({
      args: rest,
      options: { id: { type: "string" }, "as-of": { type: "string" } },
      allowPositionals: false,
    });
    const now = values["as-of"] ? `${values["as-of"]}T00:00:00Z` : new Date().toISOString();
    const out = values.id ? inspectDomain(values.id, { now }) : { domains: listDomains({ now }) };
    console.log(JSON.stringify(out, null, 2));
    return 0;
  }

  if (cmd === "graph") {
    const { values, positionals } = parseArgs({
      args: rest,
      options: {
        "impact-source": { type: "string" },
        "impact-field": { type: "string" },
        "impact-claim": { type: "string" },
        trace: { type: "string" },
      },
      allowPositionals: true,
    });
    if (!positionals[0]) throw new Error("Supply a lesson HTML or .spec.json file.");
    const { config, review } = loadSubject(positionals[0]);
    const graph = buildClaimGraph(config);
    let result = { graph, dimensions: assessEvidenceDimensions(config, { reviewSummary: review }) };
    if (values["impact-source"]) result = impactOfSource(graph, values["impact-source"]);
    else if (values["impact-field"]) result = impactOfField(graph, values["impact-field"]);
    else if (values["impact-claim"]) result = impactOfClaim(graph, values["impact-claim"]);
    else if (values.trace) result = traceOutput(graph, values.trace);
    console.log(JSON.stringify(result, null, 2));
    return 0;
  }

  if (cmd === "dimensions") {
    const { positionals } = parseArgs({ args: rest, allowPositionals: true });
    if (!positionals[0]) throw new Error("Supply a .spec.json file.");
    const spec = JSON.parse(readFileSync(resolve(positionals[0]), "utf8"));
    const report = checkSpecDimensions(spec);
    console.log(JSON.stringify(report, null, 2));
    return report.ok ? 0 : 1;
  }

  if (cmd === "freshness") {
    const { values, positionals } = parseArgs({
      args: rest,
      options: {
        "as-of": { type: "string" },
        "window-days": { type: "string" },
      },
      allowPositionals: true,
    });
    const target = positionals[0] ?? "gallery/lessons";
    const today = values["as-of"] ?? new Date().toISOString().slice(0, 10);
    const windowDays = values["window-days"] ? Number(values["window-days"]) : 30;
    const abs = resolve(target);
    const reviewers = registry();
    if (statSync(abs).isDirectory()) {
      const files = readdirSync(abs).filter(f => f.endsWith(".html") || f.endsWith(".spec.json")).sort();
      const reports = [];
      for (const file of files) {
        try {
          const { config, review } = loadSubject(join(abs, file));
          const report = evaluateFreshness({ config, reviewSummary: review, reviewers, today, windowDays });
          reports.push({ file, subjectId: config.sceneId ?? config.id ?? file, stale: report.stale, summary: report.summary, queue: report.queue });
        } catch (err) {
          reports.push({ file, error: err.message });
        }
      }
      console.log(JSON.stringify({ today, windowDays, checked: reports.length, staleCount: reports.filter(r => r.stale).length, reports }, null, 2));
      return 0;
    }
    const { config, review } = loadSubject(abs);
    const report = evaluateFreshness({ config, reviewSummary: review, reviewers, today, windowDays });
    console.log(JSON.stringify(report, null, 2));
    return 0;
  }

  if (cmd === "adversarial") {
    const report = runAdversarialSuite({
      models: {
        lru: lruModel,
        schwarzschild: schwarzschildModel,
        turbofan: p => turbofanSimulate(TURBOFAN_VARIANTS.airliner, p.throttlePct, p.bypassRatio),
      },
    });
    console.log(JSON.stringify(report, null, 2));
    return report.falsePositives === 0 && report.escaped === 0 ? 0 : 1;
  }

  throw new Error("Unknown command: " + cmd);
}

if (isMain(import.meta.url)) {
  try {
    process.exitCode = runCli();
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}
