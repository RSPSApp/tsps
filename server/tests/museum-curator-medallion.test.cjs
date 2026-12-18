// Curator Haig Halen's "How do I get a medallion?" (Wiki: Curator Haig Halen and its transcript).
// From server/: node --test tests/museum-curator-medallion.test.cjs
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
const Medallion = require("../plugins/world/museum/Medallion.Museum.js");

const OPTION = "How do I get a medallion?";
const DIG_SITE = "test:the-dig-site";
const PAID = Medallion._test.PAID_ATTRIBUTE;
const CLEAN_NECKLACE = 11195;

let ids;
let core;
let baseConditionHooks = 0;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  core = PluginManager.getCoreApi();
  baseConditionHooks = PluginManager.npcDialogueConditionHooks.length;
  const items = core.ItemIds;
  ids = {
    curator: CacheDefinitions.getNpcId("curator"),
    medallion: items.CURATORS_MEDALLION,
    ruby: items.RUBY,
    cosmic: items.COSMIC_RUNE,
    fire: items.FIRE_RUNE,
    pendant: items.DIGSITE_PENDANT_3_,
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

function makePlayer(stacks, { discovered = true, paid = 0 } = {}) {
  const attrs = new Map([[DIG_SITE, discovered], [PAID, paid]]);
  if (discovered) attrs.set("museum:state", { dig: { shown: [CLEAN_NECKLACE] } });
  const sender = new Proxy({ isChatboxInterface() { return true; } },
    { get(target, key) { return key in target ? target[key] : () => sender; } });
  const player = {
    getAttribute: (key) => attrs.get(key),
    setAttribute: (key, value) => { attrs.set(key, value); },
    getUsername: () => "medallion-test",
    getDisplayName: () => "medallion-test",
    getAppearance: () => ({ isMale: () => true, getPronouns: () => 0 }),
    getPacketSender: () => sender,
    getDialogueManager: () => player.manager,
    getInventory: () => player.inventory,
    getInterfaceId: () => -1,
    isRegistered: () => true,
    performAnimation() {},
    sendMessage: (message) => { player.messages.push(message); },
    messages: [],
    menu: null,
    lines: [],
    attrs,
    inventory: makeInventory(stacks),
  };
  player.manager = new DialogueManager(player);
  return player;
}

function makeWorld() {
  const custom = new Map();
  let anyNpc = null;
  const api = {
    core,
    persistAttribute() {},
    onCustomEvent(name, handler) { custom.set(name, [...(custom.get(name) ?? []), handler]); },
    emitCustomEvent(name, payload) {
      if (name === "quest:is-complete" && payload.key === "the_dig_site") payload.complete = payload.player.getAttribute(DIG_SITE) === true;
      for (const handler of custom.get(name) ?? []) handler(payload);
    },
    onObjectInteraction() {},
    onItemOnObject() {},
    onItemOnNpc() {},
    onItemAction() {},
    onNpcDialogueCondition(handler) { PluginManager.npcDialogueConditionHooks.push({ pluginName: "MedallionTest", handler }); },
    onNpcDialogueVariant() {},
    onInterfaceActionButton() {},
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
  Museum.register(api);
  NpcDialogues.register(api);
  return { get anyNpc() { return anyNpc; } };
}

/** Plays the conversation; a wanted option on a later page is reached through "More...". */
function play(player, choices = []) {
  const queue = [...choices];
  for (let guard = 0; guard < 200; guard++) {
    if (player.menu) {
      const { title, options } = player.menu;
      player.menu = null;
      player.lines.push({ menu: title, options: options.map(([label]) => label) });
      const wanted = queue[0];
      const option = options.find(([label]) => label === wanted) ?? options.find(([label]) => label === "More...");
      assert.ok(option, `no ${JSON.stringify(wanted)} in ${JSON.stringify(options.map(([label]) => label))}`);
      if (option[0] === wanted) queue.shift();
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

function ask(player, choices = []) {
  const world = makeWorld();
  world.anyNpc["Talk-to"]({
    player,
    npcId: ids.curator,
    definition: { getName: () => "Curator Haig Halen", getId: () => ids.curator },
  });
  play(player, [OPTION, ...choices]);
}

const said = (player, text) => player.lines.some((line) => typeof line === "string" && line.includes(text));

test("before the digsite pendant is discovered he sends the player to work around the museum", () => {
  const player = makePlayer([[ids.pendant, 1], [ids.ruby, 250], [ids.cosmic, 100], [ids.fire, 500]], { discovered: false });
  ask(player);
  assert.ok(said(player, "Well, firstly you'll need to do a bit of work around the museum, then maybe we can talk."));
  assert.equal(player.inventory.getAmount(ids.medallion), 0);
  assert.equal(player.inventory.getAmount(ids.ruby), 250);
});

test("without the items he lists them", () => {
  const player = makePlayer([[ids.ruby, 250], [ids.cosmic, 100], [ids.fire, 500]]);
  ask(player);
  assert.ok(said(player, "Oh dear. You'll need 250 rubies, a Digsite pendant, 100 cosmic runes and 500 fire runes with you I'm afraid."));
  assert.equal(player.inventory.getAmount(ids.medallion), 0);
});

test("short of rubies he takes part payment, kept for the next visit", () => {
  const player = makePlayer([[ids.pendant, 1], [ids.ruby, 100], [ids.cosmic, 100], [ids.fire, 500]]);
  ask(player, ["Yes - I know I can't get them back."]);
  assert.ok(said(player, "Oh dear. You'll need 250 rubies for that, I'm afraid."));
  assert.ok(said(player, "Thank you. You have 150 to go before you have enough for a medallion."));
  assert.equal(player.inventory.getAmount(ids.ruby), 0);
  assert.equal(player.attrs.get(PAID), 100);
  assert.equal(player.inventory.getAmount(ids.pendant), 1);
  assert.equal(player.inventory.getAmount(ids.medallion), 0);
});

test("declining part payment keeps the rubies", () => {
  const player = makePlayer([[ids.pendant, 1], [ids.ruby, 100], [ids.cosmic, 100], [ids.fire, 500]], { paid: 40 });
  ask(player, ["No."]);
  assert.ok(said(player, "Oh dear. You'll need 210 rubies for that, I'm afraid."));
  assert.equal(player.inventory.getAmount(ids.ruby), 100);
  assert.equal(player.attrs.get(PAID), 40);
});

test("with everything he exchanges the runes, rubies still owed and the pendant for a medallion", () => {
  const player = makePlayer([[ids.pendant, 1], [ids.ruby, 160], [ids.cosmic, 120], [ids.fire, 500]], { paid: 100 });
  ask(player, ["Yes, exchange my runes, rubies and pendant for a medallion."]);
  assert.ok(said(player, "Why, I can give you one now if you wish?"));
  assert.ok(said(player, "The curator hands you a medallion."));
  assert.equal(player.inventory.getAmount(ids.medallion), 1);
  assert.equal(player.inventory.getAmount(ids.pendant), 0);
  assert.equal(player.inventory.getAmount(ids.ruby), 10);
  assert.equal(player.inventory.getAmount(ids.cosmic), 20);
  assert.equal(player.inventory.getAmount(ids.fire), 0);
  assert.equal(player.attrs.get(PAID), 0);
});

test("\"No, keep my stuff.\" keeps everything", () => {
  const player = makePlayer([[ids.pendant, 1], [ids.ruby, 250], [ids.cosmic, 100], [ids.fire, 500]]);
  ask(player, ["No, keep my stuff."]);
  assert.equal(player.inventory.getAmount(ids.medallion), 0);
  assert.equal(player.inventory.getAmount(ids.ruby), 250);
  assert.equal(player.inventory.getAmount(ids.pendant), 1);
});
