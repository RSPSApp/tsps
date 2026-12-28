/**
 * The Forsaken Tower's people, as the live runs play them (rsprox local 1002135 ticks 26657-29913,
 * 1002193 the same route; docs/quests/the-forsaken-tower). The words are the "The Forsaken Tower"
 * transcript's (npc-dialogues.json); this unit picks its variants and does what live did around them.
 *
 * - Lady Lovakengj and Councillor Unkar: the start is live's own prompt, "Start The Forsaken Tower
 *   quest?" with Yes./No. in place of the transcript's two options (t26707); the stage is 1 with Lady
 *   Lovakengj's "Ah yes, the urgent matter..." (t26742, with the start message and the pylons' and
 *   fluids' setup) and 2 with Unkar's "Could you go to him..." (t26788). The completion comes on the
 *   continue after "Well here you go, have this then." (t29906) and her "Oh. The human is still here."
 *   once the scroll closes (t29913), which goes on as her talk after the quest.
 * - Undor: sends the player to Ignisia until she has spoken to them (the Wiki's "before talking to
 *   Ignisia"), briefs them, and the stage is 3 with "The Forsaken Tower, as it's now known..."
 *   (t27273). The hammer is handed over by using it on him (t29502) or through "Let's talk about my
 *   quest." (the Wiki's transcript); the stage is 10 with "You give Dinh's Hammer to Undor." (t29503).
 * - Ignisia: her first talk is the transcript's first-time one (live played it, t26825); having had
 *   it is what Undor waits for.
 * - Chatheads: live shows the spawned multinpcs' heads (11145, 11146, 11147, 8626), here and after the quest.
 */
module.exports = function attachForsakenTowerNpcs(api, ft) {
  const { state, common } = ft;
  const { STAGE, VARBIT } = state;
  const { NPC, VULCANA_IDS, UNKAR_IDS, JORRA_IDS, UNDOR_IDS, HEAD_BY_SPEAKER, ITEM, PAGE } = common;
  const { Skill, World, CacheDefinitions } = api.core;
  const { startTranscript, loadTranscripts, completionScrollKey, giveReward } = require("../QuestRuntime");

  const CHATHEADS = require("../data/the-forsaken-tower-chatheads.json");

  const ASSEMBLY_IDS = new Set([...VULCANA_IDS, ...UNKAR_IDS]);
  /** The quest's NPCs by the name their lines carry. */
  const TALKERS = new Map([
    ...[...VULCANA_IDS].map((id) => [id, "Lady Vulcana Lovakengj"]),
    ...[...UNKAR_IDS].map((id) => [id, "Councillor Unkar"]),
    ...[...UNDOR_IDS].map((id) => [id, "Undor"]),
    ...[...JORRA_IDS].map((id) => [id, "Jorra"]),
    [NPC.IGNISIA, "Ignisia"],
  ]);
  const quest = () => ft.quest();
  const stage = (player) => state.stage(player);

  const V = Object.freeze({
    ASSEMBLY: "the-assembly-talking-to-lady-lovakengj",
    ASSEMBLY_AGAIN: "the-assembly-talking-to-lady-lovakengj-talking-to-councillor-unkar-again",
    UNDOR_BEFORE_IGNISIA: "the-quest-for-the-hammer-talking-to-undor-before-talking-to-ignisia",
    UNDOR_BRIEFING: "the-quest-for-the-hammer-talking-to-undor-after-talking-to-ignisia",
    UNDOR_AGAIN: "the-quest-for-the-hammer-talking-to-undor-after-talking-to-ignisia-talking-to-undor-again",
    UNDOR_HANDOVER: "finishing-up-returning-to-undor",
    UNDOR_HANDOVER_AGAIN: "finishing-up-returning-to-undor-talking-to-undor-again",
    REWARD: "finishing-up-returning-to-lady-lovakengj",
  });
  const AFTER = Object.freeze({
    VULCANA: { page: "Lady Vulcana Lovakengj", variant: "standard-dialogue-after-the-forsaken-tower" },
    VULCANA_LOST_PAGE: { page: "Lady Vulcana Lovakengj", variant: "if-the-player-lost-the-memoir-page-before-using-it-on-the-memoir" },
    UNKAR: { page: "Councillor Unkar", variant: "after-completing-the-forsaken-tower-quest" },
    IGNISIA_FIRST: { page: "Ignisia", variant: "first-time-talking-to-her" },
  });

  const COND = Object.freeze({
    NO_REQUIREMENTS: "9LU1OH",
    REQUIREMENTS: "WDsS9P",
    UNDOR_NOT_COMPLETE: "yC9gQy",
    UNDOR_COMPLETE: "Ht_Cjw",
  });
  const FIREMAKING_LOW = "If the player does not have at least 50 Firemaking:";
  const FIREMAKING_OK = "If the player has at least 50 Firemaking:";
  const FIREMAKING_REQUIREMENT = 50;

  /** The transcript's "Start The Forsaken Tower quest?" marker, and its two answers. */
  const START_MARKER = "5ceuGp";
  const START_PROMPT = "Start The Forsaken Tower quest?";
  const START_OPTION = "I'm looking for a quest.";
  const DECLINE_OPTION = "Nothing.";
  const START_LINE = "Ah yes, the urgent matter with the Doors of Dinh.";
  const SENT_LINE = "Could you go to him and see what help he needs?";
  const SENT_AGAIN_LINE = "Go and speak to Undor and see what he has discovered.";
  const BRIEFED_LINE = "The Forsaken Tower, as it's now known, can be found west of Lovakengj.";
  const HAND_IN_PROMPT = "Give Dinh's Hammer to Undor?";
  const HAND_IN_MESSAGE = "w9a81Y";
  const COMPLETE_ACTION = "g4UeAw";
  const AFTER_SCROLL_ACTION = "wqFb1o";
  const QUEST_SCROLL = 153;
  /** Her line once the scroll closes (t29913). */
  const STILL_HERE = "Oh. The human is still here.";
  /** The Wiki's transcript of Lady Vulcana Lovakengj gives a lost page back with this. */
  const LOST_PAGE_LINE = "Apparently you need a reward or something? Here you go.";
  const PAGE_ADDED_VARBIT = CacheDefinitions.getVarbitId("kourend_diary_lova_teleport"); // 7920
  const WELCOME_BACK = "Welcome back, ";
  const HOW_TO_HELP = "What can I do to help?";
  const FINE_THANKS = "I'm fine thanks.";
  const ALL_THANKS = "That's all thanks.";
  const REQUIREMENT_QUEST = "client_of_kourend";

  const ownsPage = (pages) => Array.isArray(pages) && pages.some((entry) => entry?.page === PAGE);
  const scrollOwed = new WeakSet();
  /** Players in Ignisia's first talk, until she is talked to again. */
  const firstTalk = new WeakSet();

  function requirementsMet(player) {
    return common.questComplete(player, REQUIREMENT_QUEST);
  }

  /** The memoir page neither carried, banked nor on the floor, and never put in the memoirs (KourendTravelItems). */
  function lostPage(player) {
    if (!quest().isComplete(player) || common.owns(player, ITEM.MEMOIR_PAGE)) return false;
    if (player.getPacketSender().getVarbit(PAGE_ADDED_VARBIT)) return false;
    return !World.getItems().some((item) => !item.isPendingRemoval()
      && item.getOwner() === player.getUsername() && item.getItem().getId() === ITEM.MEMOIR_PAGE);
  }

  // --- Variants and conditions

  function assemblyVariant(npcId, player) {
    const current = stage(player);
    if (current >= STAGE.COMPLETE) {
      if (!VULCANA_IDS.has(npcId)) return AFTER.UNKAR;
      return lostPage(player) ? AFTER.VULCANA_LOST_PAGE : AFTER.VULCANA;
    }
    if (current >= STAGE.HAMMER_GIVEN) return V.REWARD;
    if (current >= STAGE.STARTED) return V.ASSEMBLY_AGAIN;
    return V.ASSEMBLY;
  }

  function undorVariant(player) {
    const current = stage(player);
    if (current <= STAGE.NOT_STARTED || current >= STAGE.COMPLETE) return null;
    if (current < STAGE.FIND_HAMMER) return state.talkedToIgnisia(player) ? V.UNDOR_BRIEFING : V.UNDOR_BEFORE_IGNISIA;
    if (current === STAGE.HAS_HAMMER && common.held(player, ITEM.HAMMER)) return V.UNDOR_HANDOVER;
    if (current >= STAGE.HAMMER_GIVEN) return V.UNDOR_HANDOVER_AGAIN;
    return V.UNDOR_AGAIN;
  }

  /** Her first talk; having had it is saved (Undor's "why not talk to that fiery lass?"). */
  function ignisiaVariant(player) {
    if (state.talkedToIgnisia(player)) {
      firstTalk.delete(player);
      return null;
    }
    state.setTalkedToIgnisia(player);
    firstTalk.add(player);
    return AFTER.IGNISIA_FIRST;
  }

  function selectVariant({ npcId, player }) {
    if (ASSEMBLY_IDS.has(npcId)) return assemblyVariant(npcId, player);
    if (UNDOR_IDS.has(npcId)) return undorVariant(player);
    if (npcId === NPC.IGNISIA) return ignisiaVariant(player);
    return null;
  }

  function firemaking(player) {
    return player.getSkillManager().getMaxLevel(Skill.FIREMAKING);
  }

  function answerCondition({ npcId, player, stepId, text }) {
    if (ASSEMBLY_IDS.has(npcId)) {
      if (stepId === COND.NO_REQUIREMENTS) return !requirementsMet(player);
      if (stepId === COND.REQUIREMENTS) return requirementsMet(player);
    }
    if (UNDOR_IDS.has(npcId)) {
      if (stepId === COND.UNDOR_NOT_COMPLETE) return !quest().isComplete(player);
      if (stepId === COND.UNDOR_COMPLETE) return quest().isComplete(player);
    }
    if (npcId === NPC.IGNISIA) {
      if (text === FIREMAKING_LOW) return firemaking(player) < FIREMAKING_REQUIREMENT;
      if (text === FIREMAKING_OK) return firemaking(player) >= FIREMAKING_REQUIREMENT;
    }
    return null;
  }

  /**
   * Her first talk has just told them how to help, so its menu has no "What can I do to help?" and closes with
   * "That's all thanks.", which she answers as "I'm fine thanks." (1002135 t26955-26962, 1002193 t434-438). The later
   * talks have the whole menu (ignisiaLaterMenu). No recording asks a topic in the first talk; the menu keeps its form after one.
   */
  function ignisiaMenu(notice) {
    if (!firstTalk.has(notice.player)) return;
    notice.options = (notice.options ?? []).filter((option) => option.text !== HOW_TO_HELP).map((option) => {
      if (option.text !== FINE_THANKS) return option;
      return { ...option, text: ALL_THANKS, steps: option.steps.map((step) => (step.player === FINE_THANKS ? { ...step, player: ALL_THANKS } : step)) };
    });
  }

  /**
   * Her later talk goes on from "Welcome back, brother. How may I be of assistance?" to the first talk's menu, whole
   * (rsprox.net 727 t2856-2858). The page writes a jump "above" there, which finds no menu.
   */
  function ignisiaLaterMenu() {
    return loadTranscripts(api)[AFTER.IGNISIA_FIRST.page].variants[AFTER.IGNISIA_FIRST.variant].filter((step) => step.type === "choice");
  }

  /** Live asks the start with its own prompt (t26707): "Yes." plays "I'm looking for a quest.", "No." "Nothing.". */
  function handleMenu(notice) {
    if (notice.npcId === NPC.IGNISIA) return ignisiaMenu(notice);
    if (!ASSEMBLY_IDS.has(notice.npcId) || stage(notice.player) !== STAGE.NOT_STARTED) return;
    const options = notice.options ?? [];
    const yes = options.find((option) => option.text === START_OPTION);
    const no = options.find((option) => option.text === DECLINE_OPTION);
    if (!yes || !no) return;
    notice.prompt = START_PROMPT;
    notice.options = [{ ...yes, text: "Yes." }, { ...no, text: "No." }];
  }

  // --- Lines

  /** The start (t26742): stage 1, the message, the pylons' disks on the west pylon and the table's fluids drawn. */
  function startQuest(player) {
    if (stage(player) !== STAGE.NOT_STARTED || !requirementsMet(player)) return;
    quest().setStage(player, STAGE.STARTED);
    player.sendMessage(ft.questStartMessage(player));
    ft.setUpTower(player);
  }

  function sendToUndor(player) {
    if (stage(player) === STAGE.STARTED) quest().setStage(player, STAGE.SENT_TO_UNDOR);
  }

  function briefed(player) {
    const current = stage(player);
    if (current >= STAGE.STARTED && current < STAGE.FIND_HAMMER) quest().setStage(player, STAGE.FIND_HAMMER);
  }

  /**
   * The head and its animation as live sends them, on the quest's page and in these NPCs' talks after it: the spawned
   * multinpc whatever it shows (rsprox.com 9405d6837b8244138374f753124a1f84 t9084 has 11145 with the quest complete),
   * and the recorded animation of a line data/chathead-animations.json does not have. A recorded line the talks repeat
   * where no public recording plays it keeps that animation (inferred).
   */
  function recordedHead(request) {
    const { step } = request;
    const spoken = typeof step?.player === "string";
    const speaker = spoken ? "player" : step?.speaker ?? TALKERS.get(request.npcId);
    const head = spoken ? undefined : HEAD_BY_SPEAKER[speaker];
    if (head !== undefined && head !== null) {
      request.speakerId = head;
      request.speakerName ??= speaker; // the spawned NPC's own name is "null"
    }
    const animation = CHATHEADS[speaker]?.[step?.player ?? step?.npc ?? step?.text];
    if (animation !== undefined) request.expression = animation;
  }

  function handleLine(request) {
    const { player, text } = request;
    const quests = ownsPage(request.pages);
    if (quests || TALKERS.has(request.npcId)) recordedHead(request);
    if (text === LOST_PAGE_LINE && VULCANA_IDS.has(request.npcId)) {
      request.before = () => { if (lostPage(player)) giveReward(player, ITEM.MEMOIR_PAGE, 1); };
    }
    if (request.npcId === NPC.IGNISIA && String(text).startsWith(WELCOME_BACK)) request.steps = ignisiaLaterMenu();
    if (!quests) return;
    if (typeof text !== "string") return;
    if (text.startsWith(START_LINE)) request.before = () => startQuest(player);
    else if (text.startsWith(SENT_LINE) || text.startsWith(SENT_AGAIN_LINE)) request.before = () => sendToUndor(player);
    else if (text === BRIEFED_LINE) request.before = () => briefed(player);
  }

  // --- The hammer

  /** "You give Dinh's Hammer to Undor." (t29503): the hammer goes, the stage is 10, in the item box. */
  function giveHammer(player) {
    if (stage(player) !== STAGE.HAS_HAMMER || !common.held(player, ITEM.HAMMER)) return false;
    player.getInventory().deleteNumber(ITEM.HAMMER, 1);
    quest().setStage(player, STAGE.HAMMER_GIVEN);
    return true;
  }

  /** The Yes branch after its message: Undor's thanks, as the transcript writes them. */
  function afterHandIn(steps) {
    const choice = findChoice(steps, HAND_IN_PROMPT);
    const yes = choice?.options?.find((option) => option.text === "Yes.");
    return yes?.steps?.filter((entry) => entry.id !== HAND_IN_MESSAGE) ?? [];
  }

  function findChoice(steps, prompt) {
    for (const step of steps ?? []) {
      if (step?.type === "choice" && step.prompt === prompt) return step;
      for (const option of step?.options ?? []) {
        const found = findChoice(option.steps, prompt);
        if (found) return found;
      }
      const nested = findChoice(step?.steps, prompt);
      if (nested) return nested;
    }
    return null;
  }

  /** The hammer used on Undor (t29502): no question; the item box, then his thanks. */
  function useHammerOnUndor(event) {
    const { player, itemId, npcId } = event;
    if (itemId !== ITEM.HAMMER || !UNDOR_IDS.has(npcId)) return;
    if (stage(player) !== STAGE.HAS_HAMMER) return;
    event.handled = true;
    if (!giveHammer(player)) return;
    common.box(player, "You give Dinh's Hammer to Undor.", {
      item: ITEM.HAMMER,
      then: () => startTranscript(api, player, NPC.UNDOR, PAGE, V.UNDOR_HANDOVER, afterHandIn, event.target ?? null),
    });
  }

  // --- Actions

  function handleAction(event) {
    if (!ownsPage(event.pages)) return;
    const { player, stepId } = event;
    switch (stepId) {
      case START_MARKER:
        event.handled = true;
        return;
      case HAND_IN_MESSAGE:
        if (!giveHammer(player)) {
          event.handled = true;
          event.end = true;
          return;
        }
        event.box = { items: [ITEM.HAMMER] };
        return;
      case COMPLETE_ACTION:
        event.handled = true;
        event.end = true;
        if (stage(player) !== STAGE.HAMMER_GIVEN) return;
        scrollOwed.add(player);
        quest().complete(player);
        return;
      case AFTER_SCROLL_ACTION:
        event.handled = true;
        event.end = true;
        return;
      default:
    }
  }

  /**
   * The scroll closed: "Oh. The human is still here." in place of her greeting, then the rest of her talk after the
   * quest, its menu first (rsprox.com 7880cf747f0049b1a5e6c89c08dac5d5 t1963-1966).
   */
  function scrollClosed({ player, interfaceId }) {
    if (interfaceId !== QUEST_SCROLL || completionScrollKey(player) !== quest().key || !scrollOwed.delete(player)) return;
    if (!player.isRegistered() || player.getHitpoints() <= 0) return;
    const { page, variant } = AFTER.VULCANA;
    startTranscript(api, player, NPC.VULCANA, page, variant,
      ([, ...rest]) => [{ type: "line", speaker: "Lady Vulcana Lovakengj", text: STILL_HERE }, ...rest]);
  }

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:menu", handleMenu);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("interface:closed", scrollClosed);
  api.onItemOnNpc(useHammerOnUndor);
};
