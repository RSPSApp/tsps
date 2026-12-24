// Adds what recordings show of the fishing spots' movement to plugins/skills/data/fishing-spot-sites.json
// (docs/fishing.md, "Spot movement"; read by plugins/skills/fishing/Relocation.Fishing.js).
//
//   <transcript lines> | node scripts/mine-fishing-spot-sites.mjs            # prints what would change
//   <transcript lines> | node scripts/mine-fishing-spot-sites.mjs --write    # writes it
//
// INPUT. RSProx transcripts, each line prefixed with its recording and a colon (as `rg --with-filename` does): the
// files RSProx's TranscribeCommandKt writes, with a `[tick]` header before each tick,
//
//   rg -N --with-filename --glob "*.txt" "^(\[[0-9]+\]\r?$| +\[(add|del|telejump|teleport)\] npc=| +\[rebuild)" <transcripts>
//
// or the text rsprox.com shows, whose lines start with `t<tick>`. A spot's move is a [telejump] or a [teleport], by a
// flag in the packet. RSProx before 23 December 2024 left out where it went (its commit 98739611a): transcribe such a
// file again, or its spots seem to stand still. The recording's name is the file's name without its ending: a number
// is an rsprox.net recording, anything else an rsprox.com one. Leave out Leagues, Deadman, beta and event worlds: this
// script can't tell them. Instances are left out here.
//
// WHICH SPOTS. The ids npc-spawns.json spawns as a "Fishing spot" or "Rod Fishing spot", without NOT_MOVED_HERE.
// So correct a place's spawns first. One id's tiles within a map square of each other are one place.
//
// WHAT MAKES A SITE. A place is added when the recordings show that its spots move:
//   - `jumps`: a spot jumped to another tile in view; or
//   - `moved`: the same spot (its index, within one recording) was next seen on another tile; or
//   - more tiles held a spot than there ever were spots at once.
// A place whose every tile held a spot whenever it was in view, with one of them watched for longer than the
// longest wait between two moves (MAX_MOVE_TICKS), is added as `still`: its spots stand where they are.
// Any other place is printed under "too little to go by" and left out.
//
// ROWS ALREADY THERE stay as they are, since they come from recordings a run may not have. They only gain tiles a
// recording shows them to lack and the spots seen at once, and two rows of one id become one when a spot went from
// a tile of one to a tile of the other.
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath, pathToFileURL } from "node:url";

const SERVER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITES_FILE = path.join(SERVER, "plugins/skills/data/fishing-spot-sites.json");
const SPAWNS_FILE = path.join(SERVER, "data/definitions/npc-spawns.json");
const SPOT_NAMES = new Set(["Fishing spot", "Rod Fishing spot"]);
/** Wiki (Fishing spots): the longest a usual spot waits before it moves, in ticks. */
const MAX_MOVE_TICKS = 530;
/** One id's tiles this close together are one place: a map square. */
const PLACE_REACH = 64;
/** At most this many recordings are named for a new row, those with the most moves first. */
const MAX_RECORDINGS = 10;

/** Spots something else moves, or that never move by their tool (Fishing.plugin.js). */
const NOT_MOVED_HERE = new Set([
  4712, 4713, 4714, // karambwan: `stationary`
  12267, 13329, // the Stranglewood and Civitas illa Fortis: `stationary`
  16338, 16339, 16340, 16341, 16342, 16343, // boat spots
  7730, 7731, 7732, 7733, // Kylie Minnow's platform moves its own
  8523, // aerial fishing (Molch) has its own spots
  635, 3317, 4079, 4080, 4081, 4082, 6731, 9478, // quest and tutorial spots
]);

/** "<file>:<line>". The file may be an absolute Windows path, whose drive has a colon of its own; the line may end in CRLF. */
const INPUT_LINE = /^((?:[A-Za-z]:[\\/])?[^:]*):(.*?)\r?$/;
const NPC_LINE = /\[(add|del|telejump|teleport)\] npc=\(index=(\d+), id=(\S+) \((\d+)\), coord=\((\d+), (\d+), (\d+)\)\)(?:.*?newcoord=\((\d+), (\d+), (\d+)\))?/;
const tileKey = ([x, y]) => `${x},${y}`;
const reach = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
const byTile = (a, b) => a[0] - b[0] || a[1] - b[1];

/** The ids npc-spawns.json spawns as fishing spots. */
export function spotIds(spawns) {
  return new Set(spawns.filter((row) => SPOT_NAMES.has(row.name) && !NOT_MOVED_HERE.has(row.id)).map((row) => row.id));
}

/**
 * Reads transcript lines into looks: one spot on one tile from the tick it came into view or landed there
 * (`jumped`) to the tick it left. Returns { looks: [{ recording, index, id, name, plane, tile, from, to, jumped }] }.
 */
export function createReader(ids) {
  const looks = [];
  let recording = null, tick = 0, instance = false;
  let open = new Map();
  const close = (index, at) => {
    const look = open.get(index);
    if (look) { look.to = at; open.delete(index); }
    return look;
  };
  const closeAll = () => { for (const index of [...open.keys()]) close(index, tick); };
  function start(index, id, name, at, jumped) {
    const look = { recording, index, id, name, plane: at[2], tile: [at[0], at[1]], from: tick, to: tick, jumped };
    looks.push(look);
    open.set(index, look);
  }
  return {
    looks,
    line(raw) {
      const input = INPUT_LINE.exec(raw);
      if (!input) return;
      // win32's basename splits at both kinds of slash.
      const file = path.win32.basename(input[1]).replace(/\.txt$/, "");
      if (file !== recording) { closeAll(); open = new Map(); recording = file; tick = 0; instance = false; }
      const text = input[2];
      const header = /^\[(\d+)\]\s*$/.exec(text) ?? /^t(\d+)\b/.exec(text);
      if (header) tick = Number(header[1]);
      const rebuild = /\[rebuild_(\w+?)(?:_v\d+)?\]/.exec(text);
      if (rebuild) {
        instance = rebuild[1] !== "normal";
        if (instance) closeAll();
      }
      const match = NPC_LINE.exec(text);
      if (!match) return;
      const [, kind, index, name, id, x, y, plane, toX, toY, toPlane] = match;
      const last = close(Number(index), tick);
      if (instance || kind === "del" || !ids.has(Number(id))) return;
      if (kind === "add") start(Number(index), Number(id), name, [Number(x), Number(y), Number(plane)], false);
      else if (toX) start(Number(index), Number(id), name, [Number(toX), Number(toY), Number(toPlane)], last !== undefined);
    },
    end() { closeAll(); return looks; },
  };
}

/** Groups one id's looks into places: tiles within PLACE_REACH of each other. */
function placesOf(looks) {
  const places = [];
  for (const look of looks) {
    const near = places.filter((place) => place.some((other) => reach(other.tile, look.tile) <= PLACE_REACH));
    const joined = [...near.flat(), look];
    for (const place of near) places.splice(places.indexOf(place), 1);
    places.push(joined);
  }
  return places;
}

/** The most spots in view at once. A spot that lands on the tick another leaves isn't counted twice. */
function mostAtOnce(looks) {
  let most = 0;
  for (const recording of new Set(looks.map((look) => look.recording))) {
    const edges = looks.filter((look) => look.recording === recording && look.to > look.from)
      .flatMap((look) => [[look.from, 1], [look.to, -1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    let count = 0;
    for (const [, step] of edges) most = Math.max(most, count += step);
  }
  return most;
}

const median = (sorted) => (sorted[(sorted.length - 1) >> 1] + sorted[sorted.length >> 1]) / 2;

/** What the recordings show of one place. */
export function describePlace(looks) {
  const tiles = [...new Map(looks.map((look) => [tileKey(look.tile), look.tile])).values()].sort(byTile);
  const moves = new Map(), gaps = [], went = [];
  let jumps = 0, moved = 0, watched = 0;
  const spots = Map.groupBy(looks, (look) => `${look.recording}:${look.index}`);
  for (const spot of spots.values()) {
    spot.sort((a, b) => a.from - b.from);
    for (const [n, look] of spot.entries()) {
      watched = Math.max(watched, look.to - look.from);
      const last = spot[n - 1];
      if (!last || tileKey(last.tile) === tileKey(look.tile)) continue;
      if (look.jumped) jumps++; else moved++;
      moves.set(look.recording, (moves.get(look.recording) ?? 0) + 1);
      went.push([last.tile, look.tile]);
      if (last.jumped && look.jumped) gaps.push(look.from - last.from);
    }
  }
  gaps.sort((a, b) => a - b);
  const seen = new Map(looks.map((look) => [look.recording, 0]));
  const recordings = [...(moves.size > 0 ? moves : seen)].sort((a, b) => b[1] - a[1]).slice(0, MAX_RECORDINGS)
    .map(([name]) => (/^(?:rsprox-)?0*(\d+)$/.test(name) ? Number(/(\d+)$/.exec(name)[1]) : name))
    .sort((a, b) => (typeof a === typeof b ? (a < b ? -1 : 1) : typeof a === "number" ? -1 : 1));
  return {
    id: looks[0].id, name: looks[0].name, plane: looks[0].plane, tiles, spots: mostAtOnce(looks), jumps, moved, watched, went, recordings,
    gap: gaps.length > 0 ? { min: gaps[0], max: gaps.at(-1), median: median(gaps), n: gaps.length } : null,
  };
}

/** The row a new place gets, or null when the recordings don't show whether its spots move. */
export function newRow(place) {
  const moves = place.jumps > 0 || place.moved > 0 || place.tiles.length > place.spots;
  if (!moves && place.watched <= MAX_MOVE_TICKS) return null;
  return {
    id: place.id, name: place.name, plane: place.plane, spots: place.spots, tiles: place.tiles,
    ...(moves ? { jumps: place.jumps } : { still: true, watched: place.watched }),
    ...(place.moved > 0 ? { moved: place.moved } : {}),
    ...(place.gap ? { gap: place.gap } : {}),
    recordings: place.recordings,
  };
}

/** Rows of one id a spot was seen to go between, as one row. */
function joinRows(rows) {
  if (rows.length === 1) return { ...rows[0] };
  // Their gaps can't be put together without the recordings: the row with more of them keeps its own.
  const { gap } = rows.reduce((a, b) => ((b.gap?.n ?? 0) > (a.gap?.n ?? 0) ? b : a));
  return {
    id: rows[0].id, name: rows[0].name, plane: rows[0].plane,
    spots: Math.max(...rows.map((row) => row.spots)),
    tiles: rows.flatMap((row) => row.tiles).sort(byTile),
    jumps: rows.reduce((sum, row) => sum + row.jumps, 0),
    ...(gap ? { gap } : {}),
    recordings: [...new Set(rows.flatMap((row) => row.recordings))].sort((a, b) => a - b),
  };
}

/** The sites with what the looks add: { sites, added, changed, undecided }. */
export function mergeSites(sites, looks) {
  let merged = [...sites];
  const added = [], changed = [], undecided = [];
  for (const [, ofId] of [...Map.groupBy(looks, (look) => `${look.id}:${look.plane}`)]) {
    for (const placeLooks of placesOf(ofId)) {
      const place = describePlace(placeLooks);
      const near = merged.filter((site) => site.id === place.id && site.plane === place.plane
        && site.tiles.some((tile) => place.tiles.some((other) => reach(tile, other) <= PLACE_REACH)));
      if (near.length === 0) {
        const row = newRow(place);
        if (row) { merged.push(row); added.push(row); } else undecided.push(place);
        continue;
      }
      if (near.some((site) => site.still)) {
        // A recording that shows it moving after all is for a person to look at.
        if (newRow(place)?.jumps !== undefined) undecided.push(place);
        continue;
      }
      // Which row a tile belongs to: the one that lists it, else the one a spot came from or went to.
      const rowOf = (tile) => near.find((site) => site.tiles.some((other) => tileKey(other) === tileKey(tile)));
      const crossed = near.length > 1 && place.went.some(([a, b]) => rowOf(a) && rowOf(b) && rowOf(a) !== rowOf(b));
      if (near.length > 1 && !crossed) { undecided.push(place); continue; }
      const row = joinRows(near);
      const known = new Set(row.tiles.map(tileKey));
      const news = place.tiles.filter((tile) => !known.has(tileKey(tile)));
      if (near.length === 1 && news.length === 0 && place.spots <= row.spots) continue;
      row.tiles = [...row.tiles, ...news].sort(byTile);
      row.spots = Math.max(row.spots, place.spots);
      merged = merged.filter((site) => !near.includes(site));
      merged.push(row);
      changed.push({ row, news, joined: near.length });
    }
  }
  merged.sort((a, b) => a.id - b.id || a.plane - b.plane || byTile(a.tiles[0], b.tiles[0]));
  return { sites: merged, added, changed, undecided };
}

/** The file's own layout, one site a line. A row that didn't change keeps its text (`lines`: row -> text). */
export function print(comment, sites, lines = new Map()) {
  const rows = sites.map((site) => `  ${lines.get(site) ?? JSON.stringify(site)}`);
  return `{\n "$comment": ${JSON.stringify(comment)},\n "sites": [\n${rows.join(",\n")}\n ]\n}\n`;
}

async function main() {
  const text = fs.readFileSync(SITES_FILE, "utf8");
  const file = JSON.parse(text);
  const rowLines = text.split("\n").filter((line) => line.startsWith("  {")).map((line) => line.trim().replace(/,$/, ""));
  const lines = new Map(file.sites.map((site, n) => [site, rowLines[n]]));
  const reader = createReader(spotIds(JSON.parse(fs.readFileSync(SPAWNS_FILE, "utf8"))));
  for await (const line of readline.createInterface({ input: process.stdin, crlfDelay: Infinity })) reader.line(line);
  const looks = reader.end();
  if (looks.length === 0) {
    console.error("No fishing spot in the input: nothing changed. See INPUT at the top of this script.");
    process.exitCode = 1;
    return;
  }
  const { sites, added, changed, undecided } = mergeSites(file.sites, looks);
  const line = (row) => `${row.id} ${row.name}: ${row.spots} spots, ${row.tiles.length} tiles`;
  console.log(`${new Set(looks.map((look) => look.recording)).size} recordings, ${looks.length} looks at a spot`);
  console.log(`\nadded (${added.length})`);
  for (const row of added) console.log(`  ${line(row)}, ${row.still ? `still for ${row.watched} ticks` : `${row.jumps} jumps, ${row.moved ?? 0} moved out of view`}`);
  console.log(`\nchanged (${changed.length})`);
  for (const { row, news, joined } of changed) console.log(`  ${line(row)}${joined > 1 ? `, ${joined} rows joined` : ""}, new tiles ${JSON.stringify(news)}`);
  console.log(`\ntoo little to go by (${undecided.length})`);
  for (const place of undecided) console.log(`  ${line(place)}, watched ${place.watched} ticks at most, tiles ${JSON.stringify(place.tiles)}`);
  if (process.argv.includes("--write")) fs.writeFileSync(SITES_FILE, print(file.$comment, sites, lines));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await main();
