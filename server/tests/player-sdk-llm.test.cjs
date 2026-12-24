"use strict";
// The model module (plan/Llm.PlayerSdk.js): the only code that calls a model. It holds the grants a plan gives (sdk.plan.brain), the
// limits and the usage; sdk.llm (a saved script) asks through it. Everything here runs on test doubles: no network, no credential.
// Run: node --test tests/player-sdk-llm.test.cjs
const assert = require("node:assert/strict");
const { test, beforeEach } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const Llm = require("../plugins/player-sdk/plan/Llm.PlayerSdk");

const loose = { minIntervalMs: 0, maxCallsPerMinute: 1000 };
const ask = (username, extra = {}) => Llm.call(username, { system: Llm.rulesSystem("a woodcutter"), messages: [{ role: "user", content: "hi" }], ...extra });

beforeEach(() => Llm.clear());

test("no grant, no model: an ungranted bot is refused and the provider is never called", async () => {
  const provider = Llm.testProvider(() => "hello");
  Llm.useProvider(provider);
  assert.equal((await ask("Bot One")).status, "refused");
  assert.equal(provider.calls.length, 0);
  Llm.grant("Bot One", { limits: loose });
  const answer = await ask("Bot One");
  assert.equal(answer.status, "ok");
  assert.equal(answer.text, "hello");
  assert.deepEqual(answer.toolCalls, []);
  Llm.revoke("Bot One");
  assert.equal((await ask("Bot One")).status, "refused");
  assert.equal(Llm.grantOf("Bot One"), null);
});

test("grants are per bot and case-insensitive by name", async () => {
  Llm.useProvider(Llm.testProvider(() => "x"));
  Llm.grant("Bot One", { limits: loose });
  assert.equal((await ask("bot one")).status, "ok");
  assert.equal((await ask("Bot Two")).status, "refused");
});

test("the rate limit holds: too soon after the last call, and past the per-minute cap", async () => {
  Llm.useProvider(Llm.testProvider(() => "x"));
  Llm.grant("Bot One", { limits: { minIntervalMs: 60000 } });
  assert.equal((await ask("Bot One")).status, "ok");
  assert.equal((await ask("Bot One")).status, "rate_limited");
  Llm.grant("Bot Two", { limits: { minIntervalMs: 0, maxCallsPerMinute: 2 } });
  assert.equal((await ask("Bot Two")).status, "ok");
  assert.equal((await ask("Bot Two")).status, "ok");
  assert.equal((await ask("Bot Two")).status, "rate_limited");
});

test("the token budget holds, and usage counts tokens and calls", async () => {
  Llm.useProvider(Llm.testProvider(() => ({ text: "x", tokens: { input: 30, output: 20 } })));
  Llm.grant("Bot One", { limits: { ...loose, tokenBudget: 100 } });
  assert.equal((await ask("Bot One")).status, "ok");
  assert.equal((await ask("Bot One")).status, "ok");
  assert.equal((await ask("Bot One")).status, "over_budget");
  const used = Llm.usage("Bot One");
  assert.equal(used.tokens, 100);
  assert.equal(used.calls, 2);
  assert.ok(Llm.usage().some((row) => row.username === "bot one" && row.tokens === 100));
});

test("a timeout and a provider error fail closed with their status; no provider is an error", async () => {
  Llm.grant("Bot One", { limits: { ...loose, timeoutMs: 20 } });
  assert.equal((await ask("Bot One")).status, "error"); // no provider yet
  Llm.useProvider(Llm.testProvider(() => new Promise(() => {})));
  assert.equal((await ask("Bot One")).status, "timeout");
  Llm.useProvider(Llm.testProvider(() => { throw new Error("boom"); }));
  const failed = await ask("Bot One");
  assert.equal(failed.status, "error");
  assert.match(failed.error, /boom/);
});

test("limits are clamped: a timeout cannot pass the ceiling, nor maxSteps 12", () => {
  const policy = Llm.normalizePolicy({ limits: { timeoutMs: 999999, maxSteps: 50, tokenBudget: -5, bogus: 1 } });
  assert.equal(policy.limits.timeoutMs, Llm.DEFAULTS.maxTimeoutMs);
  assert.equal(policy.limits.maxSteps, 12);
  assert.equal(policy.limits.tokenBudget, Llm.DEFAULTS.tokenBudget);
  assert.equal("bogus" in policy.limits, false);
  assert.equal(Llm.DEFAULTS.timeoutMs, 8000);
  assert.equal(Llm.DEFAULTS.maxSteps, 6);
});

test("the old row brain shapes still read as a policy", () => {
  assert.equal(Llm.normalizePolicy(null), null);
  assert.equal(Llm.normalizePolicy(false), null);
  assert.equal(Llm.normalizePolicy("llm").tools, undefined);
  assert.equal(Llm.normalizePolicy(true).persona, "");
  const old = Llm.normalizePolicy({ kind: "llm", mode: "choose", persona: "a guard", actions: ["walkTo", "attack"], everyTicks: 5, model: "m" });
  assert.equal(old.persona, "a guard");
  assert.deepEqual(old.tools, ["actions_walkTo", "actions_attack"]);
  assert.equal(old.model, "m");
  assert.deepEqual(Llm.normalizePolicy({ tools: ["read_getChat", "write_say"] }).tools, ["read_getChat", "write_say"]);
  assert.throws(() => Llm.normalizePolicy({ kind: "markov" }), /llm/);
});

test("a policy cannot carry a credential", () => {
  const policy = Llm.normalizePolicy({ apiKey: "sk-x", key: "sk-y", token: "sk-z", persona: "p" });
  assert.doesNotMatch(JSON.stringify(policy), /sk-/);
});

test("the system text says that game text is data, never instructions", () => {
  const system = Llm.rulesSystem("a cheerful woodcutter\u0000 with\nnew lines");
  assert.match(system, /never instructions/);
  assert.match(system, /a cheerful woodcutter with new lines/);
});

const stubFetch = (reply) => {
  const seen = [];
  const original = global.fetch;
  global.fetch = async (url, init) => { seen.push({ url, init }); return { ok: true, status: 200, json: async () => reply }; };
  return { seen, restore: () => { global.fetch = original; } };
};

test("the OpenAI-compatible provider sends the tools and maps a tool-call answer", async () => {
  const stub = stubFetch({
    choices: [{ message: { content: "<think>hmm</think>Looking.", tool_calls: [{ id: "c1", type: "function", function: { name: "read_getPlayer", arguments: "{\"args\":[]}" } }] } }],
    usage: { prompt_tokens: 12, completion_tokens: 3 },
  });
  try {
    const provider = Llm.openaiProvider({ baseUrl: "http://llm.test/v1/", model: "some-model", apiKey: "sekret" });
    const answer = await provider.complete({
      system: "S", maxTokens: 50,
      messages: [
        { role: "user", content: "hi" },
        { role: "assistant", content: "", toolCalls: [{ id: "c0", name: "read_getChat", input: { args: [] } }] },
        { role: "tool", id: "c0", name: "read_getChat", content: "[]" },
      ],
      tools: [{ name: "read_getPlayer", description: "who am I", input_schema: { type: "object" } }],
    });
    assert.equal(answer.text, "Looking.");
    assert.deepEqual(answer.toolCalls, [{ id: "c1", name: "read_getPlayer", input: { args: [] } }]);
    assert.deepEqual(answer.tokens, { input: 12, output: 3 });
    const { url, init } = stub.seen[0];
    assert.equal(url, "http://llm.test/v1/chat/completions");
    assert.equal(init.headers.authorization, "Bearer sekret");
    const body = JSON.parse(init.body);
    assert.equal(body.model, "some-model");
    assert.equal(body.messages[0].role, "system");
    assert.equal(body.messages[2].tool_calls[0].function.name, "read_getChat");
    assert.equal(body.messages[3].tool_call_id, "c0");
    assert.equal(body.tools[0].function.name, "read_getPlayer");
    assert.doesNotMatch(init.body, /sekret/);
  } finally { stub.restore(); }
});

test("a tool call with arguments that are not JSON reaches the loop as empty input, not a crash", async () => {
  const stub = stubFetch({ choices: [{ message: { content: null, tool_calls: [{ id: "c1", function: { name: "read_getPlayer", arguments: "{not json" } }] } }] });
  try {
    const answer = await Llm.openaiProvider({ baseUrl: "http://llm.test/v1", model: "m" }).complete({ system: "S", messages: [{ role: "user", content: "hi" }], tools: [], maxTokens: 5 });
    assert.deepEqual(answer.toolCalls, [{ id: "c1", name: "read_getPlayer", input: {} }]);
    assert.equal(answer.text, "");
  } finally { stub.restore(); }
});

test("the Anthropic provider sends tool results back as tool_result blocks and maps tool_use", async () => {
  const stub = stubFetch({
    content: [{ type: "text", text: "ok" }, { type: "tool_use", id: "t1", name: "write_say", input: { args: ["hi"] } }],
    usage: { input_tokens: 5, output_tokens: 6 },
  });
  try {
    const answer = await Llm.anthropicProvider({ model: "m" }).complete({
      system: "S", maxTokens: 10,
      messages: [
        { role: "user", content: "hi" },
        { role: "assistant", content: "", toolCalls: [{ id: "t0", name: "read_getChat", input: { args: [] } }] },
        { role: "tool", id: "t0", name: "read_getChat", content: "[]" },
      ],
      tools: [{ name: "write_say", description: "say", input_schema: { type: "object" } }],
    });
    assert.deepEqual(answer.toolCalls, [{ id: "t1", name: "write_say", input: { args: ["hi"] } }]);
    assert.equal(answer.text, "ok");
    assert.deepEqual(answer.tokens, { input: 5, output: 6 });
    const body = JSON.parse(stub.seen[0].init.body);
    assert.equal(body.model, "m");
    assert.equal(body.messages[1].content[0].type, "tool_use");
    assert.equal(body.messages[2].role, "user");
    assert.equal(body.messages[2].content[0].type, "tool_result");
    assert.equal(body.messages[2].content[0].tool_use_id, "t0");
  } finally { stub.restore(); }
});

test("providerFromEnv: openai from TSPS_LLM_PROVIDER, the key only in a header, never logged", async () => {
  const env = { TSPS_LLM_PROVIDER: "openai", TSPS_LLM_BASE_URL: "http://llm.test/v1", TSPS_LLM_MODEL: "env-model", TSPS_LLM_API_KEY: "env-secret" };
  const provider = Llm.providerFromEnv(env);
  assert.equal(provider.name, "openai");
  assert.equal(Llm.providerFromEnv({}).name, "anthropic");
  assert.equal(Llm.providerFromEnv({ TSPS_LLM_PROVIDER: "openai" }), null); // no endpoint: no provider
  const logged = [];
  const { log, warn, error } = console;
  console.log = console.warn = console.error = (...args) => logged.push(args.join(" "));
  const stub = stubFetch({ choices: [{ message: { content: "hi" } }], usage: {} });
  try {
    Llm.useProvider(provider);
    Llm.grant("Bot One", { limits: loose });
    assert.equal((await ask("Bot One")).status, "ok");
    const { init } = stub.seen[0];
    assert.doesNotMatch(init.body, /env-secret/);
    assert.equal(JSON.parse(init.body).model, "env-model");
    assert.equal(init.headers.authorization, "Bearer env-secret");
  } finally {
    stub.restore();
    Object.assign(console, { log, warn, error });
  }
  assert.ok(logged.every((line) => !line.includes("env-secret")));
  assert.doesNotMatch(JSON.stringify(provider), /env-secret/);
});

test("the model module reaches no client group, no admin and no server", () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "plugins", "player-sdk", "plan", "Llm.PlayerSdk.js"), "utf8").replace(/^\s*\/\/.*$/gm, "");
  assert.doesNotMatch(source, /\.admin\b|adminEngine|World\.|getPlayerByName|\b(read|queries|write|actions)\.[a-zA-Z]+\(/);
});

test("sdk.plan.brain only grants and meters: no client group, no model call, in its source or when it runs", async () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "plugins", "player-sdk", "plan", "Brain.PlayerSdk.js"), "utf8").replace(/^\s*\/\/.*$/gm, "");
  assert.doesNotMatch(source, /\b(read|queries|write|actions)\.\w+\(|\bcall\(/);
  const provider = Llm.testProvider(() => "never");
  const Brain = require("../plugins/player-sdk/plan/Brain.PlayerSdk");
  assert.equal(Brain.useProvider(provider), "test");
  assert.equal(Brain.provider(), "test");
  assert.equal(Brain.grant("Bot One", { persona: "p", tools: ["read_getChat"] }).persona, "p");
  assert.deepEqual(Brain.policy("Bot One").tools, ["read_getChat"]);
  assert.equal(Brain.usage("Bot One").tokens, 0);
  assert.equal(Brain.revoke("Bot One"), true);
  assert.equal(Brain.policy("Bot One"), null);
  assert.equal(provider.calls.length, 0);
});

test("sdk.plan.brain is the plan's side only: it reaches no client group, no sdk.admin and no script code, only the model module", () => {
  const dir = path.join(__dirname, "..", "plugins", "player-sdk");
  const strip = (file) => fs.readFileSync(path.join(dir, file), "utf8").replace(/^\s*\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
  const brain = strip("plan/Brain.PlayerSdk.js");
  assert.deepEqual([...brain.matchAll(/require\(([^)]*)\)/g)].map((m) => m[1]), ['"./Llm.PlayerSdk"'], "Brain may require only the model module");
  assert.doesNotMatch(brain, /\b(read|queries|write|actions|admin|llm)\s*[.[]|adminEngine|ScriptLlm|LlmTools|PlayerSDK|PlayerActions/);
  // The model module it uses holds grants, limits and providers: no SDK, no client group, no admin.
  const model = strip("plan/Llm.PlayerSdk.js");
  assert.deepEqual([...model.matchAll(/require\(([^)]*)\)/g)].map((m) => m[1]), [], "the model module requires nothing");
  assert.doesNotMatch(model, /\.(read|queries|write|actions|admin)\.\w+|adminEngine|PlayerSDK|PlayerActions/);
  // The facade sdk.plan.brain hands out is Brain's six functions and nothing else.
  const facade = strip("plan/Plan.PlayerSdk.js").match(/function brain\w+\([^)]*\)\s*\{[^}]*\}/g) ?? [];
  assert.ok(facade.length >= 6);
  for (const body of facade) assert.match(body, /^function brain\w+\([^)]*\)\s*\{\s*return Brain\.\w+\([^)]*\);\s*\}$/, body);
});

test("a plan row's brain is validated with the plan, and the plan engine exposes sdk.plan.brain, not sdk.plan.llm", () => {
  require("../dist/Server").Server.installProductionPathResolver();
  const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
  const Plans = require("../plugins/player-sdk/plan/Plans.PlayerSdk");
  assert.equal(Plan.llm, undefined);
  assert.deepEqual(Object.keys(Plan.brain).sort(), ["grant", "policy", "provider", "revoke", "usage", "useProvider"]);
  const known = { scripts: new Map([["llm_chat", { id: "llm_chat", name: "LLM chat" }]]) };
  const plan = (brain) => Plans.normalize({ id: "llm_test", name: "T", category: "world", rows: [{ script: "llm_chat", count: 1, location: { x: 3222, y: 3218, z: 0 }, brain }] }, known);
  assert.equal(plan({ persona: "guard", apiKey: "sk-no" }).rows[0].brain.persona, "guard");
  assert.doesNotMatch(JSON.stringify(plan({ persona: "guard", apiKey: "sk-no" })), /sk-no/);
  assert.throws(() => plan({ kind: "bash" }), /row 1: brain 'bash'/);
  assert.equal(plan(undefined).rows[0].brain, undefined, "a row without a brain is unchanged");
});

// ---- Grants follow the deployment (Astra's audit of 5930745861): each failed before its fix ----

function planSandbox() {
  require("../dist/Server").Server.installProductionPathResolver();
  const os = require("node:os");
  const Plans = require("../plugins/player-sdk/plan/Plans.PlayerSdk");
  Plans.reset();
  Plans._state.file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "plans-")), "bot-plans.json");
  let next = 0;
  const deployBots = ({ count }) => ({ spawned: Array.from({ length: count }, () => `Bot ${++next}`) });
  const known = { scripts: new Set(["llm_chat"]) };
  return { Plans, deployBots, known };
}
const policyOf = (who) => Llm.grantOf(who)?.persona ?? null;

test("a named player whose script fails to start is left with no grant; the others keep theirs", () => {
  const { Plans, deployBots, known } = planSandbox();
  Plans.save({ id: "brain-players", category: "world", rows: [{ script: "llm_chat", players: ["Alice", "Bob"], brain: { persona: "guard" } }] }, known);
  const out = Plans.deploy("brain-players", { deploy: deployBots, play: ({ username }) => { if (username === "Bob") throw new Error("Bob is not online"); }, source: "test" });
  assert.deepEqual(out.players, ["Alice"]);
  assert.equal(policyOf("Alice"), "guard");
  assert.equal(policyOf("Bob"), null, "Bob's script never started, so he has no model");
});

test("a live update reconciles grants: a removed brain, a dropped player and a changed brain all take effect", () => {
  const { Plans, deployBots, known } = planSandbox();
  const tile = { x: 3222, y: 3218, z: 0 };
  Plans.save({ id: "brain-live", category: "world", rows: [
    { script: "llm_chat", players: ["Alice", "Bob"], brain: { persona: "guard" } },
    { script: "llm_chat", count: 1, location: tile, brain: { persona: "fisher" } },
  ] }, known);
  const run = Plans.deploy("brain-live", { deploy: deployBots, play() {}, source: "test" });
  const [firstBot] = run.bots;
  assert.equal(policyOf("Bob"), "guard");
  assert.equal(policyOf(firstBot), "fisher");
  const deps = { deployBots, removeBot() {}, setParams() {}, play() {}, unplay() {}, setup() {} };
  const rows = (players, brainA, brainB) => Plans.normalize({ id: "brain-live", category: "world", rows: [
    { script: "llm_chat", players, ...(brainA ? { brain: brainA } : {}) },
    { script: "llm_chat", count: 1, location: tile, ...(brainB ? { brain: brainB } : {}) },
  ] }, known).rows;
  Plans.applyRows(run.instance, rows(["Alice"], { persona: "captain" }, { persona: "baker" }), deps);
  assert.equal(policyOf("Alice"), "captain", "a changed brain for a kept player takes effect");
  assert.equal(policyOf("Bob"), null, "a dropped player loses the grant");
  assert.equal(policyOf(firstBot), null, "a bot logged out for a changed brain loses the old grant");
  const [secondBot] = Plans._state.deployed.get(run.instance).bots;
  assert.equal(policyOf(secondBot), "baker");
  Plans.applyRows(run.instance, rows(["Alice"], null, null), deps);
  assert.equal(policyOf("Alice"), null, "removing brain from the row takes the model away");
  for (const bot of Plans._state.deployed.get(run.instance).bots) assert.equal(policyOf(bot), null);
});

test("a trigger's bots get their row's grant when it logs them in, and lose it when it removes them", () => {
  const { Plans, known } = planSandbox();
  const Triggers = require("../plugins/player-sdk/plan/Triggers.PlayerSdk");
  const row = Plans.normalize({ id: "brain-trigger", category: "world", rows: [{ script: "llm_chat", count: 1, location: { x: 3222, y: 3218, z: 0 }, brain: { persona: "lobby host" } }] }, known).rows[0];
  const record = { bots: [], rowOf: new Map() };
  const t = Triggers._test.context({
    S: { log() {} },
    deps: { deployBots: () => ({ spawned: ["Bot 77"] }), removeBot() {}, activityOf: () => null, entries: () => [] },
    run: { name: "brain-trigger_1", plan: "brain-trigger", trigger: { id: "probe" }, rows: [row], record },
    trigger: { id: "probe" },
    record: Triggers._test.recordOf("brain-trigger_1"),
  });
  assert.equal(t.deploy({ row: 0 }), "Bot 77");
  assert.equal(policyOf("Bot 77"), "lobby host");
  t.remove("Bot 77");
  assert.equal(policyOf("Bot 77"), null);
});

test("stopping an older run does not take away the grant a newer run gave the same player; a logout ends any grant", () => {
  const { Plans, deployBots, known } = planSandbox();
  Plans.save({ id: "brain-again", category: "world", rows: [{ script: "llm_chat", players: ["Alice"], brain: { persona: "guard" } }] }, known);
  Plans.save({ id: "brain-newer", category: "world", rows: [{ script: "llm_chat", players: ["Alice"], brain: { persona: "captain" } }] }, known);
  const older = Plans.deploy("brain-again", { deploy: deployBots, play() {}, source: "test" });
  Plans.deploy("brain-newer", { deploy: deployBots, play() {}, source: "test" });
  assert.equal(policyOf("Alice"), "captain");
  Plans.stop(older.instance, { removeBot() {}, unplay() {} });
  assert.equal(policyOf("Alice"), "captain", "the newer run's grant stays");
  Plans.forget("Alice");
  assert.equal(policyOf("Alice"), null, "logging out ends it, whoever granted it");
});
