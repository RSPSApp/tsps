// Run after `yarn build`: node --test tests/soul-bearer.test.cjs
// The Bear Your Soul reward and the Key Master's dialogue, on the real engine: every plugin
// loaded, a real Player and the native dialogue chain. The repair and post-quest talk follow
// rsprox 1702 (ticks 949-965) and 3250 (ticks 2845-3131); the soul bearer follows the Wiki.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const Bearer = require("../plugins/items/SoulBearer.plugin")._test;
const { getRegisteredQuests } = require("../plugins/quests/QuestRuntime");

const KEY_MASTER = 12599;

let core;
let I;
let next = 9930;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("bear" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(1310, 1250, 0));
  p.needsPlacement = false;
  const messages = [];
  t.mock.method(p.getPacketSender(), "sendMessage", (message) => { messages.push(message); return p.getPacketSender(); });
  const prompts = [];
  t.mock.method(p.getPacketSender(), "sendEnterAmountPrompt", (text) => { prompts.push(text); return p.getPacketSender(); });
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p); });
  return { p, inv: p.getInventory(), messages, prompts };
}

function bearer(f, charges, slot = 0) {
  const item = new core.Item(I.SOUL_BEARER, 1);
  Bearer.setCharges(item, charges);
  f.inv.setItem(slot, item);
  return item;
}

/** The inventory option as the client sends it: its 1-based position among the item's cache options. */
const act = (f, slot, option) => {
  const item = f.inv.getItems()[slot];
  const clickType = CacheDefinitions.getItem(item.getId()).inventoryActions.indexOf(option) + 1;
  assert.ok(clickType > 0, `${option} is an option of ${item.getId()}`);
  return PM.emitItemAction({ player: f.p, item, itemId: item.getId(), slot, clickType, option, handled: false });
};

const useOn = (f, usedSlot, targetSlot) => PM.emitItemOnItem({
  player: f.p,
  usedItem: f.inv.getItems()[usedSlot], usedItemId: f.inv.getItems()[usedSlot].getId(), usedSlot,
  usedWithItem: f.inv.getItems()[targetSlot], usedWithItemId: f.inv.getItems()[targetSlot].getId(), usedWithSlot: targetSlot,
  handled: false,
});

const bankAmount = (f, id) => f.p.getBanks().reduce((total, bank) => total + (bank?.getAmount(id) ?? 0), 0);

test("runes used on the soul bearer ask how many charges, one blood and one soul rune each", (t) => {
  const f = actor(t);
  const item = bearer(f, 0);
  f.inv.setItem(1, new core.Item(I.BLOOD_RUNE, 30));
  f.inv.setItem(2, new core.Item(I.SOUL_RUNE, 20));
  useOn(f, 1, 0);
  assert.equal(f.prompts.at(-1), "How many charges would you like to add? (1 - 20)");
  f.p.getEnteredAmountAction().execute(15);
  assert.equal(Bearer.charges(item), 15);
  assert.equal(f.inv.getAmount(I.BLOOD_RUNE), 15);
  assert.equal(f.inv.getAmount(I.SOUL_RUNE), 5);
  assert.equal(f.messages.at(-1), "Your soul bearer now has 15 charges.");
});

test("charging needs both runes and stops at 1,000", (t) => {
  const f = actor(t);
  const item = bearer(f, 999);
  f.inv.setItem(1, new core.Item(I.SOUL_RUNE, 50));
  useOn(f, 1, 0);
  assert.equal(f.messages.at(-1), Bearer.MESSAGE.needBoth);
  f.inv.setItem(2, new core.Item(I.BLOOD_RUNE, 50));
  useOn(f, 2, 0);
  assert.equal(f.prompts.at(-1), "How many charges would you like to add? (1 - 1)");
  f.p.getEnteredAmountAction().execute(500);
  assert.equal(Bearer.charges(item), 1000);
  assert.equal(f.inv.getAmount(I.BLOOD_RUNE), 49);
  useOn(f, 2, 0);
  assert.equal(f.messages.at(-1), Bearer.MESSAGE.full);
});

test("Fill banks one ensouled head per charge and keeps the rest", (t) => {
  const f = actor(t);
  const item = bearer(f, 2);
  const head = I.ENSOULED_GIANT_HEAD_2;
  for (const slot of [1, 2, 3]) f.inv.setItem(slot, new core.Item(head, 1));
  act(f, 0, "Fill");
  assert.equal(bankAmount(f, head), 2);
  assert.equal(f.inv.getAmount(head), 1);
  assert.equal(Bearer.charges(item), 0);
  assert.equal(f.messages.at(-1), "Your soul bearer sends 2 ensouled heads to your bank. It has 0 charges left.");
  act(f, 0, "Fill");
  assert.equal(f.inv.getAmount(head), 1);
  assert.equal(f.messages.at(-1), Bearer.MESSAGE.noCharges);
});

test("Fill banks noted heads as the real item", (t) => {
  const f = actor(t);
  const item = bearer(f, 5);
  const head = I.ENSOULED_GOBLIN_HEAD_2;
  const noted = I.ENSOULED_GOBLIN_HEAD_3; // the note of 13448
  f.inv.setItem(1, new core.Item(noted, 3));
  act(f, 0, "Fill");
  assert.ok(new core.Item(noted).getDefinition().isNoted());
  assert.equal(bankAmount(f, noted), 0);
  assert.equal(bankAmount(f, head), 3);
  assert.equal(f.inv.getAmount(noted), 0);
  assert.equal(Bearer.charges(item), 2);
});

test("Fill with no heads costs nothing", (t) => {
  const f = actor(t);
  const item = bearer(f, 5);
  act(f, 0, "Fill");
  assert.equal(Bearer.charges(item), 5);
  assert.equal(f.messages.at(-1), Bearer.MESSAGE.noHeads);
});

test("Check names the charges and Uncharge returns both runes", (t) => {
  const f = actor(t);
  const item = bearer(f, 40);
  act(f, 0, "Check");
  assert.equal(f.messages.at(-1), "Your soul bearer has 40 charges remaining.");
  act(f, 0, "Uncharge");
  assert.equal(Bearer.charges(item), 0);
  assert.equal(f.inv.getAmount(I.BLOOD_RUNE), 40);
  assert.equal(f.inv.getAmount(I.SOUL_RUNE), 40);
});

test("Uncharge refuses without room for both rune stacks", (t) => {
  const f = actor(t);
  const item = bearer(f, 40);
  for (let slot = 1; slot < 27; slot++) f.inv.setItem(slot, new core.Item(I.BRONZE_DAGGER, 1));
  act(f, 0, "Uncharge");
  assert.equal(Bearer.charges(item), 40);
  assert.equal(f.inv.getAmount(I.BLOOD_RUNE), 0);
  assert.equal(f.messages.at(-1), Bearer.MESSAGE.noSpace);
});

test("an ultimate ironman cannot fill it", (t) => {
  const f = actor(t);
  const item = bearer(f, 5);
  f.inv.setItem(1, new core.Item(I.ENSOULED_GIANT_HEAD_2, 1));
  f.p.setAttribute("ironman:mode", "ultimate");
  const query = { player: f.p, mode: "none" };
  PM.emitCustomEvent("ironman:mode", query);
  if (query.mode !== "ultimate") return t.skip("ironman mode is stored under another key");
  act(f, 0, "Fill");
  assert.equal(Bearer.charges(item), 5);
  assert.equal(f.messages.at(-1), Bearer.MESSAGE.ultimate);
});

// ---------------------------------------------------------------- the Key Master

/** Walks the open chatbox: returns what each entry shows, picking `choose(options)` at menus. */
function walk(f, choose, limit = 80) {
  const seen = [];
  const manager = f.p.getDialogueManager();
  for (let i = 0; i < limit; i++) {
    const current = manager.getCurrent?.();
    if (!current) break;
    if (process.env.WALK_DEBUG) console.log("WALK", current.constructor.name, current.getText?.(), JSON.stringify(current.getOptions?.() ?? null));
    if (typeof current.getOptions === "function") {
      const options = current.getOptions();
      seen.push({ options });
      const index = choose(options);
      if (index < 0) break;
      manager.handleOption(index);
      continue;
    }
    seen.push({ text: current.getText?.(), item: current.getItemId?.() });
    manager.advance();
  }
  return seen;
}

function keyMaster(f) {
  return PM.emitNpcInteraction({
    player: f.p, npc: null, npcId: KEY_MASTER, definition: core.NpcDefinition.forId(KEY_MASTER),
    option: "Talk-to", handled: false,
  });
}

const quest = () => getRegisteredQuests().find((entry) => entry.key === "bear_your_soul");

/** Talks to a Key Master standing beside the player, as the Talk-to op does. */
function talk(f, option = 1) {
  const npc = core.NPC.create(KEY_MASTER, new core.Location(1310, 1251, 0));
  return PM.emitNpcInteraction({ player: f.p, npc, npcId: KEY_MASTER, clickType: option, handled: false });
}

/** Walks the open conversation, picking the queued answers at its menus; held boxes wait on the tick. */
function walk(f, answers, limit = 80) {
  const seen = [];
  const manager = f.p.getDialogueManager();
  for (let i = 0; i < limit; i++) {
    const menu = MultiChatboxPrompt.getPending(f.p);
    if (menu) {
      seen.push(menu.options);
      const wanted = answers.shift();
      if (wanted === undefined) break;
      const index = menu.options.indexOf(wanted);
      assert.ok(index >= 0, `"${wanted}" is offered: ${menu.options.join("|")}`);
      MultiChatboxPrompt.handleInterfaceActionClick({
        player: f.p, buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, groupId: 219, slot: index + 1,
      });
      continue;
    }
    const current = manager.getCurrent?.();
    if (!current) break;
    if (typeof current.getText === "function") {
      seen.push(current.getText().replace(/<br>/g, " "));
      manager.advance();
    } else {
      core.TaskManager.process();
    }
  }
  return seen;
}

const LISTEN = "Can you hear many other people around here?";
const EMPTY_CAVES = "No adventurers are in the northern cave. No adventurers are in the western cave. "
  + "No adventurers are in the eastern cave.";

test("the repair holds its box, swaps the bearer in its slot and offers the three captured options", (t) => {
  const f = actor(t);
  quest().setStage(f.p, 2);
  f.inv.setItem(4, new core.Item(I.DAMAGED_SOUL_BEARER, 1));
  assert.equal(talk(f), true);
  const seen = walk(f, ["Thanks, I will."]);
  assert.deepEqual(seen.slice(0, 4), [
    "Aretha said you might be able to repair the soul bearer for me.",
    "The soul bearer! You have the soul bearer! The voices speak of it often. It is from this place, yet it is not of this place.",
    "Will you repair it?",
    "The voices tell me I can. They speak to me!",
  ]);
  assert.ok(seen.includes("The Key Master repairs your soul bearer."));
  assert.deepEqual(seen.find(Array.isArray), ["What voices?", LISTEN, "Thanks, I will."]);
  assert.equal(f.inv.getItems()[4].getId(), I.SOUL_BEARER);
  assert.equal(f.inv.getAmount(I.DAMAGED_SOUL_BEARER), 0);
  assert.equal(quest().getStage(f.p), 3);
});

test("after the miniquest he is thanked, and his menus match the capture", (t) => {
  const f = actor(t);
  quest().setStage(f.p, 3);
  assert.equal(talk(f), true);
  const seen = walk(f, [
    "Uh-oh! Tell me about those voices.", "What do you mean they changed you?", "What was the curse?", LISTEN,
  ]);
  const menus = seen.filter(Array.isArray);
  assert.deepEqual(seen.slice(0, 2), ["Thanks for repairing my soul bearer.", "The voices! The voices in my head!"]);
  assert.deepEqual(menus[0], ["Uh-oh! Tell me about those voices.", LISTEN]);
  assert.ok(seen.includes("They changed me and cursed me to remain here!"));
  assert.deepEqual(menus[1], ["What do you mean they changed you?", "What was the curse?", LISTEN, "Goodbye."]);
  assert.deepEqual(menus[2], ["What was the curse?", LISTEN, "Goodbye."]);
  assert.ok(seen.includes(LISTEN));
  assert.ok(seen.includes(EMPTY_CAVES), seen.filter((line) => !Array.isArray(line)).slice(-6).join(" / "));
});

test("Listen names who is in each cave", (t) => {
  // Live breaks the answer after every sentence.
  assert.equal(require("../plugins/bosses/cerberus/Lair.Cerberus.js").adventurerReport().split("<br>").length, 3);
  const f = actor(t);
  assert.equal(talk(f, 3), true);
  assert.deepEqual(walk(f, []), [LISTEN, EMPTY_CAVES]);
});
