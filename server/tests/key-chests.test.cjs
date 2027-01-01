// Run after `yarn build`: node --test tests/key-chests.test.cjs
// Key chests against the real cache: data, loot rolls, fish, key halves, enhanced key (docs/key-chests.md).
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
CachePipeline.initialize();
const { PluginManager } = require("../dist/plugins/PluginManager");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { Skill } = require("../dist/game/model/Skill");

const KeyChests = require("../plugins/objects/KeyChests.plugin");
const Data = require("../plugins/objects/keychests/Data.KeyChests");
const Loot = require("../plugins/objects/keychests/Loot.KeyChests");
const CrystalKey = require("../plugins/objects/keychests/CrystalKey.KeyChests");

const core = PluginManager.getCoreApi();
const objects = new Map();
const itemOnItem = [];
const itemOnObject = [];
const events = [];
/** Handlers a test adds for an event the chests emit ("drops:rolled"); the rest are only recorded. */
const handlers = new Map();
KeyChests.register({
  core,
  persistAttribute() {},
  emitCustomEvent: (name, payload) => {
    events.push([name, payload]);
    for (const handler of handlers.get(name) ?? []) handler(payload);
  },
  onObjectInteraction: (name, options) => objects.set(name, { ...objects.get(name), ...options }),
  onItemOnObject: (item, object, fn) => itemOnObject.push([item, object, fn]),
  onItemOnItem: (a, b, fn) => itemOnItem.push([a, b, fn]),
  onCustomEvent() {},
  onPlayerLogout: (handler) => PluginManager.createApi("KeyChests").onPlayerLogout(handler),
  onServerShutdown: (handler) => PluginManager.createApi("KeyChests").onServerShutdown(handler),
});

const obj = (name) => CacheDefinitions.getObjId(name);
const chest = (key) => Data.get().chests.find((entry) => entry.key === key);
/** A fixed sequence of random numbers, then 0.5. */
const randoms = (...values) => () => (values.length ? values.shift() : 0.5);

test("every chest, key and loot item is in the cache, and each main table fits its roll", () => {
  for (const entry of Data.get().chests) {
    assert.ok(entry.locId != null, entry.name);
    // The Ancient Vault's chest is the multiloc; what it shows after Desert Treasure II has the name and the option.
    const shown = CacheDefinitions.getObject(entry.gemChest ? CacheDefinitions.getLocId("dt2_vault_quartz_chest_multi_op") : entry.locId);
    assert.equal(shown.name, ["Crystal chest", "Sinister chest"].includes(entry.name) ? "Closed chest" : entry.name);
    const total = entry.loot.main.reduce((sum, row) => sum + row.weight, 0);
    if (entry.loot.outOf != null) assert.ok(total <= entry.loot.outOf, `${entry.name}: ${total} > ${entry.loot.outOf}`);
    for (const name of ["Unlock", "Open"]) {
      if (shown.actions.includes(name)) assert.ok(objects.get(shown.name)?.[name], `${entry.name} ${name}`);
    }
  }
  assert.equal(Data.get().chests.find((entry) => entry.key === "larranBig").loot.main.reduce((sum, row) => sum + row.weight, 0), 60);
});

test("the H.A.M. small chests: each its own key (Wiki: Small chest), one open loc, the recorded lines and the Wiki's 150", () => {
  const ham = { hamSteel: ["dttd_ham_chest_1", "dttd_key_1", "steel"], hamBronze: ["dttd_ham_chest_2", "dttd_key_2", "bronze"],
    hamSilver: ["dttd_ham_chest_3", "dttd_key_3", "silver"], hamIron: ["dttd_ham_chest_4", "dttd_key_4", "iron"] };
  for (const [key, [loc, keyName, metal]] of Object.entries(ham)) {
    const entry = chest(key);
    assert.equal(entry.locId, CacheDefinitions.getLocId(loc), key);
    assert.equal(entry.keyId, obj(keyName), key);
    assert.equal(CacheDefinitions.getItem(entry.keyId).name.toLowerCase(), `${metal} key`, key);
    assert.equal(entry.openLocId, CacheDefinitions.getLocId("dttd_ham_chest_open"), key);
    // YouTube 2023 (https://www.youtube.com/watch?v=m8FpSbzquxo): the wrong-key line, the find lines, open four ticks.
    assert.equal(entry.locked, "You don't have the right key for that chest.");
    assert.equal(entry.unlockLine, undefined, `${key}: no unlock line`);
    assert.equal(entry.lootLine, `Your ${metal} key breaks in the lock.`);
    assert.deepEqual([entry.findLines, entry.openTicks], [true, 4], key);
    assert.equal(entry.loot.outOf, 150);
    assert.deepEqual(entry.loot.main.map((row) => row.weight), [75, 6, 2, 3, 5, 6, 4, 6, 2, 5, 2, 5, 4, 4, 6, 2, 3, 3, 3, 4], key);
    assert.ok(itemOnObject.some(([item, object]) => item === CacheDefinitions.getItem(entry.keyId).name && object === "Small chest"), key);
  }
  assert.ok(objects.get("Small chest")?.Open, "Small chest Open is hooked");
  const coins = Loot.roll(chest("hamSteel"), 1, randoms(0, 0.5));
  assert.deepEqual(coins.map((drop) => [drop.itemId, drop.amount]), [[obj("coins"), 50]]);
  assert.deepEqual(Loot.roll(chest("hamSteel"), 1, randoms(0, 0)), [], "a roll of 0 coins gives nothing");
  const four = Loot.roll(chest("hamIron"), 1, randoms(81 / 150));
  assert.deepEqual(four.map((drop) => drop.itemId), ["diamond", "strung_sapphire_amulet", "sapphire_necklace", "sapphire_ring"].map(obj));
  assert.deepEqual(Loot.roll(chest("hamBronze"), 1, randoms(84 / 150)).map((drop) => drop.itemId), [obj("ruby_necklace")]);
  assert.deepEqual(Loot.roll(chest("hamSilver"), 1, randoms(130 / 150)).map((drop) => drop.itemId), [obj("gold_necklace")],
    "the table's gold necklace, not the price formula's gold amulet");
  // The other chests keep their lines, no find lines and how long they show open.
  for (const key of ["crystal", "brimstone", "elven", "moon"]) {
    assert.deepEqual([chest(key).unlockLine, chest(key).lootLine], ["You unlock the chest with your key.", "You find some treasure in the chest!"], key);
  }
  for (const entry of Data.get().chests.filter((entry) => !entry.key.startsWith("ham"))) {
    assert.equal(entry.findLines, undefined, entry.key);
    assert.equal(entry.openTicks, { moon: 2, sinister: 8 }[entry.key], entry.key);
  }
});

test("the crystal chest always gives an uncut dragonstone; spinach roll with 2,000 coins on 34/128", () => {
  const drops = Loot.roll(chest("crystal"), 1, randoms(0));
  assert.deepEqual(drops.map((drop) => [drop.itemId, drop.amount]), [[obj("uncut_dragonstone"), 1], [obj("spinach_roll"), 1], [obj("coins"), 2000]]);
  const nothing = Loot.roll(chest("crystal"), 1, randoms(127 / 128));
  assert.deepEqual(nothing.map((drop) => drop.itemId), [obj("uncut_dragonstone")], "17/128 is nothing more");
});

test("a pre-roll that hits is the whole reward", () => {
  const drops = Loot.roll(chest("brimstone"), 99, randoms(0, 0));
  assert.deepEqual(drops.map((drop) => drop.itemId), [obj("broken_dragon_hasta")]);
  const elven = Loot.roll(chest("elven"), 99, randoms(0.5, 0, 0));
  assert.deepEqual(elven.map((drop) => drop.itemId), [obj("dragonstone_helmet")]);
});

test("the Elven chest's key halves come with coins and one half", () => {
  const drops = Loot.roll(chest("elven"), 1, randoms(0.5, 0.5, 0, 0.5, 0.9));
  assert.deepEqual(drops.map((drop) => drop.itemId), [obj("uncut_dragonstone"), obj("coins"), obj("keyhalf1")]);
  assert.ok(drops[1].amount >= 10000 && drops[1].amount <= 15000);
});

test("fish: none of the shark-table fish below 17 Fishing; big chest amounts are half again", () => {
  for (let i = 0; i < 500; i++) {
    const fish = Loot.rollFish(1, 1, Math.random);
    assert.ok([obj("raw_monkfish"), obj("raw_swordfish"), obj("raw_tuna"), obj("raw_lobster")].includes(fish.itemId));
  }
  assert.equal(Loot.successChance(-10, 20, 1), 0);
  assert.equal(Loot.successChance(-10, 20, 99), 21 / 256);
  const lure = Loot.rollFish(99, 1.5, randoms(0, 0.99, 0));
  assert.deepEqual([lure.itemId, lure.amount], [obj("shark_lure"), Math.floor(80 * 1.5 * 2)]);
  const manta = Loot.rollFish(99, 1.5, randoms(0, 0, 0));
  assert.deepEqual([manta.itemId, manta.amount, manta.noted], [obj("raw_mantaray"), 120, true]);
});

function createPlayer({ smithing = 99, crafting = 99, items = [] } = {}) {
  const inventory = new Map(items);
  const messages = [];
  const xp = [];
  const player = {
    messages,
    xp,
    inventory,
    menu: null,
    statements: [],
    sendMessage: (message) => messages.push(message),
    performAnimation() {},
    getPacketSender: () => ({ sendSound() {}, sendCreationMenu: (menu) => { player.menu = menu; } }),
    getDialogueManager: () => ({ startDialogues: (chain) => player.statements.push(chain) }),
    getSkillManager: () => ({
      getCurrentLevel: (skill) => (skill === Skill.SMITHING ? smithing : skill === Skill.CRAFTING ? crafting : 99),
      addExperiences: (skill, amount) => xp.push([skill, amount]),
    }),
    getInventory: () => ({
      getAmount: (id) => inventory.get(id) ?? 0,
      delete: (id, amount) => inventory.set(id, (inventory.get(id) ?? 0) - amount),
      adds: (id, amount) => inventory.set(id, (inventory.get(id) ?? 0) + amount),
      deleteAtSlot() {},
    }),
  };
  return player;
}

test("the key halves join into a crystal key; the noted halves don't", () => {
  const player = createPlayer();
  assert.equal(CrystalKey.joinHalves({ player, usedItemId: obj("cert_keyhalf1"), usedWithItemId: obj("keyhalf2") }), false);
  CrystalKey.joinHalves({ player, usedItemId: obj("keyhalf1"), usedWithItemId: obj("keyhalf2"), usedItemSlot: 0, usedWithItemSlot: 1 });
  assert.equal(player.inventory.get(obj("crystal_key")), 1);
  assert.deepEqual(player.messages, ["You join the two halves of the key together."]);
  assert.ok(itemOnItem.some(([a, b]) => a === "Loop half of key" && b === "Tooth half of key"));
});

test("the Prifddinas singing bowl sings enhanced crystal keys at 80 Smithing and Crafting", () => {
  const bowl = CacheDefinitions.getLocId("prif_singing_bowl");
  const keys = [[obj("crystal_key"), 2], [obj("prif_crystal_shard"), 25]];
  assert.equal(CrystalKey.singCrystal({ player: createPlayer(), objectId: CacheDefinitions.getLocId("gauntlet_singing_bowl") }), false);
  const empty = createPlayer();
  CrystalKey.singCrystal({ player: empty, objectId: bowl });
  assert.equal(empty.menu, null);
  assert.equal(empty.statements.length, 1);
  const low = createPlayer({ smithing: 79, items: keys });
  CrystalKey.singCrystal({ player: low, objectId: bowl });
  assert.equal(low.menu, null);
  const player = createPlayer({ items: keys });
  CrystalKey.singCrystal({ player, objectId: bowl });
  assert.ok(player.menu);
  player.menu.execute(obj("prif_crystal_key"), 28);
  assert.equal(player.inventory.get(obj("prif_crystal_key")), 2, "as many as the shards allow");
  assert.equal(player.inventory.get(obj("prif_crystal_shard")), 5);
  assert.equal(player.inventory.get(obj("crystal_key")), 0);
  assert.deepEqual(player.xp, [[Skill.SMITHING, 1000], [Skill.CRAFTING, 1000]]);
});

test("the Grubby Chest: two food rolls, a potion roll, a main roll and 1/25 egg sacs; Open and Check are hooked", () => {
  const grubby = chest("grubby");
  assert.ok(objects.get("Grubby Chest")?.Open && objects.get("Grubby Chest")?.Check);
  assert.equal(grubby.keyId, 23499);
  assert.deepEqual(grubby.loot.tables.map((table) => table.main.reduce((sum, row) => sum + row.weight, 0) === table.outOf), [true, true, true]);
  // food 0 (4 sharks) twice, potion 0 (the super set), main 0 (law runes), no egg sac.
  const drops = Loot.roll(grubby, 99, randoms(0, 0, 0, 0, 0.99, 0.99));
  assert.deepEqual(drops.map((drop) => [drop.itemId, drop.amount]), [
    [obj("shark"), 4], [obj("shark"), 4],
    [obj("2dose2attack"), 1], [obj("2dose2strength"), 1], [obj("2dose2defense"), 1],
    [obj("lawrune"), 200],
  ]);
  assert.ok(!drops.some((drop) => drop.bonus));
  const sac = Loot.roll(grubby, 99, randoms(0, 0, 0, 0, 0, 0.99));
  assert.deepEqual(sac.at(-1), { itemId: obj("hosdun_orange_egg_sac"), amount: 1, noted: false, bonus: true });
  const noted = Loot.roll(grubby, 99, randoms(0, 0, 0, 0.7, 0.99, 0.99));
  assert.equal(noted.at(-1).noted, true, "dragon bones come noted");
});

test("the Grubby Chest's box shows the transcript's two pictures (Wiki Transcript:Grubby Chest)", () => {
  const Chests = require("../plugins/objects/keychests/Chests.KeyChests");
  const grubby = chest("grubby");
  const box = (drops) => {
    const player = createPlayer();
    Chests.showItemBox(grubby, player, drops);
    const first = player.statements[0].getDialogues().get(0);
    return [first.getItemIds(), first.getText()];
  };
  assert.deepEqual(box([{ itemId: obj("coins"), amount: 1 }]),
    [[obj("shark"), obj("dragonhide_red")], "You find treasure and supplies within the chest."]);
  assert.deepEqual(box([{ itemId: obj("coins"), amount: 1 }, { itemId: obj("hosdun_blue_egg_sac"), amount: 1, bonus: true }]),
    [[obj("hosdun_orange_egg_sac"), obj("hosdun_blue_egg_sac")], "You find treasure, supplies, and a weirdly coloured egg sac within the chest."]);
});

// The Zombie Pirate's Locker (Wiki: Zombie Pirate's Locker; docs/key-chests.md).
const Chests = require("../plugins/objects/keychests/Chests.KeyChests");
const OPENED = "key-chests:zombie-pirate-locker-opened";
const locker = () => chest("zombiePirateLocker");

function createLockerPlayer({ key = 1, free = 27, amulet = null } = {}) {
  const inventory = new Map(key ? [[obj("zombie_pirate_wildy_key"), key]] : []);
  const player = {
    inventory,
    added: [],
    messages: [],
    sounds: [],
    animations: [],
    attributes: new Map(),
    sendMessage: (message) => player.messages.push(message),
    /** A typed line, recorded as "spam: <line>" when it goes out as spam. */
    spam: (type, message) => player.messages.push(type === core.ChatType.SPAM ? `spam: ${message}` : `${type}: ${message}`),
    performAnimation: (animation) => player.animations.push(animation.getId()),
    getAttribute: (name) => player.attributes.get(name),
    setAttribute: (name, value) => player.attributes.set(name, value),
    getPacketSender: () => ({ sendSound: (id) => player.sounds.push(id), sendVarbit() {}, sendTypedMessage: (type, message) => player.spam(type, message) }),
    getEquipment: () => ({ getItems: () => [null, null, amulet == null ? null : { getId: () => amulet }] }),
    getSkillManager: () => ({ getMaxLevel: () => 99 }),
    getInventory: () => ({
      contains: (id) => (inventory.get(id) ?? 0) > 0,
      deleteNumber: (id, amount) => inventory.set(id, (inventory.get(id) ?? 0) - amount),
      getFreeSlots: () => free,
      forceAdd: (_player, item) => player.added.push([item.getId(), item.getAmount()]),
      refreshItems() {},
    }),
  };
  return player;
}

function lockerObject() {
  const location = new core.Location(3368, 3637, 0);
  return { getLocation: () => location, getType: () => 10, getFace: () => 0 };
}

/**
 * Runs the server's tasks for n ticks, recording the chest's loc swaps instead of placing them: the
 * id swapped in place, or "registered <id>" for a loc added on top.
 */
function ticks(n, registered = []) {
  const { register, replaceInPlace } = core.ObjectManager;
  core.ObjectManager.register = (object) => registered.push(`registered ${object.getId()}`);
  core.ObjectManager.replaceInPlace = (_outgoing, incoming) => registered.push(incoming.getId());
  try {
    for (let i = 0; i < n; i++) core.TaskManager.process();
  } finally {
    Object.assign(core.ObjectManager, { register, replaceInPlace });
  }
}

/** Math.random as these numbers, then 0.5, while `fn` runs. */
function withRandom(values, fn) {
  const real = Math.random;
  Math.random = randoms(...values);
  try {
    fn();
  } finally {
    Math.random = real;
  }
}

test("the locker's table is the Wiki's 173, after a 1/275 teleport anchoring scroll", () => {
  const entry = locker();
  assert.deepEqual([entry.locId, entry.openLocId, entry.keyId], [53222, 53223, 29449]);
  assert.equal(CacheDefinitions.getObject(entry.locId).name, "Zombie Pirate's Locker");
  assert.equal(entry.loot.main.reduce((sum, row) => sum + row.weight, 0), 173);
  assert.equal(entry.loot.outOf, 173);
  assert.ok(objects.get("Zombie Pirate's Locker")?.Open);
  assert.ok(itemOnObject.some(([item, object]) => item === "Zombie pirate key" && object === "Zombie Pirate's Locker"));
  assert.deepEqual(Loot.roll(entry, 99, randoms(0)), [{ itemId: obj("wilderness_blip_blocking_scroll"), amount: 1, noted: false, preRoll: true }]);
  assert.equal(Loot.roll(entry, 99, randoms(1 / 275))[0].preRoll, undefined, "1/275 exactly");
  // Past the scroll: the first row (60-120 blood runes), the last (10-20 adamant seeds), a noted row.
  assert.deepEqual(Loot.roll(entry, 99, randoms(0.5, 0, 0)).map((drop) => [drop.itemId, drop.amount]), [[obj("bloodrune"), 60]]);
  assert.deepEqual(Loot.roll(entry, 99, randoms(0.5, 172.5 / 173, 0.99)).map((drop) => [drop.itemId, drop.amount]), [[obj("adamant_seed"), 20]]);
  assert.deepEqual(Loot.roll(entry, 99, randoms(0.5, 120.5 / 173, 0)).map((drop) => [drop.itemId, drop.amount, drop.noted]), [[obj("blighted_4dose2restore"), 2, true]]);
});

test("a league's boosted drops raise a pre-roll's chance by the rule's multiplier", () => {
  const entry = locker();
  const scroll = [{ pattern: /^Teleport anchoring scroll$/i, multiplier: 5 }];
  assert.equal(Loot.roll(entry, 99, randoms(4.9 / 275), scroll)[0].preRoll, true);
  assert.equal(Loot.roll(entry, 99, randoms(4.9 / 275))[0].preRoll, undefined);
  assert.equal(Loot.roll(entry, 99, randoms(4.9 / 275), [{ pattern: /^Coins$/, multiplier: 5 }])[0].preRoll, undefined);
});

test("the locker's lines: the loot, and the count in red, once and N times", () => {
  const entry = locker();
  assert.equal(Chests.lootMessage(entry, [{ itemId: obj("coins"), amount: 11714 }]), "You loot the locker and receive <col=ef1020>11,714 x Coins</col>.");
  const player = createLockerPlayer();
  player.attributes.set(OPENED, 1);
  assert.equal(Chests.countMessage(entry, player), "You've opened the Zombie Pirate's locker <col=ef1020>once</col>.");
  player.attributes.set(OPENED, 3);
  assert.equal(Chests.countMessage(entry, player), "You've opened the Zombie Pirate's locker <col=ef1020>3</col> times.");
  assert.equal(Chests.countMessage(chest("brimstone"), player), "You have opened the Brimstone chest 0 times.", "the other chests keep their plain count");
});

test("the locker refuses without a key, and with under two free slots keeps the key", () => {
  const none = createLockerPlayer({ key: 0 });
  Chests.openChest(locker(), none, lockerObject());
  assert.deepEqual([none.messages, none.sounds, none.animations], [["You don't have the key for this locker."], [], []]);
  const full = createLockerPlayer({ free: 1 });
  Chests.openChest(locker(), full, lockerObject());
  ticks(3);
  assert.deepEqual([full.messages, full.sounds, full.animations], [["You'll need two free inventory slots to loot the locker."], [], []]);
  assert.equal(full.inventory.get(obj("zombie_pirate_wildy_key")), 1);
});

test("opening the locker: animation and sound 58, the key and the open locker, the animation again, then sound 51 and the loot", () => {
  const player = createLockerPlayer({ key: 2 });
  const registered = [];
  const openchest = CacheDefinitions.getSeqId("human_openchest");
  events.length = 0;
  withRandom([0.5, 0, 0], () => {
    Chests.openChest(locker(), player, lockerObject());
    assert.deepEqual([player.animations, player.sounds, player.messages], [[openchest], [58], []]);
    ticks(1, registered);
    assert.equal(player.inventory.get(obj("zombie_pirate_wildy_key")), 1, "one key goes");
    assert.deepEqual(registered, [53223]);
    ticks(1, registered);
    assert.deepEqual([player.animations, player.added], [[openchest, openchest], []]);
    ticks(1, registered);
  });
  assert.deepEqual(player.sounds, [58, 51]);
  assert.deepEqual(registered, [53223, 53222]);
  assert.deepEqual(player.added, [[obj("bloodrune"), 60]]);
  assert.deepEqual(player.messages, [
    "You loot the locker and receive <col=ef1020>60 x Blood rune</col>.",
    "You've opened the Zombie Pirate's locker <col=ef1020>once</col>.",
  ]);
  assert.equal(player.attributes.get(OPENED), 1);
  assert.equal(player.attributes.get(Chests.OPENING_ATTRIBUTE), false);
  const event = (name) => events.find(([emitted]) => emitted === name)?.[1];
  assert.equal(event("drops:chance").source, "Zombie Pirate's Locker");
  assert.equal(event("chests:opened").chest, "Zombie Pirate's Locker");
  assert.deepEqual(event("drops:received").drops.map((drop) => drop.itemId), [obj("bloodrune")]);
});

test("the amulet of avarice notes the locker's loot, but not the scroll", () => {
  const avarice = obj("wild_cave_amulet");
  const player = createLockerPlayer({ amulet: avarice });
  // Past the scroll, onto the Rune battleaxe row (2 x, which the amulet notes).
  withRandom([0.5, 44.5 / 173], () => {
    Chests.openChest(locker(), player, lockerObject());
    ticks(3);
  });
  assert.deepEqual(player.added, [[core.ItemDefinition.forId(obj("rune_battleaxe")).getNoteId(), 2]]);
  const plain = createLockerPlayer();
  withRandom([0.5, 44.5 / 173], () => {
    Chests.openChest(locker(), plain, lockerObject());
    ticks(3);
  });
  assert.deepEqual(plain.added, [[obj("rune_battleaxe"), 1], [obj("rune_battleaxe"), 1]], "unnoted, one per slot");
  const scroll = createLockerPlayer({ amulet: avarice });
  withRandom([0], () => {
    Chests.openChest(locker(), scroll, lockerObject());
    ticks(3);
  });
  assert.deepEqual(scroll.added, [[obj("wilderness_blip_blocking_scroll"), 1]]);
});

// The moon key chest in the Ruins of Tapoyauik (Wiki: Chest (moon key); rsprox local 1001308).
const moon = () => chest("moon");

function createMoonPlayer({ key = 1 } = {}) {
  const player = createLockerPlayer({ key: 0 });
  if (key) player.inventory.set(obj("varlamore_key"), key);
  player.performAnimation = (animation) => player.animations.push([animation.getId(), animation.getDelay?.() ?? animation.delay]);
  player.getPacketSender = () => ({ sendSound: (id, _loops, delay) => player.sounds.push([id, delay]), sendVarbit() {}, sendTypedMessage: (type, message) => player.spam(type, message) });
  return player;
}

test("the moon key chest: the Wiki's 107-part table, 1/5,000 onyx then 1/500 helmet, splinters every time", () => {
  assert.equal(moon().locId, CacheDefinitions.getLocId("varlamore_moon_chestclosed"));
  assert.equal(moon().loot.main.reduce((sum, row) => sum + row.weight, 0), 107);
  const onyx = Loot.roll(moon(), 1, randoms(0));
  assert.deepEqual(onyx.map((drop) => [drop.itemId, drop.amount]), [[obj("sunfiresplinter"), 250], [obj("uncut_onyx"), 1]]);
  const helmet = Loot.roll(moon(), 1, randoms(0.5, 0));
  assert.deepEqual(helmet.map((drop) => drop.itemId), [obj("sunfiresplinter"), obj("moon_helmet")]);
  const main = Loot.roll(moon(), 1, randoms(0.5, 0.5, 0));
  assert.deepEqual(main.map((drop) => [drop.itemId, drop.amount]), [[obj("sunfiresplinter"), 250], [obj("dragonstone"), 1]]);
  const legs = Loot.roll(moon(), 1, randoms(0.5, 0.5, 20 / 107));
  assert.deepEqual(legs.slice(1).map((drop) => [drop.itemId, drop.amount, drop.noted]), [[obj("dragon_platelegs"), 2, true]]);
  const last = Loot.roll(moon(), 1, randoms(0.5, 0.5, 106 / 107));
  assert.deepEqual(last.slice(1).map((drop) => drop.itemId), [obj("spinach_roll")]);
  assert.equal(Loot.roll(chest("elven"), 1, randoms(0)).length, 1, "other chests' pre-rolls stay the whole reward");
});

/** Records what the inventory holds of `itemId` and of everything given as each line goes out. */
function heldAtLines(player, itemId) {
  const held = new Map();
  const told = player.sendMessage;
  player.sendMessage = (message) => {
    held.set(message, [player.inventory.get(itemId) ?? 0, player.added.length]);
    told(message);
  };
  return held;
}

test("opening the moon key chest: sound 77 and the unlock line as spam, then the loot line, the key, the loot and sound 76, and the chest open for two ticks", () => {
  const player = createMoonPlayer({ key: 2 });
  const held = heldAtLines(player, obj("varlamore_key"));
  const registered = [];
  const openchest = CacheDefinitions.getSeqId("human_openchest");
  const closed = CacheDefinitions.getLocId("varlamore_moon_chestclosed");
  const openLoc = CacheDefinitions.getLocId("varlamore_moon_chestopen");
  withRandom([0.5, 0.5, 0], () => {
    Chests.openChest(moon(), player, lockerObject());
    assert.deepEqual([player.animations, player.sounds, player.messages], [[[openchest, 10]], [[77, 10]], ["spam: You unlock the chest with your key."]]);
    ticks(1, registered);
  });
  assert.equal(player.inventory.get(obj("varlamore_key")), 1, "one key goes");
  assert.deepEqual(player.sounds, [[77, 10], [76, 45]]);
  assert.deepEqual(player.added, [[obj("sunfiresplinter"), 250], [obj("dragonstone"), 1]]);
  assert.deepEqual(player.messages.slice(1), ["You find some treasure in the chest!"]);
  assert.deepEqual(held.get("You find some treasure in the chest!"), [2, 0], "the loot line goes out before the key and the loot");
  assert.deepEqual(registered, [openLoc]);
  ticks(1, registered);
  assert.deepEqual(registered, [openLoc], "still open a tick later");
  ticks(1, registered);
  assert.deepEqual(registered, [openLoc, closed]);
  assert.equal(player.attributes.get(Chests.OPENING_ATTRIBUTE), false);
  // The league's two moon chest tasks read the chest's data key (its in-game name is just "Chest").
  const opened = events.filter(([name]) => name === "chests:opened").map(([, payload]) => [payload.chest, payload.key]);
  assert.deepEqual(opened.at(-1), ["Chest", "moon"]);
});

test("opening the brimstone chest (rsprox 2962): the unlock line as spam, then the loot line before the key and the loot change the inventory, and its varbit open for a tick", () => {
  const brimstone = chest("brimstone");
  const player = createLockerPlayer({ key: 0 });
  player.getDisplayName = () => "opener";
  player.inventory.set(brimstone.keyId, 1);
  const held = heldAtLines(player, brimstone.keyId);
  const varbits = [];
  player.getPacketSender = () => ({ sendSound() {}, sendVarbit: (id, value) => varbits.push([id, value]), sendTypedMessage: (type, message) => player.spam(type, message) });
  withRandom([], () => {
    Chests.openChest(brimstone, player, lockerObject());
    assert.deepEqual(player.messages, ["spam: You unlock the chest with your key."]);
    ticks(1);
  });
  assert.deepEqual(varbits, [[brimstone.varbitId, 1]], "the chest shows open");
  // The drop line comes here too: nothing in this file answers "drops:notices" (larrans-chest-announcement.test.cjs).
  assert.equal(player.messages[1], "You find some treasure in the chest!");
  assert.match(player.messages[2], /opener received a drop: /);
  assert.equal(player.messages.length, 3);
  assert.deepEqual(held.get("You find some treasure in the chest!"), [1, 0], "the line goes out before the key and the loot");
  assert.equal(player.inventory.get(brimstone.keyId), 0, "the key goes");
  assert.ok(player.added.length > 0, "the loot comes");
  ticks(1);
  assert.deepEqual(player.messages.slice(3), ["You have opened the Brimstone chest once."]);
  assert.deepEqual(varbits, [[brimstone.varbitId, 1], [brimstone.varbitId, 0]], "and closes");
});

test("the moon key chest's splinters and huasca seeds don't count towards the collection log; its other loot does", () => {
  const logged = (random) => {
    const player = createMoonPlayer({ key: 1 });
    const from = events.length;
    withRandom(random, () => {
      Chests.openChest(moon(), player, lockerObject());
      ticks(1, []);
    });
    const obtained = events.slice(from).filter(([name]) => name === "collection-log:obtain").map(([, { itemId }]) => itemId);
    return { added: player.added.map(([itemId]) => itemId), obtained };
  };
  // Huasca seeds are 10 of the 107 after 40 (Wiki trivia: they "will not contribute towards the collection log").
  const seeds = logged([0.5, 0.5, 40 / 107]);
  assert.deepEqual(seeds.added, [obj("sunfiresplinter"), obj("huasca_seed")], "both still given");
  assert.deepEqual(seeds.obtained, []);
  const helmet = logged([0.5, 0]);
  assert.deepEqual(helmet.added, [obj("sunfiresplinter"), obj("moon_helmet")]);
  assert.deepEqual(helmet.obtained, [obj("moon_helmet")]);
  const stone = logged([0.5, 0.5, 0]);
  assert.deepEqual(stone.obtained, [obj("dragonstone")]);
});

test("the moon key chest without a key: the Wiki's locked line, no sound; Open, the key and other chests", () => {
  const player = createMoonPlayer({ key: 0 });
  Chests.openChest(moon(), player, lockerObject());
  assert.deepEqual([player.messages, player.sounds, player.animations], [["The chest is securely locked."], [], []]);
  assert.ok(objects.get("Chest")?.Open, "Chest Open is hooked");
  assert.ok(itemOnObject.some(([item, object]) => item === "Moon key" && object === "Chest"));
  const other = CacheDefinitions.getLocId("chestclosed");
  assert.equal(objects.get("Chest").Open({ player, objectId: other, object: lockerObject() }), false, "other chests fall through");
  assert.equal(objects.get("Chest").Check({ player, objectId: moon().locId, object: lockerObject() }), false, "no count to check");
});

// The Ancient Vault's chest (Wiki: Chest (Ancient Vault), rev 15433152; rsprox 1827, 3168).
const QUARTZ = {
  quartzBlood: ["blood_quartz", [["dragon_platelegs", 1], ["dragon_dart_tip", 100], ["bloodrune", 500], ["potato_tuna+sweetcorn", 100, true], ["runite_ore", 20, true]]],
  quartzIce: ["ice_quartz", [["mistrune", 500], ["raw_seaturtle", 100, true], ["dragon_arrowheads", 100], ["dragon_platelegs", 1], ["runite_ore", 20, true]]],
  quartzShadow: ["shadow_quartz", [["raw_monkfish", 100, true], ["soulrune", 500], ["dragon_plateskirt", 1], ["steamrune", 500], ["runite_ore", 20, true]]],
  quartzSmoke: ["smoke_quartz", [["smokerune", 500], ["raw_mantaray", 100, true], ["dragon_bolts_unfeathered", 100], ["gold_ore", 400, true], ["dragon_javelin_head", 100]]],
};
const VAULT_CHEST = CacheDefinitions.getLocId("dt2_vault_quartz_chest_multi"), VAULT_CHEST_OPEN = CacheDefinitions.getLocId("dt2_vault_quartz_chest_open");
const NO_GEM = "The chest is securely locked. Rather than a key, it looks like gem could fit inside the lock...";

function createQuartzPlayer(keys) {
  ticks(10); // the chests that the tests above left open
  const player = createMoonPlayer({ key: 0 });
  for (const key of keys) player.inventory.set(obj(key), 1);
  player.boxes = [];
  player.getDialogueManager = () => ({
    startDialogues: (chain) => {
      const box = chain.getDialogues().get(0);
      player.boxes.push([box.getItemId?.() ?? null, box.getText()]);
    },
  });
  return player;
}

test("the Ancient Vault's chest: each quartz has its own five rewards, one in five each", () => {
  for (const [key, [quartz, rewards]] of Object.entries(QUARTZ)) {
    const entry = chest(key);
    assert.deepEqual([entry.locId, entry.openLocId, entry.keyId], [VAULT_CHEST, VAULT_CHEST_OPEN, obj(quartz)], key);
    assert.deepEqual([entry.loot.outOf, entry.loot.main.map((row) => row.weight)], [5, [1, 1, 1, 1, 1]], key);
    rewards.forEach(([item, amount, noted = false], index) => {
      assert.deepEqual(Loot.roll(entry, 1, randoms((index + 0.5) / 5)), [{ itemId: obj(item), amount, noted }], `${key} ${item}`);
    });
    const name = CacheDefinitions.getItem(entry.keyId).name;
    assert.ok(itemOnObject.some(([item, object]) => item === name && object === "Chest"), `${name} used on it`);
  }
  assert.ok(objects.get("Chest")?.Unlock);
});

test("opening it with a smoke quartz (rsprox 1827, ticks 564-566): the quartz first, then the line, the loot and its box, open for a tick", () => {
  const player = createQuartzPlayer(["smoke_quartz"]);
  const registered = [];
  const line = "You open the chest and find 400 gold ores inside!";
  withRandom([3.5 / 5], () => {
    Chests.openChest(chest("quartzSmoke"), player, lockerObject());
    assert.equal(player.inventory.get(obj("smoke_quartz")), 0, "gone with the click");
    assert.deepEqual([player.animations, player.sounds, player.messages], [[[CacheDefinitions.getSeqId("human_openchest"), 10]], [[52, 10]], []]);
    ticks(1, registered);
  });
  assert.deepEqual(player.messages, [`spam: ${line}`]);
  assert.deepEqual(player.added, [[core.ItemDefinition.forId(obj("gold_ore")).getNoteId(), 400]]);
  assert.deepEqual(player.sounds.slice(1), [[51, 15], [2582, 0]]);
  assert.deepEqual(player.boxes, [[obj("gold_ore"), line]]);
  assert.deepEqual(registered, [VAULT_CHEST_OPEN]);
  ticks(1, registered);
  assert.deepEqual(registered, [VAULT_CHEST_OPEN, VAULT_CHEST]);
  assert.equal(player.attributes.get(Chests.OPENING_ATTRIBUTE), false);
});

test("the chest without a quartz (rsprox 3168, tick 11202): the line as spam and in a box, with sound 2402", () => {
  const player = createQuartzPlayer([]);
  Chests.openChest(chest("quartzBlood"), player, lockerObject());
  assert.deepEqual([player.messages, player.boxes, player.sounds, player.animations], [[`spam: ${NO_GEM}`], [[null, NO_GEM]], [[2402, 0]], []]);
});

test("a logout while the chest opens gives the quartz back, and no loot", () => {
  const player = createQuartzPlayer(["ice_quartz"]);
  const registered = [];
  Chests.openChest(chest("quartzIce"), player, lockerObject());
  PluginManager.emitPlayerLogout({ player, username: "quartz" });
  assert.deepEqual(player.added, [[obj("ice_quartz"), 1]]);
  ticks(2, registered);
  assert.deepEqual([player.added.length, registered], [1, []]);
});

test("the moon key halves join into a moon key; a crystal half and a moon half don't", () => {
  const player = createPlayer();
  const sounds = [];
  player.getPacketSender = () => ({ sendSound: (id) => sounds.push(id) });
  assert.equal(CrystalKey.joinHalves({ player, usedItemId: obj("keyhalf1"), usedWithItemId: obj("varlamore_key_half_2") }), false);
  CrystalKey.joinHalves({ player, usedItemId: obj("varlamore_key_half_2"), usedWithItemId: obj("varlamore_key_half_1"), usedItemSlot: 3, usedWithItemSlot: 1 });
  assert.equal(player.inventory.get(obj("varlamore_key")), 1);
  assert.equal(player.inventory.get(obj("crystal_key")), undefined);
  assert.deepEqual([player.messages, sounds], [["You join the two halves of the key together."], []]);
});

test("a chest's loot passes through \"drops:rolled\" with the chest's name, and the chest gives what it holds after", () => {
  const player = createMoonPlayer({ key: 1 });
  const seen = [];
  // A content change in place (a league's finished items): the helmet becomes an uncut onyx.
  handlers.set("drops:rolled", [(event) => {
    seen.push(event.source);
    for (const drop of event.drops) if (drop.itemId === obj("moon_helmet")) drop.itemId = obj("uncut_onyx");
  }]);
  const from = events.length;
  try {
    withRandom([0.5, 0], () => {
      Chests.openChest(moon(), player, lockerObject());
      ticks(1, []);
    });
  } finally {
    handlers.delete("drops:rolled");
  }
  assert.deepEqual(seen, ["Chest"]);
  assert.deepEqual(player.added.map(([itemId]) => itemId), [obj("sunfiresplinter"), obj("uncut_onyx")]);
  const obtained = events.slice(from).filter(([name]) => name === "collection-log:obtain").map(([, { itemId }]) => itemId);
  assert.ok(obtained.includes(obj("uncut_onyx")), "the collection log gets the item given");
});

test("the sinister chest: the gas and its poison, then the key goes and the Wiki's nine noted herbs come; closed on tick 9", (t) => {
  const sinister = chest("sinister");
  assert.deepEqual([sinister.locId, sinister.openLocId, sinister.keyId], [377, 378, 993]);
  assert.ok(itemOnObject.some(([item, object]) => item === "Sinister key" && object === "Closed chest"));
  ticks(5); // the chests earlier tests left to close
  const poisoned = [];
  t.mock.method(core.CombatFactory, "poisonEntity", (_player, severity) => poisoned.push(severity));
  const player = createLockerPlayer({ key: 0 });
  Object.assign(player, { isPoisoned: () => true, isVenomed: () => false, getCombat: () => ({ getPoisonClock: () => ({ finished: () => true, resetPhase() {} }) }) });
  player.inventory.set(sinister.keyId, 2);
  const registered = [];
  Chests.openChest(sinister, player, lockerObject());
  ticks(1, registered);
  assert.deepEqual(player.messages, ["spam: You unlock the chest with your key.", "A foul gas seeps from the chest.", "You find a lot of herbs in the chest."]);
  assert.deepEqual(poisoned, [30], "severity 30: the first hit is 6");
  assert.equal(player.inventory.get(sinister.keyId), 1, "one key goes");
  const note = (name) => core.ItemDefinition.forId(obj(name)).getNoteId();
  const herbs = [["unidentified_ranarr", 3], ["unidentified_harralander", 2], ["unidentified_irit", 1], ["unidentified_avantoe", 1], ["unidentified_kwuarm", 1], ["unidentified_torstol", 1]];
  assert.deepEqual(player.added, herbs.map(([name, amount]) => [note(name), amount]));
  ticks(7, registered);
  assert.deepEqual(registered, [378], "still open on tick 8");
  ticks(1, registered);
  assert.deepEqual(registered, [378, 377]);

  const keyless = createLockerPlayer({ key: 0 });
  Chests.openChest(sinister, keyless, lockerObject());
  assert.deepEqual([keyless.messages, keyless.sounds, keyless.animations], [["This chest is securely locked shut."], [2402], []]);
});

/**
 * A real player opens `key`'s chest beside them, and leaves before the removals of tick `leave` (tasks run first, then
 * the logouts with their save, then the players' turns). `walkedUp` opens it from a task, as the arrive delay does.
 * `shutdown` saves them in place of a logout. Returns what they were saved with and what is left after the chest closed.
 */
function leaveWhileOpening(t, key, { leave, walkedUp = false, full = false, fullAtLeave = false, shutdown = false }) {
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const { PlayerSession } = require("../dist/net/PlayerSession");
  const { GameConstants } = require("../dist/game/GameConstants");
  const { ItemOnGroundManager } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");
  const { World } = core;
  const entry = chest(key);
  const DAGGER = core.ItemIdentifiers.DRAGON_DAGGER;
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setUsername("keychestleaver");
  player.setLocation(new core.Location(3222, 3218, 0));
  const inventory = player.getInventory();
  for (let slot = 0; slot < 28; slot++) inventory.setItem(slot, new core.Item(-1, 0));
  const fill = () => { while (inventory.getFreeSlots() > 0) inventory.add(new core.Item(DAGGER, 1)); };
  inventory.add(new core.Item(entry.keyId, 1));
  if (full) fill();
  World.getPlayers().add(player, false);
  t.after(() => { if (player.isRegistered()) World.getPlayers().remove(player); });

  const held = () => ({
    keys: inventory.getAmount(entry.keyId),
    loot: inventory.getValidItems().filter((item) => ![entry.keyId, DAGGER].includes(item.getId())).length,
  });
  const result = { saved: null, floor: [], locs: [] };
  const saves = GameConstants.PLAYER_PERSISTENCE;
  const mocks = [
    t.mock.method(saves, "save", (who) => { if (who === player) result.saved = held(); }),
    t.mock.method(saves, "cancelRequestedSave", () => {}),
    t.mock.method(ItemOnGroundManager, "registers", (_player, item) => { result.floor.push(item.getId()); }),
    t.mock.method(core.ObjectManager, "replaceInPlace", (_outgoing, incoming) => result.locs.push(incoming.getId())),
  ];
  World.process();
  events.length = 0;
  const location = new core.Location(3223, 3218, 0);
  const object = { getId: () => entry.locId, getLocation: () => location, getType: () => 10, getFace: () => 0, getPrivateArea: () => null };
  const open = () => Chests.openChest(entry, player, object);
  if (walkedUp) core.TaskManager.submit(new core.CountdownTask({}, 1, open));
  else open();
  for (let tick = 1; tick <= 6; tick++) {
    if (tick === leave && !shutdown) World.getRemovePlayerQueue().push(player);
    if (tick === leave && fullAtLeave) fill();
    World.process();
    if (tick !== leave || !shutdown) continue;
    PluginManager.emitServerShutdown({ timestamp: Date.now() });
    saves.save(player);
  }
  for (const mock of mocks) mock.mock.restore();
  assert.equal(player.isRegistered(), shutdown, "the logout went through");
  return { ...result, after: held(), opened: events.filter(([name]) => name === "chests:opened").length, player, entry };
}

test("a logout while a chest opens saves the key or the loot, never both, and the chest still closes", async (t) => {
  for (const [name, key, options, outcome] of [
    ["the crystal chest after a walk, on the tick it opens", "crystal", { leave: 1, walkedUp: true }, "key"],
    ["the same with a full inventory", "crystal", { leave: 1, walkedUp: true, full: true }, "key"],
    ["the crystal chest with the loot", "crystal", { leave: 1 }, "loot"],
    ["Larran's small chest before the loot", "larranSmall", { leave: 1 }, "key"],
    ["Larran's small chest with the loot", "larranSmall", { leave: 2 }, "loot"],
    ["the locker as it takes the key", "zombiePirateLocker", { leave: 1 }, "key"],
    ["the locker before the loot", "zombiePirateLocker", { leave: 2 }, "key"],
    ["the locker with the loot", "zombiePirateLocker", { leave: 3 }, "loot"],
    ["the locker before the loot, at a server shutdown", "zombiePirateLocker", { leave: 2, shutdown: true }, "key"],
  ]) {
    await t.test(name, (t) => {
      const { saved, after, floor, locs, opened, player, entry } = leaveWhileOpening(t, key, options);
      const kept = outcome === "key";
      assert.equal(saved.keys, kept ? 1 : 0);
      assert.equal(saved.loot > 0, !kept, "the loot is saved only without the key");
      assert.deepEqual(after, saved, "nothing is taken or given after the save");
      assert.deepEqual(floor, [], "nothing lands on the floor");
      assert.equal(opened, kept ? 0 : 1, "only a paid-out chest counts as opened");
      const opens = entry.openLocId != null && (entry.locker || !kept);
      assert.deepEqual(locs, opens ? [entry.openLocId, entry.locId] : [], "opened and closed again for everyone, or left alone");
      assert.equal(player.getAttribute(Chests.OPENING_ATTRIBUTE), false);
    });
  }
  await t.test("a locker's key that no longer fits lands under the player", (t) => {
    const { saved, floor, entry } = leaveWhileOpening(t, "zombiePirateLocker", { leave: 2, fullAtLeave: true });
    assert.deepEqual([saved, floor], [{ keys: 0, loot: 0 }, [entry.keyId]]);
  });
});

// Last in the file: these run on the real engine with every plugin loaded, over the stand-in registration above.
test("the Elven chest on the real engine, walked up to (rsprox 1149, revision 237): ends west of it, busy while it opens, step S, face S+1, open S+2 with the unlock line as spam, a tick later the lines and the open varbit, closed the tick after", (t) => {
  const path = require("node:path");
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const { PlayerSession } = require("../dist/net/PlayerSession");
  const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");
  process.env.DISABLE_PLAYER_BOTS = "1";
  PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core.ObjectDefinition.init();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3273, 6082);
  PluginManager.emitServerStartup({});
  t.after(() => PluginManager.emitServerShutdown({}));
  const openVarbit = CacheDefinitions.getVarbitId("prif_crystal_chest_open");
  assert.equal(openVarbit, 9296);
  let index = 3900;
  /** A player at (x, y) on the chest's level; `f.log` collects what they are told and shown, by tick. */
  const elf = (x, y) => {
    const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
    const p = new Player(new PlayerSession(channel));
    p.setIndex(index++);
    p.setUsername(`keychest${p.getIndex()}`);
    p.setRegistered(true);
    p.setAttribute("bot-skip-persistence", true);
    p.setLocation(new core.Location(x, y, 2));
    p.needsPlacement = false;
    for (let slot = 0; slot < 28; slot++) p.getInventory().setItem(slot, new core.Item(-1, 0));
    const f = { p, log: [], clock: 0 };
    const note = (entry) => f.log.push(`${f.clock} ${entry}`);
    const sender = p.getPacketSender();
    t.mock.method(sender, "sendMessage", (text) => { note(text); return sender; });
    t.mock.method(sender, "sendTypedMessage", (type, text) => { note(`${type === core.ChatType.SPAM ? "spam" : type}: ${text}`); return sender; });
    const sendSound = sender.sendSound.bind(sender);
    t.mock.method(sender, "sendSound", (id, ...rest) => { note(`sound ${id}`); return sendSound(id, ...rest); });
    const sendVarbit = sender.sendVarbit.bind(sender);
    t.mock.method(sender, "sendVarbit", (id, value) => { note(`varbit ${id}=${value}`); return sendVarbit(id, value); });
    const animate = p.performAnimation.bind(p);
    t.mock.method(p, "performAnimation", (animation) => { note(`anim ${animation.getId()}`); return animate(animation); });
    const face = p.setPositionToFace.bind(p);
    t.mock.method(p, "setPositionToFace", (location, ...rest) => {
      if (location) note(`face ${location.getX()},${location.getY()}`);
      return face(location, ...rest);
    });
    t.after(() => {
      core.World.unregisterPlayerPosition(p);
      p.setRegistered(false);
      core.TaskManager.cancelTasks(p.getIndex());
      core.TaskManager.cancelTasks(p);
    });
    return f;
  };
  const tick = (f, n) => {
    const steps = [];
    for (let i = 0; i < n; i++) {
      core.World.processCycle++;
      f.clock++;
      core.TaskManager.process();
      f.p.setNeedsPlacement(false);
      const before = f.p.getLocation().clone();
      f.p.getMovementQueue().process();
      core.TaskManager.processWalkTo(f.p.getIndex());
      if (!f.p.getLocation().equals(before)) steps.push(f.clock);
    }
    return steps;
  };
  const at = (f, n) => f.log.filter((line) => line.startsWith(`${n} `)).map((line) => line.replace(/^\d+ /, ""));
  // The client clicks the chest's multiloc (37342) on its tile.
  const key = obj("prif_crystal_key");
  const f = elf(3270, 6082);
  f.p.getInventory().add(new core.Item(key, 1));
  new ObjectActionPacketListener().executeAction(f.p, 37342, 3273, 6082, 1);
  const steps = tick(f, 7);
  const S = steps.at(-1);
  assert.ok(S > 0, f.log.join(" | "));
  // The chest's multiloc (37342) leaves only its west side open (access mask 27, face 1); live ends there (rsprox 1149).
  assert.deepEqual([f.p.getLocation().getX(), f.p.getLocation().getY()], [3272, 6082], "west of the chest, as live");
  assert.ok(at(f, S + 1).some((line) => line.startsWith("face 3273,")), `faces the chest on S+1: ${f.log.join(" | ")}`);
  const T = S + 2;
  assert.ok(at(f, T).includes("anim 536") && at(f, T).includes("sound 2402") && at(f, T).includes("spam: You unlock the chest with your key."),
    `S+2: ${f.log.join(" | ")}`);
  assert.equal(f.log.filter((line) => /anim 536|sound 2402|unlock the chest/.test(line)).length, 3, "nothing of it before S+2");
  assert.ok(at(f, T + 1).includes("You find some treasure in the chest!") && at(f, T + 1).includes("You have opened the crystal chest once."),
    `T+1: ${f.log.join(" | ")}`);
  assert.ok(at(f, T + 1).includes(`varbit ${openVarbit}=1`) && at(f, T + 2).includes(`varbit ${openVarbit}=0`), f.log.join(" | "));
  const busy = CacheDefinitions.getVarbitId("busy");
  assert.equal(busy, 12393);
  assert.ok(at(f, T).includes(`varbit ${busy}=1`) && at(f, T + 2).includes(`varbit ${busy}=0`), `busy from the unlock to the close: ${f.log.join(" | ")}`);
  assert.equal(f.p.getInventory().contains(key), false, "the key is gone");

  // Without a key: the chest's locked line, with the lock sound.
  const keyless = elf(3272, 6082);
  new ObjectActionPacketListener().executeAction(keyless.p, 37342, 3273, 6082, 1);
  tick(keyless, 3);
  assert.ok(at(keyless, 1).includes("This chest is securely locked shut.") && at(keyless, 1).includes("sound 2402"), keyless.log.join(" | "));
});

test("the sinister chest on the real engine: Open gives the herbs and poison, Shut leaves it to close itself, and the key used on it opens it", (t) => {
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const { PlayerSession } = require("../dist/net/PlayerSession");
  const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");
  core.RegionManager.loadMapFiles(2561, 9507);
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(3950);
  p.setUsername("sinisterchest");
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  const spot = new core.Location(2561, 9507, 0);
  const closed = core.MapObjects.get(377, spot, null);
  assert.ok(closed, "the map's chest is at 2561,9507");
  p.needsPlacement = false;
  for (let slot = 0; slot < 28; slot++) p.getInventory().setItem(slot, new core.Item(-1, 0));
  p.getInventory().add(new core.Item(993, 1));
  p.getInventory().add(new core.Item(993, 1));
  t.after(() => {
    core.World.unregisterPlayerPosition(p);
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
    core.TaskManager.cancelTasks(p);
  });
  const run = (n) => {
    for (let i = 0; i < n; i++) {
      core.World.processCycle++;
      core.TaskManager.process();
      p.setNeedsPlacement(false);
      p.getMovementQueue().process();
      core.TaskManager.processWalkTo(p.getIndex());
    }
  };
  p.setLocation(new core.Location(2562, 9507, 0)); // in front of it
  const click = (id, option) => new ObjectActionPacketListener().executeAction(p, id, spot.getX(), spot.getY(), option);
  const stands = (id) => core.MapObjects.get(id, spot, null) != null;
  const torstol = core.ItemDefinition.forId(obj("unidentified_torstol")).getNoteId();

  click(377, 1);
  run(3);
  assert.equal(p.getInventory().getAmount(torstol), 1, "Open gives the herbs");
  assert.equal(p.getInventory().getAmount(993), 1, "and takes one key");
  assert.equal(p.getPoisonDamage(), 30, "and poisons from 6 damage");
  assert.ok(stands(378) && !stands(377), "it shows open");
  click(378, 3);
  run(3);
  assert.ok(stands(378) && !stands(375), "Shut leaves it open");
  run(8);
  assert.ok(stands(377) && !stands(378) && !stands(375), "it closes as itself");

  const used = { player: p, itemId: 993, objectId: 377, object: core.MapObjects.get(377, spot, null), definition: core.ObjectDefinition.forId(377) };
  assert.notEqual(itemOnObject.find(([item, object]) => item === "Sinister key" && object === "Closed chest")[2](used), false);
  run(12);
  assert.equal(p.getInventory().getAmount(torstol), 2, "the key used on it opens it too");
  assert.equal(p.getInventory().getAmount(993), 0);

  // Clicked whenever it stands closed: a chest every 10 ticks, and the poison never gets to hit (Wiki: "stalls").
  const { HitMask } = require("../dist/game/content/combat/hit/HitMask");
  const hits = [];
  let clock = 0;
  const queue = p.getCombat().getHitQueue();
  const addPendingDamage = queue.addPendingDamage.bind(queue);
  t.mock.method(queue, "addPendingDamage", (damage) => {
    for (const hit of damage) if (hit.getHitmask() === HitMask.GREEN) hits.push([clock, hit.getDamage()]);
    return addPendingDamage(damage);
  });
  const step = () => { clock++; run(1); };
  const spree = (ticks) => {
    const opens = [];
    for (let i = 0; i < ticks; i++) {
      const before = p.getInventory().getAmount(torstol);
      if (stands(377)) click(377, 1);
      step();
      if (p.getInventory().getAmount(torstol) > before) opens.push(clock);
    }
    return opens;
  };
  for (let i = 0; i < 12; i++) p.getInventory().add(new core.Item(993, 1));
  const opens = spree(65);
  assert.ok(opens.length >= 6, `${opens}`);
  assert.ok(opens.slice(1).every((tick, i) => tick - opens[i] === 10), `every 10 ticks: ${opens}`);
  assert.deepEqual(hits, [], "no poison hit while opening");
  for (let i = 0; i < 40 && !hits.length; i++) step();
  assert.deepEqual(hits.map(([, damage]) => damage), [6], "stopping lets it hit");
  assert.ok(Math.abs(hits[0][0] - opens.at(-1) - 30) <= 1, `30 ticks after the last open: ${opens.at(-1)} -> ${hits[0][0]}`);

  // Venom and a running antipoison keep their own clocks.
  const status = p.getCombat().getPoisonClock();
  const wait = () => status.snapshot().ticksUntilPulse;
  for (const [name, set] of [
    ["venom", () => core.CombatFactory.poisonEntity(p, 6, 2)],
    ["antipoison", () => { p.setVenomed(false); p.setPoisonDamage(0); status.start(90); }],
  ]) {
    while (!stands(377)) step();
    set();
    while (wait() > 25 || wait() < 10) step();
    const before = wait();
    const opened = spree(3);
    assert.equal(opened.length, 1, name);
    assert.equal(wait(), before - 3, `${name}: the clock runs on`);
  }
});
