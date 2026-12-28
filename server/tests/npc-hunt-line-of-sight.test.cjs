// The hunt (an aggressive NPC taking a player as its target) needs a sight line: scenery that
// stops a projectile hides the player (Wiki Line of sight; docs/npc-hunt-line-of-sight.md).
// Uses the real map: Varrock's south wall by the dark wizards, and a Lumbridge cow field fence.
//
// Run after `yarn build`: node --test tests/npc-hunt-line-of-sight.test.cjs
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { NpcAggression } = require("../dist/game/entity/impl/npc/NpcAggression");
const core = PluginManager.getCoreApi();

const MUGGER = core.NpcIdentifiers.MUGGER_2;
/** The reported tile inside Varrock, two tiles north of the outer face of the south wall. */
const INSIDE_WALL = [3222, 3382];
const AT_WALL = [3222, 3380];
/** A fence edge in the Lumbridge cow field: no step across it, but nothing stops a projectile. */
const FENCE_SOUTH = [3242, 3298];
const FENCE_NORTH = [3242, 3299];
/** A Trollheim thrower troll's spawn on its ledge, and the path below it eight and nine tiles west. */
const THROWER_LEDGE = [2893, 3700];
const PATH_EIGHT = [2885, 3701];
const PATH_NINE = [2884, 3701];

before(async () => {
  await CachePipeline.initialize(require("node:path").resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...INSIDE_WALL);
  core.RegionManager.loadMapFiles(...FENCE_SOUTH);
  core.RegionManager.loadMapFiles(...THROWER_LEDGE);
});

const at = ([x, y]) => new core.Location(x, y, 0);

function scene(t, npcAt, playerAt, npcId = MUGGER) {
  t.mock.method(core.World, "getProcessCycle", () => 1000);
  t.mock.method(core.TaskManager, "submit", () => {});
  const player = new Player(null);
  player.setUsername("hunt-sight");
  const sender = new Proxy({ getVarbit: () => 0, getVarp: () => 0 },
    { get: (object, key) => object[key] ?? (() => sender) });
  player.getPacketSender = () => sender;
  player.getSession = () => ({ sendClientPacket: () => true, processPackets: () => {} });
  player.setLocation(at(playerAt));
  player.setRegistered(true);
  player.setNeedsPlacement(false);

  const npc = core.NPC.create(npcId, at(npcAt));
  npc.setSpawnPosition(at(npcAt));
  npc.isRegistered = () => true;
  npc.setNeedsPlacement(false);
  // The combat-level rule is not what this suite is about.
  npc.isAggressiveTo = () => true;
  t.after(() => {
    core.World.unregisterNpcPosition(npc);
    core.World.unregisterPlayerPosition(player);
  });
  return { player, npc };
}

test("the map really has a wall there: walking and sight are both blocked", () => {
  const sight = (from, to) => core.RegionManager.canProjectileAttackBounds(at(from), at(to), 1, 1, 1, 1, null);
  assert.equal(sight(INSIDE_WALL, AT_WALL), false, "the Varrock wall hides the tile behind it");
  assert.equal(sight(FENCE_SOUTH, FENCE_NORTH), true, "the fence does not");
  assert.equal(core.RegionManager.blockedNorth(at(FENCE_SOUTH), null), true, "but nobody steps across the fence");
});

test("an aggressive NPC does not take a player on the other side of a wall", (t) => {
  const { player, npc } = scene(t, AT_WALL, INSIDE_WALL);
  assert.equal(npc.getLocation().getDistance(player.getLocation()), 2, "well inside the three-tile hunt range");
  NpcAggression.runAggression(player, [npc]);
  assert.equal(npc.getCombat().getTarget(), null);
});

test("the same NPC takes the player once nothing is between them", (t) => {
  const { player, npc } = scene(t, AT_WALL, [AT_WALL[0], AT_WALL[1] - 2]);
  NpcAggression.runAggression(player, [npc]);
  assert.equal(npc.getCombat().getTarget(), player);
});

test("a fence blocks the walk, not the view: the NPC still takes the player", (t) => {
  const { player, npc } = scene(t, FENCE_NORTH, FENCE_SOUTH);
  NpcAggression.runAggression(player, [npc]);
  assert.equal(npc.getCombat().getTarget(), player);
});

test("an area rule that forces aggression is not held back by the wall", (t) => {
  const { player, npc } = scene(t, AT_WALL, INSIDE_WALL);
  const area = {};
  player.getArea = () => area;
  t.mock.method(PluginManager, "callArea", (_area, hook) => hook === "npcAggression" ? true : null);
  NpcAggression.runAggression(player, [npc]);
  assert.equal(npc.getCombat().getTarget(), player);
});

// docs/npc-hunt-range.md: thrower trolls hunt and throw from eight tiles. The ledge's scenery must
// leave that sight line open from the real spawn tile.
test("a Trollheim thrower takes and can reach a player eight tiles down the path, not nine", (t) => {
  const THROWER = 4137;
  const far = scene(t, THROWER_LEDGE, PATH_NINE, THROWER);
  NpcAggression.runAggression(far.player, [far.npc]);
  assert.equal(far.npc.getCombat().getTarget(), null, "nine tiles");

  const near = scene(t, THROWER_LEDGE, PATH_EIGHT, THROWER);
  NpcAggression.runAggression(near.player, [near.npc]);
  assert.equal(near.npc.getCombat().getTarget(), near.player, "eight tiles");
  const method = core.CombatFactory.getMethod(near.npc);
  assert.equal(core.CombatRange.canReach(near.npc, method, near.player), true, "and the rock has a clear line");
});

test("a hunter holds its player for eight ticks, and one nobody took is not looked for among the NPCs", (t) => {
  const { player, npc } = scene(t, AT_WALL, [AT_WALL[0], AT_WALL[1] - 2]);
  player.setIndex(1900);
  let looked = 0;
  const near = { [Symbol.iterator]: () => { looked++; return [npc][Symbol.iterator](); } };
  assert.equal(NpcAggression.heldBySingleHunter(player, near), false);
  assert.equal(looked, 0);
  NpcAggression.runAggression(player, [npc]);
  assert.equal(npc.getCombat().getTarget(), player);
  t.mock.method(core.World, "getProcessCycle", () => 1007);
  assert.equal(NpcAggression.heldBySingleHunter(player, near), true, "still held on the seventh tick after");
  t.mock.method(core.World, "getProcessCycle", () => 1008);
  assert.equal(NpcAggression.heldBySingleHunter(player, near), false);
});
