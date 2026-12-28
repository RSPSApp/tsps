/**
 * The Garden of Death's journal, from rsprox.com 68af9cfd (revision 241), which opened it at every stage a player can
 * stop at: ticks 6826-8077. Stages 10 and 52 read as 8 and 50 do (ticks 6915, 8041).
 *
 * `done` lines are struck through from their stage on, `doing` is what follows them at that stage. In `doing`,
 * {braces} mark a highlight, which may run on to the next line. Lines are sent as written (journalAsSent).
 */
const NAVY = "<col=000080>", DARK_RED = "<col=800000>";
const COMPLETE = 56;

// Ours, from before the recorded pages: no public recording opens the journal before the quest starts.
const NOT_STARTED = ["I can start this quest by searching the Tent at the campsite in the southern Kebos Lowlands.", "I need level 20 Farming."];

const PAGES = [
  {
    stage: 2,
    doing: [
      "I searched a {Camp} south east of {Mount Quidamortem} and",
      "found a {Journal}. Maybe I should read it.",
    ],
  },
  {
    stage: 4,
    doing: [
      "I searched a {Camp} south east of {Mount Quidamortem} and",
      "found a {Journal} written by someone called {Kasonde Shaw}.",
      "{Kasonde} has been searching for traces left by an ancient",
      "race known as the {Old Ones}. I might be able to learn more if I",
      "climb down into the {Hole} he has dug in the {Camp}.",
    ],
  },
  {
    stage: 6,
    done: [
      "I searched a Camp south east of Mount Quidamortem and",
      "found a Journal written by someone called Kasonde Shaw. The",
      "Journal detailed Kasonde's search for traces left by an",
      "ancient race known as the Old Ones.",
    ],
    doing: [
      "I climbed down into the {Hole} that {Kasonde} had dug in his {Camp}",
      "and found an {Ancient Ruin}. I should explore this {Ruin} and see",
      "what I can find.",
    ],
  },
  {
    stage: 8,
    doing: [
      "I climbed down into the {Hole} that {Kasonde} had dug in his {Camp}",
      "and found an {Ancient Ruin}. Within the {Ruin}, I found a {Stone",
      "{Tablet} with some writing on it. I should see if I can decipher the",
      "{Tablet}.",
    ],
  },
  {
    stage: 12,
    doing: [
      "I climbed down into the {Hole} that {Kasonde} had dug in his {Camp}",
      "and found an {Ancient Ruin}. Within the {Ruin}, I found a {Stone",
      "{Tablet} along with a {Translation List}. I should inspect this {List}.",
    ],
  },
  {
    stage: 14,
    doing: [
      "I climbed down into the {Hole} that {Kasonde} had dug in his {Camp}",
      "and found an {Ancient Ruin}. Within the {Ruin}, I found a {Stone",
      "{Tablet} along with a {Translation List}. I might be able to use the",
      "{Translations} to decipher the writing on the {Stone Tablet}, but",
      "the {List} is incomplete. Perhaps I can work out what the missing",
      "{Translations} are by exploring the {Ruin}.",
    ],
  },
  {
    stage: 16,
    done: [
      "I climbed down into the Hole that Kasonde had dug in his Camp",
      "and found an Ancient Ruin. Within the Ruin, I found a Stone",
      "Tablet along with a Translation List.",
    ],
    doing: [
      "I explored the {Ancient Ruin} and was able to add some missing",
      "{Translations} to the {Translation List}. Perhaps I can now use",
      "them to decipher the writing on the {Stone Tablet}.",
    ],
  },
  {
    stage: 20,
    done: [
      "I explored the Ancient Ruin and was able to add some missing",
      "Translations to the Translation List. I then used them to",
      "decipher some of the writing on the Stone Tablet.",
    ],
    doing: [
      "Using information from the {Stone Tablet}, I was able to find a",
      "second {Ancient Ruin} beneath {Lake Molch Island}. I should",
      "explore this {Ruin} and see what I can find.",
    ],
  },
  {
    stage: 22,
    doing: [
      "Using information from the {Stone Tablet}, I was able to find a",
      "second {Ancient Ruin} beneath {Lake Molch Island}. However,",
      "some {Vines} are preventing me from entering the main section",
      "of the {Ruin}. I'll need to cut them away with some {Secateurs}.",
    ],
  },
  {
    stage: 24,
    doing: [
      "Using information from the {Stone Tablet}, I was able to find a",
      "second {Ancient Ruin} beneath {Lake Molch Island}. I should",
      "explore this {Ruin} and see what I can find.",
    ],
  },
  {
    stage: 26,
    doing: [
      "Using information from the {Stone Tablet}, I was able to find a",
      "second {Ancient Ruin} beneath {Lake Molch Island}. Within the",
      "{Ruin}, I found another {Stone Tablet}. I should see if I can",
      "decipher the writing on it.",
    ],
  },
  {
    stage: 28,
    done: [
      "Using information from the Stone Tablet, I was able to find a",
      "second Ancient Ruin beneath Lake Molch Island. Within the",
      "Ruin, I found another Stone Tablet.",
    ],
    doing: [
      "To decipher the second {Stone Tablet}, I'll need to find some",
      "more {Translations} for the {Translation List}. Perhaps I can do so",
      "by exploring the {Ruin} beneath {Lake Molch Island}.",
    ],
  },
  {
    stage: 30,
    doing: [
      "I explored the {Ruin} beneath {Lake Molch Island} and was able to",
      "add some more missing {Translations} to the {Translation List}.",
      "Perhaps I can now use them to decipher the writing on the",
      "second {Stone Tablet}.",
    ],
  },
  {
    stage: 34,
    done: [
      "I explored the Ruin and was able to add some more missing",
      "Translations to the Translation List. I then used them to",
      "decipher some of the writing on the second Stone Tablet.",
    ],
    doing: [
      "Using information from the second {Stone Tablet}, I was able to",
      "find a third {Ancient Ruin} beneath {Kebos Swamp}. I should",
      "explore this {Ruin} and see what I can find.",
    ],
  },
  {
    stage: 36,
    doing: [
      "Using information from the second {Stone Tablet}, I was able to",
      "find a third {Ancient Ruin} beneath {Kebos Swamp}. Within the",
      "{Ruin}, I found another {Stone Tablet}. I should see if I can",
      "decipher the writing on it.",
    ],
  },
  {
    stage: 38,
    done: [
      "Using information from the second Stone Tablet, I was able to",
      "find a third Ancient Ruin beneath Kebos Swamp. Within the",
      "Ruin, I found another Stone Tablet.",
    ],
    doing: [
      "To decipher the third {Stone Tablet}, I'll need to find some more",
      "{Translations} for the {Translation List}. Perhaps I can do so by",
      "exploring the {Ruin} beneath {Kebos Swamp}.",
    ],
  },
  {
    stage: 40,
    doing: [
      "I explored the {Ruin} beneath {Kebos Swamp} and was able to add",
      "some more missing {Translations} to the {Translation List}.",
      "Perhaps I can now use them to decipher the writing on the",
      "third {Stone Tablet}.",
    ],
  },
  {
    stage: 44,
    done: [
      "I explored the Ruin and was able to add some more missing",
      "Translations to the Translation List. I then used them to",
      "decipher some of the writing on the third Stone Tablet.",
    ],
    doing: [
      "Using information from the third {Stone Tablet}, I was able to",
      "find a fourth {Ancient Ruin} beneath the {Ruins of Morra}. I",
      "should explore this {Ruin} and see what I can find.",
    ],
  },
  {
    stage: 46,
    doing: [
      "Using information from the third {Stone Tablet}, I was able to",
      "find a fourth {Ancient Ruin} beneath the {Ruins of Morra}. Within",
      "the {Ruin}, I found another {Stone Tablet}. I should see if I can",
      "decipher the writing on it.",
    ],
  },
  {
    stage: 48,
    done: [
      "Using information from the third Stone Tablet, I was able to",
      "find a fourth Ancient Ruin beneath the Ruins of Morra. Within",
      "the Ruin, I found another Stone Tablet.",
    ],
    doing: [
      "To decipher the fourth {Stone Tablet}, I'll need to find some",
      "more {Translations} for the {Translation List}. Perhaps I can do so",
      "by exploring the {Ruin} beneath the {Ruins of Morra}.",
    ],
  },
  {
    stage: 50,
    doing: [
      "I explored the {Ruin} beneath the {Ruins of Morra} and was able",
      "to add some more missing {Translations} to the {Translation List}.",
      "Perhaps I can now use them to decipher the writing on the",
      "fourth {Stone Tablet}.",
    ],
  },
  {
    stage: 54,
    doing: [
      "I explored the {Ruin} beneath the {Ruins of Morra} and was able",
      "to add some more missing {Translations} to the {Translation List}.",
      "I then used them to decipher some of the writing on the",
      "fourth {Stone Tablet}. While doing so, I found a {Note}. Perhaps I",
      "should read it.",
    ],
  },
  {
    stage: 56,
    done: [
      "I explored the Ruin beneath the Ruins of Morra and was able",
      "to add some more missing Translations to the Translation List.",
      "I then used them to decipher some of the writing on the",
      "fourth Stone Tablet. This writing suggested that the Old Ones",
      "were researching a method of Soul Transference, but that",
      "they went extinct before they could finish their work. After",
      "deciphering the Tablet, I found a Note from Kasonde. The Note",
      "was directly written to me, and it revealed that Kasonde was",
      "aware I'd been following him. The Note told me of his intention",
      "to find more knowledge from the Old Ones, and it warned me",
      "not to get in his way.",
    ],
    doing: [
      "",
      "<col=ff0000>QUEST COMPLETE!",
      "",
      "Although I've now partially deciphered the {Tablets} I found,",
      "and discovered the fate of the {Old Ones} in the process, there",
      "might still be more to discover. Perhaps I should return to the",
      "{Ancient Ruins} and see if I can fully translate the {Tablets}.",
      "",
      "I still need to fully translate the following:",
    ],
  },
];

function coloured(lines) {
  let open = false;
  return lines.map((line) => {
    const start = !line || open || line.startsWith("<col=") ? "" : NAVY;
    open = line.lastIndexOf("{") > line.lastIndexOf("}");
    return start + line.replace(/\{/g, DARK_RED).replace(/\}/g, NAVY);
  });
}

/** `untranslated`: the numbers of the tablets with words still to translate, which the finished journal lists. */
function journal(stage, untranslated) {
  const pages = PAGES.filter((page) => page.stage <= stage);
  if (!pages.length) return NOT_STARTED;
  const lines = [...pages.flatMap((page) => page.done ?? []).map((line) => `<str>${line}`), ...coloured(pages.at(-1).doing)];
  if (stage < COMPLETE) return lines;
  // Ours: with nothing left to translate the page ends at "QUEST COMPLETE!" (no public recording).
  if (!untranslated.length) return lines.slice(0, lines.indexOf("<col=ff0000>QUEST COMPLETE!") + 1);
  return [...lines, ...untranslated.map((number) => `${DARK_RED}Tablet ${number}`)];
}

module.exports = { journal };
