// God books with a real Player: the sermon's special energy restores and updates the orb, sermons do not
// overlap, and a completed book is learned by Jossik. tests/god-books.test.cjs covers the rest with fakes.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
const { Server } = require("../dist/Server"); Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const plugin = require("../plugins/items/GodBooks.plugin");
const data = require("../plugins/items/data/god-books.json");

const HOLY = { index: 0, ...data.gods["Saradomin"] };
let core;
let next = 4900;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PM.emitServerStartup({});
  plugin._test.initialize({ core, emitCustomEvent: PM.emitCustomEvent.bind(PM) });
});
after(() => PM.emitServerShutdown({}));

function actor(t, special = 100) {
  const packets = [];
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: (p) => { packets.push(p); return true; }, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++); player.setUsername("godbook" + next); player.setRegistered(true);
  player.setLocation(new core.Location(3222, 3218, 0));
  player.setSpecialPercentage(special);
  player.getInventory().add(new core.Item(HOLY.complete, 1), false);
  t.after(() => { player.setRegistered(false); core.TaskManager.cancelTasks(player); });
  return { player, packets };
}
const tick = (count) => { for (let i = 0; i < count; i++) core.TaskManager.process(); };

test("a sermon takes 25%, updates the orb and starts the restore", (t) => {
  const { player } = actor(t);
  const bar = t.mock.method(core.CombatSpecial, "updateBar");
  plugin._test.sermon(HOLY, "Preach", player);
  tick(8);
  assert.equal(player.getSpecialPercentage(), 75);
  assert.equal(bar.mock.callCount(), 1, "the orb is updated");
  assert.equal(player.isRecoveringSpecialAttack(), true);
  tick(120);
  assert.ok(player.getSpecialPercentage() > 75, "the energy comes back");
});

test("a second Preach while a sermon runs is ignored; energy and book are re-checked on picking", (t) => {
  const { player } = actor(t, 25);
  plugin._test.sermon(HOLY, "Preach", player);
  plugin._test.sermon(HOLY, "Wedding Ceremony", player);
  assert.equal(plugin._test.preach({ player, itemId: HOLY.complete }), true);
  tick(8);
  assert.equal(player.getSpecialPercentage(), 0);

  const gone = actor(t);
  gone.player.getInventory().deleteAtSlot(0, 1);
  plugin._test.sermon(HOLY, "Preach", gone.player);
  tick(8);
  assert.equal(gone.player.getSpecialPercentage(), 100, "no book, no sermon, no cost");
});

test("completing a book tells Jossik, who then returns it complete", (t) => {
  const { player } = actor(t);
  PM.emitCustomEvent("jossik:book-completed", { player, itemId: HOLY.complete });
  assert.equal(player.getAttribute("jossik:completed-books") & 1, 1);
  assert.equal(player.getAttribute("jossik:unlocked-books") & 1, 1);
});

test("cancelling the player's tasks (a rowboat) does not drop the sermon or block Preach", (t) => {
  const { player } = actor(t);
  const said = [];
  t.mock.method(player, "forceChat", (line) => said.push(line));
  plugin._test.sermon(HOLY, "Preach", player);
  tick(2);
  core.TaskManager.cancelTasks(player);
  tick(8);
  assert.equal(said.length, 3, "all three lines are said");
  assert.equal(player.getSpecialPercentage(), 75);
  plugin._test.sermon(HOLY, "Preach", player);
  tick(8);
  assert.equal(player.getSpecialPercentage(), 50, "a new sermon can start");
});

test("logging out mid-sermon drops its lines and the guard", (t) => {
  const { player } = actor(t);
  const said = [];
  t.mock.method(player, "forceChat", (line) => said.push(line));
  plugin._test.sermon(HOLY, "Preach", player);
  tick(2);
  plugin._test.stopSermon({ player });
  tick(8);
  assert.ok(said.length < 3, "the remaining lines are dropped");
  assert.equal(player.getSpecialPercentage(), 100, "an unfinished sermon costs nothing");
  plugin._test.sermon(HOLY, "Preach", player);
  tick(8);
  assert.equal(player.getSpecialPercentage(), 75);
});
