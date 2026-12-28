"use strict";

/**
 * The Basilisk Sentinel's stone orb (docs/basilisk-knights.md): thrown at the tile its target stands on, it encases
 * them in stone if they are still there when it lands. A player in stone can't walk or attack. Each tick they click
 * to move away the stone gives a little, and the fifth time they are out; if they aren't by the end it explodes on
 * them. Wiki (Basilisk Sentinel) and, for what a player in stone sees and hears, recording 1768's fight with the
 * Jormungand, which the Wiki says works the same way.
 */
const { stone: data } = require("../data/basilisk-knights.json").sentinel;

let core = null;
let Stone = null;

function bind(api) {
  core = api.core;
  Stone = defineStone();
}

/** Clicks that would make a player walk or attack. Eating, praying and changing gear still work in the stone. */
const MOVES = new Set([
  "move", "pathfind", "npc_option", "object_option", "world_entity_option", "player_option", "ground_item_action",
  "item_on_npc", "item_on_player", "item_on_object", "item_on_ground",
  "spell_on_npc", "spell_on_player", "spell_on_object", "spell_on_ground",
]);

/** Each player's orb, from its throw until they are out of the stone. */
const stones = new WeakMap();
/** Sentinel -> the tick from which it may throw the orb. */
const readyAt = new WeakMap();

const alive = (mobile) => mobile.isRegistered() && mobile.getHitpoints() > 0;
const now = () => core.World.getProcessCycle();

function defineStone() {
  return class Stone extends core.Task {
    constructor(sentinel, player, tile, landing) {
      super(landing);
      Object.assign(this, { sentinel, player, tile, area: player.getPrivateArea(), held: false, struggles: 0, ticks: 0, last: -1 });
    }

    /** Dead, logged out, teleporting or moved off the tile, or the Sentinel is gone: nothing left to hold them (ours, the last). */
    over() {
      const { player, sentinel } = this;
      return !alive(player) || !alive(sentinel) || player.isUntargetable() || player.getPrivateArea() !== this.area
        || !player.getLocation().equals(this.tile);
    }

    execute() {
      if (this.over()) return this.release();
      if (!this.held) return this.encase();
      if (++this.ticks >= data.held.ticks) return this.explode();
      return this.pose();
    }

    encase() {
      const { player } = this;
      const { anim, sound } = data.held;
      this.held = true;
      this.setDelay(1);
      this.last = now(); // The stone closes this tick: the first struggle is the next one's.
      const movement = player.getMovementQueue();
      movement.setBlockMovement(true).reset();
      this.hold = movement.getBlockMovementGeneration();
      player.getCombat().reset();
      player.sendMessage(data.messages.held);
      player.performAnimation(new core.Animation(anim));
      player.getPacketSender().sendSound(sound, 1, 0);
    }

    pose() {
      this.player.performAnimation(new core.Animation(data.held.poses[this.struggles]));
    }

    /** A click to get away: at most one counts each tick (1768 ticks 4367-4371: up to four clicks a tick, one message). */
    struggle() {
      if (this.last === now()) return false;
      this.last = now();
      if (++this.struggles >= data.held.struggles) {
        this.breakOpen(data.messages.freed, data.held.freedSound);
        return true;
      }
      this.player.sendMessage(data.messages.struggle);
      this.player.getPacketSender().sendSound(data.held.struggleSound, 1, 0);
      this.pose();
      return false;
    }

    explode() {
      const { player, sentinel } = this;
      const [low, high] = data.held.damage;
      this.breakOpen(data.messages.explodes, data.held.explodeSound);
      player.getCombat().getHitQueue()
        .addPendingDamage([new core.HitDamage(core.Misc.randomInclusive(low, high), core.HitMask.RED).setSource(sentinel).markAttack()]);
    }

    breakOpen(message, [sound, delay]) {
      const { player } = this;
      this.release();
      player.sendMessage(message);
      player.performAnimation(new core.Animation(data.held.freedAnim));
      player.performGraphic(new core.Graphic(data.held.freedGraphic));
      player.getPacketSender().sendSound(sound, 1, delay);
    }

    release() {
      this.stop();
      if (stones.get(this.player) === this) stones.delete(this.player);
      const movement = this.player.getMovementQueue();
      // Unless something else has taken (or given back) their movement since.
      if (this.held && movement.getBlockMovementGeneration() === this.hold) movement.setBlockMovement(false);
    }
  };
}

/** Whether this attack is the orb: 48 ticks after the first attack or the last orb at the earliest, then by chance. */
function ready(sentinel, target) {
  if (!readyAt.has(sentinel)) readyAt.set(sentinel, now() + data.cooldown);
  return target.isPlayer() && !stones.has(target) && now() >= readyAt.get(sentinel) && Math.random() < data.chance;
}

function throwAt(sentinel, player) {
  readyAt.set(sentinel, now() + data.cooldown);
  const { anim, id, start, end, startHeight, endHeight, angle, progress } = data.orb;
  const tile = player.getLocation().clone();
  sentinel.performAnimation(new core.Animation(anim));
  new core.Projectile(nearestTile(sentinel, tile), tile, null, id, start, end, startHeight / 4, endHeight / 4, sentinel.getPrivateArea())
    .withSource(sentinel).withAngle(angle).withProgress(progress).sendProjectile();
  const stone = new Stone(sentinel, player, tile, core.Projectile.ticksToLand(end));
  stones.set(player, stone);
  core.TaskManager.submit(stone);
}

/** The Sentinel's own tile nearest the player, which the orb leaves from (1862). */
function nearestTile(sentinel, to) {
  const at = sentinel.getLocation();
  const last = sentinel.getSize() - 1;
  const clamp = (value, low) => Math.min(Math.max(value, low), low + last);
  return new core.Location(clamp(to.getX(), at.getX()), clamp(to.getY(), at.getY()), at.getZ());
}

/** "player:world-input": a click to walk or attack while in stone is a struggle; the one that frees them goes through. */
function struggleInStone(input) {
  const stone = stones.get(input.player);
  if (!stone?.held || !MOVES.has(input.packet.type)) return;
  if (!stone.struggle()) input.handled = true;
}

/** Nor does auto-retaliate attack from inside the stone (Wiki, changes: 21 April 2021). */
function refuseAttackInStone(event) {
  if (stones.get(event.attacker)?.held) event.allow = false;
}

module.exports = { bind, ready, throwAt, struggleInStone, refuseAttackInStone, readyAt };
