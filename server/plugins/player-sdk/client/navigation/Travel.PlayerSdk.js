"use strict";

// Travel planning shared by the agent MCP's travel_to and the SDK's actions.walkTo: routes over the
// server's collision on every floor, joined by the live game's transports (doors, stairs, ladders,
// shortcuts, boats ...) from plugins/agent/data/transports.json (scripts/import-shortest-path.cjs)
// and closed doors on the map, with each transport's requirements checked for the player; and the
// click a transport takes (the loc or NPC near its origin, and the option).
const path = require("node:path");
const { searchTravel, toLegs, indexTransports, unmetRequirements, key, BLOCKED } = require("../../../agent/mcp/TravelRoutes.AgentMcp");
const { clientWorld, tile, npcDefinitionFor } = require("../mirror/ClientWorld.PlayerSdk");
const Messages = require("../write/Messages.PlayerSdk");
const Quests = require("../mirror/ClientQuests.PlayerSdk");

const DATA_FILE = path.join(__dirname, "..", "..", "..", "agent", "data", "transports.json");
// Transports are clicked from their origin tile; their loc or NPC is this close.
const CLICK_RADIUS = 10;
// What NPC boats offer before a quest renames the option (Travel -> "Port Sarim").
const TRAVEL_OPTIONS = ["travel", "pay-fare", "take-boat", "board", "sail"];

let transportIndex = null;
const transports = () => (transportIndex ??= indexTransports(require(DATA_FILE)));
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

  // Missing map squares are off the map, not open floor.
  const regions = new Map();
  // Collision as the player's client knows it: its scene's, and the cache map's beyond (ClientCollision).
  const flagsOf = (p) => {
    const known = require("../mirror/ClientCollision.PlayerSdk").flagsFor(p, { RegionManager, World });
    return (x, y, z) => {
      const region = (x >> 6) * 256 + (y >> 6);
      if (!regions.has(region)) regions.set(region, RegionManager.getRegion(x, y) !== undefined);
      return regions.get(region) ? known(x, y, z) : BLOCKED;
    };
  };

  // A closed door or gate on the map, for walls no transport row crosses.
  // The search asks for every tile it opens: the player's client variables and the Doors module are looked up once per search (live
  // 2026-12-20: 230 000 require calls in 10 s from here, and the variables rebuilt per object per tile).
  const doorAt = (p) => {
    let Doors = null, vars = null;
    return (x, y, z) => {
    RegionManager.getClipping(x, y, z, null);
    for (const object of MapObjects.mapObjects.get(MapObjects.getHash(x, y, z)) ?? []) {
      const at = object.getLocation();
      if (at.getX() !== x || at.getY() !== y || at.getZ() !== z) continue;
      Doors ??= require("./Doors.PlayerSdk");
      vars ??= Doors.clientVars(p, World, CacheDefinitions);
      const definition = ObjectDefinition.forPlayer(object.getId(), vars);
      const name = definition?.getName?.() ?? "";
      const option = Doors.passName(definition?.getInteractions?.());
      if (/door|gate/i.test(name) && option) return { type: "map-door", menu: `${option} ${name}`, id: object.getId(), object: { x, y, z } };
    }
    return null;
  };
  };

  // The requirements of a transport this player doesn't meet, as readable reasons.
  const unmet = (p, transport, itemGroups) => {
    // What the client holds and was told: its inventory and worn items, its skill levels and its variables, from the packets.
    const View = require("../mirror/ClientView.PlayerSdk");
    const view = View.track(p, World);
    const carried = [...View.clientInventory(p, World), ...View.clientEquipment(p, World)].filter(Boolean);
    return unmetRequirements(transport, itemGroups, {
      level: (name) => {
        const skill = Skill.values().find((s) => s.getName().toLowerCase() === name.toLowerCase());
        return skill ? view.skills.get(skill.getIndex())?.level : undefined;
      },
      count: (ids) => carried.filter((e) => ids.includes(e.id)).reduce((sum, e) => sum + e.amount, 0),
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

  // `planning` is plan as a generator: it yields while the search runs (every `slice` tiles) so a caller can spread it over ticks.
  // `maxExpansions` bounds the search; a search stopped by it returns { limited: true } (not proven unreachable).
  // At once: a search stopped by its bound is no route (null), as TravelRoutes.planTravel answers; only the generator says limited.
  // The MCP's travel_to reads route.legs from this (review: { limited } threw "undefined is not iterable" there).
  const plan = (p, goal, options) => { const route = drive(planning(p, goal, options)); return route?.limited ? null : route; };
  function* planning(p, goal, { exact, failed, ignoreRequirements, from, maxExpansions, slice, reach: goalReach = null }) {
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
      if (failed.has(transportKey(transport))) return false;
      if (ignoreRequirements || transport.type === "map-door") return true;
      if (!reasons.has(transport)) reasons.set(transport, unmet(p, transport, itemGroups));
      return reasons.get(transport).length === 0;
    };
    const route = yield* searchTravel({
      from: from ?? require("../mirror/ClientScene.PlayerSdk").ownTile(p), to: goal, getFlag,
      transportsAt: at,
      doorAt: doorAt(p), usable, goalReach: exact ? 0 : goalReach ?? undefined,
      ...(maxExpansions ? { maxExpansions } : {}), ...(slice ? { slice } : {}),
    });
    if (route?.limited) return route;
    return route && { legs: toLegs(route.steps), cost: route.cost };
  }

  // Finds the loc or NPC a transport clicks, near the player, and the option to click.
  const resolveClick = (p, transport) => {
    const { npcs, objects } = nearby(p, CLICK_RADIUS);
    const menu = transport.menu.toLowerCase();
    const from = asTile(transport.from);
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
    const objectMatches = transport.object
      ? objects.filter((o) => o.x === transport.object.x && o.y === transport.object.y && (o.id === transport.id || family(o.id, transport)))
      : objects.filter((o) => transport.id != null && (o.id === transport.id || o.displayId === transport.id || family(o.id, transport)));
    // By id first; by name when this cache's id differs from the live data's.
    const candidates = [
      ...objectMatches.sort(byDistance).map((thing) => ({ kind: "object", thing })),
      ...npcs.filter((n) => transport.id != null && n.id === transport.id).sort(byDistance).map((thing) => ({ kind: "npc", thing })),
      ...objects.filter(named).sort(byDistance).map((thing) => ({ kind: "object", thing, byName: true })),
      ...npcs.filter(named).sort(byDistance).map((thing) => ({ kind: "npc", thing, byName: true })),
    ];
    if (!candidates.length) return { error: `no "${transport.menu}" (id ${transport.id}) within ${CLICK_RADIUS} tiles` };
    for (const candidate of candidates) {
      const option = optionFor(candidate.thing, candidate.kind === "npc")
        ?? (candidate.kind === "object" ? descent(transport, candidate.thing) : undefined);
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

  const clickPacket = (p, { kind, thing, option }) => kind === "npc"
    ? npcClick(p, thing, option)
    : { type: "object_option", id: thing.id, x: thing.x, y: thing.y, action: option };

  return { plan, planning, resolveClick, clickPacket, unmet, family, descent, opens, nearby };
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
  teleports, drive,
  // The key of the sdk's generator form of planTravel (not a method name, so not on the script surface): actions.planRoute's.
  PLANNING: Symbol("planTravel.planning"),
  createTravel, describe, describeLeg, transportKey, asTile, chebyshev, itemGroupsOf, CLICK_RADIUS,
  // For tests: plan over these transports (the same shape as transports.json) instead of the
  // imported table; null goes back to it.
  setTransports: (data) => { transportIndex = data ? indexTransports(data) : null; },
};
