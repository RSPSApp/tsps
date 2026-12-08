// A trip: walks a player anywhere on the main map the way a player would, through every door,
// staircase, shortcut and boat on the way. Routes come from Routes.Travel over the server's
// collision and the live-game transport table (plugins/world/data/transports.json, see
// scripts/import-shortest-path.cjs). Every hop is a normal client click (move, object_option,
// npc_option) handed to the request's `send`, so a door or boat that doesn't work here stops
// the trip and says where, and the caller knows which clicks were the trip's.
//
// Planning is spread over ticks: every trip being planned shares one budget of milliseconds a
// tick. A route is planned once and followed; it is planned again only when the player isn't
// where the next leg starts.
//
// skip (unwatched runs): the walking between transports is moved over in hops along the planned
// path instead of walked, except a few tiles either side of every Area change and every
// wilderness tile. Transports are still clicked. Every hop is listed in the result's legs.
const path = require("node:path");
const { createPockets } = require("./Pockets.Travel");
const { planTravelSlices, toLegs, indexTransports, unmetRequirements, skipPlan, key, BLOCKED } = require("./Routes.Travel");

const DATA_FILE = path.join(__dirname, "..", "data", "transports.json");
// Path tiles walked per click: well inside the route finder's 128-tile window.
const WALK_STEP = 30;
// Ticks one walk click may take before it counts as stuck.
const WALK_TICKS = 40;
// Idle this many ticks in a row (no activity, same tile) before a walk counts as stopped.
const STILL_TICKS = 2;
// Transports are clicked from their origin tile; their loc or NPC is this close.
const CLICK_RADIUS = 10;
// Landing within this of a transport's destination counts (boats and stairs place loosely).
const ARRIVE_REACH = 2;
// Ticks to walk to a closed loc and open it before the transport's own click.
const OPEN_TICKS = 15;
// What NPC boats offer before a quest renames the option (Travel -> "Port Sarim").
const TRAVEL_OPTIONS = ["travel", "pay-fare", "take-boat", "board", "sail"];
// A place closed in on all sides with fewer tiles than this is a cage (travel:cut-off).
const CAGE_TILES = 2000;
// Telling cages apart is done once per list of places: it has its own, bigger share of a tick.
const CAGE_BUDGET_MS = 40;
// An estimated route is good for a trip that starts within this many ticks.
const ESTIMATE_TICKS = 10;
// A trip started mid-voyage waits this long for the ride to land.
const LANDING_TICKS = 30;

// The table's account unlocks the server tracks, and the custom event that answers each.
// Unlisted ones (MOR_UL_REK, DRAGONTOOTH, ...) count as not unlocked.
const UNLOCK_QUERIES = {
  CANOE_AXE: { event: "canoes:stored-axe", request: { stored: false }, answer: "stored" },
  KARAMJA_ELITE: { event: "diary:is-complete", request: { diary: "karamja", tier: "elite", complete: false }, answer: "complete" },
};

// Thrown through a trip's waits to end it: the caller cancelled, or the player left.
const CANCELLED = Symbol("cancelled");
const OFFLINE = Symbol("offline");

let transportIndex = null;
const transports = () => (transportIndex ??= indexTransports(require(DATA_FILE)));
// username -> { goal, failed: Map(transport key -> reason) }: transports that failed on this
// trip are routed around on the next one to the same goal, and reported.
const trips = new Map();

const transportKey = (t) => `${t.type}:${t.from.join(",")}>${t.to.join(",")}:${t.menu}`;
const chebyshev = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
const asTile = ([x, y, z]) => ({ x, y, z });
const sameTile = (a, b) => a.x === b.x && a.y === b.y && a.z === b.z;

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

/**
 * @param core the plugin core API
 * @param scene Scene.Travel's helpers: the defaults a request's `host` overrides
 * @param sleepTicks (ticks) => Promise resolved that many game ticks later
 * @param planBudgetMs () => milliseconds of planning all trips may share each tick
 */
function createTravel(core, { scene, sleepTicks, planBudgetMs }) {
  const { World, Skill, RegionManager, MapObjects, ObjectDefinition, PluginManager, Location, Wilderness, CacheDefinitions, RsmodRouteFinding } = core;
  const { tile } = scene;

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
  const getFlag = (x, y, z) => {
    const region = (x >> 6) * 256 + (y >> 6);
    if (!regions.has(region)) regions.set(region, RegionManager.getRegion(x, y) !== undefined);
    return regions.get(region) ? RegionManager.getClipping(x, y, z, null) : BLOCKED;
  };

  // A closed door or gate on the map, for walls no transport row crosses.
  const doorAt = (p) => (x, y, z) => {
    RegionManager.getClipping(x, y, z, null);
    for (const object of MapObjects.mapObjects.get(MapObjects.getHash(x, y, z)) ?? []) {
      const at = object.getLocation();
      if (at.getX() !== x || at.getY() !== y || at.getZ() !== z) continue;
      const definition = ObjectDefinition.forPlayer(object.getId(), p);
      const name = definition?.getName?.() ?? "";
      // A gate that offers a toll is paid at the gate: its Open only starts the guard's talk.
      const options = definition?.getInteractions?.() ?? [];
      const option = options.find((value) => /^pay-toll\(\d+gp\)$/i.test(value ?? ""))
        ?? options.find((value) => /^(open|release)$/i.test(value ?? ""));
      if (/door|gate/i.test(name) && option) return { type: "map-door", menu: `${option} ${name}`, id: object.getId(), object: { x, y, z } };
    }
    return null;
  };

  // Whether any form of the loc (a quest swaps them) is a door or gate that opens.
  const doorIds = new Map();
  const isDoorId = (id) => {
    if (!doorIds.has(id)) {
      const forms = [id, ...(CacheDefinitions.getObject?.(id)?.transforms ?? [])].filter((form) => form >= 0).map((form) => ObjectDefinition.forId(form));
      doorIds.set(id, forms.some((form) => /door|gate/i.test(form?.getName?.() ?? "")
        && (form.getInteractions?.() ?? []).some((option) => /^(open|release|pay-toll\(\d+gp\))$/i.test(option ?? ""))));
    }
    return doorIds.get(id);
  };
  const isDoor = (x, y, z) => (MapObjects.mapObjects.get(MapObjects.getHash(x, y, z)) ?? []).some((object) => {
    const at = object.getLocation();
    return at.getX() === x && at.getY() === y && at.getZ() === z && isDoorId(object.getId());
  });

  // Pockets depend on the tiles a caller keeps off, so each `avoid` has its own.
  const pocketSets = new Map();
  const cageSets = new Map();
  const pocketsIn = (sets, avoid, limit) => {
    if (!sets.has(avoid)) {
      sets.set(avoid, createPockets({
        getFlag: avoid ? (x, y, z) => (avoid(x, y, z) ? BLOCKED : getFlag(x, y, z)) : getFlag,
        isDoor, transports: [...transports().values()].flat(), limit,
      }));
    }
    return sets.get(avoid);
  };

  // The requirements of a transport this player doesn't meet, as readable reasons.
  const unmet = (host, p, transport, itemGroups) => {
    const carried = [...host.items(p.getInventory()), ...host.items(p.getEquipment())];
    const sender = p.getPacketSender();
    return unmetRequirements(transport, itemGroups, {
      level: (name) => {
        const skill = Skill.values().find((s) => s.getName().toLowerCase() === name.toLowerCase());
        return skill ? p.getSkillManager().getCurrentLevel(skill) : undefined;
      },
      count: (ids) => carried.filter((e) => ids.includes(e.id)).reduce((sum, e) => sum + e.amount, 0),
      unlocked: (name) => {
        const ask = UNLOCK_QUERIES[name];
        if (!ask) return false;
        const request = { player: p, ...ask.request };
        PluginManager.emitCustomEvent(ask.event, request);
        return request[ask.answer] === true;
      },
      questComplete: (name) => {
        const request = { player: p, name, complete: false };
        PluginManager.emitCustomEvent("quest:is-complete", request);
        return request.complete === true;
      },
      varbit: (id) => sender.getVarbit(id),
      varp: (id) => sender.getVarp(id),
    });
  };

  // One search, a slice at a time, within the budget every trip shares each tick.
  const planning = { cycle: -1, spentMs: 0, limitMs: planBudgetMs };
  const caging = { cycle: -1, spentMs: 0, limitMs: () => CAGE_BUDGET_MS };
  const search = async (host, slices, budget = planning) => {
    for (;;) {
      const cycle = World.getProcessCycle();
      if (budget.cycle !== cycle) Object.assign(budget, { cycle, spentMs: 0 });
      if (budget.spentMs >= budget.limitMs()) {
        await host.sleepTicks(1);
        continue;
      }
      const started = performance.now();
      const { done, value } = slices.next();
      budget.spentMs += performance.now() - started;
      if (done) return value;
    }
  };

  // (transport) => whether this player's route may take it.
  const usableBy = (host, p, { failed, ignoreRequirements, avoid, allow }) => {
    const itemGroups = require(DATA_FILE).itemGroups;
    const reasons = new Map();
    const door = doorAt(p);
    return (transport) => {
      if (failed?.has(transportKey(transport))) return false;
      if (avoid?.(...transport.to)) return false;
      if (allow) {
        // A gate with a toll is the toll's, also where a transport row calls it "Open Gate".
        const toll = transport.type === "map-door" ? null : [transport.from, transport.to].map((tile) => door(...tile)).find((found) => /^pay-/i.test(found?.menu ?? ""));
        if (!allow(toll ? { ...describe(transport), menu: toll.menu } : describe(transport))) return false;
      }
      if (ignoreRequirements || transport.type === "map-door") return true;
      if (!reasons.has(transport)) reasons.set(transport, unmet(host, p, transport, itemGroups));
      return reasons.get(transport).length === 0;
    };
  };

  const plan = async (host, p, from, goal, { exact, failed, ignoreRequirements, avoid, allow, maxTiles, approach }) => {
    const index = transports();
    const flagAt = avoid ? (x, y, z) => (avoid(x, y, z) ? BLOCKED : getFlag(x, y, z)) : getFlag;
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
            const def = ObjectDefinition.forPlayer(object.getId(), p);
            // MovementQueue.buildObjectRouteSpec uses the resolved child's footprint for
            // type22, rectangle reach shape10, face and resolved access mask.
            if (!def || !(reach ??= new RsmodRouteFinding()).reachedAbsolute({ level: z, srcX: x, srcY: y, srcSize: Math.max(1, p.getSize()),
              destX: ox, destY: oy, destWidth: def.getSizeX(), destLength: def.getSizeY(),
              locAngle: object.getFace(), locShape: 10, blockAccessFlags: def.getBlockingMask(), privateArea: null })) continue;
            found.push({ ...row, from: [x, y, z], object: { x: ox, y: oy, z } });
          }
        }
      }
      approachCache.set(hash, found);
      return found;
    };
    const usable = usableBy(host, p, { failed, ignoreRequirements, avoid, allow });
    const searchBy = (way) => search(host, planTravelSlices({
      from, to: goal, getFlag: flagAt,
      transportsAt: at,
      doorAt: doorAt(p), usable, approach: way, goalReach: exact ? 0 : undefined, maxExpansions: maxTiles,
    }));
    // Once a caller has estimated with this `avoid` the map's pockets are known: they say which way
    // to search. A trip that finds nothing that way still tries every other.
    const way = approach ?? (pocketSets.has(avoid) ? await search(host, pocketSets.get(avoid).approach({ from, to: goal, usable, reach: exact ? 0 : 1 })) : null);
    const route = await searchBy(way) ?? (approach || !way || way.direct ? null : await searchBy(null));
    return route && { legs: toLegs(route.steps), cost: route.cost };
  };

  // Finds the loc or NPC a transport clicks, near the player, and the option to click.
  const resolveClick = (host, p, transport) => {
    const { npcs, objects } = host.nearby(p, CLICK_RADIUS);
    const menu = transport.menu.toLowerCase();
    const from = asTile(transport.from);
    const optionFor = (thing, fallback) => {
      const name = String(thing.name ?? "").toLowerCase();
      const options = thing.options ?? [];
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

  const clickPacket = (host, p, { kind, thing, option }) => kind === "npc"
    ? host.npcClick(p, World.getNpcs().get(thing.index), option)
    : { type: "object_option", id: thing.id, x: thing.x, y: thing.y, action: option };

  // Polls each tick until the player reaches `target`, a dialogue or interface opens, or they
  // have stood idle for STILL_TICKS; gives up after maxTicks.
  const settle = async (host, maxTicks, target) => {
    let last = tile(host.resolve().getLocation());
    let idle = 0;
    const messages = [];
    for (let ticks = 1; ticks <= maxTicks; ticks++) {
      await host.sleepTicks(1);
      const p = host.resolve();
      messages.push(...host.takeMessages(p));
      const here = tile(p.getLocation());
      if (here.x === target.x && here.y === target.y) return { result: "arrived", ticks, ...here, messages };
      const open = host.waitingOn(p);
      if (open) return { result: open, ticks, ...here, messages };
      const moved = !sameTile(here, last);
      idle = moved || host.activity(p).length ? 0 : idle + 1;
      last = here;
      if (idle >= STILL_TICKS) return { result: "stuck", ticks, ...here, messages };
    }
    return { result: "timeout", ticks: maxTicks, ...tile(host.resolve().getLocation()), messages };
  };

  // Waits after a transport click until the player lands near `arrive`, a dialogue or
  // interface opens, they stand still for longer than the transport takes, or the trip's
  // budget runs out mid-ride (the next trip waits for the landing).
  const ride = async (host, transport, arrive, deadline, messages) => {
    const patience = Math.max(4, (transport.ticks ?? 1) + 4);
    // A door's far side is a step away: only that tile counts. Longer rides land loosely.
    const from = asTile(transport.from);
    const reach = from.z === arrive.z && chebyshev(from, arrive) <= ARRIVE_REACH ? 0 : ARRIVE_REACH;
    const limit = (transport.ticks ?? 1) * 2 + 30;
    let last = tile(host.resolve().getLocation());
    let idle = 0;
    for (let ticks = 1; ticks <= limit; ticks++) {
      if (World.getProcessCycle() >= deadline) return { result: "budget", ticks: ticks - 1 };
      await host.sleepTicks(1);
      const p = host.resolve();
      messages.push(...host.takeMessages(p));
      const here = tile(p.getLocation());
      if (here.z === arrive.z && chebyshev(here, arrive) <= reach && !p.getPrivateArea?.()) return { result: "arrived", ticks };
      // A dialogue needs answering; an interface may be the ride's own (a boat's fade, a cutscene).
      const open = host.waitingOn(p);
      if (open === "dialogue") return { result: open, ticks };
      const moved = !sameTile(here, last);
      idle = moved || host.activity(p).length || host.movementBlocked(p) || p.getPrivateArea?.() ? 0 : idle + 1;
      last = here;
      if (idle >= patience) return { result: open ?? "stopped", ticks };
    }
    return { result: "timeout", ticks: limit };
  };

  const walkLeg = async (host, leg, run, deadline, messages, done) => {
    const tiles = leg.tiles;
    const last = tiles.length - 1;
    let stuckAt = null;
    while (World.getProcessCycle() < deadline) {
      const here = tile(host.resolve().getLocation());
      if (sameTile(here, tiles[last])) return { result: "arrived" };
      // Pick up from the path tile nearest the player (the route finder may cut corners).
      let at = 0;
      tiles.forEach((t, i) => {
        if (t.z === here.z && chebyshev(t, here) <= chebyshev(tiles[at], here)) at = i;
      });
      const target = tiles[Math.min(last, at + WALK_STEP)];
      host.send(host.resolve(), { type: "move", worldX: target.x, worldY: target.y, modifierFlags: 0, ...(run ? { run: true } : {}) });
      const result = await settle(host, Math.max(1, Math.min(WALK_TICKS, deadline - World.getProcessCycle())), target);
      messages.push(...result.messages);
      if (result.result === "dialogue" || result.result === "interface") return { result: result.result };
      if (result.result === "arrived") {
        done.walked += chebyshev(here, target);
        stuckAt = null;
        continue;
      }
      if (result.result === "timeout") continue;
      const now = { x: result.x, y: result.y, z: result.z };
      // Stuck twice on the same tile: something the map says is open isn't.
      if (stuckAt && sameTile(stuckAt, now)) {
        return { result: "blocked", reason: `walk to ${target.x},${target.y},${target.z} stopped at ${now.x},${now.y},${now.z}` };
      }
      stuckAt = now;
    }
    return { result: "budget" };
  };

  // skip: hop over the stretches skipPlan allows, walk the rest with walkLeg.
  const skipLeg = (skip) => async (host, leg, run, deadline, messages, done) => {
    const here = tile(host.resolve().getLocation());
    // From the path tile nearest the player, as walkLeg picks up.
    let start = 0;
    leg.tiles.forEach((t, i) => {
      if (t.z === here.z && chebyshev(t, here) <= chebyshev(leg.tiles[start], here)) start = i;
    });
    const tiles = leg.tiles.slice(start);
    const at = (t) => new Location(t.x, t.y, t.z);
    const steps = skipPlan(tiles, { areaAt: (t) => skip.areaAt(at(t)), unsafe: (t) => Wilderness.isInLocation(at(t)) });
    let from = 0;
    for (const step of steps) {
      if (World.getProcessCycle() >= deadline) return { result: "budget" };
      if ("walk" in step) {
        const result = await walkLeg(host, { kind: "walk", tiles: tiles.slice(from, step.walk + 1) }, run, deadline, messages, done);
        if (result.result !== "arrived") return result;
        from = step.walk;
        continue;
      }
      const to = tiles[step.skip];
      host.resolve().moveTo(at(to));
      await host.sleepTicks(1);
      messages.push(...host.takeMessages(host.resolve()));
      done.skipped += step.skip - from;
      done.legs.push({ skipped: step.skip - from, from: tiles[from], to });
      from = step.skip;
    }
    return { result: "arrived" };
  };

  // Opens the closed loc a transport needs open (walking to it first), then finds the
  // transport's own option on it. An Open that moves the player itself counts as the ride.
  const openFirst = async (host, transport, arrive, click, deadline, messages) => {
    const p = host.resolve();
    host.send(p, clickPacket(host, p, click));
    const opened = { kind: click.kind, name: click.thing.name, id: click.thing.id, option: click.option, x: click.thing.x, y: click.thing.y };
    for (let ticks = 1; ticks <= OPEN_TICKS; ticks++) {
      if (World.getProcessCycle() >= deadline) return { result: "budget", ticks, clicked: opened };
      await host.sleepTicks(1);
      const now = host.resolve();
      messages.push(...host.takeMessages(now));
      const here = tile(now.getLocation());
      if (here.z === arrive.z && chebyshev(here, arrive) <= ARRIVE_REACH) return { result: "arrived", ticks, clicked: opened };
      if (host.waitingOn(now) === "dialogue") return { result: "dialogue", ticks, clicked: opened };
      const next = resolveClick(host, now, transport);
      if (!next.error && !next.opensFirst) return { result: "opened", click: next, opened };
    }
    return { result: "blocked", clicked: opened, reason: `${click.thing.name} did not open for "${transport.menu}"` };
  };

  const transportLeg = async (host, leg, deadline, messages) => {
    const { transport, arrive } = leg;
    let click = resolveClick(host, host.resolve(), transport);
    if (click.error) return { result: "blocked", reason: click.error };
    let opened = null;
    if (click.opensFirst) {
      const open = await openFirst(host, transport, arrive, click, deadline, messages);
      if (open.result !== "opened") return open;
      ({ click, opened } = open);
    }
    const p = host.resolve();
    const before = tile(p.getLocation());
    const scene = p.getPrivateArea?.();
    const session = p.getSession?.();
    const messageStart = messages.length;
    const original = click.kind === "object" && family(click.thing.id, transport)
      ? MapObjects.getPrivateArea(p, click.thing.id, new Location(click.thing.x, click.thing.y, before.z)) : null;
    host.send(p, clickPacket(host, p, click));
    const notes = [
      ...(click.byName && transport.id != null ? [`found by name; the live data's id is ${transport.id}`] : []),
      ...(click.renamed ? [`the live game's menu entry is "${transport.menu}"`] : []),
    ];
    const clicked = { kind: click.kind, name: click.thing.name, id: click.thing.id, option: click.option, x: click.thing.x, y: click.thing.y,
      ...(notes.length ? { note: notes.join("; ") } : {}), ...(opened ? { opened } : {}) };
    let outcome = await ride(host, transport, arrive, deadline, messages);
    if (outcome.result === "budget") return { ...outcome, clicked };
    // Opening changes the displayed child, not the player's floor. Continue once, only
    // on the same native loc and unchanged actor/scene; refusal/no change stays blocked.
    const now = host.resolve();
    const pos = tile(now.getLocation());
    if (outcome.result === "stopped" && original && click.option.toLowerCase() === "open"
      && now === p && p.isRegistered() && p.getSession() === session && p.getPrivateArea?.() === scene
      && messages.length === messageStart
      && sameTile(pos, before)
      && MapObjects.getPrivateArea(p, click.thing.id, new Location(click.thing.x, click.thing.y, before.z)) === original
      && World.getProcessCycle() < deadline) {
      const current = host.nearby(p, CLICK_RADIUS).objects.find((o) => o.id === click.thing.id && o.x === click.thing.x && o.y === click.thing.y);
      const option = current && current.displayId !== click.thing.displayId && descent(transport, current);
      if (option) {
        const followup = { kind: "object", thing: current, option };
        host.send(p, clickPacket(host, p, followup));
        clicked.followup = { id: current.id, option, x: current.x, y: current.y };
        outcome = await ride(host, transport, arrive, deadline, messages);
        if (outcome.result === "budget") return { ...outcome, clicked };
      }
    }
    const here = tile(host.resolve().getLocation());
    const from = asTile(transport.from);
    // A door opens and leaves the player in front of it: step through. A door blocking its whole tile (a diagonal
    // door) is opened from whichever tile beside it the click reached, not always the planned one.
    const beside = sameTile(here, from)
      || transport.type === "map-door" && here.z === arrive.z && chebyshev(here, arrive) <= 1;
    if (outcome.result === "stopped" && arrive.z === from.z && chebyshev(arrive, from) <= 1 && beside) {
      const left = deadline - World.getProcessCycle();
      if (left < 1) return { result: "budget", ticks: outcome.ticks, clicked };
      host.send(host.resolve(), { type: "move", worldX: arrive.x, worldY: arrive.y, modifierFlags: 0 });
      const step = await settle(host, Math.min(5, left), arrive);
      messages.push(...step.messages);
      if (step.result === "timeout" && World.getProcessCycle() >= deadline) return { result: "budget", ticks: outcome.ticks + step.ticks, clicked };
      outcome = step.result === "arrived" ? { result: "arrived", ticks: outcome.ticks + step.ticks } : outcome;
    }
    if (outcome.result === "arrived" || outcome.result === "dialogue" || outcome.result === "interface") return { ...outcome, clicked };
    // Taken somewhere else (a ship's deck instead of the dock): carry on from there, and say so.
    if (here.z !== from.z || chebyshev(here, from) > ARRIVE_REACH) {
      return { result: "arrived", ticks: outcome.ticks, clicked, landed: here,
        note: `landed at ${here.x},${here.y},${here.z}; the live data has ${arrive.x},${arrive.y},${arrive.z}` };
    }
    return { result: "blocked", clicked, reason: `nothing happened after "${click.option}" on ${click.thing.name}` };
  };

  // The request's view of the player over the scene's defaults; its waits end the trip when
  // the caller cancels it or (without a `resolve` of the host's own) the player leaves.
  const hostOf = (request) => {
    const given = request.host ?? {};
    const sleep = given.sleepTicks ?? sleepTicks;
    return {
      ...scene, takeMessages: () => [], resolve: () => request.player, ...given,
      send: request.send,
      sleepTicks: async (ticks) => {
        await sleep(ticks);
        if (request.cancelled) throw CANCELLED;
        if (!given.resolve && request.player.isRegistered?.() === false) throw OFFLINE;
      },
    };
  };

  // Whether the legs still to walk start where the player stands, so they need no new plan.
  const startsAt = (leg, here) => {
    const start = leg.kind === "walk" ? leg.tiles[0] : asTile(leg.transport.from);
    return start.z === here.z && chebyshev(start, here) <= (leg.kind === "walk" ? ARRIVE_REACH : 0);
  };

  // player -> the route last estimated for them: a trip that sets off along it needs no second search.
  const estimated = new WeakMap();
  const takeEstimated = (p, wanted, failed) => {
    const last = estimated.get(p);
    estimated.delete(p);
    return last && !failed.size && sameTile(last.from, wanted.from) && sameTile(last.to, wanted.to) && last.exact === wanted.exact
      && last.avoid === wanted.avoid && last.allow === wanted.allow && World.getProcessCycle() - last.at <= ESTIMATE_TICKS ? last.route : null;
  };

  /**
   * Runs a trip to its end: arrived, cancelled, offline, no-route, needs-requirements, blocked,
   * dialogue / interface (something needs answering; start again after), or in-progress when
   * `budgetTicks` ran out.
   *
   * request: { player, goal: {x, y, z}, send: (player, packet) => void, exact?, run?,
   *   budgetTicks?, retryFailed?, avoid?: (x, y, z) => boolean (tiles the route keeps off),
   *   allow?: (transport) => boolean (false leaves a door, boat or shortcut out of the route),
   *   skip?: { areaAt(location) },
   *   host?: overrides of Scene.Travel's helpers plus sleepTicks, takeMessages, resolve,
   *   cancelled?: set true by the caller to end the trip at its next tick }
   */
  const go = async (request) => {
    const { goal, exact = false, run = false, retryFailed = false, skip, avoid, allow } = request;
    const host = hostOf(request);
    const deadline = World.getProcessCycle() + (request.budgetTicks ?? Infinity);
    const messages = [];
    const done = { walked: 0, skipped: 0, legs: [] };
    let trip = null;
    const report = (result, extra = {}) => ({
      result, ...tile(host.resolve().getLocation()), ...extra,
      walkedTiles: done.walked, ...(skip ? { skippedTiles: done.skipped } : {}), legs: done.legs,
      ...(trip?.failed.size ? { routedAround: [...trip.failed.values()] } : {}),
      messages,
    });
    try {
      let p = host.resolve();
      const name = String(p.getUsername()).toLowerCase();
      // Still riding from the last trip (a boat, a cutscene, a climb): let it land first.
      const riding = (q) => !!q.getPrivateArea?.() || host.movementBlocked(q) || host.activity(q).length > 0;
      for (let ticks = 0; riding(p) && ticks < LANDING_TICKS && World.getProcessCycle() < deadline; ticks++) {
        await host.sleepTicks(1);
        p = host.resolve();
      }
      messages.push(...host.takeMessages(p));
      if (p.getPrivateArea?.() && World.getProcessCycle() >= deadline) return report("in-progress", { reason: "still riding; call again" });
      if (p.getPrivateArea?.()) throw new Error("travel plans main-world routes; leave the instance first.");
      const goalKey = `${goal.x},${goal.y},${goal.z}`;
      trip = trips.get(name);
      if (!trip || trip.goal !== goalKey || retryFailed) {
        trip = { goal: goalKey, failed: new Map() };
        trips.set(name, trip);
      }
      const taken = new Set();
      const walk = skip ? skipLeg(skip) : walkLeg;
      let ahead = [];

      while (World.getProcessCycle() < deadline) {
        const here = host.resolve();
        const position = tile(here.getLocation());
        if (position.z === goal.z && chebyshev(position, goal) <= (exact ? 0 : 1)) {
          trips.delete(name);
          return report("arrived");
        }
        if (!ahead.length || !startsAt(ahead[0], position)) {
          const route = takeEstimated(here, { from: position, to: goal, exact, avoid, allow }, trip.failed)
            ?? await plan(host, here, position, goal, { exact, failed: trip.failed, avoid, allow });
          if (!route) {
            // Would a route exist without the requirements? Then say which ones it needs.
            const unrestricted = await plan(host, here, position, goal, { exact, failed: trip.failed, avoid, allow, ignoreRequirements: true });
            if (!unrestricted) return report("no-route");
            const itemGroups = require(DATA_FILE).itemGroups;
            const needs = unrestricted.legs.filter((leg) => leg.kind === "transport")
              .map((leg) => ({ ...describe(leg.transport), unmet: unmet(host, here, leg.transport, itemGroups) }))
              .filter((entry) => entry.unmet.length);
            return report("needs-requirements", { needs });
          }
          ahead = route.legs;
          const first = ahead[0];
          // Planned again after taking it: it didn't get the player past it.
          if (first?.kind === "transport" && taken.has(transportKey(first.transport))) {
            const reason = `${first.transport.menu} was taken but the route still starts with it`;
            trip.failed.set(transportKey(first.transport), { ...describe(first.transport), reason });
            return report("blocked", { reason, transport: describe(first.transport) });
          }
        }
        const [leg, ...rest] = ahead;
        if (!leg) {
          trips.delete(name);
          return report("arrived");
        }
        ahead = rest;
        if (leg.kind === "transport") taken.add(transportKey(leg.transport));
        const result = leg.kind === "transport"
          ? await transportLeg(host, leg, deadline, messages)
          : await walk(host, leg, run, deadline, messages, done);
        if (leg.kind === "transport") {
          done.legs.push({
            ...describe(leg.transport), result: result.result, clicked: result.clicked,
            ...(result.reason ? { reason: result.reason } : {}), ...(result.note ? { note: result.note } : {}),
          });
        }
        if (result.result === "budget") {
          ahead = [leg, ...rest];
          break;
        }
        if (result.result === "dialogue" || result.result === "interface") {
          return report(result.result, { next: rest.slice(0, 5).map(describeLeg) });
        }
        if (result.result === "blocked") {
          if (leg.kind === "transport") trip.failed.set(transportKey(leg.transport), { ...describe(leg.transport), reason: result.reason });
          return report("blocked", { reason: result.reason, ...(leg.kind === "transport" ? { transport: describe(leg.transport) } : {}) });
        }
      }
      return report("in-progress", ahead.length ? { next: ahead.slice(0, 5).map(describeLeg) } : {});
    } catch (error) {
      if (error === CANCELLED) return report("cancelled");
      if (error === OFFLINE) return { result: "offline", walkedTiles: done.walked, legs: done.legs, messages };
      throw error;
    }
  };

  /**
   * The cost of the route a player would take between two tiles (about a tick a tile walked,
   * plus each transport's ticks), or null when there is none they can use.
   * request: { player, from: {x, y, z}, to: {x, y, z}, exact?, avoid?, allow?, host?,
   *   maxTiles?: give up (null) after searching this many tiles }
   * `request.cutOff` is set when there is no way there at all, which costs no route search.
   */
  const estimate = async (request) => {
    const host = hostOf(request);
    const { player, from, to, avoid, allow, maxTiles } = request;
    const exact = request.exact === true;
    try {
      const usable = usableBy(host, player, { avoid, allow });
      const approach = await search(host, pocketsIn(pocketSets, avoid).approach({ from, to, usable, reach: exact ? 0 : 1 }));
      if (!approach) {
        request.cutOff = true;
        return null;
      }
      const route = await plan(host, player, from, to, { exact, failed: new Map(), avoid, allow, maxTiles, approach });
      if (route) estimated.set(player, { from: { ...from }, to: { ...to }, exact, avoid, allow, route, at: World.getProcessCycle() });
      return route && { cost: route.cost, transports: route.legs.filter((leg) => leg.kind === "transport").length };
    } catch (error) {
      if (error === CANCELLED || error === OFFLINE) return null;
      throw error;
    }
  };

  /**
   * Which of the tiles nobody can stand on by walking there, whatever they own (inside a cage).
   * request: { tiles: [{x, y, z}], avoid? }; resolves to a boolean a tile.
   */
  const cutOff = async (request) => {
    const { tiles, avoid } = request;
    const usable = (transport) => !avoid?.(...transport.to);
    const answers = [];
    for (const to of tiles) answers.push(await search({ sleepTicks }, pocketsIn(cageSets, avoid, CAGE_TILES).closed(to, usable), caging));
    return answers;
  };

  /** Floods the pocket around a tile ahead of the first estimate with this `avoid`, at once: for startup. */
  const prepare = ({ at, avoid }) => {
    const flood = pocketsIn(pocketSets, avoid).approach({ from: at, to: at, usable: () => false });
    while (!flood.next().done);
  };

  return { go, estimate, cutOff, prepare };
}

module.exports = {
  createTravel,
  // For tests: plan over these transports (the same shape as transports.json) instead of the
  // imported table; null goes back to it.
  setTransports: (data) => { transportIndex = data ? indexTransports(data) : null; },
};
