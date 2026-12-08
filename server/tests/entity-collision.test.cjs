// Entity collision between NPCs and players (docs/entity-collision.md): the NPC flag, NPCs outside
// it, NPCs players do not stop, and the full flag.
//
// Run after `yarn build`: node --test tests/entity-collision.test.cjs
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const core = PluginManager.getCoreApi();
const { NPC, World, Location, NpcIdentifiers } = core;

/** An ordinary size-1 NPC. */
const ORDINARY = NpcIdentifiers.MUGGER_2;
/** Open ground north of Lumbridge. */
const X = 3220, Y = 3220;
const at = (dx, dy) => new Location(X + dx, Y + dy, 0);

before(async () => {
  await CachePipeline.initialize(require("node:path").resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
});

function npcAt(t, dx, dy, { id = ORDINARY, flags = [] } = {}) {
  const npc = new NPC(id, at(dx, dy));
  for (const flag of flags) npc.setFlag(flag);
  assert.ok(World.getNpcs().add(npc, true), "registered");
  t.after(() => World.getNpcs().remove(npc));
  return npc;
}

function playerAt(t, dx, dy) {
  const player = new Player(null);
  player.setUsername(`collision-${dx}-${dy}`);
  const sender = new Proxy({ getVarbit: () => 0, getVarp: () => 0 },
    { get: (object, key) => object[key] ?? (() => sender) });
  player.getPacketSender = () => sender;
  player.getSession = () => ({ sendClientPacket: () => true, processPackets: () => {} });
  player.setLocation(at(dx, dy));
  player.setRegistered(true);
  World.registerPlayerPosition(player);
  t.after(() => World.unregisterPlayerPosition(player));
  return player;
}

/** Whether `mover` is refused the step onto the tile by who stands there. */
const stopped = (mover, dx, dy) => mover.getMovementQueue().isDynamicallyOccupied(at(dx, dy), mover.getLocation());

test("an ordinary NPC is stopped by an NPC and by a player", (t) => {
  const mover = npcAt(t, 0, 0);
  npcAt(t, 1, 0);
  playerAt(t, 0, 1);
  assert.equal(stopped(mover, 1, 0), true, "another NPC holds the tile");
  assert.equal(stopped(mover, 0, 1), true, "a player holds the tile");
  assert.equal(stopped(mover, -1, 0), false, "open ground");
});

test("an NPC outside the NPC flag walks onto NPCs, is walked onto, and lowers no flag", (t) => {
  const excluded = npcAt(t, 0, 0, { flags: [NPC.NO_NPC_COLLISION_FLAG] });
  const ordinary = npcAt(t, 1, 0);
  const other = npcAt(t, 3, 0);
  playerAt(t, 0, 1);
  assert.equal(excluded.holdsNpcFlag(), false);
  assert.equal(stopped(excluded, 1, 0), false, "it does not read the NPC flag");
  assert.equal(stopped(ordinary, 0, 0), false, "it holds none for others to read");
  assert.equal(stopped(excluded, 0, 1), true, "a player still stops it");

  // Sharing a tile and leaving it: the flag under the ordinary NPC stays up.
  excluded.setLocation(at(1, 0));
  excluded.setLocation(at(2, 0));
  assert.equal(stopped(other, 1, 0), true, "leaving lowered nothing: only a flag holder lowers the flag");
  // The reverse still stacks: an ordinary NPC stepping off lowers it under another ordinary one.
  const second = npcAt(t, 1, 1);
  second.setLocation(at(1, 0));
  second.setLocation(at(1, 1));
  assert.equal(stopped(other, 1, 0), false, "an ordinary NPC leaving a shared tile lowers its flag");
});

test("an NPC players do not stop still reads the NPC flag", (t) => {
  const cloud = npcAt(t, 0, 0, { flags: [NPC.PASSES_PLAYERS_FLAG] });
  npcAt(t, 1, 0);
  playerAt(t, 0, 1);
  assert.equal(stopped(cloud, 0, 1), false, "it walks onto a player");
  assert.equal(stopped(cloud, 1, 0), true, "an NPC beside the player still shields that side");
  assert.equal(cloud.holdsNpcFlag(), true);
});

test("the walk-through flag is both opt-outs, and holds no NPC flag", (t) => {
  const ghost = npcAt(t, 0, 0, { flags: [NPC.WALK_THROUGH_ENTITIES_FLAG] });
  const ordinary = npcAt(t, 1, 0);
  playerAt(t, 0, 1);
  assert.equal(stopped(ghost, 1, 0), false);
  assert.equal(stopped(ghost, 0, 1), false);
  assert.equal(stopped(ordinary, 0, 0), false, "an NPC that passes others does not stop them either");
  // Taken off again (a boss's charge ending), it holds its tile as before.
  ghost.removeFlag(NPC.WALK_THROUGH_ENTITIES_FLAG);
  assert.equal(stopped(ordinary, 0, 0), true);
  assert.equal(stopped(ghost, 1, 0), true);
});

test("the full flag stops players, and every NPC whatever it is excluded from", (t) => {
  const barricade = npcAt(t, 1, 0, { flags: [NPC.BLOCKS_PLAYERS_FLAG] });
  const player = playerAt(t, 0, 1);
  for (const flags of [[], [NPC.NO_NPC_COLLISION_FLAG], [NPC.WALK_THROUGH_ENTITIES_FLAG], [NPC.PASSES_PLAYERS_FLAG]]) {
    const mover = npcAt(t, 0, 0, { flags });
    assert.equal(stopped(mover, 1, 0), true, `stops an NPC with ${flags[0] ?? "no flag"}`);
    World.getNpcs().remove(mover);
  }
  assert.equal(player.getMovementQueue().isDynamicallyOccupied(at(1, 0), player.getLocation()), true);
  // Its own flag does not hold a full-flag NPC that is itself walking through others in place.
  barricade.setFlag(NPC.WALK_THROUGH_ENTITIES_FLAG);
  assert.equal(stopped(barricade, 2, 0), false);
});

test("a large NPC outside the NPC flag is not stopped by a full-flag NPC under its own footprint", (t) => {
  const large = npcAt(t, 0, 0, { id: NpcIdentifiers.GENERAL_GRAARDOR });
  assert.equal(large.getSize(), 4);
  npcAt(t, 1, 1, { flags: [NPC.BLOCKS_PLAYERS_FLAG] });
  npcAt(t, 4, 4, { flags: [NPC.BLOCKS_PLAYERS_FLAG] });
  assert.equal(stopped(large, 1, 0), false, "only the tiles the step enters are read");
  assert.equal(stopped(large, 0, 1), false, "the north row it enters stops at x+3");
  assert.equal(stopped(large, 1, 1), true, "the diagonal's corner holds a full-flag NPC");
});

test("npc-combat-defs.json blockWalk: the God Wars generals and their minions are outside the NPC flag", (t) => {
  const graardor = npcAt(t, 0, 0, { id: NpcIdentifiers.GENERAL_GRAARDOR });
  const sergeant = npcAt(t, 6, 0, { id: NpcIdentifiers.SERGEANT_STRONGSTACK });
  const ordinary = npcAt(t, 8, 0);
  assert.equal(graardor.holdsNpcFlag(), false);
  assert.equal(sergeant.holdsNpcFlag(), false);
  assert.equal(stopped(sergeant, 3, 0), false, "a minion walks under its general");
  assert.equal(stopped(sergeant, 8, 0), false, "and onto an ordinary NPC");
  assert.equal(stopped(ordinary, 6, 0), false, "which is not stopped by the minion");
  assert.equal(sergeant.canWalkThroughPlayers(), false);
});

test("npc-combat-defs.json blockWalk: a brawler holds the full flag and stops shots", (t) => {
  const brawler = npcAt(t, 0, 0, { id: NpcIdentifiers.BRAWLER });
  const player = playerAt(t, -1, 0);
  assert.equal(brawler.blocksPlayers(), true);
  assert.equal(brawler.blocksProjectiles(), true);
  assert.equal(player.getMovementQueue().isDynamicallyOccupied(at(0, 0), player.getLocation()), true);
  assert.equal(World.isProjectileBlockingNpcOnTile(X + 1, Y + 1, 0, null), true, "its whole 2x2 footprint");
  assert.equal(npcAt(t, 5, 5).blocksPlayers(), false);
});
