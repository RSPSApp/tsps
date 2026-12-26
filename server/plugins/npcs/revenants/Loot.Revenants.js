/**
 * Revenant loot (docs/revenants.md): the shared drop table under the revenant for its killer,
 * ether into an absorbing bracelet, and an amulet of avarice noting eligible loot. Each kill in the
 * caves also counts towards the Revenant maledictus.
 */
const { REVENANT_IDS, MALEDICTUS_ID, ITEMS, inCaves } = require("./Data.Revenants");
const { resetHeals } = require("./Combat.Revenants");
const { rollDrops, avariceNotes } = require("./Drops.Revenants");
const Bracelet = require("./Bracelet.Revenants");
const Maledictus = require("./Maledictus.Revenants");
const Revenants = require("./Common.Revenants");

const AMULET_SLOT = 2;
/** The Ghosts task's id in the cache's slayer_task table. */
const GHOSTS_TASK = 12;

function isRevenant(npcId) {
  return REVENANT_IDS.includes(npcId);
}

/** The revenant death hooks own loot. Keep the imported tables available for lookup. */
function claimLoot(event) {
  if (isRevenant(event.npcId) || event.npcId === MALEDICTUS_ID) event.handled = true;
}

/**
 * Whether the unique table gets its Slayer task rate. Revenants also count for a Ghosts task, but "this boosted rate
 * is not applied if the player is assigned ghosts" (Wiki, Revenants).
 */
function boostedByTask(player, npc) {
  const request = { player, npc, onTask: false };
  Revenants.api.emitCustomEvent("slayer:on-task", request);
  if (request.onTask !== true) return false;
  const assigned = { player, task: null };
  Revenants.api.emitCustomEvent("slayer:current-task", assigned);
  return assigned.task?.taskId !== GHOSTS_TASK;
}

function ownsLootingBag(player) {
  const request = { player, owned: false };
  Revenants.api.emitCustomEvent("looting-bag:owned", request);
  return request.owned === true;
}

/**
 * Drops land under the revenant for the killer; avarice notes them except secondary supplies and
 * uniques (Wiki: Amulet of avarice). The roll group matters: supplies can also occur on the main table.
 * Drops are put down by NpcDrops ("npc-drops:place"), so they get the same placement as any other kill's loot: the
 * 200-tick tradeable lifetime, the Loot Tracker entry, and coins into the pack when a worn ring of
 * wealth has Currency collection on (#8338).
 */
function dropLoot({ killer, npc, npcId }) {
  if (!killer?.isPlayer?.() || !isRevenant(npcId)) return;
  resetHeals(npc);
  if (inCaves(npc.getLocation())) Maledictus.onRevenantKilled(npc.getDefinition().getCombatLevel());
  const player = killer.getAsPlayer();
  const rolled = rollDrops({
    npcId,
    combat: npc.getDefinition().getCombatLevel(),
    skulled: player.isSkulled(),
    onTask: boostedByTask(player, npc),
    ownsLootingBag: ownsLootingBag(player),
    boost: Revenants.dropBoost(player, npc.getDefinition().getName?.() ?? "Revenant"),
  });
  // `revenants:rolled` { player, rolled, skulled }: Deadman replaces the ancient artefacts before they are logged.
  const deadman = Revenants.api.getPluginConfig("DeadmanMode:enabled", false) === true;
  if (deadman) {
    Revenants.api.emitCustomEvent("revenants:rolled", { player, rolled, skulled: player.isSkulled() });
  }
  const avarice = player.getEquipment().getItems()[AMULET_SLOT]?.getId?.() === ITEMS.AMULET_OF_AVARICE;
  const drops = [];
  for (const drop of rolled) {
    Revenants.api.emitCustomEvent("collection-log:obtain", { player, itemId: drop.itemId, amount: drop.amount });
    let amount = drop.amount;
    if (drop.itemId === ITEMS.ETHER) amount = Bracelet.absorbEther(player, amount);
    if (amount <= 0) continue;
    drops.push({ itemId: drop.itemId, amount, noted: drop.noted === true || (avarice && avariceNotes(drop)) });
  }
  Revenants.api.emitCustomEvent("slayer:kill-drops", { player, npc, npcId, drops });
  // This claim skips NpcDrops, so the kill's own extra loot (a Deadman sigil, docs/deadman-sigils.md) is asked here, as
  // the Wilderness bosses do. Deadman only: an ordinary world asks for the loot messages alone, below.
  if (deadman) {
    Revenants.api.emitCustomEvent("npc-drops:add", { player, npc, npcId, drops });
    Revenants.api.emitCustomEvent("npc-drops:roll", { player, npc, npcId, drops }); // the global table and emblem
    Revenants.api.emitCustomEvent("npc-drops:generated", { player, npc, npcId, drops, handled: false });
  }
  if (drops.length > 0) {
    Revenants.api.emitCustomEvent("npc-drops:place", { player, npc, drops, location: npc.getLocation().clone(), npcId });
  }
  // "Valuable drop: Larran's key (138,506 coins)" (rsprox 3395 tick 539), which Deadman's roll above already brings.
  if (!deadman) Revenants.api.emitCustomEvent("drops:notices", { player, drops });
}

module.exports = function attachLoot(api) {
  api.onCustomEvent("npc-drops:claim", claimLoot);
  api.onNpcDeath(dropLoot);
};

Object.assign(module.exports, { dropLoot });
