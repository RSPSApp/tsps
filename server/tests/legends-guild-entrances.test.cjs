// The Legends' Guild gate and doors for members and non-members, as live plays them (a member's capture of
// rev 242 and the capture "Legends' Quest", rev 243): the click shows both leaves as inviswall 38848 with the
// open leaves one tile north, plays the sound, steps the player one tile across and restores the leaves two
// ticks later, for every client in the scene. The ticks, the lines' order and the stages during the quest are
// in legends-quest-guild.test.cjs. Ticks in the comments are the capture "Legends' Quest"'s.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.BROWSER_HOST = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

let core;
let quest;
let next = 9600;
const COMPLETE = 75;
const MESBOX_TEXT = (229 << 16) | 3;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(2729, 3349);
  core.RegionManager.loadMapFiles(2729, 3373);
  PM.emitServerStartup({});
  quest = require("../plugins/quests/QuestRuntime").getRegisteredQuests().find((q) => q.key === "legends_quest");
  assert.ok(quest);
});
after(() => PM.emitServerShutdown({}));

/** `complete`: a member. `eligible`: the quest points and quests that let a player start. */
function actor(t, at, { complete = false, eligible = true } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("lg" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(at[0], at[1], 0));
  p.needsPlacement = false;
  if (complete) quest.setStage(p, COMPLETE);
  if (complete || eligible) {
    for (const key of ["family_crest", "heroes_quest", "shilo_village", "underground_pass", "waterfall_quest"]) {
      const q = require("../plugins/quests/QuestRuntime").getRegisteredQuests().find((q) => q.key === key);
      q.setStage(p, q.completionValue);
    }
    p.setAttribute("quest.points", 107);
  }
  const c = new ClientConnection(channel);
  c.player = p;
  const f = { p, c, messages: [], spam: [], boxes: [], log: [], n: 0 };
  const sender = p.getPacketSender();
  t.mock.method(sender, "sendMessage", (m) => { f.messages.push(m); return sender; });
  t.mock.method(sender, "sendTypedMessage", (type, m) => { if (type === core.ChatType.SPAM) f.spam.push(m); return sender; });
  const sendString = sender.sendString.bind(sender);
  t.mock.method(sender, "sendString", (text, uid, ...rest) => {
    if (uid === MESBOX_TEXT) f.boxes.push(String(text).replace(/<br>/g, " "));
    return sendString(text, uid, ...rest);
  });
  t.mock.method(sender, "sendSound", (id) => { f.log.push({ n: f.n, kind: "sound", id }); return sender; });
  t.mock.method(sender, "sendObject", (o) => { f.log.push({ n: f.n, kind: "show", id: o.getId() }); return sender; });
  t.mock.method(p.getSession(), "isTileInScene", () => true);
  t.mock.method(core.World, "forEachNetworkPlayer", (visit) => visit(p));
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p);
    core.TaskManager.cancelTasks(p.getIndex());
  });
  return f;
}

function tick(f, count) {
  for (let i = 0; i < count; i++) {
    f.n++;
    core.World.processCycle++;
    core.TaskManager.process();
    f.c.processTurnPackets();
    const q = f.p.getMovementQueue();
    q.beginCycle();
    q.processEntityPursuit();
    if (q.hasPendingWork()) q.process();
    core.TaskManager.processWalkTo(f.p.getIndex());
    f.p.resetUpdating();
  }
}

async function click(f, id, x, y) {
  await f.c.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
  tick(f, 5);
}
const where = (f) => [f.p.getLocation().getX(), f.p.getLocation().getY()];
const ENTRANCE_IDS = new Set([38848, 1573, 1574, 2391, 2392, 2896, 2897, 2898, 2899]);
const shown = (f) => f.log.filter((e) => e.kind === "show" && ENTRANCE_IDS.has(e.id)).map((e) => e.id);

// Real world membership and session scene ownership are essential here: a private
// test viewer or a direct logout hook would miss Player.onLogout's task cancellation.
function networkActor(t, x, y) {
  const channel = { kind: "websocket", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setUsername("lgnet" + next++);
  p.setLongUsername(core.Misc.stringToLongBigInt(p.getUsername()));
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(x, y, 0));
  assert.equal(core.World.getPlayers().add(p), true);
  p.setNeedsPlacement(false);
  quest.setStage(p, COMPLETE);
  p.getSession().setPlayer(p);
  p.getSession().flush(0);
  const c = new ClientConnection(channel);
  c.player = p;
  const f = { p, c, log: [], n: 0 };
  const sender = p.getPacketSender();
  const sendObject = sender.sendObject.bind(sender);
  t.mock.method(sender, "sendObject", (o) => {
    f.log.push({ kind: "show", id: o.getId() });
    return sendObject(o);
  });
  t.after(() => {
    if (p.isRegistered()) core.World.getPlayers().removes(p);
    tick(f, 6);
  });
  return f;
}

for (const [label, y, closed, open] of [
  ["gate", 3349, [2391, 2392], [1573, 1574]],
  ["building doors", 3373, [2896, 2897], [2898, 2899]],
]) {
  test(`${label} restore for an in-scene observer after the opener logs out`, async (t) => {
    const watcher = networkActor(t, 2728, y - 1);
    const opener = networkActor(t, 2728, y);
    assert.equal(watcher.p.getSession().isTileInScene(2728, y, 0), true);
    assert.equal(core.MapObjects.get(closed[0], new core.Location(2728, y, 0), null)?.getId(), closed[0]);
    await opener.c.dispatch([{ type: "object_option", id: closed[0], x: 2728, y, clickType: 1 }]);
    for (let i = 0; i < 5 && !shown(watcher).includes(open[0]); i++) tick(opener, 1);
    assert.deepEqual(shown(watcher), [38848, open[0], 38848, open[1]]);
    core.World.getPlayers().removes(opener.p);
    assert.equal(opener.p.isRegistered(), false);
    tick(watcher, 6);
    assert.deepEqual(shown(watcher), [38848, open[0], 38848, open[1], ...closed], "shared restoration survives normal logout and runs once");
    assert.equal(core.TaskManager.hasActiveTask(opener.p), false, "no player task retained after logout");
    assert.equal(core.MapObjects.get(closed[0], new core.Location(2728, y, 0), null)?.getId(), closed[0]);
    watcher.p.getMovementQueue().addSteps(new core.Location(2728, y + 1, 0));
    tick(watcher, 3);
    assert.ok(watcher.p.getLocation().getY() <= y, "the restored entrance remains closed to ordinary walking");
  });
}

test("the doors open for a member and step them into the guild (t8778)", async (t) => {
  const f = actor(t, [2728, 3373], { complete: true });
  await click(f, 2896, 2728, 3373);
  assert.deepEqual(where(f), [2728, 3374]);
  assert.deepEqual(f.spam, ["You push the huge Legends' Guild doors open."]);
  assert.deepEqual(f.log.filter((e) => e.kind === "sound").map((e) => e.id), [46]);
  assert.deepEqual(shown(f), [38848, 2898, 38848, 2899, 2896, 2897]);
});

test("the gate lets a member out, the guards saluting (t8763)", async (t) => {
  const f = actor(t, [2729, 3350], { complete: true });
  await click(f, 2392, 2729, 3349);
  assert.deepEqual(where(f), [2729, 3349]);
  assert.deepEqual(f.spam, ["The guards salute you as you walk past."]);
  assert.deepEqual(f.log.filter((e) => e.kind === "sound").map((e) => e.id), [71]);
  assert.deepEqual(shown(f), [38848, 1573, 38848, 1574, 2391, 2392]);
});

test("either gate guard (3951 or 3952) announces a member, evenly, and says both shouts (t8763-8764)", async (t) => {
  const guards = [3951, 3952].map((id) => {
    const npc = new core.NPC(id, new core.Location(id === 3951 ? 2726 : 2731, id === 3951 ? 3349 : 3348, 0));
    return { id, npc, said: [] };
  });
  t.mock.method(core.World, "getNpcsNear", () => guards.map((g) => g.npc));
  for (const g of guards) t.mock.method(g.npc, "forceChat", (text) => { g.said.push(text); });
  for (const [roll, id] of [[0.2, 3951], [0.7, 3952]]) {
    for (const g of guards) g.said.length = 0;
    t.mock.method(Math, "random", () => roll);
    const f = actor(t, [2729, 3350], { complete: true });
    await click(f, 2392, 2729, 3349);
    Math.random.mock.restore();
    assert.deepEqual(guards.filter((g) => g.said.length).map((g) => [g.id, g.said]),
      [[id, ["! ! ! Attention ! ! !", "Legends Guild Member Approaching!"]]]);
  }
});

for (const [label, eligible] of [["with the requirements", true], ["without the quest points and prerequisite quests", false]]) {
  test(`a non-member ${label}: the gate stays shut and a guard comes over (t158), the doors refuse with a messagebox (t343)`, async (t) => {
    const gate = actor(t, [2729, 3349], { eligible });
    await click(gate, 2392, 2729, 3349);
    assert.deepEqual(where(gate), [2729, 3349]);
    assert.deepEqual(shown(gate), []);
    assert.deepEqual(gate.messages.filter((m) => m.includes("guard")), ["A nearby guard approaches you..."]);
    assert.equal(gate.p.getDialogueManager().getCurrent()?.getText?.(), "Yes sir, how can I help you?");
    const doors = actor(t, [2728, 3373], { eligible });
    await click(doors, 2896, 2728, 3373);
    assert.deepEqual(where(doors), [2728, 3373]);
    assert.deepEqual(doors.boxes, ["You need to complete the Legends' quest before you can enter the Legends' Guild."]);
    assert.deepEqual(shown(doors), []);
  });
}

test("talking to a guard plays the two shouts unclicked, two ticks apart, then waits on Welcome", async (t) => {
  const f = actor(t, [2730, 3349], { complete: true });
  const guard = core.NPC.create(3951, new core.Location(2731, 3349, 0));
  const listed = core.World.getPlayers().add(f.p);
  // The test has no NPC-update cycle, so the guard is put in the player's view by hand.
  t.mock.method(f.p, "getLocalNpcs", () => [guard]);
  assert.equal(core.World.getNpcs().add(guard), true);
  t.after(() => { core.World.getNpcs().remove(guard); if (listed) core.World.getPlayers().remove(f.p); });
  const said = [];
  t.mock.method(guard, "forceChat", (text) => { said.push([f.n, text]); });
  const lines = [];
  const sender = f.p.getPacketSender();
  t.mock.method(sender, "sendString", (text, uid) => { if (uid >> 16 === 231 && (uid & 0xffff) !== 4) lines.push([f.n, uid & 0xffff, text]); return sender; });
  await f.c.dispatch([{ type: "npc_option", index: guard.getIndex(), clickType: 1 }]);
  tick(f, 8);
  const texts = lines.filter(([, c]) => c === 6).map(([n, , s]) => [n, s.replace(/<br>/g, " ")]);
  assert.deepEqual(texts.map(([, s]) => s), ["! ! ! Attention ! ! !", "Legends' Guild Member Approaching!", "Welcome sir! I hope you enjoy your time in the Legends' Guild."]);
  assert.deepEqual(said.map(([, s]) => s), ["! ! ! Attention ! ! !", "Legends' Guild Member Approaching!"]);
  assert.equal(texts[1][0] - texts[0][0], 2);
  assert.equal(texts[2][0] - texts[1][0], 2);
  assert.equal(said[0][0], texts[0][0], "chatbox and overhead on the same tick");
  // The held line writes the button and blanks it on the same tick: what counts is its last value.
  const byTick = new Map();
  for (const [n, c, s] of lines) if (c === 5) byTick.set(n, s);
  const continues = [...byTick.values()];
  assert.deepEqual(continues, ["", "", "Click here to continue"]);
});
