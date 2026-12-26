/**
 * The Great Brain Robbery: Mi-Gor in the monastery and his bodyguard's entrance, in the player's own copy of it
 * (RSProx 20261225T122747-4522a0d, revision 243, ticks 3512-3522).
 *
 * The camera looks past Mi-Gor at the wall. The Barrelchest stands behind it, breaks through and steps into the nave, and
 * the player can move again. Once the talk is over, or the player walks away from it, Mi-Gor says his goodbye over his head,
 * goes in smoke two ticks later, and the fight is on.
 */
const MIGOR_TILE = [3815, 2844, 0];
const BEHIND_WALL = [3818, 2843, 0], IN_NAVE = [3816, 2843, 0];
/** Ours: his home for the chase, which ends a few tiles from it, so that he follows a player to every corner of the nave. */
const NAVE_MIDDLE = [3812, 2843, 0];
const CAMERA = { at: [3810, 2844, 325], look: [3818, 2844, 100], rates: { rate: 232, rate2: 0 } };
const CAMERA_RISES = { at: [3810, 2844, 360], look: [3818, 2844, 180], rates: { rate: 1, rate2: 0 } };
const BREAK_WALL = 5896; // brain_barrelchest_wall_breaker_attack
const SMOKE = 86, SMOKE_HEIGHT = 12, SMOKE_SOUND = 1930;
const GOODBYE = "*Wheeze* And now I will take my leave.";
const WEST = [3812, 2844];

/**
 * `entryOf(player)` is their copy's { area, migor, barrelchest, wall, fighting }; `spawn(player, id, tile)` puts one of the two
 * in it; `changed(player)` sends the story varbits; `seen(player)` keeps that the Barrelchest has shown himself; `fight(player)`
 * runs as the fight starts.
 */
module.exports = function createMiGor(api, { entryOf, spawn, changed, seen, fight }) {
  const { Animation, CountdownTask, Graphic, Location, NpcIdentifiers, TaskManager } = api.core;
  const tileOf = (entry, [x, y, z = 0]) => entry.area.fromMap(new Location(x, y, z));

  /** Runs in `ticks` if the player is still in the same copy. */
  function later(player, entry, ticks, action) {
    TaskManager.submit(new CountdownTask({}, ticks, () => {
      if (player.isRegistered() && player.getHitpoints() > 0 && entryOf(player) === entry && player.getPrivateArea() === entry.area) action();
    }));
  }

  function camera(player, entry, { at, look, rates }) {
    const from = tileOf(entry, at), to = tileOf(entry, look);
    player.getPacketSender().sendCameraMoveTo(from.getX(), from.getY(), at[2], rates)
      .sendCameraLookAt(to.getX(), to.getY(), look[2], rates);
  }

  function place(player) {
    const npc = spawn(player, NpcIdentifiers.MI_GOR, MIGOR_TILE);
    npc?.setPositionToFace?.(tileOf(entryOf(player), WEST));
    return npc;
  }

  /** The Barrelchest comes through the wall, then the talk carries on (`resume`). */
  function rise(player, resume) {
    const entry = entryOf(player);
    if (!entry || entry.barrelchest) return resume();
    const hold = player.getMovementQueue().reset().setBlockMovement(true).getBlockMovementGeneration();
    const release = () => {
      const queue = player.getMovementQueue();
      if (queue.getBlockMovementGeneration() === hold) queue.setBlockMovement(false);
    };
    entry.release = release;
    camera(player, entry, CAMERA);
    later(player, entry, 1, () => {
      entry.barrelchest = spawn(player, NpcIdentifiers.BARRELCHEST, BEHIND_WALL);
      entry.barrelchest?.setPositionToFace(tileOf(entry, WEST));
      camera(player, entry, CAMERA_RISES);
    });
    later(player, entry, 2, () => {
      entry.wall = 1;
      changed(player);
      entry.barrelchest?.performAnimation(new Animation(BREAK_WALL));
      player.performAnimation(new Animation(player.getBlockAnim()));
    });
    later(player, entry, 5, () => {
      entry.wall = 2;
      entry.area.breakWall();
      seen(player);
      changed(player);
    });
    later(player, entry, 6, () => {
      entry.barrelchest?.moveTo(tileOf(entry, IN_NAVE));
      entry.barrelchest?.setSpawnPosition(tileOf(entry, NAVE_MIDDLE));
      player.getPacketSender().sendCameraReset();
    });
    later(player, entry, 7, () => {
      release();
      resume();
      // The talk can be walked away from; Mi-Gor goes all the same.
      watchTalk(player, entry);
    });
  }

  function watchTalk(player, entry) {
    later(player, entry, 1, () => {
      if (entry.leaving) return;
      if (player.getDialogueManager().isActive()) watchTalk(player, entry);
      else leave(player);
    });
  }

  /** Mi-Gor's goodbye and the fight, once. */
  function leave(player) {
    const entry = entryOf(player);
    if (!entry?.barrelchest || entry.leaving) return;
    entry.leaving = true;
    fight(player);
    entry.migor?.forceChat?.(GOODBYE);
    TaskManager.submit(new CountdownTask({}, 2, () => {
      const { migor } = entry;
      if (migor) {
        delete entry.migor;
        api.removeNpc(migor);
        const at = tileOf(entry, MIGOR_TILE);
        if (player.isRegistered() && player.getPrivateArea() === entry.area) {
          player.getPacketSender().sendGlobalGraphic(Graphic.atHeight(SMOKE, SMOKE_HEIGHT), at);
          player.getPacketSender().sendAreaSound(SMOKE_SOUND, at.getX(), at.getY(), at.getZ(), 1, 0, 10);
        }
      }
      entry.fighting = true;
      if (entryOf(player) === entry && player.isRegistered() && player.getHitpoints() > 0 && player.getPrivateArea?.() === entry.area) {
        entry.barrelchest?.getCombat?.().attack(player);
      }
    }));
  }

  return { place, rise, leave };
};
