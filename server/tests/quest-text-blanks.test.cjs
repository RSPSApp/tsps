// Run after `yarn build`: node --test tests/quest-text-blanks.test.cjs
// Two quest talks whose blanks were shown as the Wiki writes them: "[Doctor/Nurse]" (A Tail of Two Cats) and
// "[amount] Quest Points" (Swan Song). Live fills them (rsprox 243/921217 ticks 3087-3239, with the nurse's hat).
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const SHOP = [3193, 3406, 0], HOUSE = [2918, 3558, 0], COLONY = [2354, 3683, 0];
let I, N, Equipment;
before(async () => {
  await h.setup([SHOP, HOUSE, COLONY], { definitions: true });
  I = h.core.ItemIdentifiers; N = h.core.NpcIdentifiers; Equipment = h.core.Equipment;
});
after(() => h.teardown());

const noBlanks = (lines) => assert.deepEqual(lines.filter((line) => /\[[^\]]*(Doctor|amount)[^\]]*\]/i.test(line)), []);

for (const [hat, name] of [["NURSE_HAT", "Nurse"], ["DOCTORS_HAT", "Doctor"]]) {
  test(`Unferth calls a player in the ${name.toLowerCase()}'s hat ${name}`, async (t) => {
    h.key = "a_tail_of_two_cats";
    const f = h.actor(t, { stage: 40, at: HOUSE, items: [I.VIAL_OF_WATER], done: ["gertrudes_cat", "ictlharins_little_helper"] });
    const worn = [["HEAD_SLOT", I[hat]], ["BODY_SLOT", I.DESERT_SHIRT], ["LEG_SLOT", I.DESERT_ROBE], ["AMULET_SLOT", 4677]];
    for (const [slot, id] of worn) f.player.getEquipment().setItem(Equipment[slot], new h.core.Item(id, 1));
    const lines = await h.converse(f, () => h.talk(f, h.spawn(f, N.UNFERTH, [HOUSE[0] + 1, HOUSE[1], 0])));
    assert.ok(lines.some((line) => line.includes(`Good day Unferth, I am ${name} `)), JSON.stringify(lines));
    assert.ok(lines.some((line) => line.includes(`I am so glad to see you ${name}!`)), JSON.stringify(lines));
    noBlanks(lines);
  });
}

test("Herman Caranos names the player's own quest points", async (t) => {
  h.key = "swan_song";
  const f = h.actor(t, { stage: 0, at: COLONY, done: ["one_small_favour", "garden_of_tranquillity"] });
  f.player.setAttribute("quest.points", 123);
  for (const skill of h.core.Skill.values()) f.player.getSkillManager().setMaxLevel(skill, 70);
  const lines = await h.converse(f, () => h.talk(f, h.spawn(f, N.HERMAN_CARANOS, [COLONY[0] + 1, COLONY[1], 0])), ["What's the rush?", "Do you need any help?", "I'm a brave adventurer! Can I try?"]);
  assert.ok(lines.some((line) => line.includes("123 Quest Points is really rather a lot")), JSON.stringify(lines));
  noBlanks(lines);
});

for (const [button, name] of [[2, "Nurse"], [3, "Doctor"], [null, "cancel"]]) {
  test(`Apothecary hat picker - ${name}`, async (t) => {
    h.key = "a_tail_of_two_cats";
    const f = h.actor(t, { stage: 30, at: SHOP, done: ["gertrudes_cat", "ictlharins_little_helper"] });
    const npc = h.spawn(f, N.APOTHECARY, [3194, 3406, 0]);
    const before = await h.converse(f, () => h.talk(f, npc), ["Talk about A Tail of Two Cats."]);
    assert.equal(f.player.getPacketSender().getChatboxGroupId(), 140, JSON.stringify(before));
    const inventory = f.player.getInventory();
    assert.equal(h.stage(f), 30);
    assert.ok(!inventory.contains(I.NURSE_HAT) && !inventory.contains(I.DOCTORS_HAT));
    if (!button) await h.dispatch(f, { type: "move", worldX: 3193, worldY: 3405, modifierFlags: 0 });
    const lines = await h.converse(f, () => h.dispatch(f, {
      type: "dialogue_continue", widgetId: (140 << 16) | (button ?? 2), childIndex: -1,
    }));
    assert.equal(h.stage(f), button ? 40 : 30);
    assert.equal(inventory.contains(I.NURSE_HAT), button === 2);
    assert.equal(inventory.contains(I.DOCTORS_HAT), button === 3);
    if (button) assert.ok(lines.some((line) => line.includes(`I always wanted to be a ${name}!`)), JSON.stringify(lines));
    noBlanks(lines);
  });
}
