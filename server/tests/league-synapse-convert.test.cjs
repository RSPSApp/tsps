// Raging Echoes: Inspect converts a tormented synapse at once (Wiki, Leagues V FAQ).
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
  player.setUsername(`syn${next}`);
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

test("a Raging Echoes character's Inspect on a synapse converts it; others' does not", (t) => {
  const getConfig = PM.getPluginConfig.bind(PM);
  let leagueType = 5;
  t.mock.method(PM, "getPluginConfig", (key, fallback) => key === "league:type" ? leagueType : getConfig(key, fallback));
  const instant = (profile) => {
    const request = { player: character(t, profile), instant: false };
    PM.emitCustomEvent("tormented-synapse:instant", request);
    return request.instant;
  };
  assert.equal(instant("league"), true);
  assert.equal(instant("main"), false);
  leagueType = 6;
  assert.equal(instant("league"), false);
});

test("the synapse's Inspect shows the conversion menu only when content says instant, and the choice swaps the item", (t) => {
  const picks = [];
  const api = new Proxy({ core, emitCustomEvent: (name, event) => PM.emitCustomEvent(name, event), sendMultiChatboxPrompt: (player, title, ...pairs) => picks.push(pairs) },
    { get: (target, name) => (name in target ? target[name] : () => {}) });
  const rewards = require("../plugins/quests/wgs/Rewards.WhileGuthixSleeps")({ api, stage: () => 0, held: () => false, give() {}, val: () => 0, play() {}, ATTRIBUTES: [] });
  const getConfig = PM.getPluginConfig.bind(PM);
  let leagueType = 5;
  t.mock.method(PM, "getPluginConfig", (key, fallback) => key === "league:type" ? leagueType : getConfig(key, fallback));
  const player = character(t, "league");
  player.getInventory().add(new core.Item(29580, 1));
  const synapse = player.getInventory().getItems().find((each) => each?.getId() === 29580);
  rewards.inspect({ player, item: synapse });
  assert.equal(picks.length, 1, "a menu");
  picks[0][1]();
  assert.notEqual(synapse.getId(), 29580);
  const main = character(t, "main");
  main.getInventory().add(new core.Item(29580, 1));
  const other = main.getInventory().getItems().find((each) => each?.getId() === 29580);
  main.getDialogueManager = () => ({ startDialogues() {} });
  rewards.inspect({ player: main, item: other });
  assert.equal(picks.length, 1, "no menu for a main character");
  assert.equal(other.getId(), 29580);
});
