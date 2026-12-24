/**
 * The Writing's on the Wall (members quest, 3 November 2026, cache revision 242, 1 Quest Point).
 * Betty at Land's End, Sergeant Hudson's permission, the Land's End evidence and witnesses, the
 * report to Hudson, Betty and the clues at her uncle's house in Hosidius, Port Piscarilius (the cell,
 * Jensen's house), the Shayzien crime scene, the island hideout and the finale, and the reward.
 *
 * Sources: the OSRS Wiki quest page and Transcript:The Writing's on the Wall (raw wikitext, sha256
 * in docs/quests/writings-on-the-wall/README.md) and the revision 242 cache. The generated
 * npc-dialogues export has no transcript for these NPCs, so the conversations are replayed here
 * from the Wiki text (as Daddy's Home and Mudfoot's Big Adventure do). The Wiki marks the
 * transcript incomplete; those cases are not invented.
 *
 * Cache facts (dbrow 17231 `quest_writingsonthewall`, gamevals):
 *   - quest id 219, members, start NPC wotw_betty_lands_end (16845), completion value 48,
 *     requirements Agility 22 and Thieving 20, rewards 2,500 Agility and 2,500 Thieving XP;
 *   - the stage is varbit `wotw` (16800, bits 0-8 of varp `wotw_primary` 6242); 36 flag varbits
 *     (16801-16834) live in that varp and in `wotw_secondary` 6243;
 *   - the cache's NPC and loc transforms key what is visible on that value: Betty at Land's End 0-12,
 *     Hudson and the corporals at Land's End 0-8, Betty outside her uncle's house 12-14 and inside
 *     16-20, the Land's End body inspectable at 4-6 and only "searchable" at 0-2 and 8-12. The
 *     stage numbers below sit inside those windows; the cache does not name the values between
 *     them, so they are this server's choice.
 *
 * Stages: 0 not started, 1 told to find Hudson, 4 permission to investigate, 8 all Land's End
 * evidence found (report to Hudson), 12 reported and at the uncle's house (10 is not used), 14 Betty
 * met outside it (break in), 16 in the
 * basement, 20 all Hosidius clues found (ready for Port Piscarilius), 22 the arrest (passed through),
 * 24 in the cell, 26 plank out, 30 Jensen's house done, 32 back in the cell, 34 the cell wall read, 36 the
 * war tent scene done, 40 all Shayzien clues found (the island hideout opens), 44 the finale seen (Hudson
 * waits in the hideout), 48 complete.
 */
module.exports = function registerTheWritingsOnTheWallQuest(api) {
  const {
    ActionDialogue,
    Area,
    Boundary,
    DialogueChainBuilder,
    EndDialogue,
    ItemIdentifiers,
    ItemStatementDialogue,
    DoubleItemStatementDialogue,
    Location,
    NpcDialogue,
    NpcIdentifiers,
    OptionDialogue,
    PlayerDialogue,
    Skill,
    StatementDialogue,
  } = api.core;
  const { registerQuest, refreshQuestList, questStartMessage } = require("../QuestRuntime");
  const { createQuestScenes } = require("../QuestScenes");
  const Scenes = createQuestScenes(api, { onEnd: (player, scene, logout) => {
    // A scene that walked its owner gives their run back, before a logout is saved.
    if (scene.wasRunning) player.setRunning(true);
    // A scene that moved its owner puts them back if they log out part way.
    if (logout) return void (!scene.finished && scene.returnTo && player.setLocation(scene.returnTo));
    if (scene.lying && !logout) player.performAnimation(new api.core.Animation(-1));
    if (scene.zoomed || scene.filmed) player.getPacketSender().sendCameraUnlock(false);
    if (scene.zoomed) player.getPacketSender().sendClientScript(CAMERA_DO_ZOOM, USUAL_ZOOM, USUAL_ZOOM);
    Scenes.restoreTabs(player);
    if (scene.bookcaseHidden) player.getPacketSender().sendObject(sceneBookcase());
    // Ended early, with no lines to follow: give the chatbox back.
    if (!scene.finished && !logout) {
      player.getPacketSender().sendInterfaceRemoval();
      Scenes.fade(player, false);
    }
    // The door was swung in the scene's own area, and leaving it tells the client nothing: shut it there.
    if (scene.swungDoor && !logout) {
      const [open, closed] = scene.swungDoor;
      player.getPacketSender().sendObjectRemoval(open).sendObject(closed);
    }
    if (!scene.finished) syncNpcs(player);
  } });

  // --- cache ids (rev 242 gamevals) -----------------------------------------------------------
  const STAGE_VARBIT = 16800; // wotw
  const BETTY_NPC_ID = 16850; // wotw_betty_child "Betty"
  const BETTY_PRE_REVEAL_NPC_ID = 16853; // the Betty that wakes the player in the hideout, before the reveal
  const HUDSON_NPC_ID = 16861; // wotw_hudson_child "Sergeant Hudson"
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

  const STAGE_STARTED = 1;
  const STAGE_PERMITTED = 4;
  const STAGE_REPORT = 8;
  const STAGE_REPORTED = 10;
  const STAGE_UNCLE = 12;
  const STAGE_BREAK_IN = 14; // the cache offers the window's Climb-through at 13-15 only
  const STAGE_BASEMENT = 16;
  const STAGE_SEARCH_BASEMENT = 18; // the cache offers the basement searches from 17
  const STAGE_CLUES = 20;
  const STAGE_PISCARILIUS = 22; // arrested at Port Piscarilius
  const STAGE_CELL = 24; // in the cell, looking for a way out
  const STAGE_WAY_OUT = 26; // the cache offers the cell wall's Remove-plank from 25
  const STAGE_ESCAPED = 28; // the plank is out; Captain Jensen's house is next
  const STAGE_JENSEN_DONE = 30; // every clue in Jensen's house found; return to the cell
  const STAGE_CELL_BLOOD = 32; // back in the cell: Betty is gone and the east wall has a message
  const STAGE_DECODE = 34; // the wall is read; the letter can be decoded
  const STAGE_SHAYZIEN = 36; // the war tent scene is done; Edwards' house is next
  const STAGE_SHAYZIEN_DONE = 40; // every Shayzien clue found; the island hideout opens
  const STAGE_FINALE = 44; // the finale has been seen; the scene completes the quest (older saves finish with Hudson)
  const STAGE_COMPLETE = 48;

  // The flag varbits this flight reads, with the level each must reach for the evidence to count.
  const FLAG_VARBITS = {
    letter: 16801, // wotw_lands_end_letter (2 = taken)
    hands: 16802,
    wall: 16803, // wotw_lands_end_wall
    news: 16804, // wotw_lands_end_news (2 = taken)
    knife: 16805,
    butcherQuestioned: 16806,
    history: 16807, // Betty told me about her family
    bettyAlibi: 16808,
    hugorAlibi: 16809,
    foundWindow: 16811,
    hosidiusHead: 16812, // 1 = found in the compost, 2 = inspected
    certificate: 16813, // 2 = taken
    uncleJob: 16816, // Joyce
    drinkingHabits: 16817, // Betty on the drinking
    strangerInfo: 16818, // the monk
    confrontationInfo: 16819, // Betty on the Keystone Lodge
    piscHead: 16820,
    piscFeet: 16821,
    cellBlood: 16822,
    piscTorso: 16823,
    piscDagger: 16824,
    piscWardrobe: 16825,
    piscBed: 16826,
    plankRemoved: 16834,
    drawersBlood: 0, // no cache varbit: the drawers' blood is read through interface 985
    shayzienWall: 16827, // 2 bits
    shayzienShelves: 16828,
    shayzienEyes: 16829,
    shayzienVictimInfo: 16830, // asked Hudson about the victim
    shayzienWitness: 16831, // Kyle
    shayzienHands: 16832,
  };
  const REQUIRED_LEVEL = { letter: 2, news: 2, hosidiusHead: 2, certificate: 2 };
  const FLAGS_ATTRIBUTE = "writings-on-the-wall:flags";
  const LANDS_END_EVIDENCE = ["letter", "news", "wall", "knife", "butcherQuestioned", "history", "hugorAlibi"];
  const HOSIDIUS_CLUES = ["hosidiusHead", "certificate", "uncleJob", "strangerInfo", "drinkingHabits", "confrontationInfo"];
  const SHAYZIEN_CLUES = ["shayzienWall", "shayzienShelves", "shayzienEyes", "shayzienHands", "shayzienWitness"];
  const JENSEN_CLUES = ["piscHead", "piscFeet", "piscTorso", "piscDagger", "piscWardrobe", "piscBed"];
  const ASKED_ATTRIBUTE = "writings-on-the-wall:asked";

  // Interfaces and items (rev 242 gamevals).
  const CERTIFICATE_INTERFACE = 984; // wotw_certificate_hosidius
  const LETTER_HOSIDIUS_INTERFACE = 986; // wotw_letter_hosidius
  const LETTER_LANDS_END_INTERFACE = 987; // wotw_letter_lands_end
  const NEWS_INTERFACE = 988; // wotw_news_lands_end
  const BLOOD_LANDS_END_INTERFACE = 990; // wotw_wall_lands_end
  const JACKS_LETTER = ItemIdentifiers.LETTER_18; // wotw_letter_lands_end
  const NEWSPAPER = ItemIdentifiers.NEWSPAPER_CUTTING; // wotw_news_lands_end
  const BLOODY_KNIFE = ItemIdentifiers.BLOODY_KNIFE_2; // wotw_knife_lands_end
  const HUMAN_HEAD = ItemIdentifiers.HUMAN_HEAD; // wotw_head_hosidius
  const BERNARDS_LETTER = ItemIdentifiers.LETTER_19; // wotw_letter_hosidius
  const CERTIFICATE = ItemIdentifiers.CERTIFICATE_11; // wotw_certificate_hosidius
  // The two bottles in the shelf search's box, matched by eye to footage (items are only shown).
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
  const CLIMB_ANIMATION = 828; // the ladder climb; no capture of the window climb exists, matched by eye to quest footage
  const EAST_ANGLE = 1536; // of 2048, from south
  const CLIMB_DOWN_ANIMATION = 827; // the bend down that ladders climb down with
  const BASEMENT_ARRIVAL = { x: 1749, y: 9933 }; // one tile behind Betty
  const HOUSE_LADDER_FOOT = [1788, 3521]; // beside the ladder down (1789,3521)
  // Each door: where Betty waits outside it and steps in, where the player stands back to, and the fixed camera that
  // faces it from across the room. 50800 is on its tile's north edge, 50801 on its south.
  const DOOR_ENTRY = {
    [FRONT_DOOR]: { outside: [1785, 3520], inside: [1785, 3521], back: [1785, 3523], camera: [[1784, 3524, 195], [1788, 3519, -17]] },
    [BACK_DOOR]: { outside: [1788, 3527], inside: [1788, 3526], back: [1788, 3524], camera: [[1786, 3520, 600], [1787, 3525, 200]] },
  };
  const SCENE_BOUNDS = [[1783, 1790, 3519, 3528]];
  // The footage has no bookcase in shot: it would stand between the camera and the door.
  const sceneBookcase = () => new api.core.GameObject(BOOKCASE, new Location(1784, 3523, 0), 10, 0, null);
  // camera_do_zoom(fixed, resizable): the footage's lens is wider than play. 512 is the game's usual zoom.
  const CAMERA_DO_ZOOM = 42;
  const SCENE_ZOOM = 364;
  const USUAL_ZOOM = 512;
  const FADE_TICKS = 2;
  // Port Piscarilius (rev 242 gamevals; tiles from the cache map).
  const CELL_WALL = 50812; // wotw_piscarilius_cell_wall: Remove-plank, then Climb-over (varbit wotw_plank_removed)
  const CELL_WALL_TILE = { x: 1787, y: 3782 }; // the cache places the wall on the cell's north edge
  const BODY_JENSEN = new Set([50815, 50816, 50817]); // wotw_armour_stand_piscarilius
  const DRAWERS_JENSEN = 50819; // wotw_drawers_piscarilius
  const WARDROBE_JENSEN = 63314;
  const BED_JENSEN = 63315;
  const BLOOD_CELL = new Set([63309, 63310]); // wotw_blood_piscarilius
  const DRAWERS_INTERFACE = 985; // wotw_drawers_piscarilius
  const BLOOD_CELL_INTERFACE = 991; // wotw_wall_piscarilius
  const CELL = { x: 1787, y: 3780 }; // one west and one north of Betty, as footage shows
  const ARREST_BOUNDS = [[1744, 1760, 3776, 3790], [1744, 1752, 9930, 9940]]; // Port Piscarilius, and the basement left from
  const DEPART_TICKS = 5; // how long the journey's line holds on the black screen
  const PICK_UP_ANIMATION = 832; // human_pickuptable: reaching for the plank
  // Tile of each ladder in Captain Jensen's house -> whether it goes up.
  const JENSEN_LADDERS = new Map([["1754,3782,0", true], ["1754,3782,1", false], ["1757,3780,1", true], ["1757,3780,2", false]]);
  const CELL_AREA = { minX: 1786, maxX: 1790, minY: 3779, maxY: 3782 };
  const JENSEN_HOUSE = { minX: 1751, maxX: 1760, minY: 3773, maxY: 3785 };
  // Shayzien (rev 242 gamevals; the Wiki map pins give the war tent, Edwards' house and Kyle).
  const BODY_EDWARDS = new Set([63316, 63317, 63318]); // wotw_bed_shayzien
  const BLOOD_SHAYZIEN = new Set([63320, 63321]); // wotw_blood_shayzien
  const SHELVES_HOSIDIUS = 50809; // wotw_drink_shelves_hosidius
  const SHELVES_SHAYZIEN = 63322; // wotw_drink_shelves_shayzien
  const BLOOD_SHAYZIEN_INTERFACE = 992; // wotw_wall_shayzien
  const WAR_TENT_TRIGGER = new Set(["1496,3635", "1496,3636"]); // picked in game
  const WAR_TENT_BOUNDS = [[1480, 1510, 3620, 3660], [1440, 1460, 3620, 3650]]; // the camp, and Edwards' house
  const WAR_TENT_CAMERA = [[1499, 3645, 512], [1497, 3639, 154]]; // picked in game
  const SOUTH_WEST_ANGLE = 256;
  const NORTH_EAST_ANGLE = 1280;
  const KYLE_NPC_ID = 16875; // wotw_forester "Kyle"
  // The island hideout (rev 242 gamevals; tiles from the cache map and the Wiki's Watson's house pin).
  const PLANT = 63325; // wotw_hideout_trapdoor_bush "Plant" at 1615,3582
  const HIDEOUT_LADDER = 63326; // wotw_hideout_ladder "Ladder" Climb-up at 1623,9932
  const BLOOD_HIDEOUT = new Set([63327, 63328]); // wotw_blood_hideout
  const HIDEOUT_INTERFACE = 989; // wotw_wall_hideout
  // North of the ladder (1623,9932): the column whose door (loc 11783 at 1623,9936) leads to the wall room. (1624,9936) is a side corridor cut off from it.
  const HIDEOUT_ARRIVAL = { x: 1623, y: 9934 };
  const ISLAND_EXIT = { x: 1617, y: 3584 };
  // The finale scene, picked in game against quest footage.
  const HOODED_NPC_ID = 16852; // wotw_betty_cutscene_hooded "Hooded Figure"
  const BETTY_REVEALED_NPC_ID = 16854; // wotw_betty_cutscene_revealed
  const BETTY_DEAD_NPC_ID = 16855; // wotw_betty_cutscene_revealed_dead
  const HIDEOUT_BOUNDS = [[1610, 1640, 9925, 9950], [1605, 1630, 3570, 3595]]; // the hideout, and the island above it
  // Camera, what it looks at, and the camera_do_zoom that gives the picked shot's lens.
  const FINALE_CAMERAS = {
    struck: [[1622, 9938, 315], [1625, 9942, 64], 430],
    floor: [[1621, 9938, 280], [1624, 9943, 61], 628],
    door: [[1622, 9945, 257], [1623, 9940, 67], 557], // a tile in from the reading, clear of the wall in front
  };
  const FINALE_TILES = {
    atWall: [1625, 9942], behind: [1624, 9942], hooded: [1624, 9938], // right up against the message
    floor: [1623, 9943], betty: [1623, 9941],
    // Single file up the passage (soldiers walk straight lines, and only the middle lane passes the door), then apart.
    hudson: [[1623, 9935], [1623, 9939]], breiman: [[1623, 9934], [1623, 9938], [1622, 9938]], campter: [[1623, 9933], [1623, 9938], [1624, 9938]],
    hudsonOutside: [1618, 3584],
  };
  const NORTH_ANGLE = 1024;
  /** Hudson after the finale: the last conversation. */
  const PAPERWORK_LINES = [
    ["N", 16861, "Well... This one is going to have some paperwork to deal with..."],
    ["P", "When did you realise?"],
    ["N", 16861, "Hmm?"],
    ["P", "That it was Betty."],
    ["N", 16861, "She was a prime suspect from the start. Such is always the case when dealing with a murder. In the vast majority of cases, the killer and the victim know each other."],
    ["N", 16861, "As for when I knew for sure, I had a strong hunch, but it was just that until you led us to her."],
    ["P", "It would have been nice of you to tell me..."],
    ["N", 16861, "Yes, it would have been, but through your own choices, you made yourself a suspect as well. It's nothing personal, but that is the way of things I'm afraid."],
    ["P", "I suppose..."],
    ["N", 16861, "If it makes you feel better, your work did end up being useful. You found a couple of things we missed, and you did a good job piecing everything together."],
    ["N", 16861, "I can't offer you much as thanks, but I do have an amulet here that might be useful to you."],
    ["N", 16861, "Now, I'd best get to work. We have a lot of tidying up to do. All the best, adventurer."],
  ];
  const KNOCKOUT_ANIMATION = "human_blunt_pound";
  const STUNNED_GRAPHIC = 245; // the stars a failed pickpocket puts over the head
  const FALL_ANIMATION = 836; // human_death: falls and stays down
  const LYING_ANIMATION = 838; // human_unconscious: holds for minutes, so the lines can be read lying down
  const GET_UP_ANIMATION = 8328; // human_getup_priority_10: the fall (836, forced priority 10) rejects plain human_getup (5)
  const SEPPUKU_ANIMATION = 15171; // wotw_human_seppuku
  const HIDEOUT_DOOR = { id: 11783, x: 1623, y: 9936, face: 1 }; // shut in the map; the soldiers come through it
  const AMULET_OF_SIGHT = ItemIdentifiers.AMULET_OF_SIGHT; // 34762
  const AMULET_PRICE = 1500;
  const BASEMENT_LADDER = 41428; // "Ladder" (Climb-up) at 1750,9933
  const HOUSE_LADDER = 41427; // "Ladder" (Climb-down) at 1789,3521: the way back down to Betty
  const BASEMENT_EXIT = { x: 1788, y: 3521 }; // back up into the house, just west of the ladder

  const startMessage = (player) => questStartMessage(player, "The Writing's on the Wall");

  // Approximate tiles: Land's End from the quest start map, Hosidius from the Wiki's house polygon.
  const WEST_ANGLE = 512;
  const WALK_OFF_TICKS = 4; // the walk off shows before the screen goes
  const HUMAN_RUN_ANIMATION = 824;
  const CAMP_WANDER = 2; // the soldiers and Kyle at Edwards' house potter about their marks
  const CAUGHT_TICKS = 3; // the shout is read before the screen goes
  const SOUTH_ANGLE = 0;
  const TILES = {
    betty: { x: 1519, y: 3438 },
    hudson: { x: 1518, y: 3440 },
    breiman: { x: 1521, y: 3441 },
    campter: { x: 1517, y: 3437 },
    bettyUncleOutside: { x: 1786, y: 3519 },
    bettyUncleInside: { x: 1749, y: 9934, face: [1745, 9938] }, // looking at the keg in the far corner
    bettyInspection: { x: 1749, y: 9935 }, // where the player inspects the body, in front of Betty
    joyce: { x: 1777, y: 3524 },
    cellBetty: { x: 1788, y: 3779 }, // picked in game against footage
    guardOne: { x: 1752, y: 3781, angle: WEST_ANGLE }, // picked in game
    guardTwo: { x: 1756, y: 3774, angle: SOUTH_ANGLE }, // picked in game
    tentPlayer: { x: 1497, y: 3630 }, // the war tent scene's marks, picked in game
    tentPlayerStop: { x: 1497, y: 3634 },
    tentHudson: { x: 1497, y: 3643 },
    tentHudsonStop: { x: 1497, y: 3637 },
    tentBreiman: { x: 1498, y: 3643 },
    tentBreimanStop: { x: 1498, y: 3638 },
    shayzienArrival: { x: 1448, y: 3631 }, // Edwards' house, picked in game
    shayzienStop: { x: 1448, y: 3637 },
    shayzienHudson: { x: 1450, y: 3639, wander: CAMP_WANDER },
    shayzienBreiman: { x: 1446, y: 3637, wander: CAMP_WANDER },
    shayzienCampter: { x: 1450, y: 3643, wander: CAMP_WANDER },
    kyle: { x: 1451, y: 3628, wander: CAMP_WANDER },
    hudsonHideout: { x: 1618, y: 3584 }, // by the trapdoor, never in the hideout: only for a save left at 44
    hudsonAdministration: { x: 1521, y: 3567 },
    monk: { x: 1787, y: 3512 },
    // The arrest at Port Piscarilius, placed by eye from footage (Betty's tile picked in game).
    arrestBetty: { x: 1749, y: 3783 },
    arrestPlayer: { x: 1749, y: 3782 },
    arrestHudson: { x: 1751, y: 3783 },
    arrestCorporal: { x: 1751, y: 3781 },
  };

  let quest;
  const tracked = new WeakMap();

  // --- state ----------------------------------------------------------------------------------

  const stageOf = (player) => quest.getStage(player);
  const objectAttr = (player, key) => (player.getAttribute(key) && typeof player.getAttribute(key) === "object" ? player.getAttribute(key) : {});
  const flagsOf = (player) => objectAttr(player, FLAGS_ATTRIBUTE);
  const flagLevel = (player, name) => Number(flagsOf(player)[name]) || 0;
  const hasFlag = (player, name) => flagLevel(player, name) >= (REQUIRED_LEVEL[name] ?? 1);
  const allFlags = (player, names) => names.every((name) => hasFlag(player, name));
  const askedOf = (player) => objectAttr(player, ASKED_ATTRIBUTE);

  function sendFlags(player) {
    const flags = flagsOf(player);
    const sender = player.getPacketSender();
    for (const [name, varbit] of Object.entries(FLAG_VARBITS)) if (varbit) sender.sendVarbit(varbit, Number(flags[name]) || 0);
  }

  function setFlag(player, name, level = 1) {
    if (flagLevel(player, name) >= level) return;
    player.setAttribute(FLAGS_ATTRIBUTE, { ...flagsOf(player), [name]: level });
    sendFlags(player);
    const stage = stageOf(player);
    if (stage >= STAGE_PERMITTED && stage < STAGE_REPORT && allFlags(player, LANDS_END_EVIDENCE)) setStage(player, STAGE_REPORT);
    if (stage >= STAGE_BASEMENT && stage < STAGE_CLUES && allFlags(player, HOSIDIUS_CLUES)) setStage(player, STAGE_CLUES);
    if (stage >= STAGE_ESCAPED && stage < STAGE_JENSEN_DONE && allFlags(player, JENSEN_CLUES)) setStage(player, STAGE_JENSEN_DONE);
    if (stage >= STAGE_SHAYZIEN && stage < STAGE_SHAYZIEN_DONE && allFlags(player, SHAYZIEN_CLUES)) setStage(player, STAGE_SHAYZIEN_DONE);
  }

  function asked(player, key) {
    player.setAttribute(ASKED_ATTRIBUTE, { ...askedOf(player), [key]: true });
  }

  function setStage(player, stage) {
    quest.setStage(player, stage);
    syncNpcs(player);
  }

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
    if (npc && tile.face) Scenes.later(player, 1, () => npc.forcePositionToFace(new Location(tile.face[0], tile.face[1], 0)));
    return npc;
  }

  function remove(player, key) {
    const map = tracked.get(player);
    const npc = map?.get(key);
    if (!npc) return;
    api.removeNpc(npc);
    map.delete(key);
  }

  /** The cache's visibility windows: who stands where at each stage. */
  function syncNpcs(player) {
    if (!player) return;
    const stage = stageOf(player);
    const at = (key, show, id, tile) => (show ? spawn(player, key, id, tile) : remove(player, key));
    at("hudson", stage <= STAGE_REPORT, HUDSON_NPC_ID, TILES.hudson);
    at("breiman", stage <= STAGE_REPORT, BREIMAN_NPC_ID, TILES.breiman);
    at("campter", stage <= STAGE_REPORT, CAMPTER_NPC_ID, TILES.campter);
    at("betty-lands-end", stage < STAGE_UNCLE, BETTY_NPC_ID, TILES.betty);
    at("betty-outside", stage >= STAGE_UNCLE && stage < STAGE_BASEMENT, BETTY_NPC_ID, TILES.bettyUncleOutside);
    at("betty-inside", stage >= STAGE_BASEMENT && stage <= STAGE_CLUES, BETTY_NPC_ID, TILES.bettyUncleInside);
    at("joyce", stage >= STAGE_UNCLE && stage < STAGE_PISCARILIUS, JOYCE_NPC_ID, TILES.joyce);
    at("monk", stage >= STAGE_UNCLE && stage < STAGE_PISCARILIUS, MONK_NPC_ID, TILES.monk);
    at("betty-cell", stage >= STAGE_CELL && stage < STAGE_CELL_BLOOD, BETTY_NPC_ID, TILES.cellBetty);
    const shayzien = stage >= STAGE_SHAYZIEN && stage <= STAGE_SHAYZIEN_DONE;
    at("hudson-shayzien", shayzien, HUDSON_NPC_ID, TILES.shayzienHudson);
    at("breiman-shayzien", shayzien, BREIMAN_NPC_ID, TILES.shayzienBreiman);
    at("campter-shayzien", shayzien, CAMPTER_NPC_ID, TILES.shayzienCampter);
    at("kyle", shayzien, KYLE_NPC_ID, TILES.kyle);
    at("hudson-hideout", stage === STAGE_FINALE, HUDSON_NPC_ID, TILES.hudsonHideout);
    at("hudson-administration", stage >= STAGE_COMPLETE, HUDSON_NPC_ID, TILES.hudsonAdministration);
    at("guard-one", stage >= STAGE_PISCARILIUS && stage <= STAGE_CELL_BLOOD, GUARD_ONE_NPC_ID, TILES.guardOne);
    at("guard-two", stage >= STAGE_PISCARILIUS && stage <= STAGE_CELL_BLOOD, GUARD_TWO_NPC_ID, TILES.guardTwo);
  }

  // --- dialogue -------------------------------------------------------------------------------

  /**
   * Plays a script: ["N", npcId, text], ["P", text], ["S", text] (a box), ["D", itemId, itemId, text] (two items), ["A", fn] (an action when
   * reached) and ["O", title, [[label, fn], ...]] (a menu).
   */
  function play(player, entries) {
    const chain = new DialogueChainBuilder();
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
    });
    chain.add(new EndDialogue(entries.length));
    player.getDialogueManager().startDialogues(chain);
  }

  /** A conversation as [speaker, text] pairs: "P" is the player, anything else the NPC. */
  function say(player, npcId, lines) {
    play(player, lines.map(([who, text]) => (who === "P" ? ["P", text] : ["N", npcId, text])));
  }

  /** A menu of questions ending in the transcript's "Actually, I'll be back later." / "That's all for now." exit. */
  function questionMenu(player, npcId, key, questions, farewell, exitLabel, first) {
    const options = questions.map(([label, lines, after]) => [label, () => {
      asked(player, `${key}:${label}`);
      play(player, [...lines.map(([who, text]) => (who === "P" ? ["P", text] : ["N", npcId, text])), ["A", () => {
        if (after) after(player);
        questionMenu(player, npcId, key, questions, farewell, exitLabel, first);
      }]]);
    }]);
    const any = questions.some(([label]) => askedOf(player)[`${key}:${label}`]);
    const exit = exitLabel ?? (any ? "That's all for now." : "Actually, I'll be back later.");
    options.push([exit, () => say(player, npcId, [
      ["P", exit],
      ...(farewell ? [["N", farewell]] : []),
    ])]);
    if (first) options.unshift(first);
    play(player, [["O", "Select an option", options]]);
  }

  // --- Stray clicks ----------------------------------------------------------------------------

  /** Players in a conversation that carries the story on from a scene. */
  const locked = new WeakSet();
  /** A play that a stray click cannot close; its last action must call `locked.delete`. */
  function lockedPlay(player, entries) {
    locked.add(player);
    play(player, entries);
  }

  /** World clicks and the close button do nothing while a scene, or one of its conversations, is running. */
  function holdInput(event) {
    const { player } = event;
    if (!player) return;
    // A lock with no box left up is stale: never leave a player unable to act.
    if (locked.has(player) && !Scenes.chatOpen(player)) locked.delete(player);
    if (Scenes.get(player) || locked.has(player) || beingCaught.has(player)) event.handled = true;
  }

  // --- Betty ----------------------------------------------------------------------------------

  function startQuest(player) {
    if (stageOf(player) !== 0) return;
    play(player, [
      ["P", "Of course."],
      ["N", BETTY_NPC_ID, "Thank you. Talk to Sergeant Hudson. He's in charge of the investigation. You'll need his permission to help."],
      ["A", () => {
        setStage(player, STAGE_STARTED);
        player.sendMessage(startMessage(player));
      }],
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
    } else if (stage >= STAGE_PERMITTED && stage < STAGE_REPORTED) {
      landsEndBetty(player, stage);
    } else if (stage >= STAGE_UNCLE && stage < STAGE_BASEMENT) {
      uncleOutside(player);
    } else if (stage >= STAGE_BASEMENT && stage <= STAGE_CLUES) {
      uncleBasement(player, stage);
    } else if (stage >= STAGE_CELL && stage < STAGE_ESCAPED) {
      if (stage === STAGE_CELL) setStage(player, STAGE_WAY_OUT);
      say(player, BETTY_NPC_ID, [["N", "Have you found a way out yet?"], ["P", "Not yet."], ["N", "Please hurry. We need to find out what's happened."]]);
    } else if (stage >= STAGE_ESCAPED && stage < STAGE_CELL_BLOOD && !JENSEN_CLUES.some((name) => flagLevel(player, name) > 0)) {
      // The Wiki's transcript has no Betty line once Jensen's body has been seen, so none is invented.
      say(player, BETTY_NPC_ID, [["N", "What are you doing back here? You need to get over to Captain Jensen's house and then investigate whatever has happened there! Hurry!"], ["P", "I'll go right away."]]);
    }
    // Always ours: unhandled, this Betty would answer with Port Sarim's shopkeeper's lines. The Wiki has
    // no line for her once Jensen's body has been seen, so she says nothing.
    return true;
  }

  function landsEndBetty(player, stage) {
    const everything = stage >= STAGE_REPORT;
    const found = LANDS_END_EVIDENCE.some((name) => hasFlag(player, name));
    const opening = everything
      ? [["N", BETTY_NPC_ID, "Have you found anything yet?"],
        ["P", "Nothing totally solid, but I've definitely uncovered some things that the authorities will want to know about."],
        ["N", BETTY_NPC_ID, "I guess you should let Sergeant Hudson know."]]
      : [["N", BETTY_NPC_ID, "Have you found anything yet?"],
        ["P", found ? "I've found a few things, but I think there's still more to uncover." : "Not yet."],
        ["N", BETTY_NPC_ID, "Please hurry."]];
    const bettyMenu = () => {
      const questions = [
        ["Did you see or hear anything before your father's death?", [
          ["P", "Did you see or hear anything before your father's death?"],
          ["N", "No, I wasn't here when it happened. I was doing some shopping up in Shayzien. Everything seemed normal when I left, but then I came back and I found him like... like that..."],
        ], () => setFlag(player, "bettyAlibi")],
        ["Do you know why someone would want your father dead?", [
          ["P", "Do you know why someone would want your father dead?"],
          ["N", "Maybe... but... it surely can't be possible..."],
          ["P", "What is it?"],
          ["N", "It was a long time ago, when I was just a child. My mother and sister were murdered, right here in Land's End, but they never found the killer..."],
          ["N", "My father used to be a judge you see. A lot of criminals would have considered him an enemy. Most likely one of them killed my family to get to him."],
          ["N", "But that was so long ago... Could they really have come back now?"],
          ["P", "Hopefully not, but we can't rule anything out at this point."],
        ], () => setFlag(player, "history")],
      ];
      const options = questions.map(([label, lines, after]) => [label, () => play(player, [
        ...lines.map(([who, text]) => (who === "P" ? ["P", text] : ["N", BETTY_NPC_ID, text])),
        ["A", () => { if (after) after(); bettyMenu(); }],
      ])]);
      options.push(["I'll get back to it.", () => say(player, BETTY_NPC_ID, [["P", "I'll get back to it."]])]);
      play(player, [["O", "Select an option", options]]);
    };
    play(player, [...opening, ["A", bettyMenu]]);
  }

  function uncleOutside(player) {
    setStage(player, STAGE_BREAK_IN);
    if (askedOf(player)["betty:outside"]) {
      say(player, BETTY_NPC_ID, [["N", "Have you found a way inside yet?"], ["P", "Not yet. I'll keep working on it."], ["N", "Thanks. This is very unusual..."]]);
      return;
    }
    asked(player, "betty:outside");
    say(player, BETTY_NPC_ID, [
      ["N", "You made it."],
      ["P", "Hey, Betty. Is your uncle not around?"],
      ["N", "I don't know... The doors are locked, which is very odd..."],
      ["P", "He doesn't normally lock them?"],
      ["N", "No. This is a very safe area. He never normally needs to."],
      ["P", "Curious... Let me see if I can find a way inside."],
    ]);
  }

  function uncleBasement(player, stage) {
    if (stage === STAGE_BASEMENT) setStage(player, STAGE_SEARCH_BASEMENT);
    const everything = stage >= STAGE_CLUES;
    if (everything) {
      play(player, [
        ["N", BETTY_NPC_ID, "Have you found anything yet?"],
        ["P", "Yes, I've found a few things that might be of note, but the main one is that I found some symbols, just like the ones back at your home."],
        ["N", BETTY_NPC_ID, "Symbols? What do they mean?"],
        ["P", "They seem to be part of some sort of cipher. There was also a letter back at your home that had the same symbols on it."],
        ["N", BETTY_NPC_ID, "A cipher...? I don't understand. Why would the killer be doing this?"],
        ["P", "I'm not sure, but it seems they want us to translate the letter. They're clearly intentionally leaving clues for how to do so."],
        ["N", BETTY_NPC_ID, "But... if they're leaving clues, yet you don't have enough to translate the letter yet, that can only mean..."],
        ["P", "They plan to strike again... if they haven't already. Betty, we need to get you to safety. We need to go to Sergeant Hudson."],
        ["N", BETTY_NPC_ID, "No... We can't trust him! This kingdom is rotten to its core. It's the very thing my father spent so long fighting. We can't trust anyone of authority here."],
        ["P", "Surely there must be someone?"],
        ["N", BETTY_NPC_ID, "My father... he was good friends with a Shayzien captain, before they both retired. Captain Jensen is her name. She was one of the good ones. She can help us. I trust her."],
        ["P", "Hmm... Alright, where can we find her?"],
        ["N", BETTY_NPC_ID, "She lives in Port Piscarilius now."],
        ["P", "In that case, let's head over there. It's not safe for you to travel alone, so we'll go together."],
        ["N", BETTY_NPC_ID, "Okay... Just let me know when you're ready to go."],
        ["O", "Select an option", [
          ["Let's get going.", () => depart(player)],
          ["I need to do something else first.", () => say(player, BETTY_NPC_ID, [["P", "I need to do something else first."], ["N", "Okay... Just, please don't take too long."]])],
        ]],
      ]);
      return;
    }
    const found = HOSIDIUS_CLUES.some((name) => hasFlag(player, name));
    const opening = [["N", BETTY_NPC_ID, "Have you found anything yet?"], ["P", found ? "I've found a few things, but I think there's still more to uncover." : "Not yet."], ["N", BETTY_NPC_ID, "Okay..."]];
    const menu = () => {
      const questions = [
        ["Do you know why someone would want your uncle dead?", [
          ["P", "Do you know why someone would want your uncle dead?"],
          ["N", "No. Uncle Bernard wasn't like my father, working some dangerous job. Before he retired, he was just a clerical assistant. He spent his days filing papers! He wasn't even a proper member of the army!"],
        ]],
        ["Was your uncle a big drinker?", [
          ["P", "Was your uncle a big drinker?"],
          ["N", "I suppose so. He was always a big fan of wine."],
          ["P", "Would he drink with others, or alone?"],
          ["N", "Mostly alone. He liked his privacy. He'd always be happy to get a bottle or two out if he did have visitors though. He'd always insist on me or my father having at least one drink with him if we visited."],
        ], () => setFlag(player, "drinkingHabits")],
      ];
      if (hasFlag(player, "certificate")) {
        questions.push(["Have you heard of the Keystone Lodge?", [
          ["P", "Have you heard of the Keystone Lodge?"],
          ["N", "Yes... It was some special group Uncle Bernard was part of. Father was a member as well. I don't really know what it was all about. Something to do with self- betterment for the good of all, I think."],
          ["N", "It all seemed a bit silly to me, but it kept them happy, at least... until the group closed down a few months ago."],
          ["P", "Do you know why it closed?"],
          ["N", "Lack of new members apparently."],
        ], () => setFlag(player, "confrontationInfo")]);
      }
      const options = questions.map(([label, lines, after]) => [label, () => play(player, [
        ...lines.map(([who, text]) => (who === "P" ? ["P", text] : ["N", BETTY_NPC_ID, text])),
        ["A", () => { if (after) after(); menu(); }],
      ])]);
      options.push(["I'll get back to it.", () => say(player, BETTY_NPC_ID, [["P", "I'll get back to it."]])]);
      play(player, [["O", "Select an option", options]]);
    };
    play(player, [...opening, ["A", menu]]);
  }

  /** "Let's get going.": the fade to Port Piscarilius, the arrest there and the cell. */
  function depart(player) {
    play(player, [["P", "Let's get going."], ["A", () => { if (!Scenes.get(player)) arrestScene(player); }]]);
  }

  /** A box with no continue, as footage shows the journey's line on the black screen. */
  function heldMessage(player, text) {
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
      new ActionDialogue(0, { execute: () => StatementDialogue.send(player, text, false) }, true)
    ));
  }

  function arrestScene(player) {
    let talking = false;
    const scene = Scenes.open(player, "arrest", ARREST_BOUNDS, {
      process: (mobile) => { if (mobile === player && talking && !Scenes.chatOpen(player)) Scenes.end(player, false); },
    });
    scene.returnTo = player.getLocation().clone();
    const line = (entries, then) => {
      talking = true;
      play(player, [...entries, ["A", () => { talking = false; Scenes.hold(player); then(); }]]);
    };
    const tile = ({ x, y }) => [x, y, 0];
    const facing = ({ x, y }) => [x, y];

    const arrive = () => {
      player.moveTo(new Location(TILES.arrestPlayer.x, TILES.arrestPlayer.y, 0));
      Scenes.actor(scene, BETTY_NPC_ID, tile(TILES.arrestBetty), [TILES.arrestBetty.x + 1, TILES.arrestBetty.y]);
      Scenes.actor(scene, HUDSON_NPC_ID, tile(TILES.arrestHudson), facing(TILES.arrestBetty));
      Scenes.actor(scene, GUARD_ONE_NPC_ID, tile(TILES.arrestCorporal), facing(TILES.arrestPlayer));
      // A tick on, once the teleport has landed.
      Scenes.later(scene, 1, () => {
        player.forcePositionToFace(new Location(TILES.arrestPlayer.x + 1, TILES.arrestPlayer.y, 0)); // east, as Betty does
        Scenes.fade(player, false);
        Scenes.later(scene, FADE_TICKS, arrested);
      });
    };
    const arrested = () => line([
      ["N", HUDSON_NPC_ID, "So here you are."],
      ["P", "Sergeant Hudson? What is this?"],
      ["N", HUDSON_NPC_ID, "What this is, is the two of you now being suspects in a murder investigation. You were spotted at a crime scene, and yet you chose not to report what happened there."],
      ["P", "Hang on! We can explain!"],
      ["N", HUDSON_NPC_ID, "I hope you can, and you will very much get your chance to do so. Corporal, find a cell for them in the local guardhouse. We'll question them once we're done here."],
    ], () => {
      Scenes.fade(player, true);
      Scenes.later(scene, FADE_TICKS, imprison);
    });
    const imprison = () => {
      scene.finished = true;
      Scenes.end(player, false);
      setStage(player, STAGE_CELL);
      player.getInventory().deleteNumber(CERTIFICATE, 1);
      player.moveTo(new Location(CELL.x, CELL.y, 0));
      Scenes.later(player, 1, () => player.forcePositionToFace(new Location(TILES.cellBetty.x, TILES.cellBetty.y, 0)));
      Scenes.fade(player, false);
      lockedPlay(player, [
        // Read in the cell, once the screen is back.
        ["S", "The corporal escorts you and Betty to a cell in the nearby guardhouse."],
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
        ["P", "I don't like this, Betty, but alright. I'll see if I can find a way out."],
        ["A", () => { locked.delete(player); setStage(player, STAGE_WAY_OUT); }],
      ]);
    };

    Scenes.controls(player, true, true);
    Scenes.hold(player);
    Scenes.fade(player, true);
    Scenes.later(scene, FADE_TICKS, () => {
      heldMessage(player, "You depart for Port Piscarilius with Betty.");
      Scenes.later(scene, DEPART_TICKS, () => { Scenes.hold(player); arrive(); });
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
        ["N", HUDSON_NPC_ID, "Hmm... Well if it makes Betty feel better, then fine. Feel free to have a look around the house. Just don't go messing up any evidence."],
        ["A", () => setStage(player, STAGE_PERMITTED)],
      ]);
    } else if (stage === STAGE_REPORT) {
      reportToHudson(player);
    } else if (stage >= STAGE_COMPLETE) {
      postQuestHudson(player);
    } else if (stage === STAGE_FINALE) {
      finaleHudson(player);
    } else if (stage >= STAGE_SHAYZIEN && stage <= STAGE_SHAYZIEN_DONE) {
      shayzienHudson(player, stage);
    } else if (stage >= STAGE_PERMITTED && stage < STAGE_REPORT) {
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
      ["S", "A cutscene begins. Sergeant Hudson and the player approach Betty."],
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
      ["S", "The cutscene ends."],
      ["P", "Would you like me to take you to Hosidius?"],
      ["N", BETTY_NPC_ID, "No. Thank you, but I'd like some time alone. A quiet walk is the sort of thing I need. But..."],
      ["P", "What is it?"],
      ["N", BETTY_NPC_ID, "I shouldn't ask any more of you... but I just don't trust the authorities to see this through. Could you meet me at my uncle's house? I want to talk through everything a bit more."],
      ["P", "Of course. It's not a problem."],
      ["N", BETTY_NPC_ID, "Thank you. My uncle lives south of the city itself, just north west of the Tithe Farm. I'll meet you there."],
      ["A", () => setStage(player, STAGE_UNCLE)],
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
      } else if (stage >= STAGE_SHAYZIEN && stage <= STAGE_SHAYZIEN_DONE) {
        say(player, npcId, npcId === BREIMAN_NPC_ID
          ? [["N", "Sorry, but I do need to keep an eye on you. Sergeant's orders."], ["P", "Fair enough."]]
          : [["N", "If it's any consolation, friend, I don't think you're guilty. Hopefully you understand that we can't be too careful though."], ["P", "I understand, and thank you."]]);
      } else if (stage >= STAGE_PERMITTED && stage <= STAGE_REPORT) {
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
    return stage >= STAGE_PERMITTED && stage <= STAGE_REPORT;
  }

  function talkHugor(event) {
    const { player, npcId } = event;
    if (npcId !== HUGOR_NPC_ID || !inInvestigation(player)) return false;
    play(player, [
      ["N", HUGOR_NPC_ID, "Got any *hic* wine?"],
      ["P", "No... But I did want to ask you some questions about the murder that happened up the road."],
      ["N", HUGOR_NPC_ID, "Ah, yeah... *hic* Go on then."],
      ["A", () => questionMenu(player, HUGOR_NPC_ID, "hugor", [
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
          ["P", "Hmm... Interesting..."],
        ], () => setFlag(player, "hugorAlibi")],
        ["Do you know why someone would want the victim dead?", [
          ["P", "Do you know why someone would want the victim dead?"],
          ["N", "No, I don't *hic* think so. I didn't know him too well though."],
        ]],
      ])],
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
        ["N", "..."],
        ["P", "Maybe I should take a look around..."],
      ], () => setFlag(player, "butcherQuestioned")],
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
      ["A", () => questionMenu(player, LAN_NPC_ID, "lan", questions)],
    ]);
    return true;
  }

  // --- Hosidius witnesses ---------------------------------------------------------------------

  function hosidiusWitness(npcId, key, questions, farewell) {
    return (event) => {
      const { player } = event;
      if (event.npcId !== npcId || stageOf(player) < STAGE_BASEMENT || stageOf(player) > STAGE_CLUES) return false;
      play(player, [
        ["P", "Hello there. I was wondering if I could ask you some questions?"],
        ["N", npcId, npcId === MONK_NPC_ID ? "Go ahead, my child." : "Questions? Yes, I suppose so."],
        ["A", () => questionMenu(player, npcId, key, questions, farewell)],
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
      ["P", "I see..."],
    ], (player) => setFlag(player, "strangerInfo")],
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
    ], (player) => setFlag(player, "uncleJob")],
    ["Have you seen anything odd around here lately?", [
      ["P", "Have you seen anything odd around here lately?"],
      ["N", "Odd? Like what?"],
      ["P", "Maybe someone new passing through and acting suspicious, or something like that."],
      ["N", "Someone new? We don't get many new people coming through here. We're nice and out of the way. Typically it's just people heading past to go to the Tithe Farm."],
    ]],
  ]);

  // --- Land's End and Hosidius objects ---------------------------------------------------------

  const inHouse = (player) => {
    const here = player.getLocation();
    return here.getX() >= HOUSE.minX && here.getX() <= HOUSE.maxX && here.getY() >= HOUSE.minY && here.getY() <= HOUSE.maxY;
  };
  const give = (player, itemId) => player.getInventory().forceAdd(player, new api.core.Item(itemId, 1));
  const holds = (player, itemId) => player.getInventory().getAmount(itemId) > 0;
  const nothing = (player, text) => player.sendMessage(text);

  /** A four-way body inspection menu; `parts` maps a label to [text, itemId?, action?], then returns to the menu. */
  function inspectBody(player, parts) {
    const options = parts.map(([label, text, icon, action]) => [label, () => play(player, [
      icon ? ["I", icon, text] : ["S", text],
      ["A", () => { if (action) action(); else inspectBody(player, parts); }],
    ])]);
    options.push(["Nothing.", null]);
    play(player, [["O", "What would you like to do?", options]]);
  }

  function inspectJack(player) {
    const parts = [
      ["Inspect the head.", "You inspect the victim's head. His eyes are wide open and are looking towards the wall by the door."],
      ["Inspect the arms.", "You inspect the victim's arms. They are coated in blood and both hands have been removed.", null, () => { setFlag(player, "hands"); inspectBody(player, parts); }],
      ["Inspect the torso.", "You inspect the victim's torso. There's a single stab wound to the heart that is almost certainly the cause of death. You also spot a letter, hidden under the victim.", JACKS_LETTER, () => takeLetter(player, parts)],
      ["Inspect the legs.", "You inspect the victim's legs. You don't find anything of note."],
    ];
    inspectBody(player, parts);
  }

  function takeLetter(player, parts) {
    if (flagLevel(player, "letter") >= 2) return inspectBody(player, parts);
    play(player, [["O", "Take the letter?", [
      ["Yes.", () => {
        give(player, JACKS_LETTER);
        setFlag(player, "letter", 2);
        play(player, [["I", JACKS_LETTER, "You take the letter from under the body."], ["A", () => inspectBody(player, parts)]]);
      }],
      ["No.", null],
    ]]]);
  }

  function inspectBernard(player) {
    const parts = [
      ["Inspect the head.", "You can't inspect the victim's head as it has been completely removed."],
      ["Inspect the arms.", "You inspect the victim's arms. Next to one of the hands is a half-drunk bottle of wine. Curiously, the fluid inside appears to have separated in a way that you wouldn't expect from wine."],
      ["Inspect the torso.", "You inspect the victim's torso. There's a single stab wound to the heart that is almost certainly the cause of death."],
      ["Inspect the legs.", "You inspect the victim's legs. The shoes are covered in dirt."],
    ];
    inspectBody(player, parts);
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
      mapOf(player).get("betty-inside")?.setPositionToFace(player.getLocation().clone());
      inspectBernard(player);
      return true;
    }
    if (BODY_JENSEN.has(objectId) && option === "inspect" && stageOf(player) >= STAGE_ESCAPED && stageOf(player) <= STAGE_CELL_BLOOD) {
      inspectJensen(player);
      return true;
    }
    if (BODY_EDWARDS.has(objectId) && option === "inspect" && stageOf(player) >= STAGE_SHAYZIEN && stageOf(player) <= STAGE_SHAYZIEN_DONE) {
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
    setFlag(player, "wall");
    return true;
  }

  function shelvesSearch(event) {
    const { player, objectId } = event;
    if (objectId === SHELVES_SHAYZIEN) return shayzienShelves(event);
    if (objectId === SHELVES_HOSIDIUS) return basementShelves(event);
    if (objectId !== SHELVES_LANDS_END || stageOf(player) < STAGE_PERMITTED) return false;
    if (flagLevel(player, "news") < 2) {
      give(player, NEWSPAPER);
      setFlag(player, "news", 2);
    }
    return true;
  }

  function basementShelves({ player }) {
    if (stageOf(player) < STAGE_BASEMENT) return false;
    play(player, [["D", ...SHELF_BOTTLES, "You search the shelves and find a very large quantity of wine. There looks to be spaces that two bottles were recently taken from."]]);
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
    // Shown, not kept: footage has no knife in the inventory.
    setFlag(player, "knife");
    play(player, [["I", BLOODY_KNIFE, "You search the bed and find a bloody knife under it."]]);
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

  /**
   * The door scene: Betty comes in, goes down the ladder, and the player follows into the basement.
   * Staging is matched to quest footage (no capture exists); the lines are the Wiki's.
   */
  function doorScene(player, doorId, door) {
    const { outside, inside, back, camera } = DOOR_ENTRY[doorId];
    const doorAt = door.getLocation();
    const doorFace = door.getFace?.() ?? 0;
    let betty = null;
    // Closing a line would strand a player who cannot move: give the controls back instead.
    let talking = false;
    const scene = Scenes.open(player, "uncle's door", SCENE_BOUNDS, {
      process: (mobile) => { if (mobile === player && talking && !Scenes.chatOpen(player)) Scenes.end(player, false); },
    });
    const line = (entries, then) => {
      talking = true;
      play(player, [...entries, ["A", () => { talking = false; Scenes.hold(player); then(); }]]);
    };
    // Routed round walls and furniture, as any walk is.
    const walk = (mobile, [x, y]) => api.core.PathFinder.calculateWalkRoute(mobile, x, y);
    const arrived = (mobile, [x, y], then, ticks = 0) => Scenes.later(scene, 1, () => {
      const at = mobile.getLocation();
      if ((at.getX() === x && at.getY() === y) || ticks >= 12) then();
      else arrived(mobile, [x, y], then, ticks + 1);
    });
    // A held player takes no walk, so let go for the few tiles of each one.
    const walkPlayer = (tile, then) => {
      player.getMovementQueue().setBlockMovement(false);
      walk(player, tile);
      arrived(player, tile, () => {
        player.getMovementQueue().reset().setBlockMovement(true);
        then();
      });
    };
    const climbDown = (mobile, then) => Scenes.later(scene, 1, () => {
      // A tick after arriving, so the last step is drawn: a held angle fights the walk's own facing.
      // Turn first, then bend: the last step of the walk would otherwise keep the old facing.
      // East, to the ladder. An NPC standing still goes back to its spawn facing (south) unless the angle is held.
      if (mobile.setFaceAngle) mobile.setFaceAngle(EAST_ANGLE);
      else mobile.forcePositionToFace(new Location(HOUSE_LADDER_FOOT[0] + 1, HOUSE_LADDER_FOOT[1], 0));
      Scenes.later(scene, 1, () => {
        mobile.performAnimation(new api.core.Animation(CLIMB_DOWN_ANIMATION));
        Scenes.later(scene, 2, then);
      });
    });

    const enter = () => {
      api.emitCustomEvent("door:open", { player, object: new api.core.GameObject(doorId, doorAt, door.getType?.() ?? 0, doorFace, scene.area), handled: false });
      // It swings onto the inside tile, a quarter turn on.
      scene.swungDoor = [
        new api.core.GameObject(doorId, new Location(inside[0], inside[1], 0), 0, (doorFace + 1) & 3, null),
        new api.core.GameObject(doorId, doorAt, 0, doorFace, null),
      ];
      // The player backs off as Betty comes in; nobody speaks until both have arrived.
      Scenes.later(scene, 1, () => walk(betty, inside));
      walkPlayer(back, () => {
        Scenes.face(player, inside);
        line([
          ["P", "That's the door open. No sign of your uncle though..."],
          ["N", BETTY_NPC_ID, "Maybe he's downstairs... Wait here. I'll go have a look."],
        ], bettyDescends);
      });
    };
    const bettyDescends = () => {
      Scenes.face(player, HOUSE_LADDER_FOOT);
      walk(betty, HOUSE_LADDER_FOOT);
      arrived(betty, HOUSE_LADDER_FOOT, () => climbDown(betty, () => {
        Scenes.removeActor(scene, betty);
        line([["N", BETTY_NPC_ID, "No!"], ["P", "Betty?!"]], playerDescends);
      }));
    };
    const playerDescends = () => {
      // Running after her.
      const wasRunning = player.isRunningReturn();
      player.setRunning(true);
      walkPlayer(HOUSE_LADDER_FOOT, () => {
        player.setRunning(wasRunning);
        climbDown(player, () => {
          Scenes.fade(player, true);
          Scenes.later(scene, FADE_TICKS, arrive);
        });
      });
    };
    const arrive = () => {
      scene.finished = true;
      Scenes.end(player, false);
      player.moveTo(new Location(BASEMENT_ARRIVAL.x, BASEMENT_ARRIVAL.y, 0));
      setStage(player, STAGE_BASEMENT);
      const { x, y } = TILES.bettyUncleInside;
      // A tick on, once the teleport has landed.
      Scenes.later(player, 1, () => player.forcePositionToFace(new Location(x, y, 0)));
      Scenes.fade(player, false);
      lockedPlay(player, [
        ["N", BETTY_NPC_ID, "He's... He's..."],
        ["N", BETTY_NPC_ID, "This can't be happening... This can't be happening!"],
        ["P", "We'd better get to Shayzien right away. We need to tell Sergeant Hudson about this."],
        ["N", BETTY_NPC_ID, "What? No!"],
        ["P", "Betty..."],
        ["N", BETTY_NPC_ID, "Don't you see? We can't trust him! We can't trust anyone! No. We need to work out what happened on our own."],
        ["P", "We can't keep the authorities out of this, Betty. But... maybe I could take a look around first. I could at least make sure we know what happened before we speak to them."],
        ["N", BETTY_NPC_ID, "Yes... Do it."],
        ["A", () => { locked.delete(player); setStage(player, STAGE_SEARCH_BASEMENT); }],
      ]);
    };

    Scenes.controls(player, true, true);
    // The chatbox stays empty, with nothing to type into, whenever nobody is speaking.
    Scenes.hold(player);
    Scenes.fade(player, true);
    Scenes.later(scene, FADE_TICKS, () => {
      remove(player, "betty-outside");
      Scenes.hideTabs(player);
      // The view is shallower than the 22.5 degrees a locked scripted camera can tilt to.
      player.getPacketSender().sendCameraUnlock(true);
      player.getPacketSender().sendClientScript(CAMERA_DO_ZOOM, SCENE_ZOOM, SCENE_ZOOM);
      scene.zoomed = true;
      Scenes.camera(player, ...camera);
      player.getPacketSender().sendObjectRemoval(sceneBookcase());
      scene.bookcaseHidden = true;
      betty = Scenes.actor(scene, BETTY_NPC_ID, [...outside, 0], inside);
      Scenes.fade(player, false);
      enter();
    });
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
          player.performAnimation(new api.core.Animation(CLIMB_ANIMATION));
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
    if (objectId !== HOUSE_LADDER || stage < STAGE_BASEMENT || stage > STAGE_CLUES) return false;
    api.emitCustomEvent("ladders:climbDown", { player, destination: new Location(BASEMENT_ARRIVAL.x, BASEMENT_ARRIVAL.y, 0) });
    return true;
  }

  /** The basement ladder has no counterpart in the map, so the generic climb needs the destination. */
  function basementLadder({ player, objectId }) {
    const stage = stageOf(player);
    if (objectId !== BASEMENT_LADDER || stage < STAGE_BASEMENT || stage > STAGE_CLUES) return false;
    const { x, y } = BASEMENT_EXIT;
    // Stepped off facing west, away from the ladder; a tick on, once the climb has landed.
    const onArrival = () => Scenes.later(player, 1, () => player.forcePositionToFace(new Location(x - 1, y, 0)));
    api.emitCustomEvent("ladders:climbUp", { player, destination: new Location(x, y, 0), onArrival });
    return true;
  }

  function compostSearch({ player, objectId }) {
    if (objectId !== COMPOST_BIN || stageOf(player) < STAGE_BASEMENT) return false;
    if (flagLevel(player, "hosidiusHead") >= 1) {
      nothing(player, "You search the compost bin, but all you find is compost.");
      return true;
    }
    give(player, HUMAN_HEAD);
    setFlag(player, "hosidiusHead");
    play(player, [["I", HUMAN_HEAD, "You search the compost bin and find a decapitated head hidden in it."]]);
    return true;
  }

  function bookcaseSearch({ player, objectId }) {
    if (objectId !== BOOKCASE || stageOf(player) < STAGE_BASEMENT) return false;
    if (flagLevel(player, "certificate") >= 2) {
      nothing(player, "You search the bookcase, but find nothing of note.");
      return true;
    }
    give(player, CERTIFICATE);
    setFlag(player, "certificate", 2);
    play(player, [["I", CERTIFICATE, "You search the bookcase and find a certificate."]]);
    return true;
  }

  function readLetter({ player, itemId }) {
    if (itemId === JACKS_LETTER) player.getPacketSender().sendInterface(LETTER_LANDS_END_INTERFACE);
    else if (itemId === BERNARDS_LETTER) player.getPacketSender().sendInterface(LETTER_HOSIDIUS_INTERFACE);
    else return false;
    return true;
  }

  function readNewspaper({ player, itemId }) {
    if (itemId !== NEWSPAPER) return false;
    player.getPacketSender().sendInterface(NEWS_INTERFACE);
    return true;
  }

  function readCertificate({ player, itemId }) {
    if (itemId !== CERTIFICATE) return false;
    player.getPacketSender().sendInterface(CERTIFICATE_INTERFACE);
    return true;
  }

  function inspectKnife({ player, itemId }) {
    if (itemId !== BLOODY_KNIFE) return false;
    play(player, [["I", BLOODY_KNIFE, "It's a sharp knife that's covered in blood."]]);
    return true;
  }

  // The head goes and the letter takes its place (footage).
  function inspectHead({ player, itemId }) {
    if (itemId !== HUMAN_HEAD) return false;
    player.getInventory().deleteNumber(HUMAN_HEAD, 1);
    if (flagLevel(player, "hosidiusHead") < 2) {
      give(player, BERNARDS_LETTER);
      setFlag(player, "hosidiusHead", 2);
    }
    play(player, [["D", HUMAN_HEAD, BERNARDS_LETTER, "You take a closer look at the head and notice the tongue is missing. In its place is a letter. You take it."]]);
    return true;
  }

  // --- Port Piscarilius -----------------------------------------------------------------------

  const inArea = (location, box) => location.getX() >= box.minX && location.getX() <= box.maxX && location.getY() >= box.minY && location.getY() <= box.maxY;
  const inCellStages = (player) => stageOf(player) >= STAGE_CELL && stageOf(player) < STAGE_CELL_BLOOD;

  /** The body is inspected from in front of Betty, who turns to the player. */
  function routeBasementBody(event) {
    if (!BODY_BASEMENT.has(event.objectId)) return;
    const stage = stageOf(event.player);
    if (stage < STAGE_BASEMENT || stage > STAGE_CLUES) return;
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
      atWall(player, PICK_UP_ANIMATION, () => {
        setFlag(player, "plankRemoved");
        if (stageOf(player) < STAGE_ESCAPED) setStage(player, STAGE_ESCAPED);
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
  function atWall(player, animation, then) {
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
          player.performAnimation(new api.core.Animation(animation));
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
    atWall(player, CLIMB_ANIMATION, () => {
      player.moveTo(new Location(CELL_WALL_TILE.x, inside ? CELL_WALL_TILE.y + 1 : CELL_WALL_TILE.y - 1, 0));
      nothing(player, "You climb through the gap at the top of the wall.");
      if (!inside && stageOf(player) === STAGE_JENSEN_DONE) setStage(player, STAGE_CELL_BLOOD);
    });
  }

  function inspectJensen(player) {
    const parts = [
      ["Inspect the head.", "You inspect the victim's head. Beneath the helmet, there is a bruise on her forehead and her nose appears to be broken. However, this doesn't appear to have been the cause of death.", null, () => { setFlag(player, "piscHead"); inspectBody(player, parts); }],
      ["Inspect the arms.", "You inspect the victim's arms. You don't find anything of note."],
      ["Inspect the torso.", "You inspect the victim's torso. In spite of the armour she is wearing, there's a single stab wound to the heart that is almost certainly the cause of death. It looks like this was only possible due to the armour not actually being quite on properly.", null, () => { setFlag(player, "piscTorso"); inspectBody(player, parts); }],
      ["Inspect the legs.", "You inspect the victim's legs. They are coated in blood and both feet have been removed.", null, () => { setFlag(player, "piscFeet"); inspectBody(player, parts); }],
    ];
    inspectBody(player, parts);
  }

  function drawersInspect({ player, objectId }) {
    const stage = stageOf(player);
    if (objectId !== DRAWERS_JENSEN || stage < STAGE_PISCARILIUS || stage > 40) return false;
    const menu = () => play(player, [["S", "There is a large amount of blood on top of the drawers."], ["O", "Select an option", [
      ["Inspect the blood.", () => {
        player.getPacketSender().sendInterface(DRAWERS_INTERFACE);
        setFlag(player, "drawersBlood");
      }],
      ["Search the drawers.", () => {
        setFlag(player, "piscDagger");
        play(player, [["S", "You go to search the drawers and notice one is open. There is a dagger inside."], ["A", menu]]);
      }],
      ["Do nothing.", null],
    ]]]);
    menu();
    return true;
  }

  function wardrobeSearch({ player, objectId }) {
    if (objectId !== WARDROBE_JENSEN || stageOf(player) < STAGE_ESCAPED) return false;
    setFlag(player, "piscWardrobe");
    play(player, [["S", "The wardrobe is mostly empty. From the mess inside, it looks like some things were taken from it in a hurry. One of the things still in it is an old pair of Shayzien boots."]]);
    return true;
  }

  function jensenBed({ player, objectId }) {
    if (objectId !== BED_JENSEN || stageOf(player) < STAGE_ESCAPED) return false;
    setFlag(player, "piscBed");
    play(player, [["S", "The bed looks noticeably fancier than any of the other furniture. You notice a carving at the bottom of it: 'We shape the stone. The stone shapes us.'"]]);
    return true;
  }

  function cellBlood({ player, objectId }) {
    if (!BLOOD_CELL.has(objectId) || stageOf(player) < STAGE_CELL_BLOOD || stageOf(player) > STAGE_DECODE) return false;
    player.getPacketSender().sendInterface(BLOOD_CELL_INTERFACE);
    setFlag(player, "cellBlood");
    if (stageOf(player) === STAGE_CELL_BLOOD) setStage(player, STAGE_DECODE);
    return true;
  }

  /**
   * The guards in Jensen's house: walking past the front of one, or onto their tile in the doorway, sends the player back
   * to the cell. Nobody is seen beside or behind them, as the Wiki has the player sneak "around the back": both
   * recorded players (rsprox 923220, 923503) clicked the doorway at 1757,3775, one tile off guard two's back, on the way in. How far
   * a guard sees ahead is a guess; no recording has anyone caught, and the Wiki doesn't say.
   */
  const GUARD_VIEWS = [["guard-one", TILES.guardOne, [-1, 0]], ["guard-two", TILES.guardTwo, [0, -1]]];
  const beingCaught = new WeakSet();
  function jensenGuards({ player }) {
    const here = player.getLocation();
    if (here.getZ() !== 0 || !inArea(here, JENSEN_HOUSE) || beingCaught.has(player)) return;
    const stage = stageOf(player);
    if (stage < STAGE_ESCAPED || stage >= STAGE_CELL_BLOOD) return;
    const guard = GUARD_VIEWS.find(([, spot, facing]) => {
      const dx = here.getX() - spot.x, dy = here.getY() - spot.y;
      return Math.abs(dx) <= 1 && Math.abs(dy) <= 1 && (dx * facing[0] + dy * facing[1] > 0 || (dx === 0 && dy === 0));
    })?.[0];
    if (!guard) return;
    beingCaught.add(player);
    // As footage shows it: the shout and the box together, then the fade into the cell.
    mapOf(player).get(guard)?.forceChat?.("Hey! You're meant to be in a cell!");
    Scenes.controls(player, true);
    heldMessage(player, "You're spotted and are sent back to the cell in the nearby guardhouse.");
    // Own keys: the player's clicks must not cancel these.
    Scenes.later({}, CAUGHT_TICKS, () => {
      if (player.isRegistered?.() === false) return;
      Scenes.fade(player, true);
      Scenes.later({}, FADE_TICKS, () => {
        if (player.isRegistered?.() === false) return;
        beingCaught.delete(player);
        player.moveTo(new Location(CELL.x, CELL.y, 0));
        player.getPacketSender().sendInterfaceRemoval();
        Scenes.controls(player, false);
        // Being walked back is a return to the cell too, as footage shows it: Betty gone, blood on the wall.
        if (stage === STAGE_JENSEN_DONE) setStage(player, STAGE_CELL_BLOOD);
        Scenes.fade(player, false);
      });
    });
  }

  class JensenHouseArea extends Area {
    constructor() { super([new Boundary(JENSEN_HOUSE.minX, JENSEN_HOUSE.maxX, JENSEN_HOUSE.minY, JENSEN_HOUSE.maxY, 0)]); }
    process(actor) { if (actor.isPlayer?.()) jensenGuards({ player: actor.getAsPlayer() }); }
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

  /** Hudson at Edwards' house: the question menu, then the "all clues" conversation once everything is found. */
  /** Hudson's questions; with every clue found, footage swaps the victim question for reporting what was found. */
  function shayzienHudson(player, stage) {
    const found = stage >= STAGE_SHAYZIEN_DONE;
    const say = (lines) => play(player, lines.map(([who, text]) => (who === "P" ? ["P", text] : ["N", HUDSON_NPC_ID, text])));
    if (found && askedOf(player)["hudson:reported"]) {
      return say([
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
    const report = ["I reckon I've learnt everything I can.", () => {
      asked(player, "hudson:reported");
      say([
        ["P", "I reckon I've learnt everything I can."],
        ["P", "I've found a few potential things of note, but nothing obvious that could lead us to the killer."],
        ["N", "Well, you'd best start piecing it all together. We need to work out where the killer is. If we can't, then I needn't remind you that you're still the prime suspect."],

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
        ["P", "Hmm..."],
      ]);
    }];
    const questions = [
        ["What can you tell me about the victim?", [
          ["P", "What can you tell me about the victim?"],
          ["N", "Commissioner Edwards. He led the Shayzien Constabulary for years, until he stepped down a couple of years ago. This is where he retired to."],
          ["P", "With a role like that, I'm guessing there are no shortages of possible suspects?"],
          ["N", "No. Every criminal in this kingdom would likely consider Edwards their enemy."],
        ], (who) => setFlag(who, "shayzienVictimInfo")],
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
    if (found) questions.shift();
    play(player, [
      ["N", HUDSON_NPC_ID, "What a mess... Let's hope we can find something here that can lead us to the killer. I needn't remind you that if we can't, then you're still the prime suspect."],
      ["A", () => questionMenu(player, HUDSON_NPC_ID, "hudson-shayzien", questions, null, found ? "I'll get back to it." : "Best I get to it then.", found ? report : null)],
    ]);
  }

  function talkKyle(event) {
    const { player, npcId } = event;
    if (npcId !== KYLE_NPC_ID || stageOf(player) < STAGE_SHAYZIEN || stageOf(player) > STAGE_SHAYZIEN_DONE) return false;
    play(player, [
      ["P", "Hello there. Could I ask you some questions about the recent murder?"],
      ["N", KYLE_NPC_ID, "Okay."],
      ["A", () => questionMenu(player, KYLE_NPC_ID, "kyle", [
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
          ["N", "Slender build."],
        ], (who) => setFlag(who, "shayzienWitness")],
        ["Do you know why someone would want the victim dead?", [
          ["P", "Do you know why someone would want the victim dead?"],
          ["N", "Yup."],
          ["P", "You do?"],
          ["N", "He was important once. Put criminals away... or killed them."],
          ["P", "Anything more specific?"],
          ["N", "No."],
        ]],
      ])],
    ]);
    return true;
  }

  function inspectEdwards(player) {
    const parts = [
      ["Inspect the head.", "You inspect the victim's head. Both of his eyes have been removed.", null, () => { setFlag(player, "shayzienEyes"); inspectBody(player, parts); }],
      ["Inspect the arms.", "You inspect the victim's arms. One of the hands has a fresh cut on it, suggesting the victim tried to fight back.", null, () => { setFlag(player, "shayzienHands"); inspectBody(player, parts); }],
      ["Inspect the torso.", "You inspect the victim's torso. There's a single stab wound to the heart that is almost certainly the cause of death."],
      ["Inspect the legs.", "You inspect the victim's legs. You don't find anything of note."],
    ];
    inspectBody(player, parts);
  }

  function shayzienBlood({ player, objectId }) {
    if (!BLOOD_SHAYZIEN.has(objectId) || stageOf(player) < STAGE_SHAYZIEN || stageOf(player) > STAGE_SHAYZIEN_DONE) return false;
    player.getPacketSender().sendInterface(BLOOD_SHAYZIEN_INTERFACE);
    setFlag(player, "shayzienWall");
    return true;
  }

  function shayzienShelves({ player, objectId }) {
    if (objectId !== SHELVES_SHAYZIEN || stageOf(player) < STAGE_SHAYZIEN || stageOf(player) > STAGE_SHAYZIEN_DONE) return false;
    setFlag(player, "shayzienShelves");
    play(player, [["S", "You search the shelves and find various bottles of wine. You notice one of the bottles has an inscription on it: 'We shape the stone. The stone shapes us.'"]]);
    return true;
  }

  /**
   * The war tent: once the wall is read, stepping on the tiles by the camp fades into the scene. Staging is picked in
   * game against quest footage; the lines are the Wiki's. It ends at Edwards' house.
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
    let talking = false;
    let hudson = null;
    let breiman = null;
    const scene = Scenes.open(player, "war tent", WAR_TENT_BOUNDS, {
      process: (mobile) => { if (mobile === player && talking && !Scenes.chatOpen(player)) Scenes.end(player, false); },
    });
    scene.returnTo = player.getLocation().clone();
    // Walked, not run, as footage shows it.
    scene.wasRunning = player.isRunningReturn();
    player.setRunning(false);
    const line = (entries, then) => {
      talking = true;
      play(player, [...entries, ["A", () => { talking = false; Scenes.hold(player); then(); }]]);
    };
    const walk = (mobile, { x, y }) => api.core.PathFinder.calculateWalkRoute(mobile, x, y);
    const arrived = (mobile, spot, then, ticks = 0) => Scenes.later(scene, 1, () => {
      const at = mobile.getLocation();
      if ((at.getX() === spot.x && at.getY() === spot.y) || ticks >= 12) then();
      else arrived(mobile, spot, then, ticks + 1);
    });
    // A held player takes no walk, so let go for each one.
    const walkPlayer = (spot) => {
      player.getMovementQueue().setBlockMovement(false);
      walk(player, spot);
    };
    const holdPlayer = () => player.getMovementQueue().reset().setBlockMovement(true);

    const enter = () => {
      walkPlayer(TILES.tentPlayerStop);
      walk(hudson, TILES.tentHudsonStop);
      arrived(hudson, TILES.tentHudsonStop, () => arrived(player, TILES.tentPlayerStop, () => {
        holdPlayer();
        hudson.setFaceAngle?.(SOUTH_ANGLE);
        player.forcePositionToFace(new Location(TILES.tentHudsonStop.x, TILES.tentHudsonStop.y, 0));
        line([
        ["N", HUDSON_NPC_ID, "Going somewhere?"],
        ["P", "Sergeant Hudson! We need to act fast! I think the killer is targeting a Shayzien leader!"],
        ["N", HUDSON_NPC_ID, "You flee one crime scene, arrive at another, then escape imprisonment, but now you expect me to listen to you? Why?"],
        ["P", "I take it you saw the message left in that cell? Betty is missing!"],
        ["N", HUDSON_NPC_ID, "Yes, and right now you're the prime suspect."],
        ["P", "We don't have time for this!"],
        ["S", "Corporal Breiman runs towards Sergeant Hudson."],
        ], breimanRuns);
      }));
    };
    const breimanRuns = () => {
      // The soldier has no run of his own, so he borrows the human one for the dash.
      breiman.setMovementSteps?.(2);
      breiman.setBaseAnimations?.({ walk: HUMAN_RUN_ANIMATION });
      walk(breiman, TILES.tentBreimanStop);
      arrived(breiman, TILES.tentBreimanStop, () => {
        breiman.setMovementSteps?.(1);
        breiman.setBaseAnimations?.(null);
        breiman.setFaceAngle?.(SOUTH_WEST_ANGLE);
        hudson.setFaceAngle?.(NORTH_EAST_ANGLE);
        line([
        ["N", BREIMAN_NPC_ID, "Sergeant Hudson! Sergeant Hudson!"],
        ["N", HUDSON_NPC_ID, "What is it, Corporal?"],
        ["N", BREIMAN_NPC_ID, "It's not good, Sergeant. The killer has struck again!"],
        ["N", HUDSON_NPC_ID, "Right, take this one to a cell. Make sure it's a bit more secure this time..."],
        ["N", BREIMAN_NPC_ID, "I don't think it was them, Sergeant. A hooded figure was spotted leaving the crime scene, literally just now!"],
        ["N", HUDSON_NPC_ID, "An accomplice then... Sent here to cause a distraction for the killer so they could strike again."],
        ["P", "Sergeant, I know you don't trust me, but you have to believe me! I had nothing to do with any of this. I'm just trying to save Betty!"],
        ["N", HUDSON_NPC_ID, "Then how did you know where the killer would be next?"],
        ["P", "From the letter they left in Land's End. I managed to translate it. They wanted us to know. They've been toying with us the whole time!"],
        ["N", HUDSON_NPC_ID, "You translated the letter? Curious..."],
        ["P", "Please... let me help, Sergeant. We still have a chance to save Betty."],
        ["N", HUDSON_NPC_ID, "Hmm... Very well, but the Corporal here will be keeping a very close eye on you."],
        ["N", HUDSON_NPC_ID, "Who is the victim, Corporal?"],
        ["N", BREIMAN_NPC_ID, "It's... It's the former Commissioner."],
        ["N", HUDSON_NPC_ID, "I see..."],
        ["N", HUDSON_NPC_ID, "Come on then, let's get over there."],
        ], leave);
      });
    };
    // Both soldiers go back and the player follows Hudson, fading out on the way.
    const leave = () => {
      hudson.setFaceAngle?.(null);
      breiman.setFaceAngle?.(null);
      walk(hudson, TILES.tentHudson);
      walk(breiman, TILES.tentBreiman);
      walkPlayer(TILES.tentHudson);
      Scenes.later(scene, WALK_OFF_TICKS, () => {
        Scenes.fade(player, true);
        Scenes.later(scene, FADE_TICKS, finish);
      });
    };
    // Outside Edwards' house: the screen comes back as the player walks up.
    const finish = () => {
      holdPlayer();
      player.getPacketSender().sendCameraUnlock(false);
      scene.filmed = false;
      player.moveTo(new Location(TILES.shayzienArrival.x, TILES.shayzienArrival.y, 0));
      // Past the point of return: a logout from here on stays at the house.
      scene.finished = true;
      setStage(player, STAGE_SHAYZIEN);
      Scenes.later(scene, 1, () => {
        Scenes.fade(player, false);
        walkPlayer(TILES.shayzienStop);
        arrived(player, TILES.shayzienStop, () => {
          Scenes.end(player, false);
          Scenes.controls(player, false);
          player.getPacketSender().sendInterfaceRemoval();
        });
      });
    };

    Scenes.controls(player, true, true);
    Scenes.hold(player);
    Scenes.fade(player, true);
    Scenes.later(scene, FADE_TICKS, () => {
      Scenes.hideTabs(player);
      player.moveTo(new Location(TILES.tentPlayer.x, TILES.tentPlayer.y, 0));
      hudson = Scenes.actor(scene, HUDSON_NPC_ID, [TILES.tentHudson.x, TILES.tentHudson.y, 0], [TILES.tentHudsonStop.x, TILES.tentHudsonStop.y]);
      breiman = Scenes.actor(scene, BREIMAN_NPC_ID, [TILES.tentBreiman.x, TILES.tentBreiman.y, 0], [TILES.tentBreimanStop.x, TILES.tentBreimanStop.y]);
      // A tick on, once the teleport has landed.
      Scenes.later(scene, 1, () => {
        Scenes.camera(player, ...WAR_TENT_CAMERA);
        scene.filmed = true;
        Scenes.fade(player, false);
        enter();
      });
    });
  }

  // --- The island, the finale and the reward ---------------------------------------------------

  /** The plant on the island hides the trapdoor to the hideout. */
  function plantInspect({ player, objectId }) {
    if (objectId !== PLANT || stageOf(player) < STAGE_SHAYZIEN_DONE) return false;
    play(player, [["O", "It looks like there's a trapdoor under the plant.", [
      ["Go down it.", () => {
        player.getPacketSender().sendInterfaceRemoval();
        atWall(player, CLIMB_DOWN_ANIMATION, () => {
          // The letters stay behind on the way in (footage).
          for (const letter of [JACKS_LETTER, BERNARDS_LETTER]) player.getInventory().deleteNumber(letter, 1);
          player.moveTo(new Location(HIDEOUT_ARRIVAL.x, HIDEOUT_ARRIVAL.y, 0));
        });
      }],
      ["Leave it.", null],
    ]]]);
    return true;
  }

  /** The hideout ladder has no counterpart in the map (the trapdoor is a plant), so the plugin supplies the exit. */
  function hideoutLadder({ player, objectId }) {
    if (objectId !== HIDEOUT_LADDER || stageOf(player) < STAGE_SHAYZIEN_DONE) return false;
    api.emitCustomEvent("ladders:climbUp", { player, destination: new Location(ISLAND_EXIT.x, ISLAND_EXIT.y, 0) });
    return true;
  }

  function hideoutBlood({ player, objectId }) {
    const stage = stageOf(player);
    if (!BLOOD_HIDEOUT.has(objectId) || stage < STAGE_SHAYZIEN_DONE || stage > STAGE_FINALE) return false;
    player.getPacketSender().sendInterface(HIDEOUT_INTERFACE);
    faceMessage(player);
    Scenes.later(player, 1, () => faceMessage(player)); // after the click has settled
    return true;
  }

  // The message is on the east wall of the tile in front of it, which the player may be standing on.
  function faceMessage(player) {
    const here = player.getLocation();
    player.forcePositionToFace(new Location(here.getX() + 1, here.getY(), here.getZ()));
  }

  /** Closing the message on the wall starts the finale. */
  function hideoutBloodClosed({ player, interfaceId }) {
    if (interfaceId !== HIDEOUT_INTERFACE || stageOf(player) !== STAGE_SHAYZIEN_DONE) return;
    Scenes.later(player, 1, () => { if (!Scenes.get(player)) finaleScene(player); });
  }

  /**
   * The finale: knocked out from behind, Betty's confession, the soldiers, and the last words with Hudson outside.
   * Staging is picked in game against quest footage; the lines are the Wiki's. The stage only moves at the end, so
   * a scene cut short can be watched again from the wall.
   */
  function finaleScene(player) {
    let talking = false;
    let hooded, betty, hudson, breiman, campter;
    const scene = Scenes.open(player, "finale", HIDEOUT_BOUNDS, {
      process: (mobile) => { if (mobile === player && talking && !Scenes.chatOpen(player)) Scenes.end(player, false); },
    });
    scene.returnTo = player.getLocation().clone();
    const line = (entries, then) => {
      talking = true;
      play(player, [...entries, ["A", () => { talking = false; Scenes.hold(player); then(); }]]);
    };
    const later = (ticks, then) => Scenes.later(scene, ticks, then);
    const spot = ([x, y]) => new Location(x, y, 0);
    const animate = (mobile, id) => mobile.performAnimation(new api.core.Animation(id));
    const actor = (id, [x, y], faceTile) => Scenes.actor(scene, id, [x, y, 0], faceTile);
    const walk = (mobile, [x, y]) => api.core.PathFinder.calculateWalkRoute(mobile, x, y);
    const arrived = (mobile, [x, y], then, ticks = 0) => later(1, () => {
      const here = mobile.getLocation();
      if ((here.getX() === x && here.getY() === y) || ticks >= 12) then();
      else arrived(mobile, [x, y], then, ticks + 1);
    });
    const blackOut = (then) => {
      Scenes.fade(player, true);
      later(FADE_TICKS, then);
    };
    const route = (mobile, [first, ...rest], then) => {
      walk(mobile, first);
      arrived(mobile, first, () => (rest.length ? route(mobile, rest, then) : then?.()));
    };
    const shot = (name) => {
      const [camera, look, zoom] = FINALE_CAMERAS[name];
      Scenes.camera(player, camera, look);
      player.getPacketSender().sendClientScript(CAMERA_DO_ZOOM, zoom, zoom);
      scene.zoomed = true;
    };

    // Up behind the player, turn to them, then swing: a tick between each so the client draws them in turn.
    const struck = () => faceMessage(player) ?? route(hooded, [FINALE_TILES.behind], () => later(1, () => {
      hooded.setFaceAngle?.(EAST_ANGLE);
      later(1, () => {
        animate(hooded, api.core.CacheDefinitions.getSeqId(KNOCKOUT_ANIMATION));
        later(1, () => {
          scene.lying = true;
          player.performGraphic(new api.core.Graphic(STUNNED_GRAPHIC, 0, 124));
          animate(player, FALL_ANIMATION);
          later(3, () => blackOut(wake));
        });
      });
    }));
    // Still black: the voice speaks before the floor comes into view.
    const wake = () => {
      Scenes.removeActor(scene, hooded);
      player.moveTo(spot(FINALE_TILES.floor));
      betty = actor(BETTY_PRE_REVEAL_NPC_ID, FINALE_TILES.betty, FINALE_TILES.floor);
      later(1, () => {
        // Head towards her before lying down: she stands south of the player.
        player.forcePositionToFace(spot(FINALE_TILES.betty));
        animate(player, LYING_ANIMATION);
        shot("floor");
        line([
          ["N", BETTY_PRE_REVEAL_NPC_ID, "Get up."],
        ], () => {
          Scenes.removeActor(scene, betty);
          betty = actor(BETTY_REVEALED_NPC_ID, FINALE_TILES.betty, FINALE_TILES.floor);
          betty.setFaceAngle?.(NORTH_ANGLE);
          Scenes.fade(player, false);
          line([
            ["N", BETTY_REVEALED_NPC_ID, "I said get up."],
          ], getUp);
        });
      });
    };
    const getUp = () => {
      scene.lying = false;
      animate(player, GET_UP_ANIMATION);
      later(2, () => {
        player.forcePositionToFace(spot(FINALE_TILES.betty));
        line([
          ["P", "Betty...? What is this...?"],
          ["N", BETTY_REVEALED_NPC_ID, "You should know what this is... You investigated it. All those clues... and you still couldn't work it out."],
          ["P", "It was... It was you!"],
          ["N", BETTY_REVEALED_NPC_ID, "Of course it was me. Who else could it have been?"],
          ["P", "But... your own father... Why?"],
          ["N", BETTY_REVEALED_NPC_ID, "Because he was a monster! For my entire childhood we lived in fear of him, until the day finally came when my mother decided enough was enough..."],
          ["N", BETTY_REVEALED_NPC_ID, "But he couldn't allow that! He couldn't let her be free. That's why he poisoned her! Her and my sister!"],
          ["N", BETTY_REVEALED_NPC_ID, "Then, with a little help from his Keystone Lodge friends, he had it all covered up!"],
          ["N", BETTY_REVEALED_NPC_ID, "But now, after all these years, it's finally over! They're finally dead! All that remains now, is you."],
          ["P", "Me? Why? I tried to help you!"],
          ["N", BETTY_REVEALED_NPC_ID, "But you never once looked deeper! Don't you see? You're just as big a part of the problem as they were!"],
          ["N", BETTY_REVEALED_NPC_ID, "People like them... the only reason they get away with the things they do is because people like you stand by and let them!"],
          ["N", BETTY_REVEALED_NPC_ID, "You never really cared! You people never do! This was all just a bit of fun to you. But now the fun is over..."],
        ], soldiers);
      });
    };
    const soldiers = () => {
      shot("door");
      betty.setFaceAngle?.(SOUTH_ANGLE);
      hudson = actor(HUDSON_NPC_ID, FINALE_TILES.hudson[0], FINALE_TILES.hudson[1]);
      breiman = actor(GUARD_ONE_NPC_ID, FINALE_TILES.breiman[0], FINALE_TILES.breiman[1]);
      campter = actor(GUARD_TWO_NPC_ID, FINALE_TILES.campter[0], FINALE_TILES.campter[1]);
      // It swings onto the far side, a quarter turn on.
      const { id, x, y, face } = HIDEOUT_DOOR;
      const shut = new api.core.GameObject(id, spot([x, y]), 0, face, scene.area);
      api.emitCustomEvent("door:open", { player, object: shut, handled: false });
      scene.swungDoor = [new api.core.GameObject(id, spot([x, y + 1]), 0, (face + 1) & 3, null), new api.core.GameObject(id, spot([x, y]), 0, face, null)];
      later(1, () => {
        route(hudson, [FINALE_TILES.hudson[1]]);
        route(breiman, FINALE_TILES.breiman.slice(1));
        // The last one in.
        route(campter, FINALE_TILES.campter.slice(1), () => later(1, () => {
          for (const soldier of [hudson, breiman, campter]) soldier.setFaceAngle?.(NORTH_ANGLE);
          line([
          ["N", HUDSON_NPC_ID, "Indeed it is."],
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
          ], stab);
        }));
      });
    };
    const stab = () => {
      animate(betty, SEPPUKU_ANIMATION);
      later(3, () => {
        Scenes.removeActor(scene, betty);
        betty = actor(BETTY_DEAD_NPC_ID, FINALE_TILES.betty, FINALE_TILES.hudson[1]);
        betty.setFaceAngle?.(SOUTH_ANGLE);
        later(2, () => line([
          ["N", HUDSON_NPC_ID, "*sigh*"],
          ["N", HUDSON_NPC_ID, "Come on, adventurer, let's get you out of here. Corporals... get started on cleaning up here."],
        ], leave));
      });
    };
    const leave = () => {
      hudson.setFaceAngle?.(null);
      walk(hudson, FINALE_TILES.hudson[0]);
      later(3, () => blackOut(outside));
    };
    const outside = () => {
      for (const npc of [betty, hudson, breiman, campter]) Scenes.removeActor(scene, npc);
      player.getPacketSender().sendCameraUnlock(false);
      scene.filmed = false;
      const [open, closed] = scene.swungDoor;
      player.getPacketSender().sendObjectRemoval(open).sendObject(closed);
      scene.swungDoor = null;
      player.getPacketSender().sendClientScript(CAMERA_DO_ZOOM, USUAL_ZOOM, USUAL_ZOOM);
      scene.zoomed = false;
      player.moveTo(spot([ISLAND_EXIT.x, ISLAND_EXIT.y]));
      // The scripted shot stays on the hideout door until it is released.
      player.getPacketSender().sendCameraReset();
      later(1, () => {
        hudson = actor(HUDSON_NPC_ID, FINALE_TILES.hudsonOutside, [ISLAND_EXIT.x, ISLAND_EXIT.y]);
        player.forcePositionToFace(spot(FINALE_TILES.hudsonOutside));
        Scenes.fade(player, false);
        // Only once the island is in view.
        later(FADE_TICKS, () => line(PAPERWORK_LINES, departs));
      });
    };
    const departs = () => blackOut(() => {
      heldMessage(player, "Sergeant Hudson departs.");
      Scenes.removeActor(scene, hudson);
      later(DEPART_TICKS, () => {
        Scenes.fade(player, false);
        line([["S", "Sergeant Hudson departs."]], finish);
      });
    });
    const finish = () => {
      scene.finished = true;
      Scenes.end(player, false);
      Scenes.controls(player, false);
      player.getPacketSender().sendInterfaceRemoval();
      setStage(player, STAGE_FINALE);
      quest.complete(player);
    };

    Scenes.controls(player, true, true);
    Scenes.hold(player);
    blackOut(() => {
      Scenes.hideTabs(player);
      player.moveTo(spot(FINALE_TILES.atWall));
      hooded = actor(HOODED_NPC_ID, FINALE_TILES.hooded, FINALE_TILES.behind);
      later(1, () => {
        player.forcePositionToFace(spot([FINALE_TILES.atWall[0] + 1, FINALE_TILES.atWall[1]]));
        // Shallower than a locked scripted camera can tilt to.
        player.getPacketSender().sendCameraUnlock(true);
        scene.filmed = true;
        shot("struck");
        Scenes.fade(player, false);
        later(FADE_TICKS, struck);
      });
    });
  }

  function finaleHudson(player) {
    play(player, [
      ...PAPERWORK_LINES,
      ["S", "Sergeant Hudson departs."],
      ["A", () => {
        if (stageOf(player) === STAGE_FINALE) quest.complete(player);
      }],
    ]);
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
    if (stage >= STAGE_FINALE) return ["<str>I found the killer's hideout.</str>", "", "I should talk to <col=800000>Sergeant Hudson</col>."];
    if (stage >= STAGE_SHAYZIEN_DONE) return ["<str>I searched the former Commissioner's house.</str>", "", "The killer wants to be found. I need to work out where they are, and", "go there."];
    if (stage >= STAGE_SHAYZIEN) return ["<str>Sergeant Hudson let me look at the crime scene.</str>", "", "I should search <col=800000>Commissioner Edwards' house</col> in the Shayzien Encampment and", "talk to <col=800000>Kyle</col>."];
    if (stage >= STAGE_DECODE) return ["<str>I found Betty gone and a message on the cell wall.</str>", "", "I should decode the letter and go to the <col=800000>War Tent</col> in the", "<col=800000>Shayzien Encampment</col>."];
    if (stage >= STAGE_CELL_BLOOD) return ["<str>I searched Captain Jensen's house.</str>", "", "Betty is gone. I should read the message on the <col=800000>cell wall</col>."];
    if (stage >= STAGE_JENSEN_DONE) return ["<str>I searched Captain Jensen's house.</str>", "", "I should return to the <col=800000>cell</col>."];
    if (stage >= STAGE_ESCAPED) return ["<str>I removed a plank from the cell wall.</str>", "", "I need to search <col=800000>Captain Jensen's house</col>, the north-westernmost house in", "<col=800000>Port Piscarilius</col>, without being seen by the guards."];
    if (stage >= STAGE_PISCARILIUS) return ["I went to Port Piscarilius with Betty and we were arrested.", "", "I need to find a way out of the <col=800000>cell</col>."];
    if (stage >= STAGE_CLUES) return ["<str>I found clues at Betty's uncle's house.</str>", "", "I should go with Betty to <col=800000>Port Piscarilius</col> to see Captain Jensen."];
    if (stage >= STAGE_UNCLE) return ["<str>I told Sergeant Hudson what I found.</str>", "", "I need to meet <col=800000>Betty</col> at her uncle's house, north west of the", "<col=800000>Tithe Farm</col>, and look for clues."];
    if (stage >= STAGE_REPORT) return ["I have found what I can at <col=800000>Land's End</col>.", "", "I should tell <col=800000>Sergeant Hudson</col> what I found."];
    if (stage >= STAGE_PERMITTED) return ["<col=800000>Sergeant Hudson</col> has let me look around the house at <col=800000>Land's End</col>.", "", "I should inspect the body, search the house and talk to the neighbours."];
    if (stage >= STAGE_STARTED) return ["<col=800000>Betty</col>'s father has been murdered. I should speak to", "<col=800000>Sergeant Hudson</col> to get permission to investigate."];
    return ["I can start this quest by speaking to <col=800000>Betty</col> at", "<col=800000>Land's End</col>.", "", "I need level 22 Agility and level 20 Thieving (not boostable)."];
  }

  function handleLogin({ player }) {
    // Saves that already met Betty outside the house were left at 12, where the window has no option.
    if (stageOf(player) === STAGE_UNCLE && askedOf(player)["betty:outside"]) setStage(player, STAGE_BREAK_IN);
    // Saves that pulled the plank when that was stage 26 would be left with Jensen's house hidden.
    if (stageOf(player) === STAGE_WAY_OUT && hasFlag(player, "plankRemoved")) setStage(player, STAGE_ESCAPED);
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
    rewardItemLabel: "An amulet of sight",
    onReward: grantReward,
  });

  api.persistAttribute(FLAGS_ATTRIBUTE, {});
  api.persistAttribute(ASKED_ATTRIBUTE, {});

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
  api.onCustomEvent("player:world-input", holdInput);
  api.onCustomEvent("interface:close", holdInput);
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
  cell: [1788, 3781], cellInside: [1787, 3781], cellOutside: [1787, 3783],
  basementArrival: [1749, 9936], houseExit: [1785, 3524],
  windowInside: [1784, 3525], windowOutside: [1783, 3525],
  tentPlayer: [1497, 3630],
  tentPlayerStop: [1497, 3634],
  tentHudson: [1497, 3643],
  tentHudsonStop: [1497, 3637],
  tentBreiman: [1498, 3643],
  tentBreimanStop: [1498, 3638],
  shayzienArrival: [1448, 3631],
  shayzienStop: [1448, 3637],
  hideoutArrival: [1623, 9934], islandExit: [1617, 3584],
  finaleAtWall: [1625, 9942], finaleFloor: [1623, 9943], finaleHudsonOutside: [1618, 3584],
});
