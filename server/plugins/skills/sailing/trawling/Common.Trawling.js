// What the deep sea trawling units share: the plugin api and core, the shoals' species and the
// colours and channels of the lines (docs/deep-sea-trawling.md).
const { species, mixed } = require("../data/shoals.json");

/** A net's and a shoal's depths, as the side panel's varbits number them: 0 is a raised net. */
const DEPTH = Object.freeze({ raised: 0, shallow: 1, moderate: 2, deep: 3 });

let api;

function init(pluginApi) {
  api = pluginApi;
}

function core() {
  return api.core;
}

/** The server's tick count: live's map clock, which the shoals keep time by. */
function clock() {
  return core().World.getProcessCycle();
}

module.exports = {
  DEPTH, species, mixed, init, core, clock,
  api: () => api,
};
