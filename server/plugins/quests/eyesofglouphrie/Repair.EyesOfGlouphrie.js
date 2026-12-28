/**
 * Repairing Oaknock's machine, as four public rsprox.com recordings time it (docs/quests/eyes-of-glouphrie-repair.md):
 * dcbee996 ticks 1636-1648, 458c9b60 2111-2123, 7b489d53 13199-13211 and 0854cee5 2059-2071, tick for tick the same.
 * The player is held throughout: they hammer east of the machine, before it and to its west, and the wood and glue
 * go with the last tick, so a repair that is cut short costs nothing.
 */
const BUILD_ANIMATION = 3676; // human_poh_build
const BUILD_SOUND = 938; // poh_build_wood
const BEFORE_MACHINE = [2390, 9825], EAST_OF_IT = [2391, 9825];
const SWINGS = new Set([1, 5, 9]);
const WALKS_BACK = 4, FIXED = 9, DONE = 12;
/** [tick, the tile faced]. */
const FACES = new Map([[0, [2391, 9826]], [5, [2390, 9826]], [8, [2389, 9825]]]);

/** `finish(player)` runs on the last tick; `begins` and `fixed` are the transcript's two messages. */
function createRepair(core, { begins, fixed, finish }) {
  const { Animation, Location, Task, TaskManager } = core;
  const repairing = new WeakSet();

  function stepTowards(player, [x, y]) {
    const here = player.getLocation();
    const dx = Math.sign(x - here.getX()), dy = Math.sign(y - here.getY());
    if (dx || dy) player.getMovementQueue().stepWhileHeld(dx, dy);
  }

  function play(player, tick) {
    if (tick === 0) player.sendMessage(begins);
    if (FACES.has(tick)) player.setPositionToFace(new Location(...FACES.get(tick), player.getLocation().getZ()));
    if (tick >= 1 && tick < WALKS_BACK) stepTowards(player, EAST_OF_IT);
    else if (tick >= WALKS_BACK && tick < DONE) stepTowards(player, BEFORE_MACHINE);
    if (SWINGS.has(tick)) {
      player.performAnimation(new Animation(BUILD_ANIMATION));
      player.getPacketSender().sendSound(BUILD_SOUND, 1, 0);
    }
    if (tick === FIXED) player.sendMessage(fixed);
  }

  /** Whatever moves, kills or logs the player out ends it; its task is keyed by no one, so nothing else can. */
  function start(player) {
    if (repairing.has(player)) return;
    repairing.add(player);
    const movement = player.getMovementQueue().reset().setBlockMovement(true);
    const generation = movement.getBlockMovementGeneration();
    let tick = 0;
    let last = player.getLocation().clone();
    play(player, tick++);
    TaskManager.submit(new (class extends Task {
      execute() {
        const at = player.getLocation();
        const here = player.isRegistered() && !player.isDyingReturn() && player.getHitpoints() > 0
          && at.getZ() === last.getZ() && at.getDistance(last) <= 1;
        if (here && tick < DONE) {
          play(player, tick++);
          last = at.clone();
          return;
        }
        this.stop();
        repairing.delete(player);
        movement.clearHeldStep();
        if (movement.getBlockMovementGeneration() === generation) movement.setBlockMovement(false);
        if (here) finish(player);
      }
    })(1));
  }

  return { start };
}

module.exports = { createRepair };
