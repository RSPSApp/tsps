// Annihilate (https://oldschool.runescape.wiki/w/Dragon_crossbow): 60% energy, up to 9
// enemies in a 3x3 around the primary. The primary's max hit is 20% higher. Each later
// target's max hit is 80% of the max last calculated, compounding (Mod Ash, 12 September
// 2026). The engine does not say which extra target comes first, so the nearer one does,
// then the one further west, then further south. A single-way fight hits only the primary.
// Enchanted bolts do not proc (Mod Ash, 9 January 2018).
module.exports = function registerDragonCrossbowSpecialAttack(api) {
  const {
    CombatFactory, CombatSpecial, CombatType, DamageFormulas, Graphic, ItemIdentifiers,
    PendingHit, PluginManager, RangedCombatMethod, World,
  } = api.core;

  const DRAIN = 60;
  const IMPACT_GRAPHIC = new Graphic(1468);
  const MAX_ATTRIBUTE = "annihilate:max";
  const SWEEP_RADIUS = 1;
  const SWEEP_SEARCH = 10;
  const MAX_SECONDARIES = 8;
  let capRegistered = false;

  function ensureCap() {
    if (capRegistered) return;
    capRegistered = true;
    api.registerRangedCombatModifier({
      modifyMaxHit(attacker) {
        const cap = attacker?.getAttribute?.(MAX_ATTRIBUTE);
        if (cap == null || !Number.isFinite(cap)) return null;
        return Math.max(0, Math.floor(cap));
      },
      modifyAttackRoll() {
        return null;
      },
    });
  }

  function reach(origin, mobile) {
    const at = mobile.getLocation();
    const size = Math.max(1, mobile.getSize?.() ?? 1);
    const dx = Math.max(0, at.getX() - origin.getX(), origin.getX() - (at.getX() + size - 1));
    const dy = Math.max(0, at.getY() - origin.getY(), origin.getY() - (at.getY() + size - 1));
    return Math.max(dx, dy);
  }

  function inSweep(character, target) {
    const areas = api.getAreaManager();
    return areas.inMulti(character) && areas.inMulti(target);
  }

  function secondaries(character, target) {
    const area = character.getPrivateArea?.() ?? null;
    const origin = target.getLocation();
    const found = [];
    const seen = new Set();
    const consider = (candidate) => {
      if (!candidate || seen.has(candidate) || candidate === character || candidate === target) return;
      if ((candidate.getPrivateArea?.() ?? null) !== area) return;
      seen.add(candidate);
      found.push(candidate);
    };
    for (const npc of World.getNpcsNear(origin, SWEEP_SEARCH, area) ?? []) consider(npc);
    World.getPlayers()?.forEach?.(consider);
    return found
      .filter((candidate) => CombatFactory.canAttackSecondaryTarget(character, target, candidate, SWEEP_RADIUS))
      .sort((a, b) => {
        const gap = reach(origin, a) - reach(origin, b);
        if (gap !== 0) return gap;
        const al = a.getLocation();
        const bl = b.getLocation();
        return al.getX() - bl.getX() || al.getY() - bl.getY() || (a.getIndex?.() ?? 0) - (b.getIndex?.() ?? 0);
      })
      .slice(0, MAX_SECONDARIES);
  }

  class DragonCrossbowCombatMethod extends RangedCombatMethod {
    start(character, target) {
      CombatSpecial.drain(character, DRAIN);
      super.start(character, target);
    }

    hits(character, target) {
      ensureCap();
      const primary = super.hits(character, target);
      if (!character.isPlayer?.() || !inSweep(character, target)) return primary;
      const ceiling = PluginManager.modifyRangedMaxHit(
        character,
        target,
        DamageFormulas.sourceMaxHit(character, CombatType.RANGED),
      );
      let max = Number.isFinite(ceiling) ? Math.max(0, Math.floor(ceiling)) : 0;
      const delay = primary[0]?.getDelay?.() ?? 0;
      const extras = [];
      for (const candidate of secondaries(character, target)) {
        max = Math.floor((max * 80) / 100);
        character.setAttribute(MAX_ATTRIBUTE, max);
        try {
          extras.push(new PendingHit(character, candidate, this, delay));
        } finally {
          character.setAttribute(MAX_ATTRIBUTE, null);
        }
      }
      return primary.concat(extras);
    }

    handleAfterHitEffects(hit) {
      if (hit.isAccurate()) {
        hit.getTarget().performGraphic(IMPACT_GRAPHIC);
      }
    }
  }

  api.registerCombatSpecial({
    id: "dragon_crossbow",
    itemIds: [ItemIdentifiers.DRAGON_CROSSBOW],
    drainAmount: DRAIN,
    strengthMultiplier: 1,
    accuracyMultiplier: 1,
    traits: { hitCount: 1, damageMultiplier: 1.2, enchantedBoltEffectChanceMultiplier: 0 },
    combatMethod: new DragonCrossbowCombatMethod(),
  });
};
