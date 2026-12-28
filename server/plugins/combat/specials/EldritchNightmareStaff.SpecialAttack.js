module.exports = function registerEldritchNightmareStaffSpecialAttack(api) {
  const { Animation, CacheDefinitions, CombatFactory, CombatMethod, CombatSpecial, CombatType, Graphic, ItemIdentifiers, MagicCombatMethod, PendingHit, Skill } = api.core;

  const DRAIN = 55;
  const BASE_MAX_HIT = 44;
  const PRAYER_RESTORE_FRACTION = 0.5;
  const MAXIMUM_PRAYER_LEVEL = 120;
  // Wiki (revision 15373601): "10 magic experience when cast, and an additional 2 experience per damage dealt".
  // The 2 per damage are any magic hit's (CombatFactory.rewardExp).
  const CAST_EXPERIENCE = 10;
  // Invocate (cache): nightmare_staff_eldritch_cast_spotanim on the caster and
  // nightmare_staff_eldritch_hit_spotanim on the target. The Wiki gives it its own attack animation;
  // nightmare_staff_special is the staff's only special attack animation in the cache.
  const CAST_ANIMATION = new Animation(8532);
  const CAST_GRAPHIC = new Graphic(1762);
  const HIT_GRAPHIC = new Graphic(1761);
  // Wiki (Eldritch nightmare staff): Invocate restores Prayer from "potential damage", not what the target's
  // Hitpoints let land - the roll as made, before PendingHit caps it to them.
  const potentialDamage = new WeakMap();
  // Wiki: Invocate on a player-owned house combat dummy "will not result in any prayer points restored".
  // (Its double damage to the Nightmare's totems is the totems' own rule for magic: Totems.Nightmare.js.)
  const COMBAT_DUMMIES = ["", "_undeadslayer", ...["", "_undeadslayer", "_ether", "_kq", "_kurask", "_vampire", "_vorkath"].map((kind) => `_upgraded${kind}`)]
    .map((kind) => `poh_combat_dummy${kind}_npc`);
  const isCombatDummy = (npc) => npc?.isNpc?.() === true &&
    COMBAT_DUMMIES.some((name) => CacheDefinitions.getNpcId(name) === npc.getId());

  // The Invocate max hit is the visible-Magic base (44) scaled by magic-damage gear.
  // DamageFormulas.calculateMaxMagicHit reads maximumHitSource and visibleMagicMaximumHit.
  class EldritchNightmareStaffCombatMethod extends CombatMethod {
    hits(character, target) {
      return [new PendingHit(character, target, this, 2)];
    }

    type() {
      return CombatType.MAGIC;
    }

    start(character, target) {
      CombatSpecial.drain(character, DRAIN);
      character.performAnimation(CAST_ANIMATION);
      character.performGraphic(CAST_GRAPHIC);
      if (character.isPlayer()) {
        CombatFactory.awardCombatExperience(character.getAsPlayer(), target, Skill.MAGIC, CAST_EXPERIENCE);
      }
    }

    /** Wiki: without an autocast spell it hits a flying monster no more than melee does (each flying monster's rule asks). */
    reachesFlyers(character) {
      return api.core.Autocasting.isActive(character.getAsPlayer());
    }

    /**
     * Wiki, changes of 2 September 2020: it "will no longer drag players to their opponents if they do not have a spell
     * selected to autocast". With one, the autocast goes on from the same tile (rsprox.com 8eeff57cb947407fa1c1659234444119,
     * revision 243: Invocate at tick 28971, the next spell at 28976). Ours: a caster within the staff's own reach goes on
     * hitting with it, as nothing drags them there; no source shows it.
     */
    finished(character, target) {
      const { Autocasting, CombatFactory, CombatRange } = api.core;
      if (!character.isPlayer() || Autocasting.isActive(character.getAsPlayer())) return;
      if (CombatRange.canReach(character, CombatFactory.MELEE_COMBAT, target)) return;
      // Without false, the reset animation would cancel the cast on the same tick.
      character.getCombat().reset(false);
      // reset() clears the interaction; the caster still faces the target.
      character.setMobileInteraction(target);
      character.getMovementQueue().reset();
    }

    handleAfterHitEffects(hit) {
      hit.getTarget().performGraphic(hit.isAccurate() ? HIT_GRAPHIC : MagicCombatMethod.SPLASH_GRAPHIC);
      const rolled = potentialDamage.get(hit);
      const damage = Math.max(0, Math.floor(hit.getTotalDamage()), rolled === undefined ? 0 : Math.floor(rolled));
      if (!hit.isAccurate() || damage <= 0) {
        return;
      }
      const attacker = hit.getAttacker();
      if (!attacker.isPlayer() || isCombatDummy(hit.getTarget())) {
        return;
      }
      const skillManager = attacker.getAsPlayer().getSkillManager();
      const current = skillManager.getCurrentLevel(Skill.PRAYER);
      const restored = Math.floor(damage * PRAYER_RESTORE_FRACTION);
      // Restores up to 120 (Wiki); never lowers Prayer that is already above it.
      if (current >= MAXIMUM_PRAYER_LEVEL) return;
      skillManager.setCurrentLevels(Skill.PRAYER, Math.min(MAXIMUM_PRAYER_LEVEL, current + restored));
    }

    attackSpeed(character) {
      return 5;
    }

    attackDistance(character) {
      return 10;
    }
  }

  api.onCombatHitDamage?.(function recordInvocateRoll({ hit, damage }) {
    if (hit?.getCombatMethod?.() instanceof EldritchNightmareStaffCombatMethod) {
      potentialDamage.set(hit, damage.getDamage());
    }
  });

  api.registerCombatSpecial({
    id: "eldritch_nightmare_staff",
    itemIds: [ItemIdentifiers.ELDRITCH_NIGHTMARE_STAFF],
    drainAmount: DRAIN,
    strengthMultiplier: 1,
    accuracyMultiplier: 1,
    traits: {
      hitCount: 1,
      accuracyMultiplier: 1,
      damageMultiplier: 1,
      rollAttackType: "magic",
      damageType: "magic",
      maximumHitSource: "visible_magic",
      visibleMagicMaximumHit: BASE_MAX_HIT,
    },
    combatMethod: new EldritchNightmareStaffCombatMethod(),
  });
};
