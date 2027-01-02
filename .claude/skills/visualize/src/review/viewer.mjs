// Local reader shell. The signed document is never modified. A failed
// verification emits diagnostics only, never untrusted executable content.
import { validateSpecPublication } from "../validation/spec-publication.mjs";

const escape = text => String(text)
  .replaceAll("&", "&amp;")
  .replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;")
  .replaceAll('"', "&quot;")
  .replaceAll("'", "&#39;");

// The lesson loads from its own URL. A data: frame inherits the shell's
// policy, which blocks every lesson script and leaves an empty stage.
// `lesson` holds the exact verified bytes, or null when verification failed.
export function openReview(input, options, lessonUrl = () => "lesson") {
  const bytes = Buffer.from(input);
  const result = validateSpecPublication(bytes,options);
  const approved = result.releaseApproved === true;
  const stamp = new Date().toISOString();
  const label = approved ? "Signed review verified" : "Publication blocked";
  const content = approved
    ? `<iframe title="Verified lesson" sandbox="allow-scripts" src="${escape(lessonUrl(result.review.sha256))}"></iframe>`
    : `<main><h1>Lesson unavailable</h1>${result.errors.map(e=>`<p>${escape(e.message)}</p>`).join("")}</main>`;
  const page = `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; frame-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>${label} · Visualize</title>
<style>
*{box-sizing:border-box}body{margin:0;font:14px system-ui;background:#f6f6f2;color:#292e36;display:flex;flex-direction:column;height:100dvh}
header{display:flex;align-items:center;gap:10px 20px;flex-wrap:wrap;padding:10px 20px;background:#192723;color:#fff}
strong{color:#ffcf9e}[data-state=approved] strong{color:#92ebbe}
details{margin-left:auto;font-size:13px}summary{cursor:pointer}code{overflow-wrap:anywhere}
main{margin:auto;width:min(540px,90vw);line-height:1.6}iframe{border:0;width:100%;flex:1}
</style><body data-state="${approved ? "approved":"blocked"}">
<header><strong>${label}</strong><span>Local trust registry · ${stamp}</span>
<details><summary>Verification details</summary>
<p>SHA-256 <code>${escape(result.review.sha256)}</code></p>
<p>${escape(result.review.why)} The lesson badge records its build status. This check uses the registry available when opened.</p>
</details></header>${content}</body></html>`;
  return { page, lesson: approved ? bytes : null, sha256: result.review.sha256 };
}

export const reviewPage = (input, options) => openReview(input, options).page;
