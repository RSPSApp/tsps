// Raging Echoes sells no Soul Wars or Pest Control experience (Wiki, Raging_Echoes_League).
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
  player.setUsername(`mxp${next}`);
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

test("a Raging Echoes character is refused Soul Wars and Pest Control experience; others are not", (t) => {
  const getConfig = PM.getPluginConfig.bind(PM);
  let leagueType = 5;
  t.mock.method(PM, "getPluginConfig", (key, fallback) => key === "league:type" ? leagueType : getConfig(key, fallback));
  const allowed = (profile, minigame) => {
    const claim = { player: character(t, profile), minigame, allow: true };
    PM.emitCustomEvent("minigame:xp-reward", claim);
    return claim.allow ? true : claim.message;
  };
  const LINE = "Buying XP from Soul wars & Pest Control has been disabled this league.";
  assert.equal(allowed("league", "soul-wars"), LINE);
  assert.equal(allowed("league", "pest-control"), LINE);
  assert.equal(allowed("main", "soul-wars"), true);
  leagueType = 6;
  assert.equal(allowed("league", "soul-wars"), true);
});
