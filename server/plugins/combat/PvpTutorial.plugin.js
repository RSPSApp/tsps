/**
 * The PvP tutorial's active-tutorial varp, `pvptut_active_tutorial`: -1 while no tutorial runs. The
 * client's spell-requirement script (cache script 19, through script 234) counts the tutorial's
 * own runes instead of the player's while it isn't -1 and the player stands in an instance
 * (x >= 6400), which includes every boat deck. Varps start at 0 on login, so it is set to -1 then.
 * Pete Kayer's Challenges (minigames/petekayer/Session.PeteKayer.js) set it to their row while one runs.
 */
const ACTIVE_TUTORIAL_VARP = "pvptut_active_tutorial";
const NO_TUTORIAL = -1;

let core;

function noActiveTutorial({ player }) {
  const varp = core.CacheDefinitions.getVarpId(ACTIVE_TUTORIAL_VARP);
  if (varp !== null) player.getPacketSender().sendConfig(varp, NO_TUTORIAL);
}

module.exports = {
  name: "PvpTutorial",
  description: "Tells the client at login that no PvP tutorial is running, so spells count the player's own runes in instances and on boats.",
  register(api) {
    core = api.core;
    api.onPlayerLogin(noActiveTutorial);
  },
  _test: { noActiveTutorial },
};
