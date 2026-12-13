// Run after `yarn build`: node --test tests/large-npc-under-target.test.cjs
//
// #489's follow-up. A player under an NPC is out of its reach (Wiki, Aggressiveness: "The tile
// underneath the NPC itself is not part of the attack range"; Mithril dragon/Strategies: they "cannot
// attack players standing underneath them"). An NPC fighting them, whatever its size, picks one of the
// four cardinal directions at random each tick and steps a tile that way if it can, else stays put that
// tick; it attacks once they're out from under it. rsprox: a live capture (revision 243) of a 5x5 Jad
// with the player under it, 106 steps, all cardinal and near even (W 33, N 27, S 24, E 22), 94 leaving
// the player still under it, the 12 ticks without a step all against the arena's edge, and 33 steps on
// ticks the player walked too; a gargoyle, 237/01143 t4058-4063 (E S W S N S over a player standing
// still); a moss giant, 227/00569 t50 (N, with W and S the nearer ways out). Real NPCs, Players,
// Combat and movement, ticked by hand in World's order; hits counted as the combat core queues them.
// The direction is forced (Combat.pickStepOffDirection) where a test needs a known path.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { Combat } = require("../dist/game/content/combat/Combat");
const Fight = require("../plugins/bosses/scurrius/Fight.Scurrius");
const Scurrius = require("../plugins/bosses/scurrius/Common.Scurrius");

// Open ground in the Wilderness where a 4x4 can step every way (checked with RegionManager.canMovestart).
const FIELD = [3104, 3588];
const HILL_GIANT = 2098; // size 2
const GREEN_DRAGON = 260; // size 4
const MAN = 3106; // size 1
const W = [-1, 0], E = [1, 0], S = [0, -1], N = [0, 1];

/** Forces the NPC's random picks to `picks`, in order, the last one repeating. */
function forcePicks(t, picks) {
  let i = 0;
  t.mock.method(Combat, "pickStepOffDirection", () => picks[Math.min(i++, picks.length - 1)]);
}

let core;
let next = 7900;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...FIELD);
  core.RegionManager.loadMapFiles(3104, 3606);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function fight(t, npcId, { underAt = [0, 0], npcAt = FIELD } = {}) {
  let cycle = 5000 + next * 100;
  t.mock.method(core.World, "getProcessCycle", () => cycle);
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("underqa" + p.getIndex());
  p.setRegistered(true);
  p.setLocation(new core.Location(npcAt[0] + underAt[0], npcAt[1] + underAt[1], 0));
  p.needsPlacement = false;
  p.setHitpoints(990);
  const npc = core.NPC.create(npcId, new core.Location(npcAt[0], npcAt[1], 0));
  npc.setRegistered(true);
  npc.setNeedsPlacement(false);
  const hits = [];
  const queue = core.CombatFactory.addPendingHit;
  t.mock.method(core.CombatFactory, "addPendingHit", (hit) => {
    if (hit?.getAttacker?.() === npc) hits.push(cycle);
    return queue.call(core.CombatFactory, hit);
  });
  t.after(() => {
    npc.getCombat().reset();
    npc.setRegistered(false);
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
  });
  npc.getCombat().attack(p);
  const tick = () => {
    cycle++;
    core.TaskManager.process();
    npc.process();
    p.getMovementQueue().process();
  };
  const at = () => [npc.getLocation().getX(), npc.getLocation().getY()];
  const under = () => {
    const [nx, ny] = at();
    const px = p.getLocation().getX(), py = p.getLocation().getY();
    const size = npc.getSize();
    return px >= nx && px < nx + size && py >= ny && py < ny + size;
  };
  return { p, npc, hits, tick, at, under, cycle: () => cycle };
}

// Each test on its own open tile: an NPC from an earlier test still occupies its tiles.
const SPOTS = {
  giant: [3104, 3606], dragon: [3104, 3588], boxed: [3104, 3585], blocked: [3110, 3606], man: [3116, 3606],
  blockedPick: [3110, 3612], walking: [3104, 3618],
};

// Each forced way is not the nearest way out, as live NPCs pick theirs: the player stays under it a tick longer.
for (const [name, id, size, underAt, pick, clearIn, spot] of [
  ["a 2x2 hill giant", HILL_GIANT, 2, [1, 1], N, 2, SPOTS.giant],
  ["a 4x4 green dragon", GREEN_DRAGON, 4, [1, 1], W, 3, SPOTS.dragon],
]) {
  test(`${name}: no hit while the player is under it; it steps the way it picked, a tile a tick, then attacks`, (t) => {
    const f = fight(t, id, { underAt, npcAt: spot });
    forcePicks(t, [pick]);
    assert.equal(f.npc.getSize(), size);
    assert.equal(f.under(), true, "PRE: the player stands under it");
    const start = f.at();
    let hitsWhileUnder = 0;
    let clearedAt = -1;
    const trail = [];
    for (let i = 0; i < 20; i++) {
      const wasUnder = f.under();
      const before = f.hits.length;
      f.tick();
      if (wasUnder && f.hits.length > before) hitsWhileUnder++;
      if (clearedAt < 0 && !f.under()) clearedAt = i + 1;
      trail.push(f.at().join(","));
    }
    t.diagnostic(`clear after ${clearedAt} ticks; hits ${f.hits.length}; at ${f.at()}; trail ${trail.join(" ")}`);
    assert.equal(hitsWhileUnder, 0, "no attack from over the player");
    assert.equal(clearedAt, clearIn, `it kept to the way it picked, not the nearest way out`);
    assert.deepEqual(f.at(), [start[0] + pick[0] * clearIn, start[1] + pick[1] * clearIn], "one tile a tick, then it stopped");
    assert.ok(f.hits.length > 0, "it attacks once the player is beside it");
  });
}

test("a blocked pick: it stays put that tick, and steps the next pick", (t) => {
  const f = fight(t, HILL_GIANT, { underAt: [1, 1], npcAt: SPOTS.blockedPick });
  forcePicks(t, [W, W, E]);
  const [x, y] = f.at();
  const movement = f.npc.getMovementQueue();
  const canWalkTo = movement.canWalkTo.bind(movement);
  t.mock.method(movement, "canWalkTo", (next, ...rest) => next.getX() < x ? false : canWalkTo(next, ...rest));
  f.tick();
  assert.deepEqual(f.at(), [x, y], "west is blocked: no step, though south was open and as near");
  f.tick();
  assert.deepEqual(f.at(), [x, y], "west again: still no step");
  f.tick();
  assert.deepEqual(f.at(), [x + 1, y], "east is open: it steps");
  assert.equal(f.under(), true, "and the player is still under it");
  assert.equal(f.hits.length, 0);
});

test("the player walking doesn't stop it stepping", (t) => {
  const f = fight(t, HILL_GIANT, { underAt: [1, 1], npcAt: SPOTS.walking });
  forcePicks(t, [E]);
  t.mock.method(f.p, "getFollowing", () => f.npc);
  const [x, y] = f.at();
  f.tick();
  assert.deepEqual(f.at(), [x + 1, y], "rsprox: 33 of the Jad's 106 steps came on ticks the player walked too");
});

test("the pick is one of the four cardinal directions, evenly", () => {
  const counts = new Map();
  for (let i = 0; i < 4000; i++) {
    const key = Combat.pickStepOffDirection().join(",");
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  assert.deepEqual([...counts.keys()].sort(), ["-1,0", "0,-1", "0,1", "1,0"]);
  for (const [key, count] of counts) assert.ok(count > 800 && count < 1200, `${key}: ${count} of 4000`);
});

test("boxed in, a large NPC waits over the player: no attack and no step", (t) => {
  const f = fight(t, GREEN_DRAGON, { underAt: [1, 1], npcAt: SPOTS.boxed });
  t.mock.method(f.npc.getMovementQueue(), "canWalkTo", () => false);
  const start = f.at();
  for (let i = 0; i < 20; i++) f.tick();
  assert.deepEqual(f.at(), start);
  assert.equal(f.under(), true);
  assert.equal(f.hits.length, 0, "Wiki: no attack from under the player");
});

test("one that can't move (setBlockMovement) never attacks a player under it", (t) => {
  const f = fight(t, HILL_GIANT, { underAt: [0, 0], npcAt: SPOTS.blocked });
  f.npc.getMovementQueue().setBlockMovement(true);
  const start = f.at();
  for (let i = 0; i < 20; i++) f.tick();
  assert.deepEqual(f.at(), start);
  assert.equal(f.hits.length, 0);
});

test("a 1x1 NPC on the player's tile still steps aside a tile, then attacks", (t) => {
  const f = fight(t, MAN, { underAt: [0, 0], npcAt: SPOTS.man });
  forcePicks(t, [E]);
  let hitsWhileUnder = 0;
  for (let i = 0; i < 15; i++) {
    const wasUnder = f.under();
    const before = f.hits.length;
    f.tick();
    if (wasUnder && f.hits.length > before) hitsWhileUnder++;
  }
  assert.equal(hitsWhileUnder, 0);
  assert.equal(f.under(), false, "it stepped aside");
  assert.ok(f.hits.length > 0);
});


for (const [mode, id, y] of [["public", Scurrius.PUBLIC_ID, 3588], ["private", Scurrius.SOLO_ID, 3606]]) {
  for (const [index, phase] of ["combat", "between", "feeding", "enraged"].entries()) {
    test(`Scurrius (${mode}) responds to an overlapping target according to his ${phase} phase`, (t) => {
      const f = fight(t, id, { underAt: [1, 1], npcAt: [3124 + index * 6, y] });
      Fight.stateOf(f.npc).phase = phase;
      forcePicks(t, [E]);
      const start = f.at();
      assert.ok(f.under());
      f.tick();
      if (phase === "feeding" || phase === "enraged") {
        assert.deepEqual(f.at(), start, "he keeps his place");
        assert.ok(f.under());
        assert.deepEqual(f.hits, [], "standard reach still excludes an overlapping target");
      } else {
        assert.notDeepEqual(f.at(), start, "he starts stepping off the overlapping target");
      }
    });
  }
}
