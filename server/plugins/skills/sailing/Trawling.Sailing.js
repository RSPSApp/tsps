// Deep sea trawling (docs/deep-sea-trawling.md): shoals of fish swim fixed routes at sea, and a boat near
// one catches from it.
const common = require("./trawling/Common.Trawling");
const shoals = require("./trawling/Shoals.Trawling");

let ticking = false;

function tick() {
  shoals.tick();
}

/** Hooked once however often the unit registers (tests register again). */
function startTicking(api) {
  if (ticking) return;
  ticking = true;
  api.core.BoatManager.onAfterTick(tick);
}

module.exports = {
  tick,
  register(api) {
    common.init(api);
    api.onServerStartup(shoals.spawnAll);
    startTicking(api);
  },
};
