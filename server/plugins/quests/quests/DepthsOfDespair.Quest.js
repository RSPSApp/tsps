/**
 * The Depths of Despair (members).
 *
 * The words come from the "The Depths of Despair" transcript page (plus the
 * QuestRuntime's transcript replay for the cave obstacles). This plugin supplies
 * the per-stage variant selector for the family and Galana, the start hook, the
 * prose-condition answers, where Galana sends the player for the book, the Crabclaw Caves
 * traversal, the Sand Snake fight and the completion reward.
 *
 * Stages (varp 1671 "hosidiusquest_main", varbit 6027 "hosidiusquest" bits 0-5,
 * from scripts/lookup-gameval.ts; the wiki publishes no numeric stage values, this
 * is the natural transcript order and fits the 6-bit field):
 *   1 started, 2 spoke to Chef Olivia, 3 spoke to Galana (the library gives the book),
 *   4 read the Envoy to Varlamore - the Read action alone sets this and it is
 *   what opens the Crabclaw Caves (finding the book does not advance the stage),
 *   5 met Artur in the caves, 6 killed the Sand Snake, 7 looted the Royal
 *   Accord, 9 complete. 8 was "Artur told to go home": he is home from 7 on, and
 *   an old save at 8 goes on as one at 7.
 * The durable stages 5-9 are sent as the recorded varbit values 8, 9, 10, 10 and
 * 11; script 4029 marks 6027 complete at >= 11. While the durable stage is still 4
 * the varbit goes 4, 6 (the climb into the caves) and 7 (the climb down to Artur),
 * kept in CAVES_ATTRIBUTE.
 * Varbit 6028 "hosidiusquest_reward" (bit 6) is set on completion; varbit 6029
 * "hosidiusquest_favour" (bit 7) is deliberately left alone (Kourend favour was
 * removed in 2024). Varbit 12153 "hosidiusquest_artur_vis" (bit 8) drives the
 * 7925->7898 house transform and is set as the Accord is found.
 *
 * Recordings, both whole runs on normal worlds, revision 243, called A and B below:
 *   A rsprox.com d174517363d44f45a4cc72e23763a6b9, ticks 1568-2552;
 *   B rsprox.com 8d60194028b5415c94bb8c95f77d07ad, ticks 272-1278.
 *
 * Requirements (OSRS Wiki): Client of Kourend (asked through the shared
 * "quest:is-complete" event, so it reads false until that quest is complete) and
 * 18 Agility, not boostable - checked against the base level.
 *
 * Rewards (OSRS Wiki): 1 Quest Point, 1,500 Agility XP, 4,000 coins, the
 * "Lunch by the Lancalliums" page for Kharedst's memoirs, the Hosidius graceful
 * recolour and the Nightmare Zone Sand Snake unlock.
 *
 * Cave objects (RuneLite gameval names in brackets): 31690 Cave
 * [HOSIDIUSQUEST_CAVE_ENTRANCE] at 1644,3449, 31691 Sand pile [CAVE_EXIT], 31692
 * Tunnel entrance [ROPE_TOP], 31693 Rope [ROPE_BOTTOM] and 31703 Chest at
 * 1700,9753. The crevice, stepping stones and rocks between them are Agility
 * shortcuts (plugins/skills/data/agility-shortcuts.json). Below the tunnel is the
 * player's own copy of the map (../depthsofdespair/Chamber.DepthsOfDespair.js).
 *
 * Gaps/approximations:
 * - Palace/King variants of the family (A Kingdom Divided) are out of scope;
 *   the Lord is only shared with A Kingdom Divided in the stage ranges that
 *   quest actually owns him in, and with AKD unset the house spawns resolve to
 *   the working Talk-to ids.
 * - The journal lines are written here (the wiki publishes no journal text).
 */
module.exports = function registerDepthsOfDespairQuest(api) {
  const { giveReward } = require("../QuestRuntime");
  const { ownsAnywhere, memoirPageLost, ownsMemoirBook } = require("../OwnedItems.Quests");
  const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");
  const { forced, stopRun } = require("../../skills/agility/StopRun.Agility");
  const { afterArrival } = require("../../objects/ArriveDelay");
  const { taken } = require("../../world/Landing");
  const createChamber = require("../depthsofdespair/Chamber.DepthsOfDespair");
  const {
    DialogueChainBuilder,
    ItemIdentifiers,
    ItemStatementDialogue,
    Location,
    NpcIdentifiers,
    ObjectIdentifiers,
    PlayerDialogue,
    Skill,
  } = api.core;
  const {
    registerQuest, refreshQuestList, openBook, bookPagesFromSpreads, startTranscript, loadTranscripts, questStartMessage,
    afterCompletionScroll,
  } = require("../QuestRuntime");
  const createTalks = require("../depthsofdespair/Talk.DepthsOfDespair");
  const HEADS = require("../depthsofdespair/Heads.DepthsOfDespair");

  const PAGE = "The Depths of Despair";
  const AKD_KEY = "a_kingdom_divided";
  const AKD_STAGE_COMPLETE = 150;

  const VARP_HOSIDIUS_QUEST = 1671; // "hosidiusquest_main"
  const VARBIT_HOSIDIUS_QUEST = 6027; // "hosidiusquest" bits 0-5
  const VARBIT_HOSIDIUS_REWARD = 6028; // "hosidiusquest_reward" bit 6
  const VARBIT_ARTUR_HOME = 12153; // "hosidiusquest_artur_vis" bit 8
  const VARBIT_PAGE_ADDED = 7918; // "kourend_diary_hos_teleport" bit in varp 2087
  const MEMOIR_PAGE_ADDED_ATTRIBUTE = "depths-of-despair:memoir-page-added";

  const STAGE_STARTED = 1;
  const STAGE_OLIVIA = 2;
  const STAGE_GALANA = 3;
  const STAGE_READ_BOOK = 4;
  const STAGE_MET_ARTUR = 5;
  const STAGE_SNAKE_KILLED = 6;
  const STAGE_ACCORD_LOOTED = 7;
  const STAGE_COMPLETE = 9;

  // The varbit names the next action (Quest Helper's steps have the same keys): 4 enter the caves, 6 go down them, 7 speak to
  // Artur, 8 kill the snake, 9 search the chest, 10 return to the Lord, 11 complete. A ticks 1592, 1649, 1819, 1998, 2107, 2267,
  // 2318, 2379, 2391 and 2544; B the same, ticks 302-1274.
  const CAVES_ATTRIBUTE = "depths-of-despair:caves";
  const WIRE_ENTER_CAVES = 4;
  const WIRE_LOWER_CAVES = 6;
  const WIRE_ARTUR = 7;
  const CANONICAL_WIRE_BY_STAGE = { 5: 8, 6: 9, 7: 10, 8: 10, 9: 11 };

  /** The native wire value for a durable stage; how far down the caves the player has been tells the values of stage 4 apart. */
  function wireValue(stage, player) {
    if (stage <= STAGE_GALANA) return stage;
    if (stage === STAGE_READ_BOOK) return Math.max(WIRE_ENTER_CAVES, Number(player?.getAttribute?.(CAVES_ATTRIBUTE)) || 0);
    return CANONICAL_WIRE_BY_STAGE[stage] ?? stage;
  }

  const AGILITY_REQUIREMENT = 18;

  // House spawns are nameless transform parents; getContentId resolves these.
  const LORD_NPC_IDS = new Set([
    NpcIdentifiers.LORD_KANDUR_HOSIDIUS, // 10966
    NpcIdentifiers.LORD_KANDUR_HOSIDIUS_3, // 10971
    NpcIdentifiers.LORD_KANDUR_HOSIDIUS_4, // 11033 - house 11143 resolves here
  ]);
  const LORD_MULTI_NPC_ID = 11143; // hosidiusquest_lord, which has no name of its own
  const ELENA_NPC_IDS = new Set([
    NpcIdentifiers.ELENA_HOSIDIUS, // 10982
    NpcIdentifiers.ELENA_HOSIDIUS_3, // 11034 - house 11144 resolves here
  ]);
  const CHAMBER_ARTUR_NPC_ID = NpcIdentifiers.ARTUR_HOSIDIUS_2; // 7899, in both recordings
  const KING_ARTUR_NPC_ID = NpcIdentifiers.KING_ARTUR_HOSIDIUS; // 10977, on the castle balcony after A Kingdom Divided (spawn 11137)
  const ARTUR_NPC_IDS = new Set([
    NpcIdentifiers.ARTUR_HOSIDIUS, // 7898 - the 7925 house transform
    CHAMBER_ARTUR_NPC_ID,
    KING_ARTUR_NPC_ID,
  ]);
  const BUTLER_NPC_ID = NpcIdentifiers.BUTLER_JARVIS; // 7900
  const OLIVIA_NPC_ID = NpcIdentifiers.CHEF_OLIVIA; // 7901
  const GALANA_NPC_ID = NpcIdentifiers.GALANA; // 7902
  const SAND_SNAKE_NPC_ID = NpcIdentifiers.SAND_SNAKE_2; // 7903 HOSIDIUSQUEST_SNAKE
  const QUEST_SPEAKER_NPC_IDS = new Set([
    ...LORD_NPC_IDS,
    ...ELENA_NPC_IDS,
    ...ARTUR_NPC_IDS,
    BUTLER_NPC_ID,
    OLIVIA_NPC_ID,
    GALANA_NPC_ID,
  ]);

  const VARLAMORE_ENVOY_ITEM_ID = ItemIdentifiers.VARLAMORE_ENVOY; // 21756
  const ROYAL_ACCORD_ITEM_ID = ItemIdentifiers.ROYAL_ACCORD_OF_TWILL; // 21758
  const LANCALLIUMS_PAGE_ITEM_ID = ItemIdentifiers.LUNCH_BY_THE_LANCALLIUMS; // 21762
  const MEMOIRS_ITEM_IDS = new Set([
    ItemIdentifiers.KHAREDSTS_MEMOIRS, // 21760
    ItemIdentifiers.KHAREDSTS_MEMOIRS_2, // 21761
    ItemIdentifiers.BOOK_OF_THE_DEAD, // 25818, the memoirs after A Kingdom Divided
  ]);
  const COMPLETION_JINGLE_ID = 152;
  const COINS_ITEM_ID = ItemIdentifiers.COINS; // 995

  const CAVE_ENTRANCE_OBJECT_ID = ObjectIdentifiers.CAVE_58; // 31690
  const SAND_PILE_OBJECT_ID = ObjectIdentifiers.SAND_PILE_2; // 31691
  const TUNNEL_ENTRANCE_OBJECT_ID = ObjectIdentifiers.TUNNEL_ENTRANCE_2; // 31692
  const ROPE_OBJECT_ID = ObjectIdentifiers.ROPE_8; // 31693
  const CHEST_OBJECT_ID = ObjectIdentifiers.CHEST_109; // 31703

  const ENVOY_PLACEHOLDER = "[top/middle/bottom] floor, [north/south] [eastern/western] bay";

  const HOSIDIUS_HOUSE_ZONE = { minX: 1770, maxX: 1800, minY: 3555, maxY: 3585, levels: [0, 1, 2] };
  const LIBRARY_ZONE = { minX: 1600, maxX: 1665, minY: 3780, maxY: 3835, levels: [0, 1, 2] };
  const CAVE_ZONE = { minX: 1630, maxX: 1730, minY: 9720, maxY: 9870, levels: [0, 1] };

  const CAVE_ENTRY_TILE = new Location(1646, 9848, 0); // A tick 2108, B tick 951
  const CAVE_SURFACE_TILE = new Location(1644, 3448, 0);
  const UPPER_CAVE_TILE = new Location(1671, 9800, 0);
  const CLIMB_DOWN_ANIMATION = 827; // human_pickupfloor
  const CLIMB_UP_ANIMATION = 828; // human_reachforladder

  /**
   * The Envoy to Varlamore, page by page: the first two pages as recorded (rsprox.com d174517363d44f45a4cc72e23763a6b9 tick
   * 1998), the other eight from the Wiki's pictures of the book, which break their lines at the same width.
   */
  const ENVOY_TITLE = "The Envoy to Varlamore";
  const ENVOY_PAGES = bookPagesFromSpreads(require("../data/varlamore-envoy-book.json"));

  let quest;
  /** Everyone's own pages, for the talks the quest's page does not have. */
  const OWN_PAGES = new Map([
    ...[...LORD_NPC_IDS].map((id) => [id, "Lord Kandur Hosidius"]),
    ...[...ELENA_NPC_IDS].map((id) => [id, "Elena Hosidius"]),
    ...[...ARTUR_NPC_IDS].map((id) => [id, "Artur Hosidius"]),
    [BUTLER_NPC_ID, "Butler Jarvis"],
    [OLIVIA_NPC_ID, "Chef Olivia"],
    [GALANA_NPC_ID, "Galana"],
  ]);
  const talks = createTalks(api, {
    startTranscript,
    guards: ({ playing, npcId }) => QUEST_SPEAKER_NPC_IDS.has(npcId) && (playing?.page === PAGE || playing?.page === OWN_PAGES.get(npcId)),
  });

  const chamber = createChamber(api, {
    arturId: CHAMBER_ARTUR_NPC_ID,
    snakeId: SAND_SNAKE_NPC_ID,
    top: UPPER_CAVE_TILE,
    // Once the Accord has been found he is home, also for a player back for a lost one.
    inhabitants: (player) => ({ artur: quest.getStage(player) < STAGE_ACCORD_LOOTED, snake: quest.getStage(player) < STAGE_SNAKE_KILLED }),
    // A snake killed before Artur has asked for it moves nothing: ours, as both recordings speak to him before the rocks.
    onSnakeDead(player) {
      if (quest.getStage(player) === STAGE_MET_ARTUR) quest.setStage(player, STAGE_SNAKE_KILLED);
    },
  });

  const held = (player, itemId) => player.getInventory().getAmount(itemId) > 0;

  function pageAddedToMemoir(player) {
    return Number(player.getAttribute(MEMOIR_PAGE_ADDED_ATTRIBUTE)) > 0 ||
      (player.getPacketSender().getVarbit?.(VARBIT_PAGE_ADDED) ?? 0) !== 0;
  }

  /** The lost-page branch only applies before the page is recorded in the memoir; a page kept anywhere is not lost. */
  function lostLunchPage(player) {
    return quest.getStage(player) >= STAGE_COMPLETE &&
      memoirPageLost(api, player, LANCALLIUMS_PAGE_ITEM_ID, pageAddedToMemoir(player)) &&
      ownsMemoirBook(api, player);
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

  function otherQuestStage(player, key) {
    const request = { player, key, stage: null };
    api.emitCustomEvent("quest:get-stage", request);
    return Number.isFinite(request.stage) ? request.stage | 0 : 0;
  }

  /**
   * A Kingdom Divided only claims Lord Kandur in its own stage ranges
   * (AKingdomDivided.Quest.js: STAGE_HOUSES..STAGE_LOOKOUT 110-118,
   * STAGE_MEETING..STAGE_ACCORD 122-137, STAGE_ACCORD..STAGE_ARREST 138-145
   * and STAGE_ARREST..STAGE_COMPLETE 146-149). Outside them A Kingdom
   * Divided declines the Lord and he falls back to his generic transcript,
   * which has neither the Depths start option nor its hand-in, so the quest
   * could neither be started nor finished while it was in progress.
   */
  const AKD_LORD_STAGE_WINDOWS = [[110, 119], [122, 138], [138, 146], [146, 150]];

  function akdOwnsLord(player) {
    const stage = otherQuestStage(player, AKD_KEY);
    return AKD_LORD_STAGE_WINDOWS.some(([from, to]) => stage >= from && stage < to);
  }

  const akdComplete = (player) => otherQuestStage(player, AKD_KEY) >= AKD_STAGE_COMPLETE;

  function meetsRequirements(player) {
    if (player.getSkillManager().getMaxLevel(Skill.AGILITY) < AGILITY_REQUIREMENT) return false;
    return clientOfKourendComplete(player);
  }

  function syncArturVisibility(player) {
    const home = quest.getStage(player) >= STAGE_ACCORD_LOOTED;
    player.getPacketSender().sendVarbit(VARBIT_ARTUR_HOME, home ? 1 : 0);
  }

  // ==========================================================================
  // Dialogue variants
  // ==========================================================================

  function selectLordVariant(player) {
    const stage = quest.getStage(player);
    if (stage <= 0) return "starting-off";
    if (stage >= STAGE_COMPLETE) {
      return lostLunchPage(player)
        ? "if-the-player-lost-the-memoir-page-before-using-it-on-the-memoir"
        : "standard-dialogue";
    }
    if (stage >= STAGE_ACCORD_LOOTED) return HAND_IN_VARIANT;
    return "starting-off-talking-to-lord-hosidius-again";
  }

  function selectJarvisVariant(player) {
    const stage = quest.getStage(player);
    if (stage <= 0) return "before-completing-the-depths-of-despair";
    if (stage >= STAGE_COMPLETE) return "after-completing-the-depths-of-despair";
    if (stage >= STAGE_ACCORD_LOOTED) return "finishing-up-talking-to-butler-jarvis-after-artur-returns";
    if (stage >= STAGE_OLIVIA) return "starting-off-talking-to-butler-jarvis-again";
    return "starting-off-talking-to-butler-jarvis";
  }

  function selectOliviaVariant(player) {
    const stage = quest.getStage(player);
    if (stage <= 0) return "standard-dialogue-before-starting-the-depths-of-despair";
    if (stage >= STAGE_COMPLETE) return "standard-dialogue-after-completing-the-depths-of-despair";
    if (stage >= STAGE_ACCORD_LOOTED) return "finishing-up-talking-to-chef-olivia-after-artur-returns";
    if (stage >= STAGE_OLIVIA) return "starting-off-talking-to-chef-olivia-talking-to-chef-olivia-again";
    return "starting-off-talking-to-chef-olivia";
  }

  function selectElenaVariant(player) {
    const stage = quest.getStage(player);
    if (stage <= 0) return "standard-dialogue-before-completing-the-depths-of-despair";
    if (stage >= STAGE_COMPLETE) return "standard-dialogue-after-completing-the-depths-of-despair";
    if (stage >= STAGE_ACCORD_LOOTED) return "finishing-up-talking-to-elena-hosidius-after-artur-returns";
    return "starting-off-talking-to-elena-hosidius";
  }

  function selectGalanaVariant(player) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_COMPLETE) return "after-the-depths-of-despair";
    if (stage <= STAGE_STARTED) return "before-the-depths-of-despair";
    if (stage === STAGE_OLIVIA) return "the-envoy-to-varlamore-talking-to-galana";
    return "the-envoy-to-varlamore-talking-to-galana-talking-to-galana-again";
  }

  function selectChamberArturVariant(player) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_ACCORD_LOOTED) return "the-envoy-to-varlamore-after-emptying-the-chest";
    if (stage === STAGE_SNAKE_KILLED) return "the-envoy-to-varlamore-talking-to-artur-hosidius-after-killing-the-snake";
    if (stage === STAGE_MET_ARTUR) return "the-envoy-to-varlamore-talking-to-artur-hosidius-talking-to-artur-hosidius-again";
    return "the-envoy-to-varlamore-talking-to-artur-hosidius";
  }

  function selectHomeArturVariant(player) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_COMPLETE) return "standard-dialogue-after-the-completion-of-the-depths-of-despair";
    if (stage >= STAGE_ACCORD_LOOTED) return "finishing-up-talking-to-artur";
    return null; // hidden before he returns home (transform varbit 12153)
  }

  function selectVariant({ npcId, player, npc }) {
    const tile = tileOf(npc?.getLocation?.());
    // The dialogue test drives the selector without an NPC object; trust the id then.
    const at = (zone) => !npc || inZone(zone, tile);
    if (LORD_NPC_IDS.has(npcId)) {
      if (!at(HOSIDIUS_HOUSE_ZONE)) return null;
      // A Kingdom Divided's Lord Kandur story owns the conversation while active.
      return akdOwnsLord(player) ? null : selectLordVariant(player);
    }
    if (ELENA_NPC_IDS.has(npcId)) {
      if (!at(HOSIDIUS_HOUSE_ZONE)) return null;
      if (akdComplete(player)) return "standard-dialogue-after-completing-a-kingdom-divided";
      return selectElenaVariant(player);
    }
    if (npcId === BUTLER_NPC_ID) {
      if (!at(HOSIDIUS_HOUSE_ZONE)) return null;
      return akdComplete(player) ? "after-completing-a-kingdom-divided" : selectJarvisVariant(player);
    }
    if (npcId === OLIVIA_NPC_ID) {
      if (!at(HOSIDIUS_HOUSE_ZONE)) return null;
      return akdComplete(player) ? "standard-dialogue-after-completing-a-kingdom-divided" : selectOliviaVariant(player);
    }
    if (npcId === GALANA_NPC_ID) {
      return at(LIBRARY_ZONE) ? selectGalanaVariant(player) : null;
    }
    // Wiki (Lunch by the Lancalliums): after A Kingdom Divided the king replaces the page, and Lord Kandur is gone.
    if (npcId === KING_ARTUR_NPC_ID) return akdComplete(player) ? KING_AFTER_VARIANT : null;
    if (ARTUR_NPC_IDS.has(npcId)) {
      if (chamber.isArtur(player, npc)) return selectChamberArturVariant(player);
      if (!at(HOSIDIUS_HOUSE_ZONE)) return null;
      return akdComplete(player) ? KING_AFTER_VARIANT : selectHomeArturVariant(player);
    }
    return null;
  }

  /** The wiki prose conditions, keyed off their step ids on the quest page. */
  function answerCondition({ player, stepId }) {
    switch (stepId) {
      case "Kac5Aj":
        return !meetsRequirements(player);
      case "TrbpPj":
        return meetsRequirements(player);
      case "ke_p6B":
        return !held(player, ROYAL_ACCORD_ITEM_ID);
      case "AsCy-M":
        return held(player, ROYAL_ACCORD_ITEM_ID);
      case KING_LOST_PAGE_CONDITION:
        return lostLunchPage(player);
      default:
        return null;
    }
  }

  /**
   * Galana sends the player where the library keeps the Envoy now, in her own words: "Try the top floor, central area." and
   * "Try the bottom floor, south western bay." (rsprox.com d174517363d44f45a4cc72e23763a6b9 tick 1831, 8d60194028b5415c94bb8c95f77d07ad tick 524).
   */
  function whereTheEnvoyIs(text) {
    const request = { itemId: VARLAMORE_ENVOY_ITEM_ID, spot: null };
    api.emitCustomEvent("arceuus-library:locate", request);
    if (!request.spot) return text;
    return text.replace(ENVOY_PLACEHOLDER, `${request.spot.floor} floor, ${request.spot.area.replace("-", " ")}`);
  }

  // ==========================================================================
  // Dialogue side effects
  // ==========================================================================

  /** Talk-to: the quest plays its people's talks itself, for their chatboxes to have an owner. */
  function handleNpcInteraction(event) {
    if (event.handled || !QUEST_SPEAKER_NPC_IDS.has(event.npcId)) return;
    const actions = event.definition?.getActions?.() ?? [];
    if (String(actions[event.clickType - 1] ?? "").toLowerCase() !== "talk-to") return;
    const { player, npcId, npc } = event;
    const variant = selectVariant({ npcId, player, npc });
    if (!variant) return;
    const page = loadTranscripts(api)[PAGE].variants[variant] ? PAGE : OWN_PAGES.get(npcId);
    event.handled = talks.play(player, npcId, page, variant, npc ?? null) === true;
  }

  /**
   * What moves the quest on: a line as it shows, each on the tick of the Continue before it. The start comes with the Lord's thanks
   * (A tick 1592, B tick 302), Olivia's step with the library (1649, 366), Galana's with the book's name (1819, 512) and Artur's
   * with the player's promise (2318, 1124).
   */
  const STEPS = [
    ["Lord Kandur Hosidius", /^Thank you friend\. I suggest you begin your search/, 0, (player) => {
      if (!meetsRequirements(player)) return;
      quest.setStage(player, STAGE_STARTED);
      player.sendMessage(questStartMessage(player, quest.name));
    }],
    ["Chef Olivia", /^He's been spending a lot of time in the Arceuus Library recently/, STAGE_STARTED, (player) => quest.setStage(player, STAGE_OLIVIA)],
    ["Galana", /^Many have tried and failed\./, STAGE_OLIVIA, (player) => quest.setStage(player, STAGE_GALANA)],
    ["Artur Hosidius", /^Typical\. Fine, I'll kill the snake\./, STAGE_READ_BOOK, (player) => {
      quest.setStage(player, STAGE_MET_ARTUR);
      chamber.needSnake(player);
    }],
  ];
  const HAND_IN_VARIANT = "finishing-up-returning-to-lord-hosidius";
  const HAND_IN_STEP = "2AuI1C"; // Congratulations! Quest complete!
  // Artur's talk after A Kingdom Divided: "If the player has lost Lunch by the Lancalliums:" and what he then hands over.
  const KING_AFTER_VARIANT = "standard-dialogue-after-the-completion-of-a-kingdom-divided";
  const KING_LOST_PAGE_CONDITION = "wfupMp";
  const KING_LOST_PAGE_STEP = "u5xOqW";
  const LOST_PAGE_LINE = /^I assume you're after that reward I promised you/;

  function handleDialogueLine(event) {
    const { player, npcId } = event;
    if (!QUEST_SPEAKER_NPC_IDS.has(npcId)) return;
    let text = String(event.text ?? "");
    if (text.includes("[player name]")) {
      text = text.replace(/\[player name\]/gi, String(player.getDisplayName()));
      event.text = text;
    }
    if (npcId === GALANA_NPC_ID) event.text = whereTheEnvoyIs(text);
    if (event.playing?.page === PAGE) setRecordedHead(event);
    const step = event.playing?.page === PAGE && STEPS.find(([who, line]) => who === OWN_PAGES.get(npcId) && line.test(text));
    if (step) event.before = () => { if (talks.holds(event) && quest.getStage(player) === step[2]) step[3](player); };
    if (LORD_NPC_IDS.has(npcId) && LOST_PAGE_LINE.test(text)) event.before = () => { if (talks.holds(event)) giveLostPage(player); };
  }

  function setRecordedHead(event) {
    const { step, npcId } = event;
    const byPlayer = typeof step.player === "string";
    const heads = HEADS[OWN_PAGES.get(npcId)]?.[byPlayer ? "player" : "npc"];
    event.expression = heads?.[byPlayer ? step.player : step.npc ?? step.text] ?? event.expression;
    // Live's head for the Lord is the multi-NPC that stands in his house (A tick 1571, B tick 276).
    if (!byPlayer && LORD_NPC_IDS.has(npcId)) event.speakerId = LORD_MULTI_NPC_ID;
  }

  function giveLostPage(player) {
    if (!lostLunchPage(player)) return;
    const inventory = player.getInventory();
    if (inventory.getFreeSlots() < 1) player.sendMessage("You need a free inventory slot to take the memoir page.");
    else inventory.adds(LANCALLIUMS_PAGE_ITEM_ID, 1);
  }

  // ==========================================================================
  // Into the caves and out of them, and the chest
  // ==========================================================================

  /** A check for later: whether nothing has taken the player from where they are now, a forced move or a move onto the same tile included. */
  function staying(player) {
    const teleports = player.getTeleportSerial?.(), area = player.getPrivateArea?.() ?? null;
    return () => !taken(player) && !forced(player) && player.getTeleportSerial?.() === teleports && (player.getPrivateArea?.() ?? null) === area;
  }

  /**
   * A climb: the message and the animation as the player gets there, and the other end a tick later (A ticks 2107-2108 and
   * 2266-2267, B ticks 950-951 and 1066-1067). Ours: the two ways up, which no public recording shows, mirror the ways down.
   */
  function climb(player, animation, message, arrive, begun) {
    if (ObstacleRunner.isBusy(player)) return;
    const stays = staying(player);
    afterArrival(api.core, player, () => {
      if (ObstacleRunner.isBusy(player) || !stays()) return;
      begun?.();
      ObstacleRunner.run({ player }, [{ msg: message }, { anim: animation }, { wait: 1 }, { run: () => (stays() ? arrive() : stopRun(player)) }], { busyVarbit: true, keepAnimation: true });
    });
  }

  /** The varbit's 6 and 7: it never steps back in either recording. */
  function reachedInCaves(player, value) {
    if (quest.getStage(player) !== STAGE_READ_BOOK || wireValue(STAGE_READ_BOOK, player) >= value) return;
    player.setAttribute(CAVES_ATTRIBUTE, value);
    player.getPacketSender().sendVarbit(VARBIT_HOSIDIUS_QUEST, value);
  }

  function handleAction(event) {
    if (event.stepId === KING_LOST_PAGE_STEP) {
      event.handled = true;
      if (talks.holds(event)) giveLostPage(event.player);
      return;
    }
    if (event.stepId !== HAND_IN_STEP) return;
    event.handled = true;
    event.end = true;
    if (talks.holds(event)) handInAccord(event.player, event.npcId, event.npc);
  }

  /** The Lord takes the Accord as his promise is continued (A tick 2544, B tick 1274); one gone since gets nothing for it. */
  function handInAccord(player, npcId, npc) {
    if (quest.isComplete(player) || quest.getStage(player) < STAGE_ACCORD_LOOTED || !held(player, ROYAL_ACCORD_ITEM_ID)) return;
    player.getInventory().deleteNumber(ROYAL_ACCORD_ITEM_ID, 1);
    quest.complete(player);
    player.getPacketSender().sendVarbit(VARBIT_HOSIDIUS_REWARD, 1);
    // "Is there anything else I can do for you?" comes as the scroll is closed (A tick 2547, B tick 1276).
    const stillHere = talks.waitHere(player);
    afterCompletionScroll(player, () => {
      if (stillHere()) talks.play(player, npcId, PAGE, HAND_IN_VARIANT, npc, afterTheReward);
    });
  }

  function afterTheReward(steps) {
    const withAccord = steps.find((step) => step.id === "AsCy-M").steps;
    return withAccord.slice(withAccord.findIndex((step) => step.id === HAND_IN_STEP) + 1);
  }

  function handleObjectInteraction(event) {
    const { player, objectId } = event;
    switch (objectId) {
      case CAVE_ENTRANCE_OBJECT_ID:
        event.handled = true;
        enterCave(player);
        return;
      case SAND_PILE_OBJECT_ID:
        event.handled = true;
        leaveCave(player);
        return;
      case TUNNEL_ENTRANCE_OBJECT_ID:
        event.handled = true;
        climbDownTunnel(player);
        return;
      case ROPE_OBJECT_ID:
        event.handled = true;
        climbUpRope(player);
        return;
      case CHEST_OBJECT_ID:
        event.handled = true;
        searchChest(player);
        return;
      default:
    }
  }

  /** The caves are for who has read the Envoy (Wiki, The Depths of Despair). Ours: the tunnel to the chamber says the same. */
  function refusedBeforeTheEnvoy(player) {
    if (quest.getStage(player) >= STAGE_READ_BOOK) return false;
    player.sendMessage("You have no reason to go in there.");
    return true;
  }

  function enterCave(player) {
    if (refusedBeforeTheEnvoy(player)) return;
    climb(player, CLIMB_DOWN_ANIMATION, "You climb down into the cave.", () => player.moveTo(CAVE_ENTRY_TILE.clone()), () => reachedInCaves(player, WIRE_LOWER_CAVES));
  }

  /** The caves stay open after the quest, but not the Sand Snake's chamber (Wiki, Crabclaw Caves, revision 15356301). */
  function climbDownTunnel(player) {
    if (quest.isComplete(player)) {
      player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
        new PlayerDialogue(0, "I don't really want to go down there again.")
      ));
      return;
    }
    if (refusedBeforeTheEnvoy(player)) return;
    climb(player, CLIMB_DOWN_ANIMATION, "You climb down the rope.", () => {
      reachedInCaves(player, WIRE_ARTUR);
      chamber.enter(player);
    });
  }

  function climbUpRope(player) {
    climb(player, CLIMB_UP_ANIMATION, "You climb up the rope.", () => player.moveTo(UPPER_CAVE_TILE.clone()));
  }

  function leaveCave(player) {
    climb(player, CLIMB_UP_ANIMATION, "You climb up the sand pile.", () => player.moveTo(CAVE_SURFACE_TILE.clone()));
  }

  /**
   * The Accord, with its box, and Artur home with it (A ticks 2390-2391, B ticks 1184-1185). It can be fetched again when it is
   * lost (Lord Hosidius: "Well go fetch it and bring it here."); the two refusals are the transcript's.
   */
  function searchChest(player) {
    if (!chamber.isIn(player) || quest.getStage(player) < STAGE_SNAKE_KILLED) return;
    const stays = staying(player);
    afterArrival(api.core, player, () => {
      if (!stays()) return;
      if (ownsAnywhere(api, player, ROYAL_ACCORD_ITEM_ID)) {
        player.sendMessage("You have already recovered the Accord.");
        return;
      }
      if (player.getInventory().isFull()) {
        player.sendMessage("You do not have enough inventory space to loot this chest.");
        return;
      }
      player.getInventory().adds(ROYAL_ACCORD_ITEM_ID, 1);
      if (quest.getStage(player) < STAGE_ACCORD_LOOTED) {
        quest.setStage(player, STAGE_ACCORD_LOOTED);
        syncArturVisibility(player);
      }
      player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
        new ItemStatementDialogue(0, ROYAL_ACCORD_ITEM_ID, "You search the chest and find the original Royal Accord of Twill.")
      ));
    });
  }

  // ==========================================================================
  // Reading the Envoy
  // ==========================================================================

  function handleItemAction(event) {
    const { player, itemId } = event;
    if (itemId !== VARLAMORE_ENVOY_ITEM_ID) return;
    if (!String(event.option ?? "").toLowerCase().includes("read")) return;
    event.handled = true;
    openBook(player, ENVOY_TITLE, ENVOY_PAGES);
    if (quest.getStage(player) === STAGE_GALANA) quest.setStage(player, STAGE_READ_BOOK);
  }

  /** "You add an entry to Kharedst's Memoirs." */
  function useLunchPageOnMemoirs(event) {
    const { player, usedItemId, usedWithItemId } = event;
    const pair = new Set([usedItemId, usedWithItemId]);
    if (!pair.has(LANCALLIUMS_PAGE_ITEM_ID) || ![usedItemId, usedWithItemId].some((id) => MEMOIRS_ITEM_IDS.has(id))) return;
    if (pageAddedToMemoir(player)) return;
    event.handled = true;
    player.getInventory().deleteNumber(LANCALLIUMS_PAGE_ITEM_ID, 1);
    player.setAttribute(MEMOIR_PAGE_ADDED_ATTRIBUTE, 1);
    player.getPacketSender().sendVarbit(VARBIT_PAGE_ADDED, 1);
    // Imported recording 20261024T220030-d73fc6a, tick134: the page objectbox.
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
      new ItemStatementDialogue(0, LANCALLIUMS_PAGE_ITEM_ID, "You add an entry to Kharedst's Memoirs.")
    ));
  }

  /** The generic Ladders plugin owns objects named "Rope" and would prompt before our handler runs. */
  function claimRopeClimb(request) {
    if (request.objectId !== ROPE_OBJECT_ID) return;
    request.handled = true;
    climbUpRope(request.player);
  }

  function syncRewardVar(player) {
    const claimed = quest.getStage(player) >= STAGE_COMPLETE ? 1 : 0;
    player.getPacketSender().sendVarbit(VARBIT_HOSIDIUS_REWARD, claimed);
  }

  /** Publishes the native quest wire value for the player's current step. */
  function publishWire(player) {
    player.getPacketSender().sendVarbit(VARBIT_HOSIDIUS_QUEST, wireValue(quest.getStage(player), player));
  }

  function handleLogin({ player }) {
    chamber.recover({ player });
    // A save from before the caves' two varbit values were kept.
    if (inZone(CAVE_ZONE, player.getLocation())) reachedInCaves(player, WIRE_LOWER_CAVES);
    syncArturVisibility(player);
    syncRewardVar(player);
    const pageAdded = Number(player.getAttribute(MEMOIR_PAGE_ADDED_ATTRIBUTE)) > 0 ||
      (player.getPacketSender().getVarbit?.(VARBIT_PAGE_ADDED) ?? 0) !== 0;
    if (pageAdded) {
      player.setAttribute(MEMOIR_PAGE_ADDED_ATTRIBUTE, 1);
      player.getPacketSender().sendVarbit(VARBIT_PAGE_ADDED, 1);
    }
    publishWire(player);
    refreshQuestList(player);
  }

  // ==========================================================================
  // Journal and reward
  // ==========================================================================

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>Lord Kandur Hosidius asked me to find his missing son Artur.</str>",
        "<str>I tracked Artur to the Crabclaw Caves and helped him recover</str>",
        "<str>the original Royal Accord of Twill.</str>",
        "<str>I returned the Accord to Lord Hosidius and claimed my reward.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage >= STAGE_STARTED) {
      const lines = [
        "<str>Lord Kandur Hosidius asked me to find his missing son Artur.</str>",
      ];
      if (stage >= STAGE_OLIVIA) {
        lines.push(
          "<str>Chef Olivia told me Artur was searching for the Royal Accord of</str>",
          "<str>Twill and had been spending his time in the Arceuus Library.</str>"
        );
      }
      if (stage >= STAGE_GALANA) {
        lines.push("<str>Galana told me to look for 'The Envoy to Varlamore' in the library.</str>");
      }
      if (stage >= STAGE_READ_BOOK) {
        lines.push(
          "<str>I read the book and learned the Accord sank with a ship in the</str>",
          "<str>Crabclaw Caves, south of the Woodcutting Guild.</str>"
        );
      }
      if (stage >= STAGE_MET_ARTUR) {
        lines.push("<str>I found Artur in the caves. He asked me to kill the Sand Snake.</str>");
      }
      if (stage >= STAGE_SNAKE_KILLED) lines.push("<str>I killed the Sand Snake.</str>");
      if (stage >= STAGE_ACCORD_LOOTED) {
        lines.push("<str>I recovered the Royal Accord of Twill from the chest.</str>");
      }
      if (stage >= STAGE_ACCORD_LOOTED) {
        lines.push(
          "<str>Artur has returned home.</str>",
          "",
          "I should return the Accord to <col=800000>Lord Kandur Hosidius</col>."
        );
      } else {
        lines.push("", "I should continue my search for <col=800000>Artur</col>.");
      }
      return lines;
    }
    return [
      "I can start this quest by speaking to",
      "<col=800000>Lord Kandur Hosidius</col> in his home in <col=800000>Hosidius</col>,",
      "north-west of the Vinery.",
      "",
      "I must have completed <col=800000>Client of Kourend</col> and have an",
      "<col=800000>Agility</col> level of 18 to start this quest.",
    ];
  }

  function grantReward(player) {
    player.getSkillManager().addExperiences(Skill.AGILITY, 1500);
    giveReward(player, COINS_ITEM_ID, 4000);
  }

  api.persistAttribute(MEMOIR_PAGE_ADDED_ATTRIBUTE, 0);
  api.persistAttribute(CAVES_ATTRIBUTE, 0);
  ObstacleRunner.init(api);

  quest = registerQuest(api, {
    combatNpcIds: () => [SAND_SNAKE_NPC_ID],
    key: "the_depths_of_despair",
    name: "The Depths of Despair",
    varpId: VARP_HOSIDIUS_QUEST,
    varbitId: VARBIT_HOSIDIUS_QUEST,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 1,
    xpRewards: [{ skillId: Skill.AGILITY.getIndex(), amount: 1500, label: "Agility" }],
    rewardItemId: LANCALLIUMS_PAGE_ITEM_ID,
    // The scroll as live sends it (A tick 2544, B tick 1274): "quest complete 1", the Accord and four lines.
    completionJingleId: COMPLETION_JINGLE_ID,
    completionJingleLengthMs: 6325,
    scrollItemId: ROYAL_ACCORD_ITEM_ID,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    rewardText: ["1 Quest Point", "4,000 Coins", "1,500 Agility XP", "A Memoir Page"],
    buildJournal,
    onReward: grantReward,
    varbitValue: wireValue,
  });

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onNpcInteraction(handleNpcInteraction);
  api.onCustomEvent("npc-dialogue:line", handleDialogueLine);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:line", talks.holdLine); // last: it wraps what the line's other handlers set
  api.onCustomEvent("npc-dialogue:hook", talks.holdChoice);
  api.onCustomEvent("npc-dialogue:choice", talks.holdChoice);
  api.onCustomEvent("npc-dialogue:menu", talks.holdMenu);
  api.onCustomEvent("interface:opened", talks.windowOpened);
  api.onCustomEvent("player:input", talks.beforeInput);
  api.onObjectInteraction(handleObjectInteraction);
  api.onCustomEvent("ladders:climb", claimRopeClimb);
  api.onItemAction(handleItemAction);
  api.onItemOnItem(useLunchPageOnMemoirs);
  api.onNpcDeath(chamber.handleNpcDeath);
  api.onCustomEvent("gravestones:grave-location", chamber.graveAbove);
  api.onPlayerLogin(handleLogin);
};
