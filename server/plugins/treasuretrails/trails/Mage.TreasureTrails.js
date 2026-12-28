"use strict";

/**
 * The Brassican Mage a master dig summons (Wiki "Brassican Mage"; normal-world recordings rsprox 1034 ticks
 * 3662-3744 and 3764-3816, 3929 ticks 1111-1142 and 1153-1182, 3931). Its first throw comes the tick after it
 * appears, as at 1034 tick 3765 and 3929 tick 1154. In the other five summons live throws on the tick it
 * appears; nothing recorded says when it does which, so ours never does.
 *
 * - It appears on a random free tile up to 5 away in the player's sight (5, 5, 2, 1, 2, 1 and 3 tiles as recorded;
 *   that each tile is as likely, and that the player can walk there, is ours) and calls out one of
 *   its lines on that tick. Unlike the trails' wizards
 *   it comes with no smoke puff, no puff sound and no hint arrow, and cluehelper_npc_id keeps naming it after
 *   its death.
 * - It throws a cabbage every 3 ticks from up to 10 tiles away: human_throw, area sound 2708 at its own
 *   tile and the cabbage, which lands after 46 + 5 cycles a tile (51 beside the player, 96 from ten tiles).
 *   The player's block is sent with the throw, delayed to the landing, hit or miss, and the hitsplat shows
 *   after the flight's whole ticks (1 from two tiles, 2 from three to eight, 3 from ten). A miss shows a 0
 *   and no splash.
 * - Protection prayers do not work on it. This rests on the Wiki ("Brassican Mage": "They attack with Typeless
 *   Magic and as such it cannot be nullified by protection prayers.") and monsters-complete.json; no public
 *   recording shows one used.
 * - It follows the player and leaves once they are too far from the tile they dug on: it stays with them 14
 *   tiles away (1034 tick 3742, 3929 tick 1140) and is gone the tick after 16 (1034 tick 3744, 3929 tick 1142).
 *   The exact live rule is unknown: no public recording shows distance 15, tells the dug tile from the clue's
 *   target tile, or shows a floor change. 15 tiles, measuring from the dug tile and leaving on another floor are
 *   our choices. Its own distance to the player does not decide it: it stays at 11 and 12 tiles (3929 ticks
 *   1136-1140). rsprox 1768 (Leagues, the maintainers' reading) has it gone once a teleport cast at tick 11531 has
 *   taken the player away, at 11534. A cabbage in the air still lands on a player who walked off (3929 tick 1142).
 *   The next dig summons
 *   another (1034 tick 3764, 3929 tick 1153); that it also does so when a living mage has lost its target is ours.
 */
// Three from the normal-world recordings above. "Die deliciously!" is in the Wiki's transcript, and rsprox 1768 (a Leagues
// world) has it at ticks 4545, 11532, 12879 and 13056, as the maintainers read it.
const LINES = Object.freeze(["Vegetate!", "Grow up or leave.", "Rest in cabbage!", "Die deliciously!"]);
const THROW_SEQUENCE = 385; // human_throw
const CABBAGE = "bkfortress_cabbage_travel";
// The packet carries four times these heights: 163 and 146, as recorded.
const CABBAGE_ARC = Object.freeze({ launch: 41, startHeight: 40.75, endHeight: 36.5, angle: 15, progress: 11 });
const LANDING_BASE = 46;
const LANDING_PER_TILE = 5;
const CYCLES_PER_TICK = 30;
const THROW_SOUND = 2708;
const THROW_SOUND_RADIUS = 10;
const ATTACK_SPEED = 3;
const ATTACK_DISTANCE = 10;
// Each throw also carries an empty spotanim.
const NO_SPOTANIM = -1;
const NO_SPOTANIM_HEIGHT = 96;
const SPAWN_DISTANCE = 5;
const LEAVE_DISTANCE = 15;
const RUN_TILES = 2; // the most a player walks in a tick; further is a teleport
const KEEP_TARGET_FLAG = "combat:keep-target";

let core = null;
let CabbageMethod = null;
// Each mage's cabbages with the cycle they land on.
const thrown = new WeakMap();

const isMage = (npcId) => npcId === core?.NpcIdentifiers.BRASSICAN_MAGE;

function shout(npc, random = Math.random) {
  npc.forceChat?.(LINES[Math.floor(random() * LINES.length)]);
}

/** Those of `tiles` the player can walk to without going so far from the dig that the mage leaves. */
function walkable(tiles, from, region, area) {
  const key = (x, y) => `${x},${y}`;
  const wanted = new Set(tiles.map((tile) => key(tile.getX(), tile.getY())));
  const seen = new Set([key(from.getX(), from.getY())]);
  const queue = [from];
  let left = wanted.size;
  for (let i = 0; left > 0 && i < queue.length; i++) {
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const next = new core.Location(queue[i].getX() + dx, queue[i].getY() + dy, from.getZ());
        const at = key(next.getX(), next.getY());
        if (seen.has(at) || tilesApart(from, next) >= LEAVE_DISTANCE || !region.canMovestart(queue[i], next, 1, 1, area)) continue;
        seen.add(at);
        queue.push(next);
        if (wanted.has(at)) left--;
      }
    }
  }
  return tiles.filter((tile) => seen.has(key(tile.getX(), tile.getY())));
}

/** A random free tile up to 5 away that sees the player and that they can walk to, or null. */
function spawnTile(player, region, random = Math.random) {
  const at = player.getLocation();
  const area = player.getPrivateArea?.();
  const tiles = [];
  for (let dx = -SPAWN_DISTANCE; dx <= SPAWN_DISTANCE; dx++) {
    for (let dy = -SPAWN_DISTANCE; dy <= SPAWN_DISTANCE; dy++) {
      if (dx === 0 && dy === 0) continue;
      const tile = new core.Location(at.getX() + dx, at.getY() + dy, at.getZ());
      if (!region.blocked(tile, area) && region.canProjectileAttackReturn?.(tile, at, 1, area) !== false) tiles.push(tile);
    }
  }
  const reached = walkable(tiles, at, region, area);
  return reached[Math.floor(random() * reached.length)] ?? null;
}

/** Whether the mage still fights `player`; one that lost its target is summoned again by the next dig (ours). */
function fights(npc, player) {
  const combat = npc.getCombat?.();
  return !combat?.getTarget || combat.getTarget() === player;
}

const tilesApart = (a, b) => a.getZ() !== b.getZ() ? Infinity : Math.max(Math.abs(a.getX() - b.getX()), Math.abs(a.getY() - b.getY()));

/**
 * Lands the cabbages in the air when a player walks out of the mage's reach; the hit queue drops the hits of an
 * NPC that is gone. A teleport, a death or a logout before the landing drops them.
 */
function landThrown(npc, player) {
  // The hit must not make the player fight an NPC that is gone.
  npc.setFlag(core.CombatFactory.BYSTANDER_FLAG);
  const queue = player.getCombat().getHitQueue();
  const left = player.getLocation().clone();
  const now = core.World.getProcessCycle();
  for (const { hit, lands, generation } of thrown.get(npc) ?? []) {
    const ticks = lands - now;
    if (ticks < 0) continue;
    const land = () => {
      if (player.isRegistered() && queue.getIncomingGeneration() === generation &&
        tilesApart(left, player.getLocation()) <= RUN_TILES * ticks) core.CombatFactory.executeHit(hit);
    };
    if (ticks === 0) land();
    else core.TaskManager.submit(new core.CountdownTask(player, ticks, land));
  }
}

/** Sends the mage away (`dismiss`) once its player is too far from where they dug or on another floor (both ours, see above), while `current` says the fight is on. */
function follow(npc, player, current, dismiss) {
  npc.setFlag?.(KEEP_TARGET_FLAG);
  const dug = player.getLocation().clone();
  let last = dug;
  core.TaskManager.submit(new (class extends core.Task {
    execute() {
      if (!current()) { this.stop(); return; }
      const at = player.getLocation().clone();
      const walked = tilesApart(last, at) <= RUN_TILES;
      last = at;
      if (tilesApart(dug, at) < LEAVE_DISTANCE) return;
      this.stop();
      if (walked) {
        // It still takes its turn on the tick it leaves, with a last throw when one is due (1034 tick 3744).
        npc.process();
        if (!current()) return;
        landThrown(npc, player);
      }
      dismiss();
    }
  })(1));
}

/** Client cycles from the throw to the cabbage reaching the target. */
function landingCycles(npc, target) {
  return LANDING_BASE + LANDING_PER_TILE * core.Projectile.flightDistance(npc.getLocation(), target.getLocation());
}

function methodClass() {
  if (CabbageMethod) return CabbageMethod;
  const { Animation, CombatFactory, CombatMethod, CombatType, PendingHit, Projectile, Sounds } = core;
  CabbageMethod = class extends CombatMethod {
    type() {
      return CombatType.MAGIC;
    }

    attackDistance() {
      return ATTACK_DISTANCE;
    }

    attackSpeed() {
      return ATTACK_SPEED;
    }

    playsOwnAttackSound() {
      return true;
    }

    start(npc, target) {
      npc.performAnimation(new Animation(THROW_SEQUENCE));
      npc.performGraphic(core.Graphic.atHeight(NO_SPOTANIM, NO_SPOTANIM_HEIGHT));
      Projectile.createProjectile(npc, target, core.CacheDefinitions.getSpotanimId(CABBAGE), CABBAGE_ARC.launch,
        landingCycles(npc, target), CABBAGE_ARC.startHeight, CABBAGE_ARC.endHeight)
        .withAngle(CABBAGE_ARC.angle).withProgress(CABBAGE_ARC.progress).sendProjectile();
      const at = npc.getLocation();
      Sounds.playAreaSound({ soundId: THROW_SOUND, source: npc, x: at.getX(), y: at.getY(), level: at.getZ(), loops: 1, radius: THROW_SOUND_RADIUS });
    }

    hits(npc, target) {
      const cycles = landingCycles(npc, target);
      const hit = new PendingHit(npc, target, this, Math.max(1, Math.floor(cycles / CYCLES_PER_TICK)));
      CombatFactory.applyStyleDamage(hit, npc.getDefinition().getMaxHit(), { bypassProtectionPrayer: true });
      const block = target.getBlockAnim?.() ?? -1;
      if (block >= 0) {
        target.performAnimation(new Animation(block, cycles));
        hit.getQueuedImpact().block = true;
      }
      const now = core.World.getProcessCycle();
      thrown.set(npc, [...(thrown.get(npc) ?? []).filter(({ lands }) => lands >= now), { hit, lands: now + hit.getDelay(), generation: target.getCombat().getHitQueue().getIncomingGeneration() }]);
      return [hit];
    }
  };
  return CabbageMethod;
}

function attach(api) {
  core = api.core;
  // Optional so trail tests that stub the plugin API without combat still load.
  api.registerNpcCombatMethodProvider?.([core.NpcIdentifiers.BRASSICAN_MAGE], methodClass());
}

module.exports = { attach, isMage, shout, spawnTile, fights, follow, LINES };
