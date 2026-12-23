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
/** NPC id -> his Talk-to and Trade variants. */
let ogres;

let api;

function play({ player, npc, npcId }, page, variant, select) {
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

function leonAmmo(event) {
  return play(event, "Leon", "standard-dialogue", ammoChoice);
}

function stealFromDoug(event) {
  return play(event, "Doug Deeping", "standard-dialogue-after-the-dig-site-attempting-to-steal-from-him");
}

function tradeWithOgre(event) {
  const ogre = ogres.get(event.npcId);
  return ogre ? play(event, OGRE_PAGE, ogre.trade) : false;
}

function ogreTalk({ npcId }) {
  return ogres.get(npcId)?.talk ?? null;
}

module.exports = {
  name: "QuickTalk",
  description: "Lets right-click options such as Leon's Ammo and Doug Deeping's Steal-from start that part of the character's own talk.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    const { OGRE_TRADER_2, OGRE_TRADER_3 } = api.core.NpcIdentifiers;
    ogres = new Map([
      [OGRE_TRADER_2, { talk: "talk-or-trade-food-stall", trade: "talk-or-trade-food-stall" }],
      [OGRE_TRADER_3, { talk: "talk-empty-stall", trade: "trade-empty-stall" }],
    ]);
    api.onNpcInteraction("Leon", { Ammo: leonAmmo });
    api.onNpcInteraction("Doug Deeping", { "Steal-from": stealFromDoug });
    api.onNpcInteraction("Ogre trader", { Trade: tradeWithOgre });
    api.onNpcDialogueVariant(ogreTalk);
  },
};
