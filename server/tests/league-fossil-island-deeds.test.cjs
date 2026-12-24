// Leagues IV and V Fossil Island rows, completed through their content's events (docs/leagues.md, Tasks).
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { GameConstants } = require("../dist/game/GameConstants");
const MagicMushtrees = require("../plugins/world/MagicMushtrees.plugin.js");

let core;
let next = 1800;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  GameConstants.setWorldProfile("league");
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function character(t, type) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`fossil${next}`);
  player.setProfile("league");
  player.setRegistered(true);
  player.setLocation(new core.Location(3724, 3808, 0));
  player.needsPlacement = false;
  PM.emitPlayerLogin({ player, username: player.getUsername(), isNewAccount: true, profile: "league" });
  for (let i = 0; i < 3; i++) core.TaskManager.process();
  player.setAttribute("league:tutorial-stage", 14);
  player.setAttribute("league:type", type);
  player.setAttribute("league:areas", [1, 2, 8]); // a task completes only with its area unlocked: Fremennik, Fossil Island's
  t.after(() => { PM.emitPlayerLogout({ player, username: player.getUsername() }); player.setRegistered(false); core.TaskManager.cancelTasks(player.getIndex()); });
  return player;
}

const done = (player, id) => {
  const query = { player, ids: [] };
  PM.emitCustomEvent("league:completed-tasks", query);
  return query.ids.includes(id);
};
const item = (name) => {
  for (let id = 0; id < core.CacheDefinitions.getCounts().items; id++) if (core.CacheDefinitions.getItem(id)?.name === name) return id;
};

for (const type of [4, 5]) {
  test(`league ${type}: bank, dog, barge, pendant and the wyvern kill`, (t) => {
    const player = character(t, type);
    PM.emitCustomEvent("museum-camp:built", { player, key: "well" });
    assert.equal(done(player, "build-a-bank-on-fossil-island"), false, "another improvement is not the bank");
    PM.emitCustomEvent("museum-camp:built", { player, key: "bank-chest" });
    PM.emitCustomEvent("museum-camp:dog-petted", { player });
    PM.emitCustomEvent("jewellery:teleport-arrival", { player, key: "digsite", label: "Digsite" });
    assert.equal(done(player, "use-a-digsite-pendant-to-teleport-to-fossil-island"), false, "the Digsite itself is not Fossil Island");
    PM.emitCustomEvent("jewellery:teleport-arrival", { player, key: "digsite", label: "Fossil Island" });
    PM.emitCustomEvent("ferries:arrived", { player, route: "fossil-island" });
    PM.emitCustomEvent("combat-achievements:kill", { player, monster: "Spitting wyvern" });
    for (const id of ["build-a-bank-on-fossil-island", "pet-the-museum-camp-dog", "use-a-digsite-pendant-to-teleport-to-fossil-island", "travel-to-fossil-island", "defeat-a-fossil-island-wyvern"]) {
      assert.ok(done(player, id), id);
    }
  });
}

test("the mycelium row waits for the fourth mushtree, and a herbiboar harvest counts", (t) => {
  const player = character(t, 4);
  const tree = (x, y) => ({ getLocation: () => new core.Location(x, y, x === 3764 ? 1 : 0) });
  const use = (x, y) => MagicMushtrees._test.useMushtree({ player, object: tree(x, y) });
  for (const [x, y] of [[3764, 3880], [3758, 3756], [3677, 3755]]) use(x, y);
  assert.equal(done(player, "fully-unlock-the-mycelium-transportation-system"), false);
  use(3674, 3871);
  assert.ok(done(player, "fully-unlock-the-mycelium-transportation-system"));
  PM.emitCustomEvent("hunter:herbiboar-herb", { player, itemId: item("Grimy ranarr weed") });
  assert.equal(done(player, "receive-a-torstol-from-a-herbiboar"), false);
  PM.emitCustomEvent("hunter:herbiboar-herb", { player, itemId: item("Grimy torstol") });
  assert.ok(done(player, "receive-a-torstol-from-a-herbiboar"));
  for (let i = 0; i < 50; i++) PM.emitCustomEvent("hunter:success", { player, method: "herbiboar" });
  assert.ok(done(player, "catch-a-herbiboar-50-times"));
});
