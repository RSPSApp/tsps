"use strict";

const Messages = require("../client/write/Messages.PlayerSdk");
const { toRegex, pickByName, isRegExp, cannotReach } = require("./Sdk.PlayerSdk");
const { aimAlong, headingToward, FINE_UNITS_PER_TILE } = require("../client/navigation/SeaRoutes.PlayerSdk");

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
const GE_BACK_CHILD = 4;
// An offer's two collection slots are children 2 and 3 of its details' collection (cache script 816).
const GE_COLLECTION_CHILD = 24;
const GE_COLLECTION_FIRST_SLOT = 2;
const GE_SETUP_QUANTITY_SLOT = 7;
const GE_SETUP_PRICE_SLOT = 12;
const GE_BUY_SLOT = 3;
const GE_SELL_SLOT = 4;
const CHARACTER_DESIGN_GROUP = 679;
/** tutorial_displayname, a new account's Set display name screen: its buttons by cache name and its status (varbit displayname_status, 4: the looked-up name is available). */
const DISPLAY_NAME = { GROUP: 558, SUGGESTION: "tutorial_displayname:suggestion1", LOOK_UP: "tutorial_displayname:look_up_name", SET_NAME: "tutorial_displayname:set_name", STATUS_VARBIT: 5605, AVAILABLE: 4, ANSWER_TICKS: 4 };
const MAX_WALK_LEGS = 60;
// A crossing that did nothing on this many walks is planned round, until this many ticks (15 minutes) after the last of them.
const REFUSED_TIMES = 2;
const REFUSED_TICKS = 1500;
// How near the next planned walk the player must stand to follow it without planning again.
const FOLLOW_SLACK = 3;
// Route planning in one game tick, all bots together: a search runs in slices of PLAN_SLICE tiles (a few ms each) and, once this
// tick's share is spent, goes on next tick, so a plan that finds no way (up to 600 000 tiles, about 2 s at once) never holds a tick.
// Searches take turns first come, first served, PLAN_ACTIVE at a time: shared slice by slice among every waiting bot, each search
// finished only when nearly all had, and each held its open and closed sets meanwhile (live 2026-12-20, 50 bots: a step waited 20 s
// on average for its routes, up to 4 min, with the server 58% idle, and the paused searches held about 730 MB).
const PLAN_MS_PER_TICK = Math.max(20, Math.floor(Number(process.env.PLAN_MS_PER_TICK ?? 80)) || 80);
const PLAN_SLICE = 2000;
// While a long route's next part is planned, a walk click at most this many tiles toward where it goes (within a client's view).
const MEANWHILE_STEP = 10;
// Consecutive walking hops of a long route searched as one (one leg, no stop at each area border), at most this many.
const MERGE_HOPS = 6;
const PLAN_ACTIVE = 2;
// A turn not touched for this many ticks is dropped from the line: every live turn touches its own each tick (waiting or searching), so
// this is a script that stopped or is paused. A paused one rejoins at the back when it runs again.
const PLAN_STALE_TICKS = 5;
// A search that has used this much planning time without an answer is a long one: a short route (a few ms) is not held behind a long or
// failing one (live 2026-12-20, 50 bots: a 5 ms route out of the Wizards' Tower basement waited minutes behind searches of about 2 s
// each to places the bot could not reach). Long ones run to their end in order, one place always theirs. When they took turns instead,
// every one of them was half done at once, each holding all the tiles it had searched (live 2026-12-23, 120 bots: 6 GB, out of memory).
const PLAN_TURN_MS = 50;
const planning = { tick: -1, ms: 0, line: [] };

/** The turns that search now: the `active` oldest short ones and the oldest long one beside them, or with no short one waiting the `active` oldest long ones. */
function searching(line, active) {
  const short = line.filter((t) => !t.long).slice(0, active);
  return [...line.filter((t) => t.long).slice(0, short.length ? 1 : active), ...short];
}

/**
 * One search (a generator of planTravel's slices) run within the bots' shared planning time: it waits for its turn in the line
 * (PLAN_ACTIVE run at once, the oldest first; see `searching` for long ones), then for this tick's share, a slice at a time. `sdk` needs read.tick and
 * actions.waitForTicks. Returns the search's answer.
 */
async function runPlanning(sdk, search, state = planning, { msPerTick = PLAN_MS_PER_TICK, active = PLAN_ACTIVE, stale = PLAN_STALE_TICKS, turnMs = PLAN_TURN_MS } = {}) {
  const turn = { seen: sdk.client.read.tick(), used: 0, long: false };
  state.line.push(turn);
  const waitTurn = async () => {
    for (;;) {
      const tick = sdk.client.read.tick();
      turn.seen = tick;
      state.line = state.line.filter((t) => t === turn || tick - t.seen <= stale);
      // Dropped while its script was paused: back in the line, at the back, never run beside the line.
      if (!state.line.includes(turn)) state.line.push(turn);
      if (searching(state.line, active).includes(turn)) return;
      await sdk.client.actions.waitForTicks(1);
    }
  };
  try {
    await waitTurn();
    for (;;) {
      // Its time used up: a long search now, behind the long ones before it.
      if (!turn.long && turn.used >= turnMs) {
        turn.long = true;
        state.line = [...state.line.filter((t) => t !== turn), turn];
      }
      // Not its turn, or dropped from the line (its script was paused past PLAN_STALE_TICKS): it waits.
      if (!searching(state.line, active).includes(turn)) await waitTurn();
      // Beside short ones a long search leaves them half of the tick.
      const share = turn.long && state.line.some((t) => !t.long) ? msPerTick / 2 : msPerTick;
      while (state.tick === sdk.client.read.tick() && state.ms >= share) { await sdk.client.actions.waitForTicks(1); turn.seen = sdk.client.read.tick(); }
      if (state.tick !== sdk.client.read.tick()) Object.assign(state, { tick: sdk.client.read.tick(), ms: 0 });
      turn.seen = state.tick;
      // Dropped or passed while it waited for that tick: back to the top, where it waits for a turn.
      if (!searching(state.line, active).includes(turn)) continue;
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
/**
 * A small piece of planning work (a generator) run within the bots' shared planning time but outside the line; null once `cancelled`.
 * `nextTick` is how it waits: as any wait of the script (held while that is paused, ended when it is stopped), unless others share the work.
 */
async function withinShare(sdk, search, { cancelled = () => false, state = planning, msPerTick = PLAN_MS_PER_TICK, nextTick = () => sdk.client.actions.waitForTicks(1) } = {}) {
  for (;;) {
    while (!cancelled() && state.tick === sdk.client.read.tick() && state.ms >= msPerTick) await nextTick();
    if (cancelled()) return null;
    if (state.tick !== sdk.client.read.tick()) Object.assign(state, { tick: sdk.client.read.tick(), ms: 0 });
    const started = Date.now();
    const next = search.next();
    state.ms += Date.now() - started;
    if (next.done) return next.value;
  }
}
const BANK_NOTE_VARBIT = 3958;
const DOOR_RETRIES = 3;
// A lock is picked by chance, a try every few ticks from one click; a low level can need many.
const PICK_LOCK = /^pick[- ]?lock$/i;
const PICK_LOCK_TICKS = 150;
// A transport lands within this of where the route says (boats and stairs place loosely).
const TRANSPORT_ARRIVE_REACH = 2;
/** How long a door is waited for that swings shut behind somebody. */
const SWINGS_SHUT_TICKS = 5;
const TRANSPORT_WAIT_TICKS = 30;
// A hop of so few tiles is clicked again once the player has stood idle where it starts this long: the crossing before it still held the player and
// the click was dropped (Isafdar's thickets), or it was tried and failed (its traps).
const HOP_TILES = 4;
const HOP_IDLE_TICKS = 5;
const HOP_TRIES = 3;
// A web is cut by chance, one try a click: the walk up to it and the try, before the next click.
/** Holes with no way down until a rope hangs in them, by the id the map gives them: the two of the Kalphite Lair. */
const ROPED_HOLES = new Set([3827, 23609]);
const ROPE_TICKS = 10;
/** The rope that can be tied: a note of one is named the same. */
const ROPE = 954;
/** What a player takes away and then walks across: webs, and the plants of the Tar Swamp. */
const CLEARED_WAY = /^(slash web|chop (thick vines?|tendrils)|clear vines)$/i;
const WEB_CUT_TICKS = 6;
// A plant cut through is a stump for 7 ticks in the Kharazi Jungle and 11 before the Kendal's cave. A tree takes a chance every 4 ticks.
const REGROW_TICKS = 15;
const CUT_THROUGH_TICKS = 150;
// The transport rows of the charter ships: a fare of hundreds of coins, so walkTo takes one only when the script asks (`charters`).
const CHARTER_SHIPS = "charter_ships";
/** A carpet passes near where it lands while still in the air: it is down once the rider has kept their tile for so long. */
const CARPET = "magic_carpets";
const CARPET_DOWN_TICKS = 5;
const CARPET_LANDING_TICKS = 30;
// A charter ship: a move this long is the voyage, the map answers a picked port at once, and the passenger is held a tick or two on landing.
const CHARTER_SHORTEST_TRIP = 20;
const CHARTER_ANSWER_TICKS = 5;
const CHARTER_LANDING_TICKS = 2;
// The warning screen (cws_warning_13) over the hole into the Lumbridge Swamp Caves, where insects bite a player without a light to death.
const DARK_CAVE_WARNING = 13;
// Rows whose trip is asked for in a talk: the first trip to a new land, before its shuttle has a travel option. What to answer, the
// trip itself first (scripts/shortest-path-corrections.json has the rows).
const TRIPS_ASKED_FOR = new Map([
  // The last two are his talk after X Marks the Spot, to a player he has not taken yet.
  ["Talk-to Veos", ["That's great, can you take me there please?", "Where's that?", "I'd like to travel to Port Piscarilius, please.", "Can you take me somewhere?"]],
  ["Talk-to Regulus Cento", ["Let's do it!"]],
  // Outside The Old Nite in Ferox: it says no portal brings you back, then asks whether to go.
  ["Enter Castle Wars portal", ["Yes"]],
]);
// Fossil Island's rowboats ask where to; by where the row lands.
const ROWED_TO = new Map([
  ["3724,3807", ["Row to the camp."]],
  ["3734,3893", ["Row to the north of the island."]],
  ["3764,3899", ["Row out to sea."]],
  ["3362,3445", ["Row to the barge and travel to the Digsite."]],
]);
// A ride or a portal that asks where to, by the choice its row names ("2: Ferox Enclave" on the Soul Wars exit). A talk, or a ladder
// that warns of its risk, is not a "where to": those stay the script's to answer.
const ASKS_WHERE_TO = new Set(["boats", "magic_carpets", "teleportation_portals"]);
const whereTo = ({ type, menu, info }) => {
  const place = ASKS_WHERE_TO.has(type) && !/^talk-to /i.test(menu) ? /^\w: (.+?)\.?$/.exec(info ?? "")?.[1] : null;
  return place ? [place, `${place}.`] : undefined;
};
// A way that opens as its guard's lines are read, with nothing asked: 50% Luke's gate on Braindeath Island, and the rockslide into the
// Mountain Camp, climbed once the guard has had his say (rsprox.com a35486c4 t895-900).
const GATES_TALKED_THROUGH = new Set([10172, 5847]);
const TRIP_TALK_TICKS = 60;
// Such a trip, and any on a ship, may end short of the row's landing: on the ship's deck, a floor up behind the gangplank.
const TRIP_DECK_REACH = 8;
const SHIPS = "ships";
const BOATS = "boats";
const BOAT_WAIT_TICKS = 10; // past its own ticks: a boat that only says no is given up on soon after
// The light sources the dark areas count (Darkness.plugin.js; Wiki: Light sources), by what a client knows of an item. These
// light carried or worn: the lit torch, candles, lanterns, oil lamp and mining helmet, Kandarin headgear 1-4, the Bruma
// torches, the Jar of Light and the clue compass. A lit bug lantern is none.
const CARRIED_LIGHTS = new Set([594, 33, 32, 4531, 4534, 4524, 4539, 4550, 4702, 9065, 5013, 13137, 13138, 13139, 13140, 20720, 20721, 29777, 34030, 30363]);
// So do the Firemaking capes and the ordinary max cape (no combined one), each of which can be worn (noted forms cannot).
const LIGHT_CAPE = /^(firemaking cape(\(t\))?|max cape)$/i;
// The charged abyssal lanterns, of every log, light only when worn.
const WORN_ONLY_LIGHTS = { first: 26824, last: 26849 };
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
const ANVIL_LAYOUT = require("../../skills/data/smithing-anvil-layout.json");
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

  /**
   * The inventory item to act on, the first in slot order that `accept` takes: a string is the whole name (case does not matter), so
   * "Logs" never drops, alchs or gives away Oak logs; a RegExp as written, a number the id, and an entry its own slot. With `similar`
   * (eating and wearing: "Prayer potion" for the dose held) a string no whole name fits takes a name that contains it.
   */
  _inv(target, accept = () => true, { similar = false } = {}) {
    if (target && typeof target === "object" && !isRegExp(target)) {
      const item = this.sdk.client.read.getInventoryItem(target.slot);
      return item && item.id === target.id ? item : null;
    }
    if (typeof target === "number") return this.sdk.client.read.getInventory().find((item) => item.id === target && accept(item)) ?? null;
    const items = this.sdk.client.read.getInventory().filter(accept);
    return this._named(items, target)[0] ?? (similar ? this._named(items, toRegex(target))[0] : null) ?? null;
  }

  /**
   * The inventory's items a sale or a deposit may take, in slot order: the one item asked for, never a similar name. A string is the whole name
   * (case does not matter), a RegExp as written, a number the id (else that item's note, or the item of that note), and an entry its
   * own id, its slot first. `_inv` picks the one item to use.
   */
  _held(target) {
    const items = this.sdk.client.read.getInventory();
    if (typeof target === "number") {
      const same = items.filter((item) => item.id === target);
      return same.length ? same : items.filter((item) => this._unnoted(item.id) === this._unnoted(target));
    }
    if (target && typeof target === "object" && !isRegExp(target)) {
      const same = items.filter((item) => item.id === target.id);
      return [...same.filter((item) => item.slot === target.slot), ...same.filter((item) => item.slot !== target.slot)];
    }
    return this._named(items, target);
  }

  /** The items a name asks for, never a similar one: a string is the whole name (case does not matter), a RegExp is as written. */
  _named(items, target) {
    if (isRegExp(target)) { const regex = toRegex(target); return items.filter((item) => regex.test(item.name)); }
    const name = String(target ?? "").toLowerCase();
    return items.filter((item) => String(item.name).toLowerCase() === name);
  }

  /** The item a note stands for (the cache's link), or the item itself. */
  _unnoted(id) {
    return this.core.ItemDefinition.forId(id)?.unNote?.() ?? id;
  }

  /** How many of these item ids the inventory holds. */
  _countIds(...ids) {
    return this.sdk.client.read.getInventory().filter((item) => ids.includes(item.id)).reduce((sum, item) => sum + item.count, 0);
  }

  /** A condition waited for: its value, or null when it did not come true in `ticks` (a stopped run still throws). */
  async _within(ticks, condition) {
    let value = null;
    try {
      return await this.sdk.client.actions.waitForCondition((sdk) => (value = condition(sdk) || null), ticks);
    } catch (error) {
      if (error?.name === "ExecutionStopped") throw error;
      return value;
    }
  }

  /** The shop clicks for `amount`, or the failure an action answers before clicking anything. */
  _shopClicks(amount) {
    if (!Number.isSafeInteger(amount) || amount < 1) return fail("bad_amount", `An amount is a whole number from 1, not ${amount}`);
    try { return Messages.splitClicks(amount); } catch (error) { return fail("too_many_clicks", error.message); }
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
    const [item] = this._named(this.sdk.client.read.getWidgetItems(this.sdk.data.cache.inv(inventoryName)), target);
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

  /**
   * A search (a generator of planning slices) run beside the walk: within the bots' shared share of each tick, as planRoute's; a hop's
   * search (small, inside its box) outside its line, a long one (`line`) in it. `{ done, value, error, cancel() }`.
   */
  _background(search, { line = false } = {}) {
    const sdk = this.sdk;
    const job = { done: false, value: null, error: null, cancelled: false, cancel() { this.cancelled = true; } };
    if (line) {
      // A search that may be long (the coarse route, which builds areas): it takes its turn in planRoute's line, as any long search.
      const guarded = (function* () { for (;;) { if (job.cancelled) return null; const next = search.next(); if (next.done) return next.value; yield; } })();
      runPlanning(sdk, guarded).then((value) => { job.value = value; }, (error) => { job.error = error; }).finally(() => { job.done = true; });
      return job;
    }
    // Done the moment the search is: a hop found at once is walked in the same tick.
    const noted = (function* () { job.value = yield* search; job.done = true; return job.value; })();
    withinShare(sdk, noted, { cancelled: () => job.cancelled }).catch((error) => { job.error = error; }).finally(() => { job.done = true; });
    return job;
  }

  /**
   * Wait for a background search, never standing still meanwhile: whenever the player stood on one tile for a tick, a walk click at
   * most MEANWHILE_STEP tiles toward `toward` (an underground tile counted where it lies under the surface). Its answer, or null.
   * Upstairs they do stand still: past a building's edge the tiles are empty but not blocked, and a step out there has no way back.
   */
  async _whilePlanning(job, toward, deadline) {
    const fold = (y) => (y >= 6400 ? y - 6400 : y);
    const step = (d) => Math.max(-MEANWHILE_STEP, Math.min(MEANWHILE_STEP, d));
    let last = null;
    while (!job.done && this.sdk.client.read.tick() < deadline) {
      const here = this.sdk.client.read.getPlayer();
      if (toward && here.z === 0 && (!last || sameTile(last, here))) {
        const dx = step(toward.x - here.x), dy = step(fold(toward.y) - fold(here.y));
        if (dx || dy) this.sdk.client.write.walk(here.x + dx, here.y + dy);
      }
      last = here;
      await this.sdk.client.actions.waitForTicks(1);
    }
    if (!job.done) job.cancel();
    if (job.error) throw job.error;
    return job.done ? job.value : null;
  }

  async _travel(x, y, z, tolerance, deadline, { teleports = false, charters = false, stopOnQuestion = false } = {}) {
    const avoid = new Set(charters ? [] : [CHARTER_SHIPS]);
    // Crossings that did nothing on two walks lately: planned round, so a script's short walks do not each go back to try the same one.
    // They are only a preference: with no way but one of them, it is tried again.
    const refused = this.sdk.refusedCrossings ??= new Map();
    const recalled = [...refused].filter(([, seen]) => seen.fails >= REFUSED_TIMES && seen.until > this.sdk.client.read.tick()).map(([key]) => key);
    for (const key of recalled) avoid.add(key);
    const didNothing = (key) => {
      const seen = refused.get(key), now = this.sdk.client.read.tick();
      refused.set(key, { fails: (seen?.until > now ? seen.fails : 0) + 1, until: now + REFUSED_TICKS });
      avoid.add(key);
    };
    const legs = []; // what was taken, for the result
    const taken = new Set();
    const done = (result) => { pending?.job.cancel(); return { ...result, legs }; };
    const at = () => this.sdk.client.read.getPlayer();
    // The planned legs still ahead: followed as they are, planned again only when a leg fails, after a teleport, or when the player
    // stands off the next leg (live 2026-12-20: each door or stair on a route planned the whole rest of the way again, and route
    // searching took 40% of the server with 50 bots).
    let ahead = [];
    // A walk planned before a door or stair it has since taken can be out of date (a door shut since): it fails once, the rest of the
    // way is planned again from where it stopped, and only a walk that fails on a fresh plan fails the trip.
    let planned = false;
    // A route more than one area long is walked a hop of the coarse map at a time (TravelAreas): hop 1 at once, the next planned while
    // this one is walked (`pending`), so the player never stands waiting for the whole plan. `hops` null: not tried yet; empty: the
    // whole route is planned in one (planRoute), as after anything on the way fails.
    const Travel = require("../client/navigation/Travel.PlayerSdk");
    let hops = teleports || typeof this.sdk[Travel.HOPS] !== "function" ? [] : null;
    let pending = null;
    const hopJob = (hop) => ({ hop, job: this._background(this.sdk[Travel.HOP_LEGS](hop, { avoid: [...avoid], slice: PLAN_SLICE })) });
    const walkHop = (hop) => !hop.via || hop.via.type === "map-door";
    // The next hop, with the walking hops after it on its floor (up to MERGE_HOPS): one search over their boxes, one leg walked.
    const Areas = require("../client/navigation/TravelAreas.PlayerSdk");
    const takeHop = () => {
      let n = 1;
      if (walkHop(hops[0])) while (n < Math.min(MERGE_HOPS, hops.length) && walkHop(hops[n]) && hops[n].from.z === hops[0].from.z && hops[n].to.z === hops[0].from.z) n++;
      const run = hops.splice(0, n);
      if (n === 1) return run[0];
      const boxes = run.map((hop) => Areas.hopBox(hop));
      const box = { minX: Math.min(...boxes.map((b) => b.minX)), minY: Math.min(...boxes.map((b) => b.minY)), maxX: Math.max(...boxes.map((b) => b.maxX)), maxY: Math.max(...boxes.map((b) => b.maxY)) };
      return { from: run[0].from, to: run.at(-1).to, box };
    };
    const reset = () => { ahead = []; pending?.job.cancel(); pending = null; hops = []; };
    // Stuck on a fresh plan: a door that stood open when it was planned can have been shut by someone since. Planned again once from each
    // tile it gets stuck on; stuck there a second time, the way is not open.
    const stuckOn = new Set();
    const shutSince = (walked) => {
      const { x: sx, y: sy, z: sz } = at(), key = `${sx},${sy},${sz}`;
      return walked.reason === "stuck" && !stuckOn.has(key) && !!stuckOn.add(key);
    };
    // The coarse planning failed or found nothing: the full plan, in one search (not the coarse map again).
    let coarseFailed = false;
    // A planning job's answer, or null when it threw: a bug or a bad row in the new paths falls back to the full plan; a stop goes on up.
    const planned$ = async (job, toward) => {
      try { return await this._whilePlanning(job, toward, deadline); } catch (error) {
        if (error?.name === "ExecutionStopped") throw error;
        await this.sdk.client.actions.checkpoint?.();
        legs.push({ planError: String(error?.message ?? error).slice(0, 200) });
        return null;
      }
    };
    // Each hop splits a walk in two: its legs do not count against MAX_WALK_LEGS.
    let hopLegs = 0;
    try {
    for (let leg = 0; leg < MAX_WALK_LEGS + hopLegs; leg++) {
      const here = at();
      if (here.z === z && chebyshev(here, { x, y }) <= tolerance) return done(ok(`Arrived at (${here.x}, ${here.y}, ${here.z})`, { x: here.x, y: here.y, z: here.z }));
      if (this.sdk.client.read.tick() >= deadline) return done(fail("timeout", `Travel timed out at (${here.x}, ${here.y}, ${here.z}), destination (${x}, ${y}, ${z})`));
      // Plans run on the game thread and bots resume together: planRoute spreads each over ticks within their shared share.
      // Off the next walk (a transport landed it elsewhere): planned again from here.
      if (ahead[0]?.kind === "walk" && !ahead[0].tiles.some((t) => t.z === here.z && chebyshev(t, here) <= FOLLOW_SLACK)) reset();
      if (!ahead.length && hops === null) {
        const goal = { x, y, z };
        hops = [];
        if (require("../client/navigation/TravelAreas.PlayerSdk").farApart(here, goal)) {
          const coarse = await planned$(this._background(this.sdk[Travel.HOPS](x, y, z, { avoid: [...avoid], exact: tolerance === 0, slice: PLAN_SLICE }), { line: true }), goal);
          if (this.sdk.client.read.tick() >= deadline) continue;
          hops = coarse?.hops ? [...coarse.hops] : [];
          coarseFailed = !hops.length && !coarse?.none;
          // It walked meanwhile: the first hop starts where it stands.
          const now = at();
          if (hops.length && !sameTile(now, hops[0].from)) {
            if (walkHop(hops[0])) hops[0] = { ...hops[0], from: { x: now.x, y: now.y, z: now.z } };
            else hops.unshift({ from: { x: now.x, y: now.y, z: now.z }, to: hops[0].from });
          }
        }
      }
      // `pending` is a hop already taken off `hops`: way still to go, though `hops` is empty.
      if (!ahead.length && (hops?.length || pending)) {
        const { hop, job } = pending ?? hopJob(takeHop());
        pending = null;
        let found = await planned$(job, hop.to);
        if (this.sdk.client.read.tick() >= deadline) continue;
        // It walked on meanwhile, off the hop's way: the hop from where it stands.
        const now = at();
        if (found?.[0]?.kind === "walk" && walkHop(hop) && !found[0].tiles.some((t) => t.z === now.z && chebyshev(t, now) <= FOLLOW_SLACK)) {
          found = await planned$(hopJob({ ...hop, from: { x: now.x, y: now.y, z: now.z } }).job, hop.to);
          if (this.sdk.client.read.tick() >= deadline) continue;
        }
        if (found?.length) {
          ahead = found;
          hopLegs += found.length;
          // A hop's walk is planned ahead of time: it may be out of date when walked, and fails once into the full plan.
          planned = false;
          if (hops.length) pending = hopJob(takeHop());
        } else reset();
      }
      if (!ahead.length && !hops?.length && !pending) {
        const plan = (keys, reach) => this.planRoute(x, y, z, { avoid: keys, exact: tolerance === 0, teleports, ...(reach ? { reach } : {}), ...(coarseFailed ? { coarse: false } : {}) });
        let route = await plan([...avoid]);
        if (route.result !== "planned" && recalled.length) {
          for (const key of recalled.splice(0)) avoid.delete(key);
          route = await plan([...avoid]);
        }
        // Nowhere to stand beside it (a banker behind a counter, live 2026-12-23): as near as the caller said is near enough.
        if (route.result === "no-route" && tolerance > 1) route = await plan([...avoid], tolerance);
        if (route.result !== "planned" && !charters) {
          // No other way: whether a charter ship goes there, so the script can decide to pay for it.
          const sailing = await plan([...avoid].filter((k) => k !== CHARTER_SHIPS));
          const ships = sailing.result === "planned" ? sailing.legs.map((leg) => leg.transport).filter((transport) => transport?.type === CHARTER_SHIPS) : [];
          if (ships.length) {
            return done(fail("needs_requirements", `The way to (${x}, ${y}, ${z}) is a charter ship to ${ships.map((ship) => `${ship.info} (${ship.items})`).join(", then to ")}: walkTo pays for it with { charters: true }`,
              { needs: ships.map((ship) => ({ ...ship, unmet: ["walkTo's charters option"] })) }));
          }
          if (route.result !== "needs-requirements") route = sailing;
        }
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
      if (!hops.length && !pending && !steps.some((leg) => leg.kind === "transport" || leg.kind === "teleport")) {
        // Only walking left: walk the planned tiles to the end, then see where that left us.
        let stale = false;
        for (const walk of steps) {
          const walked = await this._walkTiles(walk.tiles, deadline);
          legs.push({ walk: walk.tiles.length - 1, to: walk.tiles.at(-1) });
          if (!walked.success && (!planned || shutSince(walked))) { stale = true; break; }
          if (!walked.success) return done(walked);
        }
        if (stale) { reset(); continue; }
        const now = at();
        if (now.z === z && chebyshev(now, { x, y }) <= Math.max(tolerance, 1)) return done(ok(`Arrived at (${now.x}, ${now.y}, ${now.z})`, { x: now.x, y: now.y, z: now.z }));
        return done(fail("cant_reach", `Stopped at (${now.x}, ${now.y}, ${now.z}), short of (${x}, ${y}, ${z})`));
      }
      if (next.kind === "walk") {
        const walked = await this._walkTiles(next.tiles, deadline);
        legs.push({ walk: next.tiles.length - 1, to: next.tiles.at(-1) });
        if (!walked.success && (!planned || shutSince(walked))) { reset(); continue; }
        if (!walked.success) return done(walked);
        ahead.shift();
        planned = false;
        continue;
      }
      // Planned again after taking it: it didn't get the player past it.
      if (taken.has(next.key)) {
        avoid.add(next.key);
        reset();
        legs.push({ transport: next.transport.menu, failed: "taken, but the route still starts with it" });
        continue;
      }
      taken.add(next.key);
      const crossed = await this._takeTransport(next, deadline, { stopOnQuestion });
      if (crossed.success && next.transport.type === CARPET) await this._landCarpet();
      legs.push({ transport: next.transport.menu, ...(crossed.success ? {} : { failed: crossed.message }) });
      if (crossed.reason === "dialogue") return done(crossed);
      if (crossed.success) refused.delete(next.key);
      else if (this.sdk.client.read.tick() < deadline) didNothing(next.key);
      else avoid.add(next.key); // out of time, which says nothing about the crossing
      // Not where the route goes on from: planned again from there.
      if (!crossed.success || crossed.short) reset(); else { ahead.shift(); planned = false; }
    }
    return done(fail("timeout", `Gave up travelling to (${x}, ${y}, ${z}) after ${MAX_WALK_LEGS} legs`));
    } finally {
      // Thrown out of (a stop, an error a script catches): the next hop's search stops too.
      pending?.job.cancel();
    }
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
  async _throughStatements(ticks = 10) {
    for (let i = 0; i < Math.min(10, ticks); i++) {
      const dialog = this.sdk.client.read.getDialog();
      if (!dialog || dialog.kind === "options") return dialog ?? null;
      this.sdk.client.write.continueDialog();
      await this.sdk.client.actions.waitForTicks(1);
    }
    return this.sdk.client.read.getDialog();
  }

  /**
   * Talk until the trip is made (`there`): click through what is said and give the first of `answers` on offer, in capitals or not (the
   * way to "Bedabin Camp" is offered as "Bedabin camp"). Stops at any other question.
   */
  async _askForTrip(answers, there, ticks) {
    const { read, write, actions } = this.sdk.client;
    const deadline = read.tick() + ticks;
    while (read.tick() < deadline && !there()) {
      const dialog = read.getDialog();
      if (dialog?.kind === "options") {
        const offered = dialog.options.map((option) => option.toLowerCase());
        const answer = answers.map((text) => offered.indexOf(text.toLowerCase())).find((index) => index >= 0);
        if (answer === undefined) return;
        write.clickDialog(answer);
      } else if (dialog) write.continueDialog();
      await actions.waitForTicks(1);
    }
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

  /**
   * Charter a ship (a `charter_ships` row; `info` is its port): pick the port on the crew's map, pay the fare the route counted, and
   * cross the gangplank off the ship. `blocked` when the map does not offer the port (one not visited yet).
   */
  async _charterTo(transport, arrive, deadline) {
    const { read, write, actions } = this.sdk.client;
    const port = this.sdk.data.cache.charterPorts().find(({ name }) => name === transport.info || name.endsWith(` ${transport.info}`));
    const list = read.componentId("chartering_menu_side:list_content");
    if (!port || list == null) return fail("blocked", `No charter port named ${transport.info}`);
    const clicked = actions.clickTransport(transport);
    if (clicked.error) return fail("blocked", clicked.error);
    const left = (ticks) => Math.min(ticks, Math.max(1, deadline - read.tick()));
    const from = read.getPlayer();
    const sailed = () => chebyshev(read.getPlayer(), from) > CHARTER_SHORTEST_TRIP;
    const mapOpen = () => read.isInterfaceOpen(list >>> 16);
    await this._waitUntil(() => mapOpen() || !!read.getDialog(), left(TRANSPORT_WAIT_TICKS));
    if (mapOpen()) {
      write.clickComponentWithOption(list, 1, port.index * 2);
      await this._waitUntil(() => sailed() || read.getDialog()?.kind === "options", left(CHARTER_ANSWER_TICKS));
      const yes = read.getDialog()?.options?.findIndex((option) => /^yes\.?$/i.test(option)) ?? -1;
      if (yes >= 0) {
        write.clickDialog(yes);
        await this._waitUntil(sailed, left(TRANSPORT_WAIT_TICKS));
      }
    }
    if (!sailed()) {
      if (read.tick() >= deadline) return fail("timeout", `Ran out of time sailing to ${port.name}`, { clicked });
      await this.dismissBlockingUI();
      return fail("blocked", `${clicked.name} does not sail to ${port.name}`, { clicked });
    }
    // On the ship's deck, a floor above the dock, the screen fading back in: off it by its gangplank, which may land a few tiles from the row's.
    const ashore = () => read.getPlayer().z === arrive.z;
    for (let i = 0; i < 3 && !ashore(); i++) {
      await actions.waitForTicks(CHARTER_LANDING_TICKS);
      const plank = read.getNearbyLocs({ radius: 8 }).find((loc) => /^gangplank$/i.test(loc.name) && this._hasOption(loc, "Cross"));
      if (!plank) break;
      write.interactLoc(plank.x, plank.y, plank.id, "Cross");
      await this._waitUntil(ashore, left(10));
    }
    return ok(`Sailed to ${port.name}`, { clicked });
  }

  /**
   * Whether walkTo answers Yes to this warning screen by itself: not on a way from outside the Wilderness into it, nor into the dark
   * swamp caves without a light source, carried or worn (an abyssal lantern only worn).
   */
  _agreesTo({ warning }, from, arrive) {
    const { read, queries } = this.sdk.client;
    if (queries.wildernessLevelAt(arrive.x, arrive.y) > 0 && queries.wildernessLevelAt(from.x, from.y) === 0) return false;
    if (warning !== DARK_CAVE_WARNING) return true;
    const cape = (item) => {
      const known = this.sdk.data.item(item.id);
      return LIGHT_CAPE.test(known?.name ?? "") && known.actions.includes("Wear");
    };
    const lights = (item) => CARRIED_LIGHTS.has(item.id) || cape(item);
    const lightsWorn = (item) => lights(item) || (item.id >= WORN_ONLY_LIGHTS.first && item.id <= WORN_ONLY_LIGHTS.last);
    return read.getInventory().some(lights) || read.getEquipment().some(lightsWorn);
  }

  /**
   * Through a web or a plant: slashed until it falls apart, as a blade may fail to cut it, then walked across before it is whole again. One that
   * somebody else has cut just now is walked through, and one that stays whole and lets the player through as it is slashed (the
   * Forthos Dungeon's) is behind it then.
   */
  async _clearWay(transport, arrive, deadline) {
    const { read, write, actions } = this.sdk.client;
    const from = { x: transport.from[0], y: transport.from[1] };
    const between = (loc) => chebyshev(loc, from) + chebyshev(loc, arrive) <= chebyshev(from, arrive) + 1;
    const inTheWay = () => read.getNearbyLocs({ radius: 4 }).find((loc) => loc.id === transport.id && loc.z === arrive.z && between(loc));
    const left = (ticks) => Math.min(ticks, Math.max(1, deadline - read.tick()));
    const there = () => chebyshev(read.getPlayer(), arrive) === 0;
    let clicked = null;
    // One found cut can be whole again before the player is across: then it is cut once more.
    for (let crossing = 0; crossing < 2 && !there(); crossing++) {
      while (inTheWay() && !there()) {
        if (read.tick() >= deadline) return fail("timeout", `Ran out of time: ${transport.menu}`, { clicked });
        clicked = actions.clickTransport(transport);
        if (clicked.error) return fail("blocked", clicked.error);
        await this._waitUntil(() => !inTheWay() || there(), left(WEB_CUT_TICKS));
      }
      if (there()) break;
      write.walk(arrive.x, arrive.y);
      await actions.waitForSettle(left(10), arrive);
    }
    return there() ? ok(`${clicked?.option ?? "Through"} ${clicked?.name ?? transport.menu}`, { clicked }) : fail("blocked", `Did not get through: ${transport.menu}`, { clicked });
  }

  /** Through a plant: waited for while it is a stump, then cut until the player is past it, however many tries that takes. */
  async _cutThrough(transport, arrive, deadline) {
    const { read, actions } = this.sdk.client;
    const until = Math.min(deadline, read.tick() + CUT_THROUGH_TICKS);
    const there = () => { const now = read.getPlayer(); return now.z === arrive.z && chebyshev(now, arrive) === 0; };
    let downSince = null, clicked = null;
    while (read.tick() < until) {
      const click = actions.clickTransport(transport);
      if (click.error) {
        downSince ??= read.tick();
        if (!click.down || read.tick() - downSince >= REGROW_TICKS) return fail("blocked", click.error);
        await actions.waitForTicks(1);
        continue;
      }
      downSince = null;
      clicked = click;
      const start = read.getPlayer();
      const elsewhere = () => !there() && chebyshev(read.getPlayer(), start) > 1;
      await this._waitUntil(() => there() || !!read.getDialog() || elsewhere(),
        Math.min(TRANSPORT_WAIT_TICKS, Math.max(1, until - read.tick())));
      if (there()) return ok(`${clicked.option} ${clicked.name}`, { clicked });
      if (read.getDialog()) {
        await this.dismissBlockingUI();
        return fail("blocked", `Not let through ${clicked.name}`, { clicked });
      }
      if (elsewhere()) return fail("blocked", `${clicked.option} ${clicked.name} led elsewhere`, { clicked });
      // Told no (an axe above its level): no swing to wait on.
      if ((read.getPlayer().animation ?? -1) < 0) return fail("blocked", `${clicked.name} is not being cut`, { clicked });
    }
    return fail(read.tick() >= deadline ? "timeout" : "blocked", `Did not get through ${clicked?.name ?? transport.menu}`, { clicked });
  }

  /** Ties a rope from the bag in a hole that has none; true once it hangs there or the player is down. */
  async _hangRope(transport, landed, ticks) {
    const { read, write } = this.sdk.client;
    const ropes = () => read.getInventory().filter((item) => item.id === ROPE);
    const [rope] = ropes();
    const hole = read.getNearbyLocs({ radius: 4 }).find((loc) => loc.id === transport.id);
    if (!rope || !hole) return false;
    const had = ropes().length, until = read.tick() + ticks;
    write.useItemOnLoc(rope.slot, hole.x, hole.y, hole.id);
    if (!await this._waitUntil(() => landed() || ropes().length < had, Math.min(ROPE_TICKS, ticks))) return false;
    if (read.tick() < until) await this.sdk.client.actions.waitForTicks(1);
    return true;
  }

  /**
   * Once the player has stood idle on `tile` for HOP_IDLE_TICKS within `ticks`: "tried" when it was seen to move or act first, "still" when
   * the click did nothing at all. Null as soon as `over`, or when it never stood idle.
   */
  async _idleAt(tile, over, ticks) {
    const { read, actions } = this.sdk.client;
    let since = null, tried = false;
    for (const until = read.tick() + ticks; read.tick() < until; await actions.waitForTicks(1)) {
      if (over()) return null;
      const now = read.getPlayer();
      since = now.z === tile.z && chebyshev(now, tile) === 0 && (now.animation ?? -1) < 0 ? since ?? read.tick() : null;
      if (since == null) tried = true;
      else if (read.tick() - since >= HOP_IDLE_TICKS) return tried ? "tried" : "still";
    }
    return null;
  }

  /** Waits for a carpet to be down: near the end of its way it is still flying, over ground nobody walks. */
  async _landCarpet() {
    const { read } = this.sdk.client;
    let at = read.getPlayer(), since = read.tick();
    await this._waitUntil(() => {
      const now = read.getPlayer();
      if (now.z !== at.z || chebyshev(now, at) > 0) [at, since] = [now, read.tick()];
      return read.tick() - since >= CARPET_DOWN_TICKS;
    }, CARPET_LANDING_TICKS);
  }

  /** What a click on a planned transport would be now (`error`: there is nothing to click). */
  _resolvedClick(transport) {
    return require("./Sdk.PlayerSdk").shared.travelFor(this.sdk.core).resolveClick(this.sdk.player(), transport);
  }

  /** Click a planned transport and wait to land near where it goes. */
  async _takeTransport({ transport, arrive }, deadline, { stopOnQuestion = false } = {}) {
    if (transport.type === CHARTER_SHIPS) return this._charterTo(transport, arrive, deadline);
    if (CLEARED_WAY.test(transport.menu)) return this._clearWay(transport, arrive, deadline);
    const { CUT_THROUGH, WALK_INTO } = require("../client/navigation/Travel.PlayerSdk");
    if (CUT_THROUGH.test(transport.menu)) return this._cutThrough(transport, arrive, deadline);
    // A short hop (a door, a wall, a way walked into) lands on its one tile; longer rides (boats, stairs) land loosely.
    const from = { x: transport.from[0], y: transport.from[1], z: transport.from[2] };
    const reach = WALK_INTO.test(transport.menu) || (from.z === arrive.z && chebyshev(from, arrive) <= TRANSPORT_ARRIVE_REACH) ? 0 : TRANSPORT_ARRIVE_REACH;
    const landed = () => {
      const now = this.sdk.client.read.getPlayer();
      return now.z === arrive.z && chebyshev(now, arrive) <= reach;
    };
    const onDeck = () => {
      const now = this.sdk.client.read.getPlayer();
      return transport.type === SHIPS && now.z > arrive.z && chebyshev(now, arrive) <= TRIP_DECK_REACH;
    };
    // Every wait and click here ends with the walk's own time: one more try is no more of it.
    const budget = () => Math.max(0, deadline - this.sdk.client.read.tick());
    const ride = () => Math.min(budget(), (transport.ticks ?? 1) * 2 + TRANSPORT_WAIT_TICKS);
    const outOfTime = (clicked) => fail("timeout", `Ran out of time at ${transport.menu}`, { clicked });
    // Up or down a floor (0 on one floor, where the hitpoints say nothing about the way).
    const climb = from.z !== arrive.z;
    const hitpoints = () => (climb ? this.sdk.client.read.getPlayer().hitpoints : 0);
    let last;
    for (let click = 0; click < 2; click++) {
      if (click && !budget()) return outOfTime(last);
      let before = hitpoints();
      let clicked = this.sdk.client.actions.clickTransport(transport);
      if (clicked.error && ROPED_HOLES.has(transport.id) && await this._hangRope(transport, landed, budget())) {
        // Tying it takes the player down with it, or leaves it hanging there to climb.
        if (landed()) return ok(`Rope on ${transport.menu}`, { clicked: { id: transport.id, option: "Rope", name: transport.menu } });
        // Out of time: it stays up here, the rope tied for the next walk.
        if (!budget()) return outOfTime({ id: transport.id, option: "Rope", name: transport.menu });
        clicked = this.sdk.client.actions.clickTransport(transport);
      }
      // A door that stands open for a moment behind somebody else is not there to click: it is back when it has swung shut.
      if (clicked.error && !clicked.down && !reach && await this._waitUntil(() => !this._resolvedClick(transport).error, Math.min(SWINGS_SHUT_TICKS, budget()))) clicked = this.sdk.client.actions.clickTransport(transport);
      if (clicked.error) return fail("blocked", clicked.error);
      last = clicked;
      // A warning screen (Shantay Pass's desert) holds the click until it is answered. One this walk does not agree to is closed as before,
      // and a script that means to go answers it (answerWarning).
      const asks = () => this.sdk.client.queries.getWarning?.()?.question === true;
      // What the first click opened (a shut trapdoor, a wall pushed over): the way in shows now, so the next click need not wait.
      const opened = () => {
        if (!clicked.opensFirst) return false;
        const way = this._resolvedClick(transport);
        return !way.error && !way.opensFirst && (way.option !== clicked.option || way.thing.x !== clicked.x || way.thing.y !== clicked.y);
      };
      const over = () => landed() || onDeck() || !!this.sdk.client.read.getDialog() || asks() || opened();
      let ends = this.sdk.client.read.tick() + ride();
      const left = () => Math.max(0, ends - this.sdk.client.read.tick());
      if (chebyshev(from, arrive) <= HOP_TILES && !clicked.opensFirst && !/^open$/i.test(clicked.option)) {
        let dropped = false; // a click that did nothing is made once more; a second one is the way's answer
        for (let tries = 1; tries < HOP_TRIES; tries++) {
          const idle = await this._idleAt(from, over, left());
          // A climb is made again only when it hurt (Ver Sinhaza's vents blow steam): any other may just take its time.
          const hurt = hitpoints() < before;
          if (!idle || (climb && !hurt) || (idle === "still" && !hurt && dropped) || !budget()) break;
          dropped = idle === "still" && !hurt;
          before = hitpoints();
          this.sdk.client.actions.clickTransport(transport);
          ends = this.sdk.client.read.tick() + ride();
        }
      }
      await this._waitUntil(over, left());
      if (asks()) {
        if (!this._agreesTo(this.sdk.client.queries.getWarning(), from, arrive)) {
          await this.dismissBlockingUI({ timeoutTicks: Math.min(10, budget()) });
          return fail("blocked", `${clicked.name} shows a warning that walkTo leaves to the script (answerWarning)`, { clicked });
        }
        if (!budget()) return outOfTime(clicked);
        await this.sdk.client.actions.answerWarning(true);
        await this._waitUntil(() => landed() || !!this.sdk.client.read.getDialog(), ride());
      }
      if (landed()) return ok(`${clicked.option} ${clicked.name}`, { clicked });
      if (onDeck()) return ok(`${clicked.option} ${clicked.name}`, { clicked, short: true });
      const answers = TRIPS_ASKED_FOR.get(transport.menu) ?? (transport.menu === "Travel Rowboat" ? ROWED_TO.get(`${arrive.x},${arrive.y}`) : undefined) ?? whereTo(transport);
      if (answers) {
        const there = () => chebyshev(this.sdk.client.read.getPlayer(), arrive) <= TRIP_DECK_REACH;
        // The talk and then the trip itself: a long carpet ride takes more than the talk's time.
        await this._askForTrip(answers, there, Math.min(Math.max(TRIP_TALK_TICKS, ride()), budget()));
        if (there()) return ok(`${clicked.option} ${clicked.name}`, { clicked, short: !landed() });
      }
      if (GATES_TALKED_THROUGH.has(transport.id)) {
        await this._askForTrip([], landed, Math.min(TRIP_TALK_TICKS, budget()));
        if (landed()) return ok(`${clicked.option} ${clicked.name}`, { clicked });
      }
      // With stopOnQuestion, what is only said first is clicked through, so a question after it (Femi's) stops the walk too.
      const said = !!this.sdk.client.read.getDialog();
      const dialog = stopOnQuestion ? await this._throughStatements(budget()) : this.sdk.client.read.getDialog();
      if (dialog?.kind === "options") return fail("dialogue", `${clicked.name} asks a question: answer it, then walk on`, { clicked, dialog });
      if (!budget()) return outOfTime(clicked);
      if (said) {
        if (dialog) await this.dismissBlockingUI({ timeoutTicks: Math.min(10, budget()) });
        // "The ship sails to Corsair Cove...": the ship is under way behind its box.
        if (transport.type === SHIPS) await this._waitUntil(() => landed() || onDeck(), ride());
        // So is Larry's boat, behind "You navigate Larry's boat to the coast near Weiss...".
        else if (transport.type === BOATS) await this._waitUntil(landed, Math.min(ride(), (transport.ticks ?? 1) + BOAT_WAIT_TICKS));
        if (landed()) return ok(`${clicked.option} ${clicked.name}`, { clicked });
        if (onDeck()) return ok(`${clicked.option} ${clicked.name}`, { clicked, short: true });
        if (!budget()) return outOfTime(clicked);
      }
      // An opened door leaves the player in front of it: step through.
      if (arrive.z === from.z && chebyshev(arrive, from) <= 1 && !clicked.opensFirst) {
        this.sdk.client.write.walk(arrive.x, arrive.y);
        await this.sdk.client.actions.waitForSettle(Math.min(5, budget()), arrive);
        if (landed()) return ok(`${clicked.option} ${clicked.name}`, { clicked });
      }
      if (!budget()) return outOfTime(clicked);
      if (clicked.opensFirst && await this._pickLock(clicked, deadline) === false) return fail("blocked", `Could not pick the lock of ${clicked.name}`, { clicked });
      if (!clicked.opensFirst) return fail("blocked", `Nothing happened after ${clicked.option} on ${clicked.name}`, { clicked });
    }
    return fail("blocked", `${transport.menu} did not open`);
  }

  /**
   * The loc its Open found locked (the H.A.M. trapdoor), when it offers Pick-lock: picked until it no longer does. True once it is
   * unlocked, false when the lock held, null when there is no lock to pick.
   */
  async _pickLock({ id, x, y }, deadline) {
    const { read } = this.sdk.client;
    const locked = () => read.getNearbyLocs({ radius: 4 }).find((loc) => loc.id === id && loc.x === x && loc.y === y
      && (loc.options ?? []).some((option) => PICK_LOCK.test(option ?? "")));
    const loc = locked();
    if (!loc) return null;
    await this.interactLoc(loc, loc.options.find((option) => PICK_LOCK.test(option ?? "")), { timeoutTicks: 5 });
    return !!await this._waitUntil(() => !locked(), Math.min(PICK_LOCK_TICKS, Math.max(1, deadline - read.tick())));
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

module.exports = { PlayerActions, runPlanning, withinShare, PLAN_ACTIVE, PLAN_MS_PER_TICK, PLAN_TURN_MS };

// The helpers the topic files share with this class (they are the same bindings, not copies).
Object.defineProperty(module.exports, "shared", { value: { ANVIL_LAYOUT, BANK_NOTE_VARBIT, CANT_REACH, CHARACTER_DESIGN_GROUP, DISPLAY_NAME, DOOR_RETRIES, FINE_UNITS_PER_TILE, FOLLOW_SLACK, GE_BACK_CHILD, GE_BUY_SLOT, GE_COLLECTION_CHILD, GE_COLLECTION_FIRST_SLOT, GE_COLLECT_ALL_CHILD, GE_CONFIRM_CHILD, GE_GROUP, GE_OFFER_ACTIONS_CHILD, GE_OFFER_SLOT_FIRST_CHILD, GE_SELL_SLOT, GE_SETUP_CHILD, GE_SETUP_PRICE_SLOT, GE_SETUP_QUANTITY_SLOT, GE_SIDE_ITEMS, HEADING_ANGLE, LOC_WALK_CANDIDATES, MAX_WALK_LEGS, Messages, PLAN_ACTIVE, PLAN_MS_PER_TICK, PLAN_SLICE, PLAN_STALE_TICKS, PLAN_TURN_MS, PlayerActions, SAIL_CHECK_TICKS, SAIL_MAX_REPLANS, SAIL_REACHED_TILES, SAIL_REPLAN_TICKS, SAIL_STALL_TICKS, SMITH_ALL_COMPONENT, TRANSPORT_ARRIVE_REACH, TRANSPORT_WAIT_TICKS, WALK_STEP, WALK_STEP_TICKS, cannotReach, aimAlong, chebyshev, fail, ge, headingToward, isRegExp, itemOptions, ok, pickByName, planning, runPlanning, sameTile, toRegex }, enumerable: false });

// The methods of PlayerActions, by group and topic (docs/player-sdk.md, "Where the code lives").
require("./Install.PlayerSdk").register("Actions", PlayerActions);
