/**
 * Contact!'s Giant Scarab and the Scarab Mage it summons, as RSProx capture 106029 (rev 242) plays them
 * (ticks 2456-2536):
 *
 * - The Giant Scarab (797) attacks every four ticks with contact_boss_attack (5457), synth 741: out of
 *   reach it fires contact_scarab_ranged (2081, start 21, end 56, angle 6, progress 128) from its centre
 *   tile, the hit two ticks later; beside it, the Wiki's stab attack (no capture shows one).
 * - The Scarab Mage (799) casts every fifteen ticks: contact_offensive_spell (5443) with spot anim 984
 *   (height 96) on itself and area sound 178, projectile 986 (start 50, end 60, angle 251, progress 56)
 *   and, on the target, spot anim 985 and area sound 1460, both 60 cycles out.
 *
 * Heights are the engine's quarter units: the capture's 134/124 and 60/30 are as close as x4 allows.
 */
const BOSS_NPC_ID = 797;
const MAGE_NPC_ID = 799;

const BOSS_ATTACK_ANIM = 5457;
const BOSS_ATTACK_SOUND = 741;
const BOSS_PROJECTILE = 2081;
const BOSS_PROJECTILE_START = 21;
const BOSS_PROJECTILE_END = 56;

const MAGE_ATTACK_ANIM = 5443;
const MAGE_CAST_GRAPHIC = 984;
const MAGE_PROJECTILE = 986;
const MAGE_IMPACT_GRAPHIC = 985;
const MAGE_CAST_SOUND = 178;
const MAGE_IMPACT_SOUND = 1460;
const MAGE_PROJECTILE_START = 50;
const MAGE_PROJECTILE_END = 60;
const SOUND_RANGE = 10;

/** Whether `target` stands next to `npc`'s footprint, square-on (melee reach). */
function inMeleeReach(npc, target) {
  const at = npc.getLocation();
  const to = target.getLocation();
  if (at.getZ() !== to.getZ()) return false;
  const size = Math.max(1, npc.getSize?.() ?? 1);
  const dx = Math.max(0, at.getX() - to.getX(), to.getX() - (at.getX() + size - 1));
  const dy = Math.max(0, at.getY() - to.getY(), to.getY() - (at.getY() + size - 1));
  return dx + dy === 1;
}

function createContactBoss(api) {
  const { Animation, CombatMethod, CombatType, Graphic, PendingHit, Projectile } = api.core;

  class GiantScarabCombat extends CombatMethod {
    constructor() {
      super();
      this.style = CombatType.RANGED;
      this.landing = Projectile.ticksToLand(BOSS_PROJECTILE_END);
    }

    type() {
      return this.style;
    }

    attackDistance() {
      return 8;
    }

    playsOwnAttackSound() {
      return true;
    }

    start(character, target) {
      this.style = inMeleeReach(character, target) ? CombatType.MELEE : CombatType.RANGED;
      character.performAnimation(new Animation(BOSS_ATTACK_ANIM));
      if (target.isPlayer?.()) target.getPacketSender().sendSoundEffect(BOSS_ATTACK_SOUND, 1, 0, 255);
      if (this.style === CombatType.MELEE) return;
      Projectile.createProjectile(character, target, BOSS_PROJECTILE, BOSS_PROJECTILE_START, BOSS_PROJECTILE_END, 34, 31)
        .withSource(null)
        .withAngle(6)
        .withProgress(128)
        .sendProjectile();
    }

    hits(character, target) {
      return [new PendingHit(character, target, this, this.style === CombatType.MELEE ? 1 : this.landing)];
    }

    finished() {}
  }

  class ScarabMageCombat extends CombatMethod {
    type() {
      return CombatType.MAGIC;
    }

    attackDistance() {
      return 10;
    }

    playsOwnAttackSound() {
      return true;
    }

    start(character, target) {
      character.performAnimation(new Animation(MAGE_ATTACK_ANIM));
      character.performGraphic(Graphic.atHeight(MAGE_CAST_GRAPHIC, 96));
      Projectile.createProjectile(character, target, MAGE_PROJECTILE, MAGE_PROJECTILE_START, MAGE_PROJECTILE_END, 15, 8)
        .withAngle(251)
        .withProgress(56)
        .sendProjectile();
      target.performGraphic(Graphic.delayed(MAGE_IMPACT_GRAPHIC, MAGE_PROJECTILE_END, 0));
      if (!target.isPlayer?.()) return;
      const from = character.getLocation();
      const to = target.getLocation();
      target.getPacketSender()
        .sendAreaSound(MAGE_CAST_SOUND, from.getX(), from.getY(), from.getZ(), 1, 0, SOUND_RANGE)
        .sendAreaSound(MAGE_IMPACT_SOUND, to.getX(), to.getY(), to.getZ(), 1, MAGE_PROJECTILE_END, SOUND_RANGE);
    }

    hits(character, target) {
      return [new PendingHit(character, target, this, Projectile.ticksToLand(MAGE_PROJECTILE_END))];
    }

    finished() {}
  }

  return { GiantScarabCombat, ScarabMageCombat };
}

function registerContactBoss(api) {
  const { GiantScarabCombat, ScarabMageCombat } = createContactBoss(api);
  api.registerNpcCombatMethodProvider([BOSS_NPC_ID], GiantScarabCombat, { singleton: false });
  api.registerNpcCombatMethodProvider([MAGE_NPC_ID], ScarabMageCombat, { singleton: false });
}

module.exports = registerContactBoss;
module.exports._test = { createContactBoss, inMeleeReach, BOSS_NPC_ID, MAGE_NPC_ID };
