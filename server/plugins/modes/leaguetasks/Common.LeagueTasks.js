/**
 * Shared by the LeagueTasks units: the generated catalog (data/league-tasks.json), the list's
 * cache ids and captured packets (data/league-task-list.json), the hand-written trigger overlay
 * (data/league-task-triggers.json), each league's name and colour (data/leagues.json), a
 * character's league (LeagueMode's `league:profile`) and its completed tasks (LeaguePoints'
 * `league:completed-tasks`). Grid Master's tiles are one more catalog here (GRID_TYPE), so its
 * tiles are completed by the same trigger kinds; its players, completion and progress are asked of
 * the Grid Master plugin by event.
 */
const fs = require("fs");
const path = require("path");

/** The list's saved dropdown filters: filter key -> value (0 = All). */
const FILTERS_ATTRIBUTE = "league:task-filters";
/** Kills credited to open kill tasks: task id -> kills of any NPC the task accepts. */
const KILLS_ATTRIBUTE = "league:task-kills";

/** The catalog of Grid Master's tiles (modes/gridmaster/data/tile-triggers.json): no league's type. */
const GRID_TYPE = 1001;

let api = null;
let core = null;
let data = null;
let leagues = null;
/** League type -> { key, fromCache, hiddenRows (the cache rows a `fromCache` league never had), tasks, slots (list positions), byId }. */
const catalogs = new Map();
/** The named places triggers give (a guild, a dungeon, an island): key -> { name, rects: [minX, minY, maxX, maxY] }. */
let places = {};

function init(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  const dir = path.join(__dirname, "..", "data");
  const read = (name) => JSON.parse(fs.readFileSync(path.join(dir, name), "utf8"));
  data = read("league-task-list.json");
  leagues = read("leagues.json").leagues;
  const catalog = read("league-tasks.json");
  catalog.leagues[1] ??= require("../league/Twisted.LeagueMode").tasks;
  const overlay = read("league-task-triggers.json");
  data.tiers = catalog.tiers;
  places = catalog.places ?? {};
  for (const [type, league] of Object.entries(catalog.leagues)) {
    // A task's completion bit: its place in the list, which is the cache's own position for the
    // league the cache carries (`fromCache`; its list skips the rows not in that league).
    const tasks = league.tasks.map((task, index) => {
      const trigger = overlay[type]?.[task.id] ?? task.trigger ?? null;
      return { ...task, index: Number.isInteger(task.position) ? task.position : index, trigger };
    });
    const slots = tasks.reduce((most, task) => Math.max(most, task.index + 1), 0);
    catalogs.set(Number(type), { key: league.key, fromCache: league.fromCache === true, hiddenRows: league.hiddenRows ?? [], tasks, slots, byId: new Map(tasks.map((task) => [task.id, task])) });
  }
  addGridCatalog(JSON.parse(fs.readFileSync(path.join(dir, "..", "gridmaster", "data", "tile-triggers.json"), "utf8")));
}

/**
 * A tile is one task, or one per deed that completes it (`any`), or one per part of it (`parts`,
 * each setting its own bit). A trigger's reach is a tile's progress: `advance` adds to it.
 */
function addGridCatalog({ tiles, places: gridPlaces }) {
  places = { ...places, ...gridPlaces };
  const tasks = tiles.flatMap(({ tile, name, trigger, any, parts }) => {
    const task = (id, own, bit) => ({ id, index: tile, tile, bit, name, tier: 1, points: 0, trigger: own });
    if (parts) return parts.map((part, bit) => task(`grid-${tile}-${bit}`, part, bit));
    if (any) return any.map((one, index) => task(`grid-${tile}-${index}`, one));
    return [task(`grid-${tile}`, trigger)];
  });
  const progress = (player, each, amount) => api.emitCustomEvent("gridmaster:progress", { player, tile: each.tile, amount, bit: each.bit });
  catalogs.set(GRID_TYPE, {
    key: "gridmaster", fromCache: false, tiers: [], tasks, slots: 0, byId: new Map(tasks.map((task) => [task.id, task])),
    external: {
      completed(player) {
        const query = { player, complete: [], parts: {} };
        api.emitCustomEvent("gridmaster:tiles", query);
        return tasks.filter((task) => query.complete.includes(task.tile) || (task.bit !== undefined && ((query.parts[task.tile] >> task.bit) & 1) === 1)).map((task) => task.id);
      },
      complete: (player, each) => (progress(player, each, Number.MAX_SAFE_INTEGER), true),
      advance: progress,
    },
  });
}

/** The league a character is in (its type), or null for a main character or a league without a catalog. */
function leagueOf(player) {
  const query = { player, league: null };
  api.emitCustomEvent("league:profile", query);
  const type = Number(query.league);
  if (query.league !== null) return catalogs.has(type) && leagues[type] ? type : null;
  const grid = { player, playing: false };
  api.emitCustomEvent("gridmaster:is-playing", grid);
  return grid.playing === true ? GRID_TYPE : null;
}

/** Every league type with a catalog. */
function types() {
  return [...catalogs.keys()];
}

function catalog(type) {
  return catalogs.get(Number(type)) ?? null;
}

function task(type, id) {
  return catalog(type)?.byId.get(String(id)) ?? null;
}

function league(type) {
  return leagues[type] ?? null;
}

/** The ids of the character's completed tasks (LeaguePoints keeps them). */
function completedIds(player) {
  const grid = { player, playing: false };
  api.emitCustomEvent("gridmaster:is-playing", grid);
  if (grid.playing === true) return catalogs.get(GRID_TYPE).external.completed(player);
  const query = { player, ids: [] };
  api.emitCustomEvent("league:completed-tasks", query);
  return Array.isArray(query.ids) ? query.ids : [];
}

/** A tile in a named place: in one of its boxes, on any plane (docs/leagues.md, Tasks). */
function inPlace(key, x, y) {
  return (places[key]?.rects ?? []).some(([minX, minY, maxX, maxY]) => x >= minX && x <= maxX && y >= minY && y <= maxY);
}

/**
 * The map tile a tile stands for: a tile inside the entity's templated instance (a private boss
 * fight, x >= 8192) is the tile of the chunk it copies, so the areas and places a task names (the
 * source map's) apply there too - but only in an instance that opts in with `countsAsSourceMap()`
 * returning true (a private copy of the very place the tasks name, such as the Hueycoatl's arena or
 * Amoxliatl's chamber). Other templates borrow a map square that is not where they are (the
 * Nightmare Zone dream copies the King Black Dragon's lair, in the Wilderness), so their tiles, like
 * any other, are returned as they are.
 */
function sourceTile(entity, x, y, z = 0) {
  const area = entity?.getPrivateArea?.();
  if (typeof area?.getChunk !== "function" || area.countsAsSourceMap?.() !== true) return { x, y };
  const at = new core.Location(x, y, z);
  if (!area.contains?.(at)) return { x, y };
  const localX = x - area.getBaseX();
  const localY = y - area.getBaseY();
  const chunk = area.getChunk(z, localX >> 3, localY >> 3);
  if (!chunk) return { x, y };
  const [fromX, fromY] = core.rotateChunkTile(localX & 7, localY & 7, (4 - chunk.rotation) & 3);
  return { x: chunk.sourceChunkX * 8 + fromX, y: chunk.sourceChunkY * 8 + fromY };
}

/** The DB row id the client reads a task from. */
function rowId(type, index) {
  return data.virtualRowBase + Number(type) * 10000 + index;
}

function tierName(tier) {
  return data.tiers[tier - 1] ?? String(tier);
}

/** The league's colour as the `<col=...>` hex the captured messages use. */
function colourOf(type) {
  return (league(type)?.colour ?? 0xffffff).toString(16).padStart(6, "0").toUpperCase();
}

function message(key, values = {}) {
  return data.messages[key].text.replace(/\{(\w+)\}/g, (match, name) => values[name] ?? match);
}

module.exports = {
  init, leagueOf, types, catalog, task, league, completedIds, rowId, tierName, colourOf, message, inPlace, sourceTile,
  FILTERS_ATTRIBUTE, KILLS_ATTRIBUTE, GRID_TYPE,
  get data() { return data; },
  get api() { return api; },
  get core() { return core; },
  get places() { return places; },
};
