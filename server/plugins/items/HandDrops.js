"use strict";

/**
 * Refuses a hand drop wherever `refusal(player)` gives a line to say. Destroy, death, an item that doesn't fit the
 * inventory and the like leave it alone.
 */
function refuseHandDrops(api, refusal) {
  const refuse = (player) => {
    const line = refusal(player);
    if (line) player.sendMessage(line);
    return !!line;
  };
  // On the click: some items answer their Drop before this policy hook would (Fluffs' kitten and the spooky chair follow,
  // nitroglycerin explodes).
  api.onCanUseItem((event) => {
    if (event.action === "action" && event.option?.toLowerCase() === "drop" && refuse(event.player)) event.allow = false;
  });
  // What isn't a Drop click but ends on the ground or a table: an animal's Release, an item used on a table. An answered
  // Destroy asks again with `dropToGround` false and leaves nothing.
  api.onItemDropPolicy((event) => {
    if (event.dropToGround !== false && refuse(event.player)) event.handled = true;
  });
}

module.exports = { refuseHandDrops };
