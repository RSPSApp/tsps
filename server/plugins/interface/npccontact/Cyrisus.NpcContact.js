/**
 * Cyrisus by NPC Contact when no quest answers for him (Dream Mentor's armour errand, While Guthix Sleeps' recruitment): his
 * transcript's four talks, "cycled through in the following order", from the end of Dream Mentor.
 */
const TALK = { page: "Cyrisus", variant: "via-the-astral-contact-spell" };
/** How many of the talks they have had; which comes next. */
const TALKS_ATTRIBUTE = "npc-contact:cyrisus-talks";
const DREAM_MENTOR_DONE = 28; // dream_prog, as the list unlocks Random (cs2 9733)

function talk(api, player, npcId) {
  const { CacheDefinitions } = api.core;
  if (player.getPacketSender().getVarbit(CacheDefinitions.getVarbitId("dream_prog")) < DREAM_MENTOR_DONE) return false;
  const had = player.getAttribute(TALKS_ATTRIBUTE) ?? 0;
  const request = {
    player, npc: null, npcId, variant: TALK, exact: true, whileTalking: true, handled: false,
    select(steps) {
      const { options } = steps.find((step) => step.type === "choice");
      return options[had % options.length].steps;
    },
  };
  api.emitCustomEvent("npc-dialogue:start", request);
  if (request.handled) player.setAttribute(TALKS_ATTRIBUTE, had + 1);
  return request.handled === true;
}

function attach(pluginApi) {
  pluginApi.persistAttribute(TALKS_ATTRIBUTE, 0);
}

module.exports = { attach, talk, TALKS_ATTRIBUTE };
