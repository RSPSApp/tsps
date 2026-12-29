// Run after `yarn build`: node --test tests/sailing.test.cjs
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

// Boat parts, stats and fees are read from the cache's sailing tables.
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
before(() => CachePipeline.initialize());

test("Sailing task modules are discovered through one plugin", () => {
  const { PluginManager } = require("../dist/plugins/PluginManager");
  const files = PluginManager.discoverPluginFiles(path.resolve(__dirname, "../plugins/skills/sailing"), 5);
  assert.deepEqual(files.map(file => path.basename(file)), ["Sailing.plugin.js"]);
});

const { Boat, BoatMoveMode } = require("../dist/game/content/sailing/Boat");
const { canOccupy, hullTiles } = require("../dist/game/content/sailing/BoatCollision");
const { tickBoat } = require("../dist/game/content/sailing/BoatMovement");
const {
  angleFromCoordDelta,
  angleToFineDelta,
  packedHeadingToAngle,
  reverseAngle,
  turnAngleDelta,
} = require("../dist/game/content/sailing/HeadingUtils");
const { BoatManager } = require("../dist/game/content/sailing/BoatManager");
const { RegionManager } = require("../dist/game/collision/RegionManager");
const { Location } = require("../dist/game/model/Location");
const { OptionDialogue } = require("../dist/game/model/dialogues/entries/impl/OptionDialogue");
const { PlayerDialogue } = require("../dist/game/model/dialogues/entries/impl/PlayerDialogue");

const SOUTH = 0;
const WEST = 512;
const NORTH = 1024;
const EAST = 1536;

function makeRaft(angle = NORTH) {
  return new Boat({
    entityIndex: 3000,
    configId: 1,
    ownerPlayerId: 1,
    deckRegionX: 1200,
    deckRegionY: 1200,
    sizeX: 8,
    sizeZ: 8,
    hull: { offsetX: 0, offsetY: 0, width: 128, length: 384 },
    deckCentreX: 448,
    deckCentreY: 448,
    fineX: 100 * 128 + 64,
    fineY: 100 * 128 + 64,
    level: 0,
    angle,
  });
}

const openSea = () => true;

// Boat maths ported from xrsps `server/tests/sailing-boat-movement.test.ts`.

test("heading math", () => {
  assert.equal(packedHeadingToAngle(0), 0);
  assert.equal(packedHeadingToAngle(4), WEST);
  assert.equal(packedHeadingToAngle(15), 1920);
  assert.equal(reverseAngle(SOUTH), NORTH);
  assert.equal(reverseAngle(EAST), WEST);

  assert.equal(angleFromCoordDelta(0, -5), SOUTH);
  assert.equal(angleFromCoordDelta(-5, 0), WEST);
  assert.equal(angleFromCoordDelta(0, 5), NORTH);
  assert.equal(angleFromCoordDelta(5, 0), EAST);

  assert.deepEqual(angleToFineDelta(SOUTH, 64), { dx: 0, dy: -64 });
  assert.deepEqual(angleToFineDelta(WEST, 64), { dx: -64, dy: 0 });
  assert.deepEqual(angleToFineDelta(NORTH, 64), { dx: 0, dy: 64 });
  assert.deepEqual(angleToFineDelta(EAST, 64), { dx: 64, dy: 0 });

  // Clockwise is preferred up to and including a half turn.
  assert.equal(turnAngleDelta(SOUTH, WEST), 512);
  assert.equal(turnAngleDelta(SOUTH, NORTH), 1024);
  assert.equal(turnAngleDelta(SOUTH, EAST), -512);
  assert.equal(turnAngleDelta(100, 100), 0);
});

test("a stopped boat stays put", () => {
  const boat = makeRaft(NORTH);
  assert.deepEqual(tickBoat(boat, openSea), { moved: false, turned: false, blocked: false, slid: false });
});

/** How far the boat moves on each of `ticks` ticks, in fine units. */
function steps(boat, ticks, isSailable = openSea) {
  const moved = [];
  for (let i = 0; i < ticks; i++) {
    const before = boat.fineY;
    tickBoat(boat, isSailable);
    moved.push(boat.fineY - before);
  }
  return moved;
}

test("full sail moves 1.5 tiles a tick, half sail 0.75", () => {
  const boat = makeRaft(NORTH);
  boat.moveMode = BoatMoveMode.Full;
  boat.velocity = 192;
  const startY = boat.fineY;
  tickBoat(boat, openSea);
  assert.equal(boat.fineY - startY, 192);
  boat.moveMode = BoatMoveMode.Half;
  boat.velocity = 96;
  tickBoat(boat, openSea);
  assert.equal(boat.fineY - startY, 288);
});

test("the boat gathers way half a tile a tick up to its sail speed (rsprox: 0.5, 1, 1.5, 2)", () => {
  const boat = makeRaft(NORTH);
  boat.moveMode = BoatMoveMode.Full;
  assert.deepEqual(steps(boat, 4), [64, 128, 192, 192]);
  boat.moveMode = BoatMoveMode.Half;
  assert.deepEqual(steps(boat, 3), [128, 96, 96], "and slows to half sail the same way");
});

test("sails with extra acceleration gather way faster (table 164)", () => {
  const boat = new Boat({ ...makeRaft(NORTH), acceleration: 96 });
  boat.moveMode = BoatMoveMode.Full;
  assert.deepEqual(steps(boat, 3), [96, 192, 192]);
});

test("a stopped boat drifts on, losing half a tile a tick (rsprox: 2.5, 2, 1.5, 1, 0.5, 0)", () => {
  const boat = makeRaft(NORTH);
  boat.moveMode = BoatMoveMode.Full;
  boat.boostSpeed = 320;
  boat.velocity = 320;
  boat.moveMode = BoatMoveMode.Stopped;
  assert.deepEqual(steps(boat, 6), [256, 192, 128, 64, 0, 0]);
  assert.equal(boat.velocity, 0);
  assert.deepEqual(tickBoat(boat, openSea), { moved: false, turned: false, blocked: false, slid: false }, "then stays put");
});

test("running aground loses all way at once", () => {
  const coast = (_x, y) => y < 102;
  const boat = makeRaft(NORTH);
  boat.fineY = 100 * 128 + 64 - 128;
  boat.moveMode = BoatMoveMode.Full;
  boat.velocity = 192;
  let blocked = false;
  for (let i = 0; i < 10 && !blocked; i++) blocked = tickBoat(boat, coast).blocked;
  assert.ok(blocked);
  assert.equal(boat.velocity, 0);
});

test("a fast boat stops at a one-tile strip of land instead of hopping it", () => {
  const strip = (_x, y) => y !== 102;
  const boat = makeRaft(NORTH);
  boat.fineY = 100 * 128 + 64 - 128; // hull covers rows 98..100
  boat.moveMode = BoatMoveMode.Full;
  for (let i = 0; i < 10; i++) tickBoat(boat, strip);
  for (const tile of hullTiles(boat, boat.fineX, boat.fineY, boat.angle)) {
    assert.ok(tile % 0x8000 < 102, "hull never crosses the strip");
  }
});

const NORTH_EAST = 1280;

/** A boat with a half-tile square hull, so which tiles it covers is plain. */
function smallBoat(angle) {
  const boat = new Boat({ ...makeRaftInit(), hull: { offsetX: 0, offsetY: 0, width: 64, length: 64 }, angle });
  boat.heading = angle;
  boat.moveMode = BoatMoveMode.Full;
  boat.velocity = 192;
  return boat;
}

test("a boat blocked on one axis slides along the other at full length and keeps its speed (rsprox)", () => {
  // A wall east of x 102 that ends at y 106: the boat heading north-east slides north along it,
  // the blocked east-west part exactly 0, then takes up its full diagonal again once clear.
  const wall = (x, y) => x < 103 || y >= 106;
  const boat = smallBoat(NORTH_EAST);
  const full = angleToFineDelta(NORTH_EAST, 192);
  const moves = [];
  for (let i = 0; i < 8; i++) {
    const x = boat.fineX;
    const y = boat.fineY;
    const step = tickBoat(boat, wall);
    moves.push({ dx: boat.fineX - x, dy: boat.fineY - y, slid: step.slid, blocked: step.blocked });
  }
  const freeMove = { dx: full.dx, dy: full.dy, slid: false, blocked: false };
  const slide = { dx: 0, dy: full.dy, slid: true, blocked: false };
  assert.deepEqual(moves[0], freeMove, "free at first");
  const first = moves.findIndex((move) => move.slid);
  const last = moves.findLastIndex((move) => move.slid);
  assert.ok(first > 0 && last > first, "slides for several ticks along the wall");
  for (const move of moves.slice(first, last + 1)) assert.deepEqual(move, slide, "only the north part, at full length");
  assert.equal(boat.velocity, 192, "no way lost while sliding");
  assert.deepEqual(moves[last + 1], freeMove, "the full move again past the wall");
});

test("when either part alone would fit, the slide takes the north-south part (rsprox)", () => {
  const rock = (x, y) => !(x === 101 && y === 101);
  const boat = smallBoat(NORTH_EAST);
  const x = boat.fineX;
  const y = boat.fineY;
  assert.equal(tickBoat(boat, rock).slid, true);
  assert.equal(boat.fineX, x, "the east-west part is dropped");
  assert.equal(boat.fineY - y, angleToFineDelta(NORTH_EAST, 192).dy);
});

/** Loads the map squares round a tile with the real cache, restoring the region table after. */
function withRealMap(tiles, run) {
  const regions = new Map(RegionManager.regions);
  RegionManager.init();
  try {
    for (const [x, y] of tiles) RegionManager.loadMapFiles(x, y);
    return run();
  } finally {
    RegionManager.regions.clear();
    for (const [id, region] of regions) RegionManager.regions.set(id, region);
  }
}

function realRaft(x, y, angle, init = {}) {
  const boat = new Boat({ ...makeRaftInit(), fineX: Math.round(x * 128), fineY: Math.round(y * 128), angle, ...init });
  boat.heading = angle;
  boat.moveMode = BoatMoveMode.Full;
  boat.velocity = boat.baseSpeed;
  return boat;
}

function makeRaftInit() {
  const raft = makeRaft();
  return {
    entityIndex: raft.entityIndex, configId: 1, ownerPlayerId: 1, deckRegionX: 1200, deckRegionY: 1200,
    sizeX: 8, sizeZ: 8, hull: raft.hull, deckCentreX: 448, deckCentreY: 448, level: 0, fineX: raft.fineX, fineY: raft.fineY,
  };
}

test("blocked-flagged water is unsailable: jetty and bridge edges, not open sea", () => {
  withRealMap([[3047, 3203], [3114, 3186]], () => {
    const sailable = (x, y) => BoatManager.isSailable(x, y, 0);
    // Port Sarim: the water round the north jetty (y 3202-3204) and its seaward end (x 3051).
    for (const [x, y] of [[3046, 3201], [3051, 3203], [3046, 3205]]) assert.equal(sailable(x, y), false, `${x},${y} by the jetty`);
    // Wizards' Tower bridge: its railing columns x 3111 and 3116.
    for (const y of [3184, 3186, 3193]) {
      assert.equal(sailable(3111, y), false, `bridge west railing at y ${y}`);
      assert.equal(sailable(3116, y), false, `bridge east railing at y ${y}`);
    }
    for (const [x, y] of [[3055, 3203], [3106, 3186], [3120, 3186]]) assert.equal(sailable(x, y), true, `${x},${y} is open sea`);
  });
});

test("a raft can't sail over the Wizards' Tower bridge (user's capture: it crossed at y 3193.7)", () => {
  withRealMap([[3100, 3193], [3114, 3193]], () => {
    // The user's tsps recording sailed due east from (3100.4, 3193.7) straight over it; live
    // boats never get past x 3109 on its west side (rsprox 03838, 03836, 00983, 01009).
    const boat = realRaft(3100.4296875, 3193.6640625, EAST);
    for (let i = 0; i < 20; i++) tickBoat(boat, BoatManager.isSailable);
    for (const tile of hullTiles(boat, boat.fineX, boat.fineY, boat.angle)) {
      assert.ok(Math.floor(tile / 0x8000) < 3111, "hull stays west of the bridge");
    }
    assert.equal(boat.velocity, 0, "ran aground against it");
  });
});

test("a skiff heading east-north-east slides north along the Wizards' Tower bridge (rsprox 00983 ticks 376-381)", () => {
  withRealMap([[3108, 3186], [3114, 3190]], () => {
    // Live: from (3108.25, 3186.5) at angle 1408 the skiff moved (0, +1) a tick for 6 ticks,
    // x held at 3108.25, after moving (+2.25, +1) a tick before reaching the bridge.
    const boat = realRaft(3108.25, 3186.5, 1408, { configId: 2, hull: { offsetX: 0, offsetY: 0, width: 256, length: 640 }, baseSpeed: 320 });
    const startX = boat.fineX;
    for (let i = 0; i < 5; i++) {
      const y = boat.fineY;
      const step = tickBoat(boat, BoatManager.isSailable);
      assert.equal(step.slid, true, `tick ${i} slides`);
      assert.equal(boat.fineX, startX, "x held against the bridge");
      assert.equal(boat.fineY - y, angleToFineDelta(1408, 320).dy, "the full north part of a 2.5-tile move");
    }
  });
});

test("a raft can't sail onto the Port Sarim jetty (user's capture: it crossed at x 3045-3047)", () => {
  withRealMap([[3047, 3200], [3047, 3204]], () => {
    // The user's tsps recording sailed north from (3047.2, 3200.4) over the jetty at y 3202-3204.
    const boat = realRaft(3047.0, 3199.0, NORTH);
    for (let i = 0; i < 10; i++) tickBoat(boat, BoatManager.isSailable);
    for (const tile of hullTiles(boat, boat.fineX, boat.fineY, boat.angle)) {
      assert.ok(tile % 0x8000 < 3201, "hull stays south of the jetty");
    }
  });
});

test("reverse keeps the bow on the heading and backs up half a tile a tick, whatever the hull (rsprox)", () => {
  const boat = makeRaft(NORTH);
  boat.moveMode = BoatMoveMode.Reverse;
  assert.deepEqual(steps(boat, 3), [-64, -64, -64], "half a tile a tick whatever the hull");
  assert.equal(boat.angle, NORTH);
  boat.moveMode = BoatMoveMode.Full;
  assert.deepEqual(steps(boat, 4), [0, 64, 128, 192], "and gathers way forward again through a stop");
});

test("a quarter turn takes 4 ticks at 128 units a tick", () => {
  const boat = makeRaft(SOUTH);
  boat.moveMode = BoatMoveMode.Full;
  boat.heading = WEST;
  let ticks = 0;
  while (boat.angle !== WEST && ticks < 20) {
    assert.ok(tickBoat(boat, openSea).turned);
    ticks++;
  }
  assert.equal(ticks, 4);
});

test("a turning boat keeps sailing at its sail speed", () => {
  const boat = makeRaft(SOUTH);
  boat.moveMode = BoatMoveMode.Full;
  boat.heading = WEST;
  boat.velocity = 192;
  const startX = boat.fineX;
  const startY = boat.fineY;
  assert.ok(tickBoat(boat, openSea).turned);
  assert.ok(Math.abs(Math.hypot(boat.fineX - startX, boat.fineY - startY) - 192) <= 1);
});

test("the 1x3 raft hull covers 3 tiles facing north or east", () => {
  const boat = makeRaft(NORTH);
  assert.equal(hullTiles(boat, boat.fineX, boat.fineY, NORTH).size, 3);
  assert.equal(hullTiles(boat, boat.fineX, boat.fineY, EAST).size, 3);
});

test("the boat stops at the coast and can back off", () => {
  // Land starts at y = 102; the bow reaches it after sailing north.
  const coast = (_x, y) => y < 102;
  const boat = makeRaft(NORTH);
  boat.fineY = 100 * 128 + 64 - 128; // hull covers rows 98..100
  boat.moveMode = BoatMoveMode.Full;
  let blocked = false;
  for (let i = 0; i < 10 && !blocked; i++) {
    blocked = tickBoat(boat, coast).blocked;
  }
  assert.ok(blocked);
  for (const tile of hullTiles(boat, boat.fineX, boat.fineY, boat.angle)) {
    assert.ok(tile % 0x8000 < 102, "hull never overlaps land");
  }
  assert.ok(canOccupy(boat, boat.fineX, boat.fineY - 64, boat.angle, coast));
});

test("deck tiles project onto the world tile under the boat", () => {
  // Facing south (template orientation) the deck lane tile (3, 3) sits on the boat centre.
  const boat = makeRaft(SOUTH);
  assert.deepEqual(boat.deckTileToWorld(boat.deckBaseX + 3, boat.deckBaseY + 3), { x: 100, y: 100 });
  assert.deepEqual(boat.deckTileToWorld(boat.deckBaseX + 3, boat.deckBaseY + 4), { x: 100, y: 101 });
  // Turned north (half a turn), the tile ahead of the centre ends up behind it.
  const turned = makeRaft(NORTH);
  assert.deepEqual(turned.deckTileToWorld(turned.deckBaseX + 3, turned.deckBaseY + 4), { x: 100, y: 99 });
});

test("helm headings snap to the 16 directions", () => {
  const boat = makeRaft(NORTH);
  assert.equal(boat.helmHeadingToward(104, 100), EAST);
  assert.equal(boat.helmHeadingToward(100, 106), NORTH);
  assert.equal(boat.helmHeadingToward(94, 100), WEST);
  assert.equal(boat.helmHeadingToward(100, 100), undefined, "clicking the boat's own tile");
  // 18.4 degrees north of east rounds to the next 22.5-degree step (east-north-east).
  assert.equal(boat.helmHeadingToward(103, 101), 1408);
  // Measured from the exact centre: a boat 0.9 tiles into its tile heading for a tile due
  // north of that point stays north instead of drifting a step.
  boat.fineX = 100 * 128 + 115;
  assert.equal(boat.helmHeadingToward(100, 103), NORTH);
});

// A raft spec with the values ported from xrsps `boats.ts`.
const RAFT = {
  type: "raft",
  configId: 1,
  templateChunkX: 480,
  templateChunkY: 807,
  sizeX: 8,
  sizeZ: 8,
  hull: { offsetX: 0, offsetY: 0, width: 128, length: 384 },
  deckCentreX: 448,
  deckCentreY: 448,
  deckLevel: 1,
  walkableDeck: [{ x: 3, y: 2 }, { x: 3, y: 3 }, { x: 3, y: 4 }],
  boardingTile: { x: 3, y: 4 },
  locs: [],
};

const AT_SEA = { fineX: 100 * 128 + 64, fineY: 100 * 128 + 64, level: 0, angle: NORTH };

function aboard(boat, dx, dy) {
  const deck = BoatManager.getDeck(boat);
  return { getArea: () => deck, getLocation: () => new Location(boat.deckBaseX + dx, boat.deckBaseY + dy, 0) };
}

test("only the boat type's walkable tiles are open on the deck", () => {
  const boat = BoatManager.spawn(1, RAFT, AT_SEA);
  try {
    const deck = BoatManager.getDeck(boat);
    const clip = (dx, dy, z = 0) => RegionManager.getClipping(boat.deckBaseX + dx, boat.deckBaseY + dy, z, deck);
    assert.equal(clip(3, 2), 0);
    assert.equal(clip(3, 4), 0);
    assert.equal(clip(2, 3), RegionManager.BLOCKED_TILE);
    assert.equal(clip(3, 5), RegionManager.BLOCKED_TILE);
    assert.equal(clip(3, 3, 1), RegionManager.BLOCKED_TILE, "everyone aboard stands on level 0");
    assert.ok(BoatManager.isDeckTile(boat.deckBaseX, boat.deckBaseY));
  } finally {
    BoatManager.dispose(boat);
  }
});

test("each boat gets its own deck scene and entity index, freed on dispose", () => {
  const first = BoatManager.spawn(1, RAFT, AT_SEA);
  const second = BoatManager.spawn(2, RAFT, AT_SEA);
  assert.notEqual(first.entityIndex, second.entityIndex);
  assert.notEqual(first.deckBaseX, second.deckBaseX);
  BoatManager.dispose(first);
  assert.equal(BoatManager.getBoat(first.entityIndex), undefined);
  const third = BoatManager.spawn(3, RAFT, AT_SEA);
  // As live (a boat swapped at the shipyard went 970 -> 972): a new boat takes a new index, so
  // viewers can despawn the old and spawn the new in one update.
  assert.notEqual(third.entityIndex, first.entityIndex, "the index just freed isn't reused at once");
  BoatManager.dispose(second);
  BoatManager.dispose(third);
});

test("an actor on a deck is aboard that boat, and their root tile is the world tile under them", () => {
  const boat = BoatManager.spawn(1, RAFT, { ...AT_SEA, angle: SOUTH });
  try {
    const sailor = aboard(boat, 3, 4);
    assert.equal(BoatManager.getBoatAboard(sailor), boat);
    const root = BoatManager.rootLocation(sailor);
    assert.deepEqual([root.getX(), root.getY(), root.getZ()], [100, 101, 0]);

    const onLand = { getArea: () => null, getLocation: () => new Location(3200, 3200, 0) };
    assert.equal(BoatManager.getBoatAboard(onLand), undefined);
    assert.equal(BoatManager.rootLocation(onLand).getX(), 3200);
  } finally {
    BoatManager.dispose(boat);
  }
  assert.equal(BoatManager.getBoatAboard(aboard(boat, 3, 4)), undefined, "a disposed boat has no one aboard");
});

// --- World-entity packets, read the way client/network/packet/ServerBinaryDecoder.ts reads them.

const {
  encodeRebuildWorldEntity,
  encodeWorldEntityInfo,
} = require("../dist/net/protocol/ClientProtocol");
const { WorldEntitySync } = require("../dist/game/content/sailing/WorldEntitySync");

function reader(buffer, offset) {
  let at = offset;
  return {
    u8: () => buffer[at++],
    i8: () => buffer.readInt8(at++),
    u16: () => { const v = buffer.readUInt16BE(at); at += 2; return v; },
    i16: () => { const v = buffer.readInt16BE(at); at += 2; return v; },
    i32: () => { const v = buffer.readInt32BE(at); at += 4; return v; },
    done: () => at >= buffer.length,
    at: () => at,
  };
}

function readPosition(r) {
  const flags = r.u8();
  const typed = (shift) => {
    const width = (flags >> shift) & 3;
    return width === 3 ? r.i32() : width === 2 ? r.i16() : width === 1 ? r.i8() : 0;
  };
  return { x: typed(0), y: typed(2), z: typed(4), orientation: typed(6) };
}

/** Decodes WORLDENTITY_INFO (opcode, u8 length, payload). */
function decodeWorldEntityInfo(packet) {
  assert.equal(packet[0], 143);
  const r = reader(packet, 2);
  const count = r.u8();
  const updates = [];
  for (let i = 0; i < count; i++) {
    const updateType = r.u8();
    const update = { updateType };
    if (updateType >= 2) update.delta = readPosition(r);
    if (updateType !== 0) assert.equal(r.u8(), 0, "no mask");
    updates.push(update);
  }
  const spawns = [];
  while (!r.done()) {
    const spawn = { entityIndex: r.u16(), sizeX: r.u8(), sizeZ: r.u8(), configId: r.u16() };
    spawn.position = readPosition(r);
    spawn.drawMode = r.u8();
    assert.equal(r.u8(), 0, "no mask");
    spawns.push(spawn);
  }
  return { updates, spawns };
}

test("WORLDENTITY_INFO packs updates and spawns the way the client reads them", () => {
  const packet = encodeWorldEntityInfo(
    [{ updateType: 2, delta: { x: 64, y: 0, z: -300, orientation: 128 } }, { updateType: 1 }, { updateType: 0 }],
    [{ entityIndex: 3000, sizeX: 8, sizeZ: 8, configId: 1, drawMode: 0, position: { x: 393472, y: 0, z: 382400, orientation: 1024 } }],
  );
  assert.equal(packet[1], packet.length - 2, "u8 length");
  assert.deepEqual(decodeWorldEntityInfo(packet), {
    updates: [
      { updateType: 2, delta: { x: 64, y: 0, z: -300, orientation: 128 } },
      { updateType: 1 },
      { updateType: 0 },
    ],
    spawns: [{ entityIndex: 3000, sizeX: 8, sizeZ: 8, configId: 1, drawMode: 0, position: { x: 393472, y: 0, z: 382400, orientation: 1024 } }],
  });
});

test("REBUILD_WORLDENTITY carries the deck scene the way the client reads it", () => {
  const chunks = Array.from({ length: 4 }, () => Array.from({ length: 13 }, () => new Array(13).fill(-1)));
  chunks[1][6][6] = 0x1234567;
  const packet = encodeRebuildWorldEntity(3000, 1, 8, 8, 1200, 1216, chunks, [[1, 2, 3, 4]]);
  assert.equal(packet[0], 142);
  assert.equal(packet.readUInt16BE(1), packet.length - 3, "u16 length");
  const r = reader(packet, 3);
  assert.deepEqual(
    [r.u16(), r.u16(), r.u8(), r.u8(), r.u16(), r.u16(), r.u16(), r.u8(), r.u16(), r.u16(), r.u8()],
    [3000, 1, 8, 8, 1200, 1216, 1216, 0, 1200, 1, 0],
    "entity, config, size, zone, regionY, force reload, regionX, xtea count, build areas",
  );
  // 4 x 13 x 13 presence bits, plus 26 bits for the one chunk, MSB first.
  let bit = r.at() * 8;
  const readBits = (count) => {
    let value = 0;
    for (let i = 0; i < count; i++, bit++) value = (value << 1) | ((packet[bit >> 3] >> (7 - (bit & 7))) & 1);
    return value;
  };
  const found = [];
  for (let plane = 0; plane < 4; plane++) {
    for (let x = 0; x < 13; x++) {
      for (let y = 0; y < 13; y++) {
        if (readBits(1)) found.push([plane, x, y, readBits(26)]);
      }
    }
  }
  assert.deepEqual(found, [[1, 6, 6, 0x1234567]]);
  const keys = reader(packet, Math.ceil(bit / 8));
  assert.deepEqual([keys.i32(), keys.i32(), keys.i32(), keys.i32()], [1, 2, 3, 4]);
  assert.ok(keys.done());
});

function viewer(x, y) {
  const player = { location: new Location(x, y, 0) };
  player.getLocation = () => player.location;
  player.getArea = () => player.area ?? null;
  return player;
}

test("a viewer is sent a boat in range, its moves, and its removal once out of range", () => {
  const boat = BoatManager.spawn(1, { ...RAFT, locs: [{ id: 59554, x: 3, y: 4, level: 1, shape: 10, rotation: 0 }] }, AT_SEA);
  try {
    const watcher = viewer(boat.tileX + 10, boat.tileY);

    const first = WorldEntitySync.flush(watcher);
    assert.deepEqual(first.map((packet) => packet[0]), [142, 143, 134], "deck scene, spawn, then the deck loc (LOC_ADD_CHANGE)");
    const spawned = decodeWorldEntityInfo(first[1]);
    assert.deepEqual(spawned.updates, []);
    assert.equal(spawned.spawns[0].entityIndex, boat.entityIndex);
    assert.deepEqual(spawned.spawns[0].position, { x: boat.fineX, y: 0, z: boat.fineY, orientation: boat.angle });

    assert.deepEqual(WorldEntitySync.flush(watcher), [], "nothing to send while the boat is still");

    // A deck loc changed (a facility built) reaches a viewer who already has the boat, once;
    // a viewer who gets the boat later has it in the boat's locs.
    BoatManager.setDeckLoc(boat, { id: 59682, x: 3, y: 4, level: 1, shape: 10, rotation: 1 });
    assert.deepEqual(WorldEntitySync.flush(watcher).map((packet) => packet[0]), [134]);
    assert.deepEqual(WorldEntitySync.flush(watcher), []);
    const later = viewer(boat.tileX + 10, boat.tileY);
    assert.deepEqual(WorldEntitySync.flush(later).map((packet) => packet[0]), [142, 143, 134]);
    assert.deepEqual(WorldEntitySync.flush(later), []);

    boat.fineY += 64;
    assert.deepEqual(decodeWorldEntityInfo(WorldEntitySync.flush(watcher)[0]).updates,
      [{ updateType: 2, delta: { x: 0, y: 0, z: 64, orientation: 0 } }]);

    watcher.location = new Location(boat.tileX + 40, boat.tileY, 0);
    assert.deepEqual(decodeWorldEntityInfo(WorldEntitySync.flush(watcher)[0]).updates, [{ updateType: 0 }]);
    assert.deepEqual(WorldEntitySync.flush(watcher), []);
  } finally {
    BoatManager.dispose(boat);
  }
});

test("a boat is sent as the viewer's own, another player's or nobody's", () => {
  const drawModeFor = (index, boat) => {
    const watcher = { ...viewer(boat.tileX + 10, boat.tileY), getIndex: () => index };
    return decodeWorldEntityInfo(WorldEntitySync.flush(watcher).find((packet) => packet[0] === 143)).spawns[0].drawMode;
  };
  const sailed = BoatManager.spawn(7, RAFT, AT_SEA);
  try {
    assert.equal(drawModeFor(7, sailed), 2, "its owner's");
    assert.equal(drawModeFor(8, sailed), 1, "another player's");
  } finally {
    BoatManager.dispose(sailed);
  }
  const moored = BoatManager.spawn(-1, RAFT, AT_SEA);
  moored.mooredFor = 7;
  try {
    assert.equal(drawModeFor(7, moored), 2, "left at its mooring");
  } finally {
    BoatManager.dispose(moored);
  }
  const ship = BoatManager.spawnStatic(-1, RAFT, AT_SEA);
  try {
    assert.equal(drawModeFor(7, ship), 0, "a ship that is nobody's");
  } finally {
    BoatManager.dispose(ship);
  }
});

test("a late viewer of a fixed ship is sent its changed locs, each as it is now", () => {
  const loc = (id, x, y = 4) => ({ id, x, y, level: 1, shape: 10, rotation: 0 });
  // The template draws 100 and 101; 200 is the ship's own addition, sent to every viewer.
  const ship = { ...RAFT, locs: [loc(100, 1), loc(101, 2), loc(200, 3)], syncLocs: [loc(200, 3)] };
  const boat = BoatManager.spawnStatic(-1, ship, AT_SEA);
  const sentTo = (watcher) => WorldEntitySync.flush(watcher).slice(2)
    .map((packet) => (packet[0] === 134 ? packet.readUInt16BE(2) : `removed ${packet.readUInt16BE(2) - boat.deckBaseX}`));
  try {
    const early = viewer(boat.tileX + 10, boat.tileY);
    assert.deepEqual(sentTo(early), [200], "the template's own locs are not sent");
    BoatManager.setDeckLoc(boat, loc(110, 1));
    BoatManager.setDeckLoc(boat, loc(111, 1));
    // A floor decoration beside it on the tile.
    BoatManager.setDeckLoc(boat, { ...loc(112, 1), shape: 22 });
    BoatManager.removeDeckLoc(boat, loc(101, 2));
    BoatManager.setDeckLoc(boat, loc(201, 3));
    // Swapped without being queued for those who see the ship, as a sail cloth's options are.
    BoatManager.updateDeckLoc(boat, loc(202, 3));
    assert.deepEqual(sentTo(viewer(boat.tileX + 10, boat.tileY)), [202, 111, 112, "removed 2"]);
  } finally {
    BoatManager.dispose(boat);
  }
});

test("an owner-only boat, and anyone aboard it, is shown only to its owner", () => {
  const boat = BoatManager.spawn(1, RAFT, AT_SEA);
  try {
    boat.ownerOnly = true;
    const owner = viewer(boat.tileX + 2, boat.tileY);
    owner.getIndex = () => 1;
    const other = viewer(boat.tileX + 2, boat.tileY);
    other.getIndex = () => 2;
    assert.equal(decodeWorldEntityInfo(WorldEntitySync.flush(owner)[1]).spawns[0].entityIndex, boat.entityIndex);
    assert.deepEqual(WorldEntitySync.flush(other), []);
    const aboard = { getArea: () => BoatManager.getDeck(boat) };
    assert.equal(BoatManager.canSeeAboard(owner, aboard), true);
    assert.equal(BoatManager.canSeeAboard(other, aboard), false);
    assert.equal(BoatManager.canSeeAboard(other, { getArea: () => null }), true);
  } finally {
    BoatManager.dispose(boat);
  }
});

test("the boat a player is on is always sent, and a disposed boat is removed", () => {
  const boat = BoatManager.spawn(1, RAFT, AT_SEA);
  const sailor = viewer(0, 0);
  sailor.area = BoatManager.getDeck(boat);
  sailor.location = new Location(boat.deckBaseX + 3, boat.deckBaseY + 4, 0);
  assert.equal(decodeWorldEntityInfo(WorldEntitySync.flush(sailor)[1]).spawns[0].entityIndex, boat.entityIndex);
  BoatManager.dispose(boat);
  sailor.area = null;
  assert.deepEqual(decodeWorldEntityInfo(WorldEntitySync.flush(sailor)[0]).updates, [{ updateType: 0 }]);
});

// --- Player sync and visibility across the deck boundary.

const { encodePlayerSync, createPlayerSyncState } = require("../dist/net/protocol/ClientProtocol");

function bitsOf(buffer) {
  return [...buffer].map((byte) => byte.toString(2).padStart(8, "0")).join("");
}

test("adding a player on a deck writes their boat as the world view", () => {
  const syncBits = (worldView) => {
    const self = { index: 1, x: 3200, y: 3200, level: 0, appearance: Buffer.alloc(1) };
    const sailor = { index: 2, x: 9624, y: 9636, level: 0, appearance: Buffer.alloc(1), worldView };
    const packet = encodePlayerSync(1, 3152, 3152, 1, [self, sailor], createPlayerSyncState(1, self));
    return bitsOf(packet.subarray(3 + 12)); // opcode + length, then the 12-byte header
  };
  const ashore = syncBits(undefined);
  const aboard = syncBits(3000);
  let at = 0;
  while (ashore[at] === aboard[at]) at++;
  assert.equal(ashore[at], "0", "the no-world-view bit");
  assert.equal(aboard.slice(at, at + 17), "1" + (3000).toString(2).padStart(16, "0"));
  assert.equal(aboard.slice(at + 17), ashore.slice(at + 1), "nothing else changes");
});

test("people aboard count as being in the main world, where the boat is", () => {
  const boat = BoatManager.spawn(1, RAFT, { ...AT_SEA, angle: SOUTH });
  try {
    const sailor = aboard(boat, 3, 4);
    sailor.getPrivateArea = () => BoatManager.getDeck(boat);
    assert.equal(BoatManager.syncArea(sailor), null);
    const { PrivateArea } = require("../dist/game/model/areas/impl/PrivateArea");
    const house = new (class House extends PrivateArea {})();
    assert.equal(BoatManager.syncArea({ getPrivateArea: () => house }), house, "other private areas are unchanged");
    // A viewer 10 tiles from the boat sees the sailor; one 20 tiles away does not.
    const root = BoatManager.rootLocation(sailor);
    assert.ok(root.isViewableFromWithin(new Location(110, 101, 0), 15));
    assert.ok(!root.isViewableFromWithin(new Location(121, 101, 0), 15));
  } finally {
    BoatManager.dispose(boat);
  }
});

test("NPC_INFO carries the tile new NPCs are placed from (the root tile when aboard)", () => {
  const { encodeNpcSync, createNpcSyncState } = require("../dist/net/protocol/ClientProtocol");
  const packet = encodeNpcSync(7, { x: 3074, y: 2987, level: 0 }, [], createNpcSyncState());
  assert.equal(packet[0], 21);
  // opcode, u16 length, then loop cycle (4), large (1), root tile x and y, sync length.
  assert.equal(packet.readInt32BE(3), 7);
  assert.equal(packet.readUInt16BE(8), 3074);
  assert.equal(packet.readUInt16BE(10), 2987);
  assert.equal(packet.readUInt16BE(12), packet.length - 14);
});

test("a boat deck counts as the main world; other private areas don't", () => {
  const { PrivateArea } = require("../dist/game/model/areas/impl/PrivateArea");
  class House extends PrivateArea {}
  assert.equal(new House().countsAsMainWorld(), false);
  const boat = BoatManager.spawn(1, RAFT, AT_SEA);
  try {
    assert.equal(BoatManager.getDeck(boat).countsAsMainWorld(), true);
  } finally {
    BoatManager.dispose(boat);
  }
});

test("SET_HEADING decodes to one of the 16 helm headings", () => {
  const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
  assert.deepEqual(decodeClientPackets(Buffer.from([214, 9])), [{ type: "set_heading", heading: 9 }]);
  assert.deepEqual(decodeClientPackets(Buffer.from([214, 0xff])), [{ type: "set_heading", heading: 15 }]);
});

test("only the player at the helm steers, by heading or by clicking", () => {
  const boat = BoatManager.spawn(1, RAFT, AT_SEA);
  try {
    const sailor = { ...aboard(boat, 3, 4), getIndex: () => 7 };
    BoatManager.setHelmHeading(sailor, 4);
    assert.equal(boat.heading, NORTH, "not at the helm");
    assert.equal(BoatManager.steerToward(sailor, 110, 100), false);

    boat.helmPlayerId = 7;
    BoatManager.setHelmHeading(sailor, 4);
    assert.equal(boat.heading, WEST);
    assert.equal(BoatManager.steerToward(sailor, boat.tileX + 10, boat.tileY), true);
    assert.equal(boat.heading, EAST, "a click east of the boat");
    assert.equal(BoatManager.steerToward(sailor, boat.deckBaseX + 3, boat.deckBaseY + 1), true);
    assert.equal(boat.heading, EAST, "a deck click at the helm neither steers nor walks");
  } finally {
    BoatManager.dispose(boat);
  }
});

// --- Lifecycle: every way on and off a boat.

const { Sailing } = require("../dist/game/content/sailing/Sailing");
const { Mobile } = require("../dist/game/entity/impl/Mobile");
const { Inventory } = require("../dist/game/model/container/impl/Inventory");
const { Item } = require("../dist/game/model/Item");
const { ItemDefinition } = require("../dist/game/definition/ItemDefinition");
const { emptySailingState, normalizeSailingState } = require("../dist/game/content/sailing/SailingState");
const cargo = require("../plugins/skills/sailing/Cargo.Sailing");
const { boatName } = require("../plugins/skills/sailing/SailingContent.Sailing");

const ITEM_NAMES = {
  995: "Coins", 2: "Steel cannonball", 385: "Shark", 8794: "Saw", 31964: "Repair kit",
  31986: "Captain's log", 7534: "Fishbowl helmet", 7535: "Diving apparatus",
  32435: "Crate of adamantite ore",
};
const STACKABLE = new Set([995, 2, 32044, 4820, 1939]);
ItemDefinition.forId = (id) => ({
  getId: () => id,
  getName: () => ITEM_NAMES[id] ?? "Coins",
  isStackable: () => STACKABLE.has(id),
  isNoted: () => false,
  unNote: () => id,
  getExamine: () => `It's a ${ITEM_NAMES[id]}.`,
});

const DOCK = { id: "port_sarim", mooring: { fineX: 3074 * 128 + 64, fineY: 2987 * 128 + 64, level: 0, angle: NORTH }, landing: { x: 3069, y: 2987, z: 0 } };
Sailing.initialize();
Sailing.registerBoatType(RAFT);
Sailing.registerDock(DOCK);

let nextIndex = 100;
/** A player built on the real Mobile prototype, so teleports run through moveTo's listeners. */
function sailor(sailing = emptySailingState()) {
  const player = Object.create(Mobile.prototype);
  const index = nextIndex++;
  const messages = [];
  let location = new Location(3069, 2987, 0);
  Object.assign(player, {
    messages,
    getHitpoints: () => 10,
    getIndex: () => index,
    isPlayer: () => true,
    isNpc: () => false,
    getAsPlayer: () => player,
    getUsername: () => "alice", getDisplayName: () => "alice",
    sendMessage: (message) => messages.push(message),
    getLocation: () => location,
    setLocation: (next) => { location = next; return player; },
    getMovementQueue: () => ({ reset() {}, handleRegionChange() {} }),
    setNeedsPlacement() {},
    setResetMovementQueue() {},
    setMobileInteraction() {},
    getSailing: () => sailing,
    setSailing: (next) => { sailing = next; },
    // Message boxes (dialogue chains) land in `boxes`.
    boxes: [],
    // Shows the first entry, as the real manager does (a box logs its own chat line).
    getDialogueManager: () => ({ startDialogues: (chain) => { player.boxes.push(chain); chain.getDialogues().get(0).send(player); } }),
    // Spam lines (sendTypedMessage) land in `messages` too, after `spam: `.
    getPacketSender: () => new Proxy({}, {
      get: (_t, key, proxy) => key === "sendTypedMessage" ? (_type, text) => { messages.push(`spam: ${text}`); return proxy; } : () => proxy,
    }),
  });
  player.inventory = new Inventory(player);
  player.inventory.resetItems();
  player.getInventory = () => player.inventory;
  return player;
}

function tileOf(player) {
  const location = player.getLocation();
  return [location.getX(), location.getY(), location.getZ()];
}

test("removing an exact owned boat drops its cargo and save record, preserving other slots and shared tools", () => {
  const player = sailor();
  const kept = Sailing.giveBoat(player, "raft", DOCK.id);
  const removed = Sailing.giveBoat(player, "raft", DOCK.id);
  removed.cargo.push({ id: 995, amount: 100 });
  removed.parts.hull = 1;
  kept.cargo.push({ id: 995, amount: 20 });
  player.getSailing().tools.push(8794);
  const before = JSON.stringify(kept);
  assert.equal(typeof Sailing.removeOwnedBoat, "function", "owned-boat disposal is a core lifecycle operation");
  assert.equal(Sailing.removeOwnedBoat(sailor(), removed), false, "another player cannot delete the owner's record");
  assert.equal(Sailing.removeOwnedBoat(player, { ...removed }), false, "a matching slot is not the owned object");
  assert.equal(Sailing.removeOwnedBoat(player, removed), true);
  assert.equal(Sailing.removeOwnedBoat(player, removed), false, "disposal is once-only");
  assert.deepEqual(player.getSailing().boats, [kept]);
  assert.equal(JSON.stringify(kept), before);
  assert.deepEqual(removed.cargo, [], "a retained delayed cargo callback cannot reclaim destroyed items");
  const saved = normalizeSailingState(JSON.parse(JSON.stringify(player.getSailing())));
  assert.deepEqual(saved.boats, [kept]);
  assert.equal(saved.activeBoatSlot, kept.slot);
  assert.deepEqual(saved.tools, [8794]);
});

test("owned-boat disposal rejects a stale object after its slot is replaced", () => {
  const player = sailor();
  const old = Sailing.giveBoat(player, "raft", DOCK.id);
  const replacement = { ...old, cargo: [{ id: 995, amount: 25 }] };
  player.getSailing().boats[0] = replacement;
  assert.equal(typeof Sailing.removeOwnedBoat, "function");
  assert.equal(Sailing.removeOwnedBoat(player, old), false);
  assert.equal(player.getSailing().boats[0], replacement);
  assert.deepEqual(replacement.cargo, [{ id: 995, amount: 25 }]);
});

test("owned-boat disposal preserves its owner's replacement private area when they already left the deck", () => {
  const { PrivateArea } = require("../dist/game/model/areas/impl/PrivateArea");
  const player = sailor(), boat = Sailing.giveBoat(player, "raft", DOCK.id);
  Sailing.board(player, DOCK.id);
  const instance = Sailing.instanceFor(player);
  const replacement = new (class extends PrivateArea {})();
  replacement.enter(player);
  player.setLocation(new Location(3200, 3200, 0));
  assert.equal(Sailing.removeOwnedBoat(player, boat), true);
  assert.equal(BoatManager.getBoat(instance.entityIndex), undefined);
  assert.equal(player.getArea(), replacement);
  assert.deepEqual(tileOf(player), [3200, 3200, 0]);
  replacement.leave(player, false);
});

// rsprox captures (the user's boat-docking and pandemonium-gangplank recordings): a boat's world
// entity stays after its owner's Disembark, and is deleted on the tick they choose another boat.
test("a boat stays moored where its owner stepped off, with nobody aboard, for them alone", () => {
  const owner = sailor(), other = sailor();
  const owned = Sailing.giveBoat(owner, "raft", DOCK.id);
  try {
    assert.equal(Sailing.mooredBoat(owner), undefined, "a docked boat never boarded isn't in the world");
    Sailing.board(owner, DOCK.id);
    const instance = Sailing.instanceAboard(owner);
    assert.equal(Sailing.mooredBoat(owner), undefined);
    assert.equal(Sailing.disembark(owner, DOCK.id), null);
    const moored = Sailing.mooredBoat(owner);
    assert.ok(moored, "the boat is left at the dock");
    assert.equal(BoatManager.getBoat(instance.entityIndex), undefined, "the boat sailed is gone");
    assert.equal(BoatManager.getBoat(moored.entityIndex), moored);
    assert.deepEqual(
      [moored.fineX, moored.fineY, moored.level, moored.angle, moored.configId],
      [instance.fineX, instance.fineY, instance.level, instance.angle, instance.configId],
      "in the same place, the same boat",
    );
    assert.deepEqual(owned.location, { kind: "docked", dock: DOCK.id, at: { fineX: moored.fineX, fineY: moored.fineY, level: 0, angle: moored.angle } });
    assert.equal(BoatManager.canSeeBoat(owner, moored), true);
    assert.equal(BoatManager.canSeeBoat(other, moored), false, "nobody else is shown it");
    assert.deepEqual(BoatManager.getDeck(moored).getPlayers(), [], "nobody is aboard");
    assert.equal(moored.ownerPlayerId, -1, "it is nobody's boat at sea");
    assert.equal(Sailing.instanceFor(owner), undefined, "and not a boat its owner is sailing");
    assert.deepEqual(tileOf(owner), [DOCK.landing.x, DOCK.landing.y, DOCK.landing.z]);
    // It stays put, tick after tick.
    for (let tick = 0; tick < 5; tick++) BoatManager.tick();
    assert.equal(Sailing.mooredBoat(owner), moored);
    assert.deepEqual([moored.fineX, moored.fineY], [instance.fineX, instance.fineY]);

    // Boarding again builds the boat in the same place and takes the moored one away.
    assert.equal(Sailing.board(owner, DOCK.id), null);
    const again = Sailing.instanceAboard(owner);
    assert.equal(Sailing.mooredBoat(owner), undefined);
    assert.equal(BoatManager.getBoat(moored.entityIndex) === moored, false);
    assert.deepEqual([again.fineX, again.fineY, again.angle], [instance.fineX, instance.fineY, instance.angle]);
    assert.equal(BoatManager.all().filter((boat) => boat.mooredFor === owner.getIndex()).length, 0);
  } finally {
    Sailing.onLogout(owner);
  }
});

test("a moored boat leaves the world when its owner boards another boat, logs out, or the boat is no longer docked there", () => {
  const mooredCount = (player) => BoatManager.all().filter((boat) => boat.mooredFor === player.getIndex()).length;
  const moor = () => {
    const player = sailor();
    const owned = Sailing.giveBoat(player, "raft", DOCK.id);
    Sailing.board(player, DOCK.id);
    Sailing.disembark(player, DOCK.id);
    assert.equal(mooredCount(player), 1);
    return { player, owned };
  };

  // Another boat boarded: one boat of theirs in the world, the one they are on.
  {
    const { player, owned } = moor();
    const second = Sailing.giveBoat(player, "raft", DOCK.id);
    assert.equal(Sailing.board(player, DOCK.id, second.slot), null);
    assert.equal(mooredCount(player), 0);
    assert.equal(Sailing.ownedOf(Sailing.instanceAboard(player)), second);
    // Stepping off that one moors it instead.
    Sailing.disembark(player, DOCK.id);
    assert.equal(mooredCount(player), 1);
    assert.equal(owned.location.kind, "docked");
    Sailing.onLogout(player);
    assert.equal(mooredCount(player), 0, "logging out takes it away");
  }
  // Recovered to another port by a shipwright.
  {
    const { player, owned } = moor();
    owned.location = { kind: "docked", dock: "elsewhere" };
    BoatManager.tick();
    assert.equal(mooredCount(player), 0);
    assert.equal(Sailing.mooredBoat(player), undefined);
  }
  // Lost at sea (Summon Boat's failure, a capsize written by content).
  {
    const { player, owned } = moor();
    owned.location = { kind: "sunk" };
    BoatManager.tick();
    assert.equal(mooredCount(player), 0);
  }
  // Sold or replaced.
  {
    const { player, owned } = moor();
    assert.equal(Sailing.removeOwnedBoat(player, owned), true);
    BoatManager.tick();
    assert.equal(mooredCount(player), 0);
  }
  // A part changed ashore (the shipyard): the boat is rebuilt as it is now, in the same place.
  {
    const { player, owned } = moor();
    const before = Sailing.mooredBoat(player);
    BoatManager.tick();
    assert.equal(Sailing.mooredBoat(player), before, "unchanged, it is left alone");
    owned.parts.hull = 1;
    BoatManager.tick();
    const rebuilt = Sailing.mooredBoat(player);
    assert.ok(rebuilt && rebuilt !== before);
    assert.equal(BoatManager.getBoat(before.entityIndex) === before, false);
    assert.deepEqual([rebuilt.fineX, rebuilt.fineY, rebuilt.angle], [before.fineX, before.fineY, before.angle]);
    assert.equal(mooredCount(player), 1);
    BoatManager.tick();
    assert.equal(Sailing.mooredBoat(player), rebuilt);
    // A boarding that finds no room at sea leaves it where it is.
    const spawn = BoatManager.spawn;
    BoatManager.spawn = () => undefined;
    try {
      assert.equal(Sailing.board(player, DOCK.id), "There's no room at sea right now.");
    } finally {
      BoatManager.spawn = spawn;
    }
    assert.equal(Sailing.mooredBoat(player), rebuilt);
    Sailing.onLogout(player);
  }
  // A second disembark never leaves two.
  {
    const { player } = moor();
    Sailing.board(player, DOCK.id);
    Sailing.disembark(player, DOCK.id);
    assert.equal(mooredCount(player), 1);
    Sailing.onLogout(player);
  }
});

test("a moored boat is synced to its owner only", () => {
  const owner = sailor(), other = sailor();
  Sailing.giveBoat(owner, "raft", DOCK.id);
  Sailing.board(owner, DOCK.id);
  Sailing.disembark(owner, DOCK.id);
  const moored = Sailing.mooredBoat(owner);
  try {
    const inView = (player) => WorldEntitySync.boatsInView(player).includes(moored);
    assert.equal(inView(owner), true);
    assert.equal(inView(other), false);
  } finally {
    Sailing.onLogout(owner);
  }
});

/** Runs `run` with sailing-domain events collected as [name, payload]. */
function withSailingEvents(run) {
  const { PluginManager } = require("../dist/plugins/PluginManager");
  const original = PluginManager.emitCustomEvent;
  const emitted = [];
  PluginManager.emitCustomEvent = (name, payload) => { if (name.startsWith("sailing:")) emitted.push([name, payload]); };
  try {
    return run(emitted);
  } finally {
    PluginManager.emitCustomEvent = original;
  }
}

test("a guest boards a friend's boat only while its owner is aboard it at that dock, with room", () => {
  const owner = sailor(), guest = sailor(), second = sailor();
  Sailing.giveBoat(owner, "raft", DOCK.id);
  try {
    assert.equal(Sailing.boardAsGuest(guest, owner, DOCK.id, 2), "not-aboard", "the owner is ashore");
    assert.equal(Sailing.boardAsGuest(owner, owner, DOCK.id, 2), "not-aboard", "nobody is their own guest");
    Sailing.board(owner, DOCK.id);
    const instance = Sailing.instanceAboard(owner);
    assert.equal(Sailing.boardAsGuest(owner, owner, DOCK.id, 2), "aboard");
    assert.equal(Sailing.boardAsGuest(guest, owner, "nowhere", 2), "not-here", "another dock");
    assert.equal(Sailing.guestRefusal(guest, owner, DOCK.id, 2), null);
    assert.equal(guest.getArea() ?? null, null, "asking doesn't board");

    withSailingEvents((emitted) => {
      assert.equal(Sailing.boardAsGuest(guest, owner, DOCK.id, 2), null);
      assert.deepEqual(emitted.map(([name]) => name), ["sailing:guest-boarded"], "not an owner's boarding");
      assert.equal(emitted[0][1].player, guest);
      assert.equal(emitted[0][1].owner, owner);
      assert.equal(emitted[0][1].owned, Sailing.activeBoat(owner));
    });
    assert.equal(BoatManager.getBoatAboard(guest), instance);
    assert.equal(Sailing.guestBoat(guest), instance);
    assert.equal(Sailing.guestBoat(owner), undefined);
    assert.equal(Sailing.instanceAboard(guest), undefined, "a guest is never the boat's captain");
    assert.equal(Sailing.ownerOf(instance), owner);
    assert.deepEqual(Sailing.guestsOf(instance), [guest]);
    assert.deepEqual(tileOf(guest), tileOf(owner), "both stand on the boarding tile");
    assert.deepEqual(guest.getSailing().returnPoint, DOCK.landing);
    assert.equal(guest.getSailing().activeBoatSlot, null, "their own boats are untouched");

    assert.equal(Sailing.boardAsGuest(second, owner, DOCK.id, 2), "full", "a raft holds two players");
    assert.equal(Sailing.boardAsGuest(guest, owner, DOCK.id, 5), "aboard");

    // Sailed away from the dock, the boat can't be boarded or stepped off there.
    const { fineX } = instance;
    instance.fineX += 40 * 128;
    assert.equal(Sailing.boardAsGuest(second, owner, DOCK.id, 5), "not-here");
    assert.equal(Sailing.disembarkGuest(guest, DOCK.id), "You can't disembark here.");
    instance.fineX = fineX;

    // Next to a port the boat never docked at (a level-gated one, say), a guest can't step off.
    const NEARBY = { id: "guest_test_nearby", mooring: DOCK.mooring, landing: { x: DOCK.landing.x + 3, y: DOCK.landing.y, z: 0 } };
    Sailing.registerDock(NEARBY);
    assert.equal(Sailing.disembarkGuest(guest, NEARBY.id), "You can't disembark here.");
    assert.equal(Sailing.guestBoat(guest), instance, "still aboard");
    assert.deepEqual(guest.getSailing().returnPoint, DOCK.landing, "and nothing was recorded");

    withSailingEvents((emitted) => {
      assert.equal(Sailing.disembarkGuest(guest, DOCK.id), null);
      assert.deepEqual(emitted.map(([name, payload]) => [name, payload.reason]), [["sailing:guest-left", "disembark"]]);
    });
    assert.equal(guest.getArea() ?? null, null);
    assert.deepEqual(tileOf(guest), [DOCK.landing.x, DOCK.landing.y, DOCK.landing.z]);
    assert.equal(Sailing.instanceAboard(owner), instance, "the boat stays with its owner");
    assert.equal(Sailing.activeBoat(owner).location.kind, "at_sea");
  } finally {
    Sailing.onLogout(owner);
  }
});

test("a guest who teleports or logs out leaves the boat without sinking it", () => {
  const owner = sailor(), guest = sailor();
  Sailing.giveBoat(owner, "raft", DOCK.id);
  Sailing.board(owner, DOCK.id);
  const instance = Sailing.instanceAboard(owner);
  try {
    assert.equal(Sailing.boardAsGuest(guest, owner, DOCK.id, 2), null);
    instance.helmPlayerId = guest.getIndex();
    withSailingEvents((emitted) => {
      guest.moveTo(new Location(3222, 3218, 0));
      assert.deepEqual(emitted.map(([name, payload]) => [name, payload.reason, payload.atHelm]),
        [["sailing:guest-left", "teleport", true]]);
    });
    assert.equal(instance.helmPlayerId, undefined);
    assert.equal(guest.getArea() ?? null, null);
    assert.deepEqual(tileOf(guest), [3222, 3218, 0]);
    assert.equal(Sailing.instanceAboard(owner), instance);
    assert.equal(Sailing.activeBoat(owner).location.kind, "at_sea");

    guest.setLocation(new Location(DOCK.landing.x, DOCK.landing.y, 0));
    assert.equal(Sailing.boardAsGuest(guest, owner, DOCK.id, 2), null);
    withSailingEvents((emitted) => {
      Sailing.onLogout(guest);
      assert.deepEqual(emitted.map(([name, payload]) => [name, payload.reason]), [["sailing:guest-left", "logout"]]);
    });
    assert.deepEqual(tileOf(guest), [DOCK.landing.x, DOCK.landing.y, DOCK.landing.z], "saved ashore, not on a deck");
    assert.deepEqual(Sailing.guestsOf(instance), []);
    assert.equal(BoatManager.getBoat(instance.entityIndex), instance);
  } finally {
    Sailing.onLogout(owner);
  }
});

test("a boat leaving the sea puts its guests ashore where it last docked", () => {
  const ELSEWHERE = { id: "guest_test_port", mooring: DOCK.mooring, landing: { x: 3071, y: 2990, z: 0 } };
  Sailing.registerDock(ELSEWHERE);
  for (const leave of ["disembark", "escape", "logout"]) {
    const owner = sailor(), guest = sailor();
    Sailing.giveBoat(owner, "raft", DOCK.id);
    Sailing.board(owner, DOCK.id);
    const instance = Sailing.instanceAboard(owner);
    try {
      assert.equal(Sailing.boardAsGuest(guest, owner, DOCK.id, 2), null);
      // The owner docks at another port's buoy: that is now where everyone aboard returns to.
      assert.equal(Sailing.dock(owner, ELSEWHERE.id), null);
      assert.deepEqual(guest.getSailing().returnPoint, ELSEWHERE.landing);
      withSailingEvents((emitted) => {
        if (leave === "disembark") assert.equal(Sailing.disembark(owner, ELSEWHERE.id), null);
        else if (leave === "escape") Sailing.escape(owner);
        else Sailing.onLogout(owner);
        const expected = [
          ["sailing:guest-left", guest, "evicted"],
          ["sailing:left", owner, leave === "escape" ? "sunk" : leave],
        ];
        // A boat that goes down also tells the cargo plugins its hold went with it.
        if (leave === "escape") expected.push(["sailing:boat-sunk", owner, undefined]);
        assert.deepEqual(emitted.map(([name, payload]) => [name, payload.player, payload.reason]), expected, leave);
      });
      assert.equal(BoatManager.getBoat(instance.entityIndex), undefined, leave);
      assert.equal(guest.getArea() ?? null, null, leave);
      assert.deepEqual(tileOf(guest), [ELSEWHERE.landing.x, ELSEWHERE.landing.y, ELSEWHERE.landing.z], leave);
      assert.equal(Sailing.guestBoat(guest), undefined, leave);
    } finally {
      Sailing.onLogout(owner);
    }
  }
});

test("disposing a live owned boat releases its real deck, helm and all passengers without sinking another boat", () => {
  assert.equal(typeof Sailing.removeOwnedBoat, "function");
  const owner = sailor(), guest = sailor(), other = sailor();
  const owned = Sailing.giveBoat(owner, "raft", DOCK.id);
  Sailing.giveBoat(other, "raft", DOCK.id);
  Sailing.board(owner, DOCK.id);
  Sailing.board(other, DOCK.id);
  const instance = Sailing.instanceAboard(owner), unrelated = Sailing.instanceAboard(other);
  const deck = BoatManager.getDeck(instance);
  guest.getSailing().returnPoint = { x: 3222, y: 3218, z: 0 };
  deck.enter(guest);
  guest.setLocation(owner.getLocation().clone());
  instance.helmPlayerId = owner.getIndex();
  try {
    assert.equal(Sailing.removeOwnedBoat(owner, owned), true);
    assert.equal(BoatManager.getBoat(instance.entityIndex), undefined);
    assert.equal(Sailing.instanceFor(owner), undefined);
    assert.equal(instance.helmPlayerId, undefined);
    assert.equal(owner.getArea(), null);
    assert.equal(guest.getArea(), null);
    assert.deepEqual(tileOf(owner), [DOCK.landing.x, DOCK.landing.y, DOCK.landing.z]);
    assert.deepEqual(tileOf(guest), [3222, 3218, 0]);
    assert.equal(owner.getSailing().activeBoatSlot, null);
    assert.equal(BoatManager.getBoat(unrelated.entityIndex), unrelated);
    assert.equal(Sailing.activeBoat(other).location.kind, "at_sea");
    Sailing.onLogout(owner);
    Sailing.onLogin(owner);
    assert.equal(Sailing.instanceFor(owner), undefined, "save/login cannot resurrect a removed boat");
  } finally {
    Sailing.onLogout(owner);
    Sailing.onLogout(other);
  }
});

test("boarding at the dock puts the player on the deck of their boat, at sea", () => {
  const player = sailor();
  Sailing.giveBoat(player, "raft", DOCK.id, [0, 69, 57]); // "Lady Pride"
  assert.equal(Sailing.board(player, DOCK.id), null);
  const boat = BoatManager.getBoatAboard(player);
  assert.ok(boat);
  assert.deepEqual(tileOf(player), [boat.deckBaseX + 3, boat.deckBaseY + 4, 0]);
  assert.equal(Sailing.activeBoat(player).location.kind, "at_sea");
  assert.deepEqual(player.getSailing().returnPoint, DOCK.landing);
  assert.equal(Sailing.board(player, DOCK.id), "You're already on a boat.");
  Sailing.disembark(player, DOCK.id);
});

test("leaving a deck runs its leave as the deck's plugin, and a throwing leave does not stop the disembark", (t) => {
  const { PluginContext } = require("../dist/plugins/PluginContext");
  const owner = sailor(), guest = sailor();
  Sailing.giveBoat(owner, "raft", DOCK.id);
  Sailing.board(owner, DOCK.id);
  const instance = Sailing.instanceAboard(owner);
  assert.equal(Sailing.boardAsGuest(guest, owner, DOCK.id, 2), null);
  const deck = BoatManager.getDeck(instance);
  deck.pluginName = "deck-test-plugin";
  const leave = deck.leave.bind(deck), seen = [];
  deck.leave = (who, logout) => { seen.push([who === owner ? "owner" : "guest", PluginContext.current()]); return leave(who, logout); };
  assert.equal(Sailing.disembarkGuest(guest, DOCK.id), null);
  assert.deepEqual(seen, [["guest", "deck-test-plugin"]], "a guest's leave runs inside the deck's plugin context");
  deck.leave = (who) => { seen.push(["owner", PluginContext.current()]); throw new Error("a plugin's postLeave failed"); };
  const errors = t.mock.method(console, "error", () => {});
  assert.equal(Sailing.disembark(owner, DOCK.id), null, "the throw is logged by callArea, not raised");
  assert.deepEqual(seen.at(-1), ["owner", "deck-test-plugin"]);
  assert.equal(errors.mock.callCount(), 1);
  assert.equal(BoatManager.getBoat(instance.entityIndex), undefined, "and the boat is still taken off the sea");
  assert.equal(PluginContext.current(), null, "the context is restored afterwards");
});

test("boarding is refused with no boat here", () => {
  assert.equal(Sailing.board(sailor(), DOCK.id), "There isn't a boat here for you to board.");
});

test("boarding a boat docked at another port names that port (rsprox 910, 4251)", () => {
  Sailing.registerDock({ ...DOCK, id: "test_catherby", theName: "Catherby" });
  const player = sailor();
  Sailing.giveBoat(player, "raft", "test_catherby");
  assert.equal(Sailing.board(player, DOCK.id), "You cannot board your boat as it is currently docked at Catherby.");
  assert.equal(BoatManager.getBoatAboard(player), undefined);
});

test("disembarking moors the boat at the dock and removes it from the sea", () => {
  const player = sailor();
  Sailing.giveBoat(player, "raft", DOCK.id);
  Sailing.board(player, DOCK.id);
  const boat = BoatManager.getBoatAboard(player);

  const at = { fineX: boat.fineX, fineY: boat.fineY, level: boat.level, angle: boat.angle };
  assert.equal(Sailing.disembark(player, DOCK.id), null);

  assert.deepEqual(Sailing.activeBoat(player).location, { kind: "docked", dock: DOCK.id, at }, "left where it was");
  assert.deepEqual(tileOf(player), [3069, 2987, 0]);
  assert.equal(BoatManager.getBoatAboard(player), undefined);
  assert.equal(BoatManager.getBoat(boat.entityIndex), undefined);
  assert.equal(player.getArea(), null);
});

test("teleporting off the boat sinks it; a shipwright recovers it for 250 coins", () => {
  const player = sailor();
  Sailing.giveBoat(player, "raft", DOCK.id);
  Sailing.board(player, DOCK.id);
  const boat = BoatManager.getBoatAboard(player);

  player.moveTo(new Location(3222, 3218, 0)); // any teleport: spell, tablet, command, death

  assert.deepEqual(Sailing.activeBoat(player).location, { kind: "sunk" });
  assert.equal(BoatManager.getBoat(boat.entityIndex), undefined);
  assert.deepEqual(tileOf(player), [3222, 3218, 0], "the teleport itself still happens");
  assert.equal(Sailing.board(player, DOCK.id), "You cannot board your boat as it is lost at sea. You'll need to speak to a shipwright to recover it. To find a shipwright, just look for the relevant icon on your map.");

  assert.equal(Sailing.recover(player, 0, DOCK.id), null);
  assert.deepEqual(Sailing.activeBoat(player).location, { kind: "docked", dock: DOCK.id });
  assert.equal(Sailing.recover(player, 0, DOCK.id),
    "That boat is already at the nearby dock. There's no need to recover it.");
  assert.equal(Sailing.recover(player, 3, DOCK.id), "You can't choose that boat at the moment.");
  assert.equal(Sailing.board(player, DOCK.id), null);
  Sailing.disembark(player, DOCK.id);
});

test("boarding a chosen boat takes that slot, and only if it's moored here", () => {
  const player = sailor();
  Sailing.giveBoat(player, "raft", DOCK.id);
  Sailing.giveBoat(player, "raft", DOCK.id);
  player.getSailing().boats[0].location = { kind: "sunk" };
  assert.equal(Sailing.board(player, DOCK.id, 0), "You can't choose that boat at the moment.");
  assert.equal(Sailing.board(player, DOCK.id, 1), null);
  assert.equal(Sailing.activeBoat(player).slot, 1);
  Sailing.disembark(player, DOCK.id);
});

test("moving about on the deck is not a teleport off the boat", () => {
  const player = sailor();
  Sailing.giveBoat(player, "raft", DOCK.id);
  Sailing.board(player, DOCK.id);
  const boat = BoatManager.getBoatAboard(player);
  player.moveTo(new Location(boat.deckBaseX + 3, boat.deckBaseY + 2, 0));
  assert.equal(Sailing.activeBoat(player).location.kind, "at_sea");
  assert.equal(BoatManager.getBoatAboard(player), boat);
  Sailing.disembark(player, DOCK.id);
});

test("Escape sinks the boat and returns the player to their last dock", () => {
  const player = sailor();
  Sailing.giveBoat(player, "raft", DOCK.id);
  Sailing.board(player, DOCK.id);

  Sailing.escape(player);

  assert.deepEqual(Sailing.activeBoat(player).location, { kind: "sunk" });
  assert.deepEqual(tileOf(player), [3069, 2987, 0]);
  assert.equal(BoatManager.getBoatAboard(player), undefined);
});

test("the boat's position is recorded every tick, so a save at sea restores it", () => {
  const player = sailor();
  Sailing.giveBoat(player, "raft", DOCK.id);
  Sailing.board(player, DOCK.id);
  const boat = BoatManager.getBoatAboard(player);
  boat.moveMode = BoatMoveMode.Full;
  boat.velocity = 192;
  const sailable = BoatManager.isSailable;
  BoatManager.isSailable = () => true;
  try {
    BoatManager.tick();
  } finally {
    BoatManager.isSailable = sailable;
  }
  assert.deepEqual(Sailing.activeBoat(player).location,
    { kind: "at_sea", fineX: boat.fineX, fineY: boat.fineY, level: 0, angle: boat.angle, dock: DOCK.id },
    "with the port it last docked at");
  assert.equal(boat.fineY, DOCK.mooring.fineY + 192);
  Sailing.disembark(player, DOCK.id);
});

test("logging out at sea keeps the boat at sea, and logging in puts the player back aboard", () => {
  const player = sailor();
  Sailing.giveBoat(player, "raft", DOCK.id);
  Sailing.board(player, DOCK.id);
  const boat = BoatManager.getBoatAboard(player);
  boat.fineX += 640;
  boat.angle = EAST;

  Sailing.onLogout(player);

  const saved = normalizeSailingState(JSON.parse(JSON.stringify(player.getSailing())));
  assert.deepEqual(saved.boats[0].location, { kind: "at_sea", fineX: boat.fineX, fineY: boat.fineY, level: 0, angle: EAST, dock: DOCK.id });
  assert.deepEqual(tileOf(player), [3069, 2987, 0], "saved ashore in case the boat can't be restored");
  assert.equal(BoatManager.getBoat(boat.entityIndex), undefined, "disposed after the state is recorded");

  const returning = sailor(saved);
  Sailing.onLogin(returning);
  const restored = BoatManager.getBoatAboard(returning);
  assert.ok(restored);
  assert.deepEqual([restored.fineX, restored.fineY, restored.angle], [boat.fineX, boat.fineY, EAST]);
  assert.deepEqual(tileOf(returning), [restored.deckBaseX + 3, restored.deckBaseY + 4, 0]);
  Sailing.disembark(returning, DOCK.id);
});

test("a save on a deck with no boat to return to lands the player ashore", () => {
  const player = sailor({ boats: [], activeBoatSlot: null, returnPoint: { x: 3069, y: 2987, z: 0 } });
  player.setLocation(new Location(9627, 9636, 0));
  Sailing.onLogin(player);
  assert.deepEqual(tileOf(player), [3069, 2987, 0]);
});

test("saved sailing state drops anything malformed", () => {
  assert.deepEqual(normalizeSailingState(undefined), emptySailingState());
  assert.deepEqual(normalizeSailingState({
    boats: [
      { slot: 0, type: "raft", name: [0, 32, 57], location: { kind: "docked", dock: "port_sarim" },
        cargo: [{ id: 31964, amount: 2 }, null, { id: "kit", amount: 1 }, { id: 385, amount: 0 }],
        parts: { hull: 4, keel: 9, sails: "x" } },
      { slot: 0, type: "raft", location: { kind: "docked", dock: "x" } },
      { slot: 1, type: "raft", location: { kind: "at_sea", fineX: "no" } },
      { type: "raft" },
    ],
    activeBoatSlot: 9,
    returnPoint: { x: 1 },
    tools: [0, 4, 4, "log"],
  }), {
    boats: [
      { slot: 0, type: "raft", name: [0, 32, 57], hitpoints: 0, damage: 0, facilities: [], location: { kind: "docked", dock: "port_sarim" },
        cargo: [{ id: 31964, amount: 2 }, null, null, null], parts: { hull: 4, keel: 0, sails: 0, helm: 0 } },
      { slot: 1, type: "raft", name: [0, 0, 0], hitpoints: 0, damage: 0, facilities: [], location: { kind: "sunk" }, cargo: [],
        parts: { hull: 0, keel: 0, sails: 0, helm: 0 } },
    ],
    activeBoatSlot: null,
    returnPoint: null,
    tools: [0, 4],
    lastDock: null,
    lastStandardDock: null,
  });
});

// --- Content plugins.

test("the sail buttons follow their labels for each move mode", () => {
  const { sailButtonTransition } = require("../plugins/skills/sailing/Helm.Sailing");
  // mode: 0 stopped, 1 slow, 2 fast, 3 reversing, 4 moored
  const table = [0, 1, 2, 3, 4].map((mode) => [0, 1, 2].map((slot) => sailButtonTransition(slot, mode) ?? "-"));
  assert.deepEqual(table, [
    ["full", "reverse", "half"],
    ["stop", "stop", "full"],
    ["stop", "half", "-"],
    ["stop", "-", "stop"],
    ["full", "reverse", "half"],
  ]);
  assert.equal(sailButtonTransition(3, 0), undefined);
});

// The shipwrights' boat services wait on Pandemonium (shipwright/Pandemonium.Shipwright.js); these tests are after it.
const pandemonium = { complete: true };
require("../plugins/skills/sailing/crew/Common.Crew").init({ core: { PluginManager: { emitCustomEvent: (name, request) => {
  if (name === "quest:is-complete" && request.key === "pandemonium") request.complete = pandemonium.complete;
} } } });

function registerPlugin(file, api = {}) {
  const hooks = { objects: {}, objectHandlers: [], npcs: {}, events: {}, emitted: [], interfaceClicks: [] };
  require(`../plugins/skills/sailing/${file}`).register({
    core: {
      BoatManager,
      Sailing,
      BoatMoveMode,
      Animation: require("../dist/game/model/Animation").Animation,
      Item,
      Location,
      Skill: require("../dist/game/model/Skill").Skill,
      OptionDialogue,
      ChatTextLayout: require("../dist/game/model/dialogues/ChatTextLayout").ChatTextLayout,
    },
    onObjectInteraction: (name, actions) => {
      if (typeof name === "function") hooks.objectHandlers.push(name);
      else hooks.objects[name] = actions;
    },
    onBeforeObjectInteraction: (handler) => { hooks.beforeObject = handler; },
    emitCustomEvent: (name, payload) => hooks.emitted.push([name, payload]),
    onNpcInteraction: (name, actions) => { hooks.npcs[name] = actions; },
    onNpcDialogueCondition: () => {},
    onNpcDialogueVariant: (handler) => { hooks.variant = handler; },
    onCustomEvent: (name, handler) => { hooks.events[name] = handler; },
    onInterfaceActionClick: (handler) => hooks.interfaceClicks.push(handler),
    onObjectRoute: (handler) => { hooks.route = handler; },
    persistAttribute: () => {},
    onPlayerLogin: (handler) => { hooks.login = handler; },
    onPlayerLogout: (handler) => { hooks.logout = handler; },
    onServerStartup: (handler) => { hooks.startup = handler; },
    onServerShutdown: () => {},
    spawnNpc: (definition) => { hooks.spawned = definition; return null; },
    removeNpc: () => {},
    sendMultiChatboxPrompt: (_player, title, ...pairs) => { hooks.prompt = { title, pairs }; },
    ...api,
  });
  return hooks;
}

/**
 * Every dock's shipwright: the cache names each by its port (`sailing_shipwright_<dock>`), and
 * where live captures add them, they stand still on that tile facing that way (Direction.ts:
 * 0 north-west, 1 north, 3 west, 6 south).
 */
const SHIPWRIGHTS = {
  the_pandemonium: ["Junior Jim", 14972, 3058, 2979, 6],
  port_sarim: ["Shipwright Sam", 15363, 3024, 3204, 1],
  musa_point: ["Shipwright Sally", 15364, 2946, 3148, 6],
  catherby: ["Shipwright Sophie", 15365, 2805, 3428, 3],
  brimhaven: ["Shipwright Steve", 15366, 2769, 3228, 6],
  port_khazard: ["Shipwright Sarah", 15367, 2662, 3155, 1],
  lands_end: ["Shipwright Sasha", 15368, 1510, 3410, 1],
  port_piscarilius: ["Shipwright Spencer", 15369, 1822, 3681, 3],
  civitas_illa_fortis: ["Shipwright Sennia", 15370, 1780, 3125, 0],
  rellekka: ["Shipwright Sigrun", 15371, 2638, 3686, 6],
  aldarin: ["Shipwright Silas", 15372, 1444, 2969, 6],
  corsair_cove: ["Shipwright Soraya", 15373, 2562, 2851, 1],
  port_roberts: ["Shipwright Scott", 15374, 1883, 3296, 3],
  red_rock: ["Shipwright Sylvia", 15375, 2804, 2523, 6],
  deepfin_point: ["Shipwright Sornik", 15376, 1937, 2758, 3],
  prifddinas: ["Shipwright Silrien", 15377, 2173, 3334, 3],
};

test("every port with a shipwright offers Buy-boat, Customise-boat and Recover-boat, and they stand there", () => {
  const shipwright = registerPlugin("Shipwright.Sailing");
  const shipyard = registerPlugin("Shipyard.Sailing");
  const spawns = require("../data/definitions/npc-spawns.json");
  for (const [dockId, [name, id, x, y, direction]] of Object.entries(SHIPWRIGHTS)) {
    assert.equal(Sailing.getDock(dockId)?.shipwright, name, `${dockId}'s shipwright`);
    assert.deepEqual(Object.keys(shipwright.npcs[name]), ["Talk-to", "Buy-boat", "Recover-boat"], name);
    assert.deepEqual(Object.keys(shipyard.npcs[name]), ["Customise-boat"], name);
    const placed = spawns.filter((spawn) => spawn.id === id);
    assert.deepEqual(placed.map((spawn) => [spawn.x, spawn.y, spawn.level, spawn.direction, spawn.wanderRadius]),
      [[x, y, 0, direction, 0]], `${name} stands still at ${dockId}, facing the captured way`);
  }
});

test("the sailing plugins register their hooks and load the boat and dock data", () => {
  const gangplank = registerPlugin("Gangplank.Sailing").objects;
  assert.deepEqual(Object.keys(gangplank.Gangplank), ["Board", "Board-previous", "Board-friend", "Disembark"]);
  assert.deepEqual(Object.keys(gangplank["Mooring point"]), ["Board", "Board-previous", "Board-friend", "Disembark"],
    "island mooring points share the gangplank handlers");
  assert.equal(typeof gangplank["Mooring point"].Board, "function");
  assert.equal(gangplank["Mooring point"].Board.name, gangplank.Gangplank.Board.name, "both use the registered board handler");
  assert.equal(gangplank["Mooring point"].Disembark, gangplank.Gangplank.Disembark);
  const helm = registerPlugin("Helm.Sailing");
  assert.deepEqual(Object.keys(helm.objects.Helm), ["Navigate", "Stop-navigating", "Escape"]);
  assert.equal(helm.interfaceClicks.length, 2, "the sail buttons and the wind catcher's release");
  assert.deepEqual(Object.keys(registerPlugin("Panel.Sailing").events).sort(),
    ["quest:stage-changed", "sailing:board-supplied-panel", "sailing:boarded", "sailing:guest-boarded", "sailing:guest-left",
     "sailing:leave-supplied-panel", "sailing:left", "settings:option-chosen"]);
  assert.deepEqual(Object.keys(registerPlugin("Shipwright.Sailing").npcs).sort(),
    Object.values(SHIPWRIGHTS).map(([name]) => name).sort());
  assert.ok(Sailing.getDock("the_pandemonium"));
  assert.equal(Sailing.getDock("port_sarim").shipwright, "Shipwright Sam",
    "Port Sarim's shipwright is Sam (Wiki)");
});

test("Navigate walks the player onto the helm's tile first", () => {
  const { route } = registerPlugin("Helm.Sailing");
  const player = sailor();
  Sailing.giveBoat(player, "raft", DOCK.id);
  Sailing.board(player, DOCK.id);
  const deck = Sailing.instanceAboard(player);
  const X = (dx) => deck.deckBaseX + dx;
  const Y = (dy) => deck.deckBaseY + dy;
  const helm = new Location(X(3), Y(4), 0);
  const click = (name, clickType) => {
    const event = {
      player,
      object: { getLocation: () => helm },
      definition: { getName: () => name, getInteractions: () => ["Navigate", null, null, "Escape", null] },
      clickType,
      destination: null,
    };
    route(event);
    return event.destination;
  };
  try {
    assert.deepEqual(click("Helm", 1), { x: X(3), y: Y(4), z: 0 });
    assert.equal(click("Helm", 4), null, "Escape keeps the normal reach");
    assert.equal(click("Sails", 1), null, "only the sail cloth's options are routed");
    // The sail cloth's Set: a crewmate walks beside it, the helmsman stays at the helm.
    const sailsEvent = (from) => ({
      player,
      object: { getLocation: () => new Location(X(3), Y(3), 0) },
      definition: { getName: () => "Sails", getInteractions: () => ["Trim", "Set", null, null, "Un-set"] },
      clickType: 2,
      sourceLocation: from,
      destination: null,
    });
    const crew = sailsEvent({ x: X(3), y: Y(4), z: 0 });
    route(crew);
    assert.deepEqual(crew.destination, { x: X(3), y: Y(4), z: 0 }, "the nearest walkable tile beside it");
    Sailing.instanceAboard(player).helmPlayerId = player.getIndex();
    const helmsman = sailsEvent({ x: X(3), y: Y(2), z: 0 });
    route(helmsman);
    assert.deepEqual(helmsman.destination, { x: X(3), y: Y(2), z: 0 }, "where they stand");
  } finally {
    Sailing.instanceAboard(player) && (Sailing.instanceAboard(player).helmPlayerId = undefined);
    Sailing.disembark(player, DOCK.id);
  }
});

test("the helm's Escape warns with live's message box, then asks, and only sinks the boat on yes (rsprox 3461)", () => {
  const helm = registerPlugin("Helm.Sailing");
  const player = sailor();
  Sailing.giveBoat(player, "raft", DOCK.id);
  Sailing.board(player, DOCK.id);

  helm.objects.Helm.Escape({ player });
  assert.equal(player.messages.at(-1), "spam: Escaping your boat while out at sea will result in it being lost. "
    + "If this happens, retrieving it will incur a gold fee and any cargo on board will be lost.");
  assert.equal(helm.prompt, undefined, "no question before the box is continued");
  const [box, next] = [...player.boxes[0].getDialogues().values()];
  assert.equal(box.getText(), "Escaping your boat while out at sea will result in it being lost. If this<br>"
    + "happens, retrieving it will incur a gold fee and any cargo on board<br>will be lost.");
  next.send(player);
  const [yes, onYes, no, onNo] = helm.prompt.pairs;
  assert.deepEqual([helm.prompt.title, yes, no],
    ["Accept that your boat will be lost at sea?", "Yes, escape from it.", "No, stay on the boat."]);
  onNo();
  assert.ok(Sailing.instanceAboard(player));
  onYes();
  assert.equal(Sailing.instanceAboard(player), undefined);
  assert.equal(Sailing.activeBoat(player).location.kind, "sunk");
  assert.equal(player.messages.at(-1), "You abandon your boat, resulting in it becoming lost at sea.");
});

test("Escape with salvage in the hold says the cargo is lost with the boat", () => {
  const helm = registerPlugin("Helm.Sailing");
  const player = sailor();
  const boat = Sailing.giveBoat(player, "raft", DOCK.id);
  const { ItemDefinition } = require("../dist/game/definition/ItemDefinition");
  const forId = ItemDefinition.forId;
  ItemDefinition.forId = (id) => id === 32847 ? { getName: () => "Small salvage", isNoted: () => false } : forId.call(ItemDefinition, id);
  boat.cargo.push({ id: 32847, amount: 1 }); // Small salvage
  Sailing.board(player, DOCK.id);
  helm.objects.Helm.Escape({ player });
  [...player.boxes[0].getDialogues().values()][1].send(player);
  helm.prompt.pairs[1]();
  ItemDefinition.forId = forId;
  assert.equal(player.messages.at(-1),
    "You abandon your boat, resulting in it becoming lost at sea. The contents of your cargo hold are lost with it.");
});

test("Board refuses on the click with a message box, before any fade", () => {
  clearTasks();
  const plugin = registerPlugin("Gangplank.Sailing");
  const pandemonium = content().docks.find((dock) => dock.id === "the_pandemonium");
  const player = sailor();
  Sailing.giveBoat(player, "raft", "catherby");
  plugin.objects.Gangplank.Board({ player, location: pandemonium.gangplank });
  const text = "You cannot board your boat as it is currently docked at Catherby.";
  assert.equal(player.messages.at(-1), `spam: ${text}`, "its chat line (a mesbox message)");
  assert.equal(player.boxes.length, 1);
  assert.equal(player.boxes[0].getDialogues().get(0).getText(), text);
  assert.equal(TaskManager.pendingTasks.shift() ?? null, null, "no fade queued");
  assert.equal(BoatManager.getBoatAboard(player), undefined);
  clearTasks();
});

test("Board-previous boards the last boat used without asking, and never another one", () => {
  clearTasks();
  const plugin = registerPlugin("Gangplank.Sailing");
  const pandemonium = content().docks.find((dock) => dock.id === "the_pandemonium");
  const previous = (player) => plugin.objects.Gangplank["Board-previous"]({ player, location: pandemonium.gangplank });
  const boxText = (player) => player.boxes.at(-1)?.getDialogues().get(0).getText();
  const player = sailor();
  Sailing.giveBoat(player, "raft", pandemonium.id);
  const skiff = Sailing.giveBoat(player, "skiff", pandemonium.id);
  player.getSailing().activeBoatSlot = skiff.slot;
  previous(player);
  for (let tick = 0; tick < 2; tick++) TaskManager.process();
  assert.equal(Sailing.activeBoat(player), skiff);
  assert.ok(Sailing.instanceAboard(player), "aboard, with no boat selection in between");
  assert.equal(player.messages.at(-1), "spam: You board your boat.");
  Sailing.disembark(player, pandemonium.id);
  skiff.location = { kind: "docked", dock: "catherby" };
  previous(player);
  assert.equal(boxText(player), "You cannot board your boat as it is currently docked at Catherby.");
  skiff.location = { kind: "sunk" };
  previous(player);
  assert.equal(boxText(player), Sailing.LOST_AT_SEA);
  assert.equal(Sailing.instanceAboard(player), undefined, "the raft moored here isn't boarded instead");
  const first = sailor();
  Sailing.giveBoat(first, "raft", pandemonium.id);
  first.getSailing().activeBoatSlot = null;
  previous(first);
  for (let tick = 0; tick < 2; tick++) TaskManager.process();
  assert.ok(Sailing.instanceAboard(first), "with no last boat it boards as Board does");
  clearTasks();
});

test("Board with the boat lost at sea refuses beside the shipwright icon (rsprox 985)", () => {
  clearTasks();
  const plugin = registerPlugin("Gangplank.Sailing");
  const pandemonium = content().docks.find((dock) => dock.id === "the_pandemonium");
  const player = sailor();
  Sailing.giveBoat(player, "raft", "the_pandemonium");
  player.getSailing().boats[0].location = { kind: "sunk" };
  plugin.objects.Gangplank.Board({ player, location: pandemonium.gangplank });
  const box = player.boxes[0].getDialogues().get(0);
  assert.equal(box.getItemId(), 32916, "shipwright_icon_dummy");
  assert.equal(box.getText(), Sailing.LOST_AT_SEA);
  assert.equal(player.messages.at(-1), `spam: ${Sailing.LOST_AT_SEA}`);
  clearTasks();
});

test("Disembark with the boat too far from the dock is refused with live's message box (rsprox 901)", () => {
  clearTasks();
  const hooks = {};
  const plugin = registerPlugin("Gangplank.Sailing");
  require("../plugins/skills/sailing/Gangplank.Sailing").register({
    onObjectInteraction() {}, setUsableFromDeck() {},
    onServerStartup: (handler) => { hooks.startup = handler; },
    setDeckReach: (locs, tiles) => { hooks.reach = [locs, tiles]; },
  });
  hooks.startup();
  const [locs, tiles] = hooks.reach;
  assert.equal(tiles, 64, "a port's gangplank is used from a deck however far off the boat is");
  // Reach registration follows native port locs, not the separately authored
  // supported-dock coordinates (rev 243 adds The Graveyard to the cache).
  const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
  const dockTable = CacheDefinitions.getDbTableId("sailing_dock");
  assert.notEqual(dockTable, null);
  assert.equal(new Set(locs).size, CacheDefinitions.getDbTableRows(dockTable).length,
    "one reach registration per native port or mooring point");
  const graveyard = CacheDefinitions.getLocId("sailing_mooring_the_graveyard");
  assert.notEqual(graveyard, null, "revision 243's new mooring exists");
  assert.ok(locs.includes(graveyard), "new native moorings get deck reach before server dock data is authored");
  assert.ok(locs.includes(59836), "the Pandemonium's gangplank");
  for (const ship of [2083, 2412, 34671]) assert.ok(!locs.includes(ship), `a ship's gangplank (${ship}, Cross) keeps the usual reach`);
  const pandemonium = content().docks.find((dock) => dock.id === "the_pandemonium");
  const player = sailor();
  Sailing.giveBoat(player, "raft", "the_pandemonium");
  Sailing.board(player, "the_pandemonium");
  const boat = BoatManager.getBoatAboard(player);
  try {
    // 16 tiles east of the landing: live refuses there, and accepts a tile closer.
    boat.fineX = (pandemonium.landing.x + 16) * 128 + 64;
    plugin.objects.Gangplank.Disembark({ player, location: pandemonium.gangplank });
    const text = "The boat isn't close enough for you to be able to disembark here.";
    assert.equal(player.messages.at(-1), `spam: ${text}`);
    assert.equal(player.boxes.at(-1).getDialogues().get(0).getText(), text);
    assert.equal(TaskManager.pendingTasks.shift() ?? null, null, "no fade queued");
    assert.ok(Sailing.instanceAboard(player), "still aboard");

    boat.fineX = (pandemonium.landing.x + 15) * 128 + 64;
    plugin.objects.Gangplank.Disembark({ player, location: pandemonium.gangplank });
    TaskManager.process();
    TaskManager.process();
    assert.equal(player.messages.at(-1), "spam: You disembark at the Pandemonium.");
    assert.equal(Sailing.instanceAboard(player), undefined);
  } finally {
    if (Sailing.instanceAboard(player)) Sailing.disembark(player, "the_pandemonium");
    clearTasks();
  }
});

/** A player at Junior Jim with a bank, choosing through the boat selection interface. */
function shipwrightHarness(bankCoins) {
  const shipwright = registerPlugin("Shipwright.Sailing");
  const [chooseBoat] = registerPlugin("BoatSelection.Sailing").interfaceClicks;
  const player = sailor();
  let interfaceId = -1;
  player.getInterfaceId = () => interfaceId;
  player.setInterfaceId = (id) => { interfaceId = id; return player; };
  const bank = new Inventory(player);
  bank.resetItems();
  if (bankCoins) bank.add(new Item(995, bankCoins), false);
  player.getBank = () => bank;
  player.getCurrentBankTab = () => 0;
  const varbits = new Map();
  const scripts = [];
  const sender = new Proxy({}, {
    get: (_t, key) => (...args) => {
      if (key === "sendVarbit") varbits.set(args[0], args[1]);
      if (key === "sendInterfaceScript") scripts.push(args[0]);
      if (key === "sendInterfaceRemoval") interfaceId = -1;
      return sender;
    },
  });
  player.getPacketSender = () => sender;
  const attributes = {};
  player.getAttribute = (key) => attributes[key];
  player.setAttribute = (key, value) => { attributes[key] = value; };
  const recover = () => shipwright.npcs["Junior Jim"]["Recover-boat"]({
    // As the interaction resolves it: the spawned parent (14972) is nameless, its form is Junior Jim.
    player, npc: { getDefinition: () => ({ getName: () => "null" }) }, definition: { getName: () => "Junior Jim" },
  });
  const choose = (slot) => chooseBoat({ player, groupId: 934, childId: 5, action: slot + 1, handled: false });
  /** The dialogues of the latest chain the player was shown, in order. */
  const shown = () => [...player.boxes.at(-1).getDialogues().values()];
  /** Answers the latest chain's option menu (1-based). */
  const answer = (option) => shown().find((entry) => entry instanceof OptionDialogue).execute(option);
  /** What the latest chain says, as [speaker, text]; a menu as its title and options. */
  const said = () => shown().map((entry) => entry instanceof OptionDialogue
    ? ["menu", entry.getTitle(), ...entry.getOptions()]
    : [entry instanceof PlayerDialogue ? "player" : entry.getNpcId?.() ?? "end", entry.getText?.()]).filter(([who]) => who !== "end");
  return { player, bank, varbits, scripts, recover, choose, shipwright, shown, answer, said, attributes };
}

/** Runs the server's tasks for `ticks` ticks. */
function runTicks(ticks) {
  for (let tick = 0; tick < ticks; tick++) TaskManager.process();
}

test("Junior Jim's Recover-boat asks which boat, confirms the fee, takes it from the bank and docks it here", () => {
  clearTasks();
  const h = shipwrightHarness(1000);
  Sailing.giveBoat(h.player, "raft", "the_pandemonium");
  Sailing.activeBoat(h.player).location = { kind: "sunk" };

  h.recover();
  assert.equal(h.player.getInterfaceId(), 934);
  assert.equal(h.varbits.get(18553), 5, "the boat selection interface in Recover mode");
  h.choose(0);
  assert.equal(h.player.getInterfaceId(), -1, "choosing closes the interface");
  assert.ok(h.scripts.includes(2158), "and gives the chatbox its input back (chatdefault_restoreinput)");
  assert.equal(h.player.boxes.length, 0, "the menu comes a tick later");

  runTicks(1);
  assert.deepEqual(h.said(), [["menu", "Recover your boat for 250 coins?", "Yes, pay 250 coins.", "Yes, pay 250 coins and don't ask again.", "No, don't pay."]]);
  assert.equal(h.bank.getAmount(995), 1000, "nothing is paid before the answer");
  h.answer(1);
  runTicks(1);

  assert.deepEqual(Sailing.activeBoat(h.player).location, { kind: "docked", dock: "the_pandemonium" });
  assert.equal(h.bank.getAmount(995), 750);
  assert.deepEqual(h.player.messages, ["Payment has been taken from your bank."]);
  assert.equal(h.varbits.get(19260), 1, "the boat's port varbit shows The Pandemonium");
  assert.equal(h.attributes["sailing:recovery-cost-warning-dismissed"], undefined, "a plain yes asks again next time");

  h.recover();
  h.choose(0);
  assert.equal(h.player.messages.at(-1), "That boat is already at the nearby dock. There's no need to recover it.");
  runTicks(1);
  assert.equal(h.bank.getAmount(995), 750, "nothing is charged for a refused recovery");
  clearTasks();
});

// rsprox 975843 t702 (enough carried), 976455 t4588 (some carried), 976043 t2962 (none).
test("a recovery takes the carried coins first and the rest from the bank; short of both, nothing", () => {
  for (const [carried, banked, left, messages] of [
    [2000, 1000, [1750, 1000], []],
    [250, 1000, [0, 1000], []],
    [100, 1000, [0, 850], ["Some of the payment has been taken from your bank."]],
    [0, 1000, [0, 750], ["Payment has been taken from your bank."]],
    [100, 149, [100, 149], ["You need 250 coins to recover that boat."]],
  ]) {
    clearTasks();
    const h = shipwrightHarness(banked);
    if (carried) h.player.getInventory().add(new Item(995, carried), false);
    Sailing.giveBoat(h.player, "raft", "the_pandemonium");
    Sailing.activeBoat(h.player).location = { kind: "sunk" };
    h.recover();
    h.choose(0);
    runTicks(1);
    h.answer(1);
    runTicks(1);
    assert.deepEqual([[h.player.getInventory().getAmount(995), h.bank.getAmount(995)], h.player.messages], [left, messages], `${carried} carried, ${banked} banked`);
  }
  clearTasks();
});

test("the recovery cost menu: don't ask again is saved and sent; no keeps the boat where it is", () => {
  clearTasks();
  const h = shipwrightHarness(10000);
  Sailing.giveBoat(h.player, "raft", "the_pandemonium");
  Sailing.giveBoat(h.player, "raft", "catherby");
  Sailing.activeBoat(h.player).location = { kind: "sunk" };

  h.recover();
  h.choose(1);
  runTicks(1);
  h.answer(3);
  runTicks(2);
  assert.deepEqual(h.player.getSailing().boats[1].location, { kind: "docked", dock: "catherby" }, "no, don't pay: nothing happens");
  assert.equal(h.bank.getAmount(995), 10000);

  h.recover();
  h.choose(1);
  runTicks(1);
  h.answer(2);
  assert.equal(h.attributes["sailing:recovery-cost-warning-dismissed"], 1);
  assert.equal(h.varbits.get(18139), 1, "boat_retrieve_cost_warning_dismissed");
  runTicks(1);
  assert.equal(h.bank.getAmount(995), 9750);

  // Dismissed: the next recovery calls the wizard a tick after the choice, with no menu.
  const boxes = h.player.boxes.length;
  h.recover();
  h.choose(0);
  runTicks(1);
  assert.equal(h.player.boxes.length, boxes, "no menu");
  assert.deepEqual(Sailing.activeBoat(h.player).location, { kind: "docked", dock: "the_pandemonium" });
  assert.equal(h.bank.getAmount(995), 9500);

  // The saved answer is sent again at login.
  h.varbits.delete(18139);
  h.shipwright.login({ player: h.player });
  assert.equal(h.varbits.get(18139), 1);
  clearTasks();
});

test("the Port Wizard says one of three lines, casts and leaves on live's ticks, and the shipwright explains a lost boat", () => {
  clearTasks();
  const ticks = [];
  let tick = 0;
  const wizard = {
    setPositionToFace() {},
    performAnimation: (animation) => ticks.push([tick, "anim", animation.getId()]),
    performGraphic: (graphic) => ticks.push([tick, "gfx", graphic.getId()]),
    forceChat: (text) => ticks.push([tick, "say", text]),
  };
  const h = shipwrightHarness(1000);
  h.attributes["sailing:recovery-cost-warning-dismissed"] = 1;
  const registered = registerPlugin("Shipwright.Sailing", {
    spawnNpc: (definition) => { ticks.push([tick, "spawn", definition.id]); return wizard; },
    removeNpc: () => ticks.push([tick, "gone"]),
  });
  Sailing.giveBoat(h.player, "raft", "the_pandemonium");
  Sailing.activeBoat(h.player).location = { kind: "sunk" };
  try {
    registered.npcs["Junior Jim"]["Recover-boat"]({
      player: h.player, npc: { getDefinition: () => ({ getName: () => "null" }) }, definition: { getName: () => "Junior Jim" },
    });
    h.choose(0);
    for (tick = 1; tick <= 12; tick++) {
      runTicks(1);
      if (h.player.boxes.length && !ticks.some(([, kind]) => kind === "done")) ticks.push([tick, "done"]);
    }
  } finally {
    clearTasks();
  }
  const spawned = ticks.find(([, kind]) => kind === "spawn");
  assert.ok([15378, 15379, 15380].includes(spawned[2]), "Perrie, Peter or Petra (Paulie never appears)");
  const at = (kind) => ticks.filter(([, k]) => k === kind).map(([t, , value]) => [t - spawned[0], value]);
  assert.deepEqual(at("anim"), [[0, 715], [3, 725], [6, 714]]);
  assert.deepEqual(at("gfx"), [[0, 1299], [3, 3546], [6, 111]]);
  const [[sayTick, line]] = at("say");
  assert.equal(sayTick, 2);
  assert.ok(["Another recovery? This won't take long...", "Need a recovery? One moment please...", "Recovery is it? Right, give me a moment..."].includes(line), line);
  assert.deepEqual(at("done").map(([t]) => t), [5], "the shipwright's word");
  assert.deepEqual(at("gone").map(([t]) => t), [9]);
  assert.equal(spawned[0], 1, "the wizard comes a tick after the choice");

  const lines = h.said();
  assert.equal(lines.map(([, text]) => text).slice(0, -1).join(" "),
    "All done! The boat is now docked here at the Pandemonium, but there's bad news, mate. Because the boat was lost at sea, the port wizard won't have been able to recover any fish, salvage, crates or bounty parts from your cargo hold.");
  assert.deepEqual(lines.at(-1), ["player", "Ah, I see. Thanks anyway."]);
});

/** Shipwright Sophie at Catherby, as the interaction resolves her (her own id, no multinpc). */
function sophie(player) {
  const definition = { getName: () => "Shipwright Sophie" };
  return { player, npc: { getId: () => 15365, getDefinition: () => definition }, definition };
}

test("Shipwright Sophie recovers a boat to Catherby, and the Port Wizard appears beside the player", () => {
  clearTasks();
  const h = shipwrightHarness(10000);
  const varps = new Map();
  const sender = h.player.getPacketSender();
  h.player.getPacketSender = () => new Proxy(sender, {
    get: (target, key) => key === "sendConfig" ? (id, value) => { varps.set(id, value); return target; } : target[key],
  });
  h.player.setLocation(new Location(2805, 3429, 0));
  Sailing.giveBoat(h.player, "raft", "the_pandemonium");

  h.shipwright.npcs["Shipwright Sophie"]["Recover-boat"](sophie(h.player));
  assert.equal(h.player.getInterfaceId(), 934);
  assert.equal(h.varbits.get(18553), 5, "the boat selection interface in Recover mode");
  assert.equal(varps.get(5005), 8593, "sailing_boat_selection_current_dock: Catherby's db row");
  h.attributes["sailing:recovery-cost-warning-dismissed"] = 1;
  h.choose(0);
  runTicks(1);

  assert.deepEqual(Sailing.activeBoat(h.player).location, { kind: "docked", dock: "catherby" });
  assert.equal(h.bank.getAmount(995), 9750);
  const wizard = h.shipwright.spawned;
  const [dx, dy] = [Math.abs(wizard.x - 2805), Math.abs(wizard.y - 3429)];
  assert.ok(Math.max(dx, dy) === 1 && wizard.z === 0, `the wizard stands next to the player, not on the gangplank (${wizard.x}, ${wizard.y})`);
  runTicks(5);
  assert.deepEqual(h.said(), [[15365, "All done! The boat is now docked here at Catherby."], ["player", "Thanks!"]],
    "a boat brought from another port gets the plain line, in Sophie's face");
  clearTasks();
});

test("a recovery stops if the player logs out before it happens, and the closing line waits for no other conversation", () => {
  clearTasks();
  const h = shipwrightHarness(10000);
  h.attributes["sailing:recovery-cost-warning-dismissed"] = 1;
  h.player.setLocation(new Location(2805, 3429, 0));
  Sailing.giveBoat(h.player, "raft", "the_pandemonium");
  let online = true;
  h.player.isRegistered = () => online;

  h.shipwright.npcs["Shipwright Sophie"]["Recover-boat"](sophie(h.player));
  h.choose(0);
  online = false;
  runTicks(2);
  assert.equal(h.bank.getAmount(995), 10000, "nothing is paid");
  assert.deepEqual(Sailing.activeBoat(h.player).location, { kind: "docked", dock: "the_pandemonium" });

  online = true;
  let talking = false;
  const manager = h.player.getDialogueManager();
  h.player.getDialogueManager = () => ({ ...manager, isActive: () => talking });
  h.shipwright.npcs["Shipwright Sophie"]["Recover-boat"](sophie(h.player));
  h.choose(0);
  runTicks(1);
  assert.equal(h.bank.getAmount(995), 9750);
  talking = true;
  runTicks(5);
  assert.equal(h.player.boxes.length, 0, "the shipwright doesn't talk over another conversation");
  clearTasks();
});

test("a fee paid from the inventory says nothing, and the wizard still leaves if the player logs out", () => {
  clearTasks();
  const removed = [];
  const wizard = { setPositionToFace() {}, performAnimation() {}, performGraphic() {}, forceChat() {} };
  const h = shipwrightHarness(0);
  h.attributes["sailing:recovery-cost-warning-dismissed"] = 1;
  const shipwright = registerPlugin("Shipwright.Sailing", {
    spawnNpc: () => wizard,
    removeNpc: (npc) => removed.push(npc),
  });
  h.player.setLocation(new Location(2805, 3429, 0));
  h.player.getInventory().add(new Item(995, 1000), false);
  Sailing.giveBoat(h.player, "raft", "the_pandemonium");
  try {
    shipwright.npcs["Shipwright Sophie"]["Recover-boat"](sophie(h.player));
    h.choose(0);
    runTicks(1);
    assert.equal(h.player.getInventory().getAmount(995), 750);
    assert.deepEqual(h.player.messages, [], "no payment message for the inventory");
    // Logging out stops the player's tasks (Player.onLogout); the wizard's are his own.
    TaskManager.cancelTasks(h.player);
    runTicks(9);
    assert.deepEqual(removed, [wizard], "the wizard is removed");
  } finally {
    clearTasks();
  }
});

test("a capsized boat shows as capsized, costs half its base fee more, and the shipwright says it had capsized", () => {
  clearTasks();
  const parts = require("../plugins/skills/sailing/BoatParts.Sailing");
  const { sendBoatVarbits } = require("../plugins/skills/sailing/BoatVarbits.Sailing");
  const h = shipwrightHarness(10000);
  h.attributes["sailing:recovery-cost-warning-dismissed"] = 1;
  h.player.setLocation(new Location(2805, 3429, 0));
  Sailing.giveBoat(h.player, "skiff", "the_pandemonium");
  const boat = Sailing.activeBoat(h.player);
  boat.location = { kind: "sunk" };
  boat.damage = parts.boatStats(boat).hitpoints;
  sendBoatVarbits(h.player);
  assert.equal(h.varbits.get(19260), 254, "the port varbit: capsized");

  h.shipwright.npcs["Shipwright Sophie"]["Recover-boat"](sophie(h.player));
  h.choose(0);
  runTicks(1);
  assert.equal(h.bank.getAmount(995), 10000 - 5625, "a wooden skiff: 3,750 and 1,875 for capsizing");
  assert.equal(boat.damage, 0, "recovered at full hitpoints");
  runTicks(5);
  assert.equal(h.said().map(([, text]) => text).slice(0, -1).join(" "),
    "All done! The boat is now docked here at Catherby. However, I'm afraid that because it had capsized, the port wizard won't have been able to recover any fish, salvage, crates or bounty parts from your cargo hold.");
  assert.deepEqual(h.said().at(-1), ["player", "Ah, I see. Thanks anyway."]);

  // A boat left at sea by a teleport keeps its hitpoints: lost at sea, the base fee.
  boat.location = { kind: "sunk" };
  boat.damage = 1;
  sendBoatVarbits(h.player);
  assert.equal(h.varbits.get(19260), 253, "the port varbit: lost at sea");
  assert.equal(parts.recoveryFee(boat), 3750);
  clearTasks();
});

test("a boat with cargo: the shipwright warns it will be lost, and keeping the cargo keeps the boat where it is", () => {
  clearTasks();
  const h = shipwrightHarness(10000);
  h.player.setLocation(new Location(2805, 3429, 0));
  Sailing.giveBoat(h.player, "raft", "the_pandemonium");
  const boat = Sailing.activeBoat(h.player);
  boat.cargo = [{ id: 31964, amount: 1 }];

  h.shipwright.npcs["Shipwright Sophie"]["Recover-boat"](sophie(h.player));
  h.choose(0);
  runTicks(1);
  assert.deepEqual(h.said(), [
    [15365, "Ah, it seems there's something in the cargo hold of that boat. If the port wizard recovers the boat, any fish, salvage, crates or bounty parts will be lost."],
    ["menu", "Recover your boat for 250 coins? Some cargo will be lost.", "Yes, recover it without cargo.", "No, I'd like to keep my cargo."],
  ]);
  h.answer(2);
  assert.deepEqual(h.said(), [["player", "I won't bother then. I'd like to keep my cargo."], [15365, "Understandable. Come back at any time."]]);
  runTicks(2);
  assert.deepEqual(boat.location, { kind: "docked", dock: "the_pandemonium" });
  assert.equal(h.bank.getAmount(995), 10000);
  clearTasks();
});

test("Junior Jim words the cargo warning his own way, and a large fee has its thousands separated", () => {
  clearTasks();
  const h = shipwrightHarness(10000);
  Sailing.giveBoat(h.player, "skiff", "catherby");
  const boat = Sailing.activeBoat(h.player);
  boat.parts.hull = 2;
  boat.cargo = [{ id: 31964, amount: 1 }];
  h.recover();
  h.choose(0);
  runTicks(1);
  assert.deepEqual(h.said()[0], [14972, "It seems there's something in the cargo hold of that boat, mate. If the port wizard recovers the boat, any fish, salvage, crates or bounty parts will be lost."]);
  assert.equal(h.said().at(-1)[1], "Recover your boat for 4,125 coins? Some cargo will be lost.", "a teak-hulled skiff");
  assert.equal(h.shown()[0].speakerName, "Junior Jim", "named as Jim, though his chat head is the nameless multinpc parent");
  h.answer(2);
  assert.deepEqual(h.said().at(-1), [14972, "No worries, mate. Come back at any time."]);
  clearTasks();
});

test("Recover-boat asks for a locked Bank PIN first, under its own feature", () => {
  clearTasks();
  const requests = [];
  const h = shipwrightHarness(1000);
  Sailing.giveBoat(h.player, "raft", "catherby");
  // A PIN this session hasn't entered: the guard claims the request.
  const locked = registerPlugin("Shipwright.Sailing", {
    emitCustomEvent: (name, payload) => {
      if (name !== "bank-pin:guard") return;
      requests.push(payload.feature);
      payload.locked = true;
    },
  });
  locked.npcs["Shipwright Sophie"]["Recover-boat"](sophie(h.player));
  assert.deepEqual(requests, ["boat-recovery"]);
  assert.equal(h.player.getInterfaceId(), -1, "no boat selection until the PIN is entered");
  assert.equal(require("../plugins/interface/data/bank-pin.json").guardTitles[requests[0]], "Boat Recovery", "the keypad's title");
  clearTasks();
});

test("the shipwright's boat-service dialogue steps are claimed, so they do not fall through", () => {
  const shipwright = registerPlugin("Shipwright.Sailing");
  const action = shipwright.events["npc-dialogue:action"];
  assert.equal(typeof action, "function", "Shipwright.Sailing handles dialogue actions");
  const player = sailor();
  const sender = new Proxy({}, { get: () => () => sender });
  player.getPacketSender = () => sender;
  player.setInterfaceId = () => player;
  const step = (target) => ({
    player, npc: { getDefinition: () => ({ getName: () => "null" }) },
    definition: { getName: () => "Junior Jim" },
    action: "open_interface", target, handled: false, end: false,
  });

  // The transcript's steps for buy, customise and recover each fire open_interface with a target,
  // and nothing claimed any of them, so the dialogue closed with nothing opened (#2747). Junior Jim
  // is the only shipwright without the NPC options, so on him these steps are the only route.
  // They open a tick later (once the dialogue has closed, as Destroy.Shipwright does), so the claim
  // is what a unit test can see; the open itself is exercised in game.
  for (const target of ["Boat Emporium", "Boat Customisation", "Recover Boat"]) {
    const wanted = step(target);
    action(wanted);
    assert.equal(wanted.handled, true, `${target} is claimed`);
    assert.equal(wanted.end, true, `${target} ends the dialogue`);
  }

  // Destroy Boat has its own listener in Destroy.Shipwright, and must not be swallowed here.
  const destroy = step("Destroy Boat");
  action(destroy);
  assert.equal(destroy.handled, false, "Destroy Boat is left to its own handler");

  // An unrelated target is still nobody's here.
  const unknown = step("Something Else");
  action(unknown);
  assert.equal(unknown.handled, false, "an unknown target is not claimed");

  // And a non-open_interface action is ignored outright.
  const otherAction = { ...step("Recover Boat"), action: "receive" };
  action(otherAction);
  assert.equal(otherAction.handled, false, "only open_interface steps are claimed");
});

/** Junior Jim's Buy-boat with the real Omnishop plugin, on one custom-event bus. */
function boatShopHarness({ sailingLevel = 1, coins = 0 } = {}) {
  const { PluginManager } = require("../dist/plugins/PluginManager");
  const core = PluginManager.getCoreApi();
  const events = {};
  const buttons = new Map();
  const npcs = {};
  const api = {
    core,
    onCustomEvent: (name, handler) => (events[name] ??= []).push(handler),
    emitCustomEvent: (name, payload) => (events[name] ?? []).forEach((handler) => handler(payload)),
    onInterfaceActionButton: (ids, handler) => [ids].flat().forEach((id) => buttons.set(id, handler)),
    onNpcInteraction: (name, actions) => { npcs[name] = actions; },
    onNpcDialogueCondition() {},
    onPlayerLogout() {},
    onPlayerLogin() {},
    persistAttribute() {},
    spawnNpc: () => null,
    removeNpc() {},
    onNpcDialogueVariant() {},
  };
  require("../plugins/interface/Omnishop.plugin").register(api);
  require("../plugins/skills/sailing/Shipwright.Sailing").register(api);
  const player = sailor();
  if (coins) player.getInventory().add(new Item(995, coins), false);
  let interfaceId = -1;
  const attributes = {};
  const varps = new Map();
  const varbits = new Map();
  const scripts = [];
  const sounds = [];
  const dialogues = [];
  const sender = new Proxy({}, {
    get: (_t, key) => (...args) => {
      if (key === "getVarp") return varps.get(args[0]) ?? 0;
      if (key === "sendConfig") varps.set(args[0], args[1]);
      if (key === "sendVarbit") varbits.set(args[0], args[1]);
      if (key === "sendInterfaceScript") scripts.push(args);
      if (key === "sendSoundEffect") sounds.push(args[0]);
      if (key === "sendInterfaceRemoval") interfaceId = -1;
      return sender;
    },
  });
  Object.assign(player, {
    getPacketSender: () => sender,
    getInterfaceId: () => interfaceId,
    setInterfaceId: (id) => { interfaceId = id; return player; },
    getAttribute: (key) => attributes[key],
    setAttribute: (key, value) => { attributes[key] = value; },
    getSkillManager: () => ({ getMaxLevel: () => sailingLevel }),
    getDialogueManager: () => ({ startDialogues: (chain) => dialogues.push(...chain.getDialogues().values()) }),
  });
  const component = (name) => core.CacheDefinitions.getComponentId(name);
  const click = (name, fields) => buttons.get(component(name))({ player, buttonId: component(name), handled: false, ...fields });
  const zigzag = (ints) => Buffer.from(ints.flatMap((value) => {
    const bytes = [];
    for (let v = (value << 1) ^ (value >> 31); ; v >>>= 7) {
      if (v < 0x80) return [...bytes, v];
      bytes.push((v & 0x7f) | 0x80);
    }
  }));
  return {
    player, varps, varbits, scripts, sounds, dialogues,
    open: () => npcs["Junior Jim"]["Buy-boat"]({
      player, npc: { getDefinition: () => ({ getName: () => "null" }) }, definition: { getName: () => "Junior Jim" },
    }),
    select: (entry) => click("omnishop_main:list", { slot: entry * 12, action: 1 }),
    requestInfo: (shop, entry) => click("omnishop_main:trigger_request_info", { action: 0, scriptTrigger: true, argsData: zigzag([shop, entry]) }),
    buy: () => click("omnishop_main:button_1", { action: 1 }),
  };
}

const BOAT_SHOP = 8548; // sailing_boat_shop

test("Junior Jim's Buy-boat opens the Boat Emporium and answers the info request as live OSRS does", () => {
  const h = boatShopHarness();
  h.open();
  assert.equal(h.player.getInterfaceId(), 819);
  assert.equal(h.varps.get(3874), BOAT_SHOP, "omnishop_lastshop");
  assert.equal(h.varps.get(3869), -1, "omnishop_selected_id");
  assert.deepEqual(h.scripts.find(([id]) => id === 7140)[1], [BOAT_SHOP, -1, -1], "omnishop_main_init");

  h.scripts.length = 0;
  h.select(1);
  assert.equal(h.varps.get(3869), 1);
  assert.deepEqual(h.scripts, [], "op1 only selects; the client asks for the text");
  h.requestInfo(BOAT_SHOP, 1);
  assert.deepEqual(h.scripts, [[9772, [BOAT_SHOP, -1, 1,
    "Sailing level: 15<br>Size: Small (2x5)<br>Player capacity: 5<br>Crew capacity: 2<br>Facility slots: 7<br><br>Comes with a pre-built basic cargo hold.",
    1, 0, 1]]]);
  h.requestInfo(BOAT_SHOP, 0);
  assert.equal(h.scripts[1][1][3], "Sailing level: 1<br>Size: Tiny (1x3)<br>Player capacity: 2<br>Crew capacity: 0<br>Facility slots: 1");
  h.requestInfo(BOAT_SHOP, 2);
  assert.equal(h.scripts[2][1][3], "Sailing level: 50<br>Size: Medium (3x10)<br>Player capacity: 10<br>Crew capacity: 5<br>Facility slots: 13<br><br>Comes with a pre-built basic cargo hold.");
});

test("buying a raft takes 1,000 coins, moors it at the shipwright's dock and shows its deed", () => {
  const h = boatShopHarness({ coins: 5000 });
  h.open();
  h.select(0);
  h.buy();
  assert.equal(h.player.getInventory().getAmount(995), 4000);
  const [boat] = h.player.getSailing().boats;
  assert.equal(boat.type, "raft");
  assert.deepEqual(boat.location, { kind: "docked", dock: "the_pandemonium" });
  assert.equal(h.varbits.get(19258), 1, "sailing_boat_1_owned");
  assert.ok(boat.name.slice(1).every((word) => word > 0), "a random name");
  assert.deepEqual(h.sounds, [2114]);
  assert.equal(h.player.getInterfaceId(), -1, "the shop closes");
  assert.equal(h.dialogues.length, 1);
  assert.equal(h.dialogues[0].getItemId(), 31993, "sailing_deed_raft");
  assert.equal(h.dialogues[0].getText(), "Your brand new boat has been delivered to the Pandemonium.");
  assert.ok(!h.scripts.some(([id]) => id === 501), "no currency redraw on the closed shop");
});

test("the Boat Emporium refuses a boat above the player's level, past their slots, or unpaid", () => {
  const h = boatShopHarness({ sailingLevel: 14, coins: 20000 });
  h.open();
  h.select(1);
  h.buy();
  assert.equal(h.player.messages.at(-1), "You need a Sailing level of 15 to buy a skiff.");
  h.select(0);
  h.buy();
  assert.equal(h.player.getSailing().boats.length, 1);
  h.open();
  h.select(0);
  h.buy();
  assert.equal(h.player.messages.at(-1), "You don't have a free boat slot.", "one boat below level 15");
  assert.equal(h.player.getInventory().getAmount(995), 19000);

  const poor = boatShopHarness({ sailingLevel: 15 });
  poor.open();
  poor.select(1);
  poor.buy();
  assert.equal(poor.player.messages.at(-1), "You don't have enough Coins.");
  assert.equal(poor.player.getSailing().boats.length, 0);
});

test("with more than one boat, the gangplank's Board asks which one", () => {
  const h = shipwrightHarness(0);
  const board = registerPlugin("Gangplank.Sailing").objects.Gangplank.Board;
  Sailing.giveBoat(h.player, "raft", "the_pandemonium");
  Sailing.giveBoat(h.player, "raft", "the_pandemonium");
  board({ player: h.player, location: { x: 3070, y: 2987, z: 0 } });
  assert.equal(h.player.getInterfaceId(), 934);
  assert.equal(h.varbits.get(18553), 3, "the boat selection interface in Board mode");
});

test("each owned boat is described to the client by its varbit block", () => {
  const { slotVarbits } = require("../plugins/skills/sailing/BoatVarbits.Sailing");
  const player = sailor();
  Sailing.giveBoat(player, "raft", "the_pandemonium", [0, 32, 57]);
  const raft = slotVarbits(0, player.getSailing().boats[0]);
  const expected = { 19258: 1, 19259: 0, 19260: 1, 19261: 255, 19262: 1, 19263: 0, 19264: 32, 19265: 57, 19273: 15, 19458: 20, 19463: 20 };
  for (const [id, value] of Object.entries(expected)) assert.equal(raft.get(Number(id)), value, `varbit ${id}`);
  player.getSailing().boats[0].location = { kind: "sunk" };
  assert.equal(slotVarbits(0, player.getSailing().boats[0]).get(19260), 253, "a sunk boat is \"lost at sea\" (port 0 is Port Sarim)");
  assert.equal(slotVarbits(2, undefined).get(19334), 0, "an empty slot isn't owned");
});

test("a boat's deck locs exist on the deck level people stand on, so clicks resolve", () => {
  const boat = BoatManager.spawn(1, { ...RAFT, locs: [{ id: 59554, x: 3, y: 4, level: 1, shape: 10, rotation: 0 }] }, AT_SEA);
  try {
    const [helm] = BoatManager.getDeck(boat).getObjects();
    assert.equal(helm.getId(), 59554);
    assert.deepEqual([helm.getLocation().getX(), helm.getLocation().getY(), helm.getLocation().getZ()],
      [boat.deckBaseX + 3, boat.deckBaseY + 4, 0]);
    assert.equal(helm.getPrivateArea(), BoatManager.getDeck(boat));
  } finally {
    BoatManager.dispose(boat);
  }
});

test("::raft gives a raft moored at The Pandemonium; ::boatinfo lists boats", () => {
  const commands = {};
  require("../plugins/skills/sailing/Commands.Sailing").register({
    registerCommand: (name, handler) => { commands[name] = handler; },
    persistAttribute: () => {},
  });
  const player = sailor();
  commands.raft({ player, parts: ["raft"] });
  const boat = Sailing.activeBoat(player);
  assert.deepEqual(boat.location, { kind: "docked", dock: "the_pandemonium" });
  assert.equal(boat.name[0], 0, "the first word list is empty in this revision");
  assert.ok(boat.name[1] > 0 && boat.name[2] > 0, "a new boat gets a random name");
  const name = boatName(boat);
  commands.boatinfo({ player, parts: ["boatinfo"] });
  assert.deepEqual(player.messages, [
    `The ${name}, a raft, is moored for you at The Pandemonium (slot 0).`,
    `Slot 0: raft "${name}", docked at the_pandemonium (active)`,
  ]);
});

test("::pandemonium is a developer command that teleports to the dock, sinking a boat you're on", () => {
  const { PlayerRights } = require("../dist/game/model/rights/PlayerRights");
  const commands = {};
  const rights = {};
  require("../plugins/skills/sailing/Commands.Sailing").register({
    registerCommand: (name, handler, minimum) => { commands[name] = handler; rights[name] = minimum; },
    persistAttribute: () => {},
  });
  assert.equal(rights.pandemonium, PlayerRights.DEVELOPER);

  const player = sailor();
  Sailing.giveBoat(player, "raft", DOCK.id);
  Sailing.board(player, DOCK.id);
  commands.pandemonium({ player, parts: ["pandemonium"] });
  const at = player.getLocation();
  assert.deepEqual([at.x, at.y, at.z], [DOCK.landing.x, DOCK.landing.y, DOCK.landing.z]);
  assert.equal(Sailing.activeBoat(player).location.kind, "sunk");
});

test("leaving the boat by logging out sends nothing to the (closed) client", () => {
  const { events } = registerPlugin("Panel.Sailing");
  let sent = 0;
  const player = { getPacketSender: () => { sent++; throw new Error("the socket is closed"); } };
  assert.doesNotThrow(() => events["sailing:left"]({ player, reason: "logout" }));
  assert.equal(sent, 0);
});

test("boarding sends the raft's varbits and stats as live OSRS does", () => {
  const [switchTab] = registerPlugin("Panel.Sailing").interfaceClicks;
  const player = sailor();
  const varbits = new Map();
  const varps = new Map();
  const sender = new Proxy({}, {
    get: (_t, key) => key === "sendVarbit"
      ? (id, value) => { varbits.set(id, value); return sender; }
      : key === "sendConfig"
        ? (id, value) => { varps.set(id, value); return sender; }
        : () => sender,
  });
  player.getPacketSender = () => sender;
  Sailing.giveBoat(player, "raft", "the_pandemonium");
  Sailing.board(player, "the_pandemonium");
  try {
    switchTab({ player, groupId: 593, childId: 48, handled: false });
    // Boat slot (from 1) and type (raft 0).
    for (const [id, value] of [[19121, 1], [18554, 1], [19130, 1], [19137, 0], [19143, 0]]) {
      assert.equal(varbits.get(id), value, `varbit ${id}`);
    }
    // Speed stats: base 192 (1.5 tiles a tick), cap 320, boost 20, acceleration 64.
    for (const [id, value] of [[19250, 192], [19251, 320], [19256, 20], [19257, 64]]) {
      assert.equal(varbits.get(id), value, `varbit ${id}`);
    }
    assert.equal(varbits.has(19145), false, "OSRS doesn't set the last-dock varbit on boarding");
    for (const [id, value] of [[5117, 8110], [5147, 1], [5159, 24], [5160, 11], [5161, 6], [5162, 9], [5163, 4], [5164, 13], [5165, 26]]) {
      assert.equal(varps.get(id), value, `varp ${id}`);
    }
  } finally {
    Sailing.disembark(player, "the_pandemonium");
  }
});

test("off a boat, the combat tab offers the sidepanel as the Sailing side panel setting says", () => {
  const { events, login } = registerPlugin("Panel.Sailing");
  const player = sailor();
  player.performAnimation = () => {};
  const varbits = new Map();
  const sender = new Proxy({}, {
    get: (_t, key) => key === "sendVarbit"
      ? (id, value) => { varbits.set(id, value); return sender; }
      : key === "getVarbit" ? (id) => varbits.get(id) ?? 0 : () => sender,
  });
  player.getPacketSender = () => sender;
  const FROM_COMBAT_TAB = 19153; // sailing_sidepanel_visible_from_combat_tab
  const ONLY_ON_BOAT = 18131; // settings_sailing_side_panel_onlyonboat, row 454
  const SAILING_INTRO = 18314;
  const BOARDED_BOAT = 19136;
  const choose = (option) => events["settings:option-chosen"]({ player, settingId: 454, option, handled: false });

  login({ player });
  assert.equal(varbits.get(FROM_COMBAT_TAB), 0, "not offered before The Pandemonium reaches stage 6");
  varbits.set(SAILING_INTRO, 6);
  events["quest:stage-changed"]({ player, key: "pandemonium", stage: 6 });
  assert.equal(varbits.get(FROM_COMBAT_TAB), 1, "offered once it does");
  varbits.set(FROM_COMBAT_TAB, 0);
  login({ player });
  assert.equal(varbits.get(FROM_COMBAT_TAB), 1, "Always show (the default) offers it at login");

  choose(1);
  assert.equal(varbits.get(FROM_COMBAT_TAB), 0, "Only show on boat");
  choose(0);
  assert.equal(varbits.get(FROM_COMBAT_TAB), 1, "Always show");

  varbits.set(BOARDED_BOAT, 1).set(FROM_COMBAT_TAB, 1);
  choose(1);
  assert.equal(varbits.get(FROM_COMBAT_TAB), 1, "aboard, the panel stays offered");
  varbits.set(ONLY_ON_BOAT, 1);
  events["sailing:left"]({ player, boat: null, reason: "disembark" });
  assert.equal(varbits.get(FROM_COMBAT_TAB), 0, "leaving with Only show on boat");

  varbits.set(ONLY_ON_BOAT, 0).set(BOARDED_BOAT, 1).set(FROM_COMBAT_TAB, 1);
  events["sailing:left"]({ player, boat: null, reason: "disembark" });
  assert.equal(varbits.get(FROM_COMBAT_TAB), 1, "leaving with Always show keeps it");
  assert.equal(varbits.get(BOARDED_BOAT), 0);
});

test("the combat tab's View button shows the sailing sidepanel aboard, and Combat Options switches back", () => {
  const { WeaponInterfaceManager } = require("../dist/game/content/combat/WeaponInterfaceManager");
  const [switchTab] = registerPlugin("Panel.Sailing").interfaceClicks;
  const player = sailor();
  const mounted = [];
  const events = [];
  const sender = new Proxy({}, {
    get: (_t, key) => key === "sendSubInterface"
      ? (uid, group) => { mounted.push([uid >>> 16, uid & 0xffff, group]); return sender; }
      : key === "sendInterfaceFlagsRange"
        ? (uid, from, to, flags) => { events.push([uid >>> 16, uid & 0xffff, from, to, flags]); return sender; }
        : key === "getVarbit" ? () => 0 : () => sender,
  });
  player.getPacketSender = () => sender;

  const click = (groupId, childId) => {
    const event = { player, groupId, childId, handled: false };
    switchTab(event);
    return event.handled;
  };
  assert.equal(click(593, 48), true);
  assert.deepEqual(mounted, [], "not aboard: nothing to show");

  Sailing.giveBoat(player, "raft", "the_pandemonium");
  Sailing.board(player, "the_pandemonium");
  click(593, 48);
  assert.deepEqual(mounted, [[161, 76, 937]]);
  assert.deepEqual(events, [[937, 1, 0, 12, 2], [937, 25, 0, 16, 30], [937, 26, 0, 16, 4096], [937, 20, 0, 16, 2], [937, 29, 0, 11, 2],
    [937, 10, 0, 1, 16384], [937, 38, 0, 3, 2]],
    "View Combat Options, the raft's facility buttons and their NPC target layer, the crew picker, its Back button, the crew "
    + "list's player target layer and the crew tab's radio buttons get OSRS's event ranges, in live's order");

  const assign = WeaponInterfaceManager.assign;
  let restored = 0;
  WeaponInterfaceManager.assign = () => { restored++; };
  try {
    assert.equal(click(937, 1), true);
  } finally {
    WeaponInterfaceManager.assign = assign;
  }
  assert.equal(restored, 1);
  assert.equal(click(593, 12), false, "other combat buttons are left alone");
  Sailing.disembark(player, "the_pandemonium");
});

test("off a boat, the combat tab's View button opens the sidepanel while the setting offers it", () => {
  const { WeaponInterfaceManager } = require("../dist/game/content/combat/WeaponInterfaceManager");
  const [switchTab] = registerPlugin("Panel.Sailing").interfaceClicks;
  const player = sailor();
  const mounted = [];
  const events = [];
  const varbits = new Map();
  const sender = new Proxy({}, {
    get: (_t, key) => key === "sendSubInterface"
      ? (uid, group, _type, bundle) => { mounted.push([uid >>> 16, uid & 0xffff, group, bundle]); return sender; }
      : key === "sendInterfaceFlagsRange"
        ? (uid, from, to, flags) => { events.push([uid >>> 16, uid & 0xffff, from, to, flags]); return sender; }
        : key === "sendVarbit" ? (id, value) => { varbits.set(id, value); return sender; }
          : key === "getVarbit" ? (id) => varbits.get(id) ?? 0 : () => sender,
  });
  player.getPacketSender = () => sender;
  const SIDEPANEL_VISIBLE = 19151;
  const ONLY_ON_BOAT = 18131;
  const SAILING_INTRO = 18314;
  const click = (groupId, childId) => switchTab({ player, groupId, childId, handled: false });

  click(593, 48);
  assert.deepEqual(mounted, [], "before The Pandemonium offers it, the button isn't there");

  varbits.set(SAILING_INTRO, 6).set(ONLY_ON_BOAT, 1);
  click(593, 48);
  assert.deepEqual(mounted, [], "Only show on boat: no panel off a boat");

  varbits.set(ONLY_ON_BOAT, 0);
  click(593, 48);
  assert.equal(mounted.length, 1, "Always show: the panel opens");
  assert.deepEqual(mounted[0].slice(0, 3), [161, 76, 937], "on the combat tab");
  assert.equal(varbits.get(SIDEPANEL_VISIBLE), 1);
  assert.deepEqual(events, [[937, 1, 0, 12, 2], [937, 29, 0, 11, 2], [937, 38, 0, 3, 2]],
    "View Combat Options and the crew tab's buttons; no facilities without a boat");

  const assign = WeaponInterfaceManager.assign;
  let restored = 0;
  WeaponInterfaceManager.assign = () => { restored++; };
  try {
    click(937, 1);
  } finally {
    WeaponInterfaceManager.assign = assign;
  }
  assert.equal(restored, 1, "Combat Options brings the combat tab back");
  assert.equal(varbits.get(SIDEPANEL_VISIBLE), 0);
});

// --- Cargo hold.

function holdHarness() {
  const hold = registerPlugin("CargoHold.Sailing");
  const player = sailor();
  player.attributes = new Map();
  let interfaceId = -1;
  let amountAction = null;
  player.getInterfaceId = () => interfaceId;
  player.setInterfaceId = (id) => { interfaceId = id; return player; };
  player.setEnteredAmountAction = (action) => { amountAction = action; };
  const sent = { inventories: [], varps: new Map(), varbits: new Map(), sounds: [], scripts: [], prompt: null };
  const record = {
    sendInventory: (id, capacity, items) => sent.inventories.push({ id, capacity, items: items.map((slot) => slot && { ...slot }) }),
    sendConfig: (id, value) => sent.varps.set(id, value),
    sendVarbit: (id, value) => sent.varbits.set(id, value),
    sendSoundEffect: (id) => sent.sounds.push(id),
    sendInterfaceScript: (id, args) => sent.scripts.push([id, ...(args ?? [])]),
    sendEnterAmountPrompt: (title) => { sent.prompt = title; },
  };
  const sender = new Proxy({}, { get: (_t, key) => (...args) => {
    if (key === "getVarbit") return sent.varbits.get(args[0]) ?? 0;
    record[key]?.(...args); return sender;
  } });
  player.getPacketSender = () => sender;
  Sailing.giveBoat(player, "raft", DOCK.id, [0, 32, 57]); // "Extreme Pride"
  Sailing.board(player, DOCK.id);
  const click = (groupId, childId, action, slot, itemId) => {
    const event = { player, groupId, childId, action, slot, itemId, handled: false };
    hold.interfaceClicks[0](event);
    return event.handled;
  };
  const slotOf = (id) => player.getInventory().getItems().findIndex((item) => item?.getId() === id);
  const give = (id, amount = 1) => player.getInventory().add(new Item(id, amount), false);
  return {
    hold, player, sent, click, slotOf, give,
    boat: () => Sailing.activeBoat(player),
    open: () => hold.objects["Basic cargo hold"].Open({ player }),
    answer: (amount) => amountAction.execute(amount),
    done: () => Sailing.disembark(player, DOCK.id),
  };
}

test("opening the cargo hold sends the boat's hold and opens 943 and 944 as live OSRS does", () => {
  const h = holdHarness();
  try {
    h.give(31964);
    h.give(8794);
    h.open();
    assert.equal(h.player.getInterfaceId(), 943);
    assert.equal(h.sent.varps.get(5204), 963, "the raft in slot 0 uses inventory 963");
    assert.deepEqual(h.sent.inventories.at(-1), { id: 963 + 32768, capacity: 20, items: [] },
      "sent as the scripts' \"other\" inventory, as live OSRS does");
    assert.equal(h.sent.varps.get(5205), 1, "only the repair kit's slot can be deposited");
    assert.ok(h.sent.sounds.includes(10907));
    assert.ok(h.sent.scripts.some(([id, frame, title]) => id === 227 && frame === ((943 << 16) | 1) && title === "Cargo Hold: Extreme Pride"));
  } finally {
    h.done();
  }
});

test("depositing and withdrawing follow the selected quantity and the op", () => {
  const h = holdHarness();
  try {
    for (let i = 0; i < 3; i++) h.give(31964);
    h.open();
    assert.equal(h.click(944, 1, 1, h.slotOf(31964), 31964), true);
    assert.equal(cargo.countIn(h.boat(), 31964), 1, "op 1 with quantity 1 deposits one");
    assert.equal(h.sent.varbits.get(19210), 5, "the sidepanel counts 5 uses per kit in the hold");

    h.click(943, 21, 1);
    assert.equal(h.sent.varbits.get(4430), 1, "the 5 button sets depositbox_mode 1");
    h.click(944, 1, 1, h.slotOf(31964), 31964);
    assert.equal(cargo.countIn(h.boat(), 31964), 3, "op 1 with quantity 5 deposits the other two");
    assert.equal(h.player.getInventory().getAmount(31964), 0);

    h.click(943, 10, 2, 0, 31964);
    assert.equal(h.player.getInventory().getAmount(31964), 1, "op 2 is always 1");
    h.click(943, 10, 6, 1, 31964);
    assert.equal(h.player.getInventory().getAmount(31964), 3, "op 6 is All, across the kit's slots");
    assert.equal(h.sent.varbits.get(19210), 0);
  } finally {
    h.done();
  }
});

test("the hold refuses preset food (PvP presets), so it never comes back plain; Deposit inventory leaves it", () => {
  const h = holdHarness();
  try {
    const SHARK = 385;
    const preset = (amount) => {
      const item = new Item(SHARK, amount);
      for (const meta of [Item.UNTRADEABLE_META, Item.UNBANKABLE_META, Item.PRESET_META]) item.setMetaValue(meta, true);
      return item;
    };
    h.player.getInventory().add(preset(1), false);
    h.player.getInventory().add(preset(1), false);
    h.give(SHARK);
    h.open();
    h.click(944, 1, 1, h.slotOf(SHARK), SHARK);
    assert.equal(cargo.countIn(h.boat(), SHARK), 0, "the preset shark clicked is refused");
    assert.equal(h.player.messages.at(-1), "Preset items cannot be used for this.");
    h.click(943, 15, 1); // Deposit inventory
    assert.equal(cargo.countIn(h.boat(), SHARK), 1, "only the plain shark goes in");
    assert.equal(h.player.getInventory().getAmount(SHARK), 2, "the two preset sharks stay");
  } finally {
    h.done();
  }
});

test("X prompts for an amount, and the hold refuses what it can't store", () => {
  const h = holdHarness();
  try {
    for (let i = 0; i < 3; i++) h.give(31964);
    h.give(8794);
    h.open();
    h.click(944, 1, 5, h.slotOf(31964), 31964);
    assert.equal(h.sent.prompt, "Enter amount:");
    h.answer(2);
    assert.equal(cargo.countIn(h.boat(), 31964), 2);

    h.click(944, 1, 1, h.slotOf(8794), 8794);
    assert.deepEqual(h.player.messages.slice(-1), ["The cargo hold cannot store that item."]);
    assert.equal(h.player.getInventory().getAmount(8794), 1);
  } finally {
    h.done();
  }
});

test("a stack takes one slot, and a full hold says so", () => {
  const h = holdHarness();
  try {
    h.give(2, 500);
    for (let i = 0; i < 26; i++) h.give(31964);
    h.open();
    h.click(943, 24, 1);
    h.click(944, 1, 1, h.slotOf(2), 2);
    assert.deepEqual(h.boat().cargo[0], { id: 2, amount: 500 });
    h.click(944, 1, 1, h.slotOf(31964), 31964);
    assert.equal(cargo.countIn(h.boat(), 31964), 19, "the raft's 20 slots, one used by the cannonballs");
    assert.equal(h.player.getInventory().getAmount(31964), 7);
    assert.deepEqual(h.player.messages.slice(-1), ["The cargo hold is full. It has a max capacity of 20."]);
  } finally {
    h.done();
  }
});

test("withdrawing onto a stack takes only what fits under 2,147,483,647; the rest stays in the hold (#773)", () => {
  const h = holdHarness();
  try {
    const MAX = 2147483647;
    h.give(2, 1000);
    h.open();
    h.click(943, 24, 1); // All
    h.click(944, 1, 1, h.slotOf(2), 2);
    assert.equal(cargo.countIn(h.boat(), 2), 1000);
    h.give(2, MAX - 600);
    h.click(943, 10, 6, 0, 2); // Withdraw-All
    assert.equal(h.player.getInventory().getAmount(2), MAX, "the stack fills to the cap");
    assert.equal(cargo.countIn(h.boat(), 2), 400, "and the 400 that don't fit stay in the hold");
    h.click(943, 10, 6, 0, 2);
    assert.equal(cargo.countIn(h.boat(), 2), 400, "a full stack takes none");
    assert.deepEqual(h.player.messages.slice(-1), ["You don't have enough inventory space."]);
  } finally {
    h.done();
  }
});

test("tools go to the tools compartment and come back out, without using space", () => {
  const h = holdHarness();
  try {
    h.give(31986);
    h.give(7534);
    h.give(7535);
    h.open();
    h.click(943, 15, 1);
    assert.deepEqual(h.player.getSailing().tools.sort(), [0, 4]);
    assert.equal(h.player.getInventory().getValidItems().length, 0);
    assert.deepEqual(h.boat().cargo, [], "tools take no hold space");
    assert.ok(h.sent.sounds.includes(10905));

    h.click(943, 18, 1, 4);
    assert.equal(h.player.getInventory().getAmount(7534) + h.player.getInventory().getAmount(7535), 2);
    assert.deepEqual(h.player.messages.slice(-1), ["You collect some diving gear from the tools compartment."]);
    assert.deepEqual(h.player.getSailing().tools, [0]);
    assert.ok(h.sent.sounds.includes(2582));
  } finally {
    h.done();
  }
});

test("a tool already in the tools compartment is not stored again, so a second copy is never deleted", () => {
  const h = holdHarness();
  try {
    h.give(31803); // spyglass
    h.open();
    h.click(943, 15, 1); // Deposit inventory
    assert.deepEqual(h.player.getSailing().tools, [1]);
    assert.equal(h.player.getInventory().getAmount(31803), 0);

    h.give(31803); // a second spyglass
    h.click(943, 15, 1);
    assert.equal(h.player.getInventory().getAmount(31803), 1, "Deposit inventory leaves the second spyglass held");
    h.click(944, 1, 1, h.slotOf(31803), 31803); // Deposit-1 on it in the side panel
    assert.equal(h.player.getInventory().getAmount(31803), 1, "Deposit-1 leaves it held too");
    assert.equal(h.player.messages.at(-1), "You already have a spyglass in your tools compartment.");

    h.give(7534);
    h.give(7535);
    h.click(943, 15, 1);
    assert.deepEqual(h.player.getSailing().tools.sort(), [1, 4]);
    h.give(7534);
    h.give(7535);
    h.click(943, 15, 1);
    assert.equal(h.player.getInventory().getAmount(7534) + h.player.getInventory().getAmount(7535), 2, "a second set of diving gear stays held");
  } finally {
    h.done();
  }
});

test("Deposit inventory with nothing storable says so, with the refusal sound", () => {
  const h = holdHarness();
  try {
    h.give(8794); // a saw: the hold can't store it
    h.open();
    h.click(943, 15, 1);
    assert.equal(h.player.messages.at(-1), "You have nothing suitable to deposit.");
    assert.equal(h.sent.sounds.at(-1), 2277);
    assert.equal(h.player.getInventory().getAmount(8794), 1);
  } finally {
    h.done();
  }
});

test("taking a tool with no room names the slots needed and plays the refusal sound", () => {
  const h = holdHarness();
  try {
    h.give(31803); // spyglass
    h.give(7534);
    h.give(7535);
    h.open();
    h.click(943, 15, 1);
    assert.deepEqual(h.player.getSailing().tools.sort(), [1, 4]);
    h.give(2, 1);
    for (let i = 0; h.player.getInventory().getFreeSlots() > 0; i++) h.give(31964);
    h.click(943, 18, 1, 1);
    assert.equal(h.player.messages.at(-1), "You need one free slot to take a spyglass from the tools compartment.");
    assert.equal(h.sent.sounds.at(-1), 2277);
    assert.deepEqual(h.player.getSailing().tools.sort(), [1, 4], "the spyglass stays in the compartment");

    h.player.getInventory().delete(31964, 1);
    h.click(943, 18, 1, 4);
    assert.equal(h.player.messages.at(-1), "You need two free slots to take some diving gear from the tools compartment.");
    h.click(943, 18, 1, 1);
    assert.equal(h.player.getInventory().getAmount(31803), 1, "one free slot is enough for the spyglass");
  } finally {
    h.done();
  }
});

test("the crowbar can't be taken while one is carried; other tools can", () => {
  const h = holdHarness();
  try {
    h.give(31807); // crowbar
    h.give(31803); // spyglass
    h.open();
    h.click(943, 15, 1);
    assert.deepEqual(h.player.getSailing().tools.sort(), [1, 3]);
    h.give(31807);
    h.give(31803);
    h.click(943, 18, 1, 3);
    assert.equal(h.player.messages.at(-1), "You already have a crowbar in your inventory.");
    assert.equal(h.sent.sounds.at(-1), 2277);
    assert.equal(h.player.getInventory().getAmount(31807), 1);
    assert.deepEqual(h.player.getSailing().tools.sort(), [1, 3]);
    h.click(943, 18, 1, 1);
    assert.equal(h.player.getInventory().getAmount(31803), 2, "a carried spyglass doesn't stop taking the stored one");
  } finally {
    h.done();
  }
});

test("each part of diving gear goes in on its own click, and only the stored parts come back", () => {
  const h = holdHarness();
  try {
    h.give(7534); // helmet
    h.give(7535); // apparatus
    h.open();
    h.click(944, 1, 1, h.slotOf(7534), 7534);
    assert.equal(h.player.getInventory().getAmount(7534), 0, "the helmet goes in");
    assert.equal(h.player.getInventory().getAmount(7535), 1, "the apparatus stays");
    assert.deepEqual(h.player.getSailing().tools, [4]);
    assert.deepEqual(h.player.getSailing().missingToolParts, [7535]);

    const saved = normalizeSailingState(JSON.parse(JSON.stringify(h.player.getSailing())));
    assert.deepEqual(saved.missingToolParts, [7535], "the missing part is saved");

    h.click(943, 18, 1, 4);
    assert.equal(h.player.getInventory().getAmount(7534), 1, "only the helmet comes back");
    assert.equal(h.player.getInventory().getAmount(7535), 1);
    assert.deepEqual(h.player.getSailing().tools, []);
    assert.equal(h.player.getSailing().missingToolParts, undefined);

    h.click(944, 1, 1, h.slotOf(7535), 7535);
    h.click(944, 1, 1, h.slotOf(7534), 7534);
    assert.equal(h.player.getInventory().getAmount(7534) + h.player.getInventory().getAmount(7535), 0);
    assert.equal(h.player.getSailing().missingToolParts, undefined, "both parts stored");
    h.click(943, 18, 1, 4);
    assert.equal(h.player.getInventory().getAmount(7534) + h.player.getInventory().getAmount(7535), 2);
    assert.equal(normalizeSailingState(JSON.parse(JSON.stringify(h.player.getSailing()))).missingToolParts, undefined);
  } finally {
    h.done();
  }
});

test("the stack toggle flips cargo_hold_draw_stacked, and the hold remembers it", () => {
  const h = holdHarness();
  try {
    h.open();
    assert.equal(h.sent.varbits.get(19592), 0);
    h.click(943, 3, 1);
    assert.equal(h.sent.varbits.get(19592), 1);
    h.sent.varbits.clear();
    h.open();
    assert.equal(h.sent.varbits.get(19592), 1, "sent again on opening");
    h.click(943, 3, 1);
    assert.equal(h.sent.varbits.get(19592), 0);
  } finally {
    h.done();
  }
});

test("Deposit Cargo and Deposit Salvage only take their own items", () => {
  const h = holdHarness();
  try {
    h.give(31964);
    h.open();
    h.click(943, 13, 1);
    assert.deepEqual(h.player.messages.slice(-1), ["You have no cargo to deposit."]);
    h.click(943, 14, 1);
    assert.deepEqual(h.player.messages.slice(-1), ["You have no salvage to deposit."]);
    assert.ok(h.sent.sounds.includes(2277));
    h.give(32435);
    h.click(943, 13, 1);
    assert.equal(cargo.countIn(h.boat(), 32435), 1);
    assert.equal(cargo.countIn(h.boat(), 31964), 0, "the repair kit isn't cargo");
  } finally {
    h.done();
  }
});

test("a shipwright's recovery loses courier crates, salvage and fish, and keeps supplies", () => {
  const h = shipwrightHarness(1000);
  Sailing.giveBoat(h.player, "raft", "the_pandemonium");
  const boat = Sailing.activeBoat(h.player);
  boat.location = { kind: "sunk" };
  boat.cargo = [{ id: 32435, amount: 1 }, { id: 31964, amount: 1 }, { id: 385, amount: 1 }];
  clearTasks();
  h.recover();
  h.choose(0);
  runTicks(1);
  h.answer(1);
  assert.equal(boat.location.kind, "sunk", "nothing happens until the menu's yes is taken");
  runTicks(1);
  assert.equal(boat.location.kind, "docked");
  assert.deepEqual(boat.cargo, [null, { id: 31964, amount: 1 }, null]);
  clearTasks();
});

test("the hold's item ops map to amounts as cache scripts 8873 and 8896 label them", () => {
  const { opAmount } = require("../plugins/skills/sailing/CargoHold.Sailing");
  const player = { getAttribute: () => 4 };
  assert.equal(opAmount(player, 1), 10, "op 1 is the selected quantity (mode 4 = 10)");
  assert.deepEqual([2, 3, 4, 6].map((op) => opAmount(player, op)), [1, 5, 10, Number.MAX_SAFE_INTEGER]);
  assert.equal(opAmount(player, 5), undefined, "X prompts");
});

test("::sailingtools shows every tool, and the hold keeps sending it after a relog", () => {
  const { PlayerRights } = require("../dist/game/model/rights/PlayerRights");
  const commands = {};
  const rights = {};
  const persisted = [];
  require("../plugins/skills/sailing/Commands.Sailing").register({
    registerCommand: (name, handler, minimum) => { commands[name] = handler; rights[name] = minimum; },
    persistAttribute: (key) => persisted.push(key),
  });
  assert.equal(rights.sailingtools, PlayerRights.DEVELOPER);
  assert.ok(persisted.includes("sailing:tools-unlocked"));

  const h = holdHarness();
  try {
    h.open();
    assert.equal(h.sent.varbits.has(18314), false, "not unlocked: only the captain's log shows");
    commands.sailingtools({ player: h.player, parts: ["sailingtools"] });
    assert.deepEqual([18314, 18282, 18317, 1895].map((id) => h.sent.varbits.get(id)), [50, 40, 20, 40]);
    h.sent.varbits.clear();
    h.open();
    assert.equal(h.sent.varbits.get(18314), 50, "opening the hold sends them again");
  } finally {
    h.done();
  }
});

// --- Skiff and sloop.

test("the skiff and sloop moor at their own spot and board onto the captured deck tiles", () => {
  for (const [type, boardingTile, speed] of [["skiff", [4, 4], 192], ["sloop", [3, 8], 192]]) {
    const player = sailor();
    Sailing.giveBoat(player, type, "the_pandemonium");
    assert.equal(Sailing.board(player, "the_pandemonium"), null, type);
    const boat = BoatManager.getBoatAboard(player);
    try {
      assert.deepEqual(tileOf(player), [boat.deckBaseX + boardingTile[0], boat.deckBaseY + boardingTile[1], 0], type);
      assert.equal(boat.fineX, 3075 * 128 + 64, `${type} moors one tile east of the raft, as captured`);
      assert.equal(boat.baseSpeed, speed, `${type}'s wooden hull sails 1.5 tiles a tick`);
      boat.moveMode = BoatMoveMode.Full;
      boat.velocity = boat.baseSpeed;
      const startY = boat.fineY;
      tickBoat(boat, () => true);
      assert.equal(boat.fineY - startY, speed);
    } finally {
      Sailing.disembark(player, "the_pandemonium");
    }
  }
});

test("boarding a new skiff sends its base-tier stats and only its cargo hold", () => {
  const [switchTab] = registerPlugin("Panel.Sailing").interfaceClicks;
  const player = sailor();
  const varbits = new Map();
  const varps = new Map();
  const sender = new Proxy({}, {
    get: (_t, key) => (...args) => {
      if (key === "sendVarbit") varbits.set(args[0], args[1]);
      if (key === "sendConfig") varps.set(args[0], args[1]);
      return sender;
    },
  });
  player.getPacketSender = () => sender;
  Sailing.giveBoat(player, "skiff", "the_pandemonium");
  Sailing.board(player, "the_pandemonium");
  try {
    switchTab({ player, groupId: 593, childId: 48, handled: false });
    // Wooden hull, bronze keel, wooden helm, sails and trim (the cache's part rows): HP 30 + 50.
    const expected = {
      19137: 1, // boat type: skiff
      19156: 0, 19160: 0, 19161: 0, 19162: 1, // only the basic cargo hold, in hotspot 6
      19154: 0, 19155: 0, 19167: 0, 19168: 0, 19172: 0, // every part at its base tier
      19248: 0, 19249: 0, 19252: 0, 19253: 0, 19254: 0, 19255: 0, // no resistances
      19250: 192, 19251: 384, 19256: 20, 19257: 64, 19177: 80, // speed cap from the wooden hull's row
    };
    for (const [id, value] of Object.entries(expected)) assert.equal(varbits.get(Number(id)), value, `varbit ${id}`);
    assert.equal(varps.get(5117), 8111);
    assert.equal(varps.get(5148), 100, "armour from the bronze keel");
  } finally {
    Sailing.disembark(player, "the_pandemonium");
  }
});

test("::skiff and ::sloop moor new boats for testing", () => {
  const commands = {};
  require("../plugins/skills/sailing/Commands.Sailing").register({
    registerCommand: (name, handler) => { commands[name] = handler; },
    persistAttribute: () => {},
  });
  const player = sailor();
  commands.skiff({ player, parts: ["skiff"] });
  commands.sloop({ player, parts: ["sloop"] });
  assert.deepEqual(player.getSailing().boats.map((boat) => boat.type), ["skiff", "sloop"]);
});

// --- Boat parts and the shipyard.

test("the Build trigger's argument decodes as the live capture's option row", () => {
  const { readOptionRow } = require("../plugins/skills/sailing/Shipyard.Sailing");
  // Live OSRS sent [-90, -127, 1, 0] building a camphor skiff hull: row 8275.
  assert.equal(readOptionRow(Buffer.from([0xa6, 0x81, 0x01, 0x00])), 8275);
  assert.equal(readOptionRow(Buffer.alloc(0)), undefined);
});

test("the side panel shows an inoculation station's fetid water and a helm's tangled kelp resistance", () => {
  const { boatType } = require("../plugins/skills/sailing/SailingContent.Sailing");
  const facilities = require("../plugins/skills/sailing/BoatFacilities.Sailing");
  const { describeBoat } = require("../plugins/skills/sailing/Sidepanel.Sailing");
  const boat = { type: "sloop", parts: { hull: 0, keel: 0, sails: 0, helm: 3 } };
  const shown = () => {
    const values = describeBoat(boatType("sloop"), boat);
    return { fetid: values[19252], kelp: values[19254] };
  };
  assert.deepEqual(shown(), { fetid: 0, kelp: 0 });
  boat.parts.helm = 4;
  assert.deepEqual(shown(), { fetid: 0, kelp: 1 }, "an adamant helm");
  const STATIONS = [8519, 8520];
  const hotspot = facilities.hotspotsOf("sloop").find(({ allowed }) => STATIONS.some((row) => allowed.includes(row)));
  facilities.setFacility(boat, hotspot.id, STATIONS.find((row) => hotspot.allowed.includes(row)));
  assert.deepEqual(shown(), { fetid: 1, kelp: 1 }, "an inoculation station");
  facilities.setFacility(boat, hotspot.id, undefined);
  assert.deepEqual(shown(), { fetid: 0, kelp: 1 }, "and none once it's removed");
});

test("a boat's parts rebuild the captured upgraded boats from the cache", () => {
  const parts = require("../plugins/skills/sailing/BoatParts.Sailing");
  const { boatType } = require("../plugins/skills/sailing/SailingContent.Sailing");
  const locIds = (spec) => Object.fromEntries(spec.locs.filter((loc) => loc.part).map((loc) => [loc.part, loc.id]));
  // The captured skiff: camphor hull, steel keel, teak sails, oak helm.
  const skiff = { type: "skiff", parts: { hull: 4, keel: 2, sails: 2, helm: 1 } };
  const skiffSpec = parts.specFor(skiff, boatType("skiff"));
  assert.equal(skiffSpec.templateChunkX, 484, "camphor is the template's fifth column");
  // Teak sails are canvas: the captured cloth is sailing_boat_sail_kandarin_2x5_canvas.
  assert.deepEqual(locIds(skiffSpec), { helm: 59579, sails: 59539, sailCloth: 29517, keel: 59518, trim: 59628 });
  assert.deepEqual(parts.boatStats(skiff), {
    hitpoints: 180, armour: 300, baseSpeed: 320, speedCap: 384, acceleration: 64,
    speedBoostDuration: 24, stormResistance: 1, rapidResistance: 1, crystalFleckedResistance: 0, tangledKelpResistance: 0, icySeasResistance: 0,
    fetidWaterResistance: 0,
  });
  // The captured sloop: camphor hull, adamant keel, camphor sails, mahogany helm.
  const sloop = { type: "sloop", parts: { hull: 4, keel: 4, sails: 4, helm: 3 } };
  assert.deepEqual(locIds(parts.specFor(sloop, boatType("sloop"))), { helm: 59607, sails: 59548, sailCloth: 29527, keel: 59527, trim: 59646 });
  assert.equal(parts.boatStats(sloop).hitpoints, 260);
  assert.equal(parts.boatStats(sloop).acceleration, 128);
  assert.deepEqual([parts.recoveryFee({ type: "raft" }), parts.recoveryFee({ type: "skiff" }), parts.recoveryFee(sloop)], [250, 3750, 60000]);
  // The Wiki's recovery costs by hull, wooden to rosewood: the base fee plus 5% of it a tier, rounded down.
  const byHull = (type) => [0, 1, 2, 3, 4, 5, 6].map((hull) => parts.recoveryFee({ type, parts: { hull } }));
  assert.deepEqual(byHull("raft"), [250, 262, 275, 287, 300, 312, 325]);
  assert.deepEqual(byHull("skiff"), [3750, 3937, 4125, 4312, 4500, 4687, 4875]);
  assert.deepEqual(byHull("sloop"), [50000, 52500, 55000, 57500, 60000, 62500, 65000]);
});

const { TaskManager } = require("../dist/game/task/TaskManager");

/** Drops tasks earlier tests left queued: one that throws stops the whole tick. */
function clearTasks() {
  while (TaskManager.pendingTasks.shift() != null);
  TaskManager.activeTasks.length = 0;
}

function shipyardHarness(api = {}) {
  clearTasks();
  const { Skill } = require("../dist/game/model/Skill");
  const shipyard = registerPlugin("Shipyard.Sailing", api);
  registerPlugin("Panel.Sailing"); // the part-built spec resolver
  const player = sailor();
  const levels = new Map([[Skill.SAILING, 1], [Skill.CONSTRUCTION, 1]]);
  const xp = [];
  const statements = [];
  let interfaceId = -1;
  player.getSkillManager = () => ({
    getMaxLevel: (skill) => levels.get(skill) ?? 1,
    addExperience: (skill, amount) => xp.push([skill.getName(), amount]),
  });
  player.getDialogueManager = () => ({ startDialogues: (chain) => statements.push(chain) });
  player.getInterfaceId = () => interfaceId;
  player.setInterfaceId = (id) => { interfaceId = id; return player; };
  const varbits = new Map();
  const varps = new Map();
  const chatboxes = [];
  const flags = [];
  const scripts = [];
  const sounds = [];
  const strings = [];
  const sender = new Proxy({}, {
    get: (_t, key) => (...args) => {
      if (key === "getVarbit") return varbits.get(args[0]) ?? 0;
      if (key === "sendSoundEffect") sounds.push(args[2] ? [args[0], args[2]] : args[0]);
      if (key === "sendString") strings.push(args[0]);
      if (key === "sendVarbit") varbits.set(args[0], args[1]);
      if (key === "sendConfig") varps.set(args[0], args[1]);
      if (key === "sendChatboxInterface") chatboxes.push(args[0]);
      if (key === "sendInterfaceFlagsRange") flags.push(args);
      if (key === "sendInterfaceScript") scripts.push(args[0]);
      // As PacketSender does: the main interface goes and "interface:closed" tells of it.
      if (key === "sendInterfaceRemoval") {
        const closed = interfaceId;
        interfaceId = -1;
        shipyard.events["interface:closed"]?.({ player, interfaceId: closed });
      }
      return sender;
    },
  });
  player.getPacketSender = () => sender;
  player.getAttribute = () => undefined;
  Sailing.giveBoat(player, "skiff", "the_pandemonium");
  const dock = Sailing.getDock("the_pandemonium");
  require("../plugins/skills/sailing/Shipyard.Sailing").beginVisit(player, dock, 0);
  const buildRow = (row) => {
    const zigzag = (row << 1) ^ (row >> 31);
    const bytes = [];
    let v = zigzag >>> 0;
    while (v > 0x7f) { bytes.push((v & 0x7f) | 0x80); v >>>= 7; }
    bytes.push(v, 0);
    const event = { player, groupId: 939, childId: 17, scriptTrigger: true, argsData: Buffer.from(bytes), handled: false };
    shipyard.interfaceClicks.forEach((handler) => handler(event));
    return event.handled;
  };
  const openSchematics = () => shipyard.objects["Boat schematics"].Modify({ player });
  return { Skill, shipyard, player, levels, xp, statements, varbits, varps, chatboxes, flags, scripts, sounds, strings, buildRow, openSchematics, boat: () => player.getSailing().boats[0] };
}

test("a shipyard visit shows the boat's stats tab (rsprox)", () => {
  const h = shipyardHarness();
  assert.equal(h.varbits.get(19152), 1);
});

test("the schematics' options carry op 1 and script triggers, as captured, so the official client sends Build", () => {
  const h = shipyardHarness();
  h.shipyard.objects["Boat schematics"].Modify({ player: h.player });
  assert.equal(h.player.getInterfaceId(), 939);
  // Script 8834 shows the loading spinner, then sends its if_triggeroplocal only with
  // IF_SCRIPT_TRIGGER (bit 23) on the option; with op 1 alone RuneLite never sent a Build.
  assert.deepEqual(h.flags.at(-1), [(939 << 16) | 17, 0, 50, (1 << 1) | (1 << 23)]);
});

test("closing a hotspot's customisation by any route leaves the schematics showing the boat's parts", () => {
  const h = shipyardHarness();
  const built = registerPlugin("ShipyardFacilities.Sailing");
  const shown = [...Array(1000).keys()].map((i) => BoatManager.getBoat(3000 + i)).find((candidate) => candidate?.ownerPlayerId === h.player.getIndex());
  const gangplank = { x: 2087, y: 2723, z: 0 };
  h.shipyard.objects.Gangplank.Board({ player: h.player, location: gangplank });
  const hotspot = facilities.hotspotsOf("skiff")[2];
  built.objects["Facility hotspot"].Build({ player: h.player, location: { x: shown.deckBaseX + hotspot.x, y: shown.deckBaseY + hotspot.y, z: 0 } });
  assert.deepEqual([h.varbits.get(19523), h.varbits.get(19524), h.varbits.get(19525)], [1, 2, 1], "facility mode, hotspot 2, slot 1");
  assert.deepEqual(h.flags.at(-1).slice(0, 2), [(939 << 16) | 17, 0]);
  assert.equal(h.flags.at(-1)[3], (1 << 1) | (1 << 23), "a hotspot's options can be built too");

  // Closed without building (its close button, walking away): as captured, everything resets.
  h.player.getPacketSender().sendInterfaceRemoval();
  assert.deepEqual([h.varbits.get(19523), h.varbits.get(19524), h.varbits.get(19525)], [0, 0, 0]);
  assert.equal(h.varps.get(5190), -1);

  h.shipyard.objects.Gangplank.Disembark({ player: h.player, location: { ...gangplank, z: 1 } });
  h.shipyard.objects["Boat schematics"].Modify({ player: h.player });
  assert.equal(h.varbits.get(19523), 0, "the schematics open on the boat's parts");
  assert.equal(h.varbits.get(19525), 1);
  assert.equal(h.varps.get(5190), 8111, "the skiff's boat type row");
  // And their Build is a part's: an oak hull, refused only for the levels.
  assert.equal(h.buildRow(8272), true);
  assert.match(h.player.messages.at(-1), /Sailing level of 20 and a Construction level of 8/);

  // A facility mode left behind by a route that never closed 939 can't leak into the parts either.
  h.player.getPacketSender().sendInterfaceRemoval();
  h.varbits.set(19523, 1);
  h.varbits.set(19524, 4);
  h.shipyard.objects["Boat schematics"].Modify({ player: h.player });
  assert.deepEqual([h.varbits.get(19523), h.varbits.get(19524)], [0, 0]);
});

test("a deck loc of the shipyard boat clicked from the yard boards it first, then makes the click from the deck", () => {
  const h = shipyardHarness();
  const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");
  const shown = [...Array(1000).keys()].map((i) => BoatManager.getBoat(3000 + i)).find((candidate) => candidate?.ownerPlayerId === h.player.getIndex());
  const hotspot = facilities.hotspotsOf("skiff")[2];
  const location = { x: shown.deckBaseX + hotspot.x, y: shown.deckBaseY + hotspot.y, z: 0 };
  const walks = [];
  h.player.getMovementQueue = () => ({ walkToObject: (object, action, clickType) => walks.push({ object, action, clickType }), reset() {}, handleRegionChange() {} });
  const clicks = [];
  const original = ObjectActionPacketListener.prototype.executeAction;
  ObjectActionPacketListener.prototype.executeAction = (player, ...click) => clicks.push([player, ...click]);
  // The yard's map isn't loaded here: its gangplank, as the map has it.
  const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
  const mapGet = MapObjects.get;
  const gangplank = { getId: () => 59719 };
  MapObjects.get = (id, at) => (id === 59719 && at.getX() === 2087 && at.getY() === 2723 ? gangplank : null);
  try {
    // Another boat's loc, or the main world's, is none of the shipyard's business.
    const elsewhere = { player: h.player, object: { getId: () => 1276 }, location: { x: 2077, y: 2718, z: 0 }, clickType: 1, handled: false };
    h.shipyard.beforeObject(elsewhere);
    assert.equal(elsewhere.handled, false);

    const event = { player: h.player, object: { getId: () => 59452 }, location, clickType: 5, handled: false };
    h.shipyard.beforeObject(event);
    assert.equal(event.handled, true);
    assert.equal(walks.length, 1, "to the gangplank");
    assert.equal(walks[0].object.getId(), 59719);
    walks[0].action.execute();
    assert.equal(require("../plugins/skills/sailing/Shipyard.Sailing").aboardVisit(h.player)?.shown, shown, "aboard the shown boat");
    assert.deepEqual(clicks, [], "placed on the deck this tick, the player acts from the next");
    TaskManager.process();
    assert.deepEqual(clicks, [[h.player, 59452, location.x, location.y, 5]], "the same click, now from the deck");

    // Already aboard: the click is the deck's own.
    const aboard = { player: h.player, object: { getId: () => 59452 }, location, clickType: 5, handled: false };
    h.shipyard.beforeObject(aboard);
    assert.equal(aboard.handled, false);
  } finally {
    ObjectActionPacketListener.prototype.executeAction = original;
    MapObjects.get = mapGet;
  }
});

test("a click on a loc of the player's own shipyard boat resolves from the yard; another player's never does", () => {
  const h = shipyardHarness();
  const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");
  require("../dist/game/definition/ObjectDefinition").ObjectDefinition.init();
  const shown = [...Array(1000).keys()].map((i) => BoatManager.getBoat(3000 + i)).find((candidate) => candidate?.ownerPlayerId === h.player.getIndex());
  const loc = BoatManager.getDeck(shown).getObjects().find((object) => object.getDefinition()?.getInteractions()?.some(Boolean));
  assert.ok(loc, "the shown boat has a loc with options");
  const api = require("../dist/plugins/PluginManager").PluginManager.createApi("ShipyardDeckClickTest");
  const seen = [];
  const stranger = sailor();
  // The hook stays registered; it answers only this test's two players.
  api.onBeforeObjectInteraction((event) => {
    if (event.player !== h.player && event.player !== stranger) return;
    seen.push([event.player, event.object]);
    event.handled = true;
  });
  const click = (player) => new ObjectActionPacketListener().executeAction(player, loc.getId(), loc.getLocation().getX(), loc.getLocation().getY(), 1);
  const stillPlayer = (player) => Object.assign(player, {
    getHitpoints: () => 99, busy: () => false, getRights: () => 0, setPositionToFace() {},
    getMovementQueue: () => ({ reset() {}, walkToReset() {}, handleRegionChange() {}, size: () => 0 }),
  });
  stillPlayer(h.player);
  h.player.setLocation(new Location(2084, 2730, 0));
  click(h.player);
  assert.deepEqual(seen, [[h.player, loc]], "the owner's click finds the loc on their boat");
  // A yard tile with that id isn't taken for the boat's loc: only the deck tile itself is.
  new ObjectActionPacketListener().executeAction(h.player, loc.getId(), 2084, 2731, 1);
  assert.equal(seen.length, 1, "not off the deck");

  stillPlayer(stranger);
  stranger.setLocation(new Location(2084, 2730, 0));
  click(stranger);
  assert.equal(seen.length, 1, "nobody else's");
});

test("building at the schematics swaps a part for the cache's materials and gives Construction XP", () => {
  const h = shipyardHarness();
  const OAK_HULL = 8272; // skiff: Sailing 20, Construction 8; 10 oak hull parts, 300 iron nails, 20 swamp tar
  h.openSchematics();
  assert.equal(h.buildRow(OAK_HULL), true);
  assert.match(h.player.messages.at(-1), /Sailing level of 20 and a Construction level of 8/);
  h.levels.set(h.Skill.SAILING, 20);
  h.levels.set(h.Skill.CONSTRUCTION, 8);
  h.buildRow(OAK_HULL);
  assert.equal(h.player.messages.at(-1), "You don't have the materials needed to build that.");
  for (const [item, count] of [[32044, 10], [4820, 300], [1939, 20]]) h.player.getInventory().add(new Item(item, count), false);
  h.buildRow(OAK_HULL);
  assert.equal(h.boat().parts.hull, 1, "the hull is now oak");
  assert.deepEqual([32044, 4820, 1939].map((item) => h.player.getInventory().getAmount(item)), [0, 0, 0]);
  assert.deepEqual(h.chatboxes, [229], "the workers' message box, shown through the fade");
  assert.ok(h.strings.includes("With the help of some workers, you swap out the hull of your boat."));
  assert.equal(h.statements.length, 0, "not continuable until the fade in");
  assert.deepEqual(h.xp, [], "the XP comes with the fade in");
  TaskManager.process();
  assert.deepEqual(h.sounds, [2104, [2103, 15]], "the swap's sounds, with the rebuild");
  for (let tick = 1; tick < 4; tick++) TaskManager.process();
  assert.equal(h.statements.length, 1, "continuable once faded back in");
  assert.deepEqual(h.xp, [["Construction", 238]]);
  // Back to wooden: a downgrade costs its own materials and the oak hull isn't refunded.
  h.openSchematics();
  h.buildRow(8271);
  assert.equal(h.player.messages.at(-1), "You don't have the materials needed to build that.");
  assert.equal(h.player.getInventory().getAmount(32044), 0);
});

test("a new hull's maximum shows with the rebuild and its hitpoints a tick later (rsprox 243/920886 t9436-t9438)", () => {
  const h = shipyardHarness();
  const { VARBIT } = require("../plugins/skills/sailing/SailingContent.Sailing");
  h.levels.set(h.Skill.SAILING, 20);
  h.levels.set(h.Skill.CONSTRUCTION, 8);
  for (const [item, count] of [[32044, 10], [4820, 300], [1939, 20]]) h.player.getInventory().add(new Item(item, count), false);
  h.boat().damage = 20;
  require("../plugins/skills/sailing/Shipyard.Sailing").refreshShownBoat(h.player);
  const shown = () => [VARBIT.SIDEPANEL_BOAT_HP, VARBIT.SIDEPANEL_BOAT_HP_MAX].map((id) => h.varbits.get(id));
  assert.deepEqual(shown(), [60, 80]);
  h.openSchematics();
  h.buildRow(8272);
  assert.equal(h.boat().damage, 0);
  const ticks = [0, 1, 2].map((tick) => { if (tick) TaskManager.process(); return shown(); });
  assert.deepEqual(ticks, [[60, 80], [60, 95], [95, 95]]);
});

test("a refused Build redraws the customisation, and one that arrives after it closed builds nothing", () => {
  const h = shipyardHarness();
  const OAK_HULL = 8272;
  h.levels.set(h.Skill.SAILING, 20);
  h.levels.set(h.Skill.CONSTRUCTION, 8);
  for (const [item, count] of [[32044, 10], [4820, 300], [1939, 20]]) h.player.getInventory().add(new Item(item, count), false);

  // Build clicked, then walked off before the trigger arrived: 939 is closed, so nothing is built.
  h.openSchematics();
  h.player.getPacketSender().sendInterfaceRemoval();
  assert.equal(h.buildRow(OAK_HULL), false);
  assert.equal(h.boat().parts?.hull ?? 0, 0, "the hull is still wooden");
  assert.equal(h.player.getInventory().getAmount(32044), 10, "nothing used up");

  // Refused while open (the boat already has a wooden hull): Build's spinner (939:23) stays up
  // until 8811 redraws 939, so the init (8809, which runs 8811) is sent again, and 939 stays open.
  h.openSchematics();
  const sent = h.scripts.length;
  assert.equal(h.buildRow(8271), true);
  assert.equal(h.player.messages.at(-1), "Your boat already has that.");
  assert.deepEqual(h.scripts.slice(sent), [8809]);
  assert.equal(h.player.getInterfaceId(), 939);

  // A trigger with no readable row is refused the same way; the next Build still builds.
  const event = { player: h.player, groupId: 939, childId: 17, scriptTrigger: true, argsData: Buffer.alloc(0), handled: false };
  h.shipyard.interfaceClicks.forEach((handler) => handler(event));
  assert.deepEqual(h.scripts.slice(sent), [8809, 8809]);
  h.buildRow(OAK_HULL);
  assert.equal(h.boat().parts.hull, 1, "the hull is now oak");
  assert.deepEqual(h.scripts.slice(sent), [8809, 8809], "a build closes 939 instead");
  assert.equal(h.player.getInterfaceId(), -1);
});

test("leaving the shipyard takes its boat away", () => {
  const h = shipyardHarness();
  const shown = [...Array(1000).keys()].map((i) => BoatManager.getBoat(3000 + i)).filter((boat) => boat?.ownerPlayerId === h.player.getIndex());
  assert.equal(shown.length, 1, "the chosen boat is shown in the shipyard");
  assert.equal(h.varbits.get(18314), 50, "sailing_intro, or the schematics refuse every build");
  h.player.moveTo(new Location(3058, 2980, 0));
  assert.equal(BoatManager.getBoat(shown[0].entityIndex), undefined);
  assert.equal(h.varbits.get(18314), 0, "the tools stay behind ::sailingtools");
  assert.equal(h.varbits.has(18166), false, "18166 locks Sailing in the skills tab");
});

test("Customise-boat at Catherby opens the selection for that dock, and the portal brings the player back beside Sophie", () => {
  const h = shipyardHarness();
  const catherby = Sailing.getDock("catherby");
  Sailing.activeBoat(h.player).location = { kind: "docked", dock: "catherby" };
  h.player.moveTo(new Location(2805, 3429, 0)); // ends the harness's visit
  h.shipyard.npcs["Shipwright Sophie"]["Customise-boat"](sophie(h.player));
  assert.equal(h.varbits.get(18553), 2, "the boat selection interface in Customise mode");
  assert.equal(h.varps.get(5005), 8593, "sailing_boat_selection_current_dock: Catherby's db row");

  require("../plugins/skills/sailing/Shipyard.Sailing").beginVisit(h.player, catherby, 0);
  assert.notEqual(h.player.getLocation().getX(), 2805, "in the shipyard");
  h.shipyard.objects["Shipyard Portal"].Exit({ player: h.player });
  withRandom(0, () => { for (let tick = 0; tick < 3; tick++) TaskManager.process(); });
  const back = h.player.getLocation();
  assert.ok(Math.max(Math.abs(back.getX() - 2805), Math.abs(back.getY() - 3429)) <= 1 && back.getZ() === 0,
    `back at Catherby within a tile of where they stood, not at the Pandemonium (${back.getX()}, ${back.getY()})`);
  clearTasks();
});

test("the portal back to Port Sarim never leaves the player in Shipwright Sam's walled-in booth", () => {
  // Sam stands in a booth at (3024, 3204), walled to the north; the player speaks to him over
  // that wall from (3024, 3205). The booth's tile is open, so it is beside them but not a step away.
  const regions = new Map(RegionManager.regions);
  RegionManager.init();
  try {
    RegionManager.loadMapFiles(3024, 3204);
    const booth = new Location(3024, 3204, 0);
    const talkSpot = new Location(3024, 3205, 0);
    assert.equal(RegionManager.blocked(booth, null), false, "Sam's tile itself is open");
    assert.equal(RegionManager.canMove(3024, 3205, 3024, 3204, 0, 1, 1, null), false, "but walled off from the talk spot");

    const h = shipyardHarness({ getRegionManager: () => RegionManager });
    const shipyard = require("../plugins/skills/sailing/Shipyard.Sailing");
    const landed = new Set();
    for (let pick = 0; pick < 9; pick++) {
      Sailing.activeBoat(h.player).location = { kind: "docked", dock: "port_sarim" };
      h.player.moveTo(talkSpot); // ends the previous visit
      shipyard.beginVisit(h.player, Sailing.getDock("port_sarim"), 0, talkSpot);
      h.shipyard.objects["Shipyard Portal"].Exit({ player: h.player });
      withRandom((pick + 0.5) / 9, () => { for (let tick = 0; tick < 3; tick++) TaskManager.process(); });
      const back = h.player.getLocation();
      landed.add(`${back.getX()},${back.getY()}`);
      assert.ok(RegionManager.canMove(3024, 3205, back.getX(), back.getY(), 0, 1, 1, null),
        `a step from where they stood with Sam (${back.getX()}, ${back.getY()})`);
    }
    assert.equal(landed.has("3024,3204"), false, "never in the booth");
    assert.ok(landed.has("3025,3205"), "the tile live put the player on is one of them");
  } finally {
    RegionManager.regions.clear();
    for (const [id, region] of regions) RegionManager.regions.set(id, region);
    clearTasks();
  }
});

test("the portal back to Catherby lands on any of the five tiles live uses beside Sophie, one past a blocked corner", () => {
  // From (2805, 3429) the tile north is solid, so (2804, 3430) is no single step away, but it
  // is open by way of (2804, 3429) and live lands there as often as on the others.
  const regions = new Map(RegionManager.regions);
  RegionManager.init();
  try {
    RegionManager.loadMapFiles(2805, 3429);
    const talkSpot = new Location(2805, 3429, 0);
    const h = shipyardHarness({ getRegionManager: () => RegionManager });
    const shipyard = require("../plugins/skills/sailing/Shipyard.Sailing");
    const landed = new Set();
    for (let pick = 0; pick < 9; pick++) {
      Sailing.activeBoat(h.player).location = { kind: "docked", dock: "catherby" };
      h.player.moveTo(talkSpot); // ends the previous visit
      shipyard.beginVisit(h.player, Sailing.getDock("catherby"), 0, talkSpot);
      h.shipyard.objects["Shipyard Portal"].Exit({ player: h.player });
      withRandom((pick + 0.5) / 9, () => { for (let tick = 0; tick < 3; tick++) TaskManager.process(); });
      const back = h.player.getLocation();
      landed.add(`${back.getX()},${back.getY()}`);
    }
    assert.deepEqual([...landed].sort(), ["2804,3428", "2804,3429", "2804,3430", "2805,3428", "2805,3429"]);
  } finally {
    RegionManager.regions.clear();
    for (const [id, region] of regions) RegionManager.regions.set(id, region);
    clearTasks();
  }
});

test("logging out in the shipyard saves the player at the dock the visit started from", () => {
  const h = shipyardHarness();
  h.player.moveTo(new Location(2805, 3429, 0)); // ends the harness's visit
  require("../plugins/skills/sailing/Shipyard.Sailing").beginVisit(h.player, Sailing.getDock("catherby"), 0);
  h.shipyard.logout({ player: h.player });
  const saved = h.player.getLocation();
  assert.deepEqual([saved.getX(), saved.getY(), saved.getZ()], [2805, 3429, 0]);
});

/** Gives the levels and the cache's materials for an option row, then builds it and plays the fade out. */
function buildWithMaterials(h, part, row, sailing, construction) {
  const parts = require("../plugins/skills/sailing/BoatParts.Sailing");
  h.levels.set(h.Skill.SAILING, sailing);
  h.levels.set(h.Skill.CONSTRUCTION, construction);
  const { materials } = parts.requirementsOf(part, row);
  for (const [item, count] of materials) h.player.getInventory().add(new Item(item, count), false);
  h.openSchematics();
  h.xp.length = 0;
  h.sounds.length = 0;
  assert.equal(h.buildRow(row), true);
  for (let tick = 0; tick < 4; tick++) TaskManager.process();
  return materials;
}

/** An inventory that only counts items: this harness has no item definitions, so nothing stacks in the real one. */
function countingInventory(h) {
  const held = new Map();
  const inventory = {
    add: (item) => held.set(item.getId(), (held.get(item.getId()) ?? 0) + item.getAmount()),
    getAmount: (id) => held.get(id) ?? 0,
    delete: (id, count) => held.set(id, (held.get(id) ?? 0) - count),
  };
  h.player.getInventory = () => inventory;
  return held;
}

function shownShipyardBoat(h) {
  return [...Array(1000).keys()].map((i) => BoatManager.getBoat(3000 + i)).find((boat) => boat?.ownerPlayerId === h.player.getIndex());
}

test("a part swap names each part as live does: 'of' the hull, keel and trim, 'on' the rest", () => {
  const h = shipyardHarness();
  // Skiff rows from the cache: iron helm, oak mast and linen sails, iron keel.
  for (const [part, row, sailing, construction, text] of [
    ["helm", 8328, 99, 99, "helm on your boat."],
    ["sails", 8307, 99, 99, "mast and sails on your boat."],
    ["keel", 8286, 99, 99, "keel of your boat."],
  ]) {
    buildWithMaterials(h, part, row, sailing, construction);
    assert.ok(h.strings.includes(`With the help of some workers, you swap out the ${text}`), text);
    assert.deepEqual(h.sounds, [2104, [2103, 15]]);
  }
});

test("a trim is painted with the cache's paint, and No trim takes it off again", () => {
  const h = shipyardHarness();
  const SKIFF_SHARK_TRIM = 8360; // 8th on the skiff's trim list: 1 shark paint, Sailing 25, Construction 20
  h.openSchematics();
  h.buildRow(SKIFF_SHARK_TRIM);
  assert.match(h.player.messages.at(-1), /Sailing level of 25 and a Construction level of 20/);
  const materials = buildWithMaterials(h, "trim", SKIFF_SHARK_TRIM, 25, 20);
  assert.deepEqual(materials, [[32090, 1]]);
  assert.equal(h.player.getInventory().getAmount(32090), 0, "the paint is used up");
  assert.equal(h.boat().parts.trim, 7);
  assert.ok(h.strings.includes("With the help of some workers, you swap out the trim of your boat."));
  assert.deepEqual(h.xp, [["Construction", 10]], "painting a skiff (Wiki: Trims)");
  assert.equal(h.varbits.get(19258 + 26), 7, "sailing_boat_1_trim: shark, as captured on painting");
  assert.equal(h.varbits.get(19172), 7, "the sidepanel's trim");
  assert.ok(BoatManager.getSpec(shownShipyardBoat(h)).locs.some((loc) => loc.part === "trim" && loc.id === 59632), "the shark trim's loc");

  // The paint stays through a hull swap; "No trim" puts back the hull's own trim.
  h.openSchematics();
  h.buildRow(SKIFF_SHARK_TRIM);
  assert.equal(h.player.messages.at(-1), "Your boat already has that.");
  buildWithMaterials(h, "hull", 8272, 99, 99);
  assert.equal(h.varbits.get(19258 + 26), 7);
  buildWithMaterials(h, "trim", 8352, 1, 1);
  assert.equal(h.boat().parts.trim, undefined);
  assert.equal(h.varbits.get(19258 + 26), 1, "the oak hull's own trim");
  assert.deepEqual(h.xp, [], "taking the paint off gives no XP");
});

test("a sail pattern is dyed at the schematics: ten dye for the coloured cloth, and Plain sail takes it off", () => {
  const h = shipyardHarness();
  const [SKIFF_PLAIN, SKIFF_BLACK, SKIFF_YELLOW] = [16289, 16292, 16293]; // the first three on the skiff's list
  const [BLACK_DYE, YELLOW_DYE] = [4622, 1765];
  const varbit = () => h.varbits.get(13313); // sailing_boat_1_sail_pattern, which script 9067 reads as the list position
  const cloth = () => BoatManager.getSpec(shownShipyardBoat(h)).locs.filter((loc) => loc.sailCloth).map((loc) => loc.id);
  countingInventory(h); // the mast's nails stack in game
  assert.equal(varbit(), 0);
  assert.deepEqual(cloth(), [29516], "a new skiff's linen sail");

  h.openSchematics();
  h.buildRow(SKIFF_BLACK);
  assert.match(h.player.messages.at(-1), /Sailing level of 41 and a Construction level of 27/);
  h.levels.set(h.Skill.SAILING, 41);
  h.levels.set(h.Skill.CONSTRUCTION, 27);
  h.player.getInventory().add(new Item(BLACK_DYE, 9), false);
  h.buildRow(SKIFF_BLACK);
  assert.equal(h.player.messages.at(-1), "You don't have the materials needed to build that.");
  assert.equal(h.player.getInventory().getAmount(BLACK_DYE), 9, "a refused build uses nothing up");
  h.player.getInventory().delete(BLACK_DYE, 9);

  assert.deepEqual(buildWithMaterials(h, "sailPattern", SKIFF_BLACK, 41, 27), [[BLACK_DYE, 10]]);
  assert.equal(h.player.getInventory().getAmount(BLACK_DYE), 0, "the dye is used up (Wiki: Sail patterns)");
  assert.equal(h.boat().parts.sailPattern, 1);
  assert.equal(varbit(), 1);
  assert.deepEqual(cloth(), [29519], "the black cloth, in the plain one's place");
  assert.deepEqual(h.xp, [["Construction", 10]]);
  h.openSchematics();
  h.buildRow(SKIFF_BLACK);
  assert.equal(h.player.messages.at(-1), "Your boat already has that.");

  // It stays through a sail swap, whatever the new sails are made of, and one pattern replaces another.
  buildWithMaterials(h, "sails", 8308, 99, 99); // teak mast and canvas sails
  assert.equal(h.boat().parts.sails, 2, "the sails were swapped");
  assert.deepEqual([varbit(), cloth()], [1, [29519]]);
  buildWithMaterials(h, "sailPattern", SKIFF_YELLOW, 41, 27);
  assert.equal(h.player.getInventory().getAmount(YELLOW_DYE), 0);
  assert.deepEqual([varbit(), cloth()], [2, [29520]]);

  // Plain sail is free, and gives back the built sails' own cloth.
  assert.deepEqual(buildWithMaterials(h, "sailPattern", SKIFF_PLAIN, 1, 1), []);
  assert.deepEqual([varbit(), cloth()], [0, [29517]], "canvas, as the teak mast's sails are");
  assert.deepEqual(h.xp, [["Construction", 1]], "1 XP (Wiki: Sail patterns)");
  h.openSchematics();
  h.buildRow(SKIFF_PLAIN);
  assert.equal(h.player.messages.at(-1), "Your boat already has that.");
});

test("every sail pattern on every boat type is built from its own cache row", () => {
  const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
  const { boatType } = require("../plugins/skills/sailing/SailingContent.Sailing");
  const parts = require("../plugins/skills/sailing/BoatParts.Sailing");
  // The Wiki's Sail patterns table: each pattern's material and how many.
  const MATERIALS = {
    "Plain sail": [], "Black sail": [[4622, 10]], "Yellow sail": [[1765, 10]], "Purple sail": [[1773, 10]], "Green sail": [[1771, 10]],
    "Blue sail": [[1767, 10]], "Pink sail": [[6955, 10]], "Red sail": [[1763, 10]],
    "Fremennik sail": [[35029, 1]], "Ghostly sail": [[35031, 1]],
  };
  const cloths = new Set();
  for (const type of ["raft", "skiff", "sloop"]) {
    const rows = parts.cosmeticOptions(type, "sailPattern");
    assert.deepEqual(rows.map((row) => CacheDefinitions.getDbRow(row).string(0)), Object.keys(MATERIALS), type);
    rows.forEach((row, position) => {
      const boat = { type, parts: { hull: 0, keel: 0, sails: 6, helm: 0 } };
      const option = parts.optionFor(boat, row);
      assert.deepEqual(option, { part: "sailPattern", tier: position });
      const { name, sailing, construction, materials } = parts.requirementsOf("sailPattern", row);
      assert.deepEqual(materials, MATERIALS[name], `${type}: ${name}`);
      assert.deepEqual([sailing, construction], position === 0 ? [1, 1] : [41, 27], `${type}: ${name}`);
      assert.equal(parts.constructionXp(type, "sailPattern", position), position === 0 ? 1 : 10);
      const built = { ...boat, parts: parts.withOption(boat, option) };
      const base = boatType(type);
      const [cloth] = parts.specFor(built, base).locs.filter((loc) => loc.sailCloth);
      if (position === 0) assert.equal(cloth.id, base.sailCloths.cotton, `${type}: rosewood's plain cotton`);
      else {
        // [id, coord, rotation, shape, seq]: the plain cloth's own tile, so only the loc id changes.
        const [id, coord, rotation, shape] = CacheDefinitions.getDbRow(row).column(12);
        const plain = base.locs.find((loc) => loc.sailCloth);
        assert.deepEqual(cloth, { ...plain, id }, `${type}: ${name}`);
        assert.deepEqual([((coord >> 14) & 0x3fff) - base.templateChunkX * 8, (coord & 0x3fff) - base.templateChunkY * 8, coord >>> 28, rotation, shape],
          [plain.x, plain.y, plain.level, plain.rotation, plain.shape], `${type}: ${name}`);
      }
      // The cloth's clicks are matched by name and option (Helm.Sailing.js).
      const { name: locName, actions } = CacheDefinitions.getObject(cloth.id);
      assert.deepEqual([locName, actions.filter(Boolean)], ["Sails", ["Trim", "Set", "Un-set"]], `${type}: ${name}`);
      cloths.add(cloth.id);
    });
  }
  assert.equal(cloths.size, 30, "a cloth of its own for each pattern and size");
});

test("each boat slot sends its own sail pattern", () => {
  const { slotVarbits } = require("../plugins/skills/sailing/BoatVarbits.Sailing");
  const boat = (slot, sailPattern) => ({ slot, type: "sloop", name: [0, 0, 0], damage: 0, facilities: [], location: { kind: "sunk" },
    parts: { hull: 0, keel: 0, sails: 0, helm: 0, sailPattern } });
  assert.deepEqual([0, 1, 2, 3, 4].map((slot) => slotVarbits(slot, boat(slot, slot + 5)).get(13313 + slot)), [5, 6, 7, 8, 9]);
  assert.equal(slotVarbits(2, boat(2, undefined)).get(13315), 0, "a plain sail");
  assert.equal(slotVarbits(3, undefined).get(13316), 0, "an empty slot");
});

test("a flag is flown for its logs and rope, keeping the fabric roll", () => {
  const h = shipyardHarness();
  const SKIFF_SWAMP_CRUISERS_FLAG = 8350;
  buildWithMaterials(h, "flag", SKIFF_SWAMP_CRUISERS_FLAG, 25, 20);
  assert.equal(h.boat().parts.flag, 2);
  assert.deepEqual([1521, 954, 31746].map((item) => h.player.getInventory().getAmount(item)), [0, 0, 1], "oak logs and rope used, the fabric roll kept (Wiki)");
  assert.ok(h.strings.includes("With the help of some workers, you swap out the flag on your boat."));
  assert.deepEqual(h.xp, [["Construction", 34]]);
  assert.equal(h.varbits.get(19258 + 13), 2, "sailing_boat_1_flag");
  assert.equal(h.varbits.get(19169), 2, "the sidepanel's flag");
  const flag = BoatManager.getSpec(shownShipyardBoat(h)).locs.find((loc) => loc.part === "flag");
  assert.deepEqual([flag.id, flag.x, flag.y, flag.level], [59489, 3, 6, 1], "the flag's loc, where the cache puts it");
});

test("the eternal brazier is built from the cache's materials and makes the boat icy-seas resistant", () => {
  const h = shipyardHarness();
  const SKIFF_BRAZIER = 8524; // Sailing 78, Construction 72
  const held = countingInventory(h); // its rune nails and salts stack in game
  const materials = buildWithMaterials(h, "brazier", SKIFF_BRAZIER, 78, 72);
  assert.equal(materials.length, 7, "ironwood planks, rune nails, runite and cupronickel bars, three salts");
  assert.equal(h.boat().parts.brazier, 1);
  assert.ok(materials.every(([item]) => held.get(item) === 0), "all used up");
  assert.ok(h.strings.includes("With the help of some workers, you swap out the brazier on your boat."));
  assert.deepEqual(h.xp, [["Construction", 1373]]);
  assert.equal(h.varbits.get(19258 + 14), 1, "sailing_boat_1_brazier");
  assert.equal(h.varbits.get(19170), 1, "the sidepanel's brazier");
  assert.equal(h.varbits.get(19255), 1, "sailing_sidepanel_boat_icyseas_resistant");
  assert.ok(BoatManager.getSpec(shownShipyardBoat(h)).locs.some((loc) => loc.part === "brazier" && loc.id === 59708));
});

test("a part swap's XP still comes if the player logs out before the fade in", () => {
  const h = shipyardHarness();
  h.levels.set(h.Skill.SAILING, 20);
  h.levels.set(h.Skill.CONSTRUCTION, 8);
  for (const [item, count] of [[32044, 10], [4820, 300], [1939, 20]]) h.player.getInventory().add(new Item(item, count), false);
  h.openSchematics();
  h.buildRow(8272);
  h.shipyard.logout({ player: h.player });
  assert.deepEqual(h.xp, [["Construction", 238]]);
  clearTasks();
});

test("every facility in the cache has its Construction XP", () => {
  const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
  const xp = require("../plugins/skills/sailing/data/sailing-parts.json").facility_construction_xp;
  const names = new Set(CacheDefinitions.getDbTableRows(176).map((row) => (typeof row === "number" ? CacheDefinitions.getDbRow(row) : row).string(0)));
  // "Recoloured sails" has no Wiki facility row.
  const missing = [...names].filter((name) => name !== "Recoloured sails" && !(name in xp));
  assert.deepEqual(missing, []);
});

test("the cosmetic parts are saved with the boat", () => {
  const state = normalizeSailingState({ boats: [{ slot: 0, type: "sloop", parts: { hull: 3, trim: 10, sailPattern: 9, flag: 2, brazier: 1 } },
    { slot: 1, type: "skiff", parts: { hull: 1, trim: 3, sailPattern: 0, flag: "x", brazier: 2 } }] });
  assert.deepEqual(state.boats[0].parts, { hull: 3, keel: 0, sails: 0, helm: 0, trim: 10, sailPattern: 9, flag: 2, brazier: 1 });
  assert.deepEqual(state.boats[1].parts, { hull: 1, keel: 0, sails: 0, helm: 0 });
});

test("the yard's crates hand out a saw and a hammer", () => {
  const h = shipyardHarness();
  const crate = (name) => h.shipyard.objects[name]["Take-from"]({ player: h.player, location: { x: 2082, y: 2721, z: 0 }, definition: { getName: () => name } });
  crate("Crate of saws");
  assert.equal(h.player.getInventory().getAmount(8794), 0, "a tick after reaching it");
  TaskManager.process();
  assert.equal(h.player.getInventory().getAmount(8794), 1);
  assert.deepEqual(h.sounds, [2582]);
  crate("Crate of hammers");
  TaskManager.process();
  assert.equal(h.player.getInventory().getAmount(2347), 1);
  assert.equal(h.statements.length, 2, "an item box each time");
  clearTasks();
});

test("the yard's crates give nothing to a player who carries that tool already", () => {
  const h = shipyardHarness();
  const inventory = h.player.getInventory();
  const take = (name) => {
    h.shipyard.objects[name]["Take-from"]({ player: h.player, location: { x: 2082, y: 2721, z: 0 }, definition: { getName: () => name } });
    TaskManager.process();
    return h.statements.at(-1)?.getDialogues().get(0).getText();
  };
  // Wiki: Transcript:Crate of saws, Transcript:Crate of hammers.
  assert.equal(take("Crate of saws"), "You take a saw from the crate.");
  assert.equal(take("Crate of saws"), "The crate is full of saws, but you leave them as you already have one.");
  assert.equal(inventory.getAmount(8794), 1);
  assert.equal(take("Crate of hammers"), "You take a hammer from the crate.", "a saw is no hammer");
  assert.equal(take("Crate of hammers"), "The crate is full of hammers, but you leave them as you already have one.");
  assert.equal(inventory.getAmount(2347), 1);
  assert.deepEqual(h.sounds, [2582, 2582], "only for the two taken");
  clearTasks();
});

test("a facility can't be built without a saw and a hammer: the customisation closes on an item box", () => {
  const h = shipyardHarness();
  const built = registerPlugin("ShipyardFacilities.Sailing");
  const facilities = require("../plugins/skills/sailing/BoatFacilities.Sailing");
  h.player.performAnimation = () => {};
  h.player.getEquipment = () => ({ get: () => undefined });
  // A dialogue manager that knows which entry is showing, as the real one does.
  let current;
  h.player.getDialogueManager = () => ({
    startDialogues: (chain) => { h.statements.push(chain); current = chain.getDialogues().get(0); },
    getCurrent: () => current,
    reset: () => { current = undefined; },
  });
  const continueBox = () => { current = h.statements.at(-1).getDialogues().get(1); current.send(h.player); };
  const shown = shownShipyardBoat(h);
  h.shipyard.objects.Gangplank.Board({ player: h.player, location: { x: 2087, y: 2723, z: 0 } });
  const hotspot = facilities.hotspotsOf("skiff")[2];
  const tile = { x: shown.deckBaseX + hotspot.x, y: shown.deckBaseY + hotspot.y, z: 0 };
  built.objects["Facility hotspot"].Build({ player: h.player, location: tile });
  h.levels.set(h.Skill.SAILING, 16);
  h.levels.set(h.Skill.CONSTRUCTION, 6);
  for (const [item, count] of [[2353, 4], [973, 2], [590, 1], [8794, 1]]) h.player.getInventory().add(new Item(item, count), false);
  const row = 8512;
  const zigzag = (row << 1) ^ (row >> 31);
  const bytes = [];
  let v = zigzag >>> 0;
  while (v > 0x7f) { bytes.push((v & 0x7f) | 0x80); v >>>= 7; }
  bytes.push(v, 0);
  const sent = h.scripts.length;
  const event = { player: h.player, groupId: 939, childId: 17, scriptTrigger: true, argsData: Buffer.from(bytes), handled: false };
  for (const handler of [...h.shipyard.interfaceClicks, ...built.interfaceClicks]) handler(event);
  assert.equal(event.handled, true);
  assert.equal(facilities.facilityAt(h.boat(), 2), undefined, "nothing built");
  assert.equal(h.player.getInventory().getAmount(2353), 4, "nothing used up");
  assert.equal(h.player.getInterfaceId(), -1, "939 closed");
  assert.equal(h.varbits.get(19524), 0);
  const box = h.statements.at(-1).getDialogues().get(0);
  assert.deepEqual(box.getItemIds(), [8794, 2347], "objectbox_double: the saw and the hammer");
  assert.equal(box.getText(), "You need a saw and a hammer in order to build a<br>facility.");
  assert.deepEqual(h.scripts.slice(sent), [], "no redraw: 939 is gone");

  // Continuing the box reopens the hotspot's customisation the tick after, as captured.
  continueBox();
  assert.equal(h.player.getInterfaceId(), -1, "not on the continue's own tick");
  TaskManager.process();
  assert.equal(h.player.getInterfaceId(), 939);
  assert.deepEqual([h.varbits.get(19523), h.varbits.get(19524), h.varbits.get(19525)], [1, 2, 1], "facility mode, the same hotspot");
  assert.equal(current, undefined, "the box's chain has ended");

  // Off the deck by then, it stays shut.
  h.player.getPacketSender().sendInterfaceRemoval();
  h.shipyard.objects.Gangplank.Disembark({ player: h.player, location: { x: 2087, y: 2723, z: 1 } });
  continueBox();
  TaskManager.process();
  assert.equal(h.player.getInterfaceId(), -1);
  clearTasks();
});


test("::boatmats spawns a part's materials from the cache, for the named or current boat", () => {
  const commands = {};
  require("../plugins/skills/sailing/Commands.Sailing").register({
    registerCommand: (name, handler) => { commands[name] = handler; },
    persistAttribute: () => {},
  });
  const player = sailor();
  commands.boatmats({ player, parts: ["boatmats", "hull", "oak", "skiff"] });
  assert.deepEqual([32044, 4820, 1939].map((item) => player.getInventory().getAmount(item)), [10, 300, 20]);
  assert.equal(player.messages.at(-1), "Spawned the materials for a skiff's Oak hull (Sailing 20, Construction 8).");

  // Without a boat type, the active boat's is used; tiers can be numbers.
  Sailing.giveBoat(player, "skiff", "the_pandemonium");
  commands.boatmats({ player, parts: ["boatmats", "keel", "1"] });
  assert.equal(player.messages.at(-1), "Spawned the materials for a skiff's Iron keel (Sailing 22, Construction 17).");

  for (const parts of [["boatmats", "keel", "bronze", "raft"], ["boatmats", "hull", "gold"], ["boatmats"]]) {
    commands.boatmats({ player, parts });
    assert.match(player.messages.at(-1), /^Usage: ::boatmats/, parts.join(" "));
  }
});

// --- Facilities.

const facilities = require("../plugins/skills/sailing/BoatFacilities.Sailing");
const { slotVarbits, hotspotVarbit } = require("../plugins/skills/sailing/BoatVarbits.Sailing");

test("a boat's facility hotspots, what they allow and their deck locs come from the cache", () => {
  const sloop = facilities.hotspotsOf("sloop");
  assert.equal(sloop.length, 13, "a sloop has 13 hotspots; 11 and 12 are its cannon spots");
  // Hotspot 2 is where the captured range was built: deck (4, 9), level 1, facing 1.
  assert.deepEqual([sloop[2].x, sloop[2].y, sloop[2].level, sloop[2].side], [4, 9, 1, 3], "on the east side");
  assert.equal(sloop[2].allowed[0], 8512, "the range is first on its list");
  assert.equal(facilities.hotspotsOf("raft").length, 1);
  assert.equal(facilities.hotspotsOf("skiff").length, 7);

  // A new boat has its type's defaults: the raft's cargo hold (position 15) on hotspot 0.
  const raft = { type: "raft", facilities: [] };
  assert.deepEqual(facilities.facilitiesOf(raft), [15]);
  assert.equal(facilities.facilitiesUnaltered(raft), true);
  assert.deepEqual(facilities.hotspotLocs(raft).map((loc) => [loc.id, loc.x, loc.y, loc.blocks]), [[60245, 3, 2, true]],
    "a solid facility blocks its tile");

  // At sea empty hotspots show nothing; in the shipyard their placeholder, which doesn't block.
  assert.deepEqual(facilities.hotspotLocs({ type: "sloop", facilities: [] }).map((loc) => loc.hotspot), [10]);
  const sloopLocs = facilities.hotspotLocs({ type: "sloop", facilities: [] }, true);
  assert.equal(sloopLocs.find((loc) => loc.hotspot === 2).blocks, false);
  assert.equal(sloopLocs.find((loc) => loc.hotspot === 2).id, 59673);
  assert.equal(sloopLocs.find((loc) => loc.hotspot === 12).id, 60721);
  assert.equal(sloopLocs.find((loc) => loc.hotspot === 10).id, 60273, "its cargo hold");

  // Facing: a range faces in (captured at 1 on east hotspot 2), so 3 on the west side; a hook
  // faces out (captured at 1 on the skiff's west hotspot 4); the centre line faces 0.
  const facing = (type, hotspot, facility) => {
    const boat = { type, facilities: [] };
    facilities.setFacility(boat, hotspot, facility);
    return facilities.hotspotLocs(boat, true).find((loc) => loc.hotspot === hotspot).rotation;
  };
  assert.equal(facing("sloop", 2, 8512), 1);
  assert.equal(facing("sloop", 1, 8512), 3);
  assert.equal(facing("skiff", 4, 8444), 1);
  assert.equal(facing("skiff", 6, 8469), 0);
  assert.equal(facing("sloop", 2, undefined), 1, "a placeholder");
  // Chum facilities face in although they work over the side (rsprox: sloop (2,6) side 1 at 3,
  // (4,6) side 3 at 1; skiff (3,3) side 1 at 3, (4,3) side 3 at 1).
  assert.equal(facing("sloop", 5, 8508), 3, "a chum spreader on the sloop's west side");
  assert.equal(facing("sloop", 6, 8508), 1, "and its east side");
  assert.equal(facing("skiff", 2, 8507), 3);
  assert.equal(facing("skiff", 3, 8506), 1);
  assert.equal(facing("skiff", 3, 8498), 1, "a chum station");
  // Fathom stones and pearls face out although they work on the deck (rsprox: every placement, 34 on
  // sloops, at the side's own rotation). They can only be used from the side that is then the deck's.
  const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
  const { PathFinder } = require("../dist/game/model/movement/path/PathFinder");
  const REACHED_FROM_INBOARD = { 1: 1, 3: -1 };
  for (const name of ["Fathom stone", "Fathom pearl"]) {
    for (const type of ["skiff", "sloop"]) {
      const taking = facilities.hotspotsOf(type).filter(({ allowed }) => allowed.includes(facilities.facilityNamed(name)));
      assert.ok(taking.length > 0);
      for (const { id, side } of taking) {
        const boat = { type, facilities: [] };
        facilities.setFacility(boat, id, facilities.facilityNamed(name));
        const loc = facilities.hotspotLocs(boat).find(({ hotspot }) => hotspot === id);
        assert.equal(loc.rotation, side, `${name} on ${type} hotspot ${id}`);
        const { clipMask } = CacheDefinitions.getObject(loc.id);
        const reached = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => PathFinder.reachedObject(
          { getLocation: () => new Location(3222 + dx, 3218 + dy, 0), getSize: () => 1, getPrivateArea: () => null },
          3222, 3218, 1, 1, loc.rotation, 10, clipMask));
        assert.deepEqual(reached, [[REACHED_FROM_INBOARD[side], 0]], `${name} on ${type} hotspot ${id}`);
      }
    }
  }

  assert.equal(facilities.facilityNamed("Mithril salvaging hook"), 8437);
  assert.deepEqual(facilities.facilityRequirements(8512), {
    name: "Range", sailing: 16, construction: 6, materials: [[2353, 4], [973, 2], [590, 1]],
  });
});

test("the hotspot varbits hold each facility's position in its hotspot's list", () => {
  const sloop = { slot: 2, type: "sloop", name: [0, 0, 0], facilities: [], location: { kind: "docked", dock: DOCK.id }, parts: {} };
  facilities.setFacility(sloop, 2, 8512);
  const values = slotVarbits(2, sloop);
  assert.equal(values.get(19351), 1, "sailing_boat_3_hotspot_2: the range, as captured");
  assert.equal(values.get(19359), 1, "its cargo hold stays");
  assert.equal(values.get(19338), 0, "sailing_boat_3_facilities_unaltered");
  assert.deepEqual([hotspotVarbit(2, 11), hotspotVarbit(2, 12)], [20215, 20216]);
  facilities.setFacility(sloop, 2, undefined);
  assert.equal(slotVarbits(2, sloop).get(19351), 0);
  assert.equal(slotVarbits(2, sloop).get(19338), 0, "still altered once changed");
});

test("aboard in the shipyard, a hotspot's Build builds a facility and Modify removes it", () => {
  const h = shipyardHarness();
  const built = registerPlugin("ShipyardFacilities.Sailing");
  h.player.performAnimation = (animation) => { h.player.animation = animation.getId(); };
  const boat = h.boat();
  const shown = [...Array(1000).keys()].map((i) => BoatManager.getBoat(3000 + i)).find((candidate) => candidate?.ownerPlayerId === h.player.getIndex());
  assert.equal(shown.ownerOnly, true, "only its owner sees the boat in the shipyard");
  assert.ok(BoatManager.getSpec(shown).locs.some((loc) => loc.id === 59666), "its empty hotspots show");
  const gangplank = { x: 2087, y: 2723, z: 0 };
  h.shipyard.objects.Gangplank.Board({ player: h.player, location: gangplank });
  assert.equal(BoatManager.getBoatAboard(h.player), shown, "on the shown boat's deck");
  assert.deepEqual(h.shipyard.emitted.map(([name]) => name), ["sailing:boarded"]);

  // The skiff's hotspot 2 allows a range (4th on its list).
  const hotspot = facilities.hotspotsOf("skiff")[2];
  const tile = { x: shown.deckBaseX + hotspot.x, y: shown.deckBaseY + hotspot.y, z: 0 };
  built.objects["Facility hotspot"].Build({ player: h.player, location: tile });
  assert.equal(h.varbits.get(19524), 2, "sailing_boat_customisation_hotspot_id");
  assert.equal(h.varbits.get(19523), 1, "facility mode");
  const trigger = (row) => {
    const zigzag = (row << 1) ^ (row >> 31);
    const bytes = [];
    let v = zigzag >>> 0;
    while (v > 0x7f) { bytes.push((v & 0x7f) | 0x80); v >>>= 7; }
    bytes.push(v, 0);
    const event = { player: h.player, groupId: 939, childId: 17, scriptTrigger: true, argsData: Buffer.from(bytes), handled: false };
    for (const handler of [...h.shipyard.interfaceClicks, ...built.interfaceClicks]) handler(event);
    return event.handled;
  };
  for (const tool of [8794, 2347]) h.player.getInventory().add(new Item(tool, 1), false);
  const sent = h.scripts.length;
  assert.equal(trigger(8512), true);
  assert.match(h.player.messages.at(-1), /Sailing level of 16 and a Construction level of 6/);
  assert.deepEqual(h.scripts.slice(sent), [8809], "the refusal redraws 939, hiding Build's spinner");
  h.levels.set(h.Skill.SAILING, 16);
  h.levels.set(h.Skill.CONSTRUCTION, 6);
  for (const [item, count] of [[2353, 4], [973, 2], [590, 1]]) h.player.getInventory().add(new Item(item, count), false);
  trigger(8512);
  assert.equal(facilities.facilityAt(boat, 2), 8512);
  assert.deepEqual([2353, 973, 590].map((item) => h.player.getInventory().getAmount(item)), [0, 0, 0]);
  assert.deepEqual(h.xp, [["Construction", 90]], "a range's Construction XP (Wiki)");
  assert.equal(h.player.animation, 3676);
  assert.equal(h.varbits.get(19524), 0, "the customisation closed");
  assert.equal(h.varbits.get(19158), 4, "the sidepanel's hotspot 2");
  const rangeLoc = BoatManager.getSpec(shown).locs.find((loc) => loc.x === hotspot.x && loc.y === hotspot.y && loc.shape === 10);
  assert.equal(rangeLoc.id, 59682, "the range replaces the placeholder on the deck");
  assert.equal(rangeLoc.blocks, true, "and blocks its tile, so interacting walks beside it");
  assert.equal(BoatManager.getDeck(shown).getClip(new Location(tile.x, tile.y, 0)), 0x100, "a solid object on a walkable deck tile");
  assert.equal(BoatManager.deckLocChanges(shown).count, 1);

  // Modify: "Completely remove it." then "Yes." puts the placeholder back, refunding nothing.
  const modify = { player: h.player, location: tile, clickType: 5, handled: false,
    definition: { getInteractions: () => ["Cook", null, null, null, "Modify"] } };
  built.objectHandlers.forEach((handler) => handler(modify));
  assert.equal(built.prompt.title, "How would you like to modify this facility?");
  assert.deepEqual(built.prompt.pairs.filter((_, i) => i % 2 === 0), ["Completely remove it.", "Replace it.", "Do nothing."]);
  built.prompt.pairs[1](h.player);
  assert.equal(built.prompt.title, "Really remove it?");
  built.prompt.pairs[1](h.player);
  assert.equal(facilities.facilityAt(boat, 2), undefined);
  assert.equal(h.player.animation, 3685);
  assert.equal(BoatManager.getSpec(shown).locs.find((loc) => loc.x === hotspot.x && loc.y === hotspot.y && loc.shape === 10).id, 59666);
  assert.equal(h.player.getInventory().getAmount(2353), 0);

  h.shipyard.objects.Gangplank.Disembark({ player: h.player, location: { ...gangplank, z: 1 } });
  assert.equal(BoatManager.getBoatAboard(h.player), undefined);
  assert.equal(BoatManager.getBoat(shown.entityIndex), shown, "the boat stays shown in the yard");
});

test("::boatmats facility spawns a facility's materials", () => {
  const commands = {};
  require("../plugins/skills/sailing/Commands.Sailing").register({
    registerCommand: (name, handler) => { commands[name] = handler; },
    persistAttribute: () => {},
  });
  const player = sailor();
  commands.boatmats({ player, parts: ["boatmats", "facility", "range"] });
  assert.deepEqual([2353, 973, 590].map((item) => player.getInventory().getAmount(item)), [4, 2, 1]);
  assert.equal(player.messages.at(-1), "Spawned the materials for a Range (Sailing 16, Construction 6).");
  commands.boatmats({ player, parts: ["boatmats", "facility", "sofa"] });
  assert.match(player.messages.at(-1), /^Usage: ::boatmats/);
});

// --- Shipwreck salvaging.

const shipwrecks = require("../plugins/skills/sailing/Shipwrecks.Salvaging");
const { content, dockAtGangplank } = require("../plugins/skills/sailing/SailingContent.Sailing");
const { hookTierOf, successChance, rollLoot, outwardFrom } = require("../plugins/skills/sailing/Salvaging.Sailing");

function withRandom(value, run) {
  const random = Math.random;
  Math.random = () => value;
  try {
    return run();
  } finally {
    Math.random = random;
  }
}

test("salvaging's hook tiers, success chance and loot rolls", () => {
  assert.equal(hookTierOf("Bronze salvaging hook"), 0);
  assert.equal(hookTierOf("Dragon salvaging hook"), 6);
  assert.equal(hookTierOf("Range"), -1);
  // The wiki's small shipwreck chart: bronze 50-100 of 256, dragon 67-135.
  assert.equal(successChance(50, 100, 1), 51 / 256);
  assert.equal(successChance(50, 100, 99), 101 / 256);
  assert.equal(successChance(50, 100, 15), 58 / 256);

  const small = content().salvage.salvage[32847];
  assert.equal(small.name, "Small salvage");
  // Every roll below the first pre-roll's 1/750 hits it; otherwise the main table by weight.
  assert.deepEqual(rollLoot(small, () => 0), { item: 31989, amount: 1, collectionLog: true }, "boat bottle (empty), a collection log item");
  const rolls = [0.5, 0.5, 0.5, 0.05, 0];
  assert.deepEqual(rollLoot(small, () => rolls.shift()), { item: 2349, amount: 1 }, "bronze bar, first on the table");
  // Working a hook, the player faces out over its side: the sloop's hook hotspot 7 is on the
  // west side (deck x 2), 8 on the east (x 4).
  const deck = { deckBaseX: 100, deckBaseY: 200 };
  const sloop = { type: "sloop" };
  assert.deepEqual([outwardFrom(deck, { x: 2, y: 5 }, sloop, 7).getX(), outwardFrom(deck, { x: 4, y: 5 }, sloop, 8).getX()], [101, 105]);
  assert.equal(outwardFrom(deck, { x: 2, y: 5 }, undefined, undefined).getX(), 102, "unknown side: the hook itself");
  const coins = small.table.find((line) => line.item === 995);
  assert.deepEqual([coins.min, coins.max, coins.weight], [1, 200, 100]);
});

test("shipwreck sites raise their share of wrecks, and a sunk wreck raises another", () => {
  withRandom(0, () => shipwrecks.start());
  const all = shipwrecks.all();
  const sites = content().salvage.sites;
  assert.equal(all.length, sites.reduce((sum, site) => sum + site.wrecks.length, 0));
  sites.forEach((site, index) => {
    assert.equal(all.filter((wreck) => wreck.site === index && wreck.raised).length, Math.min(site.active, site.wrecks.length));
  });
  // The small wrecks south-east of the Pandemonium: 8 spots, 5 raised.
  const pandemonium = all.filter((wreck) => wreck.type === "small" && wreck.x > 3000);
  assert.equal(pandemonium.length, 8);
  assert.equal(pandemonium.filter((wreck) => wreck.raised).length, 5);

  const wreck = pandemonium.find((candidate) => candidate.raised);
  const generation = wreck.generation;
  withRandom(0, () => shipwrecks.sink(wreck));
  assert.equal(wreck.raised, false);
  assert.equal(wreck.generation, generation + 1);
  assert.equal(pandemonium.filter((candidate) => candidate.raised).length, 4, "the next rises a tick later");
  shipwrecks.onTick();
  assert.equal(pandemonium.filter((candidate) => candidate.raised).length, 5, "another rose");

  // A small wreck is 2x1; its range is measured to its nearest tile.
  const raised = pandemonium.find((candidate) => candidate.raised);
  assert.equal(shipwrecks.raisedWreckNear(raised.x + 3, raised.y, raised.z, 4), raised);
  assert.equal(shipwrecks.raisedWreckNear(raised.x + 300, raised.y + 300, raised.z, 4), undefined);

  // The first salvage starts the despawn: a small wreck lasts 2:30 (250 ticks).
  shipwrecks.startDespawn(raised);
  for (let tick = 0; tick < 249; tick++) shipwrecks.onTick();
  assert.equal(raised.raised, true);
  shipwrecks.onTick();
  assert.equal(raised.raised, false);
});

function salvager(boat) {
  const player = sailor();
  const levels = new Map([[Skill.SAILING, 15]]);
  const xp = [];
  const locAnims = [];
  const steps = { pending: 0 };
  let animation;
  const sender = player.getPacketSender;
  Object.assign(player, {
    getSkillManager: () => ({
      getCurrentLevel: (skill) => levels.get(skill) ?? 1,
      addExperiences: (skill, amount) => xp.push([skill.getName(), amount]),
    }),
    performAnimation: (anim) => { animation = anim.getId(); },
    setPositionToFace() {},
    getMovementQueue: () => ({ size: () => steps.pending, reset() {}, handleRegionChange() {} }),
    // Deck loc animations land in `locAnims`.
    getPacketSender: () => new Proxy(sender(), {
      get: (target, key) => key === "sendObjectAnimation" ? (_loc, anim) => { locAnims.push(anim.getId()); } : target[key],
    }),
    isRegistered: () => true,
    getHitpoints: () => 10,
    getLocalPlayers: () => [],
  });
  if (boat) {
    BoatManager.getDeck(boat).enter(player);
    player.setLocation(new Location(boat.deckBaseX + 3, boat.deckBaseY + 3, 0));
  }
  return { player, levels, xp, locAnims, steps, animation: () => animation };
}

const { Skill } = require("../dist/game/model/Skill");

test("Deploy reels salvage in from a raised wreck nearby, and nothing without one", () => {
  clearTasks();
  withRandom(0, () => shipwrecks.start());
  const wreck = shipwrecks.all().find((candidate) => candidate.type === "small" && candidate.raised);
  const salvaging = registerPlugin("Salvaging.Sailing");
  const hookLoc = { id: 60490, x: 3, y: 4, level: 1, shape: 10, rotation: 1 };
  const boat = BoatManager.spawn(1, { ...RAFT, locs: [hookLoc] },
    { fineX: wreck.x * 128 + 64, fineY: wreck.y * 128 + 64 - 3 * 128, level: 0, angle: NORTH });
  try {
    const h = salvager(boat);
    const deploy = () => {
      const event = { player: h.player, clickType: 1, handled: false,
        location: { x: boat.deckBaseX + 3, y: boat.deckBaseY + 4, z: 0 },
        definition: { getName: () => "Bronze salvaging hook", getInteractions: () => ["Deploy", null, null, null, "Modify"] } };
      salvaging.objectHandlers.forEach((handler) => handler(event));
      return event.handled;
    };

    h.levels.set(Skill.SAILING, 14);
    assert.equal(deploy(), true);
    assert.equal(h.player.messages.at(-1), "You need a Sailing level of at least 15 to salvage this shipwreck.");

    h.levels.set(Skill.SAILING, 15);
    deploy();
    assert.equal(h.player.messages.at(-1), "You cast out your salvaging hook towards the shipwreck...");
    assert.equal(h.animation(), 13576);
    assert.notEqual(wreck.sinksAt, undefined, "casting starts the wreck's despawn");
    withRandom(0, () => { for (let tick = 0; tick < 2; tick++) TaskManager.process(); });
    assert.equal(h.player.getInventory().getAmount(32847), 0);
    assert.equal(h.animation(), 13576, "still casting");
    withRandom(0, () => TaskManager.process());
    assert.equal(h.animation(), 13577, "the hook's idle");
    assert.equal(h.player.getInventory().getAmount(32847), 1, "the first salvage, 3 ticks after the cast");
    assert.equal(h.player.messages.at(-1), "spam: You reel in some salvage.");
    assert.deepEqual(h.xp, [["Sailing", 10]]);
    withRandom(0, () => { for (let tick = 0; tick < 3; tick++) TaskManager.process(); });
    assert.equal(h.player.getInventory().getAmount(32847), 1);
    withRandom(0, () => TaskManager.process());
    assert.equal(h.player.getInventory().getAmount(32847), 2, "then every 4 ticks");

    // The wreck sinking ends it: the player and the hook reset at once.
    shipwrecks.sink(wreck);
    TaskManager.process();
    assert.equal(h.player.messages.at(-1), "You salvage all you can from the shipwreck before it is reclaimed by the sea.");
    assert.equal(h.animation(), 13578, "the player's hook reset");
    assert.equal(h.locAnims.at(-1), 13575, "the hook's reset");

    // Only sunken wrecks in range: the plundered message box.
    const hook = { x: boat.deckBaseX + 3, y: boat.deckBaseY + 4 };
    const tile = boat.deckTileToWorld(hook.x, hook.y);
    for (const near of shipwrecks.all()) {
      if (near.raised && shipwrecks.distanceTo(near, tile.x, tile.y) <= 8) shipwrecks.sink(near);
    }
    const boxes = [];
    h.player.getDialogueManager = () => ({ startDialogues: (chain) => boxes.push(chain.getDialogues().get(0).getText()) });
    const before = h.player.messages.length;
    deploy();
    assert.deepEqual(boxes, ["This shipwreck has already been plundered. Perhaps there's another one nearby?"]);
    assert.equal(h.player.messages.length, before, "no chat line");

    // Far from any wreck.
    boat.fineX += 60 * 128;
    deploy();
    assert.equal(h.player.messages.at(-1), "There are no shipwrecks within range of the salvaging hook.");
  } finally {
    BoatManager.dispose(boat);
    clearTasks();
  }
});

test("a salvage modifier can recover a miss within the backpack's capacity", (t) => {
  clearTasks();
  withRandom(0, () => shipwrecks.start());
  const wreck = shipwrecks.all().find((candidate) => candidate.type === "small" && candidate.raised);
  const { salvage } = shipwrecks.wreckType(wreck.type);
  const misses = [];
  const salvaging = registerPlugin("Salvaging.Sailing", { emitCustomEvent(name, event) {
    if (name === "skills:action-experience") event.multiplier *= 1.12;
    if (name === "sailing:salvage-miss") {
      event.recovered = Math.random() < event.successChance * 0.1;
      misses.push(event.recovered);
    }
  } });
  const hook = { id: 60490, x: 3, y: 4, level: 1, shape: 10, rotation: 1 };
  const boat = BoatManager.spawn(1, { ...RAFT, locs: [hook] },
    { fineX: wreck.x * 128 + 64, fineY: wreck.y * 128 + 64 - 3 * 128, level: 0, angle: NORTH });
  const { player, xp } = salvager(boat);
  t.after(() => {
    salvaging.logout({ player });
    BoatManager.dispose(boat);
    clearTasks();
  });
  const inventory = player.getInventory();
  for (let slot = 0; slot < 27; slot++) inventory.addItem(new Item(1351, 1));
  function deploy() {
    const event = { player, clickType: 1, handled: false,
      location: { x: boat.deckBaseX + hook.x, y: boat.deckBaseY + hook.y, z: 0 },
      definition: { getName: () => "Bronze salvaging hook", getInteractions: () => ["Deploy"] } };
    for (const handler of salvaging.objectHandlers) handler(event);
    assert.equal(event.handled, true);
  }
  const rolls = [0.99, 0.10, 0.99, 0, 0.99, 0];
  t.mock.method(Math, "random", () => rolls.shift() ?? 0.99);
  const tick = (count) => { for (let n = 0; n < count; n++) TaskManager.process(); };
  deploy();
  tick(3);
  assert.deepEqual(misses, [false]);
  assert.deepEqual(xp, []);
  assert.equal(inventory.getAmount(salvage), 0);
  tick(4);
  assert.deepEqual(misses, [false, true]);
  assert.equal(inventory.getAmount(salvage), 1);
  assert.equal(inventory.getFreeSlots(), 0);
  assert.equal(xp.length, 1);
  assert.equal(xp[0][0], "Sailing");
  assert.ok(Math.abs(xp[0][1] - 11.2) < 1e-9);
  tick(3);

  inventory.delete(salvage, 1);
  deploy();
  inventory.addItem(new Item(1351, 1));
  tick(3);
  assert.deepEqual(misses, [false, true, true]);
  assert.equal(inventory.getAmount(salvage), 0, "full by the roll leaves the haul in the wreck");
  assert.equal(xp.length, 1, "recovery alone grants no experience");
});


test("salvaging stops the tick after the inventory fills, and the hook winds in when salvaging stops", () => {
  clearTasks();
  withRandom(0, () => shipwrecks.start());
  const wreck = shipwrecks.all().find((candidate) => candidate.type === "small" && candidate.raised);
  const salvaging = registerPlugin("Salvaging.Sailing");
  const hookLoc = { id: 60490, x: 3, y: 4, level: 1, shape: 10, rotation: 1 };
  const boat = BoatManager.spawn(1, { ...RAFT, locs: [hookLoc] },
    { fineX: wreck.x * 128 + 64, fineY: wreck.y * 128 + 64 - 3 * 128, level: 0, angle: NORTH });
  try {
    const h = salvager(boat);
    h.levels.set(Skill.SAILING, 15);
    const deploy = () => salvaging.objectHandlers.forEach((handler) => handler({ player: h.player, clickType: 1, handled: false,
      location: { x: boat.deckBaseX + 3, y: boat.deckBaseY + 4, z: 0 },
      definition: { getName: () => "Bronze salvaging hook", getInteractions: () => ["Deploy", null, null, null, "Modify"] } }));
    const tick = (count = 1) => withRandom(0, () => { for (let n = 0; n < count; n++) TaskManager.process(); });

    // One slot free: the first reel-in fills it, and the next tick ends the salvage.
    h.player.getInventory().addItem(new Item(995, 1));
    for (let slot = 1; slot < 27; slot++) h.player.getInventory().addItem(new Item(1351, 1));
    deploy();
    assert.equal(h.locAnims.at(-1), 13573, "the hook's cast");
    tick(3);
    assert.equal(h.player.getInventory().getAmount(32847), 1);
    assert.equal(h.player.getInventory().getFreeSlots(), 0);
    assert.deepEqual(h.player.boxes, []);
    tick();
    assert.deepEqual(h.player.boxes.map((chain) => chain.getDialogues().get(0).getText()),
      ["Your inventory is too full to hold any more small salvage."]);
    assert.equal(h.animation(), 65535, "the player stops");
    assert.equal(h.locAnims.at(-1), 13574, "the hook still idles");
    tick();
    assert.equal(h.locAnims.at(-1), 13574);
    tick();
    assert.equal(h.locAnims.at(-1), 13575, "the hook winds in 2 ticks later");

    // Walking away: 2 ticks after the step, which the salvage sees on the next.
    h.player.getInventory().delete(32847, 1);
    deploy();
    tick(2);
    h.steps.pending = 1;
    tick();
    assert.equal(h.animation(), 65535);
    assert.equal(h.locAnims.at(-1), 13573, "not yet");
    tick();
    assert.equal(h.locAnims.at(-1), 13575);

    // Casting the hook again before then keeps it out.
    h.steps.pending = 0;
    deploy();
    tick(2);
    h.steps.pending = 1;
    tick();
    h.steps.pending = 0;
    h.player.getInventory().delete(1351, 1);
    const recast = h.locAnims.length;
    deploy();
    tick(4);
    assert.deepEqual(h.locAnims.slice(recast), [13573, 13574, 13574], "the cast, then the idle from the settle");
    assert.equal(h.animation(), 13577);

    // A salvage the player leaves for another action winds the hook in too, and the new
    // action keeps its own animation.
    salvaging.objects["Salvaging station"]["Sort-salvage"]({ player: h.player });
    assert.equal(h.animation(), 13599, "sorting");
    tick(2);
    assert.equal(h.locAnims.at(-1), 13575);
  } finally {
    BoatManager.dispose(boat);
    clearTasks();
  }
});

test("Inspect on a raised shipwreck names it, and the level it needs when the player is below it", () => {
  clearTasks();
  withRandom(0, () => shipwrecks.start());
  const salvaging = registerPlugin("Salvaging.Sailing");
  const h = salvager();
  const boxes = [];
  h.player.getDialogueManager = () => ({ startDialogues: (chain) => boxes.push(chain.getDialogues().get(0).getText()) });
  const inspect = (wreck, objectId = shipwrecks.wreckType(wreck.type).active) => {
    const event = { player: h.player, clickType: 1, objectId, handled: false, location: { x: wreck.x, y: wreck.y, z: wreck.z } };
    salvaging.objectHandlers.forEach((handler) => handler(event));
    return event.handled;
  };
  const barracuda = shipwrecks.all().find((wreck) => wreck.type === "barracuda" && wreck.raised);
  h.levels.set(Skill.SAILING, 35);
  assert.equal(inspect(barracuda), true);
  h.levels.set(Skill.SAILING, 34);
  inspect(barracuda);
  const small = shipwrecks.all().find((wreck) => wreck.type === "small" && wreck.raised);
  inspect(small);
  assert.deepEqual(boxes, [
    "It's a Barracuda shipwreck. You might be able to salvage something from the wreckage using a salvaging hook.",
    "It's a Barracuda shipwreck. You might be able to salvage something from the wreckage using a salvaging hook. However, you'll first need a Sailing level of 35 to do so.",
    "It's a small shipwreck. You might be able to salvage something from the wreckage using a salvaging hook.",
  ]);
  assert.equal(inspect(barracuda, 1234), false, "another loc on the tile");
});

test("A wreck sinks and the next rises a tick later, each animating into its idle", () => {
  clearTasks();
  const { World } = require("../dist/game/World");
  withRandom(0, () => shipwrecks.start());
  const anims = [];
  const viewer = {
    getPrivateArea: () => null,
    getSession: () => ({ isTileInScene: () => true }),
    // The loc swaps themselves go out too; only the animations are recorded.
    getPacketSender: () => new Proxy({ sendObjectAnimation: (loc, anim) => anims.push([loc.getId(), loc.getLocation().getX(), anim.getId()]) },
      { get: (sender, name) => sender[name] ?? (() => sender) }),
  };
  const original = World.forEachNetworkPlayer;
  World.forEachNetworkPlayer = (each) => each(viewer);
  try {
    const wreck = shipwrecks.all().find((candidate) => candidate.type === "barracuda" && candidate.raised);
    withRandom(0, () => shipwrecks.sink(wreck));
    const rising = shipwrecks.all().find((candidate) => candidate.risesAt !== undefined);
    assert.ok(rising && rising !== wreck && rising.site === wreck.site);
    assert.deepEqual(anims, [[60469, wreck.x, 13610]], "the stump, full_to_depleted");
    shipwrecks.onTick();
    assert.equal(rising.raised, true);
    assert.deepEqual(anims.at(-1), [60468, rising.x, 13611], "depleted_to_full");
    shipwrecks.onTick();
    assert.deepEqual(anims.at(-1), [60469, wreck.x, 13609], "the sunk one's idle, two ticks on");
    shipwrecks.onTick();
    assert.deepEqual(anims.at(-1), [60468, rising.x, 13608], "the risen one's idle");
    assert.equal(anims.length, 4);
  } finally {
    World.forEachNetworkPlayer = original;
  }
});

test("Sort-salvage sorts every salvage in the inventory, one each 3 ticks", () => {
  clearTasks();
  const salvaging = registerPlugin("Salvaging.Sailing");
  const h = salvager();
  h.player.getInventory().add(new Item(32847, 1), false);
  h.player.getInventory().add(new Item(32847, 1), false);
  salvaging.objects["Salvaging station"]["Sort-salvage"]({ player: h.player });
  assert.equal(h.player.messages.at(-1), "You begin sorting through your salvage...");
  assert.equal(h.animation(), 13599);
  // Rolls of 0.5 miss every pre-roll and land mid-table.
  withRandom(0.5, () => { for (let tick = 0; tick < 3; tick++) TaskManager.process(); });
  assert.equal(h.player.getInventory().getAmount(32847), 1);
  assert.match(h.player.messages.at(-1), /^spam: You sort through the small salvage and find: \d+ x .+\.$/);
  withRandom(0.5, () => { for (let tick = 0; tick < 3; tick++) TaskManager.process(); });
  assert.equal(h.player.getInventory().getAmount(32847), 0);
  assert.match(h.player.messages.at(-2), /^spam: You sort through/);
  assert.equal(h.player.messages.at(-1), "You have no more salvage to sort.", "on the tick the last salvage is sorted");
  assert.deepEqual(h.xp, [["Sailing", 5.5], ["Sailing", 5.5]]);

  // With no salvage: a message box (rsprox captures, rev 235).
  const dialogues = [];
  h.player.getDialogueManager = () => ({ startDialogues: (chain) => dialogues.push(chain.getDialogues().get(0).getText()) });
  salvaging.objects["Salvaging station"]["Sort-salvage"]({ player: h.player });
  assert.deepEqual(dialogues, ["You do not have any salvage to sort through."]);
  clearTasks();
});

test("Sailing login leaves schematic unlocks to their earned-state owner", () => {
  const { login } = registerPlugin("Panel.Sailing");
  const player = sailor();
  const varbits = new Map([[19544, 0], [19553, 1], [20227, 0]]);
  const sender = new Proxy({}, {
    get: (_t, key) => key === "getVarbit" ? (id) => varbits.get(id) ?? 0
      : (...args) => { if (key === "sendVarbit") varbits.set(args[0], args[1]); return sender; },
  });
  player.getPacketSender = () => sender;
  login({ player });
  // Script 9078: the salvaging station's schematic is 19544, the ballistic attractor's 20227.
  assert.deepEqual([19544, 19553, 20227].map((id) => varbits.get(id)), [0, 1, 0]);
});

// --- Ports and docking.

test("every port comes from the cache, with its buoy, gangplank, landing and mooring", () => {
  const docks = content().docks;
  const byId = (id) => docks.find((dock) => dock.id === id);
  assert.equal(docks.length, 62, "every row in table 194");
  // Port Sarim as captured: buoy (3048, 3186), gangplank (3051, 3193), landing one west of it.
  const sarim = byId("port_sarim");
  assert.deepEqual([sarim.portId, sarim.level, sarim.buoy, sarim.gangplank, sarim.landing],
    [0, 1, { x: 3048, y: 3186, z: 0 }, { x: 3051, y: 3193, z: 0 }, { x: 3050, y: 3193, z: 0 }]);
  // The Pandemonium's generated mooring and landing are its captured ones; Junior Jim stays.
  const pandemonium = byId("the_pandemonium");
  assert.deepEqual(pandemonium.mooring, { fineX: 3074 * 128 + 64, fineY: 2987 * 128 + 64, level: 0, angle: 1024 });
  assert.deepEqual(pandemonium.landing, { x: 3069, y: 2987, z: 0 });
  assert.equal(pandemonium.shipwright, "Junior Jim");
  assert.equal(byId("catherby").level, 20);
  assert.equal(byId("dognose_island").mooringPoint, true);
  // Red Rock as captured (rsprox): dock 22 in the last-dock varbit, landing one west of the gangplank.
  const redRock = byId("red_rock");
  assert.deepEqual([redRock.portId, redRock.level, redRock.gangplank, redRock.landing],
    [22, 52, { x: 2809, y: 2509, z: 0 }, { x: 2808, y: 2509, z: 0 }]);
  // Last Light: table 194 row 39 (dbrow 8626), its captured buoy and disembark tile, and a
  // mooring point like the other islands (the boat sits on the water west of the landing).
  const lastLight = byId("last_light");
  assert.deepEqual([lastLight.portId, lastLight.selectionDbrow, lastLight.level, lastLight.mooringPoint,
    lastLight.buoy, lastLight.gangplank, lastLight.landing],
    [39, 8626, 52, true, { x: 2845, y: 2334, z: 0 }, { x: 2848, y: 2326, z: 0 }, { x: 2851, y: 2326, z: 0 }]);
  assert.deepEqual(lastLight.mooring, { fineX: 2843 * 128 + 64, fineY: 2326 * 128 + 64, level: 0, angle: 1024 });
  assert.deepEqual(dockAtGangplank(lastLight.gangplank), lastLight);
  // Wyrmscraig's two docks: wide gangplanks with the walkway east and the water west.
  assert.deepEqual(["wyrmscraig", "wyrmscraig_cave"].map((id) => [byId(id).portId, byId(id).landing.x - byId(id).gangplank.x]), [[59, 1], [60, 1]]);
  // The Graveyard (revision 243, row 17362: dock 61, Sailing 65): buoy loc 63924 and mooring loc
  // 63925 from the map. No capture: the landing is where the Wiki's map of the paths to the
  // Prison of Ræun starts (2757,3973); the tile the mooring loc's rotation faces is under it.
  const graveyard = byId("the_graveyard");
  assert.deepEqual([graveyard.portId, graveyard.selectionDbrow, graveyard.level, graveyard.mooringPoint,
    graveyard.buoy, graveyard.gangplank, graveyard.landing],
    [61, 17362, 65, true, { x: 2748, y: 3969, z: 0 }, { x: 2754, y: 3968, z: 0 }, { x: 2757, y: 3973, z: 0 }]);
  assert.deepEqual(dockAtGangplank(graveyard.gangplank), graveyard);
});

test("Dock on a port's buoy docks the boat there; Disembark at any port docks it if it wasn't", () => {
  clearTasks();
  const plugin = registerPlugin("Gangplank.Sailing");
  const musa = content().docks.find((dock) => dock.id === "musa_point");
  const catherby = content().docks.find((dock) => dock.id === "catherby");
  const player = sailor();
  const levels = new Map([[Skill.SAILING, 10]]);
  player.getSkillManager = () => ({ getCurrentLevel: (skill) => levels.get(skill) ?? 1 });
  const varbits = new Map();
  const sender = new Proxy({}, {
    get: (_t, key) => (...args) => {
      if (key === "sendVarbit") varbits.set(args[0], args[1]);
      if (key === "sendTypedMessage") player.messages.push(`spam: ${args[1]}`);
      return sender;
    },
  });
  player.getPacketSender = () => sender;
  Sailing.giveBoat(player, "raft", "the_pandemonium");
  Sailing.board(player, "the_pandemonium");
  try {
    assert.equal(player.getSailing().lastDock, "the_pandemonium", "boarding at a port docks there");

    // Catherby needs Sailing 20.
    plugin.objects.Buoy.Dock({ player, location: catherby.buoy });
    assert.equal(player.messages.at(-1), "spam: You need a Sailing level of 20 to dock here.", "a message box (rsprox 3837)");
    assert.equal(player.boxes.at(-1).getDialogues().get(0).getText(), "You need a Sailing level of 20 to dock here.");

    plugin.objects.Buoy.Dock({ player, location: musa.buoy });
    assert.equal(player.messages.at(-1),
      "You dock the boat at Musa Point. You will return here if you have to abandon your boat for any reason.");
    assert.ok(Sailing.instanceAboard(player), "still aboard");
    assert.equal(Sailing.activeBoat(player).location.dock, "musa_point");
    assert.deepEqual(player.getSailing().returnPoint, musa.landing);
    assert.deepEqual([19145, 19146, 19258 + 2].map((id) => varbits.get(id)), [3, 3, 3], "last dock, last port, boat 1's port");

    // Disembarking at the Pandemonium docks the boat there instead, where it is, and says so
    // (rsprox captures, rev 235).
    const boat = BoatManager.getBoatAboard(player);
    const at = { fineX: boat.fineX, fineY: boat.fineY, level: boat.level, angle: boat.angle };
    const pandemonium = content().docks.find((dock) => dock.id === "the_pandemonium");
    plugin.objects.Gangplank.Disembark({ player, location: pandemonium.gangplank });
    TaskManager.process();
    TaskManager.process();
    assert.equal(player.messages.at(-1), "spam: You dock the boat at the Pandemonium and disembark.");
    assert.deepEqual(Sailing.activeBoat(player).location, { kind: "docked", dock: "the_pandemonium", at });
    assert.deepEqual(tileOf(player), [3069, 2987, 0]);
    assert.equal(player.getSailing().lastDock, "the_pandemonium");

    // Boarding there again puts the boat back where it was left.
    Sailing.board(player, "the_pandemonium");
    const again = BoatManager.getBoatAboard(player);
    assert.deepEqual([again.fineX, again.fineY, again.angle], [at.fineX, at.fineY, at.angle]);
  } finally {
    if (Sailing.instanceAboard(player)) Sailing.disembark(player, "the_pandemonium");
    clearTasks();
  }
});

test("Board-friend asks for a name and boards that player's boat, or says why not (rsprox 697)", () => {
  clearTasks();
  const { World } = require("../dist/game/World");
  const plugin = registerPlugin("Gangplank.Sailing");
  const pandemonium = content().docks.find((dock) => dock.id === "the_pandemonium");
  const online = new Map();
  const originalLookup = World.getPlayerByName;
  World.getPlayerByName = (name) => online.get(String(name).toLowerCase());
  /** A player with a chatbox: the name prompt's script, its pending answer and any message box. */
  const person = (name, visible = true) => {
    const player = sailor();
    Object.assign(player, {
      scripts: [], boxes: [], answer: null, visible,
      getUsername: () => name,
      isRegistered: () => true,
      getRelations: () => ({ isVisibleTo: () => player.visible }),
      setEnteredSyntaxAction: (action) => { player.answer = action; },
      // Shows the first entry, as the real manager does (a box logs its own chat line).
      getDialogueManager: () => ({ startDialogues: (chain) => { player.boxes.push(chain); chain.getDialogues().get(0).send(player); } }),
    });
    const sender = new Proxy({}, {
      get: (_t, key) => (...args) => {
        if (key === "sendClientScript") player.scripts.push(args);
        if (key === "sendTypedMessage") player.messages.push(`spam: ${args[1]}`);
        return sender;
      },
    });
    player.getPacketSender = () => sender;
    player.setLocation(new Location(pandemonium.landing.x, pandemonium.landing.y, 0));
    online.set(name, player);
    return player;
  };
  const owner = person("condor"), guest = person("guest"), third = person("third");
  const ask = (player, name) => {
    player.answer = null;
    plugin.objects.Gangplank["Board-friend"]({ player, location: pandemonium.gangplank });
    assert.deepEqual(player.scripts.at(-1), [109, "Enter name:"]);
    player.answer.execute(name);
    TaskManager.process();
    TaskManager.process();
  };
  Sailing.giveBoat(owner, "raft", "the_pandemonium");
  try {
    ask(guest, "nobody");
    assert.equal(guest.messages.at(-1), "That player is offline, or has privacy mode enabled.");
    owner.visible = false;
    ask(guest, "condor");
    assert.equal(guest.messages.at(-1), "That player is offline, or has privacy mode enabled.");
    assert.equal(guest.boxes.length, 0, "a plain game message, not a message box");
    owner.visible = true;

    ask(guest, "Condor");
    assert.equal(guest.messages.at(-1), "spam: The player is not on their own boat, so you cannot join them.");
    assert.equal(guest.boxes.length, 1, "shown as a message box too");

    Sailing.board(owner, "the_pandemonium");
    const instance = Sailing.instanceAboard(owner);
    const { fineX } = instance;
    instance.fineX += 40 * 128;
    ask(guest, "condor");
    assert.equal(guest.messages.at(-1), "spam: That player does not have a boat for you to board right now.");
    instance.fineX = fineX;

    const before = guest.messages.length;
    ask(guest, "condor");
    assert.equal(Sailing.guestBoat(guest), instance);
    assert.equal(guest.messages.length, before, "boarding somebody else's boat says nothing");

    ask(third, "condor");
    assert.equal(third.messages.at(-1), "spam: There's no space for you on that boat.", "a raft holds two players");
    assert.equal(BoatManager.getBoatAboard(third), undefined);

    // The guest's gangplank reads Disembark, and puts them on this port's landing.
    plugin.objects.Gangplank.Disembark({ player: guest, location: pandemonium.gangplank });
    TaskManager.process();
    TaskManager.process();
    assert.equal(guest.messages.at(-1), "spam: You disembark at the Pandemonium.");
    assert.equal(Sailing.guestBoat(guest), undefined);
    assert.deepEqual(tileOf(guest), [pandemonium.landing.x, pandemonium.landing.y, pandemonium.landing.z]);
    assert.equal(Sailing.instanceAboard(owner), instance, "the owner sails on");
  } finally {
    World.getPlayerByName = originalLookup;
    Sailing.onLogout(owner);
    clearTasks();
  }
});

test("the boat list's Board friend's boat button (934:8) hands over to the name prompt", () => {
  const selection = registerPlugin("BoatSelection.Sailing");
  const [chooseBoat] = selection.interfaceClicks;
  const { MODE, openBoatSelection } = require("../plugins/skills/sailing/BoatSelection.Sailing");
  const open = (onBoardFriend) => {
    const player = sailor();
    let interfaceId = -1;
    player.getInterfaceId = () => interfaceId;
    player.setInterfaceId = (id) => { interfaceId = id; return player; };
    const events = [];
    const sender = new Proxy({}, {
      get: (_t, key) => (...args) => {
        if (key === "sendInterfaceFlagsRange") events.push(args);
        if (key === "sendInterfaceRemoval") interfaceId = -1;
        return sender;
      },
    });
    player.getPacketSender = () => sender;
    const chosen = [];
    openBoatSelection(player, MODE.BOARD, { selectionDbrow: 8588 }, (slot) => chosen.push(slot), onBoardFriend);
    return { player, events, chosen, interfaceId: () => interfaceId };
  };
  const asked = [];
  const withButton = open(() => asked.push("friend"));
  assert.deepEqual(withButton.events.at(-1), [(934 << 16) | 8, -1, -1, 1 << 1], "op 1 on the button transmits");
  chooseBoat({ player: withButton.player, groupId: 934, childId: 8, slot: -1, action: 1, handled: false });
  assert.deepEqual(asked, ["friend"]);
  assert.deepEqual(withButton.chosen, [], "no boat of their own is boarded");
  assert.equal(withButton.interfaceId(), -1, "the list closes");

  // Other modes (recovering, summoning) don't enable it, and a stray click does nothing.
  const without = open(undefined);
  assert.equal(without.events.some(([uid]) => uid === ((934 << 16) | 8)), false);
  chooseBoat({ player: without.player, groupId: 934, childId: 8, slot: -1, action: 1, handled: false });
  assert.equal(without.interfaceId(), 934);
  chooseBoat({ player: without.player, groupId: 934, childId: 5, action: 1, handled: false });
  assert.deepEqual(without.chosen, [0]);
});

test("Last Light docks at Sailing 52 and disembarks on its captured landing", () => {
  clearTasks();
  const plugin = registerPlugin("Gangplank.Sailing");
  const lastLight = content().docks.find((dock) => dock.id === "last_light");
  const player = sailor();
  const levels = new Map([[Skill.SAILING, 51]]);
  player.getSkillManager = () => ({ getCurrentLevel: (skill) => levels.get(skill) ?? 1, getMaxLevel: (skill) => levels.get(skill) ?? 1 });
  Sailing.giveBoat(player, "raft", "the_pandemonium");
  Sailing.board(player, "the_pandemonium");
  try {
    plugin.objects.Buoy.Dock({ player, location: lastLight.buoy });
    assert.equal(player.messages.at(-1), "spam: You need a Sailing level of 52 to dock here.");
    levels.set(Skill.SAILING, 52);
    plugin.objects.Buoy.Dock({ player, location: lastLight.buoy });
    assert.equal(player.messages.at(-1),
      "You dock the boat at Last Light. You will return here if you have to abandon your boat for any reason.");
    assert.equal(player.getSailing().lastDock, "last_light");
    assert.deepEqual(player.getSailing().returnPoint, lastLight.landing);
    const sailed = BoatManager.getBoatAboard(player);
    Object.assign(sailed, { fineX: lastLight.mooring.fineX, fineY: lastLight.mooring.fineY }); // sailed there
    plugin.objects.Gangplank.Disembark({ player, location: lastLight.gangplank });
    TaskManager.process();
    TaskManager.process();
    assert.equal(player.messages.at(-1), "spam: You disembark at Last Light.", "docked at its buoy first");
    assert.deepEqual(tileOf(player), [2851, 2326, 0]);
  } finally {
    if (Sailing.instanceAboard(player)) Sailing.disembark(player, "last_light");
    clearTasks();
  }
});

test("mooring points land on their captured tiles and set the last-mooring varbit", () => {
  const byId = (id) => content().docks.find((dock) => dock.id === id);
  // Where live puts the player on disembarking (rsprox, rev 235-238).
  assert.deepEqual(byId("tear_of_the_soul").landing, { x: 2321, y: 2774, z: 0 });
  assert.deepEqual(byId("anglers_retreat").landing, { x: 2469, y: 2719, z: 0 });
  assert.deepEqual(byId("brittle_isle").landing, { x: 1955, y: 4058, z: 0 });
  assert.deepEqual(byId("laguna_aurorae").landing, { x: 1201, y: 2733, z: 0 });
  assert.deepEqual(byId("minotaurs_rest").landing, { x: 1960, y: 3114, z: 0 });
  assert.deepEqual(byId("isle_of_souls").landing, { x: 2282, y: 2822, z: 0 }, "an uncaptured mooring keeps its tile");

  clearTasks();
  const { sendBoatVarbits } = require("../plugins/skills/sailing/BoatVarbits.Sailing");
  const plugin = registerPlugin("Gangplank.Sailing");
  const tear = byId("tear_of_the_soul");
  const player = sailor();
  const varbits = new Map();
  const sender = new Proxy({}, {
    get: (_t, key) => (...args) => {
      if (key === "sendVarbit") varbits.set(args[0], args[1]);
      if (key === "sendTypedMessage") player.messages.push(`spam: ${args[1]}`);
      return sender;
    },
  });
  player.getPacketSender = () => sender;
  player.getSkillManager = () => ({ getCurrentLevel: () => 61, getMaxLevel: () => 61 });
  Sailing.giveBoat(player, "raft", "the_pandemonium");
  Sailing.board(player, "the_pandemonium");
  try {
    Object.assign(BoatManager.getBoatAboard(player), { fineX: tear.mooring.fineX, fineY: tear.mooring.fineY });
    plugin.objects["Mooring point"].Disembark({ player, location: tear.gangplank });
    TaskManager.process();
    TaskManager.process();
    assert.equal(player.messages.at(-1), "spam: You dock the boat at the Tear of the Soul and disembark.");
    assert.deepEqual(tileOf(player), [2321, 2774, 0]);
    sendBoatVarbits(player);
    assert.deepEqual([19145, 19146, 19147].map((id) => varbits.get(id)), [45, 1, 45],
      "last dock and last mooring point are the Tear's; the last port stays the Pandemonium");
    const saved = normalizeSailingState(JSON.parse(JSON.stringify(player.getSailing())));
    assert.equal(saved.lastMooringPoint, "tear_of_the_soul", "kept across logins");
    assert.equal(normalizeSailingState({}).lastMooringPoint, undefined);

    // How far off a boat may be is still counted from the mooring point, not the inland landing.
    Sailing.board(player, "tear_of_the_soul");
    const boat = BoatManager.getBoatAboard(player);
    Object.assign(boat, { fineX: (tear.gangplank.x - 15) * 128 + 64, fineY: tear.gangplank.y * 128 + 64 });
    assert.equal(Sailing.boatNearDock(player, "tear_of_the_soul"), true, "15 tiles out from the mooring point");
    boat.fineX -= 128;
    assert.equal(Sailing.boatNearDock(player, "tear_of_the_soul"), false);
  } finally {
    if (Sailing.instanceAboard(player)) Sailing.disembark(player, "tear_of_the_soul");
    clearTasks();
  }
});

test("a mooring point's Sailing level can't be boosted, and a guest needs it too", () => {
  clearTasks();
  const plugin = registerPlugin("Gangplank.Sailing");
  const tear = content().docks.find((dock) => dock.id === "tear_of_the_soul");
  const pandemonium = content().docks.find((dock) => dock.id === "the_pandemonium");
  const skills = (current, max) => () => ({ getCurrentLevel: () => current, getMaxLevel: () => max });
  const refusal = "You need a Sailing level of 61 to disembark here.";
  const owner = sailor();
  const guest = sailor();
  owner.getSkillManager = skills(63, 59); // boosted from 59
  guest.getSkillManager = skills(61, 60);
  Sailing.giveBoat(owner, "raft", "the_pandemonium");
  Sailing.board(owner, "the_pandemonium");
  try {
    const boat = BoatManager.getBoatAboard(owner);
    Object.assign(boat, { fineX: tear.mooring.fineX, fineY: tear.mooring.fineY });
    plugin.objects["Mooring point"].Disembark({ player: owner, location: tear.gangplank });
    assert.equal(owner.messages.at(-1), `spam: ${refusal}`, "a boosted level doesn't count");
    assert.equal(owner.boxes.at(-1).getDialogues().get(0).getText(), refusal);
    assert.ok(Sailing.instanceAboard(owner), "still aboard");

    // A port's level still counts a boost (live's rule isn't known to differ there).
    owner.getSkillManager = skills(20, 1);
    plugin.objects.Buoy.Dock({ player: owner, location: content().docks.find((dock) => dock.id === "catherby").buoy });
    assert.notEqual(owner.messages.at(-1), "spam: You need a Sailing level of 20 to dock here.");

    // Docked at the Tear by its owner, the guest with 60 Sailing can't step off there.
    owner.getSkillManager = skills(61, 61);
    Object.assign(boat, { fineX: tear.mooring.fineX, fineY: tear.mooring.fineY });
    plugin.objects.Buoy.Dock({ player: owner, location: tear.buoy });
    assert.equal(Sailing.lastPortOf(Sailing.activeBoat(owner)), "tear_of_the_soul");
    assert.equal(Sailing.boardAsGuest(guest, owner, "tear_of_the_soul", 2), null);
    plugin.objects["Mooring point"].Disembark({ player: guest, location: tear.gangplank });
    TaskManager.process();
    TaskManager.process();
    assert.equal(guest.messages.at(-1), `spam: ${refusal}`);
    assert.equal(Sailing.guestBoat(guest), Sailing.instanceAboard(owner), "the guest stays aboard");

    guest.getSkillManager = skills(61, 61);
    plugin.objects["Mooring point"].Disembark({ player: guest, location: tear.gangplank });
    TaskManager.process();
    TaskManager.process();
    assert.equal(guest.messages.at(-1), "spam: You disembark at the Tear of the Soul.");
    assert.deepEqual(tileOf(guest), [2321, 2774, 0]);

    // A port's gangplank asks a guest for no level.
    guest.getSkillManager = skills(1, 1);
    Sailing.disembark(owner, "tear_of_the_soul");
    Sailing.board(owner, "tear_of_the_soul");
    Object.assign(BoatManager.getBoatAboard(owner), { fineX: pandemonium.mooring.fineX, fineY: pandemonium.mooring.fineY });
    plugin.objects.Buoy.Dock({ player: owner, location: pandemonium.buoy });
    assert.equal(Sailing.boardAsGuest(guest, owner, "the_pandemonium", 2), null);
    plugin.objects.Gangplank.Disembark({ player: guest, location: pandemonium.gangplank });
    TaskManager.process();
    TaskManager.process();
    assert.equal(guest.messages.at(-1), "spam: You disembark at the Pandemonium.");
  } finally {
    Sailing.onLogout(owner);
    clearTasks();
  }
});

test("sails play live's sequence on the mast and the sail cloth (rsprox: a skiff's sails, tick by tick)", () => {
  clearTasks();
  const { BoatManager } = require("../dist/game/content/sailing/BoatManager");
  const { animateSails, MOVE_MODE } = require("../plugins/skills/sailing/SailingContent.Sailing");
  const { sailButtonTransition, sailState } = require("../plugins/skills/sailing/Helm.Sailing");
  const getSpec = BoatManager.getSpec;
  const boat = { deckBaseX: 0, deckBaseY: 0 };
  const skiff = require("../plugins/skills/sailing/SailingContent.Sailing").boatType("skiff");
  BoatManager.getSpec = (b) => (b === boat ? { type: "skiff", locs: skiff.locs } : getSpec.call(BoatManager, b));
  const sent = [];
  const player = { getLocalPlayers: () => [], getPacketSender: () => ({ sendObjectAnimation: (loc, anim) => sent.push(`${loc.getLocation().getY()}:${anim.getId()}`) }) };
  // Skiff: the mast at y 4 (2x5 anims 13376-13384), the cloth at y 5 (13884-13892).
  const MODE_OF = { full: MOVE_MODE.FULL, half: MOVE_MODE.HALF, reverse: MOVE_MODE.REVERSE, stop: MOVE_MODE.STOPPED };
  const steps = [
    // [move mode, button] -> [this tick, next tick], as captured
    [MOVE_MODE.MOORED, 0, ["5:13891", "4:13383"], ["5:13890", "4:13382"]], // down_to_full, then full
    [MOVE_MODE.FULL, 1, ["5:13889", "4:13381"], ["5:13887", "4:13379"]], // full_to_half, then half
    [MOVE_MODE.HALF, 1, ["5:13885", "4:13377"], ["5:13884", "4:13376"]], // half_to_down, then down
    [MOVE_MODE.STOPPED, 1, ["5:13884", "4:13376"], ["5:13884", "4:13376"]], // reverse: down, down
    [MOVE_MODE.STOPPED, 2, ["5:13888", "4:13380"], ["5:13887", "4:13379"]], // down_to_half, then half
    [MOVE_MODE.HALF, 2, ["5:13892", "4:13384"], ["5:13890", "4:13382"]], // half_to_full, then full
    [MOVE_MODE.FULL, 0, ["5:13886", "4:13378"], ["5:13884", "4:13376"]], // full_to_down, then down
  ];
  try {
    for (const [moveMode, button, now, next] of steps) {
      const mode = sailButtonTransition(button, moveMode);
      sent.length = 0;
      animateSails(player, boat, sailState(moveMode), sailState(MODE_OF[mode]));
      assert.deepEqual(sent.sort(), [...now].sort(), `button ${button} from mode ${moveMode}: this tick`);
      sent.length = 0;
      TaskManager.process();
      assert.deepEqual(sent.sort(), [...next].sort(), `button ${button} from mode ${moveMode}: next tick`);
    }
    assert.equal(sailButtonTransition(2, MOVE_MODE.FULL), undefined, "already as fast as it can");
  } finally {
    BoatManager.getSpec = getSpec;
    clearTasks();
  }
});

test("upgraded masts, sail cloths and helms animate as their own locs (rsprox local 1002399: rosewood raft mast 59536, cotton cloth 29508)", () => {
  clearTasks();
  const { animateSails, animateDeckLocs, boatType, isHelm } = require("../plugins/skills/sailing/SailingContent.Sailing");
  const { specFor, partOptions } = require("../plugins/skills/sailing/BoatParts.Sailing");
  for (const type of ["raft", "skiff", "sloop"]) {
    const base = boatType(type);
    const top = (part) => partOptions(type, part).length - 1;
    const owned = { type, parts: { hull: 0, keel: 0, sails: top("sails"), helm: top("helm") } };
    const boat = BoatManager.spawn(1, specFor(owned, base), AT_SEA);
    const built = BoatManager.getSpec(boat).locs;
    const sent = [];
    const player = { getLocalPlayers: () => [], getPacketSender: () => ({ sendObjectAnimation: (loc) => sent.push(loc.getId()) }) };
    try {
      const idOf = (locs, flag) => locs.find((loc) => loc[flag]).id;
      for (const flag of ["sail", "sailCloth", "helm"]) {
        assert.notEqual(idOf(built, flag), idOf(base.locs, flag), `${type}: the top ${flag} is its own loc`);
      }
      animateSails(player, boat, "down", "full", { settle: false });
      assert.deepEqual(sent.sort(), [idOf(built, "sail"), idOf(built, "sailCloth")].sort(), `${type}: the sails animate on the built mast and cloth`);
      sent.length = 0;
      animateDeckLocs(player, boat, isHelm, base.anims.helm.active);
      assert.deepEqual(sent, [idOf(built, "helm")], `${type}: the helm animates on the built helm`);
    } finally {
      BoatManager.dispose(boat);
      clearTasks();
    }
  }
  const raft = specFor({ type: "raft", parts: { sails: 6, helm: 6 } }, boatType("raft")).locs;
  assert.deepEqual([raft.find((loc) => loc.sail).id, raft.find((loc) => loc.sailCloth).id], [59536, 29508], "the captured rosewood mast and cotton cloth");
});

test("each sail step plays its own sound; reversing and stopping a reversal are silent (rsprox, rev 235-238)", () => {
  const { sailSound } = require("../plugins/skills/sailing/Helm.Sailing");
  const { MOVE_MODE: M } = require("../plugins/skills/sailing/SailingContent.Sailing");
  const steps = [
    [M.STOPPED, M.HALF, 10832], [M.MOORED, M.HALF, 10832], // Set sails
    [M.STOPPED, M.FULL, 11089], [M.MOORED, M.FULL, 11089], // straight to full: the cloth's Set, a heading's start
    [M.HALF, M.FULL, 10836], [M.FULL, M.HALF, 10834], // Raise speed, Lower speed
    [M.HALF, M.STOPPED, 10835], [M.FULL, M.STOPPED, 10833], // Un-set sails
    [M.STOPPED, M.REVERSE, undefined], [M.MOORED, M.REVERSE, undefined], [M.REVERSE, M.STOPPED, undefined],
    [M.FULL, M.FULL, undefined], [M.STOPPED, M.STOPPED, undefined],
  ];
  for (const [from, to, sound] of steps) assert.equal(sailSound(from, to), sound, `${from} -> ${to}`);
});

test("the side panel's sail buttons and the sail cloth play live's sound per step and refuse a second reverse (rsprox)", () => {
  clearTasks();
  const helm = registerPlugin("Helm.Sailing");
  const [clickSailButton] = helm.interfaceClicks;
  const player = sailor();
  const varbits = new Map();
  const sounds = [];
  const sender = new Proxy({}, {
    get: (_t, key, proxy) => (...args) => {
      if (key === "getVarbit") return varbits.get(args[0]) ?? 0;
      if (key === "sendVarbit") varbits.set(args[0], args[1]);
      if (key === "sendSoundEffect") sounds.push(args[0]);
      return proxy;
    },
  });
  player.getPacketSender = () => sender;
  player.getLocalPlayers = () => [];
  player.performAnimation = () => {};
  player.setPositionToFace = () => player;
  Sailing.giveBoat(player, "raft", DOCK.id);
  Sailing.board(player, DOCK.id);
  const SAIL_SOUNDS = [10832, 10833, 10834, 10835, 10836, 11089];
  const MOVE_MODE = 19175;
  const step = (slot) => {
    sounds.length = 0;
    player.messages.length = 0;
    const event = { player, groupId: 937, childId: 25, slot, handled: false };
    clickSailButton(event);
    assert.equal(event.handled, true);
    return [varbits.get(MOVE_MODE), sounds.filter((id) => SAIL_SOUNDS.includes(id)), player.messages.splice(0)];
  };
  try {
    helm.objects.Helm.Navigate({ player });
    assert.equal(varbits.get(MOVE_MODE), 4, "moored at the helm");
    assert.deepEqual(step(2), [1, [10832], []], "Set sails: half");
    assert.deepEqual(step(2), [2, [10836], []], "Raise speed: full");
    assert.deepEqual(step(2), [2, [], ["The boat is already going as fast as it can."]]);
    assert.deepEqual(step(1), [1, [10834], []], "Lower speed");
    assert.deepEqual(step(1), [0, [10835], []], "Un-set sails from half");
    assert.deepEqual(step(1), [3, [], []], "Reverse, silently");
    assert.deepEqual(step(1), [3, [], ["The boat is already reversing."]]);
    assert.deepEqual(step(2), [0, [], []], "Stop boat, silently");
    assert.deepEqual(step(0), [2, [11089], []], "button 0's Set sails, to full");
    assert.deepEqual(step(0), [0, [10833], []], "Un-set sails from full");
    sounds.length = 0;
    helm.objects.Sails.Set({ player });
    assert.deepEqual([varbits.get(MOVE_MODE), sounds.filter((id) => SAIL_SOUNDS.includes(id))], [2, [11089]], "the sail cloth's Set");
    sounds.length = 0;
    helm.objects.Sails["Un-set"]({ player });
    assert.deepEqual([varbits.get(MOVE_MODE), sounds.filter((id) => SAIL_SOUNDS.includes(id))], [0, [10833]], "the sail cloth's Un-set");
  } finally {
    const boat = Sailing.instanceAboard(player);
    if (boat) boat.helmPlayerId = undefined;
    Sailing.disembark(player, DOCK.id);
    clearTasks();
  }
});

test("the side panel's tab buttons show their tab; boarding shows the facilities (rsprox)", () => {
  clearTasks();
  const panel = registerPlugin("Panel.Sailing");
  const player = sailor();
  const varbits = new Map();
  const sender = new Proxy({}, {
    get: (_t, key, proxy) => (...args) => {
      if (key === "getVarbit") return varbits.get(args[0]) ?? 0;
      if (key === "sendVarbit") varbits.set(args[0], args[1]);
      return proxy;
    },
  });
  player.getPacketSender = () => sender;
  player.getLocalPlayers = () => [];
  player.performAnimation = () => {};
  const TABS = 19152;
  const click = (childId) => {
    const event = { player, groupId: 937, childId, handled: false };
    panel.interfaceClicks.forEach((handler) => handler(event));
    return event.handled;
  };
  assert.equal(click(34), true);
  assert.equal(varbits.get(TABS), 1, "Stats");
  click(35);
  assert.equal(varbits.get(TABS), 2, "Crew");
  click(33);
  assert.equal(varbits.get(TABS), 0, "Facilities");
  assert.equal(click(36), false, "other components are left alone");
  click(35);
  const owned = Sailing.giveBoat(player, "raft", DOCK.id);
  Sailing.board(player, DOCK.id);
  try {
    const boat = Sailing.instanceAboard(player);
    player.getArea = () => ({ boat });
    panel.events["sailing:boarded"]({ player, boat, owned });
    TaskManager.process();
    assert.equal(varbits.get(TABS), 0, "boarding shows the facilities tab");
  } finally {
    Sailing.disembark(player, DOCK.id);
    clearTasks();
  }
});

test("the sail cloth shows Set or Un-set as the sails are set, re-sent before the change's animations (rsprox)", () => {
  const { setSailClothOps, SAIL_CLOTH_OPS } = require("../plugins/skills/sailing/SailingContent.Sailing");
  const cloth = { id: 29516, x: 3, y: 4, level: 1, shape: 10, rotation: 0, sailCloth: true, opFlags: SAIL_CLOTH_OPS.unset };
  const boat = BoatManager.spawn(1, { ...RAFT, locs: [cloth] }, AT_SEA);
  const sent = [];
  const viewer = (name) => ({ name, getPacketSender: () => ({ sendObject: (loc) => sent.push([name, loc.getId(), loc.getOpFlags()]) }) });
  const player = viewer("helmsman");
  const viewersOf = BoatManager.viewersOf;
  BoatManager.viewersOf = (seen) => (seen === boat ? [player, viewer("crewmate")] : []);
  try {
    setSailClothOps(player, boat, true);
    assert.deepEqual(sent, [["helmsman", 29516, 0b10000], ["crewmate", 29516, 0b10000]], "only Un-set (op5) while set");
    assert.equal(BoatManager.getSpec(boat).locs.find((loc) => loc.sailCloth).opFlags, 0b10000, "later viewers get it with the boat");
    sent.length = 0;
    setSailClothOps(player, boat, false);
    assert.deepEqual(sent.map(([, , flags]) => flags), [0b10, 0b10], "only Set (op2) while not");
    assert.equal(BoatManager.deckLocChanges(boat).count, 0, "not queued again for WorldEntitySync");
  } finally {
    BoatManager.viewersOf = viewersOf;
    BoatManager.dispose(boat);
  }
});

test("gusts and trimming follow live's timing (rsprox): a gust, Trim, the boost and the lull", () => {
  clearTasks();
  const { World } = require("../dist/game/World");
  const { PluginManager } = require("../dist/plugins/PluginManager");
  const { BoatMoveMode } = require("../dist/game/content/sailing/Boat");
  const trim = require("../plugins/skills/sailing/Trim.Helm");
  const { runs } = require("../plugins/skills/sailing/barracudatrials/Common.BarracudaTrials");
  const { boatType } = require("../plugins/skills/sailing/SailingContent.Sailing");
  const skiff = boatType("skiff");
  const cloth = skiff.locs.find((loc) => loc.sailCloth);
  const spec = { ...skiff, locs: [{ ...cloth, opFlags: 0b10000 }], stats: { baseSpeed: 320, speedCap: 384, speedBoostDuration: 24 } };
  const boat = BoatManager.spawn(7, spec, AT_SEA);
  const log = [];
  let extendTrim = false;
  const player = {
    getIndex: () => 7,
    getArea: () => null,
    getLocalPlayers: () => [],
    sendMessage: (text) => log.push(`message ${text}`),
    performAnimation: (anim) => log.push(`seq ${anim.getId()}`),
    getPacketSender: () => ({
      sendObject: (loc) => log.push(`cloth ${loc.getOpFlags().toString(2)}`),
      sendObjectAnimation: () => {},
      sendGraphic: (graphic) => log.push(`graphic ${graphic.id}`),
      sendSoundEffect: (id) => log.push(`sound ${id}`),
      sendTypedMessage: (type, text) => log.push(`typed ${type} ${text}`),
    }),
  };
  const getPlayers = World.getPlayers;
  World.getPlayers = () => ({ get: (index) => (index === 7 ? player : undefined) });
  const tick = (count = 1) => { for (let i = 0; i < count; i++) TaskManager.process(); };
  const take = () => log.splice(0);
  try {
    boat.helmPlayerId = 7;
    boat.moveMode = BoatMoveMode.Full;
    trim.windFor(boat);
    tick(trim.FIRST_GUST_DELAY - 1);
    assert.ok(!take().some((line) => line.startsWith("message")), "no gust before 49 ticks");
    assert.equal(trim.canTrim(boat), false);
    tick();
    const gust = take();
    assert.ok(gust.includes("message You feel a gust of wind."));
    assert.ok(gust.includes("cloth 10001"), "Trim and Un-set");
    assert.ok(gust.includes("graphic 3533") && gust.includes("sound 10839"));
    assert.equal(trim.canTrim(boat), true);
    tick(3);
    assert.ok(take().every((line) => line === "graphic 3533"), "the gust's wind every tick");

    assert.equal(trim.trimSails(player, boat), true);
    const trimmed = take();
    assert.deepEqual(trimmed.filter((line) => !line.startsWith("graphic")), [
      "typed 105 You trim the sails, catching the wind for a burst of speed!", "seq 13353", "cloth 10000", "sound 10842", "sound 10841",
    ]);
    assert.equal(boat.boostSpeed, 64, "half a tile a tick more (rsprox 856, 908)");
    assert.equal(trim.trimSails(player, boat), false, "nothing left to catch");
    tick(4);
    assert.ok(take().includes("seq 13354"), "the trim loop 4 ticks in");
    boat.moveMode = BoatMoveMode.Stopped;
    tick();
    assert.ok(!take().includes("graphic 3534"), "no wind on lowered sails");
    boat.moveMode = BoatMoveMode.Full;
    tick(24 - 6);
    take();
    tick();
    const lull = take();
    assert.deepEqual(lull, ["message The wind dies down and your sails with it.", "seq 13355", "cloth 10000"], "24 ticks: the sails' boost");
    assert.equal(boat.boostSpeed, undefined);
    tick(trim.GUST_DELAY_AFTER_TRIM - 24 - 1);
    assert.ok(!take().some((line) => line.startsWith("message")));
    tick();
    assert.ok(take().includes("message You feel a gust of wind."), "50 ticks after the trim");

    tick(trim.GUST_TICKS - 1);
    take();
    tick();
    assert.deepEqual(take(), ["message The wind dies down and your sails with it.", "cloth 10000"], "an untrimmed gust lasts 14 ticks");
    assert.equal(trim.canTrim(boat), false);
    boat.moveMode = BoatMoveMode.Stopped;
    tick(trim.GUST_DELAY_AFTER_LULL + 5);
    assert.ok(!take().some((line) => line.startsWith("message")), "no gust with the sails down");
    boat.moveMode = BoatMoveMode.Half;
    tick();
    assert.ok(take().includes("message You feel a gust of wind."), "the timer ran on: the gust comes as the sails go up");

    PluginManager.createApi("TrimExtensionTest").onCustomEvent("sailing:trim-boost", (event) => {
      if (event.player === player && extendTrim) event.extraTicks = 4;
    });
    extendTrim = true;
    assert.ok(trim.trimSails(player, boat));
    tick(27);
    assert.equal(boat.boostSpeed, 64, "the normal 24-tick boost lasts four more ticks");
    tick();
    assert.equal(boat.boostSpeed, undefined);

    tick(trim.GUST_DELAY_AFTER_TRIM - 28);
    assert.ok(trim.trimSails(player, boat));
    tick(25);
    trim.clearTrimExtension(boat);
    assert.equal(boat.boostSpeed, undefined, "an extension cannot carry into a timed trial");
    tick(trim.GUST_DELAY_AFTER_TRIM - 25);
    runs.set(player, {});
    assert.ok(trim.trimSails(player, boat));
    tick(24);
    assert.equal(boat.boostSpeed, undefined, "a trim inside a trial uses the base duration");
  } finally {
    runs.delete(player);
    World.getPlayers = getPlayers;
    BoatManager.dispose(boat);
    clearTasks();
  }
});

test("navigating plays each boat size's helm animations, looping every 10 ticks (rsprox: skiff and sloop)", () => {
  clearTasks();
  const helm = registerPlugin("Helm.Sailing");
  const expected = {
    // Sounds: taking and leaving the helm (rsprox, rev 235: 10792/10793 on the raft, 10807/10808 on the others).
    raft: { player: [13340, 13341], loc: [13335, 13336, 13334], sounds: [10792, 10793] },
    skiff: { player: [13351, 13352], loc: [13346, 13347, 13345], sounds: [10807, 10808] },
    sloop: { player: [13362, 13363], loc: [13357, 13358, 13356], sounds: [10807, 10808] },
  };
  for (const [type, ids] of Object.entries(expected)) {
    const player = sailor();
    const seqs = [];
    const locs = [];
    player.performAnimation = (anim) => seqs.push(anim.getId());
    let facing;
    player.setPositionToFace = (location) => { facing = location; return player; };
    player.getPositionToFace = () => facing;
    const cameras = [];
    const sounds = [];
    const sender = new Proxy({}, {
      get: (_t, key, proxy) => (...args) => {
        if (key === "sendObjectAnimation") locs.push(args[1].getId());
        if (key === "sendSoundEffect") sounds.push(args[0]);
        if (key === "sendCameraTarget") cameras.push(args[0]);
        return proxy;
      },
    });
    player.getPacketSender = () => sender;
    player.getLocalPlayers = () => [];
    Sailing.giveBoat(player, type, DOCK.id);
    Sailing.board(player, DOCK.id);
    try {
      helm.objects.Helm.Navigate({ player });
      assert.deepEqual(cameras.splice(0), [{ worldEntity: Sailing.instanceAboard(player).entityIndex }],
        `${type}: the camera on the boat at the helm (live cam_target_v4)`);
      const helmLocs = (list) => list.filter((id) => ids.loc.includes(id));
      assert.deepEqual([seqs, helmLocs(locs)], [[ids.player[0]], [ids.loc[0]]], `${type}: taking the helm`);
      const at = player.getLocation();
      assert.deepEqual([player.getPositionToFace().getX(), player.getPositionToFace().getY()], [at.getX(), at.getY() - 3], `${type}: facing the bow`);
      seqs.length = 0;
      locs.length = 0;
      for (let tick = 0; tick < 9; tick++) TaskManager.process();
      assert.deepEqual(seqs, [], `${type}: nothing before 10 ticks`);
      TaskManager.process();
      assert.deepEqual([seqs, helmLocs(locs)], [[ids.player[1]], [ids.loc[1]]], `${type}: the loop at 10 ticks`);
      locs.length = 0;
      helm.objects.Helm["Stop-navigating"]({ player });
      assert.ok(locs.includes(ids.loc[2]), `${type}: the helm's inactive on leaving`);
      assert.deepEqual(cameras.splice(0), [{ player: player.getIndex() }], `${type}: and back on the player`);
      assert.deepEqual(sounds.filter((id) => id >= 10792 && id <= 10808), ids.sounds, `${type}: the helm's sounds`);
      assert.ok(!player.messages.includes("You take the helm. Click the water to steer."), `${type}: no chat line`);
      seqs.length = 0;
      for (let tick = 0; tick < 10; tick++) TaskManager.process();
      assert.deepEqual(seqs, [], `${type}: the loop stops`);
    } finally {
      Sailing.disembark(player, DOCK.id);
      clearTasks();
    }
  }
});

test("clicking another loc from the helm leaves it and stops the boat; the sail cloth doesn't (rsprox)", () => {
  clearTasks();
  const helm = registerPlugin("Helm.Sailing");
  const player = sailor();
  player.performAnimation = () => {};
  player.setPositionToFace = () => player;
  player.getLocalPlayers = () => [];
  Sailing.giveBoat(player, "skiff", DOCK.id);
  Sailing.board(player, DOCK.id);
  const boat = Sailing.instanceAboard(player);
  const click = (name, option) => helm.route({
    player,
    object: { getLocation: () => new Location(boat.deckBaseX + 4, boat.deckBaseY + 5, 0) },
    definition: { getName: () => name, getInteractions: () => [option, null, null, null, null] },
    clickType: 1,
    sourceLocation: { x: boat.deckBaseX + 4, y: boat.deckBaseY + 5, z: 0 },
    destination: null,
  });
  try {
    helm.objects.Helm.Navigate({ player });
    boat.moveMode = BoatMoveMode.Full;
    click("Sails", "Trim");
    assert.equal(boat.helmPlayerId, player.getIndex(), "Trim from the helm keeps it");
    click("Salvaging hook", "Deploy");
    assert.equal(boat.helmPlayerId, undefined);
    assert.equal(boat.moveMode, BoatMoveMode.Stopped);
  } finally {
    Sailing.disembark(player, DOCK.id);
    clearTasks();
  }
});

const { VARBIT, MOVE_MODE, HELM_STATUS } = require("../plugins/skills/sailing/SailingContent.Sailing");

test("All Settings 461: leaving the helm stops the boat unless the row is unticked (18135 = 1)", () => {
  for (const [disabled, mode] of [[0, BoatMoveMode.Stopped], [1, BoatMoveMode.Full]]) {
    const h = facilityAtSea("skiff", "Wind catcher");
    const helm = registerPlugin("Helm.Sailing");
    try {
      h.log.varbits.set(18135, disabled);
      helm.objects.Helm.Navigate({ player: h.player });
      h.player.getPacketSender().sendVarbit(VARBIT.SIDEPANEL_BOAT_MOVE_MODE, MOVE_MODE.FULL);
      h.boat.moveMode = BoatMoveMode.Full;
      helm.objects.Helm["Stop-navigating"]({ player: h.player });
      assert.equal(h.boat.helmPlayerId, undefined, `the helm is free (${disabled})`);
      assert.equal(h.boat.moveMode, mode, `the boat's move mode (${disabled})`);
      assert.equal(h.log.varbits.get(VARBIT.SIDEPANEL_BOAT_MOVE_MODE), disabled ? MOVE_MODE.FULL : MOVE_MODE.STOPPED);
      assert.equal(h.log.varbits.get(VARBIT.SIDEPANEL_PLAYER_AT_HELM), 0);
      assert.equal(h.log.varbits.get(VARBIT.FACILITY_LOCKEDIN), 0);
      assert.equal(h.log.varbits.get(VARBIT.SIDEPANEL_HELM_STATUS), HELM_STATUS.FREE);
      // Taking the helm and letting go without setting sail still stops (moored -> stopped).
      helm.objects.Helm.Navigate({ player: h.player });
      h.boat.moveMode = BoatMoveMode.Stopped;
      h.player.getPacketSender().sendVarbit(VARBIT.SIDEPANEL_BOAT_MOVE_MODE, MOVE_MODE.MOORED);
      helm.objects.Helm["Stop-navigating"]({ player: h.player });
      assert.equal(h.log.varbits.get(VARBIT.SIDEPANEL_BOAT_MOVE_MODE), MOVE_MODE.STOPPED, `at rest (${disabled})`);
    } finally {
      h.done();
    }
  }
});

test("All Settings 462: a heading starts the boat the first time only, always, or never (18136)", () => {
  const { raiseSailForHeading } = require("../plugins/skills/sailing/Helm.Sailing");
  const cases = [
    // option, move mode before -> raised to full sail?
    [0, MOVE_MODE.MOORED, true], [0, MOVE_MODE.STOPPED, false],
    [1, MOVE_MODE.MOORED, true], [1, MOVE_MODE.STOPPED, true],
    [2, MOVE_MODE.MOORED, false], [2, MOVE_MODE.STOPPED, false],
  ];
  for (const [option, before, raised] of cases) {
    const h = facilityAtSea("skiff", "Wind catcher");
    registerPlugin("Helm.Sailing");
    try {
      h.log.varbits.set(18136, option);
      h.log.varbits.set(VARBIT.SIDEPANEL_BOAT_MOVE_MODE, before);
      raiseSailForHeading(h.player, h.boat);
      assert.equal(h.boat.moveMode, raised ? BoatMoveMode.Full : BoatMoveMode.Stopped, `option ${option} from ${before}`);
      assert.equal(h.log.varbits.get(VARBIT.SIDEPANEL_BOAT_MOVE_MODE), raised ? MOVE_MODE.FULL : before);
    } finally {
      h.done();
    }
  }
});

test("All Settings 501: the Special Attack orb releases a wind mote at the helm (rsprox), unless unticked (11624 = 1)", () => {
  const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
  const orb = CacheDefinitions.getComponentId("orbs:specbutton");
  for (const disabled of [0, 1]) {
    const h = facilityAtSea("skiff", "Wind catcher", (owned) => {
      owned.windCatcherOn = true;
      owned.windMotes = 2;
    });
    const helm = registerPlugin("Helm.Sailing");
    const orbClick = (buttonNum = 1) => {
      const event = { player: h.player, packet: { widgetId: orb, buttonNum }, handled: false };
      helm.events["player:widget-action"](event);
      return event.handled;
    };
    try {
      helm.events["sailing:boarded"]({ player: h.player, boat: h.boat, owned: h.owned });
      assert.equal(h.log.varbits.get(11629), 2, "the wind catcher's capacity goes out on boarding");
      h.log.varbits.set(11624, disabled);
      assert.equal(orbClick(), false, "away from the helm the orb is the special attack");
      helm.objects.Helm.Navigate({ player: h.player });
      assert.equal(orbClick(2), false, "op2 is the offhand special attack");
      assert.equal(orbClick(), disabled === 0, `at the helm (${disabled})`);
      assert.equal(h.owned.windMotes, disabled ? 2 : 1);
      if (!disabled) assert.equal(h.player.messages.at(-1), "You release the wind mote for a burst of speed!");
      helm.events["sailing:left"]({ player: h.player, boat: h.boat, reason: "disembark" });
      assert.equal(h.log.varbits.get(11629), 0, "and back to 0 on leaving");
    } finally {
      h.done();
    }
  }
});

test("::maxboat presets fill every hotspot with a facility it allows, the best parts, and their caps", () => {
  const { _test } = require("../plugins/skills/sailing/Commands.Sailing");
  const { hotspotsOf } = require("../plugins/skills/sailing/BoatFacilities.Sailing");
  for (const name of Object.keys(_test.LOADOUTS)) {
    for (const type of ["raft", "skiff", "sloop"]) {
      const chosen = _test.loadoutFacilities(type, _test.LOADOUTS[name]);
      for (const hotspot of hotspotsOf(type)) {
        assert.ok(hotspot.allowed.includes(chosen.get(hotspot.id)), `${name} ${type} hotspot ${hotspot.id}`);
      }
    }
  }
  const sloop = [..._test.loadoutFacilities("sloop", _test.LOADOUTS.salvaging).values()];
  const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
  const { FACILITY } = require("../plugins/skills/sailing/BoatFacilities.Sailing");
  const count = (facility) => sloop.filter((row) => CacheDefinitions.getDbRow(row).string(FACILITY.name) === facility).length;
  assert.equal(count("Dragon salvaging hook"), 2, "both hook spots");
  assert.equal(count("Greater teleport focus"), 1, "capped at one");
  assert.equal(count("Rosewood cargo hold"), 1);
});

test("::maxboat keeps a boat's painted trim and flag, and builds the brazier", () => {
  const commands = {};
  require("../plugins/skills/sailing/Commands.Sailing").register({
    registerCommand: (name, handler) => { commands[name] = handler; },
    persistAttribute: () => {},
  });
  const player = sailor();
  const boat = Sailing.giveBoat(player, "sloop", "the_pandemonium");
  boat.parts = { ...boat.parts, trim: 10, flag: 2 };
  commands.maxboat({ player, parts: ["maxboat"] });
  assert.deepEqual(boat.parts, { hull: 6, keel: 6, sails: 6, helm: 6, trim: 10, flag: 2, brazier: 1 }, player.messages.at(-1));
});

test("Navigate walks to each boat type's helm stand tile (rsprox: south of the skiff's wheel, south-east of the sloop's)", () => {
  const { route } = registerPlugin("Helm.Sailing");
  const { boatType } = require("../plugins/skills/sailing/SailingContent.Sailing");
  for (const [type, offset] of [["raft", [0, 0]], ["skiff", [0, -1]], ["sloop", [1, -1]]]) {
    const player = sailor();
    Sailing.giveBoat(player, type, DOCK.id);
    Sailing.board(player, DOCK.id);
    const boat = Sailing.instanceAboard(player);
    const helmLoc = boatType(type).locs.find((loc) => loc.helm);
    const event = {
      player,
      object: { getLocation: () => new Location(boat.deckBaseX + helmLoc.x, boat.deckBaseY + helmLoc.y, 0) },
      definition: { getName: () => "Helm", getInteractions: () => ["Navigate", null, null, "Escape", null] },
      clickType: 1,
      destination: null,
    };
    try {
      route(event);
      assert.deepEqual(event.destination,
        { x: boat.deckBaseX + helmLoc.x + offset[0], y: boat.deckBaseY + helmLoc.y + offset[1], z: 0 }, type);
    } finally {
      Sailing.disembark(player, DOCK.id);
    }
  }
});

test("the helmsman using the sail cloth from the helm keeps facing the bow (rsprox: Trim's face angle 0)", () => {
  clearTasks();
  const { World } = require("../dist/game/World");
  const helm = registerPlugin("Helm.Sailing");
  const player = sailor();
  let facing;
  player.performAnimation = () => {};
  player.setPositionToFace = (location) => { facing = location; return player; };
  player.getLocalPlayers = () => [];
  Sailing.giveBoat(player, "sloop", DOCK.id);
  Sailing.board(player, DOCK.id);
  const getPlayers = World.getPlayers;
  World.getPlayers = () => ({ get: (index) => (index === player.getIndex() ? player : undefined) });
  try {
    helm.objects.Helm.Navigate({ player });
    const at = player.getLocation();
    for (const option of ["Set", "Trim"]) {
      facing = new Location(at.getX(), at.getY() + 1, 0); // as the click turned them, to the cloth
      helm.objects.Sails[option]({ player });
      assert.deepEqual([facing.getX(), facing.getY()], [at.getX(), at.getY() - 3], option);
    }
    // Stop-navigating: the helm animation resets facing the bow, and they turn to the wheel a tick later.
    const wheel = new Location(at.getX() - 1, at.getY() + 1, 0);
    helm.objects.Helm["Stop-navigating"]({ player, object: { getLocation: () => wheel } });
    assert.deepEqual([facing.getX(), facing.getY()], [at.getX(), at.getY() - 3], "still facing the bow");
    TaskManager.process();
    assert.equal(facing, wheel, "then the wheel");
  } finally {
    World.getPlayers = getPlayers;
    Sailing.disembark(player, DOCK.id);
    clearTasks();
  }
});

test("a courier crate withdrawn from the hold goes into the player's hands, from a click that names only the slot", () => {
  const { PluginManager } = require("../dist/plugins/PluginManager");
  const portTasks = require("../plugins/skills/sailing/porttasks/Common.PortTasks");
  portTasks.init({ core: { ...PluginManager.getCoreApi(), WeaponInterfaceManager: { assign() {} } } });
  const h = holdHarness();
  const worn = Array.from({ length: 14 }, () => null);
  h.player.getEquipment = () => ({
    getItems: () => worn,
    setItem: (slot, item) => { worn[slot] = item.getId() > 0 ? item : null; },
    refreshItems() {},
  });
  h.player.getUpdateFlag = () => ({ flag() {} });
  try {
    const crate = 32682; // Crate of jewellery
    h.boat().cargo[3] = { id: crate, amount: 1 };
    h.open();
    const seqs = [];
    h.player.performAnimation = (anim) => seqs.push(anim.getId());
    h.click(943, 10, 1, 3, undefined); // the client's Withdraw: slot 3, no item
    assert.equal(portTasks.heldCrate(h.player), crate, "in both hands");
    assert.equal(h.boat().cargo[3], null, "out of the hold");
    assert.equal(h.sent.varbits.get(19134), 1, "sailing_carrying_cargo");
    // rsprox (rev 235): human_pickuptable with synths 10903 and 10908.
    const pickup = require("../dist/game/cache/CacheDefinitions").CacheDefinitions.getSeqId("human_pickuptable");
    assert.deepEqual(seqs, [pickup]);
    assert.ok(h.sent.sounds.includes(10903) && h.sent.sounds.includes(10908));

    // Deposit-held puts it back: human_pickuptable now, synth 10905 and the line a tick later (rsprox 3449, 3450).
    seqs.length = 0;
    h.sent.sounds.length = 0;
    h.hold.objects["Basic cargo hold"]["Deposit-held"]({ player: h.player });
    assert.equal(portTasks.heldCrate(h.player), undefined);
    assert.deepEqual(seqs, [pickup]);
    assert.deepEqual(h.sent.sounds, []);
    TaskManager.process();
    assert.deepEqual(h.sent.sounds, [10905]);
    assert.equal(h.player.messages.at(-1), "You deposit some cargo into the cargo hold.");
  } finally {
    h.done();
  }
});

test("the Sailing cape teleports a boat to the Pandemonium and renames it from the word lists", () => {
  const { content } = require("../plugins/skills/sailing/SailingContent.Sailing");
  const BoatTeleport = require("../plugins/skills/sailing/BoatTeleport.Sailing");
  content();

  const messages = [];
  const state = { boats: [], activeBoatSlot: null, returnPoint: null, tools: [], lastDock: null, lastStandardDock: null };
  const player = {
    getSailing: () => state,
    sendMessage: (text) => messages.push(text),
    getPacketSender: () => ({ sendVarbit() {} }),
  };
  const boat = Sailing.giveBoat(player, "raft", "port_sarim", [0, 0, 0]);
  assert.ok(boat, "a raft at Port Sarim");

  BoatTeleport._test.moveBoatToPandemonium(player, boat);
  assert.deepEqual(boat.location, { kind: "docked", dock: "the_pandemonium" });
  assert.match(messages.at(-1), /teleported to the Pandemonium/i);

  BoatTeleport._test.moveBoatToPandemonium(player, boat);
  assert.match(messages.at(-1), /already at the Pandemonium/i);

  const words = content().names.words;
  assert.deepEqual(BoatTeleport._test.parseBoatName("Golden Hind"),
    [0, words[1].indexOf("Golden") + 1, words[2].indexOf("Hind") + 1]);
  assert.equal(BoatTeleport._test.parseBoatName("Golden"), null);
  assert.equal(BoatTeleport._test.parseBoatName("Notaword Hind"), null);
});

test("a teleported boat is sent once as a jump (update type 3), then moves as before", () => {
  const boat = BoatManager.spawn(1, RAFT, AT_SEA);
  try {
    const watcher = viewer(boat.tileX + 10, boat.tileY);
    WorldEntitySync.flush(watcher);
    const from = { x: boat.fineX, z: boat.fineY, orientation: boat.angle };
    BoatManager.teleport(boat, { fineX: boat.fineX + 640, fineY: boat.fineY - 256, angle: 1536 });
    assert.equal(boat.heading, 1536, "it sails on from its new facing");
    const jump = decodeWorldEntityInfo(WorldEntitySync.flush(watcher)[0]);
    assert.deepEqual(jump.updates, [{ updateType: 3, delta: { x: 640, y: 0, z: -256, orientation: 1536 - from.orientation } }]);
    assert.deepEqual(WorldEntitySync.flush(watcher), [], "only once");
    boat.fineX += 64;
    assert.equal(decodeWorldEntityInfo(WorldEntitySync.flush(watcher)[0]).updates[0].updateType, 2, "an ordinary move after it");
  } finally {
    BoatManager.dispose(boat);
  }
});

test("rapids push the speed to the hull's cap, a burst a step past it, a limit holds it back (rsprox)", () => {
  const boat = makeRaft(NORTH);
  boat.moveMode = BoatMoveMode.Full;
  boat.velocity = 192;
  boat.speedCap = 384;
  const move = () => {
    const y = boat.fineY;
    tickBoat(boat, openSea);
    return boat.fineY - y;
  };
  boat.speedBonuses.set("rapids", 64 * 5);
  assert.deepEqual([move(), move(), move()], [256, 320, 384], "up to the raft's cap (384), a step a tick");
  boat.boostSpeed = 64;
  assert.equal(move(), 448, "a trim: a step past the cap, no more");
  boat.boostSpeed = undefined;
  boat.speedBonuses.delete("rapids");
  boat.speedBonuses.set("lightning", -64);
  assert.deepEqual([move(), move(), move(), move(), move()], [384, 320, 256, 192, 128],
    "the rapids gone, back down a step a tick; a strike a step under the sails");
  boat.speedBonuses.delete("lightning");
  boat.speedLimits.set("fetid", 64);
  assert.deepEqual([move(), move()], [64, 64], "a fetid pool holds it to half a tile");
});


test("a player on a boat deck keeps the sea under the boat active, as well as the deck", () => {
  const { ActiveRegionIndex } = require("../dist/game/ActiveRegionIndex");
  const { Location } = require("../dist/game/model/Location");
  const index = new ActiveRegionIndex(1);
  const player = { getLocation: () => new Location(10244, 9605, 1) };
  index.update([player], () => true, 1, Date.now(), () => new Location(3035, 2920, 0));
  assert.equal(index.isLocationActive(10244, 9605, 1), true, "the deck");
  assert.equal(index.isLocationActive(3035, 2920, 0), true, "the sea under the boat (storm clouds walk)");
});

// --- Facilities at sea: the anchor, the crystal extractor and the cargo hold's tiers.

/**
 * A player aboard their own boat of `type` with `facilityName` built on the first hotspot that
 * allows it, logging what the server sends them.
 */
function facilityAtSea(type, facilityName, setup = () => {}) {
  clearTasks();
  registerPlugin("Panel.Sailing"); // the built-spec resolver
  const player = sailor();
  const log = { anims: [], sounds: [], xp: [], locAnims: [], varbits: new Map(), faces: [] };
  const attributes = new Map();
  const sender = new Proxy({}, {
    get: (_t, key) => (...args) => {
      if (key === "sendSoundEffect") log.sounds.push(args[0]);
      if (key === "sendObjectAnimation") log.locAnims.push([args[0].getId(), args[1].getId()]);
      if (key === "sendVarbit") log.varbits.set(args[0], args[1]);
      if (key === "getVarbit") return log.varbits.get(args[0]) ?? 0;
      return sender;
    },
  });
  Object.assign(player, {
    performAnimation: (anim) => log.anims.push(anim.getId()),
    setPositionToFace: (location) => { log.faces.push([location.getX(), location.getY()]); return player; },
    getLocalPlayers: () => [],
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getPacketSender: () => sender,
    getSkillManager: () => ({ addExperiences: (skill, amount) => log.xp.push([skill.getName(), amount]) }),
  });
  Sailing.giveBoat(player, type, DOCK.id);
  const owned = player.getSailing().boats.at(-1);
  const named = (row) => facilities.facilityRequirements(row).name === facilityName;
  const hotspot = facilities.hotspotsOf(type).find((candidate) => candidate.allowed.some(named));
  facilities.setFacility(owned, hotspot.id, hotspot.allowed.find(named));
  setup(owned);
  Sailing.board(player, DOCK.id);
  const boat = Sailing.instanceAboard(player);
  const locAt = () => BoatManager.getSpec(boat).locs.find((loc) => loc.x === hotspot.x && loc.y === hotspot.y && loc.shape === 10);
  const click = (plugin, clickType = 1) => {
    const loc = locAt();
    const event = { player, objectId: loc.id, clickType, handled: false,
      location: { x: boat.deckBaseX + loc.x, y: boat.deckBaseY + loc.y, z: 0 } };
    // As PluginManager runs a named hook: the loc's name, then its option for the click.
    const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
    const definition = CacheDefinitions.getObject(loc.id);
    const action = plugin.objects[definition.name]?.[definition.actions[clickType - 1]];
    if (action && action(event) !== false) event.handled = true;
    return event.handled;
  };
  const tick = (count = 1) => { for (let i = 0; i < count; i++) TaskManager.process(); };
  const done = () => {
    Sailing.disembark(player, DOCK.id);
    clearTasks();
  };
  return { player, owned, boat, log, locAt, click, tick, done };
}

test("Drop stops the boat and holds it until Raise; the anchor's loc follows 4 and 3 ticks later (rsprox)", () => {
  const anchor = registerPlugin("Anchor.Sailing");
  const h = facilityAtSea("skiff", "Anchor");
  try {
    assert.equal(h.locAt().id, 59687, "built raised, with Drop");
    h.boat.moveMode = BoatMoveMode.Full;
    h.boat.velocity = 192;
    assert.equal(h.click(anchor), true);
    assert.equal(h.player.messages.at(-1), "You drop the anchor, bringing the boat to a stop.");
    assert.deepEqual(h.log.anims, [13310]);
    assert.deepEqual(h.log.locAnims.at(-1), [59687, 13311]);
    assert.equal(h.owned.anchorDown, true);
    assert.equal(h.boat.velocity, 0);
    h.tick(3);
    assert.equal(h.locAt().id, 59687);
    h.tick();
    assert.equal(h.locAt().id, 59688, "lowered, with Raise");

    // Full sail and backing up go nowhere while it's down.
    const x = h.boat.fineX;
    const y = h.boat.fineY;
    for (const mode of [BoatMoveMode.Full, BoatMoveMode.Reverse]) {
      h.boat.moveMode = mode;
      for (let i = 0; i < 5; i++) tickBoat(h.boat, openSea);
      assert.deepEqual([h.boat.fineX, h.boat.fineY], [x, y], `moveMode ${mode}`);
    }

    // Setting sail anchored: the reminder 10 ticks later, once a login.
    const reminder = "Trying to move the boat? Don't forget to weigh anchor!";
    h.boat.moveMode = BoatMoveMode.Full;
    anchor.events["sailing:sail-mode-changed"]({ player: h.player, boat: h.boat, mode: "full" });
    h.tick(9);
    assert.notEqual(h.player.messages.at(-1), reminder);
    h.tick();
    assert.equal(h.player.messages.at(-1), reminder);
    assert.equal(h.log.varbits.get(19119), 1, "sailing_boat_anchor_reminder");
    anchor.events["sailing:sail-mode-changed"]({ player: h.player, boat: h.boat, mode: "full" });
    h.tick(10);
    assert.equal(h.player.messages.filter((line) => line === reminder).length, 1);

    h.click(anchor);
    assert.equal(h.player.messages.at(-1), "You raise the anchor, allowing the boat to move.");
    assert.equal(h.log.anims.at(-1), 13318);
    assert.deepEqual(h.log.locAnims.at(-1), [59688, 13312]);
    assert.equal(h.owned.anchorDown, false);
    assert.equal(h.boat.speedLimits.has("anchor"), false);
    h.tick(2);
    assert.equal(h.locAt().id, 59688);
    h.tick();
    assert.equal(h.locAt().id, 59687);
    tickBoat(h.boat, openSea);
    assert.notDeepEqual([h.boat.fineX, h.boat.fineY], [x, y], "it sails again");
  } finally {
    h.done();
  }
});

test("an anchor clicked again before its loc changes is already in use; Drop and Raise turn the player to it (rsprox)", () => {
  const anchor = registerPlugin("Anchor.Sailing");
  const h = facilityAtSea("skiff", "Anchor");
  try {
    const tile = [h.boat.deckBaseX + h.locAt().x, h.boat.deckBaseY + h.locAt().y];
    h.click(anchor);
    assert.deepEqual(h.log.faces.at(-1), tile, "Drop turns the player to the anchor");
    h.tick();
    assert.equal(h.locAt().id, 59687, "still raised, with Drop");
    assert.equal(h.click(anchor), true);
    assert.notEqual(h.player.messages.at(-1), "That anchor is already in use!");
    h.tick();
    assert.equal(h.player.messages.at(-1), "That anchor is already in use!", "a tick later");
    assert.equal(h.owned.anchorDown, true, "still down");
    assert.equal(h.boat.speedLimits.get("anchor"), 0, "and holding the boat");
    assert.equal(h.player.messages.filter((line) => line.startsWith("You raise")).length, 0);
    h.tick(2);
    assert.equal(h.locAt().id, 59688);

    h.log.faces.length = 0;
    h.click(anchor);
    assert.equal(h.owned.anchorDown, false);
    assert.deepEqual(h.log.faces.at(-1), tile, "Raise turns the player to the anchor");
    h.click(anchor);
    h.tick();
    assert.equal(h.player.messages.at(-1), "That anchor is already in use!");
    assert.equal(h.owned.anchorDown, false, "the second click didn't drop it again");
    assert.equal(h.boat.speedLimits.has("anchor"), false);
    h.tick(2);
    assert.equal(h.locAt().id, 59687);
    h.click(anchor);
    assert.equal(h.player.messages.at(-1), "You drop the anchor, bringing the boat to a stop.", "usable again once it's up");
  } finally {
    h.done();
  }
});

test("a boat left at anchor comes back lowered and held; the sloop's anchor pulls with the large animations", () => {
  const anchor = registerPlugin("Anchor.Sailing");
  const h = facilityAtSea("sloop", "Anchor", (owned) => { owned.anchorDown = true; });
  try {
    assert.equal(h.locAt().id, 59690, "the 3x8 anchor, lowered");
    anchor.events["sailing:boarded"]({ player: h.player, boat: h.boat, owned: h.owned });
    assert.equal(h.boat.speedLimits.get("anchor"), 0);
    h.click(anchor);
    assert.deepEqual([h.log.anims.at(-1), h.log.locAnims.at(-1)], [13317, [59690, 13316]]);
    const saved = normalizeSailingState({ boats: [{ slot: 0, type: "sloop", anchorDown: true, crystalExtractorOn: true, crystalMote: true }] }).boats[0];
    assert.deepEqual([saved.anchorDown, saved.crystalExtractorOn, saved.crystalMote], [true, true, true], "saved with the boat");
  } finally {
    h.done();
  }
});

test("the crystal extractor: Activate, a mote 105 ticks later, Harvest for XP (rsprox, Wiki)", () => {
  const extractor = registerPlugin("CrystalExtractor.Sailing");
  const h = facilityAtSea("sloop", "Crystal extractor");
  try {
    assert.equal(h.locAt().id, 59703, "built switched off, with Activate");
    assert.equal(h.click(extractor), true);
    h.tick();
    assert.deepEqual(h.log.anims, [13176], "the activate animation a tick after the click");
    h.tick();
    assert.equal(h.owned.crystalExtractorOn, undefined);
    h.tick();
    assert.equal(h.player.messages.at(-1), "The crystal extractor is now enabled.");
    assert.ok(h.log.sounds.includes(10899));
    assert.equal(h.locAt().id, 59702, "switched on, with Harvest and Deactivate");
    assert.deepEqual(h.log.locAnims.at(-1), [59702, 13175]);

    // Harvesting too soon.
    h.click(extractor);
    h.tick();
    assert.equal(h.player.messages.at(-1), "There are no motes in the crystal extractor.");
    assert.deepEqual(h.log.anims, [13176], "no collect animation without a mote");

    h.tick(103);
    assert.equal(h.owned.crystalMote, undefined);
    h.tick();
    assert.equal(h.player.messages.at(-1), "<col=00e6e6>Your crystal extractor has harvested a crystal mote!");
    assert.equal(h.owned.crystalMote, true);
    assert.deepEqual(h.log.locAnims.at(-1), [59702, 13177]);
    h.tick(200);
    assert.equal(h.player.messages.filter((line) => line.includes("harvested a crystal mote")).length, 1, "it holds one");

    withRandom(0, () => {
      h.click(extractor);
      assert.notEqual(h.log.anims.at(-1), 13178, "not on the click's tick");
      const faced = h.log.faces.length;
      h.tick();
      assert.equal(h.log.anims.at(-1), 13178, "the collect animation a tick later");
      assert.equal(h.log.faces.length, faced + 1, "turning to the extractor with it");
      h.tick(2);
      assert.deepEqual(h.log.xp, []);
      h.tick();
    });
    assert.deepEqual(h.log.xp, [["Sailing", 250]]);
    assert.ok(h.log.sounds.includes(1298));
    assert.equal(h.owned.crystalMote, false);
    assert.equal(h.player.getInventory().getAmount(23962), 0, "no crystal shard before Song of the Elves");
    h.tick(105);
    assert.equal(h.owned.crystalMote, true, "the next mote, 105 ticks after the harvest");

    h.click(extractor, 2);
    h.tick();
    assert.equal(h.player.messages.at(-1), "The crystal extractor is now disabled.");
    assert.equal(h.locAt().id, 59703);
    assert.equal(h.owned.crystalExtractorOn, false);
  } finally {
    h.done();
  }
});

/** An NPC as a plugin's spawnNpc makes it, recording the headbars shown over it. */
function deckNpc(definition) {
  const { NPC } = require("../dist/game/entity/impl/npc/NPC");
  const npc = NPC.create(definition.id, new Location(definition.x, definition.y, definition.z));
  Object.assign(npc, { definition, bars: [] });
  npc.showHeadbar = (id, options) => { npc.bars.push([id, options.fill]); return npc; };
  return npc;
}

test("the crystal extractor's progress bar: an NPC on it with headbar 82 filling every 5 ticks, gone with the mote (rsprox)", () => {
  const spawned = [];
  const removed = [];
  const extractor = registerPlugin("CrystalExtractor.Sailing", {
    spawnNpc: (definition) => {
      const npc = deckNpc(definition);
      spawned.push(npc);
      return npc;
    },
    removeNpc: (npc) => removed.push(npc),
  });
  const { MOTE_TICKS } = require("../plugins/skills/sailing/CrystalExtractor.Sailing");
  const h = facilityAtSea("sloop", "Crystal extractor");
  try {
    const tile = [h.boat.deckBaseX + h.locAt().x, h.boat.deckBaseY + h.locAt().y];
    h.click(extractor);
    h.tick(2);
    assert.equal(spawned.length, 0, "no bar before it's enabled");
    h.tick();
    assert.equal(h.player.messages.at(-1), "The crystal extractor is now enabled.");
    assert.equal(spawned.length, 1, "the bar comes with the enable line");
    const [bar] = spawned;
    assert.equal(bar.definition.id, 15111, "crystal_extractor_headbar");
    assert.deepEqual([bar.definition.x, bar.definition.y, bar.definition.z], [...tile, 0], "on the extractor, on the deck's level");
    assert.deepEqual(bar.bars, [[82, 0]]);
    assert.ok(BoatManager.getDeck(h.boat).getNpcs().includes(bar), "on the boat's deck");
    h.tick(4);
    assert.equal(bar.bars.length, 1);
    h.tick();
    assert.equal(bar.bars.length, 2, "sent again 5 ticks in");
    h.tick(MOTE_TICKS - 6);
    // As live: 0 at the start and 5 ticks in, then 2 more every 5 ticks, 38 five ticks before the mote.
    const fills = bar.bars.map(([, fill]) => fill);
    assert.deepEqual(fills, [0, 0, ...Array.from({ length: 19 }, (_, i) => 2 * (i + 1))]);
    assert.deepEqual(removed, [], "still charging");
    h.tick();
    assert.equal(h.owned.crystalMote, true);
    assert.deepEqual(removed, [bar], "gone with the mote");
    assert.equal(BoatManager.getDeck(h.boat).getNpcs().includes(bar), false, "and off the deck");
    h.tick(20);
    assert.equal(spawned.length, 1, "no bar while it holds a mote");

    // Harvested: a new bar with the next charge.
    h.click(extractor);
    h.tick(4);
    assert.equal(h.owned.crystalMote, false);
    assert.equal(spawned.length, 2);
    assert.deepEqual(spawned[1].bars, [[82, 0]]);

    // Ours: switched off, the bar goes with the charge.
    h.click(extractor, 2);
    h.tick();
    assert.equal(h.owned.crystalExtractorOn, false);
    assert.deepEqual(removed, [bar, spawned[1]]);
    h.tick(MOTE_TICKS);
    assert.equal(spawned[1].bars.length, 1, "no more fills once it's off");
    assert.equal(spawned.length, 2);
  } finally {
    h.done();
  }
});

test("the crystal extractor's bar goes when its owner leaves the boat", () => {
  const removed = [];
  const extractor = registerPlugin("CrystalExtractor.Sailing", {
    spawnNpc: deckNpc,
    removeNpc: (npc) => removed.push(npc),
  });
  const h = facilityAtSea("sloop", "Crystal extractor", (owned) => { owned.crystalExtractorOn = true; });
  try {
    extractor.events["sailing:boarded"]({ player: h.player, boat: h.boat, owned: h.owned });
    assert.equal(removed.length, 0);
    extractor.events["sailing:left"]({ player: h.player, boat: h.boat, reason: "disembark" });
    assert.equal(removed.length, 1);
  } finally {
    h.done();
  }
});

test("a harvested crystal mote charges a wind catcher that's on, and Song of the Elves adds a shard 1 in 6", () => {
  const extractor = registerPlugin("CrystalExtractor.Sailing");
  const catcherName = (row) => facilities.facilityRequirements(row).name === "Wind catcher";
  const h = facilityAtSea("sloop", "Crystal extractor", (owned) => {
    owned.crystalExtractorOn = true;
    owned.crystalMote = true;
    owned.windCatcherOn = true;
    const hotspot = facilities.hotspotsOf("sloop").find((candidate) => candidate.allowed.some(catcherName)
      && facilities.facilityAt(owned, candidate.id) === undefined);
    facilities.setFacility(owned, hotspot.id, hotspot.allowed.find(catcherName));
  });
  try {
    const emit = extractor.emitted.push.bind(extractor.emitted);
    extractor.emitted.push = (entry) => {
      if (entry[0] === "quest:is-complete" && entry[1].key === "song_of_the_elves") entry[1].complete = true;
      return emit(entry);
    };
    assert.equal(h.locAt().id, 59702, "left switched on");
    withRandom(0.1, () => { h.click(extractor); h.tick(4); });
    assert.equal(h.owned.windMotes, 1);
    assert.ok(h.log.sounds.includes(10895));
    assert.equal(h.player.getInventory().getAmount(23962), 1, "a crystal shard");
    h.owned.crystalMote = true;
    withRandom(0.2, () => { h.click(extractor); h.tick(4); });
    assert.equal(h.owned.windMotes, 2);
    assert.equal(h.player.getInventory().getAmount(23962), 1, "1 in 6: none at 0.2");
  } finally {
    h.done();
  }
});

test("a harvested crystal shard with a full inventory drops to the ground instead of vanishing", (t) => {
  const { ItemOnGroundManager } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");
  const dropped = [];
  t.mock.method(ItemOnGroundManager, "registers", (_player, item) => { dropped.push(item); });
  const extractor = registerPlugin("CrystalExtractor.Sailing");
  const h = facilityAtSea("sloop", "Crystal extractor", (owned) => {
    owned.crystalExtractorOn = true;
    owned.crystalMote = true;
  });
  try {
    const emit = extractor.emitted.push.bind(extractor.emitted);
    extractor.emitted.push = (entry) => {
      if (entry[0] === "quest:is-complete" && entry[1].key === "song_of_the_elves") entry[1].complete = true;
      return emit(entry);
    };
    for (let slot = 0; slot < 28; slot++) h.player.getInventory().add(new Item(1351, 1), false);
    assert.equal(h.player.getInventory().getFreeSlots(), 0, "a full bag, with no shard stack");
    withRandom(0.1, () => { h.click(extractor); h.tick(4); });
    assert.equal(h.player.getInventory().getAmount(23962), 0, "not in the inventory");
    assert.deepEqual(dropped.map((item) => [item.getId(), item.getAmount()]), [[23962, 1]], "the shard dropped");
  } finally {
    h.done();
  }
});

test("a cargo hold's capacity is its tier's for the boat's size (cache, as live shows it)", () => {
  // Live: the raft's basic hold 20; the skiff's basic, oak and teak 30, 45, 60; the sloop's
  // mahogany, camphor, ironwood and rosewood 120, 160, 210, 240.
  const shown = {
    raft: { "Cargo hold": 20 },
    skiff: { "Cargo hold": 30, "Oak cargo hold": 45, "Teak cargo hold": 60 },
    sloop: { "Cargo hold": 40, "Mahogany cargo hold": 120, "Camphor cargo hold": 160, "Ironwood cargo hold": 210, "Rosewood cargo hold": 240 },
  };
  const holdOn = (type) => facilities.hotspotsOf(type).find((candidate) => candidate.allowed
    .some((row) => facilities.facilityRequirements(row).name === "Cargo hold"));
  const rowNamed = (hotspot, name) => hotspot.allowed.find((row) => facilities.facilityRequirements(row).name === name);
  for (const [type, holds] of Object.entries(shown)) {
    const hotspot = holdOn(type);
    for (const [name, capacity] of Object.entries(holds)) {
      const boat = { type, slot: 0, facilities: [], cargo: [] };
      facilities.setFacility(boat, hotspot.id, rowNamed(hotspot, name));
      assert.equal(cargo.capacityOf(boat), capacity, `${type} ${name}`);
    }
  }
  const sloop = { type: "sloop", slot: 0, facilities: [], cargo: [] };
  assert.equal(cargo.capacityOf(sloop), 40, "a new sloop's basic hold");
  facilities.setFacility(sloop, holdOn("sloop").id, rowNamed(holdOn("sloop"), "Rosewood cargo hold"));
  assert.equal(cargo.store(sloop, 31964, 100), 100, "a rosewood hold takes 100 repair kits, a slot each");
  facilities.setFacility(sloop, holdOn("sloop").id, undefined);
  assert.equal(cargo.capacityOf(sloop), 0, "no hold, no space");
});

test("a boat's range is an ordinary Range on the deck, so cooking finds it and keeps finding it", () => {
  const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
  const { COOKABLE_OBJECT_NAMES } = require("../plugins/skills/cooking/Cookers.Cooking");
  const h = facilityAtSea("skiff", "Range");
  try {
    const range = BoatManager.getDeck(h.boat).getObjects().find((object) => object.getId() === 59682);
    assert.ok(range, "the range is a deck object");
    const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
    assert.equal(CacheDefinitions.getObject(59682).name, "Range");
    assert.equal(CacheDefinitions.getObject(59682).actions[0], "Cook");
    assert.ok(COOKABLE_OBJECT_NAMES.has("Range"), "Cookers.Cooking cooks on any loc named Range");
    assert.equal(MapObjects.get(59682, range.getLocation(), range.getPrivateArea()), range,
      "each cooking step looks the range up again, on the deck");
  } finally {
    h.done();
  }
});

/** Aboard a skiff in the shipyard with a hotspot's Modify and the customisation's Build to hand. */
function shipyardModify() {
  const h = shipyardHarness();
  const built = registerPlugin("ShipyardFacilities.Sailing");
  h.player.performAnimation = () => {};
  // Every material to hand; what a build uses up is noted.
  const used = [];
  h.player.getInventory = () => ({ getAmount: () => 1000, delete: (item, count) => used.push([item, count]) });
  const boat = h.boat();
  const shown = [...Array(1000).keys()].map((i) => BoatManager.getBoat(3000 + i)).find((candidate) => candidate?.ownerPlayerId === h.player.getIndex());
  h.shipyard.objects.Gangplank.Board({ player: h.player, location: { x: 2087, y: 2723, z: 0 } });
  const tileOf = (hotspot) => ({ x: shown.deckBaseX + hotspot.x, y: shown.deckBaseY + hotspot.y, z: 0 });
  const modify = (hotspot) => {
    const event = { player: h.player, location: tileOf(hotspot), clickType: 5, handled: false,
      definition: { getInteractions: () => [null, null, null, null, "Modify"] } };
    built.objectHandlers.forEach((handler) => handler(event));
    return built.prompt;
  };
  const remove = (hotspot) => {
    modify(hotspot).pairs[1](h.player);
    built.prompt.pairs[1](h.player);
  };
  const replace = (hotspot, row) => {
    modify(hotspot).pairs[3](h.player);
    h.levels.set(h.Skill.SAILING, 99);
    h.levels.set(h.Skill.CONSTRUCTION, 99);
    const zigzag = (row << 1) ^ (row >> 31);
    const bytes = [];
    let v = zigzag >>> 0;
    while (v > 0x7f) { bytes.push((v & 0x7f) | 0x80); v >>>= 7; }
    bytes.push(v, 0);
    const event = { player: h.player, groupId: 939, childId: 17, scriptTrigger: true, argsData: Buffer.from(bytes), handled: false };
    const sent = h.scripts.length;
    for (const handler of [...h.shipyard.interfaceClicks, ...built.interfaceClicks]) handler(event);
    return h.scripts.slice(sent);
  };
  const hotspotWith = (name) => facilities.hotspotsOf("skiff").find((candidate) => candidate.allowed
    .some((row) => facilities.facilityRequirements(row).name === name));
  const rowNamed = (hotspot, name) => hotspot.allowed.find((row) => facilities.facilityRequirements(row).name === name);
  return { ...h, boat, used, remove, replace, hotspotWith, rowNamed };
}

test("a smaller hold or none can't hide cargo: replacing or removing it asks for the hold to be emptied first", () => {
  const h = shipyardModify();
  const hotspot = h.hotspotWith("Cargo hold");
  const teak = h.rowNamed(hotspot, "Teak cargo hold");
  const basic = h.rowNamed(hotspot, "Cargo hold");
  facilities.setFacility(h.boat, hotspot.id, teak);
  assert.equal(cargo.store(h.boat, 31964, 50), 50, "a teak hold takes 50 repair kits");

  // The client can't know the hold's cargo, so this refusal comes after Build's spinner: 939 is redrawn.
  assert.deepEqual(h.replace(hotspot, basic), [8809]);
  assert.equal(h.player.messages.at(-1), "You'll need to empty your cargo hold first.");
  assert.equal(facilities.facilityAt(h.boat, hotspot.id), teak, "the teak hold stays");
  assert.deepEqual(h.used, [], "nothing used up");
  h.remove(hotspot);
  assert.equal(h.player.messages.at(-1), "You'll need to empty your cargo hold first.");
  assert.equal(facilities.facilityAt(h.boat, hotspot.id), teak, "and isn't removed");
  assert.equal(cargo.countIn(h.boat, 31964), 50);

  // 30 kits left, 20 of them in slots past a basic hold's 30: they move into its free slots.
  for (let slot = 0; slot < 20; slot++) h.boat.cargo[slot] = null;
  assert.deepEqual(h.replace(hotspot, basic), [], "a build closes 939 instead");
  assert.equal(facilities.facilityAt(h.boat, hotspot.id), basic);
  assert.equal(cargo.capacityOf(h.boat), 30);
  assert.equal(h.boat.cargo.slice(0, 30).filter(Boolean).length, 30, "all 30 kits in the basic hold's slots");
  assert.equal(h.boat.cargo.slice(30).filter(Boolean).length, 0);

  h.remove(hotspot);
  assert.equal(facilities.facilityAt(h.boat, hotspot.id), basic, "a hold with cargo isn't removed");
  h.boat.cargo = [];
  h.remove(hotspot);
  assert.equal(facilities.facilityAt(h.boat, hotspot.id), undefined, "an empty one is");
});

test("a removed or replaced anchor takes its dropped state with it, and a boat without one isn't held", () => {
  const h = shipyardModify();
  const hotspot = h.hotspotWith("Anchor");
  facilities.setFacility(h.boat, hotspot.id, h.rowNamed(hotspot, "Anchor"));
  h.boat.anchorDown = true;
  h.remove(hotspot);
  assert.equal(facilities.facilityAt(h.boat, hotspot.id), undefined);
  assert.equal(h.boat.anchorDown, undefined, "the dropped anchor went with it");

  const extractorSpot = facilities.hotspotsOf("sloop").find((candidate) => candidate.allowed
    .some((row) => facilities.facilityRequirements(row).name === "Crystal extractor"));
  const sloop = { type: "sloop", slot: 1, facilities: [], cargo: [], crystalExtractorOn: true, crystalMote: true };
  facilities.setFacility(sloop, extractorSpot.id, extractorSpot.allowed.find((row) => facilities.facilityRequirements(row).name === "Crystal extractor"));
  facilities.setFacility(sloop, extractorSpot.id, undefined);
  assert.deepEqual([sloop.crystalExtractorOn, sloop.crystalMote], [undefined, undefined], "and an extractor's");

  // A save from before: the anchor's gone but anchorDown stayed. Boarding lets the boat move.
  const anchor = registerPlugin("Anchor.Sailing");
  const sea = facilityAtSea("skiff", "Range", (owned) => { owned.anchorDown = true; });
  try {
    sea.boat.speedLimits.set("anchor", 0);
    anchor.events["sailing:boarded"]({ player: sea.player, boat: sea.boat, owned: sea.owned });
    assert.equal(sea.boat.speedLimits.has("anchor"), false, "not held without an anchor");
    assert.equal(sea.owned.anchorDown, undefined);
  } finally {
    sea.done();
  }
});

test("before Pandemonium a shipwright refuses Buy-boat, Customise-boat and Recover-boat, and Talk-to plays his pre-quest variant", (t) => {
  pandemonium.complete = false;
  t.after(() => { pandemonium.complete = true; });
  const shipwright = registerPlugin("Shipwright.Sailing");
  const shipyard = registerPlugin("Shipyard.Sailing");
  const player = sailor();
  const npc = { getId: () => 15363, getCurrentDefinition: () => ({ getName: () => "Shipwright Sam" }) };
  const definition = { getName: () => "Shipwright Sam" };
  for (const [hooks, option] of [[shipwright, "Buy-boat"], [shipwright, "Recover-boat"], [shipyard, "Customise-boat"]]) {
    hooks.emitted.length = 0;
    assert.equal(hooks.npcs["Shipwright Sam"][option]({ player, npc, definition }), true, option);
    const starts = hooks.emitted.filter(([name]) => name === "npc-dialogue:start");
    assert.equal(starts.length, 1, `${option} plays the refusal`);
    assert.deepEqual(starts[0][1].variant, { page: "Shipwright Sam", variant: "before-completing-pandemonium-buy-boat-customise-boat-or-recover-boat" });
    assert.notEqual(player.getInterfaceId?.(), 934, `${option} opens no boat selection`);
  }
  const talk = (name) => {
    shipwright.emitted.length = 0;
    const handled = shipwright.npcs[name]["Talk-to"]({ player, npc, definition: { getName: () => name } });
    return [handled, shipwright.emitted.filter(([event]) => event === "npc-dialogue:start").map(([, start]) => start.variant.variant)];
  };
  assert.deepEqual(talk("Shipwright Sam"), [true, ["before-completing-pandemonium"]]);
  assert.deepEqual(talk("Junior Jim"), [false, []], "Junior Jim stays Pandemonium's");
  pandemonium.complete = true;
  assert.deepEqual(talk("Shipwright Sam"), [false, []], "after the quest, the standard dialogue");
});

// Reclaim uses unlocks, not a prior deposit: these go through the real hold click handler.
function unlockCargoTools(h) {
  for (const [id, stage] of [[18314,50],[18282,40],[18317,20],[1895,40]]) h.sent.varbits.set(id,stage);
}
for (const [slot, ids] of [[0,[31986]],[1,[31803]],[2,[31805]],[3,[31807]],[4,[7534,7535]]]) {
 test(`lost cargo tool slot ${slot} can be reclaimed once without a prior deposit`, () => {
  const h=holdHarness();try {
   unlockCargoTools(h);h.open();assert.deepEqual(h.player.getSailing().tools,[]);
   h.click(943,18,1,slot);
   for(const id of ids)assert.equal(h.player.getInventory().getAmount(id),1);
   h.click(943,18,1,slot);
   for(const id of ids)assert.equal(h.player.getInventory().getAmount(id),1,'no inventory duplicate');
   assert.deepEqual(h.player.getSailing().tools,[],'reclaim must not splice another stored slot');
  } finally {h.done();}
 });
}
for(const [slot, id, stage] of [[1,18314,50],[2,18314,50],[2,18282,40],[3,18314,50],[3,18317,20],[4,18314,50],[4,1895,40]]) {
 test(`cargo reclaim slot ${slot} refuses below varbit ${id} threshold ${stage}`,()=>{
  const h=holdHarness();try{
   unlockCargoTools(h);h.sent.varbits.set(id,stage-1);h.open();h.click(943,18,1,slot);
   assert.equal(h.player.getInventory().getValidItems().length,0);
   h.sent.varbits.set(id,stage);h.click(943,18,1,slot);
   assert.ok(h.player.getInventory().getValidItems().length>0,'threshold itself unlocks reclaim');
  }finally{h.done();}
 });
}
for(const [slot, existing, output] of [[0,31985,31986],[0,31986,31986],[1,31803,31803],[2,31805,31805],[3,31807,31807]]) {
 test(`cargo reclaim slot ${slot} refuses an existing bank item ${existing}`,()=>{
  const h=holdHarness();try{
   unlockCargoTools(h);h.player.getBanks=()=>[{getItems:()=>[new Item(existing,1)]}];h.open();h.click(943,18,1,slot);
   assert.equal(h.player.getInventory().getAmount(output),0);
   h.player.getBanks=()=>[{getItems:()=>[new Item(existing,0)]}];h.click(943,18,1,slot);
   assert.equal(h.player.getInventory().getAmount(output),1,'an empty/placeholder entry does not own a tool');
  }finally{h.done();}
 });
}
test('diving reclaim supplies only the missing part and respects equipped gear',()=>{
 const h=holdHarness();try{
  unlockCargoTools(h);h.player.getBanks=()=>[{getItems:()=>[new Item(7534,1)]}];h.open();h.click(943,18,1,4);
  assert.equal(h.player.getInventory().getAmount(7534),0);assert.equal(h.player.getInventory().getAmount(7535),1);
  h.player.getInventory().delete(7535,1);h.player.getBanks=()=>[];
  const get=h.player.getEquipment;h.player.getEquipment=()=>({contains:id=>id===7535});
  try{h.click(943,18,1,4);assert.equal(h.player.getInventory().getAmount(7534),1);assert.equal(h.player.getInventory().getAmount(7535),0);}
  finally{if(get)h.player.getEquipment=get;else delete h.player.getEquipment;}
 }finally{h.done();}
});
test('lost-tool reclaim with a full inventory changes neither cargo nor stored tools',()=>{
 const h=holdHarness();try{
  unlockCargoTools(h);h.player.getSailing().tools=[2];h.open();
  while(h.player.getInventory().getFreeSlots()>0)h.give(31964);
  const before=JSON.stringify(h.player.getSailing());h.click(943,18,1,1);
  assert.equal(JSON.stringify(h.player.getSailing()),before);assert.equal(h.player.getInventory().getAmount(31803),0);
  h.player.getInventory().delete(31964,1);h.click(943,18,1,1);
  assert.equal(h.player.getInventory().getAmount(31803),1);assert.deepEqual(h.player.getSailing().tools,[2]);
 }finally{h.done();}
});
