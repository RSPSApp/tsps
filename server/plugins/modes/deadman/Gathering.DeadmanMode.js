"use strict";

/**
 * Accumulation (3x what Mining, Woodcutting and Fishing gather, with the extra resources' XP) and
 * Stockpiling (what they gather is noted into the inventory, the 5 August 2026 change) from the
 * skills' `storage:gather`, as the leagues' Endless Harvest hears it. Farming's harvests (`farming:pick`: x3 with
 * the XP, noted) and chinchompa catches (`hunter:rewards`: x3 with the XP) follow the same charms (Wiki: Accumulation
 * charm, Stockpiling charm). Planks are in Planks.DeadmanMode.js; Runecraft, clues and the minigames are elsewhere or not built.
 */
const Common = require("./Common.DeadmanMode");

const { ACCUMULATION, STOCKPILING } = Common.CHARM;
const MULTIPLIER = 3;
const SKILLS = ["MINING", "WOODCUTTING", "FISHING"];

let core;

function gathered(skill) {
  return SKILLS.some((name) => core.Skill[name] === skill);
}

function noteOf(itemId) {
  const note = core.ItemDefinition.forId(itemId)?.getNoteId?.();
  return Number.isInteger(note) && note > 0 ? note : itemId;
}

/** What is left of the yield after any open container, plus Accumulation's extra, placed by what fits. */
function gather(request) {
  const { player, itemId, amount, skill, xp } = request;
  if (!(amount > 0) || request.consumed || !gathered(skill) || !Common.participant(player)) return;
  const multiply = Common.holds(player, ACCUMULATION);
  const note = Common.holds(player, STOCKPILING);
  if (!multiply && !note) return;
  const left = Math.max(0, amount - (request.stored ?? 0));
  const extra = multiply ? amount * (MULTIPLIER - 1) : 0;
  const noted = note ? noteOf(itemId) : itemId;
  const inventory = player.getInventory();
  // A plain item keeps `left` for the skill's own delivery, so only room beyond it can take the extra.
  const own = noted === itemId ? 0 : left;
  const reserved = noted === itemId ? left : 0;
  const placed = Math.max(0, Math.min(own + extra, inventory.getAddableAmount(new core.Item(noted, own + extra + reserved)) - reserved));
  if (placed > 0) inventory.adds(noted, placed);
  const placedExtra = Math.max(0, placed - own);
  request.stored = (request.stored ?? 0) + Math.min(own, placed);
  if (placedExtra > 0 && xp > 0) player.getSkillManager().addExperiences(skill, (xp * placedExtra) / amount);
}

/** `storage:room`: noted resources stack onto what the inventory already holds, so a full inventory keeps gathering. */
function room(request) {
  const { player, itemId, skill } = request;
  if (request.room || !(gathered(skill) || skill === core.Skill.FARMING) || !Common.holds(player, STOCKPILING)) return;
  const noted = noteOf(itemId);
  if (noted !== itemId && player.getInventory().contains(noted)) request.room = true;
}

/** `farming:pick`: Accumulation triples the harvest and its XP (as much of it as fits); Stockpiling notes it. */
function pick(request) {
  const { player } = request;
  if (!Common.participant(player)) return;
  const multiply = Common.holds(player, ACCUMULATION);
  const note = Common.holds(player, STOCKPILING);
  if (!multiply && !note) return;
  if (note) request.itemId = noteOf(request.itemId);
  if (!multiply) return;
  const amount = Math.min(request.amount * MULTIPLIER, player.getInventory().getAddableAmount(new core.Item(request.itemId, request.amount * MULTIPLIER)));
  if (amount <= request.amount) return;
  request.experience *= amount / request.amount;
  request.amount = amount;
}

/** `hunter:rewards`: Accumulation triples a chinchompa catch and its XP. */
function chinchompa(request) {
  const { player } = request;
  if (!Common.participant(player) || !Common.holds(player, ACCUMULATION)) return;
  if (!(core.NpcDefinition.forId(Number(request.npcId))?.getName?.() ?? "").toLowerCase().includes("chinchompa")) return;
  request.xp *= MULTIPLIER;
  request.rewards = request.rewards.map(([id, count]) => [id, count * MULTIPLIER]);
}

module.exports = function attach(api) {
  if (!Common.enabled(api)) return;
  core = api.core;
  api.onCustomEvent("storage:gather", gather);
  api.onCustomEvent("storage:room", room);
  api.onCustomEvent("farming:pick", pick);
  api.onCustomEvent("hunter:rewards", chinchompa);
};
