// Run after `yarn build`: node --test tests/sote-essyllt-near-elena.test.cjs
// Song of the Elves' camp ambush: Essyllt arrives where Elena stands, not at the far end of the camp.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "song_of_the_elves";
const CAMP = [2445, 6092, 0], ELENA = [2454, 6091, 0];
const ESSYLLT_5 = 8950;
before(() => h.setup([CAMP, ELENA, [2454, 6092]], { definitions: true }));
after(() => h.teardown());

test("Essyllt arrives beside Elena after the siege", (t) => {
  const f = h.actor(t, { stage: 190, at: CAMP, attributes: {
    "quest.song_of_the_elves.camp-defense-complete": true,
    "quest.song_of_the_elves.late-chapter": 19,
  } });
  h.tick(f);
  const action = { player: f.player, stepId: "SCHkko", kind: "action", handled: false };
  h.PM.emitCustomEvent("npc-dialogue:action", action);
  const boss = [...h.core.World.getNpcs()].find((npc) => npc.isRegistered?.() && npc.getId() === ESSYLLT_5 && npc.getOwner?.() === f.player);
  assert.ok(boss, "Essyllt spawned");
  const at = boss.getLocation();
  const distanceToElena = Math.max(Math.abs(at.getX() - ELENA[0]), Math.abs(at.getY() - ELENA[1]));
  assert.ok(distanceToElena <= 2, `Essyllt is beside Elena, not at ${at.getX()},${at.getY()}`);
  assert.equal(h.core.RegionManager.getClipping(at.getX(), at.getY(), 0), 0, "his tile is walkable");
});
