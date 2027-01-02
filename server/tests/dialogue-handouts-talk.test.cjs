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
const JsonPersistence = require("../plugins/persistence/JsonPlayerPersistence.plugin.js");
let core, codec, nextIndex = 9760;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
  JsonPersistence.register({
    getSkillManager: () => require("../dist/game/content/skill/SkillManager").SkillManager,
    setPlayerPersistence: (backend) => { codec = backend; }, log() {},
  });
});
after(() => PM.emitServerShutdown({}));

function fixture(t) {
  const packets = [];
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true,
    send: packet => { packets.push(packet); return true; }, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(nextIndex++); player.setUsername(`handouts${nextIndex}`); player.setRegistered(true);
  player.needsPlacement = false;
  player.setLocation(new core.Location(3170, 3176));
  const connection = new ClientConnection(channel); connection.player = player;
  t.after(() => { player.closeInterruptibleInterfaces(); player.setRegistered(false); core.TaskManager.cancelTasks(player.getIndex()); });
  return { player, connection, packets };
}

async function resume(f, choice) {
  const group = f.player.getPacketSender().getChatboxGroupId();
  const widgetId = choice == null ? (group << 16) | ([231, 217].includes(group) ? 5 : 0) : core.OptionDialogue.OPTIONS_WIDGET_ID;
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId, childIndex: choice ?? -1 }]);
  f.connection.processTurnPackets();
}

function options(f) {
  return core.MultiChatboxPrompt.getPending(f.player)?.options ?? [];
}

async function choose(f, text) {
  const index = options(f).indexOf(text);
  assert.ok(index >= 0, `menu offers "${text}" (got ${JSON.stringify(options(f))})`);
  await resume(f, index + 1);
}

/** Continues until the next menu (of options or of amounts) or the end, returning the lines shown. */
async function readLines(f) {
  const lines = [];
  for (let i = 0; i < 15 && f.player.getDialogueManager().getCurrent() && !options(f).length && !f.player.getCreationMenu(); i++) {
    const shown = f.player.getDialogueManager().getCurrent();
    const box = shown.getItemIds?.() ?? shown.getItemId?.();
    if (box != null) (f.boxes ??= []).push([box].flat());
    lines.push(shown.getText?.());
    // An overhead line moves on by itself, with the ticks.
    if (shown.isSelfAdvancing?.()) {
      for (let tick = 0; tick < 10 && f.player.getDialogueManager().getCurrent() === shown; tick++) core.TaskManager.process();
      continue;
    }
    await resume(f);
  }
  return lines;
}

async function talk(f, npcId, location) {
  const npc = core.NPC.create(npcId, location);
  PM.emitNpcInteraction({ player: f.player, npc, npcId, action: "Talk-to", clickType: 1, handled: false });
  return readLines(f);
}

/** Answers each menu with the first option that matches, reading lines between them. */
async function converse(f, picks) {
  const lines = [];
  for (const pick of picks) {
    lines.push(...(await readLines(f)));
    const option = options(f).find((text) => pick.test(text));
    assert.ok(option, `menu offers ${pick} (got ${JSON.stringify(options(f))})`);
    await choose(f, option);
  }
  lines.push(...(await readLines(f)));
  return lines;
}

test("an Edgeville monk heals a hurt player who asks", async (t) => {
  const f = fixture(t);
  const skills = f.player.getSkillManager();
  skills.setMaxLevel(core.Skill.HITPOINTS, 50, false);
  skills.setCurrentLevel(core.Skill.HITPOINTS, 10, false);
  f.player.setLocation(new core.Location(3052, 3490));
  const lines = await talk(f, 2579, new core.Location(3053, 3490));
  lines.push(...(await converse(f, [/heal/i])));
  // Wiki: 2 + 20% of Hitpoints.
  assert.equal(skills.getCurrentLevel(core.Skill.HITPOINTS), 22, JSON.stringify(lines));
});

test("the Jolly Boar Inn bartender takes 2 coins for a beer, and refuses without them", async (t) => {
  const I = core.ItemIdentifiers;
  for (const coins of [5, 1]) {
    const f = fixture(t), inventory = f.player.getInventory();
    inventory.setItem(0, new core.Item(I.COINS, coins));
    f.player.setLocation(new core.Location(3279, 3488));
    const lines = await talk(f, 1310, new core.Location(3280, 3488));
    lines.push(...(await converse(f, [/beer/i])));
    assert.equal(inventory.getAmount(I.BEER), coins >= 2 ? 1 : 0, `${coins} coins: ${JSON.stringify(lines)}`);
    assert.equal(inventory.getAmount(I.COINS), coins >= 2 ? coins - 2 : coins);
  }
});

/** Fills slots 1-27 with logs (slot 0 holds the coins). */
function fill(inventory) {
  for (let slot = 1; slot < 28; slot++) inventory.setItem(slot, new core.Item(core.ItemIdentifiers.LOGS, 1));
}

test("pubs other plugins sell are left to them: the Forester's Arms stew and the Khazard barman's beer", async (t) => {
  const I = core.ItemIdentifiers;
  let f = fixture(t), inventory = f.player.getInventory();
  inventory.setItem(0, new core.Item(I.COINS, 20));
  f.player.setLocation(new core.Location(2690, 3492));
  let lines = await talk(f, 1318, new core.Location(2691, 3492));
  lines.push(...(await converse(f, [/What do/i, /stew/i])));
  assert.equal(inventory.getAmount(I.STEW), 1, `Forester's Arms: ${JSON.stringify(lines)}`);
  assert.equal(inventory.getAmount(I.COINS), 0, "charged once");

  f = fixture(t); inventory = f.player.getInventory();
  inventory.setItem(0, new core.Item(I.COINS, 10));
  f.player.setLocation(new core.Location(2566, 3142));
  lines = await talk(f, 1214, new core.Location(2567, 3142));
  lines.push(...(await converse(f, [/beer/i])));
  assert.equal(inventory.getAmount(I.BEER), 1, `Khazard barman: ${JSON.stringify(lines)}`);
  assert.equal(inventory.getAmount(I.COINS), 8, "charged once");
});

test("the Ratpit barman sells the stew without then saying the player can't afford it", async (t) => {
  const I = core.ItemIdentifiers;
  const f = fixture(t), inventory = f.player.getInventory();
  inventory.setItem(0, new core.Item(I.COINS, 30));
  f.player.setLocation(new core.Location(2915, 10193));
  const lines = await talk(f, 1013, new core.Location(2916, 10193));
  lines.push(...(await converse(f, [/food/i, /^Pay/i])));
  assert.equal(inventory.getAmount(I.STEW), 1, JSON.stringify(lines));
  assert.equal(inventory.getAmount(I.COINS), 10);
  assert.ok(!lines.some((line) => /don't have 20 coins/i.test(line ?? "")), JSON.stringify(lines));
});

test("Bast refuses a full inventory and takes nothing", async (t) => {
  const I = core.ItemIdentifiers;
  const f = fixture(t), inventory = f.player.getInventory();
  inventory.setItem(0, new core.Item(I.COINS, 10));
  fill(inventory);
  assert.equal(inventory.getFreeSlots(), 0);
  f.player.setLocation(new core.Location(1640, 3674));
  const lines = await talk(f, 5894, new core.Location(1641, 3674));
  lines.push(...(await converse(f, [/pint/i])));
  assert.equal(inventory.getAmount(I.COINS), 10, JSON.stringify(lines));
  assert.equal(inventory.getAmount(I.BEER), 0);
  assert.ok(lines.some((line) => /room/i.test(line ?? "")), `his refusal: ${JSON.stringify(lines)}`);
});

test("a Rising Sun barmaid's sale prints the live spam line, and a refused sale prints none", async (t) => {
  // rsprox 930088 tick 496: "You buy an Asgarnian Ale." (spam) after "One Asgarnian Ale, please."
  const I = core.ItemIdentifiers;
  // Emily (1315) sells through this plugin; Kaylee's (1316) Asgarnian Ale step is also one of Recipe for
  // Disaster's dwarf bar sales, so it must still sell and print once.
  for (const [npcId, coins] of [[1315, 10], [1315, 2], [1316, 10]]) {
    const f = fixture(t), inventory = f.player.getInventory(), typed = [];
    const sender = f.player.getPacketSender(), send = sender.sendTypedMessage.bind(sender);
    sender.sendTypedMessage = (type, text, ...rest) => { typed.push([type, text]); return send(type, text, ...rest); };
    inventory.setItem(0, new core.Item(I.COINS, coins));
    f.player.setLocation(new core.Location(2956, 3372));
    const lines = await talk(f, npcId, new core.Location(2955, 3372));
    lines.push(...(await converse(f, npcId === 1316 ? [/What ales/i, /Asgarnian/i] : [/Asgarnian/i])));
    const bought = typed.filter(([, text]) => text === "You buy an Asgarnian Ale.");
    assert.equal(inventory.getAmount(I.ASGARNIAN_ALE), coins >= 3 ? 1 : 0, `${npcId} ${coins} coins: ${JSON.stringify(lines)}`);
    assert.equal(inventory.getAmount(I.COINS), coins >= 3 ? coins - 3 : coins, `${npcId} charged once`);
    assert.deepEqual(bought, coins >= 3 ? [[core.ChatType.SPAM, "You buy an Asgarnian Ale."]] : [], JSON.stringify(typed));
  }
});

test("a refused hand-out or sale ends the talk before its thanks", async (t) => {
  const I = core.ItemIdentifiers;
  // Hunting expert: with room the kit comes and the player thanks him; with a full pack nothing is given
  // and the talk stops at the refusal instead of playing "Thanks! I will put this to good use."
  for (const full of [false, true]) {
    const f = fixture(t), inventory = f.player.getInventory();
    if (full) { inventory.setItem(0, new core.Item(I.LOGS, 1)); fill(inventory); }
    f.player.setLocation(new core.Location(2525, 2916));
    const lines = await talk(f, 1504, new core.Location(2525, 2917));
    lines.push(...(await converse(f, [/traps/i])));
    const thanked = lines.some((line) => /Thanks! I will put this to good use/.test(line ?? ""));
    assert.equal(inventory.getAmount(I.HUNTER_KIT), full ? 0 : 1, `full=${full}: ${JSON.stringify(lines)}`);
    assert.equal(thanked, !full, `full=${full}: ${JSON.stringify(lines)}`);
    assert.ok(!f.player.getDialogueManager().getCurrent(), "the talk has ended");
    assert.equal(f.player.getAttribute("dialogue-handouts:hunter-kit-received") === true, !full);
  }
  // Emily's sale with a full pack (no room branch in her transcript): no ale, no coins taken, no "Thanks, Emily."
  const f = fixture(t), inventory = f.player.getInventory();
  inventory.setItem(0, new core.Item(I.COINS, 10));
  fill(inventory);
  f.player.setLocation(new core.Location(2956, 3372));
  const lines = await talk(f, 1315, new core.Location(2955, 3372));
  lines.push(...(await converse(f, [/Asgarnian/i])));
  assert.equal(inventory.getAmount(I.ASGARNIAN_ALE), 0, JSON.stringify(lines));
  assert.equal(inventory.getAmount(I.COINS), 10);
  assert.ok(!lines.some((line) => /Thanks, Emily/.test(line ?? "")), JSON.stringify(lines));
});

test("the Silk trader is paid on the \"You buy some silk\" box; a full pack refuses before it", async (t) => {
  // rsprox 232/03169 (world 367): "You buy some silk for 3 gp." at 3945, the coins and silk at 3947 after its continue.
  const I = core.ItemIdentifiers;
  for (const full of [false, true]) {
    const f = fixture(t), inventory = f.player.getInventory();
    inventory.setItem(0, new core.Item(I.COINS, 10));
    if (full) fill(inventory);
    const sent = [], sendMessage = f.player.sendMessage.bind(f.player);
    f.player.sendMessage = (text, ...rest) => { sent.push(String(text)); return sendMessage(text, ...rest); };
    f.player.setLocation(new core.Location(3299, 3205));
    const lines = await talk(f, 2873, new core.Location(3299, 3204));
    lines.push(...(await converse(f, [/How much/i, /sounds good/i])));
    const shown = [...lines, ...sent];
    assert.equal(inventory.getAmount(I.SILK), full ? 0 : 1, `full=${full}: ${JSON.stringify(shown)}`);
    assert.equal(inventory.getAmount(I.COINS), full ? 10 : 7, `full=${full}: charged once or not at all`);
    if (full) {
      assert.ok(!shown.some((line) => /You buy some silk/.test(line ?? "")), `no success box before the refusal: ${JSON.stringify(shown)}`);
      assert.ok(sent.some((line) => /inventory space/i.test(line)), `the refusal: ${JSON.stringify(sent)}`);
    }
  }
});

test("after Throne of Miscellania the Flower Girl's royal variant sells mixed flowers for 15 coins and refuses under 15", async (t) => {
  // Transcript:Flower Girl, "standard-dialogue-after-throne-of-miscellania" (conditions aH3NJK/cbWfzH, receive U8t13z).
  const I = core.ItemIdentifiers;
  const throne = require("../plugins/quests/QuestRuntime").questNamed("Throne of Miscellania");
  for (const coins of [15, 14]) {
    const f = fixture(t), inventory = f.player.getInventory();
    throne.setStage(f.player, 100);
    inventory.setItem(0, new core.Item(I.COINS, coins));
    f.player.setLocation(new core.Location(2501, 3858));
    const lines = await talk(f, core.NpcIdentifiers.FLOWER_GIRL, new core.Location(2502, 3858));
    if (coins >= 15) lines.push(...(await converse(f, [/Yes, please/i])));
    assert.ok(lines.some((line) => /Your Royal Highness/.test(line ?? "")), JSON.stringify(lines));
    assert.equal(inventory.getAmount(I.MIXED_FLOWERS), coins >= 15 ? 1 : 0, `${coins} coins: ${JSON.stringify(lines)}`);
    assert.equal(inventory.getAmount(I.COINS), coins >= 15 ? 0 : coins);
    if (coins < 15) assert.ok(lines.some((line) => /don't have enough money/.test(line ?? "")), JSON.stringify(lines));
  }
});

test("Aggie's fine for an insult is gone as she first answers, in her own talk and in three quests' copies", async (t) => {
  // rsprox 232/03198 (world 367): "Oh, you like to call a witch names do you?" and the 20 coins at tick 1754, the box at 1759.
  const I = core.ItemIdentifiers;
  const { questNamed } = require("../plugins/quests/QuestRuntime");
  const INSULT = "You mad old witch, you can't help me.", NAMES = "Oh, you like to call a witch names do you?";
  const CAREFUL = "You should be careful about insulting a witch. You never know what shape you could wake up in.";
  const box = (lost) => `Aggie waves her hands about, and you seem to ${lost}.`;
  // [coins, pots of flour, coins after, pots after, the box, or null where she only warns]
  const rows = [
    [101, 1, 81, 1, box("be 20 coins poorer")], [100, 0, 95, 0, box("be five coins poorer")], [21, 0, 16, 0, box("be five coins poorer")],
    [20, 1, 20, 0, box("have a pot of flour less")], [0, 2, 0, 1, box("have a pot of flour less")], [20, 0, 20, 0, null],
  ];
  for (const [quest, stage] of [[null, 0], ["Prince Ali Rescue", 20], ["Land of the Goblins", 34], ["One Small Favour", 20]]) {
    for (const [coins, flour, coinsAfter, flourAfter, fine] of rows) {
      const f = fixture(t), inventory = f.player.getInventory(), name = `${quest ?? "no quest"}, ${coins} coins, ${flour} flour`;
      if (quest) questNamed(quest).setStage(f.player, stage);
      if (coins) inventory.setItem(0, new core.Item(I.COINS, coins));
      for (let i = 0; i < flour; i++) inventory.setItem(1 + i, new core.Item(I.POT_OF_FLOUR, 1));
      const shown = [], sendMessage = f.player.sendMessage.bind(f.player);
      const held = () => [inventory.getAmount(I.COINS), inventory.getAmount(I.POT_OF_FLOUR)];
      f.player.sendMessage = (text, ...rest) => { shown.push([String(text), ...held()]); return sendMessage(text, ...rest); };
      f.player.setLocation(new core.Location(3086, 3258));
      await talk(f, core.NpcIdentifiers.AGGIE, new core.Location(3086, 3259));
      await choose(f, INSULT);
      for (let i = 0; i < 8 && f.player.getDialogueManager().getCurrent() && !options(f).length; i++) {
        shown.push([f.player.getDialogueManager().getCurrent().getText?.(), ...held()]);
        await resume(f);
      }
      const seen = (text) => shown.filter(([line]) => line === text).map(([, ...rest]) => rest);
      assert.deepEqual(seen(INSULT), [[coins, flour]], `${name}: nothing gone yet at the insult: ${JSON.stringify(shown)}`);
      assert.deepEqual(seen(NAMES), fine ? [[coinsAfter, flourAfter]] : [], `${name}: gone at her first reply: ${JSON.stringify(shown)}`);
      if (fine) assert.ok(seen(fine).length > 0, `${name}: "${fine}": ${JSON.stringify(shown)}`);
      else assert.deepEqual(seen(CAREFUL), [[coins, flour]], `${name}: only a warning: ${JSON.stringify(shown)}`);
      assert.deepEqual(held(), [coinsAfter, flourAfter], `${name}: charged once`);
    }
  }
});

/** Hameln with the player beside him, Sins of the Father at `stage` ("complete" for after it). */
function hameln(t, stage) {
  const f = fixture(t);
  const quest = require("../plugins/quests/QuestRuntime").questNamed("Sins of the Father");
  if (stage === "complete") quest.setStage(f.player, quest.completeStage ?? 138);
  else if (stage) quest.setStage(f.player, stage);
  f.player.setLocation(new core.Location(3736, 3315));
  return { ...f, talk: (picks) => talk(f, 9505, new core.Location(3736, 3316)).then(async (first) => [...first, ...(await converse(f, picks))]) };
}

test("Hameln hands over the Buried Alive scroll once, and points to it after that", async (t) => {
  const { BURIED_ALIVE } = core.ItemIdentifiers;
  const f = hameln(t, 0), inventory = f.player.getInventory();
  let lines = await f.talk([/What're you doing down here/, /What're you doing down here/]);
  assert.equal(inventory.getAmount(BURIED_ALIVE), 1, JSON.stringify(lines));
  assert.ok(lines.some((line) => /hands you an old piece of parchment/.test(line)), JSON.stringify(lines));
  assert.ok(lines.some((line) => /in that parchment that I gave you/.test(line)), JSON.stringify(lines));

  const full = hameln(t, 0);
  for (let slot = 0; slot < 28; slot++) full.player.getInventory().setItem(slot, new core.Item(core.ItemIdentifiers.LOGS, 1));
  lines = await full.talk([/What're you doing down here/]);
  assert.equal(full.player.getInventory().getAmount(BURIED_ALIVE), 0);
  assert.ok(!lines.some((line) => /give it a read/.test(line)), JSON.stringify(lines));
});

test("Hameln's later talks are the ones for after the quest starts and after it ends", async (t) => {
  const { BURIED_ALIVE } = core.ItemIdentifiers;
  const during = hameln(t, 40);
  let lines = await during.talk([/like locals/, /sanctuary/]);
  assert.ok(lines.some((line) => /latest victim of the Sleeper Plague/.test(line)), JSON.stringify(lines));
  assert.equal(during.player.getInventory().getAmount(BURIED_ALIVE), 1, JSON.stringify(lines));

  const later = hameln(t, "complete");
  lines = await later.talk([/like locals/, /sanctuary/]);
  assert.ok(lines.some((line) => /parchment I gave you earlier/.test(line)), JSON.stringify(lines));
  assert.equal(later.player.getInventory().getAmount(BURIED_ALIVE), 0);
});

test("\"You don't look like locals.\" in his quest talk runs on to the sanctuary and the scroll", async (t) => {
  const { BURIED_ALIVE, LOGS } = core.ItemIdentifiers;
  const quest = require("../plugins/quests/QuestRuntime").questNamed("Sins of the Father");
  const sanctuary = async (f, picks) => {
    const lines = await f.talk(picks);
    assert.ok(lines.some((line) => /tattooed guy outside/.test(line)), JSON.stringify(lines));
    assert.ok(options(f).includes("Tell me more about the sanctuary."), JSON.stringify(options(f)));
    await choose(f, "Tell me more about the sanctuary.");
    let box = null;
    for (let i = 0; i < 10 && f.player.getDialogueManager().getCurrent(); i++) {
      const page = f.player.getDialogueManager().getCurrent();
      if (/old piece of parchment/.test(page.getText?.())) box = page.getItemId?.();
      lines.push(page.getText?.());
      await resume(f);
    }
    return { lines, box };
  };

  // Before and after asking how he fell ill (the recorded order), and at the last stage the quest talks with him.
  for (const [stage, picks] of [[2, [/like locals/]], [6, [/like locals/]], [10, [/like locals/]], [2, [/fell ill/, /like locals/]]]) {
    const f = hameln(t, stage), inventory = f.player.getInventory();
    const { lines, box } = await sanctuary(f, picks);
    assert.equal(box, BURIED_ALIVE, JSON.stringify(lines));
    assert.equal(inventory.getAmount(BURIED_ALIVE), 1, JSON.stringify(lines));
    // Asking how he fell ill is what takes the quest to 6.
    assert.equal(quest.getStage(f.player), picks.length > 1 ? 6 : stage);
  }

  const again = hameln(t, 10);
  await sanctuary(again, [/like locals/]);
  await sanctuary(again, [/like locals/]);
  // The Wiki's talk for after the start has no check for a scroll already held.
  assert.equal(again.player.getInventory().getAmount(BURIED_ALIVE), 2);
  assert.equal(quest.getStage(again.player), 10);

  const full = hameln(t, 6);
  for (let slot = 0; slot < 28; slot++) full.player.getInventory().setItem(slot, new core.Item(LOGS, 1));
  const { lines, box } = await sanctuary(full, [/like locals/]);
  assert.equal(box, null, JSON.stringify(lines));
  assert.equal(full.player.getInventory().getAmount(BURIED_ALIVE), 0);
  assert.ok(!lines.some((line) => /give it a read/.test(line)), JSON.stringify(lines));
  assert.equal(quest.getStage(full.player), 6);
});

/** Talks to the NPC with these coins, and a full bag or not; the lines said. */
async function trade(t, npcId, picks, { coins = 0, full = false, done = false, tile = [3240, 3199] } = {}) {
  const f = fixture(t), inventory = f.player.getInventory(), at = new core.Location(...tile);
  if (done) PM.emitCustomEvent("quests:admin", { player: f.player, action: "complete-all" });
  // The minigames' first talks are behind them: a progress hat had, Captain Cain's training skipped.
  f.player.setAttribute("mage-training-arena:hat-given", true);
  f.player.setAttribute("barbarian-assault:tutorial", 11);
  f.player.setAttribute("soul-wars:finished-tutorial", 1);
  inventory.resetItems();
  if (coins) inventory.setItem(0, new core.Item(core.ItemIdentifiers.COINS, coins));
  if (full) for (let slot = 0; slot < 28; slot++) if (slot || !coins) inventory.setItem(slot, new core.Item(core.ItemIdentifiers.LOGS, 1));
  f.player.setLocation(at);
  const lines = await talk(f, npcId, new core.Location(tile[0] + 1, tile[1]));
  lines.push(...(await converse(f, picks)));
  return { f, inventory, lines };
}

test("Daga, Roy, the Rewards Guardian and the High Priest take their price and hand over the item", async (t) => {
  const I = core.ItemIdentifiers;
  for (const [name, npcId, price, item, picks] of [
    ["Daga", 5250, 100000, I.DRAGON_SCIMITAR, [/Dragon Scimitars/, /^Yes/]],
    ["Roy", 9768, 99, I.BLOODY_BRACER, [/Bloody Bracer/, /^Here you go/]],
    ["Rewards Guardian", 5984, 200, I.ARENA_BOOK, [/anything else/, /^That sounds useful/]],
    ["High Priest", 4206, 10000, I.CIRCLET_OF_WATER_UNCHARGED_, [/another circlet/, /^Here you go/]],
  ]) {
    const sale = await trade(t, npcId, picks, { coins: price + 1, done: true });
    assert.equal(sale.inventory.getAmount(item), 1, `${name}: ${JSON.stringify(sale.lines)}`);
    assert.equal(sale.inventory.getAmount(I.COINS), 1, `${name} charges ${price}, once`);
    // The Arena book's transcript has no box.
    assert.deepEqual(sale.f.boxes, name === "Rewards Guardian" ? undefined : [[item]], `${name}'s item box`);

    const full = await trade(t, npcId, picks, { coins: price + 1, full: true, done: true });
    assert.equal(full.inventory.getAmount(item), 0, `${name}, no room`);
    assert.equal(full.inventory.getAmount(I.COINS), price + 1, `${name} takes nothing without room`);

    // Roy refuses before asking for the money.
    const poor = await trade(t, npcId, name === "Roy" ? picks.slice(0, 1) : picks, { coins: price - 1, done: true });
    assert.equal(poor.inventory.getAmount(item), 0, `${name}, too few coins`);
    assert.equal(poor.inventory.getAmount(I.COINS), price - 1);
  }
});

test("Rupert asks how many helmets, sells that many and says his closing lines (rsprox 3243)", async (t) => {
  const I = core.ItemIdentifiers, PRICE = 60000, picks = [/another helmet/, /^Okay, that sounds fair/];
  const pick = async ({ f }, amount) => {
    await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (270 << 16) | 15, childIndex: amount }]);
    f.connection.processTurnPackets();
  };
  const held = ({ inventory }) => [inventory.getAmount(I.DWARVEN_HELMET), inventory.getAmount(I.COINS)];

  const sale = await trade(t, 5120, picks, { coins: PRICE * 3 + 1, done: true });
  assert.equal(sale.lines.at(-1), "Okay, that sounds fair.");
  const menu = sale.f.player.getCreationMenu();
  assert.equal(menu?.getTitle(), "Dwarven helmet: 60,000 coins each");
  assert.deepEqual(menu.getOptions(), { mode: 20, maxAmount: 3, lastAmount: 1 });
  assert.deepEqual(held(sale), [0, PRICE * 3 + 1], "nothing before the answer");
  await pick(sale, 2);
  assert.deepEqual(held(sale), [2, PRICE + 1]);
  assert.deepEqual(await readLines(sale.f), ["There you are! I hope my helmets serve you well enough, old cabbage.", "Thanks, Rupert!"]);
  await pick(sale, 1);
  assert.deepEqual(held(sale), [2, PRICE + 1], "a late second answer buys nothing");

  // The free slots cap it, as recorded; the slot paying with every coin frees counts.
  const packed = await trade(t, 5120, picks.slice(0, 1), { coins: PRICE * 15, done: true });
  for (let slot = 1; slot < 19; slot++) packed.inventory.setItem(slot, new core.Item(I.LOGS, 1));
  await converse(packed.f, picks.slice(1));
  assert.equal(packed.f.player.getCreationMenu().getOptions().maxAmount, 9);
  const exact = await trade(t, 5120, picks, { coins: PRICE, full: true, done: true });
  await pick(exact, 1);
  assert.deepEqual(held(exact), [1, 0]);

  const full = await trade(t, 5120, picks, { coins: PRICE + 1, full: true, done: true });
  assert.ok(!full.f.player.getCreationMenu());
  assert.deepEqual(held(full), [0, PRICE + 1]);

  // Coins gone, or the menu walked away from, before the answer.
  const spent = await trade(t, 5120, picks, { coins: PRICE, done: true });
  spent.inventory.deleteNumber(I.COINS, 1);
  await pick(spent, 1);
  assert.deepEqual(held(spent), [0, PRICE - 1]);
  assert.ok(!spent.f.player.getDialogueManager().isActive());
  const left = await trade(t, 5120, picks, { coins: PRICE, done: true });
  left.f.player.closeInterruptibleInterfaces();
  await pick(left, 1);
  assert.deepEqual(held(left), [0, PRICE]);
  assert.ok(!left.f.player.getDialogueManager().isActive());

  const poor = await trade(t, 5120, picks.slice(0, 1), { coins: PRICE - 1, done: true });
  assert.match(poor.lines.join(" "), /I don't think I can afford that/);
});

test("Daga is only asked for a dragon scimitar after Monkey Madness I", async (t) => {
  const f = fixture(t);
  f.player.setLocation(new core.Location(3240, 3199));
  await talk(f, 5250, new core.Location(3241, 3199));
  assert.ok(options(f).length > 1);
  assert.ok(!options(f).some((text) => /Dragon Scimitars/.test(text)), JSON.stringify(options(f)));
});

test("the Shield master and Commander Connad give their book to whoever has none", async (t) => {
  const I = core.ItemIdentifiers;
  for (const [npcId, item, pick, refusal] of [
    [7511, I.LEATHER_SHIELDS_FLYER, /^May I have a resource flyer/, /already have a flyer/],
    [1656, I.QUEEN_HELP_BOOK, /Queen Help/i, /already have one/],
  ]) {
    const { f, inventory, lines } = await trade(t, npcId, [pick], { done: true });
    assert.equal(inventory.getAmount(item), 1, JSON.stringify(lines));
    f.player.getDialogueManager().reset();
    const again = [...(await talk(f, npcId, new core.Location(3241, 3199))), ...(await converse(f, [pick]))];
    assert.equal(inventory.getAmount(item), 1);
    assert.match(again.join(" "), refusal);
  }
});

test("a shipyard worker gives tea only to someone in the right boots or hat", (t) => {
  const { answerCondition, onAction } = require("../plugins/npcs/DialogueHandouts.plugin.js")._test;
  const I = core.ItemIdentifiers, playing = { page: "Shipyard Worker (Shipyard)", variant: "standard-dialogue" };
  const { player } = fixture(t), ask = (stepId) => answerCondition({ player, playing, stepId, text: "" });
  assert.deepEqual(["EDNaWZ", "rc4KdU", "9lHYJ-", "FN2l-O"].map(ask), [true, false, true, false]);
  player.getEquipment().setItem(core.Equipment.FEET_SLOT, new core.Item(I.CARPENTERS_BOOTS, 1));
  assert.deepEqual(["EDNaWZ", "rc4KdU", "9lHYJ-", "FN2l-O"].map(ask), [false, true, true, false]);
  player.getEquipment().setItem(core.Equipment.HEAD_SLOT, new core.Item(I.HARD_HAT, 1));
  assert.deepEqual(["9lHYJ-", "FN2l-O"].map(ask), [false, true]);
  const event = { player, playing, kind: "message", step: { type: "message", id: "v-518e" } };
  onAction(event);
  assert.deepEqual(event.box, { items: [I.CUP_OF_TEA_2] });
  assert.equal(player.getInventory().getAmount(I.CUP_OF_TEA_2), 1);
});

test("Tegdak and Kamen sell, and refuse a full bag or too few coins", async (t) => {
  const I = core.ItemIdentifiers;
  for (const [name, npcId, price, items, picks, box] of [
    ["Tegdak", 5182, 1000, [I.ANCIENT_MACE], [/lost the ancient goblin mace/, /^Okay/], [I.ANCIENT_MACE]],
    ["Kamen", 4553, 75, [I.MEAT_PIE, I.BREAD, I.STEW], [/^Okay then/, /^Okay then/], [I.STEW, I.MEAT_PIE]],
  ]) {
    const held = ({ inventory }) => items.map((id) => inventory.getAmount(id));
    const sale = await trade(t, npcId, picks, { coins: price + 1, done: true });
    assert.deepEqual(held(sale), items.map(() => 1), `${name}: ${JSON.stringify(sale.lines)}`);
    assert.equal(sale.inventory.getAmount(I.COINS), 1, `${name} charges ${price}, once`);
    assert.deepEqual(sale.f.boxes, [box], `${name}'s item box`);

    const full = await trade(t, npcId, picks, { coins: price + 1, full: true, done: true });
    assert.deepEqual(held(full), items.map(() => 0), `${name}, no room`);
    assert.equal(full.inventory.getAmount(I.COINS), price + 1);
    assert.match(full.lines.join(" "), /room in your inventory|free up some inventory space/);

    const poor = await trade(t, npcId, picks, { coins: price - 1, done: true });
    assert.deepEqual(held(poor), items.map(() => 0), `${name}, too few coins`);
    assert.equal(poor.inventory.getAmount(I.COINS), price - 1);
  }
});

test("Golrie replaces his book and pebble, and only offers what is not carried", async (t) => {
  const I = core.ItemIdentifiers, { questNamed } = require("../plugins/quests/QuestRuntime");
  for (const [item, pick] of [
    [I.CADARN_LINEAGE, /anything interesting/],
    [I.GLARIALS_PEBBLE, /lost that pebble/],
  ]) {
    const { f, inventory, lines } = await trade(t, core.NpcIdentifiers.GOLRIE, [pick], { done: true });
    assert.equal(inventory.getAmount(item), 1, JSON.stringify(lines));
    assert.deepEqual(f.boxes, [[item]]);
    f.player.getDialogueManager().reset();
    await talk(f, core.NpcIdentifiers.GOLRIE, new core.Location(3241, 3199));
    assert.ok(options(f).length, "his menu");
    assert.ok(!options(f).some((text) => pick.test(text)), JSON.stringify(options(f)));

    // The Path of Glouphrie's own page has the same two options, from its start to its end.
    for (const stage of [2, 6, 14, 18, 40]) {
      f.player.getDialogueManager().reset();
      questNamed("The Path of Glouphrie").setStage(f.player, stage);
      inventory.resetItems();
      f.boxes = [];
      const during = [...(await talk(f, core.NpcIdentifiers.GOLRIE, new core.Location(3241, 3199))), ...(await converse(f, [pick]))];
      assert.equal(inventory.getAmount(item), 1, `stage ${stage}: ${JSON.stringify(during)}`);
      assert.deepEqual(f.boxes, [[item]], `stage ${stage}`);
      assert.ok(!options(f).some((text) => pick.test(text)), `stage ${stage}: ${JSON.stringify(options(f))}`);
    }
  }
});

test("Ned adds a free rope after The Fremennik Isles, when there is room", async (t) => {
  const I = core.ItemIdentifiers, picks = [/would like some rope/, /^Okay, please sell/];
  const sale = await trade(t, 4280, picks, { coins: 16, done: true });
  assert.equal(sale.inventory.getAmount(I.ROPE), 2, JSON.stringify(sale.lines));
  assert.equal(sale.inventory.getAmount(I.COINS), 1);
  assert.match(sale.lines.join(" "), /a free sample/);

  // The last 15 coins' slot takes the bought rope.
  const full = await trade(t, 4280, picks, { coins: 15, full: true, done: true });
  assert.equal(full.inventory.getAmount(I.ROPE), 1, JSON.stringify(full.lines));
  assert.doesNotMatch(full.lines.join(" "), /a free sample/);
});

test("Zaff makes Bryophyta's staff for its essence and 50,000 coins", async (t) => {
  const I = core.ItemIdentifiers, { ZAFF } = core.NpcIdentifiers;
  for (const [coins, made] of [[50001, 1], [49999, 0]]) {
    const { f, inventory } = await trade(t, ZAFF, [], { coins, done: true });
    inventory.setItem(1, new core.Item(I.BRYOPHYTAS_ESSENCE, 1));
    f.player.getDialogueManager().reset();
    await talk(f, ZAFF, new core.Location(3241, 3199));
    const lines = await converse(f, [/make me a staff/, /^Yes, please/]);
    assert.equal(inventory.getAmount(I.BRYOPHYTAS_STAFF_UNCHARGED_), made, JSON.stringify(lines));
    assert.equal(inventory.getAmount(I.BRYOPHYTAS_ESSENCE), 1 - made);
    assert.equal(inventory.getAmount(I.COINS), made ? 1 : coins);
    if (!made) assert.match(lines.join(" "), /I don't have enough coins/);
    // Shown as he first looks at it, then both taken, then the staff (Wiki transcript's boxes).
    assert.deepEqual(f.boxes, [[I.BRYOPHYTAS_ESSENCE], ...(made ? [[I.BRYOPHYTAS_ESSENCE, I.COINS], [I.BRYOPHYTAS_STAFF_UNCHARGED_]] : [])]);
  }
  // What Lies Below takes over his talk once the player is sent to him (stage 80), not before.
  const quest = require("../plugins/quests/QuestRuntime").questNamed("What Lies Below");
  for (const [stage, offered] of [[10, true], [70, true], [80, false], [120, false]]) {
    const { f, inventory } = await trade(t, ZAFF, []);
    quest.setStage(f.player, stage);
    inventory.setItem(1, new core.Item(I.BRYOPHYTAS_ESSENCE, 1));
    f.player.getDialogueManager().reset();
    await talk(f, ZAFF, new core.Location(3241, 3199));
    assert.equal(options(f).some((text) => /make me a staff/.test(text)), offered, `stage ${stage}: ${JSON.stringify(options(f))}`);
  }
});

test("Zaff's other talk stays within reach, with the ring and the battlestaffs only for those who earned them", async (t) => {
  const I = core.ItemIdentifiers, { ZAFF } = core.NpcIdentifiers;
  const { f, inventory } = await trade(t, ZAFF, []);
  assert.ok(options(f).length > 1);
  assert.ok(!options(f).some((text) => /another ring|extra stock/.test(text)), JSON.stringify(options(f)));
  inventory.setItem(1, new core.Item(I.BRYOPHYTAS_ESSENCE, 1));
  f.player.getDialogueManager().reset();
  await talk(f, ZAFF, new core.Location(3241, 3199));
  await converse(f, [/something else/]);
  assert.ok(options(f).some((text) => /^Yes, please!/.test(text)), JSON.stringify(options(f)));
  const done = await trade(t, ZAFF, [], { done: true });
  assert.ok(options(done.f).some((text) => /another ring/.test(text)), JSON.stringify(options(done.f)));
});

test("Lost books come back: Ranulph, Snowflake, Advisor Ghrim, Nomad and Junior Jim", async (t) => {
  const I = core.ItemIdentifiers;
  for (const [name, npcId, item, picks, again, tile] of [
    ["Ranulph", 14576, I.SACRAMENTS_OF_ENT_FOLK, [/another notebook/], false],
    ["Snowflake", 8433, I.WEISS_FIRE_NOTES, [/another copy of that book/], false],
    ["Advisor Ghrim", core.NpcIdentifiers.ADVISOR_GHRIM, I.GHRIMS_BOOK, [/manage the kingdom/], false],
    ["Nomad", 10555, I.SOUL_WARS_GUIDE, [/more about Soul Wars/, /Could I have the book/], false, [2211, 2857]],
    ["Junior Jim", core.NpcIdentifiers.JUNIOR_JIM, I.CAPTAINS_LOG_2, [/More options/, /another captain's log/], true],
  ]) {
    const { f, inventory, lines } = await trade(t, npcId, picks, { done: true, tile });
    assert.equal(inventory.getAmount(item), 1, `${name}: ${JSON.stringify(lines)} ${JSON.stringify(options(f))}`);
    if (!again) continue;
    f.player.getDialogueManager().reset();
    await talk(f, npcId, new core.Location(3241, 3199));
    await converse(f, [...picks, /^I'm sure/]);
    assert.equal(inventory.getAmount(item), 2, name);
  }
});

test("Advisor Ghrim's book drops to the ground with a full pack", async (t) => {
  const I = core.ItemIdentifiers, { ADVISOR_GHRIM } = core.NpcIdentifiers;
  const { f, inventory, lines } = await trade(t, ADVISOR_GHRIM, [/manage the kingdom/], { done: true, full: true });
  assert.match(lines.join(" "), /copy of my book/);
  assert.equal(inventory.getAmount(I.GHRIMS_BOOK), 0);
  const { ItemOnGroundManager } = core;
  const dropped = ItemOnGroundManager.ownedBy(f.player.getUsername()).find((item) => item.getItem().getId() === I.GHRIMS_BOOK);
  assert.ok(dropped, "on the ground");
  ItemOnGroundManager.deregister(dropped);
});
