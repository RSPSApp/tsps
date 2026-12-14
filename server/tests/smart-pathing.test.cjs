// Run after `yarn build`: node --test tests/smart-pathing.test.cjs
//
// Smart NPC pathing: a flagged NPC (Combat.SMART_PATHING_FLAG) chases through the route finder
// (PathFinder.calculateSmartPursuit) instead of the naive one-checkpoint pursuit, rebuilt every
// tick. Wiki: Tormented Demon - they "possess the ability to routefind, allowing them to move
// around objects"; Vardorvis/Strategies - "able to chase after players with routefinding";
// Fremennik warband berserker - "able to use routefinding, and as such will move around pillars";
// Balance Elemental - "makes use of routefinding to avoid being safe-spotted"; Evelot (Secrets of
// the North) - "uses routefinding and therefore cannot be safespotted"; the Fortis Colosseum
// minotaur's Red Flag handicap - "gain the ability to routefind and become capable of moving
// around pillars". Here both replays are a full live capture of a fight each (revision 243,
// anonymised; local recordings 1002648 and 1002653): the Araxxor lair (a 7x7 boss, 144 pursuit steps) and the tormented demons' Ancient
// Guthixian Temple (a 3x3 demon, 50 pursuit steps), driven tile by tile through the real Combat
// cycle, the real route finder and the real collision map. On every pursuit tick (the target
// further than adjacent) the engine must take the recorded step, and where the Araxxor recording
// stands outside its scripted specials it must stand too (all 19 of those stands are the route
// finder's moveNear fallback: the player is out of reach behind the rocks, so the boss walks to the
// nearest tile it can and holds there). The naive chase reproduces only 75 of the 144 recorded
// Araxxor steps and 23 of the 50 demon steps (asserted below), and at the Araxxor wall below it has
// no legal step at all - the safespot this flag exists to remove.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const ArxShared = require("../plugins/bosses/araxxor/Shared.Araxxor");
const ArxArea = require("../plugins/bosses/araxxor/Area.Araxxor");
const TdShared = require("../plugins/bosses/tormenteddemons/Shared.TormentedDemons");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { Combat } = require("../dist/game/content/combat/Combat");
const { PathFinder } = require("../dist/game/model/movement/path/PathFinder");
const { ARAXXOR_TRACE, DEMON_TRACE } = require("./helpers/smart-pathing-trace.cjs");
const PUBLIC = require("./helpers/smart-pathing-public-trace.cjs");

// Cache ids with the footprint sizes the two replays need and no plugin combat method of their
// own, so the engine's own melee chase (attack range 1) drives the pursuit branch.
const SEVEN_BY_SEVEN = 11744; // size 7
const THREE_BY_THREE = 240; // Black demon, size 3
const FIVE_BY_FIVE = 7405; // King kurask, size 5
// The Araxxor lair (region 56,153) and the Ancient Guthixian Temple (region 63,69).
const LAIR = [3631, 9814];
const TEMPLE = [4070, 4427];

/** The capture's scripted holds, where live pauses pursuit entirely: the spawn animation, and
 *  every acid special (its cannon animation and the pools it leaves), padded for the wind-up.
 *  Outside these the recording's stills are the route finder's own stop: all 19 are the moveNear
 *  fallback (the player stands where no footprint position can touch them), none a "reached". */
const HOLDS = [[25, 29], [66, 79], [108, 119], [150, 160], [198, 207], [240, 249], [282, 293],
  [324, 336], [366, 380], [408, 418]];

let core;
let next = 8100;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...LAIR);
  core.RegionManager.loadMapFiles(3560, 9814);
  core.RegionManager.loadMapFiles(...TEMPLE);
  core.RegionManager.loadMapFiles(4070, 4390);
  core.RegionManager.loadMapFiles(2924, 5202); // Nex's chamber
  core.RegionManager.loadMapFiles(1501, 10076); // Yama's arena
  core.RegionManager.loadMapFiles(1362, 4510); // Amoxliatl's chamber
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

/** An NPC and the player it chases, ticked by hand in World's order (no server loop). */
function chase(t, npcId, { flag = true, npcAt, playerAt } = {}) {
  let cycle = 5000 + next * 100;
  t.mock.method(core.World, "getProcessCycle", () => cycle);
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("pathqa" + p.getIndex());
  p.setRegistered(true);
  p.setLocation(new core.Location(playerAt[0], playerAt[1], 0));
  p.needsPlacement = false;
  p.setHitpoints(990);
  const npc = core.NPC.create(npcId, new core.Location(npcAt[0], npcAt[1], 0));
  npc.setRegistered(true);
  npc.setNeedsPlacement(false);
  if (flag) npc.setFlag(Combat.SMART_PATHING_FLAG);
  // The recorded bosses chase inside their own arenas (a private instance never leashes, Combat
  // shouldRetreat); this NPC's spawn is where the trace starts, and the kiting player leaves its
  // aggression range mid-recording, so give the chase the same no-leash rule.
  npc.setFlag("combat:no-retreat");
  npc.getCombat().attack(p);
  let open = true;
  /** Takes the pair out of the world the way live does: the harness pins tiles by teleport, so
   *  an entity's tile occupancy is stale wherever it ended up, and a leftover occupant blocks the
   *  next chase's steps (entity collision). A hidden NPC holds no tile (World) and a player who
   *  defers occupancy stops blocking NPCs - both public engine state, used the same way by live
   *  mechanics (a burrowed NPC, a player an NPC just stepped off). */
  const close = () => {
    if (!open) return;
    open = false;
    npc.getCombat().reset();
    npc.setRegistered(false);
    npc.setVisible(false);
    p.setRegistered(false);
    p.deferTileOccupancy();
    core.TaskManager.cancelTasks(p.getIndex());
  };
  t.after(close);
  /** Places both where the capture had them: the NPC at its end-of-last-tick tile, the player at
   *  theirs (the combat phase reads last tick's positions), then one processed tick. */
  const at = () => [npc.getLocation().getX(), npc.getLocation().getY()];
  const place = (npcTile, playerTile) => {
    npc.setLocation(new core.Location(npcTile[0], npcTile[1], 0));
    p.setLocation(new core.Location(playerTile[0], playerTile[1], 0));
  };
  const tick = () => {
    cycle++;
    core.TaskManager.process();
    npc.process();
    p.getMovementQueue().process();
  };
  return { p, npc, place, tick, at, close };
}

/** Chebyshev distance between a size x size footprint and a player tile. */
function gap(npcTile, playerTile, size) {
  const dx = Math.max(npcTile[0] - playerTile[0], 0, playerTile[0] - (npcTile[0] + size - 1));
  const dy = Math.max(npcTile[1] - playerTile[1], 0, playerTile[1] - (npcTile[1] + size - 1));
  return Math.max(dx, dy);
}

/** Replays a recorded chase. Only pursuit ticks are processed (the target further than adjacent):
 *  the NPC must take the recorded step there, and where the recording stands outside its
 *  scripted holds it must stand (unless the NPC's own attack cycle holds it still, which is not
 *  this flag: the tormented demon stands while it tries to melee). Everything closer than
 *  pursuit is the under-target step-off and the attack cycle, not this flag. */
function replayChase(t, name, trace, npcId, size, holds, assertStills = true) {
  const held = (tick) => holds.some(([lo, hi]) => tick >= lo && tick <= hi);
  const moved = [];
  const stood = [];
  for (let i = 1; i < trace.length; i++) {
    const [tick, x, y, step, px, py] = trace[i];
    const [prevTick, prevX, prevY, , prevPx, prevPy] = trace[i - 1];
    if (gap([prevX, prevY], [prevPx, prevPy], size) < 2) continue;
    if (step !== null) moved.push(i);
    else if (!held(tick) && assertStills) stood.push(i);
  }
  const h = chase(t, npcId, { npcAt: [trace[0][1], trace[0][2]], playerAt: [trace[0][4], trace[0][5]] });
  assert.equal(h.npc.getSize(), size, "PRE: the NPC's footprint size");
  for (const i of [...moved, ...stood]) {
    const [tick, x, y, step, , ] = trace[i];
    const [, prevX, prevY, , prevPx, prevPy] = trace[i - 1];
    const label = name + " t=" + tick;
    h.place([prevX, prevY], [prevPx, prevPy]);
    h.tick();
    if (step !== null) {
      assert.deepEqual(h.at(), [x, y],
        label + ": the smart chase must take the recorded step [" + step + "] from (" + prevX + "," + prevY + ")");
    } else {
      assert.deepEqual(h.at(), [prevX, prevY],
        label + ": the route finder says reached, so the chase must stand");
    }
  }
  return { moved: moved.length, stood: stood.length };
}

test("a 7x7 Araxxor replays her recorded pursuit through the lair, step for step", (t) => {
  const { moved, stood } = replayChase(t, "Araxxor", ARAXXOR_TRACE, SEVEN_BY_SEVEN, 7, HOLDS);
  assert.equal(moved, 144, "the capture's pursuit steps");
  assert.equal(stood, 19, "the capture's reached-stills outside the scripted holds");
});

test("a 3x3 tormented demon replays its recorded pursuit through the temple, step for step", (t) => {
  // The demon's own attack cycle holds it still between steps - live keeps trying to melee from
  // where it stands, ranged-attacking in between - so only the steps are asserted here; where it
  // moves, every step must be the route finder's.
  const { moved } = replayChase(t, "demon", DEMON_TRACE, THREE_BY_THREE, 3, [], false);
  assert.equal(moved, 50, "the capture's pursuit steps");
});

/** Pursuit steps (the target further than adjacent) a chase takes as recorded, and the ticks
 *  where it has no legal step at all, for the flagged or the naive chase. */
function countPursuit(t, trace, npcId, size, flag) {
  const h = chase(t, npcId, { flag, npcAt: [trace[0][1], trace[0][2]], playerAt: [trace[0][4], trace[0][5]] });
  let steps = 0, matched = 0, stuck = 0;
  for (let i = 1; i < trace.length; i++) {
    const [, x, y, step] = trace[i];
    const [, prevX, prevY, , prevPx, prevPy] = trace[i - 1];
    if (step === null || gap([prevX, prevY], [prevPx, prevPy], size) < 2) continue;
    steps++;
    h.place([prevX, prevY], [prevPx, prevPy]);
    h.tick();
    const [nx, ny] = h.at();
    if (nx === x && ny === y) matched++;
    else if (nx === prevX && ny === prevY) stuck++;
  }
  h.close();
  return { steps, matched, stuck };
}

test("the naive chase reproduces far fewer recorded steps and sticks where the flagged chase walks", (t) => {
  assert.deepEqual(countPursuit(t, ARAXXOR_TRACE, SEVEN_BY_SEVEN, 7, true), { steps: 144, matched: 144, stuck: 0 });
  assert.deepEqual(countPursuit(t, ARAXXOR_TRACE, SEVEN_BY_SEVEN, 7, false), { steps: 144, matched: 75, stuck: 7 });
  assert.deepEqual(countPursuit(t, DEMON_TRACE, THREE_BY_THREE, 3, true), { steps: 50, matched: 50, stuck: 0 });
  assert.deepEqual(countPursuit(t, DEMON_TRACE, THREE_BY_THREE, 3, false), { steps: 50, matched: 23, stuck: 14 });
});

/** Replays public-capture pursuit steps (see helpers/smart-pathing-public-trace.cjs): each row
 *  places the NPC and the player as the previous tick left them and takes the recorded number of
 *  ticks (two for Nex running), then compares the NPC's tile with the recorded one. */
function replayPublic(t, rows, npcId, size, flag) {
  const h = chase(t, npcId, { flag, npcAt: [rows[0][0], rows[0][1]], playerAt: [rows[0][2], rows[0][3]] });
  assert.equal(h.npc.getSize(), size, "PRE: the NPC's footprint size");
  let matched = 0, stuck = 0;
  const differs = [];
  for (const [x, y, px, py, ex, ey] of rows) {
    h.place([x, y], [px, py]);
    for (let k = Math.max(Math.abs(ex - x), Math.abs(ey - y)); k > 0; k--) h.tick();
    const [nx, ny] = h.at();
    if (nx === ex && ny === ey) matched++;
    else if (nx === x && ny === y) stuck++;
    differs.push(nx + "," + ny);
  }
  h.close();
  return { steps: rows.length, matched, stuck, differs };
}

/** Both chases over the same rows: the flagged one's counts, the naive one's, and on how many
 *  ticks the two take different steps (and the flagged one is the recorded one). */
function comparePublic(t, rows, npcId, size) {
  const smart = replayPublic(t, rows, npcId, size, true);
  const naive = replayPublic(t, rows, npcId, size, false);
  let apart = 0, smartRight = 0;
  rows.forEach(([, , , , ex, ey], i) => {
    if (smart.differs[i] === naive.differs[i]) return;
    apart++;
    if (smart.differs[i] === ex + "," + ey) smartRight++;
  });
  return {
    smart: [smart.steps, smart.matched, smart.stuck],
    naive: [naive.steps, naive.matched, naive.stuck],
    apart, smartRight,
  };
}

test("Nex's two public captures: the route finder reproduces her chase, the naive chase does not", (t) => {
  // rsprox.net 806 and 807 (rev 234): the naive chase has no legal step on 14 ticks in each, at the
  // room's south-east corner and west side.
  assert.deepEqual(comparePublic(t, PUBLIC.NEX_806, THREE_BY_THREE, 3),
    { smart: [435, 434, 0], naive: [435, 328, 14], apart: 108, smartRight: 107 });
  assert.deepEqual(comparePublic(t, PUBLIC.NEX_807, THREE_BY_THREE, 3),
    { smart: [437, 430, 0], naive: [437, 323, 14], apart: 112, smartRight: 109 });
});

test("Yama's two public captures: the route finder reproduces his chase, the naive chase does not", (t) => {
  // rsprox.net 799 and 3285 (rev 234).
  assert.deepEqual(comparePublic(t, PUBLIC.YAMA_799, FIVE_BY_FIVE, 5),
    { smart: [54, 45, 0], naive: [54, 14, 0], apart: 39, smartRight: 31 });
  assert.deepEqual(comparePublic(t, PUBLIC.YAMA_3285, FIVE_BY_FIVE, 5),
    { smart: [25, 21, 0], naive: [25, 1, 0], apart: 22, smartRight: 20 });
});

test("Amoxliatl's public capture: the route finder reproduces her chase, the naive chase does not", (t) => {
  // rsprox.net 1140 (rev 237).
  assert.deepEqual(comparePublic(t, PUBLIC.AMOXLIATL_1140, THREE_BY_THREE, 3),
    { smart: [99, 99, 0], naive: [99, 32, 0], apart: 67, smartRight: 67 });
});

// The wall from the Araxxor capture (t=87 of the replay above): the player is north of the boss
// behind the rock cluster, and from (3634,9819) the naive destination (3634,9820) is straight
// north into the rocks - no legal step reaches it, so the naive chase holds the wall. The capture
// walks west along the cluster's south face, the way around.
const WALL = { npc: [3634, 9819], player: [3634, 9827], step: [-1, 0], naiveDest: [3634, 9820] };

test("the naive chase sticks at the wall the recording walks around; the flag walks it", (t) => {
  // Flagged: the recorded first step west along the wall's south face.
  const smart = chase(t, SEVEN_BY_SEVEN, { npcAt: WALL.npc, playerAt: WALL.player });
  smart.place(WALL.npc, WALL.player);
  smart.tick();
  assert.deepEqual(smart.at(), [WALL.npc[0] + WALL.step[0], WALL.npc[1] + WALL.step[1]],
    "the smart chase walks the recorded step along the wall");
  smart.close();
  // Unflagged: the naive destination is north into the rocks and no legal step reaches it, so
  // the naive chase holds the wall - the safespot the Wiki says routefinding exists to remove.
  const naive = chase(t, SEVEN_BY_SEVEN, { flag: false, npcAt: WALL.npc, playerAt: WALL.player });
  naive.place(WALL.npc, WALL.player);
  naive.tick();
  assert.deepEqual(naive.at(), WALL.npc, "the naive chase has no legal step and sticks");
  const dest = PathFinder.naiveEntityDestination(naive.npc, naive.p);
  assert.deepEqual([dest.getX(), dest.getY()], WALL.naiveDest,
    "the naive destination itself sits in the rocks");
});

test("a smart chase stands once the route finder says reached (footprints adjacent)", (t) => {
  // The boss's footprint (7x7 from (3636,9819)) touches the player's tile: the entity reach shape
  // is satisfied, the route comes back with no waypoints and nothing is queued.
  const h = chase(t, SEVEN_BY_SEVEN, { npcAt: [3636, 9819], playerAt: [3640, 9826] });
  h.place([3636, 9819], [3640, 9826]);
  h.tick();
  assert.deepEqual(h.at(), [3636, 9819], "reached: the chase stands");
  assert.equal(h.npc.getMovementQueue().size(), 0, "nothing is queued");
});

test("a smart chase holds where it can get no nearer to a player it cannot reach (moveNear)", (t) => {
  // From the capture: the boss hovers here (footprint gap 2) for tick after tick while the player
  // stands north of the rock cluster. No route reaches them - the same finder without moveNear
  // fails - so the closest-approach fallback is what holds the boss: no waypoints, nothing queued.
  const npcAt = [3636, 9819];
  const playerAt = [3640, 9827];
  const h = chase(t, SEVEN_BY_SEVEN, { npcAt, playerAt });
  h.place(npcAt, playerAt);
  const query = (moveNear) => PathFinder.routeFinder(h.npc).findRoute({
    level: 0, srcX: npcAt[0], srcY: npcAt[1], srcSize: 7, destX: playerAt[0], destY: playerAt[1],
    destWidth: 1, destLength: 1, locAngle: 0, locShape: -2, moveNear, blockAccessFlags: 0,
    maxWaypoints: 25, allowPartialRoute: false, privateArea: null,
  });
  assert.equal(query(false).success, false, "PRE: no route reaches the player");
  assert.equal(query(true).alternative, true, "PRE: moveNear returns the closest-approach route");
  h.tick();
  assert.deepEqual(h.at(), npcAt, "the fallback holds the boss where it is");
  assert.equal(h.npc.getMovementQueue().size(), 0, "nothing is queued");
});

test("the plugins set the flag on a real Araxxor and on a real tormented demon", (t) => {
  const h = chase(t, SEVEN_BY_SEVEN, { npcAt: LAIR, playerAt: [3643, 9815] });
  const session = {
    area: { isDestroyed: () => false, add() {}, remove() {}, getPlayers: () => [h.p] },
    player: h.p, fighter: h.p, pattern: ArxShared.PATTERNS[0], eggs: [], minions: [], stash: [], pendingPet: [], corpse: null,
  };
  ArxArea.spawnEncounter(session);
  const queue = core.World.getAddNPCQueue();
  if (queue.includes(session.npc)) queue.splice(queue.indexOf(session.npc), 1);
  assert.equal(session.npc.getId(), ArxShared.BOSS_ID, "PRE: the real Araxxor");
  assert.equal(session.npc.hasFlag(Combat.SMART_PATHING_FLAG), true, "Araxxor spawns smart-pathing");

  // A demon entering the temple area: Temple's postEnter runs on the NPC's first process.
  for (const id of TdShared.DEMON_IDS) {
    const demon = core.NPC.create(id, new core.Location(TEMPLE[0], TEMPLE[1], 0));
    demon.setRegistered(true);
    demon.setNeedsPlacement(false);
    core.World.getNpcs().add(demon);
    t.after(() => core.World.getNpcs().remove(demon));
    assert.equal(demon.hasFlag(Combat.SMART_PATHING_FLAG), false, "PRE: not flagged before it enters the temple");
    demon.process();
    assert.equal(demon.hasFlag(Combat.SMART_PATHING_FLAG), true, "tormented demon " + id + " is smart-pathing in the temple");
  }
});

// The remaining routefinders are spawned deep inside encounters and quest scenes that need a whole
// session to stand up (their own suites drive the fights, not the spawn). Their wiring is pinned at
// the spawn site: the flag is set within a few lines of the spawn, so removing it fails here.
// Colosseum, Vardorvis and Nex have behaviour tests in their own suites.
const SPAWN_SITES = [
  ["bosses/yama/Fight.Yama.js", "const yama = this.session.spawn(npcs.yama"],
  ["bosses/amoxliatl/Chamber.Amoxliatl.js", "const boss = this.spawn(this.quest ? npcs.quest : npcs.boss"],
  ["quests/quests/MeatAndGreet.Quest.js", "scene.minotaur = actor(player, scene, MINOTAUR_NPC_ID"],
  ["quests/quests/Trail.SecretsOfTheNorth.js", "const evelot = scenes.actor(scene, EVELOT_FIGHT"],
  ["quests/wgs/Stone.WhileGuthixSleeps.js", "a.boss=spawn(a,BALANCE"],
];

test("Yama, Amoxliatl, the Meat and Greet minotaur, Evelot and the Balance Elemental are flagged where they spawn", () => {
  const fs = require("node:fs");
  for (const [file, anchor] of SPAWN_SITES) {
    const source = fs.readFileSync(path.resolve(__dirname, "../plugins", file), "utf8");
    const at = source.indexOf(anchor);
    assert.notEqual(at, -1, file + ": the spawn site moved, update this test");
    const near = source.slice(at, at + 700);
    assert.match(near, /setFlag\??\.?\((["'])combat:smart-pathing\1\)/, file + ": flagged next to its spawn");
  }
});

test("clearing the flag mid-chase makes the next tick naive again", (t) => {
  const h = chase(t, SEVEN_BY_SEVEN, { npcAt: WALL.npc, playerAt: WALL.player });
  h.place(WALL.npc, WALL.player);
  h.tick();
  assert.deepEqual(h.at(), [WALL.npc[0] + WALL.step[0], WALL.npc[1] + WALL.step[1]],
    "PRE: flagged, the smart chase walks the wall");
  h.npc.setFlag(Combat.SMART_PATHING_FLAG, false);
  h.place(WALL.npc, WALL.player);
  h.tick();
  assert.deepEqual(h.at(), WALL.npc, "the flag cleared, the naive chase sticks at the wall");
});

test("a dying smart NPC takes its last chase step the way it would have chased", (t) => {
  const smart = chase(t, SEVEN_BY_SEVEN, { npcAt: WALL.npc, playerAt: WALL.player });
  smart.npc.setDying(true);
  smart.place(WALL.npc, WALL.player);
  smart.tick();
  assert.deepEqual(smart.at(), [WALL.npc[0] + WALL.step[0], WALL.npc[1] + WALL.step[1]],
    "the dying chase still routes around the wall");
  smart.close();
  const naive = chase(t, SEVEN_BY_SEVEN, { flag: false, npcAt: WALL.npc, playerAt: WALL.player });
  naive.npc.setDying(true);
  naive.place(WALL.npc, WALL.player);
  naive.tick();
  assert.deepEqual(naive.at(), WALL.npc, "an unflagged dying chase keeps the naive step");
});
