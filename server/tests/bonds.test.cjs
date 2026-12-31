// Run after `yarn build`: node --test tests/bonds.test.cjs
const assert = require("node:assert/strict");
const { test } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { ItemDefinition } = require("../dist/game/definition/ItemDefinition");
const { Item } = require("../dist/game/model/Item");
const { Bank } = require("../dist/game/model/container/impl/Bank");

const TRADEABLE_BOND = 13190;
const UNTRADEABLE_BOND = 13192;
const COINS = 995;
const LOBSTER = 379;
const CONVERT_FEE = 200000;

// The live cache gives the tradeable bond its 2,000,000 gp guide price; stub
// the few definitions this test needs so it runs without the cache.
const DEFINITIONS = {
  [TRADEABLE_BOND]: { value: 2000000 },
  [UNTRADEABLE_BOND]: { value: 1 },
  [COINS]: { value: 1 },
  [LOBSTER]: { value: 150 },
};
const MARKET_VALUES = new Map();
ItemDefinition.forId = (id) => ({
  getValue: () => DEFINITIONS[id]?.value ?? 0,
  getGrandExchangeValue: () => MARKET_VALUES.get(id) || DEFINITIONS[id]?.value || 0,
  isNoted: () => false,
  unNote: () => id,
});

function makeContainer(capacity) {
  const items = Array.from({ length: capacity }, () => new Item(-1, 0));
  return {
    items,
    capacity: () => capacity,
    getItems: () => items,
    setItem(slot, item) {
      items[slot] = item;
      return this;
    },
    refreshItems() {
      return this;
    },
    getAmount(id) {
      return items.reduce((total, item) => total + (item.getId() === id ? item.getAmount() : 0), 0);
    },
    contains(id) {
      return this.getAmount(id) > 0;
    },
    getFreeSlots() {
      return items.filter((item) => item.getId() <= 0).length;
    },
    deleteAtSlot(slot) {
      items[slot] = new Item(-1, 0);
      return this;
    },
    deleteNumber(id, amount) {
      let left = amount;
      for (const item of items) {
        if (left <= 0) break;
        if (item.getId() !== id) continue;
        const take = Math.min(left, item.getAmount());
        item.setAmount(item.getAmount() - take);
        if (item.getAmount() <= 0) item.setId(-1);
        left -= take;
      }
      return this;
    },
    add(id, amount) {
      const slot = items.findIndex((item) => item.getId() <= 0);
      if (slot >= 0) items[slot] = new Item(id, amount);
      return this;
    },
    adds(id, amount) {
      // Bonds take a slot each; everything else here stacks.
      if (id !== TRADEABLE_BOND && id !== UNTRADEABLE_BOND) return this.add(id, amount);
      for (let i = 0; i < amount; i++) this.add(id, 1);
      return this;
    },
    getAddableAmount: (item) => Math.min(item.getAmount(), items.filter((held) => held.getId() <= 0).length),
  };
}

function makePlayer(name) {
  const inventory = makeContainer(28);
  const bank = makeContainer(100);
  return {
    mounts: new Map(),
    getMovementQueue: () => ({ isMovementBlocked: () => false, getBlockMovementGeneration: () => 0 }),
    getTeleportStarts: () => 0, getTeleportSerial: () => 0,
    getForceMovementGeneration: () => 0,
    messages: [],
    attributes: new Map(),
    getUsername: () => name, getDisplayName: () => name,
    sendMessage(message) {
      this.messages.push(message);
    },
    getInventory: () => inventory,
    getBank: () => bank,
    getCurrentBankTab: () => 0,
    sent: [],
    interfaceId: -1,
    getInterfaceId() {
      return this.interfaceId;
    },
    setInterfaceId(interfaceId) {
      this.interfaceId = interfaceId;
    },
    getPacketSender() {
      const record = (kind) => (...args) => {
        this.sent.push([kind, ...args]);
        if (kind === "interface") {
          this.interfaceId = args[0];
          this.mounts.set(uid(161, 16), { groupId: args[0] });
        }
        if (kind === "sub") this.mounts.set(args[0], { groupId: args[1] });
        return sender;
      };
      const sender = {
        isBusyModal: () => false,
        getBusyWrites: () => 0,
        getSubInterfaceAt: target => this.mounts.get(target),
        sendConfig: record("config"),
        sendVarbit: record("varbit"),
        sendInventory: record("inventory"),
        sendInterface: record("interface"),
        sendSubInterface: record("sub"),
        closeInterface: record("close"),
        sendEnterAmountPrompt: record("prompt"),
      };
      return sender;
    },
    setEnteredAmountAction(action) {
      this.amountAction = action;
    },
    getAttribute(key) {
      return this.attributes.get(key);
    },
    setAttribute(key, value) {
      this.attributes.set(key, value);
    },
  };
}

function mockApi() {
  const handlers = {
    itemActions: new Map(),
    dropPolicy: [],
    keepOnDeath: [],
    itemOnPlayer: [],
    tradeCompleted: [],
    custom: new Map(),
    prompts: [],
    persisted: [],
    buttons: new Map(),
  };
  const api = {
    core: { Item, Bank, ItemDefinition, MultiChatboxPrompt: {
      showPrompt: (_, player, title, pairs) => api.sendMultiChatboxPrompt(player, title, ...pairs),
    } },
    onServerShutdown: handler => { handlers.shutdown = handler; },
    onInterfaceActionButton: (ids, handler) => {
      for (const id of [].concat(ids)) handlers.buttons.set(id, handler);
    },
    persistAttribute: (key) => handlers.persisted.push(key),
    onItemAction: (name, actions) => handlers.itemActions.set(name, actions),
    onItemDropPolicy: (handler) => handlers.dropPolicy.push(handler),
    onShouldKeepItemOnDeath: (handler) => handlers.keepOnDeath.push(handler),
    onItemOnPlayer: (handler) => handlers.itemOnPlayer.push(handler),
    onTradeCompleted: (handler) => handlers.tradeCompleted.push(handler),
    onCustomEvent: (name, handler) => {
      const list = handlers.custom.get(name) ?? [];
      list.push(handler);
      handlers.custom.set(name, list);
    },
    sendMultiChatboxPrompt: (player, title, ...pairs) => {
      handlers.prompts.push({ player, title, pairs });
      return true;
    },
    emitCustomEvent: (name, event) => {
      for (const handler of handlers.custom.get(name) ?? []) handler(event);
    },
  };
  return { api, handlers };
}

function registerBonds() {
  const { api, handlers } = mockApi();
  delete require.cache[require.resolve("../plugins/items/Bonds.plugin")];
  require("../plugins/items/Bonds.plugin").register(api);
  return handlers;
}

test("Bonds plugin registers its hooks and persists the membership expiry", () => {
  const handlers = registerBonds();
  assert.deepEqual(handlers.persisted, ["bond-membership-expiry", "bonds:pouch-tradeable", "bonds:pouch-untradeable"]);
  assert.ok(handlers.itemActions.has("Old school bond"));
  assert.ok(handlers.itemActions.has("Old school bond (untradeable)"));
  assert.equal(handlers.tradeCompleted.length, 1);
});

test('native Account Bond Pouch buttons already reach the pouch and its stored bonds', t => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { InterfaceActionClickOpcode } = require('../dist/net/packet/impl/InterfaceActionClickOpcode');
  const hookCount = PluginManager.interfaceActionClickHooks.length;
  t.after(() => PluginManager.interfaceActionClickHooks.splice(hookCount));
  const { api } = mockApi();
  api.onInterfaceActionButton = PluginManager.createApi('BondsAccountRouteTest').onInterfaceActionButton;
  require('../plugins/items/Bonds.plugin').register(api);
  const player = makePlayer('alice');
  player.getHitpoints = () => 10;
  player.isTeleportingReturn = () => false;
  player.setAttribute('bonds:pouch-tradeable', 3);
  const press = (group, child) => InterfaceActionClickOpcode.handle(player, uid(group, child), 1,
    { groupId: group, childId: child, opId: 1, slot: -1 });
  assert.equal(press(109, 37), true);
  assert.equal(player.getInterfaceId(), 861);
  assert.equal(press(861, 8), true);
  assert.equal(player.getInterfaceId(), 863);
  assert.ok(player.sent.some(([kind, id, size, items]) => kind === 'inventory' &&
    items.some(item => item?.id === TRADEABLE_BOND && item.amount === 3)));
});

test("the Settings tab's Open Bond Pouch reaches bond_main through the native click route", t => {
  const { PluginManager } = require("../dist/plugins/PluginManager");
  const { InterfaceActionClickOpcode } = require("../dist/net/packet/impl/InterfaceActionClickOpcode");
  const hookCount = PluginManager.interfaceActionClickHooks.length;
  t.after(() => PluginManager.interfaceActionClickHooks.splice(hookCount));
  const { api } = mockApi();
  api.onInterfaceActionButton = PluginManager.createApi("BondsSettingsRouteTest").onInterfaceActionButton;
  require("../plugins/items/Bonds.plugin").register(api);
  const player = makePlayer("alice");
  player.getHitpoints = () => 10;
  player.isTeleportingReturn = () => false;
  // settings_side:bondoptions (116:33), "Open Bond Pouch"
  assert.equal(InterfaceActionClickOpcode.handle(player, uid(116, 33), 1,
    { groupId: 116, childId: 33, opId: 1, slot: -1 }), true);
  assert.equal(player.getInterfaceId(), 861);
});

test("a locked Bank PIN asks first, under the bond feature, then Open Bond Pouch opens bond_main", () => {
  const handlers = registerBonds();
  const guarded = [];
  handlers.custom.set("bank-pin:guard", [(request) => { request.locked = true; guarded.push(request); }]);
  const player = makePlayer("alice");
  assert.equal(handlers.buttons.get(uid(116, 33))({ player, buttonId: uid(116, 33) }), true);
  assert.equal(guarded.length, 1);
  assert.equal(guarded[0].feature, "bond");
  assert.equal(guarded[0].player, player);
  assert.ok(!player.sent.some(([kind]) => kind === "interface"), "bond_main waits for the PIN");
  guarded[0].resume();
  assert.equal(player.getInterfaceId(), 861);
});

test("a traded bond arrives untradeable, and only the traded amount converts", () => {
  const handlers = registerBonds();
  const player = makePlayer("alice");
  player.getInventory().adds(TRADEABLE_BOND, 1);
  const received = new Item(TRADEABLE_BOND, 1);
  player.getInventory().adds(TRADEABLE_BOND, received.getAmount());

  handlers.tradeCompleted[0]({
    player,
    partner: makePlayer("bob"),
    received: [received],
    given: [],
  });

  assert.equal(player.getInventory().getAmount(TRADEABLE_BOND), 1, "the pre-owned bond stays tradeable");
  assert.equal(player.getInventory().getAmount(UNTRADEABLE_BOND), 1);
});

test("a donated bond arrives untradeable; untradeable bonds cannot be donated", () => {
  const handlers = registerBonds();
  const giver = makePlayer("alice");
  const target = makePlayer("bob");
  const bond = new Item(TRADEABLE_BOND, 1);
  giver.getInventory().setItem(0, bond);

  const event = { player: giver, target, item: bond, slot: 0, handled: false };
  handlers.itemOnPlayer[0](event);

  assert.equal(event.handled, true);
  assert.equal(giver.getInventory().getAmount(TRADEABLE_BOND), 0);
  assert.equal(target.getInventory().getAmount(UNTRADEABLE_BOND), 1);

  const kept = new Item(UNTRADEABLE_BOND, 1);
  target.getInventory().setItem(0, kept);
  const refused = { player: target, target: giver, item: kept, slot: 0, handled: false };
  handlers.itemOnPlayer[0](refused);

  assert.equal(refused.handled, true, "answered, so core adds no line");
  assert.equal(target.getInventory().getAmount(UNTRADEABLE_BOND), 1);
  assert.ok(target.messages.some((message) => message.includes("cannot donate an untradeable bond")));
});

test("a donated bond comes out of the giver's inventory", () => {
  const handlers = registerBonds();
  const giver = makePlayer("alice");
  const target = makePlayer("bob");
  const donate = () => {
    const slot = giver.getInventory().items.findIndex(item => item.getId() === TRADEABLE_BOND);
    const event = { player: giver, target, item: giver.getInventory().items[slot] ?? new Item(TRADEABLE_BOND), slot, handled: false };
    handlers.itemOnPlayer[0](event);
    return event.handled;
  };
  const bonds = () => [giver.getInventory().getAmount(TRADEABLE_BOND), target.getInventory().getAmount(UNTRADEABLE_BOND)];

  giver.getInventory().adds(TRADEABLE_BOND, 2);
  assert.equal(donate(), true);
  assert.deepEqual(bonds(), [1, 1]);
  assert.equal(donate(), true);
  assert.deepEqual(bonds(), [0, 2]);
  donate();
  assert.deepEqual(bonds(), [0, 2], "none left to give");
});

test("converting an untradeable bond costs 10% of the tradeable guide price", () => {
  const handlers = registerBonds();
  const convert = handlers.itemActions.get("Old school bond (untradeable)").Convert;
  const player = makePlayer("alice");
  player.getInventory().adds(COINS, CONVERT_FEE);
  const bond = new Item(UNTRADEABLE_BOND, 1);
  player.getInventory().setItem(1, bond);

  convert({ player, item: bond, slot: 1, itemId: UNTRADEABLE_BOND, handled: false });

  assert.equal(player.getInventory().getAmount(COINS), 0);
  assert.equal(player.getInventory().getAmount(TRADEABLE_BOND), 1);
  assert.equal(player.getInventory().getAmount(UNTRADEABLE_BOND), 0);
});

test("converting without enough coins refuses and keeps the untradeable bond", () => {
  const handlers = registerBonds();
  const convert = handlers.itemActions.get("Old school bond (untradeable)").Convert;
  const player = makePlayer("alice");
  player.getInventory().adds(COINS, CONVERT_FEE - 1);
  const bond = new Item(UNTRADEABLE_BOND, 1);
  player.getInventory().setItem(1, bond);

  convert({ player, item: bond, slot: 1, itemId: UNTRADEABLE_BOND, handled: false });

  assert.equal(player.getInventory().getAmount(COINS), CONVERT_FEE - 1);
  assert.equal(player.getInventory().getAmount(UNTRADEABLE_BOND), 1);
  assert.ok(player.messages.some((message) => message.includes("You need 200,000 coins")));
});

test("a market quote replaces the cache guide value for the conversion fee", () => {
  MARKET_VALUES.set(TRADEABLE_BOND, 1000000);
  try {
    const handlers = registerBonds();
    const convert = handlers.itemActions.get("Old school bond (untradeable)").Convert;
    const player = makePlayer("alice");
    player.getInventory().adds(COINS, 100000);
    const bond = new Item(UNTRADEABLE_BOND, 1);
    player.getInventory().setItem(1, bond);

    convert({ player, item: bond, slot: 1, itemId: UNTRADEABLE_BOND, handled: false });

    assert.equal(player.getInventory().getAmount(COINS), 0);
    assert.equal(player.getInventory().getAmount(TRADEABLE_BOND), 1);
  } finally {
    MARKET_VALUES.delete(TRADEABLE_BOND);
  }
});

test("redeeming two bonds grants the 29-day package and consumes both", () => {
  const handlers = registerBonds();
  const redeem = handlers.itemActions.get("Old school bond").Redeem;
  const player = makePlayer("alice");
  player.getInventory().adds(TRADEABLE_BOND, 1);
  player.getInventory().adds(UNTRADEABLE_BOND, 1);

  redeem({ player, item: player.getInventory().items[0], slot: 0, itemId: TRADEABLE_BOND, handled: false });

  const prompt = handlers.prompts.at(-1);
  assert.equal(prompt.player, player);
  const index = prompt.pairs.indexOf("29 days (2 bonds)");
  assert.ok(index >= 0, "the 2-bond package is offered");
  prompt.pairs[index + 1]();

  assert.equal(player.getInventory().getAmount(TRADEABLE_BOND), 0);
  assert.equal(player.getInventory().getAmount(UNTRADEABLE_BOND), 0);
  const remainingDays = (player.getAttribute("bond-membership-expiry") - Date.now()) / (24 * 60 * 60 * 1000);
  assert.ok(remainingDays > 28.9 && remainingDays <= 29);
});

test("bonds cannot be dropped and are always kept on death", () => {
  const handlers = registerBonds();
  const player = makePlayer("alice");
  const drop = {
    player,
    itemId: TRADEABLE_BOND,
    item: new Item(TRADEABLE_BOND, 1),
    slot: 0,
    interfaceId: 3214,
    dropToGround: true,
    handled: false,
  };
  handlers.dropPolicy[0](drop);

  assert.equal(drop.handled, true);
  assert.ok(player.messages.some((message) => message.includes("cannot be dropped or destroyed")));

  const bond = { player, item: new Item(UNTRADEABLE_BOND, 1), keep: null };
  handlers.keepOnDeath[0](bond);
  assert.equal(bond.keep, true);
  const lobster = { player, item: new Item(LOBSTER, 1), keep: null };
  handlers.keepOnDeath[0](lobster);
  assert.equal(lobster.keep, null);
});

test("confirming destroy re-checks the drop policy and refuses an untradeable bond", () => {
  const handlers = registerBonds();

  let destroyPolicy;
  let yesHandler;
  const destroyEvents = [];
  const emitItemDropPolicy = (event) => {
    for (const hook of [destroyPolicy, ...handlers.dropPolicy]) hook(event);
    return event.handled === true;
  };
  delete require.cache[require.resolve("../plugins/interface/DestroyItem.plugin")];
  require("../plugins/interface/DestroyItem.plugin").register({
    core: { PluginManager: { emitItemDropPolicy } },
    onCustomEvent() {},
    emitCustomEvent: (name) => destroyEvents.push(name),
    onItemDropPolicy: (handler) => {
      destroyPolicy = handler;
    },
    onInterfaceActionButton: (_button, handler) => {
      yesHandler = handler;
    },
  });

  const player = makePlayer("alice");
  const inventory = player.getInventory();
  const item = new Item(UNTRADEABLE_BOND, 1);
  item.isDropable = () => false;
  item.getDefinition = () => ({ getName: () => "Old school bond (untradeable)" });
  inventory.setItem(0, item);
  let deleted = 0;
  inventory.deleteAtSlot = () => {
    deleted++;
  };
  const sender = {
    isChatboxInterface: () => true,
    sendChatboxInterface() {
      return this;
    },
    sendClientScript() {
      return this;
    },
    sendInterfaceRemoval() {},
  };
  player.getPacketSender = () => sender;

  const drop = {
    player,
    item,
    itemId: UNTRADEABLE_BOND,
    slot: 0,
    interfaceId: 3214,
    dropToGround: true,
    handled: false,
  };
  assert.equal(emitItemDropPolicy(drop), true, "dropping opens the destroy confirmation");

  yesHandler({ player, action: 1 });
  assert.equal(deleted, 0, "the confirmed destroy must not delete the bond");
  assert.deepEqual(destroyEvents, ["destroy-item:prompt"], "the prompt opens but no destruction event is emitted");
  assert.ok(player.messages.some((message) => message.includes("cannot be dropped or destroyed")));
});

test("the Grand Exchange refuses untradeable bond sales and delivers bought bonds untradeable", () => {
  const handlers = registerBonds();
  const player = makePlayer("alice");
  const confirmHandlers = handlers.custom.get("ge:offer-confirmed");
  const collectedHandlers = handlers.custom.get("ge:offer-collected");

  const sale = { player, itemId: UNTRADEABLE_BOND, sell: true, accepted: true };
  confirmHandlers[0](sale);
  assert.equal(sale.accepted, false);
  assert.ok(player.messages.some((message) => message.includes("cannot sell an untradeable bond")));

  const tradeableSale = { player, itemId: TRADEABLE_BOND, sell: true, accepted: true };
  confirmHandlers[0](tradeableSale);
  assert.equal(tradeableSale.accepted, true);

  const inventory = player.getInventory();
  inventory.adds(TRADEABLE_BOND, 1);
  collectedHandlers[0]({
    player,
    itemId: TRADEABLE_BOND,
    amount: 1,
    destination: "inventory",
    container: inventory,
  });

  assert.equal(inventory.getAmount(TRADEABLE_BOND), 0);
  assert.equal(inventory.getAmount(UNTRADEABLE_BOND), 1);
});

const uid = (group, child) => (group << 16) | child;
const POUCH_FULL = "Your bonds pouch is full. Please empty it before buying more.";

test("the pouch deposits and withdraws, shows its counts and stops at 100 bonds", () => {
  const handlers = registerBonds();
  const player = makePlayer("alice");
  const press = (button) => handlers.buttons.get(uid(863, button))({ player, buttonId: uid(863, button) });
  const pouch = (id) => player.getAttribute(id === TRADEABLE_BOND ? "bonds:pouch-tradeable" : "bonds:pouch-untradeable") || 0;

  handlers.buttons.get(uid(109, 37))({ player, buttonId: uid(109, 37) });
  assert.deepEqual(player.sent.find(([kind]) => kind === "interface"), ["interface", 861]);
  handlers.buttons.get(uid(861, 8))({ player, buttonId: uid(861, 8) });
  assert.deepEqual(player.sent.filter(([kind]) => kind === "interface").at(-1), ["interface", 863]);

  for (let i = 0; i < 6; i++) player.getInventory().add(TRADEABLE_BOND, 1);
  press(12); // Move to Pouch, quantity 1
  assert.equal(pouch(TRADEABLE_BOND), 1);
  press(18); // quantity 5
  press(12);
  assert.equal(pouch(TRADEABLE_BOND), 6);
  assert.equal(player.getInventory().getAmount(TRADEABLE_BOND), 0);
  const counts = player.sent.filter(([kind, id]) => kind === "config" && id === 261).at(-1);
  assert.equal(counts[2], 6, "varp 261 totals inventory, bank and pouch");

  press(20); // All
  press(11); // Move to Inventory
  assert.equal(pouch(TRADEABLE_BOND), 0);
  assert.equal(player.getInventory().getAmount(TRADEABLE_BOND), 6);

  player.setInterfaceId(863);
  press(19); // X
  press(12);
  player.amountAction.execute(2);
  assert.equal(pouch(TRADEABLE_BOND), 2);

  player.attributes.set("bonds:pouch-untradeable", 97);
  press(20);
  press(12); // All: only one more fits
  assert.equal(pouch(TRADEABLE_BOND), 3);
  press(12);
  assert.ok(player.messages.includes(POUCH_FULL));
});

test("Deposit puts a bond in the pouch and Convert pays from the pouch dialog's count", () => {
  const handlers = registerBonds();
  const player = makePlayer("alice");
  const bond = new Item(UNTRADEABLE_BOND, 1);
  player.getInventory().setItem(0, bond);
  player.getInventory().add(UNTRADEABLE_BOND, 1);
  handlers.itemActions.get("Old school bond (untradeable)").Deposit({ player, item: bond, slot: 0 });
  assert.equal(player.getAttribute("bonds:pouch-untradeable"), 1);

  player.getInventory().adds(COINS, CONVERT_FEE);
  player.getPacketSender().sendInterface(863);
  handlers.buttons.get(uid(863, 23))({ player, buttonId: uid(863, 23) });
  assert.ok(player.sent.some(([kind, , group]) => kind === "sub" && group === 862));
  player.getInterfaceId = () => 863;
  player.amountAction.execute(3);
  assert.equal(player.getInventory().getAmount(TRADEABLE_BOND), 1, "only the one affordable inventory bond converts");
  assert.equal(player.getInventory().getAmount(COINS), 0);
});

test("a stale convert dialog action does nothing once the pouch is closed", () => {
  const handlers = registerBonds();
  const player = makePlayer("alice");
  player.getInventory().add(UNTRADEABLE_BOND, 1);
  player.getInventory().adds(COINS, CONVERT_FEE);
  player.getPacketSender().sendInterface(863);
  handlers.buttons.get(uid(863, 23))({ player, buttonId: uid(863, 23) });
  player.getInterfaceId = () => -1;
  player.amountAction.execute(1);
  assert.equal(player.getInventory().getAmount(UNTRADEABLE_BOND), 1);
  assert.equal(player.getInventory().getAmount(COINS), CONVERT_FEE);
});

test("a stale Move-X amount does nothing after Back leaves the bond pouch", () => {
  const handlers = registerBonds();
  const player = makePlayer("alice");
  player.getInventory().adds(TRADEABLE_BOND, 3);
  const press = (group, child) => handlers.buttons.get(uid(group, child))({ player, buttonId: uid(group, child) });

  press(109, 37); // Account tab: Bond Pouch
  press(861, 8); // View Your Bonds
  press(863, 19); // X
  press(863, 12); // Move to Pouch
  const stale = player.amountAction;
  assert.equal(player.getInterfaceId(), 863);

  press(863, 2); // Back to bond_main
  assert.equal(player.getInterfaceId(), 861);
  stale.execute(1);

  assert.equal(player.getInventory().getAmount(TRADEABLE_BOND), 3);
  assert.equal(player.getAttribute("bonds:pouch-tradeable") ?? 0, 0);
});

test("withdrawing into a full inventory keeps the bonds in the pouch; a full pouch refuses deposits", () => {
  const handlers = registerBonds();
  const player = makePlayer("alice");
  const press = (button) => handlers.buttons.get(uid(863, button))({ player, buttonId: uid(863, button) });
  player.getPacketSender().sendInterface(863);
  player.setAttribute("bonds:pouch-tradeable", 5);
  for (let i = 0; i < 28; i++) player.getInventory().add(LOBSTER, 1);
  press(20); // All
  press(11); // Move to Inventory
  assert.equal(player.getAttribute("bonds:pouch-tradeable"), 5);
  assert.equal(player.getInventory().getAmount(TRADEABLE_BOND), 0);
  assert.ok(player.messages.some((m) => m.includes("enough inventory space")));

  player.setAttribute("bonds:pouch-tradeable", 100);
  player.getInventory().deleteNumber(LOBSTER, 1);
  player.getInventory().add(TRADEABLE_BOND, 1);
  press(12);
  assert.equal(player.getAttribute("bonds:pouch-tradeable"), 100);
  assert.equal(player.getInventory().getAmount(TRADEABLE_BOND), 1);
  assert.ok(player.messages.includes(POUCH_FULL));
});

test("Deposit, donation and redemption take the clicked bond, even beside an identical one", () => {
  for (const action of ["Deposit", "Donate", "Redeem"]) {
    const handlers = registerBonds();
    const player = makePlayer("giver");
    const target = makePlayer("recipient");
    const inventory = player.getInventory();
    inventory.adds(TRADEABLE_BOND, 2);
    const first = inventory.items[0];
    const event = { player, target, slot: 1, item: inventory.items[1] };
    if (action === "Donate") handlers.itemOnPlayer[0](event);
    else handlers.itemActions.get("Old school bond")[action](event);
    if (action === "Redeem") handlers.prompts.at(-1).pairs[1]();
    assert.equal(first.getId(), TRADEABLE_BOND, action);
    assert.equal(inventory.items[1].getId(), -1, action);
    assert.equal(target.getInventory().getAmount(UNTRADEABLE_BOND), Number(action === "Donate"));
    assert.equal(player.getAttribute("bonds:pouch-tradeable") || 0, Number(action === "Deposit"));
    assert.equal(Boolean(player.getAttribute("bond-membership-expiry")), action === "Redeem");
  }
});

test("an identical replacement cannot pay an old redemption or PIN conversion", () => {
  for (const action of ["Redeem", "Convert"]) {
    const handlers = registerBonds();
    const player = makePlayer("buyer");
    const inventory = player.getInventory();
    inventory.adds(UNTRADEABLE_BOND, 1).adds(COINS, CONVERT_FEE);
    let resume;
    if (action === "Convert") handlers.custom.set("bank-pin:guard", [request => {
      request.locked = true;
      resume = request.resume;
    }]);
    handlers.itemActions.get("Old school bond (untradeable)")[action]({ player, item: inventory.items[0], slot: 0 });
    inventory.setItem(0, new Item(UNTRADEABLE_BOND, 1));
    (resume ?? handlers.prompts.at(-1).pairs[1])();
    assert.equal(inventory.getAmount(UNTRADEABLE_BOND), 1);
    assert.equal(inventory.getAmount(COINS), CONVERT_FEE);
    assert.equal(player.getAttribute("bond-membership-expiry"), undefined);
  }
});

test("conversion keeps MAX_INT coins intact on overflow and charges a valid split fee exactly", () => {
  const handlers = registerBonds();
  const player = makePlayer("buyer");
  const inventory = player.getInventory();
  const max = 0x7fffffff;
  inventory.adds(UNTRADEABLE_BOND, 11).adds(COINS, max);
  player.getBank().add(COINS, max);
  player.getPacketSender().sendInterface(863);
  const convert = () => handlers.buttons.get(uid(863, 23))({ player, buttonId: uid(863, 23) });
  MARKET_VALUES.set(TRADEABLE_BOND, max);
  try {
    convert();
    player.amountAction.execute(11);
    assert.equal(inventory.getAmount(COINS), max);
    assert.equal(inventory.getAmount(UNTRADEABLE_BOND), 11);
  } finally {
    MARKET_VALUES.delete(TRADEABLE_BOND);
  }
  inventory.items[11].setAmount(1);
  convert();
  player.amountAction.execute(1);
  assert.equal(inventory.getAmount(COINS), 0);
  assert.equal(player.getBank().getAmount(COINS), max - CONVERT_FEE + 1);
  assert.equal(inventory.getAmount(TRADEABLE_BOND), 1);
});

test("a full pack, dead recipient or stale slot refuses a gift", () => {
  const handlers = registerBonds();
  const player = makePlayer("giver");
  const target = makePlayer("recipient");
  player.getInventory().adds(TRADEABLE_BOND, 1);
  const gift = { player, target, slot: 0, item: player.getInventory().items[0] };
  for (let i = 0; i < 28; i++) target.getInventory().add(LOBSTER, 1);
  handlers.itemOnPlayer[0](gift);
  target.getInventory().deleteNumber(LOBSTER, 1);
  target.getHitpoints = () => 0;
  handlers.itemOnPlayer[0](gift);
  target.getHitpoints = () => 10;
  handlers.itemOnPlayer[0]({ ...gift, slot: 1 });
  assert.equal(player.getInventory().getAmount(TRADEABLE_BOND), 1);
  assert.equal(target.getInventory().getAmount(UNTRADEABLE_BOND), 0);
});
