const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");

test("Disabling BalloonTransport leaves no map or storage hooks", async t => {
  const world = require("../dist/game/definition/WorldDefinition");
  const read = world.readWorldConfig;
  t.mock.method(world, "readWorldConfig", (...args) => {
    const config = read(...args);
    return { ...config, plugins: { ...config.plugins, BalloonTransport: false } };
  });
  h.key = "enlightened_journey";
  await h.setup([[2809, 3354]], { definitions: true });
  t.after(h.teardown);
  assert.ok(!h.PM.loadedPlugins.includes("BalloonTransport"));
  const f = h.actor(t, { stage: 200, at: [2809, 3354, 0], items: [1511] });
  h.PM.emitCustomEvent("balloon-transport:open-map", { player: f.player });
  const request = { player: f.player, station: "taverley", logs: 1 };
  h.PM.emitCustomEvent("balloon-transport:can-pay", request);
  h.ticks(f, 3);
  assert.equal(request.canPay, undefined);
  assert.notEqual(f.player.getInterfaceId(), 469);
  assert.equal(f.player.getInventory().getAmount(1511), 1);
});
