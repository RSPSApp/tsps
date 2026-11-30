/** Shared by the Grid Master units: its data file, and who is playing it. */
const DATA = require("./data/gridmaster.json");

const PROFILE = "gridmaster";

let api = null;
let enabled = false;

/** Reads the world's config; on a Grid Master world claims its profile. Returns whether it is one. */
function init(pluginApi) {
  api = pluginApi;
  enabled = api.getPluginConfig("GridMaster:enabled", false) === true;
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

module.exports = {
  DATA, PROFILE, init, isPlaying, message,
  get api() { return api; },
  get core() { return api.core; },
};
