// Raging Echoes and Demonic Pacts have no damage cap on Zulrah (Wiki, the league pages' boss changes).
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { GameConstants } = require("../dist/game/GameConstants");

let core, Shared, Shrine;
let next = 2400;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  GameConstants.setWorldProfile("league");
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
  Shared = require("../plugins/bosses/zulrah/Shared.Zulrah");
  Shrine = require("../plugins/bosses/zulrah/Shrine.Zulrah");
});

function character(t, profile) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`zul${next}`);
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

test("a league character's 70 lands whole on Zulrah; a main character's is cut to 45-50", (t) => {
  t.mock.method(Shared, "isZulrah", () => true);
  t.mock.method(Shared, "api", () => ({ emitCustomEvent: (name, event) => PM.emitCustomEvent(name, event) }));
  const getConfig = PM.getPluginConfig.bind(PM);
  let leagueType = 6;
  t.mock.method(PM, "getPluginConfig", (key, fallback) => key === "league:type" ? leagueType : getConfig(key, fallback));
  const landed = (profile) => {
    const part = { damage: 70, getDamage() { return this.damage; }, setDamage(value) { this.damage = value; } };
    Shrine.capDamage({ npc: { __zulrahFight: { player: character(t, profile) } }, hit: { getHits: () => [part], updateTotalDamage() {} } });
    return part.damage;
  };
  assert.equal(landed("league"), 70);
  assert.ok(landed("main") <= 50);
  leagueType = 5;
  assert.equal(landed("league"), 70);
  leagueType = 2;
  assert.ok(landed("league") <= 50);
});
