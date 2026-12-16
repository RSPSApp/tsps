// Raging Echoes and Demonic Pacts: rocks, trees and NPCs respawn 3x as fast (Wiki, Raging_Echoes_League).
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
  player.setUsername(`rsp${next}`);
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

test("respawn waits shrink to a third on league 5 and 6 worlds only", (t) => {
  const getConfig = PM.getPluginConfig.bind(PM);
  let leagueType = 5;
  t.mock.method(PM, "getPluginConfig", (key, fallback) => key === "league:type" ? leagueType : getConfig(key, fallback));
  const waits = () => {
    const object = { getId: () => 1, getLocation: () => new core.Location(3200, 3200, 0) };
    const npc = { ticks: 30 }, rock = { object, rock: "Copper rocks", ticks: 50 }, tree = { object, respawnTicks: 59, handled: false }, done = { object, respawnTicks: 59, handled: true }, one = { ticks: 2 };
    PM.emitCustomEvent("npc:respawn-ticks", npc);
    PM.emitCustomEvent("mining:respawn-ticks", rock);
    PM.emitCustomEvent("woodcutting:deplete-tree", tree);
    PM.emitCustomEvent("woodcutting:deplete-tree", done);
    PM.emitCustomEvent("npc:respawn-ticks", one);
    return [npc.ticks, rock.ticks, tree.respawnTicks, done.respawnTicks, one.ticks];
  };
  assert.deepEqual(waits(), [10, 16, 19, 59, 1]);
  leagueType = 6;
  assert.deepEqual(waits(), [10, 16, 19, 59, 1]);
  leagueType = 4;
  assert.deepEqual(waits(), [30, 50, 59, 59, 2]);
  leagueType = 0;
  assert.deepEqual(waits(), [30, 50, 59, 59, 2]);
});
