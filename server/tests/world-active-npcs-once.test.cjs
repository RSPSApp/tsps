// The list of NPCs that act and are seen is made once however many players cross into another map square, and whoever
// reads it after a crossing still gets the NPCs of where the players are now. Run after `yarn build`.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

test("a tick in which many players change map square lists the active NPCs once, and has the ones they reached", async (t) => {
  const { core, player, sdk, ticks } = await scenario(t, { at: [3222, 3218] });
  const { World, NPC, Location } = core;
  const guard = NPC.create(3106, new Location(3215, 3428, 0));
  World.getAddNPCQueue().push(guard);
  t.after(() => { if (guard.isRegistered()) World.getNpcs().remove(guard); });
  sdk.client.read.getPlayer(); // a client is behind this player: it wakes the regions around it
  await ticks(2);
  assert.ok(!World.getActiveNpcsForUpdate().includes(guard), "nobody is near yet");
  const collect = World.collectActiveNpcsForUpdate;
  let made = 0;
  World.collectActiveNpcsForUpdate = function counted() { made++; return collect.call(World); };
  t.after(() => { World.collectActiveNpcsForUpdate = collect; });

  // Varrock, Falador, Draynor, Al Kharid, Lumbridge, Varrock: a crossing each.
  for (const [x, y] of [[3213, 3428], [2965, 3380], [3093, 3244], [3293, 3180], [3222, 3218], [3213, 3428]]) player.moveTo(new Location(x, y, 0));
  assert.ok(World.getActiveNpcsForUpdate().includes(guard), "the NPC where they ended up is active");
  World.rebuildUpdateBuckets();
  assert.ok(World.getNearbyNpcsForUpdate(player).includes(guard), "and sent to them");
  assert.equal(made, 1);
});
