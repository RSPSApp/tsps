"use strict";

// What a PvP bot does to the game: each decision of the PvP brain (scripts/pvp:
// the controller, nodes and policies) is the click a player's client sends (a prayer button, an inventory
// option, Attack on a player, a spell on a player, the spec bar, the autocast selector, the run and
// auto-retaliate settings), run through the same handlers as a player's input.
//
// A bot running the pvp_fighter script clicks through its script's SDK (bindSdk); its clicks queue
// for its turn, as a client's do. Any other bot the brain's support turn acts for (eating when hit, on any routine) clicks
// through the core dispatcher the same way. Movement is clicks too: a step is a walk click (which, as for any
// player, drops the fight, so the brain attacks again on its next decision), standing still is a click on
// the player's own tile, following is the Follow option.

const { server, data } = require("./Game.BotScripts");
const { handleOf } = require("../../../player-sdk/Handles.PlayerSdk");
const { combatSpellNameOf } = require("../../../player-sdk/Data.PlayerSdk");

// The SDK each pvp_fighter bot clicks through (its script's SDK).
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

/** The SDK the bot clicks through: its script's, else the server bot's own client (sdk.client). */
function sdkFor(player) {
  return boundSdks.get(handleOf(player)) ?? server().client.read.client(player);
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
  if (trace) trace.push({ player: player ? server().client.read.name(player) : undefined, effect, ...detail });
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
  return S.client.read.isPlayer(target) ? `player:${S.client.read.name(target)}` : `npc:${S.client.read.npcId(target)}`;
}

// The client mirror only sees a queued toggle after packet processing.
const pendingPrayers = new WeakMap();
function setPrayer(player, prayerId, active) {
  const visible = server().client.read.prayerActive(player, prayerId);
  const sdk = sdkFor(player);
  const tick = sdk.client.read.tick();
  let pending = pendingPrayers.get(sdk);
  if (pending?.tick !== tick) {
    pending = { tick, states: new Map() };
    pendingPrayers.set(sdk, pending);
  }
  if ((pending.states.get(prayerId) ?? !!visible) === active) return;
  sdk.client.write.togglePrayer(prayerId);
  pending.states.set(prayerId, active);
}

function prayerOn(player, prayerId) {
  record(player, "prayer-on", { prayerId });
  setPrayer(player, prayerId, true);
}

function prayerOff(player, prayerId) {
  record(player, "prayer-off", { prayerId });
  setPrayer(player, prayerId, false);
}

/**
 * The item's first inventory option (Eat, Drink); true when it was clicked (the item was in the slot). The click is acted on at
 * the bot's turn and its result shows in the next update, as a client sees it.
 */
function itemAction(player, itemId, slot) {
  record(player, "item", { itemId, slot });
  if (server().client.read.inventory(player)[slot]?.id !== itemId) return false;
  sdkFor(player).client.write.useItem(slot, 1);
  return true;
}

/** The item's Wield/Wear option; true when it was clicked (the item was in the slot). It is worn at the bot's turn. */
function equip(player, itemId, slot) {
  record(player, "equip", { itemId, slot });
  if (server().client.read.inventory(player)[slot]?.id !== itemId) return false;
  const actions = data().item(itemId)?.actions ?? [];
  const option = actions.find((label) => /^(wield|wear|equip|hold)$/i.test(label ?? "")) ?? "Wield";
  sdkFor(player).client.write.useItem(slot, option);
  return true;
}

/** Whether the NPC's menu, as the client draws it, offers Attack (a banker or a follower does not). */
function npcOffersAttack(player, npc) {
  const index = server().client.read.index(npc);
  const shown = sdkFor(player).client.read.getNearbyNpcs({ radius: 15 }).find((entry) => entry.index === index);
  return !!shown?.options?.some((option) => String(option).toLowerCase() === "attack");
}

/** Attack on a player or an NPC. */
function attack(player, target) {
  record(player, "attack", { target: describeTarget(target) });
  if (!target) return;
  const S = server();
  if (S.client.read.isPlayer(target)) sdkFor(player).client.write.interactPlayer(S.client.read.index(target), "attack");
  else sdkFor(player).client.write.interactNpc(S.client.read.index(target), "Attack");
}

/** A combat spell cast on a player or an NPC. */
function castOn(player, target, spell) {
  record(player, "cast", { target: describeTarget(target), spellId: spellIdOf(spell) });
  const S = server();
  const index = S.client.read.index(target);
  if (S.client.read.isPlayer(target)) sdkFor(player).client.write.spellOnPlayer(index, spellName(spell));
  else sdkFor(player).client.write.spellOnNpc(index, spellName(spell));
}

/** A spell cast on nothing, by name (Vengeance, a teleport): its button in the spellbook. */
function castSelf(player, name) {
  record(player, "cast-self", { spell: name });
  sdkFor(player).client.write.spellOnTarget(name, null);
}

function setAutoRetaliate(player, on) {
  record(player, "auto-retaliate", { on });
  if (server().client.read.autoRetaliate(player) !== on) sdkFor(player).client.write.setAutoRetaliate(on);
}

function setRunning(player, on) {
  record(player, "run", { on });
  if (server().client.read.running(player) !== on) sdkFor(player).client.write.setRun(on);
}

/** The spec bar; true once clicked (the bar shows it on from the next update, as a client sees it). */
function specialAttack(player) {
  record(player, "special", {});
  sdkFor(player).client.write.specialAttack();
  return true;
}

/** Autocast a combat spell, by name (null: autocast off), through the combat tab's autocast selector. */
function autocast(player, spell) {
  const name = spell == null ? null : spellName(spell);
  record(player, "autocast", { spellId: spellIdOf(name) });
  if (name && server().client.read.autocastSpell(player) === name) return;
  sdkFor(player).client.actions.setAutocast(name);
}

/** The farthest a player clicks to walk in one go. */
const WALK_CLICK_RANGE = 14;

/** Stands still: a click on the player's own tile (it also drops a follow and a fight, as it does for a player). */
function stand(player) {
  const at = server().client.read.location(player);
  record(player, "stand", {});
  sdkFor(player).client.write.walk(at.x, at.y);
}

/** One walk click toward a tile on the player's floor (at most WALK_CLICK_RANGE tiles along the way); false on another floor. */
function walkToward(player, x, y, z) {
  const at = server().client.read.location(player);
  if (z !== undefined && z !== at.z) return false;
  const dx = x - at.x;
  const dy = y - at.y;
  const far = Math.max(Math.abs(dx), Math.abs(dy));
  const scale = far > WALK_CLICK_RANGE ? WALK_CLICK_RANGE / far : 1;
  record(player, "walk", { x, y });
  sdkFor(player).client.write.walk(at.x + Math.round(dx * scale), at.y + Math.round(dy * scale));
  return true;
}

/** The Follow option on a player. */
function follow(player, target) {
  record(player, "follow", { target: describeTarget(target) });
  sdkFor(player).client.write.interactPlayer(server().client.read.index(target), "follow");
}

module.exports = {
  stand, walkToward, follow,
  npcOffersAttack, prayerOn, prayerOff, itemAction, equip, attack, castOn, castSelf, setAutoRetaliate, setRunning, specialAttack, autocast,
  bindSdk, unbindSdk, boundSdk, spellName, describeTarget, startTrace, stopTrace,
};
