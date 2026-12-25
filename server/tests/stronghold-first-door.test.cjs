// Run after `yarn build`: node --test tests/stronghold-first-door.test.cjs
// The first Gate of War of the Stronghold of Security greets everyone who goes in through it, and the words of all the doors
// (plugins/areas/strongholdofsecurity/Doors.StrongholdOfSecurity.js, plugins/areas/data/stronghold-of-security.json).
// Real engine: every plugin loaded, a real Player, real object_option, move and dialogue packets at the map's own doors, tick by tick.
// Recorded (rsprox.com): the greeting in 16 recordings, 18 times, among them 0da9d509c88d40948ac629dc13dc8a11 ticks 313-319 and
// again 1707-1713; the player's own line after it in 4 of them, 5cf2495e74c0457eb4f75c17825d697f ticks 714-723.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { ChatTextLayout } = require("../dist/game/model/dialogues/ChatTextLayout");
const Data = require("../plugins/areas/strongholdofsecurity/Data.StrongholdOfSecurity");
/** Every chatbox the Gate of War opened in those recordings, line breaks and all; the boxes of one speech together. */
const BOXES = require("./fixtures/stronghold-gate-of-war-boxes.json");

const [DOOR_CHAT, PLAYER_CHAT, MENU] = [231, 217, 219];
const BUSY = 12393;
const [HELLO, ENTER] = BOXES.slice(0, 2).map(([text]) => text.replaceAll("<br>", " "));
const SUCKED_IN = "Oh my! I just got sucked through that door... what a weird feeling! Still, I guess I should expect it as these evidently aren't your average kind of doors.... they talk and look creepy!";
/** The first door's leaves, between y 5239 outside and 5238 in the gap; its partner is between 5236 in the gap and 5235. */
const LEFT = { id: 19206, x: 1858, y: 5238 };
const RIGHT = { id: 19207, x: 1859, y: 5238 };
const SECOND = { id: 19206, x: 1858, y: 5235 };

let core;
let next = 9700;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  for (const y of [5232, 5240]) core.RegionManager.loadMapFiles(1856, y);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

/** A player just inside the entrance; `f.log` has what their client was told, with the tick. */
function actor(t, { x = 1858, y = 5239 } = {}) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("sosfirst" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(x, y, 0));
  p.needsPlacement = false;
  const c = new ClientConnection(channel);
  c.player = p;
  const f = { p, c, clock: 0, log: [] };
  const note = (what) => f.log.push(`${f.clock} ${what}`);
  const spy = (target, name, words) => {
    const original = target[name].bind(target);
    target[name] = (...args) => { const line = words(...args); if (line) note(line); return original(...args); };
  };
  spy(p, "performAnimation", (animation) => `anim ${animation.getId()}`);
  spy(p, "moveTo", (to) => `move ${to.getX()},${to.getY()}`);
  spy(p.getPacketSender(), "sendVarbit", (id, value) => (id === BUSY ? `busy ${value}` : null));
  spy(p.getPacketSender(), "sendSoundEffect", (id) => `sound ${id}`);
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
    core.TaskManager.cancelTasks(p);
  });
  return f;
}

/** One tick in World.process's order: tasks, then the player's packets, steps and reach, then the update sent to the client. */
function tick(f, times = 1) {
  for (let i = 0; i < times; i++) {
    f.clock++;
    core.World.processCycle++;
    core.TaskManager.process();
    f.c.processTurnPackets();
    f.p.getMovementQueue().process();
    core.TaskManager.processWalkTo(f.p.getIndex());
    f.p.needsPlacement = false;
  }
}

const at = (f) => `${f.p.getLocation().getX()},${f.p.getLocation().getY()}`;
const group = (f) => f.p.getPacketSender().getChatboxGroupId();
const text = (f) => {
  const entry = f.p.getDialogueManager().getCurrent();
  return String(entry?.text ?? entry?.getText?.() ?? "");
};
const click = (f, door) => f.c.dispatch([{ type: "object_option", id: door.id, x: door.x, y: door.y, clickType: 1 }]);
/** Continues the open line, and lets the tick that takes it run. */
async function proceed(f) {
  await f.c.dispatch([{ type: "dialogue_continue", widgetId: (group(f) << 16) | 5, childIndex: -1 }]);
  tick(f);
}

/** Clicks the first door from where the player stands and reads its greeting, up to the last continue. */
async function greeting(f, door = LEFT) {
  await click(f, door);
  for (let i = 0; i < 4 && !text(f); i++) tick(f);
  assert.equal(group(f), DOOR_CHAT);
  assert.equal(text(f), HELLO);
  await proceed(f);
  assert.equal(text(f), ENTER);
  assert.deepEqual(f.log, [], "nothing moves while the door speaks");
  f.clock = 0;
  await f.c.dispatch([{ type: "dialogue_continue", widgetId: (DOOR_CHAT << 16) | 5, childIndex: -1 }]);
}

/** Up the ladder and down again: back in front of the first door. */
function outside(f, x = 1858, y = 5239) {
  f.p.setLocation(new core.Location(x, y, 0));
  tick(f, 2);
  f.log.length = 0;
}

test("as recorded: the first door greets, pulls the player in, and the first time they say what they think of it", async (t) => {
  const f = actor(t);
  await greeting(f);
  tick(f);
  assert.deepEqual(f.log, ["1 busy 1", "1 anim 4282", "1 sound 2858"]);
  assert.equal(text(f), "", "the chatbox closes on the last continue");
  tick(f);
  assert.deepEqual(f.log.slice(3), ["2 move 1858,5238", "2 anim 4283"], "appears on the tick of the move");
  tick(f);
  assert.deepEqual(f.log.slice(5), ["3 busy 0"]);
  assert.equal(group(f), PLAYER_CHAT);
  assert.equal(text(f), SUCKED_IN);
  assert.equal(at(f), "1858,5238");
  await proceed(f);
  assert.equal(text(f), "");
  assert.equal(f.p.getMovementQueue().isMovementBlocked(), false);
});

test("as recorded: every later visit is greeted too, and the player has nothing more to say", async (t) => {
  const f = actor(t);
  await greeting(f);
  tick(f, 3);
  assert.equal(text(f), SUCKED_IN);
  await proceed(f);
  // The other leaf, after a relog: the save knows the player has been in.
  const saved = PlayerSave.fromPlayer(f.p);
  const again = actor(t, { x: 1859 });
  saved.applyToPlayer(again.p);
  outside(again, 1859);
  await greeting(again, RIGHT);
  tick(again, 2);
  assert.deepEqual(again.log, ["1 busy 1", "1 anim 4282", "1 sound 2858", "2 move 1859,5238", "2 anim 4283", "2 busy 0"]);
  assert.equal(again.p.getMovementQueue().isMovementBlocked(), false, "free to go on the tick of the move");
  tick(again, 3);
  assert.equal(text(again), "");
  assert.equal(at(again), "1859,5238");
});

test("a character who claimed a reward before this was recorded has been in before", async (t) => {
  const f = actor(t);
  f.p.setAttribute(Data.CLAIMED_ATTRIBUTE, [0]);
  await greeting(f);
  tick(f, 5);
  assert.equal(at(f), "1858,5238");
  assert.equal(text(f), "");
});

test("only the first door greets, and only on the way in; the way back out may ask like any other", async (t) => {
  t.mock.method(Math, "random", () => 0.5); // every way out asks
  const f = actor(t, { y: 5238 });
  await click(f, LEFT);
  tick(f);
  assert.match(text(f), /^To pass you must answer me this: /, "back out through the first door");
  // From behind the pair's other door into the gap.
  outside(f, 1858, 5235);
  await click(f, SECOND);
  tick(f, 4);
  assert.equal(at(f), "1858,5236");
  assert.equal(text(f), "");
});

test("walking away from the greeting leaves the door shut; the next click starts it again", async (t) => {
  const f = actor(t);
  await click(f, LEFT);
  tick(f);
  await proceed(f);
  assert.equal(text(f), ENTER);
  await f.c.dispatch([{ type: "move", worldX: 1859, worldY: 5241, modifierFlags: 0 }]);
  tick(f, 4);
  assert.equal(text(f), "", "the walk closes the chatbox");
  assert.equal(at(f), "1859,5241");
  assert.deepEqual(f.log, []);
  await greeting(f);
  tick(f, 3);
  assert.equal(text(f), SUCKED_IN, "still their first time through");
});

test("clicking the door again while it pulls the player in does not turn them back", async (t) => {
  t.mock.method(Math, "random", () => 0); // the way back is free
  const f = actor(t);
  await greeting(f);
  tick(f);
  await click(f, LEFT);
  tick(f, 4);
  assert.equal(at(f), "1858,5238");
  assert.equal(f.log.filter((line) => line.endsWith("anim 4282")).length, 1);
  assert.equal(text(f), SUCKED_IN);
});

for (const [what, packet] of [
  ["the door", { type: "object_option", id: LEFT.id, x: LEFT.x, y: LEFT.y, clickType: 1 }],
  ["the floor", { type: "move", worldX: 1858, worldY: 5237, modifierFlags: 0 }],
]) {
  test(`as recorded: a click on ${what} for the tick the player's line opens does nothing; the next one closes it (rsprox 3275, ticks 377-378)`, async (t) => {
    t.mock.method(Math, "random", () => 0); // the way back is free
    const f = actor(t);
    await greeting(f);
    tick(f, 2);
    await f.c.dispatch([packet]);
    tick(f);
    assert.equal(text(f), SUCKED_IN);
    tick(f, 2);
    assert.equal(text(f), SUCKED_IN, "it stays open");
    assert.equal(at(f), "1858,5238");
    await f.c.dispatch([packet]);
    tick(f, 3);
    assert.equal(text(f), "");
    assert.notEqual(at(f), "1858,5238", "and this click counts");
  });
}

test("logging out before the line opens leaves it for the next visit", async (t) => {
  const f = actor(t);
  await greeting(f);
  tick(f, 2);
  assert.equal(at(f), "1858,5238");
  const saved = PlayerSave.fromPlayer(f.p);
  const again = actor(t);
  saved.applyToPlayer(again.p);
  outside(again);
  await greeting(again);
  tick(again, 3);
  assert.equal(text(again), SUCKED_IN);
});

test("a player taken elsewhere while the door opens stays there, and says nothing", async (t) => {
  const f = actor(t);
  await greeting(f);
  tick(f);
  f.p.moveTo(new core.Location(3222, 3218, 0));
  tick(f, 4);
  assert.equal(at(f), "3222,3218");
  assert.equal(text(f), "");
  assert.equal(f.p.getMovementQueue().isMovementBlocked(), false);
  outside(f);
  await greeting(f);
  tick(f, 3);
  assert.equal(text(f), SUCKED_IN, "they never got through before");
});

test("as recorded, a league character is greeted as well, and never asked (rsprox 1723, ticks 9506-9512)", async (t) => {
  t.mock.method(Math, "random", () => 0.99);
  const f = actor(t);
  f.p.setProfile("league");
  f.p.setAttribute("league:type", 5);
  f.p.setAttribute("league:areas", [1]); // Misthalin
  await greeting(f);
  tick(f, 3);
  assert.equal(text(f), SUCKED_IN);
  await proceed(f);
  outside(f, 1858, 5236);
  await click(f, SECOND);
  tick(f, 4);
  assert.equal(at(f), "1858,5235");
});

test("the doors' words and page breaks are the recorded ones", () => {
  assert.ok(ChatTextLayout.width("Gate of War") > 40, "the cache has the chat font");
  const ASK = "To pass you must answer me this: ";
  const speeches = new Set(Data.DATA.firstDoor.greeting);
  for (const { question, options } of Data.DATA.questions) {
    speeches.add(ASK + question);
    for (const { response } of options) speeches.add(response);
  }
  for (const boxes of BOXES) {
    const speech = [...speeches].find((words) => ChatTextLayout.wrap(words)[0].trim() === boxes[0].split("<br>")[0]
      && words.replaceAll(" ", "") === boxes.join("").replaceAll("<br>", "").replaceAll(" ", ""));
    assert.ok(speech, `not among the doors' words: ${boxes.join(" / ")}`);
    assert.deepEqual(ChatTextLayout.pages(speech).map((page) => ChatTextLayout.wrap(page).map((line) => line.trim()).join("<br>")), boxes);
  }
});

test("a question of more than four lines takes a second box, and its options come after that one (rsprox.com, 5cf2495e, ticks 743-752)", async (t) => {
  const index = Data.DATA.questions.findIndex(({ question }) => question.startsWith("A player starts asking you about very specific details"));
  t.mock.method(Math, "random", () => (index + 0.5) / Data.DATA.questions.length);
  assert.ok((index + 0.5) / Data.DATA.questions.length >= 0.3, "a roll that asks");
  const f = actor(t, { y: 5236 });
  await click(f, SECOND);
  tick(f);
  assert.match(text(f), /birthday date, internet provider etc\. How should you$/);
  await proceed(f);
  assert.equal(text(f), "react?");
  await proceed(f);
  assert.equal(group(f), MENU);
  await f.c.dispatch([{ type: "dialogue_continue", widgetId: (MENU << 16) | 1, childIndex: 2 }]);
  tick(f);
  assert.equal(text(f), "Correct! These details could've been used within the account recovery system and possibly compromise your account.");
  await proceed(f);
  tick(f, 2);
  assert.equal(at(f), "1858,5235");
});
