// Run after `yarn build`: node --test tests/quest-helper-aboard.test.cjs
// Aboard a boat, a guide's places are the sea's (Pandemonium's Port Sarim dock, 3045-3061 x 3183-3208), not the deck's own map.
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { start, atShoal, BoatManager, PluginManager } = require("./helpers/trawling.cjs");
const plugin = require("../plugins/quests/QuestHelper.plugin");

before(() => {
  start();
  plugin.register(PluginManager.createApi(plugin.name));
});

const seen = (player) => {
  const noItems = () => ({ getItems: () => [] });
  Object.assign(player, { getInventory: noItems, getEquipment: noItems, getUsername: () => "Captain" });
  const { localPlayer, plane } = plugin.getRuntime().authoritative(player, { localPlayer: { x: 1, y: 1, plane: 0 }, widgets: [] }, "pandemonium");
  return { x: localPlayer.x, y: localPlayer.y, plane: localPlayer.plane, scene: plane };
};

test("aboard a boat the guide is told the tile on the sea, which moves with the boat", () => {
  const { captain, boat } = atShoal("Sunset Bay", { type: "skiff" });
  const deck = captain.getLocation();
  for (const [x, y] of [[3054, 3190], [3060, 3200]]) {
    BoatManager.teleport(boat, { fineX: x * 128 + 64, fineY: y * 128 + 64 });
    const at = seen(captain);
    assert.ok(Math.max(Math.abs(at.x - x), Math.abs(at.y - y)) <= 3, `told ${at.x},${at.y} beside ${x},${y}`);
    assert.deepEqual([at.plane, at.scene], [boat.level, deck.getZ()]);
  }
});

test("ashore it is told the player's own tile", () => {
  const { captain } = atShoal("Sunset Bay", { type: "skiff" });
  captain.getArea = () => null;
  captain.getLocation = () => ({ getX: () => 3051, getY: () => 3193, getZ: () => 1 });
  assert.deepEqual(seen(captain), { x: 3051, y: 3193, plane: 1, scene: 1 });
});
