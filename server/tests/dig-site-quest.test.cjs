// Run after `yarn build`: node --test tests/dig-site-quest.test.cjs
//
// The Dig Site (issue 6215) through the real Talk-to, dialogue continues and menu picks: exam
// scoring, the certificates and trowel, which student teaches what, Terry and the finale, and the
// move off the older stage layout. Real plugins and Player; no client ran.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
require("./helpers/dig-site-suite.cjs");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const EXAMINER = 3636;
const GREEN = 3632;
const ORANGE = 3633;
const PURPLE = 3634;
const TERRY = 3639;
const WORKMAN = 3628;
const EXAM_ANSWERS = [
  ["The study of the earth, its contents and history.", "All that have passed the appropriate Earth Sciences exam.",
    "Gloves and boots to be worn at all times; proper tools must be used."],
  ["Samples taken in rough form; kept only in sealed containers.", "Finds must be carefully handled, and gloves worn.",
    "Always handle with care; strike cleanly on its cleaving point."],
  ["Samples cleaned, and carried only in specimen jars.", "Brush carefully and slowly using short strokes.",
    "Handle bones very carefully and keep them away from other samples."],
];

let core;
let index = 7660;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const quest = () => QuestRuntime.getRegisteredQuests().find((entry) => entry.key === "the_dig_site");

function actor(t, stage) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(index++);
  player.setUsername(`digquest${index}`);
  player.setRegistered(true);
  player.needsPlacement = false;
  player.setLocation(new core.Location(3364, 3341, 0));
  const connection = new ClientConnection(channel);
  connection.player = player;
  const messages = [];
  const send = player.sendMessage.bind(player);
  player.sendMessage = (text, ...rest) => { messages.push(String(text)); return send(text, ...rest); };
  PM.emitPlayerLogin({ player, username: player.getUsername() });
  if (stage !== undefined) quest().setStage(player, stage);
  t.after(() => {
    player.closeInterruptibleInterfaces();
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
  });
  return { player, connection, messages, said: [] };
}

async function resume(f, choice) {
  const group = f.player.getPacketSender().getChatboxGroupId();
  const widgetId = choice == null ? (group << 16) | ([231, 217].includes(group) ? 5 : 0) : core.OptionDialogue.OPTIONS_WIDGET_ID;
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId, childIndex: choice ?? -1 }]);
  f.connection.processTurnPackets();
}

const menu = (f) => core.MultiChatboxPrompt.getPending(f.player)?.options ??
  (f.player.getDialogueManager().getCurrent() instanceof core.OptionDialogue
    ? f.player.getDialogueManager().getCurrent().getOptions() : null);

/**
 * Continues the open chat, taking the first of `picks` each menu offers, until it ends or a menu
 * offers none of them. Returns that menu, and records every line in `f.said`.
 */
async function play(f, picks = []) {
  const wanted = [...picks];
  for (let i = 0; i < 80; i++) {
    const options = menu(f);
    if (options) {
      const at = options.findIndex((option) => wanted.includes(option));
      if (at < 0) return options;
      wanted.splice(wanted.indexOf(options[at]), 1);
      await resume(f, at + 1);
      continue;
    }
    const current = f.player.getDialogueManager().getCurrent();
    if (!current) return null;
    const text = current.getText?.();
    if (text) f.said.push(String(text).replace(/<br>/g, " "));
    await resume(f);
  }
  throw new Error("the dialogue never ended");
}

async function talk(f, npcId, picks) {
  f.player.closeInterruptibleInterfaces();
  const npc = core.NPC.create(npcId, f.player.getLocation().clone());
  f.said.length = 0;
  PM.emitNpcInteraction({ player: f.player, npc, npcId, action: "Talk-to", clickType: 1, handled: false });
  return play(f, picks);
}

const said = (f, pattern) => f.said.some((line) => pattern.test(line.replace(/\s+/g, " ")));
const count = (f, itemId) => f.player.getInventory().getAmount(itemId);

async function useOnNpc(f, itemId, npcId, picks) {
  f.player.closeInterruptibleInterfaces();
  f.said.length = 0;
  const npc = core.NPC.create(npcId, f.player.getLocation().clone());
  const slot = f.player.getInventory().getSlotForItemId(itemId);
  PM.emitItemOnNpc({ player: f.player, target: npc, definition: npc.getCurrentDefinition(f.player), npcId, targetIndex: 0, item: f.player.getInventory().forSlot(slot),
    itemId, slot, interfaceId: 149, handled: false });
  return play(f, picks);
}

function useOnObject(f, itemId, objectId, x, y) {
  const slot = f.player.getInventory().getSlotForItemId(itemId);
  const location = { x, y, z: 0 };
  const definition = core.ObjectDefinition.forId(objectId);
  const object = { getId: () => objectId, getLocation: () => new core.Location(x, y, 0), getDefinition: () => definition };
  const event = { player: f.player, object, definition, objectId, item: f.player.getInventory().forSlot(slot), itemId,
    itemSlot: slot, interfaceType: 149, location, handled: false };
  PM.emitItemOnObject(event);
  return event.handled;
}

function clickLoc(f, id, x, y, option, object = { getId: () => id, getLocation: () => new core.Location(x, y, 0),
  getType: () => 10, getFace: () => 0, getPrivateArea: () => null }) {
  const definition = core.ObjectDefinition.forId(id);
  const clickType = definition.getInteractions().findIndex((name) => name === option) + 1;
  assert.ok(clickType > 0, `${id} has no ${option}`);
  return PM.emitObjectInteraction({ player: f.player, object, objectId: id, definition, clickType, option,
    location: { x, y, z: 0 }, sourceLocation: { x, y: y - 1, z: 0 }, handled: false });
}

function drop(f, itemId) {
  const slot = f.player.getInventory().getSlotForItemId(itemId);
  const event = { player: f.player, interfaceId: 149, item: f.player.getInventory().forSlot(slot), itemId, slot,
    dropToGround: true, handled: false };
  PM.emitItemDropPolicy(event);
  return event;
}

function mix(f, first, second) {
  const inventory = f.player.getInventory();
  const a = inventory.getSlotForItemId(first);
  const b = inventory.getSlotForItemId(second);
  PM.emitItemOnItem({ player: f.player, usedItem: inventory.forSlot(a), usedItemId: first, usedItemSlot: a,
    usedWithItem: inventory.forSlot(b), usedWithItemId: second, usedWithItemSlot: b, handled: false });
}

async function sit(f, level, answers = EXAM_ANSWERS[level - 1]) {
  const start = level === 1 ? "Yes, I certainly am." : level === 2 ? "I am ready for the next exam." : "I am ready for the last exam...";
  return talk(f, EXAMINER, [start, ...answers]);
}

test("without the students' answers the exam offers no right answer and cannot be passed", async (t) => {
  const f = actor(t, 2);
  const I = core.ItemIdentifiers;
  const firstMenu = await talk(f, EXAMINER, ["Yes, I certainly am."]);
  assert.ok(firstMenu.includes("The study of gardening, planting and fruiting vegetation."));
  assert.ok(!firstMenu.includes("The study of the earth, its contents and history."));
  await play(f, ["The study of gardening, planting and fruiting vegetation.", "Professors, students and workmen only.",
    "Rubber chickens to be worn on the head at all times."]);
  assert.ok(said(f, /none correct at all/));
  assert.equal(count(f, I.LEVEL_1_CERTIFICATE), 0);
  assert.equal(quest().getStage(f.player), 2);
});

test("three exams: right answers pass, the examiner gives certificates and the trowel", async (t) => {
  const f = actor(t, 2);
  const I = core.ItemIdentifiers;
  const N = { GREEN: I.ANIMAL_SKULL, PURPLE: I.TEDDY, ORANGE: I.SPECIAL_CUP };
  for (const [npcId, itemId] of [[GREEN, N.GREEN], [PURPLE, N.PURPLE], [ORANGE, N.ORANGE]]) {
    await talk(f, npcId);
    f.player.getInventory().adds(itemId, 1);
    await talk(f, npcId);
    assert.equal(count(f, itemId), 0, `student ${npcId} takes their own item`);
  }
  assert.equal(count(f, I.LEVEL_1_CERTIFICATE), 0, "students give answers, not certificates");
  assert.equal(quest().getStage(f.player), 2);

  // One wrong answer fails with the count.
  await sit(f, 1, ["The study of the earth, its contents and history.", "Professors, students and workmen only.",
    "Gloves and boots to be worn at all times; proper tools must be used."]);
  assert.ok(said(f, /2 questions correct/), f.said.join(" | "));
  assert.equal(quest().getStage(f.player), 2);

  await sit(f, 1);
  assert.ok(said(f, /all of the questions correct/), f.said.join(" | "));
  assert.equal(count(f, I.LEVEL_1_CERTIFICATE), 1);
  assert.equal(count(f, I.TROWEL), 1);
  assert.equal(quest().getStage(f.player), 3);

  // Level 2 answers are only offered once each student has been asked again.
  const unasked = await talk(f, EXAMINER, ["I am ready for the next exam."]);
  assert.ok(!unasked.includes(EXAM_ANSWERS[1][0]));
  for (const npcId of [GREEN, PURPLE, ORANGE]) await talk(f, npcId);
  await sit(f, 2);
  assert.equal(count(f, I.LEVEL_2_CERTIFICATE), 1);
  assert.equal(quest().getStage(f.player), 4);

  // The student in the purple skirt wants an opal for the last answer.
  await talk(f, GREEN);
  await talk(f, ORANGE);
  await talk(f, PURPLE);
  assert.ok(said(f, /opals/));
  await talk(f, PURPLE);
  assert.ok(said(f, /haven't found one/));
  f.player.getInventory().adds(I.UNCUT_OPAL, 1);
  await talk(f, PURPLE);
  assert.equal(count(f, I.UNCUT_OPAL), 0);
  await sit(f, 3);
  assert.equal(count(f, I.LEVEL_3_CERTIFICATE), 1);
  assert.equal(quest().getStage(f.player), 5);
});

test("the examiner replaces a lost trowel, and only a lost one", async (t) => {
  const I = core.ItemIdentifiers;
  for (const stage of [3, 5]) {
    const f = actor(t, stage);
    await talk(f, EXAMINER, ["I have lost my trowel."]);
    assert.equal(count(f, I.TROWEL), 1, `stage ${stage}`);
  }
  const f = actor(t, 3);
  f.player.getInventory().adds(I.TROWEL, 1);
  await talk(f, EXAMINER, ["I have lost my trowel."]);
  assert.equal(count(f, I.TROWEL), 1);
});

test("a belt buckle shown to Terry gets his line, stays, and completes the Leagues task as that line shows (rsprox 227/00090 t7651)", async (t) => {
  const f = actor(t, 0);
  const I = core.ItemIdentifiers;
  const tasks = [];
  const emit = PM.emitCustomEvent;
  PM.emitCustomEvent = (name, request, ...rest) => { if (name === "league:complete-task") tasks.push(request.id); return emit.call(PM, name, request, ...rest); };
  t.after(() => { PM.emitCustomEvent = emit; });
  f.player.getInventory().adds(I.BELT_BUCKLE, 1);
  await useOnNpc(f, I.BELT_BUCKLE, TERRY);
  assert.ok(said(f, /This is a belt buckle\. Not so unusual/));
  assert.equal(count(f, I.BELT_BUCKLE), 1);
  assert.deepEqual(tasks, ["provide-terry-a-buckle"]);
});

test("the belt buckle task waits for the player's Continue, and a dismissed chat never awards it", async (t) => {
  const I = core.ItemIdentifiers;
  const tasks = [];
  const emit = PM.emitCustomEvent;
  PM.emitCustomEvent = (name, request, ...rest) => { if (name === "league:complete-task") tasks.push(request.id); return emit.call(PM, name, request, ...rest); };
  t.after(() => { PM.emitCustomEvent = emit; });
  const start = (f) => {
    const npc = core.NPC.create(TERRY, f.player.getLocation().clone());
    const slot = f.player.getInventory().getSlotForItemId(I.BELT_BUCKLE);
    PM.emitItemOnNpc({ player: f.player, target: npc, definition: npc.getCurrentDefinition(f.player), npcId: TERRY, targetIndex: 0,
      item: f.player.getInventory().forSlot(slot), itemId: I.BELT_BUCKLE, slot, interfaceId: 149, handled: false });
  };
  const waiting = actor(t, 0);
  waiting.player.getInventory().adds(I.BELT_BUCKLE, 1);
  start(waiting);
  assert.match(waiting.player.getDialogueManager().getCurrent().getText(), /unusual item/, "the player's line first");
  assert.deepEqual(tasks, [], "not at the item use");
  await resume(waiting);
  assert.match(waiting.player.getDialogueManager().getCurrent().getText(), /belt buckle/, "Terry's line");
  assert.deepEqual(tasks, ["provide-terry-a-buckle"], "as his line shows");
  tasks.length = 0;
  const leaving = actor(t, 0);
  leaving.player.getInventory().adds(I.BELT_BUCKLE, 1);
  start(leaving);
  leaving.player.closeInterruptibleInterfaces();
  assert.deepEqual(tasks, [], "closed on the player's line");
  assert.equal(count(leaving, I.BELT_BUCKLE), 1);
});

test("Terry takes the talisman and gives the letter on his last line; closing the chat sooner keeps the talisman", async (t) => {
  const I = core.ItemIdentifiers;
  const f = actor(t, 5);
  f.player.getInventory().adds(I.ANCIENT_TALISMAN, 1);
  const npc = core.NPC.create(TERRY, f.player.getLocation().clone());
  f.messages.length = 0;
  PM.emitNpcInteraction({ player: f.player, npc, npcId: TERRY, action: "Talk-to", clickType: 1, handled: false });
  // 243/920849 t3469, 923068 t13770, 923372 t5387: talisman, letter and flag all change on the last Continue.
  assert.equal(count(f, I.ANCIENT_TALISMAN), 1, "still held while Terry is talking");
  assert.equal(count(f, I.INVITATION_LETTER), 0, "not while Terry is still talking");
  f.player.closeInterruptibleInterfaces();
  assert.equal(count(f, I.ANCIENT_TALISMAN), 1, "closing early keeps the talisman");
  assert.equal(count(f, I.INVITATION_LETTER), 0);
  assert.notEqual(f.player.getAttribute("dig-site:expert-letter"), true, "no letter flag");
  assert.deepEqual(f.messages, []);
  const shafts = require("../plugins/quests/digsite/Shafts.DigSite");
  assert.equal(shafts.answerCondition({ player: f.player, npcId: TERRY, stepId: "15z9zB" }), false, "no lost-letter answer");
  await talk(f, TERRY);
  assert.equal(count(f, I.ANCIENT_TALISMAN), 0, "shown again, Terry takes it on his last line");
  assert.equal(count(f, I.INVITATION_LETTER), 1);
  assert.equal(f.player.getAttribute("dig-site:expert-letter"), true);
  assert.deepEqual(f.messages, ["The expert hands you a letter."]);
});

test("Terry takes only what he is shown, and the finale runs from invitation to gold bars", async (t) => {
  const f = actor(t, 5);
  const I = core.ItemIdentifiers;
  const player = f.player;

  await talk(f, TERRY, ["No thanks."]);
  assert.equal(count(f, I.CHEMICAL_COMPOUND), 0);
  assert.equal(quest().getStage(player), 5, "talking alone advances nothing");

  player.getInventory().adds(I.ANCIENT_TALISMAN, 1);
  f.messages.length = 0;
  await talk(f, TERRY);
  assert.equal(count(f, I.ANCIENT_TALISMAN), 0);
  assert.equal(count(f, I.INVITATION_LETTER), 1);
  assert.deepEqual(f.messages, ["The expert hands you a letter."], "243/920849 tick 3469");
  assert.equal(quest().getStage(player), 5);

  await useOnNpc(f, I.INVITATION_LETTER, WORKMAN);
  assert.equal(count(f, I.INVITATION_LETTER), 0);
  assert.equal(quest().getStage(player), 6);

  // The powder and the liquid, named by Terry, then mixed.
  player.getInventory().adds(I.CHEMICAL_POWDER, 1);
  player.getInventory().adds(I.UNIDENTIFIED_LIQUID, 1);
  await useOnNpc(f, I.CHEMICAL_POWDER, TERRY);
  await useOnNpc(f, I.UNIDENTIFIED_LIQUID, TERRY);
  assert.equal(count(f, I.AMMONIUM_NITRATE), 1);
  assert.equal(count(f, I.NITROGLYCERIN), 1);
  player.getInventory().adds(I.GROUND_CHARCOAL, 1).adds(I.ARCENIA_ROOT, 1).adds(I.TINDERBOX, 1);
  mix(f, I.NITROGLYCERIN, I.AMMONIUM_NITRATE);
  assert.ok(f.messages.includes("You need a Herblore level of 6 to mix these."));
  player.getSkillManager().setCurrentLevel(core.Skill.HERBLORE, 10, false);
  f.messages.length = 0;
  const mixSounds = [];
  const mixAnims = [];
  t.mock.method(player.getPacketSender(), "sendSound", (id) => { mixSounds.push(id); return player.getPacketSender(); });
  t.mock.method(player, "performAnimation", (a) => { mixAnims.push(a.getId()); });
  mix(f, I.NITROGLYCERIN, I.AMMONIUM_NITRATE);
  mix(f, I.MIXED_CHEMICALS, I.GROUND_CHARCOAL);
  mix(f, I.ARCENIA_ROOT, I.MIXED_CHEMICALS_2);
  assert.equal(count(f, I.CHEMICAL_COMPOUND), 0, "made on the Continue of the player's line");
  await play(f);
  assert.equal(count(f, I.CHEMICAL_COMPOUND), 1);
  // 243/920849 ticks 3885, 3893, 3899.
  assert.deepEqual(f.messages, ["You mix the nitrate powder into the liquid.", "It has produced a foul mixture.",
    "You mix the charcoal into the liquid.", "It has produced an even fouler mixture.",
    "You mix the root into the mixture.", "You produce a potentially explosive compound."]);
  assert.deepEqual(mixSounds, [2412, 2412, 2608]);
  assert.deepEqual(mixAnims, [363, 363, 363]);
  t.mock.restoreAll();

  player.closeInterruptibleInterfaces();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3378, 9825);
  core.RegionManager.loadMapFiles(3366, 9767);
  player.setLocation(new core.Location(3378, 9825, 0));
  assert.equal(useOnObject(f, I.CHEMICAL_COMPOUND, 2362, 3378, 9824), true);
  assert.equal(quest().getStage(player), 7);
  await play(f);
  assert.equal(useOnObject(f, I.TINDERBOX, 2362, 3378, 9824), true);
  assert.equal(quest().getStage(player), 8);
  await resume(f);
  player.getMovementQueue().process();
  for (let i = 0; i < 11; i++) {
    core.TaskManager.process();
    player.getMovementQueue().process();
  }
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [3366, 9767]);
  await play(f);

  PM.emitObjectInteraction({ player, object: { getId: () => 17367, getLocation: () => new core.Location(3373, 9746, 0) },
    objectId: 17367, definition: core.ObjectDefinition.forId(17367), clickType: 1, location: { x: 3373, y: 9746, z: 0 },
    sourceLocation: { x: 3373, y: 9747, z: 0 }, handled: false });
  assert.equal(count(f, I.STONE_TABLET), 1);

  const mining = player.getSkillManager().getExperience(core.Skill.MINING);
  await useOnNpc(f, I.STONE_TABLET, TERRY);
  assert.equal(quest().getStage(player), 9);
  assert.equal(count(f, I.STONE_TABLET), 0);
  assert.equal(count(f, I.GOLD_BAR), 2);
  assert.equal(count(f, I.ANCIENT_TALISMAN), 0, "no talisman is handed back");
  assert.ok(player.getSkillManager().getExperience(core.Skill.MINING) > mining);

  await talk(f, TERRY, ["No thanks."]);
  assert.equal(count(f, I.GOLD_BAR), 2, "a repeat visit pays nothing");
  assert.equal(count(f, I.ANCIENT_TALISMAN), 0);
});

test("the museum shows the talisman and tablet once the quest is complete, at once and after a relog (#7366)", async (t) => {
  const f = actor(t, 8);
  const sent = new Map();
  const sender = f.player.getPacketSender();
  t.mock.method(sender, "sendVarbit", (varbit, value) => { sent.set(varbit, value); return sender; });
  const cases = () => [sent.get(3644), sent.get(3643)];
  PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.deepEqual(cases(), [0, 0], "vm_digsite_talisman and vm_digsite_tablet before the quest is done");
  f.player.getInventory().adds(core.ItemIdentifiers.STONE_TABLET, 1);
  await useOnNpc(f, core.ItemIdentifiers.STONE_TABLET, TERRY);
  assert.equal(quest().getStage(f.player), 9);
  assert.deepEqual(cases(), [1, 1]);
  // Completed away from Terry (::quest, a quest pack): onReward still sends them.
  quest().setStage(f.player, 8);
  sent.clear();
  quest().complete(f.player);
  assert.deepEqual(cases(), [1, 1]);
  sent.clear();
  PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.deepEqual(cases(), [1, 1]);
});

test("a lost stone tablet is back on its plinth", (t) => {
  const f = actor(t, 8);
  const I = core.ItemIdentifiers;
  const take = () => PM.emitObjectInteraction({ player: f.player,
    object: { getId: () => 17367, getLocation: () => new core.Location(3373, 9746, 0) }, objectId: 17367,
    definition: core.ObjectDefinition.forId(17367), clickType: 1, location: { x: 3373, y: 9746, z: 0 },
    sourceLocation: { x: 3373, y: 9747, z: 0 }, handled: false });
  const shown = () => f.player.getPacketSender().getVarbit(2548); // itdigsitetablet: 1 shows bare floor
  take();
  assert.equal(count(f, I.STONE_TABLET), 1);
  assert.equal(shown(), 1);
  f.player.getInventory().deleteNumber(I.STONE_TABLET, 1);
  f.player.setAttribute("dig-site:tablet-taken", undefined); // not saved: gone in a new session
  PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.equal(shown(), 0, "the tablet is back");
  take();
  assert.equal(count(f, I.STONE_TABLET), 1);
});

test("dropping the explosives hurts without killing", (t) => {
  const f = actor(t, 6);
  const I = core.ItemIdentifiers;
  f.player.getInventory().adds(I.CHEMICAL_COMPOUND, 1);
  f.player.setHitpoints(5);
  const spoken = t.mock.method(f.player, "forceChat");
  const event = drop(f, I.CHEMICAL_COMPOUND);
  assert.equal(event.handled, true);
  assert.equal(count(f, I.CHEMICAL_COMPOUND), 0);
  assert.deepEqual(spoken.mock.calls.map((call) => call.arguments[0]), ["Ow! That really hurt!"], "said overhead");
});

test("two explosives dropped on one tick still leave a hitpoint", (t) => {
  const f = actor(t, 6);
  const I = core.ItemIdentifiers;
  f.player.getInventory().adds(I.CHEMICAL_COMPOUND, 1).adds(I.MIXED_CHEMICALS, 1);
  f.player.setHitpoints(70);
  drop(f, I.CHEMICAL_COMPOUND);
  drop(f, I.MIXED_CHEMICALS);
  f.player.getCombat().getHitQueue().process(core.World.getProcessCycle() + 1);
  assert.equal(f.player.getHitpoints(), 1);
});

test("a player who leaves while on a rope is not pulled after it", (t) => {
  const f = actor(t, 6);
  f.player.setAttribute("dig-site:west-winch-rope", true);
  f.player.getSkillManager().setCurrentLevel(core.Skill.AGILITY, 10, false);
  const at = () => [f.player.getLocation().getX(), f.player.getLocation().getY()];
  const away = [3213, 3424];
  for (const [id, x, y, option] of [[2350, 3352, 3417, "Operate"], [2353, 3369, 9826, "Climb-up"]]) {
    f.player.setLocation(new core.Location(x + 1, y - 1, 0));
    assert.equal(clickLoc(f, id, x, y, option), true);
    f.player.setLocation(new core.Location(...away, 0));
    for (let i = 0; i < 5; i++) core.TaskManager.process();
    assert.deepEqual(at(), away, option);
  }
  f.player.setLocation(new core.Location(3353, 3416, 0));
  clickLoc(f, 2350, 3352, 3417, "Operate");
  for (let i = 0; i < 5; i++) core.TaskManager.process();
  assert.deepEqual(at(), [3369, 9827], "staying put still climbs down");
});

test("before the invitation the private dig's winch shows its sign", (t) => {
  const f = actor(t, 5);
  clickLoc(f, 2351, 3370, 3428, "Operate");
  assert.deepEqual(f.messages.slice(-2), ["There is a sign on the winch.", "Private area - invitation only."]);
  assert.equal(f.player.getDialogueManager().getCurrent(), undefined, "no workman");
  clickLoc(f, 2350, 3352, 3417, "Operate");
  assert.match(String(f.player.getDialogueManager().getCurrent()?.getText?.()), /this area is private/);
});

test("Terry names one vial at a time during the quest, and all of them afterwards", async (t) => {
  const I = core.ItemIdentifiers;
  for (const [stage, named] of [[6, 1], [9, 3]]) {
    const f = actor(t, stage);
    for (let i = 0; i < 3; i++) f.player.getInventory().adds(I.UNIDENTIFIED_LIQUID, 1);
    await useOnNpc(f, I.UNIDENTIFIED_LIQUID, TERRY);
    assert.equal(count(f, I.NITROGLYCERIN), named, `stage ${stage}`);
    assert.equal(count(f, I.UNIDENTIFIED_LIQUID), 3 - named);
  }
});

/** Exercise the actual item packet, walk-to callback and map chest, not a synthetic quest event. */
function chemicalChest(t, stage = 6) {
  const f = actor(t, stage);
  const at = new core.Location(3374, 3378, 0);
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(at.getX(), at.getY());
  f.player.setLocation(new core.Location(3373, 3378, 0));
  const chest = (id) => core.MapObjects.get(id, at);
  if (chest(2360)) clickLoc(f, 2360, at.getX(), at.getY(), "Close", chest(2360));
  assert.ok(chest(2361), "the actual tent chest is present");
  t.after(() => {
    if (chest(2360)) clickLoc(f, 2360, at.getX(), at.getY(), "Close", chest(2360));
  });
  const tick = (n = 12) => {
    for (let i = 0; i < n; i++) {
      core.TaskManager.processWalkTo(f.player.getIndex());
      f.player.getMovementQueue().process();
      core.TaskManager.process();
    }
  };
  // One World cycle in its order: tasks first, then the player's turn (movement, then walk-to).
  const cycle = () => {
    core.TaskManager.process();
    f.player.getMovementQueue().process();
    core.TaskManager.processWalkTo(f.player.getIndex());
  };
  const use = async (itemId, objectId = 2361, slot = f.player.getInventory().getSlotForItemId(itemId), target = at) => {
    await f.connection.dispatch([{ type: "item_on_object", widgetId: 149 << 16,
      objectId, itemId, slot, x: target.getX(), y: target.getY() }]);
    f.connection.processTurnPackets();
  };
  return { ...f, chest, tick, cycle, use, at };
}

test("the Dig Site chest key item packet opens the chemical chest and permits Search", async (t) => {
  const f = chemicalChest(t);
  const I = core.ItemIdentifiers;
  f.player.getInventory().adds(I.CHEST_KEY_2, 1);
  const sounds = [];
  const anims = [];
  t.mock.method(f.player.getPacketSender(), "sendSound", (id) => { sounds.push(id); return f.player.getPacketSender(); });
  t.mock.method(f.player, "performAnimation", (a) => { anims.push(a.getId()); });
  await f.use(I.CHEST_KEY_2);
  // Standing by it (rsprox.com 996209c9 ticks 5656-5657): message, both sounds and the opening animation, then the
  // open chest with the key gone. dig-site-recorded-scenes has the walk up to it.
  for (let i = 0; i < 12 && !f.messages.includes("You use the key in the chest."); i++) f.cycle();
  assert.ok(f.messages.includes("You use the key in the chest."));
  assert.deepEqual(sounds, [2402, 52]);
  assert.deepEqual(anims, [536]);
  assert.ok(f.chest(2361), "still shut on the message tick");
  assert.equal(count(f, I.CHEST_KEY_2), 1);
  f.cycle();
  assert.ok(f.chest(2360), "key-on-chest opens the real map object");
  assert.equal(f.chest(2361), null, "the closed chest is replaced");
  assert.equal(count(f, I.CHEST_KEY_2), 0, "the key is used up");
  t.mock.restoreAll();
  clickLoc(f, 2360, f.at.getX(), f.at.getY(), "Search", f.chest(2360));
  assert.equal(count(f, I.CHEMICAL_POWDER), 1, "existing Search grants the powder");
  f.player.closeInterruptibleInterfaces();
  clickLoc(f, 2360, f.at.getX(), f.at.getY(), "Search", f.chest(2360));
  assert.equal(count(f, I.CHEMICAL_POWDER), 1, "existing duplicate guard remains");
  f.player.closeInterruptibleInterfaces();
  await talk(f, 3629, ["How could I move a large pile of rocks?"]);
  assert.equal(count(f, I.CHEST_KEY_2), 1, "Doug hands over another key");
});

test("chemical chest item packets reject the wrong or missing key and another chest ID", async (t) => {
  const f = chemicalChest(t);
  const I = core.ItemIdentifiers;
  f.player.getInventory().adds(I.TROWEL, 1);
  await f.use(I.TROWEL);
  f.tick();
  assert.ok(f.chest(2361), "wrong item leaves it shut");
  assert.equal(count(f, I.TROWEL), 1);
  await f.use(I.CHEST_KEY_2, 2361, 0);
  f.tick();
  assert.ok(f.chest(2361), "a packet claiming a key absent from its slot is rejected");
  f.player.getInventory().adds(I.CHEST_KEY_2, 1);
  const original = f.chest(2361);
  core.ObjectManager.deregister(original, true);
  const other = new core.GameObject(core.ObjectIdentifiers.CHEST, f.at.clone(), 10, 0);
  core.ObjectManager.register(other, true);
  t.after(() => {
    core.ObjectManager.deregister(other, true);
    core.ObjectManager.register(original, true);
  });
  await f.use(I.CHEST_KEY_2, other.getId(), f.player.getInventory().getSlotForItemId(I.CHEST_KEY_2), other.getLocation());
  f.tick();
  assert.equal(f.messages.at(-1), "Nothing interesting happens.", "a real other chest reaches dispatch but remains unhandled");
  assert.equal(core.MapObjects.get(other.getId(), other.getLocation()), other);
  assert.equal(f.chest(2360), null, "the key does not turn a different chest into the chemical chest");
  assert.equal(count(f, I.CHEST_KEY_2), 1);
});

test("the broken sample chest hints on Search and gives the rock sample on Open (rsprox 3231 t4951/t4983-4986)", async (t) => {
  const f = actor(t, 6);
  const I = core.ItemIdentifiers;
  const at = new core.Location(3367, 3338, 0);
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(at.getX(), at.getY());
  f.player.setLocation(new core.Location(3366, 3338, 0));
  const sample = (id) => core.MapObjects.get(id, at);
  const original = sample(2380);
  assert.ok(original, "the broken sample chest is present");
  t.after(() => {
    const now = sample(378) ?? sample(2380);
    if (now && now !== original) {
      core.ObjectManager.deregister(now, true);
      core.ObjectManager.register(original, true);
    }
  });
  const sounds = [], anims = [];
  t.mock.method(f.player.getPacketSender(), "sendSound", (id) => { sounds.push(id); return f.player.getPacketSender(); });
  t.mock.method(f.player, "performAnimation", (a) => { anims.push(a.getId()); });
  const cycle = () => {
    core.TaskManager.process();
    f.player.getMovementQueue().process();
    core.TaskManager.processWalkTo(f.player.getIndex());
  };
  clickLoc(f, 2380, at.getX(), at.getY(), "Search", original);
  for (let i = 0; i < 12 && !f.messages.includes("Perhaps I'd better open it!"); i++) cycle();
  assert.ok(f.messages.includes("Perhaps I'd better open it!"), f.messages.join(" / "));
  assert.ok(sample(2380), "still shut after the hint");
  assert.equal(count(f, I.CRACKED_SAMPLE), 0);
  clickLoc(f, 2380, at.getX(), at.getY(), "Open", original);
  for (let i = 0; i < 12 && !sample(378); i++) cycle();
  assert.ok(sample(378), "swapped to the generic open chest");
  assert.equal(sample(2380), null);
  assert.deepEqual(anims, [536]);
  assert.deepEqual(sounds, [58]);
  assert.equal(count(f, I.CRACKED_SAMPLE), 1);
  assert.equal(f.player.getDialogueManager().getCurrent()?.getText?.(), "You find a rock sample.");

  // Shut it (generic chest), let the revert run out: the spot is the broken chest again
  // (rsprox 3231: 375 shut at t5249, 2380 back at t5548), so the next player gets the hint.
  clickLoc(f, 378, at.getX(), at.getY(), "Shut", sample(378));
  for (let i = 0; i < 12 && !sample(375); i++) cycle();
  assert.ok(sample(375), "shut to the generic closed chest");
  for (let i = 0; i < 310 && !sample(2380); i++) cycle();
  assert.ok(sample(2380), "reverted to the broken sample chest, not left as an ordinary chest");
  const second = actor(t, 6);
  second.player.setLocation(new core.Location(3366, 3338, 0));
  clickLoc(second, 2380, at.getX(), at.getY(), "Search", sample(2380));
  for (let i = 0; i < 12 && !second.messages.includes("Perhaps I'd better open it!"); i++) cycle();
  assert.ok(second.messages.includes("Perhaps I'd better open it!"), second.messages.join(" / "));
});

test("a chest key removed during the queued approach cannot unlock the chemical chest", async (t) => {
  const f = chemicalChest(t);
  const I = core.ItemIdentifiers;
  f.player.setLocation(new core.Location(3371, 3378, 0));
  f.player.getInventory().adds(I.CHEST_KEY_2, 1);
  await f.use(I.CHEST_KEY_2);
  assert.ok(f.chest(2361), "not yet in reach at packet time");
  f.player.getInventory().deleteNumber(I.CHEST_KEY_2, 1);
  f.tick(20);
  assert.ok(f.chest(2361), "the approach callback rechecks the current slot");
  assert.equal(count(f, I.CHEMICAL_POWDER), 0);
  f.player.getInventory().adds(I.CHEST_KEY_2, 1);
  await f.use(I.CHEST_KEY_2);
  f.tick();
  assert.ok(f.chest(2360), "the same approach succeeds when the key remains held");
});

test("an earlier opening's timer does not shut the chest opened again", (t) => {
  const f = actor(t, 6);
  const at = () => new core.Location(3374, 3378, 0);
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3374, 3378);
  f.player.getInventory().adds(core.ItemIdentifiers.CHEST_KEY_2, 1);
  const shut = () => core.MapObjects.get(2361, at());
  const open = () => core.MapObjects.get(2360, at());
  const wait = (ticks) => { for (let i = 0; i < ticks; i++) core.TaskManager.process(); };
  const use = (object, id, option) => clickLoc(f, id, 3374, 3378, option, object);
  use(shut(), 2361, "Open");
  wait(200);
  use(open(), 2360, "Close");
  use(shut(), 2361, "Open");
  wait(150);
  assert.ok(open(), "the first timer has passed and the chest is still open");
  wait(200);
  assert.ok(shut(), "the second timer shuts it");
});

test("a character saved under the old stage layout moves to the matching stage once", (t) => {
  for (const [stored, delivered, moved] of [[1, false, 1], [1, true, 2], [2, true, 3], [3, true, 4], [4, true, 5],
    [7, true, 5], [8, true, 5], [9, true, 9]]) {
    const f = actor(t);
    f.player.setAttribute("quest.the_dig_site.version", 0);
    f.player.setAttribute("quest.the_dig_site.letter_delivered", delivered);
    quest().setStage(f.player, stored);
    PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    assert.equal(quest().getStage(f.player), moved, `old stage ${stored}`);
    PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    assert.equal(quest().getStage(f.player), moved, "only once");
  }
});

/** Level-3 soil through the real item packet, mapped object and full World cycle. */
function level3Soil(t, stage = 5, [minX, minY, maxX, maxY] = [3350, 3404, 3357, 3412]) {
  const f = actor(t, stage);
  const I = core.ItemIdentifiers;
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(minX, minY);
  let soil, stand;
  for (let x = minX; x <= maxX && !soil; x++) {
    for (let y = minY; y <= maxY && !soil; y++) {
      const at = new core.Location(x, y, 0);
      const found = core.MapObjects.getObjectsAt(at, null).find(object => [2376, 2377, 2378].includes(object.getId()));
      if (!found) continue;
      const movement = f.player.getMovementQueue();
      const spec = movement.buildObjectRouteSpec(found);
      for (let dx = -1; dx <= 4 && !stand; dx++) {
        for (let dy = -1; dy <= 4 && !stand; dy++) {
          const tile = at.transform(dx, dy);
          if (core.RegionManager.blocked(tile, null)) continue;
          f.player.setLocation(tile);
          if (tile.getX() >= minX && tile.getX() <= maxX && tile.getY() >= minY && tile.getY() <= maxY &&
              movement.reachesObject(found, spec)) stand = tile;
        }
      }
      if (stand) soil = found;
    }
  }
  assert.ok(soil, "a natural level-3 soil object with an ordinary reachable side exists");
  f.player.setLocation(stand);
  f.player.setLongUsername(core.Misc.stringToLongBigInt(f.player.getUsername()));
  f.player.setAttribute("bot-skip-persistence", true);
  f.player.getSession().setPlayer(f.player);
  f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  f.player.setRegistered(false); // actor() is not normally in the World list.
  assert.equal(core.World.getPlayers().add(f.player), true);
  f.player.needsPlacement = false; // onAdd/onLogin starts a placement; this fixture has no login sync.
  t.after(() => core.World.getPlayers().remove(f.player));
  f.player.getInventory().adds(I.TROWEL, 1).adds(I.SPECIMEN_JAR, 1).adds(I.SPECIMEN_BRUSH, 1);
  const use = async (itemId = I.TROWEL) => {
    await f.connection.dispatch([{type: "item_on_object", widgetId: 149 << 16,
      objectId: soil.getId(), itemId, slot: f.player.getInventory().getSlotForItemId(itemId),
      x: soil.getLocation().getX(), y: soil.getLocation().getY()}]);
    core.World.process();
  };
  const tick = (n = 6) => { for (let i = 0; i < n; i++) core.World.process(); };
  return {...f, soil, use, tick};
}

// Recordings 243/923372 tick 4024-4030 (level 3) and 243/923406 tick 1684-1690 (level 1).
const digLines = f => f.messages.filter(m => !m.startsWith("You have unlocked a new music track"));
test("level-3 soil says it digs and gives the XP at once, then names and cleans the find six ticks later", async (t) => {
  const f = level3Soil(t);
  const I = core.ItemIdentifiers;
  t.mock.method(Math, "random", () => 2.5 / 20); // Belt buckle, not the talisman slot.
  const sounds = [];
  const sender = f.player.getPacketSender();
  t.mock.method(sender, "sendSound", (id) => { sounds.push(id); return sender; });
  const busyId = core.CacheDefinitions.getVarbitId("busy"), busy = [];
  const sendVarbit = sender.sendVarbit.bind(sender);
  t.mock.method(sender, "sendVarbit", (id, value) => { if (id === busyId) busy.push(value); return sendVarbit(id, value); });
  const beforeXp = f.player.getSkillManager().getExperience(core.Skill.MINING);
  await f.use();
  assert.deepEqual(digLines(f), ["You dig through the earth..."]);
  assert.equal(f.player.getSkillManager().getExperience(core.Skill.MINING) - beforeXp, 8, "XP on the click");
  assert.deepEqual(busy, [], "not busy on the click tick");
  f.tick(1);
  assert.deepEqual(busy, [1], "busy the tick after the click");
  f.tick(4);
  assert.deepEqual(busy, [1], "still busy before the find");
  assert.equal(count(f, I.BELT_BUCKLE), 0, "not before the sixth tick");
  assert.equal(digLines(f).length, 1);
  f.tick(1);
  assert.deepEqual(busy, [1, 0], "busy clears on the find tick");
  assert.equal(count(f, I.BELT_BUCKLE), 1, "ordinary soil loot, not just the quest talisman");
  assert.deepEqual(digLines(f), ["You dig through the earth...", "You find a belt buckle.",
    "You carefully clean your find with the specimen brush."]);
  assert.equal(f.player.getSkillManager().getExperience(core.Skill.MINING) - beforeXp, 8);
  assert.deepEqual(sounds, [], "no digsite_dig_trowel at a level 3 dig");
});

test("level-1 soil names its find without the brush line and plays digsite_dig_trowel", async (t) => {
  const I = core.ItemIdentifiers;
  const f = level3Soil(t, 3, [3367, 3403, 3372, 3414]);
  [I.LEATHER_GLOVES, I.LEATHER_BOOTS].forEach((id, i) => f.player.getEquipment().setItem(i, new core.Item(id, 1)));
  const sounds = [];
  const sender = f.player.getPacketSender();
  t.mock.method(sender, "sendSound", (id) => { sounds.push(id); return sender; });
  for (const [slot, text] of [[5, "You find an old tooth."], [9, "You find some bones."], [11, "You find nothing."]]) {
    t.mock.method(Math, "random", () => (slot + 0.5) / 12);
    f.messages.length = 0;
    await f.use();
    f.tick();
    assert.deepEqual(digLines(f), ["You dig through the earth...", text]);
  }
  assert.deepEqual(sounds, [2376, 2376, 2376]);
});

test("level-3 soil has the exact twenty ordinary/quest slots and quantities", async (t) => {
  const f = level3Soil(t);
  const I = core.ItemIdentifiers;
  const expected = [
    [I.ANCIENT_TALISMAN, 1], null, [I.BELT_BUCKLE, 1], [I.BLACK_MED_HELM, 1],
    [I.BONES, 1], [I.BROKEN_ARMOUR, 1], [I.BROKEN_ARROW, 1], [I.BROKEN_STAFF, 1],
    [I.BRONZE_SPEAR, 1], [I.BUTTONS, 1], [I.CERAMIC_REMAINS, 1], [I.CLAY, 1],
    [I.COINS, 10], [I.COINS, 10], [I.DAMAGED_ARMOUR, 1], [I.IRON_KNIFE, 1],
    [I.LEATHER_BOOTS, 1], [I.NEEDLE, 1], [I.OLD_TOOTH, 1], [I.PIE_DISH, 1],
  ];
  for (const [slot, reward] of expected.entries()) {
    t.mock.method(Math, "random", () => (slot + 0.5) / 20);
    const before = reward ? count(f, reward[0]) : null;
    await f.use();
    f.tick();
    if (reward) assert.equal(count(f, reward[0]) - before, reward[1], `slot ${slot}`);
    else assert.equal(f.messages.at(-1), "You find nothing.");
    f.player.closeInterruptibleInterfaces();
    // Keep the next independent sample eligible; recovery before Terry is unchanged.
    if (slot === 0) f.player.getInventory().deleteNumber(I.ANCIENT_TALISMAN, 1);
  }
});

test("level-3 talisman slot becomes ten coins for owned, banked, delivered and finished quests", async (t) => {
  const I = core.ItemIdentifiers;
  t.mock.method(Math, "random", () => 0);
  for (const condition of ["carried", "banked", "delivered", "later", "complete"]) {
    const f = level3Soil(t, condition === "complete" ? 9 : condition === "later" ? 6 : 5);
    if (condition === "carried") f.player.getInventory().adds(I.ANCIENT_TALISMAN, 1);
    if (condition === "banked") {
      f.player.getBanks()[0] = new core.Bank(f.player).resetItems();
      f.player.getBanks()[0].adds(I.ANCIENT_TALISMAN, 1);
    }
    if (condition === "delivered") f.player.setAttribute("dig-site:expert-letter", true);
    await f.use(); f.tick();
    assert.equal(count(f, I.COINS), 10, condition);
    assert.equal(count(f, I.ANCIENT_TALISMAN), condition === "carried" ? 1 : 0, condition);
  }
  const lost = level3Soil(t);
  lost.player.getInventory().adds(I.ANCIENT_TALISMAN, 1).deleteNumber(I.ANCIENT_TALISMAN, 1);
  await lost.use(); lost.tick();
  assert.equal(count(lost, I.ANCIENT_TALISMAN), 1, "lost/drop-tricked before hand-in remains recoverable");
});

test("level-3 soil fills the last slot, and coins over the cap fall on the ground", async (t) => {
  const I = core.ItemIdentifiers;
  const ground = f => core.World.getItems().filter(pile => pile.getOwner() === f.player.getUsername());
  for (const [slot, initialCoins, expectedCoins, overflowId, overflowAmount] of [
    [12, 100, 110, null, 0],
    [12, 2147483645, 2147483647, I.COINS, 8],
  ]) {
    const f = level3Soil(t);
    t.mock.method(Math, "random", () => (slot + 0.5) / 20);
    if (initialCoins) f.player.getInventory().adds(I.COINS, initialCoins);
    // A full pack digs nothing (f363cd11 tick 2668): the last slot stays free.
    while (f.player.getInventory().getFreeSlots() > 1) f.player.getInventory().adds(I.BRONZE_DAGGER, 1);
    await f.use(); f.tick();
    assert.equal(count(f, I.COINS), expectedCoins);
    const piles = ground(f);
    assert.equal(piles.length, overflowId ? 1 : 0);
    if (overflowId) {
      assert.equal(piles[0].getItem().getId(), overflowId);
      assert.equal(piles[0].getItem().getAmount(), overflowAmount);
    }
    for (const pile of piles) core.ItemOnGroundManager.deregister(pile);
  }
});

test("level-3 soil busy, displacement, exam and tool guards do not grant extra loot", async (t) => {
  const I = core.ItemIdentifiers;
  t.mock.method(Math, "random", () => 2.5 / 20);
  const f = level3Soil(t);
  await f.use();
  await f.use(); // Re-click during the same four-tick action.
  f.tick();
  assert.equal(count(f, I.BELT_BUCKLE), 1);
  await f.use();
  f.player.moveTo(f.player.getLocation().transform(1, 0));
  f.tick();
  assert.equal(count(f, I.BELT_BUCKLE), 1, "moving cancels the pending find");
  for (const missing of [I.SPECIMEN_JAR, I.SPECIMEN_BRUSH]) {
    const other = level3Soil(t);
    other.player.getInventory().deleteNumber(missing, 1);
    await other.use(); other.tick();
    assert.equal(count(other, I.BELT_BUCKLE), 0);
  }
  const early = level3Soil(t, 4);
  await early.use(); early.tick();
  assert.equal(count(early, I.BELT_BUCKLE), 0, "third exam required");
  const wrong = level3Soil(t);
  wrong.player.getInventory().adds(I.ROCK_PICK, 1);
  await wrong.use(I.ROCK_PICK); wrong.tick();
  assert.equal(count(wrong, I.BELT_BUCKLE), 0, "rock pick does not dig level three");
});


test("level-3 soil work and rewards belong only to the digging player", async (t) => {
  const first = level3Soil(t);
  const second = level3Soil(t);
  const I = core.ItemIdentifiers;
  t.mock.method(Math, "random", () => 2.5 / 20);
  await first.use(); first.tick();
  assert.equal(count(first, I.BELT_BUCKLE), 1);
  assert.equal(count(second, I.BELT_BUCKLE), 0, "nearby player receives no find");
  await second.use(); second.tick();
  assert.equal(count(first, I.BELT_BUCKLE), 1);
  assert.equal(count(second, I.BELT_BUCKLE), 1, "the other player's action is independent");
});

test("Look-at opens each level's certificate page, after the quest too (#7366)", (t) => {
  const I = core.ItemIdentifiers;
  const f = actor(t, 9);
  f.player.setDisplayName("Shown Name");
  const sender = f.player.getPacketSender();
  const opened = [];
  const named = [];
  t.mock.method(sender, "sendString", (text, id) => { named.push([text, id >> 16, id & 0xffff]); return sender; });
  t.mock.method(sender, "sendInterface", (id) => { opened.push(id); return sender; });
  for (const [slot, itemId] of [I.LEVEL_1_CERTIFICATE, I.LEVEL_2_CERTIFICATE, I.LEVEL_3_CERTIFICATE].entries()) {
    f.player.getInventory().adds(itemId, 1);
    PM.emitItemAction({ player: f.player, item: f.player.getInventory().forSlot(slot), itemId, slot,
      interfaceId: 149 << 16, clickType: 1, option: "Look-at", handled: false });
  }
  assert.deepEqual(opened, [440, 441, 444], "qip_digsite_cert_lv1..3");
  assert.deepEqual(named, [440, 441, 444].map((page) => ["Shown Name", page, 5]), "the holder's name line");
});

test("each Dig Site signpost names the certificate its plot needs (#7366)", (t) => {
  const f = actor(t, 9);
  for (const objectId of [2366, 2367, 2368, 2369, 2370]) {
    const definition = core.ObjectDefinition.forId(objectId);
    const object = { getId: () => objectId, getLocation: () => f.player.getLocation().clone(), getDefinition: () => definition };
    PM.emitObjectInteraction({ player: f.player, object, objectId, definition, clickType: 1, option: "Read",
      location: { x: 3364, y: 3341, z: 0 }, handled: false });
  }
  assert.deepEqual(f.messages, ["This site is for training purposes only.", "Level 1 digs only.",
    "Level 2 digs only.", "Level 3 digs only.", "Private dig."]);
});

test("after the quest the curator still swaps a level 3 certificate for a cake or a fruit blast (#7366)", async (t) => {
  const I = core.ItemIdentifiers;
  const f = actor(t, 9);
  f.player.getInventory().adds(I.LEVEL_3_CERTIFICATE, 1);
  await useOnNpc(f, I.LEVEL_3_CERTIFICATE, core.NpcIdentifiers.CURATOR_HAIG_HALEN, ["Something to drink please."]);
  assert.equal(count(f, I.LEVEL_3_CERTIFICATE), 0);
  assert.equal(count(f, I.FRUIT_BLAST), 1);
});

test("training and level 1-2 soil roll their own tables behind their tool, exam and clothing (#7366 item 4)", async (t) => {
  const I = core.ItemIdentifiers;
  const boots = (f, ...ids) => ids.forEach((id, i) => f.player.getEquipment().setItem(i, new core.Item(id, 1)));
  const dig = async ({ stage, area, tool, wear = [], roll }) => {
    const f = level3Soil(t, stage, area);
    f.player.getInventory().adds(I.ROCK_PICK, 1);
    boots(f, ...wear);
    t.mock.method(Math, "random", () => roll);
    const before = f.player.getSkillManager().getExperience(core.Skill.MINING);
    await f.use(tool);
    f.tick();
    return { f, xp: f.player.getSkillManager().getExperience(core.Skill.MINING) - before };
  };
  const training = { stage: 1, area: [3352, 3396, 3357, 3401], tool: I.TROWEL, roll: 0.5 / 13 };
  const level1 = { stage: 3, area: [3367, 3403, 3372, 3414], tool: I.TROWEL, roll: 2.5 / 12,
    wear: [I.LEATHER_GLOVES, I.LEATHER_BOOTS] };
  const level2 = { stage: 4, area: [3367, 3423, 3372, 3430], tool: I.ROCK_PICK, roll: 12.5 / 16 };
  for (const [plot, find, xp] of [[training, I.CHARCOAL, 5], [level1, I.COPPER_ORE, 6], [level2, I.UNCUT_OPAL, 7]]) {
    const done = await dig(plot);
    assert.equal(done.xp, xp);
    assert.equal(count(done.f, find), 1);
  }
  for (const refused of [
    { ...training, tool: I.ROCK_PICK },
    { ...level1, stage: 2 },
    { ...level1, wear: [I.LEATHER_GLOVES] },
    { ...level2, stage: 3 },
    { ...level2, tool: I.TROWEL },
  ]) assert.equal((await dig(refused)).xp, 0, JSON.stringify(refused));
});

test("from a tile outside the digging region the tools only say to try another (#7366, Wiki Soil trivia)", async (t) => {
  const I = core.ItemIdentifiers;
  const f = level3Soil(t, 5);
  f.player.getInventory().adds(I.ROCK_PICK, 1);
  f.player.setLocation(new core.Location(3349, 3408, 0));
  const before = f.player.getSkillManager().getExperience(core.Skill.MINING);
  f.messages.length = 0;
  const said = [];
  t.mock.method(f.player.getPacketSender(), "sendString", (text) => { said.push(String(text)); return f.player.getPacketSender(); });
  // The route would carry the player onto the patch; the interaction as it runs from the outside tile.
  for (const itemId of [I.TROWEL, I.ROCK_PICK]) {
    PM.emitItemOnObject({ player: f.player, object: f.soil, objectId: f.soil.getId(), itemId,
      itemSlot: f.player.getInventory().getSlotForItemId(itemId), location: f.soil.getLocation(), handled: false });
    f.tick(1);
  }
  f.tick(2);
  assert.equal(f.player.getSkillManager().getExperience(core.Skill.MINING), before, "nothing dug");
  assert.ok(!f.messages.includes("Nothing interesting happens."), f.messages.join(" | "));
  assert.ok(said.some((m) => m.includes("Maybe I should try my trowel")), said.join(" | "));
  assert.ok(said.some((m) => m.includes("Maybe I should try my rock pick")), said.join(" | "));
});

/** Shared setup for the cavern chemical compound explosion sequence (#7366 item 6). */
function blastActor(t, stage = 6) {
  const f = actor(t, stage);
  const I = core.ItemIdentifiers;
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3378, 9825);
  core.RegionManager.loadMapFiles(3366, 9767);
  f.player.setLocation(new core.Location(3378, 9825, 0));
  f.player.getInventory().adds(I.CHEMICAL_COMPOUND, 1).adds(I.TINDERBOX, 1);
  const sender = f.player.getPacketSender();
  const anims = [];
  const sounds = [];
  const shakes = [];
  let cameraResets = 0;
  let runEnergyCalls = 0;
  let runStatusCalls = 0;
  t.mock.method(f.player, "performAnimation", (a) => { anims.push(a.getId()); });
  t.mock.method(sender, "sendSound", (id, vol, delay) => { sounds.push([id, vol, delay]); return sender; });
  t.mock.method(sender, "sendCameraShake", (...args) => { shakes.push(args); return sender; });
  t.mock.method(sender, "sendCameraReset", () => { cameraResets++; return sender; });
  t.mock.method(sender, "sendRunEnergy", () => { runEnergyCalls++; return sender; });
  t.mock.method(sender, "sendRunStatus", () => { runStatusCalls++; return sender; });
  const at = () => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];
  return {
    ...f,
    anims,
    sounds,
    shakes,
    getCameraResets: () => cameraResets,
    getRunEnergyCalls: () => runEnergyCalls,
    getRunStatusCalls: () => runStatusCalls,
    at,
  };
}

test("pouring the compound and lighting the bricks play rev-243 animations, sound 1488 and advance varp 131 (#7366 item 6)", async (t) => {
  const f = blastActor(t, 6);
  const I = core.ItemIdentifiers;

  assert.equal(useOnObject(f, I.CHEMICAL_COMPOUND, 2362, 3378, 9824), true);
  assert.deepEqual(f.anims, [827], "kneel/pour animation on spreading the mixture");
  assert.equal(quest().getStage(f.player), 7);
  assert.equal(count(f, I.CHEMICAL_COMPOUND), 0);
  await play(f);

  f.anims.length = 0;
  f.sounds.length = 0;
  assert.equal(useOnObject(f, I.TINDERBOX, 2362, 3378, 9824), true);
  assert.deepEqual(f.anims, [733], "human_createfire on lighting the fuse");
  assert.deepEqual(f.sounds, [[1488, 1, 0]], "strike sound 1488");
  assert.equal(quest().getStage(f.player), 8, "varp 131 advances 7 -> 8 on strike");
  assert.match(String(f.player.getDialogueManager().getCurrent()?.getText?.()), /Whoa! This is going to blow!/);
  assert.deepEqual(f.at(), [3378, 9825, 0], "no movement before continuing the dialogue");

  // Re-using the tinderbox once stage 8 is set does not re-trigger the strike.
  assert.equal(useOnObject(f, I.TINDERBOX, 2362, 3378, 9824), false);
  assert.deepEqual(f.anims, [733]);
  assert.deepEqual(f.sounds, [[1488, 1, 0]]);
});

test("continuing the blast runs north then west along the corridor, shakes at +7 and lands at (3366, 9767) at +11 (#7366 item 6)", async (t) => {
  const f = blastActor(t, 7);
  const I = core.ItemIdentifiers;
  // Run starts off with zero energy to verify the scripted run steps at run speed without changing either.
  f.player.setRunning(false);
  f.player.setRunEnergyUnits(0);

  assert.equal(useOnObject(f, I.TINDERBOX, 2362, 3378, 9824), true);
  f.sounds.length = 0;

  // Tick t+0: player continues "Whoa! This is going to blow! I'd better run!", then movement processes on that tick.
  await resume(f);
  assert.notDeepEqual(f.at(), [3369, 9827, 0], "must not instantly teleport to the old entrance tile");
  f.player.getMovementQueue().process();

  const positions = [f.at()];
  for (let tick = 1; tick <= 11; tick++) {
    core.TaskManager.process();
    if (tick === 4) {
      const worldInput = { player: f.player, packet: { type: "move" }, handled: false };
      PM.emitCustomEvent("player:world-input", worldInput);
      assert.equal(worldInput.handled, true, "player clicks are locked out during the blast run");
      const tp = { player: f.player, destination: new core.Location(3222, 3222, 0), allow: null };
      PM.emitCustomEvent("teleport:can-start", tp);
      assert.equal(tp.allow, false, "teleports are locked out during the blast run");
    }
    if (tick === 6) {
      assert.deepEqual(f.sounds, [], "rumble sound does not fire before tick +7");
      assert.deepEqual(f.shakes, [], "camera shake does not fire before tick +7");
    }
    if (tick === 7) {
      assert.deepEqual(f.sounds, [[1487, 1, 0]], "sound 1487 fires on tick +7");
      assert.deepEqual(f.shakes, [
        [0, 20, 0, 0],
        [1, 20, 0, 0],
        [2, 20, 0, 0],
        [3, 20, 0, 0],
        [4, 20, 0, 0],
      ], "camera shake axes 0..4 with random=20 fire on tick +7");
    }
    if (tick === 9 || tick === 10) {
      assert.equal(f.player.getMovementQueue().isMovementBlocked(), true, `movement held on tick +${tick}`);
    }
    f.player.getMovementQueue().process();
    positions.push(f.at());
  }

  // Exact rev-243 path (97746f92 ticks 1070-1081): north to (3378, 9828), pause, west to (3367, 9830), teleport to (3366, 9767).
  assert.deepEqual(positions, [
    [3378, 9827, 0], // t+0
    [3378, 9828, 0], // t+1
    [3378, 9828, 0], // t+2
    [3376, 9829, 0], // t+3
    [3374, 9829, 0], // t+4
    [3372, 9830, 0], // t+5
    [3370, 9830, 0], // t+6
    [3368, 9830, 0], // t+7
    [3367, 9830, 0], // t+8
    [3367, 9830, 0], // t+9
    [3367, 9830, 0], // t+10
    [3366, 9767, 0], // t+11
  ]);
  assert.equal(f.getCameraResets(), 1, "sendCameraReset fires on tick +11");
  assert.deepEqual(f.sounds, [[1487, 1, 0], [1687, 1, 0]], "explosion sound 1687 fires on tick +11");
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, "movement is unblocked on tick +11");
  assert.equal(f.player.getMovementQueue().isScriptedRun(), false, "scripted run clears on tick +11");
  assert.equal(f.player.isDelayed(), false, "blast delay clears on tick +11");
  assert.equal(f.player.isRunningReturn(), false, "run toggle stays off");
  assert.equal(f.player.getRunEnergyUnits(), 0, "run energy stays 0");
  assert.equal(f.getRunEnergyCalls(), 0, "zero sendRunEnergy packets during scripted run");
  assert.equal(f.getRunStatusCalls(), 0, "zero sendRunStatus packets during scripted run");
  assert.match(String(f.player.getDialogueManager().getCurrent()?.getText?.()), /Wow, that was a big explosion!/);
  // Continuing the post-explosion line finishes cleanly without re-triggering the blast.
  await play(f);
  assert.equal(f.player.getDialogueManager().getCurrent(), undefined);
});

test("blast scripted run at 6329 energy emits zero sendRunEnergy drain packets and keeps energy intact (#7366 item 6)", async (t) => {
  const f = blastActor(t, 7);
  const I = core.ItemIdentifiers;
  f.player.setRunning(true);
  f.player.setRunEnergyUnits(6329);

  assert.equal(useOnObject(f, I.TINDERBOX, 2362, 3378, 9824), true);
  await resume(f);
  assert.equal(f.player.getMovementQueue().isScriptedRun(), true, "scripted run enabled on Continue");
  assert.equal(f.player.isDelayed(), true, "player delayed during the blast");
  f.player.getMovementQueue().process();

  const positions = [f.at()];
  assert.equal(f.player.getRunEnergyUnits(), 6329, "energy unchanged at t+0");
  for (let tick = 1; tick <= 11; tick++) {
    core.TaskManager.process();
    if (tick < 11) assert.equal(f.player.isDelayed(), true, `player stays delayed at t+${tick}`);
    f.player.getMovementQueue().process();
    positions.push(f.at());
    assert.ok(f.player.getRunEnergyUnits() >= 6329, `energy never drops below 6329 at t+${tick}`);
  }

  assert.deepEqual(positions, [
    [3378, 9827, 0], // t+0
    [3378, 9828, 0], // t+1
    [3378, 9828, 0], // t+2
    [3376, 9829, 0], // t+3
    [3374, 9829, 0], // t+4
    [3372, 9830, 0], // t+5
    [3370, 9830, 0], // t+6
    [3368, 9830, 0], // t+7
    [3367, 9830, 0], // t+8
    [3367, 9830, 0], // t+9
    [3367, 9830, 0], // t+10
    [3366, 9767, 0], // t+11
  ]);
  assert.equal(f.getRunEnergyCalls(), 0, "zero sendRunEnergy packets across t+0..t+11");
  assert.equal(f.getRunStatusCalls(), 0, "zero sendRunStatus packets across t+0..t+11");
  assert.equal(f.player.getRunEnergyUnits(), 6329, "energy never drained");
  assert.equal(f.player.isRunningReturn(), true, "run toggle stays on");
  assert.equal(f.player.getMovementQueue().isScriptedRun(), false, "scripted run cleared after blast");
  assert.equal(f.player.isDelayed(), false, "delay cleared after blast");
});

test("toggling run off mid-blast still runs the full corridor to (3367, 9830) and lands at (3366, 9767) (#7366 item 6)", async (t) => {
  for (const toggleTick of [2, 4]) {
    const f = blastActor(t, 7);
    const I = core.ItemIdentifiers;
    f.player.setRunning(true);
    f.player.setRunEnergyUnits(6329);

    assert.equal(useOnObject(f, I.TINDERBOX, 2362, 3378, 9824), true);
    await resume(f);
    f.player.getMovementQueue().process();

    const positions = [f.at()];
    for (let tick = 1; tick <= 11; tick++) {
      core.TaskManager.process();
      if (tick === toggleTick) f.player.setRunning(false);
      f.player.getMovementQueue().process();
      positions.push(f.at());
    }

    assert.deepEqual(positions[8], [3367, 9830, 0], `still reaches (3367, 9830) at t+8 when orb toggled off at t+${toggleTick}`);
    assert.deepEqual(positions[11], [3366, 9767, 0], `still lands at (3366, 9767) at t+11 when orb toggled off at t+${toggleTick}`);
    assert.equal(f.player.isRunningReturn(), false, `player's run-off choice preserved after t+${toggleTick} toggle`);
    assert.equal(f.player.getRunEnergyUnits(), 6329, `energy untouched after t+${toggleTick} toggle`);
    assert.equal(f.getRunEnergyCalls(), 0, `zero sendRunEnergy packets after t+${toggleTick} toggle`);
    assert.equal(f.getRunStatusCalls(), 0, `zero sendRunStatus packets after t+${toggleTick} toggle`);
    assert.equal(f.player.getMovementQueue().isScriptedRun(), false, `scripted run cleared after t+${toggleTick} toggle`);
  }
});

test("blast camera shake respects atmospheric camera-shake varbit 16110 = 1 (#7366 item 6)", async (t) => {
  const f = blastActor(t, 7);
  const I = core.ItemIdentifiers;
  f.player.getPacketSender().sendVarbit(16110, 1);

  assert.equal(useOnObject(f, I.TINDERBOX, 2362, 3378, 9824), true);
  f.sounds.length = 0;
  await resume(f);
  f.player.getMovementQueue().process();
  for (let tick = 1; tick <= 11; tick++) {
    core.TaskManager.process();
    f.player.getMovementQueue().process();
  }

  assert.deepEqual(f.shakes, [], "atmospheric camera shake suppressed when varbit 16110 = 1");
  assert.deepEqual(f.sounds, [[1487, 1, 0], [1687, 1, 0]], "blast sounds still play");
  assert.deepEqual(f.at(), [3366, 9767, 0]);
  assert.equal(f.getCameraResets(), 1);
  assert.match(String(f.player.getDialogueManager().getCurrent()?.getText?.()), /Wow, that was a big explosion!/);
});

test("logging out mid-blast cancels pending tasks and resets movement and camera without throwing (#7366 item 6)", async (t) => {
  for (const [logoutTick, startEnergy] of [[4, 0], [9, 500]]) {
    const f = blastActor(t, 7);
    const I = core.ItemIdentifiers;
    f.player.setRunning(false);
    f.player.setRunEnergyUnits(startEnergy);

    assert.equal(useOnObject(f, I.TINDERBOX, 2362, 3378, 9824), true);
    f.sounds.length = 0;
    await resume(f);
    f.player.getMovementQueue().process();
    for (let tick = 1; tick <= logoutTick; tick++) {
      core.TaskManager.process();
      f.player.getMovementQueue().process();
    }
    const beforeLogout = f.at();
    const soundsBefore = f.sounds.length;
    const shakesBefore = f.shakes.length;

    assert.equal(f.getCameraResets(), 0, `no camera reset before logout at t+${logoutTick}`);
    assert.doesNotThrow(() => {
      PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    });
    f.player.setRegistered(false);

    const resetsAfterLogout = f.getCameraResets();
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, `movement unblocked on logout at t+${logoutTick}`);
    assert.equal(f.player.getMovementQueue().isScriptedRun(), false, `scripted run cleared on logout at t+${logoutTick}`);
    assert.equal(f.player.isDelayed(), false, `delay cleared on logout at t+${logoutTick}`);
    assert.ok(resetsAfterLogout >= 1, `camera reset on logout at t+${logoutTick}`);
    assert.equal(f.player.isRunningReturn(), false, `run toggle untouched on logout at t+${logoutTick}`);
    assert.equal(f.player.getRunEnergyUnits(), startEnergy, `run energy untouched on logout at t+${logoutTick}`);
    assert.equal(f.getRunEnergyCalls(), 0, `zero sendRunEnergy packets on logout at t+${logoutTick}`);
    assert.equal(f.getRunStatusCalls(), 0, `zero sendRunStatus packets on logout at t+${logoutTick}`);

    for (let tick = 0; tick < 15; tick++) {
      core.TaskManager.process();
      f.player.getMovementQueue().process();
    }
    assert.deepEqual(f.at(), beforeLogout, `no delayed teleport after logout at t+${logoutTick}`);
    assert.equal(f.sounds.length, soundsBefore, `no delayed blast sounds after logout at t+${logoutTick}`);
    assert.equal(f.shakes.length, shakesBefore, `no delayed camera shake after logout at t+${logoutTick}`);
    assert.equal(f.getCameraResets(), resetsAfterLogout, `no delayed camera reset after logout at t+${logoutTick}`);
    assert.equal(f.player.getDialogueManager().getCurrent()?.getText?.(), undefined, `dialogue does not resume after logout at t+${logoutTick}`);
  }
});
