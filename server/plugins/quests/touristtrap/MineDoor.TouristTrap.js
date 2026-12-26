"use strict";

const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");
const { Stage } = require("./Stages.TouristTrap");

/**
 * The big doors between the camp and the mine under it.
 *
 * Recorded (rsprox.com, rev 243). In: the two lines, sound 46 and the player underground behind the inner doors, which
 * open a few ticks later for the player to step through. The first time that is with the box about the tunnel and stage
 * 9, and a tick later than on other visits: 6 and 5 ticks (8292afa5 t5161-5169, 002fadcb t4070-4077), but 3 and 2 in
 * c4d5249a (t15322-15329, t16431-16435); what sets the length is unknown, and the longer pair is played. Out
 * (c4d5249a t15504-15505): the inner doors open as the player steps onto them, and they are in the camp a tick later.
 */
const CAMP_DOOR_IDS = new Set([2675, 2676]);
const MINE_DOOR_IDS = new Set([2690, 2691]);
const VARBIT_BUSY = 12393;
const DOOR_SOUND = 46; // bigdoor_open
const BEHIND_DOORS_TICKS = 6;
const BEHIND_DOORS_AGAIN_TICKS = 5;
const STILL_TICKS = 4;
const OPEN_TICKS = 2;

/** The inner doors' own row of tiles, and the first row past them. */
const DOORWAY_Y = 9426;
const PAST_DOORS_Y = 9427;
const LEFT_DOOR_X = 3278;
const RIGHT_DOOR_X = 3279;
/** Closed loc, its x, and the open loc with its face, one tile north. */
const INNER_DOORS = [[2690, LEFT_DOOR_X, 1527, 0], [2691, RIGHT_DOOR_X, 1528, 2]];
const CAMP_TILE = [3301, 3036, 0];

const OPENS_LINE = "The doors open with some effort!";
const SEARCHED_LINE = "The guards search you thoroughly as you go through the gates.";
const TUNNEL_BOX = "The huge doors open into a dark, dank and smelly tunnel. The associated smells of a hundred sweaty miners greets your nostrils. And your ears ring with the 'CLANG CLANG CLANG' as metal hits rock.";

function createMineDoor(api, { stageOf, advance, passesAsSlave, stopsWithAna, guards }) {
  /** Both inner doors, for everybody near, for two ticks. */
  function openInnerDoors() {
    const { GameObject, Location, MapObjects, TaskManager, TimedObjectReplacementTask } = api.core;
    for (const [closedId, x, openId, face] of INNER_DOORS) {
      const closed = MapObjects.get(closedId, new Location(x, DOORWAY_Y, 0), null);
      if (!closed) continue;
      const open = new GameObject(openId, new Location(x, PAST_DOORS_Y, 0), closed.getType(), face, null);
      TaskManager.submit(new TimedObjectReplacementTask(closed, open, OPEN_TICKS, true));
    }
  }

  function goIn(player) {
    const first = stageOf(player) > 0 && stageOf(player) < Stage.ENTERED_MINE;
    // Also for clothes traded for before Irena asked for help.
    const entered = () => advance(player, Stage.ENTERED_MINE);
    ObstacleRunner.run({ player }, [
      { msg: [OPENS_LINE, SEARCHED_LINE] },
      { sound: DOOR_SOUND },
      { tele: [LEFT_DOOR_X, DOORWAY_Y, 0] },
      { wait: first ? BEHIND_DOORS_TICKS : BEHIND_DOORS_AGAIN_TICKS },
      { run: entered },
      ...(first ? [{ msg: { mesbox: TUNNEL_BOX } }] : []),
      { run: openInnerDoors },
      { sound: DOOR_SOUND },
      { walk: [[LEFT_DOOR_X, PAST_DOORS_Y]], arrive: true },
      ...(first ? [{ wait: STILL_TICKS }] : []),
      // Logging out lands the player in the mine without the steps in between.
    ], { busyVarbit: true, onFinish: (completed) => { if (completed) entered(); } });
  }

  function goOut(player) {
    const x = player.getLocation().getX() >= RIGHT_DOOR_X ? RIGHT_DOOR_X : LEFT_DOOR_X;
    const busy = (value) => player.getPacketSender().sendVarbit(VARBIT_BUSY, value);
    ObstacleRunner.run({ player }, [
      { run: openInnerDoors },
      { sound: DOOR_SOUND },
      { walk: [[x, DOORWAY_Y]] },
      { run: () => busy(1) },
      { tele: CAMP_TILE },
      { wait: 1 },
    ], { onFinish: () => busy(0) });
  }

  function open(event) {
    const { player, objectId } = event;
    const inside = MINE_DOOR_IDS.has(objectId);
    if (!inside && !CAMP_DOOR_IDS.has(objectId)) return false;
    event.handled = true;
    if (ObstacleRunner.isBusy(player)) return true;
    // Transcript: opening the doors, either way, without the slave clothes gets the player caught.
    if (!passesAsSlave(player)) guards.callOutClothes(player);
    else if (!inside) goIn(player);
    else if (!stopsWithAna(player)) goOut(player);
    return true;
  }

  return { attach: () => api.onObjectInteraction("Mine door entrance", { Open: open }) };
}

module.exports = { createMineDoor };
