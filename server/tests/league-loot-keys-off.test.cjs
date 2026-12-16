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

test("loot keys are disabled and a Wilderness PvP death is PvM only for Raging Echoes and Demonic Pacts characters", (t) => {
  const getConfig = PM.getPluginConfig.bind(PM);
  let leagueType = 5;
  t.mock.method(PM, "getPluginConfig", (key, fallback) => key === "league:type" ? leagueType : getConfig(key, fallback));
  t.mock.method(core.Wilderness, "isIn", () => true);
  const answers = (profile) => {
    const player = character(t, profile);
    const keys = { player, disabled: false };
    PM.emitCustomEvent("loot-keys:disabled", keys);
    const grave = { player, killer: {}, pvm: false };
    PM.emitCustomEvent("gravestones:treat-as-pvm", grave);
    return [keys.disabled, grave.pvm];
  };
  assert.deepEqual(answers("league"), [true, true]);
  assert.deepEqual(answers("main"), [false, false]);
  leagueType = 6;
  assert.deepEqual(answers("league"), [true, true]);
  leagueType = 4;
  assert.deepEqual(answers("league"), [false, false]);
});
