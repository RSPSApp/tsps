// Run after `yarn build`: node --test tests/shades-coffins-bag.test.cjs
//
// Coffins and the Flamtaer bag (Wiki: Broken/Bronze/Steel/Black/Silver/Gold coffin, Flamtaer bag;
// docs/storage-items.md) with the real cache and plugin hooks. Dampe's words come from the generated
// transcript; the hand-outs and the material store are exercised here.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { Item } = require("../dist/game/model/Item");
const { ItemIdentifiers: Items } = require("../dist/util/ItemIdentifiers");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { PlayerStatus } = require("../dist/game/model/PlayerStatus");
const { Bank } = require("../dist/game/model/container/impl/Bank");
const { MAX_STACK_AMOUNT } = require("../dist/game/model/container/StackType");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");

const StorageItems = require("../plugins/items/StorageItems.plugin");
const Storage = require("../plugins/items/storage/Common.StorageItems");
const Coffin = require("../plugins/items/storage/Coffin.StorageItems");
const FlamtaerBag = require("../plugins/items/storage/FlamtaerBag.StorageItems");

let COFFIN;
let BAG;
const BROKEN = Items.BROKEN_COFFIN;
const BRONZE = Items.BRONZE_COFFIN;
const STEEL = Items.STEEL_COFFIN;
const OPEN_BRONZE = Items.OPEN_BRONZE_COFFIN;
const BRONZE_LOCKS = Items.BRONZE_LOCKS;
const STEEL_LOCKS = Items.STEEL_LOCKS;
const BAG_ID = Items.FLAMTAER_BAG;
const TIMBER = Items.TIMBER_BEAM;
const BRICK = Items.LIMESTONE_BRICK;
const PASTE = Items.SWAMP_PASTE;
const PLANKS = Items.PLANK;
const SILVER = Items.SILVER_COFFIN;
const OPEN_SILVER = Items.OPEN_SILVER_COFFIN;
const SPADE = Items.SPADE;
let LOAR;
let PHRIN;

before(async () => {
  const { CachePipeline } = require("../dist/game/cache/CachePipeline");
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  LOAR = CacheDefinitions.getObjId("shade_bones1");
  PHRIN = CacheDefinitions.getObjId("shade_bones2");
  StorageItems.register(PluginManager.createApi("ShadesCoffinBagTest"));
  require("../plugins/items/StorageItemsMembers.plugin").register(PluginManager.createApi("ShadesCoffinBagMembersTest"));
  COFFIN = Storage.FAMILIES.get("coffin");
  BAG = Storage.FAMILIES.get("flamtaer-bag");
});

function createContainer(capacity, initial = [], isBank = false) {
  const items = initial;
  const container = {
    getItems: () => items,
    getValidItems: () => items.filter((item) => item.getId() > 0 && item.getAmount() > 0),
    getAmount: (id) => items.filter((item) => item.getId() === id).reduce((total, item) => total + item.getAmount(), 0),
    contains: (id) => items.some((item) => item.getId() === id && item.getAmount() > 0),
    getFreeSlots: () => capacity - container.getValidItems().length,
    isFull: () => container.getFreeSlots() === 0,
    getAddableAmount(item) {
      const requested = Math.max(0, Math.floor(item.getAmount()));
      if (item.getId() < 0 || !Number.isFinite(requested) || requested <= 0) return 0;
      if (isBank || item.getDefinition().isStackable()) {
        const stack = items.find((entry) => entry.getId() === item.getId()
          && JSON.stringify(entry.getMeta() ?? null) === JSON.stringify(item.getMeta() ?? null));
        if (stack) return Math.min(requested, Math.max(0, MAX_STACK_AMOUNT - stack.getAmount()));
        return container.getFreeSlots() > 0 ? Math.min(requested, MAX_STACK_AMOUNT) : 0;
      }
      return Math.min(requested, container.getFreeSlots());
    },
    add(item) {
      const amount = container.getAddableAmount(item);
      if (amount <= 0) return container;
      const stack = items.find((entry) => entry.getId() === item.getId()
        && JSON.stringify(entry.getMeta() ?? null) === JSON.stringify(item.getMeta() ?? null));
      if (stack && (isBank || item.getDefinition().isStackable())) stack.setAmount(stack.getAmount() + amount);
      else if (isBank || item.getDefinition().isStackable()) items.push(item.clone().setAmount(amount));
      else for (let i = 0; i < amount; i++) items.push(new Item(item.getId(), 1));
      return container;
    },
    addItem: (item) => container.add(item, true),
    adds: (id, amount) => container.add(new Item(id, amount), true),
    deleteNumber(id, amount) {
      let left = amount;
      for (const item of [...items]) {
        if (left <= 0 || item.getId() !== id) continue;
        const taken = Math.min(left, item.getAmount());
        item.setAmount(item.getAmount() - taken);
        left -= taken;
        if (item.getAmount() <= 0) items.splice(items.indexOf(item), 1);
      }
      return container;
    },
    delete: (id, amount) => container.deleteNumber(id, amount),
    isFullOf: () => false,
    full() { player.messages.push("inventory full"); },
    refreshItems: () => container,
  };
  return container;
}

let player;
function createPlayer(inventoryItems = []) {
  const inventory = createContainer(28, inventoryItems);
  const banks = Array.from({ length: Bank.TOTAL_BANK_TABS }, () => createContainer(800, [], true));
  const equipment = Array.from({ length: 14 }, () => new Item(-1, 0));
  const attributes = new Map();
  const varps = new Map();
  let interfaceId = -1;
  const sender = {
    getVarp: (id) => varps.get(id) ?? 0,
    sendVarbit() {}, sendConfig: () => sender, sendInventory: () => sender,
    sendInterfaceScript: () => sender, sendClientScript: () => sender,
    sendSound: () => sender, sendSubInterface: () => sender, sendInterfaceFlagsRange: () => sender,
  };
  const p = {
    messages: [],
    boxes: [],
    status: PlayerStatus.NONE,
    sendMessage: (message) => p.messages.push(String(message)),
    getInventory: () => inventory,
    getBank: (tab) => banks[tab],
    getCurrentBankTab: () => 0,
    isSearchingBank: () => false,
    getBankCustomQuantity: () => 1,
    getBankQuantityMode: () => 0,
    getStatus: () => p.status,
    getInterfaceId: () => interfaceId,
    setInterfaceId: (id) => { interfaceId = id; },
    getEquipment: () => ({
      getItems: () => equipment,
      get: (slot) => equipment[slot],
      setItem: (slot, held) => { equipment[slot] = held; },
      getValidItems: () => equipment.filter((item) => item.getId() > 0),
      refreshItems() {},
    }),
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getPacketSender: () => sender,
    getDialogueManager: () => ({ startDialogues: (builder) => p.boxes.push([...builder.getDialogues().values()][0].text) }),
  };
  player = p;
  return p;
}

function item(id, count = 1) {
  return Array.from({ length: count }, () => new Item(id, 1));
}

function option(p, held, name) {
  const slot = p.getInventory().getItems().indexOf(held);
  const index = CacheDefinitions.getItem(held.getId()).inventoryActions.indexOf(name);
  return PluginManager.emitItemAction({
    player: p, interfaceId: 149 << 16, item: held, itemId: held.getId(), slot, clickType: index + 1, option: name, handled: false,
  });
}

function familyTotal(p, family) {
  return Storage.total(p, family);
}

test("Dampe hands out a broken coffin once and then refuses", () => {
  const p = createPlayer();
  const npcId = CacheDefinitions.getNpcId("shades_coffin_keeper");
  const first = { player: p, kind: "message", npcId, text: "Dampe hands you a broken coffin.", handled: false };
  Coffin._test.dampeAction(first);
  assert.equal(p.getInventory().getAmount(BROKEN), 1);
  assert.deepEqual(first.box, { items: [BROKEN] });

  const second = { player: p, kind: "message", npcId, text: "Dampe hands you a broken coffin.", handled: false };
  Coffin._test.dampeAction(second);
  assert.equal(p.getInventory().getAmount(BROKEN), 1);

  assert.equal(Coffin._test.dampeCondition({ player: p, npcId, text: "If the player already has one:" }), true);
  assert.equal(Coffin._test.dampeCondition({ player: p, npcId, text: "If the player does not have one:" }), false);
  assert.equal(Coffin._test.dampeCondition({ player: p, npcId, text: "If the player has a broken coffin:" }), true);
});

test("Dampe's Locks option plays the hand-in transcript with the carried coffin and lock", () => {
  const p = createPlayer([new Item(BRONZE), new Item(BRONZE_LOCKS)]);
  const seen = [];
  PluginManager.createApi("DampeLocksTest").onCustomEvent("npc-dialogue:start", (request) => seen.push(request.variant));
  Coffin._test.dampeLocks({ player: p, target: null, npcId: CacheDefinitions.getNpcId("shades_coffin_keeper") });
  assert.deepEqual(seen, ["using-locks-on-dampe-with-a-broken-coffin"]);
  // One in the bank is none he can work on: he says so, and the talk doesn't end without a word.
  const banked = createPlayer([new Item(BRONZE_LOCKS)]);
  banked.getBank(0).add(new Item(BROKEN, 1), false);
  assert.equal(Coffin._test.ownsCoffin(banked), true);
  const npcId = CacheDefinitions.getNpcId("shades_coffin_keeper");
  Coffin._test.dampeLocks({ player: banked, target: null, npcId });
  assert.equal(seen.at(-1), "using-locks-on-dampe-without-a-broken-coffin");
  // Without a lock they don't say that they found one.
  Coffin._test.dampeLocks({ player: createPlayer(), target: null, npcId });
  assert.equal(seen.at(-1), "using-broken-coffin-on-dampe-without-locks");
  assert.equal(Coffin._test.dampeCondition({ player: banked, npcId, text: "If the player does not have a broken coffin:" }), true);
  assert.equal(Coffin._test.dampeCondition({ player: banked, npcId, text: "If the player has a broken coffin:" }), false);
});

test("fitting locks upgrades the coffin and keeps the store", () => {
  const p = createPlayer([new Item(BROKEN), new Item(BRONZE_LOCKS)]);
  Storage.setContents(p, COFFIN, [{ id: LOAR, amount: 2 }]);
  assert.equal(Coffin._test.fitLock(p), true);
  assert.equal(p.getInventory().getAmount(BRONZE), 1);
  assert.equal(p.getInventory().getAmount(BROKEN), 0);
  assert.equal(p.getInventory().getAmount(BRONZE_LOCKS), 0);
  assert.equal(Coffin._test.capacity(p), 3);
  assert.equal(Storage.total(p, COFFIN), 2);

  p.getInventory().add(new Item(STEEL_LOCKS));
  assert.equal(Coffin._test.fitLock(p), true);
  assert.equal(p.getInventory().getAmount(STEEL), 1);
  assert.equal(p.getInventory().getAmount(STEEL_LOCKS), 0);
  assert.equal(Coffin._test.capacity(p), 8);
  assert.equal(Storage.total(p, COFFIN), 2);

  const same = createPlayer([new Item(BRONZE), new Item(BRONZE_LOCKS)]);
  assert.equal(Coffin._test.fitLock(same), false, "a bronze coffin has bronze locks");
  assert.equal(same.getInventory().getAmount(BRONZE_LOCKS), 1);
  const again = createPlayer([new Item(STEEL), new Item(BRONZE_LOCKS)]);
  assert.equal(Coffin._test.fitLock(again), false);
  assert.equal(again.getInventory().getAmount(BRONZE_LOCKS), 1);
  assert.ok(again.messages.includes(Coffin.MESSAGE.BETTER_LOCK));

  // Refused, Dampe's talk ends: he attaches nothing.
  const handed = { player: again, kind: "message", npcId: CacheDefinitions.getNpcId("shades_coffin_keeper"), text: Coffin.MESSAGE.HANDED, handled: false };
  Coffin._test.dampeAction(handed);
  assert.deepEqual([handed.handled, handed.end], [true, true]);
  const better = { ...handed, player: createPlayer([new Item(BRONZE), new Item(STEEL_LOCKS)]), handled: false, end: undefined };
  Coffin._test.dampeAction(better);
  assert.deepEqual([better.handled, better.end], [false, undefined], "the hand-over is told");
});

test("Fill respects the tier, Empty returns the highest remains first, Check counts them", () => {
  const p = createPlayer([new Item(BRONZE), ...item(LOAR, 2), ...item(PHRIN, 3)]);
  const coffin = p.getInventory().getItems().find((held) => held.getId() === BRONZE);
  option(p, coffin, "Fill");
  assert.equal(familyTotal(p, COFFIN), 3);
  assert.equal(p.getInventory().getAmount(LOAR) + p.getInventory().getAmount(PHRIN), 2);

  Coffin._test.check({ player: p });
  assert.ok(p.messages.includes("Your coffin is currently holding 3 shade remains."));

  Storage.setContents(p, COFFIN, [{ id: LOAR, amount: 1 }, { id: PHRIN, amount: 1 }]);
  option(p, coffin, "Empty");
  assert.equal(familyTotal(p, COFFIN), 0);
  assert.equal(p.getInventory().getAmount(PHRIN) >= 1, true);
});

test("Configure's remove-lock returns the lock, breaks the coffin and loses the remains", () => {
  const p = createPlayer([new Item(BRONZE)]);
  Storage.setContents(p, COFFIN, [{ id: LOAR, amount: 2 }]);
  Coffin._test.removeLock(p);
  assert.equal(p.getInventory().getAmount(BROKEN), 1);
  assert.equal(p.getInventory().getAmount(BRONZE_LOCKS), 1);
  assert.equal(familyTotal(p, COFFIN), 0);
  assert.ok(p.messages.includes(Coffin.MESSAGE.REMOVED));
});

test("removing a worn coffin's lock reserves a slot for both outputs", () => {
  const worn = (p) => {
    p.getEquipment().getItems()[0] = new Item(BRONZE);
    Storage.setContents(p, COFFIN, [{ id: LOAR, amount: 2 }]);
  };

  const full = createPlayer(item(526, 28)); worn(full);
  Coffin._test.removeLock(full);
  assert.ok(full.messages.includes(Coffin.MESSAGE.NO_ROOM));
  assert.equal(full.getEquipment().getItems()[0].getId(), BRONZE);
  assert.equal(familyTotal(full, COFFIN), 2);

  const oneSlot = createPlayer(item(526, 27)); worn(oneSlot);
  Coffin._test.removeLock(oneSlot);
  assert.equal(oneSlot.getEquipment().getItems()[0].getId(), BRONZE);
  assert.equal(oneSlot.getInventory().getAmount(BRONZE_LOCKS), 0);
  assert.equal(oneSlot.getInventory().getAmount(BROKEN), 0);
  assert.equal(familyTotal(oneSlot, COFFIN), 2);
  assert.ok(oneSlot.messages.includes(Coffin.MESSAGE.NO_ROOM));

  const twoSlots = createPlayer(item(526, 26)); worn(twoSlots);
  Coffin._test.removeLock(twoSlots);
  assert.equal(twoSlots.getEquipment().getValidItems().some((held) => held.getId() === BRONZE), false);
  assert.equal(twoSlots.getInventory().getAmount(BROKEN), 1);
  assert.equal(twoSlots.getInventory().getAmount(BRONZE_LOCKS), 1);
  assert.equal(familyTotal(twoSlots, COFFIN), 0);
  assert.ok(twoSlots.messages.includes(Coffin.MESSAGE.REMOVED));
});

test("the open coffin is the fill state of the same store", () => {
  const p = createPlayer([new Item(BRONZE)]);
  Storage.toggle(p, COFFIN, p.getInventory().getItems()[0]);
  assert.equal(p.getInventory().getAmount(OPEN_BRONZE), 1);
  assert.equal(p.getInventory().getAmount(BRONZE), 0);
  assert.equal(Storage.hasOpen(p, COFFIN), true);
});

test("the Flamtaer bag stores the three materials up to the Wiki's caps", () => {
  const p = createPlayer([new Item(BAG_ID), ...item(TIMBER, 61), ...item(BRICK, 2), ...item(PASTE, 501), new Item(PLANKS)]);
  const bag = p.getInventory().getItems().find((held) => held.getId() === BAG_ID);
  option(p, bag, "Fill");
  assert.equal(Storage.amountOf(p, BAG, TIMBER), 60);
  assert.equal(Storage.amountOf(p, BAG, BRICK), 2);
  assert.equal(Storage.amountOf(p, BAG, PASTE), 500);
  assert.equal(p.getInventory().getAmount(TIMBER), 1);
  assert.equal(p.getInventory().getAmount(PASTE), 1);
  assert.equal(p.getInventory().getAmount(PLANKS), 1);

  option(p, bag, "Check");
  assert.ok(p.messages.some((line) => line.includes("Timber beams: 60")));
});

test("a carried bag's materials answer the temple's storage:amount / storage:take", () => {
  const p = createPlayer([new Item(BAG_ID)]);
  Storage.setContents(p, BAG, [{ id: BRICK, amount: 2 }, { id: TIMBER, amount: 1 }, { id: PASTE, amount: 10 }]);
  const amount = { player: p, itemId: BRICK, amount: p.getInventory().getAmount(BRICK) };
  PluginManager.emitCustomEvent("storage:amount", amount);
  assert.equal(amount.amount, 2);
  const take = { player: p, itemId: PASTE, amount: 5, taken: 0 };
  PluginManager.emitCustomEvent("storage:take", take);
  assert.equal(take.taken, 5);
  assert.equal(Storage.amountOf(p, BAG, PASTE), 5);
});

test("the Flamtaer bag's store is lost with a carried bag on death, not a banked one", () => {
  const p = createPlayer([new Item(BAG_ID)]);
  Storage.setContents(p, BAG, [{ id: BRICK, amount: 3 }]);
  PluginManager.emitPlayerDeathDrops({ player: p, layout: { inventory: [BAG_ID], equipment: [] }, items: [], untradeables: [] });
  assert.equal(Storage.total(p, BAG), 0);

  Storage.setContents(p, BAG, [{ id: BRICK, amount: 3 }]);
  PluginManager.emitPlayerDeathDrops({ player: p, layout: { inventory: [], equipment: [] }, items: [], untradeables: [] });
  assert.equal(Storage.total(p, BAG), 3);
});

test("the plank refusal is the Wiki's line", () => {
  const p = createPlayer([new Item(BAG_ID), new Item(PLANKS)]);
  const bag = p.getInventory().getItems().find((held) => held.getId() === BAG_ID);
  option(p, bag, "Fill");
  assert.ok(p.messages.includes(FlamtaerBag.MESSAGE.PLANKS));
});

/** The bank panel's op 9 on a coffin in the pack: the bankside panel's item child, with the bank open. */
function bankPanel(p, held, buttonNum = 9, itemId = held.getId()) {
  p.status = PlayerStatus.BANKING;
  p.setInterfaceId(Bank.MAIN_INTERFACE_ID);
  return Bank.handleWidgetAction(p, {
    groupId: Bank.SIDE_INTERFACE_ID,
    childId: Bank.SIDE_ITEMS_CHILD,
    slot: p.getInventory().getItems().indexOf(held),
    itemId,
    buttonNum,
    option: buttonNum === 9 ? "Empty" : undefined,
  });
}

test("the bank panel's Empty deposits every shade remain and leaves the coffin carried", () => {
  // Wiki: Update:Deadman: Annihilation Drops This Friday! (28 January 2026): the bank's Empty
  // option deposits all shade remains into the bank; a coffin's bank op is not Wear.
  for (const id of [SILVER, OPEN_SILVER]) {
    const p = createPlayer([new Item(id)]);
    const coffin = p.getInventory().getItems().find((held) => held.getId() === id);
    Storage.setContents(p, COFFIN, [{ id: LOAR, amount: 2 }, { id: PHRIN, amount: 2 }]);
    assert.equal(bankPanel(p, coffin), true);
    assert.equal(p.getBank(0).getAmount(LOAR), 2);
    assert.equal(p.getBank(0).getAmount(PHRIN), 2);
    assert.equal(familyTotal(p, COFFIN), 0);
    assert.equal(p.getInventory().getItems().includes(coffin), true);
    assert.equal(p.getEquipment().getValidItems().length, 0);
  }
});

test("a bank that can only take one remain deposits as many as fit and keeps the rest", () => {
  const p = createPlayer([new Item(SILVER)]);
  const coffin = p.getInventory().getItems().find((held) => held.getId() === SILVER);
  // The fake bank stacks by id; a real one keeps non-stackables one to a slot, so borrow a
  // one-slot container of the same shape (it caps a plain item at its free slots).
  const oneSlot = createContainer(1, [], false);
  const bank = p.getBank;
  p.getBank = (tab) => (tab === 0 ? oneSlot : bank(tab));
  Storage.setContents(p, COFFIN, [{ id: LOAR, amount: 4 }]);
  bankPanel(p, coffin);
  assert.equal(oneSlot.getAmount(LOAR), 1);
  assert.equal(Storage.amountOf(p, COFFIN, LOAR), 3);
  assert.equal(p.getInventory().getItems().includes(coffin), true);
});

test("a full bank keeps every remain in the coffin", () => {
  const p = createPlayer([new Item(SILVER)]);
  const coffin = p.getInventory().getItems().find((held) => held.getId() === SILVER);
  // Every tab full, or the deposit spills into the next tab that has room.
  const full = createContainer(0, [], false);
  p.getBank = () => full;
  Storage.setContents(p, COFFIN, [{ id: LOAR, amount: 4 }]);
  assert.equal(bankPanel(p, coffin), true);
  assert.equal(Storage.amountOf(p, COFFIN, LOAR), 4);
  assert.equal(p.getInventory().getItems().includes(coffin), true);
});

test("a closed bank, a stale item id and another bank op leave the remains alone", () => {
  const closed = createPlayer([new Item(SILVER)]);
  const held = closed.getInventory().getItems()[0];
  Storage.setContents(closed, COFFIN, [{ id: LOAR, amount: 2 }]);
  closed.status = PlayerStatus.NONE;
  closed.setInterfaceId(-1);
  Bank.handleWidgetAction(closed, {
    groupId: Bank.SIDE_INTERFACE_ID, childId: Bank.SIDE_ITEMS_CHILD, slot: 0, itemId: SILVER, buttonNum: 9, option: "Empty",
  });
  assert.equal(familyTotal(closed, COFFIN), 2);

  const stale = createPlayer([new Item(SILVER)]);
  const staleHeld = stale.getInventory().getItems()[0];
  Storage.setContents(stale, COFFIN, [{ id: LOAR, amount: 2 }]);
  bankPanel(stale, staleHeld, 9, SPADE);
  assert.equal(familyTotal(stale, COFFIN), 2);

  const other = createPlayer([new Item(SILVER)]);
  const otherHeld = other.getInventory().getItems()[0];
  Storage.setContents(other, COFFIN, [{ id: LOAR, amount: 2 }]);
  bankPanel(other, otherHeld, 10);
  assert.equal(familyTotal(other, COFFIN), 2);
  assert.equal(other.getEquipment().getValidItems().length, 0);
  assert.equal(other.getInventory().getItems().includes(otherHeld), true);
});
