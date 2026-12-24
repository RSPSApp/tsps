// Build first: node --test tests/lost-property.test.cjs
//
// Perdu's Lost Property: Trade opens the cache's lost_property interface (557) and its init
// script with two masks of the entries the player may buy (rsprox 1000372 t5822-5827, 3178).
// Rows unlock per the Wiki's Lost Property shop page; prices are the cache's (enum 768).
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, beforeEach, test } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const { ItemIdentifiers: I } = require("../dist/util/ItemIdentifiers");
const { Skill } = require("../dist/game/model/Skill");

const LostProperty = require("../plugins/npcs/LostProperty.plugin");
const lostPropertyData = require("../plugins/npcs/data/lost-property.json");
const shopsJson = require("../data/definitions/shops.json");

const GROUP = 557;
const LIST = (GROUP << 16) | 2;
const state = { quests: new Set(), diaries: new Map(), logged: new Set(), capes: false };
let core;
let prompts = [];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  LostProperty.register(PluginManager.createApi("LostProperty"));
  const answers = PluginManager.createApi("AnswersTest");
  answers.onCustomEvent("quest:is-complete", (request) => { request.complete = state.quests.has(request.name); });
  answers.onCustomEvent("quest:is-started", (request) => { request.started = state.quests.has(request.name); });
  answers.onCustomEvent("diary:is-reward-claimed", (request) => {
    request.claimed = (state.diaries.get(request.diary) ?? []).includes(request.tier);
  });
  answers.onCustomEvent("collection-log:obtained", (request) => { request.count = state.logged.has(request.itemId) ? 1 : 0; });
  answers.onCustomEvent("mage-arena:cape-received", (request) => { request.received = state.capes; });
  MultiChatboxPrompt.showPrompt = (_plugin, player, title, pairs) => {
    prompts.push({ player, title, labels: pairs.filter((_, i) => i % 2 === 0), callbacks: pairs.filter((_, i) => i % 2 === 1) });
    return true;
  };
});

beforeEach(() => {
  state.quests.clear();
  state.diaries.clear();
  state.logged.clear();
  state.capes = false;
  prompts = [];
});

function createPlayer(coins = 1_000_000) {
  const p = new Player(null);
  p.setUsername("perdu-test");
  p.getSession = () => ({ sendClientPacket: () => true });
  const log = { messages: [], scripts: [], interfaces: [], flags: [], menus: [] };
  p.sendMessage = (message) => log.messages.push(message);
  const sender = p.getPacketSender();
  const sendInterface = sender.sendInterface.bind(sender);
  sender.sendInterface = (id) => { log.interfaces.push(id); return sendInterface(id); };
  const flags = sender.sendInterfaceFlagsRange.bind(sender);
  sender.sendInterfaceFlagsRange = (...args) => { log.flags.push(args); return flags(...args); };
  const script = sender.sendClientScript.bind(sender);
  sender.sendClientScript = (id, ...args) => { log.scripts.push([id, ...args]); return script(id, ...args); };
  const interfaceScript = sender.sendInterfaceScript.bind(sender);
  sender.sendInterfaceScript = (id, args) => { log.scripts.push([id, ...(args ?? [])]); return interfaceScript(id, args); };
  sender.sendCreationMenu = (menu) => { log.menus.push(menu); p.setCreationMenu?.(menu); return sender; };
  if (coins > 0) p.getInventory().add(new core.Item(I.COINS, coins));
  return { p, log };
}

function trade(p) {
  // The plugin's own Trade handler, as the named "Perdu"/"Chris" hook calls it.
  assert.equal(LostProperty._test.trade({ player: p, npcId: core.NpcIdentifiers.PERDU }), true);
}

function click(p, index, op = 1) {
  return clickSlot(p, index * 2, op);
}

function clickSlot(p, slot, op) {
  const event = { player: p, buttonId: LIST, slot, action: op, opId: op, handled: false };
  PluginManager.emitInterfaceActionClick(event);
  return event;
}

function bits(mask0, mask1) {
  const result = [];
  for (let i = 0; i < 52; i++) if (((i < 32 ? mask0 : mask1) >>> (i & 31)) & 1) result.push(i);
  return result;
}

function lastList(log) {
  const call = log.scripts.filter(([id]) => id === 226).at(-1);
  return call && { entries: bits(call[1], call[2]), picked: call[3] };
}

test("Trade opens interface 557 with Buy/Examine on the list and lost_property_init's masks", () => {
  const { p, log } = createPlayer();
  trade(p);
  assert.deepEqual(log.interfaces, [GROUP]);
  assert.deepEqual(log.scripts.map(([id]) => id), [2524, 226], "toplevel_mainmodal_open first (rsprox 1000372 t5822)");
  assert.equal(p.getInterfaceId(), GROUP);
  assert.deepEqual(log.flags[0], [LIST, 0, 103, (1 << 1) | (1 << 10)]);
  // A new account: only the Chronicle, which has no unlock.
  assert.deepEqual(lastList(log), { entries: [47], picked: -1 });
});

test("the final two entries can be examined and bought; price children and out-of-range slots do nothing", () => {
  const { p, log } = createPlayer();
  state.logged.add(I.THREAD_OF_ELIDINIS);
  state.quests.add("The Final Dawn");
  trade(p);
  assert.deepEqual(lastList(log).entries.slice(-2), [50, 51]);
  const prices = core.CacheDefinitions.getEnumValues(768);
  const initialCoins = p.getInventory().getAmount(I.COINS);
  for (const slot of [-2, 101, 103, 104]) {
    clickSlot(p, slot, 1);
    clickSlot(p, slot, 10);
  }
  assert.equal(log.messages.length, 0);
  assert.equal(p.getInventory().getAmount(I.COINS), initialCoins);
  for (const [index, item] of [[50, I.THREAD_OF_ELIDINIS], [51, I.ARKAN_BLADE]]) {
    click(p, index, 10);
    assert.equal(log.messages.length, index - 49);
    click(p, index);
    assert.equal(p.getInventory().getAmount(item), 1);
    assert.equal(lastList(log).picked, index);
  }
  assert.equal(p.getInventory().getAmount(I.COINS), initialCoins - prices.get(50) - prices.get(51));
});

test("the Chronicle, god books, Book of the Dead and both rings defer payment until a quantity is chosen", () => {
  for (const quest of ["Horror from the Deep", "A Kingdom Divided", "Lunar Diplomacy", "What Lies Below"]) state.quests.add(quest);
  const items = core.CacheDefinitions.getEnumValues(767);
  const prices = core.CacheDefinitions.getEnumValues(768);
  for (const item of [I.CHRONICLE, I.BOOK_OF_BALANCE, I.BOOK_OF_DARKNESS, I.BOOK_OF_LAW, I.BOOK_OF_WAR,
    I.HOLY_BOOK, I.UNHOLY_BOOK, I.BOOK_OF_THE_DEAD, I.LUNAR_RING, I.BEACON_RING]) {
    const { p, log } = createPlayer();
    const [index] = [...items].find(([, id]) => id === item);
    trade(p);
    click(p, index);
    assert.equal(log.menus.length, 1, `entry ${index} opens the quantity menu`);
    assert.equal(p.getInventory().getAmount(I.COINS), 1_000_000);
    assert.equal(p.getInventory().getAmount(item), 0);
    log.menus[0].execute(item, 3);
    assert.equal(p.getInventory().getAmount(item), 3);
    assert.equal(p.getInventory().getAmount(I.COINS), 1_000_000 - 3 * prices.get(index));
    assert.equal(lastList(log).picked, index);
  }
});

test("a quest unlocks its entries; Buy charges enum 768's price and reopens with that entry picked", () => {
  const { p, log } = createPlayer(200_000);
  state.quests.add("Lunar Diplomacy");
  trade(p);
  assert.deepEqual(lastList(log).entries, [15, 16, 17, 18, 19, 20, 21, 22, 23, 47]);
  click(p, 16);
  assert.equal(p.getInventory().getAmount(I.LUNAR_HELM), 1);
  assert.equal(p.getInventory().getAmount(I.COINS), 200_000 - 22_000);
  // rsprox 1000372 t5826: the helm's entry (16) is gone and picked.
  assert.deepEqual(lastList(log), { entries: [15, 17, 18, 19, 20, 21, 22, 23, 47], picked: 16 });
  // A hidden entry can't be bought.
  click(p, 16);
  assert.equal(p.getInventory().getAmount(I.LUNAR_HELM), 1);
  assert.equal(p.getInventory().getAmount(I.COINS), 178_000);
});

test("short of coins and short of space answer as recorded, and buy nothing", () => {
  const { p, log } = createPlayer(100);
  state.diaries.set("karamja", ["easy"]);
  trade(p);
  click(p, 8);
  assert.deepEqual(log.messages, ["That costs 200 coins."]);
  assert.equal(p.getInventory().getAmount(I.KARAMJA_GLOVES_1), 0);
  for (let slot = 1; slot < 28; slot++) p.getInventory().add(new core.Item(I.LOGS, 1));
  p.getInventory().add(new core.Item(I.COINS, 1000));
  click(p, 8);
  assert.deepEqual(log.messages, ["That costs 200 coins.", "You don't have space to take that."]);
  assert.equal(p.getInventory().getAmount(I.COINS), 1100);
});

test("the bank pays what the inventory can't", () => {
  const { p } = createPlayer(1000);
  p.getBank(0).add(new core.Item(I.COINS, 30_000));
  state.quests.add("Contact!");
  trade(p);
  click(p, 38);
  assert.equal(p.getInventory().getAmount(I.KERIS), 1);
  assert.equal(p.getInventory().getAmount(I.COINS), 0);
  assert.equal(p.getBank(0).getAmount(I.COINS), 30_000 - 24_000);
});

test("a diary entry sells the highest claimed tier", () => {
  const { p } = createPlayer();
  state.diaries.set("varrock", ["easy", "medium", "hard"]);
  trade(p);
  click(p, 34);
  assert.equal(p.getInventory().getAmount(I.VARROCK_ARMOUR_3), 1);
});

test("the god cape entry asks which god, then how many", () => {
  const { p, log } = createPlayer();
  state.capes = true;
  trade(p);
  assert.ok(lastList(log).entries.includes(1));
  click(p, 1);
  assert.equal(prompts.length, 1);
  assert.equal(prompts[0].title, "Select an option");
  assert.deepEqual(prompts[0].labels, ["Saradomin", "Zamorak", "Guthix", "Cancel"]);
  prompts[0].callbacks[1]();
  assert.equal(log.menus.length, 1);
  assert.equal(log.menus[0].getTitle(), "How many would you like?");
  log.menus[0].execute(I.ZAMORAK_CAPE, 2);
  assert.equal(p.getInventory().getAmount(I.ZAMORAK_CAPE), 2);
  assert.equal(p.getInventory().getAmount(I.COINS), 1_000_000 - 2 * 23_000);
  assert.deepEqual(lastList(log).picked, 1);
});

test("Ava's device offers only the unlocked devices, then asks how many", () => {
  const { p, log } = createPlayer();
  state.quests.add("Animal Magnetism");
  trade(p);
  click(p, 46);
  assert.deepEqual(prompts[0].labels, ["Ava's Attractor", "Cancel"], "the accumulator needs 50 Ranged");
  p.getSkillManager().setMaxLevels(Skill.RANGED, 50, false);
  trade(p);
  click(p, 46);
  // rsprox 3178 t11359: "Ava's Attractor|Ava's Accumulator|Cancel".
  assert.deepEqual(prompts[1].labels, ["Ava's Attractor", "Ava's Accumulator", "Cancel"]);
  // t11456-11459: the accumulator asks "How many would you like?", then the list comes back picked.
  prompts[1].callbacks[1]();
  assert.equal(log.menus.length, 1);
  assert.equal(log.menus[0].getTitle(), "How many would you like?");
  log.menus[0].execute(I.AVAS_ACCUMULATOR, 1);
  assert.equal(p.getInventory().getAmount(I.AVAS_ACCUMULATOR), 1);
  assert.equal(lastList(log).picked, 46);
});

test("each Ava's assembler takes one Vorkath's head with the coins, and nothing without the coins or the room", () => {
  const PRICE = core.CacheDefinitions.getEnumValues(768).get(46);
  const setup = (coins, heads) => {
    prompts = [];
    const { p, log } = createPlayer(coins);
    state.quests.add("Dragon Slayer II");
    for (let i = 0; i < heads; i++) p.getInventory().add(new core.Item(I.VORKATHS_HEAD, 1));
    return { p, log, held: () => [I.COINS, I.VORKATHS_HEAD, I.AVAS_ASSEMBLER].map((id) => p.getInventory().getAmount(id)) };
  };
  // Opens the device menu and takes the assembler; an owned one is asked about first.
  const buy = ({ p, log }, count = 1) => {
    prompts = [];
    log.menus.length = 0;
    trade(p);
    click(p, 46);
    assert.deepEqual(prompts[0]?.labels, ["Ava's Assembler", "Cancel"]);
    prompts[0].callbacks[0]();
    if (prompts[1]) prompts[1].callbacks[0]();
    assert.equal(log.menus.at(-1)?.getTitle(), "How many would you like?", "rsprox 227/910530 t34184");
    log.menus.at(-1).execute(I.AVAS_ASSEMBLER, count);
  };

  const two = setup(PRICE * 3, 2);
  buy(two);
  assert.deepEqual(two.held(), [PRICE * 2, 1, 1]);
  buy(two, 5);
  assert.deepEqual(two.held(), [PRICE, 0, 2], "asking for more buys one for each head");
  trade(two.p);
  assert.ok(!lastList(two.log).entries.includes(46), "no head left: the entry is gone");

  const poor = setup(PRICE - 1, 1);
  buy(poor);
  assert.deepEqual(poor.held(), [PRICE - 1, 1, 0]);

  const full = setup(PRICE, 1);
  while (full.p.getInventory().getFreeSlots() > 0) full.p.getInventory().add(new core.Item(I.BONES, 1));
  buy(full);
  assert.deepEqual(full.held(), [PRICE, 1, 0]);
  assert.equal(full.log.messages.at(-1), "You don't have space to take that.");
});

test("Cancel on the choice menu reopens the list with the entry picked", () => {
  const { p, log } = createPlayer();
  state.capes = true;
  trade(p);
  click(p, 1);
  prompts[0].callbacks[3]();
  // rsprox 3178 t10448: toplevel_mainmodal_open, 557, lost_property_init picked 1.
  assert.equal(p.getInterfaceId(), GROUP);
  assert.deepEqual(log.scripts.slice(-2).map(([id]) => id), [2524, 226]);
  assert.equal(lastList(log).picked, 1);
  assert.equal(p.getInventory().getAmount(I.SARADOMIN_CAPE), 0);
});

test("a Talk-to open loses to an interface opened or a teleport in the meantime", () => {
  for (const meantime of [(p) => p.getPacketSender().sendInterface(12), (p) => p.moveTo(new core.Location(3222, 3218, 0))]) {
    const { p } = createPlayer();
    p.moveTo(new core.Location(3081, 3513, 1));
    const npc = { getLocation: () => new core.Location(3080, 3513, 1) };
    const submitted = [];
    const submit = core.TaskManager.submit;
    core.TaskManager.submit = (task) => submitted.push(task);
    try {
      PluginManager.emitCustomEvent("npc-dialogue:action", { player: p, npc, action: "open_shop", target: "Lost Property shop", handled: false });
      meantime(p);
      submitted[0].execute();
    } finally {
      core.TaskManager.submit = submit;
    }
    assert.notEqual(p.getInterfaceId(), GROUP);
  }
});

test("Talk-to's \"Show me what you've found.\" opens the list once the chatbox has closed", () => {
  for (const npcId of [core.NpcIdentifiers.PERDU, core.NpcIdentifiers.CHRIS]) {
    const { p, log } = createPlayer();
    const submitted = [];
    const submit = core.TaskManager.submit;
    core.TaskManager.submit = (task) => submitted.push(task);
    try {
      const request = { player: p, npcId, action: "open_shop", target: "Lost Property shop", handled: false, end: false };
      PluginManager.emitCustomEvent("npc-dialogue:action", request);
      assert.ok(request.handled && request.end, "the dialogue stops there");
      assert.equal(submitted.length, 1);
      submitted[0].execute();
    } finally {
      core.TaskManager.submit = submit;
    }
    assert.equal(p.getInterfaceId(), GROUP);
    assert.deepEqual(lastList(log), { entries: [47], picked: -1 });
  }
});

test("an owned multiple asks first; \"don't ask me again\" sticks", () => {
  const { p, log } = createPlayer();
  state.quests.add("A Kingdom Divided");
  p.getInventory().add(new core.Item(I.BOOK_OF_THE_DEAD, 1));
  trade(p);
  click(p, 45);
  assert.equal(prompts[0].title, "You already own this item.");
  assert.deepEqual(prompts[0].labels, ["Buy more for 9,500 coins.", "Buy more, and don't ask me again.", "Don't buy any more."]);
  prompts[0].callbacks[1]();
  log.menus[0].execute(I.BOOK_OF_THE_DEAD, 1);
  assert.equal(p.getInventory().getAmount(I.BOOK_OF_THE_DEAD), 2);
  trade(p);
  click(p, 45);
  assert.equal(prompts.length, 1, "no second warning");
  log.menus[1].execute(I.BOOK_OF_THE_DEAD, 1);
  assert.equal(p.getInventory().getAmount(I.BOOK_OF_THE_DEAD), 3);
});

test("a click with the list closed buys nothing", () => {
  const { p } = createPlayer();
  state.quests.add("Lunar Diplomacy");
  trade(p);
  p.getPacketSender().sendInterfaceRemoval();
  p.setInterfaceId?.(-1);
  click(p, 16);
  assert.equal(p.getInventory().getAmount(I.LUNAR_HELM), 0);
});

test("every row sits on an enum 767 entry, every entry has a row, and no shop is left on Perdu", () => {
  const items = core.CacheDefinitions.getEnumValues(767);
  const rows = [...LostProperty._test.rowsByItem().values()];
  for (const row of rows) {
    assert.ok([...items.values()].includes(row.display ?? row.id), `${row.item} has an interface entry`);
  }
  for (const [index, id] of items) {
    assert.ok(rows.some((row) => (row.display ?? row.id) === id), `entry ${index} (${id}) has a row`);
  }
  assert.equal(lostPropertyData.items.length, rows.length);
  const shops = Array.isArray(shopsJson) ? shopsJson : shopsJson.shops;
  assert.ok(!shops.some((shop) => shop.name === "Lost Property shop"));
  assert.ok(!shops.some((shop) => (shop.npcInteractions ?? []).some((b) => b.npcIds.includes(core.NpcIdentifiers.PERDU))));
});

test("a bank placeholder is not the item: it is sold back then, not while carried or banked", () => {
  state.logged.add(I.THREAD_OF_ELIDINIS);
  state.quests.add("Ghosts Ahoy");
  for (const [index, item] of [[50, I.THREAD_OF_ELIDINIS], [0, I.ECTOPHIAL]]) {
    const listed = (keep) => {
      const { p, log } = createPlayer();
      keep(p);
      trade(p);
      return lastList(log).entries.includes(index);
    };
    assert.equal(listed((p) => p.getInventory().add(new core.Item(item, 1))), false, "carried");
    assert.equal(listed((p) => p.getBank(3).setItem(0, new core.Item(item, 1))), false, "banked");
    assert.equal(listed((p) => p.getBank(3).setItem(0, new core.Item(item, 0))), true, "placeholder");
    assert.equal(listed(() => {}), true, "nowhere");
  }
  const { p } = createPlayer();
  p.getBank(3).setItem(0, new core.Item(I.THREAD_OF_ELIDINIS, 0));
  trade(p);
  click(p, 50);
  assert.equal(p.getInventory().getAmount(I.THREAD_OF_ELIDINIS), 1, "and can be bought");
});
