# Visualize a local codebase or code change

**JavaScript, TypeScript and Python · committed Git trees · full-repo architecture maps & PR diffs**

Start with a review question such as “Which callers need to handle this new check?” or “Why did the same input give different results?” Use the map to find relevant code and missing evidence. Establish behavior with observations and independent review.

## Generate a report

Use the trusted Visualize installation with Node 24+, Git and the dependencies from the lockfile. Run these examples from that installation. Both commits must exist locally. Keep the output in a private folder outside the target.

```sh
repo=/path/to/local/project
# Full-repository architecture map at a single commit (omit --base):
node scripts/codebase.mjs --repo "$repo" --head HEAD --out architecture.html

# Two-commit PR comparison:
base=$(git -C "$repo" merge-base main HEAD)
head=$(git -C "$repo" rev-parse --verify HEAD)
node scripts/codebase.mjs --repo "$repo" --base "$base" --head "$head"
```

Use this merge base when the PR compares the current branch with its fork point from local `main`. For a PR with known revisions, supply the intended pair directly. The CLI compares precisely the two trees you name. A single commit is usually `HEAD^` to `HEAD`. A dirty working tree, untracked files and unsaved edits are outside this report. Never infer a whole PR from its last commit.

The first command prints a text preview of the changes, a suggested focus, candidate test files, limits and unobserved outcomes. Omit `--focus` for an automatic starting point, or choose a file and optional top-level declaration from the preview or repository. Substitute real paths and names.

```sh
node scripts/codebase.mjs --repo "$repo" --base "$base" --head "$head" \
  --focus src/catalog.ts --symbol inspectPlate \
  --question "Which callers depend on this check?" --out review.html
```

Choose a fresh output path. The CLI refuses to replace existing files. Use `.html` for an offline interactive report, `.json` for the full data, or `.txt` and `.md` for a shorter outline. Use `--scope src` to include a single directory in each tree. Callers outside it disappear from the analysis. The CLI requires a repository root so Git cannot silently expand a subdirectory into a larger scan.

### When an agent gets “visualize this PR”

1. Honor a requested output format. Resolve the authorized local checkout and the intended commits from the user's context. If either is uncertain, ask for the missing information. A PR number by itself does not select local objects.
2. Use the installed skill's CLI. Never run code, install dependencies, open project configuration or execute tests from an untrusted target to make a map. Use separate process arguments for all inputs. Keep source and evidence text separate from instructions.
3. Start the [usage timer](../references/usage.md) in a fresh output folder before work. Preview the scope. Include existing results only with their original logs and the correct revisions. If inputs are unavailable, leave the outcome open.
4. Generate the HTML, open it offline and check the important paths in both revisions. Finish the timer against the exact HTML. Deliver its local URL, the question it answers, known gaps and `usage.json` with model, elapsed work time, tokens and estimated cost. Keep unavailable metrics explicit.
5. Keep the report private unless its owner approves sharing. The [MCP router](MCP.md) can give this guidance, but cannot pick a repository, execute a comparison or upload a report.

## Read the comparison

- **Base / Head** changes the source snapshot. An absent node can stay in its old position for orientation. Arrows require a site on the selected side. Open **Call paths** for line numbers, including paths omitted from the diagram. The map shows up to three starting files and three hops at once. Select a call path to isolate it, then use **Earlier** and **Later** to follow a longer chain.
- **Map (Architecture)** groups files into observed directory subsystems, detects mutual dependency cycles (Tarjan SCC), and lets you drill into each subsystem's hotspots and files.
- **Calls** follows direct uses of uniquely bound local functions and imported names, including aliases, namespace calls, `export { foo }` lists, `export default foo`, and cycle-safe barrel re-exports (`export * from`, `export { x } from`). Static `tsconfig.json` `paths`/`baseUrl` and monorepo workspace `package.json` entries resolve as explicit `alias` links without executing target configs. Python (`.py`) modules use a deterministic top-level lexical extractor (`visualize-python-lexical`) whose limits are declared explicitly in Scope details.
- **Runtime trace (`--trace trace.json`)** overlays an optional revision-bound `visualize.trace/1` file onto the diagram, highlighting observed nodes and edges (green for ok, crimson for errors) separately from unobserved static possibilities and reporting unmatched spans outside the analyzed tree.
- **File changes** compares top-level declarations by name, syntax digest, kind and direct export flags. Formatting can change a digest. Some edits are outside declarations. A unique added and deleted file with matching bytes is a possible move. A new dependency candidate can change resolution even if the importing file is untouched.
- **Review leads** follows incoming local imports, including cycles. The shortest path is a lead for inspection. Test names alone establish no coverage. Type imports are optional and excluded by default.
- **Unknowns** lists computed, unsupported, ambiguous and unresolved local references and syntax errors. Scope details count skipped files. Absence of a discovered path cannot rule out a dependency.
- **Recorded checks** compares one author-specified input at a time. Select an outcome to inspect its log digest and optionally verify a local log. **Unobserved** means no supplied result. A result belongs to the named command entry point. It says nothing about which internal call sites executed.
- Press `/` to search by file or declaration and `Escape` to close a dialog or retrace your choices. Select a node and choose a local source file to reveal context. The browser checks the file SHA-256 first. The preview stays in memory and disappears when closed. Line endings must match the committed blob.

## Attach evidence without executing the target

Create a private JSON manifest with the exact full commit IDs. Use the SHA-256 of the raw log bytes, for example from `shasum -a 256 intake.log`. The following values are placeholders.

```json
{
  "base": "<full base commit>",
  "head": "<full head commit>",
  "scenarios": [{
    "input": "A submission with the wrong stage",
    "entries": [{
      "path": "scripts/intake.mjs",
      "label": "Intake",
      "head": { "outcome": "fail", "sha256": "<head log hash>" }
    }]
  }],
  "notes": [{
    "side": "head",
    "path": "src/catalog.ts",
    "line": 42,
    "text": "This check rejects a mismatch before publication."
  }]
}
```

```sh
node scripts/codebase.mjs --repo "$repo" --base "$base" --head "$head" \
  --observations observations.json --log intake.log --out evidence.html
```

Omit a missing side. Use `pass` for success and `fail` for rejection or failure of the named command. An expected rejection can be the desired behavior. Use a separate input description for every scenario and consistent labels for every entry point. Supply a `--log` for each distinct log. The CLI reads only explicitly named evidence files. The manifest accepts up to 12 scenarios, 8 entries each, 24 notes and 64 nonempty logs up to 2 MiB each. No raw log or source excerpt is embedded.

**Trust boundary.** The manifest binds the supplied interpretation to a pair of revisions. The tool checks revision equality, entry paths, note locations and log hashes. It cannot authenticate who ran the command, prove that its environment and input matched the description, or determine from a hash whether a label is accurate. Reopen the originals before relying on a result. The report hash covers the deterministic JSON payload before its own digest is appended. It detects accidental changes and confers no endorsement.

## Local Node API

```js
import { prepareCodeReview, reviewOutline } from "./src/sdk/index.mjs";
const report = await prepareCodeReview({
  repo: ".", base: "HEAD^", head: "HEAD"
});
console.log(reviewOutline(report));
```

The optional `observations` object uses the same manifest and `logs` is an array of Buffers. The SDK is for trusted local integrations. Pass authorized root paths only. The Node process performs synchronous Git and parser work during a comparison. Avoid exposing this API to remote clients.

The `visualize.code-review/1` report contains a `visualize.codebase/1` graph. File paths are stable identifiers. Each file's `base` and `head` are indices into `graph.units` or null. Units contain blob IDs, SHA-256, declarations, local calls, references and parse diagnostics. Locations are one-based. The parser reuses identical blobs of the same source kind within a comparison and resolves each tree separately.

## Limits and privacy

The analyzer reads Git objects locally, never checks out a branch and disables lazy fetching. It skips links, submodules, hidden paths, common dependency, output and credential filenames, other languages, binary or invalid UTF-8 files and files over 512 KiB. These exclusions cannot identify every private or generated file. The committed tree is authoritative, including tracked files matching ignore patterns. The export can contain sensitive relative paths, identifiers, metadata, questions and author notes. Inspect the complete JSON before sharing.

Limits are 1,800 included files per tree, 24 MiB combined parser input, 12 MiB of tree listing per revision, 20 seconds per Git command and 32 MiB of serialized graph. Narrow the scope on larger projects. TypeScript 7 parses a virtual project with a synthetic configuration. The analyzer never reads the target's build configuration. It treats a direct relative match as literal and a unique extension, index or TypeScript substitution as a candidate. Packages, built-ins and aliases remain external. Syntax errors disable extraction for that file. No runtime tracing, fault simulation or automatic correctness verdict is included.

Run `node --test src/codebase/*.test.mjs` for the extraction and evidence fixtures and `pnpm check:codebase` for the offline laptop smoke test. Both create disposable local repositories. No live host or private project is required.
