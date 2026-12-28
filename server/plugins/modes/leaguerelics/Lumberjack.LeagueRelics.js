/**
 * Lumberjack (https://oldschool.runescape.wiki/w/Lumberjack_(Raging_Echoes_League)), Raging
 * Echoes' tier 1 relic: the Echo axe (a crystal axe with no requirement, in Woodcutting's own
 * table), a failed chop's second 50% chance, logs straight to the bank, the axe's toggles (logs
 * burnt for their Firemaking XP, the default, or fletched into arrow shafts for the Fletching XP,
 * whatever the level; a bruma root into kindling), and fires that never fail to light.
 */
const Common = require("./Common.LeagueRelics");
const EchoTool = require("./EchoTool.LeagueRelics");

let api;
let core;
let effect;

function active(player) {
  return Common.effectActive(player, effect);
}

/** The axe's effects need the axe, carried or wielded (Wiki); the sure fires do not. */
function withTool(player) {
  return active(player) && EchoTool.holdsTool(core, player, effect);
}

function secondChance(request) {
  if (!request.success && withTool(request.player) && Math.random() < effect.secondChance) request.success = true;
}

/** A chopped log is burnt, fletched into shafts for the bank, or banked as it is. */
function gather(request) {
  const { player, itemId, amount } = request;
  if (request.stored >= amount || request.skill !== core.Skill.WOODCUTTING || !withTool(player)) return;
  const logs = amount - request.stored;
  const current = EchoTool.mode(player, effect);
  if (current === "burn") {
    const fire = { logId: itemId, xp: null };
    api.emitCustomEvent("firemaking:log-xp", fire);
    if (fire.xp > 0) {
      player.getSkillManager().addExperiences(core.Skill.FIREMAKING, fire.xp * logs);
      request.stored = amount;
      // The Burn tasks hear the logs, as the Echo harpoon's cooked catch is heard (rsprox 227/910440), and as the Echo axe's burnt maple log is (rsprox 234/3275 tick 5802: league_task_burn_maple_logs goes from 0 to 1 on the tick it burns).
      api.emitCustomEvent("league:log-burnt", { player, itemId, amount: logs, tasks: true });
      return;
    }
  }
  if (current === "fletch") {
    const shafts = { logId: itemId, itemId: null, amount: 0, xp: null };
    api.emitCustomEvent("fletching:shafts", shafts);
    if (shafts.itemId && Common.bank(player, shafts.itemId, shafts.amount * logs)) {
      player.getSkillManager().addExperiences(core.Skill.FLETCHING, shafts.xp * logs);
      request.stored = amount;
      return;
    }
  }
  if (Common.bank(player, itemId, logs)) request.stored = amount;
}

/** Woodcutting's room (`storage:room` for Woodcutting only): burnt logs need none; fletched ones the shafts' or the logs'. */
function room(request) {
  const { player, itemId } = request;
  if (request.room || request.skill !== core.Skill.WOODCUTTING || !withTool(player)) return;
  const current = EchoTool.mode(player, effect);
  if (current === "burn") {
    const fire = { logId: itemId, xp: null };
    api.emitCustomEvent("firemaking:log-xp", fire);
    if (fire.xp > 0) {
      request.room = true;
      return;
    }
  }
  if (current === "fletch") {
    const shafts = { logId: itemId, itemId: null, amount: 0, xp: null };
    api.emitCustomEvent("fletching:shafts", shafts);
    if (shafts.itemId && Common.bankHasRoom(player, shafts.itemId, shafts.amount)) {
      request.room = true;
      return;
    }
  }
  if (Common.bankHasRoom(player, itemId)) request.room = true;
}

/** At the Wintertodt the axe fletches roots into kindling (Wiki, Echo axe). Burning leaves them roots, as the infernal axe does. */
function fletchRoot(root) {
  if (withTool(root.player) && EchoTool.mode(root.player, effect) === "fletch") root.fletched = true;
}

function lights(request) {
  if (active(request.player)) request.success = true;
}

module.exports = function attach(pluginApi) {
  api = pluginApi;
  core = api.core;
  effect = Common.data.effects.lumberjack;
  EchoTool.attach(api, effect);
  api.onCustomEvent("woodcutting:attempt", secondChance);
  api.onCustomEvent("storage:gather", gather);
  api.onCustomEvent("storage:room", room);
  api.onCustomEvent("wintertodt:root-chopped", fletchRoot);
  api.onCustomEvent("firemaking:light-roll", lights);
};
