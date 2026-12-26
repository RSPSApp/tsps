"use strict";

/**
 * Cave horrors and their superior, the cave abomination (docs/slayer.md, "Cave horrors"): magical melee, and a scream.
 * Trailblazer Reloaded's bloodthirsty abomination is "a variant of the cave abomination" (Wiki) and fights as it does.
 *
 * - Unless a witchwood icon is worn, every attack is the scream: it always hits for a tenth of the
 *   player's base Hitpoints level (rounded down), whatever their armour, and only Protect from
 *   Melee stops it. The horror plays its howl, the player the steam-head animation, on the tick
 *   the hit lands, every 4 ticks.
 * - With the icon the horror picks between a kick (4 ticks) and the scream (5 ticks) at random,
 *   and the scream rolls as a regular attack. The abomination attacks every 4 ticks either way, and
 *   the icon nullifies its scream (Wiki: Cave abomination).
 * - The scream reaches everyone: a player beside the horror who isn't fighting it is hit by it too, even
 *   in a single-way area (Wiki). Ours: it hurts them without starting a fight, so their own fight goes on. Their hit
 *   is settled as it screams, before their clicks of that tick (NPCs go first); the target's is read after them.
 * - A regular attack is magical melee: it rolls accuracy against the player's Magic defence and
 *   is blocked by Protect from Melee (Wiki: Magical melee).
 */
const HOWL_ANIMATION = 4237;
const SCREAM_PLAYER_ANIMATION = 2835;
/** The sound that goes with the howl (recordings 4053 and 4066: on every howl tick, not on a kick). */
const SCREAM_SOUND = 497;
const SCREAM_DAMAGE_DIVISOR = 10;
const ICON_ATTACK_SPEED = { kick: 4, scream: 5 };
/** Without the icon, and the abomination's (Wiki; rsprox 75). */
const ATTACK_SPEED = 4;
const SCREAM_CHANCE_WITH_ICON = 0.5;
const WITCHWOOD_ICON = "Witchwood icon";
/** The cave horrors and abominations, by NpcIdentifiers name (the player SDK's skillMethods reads these and the icon for its `needs`). */
const CAVE_HORRORS = [
  "CAVE_HORROR", "CAVE_HORROR_2", "CAVE_HORROR_3", "CAVE_HORROR_4", "CAVE_HORROR_5", "CAVE_ABOMINATION",
  "BLOODTHIRSTY_ABOMINATION",
];

let core = null;
/** NPC -> whether its next attack is the scream, decided when its attack speed is asked for (icon only). */
const upcoming = new WeakMap();

function init(api) {
  core = api.core;
}

function wearsIcon(player) {
  const amulet = player?.getEquipment?.()?.get?.(core.Equipment.AMULET_SLOT);
  return amulet != null && amulet.getId() > 0 && core.ItemDefinition.forId(amulet.getId())?.getName?.() === WITCHWOOD_ICON;
}

function isPlayer(target) {
  return target?.isPlayer?.() === true;
}

function isAbomination(npc) {
  const { CAVE_ABOMINATION, BLOODTHIRSTY_ABOMINATION } = core.NpcIdentifiers;
  return npc.getId() === CAVE_ABOMINATION || npc.getId() === BLOODTHIRSTY_ABOMINATION;
}

/** The scream's damage: a tenth of the base Hitpoints level, rounded down. */
function screamDamage(player) {
  return Math.floor(player.getSkillManager().getMaxLevel(core.Skill.HITPOINTS) / SCREAM_DAMAGE_DIVISOR);
}

/** The players a scream hits besides its target: beside the horror and not fighting it (Wiki). */
function bystanders(npc, target) {
  const { CombatPosition } = core;
  return npc.getPlayersWithinDistance(npc.getSize() + 1).filter((player) => player !== target
    && player.getHitpoints() > 0 && !player.isUntargetable()
    && player.getLocation().getZ() === npc.getLocation().getZ()
    && CombatPosition.edgeDistance(player, npc) === 1
    && player.getCombat().getTarget() !== npc);
}

function createMethod() {
  const { MeleeCombatMethod, CombatFactory, CombatType, HitDamage, HitMask, PendingHit, Animation, Sounds, Sound } = core;
  return class CaveHorrorCombatMethod extends MeleeCombatMethod {
    constructor() {
      super();
      this.scream = false;
      this.icon = false;
    }

    /** Which attack comes next: without the icon always the scream, with it a coin toss. */
    nextIsScream(npc, target) {
      if (!isPlayer(target)) return false;
      if (!wearsIcon(target)) return true;
      if (!upcoming.has(npc)) upcoming.set(npc, Math.random() < SCREAM_CHANCE_WITH_ICON);
      return upcoming.get(npc);
    }

    attackSpeed(npc) {
      const target = npc.getCombat?.()?.getTarget?.();
      if (!isPlayer(target) || !wearsIcon(target) || isAbomination(npc)) return ATTACK_SPEED;
      return this.nextIsScream(npc, target) ? ICON_ATTACK_SPEED.scream : ICON_ATTACK_SPEED.kick;
    }

    /** A regular attack rolls against Magic defence; the protection prayer stays Protect from Melee. */
    accuracyDefenceType() {
      return CombatType.MAGIC;
    }

    start(npc, target) {
      this.scream = this.nextIsScream(npc, target);
      this.icon = wearsIcon(target);
      upcoming.delete(npc);
      if (!this.scream) {
        super.start(npc, target);
        return;
      }
      npc.performAnimation(new Animation(HOWL_ANIMATION));
      this.screamAt(target);
      for (const player of bystanders(npc, target)) {
        this.screamAt(player);
        const rolled = this.screamHit(npc, player, wearsIcon(player));
        CombatFactory.applyHitTimeDefences(rolled);
        const damage = player.manipulateHit(rolled)?.getTotalDamage();
        if (damage === undefined) continue;
        player.getCombat().getHitQueue().addPendingDamage([new HitDamage(damage, damage > 0 ? HitMask.RED : HitMask.BLUE).markAttack()]);
      }
    }

    screamAt(player) {
      Sounds.sendSound(player, new Sound(SCREAM_SOUND, 1, 0, 0));
      player.performAnimation(new Animation(SCREAM_PLAYER_ANIMATION));
    }

    /** With an icon on, the horror's scream is a regular attack that may miss, and the abomination's does nothing (Wiki). */
    screamHit(npc, target, icon) {
      if (icon && !isAbomination(npc)) return new PendingHit(npc, target, this);
      return new PendingHit(npc, target, this, { damage: icon ? 0 : screamDamage(target.getAsPlayer()), rollAccuracy: false });
    }

    /** The scream plays its own player animation; a block animation would overwrite it. */
    playsBlockAnimation() {
      return !this.scream;
    }

    hits(npc, target) {
      return [this.scream ? this.screamHit(npc, target, this.icon) : new PendingHit(npc, target, this)];
    }
  };
}

function attach(api) {
  const { NpcIdentifiers } = api.core;
  const ids = CAVE_HORRORS.map((key) => NpcIdentifiers[key]);
  api.registerNpcCombatMethodProvider(ids, createMethod(), { singleton: false });
}

module.exports = { init, attach, screamDamage, wearsIcon, WITCHWOOD_ICON, CAVE_HORRORS };
