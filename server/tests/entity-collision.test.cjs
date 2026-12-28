// Entity collision between NPCs and players (docs/entity-collision.md): the NPC flag, NPCs outside
// it, followers, and the full flag.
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

test("an NPC outside entity collision walks onto NPCs and players, is walked onto, and lowers no flag", (t) => {
  const excluded = npcAt(t, 0, 0, { flags: [NPC.WALK_THROUGH_ENTITIES_FLAG] });
  const ordinary = npcAt(t, 1, 0);
  const other = npcAt(t, 3, 0);
  playerAt(t, 0, 1);
  assert.equal(excluded.holdsNpcFlag(), false);
  assert.equal(stopped(excluded, 1, 0), false, "it does not read the NPC flag");
  assert.equal(stopped(excluded, 0, 1), false, "nor does a player stop it");
  assert.equal(stopped(ordinary, 0, 0), false, "it holds none for others to read");

  // Sharing a tile and leaving it: the flag under the ordinary NPC stays up.
  excluded.setLocation(at(1, 0));
  excluded.setLocation(at(2, 0));
  assert.equal(stopped(other, 1, 0), true, "leaving lowered nothing: only a flag holder lowers the flag");
  // Taken off again (a boss's charge ending), it holds its tile as before.
  excluded.removeFlag(NPC.WALK_THROUGH_ENTITIES_FLAG);
  assert.equal(stopped(other, 2, 0), true);
  assert.equal(stopped(excluded, 1, 0), true);
  // An ordinary NPC stepping off a shared tile does lower it under the other.
  const second = npcAt(t, 1, 1);
  second.setLocation(at(1, 0));
  second.setLocation(at(1, 1));
  assert.equal(stopped(other, 1, 0), false, "an ordinary NPC leaving a shared tile lowers its flag");
});

test("a follower holds no flag, and NPCs and players stop it", (t) => {
  const pet = npcAt(t, 0, 0);
  pet.setPet(true);
  const ordinary = npcAt(t, 1, 0);
  playerAt(t, 0, 1);
  assert.equal(stopped(pet, 1, 0), true, "an NPC stops it");
  assert.equal(stopped(pet, 0, 1), true, "a player stops it");
  assert.equal(stopped(ordinary, 0, 0), false, "it stops no NPC");
  pet.setLocation(at(1, 0));
  pet.setLocation(at(2, 0));
  assert.equal(stopped(npcAt(t, 1, 1), 1, 0), true, "and lowers no flag by leaving");
});

test("a follower held behind an NPC for five ticks is reported as blocked, so Pets can bring it to its owner", (t) => {
  const owner = playerAt(t, 4, 0);
  const pet = npcAt(t, 0, 0);
  pet.setPet(true);
  pet.setOwner(owner);
  pet.setFollowing(owner);
  npcAt(t, 1, 0);
  const reports = [];
  const api = PluginManager.createApi("entity-collision-test");
  api.onCustomEvent("movement:follow-blocked", (event) => { if (event.entity === pet) reports.push(event.reason); });
  const queue = pet.getMovementQueue();
  const heldTick = () => { queue.setPursuitCheckpoint(at(1, 0)); queue.beginCycle(); queue.process(); };
  for (let i = 0; i < 4; i++) heldTick();
  assert.deepEqual(reports, [], "not before the fifth tick");
  heldTick();
  assert.deepEqual(reports, ["held-by-entity"]);
  assert.deepEqual([pet.getLocation().getX(), pet.getLocation().getY()], [X, Y]);
  // An ordinary NPC chasing someone is never reported.
  const chaser = npcAt(t, 0, 2);
  npcAt(t, 1, 2);
  chaser.setFollowing(owner);
  for (let i = 0; i < 8; i++) {
    chaser.getMovementQueue().setPursuitCheckpoint(at(1, 2));
    chaser.getMovementQueue().beginCycle();
    chaser.getMovementQueue().process();
  }
  assert.deepEqual(reports, ["held-by-entity"]);
});

test("an NPC stepping off a tile lowers the hold of a player standing on it, until the player moves", (t) => {
  const mover = npcAt(t, 0, 0);
  const under = npcAt(t, 0, 1);
  const player = playerAt(t, 0, 1);
  assert.equal(stopped(mover, 0, 1), true);
  under.setLocation(at(0, 2));
  assert.equal(stopped(mover, 0, 1), false, "the tile is open under the player");
  player.setLocation(at(1, 1));
  assert.equal(stopped(mover, 1, 1), true, "moving takes a tile again");
  // An NPC outside entity collision leaving lowers nothing.
  const excluded = npcAt(t, 1, 1, { flags: [NPC.WALK_THROUGH_ENTITIES_FLAG] });
  excluded.setLocation(at(2, 2));
  assert.equal(stopped(mover, 1, 1), true);
});

test("a player lowers the NPC flag on the tile they leave, not the one they arrive on", (t) => {
  const mover = npcAt(t, 0, 0);
  npcAt(t, 2, 0);
  npcAt(t, 5, 5);
  const player = playerAt(t, 2, 1);
  const flagUp = (dx, dy) => World.isNpcOccupyingTile(at(dx, dy), null, 1, null, true);
  player.setLocation(at(2, 0));
  assert.equal(flagUp(2, 0), true, "arrived: still up under the player");
  player.setLocation(at(5, 5));
  assert.equal(stopped(mover, 2, 0), false, "left: lowered");
  assert.equal(flagUp(5, 5), true, "arrived: still up under the player");
});

test("an NPC with somewhere to go raises its flag again each tick; one standing idle leaves the tile open", (t) => {
  const idle = npcAt(t, 0, 0);
  const leaver = npcAt(t, 0, 1);
  const mover = npcAt(t, 2, 0);
  leaver.setLocation(at(0, 0));
  leaver.setLocation(at(0, 1));
  assert.equal(stopped(mover, 0, 0), false, "the stack's tile is open once one has left");
  idle.getMovementQueue().beginCycle();
  idle.getMovementQueue().process();
  assert.equal(stopped(mover, 0, 0), false, "an idle NPC raises nothing");
  // Held in place by the NPC ahead of it, it still shuts its own tile.
  idle.getMovementQueue().setPursuitCheckpoint(at(0, 1));
  idle.getMovementQueue().beginCycle();
  idle.getMovementQueue().process();
  assert.deepEqual([idle.getLocation().getX(), idle.getLocation().getY()], [X, Y], "blocked by the NPC ahead");
  assert.equal(stopped(mover, 0, 0), true);
});

/** Where `npc` stands after walking `ticks` ticks towards the tile. */
function walk(npc, dx, dy, ticks) {
  const queue = npc.getMovementQueue();
  queue.setPursuitCheckpoint(at(dx, dy));
  for (let i = 0; i < ticks; i++) queue.process();
  return [npc.getLocation().getX() - X, npc.getLocation().getY() - Y];
}

test("a size-1 NPC goes round a corner a player or an NPC holds; a large one and a pet cut past it", (t) => {
  // rsprox 243/923272 ticks 990-991: Lawgof steps north, then north-west, past a player to his west.
  const beside = npcAt(t, 0, 0);
  playerAt(t, 1, 0);
  assert.deepEqual(walk(beside, 1, 1, 1), [0, 1], "past a player: north first");
  assert.deepEqual(walk(beside, 1, 1, 1), [1, 1], "then on to its tile");
  const behind = npcAt(t, 5, 0);
  const standing = npcAt(t, 5, 1);
  assert.deepEqual(walk(behind, 6, 1, 1), [6, 0], "past an NPC: east first");
  assert.ok(standing.getMovementQueue().canWalkTo(at(6, 2)), "a held tile elsewhere stops nothing");
  const pet = npcAt(t, 0, 10);
  pet.setPet(true);
  playerAt(t, 1, 10);
  assert.deepEqual(walk(pet, 1, 11, 1), [1, 11], "a pet");
  // Size 2 on (10,0): a diagonal step's next footprint leaves (12,0) and (10,2) out.
  const large = npcAt(t, 10, 0, { id: NpcIdentifiers.UNICORN });
  assert.equal(large.getSize(), 2);
  playerAt(t, 12, 0);
  assert.deepEqual(walk(large, 11, 1, 1), [11, 1], "a large NPC");
});

test("an NPC with both sides of a corner held waits, and walks on once one clears", (t) => {
  const mover = npcAt(t, 0, 0);
  const player = playerAt(t, 1, 0);
  npcAt(t, 0, 1);
  assert.deepEqual(walk(mover, 1, 1, 2), [0, 0]);
  assert.equal(mover.getMovementQueue().wasBlockedByDynamicOccupancy(), true);
  assert.equal(mover.getMovementQueue().wasRouteInvalidated(), false, "held by an actor: it keeps its route");
  player.setLocation(at(3, 3));
  mover.getMovementQueue().process();
  assert.deepEqual([mover.getLocation().getX() - X, mover.getLocation().getY() - Y], [1, 0]);
});

test("the full flag stops players and ordinary NPCs, not an NPC outside entity collision", (t) => {
  npcAt(t, 1, 0, { flags: [NPC.BLOCKS_PLAYERS_FLAG] });
  const player = playerAt(t, 0, 1);
  const ordinary = npcAt(t, 0, 0);
  const pet = npcAt(t, 0, -1);
  pet.setPet(true);
  const excluded = npcAt(t, -1, 0, { flags: [NPC.WALK_THROUGH_ENTITIES_FLAG] });
  assert.equal(stopped(ordinary, 1, 0), true);
  assert.equal(stopped(pet, 1, 0), true);
  assert.equal(stopped(excluded, 1, 0), false, "a ravager walks onto a brawler");
  assert.equal(player.getMovementQueue().isDynamicallyOccupied(at(1, 0), player.getLocation()), true);
  // A player crossing lowers the NPC flag, never the full one.
  player.setLocation(at(1, 0));
  player.setLocation(at(2, 0));
  assert.equal(stopped(ordinary, 1, 0), true);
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
  assert.equal(sergeant.canWalkThroughPlayers(), true);
  // Recorded stopping at NPCs like any other (docs/entity-collision.md, "Recorded differences").
  assert.equal(npcAt(t, 10, 0, { id: NpcIdentifiers.SPINNER }).holdsNpcFlag(), true);
  assert.equal(npcAt(t, 12, 0, { id: NpcIdentifiers.DAGANNOTH_REX }).holdsNpcFlag(), true);
});

test("npc-combat-defs.json blockWalk: a brawler holds the full flag and stops shots", (t) => {
  const brawler = npcAt(t, 0, 0, { id: NpcIdentifiers.BRAWLER });
  const player = playerAt(t, -1, 0);
  // Sent through the horde as Pest Control sends it, it passes pests but not a player: one that
  // settled on a player would refuse most of their steps.
  brawler.setFlag(NPC.WALK_THROUGH_ENTITIES_FLAG);
  npcAt(t, 2, 0);
  assert.equal(stopped(brawler, 1, 0), false, "onto another pest");
  assert.equal(stopped(brawler, -1, 0), true, "not onto a player");
  brawler.removeFlag(NPC.WALK_THROUGH_ENTITIES_FLAG);
  assert.equal(brawler.blocksPlayers(), true);
  assert.equal(brawler.blocksProjectiles(), true);
  assert.equal(player.getMovementQueue().isDynamicallyOccupied(at(0, 0), player.getLocation()), true);
  assert.equal(World.isProjectileBlockingNpcOnTile(X + 1, Y + 1, 0, null), true, "its whole 2x2 footprint");
  // It does not stop a shot at itself, from any side; it does stop one at an NPC behind it.
  const { RegionManager } = core;
  const from = (dx, dy) => ({ getLocation: () => at(dx, dy), isPlayer: () => true, isNpc: () => false, getSize: () => 1, getPrivateArea: () => null });
  for (const [dx, dy] of [[-3, 0], [5, 0], [0, -3], [0, 5], [-3, -3], [5, 5], [5, -3], [-3, 5], [1, 6], [6, 1]]) {
    assert.equal(RegionManager.canProjectileAttackTarget(from(dx, dy), brawler), true, `shot from ${dx},${dy}`);
  }
  const behind = npcAt(t, 3, 0);
  assert.equal(RegionManager.canProjectileAttackTarget(from(-3, 0), behind), false, "a shot through the brawler");
  assert.equal(RegionManager.canProjectileAttackTarget(from(3, 4), behind), true, "a shot past it");
  // Another NPC standing on the brawler's tiles is not the brawler: a shot at it still stops there.
  const onTop = npcAt(t, 1, 0, { flags: [NPC.WALK_THROUGH_ENTITIES_FLAG] });
  assert.equal(RegionManager.canProjectileAttackTarget(from(-2, 0), onTop), false, "through the brawler to a pest on it");
  assert.equal(RegionManager.canProjectileAttackTarget(from(-2, 0), brawler), true, "the brawler itself is still open");
  assert.equal(World.isProjectileBlockingNpcOnTile(X, Y, 0, null, [brawler]), false);
  assert.equal(World.isProjectileBlockingNpcOnTile(X, Y, 0, null, [onTop]), true);
  assert.equal(npcAt(t, 5, 5).blocksPlayers(), false);
});

test("an NPC with the walk-through-NPCs flag steps onto NPCs, still holds its tiles, and players still stop it", (t) => {
  const mover = npcAt(t, 0, 0, { flags: [NPC.WALK_THROUGH_NPCS_FLAG] });
  const ordinary = npcAt(t, 1, 0);
  playerAt(t, 0, 1);
  assert.equal(stopped(mover, 1, 0), false, "onto another NPC");
  assert.equal(stopped(mover, 0, 1), true, "not onto a player");
  assert.equal(mover.holdsNpcFlag(), true);
  assert.equal(stopped(ordinary, 0, 0), true, "it holds its own tile");
  assert.equal(mover.canWalkThroughPlayers(), false);
  mover.removeFlag(NPC.WALK_THROUGH_NPCS_FLAG);
  assert.equal(stopped(mover, 1, 0), true, "without it, an ordinary NPC again");
});

/** An NPC only `owner` sees (a quest's personal spawn: api.spawnNpc({ owner, ownerOnly: true })). */
function privateNpcAt(t, dx, dy, owner) {
  const npc = npcAt(t, dx, dy);
  npc.setOwner(owner);
  npc.setOwnerOnly(true);
  return npc;
}

test("a personal NPC is not stopped by another player's personal NPC, nor by a player who cannot see it", (t) => {
  // Live 2026-12-22, A Ruff Situation: 40 players' own stray dogs and guards stood on the same tiles, and each
  // dog waited behind the next for a step none of them could take, so only one player at a time could follow hers.
  const owner = playerAt(t, 5, 5), other = playerAt(t, 6, 6);
  const dog = privateNpcAt(t, 0, 0, owner);
  privateNpcAt(t, 1, 0, other);
  playerAt(t, 0, 1);
  assert.equal(stopped(dog, 1, 0), false, "another player's personal NPC is not in this world for its owner");
  assert.equal(stopped(dog, 0, 1), false, "a player who cannot see it does not stop it");
});

test("a personal NPC is still stopped by a shared NPC and by its owner's other personal NPCs", (t) => {
  const owner = playerAt(t, 5, 5);
  const dog = privateNpcAt(t, 0, 0, owner);
  npcAt(t, 1, 0);
  privateNpcAt(t, -1, 0, owner);
  assert.equal(stopped(dog, 1, 0), true, "everyone sees the shared NPC");
  assert.equal(stopped(dog, -1, 0), true, "the owner sees both");
});

test("a personal NPC is not stopped by its own owner, straight or on a diagonal's side", (t) => {
  // Live 2026-12-22, A Ruff Situation: a player who clicked her dog from the north stood beside its first diagonal
  // step of the route to the Cooks' Guild, and the dog waited for that step for good.
  const owner = playerAt(t, 0, 1);
  const dog = privateNpcAt(t, 0, 0, owner);
  assert.equal(stopped(dog, 0, 1), false, "its owner's tile");
  assert.equal(stopped(dog, 1, 1), false, "the diagonal past its owner");
});

test("a shared NPC is still stopped by a personal NPC: its owner sees both", (t) => {
  const owner = playerAt(t, 5, 5);
  const guard = npcAt(t, 0, 0);
  privateNpcAt(t, 1, 0, owner);
  assert.equal(stopped(guard, 1, 0), true);
});

test("a personal NPC fighting its owner is stopped by its owner, so a chase ends beside them (review #9197)", (t) => {
  // A quest's own monster (an abyssal demon, a black demon) chasing its owner walked onto them once the owner no longer stopped it.
  const owner = playerAt(t, 0, 1);
  const demon = privateNpcAt(t, 0, 0, owner);
  demon.getCombat().attack(owner);
  assert.equal(demon.getCombat().getTarget(), owner, "fighting its owner");
  assert.equal(stopped(demon, 0, 1), true, "its owner's tile");
});

test("an NPC a player cannot see lowers nobody's hold on the tiles it leaves (review #9197)", (t) => {
  // Another player's dog walking across a standing player left that player's tile open to every ordinary NPC.
  const owner = playerAt(t, 5, 5), stander = playerAt(t, 0, 1);
  const mover = npcAt(t, 0, 0);
  const dog = privateNpcAt(t, 1, 1, owner);
  dog.setLocation(at(0, 1));
  dog.setLocation(at(0, 2));
  assert.equal(stopped(mover, 0, 1), true, "the player it crossed still stops an ordinary NPC");
  // ...nor that of another player's personal NPC it crosses.
  const other = playerAt(t, 6, 6);
  const theirs = privateNpcAt(t, 2, 0, other);
  const theirMover = privateNpcAt(t, 3, 0, other);
  dog.setLocation(at(2, 0));
  dog.setLocation(at(2, 1));
  assert.equal(stopped(theirMover, 2, 0), true, "their own NPC still holds its tile for them");
  assert.equal(theirs.getLocation().getX(), X + 2);
});
