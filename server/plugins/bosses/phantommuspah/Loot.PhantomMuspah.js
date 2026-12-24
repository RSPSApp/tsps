/**
 * The Phantom Muspah's kill and loot (docs/phantom-muspah.md):
 * - Five ticks into its death (captured): "Your Phantom Muspah kill count is: N." (varp
 *   total_muspah_kills), the fight's length against the personal best, and the loot (its Wiki
 *   table in npc-drops.json) on its centre tile.
 * - Charged ice, for a kill under 3:00 when the player has none (Wiki); its untradeable-drop
 *   message is the loot drop notification's (captured after the drop lines).
 * - A Venator shard comes with no regular loot and no supplies (Wiki).
 * - The frozen cache opens into its own Wiki table (pre-roll 1/50: another cache, an Ancient icon
 *   or a Venator shard).
 */
const fs = require("fs");
const path = require("path");
const Common = require("./Common.PhantomMuspah");
const Lair = require("./Lair.PhantomMuspah");
const Scoreboard = require("./Scoreboard.PhantomMuspah");
const Achievements = require("./CombatAchievements.PhantomMuspah");
const { sendBossKillCount } = require("../../interface/BossKillCount.plugin");
const BOSS_NAME = "Phantom Muspah";


/**
 * A fight's length as the Muspah's messages print it: m:ss.SS with precise timing on, else m:ss
 * to the nearest second (captured: Grid Master's "0:35" for 58 ticks).
 */
function formatTicks(ticks, precise = true) {
  if (!precise) {
    const total = Math.round(ticks * 0.6);
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
  }
  const seconds = ticks * 0.6;
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${(seconds % 60).toFixed(2).padStart(5, "0")}`;
}

/** Whether the player has precise timing on (the "option_precise_timing" varbit). */
function preciseTiming(player) {
  const id = Common.core?.CacheDefinitions?.getVarbitId?.("option_precise_timing");
  return Number.isInteger(id) && player?.getPacketSender?.()?.getVarbit?.(id) === 1;
}

/**
 * The kill stands from its last hitpoint, also for a player who dies with it and has respawned by now
 * (docs/npc-drops.md, "A kill as its player dies"). Their lair is gone, so only the count, its tasks and the times are left.
 */
function onMuspahDeath({ npc, killer }) {
  const fight = npc?.__muspahFight?.session?.quest ? null : npc?.__muspahFight;
  if (!fight) return;
  const player = fight.player;
  const left = fight.stopped;
  if (left && !(fight.over && fight.session.ended && player.isRegistered())) return;
  if (killer !== player) {
    if (!left) fight.finished();
    return;
  }
  const kills = Common.count(player, Common.KILLS_ATTRIBUTE) + 1;
  player.setAttribute(Common.KILLS_ATTRIBUTE, kills);
  player.getPacketSender().sendConfig(Common.data.kill.killCountVarp, kills);
  sendBossKillCount(player, `Your Phantom Muspah kill count is: <col=ff0000>${kills}</col>.`);
  Achievements.judge(fight);
  // Live tells the Muspah's tasks between the count and the duration (15 of 15 kills, e.g. rsprox 227/910663 tick 799).
  Common.api.emitCustomEvent("combat-achievements:tell", { player });
  // From its appearance to this moment, five ticks into its death (captured: 108 ticks, 1:04.80).
  const ticks = Common.core.World.getProcessCycle() - fight.startCycle;
  const best = Common.count(player, Common.BEST_TICKS_ATTRIBUTE);
  const precise = preciseTiming(player);
  if (!best || ticks < best) {
    player.setAttribute(Common.BEST_TICKS_ATTRIBUTE, ticks);
    Common.api.emitCustomEvent("boss:personal-best", { player, boss: BOSS_NAME, ticks });
    player.sendMessage(`Fight duration: <col=ff0000>${formatTicks(ticks, precise)}</col> (new personal best)`);
  } else {
    player.sendMessage(`Fight duration: <col=ff0000>${formatTicks(ticks, precise)}</col>. Personal best: ${formatTicks(best, precise)}`);
  }
  Scoreboard.won(ticks);
  fight.lootTicks = ticks;
  if (!left) fight.finished();
}

/**
 * The loot lands on the Muspah's centre tile (captured). A player who dies with it loses it with the lair (ours, as
 * Zulrah's). For one who has left alive the lair is gone, so it lies by the crevice, where they come out (ours).
 */
function lootOnCentre(event) {
  const npc = event.npc;
  const session = npc?.__muspahFight?.session;
  if (!session) return;
  event.lostWithDeath = true;
  if (session.ended) {
    event.location = Lair.exitLocation();
    event.area = null;
    return;
  }
  const centre = Math.floor(npc.getSize() / 2);
  event.location = npc.getLocation().clone().add(centre, centre);
  event.exit = Lair.exitLocation();
}

/** In the inventory or a bank tab; the search tab only holds copies of what the tabs hold. */
function owns(player, itemId) {
  if (player.getInventory().getAmount(itemId) > 0) return true;
  const searchTab = Common.core.Bank.BANK_SEARCH_TAB_INDEX;
  return (player.getBanks?.() ?? []).some((bank, tab) => tab !== searchTab && bank?.getAmount?.(itemId) > 0);
}

let regularIds = null;

/** The item ids of all the Muspah's loot but the uniques: its main table, the shared tables' items and the supplies. */
function regularLoot() {
  if (regularIds) return regularIds;
  const read = (name) => JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "..", "data", "definitions", name), "utf8"));
  const { tables } = read("npc-drops.json");
  const shared = read("npc-drop-subtables.json");
  const list = Array.isArray(tables) ? tables : Object.values(tables);
  const table = list.find((entry) => entry.table_id === "phantom_muspah");
  const seen = new Set();
  const { CHAOS_TALISMAN, NATURE_TALISMAN } = Common.core.ItemIdentifiers;
  const idsOf = (entries) => (entries ?? []).flatMap((entry) => {
    if (entry.location_talisman) return [CHAOS_TALISMAN, NATURE_TALISMAN];
    if (!entry.shared_table) return Number.isInteger(entry.item_id) ? [entry.item_id] : [];
    if (seen.has(entry.shared_table)) return [];
    seen.add(entry.shared_table);
    return idsOf(shared[entry.shared_table]?.entries);
  });
  regularIds = new Set(idsOf((table?.entries ?? []).filter((entry) => entry.section !== "Unique")));
  return regularIds;
}

/**
 * Charged ice for a quick kill, and nothing regular beside a Venator shard: "If the player gets a Venator shard, they
 * will not get any other drop" (Wiki). Tertiary drops stay: a recorded shard came with a brimstone key (rsprox 235/03329).
 */
function editDrops(event) {
  const fight = event.npc?.__muspahFight;
  if (!fight || !Array.isArray(event.drops)) return;
  const { ItemIdentifiers } = Common.core;
  const { player } = event;
  if (event.drops.some((drop) => drop.itemId === ItemIdentifiers.VENATOR_SHARD)) {
    const regular = regularLoot();
    for (let i = event.drops.length - 1; i >= 0; i--) {
      if (regular.has(event.drops[i].itemId)) event.drops.splice(i, 1);
    }
  }
  const ticks = fight.lootTicks ?? Infinity;
  if (ticks < Common.data.kill.chargedIceTicks && !owns(player, ItemIdentifiers.CHARGED_ICE)) {
    // Its "Untradeable drop: Charged ice" is the loot drop notification's (ValueWarnings), as captured.
    event.drops.push({ itemId: ItemIdentifiers.CHARGED_ICE, amount: 1, noted: false });
  }
}

// ------------------------------------------------------------------ the frozen cache

function weighted(entries) {
  const total = entries.reduce((sum, entry) => sum + entry.weight, 0);
  let roll = Math.random() * total;
  for (const entry of entries) {
    roll -= entry.weight;
    if (roll < 0) return entry;
  }
  return entries[entries.length - 1];
}

/** The source the cache's reward names on "drops:rolled". */
const CACHE_SOURCE = "Phantom Muspah";

/** One of the cache's rewards: [itemId, amount]. */
function rollCache() {
  const { frozenCache } = Common.data;
  const { ItemIdentifiers } = Common.core;
  const pre = frozenCache.preRoll;
  let roll = Math.floor(Math.random() * pre.outOf);
  for (const entry of pre.entries) {
    if (roll < entry.weight) return { itemId: ItemIdentifiers[entry.item], amount: 1 };
    roll -= entry.weight;
  }
  const entry = weighted(frozenCache.entries);
  if (entry.essence) {
    const [min, max, step] = weighted(entry.essence.map(([lo, hi, by, weight]) => ({ value: [lo, hi, by], weight }))).value;
    const amount = min + step * Common.randomInt(0, Math.floor((max - min) / step));
    return { itemId: ItemIdentifiers.ANCIENT_ESSENCE, amount };
  }
  return { itemId: ItemIdentifiers[entry.item], amount: entry.amount, noted: entry.noted === true };
}

/** The cache's own slot frees up, so its one reward always fits. */
function openCache({ player, itemId }) {
  const { ItemIdentifiers, ItemDefinition } = Common.core;
  if (itemId !== ItemIdentifiers.FROZEN_CACHE) return false;
  const inventory = player.getInventory();
  if (!inventory.contains(ItemIdentifiers.FROZEN_CACHE)) return true;
  inventory.delete(ItemIdentifiers.FROZEN_CACHE, 1);
  const reward = rollCache();
  // "drops:rolled" { player, source, drops }: content may change the reward before it is given (a
  // league drops the ancient icon as the ancient sceptre).
  const drops = [reward];
  Common.api.emitCustomEvent("drops:rolled", { player, source: CACHE_SOURCE, drops });
  Object.assign(reward, drops[0] ?? {});
  let rewardId = reward.itemId;
  if (reward.noted) {
    const noteId = ItemDefinition.forId(rewardId).getNoteId();
    if (noteId >= 0) rewardId = noteId;
  }
  if (reward.itemId === ItemIdentifiers.FROZEN_CACHE) player.sendMessage(Common.data.frozenCache.anotherCache);
  // "phantom-muspah:frozen-cache" { player, itemId }: the opened cache gave another cache,
  // for a league's "Obtain a Frozen Cache from a Cache".
  Common.api.emitCustomEvent("phantom-muspah:frozen-cache", { player, itemId: reward.itemId });
  inventory.adds(rewardId, reward.amount);
  inventory.refreshItems();
  // Another cache, the ancient icon, a Venator shard and ancient essence have collection log slots. No recording shows a
  // cache filling one for the first time; it follows the ore pack's (227/910574 tick 7697).
  Common.api.emitCustomEvent("collection-log:obtain", { player, itemId: reward.itemId, amount: reward.amount });
  return true;
}

function sendKillCount({ player }) {
  const kills = Common.count(player, Common.KILLS_ATTRIBUTE);
  if (kills > 0) player.getPacketSender().sendConfig(Common.data.kill.killCountVarp, kills);
}

/** Combat Achievements counts kills from before it, from the Muspah's own count. */
function answerKillCount(request) {
  if (!request?.player || !request.counts) return;
  const kills = Common.count(request.player, Common.KILLS_ATTRIBUTE);
  if (kills > (Number(request.counts["Phantom Muspah"]) || 0)) request.counts["Phantom Muspah"] = kills;
}

function attachLoot(api) {
  api.persistAttribute(Common.KILLS_ATTRIBUTE, 0);
  api.persistAttribute(Common.BEST_TICKS_ATTRIBUTE, 0);
  api.onNpcDeath(onMuspahDeath);
  api.onCustomEvent("npc-drops:location", lootOnCentre);
  api.onCustomEvent("npc-drops:roll", editDrops);
  api.onCustomEvent("combat-achievements:kill-count", answerKillCount);
  api.onPlayerLogin(sendKillCount);
  api.onItemAction("Frozen cache", { Open: openCache });
}

module.exports = { attachLoot, formatTicks, rollCache, openCache };
