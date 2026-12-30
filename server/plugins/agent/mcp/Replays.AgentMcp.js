// Recordings of players to watch in the game client (docs/replays.md): files in exports/replays, made with the replay_* tools and
// opened at <client>/?replay (all of them) or <client>/?replay=<name>.
//
// A recording holds a stream for each recorded player: what a client watching that player would have been sent, tick by
// tick (core's ClientRecorder), so the client plays it with the code it plays the game with. A recording of an area has one more,
// the last (`overview`): the place itself, seen by nobody. The file:
//   header length (u32 BE), header JSON, the custom content (gzip), then every stream's chunks (gzip each) in the header's order.
//   A chunk is ticks: number since the recording began (u32 BE), start flag (u8), length (u32 BE), bytes.
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const { clientUrl, exportsRoot } = require("./Vision.AgentMcp");

const FORMAT = 1;
const EXTENSION = ".tsreplay";
const NAME = /^[a-z0-9][a-z0-9-]{0,59}$/;
/** Ticks packed together: a minute. Until then they wait uncompressed. */
const CHUNK_TICKS = 100;
// A recording lives in memory until it stops: both limits end it by themselves.
const MAX_BYTES = 200 * 1024 * 1024;
const LIMIT_CHECK_MS = 5000;
/** The client draws no more at once: core's recordArea refuses a place that reaches further from its middle than half of this. */
const MAX_AREA_TILES = 97;

/** name -> Recording */
const running = new Map();

const folder = () => path.join(exportsRoot(), "replays");
const fileOf = (name) => path.join(folder(), `${name}${EXTENSION}`);
const headerOf = (name) => path.join(folder(), `${name}.json`);
const linkOf = (name) => `${clientUrl()}/?replay=${name}`;
const keyOf = (player) => player.getUsername().toLowerCase();

function slug(text) {
  return String(text).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50).replace(/-+$/, "");
}

/** A name nothing has yet: a second "inferno" is "inferno-2". */
function freeName(wanted) {
  const base = slug(wanted) || "replay";
  const taken = (name) => fs.existsSync(fileOf(name)) || running.has(name);
  if (!taken(base)) return base;
  let number = 2;
  while (taken(`${base}-${number}`)) number++;
  return `${base}-${number}`;
}

function inside(area, tile) {
  const [x, y] = [tile.getX(), tile.getY()];
  return x >= area.fromX && x <= area.toX && y >= area.fromY && y <= area.toY && (area.level === undefined || area.level === tile.getZ());
}

/** The area with its corners in order, its middle tile and how far it reaches from there. */
function normalized({ fromX, fromY, toX, toY, level }) {
  const area = { fromX: Math.min(fromX, toX), fromY: Math.min(fromY, toY), toX: Math.max(fromX, toX), toY: Math.max(fromY, toY), level };
  if (Math.max(area.toX - area.fromX, area.toY - area.fromY) >= MAX_AREA_TILES) {
    throw new Error(`An area is at most ${MAX_AREA_TILES} by ${MAX_AREA_TILES} tiles: record a larger one as several areas`);
  }
  return area;
}

/** One player's stream. It goes on when the player logs in, or enters the area, again. */
class Stream {
  constructor(player) {
    this.player = player;
    this.ticks = 0;
    this.chunks = [];
    this.pending = [];
    this.recorder = null;
  }

  add(at, start, data) {
    const head = Buffer.alloc(9);
    head.writeUInt32BE(at, 0);
    head[4] = start ? 1 : 0;
    head.writeUInt32BE(data.length, 5);
    this.pending.push(head, data);
    if (++this.ticks % CHUNK_TICKS === 0) this.pack();
  }

  /** Off the game's thread: with many players their chunks fill on the same tick. */
  pack() {
    const chunk = { raw: Buffer.concat(this.pending), packed: null };
    this.pending = [];
    this.chunks.push(chunk);
    zlib.gzip(chunk.raw, (error, packed) => {
      if (error || !chunk.raw) return;
      chunk.packed = packed;
      chunk.raw = null;
    });
  }

  packed() {
    if (this.pending.length) {
      this.chunks.push({ raw: Buffer.concat(this.pending), packed: null });
      this.pending = [];
    }
    return this.chunks.map((chunk) => chunk.packed ?? zlib.gzipSync(chunk.raw));
  }

  bytes() {
    return this.chunks.reduce((sum, chunk) => sum + (chunk.packed ?? chunk.raw).length, 0)
      + this.pending.reduce((sum, part) => sum + part.length, 0);
  }
}

class Recording {
  constructor(core, { name, world, area, players, range, maxMinutes }) {
    this.core = core;
    this.name = name;
    this.world = world;
    /** Part of the world: the place itself is recorded, and whoever comes into it, from then on. */
    this.area = area;
    /** Lower-case names wanted, without `world` or `area`. */
    this.wanted = new Set(players.map(keyOf));
    this.range = range;
    this.tickMs = core.GameConstants.GAME_ENGINE_PROCESSING_CYCLE_RATE;
    this.maxTicks = Math.ceil((maxMinutes * 60000) / this.tickMs);
    this.startedAt = new Date().toISOString();
    /** The world's own tick number of the first recorded tick. */
    this.firstTick = null;
    this.ticks = 0;
    this.content = null;
    this.streams = new Map();
    /** The place itself, with `area`. */
    this.overview = area ? this.recordPlace(area) : null;
    for (const player of players) this.join(player);
    this.timer = setInterval(() => this.check(), LIMIT_CHECK_MS);
    this.timer.unref?.();
  }

  wants(player) {
    return this.world || (this.area ? inside(this.area, player.getLocation()) : this.wanted.has(keyOf(player)));
  }

  recordPlace({ fromX, fromY, toX, toY, level = 0 }) {
    const centre = { x: (fromX + toX) >> 1, y: (fromY + toY) >> 1, level };
    const stream = new Stream(null);
    stream.recorder = this.core.recordArea(centre, Math.max(toX - centre.x, toY - centre.y), (tick) => this.add(stream, tick));
    this.content = zlib.gzipSync(stream.recorder.content());
    return stream;
  }

  add(stream, { tick, start, data }) {
    this.firstTick ??= tick;
    const at = tick - this.firstTick;
    this.ticks = Math.max(this.ticks, at + 1);
    stream.add(at, start, data);
  }

  all() {
    return this.overview ? [...this.streams.values(), this.overview] : [...this.streams.values()];
  }

  join(player) {
    const key = keyOf(player);
    if (this.streams.get(key)?.recorder || player.getSession().isRecorded()) return;
    const stream = this.streams.get(key) ?? new Stream(player.getUsername());
    stream.recorder = this.core.recordClient(player, this.range === "client" ? null : this.range, (tick) => this.add(stream, tick));
    this.content ??= zlib.gzipSync(stream.recorder.content());
    this.streams.set(key, stream);
  }

  leave(player) {
    const stream = this.streams.get(keyOf(player));
    if (!stream?.recorder) return;
    stream.recorder.stop();
    stream.recorder = null;
    if (!this.world && !this.area && ![...this.streams.values()].some((other) => other.recorder)) this.saveQuietly();
  }

  check() {
    let bytes = 0;
    for (const stream of this.all()) bytes += stream.bytes();
    if (this.ticks >= this.maxTicks || bytes >= MAX_BYTES) this.saveQuietly();
  }

  /** Ends the recording and writes its files; null when nothing had been recorded yet. */
  save() {
    running.delete(this.name);
    clearInterval(this.timer);
    for (const stream of this.all()) stream.recorder?.stop();
    const streams = this.all().filter((stream) => stream.ticks > 0);
    if (streams.length === 0) return null;
    const packed = streams.map((stream) => stream.packed());
    const listed = {
      format: FORMAT, name: this.name, players: streams.flatMap((stream) => stream.player ?? []), world: this.world, area: this.area,
      overview: this.overview !== null, range: this.range,
      tickMs: this.tickMs, ticks: this.ticks, worldTick: this.firstTick, recordedAt: this.startedAt,
    };
    const json = Buffer.from(JSON.stringify({
      ...listed, content: this.content.length, streams: packed.map((chunks) => chunks.map((chunk) => chunk.length)),
    }));
    const length = Buffer.alloc(4);
    length.writeUInt32BE(json.length);
    const file = Buffer.concat([length, json, this.content, ...packed.flat()]);
    fs.mkdirSync(folder(), { recursive: true });
    fs.writeFileSync(fileOf(this.name), file);
    const saved = { ...listed, bytes: file.length };
    fs.writeFileSync(headerOf(this.name), JSON.stringify(saved));
    return saved;
  }

  saveQuietly() {
    try { this.save(); } catch (error) { console.error("[replays] could not save", this.name, error); }
  }
}

/** Starts a recording of `players` (Player objects); `world` and `area` also take in who comes later. */
function start(core, { players, world = false, area, range, name, maxMinutes }) {
  if (area) area = normalized(area);
  // Named players only: "all" and an area pass over who is in another recording.
  if (!world && !area) for (const player of players) {
    if (player.getSession().isRecorded()) throw new Error(`${player.getUsername()} is already being recorded: stop that recording first`);
  }
  const fallback = `${world ? "world" : area ? "area" : players[0].getUsername()}-${new Date().toISOString().slice(0, 16)}`;
  const recording = new Recording(core, { name: freeName(name ?? fallback), world, area, players, range, maxMinutes });
  running.set(recording.name, recording);
  return recording;
}

function stop(name) {
  const recording = name === undefined && running.size === 1 ? [...running.values()][0] : running.get(slug(name ?? ""));
  if (recording) return recording.save();
  throw new Error(running.size ? `Say which recording to stop: ${[...running.keys()].join(", ")}` : "Nothing is being recorded");
}

/** Every saved recording, newest first. */
function list() {
  if (!fs.existsSync(folder())) return [];
  return fs.readdirSync(folder())
    .filter((file) => file.endsWith(EXTENSION) && NAME.test(file.slice(0, -EXTENSION.length)))
    .flatMap((file) => {
      try { return [JSON.parse(fs.readFileSync(headerOf(file.slice(0, -EXTENSION.length)), "utf8"))]; } catch { return []; }
    })
    .sort((a, b) => String(b.recordedAt).localeCompare(String(a.recordedAt)));
}

/**
 * GET /api/replays: the list. GET /api/replays/<name>: { data }, the file in base64. Only for this computer: a recording holds
 * what its player saw, private messages included.
 */
function endpoint(_query, segments, local) {
  if (!local) return undefined;
  if (segments.length === 0) return { replays: list() };
  const [name] = segments;
  if (!NAME.test(name) || !fs.existsSync(fileOf(name))) return undefined;
  return { data: fs.readFileSync(fileOf(name)).toString("base64") };
}

function playerJoined({ player }) {
  for (const recording of running.values()) if (recording.wants(player)) recording.join(player);
}

/** Each tick: who comes into a recorded part of the world is recorded, and stays so wherever they go: a death ends in Lumbridge. */
function playerMoved({ player }) {
  for (const recording of running.values()) {
    if (recording.area && recording.wants(player)) recording.join(player);
  }
}

/** The stream of a player who leaves ends; a recording with nobody left to follow is saved. */
function playerLeft({ player }) {
  for (const recording of [...running.values()]) recording.leave(player);
}

function stopAll() {
  for (const recording of [...running.values()]) recording.saveQuietly();
}

function registerReplayTools(ctx) {
  const { core, tool, z } = ctx;
  const online = (username) => {
    const found = core.World.getPlayerByName(username);
    if (!found) throw new Error(`${username} is not online`);
    return found;
  };
  const everyone = () => {
    const players = [];
    core.World.getPlayers().forEach((player) => { if (player) players.push(player); });
    return players;
  };

  tool(
    "replay_start",
    "Start recording online players or bots, a place, or everyone in the world as one replay: a small file the person opens in the game client, where they switch between "
      + "the recorded players (and the overview of a place), pause, change speed, jump in time, fly a free camera and follow anyone. Prefer it to vision_clip to show "
      + "a fight or a bot script. Recording changes nothing for the players or their scripts. Ends with replay_stop, when the "
      + "last of the named players logs out, or after maxMinutes. Several can run at once: start one for each player for separate files.",
    {
      area: z.object({
        fromX: z.number().int(), fromY: z.number().int(), toX: z.number().int(), toY: z.number().int(),
        level: z.number().int().min(0).max(3).optional(),
      }).optional().describe(`Instead of players: a place of at most ${MAX_AREA_TILES} by ${MAX_AREA_TILES} tiles. Everything there is recorded from start to stop, also with no player near, and everyone who comes there `
        + "from their own view too, interface included, from then until they log out, also after they leave (a death ends in Lumbridge). Its NPCs are awake as with a player near. level: the floor (default: seen from 0, players of every floor)."),
      players: z.union([z.literal("all"), z.array(z.string().min(1).max(12)).min(1).max(200)]).optional()
        .describe("Usernames of online players or bots, or \"all\": everyone in the world, also who logs in later (each costs the server as much as a connected client)."),
      range: z.union([z.literal("client"), z.number().int().min(1).max(64)]).default(32)
        .describe("What is recorded around each player: \"client\" what their own client sees (15 tiles), or a number of tiles, also what the player does not see."),
      name: z.string().min(1).max(50).optional().describe("Name in the list and the link, e.g. inferno-zuk (default: player and time)."),
      maxMinutes: z.number().int().min(1).max(240).default(120).describe("The recording saves itself after this long."),
    },
    async ({ players, area, ...options }) => {
      if (!players === !area) throw new Error("Give either players or area");
      const world = players === "all";
      const chosen = area || world ? everyone().filter((player) => !area || inside(normalized(area), player.getLocation()))
        : [...new Set(players.map(online))];
      const recording = start(core, { ...options, world, area, players: chosen });
      return { recording: recording.name, area: recording.area, players: [...recording.streams.values()].map((stream) => stream.player), range: recording.range };
    }
  );

  tool(
    "replay_stop",
    "Stop a recording and save the replay. Give the person the returned link: it opens the replay in the game client, no login needed.",
    { name: z.string().optional().describe("The recording's name from replay_start; not needed when only one runs.") },
    async ({ name }) => {
      const saved = stop(name);
      if (!saved) throw new Error("Nothing was recorded: stopped before the next tick");
      return { ...saved, seconds: Math.round((saved.ticks * saved.tickMs) / 1000), file: fileOf(saved.name), link: linkOf(saved.name),
        allReplays: `${clientUrl()}/?replay` };
    }
  );

  tool("replay_list", "The saved replays with their links, and what is being recorded now.", {}, async () => ({
    replays: list().map((replay) => ({ ...replay, link: linkOf(replay.name) })),
    recording: [...running.values()].map(({ name, world, area, streams, ticks, firstTick }) =>
      ({ name, world, area, players: [...streams.values()].map((stream) => stream.player), ticks, worldTick: firstTick })),
    allReplays: `${clientUrl()}/?replay`,
  }));
}

module.exports = Object.assign(registerReplayTools, { endpoint, playerJoined, playerMoved, playerLeft, stopAll, start, stop, list });
