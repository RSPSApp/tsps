"use strict";

/**
 * Ordinary gryphons' knockback (https://oldschool.runescape.wiki/w/Gryphon, docs/gryphons.md):
 * between ordinary melee attacks, a player with under 30 kg equipped is thrown up to 3 tiles and
 * hurt through Protect from Melee; at 30 kg or more the gryphon is stunned instead, and clicking
 * it within 2 ticks shoves it back a tile and makes the next attack free of attack delay. Unlike
 * the Shellbane and dire gryphons, it does nothing to a player who misses that chance (Wiki).
 */
const Knockback = require("./gryphons/Knockback.Gryphons");

const { knockback } = Knockback.DATA;

let core = null;

/** Per gryphon: ordinary attacks left before the knockback, its stun and the counter's free attack. */
const gryphons = new WeakMap();

const randomInt = ([min, max]) => min + Math.floor(Math.random() * (max - min + 1));

function stateOf(npc) {
  let state = gryphons.get(npc);
  if (!state) gryphons.set(npc, state = { attacksLeft: randomInt(knockback.attacksBetween), stun: null, freeAttack: null });
  return state;
}

function combatMethod() {
  const { MeleeCombatMethod, PendingHit } = core;
  return class GryphonCombatMethod extends MeleeCombatMethod {
    start(npc, target) {
      super.start(npc, target);
      this.special = null;
      if (!target.isPlayer?.()) return;
      const state = stateOf(npc);
      if (state.attacksLeft-- > 0) return;
      state.attacksLeft = randomInt(knockback.attacksBetween);
      const player = target.getAsPlayer();
      if (Knockback.wornWeight(core, player) >= knockback.weight) {
        this.special = "stun";
        state.stun = { player, until: core.World.getProcessCycle() + knockback.stunTicks };
        Knockback.showStun(core, npc, player);
        return;
      }
      this.special = "throw";
      // Recorded: away from the gryphon's own (south-west) tile, not the middle of its body.
      const at = npc.getLocation();
      Knockback.throwBack(core, player, { centre: [at.getX(), at.getY()] });
      // The hit comes a tick later; queued now, it would be dropped while the player is between tiles.
      Knockback.nextTick(core, () => {
        if (!player.isRegistered()) return;
        core.CombatFactory.addPendingHit(new PendingHit(npc, player, this, {
          delay: 0, damage: randomInt(knockback.damage), rollAccuracy: false, handleAfterHitEffects: false, bypassProtectionPrayer: true,
        }));
      });
    }

    hits(npc, target) {
      return this.special ? [] : super.hits(npc, target);
    }

    /** The throw and the brace have the player's own animation. */
    playsBlockAnimation() {
      return !this.special;
    }
  };
}

/** Clicking the stunned gryphon: it is shoved back and the player's next attack on it is free. */
function counter({ player, npc }) {
  const state = gryphons.get(npc);
  if (state?.stun?.player !== player || core.World.getProcessCycle() > state.stun.until) return;
  state.stun = null;
  state.freeAttack = player;
  Knockback.shove(core, npc, player);
}

function hasFreeAttack(attacker, target) {
  return target?.isNpc?.() === true && gryphons.get(target.getAsNpc())?.freeAttack === attacker;
}

function freeAttackTiming(event) {
  if (hasFreeAttack(event.attacker, event.target)) event.ignoreDelay = true;
}

function spendFreeAttack({ attacker, target }) {
  if (hasFreeAttack(attacker, target)) gryphons.get(target.getAsNpc()).freeAttack = null;
}

module.exports = {
  name: "Gryphons",
  description: "Ordinary gryphons' knockback: every few attacks a player under 30 kg equipped is thrown up to 3 tiles and hurt; a heavier one leaves the gryphon stunned, and clicking it then shoves it back for an attack free of attack delay.",
  members: true,
  register(api) {
    core = api.core;
    const { GRYPHON, GRYPHON_2 } = core.NpcIdentifiers;
    api.registerNpcCombatMethodProvider([GRYPHON, GRYPHON_2], combatMethod(), { singleton: false });
    api.onNpcAttackOption(counter);
    api.onAttackTiming(freeAttackTiming);
    api.onCustomEvent("combat:attack-started", spendFreeAttack);
  },
};
