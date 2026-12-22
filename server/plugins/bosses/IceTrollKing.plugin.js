/**
 * The Ice Troll King, the boss of The Fremennik Isles (https://oldschool.runescape.wiki/w/Ice_Troll_King).
 * The Wiki gives him "all three Combat styles" and a special:
 * - melee (crush), max 21, with the troll punch (troll_attack);
 * - Magic, max 11, "similar to Ice Barrage": it freezes the player, and Protect from Magic stops it;
 * - Ranged, max 7, a thrown rock (cache: fris_trollking_throw_left_arm with the
 *   fris_trollking_ice_rock launch/travel graphics). A Neitiznot shield cuts it "from 7 to 2";
 * - the special, max 16, knocks the player backwards. Protect from Magic or Protect from Missiles
 *   negates it, and against Protect from Melee he uses it every time ("can be done repeatedly").
 * "When attacking from afar, the Ice Troll King uses only its ranged attack" (The Fremennik Isles).
 *
 * Not on the Wiki, so estimates here: how he picks among his attacks up close (evenly), the
 * freeze length (Ice Barrage's, the Wiki's own comparison), the knockback's 5 tiles and slide
 * (Obor's captured troll flyback), and the Magic attack's look (the throw animation and Ice
 * Barrage's impact graphic; the cache has no separate Magic animation or graphic for him).
 * Also estimates, or readings of the Wiki:
 * - The Fremennik Isles says he knocks back "for as long as you have [Protect from Melee]
 *   activated or if you run out of prayer". Only the first half is modelled: with no prayer
 *   left he still picks evenly. The sentence may only mean nothing negates the knockback then.
 * - His accuracy comes from the Wiki's stats (Ranged 1, +0): about 2.6% of rocks hit a player
 *   with 40 Defence in rune and the Neitiznot shield, against about 12% for his Magic. The Wiki
 *   calls his Ranged less accurate than his Magic, which this keeps, but its strategy of killing
 *   him from afar with 3-5 rings of recoil suggests rocks land more often than that.
 * - Protect from Magic or Missiles against the knockback is read in his turn, before the
 *   player's clicks that tick; his other attacks' damage reads the prayer after them.
 * The plugin also applies the shield to the ice troll females' and thrower trolls' rocks.
 * rsprox 243/970784 (not public) has one fight with him: see quests/fremennikisles/King.FremennikIsles.js for the scenes
 * round it. His combat here is not taken from it yet. rsprox.net/api/search has no public capture of him (NPC 5822, 6294,
 * 6356: 0 results); 3026 has the frenzied ice trolls (5823, 5824) but not him.
 * The Nightmare Zone copies (6294, 6356) keep the plain melee attack: the Wiki's trivia says the
 * Nightmare Zone version "only attacks using melee".
 */
const ObstacleRunner = require("../skills/agility/ObstacleRunner.Agility");

const MAX_HIT = Object.freeze({ melee: 21, magic: 11, ranged: 7, rangedShielded: 2, special: 16 });
/** Ice Barrage's freeze (CombatSpells.ICE_BARRAGE); the Wiki likens his Magic attack to it. */
const FREEZE_TICKS = 32;
const KNOCKBACK_TILES = 5;
/** Client cycles of the slide's start and end, as Obor's captured troll flyback. */
const KNOCKBACK_CYCLES = [20, 40];

const Attack = { MELEE: "melee", MAGIC: "magic", RANGED: "ranged", SPECIAL: "special" };
const CLOSE_ATTACKS = [Attack.MELEE, Attack.MAGIC, Attack.RANGED, Attack.SPECIAL];

const SEQ = { punch: 284, throw: 5779, flyback: 12212 }; // troll_attack, fris_trollking_throw_left_arm, human_troll_flyback_withsound
const SPOTANIM = { rockLaunch: 1022, rockTravel: 1023, iceImpact: 369 }; // fris_trollking_ice_rock_launch/_travel, Ice Barrage impact

const SHIELD_SLOT = 5;
/** canMoveIsBlocked's directions for a straight step. */
const STEP_DIRECTION = { "0,1": 1, "-1,0": 3, "1,0": 4, "0,-1": 6 };
const FACING = { "0,1": "north", "-1,0": "west", "1,0": "east", "0,-1": "south" };

/**
 * His next attack. `canMelee` is whether he can reach the player for melee now; `protectMelee`
 * whether they pray Protect from Melee; `roll` is in [0, 1).
 */
function chooseAttack(canMelee, protectMelee, roll) {
  if (!canMelee) return Attack.RANGED;
  if (protectMelee) return Attack.SPECIAL;
  return CLOSE_ATTACKS[Math.min(CLOSE_ATTACKS.length - 1, Math.floor(roll * CLOSE_ATTACKS.length))];
}

/** Ranged max hit: 2 through a Neitiznot shield, 7 otherwise (Wiki). */
function rangedMaxHit(shieldId, neitiznotShieldId) {
  return shieldId === neitiznotShieldId ? MAX_HIT.rangedShielded : MAX_HIT.ranged;
}

/** The other trolls whose thrown rocks a Neitiznot shield blunts (Wiki, Neitiznot shield; Mod Ash). */
const ROCK_THROWERS = new Set(["Ice troll female", "Frenzied ice troll female", "Thrower troll", "Thrower Troll"]);

/** Mod Ash: the shield changes the damage roll of their rocks to 0-2, so the cap is at the roll. */
function shieldedRockMaxHit(core) {
  return (attacker, target, maxHit) => {
    if (!attacker?.isNpc?.() || !target?.isPlayer?.()) return null;
    if (!ROCK_THROWERS.has(attacker.getAsNpc().getDefinition()?.getName?.())) return null;
    return target.getEquipment().get(SHIELD_SLOT)?.getId?.() === core.ItemIdentifiers.NEITIZNOT_SHIELD
      ? Math.min(maxHit, MAX_HIT.rangedShielded) : null;
  };
}

/** Protect from Magic or Protect from Missiles negates the knockback (Wiki). */
function specialNegated(protectMagic, protectMissiles) {
  return protectMagic || protectMissiles;
}

function combatClass(api) {
  const { Animation, Graphic, CombatMethod, CombatType, PendingHit, Projectile, CombatRange, ItemIdentifiers, Location, Task, TaskManager } = api.core;
  const PrayerHandler = api.getPrayerHandler();
  const CombatFactory = api.getCombatFactory();
  const RegionManager = api.getRegionManager();

  const praying = (target, prayer) => target.isPlayer?.() && PrayerHandler.isActivated(target.getAsPlayer(), prayer);

  /** Up to 5 tiles straight away from him, stopping at a wall. */
  function knockbackPath(npc, target) {
    const at = npc.getLocation();
    const size = npc.getSize?.() ?? 2;
    const to = target.getLocation();
    const cx = at.getX() + (size - 1) / 2;
    const cy = at.getY() + (size - 1) / 2;
    const horizontal = Math.abs(to.getX() - cx) >= Math.abs(to.getY() - cy);
    const dx = horizontal ? Math.sign(to.getX() - cx) || 1 : 0;
    const dy = horizontal ? 0 : Math.sign(to.getY() - cy) || 1;
    const direction = STEP_DIRECTION[`${dx},${dy}`];
    let tile = to.clone();
    let moved = 0;
    while (moved < KNOCKBACK_TILES && RegionManager.canMoveIsBlocked(tile, direction, target.getPrivateArea())) {
      tile = new Location(tile.getX() + dx, tile.getY() + dy, tile.getZ());
      moved++;
    }
    return { tile, moved, facing: FACING[`${-dx},${-dy}`] };
  }

  function knockBack(npc, target) {
    if (!target.isPlayer?.() || ObstacleRunner.isBusy(target)) return false;
    const { tile, moved, facing } = knockbackPath(npc, target);
    const [start, end] = KNOCKBACK_CYCLES;
    if (moved === 0) {
      target.performAnimation(new Animation(SEQ.flyback, start));
      return true;
    }
    ObstacleRunner.run({ player: target }, [
      { move: [tile.getX(), tile.getY()], anim: SEQ.flyback, delay: start, speed: [start, end], dir: facing, ticks: 2 },
    ], { onFinish: () => TaskManager.submit(new ReengageTask(npc, target)) });
    return true;
  }

  /**
   * The slide lands in the task phase, so in his own turn that tick the player still awaits
   * placement, is no valid target and his combat lets go. A tick later the player is placed and he
   * takes them back up on his usual pace; the lair is single-way, so aggression would not.
   */
  class ReengageTask extends Task {
    constructor(npc, target) {
      super(1, npc, false);
      this.npc = npc;
      this.target = target;
    }

    execute() {
      const { npc, target } = this;
      if (target.isRegistered() && npc.isRegistered() && npc.getHitpoints() > 0 && npc.getCombat().getTarget() == null) {
        npc.getCombat().attack(target);
      }
      this.stop();
    }
  }

  /**
   * His Magic hit. The engine reads the victim's protection prayer once, on the attack tick in the
   * victim's turn (CombatFactory.applyProtectionPrayer); the freeze follows that same read, so a
   * prayer switched on or off between the attack and the landing changes neither.
   */
  class IceHit extends PendingHit {
    markImpactProtectionApplied() {
      if (!this.hasAppliedImpactProtection()) {
        this.prayerProtected = !this.bypassesProtectionPrayer()
          && PrayerHandler.isProtecting(this.getTarget(), this.getProtectionType());
      }
      super.markImpactProtectionApplied();
    }
  }

  class IceTrollKingCombatMethod extends CombatMethod {
    constructor() {
      super();
      // Not melee: the reach check runs before start(), which picks the real attack.
      this.attack = Attack.RANGED;
      this.negated = false;
      this.knocked = false;
    }

    type() {
      if (this.attack === Attack.MAGIC) return CombatType.MAGIC;
      if (this.attack === Attack.RANGED) return CombatType.RANGED;
      return CombatType.MELEE;
    }

    attackDistance(character) {
      return CombatFactory.RANGED_COMBAT.attackDistance(character);
    }

    playsBlockAnimation() {
      return !this.knocked;
    }

    start(character, target) {
      const canMelee = CombatRange.canReach(character, CombatFactory.MELEE_COMBAT, target);
      this.attack = chooseAttack(canMelee, praying(target, PrayerHandler.PROTECT_FROM_MELEE), Math.random());
      this.negated = false;
      this.knocked = false;
      switch (this.attack) {
        case Attack.MELEE:
          character.performAnimation(new Animation(SEQ.punch));
          return;
        case Attack.SPECIAL:
          character.performAnimation(new Animation(SEQ.punch));
          this.negated = specialNegated(
            praying(target, PrayerHandler.PROTECT_FROM_MAGIC), praying(target, PrayerHandler.PROTECT_FROM_MISSILES));
          if (!this.negated) this.knocked = knockBack(character, target);
          return;
        case Attack.MAGIC:
          character.performAnimation(new Animation(SEQ.throw));
          return;
        default:
          character.performAnimation(new Animation(SEQ.throw));
          character.performGraphic(new Graphic(SPOTANIM.rockLaunch));
          Projectile.createProjectile(
            character, target, SPOTANIM.rockTravel, 40, Projectile.arrivalCycles(character, target), 43, 31,
          ).sendProjectile();
      }
    }

    hits(character, target) {
      switch (this.attack) {
        case Attack.MELEE: {
          const hit = new PendingHit(character, target, this, 1);
          CombatFactory.applyStyleDamage(hit, MAX_HIT.melee);
          return [hit];
        }
        case Attack.SPECIAL: {
          if (this.negated) return [new PendingHit(character, target, this, { delay: 1, damage: 0, rollAccuracy: false, handleAfterHitEffects: false })];
          const hit = new PendingHit(character, target, this, 1);
          // Protect from Melee does not stop it (Wiki); only the knockback's own prayers do.
          CombatFactory.applyStyleDamage(hit, MAX_HIT.special, { bypassProtectionPrayer: true });
          return [hit];
        }
        case Attack.MAGIC: {
          const hit = new IceHit(character, target, this, 2);
          CombatFactory.applyStyleDamage(hit, MAX_HIT.magic);
          return [hit];
        }
        default: {
          const hit = new PendingHit(character, target, this, Projectile.arrivalTicks(character, target));
          const shield = target.isPlayer?.() ? target.getAsPlayer().getEquipment().get(SHIELD_SLOT)?.getId?.() : -1;
          CombatFactory.applyStyleDamage(hit, rangedMaxHit(shield, ItemIdentifiers.NEITIZNOT_SHIELD));
          return [hit];
        }
      }
    }

    /**
     * The Magic attack's ice lands with the hit; Protect from Magic stops it (Wiki), read when the
     * damage read it (IceHit), not again on landing.
     */
    handleAfterHitEffects(hit) {
      if (this.attack !== Attack.MAGIC || !hit?.isAccurate?.() || hit.prayerProtected) return;
      const target = hit.getTarget();
      if (!target) return;
      target.performGraphic(new Graphic(SPOTANIM.iceImpact));
      CombatFactory.freezeTicks(target, FREEZE_TICKS, null, hit.getAttacker(), "ice");
    }

    // Choosing in start() leaves nothing to carry from one attack to the next.
    finished() {}
  }

  return IceTrollKingCombatMethod;
}

module.exports = {
  name: "IceTrollKing",
  description: "The Ice Troll King (The Fremennik Isles): melee, a freezing Magic attack, thrown rocks and the knockback special.",
  members: true,
  register(api) {
    api.registerNpcCombatMethodProvider([api.core.NpcIdentifiers.ICE_TROLL_KING], combatClass(api), { singleton: false });
    api.registerRangedCombatModifier({ modifyMaxHit: shieldedRockMaxHit(api.core), modifyAttackRoll: () => null });
  },
  _test: { shieldedRockMaxHit, chooseAttack, rangedMaxHit, specialNegated, Attack, MAX_HIT },
};
