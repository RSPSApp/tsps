"use strict";

/**
 * The shooting range targets ("Target", loc 11663, Fire-at). Live behaviour from the rev 243
 * capture local 1003245 (21 Fire-at clicks, ticks 33-321):
 *
 * - Fire-at is an approach op: from the shooting pen the click fires where the player stands
 *   (2672,3420 and 2670,3421 at 2679,3426, no step); a target out of range or sight is walked to.
 * - No round: "Maybe you should ask before using those." (ticks 33, 42).
 * - No bow wielded: the judge's "You need a bow to take part in the competition." (tick 136).
 * - The judge's arrows not worn (other arrows, or none): "I suggest you use the 10 bronze arrows I
 *   gave you." (ticks 142, 149).
 * - Away from the shooting pen: "You should probably be behind the hay bales." (ticks 215-220,
 *   from 2681,3429 beside the targets).
 * - A shot (ticks 157-315): "You carefully aim at the target..." (spam), human_bow (426),
 *   bronze_arrow_launch (19) in slot 1 at height 96, bronze_arrow_travel (10) from the player's tile
 *   to the target (start 41, angle 15, progress 11, heights 163 -> 146), arrowlaunch2 (2693) and one
 *   worn bronze arrow used. Three ticks later: targetcount (156) +1, targethit (158) the arrow's spot
 *   on the target view, targetscore (157) += points, Ranged XP, and the Target View (325) opens as a
 *   modal with the caption in component 123.
 * - After the tenth shot (targetcount 11) the next Fire-at pays out: the judge's "Well done. Your
 *   score is: ..." with "Try again" options, the Archery tickets, targetscore and targetcount to 0
 *   (tick 321).
 */

const Session = require("./Session.ArcheryCompetition");
const Guard = require("./Guard.ArcheryCompetition");
const Judge = require("./Judge.ArcheryCompetition");

const TARGET_NAME = "Target";
/** Approach op range; the capture fired at 2679,3426 from 7-9 tiles without a step. Ours: the usual 10. */
const APPROACH_RANGE = 10;
const RESULT_DELAY_TICKS = 3;

const SHOOT_ANIMATION = 426; // human_bow
const LAUNCH_GRAPHIC = 19; // bronze_arrow_launch
const LAUNCH_SLOT = 1;
const LAUNCH_HEIGHT = 96;
const ARROW_PROJECTILE = 10; // bronze_arrow_travel
const PROJECTILE = { start: 41, angle: 15, progress: 11, startHeight: 163, endHeight: 146 };
const SHOOT_SOUND = 2693; // arrowlaunch2

const { TARGET_VIEW } = Guard;
const CAPTION_COMPONENT = (TARGET_VIEW << 16) | 123;

/**
 * The shooting pen west of the hay bales (2673,3421-3422 and 2674-2676,3419), between the two fences.
 * The capture fired from 2670,3421, 2672,3420 and 2673,3420 and was refused at 2681,3429. Ours: the
 * pen's exact edge, which no recording or Wiki page gives.
 */
const PEN = { minX: 2668, maxX: 2673, minY: 3418, maxY: 3423, z: 0 };

let api;
let core;
let targetObjectId;

function init(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  targetObjectId = core.ObjectIdentifiers.TARGET_2;
}

function behindHayBales(player) {
  const at = player.getLocation();
  return at.getZ() === PEN.z && at.getX() >= PEN.minX && at.getX() <= PEN.maxX
    && at.getY() >= PEN.minY && at.getY() <= PEN.maxY;
}

function wearsJudgesArrows(player) {
  const ammo = player.getEquipment().getItems()[core.Equipment.AMMUNITION_SLOT];
  // A preset copy is not the judge's arrows (Ours: answered with the same judge line).
  return !!ammo && ammo.getId?.() === core.ItemIdentifiers.BRONZE_ARROW && ammo.getAmount() > 0 && !Session.isRestrictedArrow(ammo);
}

/** bronze_arrow_travel's flight: start 41, landing 46 + 5 per tile (1003245: 76, 81, 91 at 6, 7, 9 tiles). */
function flightEnd(from, to) {
  const distance = Math.max(Math.abs(from.getX() - to.getX()), Math.abs(from.getY() - to.getY()));
  return 46 + 5 * distance;
}

function shoot(player, object) {
  const round = Session.sessionOf(player);
  Guard.closeResult(player, round);
  const flight = Guard.begin(player);
  if (flight.interrupted() || Session.level(player) < Session.RANGED_LEVEL) return;
  const equipment = player.getEquipment().getItems();
  const bow = equipment[core.Equipment.WEAPON_SLOT], arrow = equipment[core.Equipment.AMMUNITION_SLOT];
  if (player.getSkillManager().canGainExperience?.(core.Skill.RANGED) === false) {
    player.sendMessage("You cannot gain experience in that skill right now.");
    return;
  }
  const roll = Session.attackRoll(player);
  const worn = player.getEquipment().getItems();
  if (bow !== worn[core.Equipment.WEAPON_SLOT] || arrow !== worn[core.Equipment.AMMUNITION_SLOT]
      || Session.sessionOf(player) !== round || flight.interrupted() || !Session.useArrow(player)) return;
  round.roll = roll;
  const target = object.getLocation();
  const from = player.getLocation();
  player.setPositionToFace(target);
  player.performAnimation(new core.Animation(SHOOT_ANIMATION));
  player.performGraphicInSlot(LAUNCH_SLOT, core.Graphic.atHeight(LAUNCH_GRAPHIC, LAUNCH_HEIGHT));
  new core.Projectile(from.clone(), target.clone(), null, ARROW_PROJECTILE, PROJECTILE.start, flightEnd(from, target),
    PROJECTILE.startHeight, PROJECTILE.endHeight, player.getPrivateArea())
    .withSource(player).withAngle(PROJECTILE.angle).withProgress(PROJECTILE.progress).sendProjectile();
  core.Sounds.sendSound(player, new core.Sound(SHOOT_SOUND, 1, 0, 0));
  player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, "You carefully aim at the target...");

  const result = new (class Shot extends core.Task {
    stop() {
      super.stop();
      if (round.result === this && Session.sessionOf(player) === round) Session.endRound(player);
    }
    execute() {
      if (round.result !== this || Session.sessionOf(player) !== round || flight.interrupted()
          || player.getEquipment().getItems()[core.Equipment.WEAPON_SLOT] !== bow || !Session.bowEquipped(player)
          || Session.level(player) < Session.RANGED_LEVEL) return this.stop();
      delete round.result;
      this.stop();
      const shot = Session.scoreShotFor(player);
      if (!shot || flight.interrupted() || Session.sessionOf(player) !== round) return;
      round.caption = shot.caption;
      display(player, round);
    }
  })(RESULT_DELAY_TICKS, player, false);
  round.result = result;
  core.TaskManager.submit(result);
}

function display(player, round) {
  Guard.showResult(player, round, TARGET_VIEW);
  const sender = player.getPacketSender();
  if (!round.view || sender.getSubInterfaceAt(round.view.targetUid) === round.view) {
    sender.sendString(round.caption, CAPTION_COMPONENT);
  }
}

function redraw({ player }) {
  const round = Session.sessionOf(player);
  const view = round?.view;
  if (view && player.getInterfaceId() === TARGET_VIEW && player.getPacketSender().getSubInterfaceAt(view.targetUid) === view) {
    display(player, round);
  }
}

function fireAt({ player, objectId, object }) {
  if (objectId !== targetObjectId) return;
  const session = Session.sessionOf(player);
  if (!session) {
    player.sendMessage("Maybe you should ask before using those.");
    return;
  }
  if (session.pending) return; // Ours: a shot still in flight takes no second click.
  if (session.finished) {
    Judge.finishing(player, session);
    return;
  }
  if (!Session.bowEquipped(player)) {
    Judge.say(player, "You need a bow to take part in the competition.");
    return;
  }
  if (!wearsJudgesArrows(player)) {
    // Ours: the number is the round's arrows still to shoot (10 in both captured clicks, before any shot).
    Judge.say(player, `I suggest you use the ${Session.shotsLeft(player)} bronze arrows I gave you.`);
    return;
  }
  if (!behindHayBales(player)) {
    player.sendMessage("You should probably be behind the hay bales.");
    return;
  }
  shoot(player, object);
}

/** Fire-at is an approach op: the walk stops once the target is in range with a clear line. */
function approachTarget(event) {
  if (event.objectId !== targetObjectId) return;
  // Only the Fire-at op is an approach op; an item used on a target walks up as any loc does (Ours: no recording).
  if (event.itemId !== undefined) return;
  event.approachRange = APPROACH_RANGE;
}

module.exports = function registerTargets(pluginApi) {
  init(pluginApi);
  api.onObjectInteraction(TARGET_NAME, { "Fire-at": fireAt });
  api.onObjectRoute(approachTarget);
  api.onCustomEvent?.("gameframe:ready", redraw);
};

Object.assign(module.exports, { _test: { init, fireAt, approachTarget, behindHayBales, flightEnd, PEN, TARGET_VIEW, CAPTION_COMPONENT } });
