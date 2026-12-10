"use strict";

// Player script: a skilling routine (skilling/data/skilling-routines.json): chop, mine or fish until
// the inventory is full, then drop, sell, burn, smelt, cook or bank, and again. Each step is the
// clicks a player makes (skilling/), read through sdk.server. A tick script: the routine plays a
// step every turn of the bot.

const { listRoutines, compileRoutine, createRoutineRun } = require("./skilling/Routine.PlayerScripts");

const skilling = {
  id: "skilling",
  group: "skilling",
  name: "Skilling routine",
  description:
    "Plays a skilling routine where the bot stands (or at `area`): gathers until the inventory is full, then " +
    "drops, sells, burns, smelts, cooks or banks what it got, and starts over.",
  style: "tick",
  params: {
    routine: { type: "choice", label: "Routine", choices: listRoutines().map((routine) => routine.id), default: "normal_trees" },
    area: { type: "tile", label: "Where its spots are (x y plane); empty for where it stands" },
    pace: { type: "choice", label: "Pace", choices: ["bot", "human"], default: "bot" },
  },
  // Its own progress: the routine fails a stalled step itself and starts over.
  progress: () => true,
  onStart(ctx) {
    const S = ctx.sdk.server;
    const bot = S.self();
    const at = S.location(bot);
    const home = ctx.params.area ? { x: ctx.params.area.x, y: ctx.params.area.y, z: ctx.params.area.z ?? 0 } : { x: at.x, y: at.y, z: at.z };
    const routine = compileRoutine(ctx.params.routine);
    // Say so rather than click a tree or rock forever that the game refuses.
    const needed = Number(routine.skill?.min ?? 1);
    const has = routine.skill ? S.level(bot, routine.skill.id) : needed;
    if (has < needed) throw new Error(`${routine.id} needs ${routine.skill.id} ${needed}; the bot has ${has}`);
    ctx.skilling = createRoutineRun(routine, bot, { home, pace: ctx.params.pace });
  },
  tick(ctx) {
    ctx.skilling.turn(ctx.nowMs ?? Date.now());
    return undefined;
  },
  onStop(ctx) {
    ctx?.skilling?.stop();
  },
};

function registerScript(event) {
  event.register(skilling);
}

module.exports = {
  name: "SkillingScript",
  description: "Player script: the skilling routines (woodcutting, mining, fishing and what follows them), as one configurable script.",
  script: skilling,
  register(api) {
    api.onCustomEvent("sdk:collect-scripts", registerScript);
  },
};
