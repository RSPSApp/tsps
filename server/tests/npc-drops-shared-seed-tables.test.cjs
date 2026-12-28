// Run after `yarn build`: node --test tests/npc-drops-shared-seed-tables.test.cjs
// osrsreboxed-db #255 gives monsters five shared tables the dumper used to skip (allotment seeds, tree-herb seeds, bird nests,
// talismans, fossils with numulite). The Abyssal Sire, demonic gorilla, Alchemical Hydra and Phantom Muspah take the tree-herb
// seeds in amounts of their own (`quantity_multiplier`, `quantity_overrides`), and the ancient zygomite's fossils are the
// island's only. Real NpcDrops, the real imported tables, a seeded generator for the counts.
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { ItemIdentifiers } = require("../dist/util/ItemIdentifiers");
const NpcDrops = require("../plugins/npcs/NpcDrops.plugin");
const { __internals } = NpcDrops;

const RANARR = 5295, WATERMELON = 5321, NUMULITE = 21555, SMALL_FOSSIL = 21562, AIR_TALISMAN = 1438, BIRD_NEST_SEEDS = 22798, POTATO_SEED = 5318;
const TREE_HERB = ["ranarr", 5295, "snapdragon", 5300, "torstol", 5304, "watermelon", 5321, "spirit", 5317, "redwood", 22871];

before(() => {
  CachePipeline.initialize();
  NpcDrops.register({
    core: { CacheDefinitions, ItemIdentifiers },
    getPluginConfig: (key, fallback) => fallback,
    getItemOnGroundManager() {},
    onCustomEvent() {},
    emitCustomEvent() {},
    onNpcDeath() {},
    registerCommand() {},
    log() {},
  });
  __internals.loadDrops();
});

const table = (id) => [...__internals.tablesByNpc.values()].flat().find((candidate) => candidate.table_id === id);
const player = () => ({ getAttribute: () => undefined, getInventory: () => ({ getAmount: () => 0 }), getBanks: () => [] });
const npcAt = (x, y) => ({ getLocation: () => ({ getX: () => x, getY: () => y }) });

function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function withSeed(seed, action) {
  const original = Math.random;
  Math.random = seeded(seed);
  try {
    return action();
  } finally {
    Math.random = original;
  }
}
/** How many kills of `id` (at `npc`) give each item, and the amounts seen. */
function kills(id, count, npc = null, seed = 7) {
  const found = new Map();
  withSeed(seed, () => {
    for (let kill = 0; kill < count; kill++) {
      for (const drop of __internals.rollTable(table(id), player(), npc)) {
        const entry = found.get(drop.itemId) ?? { times: 0, amounts: new Set() };
        entry.times++;
        entry.amounts.add(drop.amount);
        found.set(drop.itemId, entry);
      }
    }
  });
  return found;
}
/** `times` within five standard deviations of `chance` per kill over `count` kills. */
function assertRate(found, itemId, chance, count, label) {
  const mean = chance * count;
  const spread = Math.sqrt(Math.max(count * chance * (1 - chance), 1));
  const times = found.get(itemId)?.times ?? 0;
  assert.ok(Math.abs(times - mean) <= 5 * spread, `${label}: ${times} of ${count} kills, expected about ${mean.toFixed(0)}`);
}

test("the four tree-herb seed rows carry the amounts their pages state", () => {
  const row = (id) => table(id).entries.find((entry) => entry.shared_table === "treeHerbSeed");
  assert.deepEqual(row("abyssal_sire").quantity_multiplier, [2, 2]);
  assert.deepEqual(row("demonic_gorilla").quantity_multiplier, [2, 2]);
  assert.deepEqual(row("alchemical_hydra").quantity_multiplier, [2, 3]);
  assert.deepEqual(row("alchemical_hydra").quantity_overrides, { "Watermelon seed": [30, 45] });
  assert.deepEqual(row("phantom_muspah").quantity_multiplier, [3, 3]);
  assert.deepEqual(row("phantom_muspah").quantity_overrides, { "Watermelon seed": [49, 49] });
});

test("a seed row's multiplier scales every seed's own amount, and an override states it whole", () => {
  const { sharedQuantity } = NpcDrops._test;
  assert.deepEqual(sharedQuantity({ quantity: [1, 4] }, null), [1, 4]);
  assert.deepEqual(sharedQuantity({ quantity: [1, 4], sourceName: "Potato seed" }, { multiplier: [2, 3] }), [2, 12]);
  assert.deepEqual(sharedQuantity({ quantity: [15, 15], sourceName: "Watermelon seed" }, { multiplier: [2, 3], overrides: { "Watermelon seed": [30, 45] } }), [30, 45]);
  assert.deepEqual(sharedQuantity({ quantity: [1, 1], sourceName: "Ranarr seed" }, { multiplier: [3, 3], overrides: { "Watermelon seed": [49, 49] } }), [3, 3]);
});

test("the Sire, the gorilla, the Hydra and the Muspah give their seeds in the amounts of their pages", () => {
  const expected = {
    abyssal_sire: { ranarr: [2, 2], watermelon: [30, 30] },
    demonic_gorilla: { ranarr: [2, 2], watermelon: [30, 30] },
    alchemical_hydra: { ranarr: [2, 3], watermelon: [30, 45] },
    phantom_muspah: { watermelon: [49, 49] },
  };
  for (const [id, wanted] of Object.entries(expected)) {
    const found = kills(id, 60000);
    for (const [seed, [low, high]] of Object.entries(wanted)) {
      const itemId = { ranarr: RANARR, watermelon: WATERMELON }[seed];
      const amounts = [...(found.get(itemId)?.amounts ?? [])];
      assert.ok(amounts.length > 0, `${id} gave ${seed}`);
      assert.ok(Math.min(...amounts) >= low && Math.max(...amounts) <= high, `${id} ${seed}: ${amounts}`);
      if (high > low) assert.ok(amounts.includes(low) && amounts.includes(high), `${id} ${seed} reaches both ends: ${amounts}`);
    }
  }
});

test("new rows roll at the chances their tables state", () => {
  const count = 60000;
  // Cave horror: allotment seeds on 15 of 128, then potato seeds on 64 of 128.
  assertRate(kills("cave_horror", count), POTATO_SEED, 15 / 128 * 64 / 128, count, "cave horror potato seed");
  // Giant rock crab: talismans on 10 of 128, then air talismans on 10 of 70.
  assertRate(kills("giant_rock_crab", count), AIR_TALISMAN, 10 / 128 * 10 / 70, count, "giant rock crab air talisman");
  // Frigatebird: bird nests on 40 of 500, the seed nest 65 of 100 of them.
  const frigatebird = kills("frigatebird", count);
  assertRate(frigatebird, BIRD_NEST_SEEDS, 40 / 500 * 65 / 100, count, "frigatebird seed nest");
  // Its feathers, once a roll of their own at 18/50, are now 180 of the same 500 slots.
  assertRate(frigatebird, 314, 180 / 500, count, "frigatebird feather");
});

test("the fossil group gives at most one of its rows a kill, on its stated chances", () => {
  const count = 60000;
  // Lobstrosity: 2 in 7 roll the group, numulite on 90 in 100 of them, small fossils on 5 in 350.
  const found = kills("lobstrosity", count);
  assertRate(found, NUMULITE, 180 / 700, count, "lobstrosity numulite");
  assertRate(found, SMALL_FOSSIL, 10 / 700, count, "lobstrosity small fossil");
  const perKill = [];
  withSeed(11, () => {
    for (let kill = 0; kill < 5000; kill++) {
      perKill.push(__internals.rollTable(table("lobstrosity"), player(), null).filter((drop) => drop.itemId === NUMULITE || (drop.itemId >= SMALL_FOSSIL && drop.itemId <= 21568)).length);
    }
  });
  assert.ok(perKill.every((n) => n <= 1), "one fossil row at most");
});

test("the ancient zygomite's fossils are the island's only", () => {
  const zygomite = table("ancient_zygomite");
  const island = __internals.withoutOtherLocations(zygomite, npcAt(3680, 3800));
  const elsewhere = __internals.withoutOtherLocations(zygomite, npcAt(1700, 3100));
  assert.equal(island.tertiary_groups[0].entries.length, zygomite.tertiary_groups[0].entries.length);
  assert.deepEqual((elsewhere.tertiary_groups ?? []).flatMap((group) => group.entries), []);
  const rolled = (npc) => [...kills("ancient_zygomite", 4000, npc).keys()];
  assert.ok(rolled(npcAt(3680, 3800)).includes(NUMULITE), "on the island");
  assert.ok(!rolled(npcAt(1700, 3100)).includes(NUMULITE), "elsewhere");
  assert.ok(!rolled(npcAt(1700, 3100)).includes(SMALL_FOSSIL), "elsewhere");
});
test("the red dragons' tattered pages are the Forthos Dungeon's only, on the chances the table states", () => {
  const forthos = npcAt(1820, 9930), brimhaven = npcAt(2710, 9540);
  for (const [id, chance] of [["red_dragon", 1 / 10], ["baby_red_dragon", 1 / 25]]) {
    const dragon = table(id);
    const group = dragon.tertiary_groups[0];
    const pages = group.entries.map((entry) => entry.item_id);
    assert.equal(pages.length, 3, id);
    const inside = __internals.withoutOtherLocations(dragon, forthos);
    assert.equal(inside, dragon, `${id}: the table is left as it is in the dungeon`);
    const outside = __internals.withoutOtherLocations(dragon, brimhaven);
    assert.deepEqual((outside.tertiary_groups ?? []).flatMap((entry) => entry.entries), [], `${id}: no page elsewhere`);
    assert.deepEqual(outside.entries, dragon.entries, `${id}: the main rows stay`);
    const count = 20000;
    const here = kills(id, count, forthos);
    const anywhere = kills(id, count, brimhaven);
    const total = pages.reduce((sum, page) => sum + (here.get(page)?.times ?? 0), 0);
    const mean = chance * count;
    assert.ok(Math.abs(total - mean) <= 5 * Math.sqrt(mean), `${id}: ${total} pages in ${count} kills in the dungeon, expected about ${mean}`);
    for (const page of pages) assert.ok(!anywhere.has(page), `${id}: page ${page} elsewhere`);
  }
});test("the monster drop viewer shows the amounts a scaled row gives", () => {
  const { buildDrops } = require("../plugins/interface/monsterexamine/Drops.MonsterExamine");
  const source = {
    table: { main_max_roll: 100, entries: [{ shared_table: "seeds", weight: 4, out_of: 100, quantity_multiplier: [2, 3], quantity_overrides: { "Watermelon seed": [30, 45] } }] },
    shared: { seeds: [
      { itemId: 5295, sourceName: "Ranarr seed", quantity: [1, 1], weight: 1, outOf: 2 },
      { itemId: 5321, sourceName: "Watermelon seed", quantity: [15, 15], weight: 1, outOf: 2 },
    ] },
  };
  const { rows } = buildDrops(source, (id) => `Item ${id}`);
  assert.match(rows.find((row) => row.icon === 5295).panel.quantity, /2-3/);
  assert.match(rows.find((row) => row.icon === 5321).panel.quantity, /30-45/);
});