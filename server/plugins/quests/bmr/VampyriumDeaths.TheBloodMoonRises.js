/**
 * The Blood Moon Rises: a death in Vampyrium during the quest, or in the Wyrd fight. The Wiki (The Blood Moon Rises, "Supplies and death
 * mechanics"): "you will respawn at predetermined checkpoints with all your items kept", while a Hardcore Ironman still
 * loses the status. It is an ordinary death otherwise: rsprox 239/4288 has the animation, then "Oh dear, you are dead!"
 * and the checkpoint four ticks later (ticks 18243-18247, 18926-18930 and 24572-24576; the Wyrd's 28012-28016).
 *
 * `inVampyrium(player)` says whether the quest has the player there, and `wake(player)` puts them at the checkpoint.
 * A kill by another player, on a world that has them, is that world's own death.
 */
module.exports = function registerVampyriumDeaths({ api, inVampyrium, wake }) {
  /** Judged as the killing blow lands: the scene the player died in may end before they wake. */
  const dying = new WeakSet();

  function keepItems(event) {
    const { player, killer } = event;
    dying.delete(player);
    if (killer && killer !== player || !inVampyrium(player)) return;
    dying.add(player);
    event.shouldDrop = false;
  }

  function dangerous(death) {
    if (dying.has(death.player)) death.dangerous = true;
  }

  function respawn(event) {
    if (!dying.delete(event.player) || event.handled) return;
    event.handled = true;
    wake(event.player);
  }

  /** The death stopped on an error: the checkpoint is still where they wake, unless they already had. */
  function failed(event) {
    if (dying.delete(event.player) && !event.handled && !event.hooksRan) {
      event.handled = true;
      wake(event.player);
    }
  }

  api.onShouldDropItemsOnDeath(keepItems);
  api.onCustomEvent("player:death-dangerous", dangerous);
  api.onPlayerDeath(respawn);
  api.onCustomEvent("player:death-failed", failed);
};
