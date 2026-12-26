/** Pete Kayer's Challenges: what the units share - the plugin api, data/pete-kayers-challenges.json and the client's vars. */
const data = require("../data/pete-kayers-challenges.json");

let api = null;

function init(pluginApi) {
  api = pluginApi;
}

const cache = () => api.core.CacheDefinitions;

/** Saved per challenge and score, by the varbit's own name: varbits aren't saved, so login sends these again. */
const savedKey = (name) => `pete-kayer:${name}`;

function varbit(player, name, value) {
  player.getPacketSender().sendVarbit(cache().getVarbitId(name), value);
}

function readVarbit(player, name) {
  return player.getPacketSender().getVarbit(cache().getVarbitId(name));
}

/** Kept across logins, and nothing the client is told. */
function save(player, name, value) {
  player.setAttribute(savedKey(name), value);
}

/** A varbit kept across logins. */
function saveVarbit(player, name, value) {
  save(player, name, value);
  varbit(player, name, value);
}

/** The most a kept value can be: what its varbit holds, or 1 for what the client has none for. */
function mostOf(name) {
  const id = cache().getVarbitId(name);
  if (id === null) return 1;
  const { startBit, endBit } = cache().getVarbit(id);
  return 2 ** (endBit - startBit + 1) - 1;
}

/** Checked before it is counted with: a damaged save can hold a value that throws when it is made a number. */
function saved(player, name) {
  const value = player.getAttribute(savedKey(name));
  return Number.isInteger(value) ? Math.min(mostOf(name), Math.max(0, value)) : 0;
}

/** A challenge's pvp_tutorial row, with the columns the server needs. */
function row(name) {
  const id = cache().getDbRowId(name);
  const found = id == null ? null : cache().getDbRow(id);
  if (!found) return null;
  const table = cache().getDbTableId(data.table);
  const column = (title) => found.column(cache().getDbColumn(table, title)) ?? [];
  const stats = column("modified_stats");
  const items = column("modified_items");
  return {
    id,
    name,
    type: column("type")[0],
    title: column("title")[0],
    stats: Array.from({ length: stats.length / 3 }, (_, i) => stats.slice(i * 3, i * 3 + 3)),
    // What the challenge hands out: [inventory id, slot, item id, amount].
    items: Array.from({ length: items.length / 4 }, (_, i) => items.slice(i * 4, i * 4 + 4)),
  };
}

/** The challenge rows in the menu's order: a Start button's sub is the index. */
function menuRows() {
  return [...cache().getEnumValues(data.menuEnum)].sort(([a], [b]) => a - b).map(([, id]) => cache().getDbRowName(Number(id)));
}

module.exports = {
  init,
  data,
  get api() {
    return api;
  },
  get core() {
    return api.core;
  },
  savedKey,
  varbit,
  readVarbit,
  save,
  saveVarbit,
  saved,
  row,
  menuRows,
};
