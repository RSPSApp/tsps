"use strict";

/**
 * The Information clerk teaches skills for Kudos, each reward once: 1,000 Mining XP from 51 Kudos, 2,500 Crafting and
 * Mining from 101, 4,000 Crafting, Hunter, Prayer, Slayer and Smithing from 151 (Wiki: Kudos, Information clerk). All
 * that are due come together (Transcript:Information clerk, "has not claimed any of the previous rewards"). She also
 * says how far along the player is with each exhibit.
 *
 * The XP waits for the end of the talk, as Orlando's does: a level-up would replace her remaining lines.
 */
const PAGE = "Information clerk";
const REWARDS_EVENT = "museum:clerk-has-rewards";
/** { claimed, granted }: how many of REWARDS she gave, and how many of those paid their XP. */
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

  const stateOf = (player) => ({ claimed: 0, granted: 0, ...player.getAttribute(ATTRIBUTE) });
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

  function grantXp(player) {
    const { claimed, granted } = stateOf(player);
    if (granted >= claimed) return;
    player.setAttribute(ATTRIBUTE, { claimed, granted: claimed });
    for (const { xp, skills } of REWARDS.slice(granted, claimed)) {
      for (const skill of skills) player.getSkillManager().addExperience(core.Skill[skill], xp, true);
    }
  }

  class GrantAfterTalk extends core.Task {
    constructor(player) { super(1, player); this.player = player; }
    execute() {
      if (!this.player.isRegistered()) return this.stop();
      if (this.player.getDialogueManager().isActive()) return;
      this.stop();
      grantXp(this.player);
    }
  }

  api.persistAttribute(ATTRIBUTE, null);
  api.onCustomEvent(REWARDS_EVENT, (request) => { request.has = hasRewards(request.player); });
  api.onNpcDialogueCondition(({ player, playing, stepId }) => (
    player && playing?.page === PAGE && Object.hasOwn(CONDITIONS, stepId ?? "") ? CONDITIONS[stepId](player) : null));
  api.onCustomEvent("npc-dialogue:action", (event) => {
    const { player, playing, step, kind } = event;
    if (kind !== "message" || playing?.page !== PAGE || !TAUGHT_MESSAGES.has(step?.id) || !hasRewards(player)) return;
    player.setAttribute(ATTRIBUTE, { ...stateOf(player), claimed: earned(player) });
    event.box = { statement: true };
    core.TaskManager.submit(new GrantAfterTalk(player));
  });
  api.onPlayerLogin(({ player }) => grantXp(player));
};
