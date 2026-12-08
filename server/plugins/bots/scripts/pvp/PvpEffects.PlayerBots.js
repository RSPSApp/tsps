"use strict";

// What a PvP bot does to the game, as client clicks. The PvP brain (brain/pvp, behaviours/nodes/pvp)
// decides the same way in either mode; only how a decision reaches the game differs:
//
//   direct (default)  the brain calls the game's handlers itself, as it always has.
//   sdk               each decision is the click a player's client would send (a prayer button,
//                     an inventory option, Attack on a player, a spell on a player, the run and
//                     auto-retaliate settings), run through the same handlers as a player's input.
//
// The brain reads the result in the same tick (drink, then look at the slot; pray, then check the
// prayer is on), so sdk clicks are acted on at once through core.dispatchClientMessagesNow rather
// than queued for the bot's next turn. They still meet every rule a click meets: an animation
// stall holds them, the trade lock drops them, an inventory click closes open interfaces.
//
// Choosing the mode: BOT_PVP_EFFECTS=sdk for every PvP bot, or the bot attribute "pvp:effects"
// ("sdk" or "direct") for one bot. Movement bookkeeping (clearing a follow, a queued step) has no
// client message and stays direct in both modes.

const path = require("path");

const ELVARG = path.join(__dirname, "../../../../src/main/typescript/elvarg");
const MODE_ATTRIBUTE = "pvp:effects";
const MODES = new Set(["direct", "sdk"]);

let core = null;
function lazyCore() {
  if (core) return core;
  const { CacheDefinitions } = require(path.join(ELVARG, "game/cache/CacheDefinitions"));
  const { PrayerHandler } = require(path.join(ELVARG, "game/content/PrayerHandler"));
  const { CombatSpells } = require(path.join(ELVARG, "game/content/combat/magic/CombatSpells"));
  const Network = require(path.join(ELVARG, "net/NetworkBuilder"));
  core = { CacheDefinitions, PrayerHandler, CombatSpells, dispatchClientMessagesNow: Network.dispatchClientMessagesNow };
  return core;
}
const Messages = () => require("../../../sdk/Messages.PlayerSdk");

/** Test seam: a stand-in for the game modules and the dispatcher. */
function setCore(next) {
  core = next;
}

function defaultMode() {
  const mode = String(process.env.BOT_PVP_EFFECTS ?? "direct").toLowerCase();
  return MODES.has(mode) ? mode : "direct";
}

function modeFor(player) {
  const own = player?.getAttribute?.(MODE_ATTRIBUTE);
  return MODES.has(own) ? own : defaultMode();
}

// Effect trace for the parity harness: every decision in either mode, in order.
let trace = null;
function startTrace() {
  trace = [];
  return trace;
}
function stopTrace() {
  const done = trace;
  trace = null;
  return done ?? [];
}
function record(player, effect, detail) {
  trace?.push({ player: player?.getUsername?.(), effect, ...detail });
}

/** The name the cache's spell list uses for a combat spell ("ICE_BARRAGE" → "Ice Barrage"). */
function spellName(spell) {
  for (const [key, value] of Object.entries(lazyCore().CombatSpells)) {
    const candidate = typeof value?.spellId === "function" ? value : value?.getSpell?.();
    if (candidate === spell) {
      return key.toLowerCase().split("_").map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
    }
  }
  throw new Error(`No name for combat spell ${spell?.spellId?.()}`);
}

function clickNow(player, messages) {
  const c = lazyCore();
  if (!c.dispatchClientMessagesNow(player, messages)) throw new Error(`${player.getUsername?.()} has no client input`);
}

/**
 * The client-click effector for one bot, or null when the bot acts directly (the brain then runs
 * its own calls, unchanged). Every method returns what the direct call it replaces returns.
 */
function sdkFor(player) {
  if (modeFor(player) !== "sdk") return null;
  const c = lazyCore();
  const M = Messages();
  return {
    prayerOn(prayerId) {
      record(player, "prayer-on", { prayerId });
      if (!c.PrayerHandler.isActivated(player, prayerId)) clickNow(player, [M.togglePrayer(c, player, prayerId)]);
    },
    prayerOff(prayerId) {
      record(player, "prayer-off", { prayerId });
      if (c.PrayerHandler.isActivated(player, prayerId)) clickNow(player, [M.togglePrayer(c, player, prayerId)]);
    },
    /** The item's first inventory option (Eat, Drink); true when the item in the slot changed. */
    itemAction(itemId, slot) {
      record(player, "item", { itemId, slot });
      const before = player.getInventory().getItems()[slot];
      const amount = before?.getAmount?.() ?? 0;
      if (before?.getId?.() !== itemId) return false;
      clickNow(player, [M.inventoryOption(player, slot, 1)]);
      const after = player.getInventory().getItems()[slot];
      return after?.getId?.() !== itemId || (after?.getAmount?.() ?? 0) < amount;
    },
    equip(itemId, slot) {
      record(player, "equip", { itemId, slot });
      const item = player.getInventory().getItems()[slot];
      if (item?.getId?.() !== itemId) return;
      const actions = c.CacheDefinitions.getItem(itemId)?.inventoryActions ?? [];
      const option = actions.find((label) => /^(wield|wear|equip|hold)$/i.test(label ?? "")) ?? "Wield";
      clickNow(player, [M.inventoryOption(player, slot, option)]);
    },
    attack(target) {
      record(player, "attack", { target: describeTarget(target) });
      if (target?.isPlayer?.()) clickNow(player, [M.playerOption(target.getIndex(), "attack")]);
      else if (target?.isNpc?.()) clickNow(player, [M.npcOption(c, player, target, "Attack")]);
    },
    castOn(target, spell) {
      record(player, "cast", { target: describeTarget(target), spellId: spell?.spellId?.() });
      const kind = target?.isPlayer?.() ? "player" : "npc";
      clickNow(player, [M.castSpell(c, player, spellName(spell), { kind, index: target.getIndex() })]);
    },
    setAutoRetaliate(on) {
      record(player, "auto-retaliate", { on });
      if (Boolean(player.autoRetaliateReturn?.()) !== on) clickNow(player, [M.setAutoRetaliate(on)]);
    },
    setRunning(on) {
      record(player, "run", { on });
      if (Boolean(player.isRunningReturn?.()) !== on) clickNow(player, [M.setRun(on)]);
    },
  };
}

function describeTarget(target) {
  if (!target) return null;
  return target.isPlayer?.() ? `player:${target.getUsername?.()}` : `npc:${target.getId?.()}`;
}

/**
 * Records a direct-mode effect in the trace. The brain calls this beside its own call so the
 * parity harness can line up both modes' decisions.
 */
function recordDirect(player, effect, detail = {}) {
  if (trace) record(player, effect, detail);
}

// The brain's effects. Each runs the bot's own direct call, exactly as before, or the click that
// replaces it, and returns what the direct call returns.

function prayerOn(player, prayerHandler, prayerId) {
  const fx = sdkFor(player);
  if (fx) return fx.prayerOn(prayerId);
  recordDirect(player, "prayer-on", { prayerId });
  return prayerHandler.activatePrayerPrayerId(player, prayerId);
}

function prayerOff(player, prayerHandler, prayerId) {
  const fx = sdkFor(player);
  if (fx) return fx.prayerOff(prayerId);
  recordDirect(player, "prayer-off", { prayerId });
  return prayerHandler.deactivatePrayer(player, prayerId);
}

function itemAction(player, listener, interfaceId, itemId, slot) {
  const fx = sdkFor(player);
  if (fx) return fx.itemAction(itemId, slot);
  recordDirect(player, "item", { itemId, slot });
  return listener.handleAction(player, interfaceId, itemId, slot, 1);
}

function equip(player, listener, itemId, slot, interfaceId) {
  const fx = sdkFor(player);
  if (fx) return fx.equip(itemId, slot);
  recordDirect(player, "equip", { itemId, slot });
  return listener.equip(player, itemId, slot, interfaceId);
}

function attack(player, target) {
  const fx = sdkFor(player);
  if (fx) return fx.attack(target);
  recordDirect(player, "attack", { target: describeTarget(target) });
  return player.getCombat().attack(target);
}

function castOn(player, target, spell) {
  const fx = sdkFor(player);
  if (fx) return fx.castOn(target, spell);
  recordDirect(player, "cast", { target: describeTarget(target), spellId: spell?.spellId?.() });
  return player.getCombat().castSpellOn(target, spell);
}

function setAutoRetaliate(player, on) {
  const fx = sdkFor(player);
  if (fx) return fx.setAutoRetaliate(on);
  recordDirect(player, "auto-retaliate", { on });
  return player.setAutoRetaliate(on);
}

function setRunning(player, on) {
  const fx = sdkFor(player);
  if (fx) return fx.setRunning(on);
  recordDirect(player, "run", { on });
  return player.setRunning(on);
}

module.exports = {
  prayerOn, prayerOff, itemAction, equip, attack, castOn, setAutoRetaliate, setRunning,
  MODE_ATTRIBUTE, modeFor, defaultMode, sdkFor, recordDirect, spellName, describeTarget,
  startTrace, stopTrace, setCore,
};
