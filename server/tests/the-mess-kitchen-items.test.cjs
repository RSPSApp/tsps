// The items of the Mess's kitchen, clicked as a client clicks them in the real hall: the bowl comes back out of the dough, nothing is made
// or taken outside the hall, and clicking one slot again and again works through the pack. Run after `yarn build`.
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
    clickLoc(slot, name) {
      const loc = read.getNearbyLocs({ radius: 20 }).find((near) => near.name === name);
      assert.ok(loc, `${name} in sight`);
      write.useItemOnLoc(slot, loc.x, loc.y, loc.id);
    },
    /** Uses a slot on a station and waits until it says something. */
    async useOn(slot, name) {
      const said = messages.length;
      this.clickLoc(slot, name);
      for (let tick = 0; tick < WALK_TICKS && messages.length === said; tick++) await s.ticks(1);
      assert.ok(messages.length > said, `${name} answers`);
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

test("the pizza base gives its bowl back as well", async (t) => {
  const s = await cook(t, { 0: ITEM.FLOUR, 1: ITEM.BOWL_OF_WATER });
  s.write.useItemOnItem(0, 1);
  await s.ticks(1);
  await s.answer(BASE);
  assert.deepEqual(s.pack(), { 0: ITEM.PIZZA_BASE, 1: ITEM.BOWL });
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

/** Slot 0 holds the tool, if any. The slots after it hold `copies` of what is clicked, and the last of them is clicked each time. */
const SAME_SLOT = [
  { name: "knife on pineapple", on: ITEM.PINEAPPLE, tool: ITEM.KNIFE, makes: ITEM.PINEAPPLE_CHUNKS },
  { name: "dough on dish", on: ITEM.PASTRY_DOUGH, with: ITEM.DISH, makes: ITEM.PIE_SHELL },
  { name: "flour on water", level: 30, on: ITEM.FLOUR, with: ITEM.BOWL_OF_WATER, makes: ITEM.PASTRY_DOUGH },
  { name: "chunks on pizza", on: ITEM.PINEAPPLE_CHUNKS, with: ITEM.PLAIN_PIZZA, makes: ITEM.PINEAPPLE_PIZZA },
  { name: "bowl at the sink", on: ITEM.BOWL, at: "Sink" },
  { name: "raw meat on the oven", on: ITEM.RAW_MEAT, at: "Clay oven" },
  { name: "stew on the buffet", on: ITEM.STEW, at: "Buffet table" },
];

// A station is walked to, so of several clicks on it in one tick the last one counts.
test("one slot clicked three or five times uses that many of its kind", async (t) => {
  for (const one of SAME_SLOT) for (const clicks of [3, 5]) for (const apart of [0, 1]) {
    const copies = clicks + (one.at ? 1 : 0);
    const ids = [...(one.tool ? [one.tool] : []), ...Array(copies).fill(one.on), ...Array(one.with ? copies : 0).fill(one.with)];
    const s = await cook(t, { ...ids }, one.level);
    const slot = ids.lastIndexOf(one.on), other = one.tool ? 0 : ids.length - 1;
    if (one.at) await s.useOn(slot, one.at); // the walk there, with a copy of its own
    const left = s.count(one.on);
    for (let click = 0; click < clicks; click++) {
      if (one.at) s.clickLoc(slot, one.at);
      else s.write.useItemOnItem(slot, other);
      await s.ticks(apart);
    }
    await s.ticks(PIZZA_TICKS + 2);
    const used = one.at && apart === 0 ? 1 : clicks;
    assert.equal(left - s.count(one.on), used, `${one.name}, ${clicks} clicks, ${apart} ticks apart`);
    if (one.makes) assert.equal(s.count(one.makes), used, one.name);
  }
});

test("a pineapple pizza is ready three ticks after the click", async (t) => {
  const s = await cook(t, { 0: ITEM.PLAIN_PIZZA, 1: ITEM.PINEAPPLE_CHUNKS });
  const before = s.pack();
  s.write.useItemOnItem(1, 0);
  await s.ticks(PIZZA_TICKS);
  assert.deepEqual(s.pack(), before, "not yet");
  await s.ticks(1);
  assert.deepEqual(s.pack(), { 0: ITEM.PINEAPPLE_PIZZA });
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
