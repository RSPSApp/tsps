const assert = require("node:assert/strict");
const { test } = require("node:test");
const Crushing = require("../plugins/items/bonecrusher/Crushing.Bonecrusher");
const Necklace = require("../plugins/items/bonecrusher/Necklace.Bonecrusher");

const BONECRUSHER = 13116;
const DRAGONBONE_NECKLACE = 22111;
const HYDRA_TAIL = 22988;
const BONECRUSHER_NECKLACE = 22986;

function inventory(start) {
  const items = new Map(start);
  return {
    contains: (id) => (items.get(id) ?? 0) > 0,
    deleteNumber: (id, amount) => items.set(id, (items.get(id) ?? 0) - amount),
    adds: (id, amount) => items.set(id, (items.get(id) ?? 0) + amount),
    getFreeSlots: () => 10,
    getItems: () => [],
    get: (id) => items.get(id) ?? 0,
  };
}

test("a worn bonecrusher necklace counts as carrying the crusher", () => {
  const core = {
    ItemIdentifiers: { BONECRUSHER, BONECRUSHER_NECKLACE },
    Equipment: { AMULET_SLOT: 2 },
  };
  Crushing({ core, onCustomEvent() {} });
  const worn = {
    getInventory: () => ({ contains: () => false }),
    getEquipment: () => ({ get: () => ({ getId: () => BONECRUSHER_NECKLACE }) }),
  };
  const empty = {
    getInventory: () => ({ contains: () => false }),
    getEquipment: () => ({ get: () => null }),
  };
  assert.equal(Crushing.carriesCrusher(worn), true);
  assert.equal(Crushing.carriesCrusher(empty), false);
});

test("the three pieces combine and the charges stay on the player", () => {
  let prompt;
  const inv = inventory([[BONECRUSHER, 1], [DRAGONBONE_NECKLACE, 1], [HYDRA_TAIL, 1]]);
  const player = {
    messages: [],
    sendMessage(text) { this.messages.push(text); },
    getInventory: () => inv,
    getPacketSender: () => ({ sendInterfaceRemoval() {} }),
  };
  Necklace({
    core: { ItemIdentifiers: { BONECRUSHER, DRAGONBONE_NECKLACE, HYDRA_TAIL, BONECRUSHER_NECKLACE } },
    onItemOnItem(left, right, handler) { prompt = handler; },
    onItemAction() {},
    sendMultiChatboxPrompt(who, text, yesLabel, yes) {
      assert.equal(who, player);
      assert.match(text, /Bonecrusher Necklace/);
      assert.equal(yesLabel, "Proceed with the combination.");
      yes();
    },
  });
  const event = { usedItemId: BONECRUSHER, usedWithItemId: HYDRA_TAIL, player, handled: false };
  prompt(event);
  assert.equal(event.handled, true);
  assert.equal(inv.get(BONECRUSHER), 0);
  assert.equal(inv.get(DRAGONBONE_NECKLACE), 0);
  assert.equal(inv.get(HYDRA_TAIL), 0);
  assert.equal(inv.get(BONECRUSHER_NECKLACE), 1);
  assert.equal(player.messages.at(-1), "You successfully combine the Hydra Tail, Dragonbone Necklace, and the Bonecrusher into the Bonecrusher Necklace.");
});
