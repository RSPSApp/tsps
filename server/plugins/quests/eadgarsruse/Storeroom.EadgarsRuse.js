/**
 * Eadgar's Ruse: the goutweed storeroom under the Troll Stronghold kitchen.
 *
 * Eight guards (4148-4155) walk fixed loops and the ninth (4156) sleeps by the goutweed crate.
 * A patrolling guard spots a player on its own tile or the one or two tiles ahead of it; the
 * sleeping guard wakes when the player has taken goutweed and closed the item box. Either one
 * throws a rock: the player is knocked out for 0-6 damage and wakes up by the storeroom door.
 *
 * Sources:
 * - Patrol loops, the sight rule, the 0-6 damage and the wake-up tile: LostCityRS/Content
 *   scripts/quests/quest_eadgar (quest_eadgar.npc troll_sguard1-8, quest_eadgar.rs2
 *   [ai_timer,_troll_sguard], [queue,eadgar_take_goutweed], troll_guard_knockout, troll_guard_teleport).
 *   Every loop corner matches the guards' positions in the live recording below.
 * - Ids and timing: RSProx recording 105679 (rev 241, a full live run). The crate search at tick
 *   6381 opens item box 193; the box is closed at 6385, the guard says "Hm?" with animation 284,
 *   projectile 290 and sounds 2663 and 1499; at 6387 the player takes a 2 hit with animation 1258,
 *   sounds 519 (delay 20) and 851 and the fade (overlay 174, script 948); at 6389 the player is moved
 *   to 2865,10088 with spot animation 291 (height 124) and sound 187; at 6390 the fade closes.
 */

const PLANE = 0;
/** Covers every loop tile and the two tiles a guard looks ahead. */
const STOREROOM = Object.freeze({ minX: 2846, minY: 10070, maxX: 2868, maxY: 10096 });
const WAKE_TILE = Object.freeze([2865, 10088]);
const MAX_DAMAGE = 6;

const SLEEPING_GUARD_ID = 4156;
const SLEEPING_GUARD_TILE = Object.freeze([2857, 10075]);

/** LostCity troll_sguard1-8, in the cache's id order (4148-4155). */
const PATROLS = Object.freeze({
  4148: [[2850, 10092], [2859, 10092], [2859, 10089], [2850, 10089]],
  4149: [[2850, 10089], [2850, 10086], [2855, 10086], [2855, 10089]],
  4150: [[2855, 10089], [2855, 10086], [2859, 10086], [2859, 10089]],
  4151: [[2850, 10086], [2854, 10086], [2854, 10082], [2852, 10082], [2852, 10078], [2850, 10078]],
  4152: [[2861, 10080], [2863, 10080], [2860, 10077], [2861, 10077], [2864, 10080], [2864, 10085], [2861, 10085]],
  4153: [[2855, 10082], [2852, 10082], [2852, 10078], [2850, 10078], [2850, 10075], [2853, 10075], [2853, 10077], [2855, 10077]],
  4154: [[2858, 10076], [2858, 10082], [2855, 10082], [2855, 10076]],
  4155: [[2864, 10085], [2864, 10080], [2861, 10077], [2860, 10077], [2863, 10080], [2861, 10080], [2861, 10085]],
});

const THROW = Object.freeze({
  animation: 284,
  projectile: 290,
  startHeight: 163,
  endHeight: 146,
  launch: 41,
  lands: 51,
  angle: 15,
  progress: 11,
  sounds: [2663, 1499],
});
const KNOCKOUT = Object.freeze({ animation: 1258, sounds: [[519, 20], [851, 0]] });
const WAKE = Object.freeze({ graphic: 291, height: 124, sound: 187 });
/** Ticks from the throw. */
const TICKS = Object.freeze({ knockout: 2, wake: 4, fadeClose: 5 });
const FADE_OVERLAY_UID = (161 << 16) | 1;
const FADE_OVERLAY = 174;
const FADE_SCRIPT = 948;
/** How long the sleeping guard waits for the item box to be closed before giving up. */
const MAX_BOX_WAIT_TICKS = 100;

const sign = (value) => (value > 0 ? 1 : value < 0 ? -1 : 0);

function inStoreroom(location) {
  return (
    location.getZ() === PLANE &&
    location.getX() >= STOREROOM.minX && location.getX() <= STOREROOM.maxX &&
    location.getY() >= STOREROOM.minY && location.getY() <= STOREROOM.maxY
  );
}

/**
 * Tiles a patrolling guard at `at` sees: its own, then one and two tiles toward `target` (the
 * corner it walks to). Standing on its corner it looks one tile ahead only.
 */
function sightTiles(at, target) {
  const [x, y] = at;
  const step = [sign(target[0] - x), sign(target[1] - y)];
  const tiles = [[x, y]];
  if (step[0] === 0 && step[1] === 0) return tiles;
  tiles.push([x + step[0], y + step[1]]);
  if (x + step[0] !== target[0] || y + step[1] !== target[1]) tiles.push([x + 2 * step[0], y + 2 * step[1]]);
  return tiles;
}

module.exports = function attachStoreroom(api) {
  const core = api.core;
  /** player -> pending knockout; one at a time. */
  const pending = new Map();
  /** npc -> { tiles, index } for each patrolling guard. */
  const patrols = new Map();

  const tile = (x, y) => new core.Location(x, y, PLANE);

  function later(ticks, action) {
    core.TaskManager.submit(new (class extends core.Task {
      constructor() {
        super(ticks);
      }
      execute() {
        this.stop();
        action();
      }
    })());
  }

  const online = (player) => player.isRegistered?.() !== false;
  const sound = (player, id, delay = 0) => player.getPacketSender().sendSoundEffect(id, 1, delay, 1);

  function boxOpen(player) {
    return player.getPacketSender().hasModalInterface?.() === true || player.getDialogueManager?.().isActive?.() === true;
  }

  function throwRock(npc, player, says) {
    const from = npc.getLocation();
    const at = player.getLocation();
    npc.forceChat?.(says);
    npc.setPositionToFace(at.clone());
    npc.performAnimation(new core.Animation(THROW.animation));
    new core.Projectile(from, at, player, THROW.projectile, THROW.launch, THROW.lands, THROW.startHeight, THROW.endHeight, null)
      .withAngle(THROW.angle)
      .withProgress(THROW.progress)
      .sendProjectile();
    for (const id of THROW.sounds) sound(player, id);
  }

  function knockOut(player) {
    const damage = Math.floor(Math.random() * (MAX_DAMAGE + 1));
    const { HitDamage, HitMask } = core;
    player.getCombat().getHitQueue().addPendingDamage([new HitDamage(damage, damage > 0 ? HitMask.RED : HitMask.BLUE)]);
    player.performAnimation(new core.Animation(KNOCKOUT.animation));
    for (const [id, delay] of KNOCKOUT.sounds) sound(player, id, delay);
    player.getPacketSender().sendSubInterface(FADE_OVERLAY_UID, FADE_OVERLAY, 1, {
      postScripts: [{ scriptId: FADE_SCRIPT, args: [0, 255, 0, 0, 50] }],
    });
  }

  function wake(player) {
    player.moveTo(tile(...WAKE_TILE));
    player.performGraphic(core.Graphic.delayed(WAKE.graphic, 0, WAKE.height));
    sound(player, WAKE.sound);
  }

  /**
   * A guard's rock: the knockout two ticks on and the wake-up two after, each only while the
   * player is still in the storeroom.
   */
  function attack(npc, player, says) {
    if (pending.has(player)) return;
    const entry = {};
    pending.set(player, entry);
    player.getPacketSender().sendInterfaceRemoval?.();
    player.getDialogueManager?.().reset?.();
    throwRock(npc, player, says);
    const still = () => pending.get(player) === entry && online(player) && inStoreroom(player.getLocation());
    later(TICKS.knockout, () => {
      if (!still()) return void pending.delete(player);
      knockOut(player);
      entry.faded = true;
      later(TICKS.wake - TICKS.knockout, () => {
        if (!still()) {
          pending.delete(player);
          if (online(player)) player.getPacketSender().closeSubInterface(FADE_OVERLAY_UID);
          return;
        }
        wake(player);
        later(TICKS.fadeClose - TICKS.wake, () => {
          pending.delete(player);
          if (online(player)) player.getPacketSender().closeSubInterface(FADE_OVERLAY_UID);
        });
      });
    });
  }

  function findSleepingGuard() {
    const at = tile(...SLEEPING_GUARD_TILE);
    for (const npc of core.World.getNpcs?.() ?? []) {
      if (npc && npc.getId() === SLEEPING_GUARD_ID && npc.getLocation().equals(at)) return npc;
    }
    return null;
  }

  /**
   * After goutweed is taken: once the item box is closed, the sleeping guard (if on its tile)
   * notices the player anywhere in the storeroom.
   */
  function afterGoutweed(player) {
    let waited = 0;
    const check = () => {
      if (!online(player) || pending.has(player)) return;
      if (boxOpen(player) && waited++ < MAX_BOX_WAIT_TICKS) return later(1, check);
      if (!inStoreroom(player.getLocation())) return;
      const guard = findSleepingGuard();
      if (guard) attack(guard, player, "Hm?");
    };
    later(1, check);
  }

  function initPatrol(npc) {
    const tiles = PATROLS[npc.getId()];
    if (!tiles) return null;
    const at = npc.getLocation();
    const found = tiles.findIndex(([x, y]) => x === at.getX() && y === at.getY());
    const state = { tiles, index: Math.max(0, found) };
    patrols.set(npc, state);
    npc.setScriptedMovement?.(true);
    npc.setFlag?.(core.NPC.WALK_THROUGH_ENTITIES_FLAG);
    npc.getMovementCoordinator?.().setRadius(0);
    npc.getMovementQueue().reset();
    return state;
  }

  /** The corner the guard is walking to. */
  function target(state) {
    return state.tiles[(state.index + 1) % state.tiles.length];
  }

  function patrolTick(npc) {
    const state = patrols.get(npc) ?? initPatrol(npc);
    if (!state) return;
    const at = npc.getLocation();
    const next = target(state);
    if (at.getX() === next[0] && at.getY() === next[1]) state.index = (state.index + 1) % state.tiles.length;
    const queue = npc.getMovementQueue();
    if (queue.size() > 0) return;
    const goal = target(state);
    const step = [sign(goal[0] - at.getX()), sign(goal[1] - at.getY())];
    if (step[0] === 0 && step[1] === 0) return;
    queue.walkStep(step[0], step[1]);
  }

  /** LostCity eadgar_storeroom_guard: moverestrict=nomove, asleep by the crate. */
  function keepAsleep(npc) {
    npc.getMovementCoordinator?.().setRadius(0);
    npc.getMovementQueue().reset();
    const home = tile(...SLEEPING_GUARD_TILE);
    if (!npc.getLocation().equals(home)) npc.moveTo(home);
  }

  function spotted(player) {
    const me = player.getLocation();
    for (const [npc, state] of patrols) {
      if (typeof npc.isRegistered === "function" && !npc.isRegistered()) {
        patrols.delete(npc);
        continue;
      }
      const at = npc.getLocation();
      if (at.getZ() !== PLANE) continue;
      const seen = sightTiles([at.getX(), at.getY()], target(state));
      if (seen.some(([x, y]) => x === me.getX() && y === me.getY())) return npc;
    }
    return null;
  }

  class GoutweedStoreroom extends core.Area {
    constructor() {
      super([new core.Boundary(STOREROOM.minX, STOREROOM.maxX, STOREROOM.minY, STOREROOM.maxY, PLANE)]);
    }

    process(mobile) {
      if (mobile.isNpc()) {
        if (PATROLS[mobile.getId()]) patrolTick(mobile.getAsNpc());
        else if (mobile.getId() === SLEEPING_GUARD_ID) keepAsleep(mobile.getAsNpc());
        return;
      }
      if (!mobile.isPlayer()) return;
      const player = mobile.getAsPlayer();
      if (pending.has(player)) return;
      const npc = spotted(player);
      if (npc) attack(npc, player, "!");
    }

    postLeave(mobile) {
      if (mobile.isPlayer()) pending.delete(mobile.getAsPlayer());
    }
  }

  api.registerArea(new GoutweedStoreroom());
  api.onPlayerLogout(({ player }) => player && pending.delete(player));

  return { afterGoutweed, isBeingCaught: (player) => pending.has(player) };
};

module.exports._test = { sightTiles, inStoreroom, PATROLS, STOREROOM, WAKE_TILE, SLEEPING_GUARD_TILE, TICKS };
