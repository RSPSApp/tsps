const assert = require("node:assert/strict");
const { test } = require("node:test");
const { boot } = require("./helpers/scenario.cjs");

test("a health bar is as wide as the cache says: a big boss's fill is not read as a full bar", async () => {
  await boot();
  const { barType } = require("../plugins/player-sdk/client/mirror/Scene.PlayerSdk");
  assert.equal(barType(0).width, 30, "an ordinary bar names no width");
  assert.equal(barType(20).width, 120);
  assert.equal(barType(22).width, 160, "the Corporeal Beast's");
  assert.equal(barType(23).width, 40);
});
