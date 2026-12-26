/**
 * Zombie pirates at the Chaos Temple (Wilderness, level 11).
 *
 * The Wiki gives them two drop tables, and npc-drops.json carries both, each calibrated to the
 * rate the Wiki states:
 *
 *   zombie_pirate_2  "Regular drops"                  15% chance of loot beyond bones
 *   zombie_pirate    "Medium Wilderness Diary drops"  50% chance, once the Medium Wilderness
 *                                                     Diary is complete
 *
 * The exporter maps both alternatives. This explicitly chooses regular or diary loot for the
 * five Chaos Temple ids, regardless of the export's table order.
 *
 * The level-57 zombie pirates (Braindeath Island, Harmony Island) are a different monster with a
 * single table and are not touched here.
 *
 * An Ironman whom other players helped keeps loot in proportion to their own damage (keepOwnShare), and the members of an
 * Ironman group count together, for whose loot it is too (groupsTogether).
 */
const ZOMBIE_PIRATE_IDS = new Set([13489, 13490, 13491, 13492, 13493]);
const DIARY_TABLE = "zombie_pirate";
const REGULAR_TABLE = "zombie_pirate_2";
const DIARY = "wilderness";
const TIER = "medium";

let api = null;
/** Pirate -> [{ player, damage }]: every player's damage to it, the killing hit's too. The death clears the record. */
const damageAtDeath = new WeakMap();

/** Whether the player has completed the Medium Wilderness Diary (asked of the diary plugin). */
function diaryComplete(player) {
  const query = { player, diary: DIARY, tier: TIER, complete: false };
  api.emitCustomEvent("diary:is-complete", query);
  return query.complete === true;
}

/** npc-drops:table { player, npc, npcId, tables, table }: pick the diary table when it applies. */
function chooseTable(request) {
  if (!ZOMBIE_PIRATE_IDS.has(request.npcId)) return;
  if (!request.player) return;
  const tableId = diaryComplete(request.player) ? DIARY_TABLE : REGULAR_TABLE;
  const table = (request.tables || []).find((candidate) => candidate.table_id === tableId);
  if (table) request.table = table;
}

/** Read on the next tick, with every hit of this one counted, just before the death's own task clears the record. */
function rememberDamage({ npc, preventDeath }) {
  if (preventDeath || !ZOMBIE_PIRATE_IDS.has(npc.getId())) return;
  const { CountdownTask, TaskManager } = api.core;
  TaskManager.submit(new CountdownTask({}, 1, () => damageAtDeath.set(npc, npc.getCombat().getRecentDamagerEntries())));
}

const damageOf = (entries) => entries.reduce((sum, { damage }) => sum + damage, 0);

/**
 * "npc-drops:claim" { killer, npc, npcId }: the loot is the top damager's, with the members of an Ironman group counted
 * together, as in their share of it (ours: no source says how a group counts).
 */
function groupsTogether(claim) {
  if (!ZOMBIE_PIRATE_IDS.has(claim.npcId)) return;
  const request = { entries: damageAtDeath.get(claim.npc) ?? [], player: claim.killer };
  api.emitCustomEvent("ironman:top-damager", request);
  claim.killer = request.player;
}

/**
 * "ironman:shared-kill-keeps" { player, npc, npcId, drops, helpers, keep }: every amount becomes the Ironman's share of
 * it by damage, rounded down, and what comes to 0 is gone. Wiki, Zombie pirate, 28 January 2026: "the loot obtained will
 * be proportional to the damage dealt"; the update's own post: "This number always rounds down, meaning alchables that
 * drop as a single item won't appear, but things like runes, coins or blighted supplies will still drop."
 * Ours: the loot is the top damager's, as for any kill, so an Ironman with less damage gets none (no source says what they
 * get); only players' damage counts, so not the druids'; and a group mate's counts with the Ironman's own, here and for who
 * did the most (groupsTogether). With nothing left the drops stay as they are, unkept, so the Ironman gets the usual line
 * for a kill others helped with.
 */
function keepOwnShare({ npc, npcId, drops, helpers, keep }) {
  if (!ZOMBIE_PIRATE_IDS.has(npcId)) return;
  const entries = damageAtDeath.get(npc) ?? [];
  const total = damageOf(entries);
  const own = total - damageOf(entries.filter(({ player }) => helpers.includes(player)));
  const share = drops.map((drop) => ({ ...drop, amount: Math.floor((drop.amount * own) / total) })).filter(({ amount }) => amount > 0);
  if (share.length === 0) return;
  drops.splice(0, drops.length, ...share);
  keep.push(...share.map(({ itemId }) => itemId));
}

/** Wiki: the Chaos Temple pirates and Elder Chaos druids fight each other. */
function addTempleRivalry() {
  api.emitCustomEvent("npc-rivalries:add", {
    name: "Chaos Temple zombie pirates and Elder Chaos druids",
    sides: [[...ZOMBIE_PIRATE_IDS], [api.core.NpcIdentifiers.ELDER_CHAOS_DRUID]],
  });
}

module.exports = {
  name: "ZombiePirates",
  description: "Registers Chaos Temple pirate/druid hostility and selects the Medium Wilderness Diary pirate drop table. An Ironman other players helped keeps their share of a pirate's loot.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    pluginApi.onCustomEvent("npc-drops:table", chooseTable);
    pluginApi.onNpcBeforeDeath(rememberDamage);
    pluginApi.onCustomEvent("npc-drops:claim", groupsTogether);
    pluginApi.onCustomEvent("ironman:shared-kill-keeps", keepOwnShare);
    pluginApi.onServerStartup(addTempleRivalry);
  },
  _test: { chooseTable, diaryComplete, ZOMBIE_PIRATE_IDS, DIARY_TABLE, DIARY, TIER },
};
