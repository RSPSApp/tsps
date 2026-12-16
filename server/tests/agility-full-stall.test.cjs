// Run after `yarn build`: node --test tests/agility-full-stall.test.cjs
// Issue 6237: an agility obstacle is a full stall (Wiki: Animation stall, "most agility actions,
// such as the log balance in the Wilderness agility course"). The player can't act until they land:
// clicks made meanwhile are dropped (rsprox 241/1001438 ticks 19815-19828: the next tightrope,
// clicked during the first, needs a fresh click after the landing) and the hits coming in are
// queued until then.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { TaskManager } = require("../dist/game/task/TaskManager");
const { World } = require("../dist/game/World");
const { ObjectIds } = require("../dist/util/IdEnums");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");

let core;
let nextIndex = 1900;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const channel = () => ({ kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} });

function actor(t, x, y) {
  const player = new Player(new PlayerSession(channel()));
  player.setIndex(nextIndex++);
  player.setUsername(`stall${nextIndex}`);
  player.setRegistered(true);
  player.setLocation(new core.Location(x, y, 0));
  player.getSkillManager().setMaxLevel(core.Skill.AGILITY, 99).setCurrentLevel(core.Skill.AGILITY, 99);
  t.after(() => { PM.emitPlayerLogout({ player, username: player.getUsername() }); player.setRegistered(false); });
  return player;
}

/** One game tick: the cycle moves on, the obstacle task runs, then the player's hits come due. */
function tick(player) {
  World.processCycle++;
  TaskManager.process();
  player.getCombat().getHitQueue().process(World.getProcessCycle());
}

/** Clicks the Wilderness log balance from its start tile, as the object packet would. */
function walkOnLog(player) {
  const log = new core.GameObject(ObjectIds.LOG_BALANCE_23, new core.Location(3001, 3945, 0), 10, 0, null);
  const handled = PM.emitObjectInteraction({
    player, object: log, objectId: log.getId(), clickType: 1, location: { x: 3001, y: 3945, z: 0 }, handled: false,
  });
  assert.equal(handled, true, "the Agility plugin takes the log");
  assert.notEqual(player.getAttribute("agility.obstacle"), null, "the crossing has started");
}

test("crossing the Wilderness log drops clicks: an Attack or a walk made on it never runs (#6237)", async (t) => {
  const previousCycle = World.processCycle;
  t.after(() => { World.processCycle = previousCycle; });
  const random = Math.random;
  t.after(() => { Math.random = random; });
  Math.random = () => 0; // a success
  const player = actor(t, 3002, 3945);
  const target = actor(t, 2996, 3946);
  // The Attack click names the target by its world index.
  t.mock.method(World.getPlayers(), "get", (index) => (index === target.getIndex() ? target : undefined));
  const attacks = [];
  t.mock.method(player.getCombat(), "attack", (other) => attacks.push(other));
  const walks = [];
  t.mock.method(player.getMovementQueue(), "requestWalk", (destination) => walks.push([destination.getX(), destination.getY()]));
  const connection = new ClientConnection(channel());
  connection.player = player;
  async function send(packets) {
    connection.inject(packets);
    await connection.idle();
    connection.processTurnPackets();
  }

  walkOnLog(player);
  tick(player);
  tick(player);
  assert.equal(player.getCombat().isAnimationStalled(), true, "the crossing is a full stall");
  await send([{ type: "player_option", index: target.getIndex(), option: 1 }]);
  tick(player);
  await send([{ type: "move", worldX: 2994, worldY: 3950, modifierFlags: 0, run: false }]);
  assert.deepEqual(attacks, [], "no attack starts on the log");
  for (let ticks = 0; player.getAttribute("agility.obstacle") != null; ticks++) {
    assert.ok(ticks < 20, "the crossing ends");
    tick(player);
    connection.processTurnPackets();
  }
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [2994, 3945], "landed across the log");
  assert.equal(player.getCombat().isAnimationStalled(), false, "free once landed");
  for (let i = 0; i < 3; i++) { tick(player); connection.processTurnPackets(); }
  assert.deepEqual(attacks, [], "the Attack clicked on the log is dropped, not run after the landing");
  assert.deepEqual(walks, [], "and so is the walk");
  await send([{ type: "player_option", index: target.getIndex(), option: 1 }]);
  assert.deepEqual(attacks, [target], "a fresh click once across attacks");
});

test("hits coming in during the crossing are queued until the player lands; the obstacle's own fall still hurts", (t) => {
  const previousCycle = World.processCycle;
  t.after(() => { World.processCycle = previousCycle; });
  const random = Math.random;
  t.after(() => { Math.random = random; });
  Math.random = () => 0;
  const player = actor(t, 3002, 3945);
  const attacker = actor(t, 3003, 3945);
  const hitpoints = player.getHitpoints();

  walkOnLog(player);
  tick(player);
  player.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(7, core.HitMask.RED).setSource(attacker)]);
  tick(player);
  assert.equal(player.getHitpoints(), hitpoints, "the hit waits while crossing");
  for (let ticks = 0; player.getAttribute("agility.obstacle") != null; ticks++) {
    assert.ok(ticks < 20, "the crossing ends");
    tick(player);
    if (player.getAttribute("agility.obstacle") != null) assert.equal(player.getHitpoints(), hitpoints, "still held");
  }
  tick(player);
  assert.equal(player.getHitpoints(), hitpoints - 7, "the queued hit lands once across");

  // A failed attempt: the spikes' damage (no source) lands, and the stall ends with the fall.
  Math.random = () => 0.999;
  player.setLocation(new core.Location(3002, 3945, 0));
  const before = player.getHitpoints();
  walkOnLog(player);
  for (let ticks = 0; player.getAttribute("agility.obstacle") != null; ticks++) {
    assert.ok(ticks < 30, "the fall ends");
    tick(player);
  }
  tick(player);
  assert.ok(player.getHitpoints() < before, "the fall hurts");
  assert.equal(player.getCombat().isAnimationStalled(), false, "the stall ends with the fall");
});

test("an attack's hit held by the crossing still keeps the crosser from logging out, and lands after", (t) => {
  const { PendingHit } = require("../dist/game/content/combat/hit/PendingHit");
  const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
  const previousCycle = World.processCycle;
  t.after(() => { World.processCycle = previousCycle; });
  const random = Math.random;
  t.after(() => { Math.random = random; });
  Math.random = () => 0;
  const player = actor(t, 3002, 3945);
  const attacker = actor(t, 3003, 3945);
  const queue = player.getCombat().getHitQueue();
  const landed = t.mock.method(CombatFactory, "executeHit", () => {});

  walkOnLog(player);
  tick(player);
  assert.equal(player.logoutRefusal(), null, "not in combat before the attack");
  queue.addPendingHit(new PendingHit(attacker, player, CombatFactory.MELEE_COMBAT, 0), World.getProcessCycle() + 1);
  for (let ticks = 0; player.getAttribute("agility.obstacle") != null; ticks++) {
    assert.ok(ticks < 20, "the crossing ends");
    tick(player);
    if (player.getAttribute("agility.obstacle") == null) break;
    assert.equal(landed.mock.callCount(), 0, "the attack's hit waits while crossing");
    assert.notEqual(player.logoutRefusal(), null, "a held hit still refuses the logout");
  }
  tick(player);
  assert.equal(landed.mock.callCount(), 1, "the hit lands once across");
});

test("a server shutdown lands everyone mid-obstacle before the save, with the XP paid once", (t) => {
  const previousCycle = World.processCycle;
  t.after(() => { World.processCycle = previousCycle; });
  t.mock.method(Math, "random", () => 0); // a success
  const broken = actor(t, 3002, 3945);
  const player = actor(t, 3002, 3945);
  for (const online of [broken, player]) {
    online.setRegistered(false); // the world's list registers it
    assert.equal(World.getPlayers().add(online, false), true);
    t.after(() => World.getPlayers().remove(online));
    walkOnLog(online);
    tick(online);
  }
  t.mock.method(broken.getSkillManager(), "addExperiences", () => { throw new Error("broken"); });
  const errors = t.mock.method(console, "error", () => {});
  const xp = () => player.getSkillManager().getExperience(core.Skill.AGILITY);
  const before = xp();
  // Some plugins set the runner up at their first use, which may come mid-run.
  require("../plugins/skills/agility/ObstacleRunner.Agility").init({ core, getTaskManager: () => TaskManager });

  PM.emitServerShutdown({ timestamp: Date.now() });
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [2994, 3945], "landed across the log");
  assert.equal(player.getAttribute("agility.obstacle"), null, "and free");
  assert.equal(player.getCombat().isAnimationStalled(), false);
  const paid = xp() - before;
  assert.ok(paid > 0, "the crossing's XP is paid");
  assert.ok(errors.mock.calls.some(({ arguments: [message] }) => message.includes("[Agility]")), "the failed landing is logged");
  for (let i = 0; i < 20; i++) tick(player);
  assert.equal(xp() - before, paid, "no second payment");
});

test("a server shutdown lands a lever's puller and lets go of them, as it may still be cancelled", (t) => {
  const player = actor(t, 3090, 3956);
  player.setRegistered(false); // the world's list registers it
  assert.equal(World.getPlayers().add(player, false), true);
  t.after(() => World.getPlayers().remove(player));
  player.setNeedsPlacement(false); // placed by an earlier update, or the pull is refused
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3090, 3956, true);
  const id = CacheDefinitions.getLocId("magearena_lever_to_cellar");
  const lever = core.MapObjects.get(id, new core.Location(3090, 3956, 0), null);
  assert.ok(lever, "the Mage Arena's lever");
  const clickType = core.ObjectDefinition.forPlayer(id, player).getInteractions().indexOf("Pull") + 1;
  assert.equal(PM.emitObjectInteraction({
    player, object: lever, objectId: id, clickType, location: { x: 3090, y: 3956, z: 0 }, handled: false,
  }), true, "the pull starts");
  for (let i = 0; i < 3; i++) tick(player);
  assert.equal(player.isTeleportingReturn(), true, "mid-pull");

  PM.emitServerShutdown({ timestamp: Date.now() });
  assert.notDeepEqual([player.getLocation().getX(), player.getLocation().getY()], [3090, 3956], "landed");
  assert.deepEqual([player.getAttribute("agility.obstacle"), player.isTeleportingReturn(), player.isUntargetable()], [null, false, false]);
});

test("a server shutdown while the Rogues' Den's maze safe is cracked pays the kit and the XP once, in the lobby", (t) => {
  const [Common, Run, Safes] = ["Common", "Run", "Safes"].map((unit) => require(`../plugins/minigames/roguesden/${unit}.RoguesDen`));
  core.RegionManager.init();
  Common.scan();
  t.mock.method(Math, "random", () => 0); // the safe opens, with a kit
  const player = actor(t, 3016, 5045);
  player.setLocation(new core.Location(3016, 5045, 1)); // beside a safe
  player.setRegistered(false); // the world's list registers it
  assert.equal(World.getPlayers().add(player, false), true);
  t.after(() => World.getPlayers().remove(player));
  player.getSkillManager().setMaxLevel(core.Skill.THIEVING, 99).setCurrentLevel(core.Skill.THIEVING, 99);
  const run = Run.start(player);
  run.pastFirstPendulum = true;
  assert.equal(run.drain("THIEVING", 20), true);
  const xp = () => player.getSkillManager().getExperience(core.Skill.THIEVING);
  const before = xp();
  const outcome = () => [
    player.getInventory().getAmount(Common.itemIds.rogueKit), xp() - before,
    [player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()],
  ];
  Safes.crackMaze({ player, object: Common.mazeSafes[0] });
  tick(player);
  assert.notEqual(player.getAttribute("agility.obstacle"), null, "mid-crack");

  PM.emitServerShutdown({ timestamp: Date.now() });
  const saved = [1, 12 * 20, [3056, 4988, 1]]; // 12 XP for each drained level
  assert.deepEqual(outcome(), saved);
  assert.equal(player.getAttribute("agility.obstacle"), null, "and free");
  for (let i = 0; i < 20; i++) tick(player);
  assert.deepEqual(outcome(), saved, "nothing comes twice");
});
