/**
 * An area's lasting screen overlay in the toplevel's `overlay_atmosphere` (161:1): the darkness
 * levels and the smoke. Live opens one there as the player arrives and closes it as they leave
 * (rsprox 3015 and 3199: darkness_dark/_medium/_light, 96/98/97; 3009 and 1161: smokeoverlay, 313).
 *
 * The slot is shared with the transitions' fade_overlay (174), which a climb or crawl opens and
 * closes around the move. So `hold` is asked every tick: it mounts the wanted overlay only while
 * the slot is empty or holds another of the same family, waits while anything else is there, and
 * closes the slot only when it holds one of the family's own.
 */
const OVERLAY_ATMOSPHERE_UID = (161 << 16) | 1;
const OVERLAY_TYPE = 1;

/**
 * Keeps `wanted` (a group id, or null for none) in the atmosphere slot, where `family` is every
 * group this caller owns. Returns whether the slot now holds what is wanted.
 */
function hold(player, wanted, family) {
  const sender = player?.getPacketSender?.();
  if (!sender?.getSubInterfaceAt) return false;
  const mounted = sender.getSubInterfaceAt(OVERLAY_ATMOSPHERE_UID)?.groupId ?? null;
  if (mounted === wanted) return true;
  if (mounted !== null && !family.includes(mounted)) return false;
  if (wanted === null) sender.closeSubInterface(OVERLAY_ATMOSPHERE_UID);
  else sender.sendSubInterface(OVERLAY_ATMOSPHERE_UID, wanted, OVERLAY_TYPE);
  return true;
}

const mounted = (player) => player.getPacketSender().getSubInterfaceAt?.(OVERLAY_ATMOSPHERE_UID);

/** Whether `mount`, an opened layer, is still the one in the slot. */
const holds = (player, mount) => Boolean(mount) && mounted(player) === mount;

/**
 * What one scene has over the screen, a fade or a title at a time: `first` is the mount of its first fade to black. What somebody
 * else opens there meanwhile keeps the slot until they close it: the scene's next layer opens only in the place of its own last
 * one, or over an open screen, and otherwise the scene goes on without that layer.
 */
function sceneLayers(player, first = null) {
  let mine = first, black = first;
  function lay(open) {
    const there = mounted(player);
    if (there && there !== mine) return false;
    mine = open();
    return true;
  }
  return {
    /** The mount of the scene's last black: what lifts at its end or for a player who has left it, if it is still there. */
    black: () => black,
    darken(open) { if (lay(open)) black = mine; },
    /** A fade to the open screen, or a title: `open` returns its mount. False if somebody else has the slot. */
    show: lay,
    /** Closes the scene's last layer. */
    close() { if (holds(player, mine)) player.getPacketSender().closeSubInterfaceMount(mine); },
  };
}

module.exports = { OVERLAY_ATMOSPHERE_UID, hold, holds, sceneLayers };
