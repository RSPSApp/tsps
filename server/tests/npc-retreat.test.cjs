// Retreat mode (#8831): an NPC attacked by a player from outside its aggression range (max range +
// attack range from its spawn) steps away from that player, one step a tick, facing them and never
// past its max range from the spawn, instead of walking straight home. A hit from inside the range
// ends the retreat and it fights back. Wiki (Retreat): "Retreat mode is initiated by attacking an
// NPC from outside the aggression range"; "The retreat max range is the area in which the NPC is
// confined to when it is in retreat mode".
//
// The scenes replay rsprox captures on the real map:
// - 227/1000359 (Leagues) t2059-2069: a Varrock guard (spawn 3215,3464) hit by a caster at 3213,3452 steps
//   north-east 3213,3459 -> 3216,3462; the caster walks back to 3213,3458 and it stands; hit from
//   there, it walks in and stabs.
// - 241/1001421 t7249-7262: a giant spider (spawn 3203,3239) hit by a caster at 3219,3240 steps
//   north-west / west away from them, facing them, and goes no further than 7 tiles from its spawn;
//   the scene repeats its 14 steps tile for tile.
//
// Run after `yarn build`: node --test tests/npc-retreat.test.cjs
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { CoordinateState } = require("../dist/game/entity/impl/npc/NPCMovementCoordinator");
const core = PluginManager.getCoreApi();

/** fai_varrock_guard_captain02, the Varrock palace guard of 227/1000359 (Leagues). */
const VARROCK_GUARD = 11917;
/** giantspider1, the spider of 241/1001421. */
const GIANT_SPIDER = 3017;
const loc = (x, y) => new core.Location(x, y, 0);

before(async () => {
  await CachePipeline.initialize(require("node:path").resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3215, 3464);
  core.RegionManager.loadMapFiles(3205, 3240);
});

function scene(t, { npcId, spawn, npcAt, playerAt }) {
  let cycle = 1000;
  t.mock.method(core.World, "getProcessCycle", () => cycle);
  const tasks = [];
  t.mock.method(core.TaskManager, "submit", (task) => { task.setRunning(true); tasks.push(task); });

  const player = new Player(null);
  player.setUsername("npc-retreat");
  const sender = new Proxy({}, { get: () => () => sender });
  player.getPacketSender = () => sender;
  player.getSession = () => ({ sendClientPacket: () => true, processPackets: () => {} });
  t.mock.method(player, "sendMessage", () => {});
  player.setLocation(playerAt.clone());
  player.setRegistered(true);
  player.setNeedsPlacement(false);
  player.autoRetaliateReturn = () => false;
  for (const skill of core.Skill.values()) {
    player.getSkillManager().setCurrentLevel(skill, 99);
    player.getSkillManager().setMaxLevel(skill, 99);
  }

  const npc = core.NPC.create(npcId, npcAt.clone());
  npc.setSpawnPosition(spawn.clone());
  npc.isRegistered = () => true;
  npc.setNeedsPlacement(false);
  npc.setHitpoints(500);
  // The scenes are about where it walks, not its wandering.
  npc.getMovementCoordinator().setRadius(0);
  npc.getMovementCoordinator().setLeashRadius(undefined);

  function tick() {
    cycle++;
    for (let i = tasks.length - 1; i >= 0; i--) {
      const task = tasks[i];
      if (!(task.isRunning() && task.execute() !== false)) tasks.splice(i, 1);
    }
    npc.process();
    const combat = player.getCombat(), movement = player.getMovementQueue();
    combat.getHitQueue().process(cycle);
    player.getTimers().process();
    movement.beginCycle();
    if (combat.hasPendingWork()) combat.preMovementProcess();
    if (movement.hasPendingWork()) movement.process();
    if (combat.hasPendingWork()) combat.postMovementProcess();
  }
  /** The player's hit landing on the NPC: the real retaliation path decides what it does. */
  function hit() {
    npc.getCombat().setUnderAttack(player);
    core.CombatFactory.handleRetaliation(player, npc);
  }
  const at = () => `${npc.getLocation().getX()},${npc.getLocation().getY()}`;
  t.after(() => {
    core.World.unregisterNpcPosition(npc);
    core.World.unregisterPlayerPosition(player);
  });
  return { player, npc, tick, hit, at, ticks: (n) => { for (let i = 0; i < n; i++) tick(); } };
}

const chebyshev = (a, b) => Math.max(Math.abs(a.getX() - b.getX()), Math.abs(a.getY() - b.getY()));

test("a guard hit from outside its range steps away north-east, as in 227/1000359 (Leagues)", (t) => {
  const s = scene(t, { npcId: VARROCK_GUARD, spawn: loc(3215, 3464), npcAt: loc(3213, 3459), playerAt: loc(3213, 3452) });
  s.hit();
  const path = [];
  for (let i = 0; i < 6 && path.length < 3; i++) {
    const before = s.at();
    s.tick();
    if (s.at() !== before) path.push(s.at());
  }
  assert.deepEqual(path, ["3214,3460", "3215,3461", "3216,3462"], "north-east, away from the player straight south");
  assert.equal(s.npc.getMovementCoordinator().getCoordinateState(), CoordinateState.RETREATING);
  assert.ok(s.npc.getMovementCoordinator().getRetreatTarget() === s.player);
  assert.ok(s.npc.getInteractingMobile() === s.player, "it faces the player it retreats from");
  assert.equal(s.npc.getCombat().getTarget(), null, "and does not attack");
});

test("the guard stands once the player is back in range, and fights when hit from there", (t) => {
  const s = scene(t, { npcId: VARROCK_GUARD, spawn: loc(3215, 3464), npcAt: loc(3213, 3459), playerAt: loc(3213, 3452) });
  s.hit();
  s.ticks(4);
  assert.equal(s.npc.getMovementCoordinator().getCoordinateState(), CoordinateState.RETREATING);
  // Live t2064: the caster is back at 3213,3458, 6 tiles from the spawn.
  s.player.setLocation(loc(3213, 3458));
  s.tick();
  const stood = s.at();
  assert.notEqual(s.npc.getMovementCoordinator().getCoordinateState(), CoordinateState.RETREATING, "the retreat ended");
  s.ticks(2);
  assert.equal(s.at(), stood, "it stands");
  assert.equal(s.npc.getCombat().getTarget(), null, "and does not start a fight by itself");
  // Live t2067-2069: hit again from there, it walks in and stabs.
  s.hit();
  s.ticks(2);
  assert.ok(s.npc.getCombat().getTarget() === s.player, "it fights back");
  assert.ok(chebyshev(s.npc.getLocation(), s.player.getLocation()) < chebyshev(loc(3216, 3462), s.player.getLocation()),
    "walking in");
});

test("a retreating NPC hit again from outside the range keeps retreating", (t) => {
  const s = scene(t, { npcId: VARROCK_GUARD, spawn: loc(3215, 3464), npcAt: loc(3213, 3459), playerAt: loc(3213, 3452) });
  s.hit();
  s.ticks(3);
  s.hit();
  s.ticks(2);
  assert.equal(s.npc.getMovementCoordinator().getCoordinateState(), CoordinateState.RETREATING);
  assert.equal(s.npc.getCombat().getTarget(), null);
});

test("a giant spider retreats away from the caster and stays within 7 tiles of its spawn, as in 241/1001421", (t) => {
  const spawn = loc(3203, 3239);
  const s = scene(t, { npcId: GIANT_SPIDER, spawn, npcAt: loc(3211, 3240), playerAt: loc(3219, 3240) });
  s.hit();
  const path = [];
  let farthest = 0;
  for (let i = 0; i < 20; i++) {
    // The player keeps casting from there, as live.
    if (i % 5 === 4) s.hit();
    const before = s.at();
    s.tick();
    if (s.at() === before) continue;
    path.push(s.at());
    // It starts 8 tiles east of its spawn, as live; every step it takes is within 7.
    farthest = Math.max(farthest, chebyshev(s.npc.getLocation(), spawn));
    assert.equal(s.npc.getCombat().getTarget(), null, "it never attacks");
  }
  // Live t7249-t7262, step for step (west where the map blocks north-west).
  assert.deepEqual(path.slice(0, 14), [
    "3210,3241", "3209,3241", "3208,3241", "3207,3242", "3206,3243", "3205,3244", "3204,3245",
    "3203,3245", "3202,3245", "3201,3245", "3200,3245", "3199,3245", "3198,3246", "3197,3246",
  ]);
  assert.ok(farthest <= 7, `never past its max range (${farthest})`);
  const end = s.npc.getLocation();
  assert.ok(end.getX() < 3205 && end.getY() > 3240, `it went west and north, away from the player (${s.at()})`);
  assert.ok(s.npc.getInteractingMobile() === s.player, "still facing them");
});

test("a retreat ends once the player stands past the retreat interaction range", (t) => {
  const s = scene(t, { npcId: VARROCK_GUARD, spawn: loc(3215, 3464), npcAt: loc(3213, 3459), playerAt: loc(3213, 3452) });
  s.hit();
  s.ticks(2);
  assert.equal(s.npc.getMovementCoordinator().getCoordinateState(), CoordinateState.RETREATING);
  // Max range 7 + 11 = 18 tiles from the spawn; 19 is past it.
  s.player.setLocation(loc(3215, 3464 - 19));
  s.tick();
  assert.notEqual(s.npc.getMovementCoordinator().getCoordinateState(), CoordinateState.RETREATING);
  assert.equal(s.npc.getMovementCoordinator().getRetreatTarget(), null);
});

test("an NPC that does not wander walks back to its spawn once the retreat and its fight are over", (t) => {
  const spawn = loc(3215, 3464);
  const s = scene(t, { npcId: VARROCK_GUARD, spawn, npcAt: loc(3213, 3459), playerAt: loc(3213, 3452) });
  assert.equal(s.npc.getMovementCoordinator().getRadius(), 0);
  s.hit();
  s.ticks(4);
  s.player.setLocation(loc(3213, 3458));
  s.tick();
  assert.notEqual(s.npc.getMovementCoordinator().getCoordinateState(), CoordinateState.RETREATING);
  assert.ok(!s.npc.getLocation().equals(spawn), "the retreat ended away from its spawn");
  s.ticks(60);
  assert.equal(s.at(), "3215,3464", "back at its spawn");
  assert.equal(s.npc.getMovementCoordinator().getCoordinateState(), CoordinateState.HOME);
});
