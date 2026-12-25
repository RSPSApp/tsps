// Run after `yarn build`: node --test tests/superheat-blurite-level.test.cjs
// Wiki (Blurite bar): Superheat Item smelts blurite at 10 Smithing, a furnace at 13. The spell asked for the furnace's
// 13. Real packets and plugins: the spell cast on the ore in the pack, and the ore used on Lumbridge's furnace.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const FURNACE = { id: 24009, tile: [3226, 3256], beside: [3228, 3255, 0] };
let core, I, Skill;

before(async () => {
  await h.setup([[3226, 3256]]);
  core = h.core;
  I = core.ItemIdentifiers;
  Skill = core.Skill;
});
after(() => h.teardown());

const count = (f, id) => f.player.getInventory().getAmount(id);
const xp = (f) => f.player.getSkillManager().getExperience(Skill.SMITHING);

function smith(t, smithing, done = ["the_knights_sword"]) {
  const f = h.actor(t, { at: FURNACE.beside, done });
  for (const [skill, level] of [[Skill.MAGIC, 60], [Skill.SMITHING, smithing]]) {
    f.player.getSkillManager().setMaxLevels(skill, level);
    f.player.getSkillManager().setCurrentLevel(skill, level, false);
  }
  for (const [id, amount] of [[I.NATURE_RUNE, 5], [I.FIRE_RUNE, 20], [I.BLURITE_ORE, 1]]) f.player.getInventory().adds(id, amount);
  h.ticks(f, 2);
  f.messages.length = 0;
  return f;
}

async function superheat(f, ore = I.BLURITE_ORE) {
  const spell = core.CacheDefinitions.getSpellByName("Superheat Item");
  await f.connection.dispatch([{ type: "widget_target", sourceWidgetId: spell.widgetId, sourceItemId: spell.itemId, sourceSlot: -1,
    targetWidgetId: 149 << 16, targetItemId: ore, targetSlot: f.player.getInventory().getSlotForItemId(ore) }]);
  h.ticks(f, 2);
}

test("Superheat Item smelts blurite at 10 Smithing", async (t) => {
  const f = smith(t, 10);
  const before = xp(f);
  await superheat(f);
  assert.equal(count(f, I.BLURITE_BAR), 1);
  assert.equal(count(f, I.NATURE_RUNE), 4);
  assert.equal(xp(f) - before, 8);
});

test("at 9 it refuses by the spell's own level, with nothing used", async (t) => {
  const f = smith(t, 9);
  await superheat(f);
  assert.equal(count(f, I.BLURITE_BAR), 0);
  assert.deepEqual([count(f, I.BLURITE_ORE), count(f, I.NATURE_RUNE), count(f, I.FIRE_RUNE)], [1, 5, 20]);
  assert.ok(f.messages.some((m) => m.text === "You need a Smithing level of 10 to smelt blurite."));
});

test("without The Knight's Sword, or on a free world, it refuses as the furnace does, with nothing used", async (t) => {
  for (const [done, members, text] of [
    [[], true, "You need to complete The Knight's Sword to smelt a blurite bar."],
    [["the_knights_sword"], false, "You need to be on a members world to smelt that bar."],
  ]) {
    const f = smith(t, 60, done);
    const before = [xp(f), f.player.getSkillManager().getExperience(Skill.MAGIC)];
    const world = t.mock.method(core.WorldDefinition, "isMembersWorld", () => members);
    await superheat(f);
    assert.deepEqual([I.BLURITE_BAR, I.BLURITE_ORE, I.NATURE_RUNE, I.FIRE_RUNE].map((id) => count(f, id)), [0, 1, 5, 20], text);
    assert.deepEqual([xp(f), f.player.getSkillManager().getExperience(Skill.MAGIC)], before);
    assert.equal(f.messages.filter((m) => m.text === text).length, 1, JSON.stringify(f.messages));
    world.mock.restore();
  }
});

test("a furnace still asks for 13", async (t) => {
  for (const [level, bars] of [[12, 0], [13, 1]]) {
    const f = smith(t, level);
    const slot = f.player.getInventory().getSlotForItemId(I.BLURITE_ORE);
    await f.connection.dispatch([{ type: "item_on_object", itemId: I.BLURITE_ORE, slot, widgetId: 149 << 16, objectId: FURNACE.id, x: FURNACE.tile[0], y: FURNACE.tile[1] }]);
    h.ticks(f, 12);
    assert.equal(f.messages.some((m) => m.text === "You need a Smithing level of 13 to smelt a blurite bar."), bars === 0);
    assert.equal(count(f, I.BLURITE_BAR), bars, `Smithing ${level}`);
  }
});

test("every bar the Wiki marks members is refused by spell on a free world, with nothing used", async (t) => {
  t.mock.method(core.WorldDefinition, "isMembersWorld", () => false);
  for (const [ore, coal] of [[I.LOVAKITE_ORE, 2], [I.PERFECT_GOLD_ORE, 0]]) {
    const f = smith(t, 60);
    f.player.getInventory().adds(ore, 1);
    if (coal) f.player.getInventory().adds(I.COAL, coal);
    await superheat(f, ore);
    assert.deepEqual([ore, I.COAL, I.NATURE_RUNE, I.FIRE_RUNE].map((id) => count(f, id)), [1, coal, 5, 20]);
    assert.ok(f.messages.some((m) => m.text === "You need to be on a members world to smelt that bar."), JSON.stringify(f.messages));
  }
});
