"use strict";

/**
 * The mystical barriers in the Lizardman Temple under Molch, between the corridor and the
 * lizardman shamans' chambers.
 *
 * Each barrier is a 2x1 multiloc (34642-34646) on its own 6-bit varbit (7942-7946, varp 2090):
 * values 0-2 show "Mystical barrier" (34432), 3-5 the orange one (34433), 6-10 the red one
 * (34434). The value is the barrier's heat: one more per pass, one less a minute later.
 *
 * Wiki (Mystical barrier, Lizardman Temple): passing deals 1 damage; three passes in quick
 * succession turn it orange (10 damage a pass) and three more red (20 a pass); every pass needs a
 * minute to wear off.
 *
 * rsprox 3276 (revision 234), eight passes over all five barriers (ticks 6295-6822):
 * - The handler's tick faces the barrier; the next tick the player walks onto its line and off
 *   the far side in one two-tile step at walking speed; the tick after, a hitsplat of 1, the game
 *   message "As you pass the barrier, it saps your health." and the barrier's varbit one higher.
 * - Each barrier's varbit drops by one 100 ticks after its pass (6298 -> 6398, 6646 -> 6746,
 *   6658 -> 6758, 6697 -> 6797, 6706 -> 6806, 6721 -> 6821).
 *
 * Not recorded: passes through an orange or red barrier (the Wiki's damage is used), and whether a
 * pass restarts the minute of a barrier that is already cooling (here it does).
 */

const ObstacleRunner = require("../skills/agility/ObstacleRunner.Agility");
const PlayerHitSounds = require("../combat/PlayerHitSounds.plugin");

/** Barrier multiloc id -> its varbit. */
const BARRIERS = Object.freeze({
  34642: 7942,
  34643: 7943,
  34644: 7944,
  34645: 7945,
  34646: 7946,
});

const MESSAGE = "As you pass the barrier, it saps your health.";
/** The highest heat with a visible barrier (the multiloc's 12th child is -1). */
const MAX_HEAT = 10;
const ORANGE_FROM = 3;
const RED_FROM = 6;
/** One minute: rsprox 3276 drops each barrier's varbit 100 ticks after its pass. */
const COOL_TICKS = 100;
/**
 * rsprox 3276: a tick facing the barrier's own tile (face_angle 768, north-west, from 1293,10091 at
 * the corridor barrier 1292,10092), the step through, then the hit a tick later.
 */
const FACE_TICKS = 1;

/** The temple under Molch, from the entrance (1292,10057) to the shamans' chambers. */
const TEMPLE = [1280, 1345, 10040, 10110];

/** player -> Map(varbit -> the world cycle its heat next drops by one). */
const cooling = new WeakMap();

let core = null;

function damageFor(heat) {
  if (heat >= RED_FROM) return 20;
  if (heat >= ORANGE_FROM) return 10;
  return 1;
}

/**
 * The step through a 2x1 barrier from tile (x, y): onto its line and one tile past, or null when
 * that tile isn't beside it. Rotations 0 and 2 lie east-west (crossed north-south), 1 and 3
 * north-south (crossed east-west).
 */
function crossing(barrier, x, y, z) {
  const { x: bx, y: by } = barrier;
  if (z !== barrier.z) return null;
  if (barrier.face % 2 === 0) {
    if (x < bx || x > bx + 1 || Math.abs(y - by) !== 1) return null;
    return [[x, by], [x, by + (by - y)]];
  }
  if (y < by || y > by + 1 || Math.abs(x - bx) !== 1) return null;
  return [[bx, y], [bx + (bx - x), y]];
}

function barrierOf(object) {
  const at = object.getLocation();
  return { x: at.getX(), y: at.getY(), z: at.getZ(), face: object.getFace() };
}

function heat(player, varbit) {
  return player.getPacketSender().getVarbit(varbit);
}

function setHeat(player, varbit, value) {
  player.getPacketSender().sendVarbit(varbit, value);
}

/**
 * The message, the hit and one more heat, the tick after the step through (rsprox 3276). The hit
 * plays the player's hurt voice: synth 520 (rsprox 3276, both passes) and 519 / 518 (1001237), delay
 * 20, so one of human_hit 518-521 as PlayerHitSounds chooses them.
 */
function sap(player, varbit) {
  const before = heat(player, varbit);
  setHeat(player, varbit, Math.min(MAX_HEAT, before + 1));
  let timers = cooling.get(player);
  if (!timers) cooling.set(player, (timers = new Map()));
  timers.set(varbit, core.World.getProcessCycle() + COOL_TICKS);
  player.sendMessage(MESSAGE);
  const { HitDamage, HitMask } = core;
  const hit = new HitDamage(damageFor(before), HitMask.RED).onApplied((taken) => {
    if (taken > 0) PlayerHitSounds.playOwnHurtSound(player);
  });
  player.getCombat().getHitQueue().addPendingDamage([hit]);
}

function pass(event) {
  const varbit = BARRIERS[event.objectId];
  if (varbit === undefined) return false;
  const { player, object } = event;
  if (ObstacleRunner.isBusy(player)) return true;
  const at = player.getLocation();
  const barrier = barrierOf(object);
  const steps = crossing(barrier, at.getX(), at.getY(), at.getZ());
  if (!steps) return true;
  ObstacleRunner.run({ player }, [
    { face: [barrier.x, barrier.y] },
    { wait: FACE_TICKS },
    { walk: [steps[1]], tilesPerTick: 2, traversalType: 1 },
    { run: () => sap(player, varbit) },
  ]);
  return true;
}

/**
 * Each barrier cools by one a minute after its last pass, then every minute until it is clear.
 * Timed on world cycles, so a player who leaves the temple and comes back finds it cooled.
 */
function cool(player) {
  const timers = cooling.get(player);
  if (!timers) return;
  const now = core.World.getProcessCycle();
  for (const [varbit, due] of timers) {
    if (now < due) continue;
    const drops = 1 + Math.floor((now - due) / COOL_TICKS);
    const next = Math.max(0, heat(player, varbit) - drops);
    setHeat(player, varbit, next);
    if (next > 0) timers.set(varbit, due + drops * COOL_TICKS);
    else timers.delete(varbit);
  }
  if (timers.size === 0) cooling.delete(player);
}

function createTemple(api) {
  const { Area, Boundary } = api.core;
  class LizardmanTemple extends Area {
    getName() {
      return "Lizardman Temple";
    }

    postEnter(mobile) {
      if (mobile.isPlayer()) cool(mobile.getAsPlayer());
    }

    process(mobile) {
      if (mobile.isPlayer()) cool(mobile.getAsPlayer());
    }
  }
  return new LizardmanTemple([new Boundary(...TEMPLE, 0)]);
}

function registerTemple(api) {
  core = api.core;
  ObstacleRunner.init(api);
  api.registerArea(createTemple(api));
  api.onObjectInteraction("Mystical barrier", { Pass: pass });
  api.onObjectInteraction("Mystical barrier (orange)", { Pass: pass });
  api.onObjectInteraction("Mystical barrier (red)", { Pass: pass });
}

module.exports = {
  name: "LizardmanTempleBarriers",
  description: "Lizardman Temple mystical barriers: Pass into the shamans' chambers, with the barrier heating up on repeated passes.",
  members: true,
  register(api) {
    registerTemple(api);
  },
  BARRIERS, MESSAGE, COOL_TICKS, TEMPLE, crossing, damageFor, pass, cool, createTemple,
};
