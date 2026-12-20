"use strict";

// The minigame bot scripts' shared part. Each minigame's script plays its game the way a player
// does: it reads what its client shows through the SDK (where it stands, who is near and on which
// side, the game's overlay text and varbits, the locs and NPCs about) and clicks. Nothing in the
// minigame knows about bots: the minigame runs its rules for everyone, and the script decides.
//
// A script's `play(ctx, nowMs)` returns its clicks for this turn as orders, done in order:
//
//   wait                                    nothing this turn (the bot still eats, as every bot)
//   walk   { x, y, run? }                   a walk click towards the tile
//   travel { x, y, z, tolerance? }          a long walk (doors, stairs, transports on the way)
//   fight  { target, holdMs? }              the PvP engine fights that player: prayers, specs, food, gear
//   attack { target } or { npc: index }     one attack click on a player (a handle) or an NPC (its index)
//   object { id, x, y, z, option? }         an object's option (number, or its name: "Climb-up")
//   npc    { target or index, option? }     an NPC's option
//   use    { item, on? }                    an item on a player, an NPC or an object { id, x, y, z }
//   item   { item, option? }                an inventory item's option: Eat, Wear, Wield, Drop...
//   wear   { item }                         Wield, Wear or Equip on an inventory item
//   equipment { slot }                      a worn item's first option (Remove)
//   retaliate { on }                        Auto Retaliate on or off (the combat tab's button)
//   take   { x, y, id }                     Take a ground item
//   gear                                    put its PvP kit back on (after a death), as a fresh bot gets it
//   leave                                   the script ends; the game is over for the bot
//
// or "stop" (the script ends), or nothing (wait). Players and NPCs in an order are SDK handles.
// A script may also give the PvP engine its own say: `defensive(ctx, request)` (no teleport out of
// an arena), `adjustKit({ data, home }, kit)` (the crater's gear). When bots log in for a game is never the
// script's business: that is a plan's trigger (its JSON in plans).

const { pvpTurn, pvpRuntime } = require("../pvp/PvpFight.BotScripts");
const Briefing = require("../Briefing.BotScripts");
const { pvpStateFor, releasePvpState } = require("../pvp/PvpRuntime.BotScripts");
const PvpEffects = require("../pvp/PvpEffects.BotScripts");
const { setModePvp, createPvpBehaviorState } = require("../BotState.BotScripts");
const { pickTierKit, TIER_BANDS, TIER_PROFILE_IDS } = require("../pvp/PvpTierLoadouts.BotScripts");
const { getKit, kitCombatLevel } = require("../pvp/PvpKits.BotScripts");
const { assignPvpMetadata, buildPvpMetadata, getPvpProfile } = require("../pvp/PvpAssignment.BotScripts");

const DEFAULT_HOLD_MS = 2 * 60 * 1000;
const WALK_RETRY_MS = 600;
const BEHAVIOR_MODE = Object.freeze({ ROAMING: "roaming", PVP: "pvp" });

function same(a, b) {
  return !!a && !!b && a.x === b.x && a.y === b.y && (a.z ?? 0) === (b.z ?? 0);
}

/** The inventory slot holding `item` (an id or a name), or -1. */
function slotOf(ctx, item) {
  const S = ctx.sdk;
  if (typeof item === "number") return S.client.read.inventorySlot(S.client.read.self(), item);
  const found = ctx.sdk.client.read.findInventoryItem(new RegExp(`^${String(item).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i"));
  return found ? found.slot : -1;
}

/** The PvP engine fights `target`: its state is pointed at it (as a bot that picked the fight). */
function fight(ctx, order, nowMs) {
  const S = ctx.sdk;
  const { player, state } = ctx.minigame;
  if (!order.target || !S.client.read.online(order.target)) return undefined;
  if (!state.pvp) state.pvp = createPvpBehaviorState();
  if (state.pvp.targetPlayer !== order.target || state.mode !== BEHAVIOR_MODE.PVP) {
    setModePvp(player, state, order.target, nowMs, order.holdMs ?? DEFAULT_HOLD_MS, BEHAVIOR_MODE, { allowInCombatTransition: true });
  }
  const result = pvpTurn({ player, state, controller: pvpRuntime().controller, nowMs, exitWhenIdle: true });
  return result === "failed" ? "failed" : undefined;
}

function walk(ctx, order, nowMs) {
  const memo = ctx.minigame;
  const tile = { x: order.x, y: order.y, z: order.z };
  // A click a turn would restart the walk each tick: once, then again only if it stalls.
  if (same(memo.walkingTo, tile) && nowMs < memo.walkAgainAt) return;
  memo.walkingTo = tile;
  memo.walkAgainAt = nowMs + (order.retryMs ?? WALK_RETRY_MS);
  ctx.sdk.client.write.walk(order.x, order.y, order.run !== false);
}

function travel(ctx, order) {
  const memo = ctx.minigame;
  const tile = { x: order.x, y: order.y, z: order.z ?? 0 };
  if (memo.travel && same(memo.travel.to, tile)) return;
  const trip = { to: tile, done: false };
  memo.travel = trip;
  Promise.resolve(ctx.sdk.client.actions.walkTo(tile.x, tile.y, order.tolerance ?? 2, { z: tile.z, run: true }))
    .catch(() => null)
    .finally(() => { if (memo.travel === trip) memo.travel = null; });
}

function useItem(ctx, order) {
  const S = ctx.sdk;
  const slot = slotOf(ctx, order.item);
  if (slot < 0) return;
  const on = order.on;
  if (!on) ctx.sdk.client.write.useItem(slot, 1);
  else if (on.id != null && on.x != null) ctx.sdk.client.write.useItemOnLoc(slot, on.x, on.y, on.id);
  else if (S.client.read.isPlayer(on)) ctx.sdk.client.write.useItemOnPlayer(slot, S.client.read.index(on));
  else ctx.sdk.client.write.useItemOnNpc(slot, S.client.read.index(on));
}

/** Carries out one order. Returns "stop" when the bot's game is over, "failed" if it cannot play. */
function perform(ctx, order, nowMs) {
  const S = ctx.sdk;
  if (order.do !== "travel") ctx.minigame.travel = null;
  if (order.do !== "walk") ctx.minigame.walkingTo = null;
  switch (order.do) {
    case "wait":
    case undefined:
      return undefined;
    case "leave":
      return "stop";
    case "walk":
      return walk(ctx, order, nowMs);
    case "travel":
      return travel(ctx, order);
    case "fight":
      return fight(ctx, order, nowMs);
    case "attack":
      // An NPC the client shows is clicked by its index (sdk.getNearbyNpcs).
      if (order.npc != null) ctx.sdk.client.write.interactNpc(order.npc, order.option ?? "Attack");
      if (!order.target) return undefined;
      if (S.client.read.isPlayer(order.target)) ctx.sdk.client.write.interactPlayer(S.client.read.index(order.target), "Attack");
      else ctx.sdk.client.write.interactNpc(S.client.read.index(order.target), order.option ?? "Attack");
      return undefined;
    case "object":
      ctx.sdk.client.write.interactLoc(order.x, order.y, order.id, order.option ?? 1);
      return undefined;
    case "npc":
      if (order.index != null) ctx.sdk.client.write.interactNpc(order.index, order.option ?? 1);
      else if (order.target) ctx.sdk.client.write.interactNpc(S.client.read.index(order.target), order.option ?? 1);
      return undefined;
    case "use":
      return useItem(ctx, order);
    case "item": {
      const slot = slotOf(ctx, order.item);
      if (slot >= 0) ctx.sdk.client.write.useItem(slot, order.option ?? 1);
      return undefined;
    }
    case "wear":
      // The click goes out now; equipItem's wait for the result is not this turn's business.
      Promise.resolve(ctx.sdk.client.actions.equipItem(order.item)).catch(() => null);
      return undefined;
    case "retaliate":
      if (S.client.read.autoRetaliate(S.client.read.self()) !== (order.on !== false)) ctx.sdk.client.write.setAutoRetaliate(order.on !== false);
      return undefined;
    case "gear":
      pvpRuntime().controller.ensureLoadout(ctx.minigame.player, ctx.minigame.state);
      return undefined;
    case "equipment":
      ctx.sdk.client.write.useEquipmentItem(order.slot);
      return undefined;
    case "take":
      ctx.sdk.client.write.pickup(order.x, order.y, order.id);
      return undefined;
    default:
      throw new Error(`Unknown minigame order '${order.do}'`);
  }
}

/**
 * A PvP kit of a tier for a minigame bot (Bounty Hunter's crater, Castle Wars' and Soul Wars'
 * teams): its profile and kit go into its PvP state and the engine puts the kit on at its first
 * turn (and again after a death, on a `gear` order). `band` narrows the tier's levels. `style`
 * (melee, range, hybrid) keeps a style, at the nearest levels when the band has none of it;
 * `build` prefers a style but keeps the band. Returns the kit or null.
 */
function assignTierKit(state, { tier, band = null, build = null, style = null, profileId = null, index = 0, excludeF2p = false, emptySlots = ["cape"] }) {
  if (!state?.pvp || !TIER_PROFILE_IDS[tier]) return null;
  const profile = profileId ?? TIER_PROFILE_IDS[tier];
  const levels = band ?? TIER_BANDS[tier];
  let kit = pickTierKit(tier, { index, style: build ?? style, band: levels, profileId: profile, excludeF2p });
  const level = kit && kitCombatLevel(kit, getPvpProfile(profile));
  if (build && !(level >= levels.min && level <= levels.max)) {
    kit = pickTierKit(tier, { index, style, band: levels, profileId: profile, excludeF2p });
  }
  if (!kit) return null;
  return assignForcedKit(state, { kitId: kit.id, profileId: profile, band: levels, emptySlots });
}

/**
 * A PvP kit chosen by the game (Castle Wars' archers and mages keep their post's style): like
 * assignTierKit, with the kit named. `tier` names the profile and the level band when it has one.
 */
function assignForcedKit(state, { kitId, tier = null, profileId = null, band = null, emptySlots = ["cape"] }) {
  if (!state?.pvp) return null;
  const metadata = buildPvpMetadata({
    kitId, profileId: profileId ?? (tier ? TIER_PROFILE_IDS[tier] ?? null : null), band: band ?? (tier ? TIER_BANDS[tier] : null),
  });
  assignPvpMetadata(state, { metadata });
  state.pvp.loadoutPending = true;
  // A minigame's bot wears no cape (and no hat where the game hands out its own): its team shows.
  state.pvp.emptySlots = [...emptySlots];
  return getKit(kitId);
}

/**
 * A minigame's bot script. `play(ctx, nowMs)` is the game's own decision (see the top of this file);
 * `params` its parameters (a team, a role, a tier); `prepare` and `enter` the host's hooks (a kit
 * before the first turn); `defensive`, `adjustKit` the PvP engine's;
 * `activity` the game's id in the world's bot settings (Bots:allowedActivities).
 */
function defineMinigameScript({ id, name, description, params = {}, prepare, enter, play, defensive, adjustKit, activity, onStart: start }) {
  const hook = (ctx) => {
    const pvp = ctx.minigame.state.pvp;
    if (!pvp) return;
    if (defensive) pvp.defensive = (request) => defensive(ctx, request);
  };
  return {
    id, name, description, params: { ...params, briefing: Briefing.PARAM }, prepare, enter, adjustKit,
    // The plan keeps its briefing (who is a bot, which instance) current while it plays.
    liveParams: true,
    activity: activity ?? id,
    style: "tick",
    pvpEngine: true,
    // A game has its waits (a waiting area, a countdown): never a stall.
    progress: () => true,
    onStart(ctx) {
      Briefing.keep(ctx);
      const S = ctx.sdk;
      const player = S.client.read.self();
      // A bot the host logged in has its PvP state; any other player (yours) gets one for the run.
      const { state, adopted } = pvpStateFor(S, player);
      if (adopted) state.pvp.nextActionAt = Number.MAX_SAFE_INTEGER;
      // A minigame bot picks its own fights: the engine fights the target it is given, and never
      // seeks one of its own (it would head for the Wilderness).
      if (state.pvp) state.pvp.nextActionAt = Number.MAX_SAFE_INTEGER;
      PvpEffects.bindSdk(player, ctx.sdk);
      ctx.minigame = { player, state, adopted, walkingTo: null, walkAgainAt: 0, travel: null, memo: {} };
      hook(ctx);
      start?.(ctx);
    },
    tick(ctx) {
      const nowMs = ctx.nowMs ?? Date.now();
      // Its own upkeep first (eating when hit, boosts): the turn goes to that when it acts.
      const { player, state } = ctx.minigame;
      // Its kit (and the levels that go with it) on before anything else: in the lobby, as a player
      // gears up before a game, not first at its first fight.
      if (state?.pvp?.loadoutPending && pvpRuntime().controller.ensureLoadout(player, state)) return undefined;
      if (pvpRuntime().controller.tickSupport({ player, state, nowMs })?.skip === true) return undefined;
      hook(ctx);
      const answer = play(ctx, nowMs);
      if (answer === "stop") return "stop";
      const orders = Array.isArray(answer) ? answer : [answer ?? { do: "wait" }];
      for (const order of orders) {
        const result = perform(ctx, order ?? { do: "wait" }, nowMs);
        if (result === "stop") return "stop";
        if (result === "failed") throw new Error(`${id}: the bot cannot fight (no PvP state)`);
      }
      return undefined;
    },
    onStop(ctx) {
      if (ctx?.minigame) PvpEffects.unbindSdk(ctx.minigame.player, ctx.sdk);
      if (ctx?.minigame?.adopted) releasePvpState(ctx.sdk.client.read.name(ctx.minigame.player), ctx.minigame.state);
    },
  };
}

// ---- What a client sees, as the minigame scripts read it ---------------------------------

function tileDistance(a, b) {
  if (!a || !b) return Infinity;
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}

/** A player or NPC that is there and standing (not dead, not dying). */
function alive(S, handle) {
  if (!handle) return false;
  if (S.client.read.isPlayer(handle)) return S.client.read.online(handle) && S.client.read.healthRatio(handle) > 0 && !S.client.read.dying(handle);
  return S.client.read.healthRatio(handle) > 0;
}

/** Who the bot is fighting now: its target, else whoever is attacking it. */
function fightingWith(S, self) {
  return [S.client.read.target(self), S.client.read.attacker(self)].find((mob) => alive(S, mob)) ?? null;
}

/** Single combat: someone fighting another is not up for grabs. */
function engagedElsewhere(S, other, self) {
  return [S.client.read.target(other), S.client.read.attacker(other)].some((mob) => mob && mob !== self && alive(S, mob));
}

/** The cape a player wears (0 for none): what team a client tells by, in the minigames that dress teams in capes. */
function capeOf(S, handle) {
  return S.client.read.equipment(handle)[1]?.id ?? 0;
}

/** A player of the other team: both wear a team cape and the capes differ. */
function otherTeam(S, self, other) {
  const mine = capeOf(S, self);
  const theirs = capeOf(S, other);
  return mine > 0 && theirs > 0 && mine !== theirs;
}

/** The players the bot's client shows, in its instance, standing. */
function playersAround(S, self) {
  // The world already limits nearbyPlayers to the same instance.
  return S.client.read.nearbyPlayers(self).filter((other) => other !== self && alive(S, other));
}

/** A walk order `step` tiles at most from `from` towards `to`. */
function stepToward(from, to, step, run = true) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const scale = Math.min(1, step / Math.max(Math.abs(dx), Math.abs(dy), 1));
  return { do: "walk", x: from.x + Math.round(dx * scale), y: from.y + Math.round(dy * scale), run };
}

function inBox(tile, [x0, y0, x1, y1], z) {
  return !!tile && tile.x >= x0 && tile.x <= x1 && tile.y >= y0 && tile.y <= y1 && (z == null || (tile.z ?? 0) === z);
}

const randomInt = (min, max) => min + Math.floor(Math.random() * (max - min + 1));

/**
 * The open dialogue, answered as a player would: the first option matching one of `wanted`
 * (patterns, in order of preference), else "Click here to continue". Returns true when a dialogue was open.
 */
function answerDialog(sdk, wanted = []) {
  const dialog = sdk.client.read.getDialog();
  if (!dialog) return false;
  const options = dialog.options ?? [];
  if (options.length) {
    for (const pattern of wanted) {
      const index = options.findIndex((option) => (pattern instanceof RegExp ? pattern.test(option) : option === pattern));
      if (index >= 0) {
        sdk.client.write.clickDialog(index);
        return true;
      }
    }
    sdk.client.write.clickDialog(options.length - 1);
    return true;
  }
  sdk.client.write.continueDialog();
  return true;
}

/** The worn-slot items in the inventory with nothing worn in their slot (what a player puts on as found). */
function findsToWear(sdk, { skipSlots = ["weapon", "shield", "ammunition"] } = {}) {
  const slots = sdk.data.slots;
  const skip = new Set(skipSlots.map((name) => slots[name]));
  const worn = sdk.client.read.equipment(sdk.client.read.self());
  const taken = new Set();
  const wanted = [];
  for (const item of sdk.client.read.getInventory()) {
    const slot = sdk.data.item(item.id)?.equipSlot ?? -1;
    if (slot < 0 || skip.has(slot) || taken.has(slot) || worn[slot]) continue;
    taken.add(slot);
    wanted.push(item.id);
  }
  return wanted;
}

module.exports = {
  defineMinigameScript, assignTierKit, assignForcedKit, perform, BEHAVIOR_MODE,
  tileDistance, alive, capeOf, otherTeam, fightingWith, engagedElsewhere, playersAround, stepToward, inBox, randomInt, answerDialog, findsToWear,
};
