"use strict";
/**
 * Throne of Miscellania's quest journal from the treaty on, as live sends it (RSProx 91, rev 227, Leagues V world,
 * ticks 19162 and 19825: the journal opened twice at stage 90, after courting and marrying Princess Astrid). The OSRS
 * Wiki has no transcript of it.
 * Ours: no page was recorded before stage 90, so earlier stages keep TSPS's wording (ThroneOfMiscellania.Quest.js);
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

/** The page once the treaty is signed (stage 90), or after the quest; `brand` when Prince Brand is the heir courted. */
function treatyPage(complete, brand) {
  return page(DONE, complete ? [] : SUPPORT, brand ? [] : PRINCESS, complete ? ["", "<col=ff0000>QUEST COMPLETE!"] : []);
}

module.exports = { treatyPage };
