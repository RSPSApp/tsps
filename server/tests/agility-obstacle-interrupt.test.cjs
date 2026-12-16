// Run after `yarn build`: node --test tests/agility-obstacle-interrupt.test.cjs
// Issue 7939: the obstacle runner kept moving a player whom something else had moved mid-obstacle
// (an admin teleport, the end of a Castle Wars match), walking them back towards the obstacle
// through walls, and its release cleared a movement hold that newer content had set.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { TaskManager } = require("../dist/game/task/TaskManager");
const { World } = require("../dist/game/World");
const { ObjectIds } = require("../dist/util/IdEnums");

let core;
let ObstacleRunner;
let nextIndex = 1950;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
  ObstacleRunner = require("../plugins/skills/agility/ObstacleRunner.Agility");
});
after(() => PM.emitServerShutdown({}));

const channel = () => ({ kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} });

function actor(t, x, y) {
  const player = new Player(new PlayerSession(channel()));
  player.setIndex(nextIndex++);
  player.setUsername(`interrupt${nextIndex}`);
  player.setRegistered(true);
  player.setLocation(new core.Location(x, y, 0));
  player.getSkillManager().setMaxLevel(core.Skill.AGILITY, 99).setCurrentLevel(core.Skill.AGILITY, 99);
  t.after(() => { PM.emitPlayerLogout({ player, username: player.getUsername() }); player.setRegistered(false); });
  return player;
}

function tick() {
  World.processCycle++;
  TaskManager.process();
}

const tileOf = (player) => [player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()];
const busy = (player) => player.getAttribute("agility.obstacle") != null;

/** Starts the Wilderness log balance from its start tile, as the object click would. */
function walkOnLog(player) {
  const log = new core.GameObject(ObjectIds.LOG_BALANCE_23, new core.Location(3001, 3945, 0), 10, 0, null);
  const handled = PM.emitObjectInteraction({
    player, object: log, objectId: log.getId(), clickType: 1, location: { x: 3001, y: 3945, z: 0 }, handled: false,
  });
  assert.equal(handled, true, "the Agility plugin takes the log");
  assert.equal(busy(player), true, "the crossing has started");
}

function withCycle(t) {
  const previousCycle = World.processCycle;
  t.after(() => { World.processCycle = previousCycle; });
  t.mock.method(Math, "random", () => 0); // a success
}

test("a teleport by something else mid-obstacle ends the run where it put the player (#7939)", (t) => {
  withCycle(t);
  const player = actor(t, 3002, 3945);
  const xp = player.getSkillManager().getExperience(core.Skill.AGILITY);
  walkOnLog(player);
  tick();
  tick();
  assert.notDeepEqual(tileOf(player), [3002, 3945, 0], "part-way along the log");
  // `::tele 3222 3218`, as the admin command does it.
  player.moveTo(new core.Location(3222, 3218, 0));
  for (let i = 0; i < 20; i++) tick();
  assert.deepEqual(tileOf(player), [3222, 3218, 0], "left where the teleport put them, not walked back towards the log");
  assert.equal(busy(player), false, "the run is over");
  assert.equal(player.getMovementQueue().isMovementBlocked(), false, "and lets go of movement");
  assert.equal(player.getCombat().isAnimationStalled(), false, "and of the stall");
  assert.equal(player.getSkillManager().getExperience(core.Skill.AGILITY), xp, "an interrupted crossing pays no XP");
});

test("a movement hold set by newer content outlives the interrupted run (#7939)", (t) => {
  withCycle(t);
  const player = actor(t, 3002, 3945);
  walkOnLog(player);
  tick();
  // Content that moves the player and holds them there (a cutscene, a minigame's lobby).
  player.moveTo(new core.Location(3222, 3218, 0));
  player.getMovementQueue().setBlockMovement(true);
  for (let i = 0; i < 20; i++) tick();
  assert.equal(busy(player), false, "the run is over");
  assert.equal(player.getMovementQueue().isMovementBlocked(), true, "the newer hold is left alone");
});

test("the runner's own teleports and `run` steps' moves do not end it", (t) => {
  withCycle(t);
  const player = actor(t, 3200, 3200);
  let outcome = null;
  ObstacleRunner.run({ player }, [
    { tele: [3201, 3200] },
    { wait: 1 },
    { run: () => player.moveTo(new core.Location(3202, 3200, 0)) },
    { wait: 1 },
    { walk: [[3204, 3200]] },
    { tele: [3205, 3200, 1] },
  ], { onFinish: (completed) => { outcome = completed; } });
  for (let i = 0; i < 10 && busy(player); i++) tick();
  assert.equal(outcome, true, "the run completes");
  assert.deepEqual(tileOf(player), [3205, 3200, 1], "on its last tile");
  assert.equal(player.getMovementQueue().isMovementBlocked(), false, "and free");
});

test("a teleport on the cycle right after the click, before the run's next tick, ends it too (#7939)", (t) => {
  withCycle(t);
  const player = actor(t, 3002, 3945);
  walkOnLog(player);
  // The end of a Castle Wars match, whose task runs ahead of the runner, sends everyone to the lobby.
  player.moveTo(new core.Location(3222, 3218, 0));
  for (let i = 0; i < 20; i++) tick();
  assert.deepEqual(tileOf(player), [3222, 3218, 0], "left where the teleport put them");
  assert.equal(busy(player), false, "the run is over");
  assert.equal(player.getMovementQueue().isMovementBlocked(), false, "and lets go of movement");
});

test("a logout after a teleport mid-obstacle keeps the player where it put them, with no XP (#7939)", (t) => {
  withCycle(t);
  const player = actor(t, 3002, 3945);
  const xp = player.getSkillManager().getExperience(core.Skill.AGILITY);
  walkOnLog(player);
  tick();
  tick();
  player.moveTo(new core.Location(3222, 3218, 0));
  // Logging out before the runner's next tick lands a crossing on its far end, but not this one.
  t.mock.method(player, "isLoggingOut", () => true);
  PM.emitPlayerLogout({ player, username: player.getUsername() });
  assert.deepEqual(tileOf(player), [3222, 3218, 0], "saved where the teleport put them, not across the log");
  assert.equal(busy(player), false, "the run is over");
  assert.equal(player.getSkillManager().getExperience(core.Skill.AGILITY), xp, "and the crossing pays no XP");
});

test("a run left alone still releases its own hold", (t) => {
  withCycle(t);
  const player = actor(t, 3002, 3945);
  walkOnLog(player);
  for (let i = 0; i < 20 && busy(player); i++) tick();
  assert.equal(busy(player), false);
  assert.deepEqual(tileOf(player), [2994, 3945, 0], "landed across the log");
  assert.equal(player.getMovementQueue().isMovementBlocked(), false, "free once landed");
});
