"use strict";
/**
 * Prince Ali Rescue's quest journal. Live recordings (revs 240 and 243) open it with the quest taken, with Osman's task before and
 * after Leela, with the Prince freed and at the end; those pages are theirs line for line. Lines marked "ours" fill the pages
 * nothing recorded: they follow the recorded struck-out lines, and keep "made a copy of the key to his cell" on one line, which is
 * how Quest Helper knows the imprint is used. The rev 243 pages also have colour tags with no effect ("<col=800000><col=000080>"),
 * which are left out.
 */
const { page } = require("../JournalPage");

const HASSAN = [
  "~I spoke to Hassan, the Chancellor to the Emir of Al Kharid, in",
  "~the Al Kharid Palace. He asked for my help with an urgent",
  "~matter, and directed me to speak to Osman, Al Kharid's",
  "~Spymaster.",
];
const OSMAN = [
  ...HASSAN,
  "~I spoke to Osman outside the Al Kharid Palace. He informed me",
  "~that Prince Ali, the Emir's heir, was captured by a group of",
  "~Bandits and taken to an Abandoned Jail east of Draynor",
  "~Village. Osman asked for my help in rescuing Prince Ali, and",
  "~suggested I speak with Leela in Draynor Village.",
];
const PREPARED = [
  ...OSMAN,
  "~With help from Osman and Leela, I created a disguise to make",
  "~Prince Ali look like Lady Keli, the leader of the Bandits. I also",
  "~made a copy of the key to his cell.",
];
const GUARD_DRUNK = [
  ...PREPARED,
  "~To stop Prince Ali's Personal Guard from being a problem, I",
  "~gave him some Beer to get him drunk.",
];
const KELI_TIED = [
  ...GUARD_DRUNK,
  "~To get Lady Keli out of the way, I tied her up and put her in a",
  "~Cupboard.",
];

/** What is said of the key: recorded only before Osman has the imprint. */
function keyLines(stage, key) {
  if (key) return ["{Using the [Imprint{ and a [Bronze Bar{, I have", "{made a copy of the key to his cell. I have the key with me."]; // ours
  if (stage === 21) return ["{Using the [Imprint{ and a [Bronze Bar{, I have", "{made a copy of the key to his cell. [Leela{ has it for me."]; // ours
  if (stage === 22) return ["{Using the [Imprint{ and a [Bronze Bar{, I have", "{made a copy of the key to his cell. If I have lost it, [Leela{", "{can get me another."]; // ours
  return [
    "{According to [Leela{, [Lady Keli{ has the only [Cell Key{. However, if",
    "{I can convince her to show it to me, I might be able to use",
    "{some [Soft Clay{ to make an [Imprint{ of it. If I then take this",
    "[Imprint{ and a [Bronze Bar{ to [Osman{ he will tell me what I need",
    "{to do with them.",
  ];
}

function text({ stage, leela, disguise, key }) {
  if (stage >= 110) {
    return [
      ...KELI_TIED,
      "~With Lady Keli dealt with, I was able to free Prince Ali and get",
      "~him to safety. I returned to Al Kharid, where Hassan rewarded",
      "~me for my work.",
      "",
      "<col=ff0000>QUEST COMPLETE!",
    ];
  }
  if (stage >= 100) {
    return [
      ...KELI_TIED,
      "{With [Lady Keli{ dealt with, I was able to free [Prince Ali{ and get",
      "{him to safety. I should now return to [Chancellor Hassan{ in the",
      "{[Al Kharid Palace{.",
    ];
  }
  if (stage >= 50) {
    return [...KELI_TIED, "{With [Lady Keli{ dealt with, I can use the [Cell Key{ to get to", "[Prince Ali{ and give him the disguise."]; // ours
  }
  if (stage >= 40) {
    return [...GUARD_DRUNK, "{I need to get [Lady Keli{ out of the way. I could use some [Rope{", "{to tie her up."]; // ours
  }
  if (stage >= 30) {
    return [...PREPARED, "{I need to stop [Prince Ali's Personal Guard{ from being a", // ours
      ...(stage > 30 ? ["{problem. I gave him some [Beer{, but he wants more."] : ["{problem. [Leela{ suggested finding his weakness."])];
  }
  if (stage >= 20 && (leela || stage > 20)) {
    return [
      ...OSMAN,
      "{To free [Prince Ali{, I need to create him a disguise to make him",
      "{look like [Lady Keli{, the leader of the [Bandits{. I also need to",
      "{make a copy of the key to his cell.",
      "",
      "{I need a [Blonde Wig{, a [Pink Skirt{ and some [Skin Paste{ for the",
      disguise ? "{disguise. I have all of these with me." : "{disguise. I do not have all of these with me.", // the second is ours
      "",
      ...keyLines(stage, key),
    ];
  }
  if (stage >= 20) {
    return [
      ...HASSAN,
      "{I spoke to [Osman{ outside the [Al Kharid Palace{. He informed me",
      "{that [Prince Ali{, the [Emir's{ heir, was captured by a group of",
      "{[Bandits{ and taken to an [Abandoned Jail{ east of [Draynor",
      "[Village{. [Osman{ asked for my help in rescuing [Prince Ali{, and",
      "{suggested I speak with [Leela{, who I can find spying on the",
      "{[Jail{.",
    ];
  }
  if (stage > 0) {
    return [
      "{I spoke to [Chancellor Hassan{, the [Chancellor{ to the [Emir of Al",
      "[Kharid{, in the [Al Kharid Palace{. He asked for my help with an",
      "{urgent matter, and directed me to speak to [Osman{, [Al",
      "[Kharid's Spymaster{, just outside the [Palace{.",
    ];
  }
  return ["{I can start this quest by speaking to [Chancellor Hassan{", "{in [Al Kharid Palace{."];
}

module.exports = { journalLines: (state) => page(text(state)) };
