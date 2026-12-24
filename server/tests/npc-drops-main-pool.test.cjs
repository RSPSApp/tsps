// Run after `yarn build`: node --test tests/npc-drops-main-pool.test.cjs
// The main roll of tables whose rows exclude each other or come with a shared table, through the real loader, roller and
// drop viewer on the generated export: dragons (Monkey Madness II, Barbarian Training), ankous (place), lizards (herbs).
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Location } = require("../dist/game/model/Location");
const Drops = require("../plugins/npcs/NpcDrops.plugin");
const { buildDrops } = require("../plugins/interface/monsterexamine/Drops.MonsterExamine");

const { rollTable, rollOnce, tablesByNpc, loadDrops, withoutOtherLocations, withoutOtherPlayers } = Drops.__internals;
const COINS = 995, FIRE_RUNE = 554, LAW_RUNE = 563, DRAGON_TIPS = 19582, RUNE_HASTA = 11377, RUNE_SPEAR = 1247;
const LUMBRIDGE = new Location(3222, 3218, 0), CEMETERY = new Location(2975, 3750, 0), STRONGHOLD = new Location(2330, 5210, 0);
const customEvents = new Map();
let quests = {}, smithing = null;

before(() => {
  CachePipeline.initialize();
  const api = new Proxy({
    core: PluginManager.getCoreApi(),
    getPluginConfig: (_key, fallback) => fallback,
    onCustomEvent: (name, handler) => customEvents.set(name, handler),
    emitCustomEvent: (name, event) => {
      if (name === "quest:is-complete" && event.key in quests) event.complete = quests[event.key];
      if (name === "barbarian-training:sections-complete" && event.sections.join() === "smithing") event.complete = smithing;
    },
  }, { get: (target, key) => (key in target ? target[key] : () => {}) });
  Drops.register(api);
  loadDrops();
});

const player = { getEquipment: () => ({ get: () => null, getItems: () => [], getAmount: () => 0 }), getAttribute: () => undefined,
  getInventory: () => ({ getAmount: () => 0 }), getBanks: () => [], getLocation: () => LUMBRIDGE };
const seeded = (seed) => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const tableOf = (id) => [...tablesByNpc.values()].flat().find((table) => table.table_id === id);
const npcAt = (location) => ({ getId: () => 1, getLocation: () => location, getCurrentDefinition: () => ({ getName: () => "Monster", getCombatLevel: () => 50 }) });
const isMain = (row) => !row.always && !row.pre_roll && !row.separate_roll;
const eligible = (id, location = LUMBRIDGE) => withoutOtherPlayers(withoutOtherLocations(tableOf(id), npcAt(location)), player);
const slots = (table) => table.entries.filter(isMain).reduce((sum, row) => sum + row.weight, 0);
const weights = (table, itemId, name) => table.entries.filter((row) => isMain(row) && row.item_id === itemId && (!name || row.name === name)).map((row) => row.weight);

test("every main row of the export is stated over its table's roll", () => {
  const raw = require("../data/definitions/npc-drops.json").tables;
  const wrong = Object.values(raw).filter((table) => table.entries?.some((row) => isMain(row) && row.out_of !== table.main_max_roll));
  assert.deepEqual(wrong.map((table) => table.table_id), []);
});

test("a dragon drops coins before Monkey Madness II, dragon javelin tips after it, and the rest at the same rate", () => {
  for (const [id, size, tips] of [["red_dragon", 128, 10], ["lava_dragon", 128, 7], ["steel_dragon", 128, 5], ["rune_dragon", 127, 5]]) {
    quests = { monkey_madness_ii: false };
    const before = eligible(id);
    quests = { monkey_madness_ii: true };
    const after = eligible(id);
    assert.deepEqual([slots(before), slots(after), before.main_max_roll], [size, size, size], id);
    assert.deepEqual([weights(before, DRAGON_TIPS), weights(after, DRAGON_TIPS)], [[], [tips]], id);
  }
});

test("a brutal black dragon drops the spear until Otto has heard of the hasta", () => {
  quests = { monkey_madness_ii: true };
  smithing = false;
  assert.deepEqual([weights(eligible("brutal_black_dragon"), RUNE_SPEAR), weights(eligible("brutal_black_dragon"), RUNE_HASTA)], [[10], []]);
  assert.equal(slots(eligible("brutal_black_dragon")), 127, "one slot of 128 is empty on the Wiki");
  smithing = true;
  assert.deepEqual([weights(eligible("brutal_black_dragon"), RUNE_SPEAR), weights(eligible("brutal_black_dragon"), RUNE_HASTA)], [[], [10]]);
  assert.equal(slots(eligible("brutal_black_dragon")), 127, "one slot of 128 is empty on the Wiki");
});

test("an ankou's rows fill its roll of 100 at each of its places", () => {
  for (const [location, law] of [[LUMBRIDGE, 7], [CEMETERY, 3], [STRONGHOLD, 4]]) {
    const table = eligible("ankou", location);
    assert.equal(slots(table), 100);
    assert.deepEqual(weights(table, LAW_RUNE), [law]);
  }
});

test("no row is cut off when nobody answers which side of a choice the player gets", (t) => {
  quests = {};
  smithing = null;
  const table = eligible("brutal_black_dragon");
  assert.ok(slots(table) > table.main_max_roll);
  const rows = table.entries.filter(isMain), last = rows.at(-1);
  t.mock.method(Math, "random", () => 1 - 1e-9);
  const plain = rows.map((row) => ({ item_id: row === last ? COINS : FIRE_RUNE, quantity: [1, 1], weight: row.weight }));
  const rolled = rollOnce({ ...table, entries: plain }, plain, player).map((drop) => drop.itemId);
  assert.deepEqual(rolled, [COINS]);
});

test("a lizard's 42 fire runes come alone or with its herb, as the drop viewer says", (t) => {
  t.mock.method(Math, "random", seeded(2026));
  const table = tableOf("lizard"), npc = npcAt(LUMBRIDGE), kills = 40_000;
  const herbs = new Set(require("../data/definitions/npc-drop-subtables.json").herb.entries.map((row) => row.item_id));
  let runes = 0, withHerb = 0;
  for (let kill = 0; kill < kills; kill++) {
    const drops = rollTable(table, player, npc);
    if (!drops.some((drop) => drop.itemId === FIRE_RUNE && drop.amount === 42)) continue;
    runes++;
    if (drops.some((drop) => herbs.has(drop.itemId))) withHerb++;
  }
  assert.ok(Math.abs(runes / kills - 14 / 128) < 0.01, `${runes / kills}`);
  assert.ok(Math.abs(withHerb / kills - 10 / 128) < 0.01, `${withHerb / kills}`);
  const [npcId] = [...tablesByNpc].find(([, tables]) => tables[0].table_id === "lizard");
  const request = { npcId, npc, player };
  customEvents.get("npc-drops:describe")(request);
  const shown = buildDrops(request.source, (id) => `Item ${id}`).rows.filter((row) => row.icon === FIRE_RUNE && /\bx42\b/.test(row.detail));
  assert.deepEqual(shown.map((row) => row._rate).sort(), [4 / 128, 10 / 128]);
  assert.ok(shown.some((row) => /together with a roll of the herb table/.test(row.terms)));
});