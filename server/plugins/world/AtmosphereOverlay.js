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
const FADE_OVERLAY = 174;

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
const closeOwn = (player, mount) => { if (holds(player, mount)) player.getPacketSender().closeSubInterfaceMount(mount); };

/**
 * For a trip that has just faded back in: closes that fade `ticks` later, as live does. Left open it looks like nothing, but it
 * keeps the darkness and the smoke out (`hold`). Only that very mount: a next trip's fade, or whatever else has the slot by
 * then, stays. The first argument is the core, for its tasks. `withBox`: not before the message box the
 * trip has up is gone.
 */
function closeFade({ Task, TaskManager }, player, ticks, { withBox = false } = {}) {
  const mount = mounted(player);
  if (mount?.groupId !== FADE_OVERLAY) return;
  let left = ticks;
  let box;
  TaskManager.submit(new (class extends Task {
    constructor() { super(1, player, false); }
    execute() {
      if (!holds(player, mount)) return void this.stop();
      const shown = withBox ? player.getDialogueManager().getCurrent() : undefined;
      if (left === ticks) box = shown;
      if (--left > 0 || (box && shown === box)) return;
      this.stop();
      closeOwn(player, mount);
    }
  })());
}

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
    /** The fade that opens the screen again: as `show` for a player still in the scene (`here`), for one who has left it only from the scene's last black. */
    lift(open, here = true) { if (here || holds(player, black)) lay(open); },
    /** Closes the scene's last layer. */
    close() { closeOwn(player, mine); },
  };
}

/**
 * A layer that stays for as long as its owner wants it, as a timer or a gauge does. `keep`, asked every tick, opens it over an
 * open screen or in the place of `over`, the owner's own layer before it. What somebody else opens there keeps the slot until
 * they close it, and this one comes back then.
 */
function lastingLayer(player, open) {
  let mine = null;
  return {
    keep(over = null) {
      const there = mounted(player);
      if (!there || there === over) mine = open();
    },
    close() { closeOwn(player, mine); },
  };
}

module.exports = { OVERLAY_ATMOSPHERE_UID, hold, holds, closeFade, sceneLayers, lastingLayer };
