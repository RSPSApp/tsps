// Ordinary monsters with a measured regen interval regain 1 hitpoint per that many ticks; unlisted
// monsters keep the 100-tick default (Wiki, User:Orion/Regen). Real NPCs from the cache.
//
// Run after `yarn build`: node --test tests/npc-measured-regen-rates.test.cjs
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const fs = require("node:fs");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { measuredRegenRateCount, measuredRegenTicks } = require("../dist/game/entity/impl/npc/NpcRegenRates");
const core = PluginManager.getCoreApi();

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
});

function assertRegenEvery(npc, ticks) {
  const start = npc.getHitpoints();
  for (let turn = 0; turn < ticks - 1; turn++) npc.process();
  assert.equal(npc.getHitpoints(), start, `not before tick ${ticks}`);
  npc.process();
  assert.equal(npc.getHitpoints(), start + 1, `at tick ${ticks}`);
}

test("the rates are the rows of data/definitions/npc-regen-rates.json", () => {
  const file = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../data/definitions/npc-regen-rates.json"), "utf8"));
  const rows = Object.entries(file.rates);
  assert.ok(rows.length > 0);
  assert.equal(measuredRegenRateCount(), rows.length);
  for (const [name, ticks] of rows) assert.equal(measuredRegenTicks(name), ticks, name);
});

for (const [name, id, ticks] of [
  ["Greater Nechryael", 7278, 5],
  ["Deviant spectre", 7279, 5],
  ["Twisted Banshee", 7272, 5],
  ["Skeletal Wyvern", 465, 10],
  ["Lesser demon", 2005, 20],
  ["Greater demon", 2025, 20],
  ["Black dragon", 252, 20],
  ["Mountain troll", 936, 50],
]) {
  test(`${name} regains 1 hitpoint every ${ticks} ticks (Wiki, User:Orion/Regen: ${ticks}/${ticks})`, (t) => {
    assertRegenEvery(spawn(t, id, name), ticks);
  });
}

test("an unlisted monster keeps the 100-tick default (Abyssal demon, listed at 100)", (t) => {
  assertRegenEvery(spawn(t, 415, "Abyssal demon"), 100);
});

test("an encounter plugin's own rate still wins over the measured one", (t) => {
  const npc = spawn(t, 2005, "Lesser demon");
  npc.setStatRestoreTicks(7);
  assertRegenEvery(npc, 7);
});

/** A hurt NPC of this cache id, checked by name, out of combat, 1 hitpoint below its max. */
function spawn(t, id, name) {
  const npc = core.NPC.create(id, new core.Location(3200, 3200, 0));
  npc.isRegistered = () => true;
  npc.setNeedsPlacement(false);
  npc.isAggressiveTo = () => false;
  t.after(() => core.World.unregisterNpcPosition(npc));
  assert.equal(npc.getDefinition().getName(), name);
  npc.setHitpoints(npc.getMaxHitpoints() - 1);
  return npc;
}
