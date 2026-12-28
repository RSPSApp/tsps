"use strict";

// Travel planning shared by the agent MCP's travel_to and the SDK's actions.walkTo: routes over the
// server's collision on every floor, joined by the live game's transports (doors, stairs, ladders,
// shortcuts, boats ...) from plugins/agent/data/transports.json (scripts/import-shortest-path.cjs)
// and closed doors on the map, with each transport's requirements checked for the player; and the
// click a transport takes (the loc or NPC near its origin, and the option).
const path = require("node:path");
const { searchTravel, goalSealed, SEALED_TILES, stepsFrom, toLegs, indexTransports, unmetRequirements, key, BLOCKED } = require("../../../agent/mcp/TravelRoutes.AgentMcp");
const { clientWorld, tile, npcDefinitionFor } = require("../mirror/ClientWorld.PlayerSdk");
const Messages = require("../write/Messages.PlayerSdk");
const Quests = require("../mirror/ClientQuests.PlayerSdk");
const Areas = require("./TravelAreas.PlayerSdk");

const DATA_FILE = path.join(__dirname, "..", "..", "..", "agent", "data", "transports.json");
// Transports are clicked from their origin tile; their loc or NPC is this close.
const CLICK_RADIUS = 10;
// A hop over one loc: a plant or a wall of one or two tiles between its ends.
const SHORT_HOP = 3;
// The plants a player cuts a way through; each is a stump for some ticks after.
const CUT_THROUGH = /^chop[- ]down (jungle (bush|tree)|dead tree)$/i;
// A way taken by walking into it: nothing to click, only the next tile towards the far side, and whoever steps on it is taken through
// (the Temple of Light's beam).
const WALK_INTO = /^walk-into (.+)$/i;
// How long a coarse "no way" (and the full search's answer after it) is given again for a player and goal.
const NOWHERE_MS = 60 * 1000;
// New areas the coarse search may build when planning runs in one go (queries.planTravel, travel_to): it holds the game tick, so past
// this the single search answers (bounded) instead. Spread over ticks (actions.planRoute, walkTo) the coarse search uses the whole map
// (review #9192: the first goal out of reach built most of it, 10 s in one tick).
const SYNC_NEW_AREAS = 400;
// How much of a worker's map square, and of the rows a player lacks something for, is worked out before the time is looked at again.
const SQUARE_COLUMNS = 8;
const LACKING_ROWS = 1000;
const LACKING_GROUPS = 20;
// What NPC boats offer before a quest renames the option (Travel -> "Port Sarim").
const TRAVEL_OPTIONS = ["travel", "pay-fare", "take-boat", "board", "sail"];
const WAY_THROUGH = /^(?:use|enter|exit|climb|walk|jump|dive)\b/i;

let transportIndex = null;
// Bumped when the transports change (setTransports): every coarse map built from the old ones is built again.
let transportsVersion = 0;
const transports = () => (transportIndex ??= indexTransports(require(DATA_FILE)));
// The same rows by the tile they land on.
let arrivals = null, arrivalsVersion = -1;
const arrivalsAt = (x, y, z) => {
  if (arrivalsVersion !== transportsVersion) {
    arrivals = new Map();
    for (const row of [...transports().values()].flat()) { const k = key(...row.to); arrivals.has(k) ? arrivals.get(k).push(row) : arrivals.set(k, [row]); }
    arrivalsVersion = transportsVersion;
  }
  return arrivals.get(key(x, y, z)) ?? [];
};
const itemGroupsOf = () => require(DATA_FILE).itemGroups;

const transportKey = (t) => `${t.type}:${t.from.join(",")}>${t.to.join(",")}:${t.menu}`;
const chebyshev = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
const asTile = ([x, y, z]) => ({ x, y, z });

function describe(transport) {
  const out = { type: transport.type, menu: transport.menu, id: transport.id, from: transport.from, to: transport.to };
  for (const field of ["skills", "items", "quests", "varbits", "varps", "ticks", "info"]) {
    if (transport[field] != null) out[field] = transport[field];
  }
  return out;
}

function describeLeg(leg) {
  if (leg.kind === "walk") return { walk: leg.tiles.length - 1, to: leg.tiles[leg.tiles.length - 1] };
  return { transport: describe(leg.transport) };
}

/** The planner and click resolver over `core` (the plugin core API). */
/** Run a generator to its end at once (a search that is not spread over ticks). */
function drive(search) {
  for (;;) { const next = search.next(); if (next.done) return next.value; }
}

function createTravel(core) {
  const { World, Skill, RegionManager, MapObjects, ObjectDefinition, PluginManager, CacheDefinitions, RsmodRouteFinding, ItemDefinition } = core;
  const nearby = (p, radius) => {
    const { npcs, objects } = clientWorld(core, p, radius);
    return { npcs, objects };
  };
  // An NPC click: the option's slot among the five of the form the client draws, less those its enabled-ops byte hides. The slot
  // comes from the full list, not the shown one, so a hidden or empty slot before the option does not shift the click.
  const npcClick = (p, npc, option) => {
    const entry = require("../mirror/ClientScene.PlayerSdk").clientScene(core, p).npcs.find((seen) => seen.index === npc.index);
    const definition = npcDefinitionFor(core, npc.id, require("./Doors.PlayerSdk").clientVars(p, World, CacheDefinitions));
    return Messages.npcOption(core, { index: npc.index, typeId: npc.id, enabledOps: entry?.enabledOps }, option, definition);
  };

  const opens = (transport) => /^open /i.test(transport.menu);
  const family = (baseId, transport) => opens(transport) && transport.id != null
    && CacheDefinitions.getObject?.(baseId)?.transforms?.includes(transport.id);
  const descent = (transport, thing) => {
    if (!family(thing.id, transport)) return undefined;
    const [, originY, z] = transport.from;
    const y = transport.object?.y ?? originY;
    const down = transport.to[2] < z || transport.to[1] - y >= 6400;
    const up = transport.to[2] > z || y - transport.to[1] >= 6400;
    if (!down && !up) return undefined;
    const options = (thing.options ?? []).filter((option) => new RegExp(`^(go|climb)-${down ? "down" : "up"}$`, "i").test(option));
    return options.length === 1 ? options[0] : undefined;
  };
  // The row's own object under another name for the same way: "Enter Portal" on the rune altars' portals, which offer Use. Only its one
  // option, only when that is a way through, never an item's row ("Use Rope -> Boulder") nor up for down.
  const onlyWay = (transport, thing) => {
    const [option, ...others] = (thing.options ?? []).filter(Boolean);
    if (thing.id !== transport.id || !option || others.length || transport.menu.includes("->") || !WAY_THROUGH.test(option)) return undefined;
    const turn = (words) => /\b(up|down)\b/i.exec(words)?.[1].toLowerCase();
    return turn(option) && turn(transport.menu) && turn(option) !== turn(transport.menu) ? undefined : option;
  };

  // Missing map squares are off the map, not open floor.
  const regions = new Map();
  // Collision as the player's client knows it: its scene's, and the cache map's beyond (ClientCollision).
  const flagsOf = (p) => {
    const known = require("../mirror/ClientCollision.PlayerSdk").flagsFor(p, { RegionManager, World });
    const onMap = (x, y) => {
      const region = (x >> 6) * 256 + (y >> 6);
      if (!regions.has(region)) regions.set(region, RegionManager.getRegion(x, y) !== undefined);
      return regions.get(region);
    };
    // An instance lies where the map has no squares: there the scene alone says what is floor, and past it the map a straight copy is of.
    const pastScene = p && inInstance(p) ? require("../mirror/ClientCollision.PlayerSdk").mapPastScene(p, { RegionManager, World }) : null;
    const base = p && inInstance(p) ? require("../mirror/ClientCollision.PlayerSdk").sceneBase(p, { World }) : null;
    const flags = (x, y, z) => {
      if (base) {
        if (x >= base.baseX && x < base.baseX + 104 && y >= base.baseY && y < base.baseY + 104) return known(x, y, z);
        const source = pastScene?.(x, y);
        return source && onMap(source.x, source.y) ? known(x, y, z) : BLOCKED;
      }
      return onMap(x, y) ? known(x, y, z) : BLOCKED;
    };
    flags.opened = () => known.opened?.() ?? [];
    return flags;
  };

  // A closed door or gate on the map, for walls no transport row crosses.
  // The search asks for every tile it opens: the player's client variables and the Doors module are looked up once per search (live
  // 2026-12-20: 230 000 require calls in 10 s from here, and the variables rebuilt per object per tile).
  // Its doors, as its collision has them (ClientCollision.flagsFor): in its scene the objects standing now, beyond it the cache map's own
  // (live 2026-12-21: a door another bot opened out of view had moved off its tile, while the map's collision still had it shut: a wall
  // with no door to open, and "No route" to Sedridor for 19 bots at the Wizards' Tower).
  // Before its first scene (no region sent yet) the objects standing now, as before.
  const doorAt = (p) => {
    let Doors = null, vars = null;
    const base = p ? require("../mirror/ClientCollision.PlayerSdk").sceneBase(p, { World }) : null;
    const inScene = (x, y) => base == null || x >= base.baseX && x < base.baseX + 104 && y >= base.baseY && y < base.baseY + 104;
    // In an instance the doors are the scene's own (the palette's template locs and the frames sent over them), a private one with them:
    // the map has none there, so a shut door was a wall (Elemental Workshop II's mind doors).
    if (p && inInstance(p)) {
      const scene = require("../mirror/ClientView.PlayerSdk").track(p, World).scene;
      const pastScene = require("../mirror/ClientCollision.PlayerSdk").mapPastScene(p, { RegionManager, World });
      const doorOf = (loc) => {
        const definition = loc.id < 0 ? null : ObjectDefinition.forPlayer(loc.id, vars);
        const name = definition?.getName?.() ?? "";
        const option = Doors.passName(definition?.getInteractions?.(), name);
        return Doors.isDoor(name, loc.type) && option ? { type: "map-door", menu: `${option} ${name}`, id: loc.id, object: { x: loc.x, y: loc.y, z: loc.z } } : null;
      };
      let shut = null;
      return (x, y, z) => {
        if (!shut) {
          shut = new Map();
          Doors = require("./Doors.PlayerSdk");
          vars = Doors.clientVars(p, World, CacheDefinitions);
          const own = require("../mirror/ClientScene.PlayerSdk").ownTile(p);
          for (const loc of require("../mirror/ClientWorld.PlayerSdk").locsAround(core, scene, own, 52, scene.region).values()) {
            const door = doorOf(loc);
            if (door) shut.set(key(loc.x, loc.y, loc.z), door);
          }
        }
        const source = pastScene?.(x, y);
        if (!source) return shut.get(key(x, y, z)) ?? null;
        // Past the scene of a straight copy: the doors of the map it copies.
        RegionManager.getClipping(source.x, source.y, z, null);
        for (const object of RegionManager.mapObjectsAt(source.x, source.y, z)) {
          const door = doorOf({ id: object.getId(), type: object.getType(), x, y, z });
          if (door) return door;
        }
        return null;
      };
    }
    return (x, y, z) => {
    RegionManager.getClipping(x, y, z, null);
    for (const object of inScene(x, y) ? MapObjects.mapObjects.get(MapObjects.getHash(x, y, z)) ?? [] : RegionManager.mapObjectsAt(x, y, z)) {
      const at = object.getLocation();
      if (at.getX() !== x || at.getY() !== y || at.getZ() !== z) continue;
      Doors ??= require("./Doors.PlayerSdk");
      vars ??= Doors.clientVars(p, World, CacheDefinitions);
      const definition = ObjectDefinition.forPlayer(object.getId(), vars);
      const name = definition?.getName?.() ?? "";
      const option = Doors.passName(definition?.getInteractions?.(), name);
      if (Doors.isDoor(name, object.getType()) && option) return { type: "map-door", menu: `${option} ${name}`, id: object.getId(), object: { x, y, z } };
    }
    return null;
  };
  };

  // The coarse map of travel areas (TravelAreas.PlayerSdk.js), shared by every player: built from the map's own collision (not one
  // client's scene), the transport rows, and any door or gate the map puts there (open or shut now, a door is a way through; the
  // hop's detail search, with the player's own doors, opens it or finds it locked and the full search answers).
  let areas = null, areasVersion = -1;
  // The cache map's own doors, as its collision (getMapClipping) has them: a door opened somewhere stays a door here.
  let coarseDoors = null;
  const coarseDoorAt = (x, y, z) => {
    coarseDoors ??= require("./Doors.PlayerSdk");
    RegionManager.getClipping(x, y, z, null);
    for (const object of RegionManager.mapObjectsAt(x, y, z)) {
      const at = object.getLocation();
      if (at.getX() !== x || at.getY() !== y || at.getZ() !== z) continue;
      // Any form of it a player could see: one quest's door is another player's wall.
      const names = [object.getId(), ...(CacheDefinitions.getObject?.(object.getId())?.transforms ?? [])].map((id) => (id >= 0 ? ObjectDefinition.forId(id)?.getName?.() : null) ?? "");
      const name = names.find((n) => coarseDoors.isDoor(n, object.getType()));
      if (name) return { type: "map-door", menu: `Open ${name}`, id: object.getId(), object: { x, y, z } };
    }
    return null;
  };
  // Where a row on a blocked loc (an Open-first trapdoor or manhole) is worked from: the tiles beside it its access mask leaves open, as
  // the full search's approaches (planning's `at`) and MovementQueue.buildObjectRouteSpec have them, for a one-tile player.
  let coarseReach = null;
  const coarseApproaches = (row) => {
    if (!opens(row)) return [];
    const [ox, oy, z] = row.from;
    const out = [];
    for (const object of RegionManager.mapObjectsAt(ox, oy, z)) {
      if (object.getType() !== 22 || !family(object.getId(), row)) continue;
      const def = ObjectDefinition.forId(object.getId());
      if (!def) continue;
      for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
        const x = ox + dx, y = oy + dy;
        if (flagsOf(null)(x, y, z) & BLOCKED) continue;
        if (!(coarseReach ??= new RsmodRouteFinding()).reachedAbsolute({ level: z, srcX: x, srcY: y, srcSize: 1, destX: ox, destY: oy,
          destWidth: def.getSizeX(), destLength: def.getSizeY(), locAngle: object.getFace(), locShape: 10, blockAccessFlags: def.getBlockingMask(), privateArea: null })) continue;
        out.push({ x, y, via: { ...row, from: [x, y, z], object: { x: ox, y: oy, z } } });
      }
    }
    return out;
  };
  // The coarse map's collision: the cache map's, with open air on an upper floor (no overlay or underlay, which collision leaves
  // unflagged) counted as blocked, so a long route never crosses a floor that is not there (review #9192: Lumbridge to Canifis
  // planned along floor 1 from Falador Castle; half the areas a long search built were upper floors).
  const floors = new Map();
  const hasFloor = (x, y, z) => {
    const region = (x >> 6) * 256 + (y >> 6);
    if (!floors.has(region)) { RegionManager.getClipping(x, y, z, null); floors.set(region, RegionManager.getRegion(x, y) ?? null); }
    return floors.get(region)?.hasFloor?.(x, y, z) !== false;
  };
  const airAt = Areas.openAir({ getFlag: flagsOf(null), hasFloor });
  const coarseFlags = () => { const flags = flagsOf(null); return (x, y, z) => (airAt(x, y, z) ? BLOCKED : flags(x, y, z)); };
  // One map square of that static map for a worker thread (TravelWorker.PlayerSdk.js), or null off the map: its collision, its doors by
  // tile (`option`: how it is opened, where every player sees the same door) and where its Open-first rows are worked from.
  let squareFlags = null, rowsBySquare = null;
  // A generator, returning the square: reading one takes 20 ms or so, and up to ten times that where the map's files load with it, so its
  // caller spreads it over ticks (it yields every SQUARE_COLUMNS columns).
  const staticSquare = function* (id) {
    const baseX = (id >> 8) << 6, baseY = (id & 255) << 6;
    if (RegionManager.getRegion(baseX, baseY) === undefined) return null;
    yield;
    squareFlags ??= coarseFlags();
    if (!rowsBySquare) {
      rowsBySquare = new Map();
      for (const row of [...transports().values()].flat()) { const k = ((row.from[0] >> 6) << 8) | (row.from[1] >> 6); rowsBySquare.has(k) ? rowsBySquare.get(k).push(row) : rowsBySquare.set(k, [row]); }
    }
    const clips = new Uint32Array(new SharedArrayBuffer(4 * 4 * 64 * 64));
    const doors = [];
    for (let z = 0; z < 4; z++) for (let dx = 0; dx < 64; dx++) for (let dy = 0; dy < 64; dy++) {
      if (dy === 0 && dx % SQUARE_COLUMNS === 0) yield;
      const x = baseX + dx, y = baseY + dy, at = (z << 12) | (dx << 6) | dy;
      clips[at] = squareFlags(x, y, z);
      if (!MapObjects.mapObjects.get(MapObjects.getHash(x, y, z))?.length && !World.getRemovedObjects().onTile(x, y, z).length) continue;
      const door = coarseDoorAt(x, y, z);
      if (!door) continue;
      const definition = CacheDefinitions.getObject?.(door.id)?.transforms ? null : ObjectDefinition.forId(door.id);
      doors.push([at, { id: door.id, name: door.menu.slice("Open ".length), option: definition ? require("./Doors.PlayerSdk").passName(definition.getInteractions?.(), definition.getName?.()) || null : null }]);
    }
    const approaches = (rowsBySquare.get(id) ?? []).filter((row) => opens(row) && squareFlags(...row.from) & BLOCKED)
      .map((row) => [transportKey(row), coarseApproaches(row).map(({ x, y }) => [x, y])]);
    return { clips: clips.buffer, doors, approaches };
  };
  const coarse = () => (areasVersion === transportsVersion ? areas : (areasVersion = transportsVersion, areas = Areas.createAreas({ getFlag: coarseFlags(), transports: [...transports().values()].flat(), doorAt: coarseDoorAt, approaches: coarseApproaches })));

  // The requirements of a transport this player doesn't meet, as readable reasons.
  const unmet = (p, transport, itemGroups) => {
    // What the client holds and was told: its inventory and worn items, its skill levels and its variables, from the packets.
    const View = require("../mirror/ClientView.PlayerSdk");
    const view = View.track(p, World);
    const equipment = View.clientEquipment(p, World).filter(Boolean);
    const carried = [...View.clientInventory(p, World).filter(Boolean), ...equipment];
    const amountIn = (items) => (ids) => items.filter((e) => ids.includes(e.id)).reduce((sum, e) => sum + e.amount, 0);
    return unmetRequirements(transport, itemGroups, {
      level: (name) => {
        const skill = Skill.values().find((s) => s.getName().toLowerCase() === name.toLowerCase());
        return skill ? view.skills.get(skill.getIndex())?.level : undefined;
      },
      count: amountIn(carried),
      worn: amountIn(equipment),
      // What the client can tell: the diary tab's varbits and the quest list's varps. An unlock only the server keeps
      // (the axe stored at a canoe station) is not known to a client, so those transports count as locked.
      // UNLOCK_<DIARY>_<TIER> (KARAMJA_ELITE, DESERT_ELITE: the Shantay pass gates let the elite Desert Diary through): the diary
      // tab's complete varbit.
      unlocked: (name) => { const m = /^([A-Z]+)_(EASY|MEDIUM|HARD|ELITE)$/.exec(name); return Boolean(m) && Quests.diaryComplete(view.widgets.vars, m[1].toLowerCase(), m[2].toLowerCase()); },
      questComplete: (name) => Quests.questComplete(core, view.widgets.vars, name) === true,
      varbit: (id) => View.varbitOf(view.widgets.vars, id, CacheDefinitions),
      varp: (id) => view.widgets.vars.varps[id] ?? 0,
    });
  };

  // Whether a route planned elsewhere (a worker's, on a copy of the map) can be walked over the ground this player's client has now.
  const stillOpen = (p, legs) => {
    const getFlag = flagsOf(p);
    return legs.every((leg) => leg.kind !== "walk" || leg.tiles.every((to, i) => i === 0
      || stepsFrom(leg.tiles[i - 1].x, leg.tiles[i - 1].y, to.z, { getFlag, transportsAt: () => [], transports: false }).some((s) => s.x === to.x && s.y === to.y)));
  };

  // The keys of every transport this player lacks something for, as a generator (it yields as it goes): the rows of one kind of trip
  // share their requirements, so those are looked at once, and which rows share them is worked out once for everybody.
  let alike = null, alikeVersion = -1;
  const lacking = function* (p, itemGroups = itemGroupsOf()) {
    const index = transports();
    if (alikeVersion !== transportsVersion) {
      const version = transportsVersion, groups = new Map();
      let n = 0;
      for (const rows of index.values()) for (const row of rows) {
        const { type, from, to, menu, id, ticks, info, object, ...needs } = row, k = JSON.stringify(needs);
        if (!groups.has(k)) groups.set(k, { row, keys: [] });
        groups.get(k).keys.push(transportKey(row));
        if (++n % LACKING_ROWS === 0) yield;
      }
      [alike, alikeVersion] = [[...groups.values()], version];
    }
    const out = [];
    let n = 0;
    for (const { row, keys } of alike) {
      if (unmet(p, row, itemGroups).length) out.push(...keys);
      if (++n % LACKING_GROUPS === 0) yield;
    }
    return out;
  };

  // `planning` is plan as a generator: it yields while the search runs (every `slice` tiles) so a caller can spread it over ticks.
  // `maxExpansions` bounds the search; a search stopped by it returns { limited: true } (not proven unreachable).
  // At once: a search stopped by its bound is no route (null), as TravelRoutes.planTravel answers; only the generator says limited.
  // The MCP's travel_to reads route.legs from this (review: { limited } threw "undefined is not iterable" there).
  const plan = (p, goal, options) => { const route = drive(planning(p, goal, options)); return route?.limited ? null : route; };
  // What every search for this player plans over: its collision, the transports at a tile (with reachable approaches to Open-first
  // multilocs), the ones it may use, its start tile and its doors.
  const context = (p, { failed = new Set(), ignoreRequirements = false, from } = {}) => {
    const index = transports();
    const getFlag = flagsOf(p);
    // Some annotations start on the blocked floor loc itself. Offer only a native reachable
    // approach to an Open-first multiloc, leaving all other routing edges untouched.
    const approachCache = new Map();
    let reach;
    const at = (x, y, z) => {
      const hash = key(x, y, z);
      if (approachCache.has(hash)) return approachCache.get(hash);
      const found = [...(index.get(hash) ?? [])];
      for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
        const ox = x + dx, oy = y + dy;
        const rows = index.get(key(ox, oy, z));
        if (!rows || !(getFlag(ox, oy, z) & BLOCKED)) continue;
        for (const row of rows) {
          if (!opens(row)) continue;
          for (const object of MapObjects.mapObjects.get(MapObjects.getHash(ox, oy, z)) ?? []) {
            const pos = object.getLocation();
            if (object.getType() !== 22 || pos.getX() !== ox || pos.getY() !== oy || pos.getZ() !== z || !family(object.getId(), row)) continue;
            const def = ObjectDefinition.forPlayer(object.getId(), require("./Doors.PlayerSdk").clientVars(p, World, CacheDefinitions));
            // MovementQueue.buildObjectRouteSpec uses the resolved child's footprint for
            // type22, rectangle reach shape10, face, and the placed loc's access mask.
            const placed = ObjectDefinition.forId(object.getId()) ?? def;
            if (!def || !(reach ??= new RsmodRouteFinding()).reachedAbsolute({ level: z, srcX: x, srcY: y, srcSize: Math.max(1, p.getSize()),
              destX: ox, destY: oy, destWidth: def.getSizeX(), destLength: def.getSizeY(),
              locAngle: object.getFace(), locShape: 10, blockAccessFlags: placed.getBlockingMask(), privateArea: null })) continue;
            found.push({ ...row, from: [x, y, z], object: { x: ox, y: oy, z } });
          }
        }
      }
      approachCache.set(hash, found);
      return found;
    };
    const itemGroups = itemGroupsOf();
    const reasons = new Map();
    const usable = (transport) => {
      if (failed.has(transportKey(transport)) || failed.has(transport.type)) return false;
      if (ignoreRequirements || transport.type === "map-door") return true;
      if (!reasons.has(transport)) reasons.set(transport, unmet(p, transport, itemGroups));
      return reasons.get(transport).length === 0;
    };
    const start = from ?? require("../mirror/ClientScene.PlayerSdk").ownTile(p);
    const doors = doorAt(p);
    return { getFlag, at, usable, start, doors };
  };
  // One hop's search, inside its box, as TravelAreas.hopSteps asks for it.
  const detailFor = ({ getFlag, at, usable, doors }, slice) => function* (hop, { box, goalReach: hopReach }) {
    const found = yield* searchTravel({ from: hop.from, to: hop.to, getFlag, transportsAt: at, doorAt: doors, usable, goalReach: hopReach, box, ...(slice ? { slice } : {}) });
    return found && !found.limited ? found.steps : null;
  };
  // `coarse: false` plans in one search (walkTo asks so when the coarse map has just found nothing for it).
  // Whether the coarse map's "no way" is this player's too: its client has nothing more open than the map but doors the coarse map takes
  // as ways through already. (An instance has its own ground, not the map's.) Not for a start or goal (`ends`) in open air, which
  // the coarse map leaves out.
  const sameGround = (p, ends, ground = groundOf(p)) => ground === "" && !ends.some(({ x, y, z }) => airAt(x, y, z));
  // What its client has more open than the map, as text ("": nothing), for a search that may use `usable` (all but `failed`): the tiles it walks onto where the
  // coarse map has neither a walk nor a door or row it may use. So a door standing open is no difference, but one the search avoids is (it could
  // not be opened because it was open already: the coarse map has it shut). An answer worked out for one ground is not given for another.
  const groundOf = (p, { getFlag = flagsOf(p), failed = new Set(), usable = (t) => !failed.has(transportKey(t)) && !failed.has(t.type) } = {}) => {
    if (inInstance(p)) return "instance";
    const onMap = { getFlag: flagsOf(null), transportsAt: (x, y, z) => transports().get(key(x, y, z)) ?? [], doorAt: coarseDoorAt, usable };
    const leads = (x, y, z, to, over) => stepsFrom(x, y, z, over).some((s) => s.x === to.x && s.y === to.y && s.z === z);
    return getFlag.opened().filter((to) => [[0, 1], [1, 0], [0, -1], [-1, 0]].some(([dx, dy]) => {
      const x = to.x + dx, y = to.y + dy;
      return !(getFlag(x, y, to.z) & BLOCKED) && leads(x, y, to.z, to, { getFlag, transportsAt: () => [], transports: false }) && !leads(x, y, to.z, to, onMap);
    })).map(({ x, y, z }) => `${x},${y},${z}`).sort().join(";");
  };
  // A coarse "no way" for a goal (of everyone's when requirements are left out, else of this player's), with the nodes it covered: asked again from any tile whose nodes it covered (the bot walked
  // on meanwhile), it is answered at once, and so is the full search after it (`full`, its answer then, null or limited). For a while
  // only: the player's requirements and the world change.
  const nowhere = new Map();
  const nowhereKey = (p, goal, goalReach, failed, ignoreRequirements) =>
    [ignoreRequirements ? "" : p?.getUsername?.() ?? "", goal.x, goal.y, goal.z, goalReach, [...(failed ?? [])].sort(), Boolean(ignoreRequirements)].join("|");
  const coarseRoute = (k, note = {}) => function* (from, to, options) {
    const hit = nowhere.get(k);
    const known = hit && hit.until > Date.now() ? hit.nodes : null;
    const explored = new Set();
    const route = yield* coarse().route(from, to, { ...options, known, explored });
    note.known = Boolean(route === null && known && !explored.size);
    if (route === null && explored.size) {
      if (nowhere.size > 500) nowhere.clear();
      nowhere.set(k, { until: Date.now() + NOWHERE_MS, nodes: explored });
    }
    return route;
  };

  // `proof` ({}): `proof.map` is set when a null is the static map's own "no way", so everybody's whose ground is the map's (sameGround).
  function* planning(p, goal, { exact, failed, ignoreRequirements, from, maxExpansions, slice, reach: goalReach = null, coarse: overAreas = true, proof = {} }) {
    const ctx = context(p, { failed, ignoreRequirements, from });
    const { getFlag, at, usable, start, doors } = ctx;
    const endReach = exact ? 0 : goalReach ?? undefined;
    const spread = Number.isFinite(slice) && slice > 0;
    const areasMost = spread ? {} : { maxNewAreas: SYNC_NEW_AREAS };
    const k = nowhereKey(p, goal, endReach ?? 1, failed, ignoreRequirements);
    const note = {};
    // `unasked`: the coarse map has not been asked yet (a goal near by is searched for at once).
    const fullSearch = function* (unasked) {
      const search = searchTravel({
        from: start, to: goal, getFlag, transportsAt: at, doorAt: doors, usable, goalReach: endReach,
        ...(maxExpansions ? { maxExpansions } : {}), slice: Math.min(slice || Infinity, SEALED_TILES),
      });
      // No way found this far: whether the goal is closed off, looked at once from its side, before everything on this side is searched.
      let asked = false, route;
      for (;;) {
        const next = search.next();
        if (next.done) { route = next.value; break; }
        if (!asked && next.value >= SEALED_TILES) {
          asked = true;
          if (yield* goalSealed({ from: start, to: goal, getFlag, transportsAt: at, arrivalsAt, doorAt: doors, usable, ...(endReach === undefined ? {} : { goalReach: endReach }), ...(slice ? { slice } : {}) })) return null;
          if (unasked && overAreas && maxExpansions == null && !inInstance(p)
            && (yield* coarseRoute(k)(start, goal, { goalReach: endReach ?? 1, usable, slice: slice ?? Infinity, ...areasMost })) === null && sameGround(p, [start, goal], groundOf(p, { getFlag, usable }))) { proof.map = true; return null; }
        }
        yield next.value;
      }
      if (route?.limited) return route;
      return route && { legs: toLegs(route.steps), cost: route.cost };
    };
    // A long route (more than one area apart, or another floor), not a caller's bounded "is it near" check and not inside an instance:
    // over the coarse map, then one small search per hop (TravelAreas.planLong). Its own answer when it finds nothing is the full search.
    if (!overAreas || !longRoute(p, start, goal, maxExpansions)) return yield* fullSearch(true);
    // The full search after a coarse "no way": its answer is kept with it, and given again when the coarse map answered "no way" at once
    // from what that search covered.
    const full = function* (none) {
      const ground = groundOf(p, { getFlag, usable });
      if (none && sameGround(p, [start, goal], ground)) { proof.map = true; return null; }
      const entry = nowhere.get(k), who = `${p?.getUsername?.() ?? ""}|${ground}`;
      if (note.known && entry && entry.until > Date.now() && entry.full?.has(who)) return entry.full.get(who);
      const route = yield* fullSearch(false);
      if (entry && entry.until > Date.now() && (route === null || route?.limited)) (entry.full ??= new Map()).set(who, route);
      return route;
    };
    const long = yield* Areas.planLong({ areas: { route: coarseRoute(k, note) }, from: start, to: goal, goalReach: endReach ?? 1, usable, slice: slice ?? Infinity, ...areasMost, detail: detailFor(ctx, slice), full });
    if (!long?.steps) return long;
    return { legs: toLegs(long.steps), cost: long.cost };
  }
  // Whether the client was told it is in an instance (its region rebuild carried a palette): what a script can know, not the server's area.
  // Read from the decoded scene, as ClientWorld does (clientScene has no region). A boat deck's palette is not an instance, so it plans as the main world.
  const inInstance = (p) => require("../mirror/ClientView.PlayerSdk").track(p, core.World).scene.region?.instance != null;
  // For actions.walkTo, which walks a long route while it plans it: the coarse hops from where the player stands to `goal` (with the
  // transports this player may use), `{ hops, cost }`, or null when the route is not long (start and goal within one area of each
  // other, or inside an instance) or the coarse map finds none (the full search answers then).
  function* hopsFor(p, goal, { exact = false, failed, reach: goalReach = null, slice } = {}) {
    const { usable, start } = context(p, { failed });
    if (inInstance(p) || !Areas.farApart(start, goal)) return null;
    const endReach = exact ? 0 : goalReach ?? 1;
    const route = yield* coarseRoute(nowhereKey(p, goal, endReach, failed, false))(start, goal, { goalReach: endReach, usable, slice: slice ?? Infinity });
    // null from the coarse map (every area it could reach on the static map): `none`, so the walk asks planTravel with the coarse map
    // on (its areas are built now, and its "no way" goes to the single search once, as the player's collision may differ), which
    // remembers the answer for the next walk.
    if (route === null) return { hops: [], cost: null, none: true };
    return route && !route.limited ? { hops: route.hops, cost: route.cost } : null;
  }
  // One hop's legs (TravelAreas.hopSteps over the player's own collision and doors, inside the hop's box), or null when the hop's
  // search finds none.
  function* hopLegs(p, hop, { failed, slice } = {}) {
    const steps = yield* Areas.hopSteps(hop, detailFor(context(p, { failed }), slice));
    return steps ? toLegs([{ x: hop.from.x, y: hop.from.y, z: hop.from.z }, ...steps]) : null;
  }
  const longRoute = (p, start, goal, maxExpansions) => {
    if (maxExpansions != null || inInstance(p)) return false;
    if (start.z !== goal.z) return true;
    return Math.max(Math.abs((start.x >> 5) - (goal.x >> 5)), Math.abs((start.y >> 5) - (goal.y >> 5))) > 1;
  };

  // Whether a loc stands in the way of a short hop: its footprint covers the middle between the two ends.
  const inTheWay = (loc, from, to) => {
    const definition = CacheDefinitions.getObject?.(loc.id);
    const [sizeX, sizeY] = loc.orientation % 2 ? [definition?.sizeY ?? 1, definition?.sizeX ?? 1] : [definition?.sizeX ?? 1, definition?.sizeY ?? 1];
    const x = (from.x + to.x) / 2, y = (from.y + to.y) / 2;
    return x >= loc.x - 0.5 && x <= loc.x + sizeX - 0.5 && y >= loc.y - 0.5 && y <= loc.y + sizeY - 0.5;
  };

  // Finds the loc or NPC a transport clicks, near the player, and the option to click.
  const resolveClick = (p, transport) => {
    const from = asTile(transport.from);
    const walkedInto = WALK_INTO.exec(transport.menu)?.[1];
    if (walkedInto) {
      const [x, y] = [from.x + Math.sign(transport.to[0] - from.x), from.y + Math.sign(transport.to[1] - from.y)];
      return { kind: "tile", thing: { name: walkedInto, id: transport.id, x, y }, option: "Walk-into" };
    }
    const { npcs, objects } = nearby(p, CLICK_RADIUS);
    const menu = transport.menu.toLowerCase();
    const optionFor = (thing, fallback) => {
      const name = String(thing.name ?? "").toLowerCase();
      const options = thing.options ?? [];
      // A row that opens a toll gate ("Open Gate" at Al Kharid) pays: its Open starts a guard dialogue.
      const toll = /^open /.test(menu) ? options.find((o) => require("./Doors.PlayerSdk").TOLL_OPTION.test(o)) : undefined;
      if (toll) return toll;
      const exact = options.find((o) => `${o.toLowerCase()} ${name}` === menu);
      if (exact) return exact;
      const prefix = options.filter((o) => menu.startsWith(`${o.toLowerCase()} `)).sort((a, b) => b.length - a.length)[0];
      if (prefix) return prefix;
      return fallback ? options.find((o) => TRAVEL_OPTIONS.includes(o.toLowerCase())) : undefined;
    };
    const named = (thing) => thing.name && menu.endsWith(` ${String(thing.name).toLowerCase()}`);
    const byDistance = (a, b) => chebyshev(a, from) - chebyshev(b, from);
    const to = asTile(transport.to);
    const shortHop = !transport.object && from.z === to.z && chebyshev(from, to) <= SHORT_HOP;
    const crosses = (thing) => shortHop && inTheWay(thing, from, to);
    // On a short hop the loc in the way first: a plant beside it is as near, and cutting that one leads elsewhere.
    // The same loc stands at both ends of some crossings (the rope bridge's two trees): not the one behind the player. Behind is measured
    // along the way's longer side: the rocks at Rashiliyia's tomb lie beside the player and lead up a little to the other side.
    const way = [to.x - from.x, to.y - from.y];
    const along = ([x, y]) => (Math.abs(way[0]) >= Math.abs(way[1]) ? x * way[0] : 0) + (Math.abs(way[1]) >= Math.abs(way[0]) ? y * way[1] : 0);
    const behind = (thing) => from.z === to.z && chebyshev(from, to) <= CLICK_RADIUS && along([thing.x - from.x, thing.y - from.y]) < 0;
    const byWay = (a, b) => crosses(b) - crosses(a) || behind(a) - behind(b) || byDistance(a, b);
    const objectMatches = transport.object
      ? objects.filter((o) => o.x === transport.object.x && o.y === transport.object.y && (o.id === transport.id || family(o.id, transport)))
      : objects.filter((o) => transport.id != null && (o.id === transport.id || o.displayId === transport.id || family(o.id, transport)));
    // By id first; by name when this cache's id differs from the live data's.
    const candidates = [
      ...objectMatches.sort(byWay).map((thing) => ({ kind: "object", thing })),
      ...npcs.filter((n) => transport.id != null && n.id === transport.id).sort(byDistance).map((thing) => ({ kind: "npc", thing })),
      ...objects.filter(named).sort(byDistance).map((thing) => ({ kind: "object", thing, byName: true })),
      ...npcs.filter(named).sort(byDistance).map((thing) => ({ kind: "npc", thing, byName: true })),
    ];
    // The plant in the way is a stump until it grows back: another one near is no way there.
    if (CUT_THROUGH.test(transport.menu) && !objectMatches.some(crosses)) return { error: `nothing to cut for "${transport.menu}" now: it is down or not there`, down: true };
    // A wall to push over stands where the way's own floor will be (Meiyerditch, 18131 and 18132): push it first.
    const push = (thing) => (thing.options ?? []).find((o) => o.toLowerCase() === "push");
    const wall = shortHop && !objectMatches.some((o) => o.options?.length) ? objects.find((o) => push(o) && inTheWay(o, from, to)) : undefined;
    if (wall) return { kind: "object", thing: wall, option: push(wall), opensFirst: true };
    if (!candidates.length) return { error: `no "${transport.menu}" (id ${transport.id}) within ${CLICK_RADIUS} tiles` };
    for (const candidate of candidates) {
      const option = optionFor(candidate.thing, candidate.kind === "npc")
        ?? (candidate.kind === "object" ? descent(transport, candidate.thing) ?? onlyWay(transport, candidate.thing) : undefined);
      if (option) return { ...candidate, option, renamed: `${option} ${candidate.thing.name}`.toLowerCase() !== menu };
    }
    // The live data's loc is the open one (a trapdoor's Climb-down): open the closed one first.
    const closed = !opens(transport) && candidates.find(({ kind, thing }) => kind === "object"
      && (thing.options ?? []).some((o) => o.toLowerCase() === "open"));
    if (closed) {
      return { ...closed, option: closed.thing.options.find((o) => o.toLowerCase() === "open"), opensFirst: true };
    }
    const { thing } = candidates[0];
    return { error: `${thing.name} (id ${thing.id}) has no option for "${transport.menu}"; options: ${(thing.options ?? []).join(", ") || "none"}` };
  };

  const clickPacket = (p, { kind, thing, option }) => kind === "npc" ? npcClick(p, thing, option)
    : kind === "tile" ? Messages.walk(thing.x, thing.y)
    : { type: "object_option", id: thing.id, x: thing.x, y: thing.y, action: option };

  return { plan, planning, hopsFor, hopLegs, resolveClick, clickPacket, unmet, family, descent, opens, nearby, coarse, staticSquare, inInstance, sameGround, groundOf, lacking, stillOpen };
}

/** The teleports a player casts from anywhere (the spells and home teleports transports.json imports): `{ type, to, name, ticks, wilderness, skills, items, quests, varbits, varps }`. */
const teleports = () => {
  const data = require(DATA_FILE);
  return Object.entries(data.teleports ?? {}).flatMap(([type, rows]) => rows.map((row) => {
    const entry = Object.fromEntries((data.teleportColumns ?? []).map((column, index) => [column, row[index] ?? null]));
    return { type, ...entry, name: entry.info, to: asTile(entry.to) };
  }));
};

module.exports = {
  teleports, drive, SYNC_NEW_AREAS,
  // The key of the sdk's generator form of planTravel (not a method name, so not on the script surface): actions.planRoute's.
  PLANNING: Symbol("planTravel.planning"),
  WORKER_PLAN: Symbol("planTravel.workerPlan"),
  // The keys of the sdk's long-route pieces (not method names, so not on the script surface): actions.walkTo's, which walks hop 1
  // while it plans the next. HOPS(x, y, z, options) and HOP_LEGS(hop, options) are generators, as PLANNING is.
  HOPS: Symbol("planTravel.hops"),
  HOP_LEGS: Symbol("planTravel.hopLegs"),
  createTravel, describe, describeLeg, transportKey, asTile, chebyshev, itemGroupsOf, CLICK_RADIUS, CUT_THROUGH, WALK_INTO,
  // For tests: plan over these transports (the same shape as transports.json) instead of the
  // imported table; null goes back to it.
  setTransports: (data) => { transportIndex = data ? indexTransports(data) : null; transportsVersion += 1; },
};
