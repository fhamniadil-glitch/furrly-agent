#!/usr/bin/env node
import { main } from "./legacy/export-drawing-svg.mjs";
import { isMain } from "./lib/main.mjs";
export * from "./legacy/export-drawing-svg.mjs";
if (isMain(import.meta.url)) await main();
