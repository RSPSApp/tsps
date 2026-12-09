/**
 * The Emissary Enforcer's fight (vmq4_temple_guard_boss_fight, 14268), as recorded in rsprox 3128
 * (rev 232.1, ticks 649-811) and rsprox 1162 (rev 237, ticks 8346-8371), with the Wiki's rules
 * (https://oldschool.runescape.wiki/w/Emissary_Enforcer). It does not read the quest stage: any
 * spawn of 14268 fights this way; the quest only places him and starts it (engage).
 *
 * - Opening: "You won't escape from me!" two ticks after he appears, and his first attack two
 *   ticks after that (3128 649/651/653, 1162 8346/8348/8350). He has 180 hitpoints: both captures'
 *   hpbar_hud_basehp, and the Wiki's quick guide ("180 HP AoE melee"); the Wiki infobox (and the
 *   generated monsters-complete.json from it) say 126.
 * - He runs (two tiles a tick) to melee range (3128 652, 679-680; Wiki: "he will run towards the
 *   player to close the distance").
 * - Standard attack (Wiki: "a melee-based area of effect attack"; quick guide: "3x3 AoE"): seq
 *   12258 with synth 2548 (delay 30) every 4 ticks; two ticks later smoke (spotanims 3332-3335,
 *   one at random per tile) on the eight tiles around him, area sound 10481, and a hit to a
 *   player on one of them, judged where they stood before that tick's step (3128: 657/658 stepped
 *   off and missed, 662/664 stepped off on the tick and was hit). He stands still until it lands.
 *   Slash, up to 18 (Wiki infobox).
 * - Charge (Wiki: "a special attack every 4 or 5 attacks"; 3128 had 5 then 4 standard attacks,
 *   1162 4): 3 or 4 ticks after the last standard attack (as captured) he shouts "Thief!" (all
 *   seven captured) or "Traitor!" (Wiki), turns, and smoke trails from his tile to two tiles past
 *   the player (delays 75 + 7 a tile); the next tick seq 12301; the next he crosses to the trail's
 *   end (teleport + exact_move 15..45 cycles); a tick later anyone on the trail takes a slash hit
 *   of up to 30 (Wiki: "dealing up to 30 hitpoints"; captured 25, 29, 22, 0). He stands for two
 *   more ticks, and his next attack is 9 ticks after the shout (all six charges in 3128).
 * - Bleed (Wiki: "a chance to inflict bleeding"): "<col=ff3045>You have started bleeding!" with
 *   synth 7081, then 1 a hit (hitsplat 67) 2, 6, 11 and 16 ticks later (3128 701-717); the 1162
 *   charge started it on a 0. ESTIMATE: the chance; it bled on 2 of the 4 captured charge hits,
 *   so 1 in 2.
 * - The room: no prayer ("An enchantment on the room stops your prayers from working.", 3128 656,
 *   732) and no changing gear ("An enchantment on the room stops you from doing that.", 3128
 *   758-759), with active prayers put out when the fight starts; and no teleporting (Wiki,
 *   quick guide). ESTIMATE: the teleport refusal's wording, which no capture shows; it takes the
 *   gear refusal's.
 * - Stomp (Wiki only: "If the Emissary Enforcer chases the player for too long, he will stomp on
 *   the ground and yell "Face me!", or "You can't escape me!", dealing a small amount of
 *   damage."). ESTIMATES, none captured: "too long" is 10 ticks of the player out of his reach
 *   while his attack is ready; the stomp is seq 12258 with its smoke ring; the damage is 1-5,
 *   unblockable.
 *
 * Not reproduced: each charge also re-sends his own transformation (14268 -> 14268, level 196,
 * enabled_ops), which changes nothing a player sees.
 */
const ENFORCER = 14268; // vmq4_temple_guard_boss_fight
const HITPOINTS = 180;

const SEQ = Object.freeze({ attack: 12258, charge: 12301 }); // vmq4_enforcer_attack, vmq4_chamber_guard_charge
const SMOKE = Object.freeze([3332, 3333, 3334, 3335]); // vmq4_chamber_guard_smoke01-04
const SOUND = Object.freeze({ attack: 2548, attackDelay: 30, slam: 10481, bleed: 7081 });

const ATTACK_TICKS = 4;
const SLAM_LAND_TICKS = 2;
const SLAM_MAX = 18;
const CHARGE_MAX = 30;
/** Ticks after the shout: seq, crossing, the hit, moving again, attacking again (3128). */
const CHARGE = Object.freeze({ seq: 1, cross: 2, hit: 3, free: 5, next: 9 });
/** Wiki: "every 4 or 5 attacks". */
const ATTACKS_BEFORE_CHARGE = [4, 5];
/** Captured: the shout comes 3 or 4 ticks after the last standard attack. */
const CHARGE_AFTER_ATTACK = [3, 4];
/** Tiles the charge runs past the player's tile (3128: all six charges). */
const CHARGE_OVERSHOOT = 2;
const TRAIL_DELAY = { first: 75, step: 7 };
const CROSS_CYCLES = { start: 15, end: 45 };

const BLEED = Object.freeze({
  chance: 0.5, // ESTIMATE: 2 of 4 captured charge hits.
  damage: 1,
  splat: 67,
  offsets: [2, 6, 11, 16],
  message: "<col=ff3045>You have started bleeding!",
});

const STOMP = Object.freeze({ afterTicks: 10, min: 1, max: 5 }); // ESTIMATES (Wiki only).

const LINES = Object.freeze({
  opening: "You won't escape from me!",
  charge: ["Thief!", "Traitor!"],
  stomp: ["Face me!", "You can't escape me!"],
});

const MESSAGES = Object.freeze({
  prayer: "An enchantment on the room stops your prayers from working.",
  blocked: "An enchantment on the room stops you from doing that.",
});

/** Ticks from his appearance to the opening line, and from it to his first attack (3128, 1162). */
const OPENING = Object.freeze({ say: 2, attack: 2 });

/** How far the player may go before the fight is over for them. */
const LEASH = 32;

let core = null;
let api = null;
/** npc -> fight */
const fights = new WeakMap();
/** player -> fight, for the room's rules. */
const playerFights = new WeakMap();
/** player -> bleed */
const bleeds = new WeakMap();

const randomInt = (min, max) => min + Math.floor(Math.random() * (max - min + 1));
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const chebyshev = (a, b) => Math.max(Math.abs(a.getX() - b.getX()), Math.abs(a.getY() - b.getY()));
const now = () => core.World.getProcessCycle();

// ------------------------------------------------------------------ the fight's state

class Fight {
  constructor(npc, player) {
    this.npc = npc;
    this.player = player;
    this.events = [];
    this.attacks = 0;
    this.attacksBeforeCharge = pick(ATTACKS_BEFORE_CHARGE);
    this.chargePending = false;
    this.busyUntil = -1;
    this.outOfReach = 0;
    this.hudShown = false;
    this.holdGeneration = null;
    this.over = false;
  }

  at(ticks, action) {
    this.events.push({ cycle: now() + Math.max(1, ticks), action });
  }

  /** He stands still until `ticks` from now (a slam landing, a charge). */
  hold(ticks) {
    this.busyUntil = Math.max(this.busyUntil, now() + ticks);
    this.npc.getMovementQueue().reset().setBlockMovement(true);
    this.holdGeneration = this.npc.getMovementQueue().getBlockMovementGeneration();
  }

  busy() {
    return now() < this.busyUntil;
  }
}

function fightFor(npc, player) {
  let fight = fights.get(npc);
  if (fight && !fight.over && fight.player === player) return fight;
  if (fight) end(fight);
  fight = new Fight(npc, player);
  fights.set(npc, fight);
  playerFights.set(player, fight);
  npc.setMovementSteps?.(2);
  core.PrayerHandler.resetAll(player);
  const { Task, TaskManager } = core;
  TaskManager.submit(new (class extends Task {
    constructor() {
      super(1, null, false);
    }

    execute() {
      if (fight.over) {
        this.stop();
        return;
      }
      process(fight);
      if (fight.over) this.stop();
    }
  })());
  return fight;
}

/** Spawned for the quest (or anything else that wants the captured opening): the line, then the fight. */
function engage(npc, player) {
  if (!npc || !player) return null;
  const fight = fightFor(npc, player);
  fight.hold(OPENING.say);
  fight.at(OPENING.say, () => {
    say(fight, LINES.opening);
    release(fight);
    npc.getCombat().attack(player);
    npc.getCombat().setAttackDelay(OPENING.attack);
  });
  return fight;
}

/** Gives back only the hold this fight took, never one another system took since. */
function release(fight) {
  fight.busyUntil = -1;
  const queue = fight.npc.getMovementQueue();
  if (fight.holdGeneration != null && queue.getBlockMovementGeneration() === fight.holdGeneration) queue.setBlockMovement(false);
  fight.holdGeneration = null;
}

function end(fight) {
  if (fight.over) return;
  fight.over = true;
  if (playerFights.get(fight.player) === fight) playerFights.delete(fight.player);
  if (fights.get(fight.npc) === fight) fights.delete(fight.npc);
  release(fight);
  if (fight.hudShown) api.emitCustomEvent("boss-hud:hide", { player: fight.player });
}

function stillOn(fight) {
  const { npc, player } = fight;
  if (!npc.isRegistered() || npc.getHitpoints() <= 0 || npc.isDyingFunction?.() === true) return false;
  if (!player.isRegistered() || player.getHitpoints() <= 0) return false;
  const a = npc.getLocation();
  const b = player.getLocation();
  return a.getZ() === b.getZ() && chebyshev(a, b) <= LEASH;
}

/** Each tick, before NPCs and players move: due events, the stomp's patience, the HUD. */
function process(fight) {
  if (!stillOn(fight)) {
    end(fight);
    return;
  }
  const { npc, player } = fight;
  // Its scripted attacks aren't all the engine's own: keep him counted as fighting.
  npc.getCombat().getLastAttack().reset();
  const due = fight.events.filter((event) => event.cycle <= now());
  fight.events = fight.events.filter((event) => event.cycle > now());
  for (const event of due) {
    if (fight.over) return;
    event.action();
  }
  if (fight.over) return;
  if (!fight.busy() && fight.holdGeneration != null) release(fight);
  if (!fight.busy() && npc.getCombat().getTarget() !== player) npc.getCombat().attack(player);
  if (chebyshev(npc.getLocation(), player.getLocation()) <= 1 || fight.busy()) fight.outOfReach = 0;
  else if (++fight.outOfReach >= STOMP.afterTicks && npc.getCombat().getAttackDelay() <= 0) stomp(fight);
  hud(fight);
}

function hud(fight) {
  const { npc, player } = fight;
  if (!fight.hudShown) {
    // 3128 653 / 1162 8350: the boss bar comes up when the player first attacks him.
    if (player.getCombat().getTarget() !== npc) return;
    fight.hudShown = true;
    api.emitCustomEvent("boss-hud:show", { player, npcId: ENFORCER, current: npc.getHitpoints(), maximum: HITPOINTS });
    return;
  }
  api.emitCustomEvent("boss-hud:update", { player, npcId: ENFORCER, current: Math.max(0, npc.getHitpoints()), maximum: HITPOINTS });
}

// ------------------------------------------------------------------ what players see

function say(fight, line) {
  const { npc, player } = fight;
  npc.forceChat(line);
  const name = npc.getDefinition?.()?.getName?.() ?? "Emissary Enforcer";
  player.getPacketSender().sendTypedMessage(core.ChatType.NPC_SAY, line, name);
}

function graphic(id, delay = 0) {
  const gfx = new core.Graphic(id);
  gfx.height = 0;
  gfx.delay = delay;
  return gfx;
}

function smoke(fight, x, y, delay = 0) {
  const z = fight.npc.getLocation().getZ();
  fight.player.getPacketSender().sendGlobalGraphic(graphic(pick(SMOKE), delay), new core.Location(x, y, z));
}

let styleMethod = null;
function slashMethod() {
  if (!styleMethod) {
    const { CombatMethod, CombatType } = core;
    styleMethod = new (class extends CombatMethod {
      type() {
        return CombatType.MELEE;
      }

      hits() {
        return [];
      }
    })();
  }
  return styleMethod;
}

/** A slash from him landing now, rolled like any NPC attack. */
function strike(fight, maxHit) {
  const { PendingHit, CombatFactory } = core;
  const { npc, player } = fight;
  const hit = new PendingHit(npc, player, slashMethod(), { delay: 0, rollAccuracy: true });
  CombatFactory.applyStyleDamage(hit, maxHit);
  player.getCombat().getHitQueue().addPendingHit(hit, now());
  return hit;
}

function trueDamage(player, amount, splat = null) {
  const { HitDamage, HitMask } = core;
  const hit = new HitDamage(amount, amount > 0 ? HitMask.RED : HitMask.BLUE);
  if (splat != null) hit.setSplatTypes(splat, splat);
  player.getCombat().getHitQueue().addPendingDamage([hit]);
}

// ------------------------------------------------------------------ the standard attack

function slam(fight) {
  const { npc, player } = fight;
  npc.setPositionToFace(player.getLocation());
  npc.performAnimation(new core.Animation(SEQ.attack));
  player.getPacketSender().sendSound(SOUND.attack, 1, SOUND.attackDelay);
  fight.hold(SLAM_LAND_TICKS);
  fight.at(SLAM_LAND_TICKS, () => landSlam(fight, (f) => strike(f, SLAM_MAX)));
}

/** The ring of smoke round him, and whoever stands in it. */
function landSlam(fight, damage) {
  const { npc, player } = fight;
  const at = npc.getLocation();
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      if (dx !== 0 || dy !== 0) smoke(fight, at.getX() + dx, at.getY() + dy);
    }
  }
  player.getPacketSender().sendAreaSound(SOUND.slam, at.getX(), at.getY(), at.getZ(), 1, 0, 1);
  if (chebyshev(at, player.getLocation()) <= 1 && player.getLocation().getZ() === at.getZ()) damage(fight);
}

/** ESTIMATE (Wiki only): he has chased too long. */
function stomp(fight) {
  const { npc, player } = fight;
  fight.outOfReach = 0;
  say(fight, pick(LINES.stomp));
  npc.performAnimation(new core.Animation(SEQ.attack));
  player.getPacketSender().sendSound(SOUND.attack, 1, SOUND.attackDelay);
  npc.getCombat().setAttackDelay(ATTACK_TICKS);
  fight.hold(SLAM_LAND_TICKS);
  fight.at(SLAM_LAND_TICKS, () => {
    const at = npc.getLocation();
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) if (dx !== 0 || dy !== 0) smoke(fight, at.getX() + dx, at.getY() + dy);
    }
    player.getPacketSender().sendAreaSound(SOUND.slam, at.getX(), at.getY(), at.getZ(), 1, 0, 1);
    if (!fight.over && player.getHitpoints() > 0) trueDamage(player, randomInt(STOMP.min, STOMP.max));
  });
}

// ------------------------------------------------------------------ the charge

/**
 * The trail: his tile, then every tile a four-way walk crosses on the way to two tiles past the
 * player (3128: 7 tiles for a 5x1 charge, 6 for 2x3, 4 for 3x0), cut short where a step is blocked.
 */
function chargeTrail(from, target, privateArea) {
  const dx = target.getX() - from.getX();
  const dy = target.getY() - from.getY();
  const reach = Math.max(Math.abs(dx), Math.abs(dy));
  const z = from.getZ();
  const tiles = [[from.getX(), from.getY()]];
  if (reach === 0) return tiles;
  const steps = reach + CHARGE_OVERSHOOT;
  // The end tile, along the line through the player, rounded towards him (3128 673: 5x1 from 3x1).
  const ends = [];
  for (let step = 1; step <= steps; step++) {
    ends.push([from.getX() + Math.trunc((dx * step) / reach), from.getY() + Math.trunc((dy * step) / reach)]);
  }
  const { RegionManager } = core;
  let [x, y] = tiles[0];
  for (const [ex, ey] of ends) {
    // Four-way steps: the long axis first when it is further behind.
    while (x !== ex || y !== ey) {
      const sx = Math.sign(ex - x);
      const sy = Math.sign(ey - y);
      const horizontal = sy === 0 || (sx !== 0 && Math.abs((ex - x) * dy) >= Math.abs((ey - y) * dx));
      const nx = horizontal ? x + sx : x;
      const ny = horizontal ? y : y + sy;
      if (!RegionManager.canMove(x, y, nx, ny, z, 1, 1, privateArea)) return tiles;
      x = nx;
      y = ny;
      tiles.push([x, y]);
    }
  }
  return tiles;
}

function charge(fight) {
  const { npc, player } = fight;
  fight.chargePending = false;
  fight.attacks = 0;
  fight.attacksBeforeCharge = pick(ATTACKS_BEFORE_CHARGE);
  const from = npc.getLocation().clone();
  const target = player.getLocation().clone();
  const trail = chargeTrail(from, target, npc.getPrivateArea?.() ?? null);
  const [endX, endY] = trail[trail.length - 1];
  const angle = core.NPC.travelAngle(endX - from.getX(), endY - from.getY());
  npc.getCombat().setAttackDelay(CHARGE.next);
  fight.hold(CHARGE.free);
  npc.setPositionToFace(new core.Location(endX, endY, from.getZ()));
  say(fight, pick(LINES.charge));
  trail.forEach(([x, y], index) => smoke(fight, x, y, TRAIL_DELAY.first + TRAIL_DELAY.step * index));
  fight.at(CHARGE.seq, () => npc.performAnimation(new core.Animation(SEQ.charge)));
  fight.at(CHARGE.cross, () => {
    if (endX === from.getX() && endY === from.getY()) return;
    npc.exactMove(new core.Location(endX, endY, from.getZ()), { startCycles: CROSS_CYCLES.start, endCycles: CROSS_CYCLES.end, angle });
  });
  fight.at(CHARGE.hit, () => {
    const at = player.getLocation();
    if (at.getZ() !== from.getZ() || !trail.some(([x, y]) => x === at.getX() && y === at.getY())) return;
    strike(fight, CHARGE_MAX);
    if (Math.random() < BLEED.chance) startBleed(player);
  });
}

// ------------------------------------------------------------------ the bleed

function startBleed(player) {
  const existing = bleeds.get(player);
  if (existing) existing.stop();
  player.sendMessage(BLEED.message);
  player.getPacketSender().sendSound(SOUND.bleed, 1, 0);
  const { Task, TaskManager } = core;
  let elapsed = 0;
  const task = new (class extends Task {
    constructor() {
      super(1, null, false);
    }

    execute() {
      elapsed++;
      if (!player.isRegistered() || player.getHitpoints() <= 0 || bleeds.get(player) !== this) {
        if (bleeds.get(player) === this) bleeds.delete(player);
        this.stop();
        return;
      }
      if (BLEED.offsets.includes(elapsed)) trueDamage(player, BLEED.damage, BLEED.splat);
      if (elapsed >= BLEED.offsets[BLEED.offsets.length - 1]) {
        bleeds.delete(player);
        this.stop();
      }
    }
  })();
  bleeds.set(player, task);
  TaskManager.submit(task);
}

// ------------------------------------------------------------------ the combat method

/** The engine walks him in and times his attacks; each one is a slam or, in turn, the charge. */
class EnforcerCombat {
  static create() {
    const { CombatMethod, CombatType } = core;
    return class extends CombatMethod {
      type() {
        return CombatType.MELEE;
      }

      attackSpeed() {
        return ATTACK_TICKS;
      }

      attackDistance() {
        return 1;
      }

      playsOwnAttackSound() {
        return true;
      }

      start(npc, target) {
        if (!target?.isPlayer?.()) return;
        const fight = fightFor(npc, target);
        if (fight.chargePending) {
          charge(fight);
          return;
        }
        slam(fight);
        if (++fight.attacks >= fight.attacksBeforeCharge) {
          fight.chargePending = true;
          npc.getCombat().setAttackDelay(pick(CHARGE_AFTER_ATTACK));
        }
      }

      hits() {
        return [];
      }
    };
  }
}

// ------------------------------------------------------------------ the room's rules

function inFight(player) {
  const fight = player ? playerFights.get(player) : null;
  return Boolean(fight && !fight.over);
}

function noPrayer(event) {
  if (!inFight(event.player)) return;
  event.disabled = true;
  event.message = MESSAGES.prayer;
}

function noGearChange(event) {
  if (!inFight(event.player)) return;
  event.allow = false;
  event.player.sendMessage(MESSAGES.blocked);
}

function noTeleport(event) {
  if (!inFight(event.player)) return;
  event.allow = false;
  event.player.sendMessage(MESSAGES.blocked);
}

/** 180 hitpoints from the moment he appears (both captures' hpbar_hud_basehp). */
function setHitpoints({ npc }) {
  if (npc?.getId?.() !== ENFORCER) return;
  npc.setMaxHitpoints(HITPOINTS);
  npc.setHitpoints(HITPOINTS);
}

function attach(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  api.registerNpcCombatMethodProvider([ENFORCER], EnforcerCombat.create());
  api.onCustomEvent("npc:added", setHitpoints);
  api.onPrayerDisabled(noPrayer);
  api.onCanEquip(noGearChange);
  api.onCanUnequip(noGearChange);
  api.onCanTeleport(noTeleport);
}

module.exports = {
  attach,
  engage,
  inFight,
  ENFORCER,
  HITPOINTS,
  _test: { chargeTrail, fights, MESSAGES, LINES, BLEED, STOMP },
};
