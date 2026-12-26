const { CombatMethod } = require("../../src/main/typescript/elvarg/game/content/combat/method/CombatMethod");
const { CombatType } = require("../../src/main/typescript/elvarg/game/content/combat/CombatType");
const { PendingHit } = require("../../src/main/typescript/elvarg/game/content/combat/hit/PendingHit");
const { Projectile } = require("../../src/main/typescript/elvarg/game/model/Projectile");
const { Animation } = require("../../src/main/typescript/elvarg/game/model/Animation");
const { Graphic } = require("../../src/main/typescript/elvarg/game/model/Graphic");
const { Misc } = require("../../src/main/typescript/elvarg/util/Misc");
const { NpcIdentifiers } = require("../../src/main/typescript/elvarg/util/NpcIdentifiers");
const {
  resolveChromaticDragonfireDamage,
  sendDragonfireMessages,
  initDragonfireProtectionCoreAccess,
} = require("../combat/DragonfireProtection");

const idsForFamilies = (families) => Object.entries(NpcIdentifiers)
  .filter(([name, id]) =>
    Number.isInteger(id) && families.some((family) => name === family || name.startsWith(`${family}_`)))
  .map(([, id]) => id);

// Normal-world rev 243, 198fb8ae4fd04782aea349c34375fb6b: both attack styles
// for 265 at 12737-12761, 266 at 12247-12259 and 268 at 11967-11987.
// 267: db1de8c79abf40dcbc4a6e81251646b3 at 2150-2206 and
// 7540d1398ade4e04aee69237b00be6fd at 3614-3682 (normal, rev 243).
const RECORDED_BLUE_IDS = [
  NpcIdentifiers.BLUE_DRAGON, NpcIdentifiers.BLUE_DRAGON_2,
  NpcIdentifiers.BLUE_DRAGON_3, NpcIdentifiers.BLUE_DRAGON_4,
];
const STANDARD_DRAGON_IDS = idsForFamilies([
  "GREEN_DRAGON",
  "BLUE_DRAGON",
  "RED_DRAGON",
  "BLACK_DRAGON",
  "LAVA_DRAGON",
  "REANIMATED_DRAGON",
  "FROST_DRAGON",
]).filter(id => !RECORDED_BLUE_IDS.includes(id));
const BRUTAL_DRAGON_IDS = idsForFamilies([
  "BRUTAL_GREEN_DRAGON",
  "BRUTAL_BLUE_DRAGON",
  "BRUTAL_RED_DRAGON",
  "BRUTAL_BLACK_DRAGON",
]);
const Specials = require("./Specials.Dragons");

const METALLIC_DRAGON_IDS = idsForFamilies([
  "BRONZE_DRAGON",
  "IRON_DRAGON",
  "STEEL_DRAGON",
  "MITHRIL_DRAGON",
  "ADAMANT_DRAGON",
  "RUNE_DRAGON",
]);

// dragon_attack and dragon_head_attack: the same sound (408) with either, and the damage shows on the swing's own tick.
const DRAGON_MELEE_ANIMATION = new Animation(80);
const DRAGON_HEAD_ATTACK_ANIMATION = new Animation(91);
// Picked anew for each attack, half and half (normal worlds): blue 80 7,549 times and 91 7,457 (31 recordings, 243/974039
// t16685 and t16689), green 675 and 679 (5, 911465), reanimated 26 and 20 (2, 1672). After one blue attack the next was
// the same animation 7,062 times and the other 6,978. Red (80 6 times, 91 8), black (5 and 9) and lava dragons (4 and 10,
// in another mode) were seen less, but play both and fit the same split. The scrambled red dragon only plays 80 (29 of 29).
const EITHER_BITE_IDS = new Set(idsForFamilies([
  "BLUE_DRAGON", "GREEN_DRAGON", "REANIMATED_DRAGON", "RED_DRAGON", "BLACK_DRAGON", "LAVA_DRAGON",
]).filter((id) => id !== NpcIdentifiers.RED_DRAGON_9));
// Bronze, iron and steel dragons were never seen with 80: 4,202 of 4,202 (12 recordings, 911554, 974433).
const HEAD_BITE_IDS = new Set(idsForFamilies(["BRONZE_DRAGON", "IRON_DRAGON", "STEEL_DRAGON"]));
function biteAnimation(id) {
  const head = HEAD_BITE_IDS.has(id) || (EITHER_BITE_IDS.has(id) && Misc.randomInclusive(0, 1) === 1);
  return head ? DRAGON_HEAD_ATTACK_ANIMATION : DRAGON_MELEE_ANIMATION;
}
// Normal world, rev 243, 9d2729d2b4e6440a9ecc7e8781d5c267 (970004) and a916d5c954c6446296b251aa6bdfc54e (970002):
// the brutal green (2918) and brutal mithril (2919) dragons make four attacks, each with a launch sound to the
// target on the swing's own tick and the animation that goes with it:
//   breath  anim 81,   sound 3750 (t6449, t6453, t6462, t6466; 194 of 194, never with 408)
//   melee   anim 80,   sound 408  (3 of 3, beside the player)
//   magic   anim 6722, sound 408, projectile 136, start 51, end 75 + 5 a tile from the dragon's centre
//   ranged  anim 6722, sound 408, projectile 16 (mithril only), same flight
// Hits land 3 ticks after a cast up to 115 cycles out and 4 after a longer one. Wiki (Mithril dragon): beside the
// player 60% melee / 40% magic, otherwise 60% ranged / 40% magic, and a ranged or magic pick is a dragonfire 20% of
// the time (about 21% of the recorded swings from range); magic and magical ranged max 18. A brutal green
// dragon only casts magic from range (Wiki: melee if the player is close).
const RECORDED_IDS = new Set([NpcIdentifiers.BRUTAL_GREEN_DRAGON, NpcIdentifiers.MITHRIL_DRAGON]);
const CAST_ANIMATION = new Animation(6722);
const CAST_MAX_HIT = 18;
const CAST_PROJECTILES = { magic: 136, ranged: 16 };
const CAST_PROJECTILE_START = 51;
const CAST_FLIGHT = { delay: 75, perTile: 5 };
const ATTACK_SOUND = 408;
const BREATH_SOUND = 3750;
const DRAGONFIRE_ANIMATION = new Animation(81);
const DRAGONFIRE_PROJECTILE_ID = 393;
const DRAGONFIRE_IMPACT_GFX = new Graphic(1);
const DRAGONFIRE_DELAY = 40;
const DRAGONFIRE_MAX_HIT = 50;
// Dragons whose breath is weaker than a grown one's. Wiki (Red dragon (Scrambled!)): max hit 10.
const WEAKER_BREATH_MAX_HITS = new Map([[NpcIdentifiers.RED_DRAGON_9, 10]]);

// Breath lands 5 + 10 cycles a tile after launch, and hits when it does: a flat 40 -> 55
// crossed a long-range dragon's 8 tiles in a third of a second, with the hit a tick early.
const dragonfireEnd = (character, target) => Projectile.arrivalCycles(character, target, DRAGONFIRE_DELAY + 5, 10);

class DragonCombatMethod extends CombatMethod {
  constructor({ longRange = false, prayerProtects = true } = {}) {
    super();
    this.longRange = longRange;
    this.prayerProtects = prayerProtects;
    this.useDragonfire = false;
    this.recordedStyle = null;
    this.currentAttackType = CombatType.MELEE;
  }

  start(character, target) {
    this.selectAttack(character, target);
    this.launchSelected(character, target);
    if (this.recordedStyle && target?.isRegistered?.()) {
      Specials.launchSound(target, { id: this.recordedStyle === "breath" ? BREATH_SOUND : ATTACK_SOUND });
    }
  }

  playsOwnAttackSound() {
    return this.recordedStyle !== null;
  }

  /** Plays the bite or sends the breath that selectAttack chose. */
  launchSelected(character, target) {
    if (this.recordedStyle === "magic" || this.recordedStyle === "ranged") {
      character.performAnimation(CAST_ANIMATION);
      Projectile.createProjectile(
        character,
        target,
        CAST_PROJECTILES[this.recordedStyle],
        CAST_PROJECTILE_START,
        this.castEnd(character, target),
        17.5,
        31
      ).withAngle(16).withProgress(128).sendProjectile();
      return;
    }
    if (this.useDragonfire) {
      character.performAnimation(DRAGONFIRE_ANIMATION);
      this.sendDragonfire(character, target);
      return;
    }
    character.performAnimation(biteAnimation(character.getId?.()));
  }

  castEnd(character, target) {
    return Projectile.arrivalCycles(character, target, CAST_FLIGHT.delay, CAST_FLIGHT.perTile);
  }

  /** The breath's projectile; a dragon recorded with its own (Specials.Dragons.js) overrides it. */
  sendDragonfire(character, target) {
    Projectile.createProjectile(
      character,
      target,
      DRAGONFIRE_PROJECTILE_ID,
      DRAGONFIRE_DELAY,
      dragonfireEnd(character, target),
      31,
      43
    ).sendProjectile();
  }

  /** Ticks until the breath lands, to go with sendDragonfire. */
  dragonfireLandTicks(character, target) {
    return Projectile.ticksToLand(dragonfireEnd(character, target));
  }

  attackSpeed() {
    return 4;
  }

  attackDistance() {
    return this.longRange ? 8 : 1;
  }

  type() {
    return this.currentAttackType;
  }

  hits(character, target) {
    if (this.recordedStyle === "magic" || this.recordedStyle === "ranged") {
      // 970002/970004: a cast ending at 115 cycles or less shows its splat 3 ticks on, a later one 4.
      const delay = this.castEnd(character, target) <= 115 ? 3 : 4;
      const hit = new PendingHit(character, target, this, delay);
      // The generic roll has the NPC's melee-sized maximum (mithril 28); the Wiki's cast maximum is 18.
      hit.setTotalDamage(hit.isAccurate() ? Misc.randomInclusive(0, CAST_MAX_HIT) : 0);
      return [hit];
    }
    if (!this.useDragonfire) {
      return [new PendingHit(character, target, this, 1)];
    }

    const hit = new PendingHit(character, target, this, {
      delay: this.dragonfireLandTicks(character, target),
      rollAccuracy: false,
    });

    if (target.isPlayer()) {
      const player = target.getAsPlayer();
      const dragonfire = resolveChromaticDragonfireDamage(character, player, {
        maxHit: WEAKER_BREATH_MAX_HITS.get(character.getId?.()) ?? DRAGONFIRE_MAX_HIT,
        prayerProtects: this.prayerProtects,
      });
      hit.setTotalDamage(dragonfire.damage);
      // The resolver above already applied the prayer (or ignored it for metallic
      // dragons); generic impact protection must not reduce the custom breath twice.
      hit.markProtectionBypassed();
      sendDragonfireMessages(player, dragonfire.messages);
    } else {
      hit.setTotalDamage(0);
    }

    return [hit];
  }

  handleAfterHitEffects(hit) {
    if (!this.useDragonfire) {
      return;
    }
    const target = hit?.getTarget?.();
    target?.performGraphic?.(DRAGONFIRE_IMPACT_GFX);
  }

  finished() {
  }

  /** The recorded attack for 2918 and 2919 (see RECORDED_IDS); null for every other dragon. */
  rollRecorded(character, target) {
    const id = character?.getId?.();
    if (!RECORDED_IDS.has(id) || target?.isPlayer?.() !== true) return null;
    const close = (character.calculateDistance?.(target) ?? 99) <= 1;
    const mithril = id === NpcIdentifiers.MITHRIL_DRAGON;
    if (close) {
      if (!mithril) return Misc.randomInclusive(0, 5) === 0 ? "breath" : "melee";
      if (Misc.randomInclusive(0, 99) < 60) return "melee";
    } else if (mithril && Misc.randomInclusive(0, 99) < 60) {
      if (Misc.randomInclusive(0, 99) < 20) return "breath";
      return "ranged";
    }
    return Misc.randomInclusive(0, 99) < 20 ? "breath" : "magic";
  }

  selectAttack(character, target) {
    const recorded = this.rollRecorded(character, target);
    if (recorded) {
      this.recordedStyle = recorded;
      this.useDragonfire = recorded === "breath";
      this.currentAttackType = recorded === "melee" ? CombatType.MELEE
        : recorded === "ranged" ? CombatType.RANGED : CombatType.MAGIC;
      return;
    }
    this.recordedStyle = null;
    const distance = character?.calculateDistance?.(target) ?? 99;
    const canUseDragonfire =
      !!character &&
      !!target &&
      target.isPlayer?.() === true &&
      (this.longRange || distance <= 1);

    this.useDragonfire =
      canUseDragonfire &&
      ((this.longRange && distance > 1) || Misc.randomInclusive(0, 5) === 0);
    this.currentAttackType = this.useDragonfire
      ? CombatType.MAGIC
      : CombatType.MELEE;
  }
}

// The generic attack table picks a sound without knowing which style was rolled.
class RecordedBlueDragonCombatMethod extends DragonCombatMethod {
  playsOwnAttackSound() {
    return true;
  }

  start(character, target) {
    super.start(character, target);
    if (!target?.isRegistered?.()) return;
    Specials.launchSound(target, { id: this.useDragonfire ? 3750 : 408 });
  }
}

class BrutalDragonCombatMethod extends DragonCombatMethod {
  constructor() {
    super({ longRange: true });
  }
}

class MetallicDragonCombatMethod extends DragonCombatMethod {
  constructor() {
    super({ longRange: true, prayerProtects: false });
  }
}

// Adamant and rune dragons have their own ranged, magic and specials (Specials.Dragons.js).
const SPECIALS_DRAGON_IDS = Specials.dragonIds();
const PLAIN_METALLIC_DRAGON_IDS = METALLIC_DRAGON_IDS.filter((id) => !SPECIALS_DRAGON_IDS.includes(id));
const AdamantRuneDragonCombatMethod = Specials.createMethod(MetallicDragonCombatMethod);

module.exports = {
  name: "Dragons",
  description: "Gives standard, brutal and metallic dragons their melee and dragonfire attacks, with long range for brutal and metallic ones, and adamant and rune dragons their ranged, magic and special attacks (poison bolts, sparks, Blood Forfeit, Life Leech).",
  register(api) {
    initDragonfireProtectionCoreAccess(api);
    Specials.init(api);
    api.registerNpcCombatMethodProvider(
      STANDARD_DRAGON_IDS,
      DragonCombatMethod,
      { singleton: false }
    );
    api.registerNpcCombatMethodProvider(
      BRUTAL_DRAGON_IDS,
      BrutalDragonCombatMethod,
      { singleton: false }
    );
    api.registerNpcCombatMethodProvider(
      PLAIN_METALLIC_DRAGON_IDS,
      MetallicDragonCombatMethod,
      { singleton: false }
    );
    api.registerNpcCombatMethodProvider(
      SPECIALS_DRAGON_IDS,
      AdamantRuneDragonCombatMethod,
      { singleton: false }
    );
    api.registerNpcCombatMethodProvider(
      RECORDED_BLUE_IDS,
      RecordedBlueDragonCombatMethod,
      { singleton: false }
    );
  },
};
