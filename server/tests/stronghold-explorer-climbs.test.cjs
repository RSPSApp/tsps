// Run after `yarn build`: node --test tests/stronghold-explorer-climbs.test.cjs
// The Stronghold of Security's dead explorer and climbs (plugins/areas/strongholdofsecurity/).
// Real engine: every plugin loaded, a real Player, real object_option and dialogue packets at the map's own locs,
// tick by tick. No client ran.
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

const EXPLORER = 20788;
const EXPLORER_TILE = [1860, 5240, 0];
const NOTES = 9004;
const RUMMAGE = "You rummage around in the dead explorer's bag.....";
const FOUND = "You find a book of hand written notes.";
const NOTHING = "You don't find anything.";
const NO_ROOM = "I'd better make room in my inventory first!";

let core;
let next = 9400;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

/** A player at `at` with an empty inventory; `f.said` collects game messages. */
function actor(t, at) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("sosqa" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(...at));
  p.needsPlacement = false;
  for (let slot = 0; slot < 28; slot++) p.getInventory().setItem(slot, new core.Item(-1, 0));
  const c = new ClientConnection(channel);
  c.player = p;
  const f = { p, c, said: [] };
  const sender = p.getPacketSender();
  t.mock.method(sender, "sendMessage", (text) => { f.said.push(text); return sender; });
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
    core.TaskManager.cancelTasks(p);
  });
  return f;
}

/** One tick in World.process's order: tasks, then the player's packets, steps and reach. */
function tick(f) {
  core.World.processCycle++;
  core.TaskManager.process();
  f.c.processTurnPackets();
  f.p.getMovementQueue().process();
  core.TaskManager.processWalkTo(f.p.getIndex());
}

const ticks = (f, n) => { for (let i = 0; i < n; i++) tick(f); };
const shown = (f) => String(f.p.getDialogueManager().getCurrent()?.getText?.() ?? "");
const chatboxOpen = (f) => f.p.getPacketSender().getChatboxGroupId() !== -1;
const notes = (f) => f.p.getInventory().getAmount(NOTES);

async function search(f) {
  await f.c.dispatch([{ type: "object_option", id: EXPLORER, x: EXPLORER_TILE[0], y: EXPLORER_TILE[1], clickType: 1 }]);
  ticks(f, 4);
}

/** Clicks continue on the open message box. */
async function proceed(f) {
  const group = f.p.getPacketSender().getChatboxGroupId();
  const widgetId = (group << 16) | (group === 229 ? 4 : 0);
  await f.c.dispatch([{ type: "dialogue_continue", widgetId, childIndex: -1 }]);
  tick(f);
}

function fill(f) {
  for (let slot = 0; slot < 28; slot++) {
    if (f.p.getInventory().get(slot)?.getId?.() > 0) continue;
    f.p.getInventory().setItem(slot, new core.Item(core.ItemIdentifiers.LOGS, 1));
  }
}

/** Logs the animations and sounds `f`'s player gets, with the tick they come on (`f.clock`). */
function sensed(t, f) {
  const seen = [];
  f.clock = 0;
  const animate = f.p.performAnimation.bind(f.p);
  t.mock.method(f.p, "performAnimation", (animation) => {
    seen.push(`${f.clock} anim ${animation.getId()}`);
    return animate(animation);
  });
  t.mock.method(core.Sounds, "sendSound", (player, sound) => {
    if (player === f.p) seen.push(`${f.clock} sound ${sound === core.Sound.PICK ? 2581 : "other"}`);
  });
  return seen;
}

test("the dead explorer, from beside: pose, sound, notes and the first box on the click's tick; then the second box (Bandit-HaxUnit's local 1001332)", async (t) => {
  core.RegionManager.loadMapFiles(EXPLORER_TILE[0], EXPLORER_TILE[1]);
  const f = actor(t, [1860, 5241, 0]);
  const seen = sensed(t, f);
  await f.c.dispatch([{ type: "object_option", id: EXPLORER, x: EXPLORER_TILE[0], y: EXPLORER_TILE[1], clickType: 1 }]);
  f.clock = 1;
  tick(f);
  assert.deepEqual(seen, ["1 anim 881", "1 sound 2581"]);
  assert.equal(notes(f), 1, "the notes on the search");
  assert.equal(shown(f), RUMMAGE);
  await proceed(f);
  assert.equal(shown(f), FOUND);
  await proceed(f);
  assert.equal(shown(f), "", "the conversation ends");
  assert.equal(chatboxOpen(f), false, "the chatbox closes");
  assert.equal(notes(f), 1);
  assert.deepEqual(f.said, []);
});

test("the dead explorer, walked up to: the search waits out the arrive delay (osrs-docs, Delays)", async (t) => {
  core.RegionManager.loadMapFiles(EXPLORER_TILE[0], EXPLORER_TILE[1]);
  const f = actor(t, [1860, 5243, 0]);
  const seen = sensed(t, f);
  await f.c.dispatch([{ type: "object_option", id: EXPLORER, x: EXPLORER_TILE[0], y: EXPLORER_TILE[1], clickType: 1 }]);
  let arrival = null;
  for (let i = 0; i < 8 && !notes(f); i++) {
    const was = `${f.p.getLocation().getX()},${f.p.getLocation().getY()}`;
    f.clock++;
    tick(f);
    if (`${f.p.getLocation().getX()},${f.p.getLocation().getY()}` !== was) arrival = f.clock;
  }
  assert.ok(arrival !== null, "walked");
  assert.deepEqual(seen, [`${arrival + 2} anim 881`, `${arrival + 2} sound 2581`]);
  assert.equal(notes(f), 1);
});

for (const [where, give] of [
  ["in the inventory", (f) => f.p.getInventory().setItem(0, new core.Item(NOTES, 1))],
  ["in the bank", (f) => f.p.getBank(0).setItem(0, new core.Item(NOTES, 1))],
]) {
  test(`the dead explorer with the notes ${where}: "You don't find anything." and no more notes`, async (t) => {
    core.RegionManager.loadMapFiles(EXPLORER_TILE[0], EXPLORER_TILE[1]);
    const f = actor(t, [1860, 5242, 0]);
    give(f);
    const before = notes(f);
    await search(f);
    assert.deepEqual(f.said, [NOTHING]);
    assert.equal(shown(f), "");
    assert.equal(notes(f), before, "no second copy");
  });
}

test("the dead explorer, Search clicked again on the tick the search is due: ignored, so the box stays (osrs-docs, Delays)", async (t) => {
  core.RegionManager.loadMapFiles(EXPLORER_TILE[0], EXPLORER_TILE[1]);
  const f = actor(t, [1860, 5243, 0]);
  const click = () => f.c.dispatch([{ type: "object_option", id: EXPLORER, x: EXPLORER_TILE[0], y: EXPLORER_TILE[1], clickType: 1 }]);
  await click();
  let arrival = null;
  for (let clock = 1; clock <= 8 && !notes(f); clock++) {
    if (arrival !== null && clock === arrival + 2) await click();
    const was = `${f.p.getLocation().getX()},${f.p.getLocation().getY()}`;
    tick(f);
    if (`${f.p.getLocation().getX()},${f.p.getLocation().getY()}` !== was) arrival = clock;
  }
  assert.equal(notes(f), 1);
  assert.equal(shown(f), RUMMAGE, "the first box is still open");
  assert.equal(chatboxOpen(f), true);
  tick(f);
  assert.equal(shown(f), RUMMAGE);
});

test("the dead explorer, walked up to while owning the notes: the refusal comes at once, a tick after the arrival", async (t) => {
  core.RegionManager.loadMapFiles(EXPLORER_TILE[0], EXPLORER_TILE[1]);
  const f = actor(t, [1860, 5243, 0]);
  f.p.getBank(0).setItem(0, new core.Item(NOTES, 1));
  await f.c.dispatch([{ type: "object_option", id: EXPLORER, x: EXPLORER_TILE[0], y: EXPLORER_TILE[1], clickType: 1 }]);
  let arrival = null;
  let refused = null;
  for (let clock = 1; clock <= 8 && refused === null; clock++) {
    const was = `${f.p.getLocation().getX()},${f.p.getLocation().getY()}`;
    tick(f);
    if (`${f.p.getLocation().getX()},${f.p.getLocation().getY()}` !== was) arrival = clock;
    if (f.said.length) refused = clock;
  }
  assert.deepEqual(f.said, [NOTHING]);
  assert.equal(refused, arrival + 1);
});

test("the dead explorer with a full inventory: the make-room box, and no notes", async (t) => {
  core.RegionManager.loadMapFiles(EXPLORER_TILE[0], EXPLORER_TILE[1]);
  const f = actor(t, [1860, 5242, 0]);
  fill(f);
  await search(f);
  assert.equal(shown(f), NO_ROOM);
  await proceed(f);
  assert.equal(notes(f), 0);
  assert.deepEqual(f.said, []);
});

test("the dead explorer with the notes in the bank and a full inventory: \"You don't find anything.\"", async (t) => {
  core.RegionManager.loadMapFiles(EXPLORER_TILE[0], EXPLORER_TILE[1]);
  const f = actor(t, [1860, 5242, 0]);
  f.p.getBank(0).setItem(0, new core.Item(NOTES, 1));
  fill(f);
  await search(f);
  assert.deepEqual(f.said, [NOTHING]);
  assert.equal(shown(f), "");
});

/** The indexed book's (680) components: the title, the left page number, both pages' first text lines and the left page's first index line. */
const BOOK_UID = { title: 6, leftNumber: 10, leftText: 45, rightText: 61, leftIndex: 77 };
const bookUid = (child) => (680 << 16) | child;

test("the Stronghold notes: Read opens the indexed book, a contents entry jumps to its chapter, closing stops the animation", async (t) => {
  const f = actor(t, [1860, 5242, 0]);
  f.p.getInventory().setItem(0, new core.Item(NOTES, 1));
  const sender = f.p.getPacketSender();
  const strings = new Map();
  const opened = [];
  const sendString = sender.sendString.bind(sender);
  t.mock.method(sender, "sendString", (text, uid, ...rest) => {
    strings.set(uid, text);
    return sendString(text, uid, ...rest);
  });
  const sendInterface = sender.sendInterface.bind(sender);
  t.mock.method(sender, "sendInterface", (id, ...rest) => {
    opened.push(id);
    return sendInterface(id, ...rest);
  });
  const animations = [];
  const animate = f.p.performAnimation.bind(f.p);
  t.mock.method(f.p, "performAnimation", (animation) => {
    animations.push(animation.getId());
    return animate(animation);
  });
  await f.c.dispatch([{ type: "inventory_action", slot: 0, itemId: NOTES, widgetId: 149 << 16, option: "Read" }]);
  tick(f);
  assert.equal(opened.at(-1), 680);
  assert.deepEqual(animations, [core.CacheDefinitions.getSeqId("human_readbook")]);
  assert.equal(strings.get(bookUid(BOOK_UID.title)), "Stronghold of Security - Notes");
  assert.equal(strings.get(bookUid(BOOK_UID.leftText)), "Chapters");
  assert.equal(strings.get(bookUid(BOOK_UID.leftIndex + 2)), "Description", "the first contents entry");
  assert.equal(strings.get(bookUid(BOOK_UID.rightText)), "<col=000080>Description");
  const diary = bookUid(BOOK_UID.leftIndex + 8);
  await f.c.dispatch([{ type: "widget_action", widgetId: diary, groupId: 680, childId: diary & 0xffff, slot: -1, buttonNum: 1 }]);
  tick(f);
  assert.equal(strings.get(bookUid(BOOK_UID.leftText)), "<col=000080>Diary", "the Diary entry opens its spread");
  assert.equal(strings.get(bookUid(BOOK_UID.leftNumber)), "13");
  f.p.performAnimation(new core.Animation(866));
  await f.c.dispatch([{ type: "move", worldX: 1860, worldY: 5245, modifierFlags: 0 }]);
  tick(f);
  assert.equal(animations.at(-1), -1, "every close stops the animation, as live's other indexed books do (rsprox 465, 331)");
});

test("the Stronghold notes' book: 16 pages of at most 15 lines, and every contents entry finds its chapter", () => {
  const Notes = require("../plugins/areas/strongholdofsecurity/Notes.StrongholdOfSecurity");
  assert.equal(Notes.BOOK.spreads.length, 8);
  for (const page of Notes.BOOK.spreads.flat()) assert.ok(page.length <= 15);
  assert.deepEqual([...Notes.SPREAD_OF], [
    ["Description", 0], ["Level 1", 1], ["Level 2", 2], ["Level 3", 3], ["Level 4", 4], ["Navigation", 5], ["Diary", 6],
  ]);
});

test("floor 1 is multi-combat and floor 2 is not (rsprox 1723's multiway_indicator)", () => {
  const { Wilderness } = require("../dist/game/content/wilderness/Wilderness");
  assert.equal(Wilderness.isMulti(1859, 5243, 0), true, "floor 1's start");
  assert.equal(Wilderness.isMulti(1914, 5222, 0), true, "floor 1's far end");
  assert.equal(Wilderness.isMulti(2042, 5245, 0), false, "floor 2's start");
  assert.equal(Wilderness.isMulti(1920, 5216, 0), false, "just east of floor 1's square");
  assert.equal(Wilderness.isMulti(1988, 5188, 0), false, "floor 2's west rooms");
});

/** Clicks Climb-up on `id` at `tile` from `from`, and returns where the player is after `n` ticks. */
async function climbUp(t, id, tile, from, n = 6) {
  core.RegionManager.loadMapFiles(tile[0], tile[1]);
  const f = actor(t, from);
  await f.c.dispatch([{ type: "object_option", id, x: tile[0], y: tile[1], clickType: 1 }]);
  ticks(f, n);
  const at = f.p.getLocation();
  return `${at.getX()},${at.getY()},${at.getZ()}`;
}

test("the up-ladders of floors 2-4 lead to the start of the floor above", async (t) => {
  const floorTwo = await climbUp(t, 19003, [2042, 5246, 0], [2042, 5245, 0]);
  assert.equal(floorTwo, "1859,5243,0", "floor 2's ladder: floor 1's start");
  assert.equal(await climbUp(t, 23705, [2123, 5251, 0], [2123, 5252, 0]), "2042,5245,0", "Wiki: the Dripping vine");
  assert.equal(await climbUp(t, 23921, [2358, 5216, 0], [2358, 5215, 0]), "2123,5252,0", "floor 4's Boney ladder");
});

/**
 * Clicks Climb-up on `id` at `tile` and logs the animations, typed messages and the climb's move
 * (`climbed` tells it from a step) by tick: "+N" counts from the player's last step, or from the
 * click's tick when the player never steps. `before(f)`, when given, runs before every tick.
 */
async function climbLog(t, f, id, tile, climbed, before) {
  const seen = [];
  let clock = 0;
  const sender = f.p.getPacketSender();
  t.mock.method(sender, "sendTypedMessage", (type, text) => {
    seen.push([clock, `type${type} ${text}`]);
    return sender;
  });
  const animate = f.p.performAnimation.bind(f.p);
  t.mock.method(f.p, "performAnimation", (animation) => {
    seen.push([clock, `anim ${animation.getId()}`]);
    return animate(animation);
  });
  await f.c.dispatch([{ type: "object_option", id, x: tile[0], y: tile[1], clickType: 1 }]);
  let arrival = null;
  for (let i = 0; i < 12; i++) {
    if (before) await before(f);
    const was = `${f.p.getLocation().getX()},${f.p.getLocation().getY()}`;
    clock++;
    tick(f);
    const now = `${f.p.getLocation().getX()},${f.p.getLocation().getY()}`;
    if (climbed(f)) {
      seen.push([clock, `move ${now}`]);
      break;
    }
    if (now !== was) arrival = clock;
  }
  return seen.map(([at, what]) => `+${at - (arrival ?? 1)} ${what}`);
}

const BONE_CHAIN = 23732;
const BONE_CHAIN_TILE = [2350, 5215, 0];
const onSurface = (f) => f.p.getLocation().getX() === 3081 && f.p.getLocation().getY() === 3421;

function boneChainActor(t, at) {
  core.RegionManager.loadMapFiles(BONE_CHAIN_TILE[0], BONE_CHAIN_TILE[1]);
  return actor(t, at);
}

const WALKED_UP = [
  "+2 anim 828",
  "+3 type105 You shin up the rope, squeeze through a passage then climb a ladder.",
  "+4 type105 You climb up the ladder which seems to twist and wind in all directions.",
  "+4 move 3081,3421",
];

test("the bone chain, walked up to: animation, a spam line a tick, the second with the move (1723)", async (t) => {
  const f = boneChainActor(t, [2346, 5215, 0]);
  assert.deepEqual(await climbLog(t, f, BONE_CHAIN, BONE_CHAIN_TILE, onSurface), WALKED_UP);
});

test("the bone chain, clicked from beside: it starts on the click's tick (osrs-docs, Delays)", async (t) => {
  const f = boneChainActor(t, [2349, 5215, 0]);
  assert.deepEqual(await climbLog(t, f, BONE_CHAIN, BONE_CHAIN_TILE, onSurface), [
    "+0 anim 828",
    "+1 type105 You shin up the rope, squeeze through a passage then climb a ladder.",
    "+2 type105 You climb up the ladder which seems to twist and wind in all directions.",
    "+2 move 3081,3421",
  ]);
});

test("the bone chain holds the player: walk clicks during the climb change nothing", async (t) => {
  const f = boneChainActor(t, [2346, 5215, 0]);
  let clicks = 0;
  const seen = await climbLog(t, f, BONE_CHAIN, BONE_CHAIN_TILE, onSurface, async () => {
    if (!f.p.getMovementQueue().isMovementBlocked()) return;
    clicks++;
    await f.c.dispatch([{ type: "move", worldX: 2344, worldY: 5215, modifierFlags: 0 }]);
  });
  assert.ok(clicks >= 3, `a walk click on every held tick (${clicks})`);
  assert.deepEqual(seen, WALKED_UP);
  assert.equal(f.p.getMovementQueue().isMovementBlocked(), false, "released after the move");
});

test("the bone chain stops when the player is moved off its tile", async (t) => {
  const f = boneChainActor(t, [2346, 5215, 0]);
  let moved = false;
  const seen = await climbLog(t, f, BONE_CHAIN, BONE_CHAIN_TILE, onSurface, () => {
    if (moved || !f.p.getMovementQueue().isMovementBlocked()) return;
    moved = true;
    f.p.moveTo(new core.Location(3222, 3218, 0));
  });
  assert.ok(moved, "moved during the climb");
  assert.deepEqual(seen, []);
  assert.equal(`${f.p.getLocation().getX()},${f.p.getLocation().getY()}`, "3222,3218");
  assert.equal(f.p.getMovementQueue().isMovementBlocked(), false);
});

test("the bone chain stops when the player dies during the climb", async (t) => {
  const f = boneChainActor(t, [2346, 5215, 0]);
  let died = false;
  const seen = await climbLog(t, f, BONE_CHAIN, BONE_CHAIN_TILE, onSurface, () => {
    if (died || !f.p.getMovementQueue().isMovementBlocked()) return;
    died = true;
    f.p.setHitpoints(0);
  });
  assert.ok(died, "died during the climb");
  assert.ok(!seen.some((line) => line.endsWith(" anim 828") || line.includes(" move ")), seen.join("; "));
  assert.equal(f.p.getMovementQueue().isMovementBlocked(), false);
});

/** Each floor's rope or chain up and a tile beside it, with the floor's start (its captured arrival tile). */
const ROPES = [
  [20782, [1881, 5232, 0], [1881, 5233, 0], "1859,5243,0"],
  [19001, [2011, 5192, 0], [2011, 5191, 0], "2042,5245,0"],
  [19001, [2017, 5210, 0], [2017, 5209, 0], "2042,5245,0"],
  [19001, [2031, 5189, 0], [2031, 5188, 0], "2042,5245,0"],
  [19001, [2040, 5208, 0], [2041, 5208, 0], "2042,5245,0"],
  [23703, [2150, 5278, 0], [2150, 5277, 0], "2123,5252,0"],
];

for (const [id, tile, from, start] of ROPES) {
  test(`the rope or chain ${id} at ${tile[0]},${tile[1]} climbs back to the start of its floor`, async (t) => {
    assert.equal(await climbUp(t, id, tile, from), start);
  });
}

test("the goo covered vine, walked up to: animation 828 two ticks after arrival, the lines and the move as the bone chain", async (t) => {
  const tile = [2150, 5278, 0];
  core.RegionManager.loadMapFiles(tile[0], tile[1]);
  const f = actor(t, [2147, 5278, 0]);
  const climbed = (f) => f.p.getLocation().getY() < 5260;
  assert.deepEqual(await climbLog(t, f, 23703, tile, climbed), [
    "+2 anim 828",
    "+3 type105 You shin up the rope, squeeze through a passage then climb a ladder.",
    "+4 type105 You climb up the ladder which seems to twist and wind in all directions.",
    "+4 move 2123,5252",
  ], "as floor 2's recorded rope");
  assert.deepEqual(f.said, []);
});

test("floor 2's rope at 2040,5208, walked up to: as Bandit-HaxUnit's local recording 1000342 shows", async (t) => {
  const tile = [2040, 5208, 0];
  core.RegionManager.loadMapFiles(tile[0], tile[1]);
  const f = actor(t, [2043, 5208, 0]);
  const climbed = (f) => f.p.getLocation().getY() > 5240;
  assert.deepEqual(await climbLog(t, f, 19001, tile, climbed), [
    "+2 anim 828",
    "+3 type105 You shin up the rope, squeeze through a passage then climb a ladder.",
    "+4 type105 You climb up the ladder which seems to twist and wind in all directions.",
    "+4 move 2042,5245",
  ]);
});

test("floor 2's rope at 2040,5208, clicked from beside: animation on the click's tick, the lines and the move as the bone chain", async (t) => {
  const tile = [2040, 5208, 0];
  core.RegionManager.loadMapFiles(tile[0], tile[1]);
  const f = actor(t, [2041, 5208, 0]);
  const climbed = (f) => f.p.getLocation().getY() > 5240;
  assert.deepEqual(await climbLog(t, f, 19001, tile, climbed), [
    "+0 anim 828",
    "+1 type105 You shin up the rope, squeeze through a passage then climb a ladder.",
    "+2 type105 You climb up the ladder which seems to twist and wind in all directions.",
    "+2 move 2042,5245",
  ], "osrs-docs, Delays: no arrive delay without a step");
  assert.equal(f.p.getMovementQueue().isMovementBlocked(), false);
  assert.deepEqual(f.said, []);
});

test("the Slayer Tower's spikey chain is not the Stronghold's: it still climbs to the floor above", async (t) => {
  const tile = [3422, 3550, 0];
  core.RegionManager.loadMapFiles(tile[0], tile[1]);
  const f = actor(t, [3422, 3549, 0]);
  f.p.getSkillManager().setMaxLevels(core.Skill.AGILITY, 99);
  f.p.getSkillManager().setCurrentLevels(core.Skill.AGILITY, 99);
  await f.c.dispatch([{ type: "object_option", id: 16537, x: tile[0], y: tile[1], clickType: 1 }]);
  ticks(f, 6);
  assert.equal(f.p.getLocation().getZ(), 1);
});
