// Run after `yarn build`: node --test tests/double-door-sounds.test.cjs
// Double doors whose leaves live swings with nicedoor_open (81) / nicedoor_close (80):
// Arceuus as an area sound of range 1 on the clicked leaf's tile, the goblin outpost's inner
// doors as the opener's private synth. Other double doors keep the plain door pair (62/60).
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { RegionManager } = require("../dist/game/collision/RegionManager");
const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
const { ObjectManager } = require("../dist/game/entity/impl/object/ObjectManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { Location } = require("../dist/game/model/Location");
const { World } = require("../dist/game/World");
const { Sounds } = require("../dist/game/Sounds");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { PlayerSession } = require("../dist/net/PlayerSession");

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  RegionManager.init();
  require("../plugins/objects/Doors.plugin").register(PluginManager.createApi("Doors"));
});

function addPlayer(t, name, location) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername(name);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(location);
  player.needsPlacement = false;
  assert.ok(World.getPlayers().add(player));
  t.after(() => World.getPlayers().remove(player));
  return player;
}

function recordSounds(t) {
  const sent = [];
  t.mock.method(Sounds, "sendSound", (entity, sound) => sent.push({ kind: "synth", to: entity, id: sound.getId() }));
  t.mock.method(Sounds, "playAreaSound", (options) => sent.push({
    kind: "area", id: options.soundId, x: options.x, y: options.y, radius: options.radius, loops: options.loops, delay: options.delay,
  }));
  return sent;
}

function operate(player, gameval, x, y, z = 0) {
  const id = CacheDefinitions.getLocId(gameval);
  const object = MapObjects.get(id, new Location(x, y, z), null);
  assert.ok(object, `${gameval} at ${x},${y}`);
  const option = object.getDefinition().getInteractions().findIndex((name) => name === "Open" || name === "Close");
  assert.ok(option >= 0);
  assert.ok(PluginManager.emitObjectInteraction({
    player, object, objectId: id, clickType: option + 1, location: { x, y, z },
  }));
}

function cleanUp(tiles, z = 0) {
  for (const [x, y] of tiles) {
    for (const object of [...ObjectManager.objectsAt(new Location(x, y, z))]) {
      if (!object.isMapOriginal?.()) ObjectManager.deregister(object, true);
    }
  }
}

// The door leaves on these tiles as [gameval, x, y, rotation].
function leaves(tiles, z = 0) {
  const names = CacheDefinitions.getLocNames();
  const found = [];
  for (const [x, y] of tiles) {
    const location = new Location(x, y, z);
    const live = ObjectManager.objectsAt(location).filter((object) => object.getType() === 0);
    const mapped = live.length ? live : [];
    for (const object of mapped) found.push([names.get(object.getId()), x, y, object.getFace()]);
  }
  return found;
}

const AREA = (id, x, y) => ({ kind: "area", id, x, y, radius: 1, loops: 1, delay: 0 });

test("Arceuus double doors play nicedoor open/close as an area sound on the clicked leaf", async (t) => {
  // local 1001998 ticks 1222-1223 and 1335-1336: Open on the right/left blue leaf, sound_area 81 range 1 on that leaf.
  await t.test("blue", (t) => {
    RegionManager.loadMapFiles(1718, 3727);
    const player = addPlayer(t, "arceuusblue", new Location(1717, 3727, 0));
    const sent = recordSounds(t);
    t.after(() => cleanUp([[1718, 3727], [1718, 3728]]));
    operate(player, "archeuus_door_double_right_blue", 1718, 3728);
    // Both leaves turn on their own tiles: right_open rotation 1, left_open rotation 3 (tick 1223).
    assert.deepEqual(leaves([[1718, 3727], [1718, 3728]]), [
      ["archeuus_door_double_left_blue_open", 1718, 3727, 3],
      ["archeuus_door_double_right_blue_open", 1718, 3728, 1],
    ]);
    operate(player, "archeuus_door_double_right_blue_open", 1718, 3728);
    assert.deepEqual(leaves([[1718, 3727], [1718, 3728]]), [
      ["archeuus_door_double_left_blue", 1718, 3727, 0],
      ["archeuus_door_double_right_blue", 1718, 3728, 0],
    ]);
    operate(player, "archeuus_door_double_left_blue", 1718, 3727);
    assert.deepEqual(sent, [AREA(81, 1718, 3728), AREA(80, 1718, 3728), AREA(81, 1718, 3727)]);
  });

  // local 1000453 ticks 9679-9681: Open on the left green leaf, left_open rotation 1, right_open rotation 3.
  await t.test("green", (t) => {
    RegionManager.loadMapFiles(1642, 3806);
    const player = addPlayer(t, "arceuusgreen", new Location(1643, 3806, 0));
    const sent = recordSounds(t);
    t.after(() => cleanUp([[1642, 3805], [1642, 3806]]));
    operate(player, "archeuus_door_double_left_green", 1642, 3806);
    assert.deepEqual(leaves([[1642, 3805], [1642, 3806]]), [
      ["archeuus_door_double_right_green_open", 1642, 3805, 3],
      ["archeuus_door_double_left_green_open", 1642, 3806, 1],
    ]);
    assert.deepEqual(sent, [AREA(81, 1642, 3806)]);
  });

  // rsprox 1702 tick 767: a mixed doorway, blue left 28459 beside green right 28461. Open on the
  // green leaf swings both: right_green_open rotation 1 on 3785, left_blue_open rotation 3 on 3784.
  await t.test("mixed blue/green", (t) => {
    RegionManager.loadMapFiles(1678, 3785);
    const player = addPlayer(t, "arceuusmix", new Location(1677, 3785, 0));
    const sent = recordSounds(t);
    t.after(() => cleanUp([[1678, 3784], [1678, 3785]]));
    operate(player, "archeuus_door_double_right_green", 1678, 3785);
    assert.deepEqual(leaves([[1678, 3784], [1678, 3785]]), [
      ["archeuus_door_double_left_blue_open", 1678, 3784, 3],
      ["archeuus_door_double_right_green_open", 1678, 3785, 1],
    ]);
    operate(player, "archeuus_door_double_left_blue_open", 1678, 3784);
    assert.deepEqual(leaves([[1678, 3784], [1678, 3785]]), [
      ["archeuus_door_double_left_blue", 1678, 3784, 0],
      ["archeuus_door_double_right_green", 1678, 3785, 0],
    ]);
    assert.deepEqual(sent, [AREA(81, 1678, 3785), AREA(80, 1678, 3784)]);
  });

  // rsprox 2297 ticks 448-457: the Library's turquoise doors, Close plays sound_area 80 range 1 on the clicked leaf.
  await t.test("turquoise", (t) => {
    RegionManager.loadMapFiles(1633, 3817);
    const player = addPlayer(t, "arceuusturq", new Location(1633, 3816, 0));
    const sent = recordSounds(t);
    t.after(() => cleanUp([[1632, 3817], [1633, 3817]]));
    operate(player, "archeuus_door_double_right_turquoise", 1633, 3817);
    // Tick 451: right_open rotation 2 on 1633, left_open rotation 0 on 1632.
    assert.deepEqual(leaves([[1632, 3817], [1633, 3817]]), [
      ["archeuus_door_double_left_turquoise_open", 1632, 3817, 0],
      ["archeuus_door_double_right_turquoise_open", 1633, 3817, 2],
    ]);
    operate(player, "archeuus_door_double_right_turquoise_open", 1633, 3817);
    assert.deepEqual(sent, [AREA(81, 1633, 3817), AREA(80, 1633, 3817)]);
  });
});

test("the goblin outpost's inner double doors send nicedoor open/close to the opener", (t) => {
  // local 1001339: Open 12446 at tick 301 -> synth 81 at 302; Close 12449 at 308 -> synth 80 at 309.
  RegionManager.loadMapFiles(2957, 3509);
  const player = addPlayer(t, "goblindoor", new Location(2957, 3508, 0));
  const sent = recordSounds(t);
  t.after(() => cleanUp([[2957, 3509], [2958, 3509], [2957, 3510], [2958, 3510]]));
  operate(player, "goblin_outpost_poordoor_double_inner", 2957, 3509);
  operate(player, "goblin_outpost_openpoordoor_doubler_inner", 2958, 3510);
  assert.deepEqual(sent.map(({ kind, to, id }) => ({ kind, to: to === player, id })), [
    { kind: "synth", to: true, id: 81 },
    { kind: "synth", to: true, id: 80 },
  ]);
});

test("Dorgesh-Kaan's inner door opens with synth 71 and closes with synth 70", (t) => {
  // rsprox 1694: Open dorgesh_inner_door_closed (22914) at 2709,5362 click t412 -> the leaf
  // stands as its open id at 2708,5362 rotation 1 with synth 71 on t415. rsprox 3188: Close
  // of that leaf at 2741,5362 click t889 -> back to 22914 at 2741,5363 rotation 3 with
  // synth 70 on t890 (and the reopen there at t892-893 sounds 71 again).
  RegionManager.loadMapFiles(2709, 5362);
  const player = addPlayer(t, "dorgeshinner", new Location(2709, 5363, 0));
  const sent = recordSounds(t);
  t.after(() => cleanUp([[2708, 5362], [2709, 5362]]));
  operate(player, "dorgesh_inner_door_closed", 2709, 5362);
  assert.deepEqual(leaves([[2708, 5362], [2709, 5362]]), [["dorgesh_inner_door_open", 2708, 5362, 1]]);
  operate(player, "dorgesh_inner_door_open", 2708, 5362);
  assert.deepEqual(sent.map(({ kind, to, id }) => ({ kind, to: to === player, id })), [
    { kind: "synth", to: true, id: 71 },
    { kind: "synth", to: true, id: 70 },
  ]);
});

test("Draul Leptoc's house doors in Varrock open and close with the big wooden door synths", (t) => {
  // rsprox: Open fai_varrock_castle_door -> synth 44 (42 recordings, the user's Romeo & Juliet capture at
  // 3165,3433 ticks 986 and 1495); that capture's Close of fai_varrock_castle_door_open (tick 2236) -> synth 43.
  RegionManager.loadMapFiles(3165, 3433);
  const player = addPlayer(t, "draulsdoor", new Location(3166, 3433, 0));
  const sent = recordSounds(t);
  const around = [];
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) around.push([3165 + dx, 3433 + dy]);
  t.after(() => cleanUp(around));
  operate(player, "fai_varrock_castle_door", 3165, 3433);
  const openId = CacheDefinitions.getLocId("fai_varrock_castle_door_open");
  const opened = around.flatMap(([x, y]) => ObjectManager.objectsAt(new Location(x, y, 0))).find((o) => o.getId() === openId);
  assert.ok(opened, "the door swings open");
  operate(player, "fai_varrock_castle_door_open", opened.getLocation().getX(), opened.getLocation().getY());
  assert.deepEqual(sent.map(({ kind, to, id }) => ({ kind, to: to === player, id })), [
    { kind: "synth", to: true, id: 44 },
    { kind: "synth", to: true, id: 43 },
  ]);
});

test("the posh doors open with nicedoor_open", (t) => {
  // 20261018 scrubbed capture: Open poshdoor (1540) at 2524,3495 click t198 -> the leaf stands
  // as poshdooropen (1541) at 2525,3495 rotation 3 with synth 81 on t200. A successful Close
  // of that leaf back to 1540 plays nicedoor_close (80) on the swap tick, to the player only.
  RegionManager.loadMapFiles(2524, 3495);
  const player = addPlayer(t, "poshdoor", new Location(2526, 3495, 0));
  const sent = recordSounds(t);
  t.after(() => cleanUp([[2524, 3495], [2525, 3495]]));
  operate(player, "poshdoor", 2524, 3495);
  assert.deepEqual(leaves([[2524, 3495], [2525, 3495]]), [["poshdooropen", 2525, 3495, 3]]);
  operate(player, "poshdooropen", 2525, 3495);
  assert.deepEqual(sent.map(({ kind, to, id }) => ({ kind, to: to === player, id })), [
    { kind: "synth", to: true, id: 81 },
    { kind: "synth", to: true, id: 80 },
  ]);

  // rsprox 1694: Open poshdoor_reverse (46863) at 2570,3271 click t6703 -> poshdooropen_reverse
  // (46864) on the same tile rotation 1, synth 81 on t6704.
  RegionManager.loadMapFiles(2570, 3271);
  const cookie = addPlayer(t, "poshdoorrev", new Location(2570, 3272, 0));
  const sent2 = recordSounds(t);
  t.after(() => cleanUp([[2570, 3271]]));
  operate(cookie, "poshdoor_reverse", 2570, 3271);
  assert.deepEqual(leaves([[2570, 3271]]), [["poshdooropen_reverse", 2570, 3271, 1]]);
  assert.deepEqual(sent2.map(({ kind, to, id }) => ({ kind, to: to === cookie, id })), [
    { kind: "synth", to: true, id: 81 },
  ]);
});

test("Dorgesh-Kaan's posh inner door opens with synth 71 and shuts silently by itself", (t) => {
  // rsprox 3191: Open dorgesh_inner_door_posh_closed (22921) at 2701,5354 click t3219 -> the
  // leaf stands as 22920 at 2701,5355 rotation 2 with synth 71 on t3220. rsprox 3197:
  // click t4184 at 2733,5363 -> 22920 at 2733,5362 rotation 0 with synth 71 on t4186; its
  // timed shuts (ticks 2356/4685/5205/6763) carry no synth.
  RegionManager.loadMapFiles(2701, 5354);
  const player = addPlayer(t, "dorgeshposh", new Location(2701, 5353, 1));
  const sent = recordSounds(t);
  t.after(() => cleanUp([[2701, 5354], [2701, 5355]], 1));
  operate(player, "dorgesh_inner_door_posh_closed", 2701, 5354, 1);
  assert.deepEqual(leaves([[2701, 5354], [2701, 5355]], 1), [["dorgesh_inner_door_posh_open", 2701, 5355, 2]]);
  assert.deepEqual(sent.map(({ kind, to, id }) => ({ kind, to: to === player, id })), [
    { kind: "synth", to: true, id: 71 },
  ]);
  const { TaskManager } = require("../dist/game/task/TaskManager");
  const before = sent.length;
  let shut = false;
  for (let i = 0; i < 505 && !shut; i++) {
    TaskManager.process();
    shut = leaves([[2701, 5354], [2701, 5355]], 1).some(([name]) => name === "dorgesh_inner_door_posh_closed");
  }
  assert.ok(shut, "the leaf is shut again");
  const atDoor = sent.slice(before).filter(({ to }) => {
    const at = to?.getLocation?.();
    return at && at.getX() === 2701 && (at.getY() === 5354 || at.getY() === 5355);
  });
  assert.deepEqual(atDoor, [], "the timed shut plays no sound at this door");
});

test("the desert curtain doors open and close with curtain_open and shut by themselves silently", (t) => {
  // rsprox 3168: Open desertdoorclosed (1533) at 3490,3054 click t3945 -> desertdooropen (1534)
  // on the same tile rotation 1 with synth 59 on t3950; the timed shut at t2654 (499 ticks after
  // the t2155 swap) carries no synth. rsprox 3792: click t14970 at 3291,3030, swap and synth 59 t14973.
  // Manual Close is Leagues V only: rsprox 1757 click t21527 on 1534 at 3364,2999 -> back to
  // 1533 rotation 1 with synth 59 on t21529; rsprox 1788 clicks t8901 at 3358,2999 and t9204 at
  // 3350,2957 -> swaps and synth 59 on t8903 and t9206.
  RegionManager.loadMapFiles(3490, 3054);
  const player = addPlayer(t, "desertdoor", new Location(3490, 3055, 0));
  const sent = recordSounds(t);
  t.after(() => cleanUp([[3490, 3054]]));
  operate(player, "desertdoorclosed", 3490, 3054);
  assert.deepEqual(leaves([[3490, 3054]]), [["desertdooropen", 3490, 3054, 1]]);
  assert.deepEqual(sent.map(({ kind, to, id }) => ({ kind, to: to === player, id })), [
    { kind: "synth", to: true, id: 59 },
  ]);
  operate(player, "desertdooropen", 3490, 3054);
  assert.deepEqual(leaves([[3490, 3054]]), [["desertdoorclosed", 3490, 3054, 1]]);
  assert.deepEqual(sent.map(({ kind, to, id }) => ({ kind, to: to === player, id })), [
    { kind: "synth", to: true, id: 59 },
    { kind: "synth", to: true, id: 59 },
  ], "a player Close plays curtain_open (59) too, to the closer only");
  // Reopen, then let the timed shut land: it must stay silent at this door.
  operate(player, "desertdoorclosed", 3490, 3054);
  const { TaskManager } = require("../dist/game/task/TaskManager");
  const before = sent.length;
  let shut = false;
  for (let i = 0; i < 505 && !shut; i++) {
    TaskManager.process();
    shut = leaves([[3490, 3054]]).length === 1 && leaves([[3490, 3054]])[0][0] === "desertdoorclosed";
  }
  assert.ok(shut, "the curtain shuts by itself");
  // Other tests' doors shut on their own timers during these ticks; only this door's matter.
  const atDoor = sent.slice(before).filter(({ to }) => {
    const at = to?.getLocation?.();
    return at && at.getX() === 3490 && at.getY() === 3054;
  });
  assert.deepEqual(atDoor, [], "the timed shut plays no sound at this door");
});
