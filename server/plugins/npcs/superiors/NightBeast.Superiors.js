"use strict";

/**
 * The night beast: a cast to begin with, then melee whenever it can get beside its target and casts when it can't,
 * and now and then three volleys over the 3x3 round its target that take a third of the hitpoints they have left.
 */
const CloseIn = require("../CloseIn");
const Common = require("./Common.Superiors");
const { nightBeast: data } = require("../data/superior-slayer-monsters.json");

/** Night beast -> { cast: whether it has made its first attack, ordinary: attacks left before its special, volleys: left to throw }. */
const states = new WeakMap();
/** Volleys on their way to a player's hitpoints. */
const volleyHits = new WeakSet();

function stateOf(npc) {
  if (!states.has(npc)) states.set(npc, { cast: false, ordinary: Common.roll(data.ordinary), volleys: 0 });
  return states.get(npc);
}

function throwVolley(npc, player) {
  const { HitDamage, HitMask, Location, Projectile } = Common.core();
  const at = player.getLocation().clone();
  const shot = { ...data.magic, endHeight: data.special.endHeight };
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      Common.shoot(npc, new Location(at.getX() + dx, at.getY() + dy, at.getZ()), shot, data.special.end);
    }
  }
  Common.later(Projectile.ticksToLand(data.special.end), () => {
    const to = player.getLocation();
    const under = to.getZ() === at.getZ() && Math.abs(to.getX() - at.getX()) <= 1 && Math.abs(to.getY() - at.getY()) <= 1;
    if (!under || !Common.stillFighting(npc, player)) return;
    const hit = new HitDamage(third(player), HitMask.RED).setSource(npc).markAttack();
    volleyHits.add(hit);
    player.getCombat().getHitQueue().addPendingDamage([hit]);
  });
}

/** A third of what they have left, rounded down, so it can't kill (Wiki, Mod Ash 12 September 2025). */
const third = (player) => Math.floor(player.getHitpoints() / data.special.share);

/** "combat:damage-apply": other damage of the same tick may have come off first (venom, say). */
function volleyLands({ target, hit }) {
  if (volleyHits.has(hit)) hit.setDamage(Math.min(hit.getDamage(), third(target)));
}

function combatMethod() {
  const { CombatMethod, CombatType, Misc, PendingHit, Projectile } = Common.core();
  return class NightBeastCombatMethod extends CombatMethod {
    constructor(npc = null) {
      super();
      this.npc = npc;
      this.style = null;
      this.attack = null;
    }

    type() {
      if (this.style != null) return this.style;
      const target = this.npc?.getCombat().getTarget();
      if (!target) return CombatType.MELEE;
      const { cast, volleys } = stateOf(this.npc);
      return !cast || volleys > 0 || CloseIn.cannotCloseIn(Common.core(), this.npc, target) ? CombatType.MAGIC : CombatType.MELEE;
    }

    attackDistance() {
      return this.type() === CombatType.MAGIC ? data.range : 1;
    }

    start(npc, target) {
      this.style = this.type();
      const state = stateOf(npc);
      Common.play(npc, data.anim);
      if (state.volleys > 0) {
        this.style = CombatType.MAGIC;
        throwVolley(npc, target);
        state.volleys -= 1;
        if (state.volleys > 0) npc.getCombat().setAttackDelay(data.special.between);
        return;
      }
      state.cast = true;
      if (this.style === CombatType.MAGIC) this.cast(npc, target);
      else this.attack = { delay: 0 };
      if (!target.isPlayer() || --state.ordinary > 0) return;
      Object.assign(state, { ordinary: Common.roll(data.ordinary), volleys: data.special.volleys });
      npc.getCombat().setAttackDelay(data.special.pause);
    }

    cast(npc, target) {
      const { magic } = data;
      const end = magic.end + magic.perTile * Common.tilesAway(npc, target);
      Common.shoot(npc, target, magic, end);
      this.attack = { delay: Projectile.ticksToLand(end), damage: Misc.getRandom(magic.max) };
    }

    hits(npc, target) {
      return this.attack ? [new PendingHit(npc, target, this, this.attack)] : [];
    }
  };
}

module.exports = { combatMethod, volleyLands, states };
