/**
 * A Hardcore Ironman has one life: a dangerous death makes them a standard Ironman, with the varbits the
 * captures show for a fallen Hardcore (ironman_hardcore_dead, ironman_downgradepermitted,
 * ironman_hardcore_downgradedate). A safe death (a minigame) changes nothing. A death that loses items is
 * dangerous, and so is one whose content says so (`player:death-dangerous`: the raids and the Gauntlet, which
 * take the items themselves). It listens on `player:died`, which every death reaches: `onPlayerDeath` stops at
 * the first handler that takes the respawn (Death's first-grave visit, the Colosseum's lobby). A logout that counts as a
 * death (`player:died-away`, at the next login: a fight in the Theatre of Blood or the Tombs of Amascut) is the same.
 */
const Common = require("./Common.Ironman");

/** The downgrade date counts days; RuneScape's day counter starts on 27 February 2002. */
const DAY_ZERO = Date.UTC(2002, 1, 27);

function death(event) {
  const { player, itemsLost, dangerous = itemsLost } = event;
  if (Common.modeOf(player) !== "hardcore" || dangerous === false) return;
  player.setAttribute(Common.HARDCORE_DEAD_ATTRIBUTE, Math.floor((Date.now() - DAY_ZERO) / 86400000));
  // Losing Hardcore status is mandatory even if the account cannot leave Ironman mode.
  if (Common.lockedModeOf(player)) player.setAttribute(Common.LOCKED_MODE_ATTRIBUTE, "ironman");
  Common.setMode(player, "ironman");
  Common.api.emitCustomEvent("persistence:save", { player, reason: "hardcore-death" });
  player.sendMessage(Common.message("hardcoreDeath"));
  Common.api.emitCustomEvent("ironman:hardcore-death", { player });
}

module.exports = function attach(api) {
  api.onCustomEvent("player:died", death);
  api.onCustomEvent("player:died-away", death);
};
