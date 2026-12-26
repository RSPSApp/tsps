/**
 * Current Affairs (members).
 *
 * The words come from the "Current Affairs" transcript page (npc-dialogues.json,
 * osrsreboxed). NPCs: Arhein (3200), Harry (3213) and Councillor Catherine
 * (14952). Catherine is missing from npc-spawns.json, so she is owner-spawned at
 * her desk (2825,3454) on login. The current duck itself (release, route, stop,
 * Collect) is sea charting's (docs/sea-charting.md); the quest speaks its lines
 * over the Catherby current through charting:duck-released, charting:complete and
 * charting:duck-collected.
 *
 * Stages (varbit 18282 "current_affairs", varp 4956 bits 0-6), as rsprox 3467
 * (a full run) sets them: 5 on starting with Arhein, 10 as Catherine hands over
 * form cr-4p, 15 at her "Then I wish you a very good day." after taking it, 20 at
 * Arhein's "A wise choice. Go and see Harry...", 25 at the player's "I'll head
 * over there right away." after the mayoral chain, 30 on the audit's last correct
 * answer, 35 as Catherine stamps the signed form, 40 as Arhein hands over the
 * duck, 45 on completion. Collecting the duck sets varbit 18602
 * (sailing_charting_current_duck_catherby_bay_complete) and leaves the stage at
 * 40, so Arhein selects "after charting the current" from that flag, as Quest
 * Helper's catherbyCharted requirement does.
 *
 * Flags in varp 4956 (cache varbits; when 3467 sets each): 18283 arhein_met on
 * Arhein's "The name's Arhein..." the first time he is spoken to; 18284 at the
 * player's "Wait... What?" before the form; 18285 as Catherine takes the filled
 * form; 18286 at Harry's "I can sell you the whole kit for 50 coins."; 18287 on
 * buying the kit; 18288 at Catherine's "Very good. In that case, let us begin.";
 * 18289 as she hands over form 7r4-5h. The eight answers (18290-18297, varp 4957)
 * are set one by one as the form is filled, the eight audit-correct bits
 * (18298-18305) one by one as the audit is answered. The persisted
 * "current-affairs:*" attributes remain the save-relog source of truth; a stage
 * move that waits for the end of a conversation is caught up from them if the
 * player walks away first.
 *
 * Every hand-out box is an item box as 3467 shows it (MESSAGE_BOXES): the form,
 * the kit (net and fishbowl), the mayor, form 7r4-5h, the signed form and mayor,
 * the duck; "You share details..." is a plain statement box.
 *
 * Rewards (OSRS Wiki): 1 Quest point, 1,400 Sailing XP, 1,000 Fishing XP,
 * 25 sawmill coupon (oak plank); the player keeps the current duck and the Mayor
 * of Catherby and unlocks sea charting/current. XP is granted in onReward.
 *
 * Gaps/approximations:
 * - Form cr-4p is filled through the transcript's chatbox questions and the
 *   answers are replayed from the persisted attribute. Catherine's audit
 *   resolves *after* the questions, which the transcript flatten cannot do
 *   (conditions are resolved before the menus are shown), so the audit is one
 *   conversation built from the page's own steps: her intro, each question line
 *   and menu (an action step records the answer), then her passed or failed
 *   branch. On a wrong answer only the missed questions are re-asked, as the
 *   Wiki notes.
 * - Charting the Catherby current (sea charting's current_duck_catherby_bay task)
 *   is the "charting" step.
 * - Arhein has no post-quest variant on the quest page. A completed player with
 *   the duck gets Arhein's own page (its "lost the mayor" option included) without
 *   its "What's with the duck?", which only leads into the quest; without the duck,
 *   Quest Helper lets Arhein replace the reward, so the recorded without-duck
 *   branch is reused.
 *   Catherine's and Harry's post-quest pages are used as-is.
 * - The mayor's Consult/Feed item options use the Mayor of Catherby item page.
 * - The charcoal is required to use Form cr-4p's "Fill-in" but is not consumed;
 *   its refusal ("You'll need some charcoal to fill in the form with.", an item
 *   box with the form) is from rsprox 3467.
 * - In no public recording found, so from the Wiki only: the lost-kit, lost-form,
 *   lost-duck and lost-mayor branches, and a wrong audit answer. The cabinet's
 *   charcoal box is rsprox a1f3b1ae's (t672).
 * - "Councillor Catherine looks over the form." (the Wiki's, before either
 *   branch) is not shown for a filled form in 3467, nor the repeated "Yes, I have
 *   it here."; both are kept for an unfilled form.
 */
module.exports = function registerCurrentAffairsQuest(api) {
  const { Item, Skill, ItemIdentifiers, Location, NpcIdentifiers, ObjectIdentifiers } = api.core;
  const {
    questClosed,
    questStartMessage,
    registerQuest,
    refreshQuestList,
    loadTranscripts,
    getRegisteredQuests,
  } = require("../QuestRuntime");
  const { gone } = require("../../world/ScopedTalks");
  const PAGE = "Current Affairs";
  const MAYOR_PAGE = "Mayor of Catherby"; // the item's own page
  const { ownsAnywhere } = require("../OwnedItems.Quests");
  const talks = require("../currentaffairs/Talk.CurrentAffairs")(api);
  const setHead = require("../currentaffairs/Heads.CurrentAffairs")([PAGE, MAYOR_PAGE]);

  // NPCs (cache ids; NpcIdentifiers comments).
  const ARHEIN_NPC_ID = NpcIdentifiers.ARHEIN; // 3200
  const HARRY_NPC_ID = NpcIdentifiers.HARRY; // 3213
  const CATHERINE_NPC_ID = NpcIdentifiers.COUNCILLOR_CATHERINE; // 14952
  const MAYOR_NPC_ID = NpcIdentifiers.MAYOR_OF_CATHERBY; // 15050, chathead for Consult

  // Items (cache ids; ItemIdentifiers comments).
  const CHARCOAL_ITEM_ID = ItemIdentifiers.CHARCOAL; // 973
  const COINS_ITEM_ID = ItemIdentifiers.COINS; // 995
  const TINY_NET_ITEM_ID = ItemIdentifiers.TINY_NET; // 6674
  const FORM_CR_4P_ITEM_ID = ItemIdentifiers.FORM_CR_4P; // 31327
  const FORM_7R4_5H_ITEM_ID = ItemIdentifiers.FORM_7R4_5H; // 31328, unsigned
  const FORM_7R4_5H_SIGNED_ITEM_ID = ItemIdentifiers.FORM_7R4_5H_2; // 31329, signed
  const MAYORAL_FISHBOWL_ITEM_ID = ItemIdentifiers.MAYORAL_FISHBOWL; // 31330
  const MAYOR_ITEM_ID = ItemIdentifiers.MAYOR_OF_CATHERBY; // 31331
  const CURRENT_DUCK_ITEM_ID = ItemIdentifiers.CURRENT_DUCK; // 31805
  const SEAWEED_BOWL_ITEM_ID = 6669; // Kandarin Diary pet fish
  const FISH_FOOD_ITEM_ID = ItemIdentifiers.FISH_FOOD; // 272
  const SAWMILL_COUPON_ITEM_ID = ItemIdentifiers.SAWMILL_COUPON_OAK_PLANK_; // 32085

  // Objects (cache ids; ObjectIdentifiers comments).
  const CABINET_OBJECT_ID = ObjectIdentifiers.CABINET_60; // 58193, Councillor's office
  const AQUARIUM_OBJECT_ID = ObjectIdentifiers.AQUARIUM; // 10091, Harry's shop

  const VARP_CURRENT_AFFAIRS = 4956; // "current_affairs_main"
  const VARBIT_CURRENT_AFFAIRS_STAGE = 18282; // "current_affairs", varp 4956 bits 0-6
  const VARBIT_ARHEIN_MET = 18283;
  const VARBIT_FORM_GIVEN = 18285; // set as Catherine takes the filled form (3467)
  const VARBIT_FORM_DIALOGUE = 18284;
  const VARBIT_HARRY_CHAT = 18286;
  const VARBIT_KIT_PURCHASED = 18287;
  const VARBIT_AUDIT_START = 18288;
  const VARBIT_FORM2_GIVEN = 18289;
  const VARBIT_FORM_Q1 = 18290; // q1..q8 are two bits each through 18297
  const VARBIT_FORM_Q1_CORRECT = 18298;
  const VARP_DUCK_RESET = 5038; // sea charting's: until when the released duck is out, in epoch minutes
  const DUCK_TOOL_SLOT = 2; // CurrentDuck.Charting: dismissed or stored aboard
  const MS_PER_MINUTE = 60000;

  const STAGE_STARTED = 5;
  const STAGE_FORM_GIVEN = 10;
  const STAGE_FORM_HANDED_IN = 15;
  const STAGE_MAYOR_NEEDED = 20;
  const STAGE_MAYOR_CHAINED = 25;
  const STAGE_FORM2_GIVEN = 30;
  const STAGE_SIGNED_HANDED_IN = 35;
  const STAGE_DUCK_GIVEN = 40;
  const STAGE_COMPLETE = 45; // capture 3467: 40 -> 45 on the Arhein completion action

  const START_LINE = "Thanks for the warning. I'll head over and see what I can do.";
  const AUDIT_ANSWER_ACTION = "current-affairs:audit-answer";
  const AUDIT_FINISH_ACTION = "current-affairs:audit-finish";
  const FORM_LOOKED_OVER_ID = "Gsxlse";
  const AUDIT_RETRY_STEP_ID = "ZlQdx9";

  // Lines whose display moves state (rsprox 3467), set just before they show.
  const ARHEIN_INTRO_LINE = "The name's Arhein.";
  const FORM_DIALOGUE_LINE = "Wait... What?";
  const FORM_HANDED_IN_LINE = "Then I wish you a very good day.";
  const HARRY_PRICE_LINE = "I can sell you the whole kit for 50 coins.";
  const HARRY_TOLD_LINE = "A wise choice. Go and see Harry at the fishing shop.";
  const MAYOR_CHAINED_LINE = "I'll head over there right away.";
  const AUDIT_BEGIN_LINE = "Very good. In that case, let us begin.";
  const FORM_HERE_LINE = "Yes, I have it here.";

  const DESTROY_CONFIRM = 584;
  const CONSULT_VARIANT = "consulting-the-mayor";
  const FISH_FOOD_VARIANT = "using-fish-food-on-the-mayor";
  // Variants played outside a Talk-to.
  const START_VARIANT = "starting-off-talking-to-arhein";
  const CABINET_SEARCH_VARIANT = "red-tape-searching-the-cabinet";
  const FORM_FILL_VARIANT = "red-tape-filling-out-form-cr-4p";
  const CATCH_MAYOR_VARIANT = "long-live-the-mayor-catching-the-mayor";
  const MAYOR_DESTROYED_VARIANT = "long-live-the-mayor-catching-the-mayor-dropping-the-mayor-of-catherby";
  const FISHBOWL_DESTROYED_VARIANT =
    "long-live-the-mayor-talking-to-harry-after-buying-the-mayoral-election-kit-dropping-the-mayoral-fishbowl";
  const DUCK_DEPLOY_VARIANT = "going-with-the-flow-deploying-the-current-duck";
  const SIGN_FORM_VARIANT = "long-live-the-mayor-having-the-mayor-sign-form-7r4-5h";
  const DUCK_COLLECT_VARIANT = "going-with-the-flow-retrieving-the-current-duck";
  const AUDIT_VARIANT = "long-live-the-mayor-talking-to-councillor-catherine-with-the-mayor";
  const FORM2_LOST_VARIANT = "long-live-the-mayor-reclaiming-the-form-after-losing-it";
  const AUDIT_CHAINED_CONDITION_ID = "sDvqog";
  const AUDIT_PASSED_CONDITION_ID = "8L9msJ";
  const AUDIT_FAILED_CONDITION_ID = "LacIZH";

  // Condition step ids on the "Current Affairs" page (research pack).
  const REQUIREMENTS_CONDITION_ID = "mNhEI-";
  const FORM_INCOMPLETE_CONDITION_ID = "fnk3vl";
  const FORM_COMPLETE_CONDITION_ID = "w0Q-_a";
  const HARRY_FULL_CONDITION_ID = "6wAio2";
  const HARRY_POOR_CONDITION_ID = "tovbj-";
  const HARRY_KIT_ROOM_CONDITION_ID = "5XSREm";
  const HARRY_KIT_NO_ROOM_CONDITION_ID = "k7BCZl";
  const MAYOR_UNCHAINED_CONDITION_ID = "4xe6Ud";
  const MAYOR_CHAINED_CONDITION_ID = "sDvqog";
  const AUDIT_NO_ROOM_CONDITION_ID = "pxUbOn";
  const FORM2_NO_ROOM_CONDITION_ID = "Em-SDp";
  const DUCK_NO_ROOM_CONDITION_ID = "eLtkRx";
  const DUCK_ROOM_CONDITION_ID = "_P702u";
  const MAYOR_LOST_CONDITION_ID = "S7lLc6";
  const FINAL_NO_ROOM_CONDITION_ID = "gZtDl3";

  // Action/message step ids whose side effects this plugin performs.
  const FORM_GIVEN_ACTION_ID = "Xu9bQv";
  const FORM_FINISHED_ACTION_ID = "0c6vLl";
  const FORM_TAKEN_ACTION_ID = "-1ABR0";
  const BUY_KIT_ACTION_ID = "z2S7Yd";
  const KIT_REPLACED_ACTION_ID = "YXGrto";
  const MAYOR_SHOWN_TO_ARHEIN_ID = "-eMfrk";
  const MAYOR_SHOWN_TO_CATHERINE_ID = "jRHmfO";
  const MAYOR_CHAINED_ACTION_ID = "N4WcCZ";
  const FORM2_GIVEN_ACTION_ID = "gAbCv_";
  const FORM2_RECLAIMED_ACTION_ID = "xPCZtP";
  const SIGNED_TAKEN_ACTION_ID = "Z8S0Nw";
  const DUCK_GIVEN_ACTION_ID = "P6m_pN";
  const DUCK_REPLACED_ACTION_ID = "VTzqPC";
  const NEW_MAYOR_ACTION_ID = "gfnjCi";
  // Arhein's own page after the quest: "I'm sorry, but I've lost the mayor." and its new mayor.
  const ARHEIN_PAGE = "Arhein";
  const ARHEIN_AFTER_QUEST_VARIANT = "subsequent-dialogue";
  const ARHEIN_DUCK_OPTION = "What's with the duck?";
  const ARHEIN_LOST_MAYOR_CONDITION_ID = "xUxvjw";
  const ARHEIN_NEW_MAYOR_ACTION_ID = "QgVqry";
  const ARHEIN_MAYOR_COUNT = "[# of replaced mayors + 27]";
  const COMPLETE_ACTION_ID = "Qgq1vn";

  // The catch: the player's 827 with sound 2603 and 1 Fishing XP.
  const CATCH_ANIMATION = 827;
  const CATCH_SOUND = 2603;
  const CATCH_FISHING_XP = 1;
  const CATCH_TICKS_AFTER_STEP = 2;
  const CONSULT_ANIMATION = 13081; // the player's, as they ask the mayor (3467)

  const CABINET_SOUND = 2582; // with the charcoal's box (rsprox a1f3b1ae t672)
  const KIT_PRICE = 50;
  const KIT_SLOTS = 2;
  const NO_ROOM = "You don't have enough inventory space.";
  const SAILING_LEVEL = 22;
  const FISHING_LEVEL = 10;
  const QUESTION_COUNT = 8;
  const MAYORS_BEFORE = 27; // Wiki trivia: replacements start after 27 mayors.

  // Councillor Catherine's desk (desk 58192 at 2824,3453, cabinet at 2827,3453).
  const CATHERINE_SPAWN = { x: 2825, y: 3454, z: 0 };
  /** The task this quest charts (sea charting's current duck tasks, cache table 154). */
  const CATHERBY_CURRENT = "current_duck_catherby_bay";

  const FORM_ANSWERS_ATTRIBUTE = "current-affairs:form-answers";
  const KIT_BOUGHT_ATTRIBUTE = "current-affairs:kit-bought";
  const MAYOR_CHAINED_ATTRIBUTE = "current-affairs:mayor-chained";
  const MAYORS_ASKED_ATTRIBUTE = "current-affairs:mayors-asked";
  const CURRENTS_CHARTED_ATTRIBUTE = "current-affairs:currents-charted";
  const STAGE_VERSION_ATTRIBUTE = "current-affairs:stage-v2";
  const ARHEIN_MET_ATTRIBUTE = "current-affairs:arhein-met";
  const FORM_HANDED_IN_ATTRIBUTE = "current-affairs:form-handed-in";
  const HARRY_CHAT_ATTRIBUTE = "current-affairs:harry-chat";
  const AUDIT_STARTED_ATTRIBUTE = "current-affairs:audit-started";
  /** Form 7r4-5h is due since the audit was passed, but not handed over yet. */
  const FORM2_OWED_ATTRIBUTE = "current-affairs:form2-owed";

  /** Message step id -> the item box 3467 shows it in (one or two items), or "statement". */
  const MESSAGE_BOXES = new Map([
    ["Xu9bQv", [FORM_CR_4P_ITEM_ID]], // Catherine hands you a form.
    ["eu_rEs", [FORM_CR_4P_ITEM_ID]], // You start looking through the questions...
    ["0c6vLl", [FORM_CR_4P_ITEM_ID]], // Mercifully, it looks like the form is finished.
    [FORM_LOOKED_OVER_ID, [FORM_CR_4P_ITEM_ID]], // Catherine looks over the form. (Wiki only)
    ["-1ABR0", [FORM_CR_4P_ITEM_ID]], // Catherine takes the completed form.
    ["Nc76YA", [CHARCOAL_ITEM_ID]], // You search the cabinet and find some charcoal. (rsprox a1f3b1ae t672)
    ["z2S7Yd", [TINY_NET_ITEM_ID, MAYORAL_FISHBOWL_ITEM_ID]], // You buy a mayoral election kit...
    ["YXGrto", [TINY_NET_ITEM_ID, MAYORAL_FISHBOWL_ITEM_ID]], // Harry gives you a tiny net... (Wiki only)
    ["Ib-MuX", [MAYORAL_FISHBOWL_ITEM_ID]], // You drop the fishbowl... (Wiki only)
    ["4Mni36", [MAYOR_ITEM_ID]], // You wave the net around...
    ["I1rrjj", [MAYOR_ITEM_ID]], // ...The Mayor of Catherby sadly dies (Wiki only)
    ["6KkslW", [MAYOR_ITEM_ID]], // the same, on the Mayor of Catherby page
    [MAYOR_SHOWN_TO_ARHEIN_ID, [MAYOR_ITEM_ID]], // You show Arhein the mayor.
    [MAYOR_CHAINED_ACTION_ID, [MAYOR_ITEM_ID]], // Arhein places a small chain in the bowl.
    [MAYOR_SHOWN_TO_CATHERINE_ID, [MAYOR_ITEM_ID]], // You show Councillor Catherine the mayor.
    [FORM2_GIVEN_ACTION_ID, [FORM_7R4_5H_ITEM_ID]], // Catherine hands you a form.
    [FORM2_RECLAIMED_ACTION_ID, [FORM_7R4_5H_ITEM_ID]], // ...after losing it (Wiki only)
    ["6m_HE-", [FORM_7R4_5H_SIGNED_ITEM_ID, MAYOR_ITEM_ID]], // The mayor eagerly signs the form...
    // 3467 shows form cr-4p's model here, not the signed form's.
    [SIGNED_TAKEN_ACTION_ID, [FORM_CR_4P_ITEM_ID]], // Catherine takes the completed form and stamps it.
    [DUCK_GIVEN_ACTION_ID, [CURRENT_DUCK_ITEM_ID]], // Arhein hands you the duck.
    [DUCK_REPLACED_ACTION_ID, [CURRENT_DUCK_ITEM_ID]], // the same, after losing him (Wiki only)
    ["EvqEcg", [CURRENT_DUCK_ITEM_ID]], // The duck recognises your boat...
    ["ME41zW", "statement"], // You share details on the currents around Catherby with Arhein.
    [NEW_MAYOR_ACTION_ID, [MAYOR_ITEM_ID]], // Arhein gives you a new mayor. (Wiki only)
    [ARHEIN_NEW_MAYOR_ACTION_ID, [MAYOR_ITEM_ID]], // the same, on Arhein's own page (Wiki only)
    ["EPiJLX", [MAYOR_ITEM_ID]], // ...the fish seems to be indicating its agreement.
    ["b-yDcN", [MAYOR_ITEM_ID]], // ...the fish seems to be indicating that it disagrees.
    ["fLB6-b", [MAYOR_ITEM_ID]], // The mayor accepts your generous donation... (Wiki only)
  ]);

  let quest;
  let transcriptPage = null;
  const fillStates = new WeakMap(); // player -> { index, answers }
  const audits = new WeakMap(); // player -> { answers, asked }
  const skipRepeatedYes = new WeakSet(); // a filled form: drop the page's second "Yes, I have it here."
  const catherineByPlayer = new WeakMap(); // player -> owner-only NPC

  const held = (player, itemId, amount = 1) => player.getInventory().getAmount(itemId) >= amount;
  /** Still theirs somewhere (pack, bank, ground, grave...): not lost, so not handed out again. */
  function owns(player, itemId) {
    if (ownsAnywhere(api, player, itemId)) return true;
    if (itemId !== MAYOR_ITEM_ID) return false;
    const request = { player, itemId, held: false };
    api.emitCustomEvent("pets:held-elsewhere", request);
    return request.held;
  }
  const duckAtSea = (player) => player.getPacketSender().getVarp(VARP_DUCK_RESET) * MS_PER_MINUTE > Date.now();
  const ownsDuck = (player) => owns(player, CURRENT_DUCK_ITEM_ID) || duckAtSea(player)
    || player.getSailing()?.tools?.includes(DUCK_TOOL_SLOT) === true;
  /** What the player lacks of the mayoral election kit. */
  const missingKit = (player) => [MAYORAL_FISHBOWL_ITEM_ID, TINY_NET_ITEM_ID].filter((itemId) => !owns(player, itemId));
  const freeSlots = (player) => player.getInventory().getFreeSlots();

  /** Whether form 7r4-5h, signed or not, is still the player's. */
  const ownsForm2 = (player) => owns(player, FORM_7R4_5H_ITEM_ID) || owns(player, FORM_7R4_5H_SIGNED_ITEM_ID);
  /** Whether they carry form cr-4p with every question answered. */
  const carriesFilledForm = (player) => held(player, FORM_CR_4P_ITEM_ID) && formAnswers(player) !== null;

  function page() {
    if (!transcriptPage) transcriptPage = loadTranscripts(api)?.[PAGE] ?? null;
    return transcriptPage;
  }

  function formAnswers(player) {
    const raw = player.getAttribute(FORM_ANSWERS_ATTRIBUTE);
    if (typeof raw !== "string" || raw.length !== QUESTION_COUNT) return null;
    const answers = raw.split("").map(Number);
    return answers.every((value) => Number.isInteger(value)) ? answers : null;
  }

  /** Mirrors the saved answers into the cache's form varbits (18290-18297, two bits each). */
  function sendFormAnswerVarbits(player, answers = formAnswers(player)) {
    for (let index = 0; index < QUESTION_COUNT; index++) {
      const value = answers ? (answers[index] + 1) : 0; // varbit 0 = unanswered
      player.getPacketSender().sendVarbit(VARBIT_FORM_Q1 + index, value);
    }
  }

  function isMayorChained(player) {
    return player.getAttribute(MAYOR_CHAINED_ATTRIBUTE) === true;
  }

  function mayorsAsked(player) {
    return Number(player.getAttribute(MAYORS_ASKED_ATTRIBUTE)) || 0;
  }

  function currentsCharted(player) {
    return player.getAttribute(CURRENTS_CHARTED_ATTRIBUTE) === true;
  }

  function meetsRequirements(player) {
    const skills = player.getSkillManager();
    const pandemonium = { player, key: "pandemonium", complete: false };
    api.emitCustomEvent("quest:is-complete", pandemonium);
    return (
      !questClosed(api, player, "current_affairs") &&
      skills.getMaxLevel(Skill.SAILING) >= SAILING_LEVEL &&
      skills.getMaxLevel(Skill.FISHING) >= FISHING_LEVEL &&
      pandemonium.complete === true &&
      freeSlots(player) >= 2 // Quest Helper: the form and the election kit need two slots
    );
  }

  /** True while another quest owns Arhein: Merlin's Crystal's stage-3 crate
   *  ride, or One Small Favour's T.R.A.S.H. / weather-report hand-ins. */
  function otherQuestOwnsArhein(player) {
    const mc = getRegisteredQuests().find((entry) => entry.key === "merlins_crystal");
    if (mc && mc.isStarted(player) && !mc.isComplete(player)) {
      const stage = mc.getStage(player);
      if (stage >= 3 && stage < 4) return true;
    }
    const osf = getRegisteredQuests().find((entry) => entry.key === "one_small_favour");
    if (!osf || !osf.isStarted(player) || osf.isComplete(player)) return false;
    const stage = osf.getStage(player);
    // One Small Favour's T.R.A.S.H. ask (88, 90) and the weather report (190, 195), varp 416.
    return stage === 88 || stage === 90 || stage === 190 || stage === 195;
  }

  // ==========================================================================
  // Variant selection
  // ==========================================================================

  function arheinVariant(player) {
    if (otherQuestOwnsArhein(player)) return null;
    const stage = quest.getStage(player);
    if (quest.isComplete(player)) {
      // Quest Helper: a lost reward duck can be replaced by Arhein. Reuse the
      // recorded without-duck branch; with the duck still theirs, Talk-to plays Arhein's
      // own page (arheinAfterQuest) and the NPC's default page stands otherwise.
      return ownsDuck(player)
        ? null
        : "going-with-the-flow-talking-to-arhein-without-the-duck";
    }
    if (stage === 0) return START_VARIANT;
    if (stage < STAGE_FORM_HANDED_IN) return "starting-off-talking-to-arhein-again";
    if (stage === STAGE_FORM_HANDED_IN) return "long-live-the-mayor-talking-to-arhein";
    if (stage < STAGE_MAYOR_CHAINED) {
      return held(player, MAYOR_ITEM_ID)
        ? "long-live-the-mayor-talking-to-arhein-with-the-mayor"
        : "long-live-the-mayor-talking-to-arhein-again";
    }
    if (stage <= STAGE_FORM2_GIVEN) {
      return held(player, MAYOR_ITEM_ID)
        ? "long-live-the-mayor-talking-to-arhein-with-the-mayor-again"
        : "long-live-the-mayor-talking-to-arhein-again";
    }
    if (stage === STAGE_SIGNED_HANDED_IN) return "going-with-the-flow-talking-to-arhein";
    if (stage === STAGE_DUCK_GIVEN) {
      if (currentsCharted(player)) return "going-with-the-flow-talking-to-arhein-after-charting-the-current";
      return ownsDuck(player)
        ? "going-with-the-flow-talking-to-arhein-again"
        : "going-with-the-flow-talking-to-arhein-without-the-duck";
    }
    return "going-with-the-flow-talking-to-arhein-after-charting-the-current";
  }

  function harryVariant(player) {
    const stage = quest.getStage(player);
    if (quest.isComplete(player)) return null; // falls back to Harry's own page
    // Quest Helper's stage 20 is "go and see Harry about a replacement".
    if (stage < STAGE_MAYOR_NEEDED) return null;
    if (owns(player, MAYOR_ITEM_ID)) return "long-live-the-mayor-catching-the-mayor-talking-to-harry-after-catching-the-mayor";
    if (missingKit(player).length === 0) return "long-live-the-mayor-talking-to-harry-after-buying-the-mayoral-election-kit";
    if (player.getAttribute(KIT_BOUGHT_ATTRIBUTE) === true) {
      return "long-live-the-mayor-talking-to-harry-after-buying-the-mayoral-election-kit-talking-to-harry-after-buying-and-losing-the-kit";
    }
    return "long-live-the-mayor-talking-to-harry";
  }

  function catherineVariant(player) {
    const stage = quest.getStage(player);
    if (stage === 0) return null; // standard Councillor Catherine dialogue
    if (stage === STAGE_STARTED) return "red-tape-talking-to-councillor-catherine";
    if (stage <= STAGE_FORM_GIVEN) {
      return owns(player, FORM_CR_4P_ITEM_ID)
        ? "red-tape-talking-to-councillor-catherine-again"
        : "red-tape-talking-to-councillor-catherine";
    }
    if (stage === STAGE_FORM_HANDED_IN) {
      return "red-tape-talking-to-councillor-catherine-after-handing-in-form-cr-4p";
    }
    if (stage < STAGE_FORM2_GIVEN) {
      if (!held(player, MAYOR_ITEM_ID)) return "long-live-the-mayor-talking-to-councillor-catherine-without-the-mayor";
      return AUDIT_VARIANT;
    }
    if (stage === STAGE_FORM2_GIVEN) {
      if (held(player, FORM_7R4_5H_SIGNED_ITEM_ID)) {
        return "long-live-the-mayor-handing-in-the-signed-form-to-councillor-catherine";
      }
      // Without room for it she asks for some there, whether the form is due or lost.
      return ownsForm2(player) || freeSlots(player) < 1
        ? "long-live-the-mayor-talking-to-councillor-catherine-after-giving-all-correct-answers"
        : FORM2_LOST_VARIANT;
    }
    return "long-live-the-mayor-talking-to-councillor-catherine-after-handing-in-the-signed-form";
  }

  /**
   * 3467 moves the stage at the end of two conversations (15 after the form is
   * taken, 25 after the chain); a player who walks away before that line keeps
   * the earlier stage, so it is caught up from what already happened.
   */
  function catchUpStage(player) {
    if (quest.isComplete(player)) return;
    const stage = quest.getStage(player);
    if (stage < STAGE_FORM_HANDED_IN && player.getAttribute(FORM_HANDED_IN_ATTRIBUTE) === true) {
      quest.setStage(player, STAGE_FORM_HANDED_IN);
    }
    if (quest.getStage(player) < STAGE_MAYOR_CHAINED && isMayorChained(player)) {
      quest.setStage(player, STAGE_MAYOR_CHAINED);
    }
  }

  function selectVariant({ npcId, player }) {
    if (npcId === ARHEIN_NPC_ID || npcId === HARRY_NPC_ID || npcId === CATHERINE_NPC_ID) catchUpStage(player);
    if (npcId === ARHEIN_NPC_ID) return arheinVariant(player);
    if (npcId === HARRY_NPC_ID) return harryVariant(player);
    if (npcId === CATHERINE_NPC_ID) return catherineVariant(player);
    return null;
  }

  // ==========================================================================
  // Condition answers
  // ==========================================================================

  function answerCondition({ npcId, player, stepId }) {
    if (npcId !== ARHEIN_NPC_ID && npcId !== HARRY_NPC_ID && npcId !== CATHERINE_NPC_ID) {
      return null;
    }
    switch (stepId) {
      case REQUIREMENTS_CONDITION_ID:
        return !meetsRequirements(player);
      case FORM_INCOMPLETE_CONDITION_ID:
        return !carriesFilledForm(player);
      case FORM_COMPLETE_CONDITION_ID:
        return carriesFilledForm(player);
      case HARRY_FULL_CONDITION_ID:
        return freeSlots(player) < KIT_SLOTS;
      case HARRY_POOR_CONDITION_ID:
        return !held(player, COINS_ITEM_ID, KIT_PRICE);
      case HARRY_KIT_ROOM_CONDITION_ID:
        return freeSlots(player) >= missingKit(player).length;
      case DUCK_ROOM_CONDITION_ID:
        return freeSlots(player) >= 1;
      case HARRY_KIT_NO_ROOM_CONDITION_ID:
        return freeSlots(player) < missingKit(player).length;
      case FORM2_NO_ROOM_CONDITION_ID:
        return !ownsForm2(player) && freeSlots(player) < 1;
      case AUDIT_NO_ROOM_CONDITION_ID:
      case DUCK_NO_ROOM_CONDITION_ID:
      case FINAL_NO_ROOM_CONDITION_ID:
        return freeSlots(player) < 1;
      case MAYOR_UNCHAINED_CONDITION_ID:
        return !isMayorChained(player);
      case MAYOR_CHAINED_CONDITION_ID:
        return isMayorChained(player);
      // The audit verdict is decided by the plugin after the questions; if the
      // transcript reaches these, take the "incorrect" path rather than pass.
      case AUDIT_PASSED_CONDITION_ID:
        return false;
      case AUDIT_FAILED_CONDITION_ID:
        return true;
      case MAYOR_LOST_CONDITION_ID:
        return !owns(player, MAYOR_ITEM_ID);
      case ARHEIN_LOST_MAYOR_CONDITION_ID:
        // A banked mayor isn't lost (inferred; Wiki: "If the player has lost the Mayor of Catherby").
        return quest.isComplete(player) && !owns(player, MAYOR_ITEM_ID);
      default:
        return null;
    }
  }

  // ==========================================================================
  // The quiz: form cr-4p and Catherine's audit
  // ==========================================================================

  function formQuestions() {
    const record = page();
    const variant = record?.variants?.[FORM_FILL_VARIANT];
    if (!Array.isArray(variant)) return [];
    return variant
      .filter((step) => step.type === "choice" && step.options?.length)
      .map((step) => ({
        title: step.prompt ?? "Select an Option",
        options: step.options.map((option) => String(option.text)),
      }));
  }

  let auditDataCache;
  function auditData() {
    if (auditDataCache !== undefined) return auditDataCache;
    const record = page();
    const variant = record?.variants?.[AUDIT_VARIANT];
    if (!Array.isArray(variant)) return (auditDataCache = null);
    const chained = variant.find(
      (step) => step.type === "condition" && step.id === AUDIT_CHAINED_CONDITION_ID
    );
    const steps = chained?.steps;
    const firstChoice = Array.isArray(steps)
      ? steps.findIndex((step) => step.type === "choice" && step.options?.length)
      : -1;
    if (firstChoice < 1) return (auditDataCache = null);
    const questions = [];
    for (let index = firstChoice; index < steps.length; index++) {
      const step = steps[index];
      if (step.type !== "choice" || !step.options?.length) continue;
      const line = steps[index - 1]?.type === "line" ? steps[index - 1] : null;
      questions.push({ line, prompt: step.prompt, options: step.options.map((option) => String(option.text)) });
    }
    const branch = (id) => steps.find((step) => step.type === "condition" && step.id === id)?.steps ?? [];
    auditDataCache = {
      // Her greeting and the shown mayor, then the chained branch up to the first question's line.
      intro: [...variant.slice(0, variant.indexOf(chained)), ...steps.slice(0, firstChoice - 1)],
      questions,
      passed: branch(AUDIT_PASSED_CONDITION_ID),
      // The page's "asks the questions the player missed" marker is the re-asking itself.
      failed: branch(AUDIT_FAILED_CONDITION_ID).filter((step) => step.id !== AUDIT_RETRY_STEP_ID),
    };
    return auditDataCache;
  }

  /** The asked questions as transcript steps: her line, the menu, an answer action per option; then the verdict. */
  function auditQuestionSteps(indices) {
    const steps = [];
    for (const questionIndex of indices) {
      const question = auditData().questions[questionIndex];
      if (!question) continue;
      if (question.line) steps.push(question.line);
      steps.push({
        type: "choice",
        prompt: question.prompt,
        options: question.options.map((text, optionIndex) => ({
          text,
          steps: [{ type: "action", action: AUDIT_ANSWER_ACTION, question: questionIndex, answer: optionIndex }],
        })),
      });
    }
    steps.push({ type: "action", action: AUDIT_FINISH_ACTION });
    return steps;
  }

  function startAudit(player, npc) {
    const data = auditData();
    if (!data) return false;
    fillStates.delete(player);
    audits.set(player, { answers: [], asked: [] });
    const steps = [...data.intro, ...auditQuestionSteps(data.questions.map((_, index) => index))];
    return talks.play(player, CATHERINE_NPC_ID, PAGE, AUDIT_VARIANT, { npc, select: () => steps });
  }

  /** One audit answer: recorded, and its correct bit set at once, as 3467 does. */
  function answerAudit(event) {
    const audit = audits.get(event.player);
    const { question, answer } = event.step ?? {};
    if (!audit || !Number.isInteger(question) || !Number.isInteger(answer)) return;
    audit.answers[question] = answer;
    audit.asked.push(question);
    const expected = formAnswers(event.player);
    const correct = !expected || expected[question] === answer;
    event.player.getPacketSender().sendVarbit(VARBIT_FORM_Q1_CORRECT + question, correct ? 1 : 0);
  }

  /** After the asked questions: her passed branch (stage 30), or the missed questions again. */
  function finishAudit(event) {
    const { player } = event;
    const audit = audits.get(player);
    if (!audit) return;
    const expected = formAnswers(player);
    const asked = [...new Set(audit.asked)];
    // A stage-jumped player (no stored answers) is passed rather than looped.
    const wrong = expected ? asked.filter((index) => audit.answers[index] !== expected[index]) : [];
    if (wrong.length === 0) {
      audits.delete(player);
      if (quest.getStage(player) < STAGE_FORM2_GIVEN) quest.setStage(player, STAGE_FORM2_GIVEN);
      player.setAttribute(FORM2_OWED_ATTRIBUTE, true);
      // Capture 3467 leaves the completed form's answers and correctness bits
      // in place after the audit; they are part of the saved post-quest state.
      const packet = player.getPacketSender();
      for (let index = 0; index < QUESTION_COUNT; index++) packet.sendVarbit(VARBIT_FORM_Q1_CORRECT + index, 1);
      sendFormAnswerVarbits(player, expected);
      event.steps = auditData().passed;
      return;
    }
    audits.set(player, { answers: [], asked: [] });
    event.steps = [...auditData().failed, ...auditQuestionSteps(wrong)];
  }

  // ==========================================================================
  // Dialogue side effects
  // ==========================================================================

  function handleChoice(event) {
    const state = fillStates.get(event.player);
    if (event.end || !state || event.npcId !== CATHERINE_NPC_ID) return;
    const question = formQuestions()[state.index];
    if (!question) return;
    const optionIndex = question.options.indexOf(String(event.option));
    if (optionIndex < 0) return;
    state.answers[state.index] = optionIndex;
    // 3467 sets each answer's varbit as it is chosen.
    event.player.getPacketSender().sendVarbit(VARBIT_FORM_Q1 + state.index, optionIndex + 1);
    state.index++;
  }

  function setFlag(player, attribute, varbit) {
    player.setAttribute(attribute, true);
    player.getPacketSender().sendVarbit(varbit, 1);
  }

  /** State 3467 moves as a line shows (`before`), and the Wiki's "[X]" in Arhein's "mayor [X]" line. */
  function handleDialogueLine(event) {
    const { player, npcId, text } = event;
    if (typeof text !== "string") return;
    if (npcId === ARHEIN_NPC_ID) {
      if (text === START_LINE && quest.getStage(player) === 0) {
        event.before = () => {
          quest.setStage(player, STAGE_STARTED);
          player.sendMessage(questStartMessage(player, PAGE));
        };
      } else if (text.startsWith(ARHEIN_INTRO_LINE)) {
        event.before = () => setFlag(player, ARHEIN_MET_ATTRIBUTE, VARBIT_ARHEIN_MET);
      } else if (text.startsWith(HARRY_TOLD_LINE) && quest.getStage(player) === STAGE_FORM_HANDED_IN) {
        event.before = () => quest.setStage(player, STAGE_MAYOR_NEEDED);
      } else if (text === MAYOR_CHAINED_LINE && isMayorChained(player)) {
        event.before = () => {
          if (quest.getStage(player) < STAGE_MAYOR_CHAINED) quest.setStage(player, STAGE_MAYOR_CHAINED);
        };
      }
      // The quest page writes the count as [X], Arhein's own page as "[# of replaced mayors + 27]".
      const count = text.includes("[X]") ? "[X]" : text.includes(ARHEIN_MAYOR_COUNT) ? ARHEIN_MAYOR_COUNT : null;
      if (count) event.text = text.replace(count, String(MAYORS_BEFORE + mayorsAsked(player)));
      return;
    }
    if (npcId === HARRY_NPC_ID) {
      if (text.startsWith(HARRY_PRICE_LINE)) event.before = () => setFlag(player, HARRY_CHAT_ATTRIBUTE, VARBIT_HARRY_CHAT);
      return;
    }
    if (npcId !== CATHERINE_NPC_ID) return;
    if (text === FORM_DIALOGUE_LINE) {
      event.before = () => player.getPacketSender().sendVarbit(VARBIT_FORM_DIALOGUE, 1);
    } else if (text === FORM_HERE_LINE && skipRepeatedYes.has(player)) {
      skipRepeatedYes.delete(player);
      event.skip = true;
    } else if (text === FORM_HANDED_IN_LINE && player.getAttribute(FORM_HANDED_IN_ATTRIBUTE) === true) {
      event.before = () => {
        if (quest.getStage(player) < STAGE_FORM_HANDED_IN) quest.setStage(player, STAGE_FORM_HANDED_IN);
      };
    } else if (text === AUDIT_BEGIN_LINE && audits.has(player)) {
      event.before = () => setFlag(player, AUDIT_STARTED_ATTRIBUTE, VARBIT_AUDIT_START);
    }
  }

  /** The box 3467 shows a hand-out in, by its message step id. */
  function boxMessage(event) {
    const box = MESSAGE_BOXES.get(event.stepId);
    if (!box) return;
    event.box = box === "statement" ? { statement: true } : { items: box };
  }

  /** Ends the talk at this box, which does not show: what it hands over or takes is not there (any more). */
  function refuse(event) {
    event.handled = true;
    event.end = true;
    event.box = undefined;
  }

  /** Gives the items, or ends the talk with nothing given when they do not all fit. Whether they were given. */
  function handOver(event, ...itemIds) {
    const { player } = event;
    if (freeSlots(player) < itemIds.length) {
      refuse(event);
      player.sendMessage(NO_ROOM);
      return false;
    }
    for (const itemId of itemIds) player.getInventory().adds(itemId, 1);
    return true;
  }

  /** "Councillor Catherine hands you a form." (cr-4p): at the first talk, or after losing it. */
  function giveForm(event) {
    const { player } = event;
    if (owns(player, FORM_CR_4P_ITEM_ID)) return refuse(event);
    if (!handOver(event, FORM_CR_4P_ITEM_ID)) return;
    player.setAttribute(FORM_ANSWERS_ATTRIBUTE, "");
    sendFormAnswerVarbits(player, null);
    if (quest.getStage(player) <= STAGE_FORM_GIVEN) quest.setStage(player, STAGE_FORM_GIVEN);
  }

  /**
   * "Mercifully, it looks like the form is finished.": the answers are saved. Filling the form is a sub-step of
   * stage 10; Quest Helper keys it on the q1-q8 varbits rather than the stage, so the stage does not move here.
   */
  function saveAnswers(event) {
    const { player } = event;
    const state = fillStates.get(player);
    fillStates.delete(player);
    const answers = (state?.answers ?? []).filter((value) => Number.isInteger(value));
    if (answers.length < QUESTION_COUNT || quest.getStage(player) >= STAGE_FORM_HANDED_IN
      || !held(player, FORM_CR_4P_ITEM_ID) || !held(player, CHARCOAL_ITEM_ID)) return refuse(event);
    player.setAttribute(FORM_ANSWERS_ATTRIBUTE, answers.join(""));
    sendFormAnswerVarbits(player, answers);
  }

  /**
   * "Councillor Catherine takes the completed form." The answers stay in the persisted attribute: Catherine's audit
   * still has to compare against them. 3467: 18285 here, the stage at her closing "Then I wish you a very good day.".
   */
  function takeForm(event) {
    const { player } = event;
    if (!carriesFilledForm(player)) return refuse(event);
    player.getInventory().deleteNumber(FORM_CR_4P_ITEM_ID, 1);
    setFlag(player, FORM_HANDED_IN_ATTRIBUTE, VARBIT_FORM_GIVEN);
  }

  /** "You buy a mayoral election kit from Harry for 50 coins." */
  function buyKit(event) {
    const { player } = event;
    if (player.getAttribute(KIT_BOUGHT_ATTRIBUTE) === true || !held(player, COINS_ITEM_ID, KIT_PRICE)) return refuse(event);
    if (!handOver(event, MAYORAL_FISHBOWL_ITEM_ID, TINY_NET_ITEM_ID)) return;
    player.getInventory().deleteNumber(COINS_ITEM_ID, KIT_PRICE);
    player.setAttribute(KIT_BOUGHT_ATTRIBUTE, true);
    player.getPacketSender().sendVarbit(VARBIT_KIT_PURCHASED, 1);
  }

  /** "Harry gives you a tiny net and a mayoral fishbowl.": what is lost of the kit. */
  function replaceKit(event) {
    const missing = missingKit(event.player);
    if (missing.length === 0) return refuse(event);
    handOver(event, ...missing);
  }

  function showMayor(event) {
    if (!held(event.player, MAYOR_ITEM_ID)) refuse(event);
  }

  /** "Arhein places a small chain in the bowl.": 3467 moves the stage at the player's "I'll head over there right away." that follows. */
  function chainMayor(event) {
    const { player } = event;
    if (!held(player, MAYOR_ITEM_ID)) return refuse(event);
    player.setAttribute(MAYOR_CHAINED_ATTRIBUTE, true);
  }

  /** "Councillor Catherine hands you a form." (7r4-5h): once the audit is passed, or after losing it. */
  function giveForm2(event) {
    const { player } = event;
    if (ownsForm2(player)) return refuse(event);
    if (!handOver(event, FORM_7R4_5H_ITEM_ID)) return;
    player.setAttribute(FORM2_OWED_ATTRIBUTE, false);
    player.getPacketSender().sendVarbit(VARBIT_FORM2_GIVEN, 1);
  }

  /** "Councillor Catherine takes the completed form and stamps it." */
  function takeSignedForm(event) {
    const { player } = event;
    if (!held(player, FORM_7R4_5H_SIGNED_ITEM_ID)) return refuse(event);
    player.getInventory().deleteNumber(FORM_7R4_5H_SIGNED_ITEM_ID, 1);
    if (quest.getStage(player) < STAGE_SIGNED_HANDED_IN) quest.setStage(player, STAGE_SIGNED_HANDED_IN);
  }

  /** "Arhein hands you the duck.": for the test, or after losing him. */
  function giveDuck(event) {
    const { player } = event;
    if (ownsDuck(player)) return refuse(event);
    if (!handOver(event, CURRENT_DUCK_ITEM_ID)) return;
    if (quest.getStage(player) < STAGE_DUCK_GIVEN) quest.setStage(player, STAGE_DUCK_GIVEN);
  }

  /** "Arhein gives you a new mayor." */
  function giveNewMayor(event) {
    const { player } = event;
    if (owns(player, MAYOR_ITEM_ID)) return refuse(event);
    if (!handOver(event, MAYOR_ITEM_ID)) return;
    player.setAttribute(MAYORS_ASKED_ATTRIBUTE, mayorsAsked(player) + 1);
  }

  /** Message step id -> what its box gives, takes or shows; each checks again there, as the talk may have begun long before. */
  const HAND_OVERS = Object.freeze({
    [FORM_GIVEN_ACTION_ID]: giveForm,
    [FORM_FINISHED_ACTION_ID]: saveAnswers,
    [FORM_TAKEN_ACTION_ID]: takeForm,
    [BUY_KIT_ACTION_ID]: buyKit,
    [KIT_REPLACED_ACTION_ID]: replaceKit,
    [MAYOR_SHOWN_TO_ARHEIN_ID]: showMayor,
    [MAYOR_SHOWN_TO_CATHERINE_ID]: showMayor,
    [MAYOR_CHAINED_ACTION_ID]: chainMayor,
    [FORM2_GIVEN_ACTION_ID]: giveForm2,
    [FORM2_RECLAIMED_ACTION_ID]: giveForm2,
    [SIGNED_TAKEN_ACTION_ID]: takeSignedForm,
    [DUCK_GIVEN_ACTION_ID]: giveDuck,
    [DUCK_REPLACED_ACTION_ID]: giveDuck,
    [NEW_MAYOR_ACTION_ID]: giveNewMayor,
    [ARHEIN_NEW_MAYOR_ACTION_ID]: giveNewMayor,
  });

  function handleAction(event) {
    const { player, npcId, stepId } = event;
    if (event.action === AUDIT_ANSWER_ACTION || event.action === AUDIT_FINISH_ACTION) {
      if (npcId !== CATHERINE_NPC_ID || !audits.has(player)) return;
      event.handled = true;
      if (event.action === AUDIT_ANSWER_ACTION) answerAudit(event);
      else finishAudit(event);
      return;
    }
    if (npcId !== ARHEIN_NPC_ID && npcId !== HARRY_NPC_ID && npcId !== CATHERINE_NPC_ID && npcId !== MAYOR_NPC_ID) return;
    if (!stepId) return;
    if (event.kind === "message") boxMessage(event);
    // A filled form goes straight to being taken in 3467: no "looks over" box, no second "Yes, I have it here."
    if (stepId === FORM_LOOKED_OVER_ID && carriesFilledForm(player)) {
      event.box = undefined;
      event.handled = true;
      skipRepeatedYes.add(player);
      return;
    }
    HAND_OVERS[stepId]?.(event);
    if (stepId === COMPLETE_ACTION_ID) {
      event.handled = true;
      event.end = true;
      if (!quest.isComplete(player) && quest.getStage(player) >= STAGE_DUCK_GIVEN && currentsCharted(player)) {
        quest.complete(player);
      }
    }
  }

  // ==========================================================================
  // Item interactions
  // ==========================================================================

  function fillForm(event) {
    const { player } = event;
    event.handled = true;
    const stage = quest.getStage(player);
    if (stage < STAGE_FORM_GIVEN || quest.isComplete(player)) return;
    if (formAnswers(player)) return;
    if (!held(player, CHARCOAL_ITEM_ID)) {
      talks.showBox(player, new api.core.ItemStatementDialogue(0, FORM_CR_4P_ITEM_ID, "You'll need some charcoal to fill in the form with."));
      return;
    }
    fillStates.set(player, { index: 0, answers: [] });
    talks.play(player, CATHERINE_NPC_ID, PAGE, FORM_FILL_VARIANT);
  }

  const RUN_TOGGLE_VARP = 173;
  const ACTION_PACKETS = new Set([
    "interface_close", "move", "movement_input", "pathfind", "interaction_stop", "emote", "logout", "teleport",
    "widget_action", "widget_target", "widget_drag", "inventory_action", "inventory_move", "inventory_use_on",
    "npc_option", "player_option", "object_option", "world_entity_option", "ground_item_action",
    "item_on_object", "item_on_npc", "item_on_player", "item_on_ground",
    "spell_on_object", "spell_on_npc", "spell_on_player", "spell_on_ground",
  ]);
  function interruptsAction(packet) {
    if (packet.option === "Examine") return false;
    return ACTION_PACKETS.has(packet.type) || (packet.type === "varp_transmit" && packet.varpId === RUN_TOGGLE_VARP);
  }

  const destroyResults = new WeakMap();
  function destroyInput({ player, packet }) {
    if (destroyResults.has(player) && interruptsAction(packet)) destroyResults.delete(player);
  }

  // DestroyItem closes its confirmation after the policy returns. Show the result once it has closed.
  function handleItemDropPolicy(event) {
    const { player, itemId } = event;
    if (itemId !== MAYOR_ITEM_ID && itemId !== MAYORAL_FISHBOWL_ITEM_ID) return;
    if (event.interfaceId !== DESTROY_CONFIRM) return;
    event.handled = true;
    event.dropToGround = false;
    player.getInventory().deleteAtSlot(event.slot, event.item.getAmount());
    const serial = player.getTeleportSerial(), sender = player.getPacketSender();
    const opens = sender.getInterruptibleInterfaceOpens(), from = player.getLocation().clone();
    destroyResults.set(player, event);
    sender.afterInterfaceRemoval(() => {
      if (destroyResults.get(player) !== event) return;
      destroyResults.delete(player);
      if (gone(player) || player.getTeleportSerial() !== serial || !from.equals(player.getLocation())
        || sender.getInterruptibleInterfaceOpens() !== opens || sender.hasModalInterface()
        || player.getInterfaceId() > 0 || player.getCreationMenu() || sender.hasInputPrompt()) return;
      if (itemId === MAYOR_ITEM_ID) talks.play(player, ARHEIN_NPC_ID, PAGE, MAYOR_DESTROYED_VARIANT);
      else talks.play(player, HARRY_NPC_ID, PAGE, FISHBOWL_DESTROYED_VARIANT);
    });
  }

  function consultMayor(event) {
    event.handled = true;
    event.player.performAnimation(new api.core.Animation(CONSULT_ANIMATION));
    talks.play(event.player, MAYOR_NPC_ID, MAYOR_PAGE, CONSULT_VARIANT);
  }

  const lastFeed = new WeakMap();

  function feedMayor(event) {
    event.handled = true;
    const { player } = event;
    const tick = api.core.World.getProcessCycle();
    if (!held(player, FISH_FOOD_ITEM_ID) || lastFeed.get(player) === tick) return;
    lastFeed.set(player, tick);
    player.getInventory().deleteNumber(FISH_FOOD_ITEM_ID, 1);
    talks.play(player, MAYOR_NPC_ID, MAYOR_PAGE, FISH_FOOD_VARIANT);
  }

  function handleSignForm(event) {
    const { player, usedItemId, usedWithItemId } = event;
    const other = usedItemId === MAYOR_ITEM_ID
      ? usedWithItemId
      : usedWithItemId === MAYOR_ITEM_ID
        ? usedItemId
        : null;
    if (other === null || !held(player, MAYOR_ITEM_ID)) return false;
    if (other === FORM_7R4_5H_ITEM_ID) {
      if (!held(player, FORM_7R4_5H_ITEM_ID)) return false;
      event.handled = true;
      player.getInventory().deleteNumber(FORM_7R4_5H_ITEM_ID, 1);
      player.getInventory().adds(FORM_7R4_5H_SIGNED_ITEM_ID, 1);
      talks.play(player, MAYOR_NPC_ID, PAGE, SIGN_FORM_VARIANT);
      return;
    }
    if (other === FISH_FOOD_ITEM_ID) return feedMayor(event);
    return false;
  }

  // ==========================================================================
  // Object interactions
  // ==========================================================================

  function searchCabinet(event) {
    const { player } = event;
    event.handled = true;
    if (quest.getStage(player) < STAGE_FORM_GIVEN || quest.isComplete(player)) return;
    if (held(player, CHARCOAL_ITEM_ID)) return;
    if (freeSlots(player) < 1) {
      player.sendMessage(NO_ROOM);
      return;
    }
    player.getInventory().adds(CHARCOAL_ITEM_ID, 1);
    player.getPacketSender().sendSound(CABINET_SOUND, 1, 0);
    talks.play(player, CATHERINE_NPC_ID, PAGE, CABINET_SEARCH_VARIANT);
  }

  const canCatchMayor = (player) => held(player, TINY_NET_ITEM_ID) && held(player, MAYORAL_FISHBOWL_ITEM_ID) && !owns(player, MAYOR_ITEM_ID);

  // WalkToTask answers one tick after the last step. Track interruptions from the original click,
  // including clicks which leave no window behind (Escape, run orb, emote, side tab).
  const catches = new WeakMap();
  const MODAL_TYPES = new Set([0, 3]);

  function catchInput({ player, packet }) {
    if ((packet.type === "object_option" && packet.id === AQUARIUM_OBJECT_ID && packet.clickType === 1)
      || (packet.type === "item_on_object" && packet.objectId === AQUARIUM_OBJECT_ID && packet.itemId === TINY_NET_ITEM_ID)) {
      catches.set(player, { serial: player.getTeleportSerial(), opens: player.getPacketSender().getInterruptibleInterfaceOpens(), interrupted: false });
    } else if (interruptsAction(packet)) interruptCatch(player);
  }

  function catchWindow({ player, type }) {
    if (MODAL_TYPES.has(type)) interruptCatch(player);
  }

  function interruptCatch(player) {
    const attempt = catches.get(player);
    if (attempt) attempt.interrupted = true;
  }

  function covered(player) {
    const sender = player.getPacketSender();
    return player.getInterfaceId() > 0 || player.getCreationMenu() != null || sender.hasInputPrompt()
      || sender.getChatboxGroupId() >= 0 || sender.getOpenSubInterfaces().some(({ type }) => MODAL_TYPES.has(type));
  }

  function catchMayor(event) {
    const { player } = event;
    const stage = quest.getStage(player);
    // Not before Arhein has explained what the mayor is.
    if (stage < STAGE_MAYOR_NEEDED || quest.isComplete(player) || !canCatchMayor(player)) return;
    event.handled = true;
    const attempt = catches.get(player);
    const interrupted = () => gone(player) || covered(player) || catches.get(player) !== attempt
      || (attempt && (attempt.interrupted || player.getTeleportSerial() !== attempt.serial
        || player.getPacketSender().getInterruptibleInterfaceOpens() !== attempt.opens));
    if (interrupted()) return;
    // Beside the tank the net goes in as the click is answered (rsprox a1f3b1ae t1023, ec55f06b t4059), after a walk
    // two ticks after its last step (3467 t4623-4625).
    const { CountdownTask, TaskManager, World } = api.core;
    const wait = player.getMovementQueue().getLastMoveCycle() + CATCH_TICKS_AFTER_STEP - World.getProcessCycle();
    if (wait <= 0) return landMayor(player);
    const from = player.getLocation().clone(), serial = player.getTeleportSerial();
    const opens = player.getPacketSender().getInterruptibleInterfaceOpens();
    TaskManager.submit(new CountdownTask(player, wait, () => {
      const here = !gone(player) && player.getTeleportSerial() === serial && from.equals(player.getLocation());
      if (here && !interrupted() && player.getPacketSender().getInterruptibleInterfaceOpens() === opens) landMayor(player);
    }));
  }

  function landMayor(player) {
    if (!canCatchMayor(player)) return;
    player.performAnimation(new api.core.Animation(CATCH_ANIMATION));
    player.getPacketSender().sendSound(CATCH_SOUND, 1, 0);
    player.getInventory().deleteNumber(MAYORAL_FISHBOWL_ITEM_ID, 1);
    player.getInventory().adds(MAYOR_ITEM_ID, 1);
    player.getSkillManager().addExperiences(Skill.FISHING, CATCH_FISHING_XP);
    talks.play(player, HARRY_NPC_ID, PAGE, CATCH_MAYOR_VARIANT);
  }

  function handleObjectInteraction(event) {
    if (event.objectId === CABINET_OBJECT_ID) {
      searchCabinet(event);
      return;
    }
    if (event.objectId !== AQUARIUM_OBJECT_ID || event.clickType !== 1) return;
    const { player } = event;
    // 3467 t4630. A suitable pet-fish bowl still belongs to the Kandarin Diary.
    if (quest.getStage(player) === STAGE_MAYOR_NEEDED && held(player, MAYOR_ITEM_ID) && held(player, TINY_NET_ITEM_ID)
      && !held(player, SEAWEED_BOWL_ITEM_ID) && !held(player, MAYORAL_FISHBOWL_ITEM_ID)) {
      event.handled = true;
      player.getPacketSender().sendTypedMessage(api.core.ChatType.SPAM, "You can't fish here as you don't have a suitable bowl to put your fish in.");
      return;
    }
    catchMayor(event);
  }

  /**
   * The aquariums are tanks in the floor; a Fish-in click sometimes failed the
   * walk-to-object reach check from a tile that item-on-object accepts
   * ("I can't reach that!"). From beside a tank, route the click to the
   * player's own tile so the handler runs, as Underground Pass' guide rope does.
   */
  function routeAquariumClick(event) {
    if (event.objectId !== AQUARIUM_OBJECT_ID || event.clickType !== 1) return;
    const playerLocation = event.player.getLocation();
    const objectLocation = event.object?.getLocation?.();
    if (!objectLocation) return;
    const distance = Math.max(
      Math.abs(playerLocation.getX() - objectLocation.getX()),
      Math.abs(playerLocation.getY() - objectLocation.getY())
    );
    if (distance > 2) return;
    event.destination = {
      x: playerLocation.getX(),
      y: playerLocation.getY(),
      z: playerLocation.getZ(),
    };
  }

  function handleTinyNetOnAquarium(event) {
    if (event.itemId !== TINY_NET_ITEM_ID || event.objectId !== AQUARIUM_OBJECT_ID) return false;
    catchMayor(event);
    return event.handled === true;
  }

  // ==========================================================================
  // The current duck
  // ==========================================================================

  /** During the quest, the duck charting Catherby's current (sea charting's CurrentDuck) speaks the quest's lines. */
  function inDuckStep(player) {
    return !quest.isComplete(player) && quest.getStage(player) >= STAGE_DUCK_GIVEN;
  }

  function duckReleased({ player, spot }) {
    if (spot !== CATHERBY_CURRENT || !inDuckStep(player)) return;
    talks.play(player, ARHEIN_NPC_ID, PAGE, DUCK_DEPLOY_VARIANT);
  }

  function currentCharted({ player, spot }) {
    if (spot !== CATHERBY_CURRENT) return;
    player.setAttribute(CURRENTS_CHARTED_ATTRIBUTE, true);
  }

  /** The duck back aboard during the quest: the quest's own retrieval lines instead of the plain box. */
  function duckCollected(event) {
    const { player, spot } = event;
    if (spot !== CATHERBY_CURRENT || !inDuckStep(player)) return;
    event.handled = true;
    talks.play(player, ARHEIN_NPC_ID, PAGE, DUCK_COLLECT_VARIANT);
  }

  // ==========================================================================
  // Talk-to: only for a player the quest has a talk for; the NPC's own page stands otherwise
  // ==========================================================================

  function talkTo(event) {
    const { player, npc, npcId } = event;
    const variant = selectVariant(event);
    if (!variant) return npcId === ARHEIN_NPC_ID && arheinAfterQuest(player, npc);
    if (npcId === ARHEIN_NPC_ID && variant === START_VARIANT && !arheinMet(player)) return arheinIntroduction(player, npc);
    // Catherine's audit takes over once the mayor she is shown has his chain.
    if (variant === AUDIT_VARIANT && isMayorChained(player) && auditData()) return startAudit(player, npc);
    if (variant === FORM2_LOST_VARIANT && player.getAttribute(FORM2_OWED_ATTRIBUTE) === true) return handOverForm2(player, npc);
    const select = npcId === HARRY_NPC_ID ? harryOptions : npcId === ARHEIN_NPC_ID ? arheinOptions : undefined;
    return talks.play(player, npcId, PAGE, variant, { npc, select });
  }

  // The repeat greeting references the first menu without repeating its answers.
  function arheinOptions(steps) {
    const shared = page().variants[START_VARIANT].find((step) => step.type === "choice").options;
    return steps.map((step) => step.type !== "choice" ? step : {
      ...step, options: step.options.map((option) => option.steps?.length ? option
        : shared.find((entry) => entry.text === option.text) ?? option),
    });
  }

  // Harry's page owns the shop, pet-fish conditions and diary actions. Keep the recorded quest labels.
  function harryOptions(steps) {
    const options = loadTranscripts(api).Harry.steps.find((step) => step.type === "choice").options;
    const shop = options.find((option) => option.steps?.some((step) => step.action === "open_shop"));
    return steps.map((step) => step.type !== "choice" ? step : {
      ...step, options: [
        { ...step.options[0], steps: shop.steps },
        step.options[1],
        ...options.filter((option) => option.condition),
        { ...step.options[2], steps: [{ player: step.options[2].text }] },
      ],
    });
  }

  /** Form 7r4-5h, not lost but never handed over (no room, or they left): her greeting, then the rest of the passed audit. Ours. */
  function handOverForm2(player, npc) {
    const { intro, passed } = auditData();
    return talks.play(player, CATHERINE_NPC_ID, PAGE, AUDIT_VARIANT, { npc, select: () => [intro[0], ...passed.slice(1)] });
  }

  /**
   * The first talk to Arhein (3467): "Hello there!", "Hello! Who are you?" and his introduction from his own page's
   * initial dialogue (which sets arhein_met), then the quest page's menu in place of its "Hello again!".
   */
  function arheinIntroduction(player, npc) {
    const intro = loadTranscripts(api)?.Arhein?.variants?.["initial-dialogue"] ?? [];
    return talks.play(player, ARHEIN_NPC_ID, PAGE, START_VARIANT, {
      npc, select: (steps) => (intro.length ? [...intro, ...steps.slice(1)] : steps),
    });
  }

  /**
   * After the quest (the duck kept): Arhein's own page, the Wiki's current menu, with its "Lost the
   * mayor" option. Its "What's with the duck?" only leads into the quest, which is over, so it goes;
   * the menu is then 3467's in-quest shape without the quest's option.
   */
  function arheinAfterQuest(player, npc) {
    if (!quest.isComplete(player) || otherQuestOwnsArhein(player)) return false;
    return talks.play(player, ARHEIN_NPC_ID, ARHEIN_PAGE, ARHEIN_AFTER_QUEST_VARIANT, { npc, select: withoutDuckOption });
  }

  const withoutDuckOption = (steps) => steps.map((step) => (step?.type === "choice"
    ? { ...step, options: step.options.filter((option) => option.text !== ARHEIN_DUCK_OPTION) }
    : step));

  function arheinMet(player) {
    return player.getAttribute(ARHEIN_MET_ATTRIBUTE) === true || quest.getStage(player) > 0;
  }

  // ==========================================================================
  // NPC spawns / session lifecycle
  // ==========================================================================

  function ensureCatherine(player) {
    const existing = catherineByPlayer.get(player);
    if (existing?.isRegistered?.()) return;
    const npc = api.spawnNpc({
      id: CATHERINE_NPC_ID,
      x: CATHERINE_SPAWN.x,
      y: CATHERINE_SPAWN.y,
      z: CATHERINE_SPAWN.z,
      wanderRadius: 0,
      owner: player,
      ownerOnly: true,
    });
    if (npc) catherineByPlayer.set(player, npc);
  }

  /** One-time move from the old 1-11 ladder to the captured 5-45 ladder. */
  function migrateStage(player) {
    if (player.getAttribute(STAGE_VERSION_ATTRIBUTE) === true) return;
    player.setAttribute(STAGE_VERSION_ATTRIBUTE, true);
    const legacy = quest.getStage(player);
    if (legacy === 0) return;
    const mapped = new Map([[1, 5], [2, 10], [3, 10], [4, 15], [5, 20], [6, 25],
      [7, 30], [8, 35], [9, 40], [10, 40], [11, 45]]).get(legacy);
    if (mapped === undefined) return; // already a captured stage, leave it
    if (legacy >= 10) {
      player.setAttribute(CURRENTS_CHARTED_ATTRIBUTE, true);
    }
    quest.setStage(player, mapped); // setStage only: no second reward on legacy completion
  }

  function handleLogin({ player }) {
    migrateStage(player);
    refreshQuestList(player);
    sendFormAnswerVarbits(player);
    const packet = player.getPacketSender();
    catchUpStage(player);
    const stage = quest.getStage(player);
    const flag = (attribute) => player.getAttribute(attribute) === true;
    const kitBought = flag(KIT_BOUGHT_ATTRIBUTE);
    // As 3467 leaves them: each flag from the moment it is set (see the header).
    packet.sendVarbit(VARBIT_ARHEIN_MET, arheinMet(player) ? 1 : 0);
    packet.sendVarbit(VARBIT_FORM_DIALOGUE, stage >= STAGE_FORM_GIVEN ? 1 : 0);
    packet.sendVarbit(VARBIT_FORM_GIVEN, stage >= STAGE_FORM_HANDED_IN || flag(FORM_HANDED_IN_ATTRIBUTE) ? 1 : 0);
    packet.sendVarbit(VARBIT_HARRY_CHAT, kitBought || flag(HARRY_CHAT_ATTRIBUTE) ? 1 : 0);
    packet.sendVarbit(VARBIT_KIT_PURCHASED, kitBought ? 1 : 0);
    packet.sendVarbit(VARBIT_AUDIT_START, stage >= STAGE_FORM2_GIVEN || flag(AUDIT_STARTED_ATTRIBUTE) ? 1 : 0);
    packet.sendVarbit(VARBIT_FORM2_GIVEN, stage >= STAGE_FORM2_GIVEN && !flag(FORM2_OWED_ATTRIBUTE) ? 1 : 0);
    for (let index = 0; index < QUESTION_COUNT; index++) {
      packet.sendVarbit(VARBIT_FORM_Q1_CORRECT + index, stage >= STAGE_FORM2_GIVEN ? 1 : 0);
    }
    // Charted before sea charting kept the charts: the task counts as charted there too.
    if (currentsCharted(player)) api.emitCustomEvent("charting:mark", { player, spot: CATHERBY_CURRENT });
    ensureCatherine(player);
  }

  function handleLogout({ player }) {
    if (!player) return;
    const catherine = catherineByPlayer.get(player);
    if (catherine) api.removeNpc(catherine);
    catherineByPlayer.delete(player);
    fillStates.delete(player);
    audits.delete(player);
  }

  // ==========================================================================
  // Journal + rewards
  // ==========================================================================

  // 3467 t5127: the completed paragraphs differ from the active ones in wording and wrapping.
  const history = [
    "<str>I spoke to Arhein on the Catherby docks. He was having",
    "<str>issues in using his newly acquired Current Duck to track the",
    "<str>local currents due to a Local By-Law preventing him from",
    "<str>doing so. I offered to look into this for him and he directed me",
    "<str>to speak with Councillor Catherine in the Council Office in",
    "<str>north east Catherby.",
    "<str>I spoke to Councillor Catherine, but rather than discussing",
    "<str>the By-Law, she first insisted that I fill out a Form to register",
    "<str>as a sailor with the Catherby Council. With that done, I asked",
    "<str>her about the By-Law, but she told me that only the Mayor of",
    "<str>Catherby would be able to have it updated. However, for",
    "<str>privacy reasons, she refused to tell me who the Mayor was.",
    "<str>I spoke to Arhein and he revealed that the Mayor of Catherby",
    "<str>was a Fish, but that it died a few days earlier. To prevent",
    "<str>Catherine from finding out about this, he directed me to talk",
    "<str>to Harry in the Catherby Fishing Shop about replacing the",
    "<str>Fish.",
    "<str>I spoke to Harry in the Catherby Fishing Shop and he helped",
    "<str>me obtain a new Mayor of Catherby from one of his",
    "<str>Aquariums.",
    "<str>I took the Mayor to Catherine to get the By-Law changed.",
    "<str>However, she first insisted that I review the Form I submitted",
    "<str>earlier with her. Once that was done, she then gave me",
    "<str>another Form which I had signed by the Mayor, finalising the",
    "<str>change to the By-Law.",
  ];

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) return [
      ...history,
      "<str>I charted the Catherby currents with the duck and kept",
      "<str>both the duck and the mayor.",
      "",
      "<col=ff0000>QUEST COMPLETE!</col>",
    ];
    if (stage >= STAGE_DUCK_GIVEN && currentsCharted(player)) return [ // t5127
      ...history.slice(0, 25),
      "<col=000080>I returned to <col=800000>Arhein<col=000080> and let him know about the <col=800000>By-Law<col=000080>",
      "<col=000080>change. He then asked me to take the <col=800000>Current Duck<col=000080> out to",
      "<col=000080>track the local currents for him, which I did. I should now",
      "<col=000080>return to him and let him know.",
    ];
    if (stage >= STAGE_DUCK_GIVEN) return [ // t4882
      ...history.slice(0, 25),
      "<col=000080>I returned to <col=800000>Arhein<col=000080> and let him know about the <col=800000>By-Law<col=000080>",
      "<col=000080>change. He asked me to take the <col=800000>Current Duck<col=000080> out to track the",
      "<col=000080>local currents for him. To do so, I'll need to sail over to the",
      "<col=000080><col=800000>Small Island<col=000080> east of the <col=800000>Catherby<col=000080> docks, release the <col=800000>Duck<col=000080>,",
      "<col=000080>follow it, and then pick it up from wherever it goes.",
    ];
    if (stage >= STAGE_SIGNED_HANDED_IN) return [ // t4827
      ...history.slice(0, 20),
      "<col=000080>I took the <col=800000>Mayor<col=000080> to <col=800000>Catherine<col=000080> to get the <col=800000>By-Law<col=000080> changed.",
      "<col=000080>However, she first insisted that I review the <col=800000>Form<col=000080> I submitted",
      "<col=000080>earlier with her. Once that was done, she then gave me",
      "<col=000080>another <col=800000>Form<col=000080> which I had signed by the <col=800000>Mayor<col=000080>, finalising the",
      "<col=000080>change to the <col=800000>By-Law<col=000080>. I should return to <col=800000>Arhein<col=000080> and let him",
      "<col=000080>know.",
    ];
    // Inferred active instructions between recorded openings.
    if (stage >= STAGE_FORM2_GIVEN) return [
      ...history.slice(0, 20),
      "<col=000080>I should get <col=800000>form 7r4-5h<col=000080> signed by the <col=800000>mayor",
      "<col=000080>and return it to Councillor Catherine.",
    ];
    if (stage >= STAGE_MAYOR_CHAINED) return [
      ...history.slice(0, 20),
      "<col=000080>I should show the <col=800000>mayor<col=000080> to <col=800000>Councillor Catherine<col=000080>.",
    ];
    if (stage >= STAGE_MAYOR_NEEDED) return owns(player, MAYOR_ITEM_ID)
      ? [...history.slice(0, 20), "<col=000080>I should show it to <col=800000>Arhein<col=000080>."]
      : [...history.slice(0, 17), "<col=000080>I should speak to <col=800000>Harry<col=000080> about replacing the fish."];
    if (stage >= STAGE_FORM_HANDED_IN) return [ // t4429
      ...history.slice(0, 6),
      "<col=000080>I spoke to <col=800000>Councillor Catherine<col=000080>, but rather than discussing",
      "<col=000080>the <col=800000>By-Law<col=000080>, she first insisted that I fill out a <col=800000>Form<col=000080> to register",
      "<col=000080>as a sailor with the <col=800000>Catherby Council<col=000080>. With that done, I asked",
      "<col=000080>her about the <col=800000>By-Law<col=000080>, but she told me that only the <col=800000>Mayor of",
      "<col=800000>Catherby<col=000080> can have it updated. However, for privacy reasons,",
      "<col=000080>she refused to tell me who the <col=800000>Mayor<col=000080> is. I should see if <col=800000>Arhein<col=000080>",
      "<col=000080>can help.",
    ];
    if (stage >= STAGE_FORM_GIVEN) return [ // t4089
      ...history.slice(0, 6),
      "<col=000080>I spoke to <col=800000>Councillor Catherine<col=000080>, but rather than discussing",
      "<col=000080>the <col=800000>By-Law<col=000080>, she instead insisted that I had to fill out a <col=800000>Form<col=000080>",
      "<col=000080>to register as a sailor with the <col=800000>Catherby Council<col=000080>. I should do",
      "<col=000080>so and then return the <col=800000>Form<col=000080> to <col=800000>Catherine<col=000080>.",
    ];
    if (stage >= STAGE_STARTED) return [ // t4034
      "<col=000080>I spoke to <col=800000>Arhein<col=000080> on the <col=800000>Catherby<col=000080> docks. He was having",
      "<col=000080>issues using his newly acquired <col=800000>Current Duck<col=000080> to track the",
      "<col=000080>local currents due to a <col=800000>By-Law<col=000080> preventing him from doing so. I",
      "<col=000080>offered to look into this for him and he directed me to speak",
      "<col=000080>with <col=800000>Councillor Catherine<col=000080> in the <col=800000>Council Office<col=000080> in north east",
      "<col=000080><col=800000>Catherby<col=000080>.",
    ];
    return [
      "I can start this quest by talking to <col=800000>Arhein</col> on the",
      "<col=800000>Catherby</col> docks.",
      "",
      "I need level 22 Sailing, level 10 Fishing and to have completed",
      "<col=800000>Pandemonium</col>.",
    ];
  }

  function grantReward(player) {
    const skills = player.getSkillManager();
    skills.addExperiences(Skill.SAILING, 1400);
    skills.addExperiences(Skill.FISHING, 1000);
    // QuestRuntime adds the first coupon. The stack is stackable, so engine
    // overflow can merge into an existing stack or drop the extra 24 at the
    // reward tile instead of silently losing them.
    player.getInventory().forceAdd(player, new Item(SAWMILL_COUPON_ITEM_ID, 24));
  }

  api.persistAttribute(FORM_ANSWERS_ATTRIBUTE, "");
  api.persistAttribute(KIT_BOUGHT_ATTRIBUTE, false);
  api.persistAttribute(MAYOR_CHAINED_ATTRIBUTE, false);
  api.persistAttribute(MAYORS_ASKED_ATTRIBUTE, 0);
  api.persistAttribute(CURRENTS_CHARTED_ATTRIBUTE, false);
  api.persistAttribute(STAGE_VERSION_ATTRIBUTE, false);
  api.persistAttribute(ARHEIN_MET_ATTRIBUTE, false);
  api.persistAttribute(FORM_HANDED_IN_ATTRIBUTE, false);
  api.persistAttribute(HARRY_CHAT_ATTRIBUTE, false);
  api.persistAttribute(AUDIT_STARTED_ATTRIBUTE, false);
  api.persistAttribute(FORM2_OWED_ATTRIBUTE, false);

  quest = registerQuest(api, {
    key: "current_affairs",
    name: "Current Affairs",
    varpId: VARP_CURRENT_AFFAIRS,
    varbitId: VARBIT_CURRENT_AFFAIRS_STAGE,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    completionJingleId: 154,
    completionJingleLengthMs: 5869,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    scrollItemId: MAYOR_ITEM_ID,
    rewardOrder: ["xp", "other", "item"],
    questPoints: 1,
    xpRewards: [
      { skillId: Skill.SAILING.getIndex(), amount: 1400, label: "Sailing" },
      { skillId: Skill.FISHING.getIndex(), amount: 1000, label: "Fishing" },
    ],
    rewardItemId: SAWMILL_COUPON_ITEM_ID,
    rewardItemLabel: "25 Sawmill coupons (oak)",
    otherRewards: ["Access to charting currents", "The current duck", "The Mayor of Catherby"],
    journalAsSent: true,
    buildJournal,
    onReward: grantReward,
  });

  talks.register();
  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:choice", handleChoice);
  api.onCustomEvent("npc-dialogue:line", handleDialogueLine);
  api.onCustomEvent("npc-dialogue:line", setHead);
  api.onItemAction("Form cr-4p", { "Fill-in": fillForm });
  api.onItemAction("Mayor of Catherby", { Consult: consultMayor, Feed: feedMayor });
  api.onItemDropPolicy(handleItemDropPolicy);
  api.onCustomEvent("player:input", destroyInput);
  api.onItemOnItem("Form 7r4-5h", "Mayor of Catherby", handleSignForm);
  api.onItemOnItem("Fish food", "Mayor of Catherby", handleSignForm);
  api.onItemOnObject("Tiny net", "Aquarium", handleTinyNetOnAquarium, { noted: false });
  api.onObjectInteraction(handleObjectInteraction);
  api.onObjectRoute(routeAquariumClick);
  api.onCustomEvent("player:input", catchInput);
  api.onCustomEvent("interface:opened", catchWindow);
  api.onNpcInteraction("Councillor Catherine", { "Talk-to": talkTo });
  api.onNpcInteraction("Arhein", { "Talk-to": talkTo });
  api.onNpcInteraction("Harry", { "Talk-to": talkTo });
  api.onCustomEvent("charting:duck-released", duckReleased);
  api.onCustomEvent("charting:complete", currentCharted);
  api.onCustomEvent("charting:duck-collected", duckCollected);
  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(handleLogout);
};
