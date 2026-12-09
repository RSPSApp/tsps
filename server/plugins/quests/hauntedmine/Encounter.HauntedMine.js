"use strict";

// Wiki: Treus Dayth / Haunted Mine. Cache gamevals supply actors, rails and animations.
// Timings not pinned by a retail recording are listed in docs/haunted-mine-treus-dayth.md.
const ROOM = Object.freeze({ minX: 2778, maxX: 2798, minY: 4443, maxY: 4463, plane: 0 });
const CARDINALS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const ATTACK_PERIOD = 4;
// RSProx recording 1768: fade-in occurs 5-17 ticks after fade-out; faded steps cover 1-2 tiles.
const MIN_GLIDE_TICKS = 5;
/** Captured: the first fade-out lands this many ticks after the introduction ends (summon + 7). */
const FIRST_FADE_TICKS = 4;
/**
 * Captured (rev 243 run): reappear to fade-out took 7, 5 and 5 ticks at 14, 10 and 6 of 30 health
 * bar, and at 3 of 30 Treus was still visible 4 ticks after reappearing when he died. The window
 * shrinks with his hitpoints but never below this, so delayed ranged and magic hits can land.
 */
const MIN_VISIBLE_TICKS = 5;
const MAX_GLIDE_TICKS = 17;
const PICKAXE_START_CYCLE = 20;
const SOUND = Object.freeze({ summon: 1594, fadeOut: 1599, glide: 1598, glideAttack: 1602, fadeIn: 1601, pickaxe: 1611, crane: 1608 });
const EXIT_TIMEOUT = 1000;
/**
 * The chamber carts' runs, by spawn tile (npc-spawns.json) and the run's other end. The carts
 * rest at either end: rsprox 1768, 1846, 3063, local 1000344 and the rev 243 run show each cart
 * at these tiles; the 2781-2795 run was recorded end to end (rev 243 run, ticks 1567-1600).
 * Ours: the two short runs on y 4456 were never recorded moving; their ends are the tiles the
 * carts were seen on.
 */
const CART_RUNS = Object.freeze([
  { home: [2781, 4462], far: [2795, 4462] },
  { home: [2783, 4446], far: [2783, 4453] },
  { home: [2785, 4447], far: [2785, 4452] },
  { home: [2785, 4456], far: [2783, 4456] },
  { home: [2791, 4447], far: [2791, 4452] },
  { home: [2791, 4456], far: [2794, 4456] },
  { home: [2793, 4446], far: [2793, 4454] },
]);
/** Recorded twice (ticks 1565 to 1567, 1585 to 1587): a cart sets off 2 ticks after the player steps on its run. */
const CART_START_TICKS = 2;
/** Recorded exact move of a player shoved by a chamber cart (ticks 1569-1580): client cycles 10 to 30. */
const CART_SHOVE_CYCLES = Object.freeze({ startCycle: 10, endCycle: 30 });
/** Wiki (Treus Dayth): a cart deals up to 9 damage for every tick it pushes the player. */
const CART_MAX_HIT = 9;
const CART_HIT_SOUND = 1603; // cart_hit
const HINT_VARBIT = 14192; // current_hint_arrow
const HINT_NPC = 7;
const key = at => `${at.getX()},${at.getY()}`;
const distance = (a, b) => Math.max(Math.abs(a.getX() - b.getX()), Math.abs(a.getY() - b.getY()));
const { createShove } = require("./Shove.HauntedMine");
const inside = at => at?.getZ() === ROOM.plane && at.getX() >= ROOM.minX && at.getX() <= ROOM.maxX
  && at.getY() >= ROOM.minY && at.getY() <= ROOM.maxY;

function createTreusEncounter(api, { onRetire = () => {} } = {}) {
  const c = api.core;
  const states = new Map();
  const shover = createShove(api);
  const cranes = [], carts = [], rails = new Map();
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
  // Only cache-placed rail tiles can be used by the carts. Never route a cart off the actual track network.
  const railIds = new Set(['lotr_trackstraight', 'lotr_trackcurve_a', 'lotr_trackcurve_b', 'lotr_trackcurve_c',
    'lotr_trackcurve_d', 'lotr_track_points_a', 'lotr_track_points_b', 'lotr_track_points_c', 'lotr_track_points_d',
    'lotr_track_points_a_mirrored', 'lotr_track_points_b_mirrored', 'lotr_track_points_c_mirrored',
    'lotr_track_points_d_mirrored', 'track_points_a'].map(name => id('getLocId', name)));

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
  // Cache sequence lengths are 20 ms client cycles; the server runs 600 ms ticks.
  const craneSequenceCycles = c.CacheDefinitions.getSeq(ids.craneAttack).frameLengths.reduce((a, b) => a + b, 0);
  // The last frame remains visible at its terminal cycle; finish on the following cycle.
  const craneSwingTicks = Math.max(1, Math.ceil((craneSequenceCycles + 1) / 30));

  const ranged = new StrikeMethod(c.CombatType.RANGED), melee = new StrikeMethod(c.CombatType.MELEE);
  const now = () => c.World.getProcessCycle();
  const alive = player => player.isRegistered() && player.getHitpoints() > 0 && !player.isDyingReturn?.();
  const active = state => states.get(state.player) === state && !state.suspended && alive(state.player)
    && inside(state.player.getLocation()) && state.npc.isRegistered() && state.npc.getHitpoints() > 0;
  const animate = (npc, animation) => npc.performAnimation(new c.Animation(animation));
  const randomDamage = max => Math.floor(Math.random() * (max + 1));
  const pause = state => { state.pending = []; state.npc.getCombat().clearInteraction(false); };

  function loadMachinery() {
    if (machineryLoaded) return;
    machineryLoaded = true;
    for (const npc of c.World.getNpcs()) {
      if (!npc?.isRegistered?.() || !inside(npc.getLocation()) || npc.getOwner()) continue;
      if (npc.getId() === ids.crane) cranes.push({ npc, next: -1 });
      if (npc.getId() !== ids.cart) continue;
      const at = npc.getLocation();
      const run = CART_RUNS.find(item => item.home[0] === at.getX() && item.home[1] === at.getY());
      // A cart spawned off the recorded runs stays where it is.
      if (!run) continue;
      npc.getMovementQueue().reset(); npc.getMovementQueue().setBlockMovement(true);
      carts.push({ npc, home: at.clone(), dx: Math.sign(run.far[0] - run.home[0]),
        dy: Math.sign(run.far[1] - run.home[1]),
        length: Math.abs(run.far[0] - run.home[0]) + Math.abs(run.far[1] - run.home[1]),
        at: 0, heading: 1, rolling: false, startAt: null, movedAt: -1 });
    }
    for (let x = ROOM.minX; x <= ROOM.maxX; x++) for (let y = ROOM.minY; y <= ROOM.maxY; y++) {
      const at = new c.Location(x, y, ROOM.plane);
      if (c.MapObjects.getObjectsAt(at, null).some(loc => railIds.has(loc.getId()))) rails.set(key(at), at);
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

  function chooseLanding(state) {
    const candidates = reachable(state.player).filter(at => distance(at, state.player.getLocation()) >= 2
      && !cranes.some(crane => craneDistance(crane, at) === 0)
      && CARDINALS.filter(([dx, dy]) => c.RegionManager.canMove(at.getX(), at.getY(), at.getX() + dx,
        at.getY() + dy, ROOM.plane, 1, 1, null)).length >= 2);
    const different = candidates.filter(at => distance(at, state.npc.getLocation()) >= 4);
    const choices = different.length ? different : candidates;
    return choices.length ? choices[Math.floor(Math.random() * choices.length)] : null;
  }

  function resetMachinery() {
    if ([...states.values()].some(active)) return;
    for (const cart of carts) if (cart.npc.isRegistered()) {
      if (!cart.npc.getLocation().equals(cart.home)) cart.npc.moveTo(cart.home.clone());
      Object.assign(cart, { at: 0, heading: 1, rolling: false, startAt: null, movedAt: -1 });
    }
    for (const crane of cranes) { crane.next = -1; crane.swing = null; crane.npc.setFaceAngle(null); }
    machineryCycle = -1;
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

  function start(player, npc, { introTicks = 3 } = {}) {
    // Replacing a stale encounter must not clear the quest's newly assigned actor.
    stop(player, { retire: false });
    loadMachinery();
    const state = { player, npc, readyAt: now() + introTicks, phase: 'intro', nextAttack: now() + introTicks,
      nextFade: Infinity, pending: [], engaged: false, lastCycle: -1, suspended: false };
    states.set(player, state); npc.__hauntedMineEncounter = state;
    npc.setFlag("combat:no-retreat");
    npc.getMovementQueue().reset(); npc.getMovementQueue().setBlockMovement(true);
    if (!inside(player.getLocation())) suspend(state);
    return state;
  }

  /**
   * Points the flashing arrow at Treus, or clears it. Recorded at the end of the summon (rev 243
   * run, tick 1491): current_hint_arrow to 7, the arrow reset, then the arrow on his NPC index.
   */
  function hint(player, npc) {
    const sender = player.getPacketSender();
    sender.sendVarbit(HINT_VARBIT, npc ? HINT_NPC : 0);
    sender.clearHintArrow();
    if (npc) sender.sendEntityHint(npc);
  }

  function deal(state, kind, max) {
    if (!active(state)) return;
    if (kind === 'crane' || kind === 'cart') {
      const damage = randomDamage(max);
      state.player.getCombat().getHitQueue().addPendingDamage([new c.HitDamage(damage, damage ? c.HitMask.RED : c.HitMask.BLUE)]);
      return;
    }
    const method = kind === 'pickaxe' ? ranged : melee;
    const hit = new c.PendingHit(state.npc, state.player, method, { delay: 0, rollAccuracy: true });
    c.CombatFactory.applyStyleDamage(hit, max, { bypassProtectionPrayer: kind === 'pickaxe' });
    if (kind === 'pickaxe' && c.PrayerHandler.isActivated(state.player, c.PrayerHandler.PROTECT_FROM_MISSILES)) {
      hit.setTotalDamage(Math.floor(hit.getTotalDamage() * 2 / 3));
    }
    state.player.getCombat().getHitQueue().addPendingHit(hit, now());
  }

  const craneDistance = (crane, at) => {
    const origin = crane.npc.getLocation(), size = crane.npc.getSize();
    return Math.max(origin.getX() - at.getX(), at.getX() - origin.getX() - size + 1,
      origin.getY() - at.getY(), at.getY() - origin.getY() - size + 1, 0);
  };

  /**
   * Whether `at` is directly beside the crane: against one of its sides, not at a corner (Wiki,
   * Treus Dayth: "the square directly adjacent to them"). Recorded: every swing aimed at such a
   * tile, and a tick spent at a corner drew none (rev 243 run, ticks 1507 and 1512).
   */
  const besideCrane = (crane, at) => {
    const origin = crane.npc.getLocation(), size = crane.npc.getSize();
    const dx = Math.max(origin.getX() - at.getX(), at.getX() - origin.getX() - size + 1, 0);
    const dy = Math.max(origin.getY() - at.getY(), at.getY() - origin.getY() - size + 1, 0);
    return dx + dy === 1;
  };

  // Snap the fixed machinery toward the attacked side before its swing starts.
  // Eight sectors keep its damage direction tied to the rendered attack, not all sides.
  function craneBearing(crane, at) {
    const origin = crane.npc.getLocation(), half = (crane.npc.getSize() - 1) / 2;
    const dx = at.getX() - origin.getX() - half, dy = at.getY() - origin.getY() - half;
    return (Math.round(Math.atan2(-dx, -dy) * 4 / Math.PI) * 256) & 2047;
  }

  function nextRailStep(from, target) {
    if (!rails.has(key(from)) || !rails.has(key(target))) return null;
    const queue = [from], visited = new Set([key(from)]), parents = new Map();
    for (let cursor = 0; cursor < queue.length; cursor++) {
      const at = queue[cursor];
      if (key(at) === key(target)) {
        let step = at;
        while (parents.has(key(step)) && key(parents.get(key(step))) !== key(from)) step = parents.get(key(step));
        return key(at) === key(from) ? from : step;
      }
      for (const [dx, dy] of CARDINALS) {
        const to = rails.get(`${at.getX() + dx},${at.getY() + dy}`);
        if (!to || visited.has(key(to))) continue;
        visited.add(key(to)); parents.set(key(to), at); queue.push(to);
      }
    }
    return null;
  }

  const cartTile = (cart, at = cart.at) => new c.Location(cart.home.getX() + cart.dx * at,
    cart.home.getY() + cart.dy * at, ROOM.plane);

  /** Whether `at` is a tile of the cart's run. */
  function onRun(cart, at) {
    const n = (at.getX() - cart.home.getX()) * cart.dx + (at.getY() - cart.home.getY()) * cart.dy;
    return at.getZ() === ROOM.plane && n >= 0 && n <= cart.length && cartTile(cart, n).equals(at);
  }

  /**
   * One tick of the carts, once a world cycle. A resting cart sets off for the other end of its
   * run once a fighter steps on the run, and does not stop on the way (recorded: 14 tiles in 14
   * ticks, as teleports without the jump flag and without an animation).
   */
  function stepMachinery() {
    if (machineryCycle === now()) return;
    machineryCycle = now();
    const fighters = [...states.values()].filter(state => active(state) && now() >= state.readyAt);
    for (const cart of carts) {
      if (!cart.npc.isRegistered()) continue;
      if (!cart.rolling) {
        if (cart.startAt == null && fighters.some(s => onRun(cart, s.player.getLocation()))) {
          cart.startAt = now() + CART_START_TICKS;
        }
        if (cart.startAt == null || now() < cart.startAt) continue;
        cart.startAt = null; cart.rolling = true;
      }
      cart.at += cart.heading; cart.movedAt = now();
      cart.npc.teleportInView(cartTile(cart));
      if (cart.at === 0 || cart.at === cart.length) { cart.rolling = false; cart.heading = -cart.heading; }
    }
  }

  function tick(player) {
    const state = states.get(player);
    if (!state || state.lastCycle === now()) return;
    state.lastCycle = now();
    if (!alive(player) || !state.npc.isRegistered()) { stop(player); return; }
    if (!inside(player.getLocation())) { suspend(state); return; }
    if (state.suspended) {
      state.suspended = false; state.expiry?.stop(); state.pending = []; state.nextAttack = now() + ATTACK_PERIOD;
      if (state.phase === 'visible') state.npc.getCombat().attack(player);
      hint(player, state.npc);
    }
    if (state.npc.getHitpoints() <= 0) { pause(state); return; } // The quest's death hook awards progress.
    if (now() < state.readyAt) return;
    if (state.phase === 'intro') {
      state.phase = 'visible'; state.npc.getCombat().attack(player);
      hint(player, state.npc);
      // RSProx (rev 243 run, ticks 1484-1497): Treus does not wait to be attacked. His spawn tile
      // is walled in, so seven ticks after the summon he fades out and glides to open floor
      // (visible again at T+13), where the fight starts.
      if (!state.engaged) state.firstFadeAt = now() + FIRST_FADE_TICKS;
    }
    stepMachinery();
    // Each owner is tested on their own post-movement turn; a second fighter must not
    // be hit using the position they occupied before their movement this cycle.
    const cart = carts.find(item => item.movedAt === now() && item.npc.isRegistered()
      && item.npc.getLocation().equals(player.getLocation()));
    if (cart) {
      // A cart that just reached its end has already turned: it pushed the way it came.
      const travel = cart.rolling ? cart.heading : -cart.heading;
      shover.shove(player, cart.dx * travel, cart.dy * travel, { ...CART_SHOVE_CYCLES, again: cart.rolling });
      deal(state, 'cart', CART_MAX_HIT);
      player.getPacketSender().sendSoundEffect(CART_HIT_SOUND);
    } else {
      shover.release(player);
    }
    for (const hit of state.pending.filter(h => h.due <= now())) {
      if (hit.kind !== 'crane' || hit.source.npc.isRegistered()) deal(state, hit.kind, hit.max);
    }
    state.pending = state.pending.filter(h => h.due > now());
    let reappeared = false;
    if (state.phase === 'fading' && now() > state.fadeAt) {
      state.npc.setNpcTransformationId(ids.faded); state.npc.setUntargetable(true);
      state.phase = 'faded';
    }
    if (state.phase === 'faded') {
      // Replay small per-tick displacements through scenery, rather than one long exactMove.
      const ticksLeft = Math.max(1, state.appearAt - now() + 1);
      const steps = Math.min(2, Math.ceil(state.glidePath.length / ticksLeft));
      let tile;
      for (let i = 0; i < steps; i++) tile = state.glidePath.shift();
      // Recorded as teleports without the jump flag (ticks 1492-1496): the arrow stays on him.
      if (tile) state.npc.teleportInView(tile);
      if (now() >= state.appearAt && !state.glidePath.length) {
        state.npc.getCombat().attack(player);
        animate(state.npc, ids.fadeIn);
        player.getPacketSender().sendSoundEffect(SOUND.fadeIn);
        state.phase = 'appearing'; state.visibleAt = now() + 1;
      }
    } else if (state.phase === 'appearing' && now() >= state.visibleAt) {
      state.npc.setNpcTransformationId(-1); state.npc.setUntargetable(false);
      reappeared = true;
      state.phase = 'visible';
      state.nextFade = now() + visibleTicks(state);
    } else if (state.phase === 'visible' && (state.engaged ? now() >= state.nextFade
        : state.firstFadeAt != null && now() >= state.firstFadeAt)) {
      const landing = chooseGlideLanding(state);
      if (landing) {
        animate(state.npc, ids.fadeOut);
        player.getPacketSender().sendSoundEffect(SOUND.fadeOut);
        player.getPacketSender().sendSoundEffect(SOUND.glide);
        // Captured: a hit landing on the fade-out tick still counts (ticks 1611, 1632 and 1653);
        // Treus stops taking hits once he turns into the faded form on the next tick.
        state.npc.getCombat().clearInteraction(false);
        state.glidePath = glidePath(state.npc.getLocation(), landing);
        state.phase = 'fading'; state.fadeAt = now(); state.firstFadeAt = null;
        state.appearAt = now() + Math.max(MIN_GLIDE_TICKS, Math.ceil(state.glidePath.length / 2));
      }
    }
    if (now() < state.nextAttack) return;
    state.nextAttack = now() + ATTACK_PERIOD;
    const crane = cranes.find(item => item.npc.isRegistered() && besideCrane(item, player.getLocation()));
    if (crane) {
      if (crane.next <= now()) {
        const bearing = craneBearing(crane, player.getLocation());
        crane.npc.setFaceAngle(bearing, true);
        animate(crane.npc, ids.craneAttack);
        player.getPacketSender().sendSoundEffect(SOUND.crane);
        crane.next = now() + craneSwingTicks + 2;
        crane.swing = { startAt: now(), bearing };
      }
      if (crane.swing?.startAt === now() && craneBearing(crane, player.getLocation()) === crane.swing.bearing) {
        // The recorded hit follows a moving player. Eligibility is committed when the swing starts.
        summonHazard(state, reappeared);
        deal(state, 'crane', 10);
      }
    } else if (!carts.some(cart => cart.npc.isRegistered() && onRun(cart, player.getLocation()))) {
      const close = distance(player.getLocation(), state.npc.getLocation()) <= 1 && state.phase === 'visible';
      const kind = close && Math.random() < 0.25 ? 'melee' : 'pickaxe';
      if (kind === 'pickaxe') {
        summonHazard(state, reappeared);
        const target = player.getLocation().clone();
        const tiles = reachable(player).filter(at => distance(at, target) >= 1 && distance(at, target) <= 5
          && !at.equals(state.npc.getLocation()));
        const source = tiles.length ? tiles[Math.floor(Math.random() * tiles.length)] : target;
        // RSProx 1768: floor throws travel 36/44/60/68 cycles at distances 1/2/4/5.
        const endCycle = 28 + 8 * Math.max(1, distance(source, target));
        const sender = player.getPacketSender();
        sender.sendGraphic(c.Graphic.atHeight(ids.pickaxeSummon, 50), source);
        sender.sendProjectile(source, target, 0, endCycle, ids.pickaxe, 0, 0, player, PICKAXE_START_CYCLE, 0, 0);
        sender.sendSoundEffect(SOUND.pickaxe);
        state.pending.push({ kind, due: now() + Math.floor(endCycle / 30), max: 15 });
      } else {
        if (state.phase === 'visible' && !reappeared) animate(state.npc, ids.attack);
        state.pending.push({ kind, due: now() + 1, max: 8 });
      }
    }
  }

  function summonHazard(state, reappeared) {
    // Preserve the fade sequences on their own tick, including body restoration.
    if (state.phase !== 'fading' && state.phase !== 'appearing' && !reappeared) {
      animate(state.npc, ids.summon);
      if (state.phase === 'faded') state.player.getPacketSender().sendSoundEffect(SOUND.glideAttack);
    }
    if (!state.summoned) {
      state.summoned = true;
      state.player.getPacketSender().sendSoundEffect(SOUND.summon);
    }
  }

  function glidePath(from, to) {
    const path = [];
    let x = from.getX(), y = from.getY();
    // Collision is intentionally ignored only while intangible. Landing remains walkable.
    while (x !== to.getX()) { x += Math.sign(to.getX() - x); path.push(new c.Location(x, y, ROOM.plane)); }
    while (y !== to.getY()) { y += Math.sign(to.getY() - y); path.push(new c.Location(x, y, ROOM.plane)); }
    return path;
  }

  function chooseGlideLanding(state) {
    const from = state.npc.getLocation();
    const candidates = reachable(state.player).filter(at => {
      const length = Math.abs(at.getX() - from.getX()) + Math.abs(at.getY() - from.getY());
      return length >= MIN_GLIDE_TICKS && length <= MAX_GLIDE_TICKS * 2
        && !cranes.some(crane => craneDistance(crane, at) === 0);
    });
    return candidates.length ? candidates[Math.floor(Math.random() * candidates.length)] : null;
  }

  function visibleTicks(state) {
    return Math.max(MIN_VISIBLE_TICKS, Math.ceil(16 * state.npc.getHitpoints() / state.npc.getMaxHitpoints()));
  }

  function attacked({ npc, hit }) {
    const state = npc.__hauntedMineEncounter;
    if (!state || states.get(state.player) !== state) return;
    const hittable = state.phase === 'visible' || state.phase === 'fading';
    if (!active(state) || !hittable || hit.getAttacker()?.getAsPlayer?.() !== state.player) {
      hit.setTotalDamage(0); return;
    }
    if (!state.engaged) { state.engaged = true; state.firstFadeAt = null; state.nextFade = now() + visibleTicks(state); }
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
      if (logout || !alive(player)) stop(player); else suspend(state);
    }
    canAttack(attacker, target) {
      const state = target?.__hauntedMineEncounter;
      if (state && (attacker !== state.player || !active(state) || state.phase !== 'visible')) return false;
      return null;
    }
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
  return { start, stop, get: player => states.get(player), area, reachable, nextRailStep, ids, tick };
}

module.exports = { createTreusEncounter, ROOM };
