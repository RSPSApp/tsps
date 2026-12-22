// Deep sea trawling (docs/deep-sea-trawling.md): shoals of fish swim fixed routes at sea, and a boat near
// one catches from it.
const common = require("./trawling/Common.Trawling");
const trawlCrew = require("./crew/Trawl.Crew");
const access = require("./trawling/Access.Trawling");
const operate = require("./trawling/Operate.Trawling");
const shoals = require("./trawling/Shoals.Trawling");
const storage = require("./trawling/Storage.Trawling");

let ticking = false;

function tick() {
  shoals.tick();
  operate.tick();
  trawlCrew.tick();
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
    access.attach(api);
    operate.attach(api);
    storage.attach(api);
    startTicking(api);
  },
};
