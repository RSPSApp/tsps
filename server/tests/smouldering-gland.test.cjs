// Run after `yarn build`: node --test tests/smouldering-gland.test.cjs
// #7827: crushing a smouldering gland from the ground, as rsprox 1756 (ticks 6897-6978).
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { State } = require("../dist/game/entity/impl/grounditem/ItemOnGround");

const GLAND = 29587;
let core;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3200, 3200);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername("gland7827");
  player.setLongUsername(core.Misc.stringToLongBigInt(player.getUsername()));
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(3200, 3200, 0));
  assert.equal(core.World.getPlayers().add(player), true);
  player.setNeedsPlacement(false); // adding to the World starts a placement
  const connection = new ClientConnection(channel);
  connection.player = player;
  const messages = [];
  t.mock.method(player, "sendMessage", (text) => messages.push(String(text)));
  t.after(() => { core.World.getPlayers().remove(player); core.TaskManager.cancelTasks(player); });
  return { player, connection, messages };
}

const tick = (f) => { core.World.processCycle++; core.TaskManager.process(); f.connection.processTurnPackets(); };
const prayer = (f) => f.player.getSkillManager().getCurrentLevel(core.Skill.PRAYER);

test("crushing a gland from the ground restores 8 Prayer every 4 ticks for 80 ticks (#7827)", async (t) => {
  const f = actor(t);
  const skills = f.player.getSkillManager();
  skills.setMaxLevels(core.Skill.PRAYER, 99, false);
  skills.setCurrentLevel(core.Skill.PRAYER, 10, false);
  const at = new core.Location(3200, 3200, 0);
  core.ItemOnGroundManager.register(new core.ItemOnGround(State.SEEN_BY_EVERYONE, null, at, new core.Item(GLAND, 1), false, -1, null));
  for (let i = 0; i < 3; i++) tick(f);
  await new Promise((resolve) => setTimeout(resolve, 350)); // the pickup cooldown is wall-clock
  await f.connection.dispatch([{ type: "ground_item_action", itemId: GLAND, x: 3200, y: 3200, option: "Crush" }]);
  for (let i = 0; i < 3; i++) tick(f);
  assert.ok(f.messages.includes("You crush the gland, releasing its unholy blessing."));
  assert.equal(core.ItemOnGroundManager.getGroundItem(null, GLAND, at, null), null, "the gland is gone");
  for (let i = 0; i < 3; i++) tick(f);
  const first = prayer(f);
  assert.equal(first, 18);
  for (let i = 0; i < 4; i++) tick(f);
  assert.equal(prayer(f), 26);
  for (let i = 0; i < 80; i++) tick(f);
  assert.equal(prayer(f), 99, "capped at the base level");
  assert.ok(f.messages.includes("The gland's unholy blessing dissipates."));
  skills.setCurrentLevel(core.Skill.PRAYER, 10, false);
  for (let i = 0; i < 8; i++) tick(f);
  assert.equal(prayer(f), 10, "no regeneration once it has ended");
});
