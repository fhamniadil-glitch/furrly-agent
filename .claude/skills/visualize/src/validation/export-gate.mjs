// Validated offline export gate (Milestone 5.0).
// Defense-in-depth static audit of standalone HTML artifacts (Studio, Declarative Spec, or Codebase)
// for offline self-containment, CSP connect-src 'none', privacy/secret hygiene, and embedded digest integrity.
// Never executes exported HTML. Static scanning complements browser offline QA and CSP enforcement.
import { createHash } from "node:crypto";
import { extractStudioConfigFromHtml, isSpecPage } from "../contracts/embedded.mjs";

export const EXPORT_RECEIPT_SCHEMA = "visualize.export-receipt/1";

const EXTERNAL_ASSET_RE = /<(?:script|link|img|iframe|audio|video|source|object|embed|image)\b[^>]*(?:src|href|data|srcset)\s*=\s*(?:["']\s*[^"']*(?:https?:)?\/\/|(?:https?:)?\/\/)/i;
const META_REFRESH_RE = /<meta\b[^>]*http-equiv\s*=\s*["']?refresh["']?[^>]*content\s*=\s*["'][^"']*(?:https?:)?\/\//i;
const EXTERNAL_CSS_RE = /(?:@import\s+(?:url\s*\(\s*)?["']?(?:https?:)?\/\/|url\(\s*["']?(?:https?:)?\/\/)/i;
const SCRIPT_BLOCK_RE = /<script\b([^>]*)>([\s\S]*?)<\/script(?=[\s/>])[^>]*>/gi;
const SCRIPT_NET_CALL_RE = /(?:\b(?:fetch|sendBeacon)\s*\(\s*["'`](?:https?:)?\/\/|\bnew\s+(?:WebSocket|EventSource)\s*\(\s*["'`](?:wss?|https?):\/\/|\.open\s*\(\s*["'`](?:GET|POST|PUT|DELETE|PATCH|HEAD)["'`]\s*,\s*["'`](?:https?:)?\/\/)/i;
const PRIVATE_KEY_RE = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/;
const TOKEN_PATTERNS = [
  { name: "github-classic-token", re: /\bghp_[A-Za-z0-9]{20,}\b/ },
  { name: "github-fine-grained-token", re: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/ },
  { name: "aws-access-key", re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: "slack-bot-token", re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
  { name: "api-secret-key", re: /\bsk-[A-Za-z0-9_-]{24,}\b/ },
];
const LOCAL_PATH_RE = /(?:\/Users\/[A-Za-z0-9._-]+\/|\/home\/[A-Za-z0-9._-]+\/|\/root\/[A-Za-z0-9._-]+\/|[A-Za-z]:\\{1,2}Users\\{1,2}[A-Za-z0-9._-]+\\{1,2})/;

function hasInlineScriptNetworkCall(html) {
  SCRIPT_BLOCK_RE.lastIndex = 0;
  let match;
  while ((match = SCRIPT_BLOCK_RE.exec(html))) {
    const attrs = match[1] ?? "";
    if (/type\s*=\s*["']application\/json["']/i.test(attrs)) continue;
    if (SCRIPT_NET_CALL_RE.test(match[2] ?? "")) return true;
  }
  return false;
}

function extractCodebaseReport(html) {
  const m = /<script\s+id="data"\s+type="application\/json">([\s\S]*?)<\/script(?=[\s/>])[^>]*>/i.exec(html);
  if (!m) return null;
  try {
    const parsed = JSON.parse(m[1]);
    if (parsed && typeof parsed === "object" && parsed.graph && typeof parsed.sha256 === "string") {
      return parsed;
    }
  } catch {
    return { _parseError: true };
  }
  return null;
}

export function validateExportArtifact(input, { allowLocalPaths = false } = {}) {
  const bytes = Buffer.isBuffer(input) ? input : Buffer.from(String(input ?? ""), "utf8");
  const html = bytes.toString("utf8");
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const errors = [];
  const warnings = [];

  // 1. Offline self-containment (HTML tags, meta refresh, CSS @import/url(), and inline script remote network calls)
  const hasExternalAsset = EXTERNAL_ASSET_RE.test(html) || META_REFRESH_RE.test(html);
  const hasExternalCss = EXTERNAL_CSS_RE.test(html);
  const hasScriptNet = hasInlineScriptNetworkCall(html);
  if (hasExternalAsset) {
    errors.push({ code: "EXTERNAL_NETWORK_ASSET", message: "Exported HTML loads an external HTTP(S) or protocol-relative asset and is not offline self-contained." });
  }
  if (hasExternalCss) {
    errors.push({ code: "EXTERNAL_CSS_RESOURCE", message: "Exported HTML CSS references a remote @import or url() resource." });
  }
  if (hasScriptNet) {
    errors.push({ code: "EXTERNAL_SCRIPT_NETWORK_CALL", message: "Exported inline script invokes a remote network API (fetch/XHR/WebSocket/EventSource/sendBeacon)." });
  }
  const hasStrictCsp = /<meta\b[^>]*http-equiv\s*=\s*["']?Content-Security-Policy["']?[^>]*connect-src\s+'none'/i.test(html);
  let offlineSafe = !hasExternalAsset && !hasExternalCss && !hasScriptNet;

  // 2. Privacy & secret scan
  let privacyClean = true;
  if (PRIVATE_KEY_RE.test(html)) {
    privacyClean = false;
    errors.push({ code: "PRIVATE_KEY_LEAK", message: "Exported HTML contains a PEM private key block." });
  }
  for (const { name, re } of TOKEN_PATTERNS) {
    if (re.test(html)) {
      privacyClean = false;
      errors.push({ code: "CREDENTIAL_LEAK", message: `Exported HTML contains a potential credential (${name}).` });
    }
  }
  if (!allowLocalPaths && LOCAL_PATH_RE.test(html)) {
    privacyClean = false;
    errors.push({ code: "LOCAL_PATH_LEAK", message: "Exported HTML contains a local absolute user filesystem path." });
  }

  // 3. Kind & embedded digest / structure verification
  let kind = "unknown";
  let digestVerified = false;
  let metadata = {};

  const codebase = extractCodebaseReport(html);
  if (codebase) {
    kind = "codebase";
    if (codebase._parseError) {
      errors.push({ code: "CORRUPT_REPORT_DATA", message: "Embedded codebase report JSON could not be parsed." });
    } else {
      const { sha256: embeddedSha, ...rest } = codebase;
      const expected = createHash("sha256").update(JSON.stringify(rest)).digest("hex");
      if (expected !== embeddedSha) {
        errors.push({ code: "REPORT_DIGEST_MISMATCH", message: "Embedded codebase report SHA-256 does not match its payload." });
      } else {
        digestVerified = true;
      }
      if (!hasStrictCsp) {
        offlineSafe = false;
        errors.push({ code: "MISSING_CSP_CONNECT_NONE", message: "Codebase export lacks a Content-Security-Policy meta tag with connect-src 'none'." });
      }
      const hasRawSource = Object.values(codebase.graph?.units ?? {}).some(u => u && (typeof u.source === "string" || typeof u.code === "string"));
      if (hasRawSource) {
        privacyClean = false;
        errors.push({ code: "RAW_SOURCE_INCLUDED", message: "Codebase report embeds raw source bodies instead of metadata only." });
      }
      metadata = {
        mode: codebase.mode ?? "comparison",
        headCommit: codebase.graph?.head?.commit ?? null,
        baseCommit: codebase.graph?.base?.commit ?? null,
        fileCount: codebase.graph?.files?.length ?? 0,
        hasTrace: Boolean(codebase.trace),
        reportSha256: embeddedSha,
      };
    }
  } else {
    try {
      const config = extractStudioConfigFromHtml(html);
      // Ordinary Studio sessions can reference STUDIO_SPEC in shared player
      // code. Only an actual declaration or spec metadata identifies a spec.
      kind = isSpecPage(html, config) ? "spec-studio" : "studio";
      if (!config.sceneId || !Array.isArray(config.steps) || !config.steps.length) {
        errors.push({ code: "INVALID_STUDIO_CONFIG", message: "Embedded STUDIO_CONFIG lacks sceneId or steps." });
      } else {
        digestVerified = true;
      }
      if ((kind === "spec-studio" || config.mode) && !hasStrictCsp) {
        offlineSafe = false;
        errors.push({ code: "MISSING_CSP_CONNECT_NONE", message: "Dual-view and spec Studio exports require a Content-Security-Policy meta tag with connect-src 'none'." });
      } else if (!hasStrictCsp) {
        warnings.push({ code: "MISSING_CSP_CONNECT_NONE", message: "Legacy Studio export predates CSP connect-src 'none'." });
      }
      if (kind === "spec-studio") {
        if (config.spec?.buildStatus !== "strict" || !html.includes('data-spec-build="strict"')) {
          errors.push({ code: "SPEC_PREVIEW", message: "Preview or unmarked spec. Rebuild with --strict-visual before export." });
        } else {
          warnings.push({ code: "HUMAN_REVIEW_PENDING", message: "Automated checks do not verify the meaning of the lesson. Confirm the explanation against its sources before publication." });
        }
      }
      if (config.preview) errors.push({ code: "STUDIO_PREVIEW", message: "This page is a draft. Build it again without --preview before export." });
      if (!config.evidence) {
        warnings.push({ code: "MISSING_EVIDENCE", message: "Lesson HTML does not embed an evidence block." });
      }
      metadata = {
        ...(kind === "spec-studio" ? { buildStatus: config.spec?.buildStatus ?? "unknown" } : {}),
        sceneId: config.sceneId,
        title: config.title ?? null,
        engine: config.engine ?? null,
        mode: config.mode ?? null,
        sessionVersion: config.sessionVersion ?? null,
        stepCount: config.steps?.length ?? 0,
        evidenceVersion: config.evidence?.version ?? null,
        domain: config.evidence?.domain ?? "general",
      };
    } catch {
      errors.push({ code: "UNRECOGNIZED_EXPORT", message: "HTML is neither a valid Visualize Studio/Spec artifact nor a Codebase Visualizer report." });
    }
  }

  return {
    schema: EXPORT_RECEIPT_SCHEMA,
    ok: errors.length === 0,
    kind,
    sha256,
    bytes: bytes.length,
    offlineSafe,
    privacyClean,
    digestVerified,
    metadata,
    warnings,
    errors,
  };
}
