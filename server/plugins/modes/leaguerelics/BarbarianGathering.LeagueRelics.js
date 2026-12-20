/**
 * Barbarian Gathering (https://oldschool.runescape.wiki/w/Demonic_Pacts_League/Relics), Demonic
 * Pacts' tier 1 relic: a failed swing, chop or catch has a separate 50% chance to succeed, every
 * Mining, Woodcutting or Fishing gain brings 10% of it again in Strength and Agility (added as
 * it is, not multiplied again), and bare hands, whatever the level, fish as the spot's best tool
 * (its crystal version where one exists) with no bait (`fishing:tool`, `baitless`), and chop and
 * mine as the crystal axe and pickaxe (`woodcutting:tool`, `mining:tool`; no item, so no task
 * that names the tool: ours). The Knapsack comes from the cache's relic struct.
 * The Knapsack's storage is a StorageItems container (storage/Knapsack.StorageItems.js).
 */
const Common = require("./Common.LeagueRelics");

let core;
let effect;
let skills;
let bonusSkills;

/** Players whose bonus is being added, so the bonus's own gain brings nothing. */
const granting = new WeakSet();

function active(player) {
  return Common.effectActive(player, effect);
}

function secondChance(request) {
  if (!request.success && active(request.player) && Math.random() < effect.secondChance) request.success = true;
}

/**
 * No tool for this spot? Bare hands are its best one, at any level, with no bait. At a harpoon spot the
 * catch is a barehanded one (`fishing:success` { barehand }), as barehanded fishing is: Barehand Catch a
 * Shark counts it (players' reports, Leagues VI) and so does Otto's harpoon lesson (Wiki, Barbarian
 * Gathering's changes, 23 April 2026). A net, cage or rod spot's catch is not (a shrimp is no lesson's).
 */
function hands(request) {
  if (request.variant || !active(request.player) || !request.variants?.length) return;
  const { CacheDefinitions, ItemIdentifiers } = core;
  const harpoonSpot = request.variants.some((variant) => variant.ids?.includes(ItemIdentifiers.HARPOON));
  request.variant = {
    ...request.variants[0], level: 1, baitless: true, barehand: harpoonSpot,
    animationId: CacheDefinitions.getSeqId("brut_player_hand_fishing_start"),
    loopAnimationId: CacheDefinitions.getSeqId("brut_player_hand_fishing_ready"),
  };
}

/** Bare hands as the effect's crystal tool from `tools`: no item, no requirement. */
function handTool(player, tools, skill) {
  if (!active(player)) return null;
  const tool = tools?.find((entry) => entry.id === core.ItemIdentifiers[effect.handTools[skill]]);
  return tool ? { ...tool, id: null, requiredLevel: 1, requiredAgility: 1, requiredFiremaking: 1 } : null;
}

function handAxe(request) {
  if (request.axe) return;
  const axe = handTool(request.player, request.axes, "WOODCUTTING");
  if (!axe) return;
  axe.animationId = core.CacheDefinitions.getSeqId("human_woodcutting_demonic_pact") ?? axe.animationId;
  request.axe = axe;
}

function handPickaxe(request) {
  if (request.pickaxe) return;
  const pickaxe = handTool(request.player, request.pickaxes, "MINING");
  if (!pickaxe) return;
  const animation = core.CacheDefinitions.getSeqId("human_mining_demonic_pact");
  if (animation !== null) pickaxe.animation = new core.Animation(animation);
  request.pickaxe = pickaxe;
}

function bonusXp({ player, skill, experience }) {
  if (granting.has(player) || !(experience > 0) || !active(player)) return;
  if (!skills) {
    skills = new Set(effect.skills.map((name) => core.Skill[name]));
    bonusSkills = effect.bonusSkills.map((name) => core.Skill[name]);
  }
  if (!skills.has(skill)) return;
  granting.add(player);
  try {
    for (const bonus of bonusSkills) player.getSkillManager().addExperience(bonus, experience * effect.bonusXpFraction, false);
  } finally {
    granting.delete(player);
  }
}

module.exports = function attach(api) {
  core = api.core;
  effect = Common.data.effects.barbarianGathering;
  api.onCustomEvent("mining:attempt", secondChance);
  api.onCustomEvent("woodcutting:attempt", secondChance);
  api.onCustomEvent("fishing:attempt", secondChance);
  api.onCustomEvent("fishing:tool", hands);
  api.onCustomEvent("woodcutting:tool", handAxe);
  api.onCustomEvent("mining:tool", handPickaxe);
  api.onCustomEvent("skills:experience-gained", bonusXp);
};
