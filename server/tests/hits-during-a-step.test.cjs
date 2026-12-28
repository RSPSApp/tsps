// Run after `yarn build`: node --test tests/hits-during-a-step.test.cjs
// A hit due on the tick its target is placed: it lands on a player who only went across something (a door, an Agility
// obstacle, a push), as live (rsprox 227/910370 t4197, 227/910406 t6254), and not on one who teleported, changed floor,
// entered a room of their own or respawned. Real players, hits, queues, tasks and World.process ticks.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { World } = require("../dist/game/World");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { NPC } = require("../dist/game/entity/impl/npc/NPC");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { Location } = require("../dist/game/model/Location");
const { Boundary } = require("../dist/game/model/Boundary");
const { ForceMovement } = require("../dist/game/model/ForceMovement");
const { PrivateArea } = require("../dist/game/model/areas/impl/PrivateArea");
const { Skill } = require("../dist/game/model/Skill");
const { Task } = require("../dist/game/task/Task");
const { TaskManager } = require("../dist/game/task/TaskManager");
const { ForceMovementTask } = require("../dist/game/task/impl/ForceMovementTask");
const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
const { CombatType } = require("../dist/game/content/combat/CombatType");
const { PendingHit } = require("../dist/game/content/combat/hit/PendingHit");

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PluginManager.getCoreApi().RegionManager.init();
});

const [X, Y] = [3222, 3218];
const DAMAGE = 10;
const method = { type: () => CombatType.RANGED, accuracyDefenceType: () => undefined };
let count = 0;

function player(t, x = X, y = Y) {
  const transport = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(transport), new Location(x, y, 0));
  p.setUsername(`crossing${++count}`);
  p.setAttribute("bot-skip-persistence", true);
  assert.ok(World.getPlayers().add(p));
  p.setRegistered(true);
  p.setAutoRetaliate(false);
  p.getSkillManager().setMaxLevels(Skill.HITPOINTS, 99, false).setCurrentLevel(Skill.HITPOINTS, 99, false);
  t.after(() => {
    TaskManager.cancelTasks(p.getIndex());
    p.getCombat().getHitQueue().clear();
    World.getPlayers().remove(p);
  });
  World.process(); // it stands there from here on
  return p;
}
/** An attacker of its own; the hit is queued as an attack queues it. */
function attacker(t) {
  const npc = NPC.create(3106, new Location(X + 3, Y, 0));
  npc.setIndex(60000 + ++count);
  npc.setRegistered(true);
  t.after(() => npc.setRegistered(false));
  return npc;
}
const hit = (from, target, delay) => CombatFactory.addPendingHit(new PendingHit(from, target, method,
  { delay, damage: DAMAGE, rollAccuracy: false, experience: false, handleAfterHitEffects: false }));
/** `action` on the tick the next World.process runs, ahead of everyone's turn, as an obstacle's own task does it. */
const nextTick = (action) => TaskManager.submit(new (class extends Task {
  constructor() { super(1, false); }
  execute() { this.stop(); action(); }
})());
const taken = (p) => 99 - p.getHitpoints();
const go = (p, dx, dy = 0, z = 0) => p.moveTo(new Location(X + dx, Y + dy, z));

for (const [name, dx, dy] of [["a door", 0, 1], ["a wide obstacle", 11, 0], ["the farthest way", 15, 15]]) {
  test(`${name}: a hit due on the tick of the move lands on it, once`, (t) => {
    const p = player(t);
    hit(attacker(t), p, 1);
    nextTick(() => go(p, dx, dy));
    World.process();
    assert.equal(taken(p), DAMAGE);
    assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [X + dx, Y + dy]);
    World.process();
    assert.equal(taken(p), DAMAGE);
  });
}

test("a forced movement's last tick, which places the player", (t) => {
  const p = player(t);
  const from = attacker(t);
  TaskManager.submit(new ForceMovementTask(p, 2, new ForceMovement(p.getLocation().clone(), new Location(0, 3, 0), 0, 60, 0, 6132)));
  hit(from, p, 1);
  hit(from, p, 2);
  World.process();
  assert.equal(taken(p), DAMAGE, "in the air");
  World.process();
  assert.deepEqual([p.getLocation().getY(), taken(p)], [Y + 3, 2 * DAMAGE], "as they land");
});

test("another player's hit does the same", (t) => {
  const p = player(t);
  hit(player(t, X + 2), p, 1);
  nextTick(() => go(p, 1));
  World.process();
  assert.equal(taken(p), DAMAGE);
});

test("a hit made on the tick of the move is on its way too", (t) => {
  const p = player(t);
  const from = attacker(t);
  nextTick(() => {
    go(p, 1);
    hit(from, p, 1);
  });
  World.process();
  assert.equal(taken(p), 0);
  World.process();
  assert.equal(taken(p), DAMAGE);
});

for (const [name, move] of [
  ["teleported far away", (p) => go(p, 400)],
  ["went to another floor", (p) => go(p, 0, 0, 1)],
  ["is 20 tiles on by the end of two moves", (p) => { go(p, 10); go(p, 20); }],
  ["entered a room of their own, though it has the same tiles", (p) => {
    new (class extends PrivateArea { getName() { return "Test room"; } })([new Boundary(X - 5, X + 5, Y - 5, Y + 5, 0)]).add(p);
    go(p, 1);
  }],
]) {
  test(`a player who ${name}: the hit due on that tick does not land`, (t) => {
    const p = player(t);
    hit(attacker(t), p, 1);
    nextTick(() => move(p));
    World.process();
    World.process();
    assert.equal(taken(p), 0);
  });
}

for (const [name, set, clear] of [
  ["a respawn", (p) => { p.isDying = true; }, (p) => { p.isDying = false; }],
  ["a teleport", (p) => p.setTeleporting(true), (p) => p.setTeleporting(false)],
]) {
  test(`${name} that ends beside where it began is no way across`, (t) => {
    const p = player(t);
    set(p);
    World.process();
    clear(p);
    go(p, 1);
    assert.equal(p.isCrossing(), false);
    p.setNeedsPlacement(false);
  });
}

/** An NPC in the world, as content that moves one by script has it. */
function target(t) {
  const npc = NPC.create(3106, new Location(X, Y, 0));
  assert.ok(World.getNpcs().add(npc));
  npc.setRegistered(true);
  npc.setCurrentHitpoints?.(50);
  npc.setHitpoints(50);
  t.after(() => {
    npc.getCombat().getHitQueue().clear();
    World.getNpcs().remove(npc);
  });
  World.process();
  return npc;
}
for (const [name, move, lands] of [
  ["glides on (rsprox 237/1168: the burrowed Doom of Mokhaiotl, hit as it runs)", (npc) => npc.exactMove(new Location(X, Y - 4, 0)), true],
  ["is placed elsewhere", (npc) => npc.moveTo(new Location(X, Y - 4, 0)), false],
]) {
  test(`an NPC that ${name}: the hit due on that tick ${lands ? "lands" : "does not land"}`, (t) => {
    const npc = target(t);
    const before = npc.getHitpoints();
    hit(player(t, X + 3), npc, 1);
    nextTick(() => move(npc));
    World.process();
    World.process();
    assert.equal(before - npc.getHitpoints(), lands ? DAMAGE : 0);
    assert.equal(npc.getLocation().getY(), Y - 4);
  });
}

test("a player just added to the world is not crossing anything", () => {
  assert.equal(new Player(null, new Location(X, Y, 0)).isCrossing(), false);
});
