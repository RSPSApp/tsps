// Flinching: an NPC hit while out of combat waits half its attack speed before attacking, and it
// is out of combat again once its own attack has been due for 8 ticks, whether or not it still has
// its target (a safespotted one keeps it). Wiki (Flinching): the flinch lasts
// floor(attack speed / 2) + 8 ticks from the hit, or attack speed + 8 from an attack the monster made.
// rsprox captures, 4-tick NPCs: a hit 8 ticks after the attack was due flinches (local 1001571 t4193 -> hit
// 4201 -> attack 4203; 226/01702 t9517 -> 9525 -> 9527), one 7 ticks after does not (local 1001569 t9301 -> hit
// and attack 9308; local 1001972 t7042 -> 7049). docs/single-combat.md.
//
// Run after `yarn build`: node --test tests/npc-flinch.test.cjs
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
const core = PluginManager.getCoreApi();

const CHAOS_DRUID = core.NpcIdentifiers.CHAOS_DRUID;
/** An Edgeville Dungeon chaos druid's spawn, the tile beside it and a tile it cannot get at a player on. */
const DRUID_SPAWN = [3109, 9931];
const BESIDE = [DRUID_SPAWN[0], DRUID_SPAWN[1] - 1];
const SAFESPOT = [3104, 9936];

before(async () => {
  await CachePipeline.initialize(require("node:path").resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(DRUID_SPAWN[0], DRUID_SPAWN[1]);
});

const at = ([x, y]) => new core.Location(x, y, 0);

/** A real player on the safespot and a real druid, ticked together; the druid moves first, as NPCs do. */
function scene(t) {
  let cycle = 1000;
  t.mock.method(core.World, "getProcessCycle", () => cycle);
  const tasks = [];
  t.mock.method(core.TaskManager, "submit", (task) => { task.setRunning(true); tasks.push(task); });

  const player = new Player(null);
  player.setUsername("flinch-a");
  const sender = new Proxy({ getVarbit: () => 0, getVarp: () => 0 },
    { get: (object, key) => object[key] ?? (() => sender) });
  player.getPacketSender = () => sender;
  player.getSession = () => ({ sendClientPacket: () => true, processPackets: () => {} });
  player.sendMessage = () => {};
  player.setLocation(at(SAFESPOT));
  player.setRegistered(true);
  player.setNeedsPlacement(false);
  player.autoRetaliateReturn = () => false;
  for (const skill of core.Skill.values()) {
    player.getSkillManager().setCurrentLevel(skill, 99);
    player.getSkillManager().setMaxLevel(skill, 99);
  }
  const npc = core.NPC.create(CHAOS_DRUID, at(DRUID_SPAWN));
  npc.setSpawnPosition(at(DRUID_SPAWN));
  npc.isRegistered = () => true;
  npc.setNeedsPlacement(false);
  npc.setHitpoints(5000);
  assert.equal(CombatFactory.getMethod(npc).attackSpeed(npc), 4, "a 4-tick NPC");

  /** Cycles on which the player's hits landed on the druid, and the druid's on the player. */
  const playerHits = [], npcHits = [];
  const npcUnderAttack = npc.getCombat().setUnderAttack.bind(npc.getCombat());
  npc.getCombat().setUnderAttack = (attacker) => {
    if (attacker === player) playerHits.push(cycle);
    return npcUnderAttack(attacker);
  };
  const playerUnderAttack = player.getCombat().setUnderAttack.bind(player.getCombat());
  player.getCombat().setUnderAttack = (attacker) => {
    if (attacker === npc) npcHits.push(cycle);
    return playerUnderAttack(attacker);
  };

  let arriving = false;
  function tick() {
    cycle++;
    for (let i = tasks.length - 1; i >= 0; i--) {
      const task = tasks[i];
      if (!(task.isRunning() && task.execute() !== false)) tasks.splice(i, 1);
    }
    npc.process();
    // The player's own turn comes after the NPC's: they step beside it and click Attack.
    if (arriving) {
      arriving = false;
      player.setLocation(at(BESIDE));
      player.getCombat().attack(npc);
    }
    const combat = player.getCombat(), movement = player.getMovementQueue();
    combat.getHitQueue().process(cycle);
    player.getTimers().process();
    movement.beginCycle();
    if (combat.hasPendingWork()) combat.preMovementProcess();
    if (movement.hasPendingWork()) movement.process();
    if (combat.hasPendingWork()) combat.postMovementProcess();
  }
  /** Steps out, lands one hit on the druid and is back on the safespot once it has landed. Returns the hit's cycle. */
  function hitAndHide() {
    const before = playerHits.length;
    arriving = true;
    for (let i = 0; i < 6 && playerHits.length === before; i++) tick();
    assert.equal(playerHits.length, before + 1, "the player's hit lands");
    hide();
    return playerHits[playerHits.length - 1];
  }
  function hide() {
    player.getCombat().reset();
    player.getMovementQueue().reset();
    player.setLocation(at(SAFESPOT));
  }
  /** Ticks until the cycle before `landing`, so a hitAndHide then lands its hit on `landing`. */
  function waitToLandOn(landing) {
    // Stepping out takes the tick before the hit lands.
    while (cycle < landing - 2) tick();
  }
  t.after(() => {
    core.World.unregisterNpcPosition(npc);
    core.World.unregisterPlayerPosition(player);
  });
  return { player, npc, tick, hide, hitAndHide, waitToLandOn, npcHits, cycle: () => cycle };
}

test("a safespotted NPC flinches on every hit of a hit-and-hide cycle", (t) => {
  const s = scene(t);
  const combat = s.npc.getCombat();
  let landed = s.hitAndHide();
  assert.equal(combat.getAttackDelay(), 2, "an idle NPC waits half its attack speed");

  for (let round = 2; round <= 4; round++) {
    // floor(4 / 2) + 8 ticks after the last hit the flinch has run out.
    s.waitToLandOn(landed + 10);
    assert.equal(combat.getTarget(), s.player, "it kept its target on the safespot");
    landed = s.hitAndHide();
    assert.equal(combat.getAttackDelay(), 2, `round ${round}: it flinches again`);
  }
  for (let i = 0; i < 10; i++) s.tick();
  assert.deepEqual(s.npcHits, [], "and never gets an attack off");
});

test("a hit before the flinch has run out does not flinch it again", (t) => {
  const s = scene(t);
  const combat = s.npc.getCombat();
  const landed = s.hitAndHide();
  // One tick early: its attack has been due for 7 ticks.
  s.waitToLandOn(landed + 9);
  const again = s.hitAndHide();
  assert.equal(again, landed + 9);
  assert.deepEqual(s.npcHits, [again], "it attacks the player the tick their hit lands");
  assert.equal(combat.getAttackDelay(), 4, "and its own attack speed is all it waits");
});

test("an NPC that did attack is out of combat its attack speed + 8 ticks later", (t) => {
  for (const { late, flinches } of [{ late: 11, flinches: false }, { late: 12, flinches: true }]) {
    const s = scene(t);
    const combat = s.npc.getCombat();
    s.hitAndHide();
    // Back too soon: the druid gets its attack in.
    s.waitToLandOn(s.cycle() + 3);
    s.hitAndHide();
    assert.equal(s.npcHits.length, 1, "the druid attacks");
    const attacked = s.npcHits[0];

    s.waitToLandOn(attacked + late);
    const landed = s.hitAndHide();
    assert.equal(landed, attacked + late);
    if (flinches) {
      assert.equal(s.npcHits.length, 1, `${late} ticks after its attack: no second attack`);
      assert.equal(combat.getAttackDelay(), 2, "it flinches");
    } else {
      assert.deepEqual(s.npcHits, [attacked, landed], `${late} ticks after its attack: it attacks at once`);
    }
  }
});

test("an NPC walking in on a target it has not attacked yet flinches when that target hits it", (t) => {
  const s = scene(t);
  const combat = s.npc.getCombat();
  // The druid has taken the player (aggression) and cannot get at them; it never attacked.
  combat.attack(s.player);
  for (let i = 0; i < 12; i++) s.tick();
  assert.equal(combat.getTarget(), s.player);
  assert.deepEqual(s.npcHits, []);
  s.hitAndHide();
  assert.equal(combat.getAttackDelay(), 2);
  assert.deepEqual(s.npcHits, [], "the player's hit comes first");
});
