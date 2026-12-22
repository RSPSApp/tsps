// Run after `yarn build`: node --test tests/league-pvp-death.test.cjs
// Wilderness PvP deaths: Trailblazer League (2020) makes them PvM deaths (Wiki, Areas/Wilderness), Trailblazer Reloaded
// loses nothing (Wiki, Leagues IV FAQs). Real engine: every plugin, real Players, the real death hooks and dropItems.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { PlayerDeathTask } = require("../dist/game/task/impl/PlayerDeath");
const { Item } = require("../dist/game/model/Item");

let core, next = 9860;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
  WORLD_ZONE_BOUNDARIES.pvp.push(new Boundary(2944, 3391, 3525, 3967, 0));
});
after(() => PM.emitServerShutdown({}));
// The server loads world.json's PvP zones at startup; a test adds the Wilderness strip itself.
const { WORLD_ZONE_BOUNDARIES } = require("../dist/game/definition/WorldDefinition");
const { Boundary } = require("../dist/game/model/Boundary");

const FIRE_CAPE = 6570;
function leaguer(t, type) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername("pvp" + p.getIndex()); p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setProfile("league");
  p.setAttribute("league:type", type);
  p.setAttribute("league:areas", [21, 2, 11]); // Varlamore, Karamja and the Wilderness unlocked
  p.setLocation(new core.Location(3100, 3600, 0)); p.needsPlacement = false;
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p); });
  p.getInventory().addItem(new Item(FIRE_CAPE, 1));
  p.setLocation(new core.Location(3100, 3600, 0));
  return p;
}

test("a Trailblazer Reloaded Wilderness PvP death loses nothing; a PvM one still drops", (t) => {
  const p = leaguer(t, 4);
  assert.equal(PM.emitShouldDropItemsOnDeath(p, leaguer(t, 4)), false);
  assert.equal(PM.emitShouldDropItemsOnDeath(p, null), null);
  p.setLocation(new core.Location(1640, 3100, 0));
  assert.equal(PM.emitShouldDropItemsOnDeath(p, leaguer(t, 4)), null);
});

test("a Trailblazer League Wilderness PvP death puts the items in the victim's grave, as a PvM one", (t) => {
  const p = leaguer(t, 2);
  assert.equal(PM.emitShouldDropItemsOnDeath(p, leaguer(t, 2)), null);
  for (let i = 0; i < 4; i++) p.getInventory().addItem(new Item(4151, 1));
  PlayerDeathTask.dropItems(p, leaguer(t, 2), p.getLocation());
  assert.ok((p.getAttribute("gravestones:grave")?.items ?? []).length > 0, "a grave, not loot for the killer");
});
