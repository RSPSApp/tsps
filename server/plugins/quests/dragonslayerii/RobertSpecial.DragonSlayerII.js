/**
 * Robert the Strong's special attack in Bob's dream (docs/robert-the-strong.md).
 *
 * No recording of the fight exists, so this follows the OSRS Wiki (Dragon Slayer II): about every 25 seconds he shouts
 * and his bow is charged, then he fires a purple arrow for 50+ that turns the prayers off, unless the player is behind
 * one of the four pillars. A player who stays there is brought back to him. The values marked "ours" have no source.
 *
 * His ordinary arrows also hit partly through Protect from Missiles (Wiki, Dragon Slayer II): his ranged
 * method below lets the prayer through for half an accurate arrow.
 */
const TIMING = Object.freeze({
  every: 42, // "approximately every twenty-five seconds", shout to shout
  charge: 5, // ours: shout to arrow
  hide: 5, // ours: blocked arrow to the pull back
  attack: 4, // his attack speed
});
const DAMAGE = Object.freeze({ min: 50, max: 60 }); // "50+"; the most is ours
const SHOUT = "See if you can hide from this!";
const PULL = "Face me you coward!";
const SEQ = Object.freeze({ charge: 7893, shoot: 7886 }); // ds2_robert_bow_charge, ds2_robert_special
const SPOT = Object.freeze({ launch: 1475, travel: 1476 }); // ds2_robert_spec_launch, ds2_robert_spec_travel
/** An archer NPC's recorded arrow (RangedCombatMethod). */
const FLIGHT = Object.freeze({ start: 41, endBase: 46, perTile: 5, startHeight: 40.75, endHeight: 36.5, angle: 15, progress: 11 });

module.exports = function createRobertSpecial(api, { arena }) {
  const { Animation, CombatFactory, CombatMethod, CombatType, Graphic, GraphicHeight, Location, NpcIdentifiers, PendingHit, PrayerHandler, Projectile, RangedCombatMethod, RegionManager } = api.core;

  const ROBERT_ID = NpcIdentifiers.ROBERT_THE_STRONG_2;
  /** Of an ordinary arrow Protect from Missiles lets through. Ours: the Wiki says only "partially". */
  const PRAYER_SHARE = 0.5;

  /**
   * His ordinary arrows, as the generic ranged method rolls them, except that the protection prayer
   * lets half of an accurate arrow through instead of negating it (Wiki, Dragon Slayer II: he hits
   * partly through Protect from Missiles; the Grotesque Guardians' Dusk likewise halves a protected
   * ranged hit). The prayer is still read on the landing tick, as for every NPC arrow.
   */
  class RobertRangedMethod extends RangedCombatMethod {
    hits(character, target) {
      const hits = super.hits(character, target);
      for (const hit of hits) hit.setProtectionShare(PRAYER_SHARE);
      return hits;
    }
  }
  api.registerNpcCombatMethodProvider?.([ROBERT_ID], RobertRangedMethod, { singleton: false });

  /** Gives the arrow its style, and turns the prayers off as it lands. */
  const strongArrow = new (class StrongArrow extends CombatMethod {
    type() { return CombatType.RANGED; }
    hits() { return []; }
    handleAfterHitEffects(hit) {
      const target = hit?.getTarget?.();
      if (target?.isPlayer?.() && target.getHitpoints() > 0) PrayerHandler.deactivatePrayers(target.getAsPlayer());
    }
  })();

  /**
   * Whether his line to a tile is clear, drawn either way: at a pillar's edge the two can differ. His ordinary shots
   * draw it from the player (CombatRange), so a player he can shoot is never hidden; only his own line sees one who
   * stands at a pillar's side, not "completely behind" it (Wiki).
   */
  const clear = (robert, tile) => {
    const from = robert.getLocation(), area = robert.getPrivateArea();
    return RegionManager.canProjectileAttackReturn(from, tile, 1, area) || RegionManager.canProjectileAttackReturn(tile, from, 1, area);
  };
  const sees = (robert, player) => clear(robert, player.getLocation());

  /** Back to his ordinary attacks. */
  function release(robert, player, delay = 0) {
    robert.setScriptedMovement(false);
    if (delay > 0) robert.getCombat().setAttackDelay(delay);
    if (robert.getCombat().getTarget?.() !== player) robert.getCombat().attack(player);
  }

  /** The end of the arrow's line: the player, or the last tile before the pillar they are behind. */
  function lineEnd(robert, player) {
    const from = robert.getLocation(), to = player.getLocation();
    const steps = Math.max(Math.abs(to.getX() - from.getX()), Math.abs(to.getY() - from.getY()));
    let end = from;
    for (let step = 1; step <= steps; step++) {
      const tile = new Location(Math.round(from.getX() + (to.getX() - from.getX()) * step / steps),
        Math.round(from.getY() + (to.getY() - from.getY()) * step / steps), from.getZ());
      if (!clear(robert, tile)) break;
      end = tile;
    }
    return end;
  }

  function shoot(robert, player, hits) {
    robert.performAnimation(new Animation(SEQ.shoot));
    robert.performGraphic(new Graphic(SPOT.launch, 0, GraphicHeight.ARCHER_DRAW));
    const target = hits ? player : lineEnd(robert, player);
    const end = Projectile.arrivalCycles(robert, target, FLIGHT.endBase, FLIGHT.perTile);
    new Projectile(robert.getLocation(), hits ? player.getLocation() : target, hits ? player : null, SPOT.travel,
      FLIGHT.start, end, FLIGHT.startHeight, FLIGHT.endHeight, robert.getPrivateArea())
      .withAngle(FLIGHT.angle).withProgress(FLIGHT.progress).sendProjectile();
    if (!hits) return;
    const hit = new PendingHit(robert, player, strongArrow, { delay: Projectile.ticksToLand(end), rollAccuracy: false });
    hit.markProtectionBypassed(); // the Wiki names the pillars as the only way to avoid it
    hit.setTotalDamage(DAMAGE.min + Math.floor(Math.random() * (DAMAGE.max - DAMAGE.min + 1)));
    CombatFactory.addPendingHit(hit);
  }

  /** Beside him, on the player's side when that tile is open. */
  function besideHim(robert, player) {
    const at = robert.getLocation(), to = player.getLocation();
    const tiles = [];
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      if ((dx || dy) && RegionManager.canMove(at.getX(), at.getY(), at.getX() + dx, at.getY() + dy, at.getZ(), 1, 1, robert.getPrivateArea())) {
        tiles.push(new Location(at.getX() + dx, at.getY() + dy, at.getZ()));
      }
    }
    const far = (tile) => (tile.getX() - to.getX()) ** 2 + (tile.getY() - to.getY()) ** 2;
    return tiles.sort((a, b) => far(a) - far(b))[0] ?? at.clone();
  }

  function pullBack(robert, player) {
    robert.forceChat(PULL);
    player.getCombat().reset();
    player.getMovementQueue().reset();
    player.moveTo(besideHim(robert, player));
  }

  /** One tick of the fight, from the dream's area. */
  function process(area, player, robert) {
    const fight = area.robertFight;
    if (robert.getHitpoints() <= 0 || player.getHitpoints() <= 0 || !arena.inside(player.getLocation())) {
      if (fight) robert.setScriptedMovement(false);
      area.robertFight = null; // left the arena, or over: the next fight counts from its start
      return;
    }
    if (!fight) {
      if (robert.getCombat().getTarget?.() === player) area.robertFight = { tick: 0, next: TIMING.every, shotAt: 0, pullAt: 0 };
      return;
    }
    fight.tick++;
    if (fight.shotAt) {
      if (fight.tick < fight.shotAt) return;
      fight.shotAt = 0;
      const hits = sees(robert, player);
      shoot(robert, player, hits);
      if (hits) release(robert, player, TIMING.attack);
      else fight.pullAt = fight.tick + TIMING.hide;
    } else if (fight.pullAt) {
      const back = sees(robert, player);
      if (!back && fight.tick < fight.pullAt) return;
      fight.pullAt = 0;
      if (!back && !player.isUntargetable()) pullBack(robert, player); // not one already teleporting out
      release(robert, player);
    } else if (fight.tick >= fight.next) {
      fight.next = fight.tick + TIMING.every;
      fight.shotAt = fight.tick + TIMING.charge;
      robert.setScriptedMovement(true); // he stands and charges: no step and no ordinary shot
      robert.getMovementQueue().reset();
      robert.forceChat(SHOUT);
      robert.performAnimation(new Animation(SEQ.charge));
    }
  }

  return { process, TIMING, DAMAGE, SEQ, SPOT, SHOUT, PULL, createRangedMethod: () => RobertRangedMethod, PRAYER_SHARE, ROBERT_ID };
};
