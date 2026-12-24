/**
 * Telekinetic Grab cast on an NPC: what the caster and the others around see and hear (the Telekinetic Theatre's
 * guardian, Wyrmscraig's goats). As recorded in the theatre (rsprox 227/01757, 24 casts): telegrab_travel starttime
 * 48, endtime 46 + 10 x the tiles to the target (66-146), heights 35 to 40, and telegrab_impact at that endtime,
 * height 100. The target moves on the tick the projectile lands (17008 cast, 17013 at 146).
 * (A grab on a floor item lands at 90, height 20: MagicOnItemPacketListener.)
 */
const SPELL_ID = 1168;
const CAST_ANIMATION = 723;
const GRAPHIC = { cast: 142, travel: 143, impact: 144 };
const SOUND = { cast: 3006, hit: 3007 };
const HIT_SOUND_DELAY = 4;
const HIT_SOUND_RADIUS = 10;
const START_CYCLES = 48;
const BASE_CYCLES = 46;
const CYCLES_PER_TILE = 10;
const START_HEIGHT = 35;
const END_HEIGHT = 40;
const IMPACT_HEIGHT = 100;

function impactCycles(from, to) {
  return BASE_CYCLES + CYCLES_PER_TILE * Math.max(Math.abs(from.getX() - to.getX()), Math.abs(from.getY() - to.getY()));
}

function impactTicks(cycles) {
  return Math.ceil(cycles / 30);
}

/** The cast's animation, projectile, impact and sounds; returns the client cycle the grab lands on. */
function castVisuals(core, player, target) {
  const { Animation, Graphic, GraphicHeight, Projectile } = core;
  const landing = impactCycles(player.getLocation(), target);
  player.performAnimation?.(new Animation(CAST_ANIMATION));
  player.performGraphic?.(new Graphic(GRAPHIC.cast, 0, GraphicHeight.HIGH));
  if (Projectile) {
    new Projectile(
      player.getLocation().clone(),
      target.clone(),
      null,
      GRAPHIC.travel,
      START_CYCLES,
      landing,
      START_HEIGHT / 4, // the constructor takes sent heights / 4
      END_HEIGHT / 4,
      player.getPrivateArea?.()
    ).sendProjectile();
  }
  player.getPacketSender().sendGlobalGraphic?.(Graphic.delayed(GRAPHIC.impact, landing, IMPACT_HEIGHT), target);
  player.getPacketSender().sendSound?.(SOUND.cast);
  core.Sounds?.playAreaSound?.({
    soundId: SOUND.hit,
    x: target.getX(),
    y: target.getY(),
    level: target.getZ(),
    loops: 1,
    delay: HIT_SOUND_DELAY,
    radius: HIT_SOUND_RADIUS,
  });
  return landing;
}

module.exports = { SPELL_ID, impactCycles, impactTicks, castVisuals };
