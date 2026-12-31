"use strict";

/**
 * Handing a Gnome Restaurant order to its customer: the ordered dish used on the assigned
 * gnome, within the time limit and with the Aluft Aloft box in the inventory. Premade dishes
 * are refused, a wrong dish gives nothing, and a successful delivery pays the easy coin tip
 * or the hard item tip and moves the order's credits (Orders.GnomeRestaurant.js).
 *
 * Hard tip rates come from the wiki's drop-rate table. Rates the wiki leaves as
 * "Common/Uncommon/Rare" (runes, bolts, pure essence) are approximations, marked in the data.
 * Content may make the `unique` rows (the goggles and the scarf) commoner ("minigame:chance"
 * kind "unique"); the other rows then share what is left, so a tip is still one row.
 */

const Orders = require("./Orders.GnomeRestaurant");
const Talk = require("./Talk.GnomeRestaurant");
const LOOT_SOURCE = 8, LOOT_CATEGORY = 3;
const HAPPY = 567;
const ALUFT_PLAYER_HANDING_OVER = 4540;
const DATA = require("./data/gnome-restaurant-orders.json");

const PREMADE_IDS = new Set(DATA.premadeIds);
const DISH_IDS = new Set([...DATA.items.hard.map((item) => item.id), ...PREMADE_IDS]);

let api;
let core;
let COINS_ID;

function init(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  COINS_ID = core.ItemIdentifiers.COINS;
}

// --- Tips

function rollEasyTip(rng = Math.random) {
  const { coinTipMin: min, coinTipMax: max } = DATA.tiers.easy;
  return min + Math.floor(rng() * (max - min + 1));
}

function eligibleRewards(npcName) {
  return DATA.rewards.filter((entry) => !entry.only || entry.only.includes(npcName));
}

/** Each row's weight (its rate), the `unique` rows `uniqueMultiplier` times theirs at the others' expense. */
function tipWeights(entries, uniqueMultiplier) {
  const rates = entries.map((entry) => entry.rate[0] / entry.rate[1]);
  if (!(uniqueMultiplier > 1)) return rates;
  const total = rates.reduce((sum, rate) => sum + rate, 0);
  const unique = rates.reduce((sum, rate, index) => sum + (entries[index].unique ? rate : 0), 0);
  if (unique <= 0 || unique >= total) return rates;
  const raised = Math.min(total, unique * uniqueMultiplier);
  const common = (total - raised) / (total - unique);
  return rates.map((rate, index) => rate * (entries[index].unique ? raised / unique : common));
}

function rollHardReward(npcName, rng = Math.random, uniqueMultiplier = 1) {
  const entries = eligibleRewards(npcName);
  const weights = tipWeights(entries, uniqueMultiplier);
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let roll = rng() * total;
  let chosen = entries[entries.length - 1];
  for (const [index, entry] of entries.entries()) {
    roll -= weights[index];
    if (roll < 0) {
      chosen = entry;
      break;
    }
  }
  const items = chosen.items.map((item) => ({
    id: item.id,
    name: item.name,
    amount: item.min + Math.floor(rng() * (item.max - item.min + 1)),
  }));
  return { items, rate: chosen.rate, only: chosen.only };
}

function giveTip(player, session) {
  const inventory = player.getInventory();
  if (session.tier === "easy") {
    const coins = rollEasyTip();
    // A coin stack near the cap keeps what fits; the rest lands under the player.
    inventory.forceAdd(player, new core.Item(COINS_ID, coins));
    player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, `${session.npcName} gives you some coins as a tip.`);
    api.emitCustomEvent("loot-tracker:add", { player, source: LOOT_SOURCE, category: LOOT_CATEGORY, items: [[COINS_ID, coins]] });
    return;
  }
  const unique = { player, minigame: "gnome-restaurant", kind: "unique", multiplier: 1 };
  api.emitCustomEvent("minigame:chance", unique);
  const reward = rollHardReward(session.npcName, Math.random, Math.max(1, Number(unique.multiplier) || 1));
  for (const item of reward.items) {
    // Several rows are unnoted and many (pure essence is 51-97): what has no slot lands under the player.
    inventory.forceAdd(player, new core.Item(item.id, item.amount));
    api.emitCustomEvent("collection-log:obtain", { player, itemId: item.id, amount: item.amount });
  }
  player.sendMessage("You are given a tip for your delivery.");
}

// --- Delivering

function npcNameOf(event) {
  return event.target?.getCurrentDefinition?.(event.player)?.getName?.()
    ?? event.definition?.getName?.()
    ?? core.NpcDefinition?.forId?.(event.npcId)?.getName?.();
}

function deliver(event) {
  const session = Orders.sessionOf(event.player);
  if (!session) return;
  if (Talk.waiting.has(event.player) || !DISH_IDS.has(event.itemId)) return;
  if (npcNameOf(event) !== session.npcName) return;
  event.handled = true;
  if (Date.now() >= session.deadline) {
    Orders.expire(event.player, session);
    return;
  }
  const inventory = event.player.getInventory();
  if (event.itemId !== session.itemId) {
    event.player.sendMessage(PREMADE_IDS.has(event.itemId)
      ? "Premade dishes will not do, I'm afraid."
      : `You don't appear to have brought the correct food for ${session.npcName}.`);
    return;
  }
  if (!inventory.contains(Orders.boxId())) {
    event.player.sendMessage("You need your Aluft Aloft box to hand in a delivery.");
    return;
  }
  if (event.slot != null) {
    if (inventory.getItems()[event.slot]?.getId() !== session.itemId) return;
    inventory.deleteAtSlot(event.slot);
  } else inventory.deleteNumber(session.itemId, 1);
  inventory.deleteNumber(Orders.boxId(), 1);
  pay(event.player, session, false);
}

function pay(player, session, talked) {
  const { tokens, after } = Orders.completeDelivery(player, session);
  if (!talked) player.sendMessage(`You hand over your delivery of ${session.itemName} to ${session.npcName}.`);
  giveTip(player, session);
  if (tokens > 0) player.sendMessage("You've earned a reward token for your deliveries!");
  api.emitCustomEvent("gnome-restaurant:delivered", { player, tier: session.tier });
  return after;
}

function credits(player, count) {
  const amount = count === 1 ? "one credit" : `${count} credits`;
  const items = Orders.tokenItems(player);
  const detail = items ? `You may get ${items} pieces of gnome food delivered to you.`
    : "You are not eligible to get gnome food delivered to you yet.";
  Talk.line(player, new core.StatementDialogue(0, `You have ${amount} towards your free delivery token. ${detail}`));
}

// A matching item elsewhere in the bag cannot stand in for either offered object.
function held(inventory, id) {
  const slot = inventory.getSlotForItemId(id);
  if (slot < 0) return;
  const item = inventory.getItems()[slot];
  return { slot, present: () => inventory.getItems()[slot] === item && item.getId() === id && item.getAmount() === 1 };
}

function talk(event) {
  const { player, npc, definition, clickType } = event;
  const session = Orders.sessionOf(player);
  if (!session || definition?.getActions()?.[clickType - 1] !== "Talk-to" || npcNameOf(event) !== session.npcName) return;
  const inv = player.getInventory();
  const dish = held(inv, session.itemId), box = held(inv, Orders.boxId());
  if (!box) return;
  event.handled = true;
  if (Date.now() >= session.deadline) return Orders.expire(player, session);
  if (!dish) {
    const text = DATA.premadeIds.some(id => inv.contains(id))
      ? "Premade dishes will not do I'm afraid. Only hand made Gnome Cuisine is good enough for customers of Aluft Aloft."
      : `Although you have found your customer you don't appear to have brought the correct food with you! You need a ${session.itemName.toLowerCase()}!`;
    return Talk.line(player, new core.StatementDialogue(0, text));
  }
  const text = `You hand over your delivery of a ${session.itemName.toLowerCase()} to ${session.npcName}`;
  function ready() {
    if (Orders.sessionOf(player) !== session || !dish.present() || !box.present() ||
        !npc.isRegistered() || npc.getCurrentDefinition(player)?.getName() !== session.npcName ||
        !npc.getLocation().isWithinDistance(player.getLocation(), 1)) return false;
    if (Date.now() < session.deadline) return true;
    Orders.expire(player, session);
    return false;
  }
  function finish() {
    if (!ready()) return;
    inv.deleteAtSlot(dish.slot, 1, false);
    inv.deleteAtSlot(box.slot);
    const count = pay(player, session, true);
    if (npc.getId() === core.NpcIdentifiers.FROONO) {
      const thanks = new core.NpcDialogue(0, npc.getId(), "Hee Hee Hee. It worked! Thanks mister.", "Froono", HAPPY);
      Talk.line(player, thanks, () => credits(player, count));
    } else credits(player, count);
  }
  Talk.line(player, new core.StatementDialogue(0, text), () => {
    if (Talk.waiting.has(player) || !ready()) return;
    player.performAnimation(new core.Animation(ALUFT_PLAYER_HANDING_OVER));
    Talk.delay(player, 1, finish);
  });
}

function attach(pluginApi) {
  init(pluginApi);
  pluginApi.onItemOnNpc(deliver);
  pluginApi.onBeforeNpcInteraction(talk);
}

module.exports = attach;
Object.assign(module.exports, {
  _test: {
    init,
    deliver,
    rollEasyTip,
    rollHardReward,
    giveTip,
    eligibleRewards,
    npcNameOf,
  },
});
