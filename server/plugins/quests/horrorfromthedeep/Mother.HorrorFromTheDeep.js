"use strict";

/**
 * The dagannoth mother's attacks, from four rsprox.com recordings (revision 243):
 * 5d4fad13f5f447e281cab63cdba12507 ticks 14775-15096, 1a591ab3cbb643cba9f693cd25873639 ticks 1647-1763,
 * 062f9a696a544b7aaf2d622c1e1929ff ticks 4211-4360 and bddf481588aa420ea6249abd7f2f843b ticks 2166-2552.
 *
 * - Without Protect from Missiles on she stays where she is within ten tiles and fires spines, two hits an attack: 78 times
 *   in 5d4fad13 and, two tiles off, from the tick after the prayer ran out in 062f9a69 (ticks 4315-4356).
 * - With it on she walks in and only bites (bddf4815 ticks 2175-2307), and one who cannot reach the player does nothing
 *   (062f9a69 ticks 4217-4315, 1a591ab3 from tick 1651).
 * - Beside a player who prays against neither she bites on (bddf4815 ticks 2308-2550, after the prayer has run out).
 * - Always every four ticks. The spines fly from client cycle 10 to 46 + 5 a tile, and land on the tick that cycle falls in.
 *
 * From the Wiki (Dagannoth mother, Horror from the Deep): up to 9 in melee and 12 twice at range; "ranged at a distance and
 * melee up close, but may detect Prayer changes and automatically use the opposite attack type". So against Protect from
 * Melee she fires, which no public recording shows.
 */
const RANGED_REACH = 10;
const SPINES_MAX_HIT = 12; // Wiki
const SPINES_A_SHOT = 2;
const SPINES_ANIMATION = 1343; // horror_dagannoth_rangeattack
const SPINES_SOUND = { id: 1623, radius: 10 }; // dagganoth_spines
/** horror_spines_travel; the heights are sent times four (210 and 110). */
const SPINES = { id: 294, start: 10, endBase: 46, endPerTile: 5, startHeight: 52.5, endHeight: 27.5, angle: 25, progress: 50 };

/** Tiles from the edge of `npc` to the player: 1 beside them, 0 on them. */
function tilesBetween(npc, player) {
  const at = npc.getLocation(), to = player.getLocation(), size = Math.max(1, npc.getSize());
  const gap = (from, tile) => Math.max(from - tile, 0, tile - (from + size - 1));
  return Math.max(gap(at.getX(), to.getX()), gap(at.getY(), to.getY()));
}

/** The combat method of the mother's six colours; a new one is made for each attack, so it keeps its style. */
function motherCombat(core) {
  const { MeleeCombatMethod, CombatType, PendingHit, Animation, Projectile, PrayerHandler } = core;

  function bites(npc, target) {
    if (!target?.isPlayer?.()) return true;
    if (PrayerHandler.isActivated(target, PrayerHandler.PROTECT_FROM_MISSILES)) return true;
    if (PrayerHandler.isActivated(target, PrayerHandler.PROTECT_FROM_MELEE)) return false;
    const at = npc.getLocation(), to = target.getLocation(), size = Math.max(1, npc.getSize());
    const inside = (from, tile) => tile >= from && tile < from + size;
    // Beside her, not off a corner.
    return tilesBetween(npc, target) === 1 && (inside(at.getX(), to.getX()) || inside(at.getY(), to.getY()));
  }

  return class MotherCombat extends MeleeCombatMethod {
    constructor(npc) {
      super();
      this.melee = !npc || bites(npc, npc.getCombat?.()?.getTarget?.());
    }

    type() {
      return this.melee ? CombatType.MELEE : CombatType.RANGED;
    }

    attackDistance() {
      return this.melee ? 1 : RANGED_REACH;
    }

    /** The spines' sound is an area sound of their own; the bite's is in npc-combat-sounds.json. */
    playsOwnAttackSound() {
      return !this.melee;
    }

    start(npc, target) {
      npc.performAnimation(new Animation(this.melee ? npc.getAttackAnim(target) : SPINES_ANIMATION));
      if (this.melee) return;
      const end = SPINES.endBase + SPINES.endPerTile * tilesBetween(npc, target);
      // The cave copy is shared, and she is her owner's alone: nobody else is sent her spines or hears them.
      const sender = target.getPacketSender();
      sender.sendProjectile(Projectile.centreOf(npc), target.getLocation(), 0, end, SPINES.id, SPINES.startHeight, SPINES.endHeight,
        -(target.getIndex() + 1), SPINES.start, SPINES.angle, SPINES.progress, null);
      const at = npc.getLocation();
      sender.sendAreaSound(SPINES_SOUND.id, at.getX(), at.getY(), at.getZ(), 1, 0, SPINES_SOUND.radius);
    }

    hits(npc, target) {
      if (this.melee) return super.hits(npc, target);
      // 3 ticks from ten tiles, 2 from six and four, 1 from two: the tick the spines' end cycle falls in.
      const delay = Math.max(1, Math.floor((SPINES.endBase + SPINES.endPerTile * tilesBetween(npc, target)) / 30));
      return Array.from({ length: SPINES_A_SHOT }, () => new PendingHit(npc, target, this,
        { delay, damage: Math.floor(Math.random() * (SPINES_MAX_HIT + 1)) }));
    }
  };
}

module.exports = { motherCombat };
