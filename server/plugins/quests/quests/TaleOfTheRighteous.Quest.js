/**
 * Tale of the Righteous (members).
 *
 * The words come from the "Tale of the Righteous" transcript page (with the
 * "Archeio" page for his standard archive teleport, and the "Historian Duffy"
 * and "Gnosi" pages for the post-quest variants). This plugin supplies the
 * per-stage variant selectors for Phileas, Pagida, Istoria, Duffy, Gnosi and
 * Lord Shiro Shayzien, the start, the four prose-condition answers, the
 * crevice rope/entry, the Corrupt Lizardman fight, the unstable altar, the
 * trashed house and the completion reward.
 *
 * Stage (varbit 6358 "shayzienquest", varp 1729 "shayzienquest_main", bits 0-5;
 * `scripts/lookup-gameval.ts varbit shayzienquest`). The quest DB row for the
 * page is 143 ("quest_taleoftherighteous"), and `yarn dump:cs2 4024` maps that
 * row to varbit 6358. The stub's 7901 was a placeholder.
 *   1  started (agreed to help Phileas)
 *   2  Pagida offered to show me the Tower of Magic prison
 *   3  read the writing beside the skeleton
 *   4  reported to Phileas (he sends me to Lord Shayzien)
 *   5  Lord Shayzien approved the research
 *   6  Duffy told me about the crevice
 *   7  inspected the crevice (I need a rope)
 *   8  intentionally unused: the rope must land on 9, because the cache's
 *      cave-mouth loc 32502 transforms into the roped crevice 31966 at index 9
 *      and into the unroped 31965 for 0-8 (CacheDefinitions.getObject(32502))
 *   9  attached the rope / entered Quidamortem Cave
 *   10 killed the Corrupt Lizardman
 *   11 inspected the unstable altar
 *   12 told Duffy; the expedition moves into the cave (the summit Duffy/Gnosi/
 *      Natural Historian transforms hide at index 12 of the same varbit)
 *   13 spoke to Duffy in the cave
 *   14 spoke to Gnosi
 *   15 reported to Lord Shayzien; Phileas' furniture breaks at index 15
 *   16 entered Phileas' trashed house
 *   17 complete
 * Varbit 6359 "shayzienquest_reward" (bit 6) is set on completion; varbit 6360
 * "shayzienquest_favour" (bit 7) is deliberately left alone (Kourend favour
 * was removed in 2024).
 *
 * Requirements (OSRS Wiki): Client of Kourend (asked through the shared
 * "quest:is-complete" event), 16 Strength and 10 Mining, both not boostable.
 *
 * Rewards (OSRS Wiki): 1 Quest Point, 8,000 coins, the "History and Hearsay"
 * page for Kharedst's memoirs, the Shayzien graceful recolour and the
 * Nightmare Zone Corrupt Lizardman unlock. The 3 Xerician fabric are the
 * Corrupt Lizardman's own 100% drop (npc-drop tables: "corrupt_lizardman"),
 * so they arrive with the kill.
 *
 * Gaps/approximations:
 * - The Tower of Magic prison puzzle (Prison.TaleOfTheRighteous under
 *   taleoftherighteous/): Pagida's teleport builds the player's private copy
 *   (Strange Device 7598, crystals 31957-31960 and the closed cell gates,
 *   none of which this cache's maps place), the device is pushed and
 *   attacked with each style to cleanse the crystals, and varbit 6358=4
 *   opens the gates. Leaving part-way resets it. The palace archive exit
 *   portal 31961 returns to the archive.
 * - The crevice/rope state is Jagex's own cave-mouth multi-loc 32502 driven by
 *   varbit 6358, so no object is registered; the rope is consumed when the
 *   attach message plays and the loc turns roped because the stage reaches 9.
 * - Phileas, the summit expedition NPCs and Lord Shiro are static spawns resolved
 *   through their cache transform parents (7596->7999 until varbit 6358 is 15,
 *   8191->8163, 8190->8023, 11148->11038, 11151->11112), which is why the
 *   selectors key on the resolved ids.
 * - Searching the south-west skeleton gives the dusty note silently: the
 *   wiki has no search message. Read on the note opens its words in the long
 *   scroll (Transcript:Dusty note; the presentation is ours, as no recording
 *   reads it).
 * - The dump has no post-quest Phileas variant (he goes missing), so a
 *   completed player replays the last "another expedition" repeat variant.
 * - Killing the lizardman without inspecting the altar answers both Duffy
 *   conditions false, which closes that conversation empty (the wiki branches
 *   cover only "did not kill" and "inspected the altar").
 */
module.exports = function registerTaleOfTheRighteousQuest(api) {
  const {
    Item,
    ItemIdentifiers,
    DialogueChainBuilder,
    ItemStatementDialogue,
    OptionDialogue,
    Location,
    NpcIdentifiers,
    ObjectIdentifiers,
    Skill,
  } = api.core;
  const { registerQuest, refreshQuestList, startTranscript, questStartMessage, openLongScroll } = require("../QuestRuntime");
  const { maySetOff, placeOf, talkMaySetOff } = require("../../world/LastClick");
  const { memoirPageLost, ownsMemoirBook } = require("../OwnedItems.Quests");
  const scenes = require("../QuestScenes").createQuestScenes(api);

  const PAGE = "Tale of the Righteous";

  const VARP_SHAYZIEN_QUEST = 1729; // "shayzienquest_main"
  const VARBIT_SHAYZIEN_QUEST = 6358; // "shayzienquest" bits 0-5
  const VARBIT_SHAYZIEN_REWARD = 6359; // "shayzienquest_reward" bit 6
  // Live reaches varbit 4 at the prison stage once its crystals are all clean
  // (the cell gates open), before the skeleton writing takes it to 5. Our
  // durable stage stays 2 there, so the cleansed state is its own attribute
  // and stageVarbitValue reads 4 while it stands; saves already past the
  // skeleton keep their stage and never consult it.
  const PRISON_SOLVED_ATTRIBUTE = "tale-of-the-righteous:prison-solved";
  api.persistAttribute(PRISON_SOLVED_ATTRIBUTE, 0);

  const STAGE_STARTED = 1;
  const STAGE_PRISON = 2;
  const STAGE_SKELETON_FOUND = 3;
  const STAGE_PHILEAS_REPORTED = 4;
  const STAGE_PERMISSION = 5;
  const STAGE_DUFFY_TOLD = 6;
  const STAGE_CREVICE_FOUND = 7;
  const STAGE_ROPE_ATTACHED = 9;
  const STAGE_LIZARD_KILLED = 10;
  const STAGE_ALTAR_INSPECTED = 11;
  const STAGE_DUFFY_RETURNED = 12;
  const STAGE_DUFFY_CAVE = 13;
  const STAGE_GNOSI_TOLD = 14;
  const STAGE_LORD_TOLD = 15;
  const STAGE_HOME_TRASHED = 16;
  const STAGE_COMPLETE = 17;

  // Durable stages 3-7 are internal labels, not the Quest Helper loadSteps keys.
  // Canonical varbit 6358 uses prison offered=3 (never 2), skeleton found=5, reported=6, permission=7,
  // Duffy told=8 and crevice found=8. Stage 9+ already matches the cache's
  // multi-loc transform indices (rope 9, summit hidden 12, furniture 15).
  const VARBIT_VALUE_BY_STAGE = new Map([
    [STAGE_PRISON, 3],
    [STAGE_SKELETON_FOUND, 5],
    [STAGE_PHILEAS_REPORTED, 6],
    [STAGE_PERMISSION, 7],
    [STAGE_DUFFY_TOLD, 8],
    [STAGE_CREVICE_FOUND, 8],
  ]);

  function prisonSolved(player) {
    return Number(player.getAttribute(PRISON_SOLVED_ATTRIBUTE)) === 1;
  }

  function stageVarbitValue(stage, player) {
    if (stage === STAGE_PRISON && player && prisonSolved(player)) return 4;
    return VARBIT_VALUE_BY_STAGE.get(stage) ?? stage;
  }

  const STRENGTH_REQUIREMENT = 16;
  const MINING_REQUIREMENT = 10;

  const PHILEAS_NPC_IDS = new Set([
    NpcIdentifiers.PHILEAS_RIMOR, // 7999
    NpcIdentifiers.PHILEAS_RIMOR_2, // 10991
  ]);
  const PAGIDA_NPC_ID = NpcIdentifiers.PAGIDA; // 7608
  const PAGIDA_FIRST_VARIANT = "perhaps-the-archives-are-incomplete-talking-to-pagida";
  const PAGIDA_TOPIC = "I have a question about King Shayzien VII.";
  const PAGIDA_REPEAT_WARNING =
    "I guess you're wanting me to teleport you to the prison again? Be aware that any items left in the prison will be lost.";
  const ARCHEIO_NPC_ID = NpcIdentifiers.ARCHEIO; // 7614
  const ISTORIA_NPC_IDS = new Set([
    NpcIdentifiers.ISTORIA, // 11112 (11151 resolves here through varbit 12296)
    NpcIdentifiers.ISTORIA_2, // 11113
  ]);
  const ISTORIA_MAP_ID = 11151;
  const DUFFY_NPC_IDS = new Set([
    NpcIdentifiers.HISTORIAN_DUFFY, // 8007, the cave spawn
    NpcIdentifiers.HISTORIAN_DUFFY_2, // 8163 (summit 8191 resolves here)
  ]);
  const GNOSI_NPC_IDS = new Set([
    NpcIdentifiers.GNOSI, // 8006, the cave spawn
    NpcIdentifiers.GNOSI_2, // 8023 (summit 8190 resolves here)
  ]);
  const LORD_SHIRO_NPC_IDS = new Set([
    NpcIdentifiers.LORD_SHIRO_SHAYZIEN, // 10963
    NpcIdentifiers.LORD_SHIRO_SHAYZIEN_2, // 10964
    NpcIdentifiers.LORD_SHIRO_SHAYZIEN_3, // 10965
    NpcIdentifiers.LORD_SHIRO_SHAYZIEN_4, // 11038 (the War Tent 11148 resolves here)
  ]);
  const CORRUPT_LIZARDMAN_NPC_ID = NpcIdentifiers.CORRUPT_LIZARDMAN_2; // 8000
  const MYSTERIOUS_VOICE_NPC_ID = NpcIdentifiers.MYSTERIOUS_VOICE; // 8022, narrator for the object transcripts
  const STRANGE_DEVICE_NPC_ID = NpcIdentifiers.COL_00FFFF_STRANGE_DEVICE_COL; // 7598, the prison's pushable device

  const ROPE_ITEM_ID = ItemIdentifiers.ROPE; // 954
  const DUSTY_NOTE_ITEM_ID = ItemIdentifiers.DUSTY_NOTE; // 25706
  // Transcript:Dusty note, the whole of it. The long scroll is ours: no
  // recording reads the note, and the tatty note by a skeleton opens the
  // same way (MeiyerditchTattyNote.plugin.js).
  const DUSTY_NOTE_NAME = "Dusty note";
  const DUSTY_NOTE_TEXT = "Of all the traps in the Tower of Magic, this one has got to be the strangest. It's used to keep the cell gates locked, but it's like no lock I've ever seen. The crystals are the key. When all of them are cleansed, the gates will open. The strange device can be used to cleanse them, provided it is powered with the right kind of energy.";
  const HISTORY_AND_HEARSAY_ITEM_ID = ItemIdentifiers.HISTORY_AND_HEARSAY; // 21766
  const VARBIT_HEARSAY_ADDED = 7920; // kourend_diary_shay_teleport, set as the page goes into the book
  const LOST_PAGE = { page: "Lord Shiro Shayzien", variant: "if-the-player-lost-the-memoir-page-before-using-it-on-the-memoir" };
  const LOST_PAGE_LINE = "Here citizen. Your reward for helping with the expedition.";
  const COINS_ITEM_ID = ItemIdentifiers.COINS; // 995
  const SCROLL_CRYSTAL_ITEM_ID = 22366; // shayzienquest_crystal_dummy, only ever a model on the scroll
  const COMPLETION_JINGLE = 154; // quest complete 3

  // The cave mouth is a multi-loc (shayzienquest_cave, no identifier constant)
  // that resolves to the crevices by stage varbit 6358; item-on-object events
  // carry the spawned id, object events the resolved definition id.
  const CAVE_MOUTH_OBJECT_ID = 32502;
  const CREVICE_NOROPE_OBJECT_ID = ObjectIdentifiers.CREVICE_33; // 31965
  const CREVICE_ROPED_OBJECT_ID = ObjectIdentifiers.CREVICE_34; // 31966
  const CAVE_ROPE_OBJECT_ID = ObjectIdentifiers.ROPE_34; // 31967
  const SKELETON_CELL_OBJECT_ID = ObjectIdentifiers.SKELETON_80; // 31962, Investigate
  const SKELETON_SEARCH_OBJECT_ID = ObjectIdentifiers.SKELETON_94; // 41422, Search
  const MAGIC_GATE_OBJECT_ID = ObjectIdentifiers.MAGIC_GATE; // 32507
  const UNSTABLE_ALTAR_OBJECT_ID = ObjectIdentifiers.UNSTABLE_ALTAR; // 32508
  const PRISON_PORTAL_OBJECT_ID = ObjectIdentifiers.PORTAL_30; // 31961

  // Condition step ids on the "Tale of the Righteous" page.
  const NO_REQUIREMENTS_CONDITION_ID = "wEQnk0";
  const HAS_REQUIREMENTS_CONDITION_ID = "JlgSJ-";
  const NOT_KILLED_CONDITION_ID = "z8e6e8";
  const ALTAR_CONDITION_ID = "RnxTcK";
  // Message/action step ids.
  const SKELETON_WRITING_MESSAGE_ID = "oYSkWr";
  const COMPLETE_ACTION_ID = "Iz9UXn";
  const ARCHEIO_TELEPORT_ACTION_ID = "CggcE8"; // "Transcript:Archeio" standard dialogue

  const CREVICE_SURFACE_TILE = { x: 1214, y: 3557, z: 0 };
  // Where live lands, in and out (docs/quests/tale-of-the-righteous/README.md).
  const CAVE_LANDING_TILE = { x: 1169, y: 9973, z: 0 };
  const GATE_NORTH_TILE = { x: 1171, y: 9945, z: 0 };
  const LIZARD_TILE = { x: 1171, y: 9950, z: 0 };
  const PRISON_LANDING_TILE = { x: 1588, y: 10199, z: 0 };
  const ARCHIVE_LANDING_TILE = { x: 1552, y: 10221, z: 0 };
  // Beside Archeio, where Istoria sends a player back to (rsprox.com 9405d6837b8244138374f753124a1f84 [4901]).
  const LIBRARY_LANDING_TILE = { x: 1625, y: 3807, z: 0 };
  const LEAVE_ARCHIVE_PROMPT = "Leave the Library Historical Archive?"; // Transcript:Istoria; its "Yes please." has no action

  // Phileas' lounge: the room the shayzienquest_* furniture stands in (walls at
  // x 1536/1548 and y 3566/3575 in the cache map).
  // The door is on the east side of 1540,3570: in five public recordings, players stood outside it for ticks and saw
  // nothing until they stepped inside (docs/quests/tale-of-the-righteous/README.md).
  const PHILEAS_HOUSE_ZONE = { minX: 1541, maxX: 1547, minY: 3567, maxY: 3574, levels: [0] };
  const CAVE_ZONE = { minX: 1158, maxX: 1210, minY: 9920, maxY: 9985, levels: [0] };
  // The whole prison room as its collision encloses it: the north cell behind
  // the gates, the south alcove (x1576-1579, y10191), the landing Pagida's
  // teleport puts the player on (1588,10199) and the corridor tiles beside
  // it. Stepping anywhere in it builds the visit; live keeps all of it in
  // one instance.
  const PRISON_ZONE = { minX: 1568, maxX: 1592, minY: 10191, maxY: 10213, levels: [0] };

  let quest;
  const caveEncounters = new Map();
  const caveBoulders = require("./Quidamortem.TaleOfTheRighteous").createCaveBoulders(api, {
    zone: CAVE_ZONE,
    outside: CREVICE_SURFACE_TILE,
    onClose: player => clearCaveNpcs(player),
    active: player => quest.getStage(player) >= STAGE_ROPE_ATTACHED && quest.getStage(player) < STAGE_LIZARD_KILLED,
  });

  /** Which prison a player gets: the sealed puzzle at the prison stage, the
   * open one once its crystals are clean or the writing was read, else none. */
  function prisonVisitKind(player) {
    const stage = quest.getStage(player);
    if (stage === STAGE_PRISON) return prisonSolved(player) ? "open" : "sealed";
    if (stage > STAGE_PRISON && stage < STAGE_COMPLETE) return "open";
    return null;
  }

  function markPrisonSolved(player) {
    player.setAttribute(PRISON_SOLVED_ATTRIBUTE, 1);
    // The stage is unchanged: only the client's varbit (6358 = 4, the gates
    // open) and the journal line it may feed need telling.
    const stage = quest.getStage(player);
    player.getPacketSender().sendVarbit(VARBIT_SHAYZIEN_QUEST, stageVarbitValue(stage, player));
    refreshQuestList(player);
  }

  const prison = require("../taleoftherighteous/Prison.TaleOfTheRighteous").createPrison(api, {
    zone: PRISON_ZONE,
    outside: PRISON_LANDING_TILE,
    visitKind: prisonVisitKind,
    markSolved: markPrisonSolved,
  });

  /** Players for whom the team is leaving right now, and when: ticks from the end of Duffy's last line. */
  const leaving = new WeakSet();
  const TEAM_GONE_TICKS = 2;
  const SCREEN_BACK_TICKS = 3;

  const held = (player, itemId) => player.getInventory().getAmount(itemId) > 0;

  function moveTo(player, tile) {
    player.moveTo(new Location(tile.x, tile.y, tile.z ?? 0));
  }

  // Archeio's and Pagida's teleport, as public rsprox.com recordings show it (44d8e050b28d435994838b4c3f8d6dbf ticks
  // 591-595 and 671-675; docs/quests/tale-of-the-righteous/README.md has the rest): the cast as the last line is
  // continued, the landing on the third tick after it.
  const { Animation, Graphic, GraphicHeight, Priority, TeleportHandler, TeleportType } = api.core;
  const CAST_TICKS = 3;
  const CAST_ANIMATION = 3865; // arceuus_necromancy_anim
  const CAST_GRAPHIC = 1296; // arceuus_teleport_spotanim
  const CAST_SOUND = 199; // tele_other_cast, beside the teleport sound everyone near hears
  const TELEPORT_SOUND_RANGE = 10;
  const NPC_TELEPORT = new TeleportType(
    CAST_TICKS,
    new Animation(CAST_ANIMATION, Priority.HIGH),
    null,
    Animation.DEFAULT_RESET_ANIMATION,
    new Graphic(CAST_GRAPHIC, GraphicHeight.LOW, Priority.HIGH),
    null,
    null,
    { busy: true, repeatEndAnimation: true, areaSoundRange: TELEPORT_SOUND_RANGE },
  );

  function castTeleport(player, tile) {
    if (player.isTeleportingReturn()) return;
    player.getPacketSender().sendSound(CAST_SOUND, 1, 0);
    TeleportHandler.teleport(player, new Location(tile.x, tile.y, tile.z), NPC_TELEPORT, false);
  }

  function tileOf(value) {
    if (!value) return null;
    return typeof value.getX === "function"
      ? { x: value.getX(), y: value.getY(), z: value.getZ() }
      : { x: value.x, y: value.y, z: value.z ?? 0 };
  }

  function inZone(zone, value) {
    const tile = tileOf(value);
    return Boolean(tile) && tile.x >= zone.minX && tile.x <= zone.maxX &&
      tile.y >= zone.minY && tile.y <= zone.maxY &&
      (!zone.levels || zone.levels.includes(tile.z));
  }

  function clientOfKourendComplete(player) {
    const request = { player, key: "client_of_kourend", complete: false };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  function meetsRequirements(player) {
    const skills = player.getSkillManager();
    if (skills.getMaxLevel(Skill.STRENGTH) < STRENGTH_REQUIREMENT) return false;
    if (skills.getMaxLevel(Skill.MINING) < MINING_REQUIREMENT) return false;
    return clientOfKourendComplete(player);
  }

  // ==========================================================================
  // Dialogue variants
  // ==========================================================================

  function selectVariant({ npcId, player }) {
    if (caveBoulders.retrievalOnly(player)) return null;
    const stage = quest.getStage(player);
    if (PHILEAS_NPC_IDS.has(npcId)) {
      if (stage <= 0) return "getting-started-talking-to-phileas";
      // Until the writing is found he has sent nobody to Lord Shayzien, so Pagida's offer (STAGE_PRISON) changes nothing.
      if (stage < STAGE_SKELETON_FOUND) return "getting-started-talking-to-phileas-talking-to-phileas-again";
      if (stage === STAGE_SKELETON_FOUND) return "another-expedition-talking-to-phileas";
      // No post-quest variant exists: he is gone after stage 15, but a lingering
      // copy replays the last quest repeat rather than inventing words.
      return "another-expedition-talking-to-phileas-talking-to-phileas-again";
    }
    if (npcId === PAGIDA_NPC_ID) {
      if (stage >= STAGE_STARTED && stage < STAGE_COMPLETE) {
        return "perhaps-the-archives-are-incomplete-talking-to-pagida";
      }
      return null;
    }
    if (ISTORIA_NPC_IDS.has(npcId)) {
      if (stage >= STAGE_STARTED && stage < STAGE_COMPLETE) {
        return "perhaps-the-archives-are-incomplete-talking-to-istoria";
      }
      return null;
    }
    if (DUFFY_NPC_IDS.has(npcId)) {
      if (stage === STAGE_PERMISSION) return "another-expedition-talking-to-historian-duffy";
      if (stage >= STAGE_DUFFY_TOLD && stage <= STAGE_ALTAR_INSPECTED) {
        return "another-expedition-returning-to-duffy";
      }
      if (stage >= STAGE_DUFFY_RETURNED && stage < STAGE_COMPLETE) {
        return "another-expedition-talking-to-duffy-in-the-cave";
      }
      if (stage >= STAGE_COMPLETE) return "after-completion-of-tale-of-the-righteous";
      return null;
    }
    if (GNOSI_NPC_IDS.has(npcId)) {
      if (stage >= STAGE_DUFFY_CAVE && stage < STAGE_COMPLETE) {
        return "another-expedition-talking-to-gnosi";
      }
      if (stage >= STAGE_COMPLETE) return "after-completion-of-tale-of-the-righteous";
      return null;
    }
    if (LORD_SHIRO_NPC_IDS.has(npcId)) {
      if (stage <= STAGE_SKELETON_FOUND) return "standard-dialogue-prior-to-starting-tale-of-the-righteous";
      if (stage === STAGE_PHILEAS_REPORTED) return "another-expedition-talking-to-lord-shayzien";
      if (stage <= STAGE_DUFFY_CAVE) return "another-expedition-talking-to-lord-shayzien-talking-to-lord-shayzien-again";
      if (stage === STAGE_GNOSI_TOLD) return "finishing-up-reporting-to-lord-shayzien";
      if (stage === STAGE_LORD_TOLD) return "finishing-up-reporting-to-lord-shayzien-talking-to-lord-shayzien-again";
      if (stage === STAGE_HOME_TRASHED) return "finishing-up-returning-to-lord-shayzien";
      return lostHearsayPage(player) ? LOST_PAGE : null;
    }
    return null;
  }

  /** Wiki (History and Hearsay): a page lost before it is added is claimed again from Lord Shiro. */
  function lostHearsayPage(player) {
    return quest.getStage(player) >= STAGE_COMPLETE &&
      memoirPageLost(api, player, HISTORY_AND_HEARSAY_ITEM_ID, (player.getPacketSender().getVarbit(VARBIT_HEARSAY_ADDED) ?? 0) !== 0) &&
      ownsMemoirBook(api, player);
  }

  function giveLostPage(player) {
    if (!lostHearsayPage(player)) return;
    const inventory = player.getInventory();
    if (inventory.getFreeSlots() < 1) player.sendMessage("You need a free inventory slot to take the memoir page.");
    else inventory.adds(HISTORY_AND_HEARSAY_ITEM_ID, 1);
  }

  /** The wiki prose conditions, keyed off their step ids on the quest page. */
  function answerCondition({ player, stepId }) {
    switch (stepId) {
      case NO_REQUIREMENTS_CONDITION_ID:
        return !meetsRequirements(player);
      case HAS_REQUIREMENTS_CONDITION_ID:
        return meetsRequirements(player);
      case NOT_KILLED_CONDITION_ID:
        return quest.getStage(player) < STAGE_LIZARD_KILLED;
      case ALTAR_CONDITION_ID:
        return quest.getStage(player) >= STAGE_ALTAR_INSPECTED;
      default:
        return null;
    }
  }

  // ==========================================================================
  // Dialogue side effects
  // ==========================================================================

  /**
   * The line each stage comes with on live, by who the talk is with (public rsprox.com recordings
   * 44d8e050b28d435994838b4c3f8d6dbf and 4489e72b748545f59b1bfe4957adf49f; ticks in the quest's README).
   */
  const STAGE_LINES = [
    { npcs: PHILEAS_NPC_IDS, from: 0, to: STAGE_STARTED, text: /^We need to find out more about that expedition\./ },
    { npcs: new Set([PAGIDA_NPC_ID]), from: STAGE_STARTED, to: STAGE_PRISON, text: /^Well the prison is abandoned/ },
    { npcs: PHILEAS_NPC_IDS, from: STAGE_SKELETON_FOUND, to: STAGE_PHILEAS_REPORTED, text: /^First things first, you'll need to talk to Lord Shayzien\./ },
    { npcs: LORD_SHIRO_NPC_IDS, from: STAGE_PHILEAS_REPORTED, to: STAGE_PERMISSION, text: /^Excellent\. Consider your research approved\./ },
    { npcs: DUFFY_NPC_IDS, from: STAGE_PERMISSION, to: STAGE_DUFFY_TOLD, text: /^We recently found a small crevice/ },
    { npcs: new Set([MYSTERIOUS_VOICE_NPC_ID]), from: STAGE_LIZARD_KILLED, to: STAGE_ALTAR_INSPECTED, text: /^Oh well, I may as well go and tell Historian Duffy/ },
    { npcs: DUFFY_NPC_IDS, from: STAGE_DUFFY_RETURNED, to: STAGE_DUFFY_CAVE, text: /^Anyway, I'm going to carry on with my research\./ },
    { npcs: GNOSI_NPC_IDS, from: STAGE_DUFFY_CAVE, to: STAGE_GNOSI_TOLD, text: /^Hmm, I can see why he would take an interest\./ },
    { npcs: LORD_SHIRO_NPC_IDS, from: STAGE_GNOSI_TOLD, to: STAGE_LORD_TOLD, text: /^Well you need to find out\. Go to Phileas Rimor/ },
  ];

  function reachStage(player, { from, to }) {
    if (caveBoulders.retrievalOnly(player) || quest.getStage(player) !== from) return;
    if (to === STAGE_STARTED && !meetsRequirements(player)) return;
    quest.setStage(player, to);
    if (to === STAGE_STARTED) player.sendMessage(questStartMessage(player, PAGE));
  }

  /** The event arrives as the talk is built, so each change waits in the line's `before`, which runs as the line comes up. */
  function handleDialogueLine(event) {
    const { player, npcId } = event;
    if (caveBoulders.retrievalOnly(player)) return;
    const text = String(event.text ?? "");
    if (LORD_SHIRO_NPC_IDS.has(npcId) && text === LOST_PAGE_LINE) {
      event.before = () => giveLostPage(player);
      return;
    }
    const change = STAGE_LINES.find((entry) => entry.npcs.has(npcId) && entry.text.test(text));
    if (change) {
      const previous = event.before;
      event.before = () => {
        previous?.();
        reachStage(player, change);
      };
      return;
    }
    if (DUFFY_NPC_IDS.has(npcId) && quest.getStage(player) === STAGE_ALTAR_INSPECTED
      && text === "Well in that case, we'll go take a look.") {
      event.after = () => sendTeamToCave(player);
    }
  }

  function handleAction(event) {
    if (caveBoulders.retrievalOnly(event.player)) return;
    const { player, stepId } = event;
    switch (stepId) {
      case SKELETON_WRITING_MESSAGE_ID: // message: the writing beside the skeleton
        if (quest.getStage(player) >= STAGE_STARTED && quest.getStage(player) < STAGE_SKELETON_FOUND) {
          quest.setStage(player, STAGE_SKELETON_FOUND);
        }
        return;
      case COMPLETE_ACTION_ID:
        event.handled = true;
        if (quest.getStage(player) >= STAGE_HOME_TRASHED && !quest.isComplete(player)) {
          // The talk stops for the scroll, and goes on once it is closed (afterScroll).
          event.end = true;
          talkAfterScroll.set(player, { npcId: event.npcId, npc: event.npc ?? null });
          quest.complete(player);
        }
        return;
      case ARCHEIO_TELEPORT_ACTION_ID: // the standard Archeio dialogue teleports visitors
        if (!talkMaySetOff(event)) return;
        event.handled = true;
        castTeleport(player, ARCHIVE_LANDING_TILE);
        return;
      default:
        return;
    }
  }

  /** Who a player was talking to when they completed the quest, while its scroll is up. */
  const talkAfterScroll = new WeakMap();

  /** The scroll's close button: Lord Shayzien goes on to his ordinary questions. */
  function afterScroll({ player, key }) {
    const talk = key === quest.key ? talkAfterScroll.get(player) : null;
    if (!talk) return;
    talkAfterScroll.delete(player);
    if (player.getHitpoints() <= 0) return;
    startTranscript(api, player, talk.npcId, "Lord Shiro Shayzien", "standard-dialogue",
      ([, ...questions]) => [{ npc: "Need anything else citizen?" }, ...questions], talk.npc);
  }

  /** Duffy, Gnosi and the historian leave for the cave behind a black screen, once his last line is continued. */
  function sendTeamToCave(player) {
    if (quest.getStage(player) !== STAGE_ALTAR_INSPECTED || leaving.has(player)) return;
    const movement = player.getMovementQueue().reset().setBlockMovement(true);
    const hold = movement.getBlockMovementGeneration();
    leaving.add(player);
    scenes.fade(player, true);
    scenes.later(player, TEAM_GONE_TICKS, () => {
      if (quest.getStage(player) === STAGE_ALTAR_INSPECTED) quest.setStage(player, STAGE_DUFFY_RETURNED);
    });
    scenes.later(player, SCREEN_BACK_TICKS, () => {
      leaving.delete(player);
      if (movement.getBlockMovementGeneration() === hold) movement.setBlockMovement(false);
      scenes.fade(player, false);
    });
  }

  // ==========================================================================
  // Quidamortem Cave
  // ==========================================================================

  /** The rope goes on with a click on the crevice, or the rope used on it. */
  function attachRope(player) {
    player.getInventory().deleteNumber(ROPE_ITEM_ID, 1);
    quest.setStage(player, STAGE_ROPE_ATTACHED);
    player.getDialogueManager().startDialogues(new DialogueChainBuilder()
      .add(new ItemStatementDialogue(0, ROPE_ITEM_ID, "You attach a rope to the crevice."))
      .add(enterMenu(1, player)));
  }

  function askToEnter(player) {
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(enterMenu(0, player)));
  }

  const ENTER_YES = 1; // the menu's first option
  function enterMenu(index, player) {
    const from = player.getLocation().clone();
    return new OptionDialogue(index, {
      executeOption(option) {
        player.getPacketSender().sendInterfaceRemoval();
        if (Number(option) === ENTER_YES && player.getLocation().equals(from)) enterCave(player);
      },
    }, "Yes.", "No.").setTitle("Do you want to enter the crevice?");
  }

  function enterCave(player) {
    if (quest.getStage(player) < STAGE_ROPE_ATTACHED || quest.isComplete(player)) return;
    climbRope("ladders:climbDown", player, CAVE_LANDING_TILE, () => {
      caveBoulders.enter(player);
      ensureCaveNpcs(player);
    });
  }

  function leaveCave(player) {
    climbRope("ladders:climbUp", player, CREVICE_SURFACE_TILE, () => clearCaveNpcs(player));
  }

  /** The shared climb: its animation, and the far end on the next tick. */
  function climbRope(climb, player, { x, y, z }, onArrival) {
    api.emitCustomEvent(climb, { player, destination: new Location(x, y, z), onArrival });
  }

  function ensureCaveNpcs(player) {
    if (!player) return;
    const stage = quest.getStage(player);
    const active = stage >= STAGE_ROPE_ATTACHED && stage < STAGE_LIZARD_KILLED;
    if (!active || !caveBoulders.owns(player)) {
      clearCaveNpcs(player);
      return;
    }
    if (caveEncounters.get(player)?.lizard) return;
    const lizard = api.spawnNpc({
      id: CORRUPT_LIZARDMAN_NPC_ID,
      x: LIZARD_TILE.x,
      y: LIZARD_TILE.y,
      z: LIZARD_TILE.z,
      wanderRadius: 0,
      owner: player,
      ownerOnly: true,
    });
    caveBoulders.attach(player, lizard);
    caveEncounters.set(player, { lizard });
  }

  const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");
  ObstacleRunner.init(api);
  /**
   * The magic gate's two columns, and the tiles beside it to the north and the south. GATE_NORTH_TILE is on the altar's
   * side, the south: the north end of the altar's room.
   */
  const GATE = { minX: GATE_NORTH_TILE.x, maxX: 1172, north: 9948, south: GATE_NORTH_TILE.y };
  const BUSY_VARBIT = 12393;
  const WALK = 1;

  /** The player is walked through the gate, either way, from the tick after the click on it. */
  function walkThroughGate(player) {
    if (ObstacleRunner.isBusy(player)) return;
    const at = player.getLocation();
    const x = Math.min(Math.max(at.getX(), GATE.minX), GATE.maxX);
    const y = at.getY() >= GATE.north ? GATE.south : GATE.north;
    ObstacleRunner.run({ player }, [
      { wait: 1 },
      { varbit: [BUSY_VARBIT, 1] },
      { walk: [[x, y]], traversalType: WALK },
    ], { onFinish: () => player.getPacketSender().sendVarbit(BUSY_VARBIT, 0) });
  }

  function clearCaveNpcs(player) {
    const tracked = caveEncounters.get(player);
    if (!tracked) return;
    if (tracked.lizard) api.removeNpc(tracked.lizard);
    caveEncounters.delete(player);
  }

  function handleNpcDeath(event) {
    if (event.npcId !== CORRUPT_LIZARDMAN_NPC_ID) return;
    const owner = event.killer?.isPlayer?.() ? event.killer : null;
    if (!owner) return;
    const tracked = caveEncounters.get(owner);
    if (!tracked || tracked.lizard !== event.npc || !caveBoulders.owns(owner)
      || event.npc.getPrivateArea() !== owner.getPrivateArea()) return;
    tracked.lizard = null;
    const stage = quest.getStage(owner);
    if (stage >= STAGE_ROPE_ATTACHED && stage < STAGE_LIZARD_KILLED) {
      quest.setStage(owner, STAGE_LIZARD_KILLED);
    }
  }

  /** The generic Ladders plugin owns objects named "Rope"; claim the cave rope. */
  function claimCaveRopeClimb(request) {
    if (request.objectId !== CAVE_ROPE_OBJECT_ID) return;
    request.handled = true;
    leaveCave(request.player);
  }

  function handleCaveZoneEnter({ player }) {
    ensureCaveNpcs(player);
  }

  function handleCaveZoneExit({ player }) {
    clearCaveNpcs(player);
    caveBoulders.leave(player);
  }

  // ==========================================================================
  // Phileas and his house
  // ==========================================================================

  function handleHouseZoneEnter({ player }) {
    if (quest.getStage(player) !== STAGE_LORD_TOLD) return;
    quest.setStage(player, STAGE_HOME_TRASHED);
    startTranscript(api, player, MYSTERIOUS_VOICE_NPC_ID, PAGE, "finishing-up-entering-phileas-home");
  }

  const HOUSE_LOOK_TICKS = 1;

  /** The player takes in the room the tick after stepping into it, if they are still there. */
  function lookAroundHouse({ player }) {
    if (quest.getStage(player) !== STAGE_LORD_TOLD) return;
    scenes.later(player, HOUSE_LOOK_TICKS, () => {
      if (!inZone(PHILEAS_HOUSE_ZONE, player.getLocation())) return;
      if (player.getHitpoints() <= 0 || player.isDyingReturn() || player.isTeleportingReturn()) return;
      handleHouseZoneEnter({ player });
    });
  }

  // ==========================================================================
  // Objects
  // ==========================================================================

  function handleObjectInteraction(event) {
    caveBoulders.interact(event);
    prison.interact(event);
    if (event.handled) return;
    const { player } = event;
    const locId = event.definition?.id ?? event.objectId;
    switch (locId) {
      case CREVICE_NOROPE_OBJECT_ID: {
        const stage = quest.getStage(player);
        if (stage < STAGE_DUFFY_TOLD || quest.isComplete(player)) return;
        event.handled = true;
        if (stage < STAGE_ROPE_ATTACHED && held(player, ROPE_ITEM_ID)) {
          attachRope(player);
          return;
        }
        if (stage === STAGE_DUFFY_TOLD) quest.setStage(player, STAGE_CREVICE_FOUND);
        startTranscript(api, player, MYSTERIOUS_VOICE_NPC_ID, PAGE, "another-expedition-investigating-the-crevice");
        return;
      }
      case CREVICE_ROPED_OBJECT_ID:
        if (quest.getStage(player) < STAGE_ROPE_ATTACHED || quest.isComplete(player)) return;
        event.handled = true;
        askToEnter(player);
        return;
      case SKELETON_CELL_OBJECT_ID:
        if (quest.getStage(player) < STAGE_STARTED || quest.isComplete(player)) return;
        if (prison.sealedHere(player)) { event.handled = true; return; }
        event.handled = true;
        startTranscript(api, player, MYSTERIOUS_VOICE_NPC_ID, PAGE, "perhaps-the-archives-are-incomplete-investigating-the-skeleton");
        return;
      case SKELETON_SEARCH_OBJECT_ID: {
        if (quest.getStage(player) < STAGE_STARTED || quest.isComplete(player)) return;
        event.handled = true;
        if (!held(player, DUSTY_NOTE_ITEM_ID)) {
          const inventory = player.getInventory();
          if (inventory.isFull()) inventory.full();
          else inventory.adds(DUSTY_NOTE_ITEM_ID, 1);
        }
        return;
      }
      case UNSTABLE_ALTAR_OBJECT_ID:
        if (quest.getStage(player) < STAGE_LIZARD_KILLED || quest.isComplete(player)) return;
        event.handled = true;
        startTranscript(api, player, MYSTERIOUS_VOICE_NPC_ID, PAGE, "another-expedition-inspecting-the-unstable-altar");
        return;
      case MAGIC_GATE_OBJECT_ID:
        event.handled = true;
        if (quest.getStage(player) >= STAGE_LIZARD_KILLED) walkThroughGate(player);
        else ensureCaveNpcs(player);
        return;
      case CAVE_ROPE_OBJECT_ID:
        event.handled = true;
        leaveCave(player);
        return;
      case PRISON_PORTAL_OBJECT_ID:
        event.handled = true;
        prison.leave(player);
        moveTo(player, ARCHIVE_LANDING_TILE);
        return;
      default:
        return;
    }
  }

  /** Rope onto the multi-loc cave mouth (which resolves to the unroped crevice). */
  function handleItemOnObject(event) {
    const { player, itemId, objectId } = event;
    if (itemId !== ROPE_ITEM_ID || objectId !== CAVE_MOUTH_OBJECT_ID) return;
    event.handled = true;
    const stage = quest.getStage(player);
    if (stage < STAGE_DUFFY_TOLD || stage >= STAGE_ROPE_ATTACHED || quest.isComplete(player)) return;
    attachRope(player);
  }

  /** The standard Archeio dialogue's "Teleport" option is a second way in. */
  function handleArcheioTeleportOption(event) {
    castTeleport(event.player, ARCHIVE_LANDING_TILE);
  }

  /** Istoria's "Teleport" option: the way out of the archive. */
  function handleIstoriaTeleportOption(event) {
    castTeleport(event.player, LIBRARY_LANDING_TILE);
  }

  /** The same way out, asked for in her talk. */
  function handleLeaveArchiveChoice(event) {
    if (!ISTORIA_NPC_IDS.has(event.npcId) || event.prompt !== LEAVE_ARCHIVE_PROMPT || event.option !== "Yes please.") return;
    event.end = true;
    if (maySetOff(event.player, placeOf(event))) castTeleport(event.player, LIBRARY_LANDING_TILE);
  }

  function pagidaRepeatLine(text) {
    return { type: "line", speaker: "Pagida", text, speaker_ids: [PAGIDA_NPC_ID] };
  }

  /**
   * Asked again (2cb95ba6 t909-941): the same greeting and topics, but the King Shayzien VII
   * question goes straight to the warning and the offer. The other topic keeps the first
   * talk's steps; the recording never opens it.
   */
  function pagidaRepeatSteps(steps) {
    return steps.map((step) => step.type !== "choice" ? step : {
      ...step,
      options: step.options.map((option) => option.text !== PAGIDA_TOPIC ? option : {
        ...option,
        steps: [
          { player: PAGIDA_TOPIC },
          pagidaRepeatLine(PAGIDA_REPEAT_WARNING),
          {
            type: "choice",
            options: [
              { text: "Yes please.", steps: [{ player: "Yes please." }, pagidaRepeatLine("Very well, prepare yourself.")] },
              { text: "No thanks.", steps: [{ player: "No thanks." }, pagidaRepeatLine("I'll be here if you change your mind.")] },
            ],
          },
        ],
      }),
    });
  }

  function talkToPagidaAgain(event) {
    const { player, npcId } = event;
    const stage = quest.getStage(player);
    if (stage < STAGE_PRISON || quest.isComplete(player)) return false;
    return startTranscript(api, player, npcId, PAGE, PAGIDA_FIRST_VARIANT, pagidaRepeatSteps, event.npc);
  }

  /** Pagida casts once her last line is continued. */
  function handlePagidaLine(event) {
    const { player, npcId, text } = event;
    if (npcId !== PAGIDA_NPC_ID || text !== "Very well, prepare yourself.") return;
    event.after = () => {
      if (quest.getStage(player) >= STAGE_STARTED && !quest.isComplete(player) && maySetOff(player, placeOf(event))) castTeleport(player, PRISON_LANDING_TILE);
    };
  }

  // ==========================================================================
  // Chat heads
  // ==========================================================================

  // The chat animation live sends with each line, by speaker and words: twelve public rsprox.com recordings
  // (docs/quests/tale-of-the-righteous/README.md), which agree on every line they show. A line repeated in a talk
  // none of them shows gets the same head there (inferred).
  const CHATHEADS = require("../data/tale-of-the-righteous-chatheads.json");
  // The speakers whose recorded lines can come from their own ordinary page, which carries their name, and not from the
  // quest's: Archeio's greeting, and what Lord Shayzien says once the completion scroll is closed.
  const OWN_PAGES = new Set(["Archeio", "Lord Shiro Shayzien"]);

  /** Only on the quest's page for the player, who says "Hello." or "What is it?" with another head elsewhere. */
  function recordedHead({ playing, step }) {
    if (OWN_PAGES.has(playing?.page)) return CHATHEADS[playing.page][step.npc];
    if (playing?.page !== PAGE) return undefined;
    if (typeof step.player === "string") return CHATHEADS.player[step.player];
    return CHATHEADS[step.speaker]?.[step.text];
  }

  function handleChatHead(event) {
    event.expression = recordedHead(event) ?? event.expression;
  }

  // ==========================================================================
  // Journal and reward
  // ==========================================================================

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>Phileas Rimor asked me to find out what happened to the</str>",
        "<str>expedition his ancestor led to Mount Quidamortem.</str>",
        "<str>I retraced the expedition's route and found an ancient temple</str>",
        "<str>beneath the mountain, but Phileas has since vanished.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage >= STAGE_STARTED) {
      const lines = [
        "<str>Phileas Rimor asked me to find out what happened to the</str>",
        "<str>expedition his ancestor led to Mount Quidamortem.</str>",
      ];
      if (stage >= STAGE_SKELETON_FOUND) {
        lines.push(
          "<str>In the Tower of Magic prison I found writing warning of</str>",
          "<str>lizards on the mountain and not to trust the King.</str>"
        );
      }
      if (stage >= STAGE_PHILEAS_REPORTED) {
        lines.push("<str>Phileas sent me to get Lord Shayzien's permission to investigate.</str>");
      }
      if (stage >= STAGE_DUFFY_TOLD) {
        lines.push(
          "<str>Lord Shayzien approved my research. Historian Duffy told me</str>",
          "<str>about a crevice on the western face of the mountain.</str>"
        );
      }
      if (stage >= STAGE_LIZARD_KILLED) {
        lines.push("<str>I entered the cave and killed the corrupt lizardman guarding it.</str>");
      }
      if (stage >= STAGE_ALTAR_INSPECTED) {
        lines.push(
          "<str>I found an unstable altar that gives off the same power as the</str>",
          "<str>Dark Altar.</str>"
        );
      }
      if (stage >= STAGE_DUFFY_CAVE) {
        lines.push("<str>Duffy and Gnosi travelled into the cave to study the altar.</str>");
      }
      if (stage >= STAGE_GNOSI_TOLD) {
        lines.push("<str>Gnosi believes the altar let Xeric live far beyond a normal life.</str>");
      }
      if (stage >= STAGE_LORD_TOLD) {
        lines.push("", "I should search <col=800000>Phileas' house</col> for the parcel.");
      }
      if (stage >= STAGE_HOME_TRASHED) {
        lines.push("", "Phileas is missing and his house has been trashed. I should tell <col=800000>Lord Shayzien</col>.");
      }
      return lines;
    }
    return [
      "I can start this quest by speaking to <col=800000>Phileas Rimor</col>",
      "in his house in <col=800000>Shayzien</col>.",
      "",
      "I must have completed <col=800000>Client of Kourend</col>, and have",
      "<col=800000>16 Strength</col> and <col=800000>10 Mining</col>.",
    ];
  }

  function sendRewardVarbit(player) {
    if (quest?.isComplete(player)) player.getPacketSender().sendVarbit(VARBIT_SHAYZIEN_REWARD, 1);
  }

  function grantReward(player) {
    const inventory = player.getInventory();
    if (inventory.isFull()) inventory.forceAdd(player, new Item(COINS_ITEM_ID, 8000));
    else inventory.adds(COINS_ITEM_ID, 8000);
    // Wiki (Tale of the Righteous, Rewards): 1,500 Mining experience.
    player.getSkillManager().addExperiences(Skill.MINING, 1500);
    sendRewardVarbit(player);
  }

  function handleLogin({ player }) {
    caveBoulders.login(player);
    prison.login(player);
    if (inZone(CAVE_ZONE, player.getLocation())) ensureCaveNpcs(player);
    sendRewardVarbit(player);
    refreshQuestList(player);
  }

  function handleBootstrapComplete({ player }) {
    sendRewardVarbit(player);
  }

  function handleLogout({ player }) {
    clearCaveNpcs(player);
    caveBoulders.leave(player);
    prison.leave(player);
    talkAfterScroll.delete(player);
  }

  // ==========================================================================
  // Tower of Magic prison
  // ==========================================================================

  function handlePrisonZoneEnter({ player }) { prison.ensure(player); }
  function handlePrisonZoneExit({ player }) { prison.leave(player); }
  function handleDevicePush(event) { prison.push(event); }
  function handleDeviceImmune(event) { prison.immune(event); }
  function handleDeviceHitPrepare(event) { prison.hitPrepare(event); }
  function handleDeviceCanAttack(event) { prison.canAttack(event); }

  /** Read on the dusty note from the south-west skeleton: its words, in the long scroll. */
  function readDustyNote({ player }) {
    openLongScroll(player, "", [DUSTY_NOTE_TEXT]);
  }

  quest = registerQuest(api, {
    combatNpcIds: () => [CORRUPT_LIZARDMAN_NPC_ID],
    key: "tale_of_the_righteous",
    name: "Tale of the Righteous",
    varpId: VARP_SHAYZIEN_QUEST,
    varbitId: VARBIT_SHAYZIEN_QUEST,
    varbitValue: stageVarbitValue,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 1,
    xpRewards: [{ skillId: Skill.MINING.getIndex(), amount: 1500, label: "Mining" }],
    rewardItemId: HISTORY_AND_HEARSAY_ITEM_ID,
    // The scroll as five public rsprox.com recordings show it (docs/quests/tale-of-the-righteous/README.md).
    rewardItemLabel: "A Memoir Page",
    otherRewards: ["8,000 Coins"],
    rewardOrder: ["xp", "other", "item"],
    scrollItemId: SCROLL_CRYSTAL_ITEM_ID,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    completionJingleId: COMPLETION_JINGLE,
    completionJingleLengthMs: 5869,
    buildJournal,
    onReward: grantReward,
  });

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:line", handleDialogueLine);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("ladders:climb", claimCaveRopeClimb);
  api.onCustomEvent("quest:completed-scroll-closed", afterScroll);
  api.onObjectInteraction(handleObjectInteraction);
  api.onItemOnObject(handleItemOnObject);
  api.onNpcClick([ARCHEIO_NPC_ID], 3, handleArcheioTeleportOption);
  api.onNpcClick([...ISTORIA_NPC_IDS, ISTORIA_MAP_ID], 3, handleIstoriaTeleportOption);
  api.onCustomEvent("npc-dialogue:choice", handleLeaveArchiveChoice);
  api.onCustomEvent("npc-dialogue:line", handlePagidaLine);
  api.onNpcInteraction("Pagida", { "Talk-to": talkToPagidaAgain });
  api.onNpcDeath(handleNpcDeath);
  api.onZoneEnter(PHILEAS_HOUSE_ZONE, lookAroundHouse);
  api.onZoneEnter(CAVE_ZONE, handleCaveZoneEnter);
  api.onZoneExit(CAVE_ZONE, handleCaveZoneExit);
  api.onZoneEnter(PRISON_ZONE, handlePrisonZoneEnter);
  api.onZoneExit(PRISON_ZONE, handlePrisonZoneExit);
  api.onNpcClick([STRANGE_DEVICE_NPC_ID], 1, handleDevicePush);
  api.onNpcImmune([STRANGE_DEVICE_NPC_ID], handleDeviceImmune);
  api.onCombatHitPrepare(handleDeviceHitPrepare);
  api.onCanAttack(handleDeviceCanAttack);
  api.onItemAction(DUSTY_NOTE_NAME, { Read: readDustyNote });
  api.onCustomEvent("player:bootstrap-complete", handleBootstrapComplete);
  api.onCustomEvent("npc-dialogue:line", handleChatHead);
  api.onCustomEvent("player:death-held", caveBoulders.playerDying);
  api.onCustomEvent("player:death-held", prison.playerDying);
  api.onCustomEvent("gravestones:grave-location", caveBoulders.graveLocation);
  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(handleLogout);
};
