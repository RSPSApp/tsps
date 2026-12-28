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

const KEYS = "steel-key-ring:keys";
const stored = (...names) => names.map((name) => ({ id: id(name), amount: 1 }));
const idsIn = (records) => (records ?? []).filter(Boolean).map((entry) => entry.id);

test("a bone key on a steel key ring counts for the corpse, the ring carried or banked", async (t) => {
  const [name, , stage, at, find] = FINDS.find(([item]) => item === "ZADIMUS_CORPSE");
  for (const [banked, on, expected] of [[false, true, 0], [true, true, 0], [false, false, 1]]) {
    const f = h.actor(t, { at, stage, attributes: { [KEYS]: on ? [id("BONE_KEY")] : [] } });
    const ring = new h.core.Item(id("STEEL_KEY_RING"), 1);
    if (banked) f.player.getBank(3).setItem(0, ring);
    else f.player.getInventory().add(ring, false);
    await find(f);
    assert.equal(carried(f, name), expected, `ring ${banked ? "banked" : "carried"}, key ${on ? "on it" : "not on it"}`);
  }
});

for (const [name, counts, stage, at, find] of FINDS) {
  test(`${name}: found again after a death, the copy in the grave and Death's Office is gone`, async (t) => {
    for (const kept of counts) {
      const f = h.actor(t, { at, stage, items: [id("CHISEL")], attributes: {
        "gravestones:grave": { x: 3222, y: 3218, z: 0, duration: 1500, items: stored(kept, "ROPE"), feePaid: true },
        "gravestones:office": stored(kept, "SPADE"),
      } });
      f.player.getSkillManager().setCurrentLevel(h.core.Skill.HITPOINTS, 99, false);
      await find(f);
      assert.equal(carried(f, name), 1, `found with ${kept} in the grave`);
      assert.deepEqual(idsIn(f.player.getAttribute("gravestones:grave").items), [id("ROPE")], "the rest stays in the grave");
      assert.deepEqual(idsIn(f.player.getAttribute("gravestones:office")), [id("SPADE")], "and in Death's Office");
    }
  });
}

test("the beads lost in a real death: the dolmen gives the pommel again, and a grave with nothing else in it goes", async (t) => {
  const { HitDamage, HitMask, World } = h.core;
  const f = h.actor(t, { at: [2766, 9366], stage: 9, beads: true, items: ["DRAGON_SCIMITAR", "DRAGON_DAGGER", "DRAGON_MACE"].map(id) });
  for (const name of ["LOCATING_CRYSTAL", "BERVIRIUS_NOTES"]) f.player.getBank(3).add(new h.core.Item(id(name), 1), false);
  const queue = f.player.getCombat().getHitQueue();
  queue.addPendingDamage([new HitDamage(f.player.getHitpoints(), HitMask.RED)]);
  queue.process(World.getProcessCycle());
  for (let i = 0; i < 12; i++) h.tick(f);
  assert.deepEqual(idsIn(f.player.getAttribute("gravestones:grave")?.items), [id("BEADS_OF_THE_DEAD")], "control: only the beads are in the grave");
  f.player.moveTo(new h.core.Location(2766, 9366, 0));
  h.ticks(f, 2);
  await dolmen(f);
  assert.equal(carried(f, "SWORD_POMMEL"), 1);
  assert.equal(f.player.getAttribute("gravestones:grave") ?? null, null);
});

test("the corpse for a full inventory: one is left, with the player or in Death's Office", async (t) => {
  const [, , stage, at, find] = FINDS.find(([item]) => item === "ZADIMUS_CORPSE");
  const f = h.actor(t, { at, stage, attributes: { "gravestones:office": stored("ZADIMUS_CORPSE") } });
  h.fill(f);
  await find(f);
  const has = carried(f, "ZADIMUS_CORPSE") + onFloor(f, "ZADIMUS_CORPSE");
  assert.equal(has + idsIn(f.player.getAttribute("gravestones:office")).length, 1);
});

test("Yanni buys none of the finds before the quest is finished, and nothing is found again after it", async (t) => {
  const coins = (f) => f.player.getInventory().getAmount(id("COINS"));
  const sell = async (f, name) => {
    const yanni = h.spawn(f, 5361, [f.player.getLocation().getX() + 1, f.player.getLocation().getY(), 0]);
    await h.converse(f, () => h.dispatch(f, { type: "item_on_npc", itemId: id(name), slot: f.player.getInventory().getSlotForItemId(id(name)), targetIndex: yanni.getIndex(), widgetId: 3214 }));
  };
  for (const [name, counts, , at, find] of FINDS) {
    for (const item of counts) {
      const f = h.actor(t, { at: [2836, 2983], stage: 14, items: [id(item)] });
      await sell(f, item);
      assert.deepEqual([coins(f), carried(f, item)], [0, 1], `${item} during the quest`);
    }
    const done = h.actor(t, { at, stage: 15, items: [id("CHISEL")] });
    await find(done);
    assert.equal(carried(done, name) + onFloor(done, name), 0, `${name} after the quest`);
  }
  const f = h.actor(t, { at: [2836, 2983], stage: 15, items: [id("TATTERED_SCROLL")] });
  await sell(f, "TATTERED_SCROLL");
  assert.deepEqual([coins(f), carried(f, "TATTERED_SCROLL")], [100, 0], "control: he buys after it");
});
