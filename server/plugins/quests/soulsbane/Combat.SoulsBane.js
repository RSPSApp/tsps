/**
 * How the rift's monsters fight, in the quest and in the training caves after it: their own attack animations and
 * sounds, and the three that also shoot (the recording's projectiles). Heights are the engine's quarter units.
 */
const { NPC } = require("./Common.SoulsBane");

const { TRAINING } = NPC;
const CONFUSION_SHOT = {
  anim: 3818, sound: 385, launch: { id: 636, height: 96 }, projectile: 637, impact: { id: 638, height: 0 },
  start: 51, end: (tiles) => Math.max(90, 75 + 5 * tiles), heights: [24, 31], progress: 64,
};
const HOPELESS_SHOT = {
  sound: 495, projectile: 634, impact: { id: 635, height: 124 }, start: 51, end: (tiles) => Math.max(105, 95 + 5 * tiles), heights: [24, 31], progress: 64, land: 3,
};
const TOLNA_SHOT = {
  anim: 3831, sound: 385, soundDelay: 48, projectile: 640, impact: { id: 641, height: 124 },
  start: 52, end: (tiles) => 42 + 10 * tiles, heights: [81, 31], progress: 192,
};
const TOLNA_BITE = { anim: 3829, sound: 1782 };
const ROOM_REACH = 8;
const CHAMBER_REACH = 16;

/** npc id -> { melee, shot, reach, speed: { melee, shot } }. */
const FIGHTERS = new Map();
const add = (ids, fighter) => [].concat(ids).forEach((id) => FIGHTERS.set(id, fighter));
add([NPC.BEAR, TRAINING.BEAR], { melee: { anim: 4925, sound: 297 } });
add([NPC.UNICORN, TRAINING.UNICORN], { melee: { anim: 6376, sound: 876 } });
add([NPC.RAT, ...TRAINING.RATS], { melee: { anim: 4933, sound: 703 } });
add([NPC.GOBLIN, TRAINING.GOBLIN], { melee: { anim: 6185, sound: 462 } });
add([NPC.REAPER, TRAINING.REAPER], { melee: { anim: 3812, sound: 1778 } });
add(NPC.CONFUSION, { melee: { anim: 3818, sound: 381 }, shot: CONFUSION_SHOT, reach: ROOM_REACH });
add(TRAINING.CONFUSION, { melee: { anim: 3818, sound: 381 } });
add(NPC.HOPELESS[0], { shot: HOPELESS_SHOT, reach: ROOM_REACH });
add(NPC.HOPELESS.slice(1), { melee: { anim: 3823, sound: 492 }, shot: HOPELESS_SHOT, reach: ROOM_REACH, patience: 5 });
add(TRAINING.HOPELESS, { melee: { anim: 3823, sound: 492 } });
// The east head only shoots (every 5, on the Wiki), the south bites every 8 and the north every 3.
add(NPC.HEADS[0], { shot: TOLNA_SHOT, reach: CHAMBER_REACH, speed: { shot: 5 } });
add(NPC.HEADS[1], { melee: TOLNA_BITE, shot: TOLNA_SHOT, reach: CHAMBER_REACH, speed: { melee: 8, shot: 6 } });
add(NPC.HEADS[2], { melee: { ...TOLNA_BITE, spit: { id: 1784, delay: 25 } }, shot: TOLNA_SHOT, reach: CHAMBER_REACH, speed: { melee: 3, shot: 6 } });

const POISONED_BITE = new Set(NPC.CONFUSION);
const CONFUSION_POISON_SEVERITY = 5; // "Poisonous: Yes (1)" on the Wiki

/** Whether `target` stands square-on beside the NPC. */
function inMeleeReach(npc, target) {
  const at = npc.getLocation();
  const to = target.getLocation();
  if (at.getZ() !== to.getZ()) return false;
  const size = Math.max(1, npc.getSize?.() ?? 1);
  const dx = Math.max(0, at.getX() - to.getX(), to.getX() - (at.getX() + size - 1));
  const dy = Math.max(0, at.getY() - to.getY(), to.getY() - (at.getY() + size - 1));
  return dx + dy === 1;
}

function createSoulsBaneCombat(api) {
  const { Animation, CombatMethod, CombatType, Graphic, PendingHit, Projectile, World } = api.core;

  class RiftMonsterCombat extends CombatMethod {
    constructor() {
      super();
      this.shooting = false;
      this.landing = 1;
      this.waitingSince = null;
    }

    fighter(npc) {
      return FIGHTERS.get(npc.getCurrentDefinition?.().getId?.() ?? npc.getId()) ?? FIGHTERS.get(npc.getId());
    }

    type() {
      return this.shooting ? CombatType.RANGED : CombatType.MELEE;
    }

    /** A creature with patience comes up to the player first, and shoots when it cannot for a few ticks. */
    attackDistance(npc) {
      const { melee, shot, reach = 1, patience = 0 } = this.fighter(npc) ?? {};
      if (!shot) return 1;
      const target = npc.getCombat().getTarget?.();
      if (!melee || !patience || !target) return reach;
      if (inMeleeReach(npc, target)) {
        this.waitingSince = null;
        return 1;
      }
      this.waitingSince ??= World.getProcessCycle();
      return World.getProcessCycle() - this.waitingSince >= patience ? reach : 1;
    }

    attackSpeed(npc) {
      const speed = this.fighter(npc)?.speed;
      return (this.shooting ? speed?.shot : speed?.melee) ?? npc.getBaseAttackSpeed();
    }

    playsOwnAttackSound() {
      return true;
    }

    start(npc, target) {
      const { melee, shot } = this.fighter(npc);
      this.shooting = !!shot && (!melee || !inMeleeReach(npc, target));
      const attack = this.shooting ? shot : melee;
      const sender = target.isPlayer?.() ? target.getPacketSender() : null;
      if (attack.anim) npc.performAnimation(new Animation(attack.anim));
      sender?.sendSoundEffect(attack.sound, 1, attack.soundDelay ?? 0, 255);
      if (attack.spit) sender?.sendSoundEffect(attack.spit.id, 1, attack.spit.delay, 255);
      this.landing = 1;
      if (this.shooting) this.shoot(npc, target, shot);
    }

    shoot(npc, target, shot) {
      const end = shot.end(Projectile.flightDistance(Projectile.centreOf(npc), target.getLocation()));
      if (shot.launch) npc.performGraphic(Graphic.atHeight(shot.launch.id, shot.launch.height));
      Projectile.createProjectile(npc, target, shot.projectile, shot.start, end, ...shot.heights)
        .withSource(null).withProgress(shot.progress).sendProjectile();
      target.performGraphic(Graphic.delayed(shot.impact.id, end, shot.impact.height));
      this.landing = shot.land ?? Projectile.ticksToLand(end);
    }

    hits(npc, target) {
      return [new PendingHit(npc, target, this, this.landing)];
    }

    finished() {}
  }

  return RiftMonsterCombat;
}

/** "combat:npc-poison": only a confusion beast's bite poisons, for 1 a hit; its shots never do. */
function poison(request) {
  if (!POISONED_BITE.has(request.attacker?.getId?.())) return;
  if (inMeleeReach(request.attacker, request.target)) request.severity = CONFUSION_POISON_SEVERITY;
  else request.handled = true;
}

function registerSoulsBaneCombat(api) {
  api.registerNpcCombatMethodProvider([...FIGHTERS.keys()], createSoulsBaneCombat(api), { singleton: false });
  api.onCustomEvent("combat:npc-poison", poison);
}

module.exports = registerSoulsBaneCombat;
module.exports._test = { createSoulsBaneCombat, FIGHTERS, inMeleeReach };
