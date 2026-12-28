/**
 * Making Friends with My Arm: the trolls' boulder throws during the sneak
 * through Weiss and the cave beneath it, the stepping-stone path, and the
 * window to hide after the hole.
 *
 * Sourced (Wiki walkthrough): once through the gap in the fence the trolls
 * throw rocks that knock the player out of the city if they land on them,
 * unless the player is in a safe area; in the cave the player again avoids
 * the thrown rocks, and those rocks make the five stepping stones at the
 * water's north end: "Click the square you want a stone thrown to, and then
 * move one square away when you see the troll's throwing animation begin".
 * After the hole the trolls follow; the player must get through the narrow
 * gap before they arrive or Icicle catches them (transcript).
 *
 * The cue: a throw marks the tile it is aimed at with the quest's own thrown
 * snowball (my2arm_snowball) and lands there with my2arm_snowhit; in the
 * town the nearest sentry plays the trolls' throwing animation
 * (my2arm_troll_attack_ranged). The five stones are the cache's
 * my2arm_cave_steppingstone_0..4 (33240-33244), shown one per rock dodged.
 *
 * Ours (no recording of this section exists in the local or public
 * archives): the throw cadence and landing delay; the safe tiles (Quest
 * Helper's route waypoints and the hole approach); which cave floor is under
 * fire (the mid-water piece, and the north shore while the path is being
 * made); the hide window; the stones' tiles (their real ones are not in
 * this server's map data); and the town's throwers being owner-only copies
 * of its sentries (the cache's my2arm_*_patrolling forms), since a shared
 * NPC cannot be animated for one player.
 */
module.exports = function createMakingFriendsThrows(api, ctx) {
  const { Animation, CountdownTask, Graphic, Location, Task, TaskManager } = api.core;
  const {
    stageOf, STAGE_SNEAK, STAGE_WATER, STAGE_STONES, STAGE_MINED,
    advanceTo, knockOut, onHideResolved, stonesOf, setStones, onStonePath,
  } = ctx;

  const THROW_PERIOD_TICKS = 6; // Ours (see header)
  const THROW_LAND_TICKS = 3; // Ours
  const HIDE_WINDOW_TICKS = 12; // Ours: from the descent, two dialogue boxes and a few steps
  const STONES_REQUIRED = 5; // Wiki
  const SNOWBALL_GRAPHIC = 1615; // my2arm_snowball: the aimed tile, as a throw begins
  const SNOWHIT_GRAPHIC = 1616; // my2arm_snowhit: the impact
  const RANGED_ATTACK_ANIM = 8159; // my2arm_troll_attack_ranged
  const FIRST_STONE_OBJECT_ID = 33240; // my2arm_cave_steppingstone_0, then _1 .. _4
  const GAP_LINE_Y = 5794; // the narrow gap's crossing line (main file CAVE_CROSSINGS)

  // Quest Helper's sneak route waypoints, where the player waits between runs.
  const SURFACE_SAFESPOTS = new Set([
    "2887,3935", "2879,3922", "2865,3928", "2856,3923", "2859,3939",
  ]);
  // The town's background sentries' tiles (npc-spawns.json) and the cache's patrolling form of each.
  const SENTRIES = [
    { id: 8447, x: 2881, y: 3931 }, { id: 8445, x: 2884, y: 3939 }, { id: 8449, x: 2888, y: 3922 },
    { id: 8451, x: 2858, y: 3931 }, { id: 8455, x: 2851, y: 3933 }, { id: 8459, x: 2859, y: 3934 },
    { id: 8467, x: 2858, y: 3936 },
  ];
  // The stepping stones' tiles, from the north shore's edge south-west into the water (Ours).
  const STONE_TILES = [[2737, 5807], [2736, 5806], [2735, 5805], [2734, 5804], [2733, 5803]];

  const loops = new WeakMap(); // player -> the running loop's token
  const hides = new WeakMap(); // player -> the open hide window's token
  const sneaking = new WeakSet(); // through the fence since the last time they were caught
  const sentriesByPlayer = new WeakMap(); // player -> Map<npc id, npc>
  const stonesShown = new WeakMap(); // player -> how many stepping stones their client shows

  const inSurface = (at) => at.getZ() === 0
    && at.getX() >= 2840 && at.getX() <= 2900 && at.getY() >= 3915 && at.getY() <= 3965;
  // The town inside the fence (33219 at 2890,3948): the surface box south of y 3947. By the server's collision the town
  // is one walkable area (x 2850-2893, y 3918-3949; the broken fence at 2865/2866,3938 blocks only its own step, and
  // the town runs on around it west of x 2866), and the ledge above Weiss outside it has no tile south of 3947. Ours:
  // the town's 36 northernmost tiles (y 3947-3949, between ledge tiles on the same rows) count as outside.
  const insideFence = (at) => inSurface(at) && at.getY() < 3947;
  const inCave = (at) => at.getZ() === 0
    && at.getX() >= 2690 && at.getX() <= 2760 && at.getY() >= 5760 && at.getY() <= 5840;
  // Between the western and eastern shore crossings (main file CAVE_CROSSINGS).
  const onMidWater = (at) => at.getX() >= 2714 && at.getX() <= 2729 && at.getY() >= 5779 && at.getY() <= 5783;
  // North of the last crossing, by the cave exit (2736, 5817).
  const onNorthShore = (at) => at.getX() >= 2730 && at.getX() <= 2745 && at.getY() >= 5809 && at.getY() <= 5818;

  function underFire(player) {
    const at = player.getLocation();
    if (inSurface(at)) {
      if (SURFACE_SAFESPOTS.has(`${at.getX()},${at.getY()}`)) return false;
      return !(at.getY() === 3941 && at.getX() >= 2853 && at.getX() <= 2855); // the hole approach
    }
    if (!inCave(at)) return false;
    return onMidWater(at) || (onNorthShore(at) && stageOf(player) === STAGE_WATER);
  }

  const inPlay = (player) => {
    const stage = stageOf(player);
    if (stage < STAGE_SNEAK || stage >= STAGE_MINED) return false;
    const at = player.getLocation();
    return (sneaking.has(player) && inSurface(at)) || inCave(at);
  };

  // --- The stepping stones ---------------------------------------------------

  const stoneLoc = (index) => {
    const [x, y] = STONE_TILES[index];
    const where = new Location(x, y, 0);
    return { getId: () => FIRST_STONE_OBJECT_ID + index, getLocation: () => where, getType: () => 10, getFace: () => 0 };
  };

  /** What the player's client shows: one stone per rock dodged, none once the way is made. */
  function showStones(player, count) {
    const shown = stonesShown.get(player) ?? 0;
    const sender = player.getPacketSender();
    for (let i = shown; i < count; i++) sender.sendObject(stoneLoc(i));
    for (let i = count; i < shown; i++) sender.sendObjectRemoval(stoneLoc(i));
    stonesShown.set(player, count);
  }

  /** A missed rock on the north shore rolls into the water as the next stepping stone. */
  function addStone(player) {
    const made = stonesOf(player) + 1;
    setStones(player, made);
    if (made >= STONES_REQUIRED) {
      advanceTo(player, STAGE_STONES);
      onStonePath(player);
    }
  }

  // --- The throws ------------------------------------------------------------

  function ensureSentries(player) {
    let held = sentriesByPlayer.get(player);
    if (!held) {
      held = new Map();
      sentriesByPlayer.set(player, held);
    }
    for (const def of SENTRIES) {
      if (held.get(def.id)?.isRegistered?.()) continue;
      const npc = api.spawnNpc({ id: def.id, x: def.x, y: def.y, z: 0, wanderRadius: 0, owner: player, ownerOnly: true });
      if (npc) held.set(def.id, npc);
    }
    return held;
  }

  function clearSentries(player) {
    const held = sentriesByPlayer.get(player);
    if (!held) return;
    for (const npc of held.values()) api.removeNpc(npc);
    sentriesByPlayer.delete(player);
  }

  function nearestSentry(player) {
    const held = sentriesByPlayer.get(player);
    if (!held) return null;
    const at = player.getLocation();
    let best = null, bestDistance = Infinity;
    for (const npc of held.values()) {
      if (!npc.isRegistered?.()) continue;
      const distance = at.getDistance(npc.getLocation());
      if (distance < bestDistance) { best = npc; bestDistance = distance; }
    }
    return best;
  }

  function land(player, tile) {
    player.getPacketSender().sendGraphic(new Graphic(SNOWHIT_GRAPHIC), tile);
    if (player.getLocation().equals(tile)) {
      knockOut(player, false);
      return;
    }
    if (stageOf(player) === STAGE_WATER && onNorthShore(tile)) addStone(player);
  }

  function start(player) {
    if (loops.has(player)) return;
    const token = {};
    loops.set(player, token);
    const inTown = sneaking.has(player) && inSurface(player.getLocation());
    if (inTown) ensureSentries(player);
    let tick = 0;
    let pending = null;
    TaskManager.submit(new (class extends Task {
      execute() {
        if (loops.get(player) !== token) return this.stop();
        if (!player.isRegistered() || player.getHitpoints() <= 0 || !inPlay(player)) {
          loops.delete(player);
          clearSentries(player);
          return this.stop();
        }
        tick++;
        if (pending) {
          if (--pending.landsIn > 0) return;
          const tile = pending.tile;
          pending = null;
          land(player, tile);
        } else if (tick % THROW_PERIOD_TICKS === 0 && underFire(player)) {
          pending = { tile: player.getLocation().clone(), landsIn: THROW_LAND_TICKS };
          // The cue (Wiki: "when you see the troll's throwing animation begin"): the tile it is aimed at...
          player.getPacketSender().sendGraphic(new Graphic(SNOWBALL_GRAPHIC), pending.tile);
          // ... and in town the thrower: the nearest sentry's throwing animation.
          if (inTown && sneaking.has(player)) {
            const thrower = nearestSentry(player);
            if (thrower) {
              thrower.performAnimation(new Animation(RANGED_ATTACK_ANIM));
              thrower.setPositionToFace(pending.tile);
            }
          }
        }
      }
    })(1, player, false));
  }

  /** Starts or ends the throws to match where the player is and the stage. */
  function sync(player) {
    if (!player) return;
    if (inPlay(player)) {
      start(player);
    } else {
      loops.delete(player);
      clearSentries(player);
    }
    if (stageOf(player) >= STAGE_WATER && stageOf(player) < STAGE_MINED) showStones(player, Math.min(stonesOf(player), STONES_REQUIRED));
    else if (stageOf(player) >= STAGE_MINED) showStones(player, 0);
  }

  /** Through the gap in the fence: the town's trolls start throwing. */
  function enterTown(player) {
    sneaking.add(player);
    sync(player);
  }

  /** A player who logged out sneaking through the town is still sneaking when they log back in there. */
  function restore(player) {
    const stage = stageOf(player);
    if (stage >= STAGE_SNEAK && stage < STAGE_MINED && insideFence(player.getLocation())) sneaking.add(player);
  }

  function stop(player) {
    if (!player) return;
    loops.delete(player);
    hides.delete(player);
    sneaking.delete(player);
    clearSentries(player);
    showStones(player, 0);
  }

  /** The descent: the trolls follow, and the narrow gap must be crossed before they arrive. */
  function beginHide(player) {
    const token = {};
    hides.set(player, token);
    TaskManager.submit(new CountdownTask(player, HIDE_WINDOW_TICKS, () => {
      if (hides.get(player) !== token) return;
      hides.delete(player);
      if (!player.isRegistered() || player.getHitpoints() <= 0) return;
      const at = player.getLocation();
      if (!inCave(at) || at.getY() < GAP_LINE_Y) return; // gone, or through the gap after all
      onHideResolved(player, false);
    }));
  }

  /** Called after a crossing: through the narrow gap southwards inside the window is hiding in time. */
  function crossedGap(player) {
    if (!hides.has(player) || player.getLocation().getY() >= GAP_LINE_Y) return;
    hides.delete(player);
    onHideResolved(player, true);
  }

  return { sync, stop, restore, enterTown, beginHide, crossedGap, showStones };
};
