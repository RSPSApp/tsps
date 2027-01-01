/**
 * Tai Bwo Wannai Cleanup: skewer sticks and spiders on sticks (rsprox 227/01858). A machete on a
 * thatching spar hacks it into 5 skewer sticks ("You hack the spar into skewers.", the
 * prepare-wood animation and sound). A spider carcass on a skewer stick makes a raw spider on
 * stick; an arrow shaft is the Wiki's alternative and makes a raw spider on shaft instead
 * (https://oldschool.runescape.wiki/w/Spider_carcass, Spider on shaft (raw)). The Wiki shows the
 * same 1-tick "Spider_to_stick" animation for both; the sound is the stick recording's (1280),
 * assumed for the shaft, which has no recording.
 */
const Common = require("./Common.TaiBwoWannaiCleanup");

function isSpar(id) {
  return Common.data.spars.some((spar) => Common.objId(spar.item) === id);
}

function isMachete(id) {
  return Common.data.machetes.some((machete) => Common.objId(machete.item) === id);
}

// Plan with the slots the recipe frees. A full bag can still fit the result,
// but a nearly full stack must never take just part of a spar's five sticks.
function craft(player, inputs, output) {
  if (player.isLeavingWorld?.()) return false;
  const inventory = player.getInventory();
  const preview = new Common.core.Inventory(player).setItems(inventory.getCopiedItems());
  const slots = inputs.map(id => inventory.getSlotForItemId(id));
  if (slots.some(slot => slot < 0)) return false;
  for (const slot of slots) preview.deleteAtSlot(slot, 1, false);
  if (preview.getAddableAmount(output) < output.getAmount()) {
    player.sendMessage(Common.message("noRoom"));
    return false;
  }
  for (const slot of slots) inventory.deleteAtSlot(slot, 1, false);
  inventory.add(output);
  return true;
}

function hackSpar(event) {
  const { player, usedItemId, usedWithItemId } = event;
  const spar = isSpar(usedItemId) ? usedItemId : usedWithItemId;
  if (!isSpar(spar) || !isMachete(spar === usedItemId ? usedWithItemId : usedItemId)) return false;
  event.handled = true;
  const { skewers } = Common.data;
  const tool = spar === usedItemId ? usedWithItemId : usedItemId;
  if (!player.getInventory().contains(tool) ||
      !craft(player, [spar], new Common.core.Item(Common.objId(skewers.item), skewers.perSpar))) return true;
  Common.animate(player, "prepare", 30);
  Common.sound(player, Common.data.sounds.prepare, 30);
  Common.spam(player, Common.message("skewers"));
  return true;
}

function skewerSpider(event) {
  const { player, usedItemId, usedWithItemId } = event;
  const { skewers } = Common.data;
  // An arrow shaft is the alternative to a skewer stick, and makes the same spider on shaft the
  // shaft is cooked on; either way the carcass is the other item.
  const shaftId = Common.objId(skewers.shaft);
  const onShaft = usedItemId === shaftId || usedWithItemId === shaftId;
  const stickId = onShaft ? shaftId : Common.objId(skewers.item);
  const carcassId = usedItemId === stickId ? usedWithItemId : usedItemId;
  if (carcassId !== Common.objId(skewers.carcass)) return false;
  event.handled = true;
  const output = Common.objId(onShaft ? skewers.spiderOnShaft : skewers.spiderOnStick);
  if (!craft(player, [stickId, carcassId], new Common.core.Item(output, 1))) return true;
  Common.animate(player, "spiderOnStick");
  Common.sound(player, Common.data.sounds.spiderOnStick);
  return true;
}

function attachSkewers(api) {
  const name = (obj) => Common.core.CacheDefinitions.getItem(Common.objId(obj)).name;
  for (const spar of Common.data.spars) {
    for (const machete of Common.data.machetes) api.onItemOnItem(name(machete.item), name(spar.item), hackSpar);
  }
  api.onItemOnItem(name(Common.data.skewers.item), name(Common.data.skewers.carcass), skewerSpider, { noted: false });
  api.onItemOnItem(name(Common.data.skewers.shaft), name(Common.data.skewers.carcass), skewerSpider, { noted: false });
}

module.exports = { attachSkewers, hackSpar, skewerSpider };
