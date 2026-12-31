/**
 * Galvek's ordinary attacks in Dragon Slayer II (docs/galvek.md): the quest fight and the Pool of Dreams
 * rematch share them, as they share his specials in DragonSlayerII.Quest.js.
 *
 * No recording of the fight exists, so this follows the OSRS Wiki (Galvek) and the cache. Before this,
 * Galvek had no combat method of his own, so the fallback gave him the definition's first attack type
 * (slash) for every phase: he only ever swung in melee, however far away the player stood. The Wiki's
 * infobox gives every form Slash, Ranged, Magic and Dragonfire (max hit 28, dragonfire apart), the
 * cache NPC definitions carry attack 632, magic 160 and ranged 246 for all four forms, and the phase
 * texts name the styles per phase (fire: melee and magic; air: ranged and magic at random; water:
 * ranged much more commonly; earth: dragonfire, almost always after a successful bind).
 *
 * Ours, as no source gives them: how often each style is picked (the weights below, guided by those
 * phase texts), the spit and breath projectiles (galvek_fire_proj for both, the only travel graphic
 * the cache names for him apart from his specials'), the flying forms' ranged and magic cast (they
 * have no spit animation in the cache's lists, so they use galvek_flight_breath), the breath's split
 * between its orange and pink variants (half and half), and the pink breath's maxima (the Wiki's
 * dragonfire table read as 66 orange and 51 pink unprotected). His defence returning to its base
 * value on the phase II transition is the quest plugin's transformation, not this method's.
 */
const { resolveChromaticDragonfireDamage, sendDragonfireMessages, initDragonfireProtectionCoreAccess } =
  require("../../combat/DragonfireProtection");

const STYLE = Object.freeze({ MELEE: "melee", RANGED: "ranged", MAGIC: "magic", DRAGONFIRE: "dragonfire" });
/** Cache forms: 8095 galvek_fire, 8097 galvek_wind (air), 8096 galvek_water, 8098 galvek_earth. */
const PHASE_OF_FORM = Object.freeze({ 8095: 0, 8097: 1, 8096: 2, 8098: 3 });
const FLYING_FORMS = new Set([8096, 8097]);
const GALVEK_IDS = Object.freeze(Object.keys(PHASE_OF_FORM).map(Number));
const ANIM = Object.freeze({
  grounded: Object.freeze({ melee: 7900, dragonfire: 7901, cast: 7914 }), // galvek_grounded_slash / _breath, galvek_spit
  flying: Object.freeze({ melee: 7905, dragonfire: 7904, cast: 7904 }), // galvek_flight_crunch / _breath
});
const PROJECTILE = 1495; // galvek_fire_proj
const FLIGHT = Object.freeze({ delay: 40, perTile: 10, startHeight: 31, endHeight: 43 }); // the dragons' breath flight
const DRAGONFIRE_MAX = Object.freeze({ orange: 66, pink: 51 }); // ours: the Wiki table's unprotected maxima
const PINK_MESSAGE = "Galvek's purple dragonfire extinguishes your prayers!";
/** Set by DragonSlayerII.Quest.js when his earth special binds the player: his next attack is dragonfire. */
const BIND_DRAGONFIRE_ATTRIBUTE = "galvek:bind-dragonfire";

/** Style weights per phase, beside the player and at range. Dragonfire is last in every table. */
const WEIGHTS = Object.freeze({
  0: { melee: [["melee", 3], ["magic", 3], ["dragonfire", 3]], far: [["magic", 5], ["dragonfire", 4]] },
  1: { melee: [["melee", 1], ["ranged", 3], ["magic", 3], ["dragonfire", 2]], far: [["ranged", 4], ["magic", 3], ["dragonfire", 2]] },
  2: { melee: [["melee", 1], ["ranged", 4], ["magic", 1], ["dragonfire", 2]], far: [["ranged", 5], ["magic", 2], ["dragonfire", 2]] },
  3: { melee: [["melee", 3], ["magic", 2], ["dragonfire", 4]], far: [["magic", 2], ["ranged", 1], ["dragonfire", 5]] },
});

/** His next ordinary style. `roll` is in [0, 1). */
function chooseStyle(phase, canMelee, roll) {
  const table = (WEIGHTS[phase] ?? WEIGHTS[0])[canMelee ? "melee" : "far"];
  const total = table.reduce((sum, [, weight]) => sum + weight, 0);
  let at = roll * total;
  for (const [style, weight] of table) {
    at -= weight;
    if (at < 0) return style;
  }
  return table.at(-1)[0];
}

module.exports = function createGalvekCombat(api) {
  const { Animation, CombatFactory, CombatMethod, CombatRange, CombatType, PendingHit, PrayerHandler, Projectile } = api.core;

  function phaseOf(character) {
    const form = character?.getNpcTransformationId?.() ?? character?.getId?.();
    return PHASE_OF_FORM[form] ?? 0;
  }

  function flightEnd(character, target) {
    return Projectile.arrivalCycles(character, target, FLIGHT.delay, FLIGHT.perTile);
  }

  class GalvekCombatMethod extends CombatMethod {
    constructor() {
      super();
      this.style = STYLE.MELEE;
      this.pink = false;
      this.breath = null;
      this.landTicks = 1;
    }

    type() {
      if (this.style === STYLE.RANGED) return CombatType.RANGED;
      if (this.style === STYLE.MELEE) return CombatType.MELEE;
      return CombatType.MAGIC;
    }

    attackDistance(character) {
      return CombatFactory.RANGED_COMBAT.attackDistance(character);
    }

    start(character, target) {
      const form = character?.getNpcTransformationId?.() ?? character?.getId?.();
      const flying = FLYING_FORMS.has(form);
      const anims = flying ? ANIM.flying : ANIM.grounded;
      if (character.getAttribute?.(BIND_DRAGONFIRE_ATTRIBUTE)) {
        character.setAttribute(BIND_DRAGONFIRE_ATTRIBUTE, false);
        this.style = STYLE.DRAGONFIRE;
      } else {
        const canMelee = CombatRange.canReach(character, CombatFactory.MELEE_COMBAT, target);
        this.style = chooseStyle(phaseOf(character), canMelee, Math.random());
      }
      // The Wiki: one of his two normal dragonfire types is pink and disables prayers on impact.
      this.pink = this.style === STYLE.DRAGONFIRE && Math.random() < 0.5;
      this.breath = null;
      if (this.style === STYLE.MELEE) {
        character.performAnimation(new Animation(anims.melee));
        return;
      }
      character.performAnimation(new Animation(this.style === STYLE.DRAGONFIRE ? anims.dragonfire : anims.cast));
      const end = flightEnd(character, target);
      this.landTicks = Projectile.ticksToLand(end);
      Projectile.createProjectile(character, target, PROJECTILE, FLIGHT.delay, end,
        FLIGHT.startHeight, FLIGHT.endHeight).sendProjectile();
    }

    hits(character, target) {
      if (this.style === STYLE.MELEE) return [new PendingHit(character, target, this, 1)];
      if (this.style !== STYLE.DRAGONFIRE) return [new PendingHit(character, target, this, this.landTicks)];
      const hit = new PendingHit(character, target, this, { delay: this.landTicks, rollAccuracy: false });
      if (!target.isPlayer()) {
        hit.setTotalDamage(0);
        return [hit];
      }
      const player = target.getAsPlayer();
      const breath = resolveChromaticDragonfireDamage(character, player, {
        maxHit: this.pink ? DRAGONFIRE_MAX.pink : DRAGONFIRE_MAX.orange,
      });
      this.breath = breath;
      hit.setTotalDamage(breath.damage);
      // The resolver already applied the player's protection; generic impact protection must not cut it twice.
      hit.markProtectionBypassed();
      sendDragonfireMessages(player, breath.messages);
      return [hit];
    }

    /** The pink breath turns the prayers off as it lands (Wiki), when it actually burns. */
    handleAfterHitEffects(hit) {
      if (this.style !== STYLE.DRAGONFIRE || !this.pink || !(this.breath?.damage > 0)) return;
      const target = hit?.getTarget?.();
      if (!target?.isPlayer?.() || target.getHitpoints() <= 0) return;
      PrayerHandler.deactivatePrayers(target.getAsPlayer());
      target.sendMessage(PINK_MESSAGE);
    }

    finished() {}
  }

  initDragonfireProtectionCoreAccess(api);
  api.registerNpcCombatMethodProvider?.(GALVEK_IDS, GalvekCombatMethod, { singleton: false });

  return {
    createMethod: () => GalvekCombatMethod,
    chooseStyle, STYLE, PHASE_OF_FORM, GALVEK_IDS, ANIM, PROJECTILE, DRAGONFIRE_MAX,
    BIND_DRAGONFIRE_ATTRIBUTE, PINK_MESSAGE, WEIGHTS,
  };
};
