// Run after `npm run build`: node --test tests/phantom-muspah-loot.test.cjs
// How a Phantom Muspah kill rolls (Wiki, Drops), through the real NpcDrops loader and roller: one unique of six rows
// that fill 100, two rolls on the secondary table, and supplies (2/9, one item of each of three pairs) in place of one.
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Location } = require("../dist/game/model/Location");
const Drops = require("../plugins/npcs/NpcDrops.plugin");
const { buildDrops } = require("../plugins/interface/monsterexamine/Drops.MonsterExamine");

const { rollTable, tablesByNpc, loadDrops } = Drops.__internals;
const ESSENCE = 27616, CACHE = 27622, ICON = 27627, SHARD = 27614;
const UNIQUES = new Set([ESSENCE, CACHE, ICON, SHARD]);
const PAIRS = [[3026, 139], [26342, 169], [385, 7218]];
const SUPPLIES = new Set(PAIRS.flat());
const HARD_CLUE = 2722, ELITE_CLUE = 12113, MUPHIN = 27590;
let bossMultiplier = 1;

before(() => {
  CachePipeline.initialize();
  const core = PluginManager.getCoreApi();
  const api = new Proxy({ core, emitCustomEvent: () => {},
    getPluginConfig: (key, fallback) => (/boss/i.test(String(key)) ? bossMultiplier : fallback) },
  { get: (target, key) => (key in target ? target[key] : () => {}) });
  Drops.register(api);
  loadDrops();
});

const player = { getEquipment: () => ({ get: () => null, getItems: () => [] }), getAttribute: () => undefined, getInventory: () => ({ getAmount: () => 0 }), getBanks: () => [] };
const seeded = (seed) => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const muspah = () => {
  const [npcId, tables] = [...tablesByNpc].find(([, list]) => list.some((table) => table.table_id === "phantom_muspah"));
  return { table: tables.find((table) => table.table_id === "phantom_muspah"),
    npc: { getId: () => npcId, getLocation: () => new Location(2845, 4258, 0), getCurrentDefinition: () => ({ getName: () => "Phantom Muspah", getCombatLevel: () => 741 }) } };
};
const near = (actual, expected, label) => assert.ok(Math.abs(actual - expected) < expected * 0.05, `${label}: ${actual} against ${expected}`);

test("the uniques fill one roll of 100 and the secondary table its 235", () => {
  const { table } = muspah();
  const sum = (rows) => rows.reduce((total, row) => total + row.weight, 0);
  assert.equal(table.rolls, 2);
  assert.equal(sum(table.entries.filter((row) => row.separate_roll)), 100);
  assert.equal(sum(table.entries.filter((row) => !row.separate_roll && !row.pre_roll)), table.main_max_roll);
  assert.equal(table.main_max_roll, 4 * 235, "in quarters, for the shark table's 3.75/235");
});

test("a kill gives one unique, and two regular rolls or one with three supplies", (t) => {
  bossMultiplier = 1;
  t.mock.method(Math, "random", seeded(2026));
  const { table, npc } = muspah();
  const kills = 40_000;
  const counts = new Map();
  let supplied = 0, two = 0, regular = 0;
  for (let kill = 0; kill < kills; kill++) {
    const drops = rollTable(table, player, npc);
    const ids = drops.map((drop) => drop.itemId);
    assert.equal(ids.filter((id) => UNIQUES.has(id)).length, 1, "one unique a kill");
    const supplies = ids.filter((id) => SUPPLIES.has(id));
    const rest = ids.filter((id) => !UNIQUES.has(id) && !SUPPLIES.has(id) && ![HARD_CLUE, ELITE_CLUE, MUPHIN].includes(id));
    if (supplies.length) {
      supplied++;
      assert.deepEqual(PAIRS.map((pair) => supplies.filter((id) => pair.includes(id)).length), [1, 1, 1]);
      assert.ok(rest.length <= 1, "the supplies take one roll's place");
    } else {
      assert.ok(rest.length <= 2);
      if (rest.length === 2) two++;
    }
    regular += rest.length;
    for (const drop of drops) {
      counts.set(drop.itemId, (counts.get(drop.itemId) ?? 0) + 1);
      if (drop.itemId !== ESSENCE || drop.amount < 600) continue;
      assert.equal(drop.amount % (drop.amount < 1000 ? 5 : 10), 0, "the larger amounts come in steps");
    }
  }
  near(supplied / kills, 2 / 9, "supplies");
  // An empty slot of the rare drop table is the only roll that gives nothing.
  assert.ok(two / (kills - supplied) > 0.95);
  near(regular / kills, 2 - 2 / 9, "regular rolls");
  near(counts.get(ESSENCE) / kills, 0.93, "essence");
  assert.ok(Math.abs(counts.get(CACHE) / kills - 0.04) < 0.003 && Math.abs(counts.get(ICON) / kills - 0.02) < 0.002 && Math.abs(counts.get(SHARD) / kills - 0.01) < 0.0015);
});

test("a world's boss rare multiplier raises the cache, icon and shard, still one a kill", (t) => {
  bossMultiplier = 10;
  t.mock.method(Math, "random", seeded(7));
  const { table, npc } = muspah();
  let rares = 0;
  for (let kill = 0; kill < 20_000; kill++) {
    const uniques = rollTable(table, player, npc).filter((drop) => UNIQUES.has(drop.itemId));
    assert.equal(uniques.length, 1);
    if (uniques[0].itemId !== ESSENCE) rares++;
  }
  bossMultiplier = 1;
  near(rares / 20_000, 70 / 163, "7 in 100, ten times as heavy");
});

test("the drop viewer shows a group's items at the chance of reaching the group times the choice within it", () => {
  const shown = (id, items) => {
    const table = [...tablesByNpc.values()].flat().find((candidate) => candidate.table_id === id);
    const { rows } = buildDrops({ table: structuredClone(table) }, (item) => `Item ${item}`);
    return items.map((item) => rows.filter((row) => row.icon === item && row._path.length === 0).map((row) => row.detail.split("base ")[1]));
  };
  // One row for each supply, not one for each of the eight bundles it could come in.
  assert.deepEqual(shown("phantom_muspah", PAIRS.flat()), Array(6).fill(["1/9"]));
  assert.deepEqual(shown("corporeal_beast", [12823, 12827, 12819]), [["1/1,365"], ["1/1,365"], ["1/4,095"]], "the sigils");
  assert.deepEqual(shown("alchemical_hydra", [22971, 22973, 22969]), [["1/540"], ["1/540"], ["1/540"]], "the ring pieces");
});
