/**
 * Another Slice of H.A.M.'s journal. Stages 1-4, 8 and 9 are word for word the capture's (rsprox recording AnotherSliceOfHAM.bin,
 * rev 243.1, private: docs/quests/another-slice-of-ham/README.md); the recording never opens it at 5-7, 10 or 11, so those are put together from the same paragraphs.
 */
const red = (text) => `<col=800000>${text}</col>`;
const struck = (lines) => lines.map((line) => `<str>${line}</str>`);

const AGREED = ["I talked to Ambassador Alvijar and agreed to help with the", "archaeological dig."];
const WENT = ["I went to the train tunnel in south-west Dorgesh-Kaan and", "talked to Tegdak."];
const EXTRACTED = ["I helped extract the remaining artefacts."];
const SHOWED = ["The only intact artefact was an ancient goblin mace. Zanik and", "I showed this to the scribe."];
const TELEPORTED = [
  "The scribe suggested that Zanik and I ask the goblin generals",
  "about the mace. I talked to Oldak and he teleported us to the",
  "Goblin Village.",
];
const ATTACKED = [
  "Zanik and I talked to the goblin generals. They told us that the",
  "mace was used by ancient goblin warriors to take the favour",
  "of the gods away from their enemies. Zanik addressed the",
  "Goblin Village, but the Village came under attack by H.A.M.",
  "snipers.",
];
const KIDNAPPED = ["I killed the H.A.M. snipers in the tower, but I saw Zanik being", "kidnapped by Sigmund."];
const SENT = [
  "The goblin generals said they will send two goblin sergeants",
  "to help me rescue Zanik. They gave me the ancient goblin",
  "mace to help with this.",
];
const SERGEANTS = ["I went to Lumbridge Swamp and talked to the goblin sergeants."];
const DEFEATED = [
  "With the help of the goblin sergeants, I sneaked through the",
  "H.A.M. tunnel and defeated Sigmund.",
];
const RESCUED = ["I rescued Zanik from the train tracks, and Ur-tag opened the", "new train line between Dorgesh-Kaan and Keldagrim."];

const TO_DO = {
  0: [
    `I can start this quest by talking to ${red("Ur-tag")} or ${red("Ambassador")}`,
    `${red("Alvijar")} in ${red("Dorgesh-Kaan")}.`,
  ],
  1: [
    `I need to go to the ${red("train tunnel")} in ${red("south-west Dorgesh-Kaan")}`,
    `and talk to the archaeologist, ${red("Tegdak")}.`,
  ],
  3: [
    `The only intact artefact was an ${red("ancient goblin mace")}. Tegdak`,
    `gave it to Zanik and told us to take it to the ${red("scribe")}, who is in`,
    `the council chamber in ${red("north Dorgesh-Kaan")}.`,
  ],
  4: [
    "The scribe suggested that Zanik and I ask the goblin generals",
    `about the mace. I should talk to ${red("Oldak")} in ${red("north-west Dorgesh-")}`,
    `${red("Kaan")} to see if he can transport us there.`,
  ],
  5: [`Zanik and I should talk to the ${red("goblin generals")} in the ${red("Goblin Village")}.`],
  6: [`I need to kill the ${red("H.A.M. snipers")} in the tower in the ${red("Goblin Village")}`, "without being seen on my way there."],
  7: [`I should talk to the ${red("goblin generals")} in the ${red("Goblin Village")}.`],
  8: [`I should talk to the ${red("goblin sergeants")} in ${red("Lumbridge Swamp")}.`],
  9: [
    `With the help of the ${red("goblin sergeants")}, I should sneak through`,
    `the ${red("H.A.M. tunnel")} without being caught by the guards, defeat`,
    `${red("Sigmund")} and rescue ${red("Zanik")}!`,
  ],
  10: [`I need to untie ${red("Zanik")} before the train comes!`],
};

/** The paragraphs crossed out from each stage on. */
const DONE = [[1, AGREED], [2, WENT], [3, EXTRACTED], [4, SHOWED], [5, TELEPORTED], [6, ATTACKED], [7, KIDNAPPED], [8, SENT],
  [9, SERGEANTS], [10, DEFEATED], [11, RESCUED]];

const COUNTS = ["no", "one", "two", "three", "four", "five"];

function digging(handedIn) {
  const given = Math.min(handedIn, COUNTS.length - 1);
  return [
    `Tegdak asked me to extract ${red("artefacts")}. I need to dig up each`,
    "artefact, clean it, and then hand it to the archaeologist.",
    given === 0 ? "I have not yet given any artefacts to Tegdak."
      : `I have given ${COUNTS[given]} artefact${given === 1 ? "" : "s"} to Tegdak.`,
  ];
}

module.exports = function sliceJournal(stage, handedIn) {
  const done = DONE.filter(([from]) => stage >= from).flatMap(([, lines]) => struck(lines));
  if (stage >= 11) return [...done, "", "<col=ff0000>QUEST COMPLETE!</col>"];
  return [...done, ...(stage === 2 ? digging(handedIn) : TO_DO[stage] ?? [])];
};
