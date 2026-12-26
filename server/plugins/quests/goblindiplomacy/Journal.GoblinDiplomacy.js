"use strict";
/**
 * Goblin Diplomacy's quest journal, as live sends it: the pages recorded in other-submissions/20261016T082141 (rev 241,
 * ticks 1677, 1721, 1765 and 1804: each mail colour carried to the generals, and the completed quest). The pages for
 * the same stages without that mail are the Wiki's words (Transcript:Goblin_Diplomacy/Journal, rev 14633349), broken
 * where live breaks a line (the journal's p12_full font at 350px, which gives every recorded line).
 * Ours: which of the Wiki's added words are highlighted, after the recorded pages' (names, places and mail); and
 * before the orange fitting only the Wiki's first page and the recorded one with orange mail are used - its other
 * pages follow what was asked of the generals and Aggie, which nothing keeps.
 */
const { page } = require("../JournalPage");

const NOT_STARTED = [
  "{I can start this quest by talking to the [Goblin Generals{ in",
  "{[Goblin Village{.",
  "",
  "{There aren't any requirements for this quest.",
];

const ASKED = [
  "{I spoke to [General Wartface{ and [General Bentnoze{ in [Goblin",
  "[Village{. They've been trying to pick a new colour of armour for",
  "{the goblins in the village, but have been unable to agree on a",
  "{colour. I offered to help, so they asked me to bring them",
];
const ASKED_GET_SOME = [
  "{some [Orange Goblin Mail{ to try out. Perhaps they'll have an",
  "{idea on how I can get some.",
];
const ASKED_HAS_ORANGE = [
  "{some [Orange Goblin Mail{ to try out. I should give them the",
  "{[Orange Goblin Mail{ that I have.",
];
const ASKED_DONE = [
  "~I spoke to General Wartface and General Bentnoze in Goblin",
  "~Village. They were trying to pick a new colour of armour for the",
  "~goblins in the village, but were unable to agree on a colour. I",
  "~offered to help, so they asked me to bring them some Orange",
  "~Goblin Mail to try out.",
];

const ORANGE = [
  "{I gave some [Orange Goblin Mail{ to [General Wartface{ and",
  "{[General Bentnoze{, but they didn't like it. They asked me to",
];
const ORANGE_HAS_BLUE = [
  "{bring them some [Blue Goblin Mail{ to try out instead. I should",
  "{give them the [Blue Goblin Mail{ that I have.",
];
const ORANGE_HAS_MAIL_AND_DYE = [
  "{bring them some [Blue Goblin Mail{ to try out instead. I should",
  "{use my [Blue Dye{ to recolour some [Goblin Mail{ and then give it",
  "{to them.",
];
const ORANGE_AGGIE = [
  "{bring them some [Blue Goblin Mail{ to try out instead. [Aggie{ in",
  "{[Draynor Village{ can make some [Dye{ for me to recolour [Goblin",
];
const ORANGE_HAS_MAIL = ["[Mail{ with."];
const ORANGE_NO_MAIL = [
  "[Mail{ with. I should be able to find some [Goblin Mail{ in crates",
  "{around [Goblin Village{.",
];
const ORANGE_DONE = [
  "~I gave some Orange Goblin Mail to General Wartface and",
  "~General Bentnoze, but they didn't like it. They asked me to",
  "~bring them some Blue Goblin Mail to try out instead.",
];

const BLUE = [
  "{I gave some [Blue Goblin Mail{ to [General Wartface{ and [General",
  "[Bentnoze{, but they didn't like it. They asked me to bring them",
  "{some of their original [Brown Goblin Mail{ to try out instead. I",
];
const BLUE_HAS_BROWN = ["{should give them the [Brown Goblin Mail{ that I have."];
const BLUE_NO_BROWN = [
  "{should be able to find some [Brown Goblin Mail{ in crates",
  "{around [Goblin Village{.",
];
const BLUE_DONE = [
  "~I gave some Blue Goblin Mail to General Wartface and General",
  "~Bentnoze, but they didn't like it. They asked me to bring them",
  "~some of their original Brown Goblin Mail to try out instead.",
];

const COMPLETE = [
  ASKED_DONE,
  ORANGE_DONE,
  BLUE_DONE,
  "~I gave General Wartface and General Bentnoze some of their",
  "~original Brown Goblin Mail, and it turned out to be their",
  "~favourite. They're clearly not the smartest, but that's goblins",
  "~for you.",
  "",
  "<col=ff0000>QUEST COMPLETE!",
];

/**
 * The journal at `stage` (GoblinDiplomacy.Quest.js's: 1 started, 3 orange rejected, 4 blue rejected, 5 brown accepted,
 * 6 complete; 5 already sends the main varbit's completed value) for a player carrying `carried`'s mail and dye.
 */
function journalLines(stage, carried) {
  if (stage >= 5) return page(...COMPLETE);
  if (stage >= 4) return page(ASKED_DONE, ORANGE_DONE, BLUE, carried.goblinMail ? BLUE_HAS_BROWN : BLUE_NO_BROWN);
  if (stage >= 3) {
    if (carried.blueMail) return page(ASKED_DONE, ORANGE, ORANGE_HAS_BLUE);
    if (carried.goblinMail && carried.blueDye) return page(ASKED_DONE, ORANGE, ORANGE_HAS_MAIL_AND_DYE);
    return page(ASKED_DONE, ORANGE, ORANGE_AGGIE, carried.goblinMail ? ORANGE_HAS_MAIL : ORANGE_NO_MAIL);
  }
  if (stage >= 1) return page(ASKED, carried.orangeMail ? ASKED_HAS_ORANGE : ASKED_GET_SOME);
  return page(NOT_STARTED);
}

module.exports = { journalLines };
