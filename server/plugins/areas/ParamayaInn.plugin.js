/**
 * Kaleb Paramaya sells dormitory tickets through his dialogue (Wiki: Transcript:Kaleb Paramaya):
 * one for 35 coins or five for 175. Emits "shop:purchase" as the Paramaya Inn shop, which league
 * tasks read ("Sleep in Paramaya Inn").
 */
const SHOP_ID = 1265;
/** Pay before the purchase message; suppress the later receive step. */
const BUYS = { "67RI_i": { amount: 1, price: 35 }, "g2RMkS": { amount: 5, price: 175 } };
const RECEIVE_STEPS = new Set(["T8GBSb", "-ftKwK"]);

let api;
let core;

function buy(event) {
  if (event.npcId !== core.NpcIdentifiers.KALEB_PARAMAYA) return;
  if (RECEIVE_STEPS.has(event.stepId)) { event.handled = true; return; }
  const deal = BUYS[event.stepId];
  if (!deal) return;
  const { player } = event;
  const inventory = player.getInventory();
  const ticket = core.ItemIdentifiers.PARAMAYA_TICKET;
  const coins = inventory.getAmount(core.ItemIdentifiers.COINS);
  if (coins < deal.price) {
    event.handled = true;
    event.end = true;
    player.getDialogueManager().startDialogues(new core.DialogueChainBuilder()
      .add(new core.NpcDialogue(0, event.npcId, "I'm afraid you do not have enough money for that, Bwana.")));
    return;
  }
  // Tickets don't stack; paying the last coins frees one slot.
  if (inventory.getFreeSlots() + (coins === deal.price ? 1 : 0) < deal.amount) {
    event.handled = true;
    event.end = true;
    player.sendMessage("You don't have enough inventory space.");
    return;
  }
  inventory.deleteNumber(core.ItemIdentifiers.COINS, deal.price);
  inventory.adds(ticket, deal.amount);
  api.emitCustomEvent("shop:purchase", { player, shopId: SHOP_ID, itemId: ticket, amount: deal.amount });
}

module.exports = {
  name: "ParamayaInn",
  description: "Kaleb Paramaya's dormitory tickets, bought through his dialogue.",
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    api.onCustomEvent("npc-dialogue:action", buy);
  },
};
