"use strict";

// Shared XP, speed and resource-saving hooks for the Twisted relics.
function effects(api, common) {
  const { twistedAccumulator, twistedEndurance, twistedArtisan, twistedGatherer,
    twistedWarrior, twistedWisdom, twistedFocus } = common.data.effects;
  api.onCustomEvent("magic:rune-saving", e => {
    if (!e.saved && common.effectActive(e.player, twistedAccumulator) && Math.random() < twistedAccumulator.chance) e.saved = true;
  });
  api.onCustomEvent("ranged:ammo-saving", e => {
    if (!common.effectActive(e.player, twistedAccumulator)) return;
    for (let i = e.saved; i < e.amount; ++i) if (Math.random() < twistedAccumulator.chance) e.saved++;
  });
  api.registerRunEnergyDrainModifier((entity, amount) => common.effectActive(entity, twistedEndurance) ? 0 : amount);
  api.onCustomEvent("stats:hitpoints-regen", e => {
    if (common.effectActive(e.player, twistedEndurance)) e.amount *= twistedEndurance.regen;
  });
  const groups = [twistedArtisan, twistedGatherer, twistedWarrior].map(effect => ({
    effect, skills: new Set(effect.skills.map(name => common.core.Skill[name])),
  }));
  api.onCanGainExperience(e => {
    for (const { effect, skills } of groups) {
      if (skills.has(e.skill) && common.effectActive(e.player, effect)) e.multiplier *= effect.xp;
    }
    if (common.effectActive(e.player, twistedWisdom)) e.multiplier *= twistedWisdom.xp;
  });
  api.onAttackSpeed(e => {
    if (e.speed > 1 && common.effectActive(e.attacker, twistedFocus)) e.speed -= twistedFocus.ticks;
  });
}
module.exports = { effects };
