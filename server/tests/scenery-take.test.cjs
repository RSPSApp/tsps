// Run after `yarn build`: node --test tests/scenery-take.test.cjs
// Free items from scenery: a small fishing net in Lumbridge Swamp, Molch Island's king worm, the chicken coops and the Rimmington mine spade
// (plugins/objects/SceneryTake.plugin.js, plugins/objects/ScenerySearch.plugin.js). Real engine: every plugin loaded,
// a real Player, real object_option packets, tick by tick. No client ran.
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
const { PrivateArea } = require("../dist/game/model/areas/impl/PrivateArea");

const NET_LOC = 674;
const NET = 303;
const WORM_LOC = 34648;
const WORM = 2162;
const WORM_TILE = [1365, 3632, 0];
const EGG = 1944;
const SPADE = 952;
const SPADE_LOC = 9662;
const NO_SPADE_LOC = 10626;
const PICKUPFLOOR = 827;
const PICKUPTABLE = 832;
const NET_TILE = [3244, 3159, 0];
const SPADE_TILE = [2979, 3241, 0];
const COOPS = [[5573, 3227, 3301, 0], [5572, 3229, 3301, 0], [5571, 3232, 3301, 0], [5572, 3016, 3296, 0]];
const NO_ROOM = "You haven't got room to hold that.";
const HAVE_SPADE = "You already have a spade.";
const COOP_EGG = "You search the coop and find an egg.";
const COOP_FULL = "You search the coop and find an egg but you don't have room to take it.";
const SPADE_RESPAWN_TICKS = 77; // rsprox 233/00468: taken on tick 249, back on 326

let core;
let next = 9300;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

/** A player at `at` with an empty inventory; `f.seen` notes "TICK KIND VALUE" from the click on. */
function actor(t, at) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("takeqa" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(at[0], at[1], at[2]));
  p.needsPlacement = false;
  for (let slot = 0; slot < 28; slot++) p.getInventory().setItem(slot, new core.Item(-1, 0));
  const c = new ClientConnection(channel);
  c.player = p;
  const f = { p, c, clock: 0, seen: [] };
  const note = (kind, value) => f.seen.push(`${f.clock} ${kind} ${value}`);
  const sender = p.getPacketSender();
  t.mock.method(sender, "sendMessage", (text) => { note("message", text); return sender; });
  t.mock.method(sender, "sendSoundEffect", (id) => { note("sound", id); return sender; });
  const animate = p.performAnimation.bind(p);
  t.mock.method(p, "performAnimation", (animation) => { note("anim", animation.getId()); return animate(animation); });
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
    core.TaskManager.cancelTasks(p);
  });
  return f;
}

const count = (f, id) => f.p.getInventory().getAmount(id);
const here = (f) => `${f.p.getLocation().getX()},${f.p.getLocation().getY()}`;

/**
 * One tick in World.process's order (tasks, then each player's packets, steps and reach, in the order given): notes
 * each player's steps and the items that came in.
 */
function worldTick(fs, ids = [NET, EGG, SPADE, WORM]) {
  const before = fs.map((f) => ({ items: ids.map((id) => count(f, id)), at: here(f) }));
  core.World.processCycle++;
  for (const f of fs) f.clock++;
  core.TaskManager.process();
  for (const f of fs) {
    f.c.processTurnPackets();
    f.p.getMovementQueue().process();
    core.TaskManager.processWalkTo(f.p.getIndex());
  }
  fs.forEach((f, n) => {
    ids.forEach((id, i) => {
      const gained = count(f, id) - before[n].items[i];
      if (gained > 0) f.seen.push(`${f.clock} item ${id}x${gained}`);
    });
    if (here(f) !== before[n].at) f.seen.push(`${f.clock} step ${here(f)}`);
  });
}

const tick = (f) => worldTick([f]);

async function click(f, id, [x, y]) {
  await f.c.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
}

function fill(f, free = 0) {
  for (let slot = 0; slot < 28 - free; slot++) {
    if (f.p.getInventory().get(slot)?.getId?.() > 0) continue;
    f.p.getInventory().setItem(slot, new core.Item(core.ItemIdentifiers.LOGS, 1));
  }
}

/** The loc on the spade's tile: its id, or null. */
function spadeLoc() {
  const [x, y, z] = SPADE_TILE;
  const at = new core.Location(x, y, z);
  const ids = core.MapObjects.getObjectsAt(at, null).map((object) => object.getId());
  return [SPADE_LOC, NO_SPADE_LOC].find((id) => ids.includes(id)) ?? null;
}

/** Ticks from the click until nothing more is noted for six ticks. */
function settle(f) {
  let quiet = 0;
  for (let i = 0; i < 40 && quiet < 6; i++) {
    const seen = f.seen.length;
    tick(f);
    quiet = f.seen.length === seen ? quiet + 1 : 0;
  }
}

/**
 * What happened after the walk, as "TICKS KIND VALUE" sorted within a tick, TICKS counted from the last step (the
 * arrival); with no step, from the tick before the first click (f.base).
 */
function sinceArrival(f) {
  const steps = f.seen.filter((line) => line.split(" ")[1] === "step");
  const arrival = steps.length ? Number(steps.at(-1).split(" ")[0]) : f.base;
  return f.seen.filter((line) => line.split(" ")[1] !== "step")
    .map((line) => {
      const [at, ...rest] = line.split(" ");
      return [Number(at) - arrival, rest.join(" ")];
    })
    .sort((a, b) => a[0] - b[0] || a[1].localeCompare(b[1]))
    .map(([at, rest]) => `+${at} ${rest}`);
}

/** Walks `f` up to the loc and ticks until its op has fired and waits out the arrive delay. */
async function walkUpUntilDelayed(f, id, tile) {
  await click(f, id, tile);
  let i = 0;
  do tick(f); while (core.TaskManager.hasWalkToTask(f.p.getIndex()) && ++i < 10);
  assert.ok(!core.TaskManager.hasWalkToTask(f.p.getIndex()), "the op fired");
  assert.ok(f.p.getMovementQueue().didMovePreviousCycle(), "on the tick after a step, so it waits out the delay");
  assert.deepEqual(sinceArrival(f), [], "and has done nothing yet");
}

/** Clicks once a tick from beside the loc, `times` times, then lets it settle. */
async function clickEveryTick(f, id, tile, times) {
  f.seen.length = 0;
  f.base = f.clock;
  for (let i = 0; i < times; i++) {
    await click(f, id, tile);
    tick(f);
  }
  settle(f);
}

test("the net: pickupfloor two ticks after the arrival, the net and sound 2582 a tick later, no message", async (t) => {
  core.RegionManager.loadMapFiles(NET_TILE[0], NET_TILE[1]);
  const f = actor(t, [3244, 3162, 0]);
  await click(f, NET_LOC, NET_TILE);
  settle(f);
  t.diagnostic(f.seen.join(" | "));
  assert.deepEqual(sinceArrival(f), [`+2 anim ${PICKUPFLOOR}`, `+3 item ${NET}x1`, "+3 sound 2582"]);
});

test("the net stays: taken again while one is carried, a net every other tick when clicked every tick", async (t) => {
  core.RegionManager.loadMapFiles(NET_TILE[0], NET_TILE[1]);
  const f = actor(t, [3244, 3162, 0]);
  await click(f, NET_LOC, NET_TILE);
  settle(f);
  assert.equal(count(f, NET), 1);
  await clickEveryTick(f, NET_LOC, NET_TILE, 4);
  t.diagnostic(f.seen.join(" | "));
  assert.deepEqual(sinceArrival(f), [
    `+1 anim ${PICKUPFLOOR}`, `+2 item ${NET}x1`, "+2 sound 2582", `+3 anim ${PICKUPFLOOR}`, `+4 item ${NET}x1`,
    "+4 sound 2582",
  ]);
  const there = core.MapObjects.getObjectsAt(new core.Location(...NET_TILE), null).map((object) => object.getId());
  assert.ok(there.includes(NET_LOC), "the net is still there");
});

/** Net locs within two tiles of x,y, on any level. */
function netLocsNear(x, y) {
  core.RegionManager.loadMapFiles(x, y);
  const found = [];
  for (let z = 0; z < 4; z++) {
    for (let dx = -2; dx <= 2; dx++) {
      for (let dy = -2; dy <= 2; dy++) {
        const ids = core.MapObjects.getObjectsAt(new core.Location(x + dx, y + dy, z), null).map((o) => o.getId());
        if (ids.includes(NET_LOC)) found.push(`${x + dx},${y + dy},${z}`);
      }
    }
  }
  return found;
}

test("no ground-item small fishing net lies on or beside a net loc: the loc is where live has the net", () => {
  const rows = require("../data/definitions/ground-items.json").filter((row) => row.id === NET);
  const swamp = netLocsNear(3244, 3157);
  assert.deepEqual(swamp, ["3244,3159,0", "3245,3156,0"], "the check finds the Lumbridge Swamp nets");
  const shipwreckCove = ({ location }) => location.x === 1572 && location.y === 3319;
  assert.ok(rows.some(shipwreckCove), "Shipwreck Cove's ground net, an item spawn on the Wiki, stays");
  const beside = rows.map(({ location: { x, y } }) => [`${x},${y}`, netLocsNear(x, y)])
    .filter(([, near]) => near.length);
  assert.deepEqual(beside, []);
});

test("the net with a full inventory: the no-room line a tick after the arrival, nothing else", async (t) => {
  core.RegionManager.loadMapFiles(NET_TILE[0], NET_TILE[1]);
  const f = actor(t, [3244, 3162, 0]);
  fill(f);
  await click(f, NET_LOC, NET_TILE);
  settle(f);
  assert.deepEqual(sinceArrival(f), [`+1 message ${NO_ROOM}`]);
});

test("Molch Island's king worm: one a take, as the net, and it stays for the next taker (Wiki)", async (t) => {
  core.RegionManager.loadMapFiles(WORM_TILE[0], WORM_TILE[1]);
  const [f, g] = [actor(t, [1365, 3635, 0]), actor(t, [1365, 3633, 0])];
  await click(f, WORM_LOC, WORM_TILE);
  settle(f);
  assert.deepEqual(sinceArrival(f), [`+2 anim ${PICKUPFLOOR}`, `+3 item ${WORM}x1`, "+3 sound 2582"]);
  await clickEveryTick(f, WORM_LOC, WORM_TILE, 4);
  assert.deepEqual(sinceArrival(f).filter((line) => line.includes("item")), [`+2 item ${WORM}x1`, `+4 item ${WORM}x1`]);
  await click(g, WORM_LOC, WORM_TILE);
  settle(g);
  assert.equal(count(g, WORM), 1);
  const there = core.MapObjects.getObjectsAt(new core.Location(...WORM_TILE), null).map((object) => object.getId());
  assert.ok(there.includes(WORM_LOC));
});

test("the king worm with a full inventory: the no-room line only; a pack filled before it arrives gets none", async (t) => {
  core.RegionManager.loadMapFiles(WORM_TILE[0], WORM_TILE[1]);
  const f = actor(t, [1365, 3633, 0]);
  fill(f, 1);
  await click(f, WORM_LOC, WORM_TILE);
  tick(f);
  fill(f);
  settle(f);
  assert.equal(count(f, WORM), 0);
  f.seen.length = 0;
  await click(f, WORM_LOC, WORM_TILE);
  settle(f);
  assert.deepEqual(f.seen.map((line) => line.split(" ").slice(1).join(" ")), [`message ${NO_ROOM}`]);
});

test("a player who logs out with the king worm on its way gets none", async (t) => {
  core.RegionManager.loadMapFiles(WORM_TILE[0], WORM_TILE[1]);
  const f = actor(t, [1365, 3633, 0]);
  await click(f, WORM_LOC, WORM_TILE);
  tick(f);
  assert.ok(f.seen.some((line) => line.endsWith(`anim ${PICKUPFLOOR}`)), "reaching for it");
  PM.emitPlayerLogout({ player: f.p, username: f.p.getUsername() });
  f.p.setRegistered(false);
  settle(f);
  assert.equal(count(f, WORM), 0);
});

test("Molch Island's four ground king worms stay, and none lies on the scenery's tile (Wiki)", () => {
  const rows = require("../data/definitions/ground-items.json").filter((row) => row.id === WORM);
  const island = rows.map(({ location: { x, y } }) => `${x},${y}`).filter((at) => at.startsWith("13"));
  assert.deepEqual(island, ["1363,3636", "1364,3635", "1371,3633", "1372,3635"]);
});

for (const [id, x, y, z] of COOPS) {
  test(`coop ${id} at ${x},${y}: an egg two ticks after the arrival, then one on every tick's search`, async (t) => {
    core.RegionManager.loadMapFiles(x, y);
    const f = actor(t, [x, y - 2, z]);
    await click(f, id, [x, y]);
    settle(f);
    t.diagnostic(f.seen.join(" | "));
    assert.deepEqual(sinceArrival(f), [
      `+2 anim ${PICKUPTABLE}`, `+2 item ${EGG}x1`, `+2 message ${COOP_EGG}`, "+2 sound 2581",
    ]);
    await clickEveryTick(f, id, [x, y], 3);
    assert.deepEqual(sinceArrival(f).filter((line) => line.includes(" item ")),
      ["+1 item 1944x1", "+2 item 1944x1", "+3 item 1944x1"]);
  });
}

test("a coop walked up to and clicked every tick: the click during the arrive delay does nothing", async (t) => {
  const [id, x, y, z] = COOPS[0];
  core.RegionManager.loadMapFiles(x, y);
  const f = actor(t, [x, y - 2, z]);
  await click(f, id, [x, y]);
  tick(f);
  assert.ok(f.seen.some((line) => line.includes(" step ")), "arrived on the first tick");
  for (let i = 0; i < 4; i++) {
    await click(f, id, [x, y]);
    tick(f);
  }
  settle(f);
  t.diagnostic(f.seen.join(" | "));
  // From beside, every tick's search gives an egg (the coop tests above); here the one on +2 is the delay's.
  assert.deepEqual(sinceArrival(f).filter((line) => line.includes(" item ")),
    [`+2 item ${EGG}x1`, `+3 item ${EGG}x1`, `+4 item ${EGG}x1`]);
});

test("a coop walked up to, a walk click on the tick the search is due: ignored, as input during the delay (osrs-docs)", async (t) => {
  const [id, x, y, z] = COOPS[0];
  core.RegionManager.loadMapFiles(x, y);
  const f = actor(t, [x, y - 2, z]);
  await click(f, id, [x, y]);
  tick(f);
  tick(f);
  const at = `${f.p.getLocation().getX()},${f.p.getLocation().getY()}`;
  await f.c.dispatch([{ type: "move", worldX: x, worldY: y - 4, modifierFlags: 0 }]);
  tick(f);
  settle(f);
  assert.equal(count(f, EGG), 1, "the delayed search still finds its egg");
  assert.equal(`${f.p.getLocation().getX()},${f.p.getLocation().getY()}`, at, "the walk click does nothing");
});

/**
 * What happens to the player between a coop search's op and its delayed act (a function that may return its undo),
 * and whether an egg still comes.
 */
const DURING_DELAY = [
  ["nothing", () => {}, 1],
  ["hitpoints drop to 0", (f) => void f.p.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 0, false), 0],
  ["dying, hitpoints left", (f) => {
    f.p.appendDeath();
    f.p.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 10, false);
  }, 0],
  ["logged out", (f) => {
    PM.emitPlayerLogout({ player: f.p, username: f.p.getUsername() });
    f.p.setRegistered(false);
  }, 0],
  ["moved into a private area on the same tile", (f) => {
    const area = new (class extends PrivateArea {})();
    area.add(f.p);
    assert.equal(f.p.getPrivateArea(), area, "in the private area");
    return () => area.remove(f.p);
  }, 0],
];

for (const [what, happen, eggs] of DURING_DELAY) {
  test(`a coop walked up to, ${what} during the arrive delay: ${eggs ? "an egg" : "no egg"}`, async (t) => {
    const [id, x, y, z] = COOPS[0];
    core.RegionManager.loadMapFiles(x, y);
    const f = actor(t, [x, y - 2, z]);
    await walkUpUntilDelayed(f, id, [x, y]);
    const undo = happen(f);
    tick(f);
    undo?.();
    assert.equal(count(f, EGG), eggs);
  });
}

test("a coop with a full inventory: the no-room line a tick after the arrival, nothing else", async (t) => {
  const [id, x, y, z] = COOPS[0];
  core.RegionManager.loadMapFiles(x, y);
  const f = actor(t, [x, y - 2, z]);
  fill(f);
  await click(f, id, [x, y]);
  settle(f);
  assert.deepEqual(sinceArrival(f), [`+1 message ${COOP_FULL}`]);
});

test("the spade: pickuptable, spade, sound 2733, empty loc two ticks after arrival; back 77 ticks later", async (t) => {
  core.RegionManager.loadMapFiles(SPADE_TILE[0], SPADE_TILE[1]);
  assert.equal(spadeLoc(), SPADE_LOC);
  const f = actor(t, [2979, 3238, 0]);
  await click(f, SPADE_LOC, SPADE_TILE);
  let swapped = null;
  for (let i = 0; i < 12; i++) {
    tick(f);
    if (swapped === null && spadeLoc() === NO_SPADE_LOC) swapped = f.clock;
  }
  t.diagnostic(f.seen.join(" | "));
  assert.deepEqual(sinceArrival(f), [`+2 anim ${PICKUPTABLE}`, `+2 item ${SPADE}x1`, "+2 sound 2733"]);
  const taken = Number(f.seen.find((line) => line.includes(" item ")).split(" ")[0]);
  assert.equal(swapped, taken, "the empty loc on the take's tick");
  while (f.clock < taken + SPADE_RESPAWN_TICKS - 1) tick(f);
  assert.equal(spadeLoc(), NO_SPADE_LOC, "still empty a tick before");
  tick(f);
  assert.equal(spadeLoc(), SPADE_LOC, `back ${SPADE_RESPAWN_TICKS} ticks after the take`);
  f.p.getInventory().delete(SPADE, 1);
  await click(f, SPADE_LOC, SPADE_TILE);
  settle(f);
  assert.equal(count(f, SPADE), 1, "the spade that came back can be taken again");
  for (let i = 0; i < SPADE_RESPAWN_TICKS; i++) tick(f);
  assert.equal(spadeLoc(), SPADE_LOC, "and comes back again");
});

test("a player beside takes the spade on the tick a walker's take falls due: one spade between them", async (t) => {
  core.RegionManager.loadMapFiles(SPADE_TILE[0], SPADE_TILE[1]);
  assert.equal(spadeLoc(), SPADE_LOC);
  const walker = actor(t, [2979, 3238, 0]);
  const beside = actor(t, [2979, 3240, 0]);
  const both = [walker, beside];
  await click(walker, SPADE_LOC, SPADE_TILE);
  worldTick(both);
  assert.ok(walker.seen.some((line) => line.includes(" step ")), "the walker arrives on the first tick");
  // On the second tick the walker's op fires and waits out the arrive delay, and the other takes the spade at once.
  await click(beside, SPADE_LOC, SPADE_TILE);
  for (let i = 0; i < 5; i++) worldTick(both);
  t.diagnostic(`walker: ${walker.seen.join(" | ")}; beside: ${beside.seen.join(" | ")}`);
  assert.equal(count(beside, SPADE), 1, "the player beside takes it");
  assert.equal(count(walker, SPADE), 0, "the walker's delayed take finds it gone");
  assert.ok(!walker.seen.some((line) => line.includes(" message ")), "and says nothing");
  assert.equal(spadeLoc(), NO_SPADE_LOC);
  for (let i = 0; i < SPADE_RESPAWN_TICKS; i++) worldTick(both);
  assert.equal(spadeLoc(), SPADE_LOC);
});

test("moved away during the arrive delay: no spade, and the spade stays", async (t) => {
  core.RegionManager.loadMapFiles(SPADE_TILE[0], SPADE_TILE[1]);
  assert.equal(spadeLoc(), SPADE_LOC);
  const f = actor(t, [2979, 3238, 0]);
  await walkUpUntilDelayed(f, SPADE_LOC, SPADE_TILE);
  f.p.moveTo(new core.Location(2975, 3236, 0));
  settle(f);
  assert.equal(count(f, SPADE), 0);
  assert.equal(spadeLoc(), SPADE_LOC);
});

test("the spade while one is in the inventory: the already-have line a tick after arrival; spade stays", async (t) => {
  core.RegionManager.loadMapFiles(SPADE_TILE[0], SPADE_TILE[1]);
  const f = actor(t, [2979, 3238, 0]);
  f.p.getInventory().setItem(0, new core.Item(SPADE, 1));
  const events = [];
  const emit = PM.emitObjectInteraction;
  t.mock.method(PM, "emitObjectInteraction", (event, ...rest) => {
    events.push(event);
    return emit.call(PM, event, ...rest);
  });
  await click(f, SPADE_LOC, SPADE_TILE);
  settle(f);
  assert.ok(events.length && events.every((event) => event.handled), "the click is the plugin's, not core's");
  assert.deepEqual(sinceArrival(f), [`+1 message ${HAVE_SPADE}`]);
  assert.equal(count(f, SPADE), 1);
  assert.equal(spadeLoc(), SPADE_LOC);
});

test("the spade, full inventory: the no-room line a tick after the arrival, even with a spade carried", async (t) => {
  core.RegionManager.loadMapFiles(SPADE_TILE[0], SPADE_TILE[1]);
  const f = actor(t, [2979, 3238, 0]);
  f.p.getInventory().setItem(0, new core.Item(SPADE, 1));
  fill(f);
  await click(f, SPADE_LOC, SPADE_TILE);
  settle(f);
  assert.deepEqual(sinceArrival(f), [`+1 message ${NO_ROOM}`]);
  assert.equal(spadeLoc(), SPADE_LOC);
});

const AXE_LOC = 5581, NO_AXE_LOC = 5582, AXE = 1351, AXE_SOUND = 2733;
const AXE_RETURNS = 49; // rsprox 226/1695: taken on tick 8997, back on 9046
const LOGS_TILE = [3232, 3296, 0];
const logsLoc = ([x, y, z]) => {
  const ids = core.MapObjects.getObjectsAt(new core.Location(x, y, z), null).map((object) => object.getId());
  return [AXE_LOC, NO_AXE_LOC].find((id) => ids.includes(id)) ?? null;
};
/** Takes from the logs at `at` with `held` carried and `worn` in hand: what the player gets. */
async function takeAxe(t, at, { held = [], worn = null, full = false } = {}) {
  core.RegionManager.loadMapFiles(at[0], at[1]);
  assert.equal(logsLoc(at), AXE_LOC);
  const f = actor(t, [at[0] - 1, at[1], at[2]]);
  held.forEach((id, slot) => f.p.getInventory().setItem(slot, new core.Item(id, 1)));
  if (worn) f.p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(worn, 1));
  if (full) fill(f);
  const boxes = [], talk = f.p.getDialogueManager(), start = talk.startDialogues.bind(talk);
  t.mock.method(talk, "startDialogues", (chain, ...rest) => {
    boxes.push([...chain.getDialogues().values()][0].getText());
    return start(chain, ...rest);
  });
  const had = count(f, AXE);
  await click(f, AXE_LOC, at);
  for (let i = 0; i < 3 && !boxes.length; i++) tick(f);
  return { f, gained: count(f, AXE) - had, text: boxes[0], loc: logsLoc(at) };
}

test("the logs by Lumbridge and in the Avium Savannah: a bronze axe, sound 2733, a box, and the axe back 49 ticks later (226/1695)", async (t) => {
  for (const at of [LOGS_TILE, [3186, 3277, 0], [1683, 2975, 0]]) {
    const { f, gained, text, loc } = await takeAxe(t, at);
    assert.equal(gained, 1, `${at}`);
    assert.equal(text, "You take a bronze axe from the logs.");
    assert.equal(loc, NO_AXE_LOC);
    assert.ok(f.seen.some((line) => line.endsWith(`sound ${AXE_SOUND}`)), f.seen.join(" | "));
    assert.equal(f.seen.some((line) => line.includes(" anim ")), false, "no animation");
    for (let i = 1; i < AXE_RETURNS; i++) tick(f);
    assert.equal(logsLoc(at), NO_AXE_LOC);
    tick(f);
    assert.equal(logsLoc(at), AXE_LOC);
  }
});

test("the logs keep their axe from a player with one, carried or worn, a battleaxe included (241/911405; Wiki)", async (t) => {
  const I = core.ItemIdentifiers;
  for (const options of [{ held: [AXE] }, { held: [I.RUNE_BATTLEAXE] }, { worn: I.DRAGON_AXE }, { worn: core.ItemIdentifiers.ZOMBIE_AXE }]) {
    const { gained, text, loc } = await takeAxe(t, LOGS_TILE, options);
    assert.equal(gained, 0, JSON.stringify(options));
    assert.equal(text, "You already have an axe.");
    assert.equal(loc, AXE_LOC);
  }
  const pick = await takeAxe(t, LOGS_TILE, { full: true });
  assert.equal(pick.gained, 0);
  assert.equal(pick.text, NO_ROOM);
  assert.equal(pick.loc, AXE_LOC);
});

test("no ground bronze axe lies on or beside the logs (Wiki: those are the logs')", () => {
  const near = require("../data/definitions/ground-items.json").filter(({ id, location }) => id === AXE
    && [LOGS_TILE, [3186, 3277, 0]].some(([x, y]) => Math.abs(location.x - x) <= 1 && Math.abs(location.y - y) <= 1));
  assert.deepEqual(near, []);
});
