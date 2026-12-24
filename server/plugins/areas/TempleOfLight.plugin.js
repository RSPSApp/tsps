/**
 * The Temple of Light's entrance at the end of the Mourner Tunnels. The map has an invisible wall (inviswall, loc 38848) on
 * the inner edge of 1917,4638-4640, where the white beam shines between the two light doors; nobody clicks it. Whoever
 * steps into the beam is walked through on the next tick: 1917 to 1915, two tiles in one tick for a walking player too,
 * with the beam's sound as they arrive (rsprox 243/960001 ticks 656-657 and 1053-1054).
 * No recording walks out (both leave by teleport): the way out is the same, mirrored.
 */
const BEAM = { x: 1917, minY: 4638, maxY: 4640, z: 0 };
const INSIDE_X = BEAM.x - 1;
const BEAM_SOUND = 1306; // white_light_beam
const IGNORE_CLIPPING_FLAG = "movement:ignore-clipping";

function register(api) {
  const { core } = api;
  /** Players on their way through, and which way. */
  const crossings = new WeakMap();

  function stepIntoBeam({ player, previous, location }) {
    if (location.getZ() !== BEAM.z || location.getY() < BEAM.minY || location.getY() > BEAM.maxY || crossings.has(player)) return;
    const x = location.getX();
    if (x === BEAM.x && previous.getX() > BEAM.x) cross(player, location, -1);
    else if (x === INSIDE_X && previous.getX() < INSIDE_X) cross(player, location, 1);
  }

  function cross(player, from, towards) {
    const crossing = { towards };
    crossings.set(player, crossing);
    player.getMovementQueue().reset();
    player.getPacketSender().sendSoundEffect(BEAM_SOUND, 1, 0);
    let walked = false;
    core.TaskManager.submit(new (class extends core.Task {
      constructor() { super(1, player, false); }
      execute() {
        if (walked || !player.getLocation().equals(from) || player.isDyingReturn()) { this.stop(); return; }
        walked = true;
        player.setFlag(IGNORE_CLIPPING_FLAG, true);
        const movement = player.getMovementQueue();
        movement.reset();
        movement.setScriptedRun(true);
        movement.addSteps(from.transform(towards, 0));
        movement.addSteps(from.transform(towards * 2, 0));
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
