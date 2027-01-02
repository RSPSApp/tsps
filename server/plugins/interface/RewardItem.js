/**
 * The lamp or tome a skill chooser (XpReward.plugin.js) was opened with. The pack can be rearranged while the chooser is up:
 * the clicked copy pays from whatever slot it has been dragged to, and another copy never pays for it.
 *
 * The slot it is in now, or -1 once it is gone (dropped, used up, turned into something else).
 */
function rewardSlot(player, item, itemId) {
  if (!item || item.getId() !== itemId) return -1;
  return player.getInventory().getItems().indexOf(item);
}

module.exports = { rewardSlot };
