/**
 * The quest journal, line for line as the recording shows it at each stage. Ours, as the recording never opens the
 * journal there: the room of confusion's task, the line between two rooms and the finished journal's last lines.
 */
const { STAGE } = require("./Common.SoulsBane");

const mark = (text) => `<col=800000>${text}</col>`;

/** Each entry is struck through from its stage on. */
const DONE = [
  [STAGE.STARTED, "I spoke with Launa next to the rift and she told me about her", "lost Son."],
  [STAGE.RAGE, "I heard Tolna's voice say, 'Why should I, Tolna, be trapped in", "such a wretched place? Feel my ANGER!'"],
  [STAGE.RAGE_DONE, "I beat the anger beasts in the rift."],
  [STAGE.FEAR, "I heard Tolna's voice say, 'I'm trapped and it's so dark. I FEAR I", "may never escape this place. Mum, help me!'"],
  [STAGE.FEAR_DONE, "I defeated the fear beasts in the rift."],
  [STAGE.CONFUSION, "I heard Tolna's voice say, 'Where am I? How long have I been", "here? Am I still the person I once was? I hate my CONFUSION'."],
  [STAGE.CONFUSION_DONE, "I conquered the beasts of confusion."],
  [STAGE.HOPELESS, "I heard Tolna's voice say, 'What's the point? Why do I defy", "such HOPELESSNESS? No-one will ever help me'."],
  [STAGE.HOPELESS_DONE, "I overcame the emotion of hopelessness."],
  [STAGE.TOLNA, "I've discovered the physical form of Tolna, and his father."],
  [STAGE.TOLNA_HUMAN, "I fought Tolna and he appears to have returned to his human", "form."],
];

const NEXT_ROOM = `I should see where the ${mark("rift")} leads next.`;
const NOW = new Map([
  [STAGE.STARTED, `I should enter the ${mark("rift")} to find ${mark("Launa's Son, Tolna.")}`],
  [STAGE.RAGE, `I must conquer the ${mark("anger beasts")} in the ${mark("rift.")}`],
  [STAGE.RAGE_DONE, NEXT_ROOM],
  [STAGE.FEAR, `I must solve the ${mark("room of fear")} in the ${mark("rift.")}`],
  [STAGE.FEAR_DONE, NEXT_ROOM],
  [STAGE.CONFUSION, `I must solve the ${mark("room of confusion")} in the ${mark("rift.")}`],
  [STAGE.CONFUSION_DONE, NEXT_ROOM],
  [STAGE.HOPELESS, `I have to work through the ${mark("hopelessness")} of the ${mark("rift.")}`],
  [STAGE.HOPELESS_DONE, NEXT_ROOM],
  [STAGE.TOLNA, `If I fight ${mark("Tolna")}, maybe I can destroy his physical mutation.`],
  [STAGE.TOLNA_HUMAN, `I should talk with ${mark("Tolna")} and see if he is OK.`],
  [STAGE.RESCUED, `I should talk with ${mark("Tolna")} by the ${mark("rift.")}`],
]);

function buildJournal(stage) {
  if (stage < STAGE.STARTED) {
    return [
      `I can start this quest by speaking to ${mark("Launa")} at the ${mark("rift")} east`,
      `of ${mark("Varrock.")}`,
      "",
      `I will need a ${mark("rope")} and a weapon.`,
    ];
  }
  const done = DONE.filter(([from]) => stage >= from).flatMap(([, ...lines]) => lines.map((line) => `<str>${line}`));
  if (stage >= STAGE.COMPLETE) return [...done, "<str>I brought Tolna and his father back to Launa.", "", "<col=ff0000>QUEST COMPLETE!"];
  return [...done, NOW.get(stage)];
}

module.exports = buildJournal;
