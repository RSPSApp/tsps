/**
 * Broodoo shields (https://oldschool.runescape.wiki/w/Broodoo_shield): "when damage is taken, there is a 10% chance of
 * using a charge to drain 1 + 5% levels of a shield-specific combat stat from the opponent. The enemy must have at least
 * 50% Hitpoints and the skill must not already be drained. This occurs even when not retaliating and at any distance."
 * Ten charges, one item id each, and no way to recharge; an empty shield keeps its bonuses.
 *
 * Recorded once (rsprox.com 1c7d0e9588ba46d68c3ddaaae7dc1db7, tick 27457): a hellhound hits a player wearing a poison
 * shield (3) for 8. In that tick the player plays tbw_broodoo_shield_block with spot animation 428 at height 92, the
 * hellhound gets 429 at height 200, and the shield is a (2) at the next appearance update.
 */
const CHANCE = 0.1;
const SHIELD_HEIGHT = 92;
const TARGET_HEIGHT = 200;

/** Each colour's (10) item and the impact in its colour; the next charge down is two ids on, the empty shield last. */
const COLOURS = [
  { full: "BROODOO_SHIELD_10_", empty: "BROODOO_SHIELD", skill: "DEFENCE", impact: "tbw_shield_impact_poison" },
  { full: "BROODOO_SHIELD_10__3", empty: "BROODOO_SHIELD_3", skill: "STRENGTH", impact: "tbw_shield_impact_disease" },
  { full: "BROODOO_SHIELD_10__5", empty: "BROODOO_SHIELD_5", skill: "ATTACK", impact: "tbw_shield_impact_combat" },
];

let core = null;
/** Charged item id -> { next, skill, impact }. */
const shields = new Map();

function initialize(api) {
  core = api.core;
  shields.clear();
  const { ItemIdentifiers, Skill, CacheDefinitions } = core;
  for (const colour of COLOURS) {
    for (let id = ItemIdentifiers[colour.full]; id < ItemIdentifiers[colour.empty]; id += 2) {
      shields.set(id, { next: id + 2, skill: Skill[colour.skill], impact: CacheDefinitions.getSpotanimId(colour.impact) });
    }
  }
}

/** The attacker's stats: an NPC holds its own, a player's skill manager theirs. */
function statsOf(attacker) {
  return attacker.isNpc() ? attacker.getAsNpc() : attacker.getAsPlayer().getSkillManager();
}

/**
 * Lowers `skill` by 1 + 5% from its base level; false when it didn't move. The single shields' pages want the skill "at its
 * base level", so a raised one costs no charge either, and neither does an immune one.
 */
function drain(attacker, skill) {
  const stats = statsOf(attacker);
  const level = stats.getCurrentLevel(skill);
  if (level <= 0 || level !== stats.getMaxLevel(skill)) return false;
  const lowered = Math.max(0, level - 1 - Math.floor(level * 0.05));
  if (attacker.isNpc()) stats.setCurrentLevels(skill, lowered);
  else stats.setCurrentLevelCombat(skill, lowered);
  return stats.getCurrentLevel(skill) < level;
}

function maxHitpointsOf(mobile) {
  return mobile.isNpc() ? mobile.getAsNpc().getMaxHitpoints() : mobile.getAsPlayer().getSkillManager().getMaxLevel(core.Skill.HITPOINTS);
}

function curse({ attacker, target, hit }) {
  if (!attacker || attacker === target || !target?.isPlayer?.() || !(hit?.getTotalDamage?.() > 0)) return;
  const player = target.getAsPlayer();
  const worn = player.getEquipment().getItems()[core.Equipment.SHIELD_SLOT];
  const shield = shields.get(worn?.getId?.());
  if (!shield || player.getHitpoints() <= 0 || attacker.getHitpoints() <= 0) return;
  if (attacker.getHitpoints() * 2 < maxHitpointsOf(attacker) || Math.random() >= CHANCE) return;
  if (!drain(attacker, shield.skill)) return;
  if (attacker.isNpc() && shield.skill === core.Skill.DEFENCE) {
    core.PluginManager.emitCustomEvent("combat:defence-lowered", { npc: attacker.getAsNpc(), player });
  }
  worn.setId(shield.next);
  player.getEquipment().refreshItems();
  const { Animation, CacheDefinitions, Graphic } = core;
  player.performAnimation(new Animation(CacheDefinitions.getSeqId("tbw_broodoo_shield_block")));
  player.performGraphic(Graphic.atHeight(CacheDefinitions.getSpotanimId("tbw_shield_attack"), SHIELD_HEIGHT));
  attacker.performGraphic(Graphic.atHeight(shield.impact, TARGET_HEIGHT));
}

module.exports = {
  name: "BroodooShields",
  description: "Gives charged Broodoo shields their 10% chance, when you are damaged, to drain the attacker's Attack, Strength or Defence.",
  members: true,
  register(api) {
    api.onServerStartup(initialize.bind(null, api));
    api.onCombatHitResolved(curse);
  },
};
module.exports._test = { shields };
