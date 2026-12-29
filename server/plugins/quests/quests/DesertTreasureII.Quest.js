/** Desert Treasure II - The Fallen Empire. */
const { died, landing, onTheWay, staying, taken } = require("../../world/Landing");
const { holds, sceneLayers } = require("../../world/AtmosphereOverlay");
const { blockNow } = require("../../combat/effects/DinhsBulwark.EquipmentEffects");
const PrayerPenetration = require("../../combat/PrayerPenetration");

module.exports = function registerDesertTreasureII(api) {
  const MAX_STACK_AMOUNT = 0x7fffffff;
  const { Skill, Item, MagicSpellbook, ItemIdentifiers: I, NpcIdentifiers: N, ObjectIdentifiers: O } = api.core;

  /** Room for one more of `itemId` (`adds` never reports a failure); a slotless stand-in falls back to free slots. */
  function hasRoom(inventory, itemId) {
    if (typeof inventory.getAddableAmount === "function") return inventory.getAddableAmount(new Item(itemId, 1)) >= 1;
    return (inventory.getFreeSlots?.() ?? 1) > 0;
  }
  const CameraShake = require("../../interface/CameraShake.plugin");
  const { shutRemoteSupplies } = require("../../interface/RemoteSupplies");
  const { besideInventory, setBesideInventory } = require("../../interface/WindowItems");
  const { registerQuest, startTranscript, questStartMessage, openLongScroll } = require("../QuestRuntime");
  const PAGE = "Desert Treasure II - The Fallen Empire";
  const { findBestPickaxe } = require("../../skills/Mining.plugin");
  const { createJournal } = require("../dt2/Journal.DesertTreasureII");
  const { setCutsceneInterface, holdSceneClicks } = require("../QuestScenes");
  const { ownsAnywhere } = require("../OwnedItems.Quests");
  const WAR_ROOM_GOLEM_LOC = 49511; // Cache multiloc bases are the actual map objects.
  const WAR_ROOM_ALTAR_LOC = 49512;
  const DIGSITE_CREVICE_LOC = 49510; // Cache dt2_digsite_crevice multiloc has no generated constant.
  const KORBAL_HERBS_LOC = 49494;
  const ARGIAN_BUSH_LOC = 49493;
  const LASSAR_CISTERN_DRAIN_LOC = 49488;
  const FINAL_WIGHT_SMOKE_WHITE = 46622;
  const FINAL_WIGHT_SMOKE_PINK = 47505;
  const FINAL_WIGHT_PORTAL = 12334;
  const FINAL_WIGHT_PORTAL_LEECH = 12335;
  const FINAL_WIGHT_KASONDE_POOL_ONE = 48752;
  const FINAL_WIGHT_KASONDE_POOL_TWO = 48751;
  // rsprox 1703 (t16452+): the Figure's orb is projectile 2534 (delay 45, speed 80, heights 70 -> 2)
  // after anim 8977; it lands as map anim 2535 with area sound 156.
  const FINAL_FIGURE_ORB_PROJECTILE = 2534;
  const FINAL_FIGURE_ORB_ANIM = 8977, FINAL_FIGURE_ORB_IMPACT = 2535, FINAL_FIGURE_ORB_SOUND = 156;
  // The temple's barrier, portals and cell objects are in dt2/Finale.DesertTreasureII.js.
  // Wiki: approximately every ten attacks, she freezes the player, then throws an orb; the
  // freeze lasts 3 ticks (rsprox 1703).
  const FINAL_FIGURE_SPECIAL_ATTACKS = 10;
  const FINAL_FIGURE_STUN_TICKS = 3;
  const FINAL_FIGURE_CELL_BOUNDS = new api.core.Boundary(3082, 3122, 9243, 9271, 0);
  // Quest Helper's marker is on a cache wall tile. These adjacent southern tiles are clear.
  const FINAL_PLAYER_SPAWN = [32, 42];
  const S = { STARTED: 1, VAULT: 2, DIG: 3, ROCKS: 4, GUARDIAN: 5, MACHINE: 6, CHAPTERS: 7, FINALE: 11, COMPLETE: 12 };
  // Saves from before free chapter order kept the chapters as stages 7-10, always played
  // Vardorvis, Leviathan, Sucellus, Whisperer (see migrateChapterStage).
  const LEGACY_CHAPTER_STAGES = { 8: 1, 9: 2, 10: 3 };
  // The four chapters "can be done in any order or progressed through concurrently" (Wiki).
  // Each keeps its own varbit; the values come from rsprox 1703 and Quest Helper
  // (DesertTreasureII.java:518-521). code is what the dt2_*_medallion slots record, statue the
  // STATUES index; live raises dt2 (14862) by 2 when a chapter reaches entered, boss, killed,
  // found and done (the last one only for a placed medallion).
  const CHAPTERS = {
    vardorvis: { code: 1, statue: 0, varbit: 15125, entered: 12, boss: 40, killed: 42, found: 54, done: 56 },
    whisperer: { code: 2, statue: 1, varbit: 15126, entered: 8, boss: 42, killed: 44, found: 46, done: 48 },
    sucellus: { code: 3, statue: 2, varbit: 15127, entered: 6, boss: 62, killed: 64, found: 68, done: 70 },
    leviathan: { code: 4, statue: 3, varbit: 15128, entered: 6, boss: 40, killed: 42, found: 48, done: 50 },
  };
  const CHAPTER_KEYS = ["vardorvis", "leviathan", "sucellus", "whisperer"]; // the Wiki's chapter order
  const CHAPTER_UNLOCKED = 2; // every chapter varbit 0 -> 2 on the Frostenhorn record tick (rsprox 1703)
  const CHAPTERS_OPEN_PROGRESS = 42;
  // dt2_first..fourth_medallion: the chapter code of each medallion, in the order placed. Placing
  // the third fills the fourth with the remaining chapter (rsprox 1703).
  const MEDALLION_SLOT_VARBITS = [15132, 15133, 15134, 15135];
  // dt2_catalytic_guardian: 1 when the chapters open, 2 once the Guardian hears of the Scar (rsprox 1703).
  const CATALYTIC_GUARDIAN_VARBIT = 15130;
  const RING_REWARD_VARBIT = 15138, REWARD_LAMP_VARBIT = 15123;
  const STRANGLEWOOD_INGREDIENT_VARBITS = [15136, 15137]; // dt2_stranglewood_ingredient_1/_2 (rsprox 1703)
  // Cache quest dbrow 2343, column 19 completes at 118; QuestHelper records the intervening milestones.
  function nativeProgress(rawStage, player) {
    const stage = chapterStage(rawStage);
    const attr = key => player?.getAttribute(key);
    if (stage >= S.COMPLETE) return 118;
    if (stage === S.FINALE) {
      // rsprox 1703: 110 with the four wights dead, 112 once the Mahjarrat leave (THImb4), 114 after Hazeel (aP86Oy).
      if (attr(FINAL_WIGHTS_COMPLETE)) return Math.max(110, Number(attr(FINAL_AFTERMATH_PROGRESS)) || 0);
      if (attr(FINAL_WIGHTS_STARTED)) return 102 + 2 * (Number(attr(FINAL_WIGHT_INDEX)) || 0);
      return 100;
    }
    if (stage === S.CHAPTERS) {
      if (player && inLastMedallionTrial(player)) {
        if (attr(FINAL_FIGURE_DEFEATED)) return has(player, lastMedallion(player)) ? 96 : 94;
        if (attr(FINAL_FIGURE_STARTED)) return 92;
        if (attr(FINAL_CELL_ACTIVE)) return attr(FINAL_CELL_GATE_OPENED) || attr(FINAL_CELL_CHEST) ? 90 : 88;
      }
      return player ? chaptersProgress(player) : CHAPTERS_OPEN_PROGRESS;
    }
    if (stage === S.MACHINE) {
      if (attr(BANIKAN_LEFT)) return 40;
      // rsprox 1703 [1439]: 38 on Banikan's "I'd appreciate that...", not as the last record closes.
      if (Number(attr(SEARCHED_NAMES)) === 15 && player && opening?.stepValue(player, rawStage) === 38) return 38;
      // rsprox 1703 [1323], [1329]: 34 when it powers up, 36 once it is asked for a search term.
      if (attr(GOLEM_SOLVED)) return player && opening?.stepValue(player, rawStage) === 36 ? 36 : 34;
      if (attr(CELLS_INSERTED)) return 32;
      if (attr(GOLEM_INSPECTED)) return 30;
      if (attr(BANIKAN_BRIEFED)) return 28;
      return player && opening?.stepValue(player, rawStage) === 26 ? 26 : 24;
    }
    if (stage === S.STARTED) {
      if (player && opening?.inScene(player)) return 2; // rsprox 1703 [725-750]: the walk-in cutscene
      if ((Number(attr("desert-treasure-ii:statues")) & 31) === 31) return 8;
      return attr(ATTR_SMITH_INTRO) ? 6 : 4;
    }
    // rsprox 1703: 14 at the winch, 16 and 18 in Dr Banikan's talk, 22 after the rocks' transcript.
    return Math.max(({ 0: 0, 2: 10, 3: 12, 4: 18, 5: 20 })[stage] ?? 0, (player && opening?.stepValue(player, rawStage)) || 0);
  }
  // 42, then 2 for every chapter milestone and pursuer meeting, whichever chapter it is in:
  // 1703 (Vardorvis, Leviathan, Sucellus, Whisperer) reads 54, 66, 78 at each placed medallion
  // and 86 with the fourth found. Applying it to other orders is inferred.
  function chaptersProgress(player) {
    let steps = Math.min(3, pursuerMeetings(player));
    for (const key of CHAPTER_KEYS) {
      const chapter = CHAPTERS[key];
      const value = chapterValue(player, key);
      steps += [chapter.entered, chapter.boss, chapter.killed, chapter.found].filter(at => value >= at).length;
      if (chapterPlaced(player, key)) steps++;
    }
    return CHAPTERS_OPEN_PROGRESS + 2 * steps;
  }
  function stranglewoodProgress(player) {
    // QuestHelper DT2_STRANGLEWOOD milestones drive the cache desk, boat and later scenery.
    const progress = Number(player.getAttribute(VARDORVIS_PROGRESS)) || 0;
    // 24, then +2 for each ingredient picked (rsprox 1703: herb 24 -> 26, berries 26 -> 28).
    if (progress === 11) return 24 + 2 * [STRANGLEWOOD_HERB_TAKEN, STRANGLEWOOD_BERRIES_TAKEN].filter(key => player.getAttribute(key)).length;
    const value = [CHAPTER_UNLOCKED, 4, 6, 6, 8, 10, player.getAttribute(STRANGLEWOOD_CITY_ENTERED) ? 16 : 12, 18, 18, 22, 24, 24, 28,
      34, 36, 36, 38, 42, 44, 48, 50, 52, 54][progress] ?? CHAPTER_UNLOCKED;
    // The live values between saved steps (Stranglewood.DesertTreasureII.js): 14, 20, 30/32, 46/48.
    return Math.max(value, stranglewood?.stepValue(player) || 0);
  }
  function ghorrockProgress(player) {
    // rsprox 1703: 64 at the kill, 66 once the Assassin in the west room has spoken.
    if (player.getAttribute(SUCELLUS_DEFEATED)) return player.getAttribute(SUCELLUS_WEST_ASSASSIN_TALKED) ? 66 : CHAPTERS.sucellus.killed;
    // rsprox 1703 (172156-175689): 4 once Malleta agrees, 6 through the door, 8 in the cell, 10 at the
    // wall, 12 with the letter read (the knife keeps it), 14 with the knife passed, 16 with the
    // chisel, 18 with the lockpick, 20 out of the cell and 22 with the Assassin's lockpick.
    const cell = Number(player.getAttribute(SUCELLUS_CELL_PROGRESS)) || 0;
    return Number(player.getAttribute(SUCELLUS_PRISON_PROGRESS)) || (player.getAttribute(SUCELLUS_ASSASSIN_GONE) ? 22
      : player.getAttribute(SUCELLUS_CELL_ESCAPED) ? 20
        : player.getAttribute(SUCELLUS_CELL_ENTERED)
          ? (cell === 4 && player.getAttribute(SUCELLUS_KNIFE_PASSED) ? 14 : [8, 10, 10, 12, 12, 16, 18, 20][cell])
          : player.getAttribute(SUCELLUS_PRISON_ENTERED) ? 6
            : player.getAttribute(SUCELLUS_CAPTAIN_ACCEPTED) ? 4 : CHAPTER_UNLOCKED);
  }
  const CHAPTER_PROGRESS = {
    vardorvis: stranglewoodProgress,
    leviathan: (player) => Math.max(scarProgress(player), Number(player.getAttribute(SCAR_VARBIT_SENT)) || 0),
    sucellus: ghorrockProgress,
    whisperer: (player) => lassarProgress(player.getAttribute(LASSAR) ?? {}),
  };
  /** "desert-treasure-ii:boss-defeated" { player, boss: chapter key }: whether the quest's fight is won. */
  function answerBossDefeated(request) {
    const chapter = CHAPTERS[request?.boss];
    if (!request?.player || !chapter) return;
    if (chapterValue(request.player, request.boss) >= chapter.killed) request.defeated = true;
  }

  // A chapter's varbit value. Before the chapters open it is 0; a placed medallion, the finale
  // and completion read the chapter's done value (post-quest logins: 56/48/70/50, rsprox 3285).
  function chapterValue(player, key) {
    const s = stage(player);
    const chapter = CHAPTERS[key];
    if (s < S.CHAPTERS) return 0;
    if (s >= S.FINALE || chapterPlaced(player, key)) return chapter.done;
    let value = Math.max(CHAPTER_UNLOCKED, CHAPTER_PROGRESS[key](player) || 0);
    if (chapterBossStarted(player, key)) value = Math.max(value, chapter.boss);
    if (chapterFound(player, key)) value = Math.max(value, chapter.found);
    return Math.min(value, chapter.found);
  }
  const placedMask = (p) => Number(p?.getAttribute(STATUES_PLACED)) || 0;
  const placedCount = (p) => CHAPTER_KEYS.filter(key => chapterPlaced(p, key)).length;
  const chapterPlaced = (p, key) => (placedMask(p) & (1 << CHAPTERS[key].statue)) !== 0;
  const chapterFound = (p, key) => ((Number(p?.getAttribute(MEDALLIONS_FOUND)) || 0) & (1 << CHAPTERS[key].statue)) !== 0
    || chapterPlaced(p, key) || (stage(p) >= S.CHAPTERS && CHAPTER_PROGRESS[key](p) >= CHAPTERS[key].found);
  const chapterBossStarted = (p, key) => ((Number(p?.getAttribute(BOSSES_STARTED)) || 0) & (1 << CHAPTERS[key].statue)) !== 0;
  const chapterMedallion = (key) => STATUE_ITEMS[CHAPTERS[key].statue];
  const chapterOfStatue = (index) => CHAPTER_KEYS.find(key => CHAPTERS[key].statue === index);
  /** True while the player can work on this chapter: the chapters are open and its medallion isn't placed. */
  function inChapter(p, key) {
    return !!p && stage(p) === S.CHAPTERS && !chapterPlaced(p, key);
  }
  /**
   * True once the Stranglewood is behind the player: its two rowboats still run, as silent fades (Wiki, Rowboat (Great
   * Kourend): there from the start of the quest on; the way in after it: rsprox 3285 t18197-18205, 3344 t103-118).
   */
  const stranglewoodDone = (p) => !!p && chapterValue(p, "vardorvis") === CHAPTERS.vardorvis.done;
  /** The chapter left once three medallions are placed; its medallion is the "last medallion". */
  function lastChapter(p) {
    return stage(p) === S.CHAPTERS && placedCount(p) === 3 ? CHAPTER_KEYS.find(key => !chapterPlaced(p, key)) : null;
  }
  const lastMedallion = (p) => { const key = lastChapter(p); return key ? chapterMedallion(key) : null; };
  /** The Wiki's "Recidivism": the last medallion found, before the finale. */
  function inLastMedallionTrial(p) {
    const key = p && lastChapter(p);
    return !!key && chapterFound(p, key);
  }
  function markMedallionFound(p, key) {
    p.setAttribute(MEDALLIONS_FOUND, (Number(p.getAttribute(MEDALLIONS_FOUND)) || 0) | (1 << CHAPTERS[key].statue));
    syncNativeProgress(p);
  }
  function markBossStarted(p, key) {
    if (!CHAPTERS[key]) return;
    p.setAttribute(BOSSES_STARTED, (Number(p.getAttribute(BOSSES_STARTED)) || 0) | (1 << CHAPTERS[key].statue));
  }
  function medallionSlots(p) {
    const order = Number(p.getAttribute(MEDALLION_ORDER)) || 0;
    const slots = MEDALLION_SLOT_VARBITS.map((_, index) => (order >> (3 * index)) & 7);
    const filled = slots.filter(Boolean).length;
    if (filled === 3 && !slots[3]) {
      const rest = CHAPTER_KEYS.find(key => !slots.includes(CHAPTERS[key].code));
      if (rest) slots[3] = CHAPTERS[rest].code;
    }
    return slots;
  }
  function recordMedallionPlaced(p, key) {
    const order = Number(p.getAttribute(MEDALLION_ORDER)) || 0;
    const slots = MEDALLION_SLOT_VARBITS.map((_, index) => (order >> (3 * index)) & 7);
    if (slots.includes(CHAPTERS[key].code)) return;
    const index = slots.indexOf(0);
    if (index >= 0) p.setAttribute(MEDALLION_ORDER, order | (CHAPTERS[key].code << (3 * index)));
  }
  function openChapters(p) {
    setStage(p, S.CHAPTERS);
    p.setAttribute(VARDORVIS_PROGRESS, 0);
    syncNativeProgress(p);
  }
  // Saves at the old stages 8-10. A stage only advanced when a medallion was placed (Sucellus'
  // could be left for the Whisperer stage), so STATUES_PLACED already says which chapters are
  // done; the fixed order gives their slots, and each placed medallion had its pursuer meeting.
  function migrateChapterStage(p) {
    if (LEGACY_CHAPTER_STAGES[quest.getStage(p)] === undefined) return;
    CHAPTER_KEYS.filter(key => chapterPlaced(p, key)).forEach(key => recordMedallionPlaced(p, key));
    p.setAttribute(PURSUER_EVENTS, Math.max(Number(p.getAttribute(PURSUER_EVENTS)) || 0, placedCount(p)));
    quest.setStage(p, S.CHAPTERS);
  }
  const nativeProgressSent = new WeakMap();
  function syncNativeProgress(player) {
    const value = nativeProgress(stage(player), player);
    // dt2_hideout_entry: 1 from the cell (88) until Smith takes the medallion (100), rsprox 1703.
    const figurePortal = inLastMedallionTrial(player) && [FINAL_CELL_ACTIVE, FINAL_FIGURE_STARTED, FINAL_FIGURE_DEFEATED]
      .some(key => player.getAttribute(key) === true) ? 1 : 0;
    const chapters = CHAPTER_KEYS.map(key => chapterValue(player, key));
    const slots = stage(player) >= S.CHAPTERS ? medallionSlots(player) : [0, 0, 0, 0];
    const catalytic = stage(player) < S.CHAPTERS ? 0
      : stage(player) >= S.FINALE || player.getAttribute(SCAR_GUARDIAN_RETURNED)
        || (player.getAttribute(SCAR_GUARDIAN_ACCEPTED) && scarProgress(player) >= 38) ? 2 : 1;
    const statues = Number(player.getAttribute("desert-treasure-ii:statues")) || 0;
    const totems = Number(player.getAttribute(TOTEM_MASK)) || 0;
    const asked = Number(player.getAttribute(SEARCHED_NAMES)) || 0;
    const found = Number(player.getAttribute(GOLEM_FOUND)) || 0;
    const ingredients = [STRANGLEWOOD_HERB_TAKEN, STRANGLEWOOD_BERRIES_TAKEN].map(key => player.getAttribute(key) === true);
    const state = `${value}:${chapters}:${slots}:${catalytic}:${ingredients}:${player.getAttribute(REWARD_LAMP_USED) === true}:${figurePortal}:${statues}:${totems}:${asked}:${found}`;
    if (nativeProgressSent.get(player) === state) return;
    nativeProgressSent.set(player, state);
    const sender = player.getPacketSender();
    sender.sendVarbit(VAULT_PLAQUE_VARBIT, statues & 16 ? 1 : 0);
    STATUE_VARBITS.forEach((varbit, index) => sender.sendVarbit(varbit, statues & (1 << index) ? 1 : 0));
    sender.sendVarbit(TOTEM_MASK_VARBIT, totems);
    TOTEMS.forEach((totem) => sender.sendVarbit(TOTEM_VARBITS[totem.kind], totems & totem.mask ? 1 : 0));
    for (const record of Object.values(GOLEM_RECORDS)) {
      if (record.varbit) sender.sendVarbit(record.varbit, asked & record.bit ? 2 : found & record.bit ? 1 : 0);
    }
    CHAPTER_KEYS.forEach((key, index) => sender.sendVarbit(CHAPTERS[key].varbit, chapters[index]));
    sender.sendVarbit(STRANGLEWOOD_INGREDIENT_VARBITS[0], ingredients[0] ? 2 : 0);
    sender.sendVarbit(STRANGLEWOOD_INGREDIENT_VARBITS[1], ingredients[1] ? 1 : 0);
    MEDALLION_SLOT_VARBITS.forEach((varbit, index) => sender.sendVarbit(varbit, slots[index]));
    sender.sendVarbit(CATALYTIC_GUARDIAN_VARBIT, catalytic);
    // dt2_ring_reward_given is 1 from completion on (rsprox 1703); DesertTreasureScoreboards
    // owns dt2_scoreboards.
    sender.sendVarbit(RING_REWARD_VARBIT, stage(player) >= S.COMPLETE ? 1 : 0);
    sender.sendVarbit(REWARD_LAMP_VARBIT, player.getAttribute(REWARD_LAMP_USED) ? 1 : 0);
    sender.sendVarbit(14862, value);
    // Cache loc 49497 transforms to the clickable return portal 48770 while
    // the Figure trial is active. QH records varbit 15159 returning 1→0 when
    // the last medallion's trial finishes.
    sender.sendVarbit(15159, figurePortal);
  }
  const IDS = [I.VARDORVIS_MEDALLION, I.PERSERIYAS_MEDALLION, I.SUCELLUS_MEDALLION, I.WHISPERERS_MEDALLION];
  const STATUE_ITEMS = [I.VARDORVIS_MEDALLION, I.WHISPERERS_MEDALLION, I.SUCELLUS_MEDALLION, I.PERSERIYAS_MEDALLION];
  const STATUES_PLACED = "desert-treasure-ii:medallions-placed";
  const FINAL_AFTERMATH_PROGRESS = "desert-treasure-ii:final-aftermath-progress";
  const REWARD_LAMP_USED = "desert-treasure-ii:reward-lamp-used";
  const MEDALLION_PLACED_SOUND = 7485;
  const MEDALLIONS_FOUND = "desert-treasure-ii:medallions-found"; // bit = STATUES index
  const BOSSES_STARTED = "desert-treasure-ii:bosses-started"; // bit = STATUES index
  const MEDALLION_ORDER = "desert-treasure-ii:medallion-order"; // chapter codes, 3 bits per slot (varp 3954's layout)
  const PURSUER_EVENTS = "desert-treasure-ii:pursuer-events"; // Mysterious Figure meetings, one per medallion before the last
  function preventBankingMedallions(event) {
    if (!IDS.includes(event.item?.getId?.())) return;
    event.allow = false;
    event.player.sendMessage("The medallion cannot be placed in the bank.");
  }
  // Cache morphs in the Ancient Vault have no operation text, but the server
  // still dispatches their underlying object ids. The plaque is a separate
  // interaction and must also be read before the names are known.
  const STATUES = new Map([[49499, 0], [49501, 1], [49503, 2], [49505, 3]]);
  // Statue plaques and their varbits, in STATUES index order (rsprox 1703): Vardorvis 15106,
  // Whisperer 15109, Sucellus 15108, Perseriya 15107; the vault plaque is 15105 (bit 16).
  const STATUE_TITLES = ["Carnifex Maximus Vardorvis", "The Whisperer", "Duke Sucellus of the Sixth Legion", "Praefectus Classis Perseriya"];
  const STATUE_VARBITS = [15106, 15109, 15108, 15107];
  const VAULT_PLAQUE_VARBIT = 15105;
  const WOOD_PLAQUE_GROUP = 749;
  const VAULT_PLAQUE_LINES = ["", "", "", "Let it be known that we, the ever faithful servants of the Empty Lord,",
    "have bound this vault in his name. Here, his mighty treasures will be",
    "forever safe from the soulless betrayers, and all others who would",
    "dare oppose the might of the Empire.", "", "", "", ""];
  // War-room totems (rsprox 1703): 15116 is the mask, each totem also has its own flag.
  const TOTEM_VARBITS = { smoke: 15117, shadow: 15118, blood: 15119, ice: 15120 };
  const TOTEM_MASK_VARBIT = 15116;
  const TOTEM_FACE_TILE = [2773, 6442];
  // War-room capture facts (rsprox 1703).
  const UNCHARGED_CELL = 28402, CHARGED_CELL = 28403;
  const CELL_CRATE_SOUND = 2582, ALTAR_IMBUE_SOUND = 2710, CELLS_INSERTED_SOUND = 2739, GOLEM_POWERED_SOUND = 4996;
  const ALTAR_IMBUE_ANIM = 9361, ALTAR_IMBUE_GFX = 186;
  const CLIMB_ROPE_ANIM = 828;
  const PUZZLE_CELLS_COMPONENT = 35, PUZZLE_SQUARES_COMPONENT = 32, PUZZLE_BUTTON_COMPONENT = 4;
  const PUZZLE_START = [0, 1, 2, 3, 4, 5, 6, 7];
  const OP1 = 1 << 1, DRAG_DEPTH_2 = 2 << 17, DRAG_TARGET = 1 << 20; // IF_SETEVENTS
  const STONE_PLAQUE_GROUP = 748, STONE_PLAQUE_MODEL = 48280;
  const GOLEM_FOUND = "desert-treasure-ii:golem-found";
  // Golem records: stoneplaque lines ms1..ms11 (components 3..13) and the search varbit.
  const GOLEM_RECORDS = {
    vardorvis: { bit: 1, varbit: 15111, lines: ["Vardorvis", "", "Designation: Ally", "Race: Vampyre", "Rank: Carnifex Maximus",
      "Status: Unknown (See Notes)", "Last Known Location: Lassar (See Notes)", "", "Notes:",
      "Carnifex Maximus Vardorvis departed Lassar and travelled west in",
      "pursuit of a high value target: Yonrith Lovakengj. Status unknown."] },
    perseriya: { bit: 2, varbit: 15112, lines: ["Perseriya", "", "Designation: Ally", "Race: Siren", "Rank: Praefectus Classis",
      "Status: Presumed Deceased (See Notes)", "Last Known Location: Eastern Sea (See Notes)", "", "Notes:",
      "Praefectus Classis Perseriya's ship was lost to the Abyss at the", "Battle for the Eye. She is presumed deceased."] },
    sucellus: { bit: 4, varbit: 15113, lines: ["Sucellus", "", "Designation: Ally", "Race: Cthonian", "Rank: Legatus (Acting Legatus Maximus)",
      "Status: Alive", "Last Known Location: Ghorrock Prison", "", "Notes:",
      "Duke Sucellus has taken informal command of the remaining forces of", "the Holy Empire."] },
    whisperer: { bit: 8, varbit: 15114, lines: ["The Whisperer (True Name Classified)", "", "Designation: Ally", "Race: Siren", "Rank: Classified",
      "Status: Presumed Deceased (See Notes)", "Last Known Location: Lassar (See Notes)", "", "Notes:",
      "The Whisperer was stationed at Lassar when the fortress fell. No", "further contact received. Presumed deceased."] },
    frostenhorn: { lines: ["Frostenhorn", "", "Designation: Artefact", "Status: Unknown (See Notes)", "Last Known Location: Senntisten (See Notes)",
      "", "Notes:", "The Frostenhorn has been missing since the loss of the Pontifex",
      "Maximus. It was removed from Senntisten by unknown individuals.", "Status unknown.", ""] },
    // The Wiki transcript's record ("powering up the golem machine - Azzanadra"), laid out as the
    // captured ones are; no capture shows this plaque.
    azzanadra: { lines: ["Azzanadra", "", "Designation: Ally", "Race: Mahjarrat", "Rank: Pontifex Maximus",
      "Status: Alive (See Notes)", "Last Known Location: Jaldraocht (See Notes)", "", "Notes:",
      "Azzanadra is imprisoned in Jaldraocht as a result of an alliance", "between Saradominist and Zamorakian forces."] },
  };
  /** The "If the term is valid and accessible:" branch of the golem's transcript. */
  const GOLEM_RECORD_FOUND_STEP = "MkWzGk";
  const ALTAR_CHARGED_SOUND = 5346;
  const PREREQUISITES = ["desert_treasure_i", "secrets_of_the_north", "enakhras_lament", "temple_of_the_eye", "the_garden_of_death", "below_ice_mountain", "his_faithful_servants"];
  const CELLS_INSERTED = "desert-treasure-ii:cells-inserted";
  const PUZZLE_OPEN = "desert-treasure-ii:puzzle-open";
  const CELL_POSITIONS = "desert-treasure-ii:cell-positions";
  const GOLEM_SOLVED = "desert-treasure-ii:golem-solved";
  const GOLEM_INSPECTED = "desert-treasure-ii:golem-inspected";
  const ALTAR_INSPECTED = "desert-treasure-ii:altar-inspected";
  const TOTEMS_CHARGED = "desert-treasure-ii:totems-charged";
  const TOTEM_MASK = "desert-treasure-ii:totem-mask";
  const INSTANCE_EXIT = "desert-treasure-ii:instance-exit";
  // TemplatedInstanceArea allocates from chunk x 1024 (tile x 8192); nothing public is there.
  const TEMPLATED_INSTANCE_MIN_X = 8192;
  const BANIKAN_BRIEFED = "desert-treasure-ii:banikan-briefed";
  const SEARCHED_NAMES = "desert-treasure-ii:searched-names";
  const GOLEM_RECORD_OPEN = "desert-treasure-ii:golem-record-open";
  const GOLEM_PROMPT_STEP = "cI7y6E";
  const FROSTENHORN_RECORD_STEP = "-HvgV3";
  const SERUM_SPACE_CONDITION_STEP = "szffOl";
  const BANIKAN_LEFT = "desert-treasure-ii:banikan-left";
  const VARDORVIS_PROGRESS = "desert-treasure-ii:vardorvis-progress";
  const STRANGLEWOOD_HERB_TAKEN = "desert-treasure-ii:stranglewood-herb-taken";
  const STRANGLEWOOD_BERRIES_TAKEN = "desert-treasure-ii:stranglewood-berries-taken";
  const STRANGLEWOOD_CITY_ENTERED = "desert-treasure-ii:city-entered";
  const SUCELLUS_AREA = "desert-treasure-ii:sucellus-area";
  const WHISPERER_AREA = "desert-treasure-ii:whisperer-area";
  const SUCELLUS_VATS = "desert-treasure-ii:sucellus-vats";
  const SUCELLUS_POISONS = "desert-treasure-ii:sucellus-poisons";
  const SUCELLUS_ENCOUNTER_STARTED = "desert-treasure-ii:sucellus-encounter-started";
  const SUCELLUS_DEFEATED = "desert-treasure-ii:sucellus-defeated";
  const SUCELLUS_WEST_ROOM = "desert-treasure-ii:sucellus-west-room";
  const SUCELLUS_WEST_ASSASSIN_TALKED = "desert-treasure-ii:sucellus-west-assassin-talked";
  const SUCELLUS_CAPTAIN_ACCEPTED = "desert-treasure-ii:sucellus-captain-accepted";
  const SUCELLUS_PRISON_GEAR = "desert-treasure-ii:sucellus-prison-gear";
  const SUCELLUS_GEAR_RETURNED = "desert-treasure-ii:sucellus-prison-gear-returned"; // Prison.DesertTreasureII.js GEAR_RETURNED
  const SUCELLUS_PRISON_PROGRESS = "desert-treasure-ii:sucellus-prison-progress";
  const SUCELLUS_PRISON_CHECKPOINT = "desert-treasure-ii:sucellus-prison-checkpoint";
  // rsprox 1703 (174400-174591): out of the cell east of its door at 2921,6375, then the walk west.
  const SUCELLUS_ESCAPE_TILE = [49, 39, 2];
  const SUCELLUS_PRISON_ENTERED = "desert-treasure-ii:sucellus-prison-entered";
  const SUCELLUS_KNIFE_PASSED = "desert-treasure-ii:sucellus-knife-passed";
  const SUCELLUS_PURSUER_CHECKER = "desert-treasure-ii:sucellus-pursuer-checker";
  // dt2_pursuer_spawn_checker (15161): 3 through Ghorrock's door, +1 every 110 ticks to 10, 0 with
  // the medallion; dt2_ghorrock_gate_unlocked (15179) at the western gate (rsprox 1703).
  const PURSUER_CHECKER_VARBIT = 15161, SUCELLUS_WEST_GATE_VARBIT = 15179;
  const ghorrock = require("../dt2/Ghorrock.DesertTreasureII")(api);
  // The opening's and the Stranglewood's live scenes, created after registration (end of this file).
  let opening = null, stranglewood = null, infection = null, hideout = null;
  const DUKE = require("../../bosses/data/duke-sucellus.json");
  const { sendBossKillCount } = require("../../interface/BossKillCount.plugin");
  // Ids the generated identifiers do not name (rsprox 1703): the Assassin in the west room.
  const ASSASSIN_WEST_ROOM = 12414;
  const SUCELLUS_ARENA_ARRIVAL = [167, 97, 0]; // 3039,6433
  const SUCELLUS_ASYLUM = [136, 64]; // 3008,6400: north and east of it is the asylum; the cell lies south of that (3040,6368)
  const SUCELLUS_PRISON_ARRIVAL = [40, 5, 2]; // 2912,6341: 1703 lands here and walks north
  const SUCELLUS_CELL_LANDING = [168, 32, 0]; // 3040,6368
  const PRISONERS_LETTER_TEXT = "Caeso,<br><br>Something isn't right. The war is over and the gods are gone. We should be leaving this place, but instead we remain. Apparently, the Duke requires us to make preparations before we return to the surface, but there is something we are not being told. The Duke hasn't left the asylum in days, and every day, more people are taken down there... never to return. I feel something terrible is fast approaching. We must leave before it does.<br><br>They'll have my head if I am discovered helping prisoners, so we must be discreet. I have made arrangements for you to be moved into the cell next to Sarina's. You'll need to work together to get out. Once you have, head to the chapel in the refugee camp. You'll find what you need there. Good luck.<br><br>P.S. Your new cell should have a latrine bucket. I trust you'll know what to do with it.";
  const SUCELLUS_PRISON_COMPLETE = "desert-treasure-ii:sucellus-prison-complete";
  const SUCELLUS_CELL_PROGRESS = "desert-treasure-ii:sucellus-cell-progress";
  const SUCELLUS_CELL_ENTERED = "desert-treasure-ii:sucellus-cell-entered";
  const SUCELLUS_CELL_ESCAPED = "desert-treasure-ii:sucellus-cell-escaped";
  const SUCELLUS_ASSASSIN_GONE = "desert-treasure-ii:sucellus-assassin-gone";
  const SUCELLUS_BOSS_GATE = 49138;
  const SUCELLUS_LEAVE_GATE = 49139;
  const SUCELLUS_MEDALLION_GATE = 49140;
  const SUCELLUS_MEDALLION_CHEST = 49116;
  const PUZZLE_GROUP = 838;
  const CELL_VARBITS = [15165, 15166, 15167, 15168, 15169, 15170, 15171, 15172];
  // RuneLite QuestHelper reads these in reverse varbit order from the solution.
  const CELL_SOLUTION = [16, 10, 27, 33, 52, 5, 62, 47];
  const ATTR = "desert-treasure-ii:boss";
  const ATTR_WAR_ROOM = "desert-treasure-ii:war-room";
  const ATTR_STRANGLEWOOD_HIDEOUT = "desert-treasure-ii:stranglewood-hideout";
  const ATTR_STRANGLEWOOD_TEMPLE = "desert-treasure-ii:stranglewood-temple";
  const SERUM_DISCUSSED = "desert-treasure-ii:kasonde-serum-discussed";
  const ATTR_VARDORVIS_AREA = "desert-treasure-ii:vardorvis-area";
  const ATTR_SCAR_AREA = "desert-treasure-ii:scar-area";
  const ATTR_SCAR_MAZE_ONE = "desert-treasure-ii:scar-maze-one";
  const ATTR_SCAR_MAZE_TWO = "desert-treasure-ii:scar-maze-two";
  const ATTR_SCAR_MAZE_THREE = "desert-treasure-ii:scar-maze-three";
  const ATTR_LEVIATHAN_AREA = "desert-treasure-ii:leviathan-area";
  const ATTR_VAULT_AREA = "desert-treasure-ii:ancient-vault";
  const ATTR_VAULT_SMITH = "desert-treasure-ii:vault-smith";
  const ATTR_SMITH_INTRO = "desert-treasure-ii:smith-intro";
  const ATTR_FIRST_MEDALLION_MEETING = "desert-treasure-ii:first-medallion-meeting";
  const FINAL_CELL_ACTIVE = "desert-treasure-ii:final-cell-active";
  const FINAL_CELL_SOLUTION = "desert-treasure-ii:final-cell-solution";
  const FINAL_CELL_GUESS = "desert-treasure-ii:final-cell-guess";
  const FINAL_CELL_ATTEMPTS = "desert-treasure-ii:final-cell-attempts";
  const FINAL_CELL_GEAR = "desert-treasure-ii:final-cell-gear";
  const FINAL_CELL_OPEN = "desert-treasure-ii:final-cell-open";
  const FINAL_CELL_CHEST = "desert-treasure-ii:final-cell-chest";
  const FINAL_CELL_GATE_OPENED = "desert-treasure-ii:final-cell-gate-opened"; // dt2 90 (rsprox 1703)
  const FINAL_FIGURE_STARTED = "desert-treasure-ii:final-figure-started";
  const FINAL_FIGURE_DEFEATED = "desert-treasure-ii:final-figure-defeated";
  const FINAL_ROOM = "desert-treasure-ii:final-room";
  const FINAL_WIGHT_INDEX = "desert-treasure-ii:final-wight-index";
  const FINAL_WIGHTS_STARTED = "desert-treasure-ii:final-wights-started";
  const FINAL_WIGHTS_COMPLETE = "desert-treasure-ii:final-wights-complete";
  const LASSAR = "desert-treasure-ii:lassar";
  const LASSAR_STRANGE_POOLS = new Set([O.STRANGE_POOL_2, O.STRANGE_POOL_3, O.STRANGE_POOL_4, O.STRANGE_POOL_5]);
  // Cache 48200 is inert at these six anchors. There is no per-player map morph
  // for the material-side puddle, so the undercity exposes cache-backed 48199
  // globally; the handler gives players outside this chapter a clear refusal.
  const LASSAR_PUDDLE_TILES = [[2342, 6365], [2362, 6404], [2409, 6418], [2598, 6365], [2618, 6404], [2665, 6418]];
  const LASSAR_KETLA_WORKBENCH = 48247; // Cache transform of the placed null loc 49486.
  let lassarPuddlesInstalled = false;
  const LASSAR_TELEPORTER_VARBITS = [15088, 15089, 15091, 15092, 15093, 15090, 15094];
  const whispererRemains = new WeakMap();
  const LASSAR_SCHEMATIC_VARBITS = [
    ["blockerDesigned", 15082], ["idolSchematic", 15083], ["animaSchematic", 15084],
    ["torchSchematic", 15085], ["superiorTorchSchematic", 15086], ["perfectTorchSchematic", 15087],
  ];
  // These three cache locs have no stable cache names, so use the IDs verified
  // by dump:loc: desk 49490, inbound boat 49491, outbound Travel loc 48720.
  const KASONDE_DESK_LOC = 49490;
  const STRANGLEWOOD_BOAT_IN_LOC = 49491;
  const STRANGLEWOOD_BOAT_OUT_LOC = O.ROWBOAT_17;
  const KASONDE_NOTE = I.POTION_NOTE;
  const KASONDE_POTION = I.STRANGE_POTION_3;
  const NOTE_GROUP = 291;
  const KASONDE_NOTE_LINES = ["The latest test seems to be successful, but 'seems' is the",
    "key word here. Samples from the Stranglewood are", "unsurprisingly in short supply, so proving my theory is",
    "difficult. Still, if all goes well, while it won't fully protect", "from infection, this potion should provide some defence",
    "against the Strangler parasite.", "", "With the potion sorted, the only thing left now is the",
    "boat. There's a small bay south of Quidamortem that", "should be a suitable place to row out from. I'll arrange",
    "for the boat to be sent there.", ""];
  const DRINK_ANIM = 829, DRINK_SOUND = 2401;
  const MIX_SERUM_ANIM = 363, MIX_SERUM_SOUND = 2608;
  const VARDORVIS_ENTRY = 49495;
  const KASONDE_MEDALLION_CHEST = 49496;
  const STRANGLEWOOD_BARRICADE_LOC = 49492;
  const KASONDE_THROW_ANIMATION = 385;
  const KASONDE_EXPLOSION_ANIMATION = 10384;
  const KASONDE_POISON_PROJECTILE = 2296;
  const KASONDE_EXPLOSIVE_PROJECTILE = 2526;
  const KASONDE_ACID_POOL = 48747;
  const KASONDE_EXPLOSIVE_POOL = 48749;
  // Every recorded ranged shot of 12328 plays human_bow with mithril_arrow_launch at height 102
  // (rsprox_transcripts/226/01703.txt:370901, 10 shots).
  const ASSASSIN_RANGED_ATTACK_ANIMATION = "human_bow";
  const ASSASSIN_RANGED_LAUNCH_GRAPHIC = "mithril_arrow_launch";
  const ASSASSIN_RANGED_LAUNCH_HEIGHT = 102;
  class FinalAssassinCombat extends api.core.RangedCombatMethod {
    attackDistance(npc) {
      return npc.__dt2FinalWightNextRanged === true || npc.__dt2FinalWightRangedInFlight === true
        ? super.attackDistance(npc) : 1;
    }
    start(npc, target) {
      const ranged = npc.__dt2FinalWightNextRanged === true;
      npc.__dt2FinalWightNextRanged = false;
      npc.__dt2FinalWightRangedInFlight = ranged;
      if (!ranged) return new api.core.MeleeCombatMethod().start(npc, target);
      // The core NPC shot with its recorded mithril arrow and flight (npc-combat-defs.json, rsprox_transcripts/226/01703.txt).
      super.start(npc, target);
      npc.performAnimation(new api.core.Animation(api.core.CacheDefinitions.getSeqId(ASSASSIN_RANGED_ATTACK_ANIMATION)));
      npc.performGraphic(api.core.Graphic.atHeight(api.core.CacheDefinitions.getSpotanimId(ASSASSIN_RANGED_LAUNCH_GRAPHIC),
        ASSASSIN_RANGED_LAUNCH_HEIGHT));
    }
    hits(npc, target) {
      if (npc.__dt2FinalWightRangedInFlight) {
        npc.__dt2FinalWightRangedInFlight = false;
        return super.hits(npc, target);
      }
      return [new api.core.PendingHit(npc, target, new api.core.MeleeCombatMethod())];
    }
  }
  class KasondeCombat extends api.core.RangedCombatMethod {
    attackSpeed() { return 3; }
    attackDistance() { return 8; }
    start(npc, target) {
      const melee = npc.getLocation().getDistance(target.getLocation()) <= 1;
      npc.performAnimation(new api.core.Animation(melee ? 422 : KASONDE_THROW_ANIMATION));
      if (!melee) api.core.Projectile.createProjectile(npc, target, KASONDE_POISON_PROJECTILE, 40, 57, 43, 31).sendProjectile();
    }
    hits(npc, target) {
      return npc.getLocation().getDistance(target.getLocation()) <= 1
        ? [new api.core.PendingHit(npc, target, new api.core.MeleeCombatMethod(), 1)] : super.hits(npc, target);
    }
  }
  class KetlaShadowCloneCombat extends api.core.RangedCombatMethod {
    hits(npc, target) {
      const hits = super.hits(npc, target);
      if (!target?.isPlayer?.() || !api.core.PrayerHandler.isActivated(target, api.core.PrayerHandler.PROTECT_FROM_MISSILES)) return hits;
      // Wiki: clone attacks still hit up to 7 through Protect from Missiles (from 18 normally).
      for (const hit of hits) {
        for (const damage of hit.getHits()) damage.multiplyDamage(0.4);
        hit.updateTotalDamage();
      }
      return hits;
    }
  }
  function recordKetlaAutoAttack(npc, target) {
    const player = npc?.getOwner?.();
    const area = npc?.getArea?.();
    if (npc?.__dt2FinalWight !== 1 || target !== player || !player
      || spawned.get(player)?.finalWight !== npc || !(area instanceof FinalVaultArea)
      || player.getAttribute(FINAL_ROOM) !== area || stage(player) !== S.FINALE
      || player.getAttribute(FINAL_WIGHTS_STARTED) !== true) return;

    if (npc.__dt2KetlaBatch) {
      npc.__dt2KetlaBatch.postCloneAutos = (npc.__dt2KetlaBatch.postCloneAutos ?? 0) + 1;
      if (npc.__dt2KetlaBatch.postCloneAutos === 2) beginKetlaChargedShot(player, npc, 5);
      return;
    }

    npc.__dt2KetlaAutosBeforeClones = (npc.__dt2KetlaAutosBeforeClones ?? 0) + 1;
    if (npc.__dt2KetlaAutosBeforeClones >= 2) {
      npc.__dt2KetlaAutosBeforeClones = 0;
      spawnKetlaClones(player, npc, area);
    }
  }
  function beginKetlaChargedShot(player, boss, due) {
    boss.__dt2KetlaCharge = { due };
    boss.performGraphic?.(new api.core.Graphic(2531)); // DT2_WIGHT_SKULL_SPOTANIM
    player.sendMessage("<col=e00a19>The wight prepares to fire a powerful bolt..."); // rsprox 1703 t17685
  }
  class KetlaCombat extends api.core.RangedCombatMethod {
    start(npc, target) {
      if (npc.__dt2KetlaCharge) {
        npc.__dt2KetlaSuppressAutoHit = true;
        return;
      }
      super.start(npc, target);
      recordKetlaAutoAttack(npc, target);
    }
    hits(npc, target) {
      if (npc.__dt2KetlaSuppressAutoHit) {
        npc.__dt2KetlaSuppressAutoHit = false;
        return [];
      }
      return super.hits(npc, target);
    }
  }
  function kasondePoolDamage(p, orange, direct) {
    const damage = orange ? 10 + Math.floor(Math.random() * 11) : direct ? 35 + Math.floor(Math.random() * 6) : 6;
    // Block on Dinh's bulwark cuts what he throws, not the pool of venom it leaves.
    p.getCombat().getHitQueue().addPendingDamage([new api.core.HitDamage(damage, api.core.HitMask.RED).markAttack().markMonsterHit(direct || orange)]);
    if (orange) {
      // rsprox 1703 [4002]/[4008]: prayers drop, then a filterable red message.
      const active = p.getPrayerActive?.();
      const wasOn = [16, 17, 18].some((prayer) => (active ? active[prayer] : true));
      for (const prayer of [16, 17, 18]) api.core.PrayerHandler.deactivatePrayer(p, prayer);
      if (wasOn) p.getPacketSender().sendTypedMessage(api.core.ChatType.SPAM, "<col=e00a19>Your protection prayers have been disabled!</col>");
    } else api.core.CombatFactory.poisonEntity(p, 6, 2);
  }
  function processKasonde(area, p) {
    const boss = spawned.get(p)?.kasondeBoss;
    if (Number(p.getAttribute(VARDORVIS_PROGRESS)) !== 19 || !boss?.isRegistered?.() || boss.getHitpoints() <= 0) return;
    const tick = api.core.World.getProcessCycle();
    if (area.lastKasondeCycle === tick) return;
    area.lastKasondeCycle = tick;
    if (!area.kasondeFight) {
      area.kasondeFight = { nextSpecial: tick + 18, nextHeal: tick + 15, special: 0, throws: [], pools: [], nextPoolHit: tick, shownHp: boss.getHitpoints() };
      // rsprox 1703 [4003]: the boss HUD with Kasonde (12262), 240/240.
      api.emitCustomEvent("boss-hud:show", { player: p, npcId: N.KASONDE_7, current: boss.getHitpoints(), maximum: boss.getMaxHitpoints() });
    }
    const fight = area.kasondeFight;
    // shortcut: special intervals and heal amounts are inferred, calibrate against a live OSRS fight capture.
    if (tick >= fight.nextHeal) {
      boss.setHitpoints(Math.min(boss.getMaxHitpoints(), boss.getHitpoints() + (boss.getHitpoints() <= 80 ? 16 : 8)));
      fight.nextHeal = tick + 15;
    }
    if (boss.getHitpoints() !== fight.shownHp) {
      fight.shownHp = boss.getHitpoints();
      api.emitCustomEvent("boss-hud:update", { player: p, current: fight.shownHp });
    }
    for (const thrown of [...fight.throws]) {
      if (tick < thrown.lands) continue;
      fight.throws.splice(fight.throws.indexOf(thrown), 1);
      if (p.getLocation().equals(thrown.tile)) kasondePoolDamage(p, thrown.orange, true);
      const previous = fight.pools.find(pool => pool.tile.equals(thrown.tile));
      if (previous) { p.getPacketSender().sendObjectRemoval(previous.object); api.core.ObjectManager.deregister(previous.object, false); fight.pools.splice(fight.pools.indexOf(previous), 1); }
      const object = new api.core.GameObject(thrown.orange ? KASONDE_EXPLOSIVE_POOL : KASONDE_ACID_POOL, thrown.tile, 10, 0, area);
      p.getPacketSender().sendObject(object);
      fight.pools.push({ ...thrown, object });
    }
    if (tick >= fight.nextPoolHit) {
      const pool = fight.pools.find(pool => pool.tile.equals(p.getLocation()));
      if (pool) kasondePoolDamage(p, pool.orange, false);
      fight.nextPoolHit = tick + 5;
    }
    if (fight.explosion && tick >= fight.explosion) {
      const rangedLine = { type: () => api.core.CombatType.RANGED, attackDistance: () => 64 };
      if (p.getLocation().equals(boss.getLocation()) || api.core.CombatRange.canReach(boss, rangedLine, p)) {
        p.getCombat().getHitQueue().addPendingDamage([new api.core.HitDamage(35 + Math.floor(Math.random() * 6), api.core.HitMask.RED).markAttack()]);
      }
      fight.explosion = null;
      boss.setScriptedMovement(false);
      boss.getCombat().attack(p);
    }
    if (tick < fight.nextSpecial) return;
    const special = fight.special++ % 4;
    fight.nextSpecial = tick + 18;
    if (special === 3) {
      boss.performAnimation(new api.core.Animation(KASONDE_EXPLOSION_ANIMATION));
      boss.setScriptedMovement(true);
      fight.explosion = tick + 5;
      return;
    }
    boss.performAnimation(new api.core.Animation(KASONDE_THROW_ANIMATION));
    if (special === 2) {
      const localY = p.getLocation().getY() - area.getBaseY();
      boss.moveTo(area.tile(7, localY < 16 ? 24 : 4, 0));
    }
    const targets = special === 2 ? [[0,0],[-1,0],[1,0],[0,-1],[0,1],[-1,-1],[1,1],[1,-1]] : [[0,0]];
    targets.forEach(([dx,dy], index) => {
      const tile = p.getLocation().clone().addX(dx).addY(dy);
      const orange = special === 2 ? index % 2 === 1 : special === 1;
      new api.core.Projectile(boss.getLocation(), tile, null, orange ? KASONDE_EXPLOSIVE_PROJECTILE : KASONDE_POISON_PROJECTILE, 40, 80, 43, 31, area).sendProjectile();
      fight.throws.push({ tile, orange, lands: tick + 3 });
    });
  }

  const SCAR_DEMONS_DEFEATED = "desert-treasure-ii:scar-demons-defeated";
  const SCAR_BOAT_TRIED = "desert-treasure-ii:scar-boat-tried";
  const SCAR_BOAT_ROOM = "desert-treasure-ii:scar-boat-room-entered";
  const SCAR_TINDERBOX_FOUND = "desert-treasure-ii:scar-tinderbox-found";
  const SCAR_SLIMY_KEY_FOUND = "desert-treasure-ii:scar-slimy-key-found";
  const SCAR_GUNPOWDER_FOUND = "desert-treasure-ii:scar-gunpowder-found";
  const SCAR_OLD_TABLET_READ = "desert-treasure-ii:scar-old-tablet-read";
  const SCAR_BOAT_CHEST_OPEN = "desert-treasure-ii:scar-boat-chest-open";
  const SCAR_BOAT_BURNED = "desert-treasure-ii:scar-boat-burned";
  const SCAR_PERSTEN_ROOM2_TALKED = "desert-treasure-ii:scar-persten-room2-talked";
  const SCAR_BOAT2_BURNED = "desert-treasure-ii:scar-boat2-burned";
  const SCAR_NERVE_ROOM_TWO_ACTIVE = "desert-treasure-ii:scar-nerve-room-two-active";
  const SCAR_NERVE_ROOM_TWO_BROKEN = "desert-treasure-ii:scar-nerve-room-two-broken";
  const SCAR_NERVE_ROOM_TWO_REPAIRED = "desert-treasure-ii:scar-nerve-room-two-repaired";
  const SCAR_NERVE_ROOM_TWO_COMPLETE = "desert-treasure-ii:scar-nerve-room-two-complete";
  const SCAR_NERVE_ROOM_TWO_AIR = "desert-treasure-ii:scar-nerve-room-two-air";
  const SCAR_MAZE_THREE_ACTIVE = "desert-treasure-ii:scar-maze-three-active";
  const SCAR_MAZE_THREE_AIR = "desert-treasure-ii:scar-maze-three-air";
  const SCAR_MEMORY_ORDER = "desert-treasure-ii:scar-memory-order";
  const SCAR_MEMORY_STEP = "desert-treasure-ii:scar-memory-step";
  const SCAR_MEMORY_UNDERWATER = "desert-treasure-ii:scar-memory-underwater";
  const SCAR_MEMORY_COMPLETE = "desert-treasure-ii:scar-memory-complete";
  const SCAR_TREE_STARTED = "desert-treasure-ii:scar-tree-started";
  const SCAR_TREE_COMPLETE = "desert-treasure-ii:scar-tree-complete";
  const SCAR_LEECH_GROWTHS_REPAIRED = "desert-treasure-ii:scar-leech-growths";
  const SCAR_BLOOD_RED_COUNT = "desert-treasure-ii:scar-blood-red-count";
  const SCAR_BLOOD_WHITE_COUNT = "desert-treasure-ii:scar-blood-white-count";
  const SCAR_BLOOD_RED_REPAIRED = "desert-treasure-ii:scar-blood-red-repaired";
  const SCAR_BLOOD_WHITE_REPAIRED = "desert-treasure-ii:scar-blood-white-repaired";
  const SCAR_LEECH_COMPLETE = "desert-treasure-ii:scar-leech-complete";
  const SCAR_BOAT3_BURNED = "desert-treasure-ii:scar-boat3-burned";
  const SCAR_BOAT3_ROOM = "desert-treasure-ii:scar-boat-room-three";
  const SCAR_PERSTEN_ROOM3_TALKED = "desert-treasure-ii:scar-persten-room3-talked";
  const SCAR_LEVIATHAN_READY = "desert-treasure-ii:scar-leviathan-ready";
  const SCAR_LEVIATHAN_KILLED = "desert-treasure-ii:scar-leviathan-killed";
  const SCAR_PERSTEN_AT_SHIP = "desert-treasure-ii:persten-at-ship";
  const SCAR_SHIP_REACHED = "desert-treasure-ii:scar-ship-reached";
  const SCAR_PERSTEN_LEFT_SHIP = "desert-treasure-ii:persten-left-ship";
  const SCAR_LEVIATHAN_DEBRIS_SEARCHED = "desert-treasure-ii:leviathan-debris-searched";
  const SCAR_AXON_TERMINALS = "desert-treasure-ii:scar-axon-terminals";
  const SCAR_AXON_ROOM_COMPLETE = "desert-treasure-ii:scar-axon-room-complete";
  const SCAR_SUMMON_ROOM_STARTED = "desert-treasure-ii:scar-summoning-room-started";
  const SCAR_SUMMON_IMPS = "desert-treasure-ii:scar-summoning-imps";
  const SCAR_SUMMON_DEMONS = "desert-treasure-ii:scar-summoning-demons";
  const SCAR_SUMMON_ROOM_COMPLETE = "desert-treasure-ii:scar-summoning-room-complete";
  const SCAR_PERSTEN_TALKED = "desert-treasure-ii:scar-persten-talked";
  const SCAR_PERSTEN_ROOM1_TALKED = "desert-treasure-ii:scar-persten-room1-talked";
  const SCAR_PATH_COMPLETE = "desert-treasure-ii:scar-pathfinder-complete";
  const SCAR_TETHER_DESTROYED = "desert-treasure-ii:scar-tether-destroyed";
  const SCAR_VARBIT = 15128;
  const SCAR_VARBIT_SENT = "desert-treasure-ii:scar-varbit-sent"; // session copy of the last dt2_scar sent
  const SCAR_MAZE_ONE_ENTERED = "desert-treasure-ii:scar-maze-one-entered";
  const SCAR_MAZE_TWO_ENTERED = "desert-treasure-ii:scar-maze-two-entered";
  const SCAR_GUARDIAN_ACCEPTED = "desert-treasure-ii:scar-guardian-accepted";
  // rsprox 1703:151738: 15130 1 -> 2 only at the Guardian's "How unexpected..." on the way back.
  const SCAR_GUARDIAN_RETURNED = "desert-treasure-ii:scar-guardian-returned";
  const SCAR_PASSAGE_OPEN = 49205;
  const SCAR_RIFT_LIVE = "desert-treasure-ii:scar-rift-live-nerves";
  const SCAR_NERVES_BROKEN = "desert-treasure-ii:scar-nerves-broken";
  const SCAR_CATALYST_PROGRESS = "desert-treasure-ii:scar-catalyst-progress";
  const SCAR_CATALYST_BASE_HITS = "desert-treasure-ii:scar-catalyst-base-hits";
  const SCAR_CATALYST_ORDER = "desert-treasure-ii:scar-catalyst-order";
  const SCAR_CATALYST_NPC = "desert-treasure-ii:scar-catalyst-npc";
  const SCAR_GROWTH_LIVE = "desert-treasure-ii:scar-growth-live";
  const SCAR_GROWTH_LURES = "desert-treasure-ii:scar-growth-lures";
  const SCAR_GROWTH_STEP = "desert-treasure-ii:scar-growth-step";
  const SCAR_GROWTH_ORDER = "desert-treasure-ii:scar-growth-order";
  const SCAR_GROWTH_ORDER_VARBITS = [15203, 15204, 15205, 15206, 15207, 15208];
  const SCAR_GROWTH_STEP_VARBIT = 15209;
  const SCAR_GROWTH_LIT_VARBIT = 15210;
  const SCAR_GROWTHS = [[2219, 6435], [2220, 6423], [2231, 6423], [2232, 6435]];
  const SCAR_ENERGIES = [
    { visible: 49189, base: 49520, state: 15197, rune: 1, tile: [2227, 6430] },
    { visible: 49190, base: 49521, state: 15198, rune: 2, tile: [2224, 6433] },
    { visible: 49191, base: 49522, state: 15199, rune: 3, tile: [2227, 6433] },
    { visible: 49192, base: 49523, state: 15200, rune: 4, tile: [2224, 6427] },
    { visible: 49193, base: 49524, state: 15201, rune: 5, tile: [2227, 6427] },
    { visible: 49194, base: 49525, state: 15202, rune: 6, tile: [2224, 6430] },
  ];
  const SCAR_NERVE_LOCATIONS = [
    { object: 49182, item: I.EARTH_NERVE, tiles: [[2198, 6411], [2204, 6419]] },
    { object: 49183, item: I.AIR_NERVE, tiles: [[2195, 6418], [2206, 6416]] },
    { object: 49184, item: I.WATER_NERVE, tiles: [[2202, 6410], [2204, 6414]] },
    { object: 49185, item: I.FIRE_NERVE, tiles: [[2193, 6415], [2200, 6407]] },
    { object: 49186, item: I.MIND_NERVE, tiles: [[2194, 6410], [2205, 6408], [2205, 6411]] },
  ];
  const SCAR_NERVE_LOCATIONS_TWO = [
    { object: O.NERVE_ENDING_EARTH_, item: I.EARTH_NERVE, tiles: [[1780, 6440], [1784, 6423], [1789, 6435]] },
    { object: O.NERVE_ENDING_AIR_, item: I.AIR_NERVE, tiles: [[1770, 6432], [1789, 6429]] },
    { object: O.NERVE_ENDING_WATER_, item: I.WATER_NERVE, tiles: [[1772, 6436], [1775, 6426]] },
    { object: O.NERVE_ENDING_FIRE_, item: I.FIRE_NERVE, tiles: [[1773, 6433], [1777, 6422]] },
  ];
  const SCAR_NERVE_REPAIRS_TWO = [
    { object: 49445, item: I.SMOKE_NERVE, tile: [1778, 6431] },
    { object: 49446, item: I.STEAM_NERVE, tile: [1783, 6430] },
    { object: 49447, item: I.DUST_NERVE, tile: [1784, 6433] },
    { object: 49448, item: I.LAVA_NERVE, tile: [1779, 6435] },
  ];
  const SCAR_NERVE_AIR_BUBBLES = [[1779, 6437], [1780, 6425]];
  const SCAR_MEMORY_GROWTHS = [[1903, 6431], [1900, 6442], [1909, 6441], [1914, 6434]];
  // rsprox 1703:104238-106620 (spawn cycles 190745-190833): the antibodies and the five waves,
  // Scarred hellhounds (12374) and Scarred greater demons (12373), each under spotanim 144.
  const SCAR_TREE_ANTIBODY_TILES = [[1893, 6405], [1892, 6404], [1892, 6409], [1893, 6408]];
  const SCAR_TREE_WAVES = [
    [[12374, 1904, 6402], [12374, 1904, 6408]],
    [[12374, 1904, 6402], [12374, 1904, 6408]],
    [[12373, 1903, 6407]],
    [[12374, 1904, 6402], [12374, 1904, 6408]],
    [[12373, 1903, 6403], [12374, 1904, 6408]],
  ];
  const SCAR_MAZE_THREE_AIR_BUBBLES = [[1900, 6430], [1900, 6439], [1906, 6443], [1908, 6436], [1913, 6431]];
  const SCAR_LEECH_GROWTHS = [[1862, 6432], [1869, 6423], [1869, 6440], [1876, 6432]];
  const SCAR_BLOOD_RED_VEINS = [[1865, 6438], [1874, 6429], [1874, 6434]];
  const SCAR_BLOOD_WHITE_VEINS = [[1867, 6427], [1867, 6433], [1874, 6425]];
  const SCAR_AXON_PATHS = [
    { terminal: 49443, points: [[1749, 6419], [1747, 6419], [1747, 6414]] },
    { terminal: 49441, points: [[1744, 6413], [1744, 6421], [1742, 6421], [1742, 6424], [1740, 6424], [1740, 6427], [1747, 6427]] },
    { terminal: 49442, points: [[1743, 6424], [1740, 6424], [1740, 6422], [1734, 6422], [1734, 6425]] },
    { terminal: 49440, points: [[1735, 6422], [1743, 6422], [1743, 6417], [1736, 6417], [1736, 6414]] },
  ].map((path) => {
    const points = [path.points[0]];
    const corners = [0];
    for (const [x, y] of path.points.slice(1)) {
      const [lastX, lastY] = points.at(-1);
      const steps = Math.max(Math.abs(x - lastX), Math.abs(y - lastY));
      const dx = Math.sign(x - lastX), dy = Math.sign(y - lastY);
      for (let step = 1; step <= steps; step++) points.push([lastX + dx * step, lastY + dy * step]);
      corners.push(points.length - 1);
    }
    return { ...path, points, corners };
  });
  const SCAR_NERVE_RECIPES = [
    [I.AIR_NERVE, I.EARTH_NERVE, I.DUST_NERVE],
    [I.EARTH_NERVE, I.FIRE_NERVE, I.LAVA_NERVE],
    [I.FIRE_NERVE, I.AIR_NERVE, I.SMOKE_NERVE],
    [I.WATER_NERVE, I.FIRE_NERVE, I.STEAM_NERVE],
    [I.MIND_NERVE, I.MIND_NERVE, I.SOUL_NERVE],
    [I.WATER_NERVE, I.EARTH_NERVE, I.NATURE_NERVE],
    [I.MIND_NERVE, I.WATER_NERVE, I.BLOOD_NERVE],
    [I.SOUL_NERVE, I.NATURE_NERVE, I.COSMIC_NERVE],
    [I.COSMIC_NERVE, I.EARTH_NERVE, I.ASTRAL_NERVE],
    [I.SMOKE_NERVE, I.BLOOD_NERVE, I.WRATH_NERVE],
  ];
  const SCAR_CATALYST_RUNES = [I.SMOKE_NERVE, I.BLOOD_NERVE, I.SOUL_NERVE, I.NATURE_NERVE, I.COSMIC_NERVE, I.ASTRAL_NERVE, I.WRATH_NERVE];
  const SCAR_CATALYST_BASE_PARTS = new Map([
    [I.SMOKE_NERVE, [I.FIRE_NERVE, I.AIR_NERVE]],
    [I.BLOOD_NERVE, [I.MIND_NERVE, I.WATER_NERVE]],
    [I.SOUL_NERVE, [I.MIND_NERVE, I.MIND_NERVE]],
    [I.NATURE_NERVE, [I.WATER_NERVE, I.EARTH_NERVE]],
    [I.COSMIC_NERVE, [I.MIND_NERVE, I.MIND_NERVE, I.WATER_NERVE, I.EARTH_NERVE]],
    [I.ASTRAL_NERVE, [I.MIND_NERVE, I.MIND_NERVE, I.WATER_NERVE, I.EARTH_NERVE, I.EARTH_NERVE]],
    [I.WRATH_NERVE, [I.FIRE_NERVE, I.AIR_NERVE, I.MIND_NERVE, I.WATER_NERVE]],
  ]);
  const SCAR_ENERGY_RUNES = [1, 2, 3, 4, 5, 6];
  // The cache names of SCAR_ENERGIES' visible locs, lower-cased as live's touch lines write them.
  const SCAR_ENERGY_NAMES = ["earth", "cosmic", "death", "nature", "law", "fire"];
  // rsprox 1703:127222: the Catalyst's ritual breaks after five correct nerves.
  const SCAR_CATALYST_NERVES = 5;
  // The entry fight's demon variants (cache names Greater demon, Scarred greater demon, Lesser demon,
  // Scarred lesser demon); the generated identifiers give these ids no distinct names.
  const SCAR_GREATER_DEMON = 12387, SCAR_SCARRED_GREATER_DEMON = 12388;
  const SCAR_LESSER_DEMON = 12389, SCAR_SCARRED_LESSER_DEMON = 12390;
  const SCAR_NERVE_NAMES = new Map([
    [I.AIR_NERVE, "air"], [I.WATER_NERVE, "water"], [I.EARTH_NERVE, "earth"], [I.FIRE_NERVE, "fire"], [I.MIND_NERVE, "mind"],
    [I.DUST_NERVE, "dust"], [I.LAVA_NERVE, "lava"], [I.SMOKE_NERVE, "smoke"], [I.STEAM_NERVE, "steam"], [I.SOUL_NERVE, "soul"],
    [I.NATURE_NERVE, "nature"], [I.BLOOD_NERVE, "blood"], [I.COSMIC_NERVE, "cosmic"], [I.ASTRAL_NERVE, "astral"],
    [I.WRATH_NERVE, "wrath"],
  ]);

  function shuffled(values) {
    const result = [...values];
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }
  const ASGARNIA_SMITH_VAULT_INITIAL = 12291;
  const TOTEMS = [
    { kind: "blood", mask: 4, inactive: 12343, active: 12344, x: 2775, y: 6445, spells: ["BLOOD_BURST", "BLOOD_BLITZ", "BLOOD_BARRAGE"] },
    { kind: "shadow", mask: 2, inactive: 12341, active: 12342, x: 2771, y: 6445, spells: ["SHADOW_BURST", "SHADOW_BLITZ", "SHADOW_BARRAGE"] },
    { kind: "smoke", mask: 1, inactive: 12339, active: 12340, x: 2771, y: 6439, spells: ["SMOKE_BURST", "SMOKE_BLITZ", "SMOKE_BARRAGE"] },
    { kind: "ice", mask: 8, inactive: 12345, active: 12346, x: 2775, y: 6439, spells: ["ICE_BURST", "ICE_BLITZ", "ICE_BARRAGE"] },
  ];
  let quest;
  let spawned = new WeakMap();
  let WarRoomArea;
  let AncientVaultArea;
  let FinalVaultArea;
  let StranglewoodHideoutArea;
  let StranglewoodTempleArea;
  let ScarArea;
  let ScarMazeOneArea;
  let ScarMazeTwoArea;
  let ScarMazeThreeArea;
  let LeviathanArea;
  let SucellusArea;
  let WhispererArea;
  const totemRushSpellIds = new Map(TOTEMS.map((totem) => [totem.kind,
    new Set([api.core.CombatSpells[`${totem.kind.toUpperCase()}_RUSH`]?.spellId?.()].filter(Number.isInteger))]));
  const totemSpellIds = new Map(TOTEMS.map((totem) => [totem.kind, new Set(totem.spells.map((name) => api.core.CombatSpells[name]?.spellId?.()).filter(Number.isInteger))]));

  WhispererArea = class DesertTreasureIIWhispererArea extends api.core.PrivateArea {
    constructor(owner) {
      // The fight alternates between the cathedral at 2656,6370 and its
      // Shadow Realm mirror at 2400,6370. Isolate both map regions so the
      // public post-quest Whisperer cannot overlap the quest apparition.
      super([
        new api.core.Boundary(2624, 2688, 6320, 6448, 0),
        new api.core.Boundary(2336, 2432, 6320, 6448, 0),
      ]);
      this.owner = owner;
    }
    canAttack(attacker, target) {
      const attackerHere = attacker?.getArea?.() === this;
      const targetHere = target?.getArea?.() === this;
      if (!attackerHere && !targetHere) return null;
      return (attacker === this.owner && targetHere && target?.getOwner?.() === this.owner)
        || (target === this.owner && attackerHere && attacker?.getOwner?.() === this.owner);
    }
    // The soul-siphon can be completed with a multi-target weapon (notably
    // the Venator bow), while the summoned souls must remain attackable as a
    // group inside this owner-only scene.
    isMulti() { return true; }
  };

  AncientVaultArea = class DesertTreasureIIAncientVaultArea extends api.core.TemplatedInstanceArea {
    constructor(owner) {
      super(8, 8);
      this.owner = owner;
      // Live builds the whole map square 3904..3967, 9600..9663 (chunks 488..495,
      // 1200..1207) on planes 0-2, each onto its own plane (rsprox capture 1703).
      // The room stands on plane 1, but its sunken centre floor is on plane 0 and
      // its upper structure on plane 2; without them the client draws void there.
      for (let x = 0; x < 8; x++) {
        for (let y = 0; y < 8; y++) {
          for (let plane = 0; plane < 4; plane++) {
            this.setChunk(plane, x, y, plane < 3 ? {
              sourceChunkX: 488 + x, sourceChunkY: 1200 + y, sourcePlane: plane, rotation: 0,
            } : null);
          }
        }
      }
    }
    getName() { return "Ancient Vault (Desert Treasure II)"; }
    allowSummonPet() { return false; }
    destroy() {
      if (this.isDestroyed()) return;
      for (const entity of [...this.entities]) {
        if (!entity?.isNpc?.() || !entity.getAsNpc) continue;
        const npc = entity.getAsNpc();
        const add = api.core.World.getAddNPCQueue();
        for (let i = add.indexOf(npc); i >= 0; i = add.indexOf(npc)) add.splice(i, 1);
        if (npc.isRegistered?.() && !api.core.World.getRemoveNPCQueue().includes(npc)) api.core.World.getRemoveNPCQueue().push(npc);
      }
      super.destroy();
    }
  };

  FinalVaultArea = class DesertTreasureIIFinalVaultArea extends api.core.TemplatedInstanceArea {
    constructor(owner) {
      // The lower chamber is the cache's instanced vault room at
      // 3264..3319, 6400..6463 (Quest Helper's final-room bounds include the
      // adjacent entry row at y=6397). Copy the real map palette and collision.
      super(7, 8);
      this.owner = owner;
      this.actors = [];
      for (let x = 0; x < 7; x++) {
        for (let y = 0; y < 8; y++) {
          this.setChunk(0, x, y, { sourceChunkX: 408 + x, sourceChunkY: 800 + y, sourcePlane: 0, rotation: 0 });
        }
      }
    }
    getName() { return "Elder Vault (Desert Treasure II)"; }
    canAttack(attacker, target) {
      // All four wights stand in the room from the start (rsprox 1703 t17576); only the one the hint arrow marks fights.
      if (attacker?.__dt2FinalWightIdle === true || target?.__dt2FinalWightIdle === true) return false;
      const ownerIsAttacking = attacker === this.owner && target?.getOwner?.() === this.owner && target?.getArea?.() === this;
      const isTrialActor = Number.isInteger(attacker?.__dt2FinalWight)
        || attacker?.__dt2FinalWightClone === true
        || attacker?.__dt2WightLeech === true;
      const ownedNpcIsAttacking = this.owner?.getAttribute?.(FINAL_WIGHTS_STARTED) === true
        && isTrialActor && target === this.owner && attacker?.getOwner?.() === this.owner && attacker?.getArea?.() === this;
      if (!ownerIsAttacking && !ownedNpcIsAttacking) return false;
      return true;
    }
    isMulti() { return true; }
    process(actor) {
      if (actor?.isPlayer?.() && actor === this.owner) {
        processFinalWight(actor.getAsPlayer?.() ?? actor, this);
      }
    }
    postLeave(actor, logout) {
      const player = actor?.isPlayer?.() ? (actor.getAsPlayer?.() ?? actor) : null;
      if (player === this.owner && !logout) finale.leaveHornRoom(player);
      if (player === this.owner && player.getAttribute(FINAL_ROOM) === this
        && stage(player) === S.FINALE && player.getAttribute(FINAL_WIGHTS_STARTED) === true
        && !player.getAttribute(FINAL_WIGHTS_COMPLETE)) {
        resetUnfinishedFinalWights(player);
      }
      super.postLeave(actor, logout);
    }
    destroy() {
      if (this.isDestroyed()) return;
      for (const entity of [...this.entities]) {
        if (entity?.isNpc?.() && entity.getAsNpc) {
          const npc = entity.getAsNpc();
          const add = api.core.World.getAddNPCQueue();
          for (let index = add.indexOf(npc); index >= 0; index = add.indexOf(npc)) add.splice(index, 1);
          if (npc.isRegistered?.() && !api.core.World.getRemoveNPCQueue().includes(npc)) {
            api.core.World.getRemoveNPCQueue().push(npc);
          }
        } else if (entity instanceof api.core.GameObject) {
          api.core.ObjectManager.deregister(entity, true);
        }
      }
      super.destroy();
    }
    allowSummonPet() { return false; }
  };

  WarRoomArea = class DesertTreasureIIWarRoomArea extends api.core.TemplatedInstanceArea {
    constructor(owner) {
      super(6, 5);
      this.owner = owner;
      // RuneLite QuestHelper's golem-room zone is 2767..2807, 6425..6459.
      // Copy those cache chunks so the crate, altar, golem, collision and floor
      // all match the room the client displays.
      for (let x = 0; x < 6; x++) {
        for (let y = 0; y < 5; y++) {
          for (let plane = 0; plane < 4; plane++) {
            this.setChunk(plane, x, y, plane === 0 ? {
              sourceChunkX: 345 + x, sourceChunkY: 803 + y, sourcePlane: 0, rotation: 0,
            } : null);
          }
        }
      }
    }
    getName() { return "Ancient Vault war room (Desert Treasure II)"; }
    canAttack(attacker, target) {
      if (attacker?.__dt2Guardian) return false;
      // Totems are cast on, never fought: they don't attack, and a weapon or autocast
      // follow-up after the burst doesn't reach them.
      if (attacker?.__dt2Totem) return false;
      if (target?.__dt2Totem) return attacker?.getCombat?.()?.getCastSpell?.() != null;
      if (target?.__dt2Guardian) return attacker?.isPlayer?.() && attacker.getUsername() === this.owner;
      return null;
    }
    canCastOnNpc(player, npc, spell) {
      if (!npc?.__dt2Totem) return null;
      if (player.getUsername() !== this.owner || npc.getOwner?.() !== player || !this.entities.includes(npc)
        || stage(player) < S.MACHINE || stage(player) >= S.CHAPTERS
        || !player.getAttribute(GOLEM_INSPECTED)) return false;
      if (!totemSpellIds.get(npc.__dt2Totem)?.has(spell?.spellId?.())) {
        // Wiki transcript "empowering the totems".
        const rush = totemRushSpellIds.get(npc.__dt2Totem)?.has(spell?.spellId?.());
        player.sendMessage(rush ? "That spell isn't powerful enough to work on this totem." : "That kind of spell won't work on this totem.");
        return false;
      }
      return true;
    }
    process(actor) {
      if (actor?.isPlayer?.() && actor.getUsername() === this.owner) processGuardian(this, actor.getAsPlayer());
    }
    postLeave(actor, logout) {
      super.postLeave(actor, logout);
      if (!logout && actor?.isPlayer?.() && actor.getUsername() === this.owner) opening.hideGuardianBar(actor.getAsPlayer?.() ?? actor);
    }
    allowSummonPet() { return false; }
    destroy() {
      if (this.isDestroyed()) return;
      for (const entity of [...this.entities]) {
        if (!entity?.isNpc?.() || !entity.getAsNpc) continue;
        const npc = entity.getAsNpc();
        const add = api.core.World.getAddNPCQueue();
        for (let i = add.indexOf(npc); i >= 0; i = add.indexOf(npc)) add.splice(i, 1);
        if (npc.isRegistered?.() && !api.core.World.getRemoveNPCQueue().includes(npc)) api.core.World.getRemoveNPCQueue().push(npc);
      }
      super.destroy();
    }
  };

  StranglewoodHideoutArea = class DesertTreasureIIStranglewoodHideoutArea extends api.core.TemplatedInstanceArea {
    constructor(owner, questPlayer) {
      // Six chunk rows: the north-east wave spawns at 1199-1201,9775-9777 (rsprox 1703 [2387]).
      super(7, 6);
      this.owner = owner;
      this.questPlayer = questPlayer;
      this.remainingTicks = 400;
      this.lastProcessCycle = -1;
      for (let x = 0; x < 7; x++) {
        for (let y = 0; y < 6; y++) {
          for (let plane = 0; plane < 4; plane++) {
            this.setChunk(plane, x, y, plane === 0 ? {
              sourceChunkX: 145 + x, sourceChunkY: 1217 + y, sourcePlane: 0, rotation: 0,
            } : null);
          }
        }
      }
    }
    getName() { return "Kasonde's Hideout (Desert Treasure II)"; }
    allowSummonPet() { return false; }
    isMulti() { return true; }
    process(actor) {
      if (!actor?.isPlayer?.() || actor.getAsPlayer?.() !== this.questPlayer) return;
      const cycle = api.core.World.getProcessCycle();
      if (cycle === this.lastProcessCycle) return;
      this.lastProcessCycle = cycle;
      // The defence itself (timer, waves, chests, barricades, satchels): Hideout.DesertTreasureII.js.
      hideout.tick(this);
    }
    destroy() {
      if (this.isDestroyed()) return;
      hideout.leave(this.questPlayer, this);
      for (const entity of [...this.entities]) {
        if (!entity?.isNpc?.() || !entity.getAsNpc) continue;
        const npc = entity.getAsNpc();
        const add = api.core.World.getAddNPCQueue();
        for (let i = add.indexOf(npc); i >= 0; i = add.indexOf(npc)) add.splice(i, 1);
        if (npc.isRegistered?.() && !api.core.World.getRemoveNPCQueue().includes(npc)) api.core.World.getRemoveNPCQueue().push(npc);
      }
      super.destroy();
    }
  };

  StranglewoodTempleArea = class DesertTreasureIIStranglewoodTempleArea extends api.core.TemplatedInstanceArea {
    constructor(owner) {
      super(2, 5);
      this.owner = owner;
      for (let x = 0; x < 2; x++) {
        for (let y = 0; y < 5; y++) {
          for (let plane = 0; plane < 4; plane++) {
            this.setChunk(plane, x, y, plane === 0 ? {
              sourceChunkX: 147 + x, sourceChunkY: 1226 + y, sourcePlane: 0, rotation: 0,
            } : null);
          }
        }
      }
    }
    getName() { return "Stranglewood temple (Desert Treasure II)"; }
    process(actor) {
      if (actor?.isPlayer?.() && actor.getUsername() === this.owner) {
        processKasonde(this, actor.getAsPlayer());
        infection.process(actor.getAsPlayer());
      }
    }
    // The infection HUD stays up in the temple (rsprox 1703 [3030]).
    postEnter(actor) {
      super.postEnter?.(actor);
      if (actor?.isPlayer?.()) infection.areaEnter(actor.getAsPlayer(), { zone: "temple" });
    }
    postLeave(actor, logout) {
      if (actor?.isPlayer?.()) {
        infection.areaLeave(actor.getAsPlayer());
        if (!logout) {
          stranglewood.leaveCutscene(actor.getAsPlayer());
          dropBossBar(actor.getAsPlayer(), N.KASONDE_7);
        }
      }
      super.postLeave?.(actor, logout);
    }
    allowSummonPet() { return false; }
    isMulti() { return true; }
    destroy() {
      if (this.isDestroyed()) return;
      for (const entity of [...this.entities]) {
        if (!entity?.isNpc?.() || !entity.getAsNpc) continue;
        const npc = entity.getAsNpc();
        const add = api.core.World.getAddNPCQueue();
        for (let i = add.indexOf(npc); i >= 0; i = add.indexOf(npc)) add.splice(i, 1);
        if (npc.isRegistered?.() && !api.core.World.getRemoveNPCQueue().includes(npc)) api.core.World.getRemoveNPCQueue().push(npc);
      }
      super.destroy();
    }
  };

  ScarArea = class DesertTreasureIIScarArea extends api.core.TemplatedInstanceArea {
    constructor(owner) {
      super(9, 8);
      this.owner = owner;
      // The entry combat, stepping stones, Persten's camp and rowboat occupy
      // the cache's continuous 2000..2071, 6400..6463 Scar template.
      for (let x = 0; x < 9; x++) {
        for (let y = 0; y < 8; y++) {
          for (let plane = 0; plane < 4; plane++) {
            this.setChunk(plane, x, y, plane === 0 ? {
              sourceChunkX: 250 + x, sourceChunkY: 800 + y, sourcePlane: 0, rotation: 0,
            } : null);
          }
        }
      }
    }
    getName() { return "The Scar (Desert Treasure II)"; }
    allowSummonPet() { return false; }
    isMulti() { return true; }
    destroy() {
      if (this.isDestroyed()) return;
      for (const entity of [...this.entities]) {
        if (!entity?.isNpc?.() || !entity.getAsNpc) continue;
        const npc = entity.getAsNpc();
        const add = api.core.World.getAddNPCQueue();
        for (let i = add.indexOf(npc); i >= 0; i = add.indexOf(npc)) add.splice(i, 1);
        if (npc.isRegistered?.() && !api.core.World.getRemoveNPCQueue().includes(npc)) api.core.World.getRemoveNPCQueue().push(npc);
      }
      super.destroy();
    }
  };

  ScarMazeOneArea = class DesertTreasureIIScarMazeOneArea extends api.core.TemplatedInstanceArea {
    constructor(owner, questPlayer) {
      super(11, 9);
      this.owner = owner;
      this.questPlayer = questPlayer;
      this.lastProcessCycle = -1;
      // The north-west passage contains the pathfinder, catalyst, growth and
      // first ship rooms. This is the full unmodified cache region the Wiki
      // route walks between; completed puzzles are restored on re-entry.
      for (let x = 0; x < 11; x++) {
        for (let y = 0; y < 9; y++) {
          for (let plane = 0; plane < 4; plane++) {
            this.setChunk(plane, x, y, plane === 0 ? {
              sourceChunkX: 270 + x, sourceChunkY: 800 + y, sourcePlane: 0, rotation: 0,
            } : null);
          }
        }
      }
    }
    getName() { return "The Scar north-west passage (Desert Treasure II)"; }
    allowSummonPet() { return false; }
    isMulti() { return true; }
    /** The pathfinder room's orbs, rings and electrified floor (Scar.DesertTreasureII.js). */
    process(actor) {
      if (!actor?.isPlayer?.() || actor.getAsPlayer?.() !== this.questPlayer) return;
      const cycle = api.core.World.getProcessCycle();
      if (cycle === this.lastProcessCycle || this.questPlayer.getAttribute(SCAR_TETHER_DESTROYED)) return;
      this.lastProcessCycle = cycle;
      scarLive.neuronTick(this.questPlayer, this);
    }
    destroy() {
      if (this.isDestroyed()) return;
      for (const entity of [...this.entities]) {
        if (!entity?.isNpc?.() || !entity.getAsNpc) continue;
        const npc = entity.getAsNpc();
        const add = api.core.World.getAddNPCQueue();
        for (let i = add.indexOf(npc); i >= 0; i = add.indexOf(npc)) add.splice(i, 1);
        if (npc.isRegistered?.() && !api.core.World.getRemoveNPCQueue().includes(npc)) api.core.World.getRemoveNPCQueue().push(npc);
      }
      super.destroy();
    }
  };

  ScarMazeTwoArea = class DesertTreasureIIScarMazeTwoArea extends api.core.TemplatedInstanceArea {
    constructor(owner, questPlayer) {
      super(12, 8);
      this.owner = owner;
      this.questPlayer = questPlayer;
      this.lastProcessCycle = -1;
      // Copy the middle passage as it appears in the cache. This is a separate
      // instance from the north-west room so no other quest player can see its
      // moving axons, underwater nerves or room state.
      for (let x = 0; x < 12; x++) {
        for (let y = 0; y < 8; y++) {
          for (let plane = 0; plane < 4; plane++) {
            this.setChunk(plane, x, y, plane === 0 ? {
              sourceChunkX: 212 + x, sourceChunkY: 800 + y, sourcePlane: 0, rotation: 0,
            } : null);
          }
        }
      }
    }
    getName() { return "The Scar middle passage (Desert Treasure II)"; }
    allowSummonPet() { return false; }
    isMulti() { return true; }
    process(actor) {
      if (!actor?.isPlayer?.() || actor.getAsPlayer?.() !== this.questPlayer) return;
      const cycle = api.core.World.getProcessCycle();
      if (cycle === this.lastProcessCycle) return;
      this.lastProcessCycle = cycle;
      scarLive.smokeTick(this.questPlayer, this, "two");
      scarLive.summoningTick(this.questPlayer, this);
      if (!this.questPlayer.getAttribute(SCAR_NERVE_ROOM_TWO_ACTIVE)) return;
      const location = this.questPlayer.getLocation();
      const x = location.getX() - this.getBaseX() + 1696;
      const y = location.getY() - this.getBaseY() + 6400;
      const atBubble = SCAR_NERVE_AIR_BUBBLES.some(([bubbleX, bubbleY]) =>
        x >= bubbleX && x < bubbleX + 2 && y >= bubbleY && y < bubbleY + 2);
      const air = atBubble ? 100 : Math.max(0, (Number(this.questPlayer.getAttribute(SCAR_NERVE_ROOM_TWO_AIR)) || 0) - 1);
      this.questPlayer.setAttribute(SCAR_NERVE_ROOM_TWO_AIR, air);
      this.questPlayer.getPacketSender().sendVarbit(15211, air);
      if (air > 0) return;
      this.questPlayer.setAttribute(SCAR_NERVE_ROOM_TWO_AIR, 100);
      this.questPlayer.getPacketSender().sendVarbit(15211, 100);
      this.questPlayer.setAttribute(SCAR_NERVE_ROOM_TWO_ACTIVE, false);
      this.questPlayer.moveTo(this.tile(86, 19, 0));
      this.questPlayer.getCombat().getHitQueue().addPendingDamage([
        new api.core.HitDamage(5 + Math.floor(Math.random() * 6), api.core.HitMask.RED),
      ]);
      this.questPlayer.sendMessage("You run out of air and are forced back to the entrance.");
    }
    /** Out of the passage by any way (a teleport too) is out of its water. */
    postLeave(actor, logout) {
      super.postLeave(actor, logout);
      if (actor?.isPlayer?.()) this.questPlayer.setAttribute(SCAR_NERVE_ROOM_TWO_ACTIVE, false);
    }
    destroy() {
      if (this.isDestroyed()) return;
      for (const entity of [...this.entities]) {
        if (!entity?.isNpc?.() || !entity.getAsNpc) continue;
        const npc = entity.getAsNpc();
        const add = api.core.World.getAddNPCQueue();
        for (let i = add.indexOf(npc); i >= 0; i = add.indexOf(npc)) add.splice(i, 1);
        if (npc.isRegistered?.() && !api.core.World.getRemoveNPCQueue().includes(npc)) api.core.World.getRemoveNPCQueue().push(npc);
      }
      super.destroy();
    }
  };

  ScarMazeThreeArea = class DesertTreasureIIScarMazeThreeArea extends api.core.TemplatedInstanceArea {
    constructor(owner, questPlayer) {
      super(9, 9);
      this.owner = owner;
      this.questPlayer = questPlayer;
      this.lastProcessCycle = -1;
      // The final passage contains the memory, Brain Pillar, leech and ship rooms.
      // These chunks preserve the actual cache layout and its collision.
      for (let x = 0; x < 9; x++) {
        for (let y = 0; y < 9; y++) {
          for (let plane = 0; plane < 4; plane++) {
            this.setChunk(plane, x, y, plane === 0 ? {
              sourceChunkX: 232 + x, sourceChunkY: 800 + y, sourcePlane: 0, rotation: 0,
            } : null);
          }
        }
      }
    }
    getName() { return "The Scar final passage (Desert Treasure II)"; }
    allowSummonPet() { return false; }
    isMulti() { return true; }
    canAttack(attacker, target) {
      if (attacker?.__dt2ScarTreeEnemy) return !!target?.__dt2ScarAntibody && target.getOwner?.() === this.questPlayer;
      if (attacker?.isPlayer?.() && attacker === this.questPlayer && target?.__dt2ScarTreeEnemy) return true;
      if (target?.__dt2ScarAntibody || target?.__dt2ScarTreeEnemy || target?.__dt2ScarBrainPillar) return false;
      return null;
    }
    process(actor) {
      if (!actor?.isPlayer?.() || actor.getAsPlayer?.() !== this.questPlayer
        || !this.questPlayer.getAttribute(SCAR_MAZE_THREE_ACTIVE)) return;
      const cycle = api.core.World.getProcessCycle();
      if (cycle === this.lastProcessCycle) return;
      this.lastProcessCycle = cycle;
      scarLive.smokeTick(this.questPlayer, this, "three");
      if (!this.questPlayer.getAttribute(SCAR_MEMORY_UNDERWATER)) return;
      const location = this.questPlayer.getLocation();
      const x = location.getX() - this.getBaseX() + 1856;
      const y = location.getY() - this.getBaseY() + 6400;
      const atBubble = SCAR_MAZE_THREE_AIR_BUBBLES.some(([bubbleX, bubbleY]) =>
        x >= bubbleX && x < bubbleX + 2 && y >= bubbleY && y < bubbleY + 2);
      const air = atBubble ? 100 : Math.max(0, (Number(this.questPlayer.getAttribute(SCAR_MAZE_THREE_AIR)) || 0) - 1);
      this.questPlayer.setAttribute(SCAR_MAZE_THREE_AIR, air);
      this.questPlayer.getPacketSender().sendVarbit(15211, air);
      if (air > 0) return;
      this.questPlayer.setAttribute(SCAR_MAZE_THREE_AIR, 100);
      this.questPlayer.getPacketSender().sendVarbit(15211, 100);
      this.questPlayer.setAttribute(SCAR_MEMORY_UNDERWATER, false);
      this.questPlayer.moveTo(this.tile(40, 36, 0));
      this.questPlayer.getCombat().getHitQueue().addPendingDamage([
        new api.core.HitDamage(5 + Math.floor(Math.random() * 6), api.core.HitMask.RED),
      ]);
      this.questPlayer.sendMessage("You run out of air and are forced back to the passage entrance.");
    }
    /** As the middle passage's. */
    postLeave(actor, logout) {
      super.postLeave(actor, logout);
      if (actor?.isPlayer?.()) this.questPlayer.setAttribute(SCAR_MEMORY_UNDERWATER, false);
    }
    destroy() {
      if (this.isDestroyed()) return;
      for (const entity of [...this.entities]) {
        if (!entity?.isNpc?.() || !entity.getAsNpc) continue;
        const npc = entity.getAsNpc();
        const add = api.core.World.getAddNPCQueue();
        for (let i = add.indexOf(npc); i >= 0; i = add.indexOf(npc)) add.splice(i, 1);
        if (npc.isRegistered?.() && !api.core.World.getRemoveNPCQueue().includes(npc)) api.core.World.getRemoveNPCQueue().push(npc);
      }
      super.destroy();
    }
  };

  LeviathanArea = class DesertTreasureIILeviathanArea extends api.core.TemplatedInstanceArea {
    constructor(owner, questPlayer) {
      super(7, 8);
      this.owner = owner;
      this.questPlayer = questPlayer;
      for (let x = 0; x < 7; x++) {
        for (let y = 0; y < 8; y++) {
          for (let plane = 0; plane < 4; plane++) {
            // Copy the bridge plane too: it lowers the arena floor meshes out of collision.
            this.setChunk(plane, x, y, plane <= 1 ? {
              sourceChunkX: 257 + x, sourceChunkY: 792 + y, sourcePlane: plane, rotation: 0,
            } : null);
          }
        }
      }
    }
    getName() { return "The Leviathan's lair (Desert Treasure II)"; }
    /**
     * As the boss plugin's island: Scar Tissue (745), and Colossus of the Deep (750) once the brain
     * holds start the fight, which unlocks it (rsprox 1703, after the brain holds).
     */
    getMusicTrack() {
      const boss = this.entities?.find?.((entity) => entity?.__dt2Leviathan);
      return boss?.isRegistered?.() && !boss.__dt2LeviathanResting && (boss.getHitpoints?.() ?? 1) > 0 ? 750 : 745;
    }
    allowSummonPet() { return false; }
    isMulti() { return true; }
    canAttack(attacker, target) {
      if (attacker?.__dt2Leviathan) return false;
      if (target?.__dt2Leviathan) return attacker?.isPlayer?.() && attacker === this.questPlayer && !target.__dt2LeviathanResting;
      return null;
    }
    destroy() {
      if (this.isDestroyed()) return;
      for (const entity of [...this.entities]) {
        if (!entity?.isNpc?.() || !entity.getAsNpc) continue;
        const npc = entity.getAsNpc();
        const add = api.core.World.getAddNPCQueue();
        for (let i = add.indexOf(npc); i >= 0; i = add.indexOf(npc)) add.splice(i, 1);
        if (npc.isRegistered?.() && !api.core.World.getRemoveNPCQueue().includes(npc)) api.core.World.getRemoveNPCQueue().push(npc);
      }
      super.destroy();
    }
  };

  SucellusArea = class DesertTreasureIISucellusArea extends api.core.TemplatedInstanceArea {
    constructor(owner, questPlayer) {
      super(24, 17);
      this.owner = owner;
      this.questPlayer = questPlayer;
      // Reuse the cache prison and asylum on all three quest floors. This keeps
      // the cell, administrative rooms, gate and arena in their authentic map positions.
      for (let x = 0; x < 24; x++) {
        for (let y = 0; y < 17; y++) {
          for (let plane = 0; plane < 4; plane++) {
            this.setChunk(plane, x, y, plane < 3 ? {
              sourceChunkX: 359 + x, sourceChunkY: 792 + y, sourcePlane: plane, rotation: 0,
            } : null);
          }
        }
      }
    }
    getName() { return "Ghorrock Prison (Desert Treasure II)"; }
    allowSummonPet() { return false; }
    isMulti() { return true; }
    canAttack(attacker, target) {
      if (target?.__dt2Sucellus) return attacker?.isPlayer?.() && attacker === this.questPlayer && target.__dt2SucellusAwake;
      if (attacker?.__dt2Sucellus) return target?.isPlayer?.() && target === this.questPlayer && attacker.__dt2SucellusAwake;
      return null;
    }
    process(actor) {
      if (!actor?.isPlayer?.() || actor.getAsPlayer?.() !== this.questPlayer) return;
      const cycle = api.core.World.getProcessCycle();
      if (cycle === this.lastProcessCycle) return;
      this.lastProcessCycle = cycle;
      const player = this.questPlayer;
      const at = player.getLocation();
      ghorrock.dusk(player, at.getX() - this.getBaseX() < SUCELLUS_ASYLUM[0] || at.getY() - this.getBaseY() < SUCELLUS_ASYLUM[1]);
      saveSucellusPrisonCheckpoint(player, this);
      if (player.getAttribute(SUCELLUS_PRISON_ENTERED) && !player.getAttribute(SUCELLUS_CELL_ENTERED)
        && !player.getAttribute(SUCELLUS_CELL_ESCAPED) && !player.getAttribute(SUCELLUS_DEFEATED) && !this.knockout) {
        const loc = player.getLocation();
        const x = loc.getX() - this.getBaseX() + 2872;
        const y = loc.getY() - this.getBaseY() + 6336;
        const z = loc.getZ?.() ?? loc.z ?? 0;
        if (z === 2 && Math.abs(x - 2912) <= 1 && y >= 6346 && y <= 6350) knockOutInGhorrock(player, this);
      }
      processPursuerChecker(player, cycle);
      if (owesAssassinsLockpick(player)) spawnSucellusCellAssassin(player, this);
      api.emitCustomEvent("dt2:sucellus-prison-process", { player, area: this, cycle });
      const boss = this.questPlayer.getAttribute(ATTR);
      if (boss?.__dt2Sucellus && boss.getHitpoints?.() > 0 && boss.__dt2SucellusAwake) {
        // Keep the ordinary combat hit queue and regeneration rules; only the
        // scripted wake-up phase is owned by the quest.
        boss.getCombat?.().getLastAttack?.().reset?.();
      }
      // His bar follows his hitpoints, down to 0 (rsprox 1703 [10946] to [11230]).
      if (boss?.__dt2Sucellus && boss.__dt2SucellusAwake && this.arena && boss.getHitpoints() !== this.arena.shownHp) {
        this.arena.shownHp = boss.getHitpoints();
        api.emitCustomEvent("boss-hud:update", { player, current: this.arena.shownHp });
      }
      // The asylum's preparation and gaze are the Duke Sucellus boss plugin's (Ghorrock module).
      if (this.arena) {
        this.arena.boss = boss?.__dt2Sucellus ? boss : this.arena.boss;
        ghorrock.processArena(this.arena);
      }
    }
    postLeave(mobile, logout) {
      if (mobile === this.questPlayer) {
        ghorrock.dusk(mobile, false);
        dropBossBar(mobile, N.DUKE_SUCELLUS_6, N.DUKE_SUCELLUS_7);
        api.emitCustomEvent("dt2:sucellus-prison-leave", { player: mobile, area: this });
      }
      super.postLeave(mobile, logout);
    }
    destroy() {
      if (this.isDestroyed()) return;
      this.arena?.end();
      for (const entity of [...this.entities]) {
        if (!entity?.isNpc?.() || !entity.getAsNpc) continue;
        const npc = entity.getAsNpc();
        const add = api.core.World.getAddNPCQueue();
        for (let i = add.indexOf(npc); i >= 0; i = add.indexOf(npc)) add.splice(i, 1);
        if (npc.isRegistered?.() && !api.core.World.getRemoveNPCQueue().includes(npc)) api.core.World.getRemoveNPCQueue().push(npc);
      }
      super.destroy();
    }
  };

  const WAR_ROOM_ARRIVAL = [24, 3, 0];
  function enterWarRoom(p) {
    const current = p.getAttribute(ATTR_WAR_ROOM);
    if (current instanceof WarRoomArea && !current.isDestroyed()) {
      current.enter(p);
      p.moveTo(current.tile(...WAR_ROOM_ARRIVAL));
      return current;
    }
    const area = new WarRoomArea(p.getUsername?.());
    area.enter(p);
    p.setAttribute(ATTR_WAR_ROOM, area);
    // Source origin is chunk 345,803 = 2760,6424. rsprox 1703 lands at 2784,6427 with the
    // Guardian shielded (dt2_ancient_guardian_shield 12337) at 2782,6432.
    p.moveTo(area.tile(...WAR_ROOM_ARRIVAL));
    let owned = spawned.get(p);
    if (!owned) spawned.set(p, owned = {});
    // A new war room always gets a new Guardian: the one from a room the player died in or left
    // went with that room, and kept here it would still be fought (and still hit) unseen.
    if (stage(p) === S.GUARDIAN) {
      const guardian = opening.spawnGuardian(p, area, area.tile(22, 8, 0));
      owned.guardian = guardian;
      p.setAttribute(ATTR, guardian);
    }
    // Back after the golem room's part (rsprox 3229 [1801]): the totems, empowered, and no one else.
    if (stage(p) >= S.MACHINE) spawnTotems(p, area);
    if (stage(p) === S.MACHINE) spawnWarRoomBanikan(p, area);
    return area;
  }

  // The Guardian's shield and body, its rocks and its death are Opening.DesertTreasureII.js's.
  function modifyGuardianHit(event) {
    opening.modifyHit(event, (player) => player.getSpellbook() === MagicSpellbook.ANCIENT);
  }

  function processGuardian(area, player) {
    opening.processGuardian(player, spawned.get(player)?.guardian, (target) => target.getPacketSender().getVarbit(4118) === 1);
  }

  function spawnWarRoomBanikan(player, area) {
    if (player.getAttribute(BANIKAN_LEFT)) return;
    const owned = spawned.get(player) ?? {};
    if (owned.banikan && area.entities.includes(owned.banikan)) return owned.banikan;
    const banikan = api.core.NPC.create(N.DR_BANIKAN, area.tile(23, 7, 0));
    banikan.setOwner?.(player);
    banikan.setOwnerOnly?.(true);
    banikan.__skipDefaultRespawn = true;
    area.add(banikan);
    api.core.World.getAddNPCQueue().push(banikan);
    owned.banikan = banikan;
    spawned.set(player, owned);
    // Back in the war room after 28, he follows again once he is in the world (index for varp 447).
    if (player.getAttribute(BANIKAN_BRIEFED)) nextTicks(player, 1, () => opening.banikanFollow(player, banikan));
    return banikan;
  }

  function spawnTotems(player, area) {
    let owned = spawned.get(player);
    if (!owned) spawned.set(player, owned = {});
    if (owned.totems?.every(npc => area.entities.includes(npc))) return owned.totems;
    const mask = stage(player) >= S.CHAPTERS ? 15
      : Number(player.getAttribute(TOTEM_MASK)) || (player.getAttribute(TOTEMS_CHARGED) ? 15 : 0);
    syncNativeProgress(player);
    owned.totems = TOTEMS.map((totem) => {
      const npc = api.core.NPC.create(totem.inactive, area.tile(totem.x - 2760, totem.y - 6424, 0));
      npc.setOwner?.(player);
      npc.setOwnerOnly?.(true);
      npc.__skipDefaultRespawn = true;
      npc.__dt2Totem = totem.kind;
      npc.setScriptedMovement?.(true);
      // Live totems face the altar's centre and never turn to the caster (rsprox 1703).
      npc.setFlag?.("combat:no-retaliate", true);
      npc.setPositionToFace?.(area.tile(TOTEM_FACE_TILE[0] - 2760, TOTEM_FACE_TILE[1] - 6424, 0));
      npc.__dt2TotemCharged = Boolean(mask & totem.mask);
      if (npc.__dt2TotemCharged) npc.setNpcTransformationId?.(totem.active);
      area.add(npc);
      api.core.World.getAddNPCQueue().push(npc);
      return npc;
    });
    return owned.totems;
  }

  function activateTotem({ attacker, target, spell, hit, allowed }) {
    const player = attacker?.isPlayer?.() ? attacker : null;
    const kind = target?.__dt2Totem;
    if (!player || !kind || !allowed || !hit?.isAccurate?.()) return;
    const s = stage(player);
    const area = player.getAttribute(ATTR_WAR_ROOM);
    if (s < S.MACHINE || s >= S.CHAPTERS || !(area instanceof WarRoomArea) || area.isDestroyed?.()
      || !area.entities?.includes(target) || target.getOwner?.() !== player
      || !player.getAttribute(GOLEM_INSPECTED)) return;
    const totem = TOTEMS.find((entry) => entry.kind === kind);
    if (!totem || !totemSpellIds.get(kind)?.has(spell?.spellId?.()) || target.__dt2TotemCharged) return;
    const mask = (Number(player.getAttribute(TOTEM_MASK)) || 0) | totem.mask;
    player.setAttribute(TOTEM_MASK, mask);
    syncNativeProgress(player);
    target.__dt2TotemCharged = true;
    target.setNpcTransformationId?.(totem.active);
    player.sendMessage("You empower the totem.");
    const owned = spawned.get(player);
    if (owned?.totems?.every((npc) => npc?.__dt2TotemCharged)) {
      player.setAttribute(TOTEMS_CHARGED, true);
      player.getPacketSender().sendSound(ALTAR_CHARGED_SOUND, 0, 0);
      statement(player, "You empower the last totem and the altar begins to give off magical energy.");
    }
  }

  function forceTotemAccuracy(event) {
    const npc = event?.target;
    const player = event?.attacker;
    const kind = npc?.__dt2Totem;
    const area = player?.getAttribute?.(ATTR_WAR_ROOM);
    if (!kind || event.combatType !== api.core.CombatType.MAGIC || !player?.isPlayer?.()
      || stage(player) < S.MACHINE || stage(player) >= S.CHAPTERS
      || !(area instanceof WarRoomArea) || !area.entities?.includes(npc) || npc.getOwner?.() !== player
      || !player.getAttribute(GOLEM_INSPECTED)) return;
    const combat = player.getCombat?.();
    const selected = combat?.getSelectedSpell?.() ?? combat?.getCastSpell?.() ?? combat?.getPreviousCast?.();
    if (totemSpellIds.get(kind)?.has(selected?.spellId?.())) event.forceAccurate = true;
  }

  function preventTotemDamage({ npc, hit }) {
    if (!npc?.__dt2Totem || !hit?.isAccurate?.()) return;
    for (const damage of hit.getHits?.() ?? []) damage.setDamage(0);
    hit.updateTotalDamage?.();
  }

  function hitScarAxon({ player: p, npc }) {
    if (!npc?.__dt2ScarAxon || npc.getOwner?.() !== p) return false;
    const area = p?.getAttribute?.(ATTR_SCAR_MAZE_TWO);
    if (!(area instanceof ScarMazeTwoArea) || area.isDestroyed?.() || !area.entities?.includes(npc)) return false;
    if (npc.__dt2AxonComplete || (npc.getMovementQueue?.().size?.() ?? 0) > 0) return;
    const path = npc.__dt2AxonPath;
    const index = Number(npc.__dt2AxonIndex) || 0;
    // 1703 [7261]: one Hit carries the axon along a whole segment, to the next bend.
    const next = path.corners.find((corner) => corner > index) ?? path.points.length - 1;
    const [x, y] = path.points[index];
    const [nextX, nextY] = path.points[next];
    const [stepX, stepY] = path.points[Math.min(index + 1, path.points.length - 1)];
    const directionX = Math.sign(stepX - x), directionY = Math.sign(stepY - y);
    const playerLocation = p.getLocation?.();
    const playerX = playerLocation ? playerLocation.getX() - area.getBaseX() + 1696 : NaN;
    const playerY = playerLocation ? playerLocation.getY() - area.getBaseY() + 6400 : NaN;
    const adjacent = Math.max(Math.abs(playerX - x), Math.abs(playerY - y)) === 1;
    const pushesTowardTerminal = (directionX === 0 || Math.sign(playerX - x) === -directionX)
      && (directionY === 0 || Math.sign(playerY - y) === -directionY);
    if (!adjacent || !pushesTowardTerminal) return; // shortcut: 1703 has no line for a push from the wrong side
    npc.__dt2AxonIndex = next;
    npc.getMovementQueue?.().addSteps(area.tile(nextX - 1696, nextY - 6400, 0));
    if (next !== path.points.length - 1 || npc.__dt2AxonComplete) return;
    npc.__dt2AxonComplete = true;
    const done = (Number(p.getAttribute(SCAR_AXON_TERMINALS)) || 0) + 1;
    p.setAttribute(SCAR_AXON_TERMINALS, done);
    p.getPacketSender().sendVarbit(15220, done);
    scarLive.spam(p, "<col=06600c>You successfully navigate the creature to its neural terminal."); // rsprox 1703
    if (done < SCAR_AXON_PATHS.length) return;
    p.setAttribute(SCAR_AXON_ROOM_COMPLETE, true);
    p.getPacketSender().sendVarbit(15258, 1);
    scarLive.disturb(p, "partial");
  }

  function resetScarAxon({ player: p, npc }) {
    const area = p?.getAttribute?.(ATTR_SCAR_MAZE_TWO);
    if (!npc?.__dt2ScarAxon || npc.getOwner?.() !== p || !(area instanceof ScarMazeTwoArea)
      || area.isDestroyed?.() || !area.entities?.includes(npc)) return false;
    if (p.getAttribute(SCAR_AXON_ROOM_COMPLETE)) return;
    if (npc.__dt2AxonComplete) {
      const done = Math.max(0, (Number(p.getAttribute(SCAR_AXON_TERMINALS)) || 0) - 1);
      p.setAttribute(SCAR_AXON_TERMINALS, done);
      p.getPacketSender().sendVarbit(15220, done);
    }
    npc.__dt2AxonComplete = false;
    npc.__dt2AxonIndex = 0;
    npc.getMovementQueue?.().reset?.();
    const [x, y] = npc.__dt2AxonPath.points[0];
    npc.moveTo(area.tile(x - 1696, y - 6400, 0));
  }

  function preventScarSummonProtection({ npc, hit }) {
    if (!npc?.__dt2SummonDemon || !hit?.isAccurate?.()) return;
    const p = npc.getOwner?.();
    const owned = spawned.get(p);
    if (!p || (owned?.scarSummonImps ?? []).every((imp) => !imp?.isRegistered?.() || imp.getHitpoints?.() <= 0)) return;
    for (const damage of hit.getHits?.() ?? []) damage.setDamage(0);
    hit.updateTotalDamage?.();
  }

  const ROCKS_MINE_TICKS = 4, ROCKS_CLEARED_SOUND = 3600;
  const VAULT_DOOR_TOUCH = "You can feel the distinct energy of Ancient Magicks emanating from the door. You reach out and touch it. The symbol on the door starts to glow in response...";
  function startAtVaultDoor(p) {
    if (stage(p) !== 0) return;
    // rsprox 1703 [721-750]: dt2 reads 2 from the start, through the door's box and the walk-in, and 4 on landing.
    p.setAttribute(opening.VAULT_SCENE, true);
    quest.setStage(p, S.STARTED);
    p.setAttribute(ATTR_SMITH_INTRO, false);
    p.sendMessage(questStartMessage(p, PAGE));
    const { DialogueChainBuilder, StatementDialogue, ActionDialogue } = api.core;
    p.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, VAULT_DOOR_TOUCH))
      .add(new ActionDialogue(1, { execute() { p.getDialogueManager().reset(); opening.playVaultScene(p); } })));
  }
  function statement(p, text) {
    const { DialogueChainBuilder, StatementDialogue } = api.core;
    p.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, text)));
  }
  function openVaultPlaque(p) {
    const sender = p.getPacketSender();
    // woodplaque:ms1..ms11 are components 3..13.
    VAULT_PLAQUE_LINES.forEach((line, i) => sender.sendString(line, (WOOD_PLAQUE_GROUP << 16) | (3 + i)));
    sender.sendInterface(WOOD_PLAQUE_GROUP);
  }
  function enterVault(p, { scene = false } = {}) {
    // Live arrival is 3929,9631 on plane 1, three tiles west of Asgarnia Smith at 3932,9631 (rsprox capture 1703).
    // The first opening's cutscene brings Smith in itself (Opening.DesertTreasureII.js).
    const current = p.getAttribute(ATTR_VAULT_AREA);
    if (current instanceof AncientVaultArea && !current.isDestroyed()) {
      current.enter(p);
      p.moveTo(current.tile(25, 31, 1));
      return current;
    }
    const area = new AncientVaultArea(p.getUsername?.());
    area.enter(p);
    p.setAttribute(ATTR_VAULT_AREA, area);
    p.moveTo(area.tile(25, 31, 1));
    if (scene) return area;
    spawnVaultSmith(p, area);
    return area;
  }
  function spawnVaultSmith(p, area) {
    const smith = api.core.NPC.create(ASGARNIA_SMITH_VAULT_INITIAL, area.tile(28, 31, 1));
    smith.setOwner?.(p);
    smith.setOwnerOnly?.(true);
    smith.__skipDefaultRespawn = true;
    area.add(smith);
    api.core.World.getAddNPCQueue().push(smith);
    p.setAttribute(ATTR_VAULT_SMITH, smith);
    return area;
  }

  function enterFinalRoom(p) {
    let area = p.getAttribute(FINAL_ROOM);
    if (!(area instanceof FinalVaultArea) || area.isDestroyed()) {
      area = new FinalVaultArea(p);
      p.setAttribute(FINAL_ROOM, area);
    }
    area.enter(p);
    // The cutscene puts the player beside Sliske, clear of the wall-clipped guide marker.
    p.moveTo(area.tile(...FINAL_PLAYER_SPAWN, 0));
    return area;
  }

  function resetUnfinishedFinalWights(p) {
    const revealComplete = p.getAttribute(FINAL_WIGHTS_STARTED) === true
      || p.getAttribute("desert-treasure-ii:final-cutscene-started") === true;
    p.setAttribute("desert-treasure-ii:final-cutscene-started", revealComplete);
    p.setAttribute(FINAL_WIGHT_INDEX, 0);
    p.setAttribute(FINAL_WIGHTS_STARTED, false);
    syncNativeProgress(p);
  }

  function spawnFinalActor(p, id, sourceX, sourceY) {
    const area = p.getAttribute(FINAL_ROOM);
    if (!(area instanceof FinalVaultArea) || area.isDestroyed()) return null;
    const npc = api.core.NPC.create(id, area.tile(sourceX - 3264, sourceY - 6400, 0));
    if (!npc) return null;
    npc.setOwner?.(p);
    npc.setOwnerOnly?.(true);
    npc.__skipDefaultRespawn = true;
    area.add(npc);
    area.actors.push(npc);
    api.core.World.getAddNPCQueue().push(npc);
    return npc;
  }

  // rsprox 1703 t17576: all four wights stand in the room from the start; the hint arrow marks
  // the one that fights. Live fights them in a separate arena instance; these keep live's
  // offsets from the player's start (-1,+4 / +1,+4 / -2,+5 / +2,+5), moved south of the horn
  // dais that fills those tiles in this room.
  const FINAL_WIGHT_START = [3296, 6438];
  const FINAL_WIGHT_TILES = [[3295, 6442], [3297, 6442], [3294, 6443], [3298, 6443]];
  const FINAL_WIGHT_IDS = () => [N.THE_FORSAKEN_ASSASSIN, N.KETLA_THE_UNWORTHY, N.KASONDE_THE_CRAVEN, N.PERSTEN_THE_DECEITFUL];
  /** Spawns the wights not yet standing in the room, idle until their turn. */
  function spawnIdleFinalWights(p, from) {
    const owned = spawned.get(p) ?? {};
    spawned.set(p, owned);
    const idle = owned.finalWightsIdle ?? [];
    owned.finalWightsIdle = idle;
    FINAL_WIGHT_IDS().forEach((id, index) => {
      if (index < from || idle[index]?.isRegistered?.() || idle[index] && api.core.World.getAddNPCQueue().includes(idle[index])) return;
      const npc = spawnFinalActor(p, id, ...FINAL_WIGHT_TILES[index]);
      if (!npc) return;
      npc.__dt2FinalWightIdle = true;
      npc.setPositionToFace?.(p.getLocation?.());
      npc.getMovementQueue?.()?.setBlockMovement?.(true);
      idle[index] = npc;
    });
    return idle;
  }
  function spawnFinalWight(p, index) {
    const ids = FINAL_WIGHT_IDS();
    if (!Number.isInteger(ids[index])) return null;
    const idle = spawnIdleFinalWights(p, index);
    const npc = idle[index];
    if (!npc) return null;
    idle[index] = null;
    npc.__dt2FinalWightIdle = false;
    npc.getMovementQueue?.()?.setBlockMovement?.(false);
    const owned = spawned.get(p);
    owned.finalWight = npc;
    p.setAttribute(FINAL_WIGHT_INDEX, index);
    npc.__dt2FinalWight = index;
    npc.__dt2FinalWightTicks = 0;
    npc.__dt2FinalWightObjects = [];
    npc.__dt2FinalWightActors = [];
    if (index === 1) npc.__dt2KetlaAutosBeforeClones = 0;
    // Quest wights do not inherit an aggressive cache spawn in the private
    // room. Give the active trial actor its real combat target so its ordinary
    // pathing can bring it through the Assassin's white smoke.
    npc.setScriptedMovement?.(false);
    npc.getCombat?.()?.attack?.(p);
    p.getPacketSender().sendEntityHint?.(npc);
    return npc;
  }

  function finalWightLocation(entity) {
    const location = entity?.getLocation?.();
    return location ? {
      x: location.getX?.() ?? location.x,
      y: location.getY?.() ?? location.y,
      z: location.getZ?.() ?? location.z ?? 0,
    } : null;
  }
  function finalWightTile(area, x, y) {
    return new api.core.Location(x, y, 0);
  }
  function finalWightGraphic(player, id, tile) {
    player.getPacketSender?.().sendGraphic?.(new api.core.Graphic(id), tile);
  }
  function finalWightDamage(player, amount, mask = api.core.HitMask.RED) {
    const hit = blockNow(player, new api.core.HitDamage(amount, mask).markAttack());
    player.getCombat?.().getHitQueue?.().addPendingDamage?.([hit]);
    return hit.getDamage();
  }
  function removeFinalWightObject(object) {
    if (!object) return;
    api.core.ObjectManager.deregister(object, true);
    object.__dt2Removed = true;
  }
  function addFinalWightObject(player, area, id, tile) {
    const object = new api.core.GameObject(id, tile, 10, 0, area).setOwner(player);
    api.core.ObjectManager.register(object, true);
    return object;
  }
  function finalWightTileIsClear(area, tile) {
    const x = tile?.getX?.() ?? tile?.x;
    const y = tile?.getY?.() ?? tile?.y;
    const z = tile?.getZ?.() ?? tile?.z ?? 0;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
    const regionManager = api.core.RegionManager;
    if (typeof regionManager?.getClipping !== "function") return true;
    return (regionManager.getClipping(x, y, z, area) & regionManager.BLOCKED_MASK) === 0;
  }
  function finalWightHasProjectileLine(area, source, destination) {
    const regionManager = api.core.RegionManager;
    if (typeof regionManager?.canProjectileAttackBounds !== "function") return true;
    const sourceLocation = source?.getLocation?.();
    if (!sourceLocation || !destination) return false;
    const size = source.getSize?.() ?? 1;
    return regionManager.canProjectileAttackBounds(sourceLocation, destination, size, size, 1, 1, area);
  }
  function assassinPinkSmokeTile(player, boss, area, whiteTile) {
    const p = finalWightLocation(player), b = finalWightLocation(boss);
    if (!p || !b) return null;
    const dx = Math.sign(b.x - p.x), dy = Math.sign(b.y - p.y);
    const candidates = [
      [b.x + dx * 2, b.y + dy * 2], [b.x + dx * 2, b.y], [b.x, b.y + dy * 2],
      [b.x - dx * 2, b.y - dy * 2], [b.x - dx * 2, b.y], [b.x, b.y - dy * 2],
      [b.x + 2, b.y], [b.x - 2, b.y], [b.x, b.y + 2], [b.x, b.y - 2],
    ];
    const seen = new Set();
    for (const [x, y] of candidates) {
      const key = `${x},${y}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if ((x === b.x && y === b.y) || (x === p.x && y === p.y)
        || (x === whiteTile.getX() && y === whiteTile.getY())) continue;
      const tile = finalWightTile(area, x, y);
      if (finalWightTileIsClear(area, tile)) return tile;
    }
    return null;
  }
  function spawnFinalWightActorAtTile(player, area, id, tile, hp) {
    if (!tile || !finalWightTileIsClear(area, tile)) return null;
    const npc = api.core.NPC.create(id, tile);
    if (!npc) return null;
    npc.setOwner?.(player);
    npc.setOwnerOnly?.(true);
    npc.__skipDefaultRespawn = true;
    if (Number.isFinite(hp)) {
      npc.setMaxHitpoints?.(hp);
      npc.setHitpoints?.(hp);
    }
    area.add(npc);
    api.core.World.getAddNPCQueue().push(npc);
    return npc;
  }
  function spawnFinalWightActor(player, area, id, x, y, hp) {
    return spawnFinalWightActorAtTile(player, area, id, area.tile(x - 3264, y - 6400, 0), hp);
  }
  function allowWightedLeechThroughProtection(event) {
    if (event.attacker?.__dt2WightLeech) event.bypassProtectionPrayer = true;
    if (event.attacker?.__dt2KetlaClone) event.bypassProtectionPrayer = true;
  }
  function clearFinalWightActors(boss, player, area) {
    for (const object of boss.__dt2FinalWightObjects ?? []) removeFinalWightObject(object);
    boss.__dt2FinalWightObjects = [];
    for (const actor of boss.__dt2FinalWightActors ?? []) {
      const add = api.core.World.getAddNPCQueue();
      for (let index = add.indexOf(actor); index >= 0; index = add.indexOf(actor)) add.splice(index, 1);
      if (actor.isRegistered?.() && !api.core.World.getRemoveNPCQueue().includes(actor)) api.core.World.getRemoveNPCQueue().push(actor);
      area.detach?.(actor);
    }
    boss.__dt2FinalWightActors = [];
    const owned = spawned.get(player);
    if (owned) owned.finalWightClones = [];
  }
  function startAssassinSmoke(player, boss, area) {
    if (boss.__dt2AssassinWhiteSmoke) return;
    const p = finalWightLocation(player), b = finalWightLocation(boss);
    if (!p || !b) return;
    // The white cloud marks the player's tile so they can lure the Assassin through it.
    const whiteTile = finalWightTile(area, p.x, p.y);
    // shortcut: Wiki says pink smoke heals the Assassin by about 25 HP only while it stands
    // in the cloud, but gives no placement/cadence capture; place it two clear tiles behind
    // the boss so a player can react before it heals, then calibrate from an OSRS capture.
    const pinkTile = assassinPinkSmokeTile(player, boss, area, whiteTile);
    if (!pinkTile) return;
    const pinkLocation = { x: pinkTile.getX(), y: pinkTile.getY() };
    const white = addFinalWightObject(player, area, FINAL_WIGHT_SMOKE_WHITE, whiteTile);
    const pink = addFinalWightObject(player, area, FINAL_WIGHT_SMOKE_PINK, pinkTile);
    boss.__dt2FinalWightObjects.push(white, pink);
    boss.__dt2AssassinWhiteSmoke = { x: p.x, y: p.y, until: 14 };
    boss.__dt2AssassinPinkSmoke = { ...pinkLocation, until: 14 };
    player.sendMessage("<col=e00a19>The cloud of smoke obscures your vision!"); // rsprox 1703 t17594
  }
  function assassinBottleVolley(player, boss, area) {
    const index = (boss.__dt2AssassinBottles ?? 0) + 1;
    boss.__dt2AssassinBottles = index;
    const loc = finalWightLocation(player);
    if (!loc) return;
    const tile = finalWightTile(area, loc.x, loc.y);
    finalWightGraphic(player, 2384, tile); // POISON_VIAL_LAUNCH_WIGHT
    if (index >= 3) boss.__dt2AssassinBottles = 0;
    boss.__dt2FinalWightPending.push({
      // processFinalWight decrements pending attacks later in this same tick.
      // Start at 3 so the player gets two full ticks after the warning.
      type: "assassin-vial", x: loc.x, y: loc.y, z: loc.z, due: 3,
      last: index >= 3,
    });
  }
  function spawnKetlaClones(player, boss, area) {
    if (boss.__dt2KetlaBatch) return;
    const b = finalWightLocation(boss);
    if (!b) return;
    // The Wiki documents four or five clones. Keep those positions where the
    // copied vault floor permits movement and a projectile line from Ketla;
    // shift a blocked point to the nearest clear tile in the same cover lane.
    // Exact offsets have not been confirmed against an OSRS capture.
    const preferred = [[b.x - 3, b.y], [b.x + 3, b.y], [b.x, b.y - 3], [b.x, b.y + 3]];
    if (Math.random() < 0.5) preferred.push([b.x + 3, b.y + 3]);
    const points = [], occupied = new Set();
    const addCandidate = (x, y) => {
      const key = `${x},${y}`;
      if (occupied.has(key)) return false;
      const tile = finalWightTile(area, x, y);
      if (!finalWightTileIsClear(area, tile) || !finalWightHasProjectileLine(area, boss, tile)) return false;
      occupied.add(key);
      points.push(tile);
      return true;
    };
    const nearby = (x, y, radius) => {
      const candidates = [];
      for (let dx = -radius; dx <= radius; dx++) {
        for (let dy = -radius; dy <= radius; dy++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== radius) continue;
          candidates.push([x + dx, y + dy]);
        }
      }
      return candidates;
    };
    for (const [x, y] of preferred) {
      let placed = false;
      for (let radius = 0; radius <= 2 && !placed; radius++) {
        for (const [candidateX, candidateY] of nearby(x, y, radius)) {
          if (addCandidate(candidateX, candidateY)) { placed = true; break; }
        }
      }
    }
    // Preserve the documented four/five actors if one preferred lane is
    // obstructed; use the nearest remaining clear tiles around the boss.
    for (let radius = 1; points.length < preferred.length && radius <= 5; radius++) {
      for (const [x, y] of nearby(b.x, b.y, radius)) {
        if (points.length >= preferred.length) break;
        addCandidate(x, y);
      }
    }
    const clones = points.map((tile) => {
      const clone = api.core.NPC.create(N.KETLA_THE_UNWORTHY_2, tile);
      if (!clone) return null;
      clone.setOwner?.(player);
      clone.setOwnerOnly?.(true);
      clone.__skipDefaultRespawn = true;
      clone.setMaxHitpoints?.(1);
      clone.setHitpoints?.(1);
      // Hold the cover tile: clones are aggressive ranged attackers and would chase the player off the line.
      clone.getMovementQueue?.()?.setBlockMovement?.(true);
      area.add(clone);
      api.core.World.getAddNPCQueue().push(clone);
      return clone;
    }).filter(Boolean);
    clones.forEach(clone => { clone.__dt2FinalWightClone = true; clone.__dt2KetlaClone = true; });
    // A new batch replaces the last one rather than piling up on the same tiles.
    const remove = api.core.World.getRemoveNPCQueue();
    for (const old of boss.__dt2FinalWightActors ?? []) {
      if (old?.__dt2KetlaClone && old.isRegistered?.() && !remove.includes(old)) remove.push(old);
    }
    boss.__dt2FinalWightActors = clones;
    const owned = spawned.get(player) ?? {};
    spawned.set(player, owned);
    owned.finalWightClones = [...(owned.finalWightClones ?? []).filter(actor => !actor.__dt2KetlaClone && actor.isRegistered?.() && actor.getHitpoints?.() > 0), ...clones];
    boss.__dt2KetlaBatch = { shots: 0, postCloneAutos: 0 };
  }
  function cloneBetween(boss, player, clone) {
    const b = finalWightLocation(boss), p = finalWightLocation(player), c = finalWightLocation(clone);
    if (!b || !p || !c) return false;
    const dx = p.x - b.x, dy = p.y - b.y;
    const length2 = dx * dx + dy * dy;
    if (length2 < 9) return false;
    const t = ((c.x - b.x) * dx + (c.y - b.y) * dy) / length2;
    if (t <= 0 || t >= 1) return false;
    const nearestX = b.x + t * dx, nearestY = b.y + t * dy;
    return Math.max(Math.abs(c.x - nearestX), Math.abs(c.y - nearestY)) <= 0.75;
  }
  function startKasondeShockwaves(player, boss, area) {
    const b = finalWightLocation(boss);
    if (!b) return;
    const waves = 1 + ((boss.__dt2KasondeShockwaveCount ?? 0) % 3);
    boss.__dt2KasondeShockwaveCount = (boss.__dt2KasondeShockwaveCount ?? 0) + 1;
    // The warning tick also reaches the countdown below.
    boss.__dt2KasondeShockwaves = { waves, due: 4, x: b.x, y: b.y };
    // rsprox 1703 t17808: the slam shakes the camera (types 0-2, amplitude 5) for three ticks.
    const camera = player.getPacketSender();
    for (const slot of [0, 1, 2]) CameraShake.send(camera, "combat", slot, 5, 0, 0);
    nextTicks(player, 3, () => camera.sendCameraReset?.());
    finalWightGraphic(player, 2315, finalWightTile(area, b.x, b.y)); // DT2_WIGHT_SLAM_IMPACT
  }
  function startKasondeVial(player, boss, area) {
    const p = finalWightLocation(player);
    if (!p) return;
    const tile = finalWightTile(area, p.x, p.y);
    finalWightGraphic(player, 2384, tile);
    const poolId = (boss.__dt2KasondePoolCount = (boss.__dt2KasondePoolCount ?? 0) + 1) % 2
      ? FINAL_WIGHT_KASONDE_POOL_ONE : FINAL_WIGHT_KASONDE_POOL_TWO;
    const pool = addFinalWightObject(player, area, poolId, tile);
    boss.__dt2FinalWightObjects.push(pool);
    (boss.__dt2KasondePools ??= []).push({ x: p.x, y: p.y, z: p.z, object: pool, createdAt: boss.__dt2FinalWightTicks });
    // The warning tick also reaches the countdown below.
    boss.__dt2KasondeVial = { x: p.x, y: p.y, z: p.z, due: 3 };
  }
  function startPerstenLightning(player, boss, area) {
    const p = finalWightLocation(player);
    if (!p) return;
    const hitCount = boss.getHitpoints?.() <= 50 ? 3 : boss.getHitpoints?.() <= 100 ? 2 : 1;
    const tiles = [];
    for (let index = 0; index < hitCount; index++) {
      const tile = finalWightTile(area, p.x + index - Math.floor(hitCount / 2), p.y);
      finalWightGraphic(player, 2545, tile); // DT2_WIGHT_LIGHTNING
      tiles.push({ x: tile.getX?.() ?? tile.x, y: tile.getY?.() ?? tile.y, z: tile.getZ?.() ?? tile.z ?? 0 });
    }
    // The warning tick also reaches the countdown below.
    boss.__dt2PerstenLightning = { tiles, due: 4 };
  }
  function spawnPerstenPortal(player, boss, area) {
    const portals = boss.__dt2PerstenPortals ?? [];
    boss.__dt2PerstenPortals = portals.filter(portal => portal.isRegistered?.() && portal.getHitpoints?.() > 0);
    if (boss.__dt2PerstenPortals.length >= 2) return;
    const x = 3296 + (boss.__dt2PerstenPortals.length ? 3 : -3);
    // Keep portals inside the arena: entrance 48892 clips the separate foyer.
    const portal = spawnFinalWightActor(player, area, FINAL_WIGHT_PORTAL, x, 6431, 30);
    if (!portal) return;
    portal.__dt2PerstenPortal = true;
    // The portal is an attackable objective, but it must not retaliate or chase its attacker.
    portal.setFlag?.("combat:no-retaliate", true);
    boss.__dt2FinalWightActors.push(portal);
    boss.__dt2PerstenPortals.push(portal);
    player.sendMessage("<col=e00a19>The wight summons a portal...</col>"); // rsprox 1703 t17881
  }
  function processFinalWight(player, area) {
    // shortcut: the OSRS Wiki documents each wight's attack sequence and effects,
    // but not the private timing constants. These combat-cycle intervals are an
    // inferred playable cadence and should be calibrated against a live capture.
    const boss = spawned.get(player)?.finalWight;
    if (!boss?.isRegistered?.() || boss.getHitpoints?.() <= 0 || boss.getOwner?.() !== player || boss.getArea?.() !== area) return;
    // Wight healing is scripted; keep the combat stopwatch fresh during the active trial.
    boss.getCombat?.().getLastAttack?.().reset?.();
    boss.__dt2FinalWightTicks = (boss.__dt2FinalWightTicks ?? 0) + 1;
    boss.__dt2FinalWightPending ??= [];
    if (boss.__dt2FinalWight === 0) {
      const smoke = boss.__dt2AssassinWhiteSmoke;
      const pink = boss.__dt2AssassinPinkSmoke;
      if (smoke) smoke.until--;
      if (pink) pink.until--;
      if (smoke && smoke.until <= 0) {
        boss.__dt2AssassinWhiteSmoke = null;
        const object = (boss.__dt2FinalWightObjects ?? []).shift();
        removeFinalWightObject(object);
      }
      if (pink && pink.until <= 0) {
        boss.__dt2AssassinPinkSmoke = null;
        const object = (boss.__dt2FinalWightObjects ?? []).shift();
        removeFinalWightObject(object);
      }
      // shortcut: the Wiki describes luring the Assassin through white smoke but does not
      // specify its exact effective radius. Keep the cache-backed cloud 1×1 and
      // treat its immediate edge as smoke so diagonal pathing does not skip it.
      if (boss.__dt2FinalWightTicks % 16 === 1) startAssassinSmoke(player, boss, area);
      if (boss.__dt2FinalWightTicks % 7 === 0) assassinBottleVolley(player, boss, area);
      for (const shot of boss.__dt2FinalWightPending) {
        shot.due--;
        if (shot.due > 0) continue;
        const p = finalWightLocation(player);
        if (p?.x === shot.x && p.y === shot.y && p.z === shot.z) {
          finalWightGraphic(player, 2539, finalWightTile(area, shot.x, shot.y));
          finalWightDamage(player, 30);
          // rsprox 1703 t17618: the line once, as the poison takes hold.
          if (!player.isPoisoned?.()) {
            player.setPoisonDamage?.(4);
            player.sendMessage("You have been poisoned!");
          }
        }
        if (shot.last) {
          boss.__dt2FinalWightNextRanged = true;
          const combat = boss.getCombat?.();
          combat?.setAttackDelay?.(0);
          if (combat && combat.getTarget?.() !== player) combat.attack(player);
        }
      }
      boss.__dt2FinalWightPending = boss.__dt2FinalWightPending.filter(shot => shot.due > 0);
      const p = finalWightLocation(player);
      // Wiki: only the pink smoke hurts; the white smoke is where the Assassin is lured.
      if (p && pink?.until > 0 && p.x === pink.x && p.y === pink.y) finalWightDamage(player, 10);
      const b = finalWightLocation(boss);
      if (pink?.until > 0 && b?.x === pink.x && b.y === pink.y) boss.setHitpoints?.(Math.min(boss.getMaxHitpoints?.() ?? 200, boss.getHitpoints() + 25));
    } else if (boss.__dt2FinalWight === 1) {
      const charge = boss.__dt2KetlaCharge;
      if (charge) {
        // Keep the ordinary target and attack interaction, but defer its next
        // ranged start until this scripted charged-shot window has resolved.
        boss.getCombat?.().setAttackDelay?.(1);
        charge.due--;
        if (charge.due <= 0) {
          const clone = (boss.__dt2FinalWightActors ?? []).find(actor => actor.isRegistered?.() && actor.getHitpoints?.() > 0 && cloneBetween(boss, player, actor));
          if (clone) {
            finalWightGraphic(player, 2546, clone.getLocation());
            const add = api.core.World.getAddNPCQueue();
            for (let index = add.indexOf(clone); index >= 0; index = add.indexOf(clone)) add.splice(index, 1);
            api.core.World.getRemoveNPCQueue().push(clone);
            clone.setHitpoints?.(0);
            area.detach?.(clone);
            boss.__dt2FinalWightActors = boss.__dt2FinalWightActors.filter(actor => actor !== clone);
          } else {
            const damage = Math.min(finalWightDamage(player, 40), Math.max(0, player.getHitpoints?.() ?? 40));
            // The OSRS Wiki notes that an unblocked charged shot heals Ketla by damage dealt.
            boss.setHitpoints?.(Math.min(boss.getMaxHitpoints?.() ?? 200, boss.getHitpoints() + damage));
          }
          boss.__dt2KetlaCharge = null;
          const batch = boss.__dt2KetlaBatch;
          if (batch && ++batch.shots < 2) beginKetlaChargedShot(player, boss, 4);
          else {
            boss.__dt2KetlaBatch = null;
            boss.__dt2KetlaAutosBeforeClones = 0;
          }
        }
      }
    } else if (boss.__dt2FinalWight === 2) {
      if (!boss.__dt2KasondeShockwaves && !boss.__dt2KasondeVial && boss.__dt2FinalWightTicks % 12 === 0) {
        if (boss.__dt2FinalWightTicks % 24 === 0) startKasondeShockwaves(player, boss, area);
        else startKasondeVial(player, boss, area);
      }
      if (boss.__dt2KasondeVial && --boss.__dt2KasondeVial.due <= 0) {
        const vial = boss.__dt2KasondeVial, p = finalWightLocation(player);
        finalWightGraphic(player, 2539, finalWightTile(area, vial.x, vial.y));
        if (p?.x === vial.x && p.y === vial.y && p.z === vial.z) {
          finalWightDamage(player, 32);
          boss.__dt2KasondePrayerDrain = { ticks: 20, firstDrain: false };
          boss.__dt2KasondePlayerPool = boss.__dt2KasondePools?.at(-1) ?? null;
          player.sendMessage("<col=ef0083>You have been corrupted!</col>"); // rsprox 1703 t17835
        }
        boss.__dt2KasondeVial = null;
      }
      if (boss.__dt2KasondeShockwaves) {
        const attack = boss.__dt2KasondeShockwaves;
        if (--attack.due <= 0) {
          const p = finalWightLocation(player);
          const distance = p ? Math.max(Math.abs(p.x - attack.x), Math.abs(p.y - attack.y)) : 99;
          if (distance > 2 && distance <= 7) finalWightDamage(player, 32);
          attack.waves--;
          if (attack.waves > 0) attack.due = 3;
          else boss.__dt2KasondeShockwaves = null;
        }
      }
      if (boss.__dt2KasondePrayerDrain?.ticks > 0) {
        const corruption = boss.__dt2KasondePrayerDrain;
        corruption.ticks--;
        if (!corruption.firstDrain && corruption.ticks <= 10) {
          corruption.firstDrain = true;
          const skills = player.getSkillManager?.();
          const prayer = skills?.getCurrentLevel?.(Skill.PRAYER) ?? 0;
          if (prayer > 0) skills.setCurrentLevel(Skill.PRAYER, Math.max(0, prayer - 2), true);
        } else if (corruption.ticks === 0) {
          const skills = player.getSkillManager?.();
          const prayer = skills?.getCurrentLevel?.(Skill.PRAYER) ?? 0;
          if (prayer > 0) skills.setCurrentLevel(Skill.PRAYER, Math.max(0, prayer - 4), true);
          boss.__dt2KasondePrayerDrain = null;
          player.getPacketSender().sendTypedMessage?.(105, "<col=ef0083>You are no longer afflicted with corruption.</col>");
        }
      }
      const playerTile = finalWightLocation(player);
      const currentPool = playerTile && (boss.__dt2KasondePools ?? []).find(pool => boss.__dt2FinalWightTicks > pool.createdAt
        && playerTile.x === pool.x && playerTile.y === pool.y && playerTile.z === pool.z);
      if (currentPool && boss.__dt2KasondePlayerPool !== currentPool) {
        finalWightDamage(player, 32);
        boss.__dt2KasondePlayerPool = currentPool;
      }
      if (!currentPool) boss.__dt2KasondePlayerPool = null;
    } else if (boss.__dt2FinalWight === 3) {
      if (boss.__dt2FinalWightTicks % 3 === 0) {
        for (const portal of boss.__dt2PerstenPortals ?? []) {
          if (!portal.isRegistered?.() || portal.getHitpoints?.() <= 0) continue;
          portal.__dt2LeechClock = (portal.__dt2LeechClock ?? 0) + 1;
          if (portal.__dt2LeechClock >= 8) {
            portal.__dt2LeechClock = 0;
            const loc = finalWightLocation(portal);
            // `loc` is already in the owner's translated instance coordinate space.
            const leechTile = loc && area.tile(loc.x - (area.getBaseX?.() ?? 0), loc.y + 1 - (area.getBaseY?.() ?? 0), 0);
            const leech = leechTile && spawnFinalWightActorAtTile(player, area, FINAL_WIGHT_PORTAL_LEECH, leechTile, 5);
            if (leech) {
              leech.__dt2WightLeech = true;
              boss.__dt2FinalWightActors.push(leech);
            }
          }
        }
      }
      if (boss.__dt2FinalWightTicks % 10 === 0) {
        startPerstenLightning(player, boss, area);
        if (boss.getHitpoints() <= 100 || boss.__dt2FinalWightTicks % 30 === 0) spawnPerstenPortal(player, boss, area);
      }
      const lightning = boss.__dt2PerstenLightning;
      if (lightning && --lightning.due <= 0) {
        const p = finalWightLocation(player);
        if (lightning.tiles.some(tile => p?.x === tile.x && p.y === tile.y && p.z === tile.z)) finalWightDamage(player, 30);
        boss.__dt2PerstenLightning = null;
      }
    }
  }
  function handleFinalWightHit({ npc, hit }) {
    const index = npc?.__dt2FinalWight;
    if (!Number.isInteger(index) || !hit) return;
    const attacker = hit.getAttacker?.();
    const player = npc.getOwner?.();
    if (attacker === player && index === 0) {
      const smoke = npc.__dt2AssassinWhiteSmoke;
      const pink = npc.__dt2AssassinPinkSmoke;
      const loc = finalWightLocation(npc);
      const inSmoke = smoke?.until > 0 && loc
        && Math.max(Math.abs(loc.x - smoke.x), Math.abs(loc.y - smoke.y)) <= 1;
      const inPinkSmoke = pink?.until > 0 && loc && loc.x === pink.x && loc.y === pink.y;
      if (!inSmoke || inPinkSmoke) {
        for (const damage of hit.getHits?.() ?? []) damage.setDamage(0);
        hit.updateTotalDamage?.();
        // rsprox 1703 t17585/t17622: about once per volley of hits, not every hit.
        const tick = npc.__dt2FinalWightTicks ?? 0;
        if (!Number.isInteger(npc.__dt2DodgeMessageTick) || tick - npc.__dt2DodgeMessageTick >= 10) {
          npc.__dt2DodgeMessageTick = tick;
          player.sendMessage?.("<col=6800bf>The wight easily dodges your attack. You'll need to obscure its vision somehow.");
        }
      }
    }
  }

  function startFinalWights(p) {
    if (p.getAttribute(FINAL_WIGHTS_COMPLETE)) return;
    p.setAttribute(FINAL_WIGHTS_STARTED, true);
    p.setAttribute(FINAL_WIGHT_INDEX, 0);
    const area = p.getAttribute(FINAL_ROOM);
    if (area instanceof FinalVaultArea && !area.isDestroyed()) p.moveTo(area.tile(FINAL_WIGHT_START[0] - 3264, FINAL_WIGHT_START[1] - 6400, 0));
    spawnFinalWight(p, 0);
    syncNativeProgress(p);
  }

  function setFinalAftermath(p, value) {
    if ((Number(p.getAttribute(FINAL_AFTERMATH_PROGRESS)) || 0) < value) p.setAttribute(FINAL_AFTERMATH_PROGRESS, value);
    syncNativeProgress(p);
  }
  function rewardFinalQuest(p) {
    if (quest.isComplete(p)) return;
    p.setAttribute(FINAL_WIGHTS_COMPLETE, true);
    const inventory = p.getInventory();
    const equipment = p.getEquipment();
    const ringSlot = api.core.Equipment.RING_SLOT;
    const wornVisibility = equipment.get(ringSlot)?.getId?.() === I.RING_OF_VISIBILITY;
    for (const container of [inventory, equipment]) {
      for (const id of [I.RING_OF_VISIBILITY, I.RING_OF_SHADOWS]) {
        if (container.getAmount(id) > 0) container.deleteNumber(id, container.getAmount(id));
      }
    }
    // rsprox 1703 gives ring_of_shadows_uncharged (28329).
    if (wornVisibility) equipment.set(ringSlot, new api.core.Item(I.RING_OF_SHADOWS_UNCHARGED_, 1)).refreshItems();
    else if ((inventory.getFreeSlots?.() ?? 1) > 0) inventory.adds(I.RING_OF_SHADOWS_UNCHARGED_, 1);
    else finale.markRingOwed(p); // a full pack: the Mysterious Bandit hands it over (Finale)
    // Wiki (Mysterious Bandit): lamps with no room at completion are claimed from him later
    // (dt2/Finale.DesertTreasureII.js keeps the count).
    let given = 0;
    for (let i = 0; i < 3; i++) {
      if ((inventory.getFreeSlots?.() ?? 0) > 0) { inventory.adds(I.ANCIENT_LAMP, 1); given++; }
    }
    finale.setLampsOwed(p, 3 - given);
    quest.complete(p);
  }

  const ruinsStarted = new WeakMap(); // player -> ticks the scene has gone without its chat
  const ruinsBlack = new WeakMap(); // player -> the mount of the scene's fade to black, for `reopen` if it ends before the fade-in tick
  const RUINS_QUIET_TICKS = 2;
  // The ruins cutscene's captured camera (rsprox 1703 [2044], [2052], [2058]): rates 232/100,
  // the arc and turn as the player backs away, and the shot that finds Kasonde.
  const RUINS_CAMERA_RATES = { rate: 232, rate2: 100 };
  function ruinsCamShot(p, [mx, my, mh], [lx, ly, lh]) {
    const sender = p.getPacketSender();
    sender.sendCameraMoveTo?.(mx, my, mh, RUINS_CAMERA_RATES);
    sender.sendCameraLookAt?.(lx, ly, lh, RUINS_CAMERA_RATES);
  }
  function endRuinsCamera(p) {
    setCutsceneInterface(p, false);
    p.getPacketSender().sendCameraReset?.();
  }
  /** The ruins, and the shut-in building beside them that the scene ends in. */
  const inBox = (at, [x0, y0, x1, y1]) => at?.getZ() === 0 && at.getX() >= x0 && at.getX() <= x1 && at.getY() >= y0 && at.getY() <= y1;
  const atRuins = (p) => inBox(p.getLocation?.(), [1189, 3392, 1201, 3398]);
  const inRuinsBuilding = (p) => inBox(p.getLocation?.(), [1191, 3402, 1196, 3411]);
  const ruinsScenePending = (p) => inChapter(p, "vardorvis") && Number(p.getAttribute(VARDORVIS_PROGRESS)) === 6
    && !p.getAttribute(STRANGLEWOOD_CITY_ENTERED);
  function enterStranglewoodRuins(p) {
    if (!inChapter(p, "vardorvis") || Number(p.getAttribute(VARDORVIS_PROGRESS)) !== 6
      || p.getAttribute(STRANGLEWOOD_CITY_ENTERED) || ruinsStarted.has(p) || p.getHitpoints?.() <= 0) return;
    ruinsStarted.set(p, 0);
    // A player walking in to attack something would keep pathing after it and walk out of the
    // scene (live moves them into a cutscene, rsprox 1703 [2043]): drop the target as well.
    p.getCombat?.().reset?.();
    p.setFollowing?.(null);
    p.setMobileInteraction?.(null);
    p.getMovementQueue?.().reset?.();
    // rsprox 1703 [2041-2045]: a fade out, the cutscene copy at +2 (cutscene_status, tabs and
    // minimap off), the camera over the Strangled at +3, and the fade back in at +4.
    ruinsBlack.set(p, ghorrock.fadeOut(p));
    nextTicks(p, 2, () => { if (inRuinsScene(p)) setCutsceneInterface(p, true); });
    nextTicks(p, 3, () => { if (inRuinsScene(p)) ruinsCamShot(p, [1204, 3395, 700], [1184, 3395, 100]); });
    nextTicks(p, 4, () => { if (inRuinsScene(p)) ghorrock.fadeIn(p); });
    // His variable hides him until the scene has ended (spawnSurfaceKasonde).
    spawnSurfaceKasonde(p)?.setNpcTransformationId?.(N.KASONDE);
    talk(p, N.KASONDE, "carnifex-maximus-vardorvis-entering-the-stranglewood-ruins");
  }
  const inRuinsScene = (p) => ruinsStarted.has(p) && ruinsScenePending(p);
  /** Live plays the scene in a copy (rsprox 1703 [2043]), where no Strangled can reach the player. */
  const ruinsCanAttack = (attacker, target) => ([attacker, target].some((mobile) => mobile?.isPlayer?.() && inRuinsScene(mobile)) ? false : undefined);
  function processRuinsScene(p) {
    // The death closed the chat, and nothing opens it again: the respawn point is no longer the ruins, which ends the scene.
    if (p.getHitpoints?.() <= 0) return;
    const pending = ruinsScenePending(p);
    if (!ruinsStarted.has(p)) {
      // A login after the hop over the barricade: nothing leads out of the building until the scene has ended.
      if (pending && inRuinsBuilding(p)) enterStranglewoodRuins(p);
      return;
    }
    if (!pending || !(atRuins(p) || inRuinsBuilding(p))) {
      ruinsStarted.delete(p);
      const owned = spawned.get(p);
      if (!pending) owned?.kasonde?.setNpcTransformationId?.(-1);
      else if (owned?.kasonde) {
        api.removeNpc(owned.kasonde);
        owned.kasonde = null;
      }
      endRuinsCamera(p);
      ghorrock.reopen(p, ruinsBlack.get(p)); // left before the scene's own fade-in tick: the screen opens all the same
      ruinsBlack.delete(p);
      return;
    }
    // Something other than the player's own clicks closed the chat (a random event's, say): the scene starts over.
    const quiet = p.getDialogueManager().isActive() ? 0 : ruinsStarted.get(p) + 1;
    ruinsStarted.set(p, quiet);
    if (quiet <= RUINS_QUIET_TICKS) return;
    endRuinsCamera(p);
    ruinsStarted.delete(p);
    enterStranglewoodRuins(p);
  }
  class StranglewoodRuinsArea extends api.core.Area {
    getName() { return "The Stranglewood"; }
    // The ruins are part of the forest: the infection HUD, closed while their cutscene plays (rsprox 1703 [2041]).
    postEnter(actor) {
      if (!actor.isPlayer()) return;
      const p = actor.getAsPlayer();
      enterStranglewoodRuins(p);
      infection.areaEnter(p, { hidden: ruinsScenePending(p), zone: "ruins" });
    }
    process(actor) {
      if (!actor.isPlayer()) return;
      enterStranglewoodRuins(actor.getAsPlayer());
      infection.process(actor.getAsPlayer());
    }
    canAttack(attacker, target) { return ruinsCanAttack(attacker, target); }
    postLeave(actor) {
      if (!actor.isPlayer()) return;
      infection.areaLeave(actor.getAsPlayer());
    }
  }

  /** The Mysterious Figure's temple: the cell, its passage and the altar. */
  function inFinalCell(location) {
    const x = location?.getX?.() ?? location?.x;
    const y = location?.getY?.() ?? location?.y;
    const z = location?.getZ?.() ?? location?.z ?? 0;
    return z === 0 && x >= 3082 && x <= 3122 && y >= 9243 && y <= 9271;
  }
  class FinalFigureCellArea extends api.core.Area {
    getName() { return "Mysterious Figure's Cell (Desert Treasure II)"; }
    canTeleport(player) {
      if (!inLastMedallionTrial(player) || (!player.getAttribute(FINAL_CELL_ACTIVE)
        && !player.getAttribute(FINAL_FIGURE_DEFEATED))
        || !inFinalCell(player?.getLocation?.())) return null;
      player.sendMessage("A strange magical force blocks your teleport."); // rsprox 1703 t16536
      return false;
    }
    process(actor) {
      if (!actor?.isPlayer?.()) return;
      const player = actor.getAsPlayer?.() ?? actor;
      if (inLastMedallionTrial(player) && player.getHitpoints?.() > 0
        && player.getAttribute(FINAL_CELL_ACTIVE) && player.getAttribute(FINAL_CELL_CHEST)
        && player.getAttribute(FINAL_FIGURE_STARTED) && !player.getAttribute(FINAL_FIGURE_DEFEATED)) {
        spawnFinalFigure(player);
      }
      processFinalFigureSpecial(player, spawned.get(player)?.finalFigure);
      ensureLastMedallionDrop(player);
      finale.processCell(player);
    }
    postLeave(actor) {
      if (!actor?.isPlayer?.()) return;
      const player = actor.getAsPlayer?.() ?? actor;
      dismissFinalFigure(player);
      finale.leaveCell(player);
    }
  }

  const BARRICADE_CROSS_TICKS = 2, BARRICADE_CROSS_ANIM = 839;
  const PICK_INGREDIENT_ANIM = 10094, PICK_INGREDIENT_SOUND = 2581, PICK_INGREDIENT_SOUND_DELAY = 15;
  const PICK_INGREDIENT_SOUND_TICKS = 1, PICK_INGREDIENT_TICKS = 2;
  // rsprox 1703 [2635]-[2637], [2684]-[2686], [2894]-[2896]: picking_low_short (10094) on the click's
  // tick, sound 2581 (delay 15) the next, and on the third the item, the ingredient's varbit
  // (dt2_stranglewood_ingredient_1 15136 = 2, _2 15137 = 1), dt2_stranglewood +2 and an objectbox.
  // `give` says whether the item comes (live gives a second herb while one is held, [2686]).
  function pickStranglewoodIngredient(p, key, itemId, text, give) {
    if (p.__dt2PickingIngredient) return;
    p.__dt2PickingIngredient = true;
    p.getMovementQueue?.().reset?.();
    p.performAnimation?.(new api.core.Animation(PICK_INGREDIENT_ANIM));
    const there = staying(p);
    nextTicks(p, PICK_INGREDIENT_SOUND_TICKS, () => ghorrock.sound(p, PICK_INGREDIENT_SOUND, PICK_INGREDIENT_SOUND_DELAY));
    nextTicks(p, PICK_INGREDIENT_TICKS, () => {
      p.__dt2PickingIngredient = false;
      if (!there()) return; // gone before they had it: it can still be picked
      if (give && p.getInventory().getFreeSlots() < 1) return;
      if (give) p.getInventory().adds(itemId, 1);
      finishStranglewoodPick(p, key, itemId, text);
    });
  }
  function finishStranglewoodPick(p, key, itemId, text) {
    p.setAttribute(key, true);
    // Wiki: "if you become fully infected, you will respawn near here" (rsprox 1703 [2674], [2919]).
    infection.setCheckpoint(p, key === STRANGLEWOOD_HERB_TAKEN ? "herb" : "berries");
    if (Number(p.getAttribute(VARDORVIS_PROGRESS)) === 11 && has(p, I.KORBAL_HERB) && has(p, I.ARGIAN_BERRIES)) p.setAttribute(VARDORVIS_PROGRESS, 12);
    syncNativeProgress(p);
    itemStatement(p, itemId, text);
  }
  function crossStranglewoodBarricade({ player: p, objectId, location }) {
    if (objectId !== STRANGLEWOOD_BARRICADE_LOC || location.x !== 1193 || location.y !== 3401) return false;
    if (!p.getAttribute(STRANGLEWOOD_CITY_ENTERED)) return false;
    // rsprox 1703: an exact move over the barricade, 1193,3400 <-> 1193,3402 in two ticks,
    // human_walk_style (839) facing the way across.
    const north = p.getLocation().getY() <= 3401;
    const { ForceMovement, ForceMovementTask, TaskManager, Location } = api.core;
    const start = new Location(1193, north ? 3400 : 3402, 0);
    p.getMovementQueue?.().reset?.();
    p.moveTo(start);
    TaskManager.submit(landing(new ForceMovementTask(p, BARRICADE_CROSS_TICKS, new ForceMovement(start.clone(), new Location(0, north ? 2 : -2, 0),
      0, BARRICADE_CROSS_TICKS * 30, north ? 0 : 2, BARRICADE_CROSS_ANIM)), p, onTheWay(p)));
    return true;
  }

  /**
   * Kasonde at the ruins, as live spawns him (rsprox 1703 [2074]): the cache shows 12400 as him while varbit 15125 is
   * 16 to 18 or 22 to 24, so not while he waits below or in the temple, and not once he is dead.
   */
  const SURFACE_KASONDE = 12400;
  function spawnSurfaceKasonde(p) {
    let owned = spawned.get(p);
    if (!owned) spawned.set(p, owned = {});
    if (owned.kasonde?.isRegistered?.()) return owned.kasonde;
    owned.kasonde = api.spawnNpc({ id: SURFACE_KASONDE, x: 1191, y: 3404, z: 0, wanderRadius: 0, owner: p, ownerOnly: true });
    return owned.kasonde;
  }

  /** The Entry: live's fade, then the instance and the defence (Hideout.DesertTreasureII.js). */
  function enterHideout(p) {
    return hideout.enter(p, () => buildHideout(p));
  }
  function buildHideout(p) {
    const current = p.getAttribute(ATTR_STRANGLEWOOD_HIDEOUT);
    if (current instanceof StranglewoodHideoutArea && !current.isDestroyed()) {
      current.enter(p);
      p.moveTo(current.tile(...hideout.PLAYER_TILE, 0));
      return current;
    }
    const area = new StranglewoodHideoutArea(p.getUsername?.(), p);
    area.enter(p);
    p.setAttribute(ATTR_STRANGLEWOOD_HIDEOUT, area);
    // rsprox 1703 [2104]: the player at 1184,9761, Kasonde (12257) at 1184,9762.
    p.moveTo(area.tile(...hideout.PLAYER_TILE, 0));
    hideout.setUp(p, area);
    if (Number(p.getAttribute(VARDORVIS_PROGRESS)) >= 9) {
      area.defended = true;
      area.remainingTicks = 0;
    }
    return area;
  }

  /** Out of a hideout that was held: 9, unless the chapter is already past it. */
  function finishHideout(p, area) {
    if (area.defended && (Number(p.getAttribute(VARDORVIS_PROGRESS)) || 0) < 9) p.setAttribute(VARDORVIS_PROGRESS, 9);
  }
  function leaveHideout(p) {
    const area = p.getAttribute(ATTR_STRANGLEWOOD_HIDEOUT);
    if (!(area instanceof StranglewoodHideoutArea) || area.isDestroyed()) return false;
    finishHideout(p, area);
    // rsprox 1703 [2519]: the detonator goes on the climb out; the hammer stays.
    const detonators = p.getInventory().getAmount(I.DETONATOR) || 0;
    if (detonators > 0) p.getInventory().deleteNumber(I.DETONATOR, detonators);
    area.leave(p, false);
    area.postLeave(p, false);
    area.destroy();
    p.setAttribute(ATTR_STRANGLEWOOD_HIDEOUT, null);
    // Live climbs out inside Kasonde's building, beside the Entry (rsprox 1703).
    p.moveTo(new api.core.Location(1191, 3410, 0));
    return true;
  }

  /** `screen`: the first entry's black (`ghorrock.blackout`). */
  function enterStranglewoodTemple(p, screen) {
    const current = p.getAttribute(ATTR_STRANGLEWOOD_TEMPLE);
    if (current instanceof StranglewoodTempleArea && !current.isDestroyed()) {
      current.enter(p);
      p.moveTo(current.tile(...stranglewood.TEMPLE_LANDING, 0));
      if ((Number(p.getAttribute(VARDORVIS_PROGRESS)) || 0) >= 13) spawnTempleKasonde(p, current);
      return current;
    }
    const area = new StranglewoodTempleArea(p.getUsername?.());
    area.enter(p);
    p.setAttribute(ATTR_STRANGLEWOOD_TEMPLE, area);
    p.moveTo(area.tile(...stranglewood.TEMPLE_LANDING, 0));
    const progress = Number(p.getAttribute(VARDORVIS_PROGRESS)) || 0;
    if (progress === 19) stranglewood.setTempleDoors(area, stranglewood.TEMPLE_DOORS.shut); // back in the fight: its own doors
    if (progress >= 13) {
      spawnTempleKasonde(p, area);
      return area;
    }
    // rsprox 1703 [3024-3027]: the first entry fades in on Kasonde trapped behind two Strangled.
    stranglewood.guardTemple(p, area);
    screen?.lift();
    return area;
  }

  /**
   * A new copy of the temple, as live rebuilds the region for Kasonde's cutscene and fight (rsprox 1703
   * [3974], [3999]): the player stands on the same tile in both, and the Large doors are shut with
   * no Open.
   */
  function copyStranglewoodTemple(p) {
    const owned = spawned.get(p);
    if (owned) for (const key of ["templeKasonde", "kasondeBoss", "kasondeInjured"]) owned[key] = null;
    leaveStranglewoodTemple(p);
    const area = new StranglewoodTempleArea(p.getUsername?.());
    area.enter(p);
    p.setAttribute(ATTR_STRANGLEWOOD_TEMPLE, area);
    stranglewood.setTempleDoors(area, stranglewood.TEMPLE_DOORS.shut);
    p.moveTo(area.tile(...stranglewood.TEMPLE_MEETING, 0));
    return area;
  }

  /** Out of the temple copy (its exit, an infection retreat). */
  function leaveStranglewoodTemple(p) {
    const area = p.getAttribute(ATTR_STRANGLEWOOD_TEMPLE);
    if (!(area instanceof StranglewoodTempleArea) || area.isDestroyed()) return false;
    area.leave(p, false);
    area.postLeave(p, false);
    area.destroy();
    p.setAttribute(ATTR_STRANGLEWOOD_TEMPLE, null);
    return true;
  }

  // The ritual site is the Vardorvis boss plugin's (Stranglewood.DesertTreasureII.js).
  function enterVardorvisArena(p) {
    return stranglewood.enterArena(p);
  }

  function enterScar(p) {
    const current = p.getAttribute(ATTR_SCAR_AREA);
    if (current instanceof ScarArea && !current.isDestroyed()) {
      current.enter(p);
      p.moveTo(current.tile(12, 35, 0));
      if (!p.getAttribute(SCAR_DEMONS_DEFEATED)) setScarVarbit(p, 6);
      if (p.getAttribute(SCAR_PERSTEN_TALKED)) revealScarMazeEntry(p, current);
      if (p.getAttribute(SCAR_PERSTEN_ROOM1_TALKED)) revealScarMazeTwoEntry(p, current);
      if (p.getAttribute(SCAR_BOAT_TRIED)) spawnScarPersten(p, current);
      if (!p.getAttribute(SCAR_DEMONS_DEFEATED)) spawnScarDemons(p, current);
      return current;
    }
    const area = new ScarArea(p.getUsername?.());
    area.enter(p);
    p.setAttribute(ATTR_SCAR_AREA, area);
    if (!p.getAttribute(SCAR_DEMONS_DEFEATED)) setScarVarbit(p, 6);
    // rsprox 1703:93045: the rift lands 2012,6435.
    p.moveTo(area.tile(12, 35, 0));
    if (p.getAttribute(SCAR_PERSTEN_TALKED)) revealScarMazeEntry(p, area);
    if (p.getAttribute(SCAR_PERSTEN_ROOM1_TALKED)) revealScarMazeTwoEntry(p, area);
    if (p.getAttribute(SCAR_BOAT_TRIED)) spawnScarPersten(p, area);
    if (!p.getAttribute(SCAR_DEMONS_DEFEATED)) spawnScarDemons(p, area);
    return area;
  }

  /** The player's own copy of the Scar camp, if they are in it. */
  function scarCampOf(p) {
    const area = p?.getAttribute(ATTR_SCAR_AREA);
    return area instanceof ScarArea && !area.isDestroyed() && p.getPrivateArea?.() === area ? area : null;
  }

  /** "desert-treasure-ii:scar-camp" { player, base }: how far the player's copy of the camp lies from the real one. */
  function answerScarCamp(request) {
    const area = scarCampOf(request.player);
    if (area) request.base = { x: area.getBaseX() - 2000, y: area.getBaseY() - 6400 };
  }

  /** "desert-treasure-ii:leave-scar-camp" { player, to }: out of the copy to a world tile (the essence mine). */
  function leaveScarCamp({ player: p, to }) {
    const area = scarCampOf(p);
    if (!area) return;
    area.leave(p, false);
    area.postLeave(p, false);
    area.destroy();
    p.setAttribute(ATTR_SCAR_AREA, null);
    const owned = spawned.get(p);
    if (owned) for (const key of ["scarPersten", "scarEnemies"]) owned[key] = null;
    p.moveTo(to);
  }

  /** "desert-treasure-ii:enter-scar-camp" { player, tile, handled }: back from the mine, while the chapter is open. */
  function returnToScarCamp(request) {
    const { player: p, tile } = request;
    if (!inChapter(p, "leviathan") || !p.getAttribute(SCAR_PERSTEN_ROOM3_TALKED)) return;
    request.handled = true;
    p.moveTo(enterScar(p).tile(tile[0] - 2000, tile[1] - 6400, 0));
  }

  /** `boss: false` while the reveal plays over the lair; it lays the boss down as it ends. */
  function enterLeviathanArea(p, { boss = true } = {}) {
    let area = p.getAttribute(ATTR_LEVIATHAN_AREA);
    if (!(area instanceof LeviathanArea) || area.isDestroyed()) {
      area = new LeviathanArea(p.getUsername?.(), p);
      area.enter(p);
      p.setAttribute(ATTR_LEVIATHAN_AREA, area);
    } else area.enter(p);
    // rsprox 1703:153488: the island rowboat is the Escape boat until the kill, inert after it.
    scarLive.setLairBoat(area, !!p.getAttribute(SCAR_LEVIATHAN_KILLED));
    // rsprox 1703:153662: the boss already lies on 2078,6369 as the lair loads; the brain holds wake it.
    if (boss) spawnRestingLeviathan(p, area);
    // rsprox 1703: the boat lands at 2067,6370.
    p.moveTo(area.tile(11, 34, 0));
    // rsprox 1703: 40 as the boss intro starts.
    if (!p.getAttribute(SCAR_LEVIATHAN_KILLED) && !chapterBossStarted(p, "leviathan")) markBossStarted(p, "leviathan");
    setScarVarbit(p, Math.max(scarProgress(p), CHAPTERS.leviathan.boss));
    if (p.getAttribute(SCAR_LEVIATHAN_KILLED)) {
      if (p.getAttribute(SCAR_SHIP_REACHED) || p.getAttribute(SCAR_PERSTEN_LEFT_SHIP)) p.moveTo(area.tile(42, 46, 0));
      else p.moveTo(area.tile(36, 44, 0));
      if (p.getAttribute(SCAR_SHIP_REACHED) && !p.getAttribute(SCAR_PERSTEN_LEFT_SHIP)) spawnScarPerstenAtShip(p, area);
    }
    return area;
  }
  function spawnRestingLeviathan(p, area) {
    if (p.getAttribute(SCAR_LEVIATHAN_KILLED) || !(area instanceof LeviathanArea) || area.isDestroyed()) return null;
    let owned = spawned.get(p);
    if (!owned) spawned.set(p, owned = {});
    if (owned.leviathan && area.entities.includes(owned.leviathan)) return owned.leviathan;
    const boss = owned.leviathan = scarLive.spawnRestingLeviathan(p, area, N.THE_LEVIATHAN_2);
    // The fight is the Leviathan plugin's own, with the quest's numbers; the kill stays the quest's.
    api.emitCustomEvent("leviathan:quest-enter", { player: p, area, boss });
    return boss;
  }
  /** Escape / Quick-escape on the lair's rowboat (49215): back to the Scar camp's boat (inferred, not in 1703). */
  function leaveLeviathanLair(p) {
    const area = p.getAttribute(ATTR_LEVIATHAN_AREA);
    if (!(area instanceof LeviathanArea) || area.isDestroyed() || p.getAttribute(SCAR_LEVIATHAN_KILLED)) return;
    const owned = spawned.get(p);
    if (owned) owned.leviathan = null;
    if (p.getAttribute(ATTR)?.__dt2Leviathan) p.setAttribute(ATTR, null);
    area.leave?.(p, false);
    area.destroy();
    p.setAttribute(ATTR_LEVIATHAN_AREA, null);
    const camp = enterScar(p);
    p.moveTo(camp.tile(63, 35, 0));
  }

  function enterSucellusArea(p, atBossGate = true) {
    let area = p.getAttribute(SUCELLUS_AREA);
    if (!(area instanceof SucellusArea) || area.isDestroyed()) {
      area = new SucellusArea(p.getUsername?.(), p);
      area.enter(p);
      p.setAttribute(SUCELLUS_AREA, area);
      if (!Number.isFinite(Number(p.getAttribute(SUCELLUS_POISONS)))) p.setAttribute(SUCELLUS_POISONS, 0);
      const interruptedAttempt = p.getAttribute(SUCELLUS_ENCOUNTER_STARTED)
        || ((Number(p.getAttribute(SUCELLUS_POISONS)) || 0) > 0 && !has(p, I.ARDER_MUSCA_POISON));
      if (interruptedAttempt && !p.getAttribute(SUCELLUS_DEFEATED)) {
        // The encounter NPC and its poison bar live only in the private area. If that area is
        // rebuilt after logout/server restart, the Duke is asleep again with an empty bar.
        p.setAttribute(SUCELLUS_POISONS, 0);
        p.setAttribute(SUCELLUS_ENCOUNTER_STARTED, false);
      }
    } else area.enter(p);
    p.moveTo(atBossGate ? area.tile(...SUCELLUS_ARENA_ARRIVAL) : area.tile(...SUCELLUS_PRISON_ARRIVAL));
    if (atBossGate) startSucellusArena(p, area);
    return area;
  }

  /** The asylum's supplies and the sleeping Duke, through the boss plugin's preparation (Ghorrock module). */
  function startSucellusArena(p, area) {
    if (!area.arena || area.arena.ended) area.arena = ghorrock.startArena(p, area);
    const arena = area.arena;
    arena.widenView();
    const boss = spawnBoss(p, "sucellus");
    if (!boss) return arena;
    arena.boss = boss;
    arena.onWake = () => wakeSucellus(p, boss);
    if (p.getAttribute(SUCELLUS_ENCOUNTER_STARTED)) {
      arena.meter = DUKE.normal.meter;
      if (!arena.fight.active) ghorrock.wakeArena(arena, false);
      wakeSucellus(p, boss, false);
    } else {
      // The sleeping Duke's poison bar (varp 1683 = 12194, 200 wide; 1703, 209073).
      api.emitCustomEvent("boss-hud:show", { player: p, npcId: N.DUKE_SUCELLUS_6, current: arena.meter, maximum: DUKE.normal.meter });
    }
    return arena;
  }

  /** A boss's bar goes at once with a player who leaves its room; another boss's stays. */
  function dropBossBar(p, ...npcIds) {
    for (const npcId of npcIds) api.emitCustomEvent("boss-hud:hide", { player: p, npcId, fade: false, afterTicks: 0 });
  }

  /** rsprox 1703: his bar shows 360 of 360 as he wakes [10935], and every hit goes down from there to 0 [11230]. The Wiki's quest form has 330. */
  const DUKE_HITPOINTS = 360;

  /** "Duke Sucellus awakens...": anim 10179, 12195, the HP bar (1703, 219579). */
  function wakeSucellus(p, boss, animate = true) {
    p.setAttribute(SUCELLUS_ENCOUNTER_STARTED, true);
    p.setAttribute(SUCELLUS_POISONS, 2);
    boss.__dt2SucellusAwake = true;
    boss.setScriptedMovement?.(false);
    boss.setNpcTransformationId?.(N.DUKE_SUCELLUS_7);
    boss.setDisplayedHealth?.(null);
    if (animate) boss.performAnimation?.(new api.core.Animation(DUKE.animations.wake));
    api.emitCustomEvent("boss-hud:show", { player: p, npcId: N.DUKE_SUCELLUS_7, current: boss.getHitpoints?.() ?? DUKE_HITPOINTS, maximum: DUKE_HITPOINTS });
    boss.getCombat?.()?.attack?.(p);
  }

  /**
   * 49513 once Malleta has agreed (1703, 172238-172410): a fade, the first time the "Ghorrock Prison" title, and under it 6
   * (dt2 +2) and the prison floor; the guard is waiting a few steps north. The fade runs from Ghorrock's 200 tint, and the
   * black lifts back to it. A way back in has no title: the four recorded are after the quest (rsprox 91 [10526], 1751 [3759],
   * 1827 [1225], 3285 [19761]), when the door leads to the asylum, which has no tint; that it is the same during it is ours.
   */
  const GHORROCK_FADE_OPACITY = 200;
  function enterGhorrockPrison(p) {
    const title = p.getAttribute(SUCELLUS_PRISON_ENTERED) ? null : "Ghorrock Prison";
    startRide(p, { title, from: GHORROCK_FADE_OPACITY, to: p.getAttribute(SUCELLUS_DEFEATED) ? 255 : GHORROCK_FADE_OPACITY, land: () => {
      p.setAttribute(SUCELLUS_PRISON_ENTERED, true);
      // Out of the cell already: back to where the player got to, as a login at the door goes. The guard and the
      // cell are behind them, and the cell's own way out no longer answers.
      if (p.getAttribute(SUCELLUS_CELL_ESCAPED) || p.getAttribute(SUCELLUS_DEFEATED)) {
        returnStrandedGear(p);
        resumeSucellusPrison(p);
      } else {
        p.setAttribute(SUCELLUS_CELL_ENTERED, false);
        p.setAttribute(SUCELLUS_CELL_PROGRESS, 0);
        setPursuerChecker(p, 3);
        enterSucellusArea(p, false);
      }
      syncNativeProgress(p);
    } });
  }

  /** The prison again for a player out of the cell: their last place in it, or the asylum's gate once the Duke is dead. */
  function resumeSucellusPrison(p) {
    const area = enterSucellusArea(p, false);
    if (!p.getAttribute(SUCELLUS_DEFEATED)) {
      p.moveTo(restoredSucellusPrisonTile(p, area) ?? area.tile(...SUCELLUS_ESCAPE_TILE));
      api.emitCustomEvent("dt2:sucellus-prison-resume", { player: p, area });
      return;
    }
    p.moveTo(area.tile(...SUCELLUS_ARENA_ARRIVAL));
    if (p.getAttribute(SUCELLUS_WEST_ROOM) && !p.getAttribute(SUCELLUS_WEST_ASSASSIN_TALKED)) {
      spawnSucellusWestAssassin(p, area);
    }
  }

  /**
   * The guard's ambush (1703, 172828-173026): spotanim 2286 with sounds 4260 and 122, a white
   * flash, and the cell with the player's belongings gone and 8. No message. The flash runs from
   * Ghorrock's 200 tint to white (9034), white turns to black (9036), and the black lifts back to
   * 200 over 80 cycles nine ticks later (9045).
   */
  const KNOCKOUT_FADE = { overlay: 174, script: 948, flashCycles: 30, liftAfter: 9, liftCycles: 80 };
  function knockOutInGhorrock(p, area) {
    area.knockout = true;
    const stillComing = onTheWay(p);
    p.getMovementQueue?.().reset?.();
    p.performGraphic?.(new api.core.Graphic(2286, 0, 110));
    ghorrock.sound(p, 4260);
    ghorrock.sound(p, 122, 30);
    nextTicks(p, 1, () => {
      // Teleported out or dead meanwhile: nothing is taken from them and nothing moves them; the ambush comes again.
      if (!stillComing()) return void (area.knockout = false);
      // Whatever is there: the prison's dusk has the overlay until the flash.
      const screen = sceneLayers(p, ghorrock.fadeOut(p, ghorrock.WHITE_FLASH, KNOCKOUT_FADE.flashCycles, GHORROCK_FADE_OPACITY));
      const reopen = () => ghorrock.reopen(p, screen.black(), 0, KNOCKOUT_FADE.liftCycles, GHORROCK_FADE_OPACITY);
      nextTicks(p, 2, () => {
        area.knockout = false;
        if (!stillComing()) return reopen();
        storeSucellusPrisonGear(p);
        p.setAttribute(SUCELLUS_CELL_ENTERED, true);
        p.setAttribute(SUCELLUS_CELL_PROGRESS, 0);
        p.moveTo(area.tile(...SUCELLUS_CELL_LANDING));
        syncNativeProgress(p);
        const inCell = onTheWay(p); // asked anew: the ambush's own move is not the player leaving
        // White to black, held: the overlay stays up until the lift.
        screen.darken(() => p.getPacketSender().mountSubInterface(OVERLAY_ATMOSPHERE, KNOCKOUT_FADE.overlay, 1, { postScripts: [{
          scriptId: KNOCKOUT_FADE.script, args: [ghorrock.WHITE_FLASH, 0, 0, 0, KNOCKOUT_FADE.flashCycles] }] }));
        nextTicks(p, KNOCKOUT_FADE.liftAfter, () => {
          if (!inCell()) return reopen();
          screen.show(() => ghorrock.fadeIn(p, 0, KNOCKOUT_FADE.liftCycles, GHORROCK_FADE_OPACITY));
        });
      });
    });
  }

  const CELL_WALL = [3040, 6370, 0], CELL_SKELETON = [3042, 6369, 0], CELL_BUCKET = [3039, 6367, 0], CELL_BED = [3041, 6367, 0];
  /** The same bed in the prison block's copy of the cell, which the player walks out of. */
  const PRISON_BED = [2924, 6374, 2];
  const CELL_DOOR = [2921, 6375, 2];
  const atCellTile = (tile, [x, y, z]) => tile.x === x && tile.y === y && tile.z === z;
  /**
   * The cell's letter, knife, chisel and lockpick can each be destroyed ("You might be able to reobtain it nearby."), and
   * nothing else opens the way out, so each is found again where it came from.
   */
  const cellItemLost = (p, item) => !ownsAnywhere(api, p, item);
  /** The transcript's "Reclaiming the lockpick": beneath the slab again. */
  function reclaimLockpick(p) {
    if (p.getInventory().getFreeSlots() < 1) statement(p, "You don't have enough inventory space to do that.");
    else talk(p, N.ASSASSIN_7, "duke-sucellus-of-the-sixth-legion-reclaiming-the-lockpick");
  }
  const knifeLost = (p) => !p.getAttribute(SUCELLUS_KNIFE_PASSED) && cellItemLost(p, I.KNIFE_5);
  /** The cell, driven from the wall's op1 as live does (1703, 173119-174224). */
  function cellObjectInteraction(p, visibleId, objectId, tile, progress) {
    const voice = (variant) => talk(p, N.ASSASSIN_7, `duke-sucellus-of-the-sixth-legion-${variant}`);
    if (visibleId === 49099 && atCellTile(tile, CELL_WALL)) {
      if (progress === 0) {
        p.setAttribute(SUCELLUS_CELL_PROGRESS, 1);
        syncNativeProgress(p);
        voice("inspecting-the-wall-in-the-prison-cell");
      } else if (progress <= 3) voice("inspecting-the-wall-in-the-prison-cell-talking-to-the-voice-again");
      else if (progress === 4 && p.getAttribute(SUCELLUS_KNIFE_PASSED)) voice("talking-to-the-mysterious-voice-after-getting-a-knife-reclaiming-the-chisel");
      else if (progress === 5 && cellItemLost(p, I.CHISEL_5)) voice("talking-to-the-mysterious-voice-after-getting-a-knife-reclaiming-the-chisel");
      else if (progress === 4 && has(p, I.KNIFE_5)) voice("talking-to-the-mysterious-voice-after-getting-a-knife");
      else if (progress >= 5) voice("talking-to-the-mysterious-voice-after-getting-a-lockpick");
      else return false;
      return true;
    }
    // "You search the skeleton and find an old letter.": an objectbox and sound 2582 (173570-173584).
    if (visibleId === 49094 && atCellTile(tile, CELL_SKELETON) && (progress === 1 || progress > 1 && cellItemLost(p, I.PRISONERS_LETTER))) {
      if (!has(p, I.PRISONERS_LETTER)) p.getInventory().adds(I.PRISONERS_LETTER, 1);
      p.setAttribute(SUCELLUS_CELL_PROGRESS, Math.max(2, progress));
      ghorrock.sound(p, 2582);
      itemStatement(p, I.PRISONERS_LETTER, "You search the skeleton and find an old letter.");
      return true;
    }
    if (visibleId === 49095 && atCellTile(tile, CELL_BUCKET) && progress >= 3) {
      voice("inspecting-the-wall-in-the-prison-cell-searching-the-bucket");
      return true;
    }
    if (objectId === 49514 && atCellTile(tile, CELL_BED)) {
      if (progress === 5 && has(p, I.CHISEL_5)) voice("searching-the-bed-with-a-chisel");
      else if (progress === 4 && has(p, I.KNIFE_5)) voice("searching-the-bed-with-a-knife");
      else if (progress === 6 && cellItemLost(p, I.LOCKPICK_4)) reclaimLockpick(p);
      else return false;
      return true;
    }
    return false;
  }

  /** The cell's hand-outs are objectboxes in 1703 (the transcript writes them as messages). */
  function handleSucellusCellBox(event) {
    const p = event?.player;
    if (event?.kind !== "message" || !inChapter(p, "sucellus") || !p.getAttribute(SUCELLUS_CELL_ENTERED)) return;
    const progress = Number(p.getAttribute(SUCELLUS_CELL_PROGRESS)) || 0;
    const box = (item) => { event.box = { items: [item] }; };
    switch (event.stepId) {
      case "8lRfjA": // the bucket's knife (173695-173710): 12 stays.
        if (progress !== 3 && !(progress === 4 && knifeLost(p))) return;
        box(I.KNIFE_5);
        ghorrock.sound(p, 2582);
        if (!has(p, I.KNIFE_5)) p.getInventory().adds(I.KNIFE_5, 1);
        p.setAttribute(SUCELLUS_CELL_PROGRESS, 4);
        return;
      case "KHyQo2": // the knife through the wall: 14 (173889).
        if (progress !== 4) return;
        box(I.KNIFE_5);
        p.getInventory().deleteNumber(I.KNIFE_5, 1);
        p.setAttribute(SUCELLUS_KNIFE_PASSED, true);
        syncNativeProgress(p);
        return;
      case "gmAlPH": // the chisel back: 16 (173962).
      case "395n1C":
        if (progress !== 5 && (progress !== 4 || !p.getAttribute(SUCELLUS_KNIFE_PASSED))) return;
        box(I.CHISEL_5);
        if (!has(p, I.CHISEL_5)) p.getInventory().adds(I.CHISEL_5, 1);
        p.setAttribute(SUCELLUS_CELL_PROGRESS, 5);
        p.setAttribute(SUCELLUS_KNIFE_PASSED, null);
        syncNativeProgress(p);
        return;
      case "iIuq4R": // the bed's lockpick, sounds 86 and 2383: 18 (174046).
        if (progress !== 5) return;
        box(I.LOCKPICK_4);
        ghorrock.sound(p, 86);
        ghorrock.sound(p, 2383, 35);
        p.getInventory().deleteNumber(I.CHISEL_5, 1);
        if (!has(p, I.LOCKPICK_4)) p.getInventory().adds(I.LOCKPICK_4, 1);
        p.setAttribute(SUCELLUS_CELL_PROGRESS, 6);
        syncNativeProgress(p);
        return;
      case "t2Qh_v": // "You search beneath the slab you moved and find a lockpick."
        if (progress < 6) return;
        box(I.LOCKPICK_4);
        if (!has(p, I.LOCKPICK_4)) p.getInventory().adds(I.LOCKPICK_4, 1);
        return;
      case "OcR2ZV": // "The assassin gives you a lockpick.": 22 once it is continued (175571-175689).
        if (!p.getAttribute(SUCELLUS_CELL_ESCAPED)) return;
        if (!has(p, I.LOCKPICK_4) && p.getInventory().getFreeSlots() < 1) {
          // He keeps it, and 22 waits with it: his talk starts again once there is room.
          event.handled = true;
          event.end = true;
          p.sendMessage("You don't have enough inventory space.");
          return;
        }
        box(I.LOCKPICK_4);
        event.after = () => {
          if (!has(p, I.LOCKPICK_4)) p.getInventory().adds(I.LOCKPICK_4, 1);
          if (!(Number(p.getAttribute(SUCELLUS_PRISON_PROGRESS)) > 22)) p.setAttribute(SUCELLUS_PRISON_PROGRESS, 22);
          syncNativeProgress(p);
        };
        return;
      default:
    }
  }
  /** "The assassin disappears." (175696-175722): anim 9854, sound 6646, sound 1930 and anim 9960. */
  function handleSucellusAssassinLeaves(event) {
    const p = event?.player;
    if (event?.stepId !== "uEKwSO" || !inChapter(p, "sucellus") || !p.getAttribute(SUCELLUS_CELL_ESCAPED)) return;
    const npc = spawned.get(p)?.sucellusAssassin;
    npc?.performAnimation?.(new api.core.Animation(9854));
    ghorrock.sound(p, 6646);
    ghorrock.sound(p, 1930, 10);
    npc?.performAnimation?.(new api.core.Animation(9960));
  }

  /**
   * The escape (1703, 174224-174591): a fade with 20, the lockpick gone, the player east of the
   * cell door with the Assassin west of it, sound 2419, then the door opens and they walk out.
   */
  function escapeSucellusCell(p) {
    const area = p.getAttribute(SUCELLUS_AREA);
    if (!(area instanceof SucellusArea) || area.isDestroyed() || p.getAttribute(SUCELLUS_CELL_ESCAPED)) return;
    const stillComing = onTheWay(p);
    const screen = ghorrock.blackout(p, 0, 50, GHORROCK_FADE_OPACITY); // 1703 174187, 174553: 200 both ways
    nextTicks(p, 3, () => {
      // Teleported out or dead meanwhile: the escape isn't made, the cell's way out answers again, and the screen opens.
      if (!stillComing()) return screen.lift(false);
      p.getInventory().deleteNumber(I.LOCKPICK_4, p.getInventory().getAmount(I.LOCKPICK_4));
      p.setAttribute(SUCELLUS_CELL_PROGRESS, 7);
      p.setAttribute(SUCELLUS_CELL_ESCAPED, true);
      p.moveTo(area.tile(CELL_DOOR[0] + 2 - 2872, CELL_DOOR[1] - 6336, 2));
      const atDoor = staying(p); // asked anew: the escape's own move is not the player leaving
      spawnSucellusCellAssassin(p, area);
      syncNativeProgress(p);
      ghorrock.sound(p, 2419);
      nextTicks(p, 2, () => {
        screen.lift(atDoor());
        if (!atDoor()) return; // the Assassin tells them the rest when they are back
        const at = area.tile(CELL_DOOR[0] - 2872, CELL_DOOR[1] - 6336, 2);
        // The door is the instance's copied map loc, which ObjectManager.objectsAt (runtime locs only)
        // never returns; MapObjects.getObjectsAt reads the area's template locs.
        const door = api.core.MapObjects.getObjectsAt(at, area).find(object => object.getId() === 49120);
        const out = door ? ghorrock.passGate(p, area, door) : null;
        // 1703 [9101-9103]: the player walks out through the door and the Assassin speaks once they
        // are through; starting the chat earlier would cancel the walk and leave them in the cell.
        const speak = (left) => nextTicks(p, 1, () => {
          if (!atDoor()) return;
          const here = p.getLocation();
          if (out && left > 0 && (here.getX() !== out.getX() || here.getY() !== out.getY())) return speak(left - 1);
          talk(p, N.ASSASSIN_7, "duke-sucellus-of-the-sixth-legion-escaping-the-prison-cell");
        });
        speak(4);
      });
    });
  }

  function setPursuerChecker(p, value) {
    p.setAttribute(SUCELLUS_PURSUER_CHECKER, value);
    p.getPacketSender().sendVarbit(PURSUER_CHECKER_VARBIT, value);
  }
  /** 15161 counts up every 110 ticks to 10 while the medallion is still to be found (1703). */
  function processPursuerChecker(p, cycle) {
    const value = Number(p.getAttribute(SUCELLUS_PURSUER_CHECKER)) || 0;
    if (!value || value >= 10 || chapterFound(p, "sucellus")) return;
    const area = p.getAttribute(SUCELLUS_AREA);
    area.pursuerCheckerAt ??= cycle + 110;
    if (cycle < area.pursuerCheckerAt) return;
    area.pursuerCheckerAt = cycle + 110;
    setPursuerChecker(p, value + 1);
  }

  /**
   * 49138 (1703 [10422-10465]): the asylum cutscene. A fade, the copy with the player at
   * 3039,6448 and the Duke (12193) at 3036,6452, the pan north over him (moveto 3036,6437 at
   * 850, glide to 3035,6447 over 500 cycles), a fade, the second shot (3039,6434 at 400) and
   * the sleeping Duke (12198, spotanims 2431/2432 with sound 3052) under the "Duke Sucellus"
   * title, then a fade back to the gate tile (3039,6433) with the camera reset and Eye See You
   * (dt2 +2) as the arena starts. Ticks are from the gate click ([10422] is the fade out).
   */
  const ASYLUM_VIEW = [3039, 6448], ASYLUM_DUKE = [3036, 6452], ASYLUM_SLEEPING = [3035, 6441];
  function enterSucellusAsylum(p) {
    const area = p.getAttribute(SUCELLUS_AREA);
    if (!(area instanceof SucellusArea) || area.isDestroyed() || area.enteringAsylum) return;
    area.enteringAsylum = true;
    let stillComing = onTheWay(p);
    p.getMovementQueue?.().reset?.();
    const screen = sceneLayers(p, ghorrock.fadeOut(p));
    const sender = () => p.getPacketSender();
    const tile4 = ([x, y]) => area.tile(x - 2872, y - 6336, 0);
    const xy = ([x, y]) => { const t = tile4([x, y]); return [t.getX?.() ?? t.x, t.getY?.() ?? t.y]; };
    const rates = { rate: 232, rate2: 100 };
    const spawnSceneNpc = (id, at) => {
      const npc = api.core.NPC.create(id, tile4(at));
      npc.setOwner?.(p);
      npc.setOwnerOnly?.(true);
      npc.__skipDefaultRespawn = true;
      area.add(npc);
      api.core.World.getAddNPCQueue().push(npc);
      return npc;
    };
    const sceneNpcs = [];
    let over = false, handed = false;
    const cleanup = () => {
      for (const npc of sceneNpcs.splice(0)) if (npc?.isRegistered?.()) api.removeNpc?.(npc);
      area.enteringAsylum = false;
      setCutsceneInterface(p, false);
      sender().sendCameraReset?.();
    };
    const step = (ticks, action) => nextTicks(p, ticks, () => {
      if (over && !handed) return;
      // Teleported out or dead meanwhile: nothing more moves them, the gate plays the scene
      // again, and the screen opens with their camera and tabs back.
      if (!stillComing()) { over = true; handed = false; cleanup(); return screen.lift(() => ghorrock.fadeIn(p), false); }
      action();
    });
    // Asked every tick, so whoever teleports out, is taken elsewhere or dies has their screen, minimap, camera and feet
    // back at once, not only at the scene's next captured step.
    const watch = () => step(1, watch);
    watch();
    step(2, () => {
      setCutsceneInterface(p, true);
      sender().sendSong?.(DUKE.music.asylum);
      p.moveTo(tile4(ASYLUM_VIEW));
      stillComing = onTheWay(p); // asked anew: the scene's own move (serial) is not the player leaving
      const duke = spawnSceneNpc(12193, ASYLUM_DUKE);
      duke.setPositionToFace?.(tile4(ASYLUM_VIEW));
      sceneNpcs.push(duke);
    });
    step(3, () => {
      screen.lift(() => ghorrock.fadeIn(p));
      const [mx, my] = xy([3036, 6437]);
      sender().sendCameraMoveTo?.(mx, my, 850, rates);
      const [lx, ly] = xy([3034, 6438]);
      sender().sendCameraRotateToCoordinate?.(lx, ly, 849, 1, "linear"); // captured as 0 cycles; the encoder needs at least one
      const [gx, gy] = xy([3035, 6447]);
      sender().sendCameraMoveTo?.(gx, gy, 850, { cycles: 500, easing: "linear", ignoreTerrain: true });
    });
    step(15, () => screen.darken(() => ghorrock.fadeOut(p)));
    step(17, () => {
      const [mx, my] = xy([3039, 6434]);
      sender().sendCameraMoveTo?.(mx, my, 400, rates);
      const [lx, ly] = xy([3039, 6447]);
      sender().sendCameraRotateToCoordinate?.(lx, ly, 0, 1, "linear");
    });
    let sleeping = null;
    step(18, () => {
      for (const npc of sceneNpcs.splice(0)) if (npc?.isRegistered?.()) api.removeNpc?.(npc);
      sleeping = spawnSceneNpc(12198, ASYLUM_SLEEPING);
      sleeping.performGraphic?.(new api.core.Graphic(2431));
      sceneNpcs.push(sleeping);
      screen.lift(() => ghorrock.fadeIn(p));
      const [gx, gy] = xy([3039, 6442]);
      sender().sendCameraMoveTo?.(gx, gy, 800, { cycles: 500, easing: "linear", ignoreTerrain: true });
    });
    for (const at of [19, 21, 23, 25]) {
      step(at, () => {
        sleeping?.performGraphic?.(new api.core.Graphic(2432));
        const [sx, sy] = xy([3036, 6442]);
        sender().sendAreaSound?.(3052, sx, sy, 0, 1, 0, 3);
      });
    }
    step(21, () => showChapterTitle(p, "Duke Sucellus", { screen, here: stillComing }));
    step(39, () => screen.darken(() => ghorrock.fadeOut(p)));
    step(41, () => {
      over = true;
      cleanup();
      p.moveTo(area.tile(...SUCELLUS_ARENA_ARRIVAL));
      stillComing = onTheWay(p); // asked anew after the scene's own move, as above
      startSucellusArena(p, area);
      syncNativeProgress(p);
      handed = true; // the watch stays alive until this fade has landed, for a player taken meanwhile
      nextTicks(p, 2, () => { handed = false; if (stillComing()) screen.show(() => ghorrock.fadeIn(p)); else { cleanup(); screen.lift(() => ghorrock.fadeIn(p), false); } });
    });
  }

  function handleSucellusDoorToggle(event) {
    if (event.handled || event.clickType !== 1) return;
    const tile = sucellusSourceTile(event.player, event.location);
    const id = event.definition?.id ?? event.objectId;
    if (!inChapter(event.player, "sucellus") || id !== SUCELLUS_MEDALLION_GATE
      || tile?.x !== 3023 || tile.y !== 6425 || tile.z !== 0) return;
    // The shared door handler runs before the quest's object hook.
    const interaction = { ...event, option: "open" };
    handleObjectInteraction(interaction);
    if (interaction.handled) event.handled = true;
  }

  /** The asylum gate's Open, whichever object hook sees it first: the cutscene, not an opened gate. */
  function openSucellusGate({ player, object, objectId, definition, location }) {
    const area = player?.getAttribute(SUCELLUS_AREA);
    const tile = sucellusSourceTile(player, location);
    const id = definition?.id ?? objectId;
    if (!inChapter(player, "sucellus") || area !== player.getPrivateArea?.() || !(area instanceof SucellusArea)
      || !player.getAttribute(SUCELLUS_PRISON_COMPLETE) || id !== SUCELLUS_BOSS_GATE
      || tile?.x !== 3039 || tile?.y !== 6433 || tile?.z !== 0 || !object) return false;
    if (player.getAttribute(SUCELLUS_DEFEATED)) recoverLostSucellusKey(player);
    else enterSucellusAsylum(player);
    return true;
  }

  function saveSucellusPrisonCheckpoint(player, area) {
    if (!inChapter(player, "sucellus") || player.getAttribute(SUCELLUS_DEFEATED)
      || !player.getAttribute(SUCELLUS_CELL_ESCAPED) || player.getAttribute(SUCELLUS_AREA) !== area
      || player.getPrivateArea?.() !== area) return;
    const location = player.getLocation();
    const z = location.getZ?.() ?? location.z ?? 0;
    if (z !== 2) return;
    const checkpoint = {
      x: location.getX() - area.getBaseX() + 2872,
      y: location.getY() - area.getBaseY() + 6336,
      z,
      progress: Number(player.getAttribute(SUCELLUS_PRISON_PROGRESS)) || 22,
    };
    if (checkpoint.x < 2872 || checkpoint.x >= 3064 || checkpoint.y < 6336 || checkpoint.y >= 6472) return;
    const previous = player.getAttribute(SUCELLUS_PRISON_CHECKPOINT);
    if (previous?.x === checkpoint.x && previous?.y === checkpoint.y && previous?.z === checkpoint.z
      && previous?.progress === checkpoint.progress) return;
    player.setAttribute(SUCELLUS_PRISON_CHECKPOINT, checkpoint);
  }

  function restoredSucellusPrisonTile(player, area) {
    const checkpoint = player.getAttribute(SUCELLUS_PRISON_CHECKPOINT);
    const progress = Number(player.getAttribute(SUCELLUS_PRISON_PROGRESS)) || 22;
    if (!checkpoint || checkpoint.progress !== progress || progress === 54 || checkpoint.z !== 2
      || checkpoint.x < 2872 || checkpoint.x >= 3064 || checkpoint.y < 6336 || checkpoint.y >= 6472) return null;
    // Earlier escape landings put players behind the solid western cell wall.
    // Recover those earned saves beside the Assassin on the actual route.
    if (progress === 22 && checkpoint.x >= 2907 && checkpoint.x <= 2917
      && checkpoint.y >= 6350 && checkpoint.y <= 6386) return null;
    return area.tile(checkpoint.x - 2872, checkpoint.y - 6336, checkpoint.z);
  }

  /** Out of the cell, and his talk was left before the lockpick and the 22 that end it: the Assassin waits there to be heard out. */
  function owesAssassinsLockpick(p) {
    return Boolean(p.getAttribute(SUCELLUS_CELL_ESCAPED)) && !p.getAttribute(SUCELLUS_DEFEATED) && !p.getAttribute(SUCELLUS_PRISON_COMPLETE)
      && (Number(p.getAttribute(SUCELLUS_PRISON_PROGRESS)) || 0) < 22;
  }
  function spawnSucellusCellAssassin(p, area) {
    let owned = spawned.get(p);
    if (!owned) spawned.set(p, owned = {});
    if (owned.sucellusAssassin && area.entities.includes(owned.sucellusAssassin)) return owned.sucellusAssassin;
    const npc = api.core.NPC.create(N.ASSASSIN_7, area.tile(48, 39, 2));
    npc.setOwner?.(p);
    npc.setOwnerOnly?.(true);
    npc.__skipDefaultRespawn = true;
    area.add(npc);
    api.core.World.getAddNPCQueue().push(npc);
    owned.sucellusAssassin = npc;
    return npc;
  }

  function spawnSucellusWestAssassin(p, area) {
    let owned = spawned.get(p);
    if (!owned) spawned.set(p, owned = {});
    if (owned.sucellusWestAssassin?.isRegistered?.() && area.entities.includes(owned.sucellusWestAssassin)) {
      return owned.sucellusWestAssassin;
    }
    // QuestHelper's post-gate conversation is in the cache west room at
    // 3017,6427. Keep this copy private to the player who opened the gate.
    // 1703 (11272): 12414 at 3017,6427.
    const npc = api.core.NPC.create(ASSASSIN_WEST_ROOM, area.tile(3017 - 2872, 6427 - 6336, 0));
    npc.setOwner?.(p);
    npc.setOwnerOnly?.(true);
    npc.__skipDefaultRespawn = true;
    area.add(npc);
    api.core.World.getAddNPCQueue().push(npc);
    owned.sucellusWestAssassin = npc;
    return npc;
  }

  /** Banked in any tab (not the search tab, which repeats them; placeholders hold 0). */
  function hasBankedItem(player, itemId) {
    return (player.getBanks?.() ?? []).some((bank, tab) =>
      tab !== api.core.Bank.BANK_SEARCH_TAB_INDEX && Number(bank?.getAmount?.(itemId) ?? 0) > 0);
  }

  /** 1703 [11235]: at the kill the boss gate becomes 49139 "Leave" on the same tile. */
  function openSucellusLeaveGate(area) {
    if (!(area instanceof SucellusArea) || area.isDestroyed()) return;
    const tile = area.tile(3039 - 2872, 6433 - 6336, 0);
    const gate = area.resolveObject?.(SUCELLUS_BOSS_GATE, tile);
    if (!gate) return;
    api.core.ObjectManager.deregister(gate, true);
    api.core.ObjectManager.register(new api.core.GameObject(SUCELLUS_LEAVE_GATE, tile, gate.getType?.() ?? 0, gate.getFace?.() ?? 0, area), true);
  }

  function recoverLostSucellusKey(player) {
    if (!player.getAttribute(SUCELLUS_DEFEATED) || player.getAttribute(SUCELLUS_WEST_ROOM)
      || has(player, I.ODD_KEY) || hasBankedItem(player, I.ODD_KEY)
      || has(player, I.SUCELLUS_MEDALLION) || hasBankedItem(player, I.SUCELLUS_MEDALLION)) return false;
    if (player.getInventory().getFreeSlots() < 1) {
      player.sendMessage("You need an empty inventory slot to recover the odd key.");
      return true;
    }
    player.getInventory().adds(I.ODD_KEY, 1);
    player.sendMessage("You recover the odd key from Duke Sucellus's chamber floor.");
    return true;
  }

  /** Persten on the Leviathan's island, a multinpc the generated identifiers do not name (null-named). */
  const SCAR_ISLAND_PERSTEN = 12416;
  function spawnScarPerstenAtShip(p, area) {
    let owned = spawned.get(p);
    if (!owned) spawned.set(p, owned = {});
    if (owned.scarPerstenShip?.isRegistered?.()) return owned.scarPerstenShip;
    // rsprox 1703:164010: 12416 (Scar Island), shown as Wizard Persten (12380) while dt2_scar is 44.
    const npc = api.core.NPC.create(SCAR_ISLAND_PERSTEN, area.tile(42, 38, 0));
    npc.setOwner?.(p);
    npc.setOwnerOnly?.(true);
    npc.setScriptedMovement?.(true);
    npc.__skipDefaultRespawn = true;
    area.add(npc);
    api.core.World.getAddNPCQueue().push(npc);
    owned.scarPerstenShip = npc;
    p.setAttribute(SCAR_PERSTEN_AT_SHIP, true);
    return npc;
  }

  function revealScarMazeEntry(p, area) {
    if (!(area instanceof ScarArea) || area.isDestroyed?.() || area.scarMazeEntry) return;
    // The live cache has only an unclickable wall at this tile; the quest opens
    // the passage after Persten's camp dialogue. Use the cache's canonical
    // Passage loc in this owner's Scar copy, matching the actual scene change.
    const passage = new api.core.GameObject(SCAR_PASSAGE_OPEN, area.tile(43, 41, 0), 10, 0, area);
    area.add(passage);
    area.scarMazeEntry = passage;
    p.getPacketSender().sendObject(passage);
  }

  function revealScarMazeTwoEntry(p, area) {
    if (!(area instanceof ScarArea) || area.isDestroyed?.()) return;
    const thirdPassage = p.getAttribute(SCAR_PERSTEN_ROOM2_TALKED);
    const objectId = thirdPassage ? O.PASSAGE_16 : O.PASSAGE_15;
    if (area.scarMazeTwoEntry?.id === objectId) return;
    if (area.scarMazeTwoEntry) area.detach?.(area.scarMazeTwoEntry);
    const passage = new api.core.GameObject(objectId, area.tile(thirdPassage ? 51 : 47, thirdPassage ? 34 : 27, 0), 10, 0, area);
    area.add(passage);
    area.scarMazeTwoEntry = passage;
    p.getPacketSender().sendObject(passage);
  }

  function enterScarMazeThree(p) {
    const current = p.getAttribute(ATTR_SCAR_MAZE_THREE);
    if (current instanceof ScarMazeThreeArea && !current.isDestroyed()) {
      current.enter(p);
      current.scarMazeThreeActive = true;
      p.setAttribute(SCAR_MAZE_THREE_ACTIVE, true);
      p.moveTo(current.tile(24, 37, 0));
      setScarVarbit(p, 32);
      return current;
    }
    const area = new ScarMazeThreeArea(p.getUsername?.(), p);
    area.enter(p);
    p.setAttribute(ATTR_SCAR_MAZE_THREE, area);
    p.setAttribute(SCAR_MAZE_THREE_ACTIVE, true);
    if (!Number.isFinite(Number(p.getAttribute(SCAR_MAZE_THREE_AIR)))) p.setAttribute(SCAR_MAZE_THREE_AIR, 100);
    if (!Array.isArray(p.getAttribute(SCAR_MEMORY_ORDER)) || p.getAttribute(SCAR_MEMORY_ORDER).length !== 4) {
      p.setAttribute(SCAR_MEMORY_ORDER, shuffled([0, 1, 2, 3]));
    }
    if (!Number.isFinite(Number(p.getAttribute(SCAR_MEMORY_STEP)))) p.setAttribute(SCAR_MEMORY_STEP, 0);
    area.scarMazeThreeActive = true;
    // rsprox 1703:101803: passage landings are 1880,6437 with seq 4367 and sound 1695.
    p.moveTo(area.tile(24, 37, 0));
    p.performAnimation?.(new api.core.Animation(4367));
    p.getPacketSender().sendSound(1695, 0, 0);
    setScarVarbit(p, 32);
    p.getPacketSender().sendVarbit(15211, Number(p.getAttribute(SCAR_MAZE_THREE_AIR)) || 100);
    p.getPacketSender().sendVarbit(15217, Number(p.getAttribute(SCAR_MEMORY_STEP)) || 0);
    // rsprox 1703:101798: the link order is dt2_scar_maze_2_sequence_1-4 (3,2,1,0 in that run).
    scarMemoryOrder(p).forEach((growth, index) => p.getPacketSender().sendVarbit(15212 + index, growth));
    p.getPacketSender().sendVarbit(15216, 0);
    p.getPacketSender().sendVarbit(15258, p.getAttribute(SCAR_MEMORY_COMPLETE) ? 1 : 0);
    p.getPacketSender().sendVarbit(15259, p.getAttribute(SCAR_LEECH_COMPLETE) ? 1 : 0);
    p.getPacketSender().sendVarbit(15260, p.getAttribute(SCAR_TREE_COMPLETE) ? 1 : 0);
    if (p.getAttribute(SCAR_LEECH_COMPLETE) && p.getAttribute(SCAR_TREE_COMPLETE)) revealScarBoatPassageThree(p);
    return area;
  }

  function enterScarMazeTwo(p) {
    const current = p.getAttribute(ATTR_SCAR_MAZE_TWO);
    if (current instanceof ScarMazeTwoArea && !current.isDestroyed()) {
      current.enter(p);
      p.moveTo(current.tile(93, 5, 0));
      setScarVarbit(p, 24);
      return current;
    }
    const area = new ScarMazeTwoArea(p.getUsername?.(), p);
    area.enter(p);
    p.setAttribute(ATTR_SCAR_MAZE_TWO, area);
    p.setAttribute(SCAR_MAZE_TWO_ENTERED, true);
    // rsprox 1703:134729: this passage lands 1789,6405.
    p.moveTo(area.tile(93, 5, 0));
    setScarVarbit(p, 24);
    p.getPacketSender().sendVarbit(15258, p.getAttribute(SCAR_AXON_ROOM_COMPLETE) ? 1 : 0);
    p.getPacketSender().sendVarbit(15259, p.getAttribute(SCAR_NERVE_ROOM_TWO_COMPLETE) ? 1 : 0);
    p.getPacketSender().sendVarbit(15260, p.getAttribute(SCAR_SUMMON_ROOM_COMPLETE) ? 1 : 0);
    if (p.getAttribute(SCAR_SUMMON_ROOM_COMPLETE)) revealScarBoatPassageTwo(p);
    return area;
  }

  function enterScarMazeOne(p) {
    if (p.getAttribute(SCAR_TETHER_DESTROYED)) p.setAttribute(SCAR_PATH_COMPLETE, true);
    const current = p.getAttribute(ATTR_SCAR_MAZE_ONE);
    if (current instanceof ScarMazeOneArea && !current.isDestroyed()) {
      current.enter(p);
      p.moveTo(current.tile(19, 59, 0));
      return current;
    }
    const area = new ScarMazeOneArea(p.getUsername?.(), p);
    area.enter(p);
    p.setAttribute(ATTR_SCAR_MAZE_ONE, area);
    p.setAttribute(SCAR_MAZE_ONE_ENTERED, true);
    setScarVarbit(p, 16);
    p.getPacketSender().sendVarbit(15193, 1);
    p.getPacketSender().sendVarbit(15192, 2);
    p.getPacketSender().sendVarbit(15194, 1);
    if (!p.getAttribute(SCAR_PATH_COMPLETE)) p.setAttribute(SCAR_PATH_COMPLETE, false);
    // rsprox 1703:115113: 2179,6459.
    p.moveTo(area.tile(19, 59, 0));
    // rsprox 1703:115113: every cerebral orb is in the room from the start.
    if (!p.getAttribute(SCAR_TETHER_DESTROYED)) scarLive.spawnNeuronOrbs(p, area);
    if (p.getAttribute("desert-treasure-ii:scar-growth-complete")) revealScarBoatPassage(p);
    return area;
  }

  /** "Move" on a cerebral pathfinder or pathbreaker: the push (Scar.DesertTreasureII.js). */
  function pushScarPathRunner(event) {
    const { player, npc } = event;
    if (!inChapter(player, "leviathan")) return;
    const area = player.getAttribute(ATTR_SCAR_MAZE_ONE);
    if (!(area instanceof ScarMazeOneArea) || area.isDestroyed?.() || npc?.getOwner?.() !== player) return;
    if (scarLive.pushNeuronOrb(player, area, npc)) event.handled = true;
  }

  /** "Reset-room" on an orb: every orb back to its spawn (no capture of it; the op's plain meaning). */
  function resetScarPathRoom(event) {
    const { player, npc } = event;
    const area = player?.getAttribute?.(ATTR_SCAR_MAZE_ONE);
    if (!inChapter(player, "leviathan") || !(area instanceof ScarMazeOneArea) || area.isDestroyed?.()
      || !scarLive.neuronOrb(area, npc) || player.getAttribute(SCAR_TETHER_DESTROYED)) return;
    event.handled = true;
    scarLive.spawnNeuronOrbs(player, area);
  }

  function routeToScarPathRunner(event) {
    const area = event.player?.getAttribute?.(ATTR_SCAR_MAZE_ONE);
    if (inChapter(event.player, "leviathan") && area instanceof ScarMazeOneArea && scarLive.neuronOrb(area, event.npc)) {
      event.range = 1;
    }
  }

  function spawnScarDemons(p, area) {
    const owned = spawned.get(p) ?? {};
    spawned.set(p, owned);
    if (owned.scarEnemies?.some((npc) => npc?.isRegistered?.() && npc.getHitpoints?.() > 0)) return;
    // rsprox 1703:93045: fifteen at once - the six demons, four abyssal leeches and five walkers -
    // all dead before dt2_scar 6 -> 8.
    const enemies = [
      [N.BLACK_DEMON_18, 2023, 6434], [N.SCARRED_BLACK_DEMON, 2016, 6429], [SCAR_GREATER_DEMON, 2019, 6433],
      [SCAR_SCARRED_GREATER_DEMON, 2016, 6437], [SCAR_LESSER_DEMON, 2014, 6434], [SCAR_SCARRED_LESSER_DEMON, 2021, 6430],
      [N.ABYSSAL_LEECH_4, 2014, 6432], [N.ABYSSAL_LEECH_4, 2023, 6432], [N.ABYSSAL_LEECH_4, 2020, 6437], [N.ABYSSAL_LEECH_4, 2026, 6436],
      [N.ABYSSAL_WALKER_4, 2015, 6437], [N.ABYSSAL_WALKER_4, 2020, 6429], [N.ABYSSAL_WALKER_4, 2017, 6434],
      [N.ABYSSAL_WALKER_4, 2017, 6441], [N.ABYSSAL_WALKER_4, 2027, 6434],
    ].map(([id, x, y]) => {
      const npc = api.core.NPC.create(id, area.tile(x - 2000, y - 6400, 0));
      npc.setOwner?.(p);
      npc.setOwnerOnly?.(true);
      npc.__skipDefaultRespawn = true;
      npc.__dt2ScarEnemy = true;
      area.add(npc);
      api.core.World.getAddNPCQueue().push(npc);
      return npc;
    });
    owned.scarEnemies = enemies;
  }

  function talkCatalyticGuardian({ player: p, npcId }) {
    if (scarCampOf(p)) return false;
    // After the quest he offers the ride back from his own page; outside the chapter the generic pick had nothing to say.
    if (stage(p) >= S.COMPLETE) {
      talk(p, npcId, "standard-dialogue-after-completion-of-desert-treasure-ii", null, "Catalytic Guardian");
      return;
    }
    if (!inChapter(p, "leviathan")) return false;
    talk(p, npcId, p.getAttribute(SCAR_GUARDIAN_ACCEPTED)
      ? "praefectus-classis-perseriya-talking-to-the-catalytic-guardian-talking-to-the-catalytic-guardian-after-exiting-the-scar-for-the-first-time"
      : "praefectus-classis-perseriya-talking-to-the-catalytic-guardian");
  }

  /** The black a player is held under, until they may click again: on one of the ways in, or at the end of a boss's scene. */
  const rides = new WeakMap();

  /**
   * Holds the player, without their minimap, under `black`. On the tick `light` it lifts, as far as `to`, and the minimap is back; live
   * still refuses a click on that tick and takes one on the next (rsprox 1703: refused on 15639, the light's own; 3285: refused on 19787,
   * a step on 19788; 1751 at the Scar: light on 12452, a step on 12453), so only then may they go. A player who has left (`there`) has
   * all of it back at once. `moments`: what else happens on a tick, up to the light's.
   */
  function holdUnder(p, black, { light, there, moments = {}, to = 255 }) {
    let tick = 0;
    // The task has its own key: a TaskManager.cancelTasks(player) elsewhere must not leave the player held under the black.
    const ride = new (class extends api.core.Task {
      constructor() { super(1, {}); }
      execute() {
        if (rides.get(p) !== this) return this.stop(); // logged out
        tick++;
        const riding = there();
        if (tick < light && riding) return moments[tick]?.();
        // A title lifts its own black, and what has taken the overlay since keeps it.
        liftFade(p, black, riding ? to : 255);
        if (tick === light && riding) {
          p.getPacketSender().sendVarbit(MINIMAP_STATE, 0);
          return moments[tick]?.();
        }
        this.stop();
        rides.delete(p);
        holdRider(p, false);
      }
    })();
    rides.set(p, ride);
    api.core.TaskManager.submit(ride);
  }

  /**
   * The ways into the chapters' places, as rsprox 1703 (rev 226, an ordinary world) plays all of them. The first time, with the
   * place's `title`: the fade (The Stranglewood 1922, The Scar 4856, Ghorrock Prison 9009, Lassar Undercity 11926), the name on the
   * black from 5 to 13, the landing on 16. After that: no title, and the landing on 3 (the boat 3886, the Scar 8235, the rope 15634;
   * for the prison's door see there). The minimap goes on the tick after the fade, and the black lifts two ticks after the landing.
   * `land` takes them there, `lit` comes with the light; `from` and `to`: how far the screen was open, and how far it opens again.
   */
  function startRide(p, { title = null, land, lit, from = 255, to = 255 }) {
    if (rides.has(p)) return;
    endTrade(p);
    p.getMovementQueue?.().reset?.();
    const black = scarLive.fade(p, true, from);
    const arrival = title ? 16 : 3;
    let stillRiding = onTheWay(p);
    const moments = {
      1: () => holdRider(p, true),
      [arrival]: () => {
        land();
        stillRiding = onTheWay(p); // asked anew: the ride's own move is not the player leaving
      },
      [arrival + 2]: lit,
    };
    if (title) moments[3] = () => showChapterTitle(p, title, { screen: sceneLayers(p, black), here: () => stillRiding(), place: true, clear: to });
    holdUnder(p, black, { light: arrival + 2, there: () => stillRiding(), moments, to });
  }
  /** The Guardian's ride. */
  function rideToTheScar(p, first) {
    if (scarCampOf(p)) return;
    startRide(p, { title: first ? "The Scar" : null, land: () => {
      p.setAttribute(SCAR_GUARDIAN_ACCEPTED, true); // dt2_scar 4 -> 6 on landing, tick 4872: who leaves on the way was never there
      enterScar(p);
    } });
  }
  function holdRider(p, held) {
    scarLive.controls(p, held);
    if (!held && taken(p)) p.getMovementQueue().setBlockMovement(true); // until the respawn, or the teleport's landing
  }
  /**
   * The player's request to trade lapses as they ride: answered on the way, it would open a window that the hold keeps open. The
   * talk's end has closed an open trade already; one that is still there is closed, which gives both offers back.
   */
  function endTrade(p) {
    const trading = p.getTrading();
    if (trading.getState() === api.core.TradeState.REQUESTED_TRADE) trading.resetAttributes();
    else trading.closeTrade();
  }

  /** "Travel", which the Guardian shows once the player has come back from the Scar: the ride without the questions. */
  function travelToTheScar({ player: p }) {
    if (!inChapter(p, "leviathan") || scarCampOf(p) || !p.getAttribute(SCAR_GUARDIAN_ACCEPTED)) return false;
    rideToTheScar(p, false);
  }

  function spawnScarPersten(p, area) {
    const owned = spawned.get(p) ?? {};
    spawned.set(p, owned);
    if (owned.scarPersten?.isRegistered?.()) return owned.scarPersten;
    const npc = api.core.NPC.create(N.WIZARD_PERSTEN_5, area.tile(51, 43, 0));
    npc.setOwner?.(p);
    npc.setOwnerOnly?.(true);
    npc.__skipDefaultRespawn = true;
    area.add(npc);
    api.core.World.getAddNPCQueue().push(npc);
    owned.scarPersten = npc;
    return npc;
  }

  function spawnScarAxons(p, area) {
    const owned = spawned.get(p) ?? {};
    spawned.set(p, owned);
    if (owned.scarAxons?.some((npc) => npc?.isRegistered?.())) return owned.scarAxons;
    p.setAttribute(SCAR_AXON_TERMINALS, 0);
    p.getPacketSender().sendVarbit(15220, 0);
    owned.scarAxons = SCAR_AXON_PATHS.map((path, index) => {
      const [x, y] = path.points[0];
      const npc = api.core.NPC.create(N.ABYSSAL_AXON, area.tile(x - 1696, y - 6400, 0));
      npc.setOwner?.(p);
      npc.setOwnerOnly?.(true);
      npc.setScriptedMovement?.(true);
      npc.__skipDefaultRespawn = true;
      npc.__dt2ScarAxon = true;
      npc.__dt2AxonPath = path;
      npc.__dt2AxonIndex = 0;
      npc.__dt2AxonElement = ["Cosmic", "Fire", "Nature", "Water"][index];
      area.add(npc);
      api.core.World.getAddNPCQueue().push(npc);
      return npc;
    });
    return owned.scarAxons;
  }

  /** The summoning room's worshippers, imps and circle (Scar.DesertTreasureII.js, rsprox 1703:142513-144545). */
  function spawnScarSummoningRoom(p, area) {
    const owned = spawned.get(p) ?? {};
    spawned.set(p, owned);
    if (p.getAttribute(SCAR_SUMMON_ROOM_STARTED) && area.summoning) return;
    p.setAttribute(SCAR_SUMMON_ROOM_STARTED, true);
    scarLive.startSummoningRoom(p, area, owned);
    p.setAttribute(SCAR_SUMMON_IMPS, owned.scarSummonImps.length);
    p.setAttribute(SCAR_SUMMON_DEMONS, owned.scarSummonDemons.length);
  }

  function spawnScarCatalyst(p, area) {
    const owned = spawned.get(p) ?? {};
    spawned.set(p, owned);
    if (owned.scarCatalyst?.isRegistered?.()) return owned.scarCatalyst;
    const npc = api.core.NPC.create(N.COL_00FFFF_CATALYST_COL, area.tile(40, 12, 0));
    npc.setOwner?.(p);
    npc.setOwnerOnly?.(true);
    npc.__skipDefaultRespawn = true;
    area.add(npc);
    api.core.World.getAddNPCQueue().push(npc);
    owned.scarCatalyst = npc;
    return npc;
  }

  function revealScarBoatPassage(p) {
    const area = p.getAttribute(ATTR_SCAR_MAZE_ONE);
    if (!(area instanceof ScarMazeOneArea) || area.isDestroyed?.() || area.scarBoatPassage) return;
    // This passage is created by the room's completion state; it has no static map placement.
    const object = new api.core.GameObject(49418, area.tile(60, 2, 0), 10, 0, area);
    area.add(object);
    area.scarBoatPassage = object;
    p.getPacketSender().sendObject(object);
  }

  function revealScarBoatPassageTwo(p) {
    const area = p.getAttribute(ATTR_SCAR_MAZE_TWO);
    if (!(area instanceof ScarMazeTwoArea) || area.isDestroyed?.() || area.scarBoatPassage) return;
    const object = scarLive.wreckPassage(area);
    area.add(object);
    area.scarBoatPassage = object;
    p.getPacketSender().sendObject(object);
  }

  function revealScarBoatPassageThree(p) {
    const area = p.getAttribute(ATTR_SCAR_MAZE_THREE);
    if (!(area instanceof ScarMazeThreeArea) || area.isDestroyed?.() || area.scarBoatPassage) return;
    const object = new api.core.GameObject(O.PASSAGE_22, area.tile(43, 56, 0), 10, 0, area);
    area.add(object);
    area.scarBoatPassage = object;
    p.getPacketSender().sendObject(object);
  }

  function spawnScarLightLeeches(p, area) {
    const owned = spawned.get(p) ?? {};
    spawned.set(p, owned);
    if (owned.scarLightLeeches?.some((npc) => npc?.isRegistered?.())) return owned.scarLightLeeches;
    // Four leeches wait beside the cache's four damaged growths.
    owned.scarLightLeeches = [[2220, 6435], [2219, 6424], [2230, 6423], [2231, 6434]].map(([x, y]) => {
      const npc = api.core.NPC.create(N.LIGHT_LEECH, area.tile(x - 2160, y - 6400, 0));
      npc.setOwner?.(p);
      npc.setOwnerOnly?.(true);
      npc.__skipDefaultRespawn = true;
      area.add(npc);
      api.core.World.getAddNPCQueue().push(npc);
      return npc;
    });
    return owned.scarLightLeeches;
  }

  function spawnScarTreeRoom(p, area) {
    const owned = spawned.get(p) ?? {};
    spawned.set(p, owned);
    if (owned.scarTreeAntibodies?.some((npc) => npc?.isRegistered?.())) return;
    if (!owned.scarBrainPillar?.isRegistered?.()) {
      const pillar = api.core.NPC.create(N.COL_00FFFF_BRAIN_PILLAR_COL, area.tile(33, 5, 0));
      pillar.setOwner?.(p);
      pillar.setOwnerOnly?.(true);
      pillar.__skipDefaultRespawn = true;
      pillar.__dt2ScarBrainPillar = true;
      area.add(pillar);
      api.core.World.getAddNPCQueue().push(pillar);
      owned.scarBrainPillar = pillar;
    }
    p.setAttribute(SCAR_TREE_STARTED, true);
    p.setAttribute("desert-treasure-ii:scar-tree-wave", 0);
    // rsprox 1703:104238 (tick 5350): the Brain Pillar at 1889,6405 and four antibodies beside it.
    owned.scarTreeAntibodies = SCAR_TREE_ANTIBODY_TILES.map(([x, y]) => {
      const npc = api.core.NPC.create(N.ABYSSAL_ANTIBODY, area.tile(x - 1856, y - 6400, 0));
      npc.setOwner?.(p);
      npc.setOwnerOnly?.(true);
      npc.__skipDefaultRespawn = true;
      npc.__dt2ScarAntibody = true;
      area.add(npc);
      api.core.World.getAddNPCQueue().push(npc);
      return npc;
    });
    // The first wave four ticks after entry, then each wave once the last one is dead.
    scarLive.later(p, 4, () => {
      if (!area.isDestroyed?.() && !p.getAttribute(SCAR_TREE_COMPLETE)) spawnScarTreeWave(p, area);
    });
  }

  function spawnScarTreeWave(p, area) {
    const owned = spawned.get(p) ?? {};
    spawned.set(p, owned);
    const wave = Number(p.getAttribute("desert-treasure-ii:scar-tree-wave")) || 0;
    if (wave >= SCAR_TREE_WAVES.length || (owned.scarTreeEnemies ?? []).some((npc) => npc?.isRegistered?.() && npc.getHitpoints?.() > 0)) return;
    scarLive.spam(p, "Some demons appear...");
    owned.scarTreeEnemies = SCAR_TREE_WAVES[wave].map(([id, x, y], index) => {
      const npc = api.core.NPC.create(id, area.tile(x - 1856, y - 6400, 0));
      npc.performGraphic?.(new api.core.Graphic(144));
      npc.setOwner?.(p);
      npc.setOwnerOnly?.(true);
      npc.__skipDefaultRespawn = true;
      npc.__dt2ScarTreeEnemy = true;
      npc.getCombat?.().attack?.(owned.scarTreeAntibodies?.[index % SCAR_TREE_ANTIBODY_TILES.length]);
      area.add(npc);
      api.core.World.getAddNPCQueue().push(npc);
      return npc;
    });
    scarLive.sound(p, 201);
    p.setAttribute("desert-treasure-ii:scar-tree-wave", wave + 1);
  }

  function enterScarTreeRoom(p, area) {
    const tile = area.tile(46, 10, 0);
    p.moveTo(tile);
    p.setAttribute("desert-treasure-ii:scar-tree-in-room", true);
    if (!p.getAttribute(SCAR_TREE_COMPLETE)) {
      spawnScarTreeRoom(p, area);
    }
  }

  function enterScarLeechRoom(p, area) {
    p.moveTo(area.tile(6, 30, 0));
    p.setAttribute("desert-treasure-ii:scar-leech-in-room", true);
    if (!p.getAttribute(SCAR_LEECH_GROWTHS_REPAIRED)) p.setAttribute(SCAR_LEECH_GROWTHS_REPAIRED, []);
    const owned = spawned.get(p) ?? {};
    spawned.set(p, owned);
    if ((p.getAttribute(SCAR_LEECH_GROWTHS_REPAIRED) ?? []).length < 4
      && !owned.scarMazeThreeLightLeeches?.some((npc) => npc?.isRegistered?.())) {
      owned.scarMazeThreeLightLeeches = [[1868, 6430], [1864, 6430], [1872, 6430], [1875, 6430]].map(([x, y]) => {
        const npc = api.core.NPC.create(N.LIGHT_LEECH, area.tile(x - 1856, y - 6400, 0));
        npc.setOwner?.(p);
        npc.setOwnerOnly?.(true);
        npc.__skipDefaultRespawn = true;
        npc.__dt2ScarMazeThreeLeech = true;
        area.add(npc);
        api.core.World.getAddNPCQueue().push(npc);
        return npc;
      });
    }
    if ((p.getAttribute(SCAR_LEECH_GROWTHS_REPAIRED) ?? []).length === 4) spawnScarMazeThreeBloodCells(p, area);
    else p.sendMessage("The light source you have doesn't seem to have an effect."); // rsprox 1703
  }

  function spawnScarMazeThreeBloodCells(p, area) {
    const owned = spawned.get(p) ?? {};
    spawned.set(p, owned);
    if (!owned.scarMazeThreeBloodCells?.some((npc) => npc?.isRegistered?.())) {
      owned.scarMazeThreeBloodCells = [
        ...Array.from({ length: Math.max(0, 3 - (p.getAttribute(SCAR_BLOOD_RED_REPAIRED) ?? []).length) }, (_, i) => ({ id: N.CRIMSON_SANGUISPHERA, x: 1866 + i * 2, y: 6436, type: "crimson" })),
        ...Array.from({ length: Math.max(0, 3 - (p.getAttribute(SCAR_BLOOD_WHITE_REPAIRED) ?? []).length) }, (_, i) => ({ id: N.RADIANT_SANGUISPHERA, x: 1866 + i * 2, y: 6425, type: "radiant" })),
      ].map(({ id, x, y, type }) => {
        const npc = api.core.NPC.create(id, area.tile(x - 1856, y - 6400, 0));
        npc.setOwner?.(p);
        npc.setOwnerOnly?.(true);
        npc.__skipDefaultRespawn = true;
        npc.__dt2ScarBloodCell = type;
        area.add(npc);
        api.core.World.getAddNPCQueue().push(npc);
        return npc;
      });
    }
  }

  function handleScarMazeThreeObject(event, tile) {
    const p = event?.player;
    if (!p || !inChapter(p, "leviathan") || !tile || !p.getAttribute(SCAR_MAZE_THREE_ACTIVE)) return false;
    const { objectId, definition } = event;
    const id = definition?.id ?? objectId;
    const area = p.getAttribute(ATTR_SCAR_MAZE_THREE);
    if (id === O.FLESHY_STRAND && tile.x === 1879 && tile.y === 6436) {
      area.leave(p, false);
      const scar = enterScar(p);
      p.moveTo(scar.tile(51, 43, 0));
      p.setAttribute(SCAR_MAZE_THREE_ACTIVE, false);
      p.setAttribute(SCAR_MEMORY_UNDERWATER, false);
      setScarVarbit(p, p.getAttribute(SCAR_BOAT3_BURNED) ? 36 : 32);
      return true;
    }
    if ([O.PASSAGE_18, 49419].includes(id) && ((tile.x === 1897 && tile.y === 6436) || (tile.x === 1912 && tile.y === 6427))) {
      const source = scarMazeThreeSourceTile(p, p.getLocation());
      const west = tile.x === 1897;
      const inside = west ? source.x >= 1899 : source.y >= 6429;
      if (inside) {
        p.setAttribute(SCAR_MEMORY_UNDERWATER, false);
        p.moveTo(west ? area.tile(40, 36, 0) : area.tile(57, 26, 0));
        return true;
      }
      const equipment = p.getEquipment();
      if (equipment.isSlotOccupied(api.core.Equipment.WEAPON_SLOT) || equipment.isSlotOccupied(api.core.Equipment.SHIELD_SLOT)) {
        scarLive.animate(p, 6103);
        scarLive.sound(p, 2452);
        scarLive.mesbox(p, "You can't seem to quite get through while holding something in your hands."); // rsprox 1703
        return true;
      }
      // rsprox 1703:102570: seq 6103 and sound 2452 through the passage, then seq 3417 under water.
      scarLive.animate(p, 6103);
      scarLive.sound(p, 2452);
      p.moveTo(west ? area.tile(43, 36, 0) : area.tile(57, 29, 0));
      if (!p.getAttribute(SCAR_MEMORY_COMPLETE)) {
        scarLive.later(p, 2, () => scarLive.animate(p, 3417));
        scarMemoryOrder(p).forEach((growth, index) => p.getPacketSender().sendVarbit(15212 + index, growth));
        p.getPacketSender().sendVarbit(15216, 0);
        p.setAttribute(SCAR_MEMORY_UNDERWATER, true);
        p.setAttribute(SCAR_MAZE_THREE_AIR, 100);
        p.getPacketSender().sendVarbit(15211, 100);
      }
      return true;
    }
    // rsprox 1703:102643-103688: no stem. The link the client draws from dt2_scar_maze_2_sequence_1-4
    // (15212-15215) shows the order; each right growth shrivels to 49392 and steps 15217.
    if (id === 49391 && SCAR_MEMORY_GROWTHS.some(([x, y]) => x === tile.x && y === tile.y)) {
      if (p.getAttribute(SCAR_MEMORY_COMPLETE) || !p.getAttribute(SCAR_MEMORY_UNDERWATER)) return true;
      const index = SCAR_MEMORY_GROWTHS.findIndex(([x, y]) => x === tile.x && y === tile.y);
      const order = scarMemoryOrder(p);
      const step = Number(p.getAttribute(SCAR_MEMORY_STEP)) || 0;
      if (order[step] !== index) {
        // Not in the capture: a wrong growth breaks the link and it starts again.
        p.setAttribute(SCAR_MEMORY_STEP, 0);
        p.getPacketSender().sendVarbit(15217, 0);
        SCAR_MEMORY_GROWTHS.forEach((_, growth) => showScarMemoryGrowth(p, area, growth, false));
        return true;
      }
      const next = step + 1;
      p.setAttribute(SCAR_MEMORY_STEP, next);
      scarLive.animate(p, 3420);
      p.getPacketSender().sendVarbit(15217, next);
      scarLive.spam(p, "<col=06600c>You touch the right growth in the link and cause it to shrivel up.");
      showScarMemoryGrowth(p, area, index, true);
      scarLive.sound(p, 1183);
      if (next === SCAR_MEMORY_GROWTHS.length) {
        // The room is solved: stop the underwater air at once so it cannot run out during the exit fade and pull the
        // player back. The breath display keeps its last value.
        p.setAttribute(SCAR_MEMORY_UNDERWATER, false);
        scarLive.finishMemoryRoom(p, {
          area,
          exit: area.tile(57, 26, 0),
          passages: [[area.tile(41, 36, 0), 0], [area.tile(56, 27, 0), 1]].map(([at, face]) => new api.core.GameObject(49419, at, 10, face, area)),
          done: () => {
            p.setAttribute(SCAR_MEMORY_COMPLETE, true);
            p.setAttribute(SCAR_MEMORY_UNDERWATER, false);
            p.getPacketSender().sendVarbit(15258, 1);
          },
        });
      }
      return true;
    }
    if (id === 49412 && tile.x === 1902 && tile.y === 6411) {
      const source = scarMazeThreeSourceTile(p, p.getLocation());
      if (source.y <= 6410) {
        p.moveTo(area.tile(46, 13, 0));
        return true;
      }
      if (!p.getAttribute(SCAR_MEMORY_COMPLETE)) { p.sendMessage("The Brain Pillar room remains sealed until the Abyssal Stem is restored."); return true; }
      enterScarTreeRoom(p, area);
      return true;
    }
    if (id === O.PASSAGE_20 && tile.x === 1907 && tile.y === 6406) {
      const source = scarMazeThreeSourceTile(p, p.getLocation());
      p.moveTo(area.tile(source.x <= 1906 ? 53 : 50, 6, 0));
      return true;
    }
    if (id === O.NEURAL_TELEPORTER && tile.x === 1917 && tile.y === 6404) {
      p.moveTo(area.tile(17, 59, 0));
      return true;
    }
    if (id === O.NEURAL_TELEPORTER_2 && tile.x === 1871 && tile.y === 6460) {
      p.moveTo(area.tile(60, 4, 0));
      return true;
    }
    if (id === 49416 && tile.x === 1891 && tile.y === 6457) {
      if (!p.getAttribute(SCAR_TREE_COMPLETE)) { p.sendMessage("Defend the Brain Pillar before entering the Unlit Veins."); return true; }
      p.moveTo(area.tile(6, 9, 0));
      return true;
    }
    if (id === 49411 && tile.x === 1862 && tile.y === 6421) {
      const source = scarMazeThreeSourceTile(p, p.getLocation());
      if (source.y >= 6423) {
        p.moveTo(area.tile(6, 20, 0));
        return true;
      }
      if (!p.getAttribute(SCAR_TREE_COMPLETE)) { p.sendMessage("Defend the Brain Pillar before entering the Unlit Veins."); return true; }
      enterScarLeechRoom(p, area);
      return true;
    }
    if (id === 49415 && tile.x === 1861 && tile.y === 6410) {
      p.moveTo(area.tile(35, 56, 0));
      p.sendMessage("You return through the green neural portal.");
      return true;
    }
    if ([O.PASSAGE_22, O.PASSAGE_23].includes(id) && tile.x === 1899 && tile.y === 6456) {
      if (!p.getAttribute(SCAR_MEMORY_COMPLETE) || !p.getAttribute(SCAR_TREE_COMPLETE) || !p.getAttribute(SCAR_LEECH_COMPLETE)) {
        p.sendMessage("The shipwreck passage remains sealed until the three rooms are complete.");
        return true;
      }
      const source = scarMazeThreeSourceTile(p, p.getLocation());
      p.moveTo(area.tile(source.x >= 1901 ? 42 : 45, 56, 0));
      p.setAttribute(SCAR_BOAT3_ROOM, true);
      p.getPacketSender().sendVarbit(15261, 1);
      scarLive.animate(p, 6103); // rsprox 1703: the crawl in, no message
      scarLive.sound(p, 2452);
      return true;
    }
    if (p.getAttribute(SCAR_BOAT3_ROOM)) {
      if (id === 49425 && tile.x === 1915 && tile.y === 6460) {
        scarLive.searchCrate(p);
        return true;
      }
      if (id === 49427 && tile.x === 1912 && tile.y === 6446) {
        scarLive.searchSkeletonPowder(p);
        return true;
      }
      if (id === 49426 && tile.x === 1902 && tile.y === 6459) {
        scarLive.searchSkeletonKey(p);
        return true;
      }
      if ([49420, 49421, 49422].includes(id) && tile.x === 1909 && tile.y === 6449) {
        if (!scarLive.openChest(p, I.DAMP_TABLET_2, "desert-treasure-ii:scar-boat3-chest-open")) {
          p.sendMessage("The chest is locked. A slimy key may fit it.");
        }
        return true;
      }
    }
    if (id === O.AIR_BUBBLE && SCAR_MAZE_THREE_AIR_BUBBLES.some(([x, y]) => x === tile.x && y === tile.y)) {
      p.setAttribute(SCAR_MAZE_THREE_AIR, 100);
      p.getPacketSender().sendVarbit(15211, 100);
      return true;
    }
    return false;
  }

  /** A memory growth as 49391, or shrivelled (49392) once touched in order (rsprox 1703:102828). */
  function showScarMemoryGrowth(p, area, index, shrivelled) {
    const [x, y] = SCAR_MEMORY_GROWTHS[index];
    p.getPacketSender().sendObject(new api.core.GameObject(shrivelled ? 49392 : 49391,
      area.tile(x - 1856, y - 6400, 0), 10, 0, area));
  }

  function scarMemoryOrder(p) {
    let order = p.getAttribute(SCAR_MEMORY_ORDER);
    if (!Array.isArray(order) || order.length !== SCAR_MEMORY_GROWTHS.length) {
      order = shuffled([0, 1, 2, 3]);
      p.setAttribute(SCAR_MEMORY_ORDER, order);
    }
    return order;
  }


  function takeScarLightLure({ player: p, npc }) {
    if (!inChapter(p, "leviathan") || (!p.getAttribute(SCAR_GROWTH_LIVE) && !p.getAttribute("desert-treasure-ii:scar-leech-in-room"))) return false;
    const owned = spawned.get(p);
    const mazeThree = owned?.scarMazeThreeLightLeeches?.includes(npc);
    if (!owned?.scarLightLeeches?.includes(npc) && !mazeThree) return false;
    if (Math.random() < 0.5) {
      if (!hasRoom(p.getInventory(), I.ILLUMINATING_LURE)) {
        p.sendMessage("You need inventory space to take the illuminating lure.");
        return true;
      }
      p.getInventory().adds(I.ILLUMINATING_LURE, 1);
      const area = mazeThree ? p.getAttribute(ATTR_SCAR_MAZE_THREE) : p.getAttribute(ATTR_SCAR_MAZE_ONE);
      area?.remove?.(npc);
      if (npc.isRegistered?.() && !api.core.World.getRemoveNPCQueue().includes(npc)) api.core.World.getRemoveNPCQueue().push(npc);
      if (mazeThree) owned.scarMazeThreeLightLeeches = owned.scarMazeThreeLightLeeches.filter((entry) => entry !== npc);
      else owned.scarLightLeeches = owned.scarLightLeeches.filter((entry) => entry !== npc);
      scarLive.animate(p, 9401);
      scarLive.sound(p, 2581);
      p.sendMessage("You rip off a piece of the leech's lure, causing it to lose its shine."); // rsprox 1703
      return true;
    }
    if (!p.getPrayerActive?.()?.[api.core.PrayerHandler.PROTECT_FROM_MELEE]) {
      const damage = 2 + Math.floor(Math.random() * 5);
      p.getCombat().getHitQueue().addPendingDamage([new api.core.HitDamage(damage, api.core.HitMask.RED).markAttack()]);
    }
    p.sendMessage("<col=e00a19>The leech nibbles on your fingers as you fail to steal it's lure."); // rsprox 1703, live spelling
    return true;
  }

  function scarGrowthOrder(p) {
    let order = p.getAttribute(SCAR_GROWTH_ORDER);
    if (!Array.isArray(order) || order.length !== SCAR_ENERGY_RUNES.length) {
      order = shuffled(SCAR_ENERGY_RUNES);
      p.setAttribute(SCAR_GROWTH_ORDER, order);
    }
    return order;
  }

  function finishScarGrowthRepair(p) {
    p.setAttribute(SCAR_GROWTH_LURES, 4);
    const order = scarGrowthOrder(p);
    SCAR_GROWTH_ORDER_VARBITS.forEach((id, index) => p.getPacketSender().sendVarbit(id, order[index]));
    SCAR_ENERGIES.forEach((energy) => p.getPacketSender().sendVarbit(energy.state, 1));
    p.getPacketSender().sendVarbit(SCAR_GROWTH_STEP_VARBIT, 0);
    p.getPacketSender().sendVarbit(SCAR_GROWTH_LIT_VARBIT, 4);
    p.setAttribute(SCAR_GROWTH_STEP, 0);
    p.sendMessage("<col=06600c>You fully light up the room.");
  }

  function touchScarEnergy({ player: p, objectId, definition, location }) {
    if (!inChapter(p, "leviathan") || !p.getAttribute(SCAR_GROWTH_LIVE)
      || Number(p.getAttribute(SCAR_GROWTH_LURES)) < 4) return false;
    const tile = scarMazeSourceTile(p, location);
    if (!tile || tile.x < 2218 || tile.x > 2233 || tile.y < 6422 || tile.y > 6437) return false;
    const visibleId = definition?.id ?? objectId;
    const energy = SCAR_ENERGIES.find((entry) => entry.visible === visibleId || entry.base === objectId);
    if (!energy || tile.x !== energy.tile[0] || tile.y !== energy.tile[1]) return false;
    const step = Number(p.getAttribute(SCAR_GROWTH_STEP)) || 0;
    const order = p.getAttribute(SCAR_GROWTH_ORDER) ?? [];
    const name = SCAR_ENERGY_NAMES[SCAR_ENERGIES.indexOf(energy)];
    if (order[step] !== energy.rune) {
      p.setAttribute(SCAR_GROWTH_STEP, 0);
      p.getPacketSender().sendVarbit(SCAR_GROWTH_STEP_VARBIT, 0);
      SCAR_ENERGIES.forEach((entry) => p.getPacketSender().sendVarbit(entry.state, 1));
      p.sendMessage(`The ${name} energy does not respond to your touch.`);
      return true;
    }
    p.sendMessage(`The ${name} energy reacts strangely to your touch.`);
    p.setAttribute(SCAR_GROWTH_STEP, step + 1);
    p.getPacketSender().sendVarbit(energy.state, 2);
    p.getPacketSender().sendVarbit(SCAR_GROWTH_STEP_VARBIT, step + 1);
    if (step + 1 === SCAR_ENERGY_RUNES.length) {
      p.setAttribute("desert-treasure-ii:scar-growth-complete", true);
      p.getPacketSender().sendVarbit(15260, 1);
      revealScarBoatPassage(p);
      scarLive.disturb(p, "full");
    }
    return true;
  }

  function scarCatalystOrder(p) {
    let order = p.getAttribute(SCAR_CATALYST_ORDER);
    // Five of the seven combined runes; older saves kept all seven and keep their first five.
    if (!Array.isArray(order) || order.length < SCAR_CATALYST_NERVES) order = shuffled(SCAR_CATALYST_RUNES);
    order = order.slice(0, SCAR_CATALYST_NERVES);
    p.setAttribute(SCAR_CATALYST_ORDER, order);
    return order;
  }

  function inspectScarCatalyst({ player: p }) {
    if (!inChapter(p, "leviathan") || !p.getAttribute(SCAR_RIFT_LIVE)) return false;
    const progress = Number(p.getAttribute(SCAR_CATALYST_PROGRESS)) || 0;
    const order = scarCatalystOrder(p);
    if (progress >= order.length) return true;
    // rsprox 1703: Observe is this message box; the rune shows on the Catalyst itself.
    scarLive.mesbox(p, "The creatures seem to be performing some sort of ritual...");
    return true;
  }

  function collectScarNerve(p, itemId, attribute, tileKey) {
    const regrowAt = p.getAttribute(attribute) ?? {};
    const now = api.core.World.getProcessCycle();
    if ((Number(regrowAt[tileKey]) || 0) > now) {
      p.sendMessage("That nerve ending is still regrowing.");
      return true;
    }
    if (!hasRoom(p.getInventory(), itemId)) {
      p.sendMessage("You need inventory space to take the rune nerve.");
      return true;
    }
    p.getInventory().adds(itemId, 1);
    // shortcut: the Wiki says endings regrow shortly; calibrate these four ticks against a live capture.
    p.setAttribute(attribute, { ...regrowAt, [tileKey]: now + 4 });
    const name = SCAR_NERVE_NAMES.get(itemId) ?? "rune";
    p.performAnimation?.(new api.core.Animation(9401));
    p.getPacketSender().sendSound(2581, 0, 0);
    p.sendMessage(`You grab ${/^[aeiou]/.test(name) ? "an" : "a"} ${name} nerve from the nerve ending.`);
    return true;
  }

  function handleNerveOnCatalyst(event) {
    const { player: p, npcId, itemId } = event ?? {};
    if (!inChapter(p, "leviathan") || !p.getAttribute(SCAR_RIFT_LIVE)
      || npcId !== N.COL_00FFFF_CATALYST_COL) return false;
    event.handled = true;
    const progress = Number(p.getAttribute(SCAR_CATALYST_PROGRESS)) || 0;
    const order = scarCatalystOrder(p);
    const expected = order[progress];
    if (itemId === expected && has(p, expected)) {
      p.getInventory().deleteNumber(expected, 1);
      p.setAttribute(SCAR_CATALYST_BASE_HITS, {});
    } else {
      const needed = SCAR_CATALYST_BASE_PARTS.get(expected) ?? [];
      const counts = { ...(p.getAttribute(SCAR_CATALYST_BASE_HITS) ?? {}) };
      const requiredCount = needed.filter((id) => id === itemId).length;
      if (!requiredCount || !has(p, itemId) || (Number(counts[itemId]) || 0) >= requiredCount) {
        if (!has(p, itemId)) return true;
        p.getInventory().deleteNumber(itemId, 1);
        p.getCombat().getHitQueue().addPendingDamage([new api.core.HitDamage(2 + Math.floor(Math.random() * 4), api.core.HitMask.RED)]);
        p.performGraphic?.(new api.core.Graphic(1797));
        scarLive.spam(p, "<col=e00a19>The ritual seems to gain power from that nerve, causing you to take some damage.");
        return true;
      }
      p.getInventory().deleteNumber(itemId, 1);
      counts[itemId] = (Number(counts[itemId]) || 0) + 1;
      p.setAttribute(SCAR_CATALYST_BASE_HITS, counts);
      if (!needed.every((id) => (Number(counts[id]) || 0) >= needed.filter((part) => part === id).length)) {
        overloadScarCatalyst(p);
        return true;
      }
      p.setAttribute(SCAR_CATALYST_BASE_HITS, {});
    }
    const next = progress + 1;
    p.setAttribute(SCAR_CATALYST_PROGRESS, next);
    overloadScarCatalyst(p);
    if (next >= order.length) {
      p.getPacketSender().sendVarbit(15259, 1);
      p.getPacketSender().sendSound(2945, 0, 0);
      scarLive.disturb(p, "further");
    }
    return true;
  }

  /** A correct nerve on the Catalyst (rsprox 1703): seq 3645 and the filterable overload line. */
  function overloadScarCatalyst(p) {
    p.performAnimation?.(new api.core.Animation(3645));
    scarLive.spam(p, "<col=06600c>The nerve correctly overloads the ritual.");
  }

  /**
   * The sleeping Duke's Feed option (Wiki: Duke Sucellus, rev 15432780), or Arder-musca poison or one of the two powders
   * used on him: the boss plugin's poison bar, 125 of 200 a poison (1703, 219475-219566). Feed takes a poison first, then
   * whichever powder comes first in the inventory, and has the line for neither, as the boss's own.
   */
  function handleSucellusFeed(event) {
    const { player: p } = event ?? {};
    const npc = event?.npc ?? event?.target;
    const foods = [I.ARDER_MUSCA_POISON, I.ARDER_POWDER, I.MUSCA_POWDER];
    if (!inChapter(p, "sucellus") || !npc?.__dt2Sucellus || npc.getOwner?.() !== p
      || (event.itemId != null && (!foods.includes(event.itemId) || !has(p, event.itemId)))) return false;
    const arena = p.getAttribute(SUCELLUS_AREA)?.arena;
    const asleep = arena && !npc.__dt2SucellusAwake;
    if (!asleep && event.itemId != null) return false;
    event.handled = true;
    if (!asleep) return true;
    const item = event.itemId ?? (has(p, foods[0]) ? foods[0]
      : p.getInventory().getItems().find((held) => held?.getAmount() > 0 && foods.includes(held.getId()))?.getId());
    if (item == null) return p.sendMessage("You don't have anything to feed him."), true;
    arena.boss = npc;
    if (ghorrock.feedDuke(arena, npc, item) && item === I.ARDER_MUSCA_POISON) {
      p.setAttribute(SUCELLUS_POISONS, Math.min(2, (Number(p.getAttribute(SUCELLUS_POISONS)) || 0) + 1));
    }
    return true;
  }

  /** The quest player's hits on the awake Duke play his hit sound, through the boss plugin's (Ghorrock module). */
  function handleSucellusHitResolved({ attacker, target, hit }) {
    if (!target?.__dt2Sucellus || !target.__dt2SucellusAwake || !attacker?.isPlayer?.() || target.getOwner?.() !== attacker) return;
    ghorrock.arenaHit(attacker.getAttribute(SUCELLUS_AREA)?.arena, hit);
  }
  /**
   * His death animation: he turns into his dead form (12196) on its tick (1703 tick 11231) and the asylum's extremities
   * close, through the boss plugin's (Ghorrock module).
   */
  function handleSucellusDeathAnimation({ npc }) {
    if (!npc?.__dt2Sucellus) return;
    npc.setNpcTransformationId?.(N.DUKE_SUCELLUS_8);
    ghorrock.arenaDeathAnimation(npc.getOwner?.()?.getAttribute?.(SUCELLUS_AREA)?.arena);
  }

  function handleSucellusGroundItemPickup(event) {
    const { player: p, groundItemId } = event ?? {};
    if (groundItemId !== I.ODD_KEY || !inChapter(p, "sucellus")) return;
    if (!p.getAttribute(SUCELLUS_DEFEATED)) event.handled = true;
  }
  function handleVardorvisGroundItemPickup(event) {
    const { player: p, groundItemId } = event;
    if (groundItemId !== I.TEMPLE_KEY_3 || !inChapter(p, "vardorvis")
      || Number(p.getAttribute(VARDORVIS_PROGRESS)) !== 17) return;
    if (p.getInventory().getFreeSlots() < 1) {
      event.handled = true;
      p.sendMessage("You need inventory space for the Temple key.");
      return;
    }
    p.setAttribute(VARDORVIS_PROGRESS, 18);
  }
  /** "npc-drops:kept": a Temple key that waits for its player's next login is theirs, as one picked up is. */
  function handleKeptLoot({ player: p, items }) {
    if (inChapter(p, "vardorvis") && Number(p.getAttribute(VARDORVIS_PROGRESS)) === 17
      && items.some((item) => item.getId() === I.TEMPLE_KEY_3)) p.setAttribute(VARDORVIS_PROGRESS, 18);
  }

  function handleDialogueLine(event) {
    opening.dialogueLine(event);
    stranglewood.keyLine(event);
    // The ruins cutscene's later shots, on the player's own lines (rsprox 1703 [2052], [2058]):
    // the arc west as he backs away, then the shot that finds Kasonde over the barricade.
    if (inRuinsScene(event.player)) {
      if (event.text === "I'm just going to quietly go over here now.") {
        event.after = () => {
          const sender = event.player.getPacketSender();
          sender.sendCameraMoveArc?.(1200, 3393, 1193, 3392, 600, 280, "ease_in_out_sine", true);
          sender.sendCameraRotateBy?.(0, -512, 280, "ease_in_out_sine");
        };
      } else if (event.text === "That was a close one.") {
        event.after = () => {
          ruinsCamShot(event.player, [1196, 3407, 380], [1192, 3401, 50]);
          event.player.getPacketSender().sendCameraRotateBy?.(0, -72, 70, "linear");
        };
      }
    }
    if (inChapter(event.player, "sucellus") && event.npcId === N.ASSASSIN_7) {
      // The voice's last line before the escape fade (1703, 174224).
      if (String(event.text ?? "").startsWith("Oh, I'm pretty good with those! Pass it through")
        && Number(event.player.getAttribute(SUCELLUS_CELL_PROGRESS)) === 6 && !event.player.getAttribute(SUCELLUS_CELL_ESCAPED)) {
        event.after = () => escapeSucellusCell(event.player);
      }
      if (event.text === "*sigh*" && event.player.getAttribute(SUCELLUS_CELL_ESCAPED)) event.after = () => {
        event.player.setAttribute(SUCELLUS_ASSASSIN_GONE, true);
        event.player.setAttribute(SUCELLUS_PRISON_PROGRESS, 22);
        api.emitCustomEvent("dt2:sucellus-prison-start", { player: event.player, area: event.player.getAttribute(SUCELLUS_AREA) });
      };
    }
    if (inChapter(event.player, "sucellus") && event.npcId === N.CAPTAIN_MALLETA
      && event.text === "Lovely! Thank you for your time.") {
      // 4 as she agrees; the next click on the door goes in (1703, 172156-172238).
      event.after = () => {
        event.player.setAttribute(SUCELLUS_CAPTAIN_ACCEPTED, true);
        syncNativeProgress(event.player);
      };
    }
    if (inChapter(event.player, "vardorvis")) {
      const progress = Number(event.player.getAttribute(VARDORVIS_PROGRESS)) || 0;
      // rsprox 1703 [1563] and 33620: the chapter moves on with these lines, not the goodbyes after them.
      // The line event fires as the chain is built: `before` sends them as the line shows.
      const at = (from, to) => {
        const previous = event.before;
        event.before = () => {
          previous?.();
          if ((Number(event.player.getAttribute(VARDORVIS_PROGRESS)) || 0) !== from) return;
          event.player.setAttribute(VARDORVIS_PROGRESS, to);
          syncNativeProgress(event.player);
        };
      };
      if (event.npcId === N.ELISSA && progress === 0 && event.text === "You'll find it in western Lovakengj. It's pretty hard to miss!") at(0, 1);
      if (event.npcId === N.BARUS && progress === 1
        && event.text === "Some botanist I think. His name escapes me, but I think he lived just south of the Hosidius Estate Agent.") at(1, 2);
      if (event.npcId === N.KASONDE && progress === 6 && event.text === "They'll be coming. We've got no chance up here. Head down below! Now!")
        event.after = () => event.player.setAttribute(VARDORVIS_PROGRESS, 7);
      if (event.npcId === N.KASONDE && progress === 7 && event.text === "What are you waiting for? They're coming! Quick, head down below!")
        event.after = () => event.player.setAttribute(VARDORVIS_PROGRESS, 8);
      if (event.npcId === N.KASONDE && progress === 9 && event.text === "I need to gather some additional ingredients from within the temple. I will meet you back here once I'm done.")
        event.after = () => event.player.setAttribute(VARDORVIS_PROGRESS, 11);
      if (event.npcId === N.KASONDE && progress === 10 && event.text === "Okay, I'll see if I can find them.")
        event.after = () => event.player.setAttribute(VARDORVIS_PROGRESS, 11);
      if (event.npcId === N.KASONDE && progress === 15 && event.text === "We're running out of time! I'm running out of time! Drink that potion. It should strengthen your immunity against the Strangler. Now go!")
        event.after = () => event.player.setAttribute(SERUM_DISCUSSED, true);
    }
    // After the quest his "Very well. Good luck." sends the player to the Leviathan site's
    // arrival (the site plugin answers), not into this chapter's copy of the Scar.
    if (event.player && [N.CATALYTIC_GUARDIAN, N.CATALYTIC_GUARDIAN_2].includes(event.npcId)
      && event.text === "Very well. Good luck." && stage(event.player) >= S.COMPLETE) {
      event.after = () => api.emitCustomEvent("leviathan:guardian-arrival", { player: event.player });
    }
    if (!inChapter(event?.player, "leviathan")) return;
    const scarNow = Number(event.player.getAttribute(SCAR_VARBIT_SENT)) || 0;
    // Persten's camp talks step dt2_scar where live does (rsprox 1703: 100942, 101564, 114774, 134437, 147720).
    const scarLines = [
      ["And there I was thinking you'd come here just for me", 12, "before"],
      ["Two are blocked right now, but I'll get that sorted", 14, "before", SCAR_PERSTEN_TALKED],
      ["Well I definitely wouldn't complain, but it's actually this other artefact I'm more interested in.", 22, "after", SCAR_PERSTEN_ROOM1_TALKED],
      ["I guess there's only one way to find out.", 30, "after", SCAR_PERSTEN_ROOM2_TALKED],
      ["Hang on... How do you know about...", 38, "after", SCAR_PERSTEN_ROOM3_TALKED],
    ];
    const scarLine = event.npcId === N.WIZARD_PERSTEN_5 || !event.npcId
      ? scarLines.find(([text, value]) => String(event.text ?? "").startsWith(text) && scarNow < value) : null;
    // The talk's saved flag goes with its value, so a relog mid-talk doesn't skip ahead.
    if (scarLine) event[scarLine[2]] = () => {
      if (scarLine[3]) event.player.setAttribute(scarLine[3], true);
      setScarVarbit(event.player, scarLine[1]);
      const camp = event.player.getAttribute(ATTR_SCAR_AREA);
      if (scarLine[1] === 14) revealScarMazeEntry(event.player, camp);
      else if (scarLine[1] === 22 || scarLine[1] === 30) revealScarMazeTwoEntry(event.player, camp);
    };
    if (![N.CATALYTIC_GUARDIAN, N.CATALYTIC_GUARDIAN_2].includes(event.npcId)) return;
    if (event.text === "Are you ready to enter the Scar?" && scarNow < 4) {
      event.before = () => setScarVarbit(event.player, 4); // rsprox 1703:92898
    }
    if (event.text === "How unexpected. The Great Guardian will need to be informed.") {
      event.before = () => { event.player.setAttribute(SCAR_GUARDIAN_RETURNED, true); syncNativeProgress(event.player); };
    }
    const first = event.text === "Then may your death come quick, human. Good luck.";
    if (first || event.text === "Very well. Good luck.") {
      event.after = () => rideToTheScar(event.player, first);
    }
  }

  /** The Scar's dt2_scar value from the saved progress (re-sent at login). */
  function scarProgress(p) {
    return p.getAttribute(SCAR_LEVIATHAN_DEBRIS_SEARCHED) ? 48
      : p.getAttribute(SCAR_PERSTEN_LEFT_SHIP) ? 46
        : p.getAttribute(SCAR_SHIP_REACHED) ? 44 // the stepping stone (rsprox 1703)
        : p.getAttribute(SCAR_LEVIATHAN_KILLED) ? 42
          : p.getAttribute(SCAR_LEVIATHAN_READY) ? 38
      : p.getAttribute(SCAR_PERSTEN_ROOM3_TALKED) ? 38
        : p.getAttribute(SCAR_BOAT3_BURNED) ? 36
          : p.getAttribute(SCAR_MAZE_THREE_ACTIVE) ? 32
            : p.getAttribute(SCAR_PERSTEN_ROOM2_TALKED) ? 30
      : p.getAttribute(SCAR_BOAT2_BURNED) ? 28
        : p.getAttribute(SCAR_MAZE_TWO_ENTERED) ? 24
          : p.getAttribute(SCAR_PERSTEN_ROOM1_TALKED) ? 22
            : p.getAttribute(SCAR_BOAT_BURNED) ? 20
              : p.getAttribute(SCAR_MAZE_ONE_ENTERED) ? 16
                : p.getAttribute(SCAR_PERSTEN_TALKED) ? 14
                  : p.getAttribute(SCAR_BOAT_TRIED) ? 10
                    : p.getAttribute(SCAR_DEMONS_DEFEATED) ? 8
                      : p.getAttribute(SCAR_GUARDIAN_ACCEPTED) ? 6 : 2;
  }
  function setScarVarbit(p, value) {
    p.setAttribute(SCAR_VARBIT_SENT, value);
    p.getPacketSender().sendVarbit(SCAR_VARBIT, value);
    // The main dt2 varbit steps with the chapter's milestones on the same tick (rsprox 1703: 4 -> 6 with 54 -> 56).
    syncNativeProgress(p);
  }

  // Saves from before the meetings were counted only kept the first one.
  const pursuerMeetings = (p) => Math.max(Number(p.getAttribute(PURSUER_EVENTS)) || 0, p.getAttribute(ATTR_FIRST_MEDALLION_MEETING) ? 1 : 0);
  // rsprox 1703 drops the medallion at 3091,9261 when the Figure dies. It is owner-only and,
  // since the cell can't be left without it, comes back whenever it is gone unclaimed: the
  // floor drop expired, or a restart or relog lost it. One drop at a time, none once carried.
  const LAST_MEDALLION_DROP_TILE = [3091, 9261, 0];
  function lastMedallionUnclaimed(p) {
    return !!p && inLastMedallionTrial(p) && p.getAttribute(FINAL_FIGURE_DEFEATED) === true && !has(p, lastMedallion(p));
  }
  function ensureLastMedallionDrop(p) {
    if (!lastMedallionUnclaimed(p)) return false;
    const manager = api.getItemOnGroundManager?.();
    if (!manager?.registerLocation) return false;
    const medallion = lastMedallion(p);
    const tile = new api.core.Location(...LAST_MEDALLION_DROP_TILE);
    const privateArea = p.getPrivateArea?.() ?? null;
    if (manager.getGroundItem?.(p.getUsername(), medallion, tile, privateArea)) return false;
    manager.registerLocation(p, new Item(medallion, 1), tile, privateArea, { goesGlobal: false });
    return true;
  }
  const CHAPTER_MEDALLION_NAMES = {
    vardorvis: "Vardorvis' medallion", leviathan: "Perseriya's medallion", sucellus: "Sucellus' medallion", whisperer: "Whisperer's medallion",
  };
  // rsprox 1703, at the smoke bomb: the last chapter's done value, dt2 96 -> 100 and 15159 1 -> 0 on
  // the tick the medallion leaves the inventory.
  function giveSmithLastMedallion(p) {
    const key = lastChapter(p);
    p.getInventory().deleteNumber(chapterMedallion(key), 1);
    p.setAttribute(STATUES_PLACED, placedMask(p) | (1 << CHAPTERS[key].statue));
    recordMedallionPlaced(p, key);
    setStage(p, S.FINALE);
    syncNativeProgress(p);
  }
  const carriesUnplacedMedallion = (p) => CHAPTER_KEYS.some(key => !chapterPlaced(p, key) && has(p, chapterMedallion(key)));
  // rsprox 1703, the second medallion: dt2_pursuer_overworld_combat appears west of the vault
  // door, shouts and is pointed at by a hint arrow, with dt2 +2; the next door click enters
  // the vault and she is gone. That she only waits there is what this capture shows.
  const VAULT_PURSUER_TILE = [3506, 2971, 0];
  const VAULT_PURSUER_ARRIVAL = { seq: 715, spotanim: 504, sound: 201, music: 747 }; // 747: A Worthy Foe
  function ambushAtVaultDoor(p) {
    removeVaultPursuer(p);
    const npc = api.spawnNpc({ id: N.MYSTERIOUS_FIGURE_4, x: VAULT_PURSUER_TILE[0], y: VAULT_PURSUER_TILE[1], z: VAULT_PURSUER_TILE[2],
      wanderRadius: 0, owner: p, ownerOnly: true });
    if (!npc) return;
    let owned = spawned.get(p);
    if (!owned) spawned.set(p, owned = {});
    owned.vaultPursuer = npc;
    // rsprox 1703:166592-166604: she arrives with seq 715, spotanim 504 and sound 201, facing the player;
    // "A Worthy Foe" unlocks and plays, and the line is also a type-116 message.
    const line = `${p.getDisplayName()}! Hand over the medallion!`;
    npc.performAnimation?.(new api.core.Animation(VAULT_PURSUER_ARRIVAL.seq));
    npc.performGraphic?.(new api.core.Graphic(VAULT_PURSUER_ARRIVAL.spotanim));
    npc.setPositionToFace?.(p.getLocation());
    npc.forceChat?.(line);
    api.emitCustomEvent("music:unlock-track", { player: p, trackId: VAULT_PURSUER_ARRIVAL.music });
    p.getPacketSender().sendTypedMessage?.(116, `Mysterious Figure|${line}`);
    p.getPacketSender().sendSong?.(VAULT_PURSUER_ARRIVAL.music);
    p.getPacketSender().sendSound(VAULT_PURSUER_ARRIVAL.sound, 0, 0);
    p.getPacketSender().sendEntityHint?.(npc);
  }
  /**
   * The third meeting is a house ambush, whichever chapter it falls in (1703, 230506-230543: after
   * Sucellus' medallion, a house teleport). 15176 goes 1 then 2 and dt2 +2; Mysterious Figure 12300
   * stands four tiles north and one east of the arrival, facing the player, with an overhead, the
   * same line as a type-116 message and a hint arrow, music "A Worthy Foe", and attacks, two ticks
   * after the house's loading screen opens (11314 -> 11316). The Wiki: she says "Welcome home" or
   * "Nice house"; she stays until the medallion is delivered, so each later entry while it is carried
   * unplaced (a relog included) meets her again with "Welcome back" or "I'm still here"; Build mode
   * avoids her.
   */
  const POH_PURSUER_VARBIT = 15176;
  const POH_PURSUER_DELAY = 2;
  const POH_PURSUER_MUSIC = 747; // A Worthy Foe
  const POH_PURSUER_LINES = {
    first: ["Welcome home, %s. Now, give me the medallion!", "Nice house, %s. Now, give me the medallion!"],
    again: ["Welcome back, %s. Now, give me the medallion!", "I'm still here, %s. Now, give me the medallion!"],
  };
  function ambushInHouse({ player: p, buildingMode }) {
    if (!p || buildingMode === true || stage(p) !== S.CHAPTERS || lastChapter(p)) return;
    const meetings = pursuerMeetings(p);
    if (meetings < 2 || placedCount(p) < 2 || !carriesUnplacedMedallion(p)) return;
    const first = meetings === 2;
    const entered = p.getPrivateArea?.();
    nextTicks(p, POH_PURSUER_DELAY, () => {
      const house = p.getPrivateArea?.();
      if (!house || house !== entered || !carriesUnplacedMedallion(p)) return;
      if (first) {
        p.setAttribute(PURSUER_EVENTS, 3);
        p.getPacketSender().sendVarbit(POH_PURSUER_VARBIT, 1);
        p.getPacketSender().sendVarbit(POH_PURSUER_VARBIT, 2);
        syncNativeProgress(p);
      }
      const here = p.getLocation();
      removeVaultPursuer(p);
      const npc = api.spawnNpc({ id: N.MYSTERIOUS_FIGURE_4, x: here.getX() + 1, y: here.getY() + 4, z: here.getZ(),
        wanderRadius: 0, owner: p, ownerOnly: true });
      if (!npc) return;
      npc.__skipDefaultRespawn = true;
      house?.enter?.(npc);
      let owned = spawned.get(p);
      if (!owned) spawned.set(p, owned = {});
      owned.vaultPursuer = npc;
      const lines = POH_PURSUER_LINES[first ? "first" : "again"];
      const line = lines[Math.floor(Math.random() * lines.length)].replace("%s", p.getDisplayName());
      npc.setPositionToFace?.(here);
      npc.forceChat?.(line);
      p.getPacketSender().sendTypedMessage?.(116, `Mysterious Figure|${line}`);
      p.getPacketSender().sendEntityHint?.(npc);
      p.getPacketSender().sendSong?.(POH_PURSUER_MUSIC);
      npc.getCombat?.()?.attack?.(p);
    });
  }
  function removeVaultPursuer(p) {
    const owned = spawned.get(p);
    if (!owned?.vaultPursuer) return;
    api.removeNpc(owned.vaultPursuer);
    owned.vaultPursuer = null;
    p.getPacketSender().sendEntityHintRemoval?.(false);
  }
  // Logging out of a chapter's instance leaves the player at its exit (instanceExit), and
  // recoverFromLostInstance does the same after a restart: only a login there resumes it.
  const SUCELLUS_EXIT = [2927, 10353, 0], SCAR_EXIT = [3610, 9473, 0];
  function atInstanceExit(p, [ex, ey, ez]) {
    const location = p.getLocation?.();
    const x = location?.getX?.() ?? location?.x;
    const y = location?.getY?.() ?? location?.y;
    const z = location?.getZ?.() ?? location?.z ?? 0;
    return z === ez && Math.abs(x - ex) <= 3 && Math.abs(y - ey) <= 3;
  }
  const atSucellusExit = (p) => atInstanceExit(p, SUCELLUS_EXIT);
  function handleLogin({ player: p }) {
    migrateChapterStage(p);
    recoverFromLostInstance(p);
    returnStrandedGear(p);
    finale.handleLogin(p);
    if (stage(p) === S.FINALE && p.getAttribute(FINAL_WIGHTS_STARTED) === true
      && !p.getAttribute(FINAL_WIGHTS_COMPLETE)) {
      const activeArea = p.getPrivateArea?.();
      if (!(activeArea instanceof FinalVaultArea) || activeArea !== p.getAttribute(FINAL_ROOM)) {
        // The private room is session-scoped. A saved unfinished flag at a
        // public location must not recreate the fight or attack the player on login.
        resetUnfinishedFinalWights(p);
      }
    }
    syncNativeProgress(p);
    p.getPacketSender().sendVarbit(15116, Number(p.getAttribute(TOTEM_MASK)) || (p.getAttribute(TOTEMS_CHARGED) ? 15 : 0));
    if (inChapter(p, "vardorvis") && p.getAttribute(STRANGLEWOOD_CITY_ENTERED)) spawnSurfaceKasonde(p);
    if (inChapter(p, "whisperer")) {
      let state = p.getAttribute(LASSAR) ?? {};
      const location = p.getLocation?.();
      const x = location?.getX?.() ?? location?.x;
      const y = location?.getY?.() ?? location?.y;
      // Death can respawn a player outside Lassar while the per-player realm
      // flag is persisted. Treat that world spawn as a material-realm recovery
      // without discarding the earned device/brazier puzzle state.
      const inShadowMap = Number.isFinite(x) && Number.isFinite(y)
        && x >= 2290 && x <= 2450 && y >= 6280 && y <= 6480;
      if (state.inShadow && !inShadowMap) state = { ...state, inShadow: false };
      // The live boss is session-scoped. A disconnect loses the active fight;
      // require the player to disturb the Odd Figure again instead of spawning
      // an attacking boss automatically at the saved cathedral position.
      if (state.whispererStarted && !state.whispererDefeated) {
        state = { ...state, inShadow: false, whispererStarted: false };
      }
      setLassar(p, state);
    }
    // Logging out of Ghorrock Prison leaves the player at its exit (instanceExit); only a
    // login there resumes the prison, since another chapter may be in progress elsewhere.
    if (inChapter(p, "sucellus") && !chapterFound(p, "sucellus") && atSucellusExit(p)) {
      const escaped = p.getAttribute(SUCELLUS_CELL_ESCAPED) === true;
      const defeated = p.getAttribute(SUCELLUS_DEFEATED) === true;
      if (p.getAttribute(SUCELLUS_CELL_ENTERED) || escaped || defeated) {
        if (!escaped && !defeated) storeSucellusPrisonGear(p);
        if (escaped || defeated) resumeSucellusPrison(p);
        else p.moveTo(enterSucellusArea(p, false).tile(...SUCELLUS_CELL_LANDING));
      }
    }
    if (!inChapter(p, "leviathan")) return;
    const value = scarProgress(p);
    setScarVarbit(p, value);
    p.getPacketSender().sendVarbit(SCAR_GROWTH_STEP_VARBIT, Number(p.getAttribute(SCAR_GROWTH_STEP)) || 0);
    if (p.getAttribute(SCAR_AXON_ROOM_COMPLETE)) p.setAttribute(SCAR_AXON_TERMINALS, SCAR_AXON_PATHS.length);
    p.getPacketSender().sendVarbit(15220, Number(p.getAttribute(SCAR_AXON_TERMINALS)) || 0);
    p.getPacketSender().sendVarbit(15221, (p.getAttribute(SCAR_NERVE_ROOM_TWO_REPAIRED) ?? []).length);
    scarCatalystOrder(p);
    const challenges = p.getAttribute(SCAR_MAZE_THREE_ACTIVE)
      ? [p.getAttribute(SCAR_MEMORY_COMPLETE), p.getAttribute(SCAR_LEECH_COMPLETE), p.getAttribute(SCAR_TREE_COMPLETE)]
      : p.getAttribute(SCAR_MAZE_TWO_ENTERED)
        ? [p.getAttribute(SCAR_AXON_ROOM_COMPLETE), p.getAttribute(SCAR_NERVE_ROOM_TWO_COMPLETE), p.getAttribute(SCAR_SUMMON_ROOM_COMPLETE)]
        : [p.getAttribute(SCAR_TETHER_DESTROYED), (Number(p.getAttribute(SCAR_CATALYST_PROGRESS)) || 0) >= SCAR_CATALYST_NERVES,
          p.getAttribute("desert-treasure-ii:scar-growth-complete")];
    challenges.forEach((done, index) => p.getPacketSender().sendVarbit(15258 + index, done ? 1 : 0));
    p.getPacketSender().sendVarbit(15261, p.getAttribute(SCAR_BOAT3_ROOM)
      ? 1 : p.getAttribute("desert-treasure-ii:scar-boat-room-two") ? 1 : 0);
    if (p.getAttribute(SCAR_MAZE_THREE_ACTIVE)) {
      p.getPacketSender().sendVarbit(15211, Number(p.getAttribute(SCAR_MAZE_THREE_AIR)) || 100);
      p.getPacketSender().sendVarbit(15212, Number(p.getAttribute(SCAR_MEMORY_STEP)) || 0);
      (p.getAttribute(SCAR_MEMORY_ORDER) ?? []).forEach((value, index) => p.getPacketSender().sendVarbit(15213 + index, value));
      p.getPacketSender().sendVarbit(15210, (p.getAttribute(SCAR_LEECH_GROWTHS_REPAIRED) ?? []).length);
      p.getPacketSender().sendVarbit(15219, Number(p.getAttribute(SCAR_BLOOD_RED_COUNT)) || 0);
      p.getPacketSender().sendVarbit(15218, Number(p.getAttribute(SCAR_BLOOD_WHITE_COUNT)) || 0);
    }
    if (!p.getAttribute(SCAR_MAZE_TWO_ENTERED) && !p.getAttribute(SCAR_MAZE_THREE_ACTIVE)) {
      const repaired = p.getAttribute("desert-treasure-ii:scar-growth-repaired") ?? [];
      p.getPacketSender().sendVarbit(SCAR_GROWTH_LIT_VARBIT, repaired.length);
      if (repaired.length === SCAR_GROWTHS.length) {
        let order = p.getAttribute(SCAR_GROWTH_ORDER);
        if (!Array.isArray(order) || order.length !== SCAR_ENERGY_RUNES.length) {
          order = shuffled(SCAR_ENERGY_RUNES);
          p.setAttribute(SCAR_GROWTH_ORDER, order);
        }
        SCAR_GROWTH_ORDER_VARBITS.forEach((id, index) => p.getPacketSender().sendVarbit(id, order[index]));
        SCAR_ENERGIES.forEach((energy) => p.getPacketSender().sendVarbit(energy.state,
          (Number(p.getAttribute(SCAR_GROWTH_STEP)) || 0) > order.indexOf(energy.rune) ? 2 : 1));
        p.getPacketSender().sendVarbit(SCAR_GROWTH_STEP_VARBIT, Number(p.getAttribute(SCAR_GROWTH_STEP)) || 0);
      }
    }
    // The varbits above go out wherever the player is; the Scar itself only resumes at its exit,
    // since another chapter may be in progress elsewhere.
    if (!atInstanceExit(p, SCAR_EXIT)) return;
    if (p.getAttribute(SCAR_BOAT_TRIED) && !p.getAttribute(ATTR_SCAR_AREA)) enterScar(p);
    if (p.getAttribute(SCAR_LEVIATHAN_KILLED)) {
      enterLeviathanArea(p);
    } else if (p.getAttribute(SCAR_MAZE_THREE_ACTIVE)
      && !(p.getAttribute(ATTR_SCAR_MAZE_THREE) instanceof ScarMazeThreeArea)) enterScarMazeThree(p);
    else if (p.getAttribute(SCAR_MAZE_TWO_ENTERED) && !p.getAttribute(SCAR_BOAT2_BURNED)
      && !(p.getAttribute(ATTR_SCAR_MAZE_TWO) instanceof ScarMazeTwoArea)) enterScarMazeTwo(p);
    else if (p.getAttribute(SCAR_MAZE_ONE_ENTERED) && !p.getAttribute(SCAR_BOAT_BURNED)
      && !(p.getAttribute(ATTR_SCAR_MAZE_ONE) instanceof ScarMazeOneArea)) enterScarMazeOne(p);
    else if (p.getAttribute(SCAR_BOAT_TRIED) && !p.getAttribute(ATTR_SCAR_AREA)) enterScar(p);
  }

  function spawnTempleKasonde(p, area) {
    let owned = spawned.get(p);
    if (!owned) spawned.set(p, owned = {});
    const progress = Number(p.getAttribute(VARDORVIS_PROGRESS)) || 0;
    if (progress >= 21) return null;
    const key = progress >= 20 ? "kasondeInjured" : progress >= 19 ? "kasondeBoss" : "templeKasonde";
    if (owned[key]?.isRegistered?.()) return owned[key];
    const npcId = progress >= 20 ? N.KASONDE_9 : progress >= 19 ? N.KASONDE_7 : N.KASONDE_3;
    const npc = api.core.NPC.create(npcId, area.tile(...stranglewood.templeKasondeTile(p), 0));
    npc.setOwner?.(p);
    npc.setOwnerOnly?.(true);
    npc.__skipDefaultRespawn = true;
    area.add(npc);
    api.core.World.getAddNPCQueue().push(npc);
    owned[key] = npc;
    if (progress === 19) npc.getCombat?.()?.attack?.(p);
    return npc;
  }

  function leaveVault(p) {
    const area = p.getAttribute(ATTR_VAULT_AREA);
    if (!(area instanceof AncientVaultArea) || area.isDestroyed()) return false;
    area.leave(p, false);
    area.postLeave(p, false);
    area.destroy();
    p.setAttribute(ATTR_VAULT_AREA, null);
    p.setAttribute(ATTR_VAULT_SMITH, null);
    p.moveTo(new api.core.Location(3510, 2971, 0));
    return true;
  }

  function leaveWarRoom(p) {
    const area = p.getAttribute(ATTR_WAR_ROOM);
    if (!(area instanceof WarRoomArea) || area.isDestroyed()) return false;
    area.leave(p, false);
    area.postLeave(p, false);
    area.destroy();
    p.setAttribute(ATTR_WAR_ROOM, null);
    opening.banikanUnfollow(p, spawned.get(p)?.banikan);
    p.moveTo(new api.core.Location(3411, 9813, 0));
    return true;
  }

  function warRoomSourceTile(p, location) {
    const area = p.getAttribute(ATTR_WAR_ROOM);
    if (!area || typeof area.getBaseX !== "function" || typeof area.getBaseY !== "function" || area.isDestroyed?.() || !location) return null;
    const x = location.x - area.getBaseX() + 2760;
    const y = location.y - area.getBaseY() + 6424;
    return x >= 2760 && x < 2808 && y >= 6424 && y < 6464 ? { x, y } : null;
  }

  function vaultSourceTile(p, location) {
    const area = p.getAttribute(ATTR_VAULT_AREA);
    if (!area || typeof area.getBaseX !== "function" || typeof area.getBaseY !== "function" || area.isDestroyed?.() || !location) return null;
    const x = location.x - area.getBaseX() + 3904;
    const y = location.y - area.getBaseY() + 9600;
    return x >= 3904 && x < 3968 && y >= 9600 && y < 9664 ? { x, y } : null;
  }

  function finalRoomSourceTile(p, location) {
    const area = p.getAttribute(FINAL_ROOM);
    if (!(area instanceof FinalVaultArea) || area.isDestroyed?.() || !location) return null;
    const x = location.x - area.getBaseX() + 3264;
    const y = location.y - area.getBaseY() + 6400;
    return x >= 3264 && x < 3320 && y >= 6400 && y < 6464 ? { x, y } : null;
  }

  function hideoutSourceTile(p, location) {
    const area = p.getAttribute(ATTR_STRANGLEWOOD_HIDEOUT);
    if (!(area instanceof StranglewoodHideoutArea) || area.isDestroyed?.() || !location) return null;
    const x = location.x - area.getBaseX() + 1160;
    const y = location.y - area.getBaseY() + 9736;
    return x >= 1160 && x < 1216 && y >= 9736 && y < 9784 ? { x, y } : null;
  }

  function templeSourceTile(p, location) {
    const area = p.getAttribute(ATTR_STRANGLEWOOD_TEMPLE);
    if (!(area instanceof StranglewoodTempleArea) || area.isDestroyed?.() || !location) return null;
    const x = location.x - area.getBaseX() + 1176;
    const y = location.y - area.getBaseY() + 9808;
    return x >= 1176 && x < 1192 && y >= 9808 && y < 9848 ? { x, y } : null;
  }

  function vardorvisSourceTile() {
    return null; // The boss plugin's site handles its own rocks.
  }

  function scarSourceTile(p, location) {
    const area = p.getAttribute(ATTR_SCAR_AREA);
    if (!(area instanceof ScarArea) || area.isDestroyed?.() || !location) return null;
    const x = location.x - area.getBaseX() + 2000;
    const y = location.y - area.getBaseY() + 6400;
    return x >= 2000 && x < 2072 && y >= 6400 && y < 6464 ? { x, y } : null;
  }

  function leviathanSourceTile(p, location) {
    const area = p.getAttribute(ATTR_LEVIATHAN_AREA);
    if (!(area instanceof LeviathanArea) || area.isDestroyed?.() || !location) return null;
    const x = location.x - area.getBaseX() + 2056;
    const y = location.y - area.getBaseY() + 6336;
    return x >= 2056 && x < 2112 && y >= 6336 && y < 6400 ? { x, y } : null;
  }

  function sucellusSourceTile(p, location) {
    const area = p.getAttribute(SUCELLUS_AREA);
    if (!(area instanceof SucellusArea) || area.isDestroyed?.() || !location) return null;
    const x = location.x - area.getBaseX() + 2872;
    const y = location.y - area.getBaseY() + 6336;
    const z = location.z ?? location.getZ?.() ?? 0;
    return x >= 2872 && x < 3064 && y >= 6336 && y < 6472 ? { x, y, z } : null;
  }

  function routeSucellusVat(event) {
    const p = event.player;
    const area = p?.getAttribute(SUCELLUS_AREA);
    if (!inChapter(p, "sucellus") || !(area instanceof SucellusArea) || area !== p.getPrivateArea?.()
      || ![O.FERMENTATION_VAT, O.FERMENTATION_VAT_2, O.FERMENTATION_VAT_3, O.FERMENTATION_VAT_4,
        O.FERMENTATION_VAT_5, O.FERMENTATION_VAT_6, O.FERMENTATION_VAT_7, O.FERMENTATION_VAT_8].includes(event.objectId)) return;
    const location = event.object?.getLocation?.();
    const source = sucellusSourceTile(p, location && {
      x: location.getX(), y: location.getY(), z: location.getZ(),
    });
    if (source?.z !== 0 || source.x !== 3034 || source.y !== 6438) return;

    // The west cache vat's rotation puts every vanilla path endpoint behind its solid
    // footprint. This is the clear, reachable tile immediately east of the vat.
    const approach = area.tile(164, 103, 0);
    event.destination = { x: approach.getX(), y: approach.getY(), z: 0 };
  }

  /**
   * Burning one of the three shipwrecks (49423), in whichever passage the player stands. The
   * passages are the quest's (one = 2160, two = 1696, three = 1856); their tablets come in that order.
   */
  function burnScarShipwreck(p, mazeTile, mazeTwoTile, mazeThreeTile) {
    if (!inChapter(p, "leviathan")) return false;
    const passage = mazeTile?.x === 2234 && mazeTile.y === 6407 && p.getAttribute(SCAR_BOAT_ROOM)
      ? { first: true, burned: SCAR_BOAT_BURNED, tablet: I.OLD_TABLET, read: SCAR_OLD_TABLET_READ, readProgress: 18,
        value: 20, area: ATTR_SCAR_MAZE_ONE, leave: (player) => player.setAttribute(SCAR_BOAT_ROOM, false) }
      : mazeTwoTile?.x === 1786 && mazeTwoTile.y === 6453 && p.getAttribute("desert-treasure-ii:scar-boat-room-two")
        ? { burned: SCAR_BOAT2_BURNED, tablet: I.DAMP_TABLET, read: "desert-treasure-ii:scar-boat-room-two-tablet-read",
          readProgress: 26, value: 28, area: ATTR_SCAR_MAZE_TWO, leave: (player) => {
            player.setAttribute("desert-treasure-ii:scar-boat-room-two", false);
            player.setAttribute(SCAR_NERVE_ROOM_TWO_ACTIVE, false);
          } }
        : mazeThreeTile?.x === 1912 && mazeThreeTile.y === 6454 && p.getAttribute(SCAR_BOAT3_ROOM)
          ? { burned: SCAR_BOAT3_BURNED, tablet: I.DAMP_TABLET_2, read: "desert-treasure-ii:scar-boat3-tablet-read",
            readProgress: 34, value: 36, area: ATTR_SCAR_MAZE_THREE, leave: (player) => {
              player.setAttribute(SCAR_BOAT3_ROOM, false);
              player.setAttribute(SCAR_MAZE_THREE_ACTIVE, false);
              player.setAttribute(SCAR_MEMORY_UNDERWATER, false);
            } }
          : null;
    return !!passage && scarLive.burnShip(p, passage);
  }

  function scarMazeSourceTile(p, location) {
    const area = p.getAttribute(ATTR_SCAR_MAZE_ONE);
    if (!(area instanceof ScarMazeOneArea) || area.isDestroyed?.() || !location) return null;
    const x = location.x - area.getBaseX() + 2160;
    const y = location.y - area.getBaseY() + 6400;
    return x >= 2160 && x < 2248 && y >= 6400 && y < 6472 ? { x, y } : null;
  }

  function scarMazeTwoSourceTile(p, location) {
    const area = p.getAttribute(ATTR_SCAR_MAZE_TWO);
    if (!(area instanceof ScarMazeTwoArea) || area.isDestroyed?.() || !location) return null;
    const x = location.x - area.getBaseX() + 1696;
    const y = location.y - area.getBaseY() + 6400;
    return x >= 1696 && x < 1792 && y >= 6400 && y < 6464 ? { x, y } : null;
  }

  function scarMazeThreeSourceTile(p, location) {
    const area = p.getAttribute(ATTR_SCAR_MAZE_THREE);
    if (!(area instanceof ScarMazeThreeArea) || area.isDestroyed?.() || !location) return null;
    const x = location.x - area.getBaseX() + 1856;
    const y = location.y - area.getBaseY() + 6400;
    return x >= 1856 && x < 1928 && y >= 6400 && y < 6472 ? { x, y } : null;
  }

  function handleScarStoneRoute(event) {
    if (event.clickType !== 1) return;
    const p = event.player;
    const leviathan = p?.getAttribute(ATTR_LEVIATHAN_AREA);
    const loc = event.object?.getLocation?.();
    if (leviathan instanceof LeviathanArea && !leviathan.isDestroyed() && loc) {
      const source = leviathanSourceTile(p, { x: loc.getX(), y: loc.getY() });
      let approach;
      if (event.objectId === 47593 && source?.x === 2070 && source.y === 6368) {
        approach = leviathan.tile(13, 32, 0);
      } else if ([47594, 49210].includes(event.objectId) && source?.x === 2091 && source.y === 6380) {
        approach = leviathan.tile(34, 44, 0);
      } else if ([49529, 49210].includes(event.objectId) && source?.x === 2096 && source.y === 6382) {
        approach = leviathan.tile(38, 46, 0);
      }
      if (approach) {
        event.destination = { x: approach.getX(), y: approach.getY(), z: 0 };
        return;
      }
    }
    if (event.objectId !== 49209) return;
    const area = p?.getAttribute(ATTR_SCAR_AREA);
    const objectLoc = event.object?.getLocation?.();
    if (!(area instanceof ScarArea) || area.isDestroyed?.() || !objectLoc) return;
    const stone = scarSourceTile(p, { x: objectLoc.getX(), y: objectLoc.getY() });
    if (!stone || ![[2031, 6430], [2033, 6430]].some(([x, y]) => stone.x === x && stone.y === y)) return;
    const current = p.getLocation();
    const sourceX = current.getX() - area.getBaseX() + 2000;
    // Either stone is crossed from the bank: 2029 on the west, 2035 on the east.
    const approachX = sourceX <= stone.x ? 2029 : 2035;
    const approach = area.tile(approachX - 2000, stone.y - 6400, 0);
    event.destination = { x: approach.getX(), y: approach.getY(), z: 0 };
  }

  function leaveVardorvisArena(p) {
    // The boss plugin's site handles its rocks; this only forgets it.
    p.setAttribute(ATTR_VARDORVIS_AREA, null);
    return false;
  }

  /**
   * The Figure has taken the last medallion (rsprox 1703 t16397): it is missing as the story and comes back by her
   * own drop, so nothing else may give it. Found but not yet taken, it can be lost like the others.
   */
  function lastMedallionTaken(p) {
    return inLastMedallionTrial(p) && [FINAL_CELL_ACTIVE, FINAL_FIGURE_STARTED, FINAL_FIGURE_DEFEATED].some((key) => p.getAttribute(key));
  }
  /**
   * Whether the chapter's chest, debris or remains hold its medallion: until it is on its statue the Wiki has a lost
   * one had again from where it was found, but only when the player has none anywhere.
   */
  function medallionClaimable(p, key) {
    return inChapter(p, key) && !lastMedallionTaken(p) && !ownsAnywhere(api, p, chapterMedallion(key));
  }
  function whispererMedallionOpen(p) {
    return inChapter(p, "whisperer") && !lastMedallionTaken(p);
  }

  function syncWhispererRemains(p, state = p?.getAttribute?.(LASSAR) ?? {}) {
    const existing = whispererRemains.get(p);
    const shouldExist = state.whispererDefeated === true && medallionClaimable(p, "whisperer");
    if (shouldExist && !existing) {
      // The boss's death tile, sent by the Whisperer plugin (rsprox 1703, 309713). The cache
      // loc has no map placement; register it only for the player who earned the kill.
      const [x, y] = Array.isArray(state.remains) ? state.remains : [2656, 6370];
      const object = new api.core.GameObject(47578, new api.core.Location(x, y, 0), 10, 2, null).setOwner(p);
      api.core.ObjectManager.register(object, true);
      whispererRemains.set(p, object);
    } else if (!shouldExist && existing) {
      api.core.ObjectManager.deregister(existing, true);
      whispererRemains.delete(p);
    }
  }

  function removeWhispererRemains({ player: p }) {
    const object = p && whispererRemains.get(p);
    if (object) api.core.ObjectManager.deregister(object, true);
    if (p) whispererRemains.delete(p);
  }

  function handleLassarPlayerDeath({ player: p }) {
    if (!p) return;
    // The finale reads final-altar-scene to close the altar chat, so it runs before the flag clears.
    finale.handleDeath(p);
    // A death mid-scene (poison, say) ends the scene: its flag would otherwise refuse the next
    // unrelated chat's Escape, and its tabs and minimap would stay hidden.
    if (inDt2Scene(p)) {
      p.setAttribute("desert-treasure-ii:vault-scene", false);
      p.setAttribute("desert-treasure-ii:final-altar-scene", false);
      // An abandoned first-medallion meeting: its pending flag would hold every later chat, and
      // its figure would wait by the door for a player who died. A death inside its fade opens it.
      if (p.getAttribute("desert-treasure-ii:first-medallion-meeting-pending") === true) {
        p.setAttribute("desert-treasure-ii:first-medallion-meeting-pending", false);
        const meeting = spawned.get(p);
        if (meeting?.meetingFigure) { api.removeNpc(meeting.meetingFigure); meeting.meetingFigure = null; }
      }
      if (ruinsStarted.has(p)) { ghorrock.reopen(p, ruinsBlack.get(p)); ruinsBlack.delete(p); } // died before the ruins scene's fade-in tick
      p.__dt2BoardingScene = null;
      stranglewood?.leaveCutscene?.(p); // with its chat: the argument can open while the player is dying
      setCutsceneInterface(p, false);
      p.getPacketSender().sendCameraReset?.();
    }
    // Dying in the Stranglewood clears the meter and its HUD, and the Kasonde fight; his boss HUD goes as they leave the temple.
    infection.areaLeave(p);
    infection.reset(p);
    const temple = p.getAttribute(ATTR_STRANGLEWOOD_TEMPLE);
    if (temple?.kasondeFight) {
      for (const pool of temple.kasondeFight.pools ?? []) {
        p.getPacketSender().sendObjectRemoval(pool.object);
        api.core.ObjectManager.deregister(pool.object, false);
      }
      temple.kasondeFight = null;
    }
    if (stage(p) === S.FINALE && !p.getAttribute(FINAL_WIGHTS_COMPLETE)) {
      // Once the reveal's final dialogue action started the trial, deaths can
      // reset the fight without forcing the completed story scene to replay.
      const revealComplete = p.getAttribute(FINAL_WIGHTS_STARTED) === true
        || p.getAttribute("desert-treasure-ii:final-cutscene-started") === true;
      const area = p.getAttribute(FINAL_ROOM);
      if (area instanceof FinalVaultArea) {
        area.leave?.(p, false);
        area.postLeave?.(p, false);
        area.destroy?.();
        p.setAttribute(FINAL_ROOM, null);
      }
      const owned = spawned.get(p);
      if (owned) owned.finalWight = null;
      p.setAttribute("desert-treasure-ii:final-cutscene-started", revealComplete);
      p.setAttribute(FINAL_WIGHT_INDEX, 0);
      p.setAttribute(FINAL_WIGHTS_STARTED, false);
      // shortcut: 1703 has no death here; the player respawns as usual and the trial restarts on the
      // next entry, with no line of ours (the old one claimed a return to the vault that never happens).
      return;
    }
    if (!inChapter(p, "whisperer")) return;
    const finalFigure = spawned.get(p)?.finalFigure;
    if (finalFigure) {
      clearFinalFigureSpecial(p, finalFigure);
      api.removeNpc(finalFigure);
      spawned.get(p).finalFigure = null;
    }
    const state = p.getAttribute(LASSAR) ?? {};
    // The Shadow Realm and its sanity do not outlast a death. The Whisperer fight sends its own
    // sanity and realm varbits, so they are sent again once its session has ended.
    if (state.entered) {
      setLassar(p, { ...state, inShadow: false, sanity: 100 });
      nextTicks(p, 2, () => setLassar(p, { ...(p.getAttribute(LASSAR) ?? {}), inShadow: false, sanity: 100 }));
    }
  }
  /** The public tile a player leaves a DT2 instance for, as a normal logout chooses it. */
  function instanceExit(p, current) {
    if (!current) return null;
    if ([p.getAttribute(ATTR_VAULT_AREA), p.getAttribute(FINAL_ROOM)].includes(current)) return [3510, 2971, 0];
    if (current === p.getAttribute(ATTR_WAR_ROOM)) return [3411, 9813, 0];
    if (current === p.getAttribute(SUCELLUS_AREA)) return [2927, 10353, 0];
    if ([ATTR_SCAR_AREA, ATTR_SCAR_MAZE_ONE, ATTR_SCAR_MAZE_TWO, ATTR_SCAR_MAZE_THREE, ATTR_LEVIATHAN_AREA]
      .some((key) => current === p.getAttribute(key))) return [3610, 9473, 0];
    if (current === p.getAttribute(WHISPERER_AREA)) return [2656, 6386, 0];
    if (current === p.getAttribute(ATTR_STRANGLEWOOD_HIDEOUT)) return [1193, 3405, 0];
    if (current === p.getAttribute(ATTR_STRANGLEWOOD_TEMPLE)) return [1174, 3427, 0];
    if (current === p.getAttribute(ATTR_VARDORVIS_AREA)) return [1117, 3429, 0];
    return null;
  }
  /** "gravestones:grave-location": a death in a copy of the quest's leaves its grave where the copy lets out (Wiki, Grave: "outside the instance"). */
  function graveAtInstanceExit(request) {
    const exit = request.tile ? null : instanceExit(request.player, request.player?.getPrivateArea?.());
    if (exit) request.tile = { x: exit[0], y: exit[1], z: exit[2] };
  }
  /**
   * A server stop skips the logout hook, so the save keeps the instance's tile and the
   * instance is gone on the next login (the client is left loading an empty map). Keep the
   * exit of the instance the player is in, and send them there when they log in to one.
   */
  function rememberInstanceExit(p) {
    const exit = instanceExit(p, p.getPrivateArea?.());
    const saved = p.getAttribute(INSTANCE_EXIT);
    if (exit && String(exit) !== String(saved)) p.setAttribute(INSTANCE_EXIT, exit);
  }
  function rememberedExitInInstance(p) {
    const location = p.getLocation?.();
    const x = location?.getX?.() ?? location?.x;
    const exit = p.getAttribute(INSTANCE_EXIT);
    return x >= TEMPLATED_INSTANCE_MIN_X && Array.isArray(exit) && exit.length === 3 ? exit.map(Number) : null;
  }
  function recoverFromLostInstance(p) {
    const location = p.getLocation?.();
    const x = location?.getX?.() ?? location?.x;
    if (!(x >= TEMPLATED_INSTANCE_MIN_X) || p.getPrivateArea?.()) return;
    let exit = p.getAttribute(INSTANCE_EXIT);
    if (!Array.isArray(exit) || exit.length !== 3) {
      // Saves from before the exit was kept: the stage says which instance it was.
      const s = stage(p);
      exit = s >= S.DIG && s < S.CHAPTERS ? [3411, 9813, 0]
        : s >= S.STARTED && (s < S.DIG || s >= S.FINALE) ? [3510, 2971, 0] : null;
      if (!exit) return;
    }
    p.setAttribute(INSTANCE_EXIT, null);
    p.moveTo(new api.core.Location(...exit.map(Number)));
  }
  function handleLogout({ player: p }) {
    if (!p) return;
    rides.delete(p);
    removeVaultPursuer(p);
    finale.handleLogout(p);
    const ownedActors = spawned.get(p);
    if (ownedActors?.finalFigure) {
      clearFinalFigureSpecial(p, ownedActors.finalFigure);
      api.removeNpc(ownedActors.finalFigure);
      ownedActors.finalFigure = null;
    }
    const current = p.getPrivateArea?.();
    const returnToVaultEntrance = current && [p.getAttribute(ATTR_VAULT_AREA), p.getAttribute(FINAL_ROOM)].includes(current);
    if (current && current === p.getAttribute(FINAL_ROOM) && stage(p) === S.FINALE
      && !p.getAttribute(FINAL_WIGHTS_COMPLETE)) {
      // Logging out leaves the chamber, so a later login must not auto-start
      // the trial before the player has had a chance to prepare again. Keep a
      // completed reveal so returning to Smith restarts only the wight trial.
      const revealComplete = p.getAttribute(FINAL_WIGHTS_STARTED) === true
        || p.getAttribute("desert-treasure-ii:final-cutscene-started") === true;
      p.setAttribute("desert-treasure-ii:final-cutscene-started", revealComplete);
      p.setAttribute(FINAL_WIGHTS_STARTED, false);
      p.setAttribute(FINAL_WIGHT_INDEX, 0);
    }
    // Before the loop below clears the area attributes it compares against.
    // Player.onLogout leaves the area before this hook runs, so `current` is usually null by
    // now: fall back to the exit remembered each tick while the player was still inside.
    const exit = instanceExit(p, current) ?? rememberedExitInInstance(p);
    const returnToDigsite = current && current === p.getAttribute(ATTR_WAR_ROOM);
    const returnToPrison = current && current === p.getAttribute(SUCELLUS_AREA);
    if (returnToPrison) saveSucellusPrisonCheckpoint(p, current);
    const returnToGuardian = current && [ATTR_SCAR_AREA, ATTR_SCAR_MAZE_ONE, ATTR_SCAR_MAZE_TWO,
      ATTR_SCAR_MAZE_THREE, ATTR_LEVIATHAN_AREA].some((key) => current === p.getAttribute(key));
    const returnToWhisperer = current && current === p.getAttribute(WHISPERER_AREA);
    if (returnToWhisperer) {
      const state = p.getAttribute(LASSAR) ?? {};
      if (!state.whispererDefeated) setLassar(p, { ...state, inShadow: false, whispererStarted: false });
    }
    const stranglewoodExit = current && (current === p.getAttribute(ATTR_STRANGLEWOOD_HIDEOUT) ? [1193, 3405]
      : current === p.getAttribute(ATTR_STRANGLEWOOD_TEMPLE) ? [1174, 3427]
        : current === p.getAttribute(ATTR_VARDORVIS_AREA) ? [1117, 3429] : null);
    if (current && current === p.getAttribute(ATTR_STRANGLEWOOD_HIDEOUT)) finishHideout(p, current);
    const owned = spawned.get(p);
    if (owned?.prescott) api.removeNpc(owned.prescott);
    if (owned?.lassarKetla) api.removeNpc(owned.lassarKetla);
    if (owned?.lassarOddFigure) api.removeNpc(owned.lassarOddFigure);
    if (owned?.meetingFigure) api.removeNpc(owned.meetingFigure);
    p.setAttribute("desert-treasure-ii:first-medallion-meeting-pending", false); // a logout abandons the meeting too
    if (owned?.arenaSceneVardorvis) api.removeNpc(owned.arenaSceneVardorvis);
    for (const key of [ATTR_VAULT_AREA, FINAL_ROOM, ATTR_WAR_ROOM, ATTR_STRANGLEWOOD_HIDEOUT, ATTR_STRANGLEWOOD_TEMPLE, ATTR_VARDORVIS_AREA, ATTR_SCAR_AREA, ATTR_SCAR_MAZE_ONE, ATTR_SCAR_MAZE_TWO, ATTR_SCAR_MAZE_THREE, ATTR_LEVIATHAN_AREA, SUCELLUS_AREA, WHISPERER_AREA]) {
      const area = p.getAttribute(key);
      if (area && !area.isDestroyed?.()) {
        area.leave?.(p, false);
        area.postLeave?.(p, false);
        area.destroy?.();
      }
      p.setAttribute(key, null);
    }
    if (exit) p.moveTo(new api.core.Location(...exit));
    p.setAttribute(INSTANCE_EXIT, null);
    p.setAttribute(SCAR_PATH_COMPLETE, p.getAttribute(SCAR_TETHER_DESTROYED) === true);
    p.setAttribute(SCAR_RIFT_LIVE, false);
    p.setAttribute(SCAR_GROWTH_LIVE, false);
    p.setAttribute(ATTR, null);
    p.setAttribute(PUZZLE_OPEN, false);
    const kasonde = spawned.get(p)?.kasonde;
    if (kasonde) api.removeNpc(kasonde);
    if (ruinsStarted.has(p)) endRuinsCamera(p);
    ruinsStarted.delete(p);
    spawned.delete(p);
  }

  const CHAPTER_RETURN_JOURNAL = {
    vardorvis: ["Return Vardorvis' medallion to its statue in the Ancient Vault."],
    leviathan: ["Return Perseriya's medallion to its statue in the Ancient Vault."],
    sucellus: ["Return Sucellus' medallion to its statue in the Ancient Vault."],
    whisperer: ["Return the Whisperer's medallion to its statue in the Ancient Vault."],
  };
  const CHAPTER_JOURNAL = {
    vardorvis: journalVardorvis, leviathan: journalLeviathan, sucellus: journalSucellus, whisperer: journalWhisperer,
  };
  function journalLastMedallionCell(player) {
    if (!has(player, I.HAIR_CLIP_3)) return ["Search the bed in the temple prison cell for a hair clip."];
    if (!player.getAttribute(FINAL_CELL_OPEN)) return ["Use the hair clip to pick the cell lock, then work out its four-number combination."];
    if (!player.getAttribute(FINAL_CELL_CHEST)) return ["Escape the cell and search the chest in the eastern room for your equipment."];
    if (!player.getAttribute(FINAL_FIGURE_DEFEATED)) return ["Inspect the altar in the western room and defeat the Mysterious Figure to recover the last medallion."];
    return ["Return the last medallion to its statue in the Ancient Vault."];
  }
  function journalWhisperer(player) {
    const state = player.getAttribute(LASSAR) ?? {};
    if (!state.rope && !state.ropeTied && !has(player, I.VERY_LONG_ROPE)) return ["In Camdozaal, speak to Prescott about the Lassar sinkhole and take his very long rope."];
    if (!state.ropeTied) return ["Attach Prescott's very long rope to the rock beside the sinkhole in Camdozaal."];
    if (!state.entered) return ["Climb down the rope into the Lassar Undercity."];
    if (!state.cameTo) return ["Explore the Lassar Undercity and approach the Sunken Cathedral."];
    if (!state.blackstone) return ["Show Ketla the ring of visibility so she can make the blackstone fragment safe to use."];
    if (!state.blockerDesigned) return ["Find the shadow blocker schematic in the Science District and show it to Ketla."];
    if (!state.doorUnlocked) return ["Enter the Shadow Realm through a black puddle and unlock the furnace-house doors with the purple shadow key."];
    if (!state.torchSchematic) return ["Take the basic shadow torch schematic from the furnace house to Ketla."];
    if (!state.idolSchematic) return ["Burn the residential tentacles in the Shadow Realm and show Ketla the revitalising idol schematic."];
    if (!state.pubOpened) return ["Take the blue shadow key from the eastern house and unlock the pub's doors in the Shadow Realm."];
    if (!state.superiorTorchSchematic) return ["Take the superior shadow torch schematic from the pub to Ketla."];
    if (!state.animaSchematic) return ["Burn the deeper tentacles with the superior torch and show Ketla the anima portal schematic."];
    if (!state.fakeSchematicFound) return [`Take the white shadow key to the palace, light its four braziers in the Shadow Realm (${Object.keys(state.braziers ?? {}).length}/4) and unlock the chest.`];
    if (!state.perfectSchematicGiven) return ["Show Ketla the schematic from the palace chest."];
    if (!state.pubRemnant) return ["Touch the remnant upstairs in the Shadow Realm's pub."];
    if (!state.strangeIcon) return ["Unlock the red and green chests in the Shadow Realm for the two icon segments, then fuse them together."];
    if (!state.iconUsed) return ["Enter the drain in the Residential District and use the strange icon on the cistern gate."];
    if (!state.escapedVision) return ["Climb down the cistern ladder and inspect the ancient pillar."];
    if (!state.perfectTorch) return ["Take the perfected shadow torch from Ketla's workbench."];
    if (!state.cathedralTentacles) return ["Burn away the tentacles blocking the Sunken Cathedral in the Shadow Realm."];
    if (!state.whispererDefeated) return ["Disturb the Odd Figure in the Sunken Cathedral and defeat the Whisperer."];
    if (!state.medallion && !has(player, I.WHISPERERS_MEDALLION)) return ["Search the Whisperer's remains for her medallion."];
    return ["Return the Whisperer's medallion to the Ancient Vault."];
  }
  function journalSucellus(player) {
    if (player.getAttribute(SUCELLUS_DEFEATED)) {
      if (!has(player, I.ODD_KEY)) return ["Pick up the odd key from Duke Sucellus, unlock the western door, and take his medallion from the chest."];
      if (!player.getAttribute(SUCELLUS_WEST_ROOM)) return ["Use the odd key on the western door and search the chest beyond it."];
      return ["Open the chest in the western room for Sucellus' medallion."];
    }
    if (!player.getAttribute(SUCELLUS_CELL_ESCAPED)) {
      if (!player.getAttribute(SUCELLUS_CELL_ENTERED)) return ["Enter the heavy door beneath Weiss, convince Captain Malleta, then walk deeper into Ghorrock Prison."];
      const cellProgress = Number(player.getAttribute(SUCELLUS_CELL_PROGRESS)) || 0;
      return [["Inspect the wall to speak to the prisoner in the next cell."], ["Search the skeleton for a letter."], ["Read the prisoner's letter."], ["Search the latrine bucket for a knife."], ["Pass the knife through the hole in the wall."], ["Search the bed with the chisel for a lockpick."], ["Pass the lockpick through the hole to escape."]][cellProgress] ?? ["Speak to the Assassin outside the cell."];
    }
    if (!player.getAttribute(SUCELLUS_PRISON_COMPLETE)) {
      const journal = { player, lines: [] };
      api.emitCustomEvent("dt2:sucellus-prison-journal", journal);
      return journal.lines.length ? journal.lines : ["Finish the Assassin's conversation, then explore Ghorrock Prison for the keys to your equipment."];
    }
    if (!player.getAttribute(SUCELLUS_AREA)) return ["Return to Ghorrock Prison beneath Weiss."];
    if ((Number(player.getAttribute(SUCELLUS_POISONS)) || 0) >= 2) return ["Use both Arder-musca poisons on Duke Sucellus, then defeat him."];
    if ((Number(player.getAttribute(SUCELLUS_POISONS)) || 0) === 1) return ["Use the second Arder-musca poison on Duke Sucellus."];
    if (player.getInventory().getAmount(I.ARDER_MUSCA_POISON) >= 2) return ["Use both Arder-musca poisons on Duke Sucellus to wake him."];
    if (player.getInventory().getAmount(I.SALAX_SALT) < 12) return ["Mine 12 salax salt in the asylum. Each fermentation vat needs six salt and both ground mushroom powders."];
    if (player.getInventory().getAmount(I.ARDER_POWDER) < 2 || player.getInventory().getAmount(I.MUSCA_POWDER) < 2) return ["Take the pestle and mortar, gather Arder and Musca mushrooms, and grind two of each into powder."];
    return ["Add both powders and six salax salt to each of two fermentation vats, then empty both to collect the poisons."];
  }
  function journalLeviathan(player) {
    if (!player.getAttribute(SCAR_GUARDIAN_ACCEPTED)) return ["Speak to the Catalytic Guardian in the Temple of the Eye about the Scar."];
    if (!player.getAttribute(SCAR_DEMONS_DEFEATED)) return ["Defeat the Scarred demons near the rowboat."];
    if (!player.getAttribute(SCAR_BOAT_TRIED)) return ["Try to board the rowboat at the Scar entrance."];
    if (!player.getAttribute(SCAR_PERSTEN_TALKED)) return ["Speak to Wizard Persten about entering the Scar."];
    if (!player.getAttribute(SCAR_MAZE_ONE_ENTERED)) return ["Enter the open passage in the north-west of the Scar."];
    if (!player.getAttribute(SCAR_TETHER_DESTROYED)) return ["Guide the pathfinders through the maze and sever the Abyssal Tether."];
    if ((Number(player.getAttribute(SCAR_CATALYST_PROGRESS)) || 0) < SCAR_CATALYST_NERVES) {
      return ["Break nerve endings, combine runes, and disrupt the Catalyst with matching nerves."];
    }
    const repaired = player.getAttribute("desert-treasure-ii:scar-growth-repaired") ?? [];
    if (repaired.length < SCAR_GROWTHS.length) return ["Take illuminating lures from the light leeches and repair the four damaged growths."];
    if (!player.getAttribute("desert-treasure-ii:scar-growth-complete")) return ["Touch the six runic energies in their revealed order."];
    if (!player.getAttribute(SCAR_BOAT_ROOM)) return ["Enter the southern passage to search the shipwreck chamber."];
    if (!has(player, I.SLIMY_KEY)) return ["Search the north-west skeleton for the slimy key."];
    if (!has(player, I.OLD_TABLET)) return ["Use the slimy key on the chest and read the old tablet."];
    if (!player.getAttribute(SCAR_OLD_TABLET_READ)) return ["Read the old tablet before burning the shipwreck."];
    if (!has(player, I.GUNPOWDER_2)) return ["Search the south-west skeleton for gunpowder."];
    if (!has(player, I.TINDERBOX)) return ["Search the south-east crate for a tinderbox."];
    if (!player.getAttribute(SCAR_BOAT_BURNED)) return ["Use the tinderbox on the shipwreck to ignite the gunpowder."];
    if (!player.getAttribute(SCAR_PERSTEN_ROOM1_TALKED)) return ["Report the destroyed shipwreck to Wizard Persten."];
    if (!player.getAttribute(SCAR_LEVIATHAN_READY)) return ["Complete the three Scar passages and report to Persten before boarding the ship."];
    if (!player.getAttribute(SCAR_LEVIATHAN_KILLED)) return ["Defeat the Leviathan. Switch protection prayers when its colored projectiles land and dodge its special attacks."];
    if (!player.getAttribute(SCAR_PERSTEN_LEFT_SHIP)) return ["Climb the northern handholds and cross the stepping stone to speak to Persten."];
    if (!player.getAttribute(SCAR_LEVIATHAN_DEBRIS_SEARCHED)) return ["Search the debris by the ship for Perseriya's medallion."];
    return ["Continue through the Scar and defeat the Leviathan."];
  }
  function journalVardorvis(player) {
    const progress = Number(player.getAttribute(VARDORVIS_PROGRESS)) || 0;
    if (progress === 0) return ["Speak to Elissa at the Digsite about Vardorvis."];
    if (progress >= 22) return ["Return Vardorvis' medallion to its statue in the Ancient Vault."];
    if (progress === 21) return ["Cross the barricade into Kasonde's hideout and search the north-east stone chest for Vardorvis' medallion."];
    if (progress === 20) return ["Speak to the defeated Kasonde in the Stranglewood temple."];
    if (progress === 19) return ["Defeat Kasonde in the temple. Dodge his potions and hide behind pillars when he charges an explosion."];
    if (progress === 18) return ["Take the Temple key back to Kasonde in the Stranglewood temple."];
    if (progress === 17) return ["Take the Temple key dropped by Vardorvis and leave the ritual site through the rocks."];
    if (progress === 16) return ["Climb over the rocks into Vardorvis' ritual site and defeat him."];
    return ["Follow Kasonde's trail and defeat Vardorvis."];
  }
  function finaleJournalLines(player) {
    if (player.getAttribute(FINAL_WIGHTS_COMPLETE)) return ["Speak to Azzanadra as Sliske's plan concludes."];
    if (player.getAttribute(FINAL_WIGHTS_STARTED)) return [`Defeat Sliske's four wights (${Math.min(4, (Number(player.getAttribute(FINAL_WIGHT_INDEX)) || 0) + 1)}/4).`];
    if (player.getAttribute("desert-treasure-ii:final-cutscene-started")) return ["Descend into the vault and stop Sliske taking the Elder Horn."];
    return ["Return to the Ancient Vault and speak to Asgarnia Smith."];
  }
  function lastMedallionJournalLines(player) {
    if (player.getAttribute(FINAL_FIGURE_DEFEATED)) {
      return has(player, lastMedallion(player)) ? ["Take the last medallion back to the Ancient Vault."]
        : ["Pick up the last medallion the Mysterious Figure dropped."];
    }
    if (player.getAttribute(FINAL_CELL_ACTIVE)) return journalLastMedallionCell(player);
    return ["Take the last medallion back to the Ancient Vault."];
  }
  /** The chapters whose medallions are on their statues, in the order they were placed. */
  function placementOrder(player) {
    return medallionSlots(player).map(code => CHAPTER_KEYS.find(key => CHAPTERS[key].code === code))
      .filter(key => key && chapterPlaced(player, key));
  }
  // Live's journal (rsprox 1703): see ../dt2/Journal.DesertTreasureII.js.
  const { buildJournal } = createJournal({
    S, CHAPTER_KEYS, CHAPTER_UNLOCKED, placementOrder,
    // Arrows: stage and others are declared further down.
    stage: (p) => stage(p), chapterValue: (p, key) => chapterValue(p, key),
    chapterPlaced: (p, key) => chapterPlaced(p, key), chapterFound: (p, key) => chapterFound(p, key),
    pursuerMeetings: (p) => pursuerMeetings(p),
    smithIntroDone: (p) => stage(p) > S.STARTED || p.getAttribute(ATTR_SMITH_INTRO) === true,
    vardorvisProgress: (p) => Number(p.getAttribute(VARDORVIS_PROGRESS)) || 0,
    lastChapter: (p) => lastChapter(p), inLastMedallionTrial: (p) => inLastMedallionTrial(p),
    cellActive: (p) => p.getAttribute(FINAL_CELL_ACTIVE) === true,
    figureDefeated: (p) => p.getAttribute(FINAL_FIGURE_DEFEATED) === true,
    stepLines: (p, key) => (chapterFound(p, key) ? CHAPTER_RETURN_JOURNAL[key] : CHAPTER_JOURNAL[key](p)),
    lastMedallionLines: lastMedallionJournalLines,
    finaleLines: finaleJournalLines,
  });

  // Old saves at stages 8-10 read as the open chapters until migrateChapterStage rewrites them.
  const chapterStage = (s) => (LEGACY_CHAPTER_STAGES[s] !== undefined ? S.CHAPTERS : s);
  const stage = (p) => chapterStage(quest.getStage(p));
  /** dt2_lassar from the saved Lassar state. */
  // rsprox 1703's dt2_lassar ladder: 16 the blackstone fragment given, 18 the basic torch schematic
  // picked up, 20 shown to Ketla, 22/24 the same for the superior one, 34 the icon parts fused.
  // The blocker, idol and anima schematics don't move it.
  function lassarProgress(state) {
    return state.medallion ? 46 : state.whispererDefeated ? 44 : state.cathedralEntered ? 42
      : state.perfectTorch || state.perfectTorchSchematic ? 40 : state.escapedVision ? 38 : state.iconUsed ? 36 : state.strangeIcon ? 34 : state.pubRemnant ? 32
        : state.silentChoir ? 30 : state.perfectSchematicGiven ? 28 : state.fakeSchematicFound || state.perfectTorchSchematic ? 26
          : state.superiorTorchSchematic ? 24 : state.superiorSchematicFound ? 22
            : state.torchSchematic ? 20 : state.torchSchematicFound ? 18
              : state.blackstone ? 16 : state.fragmentShown ? 14 : state.ringShown ? 12 : state.cameTo ? 10 : state.entered ? 8
                : state.ropeTied ? 6 : state.rope ? 4 : 0;
  }
  function setLassar(p, state) {
    if (state.entered && !Number.isFinite(Number(state.sanity))) state = { ...state, sanity: 100 };
    p.setAttribute(LASSAR, state);
    const sender = p.getPacketSender?.();
    if (!sender?.sendVarbit) return;
    sender.sendVarbit(15126, chapterValue(p, "whisperer"));
    LASSAR_TELEPORTER_VARBITS.forEach((varbit, index) => sender.sendVarbit(varbit, state.teleporters?.[index] ? 1 : 0));
    LASSAR_SCHEMATIC_VARBITS.forEach(([key, varbit]) => sender.sendVarbit(varbit, state[key] ? 1 : 0));
    sender.sendVarbit(15162, state.inShadow ? 1 : 0);
    sender.sendVarbit(15064, Math.max(0, Math.min(100, Number(state.sanity ?? (state.entered ? 100 : 0)) || 0)));
  }
  function handleLassarProcess({ player: p }) {
    if (p && stage(p) > 0) {
      syncNativeProgress(p);
      rememberInstanceExit(p);
      processRuinsScene(p);
    }
    if (!p || !inChapter(p, "whisperer")) return;
    ensureLassarPuddleUse();
    const state = p.getAttribute(LASSAR) ?? {};
    syncWhispererRemains(p, state);
    const position = p.getLocation?.();
    if (state.cameTo && position
      && Math.abs(position.getX?.() - 2648) <= 16 && Math.abs(position.getY?.() - 6442) <= 16
      && (position.getZ?.() ?? 0) === 0) ensureLassarKetla(p);
    lassarCity.process({ player: p });
  }
  const setStage = (p, v) => { if (stage(p) < v) quest.setStage(p, v); };
  const has = (p, id) => p.getInventory().getAmount(id) > 0;
  const BLACKSTONE_FRAGMENTS = [I.BLACKSTONE_FRAGMENT, I.BLACKSTONE_FRAGMENT_2, I.BLACKSTONE_FRAGMENT_3];
  /** Ketla's fragment is replaced only when none is carried or banked. */
  const ownsBlackstoneFragment = (p) => BLACKSTONE_FRAGMENTS.some((id) => ownsAnywhere(api, p, id));
  function talk(p, npcId, variant, next, page = PAGE) {
    startTranscript(api, p, npcId, page, variant);
    if (next) setStage(p, next);
  }
  /** The quest's last talk, from its start or from the step that follows `after`. */
  function talkAftermath(p, npcId, after) {
    startTranscript(api, p, npcId, PAGE, "the-desert-treasure-aftermath", (steps) => {
      const selected = steps.slice();
      const end = selected.findIndex(step => step.type === "end");
      const completion = selected.findIndex(step => step.id === "xGIiPZ");
      // The Wiki export puts the completion marker after `end`, where the dialogue runner cannot reach it.
      if (end >= 0 && completion > end) selected.splice(end, 0, selected.splice(completion, 1)[0]);
      return after ? selected.slice(selected.findIndex(step => step.id === after) + 1) : selected;
    });
  }
  /** Smith while the medallions are looked for, by how many are placed (Wiki transcript, rev 15410007). */
  const SMITH_CHAPTER_TALKS = [
    "carnifex-maximus-vardorvis-talking-to-asgarnia-smith",
    "carnifex-maximus-vardorvis-talking-to-asgarnia-smith-talking-to-asgarnia-smith-after-placing-one-medallion",
    "praefectus-classis-perseriya-talking-to-asgarnia-smith-after-placing-two-medallions",
    "duke-sucellus-of-the-sixth-legion-talking-to-asgarnia-smith-after-placing-three-medallions",
  ];
  function talkSmith({ player: p, npcId }) {
    if (stage(p) < S.STARTED || stage(p) >= S.COMPLETE) return false;
    if (stage(p) === S.CHAPTERS && (placedCount(p) > 0 || carriesUnplacedMedallion(p))) {
      return talk(p, npcId, SMITH_CHAPTER_TALKS[Math.min(placedCount(p), SMITH_CHAPTER_TALKS.length - 1)]);
    }
    if (stage(p) === S.FINALE && p.getAttribute(FINAL_WIGHTS_COMPLETE)) {
      talkAftermath(p, npcId);
      return;
    }
    if (stage(p) === S.STARTED && !p.getAttribute(ATTR_SMITH_INTRO)) {
      // ATTR_SMITH_INTRO (4 -> 6) comes at "How about I look around..." (Opening.DesertTreasureII.js).
      talk(p, npcId, "familiar-faces-talking-to-asgarnia-smith");
      return;
    }
    if (stage(p) === S.STARTED && (Number(p.getAttribute("desert-treasure-ii:statues")) & 31) !== 31) {
      return talk(p, npcId, "familiar-faces-talking-to-asgarnia-smith-talking-to-asgarnia-smith-again");
    }
    if (stage(p) === S.FINALE && p.getAttribute("desert-treasure-ii:final-cutscene-started")
      && !p.getAttribute(FINAL_WIGHTS_COMPLETE)) {
      // The horn room again: its scene if the reveal was cut short, else straight to the wights.
      finale.resumeHornRoom(p);
      return;
    }
    if (stage(p) === S.FINALE && !p.getAttribute("desert-treasure-ii:final-cutscene-started")) {
      p.setAttribute("desert-treasure-ii:final-cutscene-started", true);
      talk(p, npcId, "the-desert-treasure-disputes-of-the-mahjarrat");
      return;
    }
    // VAULT (10) comes with "So we're agreed?..." (Opening.DesertTreasureII.js), not as the talk starts.
    if (stage(p) === S.STARTED) return talk(p, npcId, "familiar-faces-talking-to-asgarnia-smith-after-inspecting-the-vault");
    // The transcript's only talk until a medallion is found: its next has the player say they have one.
    talk(p, npcId, "familiar-faces-talking-to-asgarnia-smith-after-inspecting-the-vault-talking-to-asgarnia-smith-again");
  }
  function talkTerry({ player: p, npcId }) {
    const s = stage(p);
    if (s < S.VAULT || s >= S.COMPLETE) return false;
    // DIG (12) comes with his talk's last line (Opening.DesertTreasureII.js); after it, his quest repeats.
    if (s === S.VAULT) return talk(p, npcId, "familiar-faces-talking-to-terry-balando");
    const metBanikan = s > S.DIG || opening.stepValue(p) >= 16;
    talk(p, npcId, metBanikan ? "familiar-faces-talking-to-terry-balando-talking-to-terry-balando-again-after-talking-to-dr-banikan"
      : "familiar-faces-talking-to-terry-balando-talking-to-terry-balando-again");
  }
  /**
   * Dr Banikan's talk again after "Excellent! Where's that?" (16) but before agreeing: the
   * transcript's opening lines, then the first talk from his answer on (its jump "above" leads there).
   */
  function talkBanikanBeforeAgreeing(p, npcId) {
    const { loadTranscripts } = require("../QuestRuntime");
    const first = loadTranscripts(api)?.[PAGE]?.variants?.["familiar-faces-talking-to-dr-banikan"] ?? [];
    const resume = first.findIndex((step) => step.player === "Excellent! Where's that?") + 1;
    startTranscript(api, p, npcId, PAGE, "familiar-faces-talking-to-dr-banikan-talking-to-dr-banikan-again-before-agreeing-to-help",
      (steps) => [...steps.filter((step) => step.type !== "missing" && step.type !== "jump"),
        ...(resume > 0 ? first.slice(resume + 1) : [])]);
  }
  function talkBanikan({ player: p, npcId }) {
    if (stage(p) < S.DIG || stage(p) >= S.CHAPTERS || npcId !== N.DR_BANIKAN) return false;
    // 16 and ROCKS (18) come with his lines (Opening.DesertTreasureII.js), not as the talk starts.
    if (stage(p) < S.ROCKS && opening.stepValue(p) >= 16) return talkBanikanBeforeAgreeing(p, npcId);
    if (stage(p) < S.ROCKS) return talk(p, npcId, "familiar-faces-talking-to-dr-banikan");
    if (stage(p) === S.ROCKS) return talk(p, npcId, "familiar-faces-talking-to-dr-banikan-talking-to-dr-banikan-again-after-agreeing-to-help");
    if (stage(p) === S.GUARDIAN) {
      return talk(p, npcId, "familiar-faces-talking-to-dr-banikan-after-clearing-rocks-talking-to-dr-banikan-before-defeating-the-ancient-guardian");
    }
    if (!p.getAttribute(BANIKAN_BRIEFED)) return talk(p, npcId, "familiar-faces-entering-the-military-installation");
    if (!p.getAttribute(GOLEM_SOLVED)) return talk(p, npcId, "familiar-faces-talking-to-dr-banikan-before-powering-up-the-golem-machine");
    if ((Number(p.getAttribute(SEARCHED_NAMES)) || 0) !== 15) {
      return talk(p, npcId, "familiar-faces-powering-up-the-golem-machine-talking-to-dr-banikan-before-finishing-searching-for-all-of-the-names");
    }
    talk(p, npcId, "familiar-faces-speaking-to-dr-banikan-again-before-he-decides-search-the-golem");
  }
  function cellPositions(p) {
    const value = p.getAttribute(CELL_POSITIONS);
    return Array.isArray(value) && value.length === 8 ? value.map((x) => Number(x)) : null;
  }
  function syncCellPositions(p, positions) {
    p.setAttribute(CELL_POSITIONS, positions.slice());
    positions.forEach((position, index) => p.getPacketSender().sendVarbit(CELL_VARBITS[index], position));
  }
  function openGolemPuzzle(p) {
    // Live starts the eight cells on squares 0-7 (rsprox 1703).
    const positions = cellPositions(p) ?? PUZZLE_START.slice();
    syncCellPositions(p, positions);
    p.setAttribute(CELLS_INSERTED, true);
    p.setAttribute(PUZZLE_OPEN, true);
    // rsprox 1703 [1302]: the squares take a drop, the cells drag two layers up and the button takes a click. The client drops a
    // cell only on a square that has the first.
    const sender = p.getPacketSender(), component = (child) => (PUZZLE_GROUP << 16) | child;
    sender.sendInterface(PUZZLE_GROUP);
    sender.sendInterfaceFlagsRange(component(PUZZLE_SQUARES_COMPONENT), 0, 63, DRAG_TARGET);
    sender.sendInterfaceFlagsRange(component(PUZZLE_CELLS_COMPONENT), 0, 7, DRAG_DEPTH_2);
    sender.sendInterfaceFlagsRange(component(PUZZLE_BUTTON_COMPONENT), -1, -1, OP1);
  }
  function wrongGolemSolution(p) {
    p.getPacketSender().sendInterfaceRemoval();
    p.setAttribute(PUZZLE_OPEN, false);
    talk(p, N.GOLEM_3, "familiar-faces-failing-to-power-up-the-golem-machine");
    // Wiki: a wrong arrangement shocks for 5-10 damage.
    const damage = 5 + Math.floor(Math.random() * 6);
    p.getCombat().getHitQueue().addPendingDamage([new api.core.HitDamage(damage, api.core.HitMask.RED)]);
  }
  // rsprox 1703: human_herbing_vial (363), sound 2608 and an objectbox of the result.
  function mixStranglerSerum(p, resultId, text) {
    p.performAnimation?.(new api.core.Animation(MIX_SERUM_ANIM));
    p.getPacketSender().sendSound(MIX_SERUM_SOUND, 0, 0);
    itemStatement(p, resultId, text);
  }
  // dt2_textoverlay (837): the text on component 12 and its eight shadows (4-11), black behind it (1) and before it (13), both
  // clear until a script says otherwise. 7057 fades a layer and 7059 a text, from one transparency (0 solid, 255 clear) to another.
  const OVERLAY_ATMOSPHERE = (161 << 16) | 1, MINIMAP_STATE = 6719; // 2: hidden
  const TEXT_OVERLAY_GROUP = 837, TITLE_TEXTS = [12, 4, 5, 6, 7, 8, 9, 10, 11], BEHIND_TITLE = 1, BEFORE_TITLE = 13;
  const FADE_LAYER = 7057, FADE_TEXT = 7059, TITLE_FADE_CYCLES = 50;
  const titleUid = (component) => (TEXT_OVERLAY_GROUP << 16) | component;
  const fadeLayer = (p, component, from, to, cycles = TITLE_FADE_CYCLES) =>
    p.getPacketSender().sendClientScript?.(FADE_LAYER, 0, from, 0, to, cycles, titleUid(component));
  const fadeTitle = (p, from, to, cycles = TITLE_FADE_CYCLES) =>
    TITLE_TEXTS.forEach((component) => p.getPacketSender().sendClientScript?.(FADE_TEXT, from, to, cycles, titleUid(component)));
  const writeTitle = (p, text) => TITLE_TEXTS.forEach((component) => p.getPacketSender().sendString(text, titleUid(component)));
  /**
   * Opens the screen from a scene's `black`, the mount of its fade, and closes that two ticks later (1703: 3891 and 3893, 8240 and
   * 8242). What has taken the overlay since stays, another scene's fade too.
   */
  function liftFade(p, black, clear) {
    if (!holds(p, black)) return;
    const sender = p.getPacketSender();
    const mount = scarLive.fade(p, false, clear);
    // With a key of its own, as the ride: a TaskManager.cancelTasks(player) must not leave the layer there.
    api.core.TaskManager.submit(new (class extends api.core.Task {
      constructor() { super(2, {}); }
      execute() { this.stop(); if (p.isRegistered()) sender.closeSubInterfaceMount(mount); }
    })());
  }
  /**
   * A chapter's title, by the ticks of rsprox 1703 (rev 226, an ordinary world), counted from the one it opens on.
   *
   * A place (`place`; The Stranglewood 1925, The Scar 4859, Ghorrock Prison 9012, Lassar Undercity 11929): black, the name on it from
   * 2 to 10, the player brought in on 13; from 15 the black lifts as far as `clear`, and on 17 the title is closed.
   *
   * A boss (Vardorvis 3511, The Leviathan 8339, Duke Sucellus 10443, The Whisperer 15812): the name from 1 to 13 over a screen that
   * stays open, so the player watches the boss under it. The scene's next fade takes the title's place, 15 to 18 ticks after it
   * opened; closing one that is still there on 20 is ours. `black` puts black behind it, for a scene with nothing to show.
   *
   * The title belongs to the scene the player is in: `here` says whether they still are (if not given: alive, and moved by nothing
   * since the title opened). For a player who has left, it closes at once; if they left before it opened, it doesn't, and the
   * scene's own black clears. It opens in the place of the scene's last layer (`screen`) or over an open screen: while somebody
   * else's is there, the scene has no title. Only this title is closed, never what took the overlay meanwhile. All of that is ours.
   */
  function showChapterTitle(p, text, { screen = sceneLayers(p), here = onTheWay(p), place = false, black = place, clear = 255 } = {}) {
    if (!here()) return liftFade(p, screen.black());
    const sender = p.getPacketSender();
    let mount;
    if (!screen.show(() => (mount = sender.mountSubInterface?.(OVERLAY_ATMOSPHERE, TEXT_OVERLAY_GROUP, 1)))) return;
    if (black) fadeLayer(p, BEHIND_TITLE, 0, 0, 0);
    if (place) fadeLayer(p, BEFORE_TITLE, 0, 0, 0);
    else fadeTitle(p, 255, 255, 0);
    const moments = place ? {
      2: () => { writeTitle(p, text); fadeLayer(p, BEFORE_TITLE, 0, 255); },
      10: () => fadeTitle(p, 0, 255),
      15: () => fadeLayer(p, BEHIND_TITLE, 0, clear),
    } : {
      1: () => { writeTitle(p, text); fadeTitle(p, 255, 0); },
      13: () => fadeTitle(p, 0, 255),
    };
    const end = place ? 17 : 20;
    let tick = 0;
    // With a key of its own, as the ride: a TaskManager.cancelTasks(player) must not leave the title there.
    api.core.TaskManager.submit(new (class extends api.core.Task {
      constructor() { super(1, {}); }
      execute() {
        if (p.isRegistered?.() === false || sender.getSubInterfaceAt?.(OVERLAY_ATMOSPHERE) !== mount) return this.stop();
        tick++;
        if (tick < end && here()) return moments[tick]?.();
        this.stop();
        sender.closeSubInterfaceMount?.(mount);
      }
    })());
  }
  /**
   * The end of a boss's scene: rsprox 1703 lands the player with the camera and the tabs back, but keeps the black and the hidden
   * minimap for two ticks more (Vardorvis 3528 and 3530, The Leviathan 8357 and 8359). `black`: the mount of the scene's last fade.
   */
  function openAfterLanding(p, black) {
    holdRider(p, true);
    holdUnder(p, black, { light: 2, there: onTheWay(p) });
  }
  function doubleItemStatement(p, firstItemId, secondItemId, text) {
    const { DialogueChainBuilder, DoubleItemStatementDialogue } = api.core;
    p.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new DoubleItemStatementDialogue(0, firstItemId, secondItemId, text)));
  }
  // Kasonde's note opens `note` (291), its twelve lines as captured (rsprox 1703); line1 is component 5.
  function openKasondeNote(p) {
    const sender = p.getPacketSender();
    KASONDE_NOTE_LINES.forEach((line, i) => sender.sendString(line, (NOTE_GROUP << 16) | (5 + i)));
    sender.sendInterface(NOTE_GROUP);
  }
  function itemStatement(p, itemId, text, then) {
    const { DialogueChainBuilder, ItemStatementDialogue, ActionDialogue } = api.core;
    const chain = new DialogueChainBuilder().add(new ItemStatementDialogue(0, itemId, text));
    // The box closes as the next window opens (rsprox 1703 [1302]); left up, it stayed under the golem's grid.
    if (then) chain.add(new ActionDialogue(1, { execute() { p.getDialogueManager().reset(); p.getPacketSender().sendInterfaceRemoval(); then(); } }));
    p.getDialogueManager().startDialogues(chain);
  }
  function imbueCells(p) {
    const inventory = p.getInventory();
    // rsprox 3229 [2160]: a finished quest gets the same box.
    if (inventory.getAmount(CHARGED_CELL) >= 8 || p.getAttribute(CELLS_INSERTED) || stage(p) >= S.CHAPTERS) {
      return statement(p, "You've already imbued enough cells using this altar.");
    }
    const amount = inventory.getAmount(UNCHARGED_CELL);
    // Wiki transcript "imbuing the cells".
    if (amount <= 0) return statement(p, "You don't have anything suitable to imbue at the altar.");
    inventory.deleteNumber(UNCHARGED_CELL, amount);
    inventory.adds(CHARGED_CELL, amount);
    p.performAnimation(new api.core.Animation(ALTAR_IMBUE_ANIM));
    p.performGraphic(new api.core.Graphic(ALTAR_IMBUE_GFX, api.core.GraphicHeight.SPELL_CAST));
    p.getPacketSender().sendSound(ALTAR_IMBUE_SOUND, 0, 0);
    itemStatement(p, CHARGED_CELL, "You use the altar to imbue your cells with ancient energy.");
  }
  function insertCells(p) {
    p.getInventory().deleteNumber(CHARGED_CELL, 8);
    p.setAttribute(CELLS_INSERTED, true);
    syncNativeProgress(p);
    p.getPacketSender().sendSound(CELLS_INSERTED_SOUND, 0, 0);
    itemStatement(p, CHARGED_CELL, "You place eight cells into the grid on the back of the golem, but nothing happens. It looks like you'll need to work out which slots they go in.",
      () => openGolemPuzzle(p));
  }
  function golemLines(p, lines, then) {
    const { DialogueChainBuilder, NpcDialogue, ActionDialogue } = api.core;
    const chain = new DialogueChainBuilder();
    lines.forEach((line, i) => chain.add(new NpcDialogue(i, N.GOLEM_3, line)));
    // As in itemStatement: the box closes as a record or the search prompt opens (rsprox 1703 [1349], [1355]).
    if (then) chain.add(new ActionDialogue(lines.length, { execute() { p.getDialogueManager().reset(); p.getPacketSender().sendInterfaceRemoval(); then(); } }));
    p.getDialogueManager().startDialogues(chain);
  }
  function openGolemRecord(p, key) {
    const record = GOLEM_RECORDS[key];
    const sender = p.getPacketSender();
    record.lines.forEach((line, i) => sender.sendString(line, (STONE_PLAQUE_GROUP << 16) | (3 + i)));
    sender.sendInterfaceRawModel((STONE_PLAQUE_GROUP << 16) | 1, STONE_PLAQUE_MODEL);
    sender.sendInterface(STONE_PLAQUE_GROUP);
    p.setAttribute(GOLEM_RECORD_OPEN, key);
  }
  function closeGolemRecord({ player: p, interfaceId }) {
    const key = p?.getAttribute?.(GOLEM_RECORD_OPEN);
    if (!key || interfaceId !== STONE_PLAQUE_GROUP) return;
    p.setAttribute(GOLEM_RECORD_OPEN, null);
    if (key === "frostenhorn" && (stage(p) === S.MACHINE || p.__dt2ChaptersRecord)) {
      p.__dt2ChaptersRecord = false;
      return;
    }
    if (stage(p) !== S.MACHINE || p.getAttribute(BANIKAN_LEFT)) {
      // Dr Banikan is gone (after the quest too): the golem's own "valid and accessible" ending.
      startTranscript(api, p, N.GOLEM_3, PAGE, "familiar-faces-powering-up-the-golem-machine", (steps) => {
        const found = steps.find((step) => step.id === GOLEM_RECORD_FOUND_STEP)?.steps ?? [];
        return found.slice(found.findIndex((step) => step.type === "action") + 1);
      });
      return;
    }
    // The record itself was the interface; the transcript repeats it as a message first. The name
    // counts as asked only on the reaction's last line (golemReactionLine).
    startTranscript(api, p, N.GOLEM_3, PAGE, golemRecordVariant(key), (steps) => steps.filter((step, i) => !(i === 0 && step.type === "message")));
  }
  const golemRecordVariant = (key) => `familiar-faces-powering-up-the-golem-machine-${key === "whisperer" ? "the-whisperer-true-name-classified" : key}`;
  /**
   * rsprox 1703: a name's varbit goes 0 -> 1 as its record opens and 1 -> 2 only on the last line
   * of Dr Banikan's reaction (Sucellus [1374], Whisperer [1395], Vardorvis [1412], Perseriya
   * [1433]); a reaction cut short leaves it at 1 and the name is searched again ([1353], [1424]).
   * The last line is the transcript's, before its "final term" conditions.
   */
  function golemReactionLine(event, onShow) {
    const p = event.player;
    if (stage(p) !== S.MACHINE) return false;
    const variants = (event.pages ?? []).flatMap((page) => page?.variants ?? []);
    const key = Object.keys(GOLEM_RECORDS).find((name) => GOLEM_RECORDS[name].bit && variants.includes(golemRecordVariant(name)));
    if (!key) return false;
    const { loadTranscripts } = require("../QuestRuntime");
    const steps = loadTranscripts(api)?.[PAGE]?.variants?.[golemRecordVariant(key)] ?? [];
    const end = steps.findIndex((step) => step.type === "condition");
    const last = steps.slice(0, end < 0 ? steps.length : end).reverse().find((step) => typeof (step.player ?? step.text) === "string" && step.type !== "message");
    if (!last || event.text !== (last.player ?? last.text)) return false;
    onShow(() => {
      p.setAttribute(SEARCHED_NAMES, (Number(p.getAttribute(SEARCHED_NAMES)) || 0) | GOLEM_RECORDS[key].bit);
      syncNativeProgress(p);
    });
    return true;
  }
  /**
   * "Do you wish to specify another search term?" Yes. jumps back into the main transcript (HvcjUM),
   * which a record's transcript cannot reach. Live plays the golem's prompt with no echo of the
   * choice (rsprox 1703 [1375-1377]).
   */
  function golemSearchAgain(choice) {
    const p = choice?.player;
    if (!p || choice.option !== "Yes." || stage(p) < S.MACHINE || (stage(p) === S.MACHINE && !p.getAttribute(GOLEM_SOLVED))) return;
    const variants = (choice.pages ?? []).flatMap((page) => page?.variants ?? []);
    if (!variants.some((variant) => String(variant).startsWith("familiar-faces-powering-up-the-golem-machine"))) return;
    choice.end = true;
    golemLines(p, ["Please specify a search term."], () => promptGolemSearch(p));
  }
  function onWidgetAction(event) {
    const p = event?.player, packet = event?.packet;
    const area = p?.getAttribute(ATTR_WAR_ROOM);
    if (!packet || stage(p) < S.MACHINE || stage(p) >= S.CHAPTERS || !p.getAttribute(CELLS_INSERTED)
      || !p.getAttribute(PUZZLE_OPEN) || !area || area.isDestroyed?.() || p.getPrivateArea?.() !== area) return;
    if (packet.type === "widget_drag") {
      if ((packet.sourceWidgetId >>> 16) !== PUZZLE_GROUP || (packet.targetWidgetId >>> 16) !== PUZZLE_GROUP) return;
      const positions = cellPositions(p);
      const from = Number(packet.sourceSlot), to = Number(packet.targetSlot);
      if (!positions || !Number.isInteger(from) || !Number.isInteger(to) || to < 0 || to > 63) return;
      // Live drags a cell from dt2_warmind_puzzle:cells (sub = cell number) onto :squares
      // (sub = square), rsprox 1703; a square-to-square drag moves that square's cell.
      const fromComponent = packet.sourceWidgetId & 0xffff;
      const cell = fromComponent === PUZZLE_CELLS_COMPONENT ? (from < 8 ? from : -1) : positions.indexOf(from);
      if ((packet.targetWidgetId & 0xffff) !== PUZZLE_SQUARES_COMPONENT) return;
      if (cell >= 0 && !positions.includes(to)) {
        positions[cell] = to;
        syncCellPositions(p, positions);
      }
      event.handled = true;
      return;
    }
    if (packet.type !== "widget_action" || packet.groupId !== PUZZLE_GROUP || packet.childId !== PUZZLE_BUTTON_COMPONENT) return;
    event.handled = true;
    const positions = cellPositions(p);
    // The cells are identical: any order that fills the solution's squares powers it.
    const solved = positions && [...positions].sort((x, y) => x - y).join() === [...CELL_SOLUTION].sort((x, y) => x - y).join();
    if (!solved) return wrongGolemSolution(p);
    p.setAttribute(GOLEM_SOLVED, true);
    p.setAttribute(PUZZLE_OPEN, false);
    syncNativeProgress(p);
    p.getPacketSender().sendInterfaceRemoval();
    p.getPacketSender().sendSound(GOLEM_POWERED_SOUND, 0, 0);
    // The transcript carries on past its input prompt (cI7y6E); searchGolem plays the answer.
    startTranscript(api, p, N.GOLEM_3, PAGE, "familiar-faces-powering-up-the-golem-machine",
      (steps) => steps.slice(0, steps.findIndex((step) => step.id === GOLEM_PROMPT_STEP) + 1));
  }
  function promptGolemSearch(p) {
    // rsprox 1703 [1329]: 36 by the first prompt; the line hook sets it on the first power-up.
    if (stage(p) === S.MACHINE && p.getAttribute(GOLEM_SOLVED) && opening.stepValue(p) !== 36) opening.setStep(p, 36);
    p.setEnteredSyntaxAction({ execute: (term) => searchGolem(p, term) });
    // rsprox 1703 [1330], 3229 [2215]: script 110's title.
    p.getPacketSender().sendEnterInputPrompt("Enter a term to search for:");
  }
  /**
   * The Wiki's (Golem (Desert Treasure II)) alternative names for the records we have text for, and
   * its terms the golem denies. Matching is exact apart from case: the Wiki notes "Thammaron" was
   * only accepted once added, after the misspelt "Thamarron", and rsprox 1703 [1336] found no data
   * for "vardorvis" behind leading spaces.
   */
  const GOLEM_TERM_ALIASES = {
    "carnifex maximus": "vardorvis", "praefectus classis": "perseriya", "duke sucellus": "sucellus",
    "the whisperer": "whisperer", "pontifex maximus": "azzanadra",
  };
  const GOLEM_DENIED_TERMS = new Set(["zaros", "seren", "sliske", "stone of jas", "eye of saradomin", "primus", "erebus",
    "shadow realm", "staff of armadyl", "prifddinas", "tirannwn", "blackstone", "elder horn", "imperium", "orcus",
    "romily weaklax", "romily"]);
  function golemRecordKey(input) {
    const term = String(input ?? "").toLowerCase();
    const key = Object.hasOwn(GOLEM_TERM_ALIASES, term) ? GOLEM_TERM_ALIASES[term] : term;
    // Own keys only: inherited names such as constructor/__proto__ are not records.
    return Object.hasOwn(GOLEM_RECORDS, key) ? key : null;
  }
  function searchGolem(p, input) {
    // Not trimmed: rsprox 1703 [1336] "                      vardorvis" found no data.
    const term = golemRecordKey(input);
    const record = term ? GOLEM_RECORDS[term] : null;
    const searched = Number(p.getAttribute(SEARCHED_NAMES)) || 0;
    const denied = GOLEM_DENIED_TERMS.has(String(input ?? "").toLowerCase())
      || (term === "frostenhorn" && stage(p) === S.MACHINE && (searched !== 15 || !p.getAttribute(BANIKAN_LEFT)));
    if (!record || denied) {
      // Wiki transcript "powering up the golem machine".
      return golemLines(p, ["Checking...", denied ? "Error: Access to data denied." : "Error: No data found.",
        "Please specify another search term."], () => promptGolemSearch(p));
    }
    golemLines(p, ["Checking...", "Data found. Outputting now."], () => {
      if (record.bit) {
        p.setAttribute(GOLEM_FOUND, (Number(p.getAttribute(GOLEM_FOUND)) || 0) | record.bit);
        syncNativeProgress(p);
      } else if (term === "frostenhorn" && stage(p) === S.MACHINE) {
        // rsprox 1703 [1459-1465]: nothing follows this record's close.
        p.__dt2ChaptersRecord = true;
        // Live sets 40 -> 42 and opens all four chapters as the Frostenhorn record opens (rsprox 1703).
        openChapters(p);
        p.setAttribute(ATTR, null);
      }
      openGolemRecord(p, term);
    });
  }
  /** Kasonde's serum hand-over checks the bag before giving the potion (Wiki transcript). */
  function resolveSerumSpaceCondition({ player, stepId }) {
    if (stepId !== SERUM_SPACE_CONDITION_STEP || !inChapter(player, "vardorvis")) return null;
    const carried = [I.UNFINISHED_SERUM, I.UNFINISHED_SERUM_2, I.STRANGLER_SERUM].some((id) => has(player, id));
    return !carried && player.getInventory().getFreeSlots() < 1;
  }
  function resolveGolemSearchCondition({ player, text }) {
    if (stage(player) !== S.MACHINE) return null;
    if (!/^If (Vardorvis|Perseriya|Sucellus|The Whisperer|Azzanadra) was (not )?the final term for which the player searched$/i.test(text)) return null;
    const finished = Number(player.getAttribute(SEARCHED_NAMES)) === 15;
    return /was not /i.test(text) ? !finished : finished;
  }
  function talkElissa({ player: p, npcId }) {
    if (!inChapter(p, "vardorvis")) return false;
    if (Number(p.getAttribute(VARDORVIS_PROGRESS)) > 0) {
      startTranscript(api, p, npcId, PAGE, "carnifex-maximus-vardorvis-talking-to-elissa-again", elissaRegularOptions);
      return;
    }
    talk(p, npcId, "carnifex-maximus-vardorvis-talking-to-elissa");
  }
  /**
   * The Wiki's repeat lists "What do you do here?" and "What is this place?" with no lines: they are
   * Elissa's own talk (her page's transcript, as the first DT2 talk plays them, rsprox 1703 [1548]).
   * An empty option takes the steps of her regular option of the same text.
   */
  function elissaRegularOptions(steps) {
    const { loadTranscripts } = require("../QuestRuntime");
    const regular = (loadTranscripts(api)?.Elissa?.steps ?? []).find((step) => step.type === "choice")?.options ?? [];
    return steps.map((step) => step.type !== "choice" ? step : {
      ...step,
      options: step.options.map((option) => option.steps?.length ? option
        : { ...option, steps: regular.find((own) => own.text === option.text)?.steps ?? option.steps }),
    });
  }
  function talkBarus({ player: p, npcId }) {
    if (!inChapter(p, "vardorvis")) return false;
    const progress = Number(p.getAttribute(VARDORVIS_PROGRESS)) || 0;
    if (progress === 0) return false; // His own talk until Elissa has sent the player.
    if (progress > 1) return talk(p, npcId, "carnifex-maximus-vardorvis-talking-to-barus-talking-to-barus-again");
    talk(p, npcId, "carnifex-maximus-vardorvis-talking-to-barus");
  }
  function talkKasonde({ player: p, npcId }) {
    if (!inChapter(p, "vardorvis")) return false;
    const progress = Number(p.getAttribute(VARDORVIS_PROGRESS)) || 0;
    const hideout = p.getAttribute(ATTR_STRANGLEWOOD_HIDEOUT);
    if (hideout) {
      if (hideout.defended) return talk(p, npcId, "carnifex-maximus-vardorvis-talking-to-kasonde-after-holding-back-the-horde");
      return true;
    }
    if (progress === 6) {
      talk(p, npcId, "carnifex-maximus-vardorvis-talking-to-kasonde");
      return;
    }
    if (progress === 7 || progress === 8) return talk(p, npcId, "carnifex-maximus-vardorvis-talking-to-kasonde-talking-to-kasonde-again");
    if (progress === 9) {
      talk(p, npcId, "carnifex-maximus-vardorvis-talking-to-kasonde-back-on-the-surface");
      return;
    }
    if (progress === 10 || progress === 11) {
      talk(p, npcId, "carnifex-maximus-vardorvis-talking-to-kasonde-back-on-the-surface-talking-to-kasonde-again-before-retrieving-the-ingredients");
      return;
    }
    // A Strangler serum gone before it was drunk: "You'll need to make another." (its Destroy text), from Kasonde's
    // unfinished one again.
    const lostSerum = progress === 15 && !ownsAnywhere(api, p, I.STRANGLER_SERUM);
    if (progress === 13 || progress === 14 || lostSerum) {
      const carried = [I.UNFINISHED_SERUM, I.UNFINISHED_SERUM_2, I.STRANGLER_SERUM].some(id => has(p, id));
      if (progress !== 13 && carried) return p.sendMessage("Mix the Korbal herb into the unfinished serum, then add the Argian berries.");
      if (!carried && p.getInventory().getFreeSlots() < 1) return p.sendMessage("You need inventory space for Kasonde's unfinished serum.");
      return talk(p, npcId, progress === 13
        ? "carnifex-maximus-vardorvis-talking-to-kasonde-after-killing-the-strangled-in-the-temple"
        : "carnifex-maximus-vardorvis-talking-to-kasonde-after-killing-the-strangled-in-the-temple-reclaiming-the-unfinished-serum");
    }
    if (progress === 15) {
      talk(p, npcId, "carnifex-maximus-vardorvis-talking-to-kasonde-after-killing-the-strangled-in-the-temple-talking-to-kasonde-after-making-the-potion");
      return;
    }
    if (progress === 16) talk(p, npcId, "carnifex-maximus-vardorvis-talking-to-kasonde-after-killing-the-strangled-in-the-temple-talking-to-kasonde-after-drinking-the-potion");
    if (progress === 18) return talk(p, npcId, "carnifex-maximus-vardorvis-entering-the-temple-after-defeating-vardorvis");
    if (progress === 20) {
      talk(p, npcId, "carnifex-maximus-vardorvis-talking-to-kasonde-after-defeating-him");
    }
  }
  function handleItemAction(event) {
    const { player: p, itemId, option } = event;
    const action = String(option || "").toLowerCase();
    if (lassarCity.handleItemAction(event)) return true;
    // rsprox 1703 t18048: the 219 skill menu, a confirm and a mesbox (dt2/Finale.DesertTreasureII.js).
    if (itemId === I.ANCIENT_LAMP && action === "rub") return finale.rubLamp(event);
    if (inChapter(p, "leviathan") && itemId === I.OLD_TABLET && action === "read"
      && p.getAttribute(SCAR_BOAT_ROOM) && has(p, I.OLD_TABLET)) {
      scarLive.readTablet(p, I.OLD_TABLET, SCAR_OLD_TABLET_READ, 18);
      event.handled = true;
      return true;
    }
    if (inChapter(p, "leviathan") && itemId === I.DAMP_TABLET && action === "read"
      && p.getAttribute("desert-treasure-ii:scar-boat-room-two") && has(p, I.DAMP_TABLET)) {
      scarLive.readTablet(p, I.DAMP_TABLET, "desert-treasure-ii:scar-boat-room-two-tablet-read", 26);
      event.handled = true;
      return true;
    }
    if (inChapter(p, "leviathan") && itemId === I.DAMP_TABLET_2 && action === "read"
      && p.getAttribute(SCAR_BOAT3_ROOM) && has(p, I.DAMP_TABLET_2)) {
      scarLive.readTablet(p, I.DAMP_TABLET_2, "desert-treasure-ii:scar-boat3-tablet-read", 34);
      event.handled = true;
      return true;
    }
    if (itemId === I.PRISONERS_LETTER && action === "read") {
      // The letter is a long scroll in 1703 (173600-173640); the first read moves the cell to 12.
      openLongScroll(p, "", [PRISONERS_LETTER_TEXT]);
      if (inChapter(p, "sucellus") && p.getAttribute(SUCELLUS_CELL_ENTERED)
        && (Number(p.getAttribute(SUCELLUS_CELL_PROGRESS)) || 0) === 2) {
        p.setAttribute(SUCELLUS_CELL_PROGRESS, 3);
        syncNativeProgress(p);
      }
      event.handled = true;
      return true;
    }
    if (!inChapter(p, "vardorvis")) return;
    if (itemId === KASONDE_NOTE && action === "read") {
      if ((Number(p.getAttribute(VARDORVIS_PROGRESS)) || 0) === 3) p.setAttribute(VARDORVIS_PROGRESS, 4);
      openKasondeNote(p);
      event.handled = true;
      return true;
    }
    if (itemId === KASONDE_POTION && action === "drink") {
      const progress = Number(p.getAttribute(VARDORVIS_PROGRESS)) || 0;
      if (progress < 4) {
        talk(p, N.GOLEM_3, "carnifex-maximus-vardorvis-attempting-to-drink-the-potion-before-reading-the-note");
        event.handled = true;
        return true;
      }
      if (progress === 4 && has(p, KASONDE_POTION)) {
        p.getInventory().deleteNumber(KASONDE_POTION, 1);
        p.setAttribute(VARDORVIS_PROGRESS, 5);
        // rsprox 1703: human_eat (829), sound 2401.
        p.performAnimation?.(new api.core.Animation(DRINK_ANIM));
        p.getPacketSender().sendSound(DRINK_SOUND, 0, 0);
        p.sendMessage("You drink the potion. It tastes horrible.");
        event.handled = true;
        return true;
      }
    }
    if (itemId === I.STRANGLER_SERUM && action === "drink") {
      event.handled = true;
      // rsprox 1703 drinks it straight after mixing, as Quest Helper does (no talk in between).
      if (!has(p, I.STRANGLER_SERUM) || (Number(p.getAttribute(VARDORVIS_PROGRESS)) || 0) < 15) return true;
      p.getInventory().deleteNumber(I.STRANGLER_SERUM, 1);
      // rsprox 1703 [3089]: a spare Korbal herb goes with it.
      const spareHerbs = p.getInventory().getAmount(I.KORBAL_HERB) || 0;
      if (spareHerbs > 0) p.getInventory().deleteNumber(I.KORBAL_HERB, spareHerbs);
      if ((Number(p.getAttribute(VARDORVIS_PROGRESS)) || 0) < 16) p.setAttribute(VARDORVIS_PROGRESS, 16);
      infection.reset(p); // rsprox 1703 [3089]: 0 and the HUD closed for good
      p.performAnimation?.(new api.core.Animation(DRINK_ANIM));
      p.getPacketSender().sendSound(DRINK_SOUND, 0, 0);
      p.sendMessage("You drink the potion. It somehow tastes even worse than the last one.");
      return true;
    }
    return false;
  }
  function handleItemOnItem(event) {
    const { player: p, usedItemId: itemId1, usedWithItemId: itemId2 } = event;
    if (lassarCity.handleItemOnItem(event)) return true;
    if (inChapter(p, "sucellus")) {
      // Grinding is the boss plugin's (repeat every 3 ticks, Herblore-scaled doses).
      const arena = p.getAttribute(SUCELLUS_AREA)?.arena;
      if (arena && ghorrock.arenaGrind(arena, { itemId1, itemId2 })) return true;
    }
    if (inChapter(p, "leviathan") && p.getAttribute(SCAR_RIFT_LIVE)) {
      const recipe = SCAR_NERVE_RECIPES.find(([first, second]) =>
        (itemId1 === first && itemId2 === second) || (itemId1 === second && itemId2 === first));
      if (recipe && has(p, recipe[0]) && has(p, recipe[1])) {
        p.getInventory().deleteNumber(recipe[0], 1);
        p.getInventory().deleteNumber(recipe[1], 1);
        p.getInventory().adds(recipe[2], 1);
        p.performAnimation?.(new api.core.Animation(713));
        // Live writes "a" before every nerve, "a astral nerve" included (rsprox 1703).
        scarLive.objectBox(p, recipe[2], `You combine the nerves to create a ${SCAR_NERVE_NAMES.get(recipe[2]) ?? "rune"} nerve.`, false);
        return true;
      }
      if (SCAR_NERVE_NAMES.has(itemId1) && SCAR_NERVE_NAMES.has(itemId2) && has(p, itemId1) && has(p, itemId2)) {
        p.getInventory().deleteNumber(itemId1, 1);
        p.getInventory().deleteNumber(itemId2, 1);
        p.getPacketSender().sendSound(1436, 0, 0);
        p.sendMessage("<col=e00a19>The nerves weren't compatible and crumble to dust.");
        return true;
      }
    }
    if (!inChapter(p, "vardorvis") || (Number(p.getAttribute(VARDORVIS_PROGRESS)) || 0) < 11) return false;
    const pair = new Set([itemId1, itemId2]);
    if (pair.has(I.UNFINISHED_SERUM) && pair.has(I.KORBAL_HERB) && has(p, I.UNFINISHED_SERUM) && has(p, I.KORBAL_HERB)) {
      p.getInventory().deleteNumber(I.UNFINISHED_SERUM, 1);
      p.getInventory().deleteNumber(I.KORBAL_HERB, 1);
      p.getInventory().adds(I.UNFINISHED_SERUM_2, 1);
      mixStranglerSerum(p, I.UNFINISHED_SERUM_2, "You mix the herb into the potion.");
      return true;
    }
    if (pair.has(I.UNFINISHED_SERUM_2) && pair.has(I.ARGIAN_BERRIES) && has(p, I.UNFINISHED_SERUM_2) && has(p, I.ARGIAN_BERRIES)) {
      p.getInventory().deleteNumber(I.UNFINISHED_SERUM_2, 1);
      p.getInventory().deleteNumber(I.ARGIAN_BERRIES, 1);
      p.getInventory().adds(I.STRANGLER_SERUM, 1);
      p.setAttribute(VARDORVIS_PROGRESS, 15);
      mixStranglerSerum(p, I.STRANGLER_SERUM, "You mix the berries into the potion.");
      return true;
    }
    return false;
  }
  function useItemOnItem(event) {
    const handled = handleItemOnItem(event);
    if (handled === true) event.handled = true;
    return handled;
  }
  function handleObjectInteraction(event) {
    const handled = handleObject(event);
    if (handled === true) event.handled = true;
    return handled;
  }
  function handleObject(event) {
    const { player: p, objectId, definition, location } = event;
    const s = stage(p);
    const vaultTile = vaultSourceTile(p, location);
    const finalTile = finalRoomSourceTile(p, location);
    const roomTile = warRoomSourceTile(p, location);
    const scarTile = scarSourceTile(p, location);
    const scarMazeTile = scarMazeSourceTile(p, location);
    const scarMazeTwoTile = scarMazeTwoSourceTile(p, location);
    const scarMazeThreeTile = scarMazeThreeSourceTile(p, location);
    const leviathanTile = leviathanSourceTile(p, location);
    const sucellusTile = sucellusSourceTile(p, location);
    const visibleId = definition?.id ?? objectId;
    const option = String(event.option ?? "").toLowerCase();
    // The temple's barrier, portals, cell and the vault steps (rsprox 1703): dt2/Finale.DesertTreasureII.js.
    if (finale.handleObject(event, visibleId, option)) return true;
    // Strange shrines (multiloc 49553 -> 49548, Inspect): Infection.DesertTreasureII.js.
    if (infection.SHRINE_LOCS.includes(objectId) && (!option || option === "inspect") && infection.inspectShrine(p)) return true;
    if (handleLassarObject(event, visibleId, option)) return true;
    if (SCAR_REPAIR_LOCS.has(objectId) && (!option || option === "repair") && repairScarLoc(event)) return true;
    if (inChapter(p, "whisperer") && [47578, 47579, 49555, 49556].includes(visibleId)
      && p.getAttribute(LASSAR)?.whispererDefeated
      && (option === "search" || option === "take" || option === "inspect")) {
      const state = p.getAttribute(LASSAR) ?? {};
      if (!medallionClaimable(p, "whisperer")) return true;
      if (p.getInventory().getFreeSlots() < 1) {
        // Not recorded; the chapter's own full-inventory box (rsprox 1703, recall).
        statement(p, "You don't have enough inventory space to do that.");
        return true;
      }
      p.getInventory().adds(I.WHISPERERS_MEDALLION, 1);
      setLassar(p, { ...state, medallion: true });
      markMedallionFound(p, "whisperer");
      syncWhispererRemains(p, { ...state, medallion: true });
      // Rsprox 1703 t16262 (310097-310109): the mesbox chat line, then an item box (objectbox 193) with the medallion.
      p.getDialogueManager().startDialogues(new api.core.DialogueChainBuilder().add(
        new api.core.ItemStatementDialogue(0, I.WHISPERERS_MEDALLION, "You find a medallion amongst the entrails.")));
      return true;
    }
    if (inChapter(p, "whisperer") && visibleId === 48310 && p.getAttribute(LASSAR)?.medallion
      && (option === "exit" || option === "climb" || option === "leave")) {
      p.moveTo(new api.core.Location(2587, 6436, 0));
      return true;
    }
    if ((s === S.FINALE || s === S.COMPLETE) && finalTile && visibleId === 48890 && finalTile.x === 3294 && finalTile.y === 6411 && option === "climb") {
      const finalRoom = p.getAttribute(FINAL_ROOM);
      finalRoom?.leave?.(p);
      finalRoom?.destroy?.();
      p.setAttribute(FINAL_ROOM, null);
      if (!p.getAttribute(FINAL_WIGHTS_COMPLETE)) p.setAttribute(FINAL_WIGHTS_STARTED, false);
      finale.leaveHornRoom(p);
      enterVault(p);
      return true;
    }
    if (!vaultTile && location?.x === 3511 && Math.abs(location.y - 2970) <= 1
      && [O.VAULT_DOOR_2, O.VAULT_DOOR_3].includes(objectId)
      && inLastMedallionTrial(p) && has(p, lastMedallion(p))
      && !p.getAttribute(FINAL_CELL_ACTIVE) && !p.getAttribute(FINAL_FIGURE_DEFEATED)) {
      return finale.startKnockout(p);
    }
    if (inChapter(p, "sucellus")) {
      const worldX = location?.x, worldY = location?.y, worldZ = location?.z ?? location?.getZ?.() ?? 0;
      if (!sucellusTile && objectId === 49513 && worldX === 2926 && worldY === 10354 && worldZ === 0) {
        if (!p.getAttribute(SUCELLUS_CAPTAIN_ACCEPTED)) {
          talk(p, N.CAPTAIN_MALLETA, "duke-sucellus-of-the-sixth-legion-talking-to-captain-malleta");
          return true;
        }
        enterGhorrockPrison(p);
        return true;
      }
      if (!sucellusTile && visibleId === SUCELLUS_BOSS_GATE && worldX === 3039 && worldY === 6433 && worldZ === 0) {
        if (!p.getAttribute(SUCELLUS_PRISON_COMPLETE)) return false;
        enterSucellusArea(p, false);
        p.moveTo(p.getAttribute(SUCELLUS_AREA).tile(3039 - 2872, 6432 - 6336, 0));
        enterSucellusAsylum(p);
        return true;
      }
      if (sucellusTile) {
        const cellProgress = Number(p.getAttribute(SUCELLUS_CELL_PROGRESS)) || 0;
        if (visibleId === SUCELLUS_BOSS_GATE && sucellusTile.x === 3039 && sucellusTile.y === 6433 && sucellusTile.z === 0) {
          if (!p.getAttribute(SUCELLUS_PRISON_COMPLETE)) return false;
          if (p.getAttribute(SUCELLUS_DEFEATED)) {
            recoverLostSucellusKey(p);
            // From inside the arena (on or north of the gate) after the kill, the gate leaves as 49139 does.
            const area = p.getAttribute(SUCELLUS_AREA);
            if (area instanceof SucellusArea && !area.isDestroyed() && p.getLocation().getY() >= event.object?.getLocation?.()?.getY?.()) {
              ghorrock.fadeMove(p, 2, () => p.moveTo(area.tile(3039 - 2872, 6432 - 6336, 0)));
            }
          } else enterSucellusAsylum(p);
          return true;
        }
        if (visibleId === 49120 && sucellusTile.x === 2945 && sucellusTile.y === 6389 && sucellusTile.z === 2) {
          return false;
        }
        if (p.getAttribute(SUCELLUS_CELL_ENTERED) && !p.getAttribute(SUCELLUS_CELL_ESCAPED)
          && cellObjectInteraction(p, visibleId, objectId, sucellusTile, cellProgress)) return true;
        // The Assassin's lockpick, lost before it opened the padlocked gate.
        if (objectId === 49514 && atCellTile(sucellusTile, PRISON_BED) && Number(p.getAttribute(SUCELLUS_PRISON_PROGRESS)) === 22
          && cellItemLost(p, I.LOCKPICK_4)) {
          reclaimLockpick(p);
          return true;
        }
        // 49139 Leave: a fade to the asylum side of the gate, 3039,6432 (1703, 229168-229194).
        if (sucellusTile.x === 3039 && sucellusTile.y === 6433 && visibleId === SUCELLUS_LEAVE_GATE) {
          const area = p.getAttribute(SUCELLUS_AREA);
          if (area instanceof SucellusArea && !area.isDestroyed()) {
            ghorrock.fadeMove(p, 2, () => {
              p.moveTo(area.tile(3039 - 2872, 6432 - 6336, 0));
              area.arena?.restoreView();
            });
          }
          return true;
        }
        const arena = p.getAttribute(SUCELLUS_AREA)?.arena;
        if (arena && ghorrock.arenaObject(arena, event)) return true;
        // 1703 (229450-229518): the odd key in an objectbox, 15179, sound 2419, the gate open three ticks later.
        if (visibleId === SUCELLUS_MEDALLION_GATE && sucellusTile.x === 3023 && sucellusTile.y === 6425) {
          if (p.getAttribute(SUCELLUS_WEST_ROOM)) {
            // Unlocked for good: a new copy of the prison (a relog) has the gate shut again, and it
            // opens as any unlocked gate does.
            if (!event.object) return false;
            event.handled = true;
            ghorrock.passGate(p, p.getAttribute(SUCELLUS_AREA), event.object);
            return true;
          }
          if (!p.getAttribute(SUCELLUS_DEFEATED) || !has(p, I.ODD_KEY)) return false;
          event.handled = true;
          p.getInventory().deleteNumber(I.ODD_KEY, 1);
          p.setAttribute(SUCELLUS_WEST_ROOM, true);
          p.getPacketSender().sendVarbit(SUCELLUS_WEST_GATE_VARBIT, 1);
          ghorrock.sound(p, 2419);
          itemStatement(p, I.ODD_KEY, "You use the key to unlock the gate.");
          const gate = event.object;
          const area = p.getAttribute(SUCELLUS_AREA);
          spawnSucellusWestAssassin(p, area);
          const atGate = staying(p); // for who has left, it opens from now on as any unlocked gate does
          if (gate) nextTicks(p, 3, () => atGate() && ghorrock.passGate(p, area, gate));
          return true;
        }
        // 1703 (230159-230207): sounds 52 and 51, the medallion's objectbox, 68 (dt2 +2) and 15161 back to 0.
        if (visibleId === SUCELLUS_MEDALLION_CHEST && sucellusTile.x === 3021 && sucellusTile.y === 6420) {
          if (!p.getAttribute(SUCELLUS_WEST_ASSASSIN_TALKED) || !medallionClaimable(p, "sucellus")) return false;
          event.handled = true;
          if (p.getInventory().getFreeSlots() < 1) {
            // Not recorded at this chest; the quest's own full-inventory box (rsprox 1703, recall).
            statement(p, "You don't have enough inventory space to do that.");
            return true;
          }
          ghorrock.sound(p, 52, 10);
          p.getInventory().adds(I.SUCELLUS_MEDALLION, 1);
          markMedallionFound(p, "sucellus");
          setPursuerChecker(p, 0);
          ghorrock.sound(p, 51, 45);
          ghorrock.showOpenChest(event.object, p.getAttribute(SUCELLUS_AREA));
          itemStatement(p, I.SUCELLUS_MEDALLION, "You open the chest and find a medallion inside.");
          return true;
        }
      }
    }
    if (objectId === O.SHIPWRECK && (event.clickType ?? 1) === 1
      && burnScarShipwreck(p, scarMazeTile, scarMazeTwoTile, scarMazeThreeTile)) {
      event.handled = true;
      return true;
    }
    if (inChapter(p, "leviathan") && leviathanTile) {
      const leviathanArea = p.getAttribute(ATTR_LEVIATHAN_AREA);
      // rsprox 1703: the brain holds (2070,6368) take the player up to 2071,6368, then the fight starts.
      if (visibleId === 47593 && leviathanTile.x === 2070 && leviathanTile.y === 6368) {
        if (p.getAttribute(SCAR_LEVIATHAN_KILLED) || !(leviathanArea instanceof LeviathanArea)) return true;
        // 1703:153849: the holds become wall 49224 as they are used; once is all they take.
        scarLive.useBrainHolds(p, leviathanArea, leviathanArea.tile(15, 32, 0), () => spawnBoss(p, "leviathan"));
        return true;
      }
      // The island rowboat (49215, 2065,6371): Escape / Quick-escape back to the camp before the kill.
      if (objectId === scarLive.LEVIATHAN_LAIR.boatEscape && leviathanTile.x === 2065 && leviathanTile.y === 6371) {
        if (p.getAttribute(SCAR_LEVIATHAN_KILLED) || !(leviathanArea instanceof LeviathanArea)) return true;
        const quick = option === "quick-escape" || (!option && event.clickType === 2);
        scarLive.escapeLair(p, quick, () => leaveLeviathanLair(p));
        event.handled = true;
        return true;
      }
      // rsprox 1703: seq 827, then 2092,6380 on the ledge; dt2_scar is already 42 from the kill.
      if ([47594, 49210].includes(visibleId) && leviathanTile.x === 2091 && leviathanTile.y === 6380) {
        if (!p.getAttribute(SCAR_LEVIATHAN_KILLED) || !(leviathanArea instanceof LeviathanArea)) return true;
        scarLive.climbHandholds(p, leviathanArea.tile(36, 44, 0));
        return true;
      }
      // rsprox 1703:163782-164083: two hops 2094 -> 2096 -> 2098,6382; "Persten rows out" opens with a
      // fade on the second, then 44 and Persten (12416) on 2098,6374. The talk waits for a click on him.
      if ([49529, 49210].includes(visibleId) && leviathanTile.x === 2096 && leviathanTile.y === 6382) {
        if (!p.getAttribute(SCAR_LEVIATHAN_KILLED) || !(leviathanArea instanceof LeviathanArea)) return true;
        scarLive.hopStones(p, leviathanArea.tile(38, 46, 0), 2, 2);
        if (!p.getAttribute(SCAR_PERSTEN_LEFT_SHIP) && !p.getAttribute(SCAR_SHIP_REACHED)) {
          scarLive.perstenRowsOut(p, () => {
            if (leviathanArea.isDestroyed()) return;
            p.setAttribute(SCAR_SHIP_REACHED, true);
            setScarVarbit(p, 44);
            spawnScarPerstenAtShip(p, leviathanArea);
          });
        }
        return true;
      }
      if ([49218, 49219].includes(visibleId) && leviathanTile.x === 2099 && leviathanTile.y === 6374) {
        if (!p.getAttribute(SCAR_PERSTEN_LEFT_SHIP)) return true;
        if (medallionClaimable(p, "leviathan")) {
          if (p.getInventory().getFreeSlots() < 1) {
            p.sendMessage("You need an empty inventory slot to take the medallion.");
            return true;
          }
          p.setAttribute(SCAR_LEVIATHAN_DEBRIS_SEARCHED, true);
          p.getInventory().adds(I.PERSERIYAS_MEDALLION, 1);
          markMedallionFound(p, "leviathan");
          setScarVarbit(p, 48);
          // rsprox 1703:165261-165279: an objectbox with the medallion and sound 2582.
          scarLive.objectBox(p, I.PERSERIYAS_MEDALLION, "You find a medallion in the debris.");
        } else p.sendMessage("You find nothing else in the debris.");
        return true;
      }
    }
    if (touchScarEnergy(event)) return true;
    if (handleScarMazeThreeObject(event, scarMazeThreeTile)) return true;
    if (inChapter(p, "leviathan") && scarMazeTwoTile) {
      if (objectId === O.PASSAGE_17 && scarMazeTwoTile.x === 1790 && scarMazeTwoTile.y === 6405) {
        const maze = p.getAttribute(ATTR_SCAR_MAZE_TWO);
        if (maze instanceof ScarMazeTwoArea && !maze.isDestroyed()) {
          maze.leave(p, false);
          const scar = enterScar(p);
          p.moveTo(scar.tile(51, 43, 0));
          setScarVarbit(p, p.getAttribute(SCAR_BOAT2_BURNED) ? 28 : 24);
        }
        return true;
      }
      if (objectId === O.PASSAGE_18 && scarMazeTwoTile.x === 1756 && scarMazeTwoTile.y === 6420) {
        const maze = p.getAttribute(ATTR_SCAR_MAZE_TWO);
        const sourceX = p.getLocation().getX() - maze.getBaseX() + 1696;
        p.moveTo(maze.tile(sourceX < 1756 ? 62 : 59, 20, 0));
        if (sourceX < 1756) return true;
        if (!p.getAttribute(SCAR_AXON_ROOM_COMPLETE)) {
          spawnScarAxons(p, maze);
        }
        return true;
      }
      if (objectId === O.NEURAL_TELEPORTER_2 && scarMazeTwoTile.x === 1730 && scarMazeTwoTile.y === 6434) {
        p.moveTo(p.getAttribute(ATTR_SCAR_MAZE_TWO).tile(92, 18, 0));
        return true;
      }
      if (objectId === O.NEURAL_TELEPORTER && scarMazeTwoTile.x === 1789 && scarMazeTwoTile.y === 6417) {
        p.moveTo(p.getAttribute(ATTR_SCAR_MAZE_TWO).tile(36, 35, 0));
        return true;
      }
      if (objectId === O.NEURAL_TELEPORTER_3 && scarMazeTwoTile.x === 1741 && scarMazeTwoTile.y === 6402) {
        p.moveTo(p.getAttribute(ATTR_SCAR_MAZE_TWO).tile(36, 59, 0));
        return true;
      }
      if (objectId === O.NEURAL_TELEPORTER_4 && scarMazeTwoTile.x === 1730 && scarMazeTwoTile.y === 6458) {
        p.moveTo(p.getAttribute(ATTR_SCAR_MAZE_TWO).tile(46, 3, 0));
        return true;
      }
      if (objectId === O.PASSAGE_19 && scarMazeTwoTile.x === 1783 && scarMazeTwoTile.y === 6441) {
        const maze = p.getAttribute(ATTR_SCAR_MAZE_TWO);
        const sourceY = p.getLocation().getY() - maze.getBaseY() + 6400;
        p.setAttribute(SCAR_NERVE_ROOM_TWO_ACTIVE, false);
        p.moveTo(maze.tile(88, sourceY <= 6440 ? 44 : 40, 0));
        return true;
      }
      if (objectId === O.PASSAGE_19 && scarMazeTwoTile.x === 1782 && scarMazeTwoTile.y === 6420) {
        const maze = p.getAttribute(ATTR_SCAR_MAZE_TWO);
        const sourceY = p.getLocation().getY() - maze.getBaseY() + 6400;
        if (sourceY >= 6422) {
          p.setAttribute(SCAR_NERVE_ROOM_TWO_ACTIVE, false);
          p.moveTo(maze.tile(86, 19, 0));
          return true;
        }
        if (!p.getAttribute(SCAR_AXON_ROOM_COMPLETE)) {
          p.sendMessage("The axon terminals are still inactive.");
          return true;
        }
        const equipment = p.getEquipment();
        if (equipment.isSlotOccupied(api.core.Equipment.WEAPON_SLOT) || equipment.isSlotOccupied(api.core.Equipment.SHIELD_SLOT)) {
          scarLive.animate(p, 6103);
          scarLive.sound(p, 2452);
          scarLive.mesbox(p, "You can't seem to quite get through while holding something in your hands."); // rsprox 1703
          return true;
        }
        p.moveTo(maze.tile(86, 22, 0));
        if (p.getAttribute(SCAR_NERVE_ROOM_TWO_COMPLETE)) return true;
        p.setAttribute(SCAR_NERVE_ROOM_TWO_ACTIVE, true);
        p.setAttribute(SCAR_RIFT_LIVE, true);
        p.setAttribute(SCAR_NERVE_ROOM_TWO_AIR, 100);
        p.setAttribute(SCAR_NERVE_ROOM_TWO_BROKEN, []);
        p.setAttribute(SCAR_NERVE_ROOM_TWO_REPAIRED, []);
        p.getPacketSender().sendVarbit(15211, 100);
        p.getPacketSender().sendVarbit(15259, 0);
        return true;
      }
      if (objectId === O.PASSAGE_20 && scarMazeTwoTile.x === 1744 && scarMazeTwoTile.y === 6457) {
        const maze = p.getAttribute(ATTR_SCAR_MAZE_TWO);
        const sourceY = p.getLocation().getY() - maze.getBaseY() + 6400;
        if (sourceY <= 6456) {
          p.moveTo(maze.tile(48, 60, 0));
          return true;
        }
        if (!p.getAttribute(SCAR_NERVE_ROOM_TWO_COMPLETE)) {
          p.sendMessage("The four broken nerve endings still need their matching combined nerves.");
          return true;
        }
        p.setAttribute(SCAR_NERVE_ROOM_TWO_ACTIVE, false);
        p.moveTo(maze.tile(48, 56, 0));
        if (p.getAttribute(SCAR_SUMMON_ROOM_COMPLETE)) return true;
        p.getPacketSender().sendVarbit(15260, 0);
        spawnScarSummoningRoom(p, maze);
        return true;
      }
      if ([O.PASSAGE_22, O.PASSAGE_23].includes(objectId) && scarMazeTwoTile.x === 1771 && scarMazeTwoTile.y === 6459) {
        if (!p.getAttribute(SCAR_SUMMON_ROOM_COMPLETE)) {
          p.sendMessage("The summoning circle still protects the shipwreck passage.");
          return true;
        }
        const maze = p.getAttribute(ATTR_SCAR_MAZE_TWO);
        const sourceX = p.getLocation().getX() - maze.getBaseX() + 1696;
        p.moveTo(maze.tile(sourceX >= 1773 ? 74 : 77, 59, 0));
        p.setAttribute("desert-treasure-ii:scar-boat-room-two", true);
        p.getPacketSender().sendVarbit(15261, 1);
        scarLive.animate(p, 6103); // rsprox 1703: the crawl in, no message
        scarLive.sound(p, 2452);
        return true;
      }
      if (p.getAttribute(SCAR_NERVE_ROOM_TWO_ACTIVE)) {
        if (objectId === O.AIR_BUBBLE && SCAR_NERVE_AIR_BUBBLES.some(([x, y]) => x === scarMazeTwoTile.x && y === scarMazeTwoTile.y)) {
          p.setAttribute(SCAR_NERVE_ROOM_TWO_AIR, 100);
          p.getPacketSender().sendVarbit(15211, 100);
          return true;
        }
        const nerve = SCAR_NERVE_LOCATIONS_TWO.find(({ object, tiles }) =>
          object === (definition?.id ?? objectId) && tiles.some(([x, y]) => x === scarMazeTwoTile.x && y === scarMazeTwoTile.y));
        if (nerve) {
          const key = `${nerve.object}:${scarMazeTwoTile.x}:${scarMazeTwoTile.y}`;
          event.handled = true;
          return collectScarNerve(p, nerve.item, SCAR_NERVE_ROOM_TWO_BROKEN, key);
        }
      }
      if (p.getAttribute("desert-treasure-ii:scar-boat-room-two")) {
        if (objectId === 49425 && scarMazeTwoTile.x === 1774 && scarMazeTwoTile.y === 6448) {
          scarLive.searchCrate(p);
          return true;
        }
        if (objectId === 49427 && scarMazeTwoTile.x === 1779 && scarMazeTwoTile.y === 6448) {
          scarLive.searchSkeletonPowder(p);
          return true;
        }
        if (objectId === 49426 && scarMazeTwoTile.x === 1789 && scarMazeTwoTile.y === 6449) {
          scarLive.searchSkeletonKey(p);
          return true;
        }
        if (objectId === 49420 && scarMazeTwoTile.x === 1775 && scarMazeTwoTile.y === 6460) {
          if (!scarLive.openChest(p, I.DAMP_TABLET, "desert-treasure-ii:scar-boat-room-two-chest-open")) {
            p.sendMessage("The chest is locked. A slimy key may fit it.");
          }
          return true;
        }
      }
    }
    if (inChapter(p, "leviathan") && objectId === 49209 && scarTile
      && [[2031, 6430], [2033, 6430]].some(([x, y]) => scarTile.x === x && scarTile.y === y)) {
      if (!p.getAttribute(SCAR_DEMONS_DEFEATED)) {
        p.sendMessage("The Scarred demons must be defeated before you cross these stones.");
      } else {
        // rsprox 1703:98175: one click hops all three stones, 2029,6430 <-> 2035,6430.
        const area = p.getAttribute(ATTR_SCAR_AREA);
        const sourceX = p.getLocation().getX() - area.getBaseX() + 2000;
        const east = sourceX <= scarTile.x;
        scarLive.hopStones(p, area.tile((east ? 2029 : 2035) - 2000, 30, 0), east ? 2 : -2, 3);
      }
      event.handled = true;
      return true;
    }
    if (inChapter(p, "leviathan") && scarMazeTile && objectId === 49201) {
      scarLive.searchNotebook(p);
      event.handled = true;
      return true;
    }
    if (inChapter(p, "leviathan") && scarMazeTile && objectId === 49418
      && scarMazeTile.x === 2220 && scarMazeTile.y === 6402) {
      if (!p.getAttribute("desert-treasure-ii:scar-growth-complete")) {
        p.sendMessage("The passage remains sealed until the damaged growths restore the neural route.");
        event.handled = true;
        return true;
      }
      const maze = p.getAttribute(ATTR_SCAR_MAZE_ONE);
      const sourceX = p.getLocation().getX() - maze.getBaseX() + 2160;
      if (sourceX >= 2222) {
        p.moveTo(maze.tile(59, 3, 0));
        event.handled = true;
        return true;
      }
      // rsprox 1703:133037-133048: seq 6103, sound 2452 and 15261 as the boat room is entered.
      scarLive.crawl(p, maze.tile(62, 3, 0));
      p.setAttribute(SCAR_BOAT_ROOM, true);
      p.getPacketSender().sendVarbit(15261, 1);
      event.handled = true;
      return true;
    }
    if (inChapter(p, "leviathan") && scarMazeTile?.x === 2237 && scarMazeTile.y === 6443
      && objectId === O.NEURAL_TELEPORTER) {
      scarLive.neuralTeleport(p, p.getAttribute(ATTR_SCAR_MAZE_ONE).tile(22, 25, 0));
      return true;
    }
    if (inChapter(p, "leviathan") && scarMazeTile?.x === 2177 && scarMazeTile.y === 6459
      && objectId === 49408) {
      const maze = p.getAttribute(ATTR_SCAR_MAZE_ONE);
      if (maze instanceof ScarMazeOneArea && !maze.isDestroyed()) {
        maze.leave(p, false);
        const passage = enterScar(p);
        p.moveTo(passage.tile(51, 43, 0));
        setScarVarbit(p, p.getAttribute(SCAR_BOAT_BURNED) ? 20 : 14);
        return true;
      }
    }
    if (inChapter(p, "leviathan") && p.getAttribute(SCAR_BOAT_ROOM) && scarMazeTile) {
      // rsprox 1703:112490-113373: each search is an objectbox of what it holds.
      if (objectId === 49425 && scarMazeTile.x === 2236 && scarMazeTile.y === 6402) {
        scarLive.searchCrate(p, SCAR_TINDERBOX_FOUND);
        event.handled = true;
        return true;
      }
      if (objectId === 49426 && scarMazeTile.x === 2221 && scarMazeTile.y === 6414) {
        scarLive.searchSkeletonKey(p, SCAR_SLIMY_KEY_FOUND);
        event.handled = true;
        return true;
      }
      if (objectId === 49427 && scarMazeTile.x === 2223 && scarMazeTile.y === 6402) {
        scarLive.searchSkeletonPowder(p, SCAR_GUNPOWDER_FOUND);
        event.handled = true;
        return true;
      }
      if (objectId === 49420 && scarMazeTile.x === 2231 && scarMazeTile.y === 6413) {
        if (!scarLive.openChest(p, I.OLD_TABLET, SCAR_BOAT_CHEST_OPEN)) p.sendMessage("The chest is locked. A slimy key may fit it.");
        event.handled = true;
        return true;
      }
    }
    if (inChapter(p, "leviathan") && scarMazeTile && objectId === 49410
      && scarMazeTile.x === 2196 && scarMazeTile.y === 6454) {
      const maze = p.getAttribute(ATTR_SCAR_MAZE_ONE);
      const sourceY = p.getLocation().getY() - maze.getBaseY() + 6400;
      p.moveTo(maze.tile(36, sourceY >= 6456 ? 53 : 56, 0));
      event.handled = true;
      return true;
    }
    if (inChapter(p, "leviathan") && scarMazeTile && p.getAttribute(SCAR_TETHER_DESTROYED)) {
      if (objectId === 49415 && scarMazeTile.x === 2233 && scarMazeTile.y === 6461) {
        // rsprox 1703: the green teleporter lands 2179,6403.
        scarLive.neuralTeleport(p, p.getAttribute(ATTR_SCAR_MAZE_ONE).tile(19, 3, 0));
        return true;
      }
      if (objectId === 49411 && scarMazeTile.x === 2190 && scarMazeTile.y === 6412) {
        const maze = p.getAttribute(ATTR_SCAR_MAZE_ONE);
        const sourceX = p.getLocation().getX() - maze.getBaseX() + 2160;
        if (sourceX >= 2192) {
          p.moveTo(maze.tile(29, 12, 0));
          return true;
        }
        p.setAttribute(SCAR_RIFT_LIVE, true);
        scarCatalystOrder(p);
        p.moveTo(maze.tile(32, 12, 0));
        spawnScarCatalyst(p, maze);
        return true;
      }
      if (objectId === 49414 && scarMazeTile.x === 2181 && scarMazeTile.y === 6424
        && (Number(p.getAttribute(SCAR_CATALYST_PROGRESS)) || 0) >= SCAR_CATALYST_NERVES) {
        scarLive.neuralTeleport(p, p.getAttribute(ATTR_SCAR_MAZE_ONE).tile(76, 44, 0));
        return true;
      }
      if (objectId === 49412 && scarMazeTile.x === 2225 && scarMazeTile.y === 6421
        && (Number(p.getAttribute(SCAR_CATALYST_PROGRESS)) || 0) >= SCAR_CATALYST_NERVES) {
        const maze = p.getAttribute(ATTR_SCAR_MAZE_ONE);
        const sourceY = p.getLocation().getY() - maze.getBaseY() + 6400;
        if (sourceY >= 6423) {
          // rsprox 1703:131693: out of the growth room onto 2225,6420, the pocket whose exit is 2227,6419.
          scarLive.crawl(p, maze.tile(65, 20, 0));
          return true;
        }
        p.setAttribute(SCAR_GROWTH_LIVE, true);
        scarLive.crawl(p, maze.tile(66, 23, 0));
        spawnScarLightLeeches(p, maze);
        // Live sends the rift order (15203-15208) as the room is entered.
        SCAR_GROWTH_ORDER_VARBITS.forEach((id, index) => p.getPacketSender().sendVarbit(id, scarGrowthOrder(p)[index]));
        return true;
      }
      const nerve = SCAR_NERVE_LOCATIONS.find(({ object, tiles }) => object === visibleId
        && tiles.some(([x, y]) => x === scarMazeTile.x && y === scarMazeTile.y));
      if (nerve && p.getAttribute(SCAR_RIFT_LIVE)) {
        const tileKey = `${visibleId}:${scarMazeTile.x}:${scarMazeTile.y}`;
        event.handled = true;
        return collectScarNerve(p, nerve.item, SCAR_NERVES_BROKEN, tileKey);
      }
    }
    if (inChapter(p, "leviathan") && scarMazeTile?.x === 2210 && scarMazeTile.y === 6433 && objectId === O.ABYSSAL_TETHER) {
      if (p.getAttribute(SCAR_TETHER_DESTROYED)) return true;
      // Live has no gate: the electrified floor is the puzzle, and only its route reaches the tether.
      scarLive.severTether(p, p.getAttribute(ATTR_SCAR_MAZE_ONE), () => {
        p.setAttribute(SCAR_TETHER_DESTROYED, true);
        p.setAttribute(SCAR_PATH_COMPLETE, true);
        p.getPacketSender().sendVarbit(15258, 1);
      });
      return true;
    }
    if (inChapter(p, "leviathan") && scarMazeTile?.x === 2190 && scarMazeTile.y === 6412
      && !p.getAttribute(SCAR_TETHER_DESTROYED)) {
      return p.sendMessage("The abyssal tether still powers the barrier to this chamber.");
    }
    if (inChapter(p, "leviathan") && scarTile?.x === 2043 && scarTile.y === 6441
      && (definition?.id ?? objectId) === SCAR_PASSAGE_OPEN) {
      if (!p.getAttribute(SCAR_PERSTEN_TALKED)) return p.sendMessage("Speak to Wizard Persten before entering the Scar passage.");
      enterScarMazeOne(p);
      return true;
    }
    if (inChapter(p, "leviathan") && scarTile?.x === 2047 && scarTile.y === 6427
      && (definition?.id ?? objectId) === O.PASSAGE_15) {
      if (!p.getAttribute(SCAR_PERSTEN_ROOM1_TALKED)) {
        p.sendMessage("Speak to Persten about the first passage before entering the middle passage.");
        return true;
      }
      enterScarMazeTwo(p);
      return true;
    }
    if (inChapter(p, "leviathan") && scarTile?.x === 2051 && scarTile.y === 6434
      && (definition?.id ?? objectId) === O.PASSAGE_16) {
      if (!p.getAttribute(SCAR_PERSTEN_ROOM2_TALKED)) return p.sendMessage("Speak to Persten about the second passage before entering the middle passage.");
      // Two burnt ships have filled the third passage with smoke: live's warning, then its choice
      // (rsprox 1703:134621-134687).
      scarLive.smokeWarning(p, () => enterScarMazeThree(p));
      return true;
    }
    if (inChapter(p, "leviathan") && objectId === O.ROWBOAT_19 && scarTile?.x === 2065 && scarTile.y === 6435) {
      if (p.getAttribute(SCAR_BOAT3_BURNED) && p.getAttribute("desert-treasure-ii:scar-persten-room3-talked")) {
        p.setAttribute(SCAR_LEVIATHAN_READY, true);
        if (chapterBossStarted(p, "leviathan")) {
          // Rowing back after an escape: the reveal has played, so a fade straight to the lair (inferred).
          const black = scarLive.fade(p, true), stillComing = onTheWay(p);
          scarLive.later(p, 2, () => {
            // It goes without a player who has left, or whose teleport has begun; the screen opens either way.
            if (stillComing() && !taken(p)) enterLeviathanArea(p);
            liftFade(p, black);
          });
          return true;
        }
        // rsprox 1703:152877-153400: the reveal scene, then the lair at 2067,6370 with the boss lying there.
        scarLive.leviathanReveal(p, () => enterLeviathanArea(p, { boss: false }),
          (screen) => showChapterTitle(p, "The Leviathan", { screen }), (area) => spawnRestingLeviathan(p, area));
        return true;
      }
      if (!p.getAttribute(SCAR_DEMONS_DEFEATED)) return p.sendMessage("The creatures fighting near the entrance still need to be dealt with.");
      p.setAttribute(SCAR_BOAT_TRIED, true);
      // rsprox 1703:98876-99962: the boarding plays as a scene; dt2_scar 8 -> 10 comes as it ends (4b6oDl).
      const area = p.getAttribute(ATTR_SCAR_AREA);
      scarLive.boardingScene(p, area, () =>
        talk(p, N.WIZARD_PERSTEN_6, "praefectus-classis-perseriya-attempting-to-board-the-rowboat-in-the-scar"));
      return true;
    }
    if (s === 0 && [O.VAULT_DOOR_2, O.VAULT_DOOR_3].includes(objectId)) {
      // This is the cache entrance north-east of Nardah (loc 46743, 3511,2970).
      if (Math.abs(location.x - 3511) > 4 || Math.abs(location.y - 2970) > 4) return false;
      if (p.getSpellbook() !== MagicSpellbook.ANCIENT) {
        // Wiki transcript (Desert Treasure II, Starting off).
        statement(p, "You can feel the distinct energy of Ancient Magicks emanating from the door. You reach out and touch it, but nothing happens.");
        return true;
      }
      const skills = p.getSkillManager();
      const requirements = [["Firemaking", Skill.FIREMAKING, 75], ["Magic", Skill.MAGIC, 75], ["Thieving", Skill.THIEVING, 70], ["Herblore", Skill.HERBLORE, 62], ["Runecraft", Skill.RUNECRAFTING, 60], ["Construction", Skill.CONSTRUCTION, 60]];
      const missing = requirements.find(([, skill, level]) => skills.getMaxLevel(skill) < level);
      if (missing) return p.sendMessage(`You need ${missing[2]} ${missing[0]} to investigate the vault.`);
      const missingQuest = PREREQUISITES.find((key) => {
        const request = { player: p, key, complete: false };
        api.emitCustomEvent("quest:is-complete", request);
        return !request.complete;
      });
      if (missingQuest) return p.sendMessage(`You must complete ${missingQuest.replaceAll("_", " ")} first.`);
      // rsprox 1703: the start prompt, then the door's message box before the vault fades in.
      api.sendMultiChatboxPrompt(p, `Start the ${PAGE} quest?`, "Yes.", () => startAtVaultDoor(p), "No.", () => {});
      return true;
    }
    // After the quest the door leads to the opened vault, its statues holding the medallions and its
    // steps down to the Mysterious Bandit (rsprox 1827, 3168).
    if (s >= S.COMPLETE && [O.VAULT_DOOR_2, O.VAULT_DOOR_3].includes(objectId)
      && !vaultTile && Math.abs(location.x - 3511) <= 4 && Math.abs(location.y - 2970) <= 4) {
      return finale.enterOpenedVault(p, event);
    }
    if (s >= S.STARTED && s < S.COMPLETE && [O.VAULT_DOOR_2, O.VAULT_DOOR_3].includes(objectId)
      && !vaultTile && Math.abs(location.x - 3511) <= 4 && Math.abs(location.y - 2970) <= 4) {
      // The door's box was left before the walk-in (a teleport): the door plays the missed scene,
      // which ends the flag with dt2 4.
      if (s === S.STARTED && p.getAttribute(opening.VAULT_SCENE) === true && !p.getAttribute(ATTR_SMITH_INTRO)
        && !inVaultCopy(p)) {
        opening.playVaultScene(p);
        return true;
      }
      // Each medallion before the last meets the Mysterious Figure on its way back (Wiki:
      // "Acquiring the second and third medallions may result in her ambushing you").
      // The first return is the transcript's interrupted scene; the transcript's final action
      // is where the vault scene resumes.
      // The last medallion back from the Figure: Smith's betrayal plays as the vault opens, and its
      // smoke bomb (lnBBaf) takes the medallion (rsprox 1703).
      if (inLastMedallionTrial(p) && p.getAttribute(FINAL_FIGURE_DEFEATED) && has(p, lastMedallion(p))) {
        return finale.startBetrayal(p); // dt2_asgarnia_smith_cutscene
      }
      const meetings = pursuerMeetings(p);
      // The third meeting is the house ambush (ambushInHouse); the vault door has the first two.
      if (s === S.CHAPTERS && !lastChapter(p) && meetings < Math.min(2, placedCount(p) + 1) && carriesUnplacedMedallion(p)) {
        if (meetings === 0) {
          // The meeting counts as it ends (Stranglewood.DesertTreasureII.js); one left unfinished plays again.
          stranglewood.startPursuerMeeting(p, { talk, setCutscene: setCutsceneInterface });
          // rsprox 1703 [4269]: her shot over the vault door (3490,2968 at 1120, looking at
          // 3513,2974 at 20), a tick after the cutscene starts; held until she leaves.
          nextTicks(p, 3, () => {
            if (!p.getAttribute("desert-treasure-ii:first-medallion-meeting-pending")) return;
            ruinsCamShot(p, [3490, 2968, 1120], [3513, 2974, 20]);
          });
          return true;
        }
        p.setAttribute(PURSUER_EVENTS, meetings + 1);
        ambushAtVaultDoor(p);
        syncNativeProgress(p);
        return true;
      }
      removeVaultPursuer(p);
      enterVault(p);
      return true;
    }
    if (s >= S.STARTED && s < S.VAULT && vaultTile
      && ((STATUES.has(objectId) && [[3941, 9635], [3931, 9635], [3931, 9625], [3941, 9625]].some(([x, y]) => vaultTile.x === x && vaultTile.y === y))
        || (objectId === O.PLAQUE_35 && vaultTile.x === 3944 && vaultTile.y === 9631))) {
      const bits = Number(p.getAttribute("desert-treasure-ii:statues")) || 0;
      const index = STATUES.get(objectId);
      p.setAttribute("desert-treasure-ii:statues", index === undefined ? bits | 16 : bits | (1 << index));
      syncNativeProgress(p);
      if (index === undefined) openVaultPlaque(p);
      else statement(p, `The statue looks like it's meant to be holding something. A plaque on it reads: '${STATUE_TITLES[index]}'`);
      return true;
    }
    // Once its medallion is back, and for all four after the quest (rsprox 1827, 3168 at the
    // vault's statues 49499 and 49501): "The statue is holding a medallion."
    if (STATUES.has(objectId)) {
      const index = STATUES.get(objectId);
      const holding = s >= S.COMPLETE || (placedMask(p) & (1 << index)) !== 0;
      statement(p, holding
        ? `The statue is holding a medallion. A plaque on it reads: '${STATUE_TITLES[index]}'`
        : `The statue looks like it's meant to be holding something. A plaque on it reads: '${STATUE_TITLES[index]}'`);
      return true;
    }
    // The plaque stays readable, after the quest too (rsprox 3168, ticks 10977-10982).
    if (objectId === O.PLAQUE_35 && s >= S.STARTED) return openVaultPlaque(p), true;
    if (vaultTile && ([O.VAULT_DOOR, O.VAULT_DOOR_2, O.VAULT_DOOR_3].includes(objectId)
      || (objectId === O.STEPS_23 && vaultTile.x === 3925 && vaultTile.y === 9630))) {
      opening.leaveVault(p, () => leaveVault(p));
      return true;
    }
    if (objectId === O.ROPE_52 && location.x === 3404 && location.y === 9803 && location.z === 0 && option === "climb-up") {
      // Live: reach-for-ladder, then up beside the winch on the third tick (rsprox 3229).
      p.performAnimation(new api.core.Animation(CLIMB_ROPE_ANIM));
      const stillComing = onTheWay(p);
      nextTicks(p, 2, () => stillComing() && p.moveTo(new api.core.Location(3383, 3418, 0)));
      return true;
    }
    if (objectId === O.WINCH_14 && location.x === 3384 && location.y === 3418 && location.z === 0 && option === "operate") {
      if (s < S.DIG) return p.sendMessage("You haven't been given permission to use that."), true;
      opening.useWinch(p);
      return true;
    }
    if (objectId === O.CRATE_301 && location.x === 3414 && location.y === 9819 && location.z === 0 && option === "search") {
      if (s < S.DIG) return false;
      // The bronze pickaxe only while the rocks still need one and the player has none to use.
      opening.searchCrate(p, s <= S.ROCKS && !findBestPickaxe(p));
      return true;
    }
    if (s === S.ROCKS && (visibleId === O.ROCKS_141 || objectId === DIGSITE_CREVICE_LOC)
      && location.x === 3411 && location.y === 9811 && location.z === 0 && option === "mine") {
      const pickaxe = findBestPickaxe(p);
      if (!pickaxe) {
        p.sendMessage("You need a pickaxe you can use to clear the rocks.");
        return true;
      }
      // rsprox 1703: the swing message and pickaxe animation, then four ticks later the rocks go
      // (dt2 18 -> 20), sound 3600 and the player's "That's the rocks cleared."
      p.performAnimation?.(pickaxe.animation);
      p.sendMessage("You swing your pickaxe at the rocks...");
      const there = staying(p);
      nextTicks(p, ROCKS_MINE_TICKS, () => {
        if (stage(p) !== S.ROCKS || !there()) return;
        p.performAnimation?.(new api.core.Animation(-1));
        p.sendMessage("...and successfully mine them away.");
        p.getPacketSender().sendSound(ROCKS_CLEARED_SOUND, 0, 0);
        setStage(p, S.GUARDIAN);
        // rsprox 1703 [1025-1029]: the clearing-the-rocks transcript, 20 -> 22 after its third line.
        talk(p, N.DR_BANIKAN, "familiar-faces-clearing-the-rocks");
      });
      return true;
    }
    if (inChapter(p, "vardorvis") && objectId === KASONDE_DESK_LOC
      && Math.abs(location.x - 1781) <= 2 && Math.abs(location.y - 3619) <= 2
      && (Number(p.getAttribute(VARDORVIS_PROGRESS)) || 0) >= 2) {
      const progress = Number(p.getAttribute(VARDORVIS_PROGRESS));
      if (progress >= 5) return true;
      const missing = [KASONDE_NOTE, KASONDE_POTION].filter(id => !has(p, id));
      if (p.getInventory().getFreeSlots() < missing.length) {
        p.sendMessage("You need enough inventory space for the note and potion.");
        return true;
      }
      for (const id of missing) p.getInventory().adds(id, 1);
      if (progress === 2) p.setAttribute(VARDORVIS_PROGRESS, 3);
      // rsprox 1703: sound 2582 and objectbox_double with the note and the potion.
      p.getPacketSender().sendSound(CELL_CRATE_SOUND, 0, 0);
      doubleItemStatement(p, KASONDE_NOTE, KASONDE_POTION, "You find a note and a potion in the desk.");
      return true;
    }
    if ((inChapter(p, "vardorvis") || stranglewoodDone(p)) && objectId === STRANGLEWOOD_BOAT_IN_LOC
      && Math.abs(location.x - 1227) <= 2 && Math.abs(location.y - 3469) <= 2) {
      const progress = stranglewoodDone(p) ? 6 : Number(p.getAttribute(VARDORVIS_PROGRESS)) || 0;
      if (progress < 4) {
        talk(p, N.GOLEM_3, "carnifex-maximus-vardorvis-boarding-the-rowboat-before-reading-the-note");
        return true;
      }
      if (progress < 5) {
        talk(p, N.GOLEM_3, "carnifex-maximus-vardorvis-boarding-the-rowboat-before-drinking-the-potion");
        return true;
      }
      // rsprox 1703 [1922-1938]: the first trip is under "The Stranglewood" and lands at 1194,3452
      // with 10 -> 12; later trips are a silent fade ([3886-3893]).
      const first = progress < 6;
      const land = () => {
        if (first && Number(p.getAttribute(VARDORVIS_PROGRESS)) < 6) p.setAttribute(VARDORVIS_PROGRESS, 6);
        // rsprox 1703 [1938]: Kasonde's note leaves the inventory as the first trip lands.
        const notes = first ? p.getInventory().getAmount(KASONDE_NOTE) || 0 : 0;
        if (notes > 0) p.getInventory().deleteNumber(KASONDE_NOTE, notes);
        p.moveTo(new api.core.Location(1194, 3452, 0));
        syncNativeProgress(p);
        if (inChapter(p, "vardorvis") && p.getAttribute(STRANGLEWOOD_CITY_ENTERED)) spawnSurfaceKasonde(p);
      };
      if (first) talk(p, N.GOLEM_3, "carnifex-maximus-vardorvis-travelling-to-the-stranglewood-for-the-first-time");
      startRide(p, { title: first ? "The Stranglewood" : null, land });
      return true;
    }
    if (inChapter(p, "vardorvis") && [O.ENTRY_20, O.ENTRY_21].includes(objectId)
      && Math.abs(location.x - 1191) <= 2 && Math.abs(location.y - 3411) <= 2) {
      if ((Number(p.getAttribute(VARDORVIS_PROGRESS)) || 0) < 7) return false;
      enterHideout(p);
      return true;
    }
    const hideoutTile = hideoutSourceTile(p, location);
    if (hideoutTile && [O.LADDER_439, O.LADDER_440].includes(objectId)
      && hideoutTile.x === 1187 && hideoutTile.y === 9764) {
      leaveHideout(p);
      return true;
    }
    if (inChapter(p, "vardorvis") && objectId === O.ENTRY_21
      && Math.abs(location.x - 1174) <= 2 && Math.abs(location.y - 3428) <= 2) {
      const progress = Number(p.getAttribute(VARDORVIS_PROGRESS)) || 0;
      if ((progress >= 13 && progress <= 16) || (progress === 18 && (has(p, I.TEMPLE_KEY_3) || stranglewood.keyGiven(p)))
        || progress >= 19) {
        enterStranglewoodTemple(p);
        return true;
      }
      if (progress < 12 || !has(p, I.KORBAL_HERB) || !has(p, I.ARGIAN_BERRIES)) return false;
      p.getMovementQueue?.().reset?.();
      const stillComing = onTheWay(p);
      const screen = ghorrock.blackout(p);
      // Teleported out or dead meanwhile: the Entry takes them again, and the screen opens.
      nextTicks(p, 3, () => (stillComing() ? enterStranglewoodTemple(p, screen) : screen.lift(false)));
      return true;
    }
    const templeTile = templeSourceTile(p, location);
    if (templeTile && ([O.ENTRY_20, O.ENTRY_21, O.ENTRY_22, O.ENTRY_23].includes(objectId)
      || (objectId === O.STAIRS_254 && option === "climb-up"))) {
      leaveStranglewoodTemple(p);
      p.moveTo(new api.core.Location(1174, 3427, 0)); // rsprox 1703 [4164]
      return true;
    }
    // The ritual site (rsprox 1703 [3507]): the boss plugin's site and fight. Before the serum, and with
    // the key in hand, the rocks do nothing for the quest.
    if (inChapter(p, "vardorvis") && objectId === VARDORVIS_ENTRY
      && Math.abs(location.x - 1118) <= 2 && Math.abs(location.y - 3428) <= 2) {
      return enterVardorvisArena(p);
    }
    if (inChapter(p, "vardorvis") && objectId === KASONDE_MEDALLION_CHEST
      && Math.abs(location.x - 1196) <= 2 && Math.abs(location.y - 3411) <= 2
      && (Number(p.getAttribute(VARDORVIS_PROGRESS)) || 0) >= 21) {
      if (!has(p, I.VARDORVIS_MEDALLION)) {
        if (!medallionClaimable(p, "vardorvis")) return false;
        if (p.getInventory().getFreeSlots() < 1) return p.sendMessage("You don't have enough inventory space.");
        p.getInventory().adds(I.VARDORVIS_MEDALLION, 1);
      }
      p.setAttribute(VARDORVIS_PROGRESS, 22);
      markMedallionFound(p, "vardorvis");
      // rsprox 1703 [4203]: sound 2582 and objectbox (193), 48 -> 50.
      p.getPacketSender().sendSound(CELL_CRATE_SOUND, 0, 0);
      itemStatement(p, I.VARDORVIS_MEDALLION, "You find a medallion inside the chest.");
      return true;
    }
    if (inChapter(p, "vardorvis") && (Number(p.getAttribute(VARDORVIS_PROGRESS)) || 0) >= 11
      && (objectId === KORBAL_HERBS_LOC || visibleId === O.KORBAL_HERBS)) {
      if (!p.getAttribute(STRANGLEWOOD_HERB_TAKEN)) stranglewood.ambush(p, "herb", location);
      if (p.getInventory().getFreeSlots() < 1) {
        p.sendMessage("You need inventory space for a Korbal herb.");
        return true;
      }
      // rsprox 1703 [2686]: a second herb while one is held; the spare goes with the serum ([3089]).
      pickStranglewoodIngredient(p, STRANGLEWOOD_HERB_TAKEN, I.KORBAL_HERB, "You pick a herb.", true);
      return true;
    }
    if (inChapter(p, "vardorvis") && (Number(p.getAttribute(VARDORVIS_PROGRESS)) || 0) >= 11
      && (objectId === ARGIAN_BUSH_LOC || visibleId === O.ARGIAN_BUSH)) {
      if (!p.getAttribute(STRANGLEWOOD_BERRIES_TAKEN)) stranglewood.ambush(p, "berries", location);
      if (!has(p, I.ARGIAN_BERRIES) && p.getInventory().getFreeSlots() < 1) {
        p.sendMessage("You need inventory space for Argian berries.");
        return true;
      }
      pickStranglewoodIngredient(p, STRANGLEWOOD_BERRIES_TAKEN, I.ARGIAN_BERRIES, "You pick some berries from the bush.",
        !has(p, I.ARGIAN_BERRIES));
      return true;
    }
    if ((inChapter(p, "vardorvis") || stranglewoodDone(p)) && objectId === STRANGLEWOOD_BOAT_OUT_LOC
      && Math.abs(location.x - 1193) <= 2 && Math.abs(location.y - 3453) <= 2) {
      // The way in's silent fade (rsprox 1703 [3886-3891]), to the shore tile it was boarded from: 1227,3470 is the boat.
      ghorrock.fadeMove(p, 2, () => p.moveTo(new api.core.Location(1229, 3470, 0)));
      return true;
    }
    // rsprox 3229 [1796-1801]: a finished quest still goes down; the Wiki has the golem searched after it.
    if (s >= S.GUARDIAN && (visibleId === O.CREVICE_45 || objectId === DIGSITE_CREVICE_LOC)) {
      if (location.x !== 3411 || location.y !== 9811) return false;
      opening.enterCrevice(p, () => enterWarRoom(p));
      return true;
    }
    if (s >= S.MACHINE && objectId === O.RUBBLE_74
      && roomTile?.x === 2783 && roomTile?.y === 6425) {
      leaveWarRoom(p);
      return true;
    }
    if (s >= S.MACHINE && objectId === O.CRATE_302
      && roomTile?.x === 2780 && roomTile?.y === 6440) {
      const inventory = p.getInventory();
      // rsprox 3229 [1931]: the objectbox once the cells are no longer needed.
      if (p.getAttribute(CELLS_INSERTED) || s >= S.CHAPTERS) {
        itemStatement(p, UNCHARGED_CELL, "The crate is filled with uncharged cells, but you have no further need for them.");
        return true;
      }
      // Wiki transcript "taking uncharged cells".
      if (inventory.getAmount(I.UNCHARGED_CELL_2) + inventory.getAmount(I.CHARGED_CELL) > 0) {
        itemStatement(p, UNCHARGED_CELL, "The crate is filled with uncharged cells, but you already have plenty.");
        return true;
      }
      if (inventory.getFreeSlots() < 1) return p.sendMessage("You need a free inventory slot for the cells.");
      inventory.adds(I.UNCHARGED_CELL_2, 8);
      p.getPacketSender().sendSound(CELL_CRATE_SOUND, 0, 0);
      itemStatement(p, UNCHARGED_CELL, "The crate is filled with uncharged cells. You take some.");
      return true;
    }
    if (s >= S.MACHINE && [O.ALTAR_93, O.ALTAR_94, WAR_ROOM_ALTAR_LOC].includes(objectId)
      && roomTile?.x === 2772 && roomTile?.y === 6441) {
      // The altar turns from Inspect (48929) to Imbue (48930) once the totems are empowered;
      // after the golem room's part it is spent (rsprox 3229 [2160]).
      if (option === "imbue" || s >= S.CHAPTERS) { imbueCells(p); return true; }
      p.setAttribute(ALTAR_INSPECTED, true);
      talk(p, N.DR_BANIKAN, "familiar-faces-inspecting-the-altar");
      return true;
    }
    if (s >= S.MACHINE && [O.GOLEM, O.GOLEM_2, WAR_ROOM_GOLEM_LOC].includes(objectId)
      && roomTile?.x === 2782 && roomTile?.y === 6443) {
      // rsprox 3229 [2211-2215]: after the quest, straight to the search prompt.
      if (s >= S.CHAPTERS) {
        golemLines(p, ["Please specify a search term."], () => promptGolemSearch(p));
        return true;
      }
      if (p.getAttribute(GOLEM_SOLVED)) {
        if (p.getAttribute(BANIKAN_LEFT) && Number(p.getAttribute(SEARCHED_NAMES)) === 15) {
          talk(p, N.GOLEM_3, "familiar-faces-operating-the-golem-to-find-out-what-dr-banikan-searched");
        } else golemLines(p, ["Please specify a search term."], () => promptGolemSearch(p));
        return true;
      }
      if (!p.getAttribute(GOLEM_INSPECTED)) {
        // GOLEM_INSPECTED (dt2 30) comes with the transcript's sixth line: Opening.dialogueLine.
        talk(p, N.DR_BANIKAN_2, "familiar-faces-inspecting-the-golem-machine");
        return true;
      }
      if (p.getAttribute(CELLS_INSERTED)) { openGolemPuzzle(p); return true; }
      if (p.getAttribute(TOTEMS_CHARGED) && p.getInventory().getAmount(CHARGED_CELL) >= 8) { insertCells(p); return true; }
      // rsprox 1703 [1241] / Wiki "inspecting the golem machine again".
      talk(p, N.GOLEM_3, "familiar-faces-inspecting-the-golem-machine-inspecting-the-golem-machine-again");
      return true;
    }
    return false;
  }
  /**
   * Repair (op1) on a damaged growth, a broken nerve ending or a vein uses the item it needs, as
   * live does (1703 [5556], [6856], [7468], [5690]); using the item on it does the same.
   */
  const SCAR_REPAIR_LOCS = new Set([49436, 49445, 49446, 49447, 49448, 49536, 49537]);
  function repairScarLoc(event) {
    const { player: p, objectId } = event;
    if (!inChapter(p, "leviathan")) return false;
    let candidates;
    if (objectId === 49436) candidates = [I.ILLUMINATING_LURE];
    else if (objectId === 49537) candidates = [I.CRIMSON_FIBRE, I.RADIANT_FIBRE];
    else if (objectId === 49536) candidates = [I.RADIANT_FIBRE, I.CRIMSON_FIBRE];
    else {
      const own = SCAR_NERVE_REPAIRS_TWO.find((nerve) => nerve.object === objectId)?.item;
      candidates = [own, ...SCAR_NERVE_REPAIRS_TWO.map((nerve) => nerve.item)].filter(Boolean);
    }
    const itemId = candidates.find((id) => has(p, id)) ?? candidates[0];
    const use = { ...event, itemId };
    const done = handleItemOnObject(use);
    if (use.handled) event.handled = true;
    return Boolean(done || use.handled);
  }

  function handleItemOnObject(event) {
    const { player: p, itemId, objectId, location } = event;
    if (lassarCity.handleItemOnObject(event)) return true;
    const vaultTile = vaultSourceTile(p, location);
    if (vaultTile && STATUES.has(objectId) && stage(p) === S.CHAPTERS && STATUE_ITEMS.includes(itemId)
      && itemId !== STATUE_ITEMS[STATUES.get(objectId)]) {
      // Wiki transcript, rev 15410007: "Placing it on the wrong statue".
      event.handled = true;
      statement(p, "That's the wrong medallion for this statue.");
      return true;
    }
    if (vaultTile && STATUES.has(objectId)) {
      const index = STATUES.get(objectId);
      const locations = [[3941, 9635], [3931, 9635], [3931, 9625], [3941, 9625]];
      const medal = STATUE_ITEMS[index];
      const key = chapterOfStatue(index);
      // The last medallion is never placed: Asgarnia Smith takes it (lnBBaf, rsprox 1703).
      if (vaultTile.x === locations[index][0] && vaultTile.y === locations[index][1]
        && inChapter(p, key) && lastChapter(p) !== key && itemId === medal && has(p, medal)) {
        event.handled = true;
        p.getInventory().deleteNumber(medal, 1);
        p.setAttribute(STATUES_PLACED, placedMask(p) | (1 << index));
        recordMedallionPlaced(p, key);
        // rsprox 1703: the chapter's done value, dt2 +2 and the medallion slot on the same tick,
        // with sound 7485 and an objectbox of the medallion.
        p.getPacketSender().sendSound(MEDALLION_PLACED_SOUND, 0, 0);
        itemStatement(p, medal, "You give the medallion to the statue.");
        syncNativeProgress(p);
        return true;
      }
    }
    const mazeTile = scarMazeSourceTile(p, location);
    const mazeTwoTile = scarMazeTwoSourceTile(p, location);
    const mazeThreeTile = scarMazeThreeSourceTile(p, location);
    if (inChapter(p, "leviathan") && mazeThreeTile && p.getAttribute(SCAR_MAZE_THREE_ACTIVE)) {
      if (objectId === 49436 && itemId === I.ILLUMINATING_LURE) {
        const index = SCAR_LEECH_GROWTHS.findIndex(([x, y]) => x === mazeThreeTile.x && y === mazeThreeTile.y);
        if (index < 0 || !has(p, I.ILLUMINATING_LURE)) return false;
        const fixed = p.getAttribute(SCAR_LEECH_GROWTHS_REPAIRED) ?? [];
        event.handled = true;
        if (fixed.includes(index)) return p.sendMessage("That damaged growth already glows.");
        p.getInventory().deleteNumber(I.ILLUMINATING_LURE, 1);
        fixed.push(index);
        p.setAttribute(SCAR_LEECH_GROWTHS_REPAIRED, fixed);
        p.getPacketSender().sendVarbit(15210, fixed.length);
        scarLive.animate(p, 9401);
        scarLive.sound(p, 3029);
        scarLive.spam(p, "The lure crumbles to dust as it illuminates the growth.");
        if (fixed.length === SCAR_LEECH_GROWTHS.length) {
          spawnScarMazeThreeBloodCells(p, p.getAttribute(ATTR_SCAR_MAZE_THREE));
          p.sendMessage("<col=06600c>You fully light up the room.");
        }
        return true;
      }
      const vein = [...SCAR_BLOOD_RED_VEINS.map((tile) => ({ color: "crimson", item: I.CRIMSON_FIBRE, tile })),
        ...SCAR_BLOOD_WHITE_VEINS.map((tile) => ({ color: "radiant", item: I.RADIANT_FIBRE, tile }))]
        .find(({ tile }) => tile[0] === mazeThreeTile.x && tile[1] === mazeThreeTile.y);
      if (vein) {
        event.handled = true;
        if ((p.getAttribute(SCAR_LEECH_GROWTHS_REPAIRED) ?? []).length !== 4) return p.sendMessage("Light all four damaged growths first.");
        if (itemId !== vein.item || !has(p, vein.item)) return p.sendMessage(`That vein needs ${vein.color} fibre.`);
        const key = vein.color === "crimson" ? SCAR_BLOOD_RED_REPAIRED : SCAR_BLOOD_WHITE_REPAIRED;
        const repaired = p.getAttribute(key) ?? [];
        const id = vein.color === "crimson" ? 49537 : 49536;
        if (repaired.includes(vein.tile.join(","))) return p.sendMessage("That vein has already been repaired.");
        p.getInventory().deleteNumber(vein.item, 1);
        repaired.push(vein.tile.join(","));
        p.setAttribute(key, repaired);
        p.getPacketSender().sendVarbit(vein.color === "crimson" ? 15219 : 15218, repaired.length);
        scarLive.spam(p, `<col=06600c>You repair the ${vein.color} vein with the ${vein.color} fibre.`);
        if ((p.getAttribute(SCAR_BLOOD_RED_REPAIRED) ?? []).length === 3
          && (p.getAttribute(SCAR_BLOOD_WHITE_REPAIRED) ?? []).length === 3) {
          p.setAttribute(SCAR_LEECH_COMPLETE, true);
          p.getPacketSender().sendVarbit(15259, 1);
          revealScarBoatPassageThree(p);
          scarLive.disturb(p, "full"); // rsprox 1703:111327
        }
        return true;
      }
    }
    if (inChapter(p, "leviathan") && mazeTwoTile && p.getAttribute(SCAR_NERVE_ROOM_TWO_ACTIVE)) {
      const nerve = SCAR_NERVE_REPAIRS_TWO.find(({ object, tile }) =>
        object === objectId && tile[0] === mazeTwoTile.x && tile[1] === mazeTwoTile.y);
      if (nerve) {
        event.handled = true;
        if (itemId !== nerve.item || !has(p, nerve.item)) {
          p.sendMessage("That combined nerve does not match this broken ending.");
          return true;
        }
        const fixed = p.getAttribute(SCAR_NERVE_ROOM_TWO_REPAIRED) ?? [];
        if (fixed.includes(nerve.object)) {
          p.sendMessage("That nerve ending has already been repaired.");
          return true;
        }
        p.getInventory().deleteNumber(nerve.item, 1);
        fixed.push(nerve.object);
        p.setAttribute(SCAR_NERVE_ROOM_TWO_REPAIRED, fixed);
        p.getPacketSender().sendVarbit(15221, fixed.length);
        scarLive.spam(p, `<col=06600c>You correctly restore the nerve ending with the ${SCAR_NERVE_NAMES.get(nerve.item) ?? "combined"} nerve.`);
        if (fixed.length === SCAR_NERVE_REPAIRS_TWO.length) {
          p.setAttribute(SCAR_NERVE_ROOM_TWO_COMPLETE, true);
          p.setAttribute(SCAR_NERVE_ROOM_TWO_ACTIVE, false);
          p.getPacketSender().sendVarbit(15259, 1);
          scarLive.disturb(p, "further");
        }
        return true;
      }
    }
    if (inChapter(p, "leviathan") && p.getAttribute(SCAR_GROWTH_LIVE)
      && objectId === 49436 && itemId === I.ILLUMINATING_LURE && mazeTile) {
      const growthIndex = SCAR_GROWTHS.findIndex(([x, y]) => x === mazeTile.x && y === mazeTile.y);
      if (growthIndex < 0 || !has(p, I.ILLUMINATING_LURE)) return false;
      event.handled = true;
      const fixed = p.getAttribute("desert-treasure-ii:scar-growth-repaired") ?? [];
      if (fixed.includes(growthIndex)) return p.sendMessage("That damaged growth already glows.");
      p.getInventory().deleteNumber(I.ILLUMINATING_LURE, 1);
      const next = [...fixed, growthIndex];
      p.setAttribute("desert-treasure-ii:scar-growth-repaired", next);
      p.setAttribute(SCAR_GROWTH_LURES, next.length);
      p.getPacketSender().sendVarbit(SCAR_GROWTH_LIT_VARBIT, next.length);
      // 1703 [5556]: anim 9401, sound 3029 and a filterable line, as in the leech room.
      scarLive.animate(p, 9401);
      scarLive.sound(p, 3029);
      scarLive.spam(p, "The lure crumbles to dust as it illuminates the growth.");
      if (next.length === SCAR_GROWTHS.length) finishScarGrowthRepair(p);
      return true;
    }
    // The tinderbox on a wreck does what its Burn option does.
    if (objectId === O.SHIPWRECK && itemId === I.TINDERBOX && burnScarShipwreck(p, mazeTile, mazeTwoTile, mazeThreeTile)) {
      event.handled = true;
      return true;
    }
    if (stage(p) < S.MACHINE || stage(p) >= S.CHAPTERS) return;
    const roomTile = warRoomSourceTile(p, location);
    if ([O.GOLEM, O.GOLEM_2, WAR_ROOM_GOLEM_LOC].includes(objectId) && roomTile?.x === 2782 && roomTile?.y === 6443 && itemId === I.UNCHARGED_CELL_2) {
      event.handled = true;
      talk(p, N.GOLEM_3, "familiar-faces-inspecting-the-golem-machine-using-uncharged-cells-on-the-golem-machine");
      return true;
    }
    if ([O.ALTAR_93, O.ALTAR_94, WAR_ROOM_ALTAR_LOC].includes(objectId) && roomTile?.x === 2772 && roomTile?.y === 6441 && itemId === I.UNCHARGED_CELL_2) {
      event.handled = true;
      if (!has(p, I.UNCHARGED_CELL_2)) return;
      if (!p.getAttribute(TOTEMS_CHARGED)) return p.sendMessage("Activate all four elemental totems before charging the cells.");
      imbueCells(p);
      return;
    }
    if ([O.GOLEM, O.GOLEM_2, WAR_ROOM_GOLEM_LOC].includes(objectId) && roomTile?.x === 2782 && roomTile?.y === 6443 && itemId === I.CHARGED_CELL) {
      event.handled = true;
      if (p.getAttribute(CELLS_INSERTED)) return openGolemPuzzle(p);
      if (!p.getAttribute(TOTEMS_CHARGED) || p.getInventory().getAmount(I.CHARGED_CELL) < 8) {
        // The golem's own "Requires eight cells..." (Wiki "inspecting the golem machine again").
        talk(p, N.GOLEM_3, "familiar-faces-inspecting-the-golem-machine-inspecting-the-golem-machine-again");
        return true;
      }
      insertCells(p);
      return true;
    }
  }
  function spawnBoss(p, key) {
    const table = {
      vardorvis: [N.VARDORVIS_2, 1129, 3419],
      leviathan: [N.THE_LEVIATHAN_2, 2078, 6369],
      sucellus: [N.DUKE_SUCELLUS_7, 3036, 6452],
      whisperer: [N.THE_WHISPERER_3, 2656, 6370],
    };
    const [id, x, y] = table[key];
    markBossStarted(p, key);
    let npcs = spawned.get(p);
    if (!npcs) spawned.set(p, npcs = {});
    if (key === "leviathan") {
      const area = p.getAttribute(ATTR_LEVIATHAN_AREA);
      // The boss lying there since the lair loaded wakes for the fight.
      const npc = spawnRestingLeviathan(p, area);
      if (!npc) return;
      npc.__dt2LeviathanResting = false;
      p.setAttribute(ATTR, npc);
      api.emitCustomEvent("leviathan:quest-fight", { area });
      return npc;
    }
    if (key === "sucellus") {
      const area = p.getAttribute(SUCELLUS_AREA);
      if (!(area instanceof SucellusArea) || area.isDestroyed() || p.getAttribute(SUCELLUS_DEFEATED)) return;
      if (npcs[key]?.isRegistered?.() && area.entities.includes(npcs[key])) return npcs[key];
      // QH's (3039, 6454) marker falls inside the 7x7 footprint, not at its
      // south-west corner. The cache walls leave only x3036..3042 / y6452..6458
      // clear, so place the footprint there to keep the full NPC reachable.
      const npc = api.core.NPC.create(id, area.tile(164, 116, 0));
      npc.setOwner?.(p);
      npc.setOwnerOnly?.(true);
      npc.setScriptedMovement?.(true);
      npc.setNpcTransformationId?.(N.DUKE_SUCELLUS_6);
      npc.setMaxHitpoints?.(DUKE_HITPOINTS);
      npc.setHitpoints?.(DUKE_HITPOINTS);
      npc.__dt2Sucellus = true;
      npc.__dt2SucellusAwake = false;
      npc.__skipDefaultRespawn = true;
      area.add(npc);
      api.core.World.getAddNPCQueue().push(npc);
      npcs[key] = npc;
      p.setAttribute(ATTR, npc);
      return npc;
    }
    if (!npcs[key]) npcs[key] = api.spawnNpc({ id, x, y, z: 0, owner: p, ownerOnly: true });
    return npcs[key];
  }
  function talkSucellusWestAssassin({ player: p, npcId, npc }) {
    const owned = spawned.get(p);
    const area = p.getAttribute(SUCELLUS_AREA);
    // 12414 shows as 12349 (ASSASSIN_8), and the click reports the id shown.
    if (!inChapter(p, "sucellus") || ![N.ASSASSIN_7, N.ASSASSIN_8, ASSASSIN_WEST_ROOM].includes(npcId) || !p.getAttribute(SUCELLUS_DEFEATED)
      || !p.getAttribute(SUCELLUS_WEST_ROOM) || p.getAttribute(SUCELLUS_WEST_ASSASSIN_TALKED)
      || !(area instanceof SucellusArea) || p.getPrivateArea?.() !== area
      || !owned?.sucellusWestAssassin || (npc && npc !== owned.sucellusWestAssassin)) return false;
    talk(p, N.ASSASSIN_7, "duke-sucellus-of-the-sixth-legion-talking-to-the-assassin-after-unlocking-the-asylum-office");
    return true;
  }
  // The chapters can be in progress together, so the NPC talked to picks the chapter.
  function talkVardorvisBoss(event) { return handleBossTalk({ ...event, chapter: "vardorvis" }); }
  function talkLeviathanBoss(event) { return handleBossTalk({ ...event, chapter: "leviathan" }); }
  function talkSucellusBoss(event) { return handleBossTalk({ ...event, chapter: "sucellus" }); }
  function handleBossTalk({ player: p, npcId, npc, chapter }) {
    if (!chapter || !inChapter(p, chapter)) return;
    if (chapter === "vardorvis") { talk(p, npcId, "carnifex-maximus-vardorvis-talking-to-elissa"); return; }
    if (chapter === "leviathan") {
      if (!p.getAttribute(SCAR_BOAT_TRIED)) return;
      if (p.getAttribute(SCAR_LEVIATHAN_KILLED) && p.getAttribute(SCAR_SHIP_REACHED)) {
        if (!p.getAttribute(SCAR_PERSTEN_LEFT_SHIP)) {
          talk(p, npcId, "praefectus-classis-perseriya-crossing-the-stones-after-defeating-the-leviathan");
        }
        return;
      }
      const scarArea = p.getAttribute(ATTR_SCAR_AREA);
      if (p.getAttribute(SCAR_BOAT3_BURNED)) {
        talk(p, npcId, "praefectus-classis-perseriya-talking-to-wizard-persten-after-completing-the-third-passage");
      } else if (p.getAttribute(SCAR_BOAT2_BURNED)) {
        if (scarArea instanceof ScarArea && !scarArea.isDestroyed()) revealScarMazeTwoEntry(p, scarArea);
        talk(p, npcId, "praefectus-classis-perseriya-talking-to-wizard-persten-after-completing-the-second-passage");
      } else if (p.getAttribute(SCAR_BOAT_BURNED)) {
        if (scarArea instanceof ScarArea && !scarArea.isDestroyed()) revealScarMazeTwoEntry(p, scarArea);
        talk(p, npcId, "praefectus-classis-perseriya-talking-to-wizard-persten-after-completing-the-first-passage");
      } else {
        if (scarArea instanceof ScarArea && !scarArea.isDestroyed()) revealScarMazeEntry(p, scarArea);
        // The short talk asks after the ships, so it is for a player who has heard of them (dt2_scar 14); any other hears the plan from the start.
        talk(p, npcId, p.getAttribute(SCAR_PERSTEN_TALKED)
          ? "praefectus-classis-perseriya-talking-to-wizard-persten-talking-to-wizard-persten-again"
          : "praefectus-classis-perseriya-talking-to-wizard-persten");
      }
      return;
    }
    if (chapter === "sucellus") {
      if (npc?.__dt2Sucellus && !npc.__dt2SucellusAwake) return p.sendMessage("The Duke is in a deep slumber. Weaken him with two Arder-musca poisons first.");
      return p.sendMessage("Duke Sucellus turns his attention to you.");
    }
  }
  /**
   * A sanguisphera's fibre is its drop: it lies where the sphere died, for its owner alone, and the loot notification names it
   * ("Untradeable drop: Crimson fibre", rsprox 226/1703 ticks 5633 and 5686).
   */
  function dropScarFibre(p, npc, itemId) {
    api.getItemOnGroundManager().registerLocation(p, new Item(itemId, 1), npc.getLocation(), undefined,
      { goesGlobal: false, despawnDelay: 200 });
    api.emitCustomEvent("drops:received", { player: p, npc, drops: [{ itemId, amount: 1 }] });
  }


  /**
   * Kasonde (12262) at 0 hitpoints doesn't die: rsprox 1703 [4132] his last hit, [4133] he turns into
   * 12264 where he fell, with anim 10394 and sound 512, and is talked to there ([4139]). Ours holds the
   * death and turns him the next tick. Transformed, his getId() is 12264's.
   */
  const KASONDE_DEFEATED_ANIM = 10394, KASONDE_DEFEATED_SOUND = 512;
  function kasondeBeforeDeath(event) {
    const npc = event.npc;
    if (npc?.__dt2KasondeDefeated) {
      event.preventDeath = true; // a hit landing after his last one
      return;
    }
    const killer = npc?.getOwner?.();
    const owned = killer && spawned.get(killer);
    if (!owned || owned.kasondeBoss !== npc || !inChapter(killer, "vardorvis") || event.preventDeath) return;
    event.preventDeath = true;
    npc.__dt2KasondeDefeated = true;
    owned.kasondeBoss = null;
    api.emitCustomEvent("boss-hud:update", { player: killer, current: 0 }); // rsprox 1703 [4132]: with his last hit
    npc.setHitpointsLocked?.(true);
    npc.getCombat?.()?.reset?.();
    npc.getCombat?.()?.getHitQueue?.()?.clear?.();
    killer.getCombat?.()?.reset?.();
    nextTicks(killer, 1, () => {
      if (!npc.isRegistered?.()) return void defeatTempleKasonde(killer, owned, npc.getLocation?.());
      npc.setNpcTransformationId?.(N.KASONDE_9);
      // Turned, he is beaten: without this the new form falls back to its default melee and keeps
      // hitting the player, closing his "No... Not like this..." talk.
      npc.setFlag?.("combat:no-retaliate", true);
      npc.getCombat?.()?.reset?.();
      npc.getCombat?.()?.getHitQueue?.()?.clear?.();
      npc.setMobileInteraction?.(null);
      killer.getCombat?.()?.reset?.();
      npc.setHitpointsLocked?.(false);
      npc.setHitpoints?.(Math.max(1, npc.getMaxHitpoints?.() ?? 1));
      npc.performAnimation?.(new api.core.Animation(KASONDE_DEFEATED_ANIM));
      killer.getPacketSender().sendSound(KASONDE_DEFEATED_SOUND, 0, 0);
      defeatTempleKasonde(killer, owned, null, npc);
    });
  }
  /**
   * Kasonde beaten: 20, his pools gone (and his boss HUD 4 ticks on), the temple's doors back, and the injured
   * Kasonde: `injured` (the fight's Kasonde, turned), or a new one at `at`.
   */
  function defeatTempleKasonde(killer, owned, at, injured = null) {
    owned.kasondeBoss = null;
    killer.setAttribute(VARDORVIS_PROGRESS, 20);
    nextTicks(killer, 4, () => api.emitCustomEvent("boss-hud:hide", { player: killer, npcId: N.KASONDE_7 })); // rsprox 1703 [4137], gone at [4141]
    const area = killer.getAttribute(ATTR_STRANGLEWOOD_TEMPLE);
    for (const pool of area?.kasondeFight?.pools ?? []) {
      killer.getPacketSender().sendObjectRemoval(pool.object);
      api.core.ObjectManager.deregister(pool.object, false);
    }
    if (area) area.kasondeFight = null;
    if (!(area instanceof StranglewoodTempleArea) || area.isDestroyed()) return null;
    stranglewood.setTempleDoors(area, stranglewood.TEMPLE_DOORS.map); // rsprox 1703 [4138]
    if (!injured) {
      injured = api.core.NPC.create(N.KASONDE_9, at ?? area.tile(...stranglewood.templeKasondeTile(killer), 0));
      injured.setOwner?.(killer);
      injured.setOwnerOnly?.(true);
      injured.__skipDefaultRespawn = true;
      area.add(injured);
      api.core.World.getAddNPCQueue().push(injured);
    }
    owned.kasondeInjured = injured;
    return injured;
  }
  /**
   * The chapter boss's loot lies in its instance, with an exit for a player already on the way out; for one who left
   * after its last hitpoint it lies there at once: outside, where the instance lets its player out.
   */
  function chapterLootLocation(event) {
    const [key, tile] = event.npc?.__dt2Leviathan ? [ATTR_LEVIATHAN_AREA, SCAR_EXIT]
      : event.npc?.__dt2Sucellus ? [SUCELLUS_AREA, SUCELLUS_EXIT] : [];
    if (!key) return;
    const exit = new api.core.Location(...tile);
    const area = event.player.getPrivateArea?.();
    // The boss's own instance: a player already back in a new one left this one all the same.
    if (area && area === event.player.getAttribute(key) && area.entities.includes(event.npc)) {
      event.exit = exit;
      return;
    }
    event.location = exit;
    event.area = null;
  }
  /**
   * Whether `npc` is this player's chapter boss, beaten for the first time. It goes by the boss itself, not by
   * `spawned`: a player who left during its death animation may have a new one laid out by now, which goes again.
   */
  function chapterBossBeaten(p, npc, key, mark, defeated) {
    if (!npc?.[mark] || npc.getOwner?.() !== p || !inChapter(p, key) || p.getAttribute(defeated)) return false;
    const owned = spawned.get(p);
    if (owned?.[key] && owned[key] !== npc) api.removeNpc(owned[key]);
    if (owned) owned[key] = null;
    if (p.getAttribute(ATTR)?.[mark]) p.setAttribute(ATTR, null);
    return true;
  }

  function handleDeath({ killer, npc }) {
    if (npc?.__dt2ScarAntibody) {
      const owner = npc.getOwner?.();
      const owned = spawned.get(owner);
      if (owner && Array.isArray(owned?.scarTreeAntibodies)) {
        owned.scarTreeAntibodies = owned.scarTreeAntibodies.filter((ally) => ally !== npc);
        const alive = owned.scarTreeAntibodies.some((ally) => ally?.isRegistered?.() && ally.getHitpoints?.() > 0);
        if (!alive) {
          const area = owner.getAttribute(ATTR_SCAR_MAZE_THREE);
          for (const enemy of owned.scarTreeEnemies ?? []) {
            if (enemy?.isRegistered?.() && !api.core.World.getRemoveNPCQueue().includes(enemy)) api.core.World.getRemoveNPCQueue().push(enemy);
          }
          owned.scarTreeEnemies = [];
          owner.setAttribute(SCAR_TREE_STARTED, false);
          owner.setAttribute("desert-treasure-ii:scar-tree-wave", 0);
          // Whoever has just left the passage, or died in it, is neither taken back nor struck.
          if (died(owner) || !scarMazeThreeSourceTile(owner, owner.getLocation?.())) return;
          owner.moveTo(area.tile(46, 13, 0));
          owner.getCombat().getHitQueue().addPendingDamage([
            new api.core.HitDamage(20, api.core.HitMask.RED),
          ]);
        }
      }
      return;
    }
    if (npc?.__dt2FinalWightClone) {
      const owner = npc.getOwner?.();
      const boss = owner && spawned.get(owner)?.finalWight;
      if (boss) {
        boss.__dt2FinalWightActors = (boss.__dt2FinalWightActors ?? []).filter(actor => actor !== npc);
        const owned = spawned.get(owner);
        if (owned) owned.finalWightClones = (owned.finalWightClones ?? []).filter(actor => actor !== npc);
      }
      return;
    }
    if (npc?.__dt2PerstenPortal) {
      const owner = npc.getOwner?.();
      const boss = owner && spawned.get(owner)?.finalWight;
      if (boss) {
        boss.__dt2PerstenPortals = (boss.__dt2PerstenPortals ?? []).filter(portal => portal !== npc);
        boss.__dt2FinalWightActors = (boss.__dt2FinalWightActors ?? []).filter(actor => actor !== npc);
      }
      return;
    }
    if (!killer) return;
    if (chapterBossBeaten(killer, npc, "leviathan", "__dt2Leviathan", SCAR_LEVIATHAN_KILLED)) {
      killer.setAttribute(SCAR_LEVIATHAN_KILLED, true);
      setScarVarbit(killer, 42);
      // rsprox 1703: the boss's own kill count line; Persten only rows out once the stones are crossed.
      scarLive.announceLeviathanKill(killer);
      // rsprox 1703:162740: the island rowboat turns inert (49216) with the kill.
      const lair = killer.getAttribute(ATTR_LEVIATHAN_AREA);
      if (lair instanceof LeviathanArea && !lair.isDestroyed()) scarLive.setLairBoat(lair, true);
      return;
    }
    if (chapterBossBeaten(killer, npc, "sucellus", "__dt2Sucellus", SUCELLUS_DEFEATED)) {
      killer.setAttribute(SUCELLUS_DEFEATED, true);
      killer.setAttribute(SUCELLUS_ENCOUNTER_STARTED, false);
      api.emitCustomEvent("boss-hud:hide", { player: killer, npcId: N.DUKE_SUCELLUS_7 }); // rsprox 1703 [11235], gone at [11239]
      const area = killer.getAttribute(SUCELLUS_AREA);
      if (area?.arena?.fight) { area.arena.fight.over = true; area.arena.gaze = null; }
      openSucellusLeaveGate(area);
      // 1703 (11231-11235): the kill count and the odd key four ticks after his death animation, which is when this
      // hook runs (deathTicks 4 for his dead form 12196 in npc-combat-defs.json; he took it with the animation).
      const deathTile = npc.getLocation?.()?.clone?.() ?? npc.getLocation?.();
      const own = (Number(killer.getAttribute("duke-sucellus:kills")) || 0) + 1;
      let announced = false;
      const announce = kills => {
        announced = true;
        sendBossKillCount(killer, `Your Duke Sucellus kill count is: <col=ff0000>${kills}</col>.`);
      };
      const request = { player: killer, monster: "Duke Sucellus", count: own, announce, quest: true };
      api.emitCustomEvent("combat-achievements:kill", request);
      const count = Number.isInteger(request.total) ? request.total : own;
      if (!announced) announce(count);
      killer.setAttribute("duke-sucellus:kills", count);
      killer.getPacketSender().sendConfig?.(DUKE.killCountVarp, count);
      if (has(killer, I.ODD_KEY)) return;
      const where = { player: killer, npc, area: undefined, exit: undefined, location: area instanceof SucellusArea && !area.isDestroyed()
        ? area.tile(3039 - 2872, 6451 - 6336, 0) : deathTile };
      chapterLootLocation(where);
      api.emitCustomEvent("npc-drops:place", { ...where, drops: [{ itemId: I.ODD_KEY, amount: 1 }] });
      killer.sendMessage("<col=ef1020>Untradeable drop: Odd key</col>");
      return;
    }
    const owned = spawned.get(killer);
    if (!owned) return;
    if (owned.finalWight === npc && stage(killer) === S.FINALE) {
      clearFinalWightActors(npc, killer, npc.getArea?.());
      owned.finalWight = null;
      const next = (Number(killer.getAttribute(FINAL_WIGHT_INDEX)) || 0) + 1;
      if (next < 4) {
        spawnFinalWight(killer, next);
        return;
      }
      finale.wightsDefeated(killer); // rsprox 1703 t17912: no message, a fade, then the aftermath
      return;
    }
    if (owned.finalFigure === npc && inLastMedallionTrial(killer)) {
      clearFinalFigureSpecial(killer, npc);
      owned.finalFigure = null;
      killer.setAttribute(FINAL_FIGURE_STARTED, false);
      killer.setAttribute(FINAL_FIGURE_DEFEATED, true);
      killer.setAttribute(FINAL_CELL_ACTIVE, false);
      // rsprox 1703: the medallion drops where she falls (dt2 92 -> 94) and is picked up (94 -> 96).
      if (ensureLastMedallionDrop(killer)) {
        killer.sendMessage(`<col=ef1020>Untradeable drop: ${CHAPTER_MEDALLION_NAMES[lastChapter(killer)]}</col>`);
      }
      finale.figureDefeated(killer);
      return;
    }
    if (Array.isArray(owned.scarTreeEnemies) && owned.scarTreeEnemies.includes(npc)) {
      npc.__dt2ScarTreeEnemy = false;
      owned.scarTreeEnemies = owned.scarTreeEnemies.filter((enemy) => enemy !== npc);
      if (owned.scarTreeEnemies.some((enemy) => enemy?.isRegistered?.() && enemy.getHitpoints?.() > 0)) return;
      const area = killer.getAttribute(ATTR_SCAR_MAZE_THREE);
      const wave = Number(killer.getAttribute("desert-treasure-ii:scar-tree-wave")) || 0;
      if (wave >= SCAR_TREE_WAVES.length) {
        killer.setAttribute(SCAR_TREE_COMPLETE, true);
        killer.getPacketSender().sendVarbit(15260, 1);
        scarLive.disturb(killer, "further"); // rsprox 1703:106615
      } else if (area instanceof ScarMazeThreeArea && !area.isDestroyed()) {
        spawnScarTreeWave(killer, area);
      }
      return;
    }
    if (Array.isArray(owned.scarMazeThreeBloodCells) && owned.scarMazeThreeBloodCells.includes(npc)) {
      owned.scarMazeThreeBloodCells = owned.scarMazeThreeBloodCells.filter((entry) => entry !== npc);
      const type = npc.__dt2ScarBloodCell;
      if (type === "crimson") {
        const count = Math.min(3, (Number(killer.getAttribute(SCAR_BLOOD_RED_COUNT)) || 0) + 1);
        killer.setAttribute(SCAR_BLOOD_RED_COUNT, count);
        killer.getPacketSender().sendVarbit(15219, count);
        dropScarFibre(killer, npc, I.CRIMSON_FIBRE);
      } else if (type === "radiant") {
        const count = Math.min(3, (Number(killer.getAttribute(SCAR_BLOOD_WHITE_COUNT)) || 0) + 1);
        killer.setAttribute(SCAR_BLOOD_WHITE_COUNT, count);
        killer.getPacketSender().sendVarbit(15218, count);
        dropScarFibre(killer, npc, I.RADIANT_FIBRE);
      }
      return;
    }
    if (Array.isArray(owned.scarMazeThreeLightLeeches) && owned.scarMazeThreeLightLeeches.includes(npc)) {
      owned.scarMazeThreeLightLeeches = owned.scarMazeThreeLightLeeches.filter((entry) => entry !== npc);
      return;
    }
    if (Array.isArray(owned.scarSummonImps) && owned.scarSummonImps.includes(npc)) {
      // The imps only shield the worshippers; live sends nothing as one dies.
      owned.scarSummonImps = owned.scarSummonImps.filter((imp) => imp !== npc);
      killer.setAttribute(SCAR_SUMMON_IMPS, owned.scarSummonImps.filter((imp) => imp?.isRegistered?.() && imp.getHitpoints?.() > 0).length);
      return;
    }
    if (Array.isArray(owned.scarSummonDemons) && owned.scarSummonDemons.includes(npc)) {
      owned.scarSummonDemons = owned.scarSummonDemons.filter((demon) => demon !== npc);
      const left = owned.scarSummonDemons.filter((demon) => demon?.isRegistered?.() && demon.getHitpoints?.() > 0).length;
      killer.setAttribute(SCAR_SUMMON_DEMONS, left);
      if (!inChapter(killer, "leviathan")) return;
      scarLive.worshipperKilled(killer, killer.getAttribute(ATTR_SCAR_MAZE_TWO), owned, () => {
        killer.setAttribute(SCAR_SUMMON_ROOM_COMPLETE, true);
        killer.getPacketSender().sendVarbit(15260, 1);
        revealScarBoatPassageTwo(killer);
      });
      return;
    }
    if (Array.isArray(owned.scarEnemies) && owned.scarEnemies.includes(npc) && inChapter(killer, "leviathan")) {
      owned.scarEnemies = owned.scarEnemies.filter((enemy) => enemy !== npc);
      if (owned.scarEnemies.length === 0) {
        killer.setAttribute(SCAR_DEMONS_DEFEATED, true);
        setScarVarbit(killer, 8);
      }
      return;
    }
    if (owned.kasondeBoss === npc && inChapter(killer, "vardorvis")) {
      // A death kasondeBeforeDeath didn't hold (normally it does): the same end, where he fell.
      defeatTempleKasonde(killer, owned, npc.getLocation?.());
      return;
    }
    if (Array.isArray(owned.templeEnemies) && owned.templeEnemies.includes(npc)) {
      owned.templeEnemies = owned.templeEnemies.filter((enemy) => enemy !== npc);
      if (owned.templeEnemies.length === 0 && inChapter(killer, "vardorvis")) {
        killer.setAttribute(VARDORVIS_PROGRESS, 13);
        stranglewood.templeCleared(killer);
      }
      return;
    }
    const key = ["guardian", ...CHAPTER_KEYS].find(name => owned[name] === npc);
    if (!key) return;
    if (key === "guardian") {
      owned.guardian = null;
      killer.setAttribute(ATTR, null);
      opening.guardianKilled(killer);
      return;
    }
    owned[key] = null;
    if (!inChapter(killer, key)) return;
    if (!has(killer, chapterMedallion(key))) killer.getInventory().adds(chapterMedallion(key), 1);
    markMedallionFound(killer, key);
    killer.sendMessage("The medallion has fallen. Take it back to the Ancient Vault and place it on its statue.");
  }
  function progressBosses({ player: p, npcId }) {
    if (inChapter(p, "leviathan") && [N.WIZARD_PERSTEN_5, N.WIZARD_PERSTEN_6, N.WIZARD_PERSTEN_7].includes(npcId)) {
      return handleBossTalk({ player: p, npcId, chapter: "leviathan" });
    }
    // After the quest she tells the player to stop bothering them (Transcript:Captain Malleta,
    // "standard-dialogue-after-completing-desert-treasure-ii") instead of the pre-completion talk.
    if (quest.isComplete(p) && npcId === N.CAPTAIN_MALLETA) {
      return startTranscript(api, p, npcId, "Captain Malleta", "standard-dialogue-after-completing-desert-treasure-ii");
    }
    if (inChapter(p, "sucellus") && npcId === N.CAPTAIN_MALLETA) return talk(p, npcId, "duke-sucellus-of-the-sixth-legion-talking-to-captain-malleta");
    if (inChapter(p, "whisperer") && [N.KETLA, N.KETLA_2].includes(npcId)) {
      const state = p.getAttribute(LASSAR) ?? {};
      if (npcId === N.KETLA || npcId === N.KETLA_2) {
        // Her blackstone fragment, given in its own talk below, keeps a slot: without it there is no Shadow Realm.
        const fragmentOwed = state.cameTo && (state.ringShown || state.blackstone) && !ownsBlackstoneFragment(p);
        if (lassarCity.returnLost(p, npcId, () => progressBosses({ player: p, npcId }), fragmentOwed ? 1 : 0)) return;
        if (state.fakeSchematicFound && !state.perfectSchematicGiven && has(p, I.PERFECTED_SHADOW_TORCH_SCHEMATIC_2))
          return talk(p, npcId, "the-whisperer-talking-to-ketla-with-a-schematic-2");
        if (state.strangeIcon && !state.iconPresented) {
          setLassar(p, { ...state, iconPresented: true });
          return talk(p, npcId, "the-whisperer-talking-to-ketla-with-the-icon");
        }
        if (state.escapedVision && state.perfectTorchSchematic)
          return talk(p, npcId, "the-whisperer-inspecting-the-totem-in-the-cistern-talking-to-ketla-again");
        if (fragmentOwed) {
          return talk(p, npcId, "the-whisperer-talking-to-ketla-with-the-ring-of-visibility-reclaiming-the-blackstone-fragment");
        }
        if (state.cameTo && !state.blackstone && has(p, I.RING_OF_VISIBILITY)) {
          return talk(p, npcId, "the-whisperer-talking-to-ketla-with-the-ring-of-visibility");
        }
        if (has(p, I.SHADOW_BLOCKER_SCHEMATIC) || has(p, I.BASIC_SHADOW_TORCH_SCHEMATIC) || has(p, I.REVITALISING_IDOL_SCHEMATIC)
          || has(p, I.SUPERIOR_SHADOW_TORCH_SCHEMATIC) || has(p, I.ANIMA_PORTAL_SCHEMATIC)) {
          setLassar(p, { ...state, ketlaBriefed: true });
          return talk(p, npcId, "the-whisperer-talking-to-ketla-with-a-schematic");
        }
        return talk(p, npcId, state.blackstone ? "the-whisperer-talking-to-ketla-about-a-device" : "the-whisperer-talking-to-ketla-after-coming-to");
      }
    }
    return false;
  }

  function talkRamarno({ player: p, npcId }) {
    if (!inChapter(p, "whisperer")) return false;
    // His own talk first, about the forge (varbit 12068 from 1 to 2, rsprox recording 1636 (revision 226), tick 3169): he answers questions once a player has heard it.
    if ((Number(p.getAttribute("quest.below_ice_mountain.met-ramarno")) || 0) < 2) return false;
    talk(p, npcId, "the-whisperer-talking-to-ramarno");
  }
  function talkPrescott({ player: p, npcId }) {
    if (!inChapter(p, "whisperer")) return false;
    const state = p.getAttribute(LASSAR) ?? {};
    const variant = state.entered
      ? "the-whisperer-talking-to-prescott-talking-to-prescott-after-entering-the-undercity"
      : state.rope ? "the-whisperer-talking-to-prescott-talking-to-prescott-again" : "the-whisperer-talking-to-prescott";
    talk(p, npcId, variant);
  }

  function drinkLassarPool({ player: p, objectId, definition }) {
    if (!LASSAR_STRANGE_POOLS.has(definition?.id ?? objectId)) return false;
    const state = p.getAttribute(LASSAR) ?? {};
    // Wiki: a full energy restore and two-minute stamina effect, including
    // Ring of endurance, available only before the first Whisperer encounter.
    if (!inChapter(p, "whisperer") || !state.entered || state.cathedralEntered || state.whispererStarted || state.whispererDefeated) {
      p.sendMessage("The pool no longer offers its strange restorative power.");
      return true;
    }
    api.emitCustomEvent("potions:apply-stamina", { player: p, energy: 100, durationMs: 120000 });
    p.sendMessage("You drink from the strange pool, restoring your run energy and stamina.");
    return true;
  }


  function ensureLassarKetla(p) {
    let owned = spawned.get(p);
    if (!owned) spawned.set(p, owned = {});
    if (!owned.lassarKetla?.isRegistered?.()) {
      owned.lassarKetla = api.spawnNpc({ id: 12399, x: 2648, y: 6442, z: 0, wanderRadius: 0, owner: p, ownerOnly: true });
    }
    const area = p.getAttribute(WHISPERER_AREA);
    if (area instanceof WhispererArea && !area.isDestroyed() && owned.lassarKetla.getArea?.() !== area) {
      area.enter(owned.lassarKetla);
    }
    return owned.lassarKetla;
  }
  function spawnFinalFigure(p) {
    if (p.getAttribute(FINAL_FIGURE_DEFEATED)) return;
    let owned = spawned.get(p);
    if (!owned) spawned.set(p, owned = {});
    if (owned.finalFigure?.isRegistered?.()) return owned.finalFigure;
    // rsprox 1703: dt2_pursuer_hideout_combat (12301) at 3095,9260.
    owned.finalFigure = api.spawnNpc({ id: N.MYSTERIOUS_FIGURE_5, x: 3095, y: 9260, z: 0, wanderRadius: 0, owner: p, ownerOnly: true });
    if (owned.finalFigure) {
      owned.finalFigure.setMaxHitpoints?.(450);
      owned.finalFigure.setHitpoints?.(450);
      owned.finalFigure.__dt2FinalFigure = true;
      owned.finalFigure.setScriptedMovement?.(false);
      owned.finalFigure.getCombat?.()?.attack?.(p);
      owned.finalFigure.__skipDefaultRespawn = true;
    }
    return owned.finalFigure;
  }
  function dismissFinalFigure(p) {
    const owned = spawned.get(p);
    const figure = owned?.finalFigure;
    if (!figure) return;
    clearFinalFigureSpecial(p, figure);
    api.removeNpc(figure);
    owned.finalFigure = null;
  }
  /** The final figure's prayer against a player's hit: 0 melee, 3 magic, 4 ranged; null for any other hit and for a burn or the like. */
  function finalFigureStyle(npc, hit) {
    if (!npc?.__dt2FinalFigure || hit?.getAttacker?.()?.isPlayer?.() !== true || hit.isStatusDamage?.()) return null;
    const { CombatType } = api.core;
    const type = hit.getProtectionType?.() ?? hit.getCombatType?.(); // the Voidwaker's special is a melee attack with magic damage
    if (type === CombatType.MELEE) return 0;
    if (type === CombatType.MAGIC) return 3;
    return type === CombatType.RANGED ? 4 : null;
  }
  function finalFigurePrays(npc, hit, style = finalFigureStyle(npc, hit)) {
    return style !== null && npc.__dt2FinalFigurePrayer === style && !hit.bypassesProtectionPrayer?.();
  }
  function handleFinalFigureHit({ npc, hit }) {
    const style = finalFigureStyle(npc, hit);
    if (style === null) return;
    const attacker = hit.getAttacker();
    if (finalFigurePrays(npc, hit, style) && !PrayerPenetration.cut(api, npc, hit)) {
      for (const damage of hit.getHits?.() ?? []) damage.setDamage(0);
      hit.updateTotalDamage?.();
    }
    // rsprox 226/01703, t16447-17195: every third hit she isn't praying against turns her prayer to its style. A miss
    // counts; a splash (t16455, 16459) does not. Ours: damage no weapon made (a dragonfire shield's) doesn't either.
    const splash = hit.getCombatType?.() === api.core.CombatType.MAGIC && hit.isAccurate?.() === false;
    if (npc.__dt2FinalFigurePrayer === style || splash || hit.getAttackFightType?.() === null) return;
    npc.__dt2FinalFigureHits = (npc.__dt2FinalFigureHits || 0) + 1;
    if (npc.__dt2FinalFigureHits % 3 === 0) {
      // No text; her overhead (headicons_prayer 440) changes as she switches.
      npc.__dt2FinalFigurePrayer = style;
      finale.figurePrays(attacker.getAsPlayer?.() ?? attacker, npc, style);
    }
  }
  function finalFigureLocation(player) {
    const location = player?.getLocation?.();
    const x = location?.getX?.() ?? location?.x;
    const y = location?.getY?.() ?? location?.y;
    const z = location?.getZ?.() ?? location?.z ?? 0;
    return Number.isInteger(x) && Number.isInteger(y) ? new api.core.Location(x, y, z) : null;
  }
  function clearFinalFigureSpecial(player, npc = spawned.get(player)?.finalFigure) {
    const special = npc?.__dt2FinalFigureSpecial;
    if (special?.movementBlocked) {
      player?.getMovementQueue?.()?.setBlockMovement?.(false)?.reset?.();
      special.movementBlocked = false;
    }
    if (npc) {
      npc.__dt2FinalFigureSpecial = null;
      npc.__dt2FinalFigureAttacks = 0;
      npc.setScriptedMovement?.(false);
    }
  }
  function startFinalFigureSpecial(player, npc) {
    const target = finalFigureLocation(player);
    if (!target) return;
    const cycle = api.core.World.getProcessCycle();
    npc.__dt2FinalFigureAttacks = 0;
    npc.setScriptedMovement?.(true);
    player.getMovementQueue?.()?.setBlockMovement?.(true)?.reset?.();
    // rsprox 1703 t16505-16513: the orb is thrown 2 ticks into the freeze, the ice breaks a tick
    // later and the orb lands 4 ticks after the throw.
    npc.__dt2FinalFigureSpecial = {
      target,
      launch: cycle + 2,
      release: cycle + FINAL_FIGURE_STUN_TICKS,
      impact: cycle + 2 + 4,
      movementBlocked: true,
      launched: false,
    };
    player.sendMessage("<col=e00a19>You have been frozen!</col>");
  }
  function processFinalFigureSpecial(player, npc) {
    const special = npc?.__dt2FinalFigureSpecial;
    if (!special) return;
    if (!player?.isRegistered?.() || player.getHitpoints?.() <= 0 || !npc.isRegistered?.() || npc.getHitpoints?.() <= 0) {
      clearFinalFigureSpecial(player, npc);
      return;
    }
    const cycle = api.core.World.getProcessCycle();
    if (special.movementBlocked && cycle >= special.release) {
      player.getMovementQueue?.()?.setBlockMovement?.(false)?.reset?.();
      special.movementBlocked = false;
      npc.setScriptedMovement?.(false);
    }
    if (!special.launched && cycle >= special.launch) {
      npc.performAnimation?.(new api.core.Animation(FINAL_FIGURE_ORB_ANIM));
      new api.core.Projectile(npc.getLocation(), special.target, null, FINAL_FIGURE_ORB_PROJECTILE,
        45, 80, 70, 2, npc.getPrivateArea?.() ?? null).sendProjectile();
      special.launched = true;
    }
    if (cycle < special.impact) return;
    const here = finalFigureLocation(player);
    const out = player.getPacketSender();
    out.sendGraphic?.(api.core.Graphic.atHeight?.(FINAL_FIGURE_ORB_IMPACT, 10) ?? new api.core.Graphic(FINAL_FIGURE_ORB_IMPACT), special.target);
    out.sendAreaSound?.(FINAL_FIGURE_ORB_SOUND, special.target.getX(), special.target.getY(), special.target.getZ(), 1, 0, 10);
    if (here?.equals?.(special.target)) {
      const damage = Math.floor(Math.random() * 36);
      // Direct queued damage intentionally bypasses protection prayers: the Wiki
      // describes this as typeless damage, avoidable by leaving the marked tile.
      player.getCombat()?.getHitQueue?.()?.addPendingDamage?.([
        new api.core.HitDamage(damage, api.core.HitMask.RED).markAttack(),
      ]);
    }
    clearFinalFigureSpecial(player, npc);
  }
  function trackFinalFigureAttack({ attacker, target }) {
    if (!attacker?.__dt2FinalFigure || !target?.isPlayer?.()) return;
    const owner = attacker.getOwner?.();
    if (!owner || target !== owner || spawned.get(owner)?.finalFigure !== attacker
      || !inLastMedallionTrial(owner) || attacker.__dt2FinalFigureSpecial) return;
    attacker.__dt2FinalFigureAttacks = (attacker.__dt2FinalFigureAttacks ?? 0) + 1;
    if (attacker.__dt2FinalFigureAttacks >= FINAL_FIGURE_SPECIAL_ATTACKS) startFinalFigureSpecial(owner, attacker);
  }
  function emptyWindow(p) {
    api.emitCustomEvent("window-items:hold", { player: p });
    if (p.getInterfaceId?.() > 0) p.getPacketSender().sendInterfaceRemoval();
  }
  function storeFinalCellGear(p, attribute = FINAL_CELL_GEAR) {
    // First of all: what a window holds (Guide prices, a trade offer) goes back in the inventory. What a full one has no
    // room for is kept in `beside`: not on the ground, not with the player (a login or a death would settle it), and not
    // in `inventory`, which an ultimate ironman's chest gives back only when all of it fits.
    emptyWindow(p);
    const save = (container) => container.getItems().map((item) => [item.getId(), item.getAmount(), item.meta ?? null]);
    // Anything still kept from before stays on the list.
    const before = p.getAttribute(attribute);
    const beside = [...besideInventory(p).map((item) => [item.getId(), item.getAmount(), item.meta ?? null]), ...storedRows({ inventory: before?.beside })];
    setBesideInventory(p, []);
    p.setAttribute(attribute, {
      inventory: [...save(p.getInventory()), ...storedRows({ ...before, beside: null })], equipment: save(p.getEquipment()),
      ...(beside.length ? { beside } : {}),
    });
    const clear = (container) => {
      container.setItems(container.getItems().map(() => new Item(-1, 0)));
      container.refreshItems();
    };
    clear(p.getInventory());
    clear(p.getEquipment());
  }
  /**
   * The guard takes everything the player brought, each time they are brought to the cell. What someone who got out (a teleport,
   * a death) comes back with is kept after the first things' slots in `inventory`: the chest gives those back first.
   */
  function storeSucellusPrisonGear(p) {
    const first = p.getAttribute(SUCELLUS_PRISON_GEAR);
    // Preserve earned cell items when upgrading a save captured before confiscation existed.
    const cellItems = new Set([I.PRISONERS_LETTER, I.KNIFE_5, I.CHISEL_5, I.LOCKPICK_4]);
    emptyWindow(p); // before looking: the player may have put everything in Guide prices
    const inventory = p.getInventory().getItems();
    if (first && ![...inventory, ...besideInventory(p), ...p.getEquipment().getItems()].some(item => item.getId() > 0 && !cellItems.has(item.getId()))) return;
    const kept = inventory.filter(item => cellItems.has(item.getId()));
    if (first) p.setAttribute(SUCELLUS_PRISON_GEAR, null);
    storeFinalCellGear(p, SUCELLUS_PRISON_GEAR);
    const gear = p.getAttribute(SUCELLUS_PRISON_GEAR);
    gear.inventory = gear.inventory.map(item => cellItems.has(item[0]) ? [-1, 0, null] : item);
    if (first) p.setAttribute(SUCELLUS_PRISON_GEAR, { ...first, inventory: [...first.inventory, ...storedRows(gear)] });
    for (const item of kept) p.getInventory().adds(item.getId(), item.getAmount());
  }
  /**
   * "item-retrieval:items" { player, items }: the things the Ghorrock guard or the Figure took are still the player's,
   * and the chest there gives them back, so nothing that replaces a lost item gives another meanwhile.
   */
  function takenGear({ player, items }) {
    for (const attribute of [SUCELLUS_PRISON_GEAR, FINAL_CELL_GEAR]) {
      for (const [itemId, amount] of storedRows(player.getAttribute(attribute))) items.push({ itemId, amount });
    }
  }
  /** The [id, amount, meta] rows of the things a jailer keeps; empty slots and unreadable rows are left out. */
  function storedRows(gear) {
    return [gear?.inventory, gear?.equipment, gear?.beside].flatMap(rows => Array.isArray(rows) ? rows : [])
      .filter(row => Array.isArray(row) && row[0] > 0 && row[1] > 0);
  }
  /** After the chest gave the rest back: what was kept beside it goes in the inventory, or where a full one's items go. */
  function returnBeside(p, gear) {
    p.keepForNextLogin(storedRows({ inventory: gear.beside }).map(([id, amount, meta]) => new Item(id, amount, meta)));
    api.emitCustomEvent("window-items:return", { player: p });
  }
  /** Whether the prison's gear chest is still to be searched: it gives things back once, at progress 48. */
  function prisonChestAhead(p) {
    return inChapter(p, "sucellus") && !chapterFound(p, "sucellus") && !p.getAttribute(SUCELLUS_GEAR_RETURNED)
      && !p.getAttribute(SUCELLUS_PRISON_COMPLETE) && !p.getAttribute(SUCELLUS_DEFEATED)
      && !(Number(p.getAttribute(SUCELLUS_PRISON_PROGRESS)) >= 50);
  }
  /** Whether the chest outside the last cell is still to be searched. */
  function finalCellChestAhead(p) {
    return inLastMedallionTrial(p) && !!p.getAttribute(FINAL_CELL_ACTIVE) && !p.getAttribute(FINAL_CELL_CHEST)
      && !p.getAttribute(FINAL_FIGURE_STARTED) && !p.getAttribute(FINAL_FIGURE_DEFEATED);
  }
  /**
   * Things a jailer still keeps when no chest will give them back any more go to the bag, then the bank; worn
   * gear is left as it is. What fits neither stays kept and counted, for the next login or prison visit. Waits
   * while the player is somewhere that lends them things or lets none in (its answer to "grand-exchange:can-open").
   */
  function returnStrandedGear(p) {
    for (const [attribute, chestAhead] of [[SUCELLUS_PRISON_GEAR, prisonChestAhead], [FINAL_CELL_GEAR, finalCellChestAhead]]) {
      const rows = storedRows(p.getAttribute(attribute));
      if (!rows.length || chestAhead(p)) continue;
      const place = { player: p, allow: true };
      api.emitCustomEvent("grand-exchange:can-open", place);
      if (!place.allow) return;
      const giveBack = inventory => returnStoredGear(p, { inventory, equipment: [] }, new Set(), () => {});
      let kept = [], banked = giveBack(rows);
      if (!banked) {
        // Not all of it fits: as much as does.
        banked = [];
        kept = rows.filter(row => {
          const overflow = giveBack([row]);
          banked.push(...overflow ?? []);
          return !overflow;
        });
      }
      p.setAttribute(attribute, kept.length ? { inventory: kept, equipment: [] } : null);
      if (kept.length < rows.length) {
        p.sendMessage(`Your belongings have been recovered.${banked.length ? " Supplies that would not fit were sent to your bank." : ""}`);
      }
      if (kept.length) p.sendMessage("Some of your belongings are still being kept for you. Make room for them and log in again.");
    }
  }
  /**
   * In Ghorrock Prison or the last cell until the chest there gives the player's things back: the Grand
   * Exchange and the like stay shut. Outside (a death, a teleport) they open as anywhere else.
   */
  function heldInCells(player) {
    if (player.getAttribute(SUCELLUS_PRISON_GEAR) && prisonChestAhead(player) && player.getPrivateArea() instanceof SucellusArea) return true;
    return Boolean(player.getAttribute(FINAL_CELL_GEAR)) && finalCellChestAhead(player) && inFinalCell(player.getLocation());
  }
  function allowScarFood(request) {
    if (request?.area !== "the-scar" || !request.player) return;
    const area = request.player.getArea?.();
    request.inside = [ScarArea, ScarMazeOneArea, ScarMazeTwoArea, ScarMazeThreeArea]
      .some(Scar => area instanceof Scar && !area.isDestroyed());
  }
  function isUltimateIronman(player) {
    const query = { player, mode: "none" };
    api.emitCustomEvent("ironman:mode", query);
    return query.mode === "ultimate" || player.getAttribute?.("ironman:mode") === "ultimate";
  }
  /**
   * Gives confiscated gear back around what the player now holds: saved items return to their old
   * slots where free, worn items swap back with the displaced ones going to the bag, and anything
   * that will not fit goes to the bank. Items in `takenBack` leave the bag. Moves nothing and
   * returns null, after telling the player with `refuse`, if the overflow cannot be banked; otherwise returns the
   * banked overflow.
   */
  function returnStoredGear(player, gear, takenBack = new Set(), refuse = message => player.sendMessage(message)) {
    if (!Array.isArray(gear?.inventory) || !Array.isArray(gear?.equipment)) return null;
    const inventory = player.getInventory(), equipment = player.getEquipment();
    const bag = inventory.getItems().map(item => takenBack.has(item.getId()) ? new Item(-1, 0) : item.clone());
    const worn = equipment.getItems().map(item => item.clone());
    const overflow = [];
    // A bank placeholder (amount 0) that another form of the item fills, as Bank.add and getTabForItem see it.
    const sharesPlaceholder = (slot, id) => slot.getId() >= 0 && slot.getAmount() <= 0
      && api.core.Bank.sharesPlaceholder(slot.getId(), id);
    const sameStack = (slot, item) => slot.getId() === item.getId() && slot.getAmount() > 0
      && JSON.stringify(slot.getMeta() ?? null) === JSON.stringify(item.getMeta() ?? null);
    // `room` is the real bank's open space ({ left }); the bag and test containers have none to count.
    const place = (items, item, stackable, room = null) => {
      if (item.getId() <= 0 || item.getAmount() <= 0) return true;
      const matching = stackable ? items.find(slot => sameStack(slot, item)) : null;
      if (matching) {
        // A stack never passes the item limit; one that would does not fit here.
        if (matching.getAmount() + item.getAmount() > MAX_STACK_AMOUNT) return false;
        matching.setAmount(matching.getAmount() + item.getAmount());
        return true;
      }
      // The item's own bank placeholder first, then (in the bank, as Bank.add does) a placeholder of
      // its family (a Barrows degrade stage, a charge), then a truly empty slot: another item's
      // placeholder stays, and a full tab grows by one while the bank has room.
      let own = items.findIndex(slot => slot.getId() === item.getId() && slot.getAmount() <= 0);
      if (own < 0 && room) own = items.findIndex(slot => sharesPlaceholder(slot, item.getId()));
      if (own >= 0) { items[own] = item.clone(); return true; }
      if (room && room.left <= 0) return false;
      let empty = items.findIndex(slot => slot.getId() <= 0);
      if (empty < 0 && room && items.length < room.max) { items.push(new Item(-1, 0)); empty = items.length - 1; }
      if (empty < 0) return false;
      items[empty] = item.clone();
      if (room) room.left--;
      return true;
    };
    const recover = item => {
      if (item.getId() <= 0 || item.getAmount() <= 0) return;
      if (!place(bag, item, item.getDefinition().isStackable())) overflow.push(item);
    };
    gear.inventory.forEach((row, slot) => {
      const [id, amount, meta] = row ?? [];
      if (!(id > 0 && amount > 0)) return;
      const item = new Item(id, amount, meta);
      // A stack the player already holds takes the stored one, rather than a second stack.
      const held = item.getDefinition().isStackable() && bag.some(other => sameStack(other, item));
      if (!held && slot < bag.length && (bag[slot].getId() <= 0 || bag[slot].getAmount() <= 0)) bag[slot] = item;
      else recover(item);
    });
    for (let slot = 0; slot < gear.equipment.length; slot++) {
      const [id, amount, meta] = gear.equipment[slot] ?? [];
      if (!(id > 0 && amount > 0)) continue;
      if (slot >= worn.length) return null;
      recover(worn[slot]);
      worn[slot] = new Item(id, amount, meta);
    }
    // Stored and brought gear can pair a two-handed weapon with a shield (EquipPacketListener
    // forbids it): the brought one goes to the bag.
    const { WEAPON_SLOT, SHIELD_SLOT } = api.core.Equipment;
    if (worn[SHIELD_SLOT]?.getId() > 0 && worn[WEAPON_SLOT]?.getId() > 0
      && worn[WEAPON_SLOT].getDefinition().isDoubleHanded()) {
      const brought = gear.equipment[WEAPON_SLOT]?.[0] > 0 ? SHIELD_SLOT : WEAPON_SLOT;
      recover(worn[brought]);
      worn[brought] = new Item(-1, 0);
    }
    // Keep what the player carries; send what will not fit to the bank.
    if (overflow.length && isUltimateIronman(player)) {
      refuse("Make room in your inventory before recovering your belongings. Nothing has been moved.");
      return null;
    }
    if (overflow.some(item => item.getMetaValue(Item.UNBANKABLE_META) === true)) {
      refuse("Make room in your inventory for belongings that cannot be banked. Nothing has been moved.");
      return null;
    }
    const bank = overflow.length ? player.getBank(0) : null;
    const { Bank } = api.core;
    const room = bank && typeof bank.freeSlot === "function"
      ? { left: Bank.freeSlots(player), max: Bank.MAX_SLOTS } : null;
    // Working copies of the tabs the overflow touches, committed together or not at all.
    const tabs = new Map();
    const tabItems = tab => {
      if (!tabs.has(tab)) tabs.set(tab, player.getBank(tab).getItems().map(item => item.clone()));
      return tabs.get(tab);
    };
    const holds = (items, id) => items.some(slot => slot.getId() === id);
    const holdsOrFamily = (items, id) => items.some(slot => slot.getId() === id || sharesPlaceholder(slot, id));
    // The tab already holding the item (a stack or its own placeholder), else one holding a family
    // placeholder (Bank.getTabForItem's order), else tab 0.
    const tabFor = id => {
      if (!room) return 0;
      for (const [tab, items] of tabs) if (holds(items, id)) return tab;
      const tab = Bank.getTabForItem(player, id);
      return tab !== 0 && tab !== Bank.BANK_SEARCH_TAB_INDEX
        && holdsOrFamily(tabs.get(tab) ?? player.getBank(tab).getItems(), id) ? tab : 0;
    };
    for (const item of overflow) {
      // The bank keeps items unnoted.
      const unnoted = item.getDefinition().unNote();
      const banked = unnoted === item.getId() ? item : new Item(unnoted, item.getAmount(), item.getMeta?.() ?? null);
      if (!place(tabItems(tabFor(banked.getId())), banked, true, room)) {
        refuse("Make room in your bank before recovering your belongings. Nothing has been moved.");
        return null;
      }
    }
    inventory.setItems(bag);
    equipment.setItems(worn);
    // Every tab is looked up before any refresh: refreshItems closes up empty tabs, which would move
    // a later tab's index under its working copy.
    const targets = [...tabs].map(([tab, items]) => [player.getBank(tab), items]);
    for (const [target, items] of targets) target.setItems(items);
    for (const [target] of targets) target.refreshItems();
    inventory.refreshItems();
    equipment.refreshItems();
    return overflow;
  }
  function returnSucellusPrisonStash(request) {
    const { player } = request;
    if (!inChapter(player, "sucellus")) return;
    const gear = player.getAttribute(SUCELLUS_PRISON_GEAR);
    if (!gear) {
      const inventory = player.getInventory();
      inventory.setItems(inventory.getItems().map(item => item.getId() === I.RATIONS ? new Item(-1, 0) : item));
      inventory.refreshItems();
      request.restored = true;
      return;
    }
    // 1703 (205871): the chest takes the rations, the prison keys and the letter back, and the
    // belongings return to the slots they were taken from.
    const prisonOnly = new Set([I.RATIONS, I.PRISONERS_LETTER, I.SAPPHIRE_KEY_3, I.EMERALD_KEY_3, I.RUBY_KEY_3, I.DIAMOND_KEY]);
    const slots = player.getInventory().getItems().length;
    const overflow = returnStoredGear(player, { ...gear, inventory: gear.inventory?.slice?.(0, slots) }, prisonOnly);
    if (!overflow) return;
    // Then the later hauls, each thing to the pack or the bank. What an ultimate ironman or a full bank has no room for waits.
    const waiting = gear.inventory.slice(slots).filter(row => {
      const banked = returnStoredGear(player, { inventory: [row], equipment: [] }, new Set(), () => {});
      overflow.push(...banked ?? []);
      return !banked;
    });
    player.setAttribute(SUCELLUS_PRISON_GEAR, null);
    returnBeside(player, { beside: [...storedRows({ inventory: gear.beside }), ...waiting] });
    request.restored = true;
    if (overflow.length) player.sendMessage("Your belongings have been recovered. Supplies that would not fit were sent to your bank.");
  }
  function completeSucellusPrison({ player }) {
    if (!inChapter(player, "sucellus")) return;
    player.setAttribute(SUCELLUS_PRISON_COMPLETE, true);
    player.setAttribute(SUCELLUS_PRISON_PROGRESS, 58);
    syncNativeProgress(player);
  }
  /**
   * Conditions on other quests, which the runtime would otherwise play both sides of: the Assassin's
   * Hazeel Cult lines (1703 [9707-9709]) and Persten's While Guthix Sleeps lines (1703 [5881-5883]).
   * A Hazeel Cult side that was never recorded counts as opposing the cult, as most players did.
   */
  function resolveOtherQuestCondition({ player, text, stepId }) {
    if (!player) return null;
    // Ketla with the second schematic: whether the strange icon is made yet (re-fetched Wiki).
    if (stepId === "hDy84z") return !!(player.getAttribute(LASSAR) ?? {}).strangeIcon;
    if (stepId === "hb5huD") return !(player.getAttribute(LASSAR) ?? {}).strangeIcon;
    const helpedCult = Number(player.getAttribute("quest.hazeel_cult.side")) === 1;
    if (text === "If the player opposed the cult during the quest Hazeel Cult:") return !helpedCult;
    if (text === "If the player helped the cult during the quest Hazeel Cult:") return helpedCult;
    const guthix = () => {
      const request = { player, key: "while_guthix_sleeps", complete: false };
      api.emitCustomEvent("quest:is-complete", request);
      return request.complete === true;
    };
    if (text === "If the player has completed While Guthix Sleeps:") return guthix();
    if (text === "If the player has not completed While Guthix Sleeps:") return !guthix();
    return null;
  }

  function resolveSucellusCellCondition({ player, npcId, text }) {
    if (!inChapter(player, "sucellus") || npcId !== N.ASSASSIN_7) return null;
    const progress = Number(player.getAttribute(SUCELLUS_CELL_PROGRESS)) || 0;
    if (text === "If the player has not yet found the letter:") return progress < 2;
    if (text === "If the player has found but not read the letter:") return progress === 2;
    if (text === "If the player does not have a lockpick:") return !has(player, I.LOCKPICK_4);
    if (text === "If the player has a lockpick:") return has(player, I.LOCKPICK_4);
    if (text === "If the player has not read the letter:") return progress < 3;
    if (text === "If the player has read the letter:") return progress === 3 || progress === 4 && knifeLost(player);
    if (text === "If the player tries to search the bucket again:") return progress >= 4 && !(progress === 4 && knifeLost(player));
    return null;
  }
  /**
   * The cell's chest gives the gear back. A player who died and came back through the quarry portal
   * may carry new gear, which stays: the stored gear goes around it, and the excess to the bank.
   * Returns false, keeping the stored gear, when nothing could be moved.
   */
  function restoreFinalCellGear(p, attribute = FINAL_CELL_GEAR) {
    const gear = p.getAttribute(attribute);
    if (!gear?.inventory || !gear?.equipment) return true;
    const overflow = returnStoredGear(p, gear);
    if (!overflow) return false;
    p.setAttribute(attribute, null);
    returnBeside(p, gear);
    if (overflow.length) p.sendMessage("Your belongings have been recovered. Supplies that would not fit were sent to your bank.");
    return true;
  }

  /** Runs `action` after `ticks` game ticks while the player is still online. */
  function nextTicks(player, ticks, action) {
    api.core.TaskManager.submit(new (class extends api.core.Task {
      constructor() { super(ticks, player); }
      execute() { this.stop(); if (player.isRegistered?.() !== false) action(); }
    })());
  }
  /** Runs after the transcript that called it has closed its chatbox, for a player who is still there. */
  function nextTick(player, action) {
    const there = staying(player);
    nextTicks(player, 1, () => there() && action());
  }
  function handleDialogueAction(event) {
    if (event?.player && (opening.banikanArrives(event) || opening.banikanDeparts(event) || stranglewood.keyAction(event)
      || stranglewood.kasondeCutscene(event))) return;
    if (event?.stepId === GOLEM_PROMPT_STEP && event.player && stage(event.player) === S.MACHINE) {
      // The transcript closes its chatbox after this step, which would take the prompt with it.
      nextTick(event.player, () => promptGolemSearch(event.player));
      return;
    }
    if (event?.stepId === FROSTENHORN_RECORD_STEP && event.player && stage(event.player) === S.MACHINE
      && event.player.getAttribute(BANIKAN_LEFT)) {
      // Live opens the Frostenhorn record and sets 40 -> 42 here (rsprox 1703).
      event.handled = true;
      event.end = true;
      openChapters(event.player);
      event.player.setAttribute(ATTR, null);
      nextTick(event.player, () => {
        event.player.__dt2ChaptersRecord = true; // Nothing follows its close (rsprox 1703 [1459-1465]).
        openGolemRecord(event.player, "frostenhorn");
      });
      return;
    }
    const { player: p, stepId } = event;
    if (stepId === "iXcugA" && inChapter(p, "sucellus")
      && p.getAttribute(SUCELLUS_DEFEATED) && p.getAttribute(SUCELLUS_WEST_ROOM)) {
      const owned = spawned.get(p);
      const assassin = owned?.sucellusWestAssassin;
      if (assassin) {
        // The same departure as the cell's (anim 9854, sound 6646, sound 1930, anim 9960).
        assassin.performAnimation?.(new api.core.Animation(9854));
        ghorrock.sound(p, 6646);
        ghorrock.sound(p, 1930, 10);
        owned.sucellusWestAssassin = null;
        nextTicks(p, 2, () => api.removeNpc(assassin));
      }
      p.setAttribute(SUCELLUS_WEST_ASSASSIN_TALKED, true);
    }
    if (inChapter(p, "vardorvis") && Number(p.getAttribute(VARDORVIS_PROGRESS)) === 18 && stepId === "4muMDK") {
      const area = p.getAttribute(ATTR_STRANGLEWOOD_TEMPLE);
      // The key went to Kasonde at icxaam (Stranglewood.DesertTreasureII.js); a save from before that
      // still holds it here.
      const keyGiven = stranglewood.keyGiven(p) || has(p, I.TEMPLE_KEY_3);
      if (!(area instanceof StranglewoodTempleArea) || area.isDestroyed() || !keyGiven) {
        event.handled = true;
        event.end = true;
        return;
      }
      if (has(p, I.TEMPLE_KEY_3)) p.getInventory().deleteNumber(I.TEMPLE_KEY_3, 1);
      const owned = spawned.get(p);
      if (owned?.templeKasonde) { api.removeNpc(owned.templeKasonde); owned.templeKasonde = null; }
      p.setAttribute(VARDORVIS_PROGRESS, 19);
      p.setAttribute(stranglewood.KEY_GIVEN, null);
      // rsprox 1703 [3997-3999]: a fade, then the fight in a new copy with Kasonde (12262) 5 tiles north.
      stranglewood.kasondeFight(p, (fightArea) => spawnTempleKasonde(p, fightArea));
    }
    if (inChapter(p, "vardorvis") && Number(p.getAttribute(VARDORVIS_PROGRESS)) === 20 && stepId === "ZEXv_C") {
      p.setAttribute(VARDORVIS_PROGRESS, 21);
      const owned = spawned.get(p);
      if (owned?.kasondeInjured) { api.removeNpc(owned.kasondeInjured); owned.kasondeInjured = null; }
    }
    if (inChapter(p, "vardorvis") && [13, 14, 15].includes(Number(p.getAttribute(VARDORVIS_PROGRESS)))
      && ["ixrOLP", "e7yS62"].includes(stepId)) {
      if (![I.UNFINISHED_SERUM, I.UNFINISHED_SERUM_2, I.STRANGLER_SERUM].some(id => has(p, id))) {
        if (p.getInventory().getFreeSlots() < 1) {
          event.handled = true;
          event.end = true;
          p.sendMessage("You need inventory space for Kasonde's unfinished serum.");
          return;
        }
        p.getInventory().adds(I.UNFINISHED_SERUM, 1);
      }
      p.setAttribute(VARDORVIS_PROGRESS, 14);
    }
    stranglewood.ruinsAction(p, stepId);
    // rsprox 1703 [2070]: 14 -> 16 with a fade out, the cutscene off and the camera reset as
    // the scene ends beside Kasonde; the talk carries on outside it.
    if (stepId === "o497df" && inChapter(p, "vardorvis") && ruinsStarted.has(p)) {
      ghorrock.fadeOut(p);
      nextTicks(p, 2, () => { endRuinsCamera(p); ghorrock.fadeIn(p); });
    }
    stranglewood.endPursuerMeeting(p, stepId, {
      setCutscene: setCutsceneInterface,
      countMeeting: (player) => {
        player.setAttribute(PURSUER_EVENTS, Math.max(1, pursuerMeetings(player)));
        player.setAttribute(ATTR_FIRST_MEDALLION_MEETING, true);
        syncNativeProgress(player); // rsprox 1703 [4295]: 50 -> 52
        // The camera resets as the cutscene interface comes off two ticks later ([4296]).
        nextTicks(player, 2, () => player.getPacketSender().sendCameraReset?.());
      },
    });
    // Smith's smoke bomb, the horn room and the aftermath: dt2/Finale.DesertTreasureII.js.
    // rsprox 1703: 44 -> 46 as "Persten departs." shows, and he is gone from the ship.
    if (stepId === "nn6KT2" && inChapter(p, "leviathan") && p.getAttribute(SCAR_SHIP_REACHED)
      && !p.getAttribute(SCAR_PERSTEN_LEFT_SHIP)) {
      p.setAttribute(SCAR_PERSTEN_LEFT_SHIP, true);
      setScarVarbit(p, 46);
      const persten = spawned.get(p)?.scarPerstenShip;
      if (persten?.isRegistered?.() && !api.core.World.getRemoveNPCQueue().includes(persten)) api.core.World.getRemoveNPCQueue().push(persten);
      if (spawned.get(p)) spawned.get(p).scarPerstenShip = null;
      p.setAttribute(SCAR_PERSTEN_AT_SHIP, false);
    }
    if (stepId === "4b6oDl" && inChapter(p, "leviathan") && p.getAttribute(SCAR_BOAT_TRIED)) {
      const area = p.getAttribute(ATTR_SCAR_AREA);
      // rsprox 1703:99962: 8 -> 10 as the scene ends, the camp at 2051,6442, and Persten's camp talk follows unasked.
      if ((Number(p.getAttribute(SCAR_VARBIT_SENT)) || 0) < 10) setScarVarbit(p, 10);
      scarLive.endBoardingScene(p, () => {
        if (area instanceof ScarArea && !area.isDestroyed()) {
          p.moveTo(area.tile(51, 42, 0));
          spawnScarPersten(p, area);
        }
        const stillThere = onTheWay(p);
        if (!p.getAttribute(SCAR_PERSTEN_TALKED)) {
          nextTick(p, () => stillThere() && handleBossTalk({ player: p, npcId: N.WIZARD_PERSTEN_5, chapter: "leviathan" }));
        }
      });
    }
  }

  function handleLassarObject(event, visibleId, option) {
    const { player: p, location } = event;
    const x = location?.x, y = location?.y;
    // The cache puddle is shown to everyone; only the chapter's players can use it.
    if (visibleId === 48199 && LASSAR_PUDDLE_TILES.some(([px, py]) => px === x && py === y)
      && !inChapter(p, "whisperer")) return true;
    return lassarCity.handleObject(event, visibleId, option) ?? false;
  }

  function ensureLassarPuddleUse() {
    if (lassarPuddlesInstalled) return;
    const { GameObject, Location, MapObjects, ObjectManager, RegionManager } = api.core;
    if (!GameObject || !Location || !MapObjects?.mapObjects || !ObjectManager?.register || !RegionManager?.loadMapFiles) return;
    let complete = true;
    for (const [x, y] of LASSAR_PUDDLE_TILES) {
      RegionManager.loadMapFiles(x, y);
      const location = new Location(x, y, 0);
      const objects = MapObjects.mapObjects.get(MapObjects.getHash(x, y, 0)) ?? [];
      if (objects.some((object) => object.getId() === 48199 && object.getLocation().equals(location))) continue;
      const original = objects.find((object) => object.getId() === 48200 && object.getLocation().equals(location));
      if (!original) { complete = false; continue; }
      ObjectManager.deregister(original, true);
      ObjectManager.register(new GameObject(48199, location, original.getType(), original.getFace(), null), true);
    }
    lassarPuddlesInstalled = complete;
  }

  // Doors.plugin.js claims the cached Doors/Open action before the quest's
  // catch-all object hook, so gate this one scene through its existing event.
  function handleLassarDoorToggle(event) {
    if (finale.handleGateToggle(event)) return; // the cell gate: lockpicking, then one pass (rsprox 1703)
  }

  function routeLassarSinkhole(event) {
    const location = event.object?.getLocation?.();
    // Option 1 (Attach-rope/Climb-rope) and the rope used on it (item-on-loc, clickType 0; 1703 [11915] OpLocT).
    if (!inChapter(event.player, "whisperer") || ![0, 1].includes(event.clickType ?? 0) || !location
      || location.getX() !== 2922 || location.getY() !== 5827 || location.getZ() !== 0
      || ![49477, 48195, 48196, 48197].includes(event.objectId)) return;
    // The cache rock occupies the only tile adjacent to the hole. Route the
    // normal Attach-rope/Climb-rope click to its walkable southern approach.
    event.destination = { x: 2922, y: 5826, z: 0 };
  }

  quest = registerQuest(api, {
    key: "desert_treasure_ii", name: "Desert Treasure II - The Fallen Empire", varpId: 3786, varbitId: 14862,
    startedValue: S.STARTED, completionValue: S.COMPLETE, questPoints: 5, varbitValue: nativeProgress, journalAsSent: true,
    // rsprox 1703 t18010: the scroll's lines and its item (28411).
    otherRewards: ["The Ring of Shadows", "Three Ancient Lamps", "Ability to use Ancient Rings", "Access to four new bosses"],
    scrollItemId: 28411, scrollItemPosition: [79, 126], buildJournal,
  });
  ["desert-treasure-ii:statues", CELLS_INSERTED, CELL_POSITIONS,
    GOLEM_SOLVED, SEARCHED_NAMES, BANIKAN_LEFT].forEach((key) => api.persistAttribute(key));
  api.persistAttribute(LASSAR);
  api.persistAttribute(INSTANCE_EXIT, null);
  api.persistAttribute(GOLEM_FOUND, 0);
  api.persistAttribute(VARDORVIS_PROGRESS);
  api.persistAttribute("desert-treasure-ii:temple-key-given"); // Stranglewood.DesertTreasureII.js KEY_GIVEN
  api.persistAttribute(STRANGLEWOOD_CITY_ENTERED);
  api.persistAttribute(ATTR_SMITH_INTRO);
  api.persistAttribute(STATUES_PLACED);
  // dt2 14, 16, 22 and 26 are steps inside a stage; live keeps them over a relog (varp 3786).
  api.persistAttribute("desert-treasure-ii:opening-step"); // Opening.DesertTreasureII.js OPENING_STEP
  [MEDALLIONS_FOUND, BOSSES_STARTED, MEDALLION_ORDER, PURSUER_EVENTS, FINAL_AFTERMATH_PROGRESS].forEach((key) => api.persistAttribute(key, 0));
  [STRANGLEWOOD_HERB_TAKEN, STRANGLEWOOD_BERRIES_TAKEN, REWARD_LAMP_USED].forEach((key) => api.persistAttribute(key, false));
  api.persistAttribute(ATTR_FIRST_MEDALLION_MEETING);
  [FINAL_CELL_ACTIVE, FINAL_CELL_SOLUTION, FINAL_CELL_GUESS, FINAL_CELL_ATTEMPTS, FINAL_CELL_OPEN, FINAL_CELL_GEAR,
    FINAL_CELL_CHEST, FINAL_FIGURE_STARTED, FINAL_FIGURE_DEFEATED, "desert-treasure-ii:final-cell-pending",
    "desert-treasure-ii:final-cutscene-started", FINAL_WIGHT_INDEX, FINAL_WIGHTS_STARTED, FINAL_WIGHTS_COMPLETE].forEach((key) => api.persistAttribute(key));
  [SUCELLUS_VATS, SUCELLUS_POISONS, SUCELLUS_ENCOUNTER_STARTED, SUCELLUS_DEFEATED, SUCELLUS_WEST_ROOM,
    SUCELLUS_WEST_ASSASSIN_TALKED,
    SUCELLUS_CELL_PROGRESS, SUCELLUS_CELL_ENTERED, SUCELLUS_CELL_ESCAPED, SUCELLUS_ASSASSIN_GONE, SUCELLUS_CAPTAIN_ACCEPTED,
    SUCELLUS_PRISON_GEAR, SUCELLUS_PRISON_PROGRESS, SUCELLUS_PRISON_CHECKPOINT, SUCELLUS_PRISON_COMPLETE,
    SUCELLUS_PRISON_ENTERED, SUCELLUS_KNIFE_PASSED, SUCELLUS_PURSUER_CHECKER].forEach((key) => api.persistAttribute(key));
  [SCAR_DEMONS_DEFEATED, SCAR_BOAT_TRIED, SCAR_PERSTEN_TALKED,
    SCAR_PERSTEN_ROOM1_TALKED, SCAR_BOAT_ROOM, SCAR_TINDERBOX_FOUND, SCAR_SLIMY_KEY_FOUND,
    SCAR_GUNPOWDER_FOUND, SCAR_OLD_TABLET_READ, SCAR_BOAT_CHEST_OPEN, SCAR_BOAT_BURNED,
    SCAR_PERSTEN_ROOM2_TALKED, SCAR_BOAT2_BURNED, SCAR_MAZE_TWO_ENTERED, SCAR_AXON_ROOM_COMPLETE, SCAR_AXON_TERMINALS,
    SCAR_NERVE_ROOM_TWO_COMPLETE, SCAR_NERVE_ROOM_TWO_REPAIRED, SCAR_SUMMON_ROOM_COMPLETE,
    "desert-treasure-ii:scar-boat-room-two-chest-open", "desert-treasure-ii:scar-growth-complete",
    SCAR_MAZE_THREE_ACTIVE, SCAR_MEMORY_ORDER, SCAR_MEMORY_STEP, SCAR_MEMORY_COMPLETE,
    SCAR_TREE_COMPLETE, SCAR_LEECH_GROWTHS_REPAIRED, SCAR_BLOOD_RED_COUNT, SCAR_BLOOD_WHITE_COUNT,
    SCAR_BLOOD_RED_REPAIRED, SCAR_BLOOD_WHITE_REPAIRED, SCAR_LEECH_COMPLETE, SCAR_BOAT3_BURNED,
    SCAR_BOAT3_ROOM, SCAR_PERSTEN_ROOM3_TALKED, SCAR_LEVIATHAN_READY, SCAR_LEVIATHAN_KILLED,
    SCAR_PERSTEN_AT_SHIP, SCAR_SHIP_REACHED, SCAR_PERSTEN_LEFT_SHIP, SCAR_LEVIATHAN_DEBRIS_SEARCHED,
    "desert-treasure-ii:scar-boat3-chest-open", "desert-treasure-ii:scar-boat3-tablet-read"].forEach((key) => api.persistAttribute(key));
  [SCAR_GUARDIAN_ACCEPTED, SCAR_GUARDIAN_RETURNED, SCAR_MAZE_ONE_ENTERED, SCAR_TETHER_DESTROYED, SCAR_PATH_COMPLETE].forEach((key) => api.persistAttribute(key));
  api.persistAttribute(SCAR_CATALYST_PROGRESS);
  api.persistAttribute(SCAR_CATALYST_ORDER);
  api.persistAttribute(SCAR_GROWTH_LURES);
  api.persistAttribute(SCAR_GROWTH_STEP);
  api.persistAttribute(SCAR_GROWTH_ORDER);
  api.persistAttribute("desert-treasure-ii:scar-growth-repaired");
  [GOLEM_INSPECTED, ALTAR_INSPECTED, TOTEMS_CHARGED, TOTEM_MASK, BANIKAN_BRIEFED].forEach((key) => api.persistAttribute(key));
  api.onObjectInteraction(handleObjectInteraction);
  api.onObjectInteraction("Gate", { Open: openSucellusGate });
  api.onObjectRoute(handleScarStoneRoute);
  api.onObjectRoute(routeLassarSinkhole);
  api.onObjectRoute(routeSucellusVat);
  api.onObjectInteraction("Strange Pool", { "Drink-from": drinkLassarPool });
  api.onItemOnObject(handleItemOnObject, { noted: false });
  api.onItemOnItem(useItemOnItem, { noted: false });
  api.onItemAction(handleItemAction);
  api.onCanBankItem(preventBankingMedallions);
  api.onCustomEvent("player:widget-action", onWidgetAction);
  api.onCustomEvent("npc-dialogue:action", handleDialogueAction);
  api.onCustomEvent("npc-dialogue:choice", golemSearchAgain);
  api.onCustomEvent("npc-dialogue:action", handleSucellusCellBox);
  api.onCustomEvent("npc-dialogue:action", handleSucellusAssassinLeaves);
  api.onCustomEvent("dt2:sucellus-progress", ({ player }) => player && syncNativeProgress(player));
  api.onCustomEvent("poh:entered", ambushInHouse);
  api.onCustomEvent("gravestones:grave-location", graveAtInstanceExit);
  api.onCustomEvent("desert-treasure-ii:scar-camp", answerScarCamp);
  api.onCustomEvent("desert-treasure-ii:leave-scar-camp", leaveScarCamp);
  api.onCustomEvent("desert-treasure-ii:enter-scar-camp", returnToScarCamp);
  api.onCustomEvent("desert-treasure-ii:boss-defeated", answerBossDefeated);
  api.onCustomEvent("interface:closed", closeGolemRecord);
  api.onNpcDialogueCondition(resolveGolemSearchCondition);
  api.onNpcDialogueCondition(resolveSerumSpaceCondition);
  api.onNpcDialogueCondition(resolveSucellusCellCondition);
  api.onNpcDialogueCondition(resolveOtherQuestCondition);
  api.onCustomEvent("food:area", allowScarFood);
  shutRemoteSupplies(api, heldInCells);
  api.onCustomEvent("item-retrieval:items", takenGear);
  api.onCustomEvent("dt2:sucellus-prison-return-stash", returnSucellusPrisonStash);
  api.onCustomEvent("dt2:sucellus-prison-complete", completeSucellusPrison);
  api.onCustomEvent("npc-dialogue:line", handleDialogueLine);
  api.onCustomEvent("door:toggle", handleLassarDoorToggle);
  api.onCustomEvent("door:toggle", handleSucellusDoorToggle);
  api.onCustomEvent("magic:hit-effects", activateTotem);
  api.onCombatHitRoll(forceTotemAccuracy);
  api.onNpcHitModify(modifyGuardianHit);
  api.onNpcHitModify(preventTotemDamage);
  api.onNpcInteraction("Abyssal axon", { Hit: hitScarAxon, Reset: resetScarAxon });
  api.onNpcHitModify(preventScarSummonProtection);
  PrayerPenetration.cutQueued(api, finalFigurePrays);
  api.onNpcHitModify(handleFinalFigureHit);
  api.onNpcHitModify(handleFinalWightHit);
  api.onCombatHitRoll(allowWightedLeechThroughProtection);
  api.onNpcInteraction("Asgarnia Smith", { "Talk-to": talkSmith });
  api.onNpcInteraction("Cerebral pathfinder", { Move: pushScarPathRunner, "Reset-room": resetScarPathRoom });
  api.onNpcInteraction("Cerebral pathbreaker", { Move: pushScarPathRunner, "Reset-room": resetScarPathRoom });
  api.onNpcRoute(routeToScarPathRunner);
  api.onNpcInteraction("Terry Balando", { "Talk-to": talkTerry });
  api.onNpcInteraction("Dr Banikan", { "Talk-to": talkBanikan });
  // QuestHelper marks the ruins approach at 1194,3394.
  api.registerArea(new StranglewoodRuinsArea([new api.core.Boundary(1189, 1201, 3392, 3398, 0)]));
  api.registerArea(new FinalFigureCellArea([FINAL_FIGURE_CELL_BOUNDS]));
  api.onNpcInteraction("Elissa", { "Talk-to": talkElissa });
  api.onNpcInteraction("Barus", { "Talk-to": talkBarus });
  api.onNpcInteraction("Kasonde", { "Talk-to": talkKasonde });
  api.onObjectInteraction("Barricade", { "Climb-over": crossStranglewoodBarricade });
  api.onNpcInteraction("Ramarno", { "Talk-to": talkRamarno });
  api.onNpcInteraction("Prescott", { "Talk-to": talkPrescott });
  api.onNpcInteraction("Wizard Persten", { "Talk-to": progressBosses });
  api.onNpcInteraction("Captain Malleta", { "Talk-to": progressBosses });
  api.onNpcInteraction("Ketla", { "Talk-to": progressBosses });
  api.onNpcInteraction("Catalytic Guardian", { "Talk-to": talkCatalyticGuardian, Travel: travelToTheScar });
  api.onNpcInteraction("<col=00ffff>Catalyst</col>", { Observe: inspectScarCatalyst });
  api.onNpcInteraction("Light leech", { "Take-lure": takeScarLightLure });
  // rsprox 1703:104339/105149: attacking an antibody is refused, aloud the first time.
  api.onNpcInteraction("Abyssal antibody", { Attack: ({ player: p, npc }) => {
    if (!npc?.__dt2ScarAntibody) return false;
    if (!p.getAttribute("desert-treasure-ii:scar-antibody-warned")) {
      p.setAttribute("desert-treasure-ii:scar-antibody-warned", true);
      p.forceChat?.("I think it's in my best interest to keep these creatures alive.");
    } else scarLive.spam(p, "You probably want to keep that creature alive.");
    return true;
  } });
  api.onNpcInteraction("Vardorvis", { "Talk-to": talkVardorvisBoss });
  api.onNpcInteraction("The Leviathan", { "Talk-to": talkLeviathanBoss });
  api.onNpcInteraction("Duke Sucellus", { "Talk-to": talkSucellusBoss, Feed: handleSucellusFeed });
  api.onNpcInteraction("Assassin", { "Talk-to": talkSucellusWestAssassin });
  api.onNpcDeath(handleDeath);
  api.onCustomEvent("npc-drops:location", chapterLootLocation);
  api.onNpcBeforeDeath(kasondeBeforeDeath);
  api.registerNpcCombatMethodProvider(N.THE_FORSAKEN_ASSASSIN, FinalAssassinCombat);
  api.registerNpcCombatMethodProvider(N.KASONDE_7, KasondeCombat);
  api.registerNpcCombatMethodProvider(N.KETLA_THE_UNWORTHY_2, KetlaShadowCloneCombat);
  api.registerNpcCombatMethodProvider(N.KETLA_THE_UNWORTHY, KetlaCombat);
  api.onCombatHitResolved(trackFinalFigureAttack);
  api.onItemOnNpc(handleNerveOnCatalyst);
  api.onItemOnNpc(handleSucellusFeed);
  api.onCombatHitResolved(handleSucellusHitResolved);
  api.onNpcDeathAnimation(handleSucellusDeathAnimation);
  api.onGroundItemPickup(handleSucellusGroundItemPickup, { atCast: true });
  api.onGroundItemPickup(handleVardorvisGroundItemPickup);
  api.onCustomEvent("npc-drops:kept", handleKeptLoot);
  api.onPlayerLogin(handleLogin);
  api.onPlayerDeath(handleLassarPlayerDeath);
  api.onPlayerLogout(removeWhispererRemains);
  api.onPlayerDisconnect(removeWhispererRemains);
  api.onPlayerProcess(handleLassarProcess);
  api.onPlayerLogout(handleLogout);
  api.onPlayerDisconnect(handleLogout);
  require("../dt2/Prison.DesertTreasureII")(api);
  opening = require("../dt2/Opening.DesertTreasureII")(api, {
    S, N, I, stage, setStage, syncNativeProgress, ghorrock, nextTicks, talk, enterVault, spawnVaultSmith,
    keys: { ATTR_SMITH_INTRO, BANIKAN_BRIEFED, BANIKAN_LEFT, GOLEM_INSPECTED, GOLEM_SOLVED },
    warRoomBanikan: (p) => spawned.get(p)?.banikan ?? null,
    inWarRoom: (p) => p.getPrivateArea() === p.getAttribute(ATTR_WAR_ROOM),
    statement, golemReactionLine,
    allNamesSearched: (p) => Number(p.getAttribute(SEARCHED_NAMES)) === 15,
    banikanLeft: (p) => {
      p.setAttribute(BANIKAN_LEFT, true);
      const owned = spawned.get(p);
      if (owned?.banikan) { api.removeNpc(owned.banikan); delete owned.banikan; }
    },
    guardianCleared: (p) => {
      const area = p.getAttribute(ATTR_WAR_ROOM);
      if (area instanceof WarRoomArea && !area.isDestroyed()) spawnTotems(p, area);
    },
    spawnWarRoomBanikan: (p) => {
      const area = p.getAttribute(ATTR_WAR_ROOM);
      if (area instanceof WarRoomArea && !area.isDestroyed()) spawnWarRoomBanikan(p, area);
    },
  });
  infection = require("../dt2/Infection.DesertTreasureII")(api, {
    inChapter, ghorrock, nextTicks, leaveTemple: leaveStranglewoodTemple, canAttack: ruinsCanAttack,
    keys: { VARDORVIS_PROGRESS, STRANGLEWOOD_CITY_ENTERED },
  });
  api.registerArea(infection.createArea());
  api.onCombatHitResolved(infection.hitResolved);
  /**
   * DT2's scenes end from their own last lines: a click that dropped the chat would leave the
   * player in the scene, its camera, hidden minimap and tabs. While a scene's chat is up, nothing closes it.
   */
  function inDt2Scene(p) {
    // The flag is set at the door's box, before the scene: guard only inside the vault's copy, or a
    // player who left that box (a teleport) could never close a chat again.
    return (p.getAttribute("desert-treasure-ii:vault-scene") === true && inVaultCopy(p)) // Opening.DesertTreasureII.js VAULT_SCENE
      || !!p.__dt2BoardingScene // Scar.DesertTreasureII.js boardingScene
      || stranglewood?.inCutscene?.(p) === true
      || stranglewood?.inMeeting?.(p) === true
      || inRuinsScene(p)
      || p.getAttribute("desert-treasure-ii:final-altar-scene") === true
      || p.getAttribute("desert-treasure-ii:first-medallion-meeting-pending") === true // Stranglewood's meeting
      || finale.holdsCutscene(p) === true // the finale's betrayal, horn-room and aftermath chats (Finale)
      || p.getAttribute(SUCELLUS_AREA)?.enteringAsylum === true;
  }
  function inVaultCopy(p) {
    const vault = p.getAttribute(ATTR_VAULT_AREA);
    return vault instanceof AncientVaultArea && !vault.isDestroyed() && p.getPrivateArea?.() === vault;
  }
  holdSceneClicks(api, (p) => rides.has(p) || finale.inCutscene(p) || (inDt2Scene(p) && p.getDialogueManager?.().isActive?.() === true));
  /** No trade in a scene, whoever asks: the window would open over its talk, and take the talk along when it closes. */
  api.onCanTrade((event) => {
    if ([event.player, event.target].some((p) => p && (inDt2Scene(p) || p.__dt2VaultScenePlaying === true || finale.inScene(p)))) event.allow = false;
  });

  stranglewood = require("../dt2/Stranglewood.DesertTreasureII")(api, {
    I, N, inChapter, has, syncNativeProgress, markBossStarted, showChapterTitle, openAfterLanding, ghorrock, nextTicks, infection,
    copyTemple: copyStranglewoodTemple, spawnTempleKasonde,
    spawned: () => spawned,
    keys: { VARDORVIS_PROGRESS, STRANGLEWOOD_CITY_ENTERED, ATTR_VARDORVIS_AREA, ATTR },
  });
  // Kasonde's hideout defence (rsprox 1703, ticks 2096-2508); read by the hideout area above at run time.
  hideout = require("../dt2/Hideout.DesertTreasureII")(api, {
    I, syncNativeProgress, ghorrock, nextTicks, setStep: (p, value) => stranglewood.setStep(p, value),
    keys: { VARDORVIS_PROGRESS, ATTR_STRANGLEWOOD_HIDEOUT },
  });
  // The Lassar Undercity (rsprox 1703, 232200-310100); read by the Lassar handlers above at run time.
  const lassarCity = require("../dt2/Lassar.DesertTreasureII")(api, {
    LASSAR, setLassar, inChapter, has, talk, nextTicks, startRide, showChapterTitle, liftFade, statement, doubleItemStatement,
    markBossStarted: (p) => markBossStarted(p, "whisperer"), syncWhispererRemains, medallionOpen: whispererMedallionOpen,
    ensureKetla: ensureLassarKetla, finished: (p) => stage(p) >= S.COMPLETE,
    CISTERN_DRAIN: LASSAR_CISTERN_DRAIN_LOC, KETLA_WORKBENCH: LASSAR_KETLA_WORKBENCH,
  });
  // Read by the finale's handlers above at run time, after registration.
  const finale = require("../dt2/Finale.DesertTreasureII")(api, {
    I, N, S, PAGE, startTranscript,
    attrs: {
      FINAL_CELL_ACTIVE, FINAL_CELL_OPEN, FINAL_CELL_GEAR, FINAL_CELL_CHEST, FINAL_CELL_GATE_OPENED, FINAL_FIGURE_STARTED,
      FINAL_FIGURE_DEFEATED, FINAL_ROOM, FINAL_WIGHTS_STARTED, FINAL_WIGHTS_COMPLETE, FINAL_AFTERMATH_PROGRESS, REWARD_LAMP_USED,
    },
    quest: () => quest, spawned: () => spawned, stage, has, statement, itemStatement, talkAftermath, syncNativeProgress,
    inLastMedallionTrial, lastMedallion, lastMedallionUnclaimed, storeFinalCellGear, restoreFinalCellGear,
    spawnFinalFigure, dismissFinalFigure, enterVault, vaultSmith: (p) => p.getAttribute(ATTR_VAULT_SMITH),
    giveSmithLastMedallion, enterFinalRoom, spawnFinalActor, startFinalWights, setFinalAftermath, rewardFinalQuest,
  });
  // Read by the Scar handlers above at run time, after registration.
  const scarLive = require("../dt2/Scar.DesertTreasureII")(api, {
    has, setScarVarbit, enterScar, openAfterLanding, SCAR_VARBIT_SENT, SCAR_SHIP_BURNING: "desert-treasure-ii:scar-ship-burning",
  });
  api.registerNpcCombatMethodProvider([N.CRIMSON_SANGUISPHERA, N.RADIANT_SANGUISPHERA], scarLive.SanguispheraCombat, { singleton: false });
};
