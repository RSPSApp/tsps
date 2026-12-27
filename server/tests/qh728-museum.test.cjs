// Museum/Kudos supporting job for issue 728 (Bone Voyage's 100-Kudos gate).
// From server/: node --test tests/qh728-museum.test.cjs
//
// The fixture only sets labelled starting conditions (The Dig Site and ten
// timeline quests complete, cleaning equipment held). Every Kudos below comes
// from dispatching the plugin's registered handlers through the real
// NpcDialogues transcript runtime; the test never writes the Kudos total.
const assert = require("node:assert/strict");
const path = require("node:path");
const { afterEach, before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { PluginManager } = require("../dist/plugins/PluginManager");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { DialogueManager } = require("../dist/game/model/dialogues/DialogueManager");
const { Equipment } = require("../dist/game/model/container/impl/Equipment");
const { Item } = require("../dist/game/model/Item");
const { ItemIdentifiers: I } = require("../dist/util/ItemIdentifiers");
const { NpcIdentifiers: N } = require("../dist/util/NpcIdentifiers");

const runtime = require("../plugins/quests/QuestRuntime");
const NpcDialogues = require("../plugins/npcs/NpcDialogues.plugin.js");
const Museum = require("../plugins/world/Museum.plugin.js");

const KUDOS = "museum:kudos";
const STATE = "museum:state";
const ROCKS = 24557;
const TABLE = 24556;
const TOOLS = 24535;
const BARNABUS = 1903;
const DISPLAY_EMPTY = 24550;
const KUDOS_MESSAGE = "You have earned Kudos with the Museum!";
const SHOW_FIRST_LINE = "Perhaps I should talk to the archaeologists before updating their displays.";
const WRONG_CASE_LINE = "I don't think that should go in there.";
const SOUND_KUDOS = 3653;
// Timeline display varbits (cache gamevals).
const VM = {
  staff: 3650, salveKnights: 3651, silverlight: 3653, excalibur: 3655, soa: 3656, ardy: 3659,
  surok: 3660, soaVisible: 9679, lathas: 3654,
};
const VARBIT = { oldSymbol: 3646, ancientSymbol: 3645, pottery: 3649, ancientCoin: 3647, oldCoin: 3648 };

const MINAS = [
  ["S57fCr", "demon_slayer"],
  ["oGD9-i", "rune_mysteries"],
  ["4Ij9Rt", "making_history"],
  ["QqHvp-", "shield_of_arrav"],
  ["RaNFxc", "merlins_crystal"],
  ["jeha67", "defender_of_varrock"],
  ["EZzFyt", "grand_tree"],
  ["3q8-VQ", "priest_in_peril"],
  ["dHMXRQ", "in_aid_of_the_myreque"],
  ["SJoct1", "temple_of_ikov"],
];
const LAMPS = new Map([
  [11185, { xp: 1000, minLevel: 20, quest: "merlins_crystal" }],
  [11186, { xp: 1000, minLevel: 20, quest: "shield_of_arrav" }],
  [11187, { xp: 1000, minLevel: 20, quest: "making_history" }],
  [28820, { xp: 5000, minLevel: 30, quest: "defender_of_varrock" }],
]);

let baseConditionHooks = 0;
const fixturePlayers = [];
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  baseConditionHooks = PluginManager.npcDialogueConditionHooks.length;
});
afterEach(() => {
  for (const player of fixturePlayers.splice(0)) player.getSkillManager().stopSkillable();
  PluginManager.npcDialogueConditionHooks.length = baseConditionHooks;
});

function makeInventory(initial = {}) {
  const counts = new Map(Object.entries(initial));
  const slots = new Array(28).fill(null);
  const itemObjects = new Map();
  const freeSlot = () => slots.findIndex((value) => value === null);
  const place = (key) => { const slot = freeSlot(); if (slot >= 0) slots[slot] = key; };
  for (const key of counts.keys()) place(key);
  const inv = {
    slots,
    getAmount: (id) => counts.get(String(id)) ?? 0,
    containsNumber: (id) => (counts.get(String(id)) ?? 0) > 0,
    adds(id, amount) {
      const key = String(id);
      if (!counts.has(key)) place(key);
      counts.set(key, (counts.get(key) ?? 0) + amount);
      return inv;
    },
    delete(id, amount) {
      const key = String(id), next = (counts.get(key) ?? 0) - amount;
      if (next <= 0) {
        counts.delete(key);
        const slot = slots.indexOf(key);
        if (slot >= 0) slots[slot] = null;
      } else counts.set(key, next);
      return inv;
    },
    get(slot) {
      const key = slots[slot];
      if (key === null || key === undefined) return null;
      if (!itemObjects.has(key)) itemObjects.set(key, { getId: () => Number(key) });
      return itemObjects.get(key);
    },
    deleteNumber(id, amount) { return inv.delete(id, amount); },
    deleteAtSlot(slot, amount) {
      const key = slots[slot];
      if (key === null || key === undefined) return inv;
      const next = (counts.get(key) ?? 0) - amount;
      if (next <= 0) { counts.delete(key); slots[slot] = null; } else counts.set(key, next);
      return inv;
    },
    slotOf(id) { return slots.indexOf(String(id)); },
    isFull: () => freeSlot() === -1,
    getFreeSlots: () => 28 - slots.filter((value) => value !== null).length,
    counts,
  };
  return inv;
}
function makeEquipment(ids = []) {
  const equipment = new Equipment({ getUsername: () => "museum-test", getDisplayName: () => "museum-test", onEquipmentChanged() {} });
  const slots = [Equipment.HANDS_SLOT, Equipment.FEET_SLOT];
  ids.forEach((id, index) => equipment.set(slots[index] ?? index, new Item(id, 1)));
  return equipment;
}

function makePlayer(attributes = {}, items = {}, equipped = []) {
  const attrs = new Map(Object.entries(attributes));
  const inventory = makeInventory(items);
  const messages = [], spam = [], varbits = [], texts = [], strings = [], sounds = [];
  const levels = new Map(), experience = new Map();
  const bankCounts = new Map();
  const bank = {
    getAmount: (id) => bankCounts.get(String(id)) ?? 0,
    deleteNumber(id, amount) {
      const key = String(id), next = (bankCounts.get(key) ?? 0) - amount;
      if (next <= 0) bankCounts.delete(key); else bankCounts.set(key, next);
      return bank;
    },
  };
  const skillKey = (skill) => skill?.getName?.() ?? String(skill);
  const skills = {
    stopSkillable() { player.getSkill()?.cancel(); player.setSkill(null); },
    getMaxLevel: (skill) => levels.get(skillKey(skill)) ?? 99,
    getExperience: (skill) => experience.get(skillKey(skill)) ?? 0,
    addExperience(skill, amount, multipliers) {
      // Lamp XP takes the world's and the account's rates, as any gain does (#3672).
      assert.equal(multipliers, true);
      experience.set(skillKey(skill), skills.getExperience(skill) + amount);
    },
  };
  let menu = null;
  let skill = null;
  let location = new (PluginManager.getCoreApi().Location)(3260, 3444, 0);
  const player = {
    getLocation: () => location,
    moveTo: (next) => { location = next; },
    getPrivateArea: () => null,
    getMovementQueue: () => ({ didMovePreviousCycle: () => false }),
    isRegistered: () => true,
    getHitpoints: () => 10,
    getIndex: () => 3100,
    getSkill: () => skill,
    setSkill: (next) => { skill = next; },
    getAttribute: (key) => attrs.get(key),
    setAttribute: (key, value) => { attrs.set(key, value); },
    getInventory: () => inventory,
    getEquipment: () => makeEquipment(equipped),
    getBanks: () => [bank],
    getBank: () => bank,
    getSkillManager: () => skills,
    sendMessage: (message) => messages.push(message),
    performAnimation(animation) { (player.animations ??= []).push(animation.getId()); },
    performGraphic(graphic) { (player.graphics ??= []).push(graphic.getId()); },
    getUsername: () => "museum-test", getDisplayName: () => "museum-test",
    getAppearance: () => ({ isMale: () => true }),
    getPacketSender: () => sender,
    getDialogueManager: () => player.manager,
    messages, spam,
    varbits,
    sounds,
    texts,
    strings,
    attrs,
    inventory,
    get menu() { return menu; },
    set menu(value) { menu = value; },
    snapshot: () => Object.fromEntries(attrs),
    snapshotItems: () => Object.fromEntries(inventory.counts),
    setBankItem(id, amount) { bankCounts.set(String(id), amount); },
    skills,
    setLevel(name, level) { levels.set(name, level); },
    getExperience(name) { return experience.get(name) ?? 0; },
  };
  const varps = new Map(), configs = [], calls = [];
  const sender = new Proxy({
    sendTypedMessage(type, message) {
      if (type === PluginManager.getCoreApi().ChatType.SPAM) spam.push(message); else messages.push(message);
      return sender;
    },
    sendVarbit(id, value) {
      varbits.push([id, value]);
      const { baseVar, startBit, endBit } = CacheDefinitions.getVarbit(id);
      const width = endBit - startBit + 1;
      const mask = ((1 << width) - 1) << startBit;
      const current = varps.get(baseVar) ?? 0;
      varps.set(baseVar, (current & ~mask) | ((value << startBit) & mask));
      return sender;
    },
    sendConfig(id, value) { configs.push([id, value]); varps.set(id, value); return sender; },
    getVarp(id) { return varps.get(id) ?? 0; },
    getVarbit(id) {
      const { baseVar, startBit, endBit } = CacheDefinitions.getVarbit(id);
      return ((varps.get(baseVar) ?? 0) >> startBit) & ((1 << (endBit - startBit + 1)) - 1);
    },
    sendInterfaceRemoval() { return sender; },
    sendSound(id) { sounds.push(id); return sender; },
    sendString(text, uid) { strings.push([uid, text]); return sender; },
    isChatboxInterface() { return true; },
  }, { get(target, key) { return key in target ? target[key] : (...args) => { calls.push([key, ...args]); return sender; }; } });
  player.calls = calls;
  player.manager = new DialogueManager(player);
  player.getVarbit = (id) => sender.getVarbit(id);
  player.getVarp = (id) => sender.getVarp(id);
  player.setVarp = (id, value) => { varps.set(id, value); return player; };
  player.configs = configs;
  fixturePlayers.push(player);
  return player;
}

function makeApi(quests = new Set()) {
  const custom = new Map(), object = new Map(), condition = [], itemObject = [], itemNpc = [], login = [], xpreward = [], areas = [];
  let anyNpc = null, itemAction = null;
  const api = {
    core: PluginManager.getCoreApi(),
    persistAttribute() {},
    onCustomEvent(name, handler) { custom.set(name, [...(custom.get(name) ?? []), handler]); },
    emitCustomEvent(name, payload) {
      if (name === "quest:is-complete") payload.complete = quests.has(payload.key) === true;
      if (name === "xpreward:open") xpreward.push(payload);
      for (const handler of custom.get(name) ?? []) handler(payload);
    },
    onObjectInteraction(name, actions) { object.set(name, actions); },
    onItemOnObject(handler) { itemObject.push(handler); },
    onItemOnNpc(handler) { itemNpc.push(handler); },
    onItemAction(name, actions) { if (name === "Antique lamp") itemAction = actions.Rub; },
    onNpcDialogueCondition(handler) {
      condition.push(handler);
      PluginManager.npcDialogueConditionHooks.push({ pluginName: "MuseumTest", handler });
    },
    onAnyNpcInteraction(actions) { anyNpc = actions; },
    onInterfaceActionButton() {},
    onItemDropPolicy() {},
    onNpcDialogueVariant() {},
    onPlayerLogin(handler) { login.push(handler); },
    registerArea(area) { areas.push(area); },
    sendMultiChatboxPrompt(_player, _title, ...flat) {
      const options = [];
      for (let i = 0; i < flat.length; i += 2) options.push([flat[i], flat[i + 1]]);
      _player.menu = { options };
      return true;
    },
  };
  Museum.register(api);
  NpcDialogues.register(api);
  return { api, custom, object, condition, itemObject, itemNpc, login, xpreward, areas, get anyNpc() { return anyNpc; }, get itemAction() { return itemAction; } };
}

function advanceToMenu(player) {
  for (let guard = 0; guard < 50; guard++) {
    if (player.menu) return;
    const manager = player.getDialogueManager();
    const current = manager.getCurrent?.();
    if (!current) break;
    const text = current.getText?.();
    if (text) player.texts.push(text);
    manager.advance();
  }
  assert.ok(player.menu, "menu did not open");
}

function play(player, choice) {
  for (let guard = 0; guard < 500; guard++) {
    if (player.menu) {
      const menu = player.menu;
      player.menu = null;
      const index = menu.options.findIndex(([label]) => label === choice || label.includes(choice));
      assert.ok(index >= 0, `menu option ${JSON.stringify(choice)} not found in ${JSON.stringify(menu.options.map(([label]) => label))}`);
      menu.options[index][1]();
      continue;
    }
    const manager = player.getDialogueManager();
    const current = manager.getCurrent?.();
    if (!current) return;
    const text = current.getText?.();
    if (text) player.texts.push(text);
    manager.advance();
  }
  assert.fail("dialogue did not finish");
}

function objectAction(world, name, option, player, objectId, x, y, z = 0) {
  const event = {
    player, object: {}, objectId, clickType: 1, location: { x, y, z }, handled: false,
    definition: { getName: () => name, getInteractions: () => [option, null, null, null, null] },
  };
  const action = world.object.get(name)[option];
  const result = action(event);
  if (result !== false) event.handled = true;
  return event;
}

function itemOnObject(world, player, itemId, objectId, x, y) {
  const event = { player, object: {}, objectId, item: { getId: () => itemId }, itemId, itemSlot: 0,
    interfaceType: 3214, location: { x, y, z: 0 }, handled: false };
  // Named item/object hooks (the storage crate's) register strings first; only the open hooks take every use.
  for (const handler of world.itemObject) if (!event.handled && typeof handler === "function") handler(event);
  return event;
}

function itemOnNpc(world, player, itemId, npcId) {
  const event = { player, target: {}, npcId, targetIndex: 1, item: { getId: () => itemId }, itemId,
    slot: 0, interfaceId: 3214, handled: false };
  for (const handler of world.itemNpc) if (!event.handled) handler(event);
  return event;
}

/** A save whose finds an archaeologist has already assessed. */
const assessed = (...shown) => ({ [STATE]: { dig: { shown } } });

function spoken(player) {
  return player.texts.map((line) => line.replace(/\s+/g, " "));
}

function getKudos(world, player) {
  const request = { player, kudos: null };
  world.api.emitCustomEvent("museum:get-kudos", request);
  return request.kudos;
}

function replay(world, player) {
  for (const handler of world.login) handler({ player });
  world.api.emitCustomEvent("player:bootstrap-complete", { player });
}

function talkToMinas(world, player, choice = "I have some information") {
  world.anyNpc["Talk-to"]({
    player, npc: { getId: () => N.HISTORIAN_MINAS }, npcId: N.HISTORIAN_MINAS,
    definition: world.api.core.NpcDefinition.forId(N.HISTORIAN_MINAS), handled: false,
  });
  play(player, choice);
}

/** Plays Minas's report conversation, logging each line with the Kudos total when it shows. */
function talkToMinasLogged(world, player, choice = "I have some information") {
  const log = [];
  world.anyNpc["Talk-to"]({
    player, npc: { getId: () => N.HISTORIAN_MINAS }, npcId: N.HISTORIAN_MINAS,
    definition: world.api.core.NpcDefinition.forId(N.HISTORIAN_MINAS), handled: false,
  });
  for (let guard = 0; guard < 500; guard++) {
    if (player.menu) {
      const menu = player.menu;
      player.menu = null;
      const index = menu.options.findIndex(([label]) => label.includes(choice));
      assert.ok(index >= 0, `menu option ${choice} not found`);
      menu.options[index][1]();
      continue;
    }
    const manager = player.getDialogueManager();
    const current = manager.getCurrent?.();
    if (!current) return log;
    const text = current.getText?.();
    if (text) log.push({ text: text.replace(/\s+/g, " "), kind: current.constructor.name, kudos: getKudos(world, player) });
    manager.advance();
  }
  assert.fail("dialogue did not finish");
}

const TOOL_ITEMS = {
  [I.TROWEL]: 1, [I.ROCK_PICK]: 1, [I.SPECIMEN_BRUSH]: 1,
  [I.LEATHER_GLOVES]: 1, [I.LEATHER_BOOTS]: 1,
};
const EQUIPPED = [I.LEATHER_GLOVES, I.LEATHER_BOOTS];

function questFixtures() {
  return new Set(["the_dig_site", ...MINAS.map(([, key]) => key)]);
}

function cleanOne(world, player) {
  const originalRandom = Math.random;
  Math.random = (() => { const values = [0, 0.5, 0.01]; return () => values.shift() ?? 0.5; })();
  try {
    itemOnObject(world, player, I.UNCLEANED_FIND, TABLE, 3259, 3444);
    cleaningTicks(6);
  } finally {
    Math.random = originalRandom;
  }
}

function cleanAt(world, player, mainRoll, innerRoll = 0) {
  player.inventory.adds(I.UNCLEANED_FIND, 1);
  const originalRandom = Math.random;
  Math.random = (() => { const values = [0, 0.5, mainRoll, innerRoll]; return () => values.shift() ?? 0.5; })();
  try {
    itemOnObject(world, player, I.UNCLEANED_FIND, TABLE, 3259, 3444);
    cleaningTicks(6);
  } finally {
    Math.random = originalRandom;
  }
}

function cleaner(items = {}) {
  return makePlayer({}, { ...TOOL_ITEMS, ...items }, EQUIPPED);
}

test("Museum: real cache actions, transcript assessment, display cases and Minas reach 100", () => {
  // Cache action ids/options the plugin hooks by name.
  for (const id of [24557, 24558, 24559]) assert.ok(CacheDefinitions.getObject(id).actions.includes("Take"));
  assert.ok(CacheDefinitions.getObject(TOOLS).actions.includes("Take"));
  assert.ok(CacheDefinitions.getObject(TABLE).actions.includes("Clean"));
  for (const id of [24550, 12137, 12138, 12139, 12234, 15484]) {
    assert.ok(CacheDefinitions.getObject(id).actions.includes("Study"));
  }

  assert.equal(Museum.members, true);
  const world = makeApi(questFixtures());
  const player = makePlayer({ "quest.temple_of_ikov.side": 1 }, { ...TOOL_ITEMS }, EQUIPPED);
  assert.equal(getKudos(world, player), 0);

  // Tool rack -> rocks -> cleaning; no tools means no cleaning.
  const bare = makePlayer();
  objectAction(world, "Tools", "Take", bare, TOOLS, 3259, 3442);
  for (const itemId of [I.TROWEL, I.ROCK_PICK, I.SPECIMEN_BRUSH]) assert.equal(bare.inventory.getAmount(itemId), 1);
  bare.inventory.adds(I.UNCLEANED_FIND, 1);
  itemOnObject(world, bare, I.UNCLEANED_FIND, TABLE, 3259, 3444);
  assert.equal(bare.inventory.getAmount(I.UNCLEANED_FIND), 1);

  const take = objectAction(world, "Dig Site specimen rocks", "Take", player, ROCKS, 3263, 3446);
  assert.equal(take.handled, true);
  assert.equal(player.inventory.getAmount(I.UNCLEANED_FIND), 1);
  const full = makePlayer({}, { ...TOOL_ITEMS }, EQUIPPED);
  full.inventory.isFull = () => true;
  full.inventory.getFreeSlots = () => 0;
  objectAction(world, "Dig Site specimen rocks", "Take", full, ROCKS, 3263, 3446);
  assert.equal(full.inventory.getAmount(I.UNCLEANED_FIND), 0);

  cleanOne(world, player);
  assert.equal(player.inventory.getAmount(I.UNCLEANED_FIND), 0);
  assert.equal(player.inventory.getAmount(I.OLD_SYMBOL), 1);

  // The case takes it once an archaeologist has seen it (rsprox 1843 ticks 7892-7926).
  itemOnObject(world, player, I.OLD_SYMBOL, DISPLAY_EMPTY, 3262, 3448);
  play(player);
  assert.equal(player.inventory.getAmount(I.OLD_SYMBOL), 1);
  itemOnNpc(world, player, I.OLD_SYMBOL, BARNABUS);
  play(player);
  itemOnObject(world, player, I.OLD_SYMBOL, DISPLAY_EMPTY, 3262, 3448);
  assert.equal(player.inventory.getAmount(I.OLD_SYMBOL), 0);
  assert.equal(getKudos(world, player), 10);
  assert.equal(player.getVarbit(VARBIT.oldSymbol), 1);

  // Real NPC/transcript assessment for the next artefact: the item-on-NPC
  // handler starts Barnabus Hurma's standard dialogue item branch and the real
  // NpcDialogues runner selects the first-time condition and marks it shown.
  player.inventory.adds(I.ANCIENT_SYMBOL, 1);
  itemOnNpc(world, player, I.ANCIENT_SYMBOL, BARNABUS);
  play(player);
  assert.ok(player.texts.some((text) => text.replace(/\s+/g, " ").includes("display case 37")), player.texts.join(" | "));
  assert.deepEqual(player.getAttribute(STATE).dig.shown, [I.OLD_SYMBOL, I.ANCIENT_SYMBOL]);
  itemOnObject(world, player, I.ANCIENT_SYMBOL, DISPLAY_EMPTY, 3262, 3450);
  assert.equal(getKudos(world, player), 20);

  for (const [itemId, x, y, varbit, objectId] of [
    [I.ANCIENT_COIN, 3259, 3450, VARBIT.ancientCoin, DISPLAY_EMPTY],
    [I.OLD_COIN, 3259, 3448, VARBIT.oldCoin, DISPLAY_EMPTY],
    [I.POTTERY, 3259, 3452, VARBIT.pottery, 24543],
  ]) {
    player.inventory.adds(itemId, 1);
    itemOnNpc(world, player, itemId, BARNABUS);
    play(player);
    itemOnObject(world, player, itemId, objectId, x, y);
    assert.equal(player.inventory.getAmount(itemId), 0);
    assert.equal(player.getVarbit(varbit), 1);
  }
  assert.equal(getKudos(world, player), 50);

  // Selecting the Minas report does not pay yet: abandoning before the branch's
  // terminal step leaves Kudos unchanged.
  const beforeAbandon = getKudos(world, player);
  world.anyNpc["Talk-to"]({
    player, npc: { getId: () => N.HISTORIAN_MINAS }, npcId: N.HISTORIAN_MINAS,
    definition: world.api.core.NpcDefinition.forId(N.HISTORIAN_MINAS), handled: false,
  });
  advanceToMenu(player);
  const info = player.menu.options.find(([label]) => label.includes("I have some information"));
  info[1]();
  player.getDialogueManager().advance();
  assert.equal(getKudos(world, player), beforeAbandon);
  player.getDialogueManager().reset();
  player.menu = null;

  // Independent, true transcript branches can report several completed quests
  // in one conversation. Each newly recorded report must still pay exactly once.
  const expectedReports = new Set(MINAS.map(([, key]) => key));
  for (let attempts = 0; attempts < MINAS.length; attempts++) {
    const previous = player.getAttribute(STATE).minas ?? [];
    if (previous.length === expectedReports.size) break;
    const before = getKudos(world, player);
    talkToMinas(world, player);
    const reports = player.getAttribute(STATE).minas;
    const added = reports.filter((key) => !previous.includes(key));
    assert.ok(added.length > 0, 'the conversation reports an outstanding quest');
    assert.equal(new Set(reports).size, reports.length, 'reports are unique');
    for (const key of added) assert.ok(expectedReports.has(key), `unexpected report ${key}`);
    assert.equal(getKudos(world, player), before + 5 * added.length);
  }
  assert.deepEqual(new Set(player.getAttribute(STATE).minas), expectedReports);
  assert.equal(getKudos(world, player), 100);

  // The four canonical Minas lamps were granted once at the report point.
  for (const [itemId] of LAMPS) assert.equal(player.inventory.getAmount(itemId), 1, `lamp ${itemId}`);

  // Reported quests are no longer offered; a repeat talk uses the fallback and pays nothing.
  talkToMinas(world, player);
  assert.equal(getKudos(world, player), 100);

  // Relogin preserves Kudos, state, display transforms and the unclaimed lamps.
  const relogged = makePlayer(player.snapshot(), player.snapshotItems(), []);
  for (const handler of world.login) handler({ player: relogged });
  assert.equal(getKudos(world, relogged), 100);
  for (const varbit of Object.values(VARBIT)) {
    assert.ok(relogged.varbits.some(([id, value]) => id === varbit && value === 1));
  }
  for (const [itemId] of LAMPS) assert.equal(relogged.inventory.getAmount(itemId), 1, `relogged lamp ${itemId}`);

  // Rub each unclaimed lamp once at its source-backed level and XP amount.
  relogged.setLevel("Attack", 30);
  const skill = { getName: () => "Attack", getIndex: () => 0 };
  let expectedXp = 0;
  for (const [itemId, lamp] of LAMPS) {
    const slot = relogged.inventory.slotOf(itemId);
    assert.ok(slot >= 0);
    world.itemAction({ player: relogged, item: relogged.inventory.get(slot), itemId, slot });
    const prompt = world.xpreward.at(-1);
    assert.equal(prompt.minLevel, lamp.minLevel);
    assert.equal(prompt.onConfirm(skill, "Attack"), `<col=0000ff>Your wish has been granted!</col><br>You have been awarded ${lamp.xp.toLocaleString("en-GB")} Attack experience!`);
    expectedXp += lamp.xp;
    assert.equal(relogged.inventory.getAmount(itemId), 0);
  }
  assert.equal(relogged.getExperience("Attack"), expectedXp);

  // Used lamps never return after relogin, and the report does not grant another.
  const used = makePlayer(relogged.snapshot(), relogged.snapshotItems(), []);
  for (const handler of world.login) handler({ player: used });
  for (const [itemId] of LAMPS) assert.equal(used.inventory.getAmount(itemId), 0);
  talkToMinas(world, used);
  assert.equal(getKudos(world, used), 100);
  for (const [itemId] of LAMPS) assert.equal(used.inventory.getAmount(itemId), 0);
});

test("Museum: What Lies Below pays only with the book", () => {
  const wlb = makeApi(new Set(["the_dig_site", "what_lies_below"]));
  const player = makePlayer({}, {}, []);
  talkToMinas(wlb, player);
  assert.equal(getKudos(wlb, player), 0);
  assert.equal(player.getVarbit(VM.surok), 0);
  player.inventory.adds(I.DAGONHAI_HISTORY, 1);
  talkToMinas(wlb, player);
  assert.equal(getKudos(wlb, player), 5);
  assert.equal(player.getVarbit(VM.surok), 1);
});

// Issue 4293. rsprox 3278 and 1757: the report's narration is a message box; continuing it sends
// vm_ardy, the Kudos, "You have earned Kudos with the Museum!" and sound 3653, then Minas's
// closing display line.
test("Museum: Hazeel Cult report plays its message box and pays before Minas's closing line", () => {
  const world = makeApi(new Set(["the_dig_site", "hazeel_cult"]));
  const player = makePlayer({}, {}, []);
  const log = talkToMinasLogged(world, player);
  const box = log.find((entry) => entry.text.startsWith("The historian pulls out his writing implements"));
  assert.ok(box, log.map((entry) => entry.text).join(" | "));
  assert.equal(box.kind, "StatementDialogue");
  assert.equal(box.kudos, 0);
  const closing = log.find((entry) => entry.text.startsWith("How exciting, I'll get a display put up immediately."));
  assert.ok(closing, log.map((entry) => entry.text).join(" | "));
  assert.equal(closing.kind, "NpcDialogue");
  assert.equal(closing.kudos, 5);
  assert.equal(getKudos(world, player), 5);
  assert.equal(player.getVarbit(VM.ardy), 1);
  assert.deepEqual(player.getAttribute(STATE).minas, ["hazeel_cult"]);
  assert.equal(player.spam.filter((message) => message === KUDOS_MESSAGE).length, 1);
  assert.deepEqual(player.sounds, [SOUND_KUDOS]);
  // Reported once: the next talk has nothing new and pays nothing.
  talkToMinas(world, player);
  assert.equal(getKudos(world, player), 5);
});

// rsprox 3278: a lamp report pays after "You're welcome!", hands out the lamp with a game message and
// a message box, and the conversation goes on to the next report.
test("Museum: lamp reports show the lamp box and go on to the next report", () => {
  const world = makeApi(new Set(["the_dig_site", "shield_of_arrav", "merlins_crystal", "making_history", "demon_slayer"]));
  const player = makePlayer({}, {}, []);
  const log = talkToMinasLogged(world, player);
  const lampBoxes = log.filter((entry) => entry.text === "You receive an old lamp.");
  assert.deepEqual(lampBoxes.map((entry) => [entry.kind, entry.kudos]),
    [["StatementDialogue", 10], ["StatementDialogue", 15], ["StatementDialogue", 20]]);
  const welcome = log.filter((entry) => entry.text === "You're welcome!");
  assert.deepEqual(welcome.map((entry) => entry.kudos), [5, 10, 15], "each lamp report pays once its last line is continued");
  // Demon Slayer (no lamp) pays before Minas's closing line shows.
  const delrith = log.find((entry) => entry.text.startsWith("Delrith! Incredible!"));
  assert.equal(delrith.kudos, 5);
  assert.equal(getKudos(world, player), 20);
  assert.deepEqual(new Set(player.getAttribute(STATE).minas),
    new Set(["shield_of_arrav", "merlins_crystal", "making_history", "demon_slayer"]));
  // Each lamp: the game message, and the box's own mesbox copy (rsprox 3278 ticks 5785, 5796, 5821).
  assert.equal(player.messages.filter((message) => message === "You receive an old lamp.").length, 6);
  assert.equal(player.spam.filter((message) => message === KUDOS_MESSAGE).length, 4);
  for (const varbit of [VM.silverlight, VM.soa, VM.soaVisible, VM.excalibur, VM.lathas]) assert.equal(player.getVarbit(varbit), 1, `varbit ${varbit}`);
  for (const lamp of [11185, 11186, 11187]) assert.equal(player.inventory.getAmount(lamp), 1, `lamp ${lamp}`);
});

// Curse of the Empty Lord's lamp has no lamp line after it, so the full bag must end the chat itself.
test("Museum: a full bag at a lamp report ends the conversation before the next report", () => {
  const robes = [I.GHOSTLY_ROBE, I.GHOSTLY_ROBE_2, I.GHOSTLY_BOOTS, I.GHOSTLY_HOOD, I.GHOSTLY_GLOVES, I.GHOSTLY_CLOAK];
  const items = Object.fromEntries(robes.map((id) => [id, 1]));
  for (let id = 1; Object.keys(items).length < 28; id++) items[id] = 1;
  const world = makeApi(new Set(["the_dig_site", "curse_of_the_empty_lord", "hazeel_cult"]));
  const player = makePlayer({}, items, []);
  const log = talkToMinasLogged(world, player);
  assert.equal(log.at(-1).text, "You're welcome!");
  assert.equal(log.some((entry) => entry.text.startsWith("I discovered the truth behind the Carnillean")), false);
  assert.equal(getKudos(world, player), 0);
  assert.deepEqual(player.getAttribute(STATE)?.minas ?? [], []);
  assert.equal(player.getVarbit(VM.staff), 0);
  assert.ok(player.messages.some((message) => message.includes("free inventory space")));
  // Room made: both reports pay in the next conversation.
  player.inventory.delete(1, 1);
  talkToMinas(world, player);
  assert.equal(getKudos(world, player), 15);
  assert.equal(player.getVarbit(VM.staff), 2);
});

test("Museum: a report whose lamp the player still holds pays without a second lamp or lamp line", () => {
  const world = makeApi(new Set(["the_dig_site", "shield_of_arrav", "rune_mysteries"]));
  const player = makePlayer({}, { 11186: 1 }, []);
  const log = talkToMinasLogged(world, player);
  assert.equal(log.some((entry) => entry.text === "You receive an old lamp."), false);
  assert.equal(player.messages.includes("You receive an old lamp."), false);
  assert.equal(player.inventory.getAmount(11186), 1);
  // The conversation still goes on to Rune Mysteries.
  assert.equal(getKudos(world, player), 10);
});

test("Museum: shared timeline displays show the later report and come back on login", () => {
  const world = makeApi(new Set(["the_dig_site", "priest_in_peril", "in_aid_of_the_myreque"]));
  const player = makePlayer({}, {}, []);
  talkToMinas(world, player);
  assert.equal(getKudos(world, player), 10);
  assert.equal(player.getVarbit(VM.salveKnights), 2);
  // Whatever order they were reported in, login shows each display at its highest value.
  const relogged = makePlayer({ [STATE]: { minas: ["curse_of_the_empty_lord", "temple_of_ikov", "hazeel_cult", "priest_in_peril"] } });
  replay(world, relogged);
  assert.equal(relogged.getVarbit(VM.staff), 2);
  assert.equal(relogged.getVarbit(VM.ardy), 1);
  assert.equal(relogged.getVarbit(VM.salveKnights), 1);
  assert.equal(relogged.getVarbit(VM.soa), 0);
  const ikov = makePlayer({ [STATE]: { minas: ["temple_of_ikov"] } });
  replay(world, ikov);
  assert.equal(ikov.getVarbit(VM.staff), 1);
});

test("Museum: Curse of the Empty Lord pays 10 Kudos and its 10,000 XP lamp only with the full ghostly robes", () => {
  const world = makeApi(new Set(["the_dig_site", "curse_of_the_empty_lord"]));
  const robes = [I.GHOSTLY_ROBE, I.GHOSTLY_ROBE_2, I.GHOSTLY_BOOTS, I.GHOSTLY_HOOD, I.GHOSTLY_GLOVES, I.GHOSTLY_CLOAK];
  const player = makePlayer({}, Object.fromEntries(robes.slice(1).map((id) => [id, 1])), []);
  talkToMinas(world, player);
  assert.equal(getKudos(world, player), 0, "a robe piece short");
  assert.equal(player.inventory.getAmount(11188), 0);
  const dressed = makePlayer({}, Object.fromEntries(robes.slice(2).map((id) => [id, 1])), [robes[0], robes[1]]);
  talkToMinas(world, dressed);
  assert.equal(getKudos(world, dressed), 10, "worn pieces count");
  assert.equal(dressed.inventory.getAmount(11188), 1);
  for (const id of robes.slice(2)) assert.equal(dressed.inventory.getAmount(id), 1, "the robes stay");
  talkToMinas(world, dressed);
  assert.equal(getKudos(world, dressed), 10, "reported once");
  dressed.setLevel("Attack", 49);
  const skill = { getName: () => "Attack", getIndex: () => 0 };
  world.itemAction({ player: dressed, item: dressed.inventory.get(dressed.inventory.slotOf(11188)), itemId: 11188, slot: dressed.inventory.slotOf(11188) });
  const prompt = world.xpreward.at(-1);
  assert.equal(prompt.minLevel, 50);
  dressed.setLevel("Attack", 50);
  assert.equal(prompt.onConfirm(skill, "Attack"), "<col=0000ff>Your wish has been granted!</col><br>You have been awarded 10,000 Attack experience!");
});

test("Museum: the Sailing salvage lamps open xpreward at 30/40/50 and pay 5,000/10,000/15,000 XP", () => {
  const world = makeApi(new Set());
  const skill = { getName: () => "Sailing", getIndex: () => 0 };
  for (const [itemId, minLevel, xp] of [[32871, 30, "5,000"], [32872, 40, "10,000"], [32873, 50, "15,000"]]) {
    const player = makePlayer({}, { [itemId]: 1 }, []);
    player.setLevel("Sailing", minLevel);
    const slot = player.inventory.slotOf(itemId);
    world.itemAction({ player, item: player.inventory.get(slot), itemId, slot });
    const prompt = world.xpreward.at(-1);
    assert.equal(prompt.player, player);
    assert.equal(prompt.minLevel, minLevel);
    assert.equal(prompt.skills, undefined, "any skill");
    assert.equal(prompt.onConfirm(skill, "Sailing"), `<col=0000ff>Your wish has been granted!</col><br>You have been awarded ${xp} Sailing experience!`);
    assert.equal(player.inventory.getAmount(itemId), 0);
    assert.equal(player.getExperience("Sailing"), Number(xp.replace(",", "")));
  }
});

test("Museum: Minas lamps enforce minimum level and full-bag retry without duplication", () => {
  const world = makeApi(new Set(["the_dig_site", "making_history"]));
  const player = makePlayer({}, {}, []);
  talkToMinas(world, player);
  assert.equal(getKudos(world, player), 5);
  assert.equal(player.inventory.getAmount(11187), 1);

  const skill = { getName: () => "Attack", getIndex: () => 0 };
  const slot = player.inventory.slotOf(11187);
  world.itemAction({ player, item: player.inventory.get(slot), itemId: 11187, slot });
  const prompt = world.xpreward.at(-1);
  assert.equal(prompt.minLevel, 20);
  player.setLevel("Attack", 19);
  assert.equal(prompt.onConfirm(skill, "Attack"), null);
  assert.equal(player.inventory.getAmount(11187), 1, "low-level rub keeps the lamp");
  assert.equal(player.getExperience("Attack"), 0);
  player.setLevel("Attack", 20);
  const retrySlot = player.inventory.slotOf(11187);
  world.itemAction({ player, item: player.inventory.get(retrySlot), itemId: 11187, slot: retrySlot });
  assert.ok(world.xpreward.at(-1).onConfirm(skill, "Attack"));
  assert.equal(player.inventory.getAmount(11187), 0);
  assert.equal(player.getExperience("Attack"), 1000);

  // Full bag at the report point: no Kudos, no lamp, no marked report; retry after making room.
  const fullItems = {};
  for (let id = 1; id <= 28; id++) fullItems[id] = 1;
  const full = makePlayer({}, fullItems, []);
  const fullWorld = makeApi(new Set(["the_dig_site", "making_history"]));
  talkToMinas(fullWorld, full);
  assert.equal(getKudos(fullWorld, full), 0);
  assert.equal(full.inventory.getAmount(11187), 0);
  assert.ok(full.messages.some((message) => message.includes("free inventory space")));
  full.inventory.delete(1, 1);
  talkToMinas(fullWorld, full);
  assert.equal(getKudos(fullWorld, full), 5);
  assert.equal(full.inventory.getAmount(11187), 1);
});

test("Museum: cleaning uses the fixed /51 table and replaces suppressed uniques with Unremarkable finds", () => {
  const world = makeApi(questFixtures());

  // Cache-verified unremarkable outcomes.
  assert.equal(CacheDefinitions.getItem(687).name, "Broken arrow");
  assert.equal(CacheDefinitions.getItem(1469).name, "Broken glass");
  assert.equal(CacheDefinitions.getItem(1203).name, "Iron dagger");
  assert.equal(CacheDefinitions.getItem(1627).name, "Uncut jade");
  assert.equal(CacheDefinitions.getItem(526).name, "Bones");
  assert.equal(CacheDefinitions.getItem(995).name, "Coins");

  // Fixed unique/common boundaries with every unique still unheld.
  let p = cleaner();
  cleanAt(world, p, 0);
  assert.equal(p.inventory.getAmount(I.OLD_SYMBOL), 1);
  p = cleaner();
  cleanAt(world, p, 6 / 102);
  assert.equal(p.inventory.getAmount(I.ANCIENT_SYMBOL), 1);
  p = cleaner();
  cleanAt(world, p, 24 / 102);
  assert.equal(p.inventory.getAmount(I.CLEAN_NECKLACE), 1);
  p = cleaner();
  cleanAt(world, p, 26 / 102);
  assert.equal(p.inventory.getAmount(I.POTTERY), 1);
  p = cleaner();
  cleanAt(world, p, 101.999 / 102);
  assert.equal(p.inventory.getAmount(I.ARROWHEADS), 1);

  // Holding Old symbol replaces its 6/102 slot with Unremarkable; the common
  // boundaries do not move and the denominator does not shrink.
  p = cleaner({ [I.OLD_SYMBOL]: 1 });
  cleanAt(world, p, 1 / 102, 0);
  assert.equal(p.inventory.getAmount(687), 1);
  assert.equal(p.inventory.getAmount(I.OLD_SYMBOL), 1);
  p = cleaner({ [I.OLD_SYMBOL]: 1 });
  cleanAt(world, p, 1 / 102, 116.999 / 117);
  assert.equal(p.inventory.getAmount(995), 5);
  p = cleaner({ [I.OLD_SYMBOL]: 1 });
  cleanAt(world, p, 26 / 102);
  assert.equal(p.inventory.getAmount(I.POTTERY), 1);
  p = cleaner({ [I.OLD_SYMBOL]: 1 });
  cleanAt(world, p, 101.999 / 102);
  assert.equal(p.inventory.getAmount(I.ARROWHEADS), 1);

  // With all unique slots suppressed, values below 26/102 are Unremarkable; 26/102 is Pottery.
  const allUniques = {
    [I.OLD_SYMBOL]: 1, [I.ANCIENT_SYMBOL]: 1, [I.OLD_COIN]: 1, [I.ANCIENT_COIN]: 1, [I.CLEAN_NECKLACE]: 1,
  };
  p = cleaner(allUniques);
  cleanAt(world, p, 25.999 / 102, 0);
  assert.equal(p.inventory.getAmount(687), 1);
  p = cleaner(allUniques);
  cleanAt(world, p, 26 / 102);
  assert.equal(p.inventory.getAmount(I.POTTERY), 1);

  // Conditional Unremarkable subtable boundaries: 26/26/26/13/13/13 of 117.
  const innerCases = [
    [25.999, 687], [26, 1469], [51.999, 1469], [52, 1203], [77.999, 1203],
    [78, 1627], [90.999, 1627], [91, 526], [103.999, 526], [104, 995],
  ];
  for (const [inner, itemId] of innerCases) {
    p = cleaner({ [I.OLD_SYMBOL]: 1 });
    cleanAt(world, p, 1 / 102, inner / 117);
    assert.equal(p.inventory.getAmount(itemId), itemId === 995 ? 5 : 1, `inner boundary ${inner} -> ${itemId}`);
  }
});

test("Museum: cleaning gives the common broken glass (1469), never the Digsite's (690)", () => {
  const world = makeApi(questFixtures());
  let common = 0;
  for (let inner = 0; inner < 117; inner++) {
    const p = cleaner({ [I.OLD_SYMBOL]: 1 });
    cleanAt(world, p, 1 / 102, (inner + 0.5) / 117);
    common += p.inventory.getAmount(1469);
    assert.equal(p.inventory.getAmount(690), 0, `inner ${inner}`);
  }
  assert.equal(common, 26, "the broken glass keeps its 26 of 117");
});

test("Museum: placing a unique artefact removes its duplicates from inventory and bank", () => {
  const world = makeApi(questFixtures());
  const player = makePlayer(assessed(I.OLD_SYMBOL), { ...TOOL_ITEMS }, EQUIPPED);
  player.inventory.adds(I.OLD_SYMBOL, 2);
  player.setBankItem(I.OLD_SYMBOL, 3);

  itemOnObject(world, player, I.OLD_SYMBOL, DISPLAY_EMPTY, 3262, 3448);

  assert.equal(player.inventory.getAmount(I.OLD_SYMBOL), 0);
  assert.equal(player.getBanks()[0].getAmount(I.OLD_SYMBOL), 0);
  assert.equal(getKudos(world, player), 10);
});

const DISPLAY_FINDS = [
  [I.OLD_SYMBOL, 3262, 3448, DISPLAY_EMPTY, VARBIT.oldSymbol],
  [I.ANCIENT_SYMBOL, 3262, 3450, DISPLAY_EMPTY, VARBIT.ancientSymbol],
  [I.POTTERY, 3259, 3452, 24543, VARBIT.pottery],
  [I.ANCIENT_COIN, 3259, 3450, DISPLAY_EMPTY, VARBIT.ancientCoin],
  [I.OLD_COIN, 3259, 3448, DISPLAY_EMPTY, VARBIT.oldCoin],
];

test("Museum: a find no archaeologist has seen stays in the backpack", () => {
  const world = makeApi(questFixtures());
  for (const [itemId, x, y, objectId, varbit] of DISPLAY_FINDS) {
    const player = makePlayer({}, { [itemId]: 1 });
    const event = itemOnObject(world, player, itemId, objectId, x, y);
    assert.equal(event.handled, true);
    play(player);
    assert.deepEqual(spoken(player), [SHOW_FIRST_LINE]);
    assert.ok(player.calls.some(([name, , animation]) => name === "sendInterfaceAnimation" && animation === 555));
    assert.equal(player.inventory.getAmount(itemId), 1);
    assert.equal(player.getVarbit(varbit), 0);
    assert.equal(getKudos(world, player), 0);
  }
});

test("Museum: each find is refused by every case but its own", () => {
  const world = makeApi(questFixtures());
  const all = DISPLAY_FINDS.map(([itemId]) => itemId);
  for (const [itemId] of DISPLAY_FINDS) {
    for (const [other, x, y, objectId] of DISPLAY_FINDS) {
      if (other === itemId) continue;
      const player = makePlayer(assessed(...all), { [itemId]: 1 });
      assert.equal(itemOnObject(world, player, itemId, objectId, x, y).handled, true);
      play(player);
      assert.deepEqual(spoken(player), [WRONG_CASE_LINE]);
      assert.equal(player.inventory.getAmount(itemId), 1);
      assert.equal(getKudos(world, player), 0);
    }
  }
});

// rsprox local 100664: arrowheads on a symbol case, and a vase or jewellery likewise (no capture).
test("Museum: a find with no case of its own is refused by a display case too", () => {
  const world = makeApi(questFixtures());
  for (const itemId of [I.ARROWHEADS, I.JEWELLERY, I.OLD_CHIPPED_VASE]) {
    const player = makePlayer({}, { [itemId]: 1 });
    assert.equal(itemOnObject(world, player, itemId, 12137, 3262, 3448).handled, true);
    play(player);
    assert.deepEqual(spoken(player), [WRONG_CASE_LINE]);
    assert.ok(player.calls.some(([name, , animation]) => name === "sendInterfaceAnimation" && animation === 575));
    assert.equal(player.inventory.getAmount(itemId), 1);
  }
});

// rsprox local 101177 ticks 23042-23361: animation 832, sounds 2739 and 3653, and the item box.
test("Museum: a placement plays its animation and sounds and shows the item box", () => {
  const world = makeApi(questFixtures());
  for (const [[itemId, x, y, objectId], kind] of DISPLAY_FINDS.map((find, i) => [find, ["symbol", "symbol", "pottery", "coin", "coin"][i]])) {
    const player = makePlayer(assessed(itemId), { [itemId]: 1 });
    itemOnObject(world, player, itemId, objectId, x, y);
    play(player);
    assert.deepEqual(player.animations, [832]);
    assert.deepEqual(player.sounds, [2739, 3653]);
    assert.deepEqual(spoken(player), [`You carefully place the ${kind} in the display and update the information.`]);
    assert.ok(!player.messages.some((message) => message.includes("display case")));
  }
});

test("Museum: the find used on any archaeologist is the one assessed, whatever else is carried", () => {
  const world = makeApi(questFixtures());
  const cases = [[I.ANCIENT_COIN, 44], [I.POTTERY, 22], [I.OLD_SYMBOL, 36], [I.ANCIENT_SYMBOL, 37], [I.OLD_COIN, 45]];
  const carried = Object.fromEntries([I.CLEAN_NECKLACE, ...cases.map(([itemId]) => itemId)].map((id) => [id, 1]));
  for (const archaeologist of [1903, 1904, 1905, 1906, 1907, 1908]) {
    const player = makePlayer({}, { ...carried });
    for (const [itemId, number] of cases) {
      player.texts.length = 0;
      itemOnNpc(world, player, itemId, archaeologist);
      play(player);
      const named = new Set(spoken(player).join(" ").match(/display case \d+/g));
      assert.deepEqual([...named], [`display case ${number}`], `${archaeologist}: ${player.texts.join(" | ")}`);
    }
    assert.deepEqual(player.getAttribute(STATE).dig.shown, cases.map(([itemId]) => itemId));
  }

  // Showing one find unlocks that find's case only.
  const player = makePlayer({}, { ...carried });
  itemOnNpc(world, player, I.ANCIENT_COIN, BARNABUS);
  play(player);
  itemOnObject(world, player, I.ANCIENT_COIN, DISPLAY_EMPTY, 3259, 3450);
  assert.equal(player.inventory.getAmount(I.ANCIENT_COIN), 0);
  itemOnObject(world, player, I.OLD_COIN, DISPLAY_EMPTY, 3259, 3448);
  assert.equal(player.inventory.getAmount(I.OLD_COIN), 1);
});

test("Museum: Minas does not play the no-report fallback after a report in the same chat", () => {
  const world = makeApi(new Set(["making_history"]));
  const player = makePlayer();
  talkToMinas(world, player);
  assert.equal(getKudos(world, player), 5);
  const said = player.texts.join(" | ");
  assert.ok(!said.includes("On second thoughts"), said);
  assert.ok(!said.includes("I'm sure you'll find more"), said);
});

test("Museum: VM_KUDOS wire mirrors persisted Kudos at 0/99/100 and preserves sibling bits", () => {
  const vm = CacheDefinitions.getVarbit(3637);
  assert.equal(vm.baseVar, 1010);
  assert.equal(vm.startBit, 0);
  assert.equal(vm.endBit, 10);

  const world = makeApi();
  const siblingBits = (1 << 11) | (1 << 12) | (1 << 13) | (1 << 14) | (1 << 15) | (1 << 16);
  for (const value of [0, 99, 100]) {
    const player = makePlayer({ [KUDOS]: value }, {}, []);
    player.setVarp(1010, siblingBits);
    replay(world, player);
    assert.equal(player.getVarbit(3637), value, `replay ${value}`);
    assert.equal(player.getVarp(1010) & siblingBits, siblingBits, `sibling bits ${value}`);
    assert.equal(player.configs.some(([id]) => id === 1010), false, "must not write the whole varp");
    assert.equal(getKudos(world, player), value, `event ${value}`);
  }

  // Award from 0 through the registered display handler.
  const displayWorld = makeApi(questFixtures());
  const display = makePlayer(assessed(I.OLD_SYMBOL), { [I.OLD_SYMBOL]: 1 }, []);
  display.setVarp(1010, siblingBits);
  itemOnObject(displayWorld, display, I.OLD_SYMBOL, DISPLAY_EMPTY, 3262, 3448);
  assert.equal(getKudos(displayWorld, display), 10);
  assert.equal(display.getVarbit(3637), 10);
  assert.equal(display.getVarp(1010) & siblingBits, siblingBits);

  // Award to 99 and 100 through the registered Minas transcript handler.
  for (const [start, expected] of [[94, 99], [95, 100]]) {
    const minasWorld = makeApi(new Set(["the_dig_site", "demon_slayer"]));
    const minasPlayer = makePlayer({ [KUDOS]: start }, {}, []);
    minasPlayer.setVarp(1010, siblingBits);
    talkToMinas(minasWorld, minasPlayer);
    assert.equal(getKudos(minasWorld, minasPlayer), expected);
    assert.equal(minasPlayer.getVarbit(3637), expected);
    assert.equal(minasPlayer.getVarp(1010) & siblingBits, siblingBits);
    assert.equal(minasPlayer.configs.some(([id]) => id === 1010), false);
  }
});

test("Museum: Check Kudos and Study as captured (busy, script 2524, the Kudos HUD and the reset sequence)", () => {
  const world = makeApi(new Set());
  const player = makePlayer({}, {}, []);
  // rsprox 227/01757.txt:292512-292519: busy, script 2524 [-1, -1], then vm_kudos_info (600).
  objectAction(world, "Information booth", "Check Kudos", player, 0, 3256, 3449, 0);
  assert.deepEqual(player.varbits.at(-1), [12393, 1]);
  const script = player.calls.findIndex(([key, id, args]) => key === "sendInterfaceScript" && id === 2524 && JSON.stringify(args) === "[-1,-1]");
  const open = player.calls.findIndex(([key, id]) => key === "sendInterface" && id === 600);
  assert.ok(script >= 0 && open > script, JSON.stringify(player.calls));
  world.api.emitCustomEvent("interface:closed", { player, interfaceId: 600 });
  assert.deepEqual(player.varbits.at(-1), [12393, 0], "busy clears when it closes");
});

function studyText(world, player, objectId) {
  player.strings.length = 0;
  objectAction(world, "Display case", "Study", player, objectId, 3250, 3450, 1);
  return player.strings.find(([uid]) => uid === ((534 << 16) | 2))?.[1];
}

test("Museum: display Study picks the post-report Wiki text for the same object id", () => {
  const world = makeApi();
  const cases = [
    [24622, "recent evidence from a brave adventurer suggests that Zamorak was not a god", "curse_of_the_empty_lord"],
    [24643, "Scorpius, the early 4th Age astrologer", "observatory_quest"],
    [24637, "However, recent information we have received suggests that Ivandis", "in_aid_of_the_myreque"],
    [24624, "It was this staff, wielded by Zamorak, which killed the god Zaros", "temple_of_ikov"],
  ];
  for (const [objectId, postText, report] of cases) {
    const before = makePlayer();
    assert.doesNotMatch(studyText(world, before, objectId), new RegExp(postText), `${objectId} before report`);

    const after = makePlayer({ [STATE]: { minas: [report] } });
    assert.match(studyText(world, after, objectId), new RegExp(postText), `${objectId} after ${report}`);
  }

  // Hazeel Cult's display only changes when the player sided with Hazeel.
  const noReport = makePlayer({ "quest.hazeel_cult.side": 1 });
  assert.doesNotMatch(studyText(world, noReport, 24655), /Of particular note was an evil lord/);
  const carnillean = makePlayer({ "quest.hazeel_cult.side": 0, [STATE]: { minas: ["hazeel_cult"] } });
  assert.doesNotMatch(studyText(world, carnillean, 24655), /Of particular note was an evil lord/);
  const hazeel = makePlayer({ "quest.hazeel_cult.side": 1, [STATE]: { minas: ["hazeel_cult"] } });
  assert.match(studyText(world, hazeel, 24655), /Of particular note was an evil lord/);
});

test("Museum: Curse of the Empty Lord report selects display 16's post-report text", () => {
  const world = makeApi(new Set(["the_dig_site", "curse_of_the_empty_lord"]));
  const robes = [I.GHOSTLY_ROBE, I.GHOSTLY_ROBE_2, I.GHOSTLY_BOOTS, I.GHOSTLY_HOOD, I.GHOSTLY_GLOVES, I.GHOSTLY_CLOAK];
  const player = makePlayer({}, Object.fromEntries(robes.slice(2).map((id) => [id, 1])), [robes[0], robes[1]]);
  talkToMinas(world, player);
  assert.deepEqual(player.getAttribute(STATE).minas, ["curse_of_the_empty_lord"]);
  assert.equal(getKudos(world, player), 10);
  assert.match(studyText(world, player, 24622), /recent evidence from a brave adventurer suggests that Zamorak was not a god/);
});


const KING_PAINTING = 24620; // vm_timeline_king_painting, display 46
const studyPainting = (world, player, objectId = KING_PAINTING, z = 2) =>
  objectAction(world, "Painting", "Study", player, objectId, 3256, 3455, z);

test("Museum: Study on the King Lathas painting opens display 46 with its 16 models (local 1002305 ticks 932-936)", () => {
  const world = makeApi();
  const player = makePlayer();
  assert.equal(studyPainting(world, player).handled, true);
  assert.deepEqual(player.varbits.at(-1), [12393, 1], "busy");
  assert.deepEqual(player.strings, [
    [(534 << 16) | 2, "5th Age - yr 98<br><br>A portrait of King Lathas of Ardougne."],
    [(534 << 16) | 84, "46"],
  ]);
  const models = player.calls.filter(([key]) => key === "sendInterfaceRawModel").map(([, uid, model]) => [uid & 0xffff, model]);
  const expected = [[66, 25520], ...Array.from({ length: 15 }, (_, i) => [67 + i, 25532 + i])];
  assert.deepEqual(models, expected, "vm_timeline_king_lathas_painting_model_1-16");
  assert.equal(player.calls.some(([key]) => key === "sendClientScript"), false, "no set_spinner for the painting");
  const hide = player.calls.findIndex(([key, uid, hidden]) => key === "sendInterfaceDisplayState" && uid === ((534 << 16) | 64) && hidden === true);
  const firstModel = player.calls.findIndex(([key]) => key === "sendInterfaceRawModel");
  assert.ok(hide >= 0 && hide < firstModel, "vm_timeline_map_text hidden before the models");
  const script = player.calls.findIndex(([key, id, args]) => key === "sendInterfaceScript" && id === 2524 && JSON.stringify(args) === "[0,100]");
  const lastModel = player.calls.findLastIndex(([key]) => key === "sendInterfaceRawModel");
  const open = player.calls.findIndex(([key, id]) => key === "sendInterface" && id === 534);
  assert.ok(lastModel < script && script < open, "models, then script 2524, then the modal");

  world.api.emitCustomEvent("interface:closed", { player, interfaceId: 534 });
  assert.deepEqual(player.varbits.at(-1), [12393, 0], "closing it is the display cases' reset");
});

test("Museum: the painting shows the Wiki's post-Making History text once Minas has been told", () => {
  const world = makeApi();
  const player = makePlayer({ [STATE]: { minas: ["making_history"] } });
  studyPainting(world, player);
  assert.match(player.strings[0][1], /^5th Age - yr 98<br><br>One of the survivors of the great battle became king in year 98/);
  assert.match(player.strings[0][1], /More information is available at a small museum north of Ardougne\.$/);
});

test("Museum: other Paintings, and the painting off its floor, are left to the rest of the server", () => {
  const world = makeApi();
  const player = makePlayer();
  assert.equal(studyPainting(world, player, 24620, 1).handled, false);
  assert.equal(studyPainting(world, player, 1, 2).handled, false);
  assert.deepEqual(player.strings, []);
});


function hudPlayer(t) {
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const { AreaManager } = require('../dist/game/model/areas/AreaManager');
  const core = PluginManager.getCoreApi(), world = makeApi(), frames = [];
  const channel = { kind:'test', remoteAddress:'127.0.0.1', isOpen:()=>true, send:()=>true,
    close(){}, onData(){}, onError(){}, onClose(){} };
  const p = new Player(new PlayerSession(channel), new core.Location(3245,3443));
  p.setIndex(1750); p.setUsername('museum-hud'); p.setRegistered(true); p.setNeedsPlacement(false);
  p.setAttribute(KUDOS,37);
  p.getSession().sendClientPacket = frame => { frames.push(Buffer.from(frame)); return true; };
  const previous = AreaManager.areas; AreaManager.areas = world.areas;
  t.after(()=>{ if(p.getArea())p.getArea().leave(p,true); p.setRegistered(false); AreaManager.areas=previous; });
  const at = (x,y,z=0) => { p.moveTo(new core.Location(x,y,z)); AreaManager.process(p); };
  const mounted = () => p.getPacketSender().getSubInterfaceAt((161<<16)|8)?.groupId === 532;
  return {p,at,mounted,frames,world};
}

const studyCase = (f) => objectAction(f.world, "Display case", "Study", f.p, 24622, 3253, 3442, 1);
const closeCase = (f) => f.world.api.emitCustomEvent("interface:closed", { player: f.p, interfaceId: 534 });
const hudOpens = (f) => f.frames.filter((b) => b.equals(require('../dist/net/protocol/ClientProtocol').encodeWidgetOpenSub((161<<16)|8,532,1))).length;

test('Museum: Study hides the Kudos HUD and the case closing brings it back (227/01723.txt ticks 14869-14871)', t => {
  const f=hudPlayer(t);
  f.at(3253,3442,1); assert.equal(f.mounted(),true);
  studyCase(f); assert.equal(f.mounted(),false,'the HUD closes as the case opens');
  closeCase(f); assert.equal(f.mounted(),true,'and comes back when it closes');
});

test('Museum: a case closing after leaving the museum leaves the HUD closed; re-entry mounts it once', t => {
  const f=hudPlayer(t);
  f.at(3253,3442,1); studyCase(f);
  f.at(3210,3424); closeCase(f);
  assert.equal(f.mounted(),false,'no HUD outside the museum');
  f.at(3253,3442,1); studyCase(f);
  f.at(3251,3449,1); f.at(3253,3442,1);
  const opens=hudOpens(f); closeCase(f);
  assert.equal(f.mounted(),true); assert.equal(hudOpens(f),opens,'re-entry already mounted it; the close adds no second one');
});

test('Museum: native exterior approach has no Kudos HUD; entry mounts and exit closes the actual packet', t => {
  const {encodeWidgetOpenSub,encodeWidgetCloseSub}=require('../dist/net/protocol/ClientProtocol');
  const f=hudPlayer(t);
  // Normal-world960: these approach tiles precede the first532 mount (tick1442).
  for(const [x,y] of [[3245,3443],[3247,3445],[3249,3446],[3251,3447]]) {
    f.at(x,y); assert.equal(f.mounted(),false,'outdoor road '+x+','+y);
  }
  f.at(3255,3449); assert.equal(f.mounted(),true);
  assert.ok(f.frames.some(b=>b.equals(encodeWidgetOpenSub((161<<16)|8,532,1))));
  assert.equal(f.p.getPacketSender().getVarbit(3637),37);
  f.at(3249,3447); assert.equal(f.mounted(),false);
  assert.ok(f.frames.some(b=>b.equals(encodeWidgetCloseSub((161<<16)|8))));
  assert.equal(f.p.getAttribute(KUDOS),37,'HUD visibility never changes earned Kudos');
});

test('Museum: cache hall/stair-wing footprint covers all floors and retains the basement', t => {
  const f=hudPlayer(t);
  for(const z of [0,1,2]) {
    for(const [x,y]of [[3253,3442],[3267,3455],[3265,3456],[3267,3459]]) {
      f.at(x,y,z); assert.equal(f.mounted(),true,'interior '+[x,y,z]);
    }
    for(const [x,y]of [[3251,3449],[3269,3449],[3255,3440],[3255,3457],[3266,3461]]) {
      f.at(x,y,z); assert.equal(f.mounted(),false,'outside cache walls '+[x,y,z]);
    }
  }
  f.at(1750,4950); assert.equal(f.mounted(),true,'natural-history basement unchanged');
  f.at(3210,3424); assert.equal(f.mounted(),false,'teleport away closes the HUD');
});


function cleaningTicks(count) {
  for (let i = 0; i < count; i++) PluginManager.getCoreApi().TaskManager.process();
}

test("each cleaning swing picks the rock pick or the brush, with its line, sequence, dust and synth (rsprox 923136)", () => {
  const world = makeApi(questFixtures()), player = cleaner({ [I.UNCLEANED_FIND]: 2 });
  const originalRandom = Math.random;
  // Rock pick; the find crumbles (0.01 < 0.14); the next swing is the brush.
  Math.random = (() => { const values = [0, 0.01, 0.99]; return () => values.shift() ?? 0.5; })();
  try {
    itemOnObject(world, player, I.UNCLEANED_FIND, TABLE, 3259, 3444);
    assert.deepEqual(player.spam, ["You clean the find with your rock pick."]);
    assert.deepEqual([player.animations, player.graphics], [[6459], [1076]]);
    cleaningTicks(6);
  } finally {
    Math.random = originalRandom;
  }
  assert.equal(player.inventory.getAmount(I.UNCLEANED_FIND), 1);
  assert.ok(player.spam.some((line) => line.startsWith("The find crumbles to dust")), "the crumble line is spam");
  assert.deepEqual(player.spam.filter((line) => line.startsWith("You clean")), ["You clean the find with your rock pick.", "You clean the find with your brush."]);
  assert.deepEqual([player.animations, player.graphics], [[6459, 6217], [1076, 1054]]);
  assert.deepEqual(player.calls.filter(([key]) => key === "sendSoundEffect").map(([, id]) => id), [3593, 3594]);
});

// rsprox 923136 ticks 785, 790, 796 and 921773 ticks 18846, 18851, 18857: the first result 5 ticks after
// the first swing, then every 6. Result lines are spam, except the five unique finds (game messages).
test("cleaning results come 5 ticks after the first swing then every 6, with the recorded lines and types", () => {
  const world = makeApi(questFixtures()), player = cleaner({ [I.UNCLEANED_FIND]: 3 });
  const originalRandom = Math.random;
  // Swing (tool 0), then a pottery find (no crumble; the common band), swing, then an old coin (unique), swing.
  const values = [0, 0.5, 30.5 / 102, 0, 0.5, 13 / 102, 0];
  Math.random = () => values.shift() ?? 0.99;
  try {
    itemOnObject(world, player, I.UNCLEANED_FIND, TABLE, 3259, 3444);
    cleaningTicks(4);
    assert.equal(player.inventory.getAmount(I.UNCLEANED_FIND), 3, "nothing on the fourth tick");
    cleaningTicks(1);
    assert.equal(player.inventory.getAmount(I.UNCLEANED_FIND), 2, "the first result on the fifth tick");
    assert.ok(player.spam.includes("You find some pottery."), "a common find is spam with the recorded line");
    cleaningTicks(5);
    assert.equal(player.inventory.getAmount(I.UNCLEANED_FIND), 2, "nothing five ticks later");
    cleaningTicks(1);
    assert.equal(player.inventory.getAmount(I.UNCLEANED_FIND), 1, "the next result six ticks after the first");
  } finally {
    Math.random = originalRandom;
  }
  assert.ok(player.messages.includes("You find a shiny coin."), "a unique find is a game message");
  assert.ok(!player.spam.includes("You find a shiny coin."));
});

test("specimen rocks play the recorded pickup animation, line and sound on a Take (rsprox 243/923136)", () => {
  const world = makeApi(questFixtures()), player = cleaner();
  objectAction(world, "Dig Site specimen rocks", "Take", player, ROCKS, 3261, 3440);
  assert.equal(player.inventory.getAmount(I.UNCLEANED_FIND), 1);
  assert.equal(player.animations?.at(-1), CacheDefinitions.getSeqId("human_pickupfloor"));
  assert.deepEqual(player.spam, ["You sort through the pile of finds and take a random rock. Now to clean it!"]);
  assert.deepEqual(player.calls.filter(([key]) => key === "sendSoundEffect").map(([, id]) => id), [2581]);
});

test("Clean at the specimen table processes successive finds and cancels after relocation", () => {
  const world = makeApi(questFixtures()), player = cleaner({ [I.UNCLEANED_FIND]: 3 });
  world.object.get("Specimen table")?.Clean({ player, object: {}, objectId: TABLE, location: { x: 3259, y: 3444, z: 0 } });
  cleaningTicks(6);
  assert.equal(player.inventory.getAmount(I.UNCLEANED_FIND), 2, "one find after the cleaning cycle");
  cleaningTicks(6);
  assert.equal(player.inventory.getAmount(I.UNCLEANED_FIND), 1, "the next find needs no new click");
  player.moveTo(new (PluginManager.getCoreApi().Location)(3200, 3200, 0));
  cleaningTicks(12);
  assert.equal(player.inventory.getAmount(I.UNCLEANED_FIND), 1, "relocation retains the remaining input");
  assert.equal(player.getSkill(), null);
});

test("using a clean necklace on an archaeologist presents item boxes and consumes the hand-in once", () => {
  const world = makeApi(questFixtures()), player = cleaner({ [I.CLEAN_NECKLACE]: 1 });
  const enchantRecipe = () => ({ player, spellName: "Lvl-3 Enchant", itemId: I.RUBY_NECKLACE, resultId: I.DIGSITE_PENDANT_5_, declined: false });
  const before = enchantRecipe();
  world.api.emitCustomEvent("magic:enchant-item-policy", before);
  assert.equal(before.declined, true, "holding a clean necklace does not teach the enchantment yet");
  assert.equal(before.message, "You have not yet discovered the secret to enchanting ruby necklaces.");
  const event = itemOnNpc(world, player, I.CLEAN_NECKLACE, BARNABUS);
  assert.equal(event.handled, true, "the selected necklace starts its canonical assessment");
  const boxes = [];
  for (let guard = 0; guard < 100; guard++) {
    const current = player.manager.getCurrent?.();
    if (!current) break;
    if (current.constructor.name === "ItemStatementDialogue") {
      if (boxes.length === 0) assert.equal(player.messages.some((text) => text.includes("The archaeologist shows")), false, "later boxes wait for their continue");
      boxes.push(current.getText());
    }
    player.manager.advance();
  }
  assert.equal(boxes.length, 3);
  assert.ok(boxes.at(-1).includes("You can make enchanted ruby necklaces."));
  assert.equal(player.inventory.getAmount(I.CLEAN_NECKLACE), 0);
  assert.equal(player.messages.filter((text) => text.includes("The archaeologist shows")).length, 1, "each box has its ordinary single chat echo");
  assert.ok(player.snapshot()[STATE].dig.shown.includes(I.CLEAN_NECKLACE));
  const after = enchantRecipe();
  world.api.emitCustomEvent("magic:enchant-item-policy", after);
  assert.equal(after.declined, false, "the lesson unlocks ruby necklace enchanting");
  assert.equal(after.message, undefined);
  cleanAt(world, player, 24 / 102, 0);
  assert.equal(player.inventory.getAmount(I.CLEAN_NECKLACE), 0, "the learned necklace slot becomes an unremarkable find");
  assert.equal(player.inventory.getAmount(687), 1);
});

test("Museum: any of the six archaeologists teaches the ruby necklace enchantment", () => {
  const world = makeApi(questFixtures());
  for (const archaeologist of [1903, 1904, 1905, 1906, 1907, 1908]) {
    const player = cleaner({ [I.CLEAN_NECKLACE]: 1 });
    const event = itemOnNpc(world, player, I.CLEAN_NECKLACE, archaeologist);
    assert.equal(event.handled, true, `${archaeologist}: the clean necklace starts an assessment`);
    play(player);
    assert.equal(player.inventory.getAmount(I.CLEAN_NECKLACE), 0, `${archaeologist}: hand-in consumes it`);
    const recipe = {
      player, spellName: "Lvl-3 Enchant", itemId: I.RUBY_NECKLACE,
      resultId: I.DIGSITE_PENDANT_5_, declined: false,
    };
    world.api.emitCustomEvent("magic:enchant-item-policy", recipe);
    assert.equal(recipe.declined, false, `${archaeologist}: the lesson unlocks ruby necklace enchanting`);
  }
});

test("Museum: talking to an archaeologist about a clean necklace consumes it and teaches the lesson", () => {
  const world = makeApi(questFixtures());
  const player = cleaner({ [I.CLEAN_NECKLACE]: 1 });
  const originalRandom = Math.random;
  Math.random = () => 0.7; // choose the "I found something interesting." alternative uniformly.
  try {
    world.anyNpc["Talk-to"]({
      player, npc: { getId: () => BARNABUS }, npcId: BARNABUS,
      definition: world.api.core.NpcDefinition.forId(BARNABUS), handled: false,
    });
    play(player, "I found something interesting");
  } finally {
    Math.random = originalRandom;
  }
  assert.equal(player.inventory.getAmount(I.CLEAN_NECKLACE), 0);
  assert.ok(player.snapshot()[STATE].dig.shown.includes(I.CLEAN_NECKLACE));
  const recipe = {
    player, spellName: "Lvl-3 Enchant", itemId: I.RUBY_NECKLACE,
    resultId: I.DIGSITE_PENDANT_5_, declined: false,
  };
  world.api.emitCustomEvent("magic:enchant-item-policy", recipe);
  assert.equal(recipe.declined, false);

  const incomplete = makeApi(new Set());
  const newcomer = makePlayer({ [STATE]: { dig: { shown: [I.CLEAN_NECKLACE] } } }, { [I.CLEAN_NECKLACE]: 1 }, []);
  const refused = {
    player: newcomer, spellName: "Lvl-3 Enchant", itemId: I.RUBY_NECKLACE,
    resultId: I.DIGSITE_PENDANT_5_, declined: false,
  };
  incomplete.api.emitCustomEvent("magic:enchant-item-policy", refused);
  assert.equal(refused.declined, true, "The Dig Site completion is required even with a shown necklace");
});


test("item-use cleaning shares the loop, restarts once, and retains input when tools disappear", () => {
  const world = makeApi(questFixtures()), player = cleaner({ [I.UNCLEANED_FIND]: 3 });
  itemOnObject(world, player, I.UNCLEANED_FIND, TABLE, 3259, 3444);
  itemOnObject(world, player, I.UNCLEANED_FIND, TABLE, 3259, 3444);
  assert.equal(player.inventory.getAmount(I.UNCLEANED_FIND), 3, "clicks start a cycle without an early free result");
  cleaningTicks(6);
  assert.equal(player.inventory.getAmount(I.UNCLEANED_FIND), 2, "restarting leaves one running action");
  player.inventory.deleteNumber(I.TROWEL, 1);
  cleaningTicks(12);
  assert.equal(player.inventory.getAmount(I.UNCLEANED_FIND), 2, "a missing tool stops before consuming the next find");
  assert.equal(player.getSkill(), null);
  const remote = cleaner({ [I.UNCLEANED_FIND]: 1 });
  remote.moveTo(new (PluginManager.getCoreApi().Location)(3200, 3200, 0));
  itemOnObject(world, remote, I.UNCLEANED_FIND, TABLE, 3259, 3444);
  cleaningTicks(12);
  assert.equal(remote.inventory.getAmount(I.UNCLEANED_FIND), 1, "a stale table callback cannot begin remotely");
});

test("inventory hard-interruption cancels only Museum's active cleaning identity", () => {
  const world = makeApi(questFixtures()), player = cleaner({ [I.UNCLEANED_FIND]: 3 });
  const start = () => world.object.get("Specimen table").Clean({ player, object: {}, objectId: TABLE, location: { x: 3259, y: 3444, z: 0 } });
  start();
  world.api.emitCustomEvent("player:interaction-cleared", { player, reason: "item" });
  cleaningTicks(12);
  assert.equal(player.inventory.getAmount(I.UNCLEANED_FIND), 3);
  assert.equal(player.getSkill(), null);
  start();
  let cancelled = 0;
  const replacement = { cancel() { cancelled++; } };
  player.setSkill(replacement);
  world.api.emitCustomEvent("player:interaction-cleared", { player, reason: "item" });
  assert.equal(player.getSkill(), replacement, "stale Museum action cannot clear a replacement skill");
  assert.equal(cancelled, 0);
  cleaningTicks(12);
  assert.equal(player.inventory.getAmount(I.UNCLEANED_FIND), 3);
  player.setSkill(null);
});

test("native inventory item-use clearPendingAction stops the next Museum cleaning commit", t => {
  const world = makeApi(questFixtures()), player = cleaner({ [I.UNCLEANED_FIND]: 3 });
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const { UseItemPacketListener } = require("../dist/net/packet/impl/UseItemPacketListener");
  player.getCombat = () => ({ clearInteraction() {}, setCastSpell() {} });
  player.getFollowing = () => null;
  player.clearPendingAction = Player.prototype.clearPendingAction;
  player.interactionCleared = Player.prototype.interactionCleared;
  player.inventory.capacity = () => 28;
  player.inventory.getItems = () => player.inventory.slots.map((_, slot) => player.inventory.get(slot));
  const emit = PluginManager.emitCustomEvent.bind(PluginManager);
  t.mock.method(PluginManager, "emitCustomEvent", (name, event) => {
    if (event.player === player) world.api.emitCustomEvent(name, event);
    else emit(name, event);
  });
  world.object.get("Specimen table").Clean({ player, object: {}, objectId: TABLE, location: { x: 3259, y: 3444, z: 0 } });
  cleaningTicks(4); // the first result is due on the fifth tick
  UseItemPacketListener.itemOnItem(player, player.inventory.slotOf(I.TROWEL), player.inventory.slotOf(I.ROCK_PICK));
  assert.equal(player.getSkill(), null, "actual inventory-use producer clears Museum's skill");
  cleaningTicks(12);
  assert.equal(player.inventory.getAmount(I.UNCLEANED_FIND), 3, "replacing use retains every pending input");
});
