// Run after `yarn build`: node --test tests/agent-mcp-inventory-options.test.cjs
//
// observe listed inventory items without their right-click options, and inventory_option sent any word: the server drops
// an option the item lacks without a word, so a wrong guess looked like an ordinary click.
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
let next = 2440;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  core.RegionManager.init();
});

/** A real player with a client connection, and the MCP tools acting on it. Sent messages run on the next tick. */
function setup() {
  const channel = { kind: "test", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername("options" + next).setIndex(next++);
  player.setRegistered(true);
  player.setLocation(new core.Location(3222, 3218, 0));
  const connection = new ClientConnection(channel);
  connection.player = player;
  const world = Object.create(core.World, { getNpcsNear: { value: () => [] }, getPlayers: { value: () => [player] } });
  const ctx = createContext({ ...core, World: world }, { registerTool() {} });
  const sent = [];
  const tools = new Map();
  ctx.find = () => player;
  ctx.send = (_player, message) => { sent.push(message); return { sent: message }; };
  ctx.sleepTicks = async () => { await connection.dispatch(sent.slice()); connection.processTurnPackets(); };
  ctx.tool = (name, _description, _schema, handler) => tools.set(name, handler);
  // The click's wait is covered by agent-mcp-click-results; here the message is run by hand.
  ctx.settle = async () => ({ result: "idle" });
  ctx.status(player);
  return { player, ctx, tools, sent };
}
const registerWorldTools = require("../plugins/agent/mcp/World.AgentMcp");

const SHRIMPS = 315;
const GLORY = 1712;
const RUNE_POUCH = 12791;
const GREEGREE = 4024;

function carrying({ items = [SHRIMPS, GLORY], membersWorld = true } = {}) {
  const harness = setup();
  for (const id of items) harness.player.getInventory().add(new core.Item(id, 1), false);
  if (!membersWorld) harness.ctx.core = { ...harness.ctx.core, WorldDefinition: { isMembersWorld: () => false } };
  registerWorldTools(harness.ctx);
  const username = harness.player.getUsername();
  return {
    ...harness,
    observe: async () => harness.tools.get("observe")({ player: username, radius: 1, varbits: [], varps: [], widgets: [] }),
    click: async (item, option, subOption) => harness.tools.get("inventory_option")({ player: username, item, option, subOption }),
  };
}

test("observe lists each inventory item's menu, with submenu entries", async () => {
  const { inventory } = await carrying().observe();
  assert.deepEqual(inventory[0].options, ["Eat", "Use", "Drop", "Examine"]);
  assert.ok(inventory[1].options.includes("Rub"));
  assert.ok(inventory[1].subOptions.Rub.includes("Edgeville"));
});

test("an option the item lacks is refused and nothing is sent", async () => {
  const { click, sent } = carrying();
  await assert.rejects(click("Shrimps", "Bury"), /Shrimps has no "Bury" option; options: Eat, Use, Drop, Examine/);
  await assert.rejects(click("Shrimps", "Use"), /use use_item/);
  assert.equal(sent.length, 0);
  await click("Shrimps", "eat");
  assert.equal(sent[0].type, "inventory_action");
});

test("a submenu entry is sent as a widget action, and only under an option the item has", async () => {
  const { click, sent } = carrying();
  await assert.rejects(click("Amulet of glory(4)", "Teleports", "Edgeville"), /has no "Teleports" option/);
  await assert.rejects(click("Amulet of glory(4)", "Rub", "Lumbridge"), /Rub has no submenu entry Lumbridge/);
  assert.equal(sent.length, 0);
  await click("Amulet of glory(4)", "Rub", "Edgeville");
  assert.equal(sent[0].type, "widget_action");
  assert.equal(sent[0].subOpId, 1);
});

test("an equippable item takes any equip word, whichever its menu shows", async () => {
  const { click, observe, sent } = carrying({ items: [GREEGREE] });
  const [greegree] = (await observe()).inventory;
  assert.deepEqual(greegree.options, ["Hold", "Use", "Drop", "Examine"]);
  await click(greegree.name, "Wield");
  assert.equal(sent[0].option, "Wield");
});

test("on a free-to-play world a members item offers no more than Drop", async () => {
  const { click, observe, sent } = carrying({ items: [SHRIMPS, GLORY, RUNE_POUCH], membersWorld: false });
  const [shrimps, glory, pouch] = (await observe()).inventory;
  assert.deepEqual(shrimps.options, ["Eat", "Use", "Drop", "Examine"]);
  assert.deepEqual(glory.options, ["Use", "Drop", "Examine"]);
  assert.equal(glory.subOptions, undefined);
  assert.deepEqual(pouch.options, ["Use", "Examine"]);
  await assert.rejects(click(glory.name, "Wear"), /has no "Wear" option/);
  await assert.rejects(click(glory.name, "Rub", "Edgeville"), /has no "Rub" option/);
  await assert.rejects(click(pouch.name, "Drop"), /has no "Drop" option/);
  assert.equal(sent.length, 0);
  await click(glory.name, "Drop");
  assert.equal(sent[0].option, "Drop");
});
