/**
 * The letter, the three exams and everyone who teaches for them: the examiners, the three
 * students, the researcher and the curator.
 *
 * Each exam is the examiner's transcript. A question offers its right answer only once the
 * student who knows it has told the player ("The player has asked the students for answers");
 * three right answers pass, and the examiner hands over the certificate (and, at level 1, the
 * trowel). A level 1 answer costs the student's lost item; the level 3 answer from the student in
 * the purple skirt costs an opal.
 */
const S = require("./State.DigSite");

const { STAGE, PAGE, NPC } = S;

/** Their own pages, for before and after the quest. */
const STUDENT_PAGE = "Student";
const RESEARCHER_PAGE = "Researcher";
const PANNING_GUIDE_PAGE = "Panning guide";
const EXAMINER_NPC_IDS = new Set([3635, 3636, 3637]);
const RESEARCHER_NPC_ID = 3638;
const PANNING_GUIDE_NPC_ID = 3640;

/** Lost-item states: 0 not asked, 1 asked and the item is still missing, 2 item returned. */
const ASKED = 1;
const HELPED = 2;

const LOST_VARIANTS = (who, lost) => ({
  ask: `the-first-exam-the-student-in-the-${who}-asking-the-student-for-help`,
  missing: `the-first-exam-the-student-in-the-${who}-returning-to-the-student-without-the-${lost}`,
  give: `the-first-exam-the-student-in-the-${who}-returning-the-${lost}`,
  again: `the-first-exam-the-student-in-the-${who}-talking-to-the-student-again`,
});

const STUDENTS = new Map([
  [NPC.STUDENT_GREEN, {
    key: "green", who: "green-top", postQuest: "animal-skull", item: "ANIMAL_SKULL",
    attribute: "quest.the_dig_site.student.animal-skull", first: LOST_VARIANTS("green-top", "skull"),
  }],
  [NPC.STUDENT_PURPLE, {
    key: "purple", who: "purple-skirt", postQuest: "teddy", item: "TEDDY",
    attribute: "quest.the_dig_site.student.teddy", first: LOST_VARIANTS("purple-skirt", "teddy-bear"),
  }],
  [NPC.STUDENT_ORANGE, {
    key: "orange", who: "orange-shirt", postQuest: "special-cup", item: "SPECIAL_CUP",
    attribute: "quest.the_dig_site.student.special-cup", first: LOST_VARIANTS("orange-shirt", "cup"),
  }],
]);
const STUDENT_BY_KEY = new Map([...STUDENTS.values()].map((student) => [student.key, student]));

/** Answer options by their transcript id: [student who teaches it, exam level]. */
const RIGHT_ANSWERS = new Map([
  ["SVLHG1", ["green", 1]], ["CA-0mc", ["orange", 1]], ["ZZwmzg", ["purple", 1]],
  ["BUnzT0", ["orange", 2]], ["edC2er", ["purple", 2]], ["PAVDmk", ["green", 2]],
  ["XBMTRh", ["purple", 3]], ["x1W5sU", ["green", 3]], ["sr49bW", ["orange", 3]],
]);
/** The stand-in wrong option each question shows until that student has been asked. */
const UNTAUGHT_OPTIONS = new Map([
  ["lPMcIo", ["green", 1]], ["6Yua0y", ["orange", 1]], ["DL1I5b", ["purple", 1]],
  ["SneUcN", ["orange", 2]], ["fJHHfd", ["purple", 2]], ["2EpXDL", ["green", 2]],
  ["xdQgTu", ["purple", 3]], ["LkkT0T", ["green", 3]], ["FTSloM", ["orange", 3]],
]);

/** The "you got N right" conditions at the end of each exam, by N. */
const RESULTS = [
  ["pYpQQ3", "YaIUaW", "ea1P1a", "-skaUT"],
  ["ayB_uD", "S8Wl_x", "dCTz91", "9zPqKf"],
  ["UdDjOz", "0O1j1V", "bGbEQa", "RbP9Sa"],
];
const RESULT_SCORE = new Map(RESULTS.flatMap((ids) => ids.map((id, score) => [id, score])));
/** The all-correct condition of each exam: the stage that sits it and its certificate. */
const PASSES = new Map([
  [RESULTS[0][3], { stage: STAGE.EXAM_1, certificate: "LEVEL_1_CERTIFICATE" }],
  [RESULTS[1][3], { stage: STAGE.EXAM_2, certificate: "LEVEL_2_CERTIFICATE" }],
  [RESULTS[2][3], { stage: STAGE.EXAM_3, certificate: "LEVEL_3_CERTIFICATE" }],
]);
/** "I have lost my trowel.", during the quest and after it. */
const NO_TROWEL_CONDITIONS = new Set(["WdcbQy", "Ztih8s"]);
const HAS_TROWEL_CONDITIONS = new Set(["JL-TXX", "EUaikc"]);

const RETAKE_OPTION = "Yes, I certainly am.";
const NEXT_EXAM_OPTIONS = new Set(["I am ready for the next exam.", "I am ready for the last exam..."]);
const FIRST_QUESTION_LINE = /start with the first exam/;

const TEA_THANKS = "Ah! Lovely! You can't beat a good cuppa... You're free to pan all you want.";
const NETTLE_TEA_THANKS = "Urg! Is that what you call tea? Oh well, I suppose it will do; you can pan all you want.";
const PANNING_GUIDE_VARIANT = "the-first-exam-the-student-in-the-orange-shirt-talking-to-the-panning-guide";
const LOW_SKILLS_CONDITION = "VMELHC";
const START_PROMPT = "Start The Dig Site quest?";
const SKILL_WARNING = "Before starting this quest, be aware that one or more of your skill levels are lower than what is required to fully complete it.";

/** Wiki: 25 Thieving, 10 Herblore and 10 Agility. None of them is needed to start. */
const REQUIRED_SKILLS = [["THIEVING", 25], ["HERBLORE", 10], ["AGILITY", 10]];

/** Right answers given in the exam now being sat. */
const scores = new WeakMap();

const items = () => S.shared.core.ItemIdentifiers;
const teaItems = () => {
  const I = items();
  return {
    tea: I.CUP_OF_TEA_2,
    nettle: [I.NETTLE_TEA, I.NETTLE_TEA_2, I.CUP_OF_TEA_4, I.CUP_OF_TEA_5, I.CUP_OF_TEA_6, I.CUP_OF_TEA_7],
  };
};
const curatorId = () => S.shared.core.NpcIdentifiers.CURATOR_HAIG_HALEN;

/** Put away or dropped where it can be picked up, a letter is not lost. */
const ownsLetter = (player) => S.owned(player, items().UNSTAMPED_LETTER) || S.owned(player, items().SEALED_LETTER);
const awaitingLetter = (player) => S.stageOf(player) === STAGE.STARTED;
const stamped = (player) => player.getAttribute(S.STAMPED_ATTRIBUTE) === true;
const canPan = (player) => player.getAttribute(S.PANNING_PERMISSION_ATTRIBUTE) === true;

/** Whether this student's lost item is back with them. */
const helped = (player, key) => Number(player.getAttribute(STUDENT_BY_KEY.get(key).attribute)) === HELPED;

/** The highest exam level whose answer this student has given the player. */
function learnt(player, key) {
  const later = Number(player.getAttribute(S.LEARNT_ATTRIBUTES[key])) || 0;
  return Math.max(later, helped(player, key) ? 1 : 0);
}

function learn(player, key, level) {
  if (learnt(player, key) < level) player.setAttribute(S.LEARNT_ATTRIBUTES[key], level);
}

/** False, with the talk ended before the line that hands it over, when there is no room. No capture: the wording is ours. */
function roomFor(player, what) {
  if (S.hasRoom(player)) return true;
  player.sendMessage(`You don't have enough inventory space for the ${what}.`);
  S.endTalk(player);
  return false;
}

/** A lost letter written again, unless it has turned up since the player said so. */
function replaceLetter(player, itemId) {
  if (!awaitingLetter(player) || ownsLetter(player)) return S.endTalk(player);
  if (roomFor(player, "letter")) player.getInventory().adds(itemId, 1);
}

function replaceTrowel(player) {
  const { TROWEL } = items();
  if (S.owned(player, TROWEL)) return S.endTalk(player);
  if (roomFor(player, "trowel")) player.getInventory().adds(TROWEL, 1);
}

function stampLetter(player) {
  if (!awaitingLetter(player) || !S.takeOne(player, items().UNSTAMPED_LETTER)) return S.endTalk(player);
  player.getInventory().adds(items().SEALED_LETTER, 1);
  S.setFlag(player, S.STAMPED_ATTRIBUTE);
}

/** The examiner takes the stamped letter as the first exam begins. */
function deliverLetter(player) {
  if (!awaitingLetter(player)) return; // a retake
  if (!S.takeOne(player, items().SEALED_LETTER)) return S.endTalk(player);
  S.setStage(player, STAGE.EXAM_1);
}

function examinerVariant(player) {
  const stage = S.stageOf(player);
  if (stage >= STAGE.COMPLETE) return S.EXAMINER_AFTER;
  if (stage === STAGE.NOT_STARTED) return "starting-the-quest";
  if (stage === STAGE.STARTED) {
    if (!S.held(player, items().SEALED_LETTER)) return "starting-the-quest-talking-to-an-examiner-again";
    scores.set(player, 0);
    return "the-first-exam-taking-the-exam";
  }
  if (stage === STAGE.EXAM_1) return "the-first-exam-taking-the-exam-repeating-the-exam";
  if (stage === STAGE.EXAM_2) return "the-second-exam";
  if (stage === STAGE.EXAM_3) return "the-third-exam";
  return "the-third-exam-talking-to-the-examiner-again";
}

/** The student's lost item: asked for on one talk, taken back on a later one. */
function lostItemVariant(player, student) {
  const itemId = items()[student.item];
  const state = Number(player.getAttribute(student.attribute)) || 0;
  if (state === HELPED) return student.first.again;
  if (state !== ASKED) {
    player.setAttribute(student.attribute, ASKED);
    return student.first.ask;
  }
  return S.held(player, itemId) ? student.first.give : student.first.missing;
}

/** The student in the purple skirt only gives the level 3 answer for an opal, cut or uncut. */
function opalVariant(player) {
  const prefix = "the-third-exam-the-student-in-the-purple-skirt";
  if (learnt(player, "purple") >= 3) return `${prefix}-talking-to-the-student-again`;
  if (player.getAttribute(S.OPAL_ASKED_ATTRIBUTE) !== true) {
    player.setAttribute(S.OPAL_ASKED_ATTRIBUTE, true);
    return prefix;
  }
  const held = S.held(player, items().UNCUT_OPAL) || S.held(player, items().OPAL);
  return held ? `${prefix}-giving-the-student-the-opal` : `${prefix}-returning-without-an-opal`;
}

function studentVariant(player, student) {
  const stage = S.stageOf(player);
  if (stage >= STAGE.COMPLETE) {
    return { page: STUDENT_PAGE, variant: `post-quest-dialogue-${student.postQuest}` };
  }
  // The lost items are asked for from the start; the answers they buy count at the first exam.
  if (stage <= STAGE.EXAM_1) return lostItemVariant(player, student);
  if (stage === STAGE.EXAM_2) {
    learn(player, student.key, 2);
    return `the-second-exam-the-student-in-the-${student.who}`;
  }
  if (student.key === "purple") {
    if (stage === STAGE.EXAM_3) return opalVariant(player);
    return "the-third-exam-the-student-in-the-purple-skirt-talking-to-the-student-again";
  }
  learn(player, student.key, 3);
  return `the-third-exam-the-student-in-the-${student.who}`;
}

function researcherVariant(player) {
  const stage = S.stageOf(player);
  if (stage === STAGE.NOT_STARTED) return { page: RESEARCHER_PAGE, variant: "standard-dialogue-before-the-dig-site" };
  if (stage >= STAGE.COMPLETE) return { page: RESEARCHER_PAGE, variant: "standard-dialogue-after-the-dig-site" };
  if (stage < STAGE.EXAM_2) return "the-first-exam-talking-to-the-researcher-before-completing-the-first-exam";
  if (stage === STAGE.EXAM_2) return "the-first-exam-talking-to-the-researcher-after-completing-the-first-exam";
  if (stage === STAGE.EXAM_3) return "the-second-exam-talking-to-the-researcher";
  if (stage === STAGE.TALISMAN) return "the-third-exam-talking-to-the-researcher";
  return "making-a-discovery-talking-to-the-researcher";
}

/**
 * Who may pan gets the panning explained; anyone else is asked for tea, after the quest too, as the water refuses them. The
 * Wiki has both talks without saying when the first begins, so that rule is ours.
 */
function guideVariant(player) {
  return canPan(player) ? { page: PANNING_GUIDE_PAGE, variant: "standard-dialogue" } : PANNING_GUIDE_VARIANT;
}

/** The Golem's statuette conversation owns the curator while it runs (the-golem:curator-step). */
function golemCuratorStep(player) {
  const request = { player, active: false };
  S.shared.api.emitCustomEvent("the-golem:curator-step", request);
  return request.active === true;
}

function curatorVariant(player) {
  // Only while the letter is still owed; otherwise the curator's own dialogue.
  if (golemCuratorStep(player) || !awaitingLetter(player)) return null;
  if (!stamped(player) && S.held(player, items().UNSTAMPED_LETTER)) {
    return "starting-the-quest-getting-the-curator-s-approval";
  }
  return stamped(player) ? "starting-the-quest-getting-the-curator-s-approval-talking-the-curator-again" : null;
}

function selectVariant({ npcId, player }) {
  // Orlando Smith after the quest: his own page's after-quiz talk, not the quiz-start variants.
  if (npcId === 6001 && S.stageOf(player) >= STAGE.COMPLETE) {
    return { page: "Orlando Smith", variant: "talking-to-him-after-completing-the-natural-history-quiz" };
  }
  if (EXAMINER_NPC_IDS.has(npcId)) return examinerVariant(player);
  const student = STUDENTS.get(npcId);
  if (student) return studentVariant(player, student);
  if (npcId === RESEARCHER_NPC_ID) return researcherVariant(player);
  if (npcId === curatorId()) return curatorVariant(player);
  if (npcId === PANNING_GUIDE_NPC_ID) return guideVariant(player);
  return null;
}

function examinerCondition(player, stepId, value) {
  if (stepId === LOW_SKILLS_CONDITION) return false; // the start menu's warning box says it (warnBeforeStart)
  const answer = RIGHT_ANSWERS.get(stepId);
  if (answer) return learnt(player, answer[0]) >= answer[1];
  const untaught = UNTAUGHT_OPTIONS.get(stepId);
  if (untaught) return learnt(player, untaught[0]) < untaught[1];
  if (RESULT_SCORE.has(stepId)) return (scores.get(player) ?? 0) === RESULT_SCORE.get(stepId);
  if (NO_TROWEL_CONDITIONS.has(stepId)) return !S.owned(player, items().TROWEL);
  if (HAS_TROWEL_CONDITIONS.has(stepId)) return S.owned(player, items().TROWEL);
  if (value.includes("still has the letter") || value.includes("still have the letter")) return ownsLetter(player);
  if (value.includes("lost the letter")) return !ownsLetter(player);
  return null;
}

function curatorCondition(player, value) {
  const I = items();
  // Talking to the curator again: re-stamp a lost letter, or stamp another one.
  if (value.includes("another unstamped letter")) return S.held(player, I.UNSTAMPED_LETTER) && !S.owned(player, I.SEALED_LETTER);
  if (value.includes("still has the letter") || value.includes("still have the letter")) return S.owned(player, I.SEALED_LETTER);
  if (value.includes("lost the letter")) return !ownsLetter(player);
  const arrav = S.questComplete(player, "shield_of_arrav");
  const romeo = S.questComplete(player, "romeo_and_juliet");
  if (value.includes("neither shield of arrav")) return !arrav && !romeo;
  if (value.includes("shield of arrav hasn't been completed")) return !arrav && romeo;
  if (value.includes("shield of arrav has been completed")) return arrav;
  return null;
}

function guideCondition(player, value) {
  const { tea, nettle } = teaItems();
  const hasTea = !canPan(player) && S.held(player, tea);
  const hasNettle = !canPan(player) && nettle.some((id) => S.held(player, id));
  if (value.includes("does not have a cup of tea")) return !hasTea && !hasNettle;
  if (value.includes("has a cup of nettle tea")) return !hasTea && hasNettle;
  if (value.includes("has a cup of tea")) return hasTea;
  return null;
}

function answerCondition({ player, npcId, text, stepId }) {
  const value = String(text).toLowerCase();
  if (EXAMINER_NPC_IDS.has(npcId)) return examinerCondition(player, stepId, value);
  if (npcId === curatorId()) return curatorCondition(player, value);
  if (npcId === PANNING_GUIDE_NPC_ID) return guideCondition(player, value);
  return null;
}

function fromFirstQuestion(steps) {
  return steps.slice(steps.findIndex((step) => FIRST_QUESTION_LINE.test(step.text ?? "")));
}

/** Counts right answers, and starts a retake of the first exam (its "same as above" has no target). */
const CURATOR_PAGE = "Curator Haig Halen";
const CERTIFICATE_VARIANTS = new Map([
  ["LEVEL_1_CERTIFICATE", "showing-digsite-certificates-level-1-certificate"],
  ["LEVEL_2_CERTIFICATE", "showing-digsite-certificates-level-2-certificate"],
  ["LEVEL_3_CERTIFICATE", "showing-digsite-certificates-level-3-certificate"],
]);
const CERTIFICATE_TAKES = new Map([
  ["Well that's great, well done. I'll take that for safekeeping; come and tell me when you are the next level.", "LEVEL_1_CERTIFICATE"],
  ["Excellent work! I'll take that for safekeeping. Remember to come and see me when you have graduated.", "LEVEL_2_CERTIFICATE"],
]);

function showCertificate(event) {
  const I = items();
  const key = [...CERTIFICATE_VARIANTS.keys()].find((name) => I[name] === event.itemId);
  const targetId = event.npcId ?? event.target?.getId?.();
  if (!key || targetId !== curatorId() || golemCuratorStep(event.player)) return false;
  event.handled = true;
  const { startTranscript } = require("../QuestRuntime");
  startTranscript(S.shared.api, event.player, targetId, CURATOR_PAGE, CERTIFICATE_VARIANTS.get(key), null, event.npc ?? event.target);
  return true;
}

function takeShownCertificate(event) {
  if (event.npcId !== curatorId()) return;
  const key = CERTIFICATE_TAKES.get(event.text);
  if (key) event.before = () => { if (!S.takeOne(event.player, items()[key])) S.endTalk(event.player); };
}

function giveCertificateReward(event) {
  const reward = event.option === "Something to eat please." ? "CHOCOLATE_CAKE"
    : event.option === "Something to drink please." ? "FRUIT_BLAST" : null;
  if (!reward || event.npcId !== curatorId()) return;
  const I = items();
  if (!S.takeOne(event.player, I.LEVEL_3_CERTIFICATE)) {
    event.end = true;
    return S.endTalk(event.player);
  }
  S.give(event.player, I[reward]);
}

function handleChoice(event) {
  const { player, npc, npcId, option, stepId } = event;
  if (event.end) return;
  if (npcId === curatorId()) return giveCertificateReward(event);
  if (!EXAMINER_NPC_IDS.has(npcId)) return;
  if (RIGHT_ANSWERS.has(stepId)) scores.set(player, (scores.get(player) ?? 0) + 1);
  if (NEXT_EXAM_OPTIONS.has(option)) scores.set(player, 0);
  if (option !== RETAKE_OPTION || S.stageOf(player) !== STAGE.EXAM_1) return;
  const { startTranscript } = require("../QuestRuntime");
  scores.set(player, 0);
  event.end = true;
  startTranscript(S.shared.api, player, npcId, PAGE, "the-first-exam-taking-the-exam", fromFirstQuestion, npc);
}

/** The examiner's all-correct branch hands its items over as it begins; what a full pack has no room for lies at the player's feet. */
function handleChosenCondition(event) {
  const { player, npcId, stepId } = event;
  if (!EXAMINER_NPC_IDS.has(npcId) || S.isStale(event)) return;
  const I = items();
  const pass = PASSES.get(stepId);
  if (!pass || S.stageOf(player) !== pass.stage || (scores.get(player) ?? 0) !== 3) return;
  // The trowel takes the first free slot, the certificate the next (f363cd11 tick 1691).
  if (pass.stage === STAGE.EXAM_1 && !S.owned(player, I.TROWEL)) S.give(player, I.TROWEL);
  S.give(player, I[pass.certificate]);
  S.setStage(player, pass.stage + 1);
}

function withoutExamOptions(steps) {
  const kept = new Set(["Sorry, I didn't mean to disturb you.", "I have lost my trowel."]);
  return steps.map((step) => step.type === "choice"
    ? { ...step, options: step.options.filter((option) => kept.has(option.text)) }
    : step);
}

/** After the last exam the examiner still replaces a lost trowel, which the digging needs. */
function talkAboutLostTrowel({ player, npc, npcId }) {
  const stage = S.stageOf(player);
  if (!EXAMINER_NPC_IDS.has(npcId) || stage < STAGE.TALISMAN || stage >= STAGE.COMPLETE) return false;
  if (S.owned(player, items().TROWEL)) return false;
  const { startTranscript } = require("../QuestRuntime");
  return startTranscript(S.shared.api, player, npcId, PAGE, "the-third-exam", withoutExamOptions, npc);
}

function acceptTea(player, slot) {
  const inventory = player.getInventory();
  const id = inventory.forSlot(slot)?.getId();
  const { tea, nettle } = teaItems();
  if (canPan(player) || (id !== tea && !nettle.includes(id))) return false;
  inventory.deleteAtSlot(slot);
  S.setFlag(player, S.PANNING_PERMISSION_ATTRIBUTE);
  return true;
}

/** The letters used on the examiner and the curator, and tea on the panning guide. */
function handleItemOnNpc(event) {
  if (showCertificate(event)) return;
  const { player, itemId } = event;
  const targetId = event.npcId ?? event.target?.getId?.();
  const I = items();
  const { tea, nettle } = teaItems();
  const play = (variant) => {
    const { startTranscript } = require("../QuestRuntime");
    startTranscript(S.shared.api, player, targetId, PAGE, variant, null, event.npc ?? event.target);
  };
  if (targetId === PANNING_GUIDE_NPC_ID && (itemId === tea || nettle.includes(itemId))) {
    event.handled = true;
    const accepted = acceptTea(player, event.slot);
    const text = !accepted ? "You're free to pan all you want." : itemId === tea ? TEA_THANKS : NETTLE_TEA_THANKS;
    S.dialogue(player, S.npcSays(targetId, text));
    return;
  }
  if (itemId !== I.UNSTAMPED_LETTER && itemId !== I.SEALED_LETTER) return;
  if (EXAMINER_NPC_IDS.has(targetId)) {
    event.handled = true;
    if (itemId === I.UNSTAMPED_LETTER) return play("starting-the-quest-using-an-unstamped-letter-on-the-examiner");
    if (!awaitingLetter(player)) return play("the-first-exam-taking-the-exam-using-another-stamped-letter-on-the-examiner");
    scores.set(player, 0);
    return play("the-first-exam-taking-the-exam");
  }
  if (targetId !== curatorId()) return;
  if (itemId === I.SEALED_LETTER) {
    event.handled = true;
    return play("starting-the-quest-getting-the-curator-s-approval-using-the-stamped-letter-on-the-curator");
  }
  if (!awaitingLetter(player)) return;
  event.handled = true;
  play(!stamped(player) ? "starting-the-quest-getting-the-curator-s-approval"
    : "starting-the-quest-getting-the-curator-s-approval-talking-the-curator-again");
}

function handleGuideLine(event) {
  if (event.npcId !== PANNING_GUIDE_NPC_ID || (event.text !== TEA_THANKS && event.text !== NETTLE_TEA_THANKS)) return;
  event.before = () => {
    const { tea, nettle } = teaItems();
    const id = event.text === TEA_THANKS ? tea : nettle.find((candidate) => S.held(event.player, candidate));
    const slot = id === undefined ? -1 : event.player.getInventory().getSlotForItemId(id);
    if (slot < 0 || !acceptTea(event.player, slot)) S.endTalk(event.player);
  };
}

/** Wiki (transcript and infobox): the examiner warns of low skills and starts the quest all the same. */
function warnBeforeStart(event) {
  if (!EXAMINER_NPC_IDS.has(event.npcId) || event.prompt !== START_PROMPT) return;
  const { Skill } = S.shared.core;
  const skills = event.player.getSkillManager();
  if (REQUIRED_SKILLS.some(([skill, level]) => skills.getMaxLevel(Skill[skill]) < level)) event.warning = SKILL_WARNING;
}

/** The examiner writes the letter (itexaminerletter, varbit 2551) as the quest starts. */
function startQuest(player) {
  if (S.stageOf(player) >= STAGE.STARTED || !roomFor(player, "letter")) return;
  player.setAttribute(S.STAMPED_ATTRIBUTE, false);
  for (const attribute of Object.values(S.LEARNT_ATTRIBUTES)) player.setAttribute(attribute, 0);
  S.setStage(player, STAGE.STARTED);
  const { questStartMessage } = require("../QuestRuntime");
  player.sendMessage(questStartMessage(player, PAGE));
  player.getInventory().adds(items().UNSTAMPED_LETTER, 1);
}

/**
 * What changes hands as a line shows, which is on the Continue of the line before it (recordings f363cd11 ticks 605,
 * 716 and 909 and 28086fb8): the quest starts and the letter is written, the curator stamps it, the examiner takes it. A talk whose item is gone by
 * then ends there. The words for what was lost come with its replacement.
 */
const EXAMINER_LINES = [
  [/^Very well\. You can if you get this letter stamped/, startQuest],
  [FIRST_QUESTION_LINE, deliverLetter],
  [/^That was foolish\. Take this one/, (player) => replaceLetter(player, items().UNSTAMPED_LETTER)],
  [/^Deary me\.\.\. That was a good one/, replaceTrowel],
];
const CURATOR_LINES = [
  [/^There you go, good luck student/, stampLetter],
  [/^Yes, I saw you drop it as you walked off/, (player) => replaceLetter(player, items().SEALED_LETTER)],
  [/^You've already given me one of those!/, stampLetter],
];
/** The students take their lost items and the opal the same way (f363cd11 ticks 1366, 1450, 1536 and 2241). */
const STUDENT_LINES = [
  [/^Hey! My lucky mascot!/, (player) => takeLostItem(player, "purple")],
  [/^Look what I found!/, (player) => takeLostItem(player, "orange")],
  [/^Oh wow! You've found it!/, (player) => takeLostItem(player, "green")],
  [/^Sample preparation: /, takeOpal],
];

function takeLostItem(player, key) {
  const student = STUDENT_BY_KEY.get(key);
  if (!S.takeOne(player, items()[student.item])) return S.endTalk(player);
  player.setAttribute(student.attribute, HELPED);
}

function takeOpal(player) {
  if (S.stageOf(player) !== STAGE.EXAM_3 || learnt(player, "purple") >= 3) return;
  if (!S.takeOne(player, items().UNCUT_OPAL) && !S.takeOne(player, items().OPAL)) return S.endTalk(player);
  learn(player, "purple", 3);
}

function linesOf(npcId) {
  if (EXAMINER_NPC_IDS.has(npcId)) return EXAMINER_LINES;
  if (STUDENTS.has(npcId)) return STUDENT_LINES;
  return npcId === curatorId() ? CURATOR_LINES : [];
}

function handOver(event) {
  const lines = linesOf(event.npcId);
  const found = lines.find(([line]) => line.test(event.text ?? ""));
  if (found) event.before = () => found[1](event.player);
}

/** Look-at opens the cache's own certificate page, one interface a level. */
const CERTIFICATE_PAGES = new Map([
  ["LEVEL_1_CERTIFICATE", "qip_digsite_cert_lv1"],
  ["LEVEL_2_CERTIFICATE", "qip_digsite_cert_lv2"],
  ["LEVEL_3_CERTIFICATE", "qip_digsite_cert_lv3"],
]);

const CERTIFICATE_NAME_LINE = 5;

function lookAtCertificate({ player, itemId }) {
  const name = [...CERTIFICATE_PAGES.keys()].find((key) => items()[key] === itemId);
  if (!name) return false;
  const page = S.shared.core.CacheDefinitions.getInterfaceId(CERTIFICATE_PAGES.get(name));
  // The page's own "<name>" line is the holder's.
  player.getPacketSender().sendString(player.getDisplayName(), (page << 16) | CERTIFICATE_NAME_LINE).sendInterface(page);
  return true;
}

/** Wiki (Signpost (Digsite)): each plot's post says which certificate it needs. */
const SIGNPOSTS = new Map([
  ["SIGNPOST_13", "This site is for training purposes only."],
  ["SIGNPOST_14", "Level 1 digs only."],
  ["SIGNPOST_15", "Level 2 digs only."],
  ["SIGNPOST_16", "Level 3 digs only."],
  ["SIGNPOST_17", "Private dig."],
]);

function readSignpost({ player, objectId }) {
  const { ObjectIdentifiers } = S.shared.core;
  const text = [...SIGNPOSTS].find(([name]) => ObjectIdentifiers[name] === objectId)?.[1];
  if (!text) return false;
  player.sendMessage(text);
  return true;
}

function attach(api) {
  for (const level of [1, 2, 3]) api.onItemAction(`Level ${level} certificate`, { "Look-at": lookAtCertificate });
  api.onObjectInteraction("Signpost", { Read: readSignpost });
  for (const student of STUDENTS.values()) api.persistAttribute(student.attribute, 0);
  for (const attribute of Object.values(S.LEARNT_ATTRIBUTES)) api.persistAttribute(attribute, 0);
  api.persistAttribute(S.STAMPED_ATTRIBUTE, false);
  api.persistAttribute(S.OPAL_ASKED_ATTRIBUTE, false);
  api.persistAttribute(S.PANNING_PERMISSION_ATTRIBUTE, false);
  api.onNpcInteraction("Examiner", { "Talk-to": talkAboutLostTrowel });
  api.onItemOnNpc(handleItemOnNpc);
  api.onCustomEvent("npc-dialogue:menu", warnBeforeStart);
  api.onCustomEvent("npc-dialogue:line", handOver);
  api.onCustomEvent("npc-dialogue:choice", handleChoice);
  api.onCustomEvent("npc-dialogue:condition", handleChosenCondition);
  api.onCustomEvent("npc-dialogue:line", handleGuideLine);
  api.onCustomEvent("npc-dialogue:line", takeShownCertificate);
}

module.exports = { attach, selectVariant, answerCondition, helped, learnt, canPan, stamped, STUDENTS, PANNING_GUIDE_NPC_ID, PANNING_GUIDE_VARIANT };
