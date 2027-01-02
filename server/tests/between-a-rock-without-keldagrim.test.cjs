const assert = require("node:assert/strict");
const { before, after, test, mock } = require("node:test");
const H = require("./between-a-rock-harness.cjs");

// Switches are read once per world. This file boots a separate world without
// the ore hauler, using the same quest and mine as the bank delivery test.
before(async () => {
  const world = require("../dist/game/definition/WorldDefinition");
  const read = world.readWorldConfig;
  const config = mock.method(world, "readWorldConfig", (...args) => {
    const current = read(...args);
    return { ...current, plugins: { ...current.plugins, Keldagrim: false } };
  });
  try { await H.boot(); } finally { config.mock.restore(); }
});
after(H.shutdown);

test("without Keldagrim a completed miner still takes the ore outside", t => {
  assert.ok(!H.PM.loadedPlugins.includes("Keldagrim"));
  assert.ok(H.PM.loadedPlugins.includes("Quests"));
  const f = H.actor(t, { stage: 100, at: [2420, 4965, 0], items: [444, 444, 4567] });
  H.ticks(f, 8);
  assert.deepEqual(H.xy(f.player.getLocation()), [2825, 10171, 0]);
  assert.equal(f.player.getInventory().getAmount(444), 2);
  assert.equal(f.player.getInventory().getAmount(4567), 1);
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), -1);
});
