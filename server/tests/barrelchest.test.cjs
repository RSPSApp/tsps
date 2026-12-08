// The Barrelchest (Wiki Barrelchest, The Great Brain Robbery): the anchor swing that turns prayers
// off and drains, the ground slam at a player hiding behind a pew, and none at one safespotting
// him from the monastery entrance or the aisle.
//
// The fight tests load the real monastery map, the real NPC definitions and the quest plugin
// through a real plugin API, so the combat is the one GreatBrainRobbery.Quest.js registers, and
// tick the NPC the way tests/safespot-combat.test.cjs does.
//
// Run after `yarn build`: node --test tests/barrelchest.test.cjs
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const runtime = require("../plugins/quests/QuestRuntime");
const { _test } = require("../plugins/quests/quests/Barrelchest.GreatBrainRobbery");
const core = PluginManager.getCoreApi();

const { drainedSkill, stuck, STUCK_TICKS, EARTHQUAKE_MAX_HIT, ANIMATION, DRAIN } = _test;
const BARRELCHEST = 600;
const MI_GOR = 547;
const STAGE_BOSS = 18;
/** The tile just inside the monastery's west door, the Wiki's entrance safespot. */
const ENTRANCE = { x: 3806, y: 2844 };

let api = null;
let quest = null;

before(async () => {
  await CachePipeline.initialize(require("node:path").resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3815, 2844);
  api = PluginManager.createApi("GreatBrainRobberyTest");
  require("../plugins/quests/quests/GreatBrainRobbery.Quest")(api);
  quest = runtime.getRegisteredQuests().findLast((entry) => entry.key === "great_brain_robbery");
});

function makePlayer(t, at) {
  const player = new Player(null);
  player.setUsername("barrelchest-test");
  const sender = new Proxy({}, { get: () => () => sender });
  player.getPacketSender = () => sender;
  player.getSession = () => ({ sendClientPacket: () => true, processPackets: () => {} });
  t.mock.method(player, "sendMessage", () => {});
  player.setLocation(new core.Location(at.x, at.y, 0));
  player.setRegistered(true);
  player.setNeedsPlacement(false);
  // Standing still, as a safespotter does: auto-retaliate would walk the player up to him.
  player.setAutoRetaliate(false);
  for (const skill of core.Skill.values()) {
    player.getSkillManager().setCurrentLevel(skill, 99);
    player.getSkillManager().setMaxLevel(skill, 99);
  }
  return player;
}

/**
 * The player at `playerAt` and NPC 600 with its south-west tile at `npcAt`, or, with `viaQuest`,
 * the Barrelchest the quest spawns when the player confronts Mi-Gor at stage 18.
 */
function scene(t, { playerAt, npcAt = null, viaQuest = false, random = 0 }) {
  let cycle = 1000;
  t.mock.method(core.World, "getProcessCycle", () => cycle);
  t.mock.method(Math, "random", () => random);
  const tasks = [];
  t.mock.method(core.TaskManager, "submit", (task) => { task.setRunning(true); tasks.push(task); });

  const player = makePlayer(t, playerAt);
  let npc;
  if (viaQuest) {
    quest.setStage(player, STAGE_BOSS);
    api.emitCustomEvent("npc-dialogue:action", { player, npcId: MI_GOR, stepId: "ib-nyK" });
    npc = [...core.World.getNpcs()].find((each) => each?.getId() === BARRELCHEST && each.getOwner?.() === player);
    assert.ok(npc, "confronting Mi-Gor spawns the Barrelchest");
  } else {
    npc = core.NPC.create(BARRELCHEST, new core.Location(npcAt.x, npcAt.y, 0));
  }
  npc.isRegistered = () => true;
  npc.setNeedsPlacement(false);
  npc.setHitpoints(5000);
  const animations = [];
  const perform = npc.performAnimation.bind(npc);
  npc.performAnimation = (animation) => { animations.push(animation.getId()); return perform(animation); };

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
  t.after(() => {
    if (viaQuest) PluginManager.removeNpc(npc);
    core.World.unregisterNpcPosition(npc);
    core.World.unregisterPlayerPosition(player);
  });
  const count = (id) => animations.filter((each) => each === id).length;
  return {
    player, npc, tick, animations,
    ticks: (n) => { for (let i = 0; i < n; i++) tick(); },
    slams: () => count(ANIMATION.slam),
    swings: () => count(ANIMATION.anchor),
  };
}

test("the anchor drains Defence, then Attack once Defence is down to 1", () => {
  const Skill = { DEFENCE: "defence", ATTACK: "attack" };
  assert.equal(drainedSkill(70, Skill), Skill.DEFENCE);
  assert.equal(drainedSkill(2, Skill), Skill.DEFENCE);
  assert.equal(drainedSkill(1, Skill), Skill.ATTACK);
});

test("the stall count starts again when either side steps or melee reaches", () => {
  class Tile {
    constructor(x, y) { this.x = x; this.y = y; }
    equals(other) { return other.x === this.x && other.y === this.y; }
    clone() { return new Tile(this.x, this.y); }
  }
  const at = (x, y) => ({ location: new Tile(x, y), getLocation() { return this.location; } });
  const npc = at(10, 10);
  const target = at(4, 10);
  stuck(npc, target, false, 0);
  assert.equal(stuck(npc, target, false, STUCK_TICKS - 1), false);
  npc.location = new Tile(9, 10);
  assert.equal(stuck(npc, target, false, STUCK_TICKS), false);
  target.location = new Tile(4, 11);
  assert.equal(stuck(npc, target, false, 2 * STUCK_TICKS), false);
  assert.equal(stuck(npc, target, true, 3 * STUCK_TICKS), false);
  assert.equal(stuck(npc, target, false, 3 * STUCK_TICKS + 1), false);
  assert.equal(stuck(npc, target, false, 4 * STUCK_TICKS + 1), true);
});

test("the quest's Barrelchest swings its anchor, turning prayers off and draining prayer and Defence", (t) => {
  // Beside his west side in the nave. Math.random 0: every roll is its lowest, so no damage.
  const s = scene(t, { playerAt: { x: 3813, y: 2844 }, npcAt: { x: 3814, y: 2843 } });
  core.PrayerHandler.activatePrayerPrayerId(s.player, core.PrayerHandler.PROTECT_FROM_MELEE);
  assert.equal(core.PrayerHandler.isActivated(s.player, core.PrayerHandler.PROTECT_FROM_MELEE), true);
  s.npc.getCombat().attack(s.player);
  for (let i = 0; i < 10 && s.player.getSkillManager().getCurrentLevel(core.Skill.DEFENCE) === 99; i++) s.tick();
  assert.ok(s.swings() >= 1, "the anchor animation (5894), not the definition's");
  assert.equal(s.slams(), 0, "no slam in melee reach");
  assert.equal(s.player.getPrayerActive().some(Boolean), false, "every prayer off");
  const skills = s.player.getSkillManager();
  assert.equal(skills.getCurrentLevel(core.Skill.PRAYER), 99 - DRAIN.prayer);
  assert.equal(skills.getCurrentLevel(core.Skill.DEFENCE), 99 - DRAIN.stat);
  assert.equal(skills.getCurrentLevel(core.Skill.ATTACK), 99);
});

test("at Defence 1 the anchor drains Attack instead", (t) => {
  const s = scene(t, { playerAt: { x: 3813, y: 2844 }, npcAt: { x: 3814, y: 2843 } });
  const skills = s.player.getSkillManager();
  skills.setCurrentLevel(core.Skill.DEFENCE, 1);
  s.npc.getCombat().attack(s.player);
  for (let i = 0; i < 10 && skills.getCurrentLevel(core.Skill.ATTACK) === 99; i++) s.tick();
  assert.equal(skills.getCurrentLevel(core.Skill.ATTACK), 99 - DRAIN.stat);
  assert.equal(skills.getCurrentLevel(core.Skill.DEFENCE), 1);
});

test("a player hiding behind a pew is slammed for up to 25 through Protect from Missiles", (t) => {
  // The quest page: "DO NOT hide behind a pew ... or he will strike the ground with his anchor,
  // dealing up to 25 typeless Ranged damage". The pew (3813, 2846) is between them.
  const s = scene(t, { playerAt: { x: 3811, y: 2846 }, npcAt: { x: 3814, y: 2845 }, random: 0.999 });
  core.PrayerHandler.activatePrayerPrayerId(s.player, core.PrayerHandler.PROTECT_FROM_MISSILES);
  s.npc.getCombat().attack(s.player);
  for (let i = 0; i < 20 && s.player.getHitpoints() === 99; i++) s.tick();
  assert.equal(s.slams(), 1, "one slam (5895)");
  assert.equal(s.swings(), 0);
  assert.equal(s.player.getHitpoints(), 99 - EARTHQUAKE_MAX_HIT, "25, unblocked by the protection prayer");
  assert.equal(core.PrayerHandler.isActivated(s.player, core.PrayerHandler.PROTECT_FROM_MISSILES), true,
    "the slam leaves prayers on");
});

for (const npcAt of [{ x: 3814, y: 2841 }, { x: 3814, y: 2843 }, { x: 3814, y: 2844 }, { x: 3814, y: 2845 }]) {
  test(`a player standing still at the entrance is never slammed (Barrelchest from ${npcAt.x}, ${npcAt.y})`, (t) => {
    // Wiki Barrelchest: "it will not use its ranged attack if the player is safespotting
    // Barrelchest"; the quest page: "he will immediately be caught if you stay where you are at the entrance".
    const s = scene(t, { playerAt: ENTRANCE, npcAt });
    s.npc.getCombat().attack(s.player);
    s.ticks(45);
    assert.equal(s.slams(), 0);
    assert.equal(s.swings(), 0);
    assert.equal(s.player.getHitpoints(), 99);
    assert.deepEqual([s.player.getLocation().getX(), s.player.getLocation().getY()], [ENTRANCE.x, ENTRANCE.y]);
  });
}

test("a player in the aisle between the pews is not slammed", (t) => {
  const s = scene(t, { playerAt: { x: 3811, y: 2844 }, npcAt: { x: 3814, y: 2844 } });
  s.npc.getCombat().attack(s.player);
  s.ticks(45);
  assert.equal(s.slams(), 0);
  assert.equal(s.player.getHitpoints(), 99);
});

test("confronting Mi-Gor puts the Barrelchest on the nave floor, where he walks in and swings", (t) => {
  // The Wiki fights him in the monastery itself ("When you enter the monastery, only Mi-Gor will
  // be there"); the study's bookcases at (3820, 2843-2845) held him in place.
  const s = scene(t, { playerAt: { x: 3809, y: 2844 }, viaQuest: true });
  const at = s.npc.getLocation().clone();
  for (let x = at.getX(); x < at.getX() + 3; x++) {
    for (let y = at.getY(); y < at.getY() + 3; y++) {
      assert.equal(core.RegionManager.blocked(new core.Location(x, y, 0), null), false, `(${x}, ${y}) is open floor`);
    }
  }
  s.npc.getCombat().attack(s.player);
  s.ticks(15);
  assert.equal(s.npc.getLocation().equals(at), false, "he moved");
  assert.ok(s.swings() >= 1, "he reached the player and swung");
});

test("from the quest spawn, a player who walks back to the entrance catches him on the first pew's corner", (t) => {
  // The quest page: "catch him on the corner of the first pew by taking a few steps back".
  const s = scene(t, { playerAt: ENTRANCE, viaQuest: true });
  s.npc.getCombat().attack(s.player);
  s.ticks(45);
  assert.equal(s.npc.getLocation().getX(), 3810, "held by the first pew (x 3809)");
  assert.equal(s.slams(), 0);
  assert.equal(s.swings(), 0);
  assert.equal(s.player.getHitpoints(), 99);
});

test("from the quest spawn, a player tucked behind the first pew is slammed", (t) => {
  // West of the pew at (3809, 2846), with him caught east of it: hiding, not safespotting.
  const s = scene(t, { playerAt: { x: 3808, y: 2846 }, viaQuest: true });
  s.npc.getCombat().attack(s.player);
  s.ticks(45);
  assert.ok(s.slams() >= 1);
  assert.equal(s.swings(), 0);
});
