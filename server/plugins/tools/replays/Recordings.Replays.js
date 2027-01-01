// Recordings of players to watch in the game client (docs/replays.md): files in exports/replays, made with ::record
// (Commands.Replays.js) or the agent MCP's replay_* tools, and opened in the client, also while they are still being recorded.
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
const Keys = require("./Keys.Replays");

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
const PERSONAL_BYTES = 16 * 1024 * 1024;
const MAX_EVENTS = 200;
const DAY = 24 * 60 * 60 * 1000;
const LIMIT_CHECK_MS = 5000;
/** A file is handed out this much at a time: one answer holds up the game no longer than that takes. */
const PART_BYTES = 2 * 1024 * 1024;
const MAX_EVENT_TEXT = 200;
const MAX_HIGHLIGHTS = 20;
const MAX_HIGHLIGHT_NAME = 80;
/** The client draws no more at once: core's recordArea refuses a place that reaches further from its middle than half of this. */
const MAX_AREA_TILES = 97;
/** Where an interface highlight with only an item looks. */
const INVENTORY_COMPONENT = 149 << 16;

/** name -> Recording */
const running = new Map();
const personal = new Map();
const saving = new Set();
const areas = new Set();
const pending = new Map();
let cleanupTimer;

// Reserve both names during a rename, including while the filesystem yields to the game.
async function exclusive(names, work) {
  if (names.some(name => pending.has(name))) throw new Error("Replay is being saved. Try again shortly.");
  const task = Promise.resolve().then(work);
  for (const name of names) pending.set(name, task);
  try { return await task; }
  finally { for (const name of names) pending.delete(name); }
}

const settled = () => Promise.allSettled([...pending.values()]);

/** Saved replays, as the list shows them, by name; `owner` is the account that made it with ::record. It is not in the file. */
const known = new Map();

const folder = () => path.join(process.env.VISION_EXPORT_DIR || path.resolve(__dirname, "../../../../exports"), "replays");
const fileOf = (name) => path.join(folder(), `${name}${EXTENSION}`);
const headerOf = (name) => path.join(folder(), `${name}.json`);
const keyOf = (player) => player.getUsername().toLowerCase();

function slug(text) {
  return String(text).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50).replace(/-+$/, "");
}

/** A name nothing has yet: a second "inferno" is "inferno-2". With `numbered` the first has a number too. */
function freeName(wanted, numbered = false) {
  const base = slug(wanted) || "replay";
  const taken = (name) => fs.existsSync(fileOf(name)) || running.has(name) || pending.has(name);
  if (!numbered && !taken(base)) return base;
  let number = numbered ? 1 : 2;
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

/** Writes a replay's file and, beside it, what the list shows of it and whose it is. */
async function write(header, body, owner) {
  const json = Buffer.from(JSON.stringify(header));
  const length = Buffer.alloc(4);
  length.writeUInt32BE(json.length);
  const parts = [length, json, ...body];
  const bytes = parts.reduce((total, part) => total + part.length, 0);
  if (owner && bytes > PERSONAL_BYTES) throw new Error("Replay exceeds the file size limit");
  const { content, blocks, streams, present, events, nextEvent, ...listed } = header;
  const saved = { ...listed, bytes, owner };
  const file = fileOf(header.name);
  const metadata = headerOf(header.name);
  await fs.promises.mkdir(folder(), { recursive: true });
  try {
    await fs.promises.writeFile(file + ".tmp", parts);
    await fs.promises.writeFile(metadata + ".tmp", JSON.stringify(saved));
    // Publish ownership before the file becomes readable.
    await fs.promises.rename(metadata + ".tmp", metadata);
    await fs.promises.rename(file + ".tmp", file);
  } finally {
    await Promise.all([file, metadata].map(path => fs.promises.rm(path + ".tmp", { force: true })));
  }
  known.set(header.name, saved);
  return saved;
}

class Recording {
  constructor(core, { name, world, area, perspectives = false, followOutside = false, players, range, sound = true, maxMinutes = Infinity, owner, onSaved }) {
    this.core = core;
    this.name = name;
    this.world = world;
    /** Part of the world: the place itself is recorded, and whoever comes into it; with `followOutside` also after they leave it. */
    this.area = area;
    this.perspectives = perspectives;
    this.followOutside = followOutside;
    /** Lower-case names wanted, without `world` or `area`. */
    this.wanted = new Set(players.map(keyOf));
    this.range = range;
    /** The account whose own recording it is. */
    this.owner = owner;
    /** Told what was saved, however it ended. */
    this.onSaved = onSaved;
    this.sound = sound;
    this.tickMs = core.GameConstants.GAME_ENGINE_PROCESSING_CYCLE_RATE;
    this.maxTicks = Math.ceil(Math.round(maxMinutes * 60000) / this.tickMs);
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
    this.rawBytes = 0;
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
    return this.world || (this.area ? this.perspectives && inside(this.area, player.getLocation()) : this.wanted.has(keyOf(player)));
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
    this.rawBytes += head.length + data.length;
  }

  /** Packed off the game's thread. */
  closeBlock() {
    const block = { end: this.open[this.open.length - 1].at + 1, raw: joined(this.open), packed: null };
    this.open = [];
    this.openBytes = 0;
    this.blocks.push(block);
    block.done = new Promise(resolve => zlib.zstdCompress(block.raw, SMALL, (error, packed) => {
      block.error = error;
      block.packed = packed;
      if (!error) block.raw = null;
      resolve();
    }));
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
    this.full = this.owner ? this.rawBytes >= PERSONAL_BYTES / 2 : bytes >= MAX_BYTES;
    if (this.ticks >= this.maxTicks || this.full) this.saveQuietly();
  }

  /** Ends the recording and writes its files; null when nothing had been recorded yet. */
  save() {
    if (!running.delete(this.name)) return null;
    personal.delete(this.owner);
    areas.delete(this);
    clearInterval(this.timer);
    for (const stream of this.all()) stream.recorder?.stop();
    if (this.ticks === 0) return null;
    if (this.open.length) this.closeBlock();
    if (this.owner) saving.add(this.owner);
    return exclusive([this.name], async () => {
      await Promise.all(this.blocks.map(block => block.done));
      const blocks = this.blocks.map(block => {
        if (block.error) throw block.error;
        return block.packed;
      });
      const saved = await write({ ...this.header(), content: this.content.length, blocks: blocks.map(block => block.length) }, [this.content, ...blocks], this.owner);
      this.onSaved?.(saved, this.full === true);
      return saved;
    }).finally(() => saving.delete(this.owner));
  }

  saveQuietly() {
    const task = this.save();
    task?.catch(error => {
      console.error("[replays] could not save", this.name, error);
      this.onSaved?.(null);
    });
    return task;
  }
}

/** Starts a recording of `players` (Player objects); `world` and `area` also take in who comes later. */
function start(core, { players, world = false, area, name, numbered, ...options }) {
  if (area) {
    area = normalized(area);
    if (!options.perspectives) players = [];
  }
  if (options.owner) {
    if (saving.has(options.owner) || personal.size + saving.size >= 8) throw new Error("The recorder is busy. Try again later.");
    const files = list().filter(file => file.owner);
    if (files.length + personal.size + saving.size >= 64 || files.filter(file => file.owner === options.owner).length >= 5)
      throw new Error("Replay storage is full. Download and delete old files with ::replays.");
    options.maxMinutes = Math.min(options.maxMinutes ?? 10, 10);
  }
  // Named players only: "all" and an area pass over who is in another recording.
  if (!world && !area) for (const player of players) {
    if (player.getSession().isRecorded()) throw new Error(`${player.getUsername()} is already being recorded: stop that recording first`);
  }
  const fallback = `${world ? "world" : area ? "area" : players[0].getUsername()}-${new Date().toISOString().slice(0, 16)}`;
  const recording = new Recording(core, { ...options, name: freeName(name ?? fallback, numbered), world, area, players });
  running.set(recording.name, recording);
  if (recording.owner) personal.set(recording.owner, recording);
  if (area && recording.perspectives) areas.add(recording);
  return recording;
}

/** The one recording the agent can mean without a name: not one that a player started for themselves. */
function onlyOne() {
  const recordings = [...running.values()].filter(({ owner }) => !owner);
  return recordings.length === 1 ? recordings[0] : undefined;
}

function stop(name) {
  const recording = name === undefined ? onlyOne() : running.get(slug(name));
  if (recording) return recording.save();
  throw new Error(running.size ? `Say which recording to stop: ${[...running.keys()].join(", ")}` : "Nothing is being recorded");
}

function readInfo(name) {
  try { return JSON.parse(fs.readFileSync(headerOf(name), "utf8")); } catch { return undefined; }
}

/** Every saved recording, newest first. Only what is new in the folder is read: the page asks this every other second. */
function list() {
  const names = new Set(fs.existsSync(folder()) ? fs.readdirSync(folder())
    .filter((file) => file.endsWith(EXTENSION) && NAME.test(file.slice(0, -EXTENSION.length)))
    .map((file) => file.slice(0, -EXTENSION.length)) : []);
  for (const name of known.keys()) if (!names.has(name)) known.delete(name);
  for (const name of names) {
    const info = known.has(name) ? undefined : readInfo(name);
    if (info) known.set(name, info);
  }
  return [...known.values()].sort((a, b) => String(b.recordedAt).localeCompare(String(a.recordedAt)));
}

function remove(name) {
  fs.rmSync(fileOf(name), { force: true });
  fs.rmSync(headerOf(name), { force: true });
  known.delete(name);
}

/** The name is in the file as well: whoever gets the file sees it. */
async function rename(name, wanted) {
  const to = slug(wanted);
  if (!to) throw new Error("A name needs a letter or a number");
  if (to === name) return to;
  if (fs.existsSync(fileOf(to)) || running.has(to)) throw new Error(`There is already a replay named ${to}`);
  return exclusive([name, to], async () => {
    const { header, body } = await readSaved(name);
    await write({ ...header, name: to }, [body], ownerOf(name));
    remove(name);
    return to;
  });
}

/** The account whose own recording this is, under way or saved. */
const ownerOf = (name) => running.has(name) ? running.get(name).owner : (known.get(name) ?? (saved(name) ? readInfo(name) : undefined))?.owner;

const saved = (name) => name !== undefined && NAME.test(name) && fs.existsSync(fileOf(name));

async function readSaved(name) {
  const file = await fs.promises.readFile(fileOf(name));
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
  return exclusive([name], async () => {
    const { header, body } = await readSaved(name);
    header.events ??= [];
    header.nextEvent ??= 1;
    const result = work(header);
    await write(header, [body], ownerOf(name));
    return result;
  });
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
    if (replay.events.length >= MAX_EVENTS) throw new Error(`A replay can have at most ${MAX_EVENTS} events`);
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

/** A part of the file, in base64; `version` is another one when the file changed since. */
function part(name, from) {
  const file = fs.openSync(fileOf(name), "r");
  try {
    const { size, mtimeMs } = fs.fstatSync(file);
    const data = Buffer.alloc(Math.max(0, Math.min(PART_BYTES, size - from)));
    fs.readSync(file, data, 0, data.length, from);
    return { data: data.toString("base64"), bytes: size, version: `${size}-${mtimeMs}` };
  } finally {
    fs.closeSync(file);
  }
}

/**
 * Who asks: the loopback agent listener serves all recordings, a player with a key from ::replays (Keys.Replays.js) what they
 * recorded themselves, anyone else nothing. A key counts also on that computer: it asks for the player's own.
 */
function reader(query, local) {
  const key = query?.get("key");
  const account = key ? Keys.accountOf(key) : undefined;
  if (key ? !account : !local) return undefined;
  return { account, mayUse: (name) => !account || ownerOf(name) === account.id };
}

/** Whose it is, is for the server alone. */
const shown = ({ owner, ...info }) => info;

/**
 * GET /services/replays: { replays, recording, player }, the list, what is being recorded now and whose list it is. GET /services/replays/<name>?from=<byte>:
 * { data, bytes, version }, a part of the file in base64. GET /services/replays/<name>/live?from=<tick>: a recording under way, from that tick on.
 * GET /services/replays/<name>/events: { events }, as the agent can add some while the replay is watched. See `reader` for who gets what.
 */
function endpoint(query, segments, local) {
  const { account, mayUse } = reader(query, local) ?? {};
  if (!mayUse) return undefined;
  if (segments.length === 0) {
    return {
      replays: list().filter(({ name }) => mayUse(name)).map(shown), player: account?.name,
      recording: [...running.values()].filter(({ name }) => mayUse(name)).map((recording) => recording.info()),
    };
  }
  const [name, what] = segments;
  if (!mayUse(name)) return undefined;
  const from = Math.max(0, Math.trunc(Number(query?.get("from"))) || 0);
  if (what === "live") return running.get(name)?.live(from);
  if (what === "events") return running.has(name) || saved(name) ? { events: eventsOf(name) } : undefined;
  return what === undefined && saved(name) ? part(name, from) : undefined;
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
 * POST /services/replays/session (Bearer code): { key }, for the code ::replays put in the page's address.
 * POST /services/replays/<name>/delete, /rename?to=<name> or /stop, from the page with the list: the replay's name now, or what was wrong.
 * /event, /event-text and /event-delete: see EVENT_CHANGES.
 */
async function change(query, [name, action], local) {
  if (name === "session" && action === undefined) {
    const key = Keys.exchange(query.get("code"));
    return key ? { key } : { error: "This link has expired" };
  }
  const access = reader(query, local);
  if (!access?.mayUse(name)) return undefined;
  if (access.account && !Keys.allowChange(access.account)) return { error: "Too many edits. Try again in a few seconds." };
  if (pending.has(name)) return { error: "Replay is being saved. Try again shortly." };
  try {
    if (Object.hasOwn(EVENT_CHANGES, action ?? "") && (running.has(name) || saved(name))) {
      await EVENT_CHANGES[action](name, query);
      return { events: eventsOf(name) };
    }
    if (action === "stop" && running.has(name)) return { name: (await stop(name))?.name ?? null };
    if (!saved(name)) return undefined;
    if (action === "rename") return { name: await rename(name, query.get("to")) };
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

/** Each tick, before it is recorded: who comes into a recorded area is recorded, and with `followOutside` stays so wherever they go: a death ends in Lumbridge. */
function playerMoved({ player }) {
  for (const recording of areas) {
    if (recording.wants(player)) recording.join(player);
    else if (!recording.followOutside) recording.leave(player);
  }
}

/** The stream of a player who leaves ends; a recording with nobody left to follow is saved. */
function playerLeft({ player }) {
  for (const recording of [...running.values()]) recording.leave(player);
}

function expire(now = Date.now()) {
  for (const file of list()) {
    if (file.owner && !pending.has(file.name) && Date.parse(file.recordedAt) + DAY <= now) remove(file.name);
  }
}

function startCleanup() {
  clearInterval(cleanupTimer);
  const clean = () => {
    try { expire(); } catch (error) { console.error("[replays] cleanup failed", error); }
  };
  clean();
  cleanupTimer = setInterval(clean, 60_000);
  cleanupTimer.unref();
}

function stopAll({ waitUntil } = {}) {
  clearInterval(cleanupTimer);
  for (const recording of [...running.values()]) recording.saveQuietly();
  waitUntil?.(settled());
}

function recordingOf(player) {
  return personal.get(keyOf(player));
}

/** The replay meant, running or saved; without a name the one that is being recorded. */
function named(name) {
  const found = name === undefined ? onlyOne()?.name ?? "" : slug(name);
  if (running.has(found) || saved(found)) return found;
  throw new Error(name === undefined ? "Say which replay: replay_list has their names" : `There is no replay named ${name}`);
}

/** Its header: of a recording under way, as far as it is. */
const infoOf = (name) => running.get(name)?.info() ?? savedHeader(name);

module.exports = {
  MAX_AREA_TILES, MAX_EVENT_TEXT, MAX_HIGHLIGHTS,
  endpoint, change, settled, startCleanup, expire, playerJoined, playerMoved, playerLeft, stopAll,
  start, stop, list, running, recordingOf, named, infoOf, fileOf, inside, normalized, keyOf, eventsOf, addEvent, changeEvent,
};
