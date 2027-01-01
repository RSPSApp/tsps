// Demonic Pacts opens the Wilderness boss lairs without the medium Wilderness Diary (Wiki, Areas/Wilderness).
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { GameConstants } = require("../dist/game/GameConstants");

let core, Caves;
let next = 2400;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  GameConstants.setWorldProfile("league");
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
  Caves = require("../plugins/bosses/wildernessbosses/Caves.WildernessBosses");
});

function character(t, profile) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`gate${next}`);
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

test("a Demonic Pacts character needs no diary or task at a lair's gate; a Raging Echoes or main character does", (t) => {
  let waived = false;
  const stub = {
    core,
    emitCustomEvent: (name, event) => {
      if (name === "slayer:task-waived") event.waived = waived;
      else PM.emitCustomEvent(name, event);
    },
    getPluginConfig: (key, fallback) => fallback,
  };
  Caves.attach(new Proxy(stub, { get: (target, name) => (name in target ? target[name] : () => {}) }));
  const getConfig = PM.getPluginConfig.bind(PM);
  let leagueType = 6;
  t.mock.method(PM, "getPluginConfig", (key, fallback) => key === "league:type" ? leagueType : getConfig(key, fallback));
  const open = (profile) => Caves._test.meetsGate(character(t, profile), { key: "callisto" });
  assert.equal(open("league"), true);
  assert.equal(open("main"), false);
  waived = true;
  assert.equal(open("main"), true, "a relic that waives the boss task opens the lair");
  waived = false;
  leagueType = 5;
  assert.equal(open("league"), false);
});
