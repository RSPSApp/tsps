// Run after `yarn build`: node --test tests/akd-kourend-respawn-hook.test.cjs
// A Kingdom Divided: a death at the Kourend Castle respawn point is a respawn policy, so the later
// onPlayerDeath hooks still run and the respawn still moves the player to the castle.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "a_kingdom_divided";
const RESPAWN = "quest.a_kingdom_divided.respawn";
const AT = [1634, 3679, 0];

before(() => h.setup([[1634, 3679]], { definitions: true }));
after(() => h.teardown());

test("Kourend respawn leaves later death hooks running and still moves the player", (t) => {
  const f = h.actor(t, { stage: 150, at: [1620, 3670, 0], attributes: { [RESPAWN]: "kourend" } });
  let later = false;
  h.PM.createApi("A later death observer").onPlayerDeath(() => { later = true; });
  const death = { player: f.player, killer: null, itemsLost: true, handled: false };
  h.PM.emitPlayerDeath(death);
  assert.equal(later, true, "a later onPlayerDeath hook still runs");
  assert.equal(death.handled, false, "the quest does not take the death itself");
  const crystal = { player: f.player, escape: true, handled: false };
  h.PM.emitCustomEvent("player:respawn", crystal);
  assert.equal(crystal.handled, false, "an escape crystal's request is not a death: the current respawn choice answers it");
  const respawn = { player: f.player, killer: null, handled: false };
  h.PM.emitCustomEvent("player:respawn", respawn);
  assert.equal(respawn.handled, true);
  const at = f.player.getLocation();
  assert.deepEqual([at.getX(), at.getY(), at.getZ()], AT);
});
