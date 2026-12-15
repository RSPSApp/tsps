"use strict";

const { server, botOf, clicks, slotOf } = require("./Step.BotScripts");

const TOOL_KINDS = new Set(["axe", "pickaxe"]);

/**
 * Wields the best axe or pickaxe the bot can use at its level on this world (a members tool is
 * no tool on a free world) that it carries, with the click a player makes. Its tools come with its
 * account (the plan's `tools` setup); a bot with none fails the step.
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
      if (Object.values(S.equipment(bot) ?? {}).some((worn) => worn?.id === toolId)) return "success";
      const slot = slotOf(bot, toolId);
      if (slot < 0) return "failed";
      clicks(bot).sendUseItem(slot, "Wield");
      // Skilling can use the tool from inventory even when Attack is too low to wield it.
      return "success";
    },
  };
}

module.exports = {
  createEquipToolAction,
};
