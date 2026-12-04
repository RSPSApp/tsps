// Single-way combat: an NPC set on one player turns on a second player who hits it, once its own
// attack has been due for 8 ticks (docs/single-combat.md). rsprox captures, last attack -> hits
// without a turn -> turn: 225/01611 t170 -> 174, 178 -> 182; 229/02787 t765 -> 769, 773 -> 777;
// 227/01718 t7873 -> 7880 -> 7885. One that never attacked has only its flinch to wait out (ours).
//
// Run after `yarn build`: node --test tests/single-combat-retarget.test.cjs
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { CombatFactory, CanAttackResponse } = require("../dist/game/content/combat/CombatFactory");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const core = PluginManager.getCoreApi();

const CHAOS_DRUID = core.NpcIdentifiers.CHAOS_DRUID;
const MUGGER = core.NpcIdentifiers.MUGGER_2;
/** An Edgeville Dungeon chaos druid's spawn (single-way Wilderness) and a tile it cannot get at a player on. */
const DRUID_SPAWN = [3109, 9931];
const SAFESPOT = [3104, 9936];
/** Open ground in Lumbridge (single-way). */
const FIELD = [3220, 3220];

before(async () => {
  await CachePipeline.initialize(require("node:path").resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(DRUID_SPAWN[0], DRUID_SPAWN[1]);
  core.RegionManager.loadMapFiles(FIELD[0], FIELD[1]);
});

const at = ([x, y]) => new core.Location(x, y, 0);

/** Two real players and a real NPC, ticked together. */
function scene(t, { npcId, npcAt, aAt, bAt }) {
  let cycle = 1000;
  t.mock.method(core.World, "getProcessCycle", () => cycle);
  const tasks = [];
  t.mock.method(core.TaskManager, "submit", (task) => { task.setRunning(true); tasks.push(task); });

  const player = (name, where) => {
    const made = new Player(null);
    made.setUsername(name);
    const sender = new Proxy({ getVarbit: () => 0, getVarp: () => 0 },
      { get: (object, key) => object[key] ?? (() => sender) });
    made.getPacketSender = () => sender;
    made.getSession = () => ({ sendClientPacket: () => true, processPackets: () => {} });
    made.messages = [];
    made.sendMessage = (message) => made.messages.push(message);
    made.setLocation(at(where));
    made.setRegistered(true);
    made.setNeedsPlacement(false);
    made.autoRetaliateReturn = () => false;
    for (const skill of core.Skill.values()) {
      made.getSkillManager().setCurrentLevel(skill, 99);
      made.getSkillManager().setMaxLevel(skill, 99);
    }
    return made;
  };
  const a = player("retarget-a", aAt), b = player("retarget-b", bAt);
  const npc = core.NPC.create(npcId, at(npcAt));
  npc.setSpawnPosition(at(npcAt));
  npc.isRegistered = () => true;
  npc.setNeedsPlacement(false);
  npc.setHitpoints(5000);

  const stepPlayer = (who) => {
    const combat = who.getCombat(), movement = who.getMovementQueue();
    combat.getHitQueue().process(cycle);
    who.getTimers().process();
    movement.beginCycle();
    if (combat.hasPendingWork()) combat.preMovementProcess();
    if (movement.hasPendingWork()) movement.process();
    if (combat.hasPendingWork()) combat.postMovementProcess();
  };
  function tick() {
    cycle++;
    for (let i = tasks.length - 1; i >= 0; i--) {
      const task = tasks[i];
      if (!(task.isRunning() && task.execute() !== false)) tasks.splice(i, 1);
    }
    npc.process();
    stepPlayer(a);
    stepPlayer(b);
  }
  t.after(() => {
    core.World.unregisterNpcPosition(npc);
    core.World.unregisterPlayerPosition(a);
    core.World.unregisterPlayerPosition(b);
  });
  const until = (done, limit, what) => {
    for (let i = 0; i < limit; i++) { if (done()) return i; tick(); }
    assert.ok(done(), what);
    return limit;
  };
  return { a, b, npc, tick, until, cycle: () => cycle };
}

const permission = (attacker, target) => CanAttackResponse[CombatFactory.canAttackPermission(attacker, target)];

/** A's hit lands and the druid is set on A; A then stands on the safespot and stops attacking. */
function druidSafespottedByA(t) {
  const s = scene(t, {
    npcId: CHAOS_DRUID, npcAt: DRUID_SPAWN,
    aAt: [DRUID_SPAWN[0], DRUID_SPAWN[1] - 1], bAt: [DRUID_SPAWN[0] + 1, DRUID_SPAWN[1]],
  });
  assert.equal(AreaManager.inMulti(s.npc), false, "single-way");
  s.a.getCombat().attack(s.npc);
  s.until(() => s.npc.getCombat().getAttacker() === s.a, 15, "A's hit lands");
  s.a.getCombat().reset();
  s.a.getMovementQueue().reset();
  s.a.setLocation(at(SAFESPOT));
  return s;
}

test("a safespotted druid turns on a second player's first hit, once the first player's hold has run out", (t) => {
  const s = druidSafespottedByA(t);
  const { a, b, npc } = s;
  const hitAt = s.cycle();

  // The druid stays set on A and never gets an attack off.
  for (let i = 0; i < 7; i++) {
    s.tick();
    assert.equal(permission(b, npc), "TARGET_IN_COMBAT", `B is refused ${s.cycle() - hitAt} ticks after A's hit`);
  }
  for (let i = 0; i < 20; i++) s.tick();
  assert.equal(npc.getCombat().getTarget(), a, "the druid is still set on A");
  assert.equal(a.getCombat().getAttacker(), null, "and has not attacked A");
  assert.equal(permission(b, npc), "CAN_ATTACK");

  b.getCombat().attack(npc);
  s.until(() => npc.getCombat().getAttacker() === b, 10, "B's hit lands");
  const landed = s.cycle();
  s.until(() => npc.getCombat().getTarget() === b, 2, "the druid turns on B");
  assert.ok(npc.getCombat().getAttackDelay() >= 1, "and flinches before attacking");
  s.until(() => b.getCombat().getAttacker() === npc, 12, "the druid attacks B");
  assert.ok(s.cycle() - landed >= 2, "no sooner than half its attack speed after the hit");

  // A no longer has the druid.
  assert.equal(permission(a, npc), "TARGET_IN_COMBAT");
  assert.equal(npc.getCombat().getTarget(), b);
});

test("a first player who keeps hitting from the safespot keeps the druid", (t) => {
  const s = druidSafespottedByA(t);
  const { a, b, npc } = s;
  b.getCombat().attack(npc);
  for (let i = 0; i < 40; i++) {
    // A's hits from range, every 4 ticks: each renews A's hold on the druid.
    if (i % 4 === 0) {
      npc.getCombat().setUnderAttack(a);
      CombatFactory.handleRetaliation(a, npc);
    }
    s.tick();
    assert.equal(npc.getCombat().getAttacker(), a, "B never lands a hit");
    assert.equal(npc.getCombat().getTarget(), a);
  }
  assert.ok(b.messages.includes("Someone else is fighting that."));
});

/** A mugger attacking A in melee, A not hitting back; B stands on its other side. */
function muggerFightingA(t) {
  const [x, y] = FIELD;
  const s = scene(t, { npcId: MUGGER, npcAt: [x, y], aAt: [x, y - 1], bAt: [x + 1, y] });
  s.npc.getCombat().attack(s.a);
  s.until(() => s.a.getCombat().getAttacker() === s.npc, 10, "the mugger attacks A");
  return s;
}

test("an NPC still attacking the first player turns only once its attack has been due for 8 ticks", (t) => {
  const s = muggerFightingA(t);
  const { a, b, npc } = s;
  const combat = npc.getCombat();
  assert.equal(permission(b, npc), "CAN_ATTACK", "A is not hitting it, so B may");

  // Each tick: how long the mugger's attack had been due when B's hit landed, and whether it turned.
  const hits = [];
  const original = CombatFactory.handleRetaliation;
  t.mock.method(CombatFactory, "handleRetaliation", (attacker, target) => {
    if (attacker === b && target === npc) hits.push({ due: combat.ticksSinceAttackReady(), cycle: s.cycle() });
    return original.call(CombatFactory, attacker, target);
  });
  let attacksOnA = 0;
  const holdTargetWithoutHit = a.getCombat().setUnderAttack.bind(a.getCombat());
  a.getCombat().setUnderAttack = (attacker) => { if (attacker === npc && hits.length > 0) attacksOnA++; return holdTargetWithoutHit(attacker); };

  b.getCombat().attack(npc);
  s.until(() => combat.getTarget() === b, 40, "the mugger turns on B");
  const turning = hits[hits.length - 1];
  if (process.env.SHOW) console.log(JSON.stringify(hits));
  assert.ok(hits.length >= 2, `earlier hits did not turn it (${JSON.stringify(hits)})`);
  assert.ok(turning.due >= 8, `it turned on a hit ${turning.due} ticks after its attack was due`);
  for (const hit of hits.slice(0, -1)) assert.ok(hit.due < 8, `no turn at ${hit.due} ticks`);
  assert.equal(attacksOnA, 0, "it does not attack A while B is hitting it");

  s.until(() => b.getCombat().getAttacker() === npc, 12, "then it attacks B");
  assert.ok(s.cycle() - turning.cycle >= 2, "after the flinch");
});

test("in multi-combat the NPC still turns on the first hit", (t) => {
  const s = muggerFightingA(t);
  t.mock.method(AreaManager, "inMulti", () => true);
  s.b.getCombat().attack(s.npc);
  s.until(() => s.npc.getCombat().getAttacker() === s.b, 10, "B's hit lands");
  s.until(() => s.npc.getCombat().getTarget() === s.b, 2, "the mugger turns on B at once");
});

// Ours: an NPC out of combat flinches on any hit (docs/single-combat.md, Flinching), so one that turns in
// multi-combat after 8 ticks without an attack due waits half its attack speed; one mid-fight does not.
test("in multi-combat an out-of-combat NPC that turns flinches, one mid-fight does not", (t) => {
  const idle = druidSafespottedByA(t);
  for (let i = 0; i < 20; i++) idle.tick();
  t.mock.method(AreaManager, "inMulti", () => true);
  idle.b.getCombat().attack(idle.npc);
  idle.until(() => idle.npc.getCombat().getAttacker() === idle.b, 10, "B's hit lands");
  assert.equal(idle.npc.getCombat().getAttackDelay(), 2, "half its attack speed");
  idle.until(() => idle.npc.getCombat().getTarget() === idle.b, 2, "the druid turns on B");

  const fighting = muggerFightingA(t);
  const combat = fighting.npc.getCombat();
  let delayBefore = null, dueFor = null;
  const original = CombatFactory.handleRetaliation;
  t.mock.method(CombatFactory, "handleRetaliation", (attacker, target) => {
    if (attacker === fighting.b && target === fighting.npc && delayBefore === null) {
      delayBefore = combat.getAttackDelay();
      dueFor = combat.ticksSinceAttackReady();
      const result = original.call(CombatFactory, attacker, target);
      assert.equal(combat.getAttackDelay(), delayBefore, "B's hit leaves its attack where it was");
      return result;
    }
    return original.call(CombatFactory, attacker, target);
  });
  fighting.b.getCombat().attack(fighting.npc);
  fighting.until(() => delayBefore !== null, 10, "B's hit lands");
  assert.ok(dueFor < 8, `the mugger was mid-fight (${dueFor})`);
});

test("an NPC that ignores hits keeps its target", (t) => {
  const flagged = druidSafespottedByA(t);
  for (let i = 0; i < 20; i++) flagged.tick();
  flagged.npc.hasFlag = (flag) => flag === "combat:no-retaliate";
  flagged.b.getCombat().attack(flagged.npc);
  flagged.until(() => flagged.npc.getCombat().getAttacker() === flagged.b, 10, "B's hit lands");
  for (let i = 0; i < 6; i++) flagged.tick();
  assert.equal(flagged.npc.getCombat().getTarget(), flagged.a);
});

// The boundary the captures show: a hit 11 ticks after a 4-tick NPC's last attack (due for 7) does
// not turn it, one 12 ticks after (due for 8) does, and a hit that does no damage counts.
test("the turn comes at exactly 8 ticks past the NPC's own attack being due", (t) => {
  const s = muggerFightingA(t);
  const { a, b, npc } = s;
  const hitDueFor = (ticks) => {
    npc.getCombat().nextAttackCycle = s.cycle() - ticks;
    npc.getCombat().setUnderAttack(b);
    CombatFactory.handleRetaliation(b, npc);
    npc.getCombat().nextAttackCycle = s.cycle() + 50;
    s.tick();
    return npc.getCombat().getTarget();
  };
  assert.equal(hitDueFor(7), a);
  assert.equal(hitDueFor(8), b);
});

// Ours: the druid flinched at A's hit (half its attack speed), and that is the only attack delay it has.
// B, attacking the moment A's 8-tick hold runs out, can land a hit before the flinch is 8 ticks past;
// that hit does not turn the druid, the next one does.
test("a second player attacking the moment the hold runs out turns the druid within two hits", (t) => {
  const s = druidSafespottedByA(t);
  const { a, b, npc } = s;
  const combat = npc.getCombat();
  const hits = [];
  const original = CombatFactory.handleRetaliation;
  t.mock.method(CombatFactory, "handleRetaliation", (attacker, target) => {
    if (attacker === b && target === npc) hits.push(combat.ticksSinceAttackReady());
    return original.call(CombatFactory, attacker, target);
  });
  // B clicks Attack every tick until it is let through.
  s.until(() => {
    if (b.getCombat().getTarget() !== npc) b.getCombat().attack(npc);
    return combat.getTarget() === b;
  }, 30, "the druid turns on B");
  assert.ok(hits.length >= 1 && hits.length <= 2, `one or two hits (${JSON.stringify(hits)})`);
  assert.ok(hits[hits.length - 1] >= 8);
  for (const due of hits.slice(0, -1)) assert.ok(due < 8, `no turn at ${due}`);
  assert.equal(a.getCombat().getAttacker(), null, "A was never attacked");
});
