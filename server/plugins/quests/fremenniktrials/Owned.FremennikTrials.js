/** Whether a hand-out is the player's already, wherever they keep it: carried, worn, banked or lying where they dropped it. */
function ownsAnywhere(core, player, itemId) {
  return core.Bank.owns(player, itemId)
    || core.ItemOnGroundManager.ownedBy(player.getUsername()).some((lying) => lying.getItem().getId() === itemId);
}

module.exports = { ownsAnywhere };
