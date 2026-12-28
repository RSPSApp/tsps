const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const at = [3085, 3259, 0];
h.key = "prince_ali_rescue";
before(async () => h.setup([[3086, 3259]], { definitions: true }));
after(h.teardown);

for (const [from, to] of [[9, 11], [11, 9]]) {
  test(`dye the selected wig with slots ${from} on ${to}, leaving both spares`, async t => {
    const I = h.core.ItemIdentifiers;
    const items = [I.YELLOW_DYE, I.WIG_2, ...Array(7).fill(I.LOGS), I.YELLOW_DYE, I.LOGS, I.WIG_2];
    const f = h.actor(t, { at, stage: 20, items, done: [] });
    await h.dispatch(f, { type: "inventory_use_on", slot: from, itemId: items[from],
      target: { kind: "inventory", slot: to, itemId: items[to] } });
    assert.deepEqual(f.player.getInventory().getItems().slice(0, 12).map(item => item.getId()),
      [...items.slice(0, 9), I.WIG, I.LOGS, -1]);
  });
}

test("Aggie shows the ingredients before exchanging them for paste (f5089c30 t3196–3210)", async t => {
  const I = h.core.ItemIdentifiers;
  const items = [I.BUCKET_OF_WATER, I.REDBERRIES, I.ASHES, I.POT_OF_FLOUR];
  const f = h.actor(t, { at, stage: 20, items, done: [] });
  const aggie = h.spawn(f, h.core.NpcIdentifiers.AGGIE, [3086, 3259, 0]);
  await h.talk(f, aggie);
  const choices = ["Can you make skin paste?", "Yes please. Mix me some skin paste."];
  for (let i = 0; i < 20; i++) {
    const line = h.shown(f);
    if (!line || line.text?.startsWith("You hand the ash")) break;
    if (line.who === "menu") await h.choose(f, choices.shift());
    else await h.continueLine(f);
  }
  const group = () => f.player.getPacketSender().getChatboxGroupId();
  assert.equal(group(), 11, JSON.stringify(f.said.slice(-3)));
  assert.deepEqual(f.calls.filter(c => c.name === "sendItemOnInterfaces").map(c => c.args.slice(0, 3)),
    [[(11 << 16) | 1, I.REDBERRIES, 400], [(11 << 16) | 3, I.POT_OF_FLOUR, 400]]);
  assert.equal(f.player.getDialogueManager().getCurrent().getText(),
    "You hand the ash, flour, water and redberries to Aggie.<br>She tips the ingredients into a cauldron and mutters<br>some words.");
  await h.dispatch(f, { type: "dialogue_continue", widgetId: (11 << 16) | 4, childIndex: -1 });
  assert.match(h.shown(f).text, /Tourniquet/);
  const inv = f.player.getInventory();
  assert.deepEqual(items.map(id => inv.getAmount(id)), [1, 1, 1, 1]);
  await h.continueLine(f);
  assert.equal(group(), 193);
  assert.deepEqual(items.map(id => inv.getAmount(id)), [0, 0, 0, 0]);
  assert.equal(inv.getAmount(I.PASTE), 1);
});
