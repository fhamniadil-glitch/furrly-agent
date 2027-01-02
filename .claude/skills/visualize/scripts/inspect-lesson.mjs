#!/usr/bin/env node
import { parseArgs } from "node:util";
import { callTool } from "../src/mcp/tools.mjs";
import { CatalogError, createCatalog } from "../src/sdk/catalog.mjs";
import { resolveLessonLink } from "../src/sdk/links.mjs";
import { routeTopicWithCatalog } from "../src/sdk/routing.mjs";

function usage() {
  console.error("Usage: node scripts/inspect-lesson.mjs [--include-dist] [--topic <question>] [--scan-offset=N]\n" +
    "       node scripts/inspect-lesson.mjs [--include-dist] <lessonId> [--details | --evidence [--step N] [--claim-id <id>] [--offset N]]\n" +
    "       node scripts/inspect-lesson.mjs [--include-dist] <lessonId> [--mode <view>] [--mute] [--step N] [--variant <name>] [--set id=value]...\n" +
    "       With a lesson ID, add --expected-sha256 <digest> to require the same file.");
  process.exit(2);
}

function integer(value) {
  if (value === undefined) return;
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) usage();
  return Number(value);
}

function options() {
  const string = { type: "string" };
  const { values, positionals, tokens } = parseArgs({
    options: {
      "include-dist": { type: "boolean" }, topic: string, "scan-offset": string, "expected-sha256": string,
      details: { type: "boolean" }, evidence: { type: "boolean" }, "claim-id": string, offset: string,
      mode: string, mute: { type: "boolean" }, step: string, variant: string, set: { ...string, multiple: true },
    },
    tokens: true, allowPositionals: true,
  });
  const seen = new Set();
  for (const token of tokens) {
    if (token.kind !== "option" || token.name === "set") continue;
    if (seen.has(token.name)) usage();
    seen.add(token.name);
  }
  const [id] = positionals;
  const { topic: prompt, mode, mute: muted, variant, details, evidence } = values;
  const scanOffset = integer(values["scan-offset"]);
  const expectedSha256 = values["expected-sha256"];
  if (expectedSha256 !== undefined && !id) usage();
  const step = integer(values.step);
  const controls = values.set && Object.create(null);
  for (const pair of values.set ?? []) {
    const split = pair.indexOf("=");
    const key = pair.slice(0, split);
    if (split < 1 || Object.hasOwn(controls, key)) usage();
    const value = JSON.parse(pair.slice(split + 1));
    if (!Number.isFinite(value)) usage();
    controls[key] = value;
  }
  const link = mode !== undefined || muted || variant !== undefined || controls || (!evidence && step !== undefined);
  if (positionals.length > 1 || (positionals.length && (!id || id.startsWith("-"))) ||
      (prompt !== undefined && (!prompt.trim() || prompt.length > 2048)) ||
      (id && (prompt || scanOffset !== undefined)) || ((link || details || evidence) && !id) ||
      [link, details, evidence].filter(Boolean).length > 1 ||
      (!evidence && (values["claim-id"] !== undefined || values.offset !== undefined))) usage();
  const filters = { lessonId: id };
  if (expectedSha256 !== undefined) filters.expectedSha256 = expectedSha256;
  if (step !== undefined) filters.step = step;
  if (values["claim-id"] !== undefined) filters.claimId = values["claim-id"];
  if (values.offset !== undefined) filters.offset = integer(values.offset);
  return { includeDist: values["include-dist"], id, prompt, scanOffset, filters, expectedSha256,
    tool: details ? "get_lesson" : evidence ? "inspect_evidence" : null,
    link: link ? { lessonId: id, mode, muted, step, variant, controls, expectedSha256 } : null };
}

let args;
try { args = options(); } catch { usage(); }
try {
  const catalog = createCatalog({ includeDist: args.includeDist });
  let result;
  if (args.tool) {
    // Reuse the same bounded projections and redaction rules without starting a server.
    const reply = callTool(args.tool, args.filters, { catalog });
    if (reply.isError) throw new CatalogError("INSPECT", reply.content[0].text);
    result = reply.structuredContent;
  } else if (args.link) result = resolveLessonLink(catalog, args.link);
  else if (args.prompt) result = routeTopicWithCatalog(catalog, args);
  else if (args.id) result = catalog.load(args.id, { expectedSha256: args.expectedSha256 }).manifest;
  else result = catalog.list({ scanOffset: args.scanOffset });
  console.log(JSON.stringify(result, null, 2));
} catch (err) {
  console.error("inspect: " + (err instanceof CatalogError ? err.message : "Lesson metadata is unavailable."));
  process.exitCode = 1;
}
