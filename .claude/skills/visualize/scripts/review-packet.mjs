#!/usr/bin/env node
import { parseArgs } from "node:util";
import { dirname, resolve } from "node:path";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { checkPacketNotes, renderPacket, reviewPacket } from "../src/review/packet.mjs";

function read(file, limit = 2) {
  const stat = statSync(file);
  if (!stat.isFile() || stat.size > limit * 1024 * 1024) throw Error("Choose a regular file up to " + limit + " MiB.");
  return readFileSync(file);
}

try {
  const string = { type: "string" };
  const { positionals, values } = parseArgs({ allowPositionals: true, options: {
    out: string, sources: string, review: string, "check-notes": string,
  } });
  const notes = values["check-notes"];
  if (positionals.length !== 1 || (notes && (values.out || values.review)) ||
      (values.out !== undefined && !values.out.endsWith(".html"))) {
    throw Error("Use review-packet.mjs <page.html> [--sources <dir>] [--review <record.json>] [--out <new.html> | --check-notes <notes.json>]");
  }
  const bytes = read(positionals[0], 25);
  if (notes) {
    console.log(JSON.stringify(checkPacketNotes(bytes, JSON.parse(read(notes)), values.sources), null, 2));
  } else {
    const packet = reviewPacket(bytes, {
      reviewBytes: values.review ? read(values.review) : undefined,
      sourcesDir: values.sources,
    });
    if (values.out) {
      const page = renderPacket(packet);
      mkdirSync(dirname(values.out), { recursive: true });
      writeFileSync(values.out, page, { flag: "wx" });
      console.log("Offline expert review · " + resolve(values.out));
    } else console.log(JSON.stringify(packet, null, 2));
  }
} catch (err) {
  console.error("Review packet — " + err.message);
  process.exitCode = 1;
}
