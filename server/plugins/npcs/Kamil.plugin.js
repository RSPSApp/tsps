"use strict";

/**
 * Kamil, the ice warrior of Desert Treasure I (3458), and his Nightmare Zone copies (6345 normal,
 * 1129 hard).
 *
 * Wiki (Kamil; Kamil (Nightmare Zone); Desert Treasure I, Killing Kamil):
 * - Melee (crush) and Magic, attack speed 4. Melee max hit 23 (43 for the hard Nightmare Zone
 *   copy); the infobox's Magic max hit is "5x2".
 * - "His magic attack is weak but accurate, and will encase the player in ice for a short time,
 *   preventing them from eating or teleporting. His melee attack is much stronger."
 * - DT1: his magic attack "always hits 5", and "due to lag it's possible for these to stack to 10".
 * - "When not in melee range he will use his magic very often, keeping the player stunned for the
 *   majority of the fight."
 * - DT1: "When frozen, you're unable to move or attack for several seconds"; Nightmare Zone: his
 *   freezes "interrupt movement and auto-retaliate".
 * - Chants and incantations: he says "Sallamakar Ro!" while casting the spell.
 * - He can't be safespotted: "Hiding behind the rock no longer works", "Kamil will teleport if you
 *   have another player blocking", and he "can teleport short distances around the player".
 *
 * The cast, per the reviewer's reading of the live quest fight (rsprox local 1002618, rev 243,
 * ticks 8344-8427, 7 casts, the same each time), on the cast tick T: no animation (391 plays only on
 * his sword swings); the chant; the player frozen at once at any distance ("You've been frozen!",
 * graphic 369 with delay 10); on the player's tile 4 projectiles 353 (legends_lightbeam: start 0,
 * end 20, heights 0), map graphic 359 (icebeam_impact, delay 1) and area sound 172 (ice_magic_all,
 * radius 10). The player is held 2 ticks (varbit busy 1 from T to T+2; first step or attack on T+3)
 * and the hit lands on T+2 at 1, 2 and 9 tiles: one hit of exactly 5 per cast (6 of 6 unprotected,
 * 0 under Protect from Magic, which still freezes).
 *
 * One hit a cast, not the infobox's "5x2": the recording shows 7 casts and 7 hits, and the quest
 * page's "stack to 10" reads as two casts' hits landing together under lag; two fixed 5s a cast
 * would double the recorded damage.
 *
 * The encasing is a stun: no moving, attacking or eating, and the player's attack is cancelled (the
 * stun ends their combat, which is the interrupted auto-retaliate); teleports are refused while it
 * lasts ("teleport:can-start").
 *
 * Ours, where no source gives a figure: in melee range he casts at MAGIC_CHANCE_IN_MELEE (out of it,
 * always; the recording had 4 casts in 13 attacks beside the player, a small sample); his spell
 * reaches MAGIC_DISTANCE. When his attack is due, he didn't step last tick and still can't hit his
 * target within his spell's reach (a rock or a player in the way), he telejumps to the free tile
 * beside them nearest him and attacks again the tick after (live telejumps too, recording tick
 * 8369). Not done: his short teleports around a player in the open while casting (1 of 7 recorded
 * casts), his spell immunities and the Ice Path's stat drain. The Nightmare Zone copies have no
 * recording and fight as the quest Kamil.
 */
const KAMIL_IDS = Object.freeze({
  quest: 3458, // icediamond_icewarrior
  nightmareZone: 6345, // nzone_icediamond_icewarrior_normal
  nightmareZoneHard: 1129, // nzone_icediamond_icewarrior_hard
});
const KAMIL_ID_LIST = Object.values(KAMIL_IDS);
const ATTACK_SPEED = 4;
/** Ours: his spell's reach (the Wiki only says he casts when not in melee range). */
const MAGIC_DISTANCE = 10;
/** DT1: "always hits 5"; recorded 5 every unprotected hit. */
const MAGIC_DAMAGE = 5;
/** Recorded: the spell's hit lands 2 ticks after the cast, at 1, 2 and 9 tiles. */
const MAGIC_HIT_DELAY = 2;
/** Ours: the Wiki says "very often" out of melee range and "frequently" overall, with no figure. */
const MAGIC_CHANCE_IN_MELEE = 0.5;
/** Recorded: held from the cast tick T through T+2, free on T+3. */
const ENCASED_TICKS = 3;
const INCANTATION = "Sallamakar Ro!";
const FROZEN_MESSAGE = "You've been frozen!";
/**
 * human_sword_transslash: his sword swing, melee only (recorded). The Nightmare Zone copies share
 * his model, but their data only guesses an unarmed punch, so all three use it.
 */
const ATTACK_ANIMATION = 391;
/** Recorded on the player as the cast is made. */
const FROZEN_GRAPHIC = Object.freeze({ id: 369, delay: 10 });
/** Recorded on the player's tile on the cast tick. */
const CAST = Object.freeze({
  projectile: Object.freeze({ id: 353, count: 4, start: 0, end: 20, startHeight: 0, endHeight: 0 }), // legends_lightbeam
  tileGraphic: Object.freeze({ id: 359, delay: 1 }), // icebeam_impact
  sound: Object.freeze({ id: 172, radius: 10 }), // ice_magic_all
});
/** World cycle until which the player is encased; teleports are refused until then. */
const ENCASED_ATTRIBUTE = "kamil:encased-until";

/** The tiles beside a target, in the order ties are broken. */
const BESIDE = [[0, -1], [-1, 0], [1, 0], [0, 1]];

let core;
/** Kamils in the world, checked each tick for a target they can't hit. */
const active = new Set();
let teleportTask = null;

/** Beside him on a side (melee is never diagonal), with no wall between. */
function inMeleeRange(npc, target) {
  const from = npc.getLocation();
  const to = target.getLocation();
  if (from.getZ() !== to.getZ()) return false;
  const dx = Math.abs(to.getX() - from.getX());
  const dy = Math.abs(to.getY() - from.getY());
  if (dx + dy !== 1) return false;
  return core.RegionManager.canMove(from.getX(), from.getY(), to.getX(), to.getY(), from.getZ(), 1, 1, npc.getPrivateArea?.());
}

function encased(player) {
  return core.World.getProcessCycle() < Number(player.getAttribute(ENCASED_ATTRIBUTE) ?? 0);
}

/** Players who see the cast on `tile`: same level and area, within 15 tiles. */
function viewersOf(tile, area) {
  const viewers = [];
  core.World.forEachNetworkPlayer((player) => {
    const at = player.getLocation();
    if ((player.getPrivateArea?.() ?? null) !== area || at.getZ() !== tile.getZ()) return;
    if (Math.max(Math.abs(at.getX() - tile.getX()), Math.abs(at.getY() - tile.getY())) > 15) return;
    viewers.push(player);
  });
  return viewers;
}

/** The ice on the player's tile as the spell is cast: the light beams, the impact and the sound. */
function castOnTile(target) {
  const { Graphic, Projectile } = core;
  const tile = target.getLocation().clone();
  const area = target.getPrivateArea?.() ?? null;
  const beam = CAST.projectile;
  for (let i = 0; i < beam.count; i++) {
    new Projectile(tile, tile, null, beam.id, beam.start, beam.end, beam.startHeight, beam.endHeight, area).sendProjectile();
  }
  for (const viewer of viewersOf(tile, area)) {
    viewer.getPacketSender().sendGraphic(Graphic.delayed(CAST.tileGraphic.id, CAST.tileGraphic.delay), tile);
  }
  core.Sounds.playAreaSound({
    soundId: CAST.sound.id, source: target, x: tile.getX(), y: tile.getY(), level: tile.getZ(), radius: CAST.sound.radius,
  });
}

/** Encases a player in ice as the spell is cast: a stun (no moving, attacking or eating) and no teleporting. */
function encase(player) {
  const { CombatFactory, Graphic, TimerKey } = core;
  player.performGraphic(new Graphic(FROZEN_GRAPHIC.id, FROZEN_GRAPHIC.delay));
  if (player.getTimers().has(TimerKey.STUN_IMMUNITY) || player.getTimers().has(TimerKey.STUN)) return;
  CombatFactory.stunTicks(player, ENCASED_TICKS, false, { graphic: null, message: false });
  player.setAttribute(ENCASED_ATTRIBUTE, core.World.getProcessCycle() + ENCASED_TICKS);
  player.sendMessage(FROZEN_MESSAGE);
}

function refuseTeleport(event) {
  const player = event?.player;
  if (player && encased(player)) event.allow = false;
}

/** The free tile beside the target nearest Kamil, or null when every side is blocked. */
function landingTile(npc, target) {
  const at = target.getLocation();
  const from = npc.getLocation();
  const area = target.getPrivateArea?.() ?? null;
  const open = BESIDE
    .map(([dx, dy]) => new core.Location(at.getX() + dx, at.getY() + dy, at.getZ()))
    .filter((tile) => !core.RegionManager.blocked(tile, area)
      && core.RegionManager.canMove(tile.getX(), tile.getY(), at.getX(), at.getY(), at.getZ(), 1, 1, area));
  open.sort((a, b) => a.distanceToPoint(from.getX(), from.getY()) - b.distanceToPoint(from.getX(), from.getY()));
  return open[0] ?? null;
}

/** Targets of Kamils who teleported last tick, attacked again on this one. */
const resume = new Map();

/**
 * Teleports a stuck Kamil beside his target; true when he moved. "Stuck" is "didn't step last
 * tick": a pursuing NPC keeps a checkpoint queued while the rock refuses his step, so his queue is
 * never empty. The task runs before NPCs are processed, so didMoveThisCycle is last tick's step.
 */
function teleportIfStuck(npc) {
  const combat = npc.getCombat();
  const target = combat.getTarget();
  if (!target?.isPlayer?.() || combat.getAttackDelay() > 0 || npc.getMovementQueue().didMoveThisCycle()) return false;
  if (target.getLocation().getZ() !== npc.getLocation().getZ()) return false;
  // "Short distances around the player": a target beyond his spell's reach is chased, not jumped to.
  if (core.CombatPosition.distance(npc, target) > MAGIC_DISTANCE) return false;
  const method = core.CombatFactory.getMethod(npc);
  if (core.CombatRange.canReach(npc, method, target)) return false;
  const destination = landingTile(npc, target);
  if (!destination) return false;
  // A telejump keeps him in view (a plain moveTo hides him a tick). Either way he is placed this
  // tick, so his combat drops the target; he attacks again on the next one.
  npc.telejump(destination);
  resume.set(npc, target);
  return true;
}

/** Re-attacks the target a Kamil teleported beside last tick. */
function resumeAttack(npc) {
  const target = resume.get(npc);
  if (!target) return false;
  resume.delete(npc);
  if (!target.isRegistered?.() || target.getHitpoints() <= 0 || npc.getHitpoints() <= 0) return false;
  if (npc.getCombat().getTarget() !== target) npc.getCombat().attack(target);
  return true;
}

function processActive() {
  for (const npc of active) {
    if (!npc.isRegistered()) {
      active.delete(npc);
      resume.delete(npc);
      continue;
    }
    if (npc.getHitpoints() <= 0) continue;
    if (!resumeAttack(npc)) teleportIfStuck(npc);
  }
  return active.size > 0;
}

function track(npc) {
  active.add(npc);
  if (teleportTask?.isRunning()) return;
  teleportTask = new (class extends core.Task {
    constructor() {
      super(1, false);
    }
    execute() {
      if (!processActive()) this.stop();
    }
  })();
  core.TaskManager.submit(teleportTask);
}

/** Every Kamil is watched from his spawn: one kept from the start never swings at all. */
function trackSpawned({ npc }) {
  if (KAMIL_ID_LIST.includes(npc?.getId?.())) track(npc);
}

function createMethod() {
  const { Animation, CombatFactory, CombatMethod, CombatType, PendingHit } = core;

  return class KamilCombat extends CombatMethod {
    constructor() {
      super();
      this.style = CombatType.MAGIC;
    }

    type() {
      return this.style;
    }

    attackSpeed() {
      return ATTACK_SPEED;
    }

    attackDistance() {
      return MAGIC_DISTANCE;
    }

    start(npc, target) {
      const melee = inMeleeRange(npc, target) && Math.random() >= MAGIC_CHANCE_IN_MELEE;
      this.style = melee ? CombatType.MELEE : CombatType.MAGIC;
      if (melee) {
        npc.performAnimation(new Animation(ATTACK_ANIMATION));
        return;
      }
      npc.forceChat(INCANTATION);
      castOnTile(target);
      if (target.isPlayer?.() && target.getHitpoints() > 0) encase(target.getAsPlayer());
    }

    hits(npc, target) {
      if (this.style === CombatType.MELEE) {
        const hit = new PendingHit(npc, target, this, 0);
        CombatFactory.applyStyleDamage(hit, npc.getDefinition().getMaxHit());
        return [hit];
      }
      // "Always hits 5": no accuracy roll and no damage roll; Protect from Magic still blocks it.
      const hit = new PendingHit(npc, target, this, { delay: MAGIC_HIT_DELAY, rollAccuracy: false, handleAfterHitEffects: false });
      CombatFactory.applyStyleDamage(hit, MAGIC_DAMAGE, { minHit: MAGIC_DAMAGE });
      return [hit];
    }
  };
}

module.exports = {
  name: "Kamil",
  description: "Kamil (Desert Treasure I and Nightmare Zone) fights with a sword and an ice spell that freezes the player as he casts it and hits 5, stopping them moving, attacking, eating and teleporting; he teleports beside a player he can't hit.",
  members: true,
  register(api) {
    core = api.core;
    api.registerNpcCombatMethodProvider(KAMIL_ID_LIST, createMethod(), { singleton: false });
    api.onCustomEvent("npc:added", trackSpawned);
    api.onCustomEvent("teleport:can-start", refuseTeleport);
  },
  _test: {
    KAMIL_IDS, ATTACK_SPEED, ATTACK_ANIMATION, MAGIC_DAMAGE, MAGIC_HIT_DELAY, ENCASED_TICKS, INCANTATION, FROZEN_MESSAGE,
    FROZEN_GRAPHIC, CAST, MAGIC_CHANCE_IN_MELEE, ENCASED_ATTRIBUTE, inMeleeRange, encased, landingTile, teleportIfStuck,
    track, active,
  },
};
