import { createHash, createPublicKey, sign, verify } from "node:crypto";
import { readFileSync } from "node:fs";

const canonical = value => {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object") return "{" + Object.keys(value).sort()
    .map(k => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}";
  return JSON.stringify(value);
};

export function registry() {
  // Always from the checker checkout, never from the submitted page or PR.
  return JSON.parse(readFileSync(new URL("../../trust/reviewers.json",import.meta.url),"utf8")).reviewers;
}
export function fingerprint(key) {
  const publicKey = key.type === "public" ? key : createPublicKey(key);
  if (publicKey.asymmetricKeyType !== "ed25519") throw Error("Expected an Ed25519 key");
  return createHash("sha256").update(publicKey.export({type:"spki",format:"der"})).digest("hex");
}
function payload(record, header) {
  const {signatures, ...body} = record;
  return Buffer.from(canonical({purpose:"visualize-review-v1",body,header}));
}
export function attest(record,role,domain,key,at=new Date().toISOString()) {
  const header = {role,domain,at,keyId:fingerprint(key)};
  return {...header,signature:sign(null,payload(record,header),key).toString("base64")};
}
const knownRoles = ["conceptual", "visual", "maintainer"];
const validList = (list, accept) => Array.isArray(list) && list.length > 0 &&
  new Set(list).size === list.length && list.every(accept);
const personId = owner => owner.id.normalize("NFKC").trim().toLowerCase();
const realDate = value => typeof value === "string" &&
  /^\d{4}-\d\d-\d\d(?:T\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d))?$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value.slice(0,10)).toISOString().startsWith(value.slice(0,10));

function registeredKeys(reviewers) {
  if (!Array.isArray(reviewers)) throw Error("Invalid reviewer registry");
  const keys = new Map();
  for (const owner of reviewers) {
    if (typeof owner?.id !== "string" || !personId(owner) ||
        !validList(owner.roles, role => knownRoles.includes(role)) ||
        !validList(owner.domains, name => typeof name === "string" && /^[a-z][a-z0-9-]{0,79}$/.test(name)) ||
        (owner.revoked !== undefined && typeof owner.revoked !== "boolean") ||
        !realDate(owner.validFrom) || !realDate(owner.expires) || Date.parse(owner.validFrom) >= Date.parse(owner.expires)) {
      throw Error("Invalid reviewer registration");
    }
    const id = fingerprint(owner.publicKey);
    if (keys.has(id)) throw Error("Duplicate reviewer key");
    keys.set(id, owner);
  }
  return keys;
}

// Count eligible people, not keys. Availability is not an endorsement.
export function reviewerCoverage(domain, reviewers = registry(), now = new Date().toISOString()) {
  if (!realDate(now)) throw Error("Invalid review date");
  const eligible = Object.fromEntries(knownRoles.map(role => [role, new Set()]));
  for (const owner of registeredKeys(reviewers).values()) {
    if (owner.revoked || !owner.domains.includes(domain) || Date.parse(owner.validFrom) > Date.parse(now) ||
        Date.parse(owner.expires) <= Date.parse(now)) continue;
    for (const role of owner.roles) eligible[role].add(personId(owner));
  }
  const { conceptual, visual, maintainer } = eligible;
  const independentPair = conceptual.size > 0 && visual.size > 0 && new Set([...conceptual, ...visual]).size > 1;
  return { conceptual: conceptual.size, visual: visual.size, maintainer: maintainer.size, independentPair };
}

export function authenticate(record, domain, reviewers=registry(), now=new Date().toISOString(), roles=["conceptual","visual"]) {
  if (!validList(roles, role => knownRoles.includes(role)) || !realDate(now)) throw Error("Invalid review scope or date");
  const registrations = registeredKeys(reviewers);
  const signed = record.signatures ?? [];
  if (!Array.isArray(signed)) throw Error("Invalid signature list");
  const found = new Set(), people = new Set(), keys = new Set();
  const approved = [];
  for (const {signature,...header} of signed) {
    const {keyId,role,at} = header;
    const owner = registrations.get(keyId);
    if (owner?.revoked) throw Object.assign(Error("Untrusted key, domain or role for " + role), {reviewCode:"revoked"});
    if (!owner || !owner.id || !owner.roles?.includes(role) ||
        !owner.domains?.includes(domain) || domain !== header.domain || !roles.includes(role)) {
      throw Error("Untrusted key, domain or role for " + role);
    }
    if (!realDate(at) || Date.parse(at)>Date.parse(now) ||
        !(Date.parse(owner.validFrom)<=Date.parse(at) && Date.parse(owner.expires)>Date.parse(now))) {
      throw Object.assign(Error("Reviewer signature or registration outside validity period"), {reviewCode:"expired"});
    }
    if (people.has(personId(owner)) || keys.has(keyId) || found.has(role)) throw Error("Distinct reviewers and roles required");
    if (typeof signature!=="string" || !/^[A-Za-z0-9+/]{86}==$/.test(signature) || !verify(null,payload(record,header),owner.publicKey,Buffer.from(signature,"base64"))) {
      throw Error("Invalid signature for " + role);
    }
    found.add(role); people.add(personId(owner)); keys.add(keyId);
    approved.push({id:owner.id,role,keyId});
  }
  return {authenticated:roles.every(role=>found.has(role)),approved};
}
