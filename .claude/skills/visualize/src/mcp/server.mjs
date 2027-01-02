// Stdio only. One session per process. Keep diagnostics off stdout.
import { once } from "node:events";
import { createCatalog, CatalogError } from "../sdk/catalog.mjs";
import {
  TOOL_DEFINITIONS, RESOURCE_DEFINITIONS, RESOURCE_TEMPLATES, PROMPT_DEFINITIONS,
  callTool, readResource, getPrompt,
} from "./tools.mjs";

export const SERVER_INFO = { name: "visualize", version: "1.0.0" };
const protocols = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const MAX_REQUEST = 64 * 1024;
const MAX_RESPONSE = 256 * 1024;

function rpcError(id, code, message) {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

export function handleJsonRpcMessage(msg, ctx = {}) {
  if (msg?.jsonrpc !== "2.0" || typeof msg.method !== "string" ||
      (msg.id !== undefined && typeof msg.id !== "string" && !Number.isSafeInteger(msg.id))) {
    return rpcError(null, -32600, "Invalid JSON-RPC request");
  }
  const { id, method, params = {} } = msg;
  if (id === undefined) {
    if (method === "notifications/initialized" && ctx.phase === "negotiated") ctx.phase = "ready";
    return null;
  }
  if (!params || Array.isArray(params) || typeof params !== "object") return rpcError(id, -32602, "Invalid params");
  const ok = result => ({ jsonrpc: "2.0", id, result });
  try {
    if (method === "ping") return ok({});
    if (method === "initialize") {
      if (ctx.phase && ctx.phase !== "new") return rpcError(id, -32600, "Already initialized");
      if (typeof params.protocolVersion !== "string") return rpcError(id, -32602, "Supply protocolVersion");
      ctx.phase = "negotiated";
      return ok({
        protocolVersion: protocols.includes(params.protocolVersion) ? params.protocolVersion : protocols[0],
        serverInfo: SERVER_INFO,
        capabilities: { tools: {}, resources: {}, prompts: {} },
      });
    }
    if (ctx.phase === "new") return rpcError(id, -32002, "Initialize the session first");
    ctx.catalog ??= createCatalog(ctx);
    switch (method) {
      case "tools/list": return ok({ tools: TOOL_DEFINITIONS });
      case "tools/call": return ok(callTool(params.name, params.arguments === undefined ? {} : params.arguments, ctx));
      case "resources/list": return ok({ resources: RESOURCE_DEFINITIONS });
      case "resources/templates/list": return ok({ resourceTemplates: RESOURCE_TEMPLATES });
      case "resources/read": {
        if (typeof params.uri !== "string") return rpcError(id, -32602, "Supply a resource URI");
        return ok(readResource(params.uri, ctx));
      }
      case "prompts/list": return ok({ prompts: PROMPT_DEFINITIONS });
      case "prompts/get": return ok(getPrompt(params.name, params.arguments));
      default: return rpcError(id, -32601, "Unknown method");
    }
  } catch (err) {
    if (err instanceof CatalogError) {
      return rpcError(id, err.code === "INVALID_PARAMS" ? -32602 : -32002, err.message);
    }
    return rpcError(id, -32603, "Unable to read lesson metadata");
  }
}

// Accept legacy Content-Length frames as well as standard newline JSON.
// Retain incomplete UTF-8 as bytes and bound the pending frame before parsing.
async function* messages(input) {
  let pending = Buffer.alloc(0);
  for await (const chunk of input) {
    pending = Buffer.concat([pending, chunk]);
    while (pending.length) {
      const newline = pending.indexOf(10);
      if (newline < 0 && pending.length <= MAX_REQUEST) break;
      const legacy = /^Content-(Length|Type):/i.test(pending.subarray(0, 15).toString("ascii"));
      let start = 0, size = newline;
      if (legacy) {
        const end = pending.indexOf("\r\n\r\n");
        if (end < 0 && pending.length <= 1024) break;
        const lines = end < 0 || end > 1024 ? [] : pending.subarray(0, end).toString("latin1").split("\r\n");
        const lengths = lines.filter(line => /^Content-Length:/i.test(line));
        const length = lengths.length === 1 && /^Content-Length:[ \t]*(\d+)[ \t]*$/i.exec(lengths[0]);
        if (!length || !lines.every(line => /^[a-z0-9-]+:[\t -~]*$/i.test(line))) {
          yield { legacy, error: "Invalid Content-Length frame", fatal: true };
          return;
        }
        start = end + 4;
        size = Number(length[1]);
      }
      if (size < 0 || size > MAX_REQUEST) {
        yield { legacy, error: "Request exceeds 64 KiB", fatal: true };
        return;
      }
      if (pending.length < start + size) break;
      const raw = pending.subarray(start, start + size);
      pending = pending.subarray(start + size + (legacy ? 0 : 1));
      if (raw.length === 0 || (!legacy && raw.toString("utf8").trim() === "")) continue;
      try {
        const msg = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw));
        yield { legacy, msg };
      } catch { yield { legacy, error: "Invalid JSON" }; }
    }
  }
  if (pending.length) yield { error: "Incomplete request", fatal: true };
}

export async function startStdioServer({ input = process.stdin, output = process.stdout, ctx = {} } = {}) {
  const session = { ...ctx, phase: "new" };
  for await (const { msg, legacy, error, fatal } of messages(input)) {
    const payload = error ? rpcError(null, -32700, error) : handleJsonRpcMessage(msg, session);
    if (!payload) continue;
    let json = JSON.stringify(payload);
    if (Buffer.byteLength(json) > MAX_RESPONSE) {
      json = JSON.stringify(rpcError(payload.id, -32000, "Response exceeds 256 KiB. Use a narrower query."));
    }
    const frame = legacy ? `Content-Length: ${Buffer.byteLength(json)}\r\n\r\n${json}` : json + "\n";
    if (!output.write(frame)) await once(output, "drain");
    if (fatal) return 1;
  }
  return 0;
}
