// Run after `yarn build`: node --test tests/generic-chests.test.cjs
// Generic household chests (chestclosed 375 / chestopen 378) against rsprox captures:
//   Open:   after live's arrive delay (walked up: step S, face S+1), BUSY varbit, human_openchest 536
//           and synth 52 at S+2, the open loc at S+3 with BUSY cleared (local 1001331 t474-477,
//           1001332 t724-730, 1002612 t26-29 and t31-35); standing still, it acts at once.
//   Search: "You search the chest but find nothing." (6/6 attempts in 5 recordings).
//   Shut:   human_closechest 535 and synth 51, the closed loc back a tick later (3231, 1001332).
// The Varrock chest (fai_varrock_chest_closed 5108 / fai_varrock_chest_open 5109) does the same
// (rsprox 3220 t1134-1139, 3219 t2090-2102).
"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, afterEach, test } = require("node:test");

require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");

const CLOSED = 375; // chestclosed
const OPEN = 378; // chestopen
// The Lumbridge chest the captures used (local 1001331: loc_add_change chestopen at 3192,3273, rotation 3).
const CHEST = [3192, 3273, 0];
const BUSY_VARBIT = 12393;
const VARROCK_CLOSED = 5108; // fai_varrock_chest_closed
const VARROCK_OPEN = 5109; // fai_varrock_chest_open
const VARROCK_CHEST = [3271, 3416, 0]; // rsprox 3220
const BURGH_CLOSED = 12768; // burgh_chest_closed
const BURGH_OPEN = 12769; // burgh_chest_open
const BURGH_CHEST = [3493, 9632, 0]; // rsprox 3056
const VARROCK_OPEN_CHEST = [3188, 9818, 0]; // the map places this one already open

let core;
let next = 6400;
const players = [];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PluginManager.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  for (const [x, y] of [CHEST, VARROCK_CHEST, VARROCK_OPEN_CHEST, BURGH_CHEST]) core.RegionManager.loadMapFiles(x, y);
  PluginManager.emitServerStartup({});
});
after(() => PluginManager.emitServerShutdown({}));
afterEach(() => {
  tick(4);
  for (const player of players.splice(0)) {
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
  }
  // Put the map's closed chest back for the next test.
  for (const id of [OPEN, CLOSED]) {
    const object = core.MapObjects.get(id, new core.Location(...CHEST), null);
    if (object && id === OPEN) {
      core.ObjectManager.replaceInPlace(object, new core.GameObject(CLOSED, object.getLocation().clone(),
        object.getType(), object.getFace(), null));
    }
  }
});

function actor(x = CHEST[0], y = CHEST[1] - 1, z = CHEST[2]) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername("chest" + player.getIndex());
  player.setRegistered(true);
  player.setLocation(new core.Location(x, y, z));
  player.needsPlacement = false;
  const messages = [];
  const animations = [];
  const sounds = [];
  const varbits = [];
  const sender = player.getPacketSender();
  const sendMessage = sender.sendMessage.bind(sender);
  sender.sendMessage = (message) => { messages.push(message); return sendMessage(message); };
  const sendSound = sender.sendSoundEffect.bind(sender);
  sender.sendSoundEffect = (id, loops, delay) => { sounds.push([id, loops, delay]); return sendSound(id, loops, delay); };
  const sendVarbit = sender.sendVarbit.bind(sender);
  sender.sendVarbit = (id, value) => { varbits.push([id, value]); return sendVarbit(id, value); };
  const perform = player.performAnimation.bind(player);
  player.performAnimation = (animation) => {
    animations.push(animation.getId?.() ?? animation.id);
    return perform(animation);
  };
  players.push(player);
  return { player, messages, animations, sounds, varbits };
}

/** One world tick in World.process order: tasks, then movement/walk-to (where clicks resolve). */
function tick(count = 1) {
  for (let i = 0; i < count; i++) {
    core.World.processCycle++;
    core.TaskManager.process();
    for (const player of players) {
      player.getMovementQueue().process();
      core.TaskManager.processWalkTo(player.getIndex());
    }
  }
}

function click(player, id, option, at = CHEST) {
  new ObjectActionPacketListener().executeAction(player, id, at[0], at[1], option);
}

const hasLoc = (id, at = CHEST) => core.MapObjects.get(id, new core.Location(...at), null) != null;

function until(condition, limit = 10) {
  for (let i = 0; i < limit && !condition(); i++) tick();
  return condition();
}

test("the map has the captured closed chest", () => {
  assert.ok(hasLoc(CLOSED), "chestclosed at 3192,3273");
  assert.deepEqual(core.ObjectDefinition.forId(OPEN).getInteractions().slice(1, 3), ["Search", "Shut"]);
});

test("a walked-up Open waits the arrive delay: animation two ticks after the step, open loc a tick later", () => {
  // From 3192,3271 the player walks round to the chest's west side (3191,3273).
  const { player, messages, animations, sounds, varbits } = actor(CHEST[0], CHEST[1] - 2);
  click(player, CLOSED, 1);
  let last = player.getLocation().clone();
  let stepTick = null; // the arrival: the tick of the last step
  const timeline = [];
  for (let t = 1; t <= 6; t++) {
    tick();
    if (!player.getLocation().equals(last)) { stepTick = t; last = player.getLocation().clone(); }
    timeline.push({ t, anim: animations.includes(536), open: hasLoc(OPEN) });
  }
  assert.ok(stepTick != null, "the player walks up");
  const animTick = timeline.find((row) => row.anim)?.t;
  const openTick = timeline.find((row) => row.open)?.t;
  assert.equal(animTick, stepTick + 2, "face on S+1, human_openchest on S+2 (arrive delay)");
  assert.equal(openTick, stepTick + 3, "open loc on S+3");
  assert.deepEqual(sounds, [[52, 1, 0]], "synth 52");
  assert.deepEqual(varbits.filter(([id]) => id === BUSY_VARBIT), [[BUSY_VARBIT, 1], [BUSY_VARBIT, 0]]);
  assert.deepEqual(messages, [], "no chat line on Open");
});

test("an Open while already standing next to the chest animates on the handler tick, open a tick later", () => {
  const { player, animations, varbits } = actor();
  tick(2); // settled: no step last tick
  click(player, CLOSED, 1);
  assert.ok(until(() => animations.includes(536)), "human_openchest 536");
  assert.deepEqual(varbits.filter(([id]) => id === BUSY_VARBIT), [[BUSY_VARBIT, 1]]);
  assert.ok(hasLoc(CLOSED) && !hasLoc(OPEN), "the loc swaps on the next tick, not the handler tick");
  tick();
  assert.ok(hasLoc(OPEN) && !hasLoc(CLOSED), "the open chest a tick later");
  assert.deepEqual(varbits.filter(([id]) => id === BUSY_VARBIT), [[BUSY_VARBIT, 1], [BUSY_VARBIT, 0]]);
});

test("Search on the open chest gives the captured line, Shut closes it a tick after its animation", () => {
  const { player, messages, animations, sounds } = actor();
  click(player, CLOSED, 1);
  assert.ok(until(() => hasLoc(OPEN)));
  click(player, OPEN, 2);
  assert.ok(until(() => messages.length > 0));
  assert.deepEqual(messages, ["You search the chest but find nothing."]);

  click(player, OPEN, 3);
  assert.ok(until(() => animations.includes(535)), "human_closechest 535");
  assert.ok(sounds.some(([id]) => id === 51), "synth 51");
  assert.ok(hasLoc(OPEN), "still open on the animation tick");
  tick();
  assert.ok(hasLoc(CLOSED) && !hasLoc(OPEN), "closed a tick later");
});

test("two players opening one chest on the same tick make one swap", () => {
  const first = actor();
  const second = actor();
  click(first.player, CLOSED, 1);
  click(second.player, CLOSED, 1);
  assert.ok(until(() => hasLoc(OPEN)));
  tick(2);
  const at = new core.Location(...CHEST);
  const locs = (core.MapObjects.mapObjects.get(core.MapObjects.getHash(...CHEST)) ?? []).map((o) => o.getId());
  assert.deepEqual(locs.filter((id) => id === OPEN || id === CLOSED), [OPEN], `one open chest at ${at}`);
});

test("a walked-up Open whose chest another player opened during the arrive delay plays nothing", () => {
  const b = actor(CHEST[0] - 1, CHEST[1]); // already at the chest's west side
  const a = actor(CHEST[0], CHEST[1] - 2); // walks round to it
  tick(2); // b settles
  click(a.player, CLOSED, 1);
  // b opens the chest on a's arrival tick, so b's swap lands on a's arrive-delay due tick.
  tick(2);
  click(b.player, CLOSED, 1);
  tick(6);
  assert.ok(hasLoc(OPEN), "b opened it");
  assert.ok(b.animations.includes(536));
  assert.ok(!a.animations.includes(536), "a opens nothing: the closed chest is gone");
  assert.deepEqual(a.varbits.filter(([id]) => id === BUSY_VARBIT), []);
});

test("the gold chest opens to chestopengold and shuts back (#8022)", () => {
  const GOLD = [2668, 3323, 0];
  const CLOSED_GOLD = 376; // chestclosedgold
  const OPEN_GOLD = 379; // chestopengold
  core.RegionManager.loadMapFiles(GOLD[0], GOLD[1]);
  const at = new core.Location(...GOLD);
  const has = (id) => core.MapObjects.get(id, at, null) != null;
  assert.ok(has(CLOSED_GOLD), "chestclosedgold at 2668,3323");
  const { player, messages, animations, sounds } = actor(GOLD[0], GOLD[1] - 1);
  const goldClick = (id, option) => new ObjectActionPacketListener().executeAction(player, id, GOLD[0], GOLD[1], option);
  goldClick(CLOSED_GOLD, 1);
  assert.ok(until(() => has(OPEN_GOLD)), "the open gold chest");
  assert.ok(animations.includes(536) && sounds.some(([id]) => id === 52), "human_openchest and chest_open");
  goldClick(OPEN_GOLD, 2);
  assert.ok(until(() => messages.length > 0));
  assert.deepEqual(messages, ["You search the chest but find nothing."]);
  goldClick(OPEN_GOLD, 3);
  assert.ok(until(() => has(CLOSED_GOLD)), "shut again");
  assert.equal(has(OPEN_GOLD), false);
});

test("the Varrock chest opens, is searched and shuts as rsprox 3220 recorded (t1134-1139)", () => {
  const { player, messages, animations, sounds } = actor(VARROCK_CHEST[0] - 1, VARROCK_CHEST[1]);
  tick(2);
  click(player, VARROCK_CLOSED, 1, VARROCK_CHEST);
  assert.ok(until(() => animations.includes(536)), "human_openchest 536");
  assert.deepEqual(sounds, [[52, 1, 0]], "synth 52");
  assert.ok(hasLoc(VARROCK_CLOSED, VARROCK_CHEST), "still closed on the animation tick");
  tick();
  assert.ok(hasLoc(VARROCK_OPEN, VARROCK_CHEST) && !hasLoc(VARROCK_CLOSED, VARROCK_CHEST), "open a tick later");

  click(player, VARROCK_OPEN, 1, VARROCK_CHEST);
  assert.ok(until(() => messages.length > 0));
  assert.deepEqual(messages, ["You search the chest but find nothing."]);

  click(player, VARROCK_OPEN, 2, VARROCK_CHEST);
  assert.ok(until(() => animations.includes(535)), "human_closechest 535");
  assert.deepEqual(sounds.at(-1), [51, 1, 0], "synth 51");
  tick();
  assert.ok(hasLoc(VARROCK_CLOSED, VARROCK_CHEST) && !hasLoc(VARROCK_OPEN, VARROCK_CHEST), "closed a tick later");
});

test("a Varrock chest that the map places open shuts too", () => {
  const { player } = actor(VARROCK_OPEN_CHEST[0], VARROCK_OPEN_CHEST[1] + 1);
  assert.ok(hasLoc(VARROCK_OPEN, VARROCK_OPEN_CHEST));
  click(player, VARROCK_OPEN, 2, VARROCK_OPEN_CHEST);
  assert.ok(until(() => hasLoc(VARROCK_CLOSED, VARROCK_OPEN_CHEST)));
  assert.ok(!hasLoc(VARROCK_OPEN, VARROCK_OPEN_CHEST));
});

test("the Burgh de Rott chest opens and closes the same way, and its Search is the garlic's (rsprox 3056 t2952-2971)", () => {
  const { player, messages, animations } = actor(BURGH_CHEST[0], BURGH_CHEST[1] - 1);
  click(player, BURGH_CLOSED, 1, BURGH_CHEST);
  assert.ok(until(() => hasLoc(BURGH_OPEN, BURGH_CHEST)));
  assert.ok(animations.includes(536));
  click(player, BURGH_OPEN, 1, BURGH_CHEST);
  assert.ok(until(() => messages.length > 0));
  assert.equal(messages[0], "You search the chest...");
  animations.length = 0;
  click(player, BURGH_OPEN, 2, BURGH_CHEST);
  assert.ok(until(() => hasLoc(BURGH_CLOSED, BURGH_CHEST)));
  assert.deepEqual(animations, [535]);
});

// Issue 8071: each Open or Shut changes the chest for 299 ticks from the tick the new loc appears,
// then the map's chest is back (rsprox 3178: 375/378 open at t4296, closed at t4595). A Shut drops
// the Open's countdown; a chest the map places open opens again (rsprox 3231: the broken chest 2380
// shut at t5249, back at t5548; 365: wardrobe 388/390 shut at t8789, open at t9088).
test("an opened chest closes by itself 299 ticks after it opened (#8071)", () => {
  const { player } = actor();
  click(player, CLOSED, 1);
  assert.ok(until(() => hasLoc(OPEN)), "open");
  player.setRegistered(false); // nobody stays to click it
  tick(298);
  assert.ok(hasLoc(OPEN), "still open 298 ticks after it opened");
  tick();
  assert.ok(hasLoc(CLOSED) && !hasLoc(OPEN), "the map's closed chest 299 ticks after");
});

test("a Shut drops the Open's countdown: the chest stays shut, and a later Open counts afresh (#8071)", () => {
  const { player } = actor();
  click(player, CLOSED, 1);
  assert.ok(until(() => hasLoc(OPEN)));
  tick(100);
  click(player, OPEN, 3);
  assert.ok(until(() => hasLoc(CLOSED)), "shut 100 ticks in");
  tick(250); // past the Open's 299
  assert.ok(hasLoc(CLOSED) && !hasLoc(OPEN), "nothing happens when the Open's time would have run out");
  click(player, CLOSED, 1);
  assert.ok(until(() => hasLoc(OPEN)), "opened again");
  tick(298);
  assert.ok(hasLoc(OPEN), "the new Open has its own 299 ticks");
  tick();
  assert.ok(hasLoc(CLOSED));
});

test("a chest the map places open opens again 299 ticks after a Shut (#8071)", () => {
  assert.ok(until(() => hasLoc(VARROCK_OPEN, VARROCK_OPEN_CHEST), 400), "the map's open chest");
  const { player } = actor(VARROCK_OPEN_CHEST[0], VARROCK_OPEN_CHEST[1] + 1);
  click(player, VARROCK_OPEN, 2, VARROCK_OPEN_CHEST);
  assert.ok(until(() => hasLoc(VARROCK_CLOSED, VARROCK_OPEN_CHEST)), "shut");
  tick(298);
  assert.ok(hasLoc(VARROCK_CLOSED, VARROCK_OPEN_CHEST), "still shut 298 ticks after");
  tick();
  assert.ok(hasLoc(VARROCK_OPEN, VARROCK_OPEN_CHEST) && !hasLoc(VARROCK_CLOSED, VARROCK_OPEN_CHEST),
    "open again, as the map has it");
});

test("a chest that something else changed meanwhile is left alone when the countdown runs out (#8071)", () => {
  const { player } = actor();
  click(player, CLOSED, 1);
  assert.ok(until(() => hasLoc(OPEN)));
  const open = core.MapObjects.get(OPEN, new core.Location(...CHEST), null);
  const OTHER = VARROCK_OPEN; // any other loc a quest might put there
  core.ObjectManager.replaceInPlace(open, new core.GameObject(OTHER, open.getLocation().clone(),
    open.getType(), open.getFace(), null));
  tick(300);
  assert.ok(hasLoc(OTHER) && !hasLoc(CLOSED), "the other loc stays");
  const other = core.MapObjects.get(OTHER, new core.Location(...CHEST), null);
  core.ObjectManager.replaceInPlace(other, new core.GameObject(CLOSED, other.getLocation().clone(),
    other.getType(), other.getFace(), null));
});
