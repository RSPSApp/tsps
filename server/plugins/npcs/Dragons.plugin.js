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

const DRAGON_MELEE_ANIMATION = new Animation(80);
// Normal world, rev 243: 9d2729d2b4e6440a9ecc7e8781d5c267 t6449/6453
// (brutal green) and t6462/6466 (mithril). Also a916d5c954c6446296b251aa6bdfc54e t5996.
// Only the breath is evidenced here. Leave melee to the ordinary attack table.
const RECORDED_BREATH_IDS = new Set([NpcIdentifiers.BRUTAL_GREEN_DRAGON, NpcIdentifiers.MITHRIL_DRAGON]);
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
    this.recordedBreath = false;
    this.currentAttackType = CombatType.MELEE;
  }

  start(character, target) {
    this.selectAttack(character, target);
    this.launchSelected(character, target);
    this.recordedBreath = this.useDragonfire && RECORDED_BREATH_IDS.has(character.getId?.());
    if (this.recordedBreath && target?.isRegistered?.()) Specials.launchSound(target, { id: 3750 });
  }

  playsOwnAttackSound() {
    return this.recordedBreath;
  }

  /** Plays the bite or sends the breath that selectAttack chose. */
  launchSelected(character, target) {
    if (this.useDragonfire) {
      character.performAnimation(DRAGONFIRE_ANIMATION);
      this.sendDragonfire(character, target);
      return;
    }
    character.performAnimation(DRAGON_MELEE_ANIMATION);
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

  selectAttack(character, target) {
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
