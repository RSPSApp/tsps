/**
 * Mountain Daughter's conversations, as seven public rsprox.com recordings play them (rev 242-243, 2026-11-06 to
 * 2026-12-20; ids in docs/quests/mountain-daughter/README.md). The words come from the "Mountain Daughter" transcript page; this
 * file has what the page leaves out: the tick each stage and varbit is sent on, the start prompt, Hamal's menu while his
 * daughter's two tasks are open, and the lines the page has none or another of.
 *
 * Ticks below without a recording are a35486c48f65468fb04055209e28f1aa.
 */
const PAGE = "Mountain Daughter";
const GUARD_PAGE = "Guard (Mountain Camp)";
const HAMAL = "Hamal the Chieftain";
const BRUNDT = "Brundt the Chieftain";

const START_PROMPT = "Start the Mountain Daughter quest?";
const ASK_ABOUT_RELLEKKA = "About the people of Rellekka...";
const ASK_ABOUT_FOOD = "About your food supplies...";
/** Our own step: Hamal's menu with the topics still open. */
const HAMAL_MENU = Object.freeze({ type: "action", id: "mountain-daughter:hamal-menu" });
const POOL_BOX_ID = "mountain-daughter:isolated-people";

const V = Object.freeze({
  HAMAL_FOUND: "hamal-the-chieftain",
  HAMAL_ROCK: "making-peace-talking-to-hamal-before-removing-the-rock",
  HAMAL_AGREED: "making-peace-returning-to-hamal",
  HAMAL_BUSHES: "finding-food-talking-to-hamal-before-obtaining-the-white-pearl",
  HAMAL_PEARL: "finding-food-talking-to-hamal-after-obtaining-the-white-pearl",
  HAMAL_KENDAL: "fighting-the-kendal-talking-to-hamal-about-the-kendal-for-the-first-time",
  HAMAL_AGAIN: "fighting-the-kendal-talking-to-hamal-again",
  HAMAL_DONE: "fighting-the-kendal-talking-to-hamal-after-completing-both-tasks",
});

const hamal = (text) => ({ type: "line", speaker: HAMAL, text });

/**
 * Lines live cuts or follows differently, by their first words: `text` in place of the page's, `then` after it.
 * (t770-t785 for Svidi; a9ef97797f5b42799d7db87cf93980b7 t907-t950 for the burial.)
 */
const SPEECH = [
  ["But I must admit that I have, in fact, sent out a representative", { then: [
    hamal("My daughter was always asking me to do that, and now that she is not here right now, I thought perhaps it was the right thing to do."),
  ] }],
  ["Unfortunately we have not heard from Svidi", { then: [
    hamal("I would not be surprised if those ignorants in Rellekka are holding him captive."),
  ] }],
  ["Yes, I see it is her. So it is also true", { text: "Yes, I see it is her.", then: [
    hamal("So it is also true that you spoke to her spirit at the pool?"),
  ] }],
  ["Then she must be buried there", {
    text: "Then she must be buried there, on the island at the center of the pool... to bring peace to her spirit.",
    then: [hamal("This is a most unusual situation, but will you bury her, [player name/fremennik name]?")],
  }],
  ["When she has been buried, you must build a cairn on top.", {
    text: "When she has been buried, you must build a cairn on top. It is our tradition to build these cairns in the shape of our longboats that we use when we need to cross the seas. You can use rocks for this purpose, about five or",
    then: [hamal("so should be enough.")],
  }],
  ["So I need to bury her with one of her possessions", {
    text: "So I need to bury her with one of her possessions, and build a cairn on top made out of rocks.",
    then: [{ player: "So where do I get another one of her possessions?" }],
  }],
];

/** Brundt's two lines to a Fremennik; the page marks them as missing (3ac3fac39b014acebf189be44eec969e t13262, t13277). */
const TO_A_FREMENNIK = [
  ["Very unusual, outerlander, but we have not seen him yet.", "That is intriguing news, [player name/fremennik name], but we have not seen him yet."],
  ["I will meet with this man on one condition, outerlander.", "I will meet with this man on one condition, [player name/fremennik name]."],
];

/** The page's "[player name/fremennik name]" and its other spellings: a Fremennik is called by the name Brundt gave. */
const NAME_PLACEHOLDER = /\[(?:player name(?:\/fremennik name)?|fremennik name)\]/gi;

/** The chat animation live sends with each line, by speaker and words, as the recordings show it: all agree on every line. */
const CHATHEADS = require("../data/mountain-daughter-chatheads.json");

/** The recorded head of a line: of our own words for it, or the page's (whose names another quest may have filled in by now). */
function recordedHead({ step, definition }, ownWords) {
  const speaker = typeof step?.player === "string" ? "player" : step?.speaker ?? definition?.getName?.();
  const words = ownWords ?? step?.player ?? step?.text ?? step?.npc;
  return CHATHEADS[speaker]?.[String(words).replace(NAME_PLACEHOLDER, "[name]")];
}

/**
 * @param md the quest's own state and helpers (MountainDaughter.Quest.js)
 */
module.exports = function mountainDaughterTalks(api, md) {
  const { startTranscript, questStartMessage } = require("../QuestRuntime");
  const { STAGE, ITEM, ATTRIBUTE } = md;
  const variants = require("../../../data/definitions/npc-dialogues.json")[PAGE].variants;

  const note = (attribute) => (player) => md.setFlag(player, attribute, true);
  const raise = (from, to) => (player) => {
    if (md.stage(player) === from) md.setStage(player, to);
  };
  const relations = (to) => (player) => md.setRelations(player, to); // never lowers it
  const challenged = note(ATTRIBUTE.KENDAL_CHALLENGED);

  /** Ends the talk where it stands: what the next line needs is gone. */
  function stop(player) {
    player.getDialogueManager().reset();
    player.getPacketSender().sendInterfaceRemoval();
  }

  /**
   * What live sets with a line, by the line's first words: `shows` on the tick it is drawn, `continued` on the tick the
   * player clicks past it, `needs` an item without which the talk ends there and nothing is set. The last two lines of the
   * Kendal's other openings are not recorded; they are taken to work as "Come and try!" does.
   */
  const LINES = [
    ["Great! I'll be back with her soon.", { shows: startQuest }], // t461
    ["Do as you wish, outerlander.", { continued: relations(10) }], // t795
    ["Yes, that will do.", { continued: relations(20) }],
    ["In any case, before the council and I meet", { shows: (player) => { if (md.relationsOf(player) === 20) md.setRelations(player, 30); } }],
    ["Oh yes, here it is.", { needs: ITEM.HALF_A_ROCK, continued: tradeHalfRock }], // 3ac3fac3 t13676
    ["I understand that Svidi's meeting", { continued: note(ATTRIBUTE.HAMAL_TOLD_PEACE) }], // a9ef9779 t348
    ["This is a great gift", { needs: ITEM.WHITE_PEARL_SEED }], // a9ef9779 t318, taken by the page's own step
    ["I'll see what I can find.", { continued: (player) => md.setFood(player, 10) }],
    ["Errr... hello?", { shows: meetKendal }], // a9ef9779 t554
    ["I just said you looked like a man wearing a bearsuit", { shows: note(ATTRIBUTE.KENDAL_UNMASKED) }],
    ["Yes, she does match the description", { shows: raise(STAGE.KENDAL, STAGE.FIGHT) }], // a9ef9779 t650
    ["Come and try!", { shows: challenged }], // a9ef9779 t673
    ["I will not allow you to leave!", { shows: challenged }],
    ["I'm afraid I can't allow you to leave either.", { shows: challenged }],
    ["Well... I've only gone and killed him, haven't I?", { shows: note(ATTRIBUTE.HAMAL_CONVINCED) }],
    ["Then please listen closely.", { shows: askForBurial }],
  ];

  /** The pool's last box of each talk, on the tick it is continued. */
  const BOXES = {
    iPr2_y: raise(STAGE.STARTED, STAGE.HELPING), // t681
    tJyi4O: (player) => { if (bothTasksDone(player)) raise(STAGE.HELPING, STAGE.KENDAL)(player); },
  };

  function startQuest(player) {
    if (md.stage(player) !== 0) return;
    md.setStage(player, STAGE.STARTED);
    player.sendMessage(questStartMessage(player, PAGE));
  }

  function meetKendal(player, npc) {
    md.setFlag(player, ATTRIBUTE.KENDAL_MET, true);
    if (npc) player.getPacketSender().sendEntityHint(npc);
  }

  function askForBurial(player) {
    if (md.stage(player) !== STAGE.CORPSE) return;
    md.setFlag(player, ATTRIBUTE.BURIAL_TASK, true);
    md.setStage(player, STAGE.BURIAL);
  }

  /** Brundt puts his guarantee where the half rock lay. */
  function tradeHalfRock(player) {
    md.swapItem(player, ITEM.HALF_A_ROCK, ITEM.SAFETY_GUARANTEE);
    md.setRelations(player, 50);
  }

  const bothTasksDone = (player) => md.relationsOf(player) >= 60 && md.foodOf(player) >= 20;

  /** All three Fremennik recordings use the name throughout, in the pool's boxes too (3ac3fac3 t12409, t12840). */
  function useFremennikName(event) {
    const { player } = event;
    if (!md.isFremennik(player) || String(event.text).search(NAME_PLACEHOLDER) < 0) return;
    const request = { player, name: null };
    api.emitCustomEvent("fremennik-trials:name", request);
    if (request.name) event.text = event.text.replace(NAME_PLACEHOLDER, () => request.name);
  }

  function handleLine(event) {
    if (event.playing?.page !== PAGE && event.playing?.page !== GUARD_PAGE) return;
    event.expression = recordedHead(event, fitLine(event)) ?? event.expression;
    useFremennikName(event);
  }

  /** Fits a line to the player and hooks what it sets; returns our words where they replace the page's. */
  function fitLine(event) {
    const { player } = event;
    const page = event.text;
    if (event.step?.speaker === BRUNDT && md.isFremennik(player)) {
      const words = TO_A_FREMENNIK.find(([page]) => page === event.text);
      if (words) event.text = words[1];
    }
    const said = String(event.text);
    const speech = SPEECH.find(([words]) => said.startsWith(words))?.[1];
    if (speech) {
      if (speech.text) event.text = speech.text;
      event.steps = speech.then;
    }
    const line = LINES.find(([words]) => said.startsWith(words))?.[1];
    if (line) hookLine(event, line);
    return event.text === page ? undefined : event.text;
  }

  function hookLine(event, { shows, continued, needs }) {
    const { player, npc } = event;
    const guarded = (effect) => () => {
      if (needs && !md.has(player, needs)) stop(player);
      else effect?.(player, npc);
    };
    if (shows || needs) event.before = guarded(shows);
    if (continued) event.after = guarded(continued);
  }

  /** True when the step was one of ours. */
  function handleAction(event) {
    const { player, stepId } = event;
    if (event.kind === "message" && event.playing?.page === PAGE) useFremennikName(event);
    if (BOXES[stepId]) {
      event.after = () => BOXES[stepId](player);
      return true;
    }
    if (stepId === HAMAL_MENU.id) {
      md.setFlag(player, ATTRIBUTE.HAMAL_BRIEFED, true); // t743: with his first menu
      const topics = hamalTopics(player);
      if (topics.length > 1) event.steps = [{ type: "choice", options: topics }];
      event.handled = true;
      return true;
    }
    if (stepId === "O65y2B") {
      // The page marks this box of the pool's as missing (t638).
      event.steps = [{ type: "message", id: POOL_BOX_ID,
        text: "'My people have, as is their way, isolated themselves from the rest of the world. There is no one for them to turn to in times of need.'" }];
      event.handled = true;
      return true;
    }
    return false;
  }

  /** Live asks the start with its own prompt (t434). What "No." says is not recorded: the page's own refusal is taken. */
  function handleMenu(notice) {
    if (notice.npcId !== md.HAMAL_NPC_ID) return;
    const options = notice.options ?? [];
    const named = (text) => options.find((option) => option.text === text);
    if (named("Actually, I'm a Fremennik.") && !md.isFremennik(notice.player)) {
      notice.options = options.filter((option) => option.text !== "Actually, I'm a Fremennik."); // t376; 3ac3fac3 t12419 has it
      return;
    }
    if (named("Why do you hate them so much?") && !md.madeMiscellaniaPeace(notice.player)) {
      // One question is asked without a menu (t746-t748).
      notice.options = [named("Why do you hate them so much?")];
      notice.direct = true;
      return;
    }
    const yes = named("I will search for her!"), no = named("I'm sorry to hear that.");
    if (!yes || !no || md.stage(notice.player) !== 0) return;
    notice.prompt = START_PROMPT;
    notice.options = [{ ...yes, text: "Yes." }, { ...no, text: "No." }];
  }

  const optionSteps = (variant, option) => variants[variant].find((step) => step.type === "choice")
    .options.find((row) => row.text === option).steps;
  const conditionSteps = (steps, id) => steps.find((step) => step.id === id).steps;
  const withoutJump = (steps) => steps.filter((step) => step.type !== "jump");

  /** What Hamal can still be asked: each topic goes once its task is done and told (3ac3fac3 t13928, a9ef9779 t318). */
  function hamalTopics(player) {
    const topics = [{ text: "Never mind.", steps: [{ player: "Never mind." }] }];
    if (!md.flag(player, ATTRIBUTE.HAMAL_TOLD_PEACE)) topics.push({ text: ASK_ABOUT_RELLEKKA, steps: rellekkaTopic(player) });
    if (md.foodOf(player) < 20) topics.push({ text: ASK_ABOUT_FOOD, steps: foodTopic(player) });
    return topics;
  }

  function rellekkaTopic(player) {
    const known = md.relationsOf(player);
    if (known < 30) return optionSteps(V.HAMAL_FOUND, ASK_ABOUT_RELLEKKA);
    if (known < 50) return optionSteps(V.HAMAL_ROCK, ASK_ABOUT_RELLEKKA);
    return [{ player: ASK_ABOUT_RELLEKKA }, ...optionSteps(V.HAMAL_AGREED, ASK_ABOUT_RELLEKKA), ...(known >= 60 ? [HAMAL_MENU] : [])];
  }

  function foodTopic(player) {
    const pearl = optionSteps(V.HAMAL_PEARL, ASK_ABOUT_FOOD);
    if (md.has(player, ITEM.WHITE_PEARL_SEED)) return [{ player: ASK_ABOUT_FOOD }, ...withoutJump(conditionSteps(pearl, "iPibuc")), HAMAL_MENU];
    if (md.has(player, ITEM.WHITE_PEARL)) return [{ player: ASK_ABOUT_FOOD }, ...conditionSteps(pearl, "r_F56j")];
    // The page has this talk with no menu around it; that the topic leads to it once Jokul has named the fruit is our reading.
    if (md.foodOf(player) >= 10) return [{ player: ASK_ABOUT_FOOD }, ...variants[V.HAMAL_BUSHES]];
    return [...withoutJump(optionSteps(V.HAMAL_FOUND, ASK_ABOUT_FOOD)), HAMAL_MENU]; // 3ac3fac3 t13957
  }

  /** The page ends this talk "same as above" after its second line, which is the first talk from that line on. */
  function convincedAgain([killed]) {
    const [boast, answer] = killed.steps, first = variants[V.HAMAL_KENDAL];
    return [boast, ...first.slice(first.findIndex((step) => step.text === answer.text))];
  }

  /** While the two tasks are open Hamal answers from one menu, whose topics follow what has been done. */
  function talkToHamal(event) {
    const { player, npc, npcId } = event;
    if (npcId !== md.HAMAL_NPC_ID) return false;
    const play = (variant, select) => startTranscript(api, player, npcId, PAGE, variant, select, npc);
    const convinced = md.stage(player) === STAGE.BURIAL
      || (md.stage(player) === STAGE.CORPSE && md.flag(player, ATTRIBUTE.HAMAL_CONVINCED));
    if (convinced) event.handled = play(V.HAMAL_AGAIN, convincedAgain);
    if (convinced || md.stage(player) !== STAGE.HELPING) return convinced;
    event.handled = true;
    if (!md.hamalBriefed(player)) return play(V.HAMAL_FOUND, (steps) => [...steps.filter((step) => step.type !== "choice"), HAMAL_MENU]);
    if (hamalTopics(player).length === 1) return play(V.HAMAL_DONE);
    // "What is it, outerlander?" is every later talk's opening in the recordings (3ac3fac3 t13895, a9ef9779 t293).
    return play(V.HAMAL_ROCK, ([greeting]) => [greeting, HAMAL_MENU]);
  }

  api.onNpcInteraction(HAMAL, { "Talk-to": talkToHamal });
  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onCustomEvent("npc-dialogue:menu", handleMenu);

  return { handleAction, bothTasksDone, POOL_BOX_ID };
};
