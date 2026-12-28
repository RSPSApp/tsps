// Run after `yarn build`: node --test tests/monkey-madness-minder-cage.test.cjs
// Monkey Madness I (#4101): the Monkey Minder's capture. The conversation comes first; the player is placed in the zoo pen
// when the player continues past the Minder's last line (the transcript's final line, "I must be imagining things ...").
// The capture transcript (chapter-3-getting-captured-by-the-monkey-minder) has no action step, so the placement hangs on that
// line. Real plugin set, real player in monkey form at stage 8 (chapter 3), real NPC; the dialogue is continued with
// dialogue_continue packets and an abandoned capture is closed with an interface_close packet, as the client sends them.
// The tiles and the fade are from rsprox capture local 1003132.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const core = PM.getCoreApi();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { Location } = require("../dist/game/model/Location");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const runtime = require("../plugins/quests/QuestRuntime");

const ZOO_PEN = new Location(2604, 3281, 0);
const ZOO_OUTSIDE = new Location(2612, 3284, 0);
const STAGE_CHAPTERS = 8;
const FIRST_LINE = "Why do you monkeys keep trying to escape? Good thing I've caught you before you got away, you little scoundrel.";
const CAGE_LINE = "Let's put you back in your cage where you belong...";
const LAST_LINE = "I must be imagining things ... monkeys can't talk.";
const CAGE_DIARY_TASK = "have-a-zookeeper-put-you-in-ardougne-zoo-s-monke";
const diaryTasks = [];
const hookErrors = [];
const originalConsoleError = console.error;
let hunterShutdown;
let index = 19000;

before(async () => {
  console.error = (...args) => {
    if (String(args[0]).includes("hook failed")) hookErrors.push(String(args[0]));
    originalConsoleError(...args);
  };
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  const previousDisableBots = process.env.DISABLE_PLAYER_BOTS;
  try {
    process.env.DISABLE_PLAYER_BOTS = "1";
    PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  } finally {
    if (previousDisableBots === undefined) delete process.env.DISABLE_PLAYER_BOTS;
    else process.env.DISABLE_PLAYER_BOTS = previousDisableBots;
  }
  core.ObjectDefinition.init();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(ZOO_OUTSIDE.getX(), ZOO_OUTSIDE.getY());
  // Hunter's Ceto line hook reads its startup-owned core on every dialogue line.
  // Run the actual registered lifecycle pair; unrelated HTTP/world startup is unnecessary.
  const starts = PM.serverStartupHooks.filter(hook => hook.pluginName === "Hunter" && hook.handlerName === "bound start");
  const stops = PM.serverShutdownHooks.filter(hook => hook.pluginName === "Hunter");
  assert.equal(starts.length, 1, "Hunter has one registered startup hook");
  assert.equal(stops.length, 1, "Hunter has one registered shutdown hook");
  hunterShutdown = stops[0].handler;
  starts[0].handler({ timestamp: Date.now() });
  // Records the cage diary task each time the quest emits it (the quest calls PluginManager.emitCustomEvent at call time).
  const emit = PM.emitCustomEvent.bind(PM);
  PM.emitCustomEvent = (name, payload) => {
    if (name === "diary:task" && payload?.task) diaryTasks.push(payload.task);
    return emit(name, payload);
  };
});

after(() => {
  try {
    hunterShutdown?.({ timestamp: Date.now() });
  } finally {
    console.error = originalConsoleError;
  }
  assert.deepEqual(hookErrors, [], "the native dialogue path has no plugin hook errors");
});

/** Lets a faded trip run its course. */
function ticks(count) {
  for (let i = 0; i < count; i++) core.TaskManager.process();
}

/** A player in monkey form at stage 8, outside the zoo pen, with a recording of the lines the dialogue shows. */
function minderPlayer() {
  diaryTasks.length = 0;
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel), ZOO_OUTSIDE.clone());
  p.setIndex(index++);
  p.setUsername(`minder${index}`);
  p.setRegistered(true);
  p.setNeedsPlacement(false);
  p.setAttribute("bot-skip-persistence", true);
  const quest = runtime.getRegisteredQuests().find((q) => q.key === "monkey_madness_i");
  quest.setStage(p, STAGE_CHAPTERS);
  p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(core.ItemIdentifiers.KARAMJAN_MONKEY_GREEGREE, 1));
  const connection = new ClientConnection(channel);
  connection.player = p;
  const lines = [];
  const sender = p.getPacketSender();
  const original = sender.sendString.bind(sender);
  sender.sendString = (...args) => { lines.push(String(args[0])); return original(...args); };
  const send = async (packet) => { await connection.dispatch([packet]); connection.processTurnPackets(); };
  /** Continues the open transcript one line at a time (a menu, if any, takes its first option). */
  async function continueOnce() {
    const prompt = MultiChatboxPrompt.getPending(p);
    if (prompt) {
      await send({ type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: 1 });
    } else {
      await send({ type: "dialogue_continue", widgetId: (p.getPacketSender().getChatboxGroupId() << 16) | 5, childIndex: -1 });
    }
  }
  return { p, lines, continueOnce, send, quest };
}

/** The Minder, placed next to the player in the zoo, as a clicked NPC. */
function minder(p) {
  const npc = PM.spawnNpc({ id: core.NpcIdentifiers.MONKEY_MINDER, x: p.getLocation().getX() + 1, y: p.getLocation().getY(), z: 0, ownerOnly: true, owner: p }, "minder-test");
  assert.ok(npc, "the Monkey Minder spawned");
  return npc;
}

test("the Minder's conversation plays before the player is placed in the zoo pen", async (t) => {
  const { p, lines, continueOnce } = minderPlayer();
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p.getIndex()); });
  const npc = minder(p);
  t.after(() => npc.setRegistered?.(false));
  assert.equal(p.getLocation().getX(), ZOO_OUTSIDE.getX(), "starts outside the pen");
  PM.emitNpcInteraction({ player: p, npc, npcId: npc.getId(), action: "Talk-to", clickType: 1, handled: false });
  assert.ok(!p.getLocation().equals(ZOO_PEN), "not in the pen while his first line is up");
  for (let i = 0; i < 40 && !lines.includes(LAST_LINE); i++) {
    assert.ok(!p.getLocation().equals(ZOO_PEN), `not in the pen while the conversation runs (after ${lines.length} lines)`);
    await continueOnce();
  }
  assert.ok(lines.includes(FIRST_LINE), `his first line is spoken: ${lines.slice(0, 4).join(" | ")}`);
  assert.ok(lines.includes(CAGE_LINE), "the cage threat is spoken before the placement");
  assert.ok(lines.includes(LAST_LINE), "his last line is spoken");
  assert.ok(!p.getLocation().equals(ZOO_PEN), "not in the pen while his last line is up (the move comes on continue)");
  await continueOnce();
  ticks(8);
  assert.ok(p.getLocation().equals(ZOO_PEN), `placed in the zoo pen after his last line: at ${p.getLocation().getX()},${p.getLocation().getY()}`);
  assert.equal(p.getAttribute("quest.monkey_madness_i.monkey-captured"), true, "the capture flag is set, as before");
  assert.equal(p.getAttribute("quest.monkey_madness_i.minder-cage-from"), null, "the pending placement is cleared");
  assert.equal(runtime.getRegisteredQuests().find((q) => q.key === "monkey_madness_i").getStage(p), STAGE_CHAPTERS, "the stage is unchanged");
  assert.equal(diaryTasks.filter((task) => task === CAGE_DIARY_TASK).length, 1, "the cage diary task fires exactly once");
});

test("a capture abandoned before the last line leaves no placement, and talking to the Minder again captures normally", async (t) => {
  const { p, lines, continueOnce, send } = minderPlayer();
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p.getIndex()); });
  const npc = minder(p);
  t.after(() => npc.setRegistered?.(false));
  PM.emitNpcInteraction({ player: p, npc, npcId: npc.getId(), action: "Talk-to", clickType: 1, handled: false });
  for (let i = 0; i < 40 && !lines.includes(CAGE_LINE); i++) await continueOnce();
  assert.ok(lines.includes(CAGE_LINE), "the conversation reached the cage threat");
  // The client closes the chatbox (interface_close) before the Minder's last line.
  await send({ type: "interface_close" });
  assert.ok(!lines.includes(LAST_LINE), "the last line was never shown");
  assert.ok(!p.getLocation().equals(ZOO_PEN), "not placed in the pen after an abandoned capture");
  assert.notEqual(p.getAttribute("quest.monkey_madness_i.monkey-captured"), true, "the capture flag is not set by an abandoned capture");
  // The stored origin is inert until the next Minder talk, which clears it before any capture starts (see the next check).
  assert.equal(diaryTasks.filter((task) => task === CAGE_DIARY_TASK).length, 0, "no cage diary task for an abandoned capture");

  lines.length = 0;
  PM.emitNpcInteraction({ player: p, npc, npcId: npc.getId(), action: "Talk-to", clickType: 1, handled: false });
  assert.ok(p.getDialogueManager().isActive(), "talking again starts the capture transcript");
  for (let i = 0; i < 40 && !lines.includes(LAST_LINE); i++) await continueOnce();
  assert.ok(lines.includes(LAST_LINE), "the capture conversation runs again from the start");
  assert.ok(!p.getLocation().equals(ZOO_PEN), "not yet in the pen before the last line is continued past");
  await continueOnce();
  ticks(8);
  assert.ok(p.getLocation().equals(ZOO_PEN), "placed in the pen after the retried capture's last line");
  assert.equal(p.getAttribute("quest.monkey_madness_i.monkey-captured"), true, "the retried capture sets the flag");
  assert.equal(diaryTasks.filter((task) => task === CAGE_DIARY_TASK).length, 1, "the cage diary task fires once, for the retried capture");
});

/** Talks to the Minder until his talk ends or `last` is on screen and continued past. */
async function talkThrough({ p, lines, continueOnce }, npc, last) {
  lines.length = 0;
  PM.emitNpcInteraction({ player: p, npc, npcId: npc.getId(), action: "Talk-to", clickType: 1, handled: false });
  for (let i = 0; i < 40 && p.getDialogueManager().isActive() && !lines.includes(last); i++) await continueOnce();
  if (lines.includes(last)) await continueOnce();
  ticks(12);
}

test("a player who left the pen without the Minder is caught again, and he lets a human out", async (t) => {
  const f = minderPlayer();
  const { p, lines } = f;
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p.getIndex()); });
  p.setAttribute("quest.monkey_madness_i.monkey-captured", true); // teleported out before
  const npc = minder(p);
  t.after(() => npc.setRegistered?.(false));
  for (const visit of ["after leaving earlier", "after a teleport out of the pen"]) {
    await talkThrough(f, npc, LAST_LINE);
    assert.ok(p.getLocation().equals(ZOO_PEN), `caught ${visit}`);
    p.moveTo(new Location(3222, 3218, 0));
    p.moveTo(ZOO_OUTSIDE.clone());
  }
  await talkThrough(f, npc, LAST_LINE);
  p.getEquipment().resetItems();
  await talkThrough(f, npc, "Well, don't worry. We'll have you out of there shortly.");
  assert.ok(lines.some((line) => line.startsWith("Well, don't worry.")), lines.join(" | "));
  assert.ok(p.getLocation().equals(ZOO_OUTSIDE), "let out");
});

test("a stale pending placement after an abandoned capture cannot place the player in a later Minder chat", async (t) => {
  const { p, lines, continueOnce, send } = minderPlayer();
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p.getIndex()); });
  const npc = minder(p);
  t.after(() => npc.setRegistered?.(false));
  PM.emitNpcInteraction({ player: p, npc, npcId: npc.getId(), action: "Talk-to", clickType: 1, handled: false });
  for (let i = 0; i < 40 && !lines.includes(CAGE_LINE); i++) await continueOnce();
  await send({ type: "interface_close" });
  assert.ok(p.getAttribute("quest.monkey_madness_i.minder-cage-from"), "the abandoned capture leaves its origin behind (the stale state under test)");
  // A later Minder chat outside the zoo zone: the capture branch does not apply. The engine plays its own standard variant here
  // (not the greegree one, whose selection the harness cannot force); the Talk-to clears the stale origin before any line.
  p.moveTo(new core.Location(2700, 3278, 0));
  lines.length = 0;
  PM.emitNpcInteraction({ player: p, npc, npcId: npc.getId(), action: "Talk-to", clickType: 1, handled: false });
  assert.equal(p.getAttribute("quest.monkey_madness_i.minder-cage-from"), null, "the Minder talk clears the stale origin");
  for (let i = 0; i < 40 && p.getDialogueManager().isActive(); i++) await continueOnce();
  assert.ok(!p.getLocation().equals(ZOO_PEN), "the later chat does not move the player into the pen");
  // The Minder's last line in any later chat (here injected as that line event) queues no placement once the origin is cleared.
  const lineEvent = { player: p, npc, npcId: npc.getId(), text: LAST_LINE, skip: false,
    step: { type: "line", speaker: "Monkey minder", text: LAST_LINE, speaker_ids: [npc.getId()] } };
  PM.emitCustomEvent("npc-dialogue:line", lineEvent);
  assert.equal(lineEvent.after, undefined, "no placement is queued by the Minder last line");
  assert.notEqual(p.getAttribute("quest.monkey_madness_i.monkey-captured"), true, "the later chat does not set the capture flag");
  assert.equal(diaryTasks.length, 0, "no cage diary task from the later chat");
});

// #6614: Wiki Monkey (Monkey Madness I), rev15381016: it cannot be banked.
// Real containers and registered bank/deposit-box handlers, not a permission-only substitute.
const Bank = require('../dist/game/model/container/impl/Bank').Bank;
const MONKEY = 4033;
const MONKEY_BANK_TEXT = 'A magical force prevents you from banking this item!';
function monkeyBanker(t, rows = [[MONKEY, 1]]) {
  const f = minderPlayer();
  f.p.getEquipment().resetItems();
  const messages = [];
  t.mock.method(f.p, 'sendMessage', text => { messages.push(text); return f.p; });
  rows.forEach(([id, amount], slot) => f.p.getInventory().setItem(slot, new core.Item(id, amount)));
  f.p.getBank(0).open();
  assert.equal(Bank.isOpen(f.p), true);
  t.after(() => { f.p.setRegistered(false); core.TaskManager.cancelTasks(f.p); });
  return { ...f, messages };
}
const storedMonkeys = p => Array.from({ length: 10 }, (_, i) => p.getBank(i).getAmount(MONKEY)).reduce((a, b) => a + b, 0);

test('monkey bank refuses ordinary Deposit-1 and Deposit-All, with no stage entitlement', t => {
  for (const stage of [0, 8, 10]) {
    const { p, quest, messages } = monkeyBanker(t, [[MONKEY, 1], [MONKEY, 1], [core.ItemIdentifiers.LOBSTER, 1]]);
    quest.setStage(p, stage);
    Bank.deposit(p, core.ItemIdentifiers.LOBSTER, 2, 1, false);
    assert.equal(p.getBank(0).getAmount(core.ItemIdentifiers.LOBSTER), 1, 'ordinary positive actually deposits');
    Bank.deposit(p, MONKEY, 0, 1, false);
    Bank.deposit(p, MONKEY, 1, -1, false);
    assert.equal(p.getInventory().getAmount(MONKEY), 2);
    assert.equal(storedMonkeys(p), 0);
    assert.deepEqual(messages, [MONKEY_BANK_TEXT, MONKEY_BANK_TEXT]);
    messages.length = 0;
    assert.equal(PM.emitCanBankItem(p, p.getInventory().forSlot(0), { quiet: true }), false);
    assert.deepEqual(messages, [], 'quiet existing-policy checks refuse without chat spam');
  }
});

test('monkey bank mixed Deposit inventory preserves every monkey and banks other items', t => {
  const { p, messages } = monkeyBanker(t, [[MONKEY, 1], [core.ItemIdentifiers.LOBSTER, 1], [MONKEY, 1]]);
  Bank.depositItems(p, p.getInventory(), false);
  assert.equal(p.getInventory().getAmount(MONKEY), 2);
  assert.equal(storedMonkeys(p), 0);
  assert.equal(p.getBank(0).getAmount(core.ItemIdentifiers.LOBSTER), 1);
  assert.deepEqual(messages, [MONKEY_BANK_TEXT], 'one refusal for the bulk operation');
});

test('monkey bank drag and ignoreReqs cannot bank it, but ordinary items still move', t => {
  const { p } = monkeyBanker(t, [[MONKEY, 1], [core.ItemIdentifiers.LOBSTER, 1]]);
  Bank.depositDragged(p, 0, MONKEY, 0);
  p.getPacketSender().sendInterfaceRemoval();
  Bank.deposit(p, MONKEY, 0, 1, true);
  Bank.depositItems(p, p.getInventory(), true);
  assert.equal(p.getInventory().getAmount(MONKEY), 1);
  assert.equal(storedMonkeys(p), 0);
  assert.equal(p.getBank(0).getAmount(core.ItemIdentifiers.LOBSTER), 1);
});

test('monkey bank actual deposit-box single and bulk handlers refuse it without blocking other deposits', t => {
  const { p } = monkeyBanker(t, [[MONKEY, 1], [core.ItemIdentifiers.LOBSTER, 1], [MONKEY, 1]]);
  PM.emitCustomEvent('bank:open-deposit-box', { player: p });
  assert.equal(p.getInterfaceId(), Bank.DEPOSIT_BOX_INTERFACE_ID);
  const box = Bank.DEPOSIT_BOX_INTERFACE_ID;
  PM.emitInterfaceActionClick({ player: p, buttonId: (box << 16) | 24, groupId: box, childId: 24,
    action: 2, slot: 0, itemId: MONKEY, handled: false });
  PM.emitInterfaceActionClick({ player: p, buttonId: (box << 16) | 31, groupId: box, childId: 31,
    action: 1, handled: false });
  assert.equal(p.getInventory().getAmount(MONKEY), 2);
  assert.equal(storedMonkeys(p), 0);
  assert.equal(p.getBank(0).getAmount(core.ItemIdentifiers.LOBSTER), 1, 'real bulk handler reached banking');
});

test('monkey bank legacy tab/search withdrawals remain possible but cannot be deposited again', t => {
  const { p } = monkeyBanker(t, []);
  // Historical-save fixture, not a newly permitted deposit or a migration.
  p.getBank(2).add(new core.Item(MONKEY, 2), false);
  Bank.withdraw(p, MONKEY, p.getBank(2).getSlotForItemId(MONKEY), 1, 2);
  assert.equal(p.getInventory().getAmount(MONKEY), 1);
  assert.equal(storedMonkeys(p), 1);
  Bank.deposit(p, MONKEY, p.getInventory().getSlotForItemId(MONKEY), -1, false);
  assert.equal(p.getInventory().getAmount(MONKEY), 1);
  assert.equal(storedMonkeys(p), 1);
  Bank.search(p, 'monkey');
  assert.equal(p.isSearchingBank(), true);
  assert.equal(p.getBank(Bank.BANK_SEARCH_TAB_INDEX).getAmount(MONKEY), 1, 'legacy copy appears in actual search view');
  Bank.withdraw(p, MONKEY, p.getBank(Bank.BANK_SEARCH_TAB_INDEX).getSlotForItemId(MONKEY), 1, Bank.BANK_SEARCH_TAB_INDEX);
  assert.equal(p.getInventory().getAmount(MONKEY), 2);
  assert.equal(storedMonkeys(p), 0, 'virtual search view excluded from physical bank total');
  Bank.exitSearch(p, true);
  Bank.depositItems(p, p.getInventory(), false);
  assert.equal(p.getInventory().getAmount(MONKEY), 2);
  assert.equal(storedMonkeys(p), 0, 'no loss or duplication after repeat refusal');
});

test('a teleport makes the backpack monkey vanish; other items stay (#6614)', t => {
  const { p } = minderPlayer();
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p.getIndex()); });
  p.getInventory().setItem(0, new core.Item(MONKEY, 1));
  p.getInventory().setItem(1, new core.Item(core.ItemIdentifiers.LOBSTER, 1));
  core.TeleportHandler.teleport(p, new Location(3222, 3218, 0), core.TeleportType.NORMAL, false);
  assert.equal(p.getInventory().getAmount(MONKEY), 1, 'still carried while the cast plays');
  for (let i = 0; i < 10; i++) core.TaskManager.process();
  assert.ok(p.getLocation().equals(new Location(3222, 3218, 0)), 'the teleport landed');
  assert.equal(p.getInventory().getAmount(MONKEY), 0);
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.LOBSTER), 1);
});
