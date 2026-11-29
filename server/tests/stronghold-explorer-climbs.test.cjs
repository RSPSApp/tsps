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
  assert.equal(await climbUp(t, 19003, [2042, 5246, 0], [2042, 5245, 0]), "1859,5243,0", "floor 2's ladder: floor 1's start");
  assert.equal(await climbUp(t, 23705, [2123, 5251, 0], [2123, 5252, 0]), "2042,5245,0", "Wiki: the Dripping vine");
  assert.equal(await climbUp(t, 23921, [2358, 5216, 0], [2358, 5215, 0]), "2123,5252,0", "floor 4's Boney ladder");
});
