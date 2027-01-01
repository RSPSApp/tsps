// Run after `yarn build`: node --test tests/agility-obstacle-interrupt.test.cjs
// Issue 7939: the obstacle runner kept moving a player whom something else had moved mid-obstacle
// (an admin teleport, the end of a Castle Wars match), walking them back towards the obstacle
// through walls, and its release cleared a movement hold that newer content had set.
require("./helpers/isolated-plugin-runtime.cjs")("agility-obstacle-interrupt");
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

function startPipe(t, privateStart = false) {
  withCycle(t);
  const player = actor(t, 2886, 9799);
  if (privateStart) player.setArea(new core.PrivateArea([]));
  const object = new core.GameObject(16509, new core.Location(2887, 9799, 0), 10, 0, null);
  const xp = () => player.getSkillManager().getExperience(core.Skill.AGILITY);
  const before = xp();
  PM.emitObjectInteraction({
    player, object, objectId: object.getId(), clickType: 1, location: { x: 2887, y: 9799, z: 0 }, handled: false,
  });
  const task = player.getAttribute("agility.obstacle");
  assert.ok(task);
  tick();
  t.after(() => { task.stop(); tick(); });
  return { player, task, earned: () => xp() - before };
}

for (const reason of ["dying", "teleport", "force", "finished force", "relocation"]) {
  test(`short crossing: pipe interrupted by ${reason} keeps the new owner and pays nothing`, (t) => {
    const { player, task, earned } = startPipe(t);
    const queue = player.getMovementQueue();
    const sender = player.getPacketSender();
    const other = new core.ForceMovement(player.getLocation(), new core.Location(0, 1), 0, 30, 0, -1);
    if (reason === "dying") t.mock.method(player, "isDyingReturn", () => true);
    if (reason === "teleport") t.mock.method(player, "isTeleportingReturn", () => true);
    if (reason === "force" || reason === "finished force") player.setForceMovement(other);
    if (reason === "finished force") player.setForceMovement(null);
    if (reason === "relocation") player.setLocation(new core.Location(3200, 3201, 0));
    for (let i = 0; i < 11; i++) tick();
    assert.equal(earned(), 0);
    assert.equal(busy(player), false);
    assert.equal(queue.isMovementBlocked(), false);
    assert.equal(player.getCombat().isAnimationStalled(), false);
    assert.equal(sender.getVarbit(12393), 0);
    if (reason === "force") assert.equal(player.getForceMovement() === other, true);
    else assert.equal(player.getForceMovement() ?? null, null);
    if (reason === "relocation") assert.deepEqual(tileOf(player), [3200, 3201, 0]);
    player.setForceMovement(null);
  });
}

for (const how of ["still waiting to leave the world", "swept by the logout"]) {
  test(`short crossing: a player ${how} lands on the far side and is paid once`, (t) => {
    const { player, task, earned } = startPipe(t);
    if (how === "still waiting to leave the world") t.mock.method(player, "isLeavingWorld", () => true);
    else {
      t.mock.method(player, "isLoggingOut", () => true);
      task.stop();
    }
    for (let i = 0; i < 11; i++) tick();
    assert.deepEqual(tileOf(player), [2892, 9799, 0]);
    assert.equal(earned(), 10);
    assert.equal(busy(player), false);
    assert.equal(player.getMovementQueue().isMovementBlocked(), false);
    assert.equal(player.getCombat().isAnimationStalled(), false);
  });
}

test("short crossing: a hold set inside the pipe does not end the crossing, and is left alone", (t) => {
  const { player, earned } = startPipe(t);
  player.getMovementQueue().setBlockMovement(true);
  for (let i = 0; i < 11; i++) tick();
  assert.deepEqual(tileOf(player), [2892, 9799, 0]);
  assert.equal(earned(), 10);
  assert.equal(busy(player), false);
  assert.equal(player.getMovementQueue().isMovementBlocked(), true);
  player.getMovementQueue().setBlockMovement(false);
});

test("short crossing: a window that sets busy inside the pipe leaves the crossing to finish, and keeps its busy", (t) => {
  const { player, earned } = startPipe(t);
  const sender = player.getPacketSender();
  tick(); // the crossing's own busy is on
  sender.setBusyModal(true);
  for (let i = 0; i < 11; i++) tick();
  assert.deepEqual(tileOf(player), [2892, 9799, 0]);
  assert.equal(earned(), 10);
  assert.equal(busy(player), false);
  assert.equal(player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(player.getCombat().isAnimationStalled(), false);
  assert.equal(sender.getVarbit(12393), 1, "the window is still open");
  sender.setBusyModal(false);
  assert.equal(sender.getVarbit(12393), 0);
});

test("short crossing: stale stop and fast-forward cannot release a replacement run", (t) => {
  const { player, task, earned } = startPipe(t);
  const next = ObstacleRunner.run({ player }, [
    { fade: "out" }, { move: [2890, 9799], anim: 839, ticks: 6 },
  ], { render: 844, agility: true, busyVarbit: true });
  t.after(() => next.stop());
  const force = player.getForceMovement();
  const sender = player.getPacketSender();
  const mount = sender.getSubInterfaceAt((161 << 16) | 1);
  const animation = player.getAnimationGeneration();
  task.fastForward();
  task.stop();
  tick();
  assert.equal(player.getAttribute("agility.obstacle") === next, true);
  assert.equal(player.getMovementQueue().isMovementBlocked(), true);
  assert.equal(player.getCombat().isAnimationStalled(), true);
  assert.equal(player.getForceMovement() === force, true);
  assert.equal(sender.getSubInterfaceAt((161 << 16) | 1), mount);
  assert.equal(player.getAnimationGeneration(), animation);
  assert.equal(player.getSkillAnimation(), 844);
  assert.equal(sender.getVarbit(12393), 1);
  assert.equal(earned(), 0);
  next.stop();
  tick();
});

test("short crossing: a replacement pose and render survive cancellation", (t) => {
  const { player, task, earned } = startPipe(t);
  player.setSkillAnimation(844);
  const previous = player.getAnimationGeneration();
  player.performAnimation(new core.Animation(839), true);
  assert.ok(player.getAnimationGeneration() > previous);
  const generation = player.getAnimationGeneration();
  task.stop();
  assert.equal(player.getSkillAnimation(), 844);
  assert.equal(player.getAnimationGeneration(), generation);
  assert.equal(earned(), 0);
  assert.deepEqual(tileOf(player), [2886, 9799, 0]);
});

test("short crossing: shutdown fast-forward after a new hold settles the crossing and leaves that hold", (t) => {
  const { player, earned } = startPipe(t);
  const queue = player.getMovementQueue();
  queue.setBlockMovement(true);
  ObstacleRunner.completeNow(player);
  assert.equal(earned(), 10);
  assert.equal(queue.isMovementBlocked(), true);
  assert.equal(busy(player), false);
  assert.equal(player.getCombat().isAnimationStalled(), false);
  assert.deepEqual(tileOf(player), [2892, 9799, 0]);
  queue.setBlockMovement(false);
});

test("short crossing: a foreign busy marker survives the old task's next tick", (t) => {
  const { player, earned } = startPipe(t);
  const marker = {};
  player.setAttribute("agility.obstacle", marker);
  tick();
  assert.equal(player.getAttribute("agility.obstacle") === marker, true);
  assert.equal(player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(player.getCombat().isAnimationStalled(), false);
  assert.equal(player.getForceMovement() ?? null, null);
  assert.equal(earned(), 0);
  player.setAttribute("agility.obstacle", null);
});

for (const change of ["removing", "logging out"]) {
  for (const action of ["ticks", "completeNow", "stop"]) {
    test(`short crossing: ${change} before ${action} still crosses and pays once`, (t) => {
      const { player, task, earned } = startPipe(t);
      tick();
      // The world takes them out inside `onLogout`, so a sweep's stop comes with both.
      if (change === "removing") player.setRemovingNow();
      if (change === "logging out" || action === "stop") t.mock.method(player, "isLoggingOut", () => true);
      if (action === "completeNow") ObstacleRunner.completeNow(player);
      if (action === "stop") task.stop();
      for (let i = 0; i < 10; i++) tick();
      assert.deepEqual([tileOf(player), earned(), busy(player)], [[2892, 9799, 0], 10, false]);
    });
  }
}

for (const change of ["unregistered", "enter instance", "leave instance"]) {
  for (const action of ["ticks", "completeNow", "stop"]) {
    test(`short crossing: ${change} before ${action} prevents movement and payment`, (t) => {
      const { player, task, earned } = startPipe(t, change === "leave instance");
      tick();
      const serial = player.getTeleportSerial();
      const move = t.mock.method(player, "moveTo");
      const tile = tileOf(player);
      if (change === "unregistered") player.setRegistered(false);
      if (change === "enter instance") player.setArea(new core.PrivateArea([]));
      if (change === "leave instance") player.setArea(null);
      try {
        if (action === "completeNow") ObstacleRunner.completeNow(player);
        if (action === "stop") task.stop();
        for (let i = 0; i < 10; i++) tick();
        assert.deepEqual([tileOf(player), earned(), move.mock.callCount(), player.getTeleportSerial(), busy(player)],
          [tile, 0, 0, serial, false]);
      } finally {
        player.setRegistered(true);
        player.setArea(null);
      }
    });
  }
}
