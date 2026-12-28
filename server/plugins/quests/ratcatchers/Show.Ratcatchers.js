/**
 * One of the quest's scenes at a time per player, from the click to the way back: its lock, the closed side tabs and
 * live's two view varbits. Whatever ends the scene (its last tick, a death, a logout, leaving it) hands them all back.
 *
 * Sources: the user's revision 243 recordings. The smoke closes the tabs with its first fade (1003249 ticks 4658-4679),
 * the rat charm with the pier (ticks 6524-6574); fov_clamp and draw_distance_max_override go with them.
 */
const FOV_CLAMP = 4606, DRAW_DISTANCE_OVERRIDE = 18141;

module.exports = function createShow(api, { Scenes }) {
  /** Player -> { closed, cleanup } while a scene of theirs is on. */
  const shows = new Map();
  const view = (player, on) => player.getPacketSender().sendVarbit(FOV_CLAMP, on ? 1 : 0).sendVarbit(DRAW_DISTANCE_OVERRIDE, on ? 1 : 0);

  function begin(player, cleanup = () => {}) {
    if (shows.has(player)) return false;
    shows.set(player, { closed: false, cleanup });
    return true;
  }

  function closeTabs(player) {
    const show = shows.get(player);
    if (!show || show.closed) return;
    show.closed = true;
    Scenes.hideTabs(player);
    view(player, true);
  }

  function finish(player, { logout = false } = {}) {
    const show = shows.get(player);
    if (!show) return;
    shows.delete(player);
    show.cleanup();
    if (!show.closed || logout) return;
    Scenes.restoreTabs(player);
    view(player, false);
  }

  /** A death before the scene has opened: nothing else would end it, and it must not open on the respawned player. */
  function died({ player }) {
    if (!shows.has(player) || Scenes.get(player)) return;
    Scenes.cancel(player);
    finish(player);
    Scenes.controls(player, false);
    Scenes.fade(player, false);
  }

  api.onCustomEvent("player:died", died);
  api.onPlayerLogout?.(({ player }) => finish(player, { logout: true }));
  return { begin, closeTabs, finish, on: (player) => shows.has(player), rules: { barsFollowers: true, allowSummonPet: false, beforeEnd: (player) => finish(player) } };
};
