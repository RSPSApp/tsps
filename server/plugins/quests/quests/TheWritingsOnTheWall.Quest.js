/**
 * The Writing's on the Wall (members quest, 3 November 2026, 1 Quest Point).
 * Betty at Land's End, Sergeant Hudson's permission, the Land's End evidence and witnesses, the
 * report to Hudson, Betty and the clues at her uncle's house in Hosidius, Port Piscarilius (the cell,
 * Jensen's house), the Shayzien crime scene, the island hideout and the finale, and the reward.
 *
 * Sources: a complete live playthrough (local RSProx recording 20261225T122747-4522a0d, revision 243, normal
 * members' world, quest ticks 4060-5738; "live" and tick numbers below mean it), then the OSRS Wiki quest page
 * and transcript for what that run did not choose. docs/quests/writings-on-the-wall/README.md lists both.
 *
 * Stages (varbit `wotw`, 16800), each set where live set it:
 *   2 started, 4 Hudson's permission, 6 the first Land's End clue, 8 reported to Hudson (the scene with Betty
 *   starts), 10 that scene over, 12 told to meet Betty at her uncle's, 14 looking for a way in, 16 going down to the
 *   basement, 18 searching, 20 ready to leave with Betty, 22 at Port Piscarilius, 24 in the cell, 26 looking for a way
 *   out, 28 out of the cell, 30 Jensen's body inspected, 32 all her clues found, 34 the cell wall read, 36 at Edwards'
 *   house, 38 his body inspected, 40 reported to Hudson, 42 in the hideout, 44 out of it, 46 Hudson gone, 48 complete.
 * The cache's NPC and loc transforms key what is visible on the same varbit, so these values can't be moved.
 */
module.exports = function registerTheWritingsOnTheWallQuest(api) {
  const {
    ActionDialogue,
    Area,
    Boundary,
    DialogueChainBuilder,
    EndDialogue,
    GameObject,
    ItemIdentifiers,
    ItemStatementDialogue,
    DoubleItemStatementDialogue,
    Location,
    NpcDialogue,
    OptionDialogue,
    PlayerDialogue,
    Skill,
    StatementDialogue,
  } = api.core;
  const { registerQuest, refreshQuestList, questStartMessage } = require("../QuestRuntime");
  const { createQuestScenes, holdSceneClicks } = require("../QuestScenes");
  const Scenes = createQuestScenes(api, { onEnd: (player, scene, logout) => {
    // A scene that walked its owner gives their run back, before a logout is saved.
    if (scene.wasRunning) player.setRunning(true);
    // A scene that moved its owner puts them back if they log out part way.
    if (logout) return void (scene.returnTo && player.setLocation(scene.returnTo));
    if (scene.lying) player.performAnimation(new api.core.Animation(-1));
    const sender = player.getPacketSender();
    if (scene.filmed) sender.sendCameraUnlock(false);
    if (scene.zoomed) sender.sendClientScript(CAMERA_DO_ZOOM, USUAL_ZOOM, USUAL_ZOOM);
    Scenes.restoreTabs(player);
    showLocs(player, scene);
    // The door was swung in the scene's own area, and leaving it tells the client nothing: shut it there.
    if (scene.swungDoor) {
      const [open, closed] = scene.swungDoor;
      sender.sendObjectRemoval(open).sendObject(closed);
    }
    // Ended early, with no lines to follow: give the chatbox back.
    if (!scene.finished) {
      sender.sendInterfaceRemoval();
      Scenes.fade(player, false);
    }
    syncNpcs(player);
  } });

  // --- cache ids (rev 243 gamevals) -----------------------------------------------------------
  const STAGE_VARBIT = 16800; // wotw
  const BETTY_NPC_ID = 16850; // wotw_betty_child "Betty"
  const BETTY_PRE_REVEAL_NPC_ID = 16853; // the Betty that wakes the player in the hideout, before the reveal
  const HUDSON_NPC_ID = 16861; // wotw_hudson_child "Sergeant Hudson"
  const BETTY_CUTSCENE_NPC_ID = 16851; // wotw_betty_cutscene
  const HUDSON_CUTSCENE_NPC_ID = 16862; // wotw_hudson_cutscene
  const BREIMAN_NPC_ID = 16866; // wotw_soldier_child_1 "Corporal Breiman"
  const CAMPTER_NPC_ID = 16871; // wotw_soldier_child_2 "Corporal Campter"
  const GUARD_ONE_NPC_ID = 16867; // wotw_soldier_cutscene_1 (the Piscarilius guards, wotw 22-32)
  const GUARD_TWO_NPC_ID = 16872; // wotw_soldier_cutscene_2
  const MONK_NPC_ID = 16873; // wotw_monk
  const JOYCE_NPC_ID = 16874; // wotw_farmer "Joyce"
  const HUGOR_NPC_ID = 7478; // kw_hugor
  // Lan is a multi-NPC (kw_butcher_lan, 7479, keyed on `wotw`); interactions carry the resolved child, visible at wotw 0-8 and 36-48.
  const LAN_NPC_ID = 16805; // kw_butcher_lan_vis "Lan the Butcher"

  const AGILITY_REQUIREMENT = 22;
  const THIEVING_REQUIREMENT = 20;
  const ELEMENTARY = 897; // music track
  /**
   * Where Elementary plays, from one stage to another (rsprox 243/923220 and 243/923503). Those players heard it on every
   * tile they walked in these places; how far past those tiles it reaches is ours. [minX, maxX, minY, maxY, plane]
   */
  const CRIME_SCENES = [
    { from: 4, until: 6, bounds: [[1490, 1530, 3410, 3455, 0]] }, // Land's End, t215-657
    { from: 16, until: 20, bounds: [[1765, 1795, 3510, 3535, 0]] }, // the uncle's house, t922-1380 (its basement has the song on the music map)
    { from: 28, until: 32, bounds: [[1751, 1760, 3773, 3785, 1], [1751, 1760, 3773, 3785, 2]] }, // upstairs at Captain Jensen's, t1502-1614
    { from: 36, until: 40, bounds: [[1442, 1456, 3623, 3648, 0]] }, // Edwards' house, t1860-2117
    { from: 42, until: 42, bounds: [[1618, 1630, 9928, 9948, 0]] }, // the hideout, t2207-2224
  ];

  const STAGE_STARTED = 2;
  const STAGE_PERMITTED = 4;
  const STAGE_INVESTIGATING = 6; // the first piece of evidence is found
  const STAGE_REPORTED = 8; // Hudson has the report; the scene with Betty plays
  const STAGE_SEEN_OFF = 10; // that scene is over; Betty is still there to talk to
  const STAGE_UNCLE = 12;
  const STAGE_BREAK_IN = 14; // the cache offers the window's Climb-through at 13-15 only
  const STAGE_BASEMENT = 16;
  const STAGE_SEARCH_BASEMENT = 18; // the cache offers the basement searches from 17
  const STAGE_READY = 20; // Betty waits to leave for Port Piscarilius
  const STAGE_PISCARILIUS = 22; // Hudson waits outside Jensen's house
  const STAGE_CELL = 24; // in the cell, with Betty to talk to
  const STAGE_WAY_OUT = 26; // the cache offers the cell wall's Remove-plank from 25
  const STAGE_ESCAPED = 28; // out through the gap; Captain Jensen's house is next
  const STAGE_JENSEN = 30; // her body has been inspected
  const STAGE_JENSEN_DONE = 32; // every clue there found: Betty is gone from the cell, with a message on its wall
  const STAGE_DECODE = 34; // the wall is read; the letter can be decoded
  const STAGE_SHAYZIEN = 36; // the war tent scene is done; Edwards' house is next
  const STAGE_EDWARDS = 38; // his body has been inspected
  const STAGE_WORKED_OUT = 40; // Hudson has the report; the message in the island hideout can be read
  const STAGE_HIDEOUT = 42; // down the trapdoor
  const STAGE_FINALE = 44; // the hideout scene is over; Hudson waits outside
  const STAGE_DEPARTED = 46; // he has left; the quest completes
  const STAGE_COMPLETE = 48;

  // The clue varbits. Some count higher: a letter is 1 when found and 2 when read.
  const FLAG_VARBITS = {
    letter: 16801, // 1 taken, 2 read
    hands: 16802,
    wall: 16803, // 1 the head's look towards it, 2 read
    news: 16804, // 1 found, 2 read
    knife: 16805,
    butcherQuestioned: 16806,
    history: 16807, // Betty on her family
    bettyAlibi: 16808,
    hugorAlibi: 16809,
    foundWindow: 16811,
    hosidiusHead: 16812, // 1 missing from the body, 2 found in the compost, 3 the letter in it read
    certificate: 16813, // 1 found, 2 read, 3 Betty asked about the Keystone Lodge
    unfinishedDrink: 16814,
    drinkShelves: 16815,
    uncleJob: 16816, // Betty on her uncle's work
    drinkingHabits: 16817, // Betty on the drinking
    strangerInfo: 16818, // Joyce on strangers
    confrontationInfo: 16819, // the monk on Bernard
    piscHead: 16820,
    piscFeet: 16821,
    drawersBlood: 16822,
    piscTorso: 16823,
    piscDagger: 16824,
    piscWardrobe: 16825,
    piscBed: 16826,
    plankRemoved: 16834,
    shayzienWall: 16827, // 1 the missing eyes, 2 read
    shayzienShelves: 16828,
    shayzienEyes: 16829,
    shayzienVictimInfo: 16830, // Hudson on the victim
    shayzienWitness: 16831, // Kyle
    shayzienHands: 16832,
    landsEndNotify: 16904,
    hosidiusNotify: 16905,
    piscariliusNotify: 16906,
    shayzienNotify: 16907,
  };
  const FLAGS_ATTRIBUTE = "writings-on-the-wall:flags";
  const ASKED_ATTRIBUTE = "writings-on-the-wall:asked";
  /** Set once a save's stage and flags are on the recorded values. */
  const STAGE_VERSION_ATTRIBUTE = "writings-on-the-wall:stage-v2";
  /**
   * The four crime scenes: the stages a clue counts in, and the level each reaches. In all four, live's "uncovered
   * everything" message came with the last varbit of the area to reach its level, so all of them are taken as needed.
   */
  const LANDS_END = {
    notify: "landsEndNotify", from: STAGE_PERMITTED, until: STAGE_REPORTED,
    clues: { letter: 2, hands: 1, wall: 2, news: 2, knife: 1, butcherQuestioned: 1, history: 1, bettyAlibi: 1, hugorAlibi: 1 },
  };
  const HOSIDIUS = {
    notify: "hosidiusNotify", from: STAGE_BASEMENT, until: STAGE_READY,
    clues: { hosidiusHead: 3, certificate: 3, unfinishedDrink: 1, drinkShelves: 1, uncleJob: 1, drinkingHabits: 1, strangerInfo: 1, confrontationInfo: 1 },
  };
  const JENSENS_HOUSE = {
    notify: "piscariliusNotify", from: STAGE_ESCAPED, until: STAGE_JENSEN_DONE, then: STAGE_JENSEN_DONE,
    clues: { piscHead: 1, piscFeet: 1, piscTorso: 1, drawersBlood: 1, piscDagger: 1, piscWardrobe: 1, piscBed: 1 },
  };
  const EDWARDS_HOUSE = {
    notify: "shayzienNotify", from: STAGE_SHAYZIEN, until: STAGE_WORKED_OUT,
    clues: { shayzienWall: 2, shayzienShelves: 1, shayzienEyes: 1, shayzienVictimInfo: 1, shayzienWitness: 1, shayzienHands: 1 },
  };
  const CLUE_AREAS = [LANDS_END, HOSIDIUS, JENSENS_HOUSE, EDWARDS_HOUSE];
  const NOTIFY_MESSAGE = "@mes_hl_pur@You feel like you've probably uncovered everything you can here.";
  const LEARNT_EVERYTHING = "I reckon I've learnt everything I can.";
  const PICK_UP_SOUND = 2582; // pick2: each quest item found
  const HEAD_SOUND = 3769; // string_bow_tie_string: the letter out of the head

  // Interfaces and items (rev 243 gamevals).
  const CERTIFICATE_INTERFACE = 984; // wotw_certificate_hosidius
  const LETTER_HOSIDIUS_INTERFACE = 986; // wotw_letter_hosidius
  const LETTER_LANDS_END_INTERFACE = 987; // wotw_letter_lands_end
  const NEWS_INTERFACE = 988; // wotw_news_lands_end: its two columns are blank until the server fills them
  const NEWS_TEXT = {
    6: "Cutter Meets Justice!<br><br>Celebrations are being held all across the kingdom today, for the deadly killer known as 'The Cutter' has finally breathed his last.<br><br>'The Cutter', whose real name was Joseph Banks, was executed after a lengthy trial, presided over by Judge Jack Holland.",
    8: "Judge Holland, who recently suffered the tragic loss of his wife and eldest daughter, is being praised as a hero. Due to 'The Cutter's' dangerous threats, no other judge was brave enough to oversee the trial.<br><br>Following the trial, Judge Holland announced that he now intends to pass on the baton of justice and retire.",
  };
  const BLOOD_LANDS_END_INTERFACE = 990; // wotw_wall_lands_end
  const JACKS_LETTER = ItemIdentifiers.LETTER_18; // wotw_letter_lands_end
  const NEWSPAPER = ItemIdentifiers.NEWSPAPER_CUTTING; // wotw_news_lands_end
  const BLOODY_KNIFE = ItemIdentifiers.BLOODY_KNIFE_2; // wotw_knife_lands_end
  const HUMAN_HEAD = ItemIdentifiers.HUMAN_HEAD; // wotw_head_hosidius
  const BERNARDS_LETTER = ItemIdentifiers.LETTER_19; // wotw_letter_hosidius
  const CERTIFICATE = ItemIdentifiers.CERTIFICATE_11; // wotw_certificate_hosidius
  // Bottles shown in the item boxes of the two wine clues; the player never gets them.
  const HALF_DRUNK_BOTTLE = 29947; // chilhuac_red
  const SHELF_BOTTLES = [29944, 29955]; // wine_blackbird_red, wine_metztonalli_white

  // Loc ids (the base multi-loc and its variants), from the cache gamevals.
  const BODY_LANDS_END = new Set([50789, 50790, 50791, 50792]);
  const BLOOD_LANDS_END = new Set([50793, 50794, 50795]);
  const SHELVES_LANDS_END = 50798;
  const BUTCHER_BED = 50799;
  const FRONT_DOOR = 50800;
  const BACK_DOOR = 50801;
  const WINDOW = 50803;
  const BODY_BASEMENT = new Set([50804, 50805, 50806]);
  const COMPOST_BIN = 50808;
  const BOOKCASE = 50810;
  const HOUSE = { minX: 1784, maxX: 1789, minY: 3521, maxY: 3527 };
  const WINDOW_INSIDE = { x: 1784 }; // the window is the loc at 1783,3525; the tile east of it is inside the house
  const WINDOW_OUTSIDE = { x: 1783 };
  const CLIMB_ANIMATION = 828; // human_reachforladder: the window and the gap in the cell wall
  const CLIMB_SOUND = 9527; // doti_sneak_in_window_01
  const PLANK_SOUND = 948; // poh_hit_clay
  const PLANK_SOUND_DELAY = 20;
  // Of 2048, clockwise from south.
  const SOUTH_ANGLE = 0;
  const WEST_ANGLE = 512;
  const NORTH_ANGLE = 1024;
  const NORTH_EAST_ANGLE = 1280;
  const EAST_ANGLE = 1536;
  const CLIMB_DOWN_ANIMATION = 827; // the bend down that ladders climb down with
  const BASEMENT_ARRIVAL = { x: 1749, y: 9933 }; // one tile behind Betty
  const HOUSE_LADDER_FOOT = [1788, 3521]; // beside the ladder down (1789,3521)
  const DOOR_OPEN_LEAF = 50802; // wotw_hosidius_door_open
  // Each door: where Betty waits outside it and steps in, where the player stands back to, and the camera. The front
  // door (50800, on its tile's north edge) is as recorded. Nobody recorded the scene from the back door (50801, on its
  // tile's south edge): its marks, camera and lens are matched by eye to footage.
  const DOOR_ENTRY = {
    [FRONT_DOOR]: {
      start: [1785, 3521], waits: [1784, 3519], outside: [1785, 3520], inside: [1785, 3521], back: [1785, 3523], leaf: DOOR_OPEN_LEAF,
      camera: [[1783, 3525, 220], [1788, 3519, 30]],
      // Between the camera and the room: the bookcase, and the wall with the window. [x, y, shape, rotation, loc].
      hidden: [[1784, 3523, 10, 0, BOOKCASE], [1783, 3525, 0, 2, WINDOW], [1783, 3524, 0, 2, 7410], [1783, 3523, 0, 2, 7410], [1783, 3522, 0, 2, 7411]],
    },
    [BACK_DOOR]: {
      start: null, waits: [1788, 3527], outside: [1788, 3527], inside: [1788, 3526], back: [1788, 3524], leaf: BACK_DOOR,
      camera: [[1786, 3520, 600], [1787, 3525, 200]], zoom: 364,
      hidden: [[1784, 3523, 10, 0, BOOKCASE]],
    },
  };
  const UNLOCK_SOUND = 2419;
  const SCENE_BOUNDS = [[1783, 1790, 3519, 3528]];
  // What live puts in place of a loc it hides from a scene's camera.
  const INVISIBLE_WALL = 6926; // invisable_nonblocking_wall
  const INVISIBLE_LOC = 29733; // invisible_type8_nonblocking
  const CAMERA_DO_ZOOM = 42; // camera_do_zoom(fixed, resizable)
  const USUAL_ZOOM = 512;
  const FADE_TICKS = 2;
  const ESCORT_FADE_TICKS = 3; // the moves with a box on the black screen take a tick longer
  // Port Piscarilius (rev 243 gamevals; tiles from the cache map).
  const CELL_WALL = 50812; // wotw_piscarilius_cell_wall: Remove-plank, then Climb-over (varbit wotw_plank_removed)
  const CELL_WALL_TILE = { x: 1787, y: 3782 }; // the cache places the wall on the cell's north edge
  const BODY_JENSEN = new Set([50815, 50816, 50817]); // wotw_armour_stand_piscarilius
  const DRAWERS_JENSEN = 50819; // wotw_drawers_piscarilius
  const WARDROBE_JENSEN = 63314;
  const BED_JENSEN = 63315;
  const BLOOD_CELL = new Set([63309, 63310]); // wotw_blood_piscarilius
  const DRAWERS_INTERFACE = 985; // wotw_drawers_piscarilius
  const BLOOD_CELL_INTERFACE = 991; // wotw_wall_piscarilius
  const CELL = { x: 1787, y: 3780 }; // facing Betty
  const PICK_UP_ANIMATION = 832; // human_pickuptable: reaching for the plank
  // Tile of each ladder in Captain Jensen's house -> whether it goes up.
  const JENSEN_LADDERS = new Map([["1754,3782,0", true], ["1754,3782,1", false], ["1757,3780,1", true], ["1757,3780,2", false]]);
  const CELL_AREA = { minX: 1785, maxX: 1790, minY: 3779, maxY: 3782 };
  const JENSEN_HOUSE = { minX: 1751, maxX: 1760, minY: 3773, maxY: 3785 };
  // Shayzien (rev 243 gamevals).
  const BODY_EDWARDS = new Set([63316, 63317, 63318]); // wotw_bed_shayzien
  const BLOOD_SHAYZIEN = new Set([63320, 63321]); // wotw_blood_shayzien
  const SHELVES_HOSIDIUS = 50809; // wotw_drink_shelves_hosidius
  const SHELVES_SHAYZIEN = 63322; // wotw_drink_shelves_shayzien
  const BLOOD_SHAYZIEN_INTERFACE = 992; // wotw_wall_shayzien
  const WAR_TENT_TRIGGER = new Set(["1496,3635", "1496,3636"]); // the first is recorded; the second is its neighbour
  const WAR_TENT_BOUNDS = [[1480, 1510, 3620, 3660], [1440, 1460, 3620, 3650]]; // the camp, and Edwards' house
  const WAR_TENT_CAMERA = [[1500, 3646, 580], [1496, 3634, 280]];
  const LANDS_END_BOUNDS = [[1505, 1530, 3425, 3455]];
  const LANDS_END_CAMERA = [[1524, 3444, 520], [1518, 3437, 320]];
  const KYLE_NPC_ID = 16875; // wotw_forester "Kyle"
  // The island hideout (rev 243 gamevals).
  const PLANT = 63325; // wotw_hideout_trapdoor_bush "Plant" at 1615,3582
  const HIDEOUT_LADDER = 63326; // wotw_hideout_ladder "Ladder" Climb-up at 1623,9932
  const BLOOD_HIDEOUT = new Set([63327, 63328]); // wotw_blood_hideout
  const HIDEOUT_INTERFACE = 989; // wotw_wall_hideout
  const HIDEOUT_SOUND = 3424; // tol_homonculus_crying
  const HIDEOUT_ARRIVAL = { x: 1623, y: 9933 }; // north of the ladder
  const ISLAND_EXIT = { x: 1616, y: 3581 }; // beside the trapdoor
  const HOODED_NPC_ID = 16852; // wotw_betty_cutscene_hooded "Hooded Figure"
  const BETTY_REVEALED_NPC_ID = 16854; // wotw_betty_cutscene_revealed
  const BETTY_DEAD_NPC_ID = 16855; // wotw_betty_cutscene_revealed_dead
  const HIDEOUT_BOUNDS = [[1610, 1640, 9925, 9950]];
  const FINALE_CAMERAS = {
    struck: [[1620, 9937, 450], [1625, 9943, 50]],
    floor: [[1620, 9939, 280], [1623, 9942, 90]],
    door: [[1621, 9946, 250], [1624, 9936, 20]],
  };
  // The walls live hides from the last two shots, as [x, y, shape, rotation, loc].
  const HIDEOUT_WALL = 17649; // myq3_hideout_wall
  const FLOOR_SHOT_HIDDEN = [9938, 9939, 9940, 9941, 9942, 9943].map((y) => [1620, y, 0, 2, HIDEOUT_WALL]);
  const DOOR_SHOT_HIDDEN = [[1621, 9946, 0, 3, HIDEOUT_WALL]];
  const FINALE_TILES = {
    atWall: [1625, 9942], hooded: [1623, 9937], behind: [[1623, 9941], [1624, 9942]],
    floor: [1623, 9943], betty: [1623, 9941],
    // Single file up the passage, then apart.
    hudson: [[1623, 9935], [1623, 9939]],
    breiman: [[1623, 9934], [1623, 9938], [1622, 9938]],
    campter: [[1623, 9933], [1623, 9938], [1624, 9938]],
  };
  /** Hudson after the finale: the last conversation. */
  const PAPERWORK_LINES = [
    ["N", 16861, "Well... This one is going to have some paperwork to deal with..."],
    ["P", "When did you realise?"],
    ["N", 16861, "Hmm?"],
    ["P", "That it was Betty."],
    ["N", 16861, "She was a suspect from the start. Her history played a part in that, though in truth, she'd likely have been a candidate regardless. In the vast majority of cases, the killer and the victim know each other."],
    ["N", 16861, "That said, it was only after you showed up in Shayzien that she became the primary suspect. Even then, I didn't know for sure... at least, not until you led us to her."],
    ["P", "It would have been nice of you to have been a bit more open with me about everything..."],
    ["N", 16861, "Yes, it would have been, but through your own choices, you made yourself a suspect as well. It's nothing personal, but that is the way of things I'm afraid."],
    ["P", "I suppose..."],
    ["N", 16861, "If it makes you feel better, your work did end up being useful. You found a couple of things we missed, and you did a good job piecing everything together."],
    ["N", 16861, "I can't offer you much as thanks, but I do have an amulet here that might be useful to you."],
    ["N", 16861, "Now, I'd best get to work. We have a lot of tidying up to do. All the best, adventurer."],
  ];
  const KNOCKOUT_ANIMATION = 401; // human_blunt_pound
  const KNOCKOUT_SOUND = 2512; // blackjack_crush
  const KNOCKOUT_DELAY = 10; // client cycles, for both
  const STUNNED_GRAPHIC = 3995; // stunned_4cycle
  const STUNNED_HEIGHT = 92;
  const STUNNED_SOUND = 2727;
  const FALL_ANIMATION = 836; // human_death: falls and stays down
  const COMING_ROUND_ANIMATION = 9433; // human_unconscious_transition_barely_conscious
  const GET_UP_ANIMATION = 11131; // human_sitting_transition_standing
  const SEPPUKU_ANIMATION = 15171; // wotw_human_seppuku
  // [sound, delay in client cycles]: the whoosh up and down, impact, twists, the cry and the fall.
  const SEPPUKU_SOUNDS = [[12852, 10], [12851, 35], [12848, 38], [12850, 60], [12849, 70], [512, 85], [12847, 93], [12846, 113]];
  const HIDEOUT_DOOR = { id: 11783, open: 11782, x: 1623, y: 9936, face: 1 }; // shut in the map; the scene has it open
  const AMULET_OF_SIGHT = ItemIdentifiers.AMULET_OF_SIGHT; // 34762
  const AMULET_PRICE = 1500;
  const BASEMENT_LADDER = 41428; // "Ladder" (Climb-up) at 1750,9933
  const HOUSE_LADDER = 41427; // "Ladder" (Climb-down) at 1789,3521: the way back down to Betty
  const BASEMENT_EXIT = { x: 1788, y: 3521 }; // back up into the house, just west of the ladder

  const startMessage = (player) => questStartMessage(player, "The Writing's on the Wall");

  // Where live had each of them. `wander` covers the tiles the recorded ones walked about on.
  const HUMAN_RUN_ANIMATION = 824;
  const TILES = {
    betty: { x: 1518, y: 3437, angle: EAST_ANGLE },
    hudson: { x: 1520, y: 3441, wander: 2 },
    breiman: { x: 1516, y: 3442, wander: 2 },
    campter: { x: 1511, y: 3429, wander: 2 },
    bettyUncleOutside: { x: 1784, y: 3519, angle: SOUTH_ANGLE },
    bettyUncleInside: { x: 1749, y: 9934, face: [1747, 9936] }, // north-west, to the body
    bettyInspection: { x: 1749, y: 9935 }, // where the player inspects the body, in front of Betty
    joyce: { x: 1774, y: 3525, wander: 3 },
    monk: { x: 1781, y: 3515, wander: 2 },
    piscariliusArrival: { x: 1749, y: 3782 },
    piscariliusBetty: { x: 1749, y: 3783, angle: EAST_ANGLE },
    piscariliusHudson: { x: 1751, y: 3783, angle: WEST_ANGLE },
    cellBetty: { x: 1787, y: 3779, wander: 2 }, // about the cell
    guardOne: { x: 1752, y: 3781, angle: WEST_ANGLE },
    guardTwo: { x: 1756, y: 3774, angle: SOUTH_ANGLE },
    tentPlayer: { x: 1497, y: 3631 },
    tentPlayerStop: { x: 1497, y: 3635 },
    tentHudson: { x: 1497, y: 3643 },
    tentHudsonStop: { x: 1497, y: 3638 },
    tentBreiman: { x: 1498, y: 3645 },
    tentBreimanStop: { x: 1498, y: 3639 },
    shayzienArrival: { x: 1448, y: 3632 },
    shayzienStop: { x: 1448, y: 3637 },
    shayzienHudson: { x: 1450, y: 3639, wander: 1 },
    shayzienBreiman: { x: 1444, y: 3637, wander: 2 },
    shayzienCampter: { x: 1450, y: 3643, wander: 2 },
    kyle: { x: 1452, y: 3629, wander: 1 },
    hudsonHideout: { x: 1617, y: 3581 }, // by the trapdoor
    hudsonAdministration: { x: 1521, y: 3567 }, // the Wiki's pin
  };

  let quest;
  const tracked = new WeakMap();

  // --- state ----------------------------------------------------------------------------------

  const stageOf = (player) => quest.getStage(player);
  const objectAttr = (player, key) => (player.getAttribute(key) && typeof player.getAttribute(key) === "object" ? player.getAttribute(key) : {});
  const flagsOf = (player) => objectAttr(player, FLAGS_ATTRIBUTE);
  const flagLevel = (player, name) => Number(flagsOf(player)[name]) || 0;
  const levelNeeded = (name) => CLUE_AREAS.find(({ clues }) => name in clues)?.clues[name] ?? 1;
  const hasFlag = (player, name) => flagLevel(player, name) >= levelNeeded(name);
  const foundAny = (player, { clues }) => Object.keys(clues).some((name) => flagLevel(player, name) > 0);
  const foundAll = (player, area) => flagLevel(player, area.notify) > 0;
  const askedOf = (player) => objectAttr(player, ASKED_ATTRIBUTE);

  function sendFlags(player) {
    const flags = flagsOf(player);
    const sender = player.getPacketSender();
    for (const [name, varbit] of Object.entries(FLAG_VARBITS)) sender.sendVarbit(varbit, Number(flags[name]) || 0);
  }

  /** Raises a clue to `level`. The one that completes its area sends live's message and the area's `notify` varbit. */
  function setFlag(player, name, level = 1) {
    if (flagLevel(player, name) >= level) return;
    const flags = { ...flagsOf(player), [name]: level };
    const stage = stageOf(player);
    const area = CLUE_AREAS.find(({ clues, from, until }) => name in clues && stage >= from && stage < until);
    const completed = area && !flags[area.notify] && Object.entries(area.clues).every(([clue, needed]) => (flags[clue] ?? 0) >= needed);
    if (completed) flags[area.notify] = 1;
    player.setAttribute(FLAGS_ATTRIBUTE, flags);
    sendFlags(player);
    if (area === LANDS_END && stage === STAGE_PERMITTED) setStage(player, STAGE_INVESTIGATING);
    if (!completed) return;
    player.sendMessage(NOTIFY_MESSAGE);
    if (area.then) setStage(player, area.then);
  }

  function asked(player, key) {
    player.setAttribute(ASKED_ATTRIBUTE, { ...askedOf(player), [key]: true });
  }

  function setStage(player, stage) {
    quest.setStage(player, stage);
    syncNpcs(player);
  }

  const spot = ([x, y]) => new Location(x, y, 0);
  const sound = (player, id, delay = 0) => player.getPacketSender().sendSoundEffect(id, 1, delay, 255);
  const animate = (mobile, id, delay = 0) => mobile.performAnimation(new api.core.Animation(id, delay));

  const meetsRequirements = (player) => {
    const skills = player.getSkillManager();
    return skills.getMaxLevel(Skill.AGILITY) >= AGILITY_REQUIREMENT && skills.getMaxLevel(Skill.THIEVING) >= THIEVING_REQUIREMENT;
  };

  // --- spawned NPCs ---------------------------------------------------------------------------

  function mapOf(player) {
    let map = tracked.get(player);
    if (!map) tracked.set(player, (map = new Map()));
    return map;
  }

  function spawn(player, key, id, tile) {
    const map = mapOf(player);
    if (map.get(key)?.getId?.() === id) return map.get(key);
    remove(player, key);
    const npc = api.spawnNpc({ id, x: tile.x, y: tile.y, z: 0, owner: player, ownerOnly: true, wanderRadius: tile.wander ?? 0 });
    if (npc) map.set(key, npc);
    // A tick on, so the client already has the NPC when it is told to turn.
    // A standing NPC goes back to its spawn facing unless an angle is held.
    if (npc && tile.angle !== undefined) npc.setFaceAngle(tile.angle);
    if (npc && tile.face) Scenes.later(player, 1, () => npc.holdFaceTile(spot(tile.face)));
    return npc;
  }

  function remove(player, key) {
    const map = tracked.get(player);
    const npc = map?.get(key);
    if (!npc) return;
    api.removeNpc(npc);
    map.delete(key);
  }

  /** The cache's visibility windows: who stands where at each stage. A scene has only its own cast. */
  function syncNpcs(player) {
    if (!player) return;
    const stage = stageOf(player);
    const staged = Scenes.get(player) !== null;
    const at = (key, show, id, tile) => (show && !staged ? spawn(player, key, id, tile) : remove(player, key));
    at("hudson", stage <= STAGE_REPORTED, HUDSON_NPC_ID, TILES.hudson);
    at("breiman", stage <= STAGE_REPORTED, BREIMAN_NPC_ID, TILES.breiman);
    at("campter", stage <= STAGE_REPORTED, CAMPTER_NPC_ID, TILES.campter);
    at("betty-lands-end", stage <= STAGE_UNCLE, BETTY_NPC_ID, TILES.betty);
    at("betty-outside", stage >= STAGE_UNCLE && stage < STAGE_BASEMENT, BETTY_NPC_ID, TILES.bettyUncleOutside);
    at("betty-inside", stage >= STAGE_BASEMENT && stage <= STAGE_READY, BETTY_NPC_ID, TILES.bettyUncleInside);
    at("joyce", stage >= STAGE_UNCLE && stage < STAGE_PISCARILIUS, JOYCE_NPC_ID, TILES.joyce);
    at("monk", stage >= STAGE_UNCLE && stage < STAGE_PISCARILIUS, MONK_NPC_ID, TILES.monk);
    at("betty-piscarilius", stage === STAGE_PISCARILIUS, BETTY_NPC_ID, TILES.piscariliusBetty);
    at("hudson-piscarilius", stage === STAGE_PISCARILIUS, HUDSON_NPC_ID, TILES.piscariliusHudson);
    at("guard-one", stage >= STAGE_PISCARILIUS && stage <= STAGE_JENSEN_DONE, GUARD_ONE_NPC_ID, TILES.guardOne);
    at("guard-two", stage >= STAGE_PISCARILIUS && stage <= STAGE_JENSEN_DONE, GUARD_TWO_NPC_ID, TILES.guardTwo);
    at("betty-cell", stage >= STAGE_CELL && stage < STAGE_JENSEN_DONE, BETTY_NPC_ID, TILES.cellBetty);
    const shayzien = stage >= STAGE_SHAYZIEN && stage <= STAGE_WORKED_OUT;
    at("hudson-shayzien", shayzien, HUDSON_NPC_ID, TILES.shayzienHudson);
    at("breiman-shayzien", shayzien, BREIMAN_NPC_ID, TILES.shayzienBreiman);
    at("campter-shayzien", shayzien, CAMPTER_NPC_ID, TILES.shayzienCampter);
    at("kyle", shayzien, KYLE_NPC_ID, TILES.kyle);
    at("hudson-hideout", stage === STAGE_FINALE, HUDSON_NPC_ID, TILES.hudsonHideout);
    at("hudson-administration", stage >= STAGE_DEPARTED, HUDSON_NPC_ID, TILES.hudsonAdministration);
  }

  // --- dialogue -------------------------------------------------------------------------------

  /**
   * Plays a script: ["N", npcId, text], ["P", text], ["S", text] (a box), ["I", itemId, text] and ["D", itemId, itemId, text] (item
   * boxes), ["A", fn] (an action when reached), ["O", title, [[label, fn], ...]] (a menu) and ["E", fn] (runs as the next
   * entry comes up, as live sets its varbits).
   */
  function play(player, script) {
    const chain = new DialogueChainBuilder();
    const entries = script.filter(([kind]) => kind !== "E");
    const effects = new Map();
    script.forEach((entry, index) => { if (entry[0] === "E") effects.set(script[index + 1], entry[1]); });
    entries.forEach((entry, index) => {
      const [kind] = entry;
      if (kind === "N") chain.add(new NpcDialogue(index, entry[1], entry[2]));
      else if (kind === "P") chain.add(new PlayerDialogue(index, entry[1]));
      else if (kind === "S") chain.add(new StatementDialogue(index, entry[1]));
      else if (kind === "I") chain.add(new ItemStatementDialogue(index, entry[1], entry[2]));
      else if (kind === "D") chain.add(new DoubleItemStatementDialogue(index, entry[1], entry[2], entry[3]));
      else if (kind === "A") chain.add(new ActionDialogue(index, { execute: () => {
        // An action leaves the last line's box up: with nothing after it, close that first or it sits there dead.
        if (index === entries.length - 1) player.getPacketSender().sendInterfaceRemoval();
        entry[1]();
      } }));
      else if (kind === "O") {
        const options = entry[2];
        chain.add(new OptionDialogue(index, {
          executeOption(option) {
            const choice = options[Number(option) - 1];
            if (choice?.[1]) choice[1]();
            else player.getPacketSender().sendInterfaceRemoval();
          },
        }, ...options.map((option) => option[0])).setTitle(entry[1]));
      }
      if (effects.has(entry)) runOnShow(chain.getDialogues().get(index), effects.get(entry));
    });
    chain.add(new EndDialogue(entries.length));
    player.getDialogueManager().startDialogues(chain);
  }

  /** Once, though a box that is redrawn is sent again. */
  function runOnShow(dialogue, effect) {
    const send = dialogue.send.bind(dialogue);
    let shown = false;
    dialogue.send = (player) => {
      if (!shown) effect();
      shown = true;
      send(player);
    };
  }

  /**
   * A conversation as [speaker, text, clue, level] lines: "P" is the player, anything else the NPC; a line that names a clue
   * finds it as it comes up.
   */
  const spoken = (player, npcId, lines) => lines.flatMap(([who, text, clue, level]) => [
    ...(clue ? [["E", () => setFlag(player, clue, level)]] : []),
    who === "P" ? ["P", text] : ["N", npcId, text],
  ]);

  function say(player, npcId, lines) {
    play(player, spoken(player, npcId, lines));
  }

  /**
   * A menu of questions, back after each answer without the one just asked. `menu()` gives, for the moment it opens,
   * { questions: [[label, lines]], first: [label, fn] above them, exit, farewell }. Without an `exit` it is live's "Actually, I'll
   * be back later.", or "That's all for now." once something has been asked.
   */
  function questionMenu(player, npcId, key, menu, last = null) {
    const { questions, first, exit: exitLabel, farewell } = menu();
    const any = questions.some(([label]) => askedOf(player)[`${key}:${label}`]);
    const exit = exitLabel ?? (any ? "That's all for now." : "Actually, I'll be back later.");
    play(player, [["O", "Select an option", [
      ...(first ? [first] : []),
      ...questions.filter(([label]) => label !== last).map(([label, lines]) => [label, () => {
        asked(player, `${key}:${label}`);
        play(player, [...spoken(player, npcId, lines), ["A", () => questionMenu(player, npcId, key, menu, label)]]);
      }]),
      [exit, () => say(player, npcId, [["P", exit], ...(farewell ? [["N", farewell]] : [])])],
    ]]]);
  }

  // --- Stray clicks ----------------------------------------------------------------------------

  /** Players in a conversation that carries the story on from a scene. */
  const locked = new WeakSet();
  /** Hudson's leave is still being read: the investigation's song waits for it (rsprox 243/923220 t210-215, 243/923503 t232-236). */
  const hearing = new WeakSet();
  /** A play that a stray click cannot close; its last action must call `locked.delete`. */
  function lockedPlay(player, entries) {
    locked.add(player);
    play(player, entries);
  }

  /** Players being moved on a black screen, outside a scene. */
  const held = new WeakSet();

  /** Clicks do nothing while a scene, a move or one of their conversations is running (holdSceneClicks). */
  function isHeld(player) {
    // A lock with no box left up is stale: never leave a player unable to act.
    if (locked.has(player) && !Scenes.chatOpen(player)) locked.delete(player);
    return Scenes.get(player) !== null || locked.has(player) || held.has(player);
  }

  /** How often each player has died: what was waiting to happen to them then does not. */
  const deaths = new WeakMap();
  const deathsOf = (player) => deaths.get(player) ?? 0;

  /** Runs `then` after `ticks`, whatever the player clicks meanwhile, unless they have logged out or died. */
  function afterTicks(player, ticks, then) {
    const before = deathsOf(player);
    Scenes.later({}, ticks, () => { if (player.isRegistered?.() !== false && deathsOf(player) === before) then(); });
  }

  /** A death ends whatever was playing; the stage reached is kept, and each scene can be played again or carried on from. */
  function died({ player }) {
    if (!player || !isHeld(player)) return;
    deaths.set(player, deathsOf(player) + 1);
    locked.delete(player);
    if (Scenes.get(player)) Scenes.end(player, false);
    if (!held.has(player)) return;
    release(player);
    Scenes.fade(player, false);
  }

  function release(player) {
    held.delete(player);
    Scenes.controls(player, false);
  }

  /** A box with no continue. */
  function heldMessage(player, text) {
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
      new ActionDialogue(0, { execute: () => StatementDialogue.send(player, text, false) }, true)
    ));
  }

  /**
   * A move told in a box: the box over the fade to black, `moved` once it is black, and the same box again, now with its
   * continue, as the screen comes back `backIn` ticks later.
   */
  function escort(player, { text, backIn, moved }) {
    held.add(player);
    Scenes.controls(player, true);
    heldMessage(player, text);
    Scenes.fade(player, true);
    afterTicks(player, ESCORT_FADE_TICKS, () => {
      moved();
      afterTicks(player, backIn, () => {
        Scenes.fade(player, false);
        release(player);
        play(player, [["S", text]]);
      });
    });
  }

  /** Moves the player and turns them once the teleport has landed. */
  function moveFacing(player, at, facing) {
    player.moveTo(spot(at));
    afterTicks(player, 1, () => player.forcePositionToFace(spot(facing)));
  }

  // --- Betty ----------------------------------------------------------------------------------

  function startQuest(player) {
    if (stageOf(player) !== 0) return;
    play(player, [
      ["P", "Of course."],
      ["E", () => {
        if (stageOf(player) !== 0) return;
        setStage(player, STAGE_STARTED);
        player.sendMessage(startMessage(player));
      }],
      ["N", BETTY_NPC_ID, "Thank you. Talk to Sergeant Hudson. He's in charge of the investigation. You'll need his permission to help."],
    ]);
  }

  function talkBetty(event) {
    const { player, npcId } = event;
    if (npcId !== BETTY_NPC_ID) return false;
    const stage = stageOf(player);
    if (stage === 0) {
      const open = [
        ["P", "Hello there. Who are you?"],
        ["N", BETTY_NPC_ID, "Oh... Hello. The name's Betty."],
        ["P", "You seem upset. What's wrong?"],
      ];
      if (!meetsRequirements(player)) {
        play(player, [...open, ["N", BETTY_NPC_ID, "Nothing you can help me with."]]);
        return true;
      }
      play(player, [
        ...open,
        ["N", BETTY_NPC_ID, "My father, Jack. He's been murdered! The authorities are here, but they don't seem to care! I don't know what to do."],
        ["P", "Well, maybe I could help. I could do some investigating of my own."],
        ["N", BETTY_NPC_ID, "You... You'd do that?"],
        ["O", "Start The Writing's on the Wall quest?", [
          ["Yes.", () => startQuest(player)],
          ["No.", () => say(player, BETTY_NPC_ID, [
            ["P", "Well... No. Sorry, but I don't have time. I hope it all works out for you though."],
            ["N", "I... Thank you."],
          ])],
        ]],
      ]);
    } else if (stage === STAGE_STARTED) {
      say(player, BETTY_NPC_ID, [["N", "Have you spoken to Sergeant Hudson yet?"], ["P", "Not yet."], ["N", "Please hurry."]]);
    } else if (stage >= STAGE_PERMITTED && stage <= STAGE_REPORTED) {
      landsEndBetty(player);
    } else if (stage === STAGE_SEEN_OFF) {
      meetAtUncles(player);
    } else if (stage === STAGE_UNCLE && player.getLocation().getX() <= LANDS_END_BOUNDS[0][1]) {
      say(player, BETTY_NPC_ID, [
        ["N", "Thank you for agreeing to help. My uncle lives south of Hosidius, just north west of the Tithe Farm."],
        ["P", "I'll meet you there soon."],
      ]);
    } else if (stage >= STAGE_UNCLE && stage < STAGE_BASEMENT) {
      uncleOutside(player, stage);
    } else if (stage >= STAGE_BASEMENT && stage <= STAGE_READY) {
      uncleBasement(player, stage);
    } else if (stage === STAGE_CELL) {
      cellTalk(player);
    } else if (stage === STAGE_WAY_OUT) {
      say(player, BETTY_NPC_ID, [["N", "Have you found a way out yet?"], ["P", "Not yet."], ["N", "Please hurry. We need to find out what's happened."]]);
    } else if (stage === STAGE_ESCAPED && !foundAny(player, JENSENS_HOUSE)) {
      say(player, BETTY_NPC_ID, [["N", "What are you doing back here? You need to get over to Captain Jensen's house and then investigate whatever has happened there! Hurry!"], ["P", "I'll go right away."]]);
    }
    // Always ours: unhandled, this Betty would answer with Port Sarim's shopkeeper's lines. The Wiki has
    // no line for her once Jensen's body has been seen, so she says nothing.
    return true;
  }

  function landsEndBetty(player) {
    const opening = foundAll(player, LANDS_END)
      ? [["N", "Have you found anything yet?"],
        ["P", "Nothing totally solid, but I've definitely uncovered some things that the authorities will want to know about."],
        ["N", "I guess you should let Sergeant Hudson know."]]
      : [["N", "Have you found anything yet?"],
        ["P", foundAny(player, LANDS_END) ? "I've found a few things, but I think there's still more to uncover." : "Not yet."],
        ["N", "Please hurry."]];
    const questions = [
      ["Did you see or hear anything before your father's death?", [
        ["P", "Did you see or hear anything before your father's death?"],
        ["N", "No, I wasn't here when it happened. I was doing some shopping up in Shayzien. Everything seemed normal when I left, but then I came back and I found him like... like that...", "bettyAlibi"],
      ]],
      ["Do you know why someone would want your father dead?", [
        ["P", "Do you know why someone would want your father dead?"],
        ["N", "Maybe... but... it surely can't be possible..."],
        ["P", "What is it?"],
        ["N", "It was a long time ago, when I was just a child. My mother and sister were murdered, right here in Land's End, but they never found the killer..."],
        ["N", "My father used to be a judge you see. A lot of criminals would have considered him an enemy. Most likely one of them killed my family to get to him."],
        ["N", "But that was so long ago... Could they really have come back now?"],
        ["P", "Hopefully not, but we can't rule anything out at this point.", "history"],
      ]],
    ];
    play(player, [
      ...spoken(player, BETTY_NPC_ID, opening),
      ["A", () => questionMenu(player, BETTY_NPC_ID, "betty", () => ({ questions, exit: "I'll get back to it." }))],
    ]);
  }

  /** Still at her father's house, once Hudson has gone. */
  function meetAtUncles(player) {
    play(player, [
      ["P", "Would you like me to take you to Hosidius?"],
      ["N", BETTY_NPC_ID, "No. Thank you, but I'd like some time alone. A quiet walk is the sort of thing I need. But..."],
      ["P", "What is it?"],
      ["N", BETTY_NPC_ID, "I shouldn't ask any more of you... but I just don't trust the authorities to see this through. Could you meet me at my uncle's house? I want to talk through everything a bit more."],
      ["P", "Of course. It's not a problem."],
      ["E", () => setStage(player, STAGE_UNCLE)],
      ["N", BETTY_NPC_ID, "Thank you. My uncle lives south of the city itself, just north west of the Tithe Farm. I'll meet you there."],
    ]);
  }

  function uncleOutside(player, stage) {
    if (stage === STAGE_BREAK_IN) {
      say(player, BETTY_NPC_ID, [["N", "Have you found a way inside yet?"], ["P", "Not yet. I'll keep working on it."], ["N", "Thanks. This is very unusual..."]]);
      return;
    }
    play(player, [
      ["N", BETTY_NPC_ID, "You made it."],
      ["P", "Hey, Betty. Is your uncle not around?"],
      ["N", BETTY_NPC_ID, "I don't know... The doors are locked, which is very odd..."],
      ["P", "He doesn't normally lock them?"],
      ["N", BETTY_NPC_ID, "No. This is a very safe area. He never normally needs to."],
      ["E", () => setStage(player, STAGE_BREAK_IN)],
      ["P", "Curious... Let me see if I can find a way inside."],
    ]);
  }

  function uncleBasement(player, stage) {
    if (stage === STAGE_READY) {
      play(player, [["N", BETTY_NPC_ID, "Are you ready to go to Port Piscarilius?"], leaveMenu(player)]);
      return;
    }
    // Closed before her last line there: she has said enough to search.
    if (stage === STAGE_BASEMENT) setStage(player, STAGE_SEARCH_BASEMENT);
    const menu = () => ({
      first: foundAll(player, HOSIDIUS) ? [LEARNT_EVERYTHING, () => basementReport(player)] : null,
      questions: [
        ["Do you know why someone would want your uncle dead?", [
          ["P", "Do you know why someone would want your uncle dead?"],
          ["N", "No. Uncle Bernard wasn't like my father, working some dangerous job. Before he retired, he was just a clerical assistant. He spent his days filing papers! He wasn't even a proper member of the army!", "uncleJob"],
        ]],
        ...(hasFlag(player, "unfinishedDrink") ? [["Was your uncle a big drinker?", [
          ["P", "Was your uncle a big drinker?"],
          ["N", "I suppose so. He was always a big fan of wine."],
          ["P", "Would he drink with others, or alone?"],
          ["N", "Mostly alone. He liked his privacy. He'd always be happy to get a bottle or two out if he did have visitors though. He'd always insist on me or my father having at least one drink with him if we visited.", "drinkingHabits"],
        ]]] : []),
        ...(flagLevel(player, "certificate") > 0 ? [["Have you heard of the Keystone Lodge?", [
          ["P", "Have you heard of the Keystone Lodge?"],
          ["N", "Yes... It was some special group Uncle Bernard was part of. Father was a member as well. I don't really know what it was all about. Something to do with self- betterment for the good of all, I think."],
          ["N", "It all seemed a bit silly to me, but it kept them happy, at least... until the group closed down a few months ago."],
          ["P", "Do you know why it closed?"],
          ["N", "Lack of new members apparently.", "certificate", 3],
        ]]] : []),
      ],
      exit: "I'll get back to it.",
    });
    play(player, [
      ["N", BETTY_NPC_ID, "Have you found anything yet?"],
      ["P", foundAny(player, HOSIDIUS) ? "I've found a few things, but I think there's still more to uncover." : "Not yet."],
      ["N", BETTY_NPC_ID, "Okay..."],
      ["A", () => questionMenu(player, BETTY_NPC_ID, "betty-uncle", menu)],
    ]);
  }

  const leaveMenu = (player) => ["O", "Select an option", [
    ["Let's get going.", () => depart(player)],
    ["I need to do something else first.", () => say(player, BETTY_NPC_ID, [["P", "I need to do something else first."], ["N", "Okay... Just, please don't take too long."]])],
  ]];

  /** Everything at Bernard's house: "Yes" is the recorded answer, "Not yet" goes on with the Wiki's version of the talk. */
  function basementReport(player) {
    const ready = [
      ["E", () => setStage(player, STAGE_READY)],
      ["N", BETTY_NPC_ID, "Okay... Just let me know when you're ready to go."],
      leaveMenu(player),
    ];
    play(player, [
      ["P", LEARNT_EVERYTHING],
      ["N", BETTY_NPC_ID, "And?"],
      ["P", "I've found a few things that might be of note, but the main one is that I found some symbols, just like the ones back at your home."],
      ["N", BETTY_NPC_ID, "Symbols? What do they mean?"],
      ["P", "They seem to be part of some sort of cipher. There was also a letter back at your home that had the same symbols on it."],
      ["N", BETTY_NPC_ID, "A cipher...? I don't understand. Why would the killer be doing this?"],
      ["P", "I'm not sure, but it seems they want us to translate the letter."],
      ["N", BETTY_NPC_ID, "And? Can you do that? Can you translate it?"],
      ["O", "Select an option", [
        ["Yes, I think so.", () => play(player, [
          ["P", "Yes, I think so."],
          ["N", BETTY_NPC_ID, "Then... maybe we can work out who the killer is... Maybe we can stop them!"],
          ["P", "Maybe, but to do that, we'll need to go to Sergeant Hudson."],
          ["N", BETTY_NPC_ID, "No... We can't trust him! This kingdom is rotten to its core. It's the very thing my father spent so long fighting. We can't trust anyone of authority here!"],
          ["N", BETTY_NPC_ID, "But... my father... he was good friends with a Shayzien captain, before they both retired. Captain Jensen is her name. She was one of the good ones. She can help us. I trust her."],
          ["P", "Hmm... Alright, where can we find her?"],
          ["N", BETTY_NPC_ID, "She lives in Port Piscarilius now."],
          ["P", "I see. In that case, let's head over there."],
          ...ready,
        ])],
        ["Not yet I don't think.", () => play(player, [
          ["P", "Not yet I don't think."],
          ["N", BETTY_NPC_ID, "But... if they're leaving clues, yet you don't have enough to translate the letter yet, that can only mean..."],
          ["P", "They plan to strike again... if they haven't already. Betty, we need to get you to safety. We need to go to Sergeant Hudson."],
          ["N", BETTY_NPC_ID, "No... We can't trust him! This kingdom is rotten to its core. It's the very thing my father spent so long fighting. We can't trust anyone of authority here."],
          ["P", "Surely there must be someone?"],
          ["N", BETTY_NPC_ID, "My father... he was good friends with a Shayzien captain, before they both retired. Captain Jensen is her name. She was one of the good ones. She can help us. I trust her."],
          ["P", "Hmm... Alright, where can we find her?"],
          ["N", BETTY_NPC_ID, "She lives in Port Piscarilius now."],
          ["P", "In that case, let's head over there. It's not safe for you to travel alone, so we'll go together."],
          ...ready,
        ])],
      ]],
    ]);
  }

  /** "Let's get going.": to Port Piscarilius, where Sergeant Hudson waits to be spoken to. */
  function depart(player) {
    play(player, [["P", "Let's get going."], ["A", () => {
      if (stageOf(player) !== STAGE_READY || held.has(player)) return;
      escort(player, {
        text: "You depart for Port Piscarilius with Betty.",
        backIn: 2,
        moved: () => {
          const { x, y } = TILES.piscariliusArrival;
          setStage(player, STAGE_PISCARILIUS);
          takeAll(player, CERTIFICATE);
          moveFacing(player, [x, y], [x + 1, y]);
        },
      });
    }]]);
  }

  function toCell(player, stage = null) {
    if (stage !== null) setStage(player, stage);
    moveFacing(player, [CELL.x, CELL.y], [TILES.cellBetty.x, TILES.cellBetty.y]);
  }

  /** Hudson outside Captain Jensen's house: the arrest. */
  function arrest(player) {
    play(player, [
      ["N", HUDSON_NPC_ID, "So here you are."],
      ["P", "Sergeant Hudson? What is this?"],
      ["N", HUDSON_NPC_ID, "What this is, is the two of you now being suspects in a murder investigation. You were spotted at a crime scene, and yet you chose not to report what happened there."],
      ["P", "Hang on! We can explain!"],
      ["N", HUDSON_NPC_ID, "I hope you can, and you will very much get your chance to do so. Corporal, find a cell for them in the local guardhouse. We'll question them once we're done here."],
      ["A", () => {
        if (stageOf(player) !== STAGE_PISCARILIUS || held.has(player)) return;
        escort(player, {
          text: "The corporal escorts you and Betty to a cell in the nearby guardhouse.",
          backIn: 1,
          moved: () => toCell(player, STAGE_CELL),
        });
      }],
    ]);
  }

  function cellTalk(player) {
    play(player, [
      ["N", BETTY_NPC_ID, "No, no, no! This can't be happening..."],
      ["N", BETTY_NPC_ID, "Can't those fools see what they're doing?! Something horrible is happening, and rather than doing anything about it, they just throw us in a cell instead!"],
      ["P", "They're not wrong though. We did fail to report a murder to them."],
      ["N", BETTY_NPC_ID, "With good reason!"],
      ["P", "Well, let's hope we can explain that to them when they come to question us."],
      ["N", BETTY_NPC_ID, "What? We can't just stay here! Don't you see? They were already here when we arrived! They can't have known where we were going. Something bad must have happened! We need to find out what!"],
      ["P", "How? Betty, we're locked in a cell."],
      ["N", BETTY_NPC_ID, "This is hardly the Shayzien Prison. These walls are rotting away! There must be a way through one of them."],
      ["P", "Perhaps, but breaking out of here is going to make us look even more guilty!"],
      ["N", BETTY_NPC_ID, "We don't have a choice. You need to get out of here, get over to Captain Jensen's house and then investigate whatever has happened there."],
      ["P", "And what about you?"],
      ["N", BETTY_NPC_ID, "I'll stay here. I can throw the guards off your scent if they find out you're gone. And if the killer is after me, I'll hopefully be a little bit safer here... for now at least."],
      ["E", () => setStage(player, STAGE_WAY_OUT)],
      ["P", "Hmm... Alright, I'll see if I can find a way out."],
    ]);
  }

  // --- scenes ---------------------------------------------------------------------------------

  const hiddenLoc = (id, [x, y, shape, rotation]) => new GameObject(id, spot([x, y]), shape, rotation, null);

  /** Takes what stands before a scene's camera out of its owner's sight, as live does; `locs` are [x, y, shape, rotation, loc]. */
  function hideLocs(player, scene, locs) {
    for (const loc of locs) player.getPacketSender().sendObject(hiddenLoc(loc[2] === 0 ? INVISIBLE_WALL : INVISIBLE_LOC, loc));
    scene.hidden = [...(scene.hidden ?? []), ...locs];
  }

  function showLocs(player, scene) {
    for (const loc of scene.hidden ?? []) player.getPacketSender().sendObject(hiddenLoc(loc[4], loc));
    scene.hidden = [];
  }

  /**
   * Fades out into a scene and calls `begin` on the black screen, with what it stages with. Its lines can't be closed; a
   * line that goes anyway ends the scene, so the player can always play it again.
   */
  function openScene(player, name, bounds, begin) {
    let talking = false;
    const scene = Scenes.open(player, name, bounds, {
      process: (mobile) => { if (mobile === player && talking && !Scenes.chatOpen(player)) Scenes.end(player, false); },
    });
    scene.returnTo = player.getLocation().clone();
    // Walked, whatever the player's run setting.
    scene.wasRunning = player.isRunningReturn();
    player.setRunning(false);
    const later = (ticks, then) => Scenes.later(scene, ticks, then);
    const letGo = (npc) => npc.setFaceAngle(null).holdFaceTile(null);
    const stand = (id, tile, angle) => Scenes.actor(scene, id, [...tile, 0]).setFaceAngle(angle);
    const look = (npc, tile) => letGo(npc).holdFaceTile(spot(tile));
    const face = (tile) => player.forcePositionToFace(spot(tile));
    /** Sends a mobile to a tile, round what is in the way. A held player takes no walk, so they are let go for it. */
    const walk = (mobile, [x, y]) => {
      if (mobile === player) player.getMovementQueue().setBlockMovement(false);
      else letGo(mobile);
      api.core.PathFinder.calculateWalkRoute(mobile, x, y);
    };
    const arrived = (mobile, tile, then, ticks = 0) => later(1, () => {
      const here = mobile.getLocation();
      if ((here.getX() !== tile[0] || here.getY() !== tile[1]) && ticks < 12) return arrived(mobile, tile, then, ticks + 1);
      if (mobile === player) player.getMovementQueue().reset().setBlockMovement(true);
      then();
    });
    const walkTo = (mobile, [tile, ...rest], then = () => {}) => {
      walk(mobile, tile);
      arrived(mobile, tile, () => (rest.length ? walkTo(mobile, rest, then) : then()));
    };
    /** `then` null leaves the script's own menu to carry on. */
    const line = (script, then) => {
      talking = true;
      play(player, then ? [...script, ["A", () => { talking = false; Scenes.hold(player); then(); }]] : script);
    };
    const film = ([camera, target], unlocked) => {
      player.getPacketSender().sendCameraUnlock(unlocked);
      scene.filmed = true;
      Scenes.camera(player, camera, target);
    };
    const blackOut = (then, ticks = FADE_TICKS) => {
      Scenes.fade(player, true);
      later(ticks, then);
    };
    Scenes.controls(player, true, true);
    // The chatbox stays empty, with nothing to type into, whenever nobody is speaking.
    Scenes.hold(player);
    blackOut(() => {
      Scenes.hideTabs(player);
      syncNpcs(player);
      begin({ scene, later, stand, look, face, walk, arrived, walkTo, line, film, blackOut });
    });
  }

  /** Out of a scene, on its black screen, to `at`: in view two ticks later, then `walkTo` if there is one, and `then`. */
  function leaveScene(player, scene, { at, facing, walkTo, then }) {
    const wasRunning = scene.wasRunning;
    scene.finished = true;
    scene.returnTo = null;
    Scenes.end(player, false);
    player.getPacketSender().sendInterfaceRemoval();
    held.add(player);
    Scenes.controls(player, true);
    if (facing) moveFacing(player, at, facing);
    else player.moveTo(spot(at));
    if (walkTo) {
      player.setRunning(false);
      afterTicks(player, 1, () => {
        player.getMovementQueue().setBlockMovement(false);
        api.core.PathFinder.calculateWalkRoute(player, ...walkTo);
      });
    }
    afterTicks(player, 2, () => Scenes.fade(player, false));
    afterTicks(player, walkTo ? 2 + Math.abs(walkTo[1] - at[1]) : 4, () => {
      if (wasRunning) player.setRunning(true);
      release(player);
      then?.();
    });
  }

  /** Hudson tells Betty the investigation moves on. */
  function seeingBettyOff(player) {
    const hudsonAt = [1519, 3439], playerAt = [1520, 3438], bettyAt = [TILES.betty.x, TILES.betty.y];
    openScene(player, "Hudson and Betty", LANDS_END_BOUNDS, ({ scene, later, stand, look, face, walk, arrived, line, film, blackOut }) => {
      setStage(player, STAGE_REPORTED);
      moveFacing(player, [1520, 3443], [1520, 3442]);
      const hudson = stand(HUDSON_CUTSCENE_NPC_ID, [1519, 3444], SOUTH_ANGLE);
      const betty = stand(BETTY_CUTSCENE_NPC_ID, bettyAt, EAST_ANGLE);
      later(1, () => {
        film(LANDS_END_CAMERA, false);
        walk(player, playerAt);
        walk(hudson, hudsonAt);
        later(1, () => Scenes.fade(player, false));
        arrived(hudson, hudsonAt, () => arrived(player, playerAt, () => {
          face(bettyAt);
          look(hudson, bettyAt);
          look(betty, hudsonAt);
          line([
            ["N", HUDSON_NPC_ID, "Right, I think we've done all we need to here. Someone will be out soon to take care of your father's body. In the meantime, Betty, do you have anywhere else you can go?"],
            ["N", BETTY_NPC_ID, "To my uncle's south of Hosidius, but... is that it? You're not going to do anything else?"],
            ["N", HUDSON_NPC_ID, "We'll continue our investigation back at the Shayzien Administration. We have some leads to explore and a person of interest to question further. We'll let you know if we learn anything."],
            ["N", BETTY_NPC_ID, "And in the meantime, the killer gets to remain loose?! What if they come back?! What if I'm next?!"],
            ["N", HUDSON_NPC_ID, "I promise you, we don't want a killer out there any longer than they need to be. We will find them, Betty. You have my word."],
            ["N", HUDSON_NPC_ID, "For now, if you're feeling unsafe, I can arrange for you to have some protection."],
            ["N", BETTY_NPC_ID, "Protection? From you? I know what you people are like. Father told me more than a few stories about the 'honourable' Shayzien Constabulary..."],
            ["N", BETTY_NPC_ID, "No. You people can't protect me. I'll be better off on my own."],
            ["N", HUDSON_NPC_ID, "I'm sorry you feel that way. Will you at least allow me to arrange an escort to take you to your uncle's home?"],
            ["N", BETTY_NPC_ID, "No... I'll make my own way there... after I've properly said goodbye to my father."],
            ["N", HUDSON_NPC_ID, "If you're sure... Take care of yourself, Betty. We'll be in touch soon."],
          ], () => {
            walk(hudson, [1522, 3443]);
            later(2, () => {
              setStage(player, STAGE_SEEN_OFF);
              // Handed over: only the letter is still needed.
              for (const item of [NEWSPAPER, BLOODY_KNIFE]) takeAll(player, item);
              blackOut(() => leaveScene(player, scene, { at: [1519, 3437], facing: bettyAt }));
            });
          });
        }));
      });
    });
  }

  // --- Shayzien soldiers ----------------------------------------------------------------------

  function talkHudson(event) {
    const { player, npcId } = event;
    if (npcId !== HUDSON_NPC_ID) return false;
    const stage = stageOf(player);
    if (stage === 0) {
      say(player, HUDSON_NPC_ID, [["P", "What's going on here?"], ["N", "I'm afraid there's been a murder. Now please, move along. We need space to conduct our investigation."]]);
    } else if (stage === STAGE_STARTED) {
      play(player, [
        ["P", "Are you Sergeant Hudson?"],
        ["N", HUDSON_NPC_ID, "That's right. What do you need?"],
        ["P", "Betty said you were the one in charge of the investigation into her father's murder. I was wondering if I could help."],
        ["N", HUDSON_NPC_ID, "Well, thank you for the offer, but we've got this in hand."],
        ["P", "Betty doesn't seem to feel that way. She doesn't think you care."],
        ["N", HUDSON_NPC_ID, "The girl has just lost her father. Of course she's going to be emotional right now. She has nothing to fear though. We'll get to the bottom of this."],
        ["P", "Perhaps you'll get to the bottom of it faster with an extra pair of hands. I could be quite useful."],
        ["E", () => { hearing.add(player); setStage(player, STAGE_PERMITTED); }],
        ["N", HUDSON_NPC_ID, "Hmm... Well if it makes Betty feel better, then fine. Feel free to have a look around the house. Just don't go messing up any evidence."],
        // Its last line continued, the investigation's track starts (rsprox 243/923220 t215, 243/923503 t236).
        ["A", () => hearing.delete(player)],
      ]);
    } else if (stage === STAGE_REPORTED) {
      // The scene was cut short: it plays again.
      if (!Scenes.get(player)) seeingBettyOff(player);
    } else if (stage < STAGE_REPORTED && foundAll(player, LANDS_END)) {
      reportToHudson(player);
    } else if (stage >= STAGE_COMPLETE) {
      postQuestHudson(player);
    } else if (stage === STAGE_FINALE) {
      finaleHudson(player);
    } else if (stage === STAGE_PISCARILIUS) {
      arrest(player);
    } else if (stage >= STAGE_SHAYZIEN && stage <= STAGE_WORKED_OUT) {
      shayzienHudson(player, stage);
    } else if (stage >= STAGE_PERMITTED && stage < STAGE_REPORTED) {
      say(player, HUDSON_NPC_ID, [
        ["P", "What do I need to be doing?"],
        ["N", "You don't need to be doing anything. We have everything in hand here."],
        ["P", "You know what I mean..."],
        ["N", "If you wish to investigate the crime scene, I won't stop you, but I'm not going to waste time telling you how to do it. I'm busy enough as it is."],
      ]);
    } else {
      return false;
    }
    return true;
  }

  function reportToHudson(player) {
    play(player, [
      ["P", "I've found some interesting things that you should know about."],
      ["N", HUDSON_NPC_ID, "There's a good chance we've found them ourselves already, but let's hear them."],
      ["P", "The victim was seemingly killed by a stab wound to the heart, and it seems they were specifically targeted by the killer. Some sort of encoded message was left on them, and there were more symbols on the wall as well."],
      ["N", HUDSON_NPC_ID, "And?"],
      ["P", "The victim was once a judge and made a fair few enemies. It's possible one of them specifically targeted him. If so, it might not be the first time. Many years ago, his wife and daughter were killed as well."],
      ["N", HUDSON_NPC_ID, "Yes, Betty told us that as well, but none of this gives us much to go on. As you said, he likely had multiple enemies. We need something more specific."],
      ["P", "Well, from what a neighbour overheard, the killer was likely known to the victim."],
      ["N", HUDSON_NPC_ID, "That's not too surprising and doesn't actually narrow things down much. He knew a lot of people, and would remember a lot more from his past."],
      ["N", HUDSON_NPC_ID, "Unfortunately, it doesn't seem you've really uncovered anything that will help us. Still, maybe your work will reassure Betty a bit. Now, it's time we started wrapping up here."],
      ["P", "Well, hang on... What about the local butcher?"],
      ["N", HUDSON_NPC_ID, "What about him?"],
      ["P", "An odd acting butcher who has no produce, yet did have a blood-covered knife hidden under his bed. Does that not seem a bit suspicious?"],
      ["N", HUDSON_NPC_ID, "A blood-covered knife? We missed that..."],
      ["N", HUDSON_NPC_ID, "Still, it's hardly proof of anything. We haven't found any real link between him and the victim, nor do we have any more information on the odd symbols."],
      ["N", HUDSON_NPC_ID, "However, I would say we have enough reason to take him in for questioning. I'll have the corporals arrange it..."],
      ["A", () => { if (!Scenes.get(player)) seeingBettyOff(player); }],
    ]);
  }

  function talkCorporal(npcId, name) {
    return (event) => {
      const { player } = event;
      if (event.npcId !== npcId) return false;
      const stage = stageOf(player);
      if (stage === 0) {
        say(player, npcId, [["P", "What's going on here?"], ["N", "There's been a murder. No need to worry though, we're here to get to the bottom of it."]]);
      } else if (stage === STAGE_STARTED) {
        say(player, npcId, [
          ["P", "What's going on here?"],
          ["N", "There's been a murder. No need to worry though, we're here to get to the bottom of it."],
          ["P", "Anything I can help with?"],
          ["N", "We have things under control. That said, if you think you can contribute, you might want to speak to Sergeant Hudson. He's in charge here."],
        ]);
      } else if (stage >= STAGE_SHAYZIEN && stage <= STAGE_WORKED_OUT) {
        say(player, npcId, npcId === BREIMAN_NPC_ID
          ? [["N", "Sorry, but I do need to keep an eye on you. Sergeant's orders."], ["P", "Fair enough."]]
          : [["N", "If it's any consolation, friend, I don't think you're guilty. Hopefully you understand that we can't be too careful though."], ["P", "I understand, and thank you."]]);
      } else if (stage >= STAGE_PERMITTED && stage <= STAGE_REPORTED) {
        (npcId === BREIMAN_NPC_ID ? permittedBreiman : permittedCampter)(player);
      } else {
        return false;
      }
      return true;
    };
  }

  function permittedBreiman(player) {
    say(player, BREIMAN_NPC_ID, [
      ["N", "How goes it? You're the one doing some of your own investigating, right?"],
      ["P", "That's right."],
      ["N", "Pleased to meet you. I'm Corporal Michael Breiman. I work with Corporal Campter and Sergeant Hudson."],
      ["P", "And you guys at the ones who investigate things like this?"],
      ["N", "Like murder? Yup, that's our domain. Very cheery."],
      ["N", "We work for the Shayzien Constabulary. It's part of the Shayzien Military. We investigate crimes all across the kingdom."],
      ["P", "I see. What are your thoughts so far?"],
      ["N", "Well, it's still a bit early to suggest too much. That said, this one doesn't look good."],
      ["P", "Do any murders look good?"],
      ["N", "Well... No, but this one could be particularly nasty. You see, there are generally three kinds of murder."],
      ["N", "First, you've got your petty crime that gets out of hand. Thievery and the like. From time to time, a thief ends up biting off more than they can chew, and the victim fights back."],
      ["N", "Both parties panic in that situation, and it sometimes ends badly."],
      ["N", "Then you've got your domestic violence. An argument breaks out between the victim and someone close to them and it spirals out of control. It's by far the most common type of murder we see."],
      ["N", "Now, the thing about those first two is that the killer never sets out to kill someone. One thing leads to another and then there's a body on the floor. That's what's so dangerous about the third kind."],
      ["N", "You see, with the third kind of murder, the killer wants the victim dead. They plan for it, sometimes for months. They set out with the intention of ending someone's life."],
      ["P", "And you think that's what we're dealing with here?"],
      ["N", "It definitely looks that way. Our victim here was a bit of a public figure before he retired. I even remember hearing stories about him when I was a kid."],
      ["N", "That, combined with the lovely decoration on the wall, and the way the victim's been dismembered... Well, it doesn't paint a good picture..."],
      ["N", "Anyway, I'll let you get on with your investigation. If you need anything, just let me or my partner know. She should be outside somewhere."],
      ["P", "Will do. Thanks."],
    ]);
  }

  function permittedCampter(player) {
    say(player, CAMPTER_NPC_ID, [
      ["P", "Hello there."],
      ["N", "Hello, citizen. I hear you're going to be doing some investigating with us."],
      ["P", "That's right. Not that your boss seemed very happy about it."],
      ["N", "Ah, don't worry about him. He can be a bit short with people sometimes. It's how he is when he's in his thinking mode."],
      ["P", "Thinking mode?"],
      ["N", "That's right. He's the brains of the operation you see. I'm Corporal Sarah Campter. It's my job, along with my partner, to gather up any evidence and interview the witnesses."],
      ["N", "Once we've done that, we present it to the Sergeant and he pieces it all together. He's caught more killers than you could count!"],
      ["P", "I see. So, any tips for my investigation?"],
      ["N", "Well, when it comes to murder, there are a few things we generally look at. First, there's the body itself. Determining the cause of death is a good start for any investigation."],
      ["N", "After that, there's searching the crime scene, or any other areas of interest. We look for anything the killer might have left behind, but also possible hints at a motive that could be hidden amongst the victim's possessions."],
      ["N", "Finally, the witnesses. We'll interview anyone who we think might have seen something, or who might have had contact with the victim before their death. Neighbours... family... Those kinds of people,"],
      ["N", "They can often fill in critical gaps in the evidence, but be careful. Even when not guilty, people have a habit of telling lies."],
      ["P", "I see. Thanks for the help."],
      ["N", "Don't mention it. If you need anything else, my partner should be over in the house. He might have some useful information for you."],
    ]);
  }

  // --- the Land's End witnesses ---------------------------------------------------------------

  function inInvestigation(player) {
    const stage = stageOf(player);
    return stage >= STAGE_PERMITTED && stage <= STAGE_REPORTED;
  }

  function talkHugor(event) {
    const { player, npcId } = event;
    if (npcId !== HUGOR_NPC_ID || !inInvestigation(player)) return false;
    play(player, [
      ["N", HUGOR_NPC_ID, "Got any *hic* wine?"],
      ["P", "No... But I did want to ask you some questions about the murder that happened up the road."],
      ["N", HUGOR_NPC_ID, "Ah, yeah... *hic* Go on then."],
      ["A", () => questionMenu(player, HUGOR_NPC_ID, "hugor", () => ({ questions: [
        ["What do you know about the victim?", [
          ["P", "What do you know about the victim?"],
          ["N", "*hic* Jack Holland! That was his name. Older *hic* chap. Lived here a long time with his daughter, Betty."],
          ["P", "And did you know him well?"],
          ["N", "Well? No I don't think he *hic* is very well. Someone killed him!"],
          ["P", "Yes, I'm aware. I meant 'well' as in 'familiar'."],
          ["N", "Oh! No not really. He was a *hic* private sort. Never looked happy really. Probably could have done with having a bit of wine."],
        ]],
        ["Did you see or hear anything around the time of the murder?", [
          ["P", "Did you see or hear anything around the time of the murder?"],
          ["N", "That I did! I was just pouring myself a bit of *hic* wine, when I heard someone shout something."],
          ["P", "What was it?"],
          ["N", "Oh... er... I think it was... 'You!'"],
          ["P", "Hmm... Interesting...", "hugorAlibi"],
        ]],
        ["Do you know why someone would want the victim dead?", [
          ["P", "Do you know why someone would want the victim dead?"],
          ["N", "No, I don't *hic* think so. I didn't know him too well though."],
        ]],
      ] }))],
    ]);
    return true;
  }

  function talkLan(event) {
    const { player, npcId } = event;
    if (npcId !== LAN_NPC_ID || !inInvestigation(player)) return false;
    const questions = [
      ["What do you know about the victim?", [
        ["P", "What do you know about the victim?"],
        ["N", "Well... er... he didn't used to live 'ere all the time. I think this was his holiday home or somethin' like that. Then 'bout ten years ago he moved here permanently."],
        ["P", "And you were living here back then as well?"],
        ["N", "Yup. I've been runnin' me butchers here for a long time. A long time indeed..."],
        ["P", "You must have interacted with each other quite a bit then in that time?"],
        ["N", "Nope. He kept 'imself to 'imself. I like to do the same. It's nice an' peaceful here. No disturbances. You can get on with things without people botherin' you."],
        ["P", "Business must be slow if you're running a butchers in a quiet place like this. Especially given you don't seem to have much product around..."],
        ["N", "Heh! I don't keep it up here, do I? It's all down in the basement. I keep it there, that I do."],
        ["P", "What basement?"],
        ["N", "..."],
        ["P", "..."],
        ["N", "...", "butcherQuestioned"],
        ["P", "Maybe I should take a look around..."],
      ]],
      ["Did you see or hear anything around the time of the murder?", [
        ["P", "Did you see or hear anything around the time of the murder?"],
        ["N", "Nope. I was sleepin'. Guess that's what he's doing now, heh!"],
        ["P", "You find murder funny?"],
        ["N", "No... Was just sayin', I was..."],
      ]],
      ["Do you know why someone would want the victim dead?", [
        ["P", "Do you know why someone would want the victim dead?"],
        ["N", "Maybe his daughter killed him 'cause he was snoring too loud?"],
        ["P", "That doesn't seem likely..."],
        ["N", "No? It's a very small house for two people. I wouldn't blame her if she'd got a bit sick of 'im."],
        ["P", "So you can't think of any actual reason why someone would want him dead?"],
        ["N", "Nope. I think he was some big important somebody up in Shayzien once, but that was a long time ago. By the end he was just a nobody. Forgotten. Just like the rest of us..."],
      ]],
    ];
    if (hasFlag(player, "knife")) {
      questions.push(["I found this knife under your bed...", [
        ["P", "I found this knife under your bed..."],
        ["S", "You show the knife to Lan."],
        ["N", "Hey, that's my knife! I've been lookin' for that for a long while... A very long while indeed."],
        ["P", "Why does it have blood on it?"],
        ["N", "From the meat."],
        ["P", "I see..."],
      ]]);
    }
    play(player, [
      ["N", LAN_NPC_ID, "What d'ya want?"],
      ["P", "I'm looking into the murder that happened just up the road. I wanted to ask you a few questions."],
      ["N", LAN_NPC_ID, "Oh... I guess tha's okay..."],
      ["A", () => questionMenu(player, LAN_NPC_ID, "lan", () => ({ questions }))],
    ]);
    return true;
  }

  // --- Hosidius witnesses ---------------------------------------------------------------------

  function hosidiusWitness(npcId, key, questions, farewell) {
    return (event) => {
      const { player } = event;
      if (event.npcId !== npcId || stageOf(player) < STAGE_BASEMENT || stageOf(player) > STAGE_READY) return false;
      play(player, [
        ["P", "Hello there. I was wondering if I could ask you some questions?"],
        ["N", npcId, npcId === MONK_NPC_ID ? "Go ahead, my child." : "Questions? Yes, I suppose so."],
        ["A", () => questionMenu(player, npcId, key, () => ({ questions, farewell }))],
      ]);
      return true;
    };
  }

  const talkMonk = hosidiusWitness(MONK_NPC_ID, "monk", [
    ["Do you know anything about the person who lives in this house?", [
      ["P", "Do you know anything about the person who lives in this house?"],
      ["N", "Ah, you mean that blaspheming dissident! He is not someone worth knowing about, but alas, I have had the misfortune of interacting with him."],
      ["P", "Okay, there's clearly a story here."],
      ["N", "That there is, my child. I am from the nearby camp of peaceful monks. We spend our days dedicating ourselves to Saradomin, and sometimes spreading his teachings across the kingdom."],
      ["N", "I regularly travel around here, sharing the word of our holy lord. That is what I am doing right now, in fact, and it was what I was doing when he came and confronted me."],
      ["P", "What did he confront you about?"],
      ["N", "He said I had no business spreading the word of Saradomin anywhere near his home. He said it was an affront to his order, whatever that means. He then threatened to get violent if I did it again!"],
      ["P", "I see...", "confrontationInfo"],
    ]],
    ["Have you seen anything odd around here lately?", [
      ["P", "Have you seen anything odd around here lately?"],
      ["N", "No, I don't think so. Everything has been nice and quiet."],
      ["P", "No one acting suspicious at all? Or even just someone you didn't recognise?"],
      ["N", "No one at all. I'm very good at remembering people. It's an important part of my work."],
      ["P", "I see. Fair enough."],
    ]],
  ], "Saradomin be with you.");

  const talkJoyce = hosidiusWitness(JOYCE_NPC_ID, "joyce", [
    ["Do you know anything about the person who lives in that house?", [
      ["P", "Do you know anything about the person who lives in that house?"],
      ["N", "Aye, that's the home of Bernard Holland. He's not the most social of people, but he's normally friendly enough. Always says hello when he heads out to tend to his onions."],
      ["P", "So he's a farmer as well then?"],
      ["N", "Not like we are. I think for him it's more of a hobby. I seem to recall that he didn't always live around here. Shayzien is where he used to be from I think."],
    ]],
    ["Have you seen anything odd around here lately?", [
      ["P", "Have you seen anything odd around here lately?"],
      ["N", "Odd? Like what?"],
      ["P", "Maybe someone new passing through and acting suspicious, or something like that."],
      ["N", "Someone new? We don't get many new people coming through here. We're nice and out of the way. Typically it's just people heading past to go to the Tithe Farm.", "strangerInfo"],
    ]],
  ]);

  // --- Land's End and Hosidius objects ---------------------------------------------------------

  const inHouse = (player) => {
    const here = player.getLocation();
    return here.getX() >= HOUSE.minX && here.getX() <= HOUSE.maxX && here.getY() >= HOUSE.minY && here.getY() <= HOUSE.maxY;
  };
  /** Whether the player has the item, or left it on the floor. */
  const holdsOrDropped = (player, itemId) => holds(player, itemId)
    || api.core.ItemOnGroundManager.ownedBy(player.getUsername()).some((dropped) => dropped.getItem().getId() === itemId);
  /** Refuses a search that would put its find on the floor. */
  const noRoom = (player) => {
    if (player.getInventory().getFreeSlots() > 0) return false;
    player.sendMessage("You don't have enough inventory space.");
    return true;
  };
  const takeAll = (player, itemId) => player.getInventory().deleteNumber(itemId, player.getInventory().getAmount(itemId));
  const give = (player, itemId) => {
    player.getInventory().forceAdd(player, new api.core.Item(itemId, 1));
    sound(player, PICK_UP_SOUND);
  };
  const holds = (player, itemId) => player.getInventory().getAmount(itemId) > 0;
  const nothing = (player, text) => player.sendMessage(text);

  /**
   * A body's menu: `parts` are { part, text, item, clues, then }. A part shows its text (in an item box with `item`), finds
   * its `clues` ([name, level]) as it does, and goes back to the menu, which leaves out the part just inspected.
   */
  function inspectBody(player, parts, last = null) {
    play(player, [["O", "What would you like to do?", [
      ...parts.filter(({ part }) => part !== last).map(({ part, text, item, clues = [], then }) => [`Inspect the ${part}.`, () => {
        const back = () => inspectBody(player, parts, part);
        play(player, [
          ["E", () => { for (const [clue, level] of clues) setFlag(player, clue, level); }],
          item ? ["I", item, text] : ["S", text],
          ["A", () => (then ? then(back) : back())],
        ]);
      }]),
      ["Nothing.", null],
    ]]]);
  }

  function inspectJack(player, last = null) {
    const STAB = "You inspect the victim's torso. There's a single stab wound to the heart that is almost certainly the cause of death.";
    // The letter stays under him until it is taken, and is there again for anyone who lost it unread.
    const letter = stageOf(player) < STAGE_REPORTED && flagLevel(player, "letter") < 2 && !holdsOrDropped(player, JACKS_LETTER);
    inspectBody(player, [
      { part: "head", text: "You inspect the victim's head. His eyes are wide open and are looking towards the wall by the door.", clues: [["wall", 1]] },
      { part: "arms", text: "You inspect the victim's arms. They are coated in blood and both hands have been removed.", clues: [["hands", 1]] },
      letter
        ? { part: "torso", text: `${STAB} You also spot a letter, hidden under the victim.`, item: JACKS_LETTER, then: () => takeLetter(player) }
        : { part: "torso", text: STAB },
      { part: "legs", text: "You inspect the victim's legs. You don't find anything of note." },
    ], last);
  }

  function takeLetter(player) {
    play(player, [["O", "Take the letter?", [
      ["Yes.", () => {
        if (noRoom(player)) return void player.getPacketSender().sendInterfaceRemoval();
        give(player, JACKS_LETTER);
        setFlag(player, "letter");
        play(player, [["I", JACKS_LETTER, "You take the letter from under the body."], ["A", () => inspectJack(player, "torso")]]);
      }],
      ["No.", null],
    ]]]);
  }

  function inspectBernard(player) {
    inspectBody(player, [
      { part: "head", text: "You can't inspect the victim's head as it has been completely removed.", clues: [["hosidiusHead", 1]] },
      { part: "arms", text: "You inspect the victim's arms. Next to one of the hands is a half-drunk bottle of wine. Curiously, the fluid inside appears to have separated in a way that you wouldn't expect from wine.", item: HALF_DRUNK_BOTTLE, clues: [["unfinishedDrink", 1]] },
      { part: "torso", text: "You inspect the victim's torso. There's a single stab wound to the heart that is almost certainly the cause of death." },
      { part: "legs", text: "You inspect the victim's legs. The shoes are covered in dirt." },
    ]);
  }

  function bodyOption(event) {
    const { player, objectId } = event;
    const option = String(event.option ?? "").toLowerCase();
    if (BODY_LANDS_END.has(objectId)) {
      if (option === "inspect" && stageOf(player) >= STAGE_PERMITTED) inspectJack(player);
      else if (option === "search") nothing(player, "You search the body, but find nothing of note.");
      else return false;
      return true;
    }
    if (BODY_BASEMENT.has(objectId) && option === "inspect" && stageOf(player) >= STAGE_BASEMENT) {
      inspectBernard(player);
      return true;
    }
    if (BODY_JENSEN.has(objectId) && option === "inspect" && stageOf(player) >= STAGE_ESCAPED && stageOf(player) <= STAGE_JENSEN_DONE) {
      if (stageOf(player) < STAGE_JENSEN) setStage(player, STAGE_JENSEN);
      inspectJensen(player);
      return true;
    }
    if (BODY_EDWARDS.has(objectId) && option === "inspect" && stageOf(player) >= STAGE_SHAYZIEN && stageOf(player) <= STAGE_WORKED_OUT) {
      if (stageOf(player) < STAGE_EDWARDS) setStage(player, STAGE_EDWARDS);
      inspectEdwards(player);
      return true;
    }
    return false;
  }

  function bloodInspect(event) {
    const { player, objectId } = event;
    if (BLOOD_CELL.has(objectId)) return cellBlood(event);
    if (BLOOD_SHAYZIEN.has(objectId)) return shayzienBlood(event);
    if (BLOOD_HIDEOUT.has(objectId)) return hideoutBlood(event);
    if (!BLOOD_LANDS_END.has(objectId) || stageOf(player) < STAGE_PERMITTED) return false;
    player.getPacketSender().sendInterface(BLOOD_LANDS_END_INTERFACE);
    setFlag(player, "wall", 2);
    return true;
  }

  function shelvesSearch(event) {
    const { player, objectId } = event;
    if (objectId === SHELVES_SHAYZIEN) return shayzienShelves(event);
    if (objectId === SHELVES_HOSIDIUS) return basementShelves(event);
    if (objectId !== SHELVES_LANDS_END || stageOf(player) < STAGE_PERMITTED) return false;
    // Kept back once it has been read; a copy lost before that is found again.
    if (stageOf(player) < STAGE_REPORTED && flagLevel(player, "news") < 2 && !holdsOrDropped(player, NEWSPAPER) && !noRoom(player)) {
      give(player, NEWSPAPER);
      play(player, [["E", () => setFlag(player, "news")], ["I", NEWSPAPER, "You search the shelves and find an old newspaper cutting."]]);
    }
    return true;
  }

  function basementShelves({ player }) {
    if (stageOf(player) < STAGE_BASEMENT) return false;
    play(player, [["E", () => setFlag(player, "drinkShelves")], ["D", ...SHELF_BOTTLES, "You search the shelves and find a very large quantity of wine. There looks to be spaces that two bottles were recently taken from."]]);
    return true;
  }

  function butcherBed(event) {
    const { player, objectId } = event;
    if (objectId === BED_JENSEN) return jensenBed(event);
    if (objectId !== BUTCHER_BED || stageOf(player) < STAGE_PERMITTED) return false;
    if (hasFlag(player, "knife")) {
      nothing(player, "You search the bed, but find nothing of note.");
      return true;
    }
    if (noRoom(player)) return true;
    give(player, BLOODY_KNIFE);
    play(player, [["E", () => setFlag(player, "knife")], ["I", BLOODY_KNIFE, "You search the bed and find a bloody knife under it."]]);
    return true;
  }

  function doorOpen({ player, objectId, object }) {
    if (objectId !== FRONT_DOOR && objectId !== BACK_DOOR) return false;
    const stage = stageOf(player);
    if (stage < STAGE_UNCLE || stage >= STAGE_BASEMENT) return false;
    if (!inHouse(player) || flagLevel(player, "foundWindow") < 1) {
      play(player, [["S", "The door is securely locked."]]);
      return true;
    }
    if (!Scenes.get(player)) doorScene(player, objectId, object);
    return true;
  }

  /** The door scene: Betty comes in, goes down the ladder, and the player follows into the basement. */
  function doorScene(player, doorId, door) {
    const { start, waits, outside, inside, back, leaf, camera, zoom, hidden } = DOOR_ENTRY[doorId];
    const doorAt = door.getLocation();
    const doorFace = door.getFace?.() ?? 0;
    const pastLadder = [1791, 3521];
    openScene(player, "uncle's door", SCENE_BOUNDS, ({ scene, later, stand, look, face, walk, arrived, walkTo, line, film, blackOut }) => {
      const betty = stand(BETTY_CUTSCENE_NPC_ID, waits, NORTH_EAST_ANGLE);
      if (start) moveFacing(player, start, outside);
      hideLocs(player, scene, hidden);
      const swing = () => {
        api.emitCustomEvent("door:open", { player, object: new GameObject(doorId, doorAt, 0, doorFace, scene.area), handled: false });
        // It swings onto the inside tile, a quarter turn on.
        scene.swungDoor = [
          new GameObject(leaf, spot(inside), 0, (doorFace + 1) & 3, null),
          new GameObject(doorId, doorAt, 0, doorFace, null),
        ];
        // The player backs off as Betty comes in; nobody speaks until both have arrived.
        later(1, () => {
          walkTo(betty, [outside, inside]);
          walk(player, back);
          arrived(player, back, () => arrived(betty, inside, () => {
            face(outside);
            later(1, () => line([
              ["P", "That's the door open. No sign of your uncle though..."],
              ["N", BETTY_NPC_ID, "Maybe he's downstairs... Wait here. I'll go have a look."],
            ], bettyDescends));
          }));
        });
      };
      // A tick after arriving, so the last step is drawn; then the turn to the ladder, and the bend down.
      const bettyDescends = () => walkTo(betty, [HOUSE_LADDER_FOOT], () => {
        face(HOUSE_LADDER_FOOT);
        look(betty, pastLadder);
        later(1, () => {
          animate(betty, CLIMB_DOWN_ANIMATION);
          later(2, () => Scenes.removeActor(scene, betty));
          later(7, () => line([["N", BETTY_NPC_ID, "No!"], ["P", "Betty?!"]], playerDescends));
        });
      });
      const playerDescends = () => {
        player.setRunning(true);
        walkTo(player, [HOUSE_LADDER_FOOT], () => {
          player.setRunning(false);
          face(pastLadder);
          later(1, () => {
            animate(player, CLIMB_DOWN_ANIMATION);
            later(1, () => {
              setStage(player, STAGE_BASEMENT);
              blackOut(() => leaveScene(player, scene, {
                at: [BASEMENT_ARRIVAL.x, BASEMENT_ARRIVAL.y], facing: TILES.bettyUncleInside.face, then: () => bodyFound(player),
              }));
            });
          });
        });
      };
      later(1, () => {
        film(camera, true);
        if (zoom) {
          player.getPacketSender().sendClientScript(CAMERA_DO_ZOOM, zoom, zoom);
          scene.zoomed = true;
        }
        later(1, () => Scenes.fade(player, false));
        later(2, () => sound(player, UNLOCK_SOUND, 10));
        later(3, swing);
      });
    });
  }

  function bodyFound(player) {
    lockedPlay(player, [
      ["N", BETTY_NPC_ID, "He's... He's..."],
      ["N", BETTY_NPC_ID, "This can't be happening... This can't be happening!"],
      ["P", "We'd better get to Shayzien right away. We need to tell Sergeant Hudson about this."],
      ["N", BETTY_NPC_ID, "What? No!"],
      ["P", "Betty..."],
      ["N", BETTY_NPC_ID, "Don't you see? We can't trust him! We can't trust anyone! No. We need to work out what happened on our own."],
      ["P", "We can't keep the authorities out of this, Betty. But... maybe I could take a look around first. I could at least make sure we know what happened before we speak to them."],
      ["E", () => { locked.delete(player); setStage(player, STAGE_SEARCH_BASEMENT); }],
      ["N", BETTY_NPC_ID, "Yes... Do it."],
    ]);
  }

  function beforeDoor(event) {
    if (event.handled || (event.objectId !== FRONT_DOOR && event.objectId !== BACK_DOOR)) return;
    if (String(event.option ?? "").toLowerCase() !== "open") return;
    if (doorOpen(event) !== false) event.handled = true;
  }

  /** Jensen's ladders are the cache's two-way "Climb", but each leads one way: climb it, without asking. */
  function beforeJensenLadder(event) {
    // The generic ladders offer each two-way "Climb" click to its owner first ("ladders:climb").
    if (event.handled) return;
    const at = event.object?.getLocation?.();
    const up = at && JENSEN_LADDERS.get(`${at.getX()},${at.getY()},${at.getZ()}`);
    if (up === undefined) return;
    api.emitCustomEvent(up ? "ladders:climbUp" : "ladders:climbDown", {
      player: event.player, object: event.object, objectId: event.objectId,
      location: { x: at.getX(), y: at.getY(), z: at.getZ() },
    });
    event.handled = true;
  }

  function windowClimb({ player, objectId }) {
    if (objectId !== WINDOW || stageOf(player) < STAGE_UNCLE || stageOf(player) >= STAGE_BASEMENT) return false;
    const movement = player.getMovementQueue();
    if (movement.isMovementBlocked()) return true;
    const outside = !inHouse(player);
    const start = player.getLocation().clone();
    const privateArea = player.getPrivateArea();
    let climbing = false;
    movement.setBlockMovement(true).reset();
    // As Ladders.plugin.js: a click that walked the player waits a tick after arriving, so the last
    // step is drawn before they turn; the move lands a tick after the climb starts.
    api.core.TaskManager.submit(new (class extends api.core.Task {
      constructor() { super(1, player, !movement.didMovePreviousCycle()); }
      execute() {
        if (!player.getLocation().equals(start) || player.getHitpoints() <= 0 || player.getPrivateArea() !== privateArea) return this.stop();
        if (!climbing) {
          climbing = true;
          // Outside, the player stands on the window's own tile, so the generic click has nothing to turn them to.
          player.forcePositionToFace(new Location(outside ? WINDOW_INSIDE.x : WINDOW_OUTSIDE.x, 3525, 0));
          animate(player, CLIMB_ANIMATION);
          sound(player, CLIMB_SOUND);
          return;
        }
        this.stop();
        player.moveTo(new Location(outside ? WINDOW_INSIDE.x : WINDOW_OUTSIDE.x, 3525, 0));
        if (outside) setFlag(player, "foundWindow");
        nothing(player, "You climb through the window.");
      }
      stop() {
        movement.setBlockMovement(false);
        super.stop();
      }
    })());
    return true;
  }

  /** A wall can be reached from its neighbours too: walk to the tile square in front of the window, on the player's side. */
  function routeWindow(event) {
    if (event.objectId !== WINDOW) return;
    event.destination = { x: inHouse(event.player) ? WINDOW_INSIDE.x : WINDOW_OUTSIDE.x, y: 3525, z: 0 };
  }

  function climbUpLadder(event) {
    return basementLadder(event) || hideoutLadder(event);
  }

  /** The house ladder has no counterpart in the map either; while Betty waits in the basement it leads back down to her. */
  function houseLadderDown({ player, objectId }) {
    const stage = stageOf(player);
    if (objectId !== HOUSE_LADDER || stage < STAGE_BASEMENT || stage > STAGE_READY) return false;
    api.emitCustomEvent("ladders:climbDown", { player, destination: new Location(BASEMENT_ARRIVAL.x, BASEMENT_ARRIVAL.y, 0) });
    return true;
  }

  /** The basement ladder has no counterpart in the map, so the generic climb needs the destination. */
  function basementLadder({ player, objectId }) {
    const stage = stageOf(player);
    if (objectId !== BASEMENT_LADDER || stage < STAGE_BASEMENT || stage > STAGE_READY) return false;
    const { x, y } = BASEMENT_EXIT;
    // Stepped off facing west, away from the ladder; a tick on, once the climb has landed.
    const onArrival = () => Scenes.later(player, 1, () => player.forcePositionToFace(new Location(x - 1, y, 0)));
    api.emitCustomEvent("ladders:climbUp", { player, destination: new Location(x, y, 0), onArrival });
    return true;
  }

  function compostSearch({ player, objectId }) {
    if (objectId !== COMPOST_BIN || stageOf(player) < STAGE_BASEMENT) return false;
    // Lost before the letter in it was read, it is found again.
    if (flagLevel(player, "hosidiusHead") >= 3 || holdsOrDropped(player, HUMAN_HEAD) || holdsOrDropped(player, BERNARDS_LETTER)) {
      nothing(player, "You search the compost bin, but all you find is compost.");
      return true;
    }
    if (noRoom(player)) return true;
    give(player, HUMAN_HEAD);
    play(player, [["E", () => setFlag(player, "hosidiusHead", 2)], ["I", HUMAN_HEAD, "You search the compost bin and find a decapitated head hidden in it."]]);
    return true;
  }

  function bookcaseSearch({ player, objectId }) {
    if (objectId !== BOOKCASE || stageOf(player) < STAGE_BASEMENT) return false;
    if (flagLevel(player, "certificate") >= 2 || holdsOrDropped(player, CERTIFICATE)) {
      nothing(player, "You search the bookcase, but find nothing of note.");
      return true;
    }
    if (noRoom(player)) return true;
    give(player, CERTIFICATE);
    play(player, [["E", () => setFlag(player, "certificate")], ["I", CERTIFICATE, "You search the bookcase and find a certificate."]]);
    return true;
  }

  function readLetter({ player, itemId }) {
    if (itemId !== JACKS_LETTER && itemId !== BERNARDS_LETTER) return false;
    const jacks = itemId === JACKS_LETTER;
    player.getPacketSender().sendInterface(jacks ? LETTER_LANDS_END_INTERFACE : LETTER_HOSIDIUS_INTERFACE);
    if (jacks) setFlag(player, "letter", 2);
    else setFlag(player, "hosidiusHead", 3);
    return true;
  }

  function readNewspaper({ player, itemId }) {
    if (itemId !== NEWSPAPER) return false;
    const sender = player.getPacketSender();
    sender.sendInterface(NEWS_INTERFACE);
    for (const [child, text] of Object.entries(NEWS_TEXT)) sender.sendString(text, (NEWS_INTERFACE << 16) | Number(child));
    setFlag(player, "news", 2);
    return true;
  }

  function readCertificate({ player, itemId }) {
    if (itemId !== CERTIFICATE) return false;
    player.getPacketSender().sendInterface(CERTIFICATE_INTERFACE);
    setFlag(player, "certificate", 2);
    return true;
  }

  function inspectKnife({ player, itemId }) {
    if (itemId !== BLOODY_KNIFE) return false;
    play(player, [["I", BLOODY_KNIFE, "It's a sharp knife that's covered in blood."]]);
    return true;
  }

  // The head goes and the letter takes its place.
  function inspectHead({ player, itemId }) {
    if (itemId !== HUMAN_HEAD) return false;
    player.getInventory().deleteNumber(HUMAN_HEAD, 1);
    if (!holds(player, BERNARDS_LETTER)) player.getInventory().forceAdd(player, new api.core.Item(BERNARDS_LETTER, 1));
    sound(player, HEAD_SOUND);
    play(player, [["D", HUMAN_HEAD, BERNARDS_LETTER, "You take a closer look at the head and notice the tongue is missing. In its place is a letter. You take it."]]);
    return true;
  }

  // --- Port Piscarilius -----------------------------------------------------------------------

  const inArea = (location, box) => location.getX() >= box.minX && location.getX() <= box.maxX && location.getY() >= box.minY && location.getY() <= box.maxY;
  const inCellStages = (player) => stageOf(player) >= STAGE_CELL && stageOf(player) < STAGE_JENSEN_DONE;

  /** The body is inspected from in front of Betty, who turns to the player. */
  function routeBasementBody(event) {
    if (!BODY_BASEMENT.has(event.objectId)) return;
    const stage = stageOf(event.player);
    if (stage < STAGE_BASEMENT || stage > STAGE_READY) return;
    event.destination = { ...TILES.bettyInspection, z: 0 };
  }

  /** The cell wall's cache placement only reaches from outside; send the walk to the player's own side. */
  function routeCellWall(event) {
    if (event.objectId !== CELL_WALL) return;
    const wall = event.object?.getLocation?.();
    if (!wall || wall.getX() !== CELL_WALL_TILE.x || wall.getY() !== CELL_WALL_TILE.y) return;
    // rsmod reaches shape-0/rotation-1 walls from their north side only, which is the outside
    // of this cell. Route to the inside tile when the player is in the cell, as live does.
    const inside = inArea(event.player.getLocation(), CELL_AREA);
    event.destination = { x: CELL_WALL_TILE.x, y: inside ? CELL_WALL_TILE.y - 1 : CELL_WALL_TILE.y + 1, z: 0 };
  }

  /** The jail wall: the plank comes out of the north wall (Remove-plank), then the gap is climbed over either way. */
  function cellWall(event) {
    const { player, objectId } = event;
    const stage = stageOf(player);
    if (objectId !== CELL_WALL || stage < STAGE_CELL || stage > STAGE_SHAYZIEN) return false;
    const option = String(event.option ?? "").toLowerCase();
    if (option === "remove-plank") {
      // The plank comes out only while the player is still working on the cell (the original limit); the gap stays climbable until the war tent.
      if (stage >= STAGE_DECODE) return false;
      atWall(player, PICK_UP_ANIMATION, [PLANK_SOUND, PLANK_SOUND_DELAY], () => {
        setFlag(player, "plankRemoved");
        play(player, [["O", "You remove a loose plank to reveal a gap in the wall.", [
          ["Climb through the gap.", () => { player.getPacketSender().sendInterfaceRemoval(); climbWall(player); }],
          ["Leave it.", null],
        ]]]);
      });
      return true;
    }
    if (option !== "climb-over") return false;
    climbWall(player);
    return true;
  }

  /** Held facing the wall while the animation plays, then `then` runs, unless they were moved first. */
  function atWall(player, animation, heard, then) {
    const movement = player.getMovementQueue();
    if (movement.isMovementBlocked()) return;
    const start = player.getLocation().clone();
    movement.setBlockMovement(true).reset();
    let acting = false;
    api.core.TaskManager.submit(new (class extends api.core.Task {
      // As the window: a click that walked the player waits a tick, so the last step is drawn before they turn.
      // Its own key: a menu click cancels the player's tasks, and this one starts from a menu.
      constructor() { super(1, {}, !movement.didMovePreviousCycle()); }
      execute() {
        if (!player.isRegistered() || !player.getLocation().equals(start) || player.getHitpoints() <= 0) return this.stop();
        if (!acting) {
          acting = true;
          const north = start.getY() <= CELL_WALL_TILE.y ? 1 : -1;
          player.forcePositionToFace(new Location(start.getX(), start.getY() + north, 0));
          animate(player, animation);
          if (heard) sound(player, ...heard);
          return;
        }
        this.stop();
        then();
      }
      stop() {
        movement.setBlockMovement(false);
        super.stop();
      }
    })());
  }

  function climbWall(player) {
    const inside = inArea(player.getLocation(), CELL_AREA);
    atWall(player, CLIMB_ANIMATION, [CLIMB_SOUND], () => {
      player.moveTo(new Location(CELL_WALL_TILE.x, inside ? CELL_WALL_TILE.y + 1 : CELL_WALL_TILE.y - 1, 0));
      nothing(player, "You climb through the gap at the top of the wall.");
      if (inside && stageOf(player) < STAGE_ESCAPED) setStage(player, STAGE_ESCAPED);
    });
  }

  function inspectJensen(player) {
    inspectBody(player, [
      { part: "head", text: "You inspect the victim's head. Beneath the helmet, there is a bruise on her forehead and her nose appears to be broken. However, this doesn't appear to have been the cause of death.", clues: [["piscHead", 1]] },
      { part: "arms", text: "You inspect the victim's arms. You don't find anything of note." },
      { part: "torso", text: "You inspect the victim's torso. In spite of the armour she is wearing, there's a single stab wound to the heart that is almost certainly the cause of death. It looks like this was only possible due to the armour not actually being quite on properly.", clues: [["piscTorso", 1]] },
      { part: "legs", text: "You inspect the victim's legs. They are coated in blood and both feet have been removed.", clues: [["piscFeet", 1]] },
    ]);
  }

  function drawersInspect({ player, objectId }) {
    const stage = stageOf(player);
    if (objectId !== DRAWERS_JENSEN || stage < STAGE_PISCARILIUS || stage > STAGE_WORKED_OUT) return false;
    const inspectBlood = () => {
      player.getPacketSender().sendInterfaceRemoval();
      player.getPacketSender().sendInterface(DRAWERS_INTERFACE);
      setFlag(player, "drawersBlood");
    };
    play(player, [["O", "There is a large amount of blood on top of the drawers.", [
      ["Inspect the blood.", inspectBlood],
      ["Search the drawers.", () => play(player, [
        ["E", () => setFlag(player, "piscDagger")],
        ["I", ItemIdentifiers.BLACK_DAGGER, "You go to search the drawers and notice one is open. There is a dagger inside."],
        ["O", "What would you like to do?", [["Inspect the blood on top of the drawers.", inspectBlood], ["Nothing.", null]]],
      ])],
      ["Do nothing.", null],
    ]]]);
    return true;
  }

  function wardrobeSearch({ player, objectId }) {
    if (objectId !== WARDROBE_JENSEN || stageOf(player) < STAGE_ESCAPED) return false;
    play(player, [
      ["E", () => setFlag(player, "piscWardrobe")],
      ["I", ItemIdentifiers.SHAYZIEN_BOOTS_4_, "The wardrobe is mostly empty. From the mess inside, it looks like some things were taken from it in a hurry. One of the things still in it is an old pair of Shayzien boots."],
    ]);
    return true;
  }

  function jensenBed({ player, objectId }) {
    if (objectId !== BED_JENSEN || stageOf(player) < STAGE_ESCAPED) return false;
    play(player, [
      ["E", () => setFlag(player, "piscBed")],
      ["S", "The bed looks noticeably fancier than any of the other furniture. You notice a carving at the bottom of it: 'We shape the stone. The stone shapes us.'"],
    ]);
    return true;
  }

  function cellBlood({ player, objectId }) {
    if (!BLOOD_CELL.has(objectId) || stageOf(player) < STAGE_JENSEN_DONE || stageOf(player) > STAGE_DECODE) return false;
    player.getPacketSender().sendInterface(BLOOD_CELL_INTERFACE);
    if (stageOf(player) === STAGE_JENSEN_DONE) setStage(player, STAGE_DECODE);
    return true;
  }

  /**
   * The guards in Jensen's house: walking past the front of one, or onto their tile in the doorway, sends the player back
   * to the cell. Nobody is seen beside or behind them, as the Wiki has the player sneak "around the back": both
   * recorded players (rsprox.com 7fa7beef, b73fd3aa) clicked the doorway at 1757,3775, one tile off guard two's back, on the way in, and
   * ours went the same way. Ours was caught on guard one's own tile; how far a guard sees ahead is a guess.
   */
  const GUARD_VIEWS = [["guard-one", TILES.guardOne, [-1, 0]], ["guard-two", TILES.guardTwo, [0, -1]]];
  function jensenGuards({ player }) {
    const here = player.getLocation();
    if (here.getZ() !== 0 || !inArea(here, JENSEN_HOUSE) || held.has(player)) return;
    const stage = stageOf(player);
    if (stage < STAGE_ESCAPED || stage > STAGE_JENSEN_DONE) return;
    const guard = GUARD_VIEWS.find(([, spot, facing]) => {
      const dx = here.getX() - spot.x, dy = here.getY() - spot.y;
      return Math.abs(dx) <= 1 && Math.abs(dy) <= 1 && (dx * facing[0] + dy * facing[1] > 0 || (dx === 0 && dy === 0));
    })?.[0];
    if (!guard) return;
    mapOf(player).get(guard)?.forceChat?.("Hey! You're meant to be in a cell!");
    escort(player, {
      text: "You're spotted and are sent back to the cell in the nearby guardhouse.",
      backIn: 1,
      moved: () => toCell(player),
    });
  }

  class JensenHouseArea extends Area {
    constructor() { super([new Boundary(JENSEN_HOUSE.minX, JENSEN_HOUSE.maxX, JENSEN_HOUSE.minY, JENSEN_HOUSE.maxY, 0)]); }
    process(actor) { if (actor.isPlayer?.()) jensenGuards({ player: actor.getAsPlayer() }); }
  }

  /** A crime scene plays Elementary while it is being investigated, and its place's own music before and after. */
  class CrimeSceneArea extends Area {
    constructor({ from, until, bounds }) {
      super(bounds.map((bound) => new Boundary(...bound)));
      Object.assign(this, { from, until });
    }
    getMusicTrack(player) {
      const stage = stageOf(player);
      // Read or walked away from, Hudson's leave is over once its chat is shut: a later talk here keeps the song.
      if (hearing.has(player) && !Scenes.chatOpen(player)) hearing.delete(player);
      if (stage < this.from || stage > this.until || hearing.has(player)) return null;
      return ELEMENTARY;
    }
  }

  /** The cell blocks teleports (the Wiki message), so the wall is the only way out. */
  class CellArea extends Area {
    constructor() { super([new Boundary(CELL_AREA.minX, CELL_AREA.maxX, CELL_AREA.minY, CELL_AREA.maxY, 0)]); }
    canTeleport(player) {
      if (!inCellStages(player)) return null;
      player.sendMessage("A teleport block has been placed on this cell. You'll need to find another way out.");
      return false;
    }
  }

  // --- Shayzien --------------------------------------------------------------------------------

  /** Hudson at Edwards' house: his questions, and the report once everything is found. */
  function shayzienHudson(player, stage) {
    if (stage >= STAGE_WORKED_OUT && askedOf(player)["hudson:reported"]) {
      return say(player, HUDSON_NPC_ID, [
        ["N", "Yes?"],
        ["P", "I've still not managed to piece things together yet."],
        ["N", "Well, you'd best hope that changes soon."],
        ["P", "I'm very aware... Any help that you'd like to provide?"],
        ["N", "Only what I've already told you. It seems the the killer wants to be found... or at least, they want to prove that we're not smart enough to find them."],
        ["N", "That means they've almost certainly revealed their location to us already. We just need to work out how they've done so. Given their love for symbols and ciphers, it's unlikely to be obvious."],
        ["P", "And if I do manage to work it out?"],
        ["N", "Go there and see if you're right."],
        ["P", "Hmm..."],
      ]);
    }
    const menu = () => {
      const found = foundAll(player, EDWARDS_HOUSE);
      return {
        questions: hudsonQuestions(player),
        first: found ? [LEARNT_EVERYTHING, () => shayzienReport(player)] : null,
        exit: found ? "I'll get back to it." : "Best I get to it then.",
      };
    };
    play(player, [
      ["N", HUDSON_NPC_ID, "What a mess... Let's hope we can find something here that can lead us to the killer. I needn't remind you that if we can't, then you're still the prime suspect."],
      ["A", () => questionMenu(player, HUDSON_NPC_ID, "hudson-shayzien", menu)],
    ]);
  }

  /**
   * Both answers are recorded. The newest recording (2026-12-25) offers "There are a few..."; two older ones (rsprox.com
   * 7fa7beef and b73fd3aa) offer "I've found a few...", which is also what the player says in the one that chose it.
   */
  function shayzienReport(player) {
    const done = [
      ["E", () => { asked(player, "hudson:reported"); setStage(player, Math.max(stageOf(player), STAGE_WORKED_OUT)); }],
      ["P", "Hmm..."],
    ];
    const reply = (option, lines, said = option) => [option, () => play(player, [["P", said], ...spoken(player, HUDSON_NPC_ID, lines), ...done])];
    play(player, [
      ["P", LEARNT_EVERYTHING],
      ["N", HUDSON_NPC_ID, "And?"],
      ["O", "Select an option", [
        reply("I think I might have worked it out!", [
          ["N", "Well, don't stand here talking about it then. If you think you know where the killer is, go there and see if you're right."],
          ["P", "And what about you?"],
          ["N", "We'll be keeping a close eye on you... from a distance."],
          ["P", "You're not planning to use me as bait, are you?"],
          ["N", "That would be against procedure."],
          ["P", "It feels like there's something you're not telling me..."],
          ["N", "There are all manner of things I'm not telling you. Once again, you are currently the prime suspect. I don't wish to share any more with you than I need to."],
          ["N", "If you wish to prove your innocence, the onus is on you. So once again, if you believe you've worked things out, go to where you think the killer is and see if you're right."],
        ]),
        reply("There are a few potential things of note, but nothing obvious.", [
          ["N", "Well, you'd best start piecing it all together. We need to work out where the killer is."],
          ["P", "And what about you? Are you not going to help with the piecing everything together?"],
          ["N", "I am attempting to do so right now."],
          ["P", "And? Surely you must have some thoughts by now?"],
          ["N", "Some. You yourself said that the killer has been toying with us from the get go. It seems they want to be found... or at least, they want to prove that we're not smart enough to find them."],
          ["N", "That means they've almost certainly revealed their location to us already. We just need to work out how they've done so. Given their love for symbols and ciphers, it's unlikely to be obvious."],
          ["P", "Hmm... And if I do manage to work it out?"],
          ["N", "Go there and see if you're right."],
          ["P", "Alone?"],
          ["N", "Oh, don't worry. We'll be keeping a close eye on you... from a distance."],
          ["P", "You're not planning to use me as bait, are you?"],
          ["N", "That would be against procedure."],
          ["P", "Then what is it you're not telling me?"],
          ["N", "At this point, all manner of things. Once again, you are currently the prime suspect. I don't wish to share any more with you than I need to. If you wish to prove your innocence, the onus is on you."],
        ], "I've found a few potential things of note, but nothing obvious."),
      ]],
    ]);
  }

  function hudsonQuestions(player) {
    const questions = [
        ["What can you tell me about the victim?", [
          ["P", "What can you tell me about the victim?"],
          ["N", "Commissioner Edwards. He led the Shayzien Constabulary for years, until he stepped down a couple of years ago. This is where he retired to."],
          ["P", "With a role like that, I'm guessing there are no shortages of possible suspects?"],
          ["N", "No. Every criminal in this kingdom would likely consider Edwards their enemy.", "shayzienVictimInfo"],
        ]],
        ["Did anything come from questioning that butcher?", [
          ["P", "Did anything come from questioning that butcher?"],
          ["N", "No. All it did was confirm what we already knew. He had no obvious motive, and a butcher being in possession of a knife isn't enough evidence to mean anything."],
        ]],
        ["Did you learn anything of note at the other crime scenes?", [
          ["P", "Did you learn anything of note at the other crime scenes?"],
          ["N", "All manner of things, but none of them have led us to the killer yet."],
          ["P", "Anything you'd care to share?"],
          ["N", "No, but given you've been rather busy yourself, I'm guessing you know everything anyway."],
        ]],
    ];
    if (hasFlag(player, "shayzienShelves")) {
      questions.push(["What do you know about the Keystone Lodge?", [
        ["P", "What do you know about the Keystone Lodge?"],
        ["N", "Not a lot. It was some secretive group, mostly made up of people of importance. Some called it a cult, others considered it nothing more than a drinking club."],
        ["N", "And yes, I have already noticed that all of our victims were members of it."],
      ]]);
    }
    return questions;
  }

  function talkKyle(event) {
    const { player, npcId } = event;
    if (npcId !== KYLE_NPC_ID || stageOf(player) < STAGE_SHAYZIEN || stageOf(player) > STAGE_WORKED_OUT) return false;
    play(player, [
      ["P", "Hello there. Could I ask you some questions about the recent murder?"],
      ["N", KYLE_NPC_ID, "Okay."],
      ["A", () => questionMenu(player, KYLE_NPC_ID, "kyle", () => ({ questions: [
        ["What do you know about the victim?", [
          ["P", "What do you know about the victim?"],
          ["N", "Old man."],
          ["P", "Did you see much of him?"],
          ["N", "No."],
          ["P", "But you did know him?"],
          ["N", "A little. Seen him picking berries before."],
          ["P", "And that's it?"],
          ["N", "Yup."],
        ]],
        ["Did you see or hear anything around the time of the murder?", [
          ["P", "Did you see or hear anything around the time of the murder?"],
          ["N", "Yup."],
          ["P", "What was it?"],
          ["N", "Person in a hood."],
          ["P", "What were they doing?"],
          ["N", "Running away from the house."],
          ["P", "Anything else you can tell me about them?"],
          ["N", "Slender build.", "shayzienWitness"],
        ]],
        ["Do you know why someone would want the victim dead?", [
          ["P", "Do you know why someone would want the victim dead?"],
          ["N", "Yup."],
          ["P", "You do?"],
          ["N", "He was important once. Put criminals away... or killed them."],
          ["P", "Anything more specific?"],
          ["N", "No."],
        ]],
      ] }))],
    ]);
    return true;
  }

  function inspectEdwards(player) {
    inspectBody(player, [
      { part: "head", text: "You inspect the victim's head. Both of his eyes have been removed.", clues: [["shayzienWall", 1], ["shayzienEyes", 1]] },
      { part: "arms", text: "You inspect the victim's arms. One of the hands has a fresh cut on it, suggesting the victim tried to fight back.", clues: [["shayzienHands", 1]] },
      { part: "torso", text: "You inspect the victim's torso. There's a single stab wound to the heart that is almost certainly the cause of death." },
      { part: "legs", text: "You inspect the victim's legs. You don't find anything of note." },
    ]);
  }

  function shayzienBlood({ player, objectId }) {
    if (!BLOOD_SHAYZIEN.has(objectId) || stageOf(player) < STAGE_SHAYZIEN || stageOf(player) > STAGE_WORKED_OUT) return false;
    player.getPacketSender().sendInterface(BLOOD_SHAYZIEN_INTERFACE);
    setFlag(player, "shayzienWall", 2);
    return true;
  }

  function shayzienShelves({ player, objectId }) {
    if (objectId !== SHELVES_SHAYZIEN || stageOf(player) < STAGE_SHAYZIEN || stageOf(player) > STAGE_WORKED_OUT) return false;
    play(player, [["E", () => setFlag(player, "shayzienShelves")], ["D", ...SHELF_BOTTLES, "You search the shelves and find various bottles of wine. You notice one of the bottles has an inscription on it: 'We shape the stone. The stone shapes us.'"]]);
    return true;
  }

  /**
   * The war tent: once the wall is read, stepping on the tiles by the camp fades into the scene. It ends at Edwards' house.
   */
  const lastX = new WeakMap();
  function warTentTrigger({ player }) {
    const here = player.getLocation();
    const x = here.getX(), before = lastX.get(player);
    lastX.set(player, x);
    // Running east or west covers two tiles a tick: the one passed over counts too.
    const passed = Math.abs(x - before) === 2 ? (x + before) / 2 : x;
    if (here.getZ() !== 0 || !(WAR_TENT_TRIGGER.has(`${x},${here.getY()}`) || WAR_TENT_TRIGGER.has(`${passed},${here.getY()}`))) return;
    if (stageOf(player) === STAGE_DECODE && !Scenes.get(player)) warTentScene(player);
  }

  // One column either side of the trigger: a run passing over it starts and ends inside.
  class WarTentArea extends Area {
    constructor() { super([new Boundary(1495, 1497, 3635, 3636, 0)]); }
    process(actor) { if (actor.isPlayer?.()) warTentTrigger({ player: actor.getAsPlayer() }); }
    postLeave(actor) { if (actor.isPlayer?.()) lastX.delete(actor.getAsPlayer()); }
  }

  function warTentScene(player) {
    const at = ({ x, y }) => [x, y];
    const [playerStop, hudsonStop, breimanStop] = [TILES.tentPlayerStop, TILES.tentHudsonStop, TILES.tentBreimanStop].map(at);
    // Breiman names a male suspect "him"; the other wording is ours.
    const suspect = player.getAppearance?.()?.isMale?.() === false ? "her" : "him";
    openScene(player, "war tent", WAR_TENT_BOUNDS, ({ scene, later, stand, look, face, walk, arrived, walkTo, line, film, blackOut }) => {
      moveFacing(player, at(TILES.tentPlayer), playerStop);
      const hudson = stand(HUDSON_CUTSCENE_NPC_ID, at(TILES.tentHudson), SOUTH_ANGLE);
      const breiman = stand(GUARD_ONE_NPC_ID, at(TILES.tentBreiman), SOUTH_ANGLE);
      const breimanRuns = () => {
        // The soldier has no run of his own, so he borrows the human one for the dash.
        breiman.setMovementSteps(2);
        breiman.setBaseAnimations({ walk: HUMAN_RUN_ANIMATION });
        walkTo(breiman, [breimanStop], () => {
          breiman.setMovementSteps(1);
          breiman.setBaseAnimations(null);
          look(breiman, hudsonStop);
          look(hudson, breimanStop);
        });
        later(2, () => line([
          ["N", BREIMAN_NPC_ID, "Sergeant Hudson! Sergeant Hudson!"],
          ["N", HUDSON_NPC_ID, "What is it, Corporal?"],
          ["N", BREIMAN_NPC_ID, "It's not good, Sergeant. The killer has struck again!"],
          ["E", () => look(hudson, playerStop)],
          ["N", HUDSON_NPC_ID, "Right, take this one to a cell. Make sure it's a bit more secure this time..."],
          ["N", BREIMAN_NPC_ID, `I don't think it was ${suspect}, Sergeant. A hooded figure was spotted leaving the crime scene, literally just now!`],
          ["N", HUDSON_NPC_ID, "An accomplice then... Sent here to cause a distraction for the killer so they could strike again."],
          ["P", "Sergeant, I know you don't trust me, but you have to believe me! I had nothing to do with any of this. I'm just trying to help!"],
          ["N", HUDSON_NPC_ID, "Then how did you know where the killer would be next?"],
          ["P", "From the letter they left in Land's End. I managed to translate it. They wanted us to know. They've been toying with us the whole time!"],
          ["N", HUDSON_NPC_ID, "You translated the letter? Curious..."],
          ["P", "Please... let me help, Sergeant. We still have a chance to end this."],
          ["N", HUDSON_NPC_ID, "Hmm... Very well, but the Corporal here will be keeping a very close eye on you."],
          ["E", () => look(hudson, breimanStop)],
          ["N", HUDSON_NPC_ID, "Who is the victim, Corporal?"],
          ["N", BREIMAN_NPC_ID, "It's... It's the former Commissioner."],
          ["N", HUDSON_NPC_ID, "I see..."],
          ["N", HUDSON_NPC_ID, "Come on then, let's get over there."],
        ], leave));
      };
      // Both soldiers go back and the player follows Hudson, fading out on the way.
      const leave = () => {
        walk(hudson, at(TILES.tentHudson));
        walk(breiman, at(TILES.tentBreiman));
        later(1, () => walk(player, at(TILES.tentHudson)));
        later(2, () => {
          setStage(player, STAGE_SHAYZIEN);
          const { x, y } = TILES.shayzienArrival;
          blackOut(() => leaveScene(player, scene, { at: [x, y], walkTo: at(TILES.shayzienStop) }));
        });
      };
      later(1, () => {
        film(WAR_TENT_CAMERA, false);
        walk(player, playerStop);
        walkTo(hudson, [hudsonStop], () => look(hudson, playerStop));
        arrived(player, playerStop, () => face(hudsonStop));
        later(1, () => Scenes.fade(player, false));
        // Said as the two of them walk up.
        later(3, () => line([
          ["N", HUDSON_NPC_ID, "Going somewhere?"],
          ["P", "Sergeant Hudson! We need to act fast! I think the killer is targeting a Shayzien leader!"],
          ["N", HUDSON_NPC_ID, "You flee one crime scene, arrive at another, then escape imprisonment, but now you expect me to listen to you? Why?"],
          ["P", "I take it you saw the message left in that cell? Betty is missing!"],
          ["N", HUDSON_NPC_ID, "Yes, and right now you're the prime suspect."],
          ["P", "We don't have time for this!"],
        ], breimanRuns));
      });
    });
  }

  // --- The island, the finale and the reward ---------------------------------------------------

  /** The plant on the island hides the trapdoor to the hideout. */
  function plantInspect({ player, objectId }) {
    if (objectId !== PLANT || stageOf(player) < STAGE_WORKED_OUT) return false;
    play(player, [["O", "It looks like there's a trapdoor under the plant.", [
      ["Go down it.", () => {
        player.getPacketSender().sendInterfaceRemoval();
        atWall(player, CLIMB_DOWN_ANIMATION, null, () => {
          if (stageOf(player) === STAGE_WORKED_OUT) setStage(player, STAGE_HIDEOUT);
          // The letters stay behind on the way in.
          for (const letter of [JACKS_LETTER, BERNARDS_LETTER]) takeAll(player, letter);
          player.moveTo(new Location(HIDEOUT_ARRIVAL.x, HIDEOUT_ARRIVAL.y, 0));
        });
      }],
      ["Leave it.", null],
    ]]]);
    return true;
  }

  /** The hideout ladder has no counterpart in the map (the trapdoor is a plant), so the plugin supplies the exit. */
  function hideoutLadder({ player, objectId }) {
    if (objectId !== HIDEOUT_LADDER || stageOf(player) < STAGE_WORKED_OUT) return false;
    api.emitCustomEvent("ladders:climbUp", { player, destination: new Location(ISLAND_EXIT.x, ISLAND_EXIT.y, 0) });
    return true;
  }

  function hideoutBlood({ player, objectId }) {
    const stage = stageOf(player);
    if (!BLOOD_HIDEOUT.has(objectId) || stage < STAGE_WORKED_OUT || stage > STAGE_FINALE) return false;
    const at = player.getLocation().clone();
    sound(player, HIDEOUT_SOUND);
    Scenes.later(player, 1, () => {
      if (!player.getLocation().equals(at)) return;
      faceMessage(player);
      player.getPacketSender().sendInterface(HIDEOUT_INTERFACE);
    });
    return true;
  }

  // The message is on the east wall of the tile in front of it, which the player may be standing on.
  function faceMessage(player) {
    const here = player.getLocation();
    player.forcePositionToFace(new Location(here.getX() + 1, here.getY(), here.getZ()));
  }

  /** Closing the message on the wall starts the finale. */
  function hideoutBloodClosed({ player, interfaceId }) {
    if (interfaceId !== HIDEOUT_INTERFACE || stageOf(player) < STAGE_WORKED_OUT || stageOf(player) >= STAGE_FINALE) return;
    // Closed by something else the player did (a teleport, a menu, a step away) or by their death, it is there to read again.
    const at = player.getLocation().clone();
    Scenes.later(player, 1, () => {
      if (Scenes.get(player) || player.getHitpoints() <= 0 || player.isTeleportingReturn?.() || !player.getLocation().equals(at)) return;
      if (Scenes.chatOpen(player) || (player.getInterfaceId?.() ?? -1) >= 0) return;
      finaleScene(player);
    });
  }

  /**
   * The finale: knocked out from behind, Betty's confession and the soldiers. The stage only moves once Betty is dead, so a
   * scene cut short can be watched again from the wall; the last words with Hudson, outside, are an ordinary talk.
   */
  function finaleScene(player) {
    openScene(player, "finale", HIDEOUT_BOUNDS, ({ scene, later, stand, look, walk, arrived, walkTo, line, film, blackOut }) => {
      let betty, hudson, breiman, campter;
      openHideoutDoor(scene);
      moveFacing(player, FINALE_TILES.atWall, [FINALE_TILES.atWall[0] + 1, FINALE_TILES.atWall[1]]);
      const hooded = stand(HOODED_NPC_ID, FINALE_TILES.hooded, NORTH_ANGLE);
      const struck = () => {
        look(hooded, [FINALE_TILES.atWall[0] + 1, FINALE_TILES.atWall[1]]);
        animate(hooded, KNOCKOUT_ANIMATION, KNOCKOUT_DELAY);
        sound(player, KNOCKOUT_SOUND, KNOCKOUT_DELAY);
        later(1, () => {
          scene.lying = true;
          player.performGraphic(api.core.Graphic.atHeight(STUNNED_GRAPHIC, STUNNED_HEIGHT));
          animate(player, FALL_ANIMATION);
          sound(player, STUNNED_SOUND);
          later(1, () => blackOut(wake, 4));
        });
      };
      // Still black: the voice speaks before the floor comes into view.
      const wake = () => {
        Scenes.removeActor(scene, hooded);
        moveFacing(player, FINALE_TILES.floor, FINALE_TILES.betty);
        animate(player, -1);
        betty = stand(BETTY_REVEALED_NPC_ID, FINALE_TILES.betty, NORTH_ANGLE);
        hideLocs(player, scene, FLOOR_SHOT_HIDDEN);
        film(FINALE_CAMERAS.floor, true);
        later(3, () => line([["N", BETTY_PRE_REVEAL_NPC_ID, "Get up."]], () => later(1, () => {
          Scenes.fade(player, false);
          later(1, () => animate(player, COMING_ROUND_ANIMATION));
          later(3, () => line([["N", BETTY_REVEALED_NPC_ID, "I said get up."]], getUp));
        })));
      };
      const getUp = () => {
        animate(player, GET_UP_ANIMATION);
        scene.lying = false;
        hudson = stand(HUDSON_CUTSCENE_NPC_ID, FINALE_TILES.hudson[0], NORTH_ANGLE);
        breiman = stand(GUARD_ONE_NPC_ID, FINALE_TILES.breiman[0], NORTH_ANGLE);
        campter = stand(GUARD_TWO_NPC_ID, FINALE_TILES.campter[0], NORTH_ANGLE);
        // Only "What is this?" is recorded; the other two go on from where her answers fit.
        const ITS_ME = ["N", BETTY_REVEALED_NPC_ID, "Of course it was me. Who else could it have been?"];
        later(1, () => line([["P", "Betty!"], ["O", "Select an option", [
          ["What is this?", () => confession([
            ["P", "What is this?"],
            ["N", BETTY_REVEALED_NPC_ID, "You should know what this is... You investigated it. All those clues... and you still couldn't work it out."],
            ["P", "It was... It was you!"],
            ITS_ME,
          ])],
          ["It was you!", () => confession([["P", "It was you!"], ITS_ME])],
          ["Just as I suspected!", () => confession([["P", "Just as I suspected!"], ITS_ME])],
        ]]], null));
      };
      const confession = (opening) => line([
        ...opening,
        ["P", "But... your own father... Why?"],
        ["N", BETTY_REVEALED_NPC_ID, "Because he was a monster! For my entire childhood we lived in fear of him, until the day finally came when my mother decided enough was enough..."],
        ["N", BETTY_REVEALED_NPC_ID, "But he couldn't allow that! He couldn't let her be free. That's why he poisoned her! Her and my sister!"],
        ["N", BETTY_REVEALED_NPC_ID, "Then, with a little help from his Keystone Lodge friends, he had it all covered up!"],
        ["N", BETTY_REVEALED_NPC_ID, "But now, after all these years, it's finally over! They're finally dead! All that remains now, is you."],
        ["P", "Me? Why? I tried to help you!"],
        ["N", BETTY_REVEALED_NPC_ID, "But you never once looked deeper! Don't you see? You're just as big a part of the problem as they were!"],
        ["N", BETTY_REVEALED_NPC_ID, "People like them... the only reason they get away with the things they do is because people like you stand by and let them!"],
        ["N", BETTY_REVEALED_NPC_ID, "You never really cared! You people never do! This was all just a bit of fun to you. But now the fun is over..."],
        // The soldiers come in on Hudson's first words.
        ["E", soldiers],
        ["N", HUDSON_NPC_ID, "Indeed it is."],
      ], () => arrived(campter, FINALE_TILES.campter.at(-1), () => line([
        ["N", BETTY_REVEALED_NPC_ID, "What...? How?!"],
        ["N", HUDSON_NPC_ID, "By following the clues, Betty. Isn't that what you wanted?"],
        ["N", BETTY_REVEALED_NPC_ID, "But you never even cared!"],
        ["N", HUDSON_NPC_ID, "Oh I very much did. That's why one of the first things I did was look into the death of your mother and sister. The investigation into their deaths was quite thorough..."],
        ["N", HUDSON_NPC_ID, "The conclusion? An illness. One so tragic, the surviving daughter never fully recovered. She spent years in care, but eventually her father decided to bring her home."],
        ["N", HUDSON_NPC_ID, "He was advised against it. She was unpredictable. Sometimes even violent. But he insisted."],
        ["N", BETTY_REVEALED_NPC_ID, "You're lying!"],
        ["N", HUDSON_NPC_ID, "The people you killed were innocent, Betty. No one is to blame for what happened to your mother and sister. You've just never been able to accept that."],
        ["N", HUDSON_NPC_ID, "Now, I think it's time to bring this madness to an end. You're coming with us, Betty."],
        ["N", BETTY_REVEALED_NPC_ID, "So you can execute me in front of a cheering crowd? Or lock me in a cell to live the rest of my life with no sunlight and a diet of mouldy bread? No. This ends here!"],
      ], stab)));
      const soldiers = () => {
        showLocs(player, scene);
        hideLocs(player, scene, DOOR_SHOT_HIDDEN);
        film(FINALE_CAMERAS.door, true);
        walkTo(hudson, FINALE_TILES.hudson.slice(1));
        walkTo(breiman, FINALE_TILES.breiman.slice(1), () => look(breiman, FINALE_TILES.floor));
        walkTo(campter, FINALE_TILES.campter.slice(1), () => look(campter, FINALE_TILES.floor));
        later(1, () => betty.setFaceAngle(SOUTH_ANGLE));
      };
      const stab = () => {
        betty.setNpcTransformationId(BETTY_DEAD_NPC_ID);
        animate(betty, SEPPUKU_ANIMATION);
        for (const [id, delay] of SEPPUKU_SOUNDS) sound(player, id, delay);
        later(7, () => line([
          ["N", HUDSON_NPC_ID, "*sigh*"],
          ["N", HUDSON_NPC_ID, "Come on, adventurer, let's get you out of here. Corporals... get started on cleaning up here."],
        ], () => {
          walk(hudson, FINALE_TILES.hudson[0]);
          setStage(player, STAGE_FINALE);
          blackOut(() => leaveScene(player, scene, {
            at: [ISLAND_EXIT.x, ISLAND_EXIT.y], facing: [TILES.hudsonHideout.x, TILES.hudsonHideout.y], then: () => finaleHudson(player),
          }));
        }));
      };
      later(1, () => {
        film(FINALE_CAMERAS.struck, false);
        later(1, () => {
          Scenes.fade(player, false);
          walkTo(hooded, FINALE_TILES.behind, struck);
        });
      });
    });
  }

  /** The hideout's door stands open throughout, in the scene's own area, so the soldiers can come through it. */
  function openHideoutDoor(scene) {
    const { id, open, x, y, face } = HIDEOUT_DOOR;
    const quarterOn = (face + 1) & 3;
    api.core.ObjectManager.deregister(new GameObject(id, spot([x, y]), 0, face, scene.area), true);
    Scenes.loc(scene, { id: open, x, y: y + 1, type: 0, face: quarterOn });
    scene.swungDoor = [new GameObject(open, spot([x, y + 1]), 0, quarterOn, null), new GameObject(id, spot([x, y]), 0, face, null)];
  }

  /** The last words outside the hideout; Hudson waits there for anyone who missed them. */
  function finaleHudson(player) {
    if (held.has(player)) return;
    lockedPlay(player, [...PAPERWORK_LINES, ["A", () => {
      locked.delete(player);
      if (stageOf(player) !== STAGE_FINALE) return;
      escort(player, {
        text: "Sergeant Hudson departs.",
        backIn: 2,
        moved: () => { setStage(player, STAGE_DEPARTED); completeOnce(player); },
      });
    }]]);
  }

  /** The reward follows the box, however the box goes: nobody is left to ask for it. */
  function completeOnce(player) {
    Scenes.later({}, 1, () => {
      if (player.isRegistered?.() === false || stageOf(player) !== STAGE_DEPARTED) return;
      if (held.has(player) || Scenes.chatOpen(player) || player.getHitpoints() <= 0) return completeOnce(player);
      quest.complete(player);
    });
  }

  function grantReward(player, _quest, options = {}) {
    if (options?.experience !== false) {
      const skills = player.getSkillManager();
      skills.addExperiences(Skill.AGILITY, 2500);
      skills.addExperiences(Skill.THIEVING, 2500);
    }
    syncNpcs(player);
  }

  /** Hudson at the Shayzien Administration after the quest: Transcript:Sergeant Hudson. */
  function postQuestHudson(player) {
    const menu = () => play(player, [["O", "Select an option", [
      ["How are things going?", () => play(player, [
        ["P", "How are things going?"],
        ["N", HUDSON_NPC_ID, "Well, this is Kourend, so there's never any shortage of work to be doing. We've had three murders in the past couple of days alone."],
        ["P", "Any interesting ones?"],
        ["N", HUDSON_NPC_ID, "Like the Betty case? No, just a few robberies gone wrong in Piscarilius."],
        ["P", "Maybe I could help you out with one of them?"],
        ["N", HUDSON_NPC_ID, "Thank you for the offer, but I think it would be best if you left the investigating to us this time."],
        ["P", "Fair enough."],
        ["A", menu],
      ])],
      ["Could I have another amulet?", () => anotherAmulet(player, menu)],
      ["I'd best get going.", () => say(player, HUDSON_NPC_ID, [["P", "I'd best get going."]])],
    ]]]);
    play(player, [["N", HUDSON_NPC_ID, "Adventurer."], ["A", menu]]);
  }

  function anotherAmulet(player, back) {
    const inventory = player.getInventory();
    const lead = [["P", "Could I have another amulet?"], ["N", HUDSON_NPC_ID, "You can, but it will cost you 1,500 coins."]];
    if (inventory.getAmount(ItemIdentifiers.COINS) < AMULET_PRICE) {
      play(player, [...lead, ["P", "Ah, I don't have enough on me. Never mind."], ["A", back]]);
    } else if (inventory.getFreeSlots() < 1 && inventory.getAmount(ItemIdentifiers.COINS) > AMULET_PRICE) {
      play(player, [...lead, ["P", "Ah, I don't have enough space to carry it. Never mind."], ["A", back]]);
    } else {
      play(player, [...lead, ["O", "Pay 1,500 coins for an amulet of sight?", [
        ["Yes.", () => {
          if (inventory.getAmount(ItemIdentifiers.COINS) < AMULET_PRICE) return;
          inventory.deleteNumber(ItemIdentifiers.COINS, AMULET_PRICE);
          give(player, AMULET_OF_SIGHT);
          play(player, [["P", "Sounds good to me."], ["I", AMULET_OF_SIGHT, "You give Sergeant Hudson 1,500 coins and he gives you an amulet of sight in return."], ["P", "Thanks!"], ["A", () => postQuestHudson(player)]]);
        }],
        ["No.", () => play(player, [["P", "I think I'll pass."], ["N", HUDSON_NPC_ID, "Very well."], ["A", () => postQuestHudson(player)]])],
      ]]]);
    }
  }

  // --- journal --------------------------------------------------------------------------------

  function buildJournal(player, handle) {
    const stage = handle.getStage(player);
    if (stage >= STAGE_COMPLETE) return ["<str>Betty Holland was the killer. She took her own life when the Shayzien Constabulary found her.</str>", "", "<col=ff0000>QUEST COMPLETE!</col>"];
    if (stage >= STAGE_FINALE) return ["<str>I found the killer's hideout.</str>", "", "I should talk to <col=800000>Sergeant Hudson</col>, outside it."];
    if (stage >= STAGE_HIDEOUT) return ["<str>I found the killer's hideout.</str>", "", "I should look at the message on its <col=800000>wall</col>."];
    if (stage >= STAGE_WORKED_OUT) return ["<str>I searched the former Commissioner's house.</str>", "", "The killer wants to be found. I need to work out where they are, and", "go there."];
    if (stage >= STAGE_SHAYZIEN) return ["<str>Sergeant Hudson let me look at the crime scene.</str>", "", ...(foundAll(player, EDWARDS_HOUSE)
      ? ["I should tell <col=800000>Sergeant Hudson</col> what I found."]
      : ["I should search <col=800000>Commissioner Edwards' house</col> in the Shayzien Encampment and", "talk to <col=800000>Kyle</col> and <col=800000>Sergeant Hudson</col>."])];
    if (stage >= STAGE_DECODE) return ["<str>I found Betty gone and a message on the cell wall.</str>", "", "I should decode the letter and go to the <col=800000>War Tent</col> in the", "<col=800000>Shayzien Encampment</col>."];
    if (stage >= STAGE_JENSEN_DONE) return ["<str>I searched Captain Jensen's house.</str>", "", "I should return to the <col=800000>cell</col>."];
    if (stage >= STAGE_ESCAPED) return ["<str>I climbed out of the cell.</str>", "", "I need to search <col=800000>Captain Jensen's house</col>, the north-westernmost house in", "<col=800000>Port Piscarilius</col>, without being seen by the guards."];
    if (stage >= STAGE_CELL) return ["<str>I went to Port Piscarilius with Betty and we were arrested.</str>", "", "I need to find a way out of the <col=800000>cell</col>."];
    if (stage >= STAGE_PISCARILIUS) return ["I went to Port Piscarilius with Betty.", "", "<col=800000>Sergeant Hudson</col> is outside Captain Jensen's house."];
    if (stage >= STAGE_READY) return ["<str>I found clues at Betty's uncle's house.</str>", "", "I should go with Betty to <col=800000>Port Piscarilius</col> to see Captain Jensen."];
    if (stage >= STAGE_BASEMENT) return ["<str>I found Betty's uncle dead in his basement.</str>", "", ...(foundAll(player, HOSIDIUS)
      ? ["I should tell <col=800000>Betty</col> what I found."]
      : ["I should inspect the body, search the house and garden, read what I", "find, and talk to <col=800000>Betty</col> and the people outside."])];
    if (stage >= STAGE_UNCLE) return ["<str>I told Sergeant Hudson what I found.</str>", "", "I need to meet <col=800000>Betty</col> at her uncle's house, north west of the", "<col=800000>Tithe Farm</col>, and find a way inside."];
    if (stage >= STAGE_REPORTED) return ["<str>I told Sergeant Hudson what I found.</str>", "", `I should talk to <col=800000>${stage === STAGE_REPORTED ? "Sergeant Hudson" : "Betty"}</col> at <col=800000>Land's End</col>.`];
    if (stage >= STAGE_PERMITTED && foundAll(player, LANDS_END)) return ["I have found what I can at <col=800000>Land's End</col>.", "", "I should tell <col=800000>Sergeant Hudson</col> what I found."];
    if (stage >= STAGE_PERMITTED) return ["<col=800000>Sergeant Hudson</col> has let me look around the house at <col=800000>Land's End</col>.", "", "I should inspect the body, search the house, read what I find, and", "talk to <col=800000>Betty</col> and the neighbours."];
    if (stage >= STAGE_STARTED) return ["<col=800000>Betty</col>'s father has been murdered. I should speak to", "<col=800000>Sergeant Hudson</col> to get permission to investigate."];
    return ["I can start this quest by speaking to <col=800000>Betty</col> at", "<col=800000>Land's End</col>.", "", "I need level 22 Agility and level 20 Thieving (not boostable)."];
  }

  /**
   * Moves a save from before the recording onto its stages and clue varbits, once. The old numbers that changed meaning:
   * 1 started, 8 / 20 / 30 / 40 every clue found, 26-28 the plank out.
   */
  function migrateSave(player) {
    if (player.getAttribute(STAGE_VERSION_ATTRIBUTE) === true) return;
    player.setAttribute(STAGE_VERSION_ATTRIBUTE, true);
    const old = stageOf(player);
    if (old <= 0 || old >= STAGE_COMPLETE) return;
    const was = flagsOf(player);
    const level = (name) => Number(was[name]) || 0;
    const { cellBlood, ...flags } = was; // had the drawers' varbit
    Object.assign(flags, {
      wall: level("wall") && 2,
      shayzienWall: level("shayzienWall") && 2,
      hosidiusHead: level("hosidiusHead") && level("hosidiusHead") + 1,
      certificate: level("confrontationInfo") ? 3 : level("certificate"),
      confrontationInfo: level("strangerInfo"),
      strangerInfo: 0,
      uncleJob: 0,
    });
    for (const [area, foundBy] of [[LANDS_END, 8], [HOSIDIUS, 20], [JENSENS_HOUSE, 30], [EDWARDS_HOUSE, 40]]) {
      if (old >= foundBy) Object.assign(flags, area.clues, { [area.notify]: 1 });
    }
    player.setAttribute(FLAGS_ATTRIBUTE, flags);
    const any = (area) => foundAny(player, area);
    const here = player.getLocation();
    const out = level("plankRemoved") > 0 && !(here.getZ() === 0 && inArea(here, CELL_AREA));
    const escaping = any(JENSENS_HOUSE) ? STAGE_JENSEN : out ? STAGE_ESCAPED : STAGE_WAY_OUT;
    const moved = {
      1: STAGE_STARTED,
      4: any(LANDS_END) ? STAGE_INVESTIGATING : STAGE_PERMITTED,
      8: STAGE_INVESTIGATING,
      12: askedOf(player)["betty:outside"] ? STAGE_BREAK_IN : STAGE_UNCLE,
      20: STAGE_SEARCH_BASEMENT,
      26: escaping,
      28: escaping,
      30: STAGE_JENSEN_DONE,
      36: any(EDWARDS_HOUSE) ? STAGE_EDWARDS : STAGE_SHAYZIEN,
    }[old];
    if (moved !== undefined && moved !== old) quest.setStage(player, moved);
  }

  function handleLogin({ player }) {
    migrateSave(player);
    // Logged out between Hudson leaving and the scroll: he is back, to go again.
    if (stageOf(player) === STAGE_DEPARTED) quest.setStage(player, STAGE_FINALE);
    sendFlags(player);
    refreshQuestList(player);
    syncNpcs(player);
  }

  /** The player's own NPCs leave with them; the next login places a new set. */
  function handleLogout({ player }) {
    for (const key of [...(tracked.get(player)?.keys() ?? [])]) remove(player, key);
  }

  quest = registerQuest(api, {
    key: "writings_on_the_wall",
    name: "The Writing's on the Wall",
    varbitId: STAGE_VARBIT,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 1,
    xpRewards: [
      { skillId: Skill.AGILITY.getIndex(), amount: 2500, label: "Agility" },
      { skillId: Skill.THIEVING.getIndex(), amount: 2500, label: "Thieving" },
    ],
    buildJournal,
    rewardItemId: AMULET_OF_SIGHT,
    rewardItemLabel: "Amulet of Sight",
    scrollItemId: JACKS_LETTER,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    completionJingleId: 154, // quest complete 3
    onReward: grantReward,
  });

  api.persistAttribute(FLAGS_ATTRIBUTE, {});
  api.persistAttribute(ASKED_ATTRIBUTE, {});
  api.persistAttribute(STAGE_VERSION_ATTRIBUTE, false);

  api.onNpcInteraction("Betty", { "Talk-to": talkBetty });
  api.onNpcInteraction("Sergeant Hudson", { "Talk-to": talkHudson });
  api.onNpcInteraction("Corporal Breiman", { "Talk-to": talkCorporal(BREIMAN_NPC_ID) });
  api.onNpcInteraction("Corporal Campter", { "Talk-to": talkCorporal(CAMPTER_NPC_ID) });
  api.onNpcInteraction("Hugor", { "Talk-to": talkHugor });
  api.onNpcInteraction("Lan the Butcher", { "Talk-to": talkLan });
  api.onNpcInteraction("Monk", { "Talk-to": talkMonk });
  api.onNpcInteraction("Joyce", { "Talk-to": talkJoyce });
  api.onNpcInteraction("Kyle", { "Talk-to": talkKyle });
  api.onObjectInteraction("Dead Body", { Inspect: bodyOption, Search: bodyOption });
  api.onObjectInteraction("Blood", { Inspect: bloodInspect });
  api.onObjectInteraction("Shelves", { Search: shelvesSearch });
  api.onObjectInteraction("Bed", { Search: butcherBed });
  // The generic door handler would open these doors first, so the quest answers before the named hooks run.
  api.onBeforeObjectInteraction(beforeDoor);
  api.onCustomEvent("ladders:climb", beforeJensenLadder);
  api.onCustomEvent("interface:closed", hideoutBloodClosed);
  holdSceneClicks(api, isHeld);
  api.onCustomEvent("player:death-began", died);
  api.onObjectInteraction("Window", { "Climb-through": windowClimb });
  api.onObjectInteraction("Ladder", { "Climb-up": climbUpLadder });
  api.onObjectInteraction("Ladder", { "Climb-down": houseLadderDown });
  api.onObjectInteraction("Plant", { Inspect: plantInspect });
  api.onObjectInteraction("Compost Bin", { Search: compostSearch });
  api.onObjectInteraction("Wall", { "Remove-plank": cellWall, "Climb-over": cellWall });
  api.onObjectRoute(routeCellWall);
  api.onObjectRoute(routeWindow);
  api.onObjectRoute(routeBasementBody);
  api.onObjectInteraction("Drawers", { Inspect: drawersInspect });
  api.onObjectInteraction("Wardrobe", { Search: wardrobeSearch });
  api.registerArea(new JensenHouseArea());
  api.registerArea(new WarTentArea());
  api.registerArea(new CellArea());
  for (const scene of CRIME_SCENES) api.registerArea(new CrimeSceneArea(scene));
  api.onObjectInteraction("Bookcase", { Search: bookcaseSearch });
  api.onItemAction("Letter", { Read: readLetter });
  api.onItemAction("Newspaper cutting", { Read: readNewspaper });
  api.onItemAction("Certificate", { Read: readCertificate });
  api.onItemAction("Bloody knife", { Inspect: inspectKnife });
  api.onItemAction("Human head", { Inspect: inspectHead });
  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(handleLogout);
};

/** Every tile the plugin moves a player to (z 0), so the test can check each against the map's collision. */
module.exports.MOVE_TO_TILES = Object.freeze({
  cell: [1787, 3780], cellInside: [1787, 3781], cellOutside: [1787, 3783],
  landsEndArrival: [1520, 3443], landsEndStop: [1520, 3438], landsEndAfter: [1519, 3437],
  doorStart: [1785, 3521], doorBack: [1785, 3523],
  basementArrival: [1749, 9933], basementInspection: [1749, 9935], houseExit: [1788, 3521],
  windowInside: [1784, 3525], windowOutside: [1783, 3525],
  piscariliusArrival: [1749, 3782],
  tentPlayer: [1497, 3631], tentPlayerStop: [1497, 3635],
  tentHudson: [1497, 3643], tentHudsonStop: [1497, 3638],
  tentBreiman: [1498, 3645], tentBreimanStop: [1498, 3639],
  shayzienArrival: [1448, 3632], shayzienStop: [1448, 3637],
  hideoutArrival: [1623, 9933], islandExit: [1616, 3581],
  finaleAtWall: [1625, 9942], finaleFloor: [1623, 9943], finaleHudsonOutside: [1617, 3581],
});
