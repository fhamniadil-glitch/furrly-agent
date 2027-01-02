// Decides whether a citation can carry a claim. Code can recognise a source that
// never qualifies and make an author explain an unfamiliar one. It cannot tell
// whether a source is right, so reviewers still read every passage.
export const SOURCE_TYPES = {
  standard: "Standards document",
  paper: "Research paper",
  textbook: "Textbook",
  government: "Government or central bank",
  institution: "University or official institution",
  documentation: "Official documentation",
  manufacturer: "Manufacturer",
  patent: "Patent",
  dataset: "Dataset",
  artifact: "Supplied file",
};

// Anyone can edit these, or they summarise other people's work, or a model wrote them.
// Follow their references and cite the original instead.
const BACKGROUND = {
  "an encyclopedia or wiki": ["wikipedia.org", "wikimedia.org", "wikibooks.org", "wikiversity.org", "wiktionary.org", "wikiwand.com",
    "wikidata.org", "dbpedia.org", "fandom.com", "britannica.com", "encyclopedia.com", "grokipedia.com", "citizendium.org", "wikihow.com"],
  "a forum or social site": ["reddit.com", "quora.com", "stackoverflow.com", "stackexchange.com", "superuser.com", "serverfault.com",
    "x.com", "twitter.com", "facebook.com", "instagram.com", "tiktok.com", "linkedin.com", "pinterest.com", "ycombinator.com"],
  "a blog or video platform": ["medium.com", "substack.com", "blogspot.com", "wordpress.com", "tumblr.com", "dev.to", "hashnode.dev",
    "youtube.com", "youtu.be", "vimeo.com"],
  "an AI answer": ["chatgpt.com", "chat.openai.com", "claude.ai", "gemini.google.com", "perplexity.ai", "copilot.microsoft.com", "grok.com"],
  "a summary or study-notes site": ["howstuffworks.com", "geeksforgeeks.org", "w3schools.com", "tutorialspoint.com", "investopedia.com",
    "thoughtco.com", "sparknotes.com", "studocu.com", "coursehero.com", "chegg.com", "scribd.com", "slideshare.net", "quizlet.com"],
};

// Publishers whose type is clear from the address. The first match wins.
const KNOWN = [
  ["paper", ["arxiv.org", "doi.org", "pubmed.ncbi.nlm.nih.gov", "pmc.ncbi.nlm.nih.gov", "dl.acm.org", "ieeexplore.ieee.org",
    "journals.aps.org", "jstor.org", "ntrs.nasa.gov"]],
  ["standard", ["rfc-editor.org", "w3.org", "iso.org", "itu.int", "standards.ieee.org", "ecma-international.org"]],
  ["textbook", ["openstax.org"]],
  ["patent", ["patents.google.com", "uspto.gov", "epo.org"]],
  ["government", ["europa.eu", "bankofengland.co.uk", "who.int", "bipm.org"]],
  ["institution", ["research.google", "imf.org", "worldbank.org", "stlouisfed.org", "cern.ch"]],
  ["documentation", ["docs.oracle.com", "docs.python.org", "developer.mozilla.org", "kernel.org", "nodejs.org", "postgresql.org", "learn.microsoft.com"]],
  ["manufacturer", ["nvidia.com"]],
];

// A saved file has no address, so its title, publisher and location say where it came from.
const NAMED = {
  "an encyclopedia or wiki": /\b(wikipedia|wikimedia|wikibooks|wiktionary|wikihow|grokipedia|britannica|encyclopa?edia|fandom)\b/,
  "a forum or social site": /\b(reddit|quora|stack ?overflow|stack ?exchange|facebook|tiktok|instagram|linkedin)\b/,
  "a blog or video platform": /\b(youtube|substack|tumblr|blog)\b/,
  "an AI answer": /\bchatgpt\b|\b(claude|gemini|copilot|grok|perplexity|gpt-?\d[\w.]*|llm|ai)\b[^.;]{0,24}\b(answer|response|chat|conversation|output|deep research)\b|\bclaude (sonnet|opus|haiku|fable)\b/,
};

// A library lends its readers a copy under its own address: en-wikipedia-org.ezproxy.mit.edu.
const LENT = /^(.+?)\.(?:[\w-]*proxy[\w-]*\..+|[\w-]+\.idm\.oclc\.org)$/;
const undash = host => host.replace(/--|-/g, m => m === "--" ? "-" : ".");

/** One spelling for each site. A trailing dot, capitals, a translated copy or a library's copy still lead to the same page. */
export function canonicalHost(host) {
  const plain = host.toLowerCase().replace(/\.+$/, "");
  if (plain.endsWith(".translate.goog")) return undash(plain.slice(0, -15));
  const lent = plain.match(LENT)?.[1];
  return !lent ? plain : lent.includes(".") ? lent : lent.includes("-") ? undash(lent) : plain;
}

// Where a link was copied from says nothing about the page it leads to.
const TRAIL = /^(utm_\w+|ref|referr?er|source|src|via|from)$/i;
function withoutTrail(url) {
  const kept = [...url.searchParams].filter(([key, value]) => !TRAIL.test(key) || value.includes("/"));
  return url.pathname + (kept.length ? "?" + kept.map(pair => pair.join("=")).join("&") : "");
}

// Which document a source is. The same saved text under another address is not the same source.
export const sourceIdentity = s => [URL.canParse(s.url) ? canonicalHost(new URL(s.url).hostname) + withoutTrail(new URL(s.url)) : s.url ?? null,
  s.sha256 ?? s.revision ?? null];

const under = (host, domain) => host === domain || host.endsWith("." + domain);

function hostType(host) {
  for (const [type, domains] of KNOWN) if (domains.some(d => under(host, d))) return type;
  if (/(^|\.)(gov|mil)(\.[a-z]{2})?$/.test(host)) return "government";
  if (/\.edu(\.[a-z]{2})?$|\.ac\.[a-z]{2}$/.test(host)) return "institution";
  return null;
}

// An archived or proxied copy is still the page it copies.
function backgroundKind(source) {
  // A web page's title may be about Wikipedia. A saved file's title says where it came from.
  const said = [source.url ? "" : source.title, source.publisher, source.url ? "" : source.location].filter(Boolean).join(" . ").toLowerCase();
  for (const [kind, name] of Object.entries(NAMED)) if (name.test(said)) return kind;
  if (source.url && /[\-–—|·]\s*(wikipedia|grokipedia)\b[^\-–—|·]*$/i.test(source.title ?? "")) return "an encyclopedia or wiki";
  const url = source.url ? new URL(source.url) : null;
  const hosts = url ? [canonicalHost(url.hostname)] : [];
  let rest = url ? withoutTrail(url) : "/" + [source.title, source.location, source.revision].filter(Boolean).join(" ").replace(/\s+/g, "/");
  // A proxy may encode the address it wraps more than once.
  for (let i = 0; i < 3; i++) try { rest = decodeURIComponent(rest); } catch { break; }
  for (const [, host] of rest.matchAll(/(?:^|[/=?&])((?:[a-z0-9-]+\.)+[a-z]{2,}\.?)(?=[/:?&#]|$)/gi)) hosts.push(canonicalHost(host));
  for (const [kind, domains] of Object.entries(BACKGROUND)) {
    if (hosts.some(h => domains.some(d => under(h, d)))) return kind;
  }
  return null;
}

/** What a reader sees beside each source. */
export const sourceLabels = sources => Object.fromEntries((sources ?? []).map(s => {
  const { status, type } = classifySource(s);
  return [s.id, status === "credible" ? SOURCE_TYPES[type] : status === "background" ? "Background reading" : ""];
}));

const filled = (v, n) => typeof v === "string" && v.trim().length >= n;

/** Classify one citation as credible, background or undeclared. Never throws on a valid source. */
export function classifySource(source) {
  const background = backgroundKind(source);
  if (background) return { status: "background", type: null, reason: `${source.id} is ${background}. Use it to find the original, then cite that.` };
  if (source.type !== undefined && !Object.hasOwn(SOURCE_TYPES, source.type)) {
    return { status: "undeclared", type: null, reason: `${source.id} has an unknown type. Use one of ${Object.keys(SOURCE_TYPES).join(", ")}.` };
  }
  const found = source.url ? hostType(canonicalHost(new URL(source.url).hostname)) : null;
  if (found) return { status: "credible", type: source.type ?? found, reason: "" };
  // A file somebody supplied, such as a log or their own code, has a maker rather than a publisher.
  if (source.type && filled(source.why, 20) && (filled(source.publisher, 2) || (!source.url && source.type === "artifact"))) return { status: "credible", type: source.type, reason: "" };
  return { status: "undeclared", type: null, reason: source.url
    ? `${source.id} is not a publisher Visualize knows. Give its type, its publisher, and why it can be trusted on this.`
    : `${source.id} has no address. Give one, or its type, its publisher, and why it can be trusted on this. For a file somebody supplied, use the type artifact and say in why who made it.` };
}

/** Explain why a claim's citations cannot carry it, or return null. */
export function citationIssue(claim, sources) {
  const refs = (claim.sources ?? []).map(id => sources.get(id)).filter(Boolean);
  if (!refs.length) return null;
  const rows = refs.map(classifySource);
  const undeclared = rows.find(r => r.status === "undeclared");
  if (undeclared) return undeclared.reason;
  const credible = rows.filter(r => r.status === "credible").length;
  const needed = claim.kind === "disputed" ? 2 : 1;
  if (credible >= needed) return null;
  return `${claim.id} needs ${needed === 2 ? "a credible source for each side" : "a credible source"}. ${rows.find(r => r.status === "background")?.reason ?? ""}`.trim();
}
