// Run after `yarn build`: node --test tests/fairytale-ii-brewing.test.cjs
//
// Brewing magic essence against the public recordings named in fairytale-ii-harness.cjs.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, LEFT, setup, watchHooks, enter, id, count, of, at, texts, slotOf, use, setLevel } = require("./fairytale-ii-harness.cjs");

let core;
before(async () => { await setup(); core = h.core; });
watchHooks(before, after);

const BREW = { place: "bed", stage: 70, items: ["CHEESE", "STAR_FLOWER", "VIAL_OF_WATER", "PESTLE_AND_MORTAR", "GORAK_CLAWS"] };
const xp = (f, skill) => f.player.getSkillManager().getExperience(core.Skill[skill]);
/** One item used on another, and the tick that hears of it. */
const mix = async (f, ...pair) => { await use(f, ...pair); h.tick(f); };
const spam = (f) => f.messages.filter(({ type }) => type === core.ChatType.SPAM).map(({ tick, text }) => [tick, text]);

test("brewing: a mix comes out a tick after the click and where the vial was, the claws grind at once (babf t28054-28072, bd5a t9034-9054)", async (t) => {
  const f = enter(t, BREW), vial = slotOf(f, "VIAL_OF_WATER"), claws = slotOf(f, "GORAK_CLAWS");
  await mix(f, "STAR_FLOWER", "VIAL_OF_WATER");
  const first = f.tick;
  assert.deepEqual([f.animations.at(-1).id, spam(f), h.stage(f), count(f, "STAR_FLOWER")], [363, [], 70, 1], "t28054");
  h.tick(f);
  assert.deepEqual([spam(f), h.stage(f), slotOf(f, "MAGIC_ESSENCE_UNF_"), count(f, "STAR_FLOWER")], [[[first + 1, "You put the star flower into the vial of water."]], 72, vial, 0], "t28055");
  await mix(f, "PESTLE_AND_MORTAR", "GORAK_CLAWS");
  assert.deepEqual([f.animations.at(-1).id, slotOf(f, "GORAK_CLAW_POWDER"), spam(f).at(-1)], [364, claws, [f.tick, "You grind the Gorak's claw into dust."]], "t28063");
  const was = xp(f, "HERBLORE");
  await mix(f, "GORAK_CLAW_POWDER", "MAGIC_ESSENCE_UNF_");
  assert.equal(h.stage(f), 72, "t28071");
  h.tick(f);
  assert.deepEqual([h.stage(f), slotOf(f, "MAGIC_ESSENCE_3_"), count(f, "GORAK_CLAW_POWDER"), xp(f, "HERBLORE") - was], [73, vial, 0, 130], "t28072");
  assert.equal(count(f, "PESTLE_AND_MORTAR"), 1);
});

test("a mix is not made by a player taken away, with a thing gone from its slot, or twice in a tick", async (t) => {
  const CUTS = {
    ...LEFT,
    "in a forced move": (f) => f.player.setForceMovement(new core.ForceMovement(f.player.getLocation().clone(), new core.Location(0, -1, 0), 0, 170, 2, 0)),
    "logged out": (f) => { f.player.setRegistered?.(false); },
    "the flower gone": (f) => f.player.getInventory().deleteAtSlot(slotOf(f, "STAR_FLOWER")),
    "the vial moved": (f) => { const items = f.player.getInventory(), slot = slotOf(f, "VIAL_OF_WATER"); items.deleteAtSlot(slot).setItem(20, new core.Item(id("VIAL_OF_WATER"), 1)); },
  };
  for (const [how, cut] of Object.entries(CUTS)) {
    const f = enter(t, BREW);
    await mix(f, "STAR_FLOWER", "VIAL_OF_WATER");
    cut(f);
    h.tick(f);
    assert.deepEqual([h.stage(f), count(f, "MAGIC_ESSENCE_UNF_"), spam(f)], [70, 0, []], how);
  }
  const f = enter(t, { ...BREW, items: ["STAR_FLOWER", "VIAL_OF_WATER", "STAR_FLOWER", "VIAL_OF_WATER"] });
  await use(f, "STAR_FLOWER", "VIAL_OF_WATER", [2, 3]);
  await mix(f, "STAR_FLOWER", "VIAL_OF_WATER", [0, 1]);
  h.ticks(f, 3);
  assert.deepEqual(f.player.getInventory().getItems().slice(0, 4).map((item) => item?.getId?.() ?? -1).map((one) => (one > 0 ? one : -1)),
    [id("STAR_FLOWER"), id("VIAL_OF_WATER"), -1, id("MAGIC_ESSENCE_UNF_")], "the two that were clicked");
});

test("a Herblore boost that runs out between the click and the mix makes nothing, and a new boost does", async (t) => {
  const f = enter(t, { ...BREW, levels: { HERBLORE: 56 } });
  setLevel(f, "HERBLORE", 56, 57);
  await mix(f, "STAR_FLOWER", "VIAL_OF_WATER");
  f.player.setAttribute("potions:drain-timer", 25); // the boost's minute is up
  require("../plugins/items/Potions.plugin.js")._test.sendBoostDrainTimer({ player: f.player });
  assert.equal(f.player.getSkillManager().getCurrentLevel(core.Skill.HERBLORE), 56);
  h.tick(f);
  assert.deepEqual([h.stage(f), count(f, "STAR_FLOWER"), texts(f).at(-1)], [70, 1, "You need a Herblore level of 57 to mix this potion."]);
  setLevel(f, "HERBLORE", 56, 57);
  await mix(f, "STAR_FLOWER", "VIAL_OF_WATER");
  h.tick(f);
  assert.equal(h.stage(f), 72);
});
