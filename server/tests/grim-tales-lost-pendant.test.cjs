// From server/: node --test tests/grim-tales-lost-pendant.test.cjs (after yarn build).
// Miazrqa must not take a pendant the player no longer carries or free Rupert without it.
// The quest stage is supplied; the conversation runs with every plugin on the real map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

before(async () => {
  await h.setup([[2967, 3474]]);
  h.key = "grim_tales";
});
after(() => h.teardown());

test("Miazrqa does not accept a lost pendant or free Rupert", async (t) => {
  const f = h.actor(t, { at: [2967, 3474, 0], stage: 5, done: ["witchs_house"] });
  const miazrqa = h.spawn(f, h.core.NpcIdentifiers.MIAZRQA, [2967, 3473, 0]);
  const lines = await h.converse(f, () => h.talk(f, miazrqa));
  assert.equal(h.stage(f), 5, lines.join("\n"));
  assert.equal(f.player.getInventory().getAmount(h.core.ItemIdentifiers.MIAZRQAS_PENDANT), 0);
});
