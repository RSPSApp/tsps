// The Mountain Guide between Quetzacalli Gorge and Nemus Retreat (Wiki "Mountain Guide (Auburn
// Valley)" and its transcript; free). No recording covers it; the landing tiles are the agent
// transport data's (Wiki). One NPC id stands at both ends, so the side is where he stands.
const { talkMaySetOff } = require("../world/LastClick");

const GUIDE_ID = 14529;
const PAGE = "Mountain Guide (Auburn Valley)";
const NEMUS = { x: 1361, y: 3309, name: "Nemus Retreat in the Auburn Valley" };
const GORGE = { x: 1486, y: 3232, name: "Quetzacalli Gorge" };

let core;
const atNemus = (npc) => npc.getLocation().getX() < (NEMUS.x + GORGE.x) / 2;
const travel = (player, to) => player.moveTo(new core.Location(to.x, to.y, 0));

function follow({ player, npc, npcId }) {
  if (npcId !== GUIDE_ID) return false;
  const to = atNemus(npc) ? GORGE : NEMUS;
  player.sendMessage(`You carefully follow the mountain guide to ${to.name}.`);
  travel(player, to);
  return true;
}

function guideVariant({ npc, npcId }) {
  if (npcId !== GUIDE_ID || !npc) return null;
  return { page: PAGE, variant: `standard-dialogue-${atNemus(npc) ? "nemus-retreat" : "quetzacalli-gorge"}` };
}

/** The transcript's "Player is transported to ..." step, with the line its message step prints just before. */
function followFromDialogue(event) {
  if (event.npcId !== GUIDE_ID || (event.kind !== "message" && event.action !== "teleport")) return;
  if (!talkMaySetOff(event) || event.kind === "message") return;
  event.handled = true;
  travel(event.player, String(event.text).includes("Nemus") ? NEMUS : GORGE);
}

module.exports = {
  name: "AuburnValleyGuide",
  description: "The Mountain Guide's free walk between Quetzacalli Gorge and Nemus Retreat.",
  members: true,
  register(api) {
    core = api.core;
    api.onNpcInteraction("Mountain Guide", { Follow: follow });
    api.onNpcDialogueVariant(guideVariant);
    api.onCustomEvent("npc-dialogue:action", followFromDialogue);
  },
};
