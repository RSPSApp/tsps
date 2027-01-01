// Run after `yarn build`: node --test tests/stealing-artefacts-khaled.test.cjs
// Captain Khaled's own dialogue data (Transcript:Captain Khaled) through native clicks: who gets a task, the talk while
// one is held, and the hand-in. The rules of the run itself are in stealing-artefacts.test.cjs.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, after } = require("node:test");
require("./helpers/isolated-plugin-runtime.cjs")("stealing-artefacts");
if (process.platform === "win32") process.env.TSPS_WORLD_ADMIN_SOCKET = "\\\\.\\pipe\\khaled-" + process.pid;
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

const KHALED = 6971;
/** The form of him that has the Task option. */
const KHALED_WITH_TASK = 6972;
const COINS = 995;
const TASK = "stealing-artefacts:task";
const FIRST_MENU = ["What's your story?", "Looking for any help?", "I'll be on my way."];
let core, next = 9700;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(1767, 3750);
  core.RegionManager.loadMapFiles(1847, 3755);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, { base, current = base, id = KHALED }) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++); player.setUsername("khaled" + next); player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(1846, 3755, 0)); player.needsPlacement = false;
  player.getSkillManager().setMaxLevel(core.Skill.THIEVING, base);
  player.getSkillManager().setCurrentLevel(core.Skill.THIEVING, current);
  const connection = new ClientConnection(channel); connection.player = player;
  const npc = PM.spawnNpc({ id, x: 1847, y: 3755, z: 0, wanderRadius: 0 }, "KhaledTest");
  const sender = player.getPacketSender(), manager = player.getDialogueManager(), said = [], messages = [];
  const sendMessage = sender.sendMessage.bind(sender);
  sender.sendMessage = (message) => { messages.push(message); return sendMessage(message); };
  t.after(() => {
    manager.reset(); player.setRegistered(false); core.TaskManager.cancelTasks(player);
    core.World.getRemoveNPCQueue().push(npc);
  });
  player.setHitpoints(10);
  const send = async (packet) => {
    await connection.dispatch([packet]);
    for (let i = 0; i < 2; i++) { core.TaskManager.process(); connection.processTurnPackets(); }
  };
  /** Continues to the next menu (its options), or null once the talk is over. */
  async function menu() {
    for (let i = 0; i < 40; i++) {
      const pending = core.MultiChatboxPrompt.getPending(player);
      if (pending) return pending.options;
      if (!manager.isActive()) return null;
      const text = manager.getCurrent()?.getText?.()?.replace(/<br>/g, " ");
      if (text && said.at(-1) !== text) said.push(text);
      const group = sender.getChatboxGroupId();
      await send({ type: "dialogue_continue", widgetId: (group << 16) | (group === 229 ? 4 : 5), childIndex: -1 });
    }
    return assert.fail(`still talking: ${said.slice(-4).join(" | ")}`);
  }
  async function talk(clickType = 1) {
    assert.equal(PM.emitNpcInteraction({ player, npc, npcId: id, clickType, handled: false }), true);
    return menu();
  }
  async function choose(option) {
    const options = await menu();
    assert.ok(options?.includes(option), `${option} in ${JSON.stringify(options)}`);
    await send({ type: "dialogue_continue", widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: options.indexOf(option) + 1 });
    return menu();
  }
  function open() {
    assert.ok(PM.emitNpcInteraction({ player, npc, npcId: id, clickType: 1, handled: false }));
  }
  return { player, npc, connection, open, menu, send, inv: player.getInventory(), said, messages, talk, choose, task: () => player.getAttribute(TASK) };
}

test("a task needs 49 Thieving, the player's own level: a boost doesn't help and a drain doesn't hurt", async (t) => {
  for (const [base, current] of [[1, 1], [48, 48], [48, 53]]) {
    const f = actor(t, { base, current });
    assert.deepEqual(await f.talk(), FIRST_MENU);
    assert.equal(await f.choose("Looking for any help?"), null, `${base} (${current}): refused`);
    assert.match(f.said.at(-1), /^Sorry, you'll need to improve your Thieving skills/);
    assert.deepEqual(f.messages, ["You need a Thieving level of 49 to assist Captain Khaled."]);
    assert.equal(f.task() ?? null, null);
  }
  for (const [base, current] of [[49, 49], [49, 40], [99, 99]]) {
    const f = actor(t, { base, current });
    await f.talk();
    assert.deepEqual(await f.choose("Looking for any help?"), ["I have what it takes.", "I'm not sure I have the time right now."]);
    assert.equal(await f.choose("I have what it takes."), null, "the task line ends the talk");
    assert.match(f.said.at(-1), /^You need to recover an artefact for me\. It can be found in the [a-z-]+ house\.$/);
    assert.ok(f.task()?.house);
    assert.deepEqual(f.messages, []);
  }
});

test("turning the job down gives no task; his story comes back to the first menu", async (t) => {
  const f = actor(t, { base: 49 });
  await f.talk();
  assert.deepEqual(await f.choose("What's your story?"), FIRST_MENU);
  await f.choose("Looking for any help?");
  assert.equal(await f.choose("I'm not sure I have the time right now."), null);
  assert.equal(f.said.at(-1), "Perhaps some other time.");
  await f.talk();
  assert.equal(await f.choose("I'll be on my way."), null);
  assert.equal(f.task() ?? null, null);
});

test("a whole run: the task, the reminder, the drawer at a drained level, the hand-in, then the next task", async (t) => {
  const I = core.ItemIdentifiers;
  const f = actor(t, { base: 49, current: 40, id: KHALED_WITH_TASK });
  await f.talk(3); // Task
  await f.choose("Looking for any help?");
  await f.choose("I have what it takes.");
  const given = f.said.at(-1), house = f.task().house;

  assert.deepEqual(await f.talk(), ["What am I supposed to be doing?", "I'll get to it right away, boss."]);
  await f.choose("What am I supposed to be doing?");
  assert.equal(f.said.at(-2), given, "the same house");
  assert.equal(f.task().house, house);

  const { HOUSES } = require("../plugins/minigames/StealingArtefacts.plugin")._test;
  f.inv.add(new core.Item(I.LOCKPICK, 1), true);
  const drawer = new core.GameObject(HOUSES.find((entry) => entry.name === house).drawer, new core.Location(1767, 3750, 0), 10, 0, null);
  PM.emitObjectInteraction({ player: f.player, object: drawer, objectId: drawer.getId(), clickType: 1, location: { x: 1767, y: 3750, z: 0 }, handled: false });
  const artefacts = [I.STOLEN_PENDANT, I.STOLEN_GARNET_RING, I.STOLEN_CIRCLET, I.STOLEN_FAMILY_HEIRLOOM, I.STOLEN_JEWELRY_BOX];
  const held = () => artefacts.reduce((sum, id) => sum + f.inv.getAmount(id), 0);
  assert.equal(held(), 1, f.messages.join(" | "));

  assert.equal(await f.talk(), null);
  assert.match(f.said.at(-1), /^This is exactly what our friends overseas were looking for/);
  assert.equal(held(), 0);
  const coins = f.inv.getAmount(COINS);
  assert.ok(coins >= 500 && coins <= 1000, `${coins} coins`);
  assert.equal(f.task() ?? null, null);
  assert.deepEqual(await f.talk(), FIRST_MENU, "ready for another");
  assert.equal(f.inv.getAmount(COINS), coins, "paid once");
});

const activity = require("../plugins/minigames/StealingArtefacts.plugin")._test;
const { TeleportHandler } = require("../dist/game/model/teleportation/TeleportHandler");
const { TeleportType } = require("../dist/game/model/teleportation/TeleportType");

function carrying(t) {
  const f = actor(t, { base: 60 });
  activity.assignTask(f.player, activity.HOUSES[0]);
  f.id = activity.giveArtefact(f.player, core.ItemIdentifiers.STOLEN_PENDANT);
  t.after(() => activity.sessions.delete(f.player));
  return f;
}

test("permission checks and a later veto leave the stolen item alone", t => {
  const f = carrying(t), to = new core.Location(3200, 3200, 0);
  assert.equal(TeleportHandler.destinationAllowed(f.player, to), true);
  assert.equal(f.inv.getAmount(f.id), 1);
  const veto = { pluginName: "test", handler(event) { event.allow = false; } };
  PM.canTeleportHooks.push(veto);
  try {
    assert.equal(TeleportHandler.destinationAllowed(f.player, to), false);
    assert.equal(f.inv.getAmount(f.id), 1);
    assert.ok(f.task());
  } finally { PM.canTeleportHooks.pop(); }
});

test("all ten teleport types lose the item without a permission check", t => {
  const types = Object.values(TeleportType).filter(x => x instanceof TeleportType);
  assert.equal(types.length, 10);
  for (const type of types) {
    const f = carrying(t), to = new core.Location(3200, 3200, 0);
    TeleportHandler.teleport(f.player, to, type, false);
    if (type !== TeleportType.NORMAL) {
      PM.emitPlayerProcess({ player: f.player });
      assert.equal(f.inv.getAmount(f.id), 0);
    }
    for (let tick = 0; tick < 12; tick++) core.TaskManager.process();
    assert.ok(f.player.getLocation().equals(to));
    assert.equal(f.inv.getAmount(f.id), 0);
    assert.equal(f.task() ?? null, null);
    assert.equal(f.inv.getAmount(COINS), 0);
    assert.equal(activity.failedOf(f.player), true);
  }
});

test("death before theft keeps the job, death after the drop still fails it", t => {
  const f = actor(t, { base: 60 });
  activity.assignTask(f.player, activity.HOUSES[0]);
  activity.onPlayerDeath(f);
  assert.equal(f.task()?.house, "North");
  const g = carrying(t);
  g.inv.deleteNumber(g.id, 1);
  activity.onPlayerDeath(g);
  assert.equal(activity.failedOf(g.player), true);
  const carried = carrying(t);
  activity.onPlayerDeath(carried);
  assert.equal(carried.inv.getAmount(carried.id), 0);
});

test("logout and disconnect forfeit the item, a called-off stop keeps it playable", async t => {
  for (const logout of [true, false]) {
    const f = carrying(t);
    if (logout) await f.player.onLogout();
    else PM.emitPlayerDisconnect({ player: f.player, username: f.player.getUsername(), source: "removed" });
    assert.equal(f.inv.getAmount(f.id), 0);
    assert.equal(activity.sessions.has(f.player), false);
    assert.equal(activity.failedOf(f.player), true);
  }
  const g = carrying(t);
  PM.emitServerShutdown({ timestamp: Date.now() });
  assert.equal(g.inv.getAmount(g.id), 1);
  await g.talk();
  assert.ok(g.inv.getAmount(COINS) >= 500);
});

async function walkUp(f, packet) {
  await f.connection.dispatch([packet]);
  for (let i = 0; i < 14; i++) {
    core.World.processCycle++;
    core.TaskManager.process();
    f.connection.processTurnPackets();
    f.player.getMovementQueue().beginCycle();
    f.player.getMovementQueue().process();
    core.TaskManager.processWalkTo(f.player.getIndex());
    f.player.resetUpdating();
  }
}

test("native Talk-to walks up to Khaled and can deliver", async t => {
  const f = carrying(t);
  f.player.setLocation(new core.Location(1844, 3755, 0));
  await walkUp(f, { type: "npc_option", index: f.npc.getIndex(), clickType: 1 });
  assert.ok(f.player.getDialogueManager().isActive());
  await f.menu();
  assert.ok(f.inv.getAmount(COINS) >= 500);
});

test("native Pick-lock at the north drawer awards once", async t => {
  const f = actor(t, { base: 60 });
  activity.assignTask(f.player, activity.HOUSES[0]);
  f.inv.addItem(1523);
  f.player.setLocation(new core.Location(1767, 3749, 0));
  const click = { type: "object_option", id: 27771, x: 1767, y: 3750, clickType: 1 };
  await walkUp(f, click);
  assert.ok(activity.carriedArtefactId(f.player), f.messages.join("|"));
  const earned = xp(f);
  await walkUp(f, click);
  assert.equal(xp(f), earned);
});

const xp = f => f.player.getSkillManager().getExperience(core.Skill.THIEVING);

test("charging an alchemist's amulet rebuilds the pack and Khaled pays exactly once", async t => {
  const f = carrying(t), original = f.inv.getItems()[0];
  const empty = core.CacheDefinitions.getObjId("amulet_of_chemistry_imbued_uncharged");
  const chemistry = core.CacheDefinitions.getObjId("amulet_of_chemistry");
  f.inv.addItem(empty);
  f.inv.addItem(chemistry);
  await f.send({ type: "inventory_use_on", slot: 2, itemId: chemistry, target: { kind: "inventory", slot: 1, itemId: empty } });
  await f.send({ type: "dialogue_amount", amount: 1 });
  assert.equal(f.inv.getItems()[1].getMetaValue("alchemists-amulet:charges"), 10);
  const pendant = f.inv.getItems()[0];
  assert.notEqual(pendant, original);
  assert.equal(pendant.getId(), f.id);
  assert.equal(pendant.getAmount(), 1);
  await f.talk();
  const coins = f.inv.getAmount(COINS), paidXp = xp(f);
  await f.talk();
  assert.ok(coins >= 500 && coins <= 1000);
  assert.equal(f.inv.getAmount(f.id), 0);
  assert.equal(f.task() ?? null, null);
  assert.equal(f.inv.getAmount(COINS), coins);
  assert.equal(xp(f), paidXp);
});

test("a mid-talk inventory rebuild needs a fresh offer", async t => {
  const f = carrying(t), before = xp(f);
  f.open();
  f.inv.setItems(f.inv.getCopiedItems());
  await f.menu();
  assert.equal(f.inv.getAmount(COINS), 0);
  assert.equal(xp(f), before);
  assert.equal(f.task().house, "North");
  assert.equal(f.inv.getAmount(f.id), 1);
  await f.talk();
  assert.ok(f.inv.getAmount(COINS) >= 500);
  assert.equal(f.inv.getAmount(f.id), 0);
});

test("a fresh offer rejects a duplicate, a bare replacement and an earlier run's clone", async t => {
  const f = carrying(t), copy = f.inv.getItems()[0].clone();
  f.inv.setItem(1, copy);
  await f.talk();
  assert.equal(f.inv.getAmount(COINS), 0);
  f.inv.deleteAtSlot(1);
  f.inv.setItem(0, new core.Item(f.id, 1));
  await f.talk();
  assert.equal(f.inv.getAmount(COINS), 0);
  f.inv.deleteAtSlot(0);
  activity.assignTask(f.player, activity.HOUSES[0]);
  activity.giveArtefact(f.player, f.id);
  f.inv.setItem(0, copy);
  await f.talk();
  assert.equal(f.inv.getAmount(COINS), 0);
});

test("Khaled checks the offered slot, item, quantity and task before paying", async t => {
  for (const change of ["swap", "replace", "remove", "different", "quantity", "task"]) {
    const f = carrying(t), before = xp(f);
    f.open();
    assert.ok(f.player.getDialogueManager().isActive());
    const slot = f.inv.getSlotForItemId(f.id);
    if (change === "swap") f.inv.swap(slot, 4);
    if (change === "replace") f.inv.setItem(slot, new core.Item(f.id, 1));
    if (change === "remove") f.inv.deleteAtSlot(slot);
    if (change === "different") f.inv.setItem(slot, new core.Item(core.ItemIdentifiers.STOLEN_CIRCLET, 1));
    if (change === "quantity") f.inv.getItems()[slot].setAmount(2);
    if (change === "task") activity.assignTask(f.player, activity.HOUSES[1]);
    const held = f.inv.getAmount(f.id);
    await f.menu();
    assert.equal(f.inv.getAmount(COINS), 0, change);
    assert.equal(f.inv.getAmount(f.id), held, change);
    assert.equal(xp(f), before);
    if (change === "swap") {
      await f.talk();
      assert.ok(f.inv.getAmount(COINS) >= 500);
    }
  }
});

test("full pack uses the freed slot once, a capped stack keeps the artefact", async t => {
  for (const coins of [2147483647, 0, 1]) {
    const f = carrying(t), before = xp(f);
    if (coins) f.inv.addItem(COINS, coins);
    for (let i = f.inv.getFreeSlots(); i > 0; i--) f.inv.addItem(1523);
    assert.equal(f.inv.getFreeSlots(), 0);
    await f.talk();
    if (coins === 2147483647) {
      assert.equal(f.inv.getAmount(f.id), 1);
      assert.equal(xp(f), before);
      assert.ok(f.task());
      continue;
    }
    const paid = f.inv.getAmount(COINS), after = xp(f);
    assert.ok(paid >= coins + 500 && paid <= coins + 1000);
    assert.ok(after > before);
    assert.equal(f.inv.getAmount(f.id), 0);
    await f.talk();
    assert.equal(xp(f), after);
    assert.equal(f.inv.getAmount(COINS), paid);
  }
});

test("invalid houses cannot trap the player in the reminder", async t => {
  const f = actor(t, { base: 60 });
  f.player.setAttribute(TASK, { house: "unknown" });
  assert.deepEqual(await f.talk(), FIRST_MENU);
});

test("a blocked or dead player cannot take the drawer reward", t => {
  for (const dead of [true, false]) {
    const f = actor(t, { base: 60 }), before = xp(f);
    activity.assignTask(f.player, activity.HOUSES[0]);
    f.inv.addItem(1523);
    if (dead) f.player.setHitpoints(0);
    else f.player.getMovementQueue().setBlockMovement(true);
    activity.pickLock({ player: f.player, objectId: 27771 });
    assert.equal(activity.carriedArtefactId(f.player), 0);
    assert.equal(xp(f), before);
  }
});

const choice = index => ({ type: "dialogue_continue", widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: index });
const chat = (162 << 16) | 568;

test("batched replies cannot answer Khaled's unseen menu, and a second Continue passes his next line", async t => {
  const f = actor(t, { base: 60 });
  activity.assignTask(f.player, activity.HOUSES[0]);
  f.open();
  const sender = f.player.getPacketSender();
  const nextLine = () => ({ type: "dialogue_continue", widgetId: (sender.getChatboxGroupId() << 16) | 5, childIndex: -1 });
  async function batch(...packets) {
    await f.connection.dispatch(packets);
    for (let i = 0; i < 4; i++) f.connection.processTurnPackets();
  }
  await batch(nextLine(), choice(1));
  assert.ok(core.MultiChatboxPrompt.getPending(f.player));
  await f.send(choice(1));
  await f.send(nextLine());
  assert.match(f.player.getDialogueManager().getCurrent().getText(), /recover an artefact/);
  await batch(nextLine(), nextLine());
  assert.equal(f.player.getDialogueManager().getCurrent(), undefined, "Watch yourself... is passed as well, and ends the talk");
  assert.equal(await f.menu(), null);
});

test("remounting group 219 cannot resume Khaled or close the replacement", async t => {
  const f = actor(t, { base: 60 }), sender = f.player.getPacketSender();
  await f.talk();
  sender.sendSubInterface(chat, 219, 0);
  const replacement = sender.getSubInterfaceAt(chat);
  await f.send(choice(2));
  assert.ok(replacement);
  assert.equal(sender.getSubInterfaceAt(chat), replacement);
  assert.equal(f.player.getDialogueManager().isActive(), false);
  assert.equal(core.MultiChatboxPrompt.getPending(f.player), null);
});

test("an occupied Inventory tab leaves Khaled usable", async t => {
  const f = actor(t, { base: 60 });
  f.inv.addItem(1523);
  await f.talk();
  await f.send({ type: "widget_action", groupId: 161, childId: 62, widgetId: (161 << 16) | 62,
    buttonNum: 1, opId: 1, slot: -1, itemId: -1 });
  PM.emitPlayerProcess(f);
  assert.equal(f.inv.getItems()[0].getId(), 1523);
  assert.deepEqual(await f.choose("Looking for any help?"), ["I have what it takes.", "I'm not sure I have the time right now."]);
});

test("instant and held prompts take their own answer and retire the handover", async t => {
  for (const instant of [true, false]) for (const amount of [true, false]) {
    const f = carrying(t), p = f.player, sender = p.getPacketSender(), replies = [];
    f.open();
    const group = sender.getChatboxGroupId(), action = { execute: value => replies.push(value) };
    if (amount) {
      p.setEnteredAmountAction(action);
      sender.sendEnterAmountPrompt("How many?");
    } else {
      p.setEnteredSyntaxAction(action);
      sender.sendEnterInputPrompt("Who?");
    }
    if (!instant) PM.emitPlayerProcess(f);
    await f.send(amount ? { type: "dialogue_amount", amount: 7 } : { type: "dialogue_input", value: "abc" });
    assert.deepEqual(replies, [amount ? 7 : "abc"]);
    await f.send({ type: "dialogue_continue", widgetId: (group << 16) | 5, childIndex: -1 });
    assert.equal(f.inv.getAmount(f.id), 1);
    assert.equal(f.inv.getAmount(COINS), 0);
    await f.talk();
    assert.ok(f.inv.getAmount(COINS) >= 500);
  }
});

test("busy, movement holds, transient bot modals and shutdown retire only the old talk", async t => {
  for (const cause of ["busy", "packed", "blocked", "bot", "stop", "moved"]) {
    const f = carrying(t), p = f.player, sender = p.getPacketSender();
    if (cause === "bot") p.setPlayerBot(true);
    f.open();
    const group = sender.getChatboxGroupId();
    if (cause === "busy") sender.sendVarbit(12393, 1);
    if (cause === "packed") {
      const { baseVar, startBit } = core.CacheDefinitions.getVarbit(12393);
      assert.equal(baseVar, 3077);
      sender.sendConfig(baseVar, sender.getVarp(baseVar) | (1 << startBit));
    }
    if (cause === "blocked") p.getMovementQueue().setBlockMovement(true).setBlockMovement(false);
    if (cause === "bot") { sender.sendInterface(392); p.setInterfaceId(-1); }
    if (cause === "stop") PM.emitServerShutdown({ timestamp: Date.now() });
    if (cause === "moved") p.moveTo(new core.Location(3200, 3200, 0));
    await f.send({ type: "dialogue_continue", widgetId: (group << 16) | 5, childIndex: -1 });
    assert.equal(f.inv.getAmount(f.id), 1, cause);
    assert.equal(f.inv.getAmount(COINS), 0, cause);
    assert.equal(p.getDialogueManager().isActive(), false, cause);
    if (cause === "busy" || cause === "packed") assert.equal(sender.getVarbit(12393), 1);
    if (cause === "stop") {
      await f.talk();
      assert.ok(f.inv.getAmount(COINS) >= 500);
    }
  }
});

function queueRemoval(t, player) {
  const queue = core.World.getRemovePlayerQueue();
  queue.push(player);
  t.after(() => {
    const index = queue.indexOf(player);
    if (index >= 0) queue.splice(index, 1);
  });
  assert.equal(player.isLeavingWorld(), true);
}

test("a queued logout prevents a native drawer click from spending the assignment", async t => {
  const f = actor(t, { base: 60 }), before = xp(f);
  activity.assignTask(f.player, activity.HOUSES[0]);
  f.inv.addItem(1523);
  f.player.setLocation(new core.Location(1767, 3749, 0));
  queueRemoval(t, f.player);
  await walkUp(f, { type: "object_option", id: 27771, x: 1767, y: 3750, clickType: 1 });
  assert.equal(xp(f), before);
  assert.equal(activity.carriedArtefactId(f.player), 0);
  await f.player.onLogout();
  assert.equal(f.task().house, activity.HOUSES[0].name);
});

test("Khaled cannot pay on queued replies after removal becomes due", async t => {
  const f = carrying(t), before = xp(f);
  f.open();
  assert.ok(f.player.getDialogueManager().isActive());
  queueRemoval(t, f.player);
  await f.menu();
  assert.equal(f.inv.getAmount(COINS), 0);
  assert.equal(xp(f), before);
  assert.equal(f.inv.getAmount(f.id), 1);
  await f.player.onLogout();
  assert.equal(f.inv.getAmount(f.id), 0);
  assert.equal(activity.failedOf(f.player), true);
});

test("a late Task click cannot consume Khaled's failure line on logout", async t => {
  const f = actor(t, { base: 60, id: KHALED_WITH_TASK });
  activity.assignTask(f.player, activity.HOUSES[0]);
  activity.endRun(f.player);
  assert.equal(activity.failedOf(f.player), true);
  queueRemoval(t, f.player);
  await walkUp(f, { type: "npc_option", index: f.npc.getIndex(), clickType: 3 });
  assert.equal(activity.failedOf(f.player), true);
  assert.equal(f.player.getDialogueManager().isActive(), false);
});
