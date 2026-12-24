"use strict";

// Clue NPCs speak their own Wiki transcript (npc-dialogues.json, read through NpcDialogues'
// "npc-dialogue:start" with a `select` that only captures the steps). The trail decides what
// happens; the transcript supplies the words, with the wording most transcripts share as a fallback.
// The transcripts name the "talk again with the scroll" variant several ways.
// Master's light-or-puzzle-box NPCs add their own names for it, some with no tier in them.
const PUZZLE_HOLDING_SUFFIXES = ["while-holding-the-puzzle-box", "when-holding-the-puzzle-box", "talking-again-while-holding-the-puzzle-box",
  "talking-while-holding-the-puzzle-box",
  "while-holding-the-light-or-puzzle-box", "talking-while-holding-the-light-or-puzzle-box", "while-holding-the-light-puzzle-box",
  "talking-again", "with-inventory-space-available-talking-again"];
const UNTIERED_PUZZLE_HOLDING = ["treasure-trails-while-holding-the-puzzle-box", "treasure-trails-when-talked-to-again",
  "treasure-trails-talking-again-while-holding-the-light-or-puzzle-box", "treasure-trails-talking-again"];
const AGAIN_SUFFIXES = ["when-talked-to-again", "when-spoken-to-again", "talking-again", "spoken-to-again", "talked-to-again",
  "talked-to-when-talked-to-again", "speaking-to-him-again-with-the-challenge-scroll-in-the-inventory", "answering-the-clue", "solving-the-challenge",
  "answering-the-challenge-scroll", "when-holding-the-scroll", "while-holding-the-challenge-scroll", "talking-to-him-again",
  "talking-again-while-holdiing-the-challenge-scroll"];
const UNTIERED_AGAIN = ["when-talked-to-again", "when-talked-to-when-talked-to-again", "when-spoken-to-again", "talking-to-him-again",
  "talking-to-her-with-the-challenge-scroll", "tree-gnome-village-tree-hard-when-spoken-to-again"].map(suffix => `treasure-trails-${suffix}`);
// The first talk. Some transcripts name no tier.
const FIRST_SUFFIXES = ["", "-receiving-a-challenge-scroll", "-getting-the-challenge"];
const UNTIERED_FIRST = ["treasure-trails", "treasure-trails-when-talked-to", "standard-dialogue-treasure-trails", "clue-scroll",
  "treasure-trails-tree-gnome-village-tree-hard"];
// Elite: the talk with the answered challenge scroll.
const ANSWERED = ["elite-after-solving-the-challenge-scroll", "elite-after-answering-correctly", "elite-when-given-the-correct-answer",
  "elite-when-talked-to-with-a-completed-challenge-scroll", "after-solving-the-challenge-scroll", "after-answering-correctly"]
  .map(suffix => `treasure-trails-${suffix}`);
// The Wiki's words where every recording has others (rsprox 227/00559 tick 2262).
const LIVE_WORDS = new Map([["The examiner gives you another clue scroll!", "The examiner has given you another clue scroll!"]]);
// Live captures (rsprox.net) of puzzle boxes, light boxes and elite challenge scrolls.
const SOLVED = "Well done, hand this back!";
const ALREADY_SOLVED = "You've already solved this challenge! Go hand it back.";
let api;
let core;

function attach(pluginApi) {
  api = pluginApi;
  core = api.core;
}

/** The steps of one variant of the NPC's transcript, or null when it has none. */
function transcript(player, npc, npcId, variant) {
  let found = null;
  // `exact`: an NPC without this variant has nothing to say here, not its everyday chat.
  api.emitCustomEvent("npc-dialogue:start", { player, npc, npcId, variant, exact: true, handled: false,
    select: steps => { found = steps; return []; } });
  return Array.isArray(found) && found.length ? found : null;
}

/** The first of `variants` the NPC's transcript has. */
function firstTranscript(player, npc, npcId, variants) {
  for (const variant of variants) {
    const steps = transcript(player, npc, npcId, variant);
    if (steps) return steps;
  }
  return null;
}

function againTranscript(player, npc, npcId, tier) {
  return firstTranscript(player, npc, npcId, [...AGAIN_SUFFIXES.map(suffix => `treasure-trails-${tier}-${suffix}`), ...UNTIERED_AGAIN]);
}

/** What the NPC says to a player who comes with the clue. */
function firstTalkTranscript(player, npc, npcId, tier) {
  return firstTranscript(player, npc, npcId, [...FIRST_SUFFIXES.map(suffix => `treasure-trails-${tier}${suffix}`), ...UNTIERED_FIRST]);
}

/** What an elite NPC says to a player whose challenge scroll is answered. */
function answeredTranscript(player, npc, npcId) {
  return firstTranscript(player, npc, npcId, ANSWERED);
}

/** Spoken lines up to the first action, message, condition or end; a random step picks one option. */
function lines(steps, random = Math.random, npcName) {
  const spoken = [];
  for (const step of steps ?? []) {
    if (typeof step.npc === "string") spoken.push({ npc: step.npc });
    else if (typeof step.player === "string") spoken.push({ player: step.player });
    else if (step.type === "line" && typeof step.text === "string") {
      if (/^player$/i.test(step.speaker ?? "")) spoken.push({ player: step.text });
      else if (!step.speaker || !npcName || step.speaker === npcName) spoken.push({ npc: step.text });
      else break;
    }
    else if (step.type === "random" && step.options?.length) {
      spoken.push(...lines(step.options[Math.floor(random() * step.options.length)].steps, random, npcName));
      break;
    } else break;
  }
  return spoken;
}

/** A hand-over's spoken lines around its receive action and message, up to a condition or end. */
function speech(steps, random = Math.random) {
  const spoken = [];
  for (const step of steps ?? []) {
    if (typeof step.npc === "string") spoken.push({ npc: step.npc });
    else if (typeof step.player === "string") spoken.push({ player: step.player });
    else if (step.type === "line" && typeof step.text === "string") spoken.push({ npc: step.text });
    else if (step.type === "random" && step.options?.length) spoken.push(...lines(step.options[Math.floor(random() * step.options.length)].steps, random));
    else if (step.type !== "action" && step.type !== "message") break;
  }
  return spoken;
}

/** The words of a hand-over written as "When given another clue scroll:" / "a reward casket:" branches. */
function rewardSpeech(steps, casket) {
  const wanted = casket ? /casket/i : /clue scroll/i;
  const said = speech(branch(steps, text => wanted.test(text)));
  // Most casket branches only point back to the clue branch's words.
  return said.length || !casket ? said : rewardSpeech(steps, false);
}

/**
 * The NPC's words with a puzzle box in hand, solved or not: its own "having solved" /
 * "without having solved" variant, or the matching branch of a "holding the puzzle box" one.
 */
function puzzleTranscript(player, npc, npcId, tier, solved) {
  const having = solved ? "having" : "without-having";
  const own = firstTranscript(player, npc, npcId, ["when-talked-to", "if-talked-to", "when-spoken-to-again"]
    .map(talk => `treasure-trails-${tier}-${talk}-${having}-solved-the-puzzle-box`));
  if (own) return own;
  const holding = firstTranscript(player, npc, npcId, [...PUZZLE_HOLDING_SUFFIXES.map(suffix => `treasure-trails-${tier}-${suffix}`), ...UNTIERED_PUZZLE_HOLDING]);
  const about = wanted => text => /solved/i.test(text) && /\b(?:not|without)\b/i.test(text) !== wanted;
  const found = branch(holding, about(solved));
  if (found || !solved) return found;
  // Arnold Lydspor and Captain Bruce: the solved words simply follow the unsolved branch.
  const unsolved = (holding ?? []).findIndex(step => step.type === "condition" && about(false)(step.text ?? ""));
  return unsolved < 0 ? null : holding.slice(unsolved + 1);
}

function branch(steps, test) {
  return (steps ?? []).find(step => step.type === "condition" && test(step.text ?? ""))?.steps ?? null;
}

const wrongBranch = steps => branch(steps, text => /wrong|incorrect/i.test(text));
const correctBranch = steps => branch(steps, text => /correct/i.test(text) && !/incorrect/i.test(text));

/**
 * The hand-over message for a clue or (with `casket`) a casket: "[a/b]" choices resolved, and
 * nested "another clue scroll" / "casket" conditions followed only on the matching side.
 */
function message(steps, casket = false) {
  for (const step of steps ?? []) {
    if (step.type === "message" && typeof step.text === "string") {
      const words = (LIVE_WORDS.get(step.text) ?? step.text).replace(/\[([^\]/]+)\/([^\]]+)\]/g, (_, a, b) => casket ? b : a)
        // King Awowogei's has no brackets.
        .replace("another clue scroll/a casket", casket ? "a casket" : "another clue scroll");
      // Lammy Langle and Brambickle: only the next clue's message is written down.
      if (casket && /\banother clue scroll\b/i.test(words)) continue;
      return words;
    }
    if (step.type === "condition" && (/casket/i.test(step.text ?? "") ? !casket : /clue scroll/i.test(step.text ?? "") && casket)) continue;
    const nested = message(step.steps, casket);
    if (nested) return nested;
  }
  return null;
}

// The transcripts' name placeholder, as NpcDialogues fills it ("Thanks [player name]!").
const PLAYER_NAME = /\[(?:player name|playername|player)(\.?)\]|<player name>/gi;
// Falo's "[Fremennik name]": The Fremennik Trials' name ("fremennik-trials:name"), else the player's name.
const FREMENNIK_NAME = /\[Fremennik name(\.?)\]/gi;

function named(text, player) {
  const name = player.getDisplayName?.();
  const request = { player, name: null };
  api?.emitCustomEvent?.("fremennik-trials:name", request);
  const fremennik = request.name ?? name;
  let out = String(text);
  if (fremennik) out = out.replace(FREMENNIK_NAME, (_, period) => `${fremennik}${period ?? ""}`);
  if (name) out = out.replace(PLAYER_NAME, (_, period) => `${name}${period ?? ""}`);
  // "Thanks [mister/miss]!" (Wilough), as in any other talk.
  return require("../../npcs/NpcDialogues.plugin").formatPlayerText(out, player);
}

/** Plays spoken lines, then `onEnd` (if any) once the player has continued past them. A line's `animation` is its NPC's chathead sequence. */
function play(player, npcId, spoken, onEnd) {
  // A dialogue of only an action never shows, so its action would never run.
  if (!spoken.length) { onEnd?.(); return; }
  const chain = new core.DialogueChainBuilder();
  spoken.forEach((line, index) => chain.add(line.player != null ? new core.PlayerDialogue(index, named(line.player, player)) :
    new core.NpcDialogue(index, npcId, named(line.npc, player), undefined, line.animation)));
  if (onEnd) chain.add(new core.ActionDialogue(spoken.length, { execute: onEnd }));
  chain.add(new core.EndDialogue(spoken.length + 1));
  player.getDialogueManager().startDialogues(chain);
}

/**
 * Lines, then an item box of what was given, then more lines: an NPC handing something over mid-speech
 * (master's torn parts: "Here you go.", the part, then their compliment). `give` runs with the last line
 * before the box (rsprox 3929 ticks 1974 and 2183, 3931 ticks 138, 3088 and 3175); when it returns false, nothing
 * was given and the talk ends. A line's `animation` is its chathead's.
 */
function playHandOver(player, npcId, before, give, itemId, text, after = []) {
  const chain = new core.DialogueChainBuilder();
  let index = 0;
  const say = line => chain.add(line.player != null ? new core.PlayerDialogue(index++, named(line.player, player)) :
    new core.NpcDialogue(index++, npcId, named(line.npc, player), undefined, line.animation));
  if (before.length > 1) {
    before.slice(0, -1).forEach(say);
    // An action entry does not move the chain on by itself.
    chain.add(new core.ActionDialogue(index++, { execute: () => {
      if (give() === false) { player.getDialogueManager().reset(); player.getPacketSender().sendInterfaceRemoval(); return; }
      player.getDialogueManager().advance();
    } }));
  } else if (give() === false) return;
  before.slice(-1).forEach(say);
  chain.add(new core.ItemStatementDialogue(index++, itemId, text));
  after.forEach(say);
  chain.add(new core.EndDialogue(index));
  player.getDialogueManager().startDialogues(chain);
}

/** A plain message box, as live sends for a solved puzzle or light box, then `onEnd` (if any) once continued. */
function mesbox(player, text, onEnd) {
  const chain = new core.DialogueChainBuilder().add(new core.StatementDialogue(0, text));
  if (onEnd) chain.add(new core.ActionDialogue(1, { execute: onEnd }));
  player.getDialogueManager().startDialogues(chain.add(new core.EndDialogue(onEnd ? 2 : 1)));
}

/** An item box (`itemId`, or a pair of ids for the two-item one), then `onEnd` (if any) once continued. */
function itemBox(player, itemId, text, onEnd) {
  const chain = new core.DialogueChainBuilder().add(Array.isArray(itemId) ? new core.DoubleItemStatementDialogue(0, ...itemId, text)
    : new core.ItemStatementDialogue(0, itemId, text));
  if (onEnd) chain.add(new core.ActionDialogue(1, { execute: onEnd }));
  player.getDialogueManager().startDialogues(chain.add(new core.EndDialogue(onEnd ? 2 : 1)));
}

module.exports = { SOLVED, ALREADY_SOLVED, attach, transcript, againTranscript, firstTalkTranscript, answeredTranscript, rewardSpeech, puzzleTranscript, lines, speech, branch, wrongBranch, correctBranch, message, play, playHandOver, itemBox, mesbox };
