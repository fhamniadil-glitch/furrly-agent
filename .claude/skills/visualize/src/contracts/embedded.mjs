/**
 * Extract the serialized STUDIO_CONFIG JSON literal from a built Studio HTML file.
 */
export function extractStudioConfigFromHtml(html) {
  const markerRe = /(?:^|<script>|\n)\s*const\s+STUDIO_CONFIG\s*=\s*/g;
  let lastMatch = null;
  let m;
  while ((m = markerRe.exec(html))) {
    lastMatch = m;
  }
  if (!lastMatch) {
    throw new Error("Could not find `const STUDIO_CONFIG = ...` in the provided HTML file.");
  }

  let idx = lastMatch.index + lastMatch[0].length;
  while (idx < html.length && /\s/.test(html[idx])) idx += 1;
  if (html[idx] !== "{") {
    throw new Error("STUDIO_CONFIG in HTML does not start with a JSON object `{`.");
  }

  let depth = 0;
  let inStr = false;
  let escaped = false;
  let end = -1;

  for (let i = idx; i < html.length; i++) {
    const ch = html[i];
    if (inStr) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        end = i + 1;
        break;
      }
    }
  }

  if (end < 0) {
    throw new Error("Unterminated STUDIO_CONFIG JSON object in HTML.");
  }
  return JSON.parse(html.slice(idx, end));
}

/**
 * Whether a page carries a declarative spec. The page's author controls every
 * one of these marks, so a hit adds stricter checks and a miss grants nothing.
 * Ordinary lessons only read STUDIO_SPEC in shared player code.
 */
export function isSpecPage(html, config = {}) {
  return Boolean(config.spec || config.specVersion) ||
    /STUDIO_SPEC["'\]]*\s*=(?!=)/.test(html) || /<[^>]*\sdata-spec-build=/.test(html);
}

export function normalizeDisplayText(raw) {
  return String(raw ?? "")
    .replace(/\[([^\]|]+)\|[^\]]+\]/g, "$1")
    .replace(/\{([^}]+)\}/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}
