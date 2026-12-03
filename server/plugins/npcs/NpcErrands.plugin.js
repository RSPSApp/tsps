/**
 * Small NPC hand-overs whose Wiki transcripts had no effect: Arnold Lydspor's cabbage, Camarst's
 * beer, Franklin Caranos buying iron sheets (20 coins each, Wiki) and Longramble taking tangled
 * toad's legs for a mint cake. Each emits "npc-errand:done" { player, errand, amount }, once per
 * item sold.
 */
const ARNOLD = { step: "_sNVIa", npc: "Arnold Lydspor" };
const BEER_PAID = { step: "pqvEAf", npc: "Camarst", price: 2 };
const SHEETS_SOLD = { step: "D7uyIe", npc: "Franklin Caranos", price: 20 };

const ITEM = { cabbage: 1965, beer: 1917, coins: 995, ironSheet: 7941, toadLegs: 2187, mintCake: 9475 };
const LONGRAMBLE = 12466;

let api;

function done(player, errand) {
  api.emitCustomEvent("npc-errand:done", { player, errand });
}

function give(player, itemId, amount = 1) {
  player.getInventory().adds(itemId, amount);
}

function onDialogueAction(event) {
  const { player, stepId, definition } = event;
  const is = (errand) => stepId === errand.step && definition?.name === errand.npc;
  const inventory = player?.getInventory?.();
  if (is(ARNOLD)) {
    if (inventory.getFreeSlots() < 1) return;
    give(player, ITEM.cabbage);
    done(player, "arnold-gift");
  } else if (is(BEER_PAID)) {
    if (inventory.getAmount(ITEM.coins) < BEER_PAID.price) return;
    inventory.deleteNumber(ITEM.coins, BEER_PAID.price);
    give(player, ITEM.beer);
    done(player, "old-nite-drink");
  } else if (is(SHEETS_SOLD)) {
    const count = inventory.getAmount(ITEM.ironSheet);
    if (count < 1) return;
    inventory.deleteNumber(ITEM.ironSheet, count);
    give(player, ITEM.coins, count * SHEETS_SOLD.price);
    for (let i = 0; i < count; i++) done(player, "iron-sheet-sold");
  }
}

function giveLegs(event) {
  const { player, npcId } = event;
  if (event.itemId !== ITEM.toadLegs || npcId !== LONGRAMBLE) return;
  event.handled = true;
  player.getInventory().deleteNumber(ITEM.toadLegs, 1);
  give(player, ITEM.mintCake);
  api.emitCustomEvent("npc-dialogue:start", { player, npcId, variant: "standard-dialogue-when-delivering-a-tangled-toad-s-legs", handled: false });
  done(player, "longramble-fed");
}

module.exports = {
  name: "NpcErrands",
  description: "Arnold's cabbage, Camarst's beer, Franklin's iron sheet sales and Longramble's toad legs.",
  register(pluginApi) {
    api = pluginApi;
    api.onCustomEvent("npc-dialogue:action", onDialogueAction);
    api.onItemOnNpc(giveLegs);
  },
};
