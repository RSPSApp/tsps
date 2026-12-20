// Run: node --test tests/player-sdk-namespace-docs.test.cjs
//
// The namespace rules are in the docs and linked from AGENTS.md, API.md and bot-scripts.md; the worked example in the bot-building flow
// only calls methods that exist in the groups it names; a script gets neither sdk.plan nor sdk.admin.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
require("../dist/Server").Server.installProductionPathResolver();
const Groups = require("../plugins/player-sdk/runtime/Groups.PlayerSdk");
const { PlayerSDK } = require("../plugins/player-sdk/runtime/Sdk.PlayerSdk");
const { PlayerActions } = require("../plugins/player-sdk/runtime/PlayerActions.PlayerSdk");

const read = (...parts) => fs.readFileSync(path.join(__dirname, "..", ...parts), "utf8");
const ANCHOR = "the-namespaces-what-is-and-is-not-allowed";

test("player-sdk.md states the rules per namespace, the decision table and what is left", () => {
  const doc = read("docs/player-sdk.md");
  assert.ok(doc.includes("## The namespaces: what is and is not allowed"));
  for (const heading of ["### `sdk.plan`: the orchestrator", "### `sdk.admin`: the agent MCP's own", "### Script, plan, `sdk.admin` or a client group?", "### What is left: no open debt, the remaining server reads and their reasons"]) assert.ok(doc.includes(heading), heading);
  for (const group of ["`sdk.client.read`", "`sdk.client.queries`", "`sdk.client.write`", "`sdk.client.actions`"]) assert.ok(doc.includes(`| ${group} |`), `${group} has a row in the rules table`);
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
  const missing = [...example.matchAll(/sdk\.client\.(read|queries|write|actions)\.(\w+)/g)].filter(([, group, name]) => !layout[group].has(name)).map(([all]) => all);
  assert.deepEqual(missing, []);
});

test("a script gets neither sdk.plan nor sdk.admin", () => {
  const { scriptView } = require("../plugins/player-sdk/runtime/Script.PlayerSdk");
  const view = scriptView({ allowAnyPlayer: true, read: {}, write: {}, queries: {}, actions: {}, get plan() { throw new Error("plan"); }, get admin() { throw new Error("admin"); } });
  assert.throws(() => view.plan);
  assert.throws(() => view.admin);
});

// ---------------------------------------------------------------------------------------
// The guides' and skills' examples, checked offline (no server): every grouped call names a method of its group, no example
// uses a flat call that moved into a group, every `scripts/agents/mcp` line is one tool with one JSON object its schema takes,
// and every example plan normalizes as sdk.plan would save it.
// ---------------------------------------------------------------------------------------

const z = require("zod");
const REPO = path.join(__dirname, "..", "..");
const GUIDES = [
  "server/docs/agents/bot-scripts.md", "server/docs/agents/testing.md", "server/docs/agents/bot-deployment.md",
  ".agents/skills/tsps-bot-scripts/SKILL.md", ".agents/skills/tsps-bot-scripts-mcp/SKILL.md", ".agents/skills/tsps-bot-script-from-rsprox/SKILL.md",
];

let mcpSchemas = null;
/** Every agent MCP tool's input schema, from the tool modules themselves (a stub server records what they register). */
function toolSchemas() {
  if (mcpSchemas) return mcpSchemas;
  mcpSchemas = new Map();
  const { createContext } = require("../plugins/agent/mcp/Context.AgentMcp");
  const ctx = createContext({}, { registerTool: (name, definition) => mcpSchemas.set(name, definition.inputSchema ?? {}) });
  const dir = path.join(__dirname, "..", "plugins", "agent", "mcp");
  for (const file of fs.readdirSync(dir).filter((name) => /\.AgentMcp\.js$/.test(name) && name !== "Context.AgentMcp.js")) {
    const register = require(path.join(dir, file));
    try {
      if (typeof register === "function") register(ctx, { emit() {}, areas: {}, build: {}, terrain: {}, styles: {}, objectsIn() {} }, () => {});
    } catch {
      // a module that needs a live world to register (Perf); the guides do not call its tools
    }
  }
  return mcpSchemas;
}

const fences = (text) => [...text.matchAll(/^```(\w*)\n([\s\S]*?)^```/gm)].map(([, lang, body]) => ({ lang, body }));

/** Every problem in one guide's examples; empty when it is right. */
function checkExamples(text, { layout = Groups.layout(PlayerSDK, PlayerActions), moved = Groups.flatNames(PlayerSDK, PlayerActions), schemas = toolSchemas() } = {}) {
  const problems = [];
  for (const [call, group, name] of text.matchAll(/\bsdk\.client\.(read|queries|write|actions)\.(\w+)/g)) if (!layout[group].has(name)) problems.push(`${call}: no such method in sdk.client.${group}`);
  const buckets = require("../plugins/player-sdk/data/DataBuckets.PlayerSdk").entriesOf();
  for (const [call, bucket, name] of text.matchAll(/\bsdk\.data\.(cache|db|server)\.(\w+)/g)) if (!buckets[bucket].includes(name)) problems.push(`${call}: no such entry in sdk.data.${bucket}`);
  for (const [call, name] of text.matchAll(/\bsdk\.(\w+)\s*\(/g)) if (moved.has(name)) problems.push(`${call}): a flat call, now sdk.client.${moved.get(name)}`);
  for (const { lang, body } of fences(text)) {
    for (const line of body.split("\n")) {
      const at = line.indexOf("scripts/agents/mcp ");
      if (at < 0 || line.trimStart().startsWith("#")) continue;
      const rest = line.slice(at + "scripts/agents/mcp ".length).replace(/\s+#.*$/, "").trim();
      const match = /^(--list|[a-z_]+)(?:\s+'([^']*)')?$/.exec(rest);
      if (!match) { problems.push(`mcp line is not "<tool> '<one JSON object>'": ${rest.slice(0, 80)}`); continue; }
      const [, tool, json] = match;
      if (tool === "--list") continue;
      if (!schemas.has(tool)) { problems.push(`mcp ${tool}: no such agent MCP tool`); continue; }
      let args = {};
      try { args = json === undefined ? {} : JSON.parse(json); } catch (error) { problems.push(`mcp ${tool}: arguments are not JSON (${error.message})`); continue; }
      const parsed = z.object(schemas.get(tool)).strict().safeParse(args);
      if (!parsed.success) problems.push(`mcp ${tool}: ${parsed.error.issues.map((issue) => `${issue.path.join(".") || "(args)"}: ${issue.message}`).join("; ")}`);
    }
    if (lang === "json" && /"rows"\s*:/.test(body)) {
      try {
        require("../plugins/player-sdk/plan/Plans.PlayerSdk").normalize(JSON.parse(body), { scripts: null });
      } catch (error) {
        problems.push(`example plan: ${error.message}`);
      }
    }
  }
  return problems;
}

test("the guides' and skills' examples call real grouped methods, real MCP tools with valid arguments, and valid plans", () => {
  const counts = {};
  for (const guide of GUIDES) {
    const text = fs.readFileSync(path.join(REPO, guide), "utf8");
    assert.deepEqual(checkExamples(text), [], guide);
    counts[guide] = [...text.matchAll(/\bsdk\.(client\.(read|queries|write|actions)|data)\.\w+/g)].length + fences(text).length;
  }
  for (const [guide, count] of Object.entries(counts)) assert.ok(count > 0, `${guide} has no examples left to check`);
  const quick = fs.readFileSync(path.join(REPO, GUIDES[0]), "utf8");
  const start = quick.slice(quick.indexOf("## Quick start: one script, end to end"));
  assert.ok(/scripts\/agents\/mcp execute_code '/.test(start) && /"op":"run"/.test(start) && /```json\n\{[\s\S]*"rows"/.test(start), "the quick start keeps its execute_code call, its bot_plan run and its solo plan");
});

test("the examples check catches a removed method, a flat call, op outside the JSON, a bad argument and a broken plan", () => {
  const cases = [
    ["`sdk.client.read.isInventoryFull()`", /isInventoryFull: no such method/],
    ["`sdk.getInventory()`", /flat call, now sdk\.client\.read\.getInventory/],
    ["```bash\nscripts/agents/mcp bot_plan op run '{\"players\":[\"t1\"]}'\n```", /not "<tool> '<one JSON object>'"/],
    ["```bash\nscripts/agents/mcp bot_plan '{\"op\":\"launch\"}'\n```", /mcp bot_plan: op/],
    ["```bash\nscripts/agents/mcp login '{\"username\":\"t1\",\"pasword\":\"x\"}'\n```", /mcp login: .*pasword/],
    ["```bash\nscripts/agents/mcp no_such_tool '{}'\n```", /no such agent MCP tool/],
    ["```bash\nscripts/agents/mcp login '{username:t1}'\n```", /not JSON/],
    ["```json\n{ \"id\": \"x_solo\", \"rows\": [] }\n```", /example plan/],
  ];
  for (const [text, pattern] of cases) {
    const problems = checkExamples(text);
    assert.ok(problems.some((problem) => pattern.test(problem)), `${text}: ${JSON.stringify(problems)}`);
  }
});
