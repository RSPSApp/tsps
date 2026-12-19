/** Ancient artefacts: Wiki Ancient artefacts / Emblem Trader. Coin values are standard.
 * The cave trader exchanges on this world, following this server's existing all-world Bounty Hunter model.
 */
const Revenants = require("./Common.Revenants");
const { ITEMS, inCaves } = require("./Data.Revenants");
const VALUES = [
  ["ANCIENT_EMBLEM", "Ancient emblem", 500000],
  ["ANCIENT_TOTEM", "Ancient totem", 1000000],
  ["ANCIENT_STATUETTE", "Ancient statuette", 2000000],
  ["ANCIENT_MEDALLION", "Ancient medallion", 4000000],
  ["ANCIENT_EFFIGY", "Ancient effigy", 8000000],
  ["ANCIENT_RELIC", "Ancient relic", 16000000],
];
let api;

function recipe(id, notes = false) {
  for (const [key, name, coins] of VALUES) {
    const base = api.core.ItemIdentifiers[key];
    if (id === base || (notes && id === api.core.ItemDefinition.forId(base).getNoteId())) return { base, name, coins };
  }
  return null;
}

function confirm(player, question, action) {
  let resolved = false;
  api.sendMultiChatboxPrompt(player, question,
    "Yes.", () => { if (resolved) return; resolved = true; action(); },
    "No.", () => { resolved = true; player.getPacketSender().sendInterfaceRemoval(); });
}

function dismantle(event) {
  const { player } = event;
  const chisel = api.core.ItemIdentifiers.CHISEL;
  const id = event.usedItemId === chisel ? event.usedWithItemId : event.usedItemId;
  const entry = recipe(id);
  if (!entry) return;
  const slot = event.usedItemId === chisel ? event.usedWithItemSlot : event.usedItemSlot;
  const amount = entry.coins / 500;
  event.handled = true;
  confirm(player, `Break your ${entry.name.toLowerCase()} into ${amount.toLocaleString("en-US")} revenant ether?`, () => {
    if (!player.getInventory().contains(chisel)) return;
    if (Revenants.exchangeForStack(player, [{ slot, id, amount: 1 }], ITEMS.ETHER, amount)) {
      player.sendMessage(`You break the ${entry.name.toLowerCase()} into ${amount.toLocaleString("en-US")} revenant ether.`);
      player.getPacketSender().sendInterfaceRemoval();
    }
  });
  return true;
}

function isCaveTrader(player, npc) {
  return npc?.getId?.() === api.core.NpcIdentifiers.EMBLEM_TRADER && inCaves(npc.getLocation())
    && inCaves(player.getLocation()) && player.getLocation().isWithinDistance(npc.getLocation(), 3);
}

function carried(player, onlySlot = null) {
  const inputs = [];
  let coins = 0;
  player.getInventory().getItems().forEach((item, slot) => {
    if (onlySlot !== null && slot !== onlySlot) return;
    const entry = recipe(item.getId(), true);
    if (!entry || item.getAmount() <= 0) return;
    inputs.push({ slot, id: item.getId(), amount: item.getAmount() });
    coins += entry.coins * item.getAmount();
  });
  return { inputs, coins };
}

function offer(player, npc, onlySlot = null) {
  if (!isCaveTrader(player, npc)) return false;
  const quoted = carried(player, onlySlot);
  if (!quoted.inputs.length) {
    player.sendMessage("You don't have any ancient artefacts to exchange.");
    return true;
  }
  if (!Number.isSafeInteger(quoted.coins) || quoted.coins > 2147483647) {
    player.sendMessage("Please bring fewer artefacts; that exchange exceeds the maximum coin stack.");
    return true;
  }
  const fingerprint = JSON.stringify(quoted);
  confirm(player, `Exchange these artefacts for ${quoted.coins.toLocaleString("en-US")} coins?`, () => {
    if (!isCaveTrader(player, npc)) return;
    if (JSON.stringify(carried(player, onlySlot)) !== fingerprint) {
      player.sendMessage("Your artefacts have changed. Please speak to the trader again.");
      return;
    }
    if (Revenants.exchangeForStack(player, quoted.inputs, ITEMS.COINS, quoted.coins)) {
      player.sendMessage(`The Emblem Trader gives you ${quoted.coins.toLocaleString("en-US")} coins.`);
      player.getPacketSender().sendInterfaceRemoval();
      // Each artefact handed over, a note as the item it stands for (a league's "Trade With the Emblem Trader").
      for (const input of quoted.inputs) api.emitCustomEvent("emblem-trader:artefact-sold", { player, itemId: recipe(input.id, true).base });
    }
  });
  return true;
}

function talk(event) {
  if (!isCaveTrader(event.player, event.npc) || !carried(event.player).inputs.length) return false;
  event.handled = true;
  return offer(event.player, event.npc);
}

function useOnTrader(event) {
  if (!recipe(event.itemId, true) || !isCaveTrader(event.player, event.target)) return;
  event.handled = true;
  return offer(event.player, event.target, event.slot);
}

module.exports = function attachArtefacts(pluginApi) {
  api = pluginApi;
  for (const [, name] of VALUES) api.onItemOnItem("Chisel", name, dismantle);
  api.onNpcInteraction("Emblem Trader", { "Talk-to": talk });
  api.onItemOnNpc(useOnTrader);
};
Object.assign(module.exports, { VALUES, recipe, dismantle, talk, useOnTrader, offer });
