/**
 * Ash sanctifier (https://oldschool.runescape.wiki/w/Ash_sanctifier), the hard Kourend & Kebos
 * diary's reward from Tyss at the Dark Altar (plugins/npcs/Tyss.plugin.js). Death runes charge it,
 * 10 charges each. Carried in the inventory with charges and active, it scatters the demonic ashes
 * a demonic creature other than Skotizo drops, one charge each, for half their scattering
 * experience (all of it with the elite Kourend & Kebos diary). Uncharge and Destroy give back the
 * death runes; in the bank, Configure-Charges sets the charges it is topped up to on withdrawal.
 *
 * Ours: the Wiki quotes none of its messages or prompts, so they follow the bonecrusher's.
 * A PvM death keeps it beyond the usual items (Wiki). A player kill does not: the death's
 * ordinary keep count applies, and the charges stay on the player either way.
 */
const BankCharges = require("./BankCharges");

const CHARGES_ATTRIBUTE = "ash-sanctifier:charges";
const INACTIVE_ATTRIBUTE = "ash-sanctifier:inactive";

const CHARGES_PER_RUNE = 10;
const MAX_CHARGES = 2147483647;
const HALF_EXPERIENCE = 0.5;
const DEMON_ATTRIBUTE = "demon";
const SKOTIZO = "Skotizo";

const DIARY = "kourend";
const NOT_HARD_STEP = "5fxbwj";
const FULL_INVENTORY_STEP = "-Gwngq";
const NO_SANCTIFIER_STEP = "Qq8FOu";
const HAS_SANCTIFIER_STEP = "JJzaV6";
const HAND_OVER_LINE = "Thanks for your efforts throughout the tasks set. Here, you may have this.";
const TYSS_NPC_ID = 7050;

let api = null;
let core = null;

const charges = (player) => Number(player.getAttribute(CHARGES_ATTRIBUTE)) || 0;
const active = (player) => !player.getAttribute(INACTIVE_ATTRIBUTE);
const format = (count) => count.toLocaleString("en-GB");
const sanctifierId = () => core.ItemIdentifiers.ASH_SANCTIFIER;
const deathRuneId = () => core.ItemIdentifiers.DEATH_RUNE;

function setCharges(player, count) {
  player.setAttribute(CHARGES_ATTRIBUTE, count);
}

function diaryComplete(player, tier) {
  const request = { player, diary: DIARY, tier, complete: false };
  api.emitCustomEvent("diary:is-complete", request);
  return request.complete === true;
}

function status(player) {
  const count = charges(player);
  if (count <= 0) return "The ash sanctifier has no charges. It can be charged with death runes.";
  return active(player)
    ? `The ash sanctifier has ${format(count)} charges. It is active and ready to scatter ashes.`
    : `The ash sanctifier has ${format(count)} charges. It has been deactivated, and will not scatter ashes now.`;
}

function check({ player }) {
  player.sendMessage(status(player));
}

function toggleActivity({ player }) {
  const activating = !active(player);
  player.setAttribute(INACTIVE_ATTRIBUTE, activating ? 0 : 1);
  player.sendMessage(activating
    ? "The ash sanctifier is active and ready to scatter ashes."
    : "The ash sanctifier has been deactivated, and will not scatter ashes now.");
}

/** Uncharge: the unused death runes come back; charges short of a whole rune stay. */
function uncharge({ player }) {
  const runes = Math.floor(charges(player) / CHARGES_PER_RUNE);
  const inventory = player.getInventory();
  if (runes > 0 && inventory.getAddableAmount(new core.Item(deathRuneId(), runes)) >= runes) {
    inventory.adds(deathRuneId(), runes);
    setCharges(player, charges(player) - runes * CHARGES_PER_RUNE);
  }
  player.sendMessage(status(player));
}

function addRunes(player, wanted) {
  const inventory = player.getInventory();
  if (!inventory.contains(sanctifierId()) || !Number.isInteger(wanted) || wanted <= 0) return;
  const room = Math.ceil((MAX_CHARGES - charges(player)) / CHARGES_PER_RUNE);
  const runes = Math.min(wanted, inventory.getAmount(deathRuneId()), room);
  if (runes <= 0) return;
  inventory.deleteNumber(deathRuneId(), runes);
  setCharges(player, Math.min(MAX_CHARGES, charges(player) + runes * CHARGES_PER_RUNE));
  player.sendMessage(status(player));
}

/** Death runes used on it: asks how many to add. */
function charge({ player }) {
  const most = Math.min(player.getInventory().getAmount(deathRuneId()),
    Math.ceil((MAX_CHARGES - charges(player)) / CHARGES_PER_RUNE));
  if (most <= 0) return;
  player.setEnteredAmountAction({ execute: (amount) => addRunes(player, amount) });
  player.getPacketSender().sendEnterAmountPrompt(`How many death runes do you want to add? (1 - ${format(most)})`);
}

function destroyed({ player, itemId }) {
  if (itemId !== sanctifierId()) return;
  const runes = Math.floor(charges(player) / CHARGES_PER_RUNE);
  setCharges(player, 0);
  if (runes > 0) core.ItemOnGroundManager.registers(player, new core.Item(deathRuneId(), runes));
}

// ------------------------------------------------------------------ bank

const BANK_CHARGES = {
  group: 4342, attribute: "ash-sanctifier:withdrawal-charges", max: MAX_CHARGES, step: CHARGES_PER_RUNE,
  materials: [["DEATH_RUNE", 1]],
  read: (item, player) => charges(player), write: (item, count, player) => setCharges(player, count),
};

// ------------------------------------------------------------------ scattering

/** "npc-drops:generated": a demon's ashes are scattered before the loot lands. */
function scatterDrops({ player, npc, drops }) {
  if (!player || !Array.isArray(drops) || charges(player) <= 0 || !active(player)) return;
  const definition = npc?.getCurrentDefinition?.();
  if (definition?.hasAttribute?.(DEMON_ATTRIBUTE) !== true || definition.getName?.() === SKOTIZO) return;
  if (!player.getInventory().contains(sanctifierId())) return;
  let scale = null;
  for (const drop of drops) {
    if (drop.noted) continue;
    while (drop.amount > 0 && charges(player) > 0) {
      scale ??= diaryComplete(player, "elite") ? 1 : HALF_EXPERIENCE;
      const request = { player, itemId: drop.itemId, scale, ashes: true, handled: false };
      api.emitCustomEvent("prayer:bury", request);
      if (!request.handled) break;
      setCharges(player, charges(player) - 1);
      drop.amount--;
    }
  }
  for (let i = drops.length - 1; i >= 0; i--) if (drops[i].amount <= 0) drops.splice(i, 1);
}

// ------------------------------------------------------------------ Tyss

const isTyss = (event) => event?.npcId === TYSS_NPC_ID;

function ownsSanctifier(player) {
  const id = sanctifierId();
  return player.getInventory().contains(id) ||
    player.getBanks?.()?.some((bank) => bank && bank.getAmount(id) > 0) === true;
}

function claimCondition(event) {
  if (!isTyss(event)) return null;
  const { player } = event;
  switch (event.stepId) {
    case NOT_HARD_STEP: return !diaryComplete(player, "hard");
    case FULL_INVENTORY_STEP: return !ownsSanctifier(player) && player.getInventory().getFreeSlots() <= 0;
    case NO_SANCTIFIER_STEP: return !ownsSanctifier(player);
    case HAS_SANCTIFIER_STEP: return ownsSanctifier(player);
    default: return null;
  }
}

/** Set by the Items Kept on Death screen while it is showing a player-kill preview. */
const PREVIEW_PVP_ATTRIBUTE = "items-kept-on-death:preview-pvp";

/**
 * Wiki: always kept on a PvM death. A player who damaged this death, or a player-kill preview,
 * leaves it to the ordinary keep count. A death to no player (`killer` null) is a PvM one whoever
 * hit them before (docs/items-kept-on-death.md, "Long after the last fight"), but for one that counts as PvP
 * (the Revenant Caves). An Ultimate Ironman keeps nothing.
 */
function keepOnPvmDeath(event) {
  if (event.item?.getId?.() !== sanctifierId()) return;
  const player = event.player;
  if (!player || player.getAttribute(PREVIEW_PVP_ATTRIBUTE) === 1) return;
  const entries = player.__recentDeathDamagerEntries;
  if (event.killer !== null && Array.isArray(entries) && entries.length > 0) return;
  if (event.killer === null && core.PlayerDeathTask.costsAsPvp(player, null)) return;
  const query = { player, mode: null };
  api.emitCustomEvent("ironman:mode", query);
  if (query.mode !== "ultimate") event.keep = true;
}

function handOver(request) {
  if (!isTyss(request) || request.text !== HAND_OVER_LINE) return;
  const { player } = request;
  request.before = () => {
    if (!ownsSanctifier(player) && player.getInventory().getFreeSlots() > 0) player.getInventory().adds(sanctifierId(), 1);
  };
}

module.exports = {
  name: "AshSanctifier",
  description: "Ash sanctifier: Tyss gives it after the hard Kourend & Kebos diary; charged with death runes, it scatters the ashes demons drop for Prayer XP.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    api.persistAttribute(CHARGES_ATTRIBUTE, 0);
    api.persistAttribute(INACTIVE_ATTRIBUTE, 0);
    api.onItemAction("Ash sanctifier", { Check: check, Activity: toggleActivity, Uncharge: uncharge });
    api.onItemOnItem("Death rune", "Ash sanctifier", charge);
    api.onCustomEvent("destroy-item:destroyed", destroyed);
    BankCharges.register(api, BANK_CHARGES);
    api.onCustomEvent("npc-drops:generated", scatterDrops);
    api.onShouldKeepItemOnDeath(keepOnPvmDeath);
    api.onNpcDialogueCondition(claimCondition);
    api.onCustomEvent("npc-dialogue:line", handOver);
  },
  _test: { CHARGES_ATTRIBUTE, INACTIVE_ATTRIBUTE, NOT_HARD_STEP, FULL_INVENTORY_STEP, NO_SANCTIFIER_STEP, HAS_SANCTIFIER_STEP, HAND_OVER_LINE },
};
