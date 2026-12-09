"use strict";

// A minigame bot script. The minigame knows its game (teams, flags, fog, portals, whose turn it
// is); the bot knows how to play: each turn the script asks the game what to do now, through
// sdk.server.ask("<game>:bot-turn"), and does it the way a player's client would, with clicks:
//
//   wait                                    nothing this turn (the bot still eats, as every bot)
//   walk   { x, y, run? }                   a walk click towards the tile
//   travel { x, y, z, tolerance? }          a long walk (doors, stairs, transports on the way)
//   fight  { target, holdMs? }              the PvP engine fights that player: prayers, specs, food, gear
//   attack { target }                       one attack click on a player or an NPC
//   object { id, x, y, z, option? }         an object's option (number, or its name: "Climb-up")
//   npc    { target, option? }              an NPC's option
//   use    { item, on? }                    an item on a player, an NPC or an object { id, x, y, z }
//   item   { item, option? }                an inventory item's option: Eat, Wear, Wield, Drop...
//   wear   { item }                         Wield, Wear or Equip on an inventory item
//   equipment { slot }                      a worn item's first option (Remove)
//   retaliate { on }                        Auto Retaliate on or off (the combat tab's button)
//   gear                                    put its PvP kit back on (after a death), as a fresh bot gets it
//   leave                                   the script ends; the game is over for the bot
//
// The game answers in the payload: `order` (one) or `orders` (several, done in order this turn).
// Players and NPCs in an order are the game's own; the SDK hands them to the script as handles.
// With nobody answering (the minigame plugin is off), the bot waits.
//
// A minigame bot script is SDK-only like every bot script: it reads sdk.server and acts through
// client messages; the minigame plugin decides, and is the only part that knows the game's rules.

const { pvpTurn, pvpRuntime } = require("../pvp/PvpFight.ScriptBots");
const PvpEffects = require("../pvp/PvpEffects.ScriptBots");
const { setModePvp, createPvpBehaviorState } = require("../BotState.ScriptBots");
const { pickTierChoice, tierCombatLevel, TIER_BANDS, TIER_PROFILE_IDS, buildStyle } = require("../pvp/PvpTierLoadouts.ScriptBots");
const { assignPvpMetadata, buildRoamingPvpMetadata, getPvpProfile } = require("../pvp/PvpAssignment.ScriptBots");

const DEFAULT_HOLD_MS = 2 * 60 * 1000;
const WALK_RETRY_MS = 600;
const BEHAVIOR_MODE = Object.freeze({ ROAMING: "roaming", PVP: "pvp" });

function same(a, b) {
  return !!a && !!b && a.x === b.x && a.y === b.y && (a.z ?? 0) === (b.z ?? 0);
}

/** The inventory slot holding `item` (an id or a name), or -1. */
function slotOf(ctx, item) {
  const S = ctx.sdk.server;
  if (typeof item === "number") return S.inventorySlot(S.self(), item);
  const found = ctx.sdk.findInventoryItem(new RegExp(`^${String(item).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i"));
  return found ? found.slot : -1;
}

/** The PvP engine fights `target`: its state is pointed at it (as a bot that picked the fight). */
function fight(ctx, order, nowMs) {
  const S = ctx.sdk.server;
  const { player, state } = ctx.minigame;
  if (!order.target || !S.online(order.target)) return undefined;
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
  ctx.sdk.sendWalk(order.x, order.y, order.run !== false);
}

function travel(ctx, order) {
  const memo = ctx.minigame;
  const tile = { x: order.x, y: order.y, z: order.z ?? 0 };
  if (memo.travel && same(memo.travel.to, tile)) return;
  const trip = { to: tile, done: false };
  memo.travel = trip;
  Promise.resolve(ctx.bot.walkTo(tile.x, tile.y, order.tolerance ?? 2, { z: tile.z, run: true }))
    .catch(() => null)
    .finally(() => { if (memo.travel === trip) memo.travel = null; });
}

function useItem(ctx, order) {
  const S = ctx.sdk.server;
  const slot = slotOf(ctx, order.item);
  if (slot < 0) return;
  const on = order.on;
  if (!on) ctx.sdk.sendUseItem(slot, 1);
  else if (on.id != null && on.x != null) ctx.sdk.sendUseItemOnLoc(slot, on.x, on.y, on.id);
  else if (S.isPlayer(on)) ctx.sdk.sendUseItemOnPlayer(slot, S.index(on));
  else ctx.sdk.sendUseItemOnNpc(slot, S.index(on));
}

/** Carries out one order. Returns "stop" when the bot's game is over, "failed" if it cannot play. */
function perform(ctx, order, nowMs) {
  const S = ctx.sdk.server;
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
      if (!order.target) return undefined;
      if (S.isPlayer(order.target)) ctx.sdk.sendInteractPlayer(S.index(order.target), "Attack");
      else ctx.sdk.sendInteractNpc(S.index(order.target), order.option ?? "Attack");
      return undefined;
    case "object":
      ctx.sdk.sendInteractLoc(order.x, order.y, order.id, order.option ?? 1);
      return undefined;
    case "npc":
      if (order.target) ctx.sdk.sendInteractNpc(S.index(order.target), order.option ?? 1);
      return undefined;
    case "use":
      return useItem(ctx, order);
    case "item": {
      const slot = slotOf(ctx, order.item);
      if (slot >= 0) ctx.sdk.sendUseItem(slot, order.option ?? 1);
      return undefined;
    }
    case "wear":
      // The click goes out now; equipItem's wait for the result is not this turn's business.
      Promise.resolve(ctx.bot.equipItem(order.item)).catch(() => null);
      return undefined;
    case "retaliate":
      if (S.autoRetaliate(S.self()) !== (order.on !== false)) ctx.sdk.sendSetAutoRetaliate(order.on !== false);
      return undefined;
    case "gear":
      pvpRuntime().controller.ensureLoadout(ctx.minigame.player, ctx.minigame.state);
      return undefined;
    case "equipment":
      ctx.sdk.sendUseEquipmentItem(order.slot);
      return undefined;
    default:
      throw new Error(`Unknown minigame order '${order.do}'`);
  }
}

/**
 * A PvP kit of a tier for a minigame bot (Bounty Hunter's crater, Castle Wars' and Soul Wars'
 * teams): its profile, loadout and archetype go into its PvP state and the engine puts the kit on
 * at its first turn (and again after a death, on a `gear` order). `band` narrows the tier's levels;
 * `build` keeps a style (melee, range, hybrid), with the band's usual pick when it has none of it.
 * Returns the choice (`{ loadoutId, archetypeId, entry }`, `style`) or null.
 */
function assignTierKit(state, { tier, band = null, build = null, style = null, profileId = null, index = 0, excludeF2p = false, emptySlots = ["cape"] }) {
  if (!state?.pvp || !TIER_PROFILE_IDS[tier]) return null;
  const profile = profileId ?? TIER_PROFILE_IDS[tier];
  const levels = band ?? TIER_BANDS[tier];
  let choice = pickTierChoice(tier, { index, build, style, band: levels, profileId: profile, excludeF2p });
  const level = choice && tierCombatLevel(choice.entry, getPvpProfile(profile));
  if (build && !(level >= levels.min && level <= levels.max)) {
    choice = pickTierChoice(tier, { index, style, band: levels, profileId: profile, excludeF2p });
  }
  if (!choice) return null;
  const metadata = {
    ...buildRoamingPvpMetadata({ config: { pvp: {
      profileWeights: [{ value: profile, weight: 1 }],
      loadoutWeights: [{ value: choice.loadoutId, weight: 1 }],
    } }, excludeF2p }),
    combatLevelRange: levels,
    generatedArchetypeId: choice.archetypeId,
  };
  assignPvpMetadata(state, { metadata });
  state.pvp.loadoutPending = true;
  // A minigame's bot wears no cape (and no hat where the game hands out its own): its team shows.
  state.pvp.emptySlots = [...emptySlots];
  return { ...choice, style: buildStyle(choice.entry) };
}

/**
 * A PvP kit pinned to one loadout and archetype (Castle Wars' archers and mages keep their post's
 * style): like assignTierKit, with the choice made by the game. `tier` names the profile and the
 * level band when it has one.
 */
function assignForcedKit(state, { loadoutId, archetypeId, tier = null, excludeF2p = false, emptySlots = ["cape"] }) {
  if (!state?.pvp) return null;
  const profile = tier ? TIER_PROFILE_IDS[tier] ?? null : null;
  const metadata = {
    ...buildRoamingPvpMetadata({ config: { pvp: {
      loadoutWeights: [{ value: loadoutId, weight: 1 }],
      profileWeights: profile ? [{ value: profile, weight: 1 }] : undefined,
    } }, excludeF2p }),
    ...(tier ? { combatLevelRange: TIER_BANDS[tier] } : {}),
    generatedArchetypeId: archetypeId,
  };
  assignPvpMetadata(state, { metadata });
  state.pvp.loadoutPending = true;
  state.pvp.emptySlots = [...emptySlots];
  return { loadoutId, archetypeId };
}

/**
 * A minigame's bot script. `game` names the minigame's events ("castlewars" asks
 * "castlewars:bot-turn"); `params` are the script's own (a team, a role, a tier), passed to the
 * game with every question. `prepare` and `enter` are the host's hooks (a kit before the first turn).
 */
function defineMinigameScript({ id, name, description, game, params = {}, prepare, enter, setup }) {
  return {
    id, name, description, params, setup, prepare, enter,
    group: "minigames",
    style: "tick",
    pvpEngine: true,
    minigame: game,
    // The game decides what counts as playing (waiting for a game to start is): never a stall.
    progress: () => true,
    onStart(ctx) {
      const S = ctx.sdk.server;
      const player = S.self();
      const state = pvpRuntime().statesByName.get(S.name(player));
      if (!state) throw new Error(`${S.name(player)} is not a ScriptBots bot`);
      // A minigame picks its bots' fights: the engine fights the target it is given, and never
      // seeks one of its own (it would head for the Wilderness).
      if (state.pvp) state.pvp.nextActionAt = Number.MAX_SAFE_INTEGER;
      PvpEffects.bindSdk(player, ctx.sdk);
      ctx.minigame = { player, state, walkingTo: null, walkAgainAt: 0, travel: null };
    },
    tick(ctx) {
      const S = ctx.sdk.server;
      const nowMs = ctx.nowMs ?? Date.now();
      const asked = S.ask(`${game}:bot-turn`, { bot: ctx.minigame.player, nowMs, params: ctx.params, order: null, orders: null });
      const orders = asked.orders ?? [asked.order ?? { do: "wait" }];
      for (const order of orders) {
        const result = perform(ctx, order ?? { do: "wait" }, nowMs);
        if (result === "stop") return "stop";
        if (result === "failed") throw new Error(`${id}: the bot cannot fight (no PvP state)`);
      }
      return undefined;
    },
    onStop(ctx) {
      if (ctx?.minigame) PvpEffects.unbindSdk(ctx.minigame.player, ctx.sdk);
    },
  };
}

module.exports = { defineMinigameScript, assignTierKit, assignForcedKit, perform, BEHAVIOR_MODE };
