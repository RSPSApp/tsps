// Run after `yarn build`: node --test tests/sailing-crates.test.cjs
// Fish crates: icing, packing by hand and into the hold, and emptying (docs/deep-sea-trawling.md).
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const {
  start, sailor, atShoal, prompts, BoatManager, PluginManager, World,
} = require("./helpers/trawling.cjs");
const { Item } = require("../dist/game/model/Item");
const { Bank } = require("../dist/game/model/container/impl/Bank");
const { RegionManager } = require("../dist/game/collision/RegionManager");
const cargo = require("../plugins/skills/sailing/Cargo.Sailing");
const storage = require("../plugins/skills/sailing/trawling/Storage.Trawling");
const { COUNT_META } = require("../plugins/skills/sailing/trawling/Crates.Trawling");
const { dockById } = require("../plugins/skills/sailing/SailingContent.Sailing");

const CAMPHOR_CRATE = 32364;
const EMPTY_CRATE = 32366;
const ICE_COOLER = 6696;
const RAW_BLUEFIN = 32341;
const BLUEFIN_CRATE = 32380;
const PART_CRATE = 32382;
const RAW_HALIBUT = 32333;
const HALIBUT_CRATE = 32377;

before(() => {
  start();
  RegionManager.init();
  const api = PluginManager.createApi("LeagueMode");
  require("../plugins/modes/league/Common.LeagueMode").init(api);
  require("../plugins/modes/league/NearBank.LeagueMode")(api);
  require("../plugins/objects/BankBooths.plugin").register(PluginManager.createApi("BankBooths"));
});

function carrying(...items) {
  const player = sailor();
  give(player, ...items);
  return player;
}

function give(player, ...items) {
  for (const [id, amount] of items) player.getInventory().addItem(new Item(id, amount));
}

const slotOf = (player, id) => player.getInventory().getItems().findIndex((item) => item?.getId() === id);
const amount = (player, id) => player.getInventory().getAmount(id);

function useOn(player, usedItemId, usedWithItemId) {
  const items = player.getInventory().getItems();
  const [usedItemSlot, usedWithItemSlot] = [slotOf(player, usedItemId), slotOf(player, usedWithItemId)];
  return PluginManager.emitItemOnItem({
    player, usedItemId, usedWithItemId, usedItemSlot, usedWithItemSlot,
    usedItem: items[usedItemSlot], usedWithItem: items[usedWithItemSlot], handled: false,
  });
}

function empty(player, itemId, slot = slotOf(player, itemId)) {
  const item = player.getInventory().getItems()[slot];
  return PluginManager.emitItemAction({ player, interfaceId: 149, item, itemId, slot, clickType: 1, option: "Empty", handled: false });
}

/** The captain's own boat moored at a dock, or as far out from it as asked. */
function mooredAt(dock, tilesOut = 0) {
  const at = atShoal("Sunset Bay", { phase: 1110 });
  const { mooring } = dockById(dock);
  [at.boat.fineX, at.boat.fineY] = [mooring.fineX - tilesOut * 128, mooring.fineY];
  BoatManager.tick();
  at.captain.chat.length = 0;
  return at;
}

test("ice coolers make up to ten empty crates at a use", () => {
  const player = carrying([ICE_COOLER, 16], [CAMPHOR_CRATE, 40]);
  assert.equal(useOn(player, ICE_COOLER, CAMPHOR_CRATE), true);
  assert.deepEqual([ICE_COOLER, CAMPHOR_CRATE, EMPTY_CRATE].map((id) => amount(player, id)), [6, 30, 10]);
  const line = "You pack some ice into the crates, making them suitable for holding deep sea fish.";
  assert.deepEqual([player.chat, player.spam], [[line], [line]], "a line that Game set to Filtered hides");
  useOn(player, CAMPHOR_CRATE, ICE_COOLER);
  assert.deepEqual([ICE_COOLER, CAMPHOR_CRATE, EMPTY_CRATE].map((id) => amount(player, id)), [0, 24, 16]);
});

test("icing without room for the empty crates uses up nothing", () => {
  const player = carrying([ICE_COOLER, 16], [CAMPHOR_CRATE, 40], [RAW_HALIBUT, 26]);
  useOn(player, ICE_COOLER, CAMPHOR_CRATE);
  assert.deepEqual([ICE_COOLER, CAMPHOR_CRATE, EMPTY_CRATE].map((id) => amount(player, id)), [16, 40, 0]);
  assert.deepEqual(player.chat, ["You don't have enough inventory space."]);
});

test("ten of a raw fish on the empty crates fill one, in the first slot they leave", () => {
  const player = carrying([EMPTY_CRATE, 2], [RAW_HALIBUT, 12]);
  assert.equal(useOn(player, RAW_HALIBUT, EMPTY_CRATE), true);
  assert.deepEqual([RAW_HALIBUT, EMPTY_CRATE, HALIBUT_CRATE].map((id) => amount(player, id)), [2, 1, 1]);
  assert.equal(slotOf(player, HALIBUT_CRATE), 1);
  assert.deepEqual(player.chat, ["You neatly pack the raw halibut into the ice filled crate."]);
  useOn(player, RAW_HALIBUT, EMPTY_CRATE);
  assert.deepEqual([RAW_HALIBUT, EMPTY_CRATE].map((id) => amount(player, id)), [2, 1], "fewer than ten fill none");
  assert.equal(player.chat.at(-1), "Deep sea fish can only be stored within the crate in sets of 10.");
  assert.deepEqual(player.spam, []);
});

test("fish sent to a hold with empty crates are packed by tens, the rest as they are", () => {
  const at = atShoal("Sunset Bay", { facilities: ["Rosewood cargo hold", ["Cotton trawling net", 1]], phase: 1110 });
  const { captain, owned, hotspots: [, net] } = at;
  try {
    cargo.store(owned, EMPTY_CRATE, 3);
    storage.add(captain, at.boat, RAW_BLUEFIN, 27);
    at.click(captain, net, "Collect-from");
    prompts.at(-1).choose("Send to the cargo hold.");
    assert.deepEqual([BLUEFIN_CRATE, RAW_BLUEFIN, EMPTY_CRATE].map((id) => cargo.countIn(owned, id)), [2, 7, 1]);
    assert.equal(storage.count(captain), 0);
    // The hold's last slot takes ten fish in a crate, and the crates' own slot ten more.
    storage.add(captain, at.boat, RAW_BLUEFIN, 30);
    owned.cargo.length = 0;
    cargo.store(owned, EMPTY_CRATE, 2);
    cargo.store(owned, RAW_HALIBUT, cargo.capacityOf(owned) - 2);
    at.click(captain, net, "Collect-from");
    prompts.at(-1).choose("Send to the cargo hold.");
    assert.deepEqual([BLUEFIN_CRATE, RAW_BLUEFIN, EMPTY_CRATE].map((id) => cargo.countIn(owned, id)), [2, 0, 0]);
    assert.equal(storage.count(captain), 10);
    // No slot for a full crate: the empty ones stay as they are.
    owned.cargo.length = 0;
    cargo.store(owned, EMPTY_CRATE, 2);
    cargo.store(owned, RAW_HALIBUT, cargo.capacityOf(owned) - 1);
    at.click(captain, net, "Collect-from");
    prompts.at(-1).choose("Send to the cargo hold.");
    assert.deepEqual([BLUEFIN_CRATE, EMPTY_CRATE, storage.count(captain)].map((one, i) => (i < 2 ? cargo.countIn(owned, one) : one)), [0, 2, 10]);
  } finally {
    at.leave();
  }
});

test("a crate is emptied on a deck moored by a bank and refused, and kept, out at sea", () => {
  const near = mooredAt("deepfin_point");
  const { captain } = near;
  try {
    give(captain, [BLUEFIN_CRATE, 1]);
    empty(captain, BLUEFIN_CRATE);
    assert.deepEqual(captain.chat, ["You empty the crate and receive 10 raw bluefin."]);
    assert.deepEqual([BLUEFIN_CRATE, RAW_BLUEFIN, CAMPHOR_CRATE].map((id) => amount(captain, id)), [0, 10, 1]);
  } finally {
    near.leave();
  }
  const out = mooredAt("deepfin_point", 20);
  try {
    give(out.captain, [BLUEFIN_CRATE, 1]);
    empty(out.captain, BLUEFIN_CRATE);
    assert.deepEqual(out.captain.chat, ["This crate can only be emptied at a bank."]);
    assert.equal(amount(out.captain, BLUEFIN_CRATE), 1);
  } finally {
    out.leave();
  }
});

test("near a bank is sixteen tiles from one", () => {
  // Deepfin Point's bank chest, from a deck west of it.
  const chest = { x: 1936, y: 2754 };
  const at = mooredAt("deepfin_point");
  const { captain, boat } = at;
  try {
    give(captain, [BLUEFIN_CRATE, 2]);
    const { mooring } = dockById("deepfin_point");
    boat.fineX = mooring.fineX;
    const here = BoatManager.rootLocation(captain);
    boat.fineY += (chest.y - here.getY()) * 128;
    const emptiedAt = (tiles) => {
      boat.fineX = mooring.fineX + (chest.x - tiles - here.getX()) * 128;
      World.processCycle++;
      empty(captain, BLUEFIN_CRATE);
      return captain.chat.at(-1);
    };
    assert.equal(emptiedAt(17), "This crate can only be emptied at a bank.");
    assert.equal(emptiedAt(16), "You empty the crate and receive 10 raw bluefin.");
  } finally {
    at.leave();
  }
});

test("a crate used on a bank chest or a banker is emptied into the pack (Jagex, 18 March 2026)", () => {
  // As far out as Empty is refused: the click has reached a bank, which nobody has to find near again.
  const at = mooredAt("deepfin_point", 20);
  const { captain } = at;
  try {
    const target = { player: captain, itemId: BLUEFIN_CRATE, handled: false };
    const definition = (name, actions) => ({ getName: () => name, getActions: () => actions, getInteractions: () => actions });
    give(captain, [BLUEFIN_CRATE, 2]);
    empty(captain, BLUEFIN_CRATE);
    assert.equal(captain.chat.at(-1), "This crate can only be emptied at a bank.");
    PluginManager.emitItemOnObject({ ...target, objectId: 58128, itemSlot: slotOf(captain, BLUEFIN_CRATE), location: { x: 1936, y: 2754, z: 0 },
      object: { getDefinition: () => definition("Bank chest", ["Use"]) } });
    assert.equal(captain.chat.at(-1), "You empty the crate and receive 10 raw bluefin.");
    World.processCycle++;
    PluginManager.emitItemOnNpc({ ...target, slot: slotOf(captain, BLUEFIN_CRATE), target: {}, item: captain.getInventory().getItems()[slotOf(captain, BLUEFIN_CRATE)], definition: definition("Banker", ["Bank"]) });
    assert.deepEqual([BLUEFIN_CRATE, RAW_BLUEFIN, CAMPHOR_CRATE].map((id) => amount(captain, id)), [0, 20, 2]);
  } finally {
    at.leave();
  }
});

test("what has no room stays in the crate, whose own slot takes the last fish", () => {
  const at = mooredAt("deepfin_point");
  const { captain } = at;
  try {
    give(captain, [CAMPHOR_CRATE, 5], [BLUEFIN_CRATE, 1], [RAW_HALIBUT, 22]);
    assert.equal(captain.getInventory().getFreeSlots(), 4);
    empty(captain, BLUEFIN_CRATE);
    assert.equal(captain.chat.at(-1), "You empty the crate and receive 4 raw bluefin.");
    const part = captain.getInventory().getItems()[1];
    assert.deepEqual([part.getId(), part.getMetaValue(COUNT_META)], [PART_CRATE, 6]);
    // The hold keeps no counts, so it does not take one.
    assert.equal(cargo.isStorable(PART_CRATE), false);
    assert.equal(cargo.isStorable(BLUEFIN_CRATE), true);

    // One a tick, and none of it without room.
    captain.getInventory().deleteNumber(RAW_BLUEFIN, 4);
    empty(captain, PART_CRATE);
    assert.equal(captain.getInventory().getItems()[1].getMetaValue(COUNT_META), 6);
    World.processCycle++;
    give(captain, [RAW_HALIBUT, 4]);
    empty(captain, PART_CRATE);
    assert.equal(captain.chat.at(-1), "You don't have enough inventory space.");

    captain.getInventory().deleteNumber(RAW_HALIBUT, 5);
    empty(captain, PART_CRATE);
    assert.equal(captain.chat.at(-1), "You empty the crate and receive 6 raw bluefin.");
    assert.deepEqual([PART_CRATE, RAW_BLUEFIN, CAMPHOR_CRATE].map((id) => amount(captain, id)), [0, 6, 6]);
    assert.equal(captain.getInventory().getItems()[1].getId(), RAW_BLUEFIN);
    assert.equal(captain.getInventory().getFreeSlots(), 0);
  } finally {
    at.leave();
  }
});

test("a full crate with nine free slots and no camphor crate gives nine and keeps one", () => {
  const at = mooredAt("deepfin_point");
  const { captain } = at;
  try {
    give(captain, [BLUEFIN_CRATE, 1], [RAW_HALIBUT, 18]);
    assert.equal(captain.getInventory().getFreeSlots(), 9);
    empty(captain, BLUEFIN_CRATE);
    assert.equal(captain.chat.at(-1), "You empty the crate and receive 9 raw bluefin.");
    assert.deepEqual([amount(captain, RAW_BLUEFIN), captain.getInventory().getItems()[0].getMetaValue(COUNT_META)], [9, 1]);
  } finally {
    at.leave();
  }
});

test("with the bank open the fish go into the bank and the camphor crate into the pack", (t) => {
  const player = carrying([BLUEFIN_CRATE, 1]);
  const banked = [];
  let room = 0;
  const bank = {
    getAddableAmount: (item) => Math.min(room, item.getAmount()), add: (item) => banked.push([item.getId(), item.getAmount()]), refreshItems() {},
    full: () => player.chat.push("Not enough space in bank."),
  };
  player.getBank = () => bank;
  player.isSearchingBank = () => false;
  player.getCurrentBankTab = () => 0;
  t.mock.method(Bank, "getTabForItem", () => 0);
  t.mock.method(Bank, "isOpen", () => true);
  const press = () => {
    const slot = player.getInventory().getItems().findIndex((item) => [BLUEFIN_CRATE, PART_CRATE].includes(item?.getId()));
    PluginManager.emitCustomEvent(Bank.INVENTORY_OP_EVENT, { player, item: player.getInventory().getItems()[slot], slot, op: 9, handled: false });
  };
  press();
  assert.deepEqual([banked, player.chat, amount(player, BLUEFIN_CRATE)], [[], ["Not enough space in bank."], 1]);
  room = 8;
  press();
  assert.deepEqual(banked, [[RAW_BLUEFIN, 8]]);
  assert.equal(player.chat.at(-1), "You empty 8 raw bluefin into the bank.");
  press();
  assert.deepEqual(banked.at(-1), [RAW_BLUEFIN, 2]);
  assert.deepEqual([BLUEFIN_CRATE, PART_CRATE, CAMPHOR_CRATE].map((id) => amount(player, id)), [0, 0, 1]);
});
