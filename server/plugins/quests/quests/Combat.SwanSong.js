/**
 * The Sea Troll Queen's attacks (4315), from RSProx 20261226T164607-dc3eca5 (revision 243), ticks 4799-4942:
 *
 * - An attack every four ticks, from where she is; she takes no step while the player is within nine tiles, as recorded.
 *   Past her reach she follows (Scenes.SwanSong.js).
 * - Beside her, 18 blows and 17 waves in no order, whatever the player prays against: here an even choice each time.
 * - Out of her reach, a wave (nine and three tiles away, no prayer on), or the prayer drain below.
 * - The wave flies from client cycle 25 to 46 + 10 a tile and lands on the tick that cycle falls in. What it does there is
 *   sent with the cast: its impact, or a splash that shows no hitsplat.
 *
 * Accuracy and the most a blow hits (16) are her definition's. Protect from Magic stops all of a wave (recorded).
 *
 * From the Wiki (Sea Troll Queen): a wave hits up to 37, and she "reverts to her prayer-draining ability should the player
 * remain outside of melee distance with an overhead prayer active". That drain is recorded in rsprox 243/976020 (as quoted
 * in the review of PR #10926), ticks 4950 and 4954, with Protect from Magic on, nine and three tiles away: no wave, no
 * animation and no hitsplat, but a projectile from the player to her, a graphic, a sound and a message, and the points are
 * gone on that same tick: 65 to 42, then 41 to 23.
 */
const WAVE_MAX_HIT = 37; // Wiki; a definition has one maximum for every style
const REACH = 10; // Ours: the recording's furthest wave is nine tiles
const CAST = { anim: 3992, gfx: 161, height: 92, sound: 213 }; // swan_queen_spellcast, waterwave_casting, waterwave_cast_and_fire
/** waterwave_travel; the sender counts heights in fours (300 and 124). */
const WAVE = { id: 162, start: 25, endBase: 46, endPerTile: 10, angle: 16, progress: 64, startHeight: 75, endHeight: 31 };
const HIT = { gfx: 163, sound: 214 }; // waterwave_impact, waterwave_hit
const SPLASH = { gfx: 85, sound: 227 }; // failedspell_impact, spellfail
/** The projectile ends as the wave does; 144 and 124 in fours. The sound is a loop longer for every two tiles: 6 at nine, 3 at three. */
const DRAIN = { id: 171, start: 48, startHeight: 36, endHeight: 31, gfx: 172, sound: 149, message: "Your prayer got drained!" };
const drainLoops = (tiles) => Math.floor(tiles / 2) + 2; // Ours between the two recorded
const drainPoints = (points) => 10 + Math.floor(points / 5); // Ours: it gives both recorded amounts, 23 of 65 and 18 of 41
const IMPACT_HEIGHT = 124;
const SOUND_RADIUS = 10;
const CYCLES_PER_TICK = 30;

/** Tiles from the edge of `npc` to the player: 1 beside her. */
function tilesBetween(npc, player) {
  const at = npc.getLocation(), to = player.getLocation(), size = npc.getSize();
  const gap = (from, tile) => Math.max(from - tile, 0, tile - (from + size - 1));
  return Math.max(gap(at.getX(), to.getX()), gap(at.getY(), to.getY()));
}

module.exports = function registerQueenCombat(api) {
  const { Animation, CombatMethod, CombatRange, CombatType, Graphic, NpcIdentifiers, PendingHit, PrayerHandler, Skill, applyPrayerDrainModifiers } = api.core;
  const beside = (queen, target) => CombatRange.canReach(queen, api.getCombatFactory().MELEE_COMBAT, target);
  const praysOverhead = (player) => [...PrayerHandler.OVERHEAD_PRAYERS, ...PrayerHandler.RUINOUS_OVERHEADS]
    .some((prayer) => PrayerHandler.isActivated(player, prayer));

  class SeaTrollQueenCombat extends CombatMethod {
    constructor() {
      super();
      this.style = CombatType.MAGIC;
    }

    type() {
      return this.style;
    }

    attackDistance() {
      return REACH;
    }

    /** A blow has no sound of its own (recorded), and the wave's are area sounds. */
    playsOwnAttackSound() {
      return true;
    }

    start(queen, target) {
      const near = beside(queen, target), tiles = tilesBetween(queen, target);
      this.ends = WAVE.endBase + WAVE.endPerTile * tiles;
      this.drains = !near && praysOverhead(target);
      if (this.drains) {
        this.style = CombatType.MAGIC;
        this.drain(queen, target, tiles);
        return;
      }
      this.style = near && Math.random() < 0.5 ? CombatType.MELEE : CombatType.MAGIC;
      if (this.style === CombatType.MELEE) {
        queen.performAnimation(new Animation(queen.getAttackAnim(target)));
        return;
      }
      queen.performAnimation(new Animation(CAST.anim));
      queen.performGraphic(Graphic.atHeight(CAST.gfx, CAST.height, 0));
      // She is her player's alone, so nobody else is sent her wave. It starts two tiles into her, nearer the edge from afar.
      const from = queen.getLocation(), sender = target.getPacketSender();
      sender.sendProjectile(from.transform(2, near ? 1 : 0), target.getLocation(), 0, this.ends, WAVE.id, WAVE.startHeight, WAVE.endHeight,
        target, WAVE.start, WAVE.angle, WAVE.progress, null);
      sender.sendAreaSound(CAST.sound, from.getX(), from.getY(), from.getZ(), 1, 0, SOUND_RADIUS);
    }

    drain(queen, player, tiles) {
      const at = player.getLocation(), sender = player.getPacketSender(), skills = player.getSkillManager();
      sender.sendProjectile(at, queen.getLocation(), 0, this.ends, DRAIN.id, DRAIN.startHeight, DRAIN.endHeight,
        queen, DRAIN.start, WAVE.angle, WAVE.progress, null);
      player.performGraphic(Graphic.atHeight(DRAIN.gfx, IMPACT_HEIGHT, 0));
      sender.sendAreaSound(DRAIN.sound, at.getX(), at.getY(), at.getZ(), drainLoops(tiles), 0, SOUND_RADIUS);
      sender.sendMessage(DRAIN.message);
      const points = applyPrayerDrainModifiers(player, drainPoints(skills.getCurrentLevel(Skill.PRAYER)), { attacker: queen });
      skills.decreaseCurrentLevel(Skill.PRAYER, points, 0);
    }

    hits(queen, target) {
      if (this.drains) return [];
      if (this.style === CombatType.MELEE) return [new PendingHit(queen, target, this, 0)];
      const hit = new PendingHit(queen, target, this,
        { delay: Math.floor(this.ends / CYCLES_PER_TICK), damage: Math.floor(Math.random() * (WAVE_MAX_HIT + 1)) });
      const impact = hit.isAccurate() ? HIT : SPLASH, at = target.getLocation();
      target.performGraphic(Graphic.atHeight(impact.gfx, IMPACT_HEIGHT, this.ends));
      target.getPacketSender().sendAreaSound(impact.sound, at.getX(), at.getY(), at.getZ(), 1, this.ends, SOUND_RADIUS);
      if (!hit.isAccurate()) {
        hit.withoutHitsplat();
        hit.silentImpact = true;
      }
      return [hit];
    }
  }

  api.registerNpcCombatMethodProvider([NpcIdentifiers.SEA_TROLL_QUEEN], SeaTrollQueenCombat, { singleton: false });
};
