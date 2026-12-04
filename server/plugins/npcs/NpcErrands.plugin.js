/**
 * Small NPC hand-overs whose Wiki transcripts had no effect: Arnold Lydspor's cabbage, Camarst's
 * beer and Franklin Caranos buying iron sheets (20 coins each, Wiki; SwanSong.Quest picks the
 * dialogue). Each emits "npc-errand:done" { player, errand, amount }, once per item sold. The Path
 * of Glouphrie emits "longramble-fed" for its own trade.
 */
const ARNOLD = { step: "_sNVIa", npc: "Arnold Lydspor" };
const BEER_PAID = { step: "pqvEAf", npc: "Camarst", price: 2 };
const SHEETS_SOLD = { step: "D7uyIe", npc: "Franklin Caranos", price: 20 };

const ITEM = { cabbage: 1965, beer: 1917, coins: 995, ironSheet: 7941 };
const MAX_STACK = 2147483647;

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
    const coins = inventory.getAmount(ITEM.coins);
    if (coins < BEER_PAID.price) return;
    // Paying the last coins frees their slot; otherwise the beer needs one before the coins go.
    if (coins > BEER_PAID.price && inventory.getFreeSlots() < 1) {
      player.sendMessage("You don't have enough inventory space.");
      return;
    }
    inventory.deleteNumber(ITEM.coins, BEER_PAID.price);
    give(player, ITEM.beer);
    done(player, "old-nite-drink");
  } else if (is(SHEETS_SOLD)) {
    const count = inventory.getAmount(ITEM.ironSheet);
    if (count < 1) return;
    if (inventory.getAmount(ITEM.coins) + count * SHEETS_SOLD.price > MAX_STACK) return;
    inventory.deleteNumber(ITEM.ironSheet, count);
    give(player, ITEM.coins, count * SHEETS_SOLD.price);
    for (let i = 0; i < count; i++) done(player, "iron-sheet-sold");
  }
}

/** The transcripts' prose conditions, by step id. */
function answerCondition({ player, stepId }) {
  const held = (itemId) => player.getInventory().getAmount(itemId);
  switch (stepId) {
    case "6T5JIE": return held(ITEM.coins) < BEER_PAID.price; // Camarst: not enough
    case "NJjE_l": return held(ITEM.coins) >= BEER_PAID.price;
    case "xcSwA6": return held(ITEM.ironSheet) === 1; // Franklin: one sheet
    case "XbQ_-C": return held(ITEM.ironSheet) > 1;
    default: return null;
  }
}

module.exports = {
  name: "NpcErrands",
  description: "Arnold's cabbage, Camarst's beer and Franklin's iron sheet sales.",
  register(pluginApi) {
    api = pluginApi;
    api.onCustomEvent("npc-dialogue:action", onDialogueAction);
    api.onNpcDialogueCondition(answerCondition);
  },
};
