"use strict";

/**
 * Kamil, the ice warrior of Desert Treasure I (3458), and his Nightmare Zone copies (6345 normal,
 * 1129 hard).
 *
 * Wiki (Kamil; Kamil (Nightmare Zone); Desert Treasure I, Killing Kamil):
 * - Melee (crush) and Magic, attack speed 4. Melee max hit 23 (43 for the hard Nightmare Zone
 *   copy), Magic "5x2": "two hits of up to 5 damage each".
 * - "His magic attack is weak but accurate, and will encase the player in ice for a short time,
 *   preventing them from eating or teleporting. His melee attack is much stronger."
 * - "When not in melee range he will use his magic very often, keeping the player stunned for the
 *   majority of the fight."
 * - DT1: "When frozen, you're unable to move or attack for several seconds"; Nightmare Zone: his
 *   freezes "interrupt movement and auto-retaliate".
 * - Chants and incantations: he says "Sallamakar Ro!" while casting the spell, which is "similar to
 *   Ice Barrage".
 * - He can't be safespotted: "Hiding behind the rock no longer works", "Kamil will teleport if you
 *   have another player blocking", and he "can teleport short distances around the player".
 *
 * The encasing is a stun: no moving, attacking or eating, and the player's attack is cancelled (the
 * stun ends their combat, which is the interrupted auto-retaliate); teleports are refused while it
 * lasts ("teleport:can-start").
 *
 * Ours, where the Wiki gives no figure: the encasing lasts ENCASED_TICKS; in melee range he casts
 * at MAGIC_CHANCE_IN_MELEE (out of it, always); the spell always lands (rolled 0-5 for each hit,
 * Protect from Magic still applies) on the Ice Barrage hit delay with its impact graphic
 * (ice_barrage_impact); he swings his sword (ATTACK_ANIMATION) for both attacks, as no source
 * names a cast animation. When his attack is due, he has stopped and still can't hit his target
 * within his spell's reach (a rock or a player in the way), he teleports to the free tile beside them nearest him, with no
 * graphic as none is documented. His spell immunities and the Ice Path's stat drain are not part
 * of this.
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
const MAGIC_MAX_HIT = 5;
const MAGIC_HITS = 2;
/** Ours: the Wiki says "very often" out of melee range and "frequently" overall, with no figure. */
const MAGIC_CHANCE_IN_MELEE = 0.5;
/** Ours: "a short time" / "several seconds". */
const ENCASED_TICKS = 5;
const INCANTATION = "Sallamakar Ro!";
/**
 * human_sword_transslash: the quest Kamil's attack in the NPC animation data. The Nightmare Zone
 * copies share his model, but their data only guesses an unarmed punch, so all three use it.
 */
const ATTACK_ANIMATION = 391;
const ICE_IMPACT_GRAPHIC = 369; // ice_barrage_impact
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

/** The Ice Barrage hit delay (no projectile): 1 + (1 + distance) / 3 ticks. */
function magicHitDelay(npc, target) {
  return 1 + Math.floor((1 + core.CombatPosition.distance(npc, target)) / 3);
}

function encased(player) {
  return core.World.getProcessCycle() < Number(player.getAttribute(ENCASED_ATTRIBUTE) ?? 0);
}

/** Encases a player in ice: a stun (no moving, attacking or eating) and no teleporting. */
function encase(player) {
  const { CombatFactory, Graphic, TimerKey } = core;
  player.performGraphic(new Graphic(ICE_IMPACT_GRAPHIC));
  if (player.getTimers().has(TimerKey.STUN_IMMUNITY)) return;
  CombatFactory.stunTicks(player, ENCASED_TICKS, false, { graphic: null, message: false });
  player.setAttribute(ENCASED_ATTRIBUTE, core.World.getProcessCycle() + ENCASED_TICKS);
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

/** Teleports a stuck Kamil beside his target; true when he moved. */
function teleportIfStuck(npc) {
  const combat = npc.getCombat();
  const target = combat.getTarget();
  if (!target?.isPlayer?.() || combat.getAttackDelay() > 0 || npc.getMovementQueue().size() > 0) return false;
  if (target.getLocation().getZ() !== npc.getLocation().getZ()) return false;
  // "Short distances around the player": a target beyond his spell's reach is chased, not jumped to.
  if (core.CombatPosition.distance(npc, target) > MAGIC_DISTANCE) return false;
  const method = core.CombatFactory.getMethod(npc);
  if (core.CombatRange.canReach(npc, method, target)) return false;
  const destination = landingTile(npc, target);
  if (!destination) return false;
  npc.moveTo(destination);
  return true;
}

function processActive() {
  for (const npc of active) {
    if (!npc.isRegistered()) {
      active.delete(npc);
      continue;
    }
    if (npc.getHitpoints() > 0) teleportIfStuck(npc);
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
      npc.performAnimation(new Animation(ATTACK_ANIMATION));
      if (!melee) npc.forceChat(INCANTATION);
    }

    hits(npc, target) {
      if (this.style === CombatType.MELEE) {
        const hit = new PendingHit(npc, target, this, 0);
        CombatFactory.applyStyleDamage(hit, npc.getDefinition().getMaxHit());
        return [hit];
      }
      const delay = magicHitDelay(npc, target);
      const hits = [];
      for (let i = 0; i < MAGIC_HITS; i++) {
        // Only the first carries the encasing (handleAfterHitEffects).
        const hit = new PendingHit(npc, target, this, { delay, rollAccuracy: false, handleAfterHitEffects: i === 0 });
        CombatFactory.applyStyleDamage(hit, MAGIC_MAX_HIT);
        hits.push(hit);
      }
      return hits;
    }

    handleAfterHitEffects(hit) {
      const target = hit.getTarget?.();
      if (hit.getCombatType() !== CombatType.MAGIC || !target?.isPlayer?.() || target.getHitpoints() <= 0) return;
      encase(target.getAsPlayer());
    }
  };
}

module.exports = {
  name: "Kamil",
  description: "Kamil (Desert Treasure I and Nightmare Zone) fights with a sword and an ice spell that hits twice and encases the player, stopping them moving, attacking, eating and teleporting; he teleports beside a player he can't hit.",
  members: true,
  register(api) {
    core = api.core;
    api.registerNpcCombatMethodProvider(KAMIL_ID_LIST, createMethod(), { singleton: false });
    api.onCustomEvent("npc:added", trackSpawned);
    api.onCustomEvent("teleport:can-start", refuseTeleport);
  },
  _test: {
    KAMIL_IDS, ATTACK_SPEED, ATTACK_ANIMATION, MAGIC_MAX_HIT, MAGIC_HITS, ENCASED_TICKS, INCANTATION, ICE_IMPACT_GRAPHIC,
    MAGIC_CHANCE_IN_MELEE, ENCASED_ATTRIBUTE, inMeleeRange, magicHitDelay, encased, landingTile, teleportIfStuck, track, active,
  },
};
