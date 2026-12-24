// Demonic Pacts' Vorkath drops Ava's assembler instead of her head (Wiki, Demonic_Pacts_League boss and drop changes).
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
  player.setUsername(`vrk${next}`);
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

test("a Demonic Pacts character's Vorkath head drops as Ava's assembler; Raging Echoes' and a main character's stays a head", (t) => {
  const getConfig = PM.getPluginConfig.bind(PM);
  let leagueType = 6;
  t.mock.method(PM, "getPluginConfig", (key, fallback) => key === "league:type" ? leagueType : getConfig(key, fallback));
  const head = core.ItemIdentifiers.VORKATHS_HEAD ?? 21907;
  const rolled = (profile) => {
    const drops = [{ itemId: head, amount: 1 }];
    PM.emitCustomEvent("npc-drops:roll", { player: character(t, profile), drops });
    return drops[0].itemId;
  };
  assert.equal(rolled("league"), core.ItemIdentifiers.AVAS_ASSEMBLER);
  assert.equal(rolled("main"), head);
  leagueType = 5;
  assert.equal(rolled("league"), head);
});
