/**
 * Fishing Guild (OSRS Wiki): level 68 Fishing to go through the front door, and temporary boosts
 * count. Inside, an invisible +7 Fishing boost applies to catch rolls.
 */
const ObstacleRunner = require("../agility/ObstacleRunner.Agility");

const GUILD_LEVEL = 68;
const INVISIBLE_BOOST = 7;
const REFUSAL = "Hello, only the top fishers are allowed in here. You need a fishing level of 68 to enter.";

// Front door: a wall on the south edge of its tile (cache loc 20925, type 0, rotation 3), so the
// door tile is inside and the tile south of it outside.
const DOOR = Object.freeze({ x: 2611, y: 3394, z: 0 });
const INSIDE = Object.freeze([2611, 3394]);
const OUTSIDE = Object.freeze([2611, 3393]);

// The guild's map region from the door wall up to the docks. It holds only the guild's own spots
// (Wiki: about 11 cage/harpoon and 9 big net/harpoon), so these bounds stand in for the fenced
// grounds. Kylie Minnow's platform (y 3437 up) is not part of the guild and gets no boost.
const GUILD_BOUNDS = Object.freeze({ minX: 2560, maxX: 2623, minY: DOOR.y, maxY: 3436, z: DOOR.z });

let api = null;
let core = null;

function isInGuild(player) {
  const location = player.getLocation?.();
  if (!location) return false;
  const { minX, maxX, minY, maxY, z } = GUILD_BOUNDS;
  const x = location.getX();
  const y = location.getY();
  return location.getZ() === z && x >= minX && x <= maxX && y >= minY && y <= maxY;
}

function invisibleBoost(player) {
  return isInGuild(player) ? INVISIBLE_BOOST : 0;
}

/** Steps the player through the doorway, hiding the door for them while they pass. False while busy. */
function crossDoor(player, door, x, y) {
  if (ObstacleRunner.isBusy(player)) return false;
  const from = player.getLocation().clone();
  const dx = x - from.getX();
  const dy = y - from.getY();
  if (Math.abs(dx) + Math.abs(dy) !== 1) {
    player.moveTo(new core.Location(x, y, from.getZ()));
    return true;
  }
  player.getPacketSender().sendObjectRemoval(door);
  // The agility runner walks one tile per tick through the doorway, as the Al
  // Kharid toll gate does, so the client plays the player's own walk animation
  // and a weapon with a distinct walk anim is not overwritten by a fixed one.
  ObstacleRunner.run({ player }, [{ wait: 1 }, { walk: [[x, y]] }], {
    onFinish: () => player.getPacketSender().sendObject(door),
  });
  return true;
}

// Leaving is always allowed; only players outside are checked.
function useGuildDoor(request) {
  const { player, object, location } = request;
  if (request.objectId !== core.ObjectIdentifiers.DOOR_422 ||
      location.x !== DOOR.x || location.y !== DOOR.y || location.z !== DOOR.z) {
    return;
  }
  request.handled = true;
  const entering = player.getLocation().getY() < INSIDE[1];
  if (entering && player.getSkillManager().getCurrentLevel(core.Skill.FISHING) < GUILD_LEVEL) {
    // The Master fisher's one box (rsprox 1001592 t22789).
    player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.NpcDialogue(
      0, core.NpcIdentifiers.MASTER_FISHER, REFUSAL, undefined, core.CacheDefinitions.getSeqId("chatneu2") ?? undefined)));
    return;
  }
  const [x, y] = entering ? INSIDE : OUTSIDE;
  if (crossDoor(player, object, x, y) && entering) api.emitCustomEvent("fishing-guild:entered", { player });
}

function attach(pluginApi) {
  api = pluginApi;
  core = api.core;
  ObstacleRunner.init(api);
  api.onCustomEvent("door:toggle", useGuildDoor);
}

module.exports = { attach, isInGuild, invisibleBoost, useGuildDoor, DOOR, INSIDE, OUTSIDE };
