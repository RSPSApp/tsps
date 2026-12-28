/**
 * The quests a player moved on, started and finished last. The quest list orders the quests in progress by the ten in
 * RECENT (client script 2245, mode 14); live sends the other two lists as well. Each varbit holds the quest's `id` in the
 * cache's quest table, newest first and 0 when empty. docs/quest-journal.md has the recordings.
 */
const { questMetadata } = require("./QuestList.QuestRuntime");

const RECENT = { attribute: "quests:recent", varbits: [16741, 16742, 16746, 16747, 16748, 16749, 16753, 16754, 16755, 16756] };
const STARTED = { attribute: "quests:last-started", varbits: [16760, 16761, 16762, 16763] };
const COMPLETED = { attribute: "quests:last-completed", varbits: [16767, 16768, 16772, 16773] };
const LISTS = [RECENT, STARTED, COMPLETED];

function idsIn(player, list) {
  const ids = player.getAttribute(list.attribute);
  return Array.isArray(ids) ? ids : [];
}

function send(player, list) {
  const ids = idsIn(player, list);
  list.varbits.forEach((varbit, place) => player.getPacketSender().sendVarbit(varbit, ids[place] ?? 0));
}

function save(player, list, ids) {
  player.setAttribute(list.attribute, ids);
  send(player, list);
}

/** Puts the quest at the front, where it was or not; the oldest drops off a full list. */
function putFirst(player, list, id) {
  save(player, list, [id, ...idsIn(player, list).filter((other) => other !== id)].slice(0, list.varbits.length));
}

/** Progress within one saved stage, without starting or completing the quest. */
function markProgress(api, player, quest) {
  const id = questMetadata(quest, api.core.CacheDefinitions)?.id?.[0];
  if (Number.isInteger(id)) putFirst(player, RECENT, id);
}

function remove(player, list, id) {
  const ids = idsIn(player, list);
  if (ids.includes(id)) save(player, list, ids.filter((other) => other !== id));
}

function onStageChanged(api, { player, quest, previous, stage }) {
  if (stage === previous) return;
  const id = questMetadata(quest, api.core.CacheDefinitions)?.id?.[0];
  if (!Number.isInteger(id)) return;
  const starts = quest.startedValue ?? 1;
  const ends = quest.completionValue ?? 2;
  if (stage < starts) {
    // Only a reset (::quest) takes a started quest back.
    for (const list of LISTS) remove(player, list, id);
    return;
  }
  if (previous < starts) putFirst(player, STARTED, id);
  if (stage < ends) {
    putFirst(player, RECENT, id);
    return;
  }
  remove(player, RECENT, id);
  // What a finished quest still counts afterwards (a reward to collect) isn't progress in it.
  if (previous < ends) putFirst(player, COMPLETED, id);
}

function onLogin({ player }) {
  for (const list of LISTS) send(player, list);
}

module.exports = function attachRecentQuests(api) {
  for (const list of LISTS) api.persistAttribute(list.attribute, []);
  api.onCustomEvent("quest:stage-changed", onStageChanged.bind(null, api));
  api.onPlayerLogin(onLogin);
};
module.exports.markProgress = markProgress;
module.exports.RECENT = RECENT;
module.exports.STARTED = STARTED;
module.exports.COMPLETED = COMPLETED;
