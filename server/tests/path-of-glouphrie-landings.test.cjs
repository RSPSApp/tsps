"use strict";

/** The Path of Glouphrie: where the storeroom's tunnel and the Poison Waste's sewer let the player out (rsprox.com 2325d95e t3740, t5732; rsprox.net 1694 t2952, t3919). */
const { after, before, test } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./quest-capture-harness.cjs");

const TUNNEL = 49619, SEWER = 49868;

h.key = "the_path_of_glouphrie";
before(() => h.setup([[2544, 9570], [2789, 4242], [2321, 3101], [1473, 4238]], { definitions: true }));
after(() => h.teardown());

for (const [name, stage, at, object, tile, landing] of [
  ["the storeroom's tunnel", 6, [2544, 9570, 0], TUNNEL, [2544, 9571], [2789, 4242, 0]],
  ["the sewer", 40, [2321, 3101, 0], SEWER, [2322, 3101], [1473, 4238, 0]],
]) test(name, async (t) => {
  const f = h.actor(t, { stage, at, attributes: { "the-path-of-glouphrie:migration": 2 } });
  h.ticks(f, 2);
  await h.dispatch(f, { type: "object_option", id: object, x: tile[0], y: tile[1], clickType: 1 });
  h.ticks(f, 12);
  const now = f.player.getLocation();
  assert.deepEqual([now.getX(), now.getY(), now.getZ()], landing, JSON.stringify(f.messages.slice(-2)));
  assert.equal(h.core.RegionManager.blocked(now, null), false);
});
