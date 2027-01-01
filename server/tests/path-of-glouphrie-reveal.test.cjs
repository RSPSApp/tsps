"use strict";

/** The Path of Glouphrie: Yewnock's machine starts and Dumpling is seen for what she is, as rsprox.net 1694 times it (ticks 3306 to 3330). */
const { after, before, test } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./quest-capture-harness.cjs");
const s = require("./helpers/path-of-glouphrie-scenes.cjs");
const { refusesTeleports } = require("./helpers/eyes-of-glouphrie-teleports.cjs");

const AT = [2775, 4256, 0], WATCHER = 15294;
const CUTE = 12478, EVIL = 12479;

// A second world configuration. The diary suite also exercises Music with Quests enabled.
require("./helpers/with-plugins-off.cjs")("Music");
h.key = "the_path_of_glouphrie";
before(() => h.setup([[2774, 4256], [2534, 3169]], { definitions: true }));
after(() => h.teardown());

const start = s.startReveal;
s.testControls(test, "reveal", start);
const DISCS = [9622, 9597, 9608], placed = (f) => [3994, 3995, 3996].map((id) => f.player.getPacketSender().getVarp(id));
const seen = (f) => [s.varbit(f, s.STAGE), s.varbit(f, WATCHER), h.stage(f)];

test("the scene's ticks: the village, the creature's change and the way back", async (t) => {
  const f = await start(t);
  assert.deepEqual([s.varbit(f, s.STAGE), h.stage(f)], [18, 18]);
  h.ticks(f, 2);
  assert.deepEqual([s.where(f.player), s.where(s.cast(f, CUTE)), s.view(f)], [[2533, 3169, 0], [2534, 3169, 0], s.inScene()]);
  h.ticks(f, 7);
  assert.ok(s.cast(f, CUTE));
  h.tick(f);
  assert.equal(s.cast(f, CUTE), undefined, "gone at 3316");
  h.ticks(f, 3);
  assert.ok(s.cast(f, EVIL), "there at 3319");
  h.ticks(f, 6);
  assert.notEqual(s.varbit(f, WATCHER), 2);
  h.tick(f);
  assert.deepEqual(seen(f), [20, 2, 18], "found out at 3326");
  h.ticks(f, 2);
  assert.deepEqual([s.where(f.player), s.facing(f), s.view(f), s.held(f)], [AT, [-1, 0], s.backOutside(1), true]);
  h.tick(f);
  assert.deepEqual([s.held(f), placed(f)], [true, DISCS]);
  h.tick(f);
  s.assertFree(f);
  assert.deepEqual([s.view(f), placed(f)], [s.backOutside(0), [-1, -1, -1]], "let go as the screen opens");
  assert.deepEqual(s.sent(f, f.start, "reset"), [[22, "reset"]]);
  assert.deepEqual(s.sent(f, f.start, "move", "look", "jingle", "graphic", "song", "sound").filter(([tick]) => tick > 0), [
    [2, "song", 147], [3, "move", 2534, 3172, 200], [3, "look", 2534, 3168, 100],
    [10, "graphic", 776], [10, "sound", 2943, 0], [23, "song", 772],
  ]);
});

for (const way of s.WAYS_OUT) {
  test(`${way} mid-scene lets the player go, with the creature found out`, async (t) => {
    const f = await start(t);
    h.ticks(f, 6);
    s.takeOut(f, way);
    assert.deepEqual(seen(f), [20, 2, 18]);
  });
}

test("teleports are refused while it plays", async (t) => {
  const f = await start(t);
  h.ticks(f, 3);
  await refusesTeleports(f, h.tick);
});

test("a logout mid-scene is saved at the machine, with the creature found out", async (t) => {
  const f = await start(t);
  h.ticks(f, 6);
  assert.deepEqual(s.logOut(f), AT);
  s.logIn(f);
  assert.deepEqual(seen(f), [20, 2, 18]);
});

test("the machine plays with Music disabled in this world", async (t) => {
  const loaded = h.PM.getLoadedPluginFiles(require("node:path").resolve(__dirname, "../plugins"));
  assert.equal(loaded.has(require.resolve("../plugins/world/Music.plugin")), false);
  assert.equal(loaded.has(require.resolve("../plugins/quests/Quests.plugin")), true);
  const f = await start(t);
  h.ticks(f, 4);
  assert.ok(s.cast(f, CUTE));
  h.ticks(f, 24);
  s.assertFree(f);
});

for (const tick of [0, 1, 2, 3, 10, 13, 20, 22, 23]) test(`logout at reveal +${tick} leaves no pending return`, async (t) => {
  const f = await start(t);
  h.ticks(f, tick);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  assert.deepEqual(s.where(f.player), AT);
  s.assertFree(f);
  assert.deepEqual(seen(f), [20, 2, 18]);
  h.ticks(f, 30);
  assert.deepEqual(s.where(f.player), AT);
  assert.equal(s.cast(f, CUTE), undefined);
  assert.equal(s.cast(f, EVIL), undefined);
});

test("settling the reveal leaves later player effects alone", async (t) => {
  const f = await start(t);
  h.ticks(f, 4);
  const { player } = f;
  player.performAnimation(new h.core.Animation(8459));
  player.performGraphic(new h.core.Graphic(776));
  const animation = player.getAnimationGeneration(), graphic = player.getGraphic();
  h.PM.emitPlayerLogout({ player, username: player.getUsername() });
  assert.equal(player.getAnimationGeneration(), animation);
  assert.equal(player.getGraphic(), graphic);
  s.assertFree(f);
});
