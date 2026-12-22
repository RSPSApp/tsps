// Run after `yarn build`: node --test tests/red-x-hold.test.cjs
//
// Red X: an NPC fighting a player who stands under it steps off at random each tick
// (large-npc-under-target.test.cjs), unless that player is attempting an interaction and the NPC is
// the one they last interacted with (Wiki, Red-X; Jagex, Mod Kieren, October 2022: "only if it is the
// NPC the player last interacted with; the code checks for any interaction"). Live captures (revision
// 243, size-3 black demons, the player under one): it stands on the tick a Take is acted on and on
// every tick of a walk to an item or an object, and steps off on the tick after the pickup, on the
// tick of a walk click and on the tick the player clicks another NPC, even one far off and never hit.
// An auto-retaliate tags the NPC as a click does, and the tag outlasts a teleport.
//
// Real NPCs, Players, Combat, movement and client input (a ClientConnection's turn queue), ticked in
// World's order: the NPC's turn, then the player's, whose queued clicks run first.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { Combat } = require("../dist/game/content/combat/Combat");
const { ItemOnGroundManager } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");
const { Item } = require("../dist/game/model/Item");

// Open ground in the Wilderness, one spot per test, where a 3x3 can step every way and three tiles
// north (checked with RegionManager.canMove).
const BLACK_DEMON = 240; // size 3, as in the captures
const UNCUT_DIAMOND = 1617;
const TREE = 1276; // an object to click; the hold reads the click, not what it is on
const N = [0, 1];
const SPOTS = [[3104, 3606], [3104, 3612], [3110, 3612], [3104, 3618], [3110, 3618], [3104, 3624],
  [3110, 3624], [3116, 3624], [3098, 3606], [3098, 3612], [3098, 3618], [3098, 3630], [3128, 3606]];
// Where another demon stands: clear of every spot and of the steps north from it.
const ASIDE = [9, 3];

let core;
let next = 8400;
let spot = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3104, 3606);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const channel = () => ({ kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} });

/**
 * A black demon fighting a player under it (at `underAt` from its south-west tile), the player's
 * clicks going through a client connection's turn queue. Its step-off pick is forced north.
 */
function fight(t, { underAt = [1, 1] } = {}) {
  const [x, y] = SPOTS[spot++];
  let cycle = 7000 + next * 100;
  t.mock.method(core.World, "getProcessCycle", () => cycle);
  t.mock.method(Combat, "pickStepOffDirection", () => N);
  const p = new Player(new PlayerSession(channel()));
  p.setIndex(next++);
  p.setUsername("redx" + p.getIndex());
  p.setRegistered(true);
  p.setLocation(new core.Location(x + underAt[0], y + underAt[1], 0));
  p.needsPlacement = false;
  p.setHitpoints(990);
  // Live throttles a Take to one per 300 ms of wall time; the test's ticks take less.
  t.mock.method(p.getLastItemPickup(), "elapsedTime", () => true);
  const npcs = new Map();
  t.mock.method(core.World.getNpcs(), "get", (index) => npcs.get(index));
  const spawn = (id, at) => {
    const npc = core.NPC.create(id, new core.Location(at[0], at[1], 0));
    npc.setIndex(next++);
    npc.setRegistered(true);
    npc.setNeedsPlacement(false);
    npcs.set(npc.getIndex(), npc);
    t.after(() => { npc.getCombat().reset(); npc.setRegistered(false); });
    return npc;
  };
  const npc = spawn(BLACK_DEMON, [x, y]);
  const connection = new ClientConnection(channel());
  connection.bindBotPlayer(p);
  t.after(() => {
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
  });
  npc.getCombat().attack(p);
  // Its forced step north is open, so a demon that stays put was held, not walled in.
  const north = npc.getLocation().transform(N[0], N[1]);
  npc.getMovementQueue().ignoreOccupantThisCycle(p);
  assert.equal(npc.getMovementQueue().canWalkTo(north), true, `PRE: north of ${x},${y} is open`);
  npc.getMovementQueue().ignoreOccupantThisCycle(null);
  /** Clicks made before the next tick, acted on at the player's turn in it. */
  const click = (...packets) => connection.inject(packets);
  /** One tick in World's order: tasks, the NPC's turn, then the player's (clicks first). */
  const tick = () => {
    cycle++;
    core.TaskManager.process();
    npc.process();
    p.process();
  };
  const at = () => [npc.getLocation().getX(), npc.getLocation().getY()];
  const tile = (dx, dy) => [x + dx, y + dy];
  /** An item on the ground at `dx, dy` from the demon's south-west tile, seen by the player. */
  const item = (dx, dy) => {
    const ground = ItemOnGroundManager.registerLocation(p, new Item(UNCUT_DIAMOND, 1),
      new core.Location(x + dx, y + dy, 0), null);
    t.after(() => ItemOnGroundManager.deregister(ground));
    return { type: "ground_item_action", itemId: UNCUT_DIAMOND, x: x + dx, y: y + dy, option: "Take" };
  };
  const walk = (dx, dy) => ({ type: "move", worldX: x + dx, worldY: y + dy, modifierFlags: 0, run: false });
  const attack = (other) => ({ type: "npc_option", index: other.getIndex(), clickType: 2 });
  const fullInventory = () => { for (let i = 0; i < 28; i++) p.getInventory().add(new Item(UNCUT_DIAMOND, 1)); };
  return { p, npc, spawn, tick, at, tile, click, item, walk, attack, fullInventory, start: [x, y] };
}

/** Ticks once and says whether the demon stepped. */
function stepped(f) {
  const before = f.at().join(",");
  f.tick();
  return f.at().join(",") !== before;
}

test("with nothing going on it steps off, even the NPC the player last interacted with", (t) => {
  const f = fight(t);
  f.p.setLastInteractedNpc(f.npc);
  assert.equal(stepped(f), true);
});

test("a Take acted on this tick holds it; the tick after the pickup it steps off", (t) => {
  const f = fight(t);
  f.p.setLastInteractedNpc(f.npc);
  f.fullInventory();
  const take = f.item(1, 1); // the player's own tile: acted on at once, and refused (no space)
  for (let i = 0; i < 5; i++) {
    f.click(take);
    assert.equal(stepped(f), false, `Take ${i + 1}: held on the tick it is acted on`);
  }
  assert.equal(stepped(f), true, "no click: nothing pending, it steps off");
});

test("a walk to an item holds it every tick until the pickup", (t) => {
  const f = fight(t, { underAt: [0, 0] });
  f.p.setLastInteractedNpc(f.npc);
  f.click(f.item(2, 2)); // the far corner of its footprint
  let held = 0;
  while (f.p.getInventory().getAmount(UNCUT_DIAMOND) === 0 && held < 10) {
    assert.equal(stepped(f), false, `tick ${held + 1} of the walk`);
    held++;
  }
  assert.equal(f.p.getInventory().getAmount(UNCUT_DIAMOND), 1, "picked up");
  assert.ok(held >= 2, `held through the walk (${held} ticks)`);
  assert.equal(stepped(f), true, "the tick after the pickup it steps off");
});

test("an object click holds it on its tick, as a Take does", (t) => {
  const f = fight(t);
  f.p.setLastInteractedNpc(f.npc);
  const [x, y] = f.tile(1, 4);
  f.click({ type: "object_option", id: TREE, x, y, clickType: 1 });
  assert.equal(stepped(f), false);
});

test("the last click decides: a walk click after the Take releases it, a Take after the walk holds it", (t) => {
  const f = fight(t);
  f.p.setLastInteractedNpc(f.npc);
  f.fullInventory();
  const take = f.item(1, 1);
  f.click(take, f.walk(1, 1));
  assert.equal(stepped(f), true, "Take, then walk: the walk is the interaction now");
  f.click(f.walk(1, 2), take);
  assert.equal(stepped(f), false, "walk, then Take: the Take is");
});

test("only the NPC the player last interacted with is held", (t) => {
  const f = fight(t);
  const other = f.spawn(BLACK_DEMON, f.tile(...ASIDE));
  f.p.setLastInteractedNpc(other);
  f.fullInventory();
  f.click(f.item(1, 1));
  assert.equal(stepped(f), true);
});

test("a click on another NPC, from afar, moves the hold to it on that tick", (t) => {
  const f = fight(t);
  const other = f.spawn(BLACK_DEMON, f.tile(...ASIDE));
  f.p.setLastInteractedNpc(f.npc);
  f.fullInventory();
  f.click(f.attack(other), f.item(1, 1));
  assert.equal(stepped(f), true, "the Take is still the last click, but the demon is no longer the one");
  assert.ok(f.p.getLastInteractedNpc() === other, "tagged by the click alone");
});

test("a click that doesn't get to its NPC (another player's) leaves the hold where it was", (t) => {
  const f = fight(t);
  const other = f.spawn(BLACK_DEMON, f.tile(...ASIDE));
  other.setOwner(new Player(new PlayerSession(channel())));
  t.after(() => other.setOwner(null));
  f.p.setLastInteractedNpc(f.npc);
  f.fullInventory();
  f.click(f.attack(other), f.item(1, 1));
  assert.equal(stepped(f), false, "still the one: the Take holds it");
  assert.ok(f.p.getLastInteractedNpc() === f.npc, "the dropped click tagged nothing");
});

test("a click on the NPC itself, queued this tick, holds it", (t) => {
  const f = fight(t);
  f.click(f.attack(f.npc));
  assert.equal(stepped(f), false);
  assert.ok(f.p.getLastInteractedNpc() === f.npc);
});

test("an auto-retaliate tags the NPC as a click does", (t) => {
  const f = fight(t);
  f.p.getCombat().attack(f.npc, true);
  assert.ok(f.p.getLastInteractedNpc() === f.npc);
  assert.equal(stepped(f), false, "the retaliation is an interaction: held");
});

test("the tag outlasts a teleport", (t) => {
  const f = fight(t);
  f.p.setLastInteractedNpc(f.npc);
  f.p.moveTo(new core.Location(3222, 3218, 0));
  f.p.moveTo(new core.Location(...f.tile(1, 1), 0));
  f.p.setNeedsPlacement(false); // placed, as World's update does after a teleport
  f.npc.getCombat().attack(f.p); // back under it, and it fights them again
  assert.equal(stepped(f), true, "PRE: with nothing going on it steps off");
  assert.ok(f.p.getLastInteractedNpc() === f.npc, "still tagged");
  f.fullInventory();
  f.click(f.item(1, 1));
  assert.equal(stepped(f), false, "a Take holds it");
});

test("a Take on the item under the player ends their attack, as any other interaction click does", (t) => {
  const f = fight(t);
  f.fullInventory();
  f.click(f.attack(f.npc));
  f.tick();
  assert.ok(f.p.getCombat().getTarget() === f.npc, "attacking");
  f.click(f.item(f.p.getLocation().getX() - f.start[0], f.p.getLocation().getY() - f.start[1]));
  f.tick();
  assert.ok(f.p.getCombat().getTarget() === null, "the Take replaced the attack");
});
