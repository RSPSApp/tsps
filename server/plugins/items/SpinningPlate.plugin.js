"use strict";

// Spinning plate (Wiki: Spinning plate; rev 243 rsprox recordings of Spin, #783): Spin plays
// start_spinning_plate at once and again every 2 ticks (11 plays, no message), then
// stop_spinning_plate 22 ticks after the click and emote_cheer 3 ticks after that. Moving, any other
// animation (wielding, an emote) or losing the plate ends it where it is, with no stop or cheer.
// The cache's drop sequences (1906-1907) were not seen in those recordings.
const SPIN_TICKS = 2;
const SPINS = 11;
const CHEER_TICKS = 3;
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
  const seqs = core.CacheDefinitions;
  const spinning = seqs.getSeqId("start_spinning_plate");
  const stopping = seqs.getSeqId("stop_spinning_plate");
  const cheer = seqs.getSeqId("emote_cheer");
  const origin = player.getLocation().clone();
  const session = { generation: -1, plays: 0 };
  const play = (id) => { player.performAnimation(new core.Animation(id)); session.generation = player.getAnimationGeneration(); };
  const intact = () => player.isRegistered() && player.getHitpoints() > 0 && !player.busy()
    && player.getAnimationGeneration() === session.generation && player.getLocation().equals(origin)
    && player.getInventory().contains(core.ItemIdentifiers.SPINNING_PLATE);
  session.task = new (class extends core.Task {
    constructor() { super(SPIN_TICKS, player.getIndex(), false); }
    execute() {
      if (sessions.get(player) !== session) return this.stop();
      if (!intact()) return stop(player);
      if (session.plays < SPINS) {
        ++session.plays;
        play(spinning);
        return;
      }
      play(stopping);
      // The session stays until the cheer, so an item action in between still cancels it.
      this.stop();
      session.task = new core.CountdownTask(player, CHEER_TICKS, () => {
        if (sessions.get(player) !== session) return;
        sessions.delete(player);
        if (intact()) play(cheer);
      });
      core.TaskManager.submit(session.task);
    }
  })();
  sessions.set(player, session);
  session.plays = 1;
  play(spinning);
  core.TaskManager.submit(session.task);
  return true;
}

module.exports = {
  name: "SpinningPlate",
  description: "Spin on the spinning plate: 11 plays 2 ticks apart, then it stops and the player cheers.",
  _test: { spin, sessions },
  register(api) {
    core = api.core;
    api.onItemAction("Spinning plate", { Spin: spin });
    // An item action (a wield, eating) or an emote replaces it; the Spin click's own clear comes before the session.
    api.onCustomEvent("player:interaction-cleared", ({ player }) => stop(player));
    api.onCustomEvent("player:emote", ({ player }) => stop(player));
    api.onPlayerLogout(({ player }) => stop(player));
  },
};
