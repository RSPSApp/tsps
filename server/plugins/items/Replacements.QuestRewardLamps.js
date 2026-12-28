/**
 * A quest's antique lamps that its NPC gives again: one lost or destroyed before it was used comes back "whenever the
 * player wishes", and none can be banked (Wiki: Antique lamp (Romeo & Juliet), (Ernest the Chicken), (Black Knights'
 * Fortress)). King Roald's and Aris's are counted in their own quests (ShieldOfArrav.Quest.js, DemonSlayer.Quest.js).
 *
 * The saved `attribute` is how many of the quest's lamps are still unused, set as the quest pays them. UNCOUNTED is a
 * completion from before the count: nothing in the save shows whether those lamps were used, so only the ones the
 * player still has at login are counted.
 */
const { LAMP_IDS } = require("./QuestRewardLamps.plugin");

const UNCOUNTED = -1;

/**
 * lamp: a LAMP_IDS key; count: how many the quest pays; page, variant: the transcript in which the NPC gives them.
 * `missing(player)` is how many the NPC gives now, 0 for its ordinary talk.
 */
module.exports = function attachLampReplacements(api, { lamp, count, attribute, page, variant, isComplete }) {
  const lampId = LAMP_IDS[lamp];

  function unused(player) {
    const value = Number(player.getAttribute(attribute) ?? UNCOUNTED);
    return Number.isInteger(value) ? value : UNCOUNTED;
  }

  /** Carried, or in the bank from before they were refused there. */
  function held(player) {
    return player.getBanks().reduce((total, bank, tab) =>
      total + (tab === api.core.Bank.BANK_SEARCH_TAB_INDEX ? 0 : bank?.getAmount(lampId) ?? 0),
    player.getInventory().getAmount(lampId));
  }

  function missing(player) {
    if (unused(player) <= 0) return 0;
    const lost = unused(player) - held(player);
    return lost > 0 ? Math.min(lost, player.getInventory().getFreeSlots()) : 0;
  }

  /** The quest's reward; held back for a completion not played through (experience: false). */
  function pay(player, options = {}) {
    if (options.experience === false) return;
    player.setAttribute(attribute, count);
    api.emitCustomEvent("quest-lamps:give", { player, lamp, count });
  }

  /** The transcript's receive step. */
  function giveAgain(event) {
    if (event.action !== "receive" || event.playing?.page !== page || event.playing.variant !== variant) return;
    event.handled = true;
    const amount = missing(event.player);
    if (amount > 0) api.emitCustomEvent("quest-lamps:give", { player: event.player, lamp, count: amount });
    else event.end = true;
  }

  /** A lamp found again (on the floor, in a grave) after its replacement was used has no experience left to give. */
  function allowUse(event) {
    if (event.itemId === lampId && unused(event.player) === 0) event.allowed = false;
  }

  function countUse({ player, itemId }) {
    if (itemId === lampId && unused(player) > 0) player.setAttribute(attribute, unused(player) - 1);
  }

  /** One banked earlier can still be taken out. */
  function refuseBanking(event) {
    if (event.item?.getId?.() !== lampId) return;
    event.allow = false;
    if (!event.quiet) event.player.sendMessage("A magical force prevents you from banking this item!");
  }

  function countHeld({ player }) {
    if (unused(player) !== UNCOUNTED || !isComplete(player)) return;
    const kept = Math.min(count, held(player));
    if (kept > 0) player.setAttribute(attribute, kept);
  }

  api.persistAttribute(attribute, UNCOUNTED);
  api.onCustomEvent("npc-dialogue:action", giveAgain);
  api.onCustomEvent("quest-lamps:use", allowUse);
  api.onCustomEvent("quest-lamps:used", countUse);
  api.onCanBankItem(refuseBanking);
  api.onPlayerLogin(countHeld);

  return { missing, pay };
};
