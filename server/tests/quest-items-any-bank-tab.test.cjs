// Run after `yarn build`: node --test tests/quest-items-any-bank-tab.test.cjs
// A quest item in any bank tab is owned, not only in the first: nobody replaces it, and whoever knows it is banked says so. The real
// plugins, cache and Player answer the transcript's own conditions. The Feud's are in the-feud-play, Cold War's in cold-war-play.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

before(async () => { await h.setup([[2658, 3670]]); });
after(() => h.teardown());

const WATCHTOWER = [{ page: "Watchtower", variants: [] }];
const lost = (text) => ({ text: `If the player ${text}:` });

// Quest, item, stage, NPC, "is it lost?", "is it in the bank?", pages, saved attributes.
const ROWS = [
  ["watchtower", "RELIC_PART_1", 2, "OG", { text: "If the player lost the relic part:", stepId: "qlelFq" }, { text: "If the relic part is stored somewhere:", stepId: "JvNuhW" }, WATCHTOWER],
  ["watchtower", "OGRE_RELIC", 3, "WATCHTOWER_WIZARD", lost("lost the relic"), lost("stored the relic somewhere"), WATCHTOWER],
  ["watchtower", "TOBANS_KEY", 2, "OG", lost("no longer has the key"), lost("has the key stored somewhere"), WATCHTOWER],
  ["watchtower", "SKAVID_MAP", 5, "CITY_GUARD", { text: "If the player does not have a skavid map in their inventory or bank:" }, lost("has a skavid map in their bank"), WATCHTOWER],
  ["watchtower", "CRYSTAL_2", 8, "MAD_SKAVID", lost("lost the crystal"), { text: "If the crystal is stored somewhere:", stepId: "Sm4F0t" }, WATCHTOWER],
  ["watchtower", "SPELL_SCROLL", -1, "WATCHTOWER_WIZARD", lost("lost the spell scroll"), null, WATCHTOWER],
  ["wanted", "SOLUSS_HAT", 12, "SIR_AMIK_VARZE_4", { stepId: "bv_oxV" }, { stepId: "T0nCk0" }, []],
  ["wanted", "SOLUSS_HAT", 12, "SAVANT", { stepId: "6G5sML" }, null, []],
  ["royal_trouble", "HEAVY_BOX", 1, "GUARD", { stepId: "lAKjBl" }, null, [], { "royal-trouble:royal-misc": 120 }],
  ["my_arms_big_adventure", "CAMULET", 40, "MY_ARM", null, { stepId: "h7L84a" }, []],
];

for (const [key, name, stage, npc, isLost, isBanked, pages, attributes = {}] of ROWS) {
  test(`${key}: ${name} in another bank tab is not lost (${npc})`, (t) => {
    const itemId = h.core.ItemIdentifiers[name];
    const { NpcIdentifiers } = h.core;
    assert.ok(itemId > 0 && NpcIdentifiers[npc] > 0);
    const answers = (keep) => {
      h.key = key;
      const { player } = h.actor(t, { at: [2658, 3669, 0], stage: stage < 0 ? h.quest(key).completionValue : stage, done: [], attributes });
      player.getInventory().deleteNumber(itemId, player.getInventory().getAmount(itemId));
      keep(player);
      return [isLost, isBanked].map((condition) => condition && h.PM.emitNpcDialogueCondition({ player, npc: null, npcId: NpcIdentifiers[npc], pages, ...condition }));
    };
    const expected = (values) => [isLost && values[0], isBanked && values[1]];
    const inTab = (tab, amount) => (player) => player.getBank(tab).setItem(0, new h.core.Item(itemId, amount));
    assert.deepEqual(answers(() => {}), expected([true, false]), "nowhere");
    assert.deepEqual(answers(inTab(0, 1)), expected([false, true]), "first tab");
    assert.deepEqual(answers(inTab(3, 1)), expected([false, true]), "another tab");
    assert.deepEqual(answers(inTab(3, 0)), expected([true, false]), "a placeholder");
    assert.deepEqual(answers((player) => player.getInventory().add(new h.core.Item(itemId, 1), false)), expected([false, false]), "carried");
  });
}
