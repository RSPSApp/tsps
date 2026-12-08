/**
 * Fletching (docs/fletching.md): every recipe on the Wiki's Fletching page, from
 * data/fletching.json, with menus, messages and animations from rsprox captures.
 */

const Shared = require("./fletching/Shared.Fletching");

/** "fletching:shafts": the arrow shafts request.logId fletches into, how many and the XP, for content that fletches as it chops (a league relic); a log with no arrow-shaft recipe answers nothing. */
function answerShafts(request) {
  const shaft = Shared.getCore().ItemIdentifiers.ARROW_SHAFT;
  const recipe = Shared.getRecipes().find((candidate) => candidate.outputId === shaft
    && candidate.materials.some((material) => material.ids.includes(request.logId)));
  if (!recipe) return;
  request.itemId = recipe.outputId;
  request.amount = recipe.amount;
  request.xp = recipe.xp;
}

const UNITS = [
  Shared,
  require("./fletching/Recipes.Fletching"),
  require("./fletching/Spool.Fletching"),
  require("./fletching/Diaries.Fletching"),
];

// The fletching recipes as plain data, for a plugin that lists or plans fletching
// (fletching:describe). A material's `ids` are alternatives; `tool` names an entry of `tools`.
function describeFletching(event) {
  const tools = require("./data/fletching.json").tools;
  event.source = {
    tools: Object.fromEntries(Object.entries(tools).map(([name, items]) => [name, items.map(Shared.itemId)])),
    recipes: Shared.getRecipes().map((recipe) => ({
      group: recipe.group, outputId: recipe.outputId, amount: recipe.amount, level: recipe.level, xp: recipe.xp, tool: recipe.tool ?? null,
      materials: recipe.materials.map((material) => ({ ids: [...material.ids], amount: material.amount })),
      quest: recipe.quest ? { ...recipe.quest } : null, unlock: recipe.unlock ?? null,
    })),
  };
}

module.exports = {
  answerShafts,
  name: "Fletching",
  description: "Fletching: every Wiki recipe for bows, arrows, bolts and more, with menus and animations, plus an arrow shaft event for other content.",
  members: true,
  register(api) {
    for (const unit of UNITS) unit.init?.(api);
    for (const unit of UNITS) unit.attach?.(api);
    api.onCustomEvent("fletching:shafts", answerShafts);
    api.onCustomEvent("fletching:describe", describeFletching);
  },
};
