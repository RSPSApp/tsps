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

for (const kind of ["npc_option", "item_on_npc", "inventory_use_on"]) test(`${kind} during Marley's bites leaves one scheduled reply`, async (t) => {
  const itemId = h.core.ItemIdentifiers.STEAK_SANDWICH;
  const f = h.actor(t, { stage: 1, at: [3085, 3471, 0], attributes: { [MARLEY]: 10 }, items: [itemId, itemId] });
  const marley = h.spawn(f, 10642, [3086, 3471, 0]);
  const index = marley.getIndex();
  await h.talk(f, marley);
  await h.continueLine(f);
  await h.continueLine(f);
  assert.equal(h.shown(f)?.text, "You give the steak sandwich to Marley.");
  await h.continueLine(f);
  const start = f.tick;
  const clicks = {
    npc_option: { type: kind, index, clickType: 1 },
    item_on_npc: { type: kind, targetIndex: index, itemId, slot: 1, widgetId: 149 << 16 },
    inventory_use_on: { type: kind, itemId, slot: 1, target: { kind: "npc", id: index } },
  };
  for (let tick = 1; tick <= 5; tick++) {
    if (tick % 2) await f.connection.dispatch([clicks[kind]]);
    h.tick(f);
    assert.equal(h.shown(f), null, `still eating at +${tick}`);
  }
  h.tick(f);
  assert.match(h.shown(f)?.text ?? "", /hit the spot/);
  await h.converse(f, () => h.continueLine(f));
  assert.deepEqual(f.said.filter(line => line.text.includes("hit the spot")).map(line => line.tick), [start + 6]);
  assert.equal(f.said.filter(line => line.text.includes("Excellent! I'll be on my way then.")).length, 1);
  assert.equal(f.player.getAttribute(MARLEY), 40);
  assert.equal(f.player.getInventory().getAmount(itemId), 1);
});

// 47c392ab t1290 (bread), 0a5a5e4d t16448 (meat). Add a spare before the clicked ingredient.
for (const ingredient of ["BREAD", "COOKED_MEAT"]) {
  for (const [from, to] of [[17, 6], [6, 17]]) {
    test(`Marley's sandwich uses the selected ${ingredient} with slots ${from} on ${to}`, async t => {
      const I = h.core.ItemIdentifiers;
      const items = Array(28).fill(I.LOGS);
      items[0] = items[6] = I[ingredient];
      items[4] = ingredient === "BREAD" ? I.COOKED_MEAT : I.BREAD;
      items[17] = I.KNIFE;
      const f = h.actor(t, { stage: 1, at: [3085, 3471, 0], attributes: { [MARLEY]: 10 }, items });
      await h.dispatch(f, { type: "inventory_use_on", slot: from, itemId: items[from],
        target: { kind: "inventory", slot: to, itemId: items[to] } });
      const inv = f.player.getInventory();
      assert.equal(inv.getAmount(I.STEAK_SANDWICH), 1);
      assert.equal(inv.get(0).getId(), I[ingredient]);
      assert.equal(inv.get(4).getId(), I.STEAK_SANDWICH);
      assert.equal(inv.get(6).getId(), -1);
      assert.equal(inv.get(17).getId(), I.KNIFE);
    });
  }
}
