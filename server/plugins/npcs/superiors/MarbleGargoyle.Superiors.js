"use strict";

/**
 * The marble gargoyle: melee or a shot rock beside its target, the rock from further off (it doesn't walk in), and
 * now and then a slow grey ball at the tile its target stands on that traps whoever is still there in stone.
 */
const CloseIn = require("../CloseIn");
const Common = require("./Common.Superiors");
const { marbleGargoyle: data } = require("../data/superior-slayer-monsters.json");

/** Marble gargoyle -> ordinary attacks left before its next ball. */
const untilBall = new WeakMap();

function ordinaryAttacks() {
  const weights = Object.entries(data.ordinaryWeights);
  let at = Math.random() * weights.reduce((sum, [, weight]) => sum + weight, 0);
  return Number(weights.find(([, weight]) => (at -= weight) < 0)[0]);
}

/** The ball lands on the tile, not the player: a step off it is enough (Wiki). */
function throwBall(npc, player, method) {
  const { ball } = data;
  const tile = player.getLocation().clone();
  Common.play(npc, ball.anim);
  Common.shoot(npc, tile, ball);
  npc.getCombat().setAttackDelay(ball.nextAttack);
  Common.later(Common.core().Projectile.ticksToLand(ball.end), () => {
    if (Common.stillFighting(npc, player) && player.getLocation().equals(tile)) trap(npc, player, method);
  });
}

function trap(npc, player, method) {
  const { ball } = data;
  const { CombatFactory, Graphic, Misc, PendingHit, TimerKey } = Common.core();
  player.performGraphic(new Graphic(ball.graphic));
  Common.sound(player, ...ball.sound);
  // The stone before it leaves nobody immune: the Grotesque Guardians', with the same message, traps again 6 and 7 ticks
  // on (rsprox.net 1754 tick 6637, 1150 tick 6826).
  player.getTimers().cancel(TimerKey.FREEZE_IMMUNITY);
  CombatFactory.freezeTicks(player, ball.freezeTicks, data.message, npc);
  CombatFactory.addPendingHit(new PendingHit(npc, player, method, { delay: 0, damage: Misc.getRandom(ball.max), rollAccuracy: false }));
}

/** One per attack. Ranged until an attack picks its style, so it stands where it is and shoots. */
function combatMethod() {
  const { CombatMethod, CombatType, Misc, PendingHit } = Common.core();
  return class MarbleGargoyleCombatMethod extends CombatMethod {
    constructor() {
      super();
      this.style = CombatType.RANGED;
      this.attack = null;
    }

    type() {
      return this.style;
    }

    attackDistance() {
      return data.range;
    }

    start(npc, target) {
      const left = untilBall.get(npc) ?? ordinaryAttacks();
      Common.sound(target, data.sound);
      if (left === 0 && target.isPlayer()) {
        untilBall.set(npc, ordinaryAttacks());
        this.style = CombatType.MAGIC;
        throwBall(npc, target, this);
        return;
      }
      untilBall.set(npc, Math.max(0, left - 1));
      Common.play(npc, data.anim);
      if (CloseIn.inMelee(Common.core(), npc, target) && Math.random() < data.meleeChance) {
        this.style = CombatType.MELEE;
        this.attack = { delay: 0 };
        return;
      }
      const { ranged } = data;
      const end = ranged.end + ranged.perTile * Common.tilesAway(npc, target);
      Common.shoot(npc, target, ranged, end);
      this.attack = { delay: Math.floor(end / 30), damage: Misc.getRandom(ranged.max) };
    }

    hits(npc, target) {
      return this.attack ? [new PendingHit(npc, target, this, this.attack)] : [];
    }
  };
}

module.exports = { combatMethod, untilBall };
