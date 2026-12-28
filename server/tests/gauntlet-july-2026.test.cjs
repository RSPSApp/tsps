// Run after `yarn build`: node --test tests/gauntlet-july-2026.test.cjs
// The Gauntlet's 22 July 2026 update (Wiki, The Gauntlet changes): a demi-boss always waits in the rim rooms straight
// out from the centre, demi-bosses can be in any edge or corner room, and their attacks reach 10 tiles.
// A real logged-in Player in a real run; assertions compare ids, numbers and booleans only.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("gauntlet-july-2026");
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
const corner = (room) => (room.gridX === 0 || room.gridX === 6) && (room.gridY === 0 || room.gridY === 6);

test("the rooms straight out from the centre always hold a demi-boss; the other two can be any rim room, corners too", () => {
  let cornerSeen = false, outsideOldRooms = false;
  for (let seed = 1; seed <= 200; seed++) {
    const { rooms } = GauntletMap.planLayout(seeded(seed));
    for (const [x, y] of [[3, 6], [6, 3], [3, 0], [0, 3]]) assert.ok(rooms[x][y].demiBoss, `seed ${seed}: room ${x},${y}`);
    const demis = rooms.flat().filter((room) => room.demiBoss);
    assert.equal(demis.length, 6);
    for (const kind of ["bear", "dragon", "dark_beast"]) assert.equal(demis.filter((room) => room.demiBoss === kind).length, 2);
    assert.ok(demis.every((room) => room.type === "EDGE" || room.type === "CORNER"));
    if (demis.some(corner)) cornerSeen = true;
    // Before the update only the three middle rooms of each side could hold one.
    if (demis.some((room) => (room.gridX === 1 || room.gridX === 5 || room.gridY === 1 || room.gridY === 5) && !corner(room))) outsideOldRooms = true;
  }
  assert.ok(cornerSeen, "a corner room comes up");
  assert.ok(outsideOldRooms, "a rim room next to a corner comes up");
});

for (const corrupted of [false, true]) {
  test(`a ${corrupted ? "corrupted" : "crystalline"} dark beast attacks a real player 7 tiles away`, async () => {
    const player = login(`gauntletrange${corrupted ? "c" : "r"}${Date.now() % 100000}`);
    for (const skill of ["DEFENCE", "HITPOINTS"]) player.getSkillManager().setMaxLevels(core.Skill[skill], 99, false).setCurrentLevel(core.Skill[skill], 99, false);
    const run = RunState.startRun(player, { corrupted, random: seeded(5) });
    try {
      for (let i = 0; i < 40 && run.stage !== "prep"; i++) await settle(1);
      assert.equal(run.stage, "prep");
      const room = run.map.room(3, 0);
      room.demiBoss = "dark_beast";
      assert.ok(run.lightRoom(3, 0));
      const beastId = Monsters.MONSTERS.dark_beast.ids[run.mode];
      const beast = [...World.getNpcs()].find((npc) => npc?.__gauntletRun === run && npc.getId() === beastId);
      assert.ok(beast, "the dark beast is in its room");
      // It stands where it is: this measures its reach, not its walking about (gauntlet-monster-behaviour).
      beast.getMovementCoordinator().setRadius(0);
      const at = beast.getLocation(), size = beast.getSize();
      const { RegionManager } = core;
      // A free tile 7 tiles from the beast's nearest edge, in its room, with a clear shot.
      let spot = null;
      for (let x = 0; x < 16 && !spot; x++) {
        for (let y = 0; y < 16 && !spot; y++) {
          const tile = run.map.roomTile(room, x, y);
          const dx = Math.max(at.getX() - tile.getX(), 0, tile.getX() - (at.getX() + size - 1));
          const dy = Math.max(at.getY() - tile.getY(), 0, tile.getY() - (at.getY() + size - 1));
          if (Math.max(dx, dy) !== 7) continue;
          if ((RegionManager.getClipping(tile.getX(), tile.getY(), tile.getZ(), run.map) & RegionManager.BLOCKED_MASK) !== 0) continue;
          if (RegionManager.canProjectileAttackBounds(tile, at, 1, 1, size, size, run.map)) spot = tile;
        }
      }
      assert.ok(spot, "a tile 7 away with a clear shot");
      player.moveTo(spot);
      player.getMovementQueue().setBlockMovement?.(true);
      const attackAnim = core.CacheDefinitions.getSeqId?.("dark_beast_attack") ?? 2731;
      let attacked = -1;
      const perform = beast.performAnimation.bind(beast);
      beast.performAnimation = (animation) => {
        const id = animation?.getId?.() ?? animation?.id;
        if (attacked < 0 && (id === 2731 || id === attackAnim)) {
          const here = beast.getLocation(), me = player.getLocation();
          attacked = Math.max(Math.max(here.getX() - me.getX(), 0, me.getX() - (here.getX() + size - 1)),
            Math.max(here.getY() - me.getY(), 0, me.getY() - (here.getY() + size - 1)));
        }
        return perform(animation);
      };
      // The beast takes the player on where they stand (its reach, not how far it hunts, is what changed).
      await settle(1);
      beast.getCombat().attack(player);
      for (let i = 0; i < 12 && attacked < 0; i++) await settle(1);
      assert.ok(attacked === 7, `the beast attacks from 7 tiles (got ${attacked})`);
    } finally {
      run.end("exit", { fade: false });
      await settle(3);
    }
  });
}

// Wiki (The Gauntlet, Resource nodes): the inner 3x3 around the boss room always has rooms with at least 3 crystal
// deposits, 3 linum tirinum, 3 phren roots and 3 weak monsters; the Corrupted Gauntlet has one room with 3 fishing spots
// instead. A room holds zero to five nodes. Real Players, real runs, every inner room lit.
for (const corrupted of [false, true]) {
  test(`the rooms around the Hunllef's room hold the guaranteed resources in a ${corrupted ? "corrupted" : "crystalline"} run`, async (t) => {
    const stocked = new Map(), spawned = new Map();
    const stock = Resources.stockRoom, populate = Monsters.populateRoom;
    t.mock.method(Resources, "stockRoom", (map, room, random) => { const placed = stock(map, room, random); stocked.set(room, placed.map((entry) => entry.key)); return placed; });
    t.mock.method(Monsters, "populateRoom", (run, room, random) => { const npcs = populate(run, room, random); spawned.set(room, npcs.map((npc) => npc.getId())); return npcs; });
    const weakIds = new Set(Monsters.WEAK.map((key) => Monsters.MONSTERS[key].ids[corrupted ? "corrupted" : "regular"]));
    for (let seed = 1; seed <= 12; seed++) {
      stocked.clear(); spawned.clear();
      const player = login(`gauntletinner${corrupted ? "c" : "r"}${seed}${Date.now() % 100000}`);
      const run = RunState.startRun(player, { corrupted, random: seeded(seed) });
      try {
        for (let i = 0; i < 40 && run.stage !== "prep"; i++) await settle(1);
        assert.equal(run.stage, "prep");
        for (let x = 2; x <= 4; x++) for (let y = 2; y <= 4; y++) run.lightRoom(x, y);
        const inner = [];
        for (let x = 2; x <= 4; x++) for (let y = 2; y <= 4; y++) { const room = run.map.room(x, y); if (!room.special) inner.push(room); }
        assert.equal(inner.length, 7, "seven resource rooms around the boss room and the start room");
        const count = (room, key) => (stocked.get(room) ?? []).filter((entry) => entry === key).length;
        const weak = (room) => (spawned.get(room) ?? []).filter((id) => weakIds.has(id)).length;
        for (const room of inner) assert.ok((stocked.get(room) ?? []).length <= 5, `seed ${seed}: at most five nodes`);
        if (corrupted) {
          assert.ok(inner.some((room) => count(room, "fishing") >= 3), `seed ${seed}: a room with 3 fishing spots`);
        } else {
          for (const key of ["deposit", "linum", "roots"]) assert.ok(inner.some((room) => count(room, key) >= 3), `seed ${seed}: a room with 3 ${key}`);
          assert.ok(inner.some((room) => weak(room) >= 3), `seed ${seed}: a room with 3 weak monsters`);
        }
      } finally {
        run.end("exit", { fade: false });
        await settle(3);
      }
    }
  });
}
