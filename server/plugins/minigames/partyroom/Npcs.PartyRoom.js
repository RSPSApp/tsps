"use strict";

/**
 * The Falador Party Room's people (Wiki: Party Room, Transcript:Megan, Transcript:Lucy,
 * Transcript:Party_Pete): the two barmaids sell a beer for 2 coins, Megan dances with the player,
 * Party Pete dances for them, and the city's barmaids' "What's this about the party room?" option
 * is only offered while the chest holds a party's worth of items.
 *
 * The words are the generated transcript in data/definitions/npc-dialogues.json; this file only
 * owns the steps the Wiki leaves to the game: the coin condition, the beer hand-out and the two
 * dance scenes. It is the barmaids' only seller; DialogueHandouts does not list them, so one order
 * is one beer. The dances are one sequence, the cache's `partyroom_dance` (784, loops, 37 ticks),
 * as live OSRS sends it in the reporter's captures megan_dancing and party_pete_dancing: clicking
 * Continue on the final line sends it on the next tick (Megan and the player both, at tick 46;
 * Pete alone, and his chatbox closes, at tick 22). No sound is sent.
 */
const Store = require("./Store.PartyRoom");

const BEER_PRICE = 2;
const FULL_INVENTORY = "You don't have enough inventory space.";
/** The high-value line live OSRS uses to gate the city barmaids' party-room option (Wiki: Party Room). */
const HIGH_VALUE_CONDITION = "if there are high value items in the party room chest:";
const FREE_VALUE = 50000;
const MEMBERS_VALUE = 76000;

let core = null;
let danceId = null;

/** The receive steps, by step id, with the transcript page that owns them. */
const BEER_RECEIVES = new Map([
  ["RMp8aC", "Megan"],
  ["c571up", "Lucy"],
]);

/** The coin conditions, with the page that owns them and whether "enough" is the guarded branch. */
const COIN_CONDITIONS = new Map([
  ["if the player has 2 coins:", { page: "Megan", enough: true }],
  ["if the player does not have 2 coins:", { page: "Megan", enough: false }],
  ["if the player has at least 2 coins:", { page: "Lucy", enough: true }],
  ["if the player does not have at least 2 coins:", { page: "Lucy", enough: false }],
]);

/** Megan's transcript prints this before the hand-out; a full bag has to refuse before it. */
const MEGAN_MESSAGE = "nj__7s";

/** The two dance actions, by step id, with the page that owns them and whether the player joins. */
const DANCES = new Map([
  ["eKRXdO", { page: "Megan", together: true }],
  ["GFvvhz", { page: "Party Pete", together: false }],
]);

const page = (event, wanted) => (event.pages ?? []).some((entry) => entry.page === wanted);


/** The free slot exactly two coins leave behind is enough for the beer. */
function canTakeBeer(inventory, coins) {
  return inventory.getFreeSlots() + (coins === BEER_PRICE ? 1 : 0) >= 1;
}

function refuse(event, message) {
  event.player.sendMessage(message);
  event.handled = true;
  event.end = true;
}

/** The barmaid condition answers with the coins the player is holding, not the menu's memory. */
function answerCondition(event) {
  const text = String(event.text ?? "").trim().toLowerCase();
  if (text === HIGH_VALUE_CONDITION) return chestHoldsParty();
  const condition = COIN_CONDITIONS.get(text);
  if (!condition || !page(event, condition.page)) return null;
  const coins = event.player.getInventory().getAmount(core.ItemIdentifiers.COINS);
  return condition.enough ? coins >= BEER_PRICE : coins < BEER_PRICE;
}

/** Whether the chest's contents reach the value the city NPCs call a party (50k free, 76k members). */
function chestHoldsParty() {
  if (!Store.available()) return false;
  const value = Store.chest().reduce((total, { id, amount }) => {
    const definition = core.ItemDefinition.forId(id);
    if (!definition) return total;
    const base = core.ItemDefinition.forId(definition.unNote());
    return total + Math.max(0, Math.floor(base?.getGrandExchangeValue?.() ?? 0) || 0) * amount;
  }, 0);
  const threshold = core.WorldDefinition.isMembersWorld() ? MEMBERS_VALUE : FREE_VALUE;
  return value >= threshold;
}

/** The beer hand-out: two coins for one beer, or neither. */
function buyBeer(event) {
  if (event.kind === "message" || event.action !== "receive") return;
  const wanted = BEER_RECEIVES.get(event.stepId);
  if (!wanted || !page(event, wanted)) return;
  const inventory = event.player.getInventory();
  const coins = inventory.getAmount(core.ItemIdentifiers.COINS);
  if (coins < BEER_PRICE) {
    refuse(event, "You don't have enough coins.");
    return;
  }
  if (!canTakeBeer(inventory, coins)) {
    refuse(event, FULL_INVENTORY);
    return;
  }
  const before = inventory.getAmount(core.ItemIdentifiers.BEER);
  inventory.deleteNumber(core.ItemIdentifiers.COINS, BEER_PRICE);
  inventory.adds(core.ItemIdentifiers.BEER, 1);
  if (inventory.getAmount(core.ItemIdentifiers.BEER) === before + 1) {
    event.handled = true;
    return;
  }
  inventory.adds(core.ItemIdentifiers.COINS, BEER_PRICE);
  refuse(event, FULL_INVENTORY);
}

/** Megan's line is printed before the hand-out, so a bag that cannot take it is refused first. */
function beerMessage(event) {
  if (event.kind !== "message" || event.stepId !== MEGAN_MESSAGE || !page(event, "Megan")) return;
  const inventory = event.player.getInventory();
  const coins = inventory.getAmount(core.ItemIdentifiers.COINS);
  if (coins >= BEER_PRICE && !canTakeBeer(inventory, coins)) refuse(event, FULL_INVENTORY);
}

/** The dance capture's sequence, resolved from the cache by its gameval name. */
function danceSequence() {
  const id = core.CacheDefinitions.getSeqId("partyroom_dance");
  if (id == null) throw new Error("PartyRoom: the cache has no animation named partyroom_dance");
  return id;
}

/** The action's dance: both dance for Megan, Pete alone for his; the chatbox closes in that tick. */
function dance(event) {
  const wanted = DANCES.get(event.stepId);
  if (!wanted || !page(event, wanted.page) || !event.npc) return;
  event.handled = true;
  if (wanted.together) event.player.performAnimation(new core.Animation(danceId));
  if (event.npc.isRegistered?.()) event.npc.performAnimation(new core.Animation(danceId));
}

function attach(pluginApi) {
  core = pluginApi.core;
  // Resolve the dance now, so a cache without it stops this plugin loading instead of a silent no-op.
  danceId = danceSequence();
  pluginApi.onNpcDialogueCondition(answerCondition);
  pluginApi.onCustomEvent("npc-dialogue:action", beerMessage);
  pluginApi.onCustomEvent("npc-dialogue:action", buyBeer);
  pluginApi.onCustomEvent("npc-dialogue:action", dance);
}

module.exports = { attach };
