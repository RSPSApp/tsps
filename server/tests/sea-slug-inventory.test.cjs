const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const at = [2784, 3289, 0];
h.key = "sea_slug";
before(async () => h.setup([[2784, 3289]], { definitions: true }));
after(h.teardown);

// Normal world 82ae8a2e, ticks 687 and 693. Exercise earlier holes and a spare locally.
for (const [from, to] of [[1, 12], [12, 1]]) {
  test(`Sea Slug dries the selected sticks in place (${from} on ${to})`, async t => {
    const I = h.core.ItemIdentifiers;
    const f = h.actor(t, { at, stage: 6 });
    const inv = f.player.getInventory();
    inv.setItem(1, new h.core.Item(I.BROKEN_GLASS_2, 1));
    inv.setItem(4, new h.core.Item(I.DAMP_STICKS, 1));
    inv.setItem(12, new h.core.Item(I.DAMP_STICKS, 1));
    await h.dispatch(f, { type: "inventory_use_on", slot: from, itemId: inv.get(from).getId(),
      target: { kind: "inventory", slot: to, itemId: inv.get(to).getId() } });
    assert.deepEqual([0, 1, 4, 12].map(slot => inv.get(slot).getId()), [-1, I.BROKEN_GLASS_2, I.DAMP_STICKS, I.DRY_STICKS]);
    assert.equal(h.stage(f), 6);
  });
}

test("Rub-together lights the torch in place and keeps the dry sticks", async t => {
  const I = h.core.ItemIdentifiers;
  const f = h.actor(t, { at, stage: 6 });
  const inv = f.player.getInventory();
  f.player.getSkillManager().setCurrentLevel(h.core.Skill.FIREMAKING, 50, false);
  inv.setItem(10, new h.core.Item(I.UNLIT_TORCH, 1));
  inv.setItem(12, new h.core.Item(I.DRY_STICKS, 1));
  await h.dispatch(f, { type: "inventory_action", slot: 12, itemId: I.DRY_STICKS,
    widgetId: 149 << 16, option: "Rub-together", optionIndex: 2 });
  assert.deepEqual([0, 10, 12].map(slot => inv.get(slot).getId()), [-1, I.LIT_TORCH, I.DRY_STICKS]);
  assert.equal(h.stage(f), 7);
});
