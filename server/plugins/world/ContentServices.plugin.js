"use strict";

// Resolve lazily so installing a consumer never changes plugin registration order.
// Only named operations cross this boundary. Keep module state and lookup tables private.
const services = Object.freeze({
  consumables: { curePoison: player => require("../items/ConsumableEffects").curePoison(player) },
  food: { isFoodItem: id => require("../items/Food.plugin").isFoodItem(id) },
  patches: {
    find: (player, id) => require("../skills/farming/Data.Farming").CACHE.patches.find(patch =>
      patch.id === id && require("../skills/farming/Patches.Farming").nearPatch(player, patch)),
    stateFor: (player, patch) => require("../skills/farming/Patches.Farming").stateFor(player, patch),
    syncPatch: (player, patch) => require("../skills/farming/Patches.Farming").syncPatch(player, patch),
  },
  patchModel: { resetWillowBranches: (...args) => require("../skills/farming/Model.Farming").resetWillowBranches(...args) },
  crops: {
    herbs: () => [...require("../skills/farming/Data.Farming").CROPS.values()]
      .filter(crop => crop.type === "HERB").map(({ seed, produce }) => ({ seed, produce })),
  },
  rollBoost: (...args) => require("../skills/RollBoost").rollBoost(...args),
  pickables: () => structuredClone(require("../objects/data/pickables.json").pickables),
  quests: {
    registerQuest: (api, definition) => require("../quests/QuestRuntime").registerQuest(api, definition),
    questStartMessage: (...args) => require("../quests/QuestRuntime").questStartMessage(...args),
    startDialogue: (...args) => require("../quests/QuestRuntime").startDialogue(...args),
  },
  scenes: { holdSceneClicks: (...args) => require("../quests/QuestScenes").holdSceneClicks(...args) },
  get widgets() {
    const { TYPE_RECTANGLE, TYPE_TEXT, TYPE_GRAPHIC, TYPE_MODEL, createWidgetGroup } = require("../interface/widgetGroup");
    return { TYPE_RECTANGLE, TYPE_TEXT, TYPE_GRAPHIC, TYPE_MODEL, createWidgetGroup };
  },
  tree(id, name) {
    const trees = require("../skills/Woodcutting.plugin");
    const tree = trees.TREES_BY_OBJECT_ID.get(id) ?? trees.TREES_BY_NAME.get(name);
    return tree && { ...tree };
  },
  rock(name) {
    const rock = require("../skills/Mining.plugin").ROCK_BY_NAME.get(name);
    return rock && { ...rock };
  },
  get firemaking() {
    const logs = require("../skills/firemaking/Logs.Firemaking");
    const { canPlayerBurnLog, canLightFireAt, spawnFire, grantFiremakingLogXp } = logs;
    return { canPlayerBurnLog, canLightFireAt, spawnFire, grantFiremakingLogXp,
      log: id => logs.LIGHTABLE_LOGS_BY_ID.get(id) };
  },
});
for (const service of Object.values(Object.getOwnPropertyDescriptors(services))) {
  if (typeof service.value === "object") Object.freeze(service.value);
}

function answer(request) { request.services = services; }

module.exports = {
  name: "ContentServices",
  description: "Exposes selected gameplay operations to installed plugins.",
  register(api) {
    api.onCustomEvent("content:services", answer);
  },
};
