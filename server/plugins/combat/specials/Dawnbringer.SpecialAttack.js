/**
 * Pulsate, the Dawnbringer's special (Wiki: Dawnbringer): 35% energy, "inflicting 75-150 hitpoints of damage" on
 * Verzik Vitur's shield, always a successful hit. Only her first phase allows it (Verzik.TheatreOfBlood.js answers
 * "combat-special:can-use"; her room also sends the cast's line).
 *
 * Captured (rsprox.net 553, 554, 1764, 1833, 1837 and five more, Leagues V; 3285, 3299, Grid Master): the cast is the
 * staff's own, human_castwave_staff (1167) with synth sound 178, in the special's colours: dawnbringer_casting_spec
 * (1546, height 92) on the caster, dawnbringer_projectile_spec (1547) on the staff's flight (start 51, end 46 + 10 a
 * tile, angle 16, progress 64, heights 92 -> 60), dawnbringer_impact_spec (1548, height 60) and area sound 1460 (range
 * 10) with the cast, delayed to the projectile's end. The hit lands ceil(end / 30) ticks after the cast, as the
 * staff's does. On Leagues V it costs 35% (65 specials) and the next cast is 4 ticks later.
 */
const { ticksFor, hitDelayFor, IMPACT_SOUND_RANGE } = require("../../items/PoweredStaff");
const Dawnbringer = require("../../items/Dawnbringer.plugin");

module.exports = function registerDawnbringerSpecialAttack(api) {
  const { Animation, CombatMethod, CombatSpecial, CombatType, Graphic, ItemIdentifiers, PendingHit, Sound, Sounds } = api.core;

  const DRAIN = 35;
  const ATTACK_SPEED = 4;
  const MAXIMUM_DAMAGE = 150;
  const MINIMUM_DAMAGE_MULTIPLIER = 75 / MAXIMUM_DAMAGE;
  const LOOK = { casting: 1546, projectile: 1547, impact: 1548 }; // dawnbringer_*_spec

  class DawnbringerCombatMethod extends CombatMethod {
    type() {
      return CombatType.MAGIC;
    }

    canAttack(character, target) {
      const request = { specialId: "dawnbringer", attacker: character, target, allow: false };
      api.emitCustomEvent("combat-special:can-use", request);
      return request.allow === true;
    }

    start(character, target) {
      CombatSpecial.drain(character, DRAIN);
      character.performAnimation(new Animation(Dawnbringer.LOOK.animation));
      character.performGraphic(new Graphic(LOOK.casting, 0, Dawnbringer.LOOK.castHeight));
      Sounds.sendSound(character, new Sound(Dawnbringer.LOOK.castSound, 1, 0, 0));
      Dawnbringer.flight(api.core, character, target, LOOK.projectile).sendProjectile();
      const end = Dawnbringer.flightEnd(api.core, character, target);
      target.performGraphic(new Graphic(LOOK.impact, end, Dawnbringer.LOOK.impactHeight));
      const at = target.getLocation?.();
      if (at) {
        Sounds.playAreaSound({
          soundId: Dawnbringer.LOOK.impactSound, x: at.getX(), y: at.getY(), level: at.getZ(), delay: end, radius: IMPACT_SOUND_RANGE,
        });
      }
    }

    hits(character, target) {
      const delay = hitDelayFor(api.core, target, ticksFor(Dawnbringer.flightEnd(api.core, character, target)));
      return [new PendingHit(character, target, this, delay)];
    }

    attackSpeed() {
      return ATTACK_SPEED;
    }

    attackDistance(character) {
      return Dawnbringer.attackDistance(character);
    }
  }

  api.registerCombatSpecial({
    id: "dawnbringer",
    itemIds: [ItemIdentifiers.DAWNBRINGER],
    drainAmount: DRAIN,
    strengthMultiplier: 1,
    accuracyMultiplier: 1,
    traits: {
      hitCount: 1,
      guaranteedHit: true,
      rollAttackType: "magic",
      damageType: "magic",
      // A magic special's max hit is the selected spell's unless it names its source (DamageFormulas.sourceHitBounds):
      // without it Pulsate rolled against no spell and always hit 1.
      maximumHitSource: "magic",
      maxHitOverride: MAXIMUM_DAMAGE,
      minimumDamageMultiplier: MINIMUM_DAMAGE_MULTIPLIER,
      maximumDamageMultiplier: 1,
    },
    combatMethod: new DawnbringerCombatMethod(),
  });
};
