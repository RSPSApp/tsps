"use strict";

const { rollBoost } = require("../skills/RollBoost");

// Shared helpers have no registration. Gameplay queries go to currently enabled providers.
function answer(api, request) {
  function query(name, payload = {}) {
    api.emitCustomEvent(name, payload);
    return payload;
  }
  request.services = Object.freeze({
    applyMapPatch: require("./MapPatch").applyMapPatch,
    consumables: { curePoison: player => require("../items/ConsumableEffects").curePoison(player) },
    food: Object.freeze({ isFoodItem: id => !!query("food:query-item", { id }).food }),
    get patches() { return query("farming:query-content").patches; },
    get patchModel() { return query("farming:query-content").patchModel; },
    crops: { herbs: () => query("farming:query-content").herbs?.() ?? [] },
    rollBoost: (player, skill) => rollBoost(api, player, skill),
    pickables: () => query("objects:query-pickables").rows ?? [],
    tree: (id, name) => query("woodcutting:query-tree", { id, name }).tree,
    rock: name => query("mining:query-rock", { name }).rock,
    get firemaking() { return query("firemaking:query-logs").logs; },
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
  });
}

module.exports = {
  name: "ContentServices",
  description: "Exposes selected gameplay operations to installed plugins.",
  register(api) {
    api.onCustomEvent("content:services", answer.bind(null, api));
  },
};
