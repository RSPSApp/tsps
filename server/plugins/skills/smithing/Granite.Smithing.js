/**
 * Granite cannonballs (Wiki: Granite cannonball, Granite dust): granite dust used on steel cannonballs, or the other
 * way round, one of each a ball, at 50 Smithing (boostable), with no tool, time or experience. "A message asks how many
 * the player would like to make. The stack of granite cannonballs is made instantly regardless of quantity", so the
 * amount is typed rather than picked from the make-X menu, which stops at 28. The prompt's words and the level refusal
 * are ours.
 */
const Core = require("./Core.Smithing");
const { smithingLevel, messageBox, plainAmount, takePlain } = require("./Common.Smithing");

const LEVEL = 50;
const AMOUNT_PROMPT = "How many would you like to make?";
/** Wiki: Granite cannonball (Granite dust's page has "to your cannonballs."). */
const MADE = "You apply a thick coating of granite dust to your steel cannonballs.";
/** Wiki: Granite dust. Live's own line, typo and all. */
const ONLY_STEEL = "Granite dust can will only stick to steel cannonballs!";

function most(player) {
  const { GRANITE_DUST, STEEL_CANNONBALL } = Core.ItemIdentifiers;
  return Math.min(plainAmount(player.getInventory(), GRANITE_DUST), plainAmount(player.getInventory(), STEEL_CANNONBALL));
}

function coat(player, amount) {
  const { GRANITE_DUST, STEEL_CANNONBALL, GRANITE_CANNONBALL } = Core.ItemIdentifiers;
  const inventory = player.getInventory();
  // Never more than fit: the dust and the balls may both leave a stack behind.
  const balls = new Core.Item(GRANITE_CANNONBALL, Math.min(Math.trunc(Number(amount)) || 0, most(player)));
  if (balls.getAmount() <= 0 || smithingLevel(player) < LEVEL) return;
  const after = new Core.Inventory(player).setItems(inventory.getCopiedItems());
  for (const id of [GRANITE_DUST, STEEL_CANNONBALL]) takePlain(after, id, balls.getAmount(), false);
  if (after.getAddableAmount(balls) < balls.getAmount()) {
    player.sendMessage("You don't have enough inventory space.");
    return;
  }
  for (const id of [GRANITE_DUST, STEEL_CANNONBALL]) takePlain(inventory, id, balls.getAmount(), false);
  inventory.addItem(balls);
  player.sendMessage(MADE);
}

function useDust(event) {
  const { player } = event;
  // Nothing to coat (a free world, or only restricted copies): the usual answer.
  if (!Core.WorldDefinition.isMembersWorld() || most(player) <= 0) return false;
  event.handled = true;
  if (smithingLevel(player) < LEVEL) {
    messageBox(player, `You need a Smithing level of ${LEVEL} to make that.`);
    return true;
  }
  if (most(player) === 1) {
    coat(player, 1);
    return true;
  }
  player.setEnteredAmountAction({ execute: (amount) => coat(player, amount) });
  player.getPacketSender().sendEnterAmountPrompt(AMOUNT_PROMPT);
  return true;
}

function refuseDust(event) {
  event.handled = true;
  event.player.sendMessage(ONLY_STEEL);
}

module.exports = function attach(api) {
  api.onItemOnItem("Granite dust", "Steel cannonball", useDust, { noted: false });
  for (const metal of ["Bronze", "Iron", "Mithril", "Adamant", "Rune", "Dragon"]) {
    api.onItemOnItem("Granite dust", `${metal} cannonball`, refuseDust, { noted: false });
  }
};
