// Run after `yarn build`: node --test tests/quest-items-placeholders.test.cjs
// A bank placeholder (the item's id at amount 0) is not the item: whoever replaces a lost quest item replaces it then too, and doesn't
// while it is carried or banked. Real plugins, cache and Player; each row asks the quest's own check.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

before(async () => { await h.setup([[2658, 3670]]); });
after(() => h.teardown());

/** The plugins' answer to a transcript condition. */
const asks = (npc, condition, pages = []) => (player) => h.PM.emitNpcDialogueCondition({ player, npc: null, npcId: h.core.NpcIdentifiers[npc] ?? npc, pages, ...condition });
const not = (check) => (player) => !check(player);
const COMPLETE = -1;

// Quest, item, stage, "is it lost?", saved attributes.
const ROWS = [
  ["enakhras_lament", "STONE_LEFT_ARM", 30, asks("LAZIM", { stepId: "Ucblpq" }), { "quest.enakhras_lament.bits": 1 }],
  ["enakhras_lament", "CAMULET", COMPLETE, asks("LAZIM", { stepId: "Y-IaPG" })],
  ["desert_treasure_i", "RING_OF_VISIBILITY", 9, asks("RASOLO", { text: "If the player has lost the ring:" })],
  ["fremennik_trials", "HUNTERS_TALISMAN", 1, asks("SIGLI_THE_HUNTSMAN", { text: "If the player does not have a talisman:" })],
  ["what_lies_below", "AN_EMPTY_FOLDER", 10, asks("RAT_BURGISS", { stepId: "L6kB_b" })],
  ["monkey_madness_ii", "KRUK_MONKEY_GREEGREE", COMPLETE, not(asks("ZOOKNOCK_4", { stepId: "mmr4it" }, [{ page: "Zooknock", variants: ["standard-dialogue-after-monkey-madness-ii"] }]))],
  ["lunar_diplomacy", "LUNAR_HELM", 160, asks("ONEIROMANCER", { stepId: "8CB0D5" }), { "quest.lunar_diplomacy.oneiro-given": Object.fromEntries(
    ["helm", "cape", "amulet", "torso", "gloves", "boots", "trousers", "ring"].map((key) => [key, true])) }],
  ["priest_in_peril", "WOLFBANE", COMPLETE, asks("DREZEL", { text: "If the player has lost their Wolfbane dagger:" })],
  ["garden_of_tranquillity", "RING_OF_CHAROS", 20, asks("WISE_OLD_MAN", { stepId: "aNbCRo" })],
  ["the_generals_shadow", "SHADOW_SWORD", COMPLETE, asks(1, { text: "If the player has lost their Shadow Sword:" }, [{ page: "The General's Shadow" }])],
  // The king's chest gives the pieces that are missing.
  ["the_fremennik_isles", "SILLY_JESTER_HAT", 4, (player) => {
    const hats = () => player.getInventory().getAmount(h.core.ItemIdentifiers.SILLY_JESTER_HAT);
    const had = hats();
    h.PM.emitObjectInteraction({ player, object: { getId: () => 21299, getLocation: () => player.getLocation() }, objectId: 21299, definition: { getActions: () => ["Open"], getInteractions: () => ["Open"], getName: () => "Chest" }, clickType: 1, location: player.getLocation(), handled: false });
    return hats() > had;
  }],
  // The messenger comes again once the letter counts as gone, which login settles.
  ["the_frozen_door", "IMPORTANT_LETTER", 0, (player) => {
    player.setAttribute("frozen-door:letter", true);
    h.PM.emitPlayerLogin({ player, username: player.getUsername() });
    return player.getAttribute("frozen-door:letter") !== true;
  }],
];

for (const [key, name, stage, lost, attributes = {}] of ROWS) {
  test(`${key}: ${name} is lost with only its placeholder in the bank, not while carried or banked`, (t) => {
    const actor = (keep) => {
      h.key = key;
      const f = h.actor(t, { at: [2658, 3669, 0], stage: stage === COMPLETE ? h.quest(key).completionValue : stage, done: [], attributes });
      keep(f.player, h.core.ItemIdentifiers[name]);
      return lost(f.player);
    };
    assert.ok(h.core.ItemIdentifiers[name] > 0);
    assert.equal(actor((player, id) => player.getInventory().add(new h.core.Item(id, 1), false)), false, "carried");
    assert.equal(actor((player, id) => player.getBank(0).setItem(0, new h.core.Item(id, 1))), false, "banked");
    assert.equal(actor((player, id) => player.getBank(0).setItem(0, new h.core.Item(id, 0))), true, "placeholder");
    assert.equal(actor(() => {}), true, "nowhere");
  });
}
