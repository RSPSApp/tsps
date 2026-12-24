// The League Navigator between Quetzacalli Gorge and the Stranglewood, on Raging Echoes and Demonic
// Pacts worlds (Wiki "League Navigator" and its transcript; free): with the Stranglewood moved to
// Varlamore, he is the way to Vardorvis without Great Kourend. He stands at 1486, 3234 in the gorge
// (rsprox 237/01098, 01105 and 01140; Wiki pin) and 1198, 3450 in the forest (Wiki pin). None of the
// recordings on rsprox.net that has him (those three) rides with him, so the landing tiles are ones
// already known: the Mountain Guide's in the gorge and the rowboat's in the forest (rsprox 1703). One
// NPC id stands at both ends, so the side is where he stands.
const { talkMaySetOff } = require("../world/LastClick");

const NAVIGATOR_ID = 14145;
const PAGE = "League Navigator";
const LEAGUE_TYPE_CONFIG = "league:type";
const RAGING_ECHOES = 5;
const DEMONIC_PACTS = 6;
const GORGE = { stand: [1486, 3234], land: [1486, 3232], variant: "standard-dialogue-in-quetzacalli-gorge" };
const STRANGLEWOOD = { stand: [1198, 3450], land: [1194, 3452], variant: "standard-dialogue-in-the-stranglewood" };

let api;

const inGorge = (npc) => npc.getLocation().getX() > (GORGE.stand[0] + STRANGLEWOOD.stand[0]) / 2;
const moveTo = (player, end) => player.moveTo(new api.core.Location(end.land[0], end.land[1], 0));

function spawnNavigators() {
  const league = Number(api.getPluginConfig(LEAGUE_TYPE_CONFIG, 0));
  if (league !== RAGING_ECHOES && league !== DEMONIC_PACTS) return;
  for (const { stand: [x, y] } of [GORGE, STRANGLEWOOD]) {
    api.spawnNpc({ id: NAVIGATOR_ID, x, y, z: 0, wanderRadius: 0 });
  }
}

function travel({ player, npc, npcId }) {
  if (npcId !== NAVIGATOR_ID) return false;
  moveTo(player, inGorge(npc) ? STRANGLEWOOD : GORGE);
  return true;
}

function navigatorVariant({ npc, npcId }) {
  if (npcId !== NAVIGATOR_ID || !npc) return null;
  return { page: PAGE, variant: (inGorge(npc) ? GORGE : STRANGLEWOOD).variant };
}

/** The transcript's "Player is taken to ..." step. */
function travelFromDialogue(event) {
  if (event.npcId !== NAVIGATOR_ID || event.action !== "teleport" || !talkMaySetOff(event)) return;
  event.handled = true;
  moveTo(event.player, String(event.text).includes("Stranglewood") ? STRANGLEWOOD : GORGE);
}

module.exports = {
  name: "LeagueNavigator",
  description: "The League Navigator's free trip between Quetzacalli Gorge and the Stranglewood on Raging Echoes and Demonic Pacts worlds.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    api.onServerStartup(spawnNavigators);
    api.onNpcInteraction("League Navigator", { Travel: travel });
    api.onNpcDialogueVariant(navigatorVariant);
    api.onCustomEvent("npc-dialogue:action", travelFromDialogue);
  },
};
