"use strict";

// The quests the quest script plays, as a player would: what to buy, whom to talk to and which
// answers to choose, what to kill and what to pick up. A step is done when its own check says so
// (the items are in the bag, the quest says it is complete), never by editing the quest.
//
//   buy     { items: [[name, amount]] }          at the Grand Exchange, the guide price
//   talk    { npc, at: [x, y, z], prefer: [...] }  walk there, talk, answer with the first phrase it can
//   kill    { npcs: /pattern/, at, pickup }      fight the nearest until the item drops
//   object  { object, option, at }               use an object
//   have    items the step needs (to know when a talk is worth walking to)

const QUESTS = {
  cooks_assistant: {
    name: "Cook's Assistant",
    steps: [
      { type: "buy", items: [["Egg", 1], ["Bucket of milk", 1], ["Pot of flour", 1]] },
      { type: "talk", npc: "Cook", at: [3208, 3214, 0], prefer: ["what's wrong", "i'll get right on it", "yes", "i've got"] },
    ],
  },
  sheep_shearer: {
    name: "Sheep Shearer",
    steps: [
      { type: "buy", items: [["Ball of wool", 20]] },
      { type: "talk", npc: "Fred the Farmer", at: [3189, 3273, 0], prefer: ["i'm looking for a quest", "yes, okay", "yes", "i have", "i've got"] },
    ],
  },
  imp_catcher: {
    name: "Imp Catcher",
    steps: [
      { type: "buy", items: [["Red bead", 1], ["Yellow bead", 1], ["Black bead", 1], ["White bead", 1]] },
      { type: "talk", npc: "Wizard Mizgog", at: [3103, 3163, 2], prefer: ["give me a quest", "yes", "i've got", "i have"] },
    ],
  },
  dorics_quest: {
    name: "Doric's Quest",
    steps: [
      { type: "buy", items: [["Clay", 6], ["Copper ore", 4], ["Iron ore", 2]] },
      { type: "talk", npc: "Doric", at: [2951, 3450, 0], prefer: ["i wanted to use your anvils", "yes, i will get you", "yes", "i have", "i've got"] },
    ],
  },
  witchs_potion: {
    name: "Witch's Potion",
    steps: [
      { type: "buy", items: [["Onion", 1], ["Burnt meat", 1], ["Eye of newt", 1]] },
      { type: "talk", npc: "Hetty", at: [2968, 3205, 0], prefer: ["i am in search of a quest", "quest", "yes", "i've got"] },
      { type: "kill", npcs: "^rat$", at: [2931, 3248, 0], pickup: "Rat's tail" },
      { type: "talk", npc: "Hetty", at: [2968, 3205, 0], prefer: ["i've got", "yes", "ok"] },
      { type: "object", object: "Cauldron", option: "Drink From", at: [2967, 3205, 0] },
    ],
  },
  rune_mysteries: {
    name: "Rune Mysteries",
    steps: [
      { type: "talk", npc: "Duke Horacio", at: [3212, 3220, 1], prefer: ["have you any quests", "yes"] },
      { type: "talk", npc: "Archmage Sedridor", at: [3103, 9571, 0], prefer: ["i'm looking for the head wizard", "okay, here you are", "ok, here you are", "go ahead", "yes, certainly", "yes"] },
      { type: "talk", npc: "Aubury", at: [3253, 3402, 0], prefer: ["i've been sent here with a package", "i have been sent here with a package", "package for you"] },
      { type: "talk", npc: "Archmage Sedridor", at: [3103, 9571, 0], prefer: ["yes", "ok"] },
    ],
  },
};

/** The phrases a dialogue answers with when no preferred one is on offer: agree, never leave. */
const GENERIC_YES = ["i'm looking for a quest", "give me a quest", "what's wrong", "can i help", "i'll help", "yes, i'll", "yes", "i will", "i've got", "i have", "here you go", "okay", "ok", "sure", "of course"];
const GENERIC_NO = ["no", "goodbye", "not right now", "nevermind", "never mind", "no thanks", "i'm busy", "bye"];

/** The index of the option to choose among a dialogue's `options` (texts), or -1 when none is fit. */
function chooseOption(options, prefer = []) {
  const texts = options.map((text) => String(text).toLowerCase());
  for (const phrase of [...prefer, ...GENERIC_YES]) {
    const found = texts.findIndex((text) => text.includes(phrase));
    if (found >= 0) return found;
  }
  const safe = texts.findIndex((text) => !GENERIC_NO.some((no) => text === no || text.startsWith(`${no} `)));
  return safe;
}

module.exports = { QUESTS, chooseOption };
