// node --test tests/akd-lost-items.test.cjs   (after yarn build)
// A Kingdom Divided, things that must be had again: the cold key and the lizardman egg (both items' Destroy text says
// another can be obtained), the Settlement Ruins assassin after a logout, and re-reading the research notes.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "a_kingdom_divided";
const RUINS = [1542, 3886, 0], ICE_CHUNKS = 11142, BY_MARTIN = [1541, 3894, 0], MARTIN = 10890, ASSASSIN = 10940;
const EGGS = [1237, 3616, 0], EGG_PILE = [42462, [1237, 3617]];
const COLD_KEY = 25804, EGG = 25809, NOTES = 25824;
const SEARCHED = { "quest.a_kingdom_divided.egg-searched": 1 };

before(() => h.setup([[1541, 3893], [1237, 3617]], { definitions: true }));
after(h.teardown);

const count = (f, id) => f.player.getInventory().getAmount(id);
const searchChunks = async (f) => {
  await h.talk(f, h.spawn(f, ICE_CHUNKS, [1541, 3886, 0]));
  h.ticks(f, 2);
};
const bank = (f, id) => f.player.getBank(0).add(new h.core.Item(id, 1), false);

test("a lost cold key is found in the ice chunks again", async (t) => {
  const f = h.actor(t, { stage: 62, at: RUINS });
  await searchChunks(f);
  assert.equal(count(f, COLD_KEY), 1);
  assert.equal(h.stage(f), 62);
  await searchChunks(f);
  assert.equal(count(f, COLD_KEY), 1);
});

test("a banked cold key is not given twice", async (t) => {
  const f = h.actor(t, { stage: 62, at: RUINS });
  bank(f, COLD_KEY);
  await searchChunks(f);
  assert.equal(count(f, COLD_KEY), 0);
});

const assassins = (f) => Array.from(h.core.World.getNpcs()).filter((npc) => npc?.getId() === ASSASSIN && npc.getOwner() === f.player);

test("Martin draws the assassin out again after a logout", async (t) => {
  const f = h.actor(t, { stage: 56, at: BY_MARTIN });
  const martin = h.spawn(f, MARTIN, [1542, 3894, 0]);
  await h.talk(f, martin);
  assert.equal(h.stage(f), 57);
  assert.equal(assassins(f).length, 1);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, 2);
  assert.equal(assassins(f).length, 0);
  f.player.getDialogueManager().reset();
  await h.talk(f, martin);
  assert.equal(assassins(f).length, 1);
  assert.equal(h.stage(f), 57);
});

test("a lost lizardman egg can be taken from the piles again", async (t) => {
  const f = h.actor(t, { stage: 90, at: EGGS, attributes: SEARCHED });
  await h.clickObject(f, ...EGG_PILE);
  assert.equal(count(f, EGG), 1);
  assert.equal(h.stage(f), 90);
  await h.clickObject(f, ...EGG_PILE);
  assert.equal(count(f, EGG), 1);
});

test("a banked lizardman egg is not given twice", async (t) => {
  const f = h.actor(t, { stage: 90, at: EGGS, attributes: SEARCHED });
  bank(f, EGG);
  await h.clickObject(f, ...EGG_PILE);
  assert.equal(count(f, EGG), 0);
});

async function read(f) {
  const slot = f.player.getInventory().getSlotForItemId(NOTES);
  await h.dispatch(f, { type: "inventory_action", itemId: NOTES, slot, widgetId: 3214, option: "Read" });
}

for (const [from, to] of [[104, 106], [108, 108], [122, 122], [150, 150]]) {
  test(`reading the research notes at stage ${from} leaves the quest at ${to}`, async (t) => {
    const f = h.actor(t, { stage: from, at: RUINS, items: [NOTES] });
    await read(f);
    assert.equal(h.stage(f), to);
  });
}
