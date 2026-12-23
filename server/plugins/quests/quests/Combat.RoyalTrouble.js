"use strict";

/**
 * Royal Trouble's Giant Sea Snake (1101). Beside it the player is struck; anywhere else on the ledge the snake
 * spits at them, and it never leaves its tile. rsprox 227/00091 (ticks 21869, 21873, 21877) and a second recording
 * of revision 227: an attack every 4 ticks, a strike's hit with it and the spit's a tick after, and a poison that
 * starts at 9.
 * Accuracy and the maximum of 14 are its definition's; either protection prayer stops its own style (Wiki).
 */
const { LEVEL_TOO_LOW } = require("../../skills/slayer/Combat.Slayer");

const STRIKE_ANIM = 4040;
const SPIT_ANIM = 4041;
const ATTACK_SOUND = 791; // both
const SPIT = { id: 676, start: 32, end: 52, startHeight: 23, endHeight: 31, angle: 16, progress: 64, landsAfter: 1 };
const SPIT_DISTANCE = 10;
/** Ticks from its landing on its tile to its first attack (both recordings). */
const RISE_TICKS = 6;
/** Five severity points for each damage of the first hit, 9 (the recordings' poison varp: 45). */
const POISON_SEVERITY = 45;

let core;

function init(api) {
  core = api.core;
}

const isSnake = (mobile) => Boolean(mobile?.isNpc?.()) && mobile.getId() === core.NpcIdentifiers.GIANT_SEA_SNAKE;

function canAttack(event) {
  const { attacker, target } = event;
  if (!attacker?.isPlayer?.() || !isSnake(target)) return;
  if (attacker.getSkillManager().getCurrentLevel(core.Skill.SLAYER) >= 40) return;
  event.allow = false;
  event.message = LEVEL_TOO_LOW;
}

function combatClass(api) {
  const { Animation, CombatMethod, CombatRange, CombatType, PendingHit, Projectile } = core;

  return class GiantSeaSnakeCombat extends CombatMethod {
    constructor() {
      super();
      this.style = CombatType.RANGED;
    }

    type() {
      return this.style;
    }

    attackDistance() {
      return SPIT_DISTANCE;
    }

    playsOwnAttackSound() {
      return true;
    }

    start(snake, target) {
      const beside = CombatRange.canReach(snake, api.getCombatFactory().MELEE_COMBAT, target);
      this.style = beside ? CombatType.MELEE : CombatType.RANGED;
      snake.performAnimation(new Animation(beside ? STRIKE_ANIM : SPIT_ANIM));
      if (target.isPlayer?.()) target.getPacketSender().sendSoundEffect(ATTACK_SOUND, 1, 0, 255);
      if (beside) return;
      Projectile.createProjectile(snake, target, SPIT.id, SPIT.start, SPIT.end, SPIT.startHeight, SPIT.endHeight)
        .withSource(null)
        .withAngle(SPIT.angle)
        .withProgress(SPIT.progress)
        .sendProjectile();
    }

    hits(snake, target) {
      return [new PendingHit(snake, target, this, this.style === CombatType.MELEE ? 0 : SPIT.landsAfter)];
    }

    finished() {}
  };
}

/** The snake has just come up: it attacks once it has risen. */
function rise(snake) {
  snake.getCombat?.().setAttackDelay(RISE_TICKS);
}

/** "combat:npc-poison": the shared roll, at the snake's own strength. */
function poison(event) {
  if (isSnake(event.attacker)) event.severity = POISON_SEVERITY;
}

function attach(api) {
  api.onCanAttack(canAttack);
  api.registerNpcCombatMethodProvider([core.NpcIdentifiers.GIANT_SEA_SNAKE], combatClass(api), { singleton: false });
  api.onCustomEvent("combat:npc-poison", poison);
}

module.exports = { init, attach, rise, canAttack };
