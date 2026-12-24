"use strict";

/**
 * Diango offers the banana hat, the winner of a player design competition, to anyone who has not taken it yet
 * (OSRS Wiki Banana hat, Transcript:Diango#Obtaining banana hat). Refusing leaves the offer for the next talk. The options'
 * words and the line as he gives it are the maintainers' rev 240 recording 911348 (ticks 104-108), as quoted in the review
 * of https://github.com/RSPSApp/tsps/pull/10004.
 */
const BANANA_HAT = "osb8_banana_hat";
const OFFER = "standard-dialogue-obtaining-banana-hat";
const USUAL = "standard-dialogue";
/** The offer's own steps: the holiday events' Diango pages have conditions with the same words. */
const NO_ROOM = "mw3vIV", ROOM = "802x-D";
/** The Wiki's option -> live's, which is the line the player then says. */
const OPTIONS = new Map([["Yes.", "Sure, I'll take the hat."], ["No.", "No thanks, I don't want it right now."]]);

/** `unlocked`, `unlock` and `give` are HolidayRewards' own (see Gilbert.HolidayRewards.js). */
module.exports = function registerBananaHat(api, { unlocked, unlock, give }) {
  const { DIANGO } = api.core.NpcIdentifiers;

  api.onNpcDialogueVariant(({ player, npcId }) => (npcId === DIANGO && !unlocked(player, BANANA_HAT) ? OFFER : null));

  api.onNpcDialogueCondition(({ player, npcId, stepId }) => {
    if (npcId !== DIANGO || (stepId !== ROOM && stepId !== NO_ROOM)) return null;
    return (player.getInventory().getFreeSlots() > 0) === (stepId === ROOM);
  });

  api.onCustomEvent("npc-dialogue:condition", ({ player, npcId, stepId }) => {
    if (npcId !== DIANGO) return;
    if (stepId === ROOM) give(player, [BANANA_HAT], true);
    // "I'll hold onto it till you do. Just come to me to claim it."
    else if (stepId === NO_ROOM) unlock(player, BANANA_HAT);
  });

  // The offer ends "Want to see my spinning plates? Or did ya want a holiday item back?" and the Wiki's "shows initial
  // options": his usual menu, where the engine would take the conversation's first one, the offer itself.
  api.onCustomEvent("npc-dialogue:menu", (menu) => {
    if (menu.npcId !== DIANGO || menu.playing?.variant !== OFFER) return;
    if (!unlocked(menu.player, BANANA_HAT)) {
      menu.options = menu.options.map((option) => ({ ...option, text: OPTIONS.get(option.text) ?? option.text }));
      return;
    }
    const start = { player: menu.player, npc: menu.npc, npcId: DIANGO, variant: USUAL, exact: true,
      select: (steps) => steps.filter((step) => step.type === "choice") };
    api.emitCustomEvent("npc-dialogue:start", start);
    menu.handled = start.handled === true;
  });
};
