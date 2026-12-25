const assert = require("node:assert/strict");
const { test } = require("node:test");
const { boot } = require("./helpers/scenario.cjs");

test("a health bar is as wide as the cache says: a big boss's fill is not read as a full bar", async () => {
  await boot();
  const { barWidth } = require("../plugins/player-sdk/client/mirror/Scene.PlayerSdk");
  assert.equal(barWidth(0), 30, "an ordinary bar names no width");
  assert.equal(barWidth(20), 120);
  assert.equal(barWidth(22), 160, "the Corporeal Beast's");
  assert.equal(barWidth(23), 40);
});
