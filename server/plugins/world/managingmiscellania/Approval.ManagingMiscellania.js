"use strict";

/**
 * Approval from working alongside the subjects on the islands (OSRS Wiki, Managing Miscellania):
 * +1 per coal mined, +2 per gem found while mining there, and a 50% chance of +1 per maple log
 * or per tuna, lobster or swordfish caught; after Royal Trouble, +1 per teak or mahogany log cut on Etceteria.
 * Buying the Flower Girl's flowers has a 50% chance of +1, Gardener Gunnhild's rake or iron sickle about 10%.
 * Stealing from a Miscellania market stall costs 4 and killing one of its civilians 6; Etceteria's cost nothing.
 * A weed raked, a watering or a composting raises it by 1 (Patches.ManagingMiscellania.js).
 * Only a regent's work counts here: until the quest is complete, Throne of Miscellania counts support itself.
 * Approval tops out at 127 (100%).
 *
 * Coal mined there is handed to Miner Magnus, who thanks the player (rsprox capture 1757, rev 227:
 * "You manage to mine some coal, and give it to Miner Magnus.", no coal, and his "Thanks!").
 *
 * Wiki: https://oldschool.runescape.wiki/w/Managing_Miscellania#Approval
 */

const Common = require("./Common.ManagingMiscellania");

function raise(player, amount) {
  Common.catchUp(player);
  const now = Common.favour(player);
  if (now >= Common.DATA.favourMax) return;
  Common.setFavour(player, Math.min(Common.DATA.favourMax, now + amount));
  Common.getApi().emitCustomEvent("miscellania:approval-changed", { player, value: Common.favour(player), max: Common.DATA.favourMax });
}

/**
 * Theft and killing. Ours: a floor of 0. The Wiki's range is 25% to 100%, but it names no floor for these, and its
 * Bottle of the endless night page has ratings stored below 25%. The days after climb back to it (Common's nextDaysFavour).
 */
function lower(player, amount) {
  Common.catchUp(player);
  Common.setFavour(player, Math.max(0, Common.favour(player) - amount));
}

function eligible(player) {
  return player && Common.onIslands(player) && Common.ruler(player);
}

const MINER = "Miner Magnus";

/** "mining:hand-over": a regent's coal goes to Miner Magnus, who says so. */
function handOverCoal(request) {
  const { player } = request;
  if (request.taker || request.itemId !== Common.items().COAL || !eligible(player)) return;
  request.taker = MINER;
  const miner = player.getLocalNpcs().find((npc) => npc.getDefinition()?.getName() === MINER);
  if (miner) miner.forceChat("Thanks!");
}

function onMined({ player, itemId }) {
  if (!eligible(player)) return;
  if (itemId === Common.items().COAL) raise(player, 1);
}

/** "mining:gem": the Wiki's "+2 per gem" for gems found mining the islands' coal. */
function onGem({ player, itemId }) {
  if (!eligible(player) || itemId == null) return;
  raise(player, 2);
}

/** `logAmount` 0 is a felling axe's chop on Forester's rations that gave no log; the Wiki's approval is per log. */
function onChopped({ player, logId, logAmount }, random = Math.random) {
  if (logAmount === 0 || !eligible(player)) return;
  const i = Common.items();
  if (logId === i.MAPLE_LOGS) {
    if (random() < 0.5) raise(player, 1);
  } else if ((logId === i.TEAK_LOGS || logId === i.MAHOGANY_LOGS) && Common.royalTrouble(player)) {
    raise(player, 1);
  }
}

function onFished({ player, itemId }, random = Math.random) {
  const i = Common.items();
  if (!eligible(player) || ![i.RAW_TUNA, i.RAW_LOBSTER, i.RAW_SWORDFISH].includes(itemId)) return;
  if (random() < 0.5) raise(player, 1);
}

/** What the islanders sell in their talk, and the chance that buying it raises approval. */
const SALES = new Map([
  ["Flower Girl", 0.5],
  ["Gardener Gunnhild", 0.1],
]);

/** "dialogue:sold" (DialogueHandouts): one paid sale from an NPC's talk. */
function onSold({ player, seller }, random = Math.random) {
  const chance = SALES.get(seller);
  if (chance === undefined || !eligible(player)) return;
  if (random() < chance) raise(player, 1);
}

/**
 * "miscellania:tended": one step of raking, watering or composting. As the Wiki has it for a job that counts, the
 * subject says "Thanks!", as Magnus does for coal.
 */
function onTended({ player, keeper }) {
  if (!eligible(player)) return;
  raise(player, 1);
  player.getLocalNpcs().find((npc) => npc.getDefinition()?.getName() === keeper)?.forceChat("Thanks!");
}

/** Miscellania's own stalls; Etceteria's are etc_fish_market and etc_veg_market. */
const STALLS = new Set(["misc_fish_market", "misc_veg_market"]);

function onStolen({ player, method, objectId }) {
  if (method !== "stall" || !eligible(player)) return;
  if (STALLS.has(Common.getCore().CacheDefinitions.getLocNames().get(objectId))) lower(player, 4);
}

/** The townsfolk with an Attack option, Miscellania's two Skraelings among them (misc_man_4 and 6). */
const CIVILIAN = /^misc_(man|woman)_\d+$/;

function onKilled({ killer, npc }) {
  if (!npc || !killer?.isPlayer?.() || !eligible(killer)) return;
  if (CIVILIAN.test(Common.getCore().CacheDefinitions.getNpcNames().get(npc.getId()) ?? "")) lower(killer, 6);
}

module.exports = function registerApproval(api) {
  Common.bind(api);
  api.onCustomEvent("mining:hand-over", handOverCoal);
  api.onCustomEvent("mining:success", onMined);
  api.onCustomEvent("mining:gem", onGem);
  api.onCustomEvent("woodcutting:success", onChopped);
  api.onCustomEvent("fishing:success", onFished);
  api.onCustomEvent("dialogue:sold", onSold);
  api.onCustomEvent("miscellania:tended", onTended);
  api.onCustomEvent("thieving:success", onStolen);
  api.onNpcDeath(onKilled);
};

module.exports._test = { raise, handOverCoal, onMined, onGem, onChopped, onFished, onSold, onTended, onStolen, onKilled };
