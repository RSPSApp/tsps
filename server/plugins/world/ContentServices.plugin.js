"use strict";

// The door from a separately installed plugin to code of the world's own plugins (docs/custom-content.md, "Services").
// A plugin that is installed from a ZIP can't require files of the server, so it asks:
//
//   const request = { services: null };
//   api.emitCustomEvent("content:services", request);   // from its own cache:ready handler or later
//
// Each part loads when it is first asked for, because the order in which plugins load counts.

const services = {
  /** Eating and drinking: what potions do (`curePoison`), and `isFoodItem`. */
  get consumables() { return require("../items/ConsumableEffects.js"); },
  get food() { return require("../items/Food.plugin.js"); },
  /** Farming: the patches, how one is kept, and the crops. */
  get patches() { return require("../skills/farming/Patches.Farming.js"); },
  get patchModel() { return require("../skills/farming/Model.Farming.js"); },
  get crops() { return require("../skills/farming/Data.Farming.js"); },
  /** More herbs and potions (`register`), and more creatures for box traps (`registerCreature`). */
  get herblore() { return require("../skills/herblore/Common.Herblore.js"); },
  get hunter() { return require("../skills/hunter/Data.Hunter.js"); },
  /** More pets (`addLatePets`), and a follower that becomes another one (`replaceFollowerNpc`). */
  get pets() { return require("../npcs/Pets.plugin.js"); },
  /** Hidden levels for a roll, from every plugin that gives them. */
  get rollBoost() { return require("../skills/RollBoost.js").rollBoost; },
  /** What stands on fields to pick. */
  get pickables() { return require("../objects/data/pickables.json"); },
  /** Quests and their dialogues, and scenes in which players can't click. */
  get quests() { return require("../quests/QuestRuntime.js"); },
  get scenes() { return require("../quests/QuestScenes.js"); },
  /** Builds the widgets of an interface. */
  get widgets() { return require("../interface/widgetGroup.js"); },
  /** The faces of a dialogue. */
  get DialogueExpression() { return require("../../src/main/typescript/elvarg/game/model/dialogues/DialogueExpression").DialogueExpression; },
  /** Which log and ore a tree and a rock give. */
  get woodcutting() { return require("../skills/Woodcutting.plugin.js"); },
  get mining() { return require("../skills/Mining.plugin.js"); },
  /** Which logs burn, and a fire of them. */
  get firemaking() { return require("../skills/firemaking/Logs.Firemaking.js"); },
};

function answer(request) { request.services = services; }

module.exports = {
  name: "ContentServices",
  description: "Gives installed plugins the parts of the world's own plugins that they build on.",
  register(api) {
    api.onCustomEvent("content:services", answer);
  },
};
