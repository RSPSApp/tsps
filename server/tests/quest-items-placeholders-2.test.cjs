// Run after `yarn build`: node --test tests/quest-items-placeholders-2.test.cjs
// A bank placeholder (the item's id at amount 0) is not the item: a lost quest item is replaced with only its placeholder left, and
// isn't while it is carried or banked. Real plugins, cache and Player; each row plays the step that hands the item over.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

before(async () => { await h.setup([[3165, 3251]]); });
after(() => h.teardown());

const COMPLETE = -1;
/** The transcript's step, as the dialogue plays it. */
const plays = (player, npcId, stepId, kind) => h.PM.emitCustomEvent("npc-dialogue:action", { player, npc: null, npcId, stepId, kind, text: "" });

// Quest, item, the most that is given, stage, "offered again?", the step that gives it.
const ROWS = [
  // Without her body the quest stops: she lies outside the base again.
  ["death_to_the_dorgeshuun", "ZANIK", 1, 8, null, (player, { NpcIdentifiers: N }) => plays(player, N.ZANIK_7, "8TfJKO", "message")],
  // Without the seeds the vine can't be grown for the Queen: Bernald has more.
  ["garden_of_tranquillity", "VINE_SEED", 4, 20,
    (player) => h.PM.emitNpcDialogueCondition({ player, npc: null, npcId: 1389, pages: [], stepId: "XWelxT" }), null],
  // Her tome of what is left of the 180,000 experience.
  ["the_blood_moon_rises", "TOME_OF_EXPERIENCE_3", 1, COMPLETE,
    (player, { NpcIdentifiers: N, NpcDefinition }) => h.PM.emitNpcDialogueVariant({
      player, npc: null, npcId: N.EFARITAY_HALLOW_3, definition: NpcDefinition.forId(N.EFARITAY_HALLOW_3),
      pages: [{ page: "Efaritay Hallow", variants: ["if-the-tome-of-experience-was-destroyed"] }],
    })?.variant === "if-the-tome-of-experience-was-destroyed",
    (player, { NpcIdentifiers: N }) => plays(player, N.EFARITAY_HALLOW_3, "zysH8P", "action")],
];

for (const [key, name, amount, stage, offered, give] of ROWS) {
  test(`${key}: a lost ${name} is replaced with only its placeholder in the bank, not while carried or banked`, (t) => {
    const itemId = h.core.ItemIdentifiers[name];
    const replaced = (keep, held = 0) => {
      h.key = key;
      const { player } = h.actor(t, { at: [3165, 3251, 0], stage: stage === COMPLETE ? h.quest(key).completionValue : stage, done: [] });
      // The quest's own reward, where setting the stage gives it.
      player.getInventory().deleteNumber(itemId, player.getInventory().getAmount(itemId));
      keep(player);
      const again = offered ? offered(player, h.core) === true : null;
      if (!give) return again;
      give(player, h.core);
      const given = player.getInventory().getAmount(itemId) - held;
      if (again !== null) assert.equal(given > 0, again, "offered and given alike");
      assert.ok(given === 0 || given === amount);
      return given > 0;
    };
    const inBank = (tab, count) => (player) => player.getBank(tab).setItem(0, new h.core.Item(itemId, count));
    assert.equal(replaced((player) => player.getInventory().add(new h.core.Item(itemId, 1), false), 1), false, "carried");
    assert.equal(replaced(inBank(0, 1)), false, "banked");
    assert.equal(replaced(inBank(3, 1)), false, "in another tab");
    assert.equal(replaced(inBank(0, 0)), true, "placeholder");
    assert.equal(replaced(() => {}), true, "nowhere");
  });
}
