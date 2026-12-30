/**
 * Ulizius (947) at the Morytania gate, Port Khazard: before Nature Spirit he will not let
 * anyone through ("strict instructions"), after completing it he waves the player through
 * ("Yes of course my friend..."). Wiki transcript variants on the Ulizius page:
 * before-starting-nature-spirit /
 * after-completing-nature-spirit. NatureSpirit.Quest.js owns the gate cry-out but has no
 * talk selector for him, so generic selection played the before talk for everyone.
 */
const ULIZIUS = 947;
const PAGE = "Ulizius";

let api;

function natureSpiritComplete(player) {
  const request = { player, key: "nature_spirit", complete: null };
  api.emitCustomEvent("quest:is-complete", request);
  return request.complete === true;
}

function selectVariant({ player, npcId }) {
  if (npcId !== ULIZIUS || !player) return null;
  return { page: PAGE, variant: natureSpiritComplete(player) ? "after-completing-nature-spirit" : "before-starting-nature-spirit" };
}

module.exports = {
  name: "Ulizius",
  description: "Ulizius at the Morytania gate: refuses passage before Nature Spirit, waves the player through after it.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    api.onNpcDialogueVariant(selectVariant);
  },
};
