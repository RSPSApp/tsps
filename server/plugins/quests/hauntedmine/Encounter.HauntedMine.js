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
const key = at => `${at.getX()},${at.getY()}`;
const distance = (a, b) => Math.max(Math.abs(a.getX() - b.getX()), Math.abs(a.getY() - b.getY()));
const inside = at => at?.getZ() === ROOM.plane && at.getX() >= ROOM.minX && at.getX() <= ROOM.maxX
  && at.getY() >= ROOM.minY && at.getY() <= ROOM.maxY;

function createTreusEncounter(api, { onRetire = () => {} } = {}) {
  const c = api.core;
  const states = new Map();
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
    cartTravel: id('getSeqId', 'hauntedmine_cart_travel'),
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
      if (npc.getId() === ids.cart) carts.push({ npc, home: npc.getLocation().clone() });
    }
    for (let x = ROOM.minX; x <= ROOM.maxX; x++) for (let y = ROOM.minY; y <= ROOM.maxY; y++) {
      const at = new c.Location(x, y, ROOM.plane);
      if (c.MapObjects.getObjectsAt(at, null).some(loc => railIds.has(loc.getId()))) rails.set(key(at), at);
    }
    // A cart guards the straight run it is placed on, not every connected branch in the mine.
    for (const cart of carts) {
      const at = cart.home;
      const span = (dx, dy) => {
        let count = 1;
        for (const sign of [-1, 1]) for (let n = 1; n < 32; n++) {
          if (!rails.has(`${at.getX() + dx * n * sign},${at.getY() + dy * n * sign}`)) break;
          count++;
        }
        return count;
      };
      cart.axis = span(1, 0) >= span(0, 1) ? 'x' : 'y';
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
      cart.npc.getMovementQueue().reset(); cart.npc.moveTo(cart.home.clone()); cart.motion = null;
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
    player.getPacketSender().clearHintArrow();
    if (retire) onRetire(player);
    resetMachinery();
  }

  function suspend(state) {
    if (!states.has(state.player) || state.suspended) return;
    state.suspended = true; pause(state); state.player.getPacketSender().clearHintArrow();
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

  function cartStep(cart, target) {
    const from = cart.npc.getLocation(), horizontal = cart.axis === 'x';
    if (horizontal ? target.getY() !== cart.home.getY() : target.getX() !== cart.home.getX()) return null;
    if (!rails.has(key(target))) return null;
    const to = new c.Location(from.getX() + (horizontal ? Math.sign(target.getX() - from.getX()) : 0),
      from.getY() + (horizontal ? 0 : Math.sign(target.getY() - from.getY())), ROOM.plane);
    return rails.has(key(to)) ? to : null;
  }

  function stepMachinery() {
    if (machineryCycle === now()) return;
    machineryCycle = now();
    const fighters = [...states.values()].filter(state => active(state) && now() >= state.readyAt);
    for (const cart of carts) {
      cart.motion = null;
      if (!cart.npc.isRegistered()) continue;
      const from = cart.npc.getLocation();
      const target = fighters.filter(s => rails.has(key(s.player.getLocation())))
        .sort((a, b) => distance(from, a.player.getLocation()) - distance(from, b.player.getLocation()))
        .find(s => cartStep(cart, s.player.getLocation()));
      if (!target) continue;
      const to = cartStep(cart, target.player.getLocation());
      cart.motion = { cycle: now(), from: from.clone(), to: to.clone() };
      animate(cart.npc, ids.cartTravel); cart.npc.exactMove(to);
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
      player.getPacketSender().sendEntityHint(state.npc);
    }
    if (state.npc.getHitpoints() <= 0) { pause(state); return; } // The quest's death hook awards progress.
    if (now() < state.readyAt) return;
    if (state.phase === 'intro') {
      state.phase = 'visible'; state.npc.getCombat().attack(player);
      player.getPacketSender().sendEntityHint(state.npc);
      // RSProx (rev 243 run, ticks 1484-1497): Treus does not wait to be attacked. His spawn tile
      // is walled in, so seven ticks after the summon he fades out and glides to open floor
      // (visible again at T+13), where the fight starts.
      if (!state.engaged) state.firstFadeAt = now() + FIRST_FADE_TICKS;
    }
    stepMachinery();
    // Each owner is tested on their own post-movement turn; a second fighter must not
    // be hit using the position they occupied before their movement this cycle.
    for (const cart of carts) {
      const motion = cart.motion;
      if (motion?.cycle === now() && (key(player.getLocation()) === key(motion.from)
          || key(player.getLocation()) === key(motion.to))) deal(state, 'cart', 9);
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
      if (tile) state.npc.moveTo(tile);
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
    const crane = cranes.find(item => item.npc.isRegistered() && craneDistance(item, player.getLocation()) <= 1);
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
    } else if (!carts.some(cart => cart.npc.isRegistered() && cartStep(cart, player.getLocation()) !== null)) {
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
