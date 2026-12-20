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
// A Quest Helper reply to another session this recent means that player's own panel is open (it evaluates about once a tick).
const PANEL_RECENT_TICKS = 10;
// How long a run's first ask watches for the panel before it sends: the mirror records only from the run's first read on.
const PANEL_WATCH_TICKS = 3;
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

  #npc(target, option) {
    if (target && typeof target === "object" && !isRegExp(target)) return this.sdk.client.read.getNearbyNpc(target.index);
    return this.sdk.client.read.findNearbyNpc(target, { option });
  }

  #loc(target, option) {
    if (target && typeof target === "object" && !isRegExp(target)) return this.sdk.client.read.getNearbyLoc(target.x, target.y, target.id);
    const nearest = this.sdk.client.read.findNearbyLoc(target, { option });
    if (!nearest) return null;
    // The nearest on the map can be behind a wall: among the few closest of that name, the one with the shortest walk, as a
    // player picks the tree he can get to. A walk is never shorter than the straight line, so farther ones stop the search.
    const same = this.sdk.client.read.getNearbyLocs()
      .filter((loc) => loc.name === nearest.name && (!option || this.#hasOption(loc, option)))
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

  #player(target) {
    if (target && typeof target === "object" && !isRegExp(target)) return this.sdk.client.read.getNearbyPlayers({ radius: 64 }).find((p) => p.index === target.index) ?? null;
    return this.sdk.client.read.findNearbyPlayer(target);
  }

  #inv(target, accept = () => true) {
    if (target && typeof target === "object" && !isRegExp(target)) {
      const item = this.sdk.client.read.getInventoryItem(target.slot);
      return item && item.id === target.id ? item : null;
    }
    if (typeof target === "number") return this.sdk.client.read.getInventory().find((item) => item.id === target && accept(item)) ?? null;
    const regex = toRegex(target);
    return this.sdk.client.read.getInventory().find((item) => regex.test(item.name) && accept(item)) ?? null;
  }

  /** Whether the bank deposit box (interface bank_depositbox) is open. */
  #depositBoxOpen() {
    const group = this.sdk.data?.cache?.interface("bank_depositbox");
    return group != null && this.sdk.client.read.isInterfaceOpen?.(group) === true;
  }

  /**
   * One item op on the group storage (shared_bank:items) or its backpack (shared_bank_side:items), from the inventory the client
   * draws it from. Ops as the cache draws them (shared_bank_drawitem): 2-4 one, five, ten; 6 asks X; 7 All.
   */
  async #groupStorageOp(componentName, inventoryName, target, amount, verb) {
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
  #chatSerial() {
    return this.sdk.client.read.getChat?.({ limit: 1 }).at(-1)?.serial ?? 0;
  }

  /** Whether the game has said "I can't reach that!" since `since` (a chat line the client shows). */
  #cantReach(since) {
    return cannotReach(this.sdk.client.read.getChat?.({ types: ["game"], limit: 10 }) ?? [], since);
  }

  #hasOption(entry, option) {
    return (entry?.options ?? []).some((label) => label.toLowerCase() === option.toLowerCase());
  }

  // ---------------------------------------------------------------------------------------
  // Getting about
  // ---------------------------------------------------------------------------------------

  /**
   * Walk to a tile, as a player would: on this floor it plans the route, walks it leg by leg, opens
   * closed doors and gates on the way and replans when blocked. On another floor (`z`), or when no
   * walk gets there, it travels: the route joins the walking by the live game's stairs, ladders,
   * shortcuts, boats and other transports this player meets the requirements of (sdk.planTravel),
   * and clicks each. Arrives within `tolerance` tiles, on floor `z` (default: this one). With `teleports`, the route may start with
   * a teleport this player can cast (a spell or home teleport, its levels met and its runes in the bag or from a worn staff; a rune pouch is not counted) when that is quicker; off by default.
   * With `stopOnQuestion`, a door or gate whose click asks a question (Femi at the Tree Gnome Stronghold's gate) stops the walk with
   * `dialogue`, as a transport's question does: answer it (navigateDialog), then walk on. Off by default: the walk closes it and goes another way.
   */
  async walkTo(x, y, tolerance = 3, { timeoutTicks = 500, run, z, teleports = false, stopOnQuestion = false } = {}) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return fail("bad_args", `walkTo needs numeric coordinates, got (${x}, ${y})`);
    if (z !== undefined && (!Number.isInteger(z) || z < 0 || z > 3)) return fail("bad_args", `walkTo's z is a floor, 0-3, got ${z}`);
    const deadline = this.sdk.client.read.tick() + timeoutTicks;
    if (run !== undefined && this.sdk.client.read.getPlayer().running !== run) this.sdk.client.write.setRun(run);
    await this.dismissBlockingUI();
    if (teleports) return this.#travel(x, y, z ?? this.sdk.client.read.getPlayer().z, tolerance, deadline, { teleports, stopOnQuestion });
    if (z !== undefined && z !== this.sdk.client.read.getPlayer().z) return this.#travel(x, y, z, tolerance, deadline, { stopOnQuestion });
    const walked = await this.#walkOnFloor(x, y, tolerance, deadline, { stopOnQuestion });
    if (walked.success || !["cant_reach", "stuck"].includes(walked.reason)) return walked;
    return this.#travel(x, y, this.sdk.client.read.getPlayer().z, tolerance, deadline, { stopOnQuestion });
  }

  /** walkTo on this floor: the route planner, doors and gates opened on the way. */
  async #walkOnFloor(x, y, tolerance, deadline, { stopOnQuestion = false } = {}) {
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
          const dialog = await this.#throughStatements();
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

  /**
   * walkTo by travel: sdk.planTravel's route, walked on each floor and its transports clicked. A
   * transport that does not take the player where the route says is routed around.
   */
  /**
   * queries.planTravel(x, y, z, options), the same answer, spread over game ticks: it searches a slice at a time and waits a tick
   * whenever the bots' shared share of this tick is spent, so a long or failing search never stalls the game. Searches take turns,
   * first come first served, PLAN_ACTIVE at a time; one that has used PLAN_TURN_MS without an answer goes to the back of the line.
   * Use it for any plan whose route may be long or not exist; a script waits for it as for any action.
   */
  async planRoute(x, y, z, options = {}) {
    const generator = this.sdk[require("./Travel.PlayerSdk").PLANNING];
    // An SDK without the generator form (a test double) plans at once, still within the tick's share.
    const search = typeof generator === "function" ? generator.call(this.sdk, x, y, z, { ...options, slice: PLAN_SLICE })
      : (function* (sdk) { return sdk.client.queries.planTravel(x, y, z, options); })(this.sdk);
    return runPlanning(this.sdk, search);
  }

  async #travel(x, y, z, tolerance, deadline, { teleports = false, stopOnQuestion = false } = {}) {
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
        const landed = await this.#waitUntil(() => { const now = at(); return now.z === teleport.to.z && chebyshev(now, teleport.to) <= 10 && chebyshev(now, from) > 10; },
          (teleport.ticks ?? 5) + 10);
        legs.push({ teleport: teleport.name, to: teleport.to, landed: !!landed });
        if (!landed) avoid.add(next.key);
        continue;
      }
      if (!steps.some((leg) => leg.kind === "transport" || leg.kind === "teleport")) {
        // Only walking left: walk the planned tiles to the end, then see where that left us.
        let stale = false;
        for (const walk of steps) {
          const walked = await this.#walkTiles(walk.tiles, deadline);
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
        const walked = await this.#walkTiles(next.tiles, deadline);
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
      const crossed = await this.#takeTransport(next, deadline, { stopOnQuestion });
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
  async #walkTiles(tiles, deadline) {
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
  async #throughStatements() {
    for (let i = 0; i < 10; i++) {
      const dialog = this.sdk.client.read.getDialog();
      if (!dialog || dialog.kind === "options") return dialog ?? null;
      this.sdk.client.write.continueDialog();
      await this.sdk.client.actions.waitForTicks(1);
    }
    return this.sdk.client.read.getDialog();
  }

  /** waitForCondition, false on its timeout; a stop or abort still throws. */
  async #waitUntil(predicate, ticks) {
    try {
      return await this.sdk.client.actions.waitForCondition(predicate, ticks);
    } catch (error) {
      if (/^Condition not met within/.test(error?.message ?? "")) return false;
      throw error;
    }
  }

  /** Click a planned transport and wait to land near where it goes. */
  async #takeTransport({ transport, arrive }, deadline, { stopOnQuestion = false } = {}) {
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
      await this.#waitUntil(() => landed() || !!this.sdk.client.read.getDialog(), ride);
      if (landed()) return ok(`${clicked.option} ${clicked.name}`, { clicked });
      // With stopOnQuestion, what is only said first is clicked through, so a question after it (Femi's) stops the walk too.
      const dialog = stopOnQuestion ? await this.#throughStatements() : this.sdk.client.read.getDialog();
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

  /** Open the nearest closed door or gate (or the one given). */
  async openDoor(target = /door|gate/i) {
    const door = this.#loc(target, "Open");
    if (!door) return fail("not_found", "No closed door or gate nearby");
    this.sdk.client.write.interactLoc(door.x, door.y, door.id, "Open");
    await this.sdk.client.actions.waitForSettle(20);
    const still = this.sdk.client.read.getNearbyLoc(door.x, door.y, door.id);
    return still && this.#hasOption(still, "Open") ? fail("still_closed", `${door.name} did not open`, { door }) : ok(`Opened ${door.name}`, { door });
  }

  /** Close whatever stands in the way: dialogues are clicked through, modals closed. */
  async dismissBlockingUI() {
    for (let i = 0; i < 10; i++) {
      const dialog = this.sdk.client.read.getDialog();
      if (dialog && dialog.kind !== "options") {
        this.sdk.client.write.continueDialog();
        await this.sdk.client.actions.waitForTicks(1);
        continue;
      }
      if (dialog || this.sdk.client.read.getPlayer().open === "interface" || this.sdk.client.read.getPrompt()) {
        this.sdk.client.write.closeModal();
        await this.sdk.client.actions.waitForTicks(1);
        continue;
      }
      return;
    }
  }

  /** Close the open interface or dialogue, as its close button or Escape would. */
  async closeInterface() {
    this.sdk.client.write.closeModal();
    await this.sdk.client.actions.waitForTicks(1);
    return ok("Closed");
  }

  /** Make a new character's first steps: accept a random design if the designer is open. */
  async skipTutorial({ randomizeAppearance = true } = {}) {
    if (this.sdk.client.read.isInterfaceOpen(CHARACTER_DESIGN_GROUP)) {
      if (randomizeAppearance) this.sdk.client.write.randomizeCharacterDesign();
      await this.sdk.client.actions.waitForTicks(2);
    }
    await this.dismissBlockingUI();
    return ok("Ready to play");
  }

  /**
   * Sail the boat this player is aboard to within `tolerance` tiles of (x, y): the route over open water that keeps the
   * whole hull off the land (sdk.planSail), steered by the helm's 16 headings, planned again when the boat is blown off,
   * blocked or runs aground. The player must be at the helm (`interactLoc(/^Helm$/, "Navigate")`); the first heading
   * starts the boat as the game's own setting says. On arrival it lowers the sails (`stop`, default true). Succeeds
   * with `{ x, y }`, the sea tile reached; fails `not_aboard`, `cant_reach`, `aground` or `timeout`.
   */
  async sailTo(x, y, tolerance = 3, { timeoutTicks = 2000, stop = true } = {}) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return fail("bad_args", `sailTo needs numeric coordinates, got (${x}, ${y})`);
    const deadline = this.sdk.client.read.tick() + timeoutTicks;
    const boatNow = () => this.sdk.client.read.getWorldEntities().find((entity) => entity.aboard) ?? null;
    const tileOf = (boat) => ({ x: Math.floor(boat.fineX / FINE_UNITS_PER_TILE), y: Math.floor(boat.fineY / FINE_UNITS_PER_TILE) });
    let route = null;
    let routeAt = 0;
    let next = 0;
    let replans = 0;
    let lastTile = null;
    let stalledFor = 0;
    for (;;) {
      const boat = boatNow();
      if (!boat) return fail("not_aboard", "Not aboard a boat: board it and take the helm first");
      const here = tileOf(boat);
      if (chebyshev(here, { x, y }) <= tolerance) {
        if (stop) await this.interactLoc(/^Sails$/, "Un-set").catch(() => null);
        return ok(`Sailed to (${here.x}, ${here.y})`, { x: here.x, y: here.y });
      }
      if (this.sdk.client.read.tick() >= deadline) return fail("timeout", `Sailing timed out at (${here.x}, ${here.y}), destination (${x}, ${y})`);
      stalledFor = lastTile && here.x === lastTile.x && here.y === lastTile.y && boat.moveMode !== 0 ? stalledFor + SAIL_CHECK_TICKS : 0;
      lastTile = here;
      if (!route || stalledFor >= SAIL_STALL_TICKS || this.sdk.client.read.tick() - routeAt >= SAIL_REPLAN_TICKS) {
        if (route && stalledFor >= SAIL_STALL_TICKS && ++replans > SAIL_MAX_REPLANS) return fail("aground", `The boat makes no headway at (${here.x}, ${here.y})`);
        const planned = this.sdk.client.queries.planSail(x, y, { tolerance: Math.max(0, tolerance - 1) });
        if (planned.result === "not-aboard") return fail("not_aboard", "Not aboard a boat");
        if (planned.result !== "planned") return fail("cant_reach", `No way over open water from (${here.x}, ${here.y}) to (${x}, ${y}): ${planned.reason}`);
        route = planned;
        routeAt = this.sdk.client.read.tick();
        next = 0;
        stalledFor = 0;
      }
      while (next < route.waypoints.length - 1 && chebyshev(here, route.waypoints[next]) <= SAIL_REACHED_TILES) next++;
      const heading = headingToward(here, route.waypoints[next]);
      if ((Math.round(boat.heading / HEADING_ANGLE) & 15) !== heading) this.sdk.client.write.setHeading(heading);
      // With the sails down (stopped, e.g. after an earlier sailTo) a heading only turns the boat: set them.
      if (boat.moveMode === 0) await this.interactLoc(/^Sails$/, "Set").catch(() => null);
      await this.sdk.client.actions.waitForTicks(SAIL_CHECK_TICKS);
    }
  }

  // ---------------------------------------------------------------------------------------
  // Clicking things
  // ---------------------------------------------------------------------------------------

  /** Click an option on a map object and wait until the player settles. */
  async interactLoc(target, option, { timeoutTicks = 30 } = {}) {
    const loc = this.#loc(target, option);
    if (!loc) return fail("not_found", `No ${target} with "${option}" nearby`);
    this.sdk.client.write.interactLoc(loc.x, loc.y, loc.id, option);
    const settled = await this.sdk.client.actions.waitForSettle(timeoutTicks);
    if (settled.result === "cant_reach") return fail("cant_reach", "I can't reach that!", { loc });
    return ok(`${option} ${loc.name}: ${settled.result}`, { loc, result: settled.result });
  }

  /** Click an option on an NPC and wait until the player settles. */
  async interactNpc(target, option, { timeoutTicks = 30 } = {}) {
    const npc = this.#npc(target, option);
    if (!npc) return fail("not_found", `No ${target} with "${option}" nearby`);
    this.sdk.client.write.interactNpc(npc.index, option);
    const settled = await this.sdk.client.actions.waitForSettle(timeoutTicks);
    if (settled.result === "cant_reach") return fail("cant_reach", "I can't reach that!", { npc });
    return ok(`${option} ${npc.name}: ${settled.result}`, { npc, result: settled.result });
  }

  /** Talk to an NPC (an sdk NPC entry, a name or a pattern), walking to it; returns once its dialogue opens. */
  async talkTo(target, { timeoutTicks = 30 } = {}) {
    const npc = this.#npc(target, "Talk-to");
    if (!npc) return fail("not_found", `No ${target} to talk to nearby`);
    const since = this.#chatSerial();
    this.sdk.client.write.talkToNpc(npc.index);
    try {
      const dialog = await this.sdk.client.actions.waitForCondition((sdk) => sdk.client.read.getDialog() ?? (this.#cantReach(since) ? CANT_REACH : null), timeoutTicks);
      if (dialog === CANT_REACH) return fail("cant_reach", "I can't reach that!", { npc });
      return ok(`Talking to ${npc.name}`, { npc, dialog });
    } catch {
      return fail("timeout", `${npc.name} did not answer`, { npc });
    }
  }

  /**
   * Choose the skill on the experience reward interface a lamp or tome opens (xpreward, 240: "Choose the stat you wish to be
   * advanced!"), as a player clicks the skill and Confirm. The cache's own scripts send only the chosen slot, as a resume on 240:0
   * whose sub is the slot (enum 681: slot + 1 gives the stat); a skill the reward does not offer (varp 262, one bit per stat by
   * enum 81) or one under the reward's level (varp 261, against the skill's base level the client shows) is refused here, as the
   * client's script refuses it, and a skill not yet unlocked (the reward stays open after the click) fails with `locked`. The reward's
   * message box is then clicked through.
   */
  async chooseXpReward(skill, { timeoutTicks = 10 } = {}) {
    const XPREWARD = 240;
    const deadline = this.sdk.client.read.tick() + timeoutTicks;
    while (!this.sdk.client.read.isInterfaceOpen(XPREWARD)) {
      if (this.sdk.client.read.tick() >= deadline) return fail("not-open", "No experience reward to choose");
      await this.sdk.client.actions.waitForTicks(1);
    }
    const { CacheDefinitions, Skill } = this.core;
    const stat = Skill.values().find((s) => String(s.getName()).toLowerCase() === String(skill).toLowerCase());
    if (!stat) return fail("unknown-skill", `No skill '${skill}'`);
    const id = stat.getClientId();
    const bit = CacheDefinitions.getEnumValues(81).get(id);
    if (bit === undefined || !((this.sdk.client.read.getVarp(262) >> Number(bit)) & 1)) return fail("not-offered", `This reward does not offer ${stat.getName()}`);
    const minLevel = this.sdk.client.read.getVarp(261);
    const base = this.sdk.client.read.getSkills().find((s) => String(s.name).toLowerCase() === String(stat.getName()).toLowerCase())?.baseLevel ?? 1;
    if (base < minLevel) return fail("level", `This reward needs level ${minLevel} in ${stat.getName()} (it has ${base})`, { minLevel });
    const key = [...CacheDefinitions.getEnumValues(681)].find(([, value]) => value === id)?.[0];
    if (key === undefined) return fail("not-offered", `No slot for ${stat.getName()}`);
    this.sdk.client.write.send({ type: "dialogue_continue", widgetId: XPREWARD << 16, childIndex: Number(key) - 1 });
    await this.sdk.client.actions.waitForTicks(1);
    // A granted reward closes 240. A skill the player has not unlocked (Herblore before Druidic Ritual, Runecraft before Rune Mysteries,
    // Sailing before Pandemonium, Construction without a house) is refused with 240 left open, as the client's own script refuses it.
    if (this.sdk.client.read.isInterfaceOpen(XPREWARD)) return fail("locked", `${stat.getName()} is not unlocked for this reward`);
    for (let i = 0; i < 5 && this.sdk.client.read.getDialog(); i++) { this.sdk.client.write.continueDialog(); await this.sdk.client.actions.waitForTicks(1); }
    return ok(`Chose ${stat.getName()}`, { skill: String(stat.getName()) });
  }

  /**
   * Work through a dialogue: each choice is an option index (0-based) or text to pick when an
   * options dialogue shows; other dialogues are clicked through in between.
   */
  async navigateDialog(choices = [], { timeoutTicks = 30 } = {}) {
    const queue = [...choices];
    const deadline = this.sdk.client.read.tick() + timeoutTicks * Math.max(1, queue.length + 1);
    while (this.sdk.client.read.tick() < deadline) {
      const dialog = this.sdk.client.read.getDialog();
      if (!dialog) {
        if (!queue.length) return ok("Dialogue finished");
        await this.sdk.client.actions.waitForTicks(1);
        continue;
      }
      if (dialog.kind === "options") {
        if (!queue.length) return ok("Waiting at options", { dialog });
        const choice = queue.shift();
        if (typeof choice === "number") this.sdk.client.write.clickDialog(choice);
        else this.sdk.client.actions.clickDialogByText(choice);
      } else {
        this.sdk.client.write.continueDialog();
      }
      await this.sdk.client.actions.waitForTicks(1);
    }
    return fail("timeout", "The dialogue did not finish", { dialog: this.sdk.client.read.getDialog() });
  }

  /** Use an inventory item on a map object (a furnace, a range, a door), walking to it. */
  async useItemOnLoc(item, target, { timeoutTicks = 30 } = {}) {
    const held = this.#inv(item);
    if (!held) return fail("no_item", `No ${item} in the inventory`);
    const loc = this.#loc(target);
    if (!loc) return fail("not_found", `No ${target} nearby`);
    this.sdk.client.write.useItemOnLoc(held.slot, loc.x, loc.y, loc.id);
    const settled = await this.sdk.client.actions.waitForSettle(timeoutTicks);
    if (settled.result === "cant_reach") return fail("cant_reach", "I can't reach that!", { loc });
    return ok(`Used ${held.name} on ${loc.name}: ${settled.result}`, { result: settled.result });
  }

  /** Use an inventory item on an NPC, walking to it. */
  async useItemOnNpc(item, target, { timeoutTicks = 30 } = {}) {
    const held = this.#inv(item);
    if (!held) return fail("no_item", `No ${item} in the inventory`);
    const npc = this.#npc(target);
    if (!npc) return fail("not_found", `No ${target} nearby`);
    this.sdk.client.write.useItemOnNpc(held.slot, npc.index);
    const settled = await this.sdk.client.actions.waitForSettle(timeoutTicks);
    if (settled.result === "cant_reach") return fail("cant_reach", "I can't reach that!", { npc });
    return ok(`Used ${held.name} on ${npc.name}: ${settled.result}`, { result: settled.result });
  }

  /** Use one inventory item on another (a knife on logs, a needle on leather). */
  async useItemOnItem(item, other, { timeoutTicks = 10 } = {}) {
    const first = this.#inv(item);
    const second = first && this.#inv(other, (entry) => entry.slot !== first.slot);
    if (!first || !second) return fail("no_item", `Need ${item} and ${other} in the inventory`);
    this.sdk.client.write.useItemOnItem(first.slot, second.slot);
    const settled = await this.sdk.client.actions.waitForSettle(timeoutTicks);
    return ok(`Used ${first.name} on ${second.name}: ${settled.result}`, { result: settled.result });
  }

  // ---------------------------------------------------------------------------------------
  // Items
  // ---------------------------------------------------------------------------------------

  /** Pick up an item from the ground, walking to it; succeeds once it is in the inventory. */
  async pickupItem(target, { timeoutTicks = 30 } = {}) {
    const item = target && typeof target === "object" && !isRegExp(target) ? target : this.sdk.client.read.findGroundItem(target);
    if (!item) return fail("not_found", `No ${target} on the ground nearby`);
    const before = this.sdk.client.read.countInventoryItems(new RegExp(`^${item.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i"));
    this.sdk.client.write.pickup(item.x, item.y, item.id);
    try {
      await this.sdk.client.actions.waitForCondition((sdk) => sdk.client.read.countInventoryItems(new RegExp(`^${item.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i")) > before, timeoutTicks);
      return ok(`Picked up ${item.name}`, { item });
    } catch {
      return fail("timeout", `Could not pick up ${item.name}`, { item });
    }
  }

  /** Drop matching items: `amount` stacks/slots, or "all". */
  async dropItem(target, amount = "all") {
    let dropped = 0;
    const limit = amount === "all" ? Infinity : amount;
    while (dropped < limit) {
      const item = this.#inv(target);
      if (!item) break;
      this.sdk.client.write.dropItem(item.slot);
      dropped += 1;
      await this.sdk.client.actions.waitForTicks(1);
    }
    return dropped ? ok(`Dropped ${dropped}`, { dropped }) : fail("no_item", `No ${target} to drop`);
  }

  /** Wield or wear an inventory item; with the bank open, from its side panel, and the bank stays open. */
  async equipItem(target) {
    const item = this.#inv(target, (entry) => itemOptions(this.core, entry.id).some((o) => /^(wield|wear|equip)$/i.test(o)));
    if (!item) return fail("no_item", `No wearable ${target} in the inventory`);
    const option = itemOptions(this.core, item.id).find((o) => /^(wield|wear|equip)$/i.test(o));
    // With the bank open the backpack is the bank's side panel, whose worn view has Wear/Wield: the bank stays open (Wiki: Bank).
    if (this.sdk.client.read.isBankOpen()) this.sdk.client.write.bankWear(item.slot);
    else this.sdk.client.write.useItem(item.slot, option);
    try {
      await this.sdk.client.actions.waitForCondition((sdk) => sdk.client.read.getEquipment().some((e) => e.id === item.id), 3);
      return ok(`Equipped ${item.name}`, { item });
    } catch {
      return fail("not_equipped", `${item.name} was not equipped`, { item });
    }
  }

  /** Take off a worn item (by slot name, item or pattern). */
  async unequipItem(target) {
    const item = typeof target === "object" && !isRegExp(target) ? target : this.sdk.client.read.findEquipmentItem(target);
    if (!item) return fail("not_worn", `Not wearing ${target}`);
    this.sdk.client.write.useEquipmentItem(item.slot);
    try {
      await this.sdk.client.actions.waitForCondition((sdk) => !sdk.client.read.getEquipmentItem(item.slot), 3);
      return ok(`Removed ${item.name}`, { item });
    } catch {
      return fail("not_removed", `${item.name} is still worn (full inventory?)`, { item });
    }
  }

  /** What the player wears, as sdk.getEquipment. */
  getEquipment() {
    return this.sdk.client.read.getEquipment();
  }

  /** The worn item matching a name or pattern, or null. */
  findEquippedItem(pattern) {
    return this.sdk.client.read.findEquipmentItem(pattern);
  }

  /** Eat (or drink) the given food, or the first edible item. */
  async eatFood(target) {
    const edible = (entry) => itemOptions(this.core, entry.id).some((o) => /^(eat|drink)$/i.test(o));
    const item = target === undefined ? this.sdk.client.read.getInventory().find(edible) : this.#inv(target, edible);
    if (!item) return fail("no_food", "Nothing to eat", { hpGained: 0 });
    const before = this.sdk.client.read.getPlayer().hitpoints;
    this.sdk.client.write.useItem(item.slot, itemOptions(this.core, item.id).find((o) => /^(eat|drink)$/i.test(o)));
    await this.sdk.client.actions.waitForTicks(2);
    const hpGained = this.sdk.client.read.getPlayer().hitpoints - before;
    return ok(`Ate ${item.name} (+${hpGained})`, { hpGained, item });
  }

  // ---------------------------------------------------------------------------------------
  // Combat and prayer
  // ---------------------------------------------------------------------------------------

  /** Attack an NPC (an sdk entry, a name or a pattern); succeeds once the player is fighting it. */
  async attack(target, { timeoutTicks = 10 } = {}) {
    const npc = this.#npc(target, "Attack");
    if (!npc) {
      const other = this.#player(target);
      if (other) return this.attackPlayer(other, { timeoutTicks });
      return fail("npc_not_found", `No ${target} to attack nearby`);
    }
    // Already in combat (being hit by another) says nothing about this click: only then is the target itself waited for.
    const wasInCombat = this.sdk.client.read.getPlayer().inCombat;
    this.sdk.client.write.interactNpc(npc.index, "Attack");
    try {
      await this.sdk.client.actions.waitForCondition((sdk) => sdk.client.read.getPlayer().targetIndex === npc.index || (!wasInCombat && sdk.client.read.getPlayer().inCombat), timeoutTicks);
      return ok(`Attacking ${npc.name}`, { targetType: "npc", target: npc });
    } catch {
      return fail("out_of_reach", `Could not attack ${npc.name}`, { targetType: "npc", target: npc });
    }
  }

  /** Attack a player by name or entry; fails with the reason when the game refuses (level range, area). */
  async attackPlayer(target, { timeoutTicks = 10 } = {}) {
    const other = this.#player(target);
    if (!other) return fail("npc_not_found", `No player ${target} nearby`);
    this.sdk.client.write.interactPlayer(other.index, "Attack");
    try {
      await this.sdk.client.actions.waitForCondition((sdk) => sdk.client.read.getPlayer().targetIndex === other.index, timeoutTicks);
      return ok(`Attacking ${other.name}`, { targetType: "player", target: other });
    } catch {
      return fail("not_attackable", `Could not attack ${other.name}`, { targetType: "player", target: other });
    }
  }

  /** Cast a combat spell on an NPC (by name or entry). */
  async castSpell(target, spell, { timeoutTicks = 5 } = {}) {
    const npc = this.#npc(target);
    if (!npc) return fail("not_found", `No ${target} nearby`);
    const xp = this.sdk.client.read.getSkillXp("Magic");
    this.sdk.client.write.spellOnNpc(npc.index, spell);
    try {
      await this.sdk.client.actions.waitForCondition((sdk) => sdk.client.read.getSkillXp("Magic") > xp, timeoutTicks);
      return ok(`Cast ${spell} on ${npc.name}`, { target: npc });
    } catch {
      return fail("not_cast", `${spell} on ${npc.name} did not land`, { target: npc });
    }
  }

  /** Cast a combat spell on a player. */
  async castSpellOnPlayer(target, spell, { timeoutTicks = 5 } = {}) {
    const other = this.#player(target);
    if (!other) return fail("not_found", `No player ${target} nearby`);
    const xp = this.sdk.client.read.getSkillXp("Magic");
    this.sdk.client.write.spellOnPlayer(other.index, spell);
    try {
      await this.sdk.client.actions.waitForCondition((sdk) => sdk.client.read.getSkillXp("Magic") > xp, timeoutTicks);
      return ok(`Cast ${spell} on ${other.name}`, { target: other });
    } catch {
      return fail("not_cast", `${spell} on ${other.name} did not land`, { target: other });
    }
  }

  /** Cast a spell on an inventory item (alchemy, enchanting). */
  async enchantItem(target, spell, { timeoutTicks = 5 } = {}) {
    const item = this.#inv(target);
    if (!item) return fail("no_item", `No ${target} in the inventory`);
    const xp = this.sdk.client.read.getSkillXp("Magic");
    this.sdk.client.write.spellOnItem(item.slot, spell);
    try {
      await this.sdk.client.actions.waitForCondition((sdk) => sdk.client.read.getSkillXp("Magic") > xp, timeoutTicks);
      return ok(`Cast ${spell} on ${item.name}`, { item });
    } catch {
      return fail("not_cast", `${spell} on ${item.name} did not work`, { item });
    }
  }

  /** Switch a prayer on (by name or id), if the player can use it. */
  async activatePrayer(prayer) {
    if (this.sdk.client.read.isPrayerActive(prayer)) return ok(`${prayer} is already on`);
    this.sdk.client.write.togglePrayer(prayer);
    try {
      await this.sdk.client.actions.waitForCondition((sdk) => sdk.client.read.isPrayerActive(prayer), 3);
      return ok(`${prayer} on`);
    } catch {
      return fail("not_activated", `${prayer} did not switch on (level or points?)`);
    }
  }

  /** Switch a prayer off. */
  async deactivatePrayer(prayer) {
    if (!this.sdk.client.read.isPrayerActive(prayer)) return ok(`${prayer} is already off`);
    this.sdk.client.write.togglePrayer(prayer);
    try {
      await this.sdk.client.actions.waitForCondition((sdk) => !sdk.client.read.isPrayerActive(prayer), 3);
      return ok(`${prayer} off`);
    } catch {
      return fail("not_deactivated", `${prayer} is still on`);
    }
  }

  /** Switch every active prayer off. */
  async deactivateAllPrayers() {
    for (const name of this.sdk.client.read.getActivePrayers()) await this.deactivatePrayer(name);
    return ok("All prayers off");
  }

  // ---------------------------------------------------------------------------------------
  // Skilling
  // ---------------------------------------------------------------------------------------

  /**
   * Gather from a map object (a tree, rock, fishing spot NPC) until `until` holds, the inventory
   * is full, or the player stops: `{ gained: [{ name, count }], xp }`.
   */
  async gather(target, option, { npc = false, until, timeoutTicks = 200 } = {}) {
    const entry = npc ? this.#npc(target, option) : this.#loc(target, option);
    if (!entry) return fail("not_found", `No ${target} with "${option}" nearby`);
    const before = new Map(this.sdk.client.read.getInventory().map((item) => [item.slot, item.count]));
    const xp = this.sdk.client.read.getSkills().reduce((sum, skill) => sum + skill.experience, 0);
    const since = this.#chatSerial();
    if (npc) this.sdk.client.write.interactNpc(entry.index, option);
    else this.sdk.client.write.interactLoc(entry.x, entry.y, entry.id, option);
    const deadline = this.sdk.client.read.tick() + timeoutTicks;
    let idle = 0;
    while (this.sdk.client.read.tick() < deadline) {
      await this.sdk.client.actions.waitForTicks(1);
      if (this.#cantReach(since)) return fail("cant_reach", "I can't reach that!", { target: entry });
      if (until && await until(this.sdk)) break;
      if (this.sdk.client.read.getInventory().length >= 28) break;
      if (this.sdk.client.read.getPlayer().open) break;
      idle = this.sdk.client.read.getPlayer().busy.length ? 0 : idle + 1;
      if (idle >= 3) break;
    }
    const gained = this.sdk.client.read.getInventory().filter((item) => (before.get(item.slot) ?? 0) < item.count)
      .map((item) => ({ name: item.name, id: item.id, count: item.count - (before.get(item.slot) ?? 0) }));
    const xpGained = this.sdk.client.read.getSkills().reduce((sum, skill) => sum + skill.experience, 0) - xp;
    return gained.length || xpGained ? ok(`Gathered ${gained.map((g) => `${g.count} ${g.name}`).join(", ") || "xp"}`, { target: entry, gained, xp: xpGained })
      : fail("nothing_gained", `Nothing from ${entry.name}`, { target: entry });
  }

  /** Chop a tree (nearest matching), until the logs arrive or the tree falls. */
  async chopTree(target = /tree/i) {
    const result = await this.gather(target, "Chop down", { until: (sdk) => sdk.client.read.getInventory().length >= 28 });
    return result.success ? { ...result, logs: result.gained.find((g) => /logs/i.test(g.name)) } : result;
  }

  /** Mine a rock (nearest matching) until the ore arrives. */
  async mineRock(target = /rocks?/i, { timeoutTicks = 200 } = {}) {
    return this.gather(target, "Mine", { timeoutTicks });
  }

  /** Fish at a fishing spot with an option (Net, Bait, Lure, Harpoon, Cage) until a catch arrives. */
  async fish(target = /fishing spot/i, option = "Net", { timeoutTicks = 300 } = {}) {
    return this.gather(target, option, { npc: true, timeoutTicks });
  }

  /** Pickpocket an NPC; reports the loot or the stun. */
  async pickpocketNpc(target, { timeoutTicks = 10 } = {}) {
    const npc = this.#npc(target, "Pickpocket");
    if (!npc) return fail("not_found", `No ${target} to pickpocket`);
    const xp = this.sdk.client.read.getSkillXp("Thieving");
    this.sdk.client.write.interactNpc(npc.index, "Pickpocket");
    await this.sdk.client.actions.waitForSettle(timeoutTicks);
    const gained = this.sdk.client.read.getSkillXp("Thieving") - xp;
    return gained > 0 ? ok(`Pickpocketed ${npc.name}`, { xp: gained }) : fail("caught", `Failed to pickpocket ${npc.name}`);
  }

  /** Light logs with a tinderbox and wait for the fire. */
  async burnLogs(logs = /logs/i, { timeoutTicks = 20 } = {}) {
    const tinderbox = this.#inv(/^tinderbox$/i);
    const log = this.#inv(logs);
    if (!tinderbox || !log) return fail("no_item", "Need a tinderbox and logs");
    const xp = this.sdk.client.read.getSkillXp("Firemaking");
    this.sdk.client.write.useItemOnItem(tinderbox.slot, log.slot);
    try {
      await this.sdk.client.actions.waitForCondition((sdk) => sdk.client.read.getSkillXp("Firemaking") > xp, timeoutTicks);
      return ok(`Burned ${log.name}`, { xp: this.sdk.client.read.getSkillXp("Firemaking") - xp });
    } catch {
      return fail("not_lit", `${log.name} did not light (a fire already here?)`);
    }
  }

  /**
   * Choose `product` from the production (make-X) menu once it opens, and wait while the player
   * makes it: `{ made }`. Used by every "use X on Y, pick from the menu" skill.
   */
  async makeFromMenu(product, amount = 28, { timeoutTicks = 120 } = {}) {
    try {
      await this.sdk.client.actions.waitForCondition((sdk) => sdk.client.read.getCreationMenu(), 5);
    } catch {
      return fail("no_menu", "No production menu opened");
    }
    const before = this.sdk.client.read.getInventory().length;
    const counts = () => this.sdk.client.read.getInventory().reduce((sum, item) => sum + item.count, 0);
    const start = counts();
    this.sdk.client.write.makeItem(product ?? 0, amount);
    const settled = await this.sdk.client.actions.waitForSettle(timeoutTicks);
    return ok(`Made ${product ?? "the first item"}: ${settled.result}`, { made: Math.abs(counts() - start), slotsBefore: before });
  }

  /** Fletch logs into a product (arrow shafts, a shortbow …) with a knife, through the make menu. */
  async fletchLogs(product, logs = /logs/i) {
    const knife = this.#inv(/^knife$/i);
    const log = this.#inv(logs);
    if (!knife || !log) return fail("no_item", "Need a knife and logs");
    this.sdk.client.write.useItemOnItem(knife.slot, log.slot);
    return this.makeFromMenu(product);
  }

  /** Craft leather into a product (gloves, boots, a body …) with a needle and thread, through the make menu. */
  async craftLeather(product, leather = /^leather$/i) {
    const needle = this.#inv(/^needle$/i);
    const hide = this.#inv(leather);
    if (!needle || !hide) return fail("no_item", "Need a needle, thread and leather");
    this.sdk.client.write.useItemOnItem(needle.slot, hide.slot);
    return this.makeFromMenu(product);
  }

  /** String an unstrung amulet with a ball of wool, from the crafting menu. */
  async stringAmulet(amulet = /amulet \(u\)/i) {
    const wool = this.#inv(/^ball of wool$/i);
    const item = this.#inv(amulet);
    if (!wool || !item) return fail("no_item", "Need a ball of wool and an unstrung amulet");
    this.sdk.client.write.useItemOnItem(wool.slot, item.slot);
    const settled = await this.sdk.client.actions.waitForSettle(60);
    return ok(`Strung amulets: ${settled.result}`);
  }

  /** Use a bar on a nearby anvil and smith `product` (a name or pattern: "Bronze dagger", /med helm/i) from the smithing grid, All of them; a bar that opens a make-X menu picks from that. */
  async smithAtAnvil(product, bar = /bar$/i, { timeoutTicks = 120 } = {}) {
    const held = this.#inv(bar);
    const anvil = this.#loc(/^anvil$/i);
    if (!held || !anvil) return fail("no_item", "Need a bar and an anvil nearby");
    // A bar on the anvil opens the smithing grid (interface "smithing"); blurite and a few others open a make-X menu.
    const grid = this.sdk.data.cache.interface("smithing");
    this.sdk.client.write.useItemOnLoc(held.slot, anvil.x, anvil.y, anvil.id);
    let opened;
    try {
      opened = await this.sdk.client.actions.waitForCondition((sdk) => (sdk.client.read.getCreationMenu() ? "menu" : grid != null && sdk.client.read.isInterfaceOpen(grid) ? "grid" : null), 30);
    } catch {
      return fail("no_menu", "Neither the smithing grid nor a production menu opened");
    }
    if (opened === "menu") return this.makeFromMenu(product);
    // The grid shows the products of the bar used, each on its component, as the cache's client script draws them.
    const slots = ANVIL_LAYOUT.bars.find((entry) => entry.bar === held.id)?.slots ?? [];
    const named = (slot) => this.sdk.data.item(slot.item)?.name ?? slot.label;
    const wanted = product == null ? null : toRegex(product);
    const slot = wanted ? slots.find((each) => wanted.test(named(each))) ?? slots.find((each) => wanted.test(each.label)) : slots[0];
    if (!slot) return fail("no_product", `No ${product} on the smithing grid for ${held.name}`, { products: slots.map(named) });
    const bars = () => this.sdk.client.read.getInventory().filter((item) => item.id === held.id).reduce((sum, item) => sum + item.count, 0);
    const before = bars();
    // All, then the product: two clicks, as a player picks the quantity row's All and then the item.
    this.sdk.client.write.clickComponent((grid << 16) | SMITH_ALL_COMPONENT, 1);
    this.sdk.client.write.clickComponent((grid << 16) | slot.component, 1);
    const settled = await this.sdk.client.actions.waitForSettle(timeoutTicks);
    const used = before - bars();
    return used > 0 ? ok(`Smithed ${named(slot)}: ${settled.result}`, { product: named(slot), barsUsed: used })
      : fail("not_smithed", `Did not smith ${named(slot)}`, { product: named(slot), result: settled.result, message: this.sdk.client.read.getChat({ types: ["game"], limit: 1 }).at(-1)?.text ?? null });
  }

  /** Use a gold or silver bar on a nearby furnace, then pick `product` from its menu. */
  async craftJewelry(product, bar = /gold bar|silver bar/i) {
    const held = this.#inv(bar);
    const furnace = this.#loc(/furnace/i);
    if (!held || !furnace) return fail("no_item", "Need a bar and a furnace nearby");
    this.sdk.client.write.useItemOnLoc(held.slot, furnace.x, furnace.y, furnace.id);
    return this.makeFromMenu(product);
  }

  // ---------------------------------------------------------------------------------------
  // Banks and shops
  // ---------------------------------------------------------------------------------------

  /**
   * Open the nearest bank deposit box (its Deposit option), walking to it. With it open, depositItem and depositAll deposit into it
   * as they do into the bank; nothing can be withdrawn.
   */
  async openDepositBox({ timeoutTicks = 30 } = {}) {
    if (this.#depositBoxOpen()) return ok("The deposit box is open");
    const group = this.sdk.data.cache.interface("bank_depositbox");
    const box = this.sdk.client.read.findNearbyLoc(/^bank deposit box$/i, { option: "Deposit" });
    if (!box || group == null) return fail("not_found", "No bank deposit box nearby");
    const since = this.#chatSerial();
    this.sdk.client.write.interactLoc(box.x, box.y, box.id, "Deposit");
    try {
      const opened = await this.sdk.client.actions.waitForCondition((sdk) => sdk.client.read.isInterfaceOpen(group) || (this.#cantReach(since) ? CANT_REACH : null), timeoutTicks);
      if (opened === CANT_REACH) return fail("cant_reach", "I can't reach that!", { box });
      return ok("Opened the deposit box", { box });
    } catch {
      return fail("timeout", "The deposit box did not open", { box });
    }
  }

  /** Open the Group Ironman group storage from the open bank (its Group Storage button), as a member of a group. */
  async openGroupStorage({ timeoutTicks = 10 } = {}) {
    const main = this.sdk.data.cache.interface("shared_bank");
    if (main != null && this.sdk.client.read.isInterfaceOpen(main)) return ok("The group storage is open");
    if (!this.sdk.client.read.isBankOpen()) return fail("bank_closed", "The group storage opens from the bank: open the bank first");
    const button = this.sdk.data.cache.component("bankmain:gim_storage");
    if (main == null || button == null) return fail("not_found", "No group storage in this cache");
    const since = this.#chatSerial();
    this.sdk.client.write.clickComponent(button, 1);
    try {
      await this.sdk.client.actions.waitForCondition((sdk) => sdk.client.read.isInterfaceOpen(main), timeoutTicks);
      return ok("Opened the group storage");
    } catch {
      const said = this.sdk.client.read.getChat({ types: ["game"], limit: 5 }).filter((entry) => entry.serial > since).map((entry) => entry.text);
      return fail("timeout", said[0] ?? "The group storage did not open", { messages: said });
    }
  }

  /** Withdraw `amount` (1, 5, 10, any other number by X, -1 all) of an item from the open group storage into the backpack. */
  async withdrawFromGroupStorage(target, amount = 1) {
    return this.#groupStorageOp("shared_bank:items", "inv_group_temp", target, amount, "Withdrew");
  }

  /** Deposit `amount` (1, 5, 10, any other number by X, -1 all) of an item from the backpack into the open group storage. */
  async depositToGroupStorage(target, amount = -1) {
    return this.#groupStorageOp("shared_bank_side:items", "inv_player_temp", target, amount, "Deposited");
  }

  /** Save the group storage: what was moved while it was open is kept (closing it saves too). */
  async saveGroupStorage() {
    const main = this.sdk.data.cache.interface("shared_bank");
    if (main == null || !this.sdk.client.read.isInterfaceOpen(main)) return fail("storage_closed", "The group storage is not open");
    this.sdk.client.write.clickComponent(this.sdk.data.cache.component("shared_bank:save_button"), 1);
    await this.sdk.client.actions.waitForTicks(1);
    return ok("Saved the group storage");
  }

  /**
   * Open the nearest bank, walking to it, as a player picks what offers it: any loc in view with a *Bank* option (a booth, a bank
   * chest) or a bank chest's *Use* (Ferox Enclave, Castle Wars), or any NPC with a *Bank* option, whatever its name (a banker,
   * Emerald Benedict, Jade, Fadli...): the nearest first, the next when one answers "I can't reach that!". With `depositBox`, a bank
   * deposit box is the last one tried (`kind: "deposit_box"`: depositItem and depositAll work there, nothing can be withdrawn).
   */
  async openBank({ timeoutTicks = 30, depositBox = false, tries = 3 } = {}) {
    if (this.sdk.client.read.isBankOpen()) return ok("The bank is open", { kind: "bank" });
    const locs = this.sdk.client.read.getNearbyLocs()
      .filter((loc) => this.#hasOption(loc, "Bank") || (/^bank chest/i.test(loc.name ?? "") && this.#hasOption(loc, "Use")))
      .map((loc) => ({ kind: "loc", entry: loc, distance: loc.distance }));
    const npcs = this.sdk.client.read.getNearbyNpcs().filter((npc) => this.#hasOption(npc, "Bank"))
      .map((npc) => ({ kind: "npc", entry: npc, distance: npc.distance }));
    const targets = [...locs, ...npcs].sort((a, b) => a.distance - b.distance || (a.kind === "loc" ? -1 : 1))
      .slice(0, Math.max(1, Math.floor(Number(tries) || 3)));
    let last = null;
    for (const target of targets) {
      const { entry } = target;
      const since = this.#chatSerial();
      if (target.kind === "loc") this.sdk.client.write.interactLoc(entry.x, entry.y, entry.id, entry.options.find((option) => /^(bank|use)$/i.test(option)));
      else this.sdk.client.write.interactNpc(entry.index, "Bank");
      try {
        const opened = await this.sdk.client.actions.waitForCondition((sdk) => sdk.client.read.isBankOpen() || (this.#cantReach(since) ? CANT_REACH : null), timeoutTicks);
        if (opened !== CANT_REACH) return ok("Opened the bank", { kind: "bank", at: entry });
        last = fail("cant_reach", "I can't reach that!", { at: entry });
      } catch {
        return fail("timeout", "The bank did not open (a PIN?)", { at: entry });
      }
    }
    if (depositBox && this.sdk.client.read.findNearbyLoc(/^bank deposit box$/i, { option: "Deposit" })) {
      const box = await this.openDepositBox({ timeoutTicks });
      if (box.success) return ok(box.message, { ...box, kind: "deposit_box" });
      last = box;
    }
    return last ?? fail("not_found", depositBox ? "No bank or deposit box nearby" : "No bank booth, chest or banker nearby");
  }

  /** Close the bank, or a deposit box that is open in its place. */
  async closeBank() {
    if (!this.sdk.client.read.isBankOpen() && !this.#depositBoxOpen()) return ok("The bank is closed");
    return this.closeInterface();
  }

  /** Deposit matching items; amount -1 (or "all") deposits every one. */
  async depositItem(target, amount = -1) {
    const box = !this.sdk.client.read.isBankOpen() && this.#depositBoxOpen();
    if (!this.sdk.client.read.isBankOpen() && !box) return fail("bank_closed", "Neither the bank nor a deposit box is open");
    const item = this.#inv(target);
    if (!item) return fail("no_item", `No ${target} in the inventory`);
    const deposit = amount === -1 ? "all" : amount;
    if (box) {
      // The deposit box's items (bank_depositbox:inventory): op2-6 are Deposit-1, 5, 10, X and All (cache script bank_depositbox_drawslot).
      const op = { 1: 2, 5: 3, 10: 4, all: 6 }[deposit] ?? 5;
      this.sdk.client.write.clickComponentWithOption(this.sdk.data.cache.component("bank_depositbox:inventory"), op, item.slot, item.id);
      if (op === 5) this.sdk.client.write.countDialog(deposit); // Deposit-X: type the amount the prompt asks for
      await this.sdk.client.actions.waitForTicks(1);
      return ok(`Deposited ${item.name}`, { item });
    }
    this.sdk.client.write.bankDeposit(item.slot, deposit);
    if (![1, 5, 10, "all"].includes(deposit)) this.sdk.client.write.countDialog(deposit); // Deposit-X: type the amount the prompt asks for
    await this.sdk.client.actions.waitForTicks(1);
    return ok(`Deposited ${item.name}`, { item });
  }

  /** Deposit the whole inventory into the open bank. */
  async depositAll() {
    if (!this.sdk.client.read.isBankOpen() && this.#depositBoxOpen()) {
      this.sdk.client.write.clickComponent(this.sdk.data.cache.component("bank_depositbox:deposit_inv"), 1);
      await this.sdk.client.actions.waitForTicks(1);
      return ok("Deposited the inventory");
    }
    if (!this.sdk.client.read.isBankOpen()) return fail("bank_closed", "Neither the bank nor a deposit box is open");
    this.sdk.client.write.bankDepositInventory();
    await this.sdk.client.actions.waitForTicks(1);
    return ok("Deposited the inventory");
  }

  /** Autocast a combat spell by name through the combat tab's autocast selector (a short run of clicks); null turns autocast off. */
  async setAutocast(spell) {
    if (spell == null) { this.sdk.client.write.autocastOff(); return ok("Autocast off"); }
    const object = require("./Data.PlayerSdk").combatSpellObject(spell);
    if (!object) return fail("no_spell", `No combat spell named ${spell}`);
    for (const message of require("./Messages.PlayerSdk").autocast(this.core, object)) this.sdk.client.write.send(message);
    return ok(`Autocast ${spell}`);
  }

  /** Withdraw an item from the open bank: an amount, or as notes. */
  async withdrawItem(target, amount = 1, { asNote = false } = {}) {
    if (!this.sdk.client.read.isBankOpen()) return fail("bank_closed", "The bank is not open");
    const item = typeof target === "number" ? this.sdk.client.read.getBankItems().find((entry) => entry.id === target)
      : typeof target === "object" && !isRegExp(target) ? target : this.sdk.client.read.findBankItem(target);
    if (!item) return fail("not_in_bank", `No ${target} in the bank`);
    // bankmain:note toggles item/note withdrawal; varbit 3958 is 1 while notes are on.
    if (asNote !== (this.sdk.client.read.getVarbit(BANK_NOTE_VARBIT) === 1)) {
      this.sdk.client.write.clickComponent((this.core.Bank.MAIN_INTERFACE_ID << 16) | this.core.Bank.NOTE_CHILD, 1);
      await this.sdk.client.actions.waitForTicks(1);
    }
    const before = this.sdk.client.read.getInventory().length;
    this.sdk.client.write.bankWithdraw(item.slot, amount);
    if (![1, 5, 10, "all", -1].includes(amount)) this.sdk.client.write.countDialog(amount); // Withdraw-X: type the amount the prompt asks for
    try {
      await this.sdk.client.actions.waitForCondition((sdk) => sdk.client.read.getInventory().length !== before || sdk.client.read.countInventoryItems(item.name) > 0, 3);
      return ok(`Withdrew ${item.name}`, { item });
    } catch {
      return fail("not_withdrawn", `Could not withdraw ${item.name} (inventory full?)`, { item });
    }
  }

  /** Open a shop by its keeper (name or pattern), walking to them. */
  async openShop(target = /shop|store|general/i, { timeoutTicks = 30 } = {}) {
    if (this.sdk.client.read.getShop()) return ok("A shop is open", { shop: this.sdk.client.read.getShop() });
    const npc = this.#npc(target, "Trade");
    if (!npc) return fail("not_found", `No ${target} to trade with nearby`);
    const since = this.#chatSerial();
    this.sdk.client.write.interactNpc(npc.index, "Trade");
    try {
      const shop = await this.sdk.client.actions.waitForCondition((sdk) => sdk.client.read.getShop() ?? (this.#cantReach(since) ? CANT_REACH : null), timeoutTicks);
      if (shop === CANT_REACH) return fail("cant_reach", "I can't reach that!", { npc });
      return ok(`Opened ${shop.name}`, { shop });
    } catch {
      return fail("timeout", `${npc.name}'s shop did not open`);
    }
  }

  /** Close the shop. */
  async closeShop() {
    if (!this.sdk.client.read.getShop()) return ok("No shop is open");
    return this.closeInterface();
  }

  /** Buy `amount` of a stock item in 50/10/5/1 clicks. */
  async buyFromShop(target, amount = 1) {
    const shop = this.sdk.client.read.getShop();
    if (!shop) return fail("shop_closed", "No shop is open");
    const stock = typeof target === "object" && !isRegExp(target) ? target : pickByName(shop.items, target);
    if (!stock) return fail("not_stocked", `The shop has no ${target}`);
    const before = this.sdk.client.read.countInventoryItems(stock.name);
    for (const clicks of Messages.splitClicks(amount)) {
      this.sdk.client.write.shopBuy(stock.slot, clicks);
      await this.sdk.client.actions.waitForTicks(1);
    }
    const bought = this.sdk.client.read.countInventoryItems(stock.name) - before;
    return bought > 0 ? ok(`Bought ${bought} ${stock.name}`, { bought }) : fail("not_bought", `Could not buy ${stock.name} (coins or space?)`);
  }

  /** Sell an amount of an inventory item to the open shop. */
  async sellToShop(target, amount = 1) {
    if (!this.sdk.client.read.getShop()) return fail("shop_closed", "No shop is open");
    const item = this.#inv(typeof target === "object" && !isRegExp(target) ? target.name : target);
    if (!item) return fail("no_item", `No ${target} to sell`);
    const total = amount === "all" ? this.sdk.client.read.countInventoryItems(item.name) : amount;
    const before = this.sdk.client.read.countInventoryItems(item.name);
    for (const clicks of Messages.splitClicks(total)) {
      const held = this.#inv(item.name);
      if (!held) break;
      this.sdk.client.write.shopSell(held.slot, clicks);
      await this.sdk.client.actions.waitForTicks(1);
    }
    const sold = before - this.sdk.client.read.countInventoryItems(item.name);
    return sold > 0 ? ok(`Sold ${sold} ${item.name}`, { sold }) : fail("not_sold", `The shop would not buy ${item.name}`);
  }

  // ---------------------------------------------------------------------------------------
  // Quest Helper
  // ---------------------------------------------------------------------------------------

  /**
   * Ask the client's Quest Helper for a quest's current step, as its panel does: the quest list once, the quest selected when it
   * changes, then one evaluate request with the snapshot of what this client holds (read.getQuestHelperSnapshot), chunked as the
   * client chunks a large one, and the reply read from the messages the client is sent (read.getQuestHelper). `questKey` is the
   * catalog's key ("cooks_assistant"). Succeeds with `step` (the active step: text, targets, dialogue choices, requirements) and the
   * whole `result`; fails with the server's error, or on no reply within `timeoutTicks`. `variant`: a helper variant the catalog lists.
   * Fails with `panel_open`, sending nothing, while the player's own Quest Helper panel is answered under another session (the
   * server keeps one session a player, so each would close the other's).
   */
  async questHelper(questKey, { variant, radius = 32, timeoutTicks = 40, events = [] } = {}) {
    if (typeof questKey !== "string" || !questKey) return fail("no_quest", "Name a quest by its Quest Helper key");
    const { encodeChunkedPluginMessage } = require("../quests/questhelper/Chunks.QuestHelper");
    const qh = (this.questHelperSession ??= { session: "sdk-" + require("node:crypto").randomUUID(), questKey: null, variant: undefined, sequence: 0 });
    const session = qh.session;
    const send = (data) => { for (const frame of encodeChunkedPluginMessage(data)) this.sdk.client.write.questHelper(frame); };
    const read = () => this.sdk.client.read.getQuestHelper();
    // Only an error that came after this request was sent answers it: the mirror's error is a new object for each one sent, so the
    // error there before the send (an earlier call's, even this tick) is never read as this call's.
    const errorAfter = (before) => { const error = read().error; return error && error !== before && (!error.session || error.session === session) ? error : null; };
    // No reply in time is false; a stopped script's stop goes on up (#waitUntil), it is never read as "no reply".
    const wait = (done, before) => this.#waitUntil(() => errorAfter(before) ?? done(), timeoutTicks);
    // The player's own panel (a browser's session; an SDK run's begin "sdk-") answered lately: asking now would close its session.
    const panelSeen = () => {
      const now = this.sdk.client.read.tick();
      const { catalog: shown, results: lately, error } = read();
      return [shown, ...lately, error].find((m) => m?.session && m.session !== session && !String(m.session).startsWith("sdk-") && now - (m.tick ?? -Infinity) <= PANEL_RECENT_TICKS) ?? null;
    };
    // The first ask of this run: the client mirror records from the run's first read on, so it has seen none of an open panel's
    // replies yet. It watches a few ticks first (the panel evaluates about once a tick), as a player glances at the panel.
    if (!qh.watched) { await this.#waitUntil(panelSeen, PANEL_WATCH_TICKS); qh.watched = true; }
    const panel = panelSeen();
    if (panel) return fail("panel_open", "The player's own Quest Helper panel is open (its session would be closed); ask when it is shut");
    // The quest list is asked under this session, so the server has switched to it before a quest is selected: a catalog another
    // run asked for (an earlier SDK, a relogin's) does not count, and what this run selected before is selected again.
    if (read().catalog?.session !== session) {
      qh.questKey = null;
      const before = read().error;
      send({ type: "catalog", protocol: 1, session });
      const got = await wait(() => read().catalog?.session === session && read().catalog, before);
      if (!got || got.code) return fail("unavailable", "Quest Helper did not answer: " + (got?.message ?? got?.code ?? "no reply"), { error: got ?? null });
    }
    if (qh.questKey !== questKey || qh.variant !== variant) {
      send({ type: "select", protocol: 1, session, questKey, ...(variant === undefined ? {} : { helperVariant: variant }) });
      // The sequence goes on across quests: the last quest's reply, still among the results under this session, would otherwise
      // answer the new quest's first evaluate (same session, same sequence).
      Object.assign(qh, { questKey, variant });
    }
    const sequence = (qh.sequence += 1);
    const before = read().error;
    send({ type: "evaluate", protocol: 1, session, questKey, ...(variant === undefined ? {} : { helperVariant: variant }), sequence,
      snapshot: this.sdk.client.read.getQuestHelperSnapshot({ radius }), events });
    const reply = await wait(() => read().results.find((r) => r.session === session && r.sequence === sequence), before);
    if (!reply) return fail("timeout", "Quest Helper sent no step within " + timeoutTicks + " ticks");
    if (reply.code) { qh.questKey = null; return fail("error", "Quest Helper: " + (reply.message ?? reply.code), { error: reply }); }
    return ok(reply.activeStep?.text?.join?.(" ") ?? reply.status ?? "Quest Helper answered", { step: reply.activeStep ?? null, result: reply });
  }

  // ---------------------------------------------------------------------------------------
  // Trading with players
  // ---------------------------------------------------------------------------------------

  /** Ask a player to trade; succeeds once the trade screen opens. */
  async tradeWith(target, { timeoutTicks = 30 } = {}) {
    const other = this.#player(target);
    if (!other) return fail("not_found", `No player ${target} nearby`);
    this.sdk.client.write.tradeRequest(other.index);
    try {
      await this.sdk.client.actions.waitForCondition((sdk) => sdk.client.read.getTradeState().isOpen, timeoutTicks);
      return ok(`Trading with ${other.name}`, { partner: other.name });
    } catch {
      return fail("no_answer", `${other.name} did not accept the trade`);
    }
  }

  /** Offer items on the open trade screen: `[{ item, amount }]` (amount "all" for every one). */
  async offerTradeItems(items) {
    if (!this.sdk.client.read.getTradeState().isOpen) return fail("no_trade", "No trade is open");
    for (const { item, amount = 1 } of items) {
      const held = this.#inv(item);
      if (!held) return fail("no_item", `No ${item} to offer`);
      this.sdk.client.write.offerItem(held.slot, amount === "all" ? this.sdk.client.read.countInventoryItems(held.name) : amount);
      await this.sdk.client.actions.waitForTicks(1);
    }
    return ok("Offered", { offer: this.sdk.client.read.getTradeState().myOffer });
  }

  /** Accept both trade screens; succeeds when the trade completes. */
  async acceptTrade({ timeoutTicks = 50 } = {}) {
    const { TradeState } = this.core;
    const deadline = this.sdk.client.read.tick() + timeoutTicks;
    let acceptedFirst = false;
    while (this.sdk.client.read.tick() < deadline) {
      const state = this.sdk.player().getTrading?.()?.getState?.() ?? 0;
      if (state === TradeState.NONE) return acceptedFirst ? ok("Trade complete") : fail("no_trade", "No trade is open");
      if (state === TradeState.TRADE_SCREEN || state === TradeState.CONFIRM_SCREEN) {
        this.sdk.client.write.acceptTrade();
        acceptedFirst = true;
      }
      await this.sdk.client.actions.waitForTicks(1);
    }
    return fail("timeout", "The other player did not accept", { trade: this.sdk.client.read.getTradeState() });
  }

  /** Decline the open trade. */
  async declineTrade() {
    if (!this.sdk.client.read.getTradeState().isOpen) return ok("No trade is open");
    this.sdk.client.write.declineTrade();
    await this.sdk.client.actions.waitForTicks(1);
    return ok("Declined the trade");
  }

  /** Trade a player: give `give` (`[{ item, amount }]`) and accept when `accept(theirOffer)` allows. */
  async trade(target, { give = [], accept = () => true, timeoutTicks = 100 } = {}) {
    const opened = await this.tradeWith(target);
    if (!opened.success) return opened;
    if (give.length) {
      const offered = await this.offerTradeItems(give);
      if (!offered.success) {
        await this.declineTrade();
        return offered;
      }
    }
    await this.sdk.client.actions.waitForTicks(2);
    if (!await accept(this.sdk.client.read.getTradeState().theirOffer, this.sdk)) {
      await this.declineTrade();
      return fail("declined", "Their offer was not acceptable");
    }
    return this.acceptTrade({ timeoutTicks });
  }

  /**
   * Answer trade requests for `forTicks`: open each request, call `handle({ partner, sdk, actions })`
   * to offer items, then accept if `accept(theirOffer)` allows. Returns the trades done.
   */
  async serveTrades({ forTicks = 1000, handle = async () => {}, accept = () => true } = {}) {
    const deadline = this.sdk.client.read.tick() + forTicks;
    const served = [];
    while (this.sdk.client.read.tick() < deadline) {
      let request;
      try {
        request = await this.sdk.client.actions.waitForTradeRequest(Math.max(1, deadline - this.sdk.client.read.tick()));
      } catch {
        break;
      }
      const partner = request.from ?? request.text.split(" wishes")[0];
      const opened = await this.tradeWith(partner);
      if (!opened.success) continue;
      await handle({ partner, sdk: this.sdk });
      await this.sdk.client.actions.waitForTicks(2);
      if (!await accept(this.sdk.client.read.getTradeState().theirOffer, this.sdk)) {
        await this.declineTrade();
        continue;
      }
      const done = await this.acceptTrade();
      served.push({ partner, success: done.success });
    }
    return ok(`Served ${served.length} trades`, { served });
  }

  // ---------------------------------------------------------------------------------------
  // The Grand Exchange
  // ---------------------------------------------------------------------------------------

  /** Open the Grand Exchange at its clerks or a booth, walking there. */
  async openGE({ timeoutTicks = 30 } = {}) {
    if (this.sdk.client.read.getGEState()?.isOpen) return ok("The Grand Exchange is open");
    const clerk = this.sdk.client.read.findNearbyNpc(/grand exchange clerk/i, { option: "Exchange" });
    const booth = clerk ? null : this.sdk.client.read.findNearbyLoc(/grand exchange booth/i, { option: "Exchange" });
    if (!clerk && !booth) return fail("not_found", "No Grand Exchange clerk or booth nearby");
    if (clerk) this.sdk.client.write.interactNpc(clerk.index, "Exchange");
    else this.sdk.client.write.interactLoc(booth.x, booth.y, booth.id, "Exchange");
    try {
      await this.sdk.client.actions.waitForCondition((sdk) => sdk.client.read.getGEState()?.isOpen, timeoutTicks);
      return ok("Opened the Grand Exchange", { ge: this.sdk.client.read.getGEState() });
    } catch {
      return fail("timeout", "The Grand Exchange did not open");
    }
  }

  /** Items whose name contains `query`, as the exchange's search lists them: `[{ id, name }]`. */
  searchGE(query) {
    const id = Messages.itemIdByName(this.core, query);
    return id === null ? [] : [{ id, name: Messages.itemName(this.core, id) }];
  }

  /**
   * Place an offer: `{ type: "buy" | "sell", item, quantity, price, slot? }`. The item is a name
   * or id for a buy and an inventory item for a sale; price defaults to the guide price.
   */
  async placeGEOffer({ type, item, quantity = 1, price, slot } = {}) {
    const opened = await this.openGE();
    if (!opened.success) return opened;
    const state = this.sdk.client.read.getGEState();
    const used = new Set(state.offers.map((offer) => offer.slot));
    const free = slot ?? Array.from({ length: state.usableSlots }, (_, i) => i).find((i) => !used.has(i));
    if (free === undefined) return fail("no_slot", "Every offer slot is in use: collect or cancel one first");
    if (type === "sell") {
      const held = this.#inv(item);
      if (!held) return fail("no_item", `No ${item} to sell`);
      this.sdk.client.write.send({ type: "widget_action", widgetId: GE_SIDE_ITEMS, groupId: 467, childId: 0, buttonNum: 1, slot: held.slot, itemId: held.id });
    } else {
      const itemId = typeof item === "number" ? item : Messages.itemIdByName(this.core, item);
      if (itemId === null) return fail("not_found", `No item called ${item}`);
      this.sdk.client.write.clickComponentWithOption(ge(GE_OFFER_SLOT_FIRST_CHILD + free), 1, GE_BUY_SLOT);
      await this.sdk.client.actions.waitForTicks(1);
      this.sdk.client.write.textDialog(String(itemId));
    }
    try {
      await this.sdk.client.actions.waitForCondition((sdk) => sdk.client.read.getGEState()?.setup?.itemId > 0, 5);
    } catch {
      return fail("not_set_up", "The offer screen did not take the item");
    }
    if (quantity !== 1) {
      this.sdk.client.write.clickComponentWithOption(ge(GE_SETUP_CHILD), 1, GE_SETUP_QUANTITY_SLOT);
      await this.sdk.client.actions.waitForTicks(1);
      this.sdk.client.write.countDialog(quantity);
    }
    if (price !== undefined) {
      await this.sdk.client.actions.waitForTicks(1);
      this.sdk.client.write.clickComponentWithOption(ge(GE_SETUP_CHILD), 1, GE_SETUP_PRICE_SLOT);
      await this.sdk.client.actions.waitForTicks(1);
      this.sdk.client.write.countDialog(price);
    }
    await this.sdk.client.actions.waitForTicks(1);
    const setup = this.sdk.client.read.getGEState().setup;
    this.sdk.client.write.clickComponent(ge(GE_CONFIRM_CHILD), 1);
    try {
      const placed = await this.sdk.client.actions.waitForCondition((sdk) => sdk.client.read.getGEState()?.offers.find((offer) => offer.slot === setup.slot), 5);
      return ok(`Placed a ${type} offer for ${placed.quantity} ${placed.item} at ${placed.price}`, { offer: placed });
    } catch {
      return fail("not_placed", "The offer was not placed (coins, items or a warning?)", { setup });
    }
  }

  /** Abort the offer in `slot`. */
  async cancelGEOffer(slot) {
    const opened = await this.openGE();
    if (!opened.success) return opened;
    this.sdk.client.write.clickComponent(ge(GE_OFFER_SLOT_FIRST_CHILD + slot), 1);
    await this.sdk.client.actions.waitForTicks(1);
    this.sdk.client.write.clickComponentWithOption(ge(GE_OFFER_ACTIONS_CHILD), 1, 0);
    try {
      await this.sdk.client.actions.waitForCondition((sdk) => sdk.client.read.getGEState()?.offers.find((offer) => offer.slot === slot)?.finished, 5);
      return ok(`Cancelled the offer in slot ${slot}`);
    } catch {
      return fail("not_cancelled", `The offer in slot ${slot} was not cancelled`);
    }
  }

  /** Collect one finished offer into the inventory. */
  async collectGEOffer(slot) {
    const opened = await this.openGE();
    if (!opened.success) return opened;
    const offer = this.sdk.client.read.getGEState().offers.find((entry) => entry.slot === slot);
    if (!offer?.finished) return fail("not_finished", `Slot ${slot} has nothing to collect`);
    this.sdk.client.write.clickComponent(ge(GE_OFFER_SLOT_FIRST_CHILD + slot), 1);
    await this.sdk.client.actions.waitForTicks(1);
    for (const part of [2, 3]) {
      this.sdk.client.write.clickComponentWithOption(ge(24), 1, part);
      await this.sdk.client.actions.waitForTicks(1);
    }
    return ok(`Collected slot ${slot}`, { offer });
  }

  /** Collect every finished offer (to the inventory, or `{ toBank: true }`). */
  async collectGE({ toBank = false } = {}) {
    const opened = await this.openGE();
    if (!opened.success) return opened;
    this.sdk.client.write.clickComponentWithOption(ge(GE_COLLECT_ALL_CHILD), toBank ? 2 : 1, 0);
    await this.sdk.client.actions.waitForTicks(2);
    return ok("Collected everything", { ge: this.sdk.client.read.getGEState() });
  }

  // ---------------------------------------------------------------------------------------
  // Waits
  // ---------------------------------------------------------------------------------------

  /** Wait until the player is doing nothing (not moving, animating or fighting). */
  async waitForIdle(timeoutTicks = 20) {
    const settled = await this.sdk.client.actions.waitForSettle(timeoutTicks);
    return settled.result === "timeout" ? fail("timeout", "Still busy", settled) : ok(settled.result, settled);
  }

  /** Wait until a skill reaches a level. */
  async waitForSkillLevel(skill, level, timeoutTicks = 1000) {
    return this.sdk.client.actions.waitForCondition((sdk) => (sdk.client.read.getSkill(skill)?.baseLevel ?? 0) >= level && sdk.client.read.getSkill(skill), timeoutTicks);
  }

  /** Wait until an item matching a name or pattern is in the inventory. */
  async waitForInventoryItem(pattern, timeoutTicks = 50) {
    return this.sdk.client.actions.waitForCondition((sdk) => sdk.client.read.findInventoryItem(pattern), timeoutTicks);
  }

  /** Wait until no dialogue is open. */
  async waitForDialogClose(timeoutTicks = 50) {
    await this.sdk.client.actions.waitForCondition((sdk) => !sdk.client.read.getDialog(), timeoutTicks);
  }
}

module.exports = { PlayerActions, runPlanning, PLAN_ACTIVE, PLAN_MS_PER_TICK, PLAN_TURN_MS };
