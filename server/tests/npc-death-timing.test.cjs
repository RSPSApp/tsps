// Run after `yarn build`: node --test tests/npc-death-timing.test.cjs
// How long a dead NPC stays before its drops and removal (docs/npc-death-timing.md, issue #5507).
// rsprox captures: the killing hit on T, the death animation on T+1, drops and removal on T+1+n,
// with n per NPC (cow 4, man 2, moss giant 6). An NPC that stepped on T or T-1 waits until it has gone
// 3 ticks without a step: its animation on T+3 or T+2, its removal n ticks after that.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { NpcDefinition } = require("../dist/game/definition/NpcDefinition");
const { NPC } = require("../dist/game/entity/impl/npc/NPC");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { Location } = require("../dist/game/model/Location");
const { World } = require("../dist/game/World");
const { TaskManager } = require("../dist/game/task/TaskManager");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { RegionManager } = require("../dist/game/collision/RegionManager");
const { ObjectDefinition } = require("../dist/game/definition/ObjectDefinition");
const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
const { CombatMethod } = require("../dist/game/content/combat/method/CombatMethod");
const { CombatType } = require("../dist/game/content/combat/CombatType");
const { PendingHit } = require("../dist/game/content/combat/hit/PendingHit");

const CAPTURED = require("../data/definitions/npc-captured-death-ticks.json").npcs;
const COMBAT_DEFS = require("../data/definitions/npc-combat-defs.json").npcs;

const COW = 2790;
const MAN = 3106;
const MOSS_GIANT = 2090;
const VORKATH = 8061;
const DAGANNOTH_KINGS = [2265, 2266, 2267];
/** Uncaptured; shares the wolves' dog_update_wolf_death (6558), which every captured wolf waits 5 ticks on. */
const WHITE_WOLF = 107;
const WOLF_DEATH = 6558;
/** giant_update_basic_death: War Guild cyclopes wait 2 ticks on it, other giants 4. */
const GIANT_BASIC_DEATH = 4653;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  ObjectDefinition.init();
  RegionManager.init();
  RegionManager.loadMapFiles(3214, 3219);
});

test("captured NPCs wait their own captured ticks", () => {
  assert.equal(NpcDefinition.forId(COW).getDeathTicks(), 4);
  assert.equal(NpcDefinition.forId(MAN).getDeathTicks(), 2);
  assert.equal(NpcDefinition.forId(MOSS_GIANT).getDeathTicks(), 6);
  assert.deepEqual(
    [CAPTURED[COW].ticks, CAPTURED[MAN].ticks, CAPTURED[MOSS_GIANT].ticks],
    [4, 2, 6],
    "the captured file is where they come from",
  );
});

test("a hand-set deathTicks wins over the captures", () => {
  assert.equal(COMBAT_DEFS[VORKATH].deathTicks, 6);
  assert.equal(NpcDefinition.forId(VORKATH).getDeathTicks(), 6);
  for (const id of DAGANNOTH_KINGS) {
    assert.equal(CAPTURED[id].ticks, 2, `captured king ${id}`);
    assert.equal(NpcDefinition.forId(id).getDeathTicks(), 2, `king ${id}`);
  }
});

test("an uncaptured NPC takes the ticks every captured NPC with its death animation shares", () => {
  assert.equal(CAPTURED[WHITE_WOLF], undefined, "the white wolf has no capture of its own");
  const wolves = Object.values(CAPTURED).filter((row) => row.seq === WOLF_DEATH);
  assert.ok(wolves.length >= 2);
  assert.ok(wolves.every((row) => row.ticks === 5));
  assert.equal(NpcDefinition.forId(WHITE_WOLF).getDeathAnim(), WOLF_DEATH);
  assert.equal(NpcDefinition.forId(WHITE_WOLF).getDeathTicks(), 5);
});

test("a death animation captured NPCs disagree on lends nothing", () => {
  const timings = new Set(Object.values(CAPTURED).filter((row) => row.seq === GIANT_BASIC_DEATH).map((row) => row.ticks));
  assert.deepEqual([...timings].sort(), [2, 4]);
  const uncaptured = [...NpcDefinition.definitions].filter(
    ([id, definition]) => !CAPTURED[id] && !COMBAT_DEFS[id]?.deathTicks && definition.getDeathAnim() === GIANT_BASIC_DEATH,
  );
  assert.ok(uncaptured.length > 0, "an uncaptured NPC plays giant_update_basic_death");
  for (const [id, definition] of uncaptured) assert.equal(definition.getDeathTicks(), 2, `npc ${id}`);
});

test("a cow killed on tick T animates on T+1 and drops and leaves on T+5", (t) => {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(9800);
  player.setUsername("cowkiller");
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new Location(3202, 3287, 0));
  t.after(() => player.setRegistered(false));

  const cow = new NPC(COW, new Location(3202, 3288, 0));
  cow.getCombat().addDamage(player, 8);
  const deaths = [];
  t.mock.method(PluginManager, "emitNpcDeath", (event) => deaths.push(event));
  const removals = World.getRemoveNPCQueue();
  const queued = removals.length;
  t.after(() => removals.splice(queued));

  // Tick T: the killing blow.
  cow.appendDeath();
  const seen = [];
  for (let tick = 1; tick <= 6; tick++) {
    TaskManager.process();
    seen.push({
      tick,
      animation: cow.getAnimation()?.getId() ?? null,
      dropped: deaths.length,
      removed: removals.includes(cow),
    });
  }
  const animatedOn = seen.find((s) => s.animation === NpcDefinition.forId(COW).getDeathAnim())?.tick;
  const droppedOn = seen.find((s) => s.dropped > 0)?.tick;
  const removedOn = seen.find((s) => s.removed)?.tick;
  assert.equal(animatedOn, 1, "death animation the tick after the hit");
  assert.equal(droppedOn, 5, "drops 4 ticks after the animation");
  assert.equal(removedOn, 5, "removed with the drops");
  assert.equal(deaths[0].killer, player);
});

/**
 * A man at 3214,3219 (Lumbridge) shot dead on tick T by a player at `at` who runs east a tile a tick when `runs`.
 * The man walks east for `steps` steps from tick T-2, or `attacks` the player. World ticks in their order: tasks,
 * then the NPC's turn, whose hit queue lands the killing hit before he moves.
 */
function shootMan({ steps = 0, attacks = false, at = [3214, 3226], runs = false }) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(9801);
  player.setUsername("manshooter");
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new Location(at[0], at[1], 0));
  const man = new NPC(MAN, new Location(3214, 3219, 0));
  man.setRegistered(true);
  const removals = World.getRemoveNPCQueue();
  const queued = removals.length;
  for (let x = 3215; x < 3215 + steps; x++) man.getMovementQueue().addSteps(new Location(x, 3219, 0));
  if (attacks) man.getCombat().attack(player);
  const ranged = new (class extends CombatMethod { type() { return CombatType.RANGED; } hits() { return []; } })();
  const deathAnim = NpcDefinition.forId(MAN).getDeathAnim();
  let diedOn = null;
  let animatedOn = null;
  let removedOn = null;
  for (let tick = -2; tick <= 8; tick++) {
    World.processCycle = (World.processCycle + 1) & 0x7fffffff;
    if (tick === -2) {
      CombatFactory.addPendingHit(new PendingHit(player, man, ranged, { delay: 1, damage: man.getHitpoints(), rollAccuracy: false }));
    }
    if (runs) player.setLocation(player.getLocation().transform(1, 0));
    TaskManager.process();
    if (!removals.includes(man)) man.process();
    if (diedOn === null && man.getHitpoints() <= 0) diedOn = tick;
    if (animatedOn === null && man.getAnimation()?.getId() === deathAnim) animatedOn = tick;
    if (removedOn === null && removals.includes(man)) removedOn = tick;
  }
  // Gone before the next case, whose man would find this one in his way.
  removals.splice(queued);
  World.unregisterNpcPosition(man);
  man.setRegistered(false);
  TaskManager.cancelTasks(player);
  World.unregisterPlayerPosition(player);
  player.setRegistered(false);
  return { diedOn, animatedOn, removedOn, x: man.getLocation().getX() };
}

test("a man killed while moving waits until he has gone 3 ticks without a step", () => {
  // Live (rsprox, 511 deaths): the death animation on the later of T+1 and 3 ticks after the last step, which
  // can be on T itself: the killing hit stops neither a walk nor a chase on the tick it lands.
  // Wiki (Fight Caves Speed-Runner): "Mobs die 2 ticks slower if they are moving".
  const cases = [
    { name: "walking", steps: 10, walked: 3, animatedOn: 3 },
    { name: "last step on T-1", steps: 2, walked: 2, animatedOn: 2 },
    { name: "last step on T-2", steps: 1, walked: 1, animatedOn: 1 },
    { name: "standing", steps: 0, walked: 0, animatedOn: 1 },
    { name: "chasing", attacks: true, at: [3216, 3219], runs: true, walked: 3, animatedOn: 3 },
    { name: "fighting beside the player", attacks: true, at: [3215, 3219], walked: 0, animatedOn: 1 },
  ];
  for (const { name, walked, animatedOn, ...how } of cases) {
    const seen = shootMan(how);
    assert.equal(seen.diedOn, 0, `${name}: control, the shot kills him on T`);
    assert.equal(seen.x, 3214 + walked, `${name}: ${walked} steps taken, none after T`);
    assert.equal(seen.animatedOn, animatedOn, `${name}: death animation`);
    assert.equal(seen.removedOn, animatedOn + 2, `${name}: removed 2 ticks after the animation`);
  }
});

test("a plugin that plays the death itself keeps the animation on T+1, walking or not", () => {
  // onNpcBeforeDeath's animateAtOnce, as the Alchemical Hydra sets: its own death sequence starts on T.
  const hooks = PluginManager.npcBeforeDeathHooks;
  const hook = { pluginName: "test", profileName: "test", handlerName: "atOnce", handler: (event) => { event.animateAtOnce = true; } };
  hooks.push(hook);
  try {
    const seen = shootMan({ steps: 10 });
    assert.equal(seen.diedOn, 0, "control, the shot kills him on T");
    assert.equal(seen.x, 3217, "3 steps, the last on T");
    assert.equal(seen.animatedOn, 1, "death animation on T+1");
    assert.equal(seen.removedOn, 3, "removed 2 ticks after it");
  } finally {
    hooks.splice(hooks.indexOf(hook), 1);
  }
});
