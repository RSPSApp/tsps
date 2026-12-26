// Run after `yarn build`: node --test tests/agent-mcp-spellbook.test.cjs
//
// cast_spell took the first cache spell of a name whatever the player's spellbook, so it sent buttons of books the
// player was not on. Most of those do nothing, and the result read as an ordinary cast.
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
let next = 2420;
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
  player.setUsername("spells" + next).setIndex(next++);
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
const registerTestingTools = require("../plugins/agent/mcp/Testing.AgentMcp");

function on(book) {
  const harness = setup();
  core.MagicSpellbook.changeSpellbook(harness.player, core.MagicSpellbook[book], true);
  registerTestingTools(harness.ctx);
  const cast = (spell) => harness.tools.get("cast_spell")({ player: harness.player.getUsername(), spell, ticks: 1 });
  return { ...harness, cast };
}

test("a spell of another spellbook is refused and nothing is sent", async () => {
  const { cast, sent } = on("ANCIENT");
  await assert.rejects(cast("Fire Blast"), /Fire Blast is not in your spellbook \(ancient\)/);
  assert.equal(sent.length, 0);
});

test("a name on two spellbooks casts the player's own", async () => {
  // magic_spellbook (218): the standard book's button is 60, the Arceuus book's 170.
  for (const [book, child] of [["NORMAL", 60], ["ARCEUUS", 170]]) {
    const { cast, sent } = on(book);
    await cast("Ape Atoll Teleport");
    assert.equal(sent[0].widgetId, (218 << 16) | child, book);
  }
});

test("another spellbook's home teleport is refused", async () => {
  const { cast, sent } = on("NORMAL");
  await assert.rejects(cast("Lunar Home Teleport"), /Lunar Home Teleport is not in your spellbook \(standard\)/);
  assert.equal(sent.length, 0);
});

test("a spell on no spellbook's list is still sent", async () => {
  const { cast, sent } = on("ANCIENT");
  await cast("Lvl-1 Enchant");
  assert.equal(sent[0].widgetId, core.CacheDefinitions.getSpellByName("Lvl-1 Enchant").widgetId);
});

test("a name that is no spell is still unknown", async () => {
  await assert.rejects(on("NORMAL").cast("Not A Spell"), /No spell named "Not A Spell"/);
});
