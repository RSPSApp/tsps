// Run after `yarn build`: node --test tests/giant-dwarf-riki.test.cjs
// What Riki takes and how he looks then: rsprox.com 8017ab2242fd47ef8478bff7deebbb86 t1885-t1903, and the cache's forms of him.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./between-a-rock-harness.cjs");
const { NPC, ITEM, BY, count, attr, varbit, shows, actor, talkTo, go } = require("./giant-dwarf-harness.cjs");

before(h.boot);
after(h.shutdown);

test("Riki takes whatever is brought, and shows it: boots are form 1 of his varbit, clothes form 2, the axe form 4", async (t) => {
  for (const [items, form, saved, last] of [
    [[ITEM.BOOTS], 1, 2, "Don't worry, I'll be back with the rest of the items later!"],
    [[ITEM.CLOTHES], 2, 1, "Don't worry, I'll be back with the rest of the items later!"],
    [[ITEM.AXE_RESTORED], 4, 4, "Don't worry, I'll be back with the rest of the items later!"],
    [[ITEM.BOOTS, ITEM.AXE_RESTORED], 5, 6, "I'll be back with the last item before you know it!"],
    [[ITEM.CLOTHES, ITEM.BOOTS, ITEM.AXE_RESTORED], 7, 7, "Thank... you."],
  ]) {
    const f = actor(t, { at: BY.blasidar, items });
    await talkTo(f, NPC.RIKI);
    await go(f);
    assert.deepEqual([varbit(f, 576), attr(f, "model"), f.said.at(-1).text], [form, saved, last]);
    for (const id of items) assert.equal(count(f, id), 0);
  }
});

for (const id of [ITEM.BOOTS, ITEM.CLOTHES, ITEM.AXE_RESTORED]) test(`Riki waits for the offered ${id} even with a spare`, async (t) => {
  const f = actor(t, { at: BY.blasidar, items: [id, id] });
  await talkTo(f, NPC.RIKI);
  assert.ok(h.shown(f));
  f.player.getInventory().deleteAtSlot(0);
  await go(f);
  assert.equal(count(f, id), 1);
  assert.ok(!attr(f, "model"));
});
