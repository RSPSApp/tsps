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
// through the core dispatcher the same way. Movement is clicks too: a step is a walk click (which, as for any
// player, drops the fight, so the brain attacks again on its next decision), standing still is a click on
// the player's own tile, following is the Follow option.

const { server, data } = require("./Game.BotScripts");
const { handleOf } = require("../../../player-sdk/Handles.PlayerSdk");
const { combatSpellNameOf } = require("../../../player-sdk/Data.PlayerSdk");

// The SDK each pvp_fighter bot clicks through (its script's immediate SDK).
const boundSdks = new WeakMap();
// Keyed by handle: code outside the scripts may pass the game player itself.
function bindSdk(player, sdk) {
  boundSdks.set(handleOf(player), sdk);
}
function unbindSdk(player, sdk) {
  const key = handleOf(player);
  if (!sdk || boundSdks.get(key) === sdk) boundSdks.delete(key);
}
function boundSdk(player) {
  return boundSdks.get(handleOf(player)) ?? null;
}

/** The SDK the bot clicks through: its script's, else the server bot's own client (sdk.server.client). */
function sdkFor(player) {
  return boundSdks.get(handleOf(player)) ?? server().client(player);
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
  if (trace) trace.push({ player: player ? server().name(player) : undefined, effect, ...detail });
}

/** A combat spell's name ("Ice Barrage"); a name is kept. */
function spellName(spell) {
  if (typeof spell === "string") return spell;
  const name = combatSpellNameOf(spell);
  if (!name) throw new Error(`No name for combat spell ${spell?.spellId?.()}`);
  return name;
}

/** A spell's id, for the trace. */
function spellIdOf(spell) {
  if (spell == null) return null;
  return data().combatSpell(spellName(spell))?.id ?? null;
}

function describeTarget(target) {
  if (!target) return null;
  const S = server();
  return S.isPlayer(target) ? `player:${S.name(target)}` : `npc:${S.npcId(target)}`;
}

function prayerOn(player, prayerId) {
  record(player, "prayer-on", { prayerId });
  if (!server().prayerActive(player, prayerId)) sdkFor(player).sendTogglePrayer(prayerId);
}

function prayerOff(player, prayerId) {
  record(player, "prayer-off", { prayerId });
  if (server().prayerActive(player, prayerId)) sdkFor(player).sendTogglePrayer(prayerId);
}

/** The item's first inventory option (Eat, Drink); true when the item in the slot changed. */
function itemAction(player, itemId, slot) {
  record(player, "item", { itemId, slot });
  const S = server();
  const before = S.inventory(player)[slot];
  const amount = before?.amount ?? 0;
  if (before?.id !== itemId) return false;
  sdkFor(player).sendUseItem(slot, 1);
  const after = S.inventory(player)[slot];
  return after?.id !== itemId || (after?.amount ?? 0) < amount;
}

/** The item's Wield/Wear option. */
function equip(player, itemId, slot) {
  record(player, "equip", { itemId, slot });
  if (server().inventory(player)[slot]?.id !== itemId) return;
  const actions = data().item(itemId)?.actions ?? [];
  const option = actions.find((label) => /^(wield|wear|equip|hold)$/i.test(label ?? "")) ?? "Wield";
  sdkFor(player).sendUseItem(slot, option);
}

/** Attack on a player or an NPC. */
function attack(player, target) {
  record(player, "attack", { target: describeTarget(target) });
  if (!target) return;
  const S = server();
  if (S.isPlayer(target)) sdkFor(player).sendInteractPlayer(S.index(target), "attack");
  else sdkFor(player).sendInteractNpc(S.index(target), "Attack");
}

/** A combat spell cast on a player or an NPC. */
function castOn(player, target, spell) {
  record(player, "cast", { target: describeTarget(target), spellId: spellIdOf(spell) });
  const S = server();
  const index = S.index(target);
  if (S.isPlayer(target)) sdkFor(player).sendSpellOnPlayer(index, spellName(spell));
  else sdkFor(player).sendSpellOnNpc(index, spellName(spell));
}

/** A spell cast on nothing, by name (Vengeance, a teleport): its button in the spellbook. */
function castSelf(player, name) {
  record(player, "cast-self", { spell: name });
  sdkFor(player).sendSpellOnTarget(name, null);
}

function setAutoRetaliate(player, on) {
  record(player, "auto-retaliate", { on });
  if (server().autoRetaliate(player) !== on) sdkFor(player).sendSetAutoRetaliate(on);
}

function setRunning(player, on) {
  record(player, "run", { on });
  if (server().running(player) !== on) sdkFor(player).sendSetRun(on);
}

/** The spec bar; true when the special attack is now on. */
function specialAttack(player) {
  record(player, "special", {});
  sdkFor(player).sendSpecialAttack();
  return server().specialActive(player);
}

/** Autocast a combat spell, by name (null: autocast off), through the combat tab's autocast selector. */
function autocast(player, spell) {
  const name = spell == null ? null : spellName(spell);
  record(player, "autocast", { spellId: spellIdOf(name) });
  if (name && server().autocastSpell(player) === name) return;
  sdkFor(player).sendSetAutocast(name);
}

/** The farthest a player clicks to walk in one go. */
const WALK_CLICK_RANGE = 14;

/** Stands still: a click on the player's own tile (it also drops a follow and a fight, as it does for a player). */
function stand(player) {
  const at = server().location(player);
  record(player, "stand", {});
  sdkFor(player).sendWalk(at.x, at.y);
}

/** One walk click toward a tile on the player's floor (at most WALK_CLICK_RANGE tiles along the way); false on another floor. */
function walkToward(player, x, y, z) {
  const at = server().location(player);
  if (z !== undefined && z !== at.z) return false;
  const dx = x - at.x;
  const dy = y - at.y;
  const far = Math.max(Math.abs(dx), Math.abs(dy));
  const scale = far > WALK_CLICK_RANGE ? WALK_CLICK_RANGE / far : 1;
  record(player, "walk", { x, y });
  sdkFor(player).sendWalk(at.x + Math.round(dx * scale), at.y + Math.round(dy * scale));
  return true;
}

/** The Follow option on a player. */
function follow(player, target) {
  record(player, "follow", { target: describeTarget(target) });
  sdkFor(player).sendInteractPlayer(server().index(target), "follow");
}

module.exports = {
  stand, walkToward, follow,
  prayerOn, prayerOff, itemAction, equip, attack, castOn, castSelf, setAutoRetaliate, setRunning, specialAttack, autocast,
  bindSdk, unbindSdk, boundSdk, spellName, describeTarget, startTrace, stopTrace,
};
