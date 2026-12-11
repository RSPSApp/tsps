"use strict";

/**
 * The Dodgy Squire at the Void Knights' Outpost buys Void Knight equipment back for Commendation
 * points (docs/pest-control.md, "Dodgy Squire").
 *
 * Wiki (Dodgy Squire): 80% of the original point cost, the table below; no (broken) or ornamented
 * pieces and no Void seal; (l) pieces are taken at the same rate. Wiki (Transcript:Dodgy Squire):
 * Talk-to offers the eligible piece nearest the bottom-right of the inventory; a piece that would
 * take the player past the points limit gets "Just so you know..." first and a smaller offer.
 *
 * rsprox.net recording 4013 (rev 237):
 * - t135-145 Talk-to with no Void kit: the opener (chatshifty2), "What if I do?|No, I don't.", the
 *   player's question (chatquiz1), the squire's answer (chatshifty3), then the chat closes.
 * - t152-167 Talk-to holding Void knight gloves: the same, then the objectbox "You show the squire
 *   some of your Void kit.", the objectbox "Void knight gloves:<br>The squire offers you 120
 *   Commendation points." and the menu "Void knight gloves: Exchange for 120 points?" with
 *   "Accept|Decline". Decline (t167) just closes the chat.
 * - t856-901 the gloves used on him: the offer box straight away, the same menu, Accept takes the
 *   gloves from their slot and he says "Deal!" (chathap1). The points varp is not sent then: the
 *   reward shop sends it when opened (t~1040, 58 + 120 = 178).
 * - t43 a Void seal(7) used on him, and local recording 1001545 (rev 241) a Void seal(8): "That's
 *   not really the sort of stuff I want." (chatcon1). The Wiki's transcript line has no full stop.
 */

/** Wiki (Dodgy Squire), "Void Knight Equipment Exchange". */
const REFUNDS = [
  ["VOID_KNIGHT_MACE", 200], ["VOID_KNIGHT_TOP", 200], ["VOID_KNIGHT_ROBE", 200], ["VOID_KNIGHT_GLOVES", 120],
  ["VOID_MAGE_HELM", 160], ["VOID_RANGER_HELM", 160], ["VOID_MELEE_HELM", 160],
  ["ELITE_VOID_TOP", 360], ["ELITE_VOID_ROBE", 360],
];

const LINES = {
  opener: "Psst! Got any Void kit you don't want? Spare robes, spare helms, that kind of thing?",
  yes: "What if I do?",
  no: "No, I don't.",
  answer: "Might be able to take it off your hands for you. Show me what you've got, and I'll see if I can get you some Commendation Points for it.",
  show: "You show the squire some of your Void kit.",
  capped: "Just so you know, you've got a lot of Commendation points already, so I can't pay you my usual rate.",
  deal: "Deal!",
  refuse: "That's not really the sort of stuff I want.",
};

let core = null;
let Rewards = null;
/** Item id -> points, the (l) pieces included. */
let refunds = null;

function refundTable() {
  if (refunds) return refunds;
  const I = core.ItemIdentifiers;
  refunds = new Map();
  for (const [name, points] of REFUNDS) {
    for (const key of [name, `${name}_L_`]) {
      if (!Number.isInteger(I[key])) throw new Error(`DodgySquire: unknown item ${key}`);
      refunds.set(I[key], points);
    }
  }
  return refunds;
}

function refundFor(itemId) {
  return refundTable().get(itemId) ?? 0;
}

/** Free preset copies never pay persistent points; earned untradeable Void still does. */
function eligible(item) {
  return item != null && !item.isPresetItem() && refundFor(item.getId()) > 0;
}

/** What he pays now: the piece's refund, cut down to what still fits under the points limit. */
function offerFor(player, itemId) {
  const room = Math.max(0, Rewards.MAX_COMMENDATIONS - Rewards.getPoints(player));
  return Math.min(refundFor(itemId), room);
}

function seq(name) {
  return core.CacheDefinitions.getSeqId(name) ?? undefined;
}

function itemName(itemId) {
  return core.ItemDefinition.forId(itemId).getName();
}

function start(player, ...dialogues) {
  const chain = new core.DialogueChainBuilder();
  dialogues.forEach((dialogue) => chain.add(dialogue));
  player.getDialogueManager().startDialogues(chain);
}

/** One of his lines; `anim` undefined keeps the default (calm) chathead. */
function squireSays(index, npcId, text, anim) {
  return new core.NpcDialogue(index, npcId, text, undefined, anim ? seq(anim) : undefined);
}

function close(player) {
  player.getPacketSender().sendInterfaceRemoval();
}

/** The eligible piece nearest the bottom-right of the inventory (Wiki transcript), as { slot, itemId }. */
function lastEligible(player) {
  const items = player.getInventory().getItems();
  for (let slot = items.length - 1; slot >= 0; slot--) {
    const item = items[slot];
    if (eligible(item)) return { slot, itemId: item.getId() };
  }
  return null;
}

/** Accept: the piece must still be in its slot; it goes and the offered points are added. */
function accept(player, npcId, slot, itemId, points) {
  const inventory = player.getInventory();
  const item = inventory.getItems()[slot];
  if (item?.getId() !== itemId || !eligible(item)) return close(player);
  inventory.deleteAtSlot(slot, 1);
  Rewards.setPoints(player, Rewards.getPoints(player) + points, { sendVarp: false });
  start(player, squireSays(0, npcId, LINES.deal, "chathap1"));
}

/** The offer box, then "<item>: Exchange for N points?" with Accept and Decline. */
function offer(player, npcId, slot, itemId) {
  const item = player.getInventory().getItems()[slot];
  if (item?.getId() !== itemId || !eligible(item)) return close(player);
  const { ActionDialogue, ItemStatementDialogue, OptionDialogue } = core;
  const name = itemName(itemId);
  const points = offerFor(player, itemId);
  const menu = new OptionDialogue(0, {
    executeOption: (option) => (Number(option) === 1 ? accept(player, npcId, slot, itemId, points) : close(player)),
  }, "Accept", "Decline").setTitle(`${name}: Exchange for ${points} points?`);
  const box = new ItemStatementDialogue(0, itemId, `${name}:<br>The squire offers you ${points} Commendation points.`);
  const showOffer = () => start(player, box, new ActionDialogue(1, { execute: () => start(player, menu) }));
  if (points < refundFor(itemId)) {
    // Ours: the line's chathead is not recorded, so it keeps the default.
    return start(player, squireSays(0, npcId, LINES.capped), new ActionDialogue(1, { execute: showOffer }));
  }
  showOffer();
}

/** "What if I do?": with Void kit he is shown the last piece, else the chat ends. */
function showKit(player, npcId) {
  const piece = lastEligible(player);
  if (!piece) return close(player);
  const { ActionDialogue, ItemStatementDialogue } = core;
  start(player,
    new ItemStatementDialogue(0, piece.itemId, LINES.show),
    new ActionDialogue(1, { execute: () => offer(player, npcId, piece.slot, piece.itemId) }));
}

function talkTo({ player, npc }) {
  const npcId = npc.getId();
  const { ActionDialogue, OptionDialogue, PlayerDialogue } = core;
  const answer = (option) => {
    // Ours: "No, I don't." is not recorded, so its chathead keeps the default.
    if (Number(option) !== 1) return start(player, new PlayerDialogue(0, LINES.no));
    start(player,
      new PlayerDialogue(0, LINES.yes, seq("chatquiz1")),
      squireSays(1, npcId, LINES.answer, "chatshifty3"),
      new ActionDialogue(2, { execute: () => showKit(player, npcId) }));
  };
  start(player,
    squireSays(0, npcId, LINES.opener, "chatshifty2"),
    new OptionDialogue(1, { executeOption: answer }, LINES.yes, LINES.no));
}

function useOnSquire(event) {
  const { player, npcId, itemId, slot } = event;
  if (npcId !== core.NpcIdentifiers.DODGY_SQUIRE) return;
  event.handled = true;
  const item = player.getInventory().getItems()[slot];
  if (item?.getId() !== itemId || !eligible(item)) return start(player, squireSays(0, npcId, LINES.refuse, "chatcon1"));
  offer(player, npcId, slot, itemId);
}

module.exports = function registerDodgySquire(api, rewards) {
  core = api.core;
  Rewards = rewards;
  api.onNpcInteraction("Dodgy Squire", { "Talk-to": talkTo });
  api.onItemOnNpc(useOnSquire);
};

module.exports._test = { REFUNDS, LINES, refundFor, offerFor, lastEligible, talkTo, useOnSquire, accept };
