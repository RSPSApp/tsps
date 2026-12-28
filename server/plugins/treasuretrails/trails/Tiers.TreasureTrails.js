"use strict";

// Per-tier rules. Step counts are from each tier's Wiki "Clue scroll (<tier>)" page, STASH
// costs from the Wiki "STASH" page; the difficulty is the cache clue-helper `difficulty` column.
// `digClueMessage`: digging up an easy or hard clue's next step says "another clue"; the other
// tiers keep "You've found a new clue!".
// `agentOnFirstStep`: a master trail's first step already sends its double agent (rsprox 1034 ticks 188-193,
// "0 steps", and 3929 ticks 261-456, a clue just out of its box); the Wiki ("Double agent") says a first step has none,
// which the other tiers keep.
// `kindFirst`: a master step's kind is rolled first, each as likely, and then a step of that kind (Mod Ash, 16 May 2024,
// https://x.com/JagexAsh/status/1791072390098657427: "Category is rolled first, then clue within that category. For
// master clues, the categories have equal weighting"; "other tiers handle that differently", but not how).
const META_PREFIX = "treasure-trails:";
const completedAttribute = tier => `${META_PREFIX}${tier.name}-completed`;

/** Puzzle image by the end of the clue's gameval name ("trail_clue_hard_riddle014", "trail_hard_anagram_exp9"). */
function imageByClue(groups) {
  return new Map(Object.entries(groups).flatMap(([image, clues]) => clues.map(clue => [clue, Number(image)])));
}

const TIERS = [
  { name: "easy", label: "Easy", difficulty: 1, length: [2, 4], stash: { level: 27, xp: 150, plank: "PLANK" },
    digClueMessage: "You've found another clue!" },
  { name: "medium", label: "Medium", difficulty: 2, length: [3, 5], stash: { level: 42, xp: 250, plank: "OAK_PLANK" },
    // Ordinary-world rev235 recordings 1063/1064/1067 use this fixed icon, not the next clue.
    uriClueDisplay: "trail_medium_emote_exp9", uriClueMessage: "You've been given a clue!" },
  // Puzzle images are interface 306's varp 261 values: hard's castle, tree and troll (Wiki "Puzzle box").
  { name: "hard", label: "Hard", difficulty: 3, length: [4, 6], stash: { level: 55, xp: 400, plank: "TEAK_PLANK" }, puzzleImages: [1, 2, 3],
    // Each hard box always holds the same picture. The Wiki ("Puzzle box") lists it by item id for all but anagram_exp15
    // and cipher_vm01, which are recorded. 13 of the 23 boxes are opened in the rsprox recordings, 185 times in all, each
    // with this picture. Not recorded, Wiki only: riddle017, 021, 025, 026, exp2, exp3, anagram_exp13, cipher007, 008, 009.
    puzzleImageByClue: imageByClue({
      1: ["riddle014", "riddle016", "riddle017", "riddle_exp1", "riddle_exp4", "anagram_exp11", "cipher007", "cipher008", "anagram_exp15"],
      2: ["riddle018", "riddle019", "riddle026", "riddle_exp2", "anagram_exp9", "cipher009", "cipher_vm01"],
      3: ["riddle020", "riddle021", "riddle025", "riddle_exp3", "anagram_exp13", "anagram_exp14", "cipher003"],
    }),
    digClueMessage: "You've found another clue!" },
  { name: "elite", label: "Elite", difficulty: 4, length: [5, 7], stash: { level: 77, xp: 600, plank: "MAHOGANY_PLANK" } },
  // Master's puzzle images are enum 1864's Zulrah, Cerberus, gnome child and Theatre of Blood, each
  // with its own box item. Its STASH units also take a gold leaf.
  { name: "master", label: "Master", difficulty: 5, length: [6, 8], stash: { level: 88, xp: 1500, plank: "MAHOGANY_PLANK", extra: [["GOLD_LEAF", 1]] },
    agentOnFirstStep: true, kindFirst: true,
    puzzleImages: [4, 5, 6, 9], puzzleBoxes: { 4: "trail_master_zulrah_puzzlebox", 5: "trail_master_cerberus_puzzlebox",
      6: "trail_master_gnomechild_puzzlebox", 9: "trail_master_tob_puzzlebox" } },
];

const byName = new Map(TIERS.map(tier => [tier.name, tier]));

function sharedCompletedCount(player) {
  const beginner = Number(player.getAttribute(completedAttribute({ name: "beginner" }))) || 0;
  return TIERS.reduce((sum, tier) => sum + (Number(player.getAttribute(completedAttribute(tier))) || 0), beginner);
}

/** "treasure-trails:trail-started" { player, tier }: a new clue's trail began, at no steps done. */
function trailStarted(api, player, tier) {
  if (player) api?.emitCustomEvent?.("treasure-trails:trail-started", { player, tier });
}

/** "treasure-trails:step-done" { player, tier, completed, casket }: a step was finished; `casket` when it ended the trail. */
function stepDone(api, player, tier, completed, casket) {
  api?.emitCustomEvent?.("treasure-trails:step-done", { player, tier, completed, casket });
}

/** Check steps' line: "1 step" (rsprox 1034, a master clue), "N steps" otherwise. */
function stepsLine(completed, tier) {
  return `You have completed ${completed} ${completed === 1 ? "step" : "steps"} on this ${tier} clue scroll.`;
}

module.exports = { TIERS, byName, META_PREFIX, completedAttribute, sharedCompletedCount, trailStarted, stepDone, stepsLine };
