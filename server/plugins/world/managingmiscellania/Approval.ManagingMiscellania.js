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
 * Maples cut on Miscellania go to Lumberjack Leif: "You get some maple logs and give them to Lumberjack Leif.", no log,
 * and his "Thanks!" on the logs that raise approval, 104 of the 210 in five recordings (rsprox 227/910508 ticks
 * 2764-7704, 227/910438). Etceteria's evergreens, teaks and mahoganies go to Carpenter Kjallak and "only give
 * experience, not logs" (Wiki: Etceteria, Carpenter Kjallak). Ours: his line and thanks, as Leif's.
 *
 * Tuna, lobsters and swordfish go to Fisherman Frodi: "You catch a raw tuna and give it to Fisherman Frodi.", no fish, even
 * with a full inventory (rsprox 243/970869 tick 2445, 227/910508 ticks 1909-2575; Wiki: Fisherman Frodi), and his "Thanks!"
 * with the approval. The three spots on the islands are all his.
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
const LUMBERJACK = "Lumberjack Leif";
const FISHERMAN = "Fisherman Frodi";
const CARPENTER = "Carpenter Kjallak";
/** Etceteria is the islands' eastern half. */
const ETCETERIA_X = 2560;

function thank(player, name) {
  player.getLocalNpcs?.().find((npc) => npc.getDefinition()?.getName() === name)?.forceChat("Thanks!");
}

/** Who takes a log cut here, or null where the player keeps it. */
function logTaker(player, logId) {
  if (!Common.onIslands(player)) return null;
  const i = Common.items();
  if (player.getLocation().getX() < ETCETERIA_X) return logId === i.MAPLE_LOGS ? LUMBERJACK : null;
  return [i.LOGS, i.TEAK_LOGS, i.MAHOGANY_LOGS].includes(logId) ? CARPENTER : null;
}

/** "woodcutting:hand-over": anyone's logs, whether or not they rule (Wiki: Lumberjack Leif, "whenever you cut them there"). */
function handOverLog(request) {
  request.taker ??= logTaker(request.player, request.logId);
}

/** "mining:hand-over": a regent's coal goes to Miner Magnus, who says so. */
function handOverCoal(request) {
  const { player } = request;
  if (request.taker || request.itemId !== Common.items().COAL || !eligible(player)) return;
  request.taker = MINER;
  thank(player, MINER);
}

/** "fishing:hand-over": anyone's fish, as the logs (Wiki: Miscellania, resources collected there "will be sent directly to the citizens"). */
function handOverFish(request) {
  if (isFrodis(request.itemId) && Common.onIslands(request.player)) request.taker ??= FISHERMAN;
}

function isFrodis(itemId) {
  const i = Common.items();
  return [i.RAW_TUNA, i.RAW_LOBSTER, i.RAW_SWORDFISH].includes(itemId);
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
  if (logId === i.MAPLE_LOGS ? random() >= 0.5
    : !(logId === i.TEAK_LOGS || logId === i.MAHOGANY_LOGS) || !Common.royalTrouble(player)) return;
  raise(player, 1);
  const taker = logTaker(player, logId);
  if (taker) thank(player, taker);
}

function onFished({ player, itemId }, random = Math.random) {
  if (!eligible(player) || !isFrodis(itemId) || random() >= 0.5) return;
  raise(player, 1);
  thank(player, FISHERMAN);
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
  api.onCustomEvent("woodcutting:hand-over", handOverLog);
  api.onCustomEvent("fishing:hand-over", handOverFish);
  api.onCustomEvent("mining:success", onMined);
  api.onCustomEvent("mining:gem", onGem);
  api.onCustomEvent("woodcutting:success", onChopped);
  api.onCustomEvent("fishing:success", onFished);
  api.onCustomEvent("dialogue:sold", onSold);
  api.onCustomEvent("miscellania:tended", onTended);
  api.onCustomEvent("thieving:success", onStolen);
  api.onNpcDeath(onKilled);
};

module.exports._test = { raise, handOverCoal, handOverFish, onMined, onGem, onChopped, onFished, onSold, onTended, onStolen, onKilled };
