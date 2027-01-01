// Run after `yarn build`: node --test tests/replay-recorder.test.cjs
//
// Recordings (plugins/tools/replays over net/ClientRecorder.ts): two bots in a real world, a file with a stream
// for each, further than either sees when asked, and neither bot's own session changed by it.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");
const { test, before, after } = require("node:test");
require("./helpers/isolated-plugin-runtime.cjs")("replay-recorder");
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
const { SERVER_PACKET_LENGTHS } = require("../dist/net/protocol/ServerPackets");
const { NetworkBuilder, clientSnapshot } = require("../dist/net/NetworkBuilder");
const Scene = require("../plugins/player-sdk/client/mirror/Scene.PlayerSdk");
const Replays = require("../plugins/tools/replays/Recordings.Replays");
const Keys = require("../plugins/tools/replays/Keys.Replays");
const registerReplayTools = require("../plugins/agent/mcp/Replays.AgentMcp");
const { ContentApi } = require("../dist/net/http/ContentApi");

const AT = { x: 3222, y: 3230 };
const CHUNKED = 130; // ticks: more than one block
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

const OVERVIEW = 0xffff;
const POSITIONS = 0xfffe;

/** Unpacked blocks as the ticks of each stream, the area's own one last. */
function unpack(blocks, players) {
  const streams = new Map([...players.keys(), OVERVIEW].map((place) => [place, []]));
  for (const packed of blocks) {
    const block = zlib.zstdDecompressSync(packed, { params: { [zlib.constants.ZSTD_d_windowLogMax]: 25 } });
    for (let i = 0; i < block.length;) {
      const size = block.readUInt32BE(i + 7);
      // Where the players stood, for the map: not a stream to play.
      if (block.readUInt16BE(i) !== POSITIONS) streams.get(block.readUInt16BE(i)).push({ at: block.readUInt32BE(i + 2), start: block[i + 6] === 1, data: block.subarray(i + 11, i + 11 + size) });
      i += 11 + size;
    }
  }
  if (streams.get(OVERVIEW).length === 0) streams.delete(OVERVIEW);
  return [...streams.values()];
}

/** The recorded tiles, as [tick, place, x, y, level]. */
function positionsIn(blocks) {
  const found = [];
  for (const packed of blocks) {
    const block = zlib.zstdDecompressSync(packed, { params: { [zlib.constants.ZSTD_d_windowLogMax]: 25 } });
    for (let i = 0; i < block.length; i += 11 + block.readUInt32BE(i + 7)) {
      if (block.readUInt16BE(i) !== POSITIONS) continue;
      found.push([block.readUInt32BE(i + 2), block.readUInt16BE(i + 11), block.readUInt16BE(i + 13), block.readUInt16BE(i + 15), block[i + 17]]);
    }
  }
  return found;
}

function read(name) {
  const file = Buffer.from(Replays.endpoint(null, [name], true).data, "base64");
  const bodyAt = 4 + file.readUInt32BE(0);
  const header = JSON.parse(file.subarray(4, bodyAt));
  let at = bodyAt + header.content;
  const content = zlib.gunzipSync(file.subarray(bodyAt, at));
  const blocks = header.blocks.map((length) => file.subarray(at, (at += length)));
  assert.equal(at, file.length, "nothing else in the file");
  return { header, content, blocks, streams: unpack(blocks, header.players) };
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

test("two bots recorded at once: a stream each on the same ticks, everyone in range in it, their own state untouched", async () => {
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
  const saved = await Replays.stop("two-bots");
  assert.deepEqual(saved.players, ["ReplayOne", "ReplayTwo"]);
  assert.equal(saved.ticks, CHUNKED);

  const { header, content, streams, blocks } = read("two-bots");
  assert.equal(header.positions, true);
  const tiles = positionsIn(blocks);
  assert.equal(tiles.length, 2 * CHUNKED, "both players at every tick");
  assert.deepEqual(tiles.slice(0, 2), [first, second].map((p, place) => [0, place, p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()]));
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

test("the recorded stream holds everyone in its radius, also who the player does not see", async () => {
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

test("range \"client\" records what the client sees; a world recording takes in who logs in later", async () => {
  const first = made[0], second = made[1];
  Replays.start(core, { players: [first], world: true, range: "client", name: "world", maxMinutes: 5 });
  tick(3);
  Replays.playerJoined({ player: second });
  tick(3);
  Replays.playerLeft({ player: first });
  tick(2);
  await Replays.stop();
  const { header, streams } = read("world");
  assert.equal(header.ticks, 8);
  assert.deepEqual(streams.map((stream) => stream.map((entry) => entry.at)), [[0, 1, 2, 3, 4, 5], [3, 4, 5, 6, 7]]);
});

test("an area recording holds the place from start to stop, and whoever came into it from then on, also after they left", async () => {
  const [first, second] = made;
  const area = { fromX: AT.x - 5, fromY: AT.y - 5, toX: AT.x + 5, toY: AT.y + 5 };
  Replays.start(core, { players: [first], area, perspectives: true, followOutside: true, range: "client", name: "area", maxMinutes: 5 });
  Replays.playerMoved({ player: second });
  tick(2);
  second.setLocation(new core.Location(AT.x + 1, AT.y, 0));
  Replays.playerMoved({ player: second });
  tick(2);
  second.setLocation(new core.Location(AT.x + 24, AT.y, 0));
  Replays.playerMoved({ player: second });
  tick(2);
  await Replays.stop("area");
  assert.deepEqual(read("area").streams.map((stream) => stream.map((entry) => entry.at)), [[0, 1, 2, 3, 4, 5], [2, 3, 4, 5], [0, 1, 2, 3, 4, 5]]);
  assert.equal(read("area").header.overview, true);
  assert.deepEqual(read("area").header.players, ["ReplayOne", "ReplayTwo"]);
  assert.deepEqual(read("area").header.present, [[0, 6], [2, 6]]);
  assert.throws(() => Replays.start(core, { players: [], area: { fromX: 3000, fromY: 3000, toX: 3097, toY: 3000 }, maxMinutes: 5 }), /at most 97/);
});

test("with followOutside false an area recording holds players only while they are in it", async () => {
  const second = made[1];
  const move = (dx) => {
    second.setLocation(new core.Location(AT.x + dx, AT.y, 0));
    tick(2);
  };
  const area = { fromX: AT.x - 5, fromY: AT.y - 5, toX: AT.x + 5, toY: AT.y + 5 };
  Replays.start(core, { players: [], area, perspectives: true, range: "client", name: "inside", maxMinutes: 5 });
  for (const dx of [1, 24, 1, 24]) move(dx);
  await Replays.stop("inside");
  const { header, streams } = read("inside");
  const stream = streams[header.players.indexOf("ReplayTwo")], all = [0, 1, 2, 3, 4, 5, 6, 7];
  assert.deepEqual(stream.map((entry) => entry.at), [0, 1, 4, 5]);
  assert.deepEqual(streams.at(-1).map((entry) => entry.at), all);
  assert.deepEqual(stream.filter((entry) => entry.start).map((entry) => entry.at), [0, 4], "a new start when they come back");
  assert.deepEqual(header.present[header.players.indexOf("ReplayTwo")], [0, 2, 4, 6]);
});

test("a recording under way is watched live, from any tick on, and is the same as its file afterwards", async () => {
  const live = (from) => Replays.endpoint(new URLSearchParams({ from }), ["live", "live"], true);
  const ticksOf = ({ info, blocks }) => unpack(blocks.map((block) => Buffer.from(block, "base64")), info.players);
  Replays.start(core, { players: [made[0]], range: 40, name: "live", maxMinutes: 5 });
  assert.equal(live(0), undefined, "nothing yet");
  tick(CHUNKED);
  assert.deepEqual(Replays.endpoint(null, [], true).recording.map(({ name, ticks }) => [name, ticks]), [["live", CHUNKED]]);
  assert.equal(Replays.endpoint(null, ["live"], true), undefined, "no file yet");
  const first = live(0);
  assert.equal(first.info.ticks, CHUNKED);
  assert.ok(zlib.gunzipSync(Buffer.from(first.content, "base64")).length > 0);
  const [early] = ticksOf(first);
  tick(5);
  const more = live(CHUNKED);
  assert.equal(more.content, undefined);
  const [late] = ticksOf(more);
  assert.deepEqual(late.map((entry) => entry.at), [0, 1, 2, 3, 4].map((i) => CHUNKED + i), "only what is new");
  assert.deepEqual(live(CHUNKED + 5).blocks, []);
  await Replays.stop("live");
  assert.equal(live(0), undefined);
  assert.deepEqual([...early, ...late], read("live").streams[0]);
});

test("a saved replay is renamed, also in its file, and deleted; nothing else is touched", async () => {
  const change = (name, action, query = {}) => Replays.change(new URLSearchParams(query), [name, action], true);
  const names = () => Replays.list().map((entry) => entry.name).sort();
  const before = read("live");
  const others = names().filter((name) => name !== "live");
  assert.match((await change("live", "rename", { to: "Area" })).error, /already a replay named area/);
  assert.match((await change("live", "rename", { to: "../" })).error, /letter or a number/);
  assert.deepEqual(await change("live", "rename", { to: "../My Fight!" }), { name: "my-fight" });
  assert.deepEqual(names(), [...others, "my-fight"].sort());
  const after = read("my-fight");
  assert.deepEqual(after, { ...before, header: { ...before.header, name: "my-fight" } });
  assert.equal(await change("../secrets", "delete"), undefined);
  assert.equal(await change("my-fight", "copy"), undefined);
  assert.deepEqual(await change("my-fight", "delete"), { name: null });
  assert.deepEqual(names(), others);
  Replays.start(core, { players: [made[0]], range: "client", name: "stopped", maxMinutes: 5 });
  tick(1);
  assert.equal(await change("stopped", "delete"), undefined, "a recording under way is not deleted");
  assert.deepEqual(await change("stopped", "stop"), { name: "stopped" });
  assert.equal(read("stopped").header.ticks, 1);
});

test("events of the agent and the person are on one timeline, live and in the file, and keep their numbers", async () => {
  const { z } = require("zod");
  const tools = {};
  registerReplayTools({ core, z, tool: (name, _description, schema, run) => { tools[name] = (args) => run(z.object(schema).parse(args)); } });
  const post = (action, query) => Replays.change(new URLSearchParams(query), ["events", action], true);
  const recording = Replays.start(core, { players: [made[0]], range: 40, name: "events", maxMinutes: 5 });
  await assert.rejects(tools.replay_event({ text: "early" }), /Nothing is recorded yet/);
  tick(6);
  const now = await tools.replay_event({ text: "  Fight\n starts ", player: made[0].getUsername().toUpperCase() });
  const tile = made[0].getLocation();
  assert.deepEqual([now.event, now.text, now.by, now.worldTick, now.player, now.x, now.y], [1, "Fight starts", "agent", recording.firstTick + 5, made[0].getUsername(), tile.getX(), tile.getY()]);
  assert.match(now.link, /\?replay=events&replayPort=\d+&event=1$/);
  const { events } = await post("event", { at: 2, text: "Stops eating?", player: "Someone", x: 5, y: 6, level: 0 });
  assert.deepEqual(events.map(({ id, at, by }) => [id, at, by]), [[2, 2, "person"], [1, 5, "agent"]], "by time");
  assert.deepEqual(Replays.endpoint(new URLSearchParams({ from: 0 }), ["events", "live"], true).info.events.length, 2);
  await Replays.stop("events");

  const body = read("events");
  const pointed = [{ kind: "npc", name: "Hans", id: 7, x: 3, y: 4 }, { kind: "tile", x: 5, y: 6, level: 1 }];
  const marked = (await post("event", { at: 4, text: "These", highlights: JSON.stringify(pointed) })).events.find(({ text }) => text === "These");
  assert.deepEqual(marked.highlights, pointed);
  assert.match((await post("event", { at: 4, text: "Broken", highlights: '[{"kind":"object","x":1,"y":2}]' })).error, /A highlight is/);
  const door = { kind: "object", id: 26503, x: 2863, y: 5354 };
  assert.deepEqual((await tools.replay_event({ name: "events", event: marked.id, highlight: [door] })).highlights, [door], "the text stays");
  assert.equal((await tools.replay_event({ name: "events", event: marked.id, highlight: [] })).highlights, undefined);
  const orb = await tools.replay_event({ name: "events", event: marked.id, highlight: [{ kind: "interface", component: "orbs:healthbutton" }, { kind: "interface", item: 12695 }] });
  assert.deepEqual(orb.highlights.map(({ id, item, name }) => [id >>> 16, item, typeof name]), [[160, undefined, "string"], [149, 12695, "string"]]);
  await assert.rejects(tools.replay_event({ name: "events", event: marked.id, highlight: [{ kind: "interface", component: "orbs:nothing" }] }), /no component/);
  const slot = { kind: "interface", id: (149 << 16), child: 3, item: 12695, name: "Super combat potion(3)" };
  assert.deepEqual((await post("event", { at: 4, text: "Slot", highlights: JSON.stringify([slot]) })).events.find(({ text }) => text === "Slot").highlights, [slot]);
  await post("event-delete", { id: 4 });
  assert.deepEqual(await tools.replay_event({ name: "events", event: marked.id, remove: true }), { removed: 3 });
  await assert.rejects(tools.replay_event({ name: "events", text: "x" }), /Give the worldTick/);
  await assert.rejects(tools.replay_event({ name: "events", text: "x", worldTick: 1e6 }), /has world ticks/);
  await assert.rejects(tools.replay_event({ name: "events", text: "x", worldTick: recording.firstTick, player: "Nobody" }), /not recorded/);
  assert.equal((await tools.replay_event({ name: "events", text: "Later", worldTick: recording.firstTick + 3 })).event, 5);
  assert.deepEqual(await tools.replay_event({ name: "events", event: 5, remove: true }), { removed: 5 });
  assert.equal((await tools.replay_event({ name: "events", text: "Again", worldTick: recording.firstTick })).event, 6, "a number is not used twice");
  assert.match((await post("event", { at: 1, text: " " })).error, /needs a text/);
  assert.match((await post("event-delete", { id: 9 })).error, /no event 9/);
  await post("event-text", { id: 2, text: "Stops eating at 40 hp" });
  await post("event-delete", { id: 6 });
  const mine = await tools.replay_events({ name: "events", by: "person" });
  assert.deepEqual(mine.events.map(({ event, text, player, x, y }) => [event, text, player, x, y]), [[2, "Stops eating at 40 hp", "Someone", 5, 6]]);
  assert.deepEqual(Replays.endpoint(null, ["events", "events"], true).events.map(({ id }) => id), [2, 1]);
  const after = read("events");
  assert.deepEqual([after.streams, after.content], [body.streams, body.content], "the recording itself is untouched");
  assert.equal(Replays.endpoint(null, ["events", "events"], false), undefined);
  assert.equal(Replays.list().find(({ name }) => name === "events").events, undefined);
});

test("a place with nobody near is awake while it is recorded, its effects reach the recording and nobody is in it", async () => {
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
  const edge = new Location(at.x + 38, at.y, 0);
  World.sendLocalGraphics(86, edge);
  made[0].getPacketSender().sendGlobalGraphic({ id: 87 }, edge);
  const { GameObject } = require("../dist/game/entity/impl/object/GameObject");
  new GameObject(1, edge, 10, 0, made[0].getPrivateArea()).performGraphic({ id: 88 });
  const sound = { x: at.x + 38, y: at.y, level: 0, radius: 4, delay: 0, loops: 1, attenuation: 0 };
  require("../dist/game/Sounds").Sounds.playAreaSound({ soundId: 123, ...sound });
  tick(2);
  await Replays.stop("empty");
  tick(1);
  assert.equal(World.isLocationActive(npc.getLocation()), false);
  const { header, streams } = read("empty");
  assert.deepEqual([header.players, header.ticks, streams.length], [[], 5, 1]);
  const scene = Scene.newScene();
  for (const { data } of streams[0]) for (const packet of packets(data)) Scene.apply(scene, packet);
  assert.ok(scene.npcs.has(npc.getIndex()));
  assert.deepEqual([...scene.players.keys()], [World.OBSERVER_INDEX]);
  const { encodeTileSpotAnim, encodeSound } = require("../dist/net/protocol/ClientProtocol");
  for (const id of [86, 87, 88]) {
    const graphic = encodeTileSpotAnim(id, at.x + 38, at.y, 0, 0, 0);
    assert.ok(streams[0].some(({ data }) => data.includes(graphic)), `graphic ${id} at the edge of the area`);
  }
  assert.ok(streams[0].some(({ data }) => data.includes(encodeSound(123, sound))), "area sound at the edge");
  PM.removeNpc(npc);
});

test("sound is recorded, with the song that already plays; without it nothing that sounds is, and the scene is the same", async () => {
  const player = bot("Repsound", 0);
  player.getPacketSender().sendSong(98);
  const kinds = { 131: "sound", 132: "jingle", 133: "song" };
  const heard = (sound) => {
    const ticks = [];
    const recorder = core.recordClient(player, 32, ({ data }) => ticks.push(data), sound);
    tick(2);
    player.getPacketSender().sendSoundEffect(2566, 1, 0, 0);
    player.getPacketSender().sendJingle(90);
    tick(1);
    recorder.stop();
    const found = [];
    let others = 0;
    for (const data of ticks) for (let i = 0; i < data.length;) {
      const length = SERVER_PACKET_LENGTHS[data[i]];
      const head = length === -1 ? 2 : length === -2 ? 3 : 1;
      if (kinds[data[i]]) found.push(kinds[data[i]]); else others++;
      i += head + (length === -1 ? data[i + 1] : length === -2 ? data.readUInt16BE(i + 1) : length);
    }
    return { found, others };
  };
  const loud = heard(true);
  assert.equal(loud.found[0], "song", "the song that was playing");
  assert.ok(loud.found.includes("sound") && loud.found.includes("jingle"));
  const silent = heard(false);
  assert.deepEqual(silent.found, []);
  assert.ok(silent.others > 0);
});

test("a recording is saved when the last recorded player leaves, and only recordings are served", async () => {
  Replays.start(core, { players: [made[0]], range: "client", name: "leaver", maxMinutes: 5 });
  tick(2);
  Replays.playerLeft({ player: made[0] });
  await Replays.settled();
  assert.equal(read("leaver").header.ticks, 2);
  assert.throws(() => Replays.stop(), /Nothing is being recorded/);
  assert.equal(Replays.endpoint(null, ["../secrets"], true), undefined);
  assert.equal(Replays.endpoint(null, ["missing"], true), undefined);
});

test("the game HTTP listener never grants developer access, even behind a loopback proxy", async t => {
  const server = new NetworkBuilder().initialize(0);
  const http = server._server;
  t.after(() => { server.close(); http.close(); });
  await require("node:events").once(http, "listening");
  const base = `http://127.0.0.1:${http.address().port}`;
  for (const headers of [{}, { "X-Real-IP": "203.0.113.5" }, { Forwarded: "for=203.0.113.5" }]) {
    for (const route of ["/api/replays", "/services/replays"]) {
      assert.equal((await fetch(base + route, { headers })).status, 404);
      assert.equal((await fetch(base + route + "/area", { headers })).status, 404);
      assert.equal((await fetch(base + route + "/area/delete", { method: "POST", headers })).status, 404);
    }
  }
  const code = Keys.newCode({ id: "tester", name: "Tester" });
  const url = base + "/services/replays";
  const session = await fetch(url + "/session", { method: "POST", headers: { Authorization: "Bearer " + code } });
  const { key } = await session.json();
  assert.equal((await fetch(url + "?key=" + key)).status, 404);
  const own = await fetch(url, { headers: { Authorization: "Bearer " + key } });
  assert.equal(own.headers.get("cache-control"), "no-store");
  assert.deepEqual(await own.json(), { player: "Tester", replays: [], recording: [] });
  assert.ok(read("area"));

  const previous = process.env.BROWSER_HOST;
  process.env.BROWSER_HOST = "1";
  try {
    const browserServer = new NetworkBuilder().initialize(0);
    const listener = browserServer._server;
    t.after(() => { browserServer.close(); listener.close(); });
    await require("node:events").once(listener, "listening");
    const hosted = `http://127.0.0.1:${listener.address().port}/services/replays`;
    assert.equal((await fetch(hosted, { headers: { Authorization: "Bearer " + key } })).status, 404);
  } finally {
    if (previous === undefined) delete process.env.BROWSER_HOST;
    else process.env.BROWSER_HOST = previous;
  }
});

/** A player at a keyboard: what they type, what the chat says and which pages open. */
function typing(player) {
  const said = [], opened = [];
  const sender = player.getPacketSender();
  const [message, open] = [player.sendMessage, sender.sendUrlOpen];
  player.sendMessage = function (text) { said.push(String(text).replace(/<[^>]+>/g, "")); return message.call(this, text); };
  sender.sendUrlOpen = function (url) { opened.push(url); return open.call(this, url); };
  return {
    opened,
    async saved() { await Replays.settled(); return [...said]; },
    type(text) { said.length = 0; PM.emitCommand({ player, command: text, raw: text, parts: text.split(" "), base: text.split(" ")[0] }); return [...said]; },
    /** The world's turn, and what was said in it. */
    wait(ticks) { said.length = 0; for (let i = 0; i < ticks; i++) { tick(1); } return [...said]; },
    end() { player.sendMessage = message; sender.sendUrlOpen = open; },
  };
}
const ask = (method, path, query = {}, local = false) => {
  const args = [new URLSearchParams(query), path.split("/").filter(Boolean), local];
  return method === "GET" ? Replays.endpoint(...args) ?? 404 : Replays.change(...args).then(result => result ?? 404);
};

test("::record records what the player's client shows until stopped, with a message a minute; hide and a time are options", async () => {
  const me = typing(made[0]);
  assert.match(me.type("record")[0], /^Use ::record start/);
  for (const wrong of ["record start x", "record start 0", "record start 5 5", "record start -5", "record stop now"]) assert.match(me.type(wrong)[0], /^Use ::record start/, wrong);
  assert.match(me.type("record stop")[0], /not recording/);
  assert.match(me.type("record start")[0], /^Recording started\. Type ::record stop/);
  assert.match(me.type("record start")[0], /already recording/);
  assert.deepEqual(me.wait(100), []);
  assert.deepEqual(me.wait(1), ["Recording: 1 minute so far. ::record stop to save it."]);
  assert.match(me.wait(100).join(), /^Recording: 2 minutes so far/);
  me.type("record stop");
  const saved = await me.saved();
  assert.match(saved[0], /^Recording saved as replayone-1 \(2:00\)\.$/);
  assert.equal(read("replayone-1").header.range, "client");
  assert.equal(JSON.stringify(read("replayone-1").header).includes("owner"), false, "whoever gets the file");

  assert.match(me.type("record start 6 hide")[0], /^Recording started for 6 seconds/);
  me.wait(12);
  assert.match((await me.saved())[0], /^Recording saved as replayone-2 \(0:06\)/);
  assert.equal(read("replayone-2").header.ticks, 10);
  me.type("record start hide");
  assert.deepEqual(me.wait(102), []);
  Replays.playerLeft({ player: made[0] });
  await Replays.settled();
  assert.equal(read("replayone-3").header.ticks, 102, "logging out saves it");
  me.end();
});

test("the agent does not stop a player's own recording by leaving the name out, and neither records over the other", async () => {
  const me = typing(made[0]);
  me.type("record start");
  me.wait(1);
  assert.throws(() => Replays.stop(), /Say which/);
  assert.throws(() => Replays.start(core, { players: [made[0]] }), /already being recorded/);
  me.type("record stop");
  Replays.start(core, { players: [made[0]], name: "agents" });
  assert.match(me.type("record start")[0], /being recorded by this server already/);
  assert.match(me.type("record stop")[0], /not recording/);
  me.wait(1);
  await Replays.stop();
  me.end();
});

test("::replays opens the player's own list, with a code that works once; nobody sees or changes another's", async () => {
  const [me, other] = [typing(made[0]), typing(made[1])];
  const keyFor = (who) => {
    who.type("replays");
    return ask("POST", "/session", { code: who.opened.at(-1).match(/^\?replays#([\w-]{32})$/)[1] });
  };
  other.type("record start");
  other.wait(2);
  other.type("record stop");
  await Replays.settled();
  const { key } = await keyFor(me);
  assert.match((await ask("POST", "/session", { code: me.opened[0].split("#")[1] })).error, /expired/, "used");
  assert.match((await ask("POST", "/session", { code: "guess" })).error, /expired/);
  const late = Keys.newCode({ id: "x", name: "x" }, 0);
  assert.equal(Keys.exchange(late, 60_000), undefined, "a minute later");
  const { key: others } = await keyFor(other);

  const mine = ask("GET", "", { key });
  assert.equal(mine.player, "ReplayOne");
  assert.deepEqual(mine.replays.map(({ name }) => name).sort(), ["replayone-1", "replayone-2", "replayone-3", "replayone-4"]);
  assert.equal(mine.replays.some((replay) => "owner" in replay), false);
  assert.deepEqual(ask("GET", "", { key: others }).replays.map(({ name }) => name), ["replaytwo-1"]);
  assert.equal(ask("GET", ""), 404);
  assert.equal(ask("GET", "", { key: "guess" }), 404);
  assert.equal(ask("GET", "", { key: "guess" }, true), 404, "a key that is not one shows the server's own computer no more either");
  assert.ok(ask("GET", "", {}, true).replays.length > 5, "which sees all without");

  for (const path of ["/replaytwo-1", "/replaytwo-1/events", "/two-bots", "/..%2freplaytwo-1"]) assert.equal(ask("GET", path, { key }), 404, path);
  for (const action of ["delete", "rename", "event", "event-text", "event-delete", "stop"]) {
    assert.equal(await ask("POST", `/replaytwo-1/${action}`, { key, to: "stolen", text: "x", at: 0, id: 1 }), 404, action);
    assert.equal(await ask("POST", `/replaytwo-1/${action}`, { to: "stolen", text: "x", at: 0, id: 1 }), 404, `${action} without a key`);
  }
  assert.ok(ask("GET", "/replaytwo-1", { key: others }).bytes > 0);

  assert.equal((await ask("POST", "/replayone-1/event", { key, at: 3, text: "Here" })).events[0].text, "Here");
  assert.deepEqual(await ask("POST", "/replayone-1/rename", { key, to: "My fight" }), { name: "my-fight" });
  assert.equal(ask("GET", "/my-fight/events", { key }).events.length, 1, "still theirs");
  assert.deepEqual(await ask("POST", "/my-fight/delete", { key }), { name: null });
  assert.equal(ask("GET", "", { key }).replays.length, 3);

  me.type("record start");
  me.wait(2);
  assert.deepEqual(ask("GET", "", { key }).recording.map(({ name }) => name), ["replayone-1"]);
  assert.equal(ask("GET", "/replayone-1/live", { key, from: 0 }).info.ticks, 2);
  assert.equal(ask("GET", "/replayone-1/live", { key: others, from: 0 }), 404);
  me.type("replays");
  me.wait(1);
  assert.deepEqual(await ask("POST", "/replayone-1/stop", { key }), { name: "replayone-1" });
  const code = me.opened.at(-1).split("#")[1];
  assert.equal(read("replayone-1").streams[0].some(({ data }) => data.includes(code)), false, "the link is not in the recording");
  for (const typed of [me, other]) typed.end();
});

test("the public content API remains read-only", async () => {
  ContentApi.register("replay-test", () => 1);
  assert.equal(ContentApi.resolve("POST", "/api/replay-test").status, 405);
});

test("a large file is handed out in parts", async () => {
  const name = "two-bots", file = Replays.fileOf(name), before = fs.readFileSync(file);
  fs.writeFileSync(file, Buffer.concat([before, Buffer.alloc(5 * 1024 * 1024, 7)]));
  const parts = [];
  let at = 0;
  for (let part = ask("GET", `/${name}`, { from: 0 }, true); part.data; part = ask("GET", `/${name}`, { from: at }, true)) {
    parts.push(Buffer.from(part.data, "base64"));
    at += parts.at(-1).length;
  }
  assert.equal(parts.length, 3);
  assert.ok(Buffer.concat(parts).equals(fs.readFileSync(file)));
  fs.writeFileSync(file, before);
});

test("area privacy defaults, event cap, expiring keys and personal storage", async () => {
  const area = { fromX: AT.x - 4, toX: AT.x + 4, fromY: AT.y - 4, toY: AT.y + 4 };
  const recording = Replays.start(core, { players: [made[0]], area, name: "private" });
  Replays.playerJoined({ player: made[0] });
  tick(2);
  assert.equal(recording.streams.size, 0);
  for (let i = 0; i < 200; i++) Replays.addEvent("private", { at: 0, text: "test" });
  assert.throws(() => Replays.addEvent("private", { at: 0, text: "one too many" }), /at most 200/);
  const saving = Replays.stop("private");
  assert.match((await Replays.change(new URLSearchParams(), ["private", "delete"], true)).error, /being saved/);
  await saving;
  const key = Keys.exchange(Keys.newCode({ id: "tester", name: "Tester" }, 0), 1);
  const account = Keys.accountOf(key, 2);
  for (let n = 0; n < 10; n++) assert.equal(Keys.allowChange(account, 2), true);
  assert.equal(Keys.allowChange(account, 3), false);
  assert.equal(Keys.allowChange(account, 10002), true);
  assert.equal(Keys.accountOf(key, 1800001), undefined);
  const me = typing(made[0]);
  assert.match(me.type("record start 601")[0], /600 seconds/);
  me.type("record start");
  me.wait(2);
  me.type("record stop");
  await me.saved();
  assert.match(me.type("record start")[0], /storage is full/);
  me.end();
  Replays.expire(Date.now() + 86400000);
  assert.equal(Replays.list().some(file => file.owner), false);
  assert.ok(read("private"));
});

test("personal capture has a concurrency limit and shutdown waits for saves", async () => {
  for (let i = 0; i < 8; i++) {
    const player = bot("Limit" + i, 0);
    Replays.start(core, { players: [player], owner: Replays.keyOf(player), range: "client" });
  }
  assert.throws(() => Replays.start(core, { players: [made[0]], owner: "replayone" }), /busy/);
  tick(2);
  let done;
  Replays.stopAll({ waitUntil: task => { done = task; } });
  assert.ok(done);
  await done;
  assert.equal(Replays.list().filter(file => file.owner).length, 8);
});
