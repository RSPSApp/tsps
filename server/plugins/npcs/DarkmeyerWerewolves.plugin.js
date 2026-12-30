/**
 * Darkmeyer's werewolves (Wiki: Werewolf (Darkmeyer), Transcript:Werewolf (Darkmeyer)):
 * 9743 in the middle tier east of the meat shop, 9744 in the Crypt, and the guard at Lord
 * Myrmel's home (cache multinpc 9745). His form follows varbit
 * garlic_cocktail_shop_unlocked (15478): 0 shows 15713 (Talk-to only, guarding the tithes),
 * set shows 15714 (Talk-to + Trade, selling garlic cocktails from Garlic Cocktail Supply
 * once The Blood Moon Rises is complete). Before this unit, generic selection played the
 * meat-shop talk for all three and the varbit was never set, so the shop never opened.
 * After BMR his first talk is the long garlic-cocktail introduction; later talks are the
 * short "Want to buy a garlic cocktail?" menu (its Yes step opens the shop).
 */
const MEAT_SHOP = 9743;
const CRYPT = 9744;
/** The Myrmel-home guard: the multinpc parent and both resolved forms (15713 before, 15714 after BMR). */
const MYRMEL_GUARD = new Set([9745, 15713, 15714]);
const PAGE = "Werewolf (Darkmeyer)";
const MET_ATTRIBUTE = "darkmeyer-werewolf:met-after-bmr";
const SHOP_VARBIT = "garlic_cocktail_shop_unlocked";
const BLOOD_MOON_RISES = "the_blood_moon_rises";

let api;

const core = () => api.core;

function questComplete(player, key) {
  const request = { player, key, complete: null };
  api.emitCustomEvent("quest:is-complete", request);
  return request.complete === true;
}

function syncShopVarbit(player) {
  if (!player || !questComplete(player, BLOOD_MOON_RISES)) return;
  const varbit = core().CacheDefinitions.getVarbitId(SHOP_VARBIT);
  if (varbit != null) player.getPacketSender().sendVarbit(varbit, 1);
}

function selectVariant({ player, npcId }) {
  if (!player) return null;
  if (npcId === MEAT_SHOP) return { page: PAGE, variant: "standard-dialogue-east-of-the-darkmeyer-meat-shop" };
  if (npcId === CRYPT) return { page: PAGE, variant: "standard-dialogue-the-crypt" };
  if (!MYRMEL_GUARD.has(npcId)) return null;
  if (!questComplete(player, BLOOD_MOON_RISES)) {
    return { page: PAGE, variant: "standard-dialogue-lord-myrmel-s-home-before-the-blood-moon-rises" };
  }
  syncShopVarbit(player);
  if (player.getAttribute(MET_ATTRIBUTE) === true) {
    return { page: PAGE, variant: "standard-dialogue-lord-myrmel-s-home-after-the-blood-moon-rises-subsequent-dialogue" };
  }
  player.setAttribute(MET_ATTRIBUTE, true);
  return { page: PAGE, variant: "standard-dialogue-lord-myrmel-s-home-after-the-blood-moon-rises-initial-dialogue" };
}

function onQuestCompleted({ player, key }) {
  if (key === BLOOD_MOON_RISES) syncShopVarbit(player);
}

function onLogin({ player }) {
  syncShopVarbit(player);
}

module.exports = {
  name: "DarkmeyerWerewolves",
  description: "Darkmeyer's werewolves: the meat-shop and Crypt talks, and Lord Myrmel's guard who sells garlic cocktails after The Blood Moon Rises.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    api.persistAttribute(MET_ATTRIBUTE, false);
    api.onNpcDialogueVariant(selectVariant);
    api.onCustomEvent("quest:completed", onQuestCompleted);
    api.onPlayerLogin(onLogin);
  },
};
