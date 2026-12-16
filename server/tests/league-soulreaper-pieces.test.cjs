// Raging Echoes and Demonic Pacts: every Desert Treasure II boss drops all Soulreaper axe pieces, no duplicates (Wiki, Boosted drops).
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
  player.setUsername(`srp${next}`);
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

test("a league boss's Soulreaper piece is one the character lacks; a main character keeps the boss's own", (t) => {
  const getConfig = PM.getPluginConfig.bind(PM);
  let leagueType = 6;
  t.mock.method(PM, "getPluginConfig", (key, fallback) => key === "league:type" ? leagueType : getConfig(key, fallback));
  const [head, eye, staff, lure] = ["soulreaper_axe_head", "soulreaper_axe_eye", "soulreaper_axe_staff", "soulreaper_axe_lure"].map((name) => core.CacheDefinitions.getObjId(name));
  const roll = (player) => {
    const drops = [{ itemId: head, amount: 1 }];
    PM.emitCustomEvent("npc-drops:roll", { player, drops });
    return drops[0].itemId;
  };
  for (const type of [6, 5]) {
    leagueType = type;
    const player = character(t, "league");
    player.getInventory().add(new core.Item(head, 1));
    player.getInventory().add(new core.Item(eye, 1));
    player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(staff, 1));
    assert.equal(roll(player), lure, `league ${type}`);
  }
  const main = character(t, "main");
  main.getInventory().add(new core.Item(head, 1));
  assert.equal(roll(main), head);
});
