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
 *   is "going" for a few ticks after each item made ("skills:produced"): the loops keep no state.
 */
const Common = require("./Common.LeagueRelics");

let core;
let effect;
let producing;

function active(player) {
  return Common.effectActive(player, effect);
}

const LAST_PRODUCED = "league:golden-god-produced";

function produced({ player, skill }) {
  if (player && active(player) && producing.has(skill)) player.setAttribute(LAST_PRODUCED, core.World.getProcessCycle());
}

function alchemy(policy) {
  if (!active(policy.player)) return;
  policy.pause = core.World.getProcessCycle() - (policy.player.getAttribute(LAST_PRODUCED) ?? -Infinity) <= effect.pauseTicks;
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
  api.onCustomEvent("bone-altars:offering", coinOffering);
  api.onCustomEvent("shop:delivery", deliverNoted);
};
