// The list of NPCs that act and are seen is made once however many players cross into another map square, and whoever
// reads it after a crossing still gets the NPCs of where the players are now. Run after `yarn build`.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

test("a tick in which many players change map square lists the active NPCs once, and has the ones they reached", async (t) => {
  const { core, player } = await scenario(t, { at: [3222, 3218] });
  const { World, Location } = core;
  const collect = World.collectActiveNpcsForUpdate;
  let made = 0;
  World.collectActiveNpcsForUpdate = function counted() { made++; return collect.call(World); };
  t.after(() => { World.collectActiveNpcsForUpdate = collect; });

  // Varrock, Falador, Draynor, Al Kharid, Lumbridge, Varrock: a crossing each.
  for (const [x, y] of [[3213, 3428], [2965, 3380], [3093, 3244], [3293, 3180], [3222, 3218], [3213, 3428]]) player.moveTo(new Location(x, y, 0));
  const near = World.getActiveNpcsForUpdate().filter((npc) => npc.getLocation().isWithinDistance(player.getLocation(), 15));
  assert.ok(near.length > 0, "the NPCs around where they ended up are active");
  World.rebuildUpdateBuckets();
  assert.ok(World.getNearbyNpcsForUpdate(player).length > 0, "and sent to them");
  assert.equal(made, 1);
});
