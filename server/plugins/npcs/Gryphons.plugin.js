"use strict";

/**
 * Ordinary gryphons' knockback (https://oldschool.runescape.wiki/w/Gryphon, docs/gryphons.md):
 * between ordinary melee attacks, a player with under 30 kg equipped is thrown up to 3 tiles and
 * hurt through Protect from Melee; at 30 kg or more the gryphon is stunned instead, and clicking
 * it within 2 ticks shoves it back a tile and makes the next attack free of attack delay. Unlike
 * the Shellbane and dire gryphons, it does nothing to a player who misses that chance (Wiki).
 * The dire gryphon, their superior (https://oldschool.runescape.wiki/w/Dire_gryphon), needs 40 kg, throws
 * whoever misses the chance after all, and without a tortugan shield worn its melee is devastating.
 * Troubled Tortugans' lair Gryphon (15009) has the ordinary knockback (Wiki: Troubled_Tortugans,
 * "Tracking the attacker"); inside a private area (its quest lair) a throw or shove never leaves it.
 * The same Wiki section says standing next to a wall with Protect from Melee on avoids all damage, so
 * its throw does none when a wall stops it on the first step and the prayer is on at the hit (Ours:
 * "next to a wall" read as a throw that cannot move the player at all; no recording shows it).
 */
const Knockback = require("./gryphons/Knockback.Gryphons");

const { knockback, dire } = Knockback.DATA;

let core = null;

/** Per gryphon: ordinary attacks left before the knockback, its stun, the counter's free attack and who it warned. */
const gryphons = new WeakMap();

const randomInt = ([min, max]) => min + Math.floor(Math.random() * (max - min + 1));

function stateOf(npc, kind) {
  let state = gryphons.get(npc);
  if (!state) gryphons.set(npc, state = { attacksLeft: randomInt(kind.attacksBetween), stun: null, freeAttack: null, warned: null });
  return state;
}

/** Inside the player's private area (a quest lair), if they are in one. */
function insideArea(player) {
  const area = player.getPrivateArea?.();
  return (tile) => !area || area.getBoundaries().some((boundary) => boundary.inside(tile));
}

/**
 * Thrown from the gryphon's own (south-west) tile, not the middle of its body (recorded); the hit is a tick later.
 * The lair Gryphon's throw against a wall does nothing to a player praying Protect from Melee (see above).
 */
function throwPlayer(npc, player, method, kind, message) {
  const at = npc.getLocation();
  const centre = [at.getX(), at.getY()];
  const from = player.getLocation().clone();
  const againstWall = npc.getId() === core.NpcIdentifiers.GRYPHON_3
    && (from.getX() !== centre[0] || from.getY() !== centre[1]) && Knockback.landing(core, from, centre).to.equals(from);
  Knockback.throwBack(core, player, { centre, allowed: insideArea(player), message });
  // Queued now, it would be dropped while the player is between tiles.
  Knockback.nextTick(core, () => {
    if (!player.isRegistered()) return;
    const guarded = againstWall && core.PrayerHandler.isActivated(player, core.PrayerHandler.PROTECT_FROM_MELEE);
    core.CombatFactory.addPendingHit(new core.PendingHit(npc, player, method, {
      delay: 0, damage: guarded ? 0 : randomInt(kind.damage), rollAccuracy: false, handleAfterHitEffects: false, bypassProtectionPrayer: true,
    }));
  });
}

/** The tortugan shield is worn on the back. */
const wearsShield = (player) => player.getEquipment().get(core.Equipment.CAPE_SLOT)?.getId() === core.ItemIdentifiers.TORTUGAN_SHIELD;

function combatMethod(kind) {
  const { MeleeCombatMethod, PendingHit } = core;
  return class GryphonCombatMethod extends MeleeCombatMethod {
    start(npc, target) {
      super.start(npc, target);
      this.special = null;
      if (!target.isPlayer?.()) return;
      const state = stateOf(npc, kind);
      const player = target.getAsPlayer();
      if (kind === dire && state.stun) {
        // Its first attack after the stun: not countered, so the player is thrown after all (Wiki).
        const missed = state.stun.player === player;
        state.stun = null;
        if (missed) {
          this.special = "throw";
          throwPlayer(npc, player, this, kind, dire.missedMessage);
          return;
        }
      }
      if (state.attacksLeft-- > 0) {
        this.unshielded = kind === dire && !wearsShield(player);
        if (this.unshielded && state.warned !== player) {
          state.warned = player;
          player.sendMessage(dire.devastatingMessage);
        }
        return;
      }
      state.attacksLeft = randomInt(kind.attacksBetween);
      if (Knockback.wornWeight(core, player) >= kind.weight) {
        this.special = "stun";
        const now = core.World.getProcessCycle();
        state.stun = { player, until: now + kind.stunTicks, nextAttack: now + this.attackSpeed(npc) };
        Knockback.showStun(core, npc, player);
        // As soon as the stun is over, as the Shellbane gryphon (recorded), unless the counter puts it off.
        if (kind === dire) npc.getCombat().setAttackDelay(kind.stunTicks + 1);
        return;
      }
      this.special = "throw";
      throwPlayer(npc, player, this, kind);
    }

    hits(npc, target) {
      if (this.special) return [];
      if (!this.unshielded) return super.hits(npc, target);
      return [new PendingHit(npc, target, this, { damage: randomInt([0, dire.unshieldedMax]), bypassProtectionPrayer: true })];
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
  const now = core.World.getProcessCycle();
  if (state?.stun?.player !== player || now > state.stun.until) return;
  npc.getCombat().extendAttackDelay(state.stun.nextAttack - now);
  state.stun = null;
  state.freeAttack = player;
  Knockback.shove(core, npc, player, insideArea(player));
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
  description: "Ordinary gryphons' knockback (and Troubled Tortugans' lair Gryphon's): every few attacks a player under 30 kg equipped is thrown up to 3 tiles and hurt; a heavier one leaves the gryphon stunned, and clicking it then shoves it back for an attack free of attack delay. The dire gryphon's needs 40 kg and throws whoever doesn't click it in time, and its melee is far worse without a tortugan shield.",
  members: true,
  register(api) {
    core = api.core;
    const { GRYPHON, GRYPHON_2, GRYPHON_3, DIRE_GRYPHON } = api.core.NpcIdentifiers;
    // GRYPHON_3 (15009) is the quest lair's; the Shellbane gryphons (14860, 15010) are bosses/shellbane's.
    api.registerNpcCombatMethodProvider([GRYPHON, GRYPHON_2, GRYPHON_3], combatMethod(knockback), { singleton: false });
    api.registerNpcCombatMethodProvider([DIRE_GRYPHON], combatMethod(dire), { singleton: false });
    api.onNpcAttackOption(counter);
    api.onAttackTiming(freeAttackTiming);
    api.onCustomEvent("combat:attack-started", spendFreeAttack);
  },
};
