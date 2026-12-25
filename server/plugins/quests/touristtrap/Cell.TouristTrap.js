"use strict";

const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");
const { hasKey } = require("../../items/KeyAvailability");
const { inCell } = require("./Places.TouristTrap");

/**
 * Captain Siad's cell and the ways out of it: the locked door, which takes the cell door key, and the barred window.
 *
 * Wiki (Desert Mining Camp): bend the bars, climb out, then climb the rock and the cliff and drop down outside the camp;
 * the bars go back after 1,000 ticks. The lines are the transcript's.
 *
 * Recorded once (rsprox.com 8292afa5a81342a999bd711229848baf, rev 243): the bars at ticks 4982-4987, through them at
 * 4992-4997, the rock at 5000-5011, the cliff at 5012-5025 and the drop at 5030-5041. The rock was climbed at the first try.
 * On the cliff the player slipped, and still came out on top of it, hurt for 2. The bars went back at 6019, as a talk
 * under way since 5966 closed.
 *
 * Not recorded: the slip on the rock and a climb of the cliff without one, which play the cache's own animations for them
 * for their lengths; the way back down the rock; and the chance of a slip, 1 in 4, a guess of
 * ours with no Wiki or recorded source.
 */
const CELL_DOOR_ID = 2689;
const WINDOW_ID = 2679;
/** tourtrap_qip_cell_bars_multi: 0 is the barred window ("Bend"), 1 the bent one ("Escape"). */
const VARBIT_BARS = 2801;
const BARS_REVERT_TICKS = 1000;
const ROCK_ID = 18871;
const CLIFF_UP_ID = 18923;
const CLIFF_DOWN_ID = 18924;

const VARBIT_BUSY = 12393;
const YARD_TILE = [3283, 3034];
const ROCK_FACE = [3280, 3038];
const FOOT_OF_ROCK_TILE = [3282, 3037];
const FOOT_OF_CLIFF_TILE = [3279, 3037];
const CLIFF_EDGE_TILE = [3278, 3037];
const LEDGE_TILE = [3277, 3037];
const DROP_TILE = [3273, 3039];
const FOOT_OF_DROP_TILE = [3272, 3039];
const OUTSIDE_TILE = [3269, 3039];

const BEND_SOUND = 3213; // tt_bend_bars
const SQUEEZE_SOUND = 3218; // tt_squeeze_out
const CLIMB_SOUND = 2454; // climbing_loop
const CLIMB_SOUND_LOOPS = 8;
const HURT_SOUND = 519; // human_hit_2
const HURT_SOUND_DELAY = 20;
const WINDOW_DELAY = 10;
const RESET_ANIMATION = -1;

/** When the player starts and stops moving, in client cycles. */
const SQUEEZE_SPEED = [50, 93];
const ROCK_SPEED = [61, 253];

const CLIFF_DAMAGE = 2;
const SLIP_CHANCE = 1 / 4;

function createCell(api, { stopsAtWindow }) {
  const { core } = api;
  const { CacheDefinitions, ItemIdentifiers } = core;
  const seq = (name) => CacheDefinitions.getSeqId(name);
  const anims = {
    bend: seq("tourtrap_qip_bend_bars"),
    squeeze: seq("tourtrap_qip_escape_through_bars"),
    scrabble: seq("tourtrap_qip_scrabble_success"),
    slip: seq("tourtrap_qip_scrabble_fail_part1"),
    dustOff: seq("tourtrap_qip_get_up_dust_off"),
    climb: seq("tourtrap_qip_climb_cliff_pt1"),
    slipOnCliff: seq("tourtrap_qip_climb_cliff_fail_pt1"),
    drop: seq("tourtrap_qip_cliff_drop_pt1"),
  };
  const BUSY = { varbit: [VARBIT_BUSY, 1] };

  /** Live sends `busy` on a tick of its own in each scene, so the steps say when. */
  function run(player, object, steps, onFinish) {
    if (ObstacleRunner.isBusy(player)) return true;
    ObstacleRunner.run({ player, object }, steps, {
      onFinish: () => {
        player.getPacketSender().sendVarbit(VARBIT_BUSY, 0);
        onFinish?.();
      },
    });
    return true;
  }

  function bendBars(event) {
    const { player, object, objectId } = event;
    if (objectId !== WINDOW_ID || !inCell(player.getLocation())) return false;
    event.handled = true;
    return run(player, object, [
      { face: YARD_TILE }, BUSY, { wait: 1 },
      { anim: anims.bend, delay: WINDOW_DELAY }, { sound: BEND_SOUND, delay: WINDOW_DELAY }, { wait: 4 },
      { msg: "You bend the bars back." }, { run: () => leaveBent(player) },
    ]);
  }

  function leaveBent(player) {
    const sender = player.getPacketSender();
    sender.sendVarbit(VARBIT_BARS, 1);
    core.TaskManager.submit(new core.CountdownTask(player, BARS_REVERT_TICKS, () => {
      if (player.isRegistered()) sender.sendVarbit(VARBIT_BARS, 0);
    }));
  }

  /** A move the client draws while the server has the player at its end already. */
  const glide = (to, anim, speed, delay = 0) => [
    { move: to, anim, delay, speed, dir: "west", ticks: 0 }, { tele: to, preserveForceMovement: true },
  ];

  function escapeThroughBars(event) {
    const { player, object, objectId } = event;
    if (objectId !== WINDOW_ID || !inCell(player.getLocation())) return false;
    event.handled = true;
    if (stopsAtWindow(player)) return true;
    return run(player, object, [
      { msg: "You prepare to squeeze through the bars." },
      ...glide(YARD_TILE, anims.squeeze, SQUEEZE_SPEED, WINDOW_DELAY), { sound: SQUEEZE_SOUND },
      { wait: 1 }, BUSY, { wait: 4 },
    ]);
  }

  function climbRock(event) {
    const { player, object, objectId } = event;
    if (objectId !== ROCK_ID) return false;
    event.handled = true;
    const fromYard = player.getLocation().getX() > object.getLocation().getX();
    if (!fromYard) return run(player, object, [BUSY, { anim: anims.drop }, { wait: 3 }, { tele: FOOT_OF_ROCK_TILE }]);
    const start = [{ face: ROCK_FACE }, { wait: 1 }, BUSY];
    // The transcript has the scrape as the failed climb: the player slips and stays in the yard.
    if (Math.random() < SLIP_CHANCE) {
      return run(player, object, [
        ...start, { anim: anims.slip }, { wait: 11 },
        { msg: "You scrape your hands and knees as you climb up." }, { anim: anims.dustOff }, { wait: 5 },
      ]);
    }
    const sender = player.getPacketSender();
    return run(player, object, [
      ...start,
      { run: () => {
        sender.sendCameraMoveTo(3281, 3030, 600, { rate: 100, rate2: 100 });
        sender.sendCameraLookAt(3275, 3071, 450, { rate: 100, rate2: 100 });
      } },
      ...glide(FOOT_OF_CLIFF_TILE, anims.scrabble, ROCK_SPEED),
      { sound: CLIMB_SOUND, loops: CLIMB_SOUND_LOOPS }, { wait: 10 },
    ], () => sender.sendCameraReset());
  }

  function climbCliff(event) {
    const { player, object, objectId } = event;
    if (objectId !== CLIFF_UP_ID) return false;
    event.handled = true;
    if (player.getLocation().getX() < object.getLocation().getX()) return true;
    const start = [{ face: CLIFF_EDGE_TILE }, { wait: 1 }, BUSY];
    if (Math.random() >= SLIP_CHANCE) return run(player, object, [...start, { anim: anims.climb }, { wait: 7 }, { tele: LEDGE_TILE }]);
    return run(player, object, [
      ...start, { anim: anims.slipOnCliff }, { wait: 11 },
      { anim: RESET_ANIMATION }, { tele: CLIFF_EDGE_TILE }, { wait: 1 },
      { walk: [LEDGE_TILE], arrive: true }, { hit: CLIFF_DAMAGE }, { sound: HURT_SOUND, delay: HURT_SOUND_DELAY },
    ]);
  }

  function dropOutside(event) {
    const { player, object, objectId } = event;
    if (objectId !== CLIFF_DOWN_ID) return false;
    event.handled = true;
    return run(player, object, [
      BUSY, { walk: [DROP_TILE], arrive: true }, { wait: 2 }, { face: OUTSIDE_TILE }, { wait: 1 },
      { anim: anims.drop }, { wait: 4 },
      { anim: RESET_ANIMATION }, { tele: FOOT_OF_DROP_TILE }, { wait: 1 },
      { walk: [OUTSIDE_TILE] },
    ]);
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
