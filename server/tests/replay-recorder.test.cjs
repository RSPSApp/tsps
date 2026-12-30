// Run after `yarn build`: node --test tests/replay-recorder.test.cjs
//
// Recordings (plugins/agent/mcp/Replays.AgentMcp.js over net/ClientRecorder.ts): two bots in a real world, a file with a stream
// for each, further than either sees when asked, and neither bot's own session changed by it.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");
const { test, before, after } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.VISION_EXPORT_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "replays-"));
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { BotPlayerSession } = require("../dist/net/BotPlayerSession");
const { TaskManager } = require("../dist/game/task/TaskManager");
const { RegionManager } = require("../dist/game/collision/RegionManager");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { clientSnapshot } = require("../dist/net/NetworkBuilder");
const Scene = require("../plugins/player-sdk/client/mirror/Scene.PlayerSdk");
const Replays = require("../plugins/agent/mcp/Replays.AgentMcp");

const AT = { x: 3222, y: 3230 };
const CHUNKED = 130; // ticks: more than one chunk
const made = [];
let core;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
  RegionManager.init();
  RegionManager.loadMapFiles(AT.x, AT.y);
});
after(() => {
  for (const p of made) {
    TaskManager.cancelTasks(p.getIndex());
    if (core.World.getPlayers().get(p.getIndex()) === p) core.World.getPlayers().remove(p);
  }
  PM.emitServerShutdown({});
  fs.rmSync(process.env.VISION_EXPORT_DIR, { recursive: true, force: true });
});

function bot(name, dx) {
  const session = new BotPlayerSession();
  const p = new Player(session, new core.Location(AT.x + dx, AT.y, 0));
  session.setPlayer?.(p);
  p.setUsername(name);
  p.setPlayerBot(true);
  p.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(p), true);
  for (let i = 0; i < 4 && p.isNeedsPlacement(); i++) core.World.process();
  p.needsPlacement = false;
  p.setRegistered(true);
  p.setArea(AreaManager.get(p.getLocation()));
  made.push(p);
  return p;
}
const tick = (n) => { for (let i = 0; i < n; i++) core.World.process(); };

function read(name) {
  const file = Buffer.from(Replays.endpoint(null, [name], true).data, "base64");
  const bodyAt = 4 + file.readUInt32BE(0);
  const header = JSON.parse(file.subarray(4, bodyAt));
  let at = bodyAt + header.content;
  const content = zlib.gunzipSync(file.subarray(bodyAt, at));
  const streams = header.streams.map((chunks) => chunks.flatMap((length) => {
    const chunk = zlib.gunzipSync(file.subarray(at, (at += length)));
    const ticks = [];
    for (let i = 0; i < chunk.length;) {
      const size = chunk.readUInt32BE(i + 5);
      ticks.push({ at: chunk.readUInt32BE(i), start: chunk[i + 4] === 1, data: chunk.subarray(i + 9, i + 9 + size) });
      i += 9 + size;
    }
    return ticks;
  }));
  assert.equal(at, file.length, "nothing else in the file");
  return { header, content, streams };
}

/** A tick's bytes as the server's separate packets. */
function packets(data) {
  const { SERVER_PACKET_LENGTHS } = require("../dist/net/protocol/ServerPackets");
  const found = [];
  for (let at = 0; at < data.length;) {
    const length = SERVER_PACKET_LENGTHS[data[at]];
    const end = at + (length >= 0 ? 1 + length : length === -1 ? 2 + data[at + 1] : 3 + data.readUInt16BE(at + 1));
    found.push(data.subarray(at, end));
    at = end;
  }
  return found;
}

test("two bots recorded at once: a stream each on the same ticks, everyone in range in it, their own state untouched", () => {
  const first = bot("ReplayOne", 0);
  const second = bot("ReplayTwo", 24); // further than a client sees
  const sender = first.getPacketSender();
  const session = first.getSession();
  const varps = [...sender.sentVarps()];
  assert.ok(clientSnapshot(first).length > 10);
  assert.equal(first.getPacketSender(), sender);
  assert.equal(first.getSession(), session);
  assert.deepEqual([...sender.sentVarps()], varps, "a snapshot leaves what the own client is known to have");
  const recording = Replays.start(core, { players: [first, second], range: 40, name: "Two Bots!", maxMinutes: 5 });
  assert.equal(recording.name, "two-bots");
  assert.throws(() => Replays.start(core, { players: [first], range: 10, maxMinutes: 5 }), /already being recorded/);
  tick(CHUNKED);
  assert.equal(first.getLocalPlayers().includes(second), false, "the bot itself does not see further");
  const saved = Replays.stop("two-bots");
  assert.deepEqual(saved.players, ["ReplayOne", "ReplayTwo"]);
  assert.equal(saved.ticks, CHUNKED);

  const { header, content, streams } = read("two-bots");
  assert.equal(header.ticks, CHUNKED);
  assert.ok(header.worldTick > 0, "the world's own number of the first tick");
  assert.ok(content.length > 0);
  for (const stream of streams) {
    assert.deepEqual(stream.map((entry) => entry.at), Array.from({ length: CHUNKED }, (_, i) => i));
    assert.deepEqual(stream.filter((entry) => entry.start).map((entry) => entry.at), [0]);
  }
  assert.equal(first.getSession().isRecorded(), false);
  assert.deepEqual(Replays.list().map((entry) => entry.name), ["two-bots"]);
});

test("the recorded stream holds everyone in its radius, also who the player does not see", () => {
  const [first, second] = made;
  const npc = PM.spawnNpc({ id: 3106, x: AT.x + 20, y: AT.y, z: 0, wanderRadius: 0 }, "ReplayTest");
  const seen = (radius) => {
    const scene = Scene.newScene();
    first.getSession().setRecording({ radius, onStart: () => {}, onTickEnd: () => {}, onFrame: (frame) => { Scene.apply(scene, frame); } });
    tick(3);
    first.getSession().setRecording(null);
    return [scene.players.has(first.getIndex()), scene.players.has(second.getIndex()), scene.npcs.has(npc.getIndex())];
  };
  assert.deepEqual(seen(null), [true, false, false]);
  assert.deepEqual(seen(40), [true, true, true]);
  PM.removeNpc(npc);
});

test("range \"client\" records what the client sees; a world recording takes in who logs in later", () => {
  const first = made[0], second = made[1];
  Replays.start(core, { players: [first], world: true, range: "client", name: "world", maxMinutes: 5 });
  tick(3);
  Replays.playerJoined({ player: second });
  tick(3);
  Replays.playerLeft({ player: first });
  tick(2);
  Replays.stop();
  const { header, streams } = read("world");
  assert.equal(header.ticks, 8);
  assert.deepEqual(streams.map((stream) => stream.map((entry) => entry.at)), [[0, 1, 2, 3, 4, 5], [3, 4, 5, 6, 7]]);
});

test("an area recording holds the place from start to stop, and whoever came into it from then on, also after they left", () => {
  const [first, second] = made;
  const area = { fromX: AT.x - 5, fromY: AT.y - 5, toX: AT.x + 5, toY: AT.y + 5 };
  Replays.start(core, { players: [first], area, range: "client", name: "area", maxMinutes: 5 });
  Replays.playerMoved({ player: second });
  tick(2);
  second.setLocation(new core.Location(AT.x + 1, AT.y, 0));
  Replays.playerMoved({ player: second });
  tick(2);
  second.setLocation(new core.Location(AT.x + 24, AT.y, 0));
  Replays.playerMoved({ player: second });
  tick(2);
  Replays.stop("area");
  assert.deepEqual(read("area").streams.map((stream) => stream.map((entry) => entry.at)), [[0, 1, 2, 3, 4, 5], [2, 3, 4, 5], [0, 1, 2, 3, 4, 5]]);
  assert.equal(read("area").header.overview, true);
  assert.deepEqual(read("area").header.players, ["ReplayOne", "ReplayTwo"]);
  assert.throws(() => Replays.start(core, { players: [], area: { fromX: 3000, fromY: 3000, toX: 3097, toY: 3000 }, maxMinutes: 5 }), /at most 97/);
});

test("a place with nobody near is awake while it is recorded, its effects reach the recording and nobody is in it", () => {
  const at = { x: 2965, y: 3380 }; // Falador
  const { World, Location } = core;
  const [players, viewers] = [World.getPlayers().size ?? 0, World.getNetworkPlayerCount()];
  const npc = PM.spawnNpc({ id: 3106, x: at.x + 30, y: at.y, z: 0, wanderRadius: 0 }, "ReplayTest");
  assert.equal(World.isLocationActive(npc.getLocation()), false);
  Replays.start(core, { players: [], area: { fromX: at.x - 40, fromY: at.y - 40, toX: at.x + 40, toY: at.y + 40 }, name: "empty", maxMinutes: 5 });
  tick(3);
  assert.equal(World.isLocationActive(npc.getLocation()), true);
  assert.equal(World.getNetworkPlayerCount(), viewers);
  assert.equal(World.getPlayers().size ?? 0, players);
  World.sendLocalGraphics(86, new Location(at.x + 38, at.y, 0));
  tick(2);
  Replays.stop("empty");
  tick(1);
  assert.equal(World.isLocationActive(npc.getLocation()), false);
  const { header, streams } = read("empty");
  assert.deepEqual([header.players, header.ticks, streams.length], [[], 5, 1]);
  const scene = Scene.newScene();
  for (const { data } of streams[0]) for (const packet of packets(data)) Scene.apply(scene, packet);
  assert.ok(scene.npcs.has(npc.getIndex()));
  assert.deepEqual([...scene.players.keys()], [World.OBSERVER_INDEX]);
  const { encodeTileSpotAnim } = require("../dist/net/protocol/ClientProtocol");
  const graphic = encodeTileSpotAnim(86, at.x + 38, at.y, 0, 0, 0);
  assert.ok(streams[0].some(({ data }) => data.includes(graphic)), "an effect at the edge of the area is recorded");
  PM.removeNpc(npc);
});

test("a recording is saved when the last recorded player leaves, and only recordings are served", () => {
  Replays.start(core, { players: [made[0]], range: "client", name: "leaver", maxMinutes: 5 });
  tick(2);
  Replays.playerLeft({ player: made[0] });
  assert.equal(read("leaver").header.ticks, 2);
  assert.throws(() => Replays.stop(), /Nothing is being recorded/);
  assert.equal(Replays.endpoint(null, ["../secrets"], true), undefined);
  assert.equal(Replays.endpoint(null, ["missing"], true), undefined);
});

test("only this computer can read the recordings: not a tunnel, another machine or another site's page", () => {
  const { isLocalRequest } = require("../dist/net/http/ContentApi");
  const from = (remoteAddress, headers) => isLocalRequest({ socket: { remoteAddress }, headers });
  assert.equal(from("::ffff:127.0.0.1", { host: "localhost:43594", origin: "http://localhost:3000" }), true);
  assert.equal(from("127.0.0.1", { host: "127.0.0.1:43594" }), true);
  assert.equal(from("192.168.1.20", { host: "localhost:43594" }), false);
  assert.equal(from("127.0.0.1", { host: "play.example.com" }), false);
  assert.equal(from("127.0.0.1", { host: "localhost:43594", origin: "https://example.com" }), false);
  assert.equal(from("127.0.0.1", { host: "localhost:43594", "x-forwarded-for": "8.8.8.8" }), false);
  assert.equal(Replays.endpoint(null, [], false), undefined);
});
