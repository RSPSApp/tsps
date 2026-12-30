/**
 * The Bandit Camp's bandits (690-695 at the camp spawns): hostile guards before Desert
 * Treasure I ("Get out of this village. You are not welcome here."), grateful after it
 * ("So you're the one who freed Azzanadra from his prison? Thank you!"). Wiki transcript
 * variants on the "Bandit (Bandit Camp)" page. The Desert Treasure I plugin owns the camp's
 * combat and overhead shouts but has no talk selector, so generic selection played the
 * before talk for everyone, completers included; and 695 also spawns east of the camp,
 * where the greeting is not this camp's. Scoped to the camp bounds BanditInsults uses.
 */
const CAMP_BANDITS = new Set([690, 691, 692, 693, 694, 695]);
/** The camp's bounds, as in BanditInsults.plugin.js: other "Bandit"s don't care. */
const CAMP = { minX: 3150, maxX: 3200, minY: 2955, maxY: 3000 };
const PAGE = "Bandit (Bandit Camp)";

let api;

function desertTreasureComplete(player) {
  const request = { player, key: "desert_treasure_i", complete: null };
  api.emitCustomEvent("quest:is-complete", request);
  return request.complete === true;
}

function inCamp(npc) {
  const at = npc?.getLocation?.();
  return at && at.getX() >= CAMP.minX && at.getX() <= CAMP.maxX && at.getY() >= CAMP.minY && at.getY() <= CAMP.maxY;
}

function selectVariant({ player, npc, npcId }) {
  if (!player || !CAMP_BANDITS.has(npcId) || !inCamp(npc)) return null;
  return { page: PAGE, variant: desertTreasureComplete(player) ? "after-completing-desert-treasure-i" : "before-desert-treasure-i" };
}

/**
 * Some camp shapes (692-694) resolve to the Big Heist Lodge bandits' page, whose variants
 * share slugs and lines but are not the camp's; a selector naming this page is then ignored.
 * Talk-to in the camp therefore starts this page's variant exactly, as explicit starts do.
 */
function talk(event) {
  const { player, npc, npcId } = event;
  if (!player || !CAMP_BANDITS.has(npcId) || !inCamp(npc)) return false;
  event.handled = true;
  const request = {
    player, npc, npcId,
    variant: { page: PAGE, variant: desertTreasureComplete(player) ? "after-completing-desert-treasure-i" : "before-desert-treasure-i" },
    exact: true, handled: false,
  };
  api.emitCustomEvent("npc-dialogue:start", request);
  return true;
}

module.exports = {
  name: "BanditCamp",
  description: "The Bandit Camp bandits: hostile before Desert Treasure I, grateful after it.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    api.onNpcDialogueVariant(selectVariant);
    api.onNpcInteraction("Bandit", { "Talk-to": talk });
  },
};
