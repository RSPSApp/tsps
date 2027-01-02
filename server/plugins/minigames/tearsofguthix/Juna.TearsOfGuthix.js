"use strict";

/**
 * Juna after the quest: her "Transcript:Juna" words, with this file answering the conditions and
 * running the stage directions. Entry needs the quest, empty hands, a week since the last
 * drink (from the start of the 7th day) and either a quest point or 100,000 XP gained since
 * entering then; the first visit is free (https://oldschool.runescape.wiki/w/Tears_of_Guthix_(minigame)).
 * Right-click "Story" goes straight to her verdict, and is only on her multiloc once the
 * quest is done (varbit 451).
 *
 * The transcript's own step ids name the branches: they are stable across dumps of the page.
 */

const Cave = require("./Cave.TearsOfGuthix");
const Talk = require("../../quests/tearsofguthix/Talk.TearsOfGuthix");

const JUNA_LOC_NAME = "<col=ffff00>Juna</col>";
const QUEST_COMPLETE_VARBIT = 451;
const QUEST_COMPLETE = 2;
/**
 * tog_juna_stories. Live sets it 0 -> 1 when Juna's first introduction ends ("Then you can drink of
 * the power of balance ...", rsprox local 1001964 tick 19407, 1002071 tick 5719), and 1 -> 3 as her story of the
 * light creatures begins (effb0007 t20358). Every recorded login after the quest sends 1 or 2. Inferred: it is one
 * more than the last of her stories heard, in the order the Wiki gives them (the Tears, the light creatures, the
 * cave goblins), so 2 and 4 are ours.
 */
const STORIES_VARBIT = 452;
/** How many of them the player has heard, 0-3. */
const STORIES_ATTRIBUTE = "tears-of-guthix:stories";
const LIGHT_CREATURES_TOLD = 2;
const GOBLINS_TOLD = 3;
const LIGHT_CREATURES_LINE = "I will tell you the story of the light-creatures.";
/** Juna has introduced herself, so her opening menu shows (the first Talk-to goes straight to "A story?"). */
const INTRO_ATTRIBUTE = "tears-of-guthix:heard-intro";
/**
 * Reminders are on until she is told to stop: a first visit straight after the quest is already offered
 * "I don't want any messages ..." (133b499a t18, 303ae327 t21, both under a minute after 100229f7 and 97d9f5be).
 */
const REMINDERS_OFF_ATTRIBUTE = "tears-of-guthix:reminders-off";
const LAST_REMINDER_ATTRIBUTE = "tears-of-guthix:last-reminder";
/** Set while a conversation came from right-click "Story" rather than Talk-to. */
const VIA_STORY_ATTRIBUTE = "tears-of-guthix:via-story";

/**
 * tog_snake_sleep and tog_snake_ready. A player talking to her wakes her (133b499a t14, 100229f7 t378); she sleeps again
 * once nobody is near her or in her cave (Wiki, Juna: Trivia; 162a4e1e t19477-19479, 55eb9510 t5756-5758, 100229f7
 * t441-443, 97d9f5be t553-555, e03768d8 t13127-13129). Those five players walk from 3 tiles away, where she stays
 * awake, to 5, and she sleeps the tick after; 4 is ours.
 */
const JUNA_SLEEP = 2056;
const JUNA_READY = 2057;
const NEAR_JUNA_TILES = 4;

const COOLDOWN_DAYS = 7;
const XP_SINCE_LAST_VISIT = 100000;

const TFA_TALKED_ATTRIBUTE = "tears-of-guthix:juna-tfa-talked";
const TFA_VARIANT = "standard-dialogue-talking-to-juna-for-the-first-time-after-completing-the-fractured-archive-miniquest";
const STANDARD = "standard-dialogue";
const IN_CAVE = "standard-dialogue-talking-to-juna-while-collecting-tears";
const STORY_IN_CAVE = "right-click-story-option-story-option-while-collecting-tears";

const STEP = {
  HANDS: "xVIAF8",
  NO_ADVENTURES_TALK: "PlgV_M",
  TOO_SOON: "ZcrLIs",
  NO_ADVENTURES_STORY: "gbeW2g",
  NO_ADVENTURES_TOO_SOON: "OHiPEk",
  ELIGIBLE: "xCJjUs",
  SAILING_EMBARGO: "FM5Dok",
  ENTER: "1SFGWK",
  LEAVE: "2mFJse",
  FIRST_STORY: "ucFMWH",
  HAS_ICON: "AsLW9B",
};
const NOT_ENOUGH_XP_MESSAGES = new Set(["mr8z1y", "Y7mXMq", "3rfO2n"]);
const OKAY_OPTION = "Okay...";
const NEW_STORY_OPTION = "Tell me a new story.";
const REMINDERS_ON_OPTION = "I'd like to receive messages prompting me to return here.";
const REMINDERS_OFF_OPTION = "I don't want any messages reminding me to return here.";

let api;
let junaNpcId;
let awake = false;

const sender = (player) => player.getPacketSender();
const isJuna = (event) => event.npcId === junaNpcId;
const stories = (player) => Number(player.getAttribute(STORIES_ATTRIBUTE)) || 0;
/** A save from before the flag existed that has started the quest has met her too. */
const introHeard = (player) => player.getAttribute(INTRO_ATTRIBUTE) === true ||
  require("../../quests/QuestRuntime").getRegisteredQuests().some((quest) => quest.key === "tears_of_guthix" && quest.isStarted(player));
const storiesVarbit = (player) => (introHeard(player) ? stories(player) + 1 : 0);

function questDone(player) {
  return sender(player).getVarbit(QUEST_COMPLETE_VARBIT) >= QUEST_COMPLETE;
}

const remindersOn = (player) => player.getAttribute(REMINDERS_OFF_ATTRIBUTE) !== true;

/** What Juna weighs: days to wait and XP still due since the last visit. */
function eligibility(player) {
  const last = player.getAttribute(Cave.LAST_VISIT_ATTRIBUTE);
  if (!last || typeof last !== "object") return { daysLeft: 0, adventures: true, xpDue: 0 };
  const daysLeft = Math.max(0, COOLDOWN_DAYS - (Cave.today() - (Number(last.day) || 0)));
  const gained = Cave.totalXp(player) - (Number(last.totalXp) || 0);
  const adventures = Cave.questPoints(player) > (Number(last.questPoints) || 0) || gained >= XP_SINCE_LAST_VISIT;
  return { daysLeft, adventures, xpDue: Math.max(0, XP_SINCE_LAST_VISIT - gained) };
}

function emptyHands(player) {
  const { Equipment } = api.core;
  const equipment = player.getEquipment();
  return equipment.getSlot(Equipment.WEAPON_SLOT) === -1 && equipment.getSlot(Equipment.SHIELD_SLOT) === -1;
}

// --- Variant and conditions

function fracturedArchiveDone(player) {
  const request = { player, key: "the_fractured_archive", complete: false };
  api.emitCustomEvent("quest:is-complete", request);
  return request.complete === true;
}

function selectVariant({ npcId, player }) {
  if (npcId !== junaNpcId) return null;
  // Death to the Dorgeshuun's own collecting run has its own words for Juna.
  if (Cave.isQuestRun(player)) return null;
  if (Cave.isPlaying(player)) return IN_CAVE;
  // After the Fractured Archive, her first talk turns to Ocellus and the blade.
  if (fracturedArchiveDone(player) && player.getAttribute(TFA_TALKED_ATTRIBUTE) !== true) {
    player.setAttribute(TFA_TALKED_ATTRIBUTE, true);
    return { page: "Juna", variant: TFA_VARIANT };
  }
  return null;
}

function answerCondition({ npcId, player, text, stepId }) {
  if (npcId !== junaNpcId || !questDone(player)) return null;
  const viaStory = player.getAttribute(VIA_STORY_ATTRIBUTE) === true;
  const { daysLeft, adventures } = eligibility(player);
  switch (stepId) {
    case STEP.HANDS: return !emptyHands(player);
    case STEP.NO_ADVENTURES_TALK: return !viaStory && !adventures;
    case STEP.TOO_SOON: return adventures && daysLeft > 0;
    case STEP.NO_ADVENTURES_STORY: return !adventures && daysLeft === 0;
    case STEP.NO_ADVENTURES_TOO_SOON: return !adventures && daysLeft > 0;
    case STEP.ELIGIBLE: return adventures && daysLeft === 0;
    case STEP.SAILING_EMBARGO: return false;
    case STEP.HAS_ICON: return player.getInventory().contains(api.core.ItemIdentifiers.GUTHIXIAN_ICON);
  }
  return answerProse(player, String(text ?? ""));
}

/** Her own stories ("asked ... once before") and the reminder toggle. */
function answerProse(player, text) {
  const told = stories(player);
  if (/has not asked Juna to tell them a story before/.test(text)) return told === 0;
  if (/tell them a story once before/.test(text)) return told === 1;
  if (/tell them a new story twice before/.test(text)) return told === 2;
  if (/tell them a new story thrice before/.test(text)) return told >= 3;
  const reminders = remindersOn(player);
  if (/turned off the weekly reminders/.test(text)) return !reminders;
  if (/turned on the weekly reminders/.test(text)) return reminders;
  return null;
}

// --- What the conversation does

function setStories(player, count) {
  player.setAttribute(STORIES_ATTRIBUTE, count);
  sender(player).sendVarbit(STORIES_VARBIT, storiesVarbit(player));
}

/** The end of Juna's first introduction (the quest's "A story?"). */
function markIntroHeard(player) {
  player.setAttribute(INTRO_ATTRIBUTE, true);
  sender(player).sendVarbit(STORIES_VARBIT, storiesVarbit(player));
}

/** Her story of the light creatures is heard, in the quest or after it, as the player continues past its first line. */
function markLightCreaturesHeard(player) {
  if (stories(player) < LIGHT_CREATURES_TOLD) setStories(player, LIGHT_CREATURES_TOLD);
}

function onChoice(event) {
  if (!isJuna(event) || Talk.endsAt(event)) return;
  const { player, option, playing } = event;
  if (option === OKAY_OPTION) player.setAttribute(VIA_STORY_ATTRIBUTE, false);
  // Before the quest the same words get "I have already told you my story"; the light creatures count from their own line.
  else if (option === NEW_STORY_OPTION && playing?.page !== Talk.QUEST_PAGE && stories(player) >= LIGHT_CREATURES_TOLD) setStories(player, GOBLINS_TOLD);
  else if (option === REMINDERS_ON_OPTION) player.setAttribute(REMINDERS_OFF_ATTRIBUTE, false);
  else if (option === REMINDERS_OFF_OPTION) player.setAttribute(REMINDERS_OFF_ATTRIBUTE, true);
}

function onConditionChosen({ npcId, player, stepId }) {
  if (npcId === junaNpcId && stepId === STEP.FIRST_STORY && stories(player) === 0) setStories(player, 1);
}

function onAction(event) {
  if (!isJuna(event) || Talk.endsAt(event)) return;
  const { player, stepId } = event;
  if (stepId === STEP.ENTER) {
    event.handled = true;
    event.end = true;
    const { daysLeft, adventures } = eligibility(player);
    if (Cave.isPlaying(player)) return;
    if (!questDone(player) || daysLeft > 0 || !adventures) {
      player.sendMessage("You are not yet eligible to collect the Tears of Guthix.");
      return;
    }
    if (!emptyHands(player)) {
      player.sendMessage("You must have both hands free to hold the bowl.");
      return;
    }
    Cave.enter(player);
  } else if (stepId === STEP.LEAVE) {
    Cave.finish(player);
    event.handled = true;
    event.end = true;
  } else if (NOT_ENOUGH_XP_MESSAGES.has(stepId)) {
    const { xpDue } = eligibility(player);
    player.sendMessage(String(event.text).replace("[experience due]", xpDue.toLocaleString("en-US")));
    event.handled = true;
  }
}

/** "Come back [tomorrow/in [amount] days]." */
function fillLine(request) {
  if (request.npcId !== junaNpcId || !String(request.text).includes("[tomorrow/in [amount] days]")) return;
  const { daysLeft } = eligibility(request.player);
  request.text = request.text.replace("[tomorrow/in [amount] days]", daysLeft === 1 ? "tomorrow" : `in ${daysLeft} days`);
}

// --- Awake and asleep

function anyoneNearJuna() {
  for (const player of api.core.World.getPlayers()) {
    if (player && player.getPrivateArea() === null && Cave.distanceToJuna(player) <= NEAR_JUNA_TILES) return true;
  }
  return false;
}

/** A player talks to Juna: she wakes, until nobody is about. The quest calls this with the minigame plugin off too. */
function wake() {
  if (!api || awake) return;
  awake = true;
  Cave.animateJuna(JUNA_READY);
  const { Task, TaskManager } = api.core;
  TaskManager.submit(new (class extends Task {
    constructor() { super(1); }
    execute() {
      if (Cave.isOccupied() || anyoneNearJuna()) return;
      this.stop();
      awake = false;
      Cave.animateJuna(JUNA_SLEEP);
    }
  })());
}

// --- Right-click Story

/** The verdict half of "Okay...": every condition after the stories are told. */
function verdictSteps(steps) {
  const menu = steps.find((step) => step.type === "choice");
  const okay = menu?.options?.find((option) => option.text === OKAY_OPTION);
  return (okay?.steps ?? []).filter((step) => step.type === "condition");
}

function tellStory({ player }) {
  wake();
  if (Cave.isPlaying(player)) {
    api.emitCustomEvent("npc-dialogue:start", { player, npcId: junaNpcId, variant: STORY_IN_CAVE });
    return;
  }
  player.setAttribute(VIA_STORY_ATTRIBUTE, true);
  api.emitCustomEvent("npc-dialogue:start", { player, npcId: junaNpcId, variant: STANDARD, select: verdictSteps });
}

function login({ player }) {
  if (storiesVarbit(player) > 0) sender(player).sendVarbit(STORIES_VARBIT, storiesVarbit(player));
  if (!questDone(player) || !remindersOn(player) ||
    player.getAttribute(LAST_REMINDER_ATTRIBUTE) === Cave.today()) return;
  const { daysLeft, adventures } = eligibility(player);
  if (daysLeft > 0 || !adventures) return;
  // Red, on a day's first login only (609f0313 t0 and not 133b499a t0 minutes later; d6035f9f t0 and not 303ae327 t0).
  player.sendMessage(api.core.resolveChatHighlights("@mes_hl_red@You are eligible to drink from the Tears of Guthix.</col>"));
  player.setAttribute(LAST_REMINDER_ATTRIBUTE, Cave.today());
}

function journal(request) {
  const { daysLeft, adventures, xpDue } = eligibility(request.player);
  if (daysLeft === 0 && adventures) {
    request.lines.push("I am eligible to collect the Tears of Guthix again.");
    return;
  }
  if (daysLeft > 0) request.lines.push(`I can collect the Tears again in ${daysLeft} ${daysLeft === 1 ? "day" : "days"}.`);
  if (!adventures) request.lines.push(`I must gain 1 Quest Point or ${xpDue.toLocaleString("en-US")} XP before my next visit.`);
}

module.exports = function registerJuna(pluginApi) {
  api = pluginApi;
  junaNpcId = api.core.NpcIdentifiers.JUNA;
  api.persistAttribute(STORIES_ATTRIBUTE, 0);
  api.persistAttribute(INTRO_ATTRIBUTE, false);
  api.persistAttribute(REMINDERS_OFF_ATTRIBUTE, false);
  api.persistAttribute(LAST_REMINDER_ATTRIBUTE);
  api.persistAttribute(TFA_TALKED_ATTRIBUTE, false);
  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:choice", onChoice);
  api.onCustomEvent("npc-dialogue:condition", onConditionChosen);
  api.onCustomEvent("npc-dialogue:action", onAction);
  api.onCustomEvent("npc-dialogue:line", fillLine);
  api.onObjectInteraction(JUNA_LOC_NAME, { Story: tellStory });
  api.onPlayerLogin(login);
  api.onCustomEvent("tears-of-guthix:journal", journal);
};

/** Whether an item was used on Juna, who is scenery. */
module.exports.isJuna = ({ definition }) => definition?.getName?.() === JUNA_LOC_NAME;
module.exports.INTRO_ATTRIBUTE = INTRO_ATTRIBUTE;
module.exports.introHeard = introHeard;
module.exports.markIntroHeard = markIntroHeard;
module.exports.markLightCreaturesHeard = markLightCreaturesHeard;
module.exports.LIGHT_CREATURES_LINE = LIGHT_CREATURES_LINE;
module.exports.wake = wake;
module.exports._test = { eligibility, answerCondition, verdictSteps, setApi: (value) => { api = value; junaNpcId = value.core.NpcIdentifiers.JUNA; } };
