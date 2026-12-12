"use strict";

/**
 * Thessalia returns a lost scythe or pair of bunny ears. Her transcript (OSRS Wiki Transcript:Thessalia)
 * guards a greeting and a menu option on which of the two the player lacks. The Wiki's Thessalia page says
 * she returns them "if they have lost them", so one never unlocked is not lost: it counts as nothing to return.
 */
const SCYTHE = "scythe";
const BUNNY_EARS = "bunnyears";

/** Condition text -> the items that must be lost, out of the two. */
const GREETINGS = new Map([
  ["If the player has a scythe and bunny ears:", []],
  ["If the player has bunny ears, but does not have a scythe:", [SCYTHE]],
  ["If the player has a scythe, but does not have bunny ears:", [BUNNY_EARS]],
  ["If the player does not have a scythe or bunny ears:", [SCYTHE, BUNNY_EARS]],
]);
const OPTIONS = new Map([
  ["If the player does not have a scythe:", SCYTHE],
  ["If the player does not have bunny ears:", BUNNY_EARS],
]);
/** The text of her "receive" steps. */
const RETURNS = new Map([["a scythe", SCYTHE], ["bunny ears", BUNNY_EARS]]);

/** `lost(player, name)` and `reclaim(player, name)` ("given", "full", "locked" or null) are HolidayRewards' own. */
module.exports = function registerThessalia(api, { lost, reclaim }) {
  const { THESSALIA, THESSALIA_2 } = api.core.NpcIdentifiers;
  const isThessalia = (npcId) => npcId === THESSALIA || npcId === THESSALIA_2;

  api.onNpcDialogueCondition(({ player, npcId, text }) => {
    if (!isThessalia(npcId)) return null;
    if (OPTIONS.has(text)) return lost(player, OPTIONS.get(text));
    const missing = GREETINGS.get(text);
    if (!missing) return null;
    return [SCYTHE, BUNNY_EARS].every((name) => lost(player, name) === missing.includes(name));
  });

  api.onCustomEvent("npc-dialogue:action", (event) => {
    if (event.action !== "receive" || !isThessalia(event.npcId) || !RETURNS.has(event.text)) return;
    event.handled = true;
    // A bank PIN prompt for an item kept in the costume room takes over from the conversation.
    if (reclaim(event.player, RETURNS.get(event.text)) === "locked") event.end = true;
  });
};
