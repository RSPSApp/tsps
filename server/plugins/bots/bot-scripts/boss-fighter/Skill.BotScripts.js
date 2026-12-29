"use strict";

// How well a boss fighter plays. A level is only numbers: how long it takes to notice a cue, how often it
// misses one, when it eats, whether it picks its weapon's best attack style, and whether it puts a prayer up just as a blow lands (`flicks`). The plan picks the level and may override the delay and the mistakes.

const LEVELS = Object.freeze({
  learner: Object.freeze({ picksStyle: false, reactionTicks: [2, 5], mistakePercent: 25, eatAtRatio: 0.6, offensivePrayer: false, boosts: false }),
  average: Object.freeze({ picksStyle: true, reactionTicks: [1, 3], mistakePercent: 8, eatAtRatio: 0.5, offensivePrayer: true, boosts: true }),
  expert: Object.freeze({ picksStyle: true, flicks: true, reactionTicks: [0, 1], mistakePercent: 1, eatAtRatio: 0.4, offensivePrayer: true, boosts: true }),
});
const LEVEL_IDS = Object.freeze(Object.keys(LEVELS));

/** The level a run plays at; a given `reactionTicks` is the longest delay, with the level's own spread below it. */
function skillOf(params) {
  const level = LEVELS[params.skill] ?? LEVELS.average;
  const [min, max] = level.reactionTicks;
  const slowest = params.reactionTicks ?? max;
  return {
    ...level,
    reactionTicks: [Math.max(0, slowest - (max - min)), slowest],
    mistakePercent: params.mistakePercent ?? level.mistakePercent,
  };
}

module.exports = { LEVELS, LEVEL_IDS, skillOf };
