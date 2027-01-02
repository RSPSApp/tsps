/**
 * What a claimed reward does beyond handing over its items and completing its quest (Grid): every
 * achievement diary task or combat achievement done, a tier of all three combat masteries, and the
 * Event lamps. A lamp's experience is
 * its reward's (Wiki "Event lamp": 25,000 or 100,000 in any skill, before multipliers); the two
 * share one item, so an unrubbed lamp is worth the largest claimed amount not yet taken.
 */
const Common = require("./Common.GridMaster");
const Grid = require("./Grid.GridMaster");
const { rewardSlot } = require("../../interface/RewardItem");

/** The lamp amounts already taken. */
const RUBBED_ATTRIBUTE = "gridmaster:lamps-rubbed";
const LAMP_NAME = /^(\d+)k XP Lamp$/;

/** Players with the skill chooser up for a lamp: player -> the request. */
const pending = new WeakMap();

/** One tier in every style per claimed mastery reward (six in the grid, for the six tiers). */
function applyMasteries(player) {
  const tier = Grid.claimedRewards(player).filter((reward) => reward.masteries.length).length;
  if (tier > 0) Common.api.emitCustomEvent("league:set-masteries", { player, tier });
}

function claimed({ player, reward }) {
  if (!Common.isPlaying(player)) return;
  if (reward.masteries.length) applyMasteries(player);
  if (reward.relic) Common.api.emitCustomEvent("league:grant-relic", { player, relic: Grid.relicKey(reward.name) });
  if (reward.diaries.length) Common.api.emitCustomEvent("diary:complete-all", { player });
  if (reward.combatAchievements.length) Common.api.emitCustomEvent("combat-achievements:complete-all", { player });
}

/** The XP of the next lamp this character rubs (the largest unrubbed amount first), or null once every claimed lamp has been. */
function nextAmount(player) {
  const left = Grid.claimedRewards(player)
    .map((reward) => Number(LAMP_NAME.exec(reward.name)?.[1] ?? 0) * 1000)
    .filter(Boolean)
    .sort((a, b) => b - a);
  for (const taken of player.getAttribute(RUBBED_ATTRIBUTE) ?? []) {
    const at = left.indexOf(taken);
    if (at >= 0) left.splice(at, 1);
  }
  return left[0] ?? null;
}

function rub({ player, item, itemId, slot }) {
  if (!Common.isPlaying(player)) return false;
  const amount = nextAmount(player);
  if (amount === null || player.getInventory().get(slot) !== item) return true;
  const request = { item, itemId, amount };
  pending.set(player, request);
  Common.api.emitCustomEvent("xpreward:open", { player, minLevel: 1, onConfirm: (skill, name) => grant(player, request, skill, name) });
  return true;
}

/** The message box text, or null when the lamp is kept. */
function grant(player, request, skill, name = skill.getName()) {
  if (pending.get(player) !== request) return null;
  pending.delete(player);
  const inventory = player.getInventory();
  const slot = rewardSlot(player, request.item, request.itemId);
  if (slot < 0) return null;
  const manager = player.getSkillManager();
  const before = manager.getExperience(skill);
  manager.addExperience(skill, request.amount, true);
  if (manager.getExperience(skill) === before) return null;
  inventory.deleteAtSlot(slot, 1);
  player.setAttribute(RUBBED_ATTRIBUTE, [...(player.getAttribute(RUBBED_ATTRIBUTE) ?? []), request.amount]);
  return Common.message("lampGained", { amount: request.amount.toLocaleString("en-GB"), skill: name });
}

module.exports = function attach(api) {
  api.persistAttribute(RUBBED_ATTRIBUTE, []);
  api.onCustomEvent("gridmaster:reward-claimed", claimed);
  api.onPlayerLogin(({ player }) => Common.isPlaying(player) && applyMasteries(player));
  api.onItemAction(Common.DATA.lampItem, { Rub: rub });
};

Object.assign(module.exports, { claimed, applyMasteries, nextAmount, rub, grant });
