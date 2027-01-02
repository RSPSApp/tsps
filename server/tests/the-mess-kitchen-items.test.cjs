// The items of the Mess's kitchen, clicked as a client clicks them in the real hall: a click spends the items it was made on, the bowl comes
// back out of the dough, and a pizza's three ticks belong to its own pair. Run after `yarn build`.
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { ITEM } = require("../plugins/minigames/themess/Shared.TheMess");

const KITCHEN = [1646, 3626, 0];
const ORDINARY = { MEAT_PIE: 2327, PINEAPPLE_PIZZA: 2301, STEW: 2003, SHARK: 385 };
const BASE = "Servery pizza base.";
const PIZZA_TICKS = 3;
const WALK_TICKS = 15;

before(boot);

/** A cook in the kitchen with these items in these slots: `{ slot: id }`. */
async function cook(t, pack, level = 99) {
  const s = await scenario(t, { at: KITCHEN, seed: 1, skills: { cooking: level } });
  const { player, core, sdk } = s;
  const inventory = player.getInventory();
  for (const [slot, id] of Object.entries(pack)) inventory.setItem(Number(slot), new core.Item(id, 1));
  inventory.refreshItems();
  const messages = [];
  const send = player.sendMessage.bind(player);
  player.sendMessage = (text) => { if (!/music track/.test(text)) messages.push(text); return send(text); };
  const { read, write } = sdk.client;
  return {
    ...s, write, messages, inventory,
    experience: () => player.getSkillManager().getExperience(core.Skill.COOKING),
    /** What lies in each slot, empty ones left out. */
    pack: () => Object.fromEntries(inventory.getItems().map((item, slot) => [slot, item]).filter(([, item]) => item?.getId() > 0 && item.getAmount() > 0)
      .map(([slot, item]) => [slot, item.getId()])),
    count: (id) => inventory.getAmount(id),
    boost: (to) => player.getSkillManager().setCurrentLevel(core.Skill.COOKING, to, false),
    async answer(text) {
      const { options } = read.getDialog();
      write.clickDialog(options.indexOf(text));
      await s.ticks(1);
    },
    async useOn(slot, name) {
      const loc = read.getNearbyLocs({ radius: 20 }).find((near) => near.name === name);
      assert.ok(loc, `${name} in sight`);
      const was = inventory.getItems()[slot];
      const id = was.getId(), said = messages.length;
      write.useItemOnLoc(slot, loc.x, loc.y, loc.id);
      for (let tick = 0; tick < WALK_TICKS && was.getId() === id && messages.length === said; tick++) await s.ticks(1);
    },
  };
}

test("dough gives its bowl back, with a full pack too", async (t) => {
  const pack = Object.fromEntries(Array.from({ length: 28 }, (_, slot) => [slot, ITEM.KNIFE]));
  const s = await cook(t, { ...pack, 4: ITEM.BOWL_OF_WATER, 9: ITEM.FLOUR }, 30);
  s.write.useItemOnItem(4, 9);
  await s.ticks(1);
  assert.deepEqual(s.pack(), { ...pack, 4: ITEM.PASTRY_DOUGH, 9: ITEM.BOWL });
  assert.deepEqual(s.messages, []);
});

test("the pizza base gives its bowl back as well, and the menu spends the pair that was clicked, also dragged", async (t) => {
  const s = await cook(t, { 0: ITEM.FLOUR, 1: ITEM.BOWL_OF_WATER, 2: ITEM.FLOUR, 3: ITEM.BOWL_OF_WATER });
  const [flour, water] = s.inventory.getItems();
  s.write.useItemOnItem(2, 3);
  await s.ticks(1);
  s.write.moveInventoryItem(2, 10);
  await s.ticks(1);
  await s.answer(BASE);
  assert.ok(s.inventory.getItems()[0] === flour && s.inventory.getItems()[1] === water, "the other pair is untouched");
  assert.deepEqual(s.pack(), { 0: ITEM.FLOUR, 1: ITEM.BOWL_OF_WATER, 2: ITEM.PIZZA_BASE, 3: ITEM.BOWL });
});

test("a boost that ran out while the menu was open makes no pizza base", async (t) => {
  const s = await cook(t, { 0: ITEM.FLOUR, 1: ITEM.BOWL_OF_WATER }, 64);
  s.boost(65);
  s.write.useItemOnItem(0, 1);
  await s.ticks(1);
  s.boost(64);
  await s.answer(BASE);
  assert.deepEqual(s.pack(), { 0: ITEM.FLOUR, 1: ITEM.BOWL_OF_WATER });
  assert.match(s.messages.at(-1), /level of at least 65/);
});

test("item on item spends the clicked slots", async (t) => {
  for (const [first, second, product] of [
    [ITEM.PASTRY_DOUGH, ITEM.DISH, ITEM.PIE_SHELL],
    [ITEM.PIZZA_BASE, ITEM.TOMATO, ITEM.INCOMPLETE_PIZZA],
    [ITEM.COOKED_MEAT, ITEM.BOWL_OF_WATER, ITEM.STEW_MEAT],
  ]) {
    const s = await cook(t, { 0: first, 1: second, 2: first, 3: second });
    s.write.useItemOnItem(3, 2);
    await s.ticks(1);
    assert.deepEqual(s.pack(), { 0: first, 1: second, 2: product });
  }
  const s = await cook(t, { 0: ITEM.PINEAPPLE, 1: ITEM.KNIFE, 2: ITEM.PINEAPPLE });
  s.write.useItemOnItem(1, 2);
  await s.ticks(1);
  assert.deepEqual(s.pack(), { 0: ITEM.PINEAPPLE, 1: ITEM.KNIFE, 2: ITEM.PINEAPPLE_CHUNKS });
});

test("the pizza is made of the pair that was clicked, three ticks later", async (t) => {
  const s = await cook(t, { 0: ITEM.PLAIN_PIZZA, 1: ITEM.PINEAPPLE_CHUNKS, 2: ITEM.PLAIN_PIZZA, 3: ITEM.PINEAPPLE_CHUNKS });
  const before = s.pack();
  s.write.useItemOnItem(3, 2);
  await s.ticks(PIZZA_TICKS);
  assert.deepEqual(s.pack(), before, "not yet");
  await s.ticks(1);
  assert.deepEqual(s.pack(), { 0: ITEM.PLAIN_PIZZA, 1: ITEM.PINEAPPLE_CHUNKS, 2: ITEM.PINEAPPLE_PIZZA });
});

test("a lone pair clicked again makes one pizza, two pairs make two", async (t) => {
  const pack = { 0: ITEM.PLAIN_PIZZA, 1: ITEM.PINEAPPLE_CHUNKS, 2: ITEM.PLAIN_PIZZA, 3: ITEM.PINEAPPLE_CHUNKS };
  const once = await cook(t, { 0: ITEM.PLAIN_PIZZA, 1: ITEM.PINEAPPLE_CHUNKS });
  const start = once.experience();
  once.write.useItemOnItem(1, 0);
  once.write.useItemOnItem(1, 0);
  await once.ticks(1);
  once.write.useItemOnItem(0, 1);
  await once.ticks(PIZZA_TICKS + 2);
  assert.equal(once.count(ITEM.PINEAPPLE_PIZZA), 1);
  const gained = once.experience() - start;
  assert.ok(gained > 0);

  const both = await cook(t, pack);
  const from = both.experience();
  both.write.useItemOnItem(1, 0);
  await both.ticks(1);
  both.write.useItemOnItem(3, 2);
  await both.ticks(PIZZA_TICKS + 2);
  assert.equal(both.count(ITEM.PINEAPPLE_PIZZA), 2);
  assert.equal(both.experience() - from, gained * 2);
});

test("the same pizza clicked again with a second pair in the pack makes two pizzas, as on main", async (t) => {
  for (const second of [1, 3]) {
    const s = await cook(t, { 0: ITEM.PLAIN_PIZZA, 1: ITEM.PINEAPPLE_CHUNKS, 2: ITEM.PLAIN_PIZZA, 3: ITEM.PINEAPPLE_CHUNKS });
    s.write.useItemOnItem(1, 0);
    await s.ticks(1);
    s.write.useItemOnItem(second, 0);
    await s.ticks(PIZZA_TICKS + 2);
    assert.equal(s.count(ITEM.PINEAPPLE_PIZZA), 2, `chunks of slot ${second}`);
  }
});

test("a dragged pair still makes its pizza, a step does not stop it, and a spare one takes the place of a dropped one", async (t) => {
  const s = await cook(t, { 0: ITEM.PLAIN_PIZZA, 1: ITEM.PINEAPPLE_CHUNKS });
  s.write.useItemOnItem(1, 0);
  await s.ticks(1);
  s.write.moveInventoryItem(0, 12);
  s.write.walk(KITCHEN[0], KITCHEN[1] + 1);
  await s.ticks(PIZZA_TICKS + 1);
  assert.deepEqual(Object.values(s.pack()), [ITEM.PINEAPPLE_PIZZA]);

  const dropped = await cook(t, { 0: ITEM.PLAIN_PIZZA, 1: ITEM.PINEAPPLE_CHUNKS, 2: ITEM.PLAIN_PIZZA });
  dropped.write.useItemOnItem(1, 0);
  await dropped.ticks(1);
  dropped.write.dropItem(0);
  await dropped.ticks(PIZZA_TICKS + 1);
  assert.deepEqual(Object.values(dropped.pack()), [ITEM.PINEAPPLE_PIZZA]);
});

test("no pizza is finished outside the Mess", async (t) => {
  for (let tick = 0; tick <= PIZZA_TICKS; tick++) {
    const s = await cook(t, { 0: ITEM.PLAIN_PIZZA, 1: ITEM.PINEAPPLE_CHUNKS });
    const start = s.experience();
    s.write.useItemOnItem(1, 0);
    await s.ticks(tick);
    s.player.moveTo(new s.core.Location(3222, 3218, 0));
    await s.ticks(PIZZA_TICKS + 2);
    assert.equal(s.experience(), start, `moved away after ${tick} ticks`);
    assert.deepEqual(s.pack(), {});
  }
});

test("an amount typed after being moved out of the Mess takes no meat", async (t) => {
  for (const away of [false, true]) {
    const s = await cook(t, {});
    const table = s.sdk.client.read.getNearbyLocs({ radius: 20 }).find((near) => near.name === "Meat table");
    s.write.interactLoc(table.x, table.y, table.id, "Take-X");
    for (let tick = 0; tick < WALK_TICKS && !s.player.getEnteredAmountAction(); tick++) await s.ticks(1);
    if (away) s.player.moveTo(new s.core.Location(3222, 3218, 0));
    await s.ticks(1);
    s.write.countDialog(3);
    await s.ticks(1);
    assert.equal(s.count(ITEM.RAW_MEAT), away ? 0 : 3);
  }
});

test("the sink, the oven and the buffet take the item that was used on them", async (t) => {
  const sink = await cook(t, { 0: ITEM.BOWL, 1: ITEM.BOWL, 2: ITEM.BOWL });
  await sink.useOn(1, "Sink");
  assert.equal(sink.count(ITEM.BOWL_OF_WATER), 1);
  assert.equal(sink.pack()[1], ITEM.BOWL_OF_WATER);

  const oven = await cook(t, { 0: ITEM.RAW_MEAT, 1: ITEM.RAW_MEAT });
  await oven.useOn(1, "Clay oven");
  assert.deepEqual(oven.pack(), { 0: ITEM.RAW_MEAT, 1: ITEM.COOKED_MEAT });

  const buffet = await cook(t, { 0: ITEM.STEW, 1: ITEM.STEW });
  await buffet.useOn(1, "Buffet table");
  assert.deepEqual(buffet.pack(), { 0: ITEM.STEW });
});

test("the soldiers' own dishes made elsewhere are refused in the Wiki's words", async (t) => {
  // Wiki: Transcript:Ewesey (oldid 15255888).
  for (const [name, line] of [
    ["MEAT_PIE", "They're not going to eat that. Use the ingredients provided here."],
    ["PINEAPPLE_PIZZA", "They're not going to eat that. Use the ingredients provided here."],
    ["STEW", "They're not going to eat that. Use the ingredients provided here."],
    ["SHARK", "They're not going to eat that. Make them meat pies, stew or pineapple pizza."],
  ]) {
    const s = await cook(t, { 0: ORDINARY[name] });
    await s.useOn(0, "Buffet table");
    assert.deepEqual(s.messages, [line], name);
    assert.deepEqual(s.pack(), { 0: ORDINARY[name] });
  }
});
