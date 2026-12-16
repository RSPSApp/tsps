// Run after `yarn build`: node --test tests/deadman-planks-off.test.cjs
// Accumulation: planks instead of logs (the ordinary world: DeadmanMode off, even for a character whose profile says deadman).
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, afterEach, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

const NIMBLENESS = 30676;
const STOCKPILING = 30679;
const ACCUMULATION = 30682;
const realRandom = Math.random;
let core;
let next = 9500;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.pluginConfigCache = {};
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));
afterEach(() => { Math.random = realRandom; });

/** A real character of `profile` with no PvP protection left, holding `charms`. */
function character(t, charms = [], profile = "deadman") {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`charmplanks${next}`);
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.needsPlacement = false;
  player.setLocation(new core.Location(3200, 3200, 0));
  player.setProfile(profile);
  player.setAttribute("deadman:protection-end-online", 0);
  for (const id of charms) player.getInventory().add(new core.Item(id), false);
  t.after(() => { player.setRegistered(false); core.TaskManager.cancelTasks(player); });
  return player;
}

const OAK_LOG = 1521;
test("the Accumulation charm's Toggle does nothing and no planks are given", (t) => {
  const p = character(t, [ACCUMULATION]);
  p.getInventory().add(new core.Item(995, 1000), false);
  p.setAttribute("deadman:planks", true);
  PM.emitItemAction({ player: p, item: p.getInventory().getItems()[0], itemId: ACCUMULATION, slot: 0, clickType: 2, option: "Toggle", interfaceId: core.Inventory.INTERFACE_ID, handled: false });
  assert.equal(p.getAttribute("deadman:planks"), true, "untouched");
  const r = { player: p, itemId: OAK_LOG, amount: 1, stored: 0, skill: core.Skill.WOODCUTTING, xp: 37.5 };
  PM.emitCustomEvent("storage:gather", r);
  assert.deepEqual([r.stored, r.consumed, p.getInventory().getAmount(8778), p.getInventory().getAmount(995)], [0, undefined, 0, 1000]);
});
