// Run after `yarn build`: node --test tests/aquanite-hopper-making.test.cjs
// The aquanite hopper (AquaniteHopper.Smithing.js): the Wiki's Aquanite hopper and Transcript:Aquanite tendon, read
// 24 December 2026. Real clicks in a headless world: the tendon used on an anvil, and its Inspect.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario, boot } = require("./helpers/scenario.cjs");

const VARROCK = { at: [3187, 3424, 0], anvil: "anvil" };
const FORGE = { at: [1752, 5287, 1], anvil: "ds2_ac_forge_anvil" };
const SHAPING = "You begin shaping the mithril into a hopper.";
const DONE = "You attach the tendon to the line of hooks around the inside of the hopper. It looks ready to load some bolts!";

/** A player beside an anvil, and what a test does and reads there. */
async function smith(t, items, { level = 60, place = VARROCK, quests = {} } = {}) {
  const core = await boot();
  const I = core.ItemIdentifiers;
  const s = await scenario(t, { at: place.at, skills: { smithing: level }, quests, inventory: items(I).map((id) => [id, 1]) });
  const { read, write } = s.sdk.client;
  const anvil = read.getNearbyLocs().filter((loc) => loc.id === core.CacheDefinitions.getLocId(place.anvil))
    .sort((a, b) => Math.hypot(a.x - place.at[0], a.y - place.at[1]) - Math.hypot(b.x - place.at[0], b.y - place.at[1]))[0];
  const inventory = s.player.getInventory();
  const slot = (id) => inventory.getItems().findIndex((item) => item?.getId() === id);
  const world = {
    ...s, core, I, inventory, slot, write,
    count: (id) => inventory.getAmount(id),
    xp: () => s.player.getSkillManager().getExperience(core.Skill.SMITHING),
    /** The box on screen, its line breaks taken out. */
    box: () => read.getDialog()?.text?.replace(/<br>|\s+/g, " ") ?? null,
    async until(done, limit = 15) {
      for (let tick = 1; tick <= limit; tick++) {
        await s.ticks(1);
        if (done()) return tick;
      }
      return 0;
    },
    async use(id = I.AQUANITE_TENDON) {
      write.useItemOnLoc(slot(id), anvil.x, anvil.y, anvil.id);
      return world.until(() => world.box() || read.isInterfaceOpen(312), 12);
    },
  };
  return world;
}

const ALL = (I) => [I.HAMMER, I.AQUANITE_TENDON, I.MITHRIL_BAR];

test("a tendon used on an anvil makes a hopper with a mithril bar: 60 Smithing, 350 experience, 7 ticks", async (t) => {
  const w = await smith(t, ALL);
  const start = w.xp();
  assert.ok(await w.use());
  assert.equal(w.box(), SHAPING);
  assert.equal(await w.until(() => w.count(w.I.AQUANITE_HOPPER) > 0), 7, "7 ticks after it began");
  assert.deepEqual([w.count(w.I.AQUANITE_TENDON), w.count(w.I.MITHRIL_BAR), w.count(w.I.HAMMER), w.xp() - start], [0, 0, 1, 350]);
  assert.equal(w.box(), DONE);
});

test("the level is the current one, so a boost counts", async (t) => {
  const low = await smith(t, ALL, { level: 59 });
  await low.use();
  assert.match(low.box(), /Smithing level of 60 /);
  await low.ticks(10);
  assert.deepEqual([low.count(low.I.AQUANITE_TENDON), low.count(low.I.MITHRIL_BAR), low.count(low.I.AQUANITE_HOPPER)], [1, 1, 0]);
  low.player.getSkillManager().setCurrentLevel(low.core.Skill.SMITHING, 60, true);
  await low.ticks(1);
  low.write.continueDialog();
  await low.ticks(2);
  await low.use();
  assert.ok(await low.until(() => low.count(low.I.AQUANITE_HOPPER) === 1));
});

test("without a bar or a hammer it says so and takes nothing", async (t) => {
  const bar = await smith(t, (I) => [I.HAMMER, I.AQUANITE_TENDON]);
  await bar.use();
  assert.match(bar.box(), /mithril bar/);
  const hammer = await smith(t, (I) => [I.AQUANITE_TENDON, I.MITHRIL_BAR]);
  await hammer.use();
  assert.match(hammer.box(), /hammer/);
  for (const w of [bar, hammer]) {
    await w.ticks(10);
    assert.deepEqual([w.count(w.I.AQUANITE_TENDON), w.count(w.I.AQUANITE_HOPPER)], [1, 0]);
  }
});

test("a level gained from the hopper shows once the last box is continued", async (t) => {
  const w = await smith(t, ALL);
  w.player.getSkillManager().setExperience(w.core.Skill.SMITHING, 302200); // 61 at 302,288
  await w.use();
  w.write.continueDialog();
  await w.until(() => w.count(w.I.AQUANITE_HOPPER) > 0);
  assert.equal(w.player.getSkillManager().getMaxLevel(w.core.Skill.SMITHING), 61);
  assert.equal(w.box(), DONE);
  w.write.continueDialog();
  assert.ok(await w.until(() => w.sdk.client.read.isInterfaceOpen(233), 4));
});

test("a click elsewhere stops it, and a second click on the anvil makes only one", async (t) => {
  const w = await smith(t, ALL);
  await w.use();
  await w.ticks(3);
  w.write.walk(3186, 3426);
  await w.ticks(12);
  assert.deepEqual([w.count(w.I.AQUANITE_TENDON), w.count(w.I.MITHRIL_BAR), w.count(w.I.AQUANITE_HOPPER)], [1, 1, 0]);

  const twice = await smith(t, (I) => [...ALL(I), I.AQUANITE_TENDON]);
  const start = twice.xp();
  await twice.use();
  await twice.ticks(2);
  await twice.use();
  await twice.ticks(20);
  assert.deepEqual([twice.count(twice.I.AQUANITE_HOPPER), twice.count(twice.I.AQUANITE_TENDON), twice.xp() - start], [1, 1, 350]);
});

test("a mithril bar on the anvil still opens the usual list, and the dragon forge makes no hopper", async (t) => {
  const w = await smith(t, ALL);
  await w.use(w.I.MITHRIL_BAR);
  assert.ok(w.sdk.client.read.isInterfaceOpen(312));
  const forge = await smith(t, ALL, { place: FORGE, quests: { dragon_slayer_ii: "complete" } });
  await forge.use();
  await forge.ticks(10);
  assert.deepEqual([forge.count(forge.I.AQUANITE_TENDON), forge.count(forge.I.AQUANITE_HOPPER)], [1, 0]);
});

test("Inspect shows the tendon's line, then the player's idea", async (t) => {
  const w = await smith(t, ALL);
  w.write.useItem(w.slot(w.I.AQUANITE_TENDON), "Inspect");
  await w.until(() => w.box());
  assert.equal(w.box(), "This tendon is very springy and stretchy.");
  w.write.continueDialog();
  await w.ticks(2);
  assert.equal(w.box(), "With this and a bit of mithril, I reckon I could make something useful to use with my crossbow...");
});
