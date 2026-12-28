"use strict";

/**
 * The Moss Guardian of Glarial's Tomb, and its Nightmare Zone forms. Mod Ash (Wiki: Moss Guardian): "First it tries standard
 * melee. If that accuracy roll fails, it rolls its melee accuracy against your magical defence to do magical damage."
 *
 * Protect from Melee stops only the first: with it up, 15 of 65 recorded attacks still hurt (1 to 12), with nothing else
 * attacking (rsprox 975837 ticks 1207-1321, 975020 ticks 5444-5510 and 923875 tick 5631). Without it 37 of 42 did.
 * Protect from Magic doesn't stop the second (Wiki; not recorded). Either way the impact plays on the player, on every
 * recorded attack.
 */
const MOSS_GUARDIANS = ["MOSS_GUARDIAN", "MOSS_GUARDIAN_2", "MOSS_GUARDIAN_HARD_"];
const IMPACT_GRAPHIC = 339; // roving_mossgiant_impact
const IMPACT_HEIGHT = 92;

function combatMethod({ AccuracyFormulasDpsCalc, CombatType, Graphic, MeleeCombatMethod, PendingHit }) {
  return class MossGuardianCombatMethod extends MeleeCombatMethod {
    start(npc, target) {
      super.start(npc, target);
      target.performGraphic(Graphic.atHeight(IMPACT_GRAPHIC, IMPACT_HEIGHT));
    }

    /** The defence its hit rolls against once the standard melee roll, made in hits(), has failed. */
    accuracyDefenceType() {
      return CombatType.MAGIC;
    }

    hits(npc, target) {
      if (AccuracyFormulasDpsCalc.rollAccuracy(npc, target, CombatType.MELEE, CombatType.MELEE)) {
        return [new PendingHit(npc, target, this, { rollAccuracy: false })];
      }
      return [new PendingHit(npc, target, this, { bypassProtectionPrayer: true })];
    }
  };
}

module.exports = {
  name: "MossGuardian",
  description: "The Moss Guardian's melee, and its second try against Magic defence when that misses, which protection prayers don't stop.",
  members: true,
  register(api) {
    api.registerNpcCombatMethodProvider(MOSS_GUARDIANS.map((key) => api.core.NpcIdentifiers[key]), combatMethod(api.core));
  },
};
