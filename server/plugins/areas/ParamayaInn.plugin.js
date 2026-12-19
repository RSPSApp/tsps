/**
 * Kaleb Paramaya sells dormitory tickets through his dialogue (Wiki: Transcript:Kaleb Paramaya):
 * one for 35 coins or five for 175. The ticket is spent at the dormitory ladder upstairs
 * (paramayaladderup): live takes it and climbs the player up ("The barman takes your ticket and
 * allows you up to the dormitory.", rsprox 242/930036 ticks 6171-6175 on a normal world; 237/01102
 * and 227/00090 in Leagues, where that is when "Sleep in Paramaya Inn" is awarded). Emits
 * "paramaya-inn:dormitory-entered" { player } then, which league tasks read.
 */
const LADDER = "paramayaladderup";
const ENTERED = "The barman takes your ticket and allows you up to the dormitory.";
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
}

/** Ladders' "does anyone own this?": with a ticket the barman takes it and the climb is the dormitory's. */
function claimLadder(request) {
  const { player } = request;
  if (request.handled || request.objectId !== core.CacheDefinitions.getLocId(LADDER)) return;
  const inventory = player.getInventory();
  const ticket = core.ItemIdentifiers.PARAMAYA_TICKET;
  // Mid-climb or without a ticket, nothing is taken; the ladder's own answer stands.
  if (player.getMovementQueue().isMovementBlocked() || !inventory.contains(ticket)) return;
  request.handled = true;
  const here = player.getLocation();
  inventory.delete(ticket, 1);
  api.emitCustomEvent("paramaya-inn:dormitory-entered", { player });
  api.emitCustomEvent("ladders:climbUp", {
    player,
    destination: new core.Location(here.getX(), here.getY(), here.getZ() + 1),
    onArrival: () => player.getDialogueManager().startDialogues(new core.DialogueChainBuilder()
      .add(new core.ItemStatementDialogue(0, ticket, ENTERED))
      .add(new core.EndDialogue(1))),
  });
}

module.exports = {
  name: "ParamayaInn",
  description: "Kaleb Paramaya's dormitory tickets, bought through his dialogue and spent at the dormitory ladder.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    api.onCustomEvent("npc-dialogue:action", buy);
    api.onCustomEvent("ladders:climb", claimLadder);
  },
};
