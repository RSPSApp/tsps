// Run after `yarn build`: node --test tests/keldagrim-tasks.test.cjs
//
// Keldagrim tasks (Wiki: Keldagrim tasks, revid 15392311, and the seven givers' transcripts): the giver's
// offer, the time it allows, the hand-in for coins or XP, the ways a task fails and a new giver is drawn. It
// also covers the quests' own conversations with the same dwarves. Real cache, every plugin loaded, Talk-to and
// the chatbox through real packets.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { ShopManager } = require("../dist/game/model/container/shop/ShopManager");
const { ShopDefinitionLoader } = require("../dist/game/definition/loader/impl/ShopDefinitionLoader");
const Runtime = require("../plugins/quests/QuestRuntime");

const Tasks = require("../plugins/areas/keldagrim/Tasks.Keldagrim");
const { data, GIVER_ATTRIBUTE: GIVER, TASK_ATTRIBUTE: TASK, STATUS_ATTRIBUTE: STATUS, DEADLINE_ATTRIBUTE: DEADLINE } = Tasks;
const AT = [2868, 10196, 0];
const MINUTE = 60_000;
const ids = {
  Agmundi: 2366, Gunslik: 2359, Hervi: 2362, Santiri: 2357, Saro: 2358, Tati: 2365, "Rowdy dwarf": 2393,
};
let core;
let next = 7300;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(AT[0], AT[1]);
  new ShopDefinitionLoader().load();
  ShopManager.initialize();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const ticks = async (f, count) => {
  for (let i = 0; i < count; i++) {
    core.TaskManager.processWalkTo(f.player.getIndex());
    f.player.getMovementQueue().process();
    core.TaskManager.process();
    f.player.needsPlacement = false;
  }
};

function character(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`keldtask${next}`);
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(...AT));
  const connection = new ClientConnection(channel);
  connection.player = player;
  // Not a new account: Tutorial Island would cap the XP the tests pay.
  PM.emitPlayerLogin({ player, username: player.getUsername(), isNewAccount: false });
  for (let i = 0; i < 3; i++) core.TaskManager.process();
  player.moveTo(new core.Location(...AT));
  player.needsPlacement = false;
  player.getInventory().resetItems();
  player.getPacketSender().sendInterfaceRemoval();
  const messages = [];
  t.mock.method(player.getPacketSender(), "sendMessage", (message) => { messages.push(message); return player.getPacketSender(); });
  // Every line the chatbox is given, in order.
  const lines = [];
  const manager = player.getDialogueManager();
  const start = manager.startDialogues.bind(manager);
  t.mock.method(manager, "startDialogues", (chain, owner) => {
    for (const entry of chain.getDialogues().values()) if (typeof entry.text === "string") lines.push(entry.text);
    return start(chain, owner);
  });
  t.after(() => { core.TaskManager.cancelTasks(player.getIndex()); player.setRegistered(false); });
  return { player, connection, messages, lines, menus: [] };
}

async function send(f, packet, count = 4) {
  await f.connection.dispatch([packet]);
  f.connection.processTurnPackets();
  await ticks(f, count);
}

function dwarf(t, f, name) {
  const npc = core.NPC.create(ids[name], new core.Location(AT[0] + 1, AT[1], AT[2]));
  core.World.getNpcs().add(npc);
  t.after(() => core.World.getNpcs().remove(npc));
  return npc;
}

/** Talk-to, continue every line, answer each menu with the next of `picks`; stops at a menu left unanswered. */
async function talk(f, npc, picks = []) {
  f.lines.length = 0;
  f.menus.length = 0;
  const queue = [...picks];
  await send(f, { type: "npc_option", index: npc.getIndex(), clickType: 1 });
  for (let i = 0; i < 60; i++) {
    const pending = core.MultiChatboxPrompt.getPending(f.player);
    if (pending) {
      f.menus.push(pending.options);
      if (!queue.length) return;
      const next = queue.shift();
      const want = typeof next === "function" ? next(pending.options) : next;
      const at = pending.options.indexOf(want);
      assert.ok(at >= 0, `the menu offers "${want}" (${pending.options.join(" | ")})`);
      await send(f, { type: "dialogue_continue", widgetId: core.OptionDialogue.OPTIONS_WIDGET_ID, childIndex: at + 1 }, 1);
    } else if (f.player.getDialogueManager().getCurrent()) {
      const group = f.player.getPacketSender().getChatboxGroupId();
      await send(f, { type: "dialogue_continue", widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : 0), childIndex: -1 }, 1);
    } else return;
  }
  assert.fail("the conversation did not end");
}

const shown = (f) => [...f.lines, ...f.menus.flat()];
/** The transcripts' literal examples ("pieces of copper ore", Santiri's "5 iron pickaxes") name the task's own item. */
function wordsMatch(f, task, label) {
  for (const text of shown(f)) {
    if (/copper ore/.test(text)) assert.equal(task.item.name, "Copper ore", `${label}: "${text}"`);
    if (/\b5 iron pickaxes\b/.test(text)) assert.ok(task.item.name === "Iron pickaxe" && task.amount === 5, `${label}: "${text}"`);
  }
}
function noBlanks(f, label) {
  for (const text of shown(f)) assert.ok(!text.includes("["), `${label}: "${text}"`);
}

/** Math.random for this test only: `values` in turn, then the last one. A later call replaces the queue. */
const rollQueues = new WeakMap();
function rolls(t, ...values) {
  if (!rollQueues.has(t)) {
    t.mock.method(Math, "random", () => {
      const queue = rollQueues.get(t);
      return queue.length > 1 ? queue.shift() : queue[0];
    });
  }
  rollQueues.set(t, [...values]);
}

function state(f, giver, status = "", task = "", deadline = 0) {
  f.player.setAttribute(GIVER, giver);
  f.player.setAttribute(STATUS, status);
  f.player.setAttribute(TASK, task);
  f.player.setAttribute(DEADLINE, deadline);
}
const taskString = (theme, id, amount, minutes) => `${theme}|${id}|${amount}|${minutes}`;
const active = (f, giver, theme, id, amount, minutes = 30) =>
  state(f, giver, "active", taskString(theme, id, amount, minutes), Date.now() + minutes * MINUTE);
const coins = (f) => f.player.getInventory().getAmount(core.ItemIdentifiers.COINS);
const xp = (f, skill) => f.player.getSkillManager().getExperience(core.Skill[skill]);

// Wiki, Themes: the time each theme allows for n items.
const ALLOWED = {
  ores: (n) => 10 + n, bars: (n) => 15 + n, armour: (n) => 5 * n, weapons: (n) => 5 * n, pickaxe: (n) => 5 * n,
  clothing: (n) => 5 * n, general: (n) => 5 + 3 * n,
};

test("every giver offers every theme with its Wiki time, and accepting starts the clock with no blank left", async (t) => {
  const f = character(t);
  for (const [name, giver] of Object.entries(data.givers)) {
    const npc = dwarf(t, f, name);
    const total = giver.themes.reduce((sum, [, weight]) => sum + weight, 0);
    let below = 0;
    for (const [theme, weight, fewest, most] of giver.themes) {
      // One value for every roll: the theme's own share of the giver's rates.
      const roll = (below + weight / 2) / total;
      below += weight;
      rolls(t, roll);
      state(f, name);
      const startedAt = Date.now();
      await talk(f, npc, [(options) => options.find((option) => giver.accept.includes(option))]);
      const task = Tasks.taskOf(f.player);
      assert.equal(task?.theme, theme, `${name} ${theme}`);
      // Uniform amount and item: every roll was `roll`.
      assert.equal(task.amount, fewest + Math.floor(roll * (most - fewest + 1)), `${name} ${theme} amount`);
      const items = data.themes[theme].items;
      assert.equal(task.item, items[Math.floor(roll * items.length)], `${name} ${theme} item`);
      wordsMatch(f, task, `${name} ${theme}`);
      assert.equal(f.player.getAttribute(STATUS), "active", `${name} ${theme} accepted`);
      // Wacky: 15-20 minutes at random.
      const minutes = theme === "wacky" ? 15 + Math.floor(roll * 6) : ALLOWED[theme](task.amount);
      assert.equal(task.minutes, minutes, `${name} ${theme} minutes`);
      const deadline = f.player.getAttribute(DEADLINE);
      assert.ok(deadline >= startedAt + minutes * MINUTE && deadline <= Date.now() + minutes * MINUTE, `${name} ${theme} deadline`);
      assert.ok(f.lines.some((line) => line.includes(String(minutes))), `${name} ${theme} names the minutes: ${f.lines.join(" / ")}`);
      noBlanks(f, `${name} ${theme}`);
      assert.equal(f.player.getAttribute(GIVER), name, "the giver keeps the task");
    }
  }
});

test("the reminder, the failure and the hand-in of every giver fill every blank", async (t) => {
  const f = character(t);
  for (const [name, giver] of Object.entries(data.givers)) {
    const npc = dwarf(t, f, name);
    for (const [theme] of giver.themes) {
      const item = data.themes[theme].items.at(-1);
      const amount = theme === "wacky" ? 1 : 3;
      active(f, name, theme, item.id, amount);
      f.player.getInventory().resetItems();
      await talk(f, npc);
      assert.ok(f.menus.length > 0, `${name} ${theme} reminder menu`);
      noBlanks(f, `${name} ${theme} reminder`);
      wordsMatch(f, Tasks.taskOf(f.player), `${name} ${theme} reminder`);
      f.player.getPacketSender().sendInterfaceRemoval();
      // Out of time, without and with the items.
      for (const holding of [0, amount]) {
        active(f, name, theme, item.id, amount);
        f.player.setAttribute(DEADLINE, Date.now() - 1);
        f.player.getInventory().resetItems();
        if (holding) f.player.getInventory().add(new core.Item(item.id, holding));
        await talk(f, npc);
        noBlanks(f, `${name} ${theme} failed ${holding}`);
        for (const text of f.lines) assert.ok(!/\b(?:my|your) (?:an?|some) /.test(text), `${name} ${theme}: "${text}"`);
        assert.equal(f.player.getInventory().getAmount(item.id), holding, "a failed task takes nothing");
      }
      active(f, name, theme, item.id, amount);
      f.player.getInventory().resetItems();
      f.player.getInventory().add(new core.Item(item.id, amount));
      await talk(f, npc, item.xp ? ["I'd like the gold."] : []);
      noBlanks(f, `${name} ${theme} hand-in`);
      assert.equal(f.player.getInventory().getAmount(item.id), 0, `${name} ${theme} handed in`);
    }
  }
});

test("a hand-in pays coins per item rolled once, or XP per item in the Wiki's skills", async (t) => {
  const f = character(t);
  const santiri = dwarf(t, f, "Santiri");
  const I = core.ItemIdentifiers;
  // Gold: 142-163 a mace, one roll for all three. The first roll after the choice is the coins' and any further
  // roll is 0, so a roll per item would pay less.
  rolls(t, 0.5);
  active(f, "Santiri", "weapons", I.IRON_MACE, 3);
  f.player.getInventory().add(new core.Item(I.IRON_MACE, 4));
  await talk(f, santiri, [() => { rolls(t, 0.99, 0); return "I'd like the gold."; }]);
  assert.equal(coins(f), 163 * 3);
  assert.equal(f.player.getInventory().getAmount(I.IRON_MACE), 1, "only the asked three go");
  assert.equal(f.player.getAttribute(STATUS), "");
  assert.equal(f.player.getAttribute(TASK), "");
  assert.notEqual(f.player.getAttribute(GIVER), "Santiri", "a different dwarf is the giver");
  assert.ok(f.lines.includes("Look, I've got you your 3 iron maces!"), f.lines.join(" / "));
  // XP: 150 Attack a black halberd.
  f.player.getInventory().resetItems();
  const attack = xp(f, "ATTACK");
  const mining = xp(f, "MINING");
  active(f, "Santiri", "weapons", I.BLACK_HALBERD, 3);
  f.player.getInventory().add(new core.Item(I.BLACK_HALBERD, 3));
  await talk(f, santiri, ["Please teach me that."]);
  assert.equal(xp(f, "ATTACK") - attack, 450);
  assert.equal(xp(f, "MINING"), mining, "Santiri's weapons teach Attack alone");
  assert.ok(f.messages.includes("You feel more experienced."));
  assert.equal(f.player.getInventory().getAmount(I.BLACK_HALBERD), 0);
  // Issue 7941: with the XP locked, the items and the task stay.
  f.player.setAttribute("skills:xp-locked", true);
  const locked = xp(f, "ATTACK");
  active(f, "Santiri", "weapons", I.BLACK_HALBERD, 3);
  f.player.getInventory().add(new core.Item(I.BLACK_HALBERD, 3));
  await talk(f, santiri, ["Please teach me that."]);
  assert.equal(f.player.getInventory().getAmount(I.BLACK_HALBERD), 3, "the halberds stay");
  assert.equal(xp(f, "ATTACK"), locked);
  assert.ok(f.messages.includes("You cannot gain experience in those skills right now."), f.messages.join(" / "));
  assert.equal(f.player.getAttribute(TASK) !== "", true, "the task is still on");
  f.player.setAttribute("skills:xp-locked", false);
  f.player.getInventory().resetItems();
  // Santiri's iron pickaxes are a weapon: Attack only (Wiki 15392311).
  const before = [xp(f, "ATTACK"), xp(f, "MINING")];
  active(f, "Santiri", "weapons", I.IRON_PICKAXE, 4);
  f.player.getInventory().add(new core.Item(I.IRON_PICKAXE, 4));
  await talk(f, santiri, ["Please teach me that."]);
  assert.deepEqual([xp(f, "ATTACK") - before[0], xp(f, "MINING") - before[1]], [400, 0]);
  // Tati's own pickaxe request teaches Attack and Mining.
  const tati = dwarf(t, f, "Tati");
  const tatiBefore = [xp(f, "ATTACK"), xp(f, "MINING")];
  active(f, "Tati", "pickaxe", I.IRON_PICKAXE, 5);
  f.player.getInventory().add(new core.Item(I.IRON_PICKAXE, 5));
  await talk(f, tati, ["Please teach me that."]);
  assert.deepEqual([xp(f, "ATTACK") - tatiBefore[0], xp(f, "MINING") - tatiBefore[1]], [500, 500]);
  // Each theme's own skill.
  for (const [name, theme, id, skill, gain] of [
    ["Hervi", "bars", I.MITHRIL_BAR, "SMITHING", 450], ["Agmundi", "clothing", I.BALL_OF_WOOL, "CRAFTING", 225],
    ["Saro", "armour", I.STEEL_STUDS, "DEFENCE", 300], ["Gunslik", "general", I.GOLD_NECKLACE, "CRAFTING", 300],
    ["Agmundi", "ores", I.SILVER_ORE, "MINING", 225],
  ]) {
    const npc = dwarf(t, f, name);
    const from = xp(f, skill);
    active(f, name, theme, id, 3);
    f.player.getInventory().add(new core.Item(id, 3));
    await talk(f, npc, ["Please teach me that."]);
    assert.equal(xp(f, skill) - from, gain, `${name} ${theme}`);
  }
});

test("clay, copper and tin and a wacky item pay coins with no reward question", async (t) => {
  const f = character(t);
  const I = core.ItemIdentifiers;
  rolls(t, 0);
  for (const id of [I.CLAY, I.COPPER_ORE, I.TIN_ORE]) {
    const hervi = dwarf(t, f, "Hervi");
    f.player.getInventory().resetItems();
    active(f, "Hervi", "ores", id, 3);
    f.player.getInventory().add(new core.Item(id, 3));
    await talk(f, hervi);
    assert.deepEqual(f.menus, [], "no reward menu");
    assert.ok(!f.lines.some((line) => line.startsWith("Do you want me to pay you")), f.lines.join(" / "));
    // Wiki edit 14046682: the player "instantly yells show me the gold".
    assert.deepEqual(f.lines.slice(-1), ["Show me the gold!"]);
    assert.equal(coins(f), 142 * 3);
    assert.equal(f.player.getInventory().getAmount(id), 0);
  }
  // An XP ore still asks.
  const hervi = dwarf(t, f, "Hervi");
  f.player.getInventory().resetItems();
  active(f, "Hervi", "ores", I.IRON_ORE, 3);
  f.player.getInventory().add(new core.Item(I.IRON_ORE, 3));
  await talk(f, hervi);
  assert.deepEqual(f.menus, [["I'd like the gold.", "Please teach me that."]], "the alternative pair never shows");
  assert.ok(f.lines.includes("Do you want me to pay you in gold or would you prefer me to teach you a bit about how you can mine more efficiently?"));
  f.player.getPacketSender().sendInterfaceRemoval();
  // Gunslik's wacky item: 950-1,099 coins, no question.
  const gunslik = dwarf(t, f, "Gunslik");
  for (const [roll, paid] of [[0, 950], [0.999, 1099]]) {
    rolls(t, roll);
    f.player.getInventory().resetItems();
    active(f, "Gunslik", "wacky", I.CABBAGE, 1);
    f.player.getInventory().add(new core.Item(I.CABBAGE, 1));
    await talk(f, gunslik);
    assert.deepEqual(f.menus, []);
    assert.equal(coins(f), paid);
    assert.ok(f.lines.includes("Am I still on time? I've got you a cabbage!"), f.lines.join(" / "));
    assert.deepEqual(f.lines.slice(-1), ["Show me the gold!"]);
  }
});

test("the rowdy dwarf pays 1,000-1,099 coins for his item, and his lines leave Forgettable Tale's request alone", async (t) => {
  const f = character(t);
  const rowdy = dwarf(t, f, "Rowdy dwarf");
  const I = core.ItemIdentifiers;
  for (const [roll, paid] of [[0, 1000], [0.999, 1099]]) {
    rolls(t, roll);
    f.player.getInventory().resetItems();
    active(f, "Rowdy dwarf", "wacky", I.ASHES, 1);
    f.player.getInventory().add(new core.Item(I.ASHES, 1));
    await talk(f, rowdy);
    assert.equal(coins(f), paid);
    assert.equal(f.player.getInventory().getAmount(I.ASHES), 0);
    assert.ok(f.lines.includes("You wanted me to get some ashes, remember? Well, here you go!"), f.lines.join(" / "));
    assert.equal(f.player.getAttribute(STATUS), "");
  }
  // His offer names the item; the quest's request stays unset.
  state(f, "Rowdy dwarf");
  await talk(f, rowdy, ["What can I do for you then?"]);
  const task = Tasks.taskOf(f.player);
  assert.ok(f.lines.includes(`I want... ${task.item.phrase}!`), f.lines.join(" / "));
  assert.ok(!f.player.getAttribute("quest.forgettable_tale.item-request"), "no Forgettable Tale request");
  noBlanks(f, "rowdy offer");
});

test("banknotes and a short count are refused: the reminder plays and nothing is taken", async (t) => {
  const f = character(t);
  const saro = dwarf(t, f, "Saro");
  const I = core.ItemIdentifiers;
  const note = core.ItemDefinition.forId(I.STEEL_PLATEBODY).getNoteId();
  active(f, "Saro", "armour", I.STEEL_PLATEBODY, 4);
  f.player.getInventory().add(new core.Item(note, 4));
  await talk(f, saro);
  assert.ok(f.lines.includes("How are you doing getting me my 4 steel platebodies?"), f.lines.join(" / "));
  assert.equal(f.player.getInventory().getAmount(note), 4);
  f.player.getPacketSender().sendInterfaceRemoval();
  f.player.getInventory().add(new core.Item(I.STEEL_PLATEBODY, 3));
  await talk(f, saro, ["I'm still looking for them."]);
  assert.ok(f.lines.includes("How are you doing getting me my 4 steel platebodies?"));
  assert.equal(f.player.getInventory().getAmount(I.STEEL_PLATEBODY), 3);
  assert.equal(f.player.getAttribute(STATUS), "active");
  assert.equal(coins(f), 0);
  f.player.getPacketSender().sendInterfaceRemoval();
  // Santiri's reminder is written with an example, "5 iron pickaxes".
  const santiri = dwarf(t, f, "Santiri");
  active(f, "Santiri", "bars", I.IRON_BAR, 3);
  await talk(f, santiri, ["No, I'm still looking for them."]);
  assert.ok(f.lines.includes("Did you get me 3 bars of iron yet, perchance?"), f.lines.join(" / "));
  // Gunslik's "my [item]" drops the wacky item's article.
  const gunslik = dwarf(t, f, "Gunslik");
  active(f, "Gunslik", "wacky", I.FAKE_BEARD, 1, 17);
  f.player.setAttribute(DEADLINE, Date.now() - 1);
  await talk(f, gunslik);
  assert.ok(f.lines.some((line) => line.endsWith("you didn't get me my fake beard within the 17 minutes I gave you. I'm disappointed.")), f.lines.join(" / "));
});

test("a hand-in checks again at the reward: items gone or no room take nothing", async (t) => {
  const f = character(t);
  const I = core.ItemIdentifiers;
  const hervi = dwarf(t, f, "Hervi");
  active(f, "Hervi", "bars", I.STEEL_BAR, 3);
  f.player.getInventory().add(new core.Item(I.STEEL_BAR, 3));
  await talk(f, hervi);
  assert.deepEqual(f.menus, [["I'd like the gold.", "Please teach me that."]]);
  // The bars leave the inventory while the question is open.
  f.player.getInventory().delete(I.STEEL_BAR, 1);
  const pending = core.MultiChatboxPrompt.getPending(f.player);
  await send(f, { type: "dialogue_continue", widgetId: core.OptionDialogue.OPTIONS_WIDGET_ID, childIndex: pending.options.indexOf("I'd like the gold.") + 1 }, 1);
  assert.equal(coins(f), 0);
  assert.equal(f.player.getInventory().getAmount(I.STEEL_BAR), 2);
  assert.equal(f.player.getAttribute(STATUS), "active");
  assert.equal(f.player.getDialogueManager().getCurrent(), undefined, "the conversation ends");
  // A full inventory with no coins and the arrows' stack staying: no room for the coins.
  const gunslik = dwarf(t, f, "Gunslik");
  f.player.getInventory().resetItems();
  f.player.getInventory().add(new core.Item(I.BRONZE_ARROW, 10));
  for (let i = 0; i < 27; i++) f.player.getInventory().add(new core.Item(I.BRONZE_DAGGER, 1));
  active(f, "Gunslik", "general", I.BRONZE_ARROW, 4);
  await talk(f, gunslik, ["I'd like the gold."]);
  assert.ok(f.messages.includes("You don't have enough inventory space."));
  assert.equal(f.player.getInventory().getAmount(I.BRONZE_ARROW), 10);
  assert.equal(f.player.getAttribute(STATUS), "active");
  // Handing in the whole stack frees its slot.
  rolls(t, 0);
  f.player.getInventory().delete(I.BRONZE_ARROW, 6);
  await talk(f, gunslik, ["I'd like the gold."]);
  assert.equal(f.player.getInventory().getAmount(I.BRONZE_ARROW), 0);
  assert.equal(coins(f), 142 * 4);
  assert.equal(f.player.getAttribute(STATUS), "");
  // Coins already held merge, so a full inventory and part of a stack still pays.
  f.player.getInventory().resetItems();
  f.player.getInventory().add(new core.Item(I.COINS, 5));
  f.player.getInventory().add(new core.Item(I.BRONZE_ARROW, 10));
  for (let i = 0; i < 26; i++) f.player.getInventory().add(new core.Item(I.BRONZE_DAGGER, 1));
  assert.equal(f.player.getInventory().getFreeSlots(), 0);
  active(f, "Gunslik", "general", I.BRONZE_ARROW, 4);
  await talk(f, gunslik, ["I'd like the gold."]);
  assert.equal(coins(f), 5 + 142 * 4);
  assert.equal(f.player.getInventory().getAmount(I.BRONZE_ARROW), 6);
  // No coins and a full inventory: the asked maces free their own slots.
  const santiri = dwarf(t, f, "Santiri");
  f.player.getInventory().resetItems();
  for (let i = 0; i < 25; i++) f.player.getInventory().add(new core.Item(I.BRONZE_DAGGER, 1));
  f.player.getInventory().add(new core.Item(I.IRON_MACE, 3));
  assert.equal(f.player.getInventory().getFreeSlots(), 0);
  active(f, "Santiri", "weapons", I.IRON_MACE, 3);
  await talk(f, santiri, ["I'd like the gold."]);
  assert.equal(coins(f), 142 * 3);
  assert.equal(f.player.getInventory().getAmount(I.IRON_MACE), 0);
});

test("time running out at the reward question fails the task: nothing taken, no coins or XP, and the giver says so next", async (t) => {
  const f = character(t);
  const I = core.ItemIdentifiers;
  const hervi = dwarf(t, f, "Hervi");
  const xp = () => f.player.getSkillManager().getExperience(core.Skill.SMITHING);
  for (const option of ["I'd like the gold.", "Please teach me that."]) {
    f.player.getInventory().resetItems();
    f.player.getInventory().add(new core.Item(I.STEEL_BAR, 3));
    active(f, "Hervi", "bars", I.STEEL_BAR, 3);
    await talk(f, hervi);
    const before = xp();
    f.player.setAttribute(DEADLINE, Date.now() - 1); // while the question is open
    const pending = core.MultiChatboxPrompt.getPending(f.player);
    await send(f, { type: "dialogue_continue", widgetId: core.OptionDialogue.OPTIONS_WIDGET_ID, childIndex: pending.options.indexOf(option) + 1 }, 1);
    assert.deepEqual([coins(f), xp() - before, f.player.getInventory().getAmount(I.STEEL_BAR)], [0, 0, 3], option);
    assert.equal(f.player.getAttribute(STATUS), "failed", option);
    assert.equal(f.player.getDialogueManager().getCurrent(), undefined, "the conversation ends");
  }
  await talk(f, hervi);
  assert.deepEqual(f.lines, ["Time's up! And I don't have my 3 bars of steel!"]);
  assert.equal(f.player.getInventory().getAmount(I.STEEL_BAR), 3, "the failed talk takes nothing either");
  assert.equal(f.player.getAttribute(STATUS), "", "and passes the task on");
});

test("out of time the giver tells the player once, keeps the items and passes the task on", async (t) => {
  const f = character(t);
  const agmundi = dwarf(t, f, "Agmundi");
  const I = core.ItemIdentifiers;
  active(f, "Agmundi", "clothing", I.NEEDLE, 3, 15);
  // The agent clock moves the deadline (agent:advance-time).
  const event = { player: f.player, ms: 15 * MINUTE + 1000, handledBy: [] };
  PM.emitCustomEvent("agent:advance-time", event);
  assert.ok(event.handledBy.includes("KeldagrimTasks"));
  await talk(f, agmundi);
  assert.ok(f.lines.some((line) => line.endsWith("You didn't get me my 3 needles, did you? The 15 minutes have run out.")), f.lines.join(" / "));
  assert.ok(f.lines.includes("Yes, ehm... sorry about that."));
  assert.notEqual(f.player.getAttribute(GIVER), "Agmundi");
  assert.equal(f.player.getAttribute(STATUS), "");
  // With the items: her answer, and they stay.
  active(f, "Agmundi", "clothing", I.NEEDLE, 3, 15);
  f.player.setAttribute(DEADLINE, Date.now() - 1);
  f.player.getInventory().add(new core.Item(I.NEEDLE, 3));
  await talk(f, agmundi);
  assert.ok(f.lines.includes("Actually, yes, I do have your 3 needles right here."), f.lines.join(" / "));
  assert.ok(f.lines.includes("Can't you humans tell the time! You're too late!"));
  assert.equal(f.player.getInventory().getAmount(I.NEEDLE), 3);
  assert.equal(coins(f), 0);
  // Hervi's Wiki branch is empty: his line ends it.
  const hervi = dwarf(t, f, "Hervi");
  active(f, "Hervi", "ores", I.COAL, 3);
  f.player.setAttribute(DEADLINE, Date.now() - 1);
  f.player.getInventory().add(new core.Item(I.COAL, 3));
  await talk(f, hervi);
  assert.deepEqual(f.lines, ["Time's up! And I don't have my 3 pieces of coal!"]);
  assert.equal(f.player.getInventory().getAmount(I.COAL), 3);
  // Now somebody else's: Hervi answers as a shopkeeper.
  await talk(f, hervi);
  assert.equal(f.lines[0], "Greetings, human... can I interest you in some fine gems?");
});

test("logging out fails the task, the save keeps it and an old save without the keys loads", async (t) => {
  const f = character(t);
  const I = core.ItemIdentifiers;
  active(f, "Tati", "bars", I.GOLD_BAR, 2);
  PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  assert.equal(f.player.getAttribute(STATUS), "failed", "the giver will tell the player");
  assert.equal(f.player.getAttribute(GIVER), "Tati");
  const restored = new Player(null);
  PlayerSave.fromPlayer(f.player).applyToPlayer(restored);
  for (const key of [GIVER, TASK, STATUS]) assert.equal(restored.getAttribute(key), f.player.getAttribute(key), key);
  assert.ok(PlayerSave.persistentAttributeKeys.has(DEADLINE));
  // An offer still open at logout counts as declined.
  state(f, "Tati", "offered", taskString("ores", I.COAL, 2, 12));
  PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  assert.equal(f.player.getAttribute(STATUS), "");
  assert.notEqual(f.player.getAttribute(GIVER), "Tati");
  // The login safety net: a task still running after a crash fails, and an open offer counts as declined.
  active(f, "Saro", "ores", I.COAL, 3);
  PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
  assert.equal(f.player.getAttribute(STATUS), "failed");
  state(f, "Saro", "offered", taskString("ores", I.COAL, 3, 13));
  PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
  assert.equal(f.player.getAttribute(STATUS), "");
  assert.equal(f.player.getAttribute(TASK), "");
  assert.notEqual(f.player.getAttribute(GIVER), "Saro");
  // A save from before the tasks loads with none of the keys, and the first Talk-to draws a giver.
  const save = PlayerSave.fromPlayer(f.player);
  for (const key of [GIVER, TASK, STATUS, DEADLINE]) delete save.attributes[key];
  const old = character(t);
  save.applyToPlayer(old.player);
  old.player.setLocation(new core.Location(...AT));
  for (const key of [GIVER, TASK, STATUS]) assert.equal(old.player.getAttribute(key), "", key);
  assert.equal(old.player.getAttribute(DEADLINE), 0);
  const gunslik = dwarf(t, old, "Gunslik");
  rolls(t, 0.3);
  await talk(old, gunslik);
  assert.ok(Object.hasOwn(data.givers, old.player.getAttribute(GIVER)), "a giver is drawn on the first talk");
  assert.ok(old.lines.length > 0);
});

test("declining, giving up and walking away from the offer end the task and pass it on", async (t) => {
  const f = character(t);
  const tati = dwarf(t, f, "Tati");
  state(f, "Tati");
  await talk(f, tati, ["I don't work for rude people."]);
  assert.ok(f.lines.includes("You're just as bad as my son, or worse!"), f.lines.join(" / "));
  assert.equal(f.player.getAttribute(STATUS), "");
  assert.equal(f.player.getAttribute(TASK), "");
  assert.notEqual(f.player.getAttribute(GIVER), "Tati");
  // Giving up.
  const I = core.ItemIdentifiers;
  active(f, "Tati", "ores", I.COAL, 2);
  await talk(f, tati, ["I've had enough of this wild goose chase."]);
  assert.ok(f.lines.includes("Get out!"));
  assert.equal(f.player.getAttribute(STATUS), "");
  assert.notEqual(f.player.getAttribute(GIVER), "Tati");
  // Keeping at it changes nothing.
  active(f, "Tati", "ores", I.COAL, 2);
  await talk(f, tati, ["I'm still trying to collect them."]);
  assert.ok(f.lines.includes("Where're my 2 pieces of coal? My son could've gotten them faster!"), f.lines.join(" / "));
  assert.equal(f.player.getAttribute(STATUS), "active");
  // Walking away from the offer: the next Talk-to finds it failed and another giver.
  state(f, "Tati");
  await talk(f, tati);
  assert.equal(f.player.getAttribute(STATUS), "offered");
  f.player.getPacketSender().sendInterfaceRemoval();
  await talk(f, tati);
  assert.equal(f.lines[0], "What'you want?", "Tati is a shopkeeper again");
  assert.equal(f.player.getAttribute(STATUS), "");
  assert.notEqual(f.player.getAttribute(GIVER), "Tati");
});

test("Saro's bar and ore decline answers as his armour decline, and the task ends", async (t) => {
  const f = character(t);
  const saro = dwarf(t, f, "Saro");
  // Saro's ores: past his armour share of the rates.
  rolls(t, 13 / 16);
  state(f, "Saro");
  await talk(f, saro, ["Sorry, I'm a little busy."]);
  assert.deepEqual(f.menus, [["What's the task?", "Sorry, I'm a little busy."]]);
  assert.deepEqual(f.lines.slice(-2), ["Sorry, I'm a little busy.", "That's really unfortunate. I hope I can find someone else."]);
  assert.ok(!f.lines.some((line) => line.startsWith("I'm running a low on raw supplies")), "the task is not offered again");
  assert.equal(f.player.getAttribute(STATUS), "");
  assert.notEqual(f.player.getAttribute(GIVER), "Saro");
});

test("the next giver is never the last one, and the rowdy dwarf weighs a quarter of a shopkeeper", async (t) => {
  const f = character(t);
  const agmundi = dwarf(t, f, "Agmundi");
  // Without Agmundi: Gunslik, Hervi, Santiri, Saro and Tati weigh 4 each (20), the rowdy dwarf 1.
  for (const [roll, next] of [[19.5 / 21, "Tati"], [20.5 / 21, "Rowdy dwarf"], [0, "Gunslik"]]) {
    state(f, "Agmundi");
    rolls(t, roll);
    await talk(f, agmundi, ["I'm incredibly busy, yes."]);
    assert.equal(f.player.getAttribute(GIVER), next, String(roll));
  }
  for (let i = 0; i < 40; i++) {
    rolls(t, i / 40);
    const was = f.player.getAttribute(GIVER);
    state(f, "Agmundi", "offered", taskString("ores", core.ItemIdentifiers.COAL, 2, 12));
    f.player.setAttribute(GIVER, was === "Agmundi" ? "Hervi" : "Agmundi");
    const previous = f.player.getAttribute(GIVER);
    PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    assert.notEqual(f.player.getAttribute(GIVER), previous);
  }
});

test("a giver's coins that would not fit keep the task and the items", async (t) => {
  const f = character(t);
  const santiri = dwarf(t, f, "Santiri");
  const I = core.ItemIdentifiers;
  f.player.getInventory().add(new core.Item(I.COINS, 2147483600));
  active(f, "Santiri", "weapons", I.STEEL_HALBERD, 3);
  f.player.getInventory().add(new core.Item(I.STEEL_HALBERD, 3));
  await talk(f, santiri, ["I'd like the gold."]);
  assert.ok(f.messages.includes("You don't have enough inventory space."));
  assert.equal(f.player.getInventory().getAmount(I.STEEL_HALBERD), 3);
  assert.equal(coins(f), 2147483600);
  assert.equal(f.player.getAttribute(STATUS), "active");
  assert.equal(f.player.getAttribute(GIVER), "Santiri");
});

test("a non-giver keeps its standard dialogue and its shop, and Trade still works for the giver", async (t) => {
  const f = character(t);
  const agmundi = dwarf(t, f, "Agmundi");
  const opened = [];
  t.mock.method(ShopManager, "open", (player, id) => { opened.push(id); return true; });
  state(f, "Hervi");
  await talk(f, agmundi, ["I still want to buy your clothes."]);
  assert.equal(f.lines[0], "Oh no, not another human... what do you want then?");
  assert.equal(opened.length, 1, "the transcript's shop opens");
  assert.equal(f.player.getAttribute(GIVER), "Hervi");
  assert.equal(f.player.getAttribute(STATUS), "");
  const gunslik = dwarf(t, f, "Gunslik");
  active(f, "Gunslik", "general", core.ItemIdentifiers.ROPE, 3);
  await send(f, { type: "npc_option", index: gunslik.getIndex(), clickType: 3 });
  assert.equal(opened.length, 2, "Trade opens his shop during his task");
  assert.equal(f.player.getAttribute(STATUS), "active");
});

test("the quests' conversations with Santiri and the rowdy dwarf come first", async (t) => {
  const f = character(t);
  const quest = (key) => Runtime.getRegisteredQuests().find((each) => each.key === key);
  quest("giant_dwarf").setStage(f.player, 20);
  const santiri = dwarf(t, f, "Santiri");
  state(f, "Santiri");
  await talk(f, santiri);
  assert.equal(f.player.getAttribute(GIVER), "Santiri", "the tasks were never asked");
  assert.equal(f.player.getAttribute(STATUS), "", "no task offered");
  assert.ok(!f.lines.some((line) => line.startsWith("Good day to you, human. I have a little task")), f.lines.join(" / "));
  assert.ok(f.lines.length > 0);
  f.player.getPacketSender().sendInterfaceRemoval();
  quest("forgettable_tale").setStage(f.player, 3);
  const rowdy = dwarf(t, f, "Rowdy dwarf");
  state(f, "Rowdy dwarf");
  await talk(f, rowdy);
  assert.equal(f.player.getAttribute(GIVER), "Rowdy dwarf", "the tasks were never asked");
  assert.equal(f.player.getAttribute(STATUS), "");
  assert.ok(!f.lines.includes("Hey you! Human person thing! I've got a lil' task for you!"), f.lines.join(" / "));
  assert.ok(f.lines.length > 0);
});

test("Keldagrim keeps its place among the plugins, and the tasks answer after the quests", () => {
  const loaded = PM.loadedPlugins;
  assert.ok(loaded.indexOf("Keldagrim") >= 0 && loaded.indexOf("Keldagrim") < loaded.indexOf("Quests"), "Keldagrim loads at its own path");
  const variants = PM.npcDialogueVariantHooks.map((hook) => hook.pluginName);
  assert.ok(variants.indexOf("Keldagrim") < variants.indexOf("Quests"), "the ferrymen's hook stays where it was");
  assert.ok(variants.lastIndexOf("Keldagrim") > variants.lastIndexOf("Quests"), "the tasks' hook comes after the quests'");
});

test("a giver a quest holds gives the task up at a later Talk-to of another dwarf", async (t) => {
  const f = character(t);
  const I = core.ItemIdentifiers;
  const quest = (key) => Runtime.getRegisteredQuests().find((each) => each.key === key);
  const agmundi = dwarf(t, f, "Agmundi");
  const santiri = dwarf(t, f, "Santiri");
  // The Giant Dwarf at stage 20 holds Santiri and Saro: the next giver is neither.
  quest("giant_dwarf").setStage(f.player, 20);
  state(f, "Santiri");
  rolls(t, 0);
  await talk(f, agmundi);
  assert.equal(f.player.getAttribute(GIVER), "Agmundi", "another dwarf offers");
  assert.equal(f.player.getAttribute(STATUS), "offered");
  assert.equal(f.lines[0], "I ehm... find myself in some slight trouble, human. I was wondering if you were busy?");
  f.player.getPacketSender().sendInterfaceRemoval();
  for (let i = 0; i < 12; i++) {
    rolls(t, i / 12);
    state(f, "Santiri");
    await talk(f, agmundi);
    assert.ok(!["Santiri", "Saro"].includes(f.player.getAttribute(GIVER)), String(i));
    f.player.getPacketSender().sendInterfaceRemoval();
  }
  // An accepted task before the stage moved: the quest keeps Santiri's Talk-to, then the task ends and moves on.
  quest("giant_dwarf").setStage(f.player, 10);
  active(f, "Santiri", "weapons", I.IRON_MACE, 3);
  f.player.getInventory().add(new core.Item(I.IRON_MACE, 3));
  quest("giant_dwarf").setStage(f.player, 20);
  await talk(f, santiri);
  assert.ok(!f.lines.includes("Look, I've got you your 3 iron maces!"), f.lines.join(" / "));
  assert.equal(f.player.getAttribute(STATUS), "active");
  f.player.getPacketSender().sendInterfaceRemoval();
  rolls(t, 0.3);
  await talk(f, agmundi);
  assert.notEqual(f.player.getAttribute(GIVER), "Santiri");
  assert.notEqual(f.player.getAttribute(TASK), taskString("weapons", I.IRON_MACE, 3, 30), "the task is over");
  assert.equal(f.player.getInventory().getAmount(I.IRON_MACE), 3);
  assert.equal(coins(f), 0);
  f.player.getPacketSender().sendInterfaceRemoval();
  // Saro with the boots in hand is no longer the quest's.
  const saro = dwarf(t, f, "Saro");
  f.player.getInventory().add(new core.Item(I.EXQUISITE_BOOTS, 1));
  state(f, "Saro");
  await talk(f, agmundi);
  assert.equal(f.player.getAttribute(GIVER), "Saro");
  f.player.getPacketSender().sendInterfaceRemoval();
  await talk(f, saro);
  assert.equal(f.lines[0], "Say, would you be interested in doing a little task for me?");
  f.player.getPacketSender().sendInterfaceRemoval();
  // Santiri stays held with the boots in hand: only Saro lets go.
  state(f, "Santiri");
  rolls(t, 0);
  await talk(f, agmundi);
  assert.notEqual(f.player.getAttribute(GIVER), "Santiri", "the boots do not free Santiri");
  f.player.getPacketSender().sendInterfaceRemoval();
  f.player.getInventory().resetItems();
  // A held giver whose task has already failed (time or logout) moves on too.
  state(f, "Santiri", "failed", taskString("weapons", I.IRON_MACE, 3, 15));
  await talk(f, agmundi);
  assert.notEqual(f.player.getAttribute(GIVER), "Santiri", "the failed task moves on");
  f.player.getPacketSender().sendInterfaceRemoval();
  // Forgettable Tale at stage 3, before his seed, holds the rowdy dwarf: his accepted task moves on.
  quest("giant_dwarf").setStage(f.player, 50);
  quest("forgettable_tale").setStage(f.player, 3);
  const rowdy = dwarf(t, f, "Rowdy dwarf");
  const hervi = dwarf(t, f, "Hervi");
  f.player.getInventory().resetItems();
  active(f, "Rowdy dwarf", "wacky", I.ASHES, 1);
  f.player.getInventory().add(new core.Item(I.ASHES, 1));
  await talk(f, rowdy);
  assert.ok(!f.lines.includes("Look, I've got what you asked me to get!"), f.lines.join(" / "));
  f.player.getPacketSender().sendInterfaceRemoval();
  await talk(f, hervi);
  assert.notEqual(f.player.getAttribute(GIVER), "Rowdy dwarf");
  assert.equal(f.player.getInventory().getAmount(I.ASHES), 1);
  assert.equal(coins(f), 0);
  f.player.getPacketSender().sendInterfaceRemoval();
  // Forgettable Tale holds only the rowdy dwarf: Hervi still offers.
  quest("forgettable_tale").setStage(f.player, 4);
  state(f, "Hervi");
  await talk(f, hervi);
  assert.equal(f.player.getAttribute(STATUS), "offered", "Hervi offers while the quest holds the rowdy dwarf");
  f.player.getPacketSender().sendInterfaceRemoval();
  // The quest lets him go once his seed is given, and past stage 4.
  for (const [stage, seed] of [[4, 2], [5, 0]]) {
    quest("forgettable_tale").setStage(f.player, stage);
    f.player.setAttribute("quest.forgettable_tale.seeds", seed);
    state(f, "Rowdy dwarf");
    await talk(f, rowdy);
    assert.equal(f.lines[0], "Hey you! Human person thing! I've got a lil' task for you!", `stage ${stage} seed ${seed}`);
    f.player.getPacketSender().sendInterfaceRemoval();
  }
});

test("every giver asks the reward question of the task's own theme", async (t) => {
  const f = character(t);
  // The transcripts' questions, by the theme's condition.
  const QUESTIONS = {
    weapons: "Do you want me to pay you in gold or do you wish me teach you how to attack with these?",
    armour: "Do you want me to pay you in gold or do you want me to show you how to fight properly in these?",
    ores: "Do you want me to pay you in gold or would you prefer me to teach you a bit about how you can mine more efficiently?",
    bars: "Do you want me to pay you in gold or would you like me to show you some smithing tricks?",
    clothing: "Do you want me to pay you in gold or would you prefer me to tell you about some crafting secrets?",
    general: "Do you want me to pay you in gold or would you prefer me to tell you about some crafting secrets?",
    pickaxe: "Do you want me to pay you for these or can I get away with teaching you how to mine properly?",
  };
  for (const [name, giver] of Object.entries(data.givers)) {
    const npc = dwarf(t, f, name);
    for (const [theme] of giver.themes) {
      const item = data.themes[theme].items.find((each) => each.xp > 0);
      if (!item) continue;
      active(f, name, theme, item.id, 3);
      f.player.getInventory().resetItems();
      f.player.getInventory().add(new core.Item(item.id, 3));
      await talk(f, npc);
      assert.deepEqual(f.lines.filter((line) => line.startsWith("Do you want me to pay you")), [QUESTIONS[theme]], `${name} ${theme}`);
      f.player.getPacketSender().sendInterfaceRemoval();
    }
  }
});

test("a stored name that is no giver or theme draws a giver and offers anew", async (t) => {
  const f = character(t);
  const tati = dwarf(t, f, "Tati");
  state(f, "constructor", "active", taskString("constructor", 1267, 3, 15), Date.now() + MINUTE);
  rolls(t, 0.999);
  await talk(f, tati);
  assert.equal(f.player.getAttribute(GIVER), "Rowdy dwarf", "the last of the seven at the top roll");
  assert.equal(f.lines[0], "What'you want?");
  assert.equal(Tasks.taskOf(f.player), null);
  f.player.getPacketSender().sendInterfaceRemoval();
  const rowdy = dwarf(t, f, "Rowdy dwarf");
  await talk(f, rowdy);
  assert.equal(f.lines[0], "Hey you! Human person thing! I've got a lil' task for you!");
  assert.equal(Tasks.taskOf(f.player)?.theme, "wacky");
});

test("a wacky item with \"some\" drops it after my, and a deadline a minute away has not passed", async (t) => {
  const f = character(t);
  const I = core.ItemIdentifiers;
  const gunslik = dwarf(t, f, "Gunslik");
  active(f, "Gunslik", "wacky", I.SWAMP_TAR, 1, 16);
  f.player.setAttribute(DEADLINE, Date.now() - 1);
  await talk(f, gunslik);
  assert.ok(f.lines.some((line) => line.endsWith("you didn't get me my swamp tar within the 16 minutes I gave you. I'm disappointed.")), f.lines.join(" / "));
  f.player.getPacketSender().sendInterfaceRemoval();
  active(f, "Gunslik", "wacky", I.SWAMP_TAR, 1, 16);
  f.player.setAttribute(DEADLINE, Date.now() + MINUTE - 1000);
  await talk(f, gunslik, ["Just give me a little bit more time."]);
  assert.ok(f.lines.some((line) => line.startsWith("Did you get me some swamp tar, ")), f.lines.join(" / "));
  assert.equal(f.player.getAttribute(STATUS), "active");
});

test("boundaries: a purse filling to the maximum pays, the deadline's own moment is in time, a negative clock shift is ignored", async (t) => {
  const f = character(t);
  const I = core.ItemIdentifiers;
  const santiri = dwarf(t, f, "Santiri");
  rolls(t, 0);
  f.player.getInventory().add(new core.Item(I.COINS, 2147483647 - 142 * 3));
  active(f, "Santiri", "weapons", I.IRON_MACE, 3);
  f.player.getInventory().add(new core.Item(I.IRON_MACE, 3));
  await talk(f, santiri, ["I'd like the gold."]);
  assert.equal(coins(f), 2147483647);
  assert.equal(f.player.getAttribute(STATUS), "");
  // At the deadline itself the task still runs.
  const tati = dwarf(t, f, "Tati");
  const deadline = Date.now() + MINUTE;
  active(f, "Tati", "ores", I.COAL, 2);
  f.player.setAttribute(DEADLINE, deadline);
  t.mock.method(Date, "now", () => deadline);
  await talk(f, tati, ["I'm still trying to collect them."]);
  assert.equal(f.player.getAttribute(STATUS), "active");
  // agent:advance-time only moves the clock forward.
  PM.emitCustomEvent("agent:advance-time", { player: f.player, ms: -5 * MINUTE, handledBy: [] });
  assert.equal(f.player.getAttribute(DEADLINE), deadline);
});

test("the rowdy dwarf pays nothing and ends the talk when his item has gone before his reward line", async (t) => {
  const f = character(t);
  const I = core.ItemIdentifiers;
  const rowdy = dwarf(t, f, "Rowdy dwarf");
  active(f, "Rowdy dwarf", "wacky", I.BANANA, 1);
  f.player.getInventory().add(new core.Item(I.BANANA, 1));
  f.lines.length = 0;
  await send(f, { type: "npc_option", index: rowdy.getIndex(), clickType: 1 });
  assert.equal(f.lines[0], "Look, I've got what you asked me to get!");
  f.player.getInventory().delete(I.BANANA, 1);
  const closed = t.mock.method(f.player.getPacketSender(), "sendInterfaceRemoval");
  let continues = 0;
  for (; continues < 10 && f.player.getDialogueManager().getCurrent(); continues++) {
    const group = f.player.getPacketSender().getChatboxGroupId();
    await send(f, { type: "dialogue_continue", widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : 0), childIndex: -1 }, 1);
  }
  // Four lines lead to his reward line, which never shows: the chatbox closes on reaching it.
  assert.equal(continues, 4, "the reward line is not shown");
  assert.equal(coins(f), 0);
  assert.equal(f.player.getAttribute(STATUS), "active", "the task stays");
  assert.equal(f.player.getDialogueManager().getCurrent(), undefined, "the conversation ends");
  assert.ok(closed.mock.callCount() >= 1, "the chatbox closes");
});

test("the rowdy dwarf pays nothing when the time runs out before his reward line; its last moment still pays", async (t) => {
  const f = character(t);
  const I = core.ItemIdentifiers;
  const rowdy = dwarf(t, f, "Rowdy dwarf");
  for (const late of [1, 0]) {
    f.player.getInventory().resetItems();
    f.player.getInventory().add(new core.Item(I.BANANA, 1));
    active(f, "Rowdy dwarf", "wacky", I.BANANA, 1);
    await send(f, { type: "npc_option", index: rowdy.getIndex(), clickType: 1 });
    const deadline = f.player.getAttribute(DEADLINE);
    const clock = t.mock.method(Date, "now", () => deadline + late);
    for (let i = 0; i < 10 && f.player.getDialogueManager().getCurrent(); i++) {
      const group = f.player.getPacketSender().getChatboxGroupId();
      await send(f, { type: "dialogue_continue", widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : 0), childIndex: -1 }, 1);
    }
    clock.mock.restore();
    assert.equal(coins(f) > 0, late === 0);
    assert.equal(f.player.getInventory().getAmount(I.BANANA), late);
    assert.equal(f.player.getAttribute(STATUS), late ? "failed" : "");
    f.player.getPacketSender().sendInterfaceRemoval();
  }
});

/** Whether a quest owns this dwarf's Talk-to: asked with Tati as the giver, so the tasks' own hook answers nothing. */
function questOwns(f, npc) {
  const saved = [GIVER, STATUS, TASK, DEADLINE].map((key) => f.player.getAttribute(key));
  state(f, "Tati");
  const id = npc.getId();
  const variant = PM.emitNpcDialogueVariant({ player: f.player, npc, npcId: id, definition: core.NpcDefinition.forId(id) });
  [GIVER, STATUS, TASK, DEADLINE].forEach((key, at) => f.player.setAttribute(key, saved[at]));
  return Boolean(variant);
}

/** Whether a giver with no task gives it up at another dwarf's Talk-to. */
async function heldNow(t, f, giver, other) {
  state(f, giver);
  rolls(t, 0);
  await talk(f, other);
  f.player.getPacketSender().sendInterfaceRemoval();
  return f.player.getAttribute(GIVER) !== giver;
}

test("The Giant Dwarf holds Santiri and Saro exactly while it owns their Talk-to", async (t) => {
  const f = character(t);
  const I = core.ItemIdentifiers;
  const quest = Runtime.getRegisteredQuests().find((each) => each.key === "giant_dwarf");
  const agmundi = dwarf(t, f, "Agmundi");
  const npcs = { Santiri: dwarf(t, f, "Santiri"), Saro: dwarf(t, f, "Saro") };
  let owned = 0;
  let free = 0;
  for (const stage of [0, 5, 10, 20, 30, 40, 50]) {
    for (const axe of [false, true]) {
      for (const boots of ["none", "held", "delivered"]) {
        quest.setStage(f.player, stage);
        f.player.setAttribute("quest.giant_dwarf.axe-started", axe);
        f.player.setAttribute("quest.giant_dwarf.model", boots === "delivered" ? 2 : 0);
        f.player.getInventory().resetItems();
        if (boots === "held") f.player.getInventory().add(new core.Item(I.EXQUISITE_BOOTS, 1));
        for (const name of ["Santiri", "Saro"]) {
          const owns = questOwns(f, npcs[name]);
          if (owns) owned++;
          else free++;
          assert.equal(await heldNow(t, f, name, agmundi), owns, `${name} stage ${stage} axe ${axe} boots ${boots}`);
        }
      }
    }
  }
  assert.ok(owned >= 24 && free >= 60, `both sides of the hold: owned ${owned}, free ${free}`);
});

test("Forgettable Tale holds the rowdy dwarf exactly while it owns his Talk-to", async (t) => {
  const f = character(t);
  const quest = Runtime.getRegisteredQuests().find((each) => each.key === "forgettable_tale");
  const hervi = dwarf(t, f, "Hervi");
  const rowdy = dwarf(t, f, "Rowdy dwarf");
  let owned = 0;
  let free = 0;
  for (let stage = 0; stage <= 18; stage++) {
    for (const seeds of [0, 2]) {
      for (const request of [0, core.ItemIdentifiers.ASHES]) {
        quest.setStage(f.player, stage);
        f.player.setAttribute("quest.forgettable_tale.seeds", seeds);
        f.player.setAttribute("quest.forgettable_tale.item-request", request);
        const owns = questOwns(f, rowdy);
        if (owns) owned++;
        else free++;
        assert.equal(await heldNow(t, f, "Rowdy dwarf", hervi), owns, `stage ${stage} seeds ${seeds} request ${request}`);
      }
    }
  }
  assert.ok(owned >= 4 && free >= 72, `both sides of the hold: owned ${owned}, free ${free}`);
});

test("the rowdy dwarf's pay line keeps an earlier line hook's own step and still pays", async (t) => {
  const f = character(t);
  const I = core.ItemIdentifiers;
  const rowdy = dwarf(t, f, "Rowdy dwarf");
  const ran = [];
  // A line hook registered ahead of the tasks' (as another plugin's would be) that sets its own before.
  const hooks = PM.customEventHooks.get("npc-dialogue:line");
  const earlier = { pluginName: "EarlierLineHook", handler: (event) => {
    if (event.npcId !== ids["Rowdy dwarf"]) return;
    const previous = event.before;
    const text = event.text;
    event.before = () => { previous?.(); ran.push(text); };
  } };
  hooks.unshift(earlier);
  t.after(() => hooks.splice(hooks.indexOf(earlier), 1));
  rolls(t, 0);
  active(f, "Rowdy dwarf", "wacky", I.ASHES, 1);
  f.player.getInventory().add(new core.Item(I.ASHES, 1));
  await talk(f, rowdy);
  assert.equal(coins(f), 1000);
  assert.equal(f.player.getInventory().getAmount(I.ASHES), 0);
  assert.ok(ran.includes(data.givers["Rowdy dwarf"].payLine), JSON.stringify(ran));
});

test("Hervi still shouts at a thief who talks to him while he has a task", async (t) => {
  const f = character(t);
  const hervi = dwarf(t, f, "Hervi");
  const chats = [];
  t.mock.method(hervi, "forceChat", (text) => { chats.push(text); return hervi; });
  state(f, "Hervi");
  f.player.setAttribute("thieving:stall-thefts", { gem: true });
  await send(f, { type: "npc_option", index: hervi.getIndex(), clickType: 1 });
  assert.equal(chats[0], "You're the one who stole something from me!");
  assert.equal(f.player.getAttribute(STATUS), "", "no task offered");
  assert.equal(f.player.getAttribute(GIVER), "Hervi");
});

test("the data names cache items and transcript variants and options that exist", () => {
  const pages = require("../data/definitions/npc-dialogues.json");
  for (const [themeName, theme] of Object.entries(data.themes)) {
    for (const item of theme.items) {
      assert.equal(core.ItemDefinition.forId(item.id).getName(), item.name, `${themeName} ${item.id}`);
      assert.ok(item.plural || item.phrase, item.name);
      assert.ok(!core.ItemDefinition.forId(item.id).isNoted(), item.name);
    }
  }
  const options = (steps) => JSON.stringify(steps).match(/"text":"[^"]*"/g)?.map((each) => each.slice(8, -1)) ?? [];
  for (const [name, giver] of Object.entries(data.givers)) {
    const variants = pages[name].variants;
    for (const variant of [...Object.values(giver.offers), giver.before, giver.failed, giver.handIn]) {
      assert.ok(Array.isArray(variants[variant]), `${name} ${variant}`);
    }
    for (const [theme] of giver.themes) assert.ok(giver.offers[theme] && data.themes[theme], `${name} ${theme}`);
    const offered = Object.values(giver.offers).flatMap((variant) => options(variants[variant]));
    for (const text of [...giver.accept, ...giver.decline]) assert.ok(offered.includes(text), `${name} "${text}"`);
    for (const text of giver.giveUp) assert.ok(options(variants[giver.before]).includes(text), `${name} "${text}"`);
    for (const [text, reroute] of Object.entries(giver.reroute ?? {})) {
      assert.ok(offered.includes(text) && options(variants[reroute.variant]).includes(reroute.option), `${name} "${text}"`);
    }
    if (giver.payLine) assert.ok(JSON.stringify(variants[giver.handIn]).includes(JSON.stringify(giver.payLine)), name);
  }
  // Wiki (revid 15392311), Item requests: [theme, rate, fewest, most] for each giver, and the rowdy dwarf rarer.
  const RATES = {
    Agmundi: [["clothing", 12, 2, 4], ["ores", 3, 2, 3], ["bars", 1, 2, 3]],
    Gunslik: [["general", 27, 3, 5], ["wacky", 9, 1, 1], ["bars", 3, 2, 3], ["ores", 1, 2, 3]],
    Hervi: [["ores", 3, 3, 5], ["bars", 1, 3, 5]],
    Santiri: [["weapons", 12, 3, 5], ["ores", 3, 3, 5], ["bars", 1, 3, 5]],
    Saro: [["armour", 12, 3, 5], ["ores", 3, 3, 6], ["bars", 1, 3, 6]],
    Tati: [["ores", 6, 2, 3], ["bars", 3, 2, 3], ["pickaxe", 1, 3, 5]],
    "Rowdy dwarf": [["wacky", 1, 1, 1]],
  };
  for (const [name, rates] of Object.entries(RATES)) assert.deepEqual(data.givers[name].themes, rates, name);
  assert.deepEqual(Object.values(data.givers).map((giver) => giver.weight), [4, 4, 4, 4, 4, 4, 1]);
  // Wiki, Themes: the time, the XP skill and every item's XP and coins (per item).
  const LOW = [142, 163];
  const THEMES = {
    ores: [{ base: 10, each: 1 }, ["MINING"], [["Clay", 0, LOW], ["Copper ore", 0, LOW], ["Tin ore", 0, LOW],
      ["Iron ore", 50, LOW], ["Mithril ore", 100, [243, 243]], ["Coal", 100, LOW], ["Silver ore", 75, LOW], ["Gold ore", 100, [225, 225]]]],
    bars: [{ base: 15, each: 1 }, ["SMITHING"], [["Bronze bar", 100, LOW], ["Iron bar", 100, LOW], ["Steel bar", 100, [150, 150]],
      ["Mithril bar", 150, [450, 450]], ["Silver bar", 125, [225, 225]], ["Gold bar", 150, [450, 450]]]],
    armour: [{ base: 0, each: 5 }, ["DEFENCE"], [["Leather vambraces", 100, LOW], ["Bronze platebody", 100, [240, 240]],
      ["Iron med helm", 100, LOW], ["Iron chainbody", 100, [315, 315]], ["Iron boots", 100, LOW], ["Iron sq shield", 100, [252, 252]],
      ["Steel full helm", 100, [825, 825]], ["Steel platebody", 100, [3000, 3000]], ["Steel platelegs", 100, [1500, 1500]],
      ["Steel studs", 100, [225, 225]], ["Steel kiteshield", 100, [1275, 1275]]]],
    weapons: [{ base: 0, each: 5 }, ["ATTACK"], [["Iron mace", 100, LOW], ["Iron axe", 100, LOW], ["Iron pickaxe", 100, [210, 210]],
      ["Iron battleaxe", 100, [273, 273]], ["Iron longsword", 100, [210, 210]], ["Steel dagger", 100, [187, 187]],
      ["Steel mace", 100, [337, 337]], ["Steel axe", 100, [300, 300]], ["Steel shortsword", 100, [487, 487]],
      ["Steel spear", 100, [487, 487]], ["Steel halberd", 100, [1500, 1500]], ["Black halberd", 150, [2880, 2880]],
      ["Mithril dagger", 150, [487, 487]]]],
    pickaxe: [{ base: 0, each: 5 }, ["ATTACK", "MINING"], [["Iron pickaxe", 100, [210, 210]]]],
    clothing: [{ base: 0, each: 5 }, ["CRAFTING"], [["Needle", 75, LOW], ["Thread", 75, LOW], ["Wool", 75, LOW], ["Ball of wool", 75, LOW]]],
    general: [{ base: 5, each: 3 }, ["CRAFTING"], [["Rope", 100, LOW], ["Bowl", 100, LOW], ["Pot", 100, LOW], ["Pie dish", 100, LOW],
      ["Empty oil lamp", 100, LOW], ["Knife", 100, LOW], ["Bronze arrow", 100, LOW], ["Pestle and mortar", 100, LOW],
      ["Shears", 100, LOW], ["Gold necklace", 100, [675, 675]]]],
  };
  for (const [theme, [minutes, skills, items]] of Object.entries(THEMES)) {
    assert.deepEqual(data.themes[theme].minutes, minutes, theme);
    assert.deepEqual(data.themes[theme].skills, skills, theme);
    assert.deepEqual(data.themes[theme].items.map((item) => [item.name, item.xp, item.coins]), items, theme);
  }
  // Wiki: no XP for any wacky item, 15-20 minutes, coins by the giver.
  assert.deepEqual(data.themes.wacky.minutes, { from: 15, to: 20 });
  assert.deepEqual(data.themes.wacky.items.map((item) => item.name), ["Amulet mould", "Anchovy pizza", "Ashes", "Banana",
    "Bat bones", "Broken glass", "Brown toy horsey", "Burnt chicken", "Cabbage", "Right eye patch", "Fake beard", "Flyer",
    "King worm", "Pink skirt", "Potato", "Potion", "Red cape", "Steel dart", "Spinning plate", "Studded chaps", "Swamp tar",
    "Ugthanki dung", "Vampyre dust", "White apron"]);
  assert.ok(data.themes.wacky.items.every((item) => item.xp === 0));
  assert.deepEqual(data.givers["Rowdy dwarf"].wackyCoins, [1000, 1099]);
  assert.deepEqual(data.givers.Gunslik.wackyCoins, [950, 1099]);
});

test("the rowdy dwarf's Forgettable Tale request is any item of the Wiki's list but the Ugthanki dung", async (t) => {
  const f = character(t);
  const rowdy = dwarf(t, f, "Rowdy dwarf");
  const I = core.ItemIdentifiers;
  // Forgettable Tale... (revid 15413443), its "Toy horsey" read as the brown one the Keldagrim tasks list names;
  // the Ugthanki dung only comes from The Feud here. Cache ids, so the broken glass is the Wiki's 1469.
  const wiki = [195, 1595, 2297, 592, 1963, 530, 1469, 2144, 1965, 1025, 4593, 956, 2162, 1013, 1942, 1007, 4613, 1097,
    808, 1939, 2520, 3325, 1005];
  Runtime.getRegisteredQuests().find((each) => each.key === "forgettable_tale").setStage(f.player, 3);
  const asked = [];
  for (let i = 0; i < wiki.length * 2; i++) {
    f.player.setAttribute("quest.forgettable_tale.item-request", 0);
    rolls(t, (i + 0.5) / (wiki.length * 2));
    await talk(f, rowdy);
    const id = f.player.getAttribute("quest.forgettable_tale.item-request");
    asked.push(id);
    const name = core.ItemDefinition.forId(id).getName().toLowerCase();
    assert.ok(["a", "an", "some"].some((article) => f.lines.includes(`Lemme think... oh yesh. Get me... ${article} ${name}.`)), f.lines.join(" / "));
  }
  // The pick is uniform: two evenly spaced rolls land on each item twice, whatever the list's order.
  assert.deepEqual([...asked].sort((a, b) => a - b), [...wiki, ...wiki].sort((a, b) => a - b), "each item of the list twice");
  assert.ok(!asked.includes(I.BEER_GLASS));
  assert.ok(f.lines.includes("Lemme think... oh yesh. Get me... a white apron."), "as recorded (rsprox.com f0da29f3acf84751a16bf9cf54d3e906 tick 10689)");
});

test("a Forgettable Tale request saved for the Digsite's broken glass takes the common one", async (t) => {
  const f = character(t);
  const rowdy = dwarf(t, f, "Rowdy dwarf");
  Runtime.getRegisteredQuests().find((each) => each.key === "forgettable_tale").setStage(f.player, 3);
  // A request saved before the list held 1469: the Digsite's 690.
  f.player.setAttribute("quest.forgettable_tale.item-request", 690);
  f.player.getInventory().add(new core.Item(1469, 1));
  await talk(f, rowdy);
  assert.equal(f.player.getInventory().getAmount(1469), 0, "the dwarf takes the common glass");
  assert.equal(f.player.getAttribute("quest.forgettable_tale.seeds") & 2, 2, "and gives his seed");
});

// Wiki (Forgettable Tale..., revid 15413443): "wait a few minutes and talk to him again for a different request". The five
// minutes, and that a player who carries the item keeps the request, are ours.
test("the rowdy dwarf asks for another item after five minutes, unless the player carries the one he asked for", async (t) => {
  const REQUEST = "quest.forgettable_tale.item-request", SEEDS = "quest.forgettable_tale.seeds";
  const I = core.ItemIdentifiers;
  const quest = Runtime.getRegisteredQuests().find((each) => each.key === "forgettable_tale");
  let now = 1_800_000_000_000;
  t.mock.method(Date, "now", () => now);
  const asks = (f) => f.lines.find((line) => /Get me\.\.\.|What wash it again/.test(line));
  const f = character(t);
  const rowdy = dwarf(t, f, "Rowdy dwarf");
  quest.setStage(f.player, 3);
  rolls(t, 0);
  await talk(f, rowdy);
  assert.equal(asks(f), "Lemme think... oh yesh. Get me... a potion.");

  now += 5 * MINUTE - 1;
  await talk(f, rowdy);
  assert.equal(asks(f), "Where's my ehm... What wash it again? Oh yesh... a potion.", "a moment short of five minutes");
  now += 1;
  await talk(f, rowdy);
  assert.equal(asks(f), "Where's my ehm... What wash it again? Oh yesh... an amulet mould.", "the first roll skips the current item");
  assert.ok(f.lines.includes("I'm still looking for that."));

  // The time is saved with the request and counts while the player is away.
  const loaded = character(t);
  PlayerSave.fromPlayer(f.player).applyToPlayer(loaded.player);
  now += 5 * MINUTE - 1;
  await talk(loaded, rowdy);
  assert.match(asks(loaded), /amulet mould\.$/);
  PM.emitCustomEvent("agent:advance-time", { player: loaded.player, ms: 1, handledBy: [] });
  await talk(loaded, rowdy);
  assert.match(asks(loaded), /potion\.$/);

  // A banknote keeps the request too, but he only takes the item itself.
  now += 60 * MINUTE;
  const note = core.ItemDefinition.forId(I.POTION).getNoteId();
  loaded.player.getInventory().add(new core.Item(note, 1));
  await talk(loaded, rowdy);
  assert.match(asks(loaded), /potion\.$/, "he still wants what the player carries as a note");
  assert.ok(loaded.lines.includes("I'm still looking for that."));
  assert.equal(loaded.player.getInventory().getAmount(note), 1);
  loaded.player.getInventory().deleteNumber(note, 1);
  loaded.player.getInventory().add(new core.Item(I.POTION, 1));
  await talk(loaded, rowdy);
  assert.match(asks(loaded), /potion\.$/, "he still wants what the player brings");
  assert.equal(loaded.player.getInventory().getAmount(I.POTION), 0);
  assert.equal(loaded.player.getAttribute(SEEDS) & 2, 2, "and gives his seed");

  const old = character(t);
  quest.setStage(old.player, 3);
  old.player.setAttribute(REQUEST, I.BANANA);
  await talk(old, rowdy);
  assert.match(asks(old), /potion\.$/, "a request saved without its time is renewed");
});
