/**
 * Fishing spots move. Wiki (Fishing spots): "they move to a nearby location after a hidden timer
 * expires. Most spots take a minimum of 250 ticks (2.5 minutes) and a maximum of 530 ticks (5.3
 * minutes) to move", sacred and infernal eel spots 100-300 ticks and anglerfish spots 8-830
 * (`moveTicks` on their tools). Rum Deal's squid spots have no tool, and wait longer (`moveTicks` on their
 * site): of the stays on film one ended within 334 ticks and one lasted 1,085 (1440 and 3034); a quest unit
 * fishes them. Spots whose tool is `stationary`, or that move themselves (`spot`:
 * the minnow platform), never move here.
 *
 * Where a spot can go comes from rsprox captures (plugins/skills/data/fishing-spot-sites.json, made by
 * scripts/mine-fishing-spot-sites.mjs): each site is the set of tiles live spots were seen on.
 * A spot jumps (a teleport, never a walk) to a random tile of its site that is neither its own nor
 * held by another fishing spot, except where recordings show spots sharing tiles (SHARED_TILES): 268 of
 * 268 Lumbridge Swamp jumps did so (local 1001517, 1001439, 1001502 and others), with sound 2601 (range 5)
 * at the tile it left (live sends that sound twice on the tick; once is played here).
 *
 * A `still` site is one whose spots stood on their tiles for longer than any spot waits to move: its spots
 * never move, and a session there has no random stop either. A spot on no captured site stays where it is
 * too, but Fishing.plugin keeps its random session stop for it.
 *
 * A session on the spot ends when it moves (Fishing.plugin's spot-tile check), with no message or
 * animation reset, as captured.
 */
const SITES = require("../data/fishing-spot-sites.json").sites;

/** Wiki (Fishing spots): most spots move after 250 to 530 ticks. */
const DEFAULT_MOVE_TICKS = Object.freeze([250, 530]);
/** rsprox captures: a sound at the old tile on the tick a spot moves (sound_area 2601, range 5). */
const MOVE_SOUND = 2601;
const MOVE_SOUND_RANGE = 5;
/** New spots (spawned after boot, an edited map) are picked up this often. */
const SCAN_TICKS = 100;
/**
 * Sites whose spots land on a tile that a spot of another of them holds (rsprox.net; the ticks are such jumps).
 * Where other types share a shore the jumps keep to free tiles: 1,349 of 1,352, all 292 at Catherby.
 */
const CROSS_TYPE_SHARING = [
  // Land's End: 1434 ticks 22849, 23131 and 23457; five spots on five tiles.
  ["0_23_53_saltfish", "0_23_53_rarefish", "0_23_53_memberfish"],
  // Jatizso: 7 of 46 jumps, 1437 ticks 8131, 8663, 8700 and 8986.
  ["0_37_59_lobster", "0_37_59_tuna"],
  // Prifddinas's coast: 7 of 13 jumps, 1437 ticks 17610, 17694, 18012 and 18280; four spots on four tiles.
  ["0_33_52_memberfish", "0_33_52_rarefish"],
  // Gwenith: 8 of 27 jumps, 1437 ticks 16236, 16384, 16960 and 17014.
  ["0_34_53_memberfish", "0_34_53_rarefish"],
];
/** Prifddinas's coast further south: six spots of one type share tiles with each other, 9 of 16 jumps (1440 tick 460). */
const SAME_TYPE_SHARING = ["0_33_51_memberfish"];
/** Site name -> the names of the sites whose spots don't keep it off a tile. */
const SHARED_TILES = new Map([
  ...CROSS_TYPE_SHARING.flatMap((names) => names.map((name) => [name, new Set(names.filter((other) => other !== name))])),
  ...SAME_TYPE_SHARING.map((name) => [name, new Set([name])]),
]);

let api = null;
let toolsOf = () => [];
let spotNames = [];
const tracked = new Map();      // npc -> { site, moveTicks, due }
const known = new Set();        // discovery/enrollment cache, not authoritative tile occupancy
let tick = 0;
let nextScan = 0;

const tileKey = (x, y, z) => `${x},${y},${z}`;

/** Sites by id and tile, and by tile alone (sites of several spot types share tiles). */
const sitesById = new Map();
const sitesByTile = new Map();
for (const site of SITES) {
  for (const [x, y] of site.tiles) {
    sitesById.set(`${site.id}:${tileKey(x, y, site.plane)}`, site);
    const list = sitesByTile.get(tileKey(x, y, site.plane)) ?? [];
    list.push(site);
    sitesByTile.set(tileKey(x, y, site.plane), list);
  }
}

/**
 * The captured site a spot stands on: its own spot type's first; else the best recorded site on
 * that tile, since our spawn ids don't always match live's.
 */
function siteFor(npcId, x, y, z) {
  const own = sitesById.get(`${npcId}:${tileKey(x, y, z)}`);
  if (own) return own;
  const shared = sitesByTile.get(tileKey(x, y, z));
  if (!shared) return null;
  // A `still` site has no jumps.
  return shared.reduce((best, site) => ((site.jumps ?? 0) > (best.jumps ?? 0) ? site : best));
}

function isFishingSpot(npc, names) {
  const name = npc.getDefinition?.()?.getName?.();
  return name != null && names.includes(name);
}

/** [min, max] ticks between moves for a spot's tools, or null when it never moves here. */
function moveTicksFor(tools) {
  if (tools.length === 0 || tools.some((tool) => tool.stationary || tool.spot)) return null;
  return tools.find((tool) => tool.moveTicks)?.moveTicks ?? DEFAULT_MOVE_TICKS;
}

function rollDue([min, max], random = Math.random) {
  return tick + min + Math.floor(random() * (max - min + 1));
}

/** Start tracking a spot: its first move anywhere in its range, so boot doesn't line them up. */
function track(npc, names, random = Math.random) {
  if (known.has(npc) || !isFishingSpot(npc, names)) return;
  known.add(npc);
  if (npc.getPrivateArea?.()) return;
  const at = npc.getLocation();
  const site = siteFor(npc.getId(), at.getX(), at.getY(), at.getZ());
  if (!site) return;
  const moveTicks = site.moveTicks ?? moveTicksFor(toolsOf(npc));
  if (!moveTicks) return;
  tracked.set(npc, { site, moveTicks, due: site.still ? Infinity : rollDue(moveTicks, random) });
}

function scan(names) {
  for (const npc of api.getWorld().getNpcs()) {
    if (npc) track(npc, names);
  }
  for (const npc of known) {
    if (npc.isRegistered && !npc.isRegistered()) {
      known.delete(npc);
      tracked.delete(npc);
    }
  }
}

/** The site's tiles without its own and the held ones, except those held by a spot it was recorded sharing with. */
function freeTiles(npc, site) {
  const current = npc.getLocation();
  const taken = new Set([tileKey(current.getX(), current.getY(), current.getZ())]);
  for (const other of api.getWorld().getNpcs()) {
    if (!other || other === npc || other.isRegistered?.() === false
      || (other.getPrivateArea?.() ?? null) !== (npc.getPrivateArea?.() ?? null)
      || !isFishingSpot(other, spotNames)) continue;
    const at = other.getLocation();
    const otherSite = sitesById.get(`${other.getId()}:${tileKey(at.getX(), at.getY(), at.getZ())}`);
    if (npc.getId() === site.id && SHARED_TILES.get(site.name)?.has(otherSite?.name)) continue;
    if (at.getZ() === site.plane) taken.add(tileKey(at.getX(), at.getY(), at.getZ()));
  }
  return site.tiles.filter(([x, y]) => !taken.has(tileKey(x, y, site.plane)));
}

/** Move one spot now. False when every tile of its site is held. */
function moveSpot(npc, random = Math.random) {
  const state = tracked.get(npc);
  if (!isRelocating(npc)) {
    tracked.delete(npc);
    known.delete(npc);
    return false;
  }
  state.due = rollDue(state.moveTicks, random);
  const free = freeTiles(npc, state.site);
  if (free.length === 0) return false;
  const from = npc.getLocation();
  const [x, y] = free[Math.floor(random() * free.length)];
  api.core.Sounds.playAreaSound({
    soundId: MOVE_SOUND, x: from.getX(), y: from.getY(), level: from.getZ(), radius: MOVE_SOUND_RANGE, source: npc,
  });
  // A telejump snaps it there in view, as captured; a plain move drops it for a tick.
  npc.telejump(new api.core.Location(x, y, from.getZ()));
  api.emitCustomEvent("fishing:spot-moved", { npc, from, to: npc.getLocation() });
  return true;
}

function processSpots(names) {
  tick++;
  if (tick >= nextScan) {
    scan(names);
    // Spawns join the world over the first ticks: look every tick until they're in, then now and then.
    nextScan = tick + (known.size === 0 && tick < SCAN_TICKS ? 1 : SCAN_TICKS);
  }
  for (const [npc, state] of tracked) {
    if (!isRelocating(npc)) {
      tracked.delete(npc);
      known.delete(npc);
      continue;
    }
    if (tick >= state.due) moveSpot(npc);
  }
}

/** True when recordings show where this spot moves, or that it doesn't (so a session on it needs no random stop). */
function isRelocating(npc) {
  return tracked.has(npc) && !npc.getPrivateArea?.() && npc.isRegistered?.() !== false;
}

/** agent:advance-time: bring every spot's move `ms` closer. */
function advanceTime(event) {
  const ticks = Math.floor((event.ms ?? 0) / 600);
  if (ticks <= 0 || tracked.size === 0) return;
  for (const state of tracked.values()) state.due -= ticks;
  event.handledBy?.push?.("Fishing spot movement");
}

/**
 * spotTools(npc): the FishingTools of a spot's options, from Fishing.plugin.
 * names: the NPC names that are fishing spots.
 */
function attach(pluginApi, { spotTools, names }) {
  api = pluginApi;
  toolsOf = spotTools;
  spotNames = names;
  api.getTaskManager().submit(new (class extends api.core.Task {
    constructor() { super(1); }
    execute() { processSpots(names); }
  })());
  api.onCustomEvent("agent:advance-time", advanceTime);
}

/** Tests: forget every tracked spot. */
function reset() {
  tracked.clear();
  known.clear();
  tick = 0;
  nextScan = 0;
}

module.exports = {
  attach, isRelocating, moveSpot, siteFor, moveTicksFor, freeTiles, track, processSpots, advanceTime, reset,
  SITES, DEFAULT_MOVE_TICKS, MOVE_SOUND, MOVE_SOUND_RANGE,
};
