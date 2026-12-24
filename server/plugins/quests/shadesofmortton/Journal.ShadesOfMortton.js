/**
 * Shades of Mort'ton: the journal. The lines are live's own (local 1003264: stages 5 t113, 15 t239, 25 t329, 45 t783,
 * 50 t970, 70 t1127, 80 t1181); what is done is struck through and only the current step is not. @qj_normal@ and
 * @qj_highlight@ are sent as the colours they stand for.
 *
 * Ours: no recording opened it at stages 10, 40, 47 and 55-65, or after the quest. Those show the line the next recorded
 * journal strikes through, before it is struck; at 40 and 55, where that line speaks of something already done, it is
 * reworded. After the quest every line is struck, with the usual closing line.
 */
const NAVY = "<col=000080>";
const DARK_RED = "<col=800000>";
const H = (text) => `@qj_highlight@${text}@qj_normal@`;
const colours = (line) => line.replace(/@qj_normal@/g, NAVY).replace(/@qj_highlight@/g, DARK_RED);
const strike = (line) => `<str>${line.replace(/@qj_[a-z]+@/g, "")}`;
const COUNTS = ["no", "one", "two", "three", "four", "five"];

const TRAVEL = ["I can start this quest by exploring the town of Mort'ton which", "is accessible from the southern edge of Mort Myre."];
const READ_DIARY = [
  `@qj_normal@I made my way down through ${H("Mort Myre")} and I found the town`,
  `@qj_normal@of ${H("Mort'ton")}. I've found a ${H("diary")} which has some interesting`,
  `${H("notes")} in it. Perhaps this can help me?`,
];
const FOUND_DIARY = [
  "I made my way down through Mort Myre and found the town of",
  "Mort'ton. I discovered a diary which had some notes on a",
  "special serum in it. I made the serum.",
];
const MADE_SERUM = [
  `@qj_normal@I made ${H("serum 207")} from tarromin, water and ashes by using`,
  `${H("Herbi Flax's")} diary. I wonder what the serum is used for?`,
];
const USED_SERUM = ["@qj_normal@I used the serum on a local NPC and I've been able to ask a", "@qj_normal@few questions about the place."];
const TALKED_TO_RAZMIRE = [
  `@qj_normal@I talked to ${H("Razmire Keelgan")} and he asked me to kill ${H("five")}`,
  `${H("shades")} for him. He seems to hate them!`,
];
const SHOWED_RAZMIRE = [
  "I've killed five shades and showed the remains to Razmire.",
  "Razmire told me to show the remains to Ulsquire.",
];
const SHOWED_ULSQUIRE = [
  `@qj_normal@I showed ${H("Ulsquire")} the shade remains and he gave me some`,
  "@qj_normal@information which may be useful.",
];
const TEMPLE = [
  `${H("Ulsquire")} seems to know a lot about this area, he's quite`,
  `@qj_normal@interested in ${H("'Flaemtaer temple'")} and wishes he could rebuild`,
  "@qj_normal@it.",
];
const REBUILDING = [`@qj_normal@I'm helping to rebuild the ${H("temple")} using limestone bricks,`, "@qj_normal@timber beams and nails."];
const REBUILT = ["I helped rebuild the temple using limestone bricks, timber", "beams and nails."];
const ALTAR = [
  `@qj_normal@When all of the temple walls were rebuilt, a ${H("fire altar")}`,
  "@qj_normal@appeared. The flame from the altar was sacred.",
];
const SACRED_OIL = [`@qj_normal@I placed a flask of olive oil in the flame and it became ${H("sacred")}`, `${H("oil")}.`];
const PYRE_LOGS = ["I used sacred oil on logs turning them into pyre logs."];
const HAVE_PYRE_LOGS = [
  `@qj_normal@I have some ${H("Shade")} remains and I have some ${H("pyre")} ${H("logs")}, I can`,
  `@qj_normal@now try to put a ${H("shades")} spirit to rest.`,
];
const LOGS_ON_PYRE = [`@qj_normal@I placed some ${H("pyre logs")} onto a ${H("funeral pyre")}.`];
const BURNED = ["I placed the shade remains on the pyre and set it on fire in", "order to put the Shades spirit to rest."];
const RELEASED = [`@qj_normal@The ${H("shades spirit")} was released, I should tell ${H("Ulsquire")}.`];

/** The done parts in order, each with the stage from which it is struck through. */
const DONE = [
  [5, TRAVEL], [10, FOUND_DIARY], [15, MADE_SERUM], [15, USED_SERUM], [20, TALKED_TO_RAZMIRE], [45, SHOWED_RAZMIRE], [50, SHOWED_ULSQUIRE],
  [55, TEMPLE], [60, REBUILT], [65, ALTAR], [70, SACRED_OIL], [70, PYRE_LOGS],
];

/** What is open at `stage`, unstruck. */
function current(stage, { met, kills }) {
  if (stage < 10) return READ_DIARY;
  if (stage < 15) return met ? [...MADE_SERUM, ...USED_SERUM] : MADE_SERUM;
  if (stage < 20) return [...TALKED_TO_RAZMIRE, `@qj_normal@I have to kill ${H("five")} shades.`];
  if (stage < 40) {
    return [`@qj_normal@I've killed ${H(COUNTS[kills])} shade${kills === 1 ? "" : "s"}, I need to kill another ${H(COUNTS[5 - kills])}.`];
  }
  if (stage < 45) return [`@qj_normal@I've killed ${H("five")} shades, I should take the ${H("remains")} to ${H("Razmire")}.`];
  if (stage < 47) return [`@qj_normal@I should show the ${H("shade")} remains to ${H("Ulsquire")}.`];
  if (stage < 50) return SHOWED_ULSQUIRE;
  if (stage < 55) return TEMPLE;
  if (stage < 60) return REBUILDING;
  if (stage < 65) return ALTAR;
  if (stage < 70) return SACRED_OIL;
  if (stage < 75) return HAVE_PYRE_LOGS;
  if (stage < 80) return LOGS_ON_PYRE;
  return RELEASED;
}

/** `met`: a cured villager has talked; `kills`: shades killed for Razmire. */
function journal(stage, state) {
  if (stage < 5) {
    return [
      "I can start this quest by exploring the town of",
      "<col=800000>Mort'ton</col>, accessible from the",
      "southern edge of <col=800000>Mort Myre</col>.",
    ];
  }
  const done = DONE.filter(([from]) => stage >= from).flatMap(([, lines]) => lines);
  if (stage >= 70 && stage < 75) done.push("Maybe the pyre logs are connected to the Shade remains?");
  if (stage >= 80) done.push(...LOGS_ON_PYRE, ...BURNED);
  if (stage >= 85) return [...done, ...RELEASED].map(strike).concat("", "<col=ff0000>QUEST COMPLETE!");
  return [...done.map(strike), ...current(stage, state).map(colours)];
}

module.exports = { journal };
