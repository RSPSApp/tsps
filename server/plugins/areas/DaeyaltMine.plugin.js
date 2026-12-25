"use strict";

/**
 * The Daeyalt essence mine under Darkmeyer (Wiki: Daeyalt essence mine, Noranna Tytanin,
 * Transcript:Noranna Tytanin; rsprox 1862). The staircase pair is in climb-links.json, the moving
 * rock in the Mining plugin. Here: the stairs need Sins of the Father, and Noranna converts shards
 * into essence, sent to the bank (an Ultimate Ironman is handed it noted). Her own talk needs vyre
 * noble clothing until The Blood Moon Rises is done.
 * shortcut: the option to claim noted essence (23 September 2026) is not offered to other accounts.
 */

const NAME = "Noranna Tytanin";
const STAIRS_DOWN = 39092;
/** Live's "has spoken to Noranna", which turns on her Convert-shards option (npc 9822's transform). */
const MET_VARBIT = 10448;
const MET_ATTRIBUTE = "daeyalt:met-noranna";
const VYRE_NOBLE = /^vyre noble (?!.*unscented)/i;
const HOW_MANY = "How many would you like me to convert?";
const VARIANT = "standard-dialogue-";
/** The transcript's account and shard conditions, by their written text. */
const UIM_CONDITION = "If the player is an Ultimate Ironman:";
const NOT_UIM_CONDITION = "If the player is not an Ultimate Ironman:";
const HAS_SHARDS = "If the player has at least one Daeyalt shard:";
const NO_SHARDS = "If the player has no Daeyalt shards:";
const BEFORE_BMR = "Before The Blood Moon Rises:";
const AFTER_BMR = "After The Blood Moon Rises:";

let api;
let core;

const isNoranna = (definition) => definition?.getName?.() === NAME;
const shards = (player) => player.getInventory().getAmount(core.ItemIdentifiers.DAEYALT_SHARD);

function questDone(player, key) {
  const request = { player, key, complete: false };
  api.emitCustomEvent("quest:is-complete", request);
  return request.complete === true;
}

function isUltimate(player) {
  const query = { player, mode: "none" };
  api.emitCustomEvent("ironman:mode", query);
  return query.mode === "ultimate";
}

function disguised(player) {
  if (questDone(player, "the_blood_moon_rises")) return true;
  const { Equipment } = core;
  return [Equipment.BODY_SLOT, Equipment.LEG_SLOT, Equipment.FEET_SLOT].every((slot) => {
    const id = player.getEquipment().get(slot)?.getId?.() ?? -1;
    return id >= 0 && VYRE_NOBLE.test(core.ItemDefinition.forId(id).getName());
  });
}

function itemBox(player, text) {
  const { DialogueChainBuilder, ItemStatementDialogue, ItemIdentifiers } = core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new ItemStatementDialogue(0, ItemIdentifiers.DAEYALT_ESSENCE, text)));
}

/** Shards to essence, one for one; only as many as have somewhere to go. */
function convert(player, wanted) {
  const { ItemIdentifiers, Bank, Item } = core;
  const inventory = player.getInventory();
  let amount = Math.min(Math.floor(wanted) || 0, shards(player));
  if (amount <= 0 || !disguised(player)) return;
  const essence = ItemIdentifiers.DAEYALT_ESSENCE;
  if (isUltimate(player)) {
    // Wiki (Noranna, Daeyalt shard): an Ultimate Ironman gets the essence unnoted in the inventory (noted delivery
    // is the toggle, not built). The last shards free their own slot.
    // shortcut: the result line is ours, the transcript has none for a UIM.
    const total = shards(player), free = inventory.getFreeSlots();
    if (!(amount === total && total <= free + 1)) amount = Math.min(amount, free);
    if (amount <= 0) {
      player.sendMessage("You don't have enough inventory space.");
      return;
    }
    inventory.delete(ItemIdentifiers.DAEYALT_SHARD, amount);
    inventory.adds(essence, amount);
    itemBox(player, `Noranna converts ${amount} of your daeyalt shards into daeyalt essence. She then hands the essence to you.`);
  } else {
    const bank = player.getBank(Bank.getTabForItem(player, essence));
    const count = () => bank.getAmount(essence);
    const before = count();
    bank.add(new Item(essence, amount), false);
    amount = count() - before;
    if (amount <= 0) {
      player.sendMessage("Your bank is full.");
      return;
    }
    inventory.delete(ItemIdentifiers.DAEYALT_SHARD, amount);
    itemBox(player, `Noranna converts ${amount} of your daeyalt shards into daeyalt essence. She then sends the essence to your bank.`);
  }
  inventory.refreshItems();
  api.emitCustomEvent("daeyalt:converted", { player, amount });
}

function promptAmount(player) {
  if (shards(player) <= 0) return;
  player.setEnteredAmountAction({ execute: (amount) => convert(player, amount) });
  player.getPacketSender().sendEnterAmountPrompt("How many would you like to convert?");
}

function talkAs(event, variant) {
  api.emitCustomEvent("npc-dialogue:start", {
    player: event.player, npc: event.npc, npcId: event.npcId ?? event.npc?.getId?.(), variant: VARIANT + variant, exact: true, handled: false,
  });
}

/** Right-click Convert-shards, and shards used on her. */
function offerConversion(event) {
  const { player } = event;
  if (!disguised(player)) {
    talkAs(event, "if-the-player-is-not-disguised");
  } else if (shards(player) <= 0) {
    player.sendMessage("Noranna Tytanin: You don't have any shards for me to convert.");
  } else {
    promptAmount(player);
  }
  return true;
}

function useShards(event) {
  if (event.itemId !== core.ItemIdentifiers.DAEYALT_SHARD || !isNoranna(event.definition ?? event.target?.getDefinition?.())) return;
  event.handled = true;
  offerConversion({ ...event, npc: event.target ?? event.npc });
}

function markMet(player) {
  player.setAttribute(MET_ATTRIBUTE, true);
  player.getPacketSender().sendVarbit(MET_VARBIT, 1);
}

function variantFor({ player, definition }) {
  if (!isNoranna(definition)) return null;
  if (!disguised(player)) return `${VARIANT}if-the-player-is-not-disguised`;
  if (player.getAttribute(MET_ATTRIBUTE)) return null;
  markMet(player);
  const done = questDone(player, "the_blood_moon_rises") ? "has" : "has-not";
  return `${VARIANT}initial-dialogue-if-the-player-${done}-completed-the-blood-moon-rises`;
}

function answerCondition({ player, definition, text, stepId }) {
  if (!isNoranna(definition)) return null;
  // Where converted essence goes (re-fetched Wiki): an Ultimate Ironman's unnoted to the pack, anyone else's to the bank.
  // The noted delivery toggle is not built, so its branch is off.
  if (stepId === "1ihJX1") return isUltimate(player);
  if (stepId === "I64ie9") return !isUltimate(player);
  if (stepId === "2dc69A") return false;
  // So neither is the option that turns it on offered, nor the one that turns it off.
  if (stepId === "WE1mLm" || stepId === "WRZmJI") return false;
  switch (text) {
    case UIM_CONDITION: return isUltimate(player);
    case NOT_UIM_CONDITION: return !isUltimate(player);
    case HAS_SHARDS: return shards(player) > 0;
    case NO_SHARDS: return shards(player) <= 0;
    case BEFORE_BMR: return !questDone(player, "the_blood_moon_rises");
    case AFTER_BMR: return questDone(player, "the_blood_moon_rises");
    default: return null;
  }
}

/** The transcript's "how many" line has no input step after it: ask once it is read. */
function askHowMany(request) {
  if (!isNoranna(request.definition) || !String(request.text ?? "").includes(HOW_MANY)) return;
  // Closed first: the conversation's own end would otherwise close the number prompt with it.
  request.after = () => {
    request.player.getPacketSender().sendInterfaceRemoval();
    promptAmount(request.player);
  };
}

function gateStairs(event) {
  if ((event.object?.getId?.() ?? event.objectId) !== STAIRS_DOWN || questDone(event.player, "sins_of_the_father")) return;
  event.handled = true;
  event.player.sendMessage("You need to have completed Sins of the Father to enter the mine.");
}

function restore({ player }) {
  if (player.getAttribute(MET_ATTRIBUTE)) player.getPacketSender().sendVarbit(MET_VARBIT, 1);
}

module.exports = {
  name: "DaeyaltMine",
  description: "The Daeyalt essence mine under Darkmeyer: the stairs behind Sins of the Father and Noranna Tytanin converting shards.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    core = api.core;
    api.persistAttribute(MET_ATTRIBUTE, false);
    api.onBeforeObjectInteraction(gateStairs);
    api.onNpcInteraction(NAME, { "Convert-shards": offerConversion });
    api.onItemOnNpc(useShards);
    api.onNpcDialogueVariant(variantFor);
    api.onNpcDialogueCondition(answerCondition);
    api.onCustomEvent("npc-dialogue:line", askHowMany);
    api.onPlayerLogin(restore);
  },
};
