"use strict";

/**
 * The vault in Zemouregal's Base (The Curse of Arrav): the way over its fire traps.
 *
 * RSProx capture 20261225T122747-4522a0d (rev 243), ticks 11099-11122: "Grapple" on the pipe without the grapple says
 * "You need a mithril grapple-tipped bolt with a rope to do that."; with it, and a crossbow, the player steps onto
 * 3615,4583, fires (seq 11789, spotanim 2658), six ticks later crosses to 3621,4583 (exact_move of 120 cycles, seq 11790)
 * and four after that lets go (seq 11791).
 *
 * Ours: the crossing back is the same one turned round and needs nothing worn, so that nobody is shut in; the line for a
 * missing crossbow is the one of the grapple courses (Agility); the grapple does not break here (the Wiki's one in 25 is
 * for shortcuts).
 */
const { createQuestScenes } = require("../QuestScenes");

const PIPE_WEST = 50542; // mah3_base_pipe_junction
const GRAPPLE = {
  west: [3615, 4583], east: [3621, 4583], fire: 11789, cross: 11790, drop: 11791, graphic: 2658,
  crossAt: 6, crossTicks: 4, crossCycles: 120,
  noGrapple: "You need a mithril grapple-tipped bolt with a rope to do that.",
  noCrossbow: "You need a crossbow equipped to do that.",
};
const FACE_EAST = 1, FACE_WEST = 3;

module.exports = function registerVault(api, heist) {
  const { Animation, Equipment, ForceMovement, Graphic, ItemIdentifiers, Location } = api.core;
  const Scenes = createQuestScenes(api);
  /** Players on the pipe. */
  const crossing = new WeakSet();

  const tile = ([x, y]) => new Location(x, y, 0);
  const worn = (player, slot) => player.getEquipment().getItems()[slot];

  function canGrapple(player) {
    if (worn(player, Equipment.AMMUNITION_SLOT)?.getId() !== ItemIdentifiers.MITH_GRAPPLE_2) {
      player.sendMessage(GRAPPLE.noGrapple);
      return false;
    }
    if (/crossbow/i.test(worn(player, Equipment.WEAPON_SLOT)?.getDefinition?.()?.getName?.() ?? "")) return true;
    player.sendMessage(GRAPPLE.noCrossbow);
    return false;
  }

  function grapple(player, objectId) {
    if (!heist.begun(player) || crossing.has(player)) return;
    const eastward = objectId === PIPE_WEST;
    if (eastward && !canGrapple(player)) return;
    const from = tile(eastward ? GRAPPLE.west : GRAPPLE.east), to = tile(eastward ? GRAPPLE.east : GRAPPLE.west);
    const queue = player.getMovementQueue();
    crossing.add(player);
    if (!player.getLocation().equals(from)) queue.requestWalk(from, false);

    let hold, serial, movement;
    /** Ends this crossing; a hold or a forced move that something else has since put on the player stays. */
    const finish = () => {
      crossing.delete(player);
      if (movement && player.getForceMovement() === movement) player.setForceMovement(null);
      if (queue.getBlockMovementGeneration() === hold) queue.setBlockMovement(false);
    };
    const taken = () => player.getHitpoints() <= 0 || player.getTeleportSerial() !== serial || !player.getLocation().equals(from);
    const fire = () => {
      hold = queue.reset().setBlockMovement(true).getBlockMovementGeneration();
      serial = player.getTeleportSerial();
      player.setPositionToFace(to);
      player.performAnimation(new Animation(GRAPPLE.fire));
      player.performGraphic(new Graphic(GRAPPLE.graphic));
      wait(1);
    };
    /** Every tick from the shot to the landing: whoever died or was taken elsewhere meanwhile is let go there and then. */
    const wait = (tick) => Scenes.later(player, 1, () => {
      if (taken()) return void finish();
      if (tick === GRAPPLE.crossAt) cross();
      if (tick === GRAPPLE.crossAt + GRAPPLE.crossTicks) land();
      else wait(tick + 1);
    });
    const cross = () => {
      player.getCombat().reset();
      queue.reset();
      movement = new ForceMovement(from.clone(), new Location(to.getX() - from.getX(), 0), 0, GRAPPLE.crossCycles,
        eastward ? FACE_EAST : FACE_WEST, GRAPPLE.cross);
      player.setForceMovement(movement);
    };
    const land = () => {
      player.moveTo(to.clone());
      finish();
      player.performAnimation(new Animation(GRAPPLE.drop));
      if (eastward) heist.grappled(player);
    };
    /** The step or two to where the pipe is fired at; a click elsewhere calls it off. */
    const stepUp = (ticks) => Scenes.later(player, 1, () => {
      if (player.getHitpoints() > 0 && player.getLocation().equals(from)) return void fire();
      if (ticks > 1 && queue.size() > 0) return void stepUp(ticks - 1);
      finish();
    });
    stepUp(3);
  }

  return { grapple };
};
