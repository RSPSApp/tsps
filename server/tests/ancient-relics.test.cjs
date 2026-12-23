// Camdozaal relics handed to Curator Haig Halen.
// From server/: node --test tests/ancient-relics.test.cjs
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

const NpcDialogues = require("../plugins/npcs/NpcDialogues.plugin.js");
const Museum = require("../plugins/world/Museum.plugin.js");
const Kudos = require("../plugins/world/museum/Kudos.Museum.js");
const Relics = require("../plugins/minigames/camdozaal/Relics.Camdozaal.js");

const QUEST = "test:below-ice-mountain";
const CLAIMED = Relics._test.CLAIMED_ATTRIBUTE;
const OPTION = Relics._test.OPTION;
const COIN_LINE = Relics._test.COIN_LINE;
const KUDOS = "museum:kudos";

let ids;
let core;
let baseConditionHooks = 0;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  core = PluginManager.getCoreApi();
  baseConditionHooks = PluginManager.npcDialogueConditionHooks.length;
  const obj = (name) => CacheDefinitions.getObjId(name);
  const varbit = (name) => CacheDefinitions.getVarbitId(name);
  ids = {
    curator: CacheDefinitions.getNpcId("curator"),
    globe: obj("camdozaal_relic_1"),
    ledger: obj("camdozaal_relic_2"),
    coins: obj("coins"),
    globeVarbit: varbit("camdozaal_museum_relic_1"),
    ledgerVarbit: varbit("camdozaal_museum_relic_2"),
  };
  for (const [name, id] of Object.entries(ids)) assert.equal(Number.isInteger(id), true, name);
});
afterEach(() => {
  PluginManager.npcDialogueConditionHooks.length = baseConditionHooks;
});

function makeInventory(stacks) {
  const slots = new Array(28).fill(null);
  const item = (id, amount) => ({ getId: () => id, getAmount: () => amount, amount });
  stacks.forEach(([id, amount], index) => { slots[index] = item(id, amount); });
  return {
    slots,
    getAmount: (id) => slots.reduce((sum, entry) => sum + (entry?.getId() === id ? entry.amount : 0), 0),
    delete(id, amount) {
      const index = slots.findIndex((entry) => entry?.getId() === id);
      if (index < 0) return;
      const left = slots[index].amount - amount;
      slots[index] = left > 0 ? item(id, left) : null;
    },
    adds(id, amount) {
      const stack = slots.findIndex((entry) => entry?.getId() === id);
      if (stack >= 0) { slots[stack] = item(id, slots[stack].amount + amount); return; }
      slots[slots.indexOf(null)] = item(id, amount);
    },
  };
}

function makePlayer(stacks, attributes = {}) {
  const attrs = new Map(Object.entries(attributes));
  const varps = new Map();
  const sender = new Proxy({
    sendVarbit(id, value) {
      const { baseVar, startBit, endBit } = CacheDefinitions.getVarbit(id);
      const mask = ((1 << (endBit - startBit + 1)) - 1) << startBit;
      varps.set(baseVar, ((varps.get(baseVar) ?? 0) & ~mask) | ((value << startBit) & mask));
      return sender;
    },
    getVarbit(id) {
      const { baseVar, startBit, endBit } = CacheDefinitions.getVarbit(id);
      return ((varps.get(baseVar) ?? 0) >>> startBit) & ((1 << (endBit - startBit + 1)) - 1);
    },
    sendTypedMessage() { return sender; },
    sendSound() { return sender; },
    isChatboxInterface() { return true; },
  }, { get(target, key) { return key in target ? target[key] : () => sender; } });
  const player = {
    getAttribute: (key) => attrs.get(key),
    setAttribute: (key, value) => { attrs.set(key, value); },
    getUsername: () => "relic-test",
    getDisplayName: () => "relic-test",
    getAppearance: () => ({ isMale: () => true, getPronouns: () => 0 }),
    getPacketSender: () => sender,
    getDialogueManager: () => player.manager,
    getInventory: () => player.inventory,
    getInterfaceId: () => -1,
    isRegistered: () => true,
    performAnimation() {},
    sendMessage: (message) => { player.messages.push(message); },
    messages: [],
    varbit: (id) => sender.getVarbit(id),
    menu: null,
    lines: [],
    attrs,
    inventory: makeInventory(stacks),
  };
  player.manager = new DialogueManager(player);
  return player;
}

function makeWorld({ kudos = "museum" } = {}) {
  const custom = new Map();
  let anyNpc = null;
  const api = {
    core,
    persistAttribute() {},
    onCustomEvent(name, handler) { custom.set(name, [...(custom.get(name) ?? []), handler]); },
    emitCustomEvent(name, payload) {
      if (name === "quest:is-complete" && payload.key === "below_ice_mountain") {
        payload.complete = payload.player.getAttribute(QUEST) === true;
      }
      for (const handler of custom.get(name) ?? []) handler(payload);
    },
    onObjectInteraction() {},
    onItemOnObject() {},
    onItemOnNpc() {},
    onItemAction() {},
    onNpcDialogueCondition(handler) { PluginManager.npcDialogueConditionHooks.push({ pluginName: "AncientRelicTest", handler }); },
    onNpcDialogueVariant() {},
    onInterfaceActionButton() {},
    onItemDropPolicy() {},
    onAnyNpcInteraction(actions) { anyNpc = actions; },
    onPlayerLogin() {},
    registerArea() {},
    sendMultiChatboxPrompt(player, title, ...flat) {
      const options = [];
      for (let i = 0; i < flat.length; i += 2) options.push([flat[i], flat[i + 1]]);
      player.menu = { title, options };
      return true;
    },
  };
  if (kudos === "museum") Museum.register(api);
  if (kudos === "unit") Kudos.register(api);
  Relics(api);
  NpcDialogues.register(api);
  return { get anyNpc() { return anyNpc; } };
}

function play(player, choices = []) {
  const queue = [...choices];
  for (let guard = 0; guard < 200; guard++) {
    if (player.menu) {
      const { title, options } = player.menu;
      player.menu = null;
      player.lines.push({ menu: title, options: options.map(([label]) => label) });
      const wanted = queue.shift();
      const option = options.find(([label]) => label === wanted);
      assert.ok(option, `no ${JSON.stringify(wanted)} in ${JSON.stringify(options.map(([label]) => label))}`);
      option[1]();
      continue;
    }
    const current = player.getDialogueManager().getCurrent();
    if (!current) return;
    const text = current.getText?.();
    if (text) player.lines.push(text.replace(/\s+/g, " "));
    player.getDialogueManager().advance();
  }
  assert.fail("dialogue did not finish");
}

function talk(world, player) {
  world.anyNpc["Talk-to"]({
    player,
    npcId: ids.curator,
    definition: { getName: () => "Curator Haig Halen", getId: () => ids.curator },
  });
}

test("the first globe is 1 Kudos and 200 coins, and he names the globe", () => {
  const world = makeWorld();
  const player = makePlayer([[ids.globe, 1]], { [QUEST]: true, [KUDOS]: 10 });
  talk(world, player);
  play(player, [OPTION]);
  assert.ok(player.lines.includes("This Ancient globe seems to show new constellations. What a discovery!"));
  assert.ok(player.messages.includes(COIN_LINE));
  assert.equal(player.inventory.getAmount(ids.globe), 0);
  assert.equal(player.inventory.getAmount(ids.coins), 200);
  assert.equal(player.attrs.get(KUDOS), 11);
  assert.equal(player.varbit(ids.globeVarbit), 1);
  assert.equal(player.attrs.get(CLAIMED), 1);
});

test("a second globe is 100 coins and no more Kudos", () => {
  const world = makeWorld();
  const player = makePlayer([[ids.globe, 1]], { [QUEST]: true, [KUDOS]: 11, [CLAIMED]: 1 });
  talk(world, player);
  play(player, [OPTION]);
  assert.ok(player.lines.includes("We already have examples of these other relics in the museum, but they will add nicely to our collection."));
  assert.equal(player.inventory.getAmount(ids.coins), 100);
  assert.equal(player.attrs.get(KUDOS), 11);
  assert.equal(player.inventory.getAmount(ids.globe), 0);
});

test("a carried ledger is handed in before a duplicate globe", () => {
  const world = makeWorld();
  const player = makePlayer([[ids.globe, 1], [ids.ledger, 1]], { [QUEST]: true, [CLAIMED]: 1 });
  talk(world, player);
  play(player, [OPTION]);
  assert.ok(player.lines.includes("I wonder what secrets this Ancient ledger holds. It's a unique find!"));
  assert.equal(player.inventory.getAmount(ids.ledger), 0);
  assert.equal(player.inventory.getAmount(ids.globe), 1);
  assert.equal(player.inventory.getAmount(ids.coins), 200);
  assert.equal(player.varbit(ids.ledgerVarbit), 1);
});

test("the relic option is absent when he is carrying no relic", () => {
  const world = makeWorld();
  const player = makePlayer([], { [QUEST]: true });
  talk(world, player);
  play(player, ["Have you any interesting news?"]);
  const menus = player.lines.filter((line) => line.menu);
  assert.equal(menus.some((menu) => menu.options.includes(OPTION)), false);
});

test("a handed-in relic is not marked claimed until Kudos are awarded", () => {
  const world = makeWorld({ kudos: "none" });
  const player = makePlayer([[ids.globe, 1]], { [QUEST]: true, [KUDOS]: 10 });
  talk(world, player);
  play(player, ["More...", OPTION]);
  assert.equal(player.inventory.getAmount(ids.globe), 0);
  assert.equal(player.inventory.getAmount(ids.coins), 200);
  assert.equal(player.attrs.get(KUDOS), 10);
  assert.equal(player.attrs.get(CLAIMED) ?? 0, 0);
  assert.equal(player.varbit(ids.globeVarbit), 0);
});

test("the free-to-play kudos unit awards the relic without the members museum", () => {
  const world = makeWorld({ kudos: "unit" });
  const player = makePlayer([[ids.globe, 1]], { [QUEST]: true, [KUDOS]: 10 });
  talk(world, player);
  play(player, ["More...", OPTION]);
  assert.equal(player.attrs.get(KUDOS), 11);
  assert.equal(player.attrs.get(CLAIMED), 1);
  assert.equal(player.varbit(ids.globeVarbit), 1);
  assert.equal(player.inventory.getAmount(ids.coins), 200);
});

test("the option stays off the menu before Below Ice Mountain", () => {
  const world = makeWorld();
  const player = makePlayer([[ids.globe, 1]], { [QUEST]: false });
  talk(world, player);
  play(player, ["Have you any interesting news?"]);
  const menus = player.lines.filter((line) => line.menu);
  assert.equal(menus.some((menu) => menu.options.includes(OPTION)), false);
});
