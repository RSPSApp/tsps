/**
 * Death to the Dorgeshuun's journal, as a recording's journal was read at five points of the quest: what is done
 * stays, struck through, and the line for what comes next is added below it.
 *
 * The page before the quest and four later lines are ours, the latter each marked: the recording never opened the journal between their steps.
 */
const { STAGE, BIT } = require("./Script.DeathToTheDorgeshuun");

const red = (text) => `<col=800000>${text}</col>`;

const AGREED = ["I spoke to Mistag and agreed to help a Dorgeshuun agent spy", "on the HAM group."];
const ROBES = ["I fetched two sets of HAM robes and gave one of them to", "Zanik so that we could go to the HAM cave in disguise."];
const TOUR = [`${red("Zanik")} has asked me to take her on a tour of ${red("Lumbridge")}. She is`, "the first cave goblin to visit the surface."];
const MARK_PROMISED = [
  `Zanik has a ${red("strange mark")} on her forehead. She promised to`, "tell me about it when I have taken her on the tour of", "Lumbridge.",
];
const STOPS = [
  [BIT.SUN, ["Zanik was amazed when she saw the sun for the first time."]],
  [BIT.DUKE, ["Zanik spoke to Duke Horacio and gave him the Dorgeshuun", "headman's regards."]],
  [BIT.COMMON, ["The ordinary Lumbridge citizens were rather prejudiced", "against Zanik."]],
  [BIT.SHOP, ["Zanik was fascinated by wooden tools in the general store,", "and bought some as souvenirs."]],
  [BIT.AERECK, ["Father Aereck told Zanik about the gods. The Dorgeshuun fear", "and hate the gods but Zanik is trying to keep an open mind."]],
  [BIT.GOBLIN, ["Zanik talked to an ordinary goblin and was horrified at how", "violent their culture is."]],
];
const MARK = [
  "Zanik told me that the mark on her forehead appeared once", "when she drank the Tears of Guthix. Juna told her that one",
  "day it would glow and then Zanik should return to Juna.",
];
const HAM_CAVE = ["Zanik asked me to take her to the HAM cave so we can see if", "they are plotting anything against the Dorgeshuun."];
const TRAPDOOR = [
  `Zanik has noticed a ${red("hidden trapdoor")} in the HAM lair. She`, "thinks the room where the senior HAM members make their",
  "plans will be down there somewhere.",
];
const CAUGHT = [
  "Zanik and I found the HAM meeting room and listened outside,", "but then we were caught! I woke up in the HAM prison cell but",
  "there was no sign of Zanik.",
];
const FIND_ZANIK = [`I should find out what has happened to ${red("Zanik")}.`];
const BODY = ["I found Zanik's dead body outside the HAM cave."];
const TO_JUNA = [`I should take Zanik's body to ${red("Juna")}.`]; // ours
const BROUGHT = ["I brought Zanik's body to Juna."];
const COLLECT = [`Juna said that Zanik could be resurrected if I collected some`, `of the ${red("Tears of Guthix")}.`]; // ours, from the done line
const REVIVED = [
  "Juna said that Zanik could be resurrected if I collected some", "of the Tears of Guthix. I collected the tears and Zanik came", "back to life!",
];
const TOLD = [
  "Zanik told me what she heard in the HAM meeting. Sigmund was", "planning to break through the bed of the River Lum and flood", "the Dorgeshuun city!",
];
const GET_IN = [`I need to find a way for me and Zanik to get into ${red("Lumbridge")}`, `${red("water mill cellar")} so we can foil Sigmund's plan.`];
const CRATE = ["I hid Zanik in a crate and carried her down into the water mill", "cellar."];
const DEFEAT = [`Now we need to defeat ${red("Sigmund")}.`]; // ours
const DEFEATED = ["Zanik and I defeated Sigmund but he managed to escape", "using a ring of life."];
const SMASH = [`Now we should smash the ${red("drilling machine")}.`]; // ours
const SMASHED = ["Zanik and I smashed Sigmund's drilling machine so that he", "could not use it to flood the city."];
const GO_HOME = [`Now I should take Zanik back to the ${red("Dorgeshuun mines")} by`, "taking the tunnel south from the water mill basement."];

const struck = (lines) => lines.map((line) => `<str>${line.replace(/<\/?col(=\w+)?>/g, "")}</str>`);

/** The seven pieces in the journal's order, with the line for having two of each. */
const PIECES = [
  ["HOOD", "I have two HAM hoods."], ["SHIRT", "I have two HAM shirts."], ["CLOAK", "I have two HAM cloaks."], ["ROBE", "I have two HAM robes."],
  ["GLOVES", "I have two pairs of HAM gloves."], ["BOOTS", "I have two pairs of HAM boots."], ["LOGO", "I have two HAM logos."],
];

function createJournal(ctx) {
  const before = [
    `I can start this quest by talking to ${red("Mistag")} in`, `the ${red("Dorgeshuun mines")} beneath Lumbridge.`, "",
    `I must have completed ${red("The Lost Tribe")} and have level 23`, `${red("Agility")} and level 23 ${red("Thieving")}.`,
  ];

  function robes(player) {
    const owned = PIECES.filter(([piece]) => ctx.hamPieces(player, piece) >= 2).map(([, line]) => line);
    return [
      ...struck(AGREED),
      `I need to get two sets of ${red("HAM robes")}, one for me and one for`, "the Dorgeshuun agent.",
      ...struck(owned),
      `Once I have them, I should speak to the ${red("Dorgeshuun agent")}`, `who is waiting for me in ${red("Lumbridge Castle cellar")}.`,
    ];
  }

  return function buildJournal(player) {
    const stage = ctx.stage(player);
    if (stage <= 0) return before;
    if (stage === STAGE.STARTED) return robes(player);
    const stops = STOPS.filter(([bit]) => ctx.hasBit(player, bit) || stage > STAGE.TOURING).flatMap(([, lines]) => lines);
    const start = [...struck(AGREED), ...struck(ROBES)];
    if (stage === STAGE.TOURING) return [...start, ...TOUR, ...struck(stops), ...MARK_PROMISED];
    const lines = [...start, ...struck(TOUR), ...struck(stops), ...struck(MARK)];
    /** The steps after the tour: from which stage each is done, what it then reads, and what it reads until then. */
    const steps = [
      [STAGE.TRAPDOOR, HAM_CAVE, HAM_CAVE],
      [STAGE.CAUGHT, TRAPDOOR, TRAPDOOR],
      [STAGE.BODY, CAUGHT, [...struck(CAUGHT), ...FIND_ZANIK]],
      [STAGE.TEARS, [...BODY, ...BROUGHT], [...struck(BODY), ...TO_JUNA]],
      [STAGE.REVIVED, REVIVED, COLLECT],
      [STAGE.MILL, [...TOLD, ...CRATE], ctx.hasBit(player, BIT.IN_MILL)
        ? [...struck(TOLD), ...struck(CRATE), ...DEFEAT] : [...struck(TOLD), ...GET_IN]],
      [STAGE.SIGMUND_DEFEATED, DEFEATED, DEFEAT],
      [STAGE.MACHINE_SMASHED, SMASHED, SMASH],
      [STAGE.COMPLETE, [], GO_HOME],
    ];
    for (const [done, text, next] of steps) {
      if (stage < done) return [...lines, ...next];
      lines.push(...struck(text));
    }
    return [...lines, "", "<col=ff0000>QUEST COMPLETE!</col>"];
  };
}

module.exports = { createJournal, PIECES };
