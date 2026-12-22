/**
 * Nex's loot, shared out by damage as the Wiki describes ("Nex", drop mechanics), on the ground under her as
 * captured. Her uniques, tertiaries and bones are her table's in data/definitions/npc-drops.json (the Wiki's):
 * - Everyone present as she dies with a minimum share of the damage to Nex, her mages and the reavers
 *   is owed loot (the Wiki gives no figure: `loot.minShare` is ours), even if they have gone by the time
 *   Wrath lands. Those who died or left before her death get nothing, and their share is not given out.
 * - "Two common drops are guaranteed after each kill": one from each of data/nex.json's two tables, the same two for
 *   everyone and never more (all 125 kills in rsprox 227/910376 to 910554 and 234/00806 to 03284). Each player gets
 *   their share of its amount, but no less than its floor however little they did (86 soul runes each in 227/910541)
 *   and no more than its cap (10,000 air, fire or water runes). In Leagues V the Nihil shards are tripled (its launch post;
 *   227/910540, 910554), in no other league: Demonic Pacts' has more too, but no source or recording says how many.
 * - Uniques: "1/43 ... divided by contribution", so every player rolls the unique entries with their
 *   chance scaled by their share; tertiaries likewise.
 * - The MVP (most damage) gets +10% quantities, +10% unique chance (alone too: 1.1/43) and the big bones (her table's
 *   always-drop), and is told "You were the MVP for this fight!" (captured).
 */
const Common = require("./Common.Nex");
const { inRagingEchoes } = require("../../items/EchoItems");

const isUnique = (entry) => entry.section === "Uniques";
const isTertiary = (entry) => entry.section === "Tertiary";

/** Each present player's share of the damage, the MVP among them. */
function shares(contribution, present) {
  const { minShare } = Common.data.loot;
  let total = 0;
  for (const amount of contribution.values()) total += amount;
  const owed = [];
  let mvp = null;
  for (const player of present) {
    const amount = contribution.get(player) ?? 0;
    const share = total > 0 ? amount / total : 0;
    if (share < minShare) continue;
    owed.push({ player, share });
    if (!mvp || amount > (contribution.get(mvp) ?? 0)) mvp = player;
  }
  return { owed, mvp };
}

function roll(player, entryFilter) {
  const request = { player, npcId: Common.data.npcs.nex, drops: [], entryFilter };
  Common.api.emitCustomEvent("npc-drops:roll-table", request);
  return request.drops;
}

/** The kill's two common drops: one entry of each table, with the amount to share out. */
function rollCommons(random) {
  return Common.data.loot.commons.map((entries) => {
    let left = random() * entries.reduce((sum, entry) => sum + entry.weight, 0);
    const entry = entries.find((each) => (left -= each.weight) < 0) ?? entries.at(-1);
    const [min, max] = entry.amount;
    return { entry, amount: min + Math.floor(random() * (max - min + 1)) };
  });
}

/** A player's part of a common drop, and of what comes with it (sharks and prayer potions). */
function partOf({ entry, amount: rolled }, share, bonus, echoes) {
  const amount = echoes ? rolled * (entry.ragingEchoes ?? 1) : rolled;
  const part = ({ item, floor, cap = Infinity, noted = false }, whole) =>
    ({ itemId: item, amount: Math.max(floor, Math.floor(Math.min(cap, whole * share) * bonus)), noted });
  return [part(entry, amount), ...(entry.with ? [part(entry.with, amount * entry.with.per)] : [])];
}

/**
 * Everything one kill gives, per player: [{ player, share, mvp, drops }]. `random` decides each
 * share-scaled entry (an entry kept with chance `scale` is then rolled at its own rarity).
 */
function rollLoot(contribution, present, random = Math.random) {
  const { owed, mvp } = shares(contribution, present);
  if (owed.length === 0) return [];
  const { mvpBonus } = Common.data.loot;
  const commons = rollCommons(random);
  return owed.map(({ player, share }) => {
    const bonus = player === mvp ? mvpBonus : 1;
    const drops = [];
    if (player === mvp) drops.push(...roll(player, (entry) => entry.always === true));
    const echoes = inRagingEchoes(Common.api, player);
    for (const common of commons) drops.push(...partOf(common, share, bonus, echoes));
    drops.push(...roll(player, (entry) => {
      if (!isUnique(entry) && !isTertiary(entry)) return false;
      const scale = isUnique(entry) ? share * bonus : share;
      return random() < scale;
    }));
    // Over 91% of the damage, the MVP's 10% takes the chance past the table's own: the rest is a second roll.
    const over = share * bonus - 1;
    if (over > 0) drops.push(...roll(player, (entry) => isUnique(entry) && random() < over));
    return { player, share, mvp: player === mvp, drops };
  });
}

/** The ground options NpcDrops gives a kill's loot ("npc-drops:ground-options": the Wiki's 200-tick tradeable lifetime). */
function lootOptions(player, itemId, area) {
  const request = { player, itemId, area, options: {} };
  Common.api.emitCustomEvent("npc-drops:ground-options", request);
  return request.options;
}

/**
 * The kill's loot, for each player who is owed some: under her by default; `placeOf(player)` gives { where, area }
 * otherwise.
 */
function reward(fight, players, where, placeOf = () => ({ where, area: fight.arena.area })) {
  const { Item, ItemDefinition } = Common.core;
  const manager = Common.api.getItemOnGroundManager();
  const damagers = players.filter((player) => (fight.contribution.get(player) ?? 0) > 0);
  for (const entry of rollLoot(fight.contribution, players)) {
    const { player } = entry;
    const { where: spot, area } = placeOf(player);
    // The kill is counted by the fight's own count(); this roll only logs the loot.
    const request = { player, npc: fight.boss, npcId: Common.data.npcs.nex, drops: entry.drops, damagers, countKill: false };
    Common.api.emitCustomEvent("npc-drops:roll", request);
    for (const drop of request.drops) {
      if (!Number.isInteger(drop.itemId) || drop.amount <= 0) continue;
      const noteId = ItemDefinition.forId(drop.itemId).getNoteId();
      const itemId = drop.noted && noteId >= 0 && ItemDefinition.forId(noteId).isNoted() ? noteId : drop.itemId;
      if (ItemDefinition.forId(itemId).isStackable()) {
        manager.registerLocation(player, new Item(itemId, drop.amount), spot, area, lootOptions(player, itemId, area));
      } else {
        for (let i = 0; i < drop.amount; i++) manager.registerLocation(player, new Item(itemId, 1), spot, area, lootOptions(player, itemId, area));
      }
    }
    if (entry.mvp) player.sendMessage(Common.data.kill.mvp);
  }
}

/** Nex already selects the eligible recipient (present as she died) before sending their personal roll. */
function ironmanKeeps(request) {
  const fight = request.npc?.__nexFight;
  if (request.npcId !== Common.data.npcs.nex || !fight || fight.stopped ||
      fight.boss !== request.npc || fight.stage !== "ended") return;
  if (!shares(fight.contribution, fight.rewarded ?? fight.players()).owed.some(({ player }) => player === request.player)) return;
  request.keep.push(...request.drops.map((drop) => drop.itemId));
}

function attach(api) {
  api.onCustomEvent("ironman:shared-kill-keeps", ironmanKeeps);
}

module.exports = { attach, reward, rollLoot, shares };
