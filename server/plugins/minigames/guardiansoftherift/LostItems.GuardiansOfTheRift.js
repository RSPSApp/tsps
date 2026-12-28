"use strict";

/**
 * The rewards' lost items that Apprentice Felix replaces (Wiki: Apprentice Felix, Lost bag, Tarnished locket):
 *
 * - The tarnished locket can be reclaimed from Felix if it is lost before it is given to the Lumbridge
 *   Guide; once it has been exchanged for the Amulet of the Eye the Guide replaces the amulet instead.
 * - The lost bag can be reclaimed from Felix once found, keeping the colour it had before it was lost.
 *   Its Inspect text is the letter inside (Wiki: Transcript:Lost bag).
 * - On a free-to-play world, Destroy on the lost bag drops it on the floor instead, so another can be
 *   reclaimed (Wiki: Lost bag, Amulet of the Eye).
 */

const Shared = require("./Shared.GuardiansOfTheRift");
const Records = require("./Records.GuardiansOfTheRift");
const { ownsAnywhere } = require("../../quests/OwnedItems.Quests");

const FELIX = "gotr_reward_trader";
const LOCKET = "gotr_tarnished_locket";
/** Base and the red, green and blue dyed bags; the index is the saved colour. */
const BAGS = ["gotr_lost_bag", "gotr_lost_bag_red", "gotr_lost_bag_green", "gotr_lost_bag_blue"];
const LOCKET_OBTAINED = "gotr_locket_obtained";
const BAG_OBTAINED = "gotr_bag_obtained";
const AMULET_UNLOCK = "gotr_amulet_of_the_eye_obtained";
const BAG_COLOUR_ATTRIBUTE = "guardians-of-the-rift:bag-colour";

// Felix's transcript ("I lost an item from the rewards rift."): conditions and their step ids.
const LOST_ITEM_CONDITION = "If the player lost an item:";
const LOST_LOCKET_CONDITION = "If the player lost the Tarnished locket:";
const LOST_BAG_CONDITION = "If the player lost the Lost bag:";
const NO_SPACE_LOCKET = "sqmccR";
const NO_SPACE_BAG = "ANdVdw";
const GIVE_LOCKET = "aojaYk";
const GIVE_BAG = "UCw88t";

/** Wiki: Transcript:Lost bag, "Inspecting the lost bag". */
const INSPECT_TEXT = [
  "To whomever reads this,",
  "I hope that this bag finds a home someday. It was a custom order for a client, but due to some unforeseen circumstances and a grave mistake on my part, they never received it.",
  "As the years have gone on, it has weighed heavily on my mind. I've put too much work into this for it to simply sit on a shelf and be admired by me alone, so instead I intend to conjure a portal and thrust it in. It will then be cleared from my mind and left for fate to decide what becomes of it.",
  "If someone is reading this, I hope that the bag brings you great fortune and success.",
  "A wistful tailor.",
].join("<br><br>");

let bagIds = null;
function ids() {
  bagIds ??= BAGS.map((name) => Shared.obj(name));
  return bagIds;
}

function rememberColour(player, itemId) {
  Shared.rememberColour(player, itemId, BAGS, BAG_COLOUR_ATTRIBUTE);
}

function bagIdFor(player) {
  const index = Number(player.getAttribute(BAG_COLOUR_ATTRIBUTE)) || 0;
  return ids()[index] ?? ids()[0];
}

/**
 * Whether the player still has any lost bag anywhere: carried, worn or banked, in their grave or at Death's Office,
 * or kept by an item retrieval service (a bag dropped on the ground is not counted, so Felix replaces it); remembers its colour.
 */
function ownsBag(player) {
  const api = Shared.api();
  const held = ids().findIndex((id) => ownsAnywhere(api, player, id, { ground: false }));
  if (held >= 0) player.setAttribute(BAG_COLOUR_ATTRIBUTE, held);
  return held >= 0;
}

function ownsLocket(player) {
  return ownsAnywhere(Shared.api(), player, Shared.obj(LOCKET), { ground: false });
}

function lostLocket(player) {
  return Records.setting(player, LOCKET_OBTAINED) === 1
    && Records.setting(player, AMULET_UNLOCK) !== 1
    && !ownsLocket(player);
}

function lostBag(player) {
  return Records.setting(player, BAG_OBTAINED) === 1 && !ownsBag(player);
}

function onFelix(event) {
  return event.npcId === Shared.npc(FELIX)
    || event.pages?.some(({ page }) => page === "Apprentice Felix") === true;
}

function condition(event) {
  if (!onFelix(event)) return null;
  const { player } = event;
  const text = String(event.text ?? "");
  if (text === LOST_ITEM_CONDITION) return lostLocket(player) || lostBag(player);
  if (text === LOST_LOCKET_CONDITION) return lostLocket(player);
  if (text === LOST_BAG_CONDITION) return lostBag(player);
  if (event.stepId === NO_SPACE_LOCKET || event.stepId === NO_SPACE_BAG) {
    return player.getInventory().getFreeSlots() < 1;
  }
  return null;
}

function give(event, itemId, eligible) {
  const { player } = event;
  event.handled = true;
  if (!eligible || player.getInventory().getFreeSlots() < 1) {
    event.end = true;
    return;
  }
  player.getInventory().adds(itemId, 1);
  player.getInventory().refreshItems();
  event.box = { items: [itemId] };
}

function action(event) {
  if (event.kind !== "message" || !onFelix(event)) return;
  if (event.stepId === GIVE_LOCKET) give(event, Shared.obj(LOCKET), lostLocket(event.player));
  else if (event.stepId === GIVE_BAG) give(event, bagIdFor(event.player), lostBag(event.player));
}

function inspectBag({ player, itemId }) {
  const { DialogueChainBuilder, StatementDialogue } = Shared.core();
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, INSPECT_TEXT)));
  return true;
}

function rememberOwned({ player }) {
  if (player?.getInventory && player.getBanks) ownsBag(player);
}

function onApplied({ player, result }) {
  rememberColour(player, result);
}

function onDestroyed({ player, itemId }) {
  rememberColour(player, itemId);
}

/** On a free-to-play world, Destroy on the lost bag drops it on the ground (Wiki: Lost bag). */
function destroyOnFreeWorld(event) {
  return Shared.destroyOnFreeWorld(event, ids());
}

module.exports = {
  INSPECT_TEXT,
  BAG_COLOUR_ATTRIBUTE,
  _test: { condition, action, inspectBag, ownsBag, bagIdFor, lostBag, lostLocket, rememberColour },
  attach(api) {
    api.persistAttribute(BAG_COLOUR_ATTRIBUTE, 0);
    api.onItemAction("Lost bag", { Inspect: inspectBag, Destroy: destroyOnFreeWorld });
    api.onNpcDialogueCondition(condition);
    api.onCustomEvent("npc-dialogue:action", action);
    api.onCustomEvent("ornament-kits:applied", onApplied);
    api.onCustomEvent("ornament-kits:reverted", onApplied);
    api.onCustomEvent("destroy-item:destroyed", onDestroyed);
    api.onCustomEvent("equipment:changed", rememberOwned);
    api.onPlayerLogin(rememberOwned);
  },
};
