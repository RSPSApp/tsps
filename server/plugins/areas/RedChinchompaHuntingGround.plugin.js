/**
 * The red chinchompa hunting ground, the cave the Hunting expert guards in the Feldip Hills
 * (https://oldschool.runescape.wiki/w/Red_chinchompa_hunting_ground): going in needs the hard
 * Western Provinces Diary completed (not its reward claimed), and the expert turns everyone else
 * away with the line of the Wiki transcript. Leaving is never stopped.
 *
 * No recording goes through the cave: the player is placed on the tile in front of the other
 * cave object, without an animation (ours).
 */
const HUNTING_EXPERT = 5529;
const ENTRANCE = 19039;
const EXIT = 19037;
const INSIDE = [2532, 9293, 0];
const OUTSIDE = [2527, 2893, 0];
const REFUSAL_VARIANT = "standard-dialogue-attempting-to-enter-the-red-chinchompa-hunting-ground-without-having-the-requirements";

let api;

function mayEnter(player) {
  const request = { player, diary: "western", tier: "hard", complete: false };
  api.emitCustomEvent("diary:is-complete", request);
  return request.complete === true;
}

function enter({ player, objectId }) {
  if (objectId !== ENTRANCE) return false;
  if (mayEnter(player)) player.moveTo(new api.core.Location(...INSIDE));
  else api.emitCustomEvent("npc-dialogue:start", { player, npcId: HUNTING_EXPERT, variant: REFUSAL_VARIANT, handled: false });
  return true;
}

function leave({ player, objectId }) {
  if (objectId !== EXIT) return false;
  player.moveTo(new api.core.Location(...OUTSIDE));
  return true;
}

/** "Can I use the cave?": the expert's two answers. */
function answerCondition({ npcId, player, text }) {
  if (npcId !== HUNTING_EXPERT) return null;
  const value = String(text).toLowerCase();
  if (!value.includes("completed the hard tier of the western provinces")) return null;
  return value.includes("has not completed") ? !mayEnter(player) : mayEnter(player);
}

module.exports = {
  name: "RedChinchompaHuntingGround",
  description: "The red chinchompa hunting ground in the Feldip Hills: its cave takes players who have completed the hard Western Provinces Diary in and out.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    api.onObjectInteraction("Cave", { Enter: enter, Exit: leave });
    api.onNpcDialogueCondition(answerCondition);
  },
};
