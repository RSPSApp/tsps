"use strict";

const Messages = require("./Messages.PlayerSdk");
const { toRegex, pickByName, isRegExp, cannotReach } = require("./Sdk.PlayerSdk");
const { headingToward, FINE_UNITS_PER_TILE } = require("./SeaRoutes.PlayerSdk");

// The player SDK's high layer, shaped like rs-sdk's PlayerActions: whole actions ("walk there",
// "bank these", "chop a tree") built from `sdk` clicks and waits. Every method resolves to
// `{ success, message, reason?, ... }` and only throws when its execution is stopped. Timeouts
// are game ticks (0.6 s). Add new actions here; scripts and the AI use whatever is here.

const GE_GROUP = 465;
const GE_SIDE_ITEMS = 467 << 16;
// How many of the nearest same-named locs a name target weighs by walking distance (a route plan each).
const LOC_WALK_CANDIDATES = 6;
const ge = (child) => (GE_GROUP << 16) | child;
const GE_OFFER_SLOT_FIRST_CHILD = 7;
const GE_SETUP_CHILD = 34;
const GE_CONFIRM_CHILD = 30;
const GE_OFFER_ACTIONS_CHILD = 23;
const GE_COLLECT_ALL_CHILD = 6;
const GE_SETUP_QUANTITY_SLOT = 7;
const GE_SETUP_PRICE_SLOT = 12;
const GE_BUY_SLOT = 3;
const GE_SELL_SLOT = 4;
const CHARACTER_DESIGN_GROUP = 679;
const MAX_WALK_LEGS = 60;
// How near the next planned walk the player must stand to follow it without planning again.
const FOLLOW_SLACK = 3;
// Route planning in one game tick, all bots together: a search runs in slices of PLAN_SLICE tiles (a few ms each) and, once this
// tick's share is spent, goes on next tick, so a plan that finds no way (up to 600 000 tiles, about 2 s at once) never holds a tick.
// Searches take turns first come, first served, PLAN_ACTIVE at a time: shared slice by slice among every waiting bot, each search
// finished only when nearly all had, and each held its open and closed sets meanwhile (live 2026-12-20, 50 bots: a step waited 20 s
// on average for its routes, up to 4 min, with the server 58% idle, and the paused searches held about 730 MB).
const PLAN_MS_PER_TICK = 250;
const PLAN_SLICE = 4000;
const PLAN_ACTIVE = 2;
// A turn not touched for this many ticks is dropped from the line: every live turn touches its own each tick (waiting or searching), so
// this is a script that stopped or is paused. A paused one rejoins at the back when it runs again.
const PLAN_STALE_TICKS = 5;
// A search that has used this much planning time without an answer goes to the back of the line: a short route (a few ms) is not
// held behind a long or failing one (live 2026-12-20, 50 bots: a 5 ms route out of the Wizards' Tower basement waited minutes behind
// searches of about 2 s each to places the bot could not reach).
const PLAN_TURN_MS = 50;
const planning = { tick: -1, ms: 0, line: [] };

/**
 * One search (a generator of planTravel's slices) run within the bots' shared planning time: it waits for its turn in the line
 * (PLAN_ACTIVE run at once, the oldest first), then for this tick's share, a slice at a time. `sdk` needs read.tick and
 * actions.waitForTicks. Returns the search's answer.
 */
async function runPlanning(sdk, search, state = planning, { msPerTick = PLAN_MS_PER_TICK, active = PLAN_ACTIVE, stale = PLAN_STALE_TICKS, turnMs = PLAN_TURN_MS } = {}) {
  const turn = { seen: sdk.client.read.tick(), used: 0 };
  state.line.push(turn);
  const waitTurn = async () => {
    for (;;) {
      const tick = sdk.client.read.tick();
      turn.seen = tick;
      state.line = state.line.filter((t) => t === turn || tick - t.seen <= stale);
      // Dropped while its script was paused: back in the line, at the back, never run beside the line.
      if (!state.line.includes(turn)) state.line.push(turn);
      if (state.line.indexOf(turn) < active) return;
      await sdk.client.actions.waitForTicks(1);
    }
  };
  try {
    await waitTurn();
    for (;;) {
      // Dropped from the line (its script was paused past PLAN_STALE_TICKS): it waits for a turn again.
      if (!state.line.includes(turn)) await waitTurn();
      // Its time used up and others waiting: to the back of the line, and on when its turn comes round again.
      if (turn.used >= turnMs && state.line.length > active) {
        turn.used = 0;
        state.line = [...state.line.filter((t) => t !== turn), turn];
        await waitTurn();
      }
      while (state.tick === sdk.client.read.tick() && state.ms >= msPerTick) { await sdk.client.actions.waitForTicks(1); turn.seen = sdk.client.read.tick(); }
      if (state.tick !== sdk.client.read.tick()) Object.assign(state, { tick: sdk.client.read.tick(), ms: 0 });
      turn.seen = state.tick;
      // Dropped while it waited for that tick: back to the top, where it waits for a turn.
      if (!state.line.includes(turn)) continue;
      const started = Date.now();
      const next = search.next();
      const spent = Date.now() - started;
      state.ms += spent;
      turn.used += spent;
      if (next.done) return next.value;
    }
  } finally {
    state.line = state.line.filter((t) => t !== turn);
  }
}
const BANK_NOTE_VARBIT = 3958;
const DOOR_RETRIES = 3;
// A transport lands within this of where the route says (boats and stairs place loosely).
const TRANSPORT_ARRIVE_REACH = 2;
const TRANSPORT_WAIT_TICKS = 30;
// A travel leg is walked this many path tiles a click (inside the route finder's window).
const WALK_STEP = 30;
const WALK_STEP_TICKS = 40;
// Sailing: a heading is checked this often (ticks), a waypoint counts as reached this near, and a route is planned
// again after this long, or when the boat has made no headway for STALL ticks (it ran aground or is boxed in).
const SAIL_CHECK_TICKS = 2;
const SAIL_REACHED_TILES = 3;
const SAIL_REPLAN_TICKS = 40;
const SAIL_STALL_TICKS = 10;
const SAIL_MAX_REPLANS = 6;
const HEADING_ANGLE = 2048 / 16;

const ok = (message, extra = {}) => ({ success: true, message, ...extra });
const fail = (reason, message, extra = {}) => ({ success: false, reason, message, ...extra });
// What a wait's condition answers when the game said "I can't reach that!": the click will not happen, so the wait ends.
const CANT_REACH = Symbol("cant_reach");
// The anvil's smithing grid as the cache draws it (client script 430): each bar's products and their components, written from the
// cache by `yarn dump:smithing` (whose --check fails when the cache changes). The quantity row's components 3-7 are 1, 5, 10, X, All.
const ANVIL_LAYOUT = require("../skills/data/smithing-anvil-layout.json");
const SMITH_ALL_COMPONENT = 7;
const chebyshev = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
const sameTile = (a, b) => a.x === b.x && a.y === b.y && a.z === b.z;
const itemOptions = (core, id) => (core.CacheDefinitions.getItem(id)?.inventoryActions ?? []).filter(Boolean);

class PlayerActions {
  /** @param {import("./Sdk.PlayerSdk").PlayerSDK} sdk */
  constructor(sdk) {
    this.sdk = sdk;
    this.core = sdk.core;
  }
  // ---------------------------------------------------------------------------------------
  // Targets: an entry from an sdk read, or a name pattern resolved the rs-sdk way
  // ---------------------------------------------------------------------------------------

  _npc(target, option) {
    if (target && typeof target === "object" && !isRegExp(target)) return this.sdk.client.read.getNearbyNpc(target.index);
    return this.sdk.client.read.findNearbyNpc(target, { option });
  }

  _loc(target, option) {
    if (target && typeof target === "object" && !isRegExp(target)) return this.sdk.client.read.getNearbyLoc(target.x, target.y, target.id);
    const nearest = this.sdk.client.read.findNearbyLoc(target, { option });
    if (!nearest) return null;
    // The nearest on the map can be behind a wall: among the few closest of that name, the one with the shortest walk, as a
    // player picks the tree he can get to. A walk is never shorter than the straight line, so farther ones stop the search.
    const same = this.sdk.client.read.getNearbyLocs()
      .filter((loc) => loc.name === nearest.name && (!option || this._hasOption(loc, option)))
      .sort((a, b) => a.distance - b.distance)
      .slice(0, LOC_WALK_CANDIDATES);
    let best = null;
    let bestTiles = Infinity;
    for (const loc of same) {
      if (loc.distance >= bestTiles) break;
      const route = this.sdk.client.queries.findPath(loc.x, loc.y);
      if (route.result === "planned" && route.tiles < bestTiles) [best, bestTiles] = [loc, route.tiles];
    }
    return best ?? nearest;
  }

  _player(target) {
    if (target && typeof target === "object" && !isRegExp(target)) return this.sdk.client.read.getNearbyPlayers({ radius: 64 }).find((p) => p.index === target.index) ?? null;
    return this.sdk.client.read.findNearbyPlayer(target);
  }

  _inv(target, accept = () => true) {
    if (target && typeof target === "object" && !isRegExp(target)) {
      const item = this.sdk.client.read.getInventoryItem(target.slot);
      return item && item.id === target.id ? item : null;
    }
    if (typeof target === "number") return this.sdk.client.read.getInventory().find((item) => item.id === target && accept(item)) ?? null;
    const regex = toRegex(target);
    return this.sdk.client.read.getInventory().find((item) => regex.test(item.name) && accept(item)) ?? null;
  }

  /** Whether the bank deposit box (interface bank_depositbox) is open. */
  _depositBoxOpen() {
    const group = this.sdk.data?.cache?.interface("bank_depositbox");
    return group != null && this.sdk.client.read.isInterfaceOpen?.(group) === true;
  }

  /**
   * One item op on the group storage (shared_bank:items) or its backpack (shared_bank_side:items), from the inventory the client
   * draws it from. Ops as the cache draws them (shared_bank_drawitem): 2-4 one, five, ten; 6 asks X; 7 All.
   */
  async _groupStorageOp(componentName, inventoryName, target, amount, verb) {
    const main = this.sdk.data.cache.interface("shared_bank");
    if (main == null || !this.sdk.client.read.isInterfaceOpen(main)) return fail("storage_closed", "The group storage is not open");
    const regex = toRegex(target);
    const item = this.sdk.client.read.getWidgetItems(this.sdk.data.cache.inv(inventoryName)).find((entry) => regex.test(entry.name));
    if (!item) return fail("no_item", `No ${target} there`);
    const op = amount === 1 ? 2 : amount === 5 ? 3 : amount === 10 ? 4 : amount === -1 || amount === "all" ? 7 : 6;
    this.sdk.client.write.clickComponentWithOption(this.sdk.data.cache.component(componentName), op, item.slot, item.id);
    if (op === 6) this.sdk.client.write.countDialog(amount); // X: type the amount the prompt asks for
    await this.sdk.client.actions.waitForTicks(1);
    return ok(`${verb} ${item.name}`, { item });
  }

  /** The newest chat line's serial: what came before a click. */
  _chatSerial() {
    return this.sdk.client.read.getChat?.({ limit: 1 }).at(-1)?.serial ?? 0;
  }

  /** Whether the game has said "I can't reach that!" since `since` (a chat line the client shows). */
  _cantReach(since) {
    return cannotReach(this.sdk.client.read.getChat?.({ types: ["game"], limit: 10 }) ?? [], since);
  }

  _hasOption(entry, option) {
    return (entry?.options ?? []).some((label) => label.toLowerCase() === option.toLowerCase());
  }
  // ---------------------------------------------------------------------------------------
  // Getting about
  // ---------------------------------------------------------------------------------------

  /** walkTo on this floor: the route planner, doors and gates opened on the way. */
  async _walkOnFloor(x, y, tolerance, deadline, { stopOnQuestion = false } = {}) {
    let doorTries = 0;
    for (let leg = 0; leg < MAX_WALK_LEGS; leg++) {
      const here = this.sdk.client.read.getPlayer();
      if (chebyshev(here, { x, y }) <= tolerance) return ok(`Arrived at (${here.x}, ${here.y})`, { x: here.x, y: here.y });
      if (this.sdk.client.read.tick() >= deadline) return fail("timeout", `Walk timed out at (${here.x}, ${here.y}), destination (${x}, ${y})`);
      const route = this.sdk.client.queries.findPath(x, y);
      if (route.result !== "planned" || !route.waypoints.length) return fail("cant_reach", `No route from (${here.x}, ${here.y}) to (${x}, ${y})`);
      // A route that stops short (the goal is behind a wall) is no way there: travel finds one.
      if (chebyshev(route.waypoints.at(-1), { x, y }) > Math.max(tolerance, 1)) {
        return fail("cant_reach", `The walk from (${here.x}, ${here.y}) stops short of (${x}, ${y})`);
      }
      // Walk to the first door on the route, or as far as the route goes.
      const doorAt = route.waypoints.findIndex((point) => point.door);
      const next = doorAt >= 0 ? route.waypoints[Math.max(0, doorAt - 1)] : route.waypoints.at(-1);
      if (doorAt === 0 || (doorAt > 0 && chebyshev(here, next) <= 1)) {
        const door = route.waypoints[doorAt].doors?.[0];
        if (!door || ++doorTries > DOOR_RETRIES) {
          if (door) this.sdk.client.actions.blockDoorTemporarily(door.x, door.y, door.z);
          doorTries = 0;
          continue;
        }
        this.sdk.client.write.interactLoc(door.x, door.y, door.id, door.option);
        await this.sdk.client.actions.waitForSettle(20);
        if (stopOnQuestion) {
          const dialog = await this._throughStatements();
          if (dialog?.kind === "options") {
            const name = this.sdk.client.read.getNearbyLoc(door.x, door.y, door.id)?.name ?? "The door";
            return fail("dialogue", `${name} asks a question: answer it, then walk on`, { clicked: door, dialog });
          }
        }
        const beyond = route.waypoints[doorAt + 1] ?? route.waypoints[doorAt];
        this.sdk.client.write.walk(beyond.x, beyond.y);
        await this.sdk.client.actions.waitForSettle(30, beyond);
        continue;
      }
      this.sdk.client.write.walk(next.x, next.y);
      const settled = await this.sdk.client.actions.waitForSettle(Math.min(100, Math.max(1, deadline - this.sdk.client.read.tick())), next);
      if (settled.result === "dialogue" || settled.result === "interface") await this.dismissBlockingUI();
      const now = this.sdk.client.read.getPlayer();
      if (now.x === here.x && now.y === here.y && settled.result !== "arrived") {
        return fail("stuck", `Stuck at (${now.x}, ${now.y}) on the way to (${x}, ${y})`);
      }
    }
    return fail("timeout", `Gave up walking to (${x}, ${y}) after ${MAX_WALK_LEGS} legs`);
  }

  async _travel(x, y, z, tolerance, deadline, { teleports = false, stopOnQuestion = false } = {}) {
    const avoid = new Set();
    const legs = []; // what was taken, for the result
    const taken = new Set();
    const done = (result) => ({ ...result, legs });
    const at = () => this.sdk.client.read.getPlayer();
    // The planned legs still ahead: followed as they are, planned again only when a leg fails, after a teleport, or when the player
    // stands off the next leg (live 2026-12-20: each door or stair on a route planned the whole rest of the way again, and route
    // searching took 40% of the server with 50 bots).
    let ahead = [];
    // A walk planned before a door or stair it has since taken can be out of date (a door shut since): it fails once, the rest of the
    // way is planned again from where it stopped, and only a walk that fails on a fresh plan fails the trip.
    let planned = false;
    for (let leg = 0; leg < MAX_WALK_LEGS; leg++) {
      const here = at();
      if (here.z === z && chebyshev(here, { x, y }) <= tolerance) return done(ok(`Arrived at (${here.x}, ${here.y}, ${here.z})`, { x: here.x, y: here.y, z: here.z }));
      if (this.sdk.client.read.tick() >= deadline) return done(fail("timeout", `Travel timed out at (${here.x}, ${here.y}, ${here.z}), destination (${x}, ${y}, ${z})`));
      // Plans run on the game thread and bots resume together: planRoute spreads each over ticks within their shared share.
      // Off the next walk (a transport landed it elsewhere): planned again from here.
      if (ahead[0]?.kind === "walk" && !ahead[0].tiles.some((t) => t.z === here.z && chebyshev(t, here) <= FOLLOW_SLACK)) ahead = [];
      if (!ahead.length) {
        const route = await this.planRoute(x, y, z, { avoid: [...avoid], exact: tolerance === 0, teleports });
        if (route.result === "needs-requirements") {
          return done(fail("needs_requirements", `The way to (${x}, ${y}, ${z}) needs: ${route.needs.map((need) => `${need.menu} (${need.unmet.join(", ")})`).join("; ")}`, { needs: route.needs }));
        }
        if (route.result !== "planned") return done(fail("cant_reach", `No route from (${here.x}, ${here.y}, ${here.z}) to (${x}, ${y}, ${z})`));
        ahead = route.legs;
        planned = true;
      }
      // A walk the player is already at the end of is no step.
      while (ahead[0]?.kind === "walk" && sameTile(ahead[0].tiles.at(-1), here)) ahead.shift();
      const steps = ahead;
      const next = steps[0];
      if (!next) continue;
      if (next?.kind === "teleport") {
        // Cast it from the spellbook, as a player clicks the spell, and wait to land near where it goes.
        const { teleport } = next;
        const from = at();
        // A spell it cannot click (no such spell in the cache) is a teleport not taken: avoided, and the route planned without it.
        ahead = [];
        try { this.sdk.client.write.spellOnTarget(teleport.name); } catch (error) {
          legs.push({ teleport: teleport.name, to: teleport.to, landed: false, error: String(error?.message ?? error) });
          avoid.add(next.key);
          continue;
        }
        const landed = await this._waitUntil(() => { const now = at(); return now.z === teleport.to.z && chebyshev(now, teleport.to) <= 10 && chebyshev(now, from) > 10; },
          (teleport.ticks ?? 5) + 10);
        legs.push({ teleport: teleport.name, to: teleport.to, landed: !!landed });
        if (!landed) avoid.add(next.key);
        continue;
      }
      if (!steps.some((leg) => leg.kind === "transport" || leg.kind === "teleport")) {
        // Only walking left: walk the planned tiles to the end, then see where that left us.
        let stale = false;
        for (const walk of steps) {
          const walked = await this._walkTiles(walk.tiles, deadline);
          legs.push({ walk: walk.tiles.length - 1, to: walk.tiles.at(-1) });
          if (!walked.success && !planned) { stale = true; break; }
          if (!walked.success) return done(walked);
        }
        if (stale) { ahead = []; continue; }
        const now = at();
        if (now.z === z && chebyshev(now, { x, y }) <= Math.max(tolerance, 1)) return done(ok(`Arrived at (${now.x}, ${now.y}, ${now.z})`, { x: now.x, y: now.y, z: now.z }));
        return done(fail("cant_reach", `Stopped at (${now.x}, ${now.y}, ${now.z}), short of (${x}, ${y}, ${z})`));
      }
      if (next.kind === "walk") {
        const walked = await this._walkTiles(next.tiles, deadline);
        legs.push({ walk: next.tiles.length - 1, to: next.tiles.at(-1) });
        if (!walked.success && !planned) { ahead = []; continue; }
        if (!walked.success) return done(walked);
        ahead.shift();
        planned = false;
        continue;
      }
      // Planned again after taking it: it didn't get the player past it.
      if (taken.has(next.key)) {
        avoid.add(next.key);
        ahead = [];
        legs.push({ transport: next.transport.menu, failed: "taken, but the route still starts with it" });
        continue;
      }
      taken.add(next.key);
      const crossed = await this._takeTransport(next, deadline, { stopOnQuestion });
      legs.push({ transport: next.transport.menu, ...(crossed.success ? {} : { failed: crossed.message }) });
      if (crossed.reason === "dialogue") return done(crossed);
      if (!crossed.success) { avoid.add(next.key); ahead = []; } else { ahead.shift(); planned = false; }
    }
    return done(fail("timeout", `Gave up travelling to (${x}, ${y}, ${z}) after ${MAX_WALK_LEGS} legs`));
  }

  /**
   * Walk a planned path (a travel leg's tiles), a click at most WALK_STEP tiles along it at a time,
   * picking up from the path tile nearest the player.
   */
  async _walkTiles(tiles, deadline) {
    const last = tiles.length - 1;
    let stuckAt = null;
    while (this.sdk.client.read.tick() < deadline) {
      const here = this.sdk.client.read.getPlayer();
      const end = tiles[last];
      if (here.x === end.x && here.y === end.y && here.z === end.z) return ok(`Walked to (${end.x}, ${end.y}, ${end.z})`);
      let at = 0;
      tiles.forEach((tile, index) => {
        if (tile.z === here.z && chebyshev(tile, here) <= chebyshev(tiles[at], here)) at = index;
      });
      const target = tiles[Math.min(last, at + WALK_STEP)];
      this.sdk.client.write.walk(target.x, target.y);
      const settled = await this.sdk.client.actions.waitForSettle(Math.max(1, Math.min(WALK_STEP_TICKS, deadline - this.sdk.client.read.tick())), target);
      if (settled.result === "dialogue" || settled.result === "interface") await this.dismissBlockingUI();
      if (settled.result === "arrived") {
        stuckAt = null;
        continue;
      }
      const now = this.sdk.client.read.getPlayer();
      // Stuck twice on one tile: something the map says is open isn't.
      if (stuckAt && stuckAt.x === now.x && stuckAt.y === now.y && stuckAt.z === now.z) {
        return fail("stuck", `Stuck at (${now.x}, ${now.y}, ${now.z}) walking to (${target.x}, ${target.y}, ${target.z})`);
      }
      stuckAt = now;
    }
    return fail("timeout", `Ran out of time walking to (${tiles[last].x}, ${tiles[last].y}, ${tiles[last].z})`);
  }

  /** Click through what is only said (no choice to make) and return the question that follows, or null when none is asked. */
  async _throughStatements() {
    for (let i = 0; i < 10; i++) {
      const dialog = this.sdk.client.read.getDialog();
      if (!dialog || dialog.kind === "options") return dialog ?? null;
      this.sdk.client.write.continueDialog();
      await this.sdk.client.actions.waitForTicks(1);
    }
    return this.sdk.client.read.getDialog();
  }

  /** waitForCondition, false on its timeout; a stop or abort still throws. */
  async _waitUntil(predicate, ticks) {
    try {
      return await this.sdk.client.actions.waitForCondition(predicate, ticks);
    } catch (error) {
      if (/^Condition not met within/.test(error?.message ?? "")) return false;
      throw error;
    }
  }

  /** Click a planned transport and wait to land near where it goes. */
  async _takeTransport({ transport, arrive }, deadline, { stopOnQuestion = false } = {}) {
    // A short hop (a door, a wall) lands on its one tile; longer rides (boats, stairs) land loosely.
    const from = { x: transport.from[0], y: transport.from[1], z: transport.from[2] };
    const reach = from.z === arrive.z && chebyshev(from, arrive) <= TRANSPORT_ARRIVE_REACH ? 0 : TRANSPORT_ARRIVE_REACH;
    const landed = () => {
      const now = this.sdk.client.read.getPlayer();
      return now.z === arrive.z && chebyshev(now, arrive) <= reach;
    };
    const ride = Math.min(Math.max(1, deadline - this.sdk.client.read.tick()), (transport.ticks ?? 1) * 2 + TRANSPORT_WAIT_TICKS);
    for (let click = 0; click < 2; click++) {
      const clicked = this.sdk.client.actions.clickTransport(transport);
      if (clicked.error) return fail("blocked", clicked.error);
      await this._waitUntil(() => landed() || !!this.sdk.client.read.getDialog(), ride);
      if (landed()) return ok(`${clicked.option} ${clicked.name}`, { clicked });
      // With stopOnQuestion, what is only said first is clicked through, so a question after it (Femi's) stops the walk too.
      const dialog = stopOnQuestion ? await this._throughStatements() : this.sdk.client.read.getDialog();
      if (dialog?.kind === "options") return fail("dialogue", `${clicked.name} asks a question: answer it, then walk on`, { clicked, dialog });
      if (dialog) {
        await this.dismissBlockingUI();
        if (landed()) return ok(`${clicked.option} ${clicked.name}`, { clicked });
      }
      // An opened door leaves the player in front of it: step through.
      if (arrive.z === from.z && chebyshev(arrive, from) <= 1 && !clicked.opensFirst) {
        this.sdk.client.write.walk(arrive.x, arrive.y);
        await this.sdk.client.actions.waitForSettle(5, arrive);
        if (landed()) return ok(`${clicked.option} ${clicked.name}`, { clicked });
      }
      if (!clicked.opensFirst) return fail("blocked", `Nothing happened after ${clicked.option} on ${clicked.name}`, { clicked });
    }
    return fail("blocked", `${transport.menu} did not open`);
  }
  // ---------------------------------------------------------------------------------------
  // Clicking things
  // ---------------------------------------------------------------------------------------
  // ---------------------------------------------------------------------------------------
  // Items
  // ---------------------------------------------------------------------------------------
  // ---------------------------------------------------------------------------------------
  // Combat and prayer
  // ---------------------------------------------------------------------------------------
  // ---------------------------------------------------------------------------------------
  // Skilling
  // ---------------------------------------------------------------------------------------
  // ---------------------------------------------------------------------------------------
  // Banks and shops
  // ---------------------------------------------------------------------------------------
  // ---------------------------------------------------------------------------------------
  // Trading with players
  // ---------------------------------------------------------------------------------------
  // ---------------------------------------------------------------------------------------
  // The Grand Exchange
  // ---------------------------------------------------------------------------------------
  // ---------------------------------------------------------------------------------------
  // Waits
  // ---------------------------------------------------------------------------------------
}

module.exports = { PlayerActions, runPlanning, PLAN_ACTIVE, PLAN_MS_PER_TICK, PLAN_TURN_MS };

// The helpers the topic files share with this class (they are the same bindings, not copies).
Object.defineProperty(module.exports, "shared", { value: { ANVIL_LAYOUT, BANK_NOTE_VARBIT, CANT_REACH, CHARACTER_DESIGN_GROUP, DOOR_RETRIES, FINE_UNITS_PER_TILE, FOLLOW_SLACK, GE_BUY_SLOT, GE_COLLECT_ALL_CHILD, GE_CONFIRM_CHILD, GE_GROUP, GE_OFFER_ACTIONS_CHILD, GE_OFFER_SLOT_FIRST_CHILD, GE_SELL_SLOT, GE_SETUP_CHILD, GE_SETUP_PRICE_SLOT, GE_SETUP_QUANTITY_SLOT, GE_SIDE_ITEMS, HEADING_ANGLE, LOC_WALK_CANDIDATES, MAX_WALK_LEGS, Messages, PLAN_ACTIVE, PLAN_MS_PER_TICK, PLAN_SLICE, PLAN_STALE_TICKS, PLAN_TURN_MS, PlayerActions, SAIL_CHECK_TICKS, SAIL_MAX_REPLANS, SAIL_REACHED_TILES, SAIL_REPLAN_TICKS, SAIL_STALL_TICKS, SMITH_ALL_COMPONENT, TRANSPORT_ARRIVE_REACH, TRANSPORT_WAIT_TICKS, WALK_STEP, WALK_STEP_TICKS, cannotReach, chebyshev, fail, ge, headingToward, isRegExp, itemOptions, ok, pickByName, planning, runPlanning, sameTile, toRegex }, enumerable: false });

// The methods of PlayerActions, by group and topic (docs/player-sdk.md, "Where the code lives").
require("./MixIn.PlayerSdk").install(PlayerActions, [
  require("./client/actions/GettingAbout.PlayerSdk"),
  require("./client/actions/ClickingThings.PlayerSdk"),
  require("./client/actions/Items.PlayerSdk"),
  require("./client/actions/CombatPrayer.PlayerSdk"),
  require("./client/actions/Skilling.PlayerSdk"),
  require("./client/actions/BanksShops.PlayerSdk"),
  require("./client/actions/TradingWithPlayers.PlayerSdk"),
  require("./client/actions/GrandExchange.PlayerSdk"),
  require("./client/actions/Waits.PlayerSdk"),
]);
