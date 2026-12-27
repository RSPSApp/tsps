"use strict";
/**
 * Throne of Miscellania's quest journal as live sends it at two stages (Leagues V world recordings; the OSRS Wiki has
 * no transcript of it):
 * - stage 50, the awful anthem taken: rsprox 227/910365 tick 5838 and rsprox 227/910508 tick 1120, the same 11 lines
 *   both times. These two recordings are not in our local copy of the database; the page is taken from the lines the
 *   review of PR #10879 quotes from them.
 * - stage 90, the treaty signed: rsprox 227/91 ticks 19162 and 19825, the same page both times, after courting and
 *   marrying Princess Astrid.
 * Ours: stages 10 to 40 and 60 to 80 have no recorded page, so they keep TSPS's wording (ThroneOfMiscellania.Quest.js);
 * no page was recorded after completion, so the completed page strikes the recorded parts and leaves out the support
 * line, whose struck words no recording shows; no recording courted Prince Brand, so his pages leave out the
 * Princess's line rather than guess his; and only the married path was recorded, so the Princess's line (which says
 * nothing about marriage) is also shown on the not-married path.
 */
const { page } = require("../JournalPage");

const DONE = [
  "~I offered to become the new ruler of Miscellania.",
  "~I talked to Queen Sigrid.",
  "~She wants King Vargas to recognise Etceteria as a sovereign",
  "~nation. I talked to King Vargas.",
  "~King Vargas will recognise Etceteria if it changes its national",
  "~anthem. I talked to Queen Sigrid.",
  "~Prince Brand composed an anthem, but it's not very good.",
  "~Advisor Ghrim made a better version.",
  "~Queen Sigrid gave me the treaty for the King to sign.",
  "",
  "~I gave the King the treaty.",
  "~I gave the King the giant pen, and he signed the treaty.",
];
const SUPPORT = ["", "{I need to get the [support {of the population."];
const PRINCESS = ["", "~The Princess agreed to me becoming steward of the realm."];

/** The page at stage 50, Prince Brand's awful anthem taken; `brand` when Prince Brand is the heir courted. */
function awfulAnthemPage(brand) {
  return page(DONE.slice(0, 7), ["", "{Maybe I should find someone to correct it."], brand ? [] : PRINCESS);
}

/** The page once the treaty is signed (stage 90), or after the quest; `brand` when Prince Brand is the heir courted. */
function treatyPage(complete, brand) {
  return page(DONE, complete ? [] : SUPPORT, brand ? [] : PRINCESS, complete ? ["", "<col=ff0000>QUEST COMPLETE!"] : []);
}

module.exports = { awfulAnthemPage, treatyPage };
