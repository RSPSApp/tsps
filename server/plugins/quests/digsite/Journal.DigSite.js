"use strict";
/**
 * The Dig Site's quest journal. No recording opens it; the words are the OSRS Wiki's "Transcript:The Dig Site/Journal", which has
 * every page but the one before the quest.
 *
 * Ours: the line breaks, the blank lines around the first exam and before the later ones, and that "I need to study for my first
 * exam" stays, struck out. The Wiki joins each line up, but Quest Helper (TheDigSite.java) tells the students apart by the row
 * their line is on, and this layout is the one that fits all its rows: the students of the second exam from row 43, those of the
 * third from row 54. The Wiki's green-top section repeats the orange one by mistake once the skull is back; Quest Helper has the
 * right words ("<str>He has lost his Animal Skull").
 */
const { page } = require("../JournalPage");
const { STAGE } = require("./State.DigSite");

const strike = (lines) => lines.map((line) => line && `~${line.replace(/[{[]/g, "")}`);
/** A task's lines: struck out once it is done. */
const task = (done, ...lines) => (done ? strike(lines) : lines);

const LETTERS = [
  ["{I should speak to the [Examiner{ about taking Earth Science", "{Exams."],
  ["{I should take the [letter{ the [Examiner{ has given me to the", "[Curator of Varrock Museum{ for his approval."],
  ["{I need to return the [letter of recommendation{ from the", "[Curator of Varrock Museum{ to the [Examiner{ at the Exam", "{Centre for inspection."],
];

/** The first exam's students in the journal's order, with what each has lost. */
const LOST = {
  green: ["{I agreed to help the student in the green top.",
    "{He has lost his [Animal Skull{ and thinks he may have", "{dropped it around the digsite. I need to find it and return",
    "{it to him, maybe someone has picked it up?"],
  purple: ["{I agreed to help the student in the purple skirt.",
    "{She has lost her [Lucky Mascot{ and thinks she may have", "{dropped it by one of the large urns at the edge of the",
    "{digsite. I need to find it and return it to her."],
  orange: ["{I agreed to help the student in the orange shirt.",
    "{He has lost his [Special Cup{ and thinks he may have dropped", "{it around the tents near the panning site. I need to find it",
    "{and return it to him."],
};
/** Here the item buys the answer in one talk, so the line between the two (to talk to them again) is only ever struck out. */
const answered = (her) => [
  `~I should talk to ${her ? "her" : "him"} to see if ${her ? "she" : "he"} can help`, "~with my exams.",
  `~${her ? "She" : "He"} gave me an answer to one of the questions on the first`, "~exam.",
];
const WEARS = { green: "green top", purple: "purple skirt", orange: "orange top" };
const KEYS = ["green", "purple", "orange"];
const ORDINAL = ["", "first", "second", "third"];

const takeExam = (level, passed) => [
  ...task(passed, `{I should talk to the Examiner to take my ${ORDINAL[level]} exam. If I`, "{have forgotten anything I can always ask the students again."),
];

function firstExam({ stage, asked, learnt }) {
  const passed = stage > STAGE.EXAM_1;
  const ready = passed || KEYS.every((key) => learnt[key] >= 1);
  const lines = [
    ...task(ready || KEYS.every((key) => asked[key]), "{I need to study for my first exam. Perhaps the [students{ on", "{the digsite can help?"),
    "",
  ];
  for (const key of KEYS) {
    const done = passed || learnt[key] >= 1;
    if (!done && !asked[key]) continue;
    lines.push(...task(done, ...LOST[key]), ...(done ? answered(key === "purple") : []), "");
  }
  if (ready) lines.push(...takeExam(1, passed));
  if (passed) lines.push("~I have passed my first Earth Science exam.", "");
  return lines;
}

const STUDY = {
  2: ["{I need to study for my second exam. Perhaps the three", "{students on the digsite can help me again?"],
  3: ["{I need to study for my third exam. Perhaps the students on", "{the digsite can help?"],
};

function laterExam(level, { stage, learnt, opal }) {
  const passed = stage > STAGE.EXAM_1 + level - 1;
  const told = (key) => passed || learnt[key] >= level;
  const ready = KEYS.every(told);
  const lines = task(ready, ...STUDY[level]);
  for (const key of KEYS) {
    const wantsOpal = level === 3 && key === "purple" && (opal || told(key));
    const ends = key === "purple" ? ["about", "{the exams."] : ["about the", "{exams."];
    lines.push(...task(told(key) || wantsOpal, `{I need to speak to the student in the ${WEARS[key]} ${ends[0]}`, ends[1]));
    if (wantsOpal) lines.push(...task(told(key), "{I need to bring her an opal."));
  }
  if (ready) lines.push(...takeExam(level, passed));
  if (passed && level === 2) lines.push("~I have passed my second Earth Science exam.", "");
  return lines;
}

function discovery({ stage, invited, searched }) {
  const lines = task(invited || stage > STAGE.TALISMAN, "{I need a find from the digsite to [impress the Expert.");
  if (!invited && stage === STAGE.TALISMAN) return lines;
  lines.push(...task(stage > STAGE.TALISMAN, "{I need to take the letter to a workman near a winch."));
  if (stage === STAGE.TALISMAN) return lines;
  lines.push(...task(stage > STAGE.SHAFTS, "{I need to [investigate the dig shafts."));
  if (stage > STAGE.SHAFTS || searched) {
    lines.push(...task(stage > STAGE.SHAFTS, "{I need to find a way to move the rocks blocking the way in", "{the shaft. Perhaps someone can help me."));
  }
  if (stage === STAGE.SHAFTS) return lines;
  lines.push("~ I covered the rocks in the cave with an Explosive Compound.",
    ...task(stage > STAGE.FUSE, "{I need to ignite the [Explosive Compound{ and blow up the", "{rocks blocking the way."));
  if (stage === STAGE.FUSE) return lines;
  lines.push(...task(stage > STAGE.TABLET, "{I should look for an interesting find in the secret room I", "{found, and show it to the [Expert{ at the Exam Centre."));
  if (stage === STAGE.TABLET) return lines;
  return [...lines,
    "~The expert was impressed with the Zaros Tablet that I found,", "~and I also discovered an ancient altar!",
    "~I was rewarded for my findings.", "~My work here is done.", "<col=ff0000>QUEST COMPLETE!"];
}

/** state: the stage, each student's asked and learnt level, and the opal, stamp, invitation and bricks flags. */
function text(state) {
  const { stage, stamped } = state;
  if (stage < STAGE.STARTED) {
    return ["{I can start this quest by talking to an [Examiner{ in the [Exam Centre{ south of the [Digsite{."];
  }
  if (stage === STAGE.STARTED) return [...strike(LETTERS[0]), ...task(stamped, ...LETTERS[1]), ...(stamped ? LETTERS[2] : [])];
  return [
    ...strike(LETTERS.flat()),
    ...firstExam(state),
    ...(stage >= STAGE.EXAM_2 ? laterExam(2, state) : []),
    ...(stage >= STAGE.EXAM_3 ? laterExam(3, state) : []),
    ...(stage >= STAGE.TALISMAN ? discovery(state) : []),
  ];
}

/** The page, without the blank line a last section would leave under it. */
function journalLines(state) {
  const lines = page(text(state));
  while (lines.at(-1) === "") lines.pop();
  return lines;
}

module.exports = { journalLines };
