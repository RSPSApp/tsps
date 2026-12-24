// Run after `yarn build`: node --test tests/lunar-ore-pickaxe.test.cjs
//
// Lunar Diplomacy's stalagmites are mined with the pickaxe any rock is: wielded or carried, ornamented or not.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const STALAGMITE = 15251;
const LUNAR_ORE = 9076;
const STAGE_STAFF_MADE = 155;
let I;

before(async () => {
  h.key = "lunar_diplomacy";
  await h.setup([[2304, 10304]], { definitions: true });
  I = h.core.ItemIdentifiers;
});
after(() => h.teardown());

async function mine(t, { carried = [], wielded = null } = {}) {
  const f = h.actor(t, { stage: STAGE_STAFF_MADE, at: [2321, 10342, 2], done: [], items: carried });
  f.player.getSkillManager().setMaxLevels(h.core.Skill.MINING, 99);
  f.player.getSkillManager().setCurrentLevel(h.core.Skill.MINING, 99, false);
  if (wielded) f.player.getEquipment().setItem(h.core.Equipment.WEAPON_SLOT, new h.core.Item(wielded, 1));
  await h.clickObject(f, STALAGMITE, [2321, 10343]);
  h.ticks(f, 8);
  return { ore: f.player.getInventory().getAmount(LUNAR_ORE), said: f.messages.map((m) => m.text) };
}

test("a carried pickaxe mines an ore", async (t) => {
  assert.equal((await mine(t, { carried: [I.RUNE_PICKAXE] })).ore, 1);
});

test("a wielded pickaxe mines an ore", async (t) => {
  assert.equal((await mine(t, { wielded: I.RUNE_PICKAXE })).ore, 1);
});

test("an ornamented pickaxe mines an ore", async (t) => {
  assert.equal((await mine(t, { carried: [I.INFERNAL_PICKAXE_OR_] })).ore, 1);
});

test("without a pickaxe the stalagmite is left alone", async (t) => {
  const { ore, said } = await mine(t);
  assert.equal(ore, 0);
  assert.ok(said.includes("You need a pickaxe to mine the stalagmite."));
});
