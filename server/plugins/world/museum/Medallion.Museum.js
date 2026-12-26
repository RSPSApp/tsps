"use strict";

/**
 * Curator Haig Halen's medallion (Wiki: Curator Haig Halen, Transcript:Curator Haig Halen, "How do I get a
 * medallion?"): 250 rubies, a Digsite pendant, 100 cosmic runes and 500 fire runes for a Curator's medallion,
 * which is mounted in the portal nexus room as the Mounted digsite pendant (Wiki: Digsite pendant).
 *
 * The option's four transcript conditions, in order (the first true one plays):
 * - the digsite pendant isn't discovered (the museum's check: The Dig Site done and a clean necklace shown);
 * - the required items aren't carried: no ruby while some are owed, or, with the rubies owed carried, no
 *   pendant or runes (Wiki, Curator's medallion: rubies are deposited piecemeal, the rest comes with the last);
 * - not all the rubies owed are carried: he takes part payment, kept until the medallion ("no refunds");
 * - otherwise the exchange.
 * Ours: the rubies owed are 250 less the part payments; "[X]" in both lines is that count, before and after
 * the payment. Cut rubies count noted or not (the Wiki), unnoted ones taken first.
 */
const PAGE = "Curator Haig Halen";
const PAID_ATTRIBUTE = "museum:medallion-rubies";
const RUBIES = 250;
const COSMIC_RUNES = 100;
const FIRE_RUNES = 500;
const CONDITION = Object.freeze({
  UNDISCOVERED: "If the player hasn't discovered the digsite pendant:",
  MISSING_ITEMS: "If the player does not have the required items:",
  MISSING_RUBIES: "If the player does not have all the rubies required:",
  READY: "If the player has the required items:",
});
const NEED_LINE = "Oh dear. You'll need [X] rubies for that, I'm afraid. I can take part payment now if you wish? However there are no refunds.";
const TO_GO_LINE = "Thank you. You have [X] to go before you have enough for a medallion.";
const PAY_OPTION = "Yes - I know I can't get them back.";
const EXCHANGE_MESSAGE = "The curator hands you a medallion.";

let ids = null;
/** (player) -> whether the museum counts the digsite pendant as discovered. */
let pendantDiscovered = () => false;

function gameval(lookup, kind, name) {
  const id = lookup(name);
  if (!Number.isInteger(id)) throw new Error(`[museum] unknown ${kind} gameval ${name}`);
  return id;
}

function resolveIds(core) {
  const defs = core.CacheDefinitions;
  const items = core.ItemIds;
  return {
    curator: gameval((value) => defs.getNpcId(value), "npc", "curator"),
    medallion: items.CURATORS_MEDALLION,
    ruby: items.RUBY,
    notedRuby: items.RUBY_2,
    cosmic: items.COSMIC_RUNE,
    fire: items.FIRE_RUNE,
    // Lowest charge first: the exchange takes the pendant with the fewest teleports left.
    pendants: [items.DIGSITE_PENDANT_1_, items.DIGSITE_PENDANT_2_, items.DIGSITE_PENDANT_3_,
      items.DIGSITE_PENDANT_4_, items.DIGSITE_PENDANT_5_],
  };
}

function paidOf(player) {
  return Math.max(0, Math.min(RUBIES, Number(player.getAttribute(PAID_ATTRIBUTE)) || 0));
}

function owedOf(player) {
  return RUBIES - paidOf(player);
}

function carriedPendant(player) {
  const inventory = player.getInventory();
  return ids.pendants.find((id) => inventory.getAmount(id) > 0) ?? null;
}

function hasOtherItems(player) {
  const inventory = player.getInventory();
  return carriedPendant(player) !== null
    && inventory.getAmount(ids.cosmic) >= COSMIC_RUNES && inventory.getAmount(ids.fire) >= FIRE_RUNES;
}

/** Wiki (Curator's medallion): "Curator Haig Halen accepts noted rubies". */
function rubiesCarried(player) {
  const inventory = player.getInventory();
  return inventory.getAmount(ids.ruby) + inventory.getAmount(ids.notedRuby);
}

/** Takes `amount` rubies, the unnoted ones first. */
function takeRubies(player, amount) {
  const inventory = player.getInventory();
  const loose = Math.min(amount, inventory.getAmount(ids.ruby));
  if (loose > 0) inventory.delete(ids.ruby, loose);
  if (amount > loose) inventory.delete(ids.notedRuby, amount - loose);
}

function answerCondition({ player, npcId, text }) {
  if (npcId !== ids.curator) return null;
  switch (text) {
    case CONDITION.UNDISCOVERED: return !pendantDiscovered(player);
    // Wiki (Curator's medallion): rubies are taken piecemeal on their own; the pendant and the runes only
    // come with the last of them, "all delivered at the same time".
    case CONDITION.MISSING_ITEMS: {
      const carried = rubiesCarried(player), owed = owedOf(player);
      return carried >= owed ? !hasOtherItems(player) : carried === 0;
    }
    case CONDITION.MISSING_RUBIES: return rubiesCarried(player) < owedOf(player);
    case CONDITION.READY: return hasOtherItems(player) && rubiesCarried(player) >= owedOf(player);
    default: return null;
  }
}

/** "[X]" is the rubies still owed: before the part payment, then after it. */
function fillRubies(line) {
  const { player, npcId } = line;
  if (!player || npcId !== ids.curator) return;
  const text = String(line.text ?? "");
  if (text === NEED_LINE || text === TO_GO_LINE) line.text = text.replace("[X]", String(owedOf(player)));
}

/** "Yes - I know I can't get them back.": the carried rubies, up to what is owed, are his for good. */
function payRubies(choice) {
  const { player, npcId, option } = choice;
  // Another plugin has ended the talk (The Golem's, for a player who was moved away): nothing is paid.
  if (choice.end) return;
  if (npcId !== ids.curator || option !== PAY_OPTION) return;
  const paid = Math.min(rubiesCarried(player), owedOf(player));
  if (paid <= 0) return;
  takeRubies(player, paid);
  player.setAttribute(PAID_ATTRIBUTE, paidOf(player) + paid);
}

/** The hand-over box: the items go and the medallion comes, if they are all still carried. */
function exchange(message) {
  const { player, npcId, kind } = message;
  if (npcId !== ids.curator || kind !== "message" || message.text !== EXCHANGE_MESSAGE) return;
  message.handled = true;
  const pendant = carriedPendant(player);
  const owed = owedOf(player);
  if (pendant === null || !hasOtherItems(player) || rubiesCarried(player) < owed) {
    message.end = true;
    return;
  }
  const inventory = player.getInventory();
  inventory.delete(pendant, 1);
  if (owed > 0) takeRubies(player, owed);
  inventory.delete(ids.cosmic, COSMIC_RUNES);
  inventory.delete(ids.fire, FIRE_RUNES);
  player.setAttribute(PAID_ATTRIBUTE, 0);
  inventory.adds(ids.medallion, 1);
  message.box = { items: [ids.medallion] };
}

/** `discovered(player)`: the museum's digsite pendant discovery. */
module.exports = function attach(pluginApi, discovered) {
  ids = resolveIds(pluginApi.core);
  pendantDiscovered = discovered;
  pluginApi.persistAttribute(PAID_ATTRIBUTE, 0);
  pluginApi.onNpcDialogueCondition(answerCondition);
  pluginApi.onCustomEvent("npc-dialogue:line", fillRubies);
  pluginApi.onCustomEvent("npc-dialogue:choice", payRubies);
  pluginApi.onCustomEvent("npc-dialogue:action", exchange);
};
module.exports._test = { PAID_ATTRIBUTE, PAGE, NEED_LINE, TO_GO_LINE, PAY_OPTION, EXCHANGE_MESSAGE };
