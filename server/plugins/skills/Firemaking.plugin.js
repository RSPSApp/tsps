const Logs = require("./firemaking/Logs.Firemaking");
const Rest = require("./firemaking/Rest.Firemaking");
const PoisonDynamite = require("./firemaking/PoisonDynamite.Firemaking");
const Dynamite = require("./firemaking/Dynamite.Firemaking");
const LitDynamite = require("./firemaking/LitDynamite.Firemaking");

module.exports = {
  ...Logs,
  name: "Firemaking",
  config: {
    "Firemaking:tickRateMultiplier": require("./SkillActions").tickRateConfig("lighting retries and tending fires"),
  },
  description: "Firemaking: lighting logs in the inventory or on the ground, Forester campfire tending and resting, and dynamite, plain and poisoned.",
  register(api) {
    api.onCustomEvent("firemaking:query-logs", answerContent);
    Logs.attach(api);
    Rest.attach(api);
    PoisonDynamite.attach(api);
    Dynamite.attach(api);
    LitDynamite.attach(api);
  },
};

function answerContent(request) {
  const { canPlayerBurnLog, canLightFireAt, spawnFire, grantFiremakingLogXp } = Logs;
  request.logs = { canPlayerBurnLog, canLightFireAt, spawnFire, grantFiremakingLogXp,
    log: id => Logs.LIGHTABLE_LOGS_BY_ID.get(id) };
}
