// yarn build && node --test --test-concurrency=1 tests/broken-drop-repairs.test.cjs
/**
 * Broken drops repaired into the usable item (#8340 and its class), against each item's Wiki page:
 * - Belle's folly (tarnished) on the Giants' Foundry polishing wheel: Sleeping Giants, 70 Smithing
 *   (boostable), 500 XP, "Repair Belle's folly?" then "You successfully repair Belle's folly.".
 * - Broken zombie helmet on an anvil with a hammer: 70 Smithing, 500 XP, eight ticks.
 * - Dragon pickaxe (broken): Nurmof repairs it for 2,500,000 coins (Transcript:Nurmof).
 * Real Player, every plugin loaded, the cache's map objects and NPCs, decoded client input.
 */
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
const { Inventory } = require("../dist/game/model/container/impl/Inventory");
const { ObjectDefinition } = require("../dist/game/definition/ObjectDefinition");
const WorldDefinition = require("../dist/game/definition/WorldDefinition");
const Runtime = require("../plugins/quests/QuestRuntime");

/** The Giants' Foundry room (map square 52,179), Varrock's west anvils and the Dwarven Mine. */
const FOUNDRY = { minX: 3328, maxX: 3391, minY: 11456, maxY: 11519 };
const VARROCK = { minX: 3180, maxX: 3195, minY: 3415, maxY: 3430 };
const SLEEPING_GIANTS_COMPLETE = 13;

let core, I;
const errors = [];
const oldError = console.error;
console.error = (...args) => { errors.push(args.map(String)); oldError(...args); };

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3362, 11484);
  core.RegionManager.loadMapFiles(3188, 3426);
  core.RegionManager.loadMapFiles(2998, 9844);
  PM.emitServerStartup({});
});
after(() => {
  try { PM.emitServerShutdown({}); }
  finally { console.error = oldError; assert.deepEqual(errors, [], "no runtime hook errors"); }
});

const ticks = (count) => { for (let i = 0; i < count; i++) core.World.process(); };
const smithingXp = (f) => f.player.getSkillManager().getExperience(core.Skill.SMITHING);
const current = (f) => f.player.getDialogueManager().getCurrent();

let next = 12400;
function actor(t, { smithing = 70, boost = 0, sleepingGiants = true } = {}) {
  const saved = WorldDefinition.isMembersWorld;
  WorldDefinition.isMembersWorld = () => true;
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  const username = `repairs${next++}`;
  player.setUsername(username);
  player.setLongUsername(core.Misc.stringToLongBigInt(username));
  player.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(player), true);
  const messages = [];
  const send = player.sendMessage;
  player.sendMessage = function (text) { messages.push(text); return send.call(this, text); };
  t.after(() => {
    WorldDefinition.isMembersWorld = saved;
    try {
      player.closeInterruptibleInterfaces();
      PM.emitPlayerLogout({ player, username: player.getUsername() });
    } finally {
      core.TaskManager.cancelTasks(player);
      core.TaskManager.cancelTasks(player.getIndex());
      if (player.isRegistered()) core.World.getPlayers().remove(player);
    }
    assert.deepEqual(errors, []);
  });
  player.getSkillManager().setMaxLevel(core.Skill.SMITHING, smithing).setCurrentLevel(core.Skill.SMITHING, smithing + boost);
  const quest = Runtime.getRegisteredQuests().findLast((q) => q.key === "sleeping_giants");
  assert.ok(quest, "Sleeping Giants is registered");
  quest.setStage(player, sleepingGiants ? SLEEPING_GIANTS_COMPLETE : 5);
  assert.equal(quest.isComplete(player), sleepingGiants);
  const connection = new ClientConnection(channel);
  connection.player = player;
  player.getSession().setPlayer(player);
  player.getSession().setTurnPacketProcessor(() => connection.processTurnPackets());
  return { player, connection, messages, inv: player.getInventory() };
}

/** Every map object in `box` (level 0) whose cache gameval or name matches. */
function objectsIn(box, test) {
  const found = [];
  for (let x = box.minX; x <= box.maxX; x++) for (let y = box.minY; y <= box.maxY; y++) {
    for (const object of core.MapObjects.getObjectsAt(new core.Location(x, y, 0), null)) {
      const gameval = core.CacheDefinitions.getLocNames().get(object.getId()) ?? "";
      const name = ObjectDefinition.forId(object.getId())?.getName?.() ?? "";
      if (test(gameval, name)) found.push({ object, id: object.getId(), x, y, type: object.getType(), face: object.getFace(), gameval, name });
    }
  }
  return found;
}

function only(box, test, label) {
  const rows = objectsIn(box, test);
  assert.ok(rows.length >= 1, `the map holds ${label}`);
  return rows[0];
}

const polishingWheel = () => only(FOUNDRY, (gameval) => gameval === "giants_foundry_polishing_wheel", "the polishing wheel");
const grindstone = () => only(FOUNDRY, (gameval, name) => name === "Grindstone", "the grindstone");
const anvil = () => only(VARROCK, (gameval, name) => name === "Anvil", "Varrock's anvils");

/** Places the player where the engine says the object is reached. */
function stand(player, row) {
  const definition = ObjectDefinition.forPlayer(row.id, player);
  assert.ok(definition);
  const rect = [10, 11, 22].includes(row.type);
  const footprint = row.type === 22 ? definition : ObjectDefinition.forId(row.id);
  for (let dx = -2; dx <= 6; dx++) for (let dy = -2; dy <= 6; dy++) {
    const tile = new core.Location(row.x + dx, row.y + dy, 0);
    if (core.RegionManager.blocked(tile, player.getPrivateArea())) continue;
    player.moveTo(tile);
    if (core.PathFinder.reachedObject(player, row.x, row.y, rect ? footprint.getSizeX() : 1,
      rect ? footprint.getSizeY() : 1, row.face, rect ? 10 : row.type, rect ? definition.getBlockingMask() : 0)) return definition;
  }
  assert.fail(`no reachable tile beside ${row.gameval}`);
}

/** Uses the item in `slot` on the object through a decoded item-on-object packet. */
async function useOn(f, row, slot) {
  const definition = stand(f.player, row);
  for (let tick = 0; tick < 3 && f.player.isNeedsPlacement(); tick++) ticks(1);
  assert.equal(f.player.isNeedsPlacement(), false);
  const itemId = f.inv.get(slot).getId();
  let reached = 0;
  const original = PM.emitItemOnObject;
  PM.emitItemOnObject = function (event) {
    if (event.player === f.player && event.itemId === itemId) reached++;
    return original.call(this, event);
  };
  try {
    await f.connection.dispatch([{ type: "item_on_object", widgetId: Inventory.INTERFACE_ID,
      objectId: definition.id, itemId, slot, x: row.x, y: row.y }]);
    for (let i = 0; i < 20 && !reached; i++) ticks(1);
    assert.equal(reached, 1, "the decoded use reaches the object consumers once");
  } finally { PM.emitItemOnObject = original; }
}

/** Continues the open chatbox, or picks menu option `choice` (1-based). */
async function resume(f, choice) {
  const group = f.player.getPacketSender().getChatboxGroupId();
  const widgetId = choice == null ? (group << 16) | ([231, 217].includes(group) ? 5 : 0) : core.OptionDialogue.OPTIONS_WIDGET_ID;
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId, childIndex: choice ?? -1 }]);
  ticks(1);
}

function prompt(f) {
  const entry = current(f);
  assert.ok(entry instanceof core.OptionDialogue, "a Yes/No question is open");
  return { title: entry.getTitle(), options: entry.getOptions() };
}

function itemBox(f) {
  const entry = current(f);
  assert.ok(entry instanceof core.ItemStatementDialogue, "an item box is open");
  return { itemId: entry.getItemId(), text: entry.getText() };
}

function inspect(f, slot) {
  const item = f.inv.get(slot);
  const event = { player: f.player, interfaceId: Inventory.INTERFACE_ID, item, itemId: item.getId(), slot, clickType: 1, option: "Inspect", handled: false };
  PM.emitItemAction(event);
  assert.equal(event.handled, true, "Inspect is handled");
  return itemBox(f);
}

// --- Belle's folly (tarnished) at the polishing wheel (#8340) ----------------------------------

test("the cache names Belle's folly's ids and the foundry's polishing wheel", () => {
  assert.equal(I.BELLES_FOLLY_TARNISHED_, 31245);
  assert.equal(I.BELLES_FOLLY, 31248);
  assert.equal(core.CacheDefinitions.getLocId("giants_foundry_polishing_wheel"), 44621);
  assert.ok(core.CacheDefinitions.getItem(31245).inventoryActions.includes("Inspect"));
  const wheel = polishingWheel();
  assert.equal(wheel.name, "Polishing wheel");
});

for (const [label, smithing, boost] of [["70 Smithing", 70, 0], ["a boost from 68 to 70", 68, 2]]) {
  test(`Belle's folly (tarnished) on the polishing wheel becomes Belle's folly with 500 XP (${label})`, async (t) => {
    const f = actor(t, { smithing, boost });
    f.inv.setItem(5, new core.Item(I.BELLES_FOLLY_TARNISHED_, 1));
    for (let slot = 0; slot < 28; slot++) if (slot !== 5) f.inv.setItem(slot, new core.Item(I.COWHIDE, 1));
    const before = smithingXp(f);
    await useOn(f, polishingWheel(), 5);
    assert.deepEqual(prompt(f), { title: "Repair Belle's folly?", options: ["Yes.", "No."] });
    assert.equal(f.inv.get(5).getId(), I.BELLES_FOLLY_TARNISHED_, "nothing changes before Yes");
    await resume(f, 1);
    assert.equal(f.inv.get(5)?.getId(), I.BELLES_FOLLY, "the full pack's same slot holds the repaired blade");
    assert.equal(f.inv.getAmount(I.BELLES_FOLLY_TARNISHED_), 0);
    assert.equal(smithingXp(f) - before, 500);
    assert.deepEqual(itemBox(f), { itemId: I.BELLES_FOLLY, text: "You successfully repair Belle's folly." });
    ticks(10);
    assert.equal(f.inv.getAmount(I.BELLES_FOLLY), 1, "repaired exactly once");
    assert.equal(smithingXp(f) - before, 500);
  });
}

test("No leaves Belle's folly tarnished, and a later Yes on the same question does nothing", async (t) => {
  const f = actor(t);
  f.inv.setItem(0, new core.Item(I.BELLES_FOLLY_TARNISHED_, 1));
  const before = smithingXp(f);
  await useOn(f, polishingWheel(), 0);
  const entry = current(f);
  await resume(f, 2);
  entry.execute?.(1);
  ticks(2);
  assert.equal(f.inv.get(0).getId(), I.BELLES_FOLLY_TARNISHED_);
  assert.equal(smithingXp(f), before);
});

test("below 70 Smithing the polishing wheel refuses and the blade stays tarnished", async (t) => {
  const f = actor(t, { smithing: 69 });
  f.inv.setItem(0, new core.Item(I.BELLES_FOLLY_TARNISHED_, 1));
  const before = smithingXp(f);
  await useOn(f, polishingWheel(), 0);
  assert.equal(current(f)?.getText?.(), "You need a Smithing level of 70 to repair this item.");
  assert.equal(f.inv.get(0).getId(), I.BELLES_FOLLY_TARNISHED_);
  assert.equal(smithingXp(f), before);
});

test("before Sleeping Giants is complete the polishing wheel doesn't repair the blade", async (t) => {
  const f = actor(t, { sleepingGiants: false });
  f.inv.setItem(0, new core.Item(I.BELLES_FOLLY_TARNISHED_, 1));
  await useOn(f, polishingWheel(), 0);
  assert.equal(current(f) instanceof core.OptionDialogue, false, "no repair question");
  ticks(10);
  assert.equal(f.inv.get(0).getId(), I.BELLES_FOLLY_TARNISHED_);
});

test("the foundry's other machines and an anvil don't repair Belle's folly", async (t) => {
  for (const row of [grindstone(), anvil()]) {
    const f = actor(t);
    f.inv.setItem(0, new core.Item(I.BELLES_FOLLY_TARNISHED_, 1));
    f.inv.setItem(1, new core.Item(I.HAMMER, 1));
    await useOn(f, row, 0);
    assert.equal(current(f) instanceof core.OptionDialogue, false, `no repair question at ${row.name}`);
    ticks(10);
    assert.equal(f.inv.get(0).getId(), I.BELLES_FOLLY_TARNISHED_, row.name);
  }
});

for (const [smithing, text] of [
  [69, "The blade isn't in a great state, but it should be possible to repair it. However, you unfortunately don't feel you have the skills needed to do so yourself. To repair the sword, you'll need 70 Smithing."],
  [70, "The blade isn't in a great state, but it should be possible to repair it. You think you have the skills needed to do so yourself. You'll need to use the polishing wheel in the Giants' Foundry."],
]) {
  test(`Inspect on Belle's folly (tarnished) at ${smithing} Smithing gives the transcript's box`, (t) => {
    const f = actor(t, { smithing, sleepingGiants: false });
    f.inv.setItem(0, new core.Item(I.BELLES_FOLLY_TARNISHED_, 1));
    assert.deepEqual(inspect(f, 0), { itemId: I.BELLES_FOLLY_TARNISHED_, text });
    assert.equal(f.inv.get(0).getId(), I.BELLES_FOLLY_TARNISHED_);
  });
}

// --- Broken zombie helmet at an anvil ----------------------------------------------------------

test("a broken zombie helmet on an anvil becomes a zombie helmet after eight ticks, with 500 XP", async (t) => {
  const f = actor(t);
  f.inv.setItem(0, new core.Item(I.HAMMER, 1));
  f.inv.setItem(3, new core.Item(I.BROKEN_ZOMBIE_HELMET, 1));
  const before = smithingXp(f);
  await useOn(f, anvil(), 3);
  assert.deepEqual(prompt(f), { title: "Repair your zombie helmet?", options: ["Yes.", "No."] });
  await resume(f, 1);
  // The work starts the tick after Yes (its +0), so its +8 is the ninth tick after the answer.
  ticks(8);
  assert.equal(f.inv.get(3).getId(), I.BROKEN_ZOMBIE_HELMET, "still broken before the work's eighth tick");
  ticks(1);
  assert.equal(f.inv.get(3)?.getId(), I.ZOMBIE_HELMET);
  assert.equal(smithingXp(f) - before, 500);
  assert.deepEqual(itemBox(f), { itemId: I.ZOMBIE_HELMET, text: "You successfully repair your zombie helmet." });
});

test("without a hammer the anvil asks for one and the helmet stays broken", async (t) => {
  const f = actor(t);
  f.inv.setItem(0, new core.Item(I.BROKEN_ZOMBIE_HELMET, 1));
  await useOn(f, anvil(), 0);
  assert.equal(current(f)?.getText?.(), "You'll need a hammer if you wish to repair your zombie helmet.");
  ticks(10);
  assert.equal(f.inv.get(0).getId(), I.BROKEN_ZOMBIE_HELMET);
});

for (const [smithing, text] of [
  [69, "The helmet isn't in a great state, but it should be possible to repair it. However, you unfortunately don't feel you have the skills needed to do so yourself. To repair the helmet, you'll need 70 Smithing"],
  [70, "The helmet isn't in a great state, but it should be possible to repair it. You reckon you have the skills needed to do so yourself. You'll just need a hammer and an anvil."],
]) {
  test(`Inspect on a broken zombie helmet at ${smithing} Smithing gives the transcript's box`, (t) => {
    const f = actor(t, { smithing });
    f.inv.setItem(0, new core.Item(I.BROKEN_ZOMBIE_HELMET, 1));
    assert.deepEqual(inspect(f, 0), { itemId: I.BROKEN_ZOMBIE_HELMET, text });
  });
}

test("the zombie axe still repairs at the anvil (the shared recipe code)", async (t) => {
  const f = actor(t);
  f.inv.setItem(0, new core.Item(I.HAMMER, 1));
  f.inv.setItem(1, new core.Item(I.BROKEN_ZOMBIE_AXE, 1));
  await useOn(f, anvil(), 1);
  assert.equal(prompt(f).title, "Repair your zombie axe?");
  await resume(f, 1);
  ticks(9);
  assert.equal(f.inv.get(1)?.getId(), I.ZOMBIE_AXE);
});

// --- Dragon pickaxe (broken) and Nurmof --------------------------------------------------------

function nurmof(f, t) {
  const id = core.NpcIdentifiers.NURMOF;
  const spawn = require("../data/definitions/npc-spawns.json").find((row) => row.id === id);
  assert.ok(spawn, "Nurmof's world placement");
  const npc = PM.spawnNpc({ id, x: spawn.x, y: spawn.y, z: spawn.level ?? 0, wanderRadius: 0 });
  assert.ok(npc);
  t.after(() => { if (npc.isRegistered()) core.World.getRemoveNPCQueue().push(npc); ticks(1); });
  ticks(1);
  const at = npc.getLocation();
  let reached = false;
  for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
    const tile = new core.Location(at.getX() + dx, at.getY() + dy, at.getZ());
    if (core.RegionManager.blocked(tile, null)) continue;
    f.player.moveTo(tile);
    if (core.PathFinder.reachedEntity(f.player, npc)) { reached = true; break; }
  }
  assert.equal(reached, true, "a tile beside Nurmof");
  ticks(3);
  return npc;
}

/** Talks to the NPC through a decoded NPC option and plays the conversation, answering `script`. */
async function talk(f, npc, script = []) {
  const op = npc.getCurrentDefinition(f.player).getActions().indexOf("Talk-to") + 1;
  assert.ok(op > 0);
  await f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: op }]);
  for (let i = 0; i < 20 && !f.player.getDialogueManager().isActive(); i++) ticks(1);
  assert.ok(f.player.getDialogueManager().isActive(), "the conversation starts");
  const answers = [...script], lines = [], boxes = [];
  for (let step = 0; step < 80; step++) {
    const pending = core.MultiChatboxPrompt.getPending(f.player);
    if (pending) {
      const index = pending.options.indexOf(answers.shift());
      assert.ok(index >= 0, `scripted option among ${pending.options.join(" | ")}`);
      await resume(f, index + 1);
      continue;
    }
    const entry = current(f);
    if (!entry) break;
    if (entry instanceof core.ActionDialogue) { ticks(1); continue; }
    lines.push(entry.getText?.());
    if (entry instanceof core.ItemStatementDialogue) boxes.push({ itemId: entry.getItemId(), text: entry.getText() });
    else if (entry instanceof core.StatementDialogue) boxes.push({ text: entry.getText() });
    await resume(f);
  }
  return { lines, boxes };
}

const HANDED = "Nurmof hands you the repaired dragon pickaxe.";

for (const route of [["Yes, let's do it."], ["That's rather expensive...", "Okay then, let's do it."]]) {
  test(`Nurmof repairs the broken dragon pickaxe for 2,500,000 coins (${route.join(" / ")})`, async (t) => {
    const f = actor(t);
    f.inv.setItem(2, new core.Item(I.COINS, 2600000));
    f.inv.setItem(7, new core.Item(I.DRAGON_PICKAXE_BROKEN_, 1));
    const npc = nurmof(f, t);
    const { lines, boxes } = await talk(f, npc, route);
    assert.equal(lines[0], "Hi Nurmof, I found this earlier...");
    assert.deepEqual(boxes, [
      { text: "Nurmof goes into a nearby hidden room, and from within, you hear the sound of a hammer striking metal." },
      { text: "..he did say it would take a little while." },
      { itemId: I.DRAGON_PICKAXE, text: HANDED },
    ]);
    assert.equal(lines.at(-1), "Thank you very much. I'll take good care of it.");
    assert.equal(f.inv.get(7)?.getId(), I.DRAGON_PICKAXE, "the pickaxe is repaired in its slot");
    assert.equal(f.inv.getAmount(I.DRAGON_PICKAXE_BROKEN_), 0);
    assert.equal(f.inv.getAmount(I.COINS), 100000);
  });
}

test("short of 2,500,000 coins Nurmof's repair keeps the pickaxe broken and the coins", async (t) => {
  const f = actor(t);
  f.inv.setItem(0, new core.Item(I.COINS, 2499999));
  f.inv.setItem(1, new core.Item(I.DRAGON_PICKAXE_BROKEN_, 1));
  const npc = nurmof(f, t);
  const { lines } = await talk(f, npc, ["Yes, let's do it."]);
  assert.ok(lines.includes("Oh, I actually don't have enough coins on me! I'll come back with more."));
  assert.equal(lines.includes(HANDED), false);
  assert.equal(f.inv.get(1).getId(), I.DRAGON_PICKAXE_BROKEN_);
  assert.equal(f.inv.getAmount(I.COINS), 2499999);
});

test("\"I'll think about it.\" leaves the pickaxe broken", async (t) => {
  const f = actor(t);
  f.inv.setItem(0, new core.Item(I.COINS, 2500000));
  f.inv.setItem(1, new core.Item(I.DRAGON_PICKAXE_BROKEN_, 1));
  const npc = nurmof(f, t);
  const { lines } = await talk(f, npc, ["That's rather expensive...", "I'll think about it."]);
  assert.equal(lines.at(-1), "I'll be here!");
  assert.equal(f.inv.get(1).getId(), I.DRAGON_PICKAXE_BROKEN_);
  assert.equal(f.inv.getAmount(I.COINS), 2500000);
});

test("without the broken pickaxe Nurmof keeps his shop greeting", async (t) => {
  const f = actor(t);
  f.inv.setItem(0, new core.Item(I.COINS, 2500000));
  const npc = nurmof(f, t);
  const { lines } = await talk(f, npc, ["No, thank you."]);
  assert.equal(lines[0], "Greetings and welcome to my pickaxe shop. Do you want to buy my premium quality pickaxes?");
  assert.equal(f.inv.getAmount(I.COINS), 2500000);
});
