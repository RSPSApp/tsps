"use strict";

/**
 * The Falador Party Room's people (Wiki: Party Room, Transcript:Megan, Transcript:Lucy,
 * Transcript:Party_Pete): the two barmaids sell a beer for 2 coins, Megan dances with the player,
 * Party Pete dances for them, and the city's barmaids' "What's this about the party room?" option
 * is only offered while the chest holds a party's worth of items.
 *
 * The words are the generated transcript in data/definitions/npc-dialogues.json; this file only
 * owns the steps the Wiki leaves to the game: the coin condition, the beer hand-out and the two
 * dance scenes. The scene uses the cache's own emote animations (`emote_dance`, `emote_cheer`,
 * `emote_bow`) for the NPC as well as the player, timed by each sequence's length. A live capture
 * of either scene has not been checked, so the shared emotes are inferred from the transcript's
 * "dances and cheers, then ends in a bow".
 */
const Store = require("./Store.PartyRoom");

const BEER_PRICE = 2;
const FULL_INVENTORY = "You need a free inventory slot for the beer.";
/** The high-value line live OSRS uses to gate the city barmaids' party-room option (Wiki: Party Room). */
const HIGH_VALUE_CONDITION = "if there are high value items in the party room chest:";
const FREE_VALUE = 50000;
const MEMBERS_VALUE = 76000;

let core = null;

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

let emotes = null;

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

/** A named emote sequence's id and length in game ticks, from the cache. */
function sequence(name) {
  const id = core.CacheDefinitions.getSeqId(name);
  if (id == null) throw new Error(`PartyRoom: the cache has no animation named ${name}`);
  const lengths = core.CacheDefinitions.getSeq(id)?.frameLengths ?? [];
  const cycles = lengths.reduce((sum, length) => sum + length, 0);
  return { id, ticks: Math.max(1, Math.ceil(cycles / 30)) };
}

/** The three emotes, resolved once: dance, then cheer, then bow. */
function emoteScene() {
  emotes ??= { dance: sequence("emote_dance"), cheer: sequence("emote_cheer"), bow: sequence("emote_bow") };
  return emotes;
}

/** The dance, cheer and bow, with the player taking part when `withPlayer` (Megan's scene). */
function playEmotes(player, npc, withPlayer, resume) {
  const { dance, cheer, bow } = emoteScene();
  const steps = [
    { at: 0, animation: dance },
    { at: dance.ticks, animation: cheer },
    { at: dance.ticks + cheer.ticks, animation: bow },
  ];
  const play = ({ animation }) => {
    if (!player.isRegistered()) return;
    if (withPlayer) player.performAnimation(new core.Animation(animation.id));
    if (npc?.isRegistered?.()) npc.performAnimation(new core.Animation(animation.id));
  };
  play(steps[0]);
  for (const step of steps.slice(1)) {
    core.TaskManager.submit(new core.CountdownTask(player, step.at, () => play(step)));
  }
  core.TaskManager.submit(new core.CountdownTask(player, dance.ticks + cheer.ticks + bow.ticks, () => {
    if (player.isRegistered()) resume();
  }));
}

/** An action step's dance: the chatbox closes, the NPC dances (with the player for Megan), then it ends. */
function dance(event) {
  const wanted = DANCES.get(event.stepId);
  if (!wanted || !page(event, wanted.page) || !event.npc) return;
  event.handled = true;
  event.wait = (resume) => playEmotes(event.player, event.npc, wanted.together, resume);
}

function attach(pluginApi) {
  core = pluginApi.core;
  // Resolve the emotes now, so a cache without them stops this plugin loading instead of a silent no-op.
  emoteScene();
  pluginApi.onNpcDialogueCondition(answerCondition);
  pluginApi.onCustomEvent("npc-dialogue:action", beerMessage);
  pluginApi.onCustomEvent("npc-dialogue:action", buyBeer);
  pluginApi.onCustomEvent("npc-dialogue:action", dance);
}

module.exports = { attach };
