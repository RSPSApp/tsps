// Run after `yarn build`: node --test tests/taverley-key-doors.test.cjs
// Taverley Dungeon's key doors and Velrak as rsprox 5fbe0e5802594c26bc370ccee2875537 (rev 243) has them; its ticks are in
// the test names. Real engine: every plugin loaded, a real Player, the world's own locs, native client messages.
process.env.DISABLE_PLAYER_BOTS = "1";
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

const [JAIL_KEY, DUSTY_KEY] = [1591, 1590];
const [CELL_DOOR, DUSTY_GATE, INVISWALL, OPEN_LEAF] = [2631, 2623, 38848, 37];
let core, next = 9700;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  for (const [x, y] of [[2931, 9690], [2924, 9803]]) core.RegionManager.loadMapFiles(x, y);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, at) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername("taverley" + p.getIndex()); p.setRegistered(true); p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(...at)); p.needsPlacement = false;
  const f = { p, c: new ClientConnection(channel), log: [], tick: 0, heads: {}, words: {}, item: [] };
  f.c.player = p;
  const send = p.sendMessage.bind(p), sender = p.getPacketSender(), sound = sender.sendSoundEffect.bind(sender);
  p.sendMessage = (text, ...rest) => { f.log.push([f.tick, text]); return send(text, ...rest); };
  sender.sendSoundEffect = (id, ...rest) => { f.log.push([f.tick, id]); return sound(id, ...rest); };
  for (const [name, record] of [
    ["sendInterfaceAnimation", (uid, animation) => { f.heads[uid] = animation; }],
    ["sendString", (text, uid) => { f.words[uid] = text; }],
    ["sendItemOnInterfaces", (_uid, item, zoom) => { f.item = [item, zoom]; }],
  ]) {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => { record(...args); return original(...args); };
  }
  t.after(() => { core.TaskManager.cancelTasks(p); core.TaskManager.cancelTasks(p.getIndex()); p.getDialogueManager().reset(); p.setRegistered(false); });
  return f;
}

/** One server tick, in the server's order: tasks, then the player's packets, movement and walk-to. */
function tick(f) {
  f.tick++;
  core.TaskManager.process();
  f.c.processTurnPackets();
  const queue = f.p.getMovementQueue();
  queue.beginCycle(); queue.processEntityPursuit(); if (queue.hasPendingWork()) queue.process();
  core.TaskManager.processWalkTo(f.p.getIndex());
}
const [NPC_HEAD, PLAYER_HEAD] = [(231 << 16) | 2, (217 << 16) | 2];
/** What the chatbox shows: who with which head and words (as the client breaks them), a menu's options, or an item box's item, zoom and words. */
function box(f) {
  const group = f.p.getPacketSender().getChatboxGroupId();
  if (group === 219) return core.MultiChatboxPrompt.getPending(f.p).options;
  if (group === 193) return [group, ...f.item, f.words[(193 << 16) | 2]];
  return [group, f.heads[group === 217 ? PLAYER_HEAD : NPC_HEAD], core.ChatTextLayout.wrap(f.words[(group << 16) | 6]).join("<br>")];
}
async function answer(f, option = null) {
  const group = f.p.getPacketSender().getChatboxGroupId();
  const childIndex = option === null ? (group === 193 ? 0 : -1) : box(f).indexOf(option) + 1;
  const widgetId = option !== null ? core.MultiChatboxPrompt.OPTIONS_WIDGET_ID : (group << 16) | (group === 193 ? 0 : 5);
  await f.c.dispatch([{ type: "dialogue_continue", widgetId, childIndex }]);
  tick(f);
}
function velrak(t) {
  const npc = PM.spawnNpc({ id: 4925, x: 2932, y: 9689, z: 0, wanderRadius: 0 }, "TaverleyKeyDoors");
  t.after(() => PM.removeNpc(npc));
  return npc;
}
async function talkTo(f, npc) {
  await f.c.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: 1 }]);
  for (let i = 0; i < 4 && f.p.getPacketSender().getChatboxGroupId() < 0; i++) tick(f);
}
const where = (f) => [f.p.getLocation().getX(), f.p.getLocation().getY()];
const loc = (id, [x, y]) => core.MapObjects.get(id, new core.Location(x, y, 0), null);
const open = (id, [x, y]) => ({ type: "object_option", id, x, y, clickType: 1 });
const use = (f, itemId, id, [x, y]) => ({ type: "inventory_use_on", itemId, slot: f.p.getInventory().getItems().findIndex((item) => item.getId() === itemId), target: { kind: "loc", id, x, y, level: 0 } });

const VELRAKS_CELL = { id: CELL_DOOR, at: [2931, 9690], face: 3, leaf: [2931, 9689], leafFace: 0, out: [2931, 9690], in: [2931, 9689], key: JAIL_KEY, unlocks: "You unlock the door." };
const OTHER_CELL = { id: CELL_DOOR, at: [2931, 9694], face: 1, leaf: [2931, 9695], leafFace: 2, out: [2931, 9694], in: [2931, 9695], key: JAIL_KEY, unlocks: "You unlock the door." };
const GATE = { id: DUSTY_GATE, at: [2924, 9803], face: 0, leaf: [2923, 9803], leafFace: 1, out: [2924, 9803], in: [2923, 9803], key: DUSTY_KEY, unlocks: "You unlock the gate." };

/** Clicks the door from beside it: message, sound, locs and step on one tick, and the door back two ticks later. */
async function pass(f, door, packet, message, to) {
  const teleports = f.p.getTeleportSerial();
  f.log.length = 0;
  await f.c.dispatch([packet]);
  tick(f);
  const at = f.tick;
  assert.deepEqual(f.log, [[at, message], [at, 71]]);
  assert.deepEqual(where(f), to, "stepped through on that tick");
  assert.equal(f.p.getTeleportSerial(), teleports, "walked, not teleported");
  assert.equal(loc(door.id, door.at), null);
  assert.deepEqual([loc(INVISWALL, door.at)?.getFace(), loc(OPEN_LEAF, door.leaf)?.getFace()], [door.face, door.leafFace]);
  tick(f);
  assert.equal(loc(door.id, door.at), null, "open for two ticks");
  tick(f);
  assert.equal(loc(door.id, door.at)?.getFace(), door.face, "shut again");
  assert.ok(!loc(INVISWALL, door.at) && !loc(OPEN_LEAF, door.leaf));
}

for (const [name, door] of [["Velrak's cell [655-657, 694-696]", VELRAKS_CELL], ["the other cell (not recorded)", OTHER_CELL]]) {
  test(`${name}: the jail key lets the player in, and out needs none`, async (t) => {
    const f = actor(t, [...door.out, 0]);
    f.p.getInventory().add(new core.Item(JAIL_KEY, 1), false);
    await pass(f, door, use(f, JAIL_KEY, door.id, door.at), door.unlocks, door.in);
    await pass(f, door, open(door.id, door.at), "The door locks shut behind you.", door.out);
    await pass(f, door, open(door.id, door.at), door.unlocks, door.in);
    assert.equal(f.p.getInventory().getAmount(JAIL_KEY), 1, "the key is kept");
    await pass(f, door, use(f, JAIL_KEY, door.id, door.at), "The door locks shut behind you.", door.out);
    await pass(f, door, open(door.id, door.at), door.unlocks, door.in);
    f.p.getInventory().deleteNumber(JAIL_KEY, 1);
    await pass(f, door, open(door.id, door.at), "The door locks shut behind you.", door.out);
  });
}

test("the dusty gate opens as the player steps through [775-778]", async (t) => {
  const f = actor(t, [2924, 9803, 0]);
  f.p.getInventory().add(new core.Item(DUSTY_KEY, 1), false);
  await pass(f, GATE, open(GATE.id, GATE.at), GATE.unlocks, GATE.in);
  await pass(f, GATE, open(GATE.id, GATE.at), GATE.unlocks, GATE.out);
  await pass(f, GATE, use(f, DUSTY_KEY, GATE.id, GATE.at), GATE.unlocks, GATE.in);
});

test("walked up to, the dusty gate opens the tick after the arrival [775-776]", async (t) => {
  const f = actor(t, [2926, 9803, 0]);
  f.p.getInventory().add(new core.Item(DUSTY_KEY, 1), false);
  await f.c.dispatch([open(GATE.id, GATE.at)]);
  let arrived;
  for (let i = 0; i < 8 && !f.log.length; i++) {
    tick(f);
    if (arrived === undefined && f.p.getLocation().getX() === 2924) arrived = f.tick;
  }
  assert.deepEqual(f.log[0], [arrived + 1, GATE.unlocks]);
  assert.deepEqual(where(f), GATE.in);
  tick(f); tick(f);
});

test("without the key, or with the other one, each door stays shut", async (t) => {
  for (const door of [VELRAKS_CELL, OTHER_CELL, GATE]) {
    const f = actor(t, [...door.out, 0]);
    const wrong = door.key === JAIL_KEY ? DUSTY_KEY : JAIL_KEY;
    f.p.getInventory().add(new core.Item(wrong, 1), false);
    f.p.getBank(0).add(new core.Item(door.key, 1), false);
    for (const [packet, answer] of [[open(door.id, door.at), "The door is locked."], [use(f, wrong, door.id, door.at), "Nothing interesting happens."]]) {
      f.log.length = 0;
      await f.c.dispatch([packet]);
      for (let i = 0; i < 4; i++) tick(f);
      assert.deepEqual(f.log.map((entry) => entry[1]), [answer]);
      assert.ok(loc(door.id, door.at));
      assert.deepEqual(where(f), door.out);
    }
  }
});

/** One tick of the world for both: the tasks once, then each player's turn. */
function tickBoth(...actors) {
  core.TaskManager.process();
  for (const f of actors) {
    f.tick++;
    f.c.processTurnPackets();
    const queue = f.p.getMovementQueue();
    queue.beginCycle(); queue.processEntityPursuit(); if (queue.hasPendingWork()) queue.process();
    core.TaskManager.processWalkTo(f.p.getIndex());
  }
}

const LOCKED = "The door is locked.", UNREACHED = "I can't reach that!";
/** Whether a one-tick move is an ordinary step (or a run of two) or the one straight through the doorway. */
function legal(door, [fromX, fromY], [toX, toY]) {
  const doorway = [door.out, door.in].map(String), step = [[fromX, fromY], [toX, toY]].map(String);
  return String([fromX, fromY]) === String([toX, toY]) || step.every((tile) => doorway.includes(tile))
    || core.RegionManager.canMove(fromX, fromY, toX, toY, 0, 1, 1, null);
}
/** Runs `ticks`, asking of every move of `f` that it goes through no wall and takes a tile at a time. */
function runLegally(f, door, ticks, label, ...others) {
  for (let i = 0; i < ticks; i++) {
    const from = where(f);
    tickBoth(...others, f);
    const to = where(f);
    assert.ok(Math.max(Math.abs(to[0] - from[0]), Math.abs(to[1] - from[1])) <= 1, `${label}: ${from} to ${to}`);
    assert.ok(legal(door, from, to), `${label}: ${from} to ${to} goes through a wall`);
  }
}

/** Where a second player stands -> what Open on the leaf does without the key and with it: [messages, through]. */
const STAY = [[], false], THROUGH = [[], true], REFUSED = [[LOCKED], false], BLOCKED = [[UNREACHED], false];
const AT_THE_LEAF = [
  [GATE, [2923, 9803], REFUSED, THROUGH], [GATE, [2923, 9804], REFUSED, STAY], [GATE, [2924, 9803], BLOCKED, BLOCKED],
  [VELRAKS_CELL, [2931, 9689], THROUGH, THROUGH], [VELRAKS_CELL, [2930, 9689], STAY, STAY], [VELRAKS_CELL, [2931, 9690], BLOCKED, BLOCKED],
  [OTHER_CELL, [2931, 9695], THROUGH, THROUGH], [OTHER_CELL, [2932, 9695], STAY, STAY], [OTHER_CELL, [2931, 9696], STAY, STAY],
  [OTHER_CELL, [2931, 9694], BLOCKED, BLOCKED],
];
for (const [door, from, without, withKey] of AT_THE_LEAF) for (const [key, [messages, through]] of [[false, without], [true, withKey]]) {
  test(`the open leaf of ${door.id} at ${door.at}, clicked from ${from} ${key ? "with" : "without"} the key: ${through ? "straight through the doorway" : messages[0] ?? "nothing"}`, async (t) => {
    const opener = actor(t, [...door.out, 0]), other = actor(t, [...from, 0]);
    opener.p.getInventory().add(new core.Item(door.key, 1), false);
    if (key) other.p.getInventory().add(new core.Item(door.key, 1), false);
    await opener.c.dispatch([open(door.id, door.at)]);
    tickBoth(opener, other);
    assert.ok(loc(OPEN_LEAF, door.leaf));
    await other.c.dispatch([open(OPEN_LEAF, door.leaf)]);
    runLegally(other, door, 6, "the leaf", opener);
    assert.deepEqual(where(other), through ? door.out : from);
    assert.deepEqual(where(opener), door.in);
    assert.deepEqual(other.log.map((entry) => entry[1]), messages);
    assert.equal(loc(door.id, door.at)?.getFace(), door.face, "shut again");
    // The door itself then answers as ever, from the same tile: the key in or out, and out of a cell without one.
    if (through) return;
    other.log.length = 0;
    await other.c.dispatch([open(door.id, door.at)]);
    runLegally(other, door, 8, "the door", opener);
    const outside = String(from) === String(door.out), leaves = !outside && door !== GATE;
    const passes = key || leaves;
    if (passes) assert.deepEqual(where(other), outside ? door.in : door.out);
    else assert.notDeepEqual(where(other), outside ? door.in : door.out);
    assert.deepEqual(other.log.map((entry) => entry[1]), passes ? [leaves ? "The door locks shut behind you." : door.unlocks, 71] : [LOCKED]);
  });
}

test("a league's key-door deed is told once a key opens a door, and not on the way out of a cell", async (t) => {
  const f = actor(t, [...VELRAKS_CELL.out, 0]), told = [];
  const emit = PM.emitCustomEvent;
  PM.emitCustomEvent = function (name, event) { if (name === "taverley-dungeon:key-door") told.push(event.key); return emit.call(this, name, event); };
  t.after(() => { PM.emitCustomEvent = emit; });
  f.p.getInventory().add(new core.Item(JAIL_KEY, 1), false);
  await pass(f, VELRAKS_CELL, use(f, JAIL_KEY, CELL_DOOR, VELRAKS_CELL.at), VELRAKS_CELL.unlocks, VELRAKS_CELL.in);
  await pass(f, VELRAKS_CELL, open(CELL_DOOR, VELRAKS_CELL.at), "The door locks shut behind you.", VELRAKS_CELL.out);
  await pass(f, VELRAKS_CELL, open(CELL_DOOR, VELRAKS_CELL.at), VELRAKS_CELL.unlocks, VELRAKS_CELL.in);
  assert.deepEqual(told, ["JAIL_KEY", "JAIL_KEY"]);
});

test("Velrak's words, chat heads and item box, and the key comes with the box [660-691]", async (t) => {
  const f = actor(t, [2931, 9689, 0]);
  await talkTo(f, velrak(t));
  assert.deepEqual(box(f), [231, 568, "Thank you for rescuing me! It isn't very comfy in this<br>cell!"]);
  await answer(f);
  assert.deepEqual(box(f), ["So... do you know anywhere good to explore?", "Do I get a reward?"]);
  await answer(f, "So... do you know anywhere good to explore?");
  assert.deepEqual(box(f), [217, 554, "So... do you know anywhere good to explore?"]);
  await answer(f);
  assert.deepEqual(box(f), [231, 612, "Well, this dungeon was quite good to explore ...until I<br>got captured, anyway. I was given a key to an inner<br>part of this dungeon by a mysterious cloaked stranger!"]);
  await answer(f);
  assert.deepEqual(box(f), [231, 612, "It's rather tough for me to get that far into the<br>dungeon however... I just keep getting captured! Would<br>you like to give it a go?"]);
  await answer(f);
  assert.deepEqual(box(f), ["Yes please!", "No, it's too dangerous for me too."]);
  await answer(f, "Yes please!");
  assert.deepEqual(box(f), [217, 567, "Yes please!"]);
  assert.equal(f.p.getInventory().getAmount(DUSTY_KEY), 0);
  await answer(f);
  assert.deepEqual(box(f), [193, DUSTY_KEY, 400, "Velrak reaches somewhere mysterious and passes you a key."]);
  assert.equal(f.p.getInventory().getAmount(DUSTY_KEY), 1);
  await answer(f);
  assert.equal(f.p.getPacketSender().getChatboxGroupId(), -1);
});

test("Velrak's other option goes on to its transcript lines", async (t) => {
  const f = actor(t, [2931, 9689, 0]);
  await talkTo(f, velrak(t));
  await answer(f);
  await answer(f, "Do I get a reward?");
  assert.match(box(f)[2], /^Do I get a reward\? For freeing you and all/);
  await answer(f);
  assert.match(box(f)[2], /^Well\.\.\. not really\.\.\./);
});
