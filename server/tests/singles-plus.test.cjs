// Singles-plus combat (docs/single-combat.md): a player may attack one a monster is fighting; the monster stops
// and nobody may attack it for 12 seconds. https://oldschool.runescape.wiki/w/Singles-plus_combat, PJ_timer.
//
// Run after `yarn build`: node --test tests/singles-plus.test.cjs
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
const { TimerKey } = require("../dist/util/timers/TimerKey");
const core = PluginManager.getCoreApi();
const Common = require("../plugins/bosses/wildernessbosses/Common.WildernessBosses");
const Caves = require("../plugins/bosses/wildernessbosses/Caves.WildernessBosses");
const Revenants = require("../plugins/areas/RevenantCaves.plugin");
const WildernessPlugin = require("../plugins/areas/Wilderness.plugin");

const SKELETON = core.NpcIdentifiers.SKELETON;
const SINGLES_PLUS_VARBIT = 5961;
/** Open, level ground on the Wilderness Agility Course; the same shape in single-way Wilderness. */
const COURSE = [2998, 3953];
const SINGLE = [3100, 3530];

let wilderness;

before(async () => {
  await CachePipeline.initialize(require("node:path").resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  core.RegionManager.init();
  for (const [x, y] of [COURSE, SINGLE]) core.RegionManager.loadMapFiles(x, y);
  // The Wilderness plugin's real PvP rules, which the caves and lairs ask for.
  const handlers = {};
  const api = new Proxy({ core, getPluginConfig: () => ({}), getTaskManager: () => ({ submit() {} }),
    onCustomEvent: (name, handler) => { handlers[name] ??= handler; },
    emitCustomEvent: (name, event) => { if (name === "wilderness:rules") handlers[name](event); } },
  { get: (target, key) => target[key] ?? (() => undefined) });
  WildernessPlugin.register(api);
  const request = { rules: null };
  api.emitCustomEvent("wilderness:rules", request);
  class Surface extends core.Area { canAttack(...args) { return request.rules.canAttack(...args); } }
  wilderness = new Surface([new core.Boundary(2944, 3391, 3525, 3967, 0)]);
  Common.attach(api);
  Caves.attach(api);
  Revenants._test.attach(api);
});

/** A victim at `where` with the monster east, a PKer west and a third player north of them, ticked together. */
function scene(t, [x, y], { z = 0, area = wilderness } = {}) {
  let cycle = 1000;
  t.mock.method(core.World, "getProcessCycle", () => cycle);
  const tasks = [];
  t.mock.method(core.TaskManager, "submit", (task) => { task.setRunning(true); tasks.push(task); });
  const player = (name, dx, dy) => {
    const made = new Player(null);
    made.setUsername(name);
    const sender = new Proxy({ getVarbit: () => 0, getVarp: () => 0 }, { get: (object, key) => object[key] ?? (() => sender) });
    made.getPacketSender = () => sender;
    made.getSession = () => ({ sendClientPacket: () => true, processPackets: () => {} });
    made.sendMessage = () => {};
    made.setLocation(new core.Location(x + dx, y + dy, z));
    made.setRegistered(true);
    made.setNeedsPlacement(false);
    made.autoRetaliateReturn = () => true;
    for (const skill of core.Skill.values()) {
      made.getSkillManager().setCurrentLevel(skill, 99);
      made.getSkillManager().setMaxLevel(skill, 99);
    }
    made.setArea(area);
    return made;
  };
  const victim = player("sp-victim", 0, 0), pker = player("sp-pker", -1, 0), third = player("sp-third", 0, 1);
  const npc = core.NPC.create(SKELETON, new core.Location(x + 1, y, z));
  npc.setSpawnPosition(new core.Location(x + 1, y, z));
  npc.isRegistered = () => true;
  npc.setNeedsPlacement(false);
  npc.setHitpoints(5000);
  npc.setArea(area);
  const players = [victim, pker, third];
  const tick = () => {
    cycle++;
    for (let i = tasks.length - 1; i >= 0; i--) {
      const task = tasks[i];
      if (!(task.isRunning() && task.execute() !== false)) tasks.splice(i, 1);
    }
    npc.process();
    for (const who of players) {
      who.setHitpoints(99);
      const combat = who.getCombat(), movement = who.getMovementQueue();
      combat.getHitQueue().process(cycle);
      who.getTimers().process();
      movement.beginCycle();
      if (combat.hasPendingWork()) combat.preMovementProcess();
      if (movement.hasPendingWork()) movement.process();
      if (combat.hasPendingWork()) combat.postMovementProcess();
    }
  };
  t.after(() => {
    core.World.unregisterNpcPosition(npc);
    for (const who of players) { who.setArea(null); core.World.unregisterPlayerPosition(who); }
  });
  const until = (done, limit, what) => {
    for (let i = 0; i < limit && !done(); i++) tick();
    assert.ok(done(), what);
  };
  return { victim, pker, third, npc, tick, until, cycle: () => cycle };
}

/**
 * Compares characters by identity only. assert.equal on them prints both when they differ, and each links to the
 * whole world: a failure took 20 GB.
 */
const same = (actual, expected, what) => assert.ok(actual === expected, what);
const permission = (attacker, target) => CanAttackResponse[CombatFactory.canAttackPermission(attacker, target)];

/** The monster has hit the victim, who is fighting it. */
function monsterFight(s) {
  s.npc.getCombat().attack(s.victim);
  s.until(() => s.victim.getCombat().getAttacker() === s.npc, 15, "the monster hits the victim");
  s.until(() => s.victim.getCombat().getTarget() === s.npc, 10, "who fights back");
  return s;
}

const lair = (key) => Caves._test.createLairArea(Common.LAIR_BY_KEY.get(key));
const singlesLairs = () => Common.LAIRS.filter((entry) => !entry.multi);

test("a player may attack one a monster is fighting in all five singles-plus places, and not in single-way", (t) => {
  const places = [["the Agility Course", COURSE, {}], ["the Revenant Caves", [3210, 10145], { area: Revenants._test.createCavesArea() }],
    ...singlesLairs().map((entry) => [entry.key, [entry.box[0] + 15, entry.box[1] + 15], { z: entry.plane, area: lair(entry.key) }])];
  assert.equal(places.length, 5);
  for (const [name, where, options] of places) {
    const s = scene(t, where, options);
    assert.equal(AreaManager.inSinglesPlus(s.victim), true, name);
    s.victim.getCombat().setUnderAttack(s.npc);
    assert.equal(permission(s.pker, s.victim), "CAN_ATTACK", name);
    s.victim.getCombat().setUnderAttack(s.third);
    assert.equal(permission(s.pker, s.victim), "TARGET_IN_COMBAT", `${name}: two players fighting are left alone`);
    t.mock.restoreAll();
  }
  const s = scene(t, SINGLE);
  assert.equal(AreaManager.inSinglesPlus(s.victim), false);
  s.victim.getCombat().setUnderAttack(s.npc);
  assert.equal(permission(s.pker, s.victim), "TARGET_IN_COMBAT", "single-way");
});

test("the multi-combat lairs are not singles-plus", () => {
  for (const entry of Common.LAIRS) assert.equal(lair(entry.key).isSinglesPlus(), !entry.multi, entry.key);
});

test("the interrupted monster stops, nobody may attack it for 20 ticks, and the victim fights the player back", (t) => {
  const s = monsterFight(scene(t, COURSE));
  const { victim, pker, third, npc } = s;
  pker.getCombat().attack(victim);
  s.until(() => npc.getTimers().has(TimerKey.ATTACK_IMMUNITY), 10, "the PKer swings");
  const swungAt = s.cycle();
  same(npc.getCombat().getTarget(), null, "the monster stops on the swing");
  assert.equal(permission(third, victim), "TARGET_IN_COMBAT", "a third player can't slip in before the hit lands");
  s.until(() => victim.getCombat().getAttacker() === pker, 5, "the hit lands");
  s.until(() => victim.getCombat().getTarget() === pker, 12, "the victim turns on the PKer");
  while (s.cycle() < swungAt + 19) {
    // The victim's own hit holds it for the first 8 ticks, as in single-way combat.
    assert.ok(["TARGET_IN_COMBAT", "TARGET_IS_IMMUNE"].includes(permission(third, npc)), `${s.cycle() - swungAt} ticks on`);
    if (s.cycle() - swungAt > 12) assert.equal(permission(third, npc), "TARGET_IS_IMMUNE");
    assert.equal(permission(npc, pker), "CANT_ATTACK_IN_AREA", "it attacks nobody meanwhile");
    assert.equal(permission(third, victim), "TARGET_IN_COMBAT");
    s.tick();
  }
  for (let i = 0; i < 3; i++) s.tick();
  assert.equal(permission(third, npc), "CAN_ATTACK", "after 12 seconds it may be attacked again");
  same(victim.getCombat().getAttacker(), pker, "and the two are still fighting");
  same(pker.getCombat().getAttacker(), victim);
});

test("Artio, Calvar'ion and Spindel keep attacking, and a third player still can't join", (t) => {
  for (const entry of singlesLairs()) {
    const area = lair(entry.key);
    const s = scene(t, COURSE, {});
    for (const who of [s.victim, s.pker, s.third, s.npc]) who.setArea(area);
    // The lair marks its own boss; the skeleton stands in for its fight.
    const boss = core.NPC.create(entry.bossIds[0], new core.Location(entry.box[0] + 15, entry.box[1] + 15, entry.plane));
    Common.FIGHTS.delete(entry.key);
    area.postEnter(boss);
    assert.equal(boss.hasFlag(CombatFactory.UNINTERRUPTED_FLAG), true, entry.key);
    core.World.unregisterNpcPosition(boss);
    s.npc.setFlag(CombatFactory.UNINTERRUPTED_FLAG);
    monsterFight(s);
    s.victim.getCombat().reset();
    s.pker.getCombat().attack(s.victim);
    s.until(() => s.victim.getCombat().getAttacker() === s.pker, 15, "the PKer hits");
    same(s.npc.getCombat().getTarget(), s.victim, "the boss keeps its target");
    const held = t.mock.method(s.victim.getCombat(), "markHeldHit");
    for (let i = 0; i < 24; i++) {
      s.tick();
      same(s.victim.getCombat().getAttacker(), s.pker, "its hits don't take the victim from the PKer");
      assert.equal(permission(s.third, s.victim), "TARGET_IN_COMBAT");
      assert.equal(permission(s.victim, s.pker), "CAN_ATTACK", "the victim may hit back");
    }
    assert.ok(held.mock.calls.filter((call) => call.arguments[0] === s.npc).length >= 3, "and it goes on attacking");
    assert.equal(s.npc.getTimers().has(TimerKey.ATTACK_IMMUNITY), false);
    t.mock.restoreAll();
  }
});

test("a player a monster is fighting may attack another, and the monster stops once they are hit back", (t) => {
  const s = monsterFight(scene(t, COURSE));
  // Here the one the monster is on starts the fight.
  const { victim: starter, third: other, npc } = s;
  other.autoRetaliateReturn = () => false;
  assert.equal(permission(starter, other), "CAN_ATTACK");
  starter.getCombat().attack(other);
  s.until(() => other.getCombat().getAttacker() === starter, 15, "the hit lands");
  same(npc.getCombat().getTarget(), starter, "the monster stays on the one who started it");
  assert.equal(permission(s.pker, other), "TARGET_IN_COMBAT", "a third player can't join");
  other.getCombat().attack(starter);
  s.until(() => npc.getTimers().has(TimerKey.SINGLES_PLUS_INTERRUPTED), 10, "hitting back interrupts it");
  same(npc.getCombat().getTarget(), null);
});

test("with a monster on them, single-way ground still refuses", (t) => {
  const { victim, pker, npc } = scene(t, SINGLE);
  pker.getCombat().setUnderAttack(npc);
  assert.equal(permission(pker, victim), "ALREADY_UNDER_ATTACK");
});

test("another player's hold on the attacker still refuses", (t) => {
  const { victim, pker, third } = scene(t, COURSE);
  pker.getCombat().setUnderAttack(third);
  assert.equal(permission(pker, victim), "ALREADY_UNDER_ATTACK");
});

test("another player's thrall holds the victim as that player would", (t) => {
  const { victim, pker, third, npc } = scene(t, COURSE);
  victim.getCombat().setUnderAttack(npc);
  npc.setOwner(third);
  assert.equal(permission(pker, victim), "TARGET_IN_COMBAT");
  npc.setOwner(victim);
  assert.equal(permission(pker, victim), "CAN_ATTACK", "their own monster doesn't");
});

test("monsters, and players attacking monsters, follow single-way rules", (t) => {
  const { victim, third, npc } = scene(t, COURSE);
  npc.getCombat().setUnderAttack(victim);
  assert.equal(permission(third, npc), "TARGET_IN_COMBAT");
  victim.getCombat().setUnderAttack(third);
  assert.equal(permission(npc, victim), "TARGET_IN_COMBAT");
});

test("the icon is sent once on entering and once on leaving, before the multi icon", (t) => {
  const player = new Player(null, new core.Location(2998, 3926, 0));
  player.setUsername("sp-walker");
  player.setRegistered(true);
  const log = [];
  const sender = player.getPacketSender();
  t.mock.method(player, "getSession", () => ({ sendClientPacket: () => true, write: () => true }));
  t.mock.method(sender, "sendMultiIcon", function (value) { log.push(`multi=${value}`); return this; });
  t.mock.method(sender, "sendVarbit", function (id, value) { if (id === SINGLES_PLUS_VARBIT) log.push(`plus=${value}`); return this; });
  t.after(() => player.setArea(null));
  const walk = (x, y) => { player.setLocation(new core.Location(x, y, 0)); AreaManager.process(player); };
  for (const y of [3926, 3927, 3928, 3929, 3931]) walk(2998, y);
  assert.deepEqual(log, ["multi=1", "plus=1", "multi=0"]);
  walk(3000, 10350); // the dungeon under the course
  assert.equal(log.length, 3);
  walk(3020, 3945);
  assert.deepEqual(log.slice(3), ["plus=0"]);
});

test("the icon goes off on the tick a player teleports out of the caves", (t) => {
  const caves = Revenants._test.createCavesArea();
  AreaManager.areas.push(caves);
  AreaManager.areaSearchIndex = null;
  const player = new Player(null, new core.Location(3210, 10145, 0));
  player.setUsername("sp-leaver");
  player.setRegistered(true);
  const log = [];
  t.mock.method(player, "getSession", () => ({ sendClientPacket: () => true, write: () => true }));
  t.mock.method(player.getPacketSender(), "sendVarbit", function (id, value) { if (id === SINGLES_PLUS_VARBIT) log.push(value); return this; });
  t.after(() => {
    player.setArea(null);
    AreaManager.areas.splice(AreaManager.areas.indexOf(caves), 1);
    AreaManager.areaSearchIndex = null;
  });
  AreaManager.process(player);
  assert.deepEqual(log, [1]);
  player.setLocation(new core.Location(3087, 3496, 0));
  AreaManager.process(player);
  assert.deepEqual(log, [1, 0]);
});

test("the course's captured edges", () => {
  const at = (x, y) => AreaManager.inSinglesPlus({ getArea: () => null, getLocation: () => new core.Location(x, y, 0) });
  for (const [x, y] of [[2990, 3953], [3007, 3937], [3009, 3957], [2998, 3930], [2994, 3966], [3005, 10364], [2994, 10344]]) {
    assert.equal(at(x, y), true, `${x},${y}`);
  }
  for (const [x, y] of [[2984, 3934], [3008, 3932], [3009, 3934], [3020, 3945], [2998, 3916]]) assert.equal(at(x, y), false, `${x},${y}`);
});
