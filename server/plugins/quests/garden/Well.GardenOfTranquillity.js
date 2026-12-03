/**
 * The Edgeville well, as the revision 243 recording GardenOfTraquility has it:
 *
 * - The ring down the well (ticks 2624-2629): on arrival the throw message and human_pickuptable, the ring gone a tick
 *   later; 4 ticks after the throw the splash message, varbit 966 and pool_plop.
 * - Fishing it back (ticks 2753-3018): on arrival "You cast out your line..." and human_fishing_casting; 4 ticks later
 *   "The hook catches onto something..." and human_fish_onspot. From 3 ticks after the hook, every 4 ticks the line
 *   either holds (human_fish_onspot again), drops back (the splash line, animation reset) or comes up with the ring
 *   (varbit 966 back to 0, the ring and an item box). The player sings while waiting: "la-de-da" 11 ticks after the
 *   hook and "dum-de-dum" at 19 (ticks 2783, 2791, 2963, 2971, 2997); the later lines are the Wiki's, in its order.
 * - The odds are not recorded. The recording's 26 rolls held 19 times, dropped 6 times and came up once; DROP and
 *   CATCH below are estimates from them, and a Wiki value would replace them.
 */
const THROW_SEQ = 832; // human_pickuptable
const SPLASH_SOUND = 1658; // pool_plop
const SPLASH_DELAY = 4;
const CAST_SEQ = 622; // human_fishing_casting
const HOLD_SEQ = 623; // human_fish_onspot
const HOOK_DELAY = 4;
const FIRST_ROLL = 3;
const ROLL_PERIOD = 4;
const DROP = 1 / 4;
const CATCH = 1 / 10;
/** Overhead lines by ticks after the hook: the recording's two, then the Wiki's next three every 8 ticks. */
const SONGS = new Map([[11, "la-de-da"], [19, "dum-de-dum"], [27, "Nice day for it."], [35, "(whistles a happy tune)"], [43, "oh come on..."]]);

module.exports = function createWell(api, g) {
  const { Animation, CountdownTask, DialogueChainBuilder, ItemStatementDialogue, TaskManager } = api.core;
  /** player -> the cast in progress. */
  const casts = new WeakMap();
  /** player -> the throw in progress: { removed } once the ring has left the pack. */
  const throws = new WeakMap();

  const later = (player, ticks, run) => TaskManager.submit(new CountdownTask(player, ticks, () => {
    if (player.isRegistered?.() !== false) run();
  }));
  const animate = (player, id) => player.performAnimation(new Animation(id));

  function throwRing(player, itemId) {
    if (throws.has(player)) return;
    const pending = { removed: false };
    throws.set(player, pending);
    player.sendMessage("You throw the Ring of Charos down the well.");
    animate(player, THROW_SEQ);
    later(player, 1, () => {
      // Worn, dropped or banked since the click: it never went down, so the throw is off (no splash, 966 stays 0).
      if (throws.get(player) !== pending) return;
      if (!player.getInventory().contains(itemId)) {
        throws.delete(player);
        return;
      }
      player.getInventory().deleteNumber(itemId, 1);
      pending.removed = true;
    });
    later(player, SPLASH_DELAY, () => {
      if (throws.get(player) !== pending) return;
      throws.delete(player);
      player.sendMessage("You hear a splash from far below.");
      g.vset(player, g.VARBIT_RING_IN_WELL, 1);
      player.getPacketSender().sendSound(SPLASH_SOUND, 1, 0);
    });
  }

  /** Logging out mid-throw: a ring already gone from the pack is in the well, so it can be fished back. */
  function stop(player) {
    const pending = throws.get(player);
    throws.delete(player);
    casts.delete(player);
    if (pending?.removed) g.vset(player, g.VARBIT_RING_IN_WELL, 1);
  }

  function fishing(player, cast) {
    return casts.get(player) === cast && player.isRegistered?.() !== false && player.getLocation().equals(cast.at);
  }

  function fish(player, random = Math.random) {
    const cast = { at: player.getLocation().clone(), random };
    casts.set(player, cast);
    player.sendMessage("You cast out your line into the well...");
    animate(player, CAST_SEQ);
    later(player, HOOK_DELAY, () => {
      if (!fishing(player, cast)) return;
      player.sendMessage("The hook catches onto something...");
      animate(player, HOLD_SEQ);
      for (const [ticks, line] of SONGS) later(player, ticks, () => { if (fishing(player, cast)) player.forceChat(line); });
      later(player, FIRST_ROLL, () => roll(player, cast));
    });
  }

  function roll(player, cast) {
    if (!fishing(player, cast)) return;
    const r = cast.random();
    if (r < CATCH) return land(player);
    if (r < CATCH + DROP) {
      casts.delete(player);
      player.sendMessage("...but it drops back into the water with a splash.");
      player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
      return;
    }
    animate(player, HOLD_SEQ);
    later(player, ROLL_PERIOD, () => roll(player, cast));
  }

  function land(player) {
    casts.delete(player);
    g.vset(player, g.VARBIT_RING_IN_WELL, 0);
    player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
    g.deliverRing(player);
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
      new ItemStatementDialogue(0, g.RING, "...and you retrieve the Ring of Charos.")));
  }

  function cancel({ player }) {
    casts.delete(player);
  }

  return { throwRing, fish, cancel, stop, fishing: (player) => casts.has(player), DROP, CATCH };
};
