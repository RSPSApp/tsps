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
  metadataCache = result;
  return result;
}

/** The native list enumerates quest IDs 1 through the size of table 0. */
function appendQuestRow(quest, cache) {
  const all = metadata(cache);
  const key = normalize(quest.name);
  const id = Math.max(0, ...[...all.values()].map(row => row.id?.[0] ?? 0)) + 1;
  if (all.has(key) || id >= 65535 || id !== cache.getDbTableRows(QUEST_TABLE).length + appendedRowCount + 1) {
    throw new Error(`Cannot append ${quest.name} to the native quest list`);
  }
  const rowId = 0x10000 + id;
  const mapIcon = quest.mapIconTemplate === undefined ? undefined : {
    templateId: quest.mapIconTemplate, coord: quest.list.startcoord?.[0],
  };
  if (mapIcon && (!Number.isInteger(mapIcon.templateId) || mapIcon.templateId < 0
    || mapIcon.templateId >= 0x10000 || !Number.isInteger(mapIcon.coord) || mapIcon.coord < 0 || mapIcon.coord > 0x3fffffff)) {
    throw new Error(`Invalid map marker for ${quest.name}`);
  }
  const pointsColumn = cache.getDbColumn(QUEST_TABLE, "questpoints_override") == null ? "questpoints" : "questpoints_override";
  const fields = {
    ...quest.list,
    id: [id],
    sortname: [quest.list.sortname?.[0] ?? quest.name],
    displayname: [quest.name],
    release_type: [2],
    type: [0],
    [pointsColumn]: [quest.questPoints ?? 0],
    unstartedstate: [(quest.startedValue ?? 1) - 1],
    endstate: [quest.completionValue ?? 2],
  };
  if (mapIcon) fields.mapelement = [rowId];
  const columns = {};
  for (const [name, values] of Object.entries(fields)) {
    const column = cache.getDbColumn(QUEST_TABLE, name);
    if (Number.isInteger(column)) columns[column] = values;
  }
  all.set(key, { ...fields, rowId });
  appendedRowCount++;
  return { rowId, tableId: QUEST_TABLE, columns, ...(mapIcon && { mapIcon }) };
}

let appendedRowCount = 0;
/** A registered quest's row in the cache quest table (matched by display name), or undefined. */
function questMetadata(quest, cache) {
  return metadata(cache).get(normalize(quest.name));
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
module.exports = { metadata, appendQuestRow, questMetadata, nativeQuestIndex, questRowById };
