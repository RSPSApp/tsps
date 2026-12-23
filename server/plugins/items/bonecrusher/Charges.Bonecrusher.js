/**
 * Bonecrusher (https://oldschool.runescape.wiki/w/Bonecrusher), the hard Morytania diary's reward
 * from the ghost disciples (plugins/skills/ectofuntus/Disciples.Ectofuntus.js). Carried in the
 * inventory with charges and active, it crushes the bones a kill drops, one charge each, for half
 * their burying experience (all of it with the elite Morytania diary), and the Catacombs of
 * Kourend and a dragonbone necklace give back their Prayer restore as for burying. Bones dropped
 * noted and tertiary bones (long and curved) are left on the floor. See docs/prayer-bones.md.
 *
 * As captured (rsprox recording 1857, Leagues V):
 * - An ectotoken used on it adds all of them, 25 charges each: synth 1413 and "The bonecrusher has
 *   2,125 charges. It is active and ready to crush bones."
 * - Check: "The bonecrusher has no charges. It can be charged with ectotokens." or the line above.
 * - Activity: "The bonecrusher has been deactivated, and will not crush bones now." with synth 974,
 *   or "The bonecrusher is active and ready to crush bones." with synth 975.
 * - It crushes as the loot lands, and every hundredth charge says "Your bonecrusher has 5,700
 *   charges left." Charges aren't sent to the client.
 * Uncharge returns an ectotoken per 25 charges, keeps the rest, and answers with Check's line
 * (Wiki; the Uncharge sentence itself was not captured). Check while deactivated uses the
 * Activity line, because that sentence was not captured.
 * The necklace shares the charges but names itself in these lines, and has its own Check/Uncharge
 * (recordings 703, 1002448, 1000480, 1002616; docs/prayer-bones.md, "Bonecrusher necklace").
 * A PvM death keeps the bonecrusher beyond the usual items (Wiki: Items Kept on Death). A player
 * kill does not. The charges stay on the player either way.
 */
const CHARGES_ATTRIBUTE = "bonecrusher:charges";
const INACTIVE_ATTRIBUTE = "bonecrusher:inactive";

const CHARGES_PER_TOKEN = 25;
const MAX_CHARGES = 2147483647; // charges_bonecrusher_quantity, bits 0-30 of varp 4675
const CHARGE_SOUND = 1413;
const DEACTIVATE_SOUND = 974;
const ACTIVATE_SOUND = 975;

const BONECRUSHER = "bonecrusher";
const NECKLACE = "bonecrusher necklace";
const UNCHARGE_PROMPT = "<br>Would you like to uncharge it?";
const NO_ROOM = "You don't have enough inventory space."; // Ours: live's answer is not recorded

let api = null;
let core = null;

const charges = (player) => Number(player.getAttribute(CHARGES_ATTRIBUTE)) || 0;
const active = (player) => !player.getAttribute(INACTIVE_ATTRIBUTE);
const format = (count) => count.toLocaleString("en-GB");

function setCharges(player, count) {
  player.setAttribute(CHARGES_ATTRIBUTE, count);
}

/** What the lines call the item: the necklace by its own name. */
const nameOf = (itemId) => (itemId === core.ItemIdentifiers.BONECRUSHER_NECKLACE ? NECKLACE : BONECRUSHER);

/** Check's two sentences: the charges, and whether it crushes. */
function statusLines(player, name) {
  const count = charges(player);
  if (count <= 0) return [`The ${name} has no charges.`, "It can be charged with ectotokens."];
  return [`The ${name} has ${format(count)} charges.`, active(player)
    ? "It is active and ready to crush bones."
    : "It has been deactivated, and will not crush bones now."];
}

const status = (player, name) => statusLines(player, name).join(" ");

function check({ player, itemId }) {
  player.sendMessage(status(player, nameOf(itemId)));
}

function toggleActivity({ player, itemId }) {
  const name = nameOf(itemId);
  const activating = !active(player);
  player.setAttribute(INACTIVE_ATTRIBUTE, activating ? 0 : 1);
  player.sendMessage(activating
    ? `The ${name} is active and ready to crush bones.`
    : `The ${name} has been deactivated, and will not crush bones now.`);
  player.getPacketSender().sendSound(activating ? ACTIVATE_SOUND : DEACTIVATE_SOUND, 1, 0);
}

const refundableTokens = (player) => Math.floor(charges(player) / CHARGES_PER_TOKEN);

/** Gives an ectotoken back per 25 charges and keeps the rest; false when none are due or they don't fit. */
function refundTokens(player) {
  const tokens = refundableTokens(player);
  const inventory = player.getInventory();
  if (tokens <= 0 || inventory.getAddableAmount(new core.Item(core.ItemIdentifiers.ECTO_TOKEN, tokens)) < tokens) return false;
  inventory.adds(core.ItemIdentifiers.ECTO_TOKEN, tokens);
  setCharges(player, charges(player) - tokens * CHARGES_PER_TOKEN);
  return true;
}

function uncharge({ player }) {
  refundTokens(player);
  player.sendMessage(status(player, BONECRUSHER));
}

/** The necklace's uncharge: the tokens with synth 1413, and a box with the charges left. */
function unchargeNecklace({ player }) {
  if (refundableTokens(player) <= 0) {
    player.sendMessage(status(player, NECKLACE));
    return;
  }
  if (!refundTokens(player)) {
    player.sendMessage(NO_ROOM);
    return;
  }
  player.getPacketSender().sendSound(CHARGE_SOUND, 1, 0);
  const { DialogueChainBuilder, DoubleItemStatementDialogue, ItemIdentifiers } = core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new DoubleItemStatementDialogue(0, ItemIdentifiers.BONECRUSHER_NECKLACE, ItemIdentifiers.ECTO_TOKEN,
      `The ${NECKLACE} has ${format(charges(player))} charges left.`),
  ));
}

/** The necklace's inventory option: Check's line, then with charges a box of it and the offer to uncharge. */
function checkOrUncharge(event) {
  const { player, item } = event;
  check(event);
  if (charges(player) <= 0) return;
  const { DialogueChainBuilder, StatementDialogue, ActionDialogue } = core;
  const chain = new DialogueChainBuilder().add(new StatementDialogue(0, statusLines(player, NECKLACE).join("<br>")));
  // Ours: no offer when under 25 charges are left, as the Wiki says those can't be taken out.
  if (refundableTokens(player) > 0) {
    chain.add(new ActionDialogue(1, { execute: () => api.sendMultiChatboxPrompt(player, UNCHARGE_PROMPT,
      "Yes", () => { if (player.getInventory().getItems().includes(item)) unchargeNecklace({ player }); },
      "No", () => {}) }));
  }
  player.getDialogueManager().startDialogues(chain);
}

/** The item an ectotoken was used with, whichever was clicked first. */
function chargedItemId({ usedItemId, usedWithItemId }) {
  return usedItemId === core.ItemIdentifiers.ECTO_TOKEN ? usedWithItemId : usedItemId;
}

function charge(event) {
  const { player } = event;
  const inventory = player.getInventory();
  const room = Math.ceil((MAX_CHARGES - charges(player)) / CHARGES_PER_TOKEN);
  const tokens = Math.min(inventory.getAmount(core.ItemIdentifiers.ECTO_TOKEN), room);
  if (tokens <= 0) return;
  inventory.deleteNumber(core.ItemIdentifiers.ECTO_TOKEN, tokens);
  setCharges(player, Math.min(MAX_CHARGES, charges(player) + tokens * CHARGES_PER_TOKEN));
  player.sendMessage(status(player, nameOf(chargedItemId(event))));
  player.getPacketSender().sendSound(CHARGE_SOUND, 1, 0);
}

const WITHDRAWAL_CHARGES_ATTRIBUTE = "bonecrusher:withdrawal-charges";
const CONFIGURE_CHARGES_OP = 9; // bankmain item op, cache param 2257
const bankInteractions = new WeakMap();

/** Set by the Items Kept on Death screen while it is showing a player-kill preview. */
const PREVIEW_PVP_ATTRIBUTE = "items-kept-on-death:preview-pvp";

/**
 * Wiki: always kept on a PvM death. A player who damaged this death, or a player-kill preview,
 * leaves it to the ordinary keep count. A death to no player (`killer` null) is a PvM one whoever
 * hit them before (docs/items-kept-on-death.md, "Long after the last fight"), but for one that counts as PvP
 * (the Revenant Caves). An Ultimate Ironman keeps nothing.
 */
function keepOnPvmDeath(event) {
  if (event.item?.getId?.() !== core.ItemIdentifiers.BONECRUSHER) return;
  const player = event.player;
  if (!player || player.getAttribute(PREVIEW_PVP_ATTRIBUTE) === 1) return;
  const entries = player.__recentDeathDamagerEntries;
  if (event.killer !== null && Array.isArray(entries) && entries.length > 0) return;
  if (event.killer === null && core.PlayerDeathTask.costsAsPvp(player, null)) return;
  const query = { player, mode: null };
  api.emitCustomEvent("ironman:mode", query);
  if (query.mode !== "ultimate") event.keep = true;
}

function destroyed({ player, itemId }) {
  if (itemId !== core.ItemIdentifiers.BONECRUSHER) return;
  const tokens = Math.floor(charges(player) / CHARGES_PER_TOKEN);
  setCharges(player, 0);
  if (tokens > 0) core.ItemOnGroundManager.registers(player, new core.Item(core.ItemIdentifiers.ECTO_TOKEN, tokens));
}

function currentBankInteraction(saved) {
  return bankInteractions.get(saved.player) === saved && core.Bank.isOpen(saved.player) &&
    saved.player.getBank(saved.tab).getItems()[saved.slot] === saved.item &&
    saved.item.getId() === core.ItemIdentifiers.BONECRUSHER && saved.item.getAmount() > 0;
}

function configureCharges(event) {
  const { player, item, tab, slot, op } = event;
  if (op !== CONFIGURE_CHARGES_OP || item?.getId() !== core.ItemIdentifiers.BONECRUSHER) return;
  event.handled = true;
  if (!Number.isInteger(tab) || tab < 0 || tab >= core.Bank.BANK_SEARCH_TAB_INDEX || !Number.isInteger(slot) || slot < 0) return;
  const saved = { player, item, tab, slot };
  bankInteractions.set(player, saved);
  if (!currentBankInteraction(saved)) return;
  player.setEnteredAmountAction({
    acceptsZero: true,
    execute(amount) {
      if (!currentBankInteraction(saved) || !Number.isInteger(amount) || amount < 0 || amount > MAX_CHARGES) return;
      player.setAttribute(WITHDRAWAL_CHARGES_ATTRIBUTE, amount);
      bankInteractions.delete(player);
    },
  });
  player.getPacketSender().sendEnterAmountPrompt(`Set withdrawal charges (0 - ${format(MAX_CHARGES)}; 0 disables):`);
}

function withdrawn({ player, items }) {
  if (!core.Bank.isOpen(player) || !Array.isArray(items) ||
      !items.some(item => item?.getId() === core.ItemIdentifiers.BONECRUSHER &&
        player.getInventory().getItems().includes(item))) return;
  const wanted = player.getAttribute(WITHDRAWAL_CHARGES_ATTRIBUTE);
  if (!Number.isInteger(wanted) || wanted <= charges(player) || wanted > MAX_CHARGES) return;
  let needed = Math.ceil((wanted - charges(player)) / CHARGES_PER_TOKEN);
  let consumed = 0;
  for (let tab = 0; tab < core.Bank.BANK_SEARCH_TAB_INDEX && needed > 0; tab++) {
    const bank = player.getBank(tab);
    const available = Math.min(needed, bank.getAmount(core.ItemIdentifiers.ECTO_TOKEN));
    if (available <= 0) continue;
    bank.delete(core.ItemIdentifiers.ECTO_TOKEN, available);
    needed -= available;
    consumed += available;
  }
  if (consumed > 0) setCharges(player, Math.min(MAX_CHARGES, charges(player) + consumed * CHARGES_PER_TOKEN));
}

module.exports = function registerCharges(pluginApi) {
  api = pluginApi;
  core = api.core;
  api.persistAttribute(CHARGES_ATTRIBUTE, 0);
  api.persistAttribute(INACTIVE_ATTRIBUTE, 0);
  api.persistAttribute(WITHDRAWAL_CHARGES_ATTRIBUTE, 0);
  api.onItemAction("Bonecrusher", { Check: check, Activity: toggleActivity, Uncharge: uncharge });
  // Check/Uncharge is the inventory option; Check and Uncharge are the worn ones.
  api.onItemAction("Bonecrusher necklace", {
    "Check/Uncharge": checkOrUncharge, Check: check, Activity: toggleActivity, Uncharge: unchargeNecklace,
  });
  api.onItemOnItem("Ecto-token", "Bonecrusher", charge);
  api.onItemOnItem("Ecto-token", "Bonecrusher necklace", charge);
  api.onCustomEvent("destroy-item:destroyed", destroyed);
  api.onShouldKeepItemOnDeath(keepOnPvmDeath);
  api.onCustomEvent(core.Bank.ITEM_OP_EVENT, configureCharges);
  api.onCustomEvent(core.Bank.WITHDRAWN_ITEMS_EVENT, withdrawn);
};
module.exports.charges = charges;
module.exports.active = active;
module.exports.setCharges = setCharges;
module.exports.format = format;
