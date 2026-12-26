const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "below_ice_mountain";
const MARLEY = "quest.below_ice_mountain.marley";
before(async () => h.setup([[3086, 3471]]));
after(() => h.teardown());

for (const count of [1, 2]) test(`restarting at Marley's handover box takes only one sandwich (carrying ${count})`, async (t) => {
  const sandwich = h.core.ItemIdentifiers.STEAK_SANDWICH;
  const f = h.actor(t, { stage: 1, at: [3085, 3471, 0], attributes: { [MARLEY]: 10 }, items: Array(count).fill(sandwich) });
  const marley = h.spawn(f, 10642, [3086, 3471, 0]);
  const remaining = () => f.player.getInventory().getAmount(sandwich);
  await h.talk(f, marley);
  assert.match(h.shown(f)?.text ?? "", /Hey Marley/);
  await h.continueLine(f);
  assert.match(h.shown(f)?.text ?? "", /Pass it over/);
  assert.equal(remaining(), count);
  await h.continueLine(f);
  assert.equal(h.shown(f)?.text, "You give the steak sandwich to Marley.");
  assert.equal(f.player.getAttribute(MARLEY), 35);
  assert.equal(remaining(), count - 1);
  await h.dispatch(f, { type: "npc_option", index: marley.getIndex(), clickType: 1 });
  assert.equal(remaining(), count - 1);
  assert.match(h.shown(f)?.text ?? "", /hit the spot/);
  await h.converse(f, () => h.continueLine(f));
  assert.equal(f.player.getAttribute(MARLEY), 40);
  assert.equal(remaining(), count - 1);
});
