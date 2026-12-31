// Run after `yarn build`: node --test tests/tail-of-two-cats-playthrough.test.cjs
// A Tail of Two Cats from Unferth's first word to the present under his bed, one player, real packets. The trips between
// the places are the test's; the potatoes grow on the test's clock. Every talk is had once: one that ends without moving the
// quest on is had again and counted, and that count is 0.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const { h, ITEM, NPC, HOUSE, actor, count, varbit, group } = require("./tail-of-two-cats-harness.cjs");
const SPHINX_AT = [3300, 2785, 0], APOTHECARY_AT = [3193, 3406, 0], GARDEN_AT = [2920, 3563, 0], HAT_PICKER = 140, INVENTORY = 149 << 16;
const LOG = 1511, TINDERBOX = 590, CAKE = 1897, MILK = 1927, SHEARS = 1735, RAKE = 5341, DIBBER = 5343, POTATO = 5318, VIAL = 227;
before(() => h.setup([HOUSE, SPHINX_AT, APOTHECARY_AT, GARDEN_AT]));
after(() => h.teardown());

const PICKS = ["Yes.", "Ask about Bob's parents.", "I have a cat related question.", "Ask the Sphinx for help for Bob.",
  "Skip cutscene and view summary.", "Yes, teleport me to Unferth's house.", "Talk about A Tail of Two Cats."];
/** Bob's last talk may go on for a hundred ticks with nothing to continue. */
const LONGEST_WAIT = 130;

test("the quest from start to end, every talk had once", async (t) => {
  const real = Date.now();
  let at = real;
  t.mock.method(Date, "now", () => at);
  const f = actor(t, 0, { amulet: ITEM.AMULET });
  const inventory = f.player.getInventory(), slot = (id) => inventory.getItems().findIndex((item) => item?.getId() === id);
  const go = (tile) => { f.player.moveTo(new h.core.Location(...tile)); h.ticks(f, 2); };
  const stages = [];
  let retries = 0;

  async function through(wait = 8) {
    for (let i = 0, idle = 0; i < 500 && idle < wait; i++) {
      const line = h.shown(f);
      if (line?.who === "menu") await h.choose(f, PICKS.find((pick) => h.MultiChatboxPrompt.getPending(f.player).options.includes(pick)));
      else if (group(f) === HAT_PICKER) await h.dispatch(f, { type: "dialogue_continue", widgetId: (HAT_PICKER << 16) | 2, childIndex: -1 });
      else if (line) await h.continueLine(f);
      else { idle++; h.tick(f); continue; }
      idle = 0;
    }
  }
  /** Talks to `id` until the quest is at `stage`. */
  async function talk(id, stage, tile = HOUSE, wait) {
    go(tile);
    const npc = h.spawn(f, id, [tile[0] + 1, tile[1], 0]);
    npc.getMovementQueue().setBlockMovement(true);
    for (let tries = 0; tries < 3 && h.stage(f) !== stage; tries++) {
      if (tries) retries++;
      await h.talk(f, npc);
      await through(wait);
    }
    h.core.World.getNpcs().remove(npc);
    assert.equal(h.stage(f), stage, `after ${JSON.stringify(f.said.slice(-3))}`);
    stages.push(stage);
  }
  const use = async (id, objectId, x, y, ticks = 8) => {
    await h.dispatch(f, { type: "item_on_object", itemId: id, slot: slot(id), widgetId: INVENTORY, objectId, x, y });
    h.ticks(f, ticks);
  };

  await talk(NPC.UNFERTH, 1);
  inventory.adds(ITEM.DEATH_RUNE, 5);
  await talk(NPC.HILD, 2);
  const equipment = f.player.getEquipment(), worn = equipment.get(h.core.Equipment.AMULET_SLOT)?.getId();
  if (worn !== ITEM.AMULET_E) { // given into the pack
    assert.equal(count(f, ITEM.AMULET_E), 1);
    inventory.deleteNumber(ITEM.AMULET_E, 1);
    equipment.setItem(h.core.Equipment.AMULET_SLOT, new h.core.Item(ITEM.AMULET_E, 1));
  }
  await talk(NPC.BOB, 3);
  await talk(NPC.GERTRUDE, 4);
  await talk(NPC.RELDO, 5);
  await talk(NPC.BOB, 6);
  await talk(NPC.SPHINX, 10, SPHINX_AT);

  for (const id of [LOG, TINDERBOX, CAKE, MILK, SHEARS, RAKE, DIBBER]) inventory.adds(id, 1);
  inventory.adds(POTATO, 4);
  go([2917, 3558, 0]);
  await h.dispatch(f, { type: "object_option", id: 9438, x: 2917, y: 3556, clickType: 1 });
  h.ticks(f, 8);
  go([2919, 3558, 0]);
  await use(LOG, 9442, 2919, 3557);
  await use(TINDERBOX, 9442, 2919, 3557);
  go([2920, 3557, 0]);
  await use(CAKE, 9435, 2920, 3556);
  await use(MILK, 9435, 2920, 3556);
  go([2918, 3558, 0]);
  const unferth = h.spawn(f, NPC.UNFERTH, [2917, 3558, 0]);
  await h.dispatch(f, { type: "item_on_npc", targetIndex: unferth.getIndex(), itemId: SHEARS, slot: slot(SHEARS), widgetId: INVENTORY });
  h.ticks(f, 40);
  h.core.World.getNpcs().remove(unferth);
  go(GARDEN_AT);
  await use(RAKE, 9399, 2919, 3563, 20);
  await use(POTATO, 9399, 2919, 3563);
  assert.deepEqual([1029, 1030, 1031, 1032, 1033].map((id) => varbit(f, id)), [1, 2, 4, 8, 4], "the chores done, the potatoes planted");
  for (let i = 0; i < 2100 && h.stage(f) === 10; i++) { at += 600; h.tick(f); }
  assert.equal(h.stage(f), 20);
  stages.push(20);
  await through();
  assert.ok(f.said.some(({ text }) => text.startsWith("Well done, that's all the chores finished!")));

  await talk(NPC.UNFERTH, 30);
  await talk(NPC.APOTHECARY, 40, APOTHECARY_AT);
  const { Equipment: E, Item, ItemIdentifiers: I } = h.core;
  assert.equal(count(f, ITEM.NURSE_HAT), 1);
  inventory.deleteNumber(ITEM.NURSE_HAT, 1);
  for (const [place, id] of [[E.HEAD_SLOT, ITEM.NURSE_HAT], [E.BODY_SLOT, I.DESERT_SHIRT], [E.LEG_SLOT, I.DESERT_ROBE]]) f.player.getEquipment().setItem(place, new Item(id, 1));
  inventory.adds(VIAL, 1);
  await talk(NPC.UNFERTH, 50);
  assert.equal(count(f, VIAL), 0);
  await talk(NPC.BOB, 60, HOUSE, LONGEST_WAIT);
  assert.equal(f.said.at(-1).text, "Phew!", "his talk is heard to its end");
  await talk(NPC.UNFERTH, 70);
  assert.equal(h.quest().isComplete(f.player), true);
  await h.dispatch(f, { type: "interface_close" });
  await h.dispatch(f, { type: "inventory_action", itemId: ITEM.PRESENT, slot: slot(ITEM.PRESENT), widgetId: 3214, option: "Open" });
  assert.deepEqual([count(f, ITEM.PRESENT), count(f, ITEM.MOUSE_TOY), count(f, ITEM.LAMP)], [0, 1, 2]);
  t.diagnostic(`PLAYTHROUGH stages ${stages.join(" ")}, lines ${f.said.length}, talks had again ${retries}`);
  assert.equal(retries, 0, "talks had again");
});
