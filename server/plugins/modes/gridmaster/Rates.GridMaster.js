/**
 * Also its shop rule, unlimited stock (`shop:keep-stock`), and no experience bought with Pest
 * Control or Soul Wars points (`minigame:xp-reward`).
 *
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

/** `shop:keep-stock`: a purchase leaves the shop's stock as it was, and a sale adds none. */
function keepStock(request) {
  if (Common.isPlaying(request?.player)) request.keep = true;
}

function refuseXpReward(claim) {
  if (Common.isPlaying(claim?.player) && rates.noXpRewards.includes(claim.minigame)) claim.allow = false;
}

module.exports = function attach(api) {
  api.onCustomEvent("shop:keep-stock", keepStock);
  api.onCustomEvent("minigame:xp-reward", refuseXpReward);
  api.onCustomEvent("slayer:task-reward", slayerTaskReward);
  api.onCustomEvent("minigame:points", minigamePoints);
  api.onCustomEvent("drops:boost-profile", dropBoost);
};
