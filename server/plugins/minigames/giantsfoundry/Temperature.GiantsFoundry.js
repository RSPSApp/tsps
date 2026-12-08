"use strict";

/**
 * The preform's temperature: the lava pool heats it, the waterfall cools it, and it cools on its
 * own while worn.
 *
 * rsprox captures (all four recordings):
 * - Dunk-preform / Quench-preform change the temperature every tick by a step that grows the
 *   longer the player holds it there. Both sixteenth dips are at the lava pool (227/96 and 227/101).
 * - Heat-preform / Cool-preform first dip with no temperature change (227/96).
 * - Each dip plays human_pickupfloor at the lava with synth 1019, or human_pickuptable at the
 *   waterfall with synth 1006.
 * - A worn preform loses a degree every second tick, also while it is being heated or worked.
 */

const Shared = require("./Shared.GiantsFoundry");

// Main-game 1001434:3039-3064 records Heat through 89; Cool matches through 41 (3157-3172).
// The last step, 95, comes from the matching fast ramp (227/96 and 227/101); repeating it is estimated.
const RAMP = [7, 8, 9, 11, 13, 15, 17, 19, 21, 24, 27, 30, 33, 37, 41, 45, 49, 53, 57, 62, 67, 72, 77, 83, 89, 95];
const FAST_STEPS = RAMP.slice(RAMP.indexOf(27));
const SLOW_STEPS = [0, ...RAMP];
const MAX_TEMPERATURE = 1000;
const PASSIVE_PERIOD = 2;

const SOURCE = {
  LAVA: { direction: 1, anim: 827, sound: 1019 },
  WATERFALL: { direction: -1, anim: 832, sound: 1006 },
};

function start(player, source, steps) {
  if (!Shared.questComplete(player) || !Shared.wornPreform(player)) return false;
  const state = Shared.workOf(player);
  const location = player.getLocation();
  // Re-clicks reset the pace (1001434:965, 1012; Wiki Temperature management).
  const again = state?.kind === "temperature" && state.source === source &&
    state.steps === steps && state.step > 0 && location.equals(state.origin);
  Shared.stopWork(player);
  Shared.setWork(player, { kind: "temperature", source, steps,
    step: again && steps === SLOW_STEPS ? 1 : 0, origin: location.clone() });
  return true;
}

function heat({ player }) {
  return start(player, SOURCE.LAVA, SLOW_STEPS);
}

function dunk({ player }) {
  return start(player, SOURCE.LAVA, FAST_STEPS);
}

function cool({ player }) {
  return start(player, SOURCE.WATERFALL, SLOW_STEPS);
}

function quench({ player }) {
  return start(player, SOURCE.WATERFALL, FAST_STEPS);
}

function stop(player) {
  const state = Shared.workOf(player);
  if (state?.kind !== "temperature") return;
  Shared.setWork(player, null);
  Shared.animate(player, -1);
}

function change(player, delta) {
  const temperature = Shared.get(player, Shared.VARBIT.TEMPERATURE);
  Shared.set(player, Shared.VARBIT.TEMPERATURE, Math.max(0, Math.min(MAX_TEMPERATURE, temperature + delta)));
}

function tick(player, now) {
  if (!Shared.wornPreform(player)) return;
  const state = Shared.workOf(player);
  // A finished lava run stays finished when the next tick passively cools its preform.
  const reachedMax = state?.source === SOURCE.LAVA && state.step > 0 &&
    Shared.get(player, Shared.VARBIT.TEMPERATURE) >= MAX_TEMPERATURE;
  if (now % PASSIVE_PERIOD === 0) change(player, -1);
  if (state?.kind !== "temperature") return;
  if (!player.getLocation().equals(state.origin)) {
    stop(player);
    return;
  }
  const temperature = Shared.get(player, Shared.VARBIT.TEMPERATURE);
  const done = state.source.direction > 0 ? reachedMax || temperature >= MAX_TEMPERATURE : temperature <= 0;
  if (done) {
    stop(player);
    return;
  }
  const step = state.steps[Math.min(state.step, state.steps.length - 1)];
  state.step++;
  Shared.animate(player, state.source.anim);
  Shared.sound(player, state.source.sound);
  change(player, state.source.direction * step);
}

module.exports = function attachTemperature(api) {
  api.onObjectInteraction(Shared.OBJECT.LAVA_POOL, { "Heat-preform": heat, "Dunk-preform": dunk });
  api.onObjectInteraction(Shared.OBJECT.WATERFALL, { "Cool-preform": cool, "Quench-preform": quench });
  Shared.onTick(tick);
  Shared.onStopWork(stop);
};

Object.assign(module.exports, { FAST_STEPS, SLOW_STEPS });
