"use strict";

/**
 * The way in and out of the mine: the third stepping stone (2041,6427) and the passage south of it. Both are multilocs
 * the client shows only once dt2_scar (varbit 15128) reaches 38, the three passages disturbed, so there is no check of
 * our own. During Desert Treasure II the Scar is the player's own copy; the quest says where it lies and lets them out
 * of it and back ("desert-treasure-ii:scar-camp", "...:leave-scar-camp", "...:enter-scar-camp").
 *
 * The hops are the Scar's other stepping stones' (rsprox 1703: two tiles every two ticks, seq 741, sound 2461). No
 * capture shows this stone or the passages, so the plain moves and their landing tiles are ours.
 */
const { landing } = require("../../world/Landing");
const Common = require("./Common.ScarEssenceMine");

const { stone, entrance } = Common.data;
const HOP_TICKS = 2, HOP_ANIMATION = 741, HOP_SOUND = 2461, HOP_START = 30, HOP_END = 45, NORTH = 0, SOUTH = 2;

/** The offset from the real Scar to the one the player stands in: none, or their quest copy's. */
function offsetOf(player) {
  const request = { player, base: null };
  Common.api.emitCustomEvent("desert-treasure-ii:scar-camp", request);
  return request.base ?? { x: 0, y: 0 };
}

const isStone = (objectId) => {
  const { STEPPING_STONE_54 } = Common.core.ObjectIdentifiers;
  return objectId === STEPPING_STONE_54 || objectId === STEPPING_STONE_54 - 1; // the multiloc itself
};
const isEntrance = (objectId) => {
  const { PASSAGE_25 } = Common.core.ObjectIdentifiers;
  return objectId === PASSAGE_25 || objectId === PASSAGE_25 + 1; // the multiloc itself
};

/** player -> the shore they are hopping to, for a logout on the way. */
const landings = new Map();

/** The shore the player is on, as a y in the real Scar. */
const nearShore = (player, offset) => (player.getLocation().getY() - offset.y >= stone.y ? stone.north : stone.south);

const onStone = (at, offset) => at.getX() - offset.x === stone.x && at.getY() - offset.y === stone.y;

/** The stone stands in the water: the walk ends on the shore the player is on. */
function routeToStone(event) {
  if (!event.player || !isStone(event.objectId)) return;
  const offset = offsetOf(event.player), at = event.player.getLocation();
  // Left on the stone itself (a server stop mid-jump): the click works from there.
  if (onStone(at, offset)) event.destination = { x: at.getX(), y: at.getY(), z: 0 };
  else event.destination = { x: stone.x + offset.x, y: nearShore(event.player, offset) + offset.y, z: 0 };
}

function hop(player, from, dy, hopsLeft, hold) {
  const { CountdownTask, ForceMovement, ForceMovementTask, Location, TaskManager } = Common.core;
  player.getPacketSender().sendSoundEffect(HOP_SOUND, 1, 0, 1);
  TaskManager.submit(landing(new ForceMovementTask(player, HOP_TICKS,
    new ForceMovement(from, new Location(0, dy, 0), HOP_START, HOP_END, dy > 0 ? NORTH : SOUTH, HOP_ANIMATION)), player));
  TaskManager.submit(new CountdownTask(player, HOP_TICKS, () => {
    const landed = new Location(from.getX(), from.getY() + dy, from.getZ());
    if (hopsLeft > 1 && player.getLocation().equals(landed)) hop(player, landed, dy, hopsLeft - 1, hold);
    else {
      landings.delete(player);
      // Only our own hold is let go: a death or a teleport on the way may have taken one since.
      if (player.getMovementQueue().getBlockMovementGeneration() === hold) player.getMovementQueue().setBlockMovement(false);
    }
  }));
}

function jump({ player, objectId }) {
  if (!isStone(objectId)) return false;
  const offset = offsetOf(player), at = player.getLocation(), shore = nearShore(player, offset);
  const stranded = onStone(at, offset);
  if (player.getForceMovement() || (!stranded && (at.getX() - offset.x !== stone.x || at.getY() - offset.y !== shore))) return true;
  const movement = player.getMovementQueue();
  movement.reset();
  movement.setBlockMovement(true);
  // From the stone itself it is one hop, back to the north shore.
  const dy = stranded || shore === stone.south ? 2 : -2, hops = stranded ? 1 : 2;
  landings.set(player, new Common.core.Location(at.getX(), at.getY() + dy * hops, at.getZ()));
  hop(player, at.clone(), dy, hops, movement.getBlockMovementGeneration());
  return true;
}

/** A logout cancels the hops, and the save would keep the stone's tile, which has water all round. */
function landOnLogout({ player }) {
  const landing = landings.get(player);
  landings.delete(player);
  if (landing && !player.getPrivateArea() && player.getLocation().getX() === landing.getX()
    && Math.abs(player.getLocation().getY() - landing.getY()) <= 4) player.setLocation(landing);
}

/** A server stop saves everyone without a logout. */
function landEveryone() {
  for (const player of [...landings.keys()]) landOnLogout({ player });
}

function enter({ player, objectId }) {
  if (!isEntrance(objectId)) return false;
  const to = new Common.core.Location(entrance.arrive[0], entrance.arrive[1], 0);
  if (player.getPrivateArea()) Common.api.emitCustomEvent("desert-treasure-ii:leave-scar-camp", { player, to });
  else player.moveTo(to);
  return true;
}

function exit({ player, objectId }) {
  if (objectId !== Common.core.ObjectIdentifiers.PASSAGE_24) return false;
  const request = { player, tile: entrance.leave, handled: false };
  Common.api.emitCustomEvent("desert-treasure-ii:enter-scar-camp", request);
  if (!request.handled) player.moveTo(new Common.core.Location(entrance.leave[0], entrance.leave[1], 0));
  return true;
}

function attach(api) {
  api.onObjectRoute(routeToStone);
  api.onPlayerLogout(landOnLogout);
  api.onServerShutdown(landEveryone);
  api.onObjectInteraction("Stepping Stone", { Jump: jump });
  api.onObjectInteraction("Passage", { Enter: enter, Exit: exit });
}

module.exports = { attach };
