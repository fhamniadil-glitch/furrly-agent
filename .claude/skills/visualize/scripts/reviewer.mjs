#!/usr/bin/env node
import { createPrivateKey, generateKeyPairSync } from "node:crypto";
import { dirname, relative, sep } from "node:path";
import { realpathSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { fingerprint, attest, authenticate } from "../src/review/attestation.mjs";
import { checkReviewRecord } from "../src/review/review-record.mjs";
import { extractStudioConfigFromHtml } from "../src/contracts/embedded.mjs";
import { packRecord } from "../src/review/benchmarks.mjs";

function outsideProject(path) {
  const root = realpathSync(new URL("../",import.meta.url));
  const rel = relative(root,realpathSync(path));
  if (rel !== ".." && !rel.startsWith(".."+sep)) throw Error("Keep private keys outside the project");
}

const [cmd, target, file, role, keyFile] = process.argv.slice(2);
if (cmd === "keygen" && target) {
  outsideProject(dirname(target));
  const {privateKey,publicKey} = generateKeyPairSync("ed25519");
  writeFileSync(target, privateKey.export({type:"pkcs8",format:"pem"}), {mode:0o600,flag:"wx"});
  console.log(JSON.stringify({publicKey:publicKey.export({type:"spki",format:"pem"}),keyId:fingerprint(publicKey)},null,2));
} else if (["sign","verify","pack-sign","pack-verify"].includes(cmd) && target && file) {
  const pack = cmd.startsWith("pack-");
  const record = JSON.parse(readFileSync(file,"utf8"));
  let domain;
  if (pack) {
    domain = target;
    const expected = packRecord(domain);
    if (expected.digest!==record.digest || record.domain!==domain || record.type!==expected.type) throw Error("Wrong benchmark revision");
  } else {
    const html = readFileSync(target);
    checkReviewRecord(html, record);
    domain = extractStudioConfigFromHtml(html.toString()).evidence.domain ?? "general";
  }
  if (cmd.endsWith("sign")) {
    if (!keyFile || (statSync(keyFile).mode & 0o077)) throw Error("Keep your private key outside the repo with owner-only permissions");
    outsideProject(keyFile);
    const key = createPrivateKey(readFileSync(keyFile));
    (record.signatures ??= []).push(attest(record,role,domain,key));
  }
  const status = authenticate(record,domain,undefined,undefined,pack ? ["maintainer"] : undefined);
  if (cmd.endsWith("sign")) writeFileSync(file,JSON.stringify(record,null,2)+"\n");
  console.log(status);
  if (cmd.endsWith("verify") && !status.authenticated) process.exitCode=1;
} else if (cmd === "pack-brief") console.log(JSON.stringify(packRecord(target),null,2));
else throw Error("keygen <path> | sign <lesson> <review> <role> <private-key> | verify <lesson> <review> | pack-brief <domain> | pack-sign <domain> <record> maintainer <key> | pack-verify <domain> <record>");
