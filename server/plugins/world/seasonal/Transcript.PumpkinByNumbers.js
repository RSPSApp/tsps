"use strict";

// The "2024 Halloween event" transcript (event-dialogues.json) as whole conversations. The Wiki writes much of it as
// "same as above", which is written out here, and ends most talks with the same three questions, which become one step.
const PAGE = "2024 Halloween event";
const SOURCE = require("../../../data/definitions/event-dialogues.json")[PAGE];
const { STAGE } = require("./Progress.PumpkinByNumbers");
const MARIKA = "talking-to-marika-talking-to-marika", CARVING = "carving-pumpkin", PLANTING = "planting-pumpkin", REUNION = "reuniting-with-a-loved-one";
const VARIANTS = Object.freeze({
  FIRST: "talking-to-marika", MET: MARIKA + "-before-making-the-initial-decision-to-help-her-or-not", DECLINED: MARIKA + "-after-declining-to-help",
  STARTED: MARIKA + "-after-starting-the-event", HARVESTING: MARIKA + "-again",
  THIEF: "harvesting-pumpkins-before-talking-to-marika", WRONG_PATCH: "picking-pumpkins-picking-the-incorrect-patches",
  HARVESTED: "picking-pumpkins-picking-all-16-patches", TOO_EARLY: CARVING + "-attempting-to-withdraw-from-the-storage-bin-before-talking-to-marika",
  PLAN: CARVING + "-talking-to-marika", EMPTY_HANDED: CARVING + "-talking-to-marika-again",
  UNCARVED: CARVING + "-talking-to-marika-again-with-an-uncarved-pumpkin-the-player-s-inventory",
  CARVED: CARVING + "-talking-to-marika-again-with-a-carved-pumpkin-the-player-s-inventory",
  LOST: CARVING + "-talking-to-marika-again-after-losing-the-carved-pumpkin", HEAD: CARVING + "-placing-head-on-scarecrow",
  CROWS: CARVING + "-talking-to-marika-after-the-crows-land-on-the-scarecrow", SEEDS: CARVING + "-talking-to-marika-after-pete-arrives-with-the-seeds",
  PLANT: CARVING + "-talking-to-marika-before-planting-the-seeds", WRONG_SEED: PLANTING + "-placing-the-incorrect-seed",
  SEEDLING: PLANTING + "-attempting-to-pick-a-seedling", PLANTED: PLANTING + "-placing-all-16-pumpkins",
  AFTER_PLANTING: PLANTING + "-talking-to-marika-after-planting-the-seeds", GROWN: PLANTING + "-talking-to-marika-after-the-pumpkins-grow",
  SOUND: PLANTING + "-talking-to-marika-after-the-sound-plays", REUNION, READY: REUNION + "-talking-to-marika-before-getting-the-rewards",
  COMPLETE: REUNION + "-talking-to-marika-after-getting-the-rewards",
});
/** The one-message variants. */
const MESSAGES = Object.freeze({
  HARVEST: "picking-pumpkins-picking-a-correct-pumpkin", NOT_NOW: "picking-pumpkins-attempting-to-plant-in-an-empty-pumpkin-patch-at-the-wrong-time",
  NO_SEEDS: PLANTING + "-attempting-to-plant-a-pumpkin-without-the-seeds",
});
/** Steps of this module's own: the three questions, and a break that keeps two conditions apart. */
const TOPICS = "marika-topics", BREAK = "break";
const step = id => ({ type: "action", id, text: "" });

const words = row => row.player ?? row.text ?? "";
function indexOf(steps, start) {
  const index = steps.findIndex(row => row.id === start || words(row).startsWith(start));
  if (index < 0) throw new Error("Missing Halloween 2024 transcript step " + start);
  return index;
}
const from = (steps, start) => steps.slice(indexOf(steps, start));
const menu = steps => steps.find(row => row.type === "choice").options;
const option = (steps, index) => menu(steps)[index].steps;

const variant = name => SOURCE.variants[name];
/** Marika's story up to her question, and the answers to it. */
const story = () => option(variant(VARIANTS.FIRST), 0);
const answer = index => option(story(), index);
const mew = index => option(variant(VARIANTS.PLANTED), index);
/** What each "same as above" stands for, by its step id. */
const ABOVE = {
  pUjo7g: () => from(story(), "There are crows around here"), "5r_eck": () => answer(0), qHsxwo: () => answer(1),
  "25JKtb": () => from(answer(0), "If they have their ways"), OXJ5K_: () => from(variant(VARIANTS.HEAD), "Unfortunately, no."),
  "1Q7GkG": () => from(variant(VARIANTS.HEAD), "QaifDr"), OYU1BX: () => from(variant(VARIANTS.PLANTED), "Now we just need the pumpkins to grow."),
  VcY7kJ: () => mew(0), rZknqR: () => mew(1), NVdCwT: () => from(variant(VARIANTS.REUNION), "YN3fUS"),
};

/** The words of rsprox.net 1686 (ticks 597 and 803) where the Wiki's transcript has others. */
const RECORDED = new Map([
  ["Could he make an exception for me? I'd love to have bank notes delivered straight to me!",
    "Could he make an exception for me? I'd love to have seeds and bank notes delivered straight to me!"],
  ["Perfect! First, you won't need those seeds anymore. Let me take them back..", "Perfect! First, you won't need those seeds anymore. Let me take them back."],
]);

/** Steps with every call and jump written out, no overhead lines (the scenes say those) and each condition on its own. */
function written(steps) {
  return steps.flatMap(row => {
    if (row.presentation === "overhead") return [];
    if (row.type === "call") return written(SOURCE.branches[row.branch]);
    if (row.type === "jump") {
      if (row.steps) return written(row.steps);
      if (row.reference === "continue") return [];
      if (row.reference === "other") return [step(TOPICS)];
      return written(ABOVE[row.id]());
    }
    if (row.type === "choice" && row.options.some(({ text }) => text === "Cancel.")) return [step(TOPICS)];
    const copy = { ...row }, recorded = RECORDED.get(words(row));
    if (recorded) copy[row.player ? "player" : "text"] = recorded;
    if (row.steps) copy.steps = written(row.steps);
    if (row.options) copy.options = row.options.map(choice => ({ ...choice, steps: written(choice.steps ?? []) }));
    return row.type === "condition" ? [step(BREAK), copy, step(BREAK)] : [copy];
  });
}
const conversations = new Map();
function conversation(name) {
  if (!conversations.has(name)) conversations.set(name, written(variant(name)));
  return conversations.get(name);
}

/** Marika's three questions. Until the event has started, the first ends in hers: will you help? */
function topics(started) {
  const [pumpkins, lovedOne, cabbages, cancel] = answer(0).find(row => row.type === "choice").options;
  const told = option(variant(VARIANTS.FIRST), 1).slice(2), whole = written(told);
  const answers = started ? [...whole.slice(0, indexOf(whole, "There's just one problem.")), step(TOPICS)] : whole;
  return [{
    type: "choice",
    options: [
      { text: pumpkins.text, steps: answers }, { text: lovedOne.text, steps: written(lovedOne.steps) },
      { text: cabbages.text, steps: written(cabbages.steps) }, { text: cancel.text, steps: [{ type: "end" }] },
    ],
  }];
}

const TALKS = new Map([
  [STAGE.NEW, VARIANTS.FIRST], [STAGE.MET, VARIANTS.MET], [STAGE.DECLINED, VARIANTS.DECLINED], [STAGE.STARTED, VARIANTS.STARTED],
  [STAGE.HARVESTING, VARIANTS.HARVESTING], [STAGE.HARVESTED, VARIANTS.PLAN], [STAGE.HEAD, VARIANTS.HEAD],
  [STAGE.CROWS, VARIANTS.CROWS], [STAGE.SEEDLESS, VARIANTS.CROWS], [STAGE.PETE, VARIANTS.CROWS], [STAGE.SEEDS, VARIANTS.SEEDS],
  [STAGE.PLANTING, VARIANTS.PLANT], [STAGE.PLANTED, VARIANTS.AFTER_PLANTING], [STAGE.GROWN, VARIANTS.GROWN], [STAGE.REWARDS, VARIANTS.SOUND],
  [STAGE.REUNITED, VARIANTS.REUNION], [STAGE.READY, VARIANTS.READY], [STAGE.COMPLETE, VARIANTS.COMPLETE],
]);
/** What Marika says at a stage: the variant's name and its steps. `pumpkin` is "carved", "uncarved" or null in the pack. */
function talk(stage, pumpkin) {
  if (stage === STAGE.CARVING || stage === STAGE.CARVED) {
    const name = pumpkin === "carved" ? VARIANTS.CARVED : pumpkin === "uncarved" ? VARIANTS.UNCARVED : stage === STAGE.CARVED ? VARIANTS.LOST : VARIANTS.EMPTY_HANDED;
    return { variant: name, steps: conversation(name) };
  }
  const name = TALKS.get(stage), steps = conversation(name);
  // The cat has gone: she starts with what came of it.
  return { variant: name, steps: stage === STAGE.REUNITED ? from(steps, "[player name]! It WAS them!") : steps };
}
/** The yes-or-no answer to the sound is followed by the scene with the cat. */
const reunion = () => conversation(VARIANTS.REUNION);
const message = name => SOURCE.variants[name][0].text;

module.exports = { PAGE, SOURCE, VARIANTS, MESSAGES, TOPICS, BREAK, conversation, topics, talk, reunion, message };
