const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Dialogue } = require("../dist/game/model/dialogues/entries/Dialogue");
const { ItemActionPacketListener } = require("../dist/net/packet/impl/ItemActionPacketListener");
const { Item } = require("../dist/game/model/Item");
const { ItemDefinition } = require("../dist/game/definition/ItemDefinition");
const { Inventory } = require("../dist/game/model/container/impl/Inventory");
const { ItemIdentifiers } = require("../dist/util/ItemIdentifiers");
const { ChatType } = require("../dist/net/protocol/ClientProtocol");
const DATA = require("../plugins/items/data/openable-items.json");
const YamaCommon = require("../plugins/bosses/yama/Common.Yama");
const { attachDossier, RITE_RECEIVED_ATTRIBUTE } = require("../plugins/bosses/yama/Dossier.Yama");

const persisted = [];

const AIR_RUNE = 556;
const BONES = 526;
const MAX_STACK = 0x7fffffff;
const CRATE = 30690;
const CRATE_TABLE = [
  { item: "BLIGHTED_MANTA_RAY", amount: [15, 25], noted: true },
  { item: "BLIGHTED_ANGLERFISH", amount: [25, 35], noted: true },
  { item: "BLIGHTED_KARAMBWAN", amount: [35, 45], noted: true },
  { item: "BLIGHTED_SUPER_RESTORE_4_", amount: [4, 4], noted: true },
  { item: "BLIGHTED_ANCIENT_ICE_SACK", amount: [10, 15] },
  { item: "BLIGHTED_VENGEANCE_SACK", amount: [20, 30] },
  { item: "CASTLE_WARS_ARROW", amount: [75, 105] },
  { item: "CASTLE_WARS_BOLTS", amount: [75, 105] },
  { item: "RUNE_ARROW", amount: [175, 225] },
  { item: "RUNE_JAVELIN", amount: [100, 120] },
  { item: "CASTLE_WARS_TICKET", amount: [2, 2] },
];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("../plugins/items/ItemDefinitionLoader.plugin").register({ log() {}, onPlayerLogin() {}, registerContentEndpoint() {} });
  require("../plugins/items/OpenableItems.plugin").register(PluginManager.createApi("OpenableItems"));
  const yamaApi = PluginManager.createApi("Yama");
  YamaCommon.init(yamaApi);
  attachDossier({ ...yamaApi, persistAttribute: (key, value) => persisted.push([key, value]) });
});

function playerWith(id, { fill = false, amount = 1 } = {}) {
  const player = {
    getPacketSender: () => ({ sendItemContainer() {}, sendRunEnergy() {}, sendInterfaceRemoval: () => { player.closes++; }, sendSound: (id) => player.sounds.push(id), sendTypedMessage: (type, text) => { player.messages.push(text); player.chatTypes.push(type); } }),
    // The first box shows, logging its own chat line as the real one does.
    getDialogueManager: () => ({ startDialogues: (builder) => { player.dialogues.push(builder); Dialogue.sendBoxChatLine(player, builder.getDialogues().get(0).getText()); } }),
    sendMessage: (text) => { player.messages.push(text); player.chatTypes.push("game"); },
    chatTypes: [],
    isTeleportingReturn: () => false,
    getHitpoints: () => 10,
    messages: [],
    attributes: new Map(),
    getAttribute: (key) => player.attributes.get(key),
    setAttribute: (key, value) => player.attributes.set(key, value),
    sounds: [],
    closes: 0,
    getLocation: () => player.location,
    location: { getX: () => 3200, getY: () => 3200, getZ: () => 0 },
    dialogues: [],
  };
  const inventory = new Inventory(player);
  player.getInventory = () => inventory;
  if (fill) for (let slot = 0; slot < 28; slot++) inventory.setItem(slot, new Item(BONES, 1));
  inventory.setItem(7, new Item(id, amount));
  return player;
}

const open = (player, id) => ItemActionPacketListener.handleFirstAction(player, Inventory.INTERFACE_ID, id, 7, "Open");

const withRandom = (value, action) => {
  const random = Math.random;
  Math.random = typeof value === "function" ? value : () => value;
  try {
    return action();
  } finally {
    Math.random = random;
  }
};

const scriptedRandom = (values) => {
  let index = 0;
  return () => values[index++] ?? 0;
};

const crateRewardId = ({ item, noted }) => {
  const id = ItemIdentifiers[item];
  const note = noted ? ItemDefinition.forId(id).getNoteId() : -1;
  return note >= 0 ? note : id;
};

function idsNamed(name) {
  const ids = [];
  for (let id = 0; id < 40000; id++) {
    const definition = CacheDefinitions.getItem(id);
    if (definition?.name === name && definition.inventoryActions?.includes("Open")) ids.push(id);
  }
  return ids;
}

const expected = (name, noteIt) => {
  const id = ItemIdentifiers[name];
  const note = ItemDefinition.forId(id).getNoteId();
  return noteIt && note >= 0 ? note : id;
};

test("every data row names a real, unnoted item and an item with an Open option", () => {
  const rows = [
    ...DATA.packs.flatMap((pack) => pack.contents.map((content) => content.item)),
    ...DATA.loot.flatMap((container) => container.tables.flatMap((table) => table.entries.map((entry) => entry.item))),
  ];
  for (const name of rows) {
    const id = ItemIdentifiers[name];
    assert.ok(Number.isInteger(id), `${name} is not an ItemIdentifiers constant`);
    assert.equal(ItemDefinition.forId(id).isNoted(), false, `${name} is a note`);
  }
  for (const { name } of [...DATA.packs, ...DATA.loot]) assert.ok(idsNamed(name).length > 0, `${name} has no Open`);
});

test("every pack opens through the packet handler in a full bag, noted unless stackable, and is not worn", () => {
  for (const pack of DATA.packs) {
    for (const id of idsNamed(pack.name)) {
      if (pack.contents.length > 1) continue; // Multi-rune packs need more than the slot they free.
      const player = playerWith(id, { fill: true });
      assert.equal(open(player, id), true, `${pack.name} ${id} was not handled`);
      assert.equal(player.getInventory().getAmount(id), 0, `${pack.name} ${id} was not consumed`);
      const { item, amount } = pack.contents[0];
      const stackable = ItemDefinition.forId(ItemIdentifiers[item]).isStackable();
      const given = expected(item, !stackable);
      assert.equal(player.getInventory().getAmount(given), amount, `${pack.name} gave the wrong amount of ${item}`);
      assert.ok(ItemDefinition.forId(given).isStackable(), `${pack.name} gave ${item} unstacked`);
      assert.equal(ItemDefinition.forId(id).getEquipmentType().getSlot(), -1, `${pack.name} ${id} can be worn`);
    }
  }
});

test("the issue's packs give 100 noted-or-stacked bait and feathers", () => {
  const bait = playerWith(11883);
  open(bait, 11883);
  assert.equal(bait.getInventory().getAmount(313), 100);
  const feathers = playerWith(11881);
  open(feathers, 11881);
  assert.equal(feathers.getInventory().getAmount(314), 100);
  assert.equal(bait.getInventory().getAmount(11883), 0);
});

test("a multi-stack pack keeps the pack when its stacks don't fit, and opens once they do", () => {
  const player = playerWith(20523, { fill: true });
  const pack = player.getInventory().forSlot(7);
  open(player, 20523);
  assert.equal(player.getInventory().forSlot(7), pack);
  assert.match(player.messages.at(-1), /enough inventory space/);
  for (const slot of [0, 1]) player.getInventory().setItem(slot, new Item(-1, 0));
  open(player, 20523);
  assert.equal(player.getInventory().getAmount(20523), 0);
  for (const name of ["CHAOS_RUNE", "DEATH_RUNE", "BLOOD_RUNE"]) assert.equal(player.getInventory().getAmount(ItemIdentifiers[name]), 50);
});

test("a stack of packs loses one at a time, and a stack limit keeps it whole", () => {
  const arrowheads = 11885;
  const player = playerWith(arrowheads, { amount: 3 });
  open(player, arrowheads);
  assert.equal(player.getInventory().getAmount(arrowheads), 2);
  assert.equal(player.getInventory().getAmount(ItemIdentifiers.BROAD_ARROWHEADS), 100);

  const full = playerWith(12728);
  full.getInventory().setItem(0, new Item(AIR_RUNE, 2147483600));
  const pack = full.getInventory().forSlot(7);
  open(full, 12728);
  assert.equal(full.getInventory().forSlot(7), pack);
  assert.equal(full.getInventory().getAmount(AIR_RUNE), 2147483600);
});

test("loot containers consume themselves and give only their table's items", () => {
  for (const container of DATA.loot) {
    const given = new Set(container.tables.flatMap((table) => table.entries.flatMap((entry) => [
      ItemIdentifiers[entry.item],
      ItemDefinition.forId(ItemIdentifiers[entry.item]).getNoteId(),
    ])));
    const allowed = container.items?.map((name) => ItemIdentifiers[name]);
    for (const id of idsNamed(container.name)) {
      if (allowed && !allowed.includes(id)) continue;
      for (let i = 0; i < 50; i++) {
        const player = playerWith(id);
        assert.equal(open(player, id), true, `${container.name} ${id} was not handled`);
        const held = player.getInventory().getValidItems();
        assert.ok(held.length > 0, `${container.name} gave nothing`);
        for (const item of held) assert.ok(given.has(item.getId()), `${container.name} gave ${item.getId()}`);
      }
    }
  }
});

test("castle wars supply crate is one whitelisted row opening only id 30690", () => {
  const row = DATA.loot.find((container) => container.name === "Castle wars supply crate");
  assert.ok(row, "the crate has no openable-items row");
  assert.deepEqual(row.items, ["CASTLE_WARS_SUPPLY_CRATE"]);
  assert.equal(ItemIdentifiers.CASTLE_WARS_SUPPLY_CRATE, CRATE);
  const other = playerWith(30691);
  assert.equal(open(other, 30691), false);
  assert.equal(other.getInventory().getAmount(30691), 1);
});

test("castle wars supply crate gives three rolls at every entry's amount endpoints", () => {
  for (let index = 0; index < CRATE_TABLE.length; index++) {
    const entry = CRATE_TABLE[index];
    const roll = (index + 0.5) / CRATE_TABLE.length;
    for (const pick of [0, 0.9999999999]) {
      const player = playerWith(CRATE);
      withRandom(scriptedRandom([roll, roll, roll, pick, pick, pick]), () => open(player, CRATE));
      const expected = crateRewardId(entry);
      const each = pick === 0 ? entry.amount[0] : entry.amount[1];
      assert.equal(player.getInventory().getAmount(CRATE), 0, `${entry.item} left the crate`);
      assert.equal(player.getInventory().getAmount(expected), each * 3, `${entry.item} at ${each}`);
      assert.equal(player.getInventory().getValidItems().length, 1, `${entry.item} took extra slots`);
      if (entry.noted) assert.equal(ItemDefinition.forId(expected).isNoted(), true, `${entry.item} wasn't noted`);
    }
  }
});

function crateWithStack(id, amount, free = 2) {
  const player = playerWith(CRATE, { fill: true });
  for (let slot = 0; slot <= free; slot++) player.getInventory().setItem(slot, new Item(-1, 0));
  player.getInventory().setItem(0, new Item(id, amount));
  return player;
}

test("an existing container's duplicate rolled stack at the integer limit refuses safely", () => {
  const player = playerWith(25342, { fill: true }); // Spoils of War, three rolls.
  for (let slot = 0; slot <= 2; slot++) player.getInventory().setItem(slot, new Item(-1, 0));
  player.getInventory().setItem(0, new Item(24590, MAX_STACK - 30));
  const inventory = player.getInventory();
  const dropped = [];
  inventory.forceAdd = (who, item) => dropped.push([item.getId(), item.getAmount()]);
  const roll = 7.5 / 9; // Blighted manta ray, 15 each: 45 into a stack that can take 30.
  withRandom(scriptedRandom([roll, roll, roll, 0, 0, 0]), () => open(player, 25342));
  assert.equal(inventory.getAmount(25342), 1, "the container was consumed");
  assert.equal(inventory.getAmount(24590), MAX_STACK - 30);
  assert.deepEqual(dropped, [], "a reward was dropped");
});

test("a duplicate rolled stack at the integer limit refuses without consuming the crate", () => {
  const existing = MAX_STACK - 30;
  const player = crateWithStack(24590, existing); // 3 x 15 blighted manta ray = 45.
  const inventory = player.getInventory();
  const dropped = [];
  inventory.forceAdd = (who, item) => dropped.push([item.getId(), item.getAmount()]);
  withRandom(0, () => open(player, CRATE));
  assert.equal(inventory.getAmount(CRATE), 1, "the crate was consumed");
  assert.equal(inventory.getAmount(24590), existing, "the existing stack changed");
  assert.deepEqual(dropped, [], "a reward was dropped");
  assert.deepEqual(player.sounds, []);
  assert.match(player.messages.at(-1), /enough inventory space/);
});

test("distinct rolled stacks near the integer limit also refuse and keep the crate", () => {
  const player = crateWithStack(ItemIdentifiers.RUNE_ARROW, MAX_STACK - 100, 6);
  player.getInventory().setItem(1, new Item(ItemIdentifiers.RUNE_JAVELIN, MAX_STACK - 50));
  player.getInventory().setItem(2, new Item(ItemIdentifiers.CASTLE_WARS_TICKET, MAX_STACK - 1));
  const inventory = player.getInventory();
  const dropped = [];
  inventory.forceAdd = (who, item) => dropped.push([item.getId(), item.getAmount()]);
  const rolls = [8.5 / 11, 9.5 / 11, 10.5 / 11, 0, 0, 0]; // Rune arrows, javelins and tickets.
  withRandom(scriptedRandom(rolls), () => open(player, CRATE));
  assert.equal(inventory.getAmount(CRATE), 1, "the crate was consumed");
  assert.equal(inventory.getAmount(ItemIdentifiers.RUNE_ARROW), MAX_STACK - 100);
  assert.equal(inventory.getAmount(ItemIdentifiers.RUNE_JAVELIN), MAX_STACK - 50);
  assert.equal(inventory.getAmount(ItemIdentifiers.CASTLE_WARS_TICKET), MAX_STACK - 1);
  assert.deepEqual(dropped, [], "a reward was dropped");
});

test("a stack refusal doesn't use the dossier's rite guarantee", () => {
  const player = playerWith(30803, { fill: true });
  for (let slot = 0; slot < 3; slot++) player.getInventory().setItem(slot, new Item(-1, 0));
  player.getInventory().setItem(0, new Item(SCROLLS, MAX_STACK - 17));
  player.setAttribute("yama:success-count", 100);
  openDossier(player, FIRST_ROLL);
  assert.equal(player.getInventory().getAmount(30803), 1, "the dossier was consumed");
  assert.equal(player.getAttribute(RITE_RECEIVED_ATTRIBUTE), undefined, "the guarantee was used");
  assert.equal(player.getInventory().getAmount(RITE), 0);
  assert.equal(player.getInventory().getAmount(SCROLLS), MAX_STACK - 17);
  assert.match(player.messages.at(-1), /enough inventory space/);
});

test("Entrana refuses the castle wars supply crate without consuming it", () => {
  const player = playerWith(CRATE);
  player.location = { getX: () => 2834, getY: () => 3335, getZ: () => 0 };
  const held = player.getInventory().forSlot(7);
  open(player, CRATE);
  assert.equal(player.getInventory().forSlot(7), held);
  assert.deepEqual(player.messages, ["You can't open this on Entrana."]);
});

test("a stale crate reference opens nothing", () => {
  const player = playerWith(CRATE);
  const stale = player.getInventory().forSlot(7);
  player.getInventory().setItem(7, new Item(BONES, 1));
  PluginManager.emitItemAction({ player, interfaceId: Inventory.INTERFACE_ID, item: stale, itemId: CRATE, slot: 7, clickType: 1, handled: false });
  assert.equal(player.getInventory().getAmount(CRATE), 0);
  assert.equal(player.getInventory().getAmount(BONES), 1);
  assert.deepEqual(player.messages, []);
});

test("a bag full of gems always gives 40 noted gems; a hunter kit gives one of each tool", () => {
  for (let i = 0; i < 20; i++) {
    const player = playerWith(19473);
    open(player, 19473);
    const held = player.getInventory().getValidItems();
    assert.equal(held.reduce((sum, item) => sum + item.getAmount(), 0), 40);
    for (const item of held) assert.equal(ItemDefinition.forId(item.getId()).isNoted(), true);
  }
  const player = playerWith(11159);
  open(player, 11159);
  assert.equal(player.getInventory().getValidItems().length, 9);
});

test("Pirate's Treasure keeps its casket: the generic table leaves it alone", () => {
  const player = playerWith(ItemIdentifiers.CASKET_3);
  const held = player.getInventory().forSlot(7);
  PluginManager.emitItemAction({ player, interfaceId: Inventory.INTERFACE_ID, item: held, itemId: ItemIdentifiers.CASKET_3, slot: 7, clickType: 1, handled: false });
  assert.equal(player.getInventory().forSlot(7), held);
  assert.deepEqual(player.messages, []);
});

test("Tempoross's casket stays with Tempoross; a note or moved slot opens nothing", () => {
  const tempoross = playerWith(ItemIdentifiers.CASKET_4);
  const before = tempoross.getInventory().forSlot(7);
  PluginManager.emitItemAction({ player: tempoross, interfaceId: Inventory.INTERFACE_ID, item: before, itemId: ItemIdentifiers.CASKET_4, slot: 7, clickType: 1, handled: false });
  assert.equal(tempoross.getInventory().forSlot(7), before, "the generic casket table took Tempoross's casket");

  assert.equal(ItemActionPacketListener.resolveInventoryWidgetAction(11884, 2), null, "noted bait pack has no Open");
  const player = playerWith(11883);
  assert.equal(ItemActionPacketListener.handleFirstAction(player, Inventory.INTERFACE_ID, 11883, 8, "Open"), false);
  assert.equal(player.getInventory().getAmount(11883), 1);
});

test("captures: a pack plays its sound, says nothing, and fills its own slot", () => {
  const player = playerWith(11881);
  player.getInventory().setItem(2, new Item(-1, 0));
  open(player, 11881);
  assert.deepEqual(player.sounds, [3616]);
  assert.deepEqual(player.messages, []);
  assert.equal(player.getInventory().forSlot(7).getId(), 314);
  assert.equal(player.getInventory().forSlot(7).getAmount(), 100);
  assert.equal(player.dialogues.length, 0);
});

test("captures: a pack joins an existing stack and empties its slot", () => {
  const player = playerWith(11881);
  player.getInventory().setItem(0, new Item(314, 100));
  open(player, 11881);
  assert.equal(player.getInventory().forSlot(0).getAmount(), 200);
  assert.equal(player.getInventory().forSlot(7).getId(), -1);
});

test("captures: a casket plays sound 52 and names its reward in chat and an item box", () => {
  for (let i = 0; i < 200; i++) {
    const player = playerWith(405);
    open(player, 405);
    assert.deepEqual(player.sounds, [52]);
    assert.equal(player.dialogues.length, 1);
    const held = player.getInventory().forSlot(7);
    if (held.getId() === 995) assert.equal(player.messages[0], "You open the casket. Inside you find some coins.");
    if (held.getId() === 1623) assert.equal(player.messages[0], "You open the casket. Inside you find an uncut sapphire.");
    assert.match(player.messages[0], /^You open the casket\. Inside you find (some coins|uncut emerald|half a key|an? [a-z ]+)\.$/);
    assert.deepEqual(player.chatTypes, [ChatType.MESBOX]);
  }
});

test("captures: each casket reward is named with live's own wording", () => {
  const wording = {
    COINS: "some coins", UNCUT_SAPPHIRE: "an uncut sapphire", UNCUT_EMERALD: "uncut emerald", UNCUT_RUBY: "an uncut ruby",
    UNCUT_DIAMOND: "an uncut diamond", COSMIC_TALISMAN: "a cosmic talisman", LOOP_HALF_OF_KEY: "half a key", TOOTH_HALF_OF_KEY: "half a key",
  };
  const entries = DATA.loot.find((container) => container.name === "Casket").tables[0].entries;
  const total = entries.reduce((sum, entry) => sum + entry.weight, 0);
  let before = 0;
  for (const entry of entries) {
    const roll = (before + entry.weight / 2) / total;
    before += entry.weight;
    const player = playerWith(405);
    withRandom(roll, () => open(player, 405));
    assert.equal(player.getInventory().forSlot(7).getId(), ItemIdentifiers[entry.item]);
    assert.deepEqual(player.messages, [`You open the casket. Inside you find ${wording[entry.item]}.`]);
    assert.deepEqual(player.chatTypes, [ChatType.MESBOX]);
  }
});

test("captures: an oyster gives a line only, leaving the pearl or shell in its slot", () => {
  for (let i = 0; i < 50; i++) {
    const player = playerWith(407);
    open(player, 407);
    assert.deepEqual(player.messages, ["You open the oyster shell."]);
    assert.deepEqual(player.chatTypes, [ChatType.SPAM]);
    assert.ok([409, 411].includes(player.getInventory().forSlot(7).getId()));
    assert.equal(player.dialogues.length, 0);
  }
});

test("captures: a dossier's contracts are three unstacked items starting in its slot, with sound 6765; its scrolls have 2655", () => {
  const contracts = [30810, 30813, 30816, 30819, 30822];
  const scrolls = 30775;
  let seen = 0;
  for (let i = 0; i < 100; i++) {
    const player = playerWith(30803);
    open(player, 30803);
    const given = player.getInventory().forSlot(7).getId();
    assert.deepEqual(player.sounds, [given === scrolls ? 2655 : 6765]);
    assert.match(player.messages[0], /^You open the dossier and find [a-z' ]+ inside!$/);
    assert.deepEqual(player.chatTypes, [ChatType.MESBOX]);
    if (!contracts.includes(given)) continue;
    seen++;
    assert.equal(player.getInventory().forSlot(7).getAmount(), 1);
    assert.equal(player.getInventory().getAmount(given), 3);
  }
  assert.ok(seen > 0);
});

const fullExceptSlot7 = (id, free = 0) => {
  const player = playerWith(id, { fill: true });
  for (let slot = 27; slot > 27 - free; slot--) player.getInventory().setItem(slot, new Item(-1, 0)); // Never slot 7.
  return player;
};
const need = { Casket: 1, Oyster: 1, "Bag full of gems": 6, "Hallowed sack": 11, "Spoils of War": 3, "Hunter kit": 9, Dossier: 3, "Castle wars supply crate": 3 };
const ids = { Casket: 405, Oyster: 407, "Bag full of gems": 19473, "Hallowed sack": 24946, "Spoils of War": 25342, "Hunter kit": 11159, Dossier: 30803, "Castle wars supply crate": 30690 };

test("full bag: single-slot loot opens into its own slot with nothing left over", () => {
  for (const id of [405, 407]) {
    for (let i = 0; i < 50; i++) {
      const player = fullExceptSlot7(id);
      open(player, id);
      assert.equal(player.getInventory().getAmount(id), 0);
      assert.notEqual(player.getInventory().forSlot(7).getId(), -1);
      assert.equal(player.getInventory().getAmount(BONES), 27, "other items untouched");
    }
  }
});

test("too few spaces refuses with the captured line and keeps the item and the bag exactly", () => {
  for (const [name, slots] of Object.entries(need)) {
    if (slots === 1) continue;
    const id = ids[name];
    const player = fullExceptSlot7(id, slots - 2); // One short: the opened item's own slot counts.
    const held = player.getInventory().forSlot(7);
    open(player, id);
    assert.equal(player.getInventory().forSlot(7), held, `${name} was consumed`);
    assert.equal(player.getInventory().getAmount(BONES), 27 - (slots - 2));
    assert.equal(player.messages[0], `You don't have enough inventory space to open that. You need at least ${slots} spaces.`);
    assert.deepEqual(player.chatTypes, [ChatType.MESBOX]);
    assert.equal(player.dialogues.length, 1);
    assert.deepEqual(player.sounds, []);
  }
});

test("exactly enough spaces always fits the worst roll: nothing is lost to the ground", () => {
  for (const [name, slots] of Object.entries(need)) {
    const id = ids[name];
    for (let i = 0; i < 300; i++) {
      const player = fullExceptSlot7(id, slots - 1);
      const inventory = player.getInventory();
      const forceAdd = inventory.forceAdd;
      inventory.forceAdd = function (who, item) {
        assert.ok(this.getAddableAmount(item) >= item.getAmount(), `${name} overflowed with ${item.getId()}`);
        return forceAdd.call(this, who, item);
      };
      open(player, id);
      assert.equal(inventory.getAmount(id), 0);
      assert.equal(player.messages.some((text) => /enough inventory space/.test(text)), false, `${name} was refused`);
      assert.notEqual(inventory.forSlot(7).getId(), -1, `${name} left its slot empty`);
    }
  }
});

test("a stack of packs in a full bag has no slot to give, so it refuses and keeps the stack", () => {
  const arrowheads = 11885;
  const player = playerWith(arrowheads, { fill: true, amount: 3 });
  open(player, arrowheads);
  assert.equal(player.getInventory().getAmount(arrowheads), 3);
  assert.match(player.messages.at(-1), /enough inventory space/);
  assert.deepEqual(player.sounds, []);
});

test("a pack refused at a stack limit plays nothing; one joining a stack in a full bag empties its slot", () => {
  const limit = fullExceptSlot7(11881);
  limit.getInventory().setItem(0, new Item(314, 2147483600));
  open(limit, 11881);
  assert.equal(limit.getInventory().getAmount(11881), 1);
  assert.deepEqual(limit.sounds, []);

  const merge = fullExceptSlot7(11881);
  merge.getInventory().setItem(0, new Item(314, 5));
  open(merge, 11881);
  assert.equal(merge.getInventory().getAmount(314), 105);
  assert.equal(merge.getInventory().forSlot(7).getId(), -1);
});

test("opening closes any open dialogue, as the oyster capture does", () => {
  for (const id of [11881, 405, 407, 30803]) {
    const player = playerWith(id);
    open(player, id);
    assert.equal(player.closes, 1, `${id} left a dialogue open`);
  }
  const refused = playerWith(19473, { fill: true });
  open(refused, 19473);
  assert.equal(refused.closes, 1);
});

test("Entrana refuses Spoils of War and Hunter kits without consuming them; a pack and a casket still open", () => {
  const island = { getX: () => 2834, getY: () => 3335, getZ: () => 0 };
  for (const [id, message] of [[25342, "You can't open this on Entrana."], [11159, "Some forms of Hunter gear are not appreciated by the monks."]]) {
    const player = playerWith(id);
    player.location = island;
    const held = player.getInventory().forSlot(7);
    open(player, id);
    assert.equal(player.getInventory().forSlot(7), held);
    assert.deepEqual(player.messages, [message]);
  }
  for (const id of [11881, 405]) {
    const player = playerWith(id);
    player.location = island;
    open(player, id);
    assert.equal(player.getInventory().getAmount(id), 0);
  }
});

test("rewards reach the collection log unnoted, and the Spoils pet roll awards through the pet event", () => {
  const seen = [];
  const pets = [];
  const api = PluginManager.createApi("OpenableItemsTest");
  api.onCustomEvent("collection-log:obtain", (request) => seen.push(request));
  api.onCustomEvent("pets:award", (request) => pets.push(request));
  const random = Math.random;
  try {
    Math.random = () => 0.9999999999; // The last entry of a table: the onyx.
    open(playerWith(19473), 19473);
    assert.ok(seen.some((request) => request.itemId === ItemIdentifiers.UNCUT_ONYX), "uncut onyx wasn't logged by its unnoted id");
    assert.deepEqual(pets, []);
    Math.random = () => 0;
    open(playerWith(25342), 25342);
    assert.equal(pets.length, 1);
    assert.equal(pets[0].itemId, ItemIdentifiers.LIL_CREATOR);
  } finally {
    Math.random = random;
  }
});

const CONTRACT = ItemIdentifiers.CONTRACT_OF_BLOODIED_BLOWS; // The table's first entry.
const RITE = ItemIdentifiers.RITE_OF_VILE_TRANSFERENCE;
const SCROLLS = ItemIdentifiers.CHASM_TELEPORT_SCROLL;
const FIRST_ROLL = 0;
const RITE_ROLL = (1416 + 50) / 1740; // Inside the table's rite band, after contracts and scrolls.

function openDossier(player, roll) {
  const random = Math.random;
  Math.random = () => roll;
  try {
    return open(player, 30803);
  } finally {
    Math.random = random;
  }
}
function dossierPlayer(victories, received) {
  const player = playerWith(30803);
  player.setAttribute("yama:success-count", victories);
  if (received) player.setAttribute(RITE_RECEIVED_ATTRIBUTE, true);
  return player;
}

test("the rite is guaranteed from 100 Yama victories, not at 99", () => {
  const at99 = dossierPlayer(99, false);
  openDossier(at99, FIRST_ROLL);
  assert.equal(at99.getInventory().getAmount(RITE), 0);
  assert.equal(at99.getInventory().getAmount(CONTRACT), 3);
  assert.equal(at99.getAttribute(RITE_RECEIVED_ATTRIBUTE), undefined);

  for (const victories of [100, 150]) {
    const player = dossierPlayer(victories, false);
    openDossier(player, FIRST_ROLL);
    assert.equal(player.getInventory().getAmount(RITE), 1, `no rite at ${victories} victories`);
    assert.equal(player.getInventory().getAmount(CONTRACT), 0);
    assert.equal(player.getAttribute(RITE_RECEIVED_ATTRIBUTE), true);
    assert.equal(player.messages[0], "You open the dossier and find rite of vile transference inside!");
  }
});

test("only the first dossier from 100 victories is guaranteed", () => {
  const player = dossierPlayer(100, false);
  openDossier(player, FIRST_ROLL);
  player.getInventory().setItem(0, player.getInventory().forSlot(7)); // Keep the rite clear of the next one.
  player.getInventory().setItem(7, new Item(30803, 1));
  openDossier(player, FIRST_ROLL);
  assert.equal(player.getInventory().getAmount(RITE), 1);
  assert.equal(player.getInventory().getAmount(CONTRACT), 3);
});

test("a player who already received the rite gets no guarantee, and a rolled rite becomes scrolls", () => {
  const rolled = dossierPlayer(100, true);
  openDossier(rolled, RITE_ROLL);
  assert.equal(rolled.getInventory().getAmount(RITE), 0);
  const amount = rolled.getInventory().getAmount(SCROLLS);
  assert.ok(amount >= 15 && amount <= 18, `${amount} scrolls`);

  const ordinary = dossierPlayer(100, true);
  openDossier(ordinary, FIRST_ROLL);
  assert.equal(ordinary.getInventory().getAmount(RITE), 0);
  assert.equal(ordinary.getInventory().getAmount(CONTRACT), 3);
});

test("a player who read the rite counts as having it: no guarantee, and a rolled rite becomes scrolls", () => {
  const upgraded = "arceuus:death-charge-upgraded";
  const guaranteed = dossierPlayer(100, false);
  guaranteed.setAttribute(upgraded, true);
  openDossier(guaranteed, FIRST_ROLL);
  assert.equal(guaranteed.getInventory().getAmount(RITE), 0);
  assert.equal(guaranteed.getInventory().getAmount(CONTRACT), 3);

  const rolled = dossierPlayer(5, false);
  rolled.setAttribute(upgraded, true);
  openDossier(rolled, RITE_ROLL);
  assert.equal(rolled.getInventory().getAmount(RITE), 0);
  assert.ok(rolled.getInventory().getAmount(SCROLLS) >= 15);
});

test("a rite rolled before 100 victories counts as received", () => {
  const player = dossierPlayer(5, false);
  openDossier(player, RITE_ROLL);
  assert.equal(player.getInventory().getAmount(RITE), 1);
  assert.equal(player.getAttribute(RITE_RECEIVED_ATTRIBUTE), true);
});

test("a refused dossier doesn't use up the guarantee", () => {
  const player = fullExceptSlot7(30803);
  player.setAttribute("yama:success-count", 100);
  openDossier(player, FIRST_ROLL);
  assert.equal(player.getInventory().getAmount(30803), 1);
  assert.equal(player.getAttribute(RITE_RECEIVED_ATTRIBUTE), undefined);
});

test("receiving the rite is saved, starting false, and the rite reaches the collection log", () => {
  assert.deepEqual(persisted, [[RITE_RECEIVED_ATTRIBUTE, false]]);
  const seen = [];
  PluginManager.createApi("RiteLogTest").onCustomEvent("collection-log:obtain", (request) => seen.push(request.itemId));
  openDossier(dossierPlayer(100, false), FIRST_ROLL);
  assert.ok(seen.includes(RITE));
});
