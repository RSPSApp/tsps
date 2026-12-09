// The ScriptBots control surface (plugins/scriptbots/Control.ScriptBots.js): one set of actions
// for every ScriptBots bot, from ::sbot, the agent MCP and Living World.
// Run after `yarn build`: node --test tests/bot-control.test.cjs

const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./helpers/sdk-core.cjs"); // the build's core API, bound for the SDK as PlayerSdk does
const Control = require("../plugins/scriptbots/Control.ScriptBots");
const Host = require("../plugins/scriptbots/Host.ScriptBots");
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

const gatherScript = Scripts.defineBotScript({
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
  assert.throws(() => control.params({ username: "ghost", params: {} }), /No ScriptBots bot named ghost/);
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
  handlers["script-bots:mind"] = (event) => { event.handled = true; };
  handlers["script-bots:mind-status"] = (event) => { event.attached = true; event.summary = { doing: "gather" }; };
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

test("the ScriptBots window: bots, scripts and services tabs, and its buttons act through the control surface", () => {
  const Window = require("../plugins/scriptbots/Window.ScriptBots");
  const done = [];
  const bots = [{ username: "sb1", name: "sb1", at: { x: 1, y: 2, z: 0 }, script: { id: "roam", params: {} }, state: "running its script", takeover: null }];
  const services = [{ id: "living", name: "Living World", running: false, summary: "off", command: "lw" }];
  const control = (action, args = {}) => {
    done.push([action, args]);
    if (action === "list") return bots;
    if (action === "scripts") return [{ id: "roam", name: "Roam", params: { radius: { default: 6 } } }];
    if (action === "services") return services;
    if (action === "deploy") return { spawned: Array.from({ length: args.count }, (_, i) => `n${i}`) };
    if (action === "service") { services[0].running = args.op === "start"; return services[0]; }
    if (action === "remove") return { removed: args.username };
    throw new Error(`unexpected ${action}`);
  };
  const strings = new Map();
  const hidden = new Map();
  const messages = [];
  const player = {
    interfaceId: -1,
    setInterfaceId(id) { this.interfaceId = id; },
    getInterfaceId() { return this.interfaceId; },
    getLocation: () => ({ getX: () => 3222, getY: () => 3218, getZ: () => 0 }),
    sendMessage: (text) => messages.push(text),
    getPacketSender: () => ({
      sendSubInterface() {}, sendString: (value, id) => strings.set(id, value),
      sendInterfaceDisplayState: (id, isHidden) => hidden.set(id, isHidden),
    }),
  };
  Window.open(player, control);
  const data = JSON.parse(strings.get(Window.uid(Window.C.DATA)));
  const layout = JSON.parse(strings.get(Window.uid(Window.C.LAYOUT)));
  assert.deepEqual(data.map((row) => row.name), ["sb1", "roam", "Living World"]);
  assert.deepEqual(layout.tabs, [[1], [2], [3]]);
  const press = (index) => Window.clickButton({ player, buttonId: Window.uid(Window.BUTTONS[index][0]) });

  // Scripts tab: deploy 5 where the admin stands.
  Window.clickTab({ player, buttonId: Window.TAB_UIDS[Window.TAB.SCRIPTS] });
  Window.clickRow({ player, slot: 2 });
  assert.equal(strings.get(Window.uid(Window.BUTTONS[1][1])), "Deploy 5 here");
  assert.equal(hidden.get(Window.uid(Window.BUTTONS[1][0])), false);
  press(1);
  assert.deepEqual(done.find(([action]) => action === "deploy")[1], { script: "roam", count: 5, location: { x: 3222, y: 3218, z: 0 }, source: "window" });
  assert.match(messages.at(-1), /Logged in 5 on roam/);

  // Services tab: turn the Living World on; the button then offers to turn it off.
  Window.clickTab({ player, buttonId: Window.TAB_UIDS[Window.TAB.SERVICES] });
  Window.clickRow({ player, slot: 3 });
  press(0);
  assert.equal(services[0].running, true);
  assert.equal(strings.get(Window.uid(Window.BUTTONS[0][1])), "Turn off");

  // Bots tab: log a bot out.
  Window.clickTab({ player, buttonId: Window.TAB_UIDS[Window.TAB.BOTS] });
  Window.clickRow({ player, slot: 1 });
  press(1);
  assert.deepEqual(done.find(([action]) => action === "remove")[1], { username: "sb1" });

  // A row from another tab, or a click with the window closed, does nothing.
  player.setInterfaceId(-1);
  assert.equal(Window.clickButton({ player, buttonId: Window.uid(Window.BUTTONS[0][0]) }), false);
});
