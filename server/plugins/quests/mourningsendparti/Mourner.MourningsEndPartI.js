/**
 * Mourning's End Part I: the Arandar mourner's vial, which drains its attacker's combat stats.
 *
 * Sources:
 *  - Wiki "Mourner": the level 11 mourners "will drain all your combat stats (including Hitpoints) to 20 when
 *    attacked, along with the message The Mourner throws a vial at you. You feel weakened."
 *  - Wiki "Mourning's End Part I", Obtaining mourner gear: "Right before you land your first hit, they will always
 *    attempt to throw a potion that reduces your combat stats to 20, including your Hitpoints." It "is possible to
 *    kill the mourner without having your stats reduced, if you initiate combat with a weapon that can either 1-hit
 *    kill it, or hits multiple times at once to add up enough damage to kill it."
 *  - Wiki "Combat": the combat skills are Attack, Strength, Defence, Ranged, Magic, Hitpoints and Prayer.
 *    "Stats reduced this way cannot be instantly restored with a potion."
 *  - rsprox 243/976154, one fight. Tick 2172: the first hit lands, the mourner says its line and throws, and the message
 *    shows. Tick 2174: all seven stats are 20. From then on every second tick puts back to 20 whatever is above it: food
 *    eaten at 2181 (37 hitpoints), 2187 (38) and 2191 (38) is gone at 2182, 2188 and 2192, and the points the
 *    stats regain at 2175 and 2200 at 2176 and 2202. The mourner dies at 2202; at 2275 the stats rise to 21 and stay.
 *
 * Ours: the vial is thrown once per mourner per attacker, the tick after that attacker's first hit lands (a 0 counts:
 * the Mourner page drains "when attacked"), when the mourner is still alive then (so hits landing together can
 * still kill it first; live throws on the hit's own tick), and the stats fall 2 ticks after the hit, as recorded. Levels
 * already at 20 or below stay. How long the stats are held is only bounded by the recording: ours is until the fight is over
 * (either is dead or logged out, or the player is more than AWAY_TILES off, a teleport included), and never past HOLD_TICKS.
 * A fight that is over is forgotten, so the next one gets a new vial. The hook is onCombatHitResolved, not an
 * Area: an Area has no hit callback, and the hook costs one NPC check per resolved hit, not a per-tick sweep.
 */

const DRAINED_LEVEL = 20;
const VIAL_MESSAGE = "The Mourner throws a vial at you. You feel weakened.";
/** The stats are put back to DRAINED_LEVEL every second tick (rsprox 243/976154). */
const HOLD_INTERVAL = 2;
/** Ours: the longest the hold can last; the recorded stats rise again 101 ticks after the drain. */
const HOLD_TICKS = 100;
/** Ours: farther than this from the mourner, or on another plane, the player has left it. */
const AWAY_TILES = 15;
/** The throw, as recorded at tick 2172. */
const THROW = {
  line: "This will cut you down to size!", seq: 385, launch: 193, stars: 426, starsDelay: 46,
  projectile: { id: 192, start: 28, end: 46, from: 41, to: 37, angle: 15, progress: 32 }, sounds: [2708, 2727],
};
const COMBAT_SKILLS = ["ATTACK", "STRENGTH", "DEFENCE", "RANGED", "MAGIC", "PRAYER"];

/** @param ctx { MOURNER_ID } the Arandar mourner's content id. */
function createMourner(api, ctx) {
  const { Animation, Graphic, GraphicHeight, Projectile, Skill, Task, TaskManager } = api.core;
  /** mourner -> the players it is fighting, whom it has thrown its vial at (or is about to). */
  const thrown = new WeakMap();

  function drain(player) {
    const skills = player.getSkillManager();
    for (const name of COMBAT_SKILLS) {
      const skill = Skill[name];
      if (skills.getCurrentLevel(skill) > DRAINED_LEVEL) skills.setCurrentLevel(skill, DRAINED_LEVEL, true);
    }
    if (player.getHitpoints() > DRAINED_LEVEL) player.setHitpoints(DRAINED_LEVEL);
  }

  function throwVial(mourner, player) {
    const { projectile } = THROW;
    mourner.forceChat(THROW.line);
    mourner.performAnimation(new Animation(THROW.seq));
    mourner.performGraphic(Graphic.atHeight(THROW.launch, GraphicHeight.ARCHER_DRAW));
    Projectile.createProjectile(mourner, player, projectile.id, projectile.start, projectile.end, projectile.from, projectile.to)
      .withAngle(projectile.angle).withProgress(projectile.progress).sendProjectile();
    player.performGraphic(Graphic.delayed(THROW.stars, THROW.starsDelay, GraphicHeight.SPELL_CAST));
    for (const sound of THROW.sounds) player.getPacketSender().sendSoundEffect(sound, 1, 0);
    player.sendMessage(VIAL_MESSAGE);
  }

  const alive = (mobile) => mobile.isRegistered() && mobile.getHitpoints() > 0;

  function away(player, mourner) {
    const from = mourner.getLocation(), at = player.getLocation();
    return at.getZ() !== from.getZ() || at.getDistance(from) > AWAY_TILES;
  }

  /**
   * One player's fight with a mourner, from the tick after their first hit: the vial, then the drain, which keeps the stats
   * down (a potion, food or a regained point lasts until the next look). It runs on past HOLD_TICKS, without draining, as
   * the fight does; however it stops, the mourner forgets the player.
   */
  class VialTask extends Task {
    constructor(player, mourner) {
      super(1, player);
      this.player = player;
      this.mourner = mourner;
      this.ticks = 0;
    }

    execute() {
      if (!alive(this.player) || !alive(this.mourner) || away(this.player, this.mourner)) return this.stop();
      const held = this.ticks++ - 1;
      if (held < 0) throwVial(this.mourner, this.player);
      else if (held <= HOLD_TICKS && held % HOLD_INTERVAL === 0) drain(this.player);
    }

    stop() {
      super.stop();
      thrown.get(this.mourner)?.delete(this.player);
    }
  }

  /** onCombatHitResolved: a player's first hit on a mourner sets off its vial. */
  function hitResolved({ attacker, target }) {
    if (!attacker?.isPlayer?.() || !target?.isNpc?.()) return;
    const player = attacker.getAsPlayer();
    const mourner = target.getAsNpc();
    if (mourner.getContentId(player) !== ctx.MOURNER_ID) return;
    let players = thrown.get(mourner);
    if (!players) thrown.set(mourner, players = new WeakSet());
    if (players.has(player)) return;
    players.add(player);
    TaskManager.submit(new VialTask(player, mourner));
  }

  /** onNpcDeath: a mourner that respawns throws again. */
  function died({ npc }) {
    if (npc) thrown.delete(npc);
  }

  return { hitResolved, died };
}

module.exports = { createMourner };
