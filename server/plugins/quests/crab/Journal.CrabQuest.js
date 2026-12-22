/**
 * Crab Quest's journal. The wording of stages 25-37 and 47, and of a finished band, is live's (rsprox
 * local 1003242, the quest list opened at ticks 1200-4400); the parts marked "Ours" have no recording.
 */
const HIGHLIGHT = "<col=800000>";
const hl = (text) => `${HIGHLIGHT}${text}</col>`;
const done = (...lines) => lines.map((line) => `<str>${line}</str>`);
const NAMES = { disaster: "Disaster", bass: "Bass", banjo: "Banjo" };

const INTRO = [
  "I drank an unknown liquid from a bottle buried in the sand on",
  "Dognose Island. There, I talked to a crab which told me about a",
  "yearly crab ceremony led by ceremonial leaders.",
];
const SHELLS_DONE = done(
  "The crab asked me to bring him some seashells to try and",
  "become a ceremonial leader. I fetched 7 good seashells for",
  "him before he realised he wouldn't be able to play them all.",
);
const MATERIALS_DONE = done(
  "We decided on making a string instrument. I fished the",
  "materials out of the sea with a big net.",
);
const LEADERS_DONE = done(
  "The crab wanted me to gather other ceremonial leaders. I went",
  "around the island investigating trees and sitting to",
  "encourage crabs to come out. I convinced enough ceremonial",
  "leaders to join!",
);
const PENGUIN_DONE = done(
  "The crab asked me to investigate a commotion near the",
  "northernmost tree of the island. A penguin was terrorizing",
  "crabs there, but I kicked it into the sea.",
);
const CRUSH_DONE = done(
  "The crab, not suspiciously at all, asked me to try and recruit",
  "more girl leaders. Whilst I think I found the crab he wanted, I",
  "didn't manage to recruit her.",
);

/**
 * `state`: { stage, dreaming, instrument ("disaster" | "bass" | "banjo" | null), enoughLeaders, leadersReady,
 * commotion, penguin, girls, crush }.
 */
module.exports = function buildCrabQuestJournal(state) {
  const { stage } = state;
  if (stage === 0) {
    return [
      `I can start this quest by drinking from the ${hl("bottle")} on`,
      `${hl("Dognose Island")}.`,
      "",
      `I need ${hl("40 Sailing")} and ${hl("30 Fishing")}, and to have completed`,
      `${hl("Pandemonium")}.`,
    ];
  }
  const name = NAMES[state.instrument] ?? "instrument";
  const named = state.instrument === "banjo" ? "He named it a 'Banjo'." : `I named it a '${name}'.`; // the second is Ours
  const instrumentDone = done("I then combined the materials to create the instrument and", `gave it to the crab. ${named}`);
  const wake = () => (state.dreaming ? [] : ["", `To do this, I should drink from ${hl("the bottle on the beach")} once`, "again."]);

  if (stage < 25) return [...INTRO, "", `I should talk to the ${hl("crab")}.`, ...wake()]; // Ours
  const intro = done(...INTRO);
  if (stage < 30) {
    return [
      ...intro,
      `The ${hl("crab")} asked me to bring him some ${hl("seashells")} to try and`,
      "become a ceremonial leader. I should pick up different",
      "seashells and give them to him.",
      ...wake(),
    ];
  }
  const lines = [...intro, ...SHELLS_DONE];
  if (stage < 37) {
    return [
      ...lines,
      `The ${hl("crab")} would like me to make him a ${hl("string instrument")}. I`,
      `should ${hl("fish")} some ${hl("materials")} to make one around the island.`,
      ...wake(),
    ];
  }
  lines.push(...MATERIALS_DONE);
  if (stage < 40) return [...lines, `I need to ${hl("combine the materials")} to make the ${hl("instrument")}.`, ...wake()];
  if (stage < 45) return [...lines, `I need to give the ${hl("instrument")} to the ${hl("crab")}.`, ...wake()]; // Ours
  if (stage < 47) {
    // Ours: he has the instrument, but it still needs a name.
    return [
      ...lines,
      ...done("I then combined the materials to create the instrument and", "gave it to the crab."),
      `I should talk to the ${hl("crab")} about the ${hl("instrument")}.`,
      ...wake(),
    ];
  }
  lines.push(...instrumentDone);
  if (stage === 47 && !state.leadersReady) {
    if (state.enoughLeaders) lines.push(...LEADERS_DONE);
    else {
      lines.push(
        `I now need to find ${hl("other ceremonial leaders")} by investigating`,
        `${hl("trees and bushes")} around the island.`,
        `If the crabs refuse to come out, I should make myself ${hl("flatter")}`,
        `${hl("to the ground")}.`,
      );
    }
    if (state.penguin) lines.push(...PENGUIN_DONE);
    // Ours: the two errands while they are still to do.
    else if (state.commotion) lines.push(`I should investigate a ${hl("commotion")} near the ${hl("northernmost tree")}`, "of the island.");
    if (state.crush) lines.push(...CRUSH_DONE);
    else if (state.girls) lines.push(`The crab would like more ${hl("girl leaders")}. I should look for`, "the crab he has in mind.");
    // Ours: enough leaders, and he has not yet asked for what is left.
    if (state.enoughLeaders && (state.penguin || !state.commotion) && (state.crush || !state.girls)) {
      lines.push(`I should see how the ${hl("practice")} is going.`);
    }
    return [...lines, ...wake()];
  }
  lines.push(...LEADERS_DONE, ...PENGUIN_DONE, ...CRUSH_DONE);
  if (stage < 55) return [...lines, `I should report back to the ${hl("crab")} playing the ${name}.`, ...wake()];
  // Ours, from here on.
  if (stage < 60) return [...lines, `The ${hl("crab")} is teaching me the ceremonial dance.`, ...wake()];
  if (stage < 63) return [...lines, ...done("The crab taught me the ceremonial dance."), `I should help the ${hl("crab")} with the ${hl("ceremony")}.`, ...wake()];
  return [
    ...lines,
    ...done("The crab taught me the ceremonial dance, and I helped the", "leaders with the ceremony. Then I woke up on the beach."),
    "",
    "<col=ff0000>QUEST COMPLETE!</col>",
  ];
};
