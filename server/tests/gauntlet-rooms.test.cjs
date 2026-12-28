// Run after `yarn build`: node --test tests/gauntlet-rooms.test.cjs
// What a lit Gauntlet room holds, against live (rsprox 3276, 3285 and 1158: 214 rooms of 13 mazes, all of one of these
// kinds): three of one resource without monsters, three weak or two strong monsters with up to two nodes, or five nodes
// with up to two rats; a demi-boss with up to two nodes. Nodes stand on five fixed 2x2 pads per room template.
// A real logged-in Player lights every room of a real run; nodes and monsters are read from the maze itself.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("gauntlet-rooms");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const GauntletMap = require("../plugins/minigames/gauntlet/Map.Gauntlet");
const RunState = require("../plugins/minigames/gauntlet/RunState.Gauntlet");
const Monsters = require("../plugins/minigames/gauntlet/Monsters.Gauntlet");
const Resources = require("../plugins/minigames/gauntlet/Resources.Gauntlet");

let core;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
});

function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function login(name) {
  const socket = { kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true, isOpen() { return this.readyState === 1; },
    send() { return true; }, onData() {}, onError() {}, onClose() {}, close() { this.readyState = 3; }, disconnect() {} };
  const connection = new ClientConnection(socket);
  connection.pending = { username: name, credentialName: name, isNewLoginAccount: true, profile: "main", passwordHash: "x", save: null, loginTokens: null, reconnect: false };
  connection.enterWorld(0, 0);
  connection.player.needsPlacement = false;
  return connection.player;
}
const settle = async (n) => { for (let i = 0; i < n; i++) { World.process(); await new Promise((resolve) => setImmediate(resolve)); } };

const GATHERED = ["deposit", "roots", "fishing", "linum"];

/** Which of live's kinds a room without a demi-boss is, or null. */
function kindOf(nodes, monsters) {
  const count = (key) => nodes.filter((node) => node === key).length;
  const tier = (name) => monsters.filter((key) => Monsters.MONSTERS[key].tier === name).length;
  const total = nodes.length;
  if (!monsters.length && total >= 3 && total <= 5 && GATHERED.some((key) => count(key) >= 3)) return "resource";
  if (total === 5 && monsters.length <= 2 && monsters.every((key) => key === "rat")) return "mixed";
  if (total <= 2 && monsters.length === 3 && tier("weak") === 3) return "weak";
  if (total <= 2 && monsters.length === 2 && tier("strong") === 2) return "strong";
  return null;
}

for (const corrupted of [false, true]) {
  test(`every room of a ${corrupted ? "corrupted" : "crystalline"} maze is one of live's four kinds, and a demi-boss's has up to two nodes`, async () => {
    const seen = {}, demiNodes = {}, unguaranteed = new Set();
    for (let seed = 1; seed <= 8; seed++) {
      const player = login(`gauntletrooms${corrupted ? "c" : "r"}${seed}${Date.now() % 100000}`);
      const run = RunState.startRun(player, { corrupted, random: seeded(seed * 17) });
      try {
        for (let i = 0; i < 40 && run.stage !== "prep"; i++) await settle(1);
        assert.equal(run.stage, "prep");
        const rooms = run.map.rooms.flat().filter((room) => !room.special);
        for (const room of rooms) assert.ok(run.lightRoom(room.gridX, room.gridY), "a room lights once");
        const nodesOf = new Map(rooms.map((room) => [room, []])), monstersOf = new Map(rooms.map((room) => [room, []]));
        for (const object of run.map.getObjects()) {
          const node = Resources.resourceById(object.getId());
          if (node) nodesOf.get(run.map.roomAt(object.getLocation())).push(node.key);
        }
        for (const npc of run.map.entities.filter((entity) => entity.isNpc?.())) {
          const monster = Monsters.byId.get(npc.getId());
          if (monster) monstersOf.get(run.map.roomAt(npc.getLocation())).push(monster.key);
        }
        for (const room of rooms) {
          const nodes = nodesOf.get(room), monsters = monstersOf.get(room);
          const where = `seed ${seed}, room ${room.gridX},${room.gridY}: ${nodes} / ${monsters}`;
          if (room.demiBoss) {
            assert.deepEqual(monsters, [room.demiBoss], where);
            assert.ok(nodes.length <= 2, where);
            demiNodes[nodes.length] = (demiNodes[nodes.length] ?? 0) + 1;
            continue;
          }
          const kind = kindOf(nodes, monsters);
          assert.ok(kind, where);
          const ring = Math.max(Math.abs(room.gridX - 3), Math.abs(room.gridY - 3));
          assert.ok(!(kind === "strong" && ring === 1), `no strong monsters beside the Hunllef's room (${where})`);
          assert.ok(!(kind === "weak" && ring === 3), `no three weak monsters on the rim (${where})`);
          seen[kind] = (seen[kind] ?? 0) + 1;
          if (!room.guarantee) unguaranteed.add(nodes.length);
        }
      } finally {
        run.end("exit", { fade: false });
        await settle(3);
      }
    }
    assert.deepEqual(Object.keys(seen).sort(), ["mixed", "resource", "strong", "weak"], "all four kinds came up");
    assert.deepEqual(Object.keys(demiNodes), ["0", "1", "2"], "demi-boss rooms with no, one and two nodes");
    assert.deepEqual([...unguaranteed].sort(), [0, 1, 2, 3, 4, 5], "zero to five nodes, five also outside the guaranteed rooms");
  });
}

// The fullest recorded room of each template (type, chunk Y) and turn: recording and tick, then each node's south-western
// tile in its room.
const RECORDED = [
  ["MIDDLE", 704, 0, "3285 t1697", [["grym", 12, 2], ["linum", 7, 5], ["grym", 2, 2], ["fishing", 12, 12], ["roots", 2, 12]]],
  ["MIDDLE", 704, 1, "3285 t3024", [["fishing", 12, 12], ["deposit", 12, 2], ["grym", 2, 12], ["fishing", 5, 7], ["roots", 2, 2]]],
  ["MIDDLE", 704, 2, "1158 t7178", [["roots", 12, 12], ["grym", 7, 9], ["linum", 2, 12], ["roots", 2, 2], ["deposit", 12, 2]]],
  ["MIDDLE", 704, 3, "3285 t1731", [["grym", 2, 2], ["fishing", 2, 12], ["linum", 9, 7], ["linum", 12, 2], ["linum", 12, 12]]],
  ["MIDDLE", 706, 0, "3285 t1675", [["grym", 2, 12], ["deposit", 8, 11], ["roots", 12, 12], ["linum", 2, 2], ["grym", 12, 2]]],
  ["MIDDLE", 706, 1, "1158 t8435", [["grym", 12, 12], ["linum", 2, 12], ["linum", 2, 2], ["grym", 11, 6], ["grym", 12, 2]]],
  ["MIDDLE", 706, 2, "3285 t3068", [["deposit", 12, 12], ["grym", 12, 2], ["grym", 2, 12], ["linum", 6, 3], ["deposit", 2, 2]]],
  ["MIDDLE", 706, 3, "1158 t3679", [["grym", 3, 8], ["deposit", 2, 12], ["linum", 2, 2], ["linum", 12, 2], ["roots", 12, 12]]],
  ["MIDDLE", 708, 0, "1158 t4573", [["linum", 2, 12], ["fishing", 12, 12], ["fishing", 2, 2], ["fishing", 10, 6], ["grym", 12, 2]]],
  ["MIDDLE", 708, 1, "1158 t3530", [["linum", 6, 4], ["fishing", 2, 2], ["deposit", 2, 12], ["linum", 12, 2], ["roots", 12, 12]]],
  ["MIDDLE", 708, 2, "3276 t9857", [["roots", 12, 12], ["linum", 4, 8], ["deposit", 2, 12], ["grym", 2, 2], ["grym", 12, 2]]],
  ["MIDDLE", 708, 3, "3285 t1737", [["roots", 2, 12], ["fishing", 2, 2], ["deposit", 12, 2], ["grym", 8, 10], ["deposit", 12, 12]]],
  ["MIDDLE", 710, 0, "3276 t10181", [["roots", 9, 5], ["grym", 12, 12], ["fishing", 12, 10], ["deposit", 2, 12], ["fishing", 4, 12]]],
  ["MIDDLE", 710, 1, "1158 t3695", [["linum", 5, 5], ["linum", 12, 2], ["roots", 10, 2], ["grym", 12, 12], ["linum", 12, 10]]],
  ["MIDDLE", 710, 2, "1158 t3855", [["roots", 12, 2], ["linum", 10, 2], ["linum", 2, 2], ["grym", 2, 4], ["grym", 5, 9]]],
  ["MIDDLE", 710, 3, "3276 t11263", [["deposit", 9, 9], ["roots", 2, 12], ["fishing", 4, 12], ["grym", 2, 2], ["fishing", 2, 4]]],
  ["EDGE", 704, 0, "3285 t2656", [["deposit", 12, 2], ["deposit", 11, 5], ["deposit", 11, 10], ["roots", 3, 10]]],
  ["EDGE", 704, 1, "3285 t2006", [["deposit", 2, 2], ["deposit", 5, 3], ["roots", 2, 12], ["deposit", 10, 3]]],
  ["EDGE", 704, 2, "3276 t11425", [["fishing", 3, 9], ["fishing", 12, 12], ["fishing", 3, 4]]],
  ["EDGE", 704, 3, "3285 t2696", [["grym", 12, 12], ["roots", 9, 11], ["fishing", 12, 2], ["fishing", 4, 11], ["fishing", 4, 3]]],
  ["EDGE", 706, 0, "1158 t6521", [["roots", 11, 6], ["roots", 10, 3], ["grym", 3, 8], ["roots", 2, 12]]],
  ["EDGE", 706, 1, "3285 t1809", [["deposit", 6, 3], ["fishing", 3, 4], ["fishing", 11, 5], ["grym", 8, 11], ["roots", 12, 12]]],
  ["EDGE", 706, 2, "3285 t1773", [["deposit", 3, 8], ["deposit", 4, 11], ["deposit", 12, 2]]],
  ["EDGE", 706, 3, "3276 t11386", [["grym", 8, 11], ["deposit", 11, 10], ["deposit", 3, 9], ["deposit", 2, 2]]],
  ["EDGE", 708, 0, "1158 t8884", [["roots", 10, 3], ["linum", 5, 5], ["roots", 5, 7], ["deposit", 10, 11], ["linum", 5, 9]]],
  ["EDGE", 708, 2, "1158 t5320", [["roots", 4, 11], ["roots", 4, 3], ["fishing", 9, 7], ["roots", 9, 5], ["grym", 9, 9]]],
  ["EDGE", 708, 3, "3285 t1608", [["fishing", 9, 5], ["fishing", 3, 10], ["fishing", 5, 5]]],
  ["EDGE", 710, 1, "1158 t9514", [["linum", 12, 2], ["linum", 8, 4], ["linum", 12, 12]]],
  ["EDGE", 710, 2, "1158 t7286", [["roots", 7, 11], ["linum", 2, 2], ["fishing", 4, 6], ["grym", 12, 2], ["grym", 10, 6]]],
  ["EDGE", 710, 3, "1158 t6045", [["linum", 2, 2], ["linum", 6, 4], ["linum", 11, 7]]],
  ["CORNER", 704, 1, "3285 t2890", [["linum", 2, 2], ["linum", 2, 5], ["roots", 3, 12], ["linum", 6, 11]]],
  ["CORNER", 704, 2, "1158 t9003", [["deposit", 2, 12], ["deposit", 11, 8], ["deposit", 12, 2]]],
  ["CORNER", 704, 3, "1158 t6533", [["linum", 12, 12], ["linum", 8, 3], ["linum", 2, 2]]],
  ["CORNER", 706, 2, "1158 t7278", [["linum", 2, 12], ["linum", 8, 11], ["linum", 3, 2]]],
  ["CORNER", 706, 3, "1158 t8909", [["linum", 12, 12], ["linum", 11, 6], ["linum", 9, 2]]],
  ["CORNER", 708, 1, "1158 t9479", [["grym", 2, 10], ["deposit", 12, 12]]],
  ["CORNER", 710, 1, "1158 t8392", [["fishing", 3, 8], ["fishing", 2, 12], ["fishing", 9, 3]]],
];

test("the node pads hold every node of the recorded rooms, no two on one pad (rsprox 3276, 3285, 1158)", () => {
  for (const [type, chunkY, rotation, source, nodes] of RECORDED) {
    const pads = Resources.nodePads({ type, template: { chunkY }, rotation });
    const used = nodes.map(([key, x, y]) => {
      const slack = 2 - Resources.RESOURCES[key].size;
      return pads.findIndex((pad) => x >= pad.x && x <= pad.x + slack && y >= pad.y && y <= pad.y + slack);
    });
    const where = `${source}: ${type} ${chunkY} turned ${rotation}`;
    assert.ok(!used.includes(-1), `${where}: ${used}`);
    assert.equal(new Set(used).size, nodes.length, where);
  }
});

test("five filled pads stand on clear floor, apart, off a demi-boss's spot, and leave every way through the room open", () => {
  const { RegionManager } = core;
  // A place in the maze for each type and turn (rim rooms turn with their side).
  const PLACES = { MIDDLE: [[1, 1], [1, 1], [1, 1], [1, 1]], EDGE: [[2, 6], [6, 2], [2, 0], [0, 2]], CORNER: [[6, 6], [6, 0], [0, 0], [0, 6]] };
  for (const [type, places] of Object.entries(PLACES)) for (const chunkY of [704, 706, 708, 710]) for (let rotation = 0; rotation < 4; rotation++) {
    const map = GauntletMap.createMap({ random: seeded(chunkY + rotation) });
    try {
      const room = map.room(...places[rotation]), where = `${type} ${chunkY} turned ${rotation}`;
      assert.equal(room.type, type);
      room.template.chunkY = chunkY;
      if (type === "MIDDLE") room.rotation = rotation;
      assert.equal(room.rotation, rotation);
      map.lightRoom(room.gridX, room.gridY);
      const tiles = Resources.nodePads(room).flatMap((pad) => [[0, 0], [1, 0], [0, 1], [1, 1]].map(([dx, dy]) => `${pad.x + dx},${pad.y + dy}`));
      const filled = new Set(tiles);
      assert.equal(filled.size, 20, `${where}: five pads apart`);
      const blocked = (x, y) => (RegionManager.getClipping(...tileOf(map, room, x, y), map) & RegionManager.BLOCKED_MASK) !== 0;
      for (const tile of filled) assert.ok(!blocked(...tile.split(",").map(Number)), `${where}: ${tile} is clear floor`);
      if (type !== "MIDDLE") {
        const spot = Monsters.demiSpot(map, room, 4);
        for (let dx = 0; dx < 4; dx++) for (let dy = 0; dy < 4; dy++) assert.ok(!filled.has(`${spot.x + dx},${spot.y + dy}`), `${where}: off the demi-boss's spot`);
      }
      const ways = exits(map, room, new Set());
      assert.ok(ways.length >= 2, `${where}: at least two ways out`);
      assert.deepEqual(exits(map, room, filled), ways, `${where}: every way out still reached`);
    } finally {
      map.destroy();
    }
  }
});

function tileOf(map, room, x, y) {
  const tile = map.roomTile(room, x, y);
  return [tile.getX(), tile.getY(), tile.getZ()];
}

/** The sides of a room that can be walked to from its first way out, with `filled` tiles taken. */
function exits(map, room, filled) {
  const { RegionManager } = core;
  const open = (x, y) => !filled.has(`${x},${y}`) && (RegionManager.getClipping(...tileOf(map, room, x, y), map) & RegionManager.BLOCKED_MASK) === 0;
  const sides = { west: [0, 7], east: [15, 7], south: [7, 0], north: [7, 15] };
  const ways = Object.entries(sides).filter(([, [x, y]]) => open(x, y));
  const seen = new Set([ways[0][1].join()]), queue = [ways[0][1]];
  while (queue.length) {
    const [x, y] = queue.shift();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const [nx, ny] = [x + dx, y + dy];
      if (nx < 0 || ny < 0 || nx > 15 || ny > 15 || seen.has(`${nx},${ny}`) || !open(nx, ny)) continue;
      const [fromX, fromY, z] = tileOf(map, room, x, y);
      if (!RegionManager.canMove(fromX, fromY, fromX + dx, fromY + dy, z, 1, 1, map)) continue;
      seen.add(`${nx},${ny}`);
      queue.push([nx, ny]);
    }
  }
  return ways.filter(([, at]) => seen.has(at.join())).map(([side]) => side);
}
