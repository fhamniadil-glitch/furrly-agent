// Replay only the published prompts. This is a post-selection regression
// check, independent of the skill chosen by a real host in a fresh chat.
import { execFileSync } from "node:child_process";
import { isDeepStrictEqual } from "node:util";
import { fileURLToPath } from "node:url";
import { handleJsonRpcMessage } from "../../src/mcp/server.mjs";
import { createCatalog } from "../../src/sdk/catalog.mjs";
import { routeTopicWithCatalog } from "../../src/sdk/routing.mjs";

export function checkOffline(trial) {
  const cli = fileURLToPath(new URL("../inspect-lesson.mjs", import.meta.url));
  const catalog = createCatalog();
  const counts = { use: 0, skip: 0, judge: 0 };
  const failures = [];
  const cases = trial.cases.map(({ id, prompt, group }) => {
    const args = { prompt };
    const sdk = routeTopicWithCatalog(catalog, args);
    const { result } = handleJsonRpcMessage({
      jsonrpc: "2.0", id, method: "tools/call", params: { name: "route_topic", arguments: args },
    });
    const output = execFileSync(process.execPath, [cli, "--topic", prompt],
      { encoding: "utf8", timeout: 15000, maxBuffer: 256 * 1024 });
    const expected = group === "judge" ? null : group === "skip" ? ["skip"] : ["inspect", "build"];
    counts[group]++;
    const parity = !result?.isError && isDeepStrictEqual(JSON.parse(output), sdk)
      && isDeepStrictEqual(result?.structuredContent, sdk);
    if (!parity || (expected && !expected.includes(sdk.action))) failures.push(id);
    const { engine, muted, mode } = sdk.routing;
    return { id, group, expected, action: sdk.action, parity,
      ...(sdk.action === "skip" ? {} : { engine, mode, muted }) };
  });
  return { hostSelection: "unmeasured", suiteSha256: trial.suiteSha256, counts, cases, failures };
}
