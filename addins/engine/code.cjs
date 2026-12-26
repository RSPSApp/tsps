"use strict";

// Reading and combining code. `parts` lists what an addin can extend in a file of main, `extension` what an extend file changes,
// and `rewrite` puts calls to the runtime (runtime.js) into main's code, in memory. Lines keep their number, so stack traces match.

const typescript = require("./typescript.cjs");

const isCode = (file) => /\.(?:[cm]?js|jsx|tsx?)$/.test(file) && !/\.d\.ts$/.test(file);

function parse(source, file) {
  const ts = typescript();
  const kind = /\.tsx$/.test(file) ? ts.ScriptKind.TSX : /\.ts$/.test(file) ? ts.ScriptKind.TS : ts.ScriptKind.JSX;
  return ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, kind);
}

/** The first syntax error of a file as a sentence, or null. */
function syntaxError(source, file) {
  const tree = parse(source, file);
  const [first] = tree.parseDiagnostics ?? [];
  if (!first) return null;
  const at = tree.getLineAndCharacterOfPosition(first.start ?? 0);
  return `line ${at.line + 1}: ${typescript().flattenDiagnosticMessageText(first.messageText, " ")}`;
}

/** TypeScript to the JavaScript that Node runs. */
function compile(source, file) {
  const ts = typescript();
  if (!/\.tsx?$/.test(file)) return source;
  return ts.transpileModule(source, {
    fileName: file,
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, experimentalDecorators: true, esModuleInterop: true },
  }).outputText;
}

const unwrap = (node) => {
  const ts = typescript();
  while (node && (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression?.(node))) node = node.expression;
  return node;
};
const nameOf = (name) => name && (typescript().isIdentifier(name) || typescript().isStringLiteralLike(name) || typescript().isNumericLiteral(name)) ? name.text : null;
const has = (node, kind) => Boolean(node.modifiers?.some((modifier) => modifier.kind === kind));

/** `exports.x = value`, `module.exports.x = value` or `Class.x = value` at the top of a file: [owner, x, value]. */
function assignment(statement) {
  const ts = typescript();
  if (!ts.isExpressionStatement(statement)) return null;
  const node = statement.expression;
  if (!ts.isBinaryExpression(node) || node.operatorToken.kind !== ts.SyntaxKind.EqualsToken) return null;
  if (!ts.isPropertyAccessExpression(node.left)) return null;
  return [node.left.expression.getText(), node.left.name.text, node.right];
}

/**
 * Everything named at the top of a file: Map name -> { kind, node, value }.
 * kind: "function", "value", "class", "method" ("Class.x"), "field" ("Class.x"), "export" ("exports.x"), "name" (readable only).
 */
function parts(tree) {
  const ts = typescript();
  const found = new Map();
  const add = (name, part) => { if (name && !found.has(name)) found.set(name, part); };
  const addClass = (name, node) => {
    add(name, { kind: "class", node });
    for (const member of node.members) {
      const key = nameOf(member.name);
      if (!key) continue;
      const isStatic = has(member, ts.SyntaxKind.StaticKeyword);
      if (ts.isMethodDeclaration(member) && member.body || ts.isGetAccessor(member)) add(`${name}.${key}`, { kind: "method", node: member });
      else if (ts.isPropertyDeclaration(member) && isStatic && member.initializer) add(`${name}.${key}`, { kind: "field", node: member, value: member.initializer });
    }
  };
  for (const statement of tree.statements) {
    if (ts.isFunctionDeclaration(statement)) {
      if (statement.name && statement.body) add(statement.name.text, { kind: "function", node: statement });
    } else if (ts.isClassDeclaration(statement)) {
      if (statement.name) addClass(statement.name.text, statement);
    } else if (ts.isEnumDeclaration(statement)) {
      add(statement.name.text, { kind: "name", node: statement });
    } else if (ts.isVariableStatement(statement)) {
      if (has(statement, ts.SyntaxKind.DeclareKeyword)) continue;
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name)) {
          const value = unwrap(declaration.initializer);
          if (value && ts.isClassExpression(value)) addClass(declaration.name.text, value);
          else add(declaration.name.text, { kind: declaration.initializer ? "value" : "name", node: declaration, value: declaration.initializer });
        } else {
          for (const element of declaration.name.elements) if (element.name && ts.isIdentifier(element.name)) add(element.name.text, { kind: "name", node: declaration });
        }
      }
    } else {
      const set = assignment(statement);
      if (!set) continue;
      const [owner, name, value] = set;
      if (owner === "module" && name === "exports") {
        addExports(unwrap(value));
        continue;
      }
      if (owner === "module.exports") add(`exports.${name}`, { kind: "export", node: statement });
      else if (owner === "exports") {
        // Compiled TypeScript: `export const X = 1` became `exports.X = 1`; `exports.X = X` only exports a name.
        const plain = ts.isIdentifier(value) && value.text === name || ts.isVoidExpression(value) || ts.isBinaryExpression(value) && value.left.getText().startsWith("exports.");
        if (!plain) add(name, { kind: "value", node: statement, value, read: `exports.${name}` });
        add(`exports.${name}`, { kind: "export", node: statement });
      } else if (found.get(owner)?.kind === "class") add(`${owner}.${name}`, { kind: "field", node: statement, value });
    }
  }
  return found;

  function addExports(node) {
    if (!node || !ts.isObjectLiteralExpression(node)) return;
    for (const property of node.properties) add(property.name && `exports.${nameOf(property.name)}`, { kind: "export", node: property });
  }
}

/** The names an extend file changes: the keys of the object that its exported function returns. */
function extension(source, file) {
  const ts = typescript();
  const tree = parse(source, file);
  let factory = null;
  const functions = new Map();
  for (const statement of tree.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name) functions.set(statement.name.text, statement);
    if (ts.isExportAssignment(statement)) factory = unwrap(statement.expression);
    else if (ts.isFunctionDeclaration(statement) && has(statement, ts.SyntaxKind.DefaultKeyword)) factory = statement;
    else if (ts.isExpressionStatement(statement) && ts.isBinaryExpression(statement.expression) && statement.expression.left.getText() === "module.exports") factory = unwrap(statement.expression.right);
  }
  if (factory && ts.isIdentifier(factory)) factory = functions.get(factory.text);
  if (!factory || !(ts.isArrowFunction(factory) || ts.isFunctionExpression(factory) || ts.isFunctionDeclaration(factory))) {
    throw new Error("must export one function: module.exports = (main) => ({ ... })");
  }
  let result = unwrap(factory.body);
  if (ts.isBlock(result)) {
    const returned = result.statements.filter(ts.isReturnStatement).at(-1);
    result = unwrap(returned?.expression);
  }
  if (!result || !ts.isObjectLiteralExpression(result)) throw new Error("must return the changes as an object written out in the file: (main) => ({ name() {} })");
  return result.properties.map((property) => {
    const key = nameOf(property.name);
    if (!key) throw new Error(`write every changed name out; "${property.getText().slice(0, 40)}" can't be read before the file runs`);
    return key;
  });
}

/** Why `key` can't be extended in a file with these parts, or null. */
function refusal(found, key) {
  const part = found.get(key);
  if (!part) return `"${key}" doesn't exist there`;
  if (part.kind === "class") return `"${key}" is a class; extend its methods as "${key}.method"`;
  if (part.kind === "name") return `"${key}" has no value of its own there`;
  return null;
}

/** Whether a file uses import or export, rather than require. */
function isModule(source, file) {
  const ts = typescript();
  return parse(source, file).statements.some((statement) => ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement) || ts.isExportAssignment(statement) || has(statement, ts.SyntaxKind.ExportKeyword));
}

/** The text of one part, for a fingerprint. */
const textOf = (part) => part.node.getText().replace(/\r\n/g, "\n");

/**
 * Main's code with calls to the runtime for `keys`. `open(live)` gives the code that creates the runtime from the list of names;
 * `ref` is how the code reaches it.
 */
function rewrite(source, file, keys, { ref, open }) {
  const ts = typescript();
  const tree = parse(source, file);
  const found = parts(tree);
  const edits = [];
  const insert = (at, text) => edits.push([at, at, text]);
  const wrap = (node, key) => {
    insert(node.getStart(), `${ref}.value(${JSON.stringify(key)}, (`);
    insert(node.end, "))");
  };
  const classes = new Map();
  const exported = [];
  let head = "";
  for (const key of keys) {
    const part = found.get(key);
    if (!part) continue;
    if (part.kind === "function") head += `${key}=${ref}.fn(${JSON.stringify(key)},${key});`;
    else if (part.kind === "value" || part.kind === "field") wrap(part.value, key);
    else if (part.kind === "export") exported.push(key);
    else if (part.kind === "method") {
      const owner = key.slice(0, key.lastIndexOf("."));
      classes.set(owner, [...classes.get(owner) ?? [], key]);
    }
  }
  for (const [name, members] of classes) {
    let statement = found.get(name).node;
    while (statement.parent !== tree) statement = statement.parent;
    insert(statement.end, `;${ref}.members(${JSON.stringify(name)},${name},${JSON.stringify(members)});`);
  }
  const live = [...found].filter(([name, part]) => !name.includes(".") && part.kind !== "export")
    .map(([name, part]) => `${JSON.stringify(name)}:()=>${part.read ?? name}`).join(",");
  const first = tree.statements.find((statement) => !(ts.isExpressionStatement(statement) && ts.isStringLiteral(statement.expression)));
  const start = first ? first.getStart() : source.length;
  insert(start, `${open(`{${live}}`)}${head}`);
  let output = source;
  // From the end to the start; at one place, the head goes first.
  edits.map((edit, order) => [...edit, order]).sort((a, b) => b[0] - a[0] || a[3] - b[3])
    .forEach(([from, to, text]) => { output = output.slice(0, from) + text + output.slice(to); });
  if (exported.length) output += `\n;${ref}.finish(module.exports,${JSON.stringify(exported)});`;
  return output;
}

module.exports = { isCode, isModule, parse, parts, extension, refusal, textOf, rewrite, compile, syntaxError };
