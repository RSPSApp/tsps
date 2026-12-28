/**
 * Searching one of the Observatory dungeon's chests: the look, `busy` (12393) a tick later, and what is inside a tick after
 * that (rsprox.com 6fda120df59944eb819955286a075c63 t741-743).
 *
 * Ours (no public recording): a second search does nothing while one runs, and a player who walked off, was moved or died
 * before the end finds nothing. The task is keyed to itself, so whatever cancels the player's own tasks leaves neither
 * `busy` nor the search on.
 */
const SEARCH_ANIMATION = 6840; // generic_look_and_search
const SEARCH_TICKS = 2;
const VARBIT_BUSY = 12393; // busy

const searching = new WeakSet();

module.exports = function searchChest(core, player, find) {
  if (searching.has(player)) return;
  searching.add(player);
  const start = player.getLocation().clone();
  player.performAnimation(new core.Animation(SEARCH_ANIMATION));
  const task = new core.Task(1, {});
  let ticks = 0;
  task.execute = () => {
    const online = player.isRegistered?.() !== false;
    if (++ticks < SEARCH_TICKS && online) {
      player.getPacketSender().sendVarbit(VARBIT_BUSY, 1);
      return;
    }
    task.stop();
    searching.delete(player);
    if (!online) return;
    player.getPacketSender().sendVarbit(VARBIT_BUSY, 0);
    if (player.getLocation().equals(start) && !player.isDyingReturn?.() && !(player.getHitpoints?.() <= 0)) find();
  };
  core.TaskManager.submit(task);
};
