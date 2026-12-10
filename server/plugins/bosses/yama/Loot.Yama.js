/**
 * Yama's loot order (Wiki: Yama#Drops). NpcDrops rolls the table's rows each on their own, so a kill could
 * hold a dossier and a standard row (a dossier and 150 law runes, seen). The Wiki's order is a chain the first
 * success of which ends the loot: unique table, dossier, lockbox, shards, then the standard table; the
 * tertiaries (Yami, the clue) are rolled apart. The chain is in data/yama.json (kill.lootChain); NpcDrops' boosts (the world's
 * boss rare multiplier, the chance rules) apply to each row as to the table's own.
 */
const Common = require("./Common.Yama");

/**
 * A row's chance in its stage, with the kill's boosts: `boost(itemId)` is `{ multiplier, outOf }` (NpcDrops' rules: the
 * world's boss rare multiplier on a boss's uniques, and plugins' npc-drops:chance rules by the row's name, which may also
 * give a floor of 1 in `outOf`).
 */
function rowChance(stage, row, boost) {
  const [weight, outOf] = stage.chance;
  const total = stage.rows.reduce((sum, [, , w]) => sum + w, 0);
  const { multiplier = 1, outOf: floor = 0 } = boost?.(row[0]) ?? {};
  return Math.min(1, Math.max((weight / outOf) * (row[2] / total) * multiplier, floor > 0 ? 1 / floor : 0));
}

/** The chain's winning row as a drop, or null when every stage misses. */
function rollChain(random = Math.random, boost = null) {
  for (const stage of Common.data.kill.lootChain.stages) {
    const chances = stage.rows.map((row) => rowChance(stage, row, boost));
    const hit = chances.reduce((sum, chance) => sum + chance, 0);
    if (random() >= Math.min(1, hit)) continue;
    // One row of the stage, by its own chance.
    let roll = random() * hit;
    let index = chances.findIndex((chance) => (roll -= chance) < 0);
    if (index < 0) index = chances.length - 1;
    const [itemId, amount] = stage.rows[index];
    return { itemId, amount, noted: false };
  }
  return null;
}

/** NpcDrops' boosts for this kill: the world's boss rare multiplier on the table's uniques and the chance rules' by name. */
function boostsFor(event, table) {
  const names = new Map((table?.entries ?? []).map((entry) => [entry.item_id, entry.name ?? ""]));
  const bossMultiplier = table?.boss ? Number(Common.api.getPluginConfig?.("NpcDrops:bossRareMultiplier", 1)) : 1;
  const rules = [];
  const npcName = event.npc?.getDefinition?.()?.getName?.() ?? null;
  Common.api.emitCustomEvent("npc-drops:chance", { player: event.player, npc: event.npc, npcId: event.npcId, source: npcName, rules });
  return (itemId) => {
    const name = names.get(itemId) ?? "";
    let multiplier = Number.isFinite(bossMultiplier) && bossMultiplier > 1 ? bossMultiplier : 1;
    let outOf = 0;
    for (const rule of rules) {
      if (!rule.pattern?.test(name)) continue;
      if (Number.isFinite(rule.multiplier)) multiplier *= rule.multiplier;
      if (rule.outOf > 0) outOf = Math.max(outOf, rule.outOf);
    }
    return { multiplier, outOf };
  };
}

/**
 * "npc-drops:add" (before the contracts' own handler): swaps the table's own unique rolls for the chain's,
 * and drops the standard row when the chain hits.
 */
function orderLoot(event) {
  const fight = event.npc?.__yamaFight;
  if (event.npcId !== Common.data.npcs.yama || !fight) return;
  // Reads the table through NpcDrops' describe event, as Contracts.Yama.js (`keepSections`) does.
  const request = { player: event.player, npc: event.npc, npcId: event.npcId, source: null };
  Common.api.emitCustomEvent("npc-drops:describe", request);
  const table = request.source?.table;
  const chainIds = new Set(Common.data.kill.lootChain.stages.flatMap((stage) => stage.rows.map(([itemId]) => itemId)));
  const standard = new Set((table?.entries ?? [])
    .filter((entry) => entry.section !== "Unique" && entry.section !== "Contract")
    .flatMap((entry) => [entry.item_id, ...(entry.bonus_drops ?? []).map((bonus) => bonus.item_id)]));
  const hit = rollChain(Math.random, boostsFor(event, table));
  const rows = event.drops.filter((row) => !chainIds.has(row.itemId) && !(hit && standard.has(row.itemId)));
  if (hit) rows.push(hit);
  event.drops.length = 0;
  event.drops.push(...rows);
}

function attachLoot(api) {
  api.onCustomEvent("npc-drops:add", orderLoot);
}

module.exports = { attachLoot, rollChain, orderLoot };
