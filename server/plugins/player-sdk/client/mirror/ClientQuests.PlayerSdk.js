"use strict";

// What a client can tell about quests and achievement diaries: the varps and varbits the server sent it (the cache's own quest
// list and diary tab read them the same way), compared with each quest's and diary tier's definition (static data).

/** Whether the quest is complete: its varbit or varp, as sent, has reached the cache row's end state; null for an unknown quest. */
function questComplete(core, vars, name) {
  const Runtime = require("../../../quests/QuestRuntime");
  const { questMetadata } = require("../../../quests/QuestList.QuestRuntime");
  const quest = Runtime.questNamed?.(name);
  if (!quest) return null;
  const end = questMetadata(quest, core.CacheDefinitions)?.endstate?.[0];
  const value = quest.varbitId !== undefined ? require("./ClientView.PlayerSdk").varbitOf(vars, quest.varbitId) : vars.varps[quest.varpId];
  if (!Number.isInteger(end) || end < 0) return null;
  return Number.isInteger(value) && value >= end;
}

/** Whether a diary tier ("karamja", "elite") is complete: its complete varbit, as sent. */
function diaryComplete(vars, diary, tier) {
  const data = require("../../../achievements/diaries/Data.AchievementDiaries").BY_KEY.get(diary)?.tiers?.[tier];
  if (!data) return false;
  return require("./ClientView.PlayerSdk").varbitOf(vars, data.completeVarbit) === (data.completeValue ?? 1);
}

const first = (column, fallback = undefined) => column?.[0] ?? fallback;

/** Each registered quest with its cache row, and every row's quest name (requirement_quests holds row ids). */
function questRows(core) {
  const Runtime = require("../../../quests/QuestRuntime");
  const { questMetadata } = require("../../../quests/QuestList.QuestRuntime");
  const rows = [];
  for (const quest of Runtime.getRegisteredQuests()) {
    const row = questMetadata(quest, core.CacheDefinitions);
    if (row) rows.push({ quest, row });
  }
  return { rows, nameOfRow: new Map(rows.map(({ quest, row }) => [row.rowId, quest.name])) };
}

/** Whether the client is on the permanent Deadman world, by the world flags it was sent (scripts 1138, 6942 and 2237). */
function permanentDeadman(core, vars) {
  const flags = vars.varps[core.CacheDefinitions.getVarpId("map_flags_cached")] ?? 0;
  const bit = (n) => (flags >> n & 1) === 1;
  return bit(29) && !bit(30) && !bit(26) && !(bit(25) && !bit(23) && bit(4));
}

/**
 * Every quest as the quest list and its overview show it: `{ name, state, members, difficulty, requirements, startNpc, start }`.
 * `state` is "not_started", "in_progress" or "complete": the quest's var as sent, against the cache row's start and end states.
 * `requirements` is in `unmetRequirements`' shape (`skills` by name, `quests` by name) plus `questPoints` and `combat`;
 * on the permanent Deadman world the list leaves Defence levels out (script 5992).
 * `query`: `name` (one quest), `state` (only quests in it).
 */
function questStates(core, vars, query = {}) {
  const { varbitOf } = require("./ClientView.PlayerSdk");
  const { rows, nameOfRow } = questRows(core);
  const skillName = new Map(Object.keys(core.Skill).filter((key) => typeof core.Skill[key]?.getIndex === "function")
    .map((key) => [core.Skill[key].getIndex(), key.toLowerCase()]));
  const noDefence = permanentDeadman(core, vars);
  const out = [];
  for (const { quest, row } of rows) {
    if (query.name && quest.name !== query.name) continue;
    const value = quest.varbitId !== undefined ? varbitOf(vars, quest.varbitId) : vars.varps[quest.varpId];
    const end = first(row.endstate);
    let state = "not_started";
    if (Number.isInteger(value) && Number.isInteger(end) && end >= 0 && value >= end) state = "complete";
    else if (Number.isInteger(value) && value > first(row.unstartedstate, 0)) state = "in_progress";
    if (query.state && state !== query.state) continue;
    const skills = {};
    const stats = row.requirement_stats ?? [];
    for (let i = 0; i + 1 < stats.length; i += 2) {
      if (noDefence && stats[i] === core.Skill.DEFENCE.getIndex()) continue;
      skills[skillName.get(stats[i]) ?? String(stats[i])] = stats[i + 1];
    }
    const coord = first(row.startcoord);
    const npc = first(row.startnpc);
    out.push({
      name: quest.name,
      state,
      members: first(row.members) === 1,
      difficulty: first(row.difficulty, null),
      requirements: {
        skills,
        quests: (row.requirement_quests ?? []).map((rowId) => nameOfRow.get(rowId)).filter(Boolean),
        questPoints: first(row.requirement_questpoints, 0),
        combat: first(row.requirement_combat, 0),
      },
      startNpc: Number.isInteger(npc) && npc >= 0 ? { id: npc, name: core.NpcDefinition?.forId?.(npc)?.getName?.() ?? null } : null,
      // The overview's "Show on Map" point, a packed coord: z << 28 | x << 14 | y.
      start: Number.isInteger(coord) && coord >= 0 ? { x: (coord >> 14) & 0x3fff, y: coord & 0x3fff, z: (coord >> 28) & 3 } : null,
    });
  }
  return out;
}

/** The quest points the quest tab shows: varp 101, as sent. */
function questPoints(vars) {
  return vars.varps[require("../../../quests/QuestRuntime").QUEST_POINTS_VARP] ?? 0;
}

/**
 * The achievement diary tab, one entry per diary tier: `{ diary, name, tier, done, total, complete, claimed, tasks }`. `done` is
 * the tier's task count varbit as sent, `complete` its complete varbit, `claimed` whether its reward was taken; `tasks` are the
 * journal's task texts. The client is sent how many tasks are done, not which, so a script is not told either.
 * `query`: `diary` (its key, "varrock"), `tier` ("easy"...).
 */
function diaryStates(vars, query = {}) {
  const { DIARIES, TIERS, taskText } = require("../../../achievements/diaries/Data.AchievementDiaries");
  const { varbitOf } = require("./ClientView.PlayerSdk");
  const out = [];
  for (const diary of DIARIES) {
    if (query.diary && diary.key !== query.diary) continue;
    for (const tier of TIERS) {
      const data = diary.tiers?.[tier];
      if (!data || (query.tier && tier !== query.tier)) continue;
      out.push({
        diary: diary.key,
        name: diary.name,
        tier,
        done: varbitOf(vars, data.countVarbit) ?? 0,
        total: data.tasks.length,
        complete: varbitOf(vars, data.completeVarbit) === (data.completeValue ?? 1),
        claimed: (varbitOf(vars, data.rewardVarbit) ?? 0) > 0,
        tasks: data.tasks.map(taskText),
      });
    }
  }
  return out;
}

/** The quest's row in the quest list, by its name: the slot a click on that row sends. Null for a quest the list does not have. */
function questListSlot(core, name) {
  const slot = questRows(core).rows.find(({ quest }) => quest.name === name)?.row.id?.[0];
  return Number.isInteger(slot) && slot >= 0 ? slot : null;
}

module.exports = { questListSlot, questComplete, diaryComplete, questStates, questPoints, diaryStates };
