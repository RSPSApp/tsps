// Run after `yarn build`: node --test tests/drop-viewer-chances.test.cjs
// What the drop viewer says against what a kill rolls, through the real loader, roller and viewer: the Suqah's main table
// beside its quest-only tiara, the gem table's talisman (Wiki, Gem drop table), and a herb table rolled more than once.
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Location } = require("../dist/game/model/Location");
const Drops = require("../plugins/npcs/NpcDrops.plugin");
const { buildDrops } = require("../plugins/interface/monsterexamine/Drops.MonsterExamine");

const { rollTable, tablesByNpc, loadDrops } = Drops.__internals;
const TIARA = 9103, TOOTH = 9079, GUAM = 199, NATURE = 1462, CHAOS = 1452, SHIELD_HALF = 2366;
const SURFACE = new Location(2110, 3910, 0), CAVE = new Location(2110, 9910, 0);
const customEvents = new Map();
let legends = false, tiaraWanted = false;

before(() => {
  CachePipeline.initialize();
  const api = new Proxy({
    core: PluginManager.getCoreApi(),
    getPluginConfig: (_key, fallback) => fallback,
    onCustomEvent: (name, handler) => customEvents.set(name, handler),
    emitCustomEvent: (name, event) => {
      if (name === "quest:is-complete" && event.key === "legends_quest") event.complete = legends;
      if (name === "npc-drops:quest-item" && event.itemId === TIARA) event.allowed = tiaraWanted;
    },
  }, { get: (target, key) => (key in target ? target[key] : () => {}) });
  Drops.register(api);
  loadDrops();
});

const player = { getEquipment: () => ({ get: () => null, getItems: () => [], getAmount: () => 0 }), getAttribute: () => undefined,
  getInventory: () => ({ getAmount: () => 0 }), getBanks: () => [], getLocation: () => SURFACE };
const seeded = (seed) => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const near = (actual, expected, label) => assert.ok(Math.abs(actual - expected) < expected * 0.1, `${label}: ${actual} against ${expected}`);

function monster(tableId, location) {
  const [npcId, tables] = [...tablesByNpc].find(([, list]) => list[0].table_id === tableId);
  return { npcId, table: tables[0], npc: { getId: () => npcId, getLocation: () => location,
    getCurrentDefinition: () => ({ getName: () => tableId, getCombatLevel: () => 111 }) } };
}
function shown({ npcId, npc }) {
  const request = { npcId, npc, player };
  customEvents.get("npc-drops:describe")(request);
  return buildDrops(request.source, (id) => `Item ${id}`);
}
const rate = (view, id) => view.rows.filter((row) => row.icon === id).reduce((sum, row) => sum + row._rate, 0);
function rolled({ table, npc }, kills) {
  const counts = new Map();
  for (let kill = 0; kill < kills; kill++) for (const { itemId } of rollTable(table, player, npc)) counts.set(itemId, (counts.get(itemId) ?? 0) + 1);
  return (id) => (counts.get(id) ?? 0) / kills;
}

test("a Suqah's main drops come at the chance shown while its tiara is not wanted, and share with it while it is", (t) => {
  t.mock.method(Math, "random", seeded(2026));
  const suqah = monster("suqah", SURFACE), view = shown(suqah);
  assert.equal(rate(view, TOOTH), 69 / 129);
  tiaraWanted = false;
  let chance = rolled(suqah, 20_000);
  assert.equal(chance(TIARA), 0);
  near(chance(TOOTH), rate(view, TOOTH), "tooth");
  near(chance(GUAM), rate(view, GUAM), "guam");
  tiaraWanted = true;
  chance = rolled(suqah, 20_000);
  near(chance(TIARA), 1 / 2, "tiara");
  near(chance(TOOTH), 69 / 129 / 2, "tooth beside the tiara");
});

test("the gem table shows the talisman of the place, with the mega-rare slot until Legends' Quest is done", (t) => {
  t.mock.method(Math, "random", seeded(7));
  const gems = 5 / 129;
  for (const [location, here, elsewhere] of [[SURFACE, NATURE, CHAOS], [CAVE, CHAOS, NATURE]]) {
    legends = false;
    const suqah = monster("suqah", location);
    let view = shown(suqah);
    near(rate(view, here), gems * 4 / 128, "talisman before the quest");
    assert.deepEqual([rate(view, elsewhere), rate(view, SHIELD_HALF)], [0, 0]);
    assert.doesNotMatch(view.note, /missing/);
    const { table, npc } = suqah;
    const onlyGems = { table: { ...table, main_max_roll: 5, entries: table.entries.filter((entry) => entry.shared_table) }, npc };
    near(rolled(onlyGems, 60_000)(here), 4 / 128, "rolled");
    legends = true;
    view = shown(suqah);
    near(rate(view, here), gems * 3 / 128, "talisman after it");
    near(rate(view, SHIELD_HALF), gems / 128 * 4 / 128, "shield left half after it");
  }
});

test("without a place, as in the Bestiary, both talismans are shown with where they drop", () => {
  legends = true;
  const suqah = monster("suqah", null);
  const rows = shown(suqah).rows.filter((row) => [NATURE, CHAOS].includes(row.icon));
  assert.deepEqual(rows.map((row) => [row.icon, /(Above ground|Underground) only/.exec(row.panel.rules)?.[1]]).sort(),
    [[CHAOS, "Underground"], [NATURE, "Above ground"]]);
});

test("a herb table that is rolled more than once says how often", () => {
  const herb = shown(monster("bloodthirsty_drake", SURFACE)).rows.find((row) => row._path[0]?.name === "Herb table");
  assert.match(herb.panel.rules, /This table is rolled 1 to 3 times, 2 on average; the rates are for one of those rolls\./);
});