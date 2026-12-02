/**
 * Grid Master's grid as this cache has it (docs/gridmaster.md): the event row's grid, its 49
 * tiles (row-major, as the client's script 8142 places them) and the reward slots. The layout of
 * the client's state comes from its own scripts:
 *
 * - tile n is task id n; it is complete when bit n % 32 of `bingo_challenge_complete_var_<n / 32>`
 *   is set (script 8281), and its partial count is `bingo_challenge_progress_<n>` (script 8280),
 *   read as a bit set for a tile whose task row says so (column `bitcount`, script 8278);
 * - reward slot s (0-6 the rows, 7-13 the columns, 14-15 unused diagonals, 16 + n tile n) takes
 *   two bits at (s % 16) * 2 of `bingo_rewards_perm_<s / 16>` (script 8275): 0 until claimed,
 *   then the choice taken, from 1 (script 8117 draws any value above 0 as claimed).
 */
const EVENT_ROW = 6926;
/** DB table columns, by the gameval names. */
const EVENT_GRID = 0;
const GRID_TILES = 2;
const GRID_REWARDS = 3;
const SELECTION_REWARDS = 0;
const ACTION = { name: 0, bitcount: 8 };
const REWARD = {
  name: 0, description: 1, xpAllStats: 5, quests: 7, objects: 8, lamp: 9, diaries: 10,
  combatAchievements: 11, relic: 12, masteries: 13, confirm: 16,
};

const SIZE = 7;
const TILES = SIZE * SIZE;
/** Reward slots before the first tile's: seven rows, seven columns, two diagonals. */
const FIRST_TILE_SLOT = 2 * SIZE + 2;

let grid = null;

/** A column's values, or an empty list. */
function column(row, index) {
  return row.columns.get(index) ?? [];
}

function build(CacheDefinitions) {
  const rowOf = (id) => {
    const row = CacheDefinitions.getDbRow(id);
    if (!row) throw new Error(`Grid Master: the cache has no DB row ${id}`);
    return row;
  };
  const event = rowOf(EVENT_ROW);
  const table = rowOf(column(event, EVENT_GRID)[0]);
  const tuples = column(table, GRID_TILES);
  const selections = column(table, GRID_REWARDS);
  if (tuples.length !== TILES * 4 || selections.length !== FIRST_TILE_SLOT + TILES) {
    throw new Error(`Grid Master: the grid has ${tuples.length / 4} tiles and ${selections.length} reward slots`);
  }
  const reward = (id) => {
    const row = rowOf(id);
    const first = (key) => column(row, REWARD[key])[0] ?? null;
    return {
      id,
      name: String(first("name") ?? ""),
      description: String(first("description") ?? ""),
      xpAllStats: Number(first("xpAllStats") ?? 0),
      quests: [...column(row, REWARD.quests)],
      objects: [...column(row, REWARD.objects)],
      lamp: [...column(row, REWARD.lamp)],
      diaries: [...column(row, REWARD.diaries)],
      combatAchievements: [...column(row, REWARD.combatAchievements)],
      relic: first("relic"),
      masteries: [...column(row, REWARD.masteries)],
      confirm: first("confirm"),
    };
  };
  const slots = selections.map((id) => column(rowOf(id), SELECTION_REWARDS).map(reward));
  const tiles = [];
  for (let n = 0; n < TILES; n++) {
    const [action, count, points, difficulty] = tuples.slice(n * 4, n * 4 + 4).map(Number);
    const row = rowOf(action);
    tiles.push({
      id: n, row: Math.floor(n / SIZE), column: n % SIZE, action, count, points, difficulty,
      name: String(column(row, ACTION.name)[0] ?? ""),
      bitcount: Number(column(row, ACTION.bitcount)[0] ?? 0) === 1,
      slot: FIRST_TILE_SLOT + n,
    });
  }
  const line = (slot, label, ids) => ({ slot, label, tiles: ids });
  const range = [...Array(SIZE).keys()];
  const lines = [
    ...range.map((r) => line(r, `row ${r + 1}`, range.map((c) => r * SIZE + c))),
    ...range.map((c) => line(SIZE + c, `column ${c + 1}`, range.map((r) => r * SIZE + c))),
  ];
  return { tiles, lines, slots };
}

/** The grid, read from the cache once. */
function load(CacheDefinitions) {
  grid ??= build(CacheDefinitions);
  return grid;
}

/** The `quest` table's columns: its name and the rows it requires. */
const QUEST = { displayname: 2, requirementQuests: 25 };

/**
 * The quest and every quest it requires, from the cache's `quest` table, each listed before what it
 * requires: `league:complete-quests` completes a list in reverse.
 */
function questTree(CacheDefinitions, name, missing = {}) {
  const rows = CacheDefinitions.getDbTableRows(CacheDefinitions.getDbTableId("quest"));
  const named = (wanted) => rows.find((row) => column(row, QUEST.displayname)[0] === wanted);
  const root = named(name);
  // Not silently: a reward named differently from its quest would complete the quest alone.
  if (!root) throw new Error(`Grid Master: the cache's quest table has no quest named ${name}`);
  const order = [];
  const seen = new Set();
  const visit = (row) => {
    if (!row || seen.has(row.id)) return;
    seen.add(row.id);
    for (const id of column(row, QUEST.requirementQuests)) visit(CacheDefinitions.getDbRow(Number(id)));
    for (const extra of missing[column(row, QUEST.displayname)[0]] ?? []) visit(named(extra));
    order.push(String(column(row, QUEST.displayname)[0]));
  };
  visit(root);
  return order.reverse();
}

module.exports = { load, questTree, SIZE, TILES, FIRST_TILE_SLOT };
