/**
 * The Bandit Camp bandits (691) south of the desert: hostile guards before Desert Treasure I
 * ("Get out of this village. You are not welcome here."), grateful after it ("So you're the
 * one who freed Azzanadra from his prison? Thank you!"). Wiki transcript variants on the
 * "Bandit (Bandit Camp)" page. The Desert Treasure I plugin owns the camp's combat and
 * overhead shouts but has no talk selector, so generic selection played the before talk for
 * everyone, completers included.
 */
const BANDIT = 691;
const PAGE = "Bandit (Bandit Camp)";

let api;

function desertTreasureComplete(player) {
  const request = { player, key: "desert_treasure_i", complete: null };
  api.emitCustomEvent("quest:is-complete", request);
  return request.complete === true;
}

function selectVariant({ player, npcId }) {
  if (npcId !== BANDIT || !player) return null;
  return { page: PAGE, variant: desertTreasureComplete(player) ? "after-completing-desert-treasure-i" : "before-desert-treasure-i" };
}

module.exports = {
  name: "BanditCamp",
  description: "The Bandit Camp bandits: hostile before Desert Treasure I, grateful after it.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    api.onNpcDialogueVariant(selectVariant);
  },
};
