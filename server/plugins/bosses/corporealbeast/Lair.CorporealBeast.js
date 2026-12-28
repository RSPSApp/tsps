"use strict";

/**
 * The Corporeal Beast's Lair: the cave from the Wilderness, the lobby's exit, the passage to
 * the Beast's room and the room's damage overlay.
 *
 * Capture (games necklace -> one attack): the necklace lands at (2966, 4380, 2) and the lair
 * is multi-way at once. Go-through on the passage (677) moves the player from x 2970 to x 2974
 * a tick later; inside, the Corp overlay (interface 13) opens, and it closes on death.
 * Wiki: the lair is multi-combat and outside the Wilderness; the cave can't be entered while
 * in combat or Tele Blocked (the block's line there is ours: a teleport's); pets can't be taken into the lair.
 * The cave counts as long as logging out does: rsprox 837 (rev 234, a Grid Master world) refuses it through
 * 15 ticks after a wilderness ent's hit (t257 to t272, "You cannot enter the cave whilst in combat.") and lets
 * the player in on the 16th (t273).
 * Cache: the cave (678, 3201 3679); in each copy of the lair the exit (679, 2963 4382 / 4254)
 * and the passage (677, 2971 4382 / 4254, 3 tiles wide, Go-through and Peek); script 693
 * shows varbit 999 as "Damage: N".
 * Offline_Scape: where the cave and the exit put you, and the messages for followers
 * and the exit's warning (not in the capture or the Wiki). Peek's line is captured (peekText).
 */

const Shared = require("./Shared.CorporealBeast");
const Entering = require("../../combat/EnteringInCombat");

const PASSAGE_WIDTH = 3;
const PET_ATTRIBUTE = "pets:current";

function playersInRoom() {
  const { World } = Shared.core();
  let count = 0;
  World.getPlayers().forEach((player) => {
    if (player && Shared.inRoom(player.getLocation())) count++;
  });
  return count;
}

/** Other locs share these names ("Cave", "Passage"): anything else falls through. */
function enterCave({ player, objectId }) {
  if (objectId !== Shared.OBJECT.CAVE) return false;
  const { CombatFactory, TeleBlock } = Shared.core();
  if (CombatFactory.inCombat(player) || Entering.underAttack(player)) {
    player.sendMessage("You cannot enter the cave whilst in combat.");
    return true;
  }
  if (TeleBlock.isBlocked(player)) {
    player.sendMessage(TeleBlock.attemptMessage(player));
    return true;
  }
  player.moveTo(Shared.loc(Shared.shifted(Shared.CAVE_ARRIVAL, Shared.roomFor(player))));
  return true;
}

/** request.tile, when supplied, is a northern-copy [x, y, z] anchor; omission uses the northern lobby. */
function teleportDestination(request) {
  if (!request?.player) return;
  const anchor = Array.isArray(request.tile)
    ? { x: request.tile[0], y: request.tile[1], z: request.tile[2] ?? 0 }
    : Shared.LOBBY;
  const tile = Shared.shifted(anchor, Shared.roomFor(request.player));
  request.tile = [tile.x, tile.y, tile.z];
}

function exitCave({ player, objectId }) {
  if (objectId !== Shared.OBJECT.CAVE_EXIT) return false;
  Shared.options(player, "This exit leads to the Wilderness, are you sure?",
    "Yes.", () => player.moveTo(Shared.loc(Shared.OUTSIDE)),
    "No.", () => {});
  return true;
}

/** West of the passage you come out on its east side, and the other way round (capture). */
function goThrough({ player, objectId, object }) {
  if (objectId !== Shared.OBJECT.PASSAGE) return false;
  const passageX = object.getLocation().getX();
  if (player.getAttribute?.(PET_ATTRIBUTE)?.isRegistered?.()) {
    player.sendMessage("Your follower hides in fear and refuses to enter the cave.");
    return true;
  }
  const here = player.getLocation();
  const x = here.getX() < passageX ? passageX + PASSAGE_WIDTH : passageX - 1;
  Shared.later(player, 1, () => {
    // A player who has died stays where they fell.
    if (player.isDyingReturn?.() !== true) player.moveTo(Shared.loc({ x, y: here.getY(), z: here.getZ() }));
  });
  return true;
}

/**
 * Captured (rsprox 837 tick 277): "You look inside the passage and see no adventurers inside
 * the cave." One follows the Queen's and Sarachnis's captured "one
 * adventurer"; Ours: two or more use the digits, as the scrying pool's capture does.
 */
function peekText(count) {
  if (count === 0) return "You look inside the passage and see no adventurers inside the cave.";
  if (count === 1) return "You look inside the passage and see one adventurer inside the cave.";
  return `You look inside the passage and see ${count} adventurers inside the cave.`;
}

function peek({ player, objectId }) {
  if (objectId !== Shared.OBJECT.PASSAGE) return false;
  player.sendMessage(peekText(playersInRoom()));
  return true;
}

/** The overlay shows the damage the player has dealt to the Beast (Beast.* keeps it). */
function showOverlay({ player }) {
  player.getPacketSender().sendSubInterface(Shared.OVERLAY_HUD_UID, Shared.INTERFACE.OVERLAY, 1);
}

function hideOverlay({ player }) {
  player.getPacketSender().closeSubInterface(Shared.OVERLAY_HUD_UID);
  player.getPacketSender().sendVarbit(Shared.VARBIT.DAMAGE, 0);
}

module.exports = function registerCorporealBeastLair(api) {
  Shared.bind(api);
  api.onObjectInteraction("Cave", { Enter: enterCave });
  api.onObjectInteraction("Cave exit", { Exit: exitCave });
  api.onObjectInteraction("Passage", { "Go-through": goThrough, Peek: peek });
  api.onCustomEvent("corporeal:teleport-destination", teleportDestination);
  for (const room of Shared.ROOM_AREAS) {
    api.onZoneEnter(room, showOverlay);
    api.onZoneExit(room, hideOverlay);
  }
};

Object.assign(module.exports, { enterCave, exitCave, goThrough, peek, peekText, showOverlay, hideOverlay, playersInRoom });
