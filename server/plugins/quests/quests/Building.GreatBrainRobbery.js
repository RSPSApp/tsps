/**
 * The Great Brain Robbery: the building work, a nail a tick (RSProx 20261225T122747-4522a0d, revision 243: the stairs at
 * ticks 1256-1266, the crate at 2228-2248, its false bottom at 2251-2259).
 *
 * The first swing uses no nail. Each tick after it uses one, with the spam line, and the last nail finishes the work: the
 * wood goes and the work's own message comes on that tick, without another swing. The hammer is heard every other tick.
 *
 * Ours: moving, dying or a teleport stops the work, and the nails used so far are gone. The Wiki says nails may bend; none
 * of the recording's 38 did and the Wiki gives no odds, so none do here.
 */
const BUILD_ANIMATION = 3676; // human_poh_build
const BUILD_SOUND = 938; // poh_build_wood

module.exports = function createBuilding(api, { takeNail }) {
  const { Animation, ChatType, Task, TaskManager } = api.core;
  const building = new WeakMap();

  class BuildTask extends Task {
    constructor(player, { nails, ready, finish }) {
      super(1, player, true);
      this.player = player;
      this.nails = nails;
      this.ready = ready;
      this.finish = finish;
      this.used = -1;
      this.at = player.getLocation().clone();
      this.serial = player.getTeleportSerial();
    }

    /** Whether the player still stands at the work with what it takes. */
    working() {
      const { player } = this;
      return player.isRegistered() && player.getHitpoints() > 0 && player.getTeleportSerial() === this.serial
        && player.getLocation().equals(this.at) && this.ready(this.nails - Math.max(0, this.used));
    }

    execute() {
      if (!this.working()) {
        this.stop();
        return;
      }
      const { player } = this;
      this.used++;
      if (this.used > 0) {
        takeNail(player);
        player.getPacketSender().sendTypedMessage(ChatType.SPAM, "You use a nail.");
      }
      if (this.used >= this.nails) {
        this.stop();
        this.finish();
        return;
      }
      player.performAnimation(new Animation(BUILD_ANIMATION));
      if (this.used % 2 === 0) player.getPacketSender().sendSoundEffect(BUILD_SOUND, 1, 0);
    }

    stop() {
      if (building.get(this.player) === this) building.delete(this.player);
      super.stop();
    }
  }

  /**
   * Starts the work. `ready(nailsLeft)` says whether the player has what the rest of it takes, and `missing()` tells one who
   * has not; `finish()` runs with the last nail and takes the wood. A second click while it goes on changes nothing.
   */
  return function build(player, work) {
    if (building.has(player)) return;
    if (!work.ready(work.nails)) {
      work.missing();
      return;
    }
    const task = new BuildTask(player, work);
    building.set(player, task);
    TaskManager.submit(task);
  };
};
