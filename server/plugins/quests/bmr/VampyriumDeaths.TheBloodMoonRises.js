/**
 * The Blood Moon Rises: a death in Vampyrium during the quest, or in the Wyrd fight. The Wiki (The Blood Moon Rises, "Supplies and death
 * mechanics"): "you will respawn at predetermined checkpoints with all your items kept", while a Hardcore Ironman still
 * loses the status. It is an ordinary death otherwise: rsprox 239/4288 has the animation, then "Oh dear, you are dead!"
 * and the checkpoint four ticks later (ticks 18243-18247, 18926-18930 and 24572-24576; the Wyrd's 28012-28016).
 *
 * `inVampyrium(player)` says whether the quest has the player there, and `wake(player)` puts them at the checkpoint.
 * A kill by another player, on a world that has them, is that world's own death.
 *
 * After the quest (`finished(player)`) a death there is an ordinary one, grave and all, a kill by a player too, but the
 * player wakes beside the portal outside the Vampyrium castle "instead of their regular respawn point" (Wiki, Vampyrium;
 * the tile as a recording of revision 243 has it). A game mode that takes the respawn first keeps it, as the lair does.
 */
module.exports = function registerVampyriumDeaths({ api, inVampyrium, wake, finished }) {
  const PORTAL = Object.freeze({ x: 2529, y: 7837, z: 0 });
  /** Judged as the killing blow lands: the scene the player died in may end before they wake. */
  const dying = new WeakSet();

  function keepItems(event) {
    const { player, killer, preview } = event;
    if (!preview) dying.delete(player);
    if (killer && killer !== player || !inVampyrium(player)) return;
    if (!preview) dying.add(player);
    event.shouldDrop = false;
  }

  /** `preview`: only the Items Kept on Death screen asks, and no death has marked the player. */
  function dangerous(death) {
    if (death.preview ? inVampyrium(death.player) : dying.has(death.player)) death.dangerous = true;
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

  /** `player:respawn`, before the player's own respawn point answers it; an escape crystal (`escape`) is no death. */
  function wakeByPortal(event) {
    const { player } = event;
    if (event.handled || event.escape || !player || !finished(player)) return;
    const area = { player, area: "vampyrium", inside: false };
    api.emitCustomEvent("food:area", area);
    if (!area.inside) return;
    player.moveTo(new api.core.Location(PORTAL.x, PORTAL.y, PORTAL.z));
    event.handled = true;
  }

  api.onShouldDropItemsOnDeath(keepItems);
  api.onCustomEvent("player:death-dangerous", dangerous);
  api.onPlayerDeath(respawn);
  api.onCustomEvent("player:respawn", wakeByPortal);
  api.onCustomEvent("player:death-failed", failed);
};
