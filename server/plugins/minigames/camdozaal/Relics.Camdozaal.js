"use strict";

/**
 * The five Camdozaal relics (Wiki: Kudos, Ancient globe, ledger, astroscope,
 * treatise, carcanet). After Below Ice Mountain, Curator Haig Halen's menu offers
 * the transcript's "Talk about the relic found in Camdozaal." One carried relic
 * is handed in: the first of its kind is 1 Kudos and 200 coins, and a later copy
 * is 100 coins. The comment he gives is the transcript condition for that relic,
 * or "Handing in additional relics" once that kind is already in the museum.
 *
 * Cache: obj camdozaal_relic_1..5, varbit camdozaal_museum_relic_1..5.
 */
const { loadTranscripts } = require("../../quests/QuestRuntime");

const PAGE = "Curator Haig Halen";
const VARIANT = "after-completing-below-ice-mountain";
const OPTION = "Talk about the relic found in Camdozaal.";
const GENERAL_OPTION = "Have you any interesting news?";
const EXTRA = "Handing in additional relics:";
const COIN_LINE = "You've been given a large heap of coins.";
const QUEST_KEY = "below_ice_mountain";
const CLAIMED_ATTRIBUTE = "camdozaal:museum-relics";
const AWARD_KUDOS_EVENT = "museum:award-kudos";
const FIRST_COINS = 200;
const REPEAT_COINS = 100;
const KUDOS = 1;

/** Transcript order. Each row is the cache stem, the condition, and the relic varbit. */
const RELICS = Object.freeze([
  ["camdozaal_relic_1", "Handing in Ancient globe:", "camdozaal_museum_relic_1"],
  ["camdozaal_relic_2", "Handing in Ancient ledger:", "camdozaal_museum_relic_2"],
  ["camdozaal_relic_3", "Handing in Ancient astroscope:", "camdozaal_museum_relic_3"],
  ["camdozaal_relic_4", "Handing in Ancient treatise:", "camdozaal_museum_relic_4"],
  ["camdozaal_relic_5", "Handing in Ancient carcanet:", "camdozaal_museum_relic_5"],
]);

let api = null;
let ids = null;

function gameval(lookup, kind, name) {
  const id = lookup(name);
  if (!Number.isInteger(id)) throw new Error(`[camdozaal] unknown ${kind} gameval ${name}`);
  return id;
}

function resolveIds() {
  const defs = api.core.CacheDefinitions;
  const obj = (name) => gameval((value) => defs.getObjId(value), "obj", name);
  const varbit = (name) => gameval((value) => defs.getVarbitId(value), "varbit", name);
  const relics = RELICS.map(([item, condition, flag], index) => ({
    itemId: obj(item),
    condition,
    varbit: varbit(flag),
    bit: 1 << index,
  }));
  return {
    curator: gameval((value) => defs.getNpcId(value), "npc", "curator"),
    coins: obj("coins"),
    relics,
    byCondition: new Map(relics.map((relic) => [relic.condition, relic])),
  };
}

function claimedOf(player) {
  return Number(player.getAttribute(CLAIMED_ATTRIBUTE)) || 0;
}

function isClaimed(player, relic) {
  return (claimedOf(player) & relic.bit) !== 0;
}

function questComplete(player) {
  const request = { player, key: QUEST_KEY, complete: null };
  api.emitCustomEvent("quest:is-complete", request);
  return request.complete === true;
}

/** The relic this talk hands in: the first unclaimed kind he is carrying, else a duplicate. */
function selection(player) {
  const inventory = player.getInventory();
  const held = ids.relics.filter((relic) => inventory.getAmount(relic.itemId) > 0);
  const fresh = held.find((relic) => !isClaimed(player, relic));
  if (fresh) return { relic: fresh, first: true };
  if (held.length > 0) return { relic: held[0], first: false };
  return null;
}

function relicOption() {
  const record = loadTranscripts(api)?.[PAGE];
  const steps = record?.variants?.[VARIANT];
  const menu = (steps ?? []).find((step) => step.type === "choice");
  const option = menu?.options?.find((entry) => entry.text === OPTION);
  return option ? JSON.parse(JSON.stringify(option)) : null;
}

/** His ordinary menu gains the transcript's Camdozaal option once Below Ice Mountain is done and a relic is carried. */
function offerRelic(notice) {
  if (notice?.npcId !== ids.curator || !questComplete(notice.player)) return;
  if (!selection(notice.player)) return;
  if (!(notice.options ?? []).some((option) => option.text === GENERAL_OPTION)) return;
  if ((notice.options ?? []).some((option) => option.text === OPTION)) return;
  const option = relicOption();
  if (option) notice.options = [...notice.options, option];
}

function answerCondition({ player, npcId, text }) {
  if (npcId !== ids.curator) return null;
  const named = ids.byCondition.get(text);
  const extra = text === EXTRA;
  if (!named && !extra) return null;
  const pick = selection(player);
  if (!pick) return false;
  if (extra) return !pick.first;
  return pick.first && pick.relic === named;
}

function sync(player) {
  const claimed = claimedOf(player);
  const sender = player.getPacketSender();
  for (const relic of ids.relics) sender.sendVarbit(relic.varbit, (claimed & relic.bit) !== 0 ? 1 : 0);
}

function payCoins(player, amount) {
  const inventory = player.getInventory();
  const item = new api.core.Item(ids.coins, amount);
  if (typeof inventory.forceAdd === "function") inventory.forceAdd(player, item);
  else inventory.adds(ids.coins, amount);
}

/** The transcript's coin line is the hand-in. With nothing to give, that line is not said. */
function payRelic(message) {
  if (message?.npcId !== ids.curator || message.kind !== "message" || message.text !== COIN_LINE) return;
  const pick = selection(message.player);
  if (!pick) {
    message.handled = true;
    message.end = true;
    return;
  }
  const { player } = message;
  player.getInventory().delete(pick.relic.itemId, 1);
  if (pick.first) {
    // The claimed bit is the museum's record of the Kudos. Set it only once that award is answered,
    // so a free world (where the members museum is not loaded) cannot lose the relic for good.
    const award = { player, amount: KUDOS, source: `ancient-relic:${pick.relic.itemId}` };
    api.emitCustomEvent(AWARD_KUDOS_EVENT, award);
    if (Number.isInteger(award.kudos)) {
      player.setAttribute(CLAIMED_ATTRIBUTE, claimedOf(player) | pick.relic.bit);
      sync(player);
    }
  }
  payCoins(player, pick.first ? FIRST_COINS : REPEAT_COINS);
}

function sendClaimed({ player }) {
  if (player) sync(player);
}

module.exports = function attach(pluginApi) {
  api = pluginApi;
  ids = resolveIds();
  pluginApi.persistAttribute(CLAIMED_ATTRIBUTE, 0);
  pluginApi.onCustomEvent("npc-dialogue:menu", offerRelic);
  pluginApi.onNpcDialogueCondition(answerCondition);
  pluginApi.onCustomEvent("npc-dialogue:action", payRelic);
  pluginApi.onPlayerLogin(sendClaimed);
  pluginApi.onCustomEvent("player:bootstrap-complete", sendClaimed);
};

module.exports._test = { CLAIMED_ATTRIBUTE, OPTION, COIN_LINE, selection, answerCondition };
