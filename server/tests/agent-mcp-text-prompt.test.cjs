// Run after `yarn build`: node --test tests/agent-mcp-text-prompt.test.cjs
//
// The agent MCP sees an open input box (a number, a name, an item search) with its question, and answers it. An armed
// answer with no box (a puzzle lock's dials) is left as the interface it is.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { createContext } = require("../plugins/agent/mcp/Context.AgentMcp");

let core;
let next = 1;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  core.RegionManager.init();
});

/** A real player with a client connection, and the MCP tools acting on it. Sent messages run on the next tick. */
function setup({ npcs = [] } = {}) {
  const channel = { kind: "test", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername("typing" + next).setIndex(next++);
  player.setRegistered(true);
  player.setLocation(new core.Location(3222, 3218, 0));
  const connection = new ClientConnection(channel);
  connection.player = player;
  const world = Object.create(core.World, { getNpcsNear: { value: () => npcs }, getPlayers: { value: () => [player] } });
  const ctx = createContext({ ...core, World: world }, { registerTool() {} });
  const sent = [];
  const tools = new Map();
  ctx.find = () => player;
  ctx.send = (_player, message) => { sent.push(message); return { sent: message }; };
  ctx.sleepTicks = async () => { await connection.dispatch(sent.slice()); connection.processTurnPackets(); };
  ctx.tool = (name, _description, _schema, handler) => tools.set(name, handler);
  ctx.status(player);
  return { player, ctx, tools, sent };
}
const registerDialogueTools = require("../plugins/agent/mcp/Dialogue.AgentMcp");

const Prices = require("../plugins/interface/grandexchange/Prices.GrandExchange");
const PartnerSlayer = require("../plugins/skills/slayer/Partner.Slayer");
const { createCombinationLock } = require("../plugins/quests/QuestPuzzleLocks");
const AdminCommands = require("../plugins/commands/AdminCommands.plugin");

/** A player with the dialogue tools; `call` runs one on them. */
function agent() {
  const harness = setup();
  registerDialogueTools(harness.ctx);
  const { player, tools } = harness;
  return { ...harness, call: async (name, args = {}) => tools.get(name)({ player: player.getUsername(), ...args }) };
}
// Content opens its box in a handler; a tool call reads it on a later turn.
const settled = () => new Promise((resolve) => setImmediate(resolve));

test("a name box is reported with its question and answered", async () => {
  const { call, ctx, player } = agent();
  PartnerSlayer.askName(player);
  const invited = player.getEnteredSyntaxAction();
  const answers = [];
  invited.execute = (name) => answers.push(name);
  await settled();
  assert.equal(ctx.status(player).open, "input");
  const box = await call("dialogue");
  assert.equal(box.kind, "text");
  assert.match(box.question, /name/i);
  await assert.rejects(call("dialogue_continue"), /dialogue_text/);
  await assert.rejects(call("dialogue_choose", { option: 1 }), /dialogue_text/);
  await call("dialogue_text", { text: "Zezima" });
  assert.deepEqual(answers, ["Zezima"]);
  assert.equal(ctx.status(player).open, null);
});

test("an item search asks for an id, and a name leaves it open", async () => {
  const quoted = [];
  const api = { core, onNpcsInteraction() {}, onNpcInteraction() {}, onInterfaceActionButton() {}, onCustomEvent() {} };
  Prices(api, (id) => { quoted.push(id); return 1; });
  const { call, ctx, player } = agent();
  Prices._test.askBrugsen({ player });
  await settled();
  const box = await call("dialogue");
  assert.deepEqual([box.kind, box.search], ["search", "item"]);
  assert.ok(box.question);
  await assert.rejects(call("dialogue_text", { text: "Abyssal whip" }), /id, not its name/);
  assert.equal(ctx.status(player).open, "input");
  await call("dialogue_text", { text: "4151" });
  assert.deepEqual(quoted, [4151]);
});

test("a box sent by its client script, and one sent before its answer is armed", async () => {
  const { call, player } = agent();
  player.setEnteredSyntaxAction({ execute() {} });
  player.getPacketSender().sendClientScript(109, "Enter a name:");
  await settled();
  assert.deepEqual([(await call("dialogue")).kind, (await call("dialogue")).question], ["text", "Enter a name:"]);
  player.getPacketSender().abortInputPrompt();
  player.getPacketSender().sendEnterAmountPrompt("How many?");
  player.setEnteredAmountAction({ execute() {} });
  await settled();
  assert.deepEqual([(await call("dialogue")).kind, (await call("dialogue")).question], ["amount", "How many?"]);
  await assert.rejects(call("dialogue_text", { text: "5" }), /No text box is open/);
});

test("a puzzle lock's armed answer is not a box, even after one was asked", async () => {
  const lock = createCombinationLock({ onPlayerLogout() {}, onPlayerDeath() {}, onCustomEvent() {} },
    { digits: [1, 2, 3, 4, 5], datasetRow: 2339, onSolved() {} });
  const { call, ctx, player } = agent();
  player.getPacketSender().sendEnterAmountPrompt("How many?");
  player.setEnteredAmountAction({ execute() {} });
  await settled();
  player.getPacketSender().abortInputPrompt();
  lock.open(player);
  await settled();
  assert.ok(player.getEnteredAmountAction());
  assert.equal(ctx.status(player).open, "interface");
  assert.equal(await call("dialogue"), null);
});

test("the ::items search stays a search after a pick, until it is closed", async () => {
  const { call, ctx, player } = agent();
  player.setRights(core.PlayerRights.OWNER);
  const scripts = [];
  const sender = player.getPacketSender();
  const sendInterfaceScript = sender.sendInterfaceScript;
  sender.sendInterfaceScript = function (id, args) { scripts.push([id, args]); return sendInterfaceScript.apply(this, arguments); };
  AdminCommands._test.itemSearchCommand({ player });
  // Script 750 on an older client fails on a fifth argument, so only a client that says it takes one is asked to hide
  // the items flagged by param 403, the Last Man Standing copies.
  assert.deepEqual(scripts.pop(), [750, ["Item Search", 0, -1, 0]]);
  player.setAttribute(core.SEARCH_HIDE_PARAM_ATTRIBUTE, true);
  AdminCommands._test.itemSearchCommand({ player });
  assert.deepEqual(scripts.pop(), [750, ["Item Search", 0, -1, 0, 403]]);
  await settled();
  const box = await call("dialogue");
  assert.deepEqual([box.kind, box.search, box.question], ["search", "item", "Item Search"]);
  await call("dialogue_text", { text: "4151" });
  assert.equal(player.getInventory().getAmount(4151), 1);
  const after = await call("dialogue");
  assert.deepEqual([after.kind, after.search, after.question], ["search", "item", "Item Search"]);
  player.getPacketSender().sendInterfaceRemoval();
  assert.equal(ctx.status(player).open, null);
});

test("a client-native name box is reported as text with no question and answered", async () => {
  const Management = require("../plugins/interface/clans/Management.Clans");
  const { call, ctx, player } = agent();
  Management.openBans(player, {});
  await settled();
  assert.equal(ctx.status(player).open, "input");
  const box = await call("dialogue");
  assert.deepEqual([box.kind, box.search, box.question], ["text", undefined, undefined]);
  const answers = [];
  player.getEnteredSyntaxAction().execute = (name) => answers.push(name);
  await call("dialogue_text", { text: "Zezima" });
  assert.deepEqual(answers, ["Zezima"]);
  assert.equal(ctx.status(player).open, null);
});

test("the house advertisement board's client-native visit prompt is a text box", async () => {
  const CoreConstruction = require("../plugins/skills/construction/Core.Construction");
  let advertisement;
  const stub = new Proxy({
    core, persistAttribute() {}, getPluginConfig: (_key, fallback) => fallback,
    onObjectInteraction: (name, handlers) => { if (name === "House Advertisement") advertisement = handlers; },
  }, { get: (target, name) => name in target ? target[name] : () => {} });
  CoreConstruction.init(stub);
  const House = require("../plugins/skills/construction/House.Construction");
  House.attach(stub);
  const { call, ctx, player } = agent();
  try {
    advertisement.View({ player, objectId: 0 });
    await settled();
    assert.equal(ctx.status(player).open, "input");
    const box = await call("dialogue");
    assert.deepEqual([box.kind, box.search, box.question], ["text", undefined, undefined]);
    const answers = [];
    player.getEnteredSyntaxAction().execute = (name) => answers.push(name);
    await call("dialogue_text", { text: "Zezima" });
    assert.deepEqual(answers, ["Zezima"]);
    assert.equal(ctx.status(player).open, "interface"); // the board stays open behind the name box
    player.getPacketSender().sendInterfaceRemoval();
    assert.equal(ctx.status(player).open, null);
  } finally {
    core.TaskManager.cancelTasks(player);
  }
});
