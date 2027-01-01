// Run after `yarn build`: node --test tests/npc-drops-task-rates.test.cjs
// Rows whose Wiki note states a rate "while on a ... Slayer task" roll at that rate on task and at their own off task, through
// the real NpcDrops loader and roller. npc-drops-task-rates-kill.test.cjs has whole kills with the real Slayer task.
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Location } = require("../dist/game/model/Location");
const Drops = require("../plugins/npcs/NpcDrops.plugin");
const dump = require("../data/definitions/npc-drops.json");

// table, item, 1/N off task, 1/N on task (the Wiki's numbers)
const ROWS = [
  ["basilisk_knight", "Basilisk jaw", 5000, 1000],
  ["araxyte_drop_table96", "Aranea boots", 4000, 1600],
  ["araxyte_drop_table146", "Aranea boots", 2000, 800],
  ["aquanite", "Aquanite tendon", 3500, 750],
  ["drake", "Drake's tooth", 2560, 512],
  ["drake", "Drake's claw", 2560, 512],
  ["drake", "Dragon thrownaxe", 10000, 2000],
  ["drake", "Dragon knife", 10000, 2000],
  ["frost_dragon", "Dragon metal sheet", 100, 40],
  ["gryphon", "Horn of Plenty (empty)", 2500, 1000],
  ["lava_strykewyrm", "Dragon metal sheet", 115, 45],
  ["wyrm", "Dragon shortsword", 10000, 2000],
  // The export has these three without their note.
  ["wyrm", "Dragon harpoon", 10000, 2000],
  ["wyrm", "Dragon knife", 10000, 2000],
  ["wyrm", "Dragon thrownaxe", 10000, 2000],
];

let onTask = false;
let asked = 0;

before(() => {
  CachePipeline.initialize();
  const core = PluginManager.getCoreApi();
  const emitCustomEvent = (name, request) => {
    if (name !== "slayer:on-task") return;
    asked++;
    request.onTask = onTask;
  };
  const api = new Proxy({ core, emitCustomEvent, getPluginConfig: (_key, fallback) => fallback },
    { get: (target, key) => (key in target ? target[key] : () => {}) });
  Drops.register(api);
  Drops.__internals.loadDrops();
});

const player = { getEquipment: () => ({ get: () => null, getItems: () => [] }), getAttribute: () => undefined };
const loaded = (key) => {
  const npcId = Number(Object.entries(dump.npcs).find(([, npc]) => npc.tables.includes(key))[0]);
  const npc = { getId: () => npcId, getLocation: () => new Location(2450, 10395, 0), getCurrentDefinition: () => ({ getName: () => key, getCombatLevel: () => 100 }) };
  return { npc, table: Drops.__internals.tablesByNpc.get(npcId).find((table) => table.table_id === key) };
};
const rowsOf = (table, name) => ["entries", "tertiary"].flatMap((field) => table[field] || []).filter((entry) => entry.name === name);

/** Whether the row alone drops when the random number is just under, and not when just over, 1/N. */
function rollsAt(t, key, name, outOf) {
  const { table, npc } = loaded(key);
  const field = (table.tertiary || []).some((entry) => entry.name === name) ? "tertiary" : "entries";
  const alone = { ...table, entries: [], tertiary: [], [field]: rowsOf(table, name) };
  assert.equal(alone[field].length, 1, `${key} has one ${name} row`);
  const drops = (value) => {
    const random = t.mock.method(Math, "random", () => value);
    try {
      return Drops.__internals.rollTable(alone, player, npc).filter((drop) => drop.itemId === alone[field][0].item_id).length;
    } finally { random.mock.restore(); }
  };
  assert.equal(drops((1 - 1e-6) / outOf), 1, `${key}: ${name} drops just under 1/${outOf}`);
  assert.equal(drops((1 + 1e-6) / outOf), 0, `${key}: ${name} does not drop just over 1/${outOf}`);
}

for (const [key, name, off, on] of ROWS) {
  test(`${key}: ${name} is 1/${off} off task and 1/${on} on task`, (t) => {
    onTask = false;
    rollsAt(t, key, name, off);
    onTask = true;
    rollsAt(t, key, name, on);
    onTask = false;
    rollsAt(t, key, name, off);
  });
}

test("the rows listed above are the ones with an on-task rate, and every note that states one is read", () => {
  const marked = new Set([...Drops.__internals.tablesByNpc.values()].flat().flatMap((table) => ["entries", "tertiary"].flatMap((field) => table[field] || [])
    .filter((entry) => entry.task_multiplier).map((entry) => `${table.table_id}: ${entry.name}`)));
  const listed = ROWS.map(([key, name]) => `${key}: ${name}`);
  assert.deepEqual([...marked].sort(), [...listed].sort());
  const stated = Object.entries(dump.tables).flatMap(([key, table]) => ["entries", "tertiary"].flatMap((field) => table[field] || [])
    .filter((entry) => (entry.notes || []).some((note) => /1\/[\d,]+ while on an? .+ Slayer task/.test(note))).map((entry) => `${key}: ${entry.name}`));
  assert.equal(stated.length, 12);
  assert.ok(stated.every((row) => listed.includes(row)));
});

test("the rest of the knight's table keeps its rates on task", (t) => {
  onTask = true;
  rollsAt(t, "basilisk_knight", "Curved bone", rowsOf(loaded("basilisk_knight").table, "Curved bone")[0].out_of);
});

test("a table without such a row does not ask about the task", () => {
  const { table, npc } = loaded("basilisk_sentinel");
  asked = 0;
  Drops.__internals.rollTable(table, player, npc);
  assert.equal(asked, 0);
});

// A world's edits come from npc-drops-custom.json: single rows by index, or a whole table.
const JAW = { field: "tertiary", index: dump.tables.basilisk_knight.tertiary.findIndex((entry) => entry.name === "Basilisk jaw") };
const edited = (outOf) => ({
  "one row": { setEntries: { [`${JAW.field}:${JAW.index}`]: { out_of: outOf } } },
  "the whole table": { replacement: { ...dump.tables.basilisk_knight, tertiary: dump.tables.basilisk_knight.tertiary
    .map((entry, index) => index === JAW.index ? { ...entry, out_of: outOf } : entry) } },
});
for (const [outOf, on] of [[50000, 10000], [100, 20]]) {
  for (const [label, edits] of Object.entries(edited(outOf))) {
    test(`a world that sets the jaw to 1/${outOf} (${label}) has 1/${on} on task, the Wiki's five times`, (t) => {
      const fs = require("node:fs");
      const read = fs.readFileSync, exists = fs.existsSync;
      const isCustom = (file) => String(file).endsWith("npc-drops-custom.json");
      const reading = t.mock.method(fs, "readFileSync", (file, ...rest) => isCustom(file) ? JSON.stringify({ tables: { basilisk_knight: edits } }) : read(file, ...rest));
      const existing = t.mock.method(fs, "existsSync", (file) => isCustom(file) || exists(file));
      try { Drops.__internals.loadDrops(); } finally { reading.mock.restore(); existing.mock.restore(); }
      t.after(() => Drops.__internals.loadDrops());
      onTask = false;
      rollsAt(t, "basilisk_knight", "Basilisk jaw", outOf);
      onTask = true;
      rollsAt(t, "basilisk_knight", "Basilisk jaw", on);
    });
  }
}
