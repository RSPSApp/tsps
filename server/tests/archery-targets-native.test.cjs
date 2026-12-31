// Run after `yarn build`: node --test tests/archery-targets-native.test.cjs
// Real Target locs, ClientConnection object_option packets and the loaded ArcheryCompetition plugin.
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
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const Session = require("../plugins/minigames/archerycompetition/Session.ArcheryCompetition");

const TARGET = 11663;
const SHOOTING_TILE = [2681, 3426, 0];
let core, nextIndex = 9960;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...SHOOTING_TILE);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, at) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(nextIndex++);
  player.setUsername(`archtarget${player.getIndex()}`);
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.getSkillManager().setMaxLevel(core.Skill.RANGED, 60).setCurrentLevel(core.Skill.RANGED, 60);
  player.setLocation(new core.Location(...at));
  player.needsPlacement = false;
  const connection = new ClientConnection(channel);
  connection.player = player;
  const messages = [];
  const packetSender = player.getPacketSender();
  t.mock.method(packetSender, "sendMessage", (text) => { messages.push(String(text)); return packetSender; });
  t.mock.method(packetSender, "sendTypedMessage", (_type, text) => { messages.push(String(text)); return packetSender; });
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player);
    core.TaskManager.cancelTasks(player.getIndex());
  });
  return { player, connection, messages };
}

function tick(f, count = 1) {
  for (let i = 0; i < count; i++) {
    core.World.processCycle++;
    core.TaskManager.process();
    f.connection.processTurnPackets();
    f.player.getMovementQueue().process();
    core.TaskManager.processWalkTo(f.player.getIndex());
    f.player.getSession().flushClient(core.World.processCycle);
    f.player.resetUpdating();
  }
}

async function fire(f, object) {
  await f.connection.dispatch([{ type: "object_option", id: TARGET,
    x: object.getLocation().getX(), y: object.getLocation().getY(), action: "Fire-at" }]);
  tick(f, 25);
}

function targetAt(x, y) {
  const object = core.MapObjects.get(TARGET, new core.Location(x, y, 0), null);
  assert.ok(object, `stock target ${TARGET} at ${x},${y}`);
  return object;
}

const PEN_TILE = [2672, 3420, 0];
const where = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];

function startRound(f) {
  f.player.getInventory().add(new core.Item(core.ItemIdentifiers.COINS, 200), false);
  f.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(841, 1));
  assert.equal(Session.startRound(f.player), true);
  // The player wields the judge's arrows, as in 1003245 tick 155.
  f.player.getInventory().deleteNumber(core.ItemIdentifiers.BRONZE_ARROW, 10);
  f.player.getEquipment().setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(core.ItemIdentifiers.BRONZE_ARROW, 10));
}

const worn = (f) => f.player.getEquipment().getItems()[core.Equipment.AMMUNITION_SLOT]?.getAmount?.() ?? 0;

test("a native Fire-at click outside a round answers in place", async (t) => {
  const f = actor(t, [2673, 3426, 0]); // 1003245 tick 42
  const before = where(f);
  await fire(f, targetAt(2679, 3426));
  assert.ok(f.messages.includes("Maybe you should ask before using those."), `messages=${JSON.stringify(f.messages)}`);
  assert.deepEqual(where(f), before, "the click doesn't walk toward the target");
});

test("in a round, Fire-at from behind the hay bales shoots where the player stands (the report: it ran up to the target)", async (t) => {
  const f = actor(t, PEN_TILE);
  const strings = {};
  const sender = f.player.getPacketSender();
  const sendString = sender.sendString.bind(sender);
  t.mock.method(sender, "sendString", (text, id, ...rest) => { strings[id] = text; return sendString(text, id, ...rest); });
  startRound(f);
  await fire(f, targetAt(2679, 3426));
  assert.deepEqual(where(f), PEN_TILE.slice(0, 2), "no step toward the target (1003245 ticks 157-197)");
  assert.equal(worn(f), 9, "one worn arrow used");
  assert.ok(f.messages.includes("You carefully aim at the target..."));
  assert.equal(Session.sessionOf(f.player).shots, 1, "the result landed");
  assert.ok(["Missed!", "Hit Black!", "Hit Blue!", "Hit Red!", "Hit Yellow!", "Bulls-Eye!"].includes(strings[(325 << 16) | 123]),
    `the Target View caption: ${strings[(325 << 16) | 123]}`);
  assert.equal(sender.getVarp?.(156) ?? 2, 2, "targetcount");
});

test("in a round, Fire-at from beside the targets is refused: behind the hay bales", async (t) => {
  const f = actor(t, [2681, 3429, 0]);
  startRound(f);
  await fire(f, targetAt(2679, 3428));
  assert.ok(f.messages.includes("You should probably be behind the hay bales."), `messages=${JSON.stringify(f.messages)}`);
  assert.equal(worn(f), 10, "nothing shot");
});

test("a target out of sight from the pen is walked to, as live (1003245 ticks 204-213)", async (t) => {
  const f = actor(t, PEN_TILE);
  startRound(f);
  await fire(f, targetAt(2682, 3425));
  assert.deepEqual(where(f), [2681, 3429], "the same tile live stopped on");
  assert.ok(f.messages.includes("I can't reach that!"), `messages=${JSON.stringify(f.messages)}`);
  assert.equal(worn(f), 10, "nothing shot");
});

const MAIN = (161 << 16) | 16;
async function launch(t) {
  const f = actor(t, PEN_TILE);
  startRound(f);
  await f.connection.dispatch([{ type: "object_option", id: TARGET, x: 2679, y: 3426, action: "Fire-at" }]);
  for (let i = 0; i < 5 && !Session.sessionOf(f.player)?.pending; i++) tick(f);
  assert.ok(Session.sessionOf(f.player)?.pending);
  return f;
}

function play(player) {
  player.getPacketSender().forgetClosedSubInterfaces();
  player.getDialogueManager().refreshCurrent();
  PM.emitCustomEvent("gameframe:ready", { player });
}

for (const redraw of [false, true]) {
  test("a movement hold does not take a flying arrow's score" + (redraw ? " across Play" : ""), async t => {
    const f = await launch(t), { player } = f;
    require("../plugins/skills/agility/ObstacleRunner.Agility").run({ player }, [{ wait: 2 }]);
    if (redraw) play(player);
    tick(f);
    assert.equal(player.getMovementQueue().isMovementBlocked(), true);
    tick(f, 4);
    assert.equal(Session.sessionOf(player).shots, 1);
    assert.equal(worn(f), 9);
  });
}

const send = (f, ...frames) => f.connection.dispatch(frames.flatMap(hex => decodeClientPackets(Buffer.from(hex, "hex"))));
// The client's own frames.
const STATS = "5b01830001ffffffff01"; // IF_BUTTONX on the worn-items tab's equipment stats button (387:1)
const KEPT = "5b01830005ffffffff01"; // the same on items kept on death (387:5)
const SETTINGS = "1700740020ffffffff"; // IF_BUTTON1 on the settings tab's All Settings button (116:32)
const CLOSE = "37"; // IF_CLOSE
const STEP = "100ddc000aef8000"; // MOVE_GAMECLICK to 2671,3420, one tile west inside the pen
const FIRE = "60f70a620d002d0f"; // OPLOC1 (Fire-at) on the target at 2679,3426

const opened = (hex, id) => async f => {
  await send(f, hex);
  tick(f);
  assert.equal(f.player.getInterfaceId(), id);
  await send(f, CLOSE);
  tick(f);
  assert.equal(f.player.getInterfaceId(), -1);
};
for (const [reason, interrupt] of [
  ["equipment stats opened and closed", opened(STATS, 84)],
  ["items kept on death opened and closed", opened(KEPT, 4)],
  ["All Settings opened and closed", opened(SETTINGS, 134)],
  ["a step inside the pen", async f => { await send(f, STEP); tick(f); assert.deepEqual(where(f), [2671, 3420]); }],
  ["a teleport begun and cancelled", ({ player }) => { player.setTeleporting(true); player.setTeleporting(false); }],
  ["a forced move that has already ended", ({ player }) => { player.setForceMovement({}); player.setForceMovement(null); }],
  ["an identical replacement bow", ({ player }) => player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(841))],
  ["an amount prompt", ({ player }) => player.getPacketSender().sendEnterAmountPrompt("How many?")],
  ["the player's tasks cancelled", ({ player }) => core.TaskManager.cancelTasks(player)],
  ["a boost that ran out", ({ player }) => player.getSkillManager().setCurrentLevel(core.Skill.RANGED, 39)],
]) {
  test("a paid round goes on after " + reason + " while an arrow flies", async t => {
    const f = await launch(t), round = Session.sessionOf(f.player);
    await interrupt(f);
    tick(f, 4);
    assert.ok(Session.sessionOf(f.player) === round);
    assert.deepEqual([round.shots, round.pending, worn(f)], [1, false, 9]);
    assert.equal(f.player.getInterfaceId(), 325);
    await send(f, FIRE);
    tick(f, 6);
    assert.deepEqual([round.shots, worn(f)], [2, 8]);
  });
}

test("a flying arrow does not score for a dead player", async t => {
  const f = await launch(t);
  const xp = () => f.player.getSkillManager().getExperience(core.Skill.RANGED);
  const before = xp();
  f.player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 0);
  tick(f, 4);
  assert.equal(Session.sessionOf(f.player), null);
  assert.equal(worn(f), 0);
  assert.equal(xp(), before);
  assert.equal(f.player.getPacketSender().getSubInterfaceAt(MAIN), undefined);
});

test("a talk with the Judge opened while an arrow flies stays open, and the shot scores", async t => {
  const f = await launch(t);
  require("../plugins/minigames/archerycompetition/Judge.ArcheryCompetition").say(f.player, "Good luck!");
  tick(f, 4);
  assert.equal(Session.sessionOf(f.player).shots, 1);
  assert.equal(f.player.getDialogueManager().getCurrent()?.getText(), "Good luck!");
});

test("a bank covering a shot keeps its mount, and the shot scores", async t => {
  const f = await launch(t);
  const sender = f.player.getPacketSender();
  sender.sendInterface(12);
  const bank = sender.getSubInterfaceAt(MAIN);
  tick(f, 4);
  assert.ok(sender.getSubInterfaceAt(MAIN) === bank);
  assert.equal(Session.sessionOf(f.player).shots, 1);
});

for (const [who, prepare] of [
  ["with experience locked", p => p.setAttribute("skills:xp-locked", true)],
  ["with 200 million Ranged experience", p => p.getSkillManager().setExperience(core.Skill.RANGED, core.SkillManager.MAX_EXPERIENCE)],
  ["whose boost to 40 ran out after paying", p => p.getSkillManager().setCurrentLevel(core.Skill.RANGED, 39)],
]) {
  test("a player " + who + " can shoot the round they paid for", async t => {
    const f = actor(t, PEN_TILE);
    startRound(f);
    prepare(f.player);
    await send(f, FIRE);
    tick(f, 6);
    assert.equal(worn(f), 9);
    assert.equal(Session.sessionOf(f.player).shots, 1);
  });
}

test("a panel that lets the player act stops neither the Judge nor a shot", async t => {
  const PANEL = 30998;
  core.CustomInterfaceRegistry.register({ groupId: PANEL, widgets: [], lifecycle: { persistOnWorldInteraction: true, blocksGameplay: false } });
  const f = actor(t, PEN_TILE), { player } = f;
  startRound(f);
  player.setInterfaceId(PANEL);
  player.getPacketSender().sendSubInterface(MAIN, PANEL, 0);
  require("../plugins/minigames/archerycompetition/Judge.ArcheryCompetition").say(player, "Good luck!");
  tick(f, 2);
  assert.equal(player.getDialogueManager().getCurrent()?.getText(), "Good luck!");
  await send(f, FIRE);
  tick(f, 6);
  assert.equal(Session.sessionOf(player).shots, 1);
  assert.equal(player.getInterfaceId(), PANEL);
  // A bank still refuses the talk.
  player.getPacketSender().sendInterface(12);
  require("../plugins/minigames/archerycompetition/Judge.ArcheryCompetition").say(player, "Good luck!");
  assert.equal(player.getDialogueManager().isActive(), false);
});

test("ending a round retires a flight before the next round's three ticks", async t => {
  const f = await launch(t);
  tick(f);
  Session.endRound(f.player);
  startRound(f);
  await f.connection.dispatch([{ type: "object_option", id: TARGET, x: 2679, y: 3426, action: "Fire-at" }]);
  tick(f, 2);
  assert.equal(Session.sessionOf(f.player).pending, true);
  assert.equal(Session.sessionOf(f.player).shots, 0);
  tick(f, 3);
  assert.equal(Session.sessionOf(f.player).shots, 1);
});

test("leaving closes only the original target view, including after Play", async t => {
  for (const replace of [0, 325, 12]) {
    const f = await launch(t);
    tick(f, 3);
    const sender = f.player.getPacketSender();
    assert.equal(sender.getSubInterfaceAt(MAIN)?.groupId, 325);
    const original = sender.getSubInterfaceAt(MAIN);
    sender.forgetClosedSubInterfaces();
    f.player.getDialogueManager().refreshCurrent();
    PM.emitCustomEvent("gameframe:ready", { player: f.player });
    assert.ok(sender.getSubInterfaceAt(MAIN) !== original);
    if (replace) sender.sendInterface(replace);
    const expected = replace ? sender.getSubInterfaceAt(MAIN) : undefined;
    PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    assert.ok(sender.getSubInterfaceAt(MAIN) === expected);
    assert.equal(f.player.getInterfaceId(), replace || -1);
  }
});

for (const group of [77, 12]) {
  test("overlay " + group + " survives cleanup without a phantom target view", async t => {
    const f = await launch(t), { player } = f, sender = player.getPacketSender();
    tick(f, 4);
    play(player);
    assert.equal(player.getInterfaceId(), 325);
    const overlay = sender.mountSubInterface(MAIN, group, 1);
    play(player);
    Session.endRound(player);
    assert.ok(sender.getSubInterfaceAt(MAIN) === overlay);
    assert.equal(player.getInterfaceId(), -1);
    sender.closeSubInterfaceMount(overlay);
    require("../plugins/minigames/archerycompetition/Judge.ArcheryCompetition").say(player, "Try again.");
    assert.equal(player.getDialogueManager().getCurrent()?.getText(), "Try again.");
  });
}

test("autosave excludes the loan without taking the live arrows", t => {
  const f = actor(t, PEN_TILE);
  startRound(f);
  const p = f.player, bag = p.getInventory();
  bag.add(new core.Item(core.ItemIdentifiers.BRONZE_ARROW, 4), false);
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const save = PlayerSave.fromPlayer(p);
  const equipment = save.getEquipment(), inventory = save.getInventory();
  assert.equal(equipment[core.Equipment.AMMUNITION_SLOT].getId(), -1);
  assert.equal(inventory[bag.getSlotForItemId(core.ItemIdentifiers.BRONZE_ARROW)].getAmount(), 4);
  assert.equal(worn(f), 10);
  assert.equal(Session.sessionOf(p).provided, 10);
});

test("two same-turn clicks use one arrow and disconnect stops the flight", async t => {
  const f = actor(t, PEN_TILE);
  startRound(f);
  const click = { type: "object_option", id: TARGET, x: 2679, y: 3426, action: "Fire-at" };
  await f.connection.dispatch([click, { ...click }]);
  for (let i = 0; i < 5 && !Session.sessionOf(f.player)?.pending; i++) tick(f);
  assert.equal(worn(f), 9);
  assert.equal(Session.sessionOf(f.player).pending, true);
  PM.emitPlayerDisconnect({ player: f.player, username: f.player.getUsername() });
  assert.equal(Session.sessionOf(f.player), null);
  assert.equal(worn(f), 0);
  tick(f, 4);
  assert.equal(f.player.getPacketSender().getSubInterfaceAt(MAIN), undefined);
});
