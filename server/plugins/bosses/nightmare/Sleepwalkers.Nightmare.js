/**
 * Sleepwalkers, as captured: two ticks after she takes her blast form, the message and sleepwalkers
 * rising by the totems, walking to her from their fourth tick (95 of 95), those of Phosani's last wave and of her desperation
 * from their seventh (68 of 68, rsprox 553, 554, 1148, 1156, 1764, 3284, 3346, 3389); one that reaches her is absorbed.
 * She blasts once the last of them is gone: three ticks after the hit that killed it, or after it is
 * absorbed (it's removed two ticks after that animation) - 7 to 16 ticks after they rise (1875 14700, 16978). The blast lands on everyone two ticks
 * after its graphic, and nine ticks after her animation she restores her shield.
 *
 * Any damage kills one (they have 10 hitpoints; Phosani's always take a max hit, Wiki). The blast
 * does 5 if none reached her, and 144 more spread over the ones that did (Wiki's table; with every
 * one absorbed it always kills). The Nightmare sends one per player in the dream (up to 24),
 * Phosani's two, three, then four. In Phosani's desperation phase they come one at a time, every
 * 8 ticks (rsprox 1148 7173-7197, 559 19679-19695), and do 15 each: the blast's petals two ticks after one is absorbed and the hit
 * two after that (9 of 9 in 1148 and 1156, for example 1156 29581, 29583, 29585), neither once she is dying (553 3325).
 */
const Common = require("./Common.Nightmare");

const MAX = 24;

function howMany(fight) {
  if (fight.phosani) return Common.data.sleepwalkers.phosaniCounts[fight.phase - 1] ?? 4;
  return Math.max(1, Math.min(MAX, fight.players().length));
}

function rise(fight, tile, desperate = false) {
  const { sleepwalkers, npcs } = Common.data;
  const id = fight.phosani ? npcs.phosani.sleepwalker : Common.pick(npcs.sleepwalkers);
  const npc = fight.dream.spawn(id, [...tile, Common.data.arena.plane]);
  if (!npc) return null;
  npc.__nightmareFight = fight;
  const last = fight.phosani && fight.phase >= fight.phaseCount;
  npc.__nightmareWalker = { walkAt: fight.tick + (desperate || last ? sleepwalkers.phosaniLastWalkTicks : sleepwalkers.walkTicks), desperate };
  npc.performAnimation(Common.animation(sleepwalkers.spawnAnim));
  npc.setScriptedMovement?.(true);
  fight.walkers.push(npc);
  return npc;
}

/** Her blast form: the sleepwalkers come, she blasts, then `done` (her next phase). */
function summon(fight, done) {
  const { sleepwalkers, fight: messages } = Common.data;
  const state = { spawned: 0, absorbed: 0, risen: false, blasted: false, readyAt: 0, done };
  fight.sleepwalkState = state;
  fight.at(sleepwalkers.spawnTicks, () => {
    const players = fight.players();
    for (const player of players) {
      player.sendMessage(messages.messages.charging);
      Common.sounds(player, [sleepwalkers.spawnSound]);
    }
    const tiles = Common.shuffled(sleepwalkers.tiles);
    const total = howMany(fight);
    for (let i = 0; i < total; i++) if (rise(fight, tiles[i % tiles.length])) state.spawned++;
    state.risen = true;
    state.readyAt = fight.tick + 1;
    // Should one never reach her nor die, she takes them all in at the latest captured blast.
    fight.at(sleepwalkers.latestBlastTicks, () => {
      if (fight.sleepwalkState !== state || state.blasted) return;
      state.dying = [];
      for (const { __nightmareWalker: walker } of fight.walkers) if (!walker.desperate) walker.reached = true;
    });
  });
}

/** The last sleepwalker gone: her blast, then her shield nine ticks after it. */
function blastWhenClear(fight) {
  const state = fight.sleepwalkState;
  if (!state || !state.risen || state.blasted || fight.stopped) return;
  if (fight.walkers.some((npc) => !npc.__nightmareWalker?.desperate) || fight.tick < state.readyAt) return;
  if (!animated(fight, state)) return;
  state.blasted = true;
  blast(fight, state);
  const { sleepwalkers, fight: messages } = Common.data;
  fight.at(sleepwalkers.restoreTicks, () => {
    if (fight.stopped || fight.sleepwalkState !== state) return;
    fight.sleepwalkState = null;
    const last = fight.phase >= fight.phaseCount;
    if (!last) for (const player of fight.players()) player.sendMessage(messages.messages.restores);
    state.done();
  });
}

/**
 * Waits for the last one's death animation: live blasts a tick after it (rsprox 1757 4268-4269,
 * 3346 13 of 16 waves, the other three after an absorb), and one that walks falls two ticks after the killing hit (walkerDying).
 * The animation's own server tick is what counts, hence the process cycle rather than the fight's tick.
 */
function animated(fight, state) {
  const cycle = Common.core.World.getProcessCycle();
  if (state.dying?.length) {
    const waiting = [];
    for (const npc of state.dying) {
      if (npc.isRegistered()) waiting.push(npc);
      else state.animationCycle = cycle; // gone without an animation: the removal is the anchor
    }
    state.dying = waiting;
    if (waiting.length > 0) return false;
  }
  return state.animationCycle == null || cycle > state.animationCycle;
}

/**
 * One that hasn't set off falls on the killing hit's own tick, also if it was to take its first step on it (117 of 117 in fourteen
 * recordings), one that walks two ticks after it (386 of 386). Neither steps on the tick of the hit. Her blast comes three ticks after
 * the last hit however it falls (112 of 144 waves; two in the other 32, all of ones that walked). The engine's own times, a tick after and three, are those as she dies (clear).
 */
function walkerDying(event) {
  const { npc } = event;
  const walker = npc?.__nightmareWalker;
  if (!walker || walker.withHer) return;
  const fight = npc.__nightmareFight;
  if (walker.stopped === undefined) {
    npc.getMovementQueue().reset();
    if (fight.walkers.includes(npc)) hold(fight, npc, 3);
  }
  if (walker.setOffAt === undefined || (walker.setOffAt === fight.tick && walker.stopped === undefined)) {
    event.animateNow = true;
    return;
  }
  event.animateAtOnce = walker.stopped === true;
  event.preventDeath = !walker.stopped;
  if (walker.stopped !== undefined) return;
  walker.stopped = false;
  fight.at(1, () => {
    walker.stopped = true;
    if (npc.isRegistered()) npc.appendDeath();
  });
}

/** Killed: her blast waits for its death animation (animated), unless that has started. */
function died(fight, npc) {
  fight.walkers = fight.walkers.filter((other) => other !== npc);
  const state = fight.sleepwalkState;
  if (!state || npc.__nightmareWalker?.desperate || npc.__nightmareWalker?.fell) return;
  (state.dying ??= []).push(npc);
}

/** Her death animation has started: the tick the client is shown it, the blast one after. */
function deathAnimated({ npc }) {
  const walker = npc?.__nightmareWalker;
  if (!walker) return;
  walker.fell = true;
  const state = npc.__nightmareFight?.sleepwalkState;
  if (!state || walker.desperate) return;
  state.dying = state.dying?.filter((other) => other !== npc);
  state.animationCycle = Common.core.World.getProcessCycle();
}

/** One left the walk: the blast waits a tick after a death animation, three after an absorb. */
function gone(fight, npc, ticks) {
  fight.walkers = fight.walkers.filter((other) => other !== npc);
  hold(fight, npc, ticks);
}

/** Her blast waits `ticks` from now at least, for `npc` of the wave. */
function hold(fight, npc, ticks) {
  const state = fight.sleepwalkState;
  if (state && !npc.__nightmareWalker?.desperate) state.readyAt = Math.max(state.readyAt, fight.tick + ticks);
}

function blast(fight, state) {
  if (fight.stopped) return;
  const { sleepwalkers } = Common.data;
  fight.boss.performAnimation(Common.animation(sleepwalkers.blastAnim));
  for (const player of fight.players()) Common.sounds(player, sleepwalkers.blastSounds);
  const absorbed = state.absorbed;
  const spawned = Math.max(1, state.spawned);
  fight.at(sleepwalkers.impactTicks, () => petals(fight));
  fight.at(sleepwalkers.impactTicks + sleepwalkers.hitTicks, () => {
    for (const player of fight.players()) Common.damage(player, blastDamage(absorbed, spawned), fight, true);
  });
}

/** What shows a hit of hers on everyone, `hitTicks` before it lands. */
function petals(fight) {
  const { sleepwalkers } = Common.data;
  for (const player of fight.players()) {
    player.performGraphic(Common.graphic(sleepwalkers.impact));
    Common.sounds(player, [sleepwalkers.impactSound]);
  }
}

/** The blast: 5, and 144 more spread over the sleepwalkers that reached her (Wiki's table). */
function blastDamage(absorbed, spawned) {
  const { minDamage, fullDamage } = Common.data.sleepwalkers;
  return minDamage + Math.floor((fullDamage * absorbed) / Math.max(1, spawned));
}

/** One reached her: absorbed, gone two ticks later. */
function absorb(fight, npc) {
  gone(fight, npc, Common.data.sleepwalkers.absorbBlastTicks);
  npc.performAnimation(Common.animation(Common.data.sleepwalkers.absorbAnim));
  const desperate = npc.__nightmareWalker?.desperate;
  require("./CombatAchievements.Nightmare").sleepwalkerReached(fight, desperate === true);
  if (fight.sleepwalkState && !desperate) fight.sleepwalkState.absorbed++;
  if (desperate) {
    const { desperation, hitTicks } = Common.data.sleepwalkers;
    const still = (action) => () => { if (fight.stage === "desperate") action(); };
    fight.at(desperation.petalTicks, still(() => petals(fight)));
    fight.at(desperation.petalTicks + hitTicks, still(() => { for (const player of fight.players()) Common.damage(player, desperation.damage, fight); }));
  }
  fight.at(2, () => npc.isRegistered() && Common.api.removeNpc(npc));
}

/**
 * The turn of one that has reached her, which starts with its hits: she takes it in unless one of them has killed it (26 of 26, for
 * example rsprox 553 tick 3106, 3346 tick 1256 and 1156 tick 29589).
 */
function reachedTurn(npc) {
  const walker = npc.__nightmareWalker;
  const fight = npc.__nightmareFight;
  if (!walker?.reached || !fight.walkers.includes(npc)) return;
  walker.reached = false;
  if (npc.getHitpoints() > 0) absorb(fight, npc);
}

/** They walk a tile a tick to her, and she takes in any that reach her (reachedTurn). */
function process(fight) {
  if (fight.walkers.length === 0) {
    blastWhenClear(fight);
    return;
  }
  const body = require("./Attacks.Nightmare").bodyBounds(fight.boss);
  for (const npc of [...fight.walkers]) {
    const walker = npc.__nightmareWalker;
    if (!npc.isRegistered() || npc.getHitpoints() <= 0) {
      died(fight, npc);
      continue;
    }
    if (fight.tick < walker.walkAt) continue;
    const at = npc.getLocation();
    const x = at.getX();
    const y = at.getY();
    if (x >= body.minX - 1 && x <= body.maxX + 1 && y >= body.minY - 1 && y <= body.maxY + 1) {
      walker.reached = true;
      continue;
    }
    const dx = x < body.minX ? 1 : x > body.maxX ? -1 : 0;
    const dy = y < body.minY ? 1 : y > body.maxY ? -1 : 0;
    npc.getMovementQueue().walkStep(dx, dy);
    walker.setOffAt ??= fight.tick;
  }
  blastWhenClear(fight);
}

/** Phosani's desperation: one at a time from the edges, every 8 ticks. */
function desperation(fight) {
  const { sleepwalkers } = Common.data;
  const next = () => {
    if (fight.stopped || fight.stage !== "desperate") return;
    rise(fight, Common.pick(sleepwalkers.tiles), true);
    fight.at(sleepwalkers.desperation.every, next);
  };
  fight.at(2, next);
}

/** The fight is over. As she dies (`falling`), any still out die with her: 58 of 58 play their own death animation (3389 2228, 2422, 2613). */
function clear(fight, falling = false) {
  for (const npc of fight.walkers) {
    if (!npc.isRegistered()) continue;
    if (!falling) Common.api.removeNpc(npc);
    else if (npc.getHitpoints() > 0) {
      npc.__nightmareWalker.withHer = true;
      npc.setHitpoints(0);
    }
  }
  fight.walkers = [];
  fight.sleepwalkState = null;
}

/** Any hit kills one (Phosani's always take a max hit, Wiki). */
function rollOnWalker(event) {
  const fight = event.target?.__nightmareFight;
  if (!fight || !event.target.__nightmareWalker) return;
  event.forceAccurate = true;
  if (fight.phosani) event.forceMaxHit = true;
}

function modifyWalkerHit({ npc, hit }) {
  if (!npc?.__nightmareWalker) return;
  if (hit.getTotalDamage() <= 0 && !npc.__nightmareFight?.phosani) return;
  const [first, ...rest] = hit.getHits();
  if (first) first.setDamage(Math.max(first.getDamage(), npc.getHitpoints()));
  for (const part of rest) part.setDamage(0);
  hit.updateTotalDamage();
}

function walkerDied({ npc }) {
  const fight = npc?.__nightmareFight;
  if (fight && npc.__nightmareWalker && fight.walkers.includes(npc)) gone(fight, npc, 1);
}

function attachSleepwalkers(api) {
  api.onCombatHitRoll(rollOnWalker);
  api.onNpcHitModify(modifyWalkerHit);
  api.onNpcBeforeDeath(walkerDying);
  api.onNpcDeath(walkerDied);
  api.onNpcDeathAnimation(deathAnimated);
}

module.exports = { summon, process, reachedTurn, desperation, clear, attachSleepwalkers, blastDamage, howMany };
