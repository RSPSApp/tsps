/**
 * Transcript conditions with an exact wording that the player's own state settles: a quest completed, a diary tier
 * completed, a number of coins carried. `data/dialogue-common-conditions.json` lists the steps answered this way (page ->
 * step id -> the condition as the page words it). Plugins answer first.
 *
 * A step goes on the list once a native talk has shown that what its branch says is taken or given is taken or given,
 * and that a reward is not given twice. A step whose wording has changed since is not answered.
 */
const { DIARIES } = require("../../achievements/diaries/Data.AchievementDiaries");
const { coinTest } = require("../DialogueHandouts.plugin");
const STEPS = require("../data/dialogue-common-conditions.json");

/** [pattern, name group, whether it asks for a completed one]. A name with more to it ("X, but has not ...") is no quest's. */
const COMPLETED = [
  // "If the player has completed Demon Slayer", "If player hasn't finished ...", "If the player has not yet completed ..."
  [/^if (?:the )?player has(| not|n't) (?:yet )?(?:completed|finished) (.+)$/i, 2, (m) => m[1] === ""],
  // "If Royal Trouble is complete", "If Monkey Madness II is not completed", "If The Giant Dwarf hasn't been completed"
  [/^if (.+?) (?:is|has)(| not|n't)(?: been)? completed?$/i, 1, (m) => m[2] === ""],
  [/^(before completing|after completing|after the completion of) (.+)$/i, 2, (m) => !/^before/i.test(m[1])],
];

/** Whether the quest or diary tier of this name is completed; null for a name that is neither. */
function isCompleted(api, player, name) {
  const [, first, tier, area] = /^the (?:(.+) )??(easy|medium|hard|elite) (?:tier of the )?(?:(.+?) )?(?:achievement )?diary$/i.exec(name) ?? [];
  if (tier) {
    const diary = DIARIES.find((entry) => entry.name.toLowerCase() === (first ?? area)?.toLowerCase());
    const request = { player, diary: diary?.key, tier: tier.toLowerCase() };
    api.emitCustomEvent("diary:is-complete", request);
    return request.complete ?? null;
  }
  // "The Dig Site quest" is The Dig Site, while Doric's Quest has the word in its name.
  for (const asked of [name, name.replace(/ quest$/, "")]) {
    const request = { player, name: asked };
    api.emitCustomEvent("quest:is-complete", request);
    if (typeof request.complete === "boolean") return request.complete;
  }
  return null;
}

/** What the wording says about this player: true, false, or null when it is none of the above. */
function readCondition(api, player, text) {
  const coins = coinTest(text);
  if (coins) return coins(player.getInventory().getAmount(api.core.ItemIdentifiers.COINS));
  const plain = String(text ?? "").trim().replace(/[:.]$/, "");
  for (const [pattern, name, wanted] of COMPLETED) {
    const match = pattern.exec(plain);
    const completed = match && isCompleted(api, player, match[name]);
    if (typeof completed === "boolean") return completed === wanted(match);
  }
  return null;
}

/** The answer for a listed step, or null. */
function commonCondition(api, player, page, stepId, text) {
  const steps = Object.hasOwn(STEPS, page ?? "") ? STEPS[page] : null;
  return steps && Object.hasOwn(steps, stepId ?? "") && steps[stepId] === text ? readCondition(api, player, text) : null;
}

module.exports = { commonCondition, readCondition, STEPS };
