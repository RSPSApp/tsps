// Run after `yarn build`: node --test tests/forestry-items.test.cjs
//
// Forestry item interactions and the POH beehive (Wiki: Felling axe handle, Secateurs attachment,
// Nature offerings, Twitcher's gloves, Clothes/Cape pouch, Sturdy harness, Beehive (Construction)).
// The item data and the units' own behaviour are checked here; the in-game flows are not recorded.
const assert = require("node:assert/strict");
const { test, before, beforeEach, afterEach } = require("node:test");
const path = require("node:path");

require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { TaskManager } = require("../dist/game/task/TaskManager");
const { Location } = require("../dist/game/model/Location");

let core, Storage, ForestryKit, LogBasket, Secateurs, Offerings, Gloves, Felling, Clothes, Data;
const events = [];
const conv = {};
const itemOnItemHandlers = [];
const itemOnObjectHandlers = [];
const FELLING_HANDLE = 28177;

function container() {
  const slots = [];
  return {
    slots,
    add(item) {
      const id = item.getId();
      const slot = slots.find((held) => held.getId() === id);
      if (slot) slot.setAmount(slot.getAmount() + item.getAmount());
      else slots.push(item);
      return true;
    },
    adds(id, amount = 1) { return this.add(new core.Item(id, amount)); },
    deleteNumber(id, amount = 1) {
      const slot = slots.find((held) => held.getId() === id);
      if (!slot) return;
      slot.setAmount(slot.getAmount() - amount);
      if (slot.getAmount() <= 0) slots.splice(slots.indexOf(slot), 1);
    },
    delete(id, amount = 1) { this.deleteNumber(id, amount); },
    contains: (id) => slots.some((held) => held.getId() === id && held.getAmount() > 0),
    getAmount: (id) => slots.filter((held) => held.getId() === id).reduce((sum, held) => sum + held.getAmount(), 0),
    getValidItems: () => slots.filter((held) => held.getAmount() > 0),
    getFreeSlots: () => 28 - slots.filter((held) => !core.ItemDefinition.forId(held.getId()).isStackable()).length,
    getAddableAmount: (item) => item.getAmount(),
    refreshItems() {},
    full() {},
  };
}

function fakePlayer({ levels = {}, equipment = [], attributes = new Map() } = {}) {
  const inventory = container();
  const worn = { items: [...equipment] };
  const p = {
    messages: [], anims: [], xp: {}, inventory, location: new Location(3085, 3233, 0),
    getLocation: () => p.location,
    getPrivateArea: () => null,
    getInventory: () => inventory,
    getEquipment: () => ({
      get: (slot) => worn.items.find((item) => item.slot === slot)?.item ?? null,
      getItems: () => worn.items.map((entry) => entry.item),
      getValidItems: () => worn.items.map((entry) => entry.item),
      contains: (id) => worn.items.some((entry) => entry.item.getId() === id),
    }),
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    isRegistered: () => true,
    sendMessage: (message) => p.messages.push(message),
    performAnimation: (animation) => p.anims.push(animation.getId()),
    getSkillManager: () => ({
      getCurrentLevel: (skill) => levels[String(skill?.getName?.() ?? skill)] ?? 99,
      getMaxLevel: (skill) => levels[String(skill?.getName?.() ?? skill)] ?? 99,
      addExperience: (skill, amount) => { p.xp[String(skill?.getName?.() ?? skill)] = (p.xp[String(skill?.getName?.() ?? skill)] ?? 0) + amount; },
    }),
    getPacketSender: () => new Proxy({}, { get: () => () => p.sender ??= {} }),
  };
  return p;
}

function give(player, id, amount = 1) {
  player.getInventory().adds(id, amount);
}

/** Put a real static anvil on the map at `x,y,z`, as MapObjects does, and return its cleanup. */
function placeAnvil(x, y, z) {
  core.RegionManager.loadMapFiles(x, y);
  const at = new Location(x, y, z);
  const hash = core.MapObjects.getHash(x, y, z);
  const previous = core.MapObjects.mapObjects.get(hash);
  core.MapObjects.mapObjects.set(hash, [new core.GameObject(2031, at, 10, 0, null)]);
  return () => {
    if (previous) core.MapObjects.mapObjects.set(hash, previous);
    else core.MapObjects.mapObjects.delete(hash);
  };
}

/** Drive a real item-on-item through every unit's registered handler, as the packet hook does. */
function useOnItem(player, usedItemId, usedWithItemId) {
  const event = {
    player,
    usedItem: new core.Item(usedItemId, 1), usedItemId,
    usedWithItem: new core.Item(usedWithItemId, 1), usedWithItemId,
    handled: false,
  };
  for (const handler of itemOnItemHandlers) {
    if (event.handled) break;
    handler(event);
  }
  return event;
}

function useOnObject(player, itemId, objectName = "Anvil") {
  const at = new Location(3001, 3000, 0);
  const object = { getDefinition: () => ({ getName: () => objectName }), getLocation: () => at };
  const event = { player, object, objectId: 2031, item: new core.Item(itemId, 1), itemId, handled: false };
  const itemName = core.ItemDefinition.forId(itemId)?.getName?.();
  for (const entry of itemOnObjectHandlers) {
    // The real name wrapper matches both names and marks the event handled unless the handler
    // returns false (PluginManager.onItemOnObject).
    if (entry.item !== null && (entry.item !== itemName || entry.object !== objectName)) continue;
    if (entry.handler(event) !== false) event.handled = true;
  }
  return event;
}

function ticks(count) {
  for (let i = 0; i < count; i++) TaskManager.process();
}

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  Storage = require("../plugins/items/storage/Common.StorageItems");
  const api = {
    core,
    persistAttribute() {},
    onItemAction() {},
    onItemOnItem: (first, second, third) => itemOnItemHandlers.push(typeof first === "function" ? first : third),
    onItemOnObject: (first, second, third) => itemOnObjectHandlers.push(typeof first === "function" ? { item: null, object: null, handler: first } : { item: first, object: second, handler: third }),
    onInterfaceActionClick() {},
    onPlayerLogout() {},
    sendMultiChatboxPrompt(player, title, ...args) {
      conv.prompt = { player, title, options: args.filter((_, index) => index % 2 === 0) };
      args[1]?.();
      return true;
    },
    onCustomEvent: (name, handler) => { (api.handlers ??= new Map()).set(name, handler); },
    emitCustomEvent(name, payload) {
      events.push([name, payload]);
      if (name === "storage:amount") Storage.answerAmount(payload);
      else if (name === "storage:take") Storage.answerTake(payload);
      else if (name === "crafting:use-thread") payload.player.getInventory().deleteNumber(core.ItemIdentifiers.THREAD, 1);
      else api.handlers?.get(name)?.(payload);
    },
  };
  Storage.init(api);
  ForestryKit = require("../plugins/items/storage/ForestryKit.StorageItems");
  LogBasket = require("../plugins/items/storage/LogBasket.StorageItems");
  ForestryKit(api);
  LogBasket(api);
  Secateurs = require("../plugins/skills/woodcutting/SecateursAttachment.Woodcutting");
  Offerings = require("../plugins/skills/woodcutting/NatureOfferings.Woodcutting");
  Gloves = require("../plugins/skills/woodcutting/TwitchersGloves.Woodcutting");
  Felling = require("../plugins/skills/woodcutting/FellingAxe.Woodcutting");
  Clothes = require("../plugins/skills/crafting/ClothesPouch.Crafting");
  Secateurs.attach(api);
  Offerings.attach(api);
  Gloves.attach(api);
  Felling.attach(api);
  Clothes.attach(api);
  require("../plugins/skills/construction/Core.Construction").init({ core, emitCustomEvent() {} });
  Data = require("../plugins/skills/construction/Data.Construction");
});

let random;
beforeEach(() => {
  random = Math.random;
  events.length = 0;
});
afterEach(() => {
  Math.random = random;
});

test("secateurs: a blade and an iron bar make 50 attachments, 32 Crafting XP, at level 35", () => {
  const p = fakePlayer();
  give(p, core.ItemIdentifiers.SECATEURS_BLADE);
  give(p, core.ItemIdentifiers.IRON_BAR);
  useOnItem(p, core.ItemIdentifiers.SECATEURS_BLADE, core.ItemIdentifiers.IRON_BAR);
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.SECATEURS_ATTACHMENT), 0, "after the 3 ticks");
  ticks(3);
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.SECATEURS_ATTACHMENT), 50);
  assert.equal(p.getInventory().contains(core.ItemIdentifiers.SECATEURS_BLADE), false);
  assert.equal(p.getInventory().contains(core.ItemIdentifiers.IRON_BAR), false);
  assert.equal(p.xp.Crafting, 32);

  const low = fakePlayer({ levels: { Smithing: 34 } });
  give(low, core.ItemIdentifiers.SECATEURS_BLADE);
  give(low, core.ItemIdentifiers.IRON_BAR);
  useOnItem(low, core.ItemIdentifiers.SECATEURS_BLADE, core.ItemIdentifiers.IRON_BAR);
  assert.match(low.messages.at(-1), /Smithing level of 35/);
});

test("secateurs attachment: one carried attachment is spent for a second leaf, in the pack or the kit", () => {
  const p = fakePlayer();
  give(p, core.ItemIdentifiers.SECATEURS_ATTACHMENT);
  assert.equal(Secateurs.extraLeaf(p), true);
  assert.equal(p.getInventory().contains(core.ItemIdentifiers.SECATEURS_ATTACHMENT), false);

  const q = fakePlayer();
  give(q, core.ItemIdentifiers.FORESTRY_KIT);
  Storage.store(q, ForestryKit.family, core.ItemIdentifiers.SECATEURS_ATTACHMENT, 1);
  assert.equal(Secateurs.extraLeaf(q), true, "from the kit");
  assert.equal(Storage.amountOf(q, ForestryKit.family, core.ItemIdentifiers.SECATEURS_ATTACHMENT), 0);
});

test("nature offerings: mulch and a herb make 40 at Farming 50 and Woodcutting 68, no XP", () => {
  const p = fakePlayer({ levels: { Farming: 50, Woodcutting: 68 } });
  give(p, core.ItemIdentifiers.RITUAL_MULCH);
  give(p, core.ItemIdentifiers.AVANTOE);
  useOnItem(p, core.ItemIdentifiers.RITUAL_MULCH, core.ItemIdentifiers.AVANTOE);
  ticks(3);
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.NATURE_OFFERINGS), 40);
  assert.equal(p.getInventory().contains(core.ItemIdentifiers.RITUAL_MULCH), false);
  assert.equal(p.getInventory().contains(core.ItemIdentifiers.AVANTOE), false);
  assert.deepEqual(p.xp, {});
});

test("nature offerings: a spent offering is consumed even when the 60% roll fails; success adds one log", () => {
  const p = fakePlayer();
  give(p, core.ItemIdentifiers.NATURE_OFFERINGS);
  Math.random = () => 0.9;
  assert.equal(Offerings.extraLog(p, "oak", core.ItemIdentifiers.OAK_LOGS, 0), false);
  assert.equal(p.getInventory().contains(core.ItemIdentifiers.NATURE_OFFERINGS), false, "spent on the failure");

  const q = fakePlayer();
  give(q, core.ItemIdentifiers.NATURE_OFFERINGS);
  Math.random = () => 0;
  assert.equal(Offerings.extraLog(q, "oak", core.ItemIdentifiers.OAK_LOGS, 0), true);
  assert.equal(q.getInventory().getAmount(core.ItemIdentifiers.OAK_LOGS), 1);
  assert.equal(q.getInventory().contains(core.ItemIdentifiers.NATURE_OFFERINGS), false);

  const r = fakePlayer();
  give(r, core.ItemIdentifiers.NATURE_OFFERINGS);
  assert.equal(Offerings.extraLog(r, "sulliuscep", core.ItemIdentifiers.OAK_LOGS, 0), false, "no effect on sulliusceps");
  assert.equal(r.getInventory().contains(core.ItemIdentifiers.NATURE_OFFERINGS), true, "and not consumed");
  Math.random = random;
});

test("nature offerings: every other chopper adds 2%, to 80%", () => {
  const p = fakePlayer();
  for (let i = 0; i < 20; i++) give(p, core.ItemIdentifiers.NATURE_OFFERINGS);
  let successes = 0;
  Math.random = () => 0.79;
  for (let i = 0; i < 20; i++) {
    if (Offerings.extraLog(p, "oak", core.ItemIdentifiers.OAK_LOGS, 10)) successes++;
  }
  assert.equal(successes, 20, "80% at ten other choppers");
  Math.random = random;
});

test("twitcher's gloves: the chosen nest, and clue nests 20% likelier only while worn", () => {
  const hands = new core.Item(core.ItemIdentifiers.TWITCHERS_GLOVES, 1);
  const p = fakePlayer({ equipment: [{ slot: core.Equipment.HANDS_SLOT, item: hands }] });
  p.setAttribute(Gloves.SETTING_ATTRIBUTE, "ring");
  assert.equal(Gloves.birdNestChoice(p), "ring");
  assert.equal(Gloves.clueMultiplier(p), 1);
  p.setAttribute(Gloves.SETTING_ATTRIBUTE, "clue");
  assert.equal(Gloves.birdNestChoice(p), null);
  assert.equal(Gloves.clueMultiplier(p), 1.2);
  p.setAttribute(Gloves.SETTING_ATTRIBUTE, "seed");
  assert.equal(Gloves.birdNestChoice(p), "seed");
  const bare = fakePlayer();
  assert.equal(Gloves.birdNestChoice(bare), null, "not worn");
  assert.equal(Gloves.clueMultiplier(bare), 1);
});

test("felling axes: the regular axe's tier sets the Smithing level and has a felling counterpart", () => {
  assert.equal(Felling.convertibleAxe(core.ItemIdentifiers.BRONZE_AXE), core.ItemIdentifiers.BRONZE_FELLING_AXE);
  assert.equal(Felling.convertibleAxe(core.ItemIdentifiers.STEEL_AXE), core.ItemIdentifiers.STEEL_FELLING_AXE);
  assert.equal(Felling.requiredLevel(core.ItemIdentifiers.STEEL_AXE), 6);
  assert.equal(Felling.requiredLevel(core.ItemIdentifiers.DRAGON_AXE), 61);
  assert.equal(Felling.convertibleAxe(core.ItemIdentifiers.CRYSTAL_AXE), -1, "the crystal one is sung, not anvilled");
});

test("felling axes: the handle on a steel axe at an anvil makes a steel felling axe for 5 Smithing XP", () => {
  const p = fakePlayer({ levels: { Smithing: 6 } });
  conv.prompt = null;
  p.location = new Location(3000, 3000, 0);
  give(p, FELLING_HANDLE);
  give(p, core.ItemIdentifiers.STEEL_AXE);
  give(p, core.ItemIdentifiers.HAMMER);
  const removeAnvil = placeAnvil(3001, 3000, 0);
  try {
    useOnItem(p, FELLING_HANDLE, core.ItemIdentifiers.STEEL_AXE);
    assert.match(conv.prompt.title, /convert your Steel axe into a felling axe/);
    ticks(3);
    assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.STEEL_FELLING_AXE), 1);
    assert.equal(p.getInventory().contains(core.ItemIdentifiers.STEEL_AXE), false);
    assert.equal(p.getInventory().contains(FELLING_HANDLE), false);
    assert.equal(p.xp.Smithing, 5);
  } finally {
    removeAnvil();
  }
});

test("felling axes: below the tier's Smithing level nothing is consumed", () => {
  const p = fakePlayer({ levels: { Smithing: 5 } });
  p.location = new Location(3000, 3000, 0);
  give(p, FELLING_HANDLE);
  give(p, core.ItemIdentifiers.STEEL_AXE);
  give(p, core.ItemIdentifiers.HAMMER);
  assert.equal(Felling.requiredLevel(core.ItemIdentifiers.STEEL_AXE), 6);
  const removeAnvil = placeAnvil(3001, 3000, 0);
  conv.prompt = null;
  try {
    useOnItem(p, FELLING_HANDLE, core.ItemIdentifiers.STEEL_AXE);
  } finally {
    removeAnvil();
  }
  assert.equal(conv.prompt, null, "no confirmation below the level");
  assert.match(p.messages.at(-1), /Smithing level of 6/);
  assert.equal(p.getInventory().contains(core.ItemIdentifiers.STEEL_AXE), true);
  assert.equal(p.getInventory().contains(FELLING_HANDLE), true);
});

test("an axe on an anvil without a handle falls through", () => {
  const p = fakePlayer();
  give(p, core.ItemIdentifiers.STEEL_AXE);
  assert.equal(useOnObject(p, core.ItemIdentifiers.STEEL_AXE).handled, false);
});

test("the felling axe handle on an anvil gives the pointer line", () => {
  const p = fakePlayer();
  const event = useOnObject(p, FELLING_HANDLE);
  assert.equal(event.handled, true);
  assert.equal(p.messages.at(-1), "Use the axe you wish to convert on the anvil or on the felling axe handle.");
});

test("clothes pouch: leather and the blueprint, with a needle and thread, Crafting 50 and Woodcutting 50", () => {
  const p = fakePlayer();
  give(p, core.ItemIdentifiers.CLOTHES_POUCH_BLUEPRINT);
  give(p, core.ItemIdentifiers.LEATHER);
  give(p, core.ItemIdentifiers.NEEDLE);
  give(p, core.ItemIdentifiers.THREAD);
  useOnItem(p, core.ItemIdentifiers.CLOTHES_POUCH_BLUEPRINT, core.ItemIdentifiers.LEATHER);
  ticks(3);
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.CLOTHES_POUCH), 1);
  assert.equal(p.getInventory().contains(core.ItemIdentifiers.THREAD), false);
  assert.equal(p.xp.Crafting, 47);

  const bare = fakePlayer();
  give(bare, core.ItemIdentifiers.CLOTHES_POUCH_BLUEPRINT);
  give(bare, core.ItemIdentifiers.LEATHER);
  useOnItem(bare, core.ItemIdentifiers.CLOTHES_POUCH_BLUEPRINT, core.ItemIdentifiers.LEATHER);
  assert.match(bare.messages.at(-1), /needle/);

  const costume = fakePlayer();
  give(costume, core.ItemIdentifiers.CLOTHES_POUCH_BLUEPRINT);
  give(costume, core.ItemIdentifiers.LEATHER);
  give(costume, core.ItemIdentifiers.COSTUME_NEEDLE);
  useOnItem(costume, core.ItemIdentifiers.CLOTHES_POUCH_BLUEPRINT, core.ItemIdentifiers.LEATHER);
  ticks(3);
  assert.equal(costume.getInventory().getAmount(core.ItemIdentifiers.CLOTHES_POUCH), 1, "a costume needle needs no thread");
});

test('three blade-on-bar clicks on one tick make one craft, not three', () => {
  const p = fakePlayer({ levels: { Smithing: 35 } });
  for (let i = 0; i < 3; i++) {
    give(p, core.ItemIdentifiers.SECATEURS_BLADE);
    give(p, core.ItemIdentifiers.IRON_BAR);
  }
  for (let i = 0; i < 3; i++) useOnItem(p, core.ItemIdentifiers.SECATEURS_BLADE, core.ItemIdentifiers.IRON_BAR);
  ticks(3);
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.SECATEURS_ATTACHMENT), 50);
  assert.equal(p.xp.Crafting, 32);
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.SECATEURS_BLADE), 2, 'the other clicks did not start crafts');
});

test('different 3-tick crafts cannot run side by side', () => {
  const p = fakePlayer({ levels: { Smithing: 35, Farming: 50, Crafting: 50, Woodcutting: 50 } });
  give(p, core.ItemIdentifiers.SECATEURS_BLADE);
  give(p, core.ItemIdentifiers.IRON_BAR);
  give(p, core.ItemIdentifiers.RITUAL_MULCH);
  give(p, core.ItemIdentifiers.AVANTOE);
  give(p, core.ItemIdentifiers.CLOTHES_POUCH_BLUEPRINT);
  give(p, core.ItemIdentifiers.LEATHER);
  give(p, core.ItemIdentifiers.NEEDLE);
  give(p, core.ItemIdentifiers.THREAD);
  useOnItem(p, core.ItemIdentifiers.SECATEURS_BLADE, core.ItemIdentifiers.IRON_BAR);
  useOnItem(p, core.ItemIdentifiers.RITUAL_MULCH, core.ItemIdentifiers.AVANTOE);
  useOnItem(p, core.ItemIdentifiers.CLOTHES_POUCH_BLUEPRINT, core.ItemIdentifiers.LEATHER);
  ticks(3);
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.SECATEURS_ATTACHMENT), 50, 'first craft only');
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.NATURE_OFFERINGS), 0);
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.CLOTHES_POUCH), 0);
});

test("walking away stops a pending craft", () => {
  const p = fakePlayer();
  give(p, core.ItemIdentifiers.SECATEURS_BLADE);
  give(p, core.ItemIdentifiers.IRON_BAR);
  useOnItem(p, core.ItemIdentifiers.SECATEURS_BLADE, core.ItemIdentifiers.IRON_BAR);
  p.location = new Location(3000, 3000, 0);
  ticks(3);
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.SECATEURS_ATTACHMENT), 0);
  assert.equal(p.getInventory().contains(core.ItemIdentifiers.SECATEURS_BLADE), true);
});

test('a clothes pouch craft fails if the needle and thread are gone at completion', () => {
  const p = fakePlayer();
  give(p, core.ItemIdentifiers.CLOTHES_POUCH_BLUEPRINT);
  give(p, core.ItemIdentifiers.LEATHER);
  give(p, core.ItemIdentifiers.NEEDLE);
  give(p, core.ItemIdentifiers.THREAD);
  useOnItem(p, core.ItemIdentifiers.CLOTHES_POUCH_BLUEPRINT, core.ItemIdentifiers.LEATHER);
  p.getInventory().deleteNumber(core.ItemIdentifiers.NEEDLE, 1);
  p.getInventory().deleteNumber(core.ItemIdentifiers.THREAD, 1);
  ticks(3);
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.CLOTHES_POUCH), 0);
  assert.equal(p.getInventory().contains(core.ItemIdentifiers.CLOTHES_POUCH_BLUEPRINT), true);
  assert.equal(p.getInventory().contains(core.ItemIdentifiers.LEATHER), true);
});

test("clothes pouch on the kit opens the outfits; the stored outfit lends its slots", () => {
  const p = fakePlayer();
  give(p, core.ItemIdentifiers.FORESTRY_KIT);
  give(p, core.ItemIdentifiers.CLOTHES_POUCH);
  const kit = p.getInventory().getValidItems().find((item) => item.getId() === core.ItemIdentifiers.FORESTRY_KIT);
  const pouch = p.getInventory().getValidItems().find((item) => item.getId() === core.ItemIdentifiers.CLOTHES_POUCH);
  assert.equal(ForestryKit.canStore(p, core.ItemIdentifiers.LUMBERJACK_HAT), false);
  useOnItem(p, kit.getId(), pouch.getId());
  assert.equal(p.getInventory().contains(core.ItemIdentifiers.CLOTHES_POUCH), false);
  assert.equal(ForestryKit.canStore(p, core.ItemIdentifiers.LUMBERJACK_HAT), true);
  Storage.store(p, ForestryKit.family, core.ItemIdentifiers.LUMBERJACK_HAT, 1);
  const request = { player: p, slots: new Set() };
  ForestryKit.storedOutfit(request);
  assert.ok(request.slots.has(core.Equipment.HEAD_SLOT));
});

test("a worn Graceful piece cancels the stored outfit's slot", () => {
  const p = fakePlayer({ equipment: [{ slot: core.Equipment.HEAD_SLOT, item: new core.Item(core.ItemIdentifiers.GRACEFUL_HOOD, 1) }] });
  give(p, core.ItemIdentifiers.FORESTRY_KIT);
  p.setAttribute(ForestryKit.CLOTHES_POUCH_ATTRIBUTE, true);
  Storage.store(p, ForestryKit.family, core.ItemIdentifiers.LUMBERJACK_HAT, 1);
  Storage.store(p, ForestryKit.family, core.ItemIdentifiers.LUMBERJACK_TOP, 1);
  const request = { player: p, slots: new Set() };
  ForestryKit.storedOutfit(request);
  assert.equal(request.slots.has(core.Equipment.HEAD_SLOT), false, "Graceful hood overrides the stored hat");
  assert.ok(request.slots.has(core.Equipment.BODY_SLOT), "the free body slot still counts");
});

test("cape pouch on the kit needs 99 Woodcutting; a worn kit's stored cape gives the perk", () => {
  const p = fakePlayer({ levels: { Woodcutting: 98 } });
  give(p, core.ItemIdentifiers.FORESTRY_KIT);
  give(p, core.ItemIdentifiers.CAPE_POUCH);
  const kit = p.getInventory().getValidItems().find((item) => item.getId() === core.ItemIdentifiers.FORESTRY_KIT);
  const pouch = p.getInventory().getValidItems().find((item) => item.getId() === core.ItemIdentifiers.CAPE_POUCH);
  useOnItem(p, kit.getId(), pouch.getId());
  assert.match(p.messages.at(-1), /level 99 Woodcutting/);
  assert.equal(ForestryKit.canStore(p, core.ItemIdentifiers.WOODCUTTING_CAPE), false);

  const q = fakePlayer({ levels: { Woodcutting: 99 }, equipment: [{ slot: core.Equipment.CAPE_SLOT, item: new core.Item(core.ItemIdentifiers.FORESTRY_KIT, 1) }] });
  q.setAttribute(ForestryKit.CAPE_POUCH_ATTRIBUTE, true);
  Storage.store(q, ForestryKit.family, core.ItemIdentifiers.WOODCUTTING_CAPE, 1);
  const request = { player: q, result: false };
  ForestryKit.storedCape(request);
  assert.equal(request.result, true, "worn kit");
  const carried = fakePlayer({ levels: { Woodcutting: 99 } });
  give(carried, core.ItemIdentifiers.FORESTRY_KIT);
  carried.setAttribute(ForestryKit.CAPE_POUCH_ATTRIBUTE, true);
  Storage.store(carried, ForestryKit.family, core.ItemIdentifiers.WOODCUTTING_CAPE, 1);
  const inPack = { player: carried, result: false };
  ForestryKit.storedCape(inPack);
  assert.equal(inPack.result, false, "a carried kit does not");

  const trimmed = fakePlayer({ levels: { Woodcutting: 99 }, equipment: [{ slot: core.Equipment.CAPE_SLOT, item: new core.Item(core.ItemIdentifiers.FORESTRY_KIT, 1) }] });
  trimmed.setAttribute(ForestryKit.CAPE_POUCH_ATTRIBUTE, true);
  Storage.store(trimmed, ForestryKit.family, core.ItemIdentifiers.WOODCUT_CAPE_T_, 1);
  const trimmedRequest = { player: trimmed, result: false };
  ForestryKit.storedCape(trimmedRequest);
  assert.equal(trimmedRequest.result, true, "the trimmed cape too");
});

test("sturdy harness: the log brace, 45 steel nails, 2 rope and 3 adamantite bars, Smithing and Woodcutting 75", () => {
  const p = fakePlayer();
  give(p, core.ItemIdentifiers.LOG_BRACE);
  give(p, core.ItemIdentifiers.ADAMANTITE_BAR, 3);
  give(p, core.ItemIdentifiers.STEEL_NAILS, 45);
  give(p, core.ItemIdentifiers.ROPE, 2);
  useOnItem(p, core.ItemIdentifiers.LOG_BRACE, core.ItemIdentifiers.ADAMANTITE_BAR);
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.STURDY_HARNESS), 1);
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.ADAMANTITE_BAR), 0);
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.STEEL_NAILS), 0);
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.ROPE), 0);
});

test("forestry basket: the harness combines the log basket and kit", () => {
  const p = fakePlayer();
  give(p, core.ItemIdentifiers.STURDY_HARNESS);
  give(p, core.ItemIdentifiers.LOG_BASKET);
  give(p, core.ItemIdentifiers.FORESTRY_KIT);
  useOnItem(p, core.ItemIdentifiers.STURDY_HARNESS, core.ItemIdentifiers.LOG_BASKET);
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.FORESTRY_BASKET), 1);
  assert.equal(p.messages.at(-1), "You combine your log basket, forestry kit and sturdy harness together.");
});

test("POH beehive: both styles in every big plant space, style 1 and style 2 free, ten parts", () => {
  for (const key of ["BEEHIVE_STYLE_1", "BEEHIVE_STYLE_2"]) {
    const buildable = Data.BUILDABLE_BY_KEY.get(key);
    assert.ok(buildable, key);
    assert.equal(buildable.level, 1);
    assert.deepEqual(buildable.materials, [{ itemId: 28674, amount: 10 }]);
  }
  assert.equal(Data.BUILDABLE_BY_KEY.get("BEEHIVE_STYLE_1").experience, 0);
  assert.equal(Data.BUILDABLE_BY_KEY.get("BEEHIVE_STYLE_2").experience, 0);
  assert.deepEqual(Data.BUILDABLE_BY_KEY.get("BEEHIVE_STYLE_1").objectIds, [47481, 49938, 49941]);
  assert.deepEqual(Data.BUILDABLE_BY_KEY.get("BEEHIVE_STYLE_2").objectIds, [49939, 49940, 49942]);
  for (const key of ["BIG_PLANT_1", "BIG_PLANT_2", "FORMAL_BIG_PLANT", "FORMAL_BIG_PLANT_2"]) {
    assert.ok(Data.HOTSPOT_BY_KEY.get(key).buildables.includes("BEEHIVE_STYLE_1"), key);
    assert.ok(Data.HOTSPOT_BY_KEY.get(key).buildables.includes("BEEHIVE_STYLE_2"), key);
  }
});
