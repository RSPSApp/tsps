/**
 * Crystalline Severance, the perfected crystal dagger's special (Wiki: Crystal dagger
 * (perfected)), the dagger the Echo of the Corrupted Gauntlet hands out: 25% energy, two hits
 * "similar to the dragon dagger's special attack", and it disables the Echo Hunllef's protection
 * prayers (Echo.Gauntlet, on "gauntlet:crystalline-severance" { player, target }). The look is the
 * dragon dagger's puncture with `league5_attack_puncture_spotanim` and sound 2537, as Leagues VI
 * still plays them.
 *
 * Ours, where the Wiki is silent: no accuracy or damage multiplier.
 */
module.exports = function registerCrystalDaggerSpecialAttack(api) {
  const { Animation, CombatSpecial, Graphic, GraphicHeight, ItemIdentifiers, MeleeCombatMethod } = api.core;

  const ID = "crystal_dagger_perfected";
  const DRAIN = 25;
  const ANIMATION = "puncture";
  const GRAPHIC = "league5_attack_puncture_spotanim";
  const SOUND = 2537;

  class CrystallineSeveranceMethod extends MeleeCombatMethod {
    start(character, target) {
      CombatSpecial.drain(character, DRAIN);
      character.performAnimation(new Animation(api.core.CacheDefinitions.getSeqId(ANIMATION)));
      character.performGraphic(new Graphic(api.core.CacheDefinitions.getSpotanimId(GRAPHIC), GraphicHeight.HIGH));
      character.getPacketSender?.()?.sendSoundEffect?.(SOUND, 1, 0);
      api.emitCustomEvent("gauntlet:crystalline-severance", { player: character, target });
    }
  }

  api.registerCombatSpecial({
    id: ID,
    itemIds: [ItemIdentifiers.CRYSTAL_DAGGER_PERFECTED_],
    drainAmount: DRAIN,
    traits: { hitCount: 2 },
    combatMethod: new CrystallineSeveranceMethod(),
  });
};
