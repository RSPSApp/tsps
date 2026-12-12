"use strict";

/**
 * Lucius (magic, 14363) and Chimalli (ranged, 14362), the Tullus twins' guards in The Final Dawn.
 * The fight stands alone: it keys on the two NPC ids and never reads the quest stage, so anything
 * that spawns the pair gets it. The quest only spawns them and advances on the last death.
 *
 * Sources: rsprox recording 3128 (rev 232, normal world, the whole fight at ticks 1905-2050) and
 * 1162 (rev 237, Leagues VI, ticks 9400-9433, where Chimalli dies first), and the OSRS Wiki pages
 * Lucius, Chimalli and The Final Dawn. Every id was checked against the rev 242 cache.
 *
 * - They attack off-sync. 3128: Lucius at 1910, 1918, 1926 ..., Chimalli at 1914, 1922, 1930 ...,
 *   each every 8 ticks and four ticks apart, so one of them attacks every 4 ticks. The Wiki (The
 *   Final Dawn): "They will attack off-sync, allowing the player to flick against their attacks".
 * - Lucius: magic, max 24 (Wiki infobox), seq 12261 + spotanim 3297, projectile 3298 (start 60,
 *   end 60 + 10 a tile), impact 3299 or the splash 85.
 * - Chimalli: ranged, max 24 (Wiki infobox), seq 426 + spotanim 24 at height 96, projectile 15
 *   (start 41, end 41 + 5 a tile and at least 60).
 * - A hit lands ceil((end - 10) / 30) ticks after the attack: 3128 has Lucius' 110-cycle shot at
 *   1918 land at 1922, his 90 at 1926 land at 1929, his 100 at 1966 land at 1969, Chimalli's 66 at
 *   1914 land at 1916 and her 71 at 1938 land at 1941.
 * - Lucius' special: Wiki (Lucius) "Lucius is the mager of the two and will occasionally cast a
 *   powerful spell in which the player must stand in the yellow circle to avoid." Wiki (The Final
 *   Dawn): "Every three attacks, Lucius will unleash a triple projectile while a 2x2 mini-sun in the
 *   arena appears as a safespot. Failing to be in this zone before the projectile hits will deal
 *   heavy damage and disable protection prayers." Captured (3128 1958, 1982, 2030; 1162 9420, 9429):
 *   seq 12265 + spotanim 3300, projectile 3301 (start 30, end 210), and a vmq4_keystone_safespot
 *   (14364, size 2 in the cache) spawned with seq 12271. Seven ticks later the safe spot plays 12273
 *   and goes the tick after; a player inside it gets spotanim 3305 and no damage (1965, 1989),
 *   one outside gets spotanim 3302, 28 damage and "Your prayers have been disabled!" (2037). Max 34
 *   (Wiki infobox). His specials in 3128 are his 7th, 10th and 16th attacks: third attacks.
 * - Chimalli's special: Wiki (Chimalli) "Chimalli is the ranger of the two and will occasionally
 *   cast a barrage of arrows into the sky. The player must simply move onto a tile without a shadow
 *   on it to avoid it." Captured (3128 1930, 2010, 2046): seq 9964, six projectiles 3303 (start
 *   20, 22 ... 30, end 122, angle 50) onto the player's tile and five other tiles within two of it,
 *   each marked with map_anim 1448; four ticks later map_anim 3304 on each, and a player still on
 *   one takes the hit (26 at 2014) and "Your prayers have been disabled!".
 * - The partner's death: Wiki (Lucius) "If Chimalli dies first, Lucius becomes enraged and uses his
 *   special attack more frequently." Wiki (Chimalli) "If Lucius dies first, Chimalli becomes
 *   enraged and uses her special attack more frequently." Wiki (The Final Dawn): "When one of the
 *   pair dies, the other will enter an enraged state; their attacks will pierce through prayer
 *   (dealing chip damage), and they will use their special attack more often." Captured: the
 *   survivor says "No, Lucius!" (3128 2044) or "No, Chimalli!" (1162 9417) as the other's death
 *   animation starts, its next attack comes four ticks after its last (3128 2042 -> 2046, 1162
 *   9413 -> 9417) and is a special in both (Chimalli at 2046; Lucius at 9420, his first enraged
 *   turn). Lucius' enraged specials in 1162 are again every third attack (9420, 9429).
 *
 * Estimates (not pinned by a recording or the Wiki):
 * - ENRAGED_ATTACK_TICKS 4: the Wiki infobox's attack speed and 3128's 2042 -> 2046. 1162 has the
 *   enraged Lucius every 3 ticks (9420, 9423, 9426, 9429), but Leagues may speed fights up.
 * - CHIMALLI_SPECIAL_CHANCE 1/8 and ENRAGED_CHIMALLI_SPECIAL_CHANCE 1/4: she used it on 2 of her
 *   17 attacks in 3128 (her 3rd and 13th), with no visible pattern; enraged it is "more often".
 * - No special on the turn right after the partner's: in 3128 Lucius' 4th attack (1934) was plain
 *   right after Chimalli's special (1930), and no recording has two specials back to back. His
 *   13th attack (2006) was also plain, which this does not explain (her special came next, 2010).
 * - PIERCE_SHARE 1/4: what a protection prayer leaves of an enraged attack ("chip damage"). No
 *   recording has an enraged attack into a protection prayer.
 * - FIRE_MAX_HIT 34: Chimalli's special has no Wiki max; 3128 has it hit 26, over her 24. It uses
 *   Lucius' special max. Neither special rolls accuracy.
 * - Safe spot tiles: the three captured (3, -5), (-3, -2) and (-3, 1) from Lucius' spawn, at random
 *   (3128 and 1162 only ever use these); elsewhere, any clear 2x2 within 6 tiles of his spawn.
 * - The enraged special waits a turn when the survivor's own last attack was a special (no recording
 *   has a twin use two in a row; the enraged specials in 3128 and 1162 both follow a plain attack).
 * - Whichever twin takes the player first opens, and the other waits four ticks. Both recordings
 *   have Lucius open (3128 1910, 1162 9405); in game both are aggressive, so either may.
 * - Neither opens with a special. Both recordings open with plain attacks, but neither shows a rule.
 * - The specials go with their caster's death, like the engine's hits in the air (HitQueue.dropHitsFrom).
 * - A special lands only on the life it was cast at, still in the fight: a player who teleports out
 *   or dies (and respawns) during the windup takes nothing from it.
 */

const NPC = Object.freeze({ CHIMALLI: 14362, LUCIUS: 14363, SAFESPOT: 14364 });

const ATTACK_TICKS = 8;
const ENRAGED_ATTACK_TICKS = 4;
const OFF_SYNC_TICKS = 4;
const REACH = 10;
const MAX_HIT = 24;
const LUCIUS_SPECIAL_EVERY = 3;
const LUCIUS_SPECIAL_MAX_HIT = 34;
const FIRE_MAX_HIT = 34;
const CHIMALLI_SPECIAL_CHANCE = 1 / 8;
const ENRAGED_CHIMALLI_SPECIAL_CHANCE = 1 / 4;
const PIERCE_SHARE = 1 / 4;
const SPECIAL_LAND_TICKS = 7;
const FIRE_LAND_TICKS = 4;
const FIRE_TILES = 6;
const FIRE_SPREAD = 2;
const IMPACT_SLOT = 2;
const PRAYERS_DISABLED = "<col=ff3045>Your prayers have been disabled!</col>";
const LAST_WORDS = Object.freeze({ [NPC.LUCIUS]: "No, Chimalli!", [NPC.CHIMALLI]: "No, Lucius!" });
const SAFE_SPOTS = Object.freeze([[3, -5], [-3, -2], [-3, 1]]);
const SAFE_SPOT_SEARCH = 6;

const ANIM = Object.freeze({
  luciusCast: 12261, luciusSpecial: 12265, chimalliShoot: 426, chimalliSpecial: 9964,
  safeSpotSpawn: 12271, safeSpotDespawn: 12273, block: 424,
});
const SPOT = Object.freeze({
  luciusCast: 3297, luciusImpact: 3299, splash: 85, luciusSpecialCast: 3300, luciusSpecialImpact: 3302,
  absorbed: 3305, arrowLaunch: 24, fireShadow: 1448, fireImpact: 3304,
});
const PROJECTILE = Object.freeze({
  lucius: { id: 3298, start: 60, base: 60, perTile: 10, startHeight: 168, endHeight: 138, angle: 16, progress: 64 },
  luciusSpecial: { id: 3301, start: 30, end: 210, startHeight: 168, endHeight: 138, angle: 16, progress: 64 },
  chimalli: { id: 15, start: 41, base: 41, perTile: 5, minimum: 60, startHeight: 163, endHeight: 146, angle: 15, progress: 11 },
  fire: { id: 3303, start: 20, step: 2, end: 122, startHeight: [200, 210], endHeight: 0, angle: 50, progress: 0 },
});

let api = null;
let core = null;
/** npc -> its fight state. */
const states = new WeakMap();

const randomInt = (min, max) => min + Math.floor(Math.random() * (max - min + 1));
const isTwin = (npc) => npc?.getId?.() === NPC.LUCIUS || npc?.getId?.() === NPC.CHIMALLI;
/** Each player's deaths so far: a special cast at one life never lands on the next. */
const lives = new WeakMap();
const lifeOf = (player) => lives.get(player) ?? 0;
const alive = (mobile) => Boolean(mobile?.isRegistered?.()) && mobile.getHitpoints() > 0 && mobile.isDyingFunction?.() !== true;
/** Ticks after the attack its hit lands, for a projectile ending at `end` cycles (header). */
const landingTicks = (end) => Math.max(1, Math.ceil((end - 10) / 30));

function stateOf(npc) {
  let state = states.get(npc);
  if (!state) {
    state = { attacks: 0, enraged: false, specialPending: false, lastSpecial: false, special: false, partner: null, events: [] };
    states.set(npc, state);
  }
  return state;
}

/** The other twin: the nearest living one of the other id with the same owner, cached once found. */
function partnerOf(npc) {
  const state = stateOf(npc);
  if (state.partner && state.partner.isRegistered?.()) return state.partner;
  const otherId = npc.getId() === NPC.LUCIUS ? NPC.CHIMALLI : NPC.LUCIUS;
  const at = npc.getLocation();
  let best = null;
  let bestDistance = Infinity;
  for (const other of core.World.getNpcs()) {
    if (!other || other.getId?.() !== otherId || !other.isRegistered?.()) continue;
    if ((other.getOwner?.() ?? null) !== (npc.getOwner?.() ?? null)) continue;
    if (other.getPrivateArea?.() !== npc.getPrivateArea?.()) continue;
    const there = other.getLocation();
    if (there.getZ() !== at.getZ()) continue;
    const distance = Math.max(Math.abs(there.getX() - at.getX()), Math.abs(there.getY() - at.getY()));
    if (distance < bestDistance && distance <= 2 * REACH) {
      best = other;
      bestDistance = distance;
    }
  }
  state.partner = best;
  if (best) stateOf(best).partner = npc;
  return best;
}

/** Who sees this fight's floor effects: the owner of owner-only twins, else the players around. */
function viewers(npc) {
  if (npc.isOwnerOnly?.() && npc.getOwner?.()) return [npc.getOwner()];
  return npc.getPlayersWithinDistance(15);
}

function tileGraphic(npc, id, location, delay = 0) {
  for (const player of viewers(npc)) player.getPacketSender().sendGraphic(core.Graphic.delayed(id, delay), location);
}

/** Runs `action` `ticks` ticks from now unless the caster's fight is over by then. */
function later(npc, ticks, action) {
  const { Task, TaskManager } = core;
  const state = stateOf(npc);
  const task = new (class extends Task {
    constructor() {
      super(Math.max(1, ticks), null, false);
    }

    execute() {
      this.stop();
      state.events = state.events.filter((event) => event !== task);
      action();
    }
  })();
  state.events.push(task);
  TaskManager.submit(task);
}

function cancelEvents(npc) {
  const state = stateOf(npc);
  for (const task of state.events) task.stop();
  state.events = [];
}

function say(npc, line) {
  npc.forceChat(line);
  const owner = npc.getOwner?.();
  for (const player of owner ? [owner] : viewers(npc)) {
    player.getPacketSender().sendTypedMessage(core.ChatType.NPC_SAY, line, npc.getDefinition().getName());
  }
}

/** A hit no protection prayer stops, rolled 0..max with no accuracy roll, landing now. */
function landHit(npc, player, method, maxHit) {
  const { CombatFactory, PendingHit, World } = core;
  const hit = new PendingHit(npc, player, method, { delay: 0, rollAccuracy: false, experience: false });
  CombatFactory.applyStyleDamage(hit, maxHit, { bypassProtectionPrayer: true });
  player.getCombat().getHitQueue().addPendingHit(hit, World.getProcessCycle());
  return hit;
}

function disablePrayers(player) {
  core.PrayerHandler.deactivatePrayers(player);
  player.sendMessage(PRAYERS_DISABLED);
}

// ---------------------------------------------------------------- the pair

/**
 * Whichever twin engages first fights now; the other joins four ticks later (3128: Lucius 1910,
 * Chimalli 1914). Both fight in multi, as the arena is (3128 1907 multiway_indicator 1).
 */
function pair(npc, target) {
  npc.setMultiCombat(true);
  if (!target?.isPlayer?.()) return;
  const partner = partnerOf(npc);
  if (!alive(partner)) return;
  partner.setMultiCombat(true);
  // Both are aggressive and may take the player on the same tick: the one that is not yet
  // attacking waits, whether or not its own aggression already picked the player.
  if (stateOf(npc).attacks > 0 || stateOf(partner).attacks > 0) return;
  if (partner.getCombat().getTarget() !== target) partner.getCombat().attack(target);
  partner.getCombat().setAttackDelay(OFF_SYNC_TICKS);
}

/** On a twin's killing blow: the other says its line as the death animation starts, then is enraged. */
function partnerDied(event) {
  const npc = event.npc;
  if (!isTwin(npc) || event.preventDeath) return;
  cancelEvents(npc);
  const partner = partnerOf(npc);
  if (!alive(partner)) return;
  const state = stateOf(partner);
  if (state.enraged) return;
  state.enraged = true;
  state.specialPending = true;
  state.attacks = 0;
  const combat = partner.getCombat();
  combat.setAttackDelay(Math.max(0, combat.getAttackDelay() - (ATTACK_TICKS - ENRAGED_ATTACK_TICKS)));
  later(partner, 1, () => {
    if (alive(partner)) say(partner, LAST_WORDS[partner.getId()]);
  });
}

/** Whether this attack is the special (decided as it starts; see the header). */
function specialTurn(npc, state) {
  if (state.specialPending) {
    // Never two of its own in a row: a special just used puts the enraged one off a turn.
    if (state.lastSpecial) return false;
    state.specialPending = false;
    state.attacks = 1;
    return true;
  }
  const partner = state.enraged ? null : partnerOf(npc);
  if (partner && alive(partner) && stateOf(partner).lastSpecial) return false;
  if (npc.getId() === NPC.LUCIUS) return state.attacks > 1 && (state.attacks - 1) % LUCIUS_SPECIAL_EVERY === 0;
  // Neither opens with one (3128 1910/1914, 1162 9405/9409).
  return state.attacks > 1 && Math.random() < (state.enraged ? ENRAGED_CHIMALLI_SPECIAL_CHANCE : CHIMALLI_SPECIAL_CHANCE);
}

// ---------------------------------------------------------------- Lucius

function luciusCast(npc, target) {
  const { Animation, Graphic, Projectile } = core;
  const spec = PROJECTILE.lucius;
  npc.performAnimation(new Animation(ANIM.luciusCast));
  npc.performGraphic(new Graphic(SPOT.luciusCast));
  const from = npc.getLocation();
  const end = spec.base + Projectile.flightDistance(from, target.getLocation(), target) * spec.perTile;
  new Projectile(from, target.getLocation(), target, spec.id, spec.start, end, spec.startHeight, spec.endHeight, npc.getPrivateArea())
    .withSource(npc).withAngle(spec.angle).withProgress(spec.progress).sendProjectile();
  return end;
}

/** A 2x2 whose every tile is open floor. */
function clear(x, y, z, area) {
  const { Location, RegionManager } = core;
  for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
    if (RegionManager.blocked(new Location(x + dx, y + dy, z), area)) return false;
  }
  return true;
}

function safeSpotTile(npc) {
  const spawn = npc.getSpawnPosition?.() ?? npc.getLocation();
  const [x, y, z] = [spawn.getX(), spawn.getY(), spawn.getZ()];
  const area = npc.getPrivateArea();
  const captured = SAFE_SPOTS.map(([dx, dy]) => [x + dx, y + dy]).filter(([tx, ty]) => clear(tx, ty, z, area));
  if (captured.length) return captured[randomInt(0, captured.length - 1)];
  const open = [];
  for (let dx = -SAFE_SPOT_SEARCH; dx <= SAFE_SPOT_SEARCH; dx++) {
    for (let dy = -SAFE_SPOT_SEARCH; dy <= SAFE_SPOT_SEARCH; dy++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) >= 2 && clear(x + dx, y + dy, z, area)) open.push([x + dx, y + dy]);
    }
  }
  return open.length ? open[randomInt(0, open.length - 1)] : [x, y];
}

function inside(player, spot) {
  const at = player.getLocation();
  const corner = spot.getLocation();
  const size = Math.max(1, spot.getSize?.() ?? 2);
  return at.getZ() === corner.getZ()
    && at.getX() >= corner.getX() && at.getX() < corner.getX() + size
    && at.getY() >= corner.getY() && at.getY() < corner.getY() + size;
}

/**
 * Whether a special cast at `target` in life `life` may still land: the same life, alive, and still
 * in the caster's fight (its instance, its floor, within reach), not teleported out.
 */
function stillInFight(npc, target, life) {
  if (!alive(npc) || !alive(target) || lifeOf(target) !== life) return false;
  if ((target.getPrivateArea?.() ?? null) !== (npc.getPrivateArea?.() ?? null)) return false;
  const at = target.getLocation();
  const from = npc.getLocation();
  return at.getZ() === from.getZ()
    && Math.max(Math.abs(at.getX() - from.getX()), Math.abs(at.getY() - from.getY())) <= 2 * REACH;
}

function luciusSpecial(npc, target, method) {
  const { Animation, Graphic, Projectile } = core;
  const spec = PROJECTILE.luciusSpecial;
  npc.performAnimation(new Animation(ANIM.luciusSpecial));
  npc.performGraphic(new Graphic(SPOT.luciusSpecialCast));
  new Projectile(npc.getLocation(), target.getLocation(), target, spec.id, spec.start, spec.end, spec.startHeight, spec.endHeight, npc.getPrivateArea())
    .withSource(npc).withAngle(spec.angle).withProgress(spec.progress).sendProjectile();
  const life = lifeOf(target);
  const [x, y] = safeSpotTile(npc);
  const owner = npc.getOwner?.() ?? null;
  const spot = api.spawnNpc({ id: NPC.SAFESPOT, x, y, z: npc.getLocation().getZ(), wanderRadius: 0, owner, ownerOnly: Boolean(owner) });
  if (spot) {
    npc.getPrivateArea?.()?.enter?.(spot);
    spot.performAnimation(new Animation(ANIM.safeSpotSpawn));
  }
  const remove = () => {
    if (spot?.isRegistered?.()) api.removeNpc(spot);
  };
  later(npc, SPECIAL_LAND_TICKS, () => {
    if (spot?.isRegistered?.()) spot.performAnimation(new Animation(ANIM.safeSpotDespawn));
    core.TaskManager.submit(new (class extends core.Task {
      constructor() {
        super(1, null, false);
      }

      execute() {
        this.stop();
        remove();
      }
    })());
    if (!stillInFight(npc, target, life)) return;
    if (spot && inside(target, spot)) {
      target.performGraphicInSlot(IMPACT_SLOT, new Graphic(SPOT.absorbed));
      target.performAnimation(new Animation(ANIM.block));
      return;
    }
    target.performGraphicInSlot(IMPACT_SLOT, new Graphic(SPOT.luciusSpecialImpact));
    landHit(npc, target, method, LUCIUS_SPECIAL_MAX_HIT);
    disablePrayers(target);
  });
  // The caster dying mid-cast takes the sun with it.
  stateOf(npc).events.push({ stop: remove });
}

// ---------------------------------------------------------------- Chimalli

function chimalliShot(npc, target) {
  const { Animation, Graphic, Projectile } = core;
  const spec = PROJECTILE.chimalli;
  npc.performAnimation(new Animation(ANIM.chimalliShoot));
  npc.performGraphic(Graphic.atHeight(SPOT.arrowLaunch, 96));
  const from = npc.getLocation();
  const end = Math.max(spec.minimum, spec.base + Projectile.flightDistance(from, target.getLocation(), target) * spec.perTile);
  new Projectile(from, target.getLocation(), target, spec.id, spec.start, end, spec.startHeight, spec.endHeight, npc.getPrivateArea())
    .withSource(npc).withAngle(spec.angle).withProgress(spec.progress).sendProjectile();
  return end;
}

/** The player's tile and five other open tiles within two of it, all different. */
function fireTiles(npc, target) {
  const { Location, RegionManager } = core;
  const at = target.getLocation();
  const area = npc.getPrivateArea();
  const others = [];
  for (let dx = -FIRE_SPREAD; dx <= FIRE_SPREAD; dx++) {
    for (let dy = -FIRE_SPREAD; dy <= FIRE_SPREAD; dy++) {
      if (dx === 0 && dy === 0) continue;
      const tile = new Location(at.getX() + dx, at.getY() + dy, at.getZ());
      if (!RegionManager.blocked(tile, area)) others.push(tile);
    }
  }
  for (let i = others.length - 1; i > 0; i--) {
    const j = randomInt(0, i);
    [others[i], others[j]] = [others[j], others[i]];
  }
  return [new Location(at.getX(), at.getY(), at.getZ()), ...others.slice(0, FIRE_TILES - 1)];
}

function chimalliSpecial(npc, target, method) {
  const { Animation, Projectile } = core;
  const spec = PROJECTILE.fire;
  npc.performAnimation(new Animation(ANIM.chimalliSpecial));
  const life = lifeOf(target);
  const tiles = fireTiles(npc, target);
  tiles.forEach((tile, i) => {
    new Projectile(npc.getLocation(), tile, null, spec.id, spec.start + spec.step * i, spec.end,
      randomInt(spec.startHeight[0], spec.startHeight[1]), spec.endHeight, npc.getPrivateArea())
      .withSource(npc).withAngle(spec.angle).withProgress(spec.progress).sendProjectile();
    tileGraphic(npc, SPOT.fireShadow, tile);
  });
  later(npc, FIRE_LAND_TICKS, () => {
    for (const tile of tiles) tileGraphic(npc, SPOT.fireImpact, tile);
    if (!stillInFight(npc, target, life) || !tiles.some((tile) => tile.equals(target.getLocation()))) return;
    landHit(npc, target, method, FIRE_MAX_HIT);
    disablePrayers(target);
  });
}

// ---------------------------------------------------------------- the combat method

function methodClass(id) {
  const { CombatFactory, CombatMethod, CombatType, Graphic, GraphicHeight, PendingHit } = core;
  const lucius = id === NPC.LUCIUS;
  return class TwinCombat extends CombatMethod {
    constructor(npc) {
      super();
      npc?.setMultiCombat?.(true);
    }

    type() {
      return lucius ? CombatType.MAGIC : CombatType.RANGED;
    }

    attackDistance() {
      return REACH;
    }

    attackSpeed(npc) {
      return stateOf(npc).enraged ? ENRAGED_ATTACK_TICKS : ATTACK_TICKS;
    }

    onCombatBegan(npc, target) {
      pair(npc, target);
    }

    start(npc, target) {
      const state = stateOf(npc);
      state.attacks++;
      state.special = specialTurn(npc, state);
      state.lastSpecial = state.special;
      npc.setPositionToFace(target.getLocation());
      if (state.special) {
        if (lucius) luciusSpecial(npc, target, this);
        else chimalliSpecial(npc, target, this);
        return;
      }
      state.end = lucius ? luciusCast(npc, target) : chimalliShot(npc, target);
    }

    hits(npc, target) {
      const state = stateOf(npc);
      if (state.special) return [];
      const hit = new PendingHit(npc, target, this, landingTicks(state.end));
      CombatFactory.applyStyleDamage(hit, MAX_HIT);
      // "their attacks will pierce through prayer (dealing chip damage)" (Wiki): PIERCE_SHARE is an estimate.
      // The prayer is read when every protection is, in the player's turn on the attack tick.
      if (state.enraged) hit.setProtectionShare(PIERCE_SHARE);
      if (lucius) {
        const impact = hit.isAccurate()
          ? Graphic.delayed(SPOT.luciusImpact, state.end)
          : Graphic.delayed(SPOT.splash, state.end, GraphicHeight.SURGE_IMPACT);
        target.performGraphicInSlot(IMPACT_SLOT, impact);
      }
      return [hit];
    }
  };
}

function attach(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  api.registerNpcCombatMethodProvider([NPC.LUCIUS], methodClass(NPC.LUCIUS), { singleton: false });
  api.registerNpcCombatMethodProvider([NPC.CHIMALLI], methodClass(NPC.CHIMALLI), { singleton: false });
  api.onNpcBeforeDeath(partnerDied);
  api.onPlayerBeforeDeath(({ player }) => lives.set(player, lifeOf(player) + 1));
}

module.exports = attach;
module.exports._test = Object.freeze({
  NPC, ANIM, SPOT, PROJECTILE, PRAYERS_DISABLED, LAST_WORDS, SAFE_SPOTS, ATTACK_TICKS, ENRAGED_ATTACK_TICKS,
  landingTicks, stateOf,
});
