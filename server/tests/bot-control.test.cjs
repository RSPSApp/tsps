// The PlayerScripts control surface (plugins/player-scripts/Control.PlayerScripts.js): one set of actions
// for every PlayerScripts bot, from ::bot, the agent MCP and Living World.
// Run after `yarn build`: node --test tests/bot-control.test.cjs

const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./helpers/sdk-core.cjs"); // the build's core API, bound for the SDK as PlayerSdk does
const Control = require("../plugins/player-scripts/Control.PlayerScripts");
const Host = require("../plugins/player-scripts/Host.PlayerScripts");
const { PARAMS_ATTRIBUTE } = require("../plugins/sdk/ScriptRuntime.PlayerSdk");
const Scripts = require("../plugins/sdk/Script.PlayerSdk");
const Runner = require("../plugins/sdk/Runner.PlayerSdk");
const Sandbox = require("../plugins/sdk/Sandbox.PlayerSdk");

function fakeBot(username, attributes = new Map()) {
  return {
    getUsername: () => username, getDisplayName: () => username, isPlayerBot: () => true, isRegistered: () => true,
    getLocation: () => ({ getX: () => 3200, getY: () => 3200, getZ: () => 0 }),
    getAttribute: (key) => attributes.get(key), setAttribute: (key, value) => attributes.set(key, value),
    getMovementQueue: () => ({ reset() {} }),
  };
}

const gatherScript = Scripts.definePlayerScript({
  id: "control_test_gather", name: "Gather", description: "test", style: "tick",
  params: { target: { type: "string", default: "Tree" }, radius: { type: "number", default: 8 } },
  tick() {},
});

function world() {
  Host.host.entries.clear();
  const player = fakeBot("woodcutter");
  player.setAttribute(PARAMS_ATTRIBUTE, { target: "Oak", radius: 8 });
  const woodcutter = { player, username: "woodcutter", script: gatherScript, state: {}, action: {}, source: "test", held: null, ready: true };
  Host.host.entries.set("woodcutter", woodcutter);
  const emitted = [];
  const handlers = {};
  const api = {
    core: { PlayerRights: { ADMINISTRATOR: 2 } },
    emitCustomEvent: (name, payload) => { emitted.push([name, payload]); handlers[name]?.(payload); },
    onCustomEvent: (name, handler) => { handlers[name] = handler; },
    registerCommand: () => {},
  };
  Control.registerControl(api);
  const control = Control.actions;
  const onRunStarted = handlers["sdk:run-started"];
  return { control, onRunStarted, woodcutter, emitted, handlers };
}

test("list shows every bot with its script and parameters", () => {
  const { control } = world();
  const [bot] = control.list({});
  assert.equal(bot.username, "woodcutter");
  assert.deepEqual(bot.script, { id: "control_test_gather", params: { target: "Oak", radius: 8 } });
  assert.equal(bot.state, "running its script");
  assert.equal(control.list({ filter: "nobody" }).length, 0);
});

test("new parameters merge, are checked, and restart the script at once", () => {
  const { control, woodcutter, emitted } = world();
  control.params({ username: "woodcutter", params: { target: "Willow" } });
  assert.deepEqual(woodcutter.player.getAttribute(PARAMS_ATTRIBUTE), { target: "Willow", radius: 8 });
  assert.deepEqual(emitted.find(([name]) => name === "sdk:stop"), ["sdk:stop", { username: "woodcutter", kind: "restart", message: "New parameters" }]);
  assert.throws(() => control.params({ username: "woodcutter", params: { nope: 1 } }), /nope/);
  assert.throws(() => control.params({ username: "ghost", params: {} }), /No PlayerScripts bot named ghost/);
});

test("a takeover holds the script while it runs and gives it back after", async () => {
  const { control, onRunStarted, woodcutter } = world();
  let finish;
  const execution = { id: 7, origin: "mcp", status: "running", stop() { this.status = "cancelled"; }, done: new Promise((resolve) => { finish = resolve; }) };
  onRunStarted({ username: "woodcutter", execution, interject: false, then: "script" });
  assert.ok(woodcutter.held);
  assert.equal(control.list({})[0].takeover.by, "mcp");
  execution.status = "finished";
  finish();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(woodcutter.held, null, "the script resumes when the run ends");
  assert.equal(control.list({})[0].takeover, null);
});

test("then=hold keeps the bot still after the run, until release; interjections hold nothing", async () => {
  const { control, onRunStarted, woodcutter } = world();
  onRunStarted({ username: "woodcutter", execution: { status: "running" }, interject: true });
  assert.equal(woodcutter.held, null);
  let finish;
  const execution = { status: "running", stop() {}, done: new Promise((resolve) => { finish = resolve; }) };
  onRunStarted({ username: "woodcutter", execution, interject: false, then: "hold" });
  execution.status = "finished";
  finish();
  await new Promise((resolve) => setImmediate(resolve));
  assert.ok(woodcutter.held, "held after the run");
  control.release({ username: "woodcutter" });
  assert.equal(woodcutter.held, null);
});

test("release stops a takeover run; hold stops the script and keeps it still", () => {
  const { control, onRunStarted, woodcutter, emitted } = world();
  const execution = { status: "running", stop() { this.status = "cancelled"; }, done: new Promise(() => {}) };
  onRunStarted({ username: "woodcutter", execution, interject: false, then: "script" });
  control.release({ username: "woodcutter" });
  assert.equal(execution.status, "cancelled", "release stops the takeover run");
  assert.equal(woodcutter.held, null);
  control.hold({ username: "woodcutter" });
  assert.equal(woodcutter.held.then, "hold");
  assert.ok(emitted.some(([name, event]) => name === "sdk:stop" && event.message === "Held"));
});

test("run passes code to the SDK runner sandboxed, with who asked", () => {
  const { control, handlers, emitted } = world();
  handlers["sdk:run"] = (event) => { event.execution = { id: 1 }; };
  control.run({ username: "woodcutter", code: "return 1", origin: "mind", sandboxBlocked: ["acceptTrade"] });
  const [, event] = emitted.find(([name]) => name === "sdk:run");
  assert.equal(event.sandbox, true);
  assert.equal(event.origin, "mind");
  assert.deepEqual(event.sandboxBlocked, ["acceptTrade"]);
  assert.throws(() => control.run({ username: "woodcutter" }), /Give code or a script/);
});

test("mind is answered by a mind provider, or refused when there is none", () => {
  const { control, handlers } = world();
  assert.throws(() => control.mind({ username: "woodcutter" }), /not available/);
  handlers["player-scripts:mind"] = (event) => { event.handled = true; };
  handlers["player-scripts:mind-status"] = (event) => { event.attached = true; event.summary = { doing: "gather" }; };
  assert.deepEqual(control.mind({ username: "woodcutter" }).mind, { doing: "gather" });
});

test("unknown actions are answered with the list of actions", () => {
  world();
  const event = { action: "explode" };
  Control.answer(event);
  assert.match(event.error, /No bot control action 'explode'; actions: list/);
});

test("chat command parameters: words or JSON, _ for spaces", () => {
  assert.deepEqual(Control.parseCommandParams("target Oak_tree radius 5"), { target: "Oak tree", radius: "5" });
  assert.deepEqual(Control.parseCommandParams('{"radius":3}'), { radius: 3 });
  assert.throws(() => Control.parseCommandParams("target"), /No value/);
});

test("a choice given with _ for spaces, as ::bot sends it, still matches its id", () => {
  const script = Scripts.definePlayerScript({
    id: "control_test_choice", name: "Choice", description: "test", style: "tick", tick() {},
    params: { routine: { type: "choice", label: "Routine", choices: ["willow_trees", "oak_trees"], default: "oak_trees" } },
  });
  assert.equal(Scripts.resolveParams(script, Control.parseCommandParams("routine willow_trees")).routine, "willow_trees");
  assert.equal(Scripts.resolveParams(script, { routine: "Willow Trees" }).routine, "willow_trees");
  assert.throws(() => Scripts.resolveParams(script, { routine: "yew_trees" }), /Routine must be one of/);
});

test("deploys keep to the world's allowed bot activities", (t) => {
  const saved = { api: Host.host.api, scripts: Host.host.scripts };
  t.after(() => Object.assign(Host.host, saved));
  let allowed = ["developer", "castle-wars", "soul-wars"];
  Host.host.api = { getPluginConfig: (key) => (key === "PlayerScripts:allowedActivities" ? allowed : undefined), emitCustomEvent() {} };
  Host.host.scripts = null;
  const deploy = (activity) => Host.deploy({ script: "no_such_script", at: { x: 3200, y: 3200, z: 0 }, activity });
  // Past the world's checks, a deploy fails only on the made-up script.
  assert.throws(() => deploy(undefined), /No player script/, "a deploy with no activity is a developer's");
  assert.throws(() => deploy("castle-wars"), /No player script/);
  assert.throws(() => deploy("bounty-hunter"), /does not allow bounty-hunter bots/);
  allowed = ["castle-wars"];
  assert.throws(() => deploy(undefined), /does not allow developer bots/);
  const startup = (source) => Host.deploy({ script: "no_such_script", at: { x: 3200, y: 3200, z: 0 }, source });
  assert.throws(() => startup("population"), /does not allow world bots/, "the startup population is the world's own");
  assert.throws(() => startup("population:living-world"), /does not allow world bots/);
  allowed = ["world"];
  assert.throws(() => startup("population:living-world"), /No player script/);
});

test("sandboxed code: player API only, no server, blocked calls refused, limits hold", { skip: !Sandbox.isAvailable() && "isolated-vm is not installed" }, async () => {
  const createSdk = ({ execution }) => ({
    sdk: {
      getInventory: () => [{ slot: 0, name: "Logs" }],
      findInventoryItem: (matcher) => (matcher instanceof RegExp && matcher.test("Logs") ? { slot: 0 } : null),
      async waitForCondition(predicate) { for (let tick = 0; tick < 5; tick++) { if (predicate({ tick })) return { tick }; await new Promise((r) => setImmediate(r)); } return null; },
      async waitForTicks() { await new Promise((r) => setTimeout(r, 5)); if (execution.signal.aborted) throw execution.signal.reason; },
    },
    bot: { async acceptTrade() { return { success: true }; }, async chopTree(target) { return { success: true, message: target }; } },
  });
  const run = (code, extra = {}) => Runner.start({ username: `sandbox${Math.random()}`, createSdk, code, sandbox: true, ...extra }).done;
  const good = await run('log("hi"); state.n = 1; return [await sdk.getInventory(), await sdk.findInventoryItem(/log/i), await sdk.waitForCondition((s) => s.tick >= 2), (await bot.chopTree("Oak")).message, state.n];');
  assert.equal(good.status, "finished", good.error);
  assert.deepEqual(good.result, [[{ slot: 0, name: "Logs" }], { slot: 0 }, { tick: 2 }, "Oak", 1]);
  assert.deepEqual(good.logs, ["hi"]);
  assert.equal(good.sandboxed, true);
  assert.equal((await run("return [typeof require, typeof process, typeof fetch, typeof setTimeout].join()")).result, "undefined,undefined,undefined,undefined");
  assert.match((await run("return await bot.acceptTrade();", { sandboxBlocked: ["acceptTrade"] })).error, /not a function/);
  assert.match((await run("for (;;) {}")).error, /timed out/);
  assert.match((await run("const a = []; for (;;) a.push(new Array(1e6).fill(1));")).error, /memory/);
  const endless = Runner.start({ username: "sandboxstop", createSdk, code: "for (;;) await sdk.waitForTicks(1);", sandbox: true });
  setTimeout(() => endless.stop("cancelled", "test"), 30);
  assert.equal((await endless.done).status, "cancelled");
});


test("a director's bot plays its picks in turn, keeps the director as its script, and leaves through it", () => {
  const { createInitialState } = require("../plugins/player-scripts/scripts/BotState.PlayerScripts");
  const entered = [];
  const child = Scripts.definePlayerScript({ id: "control_test_child", name: "Child job", tick() {}, enter: ({ player }) => entered.push(player) });
  const asked = [];
  const left = [];
  const director = Scripts.definePlayerScript({
    id: "control_test_director", name: "Director",
    next({ username, previous }) {
      asked.push({ username, previous: previous ? { script: previous.script, playedMs: previous.playedMs } : null });
      return { script: "control_test_child", params: {}, forMs: 60_000, label: `job ${asked.length}` };
    },
    leave: ({ username }) => left.push(username),
  });
  Scripts.resetScripts([child, director]);
  Host.host.scripts = new Map([[child.id, child], [director.id, director]]);
  Host.host.entries.clear();
  const { control } = world();
  Host.host.entries.clear();
  const player = Object.assign(fakeBot("lw1"), { requestLogout() { this.loggedOut = true; } });
  const entry = { player, username: "lw1", script: director, state: createInitialState({ x: 1, y: 1, z: 0 }, Host.BEHAVIOR_MODE), action: null, source: "test", held: null, ready: true, playing: null };
  Host.host.entries.set("lw1", entry);

  Host.directNext(entry, 1_000);
  assert.equal(entry.script, director, "the bot's script stays the director");
  assert.equal(entry.playing.script, "control_test_child");
  assert.equal(entry.action.id, "script_control_test_child");
  assert.equal(entry.playing.until, 61_000);
  assert.equal(entered.length, 1, "each job gets its enter hook (pvp_fighter puts its kit on there)");
  const described = control.describe({ username: "lw1" });
  assert.equal(described.script.id, "control_test_director");
  assert.deepEqual({ script: described.playing.script, label: described.playing.label }, { script: "control_test_child", label: "job 1" });

  Host.directNext(entry, 31_000);
  assert.deepEqual(asked[1], { username: "lw1", previous: { script: "control_test_child", playedMs: 30_000 } });
  assert.equal(entry.playing.label, "job 2");

  control.remove({ username: "lw1" });
  assert.deepEqual(left, ["lw1"], "its leave hook ran before it logged out");
  assert.equal(player.loggedOut, true);
  Scripts.resetScripts();
  Host.host.scripts = null;
});

test("a skilling routine the bot lacks the level for fails with why, instead of clicking forever", () => {
  const { script } = require("../plugins/player-scripts/scripts/SkillingScript.plugin");
  const ctx = (woodcutting) => ({
    params: { routine: "willow_trees", pace: "bot" },
    sdk: { server: { self: () => "bot", location: () => ({ x: 3087, y: 3235, z: 0 }), level: (_, skill) => (skill === "woodcutting" ? woodcutting : 99) } },
  });
  assert.throws(() => script.onStart(ctx(1)), /willow_trees needs woodcutting 30; the bot has 1/);
  const able = ctx(30);
  script.onStart(able);
  assert.ok(able.skilling, "at the level it starts the routine");
});

test("a hidden helper script is left out of what people are offered but is still known by id", () => {
  const helper = Scripts.definePlayerScript({ id: "control_test_helper", name: "Helper", hidden: true, style: "tick", tick() {} });
  assert.throws(() => Scripts.definePlayerScript({ id: "control_test_bad", name: "Bad", hidden: "yes", tick() {} }), /hidden must be true or false/);
  const { control, handlers } = world();
  Host.host.scripts = new Map([gatherScript, helper].map((script) => [script.id, script]));
  assert.deepEqual(control.scripts({}).map((script) => script.id), ["control_test_gather"]);
  assert.deepEqual(control.scripts({ all: true }).map((script) => script.id).sort(), ["control_test_gather", "control_test_helper"]);
  assert.ok(Host.scripts().has("control_test_helper"));
  assert.ok(handlers);
  Host.host.scripts = null;
});
