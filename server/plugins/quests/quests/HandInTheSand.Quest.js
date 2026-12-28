/**
 * The Hand in the Sand (members).
 *
 * The words come from the "The Hand in the Sand" transcript page; this plugin
 * supplies the variant selector for Bert, the Guard Captain, Zavistic Rarve,
 * Sandy, Betty and Mazion, the prose-condition answers, the start hook, the
 * item hand-ins (sandy hand, beer, beer soaked hand, rotas, scroll, orb, head)
 * and the item-on-object/NPC actions (desk search, pickpocket, truth serum,
 * rose-tinted lens on the counter, orb activation), the Wizards' Guild bell and
 * the sandpit cutscene.
 *
 * Aligned with a whole revision 242 run (rsprox capture local 1002235; ticks in
 * docs/quests/hand-in-the-sand/README.md): stage values and the moment each is set,
 * the item and statement boxes, sounds, the question varbits 1528-1530, Sandy's
 * window varbit 1535 and the coffee mug's 1536, Zavistic's teleport to Betty and
 * the sandpit cutscene. The Wiki's words stay where the capture words a line
 * differently (the dump keeps them).
 *
 * Stages (varbit 1527 handsand_quest in varp 635 bits 0-8):
 * 10 investigate hand, 20 ask wizards, 30 Bert's hours, 40 visit Sandy, 50
 * confront Bert, 60 deliver scroll, 70 make serum, 80 distract Sandy, 90 drugged
 * coffee, 100 activate orb, 110 interrogate Sandy, 120 return orb, 130 gather
 * runes, 140 search Entrana, 150 return head, 160 complete.
 *
 * Shared: Zogre Flesh Eaters owns the same Wizards' Guild bell and Zavistic.
 * This quest claims the bell only on its Quest Helper bell steps and hands the
 * shared entry point over to Zogre while Zogre still needs it (the bell for
 * its evidence conversation, Zavistic for its evidence hand-in).
 * Bert's daily sand and his options for it are ArdougneBertSandDiary. The Wizards'
 * Guild shop unlock is not reproduced. Whether the door must be open for the lens is
 * not checked (Ours: the lens is always used from the doorway tile).
 */
const { onTheWay, taken } = require("../../world/Landing");
const CHATHEADS = require("../data/hand-in-the-sand-chatheads.json");

module.exports = function registerHandInTheSandQuest(api) {
  const { Animation, Graphic, Location, Skill, ItemIdentifiers, NpcIdentifiers, ObjectIdentifiers } = api.core;
  const { registerQuest, startTranscript, refreshQuestList } = require("../QuestRuntime");
  const { talkMaySetOff } = require("../../world/LastClick");
  const { createQuestScenes, holdSceneClicks } = require("../QuestScenes");
  const { ownsAnywhere } = require("../OwnedItems.Quests");
  const { createWizardsGuildBell } = require("../WizardsGuildBell");
  const { createTalkGuard, forced } = require("../handinthesand/Talk.HandInTheSand");

  const PAGE = "The Hand in the Sand";

  const ZAVISTIC_NPC_ID = NpcIdentifiers.ZAVISTIC_RARVE;
  const GUARD_CAPTAIN_NPC_ID = NpcIdentifiers.GUARD_CAPTAIN;
  const SANDY_NPC_IDS = new Set([NpcIdentifiers.SANDY, NpcIdentifiers.SANDY_2]);
  const MAZION_NPC_ID = NpcIdentifiers.MAZION;
  const BERT_NPC_IDS = new Set([NpcIdentifiers.BERT, NpcIdentifiers.BERT_2]);
  const BETTY_NPC_ID = NpcIdentifiers.BETTY;
  const BERT_SANDPIT_NPC_ID = 5382; // handsand_bert, the multinpc the capture's cutscene places

  const VARBIT_HAND_IN_THE_SAND = 1527; // handsand_quest: varp 635 bits 0-8
  /** handsand_question1-3: 1 from the start, 0 once that question has been asked (t7273, t8307, t8318, t8337). */
  const VARBIT_QUESTIONS = [1528, 1529, 1530];
  const VARBIT_TELEPORTED = 1531; // handsand_tele: varp 635 bit 12
  const VARBIT_SERUM = 1532; // handsand_serum: varp 635 bits 13-15
  /** handsand_sandy_multi: Sandy at his desk (0), looking out of the window (1, t8266), gone after the quest (2, t9032). */
  const VARBIT_SANDY = 1535;
  /** handsand_coffee_multi: Sandy's mug (0) or the bare table once he is arrested (1, t9032). */
  const VARBIT_COFFEE = 1536;
  const VARBIT_COUNTER = 1537; // handsand_counter_multi: varp 636 bits 9-10
  const SANDY_AT_DESK = 0;
  const SANDY_AT_WINDOW = 1;
  const SANDY_GONE = 2;
  const WGS_SEED_COUNTER_FROM = 250; // Fellowship.WhileGuthixSleeps owns 1537 here.
  const WGS_SEED_COUNTER_UNTIL = 280;
  const STAGE_INVESTIGATE_HAND = 10;
  const STAGE_ASK_WIZARDS = 20;
  const STAGE_BERT_HOURS = 30;
  const STAGE_VISIT_SANDY = 40;
  const STAGE_CONFRONT_BERT = 50;
  const STAGE_DELIVER_SCROLL = 60;
  const STAGE_MAKE_SERUM = 70;
  const STAGE_DISTRACT_SANDY = 80;
  const STAGE_DRUG_COFFEE = 90;
  const STAGE_ACTIVATE_ORB = 100;
  const STAGE_INTERROGATE_SANDY = 110;
  const STAGE_RETURN_ORB = 120;
  const STAGE_GATHER_RUNES = 130;
  const STAGE_SEARCH_ENTRANA = 140;
  const STAGE_RETURN_HEAD = 150;
  const STAGE_COMPLETE = 160;

  /** Zavistic's own page: what he says once Clarence is laid to rest, at the bell and in the guild (Wiki). */
  const ZAVISTIC_PAGE = "Zavistic Rarve";
  const ZAVISTIC_AFTER_QUEST = "standard-dialogue-after-hand-in-the-sand";

  // Zogre Flesh Eaters shares the Wizards' Guild bell and Zavistic Rarve with
  // this quest. Zogre's evidence conversation is only reachable through the
  // bell and its evidence hand-in only through Zavistic, so Hand hands over the
  // shared entry point that Zogre still needs (Zogre's handlers are registered
  // after Hand's, so an unhandled event falls through to them).
  const ZOGRE_KEY = "zogre_flesh_eaters";
  const ZOGRE_STAGE_ATTRIBUTE = "quest.zogre_flesh_eaters.stage";
  const ZOGRE_SEARCH_ATTRIBUTE = "quest.zogre_flesh_eaters.search";
  const ZOGRE_STARTED_STAGE = 2;
  const ZOGRE_EVIDENCE_STAGE = 4;
  const ZOGRE_EVIDENCE_PROGRESS = 4;
  /** Zavistic's Zogre option, which only a player who has started Zogre Flesh Eaters is offered (t7925, t7989). */
  const ZOGRE_OPTION = "I'm here about the sicks...err Zogres";
  const SANDY_PROBLEM_OPTION = "I have a rather sandy problem that I'd like to palm off on you.";

  const MORE_HELP_OPTION = "Can you help me more?";

  const START_HOOK = "quest:the-hand-in-the-sand:start";

  const SANDY_HAND = ItemIdentifiers.SANDY_HAND;
  const BEER_SOAKED_HAND = ItemIdentifiers.BEER_SOAKED_HAND;
  const BERTS_ROTA = ItemIdentifiers.BERTS_ROTA;
  const SANDYS_ROTA = ItemIdentifiers.SANDYS_ROTA;
  const MAGIC_SCROLL = ItemIdentifiers.A_MAGIC_SCROLL;
  const MAGICAL_ORB = ItemIdentifiers.MAGICAL_ORB;
  const MAGICAL_ORB_ACTIVE = ItemIdentifiers.MAGICAL_ORB_A_;
  const TRUTH_SERUM = ItemIdentifiers.TRUTH_SERUM;
  const BOTTLED_WATER = ItemIdentifiers.BOTTLED_WATER;
  const REDBERRY_JUICE = ItemIdentifiers.REDBERRY_JUICE;
  const PINK_DYE = ItemIdentifiers.PINK_DYE;
  const ROSE_TINTED_LENS = ItemIdentifiers.ROSE_TINTED_LENS;
  const WIZARDS_HEAD = ItemIdentifiers.WIZARDS_HEAD;
  const SAND = ItemIdentifiers.SAND;
  const BEER = ItemIdentifiers.BEER;
  const VIAL = ItemIdentifiers.VIAL;
  const REDBERRIES = ItemIdentifiers.REDBERRIES;
  const WHITE_BERRIES = ItemIdentifiers.WHITE_BERRIES;
  const LANTERN_LENS = ItemIdentifiers.LANTERN_LENS;
  const EARTH_RUNE = ItemIdentifiers.EARTH_RUNE;
  const BUCKET_OF_SAND = ItemIdentifiers.BUCKET_OF_SAND;
  const COINS = ItemIdentifiers.COINS;

  const SANDYS_DESK = ObjectIdentifiers.SANDYS_DESK; // 10805
  const SANDYS_COFFEE_MUG = ObjectIdentifiers.SANDYS_COFFEE_MUG; // 10807
  const BETTYS_COUNTER = ObjectIdentifiers.COUNTER_15; // 10813, Betty's counter
  const OUTDOOR_BELL = ObjectIdentifiers.BELL_2; // 6847, Wizards' Guild bell (shared with Zogre Flesh Eaters)

  const SERUM_UNSTARTED = 0;
  const SERUM_BOTTLE = 1;
  const SERUM_JUICE = 2;
  const SERUM_DYE = 3;
  const SERUM_LENS = 4;
  const SERUM_MADE = 5;
  const SERUM_FINISHED = 6;

  /** The capture's sounds (synth ids). */
  const SOUND = {
    VIAL_SHATTER: 1587, // handsand_vialshatter, the lens on the counter (t8118)
    DROP_HAND: 1588, // handsand_drop_hand, the hand in the Captain's beer (t7332)
    GULP: 1589, // handsand_gulp, the Captain's gulp of beer (t7316)
    ORB: 1590, // handsand_orb, rubbing the orb (t8280)
    SANDSWIRL: 1591, // handsand_sandswirl, the sandpit filling (t8616)
    SERUM: 1592, // handsand_serum, the serum in Sandy's coffee (t8276)
    DRIP_LIQUID: 2392, // drip_liquid, the dye on the lens (t8078)
    PUT_DOWN: 2739, // put_down, Betty's vial on her counter (t8104)
    TELEPORT: 200, // teleport_all, Zavistic sending the player to Betty (t8035)
  };
  /**
   * t8101-8104: the chat closes on Betty's last continue, and two ticks later she sets the vial down
   * (sequence 832), turned to (3016,3259), as the vial, its sound and its box come.
   */
  const BETTY_PLACES_VIAL = Object.freeze({ TICKS: 2, ANIM: 832, FACE: [3016, 3259] });
  const PICKPOCKET_ANIM = 881; // human_pickpocket, every attempt on Sandy (t7675-7683)
  /**
   * Zavistic's teleport (t8033-8037): he casts (human_castentangle) on the continue, the player human_shrink (delay 4)
   * with teleport_casting two ticks later, there two after that with the sequence cleared: human_shrink lasts 20016
   * client cycles and ends shrunk to nothing, so without the reset the player stays invisible at Betty's.
   * A countdown started from the continue runs in that tick's task pass, so each count is one more than the gap.
   */
  const ZAVISTIC_CAST_ANIM = 710;
  const TELEPORT_ANIM = 3041;
  const TELEPORT_ANIM_DELAY = 4;
  const TELEPORT_GFX = 111;
  const TELEPORT_GFX_HEIGHT = 92;
  const TELEPORT_CAST_TICKS = 3;
  const TELEPORT_LAND_TICKS = 5;
  const BETTYS_SHOP = [3014, 3259, 0];
  /**
   * The lens is used from Betty's open doorway (Wiki: "stand in the doorway while the door is open and shine your
   * lens at the counter"): the captures' players walk to (3016,3259) themselves and use it from there, three tiles from
   * the counter, turning to it (1002235 t8111-8118, 01698 t2803-2811). Ours: a use from elsewhere walks there first;
   * no recording uses it from another tile.
   */
  const BETTYS_DOORWAY = [3016, 3259, 0];

  // npc-dialogue:action / message step ids from the transcript.
  const HAND_GIVEN_MESSAGE = "0PC9qk";
  const BEER_GIVEN_MESSAGE = "cuuImx";
  const HAND_DELIVERED_MESSAGE = "xmk0Dj";
  const HAND_WAVED_MESSAGE = "2uHFMU";
  const HAND_HANDED_OVER_MESSAGE = "r5kpiT";
  const BERT_LOST_HAND_ACTION = "VVhA4L";
  const PICKPOCKET_RUMMAGE_MESSAGE = "miiMuf";
  const DESK_ROTA_MESSAGE = "BqwMgQ";
  const BERT_ROTA_ACTION = "PCAoQQ";
  const SCROLL_EXCHANGE_MESSAGE = "FaLLxx";
  const BETTY_TELEPORT_ACTION = "AkVFLg";
  const BETTY_VIAL_MESSAGE = "sB80ti";
  /**
   * Betty's standard dialogue after the quest, "Could I buy some more pink dye?": rsprox 226/01698.txt t2792 and
   * 230/02884.txt t7411 (normal worlds) take 20 coins and give the dye (6955) as the objectbox opens with it.
   */
  const PINK_DYE_SALE_MESSAGE = "cbITuD";
  const PINK_DYE_PRICE = 20;
  const LENS_COUNTER_MESSAGE = "qbH1_c";
  const SERUM_SAND_MESSAGE = "UUCsu7";
  const NEW_SERUM_MESSAGE = "zSmspN";
  const POUR_SERUM_MESSAGE = "WGVaaL";
  const JUICE_MESSAGE = "wXRNb8";
  const LENS_MADE_MESSAGE = "qPeefO";
  const ORB_ACTIVATED_MESSAGE = "s5YSQy";
  const ORB_FULL_MESSAGE = "OU4xhJ";
  const ORB_HANDED_MESSAGE = "qH5Grc";
  const CUTSCENE_START_ACTION = "m0RGEw";
  const CUTSCENE_FIRST_BOX = "ythkfh";
  const CUTSCENE_SECOND_BOX = "LYif21";
  const CUTSCENE_END_ACTION = "Fpv9k6"; // cutscene end; spends the 5 earth runes and the bucket of sand
  const MAZION_HEAD_MESSAGES = new Set(["cP49nl", "znrG1s"]);
  const SHOW_HEAD_MESSAGE = "98WmUL";
  const COMPLETE_ACTION_ID = "q_UjQ0";
  const LOST_ROTA_CONDITION_ID = "SAfkA5";
  const LOST_ORB_RETURN_CONDITION_ID = "4j2GjS";

  /**
   * How each of the page's boxes shows: the Wiki's tbox with a picture is an item box with that item, one without it
   * a statement box, as the capture sends them (objectbox 193 / messagebox 229). Steps not listed stay chat messages
   * (the Wiki's {{Mes}}).
   */
  const ITEM_BOXES = new Map([
    [HAND_GIVEN_MESSAGE, SANDY_HAND],
    [BEER_GIVEN_MESSAGE, BEER],
    [HAND_DELIVERED_MESSAGE, BEER_SOAKED_HAND],
    [HAND_WAVED_MESSAGE, BEER_SOAKED_HAND],
    [HAND_HANDED_OVER_MESSAGE, BEER_SOAKED_HAND],
    [SCROLL_EXCHANGE_MESSAGE, MAGICAL_ORB],
    [LENS_MADE_MESSAGE, ROSE_TINTED_LENS],
    [BETTY_VIAL_MESSAGE, VIAL],
    [PINK_DYE_SALE_MESSAGE, PINK_DYE],
    [LENS_COUNTER_MESSAGE, TRUTH_SERUM],
    [SERUM_SAND_MESSAGE, SAND],
    [NEW_SERUM_MESSAGE, TRUTH_SERUM],
    [ORB_ACTIVATED_MESSAGE, MAGICAL_ORB],
    [ORB_FULL_MESSAGE, MAGICAL_ORB_ACTIVE],
    ["cP49nl", WIZARDS_HEAD],
    ["znrG1s", WIZARDS_HEAD],
    [SHOW_HEAD_MESSAGE, WIZARDS_HEAD],
  ]);
  const STATEMENT_BOXES = new Set([
    "HHCuF1", // Maybe you should have the hand with you...
    "CkawR8", // Sand seems very keen to get you out of the office...
    "Rq6Z7E", "te5RH8", // I'd better make room in my inventory first!
    "SarqV0", PICKPOCKET_RUMMAGE_MESSAGE, "som7PD", // the pickpocket
    DESK_ROTA_MESSAGE, "GzkKaP", "wV3HcB", // the desk and the rota
    "DXb6tV", // Perhaps you should let Betty do that...
    "vx3z33", "yrfYrF", POUR_SERUM_MESSAGE, // the coffee mug
    "poy78n", "Xfq4oa", // Sandy without the orb / before every question
    ORB_HANDED_MESSAGE,
    CUTSCENE_FIRST_BOX, CUTSCENE_SECOND_BOX,
  ]);
  /** The boxes and the message live words differently from the Wiki's transcript, as the recordings have them. */
  const LIVE_WORDS = new Map([
    [JUICE_MESSAGE, "Now you just need to add white berries to make the pink dye."],
    [LENS_MADE_MESSAGE, "You use your dye to make a rose-tinted lens."],
    [LENS_COUNTER_MESSAGE, "As you focus the light on the vial and Betty pours the potion in, the lens heats up and shatters. After a few seconds Betty hands you the vial of Truth Serum."],
    [SERUM_SAND_MESSAGE, "You hand the sand over and watch Betty sprinkle it in the serum, it fizzes."],
    [PICKPOCKET_RUMMAGE_MESSAGE, "You rummage around in Sandy's pockets....."],
    [POUR_SERUM_MESSAGE, "You pour the serum into Sandy's coffee, then a little while later watch him drink it."],
    [ORB_FULL_MESSAGE, "Sandy has told you all he knows. The magical scrying orb is full and needs to be returned to the Wizard in Yanille."],
    [CUTSCENE_FIRST_BOX, "The Wizard chants and your attention is taken to the sandpit where Bert found the hand."],
  ]);
  /** Betty's second option: the Wiki's words -> live's (t8045, t8121). */
  const BETTYS_SHOP_OPTION = "Talk to Betty about her shop.";
  const BETTYS_OTHER_OPTION = "Talk to Betty about other matters.";
  /** Ours: that option goes on with her standard page; the transcript marks it as outside the quest and no recording picks it. */
  const BETTYS_OWN_TALK = Object.freeze({ page: "Betty", variant: "standard-dialogue" });
  const BETTYS_OWN_TALK_STEP = Object.freeze({ type: "action", action: "talk", text: "Betty's own talk", id: "hand-in-the-sand:betty-other-matters" });
  /** Sounds a box plays as it opens. */
  const BOX_SOUNDS = new Map([
    [HAND_DELIVERED_MESSAGE, SOUND.DROP_HAND],
    [LENS_MADE_MESSAGE, SOUND.DRIP_LIQUID],
    [LENS_COUNTER_MESSAGE, SOUND.VIAL_SHATTER],
    [POUR_SERUM_MESSAGE, SOUND.SERUM],
    [ORB_ACTIVATED_MESSAGE, SOUND.ORB],
  ]);

  /**
   * The sandpit cutscene (t8593-8638): the screen fades from the "Watch and learn..." continue, the player stands in a
   * copy of the sandpit three ticks later with Bert and the camera on the pit, the first box at 12; seven ticks after
   * it is continued the sand swirls and Bert cries; the second box two ticks on; eight ticks after that continue it fades
   * back to the tile the player left (2598,3086; another recording's (2597,3085)), Zavistic where he stood, and
   * three later the runes and bucket are spent and he speaks.
   */
  const SANDPIT = Object.freeze({ sourceChunk: [316, 386], size: 4 });
  const SANDPIT_BOUNDS = [[2528, 2559, 3088, 3119, 0]];
  // Each count starts on a continue, whose countdown runs in that tick's task pass: one more than the capture's gap.
  const CUTSCENE = Object.freeze({
    ENTER_TICKS: 4,
    BERT_TICKS: 6,
    FADE_IN_TICKS: 10,
    FIRST_BOX_TICKS: 13,
    SAND_AFTER_FIRST_BOX: 8,
    BERT_WALK_AFTER_FIRST_BOX: 1,
    BERT_FACE_AFTER_FIRST_BOX: 6,
    FADE_OUT_AFTER_SECOND_BOX: 9,
    RETURN_AFTER_SECOND_BOX: 11,
    LINE_AFTER_SECOND_BOX: 14,
  });
  const CUTSCENE_AT = [2536, 3109, 0];
  const CUTSCENE_BERT = [2546, 3099, 0];
  /**
   * t8610-8614: Bert walks to the pit's edge from the tick after the first box's continue, north-west, west, west,
   * north-west, and turns to the pit a tick after he arrives.
   */
  const CUTSCENE_BERT_WALK = [[2545, 3100, 0], [2543, 3100, 0], [2542, 3101, 0]];
  const CUTSCENE_BERT_FACE = [2542, 3102, 0];
  const CUTSCENE_CAMERA = { move: [2536, 3109, 850], look: [2544, 3102, 25], rates: { rate: 100, rate2: 100 } };
  const SANDPIT_LOC = [2542, 3103, 0];
  const SAND_MAGIC_ANIM = 3037; // handsand_sand_magic
  const BERT_CRYING_ANIM = 2702; // prisoner_ready_crying
  const CUTSCENE_JINGLE_LENGTH_MS = 21102; // rev 242, 2ac658b7 t8596
  const CUTSCENE_JINGLE = 114; // "handsand cutscene"
  const SCENE_EXIT_ATTRIBUTE = "hand-in-the-sand:scene-exit";
  const COMPLETION_JINGLE = 152; // "quest complete 1" (t9032)

  /**
   * Ours: neither the Wiki nor the capture gives a rate for a pickpocket on Sandy (the Wiki: "may take multiple
   * attempts"; the capture: two misses in four) or for the distraction (the Wiki: "no guaranteed one").
   */
  const PICKPOCKET_SUCCESS_CHANCE = 0.5;
  const DISTRACTION_SUCCESS_CHANCE = 0.5;

  const SERUM_ATTRIBUTE = "quest.hand_in_the_sand.serum";
  const COUNTER_ATTRIBUTE = "quest.hand_in_the_sand.counter";
  const TELEPORTED_ATTRIBUTE = "hand-in-the-sand:teleported-to-betty";
  const QUESTION_ATTRIBUTES = [
    "quest.hand_in_the_sand.question1",
    "quest.hand_in_the_sand.question2",
    "quest.hand_in_the_sand.question3",
  ];
  const QUESTION_OPTIONS = new Map([
    ["Why is Bert's rota different from the original?", 0],
    ["Why doesn't Bert remember the change in his hours?", 1],
    ["What happened to the wizard?", 2],
  ]);

  let quest;
  const bell = createWizardsGuildBell(api);
  const Scenes = createQuestScenes(api, { recoveryAttribute: SCENE_EXIT_ATTRIBUTE, onEnd: sceneEnded });
  /** The players whose Zavistic conversation came from the bell, for the page's bell and guild conditions. */
  const atTheBell = new WeakSet();
  /** This attempt's pickpocket and distraction rolls, answered by both of the page's outcome conditions. */
  const pickpocketRolls = new WeakMap();
  const distractionRolls = new WeakMap();
  /** The sandpit scene each player is in: its copy, its Bert, the talk that plays it and that talk's chatbox owner. */
  const cutscenes = new Map();
  /** The players Zavistic is sending to Betty, from his cast to their landing: whether each has begun to shrink. */
  const casting = new WeakMap();
  /** The scene of a player back at the bell, until Zavistic's next line: a click before it would keep the line from coming. */
  const awaitingZavistic = new WeakMap();
  /** Betty's talk as it goes over to the owner its vial's box plays under (awaitVial). */
  const vialWaits = new WeakMap();
  const Talk = createTalkGuard({ pages: new Set([PAGE, "Betty", ZAVISTIC_PAGE]), inScene: (player) => cutscenes.has(player) });

  const held = (player, itemId) => player.getInventory().getAmount(itemId) > 0;

  /** Whether the player still has one of these anywhere (carried, banked, in a grave...): only a lost item is replaced. */
  const owns = (player, ...itemIds) => itemIds.some((itemId) => ownsAnywhere(api, player, itemId));
  /** The hand as the player should have it by now: dry from Bert, soaked once the Captain dropped it in his beer. */
  const ownsTheHand = (player) => (quest.getStage(player) >= STAGE_ASK_WIZARDS ? owns(player, BEER_SOAKED_HAND) : owns(player, SANDY_HAND, BEER_SOAKED_HAND));

  const hasSandpitItems = (player) => player.getInventory().getAmount(EARTH_RUNE) >= 5 && held(player, BUCKET_OF_SAND);

  function freeSlots(player) {
    const inventory = player.getInventory();
    return typeof inventory.getFreeSlots === "function"
      ? inventory.getFreeSlots()
      : inventory.isFull()
        ? 0
        : 28;
  }

  function sound(player, id) {
    player.getPacketSender().sendSound(id, 1, 0);
  }

  function serumLevel(player) {
    return Number(player.getAttribute(SERUM_ATTRIBUTE)) || SERUM_UNSTARTED;
  }

  /**
   * During the quest the serum only goes forward: a second bottle's worth of juice, dye or lens doesn't undo a step already
   * made. After it live writes the step again: a lens made for While Guthix Sleeps takes varbit 1532 from 6 back to 4
   * (rsprox.net 1698 t2800).
   */
  function setSerum(player, value) {
    if (serumLevel(player) >= value && !quest.isComplete(player)) return;
    player.setAttribute(SERUM_ATTRIBUTE, value);
    player.getPacketSender().sendVarbit(VARBIT_SERUM, value);
  }

  function syncCounter(player) {
    // WGS's fellowship owns this same counter while enriching its seed.
    const request = { player, key: "while_guthix_sleeps", stage: null };
    api.emitCustomEvent("quest:get-stage", request);
    const stage = request.stage ?? Number(player.getAttribute("quest.while_guthix_sleeps.stage") ?? 0);
    if (stage >= WGS_SEED_COUNTER_FROM && stage < WGS_SEED_COUNTER_UNTIL) return;
    player.getPacketSender().sendVarbit(VARBIT_COUNTER, player.getAttribute(COUNTER_ATTRIBUTE) === true ? 1 : 0);
  }

  function setCounter(player, placed) {
    player.setAttribute(COUNTER_ATTRIBUTE, placed);
    syncCounter(player);
  }

  /** Sandy and his mug follow the stage: at the window while the serum goes in, gone with the mug once he is arrested. */
  function sandyState(stage) {
    if (stage >= STAGE_COMPLETE) return SANDY_GONE;
    return stage === STAGE_DRUG_COFFEE ? SANDY_AT_WINDOW : SANDY_AT_DESK;
  }

  function syncSandy(player, stage = quest.getStage(player)) {
    const sender = player.getPacketSender();
    sender.sendVarbit(VARBIT_SANDY, sandyState(stage));
    sender.sendVarbit(VARBIT_COFFEE, stage >= STAGE_COMPLETE ? 1 : 0);
  }

  function syncQuestions(player) {
    const sender = player.getPacketSender();
    QUESTION_ATTRIBUTES.forEach((attribute, index) => {
      sender.sendVarbit(VARBIT_QUESTIONS[index], player.getAttribute(attribute) === true ? 1 : 0);
    });
  }

  function syncAuxiliaries({ player }) {
    const sender = player.getPacketSender();
    sender.sendVarbit(VARBIT_SERUM, serumLevel(player));
    sender.sendVarbit(VARBIT_TELEPORTED, Number(player.getAttribute(TELEPORTED_ATTRIBUTE)) === 1 ? 1 : 0);
    syncCounter(player);
    syncQuestions(player);
    syncSandy(player);
  }

  function allQuestionsAsked(player) {
    return QUESTION_ATTRIBUTES.every((attribute) => player.getAttribute(attribute) === false);
  }

  /** `open`: the question is still to ask (true from the start, false once asked), with its varbit. */
  function setQuestion(player, index, open) {
    player.setAttribute(QUESTION_ATTRIBUTES[index], open);
    player.getPacketSender().sendVarbit(VARBIT_QUESTIONS[index], open ? 1 : 0);
  }

  /** Zogre's own quest state, read the way Zogre reads this quest's stage. */
  function zogreQuestState(player) {
    const stage = Number(player.getAttribute(ZOGRE_STAGE_ATTRIBUTE)) || 0;
    return {
      progress: Number(player.getAttribute(ZOGRE_SEARCH_ATTRIBUTE)) || 0,
      started: stage >= ZOGRE_STARTED_STAGE && stage < ZOGRE_EVIDENCE_STAGE,
    };
  }

  function zogre(player, question) {
    const request = { player, key: ZOGRE_KEY };
    api.emitCustomEvent(question, request);
    return request;
  }

  const zogreStarted = (player) => zogre(player, "quest:is-started").started === true;
  const zogreComplete = (player) => zogre(player, "quest:is-complete").complete === true;

  /** Zogre still has to show its evidence to Zavistic: only the bell does that. */
  function zogreNeedsTheBell(player) {
    const state = zogreQuestState(player);
    return state.started && state.progress < ZOGRE_EVIDENCE_PROGRESS;
  }

  /** Zogre has the evidence and still owes Zavistic the hand-in: only the guild talk does that. */
  function zogreNeedsZavistic(player) {
    const state = zogreQuestState(player);
    return state.started && state.progress >= ZOGRE_EVIDENCE_PROGRESS;
  }

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>Bert the sandpit worker in Yanille asked me to</str>",
        "<str>investigate the hand he found in the sand.</str>",
        "<str>I tracked down Clarence's murderer, the sand</str>",
        "<str>merchant Sandy, and had the sandpit refilled.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    const lines = [];
    if (stage <= 0) {
      return [
        "I can start this quest by speaking to <col=800000>Bert</col> in",
        "<col=800000>Yanille</col>, in the house near the <col=800000>Sandpit</col>.",
        "",
        "Before I begin I will need to:",
        "Have level 17 <col=800000>Thieving</col>.",
        "Have level 49 <col=800000>Crafting</col>.",
      ];
    }
    lines.push("<str>Bert the sandpit worker in Yanille asked me to</str>");
    lines.push("<str>investigate the hand he found in the sand.</str>");
    if (stage >= STAGE_INVESTIGATE_HAND && stage < STAGE_ASK_WIZARDS) {
      lines.push("I should show the hand to the <col=800000>Guard Captain</col>");
      lines.push("in the <col=800000>Dragon Inn</col> south of the sandpit, with a beer.");
    }
    if (stage >= STAGE_ASK_WIZARDS) {
      lines.push("<str>I have spoken to the Guard Captain.</str>");
    }
    if (stage >= STAGE_ASK_WIZARDS && stage < STAGE_BERT_HOURS) {
      lines.push("I need to see if the <col=800000>Wizards</col> in the guild in");
      lines.push("<col=800000>Yanille</col> know anything about the hand.");
    }
    if (stage >= STAGE_BERT_HOURS) {
      lines.push("<str>I have shown the hand to the Wizards in Yanille.</str>");
    }
    if (stage >= STAGE_BERT_HOURS && stage < STAGE_VISIT_SANDY) {
      lines.push("Find out why <col=800000>Bert's</col> hours have changed.");
    }
    if (stage >= STAGE_VISIT_SANDY) {
      lines.push("<str>I have Bert's copy of the rota.</str>");
    }
    if (stage >= STAGE_VISIT_SANDY && stage < STAGE_CONFRONT_BERT) {
      lines.push("I should ask <col=800000>Sandy</col> at the Sand Corp offices");
      lines.push("in <col=800000>Brimhaven</col> about Bert's rota.");
    }
    if (stage >= STAGE_CONFRONT_BERT) {
      lines.push("<str>I have Sandy's copy of the rota.</str>");
    }
    if (stage >= STAGE_CONFRONT_BERT && stage < STAGE_DELIVER_SCROLL) {
      lines.push("Show <col=800000>Bert</col> the changes in his hours.");
    }
    if (stage >= STAGE_DELIVER_SCROLL && stage < STAGE_MAKE_SERUM) {
      lines.push("Ring the bell at the <col=800000>Wizard Guild</col> in Yanille and");
      lines.push("give the scroll to <col=800000>Zavistic Rarve</col>.");
    }
    if (stage >= STAGE_MAKE_SERUM) {
      lines.push("<str>I have taken the scroll to Zavistic Rarve.</str>");
    }
    if (stage >= STAGE_MAKE_SERUM && stage < STAGE_DISTRACT_SANDY) {
      const serum = serumLevel(player);
      lines.push("<col=800000>Betty</col> in <col=800000>Port Sarim</col> is helping me make a");
      lines.push("<col=800000>Truth Serum</col> to use on Sandy:");
      lines.push(serum >= SERUM_DYE ? "<str>I have made the pink dye.</str>" : "I need to make some redberry juice and pink dye.");
      lines.push(serum >= SERUM_LENS ? "<str>I have made the rose tinted lens.</str>" : "I need to make a rose tinted lens.");
      lines.push(serum >= SERUM_MADE ? "<str>I have the truth serum.</str>" : "I need to focus the lens on Betty's counter.");
      lines.push(serum >= SERUM_FINISHED ? "<str>I have added the sand to the serum.</str>" : "I need something personal from Sandy to finish it.");
    }
    if (stage >= STAGE_DISTRACT_SANDY && stage < STAGE_DRUG_COFFEE) {
      lines.push("Find a way to make <col=800000>Sandy</col> drink the <col=800000>Truth Serum</col>.");
    }
    if (stage >= STAGE_DRUG_COFFEE) {
      lines.push("<str>I have distracted Sandy successfully.</str>");
    }
    if (stage >= STAGE_DRUG_COFFEE && stage < STAGE_ACTIVATE_ORB) {
      lines.push("I should pour the serum into <col=800000>Sandy's coffee</col>.");
    }
    if (stage >= STAGE_ACTIVATE_ORB) {
      lines.push("<str>I have drugged Sandy's coffee.</str>");
    }
    if (stage >= STAGE_ACTIVATE_ORB && stage < STAGE_INTERROGATE_SANDY) {
      lines.push("I must activate the <col=800000>magical scrying orb</col> and then");
      lines.push("question Sandy about the hand.");
    }
    if (stage >= STAGE_INTERROGATE_SANDY) {
      lines.push("<str>I have activated the magical scrying orb.</str>");
    }
    if (stage >= STAGE_INTERROGATE_SANDY && stage < STAGE_RETURN_ORB) {
      lines.push("Ask <col=800000>Sandy</col> about the <col=800000>Hand in the Sand</col>.");
    }
    if (stage >= STAGE_RETURN_ORB) {
      lines.push("<str>I have interrogated Sandy.</str>");
    }
    if (stage >= STAGE_RETURN_ORB && stage < STAGE_GATHER_RUNES) {
      lines.push("Return the information to <col=800000>Zavistic Rarve</col> in the");
      lines.push("<col=800000>Yanille</col> wizard guild.");
    }
    if (stage >= STAGE_GATHER_RUNES) {
      lines.push("<str>I have returned the information from the orb.</str>");
    }
    if (stage >= STAGE_GATHER_RUNES && stage < STAGE_SEARCH_ENTRANA) {
      lines.push("Bring <col=800000>Zavistic</col> 5 <col=800000>earth runes</col> and a");
      lines.push("<col=800000>bucket of sand</col>.");
    }
    if (stage >= STAGE_SEARCH_ENTRANA) {
      lines.push("<str>The sandpit has been enchanted.</str>");
    }
    if (stage >= STAGE_SEARCH_ENTRANA && stage < STAGE_RETURN_HEAD) {
      lines.push("Visit the <col=800000>Entrana sandpit</col> and return any other");
      lines.push("wizard parts.");
    }
    if (stage >= STAGE_RETURN_HEAD) {
      lines.push("<str>I have retrieved the head of a wizard.</str>");
    }
    if (stage >= STAGE_RETURN_HEAD && stage < STAGE_COMPLETE) {
      lines.push("Return the <col=800000>wizard's head</col> to <col=800000>Zavistic Rarve</col>.");
    }
    return lines;
  }

  function grantReward(player) {
    player.getSkillManager().addExperiences(Skill.CRAFTING, 9000);
    player.getSkillManager().addExperiences(Skill.THIEVING, 1000);
  }

  // ==========================================================================
  // Dialogue variant selection
  // ==========================================================================

  function bertVariant(player) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_COMPLETE) return null;
    if (stage >= STAGE_DELIVER_SCROLL) return "returning-to-bert-with-his-original-rota-talking-afterwards";
    if (stage >= STAGE_CONFRONT_BERT) {
      // Ours: he asks after Sandy again until both rotas are with the player, and copies his own again.
      return held(player, SANDYS_ROTA) && held(player, BERTS_ROTA)
        ? "returning-to-bert-with-his-original-rota"
        : "getting-bert-s-rota-talking-to-bert-afterwards";
    }
    if (stage >= STAGE_VISIT_SANDY) return "getting-bert-s-rota-talking-to-bert-afterwards";
    if (stage >= STAGE_BERT_HOURS) return "getting-bert-s-rota";
    if (stage >= STAGE_ASK_WIZARDS) return "talking-to-guard-captain-talking-to-bert-afterwards";
    if (stage >= STAGE_INVESTIGATE_HAND) {
      return owns(player, SANDY_HAND)
        ? "talking-to-bert-talking-to-bert-again"
        : "talking-to-guard-captain-talking-to-bert-afterwards";
    }
    return "talking-to-bert";
  }

  function guardCaptainVariant(player) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_COMPLETE) return null;
    if (stage >= STAGE_BERT_HOURS) return "talking-to-zavistic-rarve-talking-to-guard-captain-afterwards";
    if (stage >= STAGE_ASK_WIZARDS) {
      return owns(player, BEER_SOAKED_HAND)
        ? "talking-to-zavistic-rarve-talking-to-guard-captain-afterwards"
        : "talking-to-guard-captain-reclaiming-the-beer-soaked-hand-from-the-captain";
    }
    if (stage >= STAGE_INVESTIGATE_HAND) {
      return held(player, BEER) && held(player, SANDY_HAND)
        ? "talking-to-guard-captain-talking-again-with-a-beer"
        : "talking-to-guard-captain";
    }
    return null;
  }

  function sandyVariant(player) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_COMPLETE) return null;
    if (stage === STAGE_VISIT_SANDY) {
      return owns(player, SANDYS_ROTA)
        ? "getting-sandy-s-rota-talking-to-sandy-with-sandy-s-rota-in-the-inventory"
        : "getting-sandy-s-rota-talking-to-sandy";
    }
    if (stage === STAGE_CONFRONT_BERT) {
      return owns(player, SANDYS_ROTA)
        ? "getting-sandy-s-rota-talking-to-sandy-with-sandy-s-rota-in-the-inventory"
        : null;
    }
    if (stage === STAGE_DISTRACT_SANDY) return "the-truth-serum-distracting-sandy";
    if (stage >= STAGE_INTERROGATE_SANDY && stage < STAGE_RETURN_ORB) {
      return "the-truth-serum-talking-to-sandy-afterwards";
    }
    if (stage >= STAGE_MAKE_SERUM) return "the-truth-serum-talking-to-sandy-again";
    return null;
  }

  /** This quest's Zavistic transcript for the player's stage. */
  function handZavisticVariant(player) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_COMPLETE) return null;
    if (stage >= STAGE_RETURN_HEAD) {
      return held(player, WIZARDS_HEAD)
        ? "checking-the-entrana-sandpit-if-the-player-has-checked-the-entrana-sandpit"
        : "checking-the-entrana-sandpit-if-the-player-has-not-checked-the-entrana-sandpit";
    }
    if (stage >= STAGE_SEARCH_ENTRANA) {
      return "checking-the-entrana-sandpit-if-the-player-has-not-checked-the-entrana-sandpit";
    }
    if (stage >= STAGE_GATHER_RUNES) {
      return "returning-back-to-zavistic-with-the-magical-orb-talking-to-zavistic-rarve-again";
    }
    if (stage >= STAGE_RETURN_ORB) return "returning-back-to-zavistic-with-the-magical-orb";
    if (stage >= STAGE_INTERROGATE_SANDY) {
      return "returning-back-to-zavistic-talking-to-zavistic-again";
    }
    if (stage >= STAGE_DISTRACT_SANDY) {
      // Wiki: he replaces a lost orb during the quest; only this talk asks him for it.
      return owns(player, MAGICAL_ORB, MAGICAL_ORB_ACTIVE)
        ? "talking-to-betty-talking-to-zavistic-rarve-again"
        : "returning-back-to-zavistic-talking-to-zavistic-again";
    }
    if (stage >= STAGE_MAKE_SERUM) return "returning-back-to-zavistic-talking-to-zavistic-again";
    if (stage >= STAGE_DELIVER_SCROLL) return "returning-back-to-zavistic";
    if (stage >= STAGE_BERT_HOURS) return "talking-to-zavistic-rarve-talking-to-zavistic-afterwards";
    if (stage >= STAGE_ASK_WIZARDS) return "talking-to-zavistic-rarve";
    return null;
  }

  /** The quest is done and Zogre Flesh Eaters isn't under way, whose talks with him are its own. */
  function zavisticIsGrateful(player) {
    return quest.getStage(player) >= STAGE_COMPLETE && (!zogreStarted(player) || zogreComplete(player));
  }

  /** Zavistic inside the guild; Zogre keeps the wizard while it owes him the evidence. */
  function zavisticVariant(player) {
    if (zogreNeedsZavistic(player)) return null;
    if (zavisticIsGrateful(player)) return { page: ZAVISTIC_PAGE, variant: ZAVISTIC_AFTER_QUEST };
    const variant = handZavisticVariant(player);
    if (variant) atTheBell.delete(player);
    return variant;
  }

  function bettyVariant(player) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_COMPLETE) return null;
    if (stage >= STAGE_ACTIVATE_ORB) return "the-truth-serum-returning-to-betty";
    if (stage >= STAGE_DISTRACT_SANDY) return "talking-to-betty-talking-to-betty-again";
    if (stage >= STAGE_MAKE_SERUM) {
      const serum = serumLevel(player);
      if (serum >= SERUM_FINISHED) return "talking-to-betty-talking-to-betty-again";
      if (serum >= SERUM_MADE) return "talking-to-betty-talking-to-betty-afterwards";
      // Ours: with the bottle and all that is made from it gone, she asks for a vial again; nothing else gives one.
      if (serum >= SERUM_BOTTLE && !owns(player, BOTTLED_WATER, REDBERRY_JUICE, PINK_DYE, ROSE_TINTED_LENS)) return "talking-to-betty";
      if (serum >= SERUM_LENS) {
        return held(player, ROSE_TINTED_LENS)
          ? "talking-to-betty-talking-to-betty-with-the-lens"
          : "talking-to-betty-talking-to-betty-without-the-rose-tinted-lens";
      }
      if (serum >= SERUM_BOTTLE) {
        return "talking-to-betty-talking-to-betty-without-the-rose-tinted-lens";
      }
      return "talking-to-betty";
    }
    return null;
  }

  /**
   * "hand-in-the-sand:betty-page" { player, variant }: the Hand in the Sand page Betty speaks now, or null. Another quest
   * that also has Betty pages (Ethically Acquired Antiquities loads first) yields to it while this one applies.
   */
  function answerBettyPage(request) {
    if (request?.player) request.variant = bettyVariant(request.player);
  }

  function mazionVariant(player) {
    const stage = quest.getStage(player);
    if (stage === STAGE_RETURN_HEAD) {
      return owns(player, WIZARDS_HEAD)
        ? "checking-the-entrana-sandpit-talking-to-mazion-talking-to-mazion-with-the-head"
        : "checking-the-entrana-sandpit-talking-to-mazion-reclaiming-the-wizard-s-head";
    }
    if (stage === STAGE_SEARCH_ENTRANA) return "checking-the-entrana-sandpit-talking-to-mazion";
    return null;
  }

  function selectVariant({ npcId, player }) {
    if (BERT_NPC_IDS.has(npcId)) return bertVariant(player);
    if (npcId === GUARD_CAPTAIN_NPC_ID) return guardCaptainVariant(player);
    if (SANDY_NPC_IDS.has(npcId)) return sandyVariant(player);
    if (npcId === ZAVISTIC_NPC_ID) return zavisticVariant(player);
    if (npcId === BETTY_NPC_ID) return bettyVariant(player);
    if (npcId === MAZION_NPC_ID) return mazionVariant(player);
    return null;
  }

  // ==========================================================================
  // Prose conditions
  // ==========================================================================

  /** Answers the page's prose conditions, scoped to the NPCs that speak it. */
  function answerCondition({ npcId, player, text }) {
    if (
      !BERT_NPC_IDS.has(npcId) &&
      npcId !== GUARD_CAPTAIN_NPC_ID &&
      !SANDY_NPC_IDS.has(npcId) &&
      npcId !== ZAVISTIC_NPC_ID &&
      npcId !== BETTY_NPC_ID &&
      npcId !== MAZION_NPC_ID
    ) {
      return null;
    }
    const value = String(text).toLowerCase().replace(/[‘’]/g, "'");
    const has = (itemId) => held(player, itemId);
    const coins = player.getInventory().getAmount(COINS);
    // Her standard page's "Could I buy some more pink dye?" (Transcript:Betty: "After The Hand in the Sand:").
    if (npcId === BETTY_NPC_ID && value.includes("after the hand in the sand")) return quest.getStage(player) >= STAGE_COMPLETE;
    if (value.includes("has 20 coins and open inventory space")) {
      return coins >= PINK_DYE_PRICE && freeSlots(player) >= 1;
    }
    if (value.includes("doesn't have 20 coins")) return coins < PINK_DYE_PRICE;
    if (value.includes("inventory space")) return freeSlots(player) < 1;
    if (value.includes("speaking to zavistic rarve via the bell")) return atTheBell.has(player);
    if (value.includes("speaking to zavistic rarve inside the guild")) return !atTheBell.has(player);
    if (value.includes("has not completed zogre flesh eaters")) return !zogreComplete(player);
    if (value.includes("completed zogre flesh eaters")) return zogreComplete(player);
    if (value.includes("does not have the beer soaked hand")) return !has(BEER_SOAKED_HAND);
    if (value.includes("has the beer soaked hand")) return has(BEER_SOAKED_HAND);
    if (value.includes("lost the sandy hand")) return !ownsTheHand(player);
    if (value.includes("lost the rota")) return !owns(player, BERTS_ROTA);
    if (value.includes("does not have sandy's rota")) return !owns(player, SANDYS_ROTA);
    if (value.includes("already has sandy's rota")) return owns(player, SANDYS_ROTA);
    if (value.includes("pickpocket attempt fails")) return !pickpocketSucceeds(player);
    if (value.includes("pickpocket attempt succeeds")) return pickpocketSucceeds(player);
    if (value.includes("has lost the magical orb")) {
      return !owns(player, MAGICAL_ORB, MAGICAL_ORB_ACTIVE);
    }
    if (value.includes("does not have a vial with them")) return !has(VIAL);
    if (value.includes("has a vial with them")) return has(VIAL);
    if (value.includes("doesn't have an empty vial")) return !has(VIAL);
    if (value.includes("doesn't have the sand")) return !has(SAND);
    if (value.includes("lost the truth serum")) return !owns(player, TRUTH_SERUM);
    if (value.includes("truth serum isn't complete")) return serumLevel(player) < SERUM_FINISHED;
    if (value.includes("sandy has not been distracted")) {
      return quest.getStage(player) < STAGE_DRUG_COFFEE;
    }
    if (value.includes("sandy has been distracted")) {
      return quest.getStage(player) >= STAGE_DRUG_COFFEE;
    }
    if (value.includes("distracting sandy succeeds")) return distractionSucceeds(player);
    if (value.includes("distracting sandy fails")) return !distractionSucceeds(player);
    if (value.includes("magical orb is not activated")) return !has(MAGICAL_ORB_ACTIVE);
    if (value.includes("magical orb is activated")) return has(MAGICAL_ORB_ACTIVE);
    if (value.includes("all the available questions have not been asked")) {
      return !allQuestionsAsked(player);
    }
    if (value.includes("not all questions have been asked")) return !allQuestionsAsked(player);
    if (value.includes("all questions have been asked")) return allQuestionsAsked(player);
    if (value.includes("orb is lost or isn't in the player's inventory")) {
      return !has(MAGICAL_ORB_ACTIVE);
    }
    if (value.includes("with the orb in hand")) return has(MAGICAL_ORB_ACTIVE);
    if (value.includes("doesn't have the required items")) {
      return !hasSandpitItems(player);
    }
    return null;
  }

  /** One roll per pickpocket attempt, read by both of the page's outcome conditions. */
  function pickpocketSucceeds(player) {
    if (!pickpocketRolls.has(player)) pickpocketRolls.set(player, Math.random() < PICKPOCKET_SUCCESS_CHANCE);
    return pickpocketRolls.get(player);
  }

  /** One roll per tall tale, read by both of its outcome conditions. */
  function distractionSucceeds(player) {
    if (!distractionRolls.has(player)) distractionRolls.set(player, Math.random() < DISTRACTION_SUCCESS_CHANCE);
    return distractionRolls.get(player);
  }

  // ==========================================================================
  // Dialogue hooks / actions
  // ==========================================================================

  /** 17 Thieving and 49 Crafting of the player's own (Wiki: neither is boostable), checked on Bert's "Yes."; the stage itself comes with the hand. */
  function meetsRequirements(player) {
    const skills = player.getSkillManager();
    return (
      skills.getMaxLevel(Skill.THIEVING) >= 17 &&
      skills.getMaxLevel(Skill.CRAFTING) >= 49
    );
  }

  function handleStartHook(hook) {
    const { player, npcId } = hook;
    if (!BERT_NPC_IDS.has(npcId) || hook.hook !== START_HOOK || Talk.endsAt(hook)) return;
    if (meetsRequirements(player)) return;
    // Ours: the capture met the requirements; no source words a refusal.
    player.sendMessage("You do not meet all of the requirements to start The Hand in the Sand quest.");
    player.getPacketSender().sendInterfaceRemoval();
    hook.end = true;
  }

  /** The box a message step shows as, with the sound it opens with. */
  function presentBox(event) {
    const { player, stepId } = event;
    const words = LIVE_WORDS.get(stepId);
    if (words) event.text = words;
    const item = ITEM_BOXES.get(stepId);
    if (item !== undefined) event.box = { ...(event.box ?? {}), items: [item] };
    else if (STATEMENT_BOXES.has(stepId)) event.box = { ...(event.box ?? {}), statement: true };
    const id = BOX_SOUNDS.get(stepId);
    if (id !== undefined) sound(player, id);
  }

  /** Message steps: each one's box, and the hand-ins, stages and items that come with it. */
  function handleMessage(event) {
    const { player, stepId } = event;
    presentBox(event);
    if (stepId === HAND_GIVEN_MESSAGE) {
      // t7273: the stage, the three question varbits and the hand on the continue of Bert's "Nae".
      if (quest.getStage(player) < STAGE_INVESTIGATE_HAND) {
        quest.setStage(player, STAGE_INVESTIGATE_HAND);
        for (let index = 0; index < QUESTION_ATTRIBUTES.length; index++) setQuestion(player, index, true);
      }
      if (!ownsTheHand(player)) {
        player.getInventory().adds(SANDY_HAND, 1);
      }
      return;
    }
    if (stepId === BEER_GIVEN_MESSAGE) {
      // t7316: the beer goes, and he gulps, once the box is continued.
      event.after = () => {
        if (!held(player, BEER)) {
          Talk.giveUp(event);
          return;
        }
        player.getInventory().deleteNumber(BEER, 1);
        sound(player, SOUND.GULP);
      };
      return;
    }
    if (stepId === HAND_DELIVERED_MESSAGE) {
      if (quest.getStage(player) < STAGE_ASK_WIZARDS) {
        if (held(player, SANDY_HAND)) player.getInventory().deleteNumber(SANDY_HAND, 1);
        if (!held(player, BEER_SOAKED_HAND)) player.getInventory().adds(BEER_SOAKED_HAND, 1);
        quest.setStage(player, STAGE_ASK_WIZARDS);
      }
      return;
    }
    if (stepId === HAND_HANDED_OVER_MESSAGE) {
      if (quest.getStage(player) < STAGE_BERT_HOURS) {
        if (held(player, BEER_SOAKED_HAND)) {
          player.getInventory().deleteNumber(BEER_SOAKED_HAND, 1);
        }
        quest.setStage(player, STAGE_BERT_HOURS);
      }
      return;
    }
    if (stepId === PICKPOCKET_RUMMAGE_MESSAGE) {
      // t7681, t7683: every success hands over sand with the rummaging box, one more each time.
      pickpocketRolls.delete(player);
      if (quest.getStage(player) >= STAGE_INVESTIGATE_HAND) player.getInventory().adds(SAND, 1);
      return;
    }
    if (stepId === DESK_ROTA_MESSAGE) {
      if (!owns(player, SANDYS_ROTA)) player.getInventory().adds(SANDYS_ROTA, 1);
      if (quest.getStage(player) < STAGE_CONFRONT_BERT) {
        quest.setStage(player, STAGE_CONFRONT_BERT);
      }
      return;
    }
    if (stepId === SCROLL_EXCHANGE_MESSAGE) {
      player.getInventory().deleteNumber(MAGIC_SCROLL, 1);
      if (!held(player, MAGICAL_ORB)) player.getInventory().adds(MAGICAL_ORB, 1);
      if (quest.getStage(player) < STAGE_MAKE_SERUM) quest.setStage(player, STAGE_MAKE_SERUM);
      return;
    }
    if (stepId === BETTY_VIAL_MESSAGE) {
      awaitVial(event);
      return;
    }
    if (stepId === JUICE_MESSAGE) {
      // A plain message goes out with the transcript's words unless it is sent here.
      event.handled = true;
      player.sendMessage(event.text);
      return;
    }
    if (stepId === PINK_DYE_SALE_MESSAGE) {
      const inventory = player.getInventory();
      // Her standard page offers the dye only once the quest is done (answerCondition hides the option before then);
      // should the sale still be reached there before completion, nothing is sold. Ethically Acquired Antiquities'
      // Betty pages play the same sale (branch JcQibM) on their own terms, so they are left alone.
      // A quest page arrives with its variant (EAA: "clues-in-port-sarim-talking-to-betty..."); her own page has none.
      const variant = event.playing?.variant;
      const standardPage = !variant || variant === "standard-dialogue";
      const preQuest = standardPage && quest.getStage(player) < STAGE_COMPLETE;
      // The page checked both a step earlier; without them now there is no sale and no box.
      if (preQuest || inventory.getAmount(COINS) < PINK_DYE_PRICE || freeSlots(player) < 1) {
        event.handled = true;
        event.box = undefined;
        return;
      }
      inventory.deleteNumber(COINS, PINK_DYE_PRICE);
      inventory.adds(PINK_DYE, 1);
      return;
    }
    if (stepId === LENS_COUNTER_MESSAGE) {
      if (held(player, ROSE_TINTED_LENS) && serumLevel(player) === SERUM_LENS) {
        player.getInventory().deleteNumber(ROSE_TINTED_LENS, 1);
        if (!held(player, TRUTH_SERUM)) player.getInventory().adds(TRUTH_SERUM, 1);
        setSerum(player, SERUM_MADE);
        setCounter(player, false);
      }
      return;
    }
    if (stepId === NEW_SERUM_MESSAGE) {
      if (!owns(player, TRUTH_SERUM)) player.getInventory().adds(TRUTH_SERUM, 1);
      return;
    }
    if (stepId === POUR_SERUM_MESSAGE) {
      // t8276: the stage, Sandy back at his desk and the serum gone as the box opens.
      if (held(player, TRUTH_SERUM)) player.getInventory().deleteNumber(TRUTH_SERUM, 1);
      if (quest.getStage(player) < STAGE_ACTIVATE_ORB) {
        quest.setStage(player, STAGE_ACTIVATE_ORB);
      }
      syncSandy(player);
      return;
    }
    if (stepId === ORB_ACTIVATED_MESSAGE) {
      if (held(player, MAGICAL_ORB)) player.getInventory().deleteNumber(MAGICAL_ORB, 1);
      if (!held(player, MAGICAL_ORB_ACTIVE)) {
        player.getInventory().adds(MAGICAL_ORB_ACTIVE, 1);
      }
      if (quest.getStage(player) < STAGE_INTERROGATE_SANDY) {
        quest.setStage(player, STAGE_INTERROGATE_SANDY);
      }
      return;
    }
    if (stepId === ORB_FULL_MESSAGE) {
      if (quest.getStage(player) < STAGE_RETURN_ORB) quest.setStage(player, STAGE_RETURN_ORB);
      return;
    }
    if (stepId === CUTSCENE_FIRST_BOX) {
      const scene = cutscenes.get(player);
      if (scene) scene.talk = event.startedOn;
      // t8605 the box, t8609 continued, t8616 the sand swirls (the overhead line's own before).
      event.box = { ...event.box, delayTicks: CUTSCENE.FIRST_BOX_TICKS, pauseTicks: CUTSCENE.SAND_AFTER_FIRST_BOX };
      event.after = () => bertToThePit(player);
      return;
    }
    if (stepId === CUTSCENE_SECOND_BOX) {
      // t8618 the box; continued at t8625, faded at 8633, back at the bell at 8635, Zavistic at 8638.
      event.box = { ...event.box, pauseTicks: CUTSCENE.LINE_AFTER_SECOND_BOX };
      event.after = () => leaveSandpit(player);
      return;
    }
    if (MAZION_HEAD_MESSAGES.has(stepId)) {
      if (!owns(player, WIZARDS_HEAD)) player.getInventory().adds(WIZARDS_HEAD, 1);
      if (quest.getStage(player) < STAGE_RETURN_HEAD) {
        quest.setStage(player, STAGE_RETURN_HEAD);
      }
    }
  }

  /**
   * The two ticks between Betty's last line and her vial. Her box plays from here under an owner of its own, so that another
   * dialogue, box or menu can be told from it. Ours: a player who is taken away, walks off, presses Escape or gets another chat
   * meanwhile sees neither the vial nor its box, and the other chat stays.
   */
  function awaitVial(event) {
    const { player } = event;
    const wait = vialWaits.get(player);
    if (!wait) {
      const own = { owner: null };
      vialWaits.set(player, own);
      event.handled = true;
      startTranscript(api, player, BETTY_NPC_ID, PAGE, event.playing.variant, () => [event.step], event.npc, { scoped: true });
      vialWaits.delete(player);
      own.owner = player.getDialogueManager().getOwner();
      return;
    }
    event.box = { ...event.box, delayTicks: BETTY_PLACES_VIAL.TICKS };
    // Before the box's own countdown, so that on each tick it looks before the box can open over another chat.
    let ticks = 0;
    const task = new api.core.Task(1, wait, false);
    task.execute = () => {
      ticks += 1;
      const goes = player.isRegistered?.() !== false && !Talk.lost(event) && ownChat(player, wait);
      if (goes && ticks < BETTY_PLACES_VIAL.TICKS) return;
      task.stop();
      if (goes) placeVial(event);
      else dropChat(player, wait);
    };
    api.core.TaskManager.submit(task);
  }

  /** Betty's vial on her counter; the box opens in the same tick. */
  function placeVial({ player, npc }) {
    if (quest.getStage(player) !== STAGE_MAKE_SERUM || serumLevel(player) !== SERUM_LENS) return;
    if (npc?.isRegistered?.()) {
      npc.setPositionToFace(new Location(...BETTY_PLACES_VIAL.FACE, npc.getLocation().getZ()));
      npc.performAnimation(new Animation(BETTY_PLACES_VIAL.ANIM));
    }
    sound(player, SOUND.PUT_DOWN);
    setCounter(player, true);
  }

  /**
   * What the player must still carry when a hand-over's box opens: the talk ends there, with nothing made of it, when the item
   * went while the lines before it played. Ours (no public recording).
   */
  const NEEDED = new Map([
    [BEER_GIVEN_MESSAGE, [BEER, SANDY_HAND]],
    [HAND_DELIVERED_MESSAGE, [SANDY_HAND]],
    [HAND_WAVED_MESSAGE, [BEER_SOAKED_HAND]],
    [HAND_HANDED_OVER_MESSAGE, [BEER_SOAKED_HAND]],
    [SCROLL_EXCHANGE_MESSAGE, [MAGIC_SCROLL]],
    [BETTY_TELEPORT_ACTION, [VIAL]],
    [LENS_COUNTER_MESSAGE, [ROSE_TINTED_LENS]],
    [SERUM_SAND_MESSAGE, [SAND]],
    [ORB_HANDED_MESSAGE, [MAGICAL_ORB_ACTIVE]],
    [SHOW_HEAD_MESSAGE, [WIZARDS_HEAD]],
    [COMPLETE_ACTION_ID, [WIZARDS_HEAD]],
  ]);
  const lacks = (player, stepId) => (NEEDED.get(stepId) ?? []).some((itemId) => !held(player, itemId));

  /** Message and action steps that hand items over, consume them or advance the quest. */
  function handleAction(event) {
    const { player, stepId } = event;
    if (!player || !stepId) return;
    if (Talk.ours(event) && Talk.endsAt(event)) return;
    if (lacks(player, stepId)) {
      event.handled = true;
      event.end = true;
      return;
    }

    // `message` steps fire twice: once as an action, once with kind "message".
    if (event.kind === "message") {
      handleMessage(event);
      if (Talk.ours(event)) Talk.holdContinue(event);
      return;
    }

    if (stepId === BETTYS_OWN_TALK_STEP.id) {
      event.handled = true;
      startTranscript(api, player, BETTY_NPC_ID, BETTYS_OWN_TALK.page, BETTYS_OWN_TALK.variant, undefined, event.npc);
      return;
    }

    if (event.action === "receive") {
      if (stepId === BERT_LOST_HAND_ACTION) {
        if (ownsTheHand(player)) return;
        player.getInventory().adds(quest.getStage(player) >= STAGE_ASK_WIZARDS ? BEER_SOAKED_HAND : SANDY_HAND, 1);
        return;
      }
      if (stepId === BERT_ROTA_ACTION) {
        if (!owns(player, BERTS_ROTA)) player.getInventory().adds(BERTS_ROTA, 1);
        if (quest.getStage(player) < STAGE_VISIT_SANDY) quest.setStage(player, STAGE_VISIT_SANDY);
        return;
      }
    }

    if (event.action === "teleport" && stepId === BETTY_TELEPORT_ACTION) {
      if (!talkMaySetOff(event)) return;
      event.handled = true;
      teleportToBetty(player);
      return;
    }

    if (stepId === CUTSCENE_START_ACTION) {
      enterSandpit(event);
      return;
    }

    // The sandpit enchantment spends the runes and the bucket once, here: the
    // sandpit-filling message before it must not take a second set.
    if (stepId === CUTSCENE_END_ACTION) {
      awaitingZavistic.delete(player);
      if (!hasSandpitItems(player)) {
        event.handled = true;
        event.end = true;
        return;
      }
      player.getInventory().deleteNumber(EARTH_RUNE, 5);
      player.getInventory().deleteNumber(BUCKET_OF_SAND, 1);
      if (quest.getStage(player) < STAGE_SEARCH_ENTRANA) {
        quest.setStage(player, STAGE_SEARCH_ENTRANA);
      }
      event.handled = true;
      return;
    }

    if (stepId === COMPLETE_ACTION_ID) {
      // t9032: Sandy and his mug go, the head goes, then the completion.
      if (!quest.isComplete(player)) {
        player.getPacketSender().sendVarbit(VARBIT_SANDY, SANDY_GONE).sendVarbit(VARBIT_COFFEE, 1);
        quest.complete(player);
        player.getInventory().deleteNumber(WIZARDS_HEAD, 1);
      }
      event.handled = true;
      event.end = true;
    }
  }

  /** Conditions whose chosen branch carries a side effect. */
  function handleCondition(event) {
    const { player, stepId } = event;
    if (!player || !stepId) return;
    if (stepId === LOST_ROTA_CONDITION_ID) {
      if (
        quest.getStage(player) >= STAGE_VISIT_SANDY &&
        quest.getStage(player) <= STAGE_CONFRONT_BERT &&
        !owns(player, BERTS_ROTA) &&
        freeSlots(player) > 0
      ) {
        player.getInventory().adds(BERTS_ROTA, 1);
      }
      return;
    }
    if (stepId === LOST_ORB_RETURN_CONDITION_ID) {
      if (quest.getStage(player) === STAGE_RETURN_ORB) quest.setStage(player, STAGE_GATHER_RUNES);
    }
  }

  function handleChoice(event) {
    const { player, npcId, option } = event;
    if (!player || !option) return;
    if (Talk.ours(event) && Talk.endsAt(event)) return;
    const text = String(option);
    if (npcId === ZAVISTIC_NPC_ID && text === "I've lost my magical scrying orb!") {
      if (freeSlots(player) < 1) return;
      const stage = quest.getStage(player);
      const orb = stage >= STAGE_INTERROGATE_SANDY ? MAGICAL_ORB_ACTIVE : MAGICAL_ORB;
      if (!owns(player, MAGICAL_ORB, MAGICAL_ORB_ACTIVE)) player.getInventory().adds(orb, 1);
      return;
    }
    if (SANDY_NPC_IDS.has(npcId) && quest.getStage(player) === STAGE_DISTRACT_SANDY) {
      // A fresh roll for each tall tale.
      distractionRolls.delete(player);
    }
  }

  /**
   * Zavistic's Zogre option is offered only to a player who has started Zogre Flesh Eaters; without it live asks no
   * question and goes on with this quest (t7925-7932, t7989-7999, t8539-8549, t8578-8584, t9004-9015). Sandy's
   * interrogation offers only the questions still to ask (t8300, t8310, t8331).
   */
  function handleMenu(notice) {
    const { player, npcId } = notice;
    if (!player || !Array.isArray(notice.options)) return;
    if (Talk.ours(notice) && Talk.lost(notice)) {
      notice.handled = true;
      return;
    }
    const texts = notice.options.map((option) => option?.text);
    if (npcId === BETTY_NPC_ID && notice.playing?.page === PAGE && texts.includes(BETTYS_SHOP_OPTION)) {
      notice.options = notice.options.map((option) => (option?.text === BETTYS_SHOP_OPTION ? { ...option, text: BETTYS_OTHER_OPTION, steps: [BETTYS_OWN_TALK_STEP] } : option));
      return;
    }
    if (npcId === ZAVISTIC_NPC_ID && texts.includes(ZOGRE_OPTION) && !zogreStarted(player)) {
      const sandy = notice.options.find((option) => option?.text === SANDY_PROBLEM_OPTION);
      if (sandy) notice.select = sandy;
      return;
    }
    // Wiki: he sends the player to Betty just once. Ours: his menu leaves the question out after that.
    if (npcId === ZAVISTIC_NPC_ID && texts.includes(MORE_HELP_OPTION) && Number(player.getAttribute(TELEPORTED_ATTRIBUTE)) === 1) {
      notice.options = notice.options.filter((option) => option?.text !== MORE_HELP_OPTION);
      return;
    }
    if (SANDY_NPC_IDS.has(npcId) && quest.getStage(player) === STAGE_INTERROGATE_SANDY) {
      notice.options = notice.options.filter((option) => {
        const index = QUESTION_OPTIONS.get(option?.text);
        return index === undefined || player.getAttribute(QUESTION_ATTRIBUTES[index]) !== false;
      });
    }
  }

  /**
   * A line's recorded chat head. The default (589) stands where no public recording read shows the line: nothing ties a
   * line's words to its head.
   */
  function animateHead(event) {
    const { playing, step } = event;
    const heads = CHATHEADS[playing?.page];
    if (!heads || !step) return;
    const head = typeof step.player === "string" ? heads.player[step.player] : heads.npc[step.npc ?? step.text];
    if (head !== undefined) event.expression = head;
  }

  function handleLine(event) {
    if (!event.player || Talk.skips(event)) return;
    animateHead(event);
    handleDialogueLine(event);
    if (Talk.ours(event)) Talk.holdContinue(event);
  }

  /** The hand-overs live makes on a line's continue, by the line's words: each returns whether it was made. */
  const HAND_OVERS = new Map([
    // Ours (the Wiki's page lacks it, no public recording): with a full pack the quest doesn't start, as there is no room for the hand.
    ["..... Nae, ye can 'ave the 'and as h'evidence.", (player) => {
      if (freeSlots(player) > 0 || ownsTheHand(player)) return true;
      player.sendMessage("You don't have enough inventory space.");
      return false;
    }],
    // Wiki: the Captain gives a lost hand back. The transcript's step for it stands behind an "unavailable" marker that ends
    // the talk, so it is given here and the talk ends; with a full pack his next line says why not.
    ["E're, you left this 'and in me beer!", (player) => {
      if (freeSlots(player) < 1) return true;
      if (quest.getStage(player) === STAGE_ASK_WIZARDS && !owns(player, BEER_SOAKED_HAND)) player.getInventory().adds(BEER_SOAKED_HAND, 1);
      return false;
    }],
    // t7881-7882: 60, the scroll and both rotas gone as Bert's "O'course" line opens.
    ["A scroll appeared? Can I take a look at it while you look at the rotas?", (player) => {
      if (quest.getStage(player) !== STAGE_CONFRONT_BERT || !held(player, SANDYS_ROTA) || !held(player, BERTS_ROTA)) return false;
      player.getInventory().deleteNumber(BERTS_ROTA, 1);
      player.getInventory().deleteNumber(SANDYS_ROTA, 1);
      player.getInventory().adds(MAGIC_SCROLL, 1);
      quest.setStage(player, STAGE_DELIVER_SCROLL);
      return true;
    }],
    // t8148-8149: 1532 6, 80 and the sand gone as Betty's last line closes.
    ["Don't forget to dilute it in something like tea or coffee.", (player) => {
      if (quest.getStage(player) !== STAGE_MAKE_SERUM || serumLevel(player) !== SERUM_MADE || !held(player, SAND)) return false;
      player.getInventory().deleteNumber(SAND, 1);
      setSerum(player, SERUM_FINISHED);
      quest.setStage(player, STAGE_DISTRACT_SANDY);
      return true;
    }],
    // t8560: 130 and the orb gone as the player asks why.
    ["Well, well...I think this Sandy needs a lesson, please bring me 5 earth runes and a bucket of sand.", (player) => {
      if (quest.getStage(player) !== STAGE_RETURN_ORB || !held(player, MAGICAL_ORB_ACTIVE)) return false;
      player.getInventory().deleteNumber(MAGICAL_ORB_ACTIVE, 1);
      quest.setStage(player, STAGE_GATHER_RUNES);
      return true;
    }],
  ]);

  /** Blanks, one-off hand-overs and timed effects that live in transcript speech lines. */
  function handleDialogueLine(event) {
    const { player, npcId, text } = event;
    if (!player) return;
    const handOver = event.playing?.page === PAGE ? HAND_OVERS.get(text) : undefined;
    if (handOver) {
      event.after = () => {
        if (!handOver(player)) Talk.end(player);
      };
      return;
    }
    if (npcId === BETTY_NPC_ID && text === "I have one here!") {
      // t8059-8060: the vial for the bottle on the continue of "I have one here!".
      if (quest.getStage(player) === STAGE_MAKE_SERUM && serumLevel(player) < SERUM_MADE) {
        event.after = () => {
          if (serumLevel(player) >= SERUM_MADE) return;
          if (!held(player, VIAL)) {
            Talk.end(player);
            return;
          }
          player.getInventory().deleteNumber(VIAL, 1);
          setSerum(player, SERUM_BOTTLE);
          player.getInventory().adds(BOTTLED_WATER, 1);
        };
      }
      return;
    }
    if (BERT_NPC_IDS.has(npcId) && String(text).startsWith("I be hopin' tha search")) {
      if (quest.getStage(player) !== STAGE_DELIVER_SCROLL) return;
      if (owns(player, MAGIC_SCROLL, MAGICAL_ORB, MAGICAL_ORB_ACTIVE)) return;
      if (freeSlots(player) > 0) player.getInventory().adds(MAGIC_SCROLL, 1);
      return;
    }
    if (SANDY_NPC_IDS.has(npcId) && quest.getStage(player) === STAGE_INTERROGATE_SANDY) {
      // t8307, t8318, t8337: a question's varbit clears on the continue of the player asking it.
      const index = QUESTION_OPTIONS.get(String(text));
      if (index !== undefined && event.step?.player !== undefined) event.after = () => setQuestion(player, index, false);
      return;
    }
    if (SANDY_NPC_IDS.has(npcId) && text === "Wow! I must see this!" && quest.getStage(player) === STAGE_DISTRACT_SANDY) {
      // t8266: on its continue Sandy turns to the window (1535) with the stage and the hint.
      event.after = () => {
        distractionRolls.delete(player);
        if (quest.getStage(player) !== STAGE_DISTRACT_SANDY) return;
        quest.setStage(player, STAGE_DRUG_COFFEE);
        syncSandy(player);
        player.sendMessage("Sandy turns to look out of the window, now is your chance!");
      };
      return;
    }
    if (text === "My sand! My lovely sand!") {
      const scene = cutscenes.get(player);
      if (!scene) return;
      // t8616-8617: the pit swirls with its sound as Bert cries, and he says it.
      event.actors = scene.bert ? [scene.bert] : undefined;
      event.before = () => {
        const sender = player.getPacketSender();
        const pit = Scenes.tileFor(player, SANDPIT_LOC);
        sender.sendObjectAnimation(
          { getLocation: () => pit, getId: () => ObjectIdentifiers.SANDPIT ?? -1, getType: () => 10, getFace: () => 0 },
          new Animation(SAND_MAGIC_ANIM)
        );
        sound(player, SOUND.SANDSWIRL);
        scene.bert?.performAnimation(new Animation(BERT_CRYING_ANIM));
      };
    }
  }

  // ==========================================================================
  // Zavistic's teleport and the sandpit cutscene
  // ==========================================================================

  /** t8033-8037: the vial and 1531 on the continue, the cast two ticks on, Betty's shop two after that. */
  function teleportToBetty(player) {
    player.getInventory().deleteNumber(VIAL, 1);
    player.setAttribute(TELEPORTED_ATTRIBUTE, 1);
    player.getPacketSender().sendVarbit(VARBIT_TELEPORTED, 1);
    player.getPacketSender().sendInterfaceRemoval();
    player.getMovementQueue().reset().setBlockMovement(true);
    bell.visitorOf(player)?.performAnimation(new Animation(ZAVISTIC_CAST_ANIM));
    const cast = { shrinking: false };
    casting.set(player, cast);
    watchCast(player, onTheWay(player));
    Scenes.later(player, TELEPORT_CAST_TICKS, () => {
      if (casting.get(player) !== cast) return;
      cast.shrinking = true;
      player.performAnimation(new Animation(TELEPORT_ANIM, TELEPORT_ANIM_DELAY));
      player.performGraphic(new Graphic(TELEPORT_GFX, TELEPORT_GFX_HEIGHT));
      sound(player, SOUND.TELEPORT);
    });
    Scenes.later(player, TELEPORT_LAND_TICKS, () => {
      if (!casting.delete(player)) return;
      player.getMovementQueue().setBlockMovement(false);
      player.moveTo(new Location(...BETTYS_SHOP));
      player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
    });
  }

  /**
   * Ours: a death, a teleport or any other move on the way keeps the player from Betty's. The vial and the one teleport went on
   * the continue. A move frees them and brings them back to size; a death or a teleport holds and frees them itself.
   */
  function watchCast(player, onWay) {
    const task = new api.core.Task(1, player, true);
    task.execute = () => {
      if (casting.has(player) && onWay() && !taken(player) && !forced(player)) return;
      task.stop();
      const cast = casting.get(player);
      if (!casting.delete(player) || taken(player)) return;
      player.getMovementQueue().setBlockMovement(false);
      if (cast.shrinking) player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
    };
    api.core.TaskManager.submit(task);
  }

  /** The continue of a scene's box: another chat that came up over the box in the same tick takes it, and the scene ends. */
  function ownContinue(player, state) {
    if (goesOn(player, state)) return true;
    breakOff(player, state);
    return false;
  }

  /** t8610-8614: the cutscene's Bert walks to the pit's edge and turns to it. */
  function bertToThePit(player) {
    const state = cutscenes.get(player);
    if (!state || !ownContinue(player, state)) return;
    const { bert } = state;
    if (!bert?.isRegistered?.()) return;
    Scenes.later(state.scene, CUTSCENE.BERT_WALK_AFTER_FIRST_BOX, () => {
      if (cutscenes.get(player) !== state || !bert.isRegistered?.()) return;
      for (const step of CUTSCENE_BERT_WALK) Scenes.walk(bert, step);
    });
    Scenes.later(state.scene, CUTSCENE.BERT_FACE_AFTER_FIRST_BOX, () => {
      if (cutscenes.get(player) === state && bert.isRegistered?.()) Scenes.face(bert, CUTSCENE_BERT_FACE);
    });
  }

  /** The steps after the one with this id, wherever the page nests it. */
  function stepsAfter(steps, id) {
    const index = steps.findIndex((step) => step?.id === id);
    if (index >= 0) return steps.slice(index + 1);
    for (const step of steps) {
      const found = Array.isArray(step?.steps) ? stepsAfter(step.steps, id) : null;
      if (found) return found;
    }
    return null;
  }

  /** t8593-8602: the fade, the copy of the sandpit with Bert and the camera, then the fade back in. */
  function enterSandpit(event) {
    const { player } = event;
    if (cutscenes.has(player)) return;
    if (!hasSandpitItems(player)) {
      event.handled = true;
      event.end = true;
      return;
    }
    const tileOf = (mobile) => [mobile.getLocation().getX(), mobile.getLocation().getY(), mobile.getLocation().getZ()];
    const visitor = bell.visitorOf(player);
    const state = {
      scene: null, bert: null, talk: null, owner: null, onWay: onTheWay(player), leaving: false,
      from: tileOf(player), zavistic: visitor ? tileOf(visitor) : null,
    };
    cutscenes.set(player, state);
    Scenes.controls(player, true, true);
    Scenes.hideTabs(player);
    Scenes.fade(player, true);
    // Before the talk, so that on each tick it looks before the talk's next box can open over another chat.
    watchSandpit(player, state);
    // The rest of the talk plays under an owner of its own, so the scene can tell its lines from any other chat.
    startTranscript(api, player, ZAVISTIC_NPC_ID, PAGE, event.playing.variant, (steps) => stepsAfter(steps, CUTSCENE_START_ACTION),
      event.npc, { scoped: true });
    state.owner = player.getDialogueManager().getOwner();
    Scenes.later(player, CUTSCENE.ENTER_TICKS, () => {
      if (cutscenes.get(player) !== state || !goesOn(player, state)) return;
      state.scene = Scenes.open(player, "sandpit", SANDPIT_BOUNDS, {}, { instance: SANDPIT, at: CUTSCENE_AT, exit: state.from });
      state.onWay = onTheWay(player);
      Scenes.controls(player, true, true);
      player.getPacketSender().sendJingle(CUTSCENE_JINGLE, CUTSCENE_JINGLE_LENGTH_MS);
      Scenes.later(state.scene, CUTSCENE.BERT_TICKS - CUTSCENE.ENTER_TICKS, () => {
        state.bert = Scenes.actor(state.scene, BERT_SANDPIT_NPC_ID, CUTSCENE_BERT, null, { direction: api.core.Direction.SOUTH.id });
        Scenes.camera(player, CUTSCENE_CAMERA.move, CUTSCENE_CAMERA.look, CUTSCENE_CAMERA.rates);
      });
      Scenes.later(state.scene, CUTSCENE.FADE_IN_TICKS - CUTSCENE.ENTER_TICKS, () => Scenes.fade(player, false));
    });
  }

  /** The talk `state` owns is still the player's chat: no other dialogue, box or menu has taken its place. */
  function ownChat(player, state) {
    const sender = player.getPacketSender();
    return player.getDialogueManager().getOwner() === state.owner
      && (sender.getChatboxGroupId() < 0 || sender.getChatboxOwner() === state.owner);
  }

  const goesOn = (player, state) => state.onWay() && !taken(player) && !forced(player) && ownChat(player, state);

  /**
   * Ours: a scene that has lost its player (a death, a teleport, any other move) or its chat ends within the tick, nothing spent;
   * so do the three ticks back at the bell before Zavistic's next line, which spends the runes and the bucket.
   */
  function watchSandpit(player, state) {
    const task = new api.core.Task(1, state, false);
    task.execute = () => {
      if (cutscenes.get(player) !== state && awaitingZavistic.get(player) !== state) task.stop();
      else if (!goesOn(player, state)) {
        task.stop();
        breakOff(player, state);
      }
    };
    api.core.TaskManager.submit(task);
  }

  /** One who dies in the copy stays in it until the respawn takes them out, which ends the scene (sceneEnded). */
  function breakOff(player, state) {
    dropTalk(player, state);
    if (awaitingZavistic.get(player) === state) {
      awaitingZavistic.delete(player);
      Scenes.closeFade(player);
      return;
    }
    if (state.scene && taken(player)) {
      api.core.TaskManager.cancelTasks(state.scene);
      return;
    }
    if (!state.scene) {
      cutscenes.delete(player);
      Scenes.controls(player, false);
      // A death or a teleport has its own hold on them until it is done.
      if (taken(player)) {
        player.getMovementQueue().setBlockMovement(true);
        player.setUntargetable(true);
      }
      release(player);
      return;
    }
    const inside = state.onWay();
    // A forced move still on its way would land them in the copy, which is gone.
    if (inside && forced(player)) player.setForceMovement(null);
    Scenes.end(player, false);
    if (inside) Scenes.place(player, state.from);
  }

  /** The scene's own lines and what it still had to do. */
  function dropTalk(player, state) {
    Scenes.cancel(player);
    dropChat(player, state);
  }

  /** Closes the chat `state` owns; another in its place is left alone. */
  function dropChat(player, state) {
    player.getPacketSender().closeChatboxFor(state.owner);
    if (player.getDialogueManager().getOwner() === state.owner) player.getDialogueManager().reset();
  }

  function release(player) {
    Scenes.closeFade(player);
    Scenes.restoreTabs(player);
  }

  /** From the second box's continue (t8625): the fade at 8633, back at the tile they left with Zavistic there at 8635. */
  function leaveSandpit(player) {
    const state = cutscenes.get(player);
    if (!state?.scene || state.leaving || !ownContinue(player, state)) return;
    state.leaving = true;
    Scenes.later(player, CUTSCENE.FADE_OUT_AFTER_SECOND_BOX, () => Scenes.fade(player, true));
    Scenes.later(player, CUTSCENE.RETURN_AFTER_SECOND_BOX, () => {
      if (cutscenes.get(player) !== state || !goesOn(player, state)) return;
      cutscenes.delete(player);
      Scenes.end(player, false);
      Scenes.place(player, state.from);
      Talk.carried(player, state.talk);
      if (state.zavistic) bell.summon(player, state.zavistic);
      Scenes.restoreTabs(player);
      Scenes.fade(player, false);
      state.onWay = onTheWay(player);
      awaitingZavistic.set(player, state);
    });
  }

  /** The copy is gone before leaveSandpit's return: the player died, was moved, left the game or got another chat. */
  function sceneEnded(player, scene, logout) {
    const state = cutscenes.get(player);
    if (!state || (state.scene && state.scene !== scene)) return;
    cutscenes.delete(player);
    if (logout) Scenes.restoreTabs(player);
    else {
      dropTalk(player, state);
      release(player);
    }
  }

  function handleLogout({ player }) {
    const state = cutscenes.get(player);
    if (state && !state.scene) cutscenes.delete(player);
    awaitingZavistic.delete(player);
    casting.delete(player);
  }

  // ==========================================================================
  // World interactions
  // ==========================================================================

  function searchSandyDesk(player) {
    const stage = quest.getStage(player);
    if (stage !== STAGE_VISIT_SANDY && stage !== STAGE_CONFRONT_BERT) {
      player.sendMessage("You find nothing of interest.");
      return;
    }
    startTranscript(
      api,
      player,
      NpcIdentifiers.SANDY,
      PAGE,
      "getting-sandy-s-rota-searching-sandy-s-desk"
    );
  }

  /** t7675-7683: the pickpocket animation every attempt; a miss or the sand, by the page. */
  function pickpocketSandy(event) {
    const { player } = event;
    event.handled = true;
    if (quest.getStage(player) < STAGE_INVESTIGATE_HAND) {
      player.sendMessage("Nothing interesting happens.");
      return;
    }
    pickpocketRolls.delete(player);
    player.performAnimation(new Animation(PICKPOCKET_ANIM));
    startTranscript(api, player, event.npcId, PAGE, "getting-sandy-s-rota-pickpocketing-sandy");
  }

  function handleItemOnNpc(event) {
    const { player, itemId } = event;
    const targetId = event.npcId ?? event.target?.getId?.();
    if (targetId === GUARD_CAPTAIN_NPC_ID && itemId === BEER) {
      if (
        quest.getStage(player) === STAGE_INVESTIGATE_HAND &&
        held(player, SANDY_HAND)
      ) {
        event.handled = true;
        startTranscript(
          api,
          player,
          GUARD_CAPTAIN_NPC_ID,
          PAGE,
          "talking-to-guard-captain-talking-again-with-a-beer"
        );
      }
      return;
    }
    if (
      targetId === ZAVISTIC_NPC_ID &&
      (itemId === BEER_SOAKED_HAND || itemId === SANDY_HAND) &&
      quest.getStage(player) === STAGE_ASK_WIZARDS
    ) {
      event.handled = true;
      atTheBell.delete(player);
      startTranscript(api, player, ZAVISTIC_NPC_ID, PAGE, "talking-to-zavistic-rarve");
    }
  }

  /** One message of the page's "Making the rose-tinted lens" section. */
  function lensStep(player, stepId) {
    startTranscript(api, player, BETTY_NPC_ID, PAGE, "talking-to-betty-making-the-rose-tinted-lens",
      (steps) => steps.filter((step) => step?.id === stepId));
  }

  function handleItemOnItem(event) {
    const { player } = event;
    const first = event.usedItemId;
    const second = event.usedWithItemId;
    const pair = (a, b) => (first === a && second === b) || (first === b && second === a);
    const inventory = player.getInventory();
    function mix(result) {
      inventory.deleteAtSlot(event.usedItemSlot, 1, false);
      inventory.deleteAtSlot(event.usedWithItemSlot, 1, false);
      inventory.adds(result, 1);
    }
    if (pair(BOTTLED_WATER, REDBERRIES)) {
      event.handled = true;
      mix(REDBERRY_JUICE);
      setSerum(player, SERUM_JUICE);
      lensStep(player, JUICE_MESSAGE);
      return;
    }
    if (pair(REDBERRY_JUICE, WHITE_BERRIES)) {
      event.handled = true;
      mix(PINK_DYE);
      setSerum(player, SERUM_DYE);
      return;
    }
    if (pair(PINK_DYE, LANTERN_LENS)) {
      event.handled = true;
      if (quest.getStage(player) < STAGE_MAKE_SERUM) {
        player.sendMessage("Nothing interesting happens.");
        return;
      }
      // Wiki, "Rose-tinted lens": it can't be made once this quest and While Guthix Sleeps are both done.
      const wgs = { player, key: "while_guthix_sleeps" };
      api.emitCustomEvent("quest:is-complete", wgs);
      if (quest.isComplete(player) && wgs.complete === true) {
        player.sendMessage("You have no need for a rose-tinted lens right now.");
        return;
      }
      // Dyeing changes the selected lens in place, even with an earlier empty slot.
      const dyeFirst = first === PINK_DYE;
      inventory.deleteAtSlot(dyeFirst ? event.usedItemSlot : event.usedWithItemSlot, 1, false);
      inventory.setItem(dyeFirst ? event.usedWithItemSlot : event.usedItemSlot, new api.core.Item(ROSE_TINTED_LENS, 1)).refreshItems();
      setSerum(player, SERUM_LENS);
      lensStep(player, LENS_MADE_MESSAGE);
      return;
    }
    if (pair(SAND, TRUTH_SERUM)) {
      event.handled = true;
      startTranscript(api, player, BETTY_NPC_ID, PAGE, "talking-to-betty-trying-to-put-the-sand-in-the-truth-serum-yourself");
    }
  }

  function handleItemOnObject(event) {
    const { player, itemId } = event;
    // The map places the mug's and the counter's multilocs (10806, 10812) and a click names those.
    const objectId = api.core.ObjectDefinition.forPlayer(event.objectId, player)?.id ?? event.objectId;
    if (objectId === SANDYS_DESK) {
      event.handled = true;
      searchSandyDesk(player);
      return;
    }
    if (objectId === SANDYS_COFFEE_MUG && itemId === TRUTH_SERUM) {
      event.handled = true;
      startTranscript(
        api,
        player,
        NpcIdentifiers.SANDY,
        PAGE,
        "the-truth-serum-attempting-to-pour-the-truth-serum-inside-sandy-s-coffee-mug"
      );
      return;
    }
    if (objectId === BETTYS_COUNTER && itemId === ROSE_TINTED_LENS) {
      event.handled = true;
      if (!lensDue(player)) return;
      startTranscript(
        api,
        player,
        BETTY_NPC_ID,
        PAGE,
        "talking-to-betty-using-the-lens-on-the-counter"
      );
    }
  }

  /**
   * The counter has no ops, so a walk to it is an item use: with the lens due, it goes to the doorway and runs there.
   * Ours: any item used on the counter at this step takes the same walk (the route doesn't name the item).
   */
  function routeToDoorway(event) {
    const { player } = event;
    if (!player) return;
    const objectId = api.core.ObjectDefinition.forPlayer(event.objectId, player)?.id ?? event.objectId;
    if (objectId !== BETTYS_COUNTER || !lensDue(player)) return;
    const [x, y, z] = BETTYS_DOORWAY;
    event.destination = { x, y, z };
  }

  function lensDue(player) {
    return quest.getStage(player) === STAGE_MAKE_SERUM && serumLevel(player) === SERUM_LENS
      && held(player, ROSE_TINTED_LENS) && player.getAttribute(COUNTER_ATTRIBUTE) === true;
  }

  /** Ours: "beside" is within three tiles of his desk, which he never leaves; the recordings rub the orb a tile or two away. */
  const BESIDE_SANDY = Object.freeze({ x: 2788, y: 3176, z: 0, tiles: 3 });
  function besideSandy(player) {
    const at = player.getLocation(), { x, y, z, tiles } = BESIDE_SANDY;
    return at.getZ() === z && Math.max(Math.abs(at.getX() - x), Math.abs(at.getY() - y)) <= tiles;
  }

  function handleItemAction(event) {
    const { player, itemId, option } = event;
    if (!player || itemId !== MAGICAL_ORB) return;
    if (String(option).toLowerCase() !== "activate") return;
    event.handled = true;
    if (quest.getStage(player) !== STAGE_ACTIVATE_ORB || !besideSandy(player)) {
      player.sendMessage("Nothing interesting happens!"); // Wiki, "Magical orb": with this exclamation mark
      return;
    }
    startTranscript(
      api,
      player,
      ZAVISTIC_NPC_ID,
      PAGE,
      "the-truth-serum-activating-the-magical-orb"
    );
  }

  /**
   * What the bell brings Zavistic out to say in this quest, from the Guard Captain's advice on; null leaves the bell to
   * Zogre Flesh Eaters. A player without the guild's 66 Magic has no other way to him.
   */
  function bellTalk(player) {
    if (zavisticIsGrateful(player)) return { page: ZAVISTIC_PAGE, variant: ZAVISTIC_AFTER_QUEST };
    const variant = handZavisticVariant(player);
    return variant ? { page: PAGE, variant } : null;
  }

  function handleGuildBell(event) {
    const { player, objectId } = event;
    if (!player || objectId !== OUTDOOR_BELL) return;
    const option = String(
      event.option ?? event.definition?.getActions?.()?.[event.clickType - 1] ?? ""
    ).toLowerCase();
    if (option && option !== "ring") return;
    // Zogre's evidence conversation is only reachable through this bell.
    if (zogreNeedsTheBell(player) || !bellTalk(player)) return;
    event.handled = true;
    bell.ring(player, event.object, (zavistic) => {
      const now = bellTalk(player);
      if (!now) return;
      atTheBell.add(player);
      startTranscript(api, player, ZAVISTIC_NPC_ID, now.page, now.variant, undefined, zavistic);
    });
  }

  function handleObjectInteraction(event) {
    const { player, objectId } = event;
    if (!player) return;
    if (objectId === OUTDOOR_BELL) {
      handleGuildBell(event);
      return;
    }
    if (objectId !== SANDYS_DESK) return;
    event.handled = true;
    searchSandyDesk(player);
  }

  function handleLogin({ player }) {
    syncAuxiliaries({ player });
    refreshQuestList(player);
  }

  /** A stage set from outside (::quest) brings Sandy and his mug along. */
  function handleStageChanged({ player, key, stage }) {
    if (key === "hand_in_the_sand" && player) syncSandy(player, stage);
  }

  api.persistAttribute(SERUM_ATTRIBUTE);
  api.persistAttribute(COUNTER_ATTRIBUTE);
  api.persistAttribute(TELEPORTED_ATTRIBUTE, 0);
  for (const attribute of QUESTION_ATTRIBUTES) api.persistAttribute(attribute);

  quest = registerQuest(api, {
    key: "hand_in_the_sand",
    name: "The Hand in the Sand",
    varbitId: VARBIT_HAND_IN_THE_SAND,
    startedValue: STAGE_INVESTIGATE_HAND,
    completionValue: STAGE_COMPLETE,
    questPoints: 1,
    xpRewards: [
      { skillId: Skill.CRAFTING.getIndex(), amount: 9000, label: "Crafting" },
      { skillId: Skill.THIEVING.getIndex(), amount: 1000, label: "Thieving" },
    ],
    scrollItemId: ItemIdentifiers.SANDY_HAND,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    // t9032: the scroll's lines after the experience, as live words them.
    otherRewards: [
      "Wizards' Guild Rune",
      "Store Access",
      "A secret reward from Bert",
    ],
    completionJingleId: COMPLETION_JINGLE,
    completionJingleLengthMs: 6325,
    buildJournal,
    onReward: grantReward,
  });

  api.onNpcDialogueVariant(selectVariant);
  api.onCustomEvent("hand-in-the-sand:betty-page", answerBettyPage);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:hook", handleStartHook);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:condition", handleCondition);
  api.onCustomEvent("npc-dialogue:choice", handleChoice);
  api.onCustomEvent("npc-dialogue:menu", handleMenu);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onCustomEvent("quest:stage-changed", handleStageChanged);
  api.onNpcInteraction("Sandy", { Pickpocket: pickpocketSandy });
  api.onItemOnNpc(handleItemOnNpc);
  api.onItemOnItem(handleItemOnItem);
  api.onItemOnObject(handleItemOnObject, { noted: false });
  api.onObjectRoute(routeToDoorway);
  api.onObjectInteraction(handleObjectInteraction);
  api.onItemAction(handleItemAction);
  api.onPlayerLogin(handleLogin);
  // The sandpit is left from its second box's continue, and Zavistic's teleport lands by itself.
  holdSceneClicks(api, (player) => cutscenes.has(player) || casting.has(player)
    || (awaitingZavistic.has(player) && goesOn(player, awaitingZavistic.get(player))));
  api.onPlayerLogout(handleLogout);
  api.onCustomEvent("player:bootstrap-complete", syncAuxiliaries);
};
