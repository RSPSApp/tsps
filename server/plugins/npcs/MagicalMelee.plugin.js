"use strict";

/**
 * Monsters whose ordinary attack is magical melee (Wiki: Magical melee): it rolls against the player's Magic defence,
 * and Protect from Melee, not Protect from Magic, blocks it. Everything else about the attack (animation, speed,
 * max hit, the monster's own accuracy) is its ordinary melee's.
 *
 * The list is every monster whose Wiki infobox gives "Magical melee" as its only attack style, plus the two forms of the
 * mutated bloodveld that its infobox leaves out. Not here: the cave horrors (../skills/slayer/CaveHorror.Slayer.js) and
 * zygomites (Zygomites.plugin.js), which have more to them, and the Moss Guardian (MossGuardian.plugin.js). The Deadman
 * flaming pyrelord (12453), the Deadman vitreous warped jelly (12457) and the acidic bloodvelds use magic, not this.
 *
 * Also the monsters whose only attack style is "Ranged melee" (Wiki): the same, against the player's Ranged defence.
 *
 * Not a members' plugin: icefiends are on free-to-play worlds too.
 */
const MAGICAL_MELEE = [
  "BANSHEE", "TWISTED_BANSHEE", "ANCIENT_BANSHEE", "SCREAMING_BANSHEE", "SCREAMING_TWISTED_BANSHEE",
  "ICEFIEND", "ICEFIEND_2",
  "PYREFIEND", "PYREFIEND_2", "PYREFIEND_3", "PYREFIEND_4", "PYREFIEND_5",
  "PYRELORD", "PYRELORD_2", "INFERNAL_PYRELORD", "FLAMING_PYRELORD",
  "BLOODVELD", "BLOODVELD_2", "BLOODVELD_3", "BLOODVELD_4", "BLOODVELD_5", "REANIMATED_BLOODVELD", "INSATIABLE_BLOODVELD",
  "MUTATED_BLOODVELD", "MUTATED_BLOODVELD_2", "MUTATED_BLOODVELD_3", "INSATIABLE_MUTATED_BLOODVELD",
  "JELLY", "JELLY_2", "JELLY_3", "JELLY_4", "JELLY_5", "JELLY_6", "JELLY_8", "JELLY_9", "JELLY_10", "JELLY_11", "JELLY_12",
  "WARPED_JELLY", "CHILLED_JELLY", "VITREOUS_JELLY", "VITREOUS_WARPED_JELLY", "VITREOUS_CHILLED_JELLY",
  // Trailblazer Reloaded's superiors.
  "BLOODTHIRSTY_BANSHEE", "BLOODTHIRSTY_TWISTED_BANSHEE", "BLOODTHIRSTY_PYRELORD", "BLOODTHIRSTY_INFERNAL_PYRELORD",
  "BLOODTHIRSTY_BLOODVELD", "BLOODTHIRSTY_MUTATED_BLOODVELD", "BLOODTHIRSTY_JELLY", "BLOODTHIRSTY_WARPED_JELLY", "BLOODTHIRSTY_ABOMINATION",
];

/** Wiki: Dust devil, Choke devil, Bloodthirsty choke devil (Trailblazer Reloaded). */
const RANGED_MELEE = ["DUST_DEVIL", "DUST_DEVIL_2", "DUST_DEVIL_3", "CHOKE_DEVIL", "BLOODTHIRSTY_CHOKE_DEVIL"];

/** An ordinary melee attack that rolls against another of the player's defences. */
function meleeAgainst({ MeleeCombatMethod }, defence) {
  return class extends MeleeCombatMethod {
    accuracyDefenceType() {
      return defence;
    }
  };
}

module.exports = {
  name: "MagicalMelee",
  description: "Banshees, icefiends, pyrefiends, pyrelords, bloodvelds and jellies, with their superiors, roll their melee against Magic defence; dust devils and choke devils against Ranged defence.",
  register(api) {
    const { CombatType, NpcIdentifiers } = api.core;
    for (const [keys, defence] of [[MAGICAL_MELEE, CombatType.MAGIC], [RANGED_MELEE, CombatType.RANGED]]) {
      api.registerNpcCombatMethodProvider(keys.map((key) => NpcIdentifiers[key]), meleeAgainst(api.core, defence));
    }
  },
  _test: { MAGICAL_MELEE },
};
