// Recordings of players to watch in the game client (docs/replays.md): files in exports/replays, made with the replay_* tools and
// opened at <client>/?replay (all of them) or <client>/?replay=<name>, also while they are still being recorded.
//
// A recording holds a stream for each recorded player: what a client watching that player would have been sent, tick by
// tick (core's ClientRecorder), so the client plays it with the code it plays the game with. A recording of an area has one more
// (`overview`): the place itself, seen by nobody. The file:
//   header length (u32 BE), header JSON, the custom content (gzip), then the blocks (zstd each) in the header's order.
//   A block is a minute of everyone together, as players near each other are sent much the same. It is entries, in the order of
//   the ticks: stream (u16 BE: place in the header's `players`, or OVERVIEW), tick since the recording began (u32 BE), start flag
//   (u8), length (u32 BE), bytes. Stream POSITIONS (header `positions`) says where each recorded player stood at each tick.
// Format 1 kept each stream apart, in gzip chunks; the client still reads it.
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const { clientUrl, exportsRoot } = require("./Vision.AgentMcp");

const FORMAT = 2;
const EXTENSION = ".tsreplay";
const NAME = /^[a-z0-9][a-z0-9-]{0,59}$/;
const OVERVIEW = 0xffff;
/** The stream of where the recorded players stood, for the map: each entry is place (u16), x (u16), y (u16), level (u8). */
const POSITIONS = 0xfffe;
/** A block ends after a minute, or sooner when it is this large: the client unpacks a whole one at a time. */
const BLOCK_TICKS = 100;
const BLOCK_BYTES = 16 * 1024 * 1024;
/** Finds what is the same anywhere in a block. */
const packing = (level) => ({ params: {
  [zlib.constants.ZSTD_c_compressionLevel]: level,
  [zlib.constants.ZSTD_c_windowLog]: 25,
  [zlib.constants.ZSTD_c_enableLongDistanceMatching]: 1,
} });
const SMALL = packing(9);
/** For who watches live: made on the game's thread. */
const FAST = packing(1);
/** One answer to who watches live holds about this much; they ask on from there. */
const LIVE_BYTES = 8 * 1024 * 1024;
// A recording lives in memory until it stops: both limits end it by themselves.
const MAX_BYTES = 200 * 1024 * 1024;
const LIMIT_CHECK_MS = 5000;
const MAX_EVENT_TEXT = 200;
const MAX_HIGHLIGHTS = 20;
const MAX_HIGHLIGHT_NAME = 80;
/** The client draws no more at once: core's recordArea refuses a place that reaches further from its middle than half of this. */
const MAX_AREA_TILES = 97;
/** Where an interface highlight with only an item looks. */
const INVENTORY_COMPONENT = 149 << 16;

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
  constructor(player, place) {
    this.player = player;
    /** The number of the stream in the file; a player's is given with their first tick. */
    this.place = place;
    this.recorder = null;
    /** When it was recorded, as ticks: from, until, from, until, ... */
    this.present = [];
  }
}

const joined = (entries) => Buffer.concat(entries.flatMap(({ parts }) => parts));

/** Writes a replay's file and, beside it, what the list shows of it. */
function write(header, body) {
  const json = Buffer.from(JSON.stringify(header));
  const length = Buffer.alloc(4);
  length.writeUInt32BE(json.length);
  const file = Buffer.concat([length, json, ...body]);
  fs.mkdirSync(folder(), { recursive: true });
  // Whole or not at all: this also replaces a recording by itself with another event.
  fs.writeFileSync(`${fileOf(header.name)}.tmp`, file);
  fs.renameSync(`${fileOf(header.name)}.tmp`, fileOf(header.name));
  const { content, blocks, streams, present, events, nextEvent, ...listed } = header;
  const saved = { ...listed, bytes: file.length };
  fs.writeFileSync(headerOf(header.name), JSON.stringify(saved));
  return saved;
}

class Recording {
  constructor(core, { name, world, area, followOutside = true, players, range, sound = true, maxMinutes }) {
    this.core = core;
    this.name = name;
    this.world = world;
    /** Part of the world: the place itself is recorded, and whoever comes into it; with `followOutside` also after they leave it. */
    this.area = area;
    this.followOutside = followOutside;
    /** Lower-case names wanted, without `world` or `area`. */
    this.wanted = new Set(players.map(keyOf));
    this.range = range;
    this.sound = sound;
    this.tickMs = core.GameConstants.GAME_ENGINE_PROCESSING_CYCLE_RATE;
    this.maxTicks = Math.ceil((maxMinutes * 60000) / this.tickMs);
    this.startedAt = new Date().toISOString();
    /** The world's own tick number of the first recorded tick. */
    this.firstTick = null;
    this.ticks = 0;
    this.content = null;
    /** Lower-case name -> Stream */
    this.streams = new Map();
    /** The streams' players, by place. */
    this.players = [];
    /** { end: the tick after its last, raw or packed } */
    this.blocks = [];
    /** The entries of the block under way: { at, parts }. */
    this.open = [];
    this.openBytes = 0;
    /** Moments the agent or the person marked: { id, at (tick since the recording began), text, by, player, x, y, level }. */
    this.events = [];
    this.nextEvent = 1;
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
    const stream = new Stream(null, OVERVIEW);
    stream.recorder = this.core.recordArea(centre, Math.max(toX - centre.x, toY - centre.y), (tick) => this.add(stream, tick), this.sound);
    this.content = zlib.gzipSync(stream.recorder.content());
    return stream;
  }

  add(stream, { tick, start, data }) {
    this.firstTick ??= tick;
    const at = tick - this.firstTick;
    if (this.open.length && at !== this.open[this.open.length - 1].at
      && (at - this.open[0].at >= BLOCK_TICKS || this.openBytes >= BLOCK_BYTES)) this.closeBlock();
    if (stream.place === undefined) {
      stream.place = this.players.length;
      this.players.push(stream);
    }
    if (stream.present[stream.present.length - 1] === at) stream.present[stream.present.length - 1] = at + 1;
    else stream.present.push(at, at + 1);
    this.ticks = Math.max(this.ticks, at + 1);
    this.push(stream.place, at, start, data);
    const tile = stream.actor?.getLocation();
    if (!tile) return;
    const where = Buffer.alloc(7);
    where.writeUInt16BE(stream.place, 0);
    where.writeUInt16BE(tile.getX(), 2);
    where.writeUInt16BE(tile.getY(), 4);
    where[6] = tile.getZ();
    // Each entry stands by itself, so every one is a start.
    this.push(POSITIONS, at, true, where);
  }

  push(place, at, start, data) {
    const head = Buffer.alloc(11);
    head.writeUInt16BE(place, 0);
    head.writeUInt32BE(at, 2);
    head[6] = start ? 1 : 0;
    head.writeUInt32BE(data.length, 7);
    this.open.push({ at, parts: [head, data] });
    this.openBytes += head.length + data.length;
  }

  /** Packed off the game's thread. */
  closeBlock() {
    const block = { end: this.open[this.open.length - 1].at + 1, raw: joined(this.open), packed: null };
    this.open = [];
    this.openBytes = 0;
    this.blocks.push(block);
    zlib.zstdCompress(block.raw, SMALL, (error, packed) => {
      if (error || !block.raw) return;
      block.packed = packed;
      block.raw = null;
    });
  }

  all() {
    return this.overview ? [...this.streams.values(), this.overview] : [...this.streams.values()];
  }

  /** What the list shows. */
  info() {
    return {
      format: FORMAT, name: this.name, players: this.players.map((stream) => stream.player), world: this.world, area: this.area,
      overview: this.overview !== null, positions: true, range: this.range, sound: this.sound,
      tickMs: this.tickMs, ticks: this.ticks, worldTick: this.firstTick, recordedAt: this.startedAt,
    };
  }

  /** For who plays it, too: when each player was there, and the events. */
  header() {
    return { ...this.info(), present: this.players.map((stream) => stream.present), events: this.events, nextEvent: this.nextEvent };
  }

  /** What was recorded from this tick on, to watch before it is saved. `ticks` is how far it goes; a block can begin earlier. */
  live(from) {
    if (this.ticks === 0) return undefined;
    const blocks = [];
    const answer = (ticks) => ({
      info: { ...this.header(), ticks }, content: from === 0 ? this.content.toString("base64") : undefined,
      blocks: blocks.map((block) => block.toString("base64")),
    });
    let bytes = 0;
    for (const { end, raw, packed } of this.blocks) {
      if (end <= from) continue;
      blocks.push(packed ?? zlib.zstdCompressSync(raw, FAST));
      bytes += blocks[blocks.length - 1].length;
      if (bytes >= LIVE_BYTES) return answer(end);
    }
    const fresh = this.open.filter(({ at }) => at >= from);
    if (fresh.length) blocks.push(zlib.zstdCompressSync(joined(fresh), FAST));
    return answer(this.ticks);
  }

  join(player) {
    const key = keyOf(player);
    if (this.streams.get(key)?.recorder || player.getSession().isRecorded()) return;
    const stream = this.streams.get(key) ?? new Stream(player.getUsername(), undefined);
    stream.actor = player;
    stream.recorder = this.core.recordClient(player, this.range === "client" ? null : this.range, (tick) => this.add(stream, tick), this.sound);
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
    const bytes = this.blocks.reduce((sum, { raw, packed }) => sum + (packed ?? raw).length, this.openBytes);
    if (this.ticks >= this.maxTicks || bytes >= MAX_BYTES) this.saveQuietly();
  }

  /** Ends the recording and writes its files; null when nothing had been recorded yet. */
  save() {
    running.delete(this.name);
    clearInterval(this.timer);
    for (const stream of this.all()) stream.recorder?.stop();
    if (this.ticks === 0) return null;
    if (this.open.length) this.closeBlock();
    const blocks = this.blocks.map(({ raw, packed }) => packed ?? zlib.zstdCompressSync(raw, SMALL));
    return write({ ...this.header(), content: this.content.length, blocks: blocks.map((block) => block.length) }, [this.content, ...blocks]);
  }

  saveQuietly() {
    try { this.save(); } catch (error) { console.error("[replays] could not save", this.name, error); }
  }
}

/** Starts a recording of `players` (Player objects); `world` and `area` also take in who comes later. */
function start(core, { players, world = false, area, followOutside, range, sound, name, maxMinutes }) {
  if (area) area = normalized(area);
  // Named players only: "all" and an area pass over who is in another recording.
  if (!world && !area) for (const player of players) {
    if (player.getSession().isRecorded()) throw new Error(`${player.getUsername()} is already being recorded: stop that recording first`);
  }
  const fallback = `${world ? "world" : area ? "area" : players[0].getUsername()}-${new Date().toISOString().slice(0, 16)}`;
  const recording = new Recording(core, { name: freeName(name ?? fallback), world, area, followOutside, players, range, sound, maxMinutes });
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

function remove(name) {
  fs.rmSync(fileOf(name), { force: true });
  fs.rmSync(headerOf(name), { force: true });
}

/** The name is in the file as well: whoever gets the file sees it. */
function rename(name, wanted) {
  const to = slug(wanted);
  if (!to) throw new Error("A name needs a letter or a number");
  if (to === name) return to;
  if (fs.existsSync(fileOf(to)) || running.has(to)) throw new Error(`There is already a replay named ${to}`);
  const { header, body } = readSaved(name);
  write({ ...header, name: to }, [body]);
  remove(name);
  return to;
}

const saved = (name) => name !== undefined && NAME.test(name) && fs.existsSync(fileOf(name));

function readSaved(name) {
  const file = fs.readFileSync(fileOf(name));
  const bodyAt = 4 + file.readUInt32BE(0);
  return { header: JSON.parse(file.toString("utf8", 4, bodyAt)), body: file.subarray(bodyAt) };
}

/** Without the recording behind it, which can be large. */
function savedHeader(name) {
  const file = fs.openSync(fileOf(name), "r");
  try {
    const length = Buffer.alloc(4);
    fs.readSync(file, length, 0, 4, 0);
    const json = Buffer.alloc(length.readUInt32BE(0));
    fs.readSync(file, json, 0, json.length, 4);
    return JSON.parse(json.toString("utf8"));
  } finally {
    fs.closeSync(file);
  }
}

const byTime = (a, b) => a.at - b.at || a.id - b.id;

function eventsOf(name) {
  return [...(running.get(name) ?? savedHeader(name)).events ?? []].sort(byTime);
}

/** Changes the events of a recording under way, or of a saved replay in its file. */
function changeEvents(name, work) {
  const recording = running.get(name);
  if (recording) return work(recording);
  const { header, body } = readSaved(name);
  header.events ??= [];
  header.nextEvent ??= 1;
  const result = work(header);
  write(header, [body]);
  return result;
}

function eventText(text) {
  const trimmed = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!trimmed) throw new Error("An event needs a text");
  return trimmed.slice(0, MAX_EVENT_TEXT);
}

/** What an event points out in the world, as the client's ReplayHighlight; undefined for nothing. */
function highlightsOf(list, core) {
  if (!Array.isArray(list) || list.length === 0) return undefined;
  if (list.length > MAX_HIGHLIGHTS) throw new Error(`An event highlights at most ${MAX_HIGHLIGHTS} things`);
  const checked = list.map((wanted) => {
    const { kind } = wanted ?? {};
    const name = typeof wanted?.name === "string" ? wanted.name.trim().slice(0, MAX_HIGHLIGHT_NAME) || undefined : undefined;
    const [id, x, y, level] = ["id", "x", "y", "level"].map((key) => Number.isInteger(wanted?.[key]) && wanted[key] >= 0 ? wanted[key] : undefined);
    const placed = x !== undefined && y !== undefined;
    if (kind === "npc" && name) return { kind, name, id, x, y };
    if (kind === "player" && name) return { kind, name, x, y };
    if (kind === "object" && id !== undefined && placed) return { kind, id, name, x, y, level };
    if (kind === "tile" && placed) return { kind, x, y, level };
    if (kind === "interface") return interfaceHighlight(wanted, name, id, core);
    throw new Error("A highlight is an npc or a player with its name, an object with its id, x and y, a tile with its x and y, or a part of the interface");
  });
  // Without the keys that were not given.
  return JSON.parse(JSON.stringify(checked));
}

/** A component of the interface by number (from the page) or by name (the agent), one of its slots, or the slots holding an item. */
function interfaceHighlight(wanted, name, id, core) {
  const [child, item] = [wanted.child, wanted.item].map((value) => Number.isInteger(value) && value >= 0 ? value : undefined);
  const component = typeof wanted.component === "string" ? wanted.component : undefined;
  const found = component === undefined ? id ?? (item === undefined ? undefined : INVENTORY_COMPONENT) : core?.CacheDefinitions.getComponentId(component);
  if (!Number.isInteger(found)) {
    throw new Error(component === undefined ? "An interface highlight needs a component (like orbs:healthbutton) or an item" : `There is no component ${component}`);
  }
  const label = name ?? (item === undefined ? undefined : core?.ItemDefinition.forId(item)?.getName()) ?? component ?? `Interface ${found >>> 16}`;
  return { kind: "interface", id: found, name: String(label).slice(0, MAX_HIGHLIGHT_NAME), child, item };
}

/** Its number is its own for good: "look at event 3" stays true when others come or go. */
function addEvent(name, { at, text, highlights, ...details }, core) {
  const event = { text: eventText(text), ...details, highlights: highlightsOf(highlights, core) };
  return changeEvents(name, (replay) => {
    const added = { id: replay.nextEvent++, at: Math.max(0, Math.min(replay.ticks - 1, at)), ...event };
    replay.events.push(added);
    return added;
  });
}

/** Another text or other highlights, or without either: gone. */
function changeEvent(name, id, { text, highlights } = {}, core) {
  const wanted = text === undefined ? undefined : eventText(text);
  const pointed = highlightsOf(highlights, core);
  return changeEvents(name, (replay) => {
    const event = replay.events.find((other) => other.id === id);
    if (!event) throw new Error(`There is no event ${id} in ${name}`);
    if (wanted === undefined && highlights === undefined) replay.events.splice(replay.events.indexOf(event), 1);
    if (wanted !== undefined) event.text = wanted;
    if (highlights !== undefined) event.highlights = pointed;
    return event;
  });
}

/**
 * GET /api/replays: { replays, recording }, the list and what is being recorded now. GET /api/replays/<name>: { data }, the file in
 * base64. GET /api/replays/<name>/live?from=<tick>: a recording under way, from that tick on. GET /api/replays/<name>/events:
 * { events }, as the agent can add some while the replay is watched. Only for this computer: a recording holds what its player saw, private messages included.
 */
function endpoint(query, segments, local) {
  if (!local) return undefined;
  if (segments.length === 0) return { replays: list(), recording: [...running.values()].map((recording) => recording.info()) };
  const [name, part] = segments;
  if (part === "live") return running.get(name)?.live(Math.max(0, Math.trunc(Number(query?.get("from"))) || 0));
  if (part === "events") return running.has(name) || saved(name) ? { events: eventsOf(name) } : undefined;
  return saved(name) ? { data: fs.readFileSync(fileOf(name)).toString("base64") } : undefined;
}

/** The person's own events, from the page: the events there are now. */
const EVENT_CHANGES = {
  event: (name, query) => addEvent(name, {
    at: whole(query, "at") ?? 0, text: query.get("text"), by: "person",
    player: query.get("player")?.slice(0, 40) || undefined, x: whole(query, "x"), y: whole(query, "y"), level: whole(query, "level"),
    highlights: JSON.parse(query.get("highlights") ?? "[]"),
  }),
  "event-text": (name, query) => changeEvent(name, whole(query, "id"), { text: query.get("text") ?? "" }),
  "event-delete": (name, query) => changeEvent(name, whole(query, "id")),
};

function whole(query, key) {
  const number = Number(query.get(key) ?? NaN);
  return Number.isFinite(number) ? Math.trunc(number) : undefined;
}

/**
 * POST /api/replays/<name>/delete, /rename?to=<name> or /stop, from the page with the list: the replay's name now, or what was wrong.
 * /event, /event-text and /event-delete: see EVENT_CHANGES.
 */
function change(query, [name, action]) {
  try {
    if (Object.hasOwn(EVENT_CHANGES, action ?? "") && (running.has(name) || saved(name))) {
      EVENT_CHANGES[action](name, query);
      return { events: eventsOf(name) };
    }
    if (action === "stop" && running.has(name)) return { name: stop(name)?.name ?? null };
    if (!saved(name)) return undefined;
    if (action === "rename") return { name: rename(name, query.get("to")) };
    if (action !== "delete") return undefined;
    remove(name);
    return { name: null };
  } catch (error) {
    return { error: error.message };
  }
}

function playerJoined({ player }) {
  for (const recording of running.values()) if (recording.wants(player)) recording.join(player);
}

/** Each tick: who comes into a recorded area is recorded, and with `followOutside` stays so wherever they go: a death ends in Lumbridge. */
function playerMoved({ player }) {
  for (const recording of running.values()) {
    if (!recording.area) continue;
    if (recording.wants(player)) recording.join(player);
    else if (!recording.followOutside) recording.leave(player);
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
      + "last of the named players logs out, or after maxMinutes. Several can run at once: start one for each player for separate files. "
      + "Give the person the returned link right away: it shows the recording live, and the saved replay later.",
    {
      area: z.object({
        fromX: z.number().int(), fromY: z.number().int(), toX: z.number().int(), toY: z.number().int(),
        level: z.number().int().min(0).max(3).optional(),
      }).optional().describe(`Instead of players: a place of at most ${MAX_AREA_TILES} by ${MAX_AREA_TILES} tiles. Everything there is recorded from start to stop, also with no player near, and everyone who comes there `
        + "from their own view too, interface included, from then until they log out (see followOutside). Its NPCs are awake as with a player near. level: the floor (default: seen from 0, players of every floor)."),
      followOutside: z.boolean().default(true).describe("With area: players stay recorded after they leave it (a death ends in Lumbridge). "
        + "false records them only while they are in it: a smaller file, without what they do elsewhere."),
      players: z.union([z.literal("all"), z.array(z.string().min(1).max(12)).min(1).max(200)]).optional()
        .describe("Usernames of online players or bots, or \"all\": everyone in the world, also who logs in later (each costs the server as much as a connected client)."),
      range: z.union([z.literal("client"), z.number().int().min(1).max(64)]).default(32)
        .describe("What is recorded around each player: \"client\" what their own client sees (15 tiles), or a number of tiles, also what the player does not see."),
      sound: z.boolean().default(true).describe("Sound effects, jingles and music, as each recorded player hears them (a player who muted the game gives a silent replay). "
        + "Adds very little to the file. false: a silent replay."),
      name: z.string().min(1).max(50).optional().describe("Name in the list and the link, e.g. inferno-zuk (default: player and time)."),
      maxMinutes: z.number().int().min(1).max(240).default(120).describe("The recording saves itself after this long."),
    },
    async ({ players, area, ...options }) => {
      if (!players === !area) throw new Error("Give either players or area");
      const world = players === "all";
      const chosen = area || world ? everyone().filter((player) => !area || inside(normalized(area), player.getLocation()))
        : [...new Set(players.map(online))];
      const recording = start(core, { ...options, world, area, players: chosen });
      return { recording: recording.name, area: recording.area, players: [...recording.streams.values()].map((stream) => stream.player), range: recording.range, sound: recording.sound, link: linkOf(recording.name) };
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

  /** The replay a tool means: without a name the one that is being recorded. */
  const replayNamed = (name) => {
    const found = name === undefined && running.size === 1 ? [...running.keys()][0] : slug(name ?? "");
    if (running.has(found) || saved(found)) return found;
    throw new Error(name === undefined ? "Say which replay: replay_list has their names" : `There is no replay named ${name}`);
  };
  const described = (name, { worldTick, tickMs }, { id, at, by, ...event }) => ({
    event: id, by, worldTick: worldTick + at, seconds: Math.round((at * tickMs) / 1000), ...event, link: `${linkOf(name)}&event=${id}`,
  });
  const infoOf = (name) => running.get(name)?.info() ?? savedHeader(name);
  const replayName = z.string().optional().describe("The replay's name; not needed when only one is being recorded.");

  tool(
    "replay_event",
    "Mark a moment of a replay as an event on its timeline, during the recording or later, so the person can jump to it and you can both refer to it by its number. "
      + "Mark what matters (a phase, a death, something that looks wrong), not everything: a full timeline helps nobody. "
      + "With highlight, NPCs, players, objects and tiles get an outline in the world, and parts of the recorded player's interface (with player) on their screen, when the person opens the event: point at what your text is about. "
      + "An event can be a bug report: after you fix it, make a new recording and mark the same moment, as an old replay keeps showing the old behaviour. "
      + "With event: change the text or the highlights of that one, or remove it. Give the person the returned link: it opens the replay at the event.",
    {
      name: replayName,
      text: z.string().min(1).max(MAX_EVENT_TEXT).optional().describe("What happens, short: \"Healer stops eating\"."),
      worldTick: z.number().int().optional().describe("The world tick it happened on (default, while recording: now)."),
      player: z.string().optional().describe("The recorded player it is about: the link opens on them."),
      highlight: z.array(z.object({
        kind: z.enum(["npc", "player", "object", "tile", "interface"]),
        name: z.string().optional().describe("Of the npc or player. Of an interface part: what to call it."),
        component: z.string().optional().describe("Interface: its component, e.g. orbs:healthbutton."),
        child: z.number().int().optional().describe("Interface: the slot in the component."),
        item: z.number().int().optional().describe("Interface: every slot with this item id; without a component, in the inventory."),
        id: z.number().int().optional().describe("The object's id, or the npc's index in the world. An npc without one is the nearest of that name to x, y, or to the player of the event."),
        x: z.number().int().optional(),
        y: z.number().int().optional(),
        level: z.number().int().optional(),
      })).max(MAX_HIGHLIGHTS).optional().describe("What to outline: an npc or player by name, an object by id, x and y, a tile by x and y, a part of the interface by component or item (needs player on the event). With event it replaces what was there; [] clears it."),
      event: z.number().int().optional().describe("The number of an existing event to change."),
      remove: z.boolean().default(false).describe("With event: remove it."),
    },
    async ({ name, text, worldTick, player, highlight, event, remove: gone }) => {
      const replay = replayNamed(name);
      const recording = running.get(replay);
      const info = infoOf(replay);
      if (event !== undefined) {
        if (!gone && text === undefined && highlight === undefined) throw new Error("Give the new text or highlight, or remove: true");
        const changed = changeEvent(replay, event, gone ? undefined : { text, highlights: highlight }, core);
        return gone ? { removed: event } : described(replay, info, changed);
      }
      if (info.ticks === 0) throw new Error("Nothing is recorded yet: try again after the next tick");
      if (worldTick === undefined && !recording) throw new Error("Give the worldTick: this replay is not being recorded any more");
      // The tick that runs now is recorded at its end.
      const at = worldTick === undefined ? info.ticks - 1 : worldTick - info.worldTick;
      if (at < 0 || at > info.ticks) throw new Error(`${replay} has world ticks ${info.worldTick} to ${info.worldTick + info.ticks - 1}`);
      const who = player === undefined ? undefined : info.players.find((other) => other.toLowerCase() === player.toLowerCase());
      if (player !== undefined && !who) throw new Error(`${player} is not recorded in ${replay}`);
      const tile = who && worldTick === undefined ? core.World.getPlayerByName(who)?.getLocation() : undefined;
      return described(replay, info, addEvent(replay, {
        at, text, highlights: highlight, by: "agent", player: who, x: tile?.getX(), y: tile?.getY(), level: tile?.getZ(),
      }, core));
    }
  );

  tool(
    "replay_events",
    "The events on a replay's timeline, yours (by \"agent\") and the person's (by \"person\"), by time. Read it when the person points to an event (\"look at event 3\") or says "
      + "they placed some: the text is their note, which can be a bug they want fixed (you do not get the picture; after a fix make a new recording with an event at that moment),  player and x, y, level are who they followed and where that player stood, highlights the npcs (id is the index in the world), players, objects, tiles and parts of the interface (id is the component, group << 16 | child) they pointed at. The world tick is the one other tools and logs report.",
    { name: replayName, by: z.enum(["agent", "person"]).optional().describe("Only these.") },
    async ({ name, by }) => {
      const replay = replayNamed(name);
      const info = infoOf(replay);
      return { replay, events: eventsOf(replay).filter((event) => !by || event.by === by).map((event) => described(replay, info, event)) };
    }
  );

  tool("replay_list", "The saved replays, and what is being recorded now, with their links: a recording can be watched live.", {}, async () => ({
    replays: list().map((replay) => ({ ...replay, link: linkOf(replay.name) })),
    recording: [...running.values()].map(({ name, world, area, streams, ticks, firstTick }) =>
      ({ name, world, area, players: [...streams.values()].map((stream) => stream.player), ticks, worldTick: firstTick, link: linkOf(name) })),
    allReplays: `${clientUrl()}/?replay`,
  }));
}

module.exports = Object.assign(registerReplayTools, { endpoint, change, playerJoined, playerMoved, playerLeft, stopAll, start, stop, list });
