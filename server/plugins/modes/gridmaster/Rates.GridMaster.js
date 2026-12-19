/**
 * The mode's rates besides experience (Wiki; data `rates`): 5x Slayer task points, boosted
 * minigame points and 8x drop rates on eligible drops. Each is asked where the game decides it
 * (`slayer:task-reward`, `minigame:points`, `minigame:chance`, the chompy kill credit,
 * BoostedDrops' `drops:boost-profile`, Farming's `farming:growth-rate`). Also its shop rule,
 * unlimited stock (`shop:keep-stock`), and no experience bought with Pest Control or Soul Wars
 * points (`minigame:xp-reward`).
 */
const Common = require("./Common.GridMaster");
const { uniqueRowsOnly } = require("../../bosses/yama/Contracts.Yama");

const { rates } = Common.DATA;

/** `farming:growth-rate`: asked once at startup, for the world (a world's own setting still wins). */
function growthRate(request) {
  request.rate = rates.farmingGrowth;
}

function slayerTaskReward(request) {
  if (Common.isPlaying(request?.player)) request.multiplier *= rates.slayerPoints;
}

function minigamePoints(request) {
  if (!Common.isPlaying(request?.player) || !(request.points > 0) || !rates.minigames.includes(request.minigame)) return;
  request.points = Math.floor(request.points * rates.minigamePoints);
}

/** `minigame:chance`: a listed find is that many times as likely. */
function minigameChance(request) {
  if (Common.isPlaying(request?.player) && rates.chances.includes(`${request.minigame}:${request.kind}`)) request.multiplier *= rates.minigamePoints;
}

/** `big-chompy-bird-hunting:kill-credit`: the chompy kill count's boost. */
function chompyKills(request) {
  if (Common.isPlaying(request?.player)) request.kills = Math.max(request.kills, rates.chompyKills);
}

function dropBoost(query) {
  if (!Common.isPlaying(query?.player)) return;
  query.rows = rates.dropRows;
  query.multiplier = rates.drops;
}

/** `npc-drops:add`: Yama rolls only his unique table here, never the standard one (Wiki Grid_Master/Boosted_drops: "Yama ONLY rolls drops from the unique table in Grid Master"). */
function yamaUniquesOnly(event) {
  if (Common.isPlaying(event?.player) && event.npc?.__yamaFight) uniqueRowsOnly(event);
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
  api.onCustomEvent("farming:growth-rate", growthRate);
  api.onCustomEvent("slayer:task-reward", slayerTaskReward);
  api.onCustomEvent("minigame:points", minigamePoints);
  api.onCustomEvent("minigame:chance", minigameChance);
  api.onCustomEvent("big-chompy-bird-hunting:kill-credit", chompyKills);
  api.onCustomEvent("drops:boost-profile", dropBoost);
  api.onCustomEvent("npc-drops:add", yamaUniquesOnly);
};
