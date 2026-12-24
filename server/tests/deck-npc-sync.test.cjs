// Run after `yarn build`: node --test tests/deck-npc-sync.test.cjs
// An NPC on a boat's deck reaches a client only once that client has the boat (#6599: Gurtob and
// Ros stood ashore at the chompy hunting grounds south of Castle Wars, the boat out of view).
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const { before, test } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
before(() => CachePipeline.initialize());

const { World } = require("../dist/game/World");
const { Location } = require("../dist/game/model/Location");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { BoatManager } = require("../dist/game/content/sailing/BoatManager");
const { BOAT_VIEW_DISTANCE, WorldEntitySync } = require("../dist/game/content/sailing/WorldEntitySync");
const StaticShips = require("../plugins/skills/sailing/StaticShips.Sailing");

StaticShips.attach({ core: PluginManager.getCoreApi() });

const GURTOB = 15098;
const ROS = 15102;
const NPC_INFO = 21;
const WORLDENTITY_INFO = 143;
/** The chompy hunting grounds' player tile, north of Gurtob's moorings at Backwater. */
const VIEWER = new Location(2440, 3062, 0);

/** Gurtob's boat (bt_gurtob) with Gurtob and Ros aboard, its centre `distance` tiles south of the viewer. */
function gurtobsBoat(distance) {
  const ship = StaticShips.spawn("bt_gurtob", {
    fineX: VIEWER.getX() * 128 + 64, fineY: (VIEWER.getY() - distance) * 128 + 64, angle: 1536,
  });
  const npcs = [StaticShips.addDeckNpc(ship, GURTOB, 3, 3, undefined, { shared: true }),
    StaticShips.addDeckNpc(ship, ROS, 3, 2, undefined, { shared: true })];
  for (const npc of npcs) assert.equal(BoatManager.getBoatAboard(npc), ship.boat, "on the deck");
  return { ship, npcs };
}

function viewingPlayer(localNpcs, { sees = 64 } = {}) {
  const player = {
    getIndex: () => 1, getLocation: () => VIEWER,
    getArea: () => null, getPrivateArea: () => null, getAttribute: () => undefined,
    getLocalNpcs: () => localNpcs, getLocalPlayers: () => [],
    getAudioSettings: () => ({ 18: 1 }), getForceMovement: () => null,
    getNpcViewDistance: () => sees,
    getSession: () => player.session,
  };
  return player;
}

/** A real session for a viewer ashore at VIEWER who sees NPCs 64 tiles away (a world setting). */
function viewer(localNpcs, player = viewingPlayer(localNpcs)) {
  const session = new PlayerSession({ isOpen: true });
  session.setPlayer(player);
  player.session = session;
  const baseX = (VIEWER.getX() - 48) & ~7, baseY = (VIEWER.getY() - 48) & ~7;
  Object.assign(session, {
    hasReplayedScene: true, replayedSceneBaseX: baseX, replayedSceneBaseY: baseY, replayedSceneLevel: 0,
    lastGroundItemRegion: ((VIEWER.getX() >> 6) << 8) | (VIEWER.getY() >> 6), lastGroundItemLevel: 0,
    lastMusicArea: require("../dist/game/Music").Music.tracksAt(VIEWER.getX(), VIEWER.getY(), 0), lastMusicMode: 1,
  });
  const packets = [];
  session.sendClientPacket = (packet) => { packets.push(packet); return true; };
  let tick = 0;
  return {
    /** One tick's flush: the opcodes sent, in order, and the NPC indices the client now has. */
    flush() {
      packets.length = 0;
      session.playerSyncState = undefined; // Keep player appearance out of it.
      session.flush(++tick);
      return { opcodes: packets.map((packet) => packet[0]), npcs: [...session.npcSyncState.indices] };
    },
    player,
  };
}

test("deck NPCs past the boat view distance aren't sent, however far the viewer sees NPCs", () => {
  const { ship, npcs } = gurtobsBoat(BOAT_VIEW_DISTANCE + 8);
  try {
    const client = viewer(npcs.slice());
    for (let i = 0; i < 2; i++) {
      const { opcodes, npcs: sent } = client.flush();
      assert.ok(!opcodes.includes(WORLDENTITY_INFO), "the boat is out of the viewer's boat range");
      assert.ok(opcodes.includes(NPC_INFO));
      assert.deepEqual(sent, [], "Gurtob and Ros wait for their boat instead of standing ashore");
    }
  } finally {
    StaticShips.dispose(ship);
  }
});

test("deck NPCs are sent with their boat, after it, and leave when the boat does", () => {
  const { ship, npcs } = gurtobsBoat(10);
  try {
    const local = npcs.slice();
    const client = viewer(local);
    const first = client.flush();
    assert.ok(first.opcodes.indexOf(WORLDENTITY_INFO) >= 0, "the boat is spawned");
    assert.ok(first.opcodes.indexOf(WORLDENTITY_INFO) < first.opcodes.indexOf(NPC_INFO), "boat before its crew");
    assert.deepEqual(first.npcs.sort(), npcs.map((npc) => npc.getIndex()).sort(), "the crew come with it");

    // The boat sails out of boat range while the crew are still in NPC view.
    ship.boat.fineY -= (BOAT_VIEW_DISTANCE + 8) * 128;
    const gone = client.flush();
    assert.ok(gone.opcodes.indexOf(WORLDENTITY_INFO) < gone.opcodes.indexOf(NPC_INFO));
    assert.deepEqual(gone.npcs, [], "the crew are removed in the tick the boat is");
  } finally {
    StaticShips.dispose(ship);
  }
});

test("a new session on the same player (control taken over) is sent the boat again before its crew", () => {
  const { ship, npcs } = gurtobsBoat(10);
  try {
    const first = viewer(npcs.slice());
    assert.ok(first.flush().opcodes.includes(WORLDENTITY_INFO));
    const second = viewer(npcs.slice(), first.player);
    const { opcodes, npcs: sent } = second.flush();
    assert.ok(opcodes.includes(142), "the new client is sent the deck scene (REBUILD_WORLDENTITY)");
    assert.ok(opcodes.indexOf(WORLDENTITY_INFO) >= 0 && opcodes.indexOf(WORLDENTITY_INFO) < opcodes.indexOf(NPC_INFO));
    assert.deepEqual(sent.sort(), npcs.map((npc) => npc.getIndex()).sort());
  } finally {
    StaticShips.dispose(ship);
  }
});

test("a frame tap that joins mid-stream gets deck NPCs only on the boats its own stream has", () => {
  // Six boats in view: the connection has them all, but the tap's stream starts from none and is sent at most 4 new boats a tick.
  const ships = [-12, -8, -4, 4, 8, 12].map((dx) => StaticShips.spawn("bt_gurtob", {
    fineX: (VIEWER.getX() + dx) * 128 + 64, fineY: (VIEWER.getY() - 10) * 128 + 64, angle: 1536,
  }));
  try {
    const crew = ships.map((ship) => StaticShips.addDeckNpc(ship, GURTOB, 3, 3, undefined, { shared: true }));
    const client = viewer(crew.slice());
    client.flush();
    client.flush();
    const session = client.player.session;
    assert.equal(session.npcSyncState.indices.length, 6, "the connection has all six boats' crew");
    session.restartTapStream(); // A tap joined: its stream starts at the next flush, from login.
    client.flush();
    const tapBoats = new Set(crew.filter((npc) => WorldEntitySync.showsActor(session.tapStream.viewer, npc))
      .map((npc) => BoatManager.getBoatAboard(npc).entityIndex));
    assert.equal(tapBoats.size, 4, "the tap's stream has only four of the boats so far");
    for (const index of session.tapStream.npcSync.indices) {
      const npc = crew.find((candidate) => candidate.getIndex() === index);
      assert.ok(tapBoats.has(BoatManager.getBoatAboard(npc).entityIndex), `NPC ${index} is sent to the tap before its boat`);
    }
    assert.equal(session.tapStream.npcSync.indices.length, 4, "the crew of the boats it has are sent");
  } finally {
    for (const ship of ships) StaticShips.dispose(ship);
  }
});

/**
 * A viewer who sees NPCs from the usual fifteen tiles: each `tick` takes them into view as the world does, `nearby`
 * being those its search by distance finds, and sends them.
 */
function ordinaryViewer() {
  const local = [];
  const client = viewer(local, viewingPlayer(local, { sees: 15 }));
  return {
    local,
    tick(nearby = []) {
      World.updateLocalNpcs(client.player, nearby);
      return client.flush();
    },
  };
}
const indices = (npcs) => npcs.map((npc) => npc.getIndex()).sort();

test("the NPCs aboard come with their boat from as far as it is seen, stay with it and go with it", () => {
  // rsprox 907, 936, 944, 948, 966, 1004, 3467 and 3863: on the tick of the world entity's own add.
  const { ship, npcs } = gurtobsBoat(BOAT_VIEW_DISTANCE + 1);
  const ashore = PluginManager.spawnNpc({ id: GURTOB, x: VIEWER.getX(), y: VIEWER.getY() - 16, z: 0 });
  try {
    const client = ordinaryViewer();
    const far = client.tick();
    assert.deepEqual([far.opcodes.includes(WORLDENTITY_INFO), far.npcs, client.local], [false, [], []]);
    ship.boat.fineY += 128;
    // Within fifteen tiles the search by distance finds them too: they are taken into view once.
    const near = client.tick([ashore, ...npcs]);
    assert.ok(near.opcodes.includes(WORLDENTITY_INFO));
    assert.deepEqual(near.npcs.sort(), indices(npcs), "both, and not the one ashore sixteen tiles off");
    assert.deepEqual(indices(client.local), indices(npcs));
    assert.deepEqual(client.tick().npcs.sort(), indices(npcs), "they stay");
    // One who comes aboard later is seen at once, and one hidden is not.
    const late = StaticShips.addDeckNpc(ship, ROS, 2, 2, undefined, { shared: true });
    assert.deepEqual(client.tick().npcs.sort(), indices([...npcs, late]));
    late.setVisible(false);
    assert.deepEqual(client.tick().npcs.sort(), indices(npcs));
    ship.boat.fineY -= 128;
    const gone = client.tick();
    assert.ok(gone.opcodes.includes(WORLDENTITY_INFO));
    assert.deepEqual([gone.npcs, client.local], [[], []]);
  } finally {
    PluginManager.removeNpc(ashore);
    StaticShips.dispose(ship);
  }
});

test("a boat crowded out of view takes its NPCs along, however near they are", () => {
  // A client has eight boats at most, the nearest first.
  const { ship, npcs } = gurtobsBoat(10);
  const others = [];
  try {
    const client = ordinaryViewer();
    assert.deepEqual(client.tick().npcs.sort(), indices(npcs));
    for (let dx = -4; dx < 4; dx++) {
      others.push(StaticShips.spawn("bt_gurtob", {
        fineX: (VIEWER.getX() + dx) * 128 + 64, fineY: (VIEWER.getY() - 5) * 128 + 64, angle: 1536,
      }));
    }
    const crowded = client.tick();
    assert.deepEqual([crowded.npcs, client.local], [[], []]);
    StaticShips.dispose(others.pop());
    client.tick();
    assert.deepEqual(client.tick().npcs.sort(), indices(npcs));
  } finally {
    for (const other of others) StaticShips.dispose(other);
    StaticShips.dispose(ship);
  }
});

test("a player's private NPCs on a ship stay theirs", () => {
  const { ship, npcs } = gurtobsBoat(25);
  try {
    const client = ordinaryViewer();
    const own = StaticShips.addDeckNpc(ship, ROS, 2, 2, { getIndex: () => 2 });
    assert.equal(own.isOwnerOnly(), true);
    assert.deepEqual(client.tick().npcs.sort(), indices(npcs));
  } finally {
    StaticShips.dispose(ship);
  }
});
