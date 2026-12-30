// Run after `yarn build`: node --test tests/blood-moon-castle-doors.test.cjs
//
// The Blood Moon Rises: every way through Castle Drakan leads somewhere the player can walk on from. Real quest plugin,
// player, cache and map, real clicks and logins; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const Q = "quest.the_blood_moon_rises.";
const ROOM = `${Q}castle-room`, FLOOR = `${Q}castle-floor`, STORY = `${Q}castle-story`, UNLOCKED = `${Q}castle-unlocked-passages`;
const CASTLE = 40;
const OPEN_STORY = { galleryHallwayEmblemPlaced: true, northChapelHallwayEmblemPlaced: true };
const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()].join(); };
const login = (f) => {
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.PM.emitCustomEvent("player:bootstrap-complete", { player: f.player });
  h.ticks(f, 1);
};
let doors, rooms;

before(async () => {
  h.key = "the_blood_moon_rises";
  const squares = [];
  for (let x = 2304; x < 2624; x += 64) squares.push([x + 5, 7365], [x + 5, 7429]);
  await h.setup(squares, { definitions: true });
  const table = require("../plugins/quests/bmr/CastleDoors.TheBloodMoonRises")(h.core.ItemIdentifiers);
  doors = table.CASTLE_DOOR_TRANSITIONS;
  rooms = table.CASTLE_ROOM;
});
after(() => h.teardown());

const doorAt = (x, y, z = 0) => doors.find((door) => door.x === x && door.y === y && door.z === z);

/** Every tile that can be walked to from here. */
function reach([x, y, z]) {
  const seen = new Set([`${x},${y},${z}`]), queue = [[x, y]];
  while (queue.length) {
    const [cx, cy] = queue.pop();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const key = `${cx + dx},${cy + dy},${z}`;
      if (seen.has(key) || !h.core.RegionManager.canMove(cx, cy, cx + dx, cy + dy, z, 1, 1, null)) continue;
      seen.add(key);
      queue.push([cx + dx, cy + dy]);
    }
  }
  return seen;
}

const inCastle = (t, { room, floor = 1, tile, story = {}, items = [], attributes = {} }) =>
  h.actor(t, { at: tile, stage: CASTLE, items, attributes: { [ROOM]: room, [FLOOR]: floor, [STORY]: { ...OPEN_STORY, ...story }, ...attributes } });

const click = async (f, door, ticks = 30) => {
  await h.dispatch(f, { type: "object_option", id: door.id, x: door.x, y: door.y, clickType: 1 });
  h.ticks(f, ticks);
};

// rsprox 4288, ticks 3053-14347: the door used > the tile the player stood on afterwards.
const RECORDED = `
  61572,2304,7391,1>2357,7365,1 61573,2304,7392,0>2357,7366,0 61572,2306,7386,1>2434,7364,0
  61590,2306,7397,1>2434,7373,0 61599,2308,7365,1>2503,7368,0 61599,2308,7374,1>2503,7382,0
  61586,2309,7386,0>2327,7390,0 61576,2309,7421,0>2361,7394,0 61573,2310,7397,0>2358,7381,0
  61606,2311,7366,0>2565,7366,0 61573,2314,7360,1>2474,7397,0 61572,2314,7382,1>2456,7418,0
  61577,2314,7403,0>2325,7397,0 61592,2314,7421,0>2325,7404,0 61587,2315,7360,0>2331,7397,0
  61576,2315,7360,1>2475,7397,0 61599,2315,7370,0>2314,7371,1 61608,2315,7370,1>2319,7371,0
  61573,2315,7382,1>2457,7418,0 61572,2323,7395,0>2347,7383,0 61572,2325,7398,0>2314,7404,0
  61593,2325,7403,0>2314,7420,0 61588,2327,7360,1>2341,7372,1 61572,2327,7382,0>2343,7408,0
  61572,2327,7382,1>2469,7418,0 61587,2327,7391,0>2309,7387,0 61586,2328,7391,0>2310,7387,0
  61587,2330,7398,0>2314,7361,0 61586,2331,7398,0>2315,7361,0 61586,2336,7370,0>2338,7395,0
  61588,2336,7370,1>2482,7395,0 61602,2339,7383,0>2437,7386,0 61587,2339,7395,0>2337,7370,0
  61573,2342,7373,0>2328,7361,0 61573,2343,7407,0>2327,7381,0 61592,2343,7416,0>2371,7370,0
  61593,2343,7417,0>2371,7371,0 61573,2344,7395,0>2332,7388,0 61572,2344,7407,0>2328,7381,0
  61573,2348,7383,0>2324,7395,0 61577,2357,7380,0>2309,7396,0 61577,2358,7365,0>2305,7391,0
  61572,2358,7366,0>2305,7392,0 61572,2358,7366,1>2305,7392,1 61576,2358,7380,0>2310,7396,0
  61577,2361,7393,0>2309,7420,0 61573,2363,7362,0>2349,7398,0 61572,2369,7384,0>2387,7365,0
  61577,2369,7385,0>2387,7366,0 61593,2370,7370,0>2342,7416,0 61577,2371,7396,0>2372,7410,0
  61572,2372,7409,0>2371,7395,0 61590,2373,7391,0>2380,7392,0 61591,2373,7392,0>2380,7393,0
  61591,2379,7392,0>2372,7391,0 61590,2379,7393,0>2372,7392,0 61602,2385,7403,0>2492,7404,0
  61573,2388,7365,0>2370,7384,0 61572,2388,7366,0>2370,7385,0 61590,2388,7383,0>2393,7363,0
  61591,2392,7363,0>2387,7383,0 61573,2434,7365,0>2306,7387,1 61591,2434,7372,0>2306,7396,1
  61604,2435,7386,0>2341,7383,0 61590,2436,7361,0>2452,7364,0 61572,2438,7419,0>2442,7413,0
  61573,2439,7384,0>2455,7380,0 61573,2441,7413,0>2437,7419,0 61573,2441,7417,0>2459,7390,0
  61572,2442,7361,0>2452,7372,0 61572,2444,7386,0>2468,7395,0 61626,2445,7418,0>2453,7420,0
  61577,2446,7364,0>2458,7362,0 61591,2452,7365,0>2436,7362,0 61577,2452,7373,0>2442,7362,0
  61573,2452,7403,0>2466,7421,0 61627,2452,7420,0>2444,7418,0 61572,2455,7381,0>2439,7385,0
  61615,2455,7386,0>2434,7419,0 61573,2456,7417,0>2314,7381,1 61576,2457,7417,0>2315,7381,1
  61604,2459,7371,0>2363,7368,0 61572,2460,7390,0>2442,7417,0 61576,2466,7422,0>2452,7404,0
  61577,2467,7395,0>2443,7386,0 61576,2468,7407,0>2474,7371,0 61573,2474,7372,0>2468,7408,0
  61572,2474,7398,0>2314,7361,1 61577,2475,7379,0>2485,7404,0 61573,2475,7398,0>2315,7361,1
  61572,2477,7366,0>2484,7368,0 61572,2477,7409,0>2482,7403,0 61573,2481,7403,0>2476,7409,0
  61573,2483,7368,0>2476,7366,0 61576,2485,7405,0>2475,7380,0 61573,2487,7422,0>2488,7402,0
  61572,2488,7401,0>2487,7421,0 61604,2491,7402,0>2386,7405,0 61591,2499,7400,0>2509,7379,0
  61590,2499,7401,0>2509,7380,0 61609,2503,7369,0>2309,7369,1 61609,2503,7379,0>2309,7373,1
  61575,2503,7400,0>2513,7382,0 61588,2506,7363,0>2522,7396,0 61576,2507,7409,0>2554,7364,0
  61588,2510,7370,0>2516,7367,0 61589,2510,7371,0>2516,7368,0 61590,2510,7379,0>2500,7400,0
  61591,2510,7380,0>2500,7401,0 61589,2515,7367,0>2509,7370,0 61588,2515,7368,0>2509,7371,0
  61625,2519,7363,0>2551,7386,0 61589,2522,7397,0>2506,7364,0 61572,2523,7389,0>2534,7378,0
  61590,2525,7363,0>2540,7373,0 61591,2540,7374,0>2525,7364,0 61577,2551,7387,0>2519,7364,0
  61573,2553,7364,0>2506,7409,0 61600,2564,7362,0>2312,7365,0 61592,2566,7387,0>2570,7366,0
  61585,2566,7394,0>2570,7368,0 61593,2570,7365,0>2566,7386,0 61584,2570,7369,0>2566,7395,0
  61593,2575,7387,0>2579,7366,0 61584,2575,7394,0>2579,7368,0 61592,2579,7365,0>2575,7386,0
  61573,2585,7370,0>2588,7381,0 61572,2588,7380,0>2585,7369,0
`.trim().split(/\s+/).map((trip) => trip.split(">"));

test("each recorded door leads to the recorded tile", () => {
  assert.equal(RECORDED.length, 128);
  for (const [used, landing] of RECORDED) {
    const [id, x, y, z] = used.split(",").map(Number);
    const door = doorAt(x, y, z);
    assert.equal(door?.id, id, used);
    assert.equal(door.landing.join(), landing, used);
  }
});

test("no door puts the player in a wall or in another room, and none is out of reach", () => {
  const { Location } = h.core;
  const names = Object.fromEntries(Object.entries(rooms).map(([name, id]) => [id, name]));
  const areas = new Map();
  for (const door of doors) {
    const key = `${door.from}:${door.front[2]}`;
    if (!areas.has(key)) areas.set(key, reach(door.front));
    assert.ok(areas.get(key).size > 3, `${names[door.from]} is a room at ${door.front}`);
  }
  for (const door of doors) {
    const label = `${door.id} at ${door.x},${door.y},${door.z}`;
    assert.ok(areas.get(`${door.from}:${door.front[2]}`).has(door.front.join()), `${label} is used from inside ${names[door.from]}`);
    const far = areas.get(`${door.to}:${door.landing[2]}`);
    assert.ok(far?.has(door.landing.join()), `${label} arrives inside ${names[door.to]}`);
    assert.ok(h.core.MapObjects.getObjectsAt(new Location(door.x, door.y, door.z), null).some((object) => object.getId() === door.id), `${label} is on the map`);
  }
});

test("a door is clicked from anywhere in its room, by either half", async (t) => {
  // The far side of the north lobby hall: the door to Vanescula's hall once answered only from a tile behind a wall.
  const f = inCastle(t, { room: rooms.NORTH_LOBBY_HALL, floor: 2, tile: [2469, 7418, 0] });
  const door = doorAt(2466, 7422);
  assert.equal(door.to, rooms.VANESCULA_HALL);
  await click(f, door);
  assert.equal(at(f), door.landing.join());
  assert.equal(f.player.getAttribute(ROOM), rooms.VANESCULA_HALL);

  const lobby = inCastle(t, { room: rooms.LOBBY, tile: [2322, 7370, 0] });
  for (const x of [2327, 2328]) {
    await click(lobby, doorAt(x, 7382));
    assert.equal(lobby.player.getAttribute(ROOM), rooms.GALLERY_HALL, `the lobby's north door at ${x}`);
    const [bx, by] = doorAt(x, 7382).landing;
    await click(lobby, doors.find((entry) => entry.from === rooms.GALLERY_HALL && entry.front.join() === [bx, by, 0].join()));
    assert.equal(lobby.player.getAttribute(ROOM), rooms.LOBBY, "and back");
  }
});

test("the passage behind the bookcase leads back as well", async (t) => {
  const f = inCastle(t, { room: rooms.SECRET_ROOM, floor: 2, tile: [2434, 7419, 0] });
  await click(f, doorAt(2433, 7420));
  assert.equal(f.player.getAttribute(ROOM), rooms.IVAN_ROOM);
  assert.equal(at(f), "2454,7387,0");
});

test("a key opens its door for both halves and from both sides", async (t) => {
  // rsprox 4288: unlocked at tick 3327, back through the far side with the key gone at tick 3502.
  const f = inCastle(t, { room: rooms.LOBBY, tile: [2322, 7370, 0], items: [h.core.ItemIdentifiers.HALF_MOON_KEY] });
  await click(f, doorAt(2314, 7360));
  assert.equal(f.player.getAttribute(ROOM), rooms.WEST_DINING);
  f.player.getInventory().deleteNumber(h.core.ItemIdentifiers.HALF_MOON_KEY, 1);
  await click(f, doorAt(2331, 7398));
  assert.equal(f.player.getAttribute(ROOM), rooms.LOBBY, "back through the other half without the key");
  await click(f, doorAt(2315, 7360));
  assert.equal(f.player.getAttribute(ROOM), rooms.WEST_DINING);
  await click(f, doorAt(2339, 7395));
  assert.equal(f.player.getAttribute(ROOM), rooms.WEST_DINING, "another half moon door stays locked");
  // rsprox 4288 lines 75200 (new moon) and 95528 (full moon): the locked moon door's box names its moon.
  assert.equal(f.messages.at(-1).text, "The door is locked. You notice the door is decorated with a half moon.");
});

test("a door unlocked before this table stays unlocked", async (t) => {
  const f = inCastle(t, { room: rooms.WEST_DINING, tile: [2338, 7395, 0], attributes: { [UNLOCKED]: ["61586:2336,7370,0:2->8"] } });
  await click(f, doorAt(2339, 7395));
  assert.equal(f.player.getAttribute(ROOM), rooms.DINING);
});

test("the gibbous moon key turns in three of its doors and breaks in the fourth", async (t) => {
  // rsprox 4288: plain unlocks at lines 92602, 95710 and 100130, the break at 101358 (p1: 72429, 73264, 73387; 83396).
  const KEY = h.core.ItemIdentifiers.GIBBOUS_MOON_KEY;
  const lobbyDoor = doorAt(2327, 7360, 1);
  const others = [...new Set(doors.filter((door) => door.key === KEY && door.passage !== lobbyDoor.passage)
    .map((door) => door.passage))];
  assert.equal(others.length, 3, "the key has four doors");
  const saved = (passages) => passages.map((passage) => `${passage.locs[0]}:0->0`);
  const open = async (passages) => {
    const f = inCastle(t, { room: rooms.LOBBY, floor: 2, tile: [2327, 7361, 1], items: [KEY],
      attributes: { [UNLOCKED]: saved(passages) } });
    await click(f, lobbyDoor);
    assert.equal(f.player.getAttribute(ROOM), rooms.DINING);
    return f;
  };
  const second = await open(others.slice(0, 1));
  assert.equal(second.messages.at(-1).text, "You use the gibbous moon key to unlock the door.");
  assert.equal(second.player.getInventory().contains(KEY), true, "the key outlasts its second door");
  const fourth = await open(others);
  assert.equal(fourth.messages.at(-1).text, "You use the gibbous moon key to unlock the door. It breaks in the lock as you do so.");
  assert.equal(fourth.player.getInventory().contains(KEY), false, "the fourth door breaks it");
});

// rsprox 4288: the half moon key breaks on the third and last of its doors, after two plain unlocks; the full moon key
// on the sixth and last of its doors, after five. The secret-room door takes a full moon key with a plain unlock.
for (const [name, keyName, start, count] of [
  ["half", "HALF_MOON_KEY", { room: "THRONE", floor: 1, tile: [2309, 7387, 0], door: [2309, 7386, 0], to: "SOUTH_OF_THRONE" }, 3],
  ["full", "FULL_MOON_KEY", { room: "WEST_CHAPEL", floor: 1, tile: [2372, 7391, 0], door: [2373, 7391, 0], to: "BOTTLE_ROOM" }, 6],
]) {
  test(`the ${name} moon key turns in its first ${count - 1} doors and breaks in the last`, async (t) => {
    const KEY = h.core.ItemIdentifiers[keyName];
    const door = doorAt(...start.door);
    const secret = doorAt(2438, 7419, 0).passage;
    const others = [...new Set(doors.filter((d) => d.key === KEY && d.passage !== door.passage && d.passage !== secret)
      .map((d) => d.passage))];
    assert.equal(others.length, count - 1, `the key has ${count} doors`);
    const saved = (passages) => passages.map((passage) => `${passage.locs[0]}:0->0`);
    const open = async (passages) => {
      const f = inCastle(t, { room: rooms[start.room], floor: start.floor, tile: start.tile, items: [KEY],
        attributes: { [UNLOCKED]: saved(passages) } });
      await click(f, door);
      assert.equal(f.player.getAttribute(ROOM), rooms[start.to]);
      return f;
    };
    const before = await open(others.slice(0, count - 2));
    assert.equal(before.messages.at(-1).text, `You use the ${name} moon key to unlock the door.`);
    assert.equal(before.player.getInventory().contains(KEY), true, "the key outlasts all but its last door");
    const last = await open(others);
    assert.equal(last.messages.at(-1).text, `You use the ${name} moon key to unlock the door. It breaks in the lock as you do so.`);
    assert.equal(last.player.getInventory().contains(KEY), false, "the last door breaks it");
  });
}

test("after the full moon key breaks, the secret-room door still unlocks plainly with a full moon key", async (t) => {
  const KEY = h.core.ItemIdentifiers.FULL_MOON_KEY;
  const secret = doorAt(2438, 7419, 0);
  const all = [...new Set(doors.filter((d) => d.key === KEY && d.passage !== secret.passage).map((d) => d.passage))];
  const f = inCastle(t, { room: secret.from, floor: secret.fromFloor, tile: secret.front, items: [KEY],
    attributes: { [UNLOCKED]: all.map((passage) => `${passage.locs[0]}:0->0`) } });
  await click(f, secret);
  assert.equal(f.player.getAttribute(ROOM), secret.to);
  assert.equal(f.messages.at(-1).text, "You unlock the door.");
});

async function portalTrip(t) {
  const door = doorAt(2450, 7372);
  assert.equal(door.id, 61771);
  const f = inCastle(t, { room: door.from, floor: door.fromFloor, tile: door.front, story: { gibbousGuestPortalOpened: true } });
  login(f); // syncs the teleporter varbit (15532) so the multiloc resolves to the active Teleporter
  const graphics = [], mounts = [];
  const performGraphic = f.player.performGraphic.bind(f.player);
  f.player.performGraphic = (graphic) => { graphics.push([f.tick, graphic.getId()]); return performGraphic(graphic); };
  const sender = f.player.getPacketSender(), mount = sender.mountSubInterface.bind(sender);
  sender.mountSubInterface = (...args) => { mounts.push(args[0]); return mount(...args); };
  const sound = () => f.calls.find(({ name, args }) => name === "sendSoundEffect" && args[0] === 3952);
  const away = [...reach(door.front)].find((tile) => tile !== door.front.join());
  return { f, door, graphics, mounts, sound, away };
}
const untilSound = async (f, sound) => { for (let i = 0; i < 10 && !sound(); i++) h.tick(f); assert.ok(sound(), "synth 3952 sent"); };

test("a castle portal: synth 3952 at +1 after arrival, through with spotanim 3808 at +2, no fade (Blood_moon_rises_p1 t5049-5052)", async (t) => {
  const { f, door, graphics, mounts, sound } = await portalTrip(t);
  const at0 = f.tick;
  // Two clicks in the same turn start only one departure.
  const clickPacket = { type: "object_option", id: door.id, x: door.x, y: door.y, clickType: 1 };
  await f.connection.dispatch([clickPacket, clickPacket]);
  h.tick(f);
  await untilSound(f, sound);
  assert.equal(f.calls.filter(({ name, args }) => name === "sendSoundEffect" && args[0] === 3952).length, 1, "one synth for the double click");
  let landingTick = null;
  for (let i = 0; i < 10 && landingTick === null; i++) { h.tick(f); if (at(f) === door.landing.join()) landingTick = f.tick; }
  assert.ok(landingTick !== null, "landed");
  const [, graphicId] = graphics.find(([, id]) => id === 3808) ?? [];
  const graphicTick = graphics.find(([, id]) => id === 3808)?.[0];
  assert.equal(graphicId, 3808);
  // p1: arrival t5050, synth t5051, teleport+spotanim t5052 — sound one tick before the move, graphic on it.
  assert.equal(landingTick - sound().tick, 1, `teleport one tick after the synth (sound t${sound().tick}, landing t${landingTick})`);
  assert.equal(graphicTick, landingTick, "spotanim on the teleport tick");
  assert.ok(sound().tick - at0 <= 2, "synth within a tick of arrival");
  assert.ok(!mounts.includes((161 << 16) | 1), "no fade overlay mount");
  assert.equal(f.player.getAttribute(ROOM), door.to);
});

test("a portal departure cancelled by walking away between synth and teleport lands nowhere and keeps the source room", async (t) => {
  const { f, door, graphics, sound, away } = await portalTrip(t);
  await h.dispatch(f, { type: "object_option", id: door.id, x: door.x, y: door.y, clickType: 1 });
  await untilSound(f, sound);
  f.player.moveTo(new h.core.Location(...away.split(",").map(Number)));
  h.ticks(f, 4);
  assert.equal(at(f), away);
  assert.equal(f.player.getAttribute(ROOM), door.from);
  assert.equal(f.player.getAttribute(FLOOR), door.fromFloor);
  assert.deepEqual(graphics, []);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});

test("a portal departure cancelled by death between synth and teleport lands nowhere and keeps the source room", async (t) => {
  const { f, door, graphics, sound } = await portalTrip(t);
  await h.dispatch(f, { type: "object_option", id: door.id, x: door.x, y: door.y, clickType: 1 });
  await untilSound(f, sound);
  f.player.getSkillManager().setCurrentLevel(h.core.Skill.HITPOINTS, 0, false);
  h.ticks(f, 4);
  assert.notEqual(at(f), door.landing.join());
  assert.equal(f.player.getAttribute(ROOM), door.from);
  assert.equal(f.player.getAttribute(FLOOR), door.fromFloor);
  assert.deepEqual(graphics, []);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});

test("a portal departure cancelled by teleporting out during the wait lands nowhere and keeps the source room", async (t) => {
  const { f, door, graphics, sound } = await portalTrip(t);
  await h.dispatch(f, { type: "object_option", id: door.id, x: door.x, y: door.y, clickType: 1 });
  await untilSound(f, sound);
  f.player.moveTo(new h.core.Location(3222, 3218, 0)); // a teleport tab / ::home away, mid-departure
  h.ticks(f, 4);
  assert.equal(at(f), "3222,3218,0");
  assert.equal(f.player.getAttribute(ROOM), door.from);
  assert.equal(f.player.getAttribute(FLOOR), door.fromFloor);
  assert.deepEqual(graphics, []);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});

test("a portal departure cancelled then retried at once keeps its lock until it lands (the old callback must not unlock it)", async (t) => {
  const { f, door, graphics, sound } = await portalTrip(t);
  const clickPacket = { type: "object_option", id: door.id, x: door.x, y: door.y, clickType: 1 };
  const front = door.front;
  const adjacent = [...reach(front)].find((tile) => {
    const [x, y] = tile.split(",").map(Number);
    return Math.abs(x - front[0]) + Math.abs(y - front[1]) === 1;
  });
  assert.ok(adjacent, "a walkable tile beside the portal front");
  // Both clicks go in as the post-arrival object interaction the packet listener emits, so each
  // handler runs synchronously: A locks now, and B (below) locks before A's +2 callback's tick.
  const portal = h.core.MapObjects.getObjectsAt(new h.core.Location(door.x, door.y, 0), null).find((o) => o.getId() === door.id);
  assert.ok(portal, "portal object at its tile");
  const clickPortal = () => h.PM.emitObjectInteraction({ player: f.player, object: portal, definition: h.core.ObjectDefinition.forPlayer(door.id, f.player) ?? undefined,
    objectId: door.id, location: { x: door.x, y: door.y, z: 0 }, clickType: 1, option: "Enter", handled: false });
  clickPortal(); // departure A starts, lock held
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), true, "A holds the lock");
  // Cancel A before its sound tick by stepping away; A's +1 callback aborts and clears pending.
  f.player.moveTo(new h.core.Location(...adjacent.split(",").map(Number)));
  h.ticks(f, 1);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, "A aborted and released");
  // Step back to the front and click again at once: B starts now, while A's +2 callback is still queued.
  f.player.moveTo(new h.core.Location(...front));
  clickPortal();
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), true, "B holds the lock from its click");
  h.tick(f); // A's late callback runs here: it must not clear B's pending state or release B's lock
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), true, "B's movement lock survives A's late callback");
  h.ticks(f, 4);
  assert.equal(at(f), door.landing.join(), "the retry lands");
  assert.equal(f.player.getAttribute(ROOM), door.to);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, "lock released after landing");
  assert.ok(graphics.some(([, id]) => id === 3808), JSON.stringify(graphics));
  assert.ok(sound(), "B's synth sent");
});

test("the castle stairs fade out with synth 11977 delay 15, then land (Blood_moon_rises_p1 t3994-4000)", async (t) => {
  const f = inCastle(t, { room: rooms.LOBBY, floor: 1, tile: [2319, 7371, 0] });
  const door = doorAt(2315, 7370);
  assert.equal(door.id, 61599);
  await click(f, door);
  assert.equal(at(f), door.landing.join());
  assert.ok(f.calls.some(({ name, args }) => name === "sendSoundEffect" && args[0] === 11977 && args[2] === 15), JSON.stringify(f.calls.filter((c) => c.name === "sendSoundEffect")));
});

test("a castle door fades out with synth 56 delay 20, then lands (Blood_moon_rises_p1 t3983-3989)", async (t) => {
  const door = doorAt(2342, 7373);
  assert.equal(door.id, 61573);
  const f = inCastle(t, { room: door.from, floor: door.fromFloor, tile: door.front });
  await click(f, door);
  assert.equal(at(f), door.landing.join());
  assert.ok(f.calls.some(({ name, args }) => name === "sendSoundEffect" && args[0] === 56 && args[2] === 20), JSON.stringify(f.calls.filter((c) => c.name === "sendSoundEffect")));
});

test("a door trip cancelled before the fade leaves the source room and floor untouched", async (t) => {
  const door = doorAt(2342, 7373);
  const f = inCastle(t, { room: door.from, floor: door.fromFloor, tile: door.front });
  const away = [...reach(door.front)].find((tile) => tile !== door.front.join());
  await h.dispatch(f, { type: "object_option", id: door.id, x: door.x, y: door.y, clickType: 1 });
  f.player.moveTo(new h.core.Location(...away.split(",").map(Number)));
  h.ticks(f, 6);
  assert.equal(at(f), away);
  assert.equal(f.player.getAttribute(ROOM), door.from);
  assert.equal(f.player.getAttribute(FLOOR), door.fromFloor);
  assert.ok(!f.calls.some(({ name, args }) => name === "sendSoundEffect" && args[0] === 56), "no fade sound");
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});

test("a door trip cancelled during the fade (after fade-out) leaves the source room and floor untouched", async (t) => {
  const door = doorAt(2342, 7373);
  const f = inCastle(t, { room: door.from, floor: door.fromFloor, tile: door.front });
  const away = [...reach(door.front)].find((tile) => tile !== door.front.join());
  await h.dispatch(f, { type: "object_option", id: door.id, x: door.x, y: door.y, clickType: 1 });
  h.ticks(f, 2);
  assert.ok(f.calls.some(({ name, args }) => name === "sendSoundEffect" && args[0] === 56), "the fade-out already played");
  f.player.moveTo(new h.core.Location(...away.split(",").map(Number)));
  h.ticks(f, 4);
  assert.equal(at(f), away);
  assert.equal(f.player.getAttribute(ROOM), door.from);
  assert.equal(f.player.getAttribute(FLOOR), door.fromFloor);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});

test("a stairs trip cancelled before the fade leaves the source room and floor untouched", async (t) => {
  const door = doorAt(2315, 7370);
  const f = inCastle(t, { room: rooms.LOBBY, floor: 1, tile: [2319, 7371, 0] });
  const away = [...reach([2319, 7371, 0])].find((tile) => tile !== "2319,7371,0");
  await h.dispatch(f, { type: "object_option", id: door.id, x: door.x, y: door.y, clickType: 1 });
  f.player.moveTo(new h.core.Location(...away.split(",").map(Number)));
  h.ticks(f, 6);
  assert.equal(at(f), away);
  assert.equal(f.player.getAttribute(ROOM), rooms.LOBBY);
  assert.equal(f.player.getAttribute(FLOOR), 1);
  assert.ok(!f.calls.some(({ name, args }) => name === "sendSoundEffect" && args[0] === 11977), "no fade sound");
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});

test("the refiner sounds 9499 on a place and 9499+2195 on a mixture (Blood_moon_rises_p1 t6085, t6092)", async (t) => {
  const { PURE_ESSENCE_4, VIAL_OF_BLOOD_5, CHEMICAL_VIAL } = h.core.ItemIdentifiers;
  const f = inCastle(t, { room: rooms.LABORATORY, floor: 1, tile: [2520, 7384, 0], items: [PURE_ESSENCE_4, VIAL_OF_BLOOD_5] });
  const place = async (itemId) => {
    const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === itemId);
    await h.dispatch(f, { type: "item_on_object", itemId, slot, widgetId: 149 << 16, objectId: 61709, x: 2520, y: 7385 });
    h.ticks(f, 2);
  };
  await place(PURE_ESSENCE_4);
  assert.ok(f.calls.some(({ name, args }) => name === "sendSoundEffect" && args[0] === 9499), JSON.stringify(f.calls.filter((c) => c.name === "sendSoundEffect")));
  assert.ok(f.said.some(({ text }) => text === "You place a piece of pure essence into the refiner."), JSON.stringify(f.said));
  await h.continueLine(f);
  await place(VIAL_OF_BLOOD_5);
  assert.equal(f.player.getInventory().getAmount(CHEMICAL_VIAL), 1);
  assert.ok(f.calls.some(({ name, args }) => name === "sendSoundEffect" && args[0] === 2195 && args[2] === 20), JSON.stringify(f.calls.filter((c) => c.name === "sendSoundEffect")));
  assert.ok(f.said.some(({ text }) => text.startsWith("You place a vial of blood into the refiner. After a moment")), JSON.stringify(f.said));
});

test("the prisoners' scene leaves the player where the gibbous key can be picked up", () => {
  const cells = reach([2570, 7395, 0]); // rsprox 4288 tick 6531; the key was picked up from 2573,7396
  assert.ok(cells.has("2573,7396,0"));
  assert.ok(doors.some((door) => door.from === rooms.BASEMENT_PRISON && cells.has(door.front.join())), "and there is a way out");
});

test("either cell door finds the prisoners", async (t) => {
  // rsprox 4288 used the west one (tick 6511).
  for (const x of [2570, 2579]) {
    const f = inCastle(t, { room: rooms.BASEMENT_HALL, tile: [x, 7368, 0], items: [h.core.ItemIdentifiers.NEW_MOON_KEY],
      attributes: { [`${Q}castle-native-stage`]: 74 } });
    const said = await h.converse(f, () => click(f, doorAt(x, 7369)));
    assert.ok(said.some((line) => /^(Vanescula|Safalaan)/.test(line)), `${x}: ${said[0] ?? at(f)}`);
    h.PM.emitPlayerProcess({ player: f.player }); // the next tick of the server
    assert.equal(f.player.getAttribute(STORY).prisonersFound, true, String(x));
    assert.equal(f.player.getAttribute(`${Q}castle-native-stage`), 76);
    assert.equal(f.player.getAttribute(ROOM), rooms.BASEMENT_PRISON);
  }
});

test("a player saved inside a castle wall by an older build is back in the room at login", (t) => {
  // The tiles older builds used as landings, with the room they were saved under.
  const stuck = [["LOBBY", 1, 2314, 7369], ["VANESCULA_CHAMBER", 2, 2483, 7368], ["CRESCENT_ROOM", 2, 2491, 7377],
    ["GALLERY_HALL", 1, 2324, 7403], ["GALLERY_HALL", 1, 2331, 7407], ["BASEMENT_HALL", 1, 2563, 7369],
    ["BASEMENT_HALL", 1, 2569, 7365], ["BASEMENT_PRISON", 1, 2570, 7394], ["BASEMENT_PRISON", 1, 2565, 7394],
    ["SERVANTS_QUARTERS", 1, 2441, 7400], ["SERVANTS_QUARTERS", 1, 2439, 7394], ["SOLID_DOOR_HALL", 2, 2499, 7400]];
  for (const [room, floor, x, y, z = 0] of stuck) {
    const f = inCastle(t, { room: rooms[room], floor, tile: [x, y, z] });
    login(f);
    assert.equal(f.player.getAttribute(ROOM), rooms[room], `${room} from ${x},${y}`);
    const around = reach(at(f).split(",").map(Number));
    assert.ok(doors.some((door) => door.from === rooms[room] && around.has(door.front.join())), `${room}: a door in reach of ${at(f)}`);
  }
  // The kitchen door once led to the west dining hall under the gallery hall's name, where no door answered.
  const f = inCastle(t, { room: rooms.GALLERY_HALL, tile: [2325, 7397, 0] });
  login(f);
  assert.equal(at(f), "2325,7397,0");
  assert.equal(f.player.getAttribute(ROOM), rooms.WEST_DINING);
  // Everyone who can walk to a door of their room stays where they are.
  const seen = new Set();
  for (const door of doors) {
    if (seen.has(`${door.from}:${door.fromFloor}`)) continue;
    seen.add(`${door.from}:${door.fromFloor}`);
    const g = inCastle(t, { room: door.from, floor: door.fromFloor, tile: door.front });
    login(g);
    assert.equal(at(g), door.front.join(), `${door.id} at ${door.x},${door.y}`);
    assert.equal(g.player.getAttribute(ROOM), door.from);
  }
});
