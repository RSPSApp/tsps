// Run after `yarn build`: node --test tests/vale-totems.test.cjs
const assert = require("node:assert/strict");
const { test, before, beforeEach } = require("node:test");
const path = require("node:path");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { TaskManager } = require("../dist/game/task/TaskManager");
const ValeTotems = require("../plugins/minigames/ValeTotems.plugin");
const Shared = require("../plugins/minigames/valetotems/Shared.ValeTotems");
const State = require("../plugins/minigames/valetotems/State.ValeTotems");
const Ents = require("../plugins/minigames/valetotems/Ents.ValeTotems");

const hooks = { objects: {}, items: {}, npcs: {}, custom: new Map(), events: [] };
const SITE = 3;
const SITE_BASE = 57028;
const SITE_OFFERINGS = 57032;

function fakeApi() {
  return {
    core: PluginManager.getCoreApi(),
    persistAttribute() {},
    onPlayerLogin() {},
    onPlayerDisconnect() {},
    onPlayerLogout() {},
    onServerShutdown() {},
    onPlayerMapSquareChange() {},
    onItemOnNpc() {},
    onServerStartup() {},
    onCustomEvent: (name, handler) => hooks.custom.set(name, [...(hooks.custom.get(name) ?? []), handler]),
    registerCommand() {},
    spawnNpc() {},
    onObjectInteraction: (name, actions) => { hooks.objects[name] = actions; },
    onItemAction: (name, actions) => { hooks.items[name] = actions; },
    onNpcInteraction: (name, actions) => { hooks.npcs[name] = { ...hooks.npcs[name], ...actions }; },
    emitCustomEvent: (name, payload) => hooks.events.push({ name, ...payload }),
  };
}

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  ValeTotems.register(fakeApi());
});

beforeEach(() => {
  hooks.events.length = 0;
});

const obj = (name) => CacheDefinitions.getObjId(name);
const varbit = (name) => CacheDefinitions.getVarbitId(name);

/** A player with real varp/varbit maths, 28 inventory slots and the given Fletching level. */
function createPlayer({ fletching = 99, items = [] } = {}) {
  const varps = new Map();
  const inventory = Array.from({ length: 28 }, (_, slot) => items[slot] ?? null);
  const stacks = (id) => PluginManager.getCoreApi().ItemDefinition.forId(id)?.isStackable?.() === true;
  const xp = {};
  const said = [];
  const dialogueChains = [];
  const messages = [];
  // Filterable (spam) lines, kept apart from game messages.
  const spam = [];
  const actionEvents = [];
  const animations = [];
  const attributes = new Map();
  let menu = null;
  let energy = 50;
  const tile = (x, y) => ({
    x, y, getX: () => x, getY: () => y, getZ: () => 0,
    equals: (other) => other.getX() === x && other.getY() === y,
    clone: () => tile(x, y),
  });
  let location = tile(1386, 3276);
  const sender = {
    getBusyWrites: () => 0, isBusyModal: () => false, getChatboxGroupId: () => -1,
    getVarp: (id) => varps.get(id) ?? 0,
    sendConfig: (id, value) => { varps.set(id, value); return sender; },
    getVarbit: (id) => {
      const { baseVar, startBit, endBit } = CacheDefinitions.getVarbit(id);
      const width = endBit - startBit + 1;
      return ((varps.get(baseVar) ?? 0) >>> startBit) & ((1 << width) - 1);
    },
    sendVarbit: (id, value) => {
      const { baseVar, startBit, endBit } = CacheDefinitions.getVarbit(id);
      const mask = ((1 << (endBit - startBit + 1)) - 1) << startBit;
      varps.set(baseVar, ((varps.get(baseVar) ?? 0) & ~mask) | ((value << startBit) & mask));
      return sender;
    },
    sendCreationMenu: (value) => { menu = value; return sender; },
    sendSound: () => sender,
    sendRunEnergy: () => sender,
    sendTypedMessage: (type, text) => {
      const filterable = type === PluginManager.getCoreApi().ChatType.SPAM;
      (filterable ? spam : messages).push(text);
      actionEvents.push([filterable ? "spam" : "game", text]);
      return sender;
    },
  };
  const player = {
    inventory, xp, said, dialogueChains, messages, spam, actionEvents, animations, attributes,
    menu: () => menu,
    clearMenu: () => { menu = null; },
    // As MovementQueue: `isMoving` is a field, `isMovings()` the query.
    getMovementQueue: () => ({ getBlockMovementGeneration: () => 0, isMovementBlocked: () => false, isMoving: false, isMovings: () => false }),
    getInterfaceId: () => -1,
    isRegistered: () => true,
    step: (dx, dy) => { location = tile(location.getX() + dx, location.getY() + dy); },
    isPlayerBot: () => false,
    getLocation: () => location,
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getPacketSender: () => sender,
    sendMessage: (text) => {
      messages.push(text);
      actionEvents.push(["game", text]);
    },
    performAnimation: (animation) => animations.push(animation.getId()),
    setPositionToFace() {},
    getRunEnergy: () => energy,
    setRunEnergy: (value) => { energy = value; },
    getDialogueManager: () => ({ startDialogues: (builder) => {
      const entries = [...builder.getDialogues().values()];
      dialogueChains.push(entries);
      said.push(entries[0].getText());
    } }),
    getEquipment: () => ({ contains: () => false }),
    getSkillManager: () => ({
      getCurrentLevel: (skill) => (skill.getName?.() ?? String(skill)).toLowerCase().includes("fletch") ? fletching : 1,
      getMaxLevel: () => 1,
      addExperiences: (skill, amount) => {
        const name = (skill.getName?.() ?? String(skill)).toLowerCase();
        xp[name] = (xp[name] ?? 0) + amount;
        actionEvents.push(["xp", name, amount]);
      },
    }),
    getInventory: () => ({
      ...claimSlots(inventory),
      contains: (id) => inventory.some((item) => item?.id === id),
      getAmount: (id) => inventory.filter((item) => item?.id === id).reduce((sum, item) => sum + item.amount, 0),
      getFreeSlots: () => inventory.filter((item) => !item).length,
      refreshItems() {},
      delete: (id, amount) => {
        let left = amount;
        for (let slot = 0; slot < 28 && left > 0; slot++) {
          const item = inventory[slot];
          if (item?.id !== id) continue;
          const take = Math.min(left, item.amount);
          item.amount -= take;
          left -= take;
          if (item.amount === 0) inventory[slot] = null;
        }
      },
      adds: (id, amount) => {
        const stack = stacks(id) && inventory.find((item) => item?.id === id);
        if (stack) stack.amount += amount;
        else if (stacks(id)) inventory[inventory.indexOf(null)] = { id, amount };
        else for (let i = 0; i < amount; i++) inventory[inventory.indexOf(null)] = { id, amount: 1 };
      },
    }),
  };
  return player;
}

const item = (name, amount = 1) => ({ id: obj(name), amount });
const site = (player, field) => State.get(player, SITE, field);
const click = (player, name, option, objectId = SITE_BASE) => hooks.objects[name][option]({ player, objectId });
const ticks = (count) => { for (let i = 0; i < count; i++) TaskManager.process(); };

function setAnimals(player, animals) {
  State.set(player, SITE, { animal_1: animals[0], animal_2: animals[1], animal_3: animals[2] });
}

/** Builds and carves a totem of this wood at site 3 with these animals. */
function carvedTotem(player, woodIndex, animals) {
  State.erect(player, SITE, woodIndex);
  for (const animal of animals) State.carve(player, SITE, animal, Shared.DATA.woods[woodIndex - 1].durability);
}

test("the data: every gameval it names exists in the cache, and each site's locs are the captured ids", () => {
  const { woods, loot, animals } = Shared.DATA;
  for (const wood of woods) {
    for (const name of [wood.log, ...wood.decorations]) assert.notEqual(obj(name), null, name);
  }
  const lootItems = [...loot.uniques, ...loot.table.filter((entry) => entry.item), ...loot.roots, ...loot.nests, ...loot.seedTiers.flatMap((tier) => tier.seeds)];
  for (const entry of lootItems) assert.notEqual(obj(entry.item), null, entry.item);
  for (const animal of animals) assert.notEqual(obj(`ent_totems_animal_icon_${animal.key}_disabled`), null);
  for (const { site: number } of Shared.DATA.sites) {
    assert.equal(CacheDefinitions.getLocId(`ent_totems_site_${number}_base`), 57016 + 6 * (number - 1));
    assert.notEqual(CacheDefinitions.getNpcId(`ent_totems_site_${number}_animal_e_1`), null);
  }
  assert.equal(State.siteOfLoc(SITE_BASE), SITE);
  assert.equal(State.siteOfLoc(SITE_OFFERINGS), SITE);
  assert.equal(CacheDefinitions.getItem(obj("ent_totems_loot")).name, "Vale offerings");
});

test("as captured: Build - nothing to build with, too low a level, then the best log a tick later and the carve menu", () => {
  const empty = createPlayer();
  click(empty, "Totem site", "Build");
  assert.deepEqual(empty.said, ["You don't have any logs to build a totem with."], "a mesbox");
  assert.deepEqual(empty.messages, []);

  const low = createPlayer({ fletching: 40, items: [item("maple_logs")] });
  click(low, "Totem site", "Build");
  assert.deepEqual(low.said, ["You need a Fletching level of 50 to build a maple totem."], "a mesbox");
  assert.deepEqual(low.messages, []);

  const player = createPlayer({ fletching: 55, items: [item("oak_logs"), item("maple_logs"), item("yew_logs"), item("knife")] });
  click(player, "Totem site", "Build");
  assert.equal(site(player, "base"), 0, "a tick after arriving");
  ticks(1);
  assert.deepEqual([site(player, "base"), site(player, "base_multiloc"), site(player, "low"), site(player, "mid"), site(player, "top")], [3, 3, 3, 3, 3]);
  assert.equal(player.getInventory().contains(obj("maple_logs")), false, "the maple log, the best the level allows");
  assert.deepEqual(player.messages, ["You erect a maple totem."]);
  assert.equal(player.xp.fletching, 50.8);
  assert.equal(player.getRunEnergy(), 65, "15% run energy");
  const menu = player.menu();
  assert.equal(menu.getTitle(), "What animal would you like to carve?");
  assert.deepEqual(menu.getOptions().labels, ["Buffalo", "Jaguar", "Eagle", "Snake", "Scorpion"]);
  assert.deepEqual([menu.getOptions().mode, menu.getOptions().maxAmount, menu.getOptions().lastAmount], [34, 1, 1]);
});

test("as captured: three carvings - each sets its piece to 9 + the animal; the last sets the carved base and durability", () => {
  const player = createPlayer({ items: [item("knife")] });
  State.erect(player, SITE, 1);
  click(player, "Oak totem", "Carve");
  player.menu().execute(obj("ent_totems_animal_icon_a"));
  assert.equal(site(player, "low"), 10);
  assert.deepEqual(player.spam, ["You carve a buffalo into the totem."], "spam");
  assert.deepEqual(player.messages, []);
  // RSProx 20261109T224258-5ab63b4: the menu comes back by itself two ticks after a carving.
  player.clearMenu();
  ticks(1);
  assert.equal(player.menu(), null, "not on the next tick");
  ticks(1);
  assert.equal(player.menu().getItems()[0], obj("ent_totems_animal_icon_a_disabled"), "a carved animal is greyed out");
  player.menu().execute(obj("ent_totems_animal_icon_a_disabled"));
  assert.equal(site(player, "mid"), 1, "and can't be carved again");
  player.menu().execute(obj("ent_totems_animal_icon_d"));
  player.clearMenu();
  ticks(2);
  player.menu().execute(obj("ent_totems_animal_icon_c"));
  assert.deepEqual([site(player, "mid"), site(player, "top")], [13, 12]);
  assert.deepEqual([site(player, "base_carved"), site(player, "base_multiloc"), site(player, "decay")], [1, 9, 2]);
  assert.equal(player.xp.fletching, 12.5 * 3);
  // The finished totem says so instead of naming the third animal (ticks 1103, 1317).
  assert.deepEqual(player.spam, ["You carve a buffalo into the totem.", "You carve a snake into the totem."]);
  assert.deepEqual(player.messages, ["You finish carving the totem."], "a game message");
  player.clearMenu();
  ticks(3);
  assert.equal(player.menu(), null, "nothing left to carve");
});

test("issue 6841: a carving doesn't move the space key of the other make-x menus (enum 3623: mode 34 -> 0)", async () => {
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const { PlayerSession } = require("../dist/net/PlayerSession");
  const { ClientConnection } = require("../dist/net/NetworkBuilder");
  const { CreationMenu } = require("../dist/game/model/menu/CreationMenu");
  const carver = createPlayer({ items: [item("knife")] });
  State.erect(carver, SITE, 1);
  click(carver, "Oak totem", "Carve");
  const carveMenu = carver.menu();
  assert.equal(carveMenu.getOptions().mode, 34);

  const channel = { kind: "test", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(124); player.setUsername("issue6841"); player.setRegistered(true);
  const connection = new ClientConnection(channel); connection.player = player;
  const sender = player.getPacketSender(), varps = [];
  sender.sendInterfaceScript = () => sender;
  const sendConfig = sender.sendConfig.bind(sender);
  sender.sendConfig = (id, value) => { if (id === 2673) varps.push(value); return sendConfig(id, value); };
  const pick = async (slot) => {
    await connection.dispatch([{ type: "dialogue_continue", widgetId: (270 << 16) | (15 + slot), childIndex: 1 }]);
    connection.processTurnPackets();
  };
  // Knife on logs: arrow shafts, shortbow (u), longbow (u), crossbow stock - a mode 0 menu.
  const knifeOnLogs = () => new CreationMenu("What would you like to make?", [52, 50, 48, 9440], { execute() {} });
  try {
    sender.sendCreationMenu(knifeOnLogs());
    await pick(1);
    sender.sendCreationMenu(carveMenu);
    await pick(3);
    assert.equal(site(carver, "low"), 13, "the carve went through (a snake)");
    varps.length = 0;
    sender.sendCreationMenu(knifeOnLogs());
    assert.deepEqual(varps, [1], "space is still on the shortbow, as live");
    await pick(3);
    varps.length = 0;
    sender.sendCreationMenu(knifeOnLogs());
    assert.deepEqual(varps, [3], "a pick in a mode 0 menu still moves it");
  } finally { player.setRegistered(false); }
});

test("the carve menu doesn't come back once the player walks off", () => {
  const player = createPlayer({ items: [item("knife")] });
  State.erect(player, SITE, 1);
  click(player, "Oak totem", "Carve");
  player.menu().execute(obj("ent_totems_animal_icon_a"));
  player.clearMenu();
  player.step(1, 0);
  ticks(3);
  assert.equal(player.menu(), null);
});

test("as captured: decorating - an item every two ticks, the fourth is the final one, a fifth is refused", () => {
  const player = createPlayer({ items: [item("unstrung_oak_shortbow"), item("oak_shortbow"), item("oak_shield"), item("xbows_crossbow_stock_oak"), item("unstrung_willow_shortbow")] });
  setAnimals(player, [1, 4, 3]);
  carvedTotem(player, 1, [1, 4, 3]);
  click(player, "Oak totem", "Decorate");
  assert.equal(site(player, "decorations"), 0);
  ticks(1);
  assert.equal(site(player, "decorations"), 1);
  ticks(6);
  assert.equal(site(player, "decorations"), 4);
  assert.deepEqual(player.spam, ["You decorate the totem.", "You decorate the totem.", "You decorate the totem."]);
  // Outside the miniquest the fourth is a game message, with no mesbox or player line.
  assert.deepEqual(player.messages, ["You add the final decoration to the totem."]);
  assert.deepEqual(player.dialogueChains, []);
  assert.equal(player.getInventory().contains(obj("unstrung_willow_shortbow")), true, "only the totem's own wood");
  assert.equal(Math.round(player.xp.fletching * 10), 2048);
  player.said.length = 0;
  click(player, "Oak totem", "Decorate");
  assert.deepEqual(player.said, ["You have already added as many decorations as possible to the<br>totem."]);
});

test("Wiki: each wrong animal takes 25% off the decoration xp; nothing to decorate with says so", () => {
  const player = createPlayer({ items: [item("oak_shield")] });
  setAnimals(player, [1, 4, 3]);
  carvedTotem(player, 1, [1, 4, 5]);
  click(player, "Oak totem", "Decorate");
  ticks(2);
  assert.equal(Math.round(player.xp.fletching * 10), 384, "51.2 x 0.75");
  const none = createPlayer();
  carvedTotem(none, 1, [1, 4, 3]);
  click(none, "Oak totem", "Decorate");
  assert.deepEqual(none.said, ["You don't have anything to decorate the totem with."], "a mesbox");
  assert.deepEqual(none.messages, []);
});

test("captured visits: the Wiki's offerings per wood, a point of durability each, the collapse on the last", () => {
  const perVisit = { 1: 10, 2: 10, 3: 10, 4: 13, 5: 15, 6: 15 };
  for (const [wood, offerings] of Object.entries(perVisit)) {
    const player = createPlayer();
    setAnimals(player, [2, 5, 4]);
    carvedTotem(player, Number(wood), [2, 5, 4]);
    State.set(player, SITE, { decorations: 4 });
    Ents.visitAll(player);
    assert.equal(site(player, "points"), offerings, `wood ${wood}`);
    assert.equal(site(player, "decay"), Shared.DATA.woods[wood - 1].durability - 1);
  }
  const bare = createPlayer();
  setAnimals(bare, [2, 5, 4]);
  carvedTotem(bare, 3, [2, 5, 4]);
  Ents.visitAll(bare);
  assert.equal(site(bare, "points"), 2, "no decorations: the base");

  const oak = createPlayer();
  setAnimals(oak, [1, 3, 4]);
  carvedTotem(oak, 1, [1, 3, 4]);
  State.set(oak, SITE, { decorations: 4 });
  Ents.visitAll(oak);
  Ents.visitAll(oak);
  assert.equal(site(oak, "points"), 20);
  assert.deepEqual([site(oak, "base"), site(oak, "base_carved"), site(oak, "low"), site(oak, "decorations"), site(oak, "decay")], [0, 0, 0, 0, 0], "an oak totem lasts two visits");
});

test("captured visit: one wrong animal on a decorated maple totem leaves 6", () => {
  const player = createPlayer();
  setAnimals(player, [4, 5, 3]);
  carvedTotem(player, 3, [2, 3, 4]);
  State.set(player, SITE, { decorations: 4 });
  Ents.visitAll(player);
  assert.equal(site(player, "points"), 6);
});

test("Wiki: spirits change at sites with no totem, never at a built one", () => {
  const player = createPlayer();
  setAnimals(player, [1, 2, 3]);
  State.erect(player, SITE, 1);
  for (let i = 0; i < 20; i++) Ents.visitAll(player);
  assert.deepEqual(State.animals(player, SITE), [1, 2, 3], "an uncarved totem keeps them and gets nothing");
  assert.equal(site(player, "points"), 0);
  const empty = createPlayer();
  Ents.visitAll(empty);
  const animals = State.animals(empty, SITE);
  assert.equal(new Set(animals).size, 3);
  for (const animal of animals) assert.ok(animal >= 1 && animal <= 5);
  const shown = Shared.DATA.animals.filter((animal, index) => State.get(empty, SITE, `multianimal_${animal.key}_1`) === 1).map((_, i) => i);
  assert.equal(shown.length, 3, "the three spirit NPCs show");
});

test("as captured: claiming the pile, inspecting it, and the 15,000 limit", () => {
  const player = createPlayer();
  State.set(player, SITE, { points: 10 });
  click(player, "Offerings", "Inspect", SITE_OFFERINGS);
  assert.deepEqual(player.said, ["There are ten offerings here."]);
  click(player, "Offerings", "Claim", SITE_OFFERINGS);
  ticks(1);
  assert.deepEqual(player.messages, ["You collect 10 offerings."]);
  assert.equal(player.getInventory().getAmount(obj("ent_totems_loot")), 10);
  assert.equal(site(player, "points"), 0);
  const full = createPlayer({ items: [item("oak_logs")] });
  State.set(full, SITE, { points: 15000 });
  click(full, "Totem site", "Build");
  assert.deepEqual(full.said, ["You should take some of the offerings already here before building a new totem."]);
});

test("as captured: rummaging - 100 at a time every two ticks, a research point each, the first one announced", () => {
  const player = createPlayer({ items: [item("ent_totems_loot", 250)] });
  hooks.items["Vale offerings"].Rummage({ player });
  ticks(4);
  assert.equal(player.getInventory().getAmount(obj("ent_totems_loot")), 50);
  assert.equal(State.researchPoints(player), 2);
  assert.equal(player.messages.filter((text) => text === "You rummage through the offerings...").length, 2);
  assert.ok(player.messages.includes("<col=229628>You now have 1 Vale Research Point!</col>"));
  assert.ok(player.messages.includes("Ranulph offers rewards to those who help with his research."));
  assert.ok(player.spam.some((text) => text.startsWith("You find some loot: ")), "loot lines are spam");
  assert.equal(player.messages.some((text) => text.startsWith("You find some loot: ")), false);
  hooks.items["Vale offerings"].Rummage({ player });
  assert.deepEqual(player.said, ["You don't have enough offerings to rummage through.<br>You need at least 100."]);
});

test("as captured: hasty-rummage takes up to five at once; Inspect counts them", () => {
  const player = createPlayer({ items: [item("ent_totems_loot", 430)] });
  hooks.items["Vale offerings"].Inspect({ player });
  assert.equal(player.said[0], "You have enough offerings to rummage through them <col=06600c>4<br><col=06600c>times</col>.<br><br>You've earned <col=06600c>0 Vale Research Points</col>.");
  hooks.items["Vale offerings"]["Hasty-rummage"]({ player });
  assert.equal(player.messages[0], "You rummage through the offerings four times...");
  assert.equal(player.getInventory().getAmount(obj("ent_totems_loot")), 30);
  assert.equal(State.researchPoints(player), 4);
});

test("a full inventory can't rummage, even when the loot would join a stack it holds", () => {
  const full = Array.from({ length: 28 }, (_, slot) => (slot === 0 ? item("ent_totems_loot", 500)
    : slot === 1 ? item("dirty_arrowtips", 30) : slot === 2 ? item("feather", 100) : item("oak_logs")));
  const player = createPlayer({ items: full });
  hooks.items["Vale offerings"].Rummage({ player });
  ticks(4);
  hooks.items["Vale offerings"]["Hasty-rummage"]({ player });
  assert.equal(player.getInventory().getAmount(obj("ent_totems_loot")), 500);
  assert.equal(State.researchPoints(player), 0);
  assert.deepEqual(player.messages, ["You don't have enough inventory space.", "You don't have enough inventory space."]);
});

const custom = (name, payload) => { for (const handler of hooks.custom.get(name) ?? []) handler(payload); return payload; };

test("as captured: Unpack fills 25 empty slots with flax, or says there aren't 25", () => {
  const bale = obj("flax_bale");
  const player = createPlayer({ items: [{ id: bale, amount: 2 }, ...Array.from({ length: 3 }, () => item("oak_logs"))] });
  hooks.items["Bale of flax"].Unpack({ player, itemId: bale });
  assert.deepEqual(player.messages, ["You need at least 25 empty spaces to unpack the flax."]);
  assert.equal(player.getInventory().getAmount(bale), 2);
  player.inventory[1] = null;
  hooks.items["Bale of flax"].Unpack({ player, itemId: bale });
  assert.equal(player.messages.at(-1), "You unpack a bale of flax.");
  assert.equal(player.getInventory().getAmount(bale), 1);
  assert.equal(player.getInventory().getAmount(obj("flax")), 25);
  assert.equal(player.inventory.filter((slot) => slot?.id === obj("flax")).length, 25, "unnoted, a slot each");
});

test("as captured: the Sacraments of Ent Folk's own notes count totems, rummages and points", () => {
  const Book = require("../plugins/minigames/valetotems/Book.ValeTotems");
  const player = createPlayer({ items: [item("oak_logs")] });
  click(player, "Totem site", "Build", CacheDefinitions.getLocId("ent_totems_site_3_base"));
  ticks(1);
  State.setResearchPoints(player, 1);
  State.count(player, "rummages");
  assert.deepEqual(Book.myNotes(player).slice(6, 12), [
    "To date, I've built <col=004d05>1 Vale",
    "<col=004d05>Totem</col> and rummaged",
    "through <col=004d05>Vale Offerings once</col>.",
    "",
    "I've also earned <col=004d05>1 Vale",
    "<col=004d05>Research Point</col> which",
  ]);
  State.count(player, "rummages");
  State.setResearchPoints(player, 2);
  assert.equal(Book.myNotes(player)[8], "through <col=004d05>Vale Offerings 2 times</col>.");
  assert.equal(Book.myNotes(player)[11], "<col=004d05>Research Points</col> which");
  const prompt = custom("destroy-item:prompt", { player, item: { getId: () => obj("ent_totems_intro_book") }, warning: "x" });
  assert.equal(prompt.warning, "Ranulph in Auburnvale can give you another.");
});

test("as captured: Ranulph's Trade opens the cache omnishop, paid in research points", () => {
  const player = createPlayer();
  hooks.npcs.Ranulph.Trade({ player });
  assert.deepEqual(hooks.events.filter((event) => event.name === "omnishop:open").map((event) => event.shop), ["ent_totems_shop"]);
  State.setResearchPoints(player, 7);
  const currency = custom("omnishop:currency", { player, shop: "ent_totems_shop", currency: CacheDefinitions.getDbRowId("omnishop_currency_ent_totems_research_points") });
  assert.equal(currency.balance, 7);
  currency.set(2);
  assert.equal(State.researchPoints(player), 2);
  const described = custom("omnishop:describe", { player, shop: "ent_totems_shop", stock: "ent_totems_shop_stock_knife", description: "" });
  assert.equal(described.description, "A crafty looking knife.");
});

test("as captured (cleaning-arrowtips): Clean turns dirty arrowtips into arrowheads one for one until one has no room", () => {
  const dirty = obj("dirty_arrowtips");
  const filler = Array.from({ length: 24 }, () => item("maple_logs"));
  const player = createPlayer({ fletching: 59, items: [item("knife"), item("ent_totems_loot", 76), { id: dirty, amount: 27 }, null, ...filler] });
  const random = Math.random;
  const rolls = (...values) => { const queue = values.map((v) => v / 8774); Math.random = () => queue.shift() ?? 0; };
  try {
    player.inventory[3] = item("maple_logs");
    hooks.items["Dirty arrowtips"].Clean({ player, itemId: dirty });
    assert.deepEqual(player.messages, ["You need at least one free inventory space to clean those."]);
    assert.equal(player.getInventory().getAmount(dirty), 27);

    // One free slot: a steel arrowhead, then a mithril one with no room for it (tick 48).
    player.inventory[3] = null;
    rolls(0, 5200);
    hooks.items["Dirty arrowtips"].Clean({ player, itemId: dirty });
    assert.equal(player.getInventory().getAmount(dirty), 26);
    assert.equal(player.getInventory().getAmount(obj("steel_arrowheads")), 1);

    // Two more free slots: four steel, an adamant and a mithril, then a rune one has no room (tick 64).
    player.inventory[4] = null;
    player.inventory[5] = null;
    rolls(0, 100, 200, 300, 7100, 5200, 8200);
    hooks.items["Dirty arrowtips"].Clean({ player, itemId: dirty });
    assert.equal(player.getInventory().getAmount(dirty), 20);
    assert.deepEqual(["steel_arrowheads", "adamant_arrowheads", "mithril_arrowheads", "rune_arrowheads"].map((name) => player.getInventory().getAmount(obj(name))), [5, 1, 1, 0]);
    assert.equal(player.messages.length, 1, "no message for a clean stopped by room");
    assert.deepEqual(player.xp, {}, "and no xp");

    // Room for the rest: all 20, "You clean a batch of arrowtips." (tick 72).
    for (const slot of [6, 7, 8]) player.inventory[slot] = null;
    rolls(...Array(20).fill(0));
    hooks.items["Dirty arrowtips"].Clean({ player, itemId: dirty });
    assert.equal(player.getInventory().getAmount(dirty), 0);
    assert.equal(player.getInventory().getAmount(obj("steel_arrowheads")), 25);
    assert.deepEqual(player.spam, ["You clean a batch of arrowtips."], "spam");
  } finally {
    Math.random = random;
  }
});

test("Wiki: a clean takes at most 50, and the arrowhead band follows the boosted Fletching level", () => {
  const Items = require("../plugins/minigames/valetotems/Items.ValeTotems");
  const dirty = obj("dirty_arrowtips");
  const player = createPlayer({ fletching: 99, items: [{ id: dirty, amount: 80 }] });
  const random = Math.random;
  Math.random = () => 0.999;
  try {
    assert.equal(Items.rollArrowhead(player), obj("dragon_arrowheads"));
    hooks.items["Dirty arrowtips"].Clean({ player, itemId: dirty });
    assert.equal(player.getInventory().getAmount(dirty), 30);
    assert.equal(player.getInventory().getAmount(obj("dragon_arrowheads")), 50);
  } finally {
    Math.random = random;
  }
});

test("claimed offerings are asked as minigame:points: an answer is what is collected", (t) => {
  const api = Shared.api();
  const emit = api.emitCustomEvent;
  const asked = [];
  t.mock.method(api, "emitCustomEvent", function (name, payload) {
    if (name === "minigame:points") {
      asked.push({ ...payload });
      payload.points *= 3;
    }
    return emit.call(this, name, payload);
  });
  const player = createPlayer();
  State.set(player, SITE, { points: 10 });
  click(player, "Offerings", "Claim", SITE_OFFERINGS);
  ticks(1);
  assert.deepEqual(asked, [{ player, minigame: "vale-totems", points: 10 }]);
  assert.deepEqual(player.messages, ["You collect 30 offerings."]);
  assert.equal(player.getInventory().getAmount(obj("ent_totems_loot")), 30);
  assert.equal(site(player, "points"), 0);
});

const TRAIL_XP = "ent_totems_trail_xp_buff_actions";
const TRAIL_NOTICE = "You feel closer to the ent! It will leave you more offerings during its next totem visit.";
const stepOnTrail = (player, pair, part) => Ents.stepOnTrail?.(player, pair, part);
const charges = (player) => player.getPacketSender().getVarbit(varbit(TRAIL_XP));

function activateTrail(player, ent) {
  const pair = { ent, parts: [true, true] };
  stepOnTrail(player, pair, 0);
  stepOnTrail(player, pair, 1);
  return pair;
}

function prepareOfferingTotem(player, woodIndex = 1) {
  setAnimals(player, [1, 3, 4]);
  carvedTotem(player, woodIndex, [1, 3, 4]);
  State.set(player, SITE, { decorations: 4 });
}

test("ent trails activate only after both distinct flowers of the same pair", () => {
  const player = createPlayer();
  const ent = { destination: SITE };
  const first = { ent, parts: [true, false] };
  const second = { ent: { destination: 4 }, parts: [true, true] };
  stepOnTrail(player, first, 0);
  stepOnTrail(player, first, 0);
  stepOnTrail(player, first, 1);
  stepOnTrail(player, second, 1);
  assert.equal(charges(player), 0, "repeated, absent, or other-pair flower gives no charge");
  first.parts[1] = true;
  stepOnTrail(player, first, 1);
  assert.equal(charges(player), 4);
  stepOnTrail(player, first, 0);
  stepOnTrail(player, first, 1);
  assert.equal(player.messages.filter((message) => message.includes(TRAIL_NOTICE)).length, 1);
});

test("ent trails double offerings once for the associated ent and keep ordinary visit durability", () => {
  const player = createPlayer();
  const ent = { destination: SITE };
  const ordinary = { destination: SITE };
  prepareOfferingTotem(player, 3);
  activateTrail(player, ent);
  Ents.visitAll(player, [ordinary]);
  assert.deepEqual([site(player, "points"), site(player, "decay")], [10, 3]);
  Ents.visitAll(player, [ent]);
  assert.deepEqual([site(player, "points"), site(player, "decay")], [30, 2]);
  Ents.visitAll(player, [ent]);
  assert.deepEqual([site(player, "points"), site(player, "decay")], [40, 1]);
});

test("ent trails expire after three empty sites and skip a carved totem without decorations", () => {
  const player = createPlayer();
  const ent = { destination: SITE };
  carvedTotem(player, 3, [1, 3, 4]);
  setAnimals(player, [1, 3, 4]);
  activateTrail(player, ent);
  Ents.visitAll(player, [ent]);
  assert.equal(site(player, "points"), 2, "a bare carved totem leaves the buff available");
  for (const destination of [4, 5]) {
    ent.destination = destination;
    Ents.visitAll(player, [ent]);
  }
  ent.destination = SITE;
  prepareOfferingTotem(player, 3);
  Ents.visitAll(player, [ent]);
  assert.equal(site(player, "points"), 22, "two empty sites leave the buff available");
  activateTrail(player, ent);
  for (const destination of [4, 5, 6]) {
    ent.destination = destination;
    Ents.visitAll(player, [ent]);
  }
  ent.destination = SITE;
  Ents.visitAll(player, [ent]);
  assert.equal(site(player, "points"), 32, "the third empty site expires the buff");
});

test("ent trails boost exactly four successful build or carve actions and a fresh pair resets charges", () => {
  const player = createPlayer({ items: [item("oak_logs"), item("oak_logs"), item("knife")] });
  const ent = { destination: SITE };
  activateTrail(player, ent);
  click(player, "Totem site", "Build");
  ticks(1);
  assert.equal(charges(player), 3);
  assert.equal(player.xp.fletching, 14.375);
  activateTrail(player, { destination: 4 });
  assert.equal(charges(player), 4);
  for (const animal of ["a", "c", "d"]) {
    player.menu().execute(obj(`ent_totems_animal_icon_${animal}`));
    ticks(2);
  }
  assert.equal(charges(player), 1);
  State.collapse(player, SITE);
  click(player, "Totem site", "Build");
  ticks(1);
  assert.equal(charges(player), 0);
  assert.equal(player.xp.fletching, 5 * 14.375);
  player.menu().execute(obj("ent_totems_animal_icon_a"));
  assert.equal(player.xp.fletching, 5 * 14.375 + 12.5);
  ticks(2);

  const inspired = ["spam", "Your connection to the ents inspires your carving."];
  const faded = ["spam", "Your connection to the ents fades."];
  const boostedXp = ["xp", "fletching", 14.375];
  const events = player.actionEvents.filter(([type, text]) => type !== "game" || !text.includes(TRAIL_NOTICE));
  assert.deepEqual(events, [
    inspired, boostedXp, ["game", "You erect an oak totem."],
    inspired, boostedXp, ["spam", "You carve a buffalo into the totem."],
    inspired, boostedXp, ["spam", "You carve an eagle into the totem."],
    inspired, boostedXp, ["game", "You finish carving the totem."],
    inspired, faded, boostedXp, ["game", "You erect an oak totem."],
    ["xp", "fletching", 12.5], ["spam", "You carve a buffalo into the totem."],
  ]);
});

test("ent trail indicators and XP charges do not leak into the saved totem snapshot", () => {
  const player = createPlayer();
  const sender = player.getPacketSender();
  const transmit = CacheDefinitions.getVarpId("ent_totems_transmit_1");
  const unrelatedBit = 1 << 11;
  sender.sendConfig(transmit, unrelatedBit);
  activateTrail(player, { destination: SITE });
  State.erect(player, SITE, 1);
  assert.equal(charges(player), 4, "saving keeps the live XP charges");
  assert.equal(player.getAttribute("vale-totems:varps").ent_totems_transmit_1, unrelatedBit);
});

function claimSlots(items) {
  return {
    getItems: () => items.map(item => ({ getId: () => item?.id ?? -1, getMeta: () => null })),
    getEmptySlot: () => items.indexOf(null),
    get: slot => items[slot],
    getAddableAmount: item => item.getAmount(),
    add(item) { this.adds(item.getId(), item.getAmount()); },
  };
}

test("a PIN resume belongs to one claim and cannot collect from another tile", t => {
  const api = Shared.api();
  const resumes = [];
  t.mock.method(api, "emitCustomEvent", (name, event) => {
    if (name !== "bank-pin:guard") return;
    event.locked = true;
    resumes.push(event.resume);
  });
  const player = createPlayer();
  State.set(player, SITE, { points: 20 });
  click(player, "Offerings", "Claim", SITE_OFFERINGS);
  click(player, "Offerings", "Claim", SITE_OFFERINGS);
  resumes[0]();
  ticks(1);
  assert.equal(resumes.length, 2);
  assert.equal(site(player, "points"), 20);
  player.step(1, 0);
  resumes[1]();
  ticks(1);
  assert.equal(resumes.length, 2);
  assert.equal(site(player, "points"), 20);
  assert.equal(player.getInventory().getAmount(obj("ent_totems_loot")), 0);
});

test("a modifier cannot clear a refreshed pile or award a fractional stack", t => {
  const api = Shared.api();
  const player = createPlayer();
  let calls = 0;
  t.mock.method(api, "emitCustomEvent", (name, event) => {
    if (name !== "minigame:points") return;
    if (++calls === 1) State.set(player, SITE, { points: 40 });
    else event.points = 0.5;
  });
  State.set(player, SITE, { points: 20 });
  for (let attempt = 1; attempt <= 2; attempt++) {
    click(player, "Offerings", "Claim", SITE_OFFERINGS);
    ticks(1);
    assert.equal(calls, attempt);
    assert.equal(site(player, "points"), 40);
    assert.equal(player.getInventory().getAmount(obj("ent_totems_loot")), 0);
  }
});
