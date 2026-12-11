"use strict";

const { server, botOf } = require("./Step.BotScripts");

const TOOL_KINDS = new Set(["axe", "pickaxe"]);

/**
 * Wields the best axe or pickaxe the bot can use at its level on this world (a members tool is
 * no tool on a free world): bot-only setup, as a bot is set up holding its tool.
 */
function createEquipToolAction(spec) {
  if (!TOOL_KINDS.has(spec.tool)) {
    throw new Error(`[bot activities] unknown tool '${spec.tool}'`);
  }
  return {
    id: "equipTool",
    update(ctx) {
      const S = server();
      const bot = botOf(ctx);
      const toolId = S.bestTool(bot, spec.tool);
      if (!toolId) return "failed";
      return S.setup(bot, { equipment: [toolId] }).ok ? "success" : "failed";
    },
  };
}

module.exports = {
  createEquipToolAction,
};
