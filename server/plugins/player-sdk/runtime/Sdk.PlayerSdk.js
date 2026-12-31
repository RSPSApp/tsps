"use strict";

const { track, takeMessages, takeClient, describe, prayerLit, clientInventory, clientEquipment } = require("../client/mirror/ClientView.PlayerSdk");

const MAIN_MODAL_UID = (161 << 16) | 16; // the game screen's modal
const CHATBOX_MODAL_UID = (162 << 16) | 568; // the chatbox's modal (dialogues)
const TRADE_CONFIRM_GROUP = 334; // Trading.CONFIRM_INTERFACE
const BANK_GROUP = 12; // the bank interface (`bankmain` in the cache)
const { clientWorld } = require("../client/mirror/ClientWorld.PlayerSdk");
const Messages = require("../client/write/Messages.PlayerSdk");
const { assertTabShown } = require("./SideTabs.PlayerSdk");
const { planRoute } = require("../client/navigation/LongRoutePlanner.PlayerSdk");
const Travel = require("../client/navigation/Travel.PlayerSdk");
const SeaRoutes = require("../client/navigation/SeaRoutes.PlayerSdk");
const { FINE_UNITS_PER_TILE } = SeaRoutes;
const { combatSpellObject, gameData } = require("../data/Data.PlayerSdk");
const { installClientReads } = require("./Reads.PlayerSdk");

// One travel planner per core: it caches which map squares exist.
const travels = new WeakMap();
const travelFor = (core) => {
  if (!travels.has(core)) travels.set(core, Travel.createTravel(core));
  return travels.get(core);
};

// A way there that fails searches the whole reachable map (about a second on the game thread; "no-route" twice), and
// bots that can't get somewhere ask again and again. So a failure is remembered a while: a "no-route" (even past
// requirements) for everyone at that start tile, a "needs-requirements" for that player. Everyone's is the static map's own answer, and is
// given to a player only while its ground is the map's (Travel.sameGround); a player's own (`ground`) only while its ground is still the same.
// ponytail: a fixed 5 minutes; a way opened meanwhile (a door, a level, an item) waits that long to be seen.
const NO_ROUTE_MS = 5 * 60 * 1000;
const noRoutes = new Map();
// A search the planner's own bound stopped proved nothing: kept a minute, for the bot that asked alone (a long search is not run again on
// every step, and the bots beside it still search for themselves).
const SEARCH_LIMIT_MS = 60 * 1000;
const remember = (key, result, { ms = NO_ROUTE_MS, ground = "" } = {}) => {
  if (noRoutes.size > 5000) noRoutes.clear();
  noRoutes.set(key, { until: Date.now() + ms, result, ground });
  return result;
};
/** The answer remembered for this walk (`memo`, between `ends`), everyone's or this player's own, if it holds on the ground it has now; else null. */
const recall = (travel, p, memo, ends, avoid) => {
  const [all, own] = [memo, memo + "," + p.getUsername()].map((k) => noRoutes.get(k)).map((hit) => (hit && hit.until > Date.now() ? hit : null));
  if (!all && !own) return null;
  const ground = travel.groundOf(p, { failed: new Set(avoid) });
  if (all && travel.sameGround(p, ends, ground)) return all.result;
  return own && own.ground === ground ? own.result : null;
};

// The player SDK's low layer, shaped like rs-sdk's PlayerSDK: state reads limited to what this
// player's client is shown, single clicks sent as the client messages a real client sends, and
// waits counted in game ticks. Reads are synchronous; only waits return promises. A successful
// send* means the click was queued for the player's next turn, not that it had its effect.

const DEFAULT_RADIUS = 15;
const MAX_SCAN_RADIUS = 64;
// Required when first used (they need this file) and kept: a route asks about thousands of tiles.
let Doors, Collision;
const DEFAULT_WAIT_TICKS = 50;
const MAX_WAIT_TICKS = 6000;
// Tiles a worker looks at for a goal near by before the map of areas is asked: a way there is found in a few thousand, and looking for one that is
// not there would take the whole map, seconds for each question.
const NEAR_TILES = 10_000;

const cacheDefinitions = () => require("../../../src/main/typescript/elvarg/game/cache/CacheDefinitions").CacheDefinitions;

/** Thrown out of a wait when the execution running this SDK was stopped (superseded, cancelled, timed out). */
class ExecutionStopped extends Error {
  constructor(kind, message) {
    super(message);
    this.name = "ExecutionStopped";
    this.kind = kind;
  }
}

/** A RegExp from any realm (code from execute_code runs in its own vm context). */
const isRegExp = (value) => Object.prototype.toString.call(value) === "[object RegExp]";

/** A string matches case-insensitively anywhere in the name (as in rs-sdk); a RegExp as written. */
function toRegex(pattern) {
  if (isRegExp(pattern)) return new RegExp(pattern.source, pattern.flags.replace(/[gy]/g, ""));
  if (typeof pattern === "string") return new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  throw new TypeError(
    `name pattern must be a string or RegExp, got ${pattern === null ? "null" : typeof pattern} (${String(pattern)}). `
    + "To look up by id, filter a get*() list by .id, e.g. sdk.getNearbyLocs().find((l) => l.id === 1234)",
  );
}

/** rs-sdk's choice among name matches: the shortest name wins, then the nearest. */
function pickByName(list, pattern, accept = () => true) {
  const regex = toRegex(pattern);
  let best = null;
  for (const entry of list) {
    if (!entry?.name || !regex.test(entry.name) || !accept(entry)) continue;
    if (!best || entry.name.length < best.name.length
      || (entry.name.length === best.name.length && (entry.distance ?? 0) < (best.distance ?? 0))) best = entry;
  }
  return best;
}

const hasOption = (entry, option) => !option
  || (entry.options ?? []).some((label) => (isRegExp(option) ? toRegex(option).test(label) : String(label).toLowerCase() === String(option).toLowerCase()));

class PlayerSDK {
  _checkpointTick = -1;
  _checkpoints = 0;

  /** Test hook: () => Promise resolved after the next world tick. Unset in a running server. */
  static nextTick = null;

  /**
   * @param {object} options
   * @param {object} options.core the plugin core API (`api.core`)
   * @param {string} options.username the player this SDK drives
   * @param {object} [options.execution] set by a runner: `{ signal, gate }` stops or holds waits
   * @param {Function} [options.emit] the plugin api's emitCustomEvent, for reads other plugins answer
   * @param {object} [options.owner] the player itself, for a server bot's own client (sdk.admin.client)
   * @param {boolean|"any"} [options.allowAnyPlayer] grants sdk.admin: true for the bot-script runtime
   *   (server bots only), "any" for code the agent MCP runs (execute_code, bot_plan op run: any player);
   *   never the MCP's player tools, a client or a sandbox
   */
  constructor({ core, username, execution = null, emit = null, owner = null, allowAnyPlayer = false }) {
    this.core = core;
    this.allowAnyPlayer = allowAnyPlayer;
    this.owner = owner;
    this.emit = emit;
    this.username = username;
    this.execution = execution;
    this.sent = 0;
    this.lastSentTick = -1;
    this.blockedDoors = new Map();
    this.refusedCrossings = new Map(); // walkTo's: transport key -> { fails, until (tick) }
  }
  // ---------------------------------------------------------------------------------------
  // The player
  // ---------------------------------------------------------------------------------------

  /** The live player object (for the runtime and the MCP; scripts read state through the SDK). */
  player() {
    const p = this.owner ?? this.core.World.getPlayerByName(this.username);
    if (!p) throw new Error(`${this.username} is not online`);
    track(p, this.core.World);
    return p;
  }

  /** Static knowledge in three buckets, `sdk.data.cache`, `.db` and `.server` (DataBuckets.PlayerSdk), plus the flat entries it always had. */
  get data() {
    return require("../data/DataBuckets.PlayerSdk").dataOf();
  }

  /**
   * The agent MCP's admin surface (setup, spawning, acting on any player): `sdk.admin`, for the code
   * the MCP runs and nothing else. Bot scripts have none, and neither has a player's client: a script
   * is `sdk` (what a client sees and does) and nothing more. There is no `sdk.admin`.
   */
  get admin() {
    if (this.allowAnyPlayer !== "any") throw new Error("sdk.admin is for the agent MCP's code; a script uses sdk, which is what a client sees and does (docs/agents/bot-scripts.md)");
    return adminOf(this);
  }

  /**
   * The plan machinery (player-sdk/plan/Plan.PlayerSdk: deploying, arming, triggers, the waiting-player prompt, setting players
   * up), for the code the agent MCP runs (`execute_code`, a `bot_plan` run's code) to prototype orchestration, a new trigger say.
   * Never for a saved script, a saved plan, a `define_script` draft, a sandboxed run or a client: a script is one player's brain;
   * what it does goes in the script, who runs it where and when in a plan (docs/agents/bot-deployment.md). The module is bound to
   * the host once (BotScripts: Plan.useHost), so this is the same machinery the `bot_plan` tool drives.
   */
  get plan() {
    if (this.allowAnyPlayer !== "any") throw new Error("sdk.plan is for the agent MCP's code (execute_code); a script, a define_script draft and a sandboxed run get none: a script plays one player, and deploying, arming, triggers and player setup belong in a plan (docs/agents/bot-deployment.md)");
    return require("../plan/Plan.PlayerSdk");
  }
  // ---------------------------------------------------------------------------------------
  // State reads
  // ---------------------------------------------------------------------------------------

  /** planTravel as a generator that yields while it searches (every `slice` tiles): actions.planRoute spreads it over ticks. */
  [Travel.PLANNING](x, y, z, options = {}) {
    return this._planning(x, y, z, options);
  }

  /**
   * A long route's coarse hops from here (Travel.hopsFor), as a generator: actions.walkTo walks hop 1 while it plans the next. null
   * when the route is not long or the coarse map finds none (planTravel answers then). `avoid`, `exact` and `reach` as planTravel's.
   */
  *[Travel.HOPS](x, y, z, { exact = false, avoid = [], reach = null, slice } = {}) {
    const goalReach = exact ? 0 : Number.isInteger(reach) && reach >= 0 ? Math.min(reach, 10) : null;
    // An answer planTravel remembered for this walk (no way, or what this player lacks): no coarse search, and walkTo's plan reads
    // it at once (review #9192: the same walkTo to a goal with no way searched for 8 s each time).
    const here = this._here();
    const memo = [here.x, here.y, here.z, x, y, z ?? here.z, exact, [...avoid].sort(), false, goalReach ?? ""].join(",");
    if (recall(travelFor(this.core), this.player(), memo, [here, { x, y, z: z ?? here.z }], avoid)) return null;
    return yield* travelFor(this.core).hopsFor(this.player(), { x, y, z: z ?? this._here().z }, { exact, failed: new Set(avoid), reach: goalReach, slice });
  }

  /** One hop's legs, as planTravel's legs (a transport's with its `key`), or null: a generator (Travel.hopLegs). */
  *[Travel.HOP_LEGS](hop, { avoid = [], slice } = {}) {
    const legs = yield* travelFor(this.core).hopLegs(this.player(), hop, { failed: new Set(avoid), slice });
    return legs && legs.map((leg) => (leg.kind === "transport" ? { ...leg, key: Travel.transportKey(leg.transport) } : leg));
  }

  /**
   * A route search off the main thread (worker_threads pool) for actions.planRoute. A full `{ result: "planned", legs, cost }`
   * when the worker finds a route whose transports this player meets, else null (the sliced search). `far`: a long route, over the coarse
   * map: planTravel's whole answer ("needs-requirements" and a proven "no-route" too).
   */
  async [Travel.WORKER_PLAN](x, y, z, { exact = false, avoid = [], teleports = false, maxExpansions, reach = null, far = false } = {}) {
    if (teleports || (far && maxExpansions != null)) return null;
    const p = this.player();
    if (!p || travelFor(this.core).inInstance(p)) return null;
    const here = this._here();
    const goal = { x, y, z: z ?? here.z };
    const goalReach = exact ? 0 : Number.isInteger(reach) && reach >= 0 ? Math.min(reach, 10) : null;
    const memo = [here.x, here.y, here.z, goal.x, goal.y, goal.z, exact, [...avoid].sort(), teleports, goalReach ?? ""].join(",");
    const travel = travelFor(this.core), known = recall(travel, p, memo, [here, goal], avoid);
    if (known) return known;
    // What the game thread does for a worker (map squares, what this player lacks) comes out of the tick's planning time as any search.
    // The workers' squares are everybody's: they are made on while this script is paused or stopped, and it asks for no more once stopped.
    const { withinShare } = require("./PlayerActions.PlayerSdk");
    const nextTick = async () => { for (const now = this.tick(); this.tick() === now;) await this._pause(); };
    const shared = { within: (search) => withinShare(this, search, { nextTick }), stopped: () => this.execution?.signal?.aborted === true };
    if (far) {
      // Past requirements first; when that takes a transport this player lacks something for, again without all of those.
      const without = [...avoid], itemGroups = Travel.itemGroupsOf();
      let needs = null;
      for (let round = 0; round < 2; round++) {
        const found = await require("./TravelWorkerPool.PlayerSdk").planFar(travel, { from: here, to: goal, goalReach: goalReach ?? 1, avoid: without }, shared);
        if (found?.status === "none" && travel.sameGround(p, [here, goal], travel.groundOf(p, { failed: new Set(without) }))) return needs ? remember(memo + "," + p.getUsername(), { result: "needs-requirements", needs }) : remember(memo, { result: "no-route" });
        if (found?.status !== "planned") return null;
        const legs = found.legs.map((leg) => (leg.kind === "transport" ? { ...leg, key: Travel.transportKey(leg.transport) } : leg));
        const short = legs.filter((leg) => leg.kind === "transport" && leg.transport.type !== "map-door")
          .map((leg) => ({ ...Travel.describe(leg.transport), unmet: travel.unmet(p, leg.transport, itemGroups) })).filter((need) => need.unmet.length);
        if (!short.length) return travel.stillOpen(p, legs) ? { result: "planned", legs, cost: found.cost } : null;
        needs = short;
        without.push(...await withinShare(this, travel.lacking(p, itemGroups)));
      }
      return null;
    }
    const route = await require("./TravelWorkerPool.PlayerSdk").planUnrestricted(this.core.RegionManager, { from: here, to: goal, goalReach, maxExpansions: maxExpansions ?? NEAR_TILES, avoid: [...avoid] }, shared);
    if (!route || route.status !== "planned") return null;
    if (route.legs.some((leg) => leg.kind === "transport" && leg.transport.type !== "map-door" && travel.unmet(p, leg.transport, Travel.itemGroupsOf()).length > 0)) return null;
    if (!travel.stillOpen(p, route.legs)) return null;
    return { result: "planned", legs: route.legs.map((leg) => (leg.kind === "transport" ? { ...leg, key: Travel.transportKey(leg.transport) } : leg)), cost: route.cost };
  }

  *_planning(x, y, z, { exact = false, avoid = [], teleports = false, maxExpansions, slice, reach = null, coarse = true } = {}) {
    const p = this.player();
    const { transportKey, describe, itemGroupsOf } = Travel;
    const travel = travelFor(this.core);
    const here = this._here();
    const goal = { x, y, z: z ?? here.z };
    const goalReach = exact ? 0 : Number.isInteger(reach) && reach >= 0 ? Math.min(reach, 10) : null;
    const memo = [here.x, here.y, here.z, goal.x, goal.y, goal.z, exact, [...avoid].sort(), teleports, goalReach ?? ""].join(",");
    const mine = memo + "," + p.getUsername();
    const known = recall(travel, p, memo, [here, goal], avoid);
    if (known) return known;
    const failed = new Set(avoid);
    const ground = travel.groundOf(p, { failed }), proof = {};
    let limited = false;
    // One search: null when there is none. A bound stopping it (the caller's maxExpansions or the planner's own) is noted: unknown, so
    // not remembered for others (live 2026-12-21: a long route stopped by the default bound was remembered for every bot on that tile, and 7 bots
    // at one Rimmington tile failed every walk to Doric for minutes while the same route planned under a fresh key).
    const search = function* (options) { options = { ...options, reach: goalReach, coarse, ...(options.ignoreRequirements ? { proof } : {}) }; const route = travel.planning ? yield* travel.planning(p, goal, { ...options, maxExpansions, slice }) : travel.plan(p, goal, options); if (route?.limited) { limited = maxExpansions != null ? "caller" : "planner"; return null; } return route; };
    const viaTeleport = (options) => (teleports ? this._viaTeleport(p, search, goal, options) : null);
    const withKeys = (legs) => legs.map((leg) => (leg.kind === "transport" ? { ...leg, key: transportKey(leg.transport) } : leg));
    const walked = (route) => ({ result: "planned", legs: withKeys(route.legs), cost: route.cost });
    // With teleports, a teleport this player can cast here, then the way from where it lands, when that is quicker.
    const planned = function* (route) { return (yield* (viaTeleport({ exact, failed, walking: route && walked(route) }) ?? none())) ?? walked(route); };
    const none = function* () { return null; };
    const bounded = { result: "no-route", reason: "search-limit" };
    const miss = (result, key) => (limited === "caller" ? bounded : limited ? remember(mine, bounded, { ms: SEARCH_LIMIT_MS, ground }) : remember(key, result, { ground }));
    // Past requirements first: no way at all then costs one search, not two. Its best route, when this player meets
    // every transport on it, is also their best (their routes are a part of these).
    const unrestricted = yield* search({ exact, failed, ignoreRequirements: true });
    // With teleports the answer depends on this player (its runes, levels, quests, book): remembered for it alone.
    if (!unrestricted) return (yield* (viaTeleport({ exact, failed }) ?? none())) || miss({ result: "no-route" }, teleports || !proof.map ? mine : memo);
    const needs = unrestricted.legs.filter((leg) => leg.kind === "transport" && leg.transport.type !== "map-door")
      .map((leg) => ({ ...describe(leg.transport), unmet: travel.unmet(p, leg.transport, itemGroupsOf()) }))
      .filter((entry) => entry.unmet.length);
    if (!needs.length) return yield* planned(unrestricted);
    // Each search snapshots the scene separately. A gate can shut for the second search and reopen before it finishes.
    const restrictedGround = travel.groundOf(p, { failed });
    const route = yield* search({ exact, failed });
    if (route) return yield* planned(route);
    // A way is known past requirements, so what this player lacks is known too, whether or not this second search reached its bound
    // (review #9192: Karamja, the Crafting Guild and Neitiznot answered "search-limit" and walkTo "cant_reach", not what to get).
    const teleport = yield* (viaTeleport({ exact, failed }) ?? none());
    if (teleport) return teleport;
    const lacks = { result: "needs-requirements", needs };
    if (restrictedGround !== ground || travel.groundOf(p, { failed }) !== ground) return lacks;
    return remember(mine, lacks, { ground });
  }

  /**
   * The quickest route that starts with a teleport this player can cast where it stands (runes in its bag or from a worn staff, not a
   * rune pouch; levels, quests, spellbook and
   * the Wilderness level; Travel.teleports()), if it beats `walking`: the teleports landing nearest the goal are planned from where
   * they land. A teleport leg: `{ kind: "teleport", teleport: { type, name, to, ticks }, key }`. null when none helps.
   */
  *_viaTeleport(p, search, goal, { exact, failed, walking = null }) {
    const travel = travelFor(this.core);
    const here = this._here();
    const wilderness = require("../../areas/Wilderness.plugin").wildernessLevelOfTile?.(new this.core.Location(here.x, here.y, here.z)) ?? 0;
    const far = (tile) => Math.max(Math.abs(tile.x - goal.x), Math.abs(tile.y - goal.y)) + (tile.z === goal.z ? 0 : 64);
    const itemGroups = Travel.itemGroupsOf();
    // A worn staff supplies its element's runes, as for any cast (ElementalStaves.staffRunes over the client's own worn weapon): those
    // runes are not needed in the bag. A rune pouch's runes are not counted.
    const weapon = clientEquipment(p, this.core.World)[this.core.Equipment.WEAPON_SLOT]?.id ?? -1;
    const supplied = require("../../items/ElementalStaves.plugin").staffRunes(weapon);
    const bagNeeds = (teleport) => !supplied.length || !teleport.items ? teleport : { ...teleport, items: String(teleport.items).split("&&")
      .filter((term) => !supplied.includes(itemGroups[term.split("=")[0]]?.[0])).join("&&") || null };
    const usable = Travel.teleports()
      .filter((teleport) => !failed.has(`teleport:${teleport.name}`) && wilderness <= (teleport.wilderness ?? 20) && far(teleport.to) + 20 < far(here))
      .filter((teleport) => travel.unmet(p, bagNeeds(teleport), itemGroups).length === 0)
      .sort((a, b) => far(a.to) - far(b.to));
    let best = walking;
    const seen = new Set();
    for (const teleport of usable) {
      if (seen.has(teleport.name) || seen.size >= 3) continue;
      seen.add(teleport.name);
      const route = yield* search({ exact, failed, from: teleport.to });
      if (!route) continue;
      const cost = (teleport.ticks ?? 5) + route.cost;
      if (best && best.cost <= cost) continue;
      best = { result: "planned", cost, legs: [
        { kind: "teleport", key: `teleport:${teleport.name}`, teleport: { type: teleport.type, name: teleport.name, to: teleport.to, ticks: teleport.ticks } },
        ...route.legs.map((leg) => (leg.kind === "transport" ? { ...leg, key: Travel.transportKey(leg.transport) } : leg)),
      ] };
    }
    return best && best !== walking ? best : null;
  }
  // ---------------------------------------------------------------------------------------
  // Single clicks
  // ---------------------------------------------------------------------------------------

  _dispatch(message) {
    if (!message || typeof message.type !== "string") throw new Error("send needs a client message with a type");
    if (SESSION_MESSAGES.has(message.type)) throw new Error(`${message.type} is a session message, not player input`);
    // A client's message is bytes: every number in it is a whole number a packet field can carry. One no client could
    // send (a fraction, NaN, past 32 bits) is refused here; the handlers check the rest, as they do a client's.
    const unsendable = wireless(message);
    if (unsendable) throw new Error(`${message.type}: ${unsendable} is not a value a client's packet can carry`);
    const p = this.player();
    // A server bot gets a client input queue the first time the SDK drives it.
    if (p.isPlayerBot?.() === true) this.core.attachBotInput?.(p);
    assertTabShown(p, message);
    if (!this.core.dispatchClientMessages(p, [message])) {
      throw new Error(`${this.username} cannot take input (no connection or bot input)`);
    }
    this.sent += 1;
    this.lastSentTick = this.tick();
    return { success: true, sent: message };
  }

  /** Whether the client shows the trade confirmation screen (interface 334) rather than the offer screen (335): what it was sent to mount. */
  /** The client's widget state as it was sent (the mirror). */
  _widgets() {
    return track(this.player(), this.core.World).widgets;
  }

  _tradeConfirmShown() {
    return track(this.player(), this.core.World).widgets.trade?.stage === "confirm" || track(this.player(), this.core.World).widgets.mounts.has(TRADE_CONFIRM_GROUP);
  }
  // ---------------------------------------------------------------------------------------
  // Waits (game ticks)
  // ---------------------------------------------------------------------------------------
  // ---------------------------------------------------------------------------------------
  // For the agent MCP's per-call reporting
  // ---------------------------------------------------------------------------------------

  // ---------------------------------------------------------------------------------------

  _sentItems(slots) {
    return slots
      .map((item, slot) => item && item.id >= 0 && item.amount > 0
        ? { slot, id: item.id, name: Messages.itemName(this.core, item.id), count: item.amount, amount: item.amount }
        : null)
      .filter(Boolean);
  }

  _items(container) {
    return container.getItems()
      .map((item, slot) => item && item.getId() >= 0 && item.getAmount() > 0
        ? { slot, id: item.getId(), name: Messages.itemName(this.core, item.getId()), count: item.getAmount(), amount: item.getAmount() }
        : null)
      .filter(Boolean);
  }

  _withDistance(p, list) {
    const here = require("../client/mirror/ClientScene.PlayerSdk").clientScene(this.core, p).self; // where the client is
    // Aboard a boat, what is out on the sea is as far off as it is from the boat.
    const from = here.aboard && here.boat ? [here, here.boat] : [here];
    return list.map((entry) => ({
      ...entry, distance: Math.min(...from.map((spot) => Math.max(Math.abs((entry.sea ?? entry).x - spot.x), Math.abs((entry.sea ?? entry).y - spot.y)))),
    })).sort((a, b) => a.distance - b.distance);
  }

  /** The tile the client stands on: its own entry in the client scene. */
  _here() {
    return require("../client/mirror/ClientScene.PlayerSdk").ownTile(this.player());
  }

  _area(p) {
    // The area is the map's (static area definitions at the tile the client stands on); the client knows it is in an instance from its region.
    const me = require("../client/mirror/ClientScene.PlayerSdk").clientScene(this.core, p).self;
    const current = this.core.AreaManager.get(new this.core.Location(me.x, me.y, me.z));
    return current ? { name: current.getName(), plugin: current.pluginName ?? null, private: false } : null;
  }

  // What the player is in the middle of; empty means idle.
  _activity(p) {
    const busy = [];
    const { World } = this.core;
    const view = track(p, World);
    const scene = require("../client/mirror/ClientScene.PlayerSdk").clientScene(this.core, p);
    const steps = scene.steps ?? [];
    const last = steps[steps.length - 1], before = steps[steps.length - 2];
    // What a client sees: its own steps, a forced move, a fight (a bar or someone faced), an animation playing.
    if ((last && before && (last.x !== before.x || last.y !== before.y))) busy.push("moving");
    if (scene.self.forced) busy.push("force moving");
    if (scene.self.bar || scene.self.faces) busy.push("combat");
    if (World.getProcessCycle() - view.animatedAt <= ANIMATION_TICKS) busy.push("animating");
    return busy;
  }

  // An open dialogue or interface needs input before anything else happens: what the client has mounted.
  _waitingOn(p) {
    const mounts = [...track(p, this.core.World).widgets.mounts.values()];
    if (mounts.some((mount) => mount.targetUid === CHATBOX_MODAL_UID)) return "dialogue";
    return mounts.some((mount) => mount.targetUid === MAIN_MODAL_UID) || track(p, this.core.World).prompt ? "interface" : null;
  }

  // Closed doors and gates on a tile (in one of its walls or across it), as route waypoints list them.
  _doorsAt(p, x, y, z) {
    const { ObjectDefinition, RegionManager, World, CacheDefinitions } = this.core;
    Doors ??= require("../client/navigation/Doors.PlayerSdk");
    Collision ??= require("../client/mirror/ClientCollision.PlayerSdk");
    RegionManager.getClipping(x, y, z, null); // loads the region's map objects
    const found = [];
    for (const { id, type } of Collision.locsAt(p, x, y, z, this.core)) {
      if (!Doors.everADoor(id, type, this.core)) continue;
      const definition = ObjectDefinition.forPlayer(id, Doors.clientVars(p, World, CacheDefinitions));
      const name = definition?.getName?.() ?? "";
      const option = Doors.passName(definition?.getInteractions?.(), name);
      if (Doors.isDoor(name, type) && option) found.push({ id, name, option, x, y, z });
    }
    return found;
  }

  // One poll interval: a twelfth of a tick, so a wait wakes within the tick it ends on. A test
  // that steps the world itself (tests/helpers/scenario.cjs) sets PlayerSDK.nextTick instead, so
  // every wait wakes once per stepped tick.
  _pause() {
    if (PlayerSDK.nextTick) return PlayerSDK.nextTick();
    const pollMs = Math.max(1, Math.floor(this.core.GameConstants.GAME_ENGINE_PROCESSING_CYCLE_RATE / 12));
    return new Promise((resolve) => setTimeout(resolve, pollMs));
  }
}

// Skilling plugins replay their animation every 4-5 ticks, so one this recent means still at it.
const ANIMATION_TICKS = 5;
// Checkpoints one run may pass in a tick: well above what a turn of clicks needs, low enough that a stuck loop costs no tick.
const CHECKPOINTS_PER_TICK = 30;
// Ticks without movement or activity before a player counts as idle.
const STILL_TICKS = 2;
// Clan type 1 is the Group Ironman group (affined); the ironman varbit's values, as the account tab and gim_sidepanel read them.
const GIM_CLAN_TYPE = 1;
const ACCOUNT_MODES = Object.freeze(["none", "ironman", "ultimate", "hardcore", "group", "group-hardcore", "group-unranked"]);
// The game's answer to a click the player cannot walk to (MovementQueue, Combat): a chat line the client shows.
const CANT_REACH = /^I can't reach that!?$/;
const cannotReach = (chat, since) => chat.some((entry) => entry.serial > since && CANT_REACH.test(entry.text ?? ""));
const SESSION_MESSAGES = new Set([
  "login", "login_forget", "handshake", "hello", "ping", "raw",
  "character_select", "character_create", "character_delete",
]);

/** The first value in a message no packet field could carry (`"amount = 1.5"`), or null. Fields are at most 32 bits. */
function wireless(value, at = "") {
  if (typeof value === "number") {
    return Number.isInteger(value) && value >= -0x80000000 && value <= 0xffffffff ? null : `${at || "a number"} = ${value}`;
  }
  if (typeof value === "bigint") return `${at || "a number"} = ${value}`;
  if (value && typeof value === "object") {
    for (const [key, inner] of Object.entries(value)) {
      const found = wireless(inner, at ? `${at}.${key}` : key);
      if (found) return found;
    }
  }
  return null;
}

let prayerNameCache = null;
/** Every prayer id PrayerHandler names, as "Protect from Melee"-style names. */
function prayerNames(core) {
  if (prayerNameCache) return prayerNameCache;
  const names = [];
  for (const [key, value] of Object.entries(core.PrayerHandler)) {
    if (!/^[A-Z][A-Z_]+$/.test(key) || !Number.isInteger(value) || value < 0 || value > 63) continue;
    if (/VARBIT|FIRST|COUNT|ATTRIBUTE/.test(key)) continue;
    const name = key.toLowerCase().split("_").map((word, index) => (index > 0 && ["from", "of"].includes(word) ? word : word[0].toUpperCase() + word.slice(1))).join(" ");
    names.push({ id: value, key, name });
  }
  prayerNameCache = names;
  return names;
}

function chunk(text, size) {
  const out = [];
  let rest = text.trim();
  while (rest.length > size) {
    let cut = rest.lastIndexOf(" ", size);
    if (cut <= 0) cut = size;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
}

// The dialogue the client shows in its chatbox, read from what it was sent: the mounted chatbox group, its widget texts, the NPC or
// player head, the item on the box, and the option list (client script 58: title, "a|b|c").
const OPTIONS_GROUP = 219, PLAYER_GROUP = 217, STATEMENT_GROUP = 229, ITEM_GROUP = 193, DOUBLE_ITEM_GROUP = 11, OPTIONS_SCRIPT = 58;
const BOTH_HEADS_GROUP = 60; // an NPC and the player saying one line: the names and the words sit a child further on
function readDialogue(core, p) {
  const view = track(p, core.World);
  const { widgets } = view;
  let group = 0;
  for (const [groupId, mount] of widgets.mounts) if (mount.targetUid === CHATBOX_MODAL_UID) group = groupId;
  if (!group) return null;
  const uid = (child) => (group << 16) | child;
  const text = (child) => widgets.text.get(uid(child)) ?? "";
  const itemName = (child) => {
    const item = view.widgetItems.get(uid(child))?.[0];
    return item ? core.ItemDefinition.forId(item.id)?.getName?.() ?? `item ${item.id}` : "";
  };
  if (group === OPTIONS_GROUP) {
    const script = [...widgets.scripts].reverse().find((entry) => entry.scriptId === OPTIONS_SCRIPT);
    const [title, options] = script?.args ?? [];
    return { kind: "options", title: title && title !== "Select an Option" ? title : undefined, options: String(options ?? "").split("|").filter(Boolean) };
  }
  if (widgets.npcHead.has(uid(2))) {
    // The name the box shows. A line can name its own speaker, and the head's definition can have none (a multi-form NPC's
    // base form, a voice from behind a door).
    const [name, line] = group === BOTH_HEADS_GROUP ? [5, 7] : [4, 6];
    return { kind: "npc", speaker: text(name), text: text(line) };
  }
  if (group === PLAYER_GROUP) return { kind: "player", speaker: text(4), text: text(6) };
  if (group === STATEMENT_GROUP) return { kind: "statement", text: text(3) };
  if (group === ITEM_GROUP) return { kind: "item", item: itemName(1), text: text(2) };
  if (group === DOUBLE_ITEM_GROUP) return { kind: "item", item: `${itemName(1)} and ${itemName(3)}`, text: text(2) };
  return { kind: "other" };
}

/**
 * The map tile an instance tile copies (an instance is chunks of the map placed elsewhere): the tile itself outside
 * an instance, null on a rotated chunk.
 */
function templateTile(scene, x, y, z, turned = false) {
  const region = scene.region;
  if (!region?.instance) return turned ? { x, y, z, rotation: 0 } : { x, y, z };
  const chunk = unpackChunk(region.instance[z]?.[(x >> 3) - (region.regionX - 6)]?.[(y >> 3) - (region.regionY - 6)]);
  if (!chunk || (chunk.rotation !== 0 && !turned)) return null;
  const [dx, dy] = [[x & 7, y & 7], [7 - (y & 7), x & 7], [7 - (x & 7), 7 - (y & 7)], [y & 7, 7 - (x & 7)]][chunk.rotation];
  const tile = { x: chunk.chunkX * 8 + dx, y: chunk.chunkY * 8 + dy, z: chunk.plane };
  return turned ? { ...tile, rotation: chunk.rotation } : tile;
}

const { unpackChunk } = require("../client/mirror/Scene.PlayerSdk");

// The sailing panel's varbits a client reads about its own boat (sailing's SailingContent VARBIT): the sails, and its role aboard.
const SAILING_MOVE_MODE_VARBIT = 19175;
const SAILING_MOORED = 4;
const SAILING_ROLE_VARBIT = 19233;
const SAILING_ROLE_CAPTAIN = 10;

/** What sdk.client.read and sdk.client.queries delegate to: always the client's own view ("self"), for a script and for the agent MCP alike. */
function queriesOf(sdk) {
  if (!sdk.queryEngine) {
    const { ClientQueries } = require("./Queries.PlayerSdk");
    sdk.queryEngine = new ClientQueries(sdk.core, sdk.username, sdk.owner, { actor: "self" });
  }
  return sdk.queryEngine;
}

/** The server-side engine behind sdk.admin (the agent MCP only): reads and changes any player. */
function adminOf(sdk) {
  if (!sdk.adminEngine) {
    const { ClientQueries } = require("./Queries.PlayerSdk");
    sdk.adminEngine = new ClientQueries(sdk.core, sdk.username, sdk.owner, { actor: "any" });
  }
  return sdk.adminEngine;
}

// The client-visible reads (Reads.PlayerSdk.CLIENT_READS) are methods of sdk itself.
installClientReads(PlayerSDK.prototype, queriesOf);
require("./Groups.PlayerSdk").installGroups(PlayerSDK.prototype);

module.exports = {
  queriesOf, PlayerSDK, templateTile, ExecutionStopped, toRegex, isRegExp, pickByName, readDialogue, prayerNames, describe, cannotReach,
  DEFAULT_RADIUS, MAX_SCAN_RADIUS, DEFAULT_WAIT_TICKS,
};

// The helpers the topic files share with this class (they are the same bindings, not copies).
Object.defineProperty(module.exports, "shared", { value: { ACCOUNT_MODES, ANIMATION_TICKS, BANK_GROUP, CANT_REACH, CHATBOX_MODAL_UID, CHECKPOINTS_PER_TICK, DEFAULT_RADIUS, DEFAULT_WAIT_TICKS, ExecutionStopped, FINE_UNITS_PER_TILE, GIM_CLAN_TYPE, MAIN_MODAL_UID, MAX_SCAN_RADIUS, MAX_WAIT_TICKS, Messages, NO_ROUTE_MS, OPTIONS_GROUP, PlayerSDK, SAILING_MOORED, SAILING_MOVE_MODE_VARBIT, SAILING_ROLE_CAPTAIN, SAILING_ROLE_VARBIT, SESSION_MESSAGES, STILL_TICKS, SeaRoutes, TRADE_CONFIRM_GROUP, Travel, adminOf, cacheDefinitions, cannotReach, chunk, clientEquipment, clientInventory, clientWorld, combatSpellObject, describe, gameData, hasOption, installClientReads, isRegExp, noRoutes, pickByName, planRoute, prayerLit, prayerNames, queriesOf, readDialogue, remember, takeClient, takeMessages, templateTile, toRegex, track, travelFor, travels, unpackChunk, wireless }, enumerable: false });

// The methods of PlayerSDK, by group and topic (docs/player-sdk.md, "Where the code lives").
require("./Install.PlayerSdk").register("Sdk", PlayerSDK);
