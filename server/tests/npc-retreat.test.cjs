// Retreat mode (#8831): an NPC attacked by a player from outside its aggression range (max range +
// attack range from its spawn) steps away from that player, one step a tick, facing them and never
// past its max range from the spawn, instead of walking straight home. A hit from inside the range
// ends the retreat and it fights back. Wiki (Retreat): "Retreat mode is initiated by attacking an
// NPC from outside the aggression range"; "The retreat max range is the area in which the NPC is
// confined to when it is in retreat mode". The NPC reacts to the attack on the tick it is made, not
// when it lands (Combat.onPlayerAttack).
//
// The scenes replay rsprox captures on the real map:
// - 227/1000359 (a Leagues world, so corroboration only) t2059-2063: a Varrock guard (spawn
//   3215,3464) hit by a caster at 3213,3452 steps north-east 3213,3459 -> 3216,3462.
// - 241/1001421 t7249-7267: a giant spider (spawn 3203,3239) cast at from 3219,3240 steps north-west
//   / west away from the caster, facing them, no further than 7 tiles from its spawn. It keeps going
//   while the caster runs in to 4 tiles from its spawn, and turns on them the tick after they cast
//   from there (t7262 -> 7263). The scene replays the caster's moves and casts and repeats the
//   spider's 13 steps of t7250-7262 tick for tick.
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
  core.RegionManager.loadMapFiles(3260, 3280);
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
  /** The player's attack on the NPC, on the tick it is made (Combat.executeAttack calls this). */
  const attack = () => npc.getCombat().onPlayerAttack(player);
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
  return { player, npc, tick, attack, hit, at, ticks: (n) => { for (let i = 0; i < n; i++) tick(); } };
}

const chebyshev = (a, b) => Math.max(Math.abs(a.getX() - b.getX()), Math.abs(a.getY() - b.getY()));

test("a guard attacked from outside its range steps away north-east, as in 227/1000359 (Leagues)", (t) => {
  const s = scene(t, { npcId: VARROCK_GUARD, spawn: loc(3215, 3464), npcAt: loc(3213, 3459), playerAt: loc(3213, 3452) });
  s.attack();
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

test("walking back into range does not end a retreat; an attack from there does", (t) => {
  const s = scene(t, { npcId: VARROCK_GUARD, spawn: loc(3215, 3464), npcAt: loc(3213, 3459), playerAt: loc(3213, 3452) });
  s.attack();
  s.ticks(3);
  s.player.setLocation(loc(3213, 3458));
  s.ticks(2);
  assert.equal(s.npc.getMovementCoordinator().getCoordinateState(), CoordinateState.RETREATING,
    "still retreating with the player 6 tiles from its spawn");
  assert.equal(s.npc.getCombat().getTarget(), null);
  s.attack();
  s.ticks(2);
  assert.ok(s.npc.getCombat().getTarget() === s.player, "attacked from inside the range, it fights back");
});

test("a hit landing after the player walked into range does not end the retreat", (t) => {
  // 241/1001421: the spider turns on the cast from inside the range (t7262 -> 7263), not on a landing.
  const s = scene(t, { npcId: VARROCK_GUARD, spawn: loc(3215, 3464), npcAt: loc(3213, 3459), playerAt: loc(3213, 3452) });
  s.attack();
  s.ticks(3);
  s.player.setLocation(loc(3213, 3458));
  s.hit();
  s.ticks(2);
  assert.equal(s.npc.getCombat().getTarget(), null, "it does not fight back");
  assert.equal(s.npc.getMovementCoordinator().getCoordinateState(), CoordinateState.RETREATING);
});

test("an aggressive NPC retreating from a player does not hunt them", (t) => {
  const { NpcAggression } = require("../dist/game/entity/impl/npc/NpcAggression");
  // Lumbridge cow field, open ground: nothing blocks the hunt's line of sight.
  const s = scene(t, { npcId: VARROCK_GUARD, spawn: loc(3260, 3290), npcAt: loc(3260, 3286), playerAt: loc(3260, 3279) });
  s.npc.isAggressiveTo = () => true;
  t.mock.method(s.npc.getCurrentDefinition(), "isAggressive", () => true);
  s.attack();
  s.tick();
  // Back inside its aggression range and hunt range, before the attack has landed.
  s.player.setLocation(loc(s.npc.getLocation().getX(), s.npc.getLocation().getY() - 2));
  NpcAggression.runAggression(s.player, [s.npc]);
  assert.equal(s.npc.getCombat().getTarget(), null, "aggression leaves it retreating");
  // Control: the same scene hunts the player once the retreat is over.
  s.npc.getMovementCoordinator().endRetreat();
  NpcAggression.runAggression(s.player, [s.npc]);
  assert.ok(s.npc.getCombat().getTarget() === s.player, "control: it hunts once not retreating");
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

test("a giant spider retreats from a caster as in 241/1001421, and turns on them when cast at from in range", (t) => {
  const spawn = loc(3203, 3239);
  // Where it stands after t7249: that step, on the cast's own tick and with no facing, is its wander.
  const s = scene(t, { npcId: GIANT_SPIDER, spawn, npcAt: loc(3210, 3241), playerAt: loc(3219, 3240) });
  // Where the caster stands as each tick starts (live: their move lands after the NPCs'), t7249-7262.
  const caster = {
    7256: [3217, 3240], 7257: [3215, 3240], 7258: [3213, 3240], 7259: [3211, 3240],
    7260: [3209, 3240], 7261: [3207, 3242], 7262: [3205, 3243],
  };
  s.attack(); // t7249: Wind Strike from 3219,3240, after the NPCs have moved
  const path = [];
  let farthest = 0;
  for (let tick = 7250; tick <= 7262; tick++) {
    if (caster[tick]) s.player.setLocation(loc(...caster[tick]));
    if (tick === 7253) s.hit(); // the t7249 splash lands from outside the range: it keeps retreating
    // t7255: the caster clicks the spider again and runs in (their own pathing is not under test here).
    if (tick === 7255) t.mock.method(s.player.getCombat(), "getTarget", () => s.npc);
    const before = s.at();
    s.tick();
    assert.equal(s.npc.getCombat().getTarget(), null, `t${tick}: it does not attack`);
    if (s.at() === before) continue;
    path.push(s.at());
    farthest = Math.max(farthest, chebyshev(s.npc.getLocation(), spawn));
  }
  // Live t7250-t7262, tick for tick (west where the map blocks north-west); every step stays within
  // 7 tiles of its spawn. The last four with the caster inside its range.
  assert.deepEqual(path, [
    "3209,3241", "3208,3241", "3207,3242", "3206,3243", "3205,3244", "3204,3245",
    "3203,3245", "3202,3245", "3201,3245", "3200,3245", "3199,3245", "3198,3246", "3197,3246",
  ]);
  assert.ok(farthest <= 7, `never past its max range (${farthest})`);
  assert.ok(s.npc.getInteractingMobile() === s.player, "facing the caster throughout");
  // t7262: the caster, at 3203,3245 after this tick's move, casts from 6 tiles inside its range.
  s.player.setLocation(loc(3203, 3245));
  s.attack();
  s.ticks(2);
  assert.ok(s.npc.getCombat().getTarget() === s.player, "t7263: it turns on the caster");
  assert.notEqual(s.at(), "3197,3246", "and walks in");
});

test("a real ranged attack from outside the range starts the retreat before the arrow lands", (t) => {
  // Lumbridge cow field: open ground. The guard stands 4 tiles south of its spawn; the archer 7 tiles
  // south of it, 11 from the spawn.
  const s = scene(t, { npcId: VARROCK_GUARD, spawn: loc(3260, 3290), npcAt: loc(3260, 3286), playerAt: loc(3260, 3279) });
  s.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(core.ItemIdentifiers.MAGIC_SHORTBOW, 1));
  s.player.getEquipment().setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(core.ItemIdentifiers.RUNE_ARROW, 100));
  s.player.getCombat().attack(s.npc);
  let retreatedOn = null, landedOn = null;
  for (let i = 1; i <= 8; i++) {
    const hp = s.npc.getHitpoints(), attacker = s.npc.getCombat().getAttacker();
    s.tick();
    if (retreatedOn == null && s.npc.getMovementCoordinator().getRetreatTarget() === s.player) retreatedOn = i;
    if (landedOn == null && (s.npc.getHitpoints() !== hp || (attacker == null && s.npc.getCombat().getAttacker() != null))) landedOn = i;
  }
  assert.ok(retreatedOn != null, "it retreats from the archer");
  assert.ok(landedOn != null, "the arrow landed");
  assert.ok(retreatedOn < landedOn, `on the shot (tick ${retreatedOn}), not the landing (tick ${landedOn})`);
});

test("an attack from past the retreat interaction range does not start a retreat from the player", (t) => {
  // Max range 7 + 11 = 18 tiles from the spawn; the guard has wandered south of it.
  const s = scene(t, { npcId: VARROCK_GUARD, spawn: loc(3215, 3464), npcAt: loc(3215, 3455), playerAt: loc(3215, 3445) });
  s.attack();
  assert.equal(s.npc.getMovementCoordinator().getRetreatTarget(), null, "Ours: it walks home instead");
});

test("an NPC that does not wander walks back to its spawn once the retreat and its fight are over", (t) => {
  const spawn = loc(3215, 3464);
  const s = scene(t, { npcId: VARROCK_GUARD, spawn, npcAt: loc(3213, 3459), playerAt: loc(3213, 3452) });
  assert.equal(s.npc.getMovementCoordinator().getRadius(), 0);
  s.attack();
  s.ticks(3);
  s.hit();
  s.ticks(4);
  assert.ok(!s.npc.getLocation().equals(spawn), "it retreated away from its spawn");
  s.ticks(60);
  assert.equal(s.at(), "3215,3464", "back at its spawn");
  assert.equal(s.npc.getMovementCoordinator().getCoordinateState(), CoordinateState.HOME);
});

test("a target who walks out of range mid-fight lets the NPC walk home, not retreat from them", (t) => {
  // Every recording of the step-away starts with an attack from outside the range; one of a player
  // running off would be needed to do more than main's walk home here.
  const spawn = loc(3215, 3464);
  const s = scene(t, { npcId: VARROCK_GUARD, spawn, npcAt: loc(3215, 3460), playerAt: loc(3215, 3459) });
  s.npc.getCombat().attack(s.player);
  s.ticks(3);
  s.player.setLocation(loc(3215, 3452));
  s.ticks(2);
  assert.notEqual(s.npc.getMovementCoordinator().getCoordinateState(), CoordinateState.HOME, "on its way home");
  assert.equal(s.npc.getMovementCoordinator().getRetreatTarget(), null, "not retreating from the player");
  s.ticks(12);
  assert.equal(s.at(), "3215,3464", "straight home");
});

test("a retreat ends once the player is past the retreat interaction range", (t) => {
  const s = scene(t, { npcId: VARROCK_GUARD, spawn: loc(3215, 3464), npcAt: loc(3213, 3459), playerAt: loc(3213, 3452) });
  s.attack();
  s.ticks(2);
  assert.ok(s.npc.getMovementCoordinator().getRetreatTarget() === s.player);
  // Max range 7 + 11 = 18 tiles from the spawn; 19 is past it.
  s.player.setLocation(loc(3215, 3464 - 19));
  s.tick();
  assert.equal(s.npc.getMovementCoordinator().getRetreatTarget(), null);
});
