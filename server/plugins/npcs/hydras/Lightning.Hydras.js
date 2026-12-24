"use strict";

/**
 * The colossal hydra's lightning (Wiki, Colossal Hydra): a ball that splits into two currents, which chase the
 * player for a while and paralyse them if they catch up. What it looks like and how fast it goes are the Alchemical
 * Hydra's, recorded (docs/hydras.md).
 */
const values = require("../data/hydras.json").colossal.special;

let core = null;
/** How ../Hydras.plugin.js draws, sounds and times what its hydras do. */
let hydras = null;
let Current = null;

function bind(api, helpers) {
  core = api.core;
  hydras = helpers;
  Current = defineCurrent();
}

/** Both still there to fight: a dead, teleporting, gone or far away player isn't chased, nor by a dead hydra's currents. */
function fighting(npc, player) {
  return npc.isRegistered() && npc.getHitpoints() > 0 && player.isRegistered() && player.getHitpoints() > 0 && !player.isUntargetable()
    && npc.getPrivateArea() === player.getPrivateArea()
    && player.getLocation().isWithinDistance(npc.getLocation(), values.range);
}

function defineCurrent() {
  return class Current extends core.Task {
    constructor(npc, player, tile, delay) {
      super(delay);
      Object.assign(this, { npc, player, tile, shown: 0 });
    }

    execute() {
      const { npc, player } = this;
      if (!fighting(npc, player)) return this.stop();
      this.setDelay(1);
      const at = player.getLocation();
      if (this.shown > 0) this.tile = this.tile.transform(Math.sign(at.getX() - this.tile.getX()), Math.sign(at.getY() - this.tile.getY()));
      this.shown += 1;
      hydras.tileGraphic(npc, values.shock, this.tile);
      hydras.areaSound(npc, values.shockSound, this.tile, 0);
      if (this.tile.equals(at)) this.shock();
      else if (this.shown >= values.lifetime) this.stop();
    }

    shock() {
      const { npc, player } = this;
      this.stop();
      player.getCombat().getHitQueue()
        .addPendingDamage([new core.HitDamage(hydras.randomInt(0, values.max), core.HitMask.RED).setSource(npc).markAttack()]);
      player.sendMessage(values.message);
      player.getTimers().extendOrRegister(core.TimerKey.FREEZE, values.paralyseTicks);
      player.getMovementQueue().reset();
    }
  };
}

/** The ball comes down on the tile its target stands on and splits there `spreadAfter` ticks after the cast. */
function cast(npc, player) {
  const { ball } = values;
  const from = core.Projectile.centreOf(npc);
  const tile = player.getLocation().clone();
  const end = ball.endBase + ball.endPerTile * hydras.chebyshev(from, tile);
  hydras.send(npc, from, tile, null, ball, end);
  hydras.tileGraphic(npc, ball.id, tile, end, ball.landHeight);
  hydras.later(values.spreadAfter, () => split(npc, player, tile));
}

function split(npc, player, from) {
  if (!fighting(npc, player)) return;
  const { travel, away, currents } = values;
  for (let n = 0; n < currents; n++) {
    const side = hydras.randomInt(-away, away);
    const [dx, dy] = Math.random() < 0.5 ? [n % 2 ? away : -away, side] : [side, n % 2 ? away : -away];
    const tile = from.transform(dx, dy);
    // The nth sets off n ticks after the first.
    const flight = 30 * n;
    hydras.send(npc, from, tile, null, { ...travel, start: travel.start + flight }, travel.end + flight);
    core.TaskManager.submit(new Current(npc, player, tile, 1 + n));
  }
}

module.exports = { bind, cast };
