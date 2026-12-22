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

function hackSpar(event) {
  const { player, usedItemId, usedWithItemId } = event;
  const spar = isSpar(usedItemId) ? usedItemId : usedWithItemId;
  if (!isSpar(spar) || !isMachete(spar === usedItemId ? usedWithItemId : usedItemId)) return false;
  event.handled = true;
  const inventory = player.getInventory();
  inventory.delete(spar, 1);
  inventory.add(new Common.core.Item(Common.objId(Common.data.skewers.item), Common.data.skewers.perSpar));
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
  const inventory = player.getInventory();
  inventory.delete(stickId, 1);
  inventory.delete(carcassId, 1);
  inventory.add(new Common.core.Item(Common.objId(onShaft ? skewers.spiderOnShaft : skewers.spiderOnStick), 1));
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
