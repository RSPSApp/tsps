const { mechanicSchema, mechanicSettings } = require("./Mechanics.SpecialAttack");
module.exports = function registerDragonHarpoonSpecialAttack(api) {
  const { Animation, CombatMethod, CombatSpecial, CombatType, Equipment, Graphic, ItemIdentifiers, Skill, Sound, Sounds } = api.core;

  const DRAIN = 100;
  const FISHING_BOOST = 3;
  const FORCED_CHAT = "Here fishy fishies!";
  const GLOW = new Graphic(246);
  const CRYSTAL_GLOW = new Graphic(1688);
  // Every recorded Fishstabber (55 across revs 223-242, e.g. rsprox_transcripts/227/00075.txt:77212)
  // sends sp_attackglow_red in spotanim slot 1. No crystal harpoon special is recorded; it shares the slot.
  const GLOW_SLOT = 1;
  const DRAGON_STAB = new Animation(7393);
  const INFERNAL_STAB = new Animation(7394);
  const CRYSTAL_STAB = new Animation(8333);
  const TRAILBLAZER_STAB = new Animation(11823);
  const RELOADED_STAB = new Animation(11824);
  const CRYSTAL_HARPOONS = [ItemIdentifiers.CRYSTAL_HARPOON, ItemIdentifiers.CRYSTAL_HARPOON_INACTIVE_];
  // The cache's Fishstabber sequences carry the held tool model. Keep every
  // wieldable variant here so an ornament or depleted charge cannot lose the special.
  const HARPOON_ANIMATIONS = new Map([
    [ItemIdentifiers.DRAGON_HARPOON, DRAGON_STAB],
    [ItemIdentifiers.INFERNAL_HARPOON, INFERNAL_STAB],
    [ItemIdentifiers.INFERNAL_HARPOON_UNCHARGED_, INFERNAL_STAB],
    [ItemIdentifiers.CRYSTAL_HARPOON, CRYSTAL_STAB],
    [ItemIdentifiers.CRYSTAL_HARPOON_INACTIVE_, CRYSTAL_STAB],
    [ItemIdentifiers.DRAGON_HARPOON_OR_, TRAILBLAZER_STAB],
    [ItemIdentifiers.INFERNAL_HARPOON_OR_, TRAILBLAZER_STAB],
    [ItemIdentifiers.INFERNAL_HARPOON_UNCHARGED__2, TRAILBLAZER_STAB],
    [ItemIdentifiers.DRAGON_HARPOON_OR__3, RELOADED_STAB],
    [ItemIdentifiers.INFERNAL_HARPOON_OR__3, RELOADED_STAB],
    [ItemIdentifiers.INFERNAL_HARPOON_UNCHARGED__4, RELOADED_STAB],
    [ItemIdentifiers.ECHO_HARPOON, TRAILBLAZER_STAB], // rsprox 101 tick 27869, 127 tick 137
    [50005, TRAILBLAZER_STAB], // Trailblazer Reloaded's harpoon, a custom item over the Echo one
  ]);

  // Fishstabber is an instant utility special: +3 Fishing, no attack roll.
  class DragonHarpoonCombatMethod extends CombatMethod {
    hits() {
      return null;
    }

    type() {
      return CombatType.MELEE;
    }

    start(character) {
      CombatSpecial.drain(character, DRAIN);
      if (!character.isPlayer()) {
        return;
      }
      const weaponId = CombatSpecial.weaponIdFor(character.getAsPlayer());
      const crystal = CRYSTAL_HARPOONS.includes(weaponId);
      character.forceChat(FORCED_CHAT);
      character.performAnimation(HARPOON_ANIMATIONS.get(weaponId));
      character.performGraphicInSlot(GLOW_SLOT, crystal ? CRYSTAL_GLOW : GLOW);
      // rsprox_transcripts/227/00075.txt:77210 (and every recorded Fishstabber): synth sound 2538, the dragon
      // battleaxe special's.
      Sounds.sendSound(character, Sound.DRAGON_BATTLEAXE_SPECIAL);
      this.applySpecialFeature(character);
    }

    applySpecialFeature(character) {
      if (!character.isPlayer()) return;
      const config = mechanicSettings(this, "skill-boost", { skill: "fishing", flat: FISHING_BOOST, percent: 0 });
      if (!config.enabled) return;
      const skill = Skill[config.skill.toUpperCase()], skillManager = character.getAsPlayer().getSkillManager();
      const base = skillManager.getMaxLevel(skill), current = skillManager.getCurrentLevel(skill);
      skillManager.setCurrentLevels(skill, Math.max(current, base + config.flat + Math.floor(base * config.percent / 100)));
    }
  }

  api.registerCombatSpecial({
    id: "dragon_harpoon",
    itemIds: [...HARPOON_ANIMATIONS.keys()],
    drainAmount: DRAIN,
    strengthMultiplier: 1,
    accuracyMultiplier: 1,
    traits: { skipAttack: true },
    metadata: { editorMechanics: mechanicSchema("skill-boost", { skill: "fishing", flat: FISHING_BOOST, percent: 0, _event: "launch", _hook: "applySpecialFeature" }) },
    combatMethod: new DragonHarpoonCombatMethod(),
  });
};
