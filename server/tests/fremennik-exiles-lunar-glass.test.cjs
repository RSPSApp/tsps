// Run after `npx tsc --build`: node --test tests/fremennik-exiles-lunar-glass.test.cjs
// The Fremennik Exiles: a plain Craft-rune on the Astral Altar enchants the imbued glass (rsprox 227/01768). Real plugins,
// cache, Player, packets and dialogue.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const ALTAR = 34771, ALTAR_AT = [2157, 3863], BESIDE = [2156, 3863, 0];
const IMBUED = 24260, GLASS = 24261, ASTRAL = 9075, PURE_ESSENCE = 7936, DAEYALT_ESSENCE = 24704;
const COMPONENTS = 50;

before(async () => {
  await h.setup([[2157, 3863]]);
  h.key = "the_fremennik_exiles";
});
after(() => h.teardown());

async function crafted(t, items) {
  const f = h.actor(t, { at: BESIDE, stage: COMPONENTS, done: ["the_fremennik_isles", "lunar_diplomacy", "mountain_daughter"] });
  f.player.getSkillManager().setMaxLevel(h.core.Skill.RUNECRAFTING, 40).setCurrentLevel(h.core.Skill.RUNECRAFTING, 40);
  for (const [id, amount] of items) f.player.getInventory().adds(id, amount);
  await h.clickObject(f, ALTAR, ALTAR_AT);
  for (let i = 0; i < 20 && h.shown(f); i++) await h.continueLine(f);
  return (id) => f.player.getInventory().getAmount(id);
}

test("the altar's own click enchants the glass for 100 astral runes", async (t) => {
  const amount = await crafted(t, [[IMBUED, 1], [ASTRAL, 130]]);
  assert.deepEqual([amount(IMBUED), amount(GLASS), amount(ASTRAL)], [0, 1, 30]);
});

test("without the runes the glass stays, and pure or daeyalt essence still binds", async (t) => {
  for (const essence of [PURE_ESSENCE, DAEYALT_ESSENCE]) {
    const amount = await crafted(t, [[IMBUED, 1], [essence, 2]]);
    assert.deepEqual([amount(IMBUED), amount(GLASS), amount(essence)], [1, 0, 0]);
  }
});
