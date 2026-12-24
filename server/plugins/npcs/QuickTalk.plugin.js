/**
 * Right-click options that play one part of the character's own transcript, for characters no other plugin owns. The
 * talk already had these words (or this trade); only the option was dead: "Nothing interesting happens."
 *   - Leon's "Ammo" (Aleck's Hunter Emporium) opens the kebbit bolt choice his talk reaches; DialogueHandouts trades.
 *   - Doug Deeping's "Steal-from" (Digsite): recorded words and heads, public rsprox recording 3229 tick 855.
 *   - The two ogre traders of Gu'Tanoth (Transcript:Ogre trader): one guards a food stall, the other an empty one,
 *     and each has his own words. "Trade" is all talk; they sell nothing.
 */
const LEON_MENU = "Tell me about the ammo for your crossbow.";
const LEON_ORDER = "Okay, can you make ammo for me?";
/** "(Leon's make-x interface opens)": what he makes is the menu after it. */
const LEON_MAKE_X = "16EsdZ";

const OGRE_PAGE = "Ogre trader";

/** One trader's Talk-to and Trade variants; null for any other NPC. */
function ogreVariants({ OGRE_TRADER_2, OGRE_TRADER_3 }, npcId) {
  if (npcId === OGRE_TRADER_2) return { talk: "talk-or-trade-food-stall", trade: "talk-or-trade-food-stall" };
  return npcId === OGRE_TRADER_3 ? { talk: "talk-empty-stall", trade: "trade-empty-stall" } : null;
}

function play(api, { player, npc, npcId }, page, variant, select) {
  const request = { player, npc, npcId, variant: { page, variant }, exact: true, select };
  api.emitCustomEvent("npc-dialogue:start", request);
  return request.handled === true;
}

function optionSteps(steps, text) {
  return steps?.find((step) => step.type === "choice")?.options.find((option) => option.text === text)?.steps;
}

function ammoChoice(steps) {
  const order = optionSteps(optionSteps(steps, LEON_MENU), LEON_ORDER) ?? [];
  return order.slice(order.findIndex((step) => step.id === LEON_MAKE_X) + 1);
}

function leonAmmo(api, event) {
  return play(api, event, "Leon", "standard-dialogue", ammoChoice);
}

function stealFromDoug(api, event) {
  return play(api, event, "Doug Deeping", "standard-dialogue-after-the-dig-site-attempting-to-steal-from-him");
}

function tradeWithOgre(api, event) {
  const ogre = ogreVariants(api.core.NpcIdentifiers, event.npcId);
  return ogre ? play(api, event, OGRE_PAGE, ogre.trade) : false;
}

function ogreTalk(api, { npcId }) {
  return ogreVariants(api.core.NpcIdentifiers, npcId)?.talk ?? null;
}

module.exports = {
  name: "QuickTalk",
  description: "Lets right-click options such as Leon's Ammo and Doug Deeping's Steal-from start that part of the character's own talk.",
  members: true,
  register(api) {
    api.onNpcInteraction("Leon", { Ammo: leonAmmo.bind(null, api) });
    api.onNpcInteraction("Doug Deeping", { "Steal-from": stealFromDoug.bind(null, api) });
    api.onNpcInteraction("Ogre trader", { Trade: tradeWithOgre.bind(null, api) });
    api.onNpcDialogueVariant(ogreTalk.bind(null, api));
  },
};
