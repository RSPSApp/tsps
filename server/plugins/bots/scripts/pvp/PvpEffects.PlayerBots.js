"use strict";

// What a PvP bot does to the game: each decision of the PvP brain (scripts/pvp:
// the controller, nodes and policies) is the click a player's client sends (a prayer button, an inventory
// option, Attack on a player, a spell on a player, the spec bar, the autocast selector, the run and
// auto-retaliate settings), run through the same handlers as a player's input.
//
// The brain reads the result in the same tick (drink, then look at the slot; pray, then check the
// prayer is on), so the clicks act at once rather than wait for the bot's next turn. They still
// meet every rule a click meets: an animation stall holds them, the trade lock drops them, an
// inventory click closes open interfaces.
//
// A bot running the pvp_fighter script clicks through its script's SDK (bindSdk, an immediate
// SDK). Any other bot the brain's support turn acts for (eating when hit, on any routine) clicks
// through the core dispatcher the same way. Movement (combat steps, clearing a follow) is not here:
// it stays on the bots' navigation, as a walk click resets the player's combat and the bots step
// in a fight without dropping their target.

const path = require("path");

const ELVARG = path.join(__dirname, "../../../../src/main/typescript/elvarg");

let core = null;
function lazyCore() {
  if (core) return core;
  const { CacheDefinitions } = require(path.join(ELVARG, "game/cache/CacheDefinitions"));
  const { Autocasting } = require(path.join(ELVARG, "game/content/combat/magic/Autocasting"));
  const { PrayerHandler } = require(path.join(ELVARG, "game/content/PrayerHandler"));
  const { CombatSpells } = require(path.join(ELVARG, "game/content/combat/magic/CombatSpells"));
  const Network = require(path.join(ELVARG, "net/NetworkBuilder"));
  core = { CacheDefinitions, Autocasting, PrayerHandler, CombatSpells, dispatchClientMessagesNow: Network.dispatchClientMessagesNow };
  return core;
}
const Messages = () => require("../../../sdk/Messages.PlayerSdk");

/** Test seam: a stand-in for the game modules and the dispatcher. */
function setCore(next) {
  core = next;
}

// The SDK each pvp_fighter bot clicks through (its script's immediate SDK).
const boundSdks = new WeakMap();
function bindSdk(player, sdk) {
  boundSdks.set(player, sdk);
}
function unbindSdk(player, sdk) {
  if (!sdk || boundSdks.get(player) === sdk) boundSdks.delete(player);
}
function boundSdk(player) {
  return boundSdks.get(player) ?? null;
}

// Effect trace for the parity harness: every decision, in order.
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

/** The name the cache's spell list uses for a combat spell ("ICE_BARRAGE" → "Ice Barrage"); a name is kept. */
function spellName(spell) {
  if (typeof spell === "string") return spell;
  for (const [key, value] of Object.entries(lazyCore().CombatSpells)) {
    const candidate = typeof value?.spellId === "function" ? value : value?.getSpell?.();
    if (candidate === spell) {
      return key.toLowerCase().split("_").map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
    }
  }
  throw new Error(`No name for combat spell ${spell?.spellId?.()}`);
}

/** A spell's id, for the trace: a combat spell, or a spell by its name. */
function spellIdOf(spell) {
  if (spell == null) return null;
  if (typeof spell !== "string") return spell?.spellId?.();
  return spellIdByName(spell);
}
function spellIdByName(name) {
  const key = name.toUpperCase().replace(/[^A-Z0-9]+/g, "_");
  const value = lazyCore().CombatSpells[key];
  const spell = typeof value?.spellId === "function" ? value : value?.getSpell?.();
  return spell?.spellId?.() ?? null;
}

function describeTarget(target) {
  if (!target) return null;
  return target.isPlayer?.() ? `player:${target.getUsername?.()}` : `npc:${target.getId?.()}`;
}

function clickNow(player, messages) {
  const sdk = boundSdks.get(player);
  if (sdk) {
    for (const message of messages) sdk.sendNow(message);
    return;
  }
  if (!lazyCore().dispatchClientMessagesNow(player, messages)) throw new Error(`${player.getUsername?.()} has no client input`);
}

function prayerOn(player, prayerId) {
  record(player, "prayer-on", { prayerId });
  const c = lazyCore();
  if (!c.PrayerHandler.isActivated(player, prayerId)) clickNow(player, [Messages().togglePrayer(c, player, prayerId)]);
}

function prayerOff(player, prayerId) {
  record(player, "prayer-off", { prayerId });
  const c = lazyCore();
  if (c.PrayerHandler.isActivated(player, prayerId)) clickNow(player, [Messages().togglePrayer(c, player, prayerId)]);
}

/** The item's first inventory option (Eat, Drink); true when the item in the slot changed. */
function itemAction(player, itemId, slot) {
  record(player, "item", { itemId, slot });
  const before = player.getInventory().getItems()[slot];
  const amount = before?.getAmount?.() ?? 0;
  if (before?.getId?.() !== itemId) return false;
  clickNow(player, [Messages().inventoryOption(player, slot, 1)]);
  const after = player.getInventory().getItems()[slot];
  return after?.getId?.() !== itemId || (after?.getAmount?.() ?? 0) < amount;
}

/** The item's Wield/Wear option. */
function equip(player, itemId, slot) {
  record(player, "equip", { itemId, slot });
  const item = player.getInventory().getItems()[slot];
  if (item?.getId?.() !== itemId) return;
  const actions = lazyCore().CacheDefinitions.getItem(itemId)?.inventoryActions ?? [];
  const option = actions.find((label) => /^(wield|wear|equip|hold)$/i.test(label ?? "")) ?? "Wield";
  clickNow(player, [Messages().inventoryOption(player, slot, option)]);
}

/** Attack on a player or an NPC. */
function attack(player, target) {
  record(player, "attack", { target: describeTarget(target) });
  if (target?.isPlayer?.()) clickNow(player, [Messages().playerOption(target.getIndex(), "attack")]);
  else if (target?.isNpc?.()) clickNow(player, [Messages().npcOption(lazyCore(), player, target, "Attack")]);
}

/** A combat spell cast on a player or an NPC. */
function castOn(player, target, spell) {
  record(player, "cast", { target: describeTarget(target), spellId: spellIdOf(spell) });
  const kind = target?.isPlayer?.() ? "player" : "npc";
  clickNow(player, [Messages().castSpell(lazyCore(), player, spellName(spell), { kind, index: target.getIndex() })]);
}

/** A spell cast on nothing, by name (Vengeance, a teleport): its button in the spellbook. */
function castSelf(player, name) {
  record(player, "cast-self", { spell: name });
  clickNow(player, [Messages().castSpell(lazyCore(), player, name, null)]);
}

function setAutoRetaliate(player, on) {
  record(player, "auto-retaliate", { on });
  if (Boolean(player.autoRetaliateReturn?.()) !== on) clickNow(player, [Messages().setAutoRetaliate(on)]);
}

function setRunning(player, on) {
  record(player, "run", { on });
  if (Boolean(player.isRunningReturn?.()) !== on) clickNow(player, [Messages().setRun(on)]);
}

/** The spec bar; true when the special attack is now on. */
function specialAttack(player) {
  record(player, "special", {});
  clickNow(player, [Messages().specialAttack()]);
  return player.isSpecialActivated?.() === true;
}

/** Autocast a spell (null: autocast off), through the combat tab's autocast selector. */
function autocast(player, spell) {
  const object = typeof spell === "string" ? require("../../../sdk/Data.PlayerSdk").combatSpellObject(spell) : spell;
  record(player, "autocast", { spellId: object?.spellId?.() ?? null });
  if (object && player.getCombat().getAutocastSpell?.() === object) return;
  clickNow(player, object ? Messages().autocast(lazyCore(), object) : [Messages().autocastOff()]);
}

module.exports = {
  prayerOn, prayerOff, itemAction, equip, attack, castOn, castSelf, setAutoRetaliate, setRunning, specialAttack, autocast,
  bindSdk, unbindSdk, boundSdk, spellName, describeTarget, startTrace, stopTrace, setCore,
};
