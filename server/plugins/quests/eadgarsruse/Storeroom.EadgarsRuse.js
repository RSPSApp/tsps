/**
 * Eadgar's Ruse: the goutweed storeroom under the Troll Stronghold kitchen.
 *
 * Eight guards (4148-4155) walk fixed loops and the ninth (4156) sleeps by the goutweed crate.
 * A patrolling guard spots a player on its own tile or the one or two tiles ahead of it; the
 * sleeping guard snores, and wakes when the player has taken goutweed and the item box closes.
 * Either one throws a rock: the player is knocked out for 0-6 damage and wakes up by the storeroom
 * door. Nothing holds the player meanwhile, and a teleport gets them away (E t3667).
 *
 * Sources:
 * - Patrol loops, the sight rule, the 0-6 damage and the wake-up tile: LostCityRS/Content
 *   scripts/quests/quest_eadgar (quest_eadgar.npc troll_sguard1-8, quest_eadgar.rs2
 *   [ai_timer,_troll_sguard], [queue,eadgar_take_goutweed], troll_guard_knockout, troll_guard_teleport).
 *   Every loop corner matches the guards' positions in the live recording below.
 * - Ids and timing: rsprox.com recordings ecddac52ebfe4430917c02d771fcb34f (E) and
 *   bf3b46f2ea5a4bee9c8b8d35a2f84f63 (B), revision 243. Taking goutweed opens item box 193 (E t3444). As it
 *   closes, by a click (E t3448) or a dose of stamina potion (B t10679), the sleeping guard says "Hm?" with animation 284 and
 *   sound 1499; the knockout comes 2 ticks later, the wake-up 2 after that and the fade closes 1 after that.
 *   A patrolling guard says "!" with animation 1259 and its knockout comes 1 tick later (E t3548-3552,
 *   t3593-3597, t3609-3613; B t10554-10558 and seven more). Its rock flies 5 cycles longer a tile.
 *   The knockout: 0-6 damage, animation 1258, the player's own hurt or block sound, sound 851 and the fade
 *   (overlay 174, script 948); the wake-up: spot animation 291 and sound 187.
 * - The snore: spot animation 277 and area sound 869, facing north, 8 to 16 ticks apart (E t3366-3375,
 *   t3410-3434; B t10610-10689).
 */
const { taken } = require("../../world/Landing");
const PlayerHitSounds = require("../../combat/PlayerHitSounds.plugin");
const { blockSoundIdsFor } = require("../../combat/BlockSounds.PlayerHitSounds");

const PLANE = 0;
/** The storeroom's own tiles: the room of the crates, and the way in with its door's tile. The corridor outside is in neither. */
const STOREROOM = Object.freeze([
  Object.freeze({ minX: 2850, minY: 10074, maxX: 2864, maxY: 10092 }),
  Object.freeze({ minX: 2863, minY: 10085, maxX: 2869, maxY: 10092 }),
]);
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
  projectile: 290,
  startHeight: 163,
  endHeight: 146,
  launch: 41,
  lands: 46,
  landsPerTile: 5,
  angle: 15,
  progress: 11,
  sound: 1499,
});
/**
 * What each kind of guard says and does, and the ticks from its throw to the knockout. A patrolling guard closes what the
 * player has open (LostCity [ai_timer,_troll_sguard]: if_close); the sleeping one wakes only once nothing is.
 */
const PATROLLING = Object.freeze({ says: "!", animation: 1259, knockout: 1, closes: true });
const SLEEPING = Object.freeze({ says: "Hm?", animation: 284, knockout: 2 });
const KNOCKOUT = Object.freeze({ animation: 1258, sound: 851, blockDelay: 20 });
const WAKE = Object.freeze({ graphic: 291, height: 124, sound: 187 });
/** Ticks from the knockout to the wake-up, and from there to the fade's end. */
const TICKS = Object.freeze({ wake: 2, fadeClose: 1 });
const SNORE = Object.freeze({ graphic: 277, sound: 869, range: 5, minTicks: 8, maxTicks: 16 });
const FADE_OVERLAY_UID = (161 << 16) | 1;
const FADE_OVERLAY = 174;
const FADE_SCRIPT = 948;
/** The item box "You've found some goutweed!" (objectbox). */
const ITEM_BOX = 193;
const ITEM_BOX_TEXT = (ITEM_BOX << 16) | 2;
/** Where the chat's boxes and menus are mounted. */
const CHATBOX_UID = (162 << 16) | 568;

const sign = (value) => (value > 0 ? 1 : value < 0 ? -1 : 0);

function inStoreroom(location) {
  const x = location.getX(), y = location.getY();
  return location.getZ() === PLANE &&
    STOREROOM.some(({ minX, minY, maxX, maxY }) => x >= minX && x <= maxX && y >= minY && y <= maxY);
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
  /** Player -> the crate's item box they have open: its owner and its words. */
  const boxes = new WeakMap();
  /** The sleeping guard -> the cycle of its next snore. */
  const snores = new WeakMap();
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

  /** Tiles between two places, diagonals as one. */
  const apart = (a, b) => Math.max(Math.abs(a.getX() - b.getX()), Math.abs(a.getY() - b.getY()));

  function throwRock(npc, player, guard) {
    const from = npc.getLocation();
    const at = player.getLocation();
    npc.forceChat?.(guard.says);
    npc.setPositionToFace(at.clone());
    npc.performAnimation(new core.Animation(guard.animation));
    const lands = THROW.lands + THROW.landsPerTile * apart(from, at);
    new core.Projectile(from, at, player, THROW.projectile, THROW.launch, lands, THROW.startHeight, THROW.endHeight, null)
      .withAngle(THROW.angle)
      .withProgress(THROW.progress)
      .sendProjectile();
    sound(player, THROW.sound);
  }

  function knockOut(player) {
    const damage = Math.floor(Math.random() * (MAX_DAMAGE + 1));
    const { HitDamage, HitMask } = core;
    player.getCombat().getHitQueue().addPendingDamage([new HitDamage(damage, damage > 0 ? HitMask.RED : HitMask.BLUE)]);
    player.performAnimation(new core.Animation(KNOCKOUT.animation));
    if (damage > 0) PlayerHitSounds.playOwnHurtSound(player);
    else {
      const ids = blockSoundIdsFor(core, player);
      if (ids?.length) sound(player, ids[Math.floor(Math.random() * ids.length)], KNOCKOUT.blockDelay);
    }
    sound(player, KNOCKOUT.sound);
    player.getPacketSender().sendSubInterface(FADE_OVERLAY_UID, FADE_OVERLAY, 1, {
      postScripts: [{ scriptId: FADE_SCRIPT, args: [0, 255, 0, 0, 50] }],
    });
  }

  function wake(player) {
    player.moveTo(tile(...WAKE_TILE));
    player.performGraphic(core.Graphic.delayed(WAKE.graphic, 0, WAKE.height));
    sound(player, WAKE.sound);
  }

  /** Lets go of the player, and of the fade if it is up. */
  function letGo(player) {
    const entry = pending.get(player);
    pending.delete(player);
    if (entry?.faded && online(player)) player.getPacketSender().closeInterface(FADE_OVERLAY);
  }

  /**
   * A guard's rock, the knockout and the wake-up two ticks after it. A death, a teleport or a move
   * out of the storeroom ends it wherever it has got to.
   */
  function attack(npc, player, guard) {
    if (pending.has(player) || taken(player)) return;
    const entry = { faded: false };
    pending.set(player, entry);
    if (guard.closes) {
      player.getPacketSender().sendInterfaceRemoval?.();
      player.getDialogueManager?.().reset?.();
    }
    throwRock(npc, player, guard);
    /** Runs the next step, unless this attack is over or the player has got away from it. */
    const next = (ticks, step) => later(ticks, () => {
      if (pending.get(player) !== entry) return;
      if (!online(player) || taken(player) || !inStoreroom(player.getLocation())) letGo(player);
      else step();
    });
    next(guard.knockout, () => {
      knockOut(player);
      entry.faded = true;
      next(TICKS.wake, () => {
        wake(player);
        next(TICKS.fadeClose, () => letGo(player));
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

  /** The words of the item box last shown: each one that opens writes its own. */
  const boxText = (player) => player.getFrameUpdater?.()?.interfaceTextMap.get(ITEM_BOX_TEXT)?.currentState;

  /** Goutweed was taken: the sleeping guard (if on its tile) notices as `owner`'s item box closes, however it does. */
  function afterGoutweed(player, owner) {
    boxes.set(player, { owner, text: boxText(player) });
  }

  /** Whether the crate's box is still the one up: another item box in its place closes nothing, so it is asked for every tick. */
  function watchBox(player) {
    const box = boxes.get(player);
    if (box && player.getPacketSender().getChatboxOwner() !== box.owner) boxes.delete(player);
  }

  /** Whether anything but the crate's box is up in the chat. */
  function otherChat(player, owner) {
    const dialogues = player.getDialogueManager();
    return player.getPacketSender().getChatboxGroupId() >= 0 || (dialogues.isActive() && dialogues.getOwner() !== owner);
  }

  /**
   * A production menu is mounted over the box with the box's owner still noted, so it is told by where it goes. An interface
   * beside the box (Price Checker, Equipment Stats) leaves it the one up; the chat's own boxes send no such event.
   */
  function interfaceOpened({ player, targetUid }) {
    if (targetUid === CHATBOX_UID) boxes.delete(player);
  }

  /** Any other chat in the box's place, opened over it or as it closed, is left alone and nobody wakes (ours). */
  function boxClosed({ player, interfaceId }) {
    const box = interfaceId === ITEM_BOX ? boxes.get(player) : undefined;
    if (!box) return;
    boxes.delete(player);
    // Another item box came over it in this tick, or another chat closes it now.
    if (box.text !== boxText(player) || otherChat(player, box.owner)) return;
    player.getPacketSender().afterInterfaceRemoval(() => {
      if (!online(player) || !inStoreroom(player.getLocation()) || otherChat(player, box.owner)) return;
      const guard = findSleepingGuard();
      if (guard) attack(guard, player, SLEEPING);
    });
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
    snore(npc);
  }

  function snore(npc) {
    const now = core.World.getProcessCycle();
    const due = snores.get(npc);
    if (due !== undefined && now < due) return;
    snores.set(npc, now + SNORE.minTicks + Math.floor(Math.random() * (SNORE.maxTicks - SNORE.minTicks + 1)));
    if (due === undefined) return; // the first one comes a gap after it was first seen
    const [x, y] = SLEEPING_GUARD_TILE;
    npc.setPositionToFace(tile(x, y + 1));
    npc.performGraphic(new core.Graphic(SNORE.graphic));
    core.Sounds.playAreaSound({ soundId: SNORE.sound, x, y, level: PLANE, radius: SNORE.range });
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
      super(STOREROOM.map(({ minX, minY, maxX, maxY }) => new core.Boundary(minX, maxX, minY, maxY, PLANE)));
    }

    process(mobile) {
      if (mobile.isNpc()) {
        if (PATROLS[mobile.getId()]) patrolTick(mobile.getAsNpc());
        else if (mobile.getId() === SLEEPING_GUARD_ID) keepAsleep(mobile.getAsNpc());
        return;
      }
      if (!mobile.isPlayer()) return;
      const player = mobile.getAsPlayer();
      watchBox(player);
      if (pending.has(player)) return;
      const npc = spotted(player);
      if (npc) attack(npc, player, PATROLLING);
    }

    postLeave(mobile) {
      if (!mobile.isPlayer()) return;
      boxes.delete(mobile.getAsPlayer());
      letGo(mobile.getAsPlayer());
    }
  }

  api.registerArea(new GoutweedStoreroom());
  api.onCustomEvent("interface:opened", interfaceOpened);
  api.onCustomEvent("interface:closed", boxClosed);
  api.onPlayerLogout(({ player }) => {
    if (!player) return;
    boxes.delete(player);
    pending.delete(player);
  });

  return { afterGoutweed, isBeingCaught: (player) => pending.has(player) };
};

module.exports._test = { sightTiles, inStoreroom, PATROLS, STOREROOM, WAKE_TILE, SLEEPING_GUARD_TILE };
