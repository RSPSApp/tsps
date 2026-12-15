// Run after `yarn build`: node --test tests/yama-supplies.test.cjs
// Yama's supply drop (Wiki, Yama#Drops): "a 15/95.11 chance of getting a supply drop. It will include" a pizza or a
// pie, a prayer potion(3) or a super restore mix(2), a super combat potion(1) or a Zamorak mix(2), together. The
// export listed the six as separate rows (osrsreboxed-db now exports the 8 bundles), so a kill gave one of them.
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
const PAIRS = [[2301, 7208], [139, 11493], [12701, 11521]];
const SUPPLY = new Set(PAIRS.flat());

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

test("the six supply rows are the 8 supply drops, 15 of the standard table's weight in all", () => {
  const bundles = table().entries.filter((entry) => entry.section === "Supplies");
  assert.equal(bundles.length, 8);
  for (const bundle of bundles) {
    assert.equal(bundle.weight, 15);
    assert.equal(bundle.bonus_drops.length, 2);
    const items = [bundle.item_id, ...bundle.bonus_drops.map((bonus) => bonus.item_id)];
    for (const pair of PAIRS) assert.equal(items.filter((id) => pair.includes(id)).length, 1, `one of each pair: ${items}`);
  }
  assert.equal(new Set(bundles.map((bundle) => [bundle.item_id, ...bundle.bonus_drops.map((bonus) => bonus.item_id)].sort().join())).size, 8);
  const rest = table().entries.filter((entry) => entry.section !== "Supplies" && entry.out_of === table().main_max_roll);
  const restWeight = rest.reduce((sum, entry) => sum + entry.weight, 0);
  // The other rows keep their Wiki weights (63 in all) in eighths; the 8 drops are 15 together (15 of 78).
  assert.equal(restWeight, 63 * 8);
  assert.equal(table().main_max_roll, (63 + 15) * 8);
  assert.equal(bundles.reduce((sum, bundle) => sum + bundle.weight, 0), 15 * 8);
});

test("a kill that gives supplies gives all three, with the Wiki's quantities", () => {
  const roll = seeded(0x59414d41);
  const original = Math.random;
  Math.random = roll;
  let kills = 0;
  let withSupplies = 0;
  try {
    for (; kills < 40000; kills++) {
      const drops = __internals.rollTable(table(), player(), null).filter((drop) => SUPPLY.has(drop.itemId));
      if (!drops.length) continue;
      withSupplies++;
      assert.equal(drops.length, 3, JSON.stringify(drops));
      for (const pair of PAIRS) assert.equal(drops.filter((drop) => pair.includes(drop.itemId)).length, 1);
      for (const drop of drops) {
        const [min, max] = { 2301: [3, 4], 7208: [3, 4], 139: [2, 2], 11493: [2, 2], 12701: [1, 1], 11521: [1, 1] }[drop.itemId];
        assert.ok(drop.amount >= min && drop.amount <= max, JSON.stringify(drop));
      }
    }
  } finally {
    Math.random = original;
  }
  // The Wiki's 15/95.11 (15.8%) of kills: 15 of the standard table's 78 rows, once the order's earlier stages have missed
  // (the export's 43% was one item of six rows, 48 of 111).
  const rate = withSupplies / kills;
  assert.ok(rate > 0.15 && rate < 0.17, `supply kills ${rate}`);
});
