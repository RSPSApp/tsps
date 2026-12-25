"use strict";

/**
 * Accumulation's plank toggle (Wiki: Accumulation charm): "Use the Toggle option on the item to receive planks
 * instead of logs when Woodcutting. Planks are only received outside of guarded areas; otherwise, you will continue to
 * receive logs. Coins will be automatically removed from your inventory ... 50% of the normal price, but is tripled due
 * to receiving 3 planks. For example, when receiving 3 oak planks, 375 coins will be paid." Registered before the
 * Gathering unit: it answers `storage:gather` first and marks the request consumed, so the plain x3 logs are not
 * given as well. Not enough coins or room gives logs. The plank sack, vouchers and coupons are not used.
 */
const fs = require("fs");
const path = require("path");
const Common = require("./Common.DeadmanMode");
const Safezones = require("./Safezones.DeadmanMode");

const { ACCUMULATION, STOCKPILING } = Common.CHARM;
const MULTIPLIER = 3;
const COINS = 995;
const ATTRIBUTE = "deadman:planks";

let core;
let planks;

/** Sawmill.json's plank table, by log id. */
function plankOf(logId) {
  planks ??= JSON.parse(fs.readFileSync(path.join(__dirname, "../../npcs/data/sawmill.json"), "utf8")).planks;
  return planks.find((plank) => plank.log === logId) ?? null;
}

function toggle(event) {
  const { player } = event;
  if (!Common.participant(player)) return false;
  const on = player.getAttribute(ATTRIBUTE) !== true;
  player.setAttribute(ATTRIBUTE, on);
  player.sendMessage(on ? "Your Accumulation charm will now give you planks instead of logs." : "Your Accumulation charm will now give you logs.");
  return true;
}

function gather(request) {
  const { player, itemId, amount, skill } = request;
  if (skill !== core.Skill.WOODCUTTING || !(amount > 0) || request.consumed || (request.stored ?? 0) > 0) return;
  if (!Common.holds(player, ACCUMULATION) || player.getAttribute(ATTRIBUTE) !== true || Safezones.zoneAt(player.getLocation())) return;
  const plank = plankOf(itemId);
  if (!plank) return;
  const count = amount * MULTIPLIER;
  const fee = count * (plank.cost / 2);
  const inventory = player.getInventory();
  if (inventory.getAmount(COINS) < fee) return;
  let id = plank.plank;
  if (Common.holds(player, STOCKPILING)) {
    const note = core.ItemDefinition.forId(id)?.getNoteId?.();
    if (Number.isInteger(note) && note > 0) id = note;
  }
  if (inventory.getAddableAmount(new core.Item(id, count)) < count) return;
  inventory.deleteNumber(COINS, fee);
  inventory.adds(id, count);
  request.stored = amount;
  request.consumed = true;
  if (request.xp > 0) player.getSkillManager().addExperiences(skill, (request.xp * (count - amount)) / amount);
}

/** `storage:room`: a full inventory keeps chopping while the planks would stack onto the noted ones held. */
function room(request) {
  const { player, itemId, skill } = request;
  if (request.room || skill !== core.Skill.WOODCUTTING || !Common.holds(player, ACCUMULATION) || !Common.holds(player, STOCKPILING)) return;
  if (player.getAttribute(ATTRIBUTE) !== true || Safezones.zoneAt(player.getLocation())) return;
  const plank = plankOf(itemId);
  const note = plank && core.ItemDefinition.forId(plank.plank)?.getNoteId?.();
  const inventory = player.getInventory();
  if (note > 0 && inventory.contains(note) && inventory.getAmount(COINS) >= MULTIPLIER * (plank.cost / 2)) request.room = true;
}

module.exports = function attach(api) {
  if (!Common.enabled(api)) return;
  core = api.core;
  api.persistAttribute(ATTRIBUTE, false);
  api.onCustomEvent("storage:room", room);
  api.onItemAction("Accumulation charm", { Toggle: toggle });
  api.onCustomEvent("storage:gather", gather);
};
