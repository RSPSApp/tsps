// After the server build, run with: node --test --test-concurrency=1 tests/sotfa-forest-lines.test.cjs
//
// The Blood Moon Rises: the end of First Blood into the Sotfa Forest (#8586), against the public recording
// rsprox_transcripts/239/04288.txt ticks 19501-19510: the player's "Ivan?" and "Veliaf?" play, then the ruined camp
// loads and "Prey" unlocks. A real Player and ClientConnection, the real World tick, cache, transcript and dialogue
// engine; every continue is a native packet. Supplied setup: the quest checkpoint at the end of First Blood.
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
const FOREST = "quest.the_blood_moon_rises.sotfa-forest";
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
  p.setUsername(`sotfalines${++serial}`); p.setLongUsername(core.Misc.stringToLongBigInt(p.getUsername()));
  p.setAttribute("bot-skip-persistence", true);
  p.setAutoRetaliate(false);
  assert.equal(core.World.getPlayers().add(p), true);
  for (const skill of [core.Skill.ATTACK, core.Skill.STRENGTH, core.Skill.DEFENCE, core.Skill.HITPOINTS,
    core.Skill.WOODCUTTING]) p.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  quest.setStage(p, 50);
  p.setAttribute(HUNT, hunt);
  p.moveTo(new core.Location(2712, 7840, 0));
  const f = { p, c, messages: [], varbits: new Map(), statements: [], items: [], lines: [] };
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
    f.lines.push(f.p.getDialogueManager().getCurrent()?.getText?.());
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

const camp = (f) => {
  const area = f.p.getArea();
  const at = area?.toSource ? area.toSource(f.p.getLocation()) : f.p.getLocation();
  return [at.getX(), at.getY(), at.getZ()];
};

test("after First Blood the player's \"Ivan?\" and \"Veliaf?\" play, then the camp loads and Prey unlocks", async (t) => {
  const f = actor(t, { drawbridgeRepaired: true, firstBloodThresholdReached: true, nativeStage: 92 });
  await endFirstBlood(f);
  const ivan = f.lines.findIndex((l) => /^Ivan\?$/.test(l ?? "")), veliaf = f.lines.findIndex((l) => /^Veliaf\?$/.test(l ?? ""));
  assert.ok(ivan >= 0 && veliaf > ivan, `the player's two lines, in order: ${f.lines.join(" | ")}`);
  assert.deepEqual(camp(f), [2960, 7820, 0], `the ruined camp's arrival tile (recorded tick 19510), at ${camp(f)}`);
  assert.equal(f.varbits.get(15464), 94, "native stage 94");
  assert.equal(f.varbits.get(15604), 1, "in_sotfa_forest_instance");
  assert.equal(f.varbits.get(15605), 0, "the camp is section 0");
  assert.ok(f.messages.some((m) => /unlocked a new music track: .*Prey/.test(m)), f.messages.join(" | "));
  assert.equal(f.p.getAttribute(FOREST)?.pending, undefined, "begun");
  assert.equal(quest.getStage(f.p), 50, "still the Blood Hunt chapter");
});

test("a chatbox closed before \"Veliaf?\" still takes the player into the forest camp", async (t) => {
  const f = actor(t, { drawbridgeRepaired: true, firstBloodThresholdReached: true, nativeStage: 92 });
  assert.equal(Runtime.startTranscript(api, f.p, core.NpcIdentifiers.LOWERNIEL_DRAKAN_2, PAGE, AFTER_DAMAGE), true);
  tick();
  for (let i = 0; i < 20 && !f.p.getAttribute(FOREST)?.pending; i++) {
    const group = f.p.getPacketSender().getChatboxGroupId();
    const child = { 193: 0, 229: 4, 11: 4, 217: 5, 231: 5 }[group];
    assert.ok(Number.isInteger(child), `native continuation for chatbox group ${group}`);
    await input(f, { type: "dialogue_continue", widgetId: (group << 16) | child, childIndex: group === 193 ? 0 : -1 }, 1);
  }
  assert.equal(f.p.getAttribute(FOREST)?.pending, true, "the forest is next");
  assert.equal(f.p.getDialogueManager().isActive(), true, "the last lines are still to play");
  assert.notDeepEqual(camp(f), [2960, 7820, 0], "not yet at the camp: it loads after \"Veliaf?\" (tick 19510)");
  f.p.getDialogueManager().reset();
  f.p.getPacketSender().sendInterfaceRemoval();
  tick(2);
  assert.deepEqual(camp(f), [2960, 7820, 0], `the ruined camp's arrival tile, at ${camp(f)}`);
  assert.equal(f.varbits.get(15604), 1, "in_sotfa_forest_instance");
  tick(3);
  assert.deepEqual(camp(f), [2960, 7820, 0], "begun once");
});
