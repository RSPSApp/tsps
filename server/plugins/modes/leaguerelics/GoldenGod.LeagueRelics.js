/**
 * Golden God (https://oldschool.runescape.wiki/w/Golden_God_(Raging_Echoes_League)), Raging Echoes'
 * tier 4 relic:
 * - High and Low Level Alchemy need no runes and no Magic level, give 15% more coins, keep the item
 *   65% of the time, and cast again on what is left in the slot until the stack is gone or moved
 *   (walking and attacking do not stop it). A cast another plugin has turned into something else
 *   (Mage Training Arena's coins, a quest item) gets only the free runes and the level.
 * - 20,000 coins are offered on an altar as one dragon bone, with the altar's own experience (any
 *   altar one prays at gives the bone's burying experience), repeating while the coins last.
 * - What the coin shops sell (Fire Sale's shops) comes noted when it can be (ours: always on).
 * - The automatic casts pause while the player makes things (smithing, cooking, fletching, crafting,
 *   herblore: the Wiki's "production skilling", its list is ours) and try again each tick. A production
 *   holds to the loop's announced next item ("skills:action-interval"), a smithing session while it is
 *   open, and otherwise a few ticks after each item made ("skills:produced"). It ends at once when the
 *   loop stops ("skills:production-ended") or the player moves.
 */
const Common = require("./Common.LeagueRelics");
const Smithing = require("../../skills/smithing/Sessions.Smithing");

let core;
let effect;
let producing;

function active(player) {
  return Common.effectActive(player, effect);
}

const BUSY_UNTIL = "league:golden-god-busy-until";
const BUSY_AT = "league:golden-god-busy-at";

const tile = (player) => { const at = player.getLocation(); return `${at.getX()},${at.getY()},${at.getZ()}`; };

function busy(player, skill, ticks) {
  if (!player || !producing.has(skill) || !active(player)) return;
  player.setAttribute(BUSY_UNTIL, Math.max(player.getAttribute(BUSY_UNTIL) ?? 0, core.World.getProcessCycle() + ticks));
  player.setAttribute(BUSY_AT, tile(player));
}

// A wine turning is the ferment timer's, not something the player is doing.
const produced = ({ player, skill, kind }) => { if (kind !== "ferment") busy(player, skill, effect.pauseTicks); };
const ended = ({ player }) => player?.setAttribute(BUSY_UNTIL, null);

function holding(player) {
  return Smithing.typeOf(player) !== null
    || (core.World.getProcessCycle() <= (player.getAttribute(BUSY_UNTIL) ?? -1) && player.getAttribute(BUSY_AT) === tile(player));
}
// One tick past the next item, so the hold reaches its "skills:produced".
const paced = ({ player, skill, ticks }) => busy(player, skill, ticks + 1);

function alchemy(policy) {
  if (!active(policy.player)) return;
  policy.pause = holding(policy.player);
  policy.requiredLevel = 0;
  policy.freeRunes = true;
  if (!policy.allowed || !(policy.coins > 0)) return;
  // In hundredths, so 100 coins give 115 (1.15 itself is not exact in floating point).
  policy.coins = Math.floor((policy.coins * Math.round(effect.coinMultiplier * 100)) / 100);
  policy.keepItem = Math.random() < effect.keepChance;
  policy.recast = true;
}

function coinOffering(request) {
  if (request.itemId !== core.ItemIdentifiers.COINS || !active(request.player)) return;
  request.boneItemId = core.ItemIdentifiers[effect.offeringBone];
  request.cost = effect.offeringCost;
  request.anyAltar = true;
}

function deliverNoted(request) {
  if (request.currency === effect.currency && active(request.player)) request.deliverId = Common.noted(request.deliverId);
}

module.exports = function attach(api) {
  core = api.core;
  effect = Common.data.effects.goldenGod;
  producing = new Set(effect.pauseSkills.map((name) => core.Skill[name]));
  api.onCustomEvent("magic:alchemy-policy", alchemy);
  api.onCustomEvent("skills:produced", produced);
  api.onCustomEvent("skills:action-interval", paced);
  api.onCustomEvent("skills:production-ended", ended);
  api.onCustomEvent("bone-altars:offering", coinOffering);
  api.onCustomEvent("shop:delivery", deliverNoted);
};
