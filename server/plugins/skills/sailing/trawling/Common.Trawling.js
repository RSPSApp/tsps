// What the deep sea trawling units share: the plugin api and core, the shoals' species and how a tick
// runs what everybody has under way (docs/deep-sea-trawling.md).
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

/**
 * A tick of everybody's `sessions`, through `work(key, session)`. One that throws is logged, let go of through
 * `end(key)` and dropped, so that the others and the rest of the world's tick go on. Fish caught until then
 * stay in the nets, which keep them apart from who works them (Storage.Trawling.js).
 */
function eachSession(name, sessions, work, end) {
  for (const [key, session] of [...sessions]) {
    try {
      work(key, session);
    } catch (error) {
      console.error(`[trawling] ${name} failed and is dropped`, error);
      try {
        end?.(key);
      } catch (again) {
        console.error(`[trawling] ${name} could not be let go of`, again);
      }
      sessions.delete(key);
    }
  }
}

module.exports = {
  DEPTH, species, mixed, init, core, clock, eachSession,
  api: () => api,
};
