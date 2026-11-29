/**
 * The mode's rates besides experience (Wiki; data `rates`): 5x Slayer task points, boosted
 * minigame points and 8x drop rates on eligible drops. Each is asked where the game decides it
 * (`slayer:task-reward`, `minigame:points`, BoostedDrops' `drops:boost-profile`). Farming's 5x
 * growth is the farming plugin's world rate, which defaults to it on a Grid Master world.
 */
const Common = require("./Common.GridMaster");

const { rates } = Common.DATA;

function slayerTaskReward(request) {
  if (Common.isPlaying(request?.player)) request.multiplier *= rates.slayerPoints;
}

function minigamePoints(request) {
  if (!Common.isPlaying(request?.player) || !(request.points > 0) || !rates.minigames.includes(request.minigame)) return;
  request.points = Math.floor(request.points * rates.minigamePoints);
}

function dropBoost(query) {
  if (!Common.isPlaying(query?.player)) return;
  query.rows = rates.dropRows;
  query.multiplier = rates.drops;
}

module.exports = function attach(api) {
  api.onCustomEvent("slayer:task-reward", slayerTaskReward);
  api.onCustomEvent("minigame:points", minigamePoints);
  api.onCustomEvent("drops:boost-profile", dropBoost);
};
