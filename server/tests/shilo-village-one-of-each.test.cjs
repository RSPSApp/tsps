// Run after `yarn build`: node --test tests/shilo-village-one-of-each.test.cjs
// Shilo Village gives one of each find: the strange looking stone's plaque "only if unowned during the quest" and the old sacks'
// scroll once (Wiki, Strange looking stone, Old sacks), the sword pommel again only "if lost" (Wiki, Sword pommel), and the quest's
// items bring 2,000 coins in all from Yanni (Wiki, Shilo Village). Real plugins, cache, map and Player; clicks are packets.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./shilo-village-harness.cjs");

before(() => h.setup([[2901, 9379], [2885, 9317], [2934, 9325], [2939, 9285], [2766, 9366]]));
after(() => h.teardown());

const id = (name) => h.core.ItemIdentifiers[name];
const search = (object, tile, option, picks = []) => (f) => h.converse(f, () => h.clickObject(f, object, tile, option), picks);
const cut = (f) => h.converse(f, async () => {
  await h.dispatch(f, { type: "item_on_object", itemId: id("CHISEL"), slot: f.player.getInventory().getSlotForItemId(id("CHISEL")),
    widgetId: 149 << 16, objectId: 2221, x: 2901, y: 9379 });
  h.ticks(f, 3);
});
const dolmen = search(2235, [2766, 9364], 2);

// Item, what counts as it, the stage, where the player stands, the search.
const FINDS = [
  ["STONE_PLAQUE", ["STONE_PLAQUE"], 7, [2901, 9378], cut],
  ["TATTERED_SCROLL", ["TATTERED_SCROLL"], 7, [2886, 9318], search(2222, [2885, 9317], 1, ["Yes, I'll carefully move the rocks to see what's behind them."])],
  ["CRUMPLED_SCROLL", ["CRUMPLED_SCROLL"], 7, [2939, 9286], search(2223, [2939, 9285], 1)],
  ["ZADIMUS_CORPSE", ["ZADIMUS_CORPSE", "BONE_SHARD", "BONE_KEY"], 7, [2934, 9324], search(2224, [2934, 9325], 2, ["Yes, I may find something else on the corpse."])],
  ["SWORD_POMMEL", ["SWORD_POMMEL", "BONE_BEADS", "BEADS_OF_THE_DEAD"], 9, [2766, 9366], dolmen],
  ["LOCATING_CRYSTAL", ["LOCATING_CRYSTAL", "LOCATING_CRYSTAL_3"], 9, [2766, 9366], dolmen],
  ["BERVIRIUS_NOTES", ["BERVIRIUS_NOTES"], 9, [2766, 9366], dolmen],
];

/** The box that hands each of these over. */
const FOUND = {
  STONE_PLAQUE: /You cleanly cut the plaque/, TATTERED_SCROLL: /remove a delicate scroll/, CRUMPLED_SCROLL: /very ornate scroll/,
  SWORD_POMMEL: /take the Ivory pommel/, LOCATING_CRYSTAL: /find a Crystal Sphere/, BERVIRIUS_NOTES: /find some writing/, ZADIMUS_CORPSE: /find an old sack/,
};
const carried = (f, name) => f.player.getInventory().getAmount(id(name));
const onFloor = (f, name) => h.core.ItemOnGroundManager.ownedBy(f.player.getUsername()).filter((ground) => ground.getItem().getId() === id(name)).length;

for (const [name, counts, stage, at, find] of FINDS) {
  test(`${name}: found once, and again only when it is lost`, async (t) => {
    const actor = () => {
      const f = h.actor(t, { at, stage, items: [id("CHISEL")] });
      f.player.getSkillManager().setCurrentLevel(h.core.Skill.HITPOINTS, 99, false);
      return f;
    };
    const f = actor();
    await find(f);
    assert.equal(carried(f, name), 1, "found");
    f.player.getInventory().deleteNumber(id(name), 1);
    f.player.getBank(3).setItem(0, new h.core.Item(id(name), 0));
    await find(f);
    assert.equal(carried(f, name), 1, "found again, with only a bank placeholder left");
    for (const kept of counts) {
      const banked = actor();
      banked.player.getBank(3).setItem(0, new h.core.Item(id(kept), 1));
      const said = await find(banked);
      assert.equal(carried(banked, name), 0, `${kept} banked`);
      assert.equal(said.some((line) => FOUND[name].test(line)), false, `not said to be found: ${said.join(" / ")}`);
    }
  });
}

test("the dolmen's finds land on the floor for a full inventory, once", async (t) => {
  const f = h.actor(t, { at: [2766, 9366], stage: 9 });
  h.fill(f);
  for (let i = 0; i < 3; i++) await dolmen(f);
  for (const name of ["SWORD_POMMEL", "LOCATING_CRYSTAL", "BERVIRIUS_NOTES"]) assert.equal(onFloor(f, name), 1, name);
});

test("the old sacks: a full inventory is refused, with no scroll said to be found", async (t) => {
  const f = h.actor(t, { at: [2939, 9286], stage: 7 });
  h.fill(f);
  const said = await search(2223, [2939, 9285], 1)(f);
  assert.deepEqual([said, carried(f, "CRUMPLED_SCROLL"), onFloor(f, "CRUMPLED_SCROLL")], [[], 0, 0]);
  assert.ok(h.lines(f).includes("Not enough space in your inventory."));
});
