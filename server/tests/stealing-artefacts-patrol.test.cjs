// Real Piscarilius clipping, area registration, NPC processing and movement queues.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { NpcSpawnDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcSpawnDefinitionLoader");
const spawns = require("../data/definitions/npc-spawns.json");
const activity = require("../plugins/minigames/StealingArtefacts.plugin")._test;
if (process.platform === "win32") process.env.TSPS_WORLD_ADMIN_SOCKET = "\\\\.\\pipe\\artefacts-" + process.pid;

before(() => h.setup([[1764, 3750], [1766, 3773], [1748, 3766], [1780, 3731], [1744, 3727]]));
after(() => h.teardown());

const at = npc => [npc.getLocation().getX(), npc.getLocation().getY()];
function patrol(t, id, x) {
  const spawn = spawns.find(row => row.id === id && (!x || row.x === x));
  const f = h.actor(t, { at: [spawn.x + 1, spawn.y + 1, 0] });
  const { World, Location, RegionManager } = h.core;
  const loader = new NpcSpawnDefinitionLoader();
  loader.applyToWorld([loader.toDefinition(spawn, "npc-spawns.json")]);
  const from = new Location(spawn.x, spawn.y, spawn.level);
  NpcSpawnDefinitionLoader.activateNear(from);
  const npc = [...World.getNpcs()].find(n => n?.getId() === id && n.getLocation().equals(from));
  assert.ok(npc);
  f.npcs.push(npc);
  t.after(() => npc.getArea()?.leave(npc, false));
  World.refreshActiveRegions();
  assert.ok(World.isLocationActive(from));
  const home = [spawn.x, spawn.y];
  const [dx, dy] = [[0,1], [1,0], [0,-1], [-1,0]].find(([x,y]) =>
    RegionManager.canMovestart(from, from.transform(x, y), 1, 1, null));
  // Win the ordinary wander roll and pick an open neighbour at the default radius of five.
  const rolls = [0, 0.5 + dx / 10, 0.5 + dy / 10];
  const random = t.mock.method(Math, "random", () => rolls.shift() ?? 0.5);
  try {
    npc.process();
  } finally {
    random.mock.restore();
  }
  const scripted = id !== 6979;
  assert.deepEqual(at(npc), scripted ? home : [spawn.x + dx, spawn.y + dy], "activation tick");
  assert.equal(npc.isScriptedMovement(), scripted);
  assert.ok(npc.getArea());
  function ticks(count) {
    const path = [];
    for (let i = 0; i < count; i++) {
      npc.process();
      path.push(at(npc));
    }
    return path;
  }
  return { f, npc, ticks, home };
}

test("south-west guard 6979 wanders on activation", t => {
  const { npc } = patrol(t, 6979);
  assert.equal(npc.getMovementCoordinator().getRadius(), 5);
});

test("6978 walks west across the south-east pier and waits at 1771", t => {
  const { ticks, home } = patrol(t, 6978);
  const path = ticks(72);
  const start = path.findIndex(([x, y]) => x === 1777 && y === 3738);
  assert.ok(start >= 0);
  const seen = Array.from({ length: 7 }, (_, i) => [1777 - i, 3738]);
  for (let i = 0; i < 4; i++) seen.push([1771, 3738]);
  assert.deepEqual(path.slice(start, start + seen.length), seen);
  // The return is inferred. Check the real clipping back to spawn and the next pass.
  assert.deepEqual(path[start + seen.length], [1772, 3738]);
  assert.deepEqual(path[start + 24], home);
  assert.deepEqual(path.slice(start + 36, start + 36 + seen.length), seen);
  const { guards } = require("../plugins/minigames/stealingartefacts/Facts.StealingArtefacts").bossFight(h.core);
  const beat = guards.patrols.find(({ id }) => id === 6978);
  assert.ok(beat.scripted && beat.minX === 1771 && beat.maxY === 3738);
});

test("north house: every step from 1775,3754 through 1764,3751 and back round", t => {
  const { ticks } = patrol(t, 6975);
  const path = ticks(84);
  const start = path.findIndex(([x,y]) => x === 1775 && y === 3754);
  assert.ok(start >= 0, JSON.stringify(path.slice(0, 26)));
  const seen = [[1775,3754], [1775,3755], [1775,3756]];
  for (let x = 1774; x >= 1764; x--) seen.push([x,3756]);
  for (let y = 3755; y >= 3751; y--) seen.push([1764,y]);
  assert.deepEqual(path.slice(start, start + seen.length), seen);
  assert.deepEqual(path.slice(42), path.slice(0, 42));
});

test("6975 catches a carrier on the circuit beyond every five-tile post radius", t => {
  const { f, npc, ticks } = patrol(t, 6975);
  for (let i = 0; i < 42 && at(npc).join() !== "1775,3754"; i++) ticks(1);
  assert.deepEqual(at(npc), [1775, 3754]);
  const { guards } = require("../plugins/minigames/stealingartefacts/Facts.StealingArtefacts").bossFight(h.core);
  assert.ok(guards.posts.every(([x, y]) => Math.max(Math.abs(x - 1775), Math.abs(y - 3754)) > 5));
  const beat = guards.patrols.find(({ id }) => id === 6975);
  assert.ok(beat.scripted && beat.minX <= 1775 && beat.maxX >= 1775 && beat.minY <= 3754 && beat.maxY >= 3754);
  f.player.setLocation(npc.getLocation().transform(0, -1));
  activity.assignTask(f.player, activity.HOUSES[0]);
  activity.giveArtefact(f.player, h.core.ItemIdentifiers.STOLEN_PENDANT);
  npc.getArea().process(f.player);
  assert.equal(activity.failedOf(f.player), true);
});

for (const [id, left, right, y] of [[6973,1751,1757,3766], [6974,1759,1762,3755], [6977,1766,1770,3773]]) {
  test("guard " + id + " walks the pier and waits four ticks at each turn", t => {
    const { ticks } = patrol(t, id);
    const path = ticks(48), expected = [];
    for (let x = left; x < right; x++) expected.push([x,y]);
    for (let i = 0; i < 4; i++) expected.push([right,y]);
    for (let x = right; x > left; x--) expected.push([x,y]);
    for (let i = 0; i < 4; i++) expected.push([left,y]);
    const start = path.findIndex(([x], i) => x === left && path[i+1]?.[0] === left+1);
    assert.ok(start >= 0, JSON.stringify(path.slice(0, 17)));
    assert.deepEqual(path.slice(start, start + expected.length), expected);
  });
}

test("Patrolwoman 6976 turns at the pier, walks south then east and returns", t => {
  const { ticks } = patrol(t, 6976);
  const path = ticks(82);
  const start = path.findIndex(([x,y]) => x === 1764 && y === 3772);
  assert.ok(start >= 0, JSON.stringify(path.slice(0, 26)));
  const seen = Array.from({ length: 5 }, () => [1764,3772]);
  for (let y = 3771; y >= 3762; y--) seen.push([1764,y]);
  for (let x = 1765; x <= 1768; x++) seen.push([x,3762]);
  seen.push([1768,3761], [1768,3760]);
  assert.deepEqual(path.slice(start, start + seen.length), seen);
  assert.deepEqual(path[start + 44], [1764,3772]);
});

for (const x of [1777,1780]) test("bridge " + x + " stays put and returns after pursuit", t => {
  const { f, npc, ticks, home } = patrol(t, 6980, x);
  assert.deepEqual(ticks(20), Array.from({ length: 20 }, () => home));
  const p = f.player;
  // Take an open approach, avoiding the pillar on the south-east bridge.
  const from = npc.getLocation();
  const direction = [[0,1], [1,0], [0,-1], [-1,0]].find(([dx,dy]) =>
    [0,1].every(i => h.core.RegionManager.canMovestart(from.transform(i*dx, i*dy),
      from.transform((i+1)*dx, (i+1)*dy), 1, 1, null)));
  assert.ok(direction, "two open bridge tiles");
  p.setLocation(from.transform(2*direction[0], 2*direction[1]));
  activity.assignTask(p, activity.HOUSES[0]);
  activity.giveArtefact(p, h.core.ItemIdentifiers.STOLEN_PENDANT);
  npc.getArea().process(p);
  ticks(1);
  assert.notDeepEqual(at(npc), home);
  activity.loseArtefact(p);
  ticks(8);
  assert.deepEqual(at(npc), home);
});

for (const exit of ["logout", "teleport"]) test("a bridge guard cannot relocate a carrier during " + exit, async t => {
  const { f, npc } = patrol(t, 6980, 1777);
  const p = f.player, tile = npc.getLocation().transform(0, 1);
  p.setLocation(tile.clone());
  activity.assignTask(p, activity.HOUSES[0]);
  activity.giveArtefact(p, h.core.ItemIdentifiers.STOLEN_PENDANT);
  let finish;
  if (exit === "logout") {
    const queue = h.core.World.getRemovePlayerQueue();
    queue.push(p);
    t.after(() => {
      const index = queue.indexOf(p);
      if (index >= 0) queue.splice(index, 1);
    });
    assert.equal(p.isLeavingWorld(), true);
    finish = () => p.onLogout();
  } else {
    const { TeleportHandler } = require("../dist/game/model/teleportation/TeleportHandler");
    const { TeleportType } = require("../dist/game/model/teleportation/TeleportType");
    const to = new h.core.Location(3200, 3200, 0);
    TeleportHandler.teleport(p, to, TeleportType.NORMAL, false);
    assert.ok(p.isTeleportingReturn());
    finish = () => {
      for (let i = 0; i < 12; i++) h.core.TaskManager.process();
      assert.ok(p.getLocation().equals(to));
    };
  }
  npc.getArea().process(p);
  assert.ok(p.getLocation().equals(tile));
  assert.ok(activity.carriedArtefactId(p));
  await finish();
  assert.equal(activity.carriedArtefactId(p), 0);
  assert.equal(activity.failedOf(p), true);
});
