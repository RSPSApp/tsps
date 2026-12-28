"use strict";
/**
 * Monkey Madness I's quest journal, in chapters as live lays it out.
 *
 * Recorded (rev 243, opened on Ape Atoll before Garkor): "Chapter 1:" with its four struck lines, then "Chapter 2:" with nothing
 * under it yet. Quest Helper's texts (MonkeyMadnessI.java), letter for letter: the struck " - ..." items handed to Zooknock and
 * "appear to have earnt Awowogei's favour.". The struck stories of chapters 2 and 3, the report to the King and the training are
 * RuneScape 3's (RuneScape Wiki, "Transcript:Monkey Madness/Journal"), which tells chapter 1 in the recorded words; OSRS may
 * word them differently, so they count as ours. Ours too: every other line that is not struck out, and all line breaks but
 * chapter 1's.
 */
const { page } = require("../JournalPage");

const NOT_STARTED = [
  "{I can start this quest by talking to [King Narnode Shareen",
  "{in the [Grand Tree{.",
  "",
  "{I need to have completed [The Grand Tree{ and",
  "{[Tree Gnome Village{.",
];
const CHAPTER_1 = [
  "[Chapter 1:",
  "",
  "~I have found that the 10th squad were indeed blown off",
  "~course and never reached the shipyard. I am currently on a",
  "~mission for King Narnode Shareen to investigate their",
  "~whereabouts.",
];
const CHAPTER_2 = [
  "[Chapter 2:",
  "",
  "~I have made contact with the rest of the 10th squad, who are",
  "~stranded on an island called Ape Atoll. I have been working",
  "~with Sergeant Garkor and High Mage Zooknock to create items",
  "~which will allow me to spy on the monkeys: an amulet of",
  "~monkey speak and a monkey greegree.",
];
const FAVOUR_EARNT = [
  "~On Garkor's advice, I disguised myself as a Karamjan monkey",
  "~and proposed an alliance with Awowogei. Having proved my",
  "~worthiness by rescuing a monkey from Ardougne Zoo, I earnt",
  "~Awowogei's favour.",
];
const DEMON_SLAIN = [
  "~With the help of the 10th squad I managed to slay Glough's",
  "~'pet'; which turned out to be of all things a Jungle Demon.",
  "~Somehow I don't think that is the last I'll be seeing of",
  "~Glough, his demons or the monkeys...",
];
const TRAINED = [
  "~I found Daero and enrolled in the Royal Guard training",
  "~programme. I underwent a series of exercises designed to",
  "~increase strength and stamina. This was followed by training",
  "~my attack and defence techniques.",
];

/** Chapter 1 by saved stage: the shipyard, the King, Daero, the hangar, Waydar, Crash Island. */
const FIRST_CHAPTER = [
  ["{I am on a mission for [King Narnode Shareen{ to find the",
    "{missing [10th squad{ of the Royal Guard. I should ask about them",
    "{at the [shipyard{ on the eastern coast of [Karamja{."],
  ["{I have found that the [10th squad{ were indeed blown off course",
    "{and never reached the shipyard. I should report back to",
    "{[King Narnode Shareen{ in the [Grand Tree{."],
  ["{King Narnode has given me [orders{ for [Daero{, the new",
    "{Head Tree Guardian. He is upstairs in the [Grand Tree{."],
  ["{Daero has taken me to a [hangar{ under the ground. I must",
    "{enter the [reinitialisation code{ for the military gliders."],
  ["{The [reinitialisation code{ has been entered. I should ask",
    "{[Waydar{ to fly me south."],
  ["{Waydar has flown me to [Crash Island{. I should ask [Lumdo{ to",
    "{take me to the island to the west."],
];

const item = (given, text) => `${given ? "~" : "{"} - ${text}`;

function secondChapter(s) {
  const lines = [];
  if (s.garkorMet || s.zooknockMet) {
    lines.push("",
      "{I have made contact with the rest of the [10th squad{, who are",
      "{stranded on an island called [Ape Atoll{.", "");
    if (s.amulet || s.talisman || s.talismanGiven || s.remainsGiven) {
      lines.push(...(s.amulet
        ? ["{I can understand the monkeys with an [amulet of monkey", "{[speak{. To make me a [monkey greegree{, [Zooknock{ needs:"]
        : ["{To make me a [monkey greegree{, [Zooknock{ needs:"]),
        item(s.talismanGiven, "An authentic magical monkey talisman."),
        item(s.remainsGiven, "Some kind of monkey remains."));
    } else if (s.unstrungAmulet) {
      lines.push("{I have made a [monkey speak amulet{. I should string it",
        "{with some [wool{.");
    } else if (s.enchantedBar) {
      lines.push("{Zooknock has enchanted the gold bar. I should take it and the",
        "{[mould{ to the [wall of flame{ below the monkeys' temple.");
    } else if (s.zooknockMet || s.denturesGiven || s.barGiven || s.mouldGiven) {
      lines.push("{To make me an [amulet of monkey speak{, [Zooknock{ needs:",
        item(s.barGiven, "A gold bar."),
        item(s.mouldGiven, "A monkey amulet mould."),
        item(s.denturesGiven, "Something to do with monkey speech."));
    } else {
      lines.push("{I should look for [Zooknock{, the squad's mage. He is in the",
        "{tunnels in the south of the island.");
    }
  }
  if (s.jailed) lines.push("", "{I am locked in a [cell{. I can try to pick the lock.");
  return lines;
}

function thirdChapter(s) {
  if (s.demonSlain) return [...FAVOUR_EARNT, "", ...DEMON_SLAIN, "", "{I should report to [King Narnode Shareen{ in the [Grand Tree{."];
  if (s.monkeyDelivered || s.sigilGiven) {
    return [
      "{Having proved my worthiness by rescuing a monkey from",
      "{[Ardougne Zoo{, I appear to have earnt Awowogei's favour.",
      "",
      ...(s.sigilGiven
        ? ["{Garkor has given me the [10th squad sigil{. When I wear it, I", "{will be taken to the squad for the final battle."]
        : ["{I should speak to [Sergeant Garkor{ again."]),
    ];
  }
  if (s.awowogeiMet) {
    return [
      "{[Awowogei{ will think about an alliance if I rescue a [monkey",
      "{from [Ardougne Zoo{ and bring it to him.",
      ...(s.monkeyCarried ? ["", "{I have the [monkey{ with me."] : []),
    ];
  }
  if (s.garkorDisguised) {
    return ["{On [Garkor's{ advice, I should propose an alliance with", "{[Awowogei{, the king of the monkeys, in my disguise."];
  }
  return ["{I have a [monkey greegree{. I should speak to [Sergeant Garkor", "{while I am disguised as a monkey."];
}

/** The page for the player's facts, read by MonkeyMadnessI.Quest.js. Stages are the saved ones, 0 to 10. */
function journalLines(s) {
  if (s.stage <= 0) return page(NOT_STARTED);
  if (s.stage < 7) return page("[Chapter 1:", "", FIRST_CHAPTER[s.stage - 1]);
  if (s.stage === 7) return page(CHAPTER_1, "", "[Chapter 2:", secondChapter(s));
  const story = [CHAPTER_1, "", CHAPTER_2, "", "[Chapter 3:", ""].flat();
  if (s.stage === 8) return page(story, thirdChapter(s));
  return [
    ...page(story, FAVOUR_EARNT, "", DEMON_SLAIN, "", "~I have reported to King Narnode.", "",
      s.stage >= 10 ? TRAINED : ["{I can find [Daero{ in the [Grand Tree{ to enrol in the Royal", "{Guard training programme."]),
    "",
    "<col=ff0000>QUEST COMPLETE!</col>",
  ];
}

module.exports = { journalLines };
