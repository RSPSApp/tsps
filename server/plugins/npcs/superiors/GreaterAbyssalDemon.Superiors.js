"use strict";

/**
 * The greater abyssal demon: an abyssal demon's melee, and now and then four teleports round its target, a tick
 * apart, with a hit each time that always lands. It never teleports otherwise (Wiki).
 */
const Common = require("./Common.Superiors");
const { greaterAbyssalDemon: data } = require("../data/superior-slayer-monsters.json");

const SIDES = [[1, 0], [0, 1], [-1, 0], [0, -1]];

/** Demon -> { ordinary: attacks left before the teleports, teleports: left in this run, due: the tick of the next }. */
const states = new WeakMap();
const now = () => Common.core().World.getProcessCycle();

function stateOf(npc) {
  if (!states.has(npc)) states.set(npc, { ordinary: Common.roll(data.ordinary), teleports: 0, due: 0 });
  return states.get(npc);
}

/** In the middle of its teleports. They come one a tick: a target out of its reach for one ends them. */
const teleporting = (npc) => {
  const state = states.get(npc);
  return state?.teleports > 0 && now() <= state.due;
};

/** A side of the target it can stand on, another than it is on (rec 96: four different tiles beside the player). */
function otherSide(npc, target) {
  const { Location, Misc, RegionManager } = Common.core();
  const at = target.getLocation();
  const area = target.getPrivateArea();
  const open = SIDES.map(([dx, dy]) => new Location(at.getX() + dx, at.getY() + dy, at.getZ()))
    .filter((tile) => !tile.equals(npc.getLocation()) && !RegionManager.blocked(tile, area)
      && RegionManager.canMove(at.getX(), at.getY(), tile.getX(), tile.getY(), at.getZ(), 1, 1, area));
  return open.length ? open[Misc.getRandom(open.length - 1)] : null;
}

function combatMethod() {
  const { MeleeCombatMethod, CombatType, PendingHit, Graphic } = Common.core();
  return class GreaterAbyssalDemonCombatMethod extends MeleeCombatMethod {
    constructor(npc = null) {
      super();
      this.npc = npc;
      this.started = false;
      this.teleported = false;
    }

    /** Between teleports it only needs its target in sight; every hit is melee's. */
    type() {
      return !this.started && this.npc && teleporting(this.npc) ? CombatType.RANGED : CombatType.MELEE;
    }

    attackDistance(npc) {
      return !this.started && this.npc && teleporting(this.npc) ? data.range : super.attackDistance(npc);
    }

    start(npc, target) {
      this.teleported = teleporting(npc);
      this.started = true;
      const state = stateOf(npc);
      super.start(npc, target);
      Common.sound(target, data.sound);
      if (!this.teleported) {
        // The teleports only begin from beside its target, a tick after an attack that got there.
        if (!target.isPlayer() || --state.ordinary > 0) return;
        Object.assign(state, { ordinary: Common.roll(data.ordinary), teleports: data.teleports, due: now() + 1 });
        npc.getCombat().setAttackDelay(1);
        return;
      }
      state.teleports -= 1;
      state.due = now() + 1;
      const tile = otherSide(npc, target);
      // In view, so the player's own hits on it go on, as recorded.
      if (tile) npc.telejump(tile);
      npc.performGraphic(new Graphic(data.graphic));
      Common.sound(target, data.teleportSound);
      if (state.teleports > 0) npc.getCombat().setAttackDelay(1);
    }

    hits(npc, target) {
      return [new PendingHit(npc, target, this, this.teleported ? { delay: 0, rollAccuracy: false } : 0)];
    }
  };
}

module.exports = { combatMethod, states };
