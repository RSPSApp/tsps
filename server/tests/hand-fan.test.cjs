// Hand fan Chill (#783): Chill wields the fan, as the live game does.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const plugin = require("../plugins/items/HandFan.plugin");

let handlers;
const equipped = [];
plugin.register({
  core: {
    ItemIdentifiers: { HAND_FAN: 21354, HAND_FAN_2: 21355 },
    Inventory: { INTERFACE_ID: 3214 },
    EquipPacketListener: { equip: (...args) => equipped.push(args) },
  },
  onItemAction: (name, map) => { handlers = { name, ...map }; },
});

test("Chill wields the fan from the slot it was clicked in", () => {
  const player = {};
  assert.equal(handlers.name, "Hand fan");
  // The live client's click carries the inventory widget uid (149:0), not the container id.
  assert.equal(handlers.Chill({ player, itemId: 21354, slot: 7, interfaceId: 9764864 }), true);
  assert.deepEqual(equipped, [[player, 21354, 7, 3214]]);
});

test("other items under the same option name fall through", () => {
  equipped.length = 0;
  assert.equal(handlers.Chill({ player: {}, itemId: 1, slot: 0 }), false);
  assert.equal(equipped.length, 0);
});
