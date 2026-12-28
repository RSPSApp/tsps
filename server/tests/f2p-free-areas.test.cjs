// Run after `yarn build`: node --test tests/f2p-free-areas.test.cjs
// Free places a free-to-play world took for members' land and threw the player out of: Tutorial Island's mine, The
// Node, Death's Office, Lumbridge Castle's cellar, Edgeville Dungeon's hill giants and the way to them, Obor's and
// Bryophyta's lairs, the Phoenix Gang's hideout, the north side of the Shantay Pass and the Old School Museum (Wiki:
// members = No on each; the Edgeville Dungeon "excluding Wilderness area"). The world runs as a free one with every plugin loaded, on the
// real cache map; clicks are packets and each tick is World.process.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test, before, after, mock } = require("node:test");

const temp = fs.mkdtempSync(path.join(os.tmpdir(), "f2p-areas-"));
process.env.PLAYER_SAVE_DATABASE_PATH = path.join(temp, "players.sqlite");
process.env.PLAYER_SAVE_IMPORT_LEGACY_JSON = "0";
process.env.DISABLE_PLAYER_BOTS = "1";
const worldFile = path.join(temp, "data", "definitions", "world.json");
fs.mkdirSync(path.dirname(worldFile), { recursive: true });
const shipped = require("../data/definitions/world.json");
fs.writeFileSync(worldFile, JSON.stringify({ ...shipped, plugins: { ...shipped.plugins, FreeToPlay: true } }));
const cwd = process.cwd();
let world;
try {
  process.chdir(temp);
  world = require("../dist/game/definition/WorldDefinition");
} finally {
  process.chdir(cwd);
}
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");

const EVICTED = "You are standing in a members-only area.";
const GATE_REFUSAL = "You need to be on a members' world to go through here.";
let core;
let persistence;
let next = 1;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  assert.equal(world.isMembersWorld(), false, "a free world");
  core = PM.getCoreApi();
  // The plugin loader reads world.json itself: give it the free one, and no world.local.json.
  const read = fs.readFileSync, exists = fs.existsSync;
  const shippedPath = path.resolve(__dirname, "../data/definitions/world.json");
  const localPath = path.resolve(__dirname, "../data/definitions/world.local.json");
  const reads = mock.method(fs, "readFileSync", (file, ...args) => read(file === shippedPath ? worldFile : file, ...args));
  const files = mock.method(fs, "existsSync", (file) => file !== localPath && exists(file));
  try {
    PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  } finally {
    reads.mock.restore();
    files.mock.restore();
    persistence = core.GameConstants.PLAYER_PERSISTENCE;
  }
  core.ObjectDefinition.init();
  core.RegionManager.init();
  core.GameConstants.PLAYER_PERSISTENCE = { requestSave() {}, flush: () => Promise.resolve() };
  PM.emitServerStartup({});
});

after(async () => {
  if (persistence) core.GameConstants.PLAYER_PERSISTENCE = persistence;
  PM.emitServerShutdown({});
  const writer = persistence?.writer;
  if (writer) {
    persistence.writer = null;
    await writer.terminate();
  }
  persistence?.database?.close();
  fs.rmSync(temp, { recursive: true, force: true });
});

function actor(t, at) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername(`free${next++}`);
  player.setLongUsername(core.Misc.stringToLongBigInt(player.getUsername()));
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(...at));
  player.needsPlacement = false;
  assert.equal(core.World.getPlayers().add(player), true);
  const connection = new ClientConnection(channel);
  connection.player = player;
  connection.sendPlayerBootstrap();
  player.setNeedsPlacement?.(false);
  session.setTurnPacketProcessor(() => connection.processTurnPackets());
  const messages = [];
  const send = player.sendMessage.bind(player);
  player.sendMessage = (text, ...rest) => { messages.push(text); return send(text, ...rest); };
  t.after(() => {
    core.World.getPlayers().remove(player);
    core.TaskManager.cancelTasks(player.getIndex());
    core.TaskManager.cancelTasks(player);
  });
  const f = { player, connection, messages };
  process_(3);
  return f;
}
const process_ = (ticks) => { for (let i = 0; i < ticks; i++) core.World.process(); };
const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
async function click(f, id, x, y, action, ticks = 10) {
  await f.connection.dispatch([{ type: "object_option", id, x, y, action }]);
  process_(ticks);
}

const FREE = {
  "Tutorial Island's mine": [[3088, 9520], [3081, 9506], [3078, 9497], [3106, 9508], [3104, 9518], [3111, 9530]],
  "The Node": [[3095, 3039], [3093, 3038], [3098, 3027], [3107, 3013], [3114, 3029]],
  "Death's Office": [[3174, 5726], [3180, 5724], [3170, 5728]],
  "Lumbridge Castle's cellar": [[3209, 9616], [3219, 9620], [3208, 9621], [3217, 9625]],
  "Edgeville Dungeon": [[3116, 9852], [3096, 9834], [3108, 9825], [3133, 9875], [3134, 9910], [3131, 9917]],
  "Obor's lair": [[3091, 9815], [3092, 9799], [3099, 9804]],
  "Bryophyta's lair": [[3214, 9937], [3220, 9933], [3228, 9938]],
  "the Phoenix Gang's hideout": [[3243, 9783], [3247, 9778], [3240, 9763], [3254, 9767]],
  "the Shantay Pass, north side": [[3302, 3117], [3303, 3118], [3307, 3119]],
  "the Old School Museum's upper level": [[3014, 9951], [3065, 9951], [3012, 9940], [3067, 9940], [3040, 9924], [3040, 9979]],
  "the Old School Museum's lower level": [[2975, 9950], [2950, 9940], [3001, 9940], [2976, 9924], [2976, 9979]],
};
const MEMBERS = {
  "the Dorgeshuun tunnels past the cellar": [[3221, 9618], [3230, 9612], [3318, 9602]],
  "Edgeville Dungeon's Wilderness half": [[3131, 9918], [3132, 9918], [3110, 9930], [3085, 9960], [3120, 9975], [3134, 9921]],
  "the desert": [[3303, 3115], [3303, 3112], [3310, 3108]],
  "Taverley's dungeons, west of the museum": [[2943, 9950], [2935, 9951]],
  "Edgeville Dungeon's Wilderness half, east of the museum": [[3073, 9950], [3080, 9951]],
};

test("the free places are free land, and the members' areas beside them are not", () => {
  for (const [name, tiles] of Object.entries(FREE)) for (const [x, y] of tiles) assert.equal(world.isMembersArea(x, y), false, `${name} (${x},${y}) is free`);
  for (const [name, tiles] of Object.entries(MEMBERS)) for (const [x, y] of tiles) assert.equal(world.isMembersArea(x, y), true, `${name} (${x},${y}) is members-only`);
});

/** Every tile a player can walk to from the seeds on the cache's map, doors shut (so one seed per room). */
function walkable(seeds) {
  const seen = new Map(seeds.map((tile) => [tile.join(), tile]));
  for (const [x, y] of seen.values()) {
    assert.ok(seen.size < 5000, "a closed area");
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      const to = [x + dx, y + dy];
      if (seen.has(to.join()) || !core.RegionManager.canMove(x, y, ...to, 0, 1, 1, null)) continue;
      seen.set(to.join(), to);
    }
  }
  return [...seen.values()];
}

test("every tile a player can walk to in each of them is free land", () => {
  for (const [name, seeds] of [
    ["Tutorial Island's mine", [[3088, 9520], [3106, 9508], [3104, 9518]]],
    ["The Node", [[3095, 3039]]],
    ["Death's Office", [[3174, 5726]]],
    ["Lumbridge Castle's cellar", [[3209, 9616]]],
    ["Edgeville Dungeon south of the members' gate", [[3116, 9852], [3096, 9867], [3110, 9910], [3140, 9875], [3140, 9900]]],
    ["Obor's lair", [[3091, 9815], [3092, 9799]]],
    ["Bryophyta's lair", [[3214, 9937]]],
    ["the Phoenix Gang's hideout", [[3243, 9783], [3247, 9778], [3240, 9770], [3240, 9763], [3252, 9768]]],
    ["the Old School Museum's upper level", [[3014, 9951]]],
    ["the Old School Museum's lower level", [[2975, 9950]]],
  ]) {
    const tiles = walkable(seeds);
    assert.ok(tiles.length > 40, `${name}: the map is loaded`);
    assert.deepEqual(tiles.filter(([x, y]) => world.isMembersArea(x, y)), [], name);
  }
});

test("climbing down into the cellar, the hill giants' cave and the Phoenix Gang's hideout, the player stays there", async (t) => {
  for (const [name, start, [id, x, y, action], [minX, maxX, minY, maxY]] of [
    ["Lumbridge Castle's cellar", [3209, 3215, 0], [14880, 3209, 3216, "Climb-down"], [3207, 3219, 9614, 9626]],
    ["the hill giants", [3116, 3451, 0], [17384, 3116, 3452, "Climb-down"], [3095, 3125, 9824, 9855]],
    ["the Phoenix Gang's hideout", [3243, 3383, 0], [11803, 3244, 3383, "Climb-down"], [3233, 3254, 9761, 9785]],
  ]) {
    const f = actor(t, start);
    await click(f, id, x, y, action);
    const [px, py] = at(f);
    assert.ok(px >= minX && px <= maxX && py >= minY && py <= maxY, `${name}: stands at ${at(f)}; ${f.messages}`);
    assert.ok(!f.messages.includes(EVICTED), name);
  }
});

/** An answer to a chatbox question, as the client's frame for it. */
async function answer(f, choice, ticks = 10) {
  const frame = Buffer.alloc(7);
  frame[0] = 62;
  frame[1] = choice >>> 8;
  frame[2] = (choice + 128) & 255;
  frame.writeInt32BE((219 << 16) | 1, 3);
  await f.connection.dispatch(decodeClientPackets(frame), true);
  process_(ticks);
}

/** Whether a tile touches a side of the 2x2 staircase whose south-west tile is x, y. */
const beside = ([px, py, pz], x, y) => pz === 0 && Math.max(x - px, px - x - 1, 0) + Math.max(y - py, py - y - 1, 0) === 1;

test("either party room staircase leads a free player into the Old School Museum, down its own stairs and back out", async (t) => {
  for (const [id, stairs, from, landing, [exit, back]] of [
    [24248, [3037, 3383], [3038, 3382, 0], [3014, 9951, 0], [[3013, 9951], [3038, 3382, 0]]],
    [24249, [3053, 3383], [3053, 3382, 0], [3065, 9951, 0], [[3066, 9951], [3053, 3382, 0]]],
  ]) for (const option of ["Climb-down", "Climb"]) {
    const f = actor(t, from);
    await click(f, id, ...stairs, option);
    if (option === "Climb") {
      assert.deepEqual(at(f), from, "asked first");
      await answer(f, 2);
    }
    assert.deepEqual(at(f), landing, `${id} ${option}: stays in the museum; ${f.messages}`);
    await click(f, 47314, 3039, 9951, "Climb-down", 40);
    assert.ok(beside(at(f), 2975, 9951), `on the lower level, by its staircase: ${at(f)}; ${f.messages}`);
    await click(f, 47315, 2975, 9951, "Climb-up");
    assert.ok(beside(at(f), 3039, 9951), `and up again: ${at(f)}; ${f.messages}`);
    await click(f, 31892, ...exit, "Leave", 40);
    assert.deepEqual(at(f), back, `out by the same staircase; ${f.messages}`);
    assert.ok(!f.messages.includes(EVICTED), String(f.messages));
  }
});

test("standing on free land is left alone; the members' side of each edge still sends the player to Lumbridge", (t) => {
  for (const [name, [tile]] of Object.entries(FREE)) {
    const f = actor(t, [...tile, 0]);
    assert.deepEqual(at(f), [...tile, 0], name);
    assert.ok(!f.messages.includes(EVICTED), name);
  }
  const { x, y, z } = shipped.spawn;
  for (const [name, [tile]] of Object.entries(MEMBERS)) {
    const f = actor(t, [...tile, 0]);
    assert.ok(f.messages.includes(EVICTED), name);
    assert.deepEqual(at(f), [x, y, z], name);
  }
});

test("the gate into the Edgeville Dungeon's Wilderness half refuses a free player from either leaf", async (t) => {
  for (const x of [3131, 3132]) {
    const f = actor(t, [x, 9916, 0]);
    const tile = new core.Location(x, 9917, 0);
    const gate = core.MapObjects.getObjectsAt(tile, null).find((object) => /gate/i.test(object.getDefinition().getName() ?? ""));
    assert.ok(gate, `the gate stands at ${x},9917`);
    await click(f, gate.getId(), x, 9917, "Open");
    assert.ok(f.messages.includes(GATE_REFUSAL), `leaf ${x}: ${f.messages}`);
    assert.ok(at(f)[1] <= 9917, "still south of it");
  }
});

test("the tutorial's instructors and rats, the hill giants, Straven, the Shantay Guard and the museum's folk spawn there", () => {
  const spawns = require("../data/definitions/npc-spawns.json");
  for (const [name, [minX, maxX, minY, maxY], count] of [
    ["Mining Instructor", [3072, 3135, 9472, 9535], 1],
    ["Combat Instructor", [3072, 3135, 9472, 9535], 1],
    ["Giant rat", [3072, 3135, 9472, 9535], 13],
    ["Hill Giant", [3072, 3135, 9792, 9855], 12],
    ["Straven", [3200, 3263, 9728, 9791], 1],
    ["Group Ironman tutor", [3093, 3118, 3009, 3039], 1],
    ["Shantay Guard", [3303, 3303, 3118, 3118], 1],
    ["Crunchy", [3012, 3067, 9924, 9979], 1],
    ["Tim", [3012, 3067, 9924, 9979], 1],
    ["Dunce", [3012, 3067, 9924, 9979], 1],
  ]) {
    const here = spawns.filter((s) => s.x >= minX && s.x <= maxX && s.y >= minY && s.y <= maxY
      && core.NpcDefinition.forId(s.id).getName() === name);
    assert.equal(here.length, count, `${name} in the spawn list`);
    for (const s of here) assert.equal(PM.emitCanSpawnNpc(s.id, new core.Location(s.x, s.y, s.level ?? 0)), null, `${name} at ${s.x},${s.y}`);
  }
});
