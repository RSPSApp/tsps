"use strict";

/**
 * The one repair that Barrows equipment and other degrading families share, at Bob, Aneirin, Dunstan, Tindel Marchant,
 * the Void Knights' smith squire and a player-owned house's armour repair stand. Each family answers
 * "equipment-repair:pieces" { player, pieces } by pushing { item, cost, repair } for every damaged piece it owns in the
 * inventory: `cost` is the NPC's price in coins and `repair()` makes the piece whole. Every family shares one menu
 * (rsprox 2600 tick 224: the stand's "Repair all items: 2,577 coins." is a Barrows piece and three Moon pieces).
 *
 * Recorded (rsprox 2600, 2601; Wiki transcripts Bob 15326888, Aneirin 15131481, Dunstan 15359848, Squire (Void
 * Knights smith) 14996748):
 * - the menu "What would you like to do?" with "Repair that item: N coins.", "Repair all items: N coins." (only with
 *   more than one damaged piece) and "Cancel.";
 * - only pieces in the inventory: a worn piece is left out of "Repair all" at the stand (2600 tick 1649) and at Bob
 *   (2600 ticks 2697-2708: three worn pieces, "Repair that item: 100 coins.|Cancel.");
 * - at Bob: "I'll need N coins to repair that." (chatsad1) when the coins do not cover that item, and no menu (2600
 *   tick 3018); "There you go, happy doing business with you!" (chathap1) after a repair (2600 tick 2726; the Aneirin,
 *   Dunstan and squire transcripts too); "You don't have anything I can repair." (chatcon1) on Repair with nothing
 *   damaged (2600 tick 3572; the Aneirin transcript too);
 * - "Repair all" at every repairer: the Wiki change of 13 June 2013, "Bob and the other item repairers can now repair
 *   all your Barrows kit in a single transaction" (the Dunstan and squire transcripts show only "Repair that item",
 *   Tindel's no menu);
 * - at the stand: no line; each item's cost is cost x (1 - Smithing / 200) (Wiki Armour stand 15433590, "Stat boosts
 *   do affect the price"), rounded up (Module:Moons item repair calculator 15110655, math.ceil), each item on its own
 *   (2600 tick 224: 51 + 758 + 1,010 + 758 = 2,577, where rounding the sum would give 2,576); 25 Smithing experience
 *   per item repaired (2600 ticks 739, 765, 1653, 1668; 2601 ticks 6203, 8748, 8785).
 * Dunstan, Tindel Marchant and the squire repair an item used on them (Wiki Dunstan 15361667: "players must use the
 * items they want repaired on him"; Transcript:Tindel Marchant 15403491: "just show me the item"; the squire's
 * transcript); Bob takes both (2600 tick 2697). The squire (NPC 1766) and Bob (10619) share their names with other
 * NPCs, so they are matched by id for item use. An item none of them can repair, and any item used on Aneirin, gets
 * "Sorry friend, but I can't do anything with that." (chatcon1; 2600 tick 3411 at Bob; the Aneirin, Dunstan and squire
 * transcripts), only when no other plugin took the use (a quest's item on Bob). Tindel's transcript has no such line.
 *
 * Ours, each because no recording or transcript covers it:
 * - "that item" on Bob's or Aneirin's Repair option is the first damaged piece in the pack (the transcripts do not
 *   say which);
 * - the other repairers use Bob's coins line, and Tindel Marchant his thank-you line too, as the Civitas blacksmith's
 *   transcript (Transcript:Blacksmith 15029102) has Bob's lines;
 * - with coins for that item but not for all, the menu shows and "Repair all" is refused with the same line for the
 *   whole cost, so both options refuse in the recorded words (the recordings only cover no coins at all);
 * - the stand without enough coins sends the game message "You need N coins to repair that.", as it has no one to
 *   say the NPC line;
 * - a quote that no longer holds when it is chosen (a piece left the pack or changed while the menu was open)
 *   repairs nothing, so no one pays a price they were not shown.
 */

const PIECES_EVENT = "equipment-repair:pieces";
const STAND_EVENT = "equipment-repair:stand";
const STAND_SMITHING_EXPERIENCE = 25;
const MENU_TITLE = "What would you like to do?";
const LINE = {
  need: (coins) => `I'll need ${formatCoins(coins)} coins to repair that.`,
  done: "There you go, happy doing business with you!",
  nothing: "You don't have anything I can repair.",
  cannot: "Sorry friend, but I can't do anything with that.",
};
/** The chathead animation of each line (rsprox 2600: seq 610, 567, 575). */
const EXPRESSION = { need: "chatsad1", done: "chathap1", nothing: "chatcon1", cannot: "chatcon1" };
/** The repairers that take an item used on them by name; Bob and the squire are matched by id (NpcIdentifiers). */
const ITEM_REPAIRERS = new Set(["Dunstan", "Tindel Marchant"]);
/** The NPCs that refuse an item they cannot repair, by name; Bob and the squire by id. */
const ITEM_REFUSERS = new Set(["Aneirin", "Dunstan"]);

let pluginApi;
let core;

function formatCoins(coins) {
  return coins.toLocaleString("en-US");
}

function coins(player) {
  return player.getInventory().getAmount(core.ItemIdentifiers.COINS);
}

/** Every damaged piece in the inventory, in inventory order. */
function damagedPieces(player) {
  const request = { player, pieces: [] };
  pluginApi.emitCustomEvent(PIECES_EVENT, request);
  const items = player.getInventory().getItems();
  return request.pieces
    .map((piece) => ({ ...piece, slot: items.indexOf(piece.item) }))
    .filter((piece) => piece.slot >= 0 && piece.cost > 0)
    .sort((a, b) => a.slot - b.slot);
}

/** A piece's price where `repairer` repairs it: the NPC's cost, or at the stand that cost less 1% per 2 Smithing levels. */
function price(repairer, piece) {
  if (repairer.smithing == null) return piece.cost;
  return Math.ceil(piece.cost * Math.max(0, 200 - repairer.smithing) / 200);
}

function totalPrice(repairer, pieces) {
  return pieces.reduce((total, piece) => total + price(repairer, piece), 0);
}

function npcLine({ player, npcId }, text, expression) {
  const animation = core.CacheDefinitions.getSeqId(expression) ?? undefined;
  player.getDialogueManager().startDialogues(new core.DialogueChainBuilder()
    .add(new core.NpcDialogue(0, npcId, text, undefined, animation)));
}

function refuseCoins(repairer, cost) {
  if (repairer.npcId == null) repairer.player.sendMessage(`You need ${formatCoins(cost)} coins to repair that.`);
  else npcLine(repairer, LINE.need(cost), EXPRESSION.need);
}

/** Repairs `items` for the `quoted` total, if it still holds and the coins cover it. */
function repair(repairer, items, quoted) {
  const { player } = repairer;
  const pieces = damagedPieces(player).filter((piece) => items.includes(piece.item));
  const total = totalPrice(repairer, pieces);
  if (pieces.length !== items.length || total !== quoted) return;
  if (coins(player) < total) {
    refuseCoins(repairer, total);
    return;
  }
  player.getInventory().deleteNumber(core.ItemIdentifiers.COINS, total);
  for (const piece of pieces) piece.repair();
  player.getInventory().refreshItems();
  if (repairer.npcId == null) {
    player.getSkillManager().addExperiences(core.Skill.SMITHING, STAND_SMITHING_EXPERIENCE * pieces.length);
  } else {
    npcLine(repairer, LINE.done, EXPRESSION.done);
  }
}

/** The repair menu for `item`; false when it is not a damaged piece. */
function offer(repairer, item) {
  const pieces = damagedPieces(repairer.player);
  const chosen = pieces.find((piece) => piece.item === item);
  if (!chosen) return false;
  const one = price(repairer, chosen);
  if (coins(repairer.player) < one) {
    refuseCoins(repairer, one);
    return true;
  }
  const options = [`Repair that item: ${formatCoins(one)} coins.`, () => repair(repairer, [item], one)];
  if (pieces.length > 1) {
    const all = totalPrice(repairer, pieces);
    options.push(`Repair all items: ${formatCoins(all)} coins.`, () => repair(repairer, pieces.map((piece) => piece.item), all));
  }
  options.push("Cancel.", () => {});
  pluginApi.sendMultiChatboxPrompt(repairer.player, MENU_TITLE, ...options);
  return true;
}

/** The Repair option on Bob and Aneirin. */
function repairOption({ player, npcId }) {
  const repairer = { player, npcId };
  const [first] = damagedPieces(player);
  if (first) offer(repairer, first.item);
  else npcLine(repairer, LINE.nothing, EXPRESSION.nothing);
}

function takesItems({ npcId, definition }) {
  const { NpcIdentifiers } = core;
  return npcId === NpcIdentifiers.BOB_15 || npcId === NpcIdentifiers.SQUIRE_7 || ITEM_REPAIRERS.has(definition?.getName?.());
}

/** A damaged piece used on a repairer; anything else is left to other handlers. */
function useOnRepairer(event) {
  if (!takesItems(event)) return;
  if (offer({ player: event.player, npcId: event.npcId }, event.item)) event.handled = true;
}

/** After every other handler: an item a repairer cannot repair (Bob, Aneirin, Dunstan, the squire). */
function refuseItem(event) {
  const { NpcIdentifiers } = core;
  const { npcId, definition } = event;
  if (npcId !== NpcIdentifiers.BOB_15 && npcId !== NpcIdentifiers.SQUIRE_7 && !ITEM_REFUSERS.has(definition?.getName?.())) return;
  event.handled = true;
  npcLine({ player: event.player, npcId }, LINE.cannot, EXPRESSION.cannot);
}

/** "equipment-repair:stand" { player, item }: a piece used on a player-owned house's armour repair stand. */
function repairAtStand({ player, item }) {
  offer({ player, npcId: null, smithing: player.getSkillManager().getCurrentLevel(core.Skill.SMITHING) }, item);
}

function attach(api) {
  pluginApi = api;
  core = api.core;
}

module.exports = {
  name: "EquipmentRepair",
  description: "Repairs damaged Barrows equipment at Bob, Aneirin, Dunstan, Tindel Marchant, the Void Knights' smith squire and the house armour repair stand, on one menu, with Smithing experience at the stand.",
  register(api) {
    attach(api);
    api.onNpcInteraction("Bob", { Repair: repairOption });
    api.onNpcInteraction("Aneirin", { Repair: repairOption });
    api.onItemOnNpc(useOnRepairer, { noted: false });
    api.onItemOnNpc(refuseItem, { fallback: true });
    api.onCustomEvent(STAND_EVENT, repairAtStand);
  },
};
