#!/usr/bin/env node
import { createCatalog } from "../src/sdk/catalog.mjs";
import { startStdioServer } from "../src/mcp/server.mjs";

const options = process.argv.slice(2);
if (options.some(option => option !== "--include-dist")) {
  process.stderr.write("Usage: node scripts/mcp-server.mjs [--include-dist]\n");
  process.exit(options.includes("--help") ? 0 : 2);
}
const catalog = createCatalog({ includeDist: options.includes("--include-dist") });
process.exitCode = await startStdioServer({ ctx: { catalog } });
