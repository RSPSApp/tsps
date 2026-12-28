// Run after `yarn install`: node --test tests/dialogue-step-ids.test.cjs
// A transcript step gets a new id when its place in the page changes. A plugin that still asks for the
// old one says nothing about it: the condition falls through and the side effect never runs. So every
// step id a plugin compares with has to exist.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const ts = require("typescript");

const SERVER = path.resolve(__dirname, "..");
const PLUGINS = path.join(SERVER, "plugins");
const COMPARISONS = new Set([ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken,
  ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken]);
/** Transcript ids have six characters. Longer ones are names a plugin gives to steps of its own. */
const TRANSCRIPT_ID = /^[\w-]{6}$/;

function filesIn(folder, extension) {
  return fs.readdirSync(folder, { recursive: true }).filter((file) => file.endsWith(extension)).map((file) => path.join(folder, file));
}

/** The step ids and branch names of the transcripts, and of the plugins' own data files. */
function transcriptIds() {
  const ids = new Set();
  const definitions = ["npc-dialogues.json", "event-dialogues.json"].map((name) => path.join(SERVER, "data/definitions", name));
  for (const file of definitions.concat(filesIn(PLUGINS, ".json"))) {
    for (const [, id] of fs.readFileSync(file, "utf8").matchAll(/"(?:id|condition_id|branch)":\s*"([^"]+)"/g)) ids.add(id);
  }
  return ids;
}

/** The last name of `stepId`, `event.stepId` or `event.step`. */
const lastName = (node) => ts.isPropertyAccessExpression(node) ? node.name.text : ts.isIdentifier(node) ? node.text : "";

/** Whether an expression holds a step's id: `stepId`, `event.stepId`, `step.id`, `event.step?.id`. */
function isStepId(node) {
  const name = lastName(node);
  return name === "stepId" || (name === "id" && ts.isPropertyAccessExpression(node) && /^(?:\w*S|s)tep$/.test(lastName(node.expression)));
}

/** The ids `source` compares a step's id with. */
function idsIn(source) {
  const asked = [], constants = new Map();
  const file = ts.createSourceFile("plugin.js", source, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
  /** The strings of a literal, a list, a Set, a Map's or an object's keys, or a constant that is one of them. */
  const strings = (node, depth = 0) => {
    if (!node || depth > 4) return [];
    if (ts.isStringLiteralLike(node)) return [node];
    if (ts.isIdentifier(node)) return strings(constants.get(node.text), depth + 1);
    if (ts.isSpreadElement(node)) return strings(node.expression, depth + 1);
    if (ts.isArrayLiteralExpression(node)) return node.elements.flatMap((element) => strings(element, depth + 1));
    if (ts.isObjectLiteralExpression(node)) return node.properties.map((property) => property.name).filter((name) => name && (ts.isStringLiteralLike(name) || ts.isIdentifier(name)));
    if (ts.isNewExpression(node) && node.arguments?.length) {
      const [list] = node.arguments;
      if (lastName(node.expression) === "Set") return strings(list, depth + 1);
      if (lastName(node.expression) === "Map" && ts.isArrayLiteralExpression(list)) {
        return list.elements.filter(ts.isArrayLiteralExpression).flatMap((pair) => strings(pair.elements[0], depth + 1));
      }
    }
    return [];
  };
  const declare = (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) constants.set(node.name.text, node.initializer);
    ts.forEachChild(node, declare);
  };
  const ask = (node) => { for (const id of strings(node)) if (TRANSCRIPT_ID.test(id.text)) asked.push({ id: id.text, line: file.getLineAndCharacterOfPosition(id.getStart(file)).line + 1 }); };
  const visit = (node) => {
    if (ts.isBinaryExpression(node) && COMPARISONS.has(node.operatorToken.kind)) {
      if (isStepId(node.left)) ask(node.right);
      if (isStepId(node.right)) ask(node.left);
    } else if (ts.isSwitchStatement(node) && isStepId(node.expression)) {
      for (const clause of node.caseBlock.clauses) if (clause.expression) ask(clause.expression);
    } else if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)
        && ["has", "get", "includes"].includes(node.expression.name.text) && node.arguments[0] && isStepId(node.arguments[0])) {
      ask(node.expression.expression);
    } else if (ts.isElementAccessExpression(node) && isStepId(node.argumentExpression)) ask(node.expression);
    ts.forEachChild(node, visit);
  };
  declare(file);
  visit(file);
  return asked;
}

test("every step id a plugin compares with is in the transcripts, or is a step of the plugins' own", () => {
  const known = transcriptIds();
  const asked = [];
  for (const file of filesIn(PLUGINS, ".js")) {
    const source = fs.readFileSync(file, "utf8");
    for (const [, id] of source.matchAll(/\bid: "([^"]+)"/g)) known.add(id);
    if (!/\bstepId\b|\b[sS]tep\??\.id\b/.test(source)) continue;
    for (const { id, line } of idsIn(source)) asked.push({ id, at: `${path.relative(SERVER, file).replaceAll("\\", "/")}:${line}` });
  }
  assert.ok(asked.length > 1000, `the plugins' ids are found (${asked.length})`);
  assert.deepEqual(asked.filter(({ id }) => !known.has(id)).map(({ id, at }) => `${id} ${at}`), []);
});
