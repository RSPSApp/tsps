// Run after `yarn build`: node --test tests/bot-control.test.cjs
//
// One control surface for every bot (plugins/bots/runtime/BotControl.PlayerBots.js): listing,
// live script parameters, takeovers that hold the routine and give it back, holds, and the AI
// mind's tools going through it.
const assert = require("node:assert/strict");
const { test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { createBotControl, parseCommandParams } = require("../plugins/bots/runtime/BotControl.PlayerBots");
const { validateCall, buildTools, MIND_BLOCKED_CALLS } = require("../plugins/bots/ai/Tools.PlayerBots");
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

function world() {
  const params = { target: { type: "string", default: "Tree" }, radius: { type: "number", default: 8 } };
  const script = {
    id: "gather", params, paramsAttribute: "bot-scripts:params",
    resolveParams: (given) => {
      for (const key of Object.keys(given)) if (!params[key]) throw new Error(`no parameter '${key}'`);
      return { target: "Tree", radius: 8, ...given };
    },
  };
  const brainRegistry = { byId: new Map([["script_gather", { id: "script_gather", script }], ["roam", { id: "roam" }]]) };
  const woodcutter = { player: fakeBot("woodcutter"), brain: { rootActivityId: "script_gather", paused: false }, behaviorPaused: false };
  woodcutter.player.setAttribute("bot-scripts:params", { target: "Oak", radius: 8 });
  const runtime = { entriesByUsername: new Map([["woodcutter", woodcutter]]) };
  const emitted = [];
  const handlers = {};
  const api = { core: {}, emitCustomEvent: (name, payload) => { emitted.push([name, payload]); handlers[name]?.(payload); } };
  const control = createBotControl({ api, runtime, brainRegistry });
  return { control, woodcutter, emitted, handlers };
}

test("list shows every bot with its script and parameters", () => {
  const { control } = world();
  const [bot] = control.list();
  assert.equal(bot.username, "woodcutter");
  assert.deepEqual(bot.script, { id: "gather", params: { target: "Oak", radius: 8 } });
  assert.equal(bot.state, "running its routine");
  assert.equal(control.list({ filter: "nobody" }).length, 0);
});

test("new parameters merge, are checked, and restart the script at once", () => {
  const { control, woodcutter, emitted } = world();
  control.params({ username: "woodcutter", params: { target: "Willow" } });
  assert.deepEqual(woodcutter.player.getAttribute("bot-scripts:params"), { target: "Willow", radius: 8 });
  assert.deepEqual(emitted.find(([name]) => name === "sdk:stop"), ["sdk:stop", { username: "woodcutter", kind: "restart", message: "New parameters" }]);
  assert.throws(() => control.params({ username: "woodcutter", params: { nope: 1 } }), /no parameter/);
  assert.throws(() => control.params({ username: "ghost", params: {} }), /No bot named ghost/);
});

test("a takeover holds the routine while it runs and gives it back after", async () => {
  const { control, woodcutter } = world();
  let finish;
  const execution = { id: 7, origin: "mcp", status: "running", stop() { this.status = "cancelled"; }, done: new Promise((resolve) => { finish = resolve; }) };
  control.onRunStarted({ username: "woodcutter", execution, interject: false, then: "routine" });
  assert.equal(woodcutter.behaviorPaused, true);
  assert.equal(woodcutter.brain.paused, true);
  assert.equal(woodcutter.takenOver, true);
  assert.equal(control.list()[0].takeover.by, "mcp");
  execution.status = "finished";
  finish();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(woodcutter.behaviorPaused, false, "the routine resumes when the run ends");
  assert.equal(woodcutter.brain.paused, false);
  assert.equal(control.list()[0].takeover, null);
});

test("then=hold keeps the bot still after the run, until release; interjections hold nothing", async () => {
  const { control, woodcutter } = world();
  control.onRunStarted({ username: "woodcutter", execution: { status: "running" }, interject: true });
  assert.equal(woodcutter.behaviorPaused, false);
  let finish;
  const execution = { status: "running", stop() {}, done: new Promise((resolve) => { finish = resolve; }) };
  control.onRunStarted({ username: "woodcutter", execution, interject: false, then: "hold" });
  execution.status = "finished";
  finish();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(woodcutter.behaviorPaused, true, "held after the run");
  control.release({ username: "woodcutter" });
  assert.equal(woodcutter.behaviorPaused, false);
});

test("a bot paused by an admin stays paused after a takeover", async () => {
  const { control, woodcutter } = world();
  woodcutter.behaviorPaused = true;
  const execution = { status: "running", stop() { this.status = "cancelled"; }, done: new Promise(() => {}) };
  control.onRunStarted({ username: "woodcutter", execution, interject: false, then: "routine" });
  control.release({ username: "woodcutter" });
  assert.equal(execution.status, "cancelled", "release stops the takeover run");
  assert.equal(woodcutter.behaviorPaused, true, "back to how the admin left it");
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

test("mind is answered by the AI plugin, or refused when there is none", () => {
  const { control, handlers } = world();
  assert.throws(() => control.mind({ username: "woodcutter" }), /not available/);
  handlers["bots:mind"] = (event) => { event.handled = true; };
  handlers["bots:mind-status"] = (event) => { event.attached = true; event.summary = { doing: "gather" }; };
  assert.deepEqual(control.mind({ username: "woodcutter" }).mind, { doing: "gather" });
});

test("chat command parameters: words or JSON, _ for spaces", () => {
  assert.deepEqual(parseCommandParams("target Oak_tree radius 5"), { target: "Oak tree", radius: "5" });
  assert.deepEqual(parseCommandParams('{"radius":3}'), { radius: 3 });
  assert.throws(() => parseCommandParams("target"), /No value/);
});

test("a mind's tools: routines, parameters and code; trading stays on the guarded tools", () => {
  const names = buildTools({ routineIds: ["script_gather"] }).map((tool) => tool.name);
  for (const name of ["set_routine", "set_params", "execute_code", "interject", "stop_code", "trade_accept"]) assert.ok(names.includes(name), name);
  assert.ok(!names.includes("start_activity"));
  assert.deepEqual(validateCall({ name: "set_routine", input: { routine: "script_gather", params: '{"target":"Oak"}' } }, { routineIds: ["script_gather"] }).input.params, { target: "Oak" });
  assert.match(validateCall({ name: "set_routine", input: { routine: "nope", params: "{}" } }, { routineIds: [] }).error, /unknown routine/);
  assert.match(validateCall({ name: "set_params", input: { params: "[1]" } }).error, /JSON object/);
  assert.match(validateCall({ name: "execute_code", input: { code: "x".repeat(5000) } }).error, /longer than/);
  assert.ok(MIND_BLOCKED_CALLS.includes("acceptTrade") && MIND_BLOCKED_CALLS.includes("sendAcceptTrade"));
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
