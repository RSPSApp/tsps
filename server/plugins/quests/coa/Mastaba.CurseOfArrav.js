"use strict";

/**
 * The Uzer Mastaba's upper floor in The Curse of Arrav: the two levers and the imposing doors.
 *
 * Recorded (rsprox local capture 2026-12-25, rev 243, ticks 8848-9447):
 * - The levers are the map's multilocs 50203 (north, varbit 11481) and 50204 (south, 11482); the clicks name them.
 *   The varbit is 0 before the key, 1 with the key turned and 2 once pulled, which shows the pulled lever, without ops.
 * - With the right key: varbit 1, the key is gone, synth 2419 and the message box; Continue opens "Pull the lever?".
 *   Yes: seq 798 and synth 2400 (delay 20); a tick later varbit 2 and the message box, with synth 2419 for the second lever.
 * - The doors (50211), both ways: loc seq 10752 and synth 7778, two ticks later a two-tile step through them on the same
 *   row, two ticks after that loc seq 10754 and synth 7824.
 *
 * Wiki transcript: a lever whose key has been turned but which was not pulled ("No.") asks again.
 */

const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");

const LEVERS = {
  50203: { name: "north", varbit: 11481 },
  50204: { name: "south", varbit: 11482 },
};
const LEVER = { keyed: 1, pulled: 2 };
const PULL_ANIMATION = 798; // human_boxlever
const SOUNDS = { unlock: 2419, lever: 2400, leverDelay: 20 };

const LEVER_VARIANT = "tomb-raiding-pulling-the-lever";
const RIGHT_KEY_STEP = "_xW2b5"; // "If the player has the right key for the lever:"
const KEY_TURNED_STEP = "FcxZ-a"; // "...You turn the key in the lock and feel the lever loosen slightly."
const FIRST_PULL_STEP = "dXNfnD"; // "You pull the lever."
const SECOND_PULL_STEP = "TfZ1WT"; // "...and hear a click coming from elsewhere in the mastaba."
const PULL_STEP = "mastaba-lever-pull"; // ours: "Yes." is answered with the pull itself

const DOORS = { x: 3885, minY: 4597, maxY: 4599 };
const DOOR = { open: 10752, openSound: 7778, openDelay: 1, close: 10754, closeSound: 7824, closeDelay: 3, wait: 2 };

/** The first step with this id, however deep in the page's branches. */
function findStep(steps, id) {
  for (const step of steps ?? []) {
    if (step.id === id) return step;
    const found = findStep(step.steps, id) ?? findStep(step.options, id);
    if (found) return found;
  }
  return null;
}

/**
 * The right key's steps, with "Yes." answered by our own step (the pull has its own ticks). `keyed`: the key was turned
 * before, so it starts at the question.
 */
function pullSteps(steps, keyed) {
  const right = findStep(steps, RIGHT_KEY_STEP).steps.map((step) => step.type !== "choice" ? step : {
    ...step,
    options: step.options.map((option) => option.text === "Yes." ? { ...option, steps: [{ type: "action", id: PULL_STEP }] } : option),
  });
  return keyed ? right.filter((step) => step.type === "choice") : right;
}

/**
 * `lever(player, name)`: 0, 1 or 2 as the varbit; `setLever(player, name, state)` saves it, sends the varbit and moves the
 * quest on; `hasKey(player, name)` and `takeKey(player, name)`: the key that fits it; `play(player, variant, select)`: the
 * quest page's transcript.
 */
module.exports = function mastaba(api, { lever, setLever, hasKey, takeKey, play }) {
  const { Animation } = api.core;
  /** player -> the lever they are at, for the page's steps. */
  const at = new WeakMap();

  function pullLever(player, objectId) {
    const { name } = LEVERS[objectId];
    at.set(player, name);
    const state = lever(player, name);
    if (state === LEVER.pulled) return;
    if (state !== LEVER.keyed && !hasKey(player, name)) {
      play(player, LEVER_VARIANT); // no key, or the other lever's
      return;
    }
    play(player, LEVER_VARIANT, (steps) => pullSteps(steps, state === LEVER.keyed));
  }

  function pull(player, name) {
    ObstacleRunner.run({ api, player, core: api.core }, [
      { anim: PULL_ANIMATION },
      { sound: SOUNDS.lever, delay: SOUNDS.leverDelay },
      { wait: 1 },
      { run: () => {
        const second = lever(player, name === "north" ? "south" : "north") === LEVER.pulled;
        setLever(player, name, LEVER.pulled);
        if (second) player.getPacketSender().sendSound(SOUNDS.unlock, 1, 0);
        play(player, LEVER_VARIANT, (steps) => [findStep(steps, second ? SECOND_PULL_STEP : FIRST_PULL_STEP)]);
      } },
    ], { keepAnimation: true });
  }

  /** The steps the player's talk with a lever comes to: the key turned, and "Yes.". */
  function leverStep(player, stepId) {
    const name = at.get(player);
    if (!name) return;
    if (stepId === PULL_STEP && lever(player, name) === LEVER.keyed) pull(player, name);
    if (stepId !== KEY_TURNED_STEP || lever(player, name) !== 0 || !hasKey(player, name)) return;
    takeKey(player, name);
    setLever(player, name, LEVER.keyed);
    player.getPacketSender().sendSound(SOUNDS.unlock, 1, 0);
  }

  function passDoors(player, object) {
    if (ObstacleRunner.isBusy(player)) return;
    const from = player.getLocation();
    const y = Math.max(DOORS.minY, Math.min(DOORS.maxY, from.getY()));
    const far = from.getX() > DOORS.x ? DOORS.x - 1 : DOORS.x + 1;
    const animate = (id) => {
      for (const viewer of [player, ...player.getLocalPlayers()]) viewer.getPacketSender().sendObjectAnimation(object, new Animation(id));
    };
    ObstacleRunner.run({ api, player, core: api.core, object }, [
      { run: () => animate(DOOR.open) },
      { sound: DOOR.openSound, delay: DOOR.openDelay },
      { wait: DOOR.wait },
      { walk: [[far, y]], tilesPerTick: 2, arrive: true },
      { wait: DOOR.wait },
      { run: () => animate(DOOR.close) },
      { sound: DOOR.closeSound, delay: DOOR.closeDelay },
    ]);
  }

  return { LEVERS, pullLever, leverStep, passDoors, leverAt: (player) => at.get(player) ?? null };
};

module.exports.LEVERS = LEVERS;
module.exports.LEVER = LEVER;
module.exports._test = { findStep, pullSteps };
