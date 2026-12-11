// Run after `yarn build`: node --test tests/yama-loot-chain.test.cjs
// Yama's loot is an order (Wiki, Yama#Drops): roll 1/120 for the unique table (3/5 an oathplate piece, 2/5 the horn), else
// 1/12 for the dossier, else 1/30 for the lockbox, else 1/15 for 12 oathplate shards, else the standard table; the tertiary
// drops are rolled apart. osrsreboxed-db exports it as the table's reward chain and NpcDrops rolls it.
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { ItemIdentifiers } = require("../dist/util/ItemIdentifiers");
const NpcDrops = require("../plugins/npcs/NpcDrops.plugin");
const { __internals } = NpcDrops;

const YAMA = 14176;
const HORN = 30759;
const PIECES = [30750, 30753, 30756];
const DOSSIER = 30803;
const LOCKBOX = 30763;
const SHARDS = 30765;
const CHAIN = new Set([HORN, ...PIECES, DOSSIER, LOCKBOX, SHARDS]);

// What a plugin's `npc-drops:chance` rules and the world's boss multiplier do to a kill.
let chanceRules = [];
const api = {
  core: { CacheDefinitions, ItemIdentifiers },
  getPluginConfig: (key, fallback) => fallback,
  getItemOnGroundManager() {},
  onCustomEvent() {},
  emitCustomEvent(name, payload) {
    if (name === "npc-drops:chance") payload.rules.push(...chanceRules);
  },
  onNpcDeath() {},
  registerCommand() {},
  log() {},
};

before(() => {
  CachePipeline.initialize();
  NpcDrops.register(api);
  __internals.loadDrops();
});

const table = () => __internals.tablesByNpc.get(YAMA)[0];
const player = () => ({ getAttribute: () => undefined, getInventory: () => ({ getAmount: () => 0 }), getBanks: () => [] });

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

/** `kills` kills of Yama with `random` as the dice. */
function kill(kills, random) {
  const original = Math.random;
  Math.random = random;
  try {
    return Array.from({ length: kills }, () => __internals.rollTable(table(), player(), null));
  } finally {
    Math.random = original;
  }
}

test("the export carries the order as a chain, and no unique row is a roll of its own", () => {
  const { reward_chain: chain, entries, tertiary } = table();
  assert.equal(chain.type, "ordered_exclusive");
  assert.deepEqual(chain.stages.map((stage) => [stage.weight, stage.out_of]), [[1, 120], [1, 12], [1, 30], [1, 15]]);
  const pool = chain.stages[0];
  assert.deepEqual(Object.fromEntries(pool.entries.map((row) => [row.item_id, row.weight])), { [HORN]: 2, 30750: 1, 30753: 1, 30756: 1 });
  assert.deepEqual(chain.stages.slice(1).map((stage) => [stage.entries[0].item_id, stage.entries[0].quantity[0]]), [[DOSSIER, 1], [LOCKBOX, 1], [SHARDS, 12]]);
  assert.equal(entries.some((entry) => CHAIN.has(entry.item_id)), false);
  assert.deepEqual(tertiary.map((entry) => entry.name), ["Yami", "Clue scroll (elite)"]);
});

test("a kill has at most one of the order's items, and one takes the standard table's place", () => {
  const kills = kill(60000, seeded(0x59414d41));
  const tertiary = new Set(table().tertiary.map((entry) => entry.item_id));
  const standard = new Set(table().entries.filter((entry) => entry.weight_basis === "conditional_pool")
    .flatMap((entry) => [entry.item_id, ...(entry.bonus_drops ?? []).map((bonus) => bonus.item_id)]));
  let withChain = 0;
  let withStandard = 0;
  for (const drops of kills) {
    const chain = drops.filter((drop) => CHAIN.has(drop.itemId));
    assert.ok(chain.length <= 1, JSON.stringify(drops));
    const rest = drops.filter((drop) => !CHAIN.has(drop.itemId) && !tertiary.has(drop.itemId));
    if (chain.length) {
      withChain++;
      assert.deepEqual(rest.filter((drop) => standard.has(drop.itemId)), [], "a hit ends the loot: no standard row beside it");
    } else {
      withStandard++;
      assert.ok(rest.some((drop) => standard.has(drop.itemId)), "no hit: the standard table's row");
    }
  }
  // 1 - (119/120)(11/12)(29/30)(14/15) = 18% of kills have one.
  assert.ok(withChain / kills.length > 0.17 && withChain / kills.length < 0.19, `chain kills ${withChain / kills.length}`);
  assert.equal(withChain + withStandard, kills.length);
});

test("each item has the page's per-kill rate: 1/300 the horn, 1/600 a piece, 1/12.1, 1/33 and 1/17.07", () => {
  const kills = kill(150000, seeded(0x4f415448));
  const count = (itemId) => kills.filter((drops) => drops.some((drop) => drop.itemId === itemId)).length / kills.length;
  const near = (got, expected, label) => assert.ok(Math.abs(got / expected - 1) < 0.12, `${label}: ${got} against ${expected}`);
  near(count(DOSSIER), 1 / 12.1, "dossier");
  near(count(LOCKBOX), 1 / 33, "lockbox");
  near(count(SHARDS), 1 / 17.07, "shards");
  near(count(HORN), 2 / 600, "horn");
  near(PIECES.reduce((sum, id) => sum + count(id), 0), 3 / 600, "oathplate pieces");
  const shards = kills.flat().find((drop) => drop.itemId === SHARDS);
  assert.equal(shards.amount, 12);
});

test("a chance rule on one item reaches its stage as it does for any table's rows", () => {
  chanceRules = [{ pattern: /^dossier$/i, multiplier: 1000 }];
  try {
    const kills = kill(4000, seeded(7));
    const dossiers = kills.filter((drops) => drops.some((drop) => drop.itemId === DOSSIER)).length / kills.length;
    // The unique table (1/120) still comes first; every other kill has its dossier.
    assert.ok(dossiers > 0.98, `dossiers ${dossiers}`);
    chanceRules = [{ pattern: /^forgotten lockbox$/i, multiplier: 3 }];
    const boxed = kill(60000, seeded(8));
    const lockboxes = boxed.filter((drops) => drops.some((drop) => drop.itemId === LOCKBOX)).length / boxed.length;
    // Three times the stage's 1/30, reached after the unique table and the dossier miss: 0.909 of kills.
    assert.ok(Math.abs(lockboxes / (0.909 * 0.1) - 1) < 0.08, `lockboxes ${lockboxes}`);
  } finally {
    chanceRules = [];
  }
});

test("the world's boss rare multiplier reaches each stage of the order as it does a boss table's uniques", () => {
  const keep = api.getPluginConfig;
  api.getPluginConfig = (key, fallback) => (key === "NpcDrops:bossRareMultiplier" ? 10 : fallback);
  const original = Math.random;
  try {
    Math.random = seeded(11);
    const boss = { ...table(), boss: true };
    const kills = Array.from({ length: 20000 }, () => __internals.rollTable(boss, player(), null));
    const dossiers = kills.filter((drops) => drops.some((drop) => drop.itemId === DOSSIER)).length / kills.length;
    // The unique table's 1/120 becomes 1/12 and the dossier's 1/12 becomes 10/12: (11/12)(10/12) of kills.
    assert.ok(Math.abs(dossiers / ((11 / 12) * (10 / 12)) - 1) < 0.05, `dossiers ${dossiers}`);
  } finally {
    Math.random = original;
    api.getPluginConfig = keep;
  }
});

test("Monster Examine shows each of the order's items at its per-kill rate, and the standard rows at what the order leaves", () => {
  const { buildDrops, groupRows } = require("../plugins/interface/monsterexamine/Drops.MonsterExamine");
  const { rows, note } = buildDrops({ table: table() }, (id) => `Item ${id}`);
  const rate = (id) => rows.find((row) => row.icon === id && row._rate < 1)._rate;
  const near = (actual, expected, label) => assert.ok(Math.abs(actual / expected - 1) < 0.002, `${label}: ${actual} vs ${expected}`);
  near(rate(HORN), 1 / 300, "horn");
  for (const id of PIECES) near(rate(id), 1 / 600, `piece ${id}`);
  near(rate(DOSSIER), 1 / 12.1, "dossier");
  near(rate(LOCKBOX), 1 / 33, "lockbox");
  near(rate(SHARDS), 1 / 17.07, "shards");
  near(rate(ItemIdentifiers.LAW_RUNE), 3 / 95.11, "law rune (the Wiki's 3/95.11)");
  assert.ok(rows.every((row) => !/Progress-based|stored progress/.test(`${row.panel.rate} ${row.panel.source}`)), "the chain keeps no progress");
  assert.match(rows.find((row) => row.icon === HORN && row._rate < 1).panel.source, /Rolled first/);
  // A pizza or a pie: four bundles each, one exclusive standard roll, 7.5/95.11 of kills together (Wiki).
  const pizza = groupRows(rows).find((row) => row.expandable && row.name === "Pineapple pizza");
  assert.match(pizza.panel.rate, /7\.886%/);
  assert.match(note, /per kill/);
});
