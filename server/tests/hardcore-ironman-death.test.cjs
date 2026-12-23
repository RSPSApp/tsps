// Run after `yarn build`: node --test tests/hardcore-ironman-death.test.cjs
// A Hardcore's death counts whichever plugin takes the respawn (#7828): every plugin loaded, a real
// Player, and a death as the game starts it.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

const Groups = require("../plugins/interface/Grouping.plugin")._test.Store;
const GroupIronman = require("../plugins/modes/GroupIronman.plugin")._test;
const REVOKED = "You have fallen as a Hardcore Ironman, your Hardcore status has been revoked.";

let core;
let api;
let dir;
/** Players whose death this test's own hook takes, as a minigame's does: safe or not, and out of the area. */
const taken = new Map();

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "hardcore-death-"));
  process.env[Groups.FILE_ENV] = path.join(dir, "groups.json");
  process.env[GroupIronman.Store.FILE_ENV] = path.join(dir, "group-ironman.json");
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  api = PM.createApi("HardcoreDeathTest");
  // Registered before the plugins, so it answers first.
  api.onShouldDropItemsOnDeath((event) => {
    if (taken.has(event.player)) event.shouldDrop = taken.get(event.player).itemsLost;
  });
  api.onPlayerDeath((event) => {
    if (!taken.has(event.player)) return;
    event.handled = true;
    event.player.setArea(null);
  });
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => {
  PM.emitServerShutdown({});
  fs.rmSync(dir, { recursive: true, force: true });
});

let next = 9700;
function hardcore(t, mode = "hardcore") {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`hcim${player.getIndex()}`);
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.moveTo(core.GameConstants.DEFAULT_LOCATION);
  PM.emitCustomEvent("ironman:set-mode", { player, mode });
  player.messages = [];
  player.sendMessage = (text) => player.messages.push(text);
  t.after(() => {
    taken.delete(player);
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player);
  });
  return player;
}

/** The whole death: Death's Office only takes a grave whose owner is dying, which a bare PlayerDeathTask never says. */
function die(player) {
  player.appendDeath();
  assert.equal(player.isDyingReturn(), true);
  for (let tick = 0; tick < 12 && player.isDyingReturn(); tick++) core.TaskManager.process();
  assert.equal(player.isDyingReturn(), false);
}

function modeOf(player) {
  const query = { player };
  PM.emitCustomEvent("ironman:mode", query);
  return query.mode;
}

test("a first death that loses items, which Death's Office takes, ends Hardcore status", (t) => {
  const player = hardcore(t);
  player.getInventory().adds(core.ItemIdentifiers.BRONZE_AXE, 1).adds(core.ItemIdentifiers.SHRIMPS, 1)
    .adds(core.ItemIdentifiers.BRONZE_DAGGER, 1).adds(core.ItemIdentifiers.SHORTBOW, 1).adds(core.ItemIdentifiers.WOODEN_SHIELD, 1);
  let entered = false;
  api.onCustomEvent("deaths-office:entered", (event) => { if (event.player === player) entered = true; });
  die(player);
  assert.equal(entered, true, "Death's Office took the respawn");
  assert.equal(modeOf(player), "ironman");
  assert.equal(player.messages.filter((text) => text === REVOKED).length, 1);
  die(player);
  assert.equal(player.messages.filter((text) => text === REVOKED).length, 1, "once only");
});

test("a death another plugin takes counts when it loses items, and not when it is safe", (t) => {
  const unsafe = hardcore(t);
  taken.set(unsafe, { itemsLost: true });
  die(unsafe);
  assert.equal(modeOf(unsafe), "ironman");
  const safe = hardcore(t);
  taken.set(safe, { itemsLost: false });
  die(safe);
  assert.equal(modeOf(safe), "hardcore");
  assert.equal(safe.messages.includes(REVOKED), false);
});

test("a Hardcore group loses a life in an unsafe area whose plugin takes the respawn and clears the area", (t) => {
  const { Common, Store } = GroupIronman;
  const player = hardcore(t, "group-hardcore");
  const record = { groupId: "g", variant: "hardcore", formed: 1, lives: 2 };
  const group = { id: "g", ironman: true, members: [] };
  t.mock.method(Common, "groupOf", () => ({ group }));
  t.mock.method(Store, "get", () => record);
  t.mock.method(Store, "update", () => {});
  t.mock.method(Common, "tellGroup", () => {});
  taken.set(player, { itemsLost: false });
  die(player);
  assert.equal(record.lives, 2, "a safe death outside those areas costs nothing");
  const area = { pluginName: "PestControl", getName: () => "Pest Control" };
  let current = area;
  player.getArea = () => current;
  player.setArea = (value) => { current = value; };
  die(player);
  assert.equal(current, null, "the area was cleared before player:died");
  assert.equal(record.lives, 1);
});
