// Run: node --test tests/player-sdk-namespace-docs.test.cjs
//
// The namespace rules are in the docs and linked from AGENTS.md, API.md and bot-scripts.md; the worked example in the bot-building flow
// only calls methods that exist in the groups it names; a script gets neither sdk.plan nor sdk.admin.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
require("../dist/Server").Server.installProductionPathResolver();
const Groups = require("../plugins/player-sdk/Groups.PlayerSdk");
const { PlayerSDK } = require("../plugins/player-sdk/Sdk.PlayerSdk");
const { PlayerActions } = require("../plugins/player-sdk/PlayerActions.PlayerSdk");

const read = (...parts) => fs.readFileSync(path.join(__dirname, "..", ...parts), "utf8");
const ANCHOR = "the-namespaces-what-is-and-is-not-allowed";

test("player-sdk.md states the rules per namespace, the decision table and what is left", () => {
  const doc = read("docs/player-sdk.md");
  assert.ok(doc.includes("## The namespaces: what is and is not allowed"));
  for (const heading of ["### `sdk.plan`: the orchestrator", "### `sdk.admin`: the agent MCP's own", "### Script, plan, `sdk.admin` or a client group?", "### What is left: no open debt, the remaining server reads and their reasons"]) assert.ok(doc.includes(heading), heading);
  for (const group of ["`sdk.read`", "`sdk.queries`", "`sdk.write`", "`sdk.actions`"]) assert.ok(doc.includes(`| ${group} |`), `${group} has a row in the rules table`);
});

test("AGENTS.md, API.md and bot-scripts.md link to the rules", () => {
  assert.ok(fs.readFileSync(path.join(__dirname, "../../AGENTS.md"), "utf8").includes(ANCHOR));
  assert.ok(read("plugins/player-sdk/API.md").includes(ANCHOR));
  assert.ok(read("docs/agents/bot-scripts.md").includes(ANCHOR));
});

test("the bot-building flow's worked script only calls methods that exist in the group it names", () => {
  const doc = read("docs/agents/bot-scripts.md");
  const example = doc.slice(doc.indexOf("// plugins/bots/bot-scripts/ChopAndDropScript.plugin.js"), doc.indexOf("Never put an axe"));
  const layout = Groups.layout(PlayerSDK, PlayerActions);
  const missing = [...example.matchAll(/sdk\.(read|queries|write|actions)\.(\w+)/g)].filter(([, group, name]) => !layout[group].has(name)).map(([all]) => all);
  assert.deepEqual(missing, []);
});

test("a script gets neither sdk.plan nor sdk.admin", () => {
  const { scriptView } = require("../plugins/player-sdk/Script.PlayerSdk");
  const view = scriptView({ allowAnyPlayer: true, read: {}, write: {}, queries: {}, actions: {}, get plan() { throw new Error("plan"); }, get admin() { throw new Error("admin"); } });
  assert.throws(() => view.plan);
  assert.throws(() => view.admin);
});
