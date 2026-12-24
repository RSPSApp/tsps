"use strict";

/**
 * Barbarian Training in the quest list: its journal, and the stage read from the sections Otto teaches (cache quest
 * table row 3451: a miniquest without quest points, brut_miniquest 9613, complete at 10). Nothing is saved for it here:
 * the sections' own saved stages are the only state, so an older character shows what it has really done.
 */
const NAME = "Barbarian Training";
const KEY = "barbarian_training";
const VARBIT = 9613;
const COMPLETE = 10;
const TASKED = 1;
const DONE = 2;
const TOLD = 3;

const NAVY = "<col=000080>";
const MAROON = "<col=800000>";
const HAS_TASKED = `${MAROON}Otto${NAVY} has tasked me with learning how to `;

/**
 * The sections in the journal's order, with each one's lines as live wraps them: tasked, done but not told, told.
 * From rsprox 237/01149, 227/910394 and 224/01533, the newest where they wrap a line differently. No recording shows
 * the lines marked "ours"; they follow the others' pattern.
 */
const SECTIONS = [
  { key: "harpoon",
    tasked: [`${HAS_TASKED}${MAROON}fish with my hands${NAVY}.`],
    done: [`${NAVY}I've managed to ${MAROON}fish with my hands${NAVY}! I should let ${MAROON}Otto ${NAVY}know`, `${NAVY}about this.`],
    told: "I managed to fish with my hands!" },
  { key: "spear",
    tasked: [`${HAS_TASKED}${MAROON}smith spears${NAVY}.`],
    done: [`${NAVY}I've managed to ${MAROON}smith a spear${NAVY}! I should let ${MAROON}Otto${NAVY} know about this.`], // ours
    told: "I managed to smith a spear!" },
  { key: "hasta",
    tasked: [`${HAS_TASKED}${MAROON}create hastae${NAVY}.`], // ours
    done: [`${NAVY}I've managed to ${MAROON}create a hasta${NAVY}! I should let ${MAROON}Otto${NAVY} know about this.`], // ours
    told: "I managed to create a hasta!" },
  { key: "fishingRod",
    tasked: [`${HAS_TASKED}${MAROON}fish with a new type`, `${MAROON}of rod${NAVY}.`],
    done: [`${NAVY}I've managed to catch a ${MAROON}fish with the new rod${NAVY}! I should let ${MAROON}Otto${NAVY}`, `${NAVY}know about this.`],
    told: "I managed to catch a fish with the new rod!" },
  { key: "herblore",
    tasked: [`${HAS_TASKED}make a ${MAROON}new type of`, `${MAROON}potion${NAVY}.`],
    done: [`${NAVY}I've managed to make a ${MAROON}new type of potion${NAVY}! I should let`, `${NAVY}${MAROON}Otto${NAVY} know about this.`],
    told: "I managed to create a new potion!" },
  { key: "firemaking",
    tasked: [`${HAS_TASKED}${MAROON}light a fire with a bow${NAVY}.`],
    done: [`${NAVY}I've managed to ${MAROON}light a fire with a bow${NAVY}! I should let ${MAROON}Otto${NAVY} know`, `${NAVY}about this.`], // ours
    told: "I managed to light a fire with a bow!" },
  { key: "pyreShips",
    tasked: [`${HAS_TASKED}${MAROON}create pyre ships${NAVY}.`],
    done: [`${NAVY}I've managed to ${MAROON}create a pyre ship${NAVY}! I should let ${MAROON}Otto${NAVY} know`, `${NAVY}about this.`],
    told: "I managed to create a pyre ship!" },
  { key: "planting",
    tasked: [`${HAS_TASKED}${MAROON}plant a seed with my`, `${MAROON}fists${NAVY}.`],
    done: [`${NAVY}I've managed to ${MAROON}plant a seed with my fists${NAVY}! I should let`, `${NAVY}${MAROON}Otto${NAVY} know about this.`],
    told: "I managed to plant a seed with my fists!" },
  { key: "smashing",
    tasked: [`${HAS_TASKED}${MAROON}smash pots after`, `${MAROON}planting trees${NAVY}.`],
    done: [`${NAVY}I've managed to ${MAROON}smash a pot after planting a tree${NAVY}! I should let`, `${NAVY}${MAROON}Otto${NAVY} know about this.`], // ours
    told: "I managed to smash a pot after planting a tree!" }, // ours
];
const STILL_MORE = [
  `${MAROON}Otto ${NAVY}still has more training for me. I should go and talk to him`,
  `${NAVY}north west of ${MAROON}Baxtorian Falls${NAVY}.`,
];

/** What Otto has been told of struck through, then what is ready to tell, then what he has asked for. */
function journal(stages) {
  const at = (stage) => SECTIONS.filter((section) => stages[section.key] === stage);
  const told = at(TOLD).map((section) => `<str>${section.told}`);
  const open = [...at(DONE).flatMap((section) => section.done), ...at(TASKED).flatMap((section) => section.tasked)];
  if (open.length) return [...told, ...open];
  const gap = told.length ? [""] : [];
  if (told.length === SECTIONS.length) return [...told, ...gap, "<col=ff0000>MINIQUEST COMPLETE!"];
  return [...told, ...gap, ...STILL_MORE];
}

/** The order Otto teaches in, for a stage set by hand (::quest): stage n has the first n - 1 told. */
const TAUGHT = ["fishingRod", "harpoon", "firemaking", "pyreShips", "herblore", "spear", "hasta", "planting", "smashing"];

/**
 * `sections`: read(player) gives each section's stage by key, stage(player) gives brut_miniquest, and
 * write(player, stages, introduced) saves them all.
 */
function register(api, sections) {
  return require("../../quests/QuestRuntime").registerQuest(api, {
    key: KEY,
    name: NAME,
    varbitId: VARBIT,
    startedValue: 1,
    completionValue: COMPLETE,
    questPoints: 0,
    otherRewards: ["Otto's barbarian techniques"],
    journalAsSent: true,
    buildJournal: (player) => (sections.stage(player) === 0 ? [] : journal(sections.read(player))),
    readStage: sections.stage,
    writeStage(player, value) {
      const told = Math.max(0, Math.min(value, COMPLETE) - 1);
      sections.write(player, Object.fromEntries(TAUGHT.map((key, index) => [key, index < told ? TOLD : 0])), value > 0);
    },
  });
}

module.exports = { register, journal, NAME, KEY, VARBIT, COMPLETE };
