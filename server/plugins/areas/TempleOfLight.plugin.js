/**
 * The Temple of Light's entrance at the end of the Mourner Tunnels. The map has an invisible wall (inviswall, loc 38848) on
 * the inner edge of 1917,4638-4640, where the white beam shines between the two light doors; nobody clicks it. Whoever
 * steps into the beam is walked through on the next tick: 1917 to 1915, two tiles in one tick for a walking player too,
 * with the beam's sound as they arrive (rsprox 243/960001 ticks 656-657 and 1053-1054).
 * No recording walks out (both leave by teleport): the way out is the same, mirrored.
 * After Mourning's End Part II only a player carrying the crystal trinket gets in; anyone else is "bounced back" (Wiki, Crystal
 * trinket). Ours: the bounce is one step back out, on the same tick the walk in would be.
 */
const BEAM = { x: 1917, minY: 4638, maxY: 4640, z: 0 };
const INSIDE_X = BEAM.x - 1;
const BEAM_SOUND = 1306; // white_light_beam
const IGNORE_CLIPPING_FLAG = "movement:ignore-clipping";
const QUEST = "Mourning's End Part II";
const REFUSED = "A strange force blocks your path.";

function register(api) {
  const { core } = api;
  /** Players on their way through. */
  const crossings = new WeakMap();

  function turnedAway(player) {
    if (player.getInventory().contains(core.ItemIdentifiers.CRYSTAL_TRINKET)) return false;
    const request = { player, name: QUEST, complete: false };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  function stepIntoBeam({ player, previous, location }) {
    if (location.getZ() !== BEAM.z || location.getY() < BEAM.minY || location.getY() > BEAM.maxY || crossings.has(player)) return;
    const x = location.getX();
    if (x === BEAM.x && previous.getX() > BEAM.x) {
      if (turnedAway(player)) {
        player.sendMessage(REFUSED);
        cross(player, location, 1, 1);
      } else cross(player, location, -1, 2);
    } else if (x === INSIDE_X && previous.getX() < INSIDE_X) cross(player, location, 1, 2);
  }

  function cross(player, from, towards, steps) {
    const crossing = {};
    crossings.set(player, crossing);
    player.getMovementQueue().reset();
    if (steps === 2) player.getPacketSender().sendSoundEffect(BEAM_SOUND, 1, 0);
    let walked = false;
    core.TaskManager.submit(new (class extends core.Task {
      constructor() { super(1, player, false); }
      execute() {
        if (walked || !player.getLocation().equals(from) || player.isDyingReturn()) { this.stop(); return; }
        walked = true;
        player.setFlag(IGNORE_CLIPPING_FLAG, true);
        const movement = player.getMovementQueue();
        movement.reset();
        player.setFollowing(null); // following someone re-paths every tick, and would drop these steps
        movement.setScriptedRun(true);
        for (let step = 1; step <= steps; step++) movement.addSteps(from.transform(towards * step, 0));
      }
      stop() {
        if (crossings.get(player) === crossing) {
          crossings.delete(player);
          player.removeFlag(IGNORE_CLIPPING_FLAG);
          player.getMovementQueue().setScriptedRun(false);
        }
        super.stop();
      }
    })());
  }

  api.onPlayerLocationChange(stepIntoBeam);
}

module.exports = {
  description: "The Temple of Light: the beam across its entrance walks players through.",
  members: true,
  register,
};
