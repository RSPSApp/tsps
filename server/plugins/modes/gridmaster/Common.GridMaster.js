/** Shared by the Grid Master units: its data file, and who is playing it. */
const DATA = require("./data/gridmaster.json");

const PROFILE = "gridmaster";

let api = null;
let enabled = false;

/** Reads the world's config; on a Grid Master world claims its profile. Returns whether it is one. */
function init(pluginApi) {
  api = pluginApi;
  enabled = api.getPluginConfig(DATA.config, false) === true;
  if (enabled) api.setWorldProfile(PROFILE);
  return enabled;
}

/** A character of this mode: never a main one, whatever attributes it carries. */
function isPlaying(player) {
  return enabled && player?.getProfile?.() === PROFILE;
}

function message(key, values = {}) {
  return DATA.messages[key].replace(/\{(\w+)\}/g, (match, name) => values[name] ?? match);
}

/** Live's unlock beat (a claim, a bound scroll): four sounds, and `then` five ticks later. */
function unlock(player, then) {
  const sender = player.getPacketSender();
  for (const [sound, delay] of DATA.claimSounds) sender.sendSoundEffect(sound, 1, delay, 0);
  const { Task, TaskManager } = module.exports.core;
  // Not keyed to the player: a click must not cancel it.
  TaskManager.submit(new (class extends Task {
    execute() {
      this.stop();
      if (player.isRegistered?.() !== false) then();
    }
  })(DATA.claimTicks));
}

module.exports = {
  DATA, PROFILE, init, isPlaying, message, unlock,
  get api() { return api; },
  get core() { return api.core; },
};
