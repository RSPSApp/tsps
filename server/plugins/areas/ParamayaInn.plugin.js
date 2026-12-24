/**
 * Kaleb Paramaya sells drinks and dormitory tickets through his dialogue (Wiki: Transcript:Kaleb
 * Paramaya): a jug of wine for 1 coin, two beers for 2 (rsprox 242/930036 tick 6154), a ticket for 35
 * or five for 175. Coins and goods change hands as the item box opens; without the room he says so
 * (227/00090 ticks 3650 and 3655). The ticket is spent at the dormitory ladder upstairs
 * (paramayaladderup): live takes it and climbs the player up ("The barman takes your ticket and
 * allows you up to the dormitory.", rsprox 242/930036 ticks 6171-6175 on a normal world; 237/01102
 * and 227/00090 in Leagues, where that is when "Sleep in Paramaya Inn" is awarded). Emits
 * "paramaya-inn:dormitory-entered" { player } then, which league tasks read.
 */
const LADDER = "paramayaladderup";
const ENTERED = "The barman takes your ticket and allows you up to the dormitory.";
/** Pay before the purchase message; suppress the later receive step. */
const BUYS = {
  xtNKaV: { item: "JUG_OF_WINE", amount: 1, price: 1 },
  qm7HaA: { item: "BEER", amount: 2, price: 2 },
  "67RI_i": { item: "PARAMAYA_TICKET", amount: 1, price: 35 },
  g2RMkS: { item: "PARAMAYA_TICKET", amount: 5, price: 175 },
};
const RECEIVE_STEPS = new Set(["2gLQXa", "3cklpM", "T8GBSb", "-ftKwK"]);
/** Each sale is in his menu twice, for a player with the coins and for one without: option condition -> price. */
const AFFORDS = { LnZgcy: 1, Sc7hvw: 2, Nimksb: 35, Ou8Hs9: 175 };
const CANNOT_AFFORD = { lXXWQ3: 1, tu3udN: 2, WzTTZO: 35, k0YOG4: 175 };

let api;
let core;

function answerCondition({ player, stepId }) {
  const price = AFFORDS[stepId] ?? CANNOT_AFFORD[stepId];
  if (!player || price === undefined) return null;
  return (player.getInventory().getAmount(core.ItemIdentifiers.COINS) >= price) === (stepId in AFFORDS);
}

function refuse(event, line) {
  event.handled = true;
  event.end = true;
  event.player.getDialogueManager().startDialogues(new core.DialogueChainBuilder()
    .add(new core.NpcDialogue(0, event.npcId, line)));
}

function buy(event) {
  if (event.npcId !== core.NpcIdentifiers.KALEB_PARAMAYA) return;
  if (RECEIVE_STEPS.has(event.stepId)) { event.handled = true; return; }
  const deal = BUYS[event.stepId];
  if (!deal) return;
  const { player } = event;
  const inventory = player.getInventory();
  const item = core.ItemIdentifiers[deal.item];
  const coins = inventory.getAmount(core.ItemIdentifiers.COINS);
  if (coins < deal.price) return refuse(event, "I'm afraid you do not have enough money for that, Bwana.");
  // Nothing he sells stacks; paying the last coins frees one slot.
  if (inventory.getFreeSlots() + (coins === deal.price ? 1 : 0) < deal.amount) {
    return refuse(event, "I'm afraid you do not have space for that, Bwana.");
  }
  inventory.deleteNumber(core.ItemIdentifiers.COINS, deal.price);
  inventory.adds(item, deal.amount);
  event.box = { items: [item] };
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
  description: "Kaleb Paramaya's drinks and dormitory tickets, bought through his dialogue, and the tickets spent at the dormitory ladder.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    api.onNpcDialogueCondition(answerCondition);
    api.onCustomEvent("npc-dialogue:action", buy);
    api.onCustomEvent("ladders:climb", claimLadder);
  },
};
