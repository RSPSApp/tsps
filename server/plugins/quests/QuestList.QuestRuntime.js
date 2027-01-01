/** Cache 241 quest DB table 0. Column names are resolved through gamevals. */
const QUEST_TABLE = 0;
const normalize = value => String(value).toLowerCase().replace(/[^a-z0-9]/g, '');
let metadataCache;
function metadata(cache) {
  if (metadataCache) return metadataCache;
  if (!cache?.getDbTableRows) return new Map();
  const columns = cache.getDbColumns(QUEST_TABLE);
  const result = new Map();
  for (const row of cache.getDbTableRows(QUEST_TABLE)) {
    const data = { rowId: row.id };
    for (const name of columns) data[name] = row.column(cache.getDbColumn(QUEST_TABLE, name));
    result.set(normalize(data.displayname?.[0]), data);
  }
  for (const quest of [...listed]) addRow(result, quest);
  metadataCache = result;
  return result;
}

/**
 * Quests that the cache's table doesn't have, from registerQuest's `list`: { rowId, members?, difficulty?, length? }. `rowId` is a
 * free row number that stays the same, from 70000. The client gets the same rows with the same `id` (world/ClientContent): it asks for the
 * quests from 1 up to their count, so a quest that can't be shown is refused before it takes a number.
 */
const MAX_NAME = 80;
const listed = [];
function addRow(rows, quest) {
  const key = normalize(quest.name);
  if (!rows.size) return;
  if (rows.has(key)) {
    listed.splice(listed.indexOf(quest), 1);
    console.error(`[quests] ${quest.name} is not listed: the quest list has that name already`);
    return;
  }
  const blank = Object.fromEntries(Object.keys(rows.values().next().value).map(name => [name, []]));
  const id = Math.max(...[...rows.values()].map(row => Number(row.id?.[0]) || 0)) + 1;
  quest.id = id;
  rows.set(key, { ...blank, sortname: [quest.name], displayname: [quest.name], type: [0], members: [Number(quest.members)],
    difficulty: [quest.difficulty], length: [quest.length], questpoints_override: [quest.points], endstate: [quest.endState], id: [id], rowId: quest.rowId });
}
/** Whether two definitions with a `list` are one quest: the same row, name and place and end of its progress. */
function sameListing(one, other) {
  const of = def => [def.key, def.list?.rowId, normalize(def.name), def.varpId, def.completionValue ?? 2];
  const own = of(other);
  return of(one).every((value, index) => value === own[index]);
}
function listQuest(def) {
  const { rowId, members = true, difficulty = 0, length = 0 } = def.list;
  const same = quest => normalize(quest.name) === normalize(def.name);
  const quest = { key: def.key, rowId, name: def.name, varp: def.varpId, endState: def.completionValue ?? 2, points: def.questPoints || 0, members, difficulty, length };
  if (!Number.isInteger(rowId) || rowId < 70000 || listed.some(quest => quest.rowId === rowId)) throw new Error(`${def.key}: list.rowId must be a free number from 70000`);
  if (listed.some(same)) throw new Error(`${def.key}: the quest list has a quest named ${def.name} already`);
  if (!normalize(def.name) || def.name.length > MAX_NAME) throw new Error(`${def.key}: a listed quest needs a name of at most ${MAX_NAME} characters`);
  if (!Number.isInteger(def.varpId) || def.varpId < 0) throw new Error(`${def.key}: a listed quest keeps its progress in a varp of its own (varpId)`);
  const conflict = listed.find(row => row.varp === def.varpId);
  if (conflict) throw new Error(`${def.key}: progress varp ${def.varpId} belongs to ${conflict.key}`);
  listed.push(quest);
  if (metadataCache) addRow(metadataCache, quest);
}
/** Those with a number in the list, in its order. */
function listedQuests(cache) {
  metadata(cache);
  return listed.filter(quest => quest.id !== undefined);
}
/**
 * A registered quest's row in the cache quest table (matched by display name), or undefined. A row from a `list` is only for the quest
 * that brought it, and that quest has no other: when its row was left out, the one under its name is another quest's, and so are its
 * journal and progress.
 */
function questMetadata(quest, cache) {
  const row = metadata(cache).get(normalize(quest.name));
  const owner = listed.find(({ rowId }) => rowId === row?.rowId)?.key;
  return owner === (quest.list ? quest.key : undefined) ? row : undefined;
}
/** Native 399:7 children use the cache id column, independent of visual order or filters. */
function nativeQuestIndex(quests, cache) {
  const all = [...metadata(cache).values()];
  const byRow = new Map(all.map(row => [row.rowId, row]));
  const registered = new Map();
  for (const quest of quests) {
    const row = questMetadata(quest, cache);
    if (row) registered.set(row.rowId, quest);
  }
  const result = new Map();
  for (const row of all) {
    let current = row;
    const seen = new Set();
    while (current && !registered.has(current.rowId) && !seen.has(current.rowId)) {
      seen.add(current.rowId);
      current = byRow.get(current.parent_quest?.[0]);
    }
    const id = row.id?.[0];
    if (current && registered.has(current.rowId) && Number.isInteger(id) && id >= 0 && id < 65535) {
      result.set(id, registered.get(current.rowId));
    }
  }
  return result;
}
function questRowById(id, cache) {
  if (!Number.isInteger(id) || id < 0) return undefined;
  return [...metadata(cache).values()].find(row => row.id?.[0] === id);
}
module.exports = { listQuest, sameListing, listedQuests, metadata, questMetadata, nativeQuestIndex, questRowById };
