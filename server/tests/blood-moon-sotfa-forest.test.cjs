// After the server build, run with: node --test --test-concurrency=1 tests/blood-moon-sotfa-forest.test.cjs
//
// The Blood Moon Rises, the Sotfa Forest between First Blood and Lowerniel's ambush (#8586), against the public
// recording rsprox_transcripts/239/04288.txt ticks 19501-21153. A real Player and ClientConnection, the real World
// tick, cache, map, transcript and dialogue engine; every click is a native packet (dialogue continues, loc and
// NPC options, use-on in the inventory and item-on-loc). Supplied setup: the quest checkpoint at the end of First Blood, some
// player positions beside a tree (so the side it is cut from is known), and the enemies' deaths (removals). No
// client ran.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const Runtime = require("../plugins/quests/QuestRuntime");

const PAGE = "The Blood Moon Rises";
const HUNT = "quest.the_blood_moon_rises.blood-hunt";
const AFTER_DAMAGE = "blood-hunt-after-dealing-enough-damage-to-lowerniel";
const DELVE = "You delve deeper into the forest...";
const I = { BRONZE_AXE: 1351, SPINE: 33790, DEAD_SERPENT: 33791, ROPE: 33792, JOURNAL: 33794, DIARY: 33795 };
const tasks = new Set(), errors = [];
let core, quest, api, serial = 0, oldSubmit, oldError;

before(async () => {
  oldError = console.error;
  console.error = (...args) => { errors.push(args.map(String).join(" ")); oldError(...args); };
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  oldSubmit = core.TaskManager.submit;
  core.TaskManager.submit = function (task, ...args) { tasks.add(task); return oldSubmit.call(this, task, ...args); };
  core.RegionManager.init();
  const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
  assert.equal(new NpcDefinitionLoader().load(), true);
  for (const [x, y] of [[2712, 7840], [2960, 7820], [2960, 7885], [2990, 7920], [2904, 7916], [2997, 7848],
    [2913, 7835], [3032, 7912], [2991, 7828]]) core.RegionManager.loadMapFiles(x, y);
  PM.emitServerStartup({});
  api = PM.createApi("SotfaForestFixture");
  quest = Runtime.getRegisteredQuests().find((q) => q.key === "the_blood_moon_rises");
});

after(() => {
  PM.emitServerShutdown({});
  for (const task of tasks) if (task.isRunning?.()) task.stop();
  core.TaskManager.submit = oldSubmit;
  console.error = oldError;
  assert.deepEqual(errors, [], "no swallowed plugin or engine errors");
});

function tick(n = 1) { for (let i = 0; i < n; i++) core.World.process(); }
function until(condition, limit, description) {
  for (let i = 0; i < limit && !condition(); i++) tick();
  assert.ok(condition(), description);
}

function actor(t, hunt) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel), p = new Player(session), c = new ClientConnection(channel);
  c.player = p; session.setPlayer(p); session.setTurnPacketProcessor(() => c.processTurnPackets());
  p.setUsername(`sotfa${++serial}`); p.setLongUsername(core.Misc.stringToLongBigInt(p.getUsername()));
  p.setAttribute("bot-skip-persistence", true);
  p.setAutoRetaliate(false);
  assert.equal(core.World.getPlayers().add(p), true);
  for (const skill of [core.Skill.ATTACK, core.Skill.STRENGTH, core.Skill.DEFENCE, core.Skill.HITPOINTS,
    core.Skill.WOODCUTTING]) p.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  quest.setStage(p, 50);
  p.setAttribute(HUNT, hunt);
  p.moveTo(new core.Location(2712, 7840, 0));
  const f = { p, c, messages: [], varbits: new Map(), statements: [], items: [] };
  const sender = p.getPacketSender();
  const sendMessage = sender.sendMessage.bind(sender);
  sender.sendMessage = (message, ...rest) => { f.messages.push(String(message)); return sendMessage(message, ...rest); };
  const sendVarbit = sender.sendVarbit.bind(sender);
  sender.sendVarbit = (id, value, ...rest) => { f.varbits.set(id, value); return sendVarbit(id, value, ...rest); };
  const statement = core.StatementDialogue.send;
  t.mock.method(core.StatementDialogue, "send", (player, text, ...rest) => {
    if (player === p) f.statements.push(text);
    return statement.call(core.StatementDialogue, player, text, ...rest);
  });
  const itemBox = core.ItemStatementDialogue.send;
  t.mock.method(core.ItemStatementDialogue, "send", (player, itemId, text, ...rest) => {
    if (player === p) { f.items.push([itemId, text]); f.statements.push(text); }
    return itemBox.call(core.ItemStatementDialogue, player, itemId, text, ...rest);
  });
  until(() => !p.isNeedsPlacement(), 5, "placement settles");
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    if (p.getArea()) p.getArea().leave(p, true);
    for (const npc of [...core.World.getNpcs()]) if (npc?.getOwner?.() === p) PM.removeNpc(npc);
    for (const item of [...core.World.getItems()]) if (item.getOwner() === p.getUsername()) {
      core.ItemOnGroundManager.deregister(item);
      const index = core.World.getItems().indexOf(item); if (index >= 0) core.World.getItems().splice(index, 1);
    }
    core.TaskManager.cancelTasks(p); core.TaskManager.cancelTasks(p.getIndex());
    core.World.getPlayers().remove(p);
  });
  return f;
}

async function input(f, packet, turns = 1) { await f.c.dispatch([packet]); tick(turns); }
const here = (f) => { const l = f.p.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const hunt = (f) => f.p.getAttribute(HUNT) ?? {};

/** Continues every chatbox line natively until the conversation closes. */
async function drain(f, limit = 60) {
  for (let i = 0; i < limit && f.p.getDialogueManager().isActive(); i++) {
    const group = f.p.getPacketSender().getChatboxGroupId();
    const child = { 193: 0, 229: 4, 11: 4, 217: 5, 231: 5 }[group];
    assert.ok(Number.isInteger(child), `native continuation for chatbox group ${group}`);
    await input(f, { type: "dialogue_continue", widgetId: (group << 16) | child, childIndex: group === 193 ? 0 : -1 }, 1);
  }
  assert.equal(f.p.getDialogueManager().isActive(), false, "the conversation closes");
}

/** The end of First Blood: Lowerniel bound, the threshold transcript played to its last line. */
async function endFirstBlood(f) {
  assert.equal(Runtime.startTranscript(api, f.p, core.NpcIdentifiers.LOWERNIEL_DRAKAN_2, PAGE, AFTER_DAMAGE), true);
  tick();
  await drain(f);
}

async function click(f, id, x, y, action, limit = 40) {
  const before = f.messages.length;
  await input(f, { type: "object_option", id, x, y, clickType: 1, action });
  for (let i = 0; i < limit && f.messages.length === before && f.statements.length === f.statementsSeen; i++) tick();
  f.statementsSeen = f.statements.length;
}

/** The open chatbox is the recorded objectbox (193): this item beside this text. */
function itemBox(f, itemId, text) {
  const current = f.p.getDialogueManager().getCurrent();
  assert.ok(current instanceof core.ItemStatementDialogue, `an item box, not ${current?.constructor?.name}`);
  assert.equal(current.getItemId(), itemId);
  assert.equal(current.getText(), text);
  assert.equal(f.p.getPacketSender().getChatboxGroupId(), 193, "objectbox");
  assert.deepEqual(f.items[f.items.length - 1], [itemId, text]);
}

function owned(f, id) { return [...core.World.getNpcs()].filter((npc) => npc?.getOwner?.() === f.p && npc.getId() === id); }
function groundItem(f, itemId, x, y) {
  return core.World.getItems().find((item) => item.getOwner() === f.p.getUsername() && item.getItem().getId() === itemId &&
    item.getPosition().getX() === x && item.getPosition().getY() === y);
}

test("after First Blood the player's lines play and the forest camp follows, not Lowerniel's ambush", async (t) => {
  const f = actor(t, { drawbridgeRepaired: true, firstBloodThresholdReached: true, nativeStage: 92 });
  await endFirstBlood(f);
  assert.deepEqual(here(f), [2960, 7820, 0], `the ruined camp's arrival tile (recorded tick 19510), at ${here(f)}`);
  assert.equal(f.varbits.get(15464), 94, "native stage 94");
  assert.equal(f.varbits.get(15604), 1, "in_sotfa_forest_instance");
  assert.equal(f.varbits.get(15605), 0, "the camp is section 0");
  assert.ok(groundItem(f, I.JOURNAL, 2961, 7820), "the Tattered journal lies beside the arrival tile");
  assert.ok(f.messages.some((m) => /unlocked a new music track: .*Prey/.test(m)), f.messages.join(" | "));
  assert.equal(quest.getStage(f.p), 50, "still the Blood Hunt chapter");
  assert.equal(hunt(f).firstBloodDefeated, true);
  assert.deepEqual(hunt(f).sotfa, { section: 0, complete: false });
});

test("a chatbox closed before \"Veliaf?\" still takes the player into the forest camp", async (t) => {
  const f = actor(t, { drawbridgeRepaired: true, firstBloodThresholdReached: true, nativeStage: 92 });
  assert.equal(Runtime.startTranscript(api, f.p, core.NpcIdentifiers.LOWERNIEL_DRAKAN_2, PAGE, AFTER_DAMAGE), true);
  tick();
  // Continue natively until the forest is marked next (the transcript's OD8Uux step), then close the chatbox.
  for (let i = 0; i < 20 && !hunt(f).sotfa; i++) {
    const group = f.p.getPacketSender().getChatboxGroupId();
    const child = { 193: 0, 229: 4, 11: 4, 217: 5, 231: 5 }[group];
    assert.ok(Number.isInteger(child), `native continuation for chatbox group ${group}`);
    await input(f, { type: "dialogue_continue", widgetId: (group << 16) | child, childIndex: group === 193 ? 0 : -1 }, 1);
  }
  assert.deepEqual(hunt(f).sotfa, { section: 0, complete: false }, "the forest is next");
  assert.equal(f.p.getDialogueManager().isActive(), true, "the last lines are still to play");
  assert.notDeepEqual(here(f), [2960, 7820, 0], "not yet at the camp: it loads after \"Veliaf?\" (tick 19510)");
  f.p.getDialogueManager().reset();
  f.p.getPacketSender().sendInterfaceRemoval();
  tick(2);
  assert.deepEqual(here(f), [2960, 7820, 0], `the ruined camp's arrival tile, at ${here(f)}`);
  assert.equal(f.varbits.get(15464), 94, "native stage 94");
  assert.equal(f.varbits.get(15604), 1, "in_sotfa_forest_instance");
  tick(3);
  assert.deepEqual(here(f), [2960, 7820, 0], "begun once");
});

test("the whole forest, section by section, ends in the ambush at the forest's edge", async (t) => {
  const f = actor(t, { drawbridgeRepaired: true, firstBloodThresholdReached: true, nativeStage: 92 });
  f.statementsSeen = 0;
  await endFirstBlood(f);

  // 0 -> 1: the camp's darkwood trees.
  await click(f, 61047, 2951, 7821, "Enter");
  assert.ok(f.messages.includes(DELVE));
  assert.deepEqual(here(f), [2961, 7850, 0]);
  assert.equal(f.varbits.get(15605), 1);
  tick();
  assert.deepEqual(owned(f, 16229).length + owned(f, 16230).length, 2, "two vyres attack first");
  await click(f, 61047, 2960, 7864, "Enter");
  assert.ok(f.messages.some((m) => /vyres block your way/.test(m)), "not past living vyres");
  assert.equal(f.varbits.get(15605), 1);
  until(() => owned(f, 16231).length + owned(f, 16232).length === 2, 30, "two more join (25 ticks later as recorded)");
  for (const id of [16229, 16230, 16231, 16232]) for (const npc of owned(f, id)) PM.removeNpc(npc);
  f.p.moveTo(new core.Location(2961, 7863, 0)); tick();
  await click(f, 61047, 2960, 7864, "Enter");
  assert.deepEqual(here(f), [2960, 7885, 0], "the maze");
  assert.equal(f.varbits.get(15605), 2);
  tick();
  assert.equal(owned(f, 16239).length, 6, "the six odd trees");

  // The maze: the axe stump, a tree cut from two sides, the climb over its stump, the diary tree.
  f.p.moveTo(new core.Location(2962, 7890, 0)); tick();
  await click(f, 61961, 2960, 7890, "Take-axe");
  itemBox(f, I.BRONZE_AXE, "You take an axe from the stump."); // tick 19729
  assert.equal(f.p.getInventory().contains(I.BRONZE_AXE), true);
  await drain(f);
  f.p.moveTo(new core.Location(2966, 7895, 0)); tick();
  await click(f, 61955, 2965, 7896, "Chop");
  assert.ok(f.messages.some((m) => m.startsWith("You cut a deep wedge into the tree")));
  await click(f, 61956, 2965, 7896, "Chop");
  assert.ok(f.messages.some((m) => m.startsWith("The tree has already been chopped from this direction")), "same side again");
  f.p.moveTo(new core.Location(2967, 7896, 0)); tick();
  await click(f, 61956, 2965, 7896, "Chop");
  assert.ok(f.messages.includes("You manage to cut down the tree."));
  f.p.moveTo(new core.Location(2966, 7895, 0)); tick();
  await input(f, { type: "object_option", id: 61957, x: 2965, y: 7896, clickType: 1, action: "Climb-over" }, 2);
  assert.deepEqual(here(f), [2966, 7898, 0], "over the stump, as at recorded tick 19763");
  f.p.moveTo(new core.Location(2982, 7914, 0)); tick();
  await click(f, 61955, 2982, 7915, "Chop");
  itemBox(f, I.DIARY, "You find a disgusting, mouldy diary buried within the<br>tree as you cut it."); // tick 19982
  assert.equal(f.varbits.get(15606), 1);
  assert.ok(groundItem(f, I.DIARY, 2982, 7914), "the rotten diary at the player's feet");
  await drain(f);

  // 2 -> 3 -> 4 -> 5: the maze's way out, the maxilla beasts' cave, the cave's exit.
  f.p.moveTo(new core.Location(2994, 7923, 0)); tick();
  await click(f, 61047, 2993, 7924, "Enter");
  assert.deepEqual(here(f), [2904, 7916, 0]);
  assert.equal(f.varbits.get(15605), 3);
  f.p.moveTo(new core.Location(2929, 7894, 0)); tick();
  await click(f, 61992, 2928, 7892, "Enter");
  assert.ok(f.messages.includes("You enter the cave..."));
  assert.deepEqual(here(f), [2997, 7848, 0]);
  assert.equal(f.varbits.get(15605), 4);
  f.p.moveTo(new core.Location(2993, 7865, 0)); tick();
  await click(f, 61995, 2993, 7866, "Enter");
  assert.ok(f.messages.includes("You exit the cave..."));
  assert.deepEqual(here(f), [2913, 7835, 0]);
  assert.equal(f.varbits.get(15605), 5);
  tick();
  assert.ok(groundItem(f, I.SPINE, 2908, 7837), "the stack of spines");
  assert.equal(groundItem(f, I.SPINE, 2908, 7837).getItem().getAmount(), 50);

  // The nylocas: 20 on the recorded clock; the trees open once all are dead.
  f.p.moveTo(new core.Location(2913, 7851, 0)); tick();
  await click(f, 61047, 2912, 7852, "Enter");
  assert.ok(f.messages.some((m) => /nylocas swarm/.test(m)));
  let killed = 0;
  for (let i = 0; i < 110; i++) {
    tick();
    for (const id of [16234, 16235, 16236, 16237]) for (const npc of owned(f, id)) {
      if (id >= 16236) { PM.removeNpc(npc); killed++; }
    }
  }
  assert.equal(killed, 20, "twenty nylocas, each turned to its fighting form");
  await click(f, 61047, 2912, 7852, "Enter");
  assert.deepEqual(here(f), [3032, 7912, 0], "the blood serpents");
  assert.equal(f.varbits.get(15605), 6);
  tick();

  // The serpents: one faces the player and lashes out; caught from behind they give the rope's makings.
  const serpents = owned(f, 16238);
  assert.equal(serpents.length, 3);
  const face = (npc, toward) => {
    const from = npc.getLocation(), to = f.p.getLocation();
    const dx = Math.sign(to.getX() - from.getX()) * (toward ? 1 : -1), dy = Math.sign(to.getY() - from.getY()) * (toward ? 1 : -1);
    npc.setWalkingDirection(core.Direction.fromDeltas(dx || (toward ? 0 : 1), dy));
    npc.getMovementQueue().reset(); npc.setScriptedMovement?.(true);
  };
  for (const npc of serpents) { npc.setScriptedMovement?.(true); npc.getMovementQueue().reset(); }
  const first = serpents[0];
  f.p.moveTo(new core.Location(first.getLocation().getX(), first.getLocation().getY() - 1, 0)); tick();
  const hp = f.p.getHitpoints();
  face(first, true); tick();
  await input(f, { type: "npc_option", index: first.getIndex(), clickType: 1 }, 4);
  assert.ok(f.messages.some((m) => m.includes("The serpent sees you coming and lashes out!")), f.messages.slice(-5).join(" | "));
  until(() => f.p.getHitpoints() === hp - 5, 5, "the lash deals 5");
  for (const npc of serpents) {
    f.p.moveTo(new core.Location(npc.getLocation().getX(), npc.getLocation().getY() - 1, 0)); tick();
    face(npc, false); tick();
    await input(f, { type: "npc_option", index: npc.getIndex(), clickType: 1 }, 4);
  }
  assert.equal(f.messages.filter((m) => m === "You grab the serpent!").length, 3);
  const slot = (id) => f.p.getInventory().getSlotForItemId(id);
  const a = slot(I.DEAD_SERPENT);
  const b = f.p.getInventory().getItems().findIndex((item, i) => i !== a && item?.getId() === I.DEAD_SERPENT);
  await input(f, { type: "inventory_use_on", slot: a, itemId: I.DEAD_SERPENT,
    target: { kind: "inventory", slot: b, id: I.DEAD_SERPENT } }, 1);
  itemBox(f, I.ROPE, "You fashion a length of rope from the dead serpents."); // tick 21111
  assert.equal(f.p.getInventory().contains(I.ROPE), true);
  assert.equal(f.p.getInventory().contains(I.DEAD_SERPENT), false);
  await drain(f);
  f.p.moveTo(new core.Location(3041, 7897, 0)); tick();
  await input(f, { type: "item_on_object", widgetId: 149 << 16, objectId: 61951, itemId: I.ROPE, slot: slot(I.ROPE),
    x: 3041, y: 7895 }, 3);
  assert.ok(f.messages.includes("You tie the rope to the tree..."));
  assert.equal(f.p.getInventory().contains(I.ROPE), false);
  f.p.moveTo(new core.Location(3040, 7898, 0)); tick();
  await input(f, { type: "object_option", id: 61949, x: 3040, y: 7894, clickType: 1, action: "Swing-across" }, 3);
  assert.deepEqual(here(f), [3040, 7890, 0], "across the gap (recorded tick 21144)");
  assert.ok(f.messages.includes("You swing across the gap..."));

  // Out: 15605 to 7 then 0, native 96, the ambush scene at the recorded tile.
  await click(f, 61047, 3041, 7885, "Enter");
  until(() => f.p.getDialogueManager().isActive(), 5, "the ambush scene starts");
  assert.deepEqual(here(f), [2991, 7828, 0]);
  assert.equal(f.varbits.get(15605), 0);
  assert.equal(f.varbits.get(15464), 96);
  assert.equal(hunt(f).sotfa.complete, true);
  assert.equal(quest.getStage(f.p), 50);
});

test("a relog in the forest restarts its section; a save from before the forest goes on to the ambush", async (t) => {
  const f = actor(t, { drawbridgeRepaired: true, firstBloodThresholdReached: true, firstBloodDefeated: true,
    nativeStage: 94, sotfa: { section: 3, complete: false } });
  f.p.moveTo(new core.Location(2920, 7900, 0)); tick();
  PM.emitPlayerLogin({ player: f.p, username: f.p.getUsername() });
  tick();
  assert.deepEqual(here(f), [2904, 7916, 0], "back at the maxilla beasts' arrival tile");
  assert.equal(f.varbits.get(15605), 3);
  assert.equal(f.p.getDialogueManager().isActive(), false, "no ambush scene");

  const legacy = actor(t, { drawbridgeRepaired: true, firstBloodThresholdReached: true, firstBloodDefeated: true,
    nativeStage: 94 });
  PM.emitPlayerLogin({ player: legacy.p, username: legacy.p.getUsername() });
  tick();
  assert.equal(legacy.p.getDialogueManager().isActive(), true, "the old save resumes Lowerniel's ambush");
  assert.equal(legacy.p.getAttribute(HUNT).sotfa, undefined, "and is not sent into the forest");
});

test("dying in the forest keeps the player at the section's checkpoint", async (t) => {
  const f = actor(t, { drawbridgeRepaired: true, firstBloodThresholdReached: true, firstBloodDefeated: true,
    nativeStage: 94, sotfa: { section: 1, complete: false } });
  PM.emitPlayerLogin({ player: f.p, username: f.p.getUsername() });
  tick();
  f.p.moveTo(new core.Location(2958, 7860, 0)); tick();
  const event = { player: f.p, preventDeath: false };
  PM.emitPlayerBeforeDeath?.(event);
  assert.equal(event.preventDeath, true);
  assert.deepEqual(here(f), [2961, 7850, 0]);
  assert.equal(f.p.getHitpoints(), 99);
});

test("an odd tree hits on the first tick beside it, then every 5 ticks, with its attack and the player's block", async (t) => {
  const f = actor(t, { drawbridgeRepaired: true, firstBloodThresholdReached: true, firstBloodDefeated: true,
    nativeStage: 94, sotfa: { section: 2, complete: false } });
  PM.emitPlayerLogin({ player: f.p, username: f.p.getUsername() });
  tick();
  const tree = owned(f, 16239).find((npc) => npc.getLocation().getX() === 2977 && npc.getLocation().getY() === 7902);
  assert.ok(tree, "the odd tree at 2977,7902 (the recording's)");
  const treeAnims = [], playerAnims = [];
  t.mock.method(tree, "performAnimation", (anim) => { treeAnims.push([core.World.getProcessCycle(), anim.getId()]); });
  const perform = f.p.performAnimation.bind(f.p);
  t.mock.method(f.p, "performAnimation", (anim) => { playerAnims.push([core.World.getProcessCycle(), anim.getId()]); return perform(anim); });
  const hits = [];
  const step = () => { const hp = f.p.getHitpoints(); tick(); if (f.p.getHitpoints() < hp) hits.push([core.World.getProcessCycle(), hp - f.p.getHitpoints()]); };
  // As recorded: the run ends at 2976,7902 (19842); the tree hits on the next tick (19843), then 19848, 19853.
  f.p.moveTo(new core.Location(2974, 7902, 0)); step();
  f.p.moveTo(new core.Location(2976, 7902, 0));
  const arrived = core.World.getProcessCycle() + 1;
  step();
  assert.deepEqual(hits, [], "judged from where the player stood as the tick began");
  for (let i = 0; i < 11; i++) step();
  assert.deepEqual(hits, [[arrived + 1, 6], [arrived + 6, 6], [arrived + 11, 6]], JSON.stringify(hits));
  assert.deepEqual(treeAnims, hits.map(([cycle]) => [cycle, 14277]), "tree_darkwood01_attacking01 on each hit's tick");
  const block = f.p.getBlockAnim();
  assert.deepEqual(playerAnims.filter(([, id]) => id === block).map(([cycle]) => cycle), hits.map(([cycle]) => cycle),
    "the player's block (4177, the defender's, in the recording) on each hit's tick");

  // Away and back (20212, away, back 20219): its own clock, so the return hits at once once 5 ticks have passed.
  const last = hits[hits.length - 1][0];
  f.p.moveTo(new core.Location(2981, 7903, 0));
  for (let i = 0; i < 5; i++) step();
  assert.equal(hits.length, 3, "nothing while away");
  f.p.moveTo(new core.Location(2979, 7904, 0)); step();
  step();
  assert.equal(hits.length, 4);
  assert.ok(hits[3][0] - last > 5, `back beside it: hit on the first tick (${hits[3][0] - last} ticks after the last)`);
  assert.equal(hits[3][1], 6);
});

test("a serpent that sees the player bites with the lash message and the 5 lands a tick later", async (t) => {
  const f = actor(t, { drawbridgeRepaired: true, firstBloodThresholdReached: true, firstBloodDefeated: true,
    nativeStage: 94, sotfa: { section: 6, complete: false } });
  PM.emitPlayerLogin({ player: f.p, username: f.p.getUsername() });
  tick(2);
  const serpent = owned(f, 16238)[0];
  assert.ok(serpent);
  serpent.setScriptedMovement?.(true); serpent.getMovementQueue().reset();
  f.p.moveTo(new core.Location(serpent.getLocation().getX(), serpent.getLocation().getY() - 1, 0)); tick();
  serpent.setWalkingDirection(core.Direction.fromDeltas(0, -1)); tick();
  const bites = [];
  t.mock.method(serpent, "performAnimation", (anim) => { bites.push([core.World.getProcessCycle(), anim.getId()]); });
  const hp = f.p.getHitpoints();
  let lashTick = null, hitTick = null;
  await f.c.dispatch([{ type: "npc_option", index: serpent.getIndex(), clickType: 1 }]);
  for (let i = 0; i < 8; i++) {
    tick();
    const now = core.World.getProcessCycle();
    if (lashTick == null && f.messages.some((m) => m.includes("The serpent sees you coming and lashes out!"))) lashTick = now;
    if (hitTick == null && f.p.getHitpoints() < hp) hitTick = now;
  }
  assert.ok(lashTick != null, f.messages.slice(-5).join(" | "));
  assert.deepEqual(bites, [[lashTick, 14159]], "vampyrium_blood_serpent_bite with the message (21034/21061)");
  assert.equal(hitTick, lashTick + 1, "the damage a tick later (21035/21062)");
  assert.equal(f.p.getHitpoints(), hp - 5);
});
