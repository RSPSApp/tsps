// Raging Echoes and Demonic Pacts: loot keys off, and a Wilderness PvP death is a PvM one (Wiki, Areas/Wilderness).
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { GameConstants } = require("../dist/game/GameConstants");

let core;
let next = 2400;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  GameConstants.setWorldProfile("league");
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
});

function character(t, profile) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`lky${next}`);
  player.setProfile(profile);
  player.setRegistered(true);
  player.setLocation(new core.Location(2475, 5144, 0));
  player.needsPlacement = false;
  PM.emitPlayerLogin({ player, username: player.getUsername(), isNewAccount: true, profile });
  for (let i = 0; i < 3; i++) core.TaskManager.process();
  player.setAttribute("league:tutorial-stage", 14);
  player.getInventory().resetItems();
  player.getPacketSender().sendInterfaceRemoval();
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
  });
  return player;
}
after(() => PM.emitServerShutdown({}));

function death(t, profile, leagueType) {
  const getConfig = PM.getPluginConfig.bind(PM);
  t.mock.method(PM, "getPluginConfig", (key, fallback) => key === "league:type" ? leagueType : getConfig(key, fallback));
  const victim = character(t, profile);
  const killer = character(t, profile);
  // setLocation pulls these test characters back to the spawn; the Wilderness is level 11 here.
  victim.location = new core.Location(3100, 3600, 0);
  killer.location = new core.Location(3100, 3601, 0);
  const inventory = victim.getInventory();
  inventory.resetItems();
  inventory.add(new core.Item(4151, 1));
  inventory.add(new core.Item(1127, 1));
  for (const id of [11802, 11832, 11834]) inventory.add(new core.Item(id, 1)); // the three most valuable are kept
  victim.getEquipment().setItem(core.Equipment.CAPE_SLOT, new core.Item(6570, 1));
  const floor = [];
  t.mock.method(core.ItemOnGroundManager, "registerLocation", (owner, item) => (floor.push(item.getId()), { getItem: () => item }));
  require("../dist/game/task/impl/PlayerDeath").PlayerDeathTask.dropItems(victim, killer, victim.location);
  const grave = require("../plugins/world/gravestones/Storage.Gravestones").grave(victim);
  return { victim, floor, grave: (grave?.items ?? []).map((entry) => entry.id), tile: grave && { x: grave.x, y: grave.y } };
}

test("a league Wilderness PvP death is a real PvM death: the items go to a grave at the respawn point", (t) => {
  for (const type of [5, 6]) {
    const { victim, floor, grave, tile } = death(t, "league", type);
    assert.ok(grave.includes(4151) && grave.includes(1127), `type ${type}: tradeables in the grave`);
    assert.ok(grave.includes(6570), `type ${type}: the fire cape unbroken in the grave`);
    assert.deepEqual(floor, [], `type ${type}: nothing on the floor, no broken-item coins`);
    // Where the player really lands: the league's own respawn rule (a locked Lumbridge sends Demonic Pacts to the hub).
    const event = { player: victim, killer: null, handled: false };
    PM.emitCustomEvent("player:respawn", event);
    const landed = event.handled ? victim.getLocation() : core.GameConstants.DEFAULT_LOCATION;
    assert.deepEqual(tile, { x: landed.getX(), y: landed.getY() }, `type ${type}: the grave is where the player respawns, not the death tile`);
    if (type === 6) assert.notDeepEqual(tile, { x: core.GameConstants.DEFAULT_LOCATION.getX(), y: core.GameConstants.DEFAULT_LOCATION.getY() }, "Demonic Pacts: the hub, not locked Lumbridge");
  }
});

test("the ordinary world and Trailblazer Reloaded keep PvP death rules", (t) => {
  for (const [profile, type] of [["main", 5], ["league", 4]]) {
    const { floor, grave } = death(t, profile, type);
    assert.ok(!grave.includes(4151), `${profile}/${type}: the whip is not in a grave`);
    assert.ok(floor.includes(4151), `${profile}/${type}: the whip is on the floor`);
  }
});

test("loot keys are disabled only for Raging Echoes and Demonic Pacts characters", (t) => {
  const getConfig = PM.getPluginConfig.bind(PM);
  let leagueType = 5;
  t.mock.method(PM, "getPluginConfig", (key, fallback) => key === "league:type" ? leagueType : getConfig(key, fallback));
  const disabled = (profile) => {
    const keys = { player: character(t, profile), disabled: false };
    PM.emitCustomEvent("loot-keys:disabled", keys);
    return keys.disabled;
  };
  assert.equal(disabled("league"), true);
  assert.equal(disabled("main"), false);
  leagueType = 6;
  assert.equal(disabled("league"), true);
  leagueType = 4;
  assert.equal(disabled("league"), false);
});
