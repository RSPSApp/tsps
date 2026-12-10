const { server } = require("./Game.PlayerScripts");
const { getPvpProfile } = require("./PvpAssignment.PlayerScripts");
const { resolveBotNodeContext } = require("./NodeContext.PlayerScripts");

function freezeBoostRules(entries) {
  return Object.freeze(
    entries.map(([skill, rule]) =>
      Object.freeze([skill, Object.freeze({ ...rule })])
    )
  );
}

const BOOST_RULES_BY_PROFILE = Object.freeze({
  standard: freezeBoostRules([
    ["attack", { flat: 3, percent: 0.1 }],
    ["strength", { flat: 3, percent: 0.1 }],
    ["defence", { flat: 3, percent: 0.1 }],
    ["ranged", { flat: 4, percent: 0.1 }],
    ["magic", { flat: 4, percent: 0 }],
  ]),
  veteran: freezeBoostRules([
    ["attack", { flat: 5, percent: 0.15 }],
    ["strength", { flat: 5, percent: 0.15 }],
    ["defence", { flat: 5, percent: 0.15 }],
    ["ranged", { flat: 5, percent: 0.15 }],
    ["magic", { flat: 4, percent: 0.15 }],
  ]),
  elite: freezeBoostRules([
    ["attack", { flat: 5, percent: 0.15 }],
    ["strength", { flat: 5, percent: 0.15 }],
    ["defence", { flat: 5, percent: 0.15 }],
    ["ranged", { flat: 5, percent: 0.15 }],
    ["magic", { flat: 4, percent: 0.15 }],
  ]),
});

function getTargetBoostLevel(player, skill, rule) {
  const max = server().maxLevel(player, skill);
  if (max <= 0) {
    return 0;
  }
  return max + Math.floor(max * Number(rule.percent ?? 0)) + Number(rule.flat ?? 0);
}

function ensureBoostLevel(player, skill, rule) {
  const S = server();
  const current = S.level(player, skill);
  const target = getTargetBoostLevel(player, skill, rule);
  if (target <= 0 || current >= target) {
    return false;
  }
  S.boostLevel(player, skill, target - current, target);
  return true;
}

class MaintainCombatBoostsActionNode {
  constructor(botStatesByName) {
    this.botStatesByName = botStatesByName;
  }

  tick(context) {
    const resolved = resolveBotNodeContext(context, this.botStatesByName, {
      requiredMode: "pvp",
      requireNotBusy: false,
      requireNotInCombat: true, // Preserve enemy stat drains until the fight ends.
      requireNoTraversalTransition: false,
    });
    if (!resolved) {
      return "failure";
    }

    const { player, state } = resolved;
    if (!state?.pvp || server().hitpoints(player) <= 0 || server().dying(player)) {
      return "failure";
    }

    const profile = getPvpProfile(state.pvp.profileId);
    const rules = BOOST_RULES_BY_PROFILE[profile?.id];
    if (!rules) {
      return "failure";
    }

    for (const [skill, rule] of rules) {
      ensureBoostLevel(player, skill, rule);
    }

    return "failure";
  }
}

module.exports = {
  MaintainCombatBoostsActionNode,
};
