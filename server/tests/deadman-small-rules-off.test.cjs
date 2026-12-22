// Run after `yarn build`: node --test tests/deadman-small-rules-off.test.cjs
// Small Deadman rules: looting bag, minigame teleports (the ordinary world: DeadmanMode off, even for a character whose profile says deadman).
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
  player.setUsername(`charmsmall-${next}`);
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

const ask = (name, request) => { PM.emitCustomEvent(name, request); return request; };

test("the ordinary world keeps the Wilderness-only looting bag and the minigame teleports", (t) => {
  const p = character(t);
  p.setLocation(new core.Location(3213, 3428, 0));
  assert.equal(ask("looting-bag:usable", { player: p, usable: false, message: "x" }).usable, false, "not forced on outside the Wilderness");
  assert.equal(ask("looting-bag:usable", { player: p, usable: true, message: "x" }).usable, true, "not forced off in a town");
  assert.equal(ask("minigame-teleport:allowed", { player: p, allowed: true }).allowed, true);
});

test("food pickup is untouched in the ordinary world", (t) => {
  const p = character(t);
  const sent = [];
  p.sendMessage = (m) => sent.push(m);
  p.getCombat().ticksSinceAttacked = () => 1;
  PM.emitGroundItemPickup({ player: p, groundItem: { getItem: () => ({ getId: () => 0 }) }, groundItemId: core.ItemIds.SHARK, clickType: 3, location: { x: 3200, y: 3200, z: 0 }, handled: false });
  assert.ok(!sent.some((m) => m.includes("after combat")));
});

test("healing and trading are untouched in the ordinary world", (t) => {
  const p = character(t);
  const other = character(t);
  assert.equal(ask("npc-healing:allowed", { player: p, allowed: true }).allowed, true);
  other.getCombat().ticksSinceAttacked = () => 1;
  assert.notEqual(PM.emitCanTrade(p, other), false);
});
