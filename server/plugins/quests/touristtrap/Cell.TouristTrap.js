"use strict";

const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");
const { hasKey } = require("../../items/KeyAvailability");
const { inCell } = require("./Places.TouristTrap");

/**
 * Captain Siad's cell and the ways out of it: the locked door, which takes the cell door key, and the barred window.
 *
 * Wiki (Desert Mining Camp): bend the bars, climb out, then climb the rock and the cliff and drop down outside the camp;
 * the bars go back after 1,000 ticks. The lines are the transcript's and the animations the cache's own for this quest
 * (tourtrap_qip_*), held for their lengths. No recording of the escape exists, so the landing tiles are ours, from the
 * map's clipping, as is the chance of failing the climb.
 */
const CELL_DOOR_ID = 2689;
const WINDOW_ID = 2679;
/** tourtrap_qip_cell_bars_multi: 0 is the barred window ("Bend"), 1 the bent one ("Escape"). */
const VARBIT_BARS = 2801;
const BARS_REVERT_TICKS = 1000;
const ROCK_ID = 18871;
const CLIFF_UP_ID = 18923;
const CLIFF_DOWN_ID = 18924;

const YARD_TILE = [3283, 3034];
const FOOT_OF_CLIFF_TILE = [3279, 3037];
const LEDGE_TILE = [3277, 3037];
const OUTSIDE_TILE = [3269, 3039];

const CLIMB_FAIL_CHANCE = 1 / 4;

function createCell(api, { stopsAtWindow }) {
  const { core } = api;
  const { CacheDefinitions, ItemIdentifiers } = core;
  const seq = (name) => CacheDefinitions.getSeqId(name);
  const bend = { anim: seq("tourtrap_qip_bend_bars"), ticks: 6 };
  const squeeze = { anim: seq("tourtrap_qip_escape_through_bars"), ticks: 4 };
  const scrabble = { anim: seq("tourtrap_qip_scrabble_success"), ticks: 9 };
  const slip = { anim: seq("tourtrap_qip_scrabble_fail_part1"), ticks: 11 };
  const dustOff = { anim: seq("tourtrap_qip_get_up_dust_off"), ticks: 5 };
  const climb = { anim: seq("tourtrap_qip_climb_cliff_pt1"), ticks: 7 };
  const drop = { anim: seq("tourtrap_qip_cliff_drop_pt1"), ticks: 3 };

  const run = (player, object, steps) => {
    if (!ObstacleRunner.isBusy(player)) ObstacleRunner.run({ player, object }, steps);
    return true;
  };
  const play = ({ anim, ticks }) => [{ anim }, { wait: ticks }];

  function bendBars(event) {
    const { player, object, objectId } = event;
    if (objectId !== WINDOW_ID || !inCell(player.getLocation())) return false;
    event.handled = true;
    return run(player, object, [
      { face: YARD_TILE }, ...play(bend),
      { msg: "You bend the bars back." },
      { run: () => leaveBent(player) },
    ]);
  }

  function leaveBent(player) {
    const sender = player.getPacketSender();
    sender.sendVarbit(VARBIT_BARS, 1);
    core.TaskManager.submit(new core.CountdownTask(player, BARS_REVERT_TICKS, () => {
      if (player.isRegistered()) sender.sendVarbit(VARBIT_BARS, 0);
    }));
  }

  function escapeThroughBars(event) {
    const { player, object, objectId } = event;
    if (objectId !== WINDOW_ID || !inCell(player.getLocation())) return false;
    event.handled = true;
    if (stopsAtWindow(player)) return true;
    return run(player, object, [
      { face: YARD_TILE }, { msg: "You prepare to squeeze through the bars." }, ...play(squeeze), { tele: YARD_TILE },
    ]);
  }

  /** The transcript has the scrape as the failed climb: the player slips and stays in the yard. */
  function climbRock(event) {
    const { player, object, objectId } = event;
    if (objectId !== ROCK_ID) return false;
    event.handled = true;
    const fromYard = player.getLocation().getX() > object.getLocation().getX();
    if (!fromYard) return run(player, object, [...play(drop), { tele: [3282, 3037] }]);
    if (Math.random() < CLIMB_FAIL_CHANCE) {
      return run(player, object, [...play(slip), { msg: "You scrape your hands and knees as you climb up." }, ...play(dustOff)]);
    }
    return run(player, object, [...play(scrabble), { tele: FOOT_OF_CLIFF_TILE }]);
  }

  function climbCliff(event) {
    const { player, object, objectId } = event;
    if (objectId !== CLIFF_UP_ID) return false;
    event.handled = true;
    if (player.getLocation().getX() < object.getLocation().getX()) return true;
    return run(player, object, [...play(climb), { tele: LEDGE_TILE }]);
  }

  function dropOutside(event) {
    const { player, object, objectId } = event;
    if (objectId !== CLIFF_DOWN_ID) return false;
    event.handled = true;
    return run(player, object, [...play(drop), { tele: OUTSIDE_TILE }]);
  }

  /** The door opens for a carried cell door key; Doors.plugin swings it. */
  function guardDoor(event) {
    if (event.handled || event.objectId !== CELL_DOOR_ID) return;
    if (hasKey(api, event.player, ItemIdentifiers.CELL_DOOR_KEY)) return;
    event.handled = true;
    event.player.sendMessage("The door seems to be pretty locked.");
  }

  return { bendBars, escapeThroughBars, climbRock, climbCliff, dropOutside, guardDoor };
}

module.exports = { createCell };
