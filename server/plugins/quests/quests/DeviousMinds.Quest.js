/**
 * Devious Minds (members).
 *
 * The words come from the "Devious Minds", "Monk (Devious Minds)" and "High Priest (Entrana)" transcript pages; this
 * plugin picks their variants, answers their conditions and carries out the quest: the mithril 2h sword ground and
 * strung into a bow-sword, the orb hidden in a pouch and smuggled onto Entrana, the theft (deviousminds/
 * Cutscene.DeviousMinds.js), the search for the monk and the report to Sir Tiffy Cashien. The journal's pages are in
 * deviousminds/Journal.DeviousMinds.js. Facts and sources: docs/quests/devious-minds/README.md.
 *
 * Durable stages (player attribute `quest.devious_minds.stage`):
 *   0 not started, 1 started, 2 slender blade ground, 3 bow-sword strung, 4 orb received, 5 orb in pouch, 6 pouch
 *   placed (the theft), 7 High Priest heard about the orb, 8 dead monk searched, 9 sent to Sir Tiffy, 10 complete.
 *
 * The client reads varbit 1465 "devious_main": 0/10/20/30/40/50/60/70/80 (stageWire). Beside it:
 *   - "devious_altar" 1466: Entrana's altar, 0 as it was, 1 with the pouch, 2 scorched; 0 again once complete.
 *   - "devious_monk" 1467: 0 the monk stands at Paterdomus, 1 a dead monk lies there, 2 neither.
 *   - "devious_monk_met", "devious_monk_orb_given", "devious_cutscene": what the player has been through.
 */
module.exports = function registerDeviousMindsQuest(api) {
  const { Animation, ItemIdentifiers, NpcIdentifiers, ObjectIdentifiers, Skill } = api.core;
  const { loadTranscripts, questStartMessage, registerQuest, refreshQuestList, startTranscript } = require("../QuestRuntime");
  const createCutscene = require("../deviousminds/Cutscene.DeviousMinds");
  const Journal = require("../deviousminds/Journal.DeviousMinds");

  const PAGE = "Devious Minds";
  const MONK_PAGE = "Monk (Devious Minds)"; // requirements gate page (flat steps)
  const PRIEST_PAGE = "High Priest (Entrana)";
  const TIFFY_PAGE = "Sir Tiffy Cashien";

  const MONK_NPC_ID = NpcIdentifiers.MONK_14; // 4563, resolved spawn 6222
  const HIGH_PRIEST_NPC_ID = NpcIdentifiers.HIGH_PRIEST; // 4062
  const MONK_NPC_IDS = new Set([MONK_NPC_ID]);
  const HIGH_PRIEST_NPC_IDS = new Set([
    HIGH_PRIEST_NPC_ID,
    NpcIdentifiers.HIGH_PRIEST_3, // 4565
  ]);
  const DEAD_MONK_NPC_ID = NpcIdentifiers.COL_00FFFF_DEAD_MONK_COL; // 4564, resolved spawn 6223
  const SIR_TIFFY_NPC_IDS = new Set([
    NpcIdentifiers.SIR_TIFFY_CASHIEN, // 4687
    NpcIdentifiers.SIR_TIFFY_CASHIEN_2, // 8045
    NpcIdentifiers.SIR_TIFFY_CASHIEN_3, // 8157
    NpcIdentifiers.SIR_TIFFY_CASHIEN_4, // 8165
    NpcIdentifiers.SIR_TIFFY_CASHIEN_5, // 8173
    NpcIdentifiers.SIR_TIFFY_CASHIEN_6, // 11021
  ]);

  const DORICS_WHETSTONE_OBJECT_ID = ObjectIdentifiers.DORICS_WHETSTONE; // 10641
  // Entrana's altar is a multi-loc with no cache name (varbit 1466 picks
  // 409/10639/10640), so it has no generated identifier (as FairyTale II notes
  // for FT1's grove wall).
  const ENTRANA_ALTAR_OBJECT_ID = 10638;

  const VARP_DEVIOUS_BASE = 622; // "devious_base"
  const VARBIT_DEVIOUS_MAIN = 1465; // "devious_main", varp 622 bits 0-7
  const ALTAR_VARBIT = 1466; // "devious_altar", varp 622 bits 22-23
  const MONK_VARBIT = 1467; // "devious_monk", varp 622 bits 27-28

  const MITHRIL_2H_SWORD_ITEM_ID = ItemIdentifiers.MITHRIL_2H_SWORD; // 1315 (1316 is its note)
  const BOW_STRING_ITEM_ID = ItemIdentifiers.BOW_STRING; // 1777
  const BOW_STRING_SPOOL_ITEM_ID = ItemIdentifiers.BOW_STRING_SPOOL; // 31052: "the bow string spool works" (Wiki)
  const SLENDER_BLADE_ITEM_ID = ItemIdentifiers.SLENDER_BLADE; // 6817
  const BOW_SWORD_ITEM_ID = ItemIdentifiers.BOW_SWORD; // 6818
  const ORB_ITEM_ID = ItemIdentifiers.ORB; // 6821
  const LARGE_POUCH_ITEM_ID = ItemIdentifiers.LARGE_POUCH; // 5512 (5513 is degraded)
  const ORB_POUCH_ITEM_ID = ItemIdentifiers.LARGE_POUCH_3; // 6819 (large pouch, Devious Minds)
  /** What an orb-filled colossal pouch may have been: a degraded one takes no orb, but older saves filled them. */
  const COLOSSAL_POUCH_ITEM_IDS = new Set([
    ItemIdentifiers.COLOSSAL_POUCH, // 26784
    ItemIdentifiers.COLOSSAL_POUCH_3, // 26786
  ]);
  const COLOSSAL_ORB_POUCH_ITEM_ID = ItemIdentifiers.COLOSSAL_POUCH_5; // 26906
  const COLOSSAL_ORB_BASE_POUCH_ATTRIBUTE = "devious-minds:colossal-orb-base-pouch";
  const SMALL_POUCH_ITEM_ID = ItemIdentifiers.SMALL_POUCH; // 5509
  const MEDIUM_POUCH_ITEM_IDS = new Set([
    ItemIdentifiers.MEDIUM_POUCH, // 5510
    ItemIdentifiers.MEDIUM_POUCH_2, // 5511
  ]);
  const GIANT_POUCH_ITEM_IDS = new Set([
    ItemIdentifiers.GIANT_POUCH, // 5514
    ItemIdentifiers.GIANT_POUCH_2, // 5515
  ]);

  const STAGE_STARTED = 1;
  const STAGE_SLENDER_BLADE = 2;
  const STAGE_BOW_SWORD = 3;
  const STAGE_ORB_GIVEN = 4;
  const STAGE_ORB_IN_POUCH = 5;
  const STAGE_ALTAR = 6;
  const STAGE_PRIEST_TOLD = 7;
  const STAGE_DEAD_MONK = 8;
  const STAGE_RETURNED = 9;
  const STAGE_COMPLETE = 10;

  // Wire values for varbit 1465 (see the header). Quest Helper's keys are the
  // stage values below; 20 is the transient "bow-sword handed in" step, and
  // the cache's completion threshold is 80.
  const WIRE_STARTED = 10;
  const WIRE_BOW_SWORD_GIVEN = 20;
  const WIRE_ORB_GIVEN = 30;
  const WIRE_CUTSCENE = 40;
  const WIRE_PRIEST_TOLD = 50;
  const WIRE_DEAD_MONK = 60;
  const WIRE_RETURNED = 70;
  const WIRE_COMPLETE = 80;

  // devious_altar's values (see the header).
  const ALTAR_PLAIN = 0;
  const ALTAR_POUCH = 1;
  const ALTAR_SCORCHED = 2;

  // devious_monk's values (see the header).
  const MONK_ALIVE = 0;
  const MONK_DEAD = 1;
  const MONK_GONE = 2;

  const GRIND_ANIMATION = 2999; // devious_human_whetstone
  const WHETSTONE_SPARKS_ANIMATION = 2998;
  const WHETSTONE_SPIN_ANIMATION = 2997;
  const GRIND_SOUND = 1485; // devious_grind
  const GRIND_TICKS = 2;
  const GRIND_REACH = 3;
  const STRING_SOUND = 2606; // string_bow
  const STRING_XP = 50;
  const PLACE_ANIMATION = 832; // human_pickuptable
  const PLACE_SOUND = 2739; // put_down
  const GREETING_ANIMATION = 568; // chathap2
  const CONFUSED_ANIMATION = 575; // chatcon1
  const SAD_ANIMATION = 610; // chatsad1
  /** Sir Tiffy's "You explain everything that happened.": the box shows this long, the screen back after the fade-in tick. */
  const EXPLAIN_TICKS = 6;
  const EXPLAIN_FADE_IN_TICK = 4;
  const COLOSSAL_FILL_LEVEL = 85;
  const COMPLETION_JINGLE = 154;
  /** How far from the altar the High Priest may stand and still be turned to after the theft. */
  const PRIEST_REACH = 20;

  const SMITHING_LEVEL = 65;
  const RUNECRAFT_LEVEL = 50;
  const FLETCHING_LEVEL = 50;

  const MET_MONK_ATTRIBUTE = "devious-minds:met-monk";
  /** The monk has promised the orb but it isn't in the player's hands yet. */
  const ORB_PENDING_ATTRIBUTE = "devious-minds:orb-pending";
  const BOW_SWORD_GIVEN_ATTRIBUTE = "devious-minds:bow-sword-given";

  // Variants on the "Devious Minds" page.
  const V_START = "starting-off-talking-to-the-monk";
  const V_MONK_AGAIN = "starting-off-talking-the-monk-again";
  const V_GRIND = "starting-off-using-the-whetstone";
  const V_STRING = "starting-off-stringing-the-slender-blade";
  const V_BRING_BOW_SWORD = "starting-off-bringing-the-monk-the-bow-sword";
  const V_AFTER_ORB = "starting-off-talking-the-monk-after-receiving-the-orb";
  const V_ORB_SMALL = "starting-off-putting-the-orb-in-a-pouch-small-pouch";
  const V_ORB_MEDIUM = "starting-off-putting-the-orb-in-a-pouch-medium-pouch";
  const V_ORB_LARGE = "starting-off-putting-the-orb-in-a-pouch-large-pouch";
  const V_ORB_GIANT = "starting-off-putting-the-orb-in-a-pouch-giant-pouch";
  const V_ORB_CHECK = "starting-off-putting-the-orb-in-a-pouch-checking-the-orb-filled-large-pouch";
  const V_ORB_EMPTY = "starting-off-putting-the-orb-in-a-pouch-emptying-the-orb-filled-large-pouch";
  const V_ORB_ON_ALTAR = "going-to-entrana-trying-to-place-the-orb-on-the-altar";
  const V_SURPRISE = "going-to-entrana-the-surprise";
  const V_PRIEST_AGAIN = "going-to-entrana-talking-to-the-high-priest-again";
  const V_FIND_DEAD_MONK = "investigating-the-surprise-finding-the-dead-monk";
  const V_RETURN_TO_PRIEST = "investigating-the-surprise-returning-to-the-high-priest-in-entrana";
  const V_PRIEST_SENT_ON = "investigating-the-surprise-talking-to-the-high-priest-again";
  const V_PRIEST_REFUSES_ITEM = "using-any-other-items-on-the-high-priest";
  const V_TIFFY_AFTER_SLUG_MENACE = "after-slug-menace";
  const V_TIFFY_REPORT = "wrapping-up-reporting-to-sir-tiffy";

  // Condition step ids (answers in answerCondition).
  const NOT_SPOKEN_CONDITION_ID = "5p0Y1-"; // has not spoken to the monk
  const SPOKEN_CONDITION_ID = "a9tUp0"; // has previously spoken to the monk
  const MISSING_SKILLS_CONDITION_ID = "GK16o9"; // lacks a quest skill requirement
  const HAS_ORB_CONDITION_ID = "6ambXW"; // still has the orb
  const LOST_ORB_CONDITION_ID = "rtLNjv"; // lost the orb
  const MEETS_REQUIREMENTS_CONDITION_ID = "qA2Npa"; // may start Devious Minds
  const MISSING_REQUIREMENTS_CONDITION_ID = "gtGd_w"; // may not start Devious Minds

  // Action/message step ids (effects in handleAction).
  const GRIND_DONE_ACTION_ID = "wcQlqp";
  const STRING_DONE_ACTION_ID = "Yfo5KF";
  const GIVE_BOW_SWORD_ACTION_ID = "5ln-VH";
  const RECEIVE_ORB_ACTION_ID = "Iv_XNp";
  const RECEIVE_ORB_AGAIN_ACTION_ID = "Kb5na-";
  const FIND_DEAD_MONK_ACTION_ID = "En9UIu";
  const COMPLETE_ACTION_ID = "WqZYOq";
  const EXPLAIN_ACTION_ID = "smJEdM";
  const POUCH_EMPTIED_ACTION_ID = "bUECvL";
  const POUCH_CHECKED_ACTION_ID = "zJibN4";
  const ORB_HIDDEN_ACTION_ID = "Foveex";
  /** Boxes that only tell the player something: the skill warning, the refusal, the wrong pouches and the bare orb. */
  const STATEMENT_ACTION_IDS = new Set(["a6edu1", "qMGs9l", "cd7p2-", "LpvEYt", "3ntKwX", "t6R6wP", FIND_DEAD_MONK_ACTION_ID]);

  // The lines the quest moves on (RSProx local recording 1003239, ticks 203-1322).
  const MET_LINE = "Before you depart, adventurer,";
  const START_LINE = "Yes, now pay attention.";
  const ORB_LINE = "Wonderful! Here is the orb.";
  const PRIEST_TOLD_LINE = "No worshipper of Saradomin";
  const RETURNED_LINE = "This is not good.";
  /** The bow-sword's talk up to its hand-over. */
  const BOW_SWORD_OPENING = new Set([
    "Hello again, adventurer. Have you brought the weapon for me?",
    "I have it right here for you.",
  ]);

  let quest;
  /** player -> whether they knew the monk as this talk began; meeting him midway must not add the second greeting. */
  const knewMonk = new WeakMap();
  /** player -> { exploded, stolen } while the theft plays: what the altar and "devious_cutscene" show by then. */
  const theft = new Map();
  /** Players whose colossal pouch came through the blast, told so after the scene. */
  const colossalSurvived = new WeakSet();
  /** player -> the pouch their orb last went into or came out of, for the box that shows it. */
  const boxPouch = new WeakMap();
  /** player -> the whetstone they last used. */
  const grinding = new WeakMap();
  /** Players whose blade is on the whetstone now, so a second click doesn't start over. */
  const busyGrinding = new WeakSet();
  const Cutscene = createCutscene(api, {
    onExplosion: (player) => markTheft(player, "exploded"),
    onTheft: (player) => markTheft(player, "stolen"),
    onInterrupted: theftOver,
    onEnd: priestAfterTheft,
  });

  function held(player, itemId, amount = 1) {
    return player.getInventory().getAmount(itemId) >= amount;
  }

  function questActive(player) {
    return quest.getStage(player) >= STAGE_STARTED && !quest.isComplete(player);
  }

  /** Durable stage -> varbit 1465 value; existing 1..10 saves are preserved. */
  function stageWire(stage, player) {
    if (stage >= STAGE_COMPLETE) return WIRE_COMPLETE;
    if (stage >= STAGE_RETURNED) return WIRE_RETURNED;
    if (stage >= STAGE_DEAD_MONK) return WIRE_DEAD_MONK;
    if (stage >= STAGE_PRIEST_TOLD) return WIRE_PRIEST_TOLD;
    if (stage >= STAGE_ALTAR) return WIRE_CUTSCENE;
    if (stage >= STAGE_ORB_GIVEN) return WIRE_ORB_GIVEN;
    if (stage === STAGE_BOW_SWORD && Number(player?.getAttribute(BOW_SWORD_GIVEN_ATTRIBUTE)) > 0) {
      return WIRE_BOW_SWORD_GIVEN;
    }
    if (stage >= STAGE_STARTED) return WIRE_STARTED;
    return 0;
  }

  function isQuestComplete(player, key) {
    const request = { player, key, complete: null };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  function meetsSkillRequirements(player) {
    const skills = player.getSkillManager();
    return (
      skills.getMaxLevel(Skill.RUNECRAFTING) >= RUNECRAFT_LEVEL &&
      skills.getCurrentLevel(Skill.FLETCHING) >= FLETCHING_LEVEL
    );
  }

  const PREREQUISITES = [
    { key: "enter_the_abyss", name: "Enter the Abyss" },
    { key: "wanted", name: "Wanted!" },
    { key: "troll_stronghold", name: "Troll Stronghold" },
    { key: "dorics_quest", name: "Doric's Quest" },
  ];

  /** The Monk (Devious Minds) page's "meets the requirements to start" check. */
  function meetsStartRequirements(player) {
    return meetsSkillRequirements(player) && PREREQUISITES.every(({ key }) => isQuestComplete(player, key));
  }

  /** The start variant's warning condition: any of the three quest skills missing. */
  function missingSkillRequirements(player) {
    const skills = player.getSkillManager();
    return (
      skills.getCurrentLevel(Skill.SMITHING) < SMITHING_LEVEL ||
      skills.getMaxLevel(Skill.RUNECRAFTING) < RUNECRAFT_LEVEL ||
      skills.getCurrentLevel(Skill.FLETCHING) < FLETCHING_LEVEL
    );
  }

  function hasOrbPouch(player) {
    return held(player, ORB_POUCH_ITEM_ID) || held(player, COLOSSAL_ORB_POUCH_ITEM_ID);
  }

  function hasOrb(player) {
    return held(player, ORB_ITEM_ID) || hasOrbPouch(player);
  }

  function metMonk(player) {
    return Number(player.getAttribute(MET_MONK_ATTRIBUTE)) > 0;
  }

  function bowSwordGiven(player) {
    return Number(player.getAttribute(BOW_SWORD_GIVEN_ATTRIBUTE)) > 0;
  }

  /** The stages between the orb's hand-out and the altar, when it can go in and out of a pouch. */
  function carriesTheOrb(player) {
    const stage = quest.getStage(player);
    return stage >= STAGE_ORB_GIVEN && stage < STAGE_ALTAR;
  }

  function varbit(name) {
    return api.core.CacheDefinitions.getVarbitId(name);
  }

  function sound(player, id) {
    player.getPacketSender().sendSound(id, 1, 0);
  }

  function later(player, ticks, action) {
    const { CountdownTask, TaskManager } = api.core;
    if (!CountdownTask || !TaskManager) return action();
    TaskManager.submit(new CountdownTask(player, ticks, () => {
      if (player.isRegistered?.() !== false) action();
    }));
  }

  function statement(player, text) {
    const { DialogueChainBuilder, StatementDialogue } = api.core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, text)));
  }

  function giveOrb(player) {
    if (held(player, ORB_ITEM_ID)) return true;
    if (player.getInventory().getFreeSlots() < 1) {
      player.sendMessage("You need a free inventory slot to take the orb.");
      return false;
    }
    player.getInventory().adds(ORB_ITEM_ID, 1);
    return true;
  }

  function journalPage(player, stage) {
    if (stage >= STAGE_COMPLETE) return "complete";
    if (stage >= STAGE_RETURNED) return "returned";
    if (stage >= STAGE_DEAD_MONK) return "bodyFound";
    if (stage >= STAGE_PRIEST_TOLD) return "priestTold";
    if (stage >= STAGE_ALTAR) return "theft";
    if (stage >= STAGE_ORB_GIVEN) return hasOrbPouch(player) ? "orbStored" : "orb";
    return held(player, BOW_SWORD_ITEM_ID) || bowSwordGiven(player) ? "weaponMade" : "started";
  }

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_STARTED) return Journal.PAGES[journalPage(player, stage)];
    const skills = player.getSkillManager();
    return Journal.unstarted([
      ...PREREQUISITES.map(({ key, name }) => ({ text: `Completion of ${name}`, met: isQuestComplete(player, key) })),
      { text: "Level 65 Smithing", met: skills.getMaxLevel(Skill.SMITHING) >= SMITHING_LEVEL },
      { text: "Level 50 Runecraft", met: skills.getMaxLevel(Skill.RUNECRAFTING) >= RUNECRAFT_LEVEL },
      { text: "Level 50 Fletching", met: skills.getMaxLevel(Skill.FLETCHING) >= FLETCHING_LEVEL },
    ]);
  }

  function grantReward(player) {
    const skills = player.getSkillManager();
    skills.addExperiences(Skill.SMITHING, 6500);
    skills.addExperiences(Skill.FLETCHING, 5000);
    skills.addExperiences(Skill.RUNECRAFTING, 5000);
  }

  /** Which transcript variant each quest NPC plays, by stage; the stages move on the lines themselves (handleLine). */
  function selectVariant({ npcId, player }) {
    if (!player) return null;
    const stage = quest.getStage(player);
    if (MONK_NPC_IDS.has(npcId)) {
      knewMonk.set(player, metMonk(player));
      // The requirements gate lives in the Monk page's own conditions.
      if (stage === 0) return meetsStartRequirements(player) ? V_START : { page: MONK_PAGE };
      if (stage >= STAGE_ORB_GIVEN) return V_AFTER_ORB;
      return held(player, BOW_SWORD_ITEM_ID) || bowSwordGiven(player) ? V_BRING_BOW_SWORD : V_MONK_AGAIN;
    }
    if (HIGH_PRIEST_NPC_IDS.has(npcId)) {
      if (stage === STAGE_ALTAR) return V_SURPRISE;
      if (stage === STAGE_PRIEST_TOLD) return V_PRIEST_AGAIN;
      if (stage === STAGE_DEAD_MONK) return V_RETURN_TO_PRIEST;
      if (stage === STAGE_RETURNED) return V_PRIEST_SENT_ON;
      return null;
    }
    if (SIR_TIFFY_NPC_IDS.has(npcId) && stage === STAGE_RETURNED) return V_TIFFY_REPORT;
    return null;
  }

  /** Answers the pages' prose conditions. */
  function answerCondition({ npcId, player, stepId }) {
    if (!player || !MONK_NPC_IDS.has(npcId)) return null;
    if (stepId === NOT_SPOKEN_CONDITION_ID) return !(knewMonk.get(player) ?? metMonk(player));
    if (stepId === SPOKEN_CONDITION_ID) return knewMonk.get(player) ?? metMonk(player);
    if (stepId === MISSING_SKILLS_CONDITION_ID) return missingSkillRequirements(player);
    if (stepId === HAS_ORB_CONDITION_ID) return hasOrb(player);
    if (stepId === LOST_ORB_CONDITION_ID) return !hasOrb(player);
    if (stepId === MEETS_REQUIREMENTS_CONDITION_ID) return meetsStartRequirements(player);
    if (stepId === MISSING_REQUIREMENTS_CONDITION_ID) return !meetsStartRequirements(player);
    return null;
  }

  function meetMonk(player) {
    if (metMonk(player)) return;
    player.setAttribute(MET_MONK_ATTRIBUTE, 1);
    sendQuestVarbits(player);
  }

  function startQuest(player) {
    // The start talk is only played to someone who meets the requirements; a boost that runs out during it doesn't count.
    if (quest.getStage(player) !== 0 || !PREREQUISITES.every(({ key }) => isQuestComplete(player, key))) return;
    meetMonk(player);
    quest.setStage(player, STAGE_STARTED);
    player.sendMessage(questStartMessage(player, PAGE));
  }

  /** Moves the quest on from exactly `from`, so a line heard again changes nothing. */
  function advance(player, from, to) {
    if (quest.getStage(player) === from) quest.setStage(player, to);
  }

  function orbHandedOver(player) {
    if (bowSwordGiven(player) && questActive(player) && quest.getStage(player) < STAGE_ORB_GIVEN) {
      player.setAttribute(ORB_PENDING_ATTRIBUTE, 1);
      quest.setStage(player, STAGE_ORB_GIVEN);
    }
  }

  /** What a line does as it shows, by how it opens. */
  const LINE_EFFECTS = [
    [MET_LINE, meetMonk],
    [START_LINE, startQuest],
    [ORB_LINE, orbHandedOver],
    [PRIEST_TOLD_LINE, (player) => advance(player, STAGE_ALTAR, STAGE_PRIEST_TOLD)],
    [RETURNED_LINE, (player) => advance(player, STAGE_DEAD_MONK, STAGE_RETURNED)],
  ];

  /** The page's lines: the ones the quest moves on, those the player's progress leaves out, and their expressions. */
  function handleLine(event) {
    const { player, text, playing } = event;
    if (!player || playing?.page !== PAGE) return;
    const effect = LINE_EFFECTS.find(([opening]) => text.startsWith(opening))?.[1];
    if (effect) event.before = () => effect(player);
    if (playing.variant === V_BRING_BOW_SWORD) {
      // Already handed in: the talk goes on from the monk's thanks.
      if (bowSwordGiven(player) && BOW_SWORD_OPENING.has(text)) event.skip = true;
      else if (text === "What is it?") event.expression = CONFUSED_ANIMATION;
    }
    if (playing.variant === V_PRIEST_AGAIN && text === "Not yet.") event.expression = SAD_ANIMATION;
    if (playing.variant === V_TIFFY_REPORT && isQuestComplete(player, "the_slug_menace")) {
      if (text.startsWith("Jolly good show")) event.skip = true;
      else if (text.startsWith("Now how can I help you")) {
        event.text = proselyteGreeting() ?? text;
        event.expression = GREETING_ANIMATION;
      }
    }
  }

  /** Sir Tiffy's own greeting for a Proselyte (his transcript page, after The Slug Menace). */
  function proselyteGreeting() {
    const steps = loadTranscripts(api)?.[TIFFY_PAGE]?.variants?.[V_TIFFY_AFTER_SLUG_MENACE] ?? [];
    return steps.find((step) => typeof step.npc === "string")?.npc;
  }

  /** The transcript's boxes, hand-outs and stage directions, keyed by step id. */
  function handleAction(event) {
    const { player, stepId } = event;
    if (stepId === FIND_DEAD_MONK_ACTION_ID) advance(player, STAGE_PRIEST_TOLD, STAGE_DEAD_MONK);
    if (STATEMENT_ACTION_IDS.has(stepId)) {
      event.box = { statement: true };
      return;
    }
    if (stepId === GRIND_DONE_ACTION_ID) {
      if (!grindBlade(player)) {
        event.handled = true;
        event.end = true;
        return;
      }
      event.box = { items: [SLENDER_BLADE_ITEM_ID], delayTicks: GRIND_TICKS };
      return;
    }
    if (stepId === STRING_DONE_ACTION_ID) {
      event.box = { items: [BOW_SWORD_ITEM_ID] };
      return;
    }
    if (stepId === GIVE_BOW_SWORD_ACTION_ID) {
      if (bowSwordGiven(player) || !questActive(player) || !held(player, BOW_SWORD_ITEM_ID)) {
        event.handled = true;
        return;
      }
      player.getInventory().deleteNumber(BOW_SWORD_ITEM_ID, 1);
      player.setAttribute(BOW_SWORD_GIVEN_ATTRIBUTE, 1);
      // Stringing the blade set this stage; a save that got the sword some other way catches up here.
      if (quest.getStage(player) < STAGE_BOW_SWORD) quest.setStage(player, STAGE_BOW_SWORD);
      player.getPacketSender().sendVarbit(VARBIT_DEVIOUS_MAIN, WIRE_BOW_SWORD_GIVEN);
      event.box = { items: [BOW_SWORD_ITEM_ID] };
      return;
    }
    if (stepId === RECEIVE_ORB_ACTION_ID || stepId === RECEIVE_ORB_AGAIN_ACTION_ID) {
      // No room: the monk has it for them when they come back.
      if (!carriesTheOrb(player) || !giveOrb(player)) {
        event.handled = true;
        return;
      }
      player.setAttribute(ORB_PENDING_ATTRIBUTE, 0);
      sendQuestVarbits(player);
      // A lost pouch reopens the orb-in-pouch leg.
      advance(player, STAGE_ORB_IN_POUCH, STAGE_ORB_GIVEN);
      event.box = { items: [ORB_ITEM_ID] };
      return;
    }
    if (stepId === ORB_HIDDEN_ACTION_ID) {
      event.box = { items: [boxPouch.get(player) ?? ORB_POUCH_ITEM_ID] };
      return;
    }
    if (stepId === POUCH_CHECKED_ACTION_ID || stepId === POUCH_EMPTIED_ACTION_ID) {
      event.box = { items: [boxPouch.get(player) ?? LARGE_POUCH_ITEM_ID, ORB_ITEM_ID] };
      return;
    }
    if (stepId === EXPLAIN_ACTION_ID) {
      Cutscene.fade(player, true);
      later(player, EXPLAIN_FADE_IN_TICK, () => Cutscene.fade(player, false));
      event.box = { statement: true, holdTicks: EXPLAIN_TICKS, advance: true };
      return;
    }
    if (stepId === COMPLETE_ACTION_ID) {
      event.handled = true;
      event.end = true;
      if (questActive(player) && quest.getStage(player) >= STAGE_RETURNED) quest.complete(player);
    }
  }

  // ---------------------------------------------------------------- the bow-sword

  /** Whether Doric's whetstone is of use to them: a sword to grind, before the monk has his weapon. */
  function canGrind(player) {
    const stage = quest.getStage(player);
    return stage >= STAGE_STARTED && stage < STAGE_ORB_GIVEN && held(player, MITHRIL_2H_SWORD_ITEM_ID);
  }

  /** Refuses with live's box below `level`, boosts counted. */
  function lacksLevel(player, skill, level, name) {
    if (player.getSkillManager().getCurrentLevel(skill) >= level) return false;
    statement(player, `You need a ${name} level of ${level} to do that.`);
    return true;
  }

  /** Using the sword on the whetstone grinds it at once; the whetstone's own Use asks first (Wiki transcript). */
  function useWhetstone(player, object, ask) {
    if (busyGrinding.has(player) || lacksLevel(player, Skill.SMITHING, SMITHING_LEVEL, "Smithing")) return;
    grinding.set(player, object);
    const agreed = (steps) => steps.find((step) => step.type === "choice")?.options?.find(({ text }) => text === "Yes")?.steps;
    startTranscript(api, player, MONK_NPC_ID, PAGE, V_GRIND, ask ? undefined : agreed);
  }

  /** The grinding itself: the sword goes on the second tick, with the box. */
  function grindBlade(player) {
    if (busyGrinding.has(player) || !canGrind(player)) return false;
    busyGrinding.add(player);
    const whetstone = grinding.get(player);
    const spin = (id) => whetstone && player.getPacketSender().sendObjectAnimation(whetstone, new Animation(id));
    later(player, 1, () => {
      player.performAnimation?.(new Animation(GRIND_ANIMATION));
      spin(WHETSTONE_SPARKS_ANIMATION);
      sound(player, GRIND_SOUND);
    });
    later(player, GRIND_TICKS, () => {
      busyGrinding.delete(player);
      spin(WHETSTONE_SPIN_ANIMATION);
      // The sword gone, or the player: nothing is ground, and the box doesn't say so.
      if (!canGrind(player) || (whetstone && !player.getLocation().isWithinDistance(whetstone.getLocation(), GRIND_REACH))) {
        player.getDialogueManager().reset();
        return;
      }
      player.getInventory().deleteNumber(MITHRIL_2H_SWORD_ITEM_ID, 1);
      player.getInventory().adds(SLENDER_BLADE_ITEM_ID, 1);
      advance(player, STAGE_STARTED, STAGE_SLENDER_BLADE);
    });
    return true;
  }

  function handleWhetstone(event) {
    if ((event.objectId ?? event.object?.getId?.()) !== DORICS_WHETSTONE_OBJECT_ID) return false;
    // Before Doric's Quest is done he answers for it himself.
    if (!canGrind(event.player) || !isQuestComplete(event.player, "dorics_quest")) return false;
    useWhetstone(event.player, event.object, true);
    return true;
  }

  function takeBowString(player, stringId) {
    if (stringId !== BOW_STRING_SPOOL_ITEM_ID) {
      player.getInventory().deleteNumber(stringId, 1);
      return true;
    }
    const request = { player, taken: 0 };
    api.emitCustomEvent("fletching:take-spool-string", request);
    return request.taken > 0;
  }

  function stringBlade(player, stringId) {
    if (lacksLevel(player, Skill.FLETCHING, FLETCHING_LEVEL, "Fletching")) return;
    // An empty spool does nothing at all, as on an unstrung bow.
    if (!takeBowString(player, stringId)) return;
    player.getInventory().deleteNumber(SLENDER_BLADE_ITEM_ID, 1);
    player.getInventory().adds(BOW_SWORD_ITEM_ID, 1);
    sound(player, STRING_SOUND);
    player.getSkillManager().addExperiences(Skill.FLETCHING, STRING_XP);
    if (quest.getStage(player) < STAGE_BOW_SWORD) quest.setStage(player, STAGE_BOW_SWORD);
    startTranscript(api, player, MONK_NPC_ID, PAGE, V_STRING);
  }

  /** Its Wield option equips nothing (Wiki, Bow-sword). */
  function refuseToWield(event) {
    if (event.allow === false || event.item?.getId?.() !== BOW_SWORD_ITEM_ID) return;
    event.player.sendMessage("It's a bow and a sword...how am I supposed to use this?!");
    event.allow = false;
  }

  // ---------------------------------------------------------------- the orb and its pouch

  /** The orb used on a pouch, or the pouch's Fill with the orb held. False for what takes no orb and says nothing: a
   *  degraded large or colossal pouch (Wiki: "Your pouch must not be degraded"), or no pouch at all. */
  function putOrbInPouch(player, pouchId) {
    const refusal = pouchId === SMALL_POUCH_ITEM_ID ? V_ORB_SMALL
      : MEDIUM_POUCH_ITEM_IDS.has(pouchId) ? V_ORB_MEDIUM
        : GIANT_POUCH_ITEM_IDS.has(pouchId) ? V_ORB_GIANT : null;
    if (refusal) {
      startTranscript(api, player, MONK_NPC_ID, PAGE, refusal);
      return true;
    }
    const colossal = pouchId === ItemIdentifiers.COLOSSAL_POUCH;
    if (!colossal && pouchId !== LARGE_POUCH_ITEM_ID) return false;
    const filledId = colossal ? COLOSSAL_ORB_POUCH_ITEM_ID : ORB_POUCH_ITEM_ID;
    player.getInventory().deleteNumber(ORB_ITEM_ID, 1);
    player.getInventory().deleteNumber(pouchId, 1);
    player.getInventory().adds(filledId, 1);
    if (colossal) player.setAttribute(COLOSSAL_ORB_BASE_POUCH_ATTRIBUTE, pouchId);
    advance(player, STAGE_ORB_GIVEN, STAGE_ORB_IN_POUCH);
    boxPouch.set(player, filledId);
    // The transcript has no words for the colossal pouch; the large one's fit.
    startTranscript(api, player, MONK_NPC_ID, PAGE, V_ORB_LARGE);
    return true;
  }

  function isOrbPouch(itemId) {
    return itemId === ORB_POUCH_ITEM_ID || itemId === COLOSSAL_ORB_POUCH_ITEM_ID;
  }

  /** The pouch an orb-filled one was before, remembered for the colossal pouch's degraded form. */
  function plainPouch(player, orbPouchId) {
    if (orbPouchId !== COLOSSAL_ORB_POUCH_ITEM_ID) return LARGE_POUCH_ITEM_ID;
    const saved = Number(player.getAttribute(COLOSSAL_ORB_BASE_POUCH_ATTRIBUTE));
    player.setAttribute(COLOSSAL_ORB_BASE_POUCH_ATTRIBUTE, 0);
    return COLOSSAL_POUCH_ITEM_IDS.has(saved) ? saved : ItemIdentifiers.COLOSSAL_POUCH;
  }

  function handlePouchFill({ player, itemId }) {
    if (isOrbPouch(itemId)) {
      const tooLow = itemId === COLOSSAL_ORB_POUCH_ITEM_ID
        && player.getSkillManager().getMaxLevel(Skill.RUNECRAFTING) < COLOSSAL_FILL_LEVEL;
      player.sendMessage(tooLow ? "You need level 85 Runecraft to fill a colossal pouch." : "Your pouch is full.");
      return true;
    }
    // Any other time it is the Runecrafting plugin's pouch.
    return carriesTheOrb(player) && held(player, ORB_ITEM_ID) && putOrbInPouch(player, itemId);
  }

  function handlePouchCheck({ player, itemId }) {
    if (!isOrbPouch(itemId)) return false;
    boxPouch.set(player, itemId);
    startTranscript(api, player, MONK_NPC_ID, PAGE, V_ORB_CHECK);
    return true;
  }

  function handlePouchEmpty({ player, itemId }) {
    if (!isOrbPouch(itemId)) return false;
    const inventory = player.getInventory();
    // An orb pouch kept from before the theft has nothing left in it: only the pouch comes back.
    const withOrb = carriesTheOrb(player);
    if (withOrb && inventory.getFreeSlots() < 1) {
      player.sendMessage("You need one free inventory slot to empty the pouch.");
      return true;
    }
    const pouchId = plainPouch(player, itemId);
    inventory.deleteNumber(itemId, 1);
    inventory.adds(pouchId, 1);
    if (!withOrb) return true;
    inventory.adds(ORB_ITEM_ID, 1);
    advance(player, STAGE_ORB_IN_POUCH, STAGE_ORB_GIVEN);
    boxPouch.set(player, pouchId);
    startTranscript(api, player, MONK_NPC_ID, PAGE, V_ORB_EMPTY);
    return true;
  }

  /** Wiki: the bow-sword and the orb are lost on death, and so is the orb's large pouch, unlike the plain one. */
  function lostOnDeath(item) {
    const id = item?.getId?.();
    return id === BOW_SWORD_ITEM_ID || id === ORB_ITEM_ID || id === ORB_POUCH_ITEM_ID;
  }

  function neverKept(event) {
    if (lostOnDeath(event.item)) event.keep = false;
  }

  function dropNothing(event) {
    if (!event.kept && event.shouldDropItems !== false && lostOnDeath(event.item)) event.handled = true;
  }

  function answerNeverKept(query) {
    if (lostOnDeath(query?.item)) query.neverKept = true;
  }

  // ---------------------------------------------------------------- Entrana's altar and the theft

  function placePouch(player, pouchId) {
    const inventory = player.getInventory();
    inventory.deleteNumber(pouchId, 1);
    // The large pouch goes with the orb; the colossal one comes through the blast (Wiki).
    if (pouchId === COLOSSAL_ORB_POUCH_ITEM_ID) {
      inventory.adds(plainPouch(player, pouchId), 1);
      colossalSurvived.add(player);
    }
    player.performAnimation(new Animation(PLACE_ANIMATION));
    sound(player, PLACE_SOUND);
    theft.set(player, { exploded: false, stolen: false });
    quest.setStage(player, STAGE_ALTAR);
    Cutscene.play(player);
  }

  function markTheft(player, what) {
    const state = theft.get(player);
    if (state) state[what] = true;
    sendQuestVarbits(player);
  }

  /** However the scene ended, the theft has happened. */
  function theftOver(player) {
    theft.delete(player);
    if (player.isRegistered?.() !== false) sendQuestVarbits(player);
    if (!colossalSurvived.delete(player)) return;
    player.sendMessage("The colossal pouch was so strong that it survived the blast from the glowing orb.");
  }

  function priestAfterTheft(player) {
    theftOver(player);
    const priest = [...api.core.World.getNpcs()].find((npc) => npc && HIGH_PRIEST_NPC_IDS.has(npc.getId())
      && npc.getLocation().isWithinDistance(player.getLocation(), PRIEST_REACH));
    if (priest) player.setPositionToFace(priest.getLocation());
    startTranscript(api, player, HIGH_PRIEST_NPC_ID, PAGE, V_SURPRISE, undefined, priest);
  }

  // ---------------------------------------------------------------- items and NPCs

  function handleItemOnObject(event) {
    const { player, objectId, itemId } = event;
    if (objectId === DORICS_WHETSTONE_OBJECT_ID) {
      if (itemId !== MITHRIL_2H_SWORD_ITEM_ID || !canGrind(player)) return;
      event.handled = true;
      useWhetstone(player, event.object, false);
      return;
    }
    if (objectId !== ENTRANA_ALTAR_OBJECT_ID || !carriesTheOrb(player)) return;
    if (itemId === ORB_ITEM_ID) {
      event.handled = true;
      startTranscript(api, player, HIGH_PRIEST_NPC_ID, PAGE, V_ORB_ON_ALTAR);
      return;
    }
    if (!isOrbPouch(itemId)) return;
    event.handled = true;
    placePouch(player, itemId);
  }

  function handleItemOnItem(event) {
    const { player, usedItemId, usedWithItemId } = event;
    const other = (id) => (usedItemId === id ? usedWithItemId : usedWithItemId === id ? usedItemId : null);
    const stringId = other(SLENDER_BLADE_ITEM_ID);
    if (stringId === BOW_STRING_SPOOL_ITEM_ID || stringId === BOW_STRING_ITEM_ID) {
      if (!questActive(player)) return;
      event.handled = true;
      stringBlade(player, stringId);
      return;
    }
    const pouchId = other(ORB_ITEM_ID);
    if (pouchId === null || !carriesTheOrb(player)) return;
    if (putOrbInPouch(player, pouchId)) event.handled = true;
  }

  /** Any item the High Priest has no use for: he takes it for a donation. */
  function handleItemOnPriest(event) {
    if (!HIGH_PRIEST_NPC_IDS.has(event.npcId)) return;
    event.handled = startTranscript(api, event.player, event.npcId, PRIEST_PAGE, V_PRIEST_REFUSES_ITEM, undefined, event.npc);
  }

  /** The dead monk's Search, for as long as he lies there. */
  function handleNpcInteraction(event) {
    const { player, npcId, clickType } = event;
    if (npcId !== DEAD_MONK_NPC_ID) return;
    if (event.definition?.getActions?.()?.[clickType - 1] !== "Search") return;
    const stage = quest.getStage(player);
    if (stage !== STAGE_PRIEST_TOLD && stage !== STAGE_DEAD_MONK) return;
    event.handled = true;
    startTranscript(api, player, DEAD_MONK_NPC_ID, PAGE, V_FIND_DEAD_MONK);
  }

  // ---------------------------------------------------------------- what the client shows

  function altarLook(player, stage) {
    if (stage < STAGE_ALTAR || stage >= STAGE_COMPLETE) return ALTAR_PLAIN;
    return theft.get(player)?.exploded === false ? ALTAR_POUCH : ALTAR_SCORCHED;
  }

  function monkLook(stage) {
    if (stage < STAGE_ALTAR) return MONK_ALIVE;
    return stage === STAGE_PRIEST_TOLD || stage === STAGE_DEAD_MONK ? MONK_DEAD : MONK_GONE;
  }

  /** The varbits beside devious_main, all worked out from the stage. */
  function sendQuestVarbits(player) {
    const stage = quest.getStage(player);
    const sender = player.getPacketSender();
    sender.sendVarbit(MONK_VARBIT, monkLook(stage));
    sender.sendVarbit(ALTAR_VARBIT, altarLook(player, stage));
    sender.sendVarbit(varbit("devious_monk_met"), metMonk(player) || stage >= STAGE_STARTED ? 1 : 0);
    const orbPending = Number(player.getAttribute(ORB_PENDING_ATTRIBUTE)) > 0;
    sender.sendVarbit(varbit("devious_monk_orb_given"), stage >= STAGE_ORB_GIVEN && !orbPending ? 1 : 0);
    sender.sendVarbit(varbit("devious_cutscene"), stage >= STAGE_ALTAR && theft.get(player)?.stolen !== false ? 1 : 0);
  }

  function handleStageChanged({ player, key }) {
    if (key === "devious_minds") sendQuestVarbits(player);
  }

  function handleLogin({ player }) {
    busyGrinding.delete(player);
    sendQuestVarbits(player);
    refreshQuestList(player);
  }

  api.persistAttribute(MET_MONK_ATTRIBUTE);
  api.persistAttribute(ORB_PENDING_ATTRIBUTE, 0);
  api.persistAttribute(BOW_SWORD_GIVEN_ATTRIBUTE, 0);
  api.persistAttribute(COLOSSAL_ORB_BASE_POUCH_ATTRIBUTE, 0);

  quest = registerQuest(api, {
    key: "devious_minds",
    name: "Devious Minds",
    varpId: VARP_DEVIOUS_BASE,
    varbitId: VARBIT_DEVIOUS_MAIN,
    varbitValue: stageWire,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 1,
    // The scroll lists only what these name; grantReward pays them.
    xpRewards: [
      { skillId: Skill.SMITHING.getIndex(), amount: 6500, label: "Smithing" },
      { skillId: Skill.FLETCHING.getIndex(), amount: 5000, label: "Fletching" },
      { skillId: Skill.RUNECRAFTING.getIndex(), amount: 5000, label: "Runecraft" },
    ],
    scrollItemId: ItemIdentifiers.RELIC, // 6820
    scrollItemZoom: 400,
    scrollItemPosition: [74, 128],
    completionJingleId: COMPLETION_JINGLE,
    journalAsSent: true,
    buildJournal,
    onReward: grantReward,
  });

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("quest:stage-changed", handleStageChanged);
  api.onNpcInteraction(handleNpcInteraction);
  api.onItemOnNpc(handleItemOnPriest, { fallback: true, noted: false });
  api.onItemOnObject(handleItemOnObject, { noted: false });
  api.onItemOnItem(handleItemOnItem, { noted: false });
  api.onObjectInteraction("Doric's Whetstone", { Use: handleWhetstone });
  for (const name of ["Small pouch", "Medium pouch", "Giant pouch"]) api.onItemAction(name, { Fill: handlePouchFill });
  for (const name of ["Large pouch", "Colossal pouch"]) {
    api.onItemAction(name, { Fill: handlePouchFill, Check: handlePouchCheck, Empty: handlePouchEmpty });
  }
  api.onCanEquip(refuseToWield);
  api.onShouldKeepItemOnDeath(neverKept);
  api.onPlayerDeathItemDrop(dropNothing);
  api.onCustomEvent("items:never-kept-on-death", answerNeverKept);
  api.onPlayerLogin(handleLogin);
  Cutscene.attach();
};
