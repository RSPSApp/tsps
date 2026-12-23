/**
 * Marim's jail: the knock-out below the Bamboo Gate, the two gorilla guards' shifts, the locked cell
 * door and being punched back into the cell.
 *
 * Sources:
 * - rsprox capture local 1003132 (rev 243): the knock-outs (ticks 1738 and 3659), the punches
 *   (ticks 1763-1795), the lock (1759-1765, 3696-3704) and the shifts (1754-1960, 3662-3746, 4255-4361).
 *   The guards change over every 126 ticks; on duty each walks to the cell wall twice, 48 ticks apart,
 *   standing two ticks' walk from the door in between.
 * - Wiki, Trefaji and Aberab: a human outside the cell or within one space of its wall takes 10-20
 *   damage and goes back in. Monkey Madness I: "walk behind him to reach the exit". Jail Door (Ape Atoll):
 *   the doors of the gnomes' cells always fail.
 */
const TREFAJI = 5247;
const ABERAB = 5248;
const SHIFT = 126;
const ROUND = 48;
/** [tick of the shift, tile]: the guard's whole turn of duty, up to the corner he rests in. */
const ROUND_STEPS = [
  [16, 2772, 2800], [17, 2772, 2799], [18, 2772, 2798], [19, 2772, 2797], [20, 2772, 2796],
  [30, 2771, 2796], [40, 2772, 2796],
  [50, 2772, 2797], [51, 2772, 2798], [52, 2772, 2799], [53, 2772, 2800], [54, 2772, 2801],
];
const DUTY = Object.freeze([
  [0, 2768, 2798], [2, 2769, 2798], [3, 2770, 2798], [4, 2770, 2799], [5, 2770, 2800], [6, 2771, 2801], [7, 2772, 2801],
  ...ROUND_STEPS, ...ROUND_STEPS.map(([tick, x, y]) => [tick + ROUND, x, y]),
  [112, 2771, 2801], [113, 2770, 2800], [114, 2770, 2799], [115, 2770, 2798], [116, 2769, 2798], [117, 2768, 2798],
  [118, 2767, 2799], [119, 2767, 2800],
]);
/** Off duty a guard strolls about the corner by the stairs; how often he takes a step is ours. */
const REST = Object.freeze({ minX: 2764, maxX: 2768, minY: 2800, maxY: 2803, chance: 0.35 });

/** The blow's 10-20 is uniform: ours. The Wiki says around 10, up to 20; the recording's two hits were 14 and 11. */
const PUNCH = Object.freeze({ animation: 1402, sound: 1673, range: 1, min: 10, max: 20 });
const FLYBACK = Object.freeze({ animation: 1379, delay: 20, sound: 521 });

const DOOR = Object.freeze({
  tile: [2771, 2795], inside: [2771, 2795], outside: [2771, 2796],
  closed: [[4799, 2771, 2795, 0, 1]],
  open: [[38848, 2771, 2795, 0, 1], [4801, 2771, 2796, 0, 2]],
  ticks: 2, sound: 71,
});
/** One of the five recorded tries failed; the Wiki gives no chance. */
const LOCK = Object.freeze({ ticks: 3, sound: 2402, failChance: 0.2 });
const CELL = Object.freeze({ minX: 2770, maxX: 2777, minY: 2792, maxY: 2795 });
const CELL_TILES = [[2772, 2794], [2776, 2793], [2776, 2794]];

/**
 * The Monkey Archers on their posts about Marim shoot from where they stand: in the recording they never take a step
 * (0 walk updates in their 362 updates), so they never follow a human into the houses.
 */
const POSTED_ARCHER = 5274;
const MARIM = Object.freeze({ minX: 2688, maxX: 2815, minY: 2688, maxY: 2815 });

const ARROW_ITEM = 885; // iron_arrow_p
const KNOCKED_OUT_TEXT = "You have been hit by poisoned arrows and knocked out!";
const COLLAPSE_ANIMATION = 836;
const ARROW_POISON = 4; // Ours: the capture's account was immune, so the poison's strength is not recorded.
/** From the fall: the fade, the cell, the fade in, the message. */
const KNOCK_OUT = Object.freeze({ fade: 3, cell: 7, fadeIn: 11, wake: 15 });
/** From the blow: the same, quicker. */
const PUNCHED = Object.freeze({ fade: 1, cell: 5, fadeIn: 6, wake: 10 });

/** The tile of the shift path a guard stands on `tick` ticks into his shift, or null while he rests. */
function dutyTile(tick) {
  let at = null;
  for (const [from, x, y] of DUTY) {
    if (from > tick) break;
    at = [x, y];
  }
  return tick < SHIFT && tick <= DUTY[DUTY.length - 1][0] ? at : null;
}

module.exports = function createJail(api, common, { scenes, woken }) {
  const { Animation, CombatFactory, CountdownTask, HitDamage, HitMask, Location, TaskManager } = api.core;
  /** Players between the blow and waking up. */
  const caught = new Map();
  const picking = new Set();
  const guards = [{ id: TREFAJI, offset: 0, swing: null }, { id: ABERAB, offset: SHIFT, swing: null }];
  let clock = 0;

  const inCell = (location) => location.getZ() === 0 && location.getX() >= CELL.minX && location.getX() <= CELL.maxX
    && location.getY() >= CELL.minY && location.getY() <= CELL.maxY;

  // ==========================================================================
  // Into the cell
  // ==========================================================================

  /** Out cold: the fade, the cell and the fade in, then `message` and whatever the prisoners say. */
  function carry(player, timing, message) {
    const token = {};
    caught.set(player, token);
    player.getPacketSender().sendInterfaceRemoval();
    player.getDialogueManager().reset();
    player.getCombat().reset();
    player.setUntargetable(true);
    player.getMovementQueue().reset().setBlockMovement(true);
    const at = (ticks, step) => TaskManager.submit(new CountdownTask(player, ticks, () => {
      if (caught.get(player) !== token) return;
      // A punch that kills ends it here: the player dies where they stood and wakes at their respawn, not in the cell.
      if (player.getHitpoints() <= 0) {
        if (faded) scenes.fade(player, false);
        release(player);
        return;
      }
      step();
    }));
    let faded = false;
    at(timing.fade, () => {
      faded = true;
      scenes.fade(player, true);
    });
    at(timing.cell, () => {
      const [x, y] = CELL_TILES[Math.floor(Math.random() * CELL_TILES.length)];
      player.moveTo(new Location(x, y, 0));
    });
    at(timing.fadeIn, () => scenes.fade(player, false));
    at(timing.wake, () => {
      // The player gets up: live ends the collapse or flyback pose with an empty sequence as the fade closes
      // (capture local 1003132, ticks 1754, 1775 and 1813); without it the client holds the last frame.
      player.performAnimation(new Animation(-1));
      release(player);
      woken(player, message);
    });
  }

  function release(player) {
    if (!caught.delete(player)) return;
    player.setUntargetable(false);
    player.getMovementQueue().setBlockMovement(false);
  }

  /** The archers' volley below the gate. */
  function knockOut(player) {
    if (caught.has(player)) return;
    player.performAnimation(new Animation(COLLAPSE_ANIMATION));
    carry(player, KNOCK_OUT, { item: ARROW_ITEM, text: KNOCKED_OUT_TEXT, poison: true });
  }

  /** A guard's blow: the two gorillas', or one of the ninjas a monkey calls. */
  function strike(player, { damage = null, message = null } = {}) {
    if (caught.has(player)) return;
    if (damage !== null) {
      player.getCombat().getHitQueue().addPendingDamage([new HitDamage(damage, HitMask.RED).markAttack()]);
    }
    player.performAnimation(new Animation(FLYBACK.animation, FLYBACK.delay));
    common.sound(player, FLYBACK.sound, FLYBACK.delay);
    carry(player, PUNCHED, message);
  }

  function poison(player) {
    CombatFactory.poisonEntity(player, ARROW_POISON, 1);
  }

  // ==========================================================================
  // The guards
  // ==========================================================================

  function rest(npc) {
    if (Math.random() >= REST.chance) return;
    const at = npc.getLocation();
    const step = () => Math.floor(Math.random() * 3) - 1;
    const x = Math.min(REST.maxX, Math.max(REST.minX, at.getX() + step()));
    const y = Math.min(REST.maxY, Math.max(REST.minY, at.getY() + step()));
    common.follow(npc, [x, y]);
  }

  function seen(npc) {
    for (const player of common.visitors) {
      if (common.distance(npc, player) <= PUNCH.range && !caught.has(player) && common.hunted(player)) return player;
    }
    return null;
  }

  /** The swing lands a tick after he turns; a player still at the lock or in a conversation is missed (tick 1760). */
  function swing(guard, npc) {
    const player = guard.swing;
    guard.swing = null;
    if (!caught.has(player)) {
      npc.performAnimation(new Animation(PUNCH.animation));
      common.sound(player, PUNCH.sound);
    }
    if (common.distance(npc, player) > PUNCH.range || !common.hunted(player) || busy(player)) return;
    strike(player, { damage: PUNCH.min + Math.floor(Math.random() * (PUNCH.max - PUNCH.min + 1)) });
  }

  function busy(player) {
    return picking.has(player) || player.getDialogueManager().isActive() === true;
  }

  function patrol() {
    clock = (clock + 1) % (2 * SHIFT);
    if (common.visitors.size === 0) return true;
    for (const guard of guards) {
      const npc = common.resident(guard.id);
      if (!npc) continue;
      if (guard.swing) {
        swing(guard, npc);
        continue;
      }
      const tick = (clock - guard.offset + 2 * SHIFT) % (2 * SHIFT);
      const tile = dutyTile(tick);
      if (tile) common.follow(npc, tile, { place: tick === 0 });
      else rest(npc);
      const player = seen(npc);
      if (!player) continue;
      npc.setPositionToFace(player.getLocation().clone());
      guard.swing = player;
    }
    return true;
  }
  common.everyTick(patrol);

  /** Holds every posted archer on its post; a respawned one is held at the next sweep. */
  let sweep = 0;
  common.everyTick(() => {
    if (sweep++ % 10 !== 0 || common.visitors.size === 0) return true;
    for (const npc of api.core.World.getNpcs()) {
      if (npc?.getId?.() !== POSTED_ARCHER || npc.getOwner?.()) continue;
      const home = npc.getSpawnPosition?.() ?? npc.getLocation();
      if (home.getZ() !== 0 || home.getX() < MARIM.minX || home.getX() > MARIM.maxX || home.getY() < MARIM.minY || home.getY() > MARIM.maxY) continue;
      const queue = npc.getMovementQueue();
      if (!queue.isMovementBlocked?.()) queue.reset().setBlockMovement(true);
    }
    return true;
  });

  // ==========================================================================
  // The door
  // ==========================================================================

  function passDoor(player) {
    const inside = inCell(player.getLocation());
    common.openDoor("jail", DOOR.closed, DOOR.open, DOOR.ticks);
    common.sound(player, DOOR.sound);
    common.walkHeld(player, [inside ? DOOR.outside : DOOR.inside]);
  }

  /** Pick-lock: the attempt takes three ticks, then the door gives or it doesn't. */
  function pickLock(player, location) {
    if (picking.has(player) || caught.has(player)) return;
    const own = location.x === DOOR.tile[0] && location.y === DOOR.tile[1];
    picking.add(player);
    player.sendMessage("You attempt to pick the lock.");
    TaskManager.submit(new CountdownTask(player, LOCK.ticks, () => {
      picking.delete(player);
      if (caught.has(player) || player.isRegistered?.() === false) return;
      const at = player.getLocation();
      if (Math.max(Math.abs(at.getX() - location.x), Math.abs(at.getY() - location.y)) > 1) return;
      // The gnomes' cells never open (Wiki, Jail Door).
      if (!own || Math.random() < LOCK.failChance) {
        player.sendMessage("You fail to pick the lock.");
        return;
      }
      player.sendMessage("You manage to pick the lock.");
      common.sound(player, LOCK.sound);
      const beside = inCell(at) ? DOOR.inside : DOOR.outside;
      if (at.getX() === beside[0] && at.getY() === beside[1]) {
        TaskManager.submit(new CountdownTask(player, 1, () => passDoor(player)));
        return;
      }
      common.walkHeld(player, [beside], () => passDoor(player));
    }));
  }

  function leave({ player }) {
    picking.delete(player);
    // Logged out between the blow and the cell: the blow still counts.
    if (caught.has(player)) player.setLocation(new Location(...CELL_TILES[0], 0));
    release(player);
  }
  api.onPlayerLogout(leave);

  return { knockOut, strike, poison, pickLock, inCell, isCaught: (player) => caught.has(player) };
};

module.exports._test = { DUTY, SHIFT, dutyTile, CELL_TILES, DOOR, KNOCK_OUT, PUNCHED };
