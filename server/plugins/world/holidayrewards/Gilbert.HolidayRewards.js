"use strict";

/**
 * Gilbert and Sir Kit Breaker in the flower meadow south-east of Barbarian Village. Both have stood there since the
 * 2022 and 2024 Pride events ended, and Gilbert hands the events' rewards to anyone who asks (OSRS Wiki Gilbert,
 * Transcript:Gilbert, Transcript:Kit Breaker). This server never ran either event, so nobody counts as having
 * completed one: rev 232 recording 3219 shows Gilbert's menu without "How's the Glade coming along?" for such a player.
 * The crown with the scarf, and what his item menu unlocks, are the maintainers' rev 240 recording 911378 (ticks
 * 1736-1782), as quoted in the review of https://github.com/RSPSApp/tsps/pull/10004.
 */
const CAPE = "pride24_cape", SHIRT = "pride24_shirt", JUMPER = "pride23_jumper";
const FLOWER_CROWN = "pride22_flower_crown", SCARF = "pride17_scarf";
/** In the order he lists them. */
const RAINBOW_ITEMS = [CAPE, SHIRT, JUMPER, FLOWER_CROWN, SCARF];
/**
 * What his item menu unlocks at Diango as it opens, in the recorded order (ticks 1776-1778). That player already had the
 * crown and scarf, so those two stand last by our choice: like the others, newest event first.
 */
const UNLOCKED_BY_ASKING = [SHIRT, CAPE, "pride23_crossbow", "pride23_poets_jacket", JUMPER, FLOWER_CROWN, SCARF];
/** The item menu's first option, which no other menu of his has. */
const ALL_OF_THEM = "All of them";

const ASK_FOR_CROWN = "Can I have a flower crown?";
const HANDS_OVER_BOTH = "Gilbert hands you a flower crown and rainbow scarf.";
const HANDS_OVER_CROWN = "Gilbert hands you a rainbow flower crown.";
/**
 * Ticks 1762-1767. The Wiki's page only says "same as above" here. The player asks aloud first.
 */
const CROWN_AND_SCARF = [
  { player: ASK_FOR_CROWN },
  { npc: "Of course you can. I'll even give you a lovely rainbow scarf to go with it!" },
  { type: "message", text: HANDS_OVER_BOTH },
  { npc: "There you go." },
  { player: "Thank you, I'll wear them with Pride!" },
];

const NEVER_COMPLETED = new Map([
  ["If the player did not complete the 2022 Pride event:", true],
  ["If the player completed the 2022 Pride event:", false],
  ["If the player has completed the 2024 Pride event", false],
]);
const HAS = new Map([
  ["If the player already has a cape:", CAPE],
  ["If the player already has a shirt:", SHIRT],
  ["If the player already has a jumper:", JUMPER],
  ["If the player already has a flower crown:", FLOWER_CROWN],
  ["If the player already has a scarf:", SCARF],
]);
const HANDS_OVER = new Map([
  ["Gilbert hands you a rainbow cape.", CAPE],
  ["Gilbert hands you a rainbow shirt.", SHIRT],
  ["Gilbert hands you a rainbow jumper.", JUMPER],
  [HANDS_OVER_CROWN, FLOWER_CROWN],
  ["Gilbert hands you a rainbow scarf.", SCARF],
]);
const EVERYTHING_MISSING = "the rainbow items that the player does not have";
const KIT = { page: "Kit Breaker", variant: "standard-dialogue-if-the-player-did-not-complete-the-2024-pride-event" };

/**
 * `unlockAtDiango(player, name)`, `owns(player, name)`, `stored(player, name)` (in the costume room),
 * `give(player, names, announce)` ("given", "full", "locked" or null) and `itemId(name)` are HolidayRewards' own.
 */
module.exports = function registerGilbert(api, { unlockAtDiango, owns, stored, give, itemId }) {
  const { GILBERT, SIR_KIT_BREAKER } = api.core.NpcIdentifiers;
  // Diango having the crown to give is not having received it: his item menu unlocks it, and so does a crown refused
  // for want of room. Ours: a player who received one and lost it can ask here again.
  const receivedCrown = player => owns(player, FLOWER_CROWN) || stored(player, FLOWER_CROWN);

  api.onNpcDialogueVariant(({ npcId }) => (npcId === SIR_KIT_BREAKER ? KIT : null));

  api.onNpcDialogueCondition(({ player, npcId, text }) => {
    if (npcId !== GILBERT) return null;
    if (NEVER_COMPLETED.has(text)) return NEVER_COMPLETED.get(text);
    if (text === "If the player has not yet received a flower crown:") return !receivedCrown(player);
    if (text === "If the player has already received a flower crown:") return receivedCrown(player);
    return HAS.has(text) ? owns(player, HAS.get(text)) : null;
  });

  api.onCustomEvent("npc-dialogue:menu", ({ player, npcId, options }) => {
    if (npcId !== GILBERT || !options.some(option => option.text === ALL_OF_THEM)) return;
    for (const name of UNLOCKED_BY_ASKING) unlockAtDiango(player, name);
  });

  api.onCustomEvent("npc-dialogue:choice", (choice) => {
    if (choice.npcId === GILBERT && choice.option === ASK_FOR_CROWN) choice.steps = CROWN_AND_SCARF;
  });

  // Ours, as no recording found shows a player without room: the items wait at Diango, and the talk ends on his
  // "You don't have enough inventory space to take that." A bank PIN prompt also takes over from the talk.
  api.onCustomEvent("npc-dialogue:action", (event) => {
    if (event.npcId !== GILBERT) return;
    const { player } = event;
    if (event.kind === "message" && event.text === HANDS_OVER_BOTH) {
      event.handled = true;
      // The scarf first, in the lines and in the box (tick 1764).
      // Ours: a player who already has the scarf gets the crown, with the Wiki's box for the crown alone.
      const crownOnly = owns(player, SCARF);
      if (give(player, [SCARF, FLOWER_CROWN], true) !== "given") event.end = true;
      else event.box = { items: (crownOnly ? [FLOWER_CROWN] : [SCARF, FLOWER_CROWN]).map(itemId) };
      if (crownOnly) event.text = HANDS_OVER_CROWN;
      return;
    }
    const everything = event.action === "receive" && event.text === EVERYTHING_MISSING;
    const name = event.kind === "message" ? HANDS_OVER.get(event.text) : undefined;
    if (!everything && !name) return;
    event.handled = true;
    // Ours: no "You've received a holiday item: " here, as opening the menu has just announced these as unlocked.
    if (give(player, everything ? RAINBOW_ITEMS : [name]) !== "given") event.end = true;
    else if (name) event.box = { items: [itemId(name)] };
  });
};
