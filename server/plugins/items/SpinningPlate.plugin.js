"use strict";

// Spinning plate (Wiki: Spinning plate; rev 243 rsprox recording of Spin, #783): Spin plays
// start_spinning_plate at once and again every 2 ticks, with no message, until the player
// moves, does something else (any other animation replaces it) or loses the plate.
// The cache's stop and drop sequences (1904-1907) were not seen in that recording.
const SPIN_TICKS = 2;
let core;
const sessions = new Map();

function stop(player) {
  const session = sessions.get(player);
  if (!session) return;
  sessions.delete(player);
  session.task.stop();
}

function spin({ player, itemId }) {
  if (itemId !== core.ItemIdentifiers.SPINNING_PLATE) return false;
  stop(player);
  const seq = core.CacheDefinitions.getSeqId("start_spinning_plate");
  const origin = player.getLocation().clone();
  const session = { animation: null };
  const play = () => { session.animation = new core.Animation(seq); player.performAnimation(session.animation); };
  session.task = new (class extends core.Task {
    constructor() { super(SPIN_TICKS, player.getIndex(), false); }
    execute() {
      if (sessions.get(player) !== session) return this.stop();
      if (!player.isRegistered() || player.getHitpoints() <= 0 || player.busy()
        || player.getAnimation() !== session.animation
        || !player.getLocation().equals(origin)
        || !player.getInventory().contains(core.ItemIdentifiers.SPINNING_PLATE)) {
        stop(player);
        return;
      }
      play();
    }
  })();
  sessions.set(player, session);
  play();
  core.TaskManager.submit(session.task);
  return true;
}

module.exports = {
  name: "SpinningPlate",
  description: "Spin on the spinning plate: its sequence replays every 2 ticks until the player moves or acts.",
  members: true,
  _test: { spin, sessions },
  register(api) {
    core = api.core;
    api.onItemAction("Spinning plate", { Spin: spin });
    api.onPlayerLogout(({ player }) => stop(player));
  },
};
