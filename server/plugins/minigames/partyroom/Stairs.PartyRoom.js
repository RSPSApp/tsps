"use strict";

/**
 * The Falador Party Room's staircases to the Old School Museum (Wiki: Falador Party Room, Old
 * School Museum): the two spiral staircases at the room's south wall (cache locs 24248 and 24249,
 * `fai_falador_party_room_spiralstairs`) lead down to the museum's upper gallery, and the museum's
 * `osb5_passageway_leave` (31892) leads back up into the party room.
 *
 * The landing pairs are the ones live OSRS uses in the Shortest Path plugin's transport table
 * (plugins/agent/data/transports.json): 3038,3382 -> 3014,9951 and 3053,3382 -> 3065,9951, and the
 * two passageways back. They are not derivable from the map (the museum is a separate map area, not
 * a floor of the party room), which is why the generic climb resolver finds nothing. The staircases
 * are walked, not climbed: no animation, the move a tick after the click, as Ladders walks every
 * staircase. Both directions are handled here, so the way in and out keeps working when the optional
 * Ladders plugin is turned off. The staircases' plain Climb, which comes from Ladders, asks which way, in the words live's
 * other stairs use (rsprox.com 9ec5d04b@221, rev 242, normal world, and 12 more menus; none is at these two).
 */
const WEST_STAIRS = 24248;
const EAST_STAIRS = 24249;
const WEST_LANDING = { x: 3014, y: 9951, z: 0 };
const EAST_LANDING = { x: 3065, y: 9951, z: 0 };
/** The museum's exit, anchored at either end of the upper gallery. */
const MUSEUM_EXIT = 31892;
const EXIT_LANDINGS = new Map([
  [3013, { x: 3038, y: 3382, z: 0 }],
  [3066, { x: 3053, y: 3382, z: 0 }],
]);

let core = null;

const landingFor = (stairs) => (stairs === WEST_STAIRS ? WEST_LANDING : stairs === EAST_STAIRS ? EAST_LANDING : null);

/** Climb-down on either museum staircase: walk onto the museum's landing. */
function climbDown({ player, object, objectId }) {
  const landing = landingFor(objectId);
  if (!landing || object?.getLocation?.()?.getZ?.() !== 0) return false;
  return travel(player, new core.Location(landing.x, landing.y, landing.z));
}

/** "ladders:climb", their plain Climb: up to the bar as Ladders goes, or down to the museum, if the player hasn't moved. */
function askWay(api, request) {
  const { player, object, objectId, clickType } = request;
  if (request.handled || clickType !== 1 || !landingFor(objectId) || object?.getLocation?.()?.getZ?.() !== 0) return;
  request.handled = true;
  const start = player.getLocation().clone();
  const unmoved = (climb) => () => { if (player.getLocation().equals(start)) climb(); };
  api.sendMultiChatboxPrompt(player, "Climb up or down the stairs?",
    "Climb up the stairs.", unmoved(() => api.emitCustomEvent("ladders:climbUp", { player, object, objectId })),
    "Climb down the stairs.", unmoved(() => climbDown({ player, object, objectId })));
}

/** Leave on the museum's old passageway: back up beside the staircase that brought the player down. */
function leaveMuseum({ player, object, objectId }) {
  if (objectId !== MUSEUM_EXIT) return false;
  const at = object?.getLocation?.();
  const landing = at && at.getZ() === 0 ? EXIT_LANDINGS.get(at.getX()) : null;
  if (!landing) return false;
  return travel(player, new core.Location(landing.x, landing.y, landing.z));
}

/**
 * The walk-through move a staircase gets (no animation), one cycle after the click. The delayed
 * step belongs to the click that started it: a walk, a teleport, death or a logout in between
 * cancels it, and it releases only the movement hold it took.
 */
function travel(player, destination) {
  const movement = player.getMovementQueue();
  if (movement.isMovementBlocked()) return false;
  const start = player.getLocation().clone();
  const teleportSerial = player.getTeleportSerial();
  const privateArea = player.getPrivateArea();
  movement.setBlockMovement(true).reset();
  const hold = movement.getBlockMovementGeneration();
  core.TaskManager.submit(new (class extends core.Task {
    constructor() { super(1, player, !movement.didMovePreviousCycle()); }
    execute() {
      if (player.isRegistered() && player.getLocation().equals(start)
        && player.getTeleportSerial() === teleportSerial && player.getHitpoints() > 0
        && player.getPrivateArea() === privateArea) {
        player.moveTo(destination);
      }
      this.stop();
    }
    stop() {
      if (movement.getBlockMovementGeneration() === hold) movement.setBlockMovement(false);
      super.stop();
    }
  })());
  return true;
}

function attach(pluginApi) {
  core = pluginApi.core;
  pluginApi.onCustomEvent("ladders:climb", askWay.bind(null, pluginApi));
  pluginApi.onObjectInteraction("Staircase", { "Climb-down": climbDown });
  pluginApi.onObjectInteraction("Old passageway", { Leave: leaveMuseum });
}

module.exports = { attach };
