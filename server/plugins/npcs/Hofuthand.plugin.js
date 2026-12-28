"use strict";

/**
 * Hofuthand, the Grand Exchange's guide to weapons and armour, sets one amount of charges for every item the bank can
 * charge on withdrawal (docs/bank-configure-charges.md). His talk is the Wiki's transcript, from npc-dialogues.json; this
 * plays its end, where the amount is typed in (https://oldschool.runescape.wiki/w/Transcript:Hofuthand_(weapons_and_armour)).
 */
const BankCharges = require("../items/BankCharges");

const CONFIRMED = "Yes, I'm ok with this.";
const PROMPT = "What would you like the withdrawal threshold to be?";
const set = (amount) => `Your chargeable items will be charged with up to ${amount.toLocaleString("en-US")} charges on withdrawal. `
  + "You can edit this value for individual items by toggling 'Bank item options' on in the bank settings menu, and right clicking the item.";

function askAmount(api, event) {
  const { player, npcId, option } = event;
  const { DialogueChainBuilder, NpcIdentifiers, StatementDialogue } = api.core;
  if (npcId !== NpcIdentifiers.HOFUTHAND_WEAPONS_AND_ARMOUR_ || option !== CONFIRMED) return;
  event.end = true;
  player.setEnteredAmountAction({
    acceptsZero: true,
    execute(amount) {
      if (!Number.isInteger(amount) || amount < 0) return;
      BankCharges.setAll(api, player, amount);
      player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, set(amount))));
    },
  });
  player.getPacketSender().sendEnterAmountPrompt(PROMPT);
}

module.exports = {
  name: "Hofuthand",
  description: "Hofuthand at the Grand Exchange sets one amount of charges for every item the bank charges on withdrawal.",
  register(api) {
    api.onCustomEvent("npc-dialogue:choice", askAmount.bind(null, api));
  },
};
