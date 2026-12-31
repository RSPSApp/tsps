// Run after `yarn build`: node --test tests/tail-of-two-cats-any-cat.test.cjs
//
// Any cat will do for A Tail of Two Cats (OSRS Wiki: "Cat or kitten (hellcats work)"; Quest Helper counts the wily and lazy
// ones too, which a player who did Ratcatchers first may lead). Real plugins, transcript and pets. No client ran.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const HOUSE = [2918, 3558, 0];
const CATSPEAK = 4677;
h.key = "a_tail_of_two_cats";
let I, N;
before(async () => {
  await h.setup([HOUSE]);
  I = h.core.ItemIdentifiers; N = h.core.NpcIdentifiers;
});
after(() => h.teardown());

const cats = () => [
  ["a cat", I.PET_CAT], ["a wily cat", I.WILY_CAT], ["the last wily cat", I.WILY_CAT_6], ["a wily hellcat", I.WILY_HELLCAT],
  ["a lazy cat", I.LAZY_CAT], ["the last lazy cat", I.LAZY_CAT_6], ["a lazy hellcat", I.LAZY_HELL_CAT],
];

async function meet(t, cat, { follows = false, banked = false, picks = [] } = {}) {
  const f = h.actor(t, { stage: 0, at: HOUSE, done: ["gertrudes_cat", "ictlharins_little_helper"] });
  f.player.getEquipment().setItem(h.core.Equipment.AMULET_SLOT, new h.core.Item(CATSPEAK, 1));
  if (banked) f.player.getBank(0).add(new h.core.Item(cat, 1), false);
  else f.player.getInventory().add(new h.core.Item(cat, 1), false);
  if (follows) {
    f.player.getInventory().deleteNumber(cat, 1);
    const request = { player: f.player, itemId: cat, following: false };
    h.core.PluginManager.emitCustomEvent("pets:summon", request);
    assert.equal(request.following, true, "the cat follows");
  }
  const npc = h.spawn(f, N.UNFERTH, [HOUSE[0] + 1, HOUSE[1], 0]);
  f.lines = await h.converse(f, () => h.talk(f, npc), picks);
  return f;
}
const says = (f, text, name) => assert.ok(f.lines.some((line) => line.includes(text)), `${name}: "${text}" in ${JSON.stringify([f.lines, f.messages.at(-1)])}`);

test("Unferth sees any cat that follows or jumps out of the pack, and asks after one that is banked", async (t) => {
  for (const [name, cat] of cats()) {
    says(await meet(t, cat, { banked: true }), "I do but my cat is in a safe place.", name);
    const carried = await meet(t, cat, { picks: ["No."] });
    says(carried, "Hello, I see you have a cat.", name);
    assert.equal(carried.player.getInventory().getAmount(cat), 0, `${name} is out of the pack`);
    const led = await meet(t, cat, { follows: true, picks: ["Yes."] });
    says(led, "Hello, I see you have a cat.", name);
    assert.ok(h.stage(led) > 0, `${name}: the quest starts`);
  }
});
