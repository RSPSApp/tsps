"use strict";

/**
 * The Ancient blood ornament kit (item 28336), shared by the four awakened
 * Desert Treasure II bosses. Wiki (Ancient blood ornament kit): "the player
 * must kill all four bosses at least once in their awakened state, with the
 * kit being awarded from the final awakened boss"; a kit lost by any means
 * "can be regained by killing any of the four awakened bosses".
 *
 * The drop tables carry the kit as a conditional 1/1 tertiary, which
 * NpcDrops skips unless a plugin vouches through `npc-drops:quest-item`
 * (it asks for item 28336 because NpcDrops maps it in
 * QUEST_REQUIREMENT_BY_ITEM). Each boss's fight answers here with its own
 * awakened flag: normal and quest npcs share ids with the awakened forms,
 * so the npc id alone cannot tell them apart.
 */
const { ownsAnywhere } = require("../quests/OwnedItems.Quests");

const ITEM_ID = 28336;

let pluginApi = null;

/** The plugin api, kept so the four fights' answers can look beyond the inventory and bank. */
function attach(api) {
  pluginApi = api;
}

/** Each awakened boss's own kill-count attribute (its count stays apart from the normal one). */
const AWAKENED_KILLS = {
  vardorvis: "vardorvis:awakened-kills",
  duke: "duke-sucellus:awakened-kills",
  whisperer: "whisperer:awakened-kills",
  leviathan: "leviathan:awakened-kills",
};

function killCount(player, attribute) {
  const count = Number(player?.getAttribute?.(attribute));
  return Number.isFinite(count) && count > 0 ? count : 0;
}

/** In the inventory or a bank tab; the search tab only mirrors the tabs, so its copies prove ownership too. */
function ownsKit(player) {
  if (!player) return false;
  if ((player.getInventory?.()?.getAmount?.(ITEM_ID) ?? 0) > 0) return true;
  return (player.getBanks?.() ?? []).some((bank) => (bank?.getAmount?.(ITEM_ID) ?? 0) > 0);
}

/**
 * Whether this awakened kill owes the kit: every awakened boss beaten at
 * least once, this kill included, and no kit already held anywhere — carried, banked, in the
 * grave, at Death's Office or kept by an item retrieval service (`ground: false`, so a kit lying
 * on the ground stays lost and can be regained). The current boss counts whether or not its kill
 * count has been incremented yet, because the drop roll and the count handler are not ordered.
 * A lost kit is owed again by any later awakened kill, which the same check gives.
 */
function owed(player, boss, awakened, api = pluginApi) {
  if (!awakened || !player || !AWAKENED_KILLS[boss]) return false;
  if (api?.core?.Bank?.owns ? ownsAnywhere(api, player, ITEM_ID, { ground: false }) : ownsKit(player)) return false;
  return Object.entries(AWAKENED_KILLS).every(([key, attribute]) => key === boss || killCount(player, attribute) > 0);
}

/** Answers `npc-drops:quest-item` for the kit row; leaves every other row alone. */
function answer(request, boss, awakened) {
  if (request?.itemId !== ITEM_ID) return;
  request.allowed = owed(request.player, boss, awakened);
}

module.exports = { ITEM_ID, AWAKENED_KILLS, attach, killCount, ownsKit, owed, answer };
