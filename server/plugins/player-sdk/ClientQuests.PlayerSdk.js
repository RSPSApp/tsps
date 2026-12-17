"use strict";

// What a client can tell about quests and achievement diaries: the varps and varbits the server sent it (the cache's own quest
// list and diary tab read them the same way), compared with each quest's and diary tier's definition (static data).

/** Whether the quest is complete: its varbit or varp, as sent, has reached the cache row's end state; null for an unknown quest. */
function questComplete(core, vars, name) {
  const Runtime = require("../quests/QuestRuntime");
  const { questMetadata } = require("../quests/QuestList.QuestRuntime");
  const quest = Runtime.questNamed?.(name);
  if (!quest) return null;
  const end = questMetadata(quest, core.CacheDefinitions)?.endstate?.[0];
  const value = quest.varbitId !== undefined ? require("./ClientView.PlayerSdk").varbitOf(vars, quest.varbitId) : vars.varps[quest.varpId];
  if (!Number.isInteger(end) || end < 0) return null;
  return Number.isInteger(value) && value >= end;
}

/** Whether a diary tier ("karamja", "elite") is complete: its complete varbit, as sent. */
function diaryComplete(vars, diary, tier) {
  const data = require("../achievements/diaries/Data.AchievementDiaries").BY_KEY.get(diary)?.tiers?.[tier];
  if (!data) return false;
  return require("./ClientView.PlayerSdk").varbitOf(vars, data.completeVarbit) === (data.completeValue ?? 1);
}

module.exports = { questComplete, diaryComplete };
