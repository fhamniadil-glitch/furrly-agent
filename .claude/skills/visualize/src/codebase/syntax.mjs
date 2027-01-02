// Keep TypeScript's version-specific API behind one boundary. The analyzed
// project supplies only source strings, never options, plugins or file paths.
import { API } from "typescript/unstable/sync";
import { SyntaxKind as K } from "typescript/unstable/ast";
import typescript from "typescript/package.json" with { type: "json" };
import { limits, sha256 } from "./git.mjs";

export const parserVersion = typescript.version;
const kinds = new Map([
  [K.FunctionDeclaration, "function"], [K.ClassDeclaration, "class"],
  [K.InterfaceDeclaration, "interface"], [K.TypeAliasDeclaration, "type"],
  [K.EnumDeclaration, "enum"],
]);
const has = (node, key) => !!node.modifiers?.some(m => m.kind === key);
const identifier = node => node?.kind === K.Identifier && node.text.length <= 128 &&
  !/[\p{Cf}\p{Cc}]/u.test(node.text) ? node.text : null;
const literal = node => node && [K.StringLiteral, K.NoSubstitutionTemplateLiteral].includes(node.kind)
  ? node.text : null;
const lineAt = (src, position) => src.getLineAndCharacterOfPosition(position).line + 1;

function extract(src, checker) {
  const symbols = [];
  const refs = [];
  const named = new Map();
  const uses = [];
  const line = n => lineAt(src, n.getStart(src));
  const declarations = new Map();
  const binding = (node, data) => {
    const name = identifier(node);
    if (!name) return;
    // Invalid redeclarations have no single trustworthy owner.
    named.set(name, named.has(name) ? null : { node, ...data });
  };
  function declare(node, statement, kind) {
    const isDefault = has(statement, K.DefaultKeyword);
    const name = identifier(node.name) ?? (isDefault ? "default" : null);
    if (!name) return;
    const symbol = {
      name, kind, line: line(node), end: lineAt(src, Math.max(0, node.getEnd() - 1)),
      exported: has(statement, K.ExportKeyword), default: isDefault,
      ...(has(statement, K.DeclareKeyword) || /\.d\.[cm]?ts$/i.test(src.fileName) ||
        ["type", "interface", "enum"].includes(kind) || (node.kind === K.FunctionDeclaration && !node.body)
        ? { noCallTarget: true } : {}),
      digest: sha256(node.getText(src)), calls: [],
    };
    symbols.push(symbol);
    declarations.set(node, name);
    if (!symbol.noCallTarget) binding(node.name, { symbol });
  }
  function reference(node, spec, form, typeOnly = false) {
    const ref = { line: line(node), column: src.getLineAndCharacterOfPosition(node.getStart(src)).character + 1, spec: literal(spec), form, typeOnly, bindings: [], calls: [] };
    refs.push(ref);
    return ref;
  }
  function bindImport(ref, node, imported, typeOnly = false) {
    const local = identifier(node);
    if (!local) return;
    const item = { local, imported, typeOnly: !!(ref.typeOnly || typeOnly) };
    ref.bindings.push(item);
    if (!item.typeOnly) binding(node, { ref, item });
  }
  src.forEachChild(n => {
    if (kinds.has(n.kind)) declare(n, n, kinds.get(n.kind));
    if (n.kind === K.VariableStatement) {
      for (const d of n.declarationList.declarations) {
        declare(d, n, [K.ArrowFunction, K.FunctionExpression].includes(d.initializer?.kind) ? "function" : "variable");
      }
    }
    if (n.kind === K.ImportDeclaration) {
      const clause = n.importClause;
      const ref = reference(n, n.moduleSpecifier, "import", !!clause?.isTypeOnly);
      if (clause?.name) bindImport(ref, clause.name, "default");
      const names = clause?.namedBindings;
      if (names?.kind === K.NamespaceImport) bindImport(ref, names.name, "*");
      for (const el of names?.elements ?? []) bindImport(ref, el.name, identifier(el.propertyName ?? el.name), el.isTypeOnly);
      if (ref.bindings.length && ref.bindings.every(b => b.typeOnly)) ref.typeOnly = true;
    }
    if (n.kind === K.ExportDeclaration && n.moduleSpecifier) {
      const ref = reference(n, n.moduleSpecifier, "re-export", !!n.isTypeOnly);
      if (!n.exportClause) {
        ref.bindings.push({ local: "*", imported: "*", typeOnly: !!n.isTypeOnly });
      } else {
        for (const el of n.exportClause?.elements ?? []) {
          ref.bindings.push({ local: identifier(el.name), imported: identifier(el.propertyName ?? el.name),
            typeOnly: !!(n.isTypeOnly || el.isTypeOnly) });
        }
        if (ref.bindings.length && ref.bindings.every(b => b.typeOnly)) ref.typeOnly = true;
      }
    }
    if (n.kind === K.ExportDeclaration && !n.moduleSpecifier && !n.isTypeOnly && n.exportClause?.elements) {
      for (const el of n.exportClause.elements) {
        if (el.isTypeOnly) continue;
        const local = identifier(el.propertyName ?? el.name);
        const exportedName = identifier(el.name);
        const owner = local && named.get(local);
        if (owner?.symbol && exportedName) {
          owner.symbol.exported = true;
          if (exportedName !== owner.symbol.name) {
            owner.symbol.exportedNames = [...new Set([...(owner.symbol.exportedNames ?? []), exportedName])];
          }
        }
      }
    }
    if (n.kind === K.ExportAssignment && !n.isExportEquals) {
      const local = identifier(n.expression);
      const owner = local && named.get(local);
      if (owner?.symbol) {
        owner.symbol.exported = true;
        owner.symbol.default = true;
      }
    }
    if (n.kind === K.ImportEqualsDeclaration && n.moduleReference?.kind === K.ExternalModuleReference) {
      const ref = reference(n, n.moduleReference.expression, "import-equals", !!n.isTypeOnly);
      bindImport(ref, n.name, "*");
    }
  });

  function visit(n) {
    if (n.kind === K.ImportType) reference(n, n.argument?.literal, "import-type", true);
    if (n.kind === K.CallExpression || n.kind === K.NewExpression) {
      const exp = n.expression;
      if (exp.kind === K.ImportKeyword) {
        reference(n, n.arguments?.[0], "dynamic");
      } else {
        const property = exp.kind === K.PropertyAccessExpression;
        const receiver = property ? exp.expression : exp;
        const name = identifier(receiver);
        if (name && (named.has(name) || (!property && name === "require"))) {
          uses.push({ n, receiver, name, member: property ? identifier(exp.name) : undefined });
        }
      }
    }
    n.forEachChild(visit);
  }
  visit(src);

  // Ask the binder about local identity only. Resolution across files is a
  // separate, conservative operation. A nested parameter can shadow an import.
  if (uses.length) {
    const originals = [...named.values()].filter(Boolean);
    const ids = checker.getSymbolAtLocation([...originals.map(d => d.node), ...uses.map(u => u.receiver)]);
    originals.forEach((decl, i) => { decl.id = ids[i]?.id; });
    for (const [i, { n, name, member }] of uses.entries()) {
      const id = ids[originals.length + i]?.id;
      const owner = named.get(name);
      if (name === "require" && id == null && !named.has(name) && member === undefined && n.kind === K.CallExpression) {
        reference(n, n.arguments?.length === 1 ? n.arguments[0] : null, "require");
        continue;
      }
      if (!owner || id == null || id !== owner.id) continue;
      const call = { line: line(n), local: name };
      for (let parent = n.parent; parent && parent !== src; parent = parent.parent) {
        if (declarations.has(parent)) { call.within = declarations.get(parent); break; }
        if ([K.FunctionDeclaration, K.FunctionExpression, K.ArrowFunction, K.MethodDeclaration,
          K.GetAccessor, K.SetAccessor, K.Constructor].includes(parent.kind) &&
            !(parent.parent?.initializer === parent && declarations.has(parent.parent))) {
          call.nested = true;
          break;
        }
      }
      if (owner.symbol && member === undefined) owner.symbol.calls.push(call);
      if (owner.ref && (member === undefined ? owner.item.imported !== "*" : member && owner.item.imported === "*")) {
        owner.ref.calls.push({ ...call, imported: member ?? owner.item.imported });
      }
    }
  }
  return { symbols, refs: refs.sort((a, b) => a.line - b.line || a.column - b.column), diagnostics: [] };
}

const extension = path => path.match(/(?:\.d)?\.[^.]+$/i)[0].toLowerCase();
export const parseKey = (path, file) => file.oid + extension(path);

export function parseSnapshots({ before, after, blobs }) {
  const paths = new Map();
  const files = new Map();
  let bytes = 0;
  for (const side of [before, after]) for (const [path, file] of side.files) {
    if (/\.py$/i.test(path)) continue;
    const key = parseKey(path, file);
    if (paths.has(key)) continue;
    bytes += file.size;
    if (bytes > limits.totalBytes) throw new Error("Parser input exceeds 24 MiB. Narrow the comparison with --scope.");
    const virtual = "/v/f" + paths.size + extension(path);
    files.set(virtual, blobs.get(file.oid).text);
    paths.set(key, virtual);
  }
  if (!paths.size) return new Map();
  const config = "/v/tsconfig.json";
  files.set(config, JSON.stringify({
    files: [...paths.values()].map(p => p.slice(3)),
    compilerOptions: {
      allowJs: true, noResolve: true, noEmit: true, noLib: true, types: [],
      jsx: "preserve", moduleDetection: "force",
    },
  }));
  const api = new API({ fs: {
    fileExists: path => files.has(path),
    directoryExists: path => path === "/" || path === "/v",
    readFile: path => files.get(path) ?? null,
    getAccessibleEntries: () => ({ files: [], directories: [] }),
    realpath: path => path,
  } });
  let snapshot;
  try {
    snapshot = api.updateSnapshot({ openProjects: [config] });
    const project = snapshot.getProjects()[0];
    const errors = new Map();
    for (const d of project.program.getSyntacticDiagnostics()) {
      if (!errors.has(d.fileName)) errors.set(d.fileName, []);
      errors.get(d.fileName).push(d);
    }
    const parsed = new Map();
    for (const [key, path] of paths) {
      const src = project.program.getSourceFile(path);
      if (!src) throw new Error("The installed TypeScript parser skipped a supported virtual file.");
      const diagnostics = errors.get(path)?.map(d => ({ line: lineAt(src, d.pos), code: d.code }));
      if (diagnostics?.length) parsed.set(key, { symbols: [], refs: [], diagnostics });
      else parsed.set(key, extract(src, project.checker));
    }
    return parsed;
  } finally {
    try { snapshot?.dispose(); } finally { api.close(); }
  }
}

// A model file on its own, for the evidence gate. The parser knows a number from a
// comment, a pattern, a template or a string, and reads every way of writing one.
const seen = new Map();
export function numbersInCode(text) {
  if (seen.has(text)) return seen.get(text);
  const files = new Map([["/v/model.mjs", text], ["/v/tsconfig.json", JSON.stringify({ files: ["model.mjs"],
    compilerOptions: { allowJs: true, noResolve: true, noEmit: true, noLib: true, types: [], moduleDetection: "force" } })]]);
  const api = new API({ fs: {
    fileExists: path => files.has(path), directoryExists: path => path === "/" || path === "/v", readFile: path => files.get(path) ?? null,
    getAccessibleEntries: () => ({ files: [], directories: [] }), realpath: path => path,
  } });
  let snapshot;
  try {
    snapshot = api.updateSnapshot({ openProjects: ["/v/tsconfig.json"] });
    const { program } = snapshot.getProjects()[0], src = program.getSourceFile("/v/model.mjs");
    const broken = program.getSyntacticDiagnostics()[0];
    if (broken) throw new Error("model.mjs has a syntax error on line " + lineAt(src, broken.pos) + ".");
    const found = [];
    const visit = (n, parent) => {
      if (n.kind === K.NumericLiteral || n.kind === K.BigIntLiteral) {
        const negative = parent?.kind === K.PrefixUnaryExpression && parent.operator === K.MinusToken;
        const call = parent?.kind === K.CallExpression && parent.expression !== n && parent.expression.name?.text;
        const role = ["toFixed", "toPrecision"].includes(call) ? "digits"
          : parent?.kind === K.BinaryExpression && parent.right === n && parent.operatorToken.kind === K.SlashToken ? "divisor" : "value";
        found.push({ value: Number(n.text.replace(/n$/, "")) * (negative ? -1 : 1), role });
      }
      n.forEachChild(child => visit(child, n));
    };
    visit(src);
    seen.set(text, found);
    return found;
  } finally {
    try { snapshot?.dispose(); } finally { api.close(); }
  }
}
