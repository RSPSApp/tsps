"use strict";

/**
 * Gilbert and Sir Kit Breaker in the flower meadow south-east of Barbarian Village. Both have stood there since the
 * 2022 and 2024 Pride events ended, and Gilbert hands the events' rewards to anyone who asks (OSRS Wiki Gilbert,
 * Transcript:Gilbert, Transcript:Kit Breaker). This server never ran either event, so nobody counts as having
 * completed one: rev 232 recording 3219 shows Gilbert's menu without "How's the Glade coming along?" for such a player.
 */
const CAPE = "pride24_cape", SHIRT = "pride24_shirt", JUMPER = "pride23_jumper";
const FLOWER_CROWN = "pride22_flower_crown", SCARF = "pride17_scarf";
/** In the order he lists them. */
const RAINBOW_ITEMS = [CAPE, SHIRT, JUMPER, FLOWER_CROWN, SCARF];
/**
 * Wiki (Love crossbow, Poet's jacket): "unlocked by speaking to Gilbert", after which Diango has them. No source says
 * which of his lines does it; asking for his rainbow items is our choice.
 */
const DIANGO_ITEMS = ["pride23_crossbow", "pride23_poets_jacket"];
const CLAIM_OPTION = "Do you have any rainbow items I can claim?";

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
  ["Gilbert hands you a rainbow flower crown.", FLOWER_CROWN],
  ["Gilbert hands you a rainbow scarf.", SCARF],
]);
const EVERYTHING_MISSING = "the rainbow items that the player does not have";
const KIT = { page: "Kit Breaker", variant: "standard-dialogue-if-the-player-did-not-complete-the-2024-pride-event" };

/**
 * `unlocked(player, name)`, `unlock(player, name, announce)`, `owns(player, name)`, `stored(player, name)` (in the
 * costume room), `give(player, names)` ("given", "full", "locked" or null) and `itemId(name)` are HolidayRewards' own.
 */
module.exports = function registerGilbert(api, { unlocked, unlock, owns, stored, give, itemId }) {
  const { GILBERT, SIR_KIT_BREAKER } = api.core.NpcIdentifiers;
  // A crown refused for want of room is registered with Diango too, so being registered alone is not having received
  // it. Ours: a player who received one and lost it can ask here again.
  const receivedCrown = player => unlocked(player, FLOWER_CROWN) && (owns(player, FLOWER_CROWN) || stored(player, FLOWER_CROWN));

  api.onNpcDialogueVariant(({ npcId }) => (npcId === SIR_KIT_BREAKER ? KIT : null));

  api.onNpcDialogueCondition(({ player, npcId, text }) => {
    if (npcId !== GILBERT) return null;
    if (NEVER_COMPLETED.has(text)) return NEVER_COMPLETED.get(text);
    if (text === "If the player has not yet received a flower crown:") return !receivedCrown(player);
    if (text === "If the player has already received a flower crown:") return receivedCrown(player);
    return HAS.has(text) ? owns(player, HAS.get(text)) : null;
  });

  api.onCustomEvent("npc-dialogue:choice", ({ player, npcId, option }) => {
    if (npcId !== GILBERT || option !== CLAIM_OPTION) return;
    for (const name of DIANGO_ITEMS) unlock(player, name, true);
  });

  api.onCustomEvent("npc-dialogue:action", (event) => {
    if (event.npcId !== GILBERT) return;
    const everything = event.action === "receive" && event.text === EVERYTHING_MISSING;
    const name = event.kind === "message" ? HANDS_OVER.get(event.text) : undefined;
    if (!everything && !name) return;
    event.handled = true;
    // No source shows him with a player who has no room: the items wait at Diango, and the talk ends on his
    // "You don't have enough inventory space to take that." A bank PIN prompt also takes over from the talk.
    if (give(event.player, everything ? RAINBOW_ITEMS : [name]) !== "given") event.end = true;
    else if (name) event.box = { items: [itemId(name)] };
  });
};
