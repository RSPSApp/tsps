"use strict";

// Treus Dayth's fight, tick by tick from the public recordings docs/haunted-mine-treus-dayth.md lists. Cache gamevals
// supply the actors and animations.
const ROOM = Object.freeze({ minX: 2778, maxX: 2798, minY: 4443, maxY: 4463, plane: 0 });
const CARDINALS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
/** Ticks from one of Treus's attacks to the next while he is visible. A glide stops the count and it goes on after it. */
const ATTACK_PERIOD = 5;
/**
 * The summon, in ticks from Treus's spawn: the crane behind the player swings at +4 and hits at +7 (its animation is held
 * back 50 cycles), as Treus fades out for his first glide.
 */
const INTRO = Object.freeze({ attack: 4, swingDelay: 50, hit: 7, fade: 7 });
/** The first glide leaves the walled-in spawn tile straight for the west side: he fades in on its last step. */
const FIRST_GLIDE = Object.freeze([[2786, 4458], [2784, 4458], [2782, 4458], [2781, 4459]]);
/** Every glide between two places crosses this tile, where he attacks and rests a tick. */
const HUB = Object.freeze([2788, 4456]);
/** Ticks from a glide's last attack to the fade-in, which comes with the next one. */
const FADE_IN_TICKS = 5;
/**
 * The places Treus appears at, going round the room from the west: he never goes to the one before or after his own (77
 * recorded glides). `out` is the way there from the hub, a tile a tick, `back` the way to it; an attack goes
 * with the numbered steps (counted from 1). On the tick after `out` he takes one of `stands`: the tiles recorded.
 */
const PLACES = Object.freeze({
  west: {
    out: [[2786, 4456], [2784, 4457], [2782, 4458], [2781, 4459]], outAttacks: [4],
    back: [[2781, 4459], [2782, 4458], [2784, 4457], [2786, 4456], HUB], backAttacks: [5],
    stands: [[2779, 4459], [2779, 4460], [2779, 4461], [2780, 4459], [2780, 4460], [2780, 4461], [2781, 4459], [2781, 4460], [2781, 4461]],
  },
  north: {
    out: [[2788, 4458], [2788, 4460], [2788, 4462]], outAttacks: [3],
    back: [[2788, 4462], [2788, 4460], [2788, 4458], HUB], backAttacks: [4],
    stands: [[2788, 4463], [2789, 4463]],
  },
  northEast: {
    out: [[2790, 4457], [2792, 4458], [2794, 4459], [2796, 4459]], outAttacks: [4],
    back: [[2796, 4459], [2794, 4459], [2792, 4458], [2790, 4457], HUB], backAttacks: [5],
    stands: [[2796, 4459], [2796, 4460], [2796, 4461], [2797, 4460], [2797, 4461]],
  },
  east: {
    out: [[2790, 4455], [2792, 4453]], outAttacks: [2],
    back: [[2792, 4453], [2790, 4455], HUB], backAttacks: [3],
    stands: [[2794, 4451], [2794, 4452], [2794, 4453]],
  },
  south: {
    out: [[2788, 4454], [2788, 4452], [2788, 4451], [2788, 4449], [2788, 4447], [2787, 4445]], outAttacks: [2, 6],
    back: [[2787, 4445], [2788, 4447], [2788, 4449], [2788, 4451], [2788, 4452], [2788, 4454], HUB], backAttacks: [3, 7],
    stands: [[2787, 4443], [2787, 4444], [2787, 4445]],
  },
  southWest: {
    out: [[2786, 4456], [2784, 4456], [2782, 4456], [2781, 4454]], outAttacks: [4],
    back: [[2781, 4454], [2782, 4456], [2784, 4456], [2786, 4456], HUB], backAttacks: [5],
    stands: [[2779, 4454], [2781, 4454]],
  },
});
/**
 * Ours, from the count: of 137 recorded attacks landing on him, hits and misses, 77 sent him off, and as often early in a
 * fight as late (the Wiki has him go more often the closer he is to dying).
 */
const FADE_CHANCE = 0.56;
/** Ours: the Wiki says he "may rarely use a melee attack" on a player beside him; 119 recorded attacks on one were pickaxes. */
const MELEE_CHANCE = 1 / 100;
const PICKAXE_START_CYCLE = 20;
const SOUND = Object.freeze({ firstSwing: 1594, glide: 1598, cart: 1602, fadeIn: 1601, pickaxe: 1611, crane: 1608 });
const EXIT_TIMEOUT = 1000;
/**
 * The chamber carts' runs, by spawn tile (npc-spawns.json). A cart rolls from the end it rests at to the other one, `far`
 * or `near`, and stays there, also after the fight. `lane` is where a player sets it off: its run, but on the two short
 * runs of y 4456 the whole open stretch of track. Those two carts were only seen a tile short of the tile they spawn on.
 */
const CART_RUNS = Object.freeze([
  { home: [2781, 4462], far: [2795, 4462] },
  { home: [2783, 4446], far: [2783, 4453] },
  { home: [2785, 4447], far: [2785, 4452] },
  { home: [2785, 4456], far: [2783, 4456], near: [2784, 4456], lane: [[2782, 4456], [2785, 4456]] },
  { home: [2791, 4447], far: [2791, 4452] },
  { home: [2791, 4456], far: [2794, 4456], near: [2792, 4456], lane: [[2791, 4456], [2794, 4456]] },
  { home: [2793, 4446], far: [2793, 4454] },
]);
/** Recorded exact move of a player shoved by a chamber cart: client cycles 10 to 30. */
const CART_SHOVE_CYCLES = Object.freeze({ startCycle: 10, endCycle: 30 });
/** Recorded: up to 10 for every tick a cart pushes the player (the Wiki has 9). */
const CART_MAX_HIT = 10;
const CART_HIT_SOUND = 1603; // cart_hit
const HINT_VARBIT = 14192; // current_hint_arrow
const HINT_NPC = 7;
const key = at => `${at.getX()},${at.getY()}`;
const distance = (a, b) => Math.max(Math.abs(a.getX() - b.getX()), Math.abs(a.getY() - b.getY()));
const { createShove } = require("./Shove.HauntedMine");
const inside = at => at?.getZ() === ROOM.plane && at.getX() >= ROOM.minX && at.getX() <= ROOM.maxX
  && at.getY() >= ROOM.minY && at.getY() <= ROOM.maxY;

const anyOf = list => list[Math.floor(Math.random() * list.length)];

/** `pick` chooses from a list: Treus's next place, his tile there and a pickaxe's (a test plays a recorded fight with it). */
function createTreusEncounter(api, { onRetire = () => {}, pick = anyOf } = {}) {
  const c = api.core;
  const states = new Map();
  const shover = createShove(api);
  const cranes = [], carts = [];
  let machineryLoaded = false, machineryCycle = -1;
  const id = (kind, name) => {
    const value = c.CacheDefinitions[kind](name);
    if (!Number.isInteger(value)) throw new Error(`Haunted Mine encounter: missing ${name}`);
    return value;
  };
  const ids = {
    boss: c.NpcIdentifiers.TREUS_DAYTH,
    faded: id('getNpcId', 'hauntedmine_boss_ghost_faded'),
    crane: id('getNpcId', 'crane_posessed_mine'),
    key: c.NpcIdentifiers.INNOCENT_LOOKING_KEY,
    cart: id('getNpcId', 'hauntedmine_boss_cart'),
    attack: id('getSeqId', 'ghost_update_tendrill_attack'),
    summon: id('getSeqId', 'ghost_update_tendrill_summoning'),
    fadeOut: id('getSeqId', 'bossghost_fade_out'),
    fadeIn: id('getSeqId', 'bossghost_fade_in'),
    pickaxeSummon: id('getSpotanimId', 'pickaxe_summon_effect_spotanim'),
    craneAttack: id('getSeqId', 'mining_crane_attack'),
    pickaxe: id('getSpotanimId', 'pickaxe_travel_spotanim'),
  };
  class ControlledCombat extends c.CombatMethod {
    type() { return c.CombatType.MELEE; }
    canAttack() { return true; }
    canPursue() { return true; }
    canStepOffOverlappingTarget() { return false; }
    playsOwnAttackSound() { return true; }
    hits() { return []; }
  }
  class StrikeMethod extends c.CombatMethod {
    constructor(type) { super(); this.style = type; }
    type() { return this.style; }
    hits() { return []; }
    playsOwnAttackSound() { return true; }
  }
  const ranged = new StrikeMethod(c.CombatType.RANGED), melee = new StrikeMethod(c.CombatType.MELEE);
  const now = () => c.World.getProcessCycle();
  const alive = player => player.isRegistered() && player.getHitpoints() > 0 && !player.isDyingReturn?.();
  const active = state => states.get(state.player) === state && !state.suspended && alive(state.player)
    && inside(state.player.getLocation()) && state.npc.isRegistered() && (state.phase === 'fallen' || state.npc.getHitpoints() > 0);
  const animate = (npc, animation) => npc.performAnimation(new c.Animation(animation));
  const randomDamage = max => Math.floor(Math.random() * (max + 1));
  const pause = state => { state.pending = []; state.npc.getCombat().clearInteraction(false); };

  function loadMachinery() {
    if (machineryLoaded) return;
    machineryLoaded = true;
    for (const npc of c.World.getNpcs()) {
      if (!npc?.isRegistered?.() || !inside(npc.getLocation()) || npc.getOwner()) continue;
      if (npc.getId() === ids.crane) cranes.push(npc);
      if (npc.getId() !== ids.cart) continue;
      const at = npc.getLocation();
      const run = CART_RUNS.find(item => item.home[0] === at.getX() && item.home[1] === at.getY());
      // A cart spawned off the recorded runs stays where it is.
      if (!run) continue;
      npc.getMovementQueue().reset(); npc.getMovementQueue().setBlockMovement(true);
      const { home, far, near = home, lane = [home, far] } = run;
      const length = tile => Math.abs(tile[0] - home[0]) + Math.abs(tile[1] - home[1]);
      carts.push({ npc, home: at.clone(), dx: Math.sign(far[0] - home[0]), dy: Math.sign(far[1] - home[1]), lane,
        near: length(near), far: length(far), at: length(near), heading: 1, rolling: false, startAt: -1, movedAt: -1 });
      npc.teleportInView(cartTile(carts.at(-1)));
    }
  }

  /** Flood the actual walking component; materialized Treus must be reachable, not just unclipped. */
  function reachable(player) {
    const from = player.getLocation();
    if (!inside(from)) return [];
    const found = new Map([[key(from), from.clone()]]), queue = [from];
    for (let cursor = 0; cursor < queue.length; cursor++) {
      const at = queue[cursor];
      for (const [dx, dy] of CARDINALS) {
        const to = new c.Location(at.getX() + dx, at.getY() + dy, ROOM.plane);
        if (!inside(to) || found.has(key(to)) || c.RegionManager.blocked(to, null)) continue;
        if (!c.RegionManager.canMove(at.getX(), at.getY(), to.getX(), to.getY(), ROOM.plane, 1, 1, null)) continue;
        found.set(key(to), to); queue.push(to);
      }
    }
    return [...found.values()];
  }

  /** With nobody left to fight, a cart under way ends its run at once; recorded carts rest where they stopped. */
  function resetMachinery() {
    if ([...states.values()].some(active)) return;
    for (const cart of carts) if (cart.npc.isRegistered() && cart.rolling) {
      cart.at = cart.heading > 0 ? cart.far : cart.near;
      cart.npc.teleportInView(cartTile(cart));
      cart.heading = -cart.heading; cart.rolling = false;
    }
  }

  function stop(player, { removeNpc = true, retire = true } = {}) {
    const state = states.get(player);
    if (!state) return;
    states.delete(player);
    state.expiry?.stop(); pause(state);
    delete state.npc.__hauntedMineEncounter;
    if (removeNpc && state.npc.isRegistered()) api.removeNpc(state.npc);
    shover.release(player);
    hint(player, null);
    if (retire) onRetire(player);
    resetMachinery();
  }

  /** He has fallen: nothing new comes, but what is in the air lands (recorded: a pickaxe thrown on the killing hit's tick). */
  function fall(player) {
    const state = states.get(player);
    if (!state) return;
    state.phase = 'fallen'; state.fellAt = now();
    shover.release(player);
    hint(player, null);
    onRetire(player);
  }

  function suspend(state) {
    if (!states.has(state.player) || state.suspended) return;
    state.suspended = true; pause(state); shover.release(state.player); hint(state.player, null);
    state.expiry = new (class extends c.Task {
      constructor() { super(EXIT_TIMEOUT, null, false); }
      execute() { this.stop(); if (states.get(state.player) === state && state.suspended) stop(state.player); }
    })();
    c.TaskManager.submit(state.expiry);
    resetMachinery();
  }

  /**
   * Out by the door Treus waits, with the hitpoints he has left (Wiki, Haunted Mine: "the boss will have the same amount of
   * health when you re-enter"). A teleport ends the fight (recorded: he is gone, and the key has to be reached for again).
   */
  function leaveRoom(state) {
    if (state.phase === 'fallen') stop(state.player, { removeNpc: false });
    else if (state.serial !== state.player.getTeleportSerial?.()) stop(state.player);
    else suspend(state);
  }

  function start(player, npc) {
    // Replacing a stale encounter must not clear the quest's newly assigned actor.
    stop(player, { retire: false });
    loadMachinery();
    // `clock` counts the ticks the fight has run, from the spawn's own; it stands still while the player is out of the room.
    const state = { player, npc, clock: 0, lastCycle: now(), phase: 'intro', place: null, glide: null, attackIn: 0, leaving: false,
      pending: [], at: player.getLocation().clone(), serial: player.getTeleportSerial?.(), suspended: false };
    states.set(player, state); npc.__hauntedMineEncounter = state;
    npc.setFlag("combat:no-retreat");
    npc.getMovementQueue().reset(); npc.getMovementQueue().setBlockMovement(true);
    if (!inside(player.getLocation())) suspend(state);
    return state;
  }

  /**
   * Points the flashing arrow at Treus, or clears it: current_hint_arrow to 7, the arrow reset, then the arrow on his NPC
   * index, once, as the summon ends.
   */
  function hint(player, npc) {
    const sender = player.getPacketSender();
    if (npc) sender.sendVarbit(HINT_VARBIT, HINT_NPC);
    sender.clearHintArrow();
    if (npc) sender.sendEntityHint(npc);
  }

  function deal(state, kind, max) {
    if (!active(state)) return;
    if (kind === 'crane' || kind === 'cart') {
      const damage = randomDamage(max);
      state.player.getCombat().getHitQueue().addPendingDamage([new c.HitDamage(damage, damage ? c.HitMask.RED : c.HitMask.BLUE).markAttack()]);
      return;
    }
    const method = kind === 'pickaxe' ? ranged : melee;
    const hit = new c.PendingHit(state.npc, state.player, method, { delay: 0, rollAccuracy: true });
    c.CombatFactory.applyStyleDamage(hit, max, { bypassProtectionPrayer: kind === 'pickaxe' });
    if (kind === 'pickaxe' && c.PrayerHandler.isActivated(state.player, c.PrayerHandler.PROTECT_FROM_MISSILES)) {
      hit.changeRolls((rolled) => rolled * 2 / 3);
    }
    const queue = state.player.getCombat().getHitQueue();
    if (state.phase !== 'fallen') return void queue.addPendingHit(hit, now());
    // The queue drops the hits of a dead NPC.
    const damage = hit.getTotalDamage();
    queue.addPendingDamage([new c.HitDamage(damage, damage ? c.HitMask.RED : c.HitMask.BLUE).markAttack()]);
  }

  /**
   * Whether `at` is directly beside the crane: against one of its sides, not at a corner (Wiki, Treus Dayth: "the square
   * directly adjacent to them"; recorded: a player at a corner got pickaxes).
   */
  const besideCrane = (crane, at) => {
    const origin = crane.getLocation(), size = crane.getSize();
    const dx = Math.max(origin.getX() - at.getX(), at.getX() - origin.getX() - size + 1, 0);
    const dy = Math.max(origin.getY() - at.getY(), at.getY() - origin.getY() - size + 1, 0);
    return dx + dy === 1;
  };

  // The crane turns to the attacked side at once, in eighths of a turn, and swings.
  function craneBearing(crane, at) {
    const origin = crane.getLocation(), half = (crane.getSize() - 1) / 2;
    const dx = at.getX() - origin.getX() - half, dy = at.getY() - origin.getY() - half;
    return (Math.round(Math.atan2(-dx, -dy) * 4 / Math.PI) * 256) & 2047;
  }

  const cartTile = (cart, at = cart.at) => new c.Location(cart.home.getX() + cart.dx * at,
    cart.home.getY() + cart.dy * at, ROOM.plane);

  const inLane = ({ lane: [[x1, y1], [x2, y2]] }, at) => at.getZ() === ROOM.plane
    && at.getX() >= Math.min(x1, x2) && at.getX() <= Math.max(x1, x2) && at.getY() >= Math.min(y1, y2) && at.getY() <= Math.max(y1, y2);

  /**
   * One tick of the carts, once a world cycle. A cart Treus has set off rolls from the next tick on, a tile a tick, to the
   * other end of its run, whoever is left on it, as teleports without the jump flag and without an animation.
   */
  function stepMachinery() {
    if (machineryCycle === now()) return;
    machineryCycle = now();
    for (const cart of carts) {
      if (!cart.npc.isRegistered() || !cart.rolling || now() < cart.startAt) continue;
      const next = cartTile(cart, cart.at + cart.heading);
      if ([...states.keys()].some((fighter) => fighter.isTeleportingReturn() && next.equals(fighter.getLocation()))) continue;
      cart.at += cart.heading; cart.movedAt = now();
      cart.npc.teleportInView(next);
      if (cart.at === (cart.heading > 0 ? cart.far : cart.near)) { cart.rolling = false; cart.heading = -cart.heading; }
    }
  }

  /** A cart that rolled onto the fighter's tile this tick shoves them a tile along, with a hit. */
  function meetCart(state) {
    const { player } = state;
    const cart = carts.find(item => item.movedAt === now() && item.npc.isRegistered()
      && item.npc.getLocation().equals(player.getLocation()));
    if (!cart || player.isTeleportingReturn()) return shover.release(player);
    // A cart that just reached its end has already turned: it pushed the way it came.
    const travel = cart.rolling ? cart.heading : -cart.heading;
    shover.shove(player, cart.dx * travel, cart.dy * travel, { ...CART_SHOVE_CYCLES, again: cart.rolling });
    state.at = player.getLocation().clone(); // Treus's attack of this tick goes for the tile they are shoved to.
    deal(state, 'cart', CART_MAX_HIT);
    player.getPacketSender().sendSoundEffect(CART_HIT_SOUND);
  }

  function tick(player) {
    const state = states.get(player);
    if (!state || state.lastCycle === now()) return;
    state.lastCycle = now();
    if (!alive(player) || !state.npc.isRegistered()) { stop(player); return; }
    if (!inside(player.getLocation())) { leaveRoom(state); return; }
    if (state.suspended) {
      state.suspended = false; state.expiry?.stop(); state.at = player.getLocation().clone();
      if (state.phase === 'visible') state.npc.getCombat().attack(player);
      if (state.phase !== 'intro') hint(player, state.npc);
    }
    state.clock++;
    stepMachinery();
    // Each owner is tested on their own post-movement turn; a second fighter must not
    // be hit using the position they occupied before their movement this cycle.
    meetCart(state);
    for (const hit of state.pending.filter(h => h.due <= state.clock)) deal(state, hit.kind, hit.max);
    state.pending = state.pending.filter(h => h.due > state.clock);
    if (state.phase === 'fallen') {
      if (state.fellAt === now() && --state.attackIn <= 0) attack(state);
      if (!state.pending.length) stop(player, { removeNpc: false });
      state.at = player.getLocation().clone();
      return;
    }
    if (state.phase === 'intro') introduce(state);
    else if (state.glide) glideOn(state);
    else {
      if (state.phase === 'appearing') appear(state);
      if (state.leaving) leave(state);
      if (--state.attackIn <= 0) { attack(state); state.attackIn = ATTACK_PERIOD; }
    }
    // Treus acts before the player moves: his attacks go for the tile the player was on.
    state.at = player.getLocation().clone();
    state.serial = player.getTeleportSerial?.();
  }

  /** The summon's own attack, then the first glide. */
  function introduce(state) {
    if (state.clock === INTRO.attack) attack(state, { intro: true });
    if (state.clock < INTRO.fade) return;
    hint(state.player, state.npc);
    state.attackIn = ATTACK_PERIOD;
    fade(state, 'west', [...FIRST_GLIDE, pick(PLACES.west.stands)], [], FIRST_GLIDE.length + 1);
  }

  /**
   * An attack on Treus sends him off to another place, as it lands: the way back to the hub, a tick there, the way out, and
   * the last tile. He attacks as he passes some of them, and once more as he fades in.
   */
  function leave(state) {
    const round = Object.keys(PLACES), here = round.indexOf(state.place);
    const name = pick([2, 3, 4].map(on => round[(here + on) % round.length]));
    const from = PLACES[state.place], to = PLACES[name];
    const rest = from.back.length + 1; // the tick at the hub
    const attacks = [...from.backAttacks, ...to.outAttacks.map(step => rest + step)];
    const lands = attacks.at(-1) + FADE_IN_TICKS;
    state.leaving = false;
    fade(state, name, [...from.back, null, ...to.out, pick(to.stands)], [...attacks, lands], lands);
    state.player.getPacketSender().sendSoundEffect(SOUND.glide);
  }

  /** The fade-out: from the next tick on he is the faded form, on `steps`, and fades in at `lands`. */
  function fade(state, place, steps, attacks, lands) {
    animate(state.npc, ids.fadeOut);
    // A hit landing on this tick still counts; from the next one on he can't be hit.
    state.npc.getCombat().clearInteraction(false);
    Object.assign(state, { phase: 'fading', place, glide: { from: state.clock, steps, attacks, lands } });
  }

  function glideOn(state) {
    const { glide, npc, player } = state, step = state.clock - glide.from;
    if (state.phase === 'fading') {
      npc.setNpcTransformationId(ids.faded); npc.setUntargetable(true);
      state.phase = 'gliding';
    }
    const tile = glide.steps[step - 1];
    // Recorded as teleports without the jump flag: the arrow stays on him.
    if (tile && (npc.getLocation().getX() !== tile[0] || npc.getLocation().getY() !== tile[1])) {
      npc.teleportInView(new c.Location(tile[0], tile[1], ROOM.plane));
    }
    if (step === glide.lands) {
      npc.getCombat().attack(player);
      animate(npc, ids.fadeIn);
      player.getPacketSender().sendSoundEffect(SOUND.fadeIn);
      state.phase = 'appearing'; state.glide = null;
    }
    if (glide.attacks.includes(step)) attack(state);
  }

  /** The tick after the fade-in he has his body back and can be attacked. */
  function appear(state) {
    state.npc.setNpcTransformationId(-1); state.npc.setUntargetable(false);
    state.phase = 'visible';
  }

  /**
   * One attack on the tile the player stood on a tick ago: a crane beside it swings; else on a cart's lane the cart is set
   * off, or nothing more comes while it is rolling; else a pickaxe flies at it.
   */
  function attack(state, { intro = false } = {}) {
    const { player, npc, at: target } = state, sender = player.getPacketSender();
    // The fade-out, the fade-in and the death keep their own animation.
    if (!['fading', 'appearing', 'fallen'].includes(state.phase)) animate(npc, ids.summon);
    if (intro) sender.sendSoundEffect(SOUND.firstSwing);
    const crane = cranes.find(item => item.isRegistered() && besideCrane(item, target));
    if (crane) {
      crane.setFaceAngle(craneBearing(crane, target), true);
      crane.performAnimation(new c.Animation(ids.craneAttack, intro ? INTRO.swingDelay : 0));
      if (intro) return void state.pending.push({ kind: 'crane', due: INTRO.hit - 1, max: 10 });
      sender.sendSoundEffect(SOUND.crane);
      // It lands a tick later, wherever the player has gone.
      return deal(state, 'crane', 10);
    }
    const cart = carts.find(item => item.npc.isRegistered() && inLane(item, target));
    if (cart) {
      if (cart.rolling || cart.movedAt === now()) return; // busy to the tick it stops on
      cart.rolling = true; cart.startAt = now() + 1;
      return void sender.sendSoundEffect(SOUND.cart);
    }
    if (state.phase === 'visible' && distance(target, npc.getLocation()) <= 1 && Math.random() < MELEE_CHANCE) {
      animate(npc, ids.attack);
      return void state.pending.push({ kind: 'melee', due: state.clock + 1, max: 8 });
    }
    throwPickaxe(state, target);
  }

  function throwPickaxe(state, target) {
    const tiles = reachable(state.player).filter(tile => distance(tile, target) >= 1 && distance(tile, target) <= 5
      && !tile.equals(state.npc.getLocation()));
    const source = tiles.length ? pick(tiles) : target;
    // Recorded: floor throws travel 36/44/52/60/68 cycles at distances 1 to 5.
    const endCycle = 28 + 8 * Math.max(1, distance(source, target));
    const sender = state.player.getPacketSender();
    sender.sendGraphic(c.Graphic.atHeight(ids.pickaxeSummon, 50), source);
    sender.sendProjectile(source, target, 0, endCycle, ids.pickaxe, 0, 0, state.player, PICKAXE_START_CYCLE, 0, 0);
    sender.sendSoundEffect(SOUND.pickaxe);
    state.pending.push({ kind: 'pickaxe', due: state.clock + Math.floor(endCycle / 30), max: 15 });
  }

  /** An attack landing on Treus, also one that misses: only his own fighter's, while he is there to be hit. */
  function attacked({ npc, hit }) {
    const state = npc.__hauntedMineEncounter;
    if (!state || states.get(state.player) !== state) return;
    const hittable = state.phase === 'visible' || state.phase === 'fading';
    if (!active(state) || !hittable || hit.getAttacker()?.getAsPlayer?.() !== state.player) {
      hit.setTotalDamage(0); return;
    }
    if (state.phase === 'visible' && Math.random() < FADE_CHANCE) state.leaving = true;
  }

  class RoomArea extends c.Area {
    constructor() { super([new c.Boundary(ROOM.minX, ROOM.maxX, ROOM.minY, ROOM.maxY, ROOM.plane)]); }
    process(actor) { if (actor.isPlayer()) tick(actor.getAsPlayer()); }
    postEnter(actor) {
      if (actor.isNpc() && actor.getAsNpc().getId() === ids.key) {
        const npc = actor.getAsNpc();
        npc.getMovementCoordinator().setRadius(0);
        npc.getMovementQueue().reset(); npc.getMovementQueue().setBlockMovement(true);
        return;
      }
      if (actor.isPlayer() && states.has(actor.getAsPlayer())) tick(actor.getAsPlayer());
    }
    postLeave(actor, logout) {
      if (!actor.isPlayer()) return;
      const player = actor.getAsPlayer(), state = states.get(player);
      if (!state) return;
      if (logout || !alive(player)) stop(player); else leaveRoom(state);
    }
    canAttack(attacker, target) {
      const state = target?.__hauntedMineEncounter;
      if (state && (attacker !== state.player || !active(state) || state.phase !== 'visible')) return false;
      return null;
    }
    /** Others in the room see him, but he is his own fighter's. */
    npcAggression(player, npc) { return npc?.__hauntedMineEncounter ? false : null; }
    canFreeze(target) { return target?.__hauntedMineEncounter ? false : null; }
    canNpcStep(npc) { return npc.__hauntedMineEncounter || npc.getId() === ids.key ? false : null; }
  }
  function logout({ player }) { stop(player); }
  function shutdown() { for (const player of [...states.keys()]) stop(player); }
  const area = new RoomArea();
  api.registerArea(area);
  api.registerNpcCombatMethodProvider([ids.boss], ControlledCombat, { singleton: false });
  api.onNpcHitModify(attacked);
  api.onPlayerLogout(logout);
  api.onServerShutdown(shutdown);
  return { start, stop, fall, get: player => states.get(player), area, reachable, ids, tick, carts };
}

module.exports = { createTreusEncounter, ROOM, PLACES };
