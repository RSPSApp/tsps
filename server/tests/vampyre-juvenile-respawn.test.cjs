// Run after `yarn build`: node --test tests/vampyre-juvenile-respawn.test.cjs
//
// Vampyre juveniles and juvinates come back 50 ticks after they leave the world, 25 in Meiyerditch
// (npc-combat-defs.json). Recorded from removal to the re-add at the spawn tile: rsprox 391 (Slepe juveniles, +50 after
// a mist or a cure), 3051 (Darkmeyer juvinates, +50 after a mist), 396 and 399 (Meiyerditch, +25).
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { boot, scenario } = require("./helpers/scenario.cjs");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { NpcDefinition } = require("../dist/game/definition/NpcDefinition");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");

/** The cache, the plugins and the NPC definitions (npc-combat-defs.json among them), as the server loads them. */
let loaded = null;
async function world() {
  await boot();
  loaded ??= new NpcDefinitionLoader().load();
}

const FIFTY = {
  "Burgh juvinates": [4427, 4428, 4429, 4430],
  "Burgh and Slepe juveniles": [4436, 4437, 4438],
  "Darkmeyer juvinates and juveniles": [9727, 9728, 9731, 9732],
};
const MEIYERDITCH = [3692, 3693, 3694, 3695];

test("juveniles and juvinates respawn 50 ticks after removal, 25 in Meiyerditch", async () => {
  await world();
  for (const [family, ids] of Object.entries(FIFTY)) {
    for (const id of ids) assert.equal(NpcDefinition.forId(id).getRespawn(), 50, `${family}: ${id}`);
  }
  for (const id of MEIYERDITCH) assert.equal(NpcDefinition.forId(id).getRespawn(), 25, `Meiyerditch: ${id}`);
});

test("a Slepe juvenile taken out of the world is back on its tile 50 ticks later", async (t) => {
  await world();
  const s = await scenario(t, { at: [3730, 3357] });
  const { CountdownTask, NPCDeathTask, TaskManager, World } = s.core;
  const npc = PluginManager.spawnNpc({ id: 4436, x: 3730, y: 3360, z: 0, wanderRadius: 0 });
  t.after(() => PluginManager.removeNpc(npc));
  await s.ticks(1);
  let removedAt = null;
  TaskManager.submit(new CountdownTask(npc, 1, () => {
    removedAt = World.getProcessCycle();
    new NPCDeathTask(npc).remove();
  }));
  const back = () => [...World.getNpcs()].find((other) => other && other !== npc && other.getId() === 4436
    && other.getLocation().getX() === 3730 && other.getLocation().getY() === 3360);
  for (let tick = 0; tick < 60 && !back(); tick++) await s.ticks(1);
  const clone = back();
  assert.ok(clone, "it came back");
  t.after(() => PluginManager.removeNpc(clone));
  assert.equal(npc.isRegistered(), false);
  assert.equal(World.getProcessCycle() - removedAt, 50);
});
