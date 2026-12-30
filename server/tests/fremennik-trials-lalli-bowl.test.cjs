// Run after `yarn build`: node --test tests/fremennik-trials-lalli-bowl.test.cjs
// After The Fremennik Trials, using a bowl on Lalli's stew (cauldron 4149 at
// 2772,3623) gets Lalli's protest from his page's after-quest variant (Wiki
// transcript only; no recording checked). Before this it did nothing.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "fremennik_trials";

const STEW = { id: 4149, x: 2772, y: 3623 };
before(() => h.setup([[2772, 3623]], { definitions: true }));
after(() => h.teardown());

test("a bowl on the stew after the Trials gets Lalli's protest", async (t) => {
  const bowl = h.core.ItemIdentifiers.BOWL;
  const f = h.actor(t, { at: [2771, 3622, 0], stage: h.quest().completionValue, done: ["lost_city", "nature_spirit"], items: [bowl] });
  h.spawn(f, 803, [2770, 3622, 0]);
  const slot = f.player.getInventory().getSlotForItemId(bowl);
  await h.dispatch(f, { type: "item_on_object", objectId: STEW.id, x: STEW.x, y: STEW.y, itemId: bowl, slot, widgetId: 149 << 16 });
  const lines = [];
  for (let idle = 0, i = 0; i < 300 && idle < 4; i++) {
    const line = h.shown(f);
    if (!line) { idle++; h.tick(f); continue; }
    idle = 0;
    if (line.who === "menu") break;
    lines.push(`${line.who}: ${line.text}`);
    await h.continueLine(f);
  }
  assert.ok(lines.some((line) => line.includes("All soup mine!")), JSON.stringify(lines));
  assert.equal(f.player.getInventory().getAmount(bowl), 1);
});
