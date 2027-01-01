"use strict";

/**
 * The Competition Judge of the Ranging Guild's shooting range. His transcript starts a round
 * for 200 coins and hands over 10 bronze arrows, refuses the under-40 Ranged the guild asks
 * for, answers "How am I doing so far?" and pays out the finishing dialogue once.
 * (Transcript: Competition Judge; the 81-89 score tier is undocumented and reads as "Not bad".)
 */

const Guard = require("./Guard.ArcheryCompetition");
const Session = require("./Session.ArcheryCompetition");

const RULES_LINES = [
  "The rules are very simple:",
  "You're given 10 shots at the targets, for each hit you will receive points. At the end you'll be awarded 1 ticket for every 10 points.",
];
const NO_MONEY_LINE = "Oops, I don't have enough coins on me...";
const COME_BACK_LINE = "Never mind, come back when you've got enough.";

let api;
let core;
let judgeId, JudgeLine, PlayerLine, Menu;

function init(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  JudgeLine = Guard.tracked(core.NpcDialogue);
  PlayerLine = Guard.tracked(core.PlayerDialogue);
  Menu = Guard.tracked(core.OptionDialogue);
  judgeId = core.NpcIdentifiers.COMPETITION_JUDGE;
}

/** One chain of [kind, text] pages, then an optional option menu of [text, action] pairs. */
function show(player, steps, menu) {
  const chain = new core.DialogueChainBuilder();
  let index = 0;
  for (const [kind, text] of steps) {
    if (kind === "player") chain.add(new PlayerLine(index, text));
    else if (kind === "statement") chain.add(new core.StatementDialogue(index, text));
    else chain.add(new JudgeLine(index, judgeId, text));
    index++;
  }
  if (!menu) chain.add(new core.ActionDialogue(index, { execute: () => Guard.finish(player) }));
  if (menu) {
    chain.add(new Menu(index, {
      executeOption(option) {
        if (!Guard.finish(player)) return;
        // Native option resumes carry the one-based choice (DialogueManager.handleResume).
        const entry = menu[Number(option) - 1];
        if (entry) entry[1]();
      },
    }, ...menu.map(([text]) => text)));
  }
  Guard.play(core, player, chain);
}

function talkTo({ player }) {
  if (Session.level(player) < Session.RANGED_LEVEL) {
    show(player, [["npc", "Sorry, you need a Ranged level of 40 to take part in the archery competition."]]);
    return;
  }
  const session = Session.sessionOf(player);
  if (session && session.finished) {
    finishing(player, session);
    return;
  }
  if (session) {
    talkingAgain(player);
    return;
  }
  standard(player);
}

/** Not mid-round: the offer, the rules or leave. The greeting remembers a past visit. */
function standard(player) {
  const first = !Session.hasPlayed(player);
  Session.markPlayed(player);
  show(player, [["npc", first
    ? "Hello there, would you like to take part in the archery competition? It only costs 200 coins to enter."
    : "Hello again, do you need reminding of the rules?"]], [
    ["Sure, I'll give it a go.", () => accept(player)],
    ["What are the rules?", () => standardRules(player)],
    ["No thanks.", () => show(player, [["player", "No thanks."]])],
  ]);
}

function standardRules(player) {
  show(player, [
    ["player", "What are the rules?"],
    ["npc", RULES_LINES[0]],
    ["npc", RULES_LINES[1]],
    ["npc", "The tickets can be exchanged for goods from our stores. Do you want to give it a go? Only 200 coins."],
  ], [
    ["Sure, I'll give it a go.", () => accept(player)],
    ["No thanks.", () => show(player, [["player", "No thanks."]])],
  ]);
}

function talkingAgain(player) {
  const menu = [];
  // Wiki (Target): a player who lost arrows mid-round may buy more for 100 coins (flat, any amount missing).
  if (Session.missingArrows(player) > 0) {
    menu.push(["Can I buy more arrows?", () => buyArrows(player)]);
  }
  menu.push(
    ["Yes please.", () => recallRules(player)],
    ["No thanks, I've got it.", () => show(player, [["player", "No thanks, I've got it."], ["npc", "Glad to hear it, good luck!"]])],
    ["How am I doing so far?", () => scoreCheck(player)],
  );
  show(player, [["npc", "Hello again, do you need reminding of the rules?"]], menu);
}

/** Mid-round replacement arrows for the flat fee: pay only when the arrows can actually be handed over. */
function buyArrows(player) {
  if (Session.coins(player) < Session.REPLACEMENT_FEE) {
    show(player, [
      ["player", "Can I buy more arrows?"],
      ["npc", "That will be 100 coins then please."],
      ["player", NO_MONEY_LINE],
      ["npc", COME_BACK_LINE],
    ]);
    return;
  }
  if (!Session.hasArrowRoom(player, Session.missingArrows(player))) {
    player.sendMessage("You don't have enough inventory space.");
    return;
  }
  const offer = Session.offer(player);
  const chain = new core.DialogueChainBuilder();
  chain.add(new PlayerLine(0, "Can I buy more arrows?"));
  chain.add(new JudgeLine(1, judgeId, "That will be 100 coins then please."));
  chain.add(new core.ActionDialogue(2, { execute: () => {
    if (!Guard.finish(player)) return;
    const bought = Session.buyArrows(player, offer);
    if (bought > 0) {
      player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, `You pay the judge and he gives you ${bought} bronze arrow${bought === 1 ? "" : "s"}.`);
    }
  } }));
  Guard.play(core, player, chain);
}

function recallRules(player) {
  show(player, [
    ["player", "Yes please."],
    ["npc", RULES_LINES[0]],
    ["npc", RULES_LINES[1]],
    ["npc", "The tickets can be exchanged for goods from our stores. Good luck!"],
  ]);
}

function scoreCheck(player) {
  const score = Session.sessionOf(player)?.score ?? 0;
  show(player, [
    ["player", "How am I doing so far?"],
    ["npc", `So far your score is: ${score}. ${Session.scoreMessage(score)}`],
  ]);
}

/** Accepting an offer, first time or replay: pay only when the round can actually start. */
function accept(player, replay = false) {
  if (replay && Session.coins(player) < Session.ENTRY_FEE) {
    show(player, [
      ["player", "Sure, I'll give it a go."],
      ["npc", "Great! That will be 200 coins then please."],
      ["player", "I haven't got the money."],
    ]);
    return;
  }
  if (!Session.canStart(player)) {
    if (!Session.hasArrowRoom(player)) {
      player.sendMessage("You don't have enough inventory space.");
      return;
    }
    show(player, [
      ["player", "Sure, I'll give it a go."],
      ["npc", "Great! That will be 200 coins then please."],
      ["player", NO_MONEY_LINE],
      ["npc", COME_BACK_LINE],
    ]);
    return;
  }
  // 1003245 ticks 128-130: the judge's line, then on its continue the chat closes, the arrows and
  // "You pay the judge and he gives you 10 bronze arrows." (spam) arrive and targetcount goes to 1.
  const offer = Session.offer(player);
  const chain = new core.DialogueChainBuilder();
  chain.add(new PlayerLine(0, "Sure, I'll give it a go."));
  chain.add(new JudgeLine(1, judgeId, "Great! That will be 200 coins then please."));
  chain.add(new core.ActionDialogue(2, { execute: () => {
    if (!Guard.finish(player)) return;
    if (!Session.startRound(player, offer)) return;
    player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, "You pay the judge and he gives you 10 bronze arrows.");
  } }));
  Guard.play(core, player, chain);
}

/** One line from the judge, wherever the player is (1003245: a target click with no bow or the wrong arrows). */
function say(player, text) {
  show(player, [["npc", text]]);
}

function finishing(player, session) {
  if (Guard.unavailable(player)) return;
  Session.claimTickets(player);
  show(player, [[
    "npc",
    `Well done. Your score is: ${session.score}. For that score you will receive ${Session.ticketsFor(session.score)} Archery tickets. Would you like to try again for another 200 coins?`,
  ]], [
    ["Sure, I'll give it a go.", () => accept(player, true)],
    ["No thanks.", () => show(player, [["player", "No thanks."]])],
  ]);
}

module.exports = function registerJudge(pluginApi) {
  init(pluginApi);
  api.onCustomEvent("player:input", Guard.reply);
  api.onNpcInteraction("Competition Judge", { "Talk-to": talkTo });
};

Object.assign(module.exports, { say, finishing, _test: { init, talkTo, accept } });
