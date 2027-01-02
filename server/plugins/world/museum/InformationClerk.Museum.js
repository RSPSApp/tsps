"use strict";

/**
 * The Information clerk teaches skills for Kudos, each reward once: 1,000 Mining XP from 51 Kudos, 2,500 Crafting and
 * Mining from 101, 4,000 Crafting, Hunter, Prayer, Slayer and Smithing from 151 (Wiki: Kudos, Information clerk). All
 * that are due come together (Transcript:Information clerk, "has not claimed any of the previous rewards"). She also
 * says how far along the player is with each exhibit.
 *
 * The XP comes with the message box (rsprox 235/00960 tick 1586); a level-up waits for the end of the talk by itself
 * (SkillLevelUp.plugin.js). After the thank-you her usual menu opens (tick 1594).
 */
const PAGE = "Information clerk";
const REWARDS_EVENT = "museum:clerk-has-rewards";
/** { claimed }: how many of REWARDS she gave. */
const ATTRIBUTE = "museum:clerk-rewards";

const REWARDS = [
  { kudos: 51, xp: 1000, skills: ["MINING"] },
  { kudos: 101, xp: 2500, skills: ["CRAFTING", "MINING"] },
  { kudos: 151, xp: 4000, skills: ["CRAFTING", "HUNTER", "PRAYER", "SLAYER", "SMITHING"] },
];
const TAUGHT_MESSAGES = new Set(["Z7ckUE", "G2Tz9F", "XwSesD", "bsKwx0"]);

/** `museum`: { kudosOf, digSiteDone, findsDisplayed, finds, reports, allReports, casesDone, cases }, counts by player. */
module.exports = function attach(api, museum) {
  const { core } = api;

  const stateOf = (player) => ({ claimed: 0, ...player.getAttribute(ATTRIBUTE) });
  const earned = (player) => REWARDS.filter(({ kudos }) => museum.kudosOf(player) >= kudos).length;
  const hasRewards = (player) => earned(player) > stateOf(player).claimed;
  const some = (count, all) => count > 0 && count < all;

  const CONDITIONS = {
    oqiGMs: (player) => earned(player) === 1,
    W7kHCq: (player) => earned(player) === 2,
    LE27M6: (player) => earned(player) === 3 && stateOf(player).claimed === 2,
    UxJdWa: (player) => earned(player) === 3 && stateOf(player).claimed < 2,
    f0MSbM: (player) => museum.digSiteDone(player) && museum.findsDisplayed(player) === 0,
    pDOdYO: (player) => museum.digSiteDone(player) && some(museum.findsDisplayed(player), museum.finds),
    XYsiTP: (player) => museum.digSiteDone(player) && museum.findsDisplayed(player) >= museum.finds,
    "fVbI-H": (player) => museum.reports(player) === 0,
    QJHMAr: (player) => some(museum.reports(player), museum.allReports),
    kTjpvC: (player) => museum.reports(player) >= museum.allReports,
    Hyx6vE: (player) => museum.casesDone(player) === 0,
    hFNjiK: (player) => some(museum.casesDone(player), museum.cases),
    lUjp2T: (player) => museum.casesDone(player) >= museum.cases,
  };

  /** Claims and pays everything that is due. */
  function teach(player) {
    const due = REWARDS.slice(stateOf(player).claimed, earned(player));
    player.setAttribute(ATTRIBUTE, { claimed: earned(player) });
    for (const { xp, skills } of due) {
      for (const skill of skills) player.getSkillManager().addExperience(core.Skill[skill], xp, true);
    }
  }

  api.persistAttribute(ATTRIBUTE, null);
  api.onCustomEvent(REWARDS_EVENT, (request) => { request.has = hasRewards(request.player); });
  api.onNpcDialogueCondition(({ player, playing, stepId }) => (
    player && playing?.page === PAGE && Object.hasOwn(CONDITIONS, stepId ?? "") ? CONDITIONS[stepId](player) : null));
  api.onCustomEvent("npc-dialogue:action", (event) => {
    const { player, playing, step, kind } = event;
    if (kind !== "message" || playing?.page !== PAGE || !TAUGHT_MESSAGES.has(step?.id) || !hasRewards(player)) return;
    teach(player);
    event.box = { statement: true };
  });
};
