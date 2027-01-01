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
 *   always-drop).
 *
 * The lines, the same in every recorded kill (rsprox 227/910540, 910541, 910554, 234/00806 to 00808):
 * - Each player: "Nex dropped: <the two common drops, what everyone rewarded received of them together>", then "You were the MVP for this fight!" or
 *   "The MVP for this fight was: <name>.".
 * - After the kill's tasks, to the player alone: "<name> received a drop: Big bones", then one line for each other
 *   drop: its "Valuable drop"/"Untradeable drop" notification, or else "<name> received a drop: <drop> (Nex)".
 * - A tick later, a unique: "<name> received a drop: <unique> (Nex)" to everyone rewarded; its owner reads the
 *   notification instead when there is one. Its collection log line follows
 *   it, and a clue's notification (to its owner alone) comes then too (234/00806 t1922, 234/00808 t413).
 */
const Common = require("./Common.Nex");
const { inRagingEchoes } = require("../../items/EchoItems");

const BIG_BONES = 532;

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
 * Everything one kill gives, per player: [{ player, share, mvp, drops, parts, uniques, tertiary }], the last two
 * holding the same objects as `drops`: "npc-drops:roll" edits a drop in place (a clue becomes a scroll box), so its
 * item id is no way to know it afterwards. `random` decides each share-scaled entry (an entry kept with chance
 * `scale` is then rolled at its own rarity).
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
    const parts = commons.map((common) => partOf(common, share, bonus, echoes));
    drops.push(...parts.flat());
    const uniques = roll(player, (entry) => isUnique(entry) && random() < share * bonus);
    // Over 91% of the damage, the MVP's 10% takes the chance past the table's own: the rest is a second roll.
    const over = share * bonus - 1;
    if (over > 0) uniques.push(...roll(player, (entry) => isUnique(entry) && random() < over));
    const tertiary = roll(player, (entry) => isTertiary(entry) && random() < share);
    drops.push(...uniques, ...tertiary);
    return { player, share, mvp: player === mvp, drops, parts, uniques, tertiary };
  });
}

/** The kill's common drops, each the sum of every rewarded player's part, for "Nex dropped". */
function droppedOf(loot) {
  return loot[0].parts.flatMap((parts, i) => parts.map(({ itemId }, j) =>
    ({ itemId, amount: loot.reduce((sum, { parts: own }) => sum + own[i][j].amount, 0) })));
}

/** The ground options NpcDrops gives a kill's loot ("npc-drops:ground-options": the 200-tick monster-drop lifetime). */
function lootOptions(player, itemId, area) {
  const request = { player, itemId, area, options: {} };
  Common.api.emitCustomEvent("npc-drops:ground-options", request);
  return request.options;
}

function describe({ itemId, amount }) {
  const name = Common.core.ItemDefinition.forId(itemId)?.getName?.();
  return amount > 1 ? `${amount.toLocaleString("en-US")} x ${name}` : name;
}

function receivedLine(player, drop, from = Common.data.kill.receivedFrom) {
  return Common.data.kill.received.replace("[name]", () => player.getDisplayName()).replace("[drop]", () => describe(drop)) + from;
}

/** A drop's own line to its owner: the loot notification, or that they received it (a tertiary: only the notification). */
function tellOwner(player, drops, tertiary = []) {
  Common.api.emitCustomEvent("drops:notices", {
    player, drops,
    unnoticed: (drop) => tertiary.includes(drop) || player.sendMessage(receivedLine(player, drop)),
  });
}

/**
 * The received lines of a paid kill: [{ player, drops, uniques, tertiary }] as reward() returned them. A unique, and a
 * clue's notification (234/00808 t413: "Untradeable drop: Scroll box (elite)", the box on the floor at t412), come a tick
 * after the rest.
 */
function announce(paid = []) {
  const here = (player) => !Common.away(player);
  const later = ({ drops, uniques, tertiary }) => drops.filter((drop) => uniques.includes(drop) || tertiary.includes(drop));
  for (const entry of paid) {
    const { player, drops } = entry;
    if (!here(player)) continue;
    const bones = drops.filter((drop) => drop.itemId === BIG_BONES);
    for (const drop of bones) player.sendMessage(receivedLine(player, drop, ""));
    const held = later(entry);
    tellOwner(player, drops.filter((drop) => !bones.includes(drop) && !held.includes(drop)), entry.tertiary);
  }
  const rare = paid.filter((entry) => later(entry).length > 0);
  if (rare.length === 0) return;
  Common.later(Common.data.kill.uniqueDelay, () => {
    for (const entry of rare) {
      const { player, uniques, tertiary } = entry;
      const held = later(entry);
      const won = held.filter((drop) => uniques.includes(drop));
      if (here(player)) tellOwner(player, held, tertiary);
      for (const { player: other } of paid) {
        if (other !== player && here(other)) for (const drop of won) other.sendMessage(receivedLine(player, drop));
      }
    }
  });
}

/**
 * A death took five ticks before it was set to the recorded seven. A player whose death began that long before the
 * loot falls would have respawned by then, and found it where they stood: they still do, once the respawn is over,
 * not under her in the chamber they died in. (A death begun later lies in the chamber, as it always has.)
 */
const SHORT_DEATH_TICKS = 5;
const diedAt = new WeakMap();
const diedLongAgo = (player) => player.isFinishingDeath?.() === true && diedAt.has(player) &&
  Common.core.World.getProcessCycle() - diedAt.get(player) >= SHORT_DEATH_TICKS;

/** Runs `action` on the first tick the player's death is over (at most twenty ticks), in the world still or not. */
function afterDeath(player, action) {
  const { Task, TaskManager } = Common.core;
  let waited = 0;
  TaskManager.submit(new (class extends Task {
    constructor() {
      super(1, null, false);
    }
    execute() {
      if (player.isFinishingDeath?.() === true && ++waited < 20) return;
      this.stop();
      action();
    }
  })());
}

/**
 * The kill's loot, for each player who is owed some: under her by default; `placeOf(player)` gives { where, area }
 * otherwise. Returns what each got, for announce().
 */
function reward(fight, players, where, placeOf = () => ({ where, area: fight.arena.area })) {
  const { Item, ItemDefinition } = Common.core;
  const manager = Common.api.getItemOnGroundManager();
  const damagers = players.filter((player) => (fight.contribution.get(player) ?? 0) > 0);
  const { kill } = Common.data;
  const loot = rollLoot(fight.contribution, players);
  if (loot.length === 0) return [];
  const mvp = loot.find((entry) => entry.mvp).player;
  const dropped = kill.dropped.replace("[drops]", () => droppedOf(loot).map(describe).join(", "));
  return loot.map((entry) => {
    const { player } = entry;
    const { where: spot, area } = placeOf(player);
    // The kill is counted by the fight's own count(); this roll only logs the loot.
    // A unique's collection log line comes with its notification, a tick after the kill (234/00806 t1922).
    for (const drop of entry.uniques) drop.logAnnounceAfter = kill.uniqueDelay;
    const request = { player, npc: fight.boss, npcId: Common.data.npcs.nex, drops: entry.drops, damagers, countKill: false, ownNotices: true };
    // One Deadman sigil roll a kill, the MVP's, as any kill's is the top damager's.
    if (entry.mvp) Common.api.emitCustomEvent("sigils:kill-drops", request);
    Common.api.emitCustomEvent("npc-drops:roll", request);
    Common.api.emitCustomEvent("sigils:dropped", request);
    player.sendMessage(dropped);
    const put = (spot, area) => {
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
    };
    if (diedLongAgo(player)) afterDeath(player, () => { const later = placeOf(player); put(later.where, later.area); });
    else put(spot, area);
    // Each player's own unique has its sound with the kill (rsprox 806 t1921 and t3462, 807 t462, Grid Master worlds).
    Common.api.emitCustomEvent("unique-drops:given", { player, npcId: Common.data.npcs.nex, drops: request.drops });
    player.sendMessage(entry.mvp ? kill.mvp : kill.otherMvp.replace("[name]", () => mvp.getDisplayName()));
    return { player, drops: request.drops, uniques: entry.uniques, tertiary: entry.tertiary };
  });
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
  api.onCustomEvent("player:death-began", ({ player }) => { diedAt.set(player, Common.core.World.getProcessCycle()); });
  api.onCustomEvent("ironman:shared-kill-keeps", ironmanKeeps);
}

module.exports = { attach, reward, announce, rollLoot, shares };
