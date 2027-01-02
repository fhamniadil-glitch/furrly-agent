#!/usr/bin/env node
// Explicit local file arguments only. No browser-supplied paths or uploads.
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { openReview } from "../src/review/viewer.mjs";

const [lesson, source, review, author] = process.argv.slice(2);
if (!author) throw Error("Usage: node scripts/review-viewer.mjs lesson.html spec.json review.json author");
const path = "/" + randomUUID();
// Only bytes that passed the latest check are served, at an address that names
// their digest. Editing the file, or opening another tab, cannot change what a
// page that already says "verified" displays.
let verified = null;
const server = createServer((req,res) => {
  const lessonPath = verified && path + "/" + verified.sha256;
  const known = req.url === path || req.url === lessonPath;
  if (req.method !== "GET" || req.headers.host !== "127.0.0.1:" + server.address().port || !known) {
    res.writeHead(404).end();
    return;
  }
  res.setHeader("Cache-Control","no-store");
  res.setHeader("Referrer-Policy","no-referrer");
  res.setHeader("X-Content-Type-Options","nosniff");
  if (req.url === lessonPath) {
    // Opened on its own, the lesson could leave for another site. The shell stops that.
    if ((req.headers["sec-fetch-dest"] ?? "iframe") !== "iframe") {
      res.writeHead(403,{"Content-Type":"text/plain"}).end("Open the review page instead.");
      return;
    }
    res.writeHead(200,{
      "Content-Type":"text/html; charset=utf-8",
      "Content-Security-Policy":"sandbox allow-scripts; frame-ancestors 'self'",
    }).end(verified.bytes);
    return;
  }
  res.setHeader("X-Frame-Options","DENY");
  verified = null;
  try {
    const result = openReview(readFileSync(lesson), {
      spec: JSON.parse(readFileSync(source,"utf8")), recordBytes: readFileSync(review), author,
    }, sha256 => path + "/" + sha256);
    verified = result.lesson && { bytes: result.lesson, sha256: result.sha256 };
    res.writeHead(200,{"Content-Type":"text/html; charset=utf-8"}).end(result.page);
  } catch {
    res.writeHead(400,{"Content-Type":"text/plain"}).end("Unable to verify. Check the lesson, spec, review and trust registry.");
  }
});
server.listen(0,"127.0.0.1",()=>console.log("http://127.0.0.1:" + server.address().port + path));
