/**
 * Perilous Moons (members).
 *
 * The words come from the "Perilous Moons" transcript page (OSRS Wiki); the six
 * quest NPCs also keep their own pages' standard/post-quest variants, which the
 * shared NpcDialogues index falls back to wherever the stage selector returns
 * nothing. This plugin supplies the variant selector for Attala, Zuma, Jessamine,
 * Nahta, the Cam Torum blacksmith and Eyatlalli, the prose-condition answers, the
 * camp-phase cavern copies, the Neypotzli entrances, the camp building,
 * the talisman enchant/infuse hand-ins, the ritual item gathering, the infused
 * talisman "Locate" step and the three Moons of Peril boss spawns.
 *
 * Stage varbit: 9819 "pmoon_quest" (varp 4144, bits 0-5), found with
 * scripts/lookup-gameval.ts and confirmed by RuneLite's QuestVarbits
 * (QUEST_PERILOUS_MOONS -> VarbitID.PMOON_QUEST, 9819) and Quest Helper's
 * PerilousMoon step map. The quest requires 48 Slayer, 20 Hunter, 20 Fishing,
 * 20 Runecraft, 10 Construction and Twilight's Promise (checked at the start).
 *
 * Stages (varbit 9819; the even checkpoints are Quest Helper's step keys):
 *   0 not started, 2 accepted (kill the sulphur nagua), 4 nagua dealt with,
 *   5 city access granted, 6 inside Cam Torum (talk to Jessamine), 7 enter
 *   Neypotzli, 8 talk to the trio, 10 all three camps built, 12 camps reported,
 *   13/14 inscription choices, 15 receive the earth/water talismans, 16 Nahta
 *   enchants them, 17 the blacksmith infuses them, 18 return to Neypotzli,
 *   19 Eyatlalli found, 20/21/22 her meeting lines, 23 gather scales/tail/paste,
 *   24/25/26 place them, 27 the ritual starts (fight the Moons), 28/29 fighting
 *   the Moons (it stays 29 once all three are down), 30 the first finishing talk
 *   (Jessamine's or Zuma's), 31 both heard, 36 complete (captured 31 -> 36).
 *
 * Sibling varbits driven here: 9820-9822 pmoon_camp_1..3 (one per camp),
 * 9823 pmoon_murals_inspected (a count: 1 after Attala, 2 after Zuma), 9826/9827
 * pmoon_dwarf_jeering/jeering_cooldown (the first walk through Cam Torum), 9858-9860
 * pmoon_boss_blood/blue/eclipse_dead (varp 4157), 9871 pmoon_lizard_trap_set_1,
 * 16624 pmoon_eyatlalli_vis.
 *
 * Stages 13/14 and 20-22/24-26 are the intermediate values the live server
 * wrote during those conversations (capture 1693); they gate no new content.
 *
 * Rewards per the OSRS Wiki: 2 Quest points, 40,000 Slayer, 5,000 Runecraft,
 * 5,000 Hunter and 5,000 Fishing XP, access to Neypotzli and the Moons of Peril
 * and lesser nagua Slayer tasks.
 *
 * Sources: OSRS Wiki "Perilous Moons", its Quick guide, Transcript and Journal
 * transcript; RuneLite Quest Helper for stage checkpoints, NPC/object gamevals
 * and walkthrough tiles (not behaviour); the cache for every id, placement and
 * option.
 *
 * Gaps / approximations:
 *  - Camp phase (stages 8-14), as rec 1693: each Neypotzli entrance builds the
 *    destination cavern as the player's own copy with its map NPCs; the
 *    antechamber's copy has the Building Supplies (50855-50857) while a camp is
 *    left, and an unbuilt camp is the Camp spot (50858, Build) and the unbuilt
 *    range (53007) with the copied map's camp locs removed. Ours: an NPC killed
 *    in a copy stays dead until the next copy.
 *  - Entrance landing tiles are chosen from open collision tiles near the real
 *    portals; the boss rooms' entrances land in front of each Moon's statue.
 *  - The Eclipse meeting (rec 1693 ticks 3150-3184) plays in the player's own copy
 *    between the statue and the arena, so the Moon cannot fight during it, and ends
 *    on the recorded 28->29 stage boundary. Ours: Zuma's hitsplat is left out.
 *  - Eyatlalli (rec 1693): 12866 appears at the Locate spot, the talisman user is
 *    thrown back, and she goes at the end of the talk; the antechamber one is 12867.
 *    Both are pmoon_quest multinpcs, which carry the nagua's size and animations
 *    (12869, what they show as, has none). The Locate talk and the ritual send the
 *    captured camera shakes.
 *  - Rec 1693 scenes played here: the gate (the guard who walks up with news, the
 *    builders' and guard's heads), Zuma leaving the gate, the first walk into Cam
 *    Torum (the plank carrier and the jeering), Attala's and the trio's walks in
 *    the antechamber, the blacksmith's forge, the ritual and the finishing fade.
 *    Ours: a jeer comes from whichever citizen or guard is nearest, and the city's
 *    own citizens and guards are the wiki's spawns, not the capture's.
 *  - The Moons' HUD (869) opens at the glyph line, which moves the quest to 28 (rec 1693 tick
 *    2256); from there the MoonsOfPeril plugin keeps it in Neypotzli (Hud.MoonsOfPeril asks
 *    "moons-of-peril:hud-open"). At that line Eyatlalli draws her glyph (13407) on the player's
 *    tile (ticks 2256-2265). Ours: "Could you remind me what your glyphs look like?" draws the
 *    same (no recording asks; the Wiki has her create one where the player stands), and a later
 *    replay of the glyph line draws none. A ritual talk left part-way (stages 24-27) resumes the
 *    item talk at the step it stopped at (talkEyatlalli): the transcript's after-placing variants
 *    jump to the menu instead. Ours: that resume point; no recording leaves the talk part-way.
 *  - The Moons themselves are the MoonsOfPeril plugin's (bosses/MoonsOfPeril):
 *    during the fight stages it lets the player through the statues
 *    ("moons-of-peril:can-enter"), each kill ("moons-of-peril:killed")
 *    counts here, and two ticks later Eyatlalli's voice speaks for that Moon (rec 1693:
 *    no conversation), from the camp stage on it runs the camps
 *    ("moons-of-peril:camps-open"), and from the glyph line on its HUD ("moons-of-peril:hud-open").
 *  - The talisman "Locate" step only acts within one tile of the target fitted
 *    to rec 1693 (1485,9694,0). Away from the spot each talisman pulls toward it ("The talisman pulls you
 *    north.", earth on the north-south axis and water on the east-west one), as rec
 *    1693; the transcript dump has no such lines.
 *  - The long-winding tunnels at 51377 (1527,9670) -> (1513,9596) and
 *    (1512,9560) -> (1355,9538) use the captured fade and message; the 1493,9579
 *    passage is blocked: a message box and no move (rec 1693 tick 3414-3423).
 *  - The knife cuts the scales and the tail as rec 1693 ticks 2095 and 2180 (its animation, three
 *    scrapes and the line; the dump has neither line). The lizard traps are the Hunter plugin's (Dungeon.Hunter), and
 *    the supply crates, grubby saplings and river fishing spot (62193, unnamed in the
 *    cache) the MoonsOfPeril plugin's from the camps on, as at the Moons (Camps and
 *    River.MoonsOfPeril); before the camps Jessamine only stops the player.
 *  - "Attempt to speak to any of the three" after locating Eyatlalli always plays
 *    the full after-meeting conversation (no already-appeared sub-variant).
 *  - The finishing route follows Quest Helper: Jessamine and Zuma, then
 *    Eyatlalli completes the quest. Attala's finishing line is optional.
 */
const CameraShake = require("../../interface/CameraShake.plugin");
const { died, landing } = require("../../world/Landing");

module.exports = function registerPerilousMoonsQuest(api) {
  const {
    Animation,
    GameObject,
    ItemIdentifiers,
    Location,
    NpcIdentifiers,
    ObjectIdentifiers,
    ObjectManager,
    Skill,
  } = api.core;
  const { registerQuest, refreshQuestList, startTranscript } = require("../QuestRuntime");
  const { createQuestScenes, holdSceneClicks } = require("../QuestScenes");
  // A copy is left on logout, death or a server stop; this saves the cavern's real landing meanwhile.
  const SCENE_EXIT_ATTRIBUTE = "perilous-moons:scene-exit";
  const Scenes = createQuestScenes(api, { recoveryAttribute: SCENE_EXIT_ATTRIBUTE });

  const PAGE = "Perilous Moons";
  const START_HOOK = "quest:perilous-moons:start";

  // ==========================================================================
  // Ids
  // ==========================================================================

  // Stage varbit (lookup-gameval.ts varbit pmoon_quest).
  const PMOON_QUEST_VARBIT = 9819; // pmoon_quest, varp 4144 bits 0-5
  const PMOON_VARP = 4144;
  const CAMP_VARBITS = [9820, 9821, 9822]; // pmoon_camp_1..3
  // pmoon_murals_inspected: rec 1693 sends 1 at Attala's "fool priest" line and 2 at Zuma's
  // "actual archaeologist" line - a count of the trio's steps, not a mask.
  const MURALS_VARBIT = 9823;
  // Varp 4145 (pmoon_temp): which street zone of Cam Torum the player is in (one bit each, bits
  // 0-9) and how many times the city has jeered (bits 10-13), rec 1693 ticks 1143-1193.
  const JEERING_ZONE_VARBIT = 9826;
  const JEERING_COUNT_VARBIT = 9827;
  const EYATLALLI_VIS_VARBIT = 16624; // client-side visibility of Eyatlalli
  const BOSS_DEAD_VARBITS = { blood: 9858, blue: 9859, eclipse: 9860 }; // varp 4157

  // NPCs (NpcIdentifiers).
  const ATTALA_NPC_ID = NpcIdentifiers.ATTALA; // 12861, quest copies
  const ATTALA_CITY_NPC_ID = NpcIdentifiers.ATTALA_2; // 13099, the city spawn
  const ATTALA_NPC_IDS = new Set([ATTALA_NPC_ID, ATTALA_CITY_NPC_ID]);
  const ZUMA_SURFACE_RAW_NPC_ID = 13363; // surface base; cache publishes Zuma (12860)
  const ZUMA_NEY_RAW_NPC_ID = 13365; // Neypotzli base; cache publishes Zuma (12860)
  const ZUMA_NPC_ID = NpcIdentifiers.ZUMA_2; // 12860, the actual Zuma content id
  const ZUMA_NPC_IDS = new Set([ZUMA_NPC_ID, NpcIdentifiers.ZUMA_3]); // 13347 kept for legacy routes
  const JESSAMINE_NPC_ID = NpcIdentifiers.JESSAMINE; // 12862, Neypotzli spawn
  const JESSAMINE_CITY_NPC_ID = NpcIdentifiers.JESSAMINE_2; // 12865, quest copy
  const JESSAMINE_NPC_IDS = new Set([JESSAMINE_NPC_ID, JESSAMINE_CITY_NPC_ID]);
  const EYATLALLI_NPC_ID = NpcIdentifiers.EYATLALLI; // 12869
  // The pmoon_quest multinpcs that show as 12869: at the Locate spot (stages 18-19) and in
  // Neypotzli's antechamber (20-35).
  const EYATLALLI_LOCATE_RAW_NPC_ID = 12866;
  const EYATLALLI_NEY_RAW_NPC_ID = 12867;
  const EYATLALLI_NPC_IDS = new Set([EYATLALLI_NPC_ID, NpcIdentifiers.EYATLALLI_2]);
  const NAHTA_NPC_ID = NpcIdentifiers.NAHTA; // 13036, static magic shop spawn
  const BLACKSMITH_NPC_ID = NpcIdentifiers.BLACKSMITH_2; // 13038, static forge spawn
  const SULPHUR_NAGUA_NPC_ID = NpcIdentifiers.SULPHUR_NAGUA; // 12879, combat 98
  // Rec 1693: the cutscene's own blacksmith (in the forge's copy).
  const SMITH_SCENE_NPC_ID = NpcIdentifiers.BLACKSMITH; // 12882
  // The pmoon_quest multinpcs at Cam Torum (stages 5-7): Zuma and Attala by Jessamine.
  const CITY_ZUMA_RAW_NPC_ID = 13364;
  const CITY_ATTALA_RAW_NPC_ID = 13368;
  // The builders: 12871 at the gate (12876, stages 0-5), 12874 the plank carrier walking into
  // the city (12876, stages 6-7) and 12875 in Neypotzli (12877, stages 8-36). Talk-to arrives as
  // the shown id. Their lines are said by 12872 ("Builder 1") and 12873 ("Builder 2").
  const GATE_BUILDERS_NPC_ID = NpcIdentifiers.BUILDER_7; // 12876
  const NEY_BUILDERS_NPC_ID = NpcIdentifiers.BUILDER_8; // 12877
  const PLANK_CARRIER_RAW_NPC_ID = 12874;
  // Rec 1693 tick 948: the guard who brings word of the escaped creature (12880 shows as 12881 at
  // stage 0 only); his lines show the gate guards' head.
  const MESSENGER_GUARD_RAW_NPC_ID = 12880;
  const SPEAKER_HEADS = new Map([
    ["Builder 1", NpcIdentifiers.BUILDER_5], // 12872
    ["Builder 2", NpcIdentifiers.BUILDER_6], // 12873
    ["Guard", NpcIdentifiers.GUARD_236], // 13054
  ]);

  // Objects (ObjectIdentifiers; 62193 is unnamed in the identifier file).
  // pmoon_camp_supplies_1..3: the antechamber's Building Supplies, each with Take-from.
  const CAMP_SUPPLIES_OBJECT_IDS = [
    ObjectIdentifiers.BUILDING_SUPPLIES, // 50855
    ObjectIdentifiers.BUILDING_SUPPLIES_2, // 50856
    ObjectIdentifiers.BUILDING_SUPPLIES_3, // 50857
  ];
  const CAMP_SPOT_OBJECT_ID = ObjectIdentifiers.CAMP_SPOT; // 50858 pmoon_campbox, op Build
  const CAMP_RANGE_NOT_BUILT_OBJECT_ID = 53007; // pmoon_range_notbuilt (unnamed in the cache, no ops)
  const CAMP_RANGE_OBJECT_ID = ObjectIdentifiers.COOKING_STOVE; // 51362 pmoon_range
  const CAMP_BARRIER_OBJECT_ID = ObjectIdentifiers.CAMP_BARRIER; // 51364
  const CAMP_STOOL_OBJECT_ID = ObjectIdentifiers.STOOL_65; // 42092 shayzien_stool
  const CAMP_BARREL_OBJECT_ID = ObjectIdentifiers.BARREL_188; // 52425 barrel_wooden01_civitas01
  const SUPPLY_CRATES_OBJECT_ID = ObjectIdentifiers.SUPPLY_CRATES; // 51371
  const GRUBBY_SAPLING_OBJECT_ID = ObjectIdentifiers.GRUBBY_SAPLING; // 51365
  const LIZARD_BUSH_OBJECT_ID = ObjectIdentifiers.BUSH_63; // 51358
  const LIZARD_ROCK_OBJECT_ID = ObjectIdentifiers.ROCK_167; // 51359
  const NEYPOTZLI_FISHING_SPOT_OBJECT_ID = 62193; // river_fishing_spot, op Fish
  const ENTRANCE_2X2_OBJECT_ID = ObjectIdentifiers.ENTRANCE_15; // 51375
  const ENTRANCE_DIAGONAL_OBJECT_ID = ObjectIdentifiers.ENTRANCE_16; // 51376
  const ENTRANCE_3X3_OBJECT_ID = ObjectIdentifiers.ENTRANCE_17; // 51377
  const ENTRANCE_CAVE_OBJECT_ID = ObjectIdentifiers.ENTRANCE_18; // 51378
  const ENTRANCE_OBJECT_IDS = new Set([
    ENTRANCE_2X2_OBJECT_ID,
    ENTRANCE_DIAGONAL_OBJECT_ID,
    ENTRANCE_3X3_OBJECT_ID,
    ENTRANCE_CAVE_OBJECT_ID,
  ]);

  // Items (ItemIdentifiers).
  const WATER_TALISMAN_ITEM_ID = ItemIdentifiers.WATER_TALISMAN; // 1444
  const EARTH_TALISMAN_ITEM_ID = ItemIdentifiers.EARTH_TALISMAN; // 1440
  const ENCHANTED_WATER_TALISMAN_ITEM_ID = ItemIdentifiers.ENCHANTED_WATER_TALISMAN; // 28964
  const ENCHANTED_EARTH_TALISMAN_ITEM_ID = ItemIdentifiers.ENCHANTED_EARTH_TALISMAN; // 28965
  const INFUSED_WATER_TALISMAN_ITEM_ID = ItemIdentifiers.INFUSED_WATER_TALISMAN; // 28966
  const INFUSED_EARTH_TALISMAN_ITEM_ID = ItemIdentifiers.INFUSED_EARTH_TALISMAN; // 28967
  const BUILDING_SUPPLIES_ITEM_ID = ItemIdentifiers.BUILDING_SUPPLIES; // 28968
  const MOSS_LIZARD_TAIL_ITEM_ID = ItemIdentifiers.MOSS_LIZARD_TAIL; // 28969
  const BREAM_SCALES_ITEM_ID = ItemIdentifiers.BREAM_SCALES; // 28970
  const MOONLIGHT_GRUB_PASTE_ITEM_ID = ItemIdentifiers.MOONLIGHT_GRUB_PASTE; // 29079
  const RAW_MOSS_LIZARD_ITEM_ID = ItemIdentifiers.RAW_MOSS_LIZARD; // 29076
  const RAW_BREAM_ITEM_ID = ItemIdentifiers.RAW_BREAM; // 29216
  const KNIFE_ITEM_ID = ItemIdentifiers.KNIFE; // 946
  const HAMMER_ITEM_ID = ItemIdentifiers.HAMMER; // 2347
  const SAW_ITEM_ID = ItemIdentifiers.SAW; // 8794
  const BASE_TALISMAN_ITEM_IDS = new Set([WATER_TALISMAN_ITEM_ID, EARTH_TALISMAN_ITEM_ID]);
  const ENCHANTED_TALISMAN_ITEM_IDS = new Set([
    ENCHANTED_WATER_TALISMAN_ITEM_ID,
    ENCHANTED_EARTH_TALISMAN_ITEM_ID,
  ]);
  const INFUSED_TALISMAN_ITEM_IDS = new Set([
    INFUSED_WATER_TALISMAN_ITEM_ID,
    INFUSED_EARTH_TALISMAN_ITEM_ID,
  ]);

  // Stages.
  const STAGE_STARTED = 2;
  const STAGE_NAGUA_KILLED = 4;
  const STAGE_CITY_OPEN = 5;
  const STAGE_IN_CITY = 6;
  const STAGE_IN_NEY = 7;
  const STAGE_TRIO = 8;
  const STAGE_CAMPS = 10;
  const STAGE_CAMPS_DONE = 12;
  const STAGE_TALISMANS = 15;
  const STAGE_ENCHANTED = 16;
  const STAGE_INFUSED = 17;
  const STAGE_LOCATE = 18;
  const STAGE_EYAT_FOUND = 19;
  const STAGE_GATHER = 23;
  const STAGE_RITUAL = 27;
  const STAGE_MOONS = 28;
  const STAGE_MOONS_DONE = 30;
  const STAGE_FINISHED = 31;
  const STAGE_COMPLETE = 36;

  const MURAL_BIT_ATTALA = 1;
  const MURAL_BIT_ZUMA = 2;

  const MOON_BLOOD_BIT = 1;
  const MOON_ECLIPSE_BIT = 2;
  const MOON_BLUE_BIT = 4;
  const ALL_MOONS_MASK = MOON_BLOOD_BIT | MOON_ECLIPSE_BIT | MOON_BLUE_BIT;

  const TRIO_BIT_ATTALA = 1;
  const TRIO_BIT_JESSAMINE = 2;
  const TRIO_BIT_ZUMA = 4;
  const ALL_TRIO_MASK = TRIO_BIT_ATTALA | TRIO_BIT_JESSAMINE | TRIO_BIT_ZUMA;
  // Quest Helper finishes with Jessamine and Zuma, then Eyatlalli; Attala's
  // optional conversation is not a completion gate.
  const FINISH_TRIO_MASK = TRIO_BIT_JESSAMINE | TRIO_BIT_ZUMA;

  // Attributes (kebab-case, namespaced; declared once).
  const CAMPS_ATTRIBUTE = "perilous-moons:camps";
  const MURALS_ATTRIBUTE = "perilous-moons:murals";
  const MOONS_ATTRIBUTE = "perilous-moons:moons";
  const TRIO_ATTRIBUTE = "perilous-moons:trio-talked";
  const ECLIPSE_SEEN_ATTRIBUTE = "perilous-moons:eclipse-cutscene";
  // The gate builders' "after Zuma departs" talk plays once, then their "again" one (not saved).
  const GATE_BUILDERS_ATTRIBUTE = "perilous-moons:gate-builders-talked";
  const BUILDERS_FINAL_DAWN_ATTRIBUTE = "perilous-moons:builders-final-dawn-talked";
  // 0 = legacy save, 2 = this build. Old completed saves used stage 31; newer
  // saves reserve 31 for the finishing line and complete at 36.
  const STAGE_SCHEMA_ATTRIBUTE = "perilous-moons:stage-schema";
  const STAGE_SCHEMA_VERSION = 2;

  // Tiles.
  // Rec 1693 ticks 931-932: Attala faces south, Zuma west toward her (`face` is a Direction id).
  const SURFACE_ATTALA_TILE = { x: 1435, y: 3124, z: 0, face: 6 };
  const SURFACE_ZUMA_TILE = { x: 1436, y: 3123, z: 0, face: 3 };
  const MESSENGER_GUARD_GATE = { x: 1435, y: 3128, z: 0 };
  const MESSENGER_GUARD_POST = { x: 1435, y: 3125, z: 0 };
  // Rec 1693 ticks 1188-1190 (stages 5-7): the three by the ruins' entrance in the north of the city.
  const CITY_JESSAMINE_TILE = { x: 1441, y: 9596, z: 1, face: 5 };
  const CITY_ATTALA_TILE = { x: 1438, y: 9596, z: 1, face: 7 };
  const CITY_ZUMA_TILE = { x: 1438, y: 9592, z: 1, face: 4 };
  // Rec 1693 tick 1215: Attala at the west mural facing it, Zuma at the east one.
  const NEY_ATTALA_TILE = { x: 1433, y: 9632, z: 1 };
  const NEY_ZUMA_TILE = { x: 1447, y: 9632, z: 1 };
  // Rec 1693 ticks 1247-1259: Attala's way round the monolith to Zuma.
  const ATTALA_TO_ZUMA_PATH = [[1434, 9632], [1437, 9629], [1444, 9629], [1446, 9631]];
  const ATTALA_TO_ZUMA_TICKS = 13;
  // Rec 1693 ticks 1143-1183: the plank carrier, from the gate up the main street.
  const PLANK_CARRIER_START = { x: 1439, y: 9511, z: 1 };
  const PLANK_CARRIER_END = { x: 1439, y: 9550, z: 1 };
  const PLANK_CARRIER_TICKS = 40;
  // Rec 1693 ticks 1143-1193: the rows (player y) where each street zone starts, and the counts
  // 3-4 ticks after each new zone. The street is Cam Torum's main north-south road.
  const JEER_ZONE_ROWS = [9509, 9523, 9541, 9561, 9583];
  const JEER_STREET = [1424, 1456, 9505, 9600, 1];
  const JEER_DELAY_TICKS = 3;
  const JEER_COUNT_MAX = 4;
  const JEER_RANGE = 5;
  const ATTALA_BY_ZUMA_TILE = { x: 1446, y: 9631, z: 1 };
  // Rec 1693 ticks 1266-1273, and every copy and the real map after: both by Jessamine's mural.
  const NEY_ATTALA_CAMPS_TILE = { x: 1439, y: 9638, z: 1 };
  const NEY_ZUMA_CAMPS_TILE = { x: 1441, y: 9638, z: 1 };
  const NEY_TRIO_FACE = [1440, 9640];
  const TRIO_WALK_TICKS = 8;
  const EYATLALLI_TILE = { x: 1443, y: 9633, z: 1 }; // rec 1693 tick 1972
  const NAGUA_TILE = { x: 1453, y: 3129, z: 0 };
  // Rec 1693 (ticks 1840-1921, fitted to every Locate click in it): the talismans' target is a
  // 3x3 around (1485, 9694) on the ground floor. A click inside it starts Eyatlalli's scene (it
  // did from 1484,9694 and not from 1484,9692 or 1487,9695); anywhere else the earth talisman
  // pulls along the north-south axis and the water one along the east-west axis. The row of the
  // target (9694 or 9695) is not told apart by the capture. Eyatlalli herself stood at 1483,9692.
  const LOCATE_TILE = { x: 1485, y: 9694, z: 0 };
  const LOCATE_RADIUS = 1;
  const LOCATE_PULL_SOUNDS = [4043, 4044, 4045, 4046];
  // Rec 1693 ticks 1921-1947: Eyatlalli appears, throwing the player back, talks, and goes.
  const LOCATE_NPC_KEY = "locate-eyatlalli";
  const LOCATE_EYATLALLI_TILE = { x: 1483, y: 9692, z: 0 };
  const LOCATE_KNOCK_TILE = { x: 1482, y: 9691, z: 0 };
  const KNOCKED_ANIMATION = 9799;
  const KNOCK_CYCLES = 60;
  const EYATLALLI_APPEAR_ANIMATION = 10996;
  const EYATLALLI_LEAVE_ANIMATION = 10998;
  const EYATLALLI_APPEAR_SOUNDS = [4045, 3201];
  const LOCATE_SHAKE_SOUND = 1678;
  const LOCATE_SHAKE_SOUND_LOOPS = 90;
  // Rec 1693 ticks 3150-3184: the Eclipse meeting in the player's copy, the 13 x 13 chunks
  // from (1424, 9584); tiles here are the real ones it stands for.
  const MEETING_SCENE = "eclipse-meeting";
  const MEETING_INSTANCE = { sourceChunk: [178, 1198] };
  const MEETING_BOUNDS = [[1464, 1504, 9616, 9648, 0]];
  const MEETING_PLAYER_TILE = [1478, 9632, 0];
  const MEETING_PLAYER_STEP = [1485, 9632, 0];
  const MEETING_MOON_NPC_ID = 13019; // the meeting's Eclipse Moon
  const MEETING_MOON_TILE = [1486, 9630, 0];
  const MEETING_ZUMA_NPC_ID = 12859;
  const MEETING_ZUMA_TILE = [1481, 9632, 0];
  const MEETING_ZUMA_APPROACH = [1485, 9632, 0];
  const MEETING_ZUMA_THROWN = [1482, 9632, 0];
  const MEETING_ZUMA_FLED = [1476, 9632, 0];
  const MEETING_SOUND = 8929;
  const MEETING_STRIKE_SOUNDS = [3201, 513];
  const MOON_STRIKE_ANIMATION = 11022;
  // Rec 1693 ticks 1766-1801: the forge's copy, 13 x 13 chunks from (1400, 9528); tiles here are
  // the real ones they stand for. The scene's locs replace the map's anvils (51501), forge (51496)
  // and door (51005), as [id, x, y, rotation] (shape 10).
  const SMITH_SCENE = "blacksmith-forge";
  const SMITH_INSTANCE = { sourceChunk: [175, 1191], size: 13 };
  const SMITH_SCENE_LOCS = [[51502, 1446, 9582, 0], [51502, 1446, 9586, 0], [51497, 1453, 9582, 1], [51006, 1448, 9588, 2]];
  const SMITH_PLAYER_TILE = [1448, 9582, 1];
  const SMITH_START_TILE = [1448, 9583, 1];
  const SMITH_FORGE_TILE = [1452, 9584, 1];
  const SMITH_ANVIL_TILE = [1446, 9585, 1];
  // Ticks from the copy (1766): the player turns to watch, and the smith works the forge then the anvil.
  const SMITH_PLAYER_FACE_TICKS = [4, 8, 21, 33];
  const SMITH_FORGE_ANIMATION = 899;
  const SMITH_FORGE_SOUND = 2725;
  const SMITH_ANVIL_ANIMATION = 8894;
  const SMITH_SPARK_GRAPHIC = 199;
  const SMITH_HAMMERING = [
    { tick: 23, sound: 3770, sparks: [[1447, 9586, 0], [1445, 9585, 12], [1445, 9587, 21]] },
    { tick: 27, sound: 3793, sparks: [[1444, 9585, 0], [1447, 9585, 12], [1447, 9586, 21]] },
  ];
  // Rec 1693: Neypotzli's doors and tunnels fade for 15 cycles, its way out to the city for 50.
  const TUNNEL_FADE_CYCLES = 15;
  const GATE_FADE_CYCLES = 50;
  const TUNNEL_MESSAGE = "You follow a long and winding tunnel before emerging on the other side.";
  // Rec 1693 ticks 2237-2246: placing the ritual items, then the Monolith's two animations.
  const RITUAL_PLACE_ANIMATION = 827;
  const RITUAL_PLACE_SOUND = 2739;
  const RITUAL_LINE_TICKS = 4;
  const MONOLITH_OBJECT_ID = ObjectIdentifiers.MONOLITH; // 51379, 5x5
  const MONOLITH_TILE = { x: 1438, y: 9630, z: 1 };
  const RITUAL_MONOLITH_ANIMATIONS = [11052, 11053];
  // Rec 1693 tick 2256: the glyph line moves the quest to 28.
  const LINE_GLYPHS = "Whilst you fight them, look for my glyphs. They will protect and guide you. If the Moons become too enraged, I will transport you out of their chambers.";
  // Rec 1693 ticks 2256-2265: at the glyph line Eyatlalli casts and her glyph, the New Moon overlay,
  // rises on the player's tile facing south, sinks eight ticks on and is gone the tick after.
  const GLYPH_KEY = "eyatlalli-glyph";
  const GLYPH_NPC_ID = 13407; // pmoon_boss_overlay_new (not in NpcIdentifiers)
  const GLYPH_FACE = 6; // south, a Direction id
  const GLYPH_RISE_ANIMATION = 10981;
  const GLYPH_SINK_ANIMATION = 10983;
  const GLYPH_SINK_TICKS = 8;
  const GLYPH_GONE_TICKS = 9;
  const EYATLALLI_CAST_ANIMATION = 10997;
  // Rec 1693 ticks 2814, 3046, 3350: two ticks after each landing at a camp, Eyatlalli speaks.
  const MOON_VOICE_TICKS = 2;
  // Recs 226/01693 and 228/02278 (normal worlds) both end the message "..."; the Wiki prints a full stop.
  const MOON_VOICE_MESSAGE = "Eyatlalli's voice echoes through the surrounding earth...";
  const MOONS_DONE_SAY = "Thank you, iknil. The Moons are sufficiently distracted. You should now return to me.";
  // Rec 1693 ticks 3505-3511: the last line fades the screen; the quest completes as it fades back.
  const COMPLETE_FADE_TICKS = 4;
  const COMPLETE_TICKS = 6;
  // Rec 1693 ticks 2095 (knife on a raw bream) and 2180 (on a raw moss lizard): the same cut.
  const KNIFE_CUT_ANIMATION = 10937;
  const KNIFE_CUT_SOUND = 2605;
  const KNIFE_CUT_SOUND_DELAYS = [0, 22, 44];
  const SURFACE_LANDING = { x: 1435, y: 3128, z: 0 };
  const CAM_TORUM_LANDING = { x: 1439, y: 9509, z: 1 };
  const CAM_TORUM_EXIT = { x: 1439, y: 9599, z: 1 };
  const NEYPOTZLI_LANDING = { x: 1440, y: 9615, z: 1 };
  const PRISON_LANDING = { x: 1388, y: 9575, z: 0 };
  const EARTHBOUND_LANDING = { x: 1403, y: 9717, z: 0 };
  const STREAMBOUND_LANDING = { x: 1481, y: 9669, z: 0 };
  // The two ends of the Earthbound - Streambound cave, named for the side each one lands on.
  const STREAMBOUND_CAVE_LANDING = { x: 1522, y: 9719, z: 0 };
  const EARTHBOUND_CAVE_LANDING = { x: 1390, y: 9676, z: 0 };
  // Captured landings in each Moon's room, outside the arena the statue leads into.
  const BLUE_ROOM_LANDING = { x: 1440, y: 9653, z: 0 };
  const BLOOD_ROOM_LANDING = { x: 1418, y: 9632, z: 0 };
  const ECLIPSE_ROOM_LANDING = { x: 1461, y: 9632, z: 0 };
  // A cavern's way out comes up beside the antechamber door that leads into that cavern.
  const PRISON_EXIT_LANDING = { x: 1423, y: 9615, z: 1 };
  const EARTHBOUND_EXIT_LANDING = { x: 1423, y: 9649, z: 1 };
  const STREAMBOUND_EXIT_LANDING = { x: 1457, y: 9649, z: 1 };

  // The three camps and their varbits (lookup-gameval pmoon_camp_1..3); x/y is the range.
  // Rec 1693 (rev 226): the copied map has every camp built. For a camp not built yet, live sends
  // `cleared` as loc_del, then the camp spot on `spot` and the unbuilt range on the range tile (as
  // loc_add_change over the map's). Build sends loc_del on `spot` and two ticks later `built`, as
  // [id, x, y, rotation] (all shape 10) - not always the map's rotation, so the capture's are kept.
  // A player standing on one of those tiles is moved to `stand` in that tick: rec 1693 tick 1346
  // moved the prison's builder from (1351, 9581) to (1350, 9582). Ours: the other two stand tiles
  // are where their captured builders stood (no loc there), as no capture built from a loc tile.
  const CAMP_SITES = [
    {
      name: "Ancient Prison", x: 1349, y: 9580, z: 0, face: 0, varbit: CAMP_VARBITS[0], bit: 1,
      spot: [1348, 9580], cleared: [[1351, 9581], [1348, 9582], [1348, 9581]], stand: [1350, 9582],
      built: [
        [CAMP_BARRIER_OBJECT_ID, 1350, 9579, 1], [CAMP_RANGE_OBJECT_ID, 1349, 9580, 0],
        [CAMP_STOOL_OBJECT_ID, 1348, 9580, 3], [CAMP_STOOL_OBJECT_ID, 1351, 9581, 3],
        [SUPPLY_CRATES_OBJECT_ID, 1348, 9582, 0], [CAMP_BARREL_OBJECT_ID, 1348, 9581, 2],
      ],
    },
    {
      name: "Earthbound Cavern", x: 1374, y: 9710, z: 0, face: 3, varbit: CAMP_VARBITS[1], bit: 2,
      spot: [1373, 9710], cleared: [[1374, 9709], [1375, 9712], [1376, 9711]], stand: [1375, 9709],
      built: [
        [CAMP_BARRIER_OBJECT_ID, 1373, 9711, 3], [CAMP_RANGE_OBJECT_ID, 1374, 9710, 3],
        [CAMP_STOOL_OBJECT_ID, 1374, 9709, 2], [CAMP_BARREL_OBJECT_ID, 1373, 9710, 2],
        [SUPPLY_CRATES_OBJECT_ID, 1375, 9712, 0], [CAMP_STOOL_OBJECT_ID, 1376, 9711, 2],
      ],
    },
    {
      name: "Streambound Cavern", x: 1510, y: 9693, z: 0, face: 0, varbit: CAMP_VARBITS[2], bit: 4,
      spot: [1509, 9693], cleared: [[1511, 9692], [1509, 9694], [1511, 9695], [1510, 9695]], stand: [1512, 9693],
      built: [
        [CAMP_BARRIER_OBJECT_ID, 1509, 9692, 2], [CAMP_RANGE_OBJECT_ID, 1510, 9693, 0],
        [CAMP_STOOL_OBJECT_ID, 1511, 9692, 3], [CAMP_STOOL_OBJECT_ID, 1509, 9694, 3],
        [SUPPLY_CRATES_OBJECT_ID, 1511, 9695, 0], [CAMP_BARREL_OBJECT_ID, 1510, 9695, 2],
      ],
    },
  ];
  // Rec 1693: the antechamber copy shows pmoon_camp_supplies_1..3 while a camp is left to build.
  const CAMP_SUPPLIES_LOCS = [[CAMP_SUPPLIES_OBJECT_IDS[0], 1435, 9636], [CAMP_SUPPLIES_OBJECT_IDS[1], 1436, 9636], [CAMP_SUPPLIES_OBJECT_IDS[2], 1436, 9637]];

  // Rec 1693: from stage 8 to 15 (camps, report, talismans) every Neypotzli entrance builds the
  // destination cavern as the player's own copy (rebuild_region); from stage 15 on, the real map
  // (rebuild_normal). A copy is `size` x `size` chunks from `sourceChunk`, every plane: the build
  // areas the capture's copies used (lines 21973, 23191, 26022/26889, 29668 of the transcript;
  // Earthbound's is 8x13 chunks, so 13 square). `boxes` are the cavern's tiles, which pick the copy
  // for a destination or a login tile; `exit` is where a logout inside it is saved (the landing).
  // `npcIds`: the map spawns the capture's copy had (the antechamber's and prison's had no moths,
  // Earthbound's no wyrmlings, which the real map adds from stage 15).
  const CAVERNS = [
    {
      key: "antechamber", sourceChunk: [176, 1200], size: 8, exit: NEYPOTZLI_LANDING,
      boxes: [[1408, 1471, 9600, 9663, 0], [1408, 1471, 9600, 9663, 1]],
      npcIds: [NpcIdentifiers.JESSAMINE, NpcIdentifiers.BUILDER_8],
    },
    {
      key: "prison", sourceChunk: [168, 1192], size: 8, exit: PRISON_LANDING, camp: CAMP_SITES[0],
      boxes: [[1344, 1407, 9536, 9599, 0]], npcIds: [NpcIdentifiers.SULPHUR_NAGUA_2],
    },
    {
      key: "earthbound", sourceChunk: [168, 1208], size: 13, exit: EARTHBOUND_LANDING, camp: CAMP_SITES[1],
      boxes: [[1344, 1407, 9664, 9767, 0]], npcIds: [NpcIdentifiers.MOONLIGHT_MOTH, NpcIdentifiers.MOONLIGHT_COCKATRICE],
    },
    { key: "streambound", sourceChunk: [184, 1208], size: 8, exit: STREAMBOUND_LANDING, camp: CAMP_SITES[2], boxes: [[1472, 1535, 9664, 9727, 0]] },
  ];
  const CAVERN_SCENE_PREFIX = "neypotzli-";
  // An ordinary dungeon copied: teleports and aggression follow the usual rules.
  // A copy left mid-Build (a death or a teleport) takes the Build's fade-in with it: close the fade.
  const CAVERN_RULES = {
    canTeleport: () => null,
    npcAggression: () => null,
    beforeEnd: (player, scene) => { if (scene.building) Scenes.closeFade(player); },
  };
  const NPC_SPAWN_ROWS = require("../../../data/definitions/npc-spawns.json");

  // Rec 1693 ticks 1344-1350 and 1454-1460, from the Build click's arrival.
  const BUILD_ANIMATION = 3684; // human_poh_build_wall
  const BUILD_SOUND = 938;
  const TEA_PICKUP_ANIMATION = 9401; // human_pickuptable_walkmerge
  const TEA_DRINK_ANIMATION = 829; // human_eat
  const TEA_SOUND = 2401;
  const TEA_MESSAGE = "You drink some tea from the newly built camp and find yourself feeling energised!";
  const TEA_SAY = "Aaah, nothing like a nice cuppa tea!";

  // ==========================================================================
  // Transcript variants ("Perilous Moons" page)
  // ==========================================================================

  const V_PASS_GATE = "ruins-in-cam-torum-attempting-to-pass-through-the-entrance";
  const V_START = "ruins-in-cam-torum-talking-to-zuma-or-attala";
  const V_START_AGAIN = "ruins-in-cam-torum-talking-to-zuma-or-attala-talking-to-either-again";
  const V_KILLED_NAGUA = "ruins-in-cam-torum-killing-the-sulphur-nagua";
  const V_RETURN_ATTALA = "ruins-in-cam-torum-returning-to-attala";
  const V_GATE_BUILDERS_AFTER = "ruins-in-cam-torum-talking-to-the-builders-after-zuma-departs";
  /** The builders' own page carries their post-quest talks (the index maps 12876/12877 there). */
  const BUILDERS_PAGE = "Builder (Perilous Moons)";
  const V_BUILDERS_AFTER = "after-perilous-moons";
  const V_BUILDERS_ONE_TIME_FINAL_DAWN = "one-time-after-the-final-dawn";
  const V_GATE_BUILDERS_AGAIN = "ruins-in-cam-torum-talking-to-the-builders-after-zuma-departs-talking-to-the-builders-again";
  const V_JEER_GUARD = "ruins-in-cam-torum-walking-through-cam-torum-dialogue-2";
  // In rec 1693's order: "Every day they let more of your kind in." (tick 1165), "Hmph!" (1193).
  const JEER_VARIANTS = {
    Citizen: [
      "ruins-in-cam-torum-walking-through-cam-torum-dialogue-4",
      "ruins-in-cam-torum-walking-through-cam-torum-dialogue-3",
      "ruins-in-cam-torum-walking-through-cam-torum-dialogue-5",
    ],
    Guard: [V_JEER_GUARD],
  };
  const V_NEY_BUILDERS = "remnants-of-the-old-ones-talking-to-the-builders";
  const V_NEY_BUILDERS_CAMPS = "remnants-of-the-old-ones-talking-to-the-builders-after-setting-up-all-three-camps";
  const V_NEY_BUILDERS_MOONS = "the-moons-of-peril-talking-to-the-builders";
  const V_FIN_ZUMA_AGAIN = "finishing-up-talking-to-zuma-again";
  const V_FIN_BUILDERS_AGAIN = "finishing-up-talking-to-the-builders-again";
  const V_CAM_ATTALA = "ruins-in-cam-torum-talking-to-attala";
  const V_CAM_ZUMA = "ruins-in-cam-torum-talking-to-zuma";
  const V_CAM_JESS = "ruins-in-cam-torum-talking-to-jessamine";
  const V_CAM_JESS_AGAIN = "ruins-in-cam-torum-talking-to-jessamine-again-before-entering-the-ruins";
  const V_RUINS_GUARD = "ruins-in-cam-torum-attempting-to-enter-the-ruins-before-talking-to-jessamine";
  const V_TRIO_ATTALA = "remnants-of-the-old-ones-talking-to-attala";
  const V_TRIO_ZUMA_BEFORE = "remnants-of-the-old-ones-talking-to-zuma-before-talking-to-attala";
  const V_TRIO_ZUMA = "remnants-of-the-old-ones-talking-to-zuma";
  const V_TRIO_JESS_BEFORE = "remnants-of-the-old-ones-talking-to-jessamine-before-talking-to-attala-and-zuma";
  const V_TRIO_JESS = "remnants-of-the-old-ones-talking-to-jessamine";
  const V_CAMPS_REMIND_JESS = "remnants-of-the-old-ones-talking-to-jessamine-talking-to-jessamine-again";
  const V_CAMPS_REMIND_AZ = "remnants-of-the-old-ones-talking-to-jessamine-talking-to-either-attala-or-zuma-again";
  const V_CAMPS_DONE = "remnants-of-the-old-ones-talking-to-jessamine-after-setting-up-all-three-camps";
  const V_TAKE_SUPPLIES = "remnants-of-the-old-ones-taking-building-supplies";
  const V_GUARD_NO_TALK = "remnants-of-the-old-ones-attempting-to-enter-any-entrance-before-speaking-to-anyone";
  const V_GUARD_NO_SUPPLIES = "remnants-of-the-old-ones-attempting-to-enter-an-entrance-without-the-building-supplies";
  const V_GUARD_BOSS_BEFORE = "remnants-of-the-old-ones-attempting-to-enter-a-boss-entrance";
  const V_GUARD_GATHER = "remnants-of-the-old-ones-trapping-rocks-collecting-from-grubby-saplings-fishing-or-rustling-bushes-before-building-the-camps";
  const V_GUARD_BOSS_MID = "the-moons-of-peril-attempting-to-enter-the-boss-chambers";
  const V_ATTALA_BEFORE_TALISMANS = "remnants-of-the-old-ones-talking-to-attala-before-finishing-the-talismans";
  const V_JESS_BEFORE_TALISMANS = "remnants-of-the-old-ones-talking-to-jessamine-before-finishing-the-talismans";
  const V_ZUMA_BEFORE_TALISMANS = "remnants-of-the-old-ones-talking-to-zuma-before-finishing-the-talismans";
  const V_ATTALA_ENCHANTED = "remnants-of-the-old-ones-talking-to-attala-after-getting-the-enchanted-talismans";
  const V_JESS_ENCHANTED = "remnants-of-the-old-ones-talking-to-jessamine-after-enchanting-the-talismans";
  const V_ZUMA_ENCHANTED = "remnants-of-the-old-ones-talking-to-zuma-after-enchanting-the-talismans";
  const V_NAHTA = "remnants-of-the-old-ones-talking-to-nahta";
  const V_NAHTA_ITEM = "remnants-of-the-old-ones-using-a-water-or-earth-talisman-on-nahta";
  const V_NAHTA_ITEM_AGAIN = "remnants-of-the-old-ones-using-a-water-or-earth-talisman-on-nahta-talking-to-nahta-again";
  const V_NAHTA_RECLAIM = "remnants-of-the-old-ones-using-a-water-or-earth-talisman-on-nahta-reclaming-enchanted-talismans";
  const V_BLACKSMITH = "remnants-of-the-old-ones-talking-to-the-blacksmith";
  const V_BLACKSMITH_ITEM = "remnants-of-the-old-ones-using-an-enchanted-talisman-on-the-blacksmith";
  const V_BLACKSMITH_ITEM_AGAIN = "remnants-of-the-old-ones-using-an-enchanted-talisman-on-the-blacksmith-talking-to-the-blacksmith-again";
  const V_BLACKSMITH_RECLAIM = "remnants-of-the-old-ones-using-an-enchanted-talisman-on-the-blacksmith-reclaming-infused-talismans";
  const V_ATTALA_INFUSED = "remnants-of-the-old-ones-talking-to-attala-after-infusing-the-talismans";
  const V_ATTALA_INFUSED_AGAIN = "remnants-of-the-old-ones-talking-to-attala-after-infusing-the-talismans-talking-to-attala-again";
  const V_JESS_AFTER_ATTALA = "remnants-of-the-old-ones-talking-to-jessamine-after-talking-to-attala-about-the-infused-talismans";
  const V_ZUMA_AFTER_ATTALA = "remnants-of-the-old-ones-talking-to-zuma-after-talking-to-attala-about-the-infused-talismans";
  const V_LOCATE = "remnants-of-the-old-ones-locating-the-talismans-at-the-correct-position";
  const V_MEET_EYAT = "remnants-of-the-old-ones-talking-to-jessamine-after-meeting-eyatlalli";
  const V_EYAT_AGAIN = "remnants-of-the-old-ones-talking-to-jessamine-after-meeting-eyatlalli-talking-to-eyatlalli-again";
  const V_EYAT_ITEMS = "remnants-of-the-old-ones-talking-to-eyatlalli-with-the-items";
  const V_EYAT_AFTER_PASTE = "remnants-of-the-old-ones-talking-to-eyatlalli-after-placing-the-grub-paste";
  const V_EYAT_AFTER_SCALES = "remnants-of-the-old-ones-talking-to-eyatlalli-after-placing-the-scales";
  const V_EYAT_AFTER_TAIL = "remnants-of-the-old-ones-talking-to-eyatlalli-after-placing-the-tail";
  const V_MOONS_JESS = "the-moons-of-peril-talking-to-jessamine";
  const V_MOONS_ATTALA = "the-moons-of-peril-talking-to-attala";
  const V_MOON_ECLIPSE_MEET = "the-moons-of-peril-encountering-the-eclipse-moon";
  const V_FIN_ATTALA = "finishing-up-talking-to-attala-after-defeating-the-moons";
  const V_FIN_JESS = "finishing-up-talking-to-jessamine-after-defeating-the-moons";
  const V_FIN_ZUMA = "finishing-up-talking-to-zuma-or-the-builders";
  const V_FIN_EYAT = "finishing-up-talking-to-eyatlalli-after-defeating-the-moons";
  const V_POST_ATTALA = "post-quest-dialogue-talking-to-attalla";
  const V_POST_JESS = "post-quest-dialogue-talking-to-jessamine";
  const V_POST_ZUMA = "post-quest-dialogue-talking-to-zuma";
  const V_POST_EYAT = "post-quest-dialogue-talking-to-eyatlalli";

  // Condition step ids on the page.
  const CONDITION_NOT_REQUIREMENTS = "fwVmLJ";
  const CONDITION_REQUIREMENTS = "90IfKT";
  const CONDITION_NAGUA_PRIMARY = "ZHVLKb";
  const CONDITION_NAGUA_ASSIST = "TcJ6YB";
  const CONDITION_NAGUA_SMALL = "lFcJjv";
  const CONDITION_NO_GARDEN = "NcKCqX";
  const CONDITION_GARDEN = "wEqYSj";
  const CONDITION_CRATE_NO_SPACE = "PGSjVR";
  const CONDITION_CRATE_SOME = "18rygm";
  const CONDITION_CRATE_ONE = "dsWeAo";
  const CONDITION_CRATE_TWO = "ZEd02O";
  const CONDITION_CRATE_THREE = "JnXWzC";
  const CONDITION_CRATE_NO_HAMMER_SAW = "Ku2Wtl";
  const CONDITION_CRATE_HAMMER_NO_SAW = "-s3dx2";
  const CONDITION_HANDOUT_NO_SPACE = "x2SoCu";
  const CONDITION_NO_WATER_TALISMAN = "EsUGwK";
  const CONDITION_LOST_TALISMAN = "UxEXqy";
  const CONDITION_LOST_ONE = "KHiyIt";
  const CONDITION_LOST_ONE_NO_SPACE = "yu3RG9";
  const CONDITION_LOST_EARTH = "92EbtV";
  const CONDITION_LOST_WATER = "fPyQiV";
  const CONDITION_LOST_BOTH = "M3t2CR";
  const CONDITION_LOST_BOTH_NO_SPACE = "5C8U-_";
  const CONDITION_SMITH_NO_TALISMANS = "8t78zW";
  const CONDITION_SMITH_LOST_ONE = "ckM57u";
  const CONDITION_SMITH_LOST_ONE_NO_SPACE = "CvjcoR";
  const CONDITION_SMITH_LOST_EARTH = "MVHjrz";
  const CONDITION_SMITH_LOST_WATER = "XR1SXr";
  const CONDITION_SMITH_LOST_BOTH = "zYBCgw";
  const CONDITION_SMITH_LOST_BOTH_NO_SPACE = "6WrMq3";
  const CONDITION_ONE_SMALL_FAVOUR = "jCiXQg";
  const CONDITION_ALL_MOONS_BLUE = "vW9v5h";
  const CONDITION_ALL_MOONS_BLOOD = "Az3yns";
  const CONDITION_ALL_MOONS_ECLIPSE = "6FlKDI";
  const CONDITION_LOST_TAIL = "CwyH4j";
  const CONDITION_LOST_PASTE = "UU0ZIa";

  // Action / message step ids on the page.
  const ACTION_ZUMA_DEPARTS = "P63EUg";
  const ACTION_ATTALA_WALKS = "mvJudt";
  const ACTION_TRIO_WALKS = "RDH7dp";
  const ACTION_CRATE_RECEIVE_THREE = "dPNo-N";
  const ACTION_CRATE_RECEIVE_TWO = "_CIfrj";
  const ACTION_CRATE_RECEIVE_ONE = "JNpPVi";
  const ACTION_CRATE_TOOLS = "uB_tsC";
  const ACTION_CRATE_TOOLS_2 = "QeVf2u";
  const MESSAGE_CRATE_NO_SPACE = "qkDssr";
  const MESSAGE_CRATE_TAKE = "tDtlPJ";
  const MESSAGE_CRATE_TAKE_2 = "z2rvpV";
  const MESSAGE_CRATE_TAKE_3 = "L6pKxi";
  const MESSAGE_CRATE_TAKE_4 = "NmgQba";
  const MESSAGE_CRATE_TAKE_5 = "21cHU7";
  const MESSAGE_CRATE_TAKE_6 = "azmnR4";
  const MESSAGE_CRATE_TAKE_7 = "j_LuaV";
  const MESSAGE_REQUIREMENTS = "5us5YI";
  const MESSAGE_SHOW_TALISMANS = "z1lytl";
  const MESSAGE_GIVE_TALISMANS = "Ft5Tp_";
  const MESSAGE_NAHTA_SHOW = "5GmIxR";
  const MESSAGE_NAHTA_CAST = "K3y7TW";
  const MESSAGE_NAHTA_EARTH = "XlBr72";
  const MESSAGE_NAHTA_WATER = "2ONlWM";
  const MESSAGE_NAHTA_BOTH = "h81BZw";
  const ACTION_SMITH_CUTSCENE = "rtHNE4";
  const MESSAGE_SMITH_BACK = "pdztrr";
  const MESSAGE_SMITH_EARTH = "gx-Ev4";
  const MESSAGE_SMITH_WATER = "0HnCSc";
  const MESSAGE_SMITH_BOTH = "Z_UCQh";
  const ACTION_SCREEN_SHAKES = "K5qTdy";
  const ACTION_EYAT_DISAPPEARS = "FWDkaz";
  const ACTION_EYAT_APPEARS = "lRZszf";
  const MESSAGE_PLACE_SCALES = "vhTPGa";
  const MESSAGE_PLACE_TAIL = "-rKyge";
  const MESSAGE_PLACE_PASTE = "W7-z4f";
  const ACTION_EYAT_GLYPH = "RO65j-";
  const ACTION_CUTSCENE_APPROACH = "2VsgBT";
  const ACTION_CUTSCENE_ATTACK = "qY-qsB";
  const ACTION_CUTSCENE_LEAVE = "OAFI67";

  const QUEST_CONDITION_IDS = new Set([
    CONDITION_NOT_REQUIREMENTS,
    CONDITION_REQUIREMENTS,
    CONDITION_NAGUA_PRIMARY,
    CONDITION_NAGUA_ASSIST,
    CONDITION_NAGUA_SMALL,
    CONDITION_NO_GARDEN,
    CONDITION_GARDEN,
    CONDITION_CRATE_NO_SPACE,
    CONDITION_CRATE_SOME,
    CONDITION_CRATE_ONE,
    CONDITION_CRATE_TWO,
    CONDITION_CRATE_THREE,
    CONDITION_CRATE_NO_HAMMER_SAW,
    CONDITION_CRATE_HAMMER_NO_SAW,
    CONDITION_HANDOUT_NO_SPACE,
    CONDITION_NO_WATER_TALISMAN,
    CONDITION_LOST_TALISMAN,
    CONDITION_LOST_ONE,
    CONDITION_LOST_ONE_NO_SPACE,
    CONDITION_LOST_EARTH,
    CONDITION_LOST_WATER,
    CONDITION_LOST_BOTH,
    CONDITION_LOST_BOTH_NO_SPACE,
    CONDITION_SMITH_NO_TALISMANS,
    CONDITION_SMITH_LOST_ONE,
    CONDITION_SMITH_LOST_ONE_NO_SPACE,
    CONDITION_SMITH_LOST_EARTH,
    CONDITION_SMITH_LOST_WATER,
    CONDITION_SMITH_LOST_BOTH,
    CONDITION_SMITH_LOST_BOTH_NO_SPACE,
    CONDITION_ONE_SMALL_FAVOUR,
    CONDITION_ALL_MOONS_BLUE,
    CONDITION_ALL_MOONS_BLOOD,
    CONDITION_ALL_MOONS_ECLIPSE,
    CONDITION_LOST_TAIL,
    CONDITION_LOST_PASTE,
  ]);

  // Distinct dialogue lines the stage machine latches onto (no other event fires).
  const LINE_MURALS_ATTALA = "Now where is that fool priest?";
  const LINE_MURALS_ZUMA = "Alright, calm down, both of you. Let's go see what the actual archaeologist has to say.";
  const LINE_CAMPS_TASK = "The surrounding caverns are quite large. If you could take some building supplies and set up some camps in each of them, it would make further exploration a lot easier.";
  const LINE_CAMPS_POINT = "You make a good point.";
  const LINE_TALISMANS_TASK = "Hmm... Nahta will know what to do with these. [player name], take them to him in Cam Torum's magic shop. Tell him I sent you.";
  const LINE_RITUAL_BEGINS = "The ritual is in motion, but the wound to the seal will not close with the Moons still raging against it. I must ask you for one more small favour.";
  // The item talk's instructions (rec 1693 ticks 2238 and 2240), where a talk left part-way resumes.
  const LINE_PLACE_TAIL = "Place the lizard tail beneath it as the earth.";
  const LINE_PLACE_PASTE = "Now carve the earth in two with the paste, as the stream carves the earth.";
  const LINE_EYAT_SHAKE = "Argh!";
  const LINE_EYAT_ATTALA = "I knew I shouldn't have let that fool priest in!";
  const LINE_EYAT_ZUMA = "Zuma must have done something!";
  const LINE_ECLIPSE_WARN = "Zuma, no! Step back!";
  const LINE_CITY_INVITE = "Meet me inside the ruins. We need help setting up some base camps for further exploration.";
  const LINE_INFUSED_BRIEF = "Of course, we've not tried something like this before, so I imagine it will require you to do some testing.";
  const LINE_GATHER_TASK = "Yes. Bring me scales of a bream, the tail of a moss lizard and paste made of moonlight grubs. I will begin preparing the rest of the ritual.";
  const LINE_FINISH_JESS = "I'll be sticking around here for some time I reckon. There's still so much to discover in this place. See you around.";
  const LINE_FINISH_ATTALA = "Well it's not their choice, so they'll just have to suck it up. Who knows, maybe given long enough, you might start to grow on them!";
  const LINE_FINISH_ZUMA = "Interesting. Maybe there was some sort of connection between Ranul and this place after all.";
  const LINE_COMPLETE = "For now though, thank you for your help, iknil.";
  const LINE_START_HUMANS = "No! We've more than enough humans in Cam Torum with this blasted Fortis mandated dig! I don't care how many deals it secured, it's not worth all this trouble!";
  const LINE_START_WHAT = "What?!";
  const LINE_START_BACK_TO_POST = "Argh! Get back to your post!";
  const LINE_START_FINE = "Alright, fine! Human, you look like you've seen a fight or two. Deal with the escaped creature by the mountain outflow spring.";
  const LINE_FINISH_JESS_FIRST = "Did you do it?";
  const LINE_FINISH_ZUMA_FIRST = "I am a fool...";

  const LINES = new Map([
    [LINE_START_HUMANS, handleStartHumansLine],
    [LINE_START_WHAT, handleStartWhatLine],
    [LINE_START_BACK_TO_POST, handleStartBackToPostLine],
    [LINE_START_FINE, handleStartFineLine],
    [LINE_FINISH_JESS_FIRST, handleFinishFirstLine],
    [LINE_FINISH_ZUMA_FIRST, handleFinishFirstLine],
    [LINE_GLYPHS, handleGlyphsLine],
    [LINE_MURALS_ATTALA, handleMuralsAttalaLine],
    [LINE_MURALS_ZUMA, handleMuralsZumaLine],
    [LINE_CAMPS_TASK, handleCampsTaskLine],
    [LINE_CAMPS_POINT, handleCampsPointLine],
    [LINE_TALISMANS_TASK, handleTalismansTaskLine],
    [LINE_RITUAL_BEGINS, handleRitualBeginsLine],
    [LINE_EYAT_SHAKE, handleEyatShakeLine],
    [LINE_EYAT_ATTALA, handleEyatAttalaLine],
    [LINE_EYAT_ZUMA, handleEyatZumaLine],
    [LINE_ECLIPSE_WARN, handleEclipseWarnLine],
    [LINE_CITY_INVITE, handleCityInviteLine],
    [LINE_INFUSED_BRIEF, handleInfusedBriefLine],
    [LINE_GATHER_TASK, handleGatherTaskLine],
    [LINE_FINISH_JESS, handleFinishJessLine],
    [LINE_FINISH_ATTALA, handleFinishAttalaLine],
    [LINE_FINISH_ZUMA, handleFinishZumaLine],
    [LINE_COMPLETE, handleCompleteLine],
  ]);

  /** Per-player owner-only quest spawns, keyed by role. */
  const trackedNpcs = new WeakMap();
  /** The running Eclipse meetings: player -> { scene, moon, zuma, proceed }. */
  const eclipseMeetings = new WeakMap();
  let quest;

  // ==========================================================================
  // State helpers
  // ==========================================================================

  function stageOf(player) {
    return quest.getStage(player);
  }

  function isActive(player) {
    const stage = stageOf(player);
    return stage >= STAGE_STARTED && stage < STAGE_COMPLETE;
  }

  function attributeMask(player, name) {
    return Number(player.getAttribute(name)) || 0;
  }

  function hasMaskBit(player, name, bit) {
    return (attributeMask(player, name) & bit) !== 0;
  }

  function addMaskBit(player, name, bit) {
    player.setAttribute(name, attributeMask(player, name) | bit);
  }

  function held(player, itemId, amount = 1) {
    return player.getInventory().getAmount(itemId) >= amount;
  }

  /** Carried, worn or banked: only a talisman the player no longer has is replaced. */
  function owns(player, itemId) {
    return api.core.Bank.owns(player, itemId);
  }

  /** All the talismans a hand-over line names, or none: without room the talk ends before the line says so. */
  function replaceTalismans(event, ids) {
    const { player } = event;
    const missing = ids.filter((id) => !owns(player, id));
    if (player.getInventory().getFreeSlots() < missing.length) {
      event.end = true;
      return;
    }
    for (const id of missing) player.getInventory().adds(id, 1);
  }

  function isQuestComplete(player, key) {
    const request = { player, key, complete: null };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  function meetsStartRequirements(player) {
    const skills = player.getSkillManager();
    if (!skills) return false;
    if (skills.getMaxLevel(Skill.SLAYER) < 48) return false;
    if (skills.getMaxLevel(Skill.HUNTER) < 20) return false;
    if (skills.getMaxLevel(Skill.FISHING) < 20) return false;
    if (skills.getMaxLevel(Skill.RUNECRAFTING) < 20) return false;
    if (skills.getMaxLevel(Skill.CONSTRUCTION) < 10) return false;
    return isQuestComplete(player, "twilights_promise");
  }

  function campMask(player) {
    return attributeMask(player, CAMPS_ATTRIBUTE);
  }

  function campsBuilt(player) {
    let count = 0;
    const mask = campMask(player);
    for (const site of CAMP_SITES) if ((mask & site.bit) !== 0) count++;
    return count;
  }

  function muralMask(player) {
    return attributeMask(player, MURALS_ATTRIBUTE);
  }

  function moonMask(player) {
    return attributeMask(player, MOONS_ATTRIBUTE);
  }

  function moonDead(player, bit) {
    return (moonMask(player) & bit) !== 0;
  }

  function allMoonsDead(player) {
    return (moonMask(player) & ALL_MOONS_MASK) === ALL_MOONS_MASK;
  }

  function trioMask(player) {
    return attributeMask(player, TRIO_ATTRIBUTE);
  }

  /** Sends the sibling varbits the cache reads for camps, murals and boss deaths. */
  function syncSiblingVarbits(player) {
    const sender = player.getPacketSender();
    sender.sendVarbit(MURALS_VARBIT, muralCount(player));
    CAMP_SITES.forEach((site, index) => {
      sender.sendVarbit(CAMP_VARBITS[index], (campMask(player) & site.bit) !== 0 ? 1 : 0);
    });
    // After the quest the MoonsOfPeril plugin owns the Moons' dead varbits (the Lunar Chest resets them).
    if (stageOf(player) < STAGE_COMPLETE) {
      sender.sendVarbit(BOSS_DEAD_VARBITS.blood, moonDead(player, MOON_BLOOD_BIT) ? 1 : 0);
      sender.sendVarbit(BOSS_DEAD_VARBITS.blue, moonDead(player, MOON_BLUE_BIT) ? 1 : 0);
      sender.sendVarbit(BOSS_DEAD_VARBITS.eclipse, moonDead(player, MOON_ECLIPSE_BIT) ? 1 : 0);
    }
    // Only pmoon_eyatlalli_postquest reads it (the quest's own Eyatlallis go by pmoon_quest): 1
    // once the quest is done shows her at the shrine, with Scoreboard. Every recording with it at
    // 1 has pmoon_quest 36 (rsprox 237/01104 at login, 234/03276).
    sender.sendVarbit(EYATLALLI_VIS_VARBIT, stageOf(player) >= STAGE_COMPLETE ? 1 : 0);
  }

  // ==========================================================================
  // NPC spawns
  // ==========================================================================

  function tracked(player) {
    let map = trackedNpcs.get(player);
    if (!map) {
      map = new Map();
      trackedNpcs.set(player, map);
    }
    return map;
  }

  function spawnTracked(player, key, definition) {
    const map = tracked(player);
    if (map.get(key)) return map.get(key);
    const npc = api.spawnNpc({ ...definition, owner: player, ownerOnly: true });
    if (npc) map.set(key, npc);
    return npc;
  }

  function removeTracked(player, key) {
    const map = trackedNpcs.get(player);
    const npc = map?.get(key);
    if (npc) {
      api.removeNpc(npc);
      map.delete(key);
    }
  }

  function removeAllTracked(player) {
    const map = trackedNpcs.get(player);
    if (!map) return;
    for (const npc of map.values()) api.removeNpc(npc);
    trackedNpcs.delete(player);
  }

  // ==========================================================================
  // Camp-phase caverns (instances)
  // ==========================================================================

  /** Stages 8-14: entering a cavern builds the player's own copy of it (rec 1693). */
  function inCampPhase(player) {
    const stage = stageOf(player);
    return stage >= STAGE_TRIO && stage < STAGE_TALISMANS;
  }

  function inBox([minX, maxX, minY, maxY, z], tile) {
    return tile.z === z && tile.x >= minX && tile.x <= maxX && tile.y >= minY && tile.y <= maxY;
  }

  function cavernAt(tile) {
    return CAVERNS.find((cavern) => cavern.boxes.some((box) => inBox(box, tile))) ?? null;
  }

  function cavernScene(player) {
    const scene = Scenes.get(player);
    return scene?.name?.startsWith(CAVERN_SCENE_PREFIX) ? scene : null;
  }

  /** The tile a location stands for: inside a cavern copy, the cavern's own tile. */
  function sourceTile(player, location) {
    if (!location) return location;
    const tile = { x: location.x, y: location.y, z: location.z };
    if (!cavernScene(player)) return tile;
    const at = Scenes.toSource(player, new Location(tile.x, tile.y, tile.z));
    return { x: at.getX(), y: at.getY(), z: at.getZ() };
  }

  /**
   * Moves the player within Neypotzli. In the camp phase a cavern destination opens a fresh copy
   * of that cavern, as each of rec 1693's tunnels sent rebuild_region; anywhere else (Cam Torum, the
   * long tunnels' far ends) leaves any copy for the real map.
   */
  function travelTo(player, tile) {
    const cavern = inCampPhase(player) ? cavernAt(tile) : null;
    if (cavern) {
      openCavern(player, cavern, tile);
      return;
    }
    if (cavernScene(player)) Scenes.end(player, false);
    player.moveTo(new Location(tile.x, tile.y, tile.z));
  }

  function openCavern(player, cavern, tile) {
    const [chunkX, chunkY] = cavern.sourceChunk;
    const minX = chunkX * 8, minY = chunkY * 8, size = cavern.size * 8;
    // The whole copy on every plane: only an entrance or a teleport leaves it.
    const bounds = [0, 1, 2, 3].map((z) => [minX, minX + size - 1, minY, minY + size - 1, z]);
    const scene = Scenes.open(player, CAVERN_SCENE_PREFIX + cavern.key, bounds, CAVERN_RULES, {
      instance: { sourceChunk: cavern.sourceChunk, size: cavern.size },
      at: [tile.x, tile.y, tile.z],
      exit: [cavern.exit.x, cavern.exit.y, cavern.exit.z],
    });
    populateCavern(player, scene, cavern);
    return scene;
  }

  /** The cavern's own NPCs, the quest's trio and the camp-phase locs, in the copy. */
  function populateCavern(player, scene, cavern) {
    cavern.spawns ??= NPC_SPAWN_ROWS.filter((row) => (!cavern.npcIds || cavern.npcIds.includes(row.id))
      && cavern.boxes.some((box) => inBox(box, { x: row.x, y: row.y, z: row.level ?? 0 })));
    for (const row of cavern.spawns) {
      spawnCavernNpc(player, scene, row.id, { x: row.x, y: row.y, z: row.level ?? 0 }, row.wanderRadius ?? 0);
    }
    if (cavern.key === "antechamber") {
      placeTrio(player, scene);
      if (stageOf(player) < STAGE_CAMPS_DONE && campsBuilt(player) < CAMP_SITES.length) {
        for (const [id, x, y] of CAMP_SUPPLIES_LOCS) Scenes.loc(scene, { id, x, y, z: 1 });
      }
    }
    const site = cavern.camp;
    if (site && (campMask(player) & site.bit) === 0) {
      for (const [x, y] of site.cleared) clearTemplateLoc(scene, [x, y, site.z]);
      scene.campSpot = Scenes.loc(scene, { id: CAMP_SPOT_OBJECT_ID, x: site.spot[0], y: site.spot[1], z: site.z });
      scene.campRange = Scenes.loc(scene, { id: CAMP_RANGE_NOT_BUILT_OBJECT_ID, x: site.x, y: site.y, z: site.z, face: site.face });
    }
  }

  /**
   * Attala and Zuma in the antechamber's copy (rec 1693): at their murals (tick 1215), Attala by
   * Zuma once she has walked over to him, and both by Jessamine's mural once they have walked there
   * (every copy from tick 1392 on).
   */
  function placeTrio(player, scene) {
    const atJessamine = stageOf(player) >= STAGE_CAMPS || muralCount(player) >= 2;
    const attalaWalked = !atJessamine && muralCount(player) >= 1;
    const attalaTile = atJessamine ? NEY_ATTALA_CAMPS_TILE : attalaWalked ? ATTALA_BY_ZUMA_TILE : NEY_ATTALA_TILE;
    const zumaTile = atJessamine ? NEY_ZUMA_CAMPS_TILE : NEY_ZUMA_TILE;
    const attalaFace = atJessamine ? NEY_TRIO_FACE : attalaWalked ? [NEY_ZUMA_TILE.x, NEY_ZUMA_TILE.y] : [NEY_ATTALA_TILE.x - 1, NEY_ATTALA_TILE.y];
    const zumaFace = atJessamine ? NEY_TRIO_FACE : [NEY_ZUMA_TILE.x + 1, NEY_ZUMA_TILE.y];
    scene.attala = Scenes.actor(scene, ATTALA_NPC_ID, [attalaTile.x, attalaTile.y, attalaTile.z], attalaFace);
    // Whether this copy's Attala has left her mural: the walk belongs to the copy, not the save, so a
    // murals talk closed before her line still walks her when the line plays again.
    scene.attalaWalked = atJessamine || attalaWalked;
    scene.zuma = Scenes.actor(scene, ZUMA_NEY_RAW_NPC_ID, [zumaTile.x, zumaTile.y, zumaTile.z], zumaFace);
  }

  /**
   * An owner-only copy of a map spawn. Ours: one killed in the copy stays dead until the next copy
   * (the copy goes when the player leaves); live's respawn timing in an instance is not captured.
   */
  function spawnCavernNpc(player, scene, id, tile, wanderRadius) {
    const at = Scenes.tileFor(scene, [tile.x, tile.y, tile.z]);
    const npc = api.spawnNpc({ id, x: at.getX(), y: at.getY(), z: at.getZ(), owner: player, ownerOnly: true, wanderRadius });
    if (!npc) return;
    npc.__skipDefaultRespawn = true;
    scene.area?.add(npc);
    scene.actors.push(npc);
  }

  /** Removes the copied map's shape-10 loc on a tile (rec 1693's loc_del for a camp not built yet). */
  function clearTemplateLoc(scene, tile) {
    const at = Scenes.tileFor(scene, tile);
    for (const object of scene.area?.getTemplateObjects?.(at) ?? []) {
      if (object.getType() === 10) ObjectManager.deregister(object, true);
    }
  }

  /** Back into the copy a player logged out of (saved at its landing), once the login is done. */
  function reopenCavern(player) {
    if (!inCampPhase(player)) return;
    // A tick on, after the scene recovery has put a player saved inside a copy back on its landing.
    Scenes.later(player, 1, () => {
      if (!player.isRegistered() || cavernScene(player) || !inCampPhase(player)) return;
      const location = player.getLocation();
      const tile = { x: location.getX(), y: location.getY(), z: location.getZ() };
      const cavern = cavernAt(tile);
      if (cavern) openCavern(player, cavern, tile);
    });
  }

  /**
   * Reconciles the per-player quest NPCs with the stage. The Cam Torum trio
   * (Jessamine, Nahta, the blacksmith, the static Eyatlalli) already exist in
   * npc-spawns.json; only the copies the world lacks are owner-only spawns.
   */
  function syncNpcs(player) {
    if (!player) return;
    const stage = stageOf(player);
    const wanted = new Set();
    if (stage <= STAGE_NAGUA_KILLED) {
      wanted.add("surface-attala");
      wanted.add("surface-zuma");
    }
    // Rec 1693 ticks 1188-1190: 12863 shows Jessamine up to stage 7; 13364/13368 show Zuma and
    // Attala beside her from stage 5 to 7.
    if (stage <= STAGE_IN_NEY) wanted.add("city-jessamine");
    if (stage >= STAGE_CITY_OPEN && stage <= STAGE_IN_NEY) {
      wanted.add("city-attala");
      wanted.add("city-zuma");
    }
    // At the murals until the trio walks to Jessamine (stage 10 on), by her mural after.
    const trioMoved = stage >= STAGE_CAMPS;
    if (stage >= STAGE_IN_NEY) {
      wanted.add(trioMoved ? "ney-attala-camps" : "ney-attala");
      wanted.add(trioMoved ? "ney-zuma-camps" : "ney-zuma");
    }
    // 12867 shows from stage 20, and not at all once the quest is done.
    if (stage >= STAGE_EYAT_FOUND && stage < STAGE_COMPLETE) wanted.add("eyatlalli");
    if (stage === STAGE_STARTED) wanted.add("nagua");

    const map = tracked(player);
    // The Locate scene's Eyatlalli goes with her own leaving animation, the glyph on its own timer.
    for (const key of [...map.keys()]) if (!wanted.has(key) && key !== LOCATE_NPC_KEY && key !== GLYPH_KEY) removeTracked(player, key);

    if (wanted.has("surface-attala")) {
      spawnTracked(player, "surface-attala", { id: ATTALA_NPC_ID, ...SURFACE_ATTALA_TILE, wanderRadius: 0 });
    }
    if (wanted.has("surface-zuma")) {
      spawnTracked(player, "surface-zuma", { id: ZUMA_SURFACE_RAW_NPC_ID, ...SURFACE_ZUMA_TILE, wanderRadius: 0 });
    }
    if (wanted.has("city-jessamine")) {
      spawnTracked(player, "city-jessamine", { id: JESSAMINE_CITY_NPC_ID, ...CITY_JESSAMINE_TILE, wanderRadius: 0 });
    }
    if (wanted.has("city-attala")) {
      spawnTracked(player, "city-attala", { id: CITY_ATTALA_RAW_NPC_ID, ...CITY_ATTALA_TILE, wanderRadius: 0 });
    }
    if (wanted.has("city-zuma")) {
      spawnTracked(player, "city-zuma", { id: CITY_ZUMA_RAW_NPC_ID, ...CITY_ZUMA_TILE, wanderRadius: 0 });
    }
    if (wanted.has("ney-attala")) {
      spawnTracked(player, "ney-attala", { id: ATTALA_NPC_ID, ...NEY_ATTALA_TILE, wanderRadius: 0 });
    }
    if (wanted.has("ney-zuma")) {
      spawnTracked(player, "ney-zuma", { id: ZUMA_NEY_RAW_NPC_ID, ...NEY_ZUMA_TILE, wanderRadius: 0 });
    }
    if (wanted.has("ney-attala-camps")) {
      faceTrio(spawnTracked(player, "ney-attala-camps", { id: ATTALA_NPC_ID, ...NEY_ATTALA_CAMPS_TILE, wanderRadius: 0 }));
    }
    if (wanted.has("ney-zuma-camps")) {
      faceTrio(spawnTracked(player, "ney-zuma-camps", { id: ZUMA_NEY_RAW_NPC_ID, ...NEY_ZUMA_CAMPS_TILE, wanderRadius: 0 }));
    }
    if (wanted.has("eyatlalli")) {
      spawnTracked(player, "eyatlalli", { id: EYATLALLI_NEY_RAW_NPC_ID, ...EYATLALLI_TILE, wanderRadius: 0 });
    }
    if (wanted.has("nagua")) {
      spawnTracked(player, "nagua", { id: SULPHUR_NAGUA_NPC_ID, ...NAGUA_TILE, wanderRadius: 0 });
    }
  }

  function faceTrio(npc) {
    if (npc) npc.setPositionToFace(new Location(NEY_TRIO_FACE[0], NEY_TRIO_FACE[1], 1));
  }

  // ==========================================================================
  // Variant selection
  // ==========================================================================

  function selectVariant({ npcId, player }) {
    if (!player) return null;
    if (quest.isComplete(player)) return selectPostQuestVariant(npcId, player);
    if (ATTALA_NPC_IDS.has(npcId)) return selectAttalaVariant(player);
    if (ZUMA_NPC_IDS.has(npcId)) return selectZumaVariant(player);
    if (JESSAMINE_NPC_IDS.has(npcId)) return selectJessamineVariant(player);
    if (EYATLALLI_NPC_IDS.has(npcId)) return selectEyatlalliVariant(player);
    if (npcId === NAHTA_NPC_ID) return selectNahtaVariant(player);
    if (npcId === BLACKSMITH_NPC_ID) return selectBlacksmithVariant(player);
    return null;
  }

  function selectPostQuestVariant(npcId, player) {
    if (ATTALA_NPC_IDS.has(npcId)) return V_POST_ATTALA;
    if (ZUMA_NPC_IDS.has(npcId)) return V_POST_ZUMA;
    if (JESSAMINE_NPC_IDS.has(npcId)) {
      // The Final Dawn (which requires this quest) has a one-time Jessamine greeting that
      // must play before this ordinary post-quest talk; its plugin answers whether it is due.
      const request = { player, outstanding: false };
      api.emitCustomEvent("final-dawn:jessamine-outstanding", request);
      if (request.outstanding) return null;
      return V_POST_JESS;
    }
    if (EYATLALLI_NPC_IDS.has(npcId)) return V_POST_EYAT;
    return null;
  }

  function selectAttalaVariant(player) {
    const stage = stageOf(player);
    if (stage < STAGE_STARTED) return V_START;
    if (stage < STAGE_NAGUA_KILLED) return V_START_AGAIN;
    if (stage < STAGE_CITY_OPEN) return V_RETURN_ATTALA;
    if (stage < STAGE_IN_NEY) return V_CAM_ATTALA;
    if (stage < STAGE_CAMPS) return V_TRIO_ATTALA;
    if (stage <= STAGE_CAMPS_DONE - 1) return V_CAMPS_REMIND_AZ;
    if (stage <= STAGE_CAMPS_DONE + 2) return V_CAMPS_DONE;
    if (stage <= STAGE_ENCHANTED) return V_ATTALA_BEFORE_TALISMANS;
    if (stage === STAGE_INFUSED) return V_ATTALA_INFUSED;
    if (stage <= STAGE_GATHER - 1) return V_ATTALA_INFUSED_AGAIN;
    if (stage <= STAGE_RITUAL - 1) return V_MEET_EYAT;
    if (!allMoonsDead(player)) return V_MOONS_ATTALA;
    return V_FIN_ATTALA;
  }

  function selectZumaVariant(player) {
    const stage = stageOf(player);
    if (stage < STAGE_STARTED) return V_START;
    if (stage < STAGE_NAGUA_KILLED) return V_START_AGAIN;
    if (stage < STAGE_CITY_OPEN) return V_RETURN_ATTALA;
    if (stage < STAGE_IN_NEY) return V_CAM_ZUMA;
    if (stage < STAGE_CAMPS) {
      return hasMaskBit(player, MURALS_ATTRIBUTE, MURAL_BIT_ATTALA) ? V_TRIO_ZUMA : V_TRIO_ZUMA_BEFORE;
    }
    if (stage <= STAGE_CAMPS_DONE - 1) return V_CAMPS_REMIND_AZ;
    if (stage <= STAGE_CAMPS_DONE + 2) return V_CAMPS_DONE;
    if (stage <= STAGE_ENCHANTED) return V_ZUMA_BEFORE_TALISMANS;
    if (stage <= STAGE_LOCATE) return V_ZUMA_AFTER_ATTALA;
    if (stage <= STAGE_RITUAL - 1) return V_MEET_EYAT;
    if (!allMoonsDead(player)) return null; // no stage-appropriate variant; standard page
    return hasMaskBit(player, TRIO_ATTRIBUTE, TRIO_BIT_ZUMA) ? V_FIN_ZUMA_AGAIN : V_FIN_ZUMA;
  }

  function selectJessamineVariant(player) {
    const stage = stageOf(player);
    if (stage < STAGE_IN_CITY) return null;
    if (stage === STAGE_IN_CITY) return V_CAM_JESS;
    if (stage === STAGE_IN_NEY && !inAntechamber(player)) return V_CAM_JESS_AGAIN;
    if (stage < STAGE_CAMPS) {
      return hasMaskBit(player, MURALS_ATTRIBUTE, MURAL_BIT_ATTALA) ? V_TRIO_JESS : V_TRIO_JESS_BEFORE;
    }
    if (stage <= STAGE_CAMPS_DONE - 1) return V_CAMPS_REMIND_JESS;
    if (stage <= STAGE_CAMPS_DONE + 2) return V_CAMPS_DONE;
    if (stage <= STAGE_ENCHANTED) return V_JESS_BEFORE_TALISMANS;
    if (stage <= STAGE_LOCATE) return V_JESS_AFTER_ATTALA;
    if (stage <= STAGE_RITUAL - 1) return V_MEET_EYAT;
    if (!allMoonsDead(player)) return V_MOONS_JESS;
    return V_FIN_JESS;
  }

  function selectEyatlalliVariant(player) {
    const stage = stageOf(player);
    // During the Locate scene she is the summoned model: talking again replays the same
    // conversation, so finishing it still runs the disappear action and reaches stage 19 (#8559).
    if (stage === STAGE_LOCATE) return V_LOCATE;
    if (stage < STAGE_EYAT_FOUND) return null;
    if (stage < STAGE_GATHER) return V_EYAT_AGAIN;
    // Each placement takes its own item (rec 1693). Talk-to resumes 24-27 itself (talkEyatlalli);
    // these variants still answer other ways in, and their lost-item lines.
    if (stage === STAGE_GATHER) return hasAllRitualItems(player) ? V_EYAT_ITEMS : V_EYAT_AGAIN;
    if (stage === STAGE_GATHER + 1) return V_EYAT_AFTER_SCALES;
    if (stage === STAGE_GATHER + 2) return V_EYAT_AFTER_TAIL;
    if (!allMoonsDead(player)) return V_EYAT_AFTER_PASTE;
    return (trioMask(player) & FINISH_TRIO_MASK) === FINISH_TRIO_MASK ? V_FIN_EYAT : V_EYAT_AFTER_PASTE;
  }

  function selectNahtaVariant(player) {
    const stage = stageOf(player);
    if (stage < STAGE_TALISMANS) return null;
    if (stage === STAGE_TALISMANS) return V_NAHTA;
    if (stage === STAGE_ENCHANTED && lostEnchantedCount(player) > 0) return V_NAHTA_RECLAIM;
    if (stage < STAGE_COMPLETE) return V_NAHTA_ITEM_AGAIN;
    return null;
  }

  function selectBlacksmithVariant(player) {
    const stage = stageOf(player);
    if (stage < STAGE_ENCHANTED) return null;
    if (stage === STAGE_ENCHANTED) return V_BLACKSMITH;
    if (stage >= STAGE_INFUSED && stage < STAGE_EYAT_FOUND && lostInfusedCount(player) > 0) return V_BLACKSMITH_RECLAIM;
    if (stage === STAGE_INFUSED) return V_BLACKSMITH_ITEM_AGAIN;
    return null;
  }

  function hasAllRitualItems(player) {
    return (
      held(player, BREAM_SCALES_ITEM_ID) &&
      held(player, MOSS_LIZARD_TAIL_ITEM_ID) &&
      held(player, MOONLIGHT_GRUB_PASTE_ITEM_ID)
    );
  }

  /** The Neypotzli antechamber (region 5782), for players who teleport in early. */
  function inAntechamber(player) {
    const location = player.getLocation?.();
    return (
      !!location &&
      location.getZ() === 1 &&
      location.getX() >= 1408 &&
      location.getX() <= 1471 &&
      location.getY() >= 9600 &&
      location.getY() <= 9663
    );
  }

  // ==========================================================================
  // Conditions
  // ==========================================================================

  function answerCondition(event) {
    const { stepId, player } = event;
    if (!player || !QUEST_CONDITION_IDS.has(stepId)) return null;
    switch (stepId) {
      case CONDITION_NOT_REQUIREMENTS:
        return !meetsStartRequirements(player);
      case CONDITION_REQUIREMENTS:
        return meetsStartRequirements(player);
      case CONDITION_NAGUA_PRIMARY:
        return true;
      case CONDITION_NAGUA_ASSIST:
      case CONDITION_NAGUA_SMALL:
        return false;
      case CONDITION_NO_GARDEN:
        return !isQuestComplete(player, "the_garden_of_death");
      case CONDITION_GARDEN:
        return isQuestComplete(player, "the_garden_of_death");
      case CONDITION_CRATE_NO_SPACE:
        return crateSpaceNeeded(player) > player.getInventory().getFreeSlots();
      case CONDITION_CRATE_SOME:
        return held(player, BUILDING_SUPPLIES_ITEM_ID);
      case CONDITION_CRATE_ONE:
        return player.getInventory().getAmount(BUILDING_SUPPLIES_ITEM_ID) === 1;
      case CONDITION_CRATE_TWO:
        return player.getInventory().getAmount(BUILDING_SUPPLIES_ITEM_ID) === 2;
      case CONDITION_CRATE_THREE:
        return player.getInventory().getAmount(BUILDING_SUPPLIES_ITEM_ID) >= 3;
      case CONDITION_CRATE_NO_HAMMER_SAW:
        return !held(player, HAMMER_ITEM_ID) && !held(player, SAW_ITEM_ID);
      case CONDITION_CRATE_HAMMER_NO_SAW:
        return held(player, HAMMER_ITEM_ID) && !held(player, SAW_ITEM_ID);
      case CONDITION_HANDOUT_NO_SPACE:
        return player.getInventory().getFreeSlots() < 2;
      case CONDITION_NO_WATER_TALISMAN:
        return !held(player, WATER_TALISMAN_ITEM_ID);
      case CONDITION_LOST_TALISMAN:
        return !held(player, WATER_TALISMAN_ITEM_ID) || !held(player, EARTH_TALISMAN_ITEM_ID);
      case CONDITION_LOST_ONE:
        return lostEnchantedCount(player) === 1;
      case CONDITION_LOST_ONE_NO_SPACE:
      case CONDITION_SMITH_LOST_ONE_NO_SPACE:
        return player.getInventory().getFreeSlots() === 0;
      case CONDITION_LOST_BOTH_NO_SPACE:
      case CONDITION_SMITH_LOST_BOTH_NO_SPACE:
        return player.getInventory().getFreeSlots() < 2;
      case CONDITION_LOST_EARTH:
        return !owns(player, ENCHANTED_EARTH_TALISMAN_ITEM_ID);
      case CONDITION_LOST_WATER:
        return !owns(player, ENCHANTED_WATER_TALISMAN_ITEM_ID);
      case CONDITION_LOST_BOTH:
        return lostEnchantedCount(player) === 2;
      case CONDITION_SMITH_NO_TALISMANS:
        return !held(player, ENCHANTED_WATER_TALISMAN_ITEM_ID) || !held(player, ENCHANTED_EARTH_TALISMAN_ITEM_ID);
      case CONDITION_SMITH_LOST_ONE:
        return lostInfusedCount(player) === 1;
      case CONDITION_SMITH_LOST_EARTH:
        return !owns(player, INFUSED_EARTH_TALISMAN_ITEM_ID);
      case CONDITION_SMITH_LOST_WATER:
        return !owns(player, INFUSED_WATER_TALISMAN_ITEM_ID);
      case CONDITION_SMITH_LOST_BOTH:
        return lostInfusedCount(player) === 2;
      case CONDITION_ONE_SMALL_FAVOUR:
        return isQuestComplete(player, "one_small_favour");
      case CONDITION_ALL_MOONS_BLUE:
      case CONDITION_ALL_MOONS_BLOOD:
      case CONDITION_ALL_MOONS_ECLIPSE:
        return allMoonsDead(player);
      case CONDITION_LOST_TAIL:
        return !held(player, MOSS_LIZARD_TAIL_ITEM_ID);
      case CONDITION_LOST_PASTE:
        return !held(player, MOONLIGHT_GRUB_PASTE_ITEM_ID);
      default:
        return null;
    }
  }

  function lostEnchantedCount(player) {
    let lost = 0;
    if (!owns(player, ENCHANTED_WATER_TALISMAN_ITEM_ID)) lost++;
    if (!owns(player, ENCHANTED_EARTH_TALISMAN_ITEM_ID)) lost++;
    return lost;
  }

  function lostInfusedCount(player) {
    let lost = 0;
    if (!owns(player, INFUSED_WATER_TALISMAN_ITEM_ID)) lost++;
    if (!owns(player, INFUSED_EARTH_TALISMAN_ITEM_ID)) lost++;
    return lost;
  }

  /** Supplies and tools the crate would hand over right now. */
  function crateSpaceNeeded(player) {
    let needed = Math.min(3 - campsBuilt(player), 3);
    if (!held(player, HAMMER_ITEM_ID)) needed++;
    if (!held(player, SAW_ITEM_ID)) needed++;
    return needed;
  }

  // ==========================================================================
  // Start hook, actions and lines
  // ==========================================================================

  /**
   * The builders' own page has only their before- and after-quest talk; during the quest they say
   * the quest page's lines. Before stage 5 the gate pair's own page is the same conversation.
   */
  function talkBuilder({ player, npcId, npc }) {
    if (!player) return false;
    if (npcId !== GATE_BUILDERS_NPC_ID && npcId !== NEY_BUILDERS_NPC_ID) return false;
    const variant = quest.isComplete(player) ? postQuestBuildersVariant(player)
      : npcId === GATE_BUILDERS_NPC_ID ? gateBuildersVariant(player) : neypotzliBuildersVariant(player);
    if (!variant) return false;
    const page = typeof variant === "object" ? variant.page : PAGE;
    const slug = typeof variant === "object" ? variant.variant : variant;
    return startTranscript(api, player, npcId, page, slug, undefined, npc);
  }

  /** After Perilous Moons the builders use their own page; the first talk after The Final Dawn is the one-time commotion variant. */
  function postQuestBuildersVariant(player) {
    if (isQuestComplete(player, "the_final_dawn") && player.getAttribute(BUILDERS_FINAL_DAWN_ATTRIBUTE) !== true) {
      player.setAttribute(BUILDERS_FINAL_DAWN_ATTRIBUTE, true);
      return { page: BUILDERS_PAGE, variant: V_BUILDERS_ONE_TIME_FINAL_DAWN };
    }
    return { page: BUILDERS_PAGE, variant: V_BUILDERS_AFTER };
  }

  /**
   * The quest's Zumas (13363-13365) show as 12860, which the generated dialogue index does not list
   * (it has him as 13347 only), so by name they reach his own page and never the quest's variants.
   */
  function talkZuma({ player, npcId, npc }) {
    if (!player || npcId !== ZUMA_NPC_ID) return false;
    const variant = quest.isComplete(player) ? V_POST_ZUMA : selectZumaVariant(player);
    if (!variant) return false;
    return startTranscript(api, player, npcId, PAGE, variant, undefined, npc);
  }

  /**
   * The ritual talk left part-way (stages 24-27): the after-scales/-tail/-paste variants end in a
   * "same as above" jump that lands on the options menu, so the remaining items could never be
   * placed nor the glyph line reached. Live does it all in one talk (rec 1693 ticks 2237-2256); a
   * resumed talk plays that talk from the step the stage stopped at. Ours: the resume point (no
   * recording leaves the talk part-way). Without the next item, the variant's lost-item line plays.
   */
  function talkEyatlalli({ player, npcId, npc }) {
    if (!player || !EYATLALLI_NPC_IDS.has(npcId)) return false;
    const from = ritualResumeLine(player);
    if (!from) return false;
    const select = (steps) => {
      const at = steps.findIndex((step) => step.type === "line" && step.text === from);
      return at < 0 ? [] : steps.slice(at);
    };
    return startTranscript(api, player, npcId, PAGE, V_EYAT_ITEMS, select, npc);
  }

  function ritualResumeLine(player) {
    const stage = stageOf(player);
    if (stage === STAGE_GATHER + 1) return held(player, MOSS_LIZARD_TAIL_ITEM_ID) ? LINE_PLACE_TAIL : null;
    if (stage === STAGE_GATHER + 2) return held(player, MOONLIGHT_GRUB_PASTE_ITEM_ID) ? LINE_PLACE_PASTE : null;
    // 26: the paste placed, the ritual not yet started (its line starts it); 27: before the glyph line.
    if (stage === STAGE_RITUAL - 1 || stage === STAGE_RITUAL) return LINE_RITUAL_BEGINS;
    return null;
  }

  function gateBuildersVariant(player) {
    if (stageOf(player) !== STAGE_CITY_OPEN) return null;
    if (player.getAttribute(GATE_BUILDERS_ATTRIBUTE) === true) return V_GATE_BUILDERS_AGAIN;
    player.setAttribute(GATE_BUILDERS_ATTRIBUTE, true);
    return V_GATE_BUILDERS_AFTER;
  }

  function neypotzliBuildersVariant(player) {
    const stage = stageOf(player);
    if (stage < STAGE_TRIO || stage >= STAGE_COMPLETE) return null;
    if (stage < STAGE_CAMPS_DONE) return V_NEY_BUILDERS;
    if (stage < STAGE_RITUAL) return V_NEY_BUILDERS_CAMPS;
    if (!allMoonsDead(player)) return V_NEY_BUILDERS_MOONS;
    return hasMaskBit(player, TRIO_ATTRIBUTE, TRIO_BIT_ZUMA) ? V_FIN_BUILDERS_AGAIN : V_FIN_ZUMA;
  }

  function handleStartHook({ player, npcId, hook }) {
    if (hook !== START_HOOK || !player) return;
    if (!ATTALA_NPC_IDS.has(npcId) && !ZUMA_NPC_IDS.has(npcId)) return;
    if (stageOf(player) !== 0) return;
    player.setAttribute(STAGE_SCHEMA_ATTRIBUTE, STAGE_SCHEMA_VERSION);
    quest.setStage(player, STAGE_STARTED);
    syncNpcs(player);
  }

  function handleAction(event) {
    const { player, stepId, kind } = event;
    if (!player || !stepId) return;
    const message = kind === "message";
    switch (stepId) {
      case ACTION_ZUMA_DEPARTS:
        event.handled = true;
        if (stageOf(player) === STAGE_NAGUA_KILLED) event.wait = (resume) => playZumaDeparts(player, resume);
        return;
      case ACTION_ATTALA_WALKS:
        // Rec 1693 plays the walk at the "fool priest" line itself (handleMuralsAttalaLine).
        event.handled = true;
        return;
      case ACTION_TRIO_WALKS:
        event.handled = true;
        playTrioWalk(player);
        return;
      case ACTION_SMITH_CUTSCENE:
        event.handled = true;
        if (stageOf(player) === STAGE_ENCHANTED && !Scenes.get(player)) event.wait = (resume) => playSmithCutscene(player, resume);
        return;
      case ACTION_EYAT_GLYPH:
        event.handled = true;
        drawGlyph(player);
        return;
      case ACTION_CUTSCENE_APPROACH:
        event.handled = true;
        return;
      case ACTION_SCREEN_SHAKES:
        event.handled = true;
        if (stageOf(player) === STAGE_LOCATE) {
          shakeCamera(player);
          player.getPacketSender().sendSoundEffect(LOCATE_SHAKE_SOUND, LOCATE_SHAKE_SOUND_LOOPS, 0);
        }
        return;
      case ACTION_EYAT_APPEARS:
        event.handled = true;
        trackedNpcs.get(player)?.get("eyatlalli")?.performAnimation(new Animation(EYATLALLI_APPEAR_ANIMATION));
        return;
      case ACTION_CUTSCENE_ATTACK:
        event.handled = true;
        if (eclipseMeetings.get(player)?.scene) event.wait = (resume) => playEclipseStrike(player, resume);
        return;
      case ACTION_CUTSCENE_LEAVE:
        event.handled = true;
        leaveEclipseMeeting(player);
        return;
      case ACTION_EYAT_DISAPPEARS:
        event.handled = true;
        if (stageOf(player) === STAGE_LOCATE) quest.setStage(player, STAGE_EYAT_FOUND);
        dismissLocateEyatlalli(player);
        syncNpcs(player);
        syncSiblingVarbits(player);
        return;
      case ACTION_CRATE_RECEIVE_THREE:
        event.handled = true;
        giveCrateSupplies(player, Math.min(3 - campsBuilt(player), 3), true);
        return;
      case ACTION_CRATE_RECEIVE_TWO:
        event.handled = true;
        giveCrateSupplies(player, Math.min(3 - campsBuilt(player), 2), true);
        return;
      case ACTION_CRATE_RECEIVE_ONE:
        event.handled = true;
        giveCrateSupplies(player, Math.min(3 - campsBuilt(player), 1), true);
        return;
      case ACTION_CRATE_TOOLS:
      case ACTION_CRATE_TOOLS_2:
        event.handled = true;
        giveToolIfMissing(player, HAMMER_ITEM_ID);
        giveToolIfMissing(player, SAW_ITEM_ID);
        return;
      case MESSAGE_SHOW_TALISMANS:
        // Rec 1693 tick 1660: both talismans in the box, water then earth.
        event.box = { items: [WATER_TALISMAN_ITEM_ID, EARTH_TALISMAN_ITEM_ID] };
        return;
      case MESSAGE_GIVE_TALISMANS:
        if (stageOf(player) >= STAGE_CAMPS_DONE && stageOf(player) < STAGE_TALISMANS && player.getInventory().getFreeSlots() >= 2) {
          player.getInventory().adds(WATER_TALISMAN_ITEM_ID, 1);
          player.getInventory().adds(EARTH_TALISMAN_ITEM_ID, 1);
          quest.setStage(player, STAGE_TALISMANS);
          // Rec 1693 tick 1663.
          event.box = { items: [WATER_TALISMAN_ITEM_ID, EARTH_TALISMAN_ITEM_ID] };
        }
        return;
      case MESSAGE_NAHTA_CAST:
        if (stageOf(player) === STAGE_TALISMANS) {
          player.getInventory().deleteNumber(WATER_TALISMAN_ITEM_ID, 1);
          player.getInventory().deleteNumber(EARTH_TALISMAN_ITEM_ID, 1);
          player.getInventory().adds(ENCHANTED_WATER_TALISMAN_ITEM_ID, 1);
          player.getInventory().adds(ENCHANTED_EARTH_TALISMAN_ITEM_ID, 1);
          quest.setStage(player, STAGE_ENCHANTED);
        }
        return;
      case MESSAGE_NAHTA_EARTH:
        return replaceTalismans(event, [ENCHANTED_EARTH_TALISMAN_ITEM_ID]);
      case MESSAGE_NAHTA_WATER:
        return replaceTalismans(event, [ENCHANTED_WATER_TALISMAN_ITEM_ID]);
      case MESSAGE_NAHTA_BOTH:
        return replaceTalismans(event, [ENCHANTED_EARTH_TALISMAN_ITEM_ID, ENCHANTED_WATER_TALISMAN_ITEM_ID]);
      case MESSAGE_SMITH_BACK:
        if (stageOf(player) === STAGE_ENCHANTED) {
          player.getInventory().deleteNumber(ENCHANTED_WATER_TALISMAN_ITEM_ID, 1);
          player.getInventory().deleteNumber(ENCHANTED_EARTH_TALISMAN_ITEM_ID, 1);
          player.getInventory().adds(INFUSED_WATER_TALISMAN_ITEM_ID, 1);
          player.getInventory().adds(INFUSED_EARTH_TALISMAN_ITEM_ID, 1);
          quest.setStage(player, STAGE_INFUSED);
          // Rec 1693 tick 1804: the infused earth talisman, then the water one.
          event.box = { items: [INFUSED_EARTH_TALISMAN_ITEM_ID, INFUSED_WATER_TALISMAN_ITEM_ID] };
        }
        return;
      case MESSAGE_SMITH_EARTH:
        return replaceTalismans(event, [INFUSED_EARTH_TALISMAN_ITEM_ID]);
      case MESSAGE_SMITH_WATER:
        return replaceTalismans(event, [INFUSED_WATER_TALISMAN_ITEM_ID]);
      case MESSAGE_SMITH_BOTH:
        return replaceTalismans(event, [INFUSED_EARTH_TALISMAN_ITEM_ID, INFUSED_WATER_TALISMAN_ITEM_ID]);
      case MESSAGE_PLACE_SCALES:
        placeRitualItem(event, STAGE_GATHER, BREAM_SCALES_ITEM_ID);
        return;
      case MESSAGE_PLACE_TAIL:
        placeRitualItem(event, STAGE_GATHER + 1, MOSS_LIZARD_TAIL_ITEM_ID);
        return;
      case MESSAGE_PLACE_PASTE:
        if (placeRitualItem(event, STAGE_GATHER + 2, MOONLIGHT_GRUB_PASTE_ITEM_ID)) {
          // Rec 1693 ticks 2242-2246: the continue starts the ritual; its line comes four ticks on.
          event.box.pauseTicks = RITUAL_LINE_TICKS;
          event.after = () => startRitual(player);
        }
        return;
      case MESSAGE_CRATE_NO_SPACE: {
        // The Wiki's line lists every number it can say, "[one/two/three/four/five] free space[s]", and a plain message step
        // sends its own text: the line goes out from here. The number is all the free spaces the crates' contents take, the plain
        // reading of "you need"; no recording has the line with some room left.
        event.handled = true;
        const needed = crateSpaceNeeded(player);
        const spaces = `${["one", "two", "three", "four", "five"][needed - 1]} free ${needed === 1 ? "space" : "spaces"}`;
        player.sendMessage(`You don't have enough room to take everything you need from the crates. You need ${spaces}.`);
        return;
      }
      case MESSAGE_CRATE_TAKE:
      case MESSAGE_CRATE_TAKE_2:
      case MESSAGE_CRATE_TAKE_3:
      case MESSAGE_CRATE_TAKE_4:
      case MESSAGE_CRATE_TAKE_5:
      case MESSAGE_CRATE_TAKE_6:
      case MESSAGE_CRATE_TAKE_7:
      case MESSAGE_REQUIREMENTS:
      case MESSAGE_NAHTA_SHOW:
        return;
      default:
        if (message) return;
        return;
    }
  }

  /**
   * Rec 1693 ticks 2237-2241: each placement takes that one item, plays the placing animation and
   * sound, steps the stage (24, 25, 26) and shows the item's box. True when it was placed.
   */
  function placeRitualItem(event, stage, itemId) {
    const { player } = event;
    if (stageOf(player) !== stage || !held(player, itemId)) return false;
    player.getInventory().deleteNumber(itemId, 1);
    quest.setStage(player, stage + 1);
    player.performAnimation(new Animation(RITUAL_PLACE_ANIMATION));
    player.getPacketSender().sendSoundEffect(RITUAL_PLACE_SOUND, 1, 0);
    event.box = { items: [itemId] };
    return true;
  }

  /** Rec 1693 ticks 2242-2246: stage 27, the Monolith stirs, the ground shakes, then settles. */
  function startRitual(player) {
    if (stageOf(player) !== STAGE_RITUAL - 1) return;
    quest.setStage(player, STAGE_RITUAL);
    playRitualStirs(player);
  }

  function playRitualStirs(player) {
    const monolith = api.core.MapObjects.get(MONOLITH_OBJECT_ID, new Location(MONOLITH_TILE.x, MONOLITH_TILE.y, MONOLITH_TILE.z));
    const sender = player.getPacketSender();
    if (monolith) sender.sendObjectAnimation(monolith, new Animation(RITUAL_MONOLITH_ANIMATIONS[0]));
    shakeCamera(player);
    sender.sendSoundEffect(LOCATE_SHAKE_SOUND, LOCATE_SHAKE_SOUND_LOOPS, 0);
    Scenes.later(player, 3, () => {
      if (monolith) player.getPacketSender().sendObjectAnimation(monolith, new Animation(RITUAL_MONOLITH_ANIMATIONS[1]));
    });
  }

  /**
   * Rec 1693 ticks 2256-2265: Eyatlalli casts and her glyph rises on the player's tile, sinks eight
   * ticks on and is gone the tick after. Only the player sees it.
   */
  function drawGlyph(player) {
    removeTracked(player, GLYPH_KEY);
    const at = player.getLocation();
    tracked(player).get("eyatlalli")?.performAnimation(new Animation(EYATLALLI_CAST_ANIMATION));
    const glyph = spawnTracked(player, GLYPH_KEY, { id: GLYPH_NPC_ID, x: at.getX(), y: at.getY(), z: at.getZ(), face: GLYPH_FACE, wanderRadius: 0 });
    if (!glyph) return;
    glyph.__skipDefaultRespawn = true;
    glyph.performAnimation(new Animation(GLYPH_RISE_ANIMATION));
    Scenes.later(player, GLYPH_SINK_TICKS, () => {
      if (tracked(player).get(GLYPH_KEY) === glyph) glyph.performAnimation(new Animation(GLYPH_SINK_ANIMATION));
    });
    Scenes.later(player, GLYPH_GONE_TICKS, () => {
      if (tracked(player).get(GLYPH_KEY) === glyph) removeTracked(player, GLYPH_KEY);
    });
  }

  function giveCrateSupplies(player, supplies, withTools) {
    if (supplies > 0) player.getInventory().adds(BUILDING_SUPPLIES_ITEM_ID, supplies);
    if (withTools) {
      giveToolIfMissing(player, HAMMER_ITEM_ID);
      giveToolIfMissing(player, SAW_ITEM_ID);
    }
  }

  function giveToolIfMissing(player, itemId) {
    if (!held(player, itemId)) player.getInventory().adds(itemId, 1);
  }

  const DIALOGUE_NPC_IDS = new Set([...ATTALA_NPC_IDS, ...ZUMA_NPC_IDS, ...JESSAMINE_NPC_IDS, ...EYATLALLI_NPC_IDS]);

  /** A line of this page: the variant hook's pages, or a named playback of it (startTranscript). */
  function onQuestPage(event) {
    return DIALOGUE_NPC_IDS.has(event.npcId) || (event.pages ?? []).some((entry) => entry?.page === PAGE);
  }

  function handleLine(event) {
    if (!event.player || !onQuestPage(event)) return;
    setSpeakerHead(event);
    const handler = LINES.get(event.text);
    if (handler) handler(event);
  }

  /**
   * Rec 1693: the gate's "Guard" lines show 13054's head, "Builder 1" 12872's and "Builder 2"
   * 12873's (ticks 948-958, 1137); a citizen or guard jeering in the city shows their own.
   */
  function setSpeakerHead(event) {
    const speaker = event.step?.speaker;
    if (!speaker || event.definition?.getName?.() === speaker) return;
    const head = SPEAKER_HEADS.get(speaker);
    if (head) event.speakerId = head;
  }

  /**
   * The line event comes when the conversation is built, all its lines at once; what the scene
   * shows has to wait for its own line, so it goes in the line's `before`.
   */
  function whenShown(event, show) {
    const earlier = event.before;
    event.before = () => {
      earlier?.();
      if (event.player.isRegistered?.() !== false) show();
    };
  }

  /** Rec 1693 tick 948: the guard comes up from the gate (1435,3128) to stand by Attala. */
  function handleStartHumansLine(event) {
    const { player } = event;
    if (stageOf(player) !== 0) return;
    whenShown(event, () => {
      if (tracked(player).get("messenger-guard")) return;
      const guard = spawnTracked(player, "messenger-guard", { id: MESSENGER_GUARD_RAW_NPC_ID, ...MESSENGER_GUARD_GATE, wanderRadius: 0 });
      if (!guard) return;
      guard.__skipDefaultRespawn = true;
      Scenes.walk(guard, [MESSENGER_GUARD_POST.x, MESSENGER_GUARD_POST.y, MESSENGER_GUARD_POST.z]);
    });
  }

  /** Attala turns to the guard (1435,3125) to answer him. */
  function handleStartWhatLine(event) {
    const { player } = event;
    whenShown(event, () => {
      const attala = tracked(player).get("surface-attala");
      if (attala && tracked(player).get("messenger-guard")) Scenes.face(attala, [MESSENGER_GUARD_POST.x, MESSENGER_GUARD_POST.y]);
    });
  }

  /** Rec 1693 ticks 959-961: the guard walks back through the gate and is gone. */
  function handleStartBackToPostLine(event) {
    const { player } = event;
    whenShown(event, () => {
      const guard = tracked(player).get("messenger-guard");
      if (!guard) return;
      Scenes.later(player, 1, () => Scenes.walk(guard, [MESSENGER_GUARD_GATE.x, MESSENGER_GUARD_GATE.y, MESSENGER_GUARD_GATE.z]));
      Scenes.later(player, 4, () => removeTracked(player, "messenger-guard"));
    });
  }

  /** And back to the player. */
  function handleStartFineLine(event) {
    const { player } = event;
    whenShown(event, () => {
      const attala = tracked(player).get("surface-attala");
      if (attala) Scenes.face(attala, player.getLocation());
    });
  }

  /**
   * Rec 1693 ticks 1131-1137: the screen fades out, the minimap goes, Zuma and Attala leave the
   * gate (stage 5), the screen fades back in, and two ticks on the builders speak.
   */
  function playZumaDeparts(player, resume) {
    Scenes.fade(player, true);
    Scenes.later(player, 1, () => Scenes.controls(player, true));
    Scenes.later(player, 3, () => {
      if (stageOf(player) === STAGE_NAGUA_KILLED) quest.setStage(player, STAGE_CITY_OPEN);
      syncNpcs(player);
    });
    Scenes.later(player, 4, () => {
      Scenes.fade(player, false);
      Scenes.controls(player, false);
    });
    Scenes.later(player, 6, resume);
  }

  function muralCount(player) {
    const mask = muralMask(player);
    return ((mask & MURAL_BIT_ATTALA) ? 1 : 0) + ((mask & MURAL_BIT_ZUMA) ? 1 : 0);
  }

  function antechamberScene(player) {
    const scene = cavernScene(player);
    return scene?.name === CAVERN_SCENE_PREFIX + "antechamber" ? scene : null;
  }

  /** Rec 1693 ticks 1247-1259: at this line Attala walks round the monolith to Zuma's mural. */
  function handleMuralsAttalaLine(event) {
    const { player } = event;
    const stage = stageOf(player);
    if (stage < STAGE_IN_NEY || stage >= STAGE_CAMPS) return;
    if (stage === STAGE_IN_NEY) quest.setStage(player, STAGE_TRIO);
    addMaskBit(player, MURALS_ATTRIBUTE, MURAL_BIT_ATTALA);
    whenShown(event, () => {
      player.getPacketSender().sendVarbit(MURALS_VARBIT, muralCount(player));
      const scene = antechamberScene(player);
      const attala = scene?.attala;
      if (!attala || scene.attalaWalked) return;
      scene.attalaWalked = true;
      for (const [x, y] of ATTALA_TO_ZUMA_PATH) Scenes.walk(attala, [x, y, 1]);
      Scenes.later(scene, ATTALA_TO_ZUMA_TICKS, () => Scenes.face(attala, [NEY_ZUMA_TILE.x, NEY_ZUMA_TILE.y]));
    });
  }

  function handleMuralsZumaLine(event) {
    const { player } = event;
    const stage = stageOf(player);
    if (stage < STAGE_IN_NEY || stage >= STAGE_CAMPS) return;
    if (stage === STAGE_IN_NEY) quest.setStage(player, STAGE_TRIO);
    addMaskBit(player, MURALS_ATTRIBUTE, MURAL_BIT_ZUMA);
    whenShown(event, () => player.getPacketSender().sendVarbit(MURALS_VARBIT, muralCount(player)));
  }

  /** Rec 1693 ticks 1266-1273: Attala and Zuma walk over to Jessamine's mural. */
  function playTrioWalk(player) {
    const scene = antechamberScene(player);
    if (!scene) return;
    scene.attalaWalked = true;
    for (const [npc, tile] of [[scene.attala, NEY_ATTALA_CAMPS_TILE], [scene.zuma, NEY_ZUMA_CAMPS_TILE]]) {
      if (!npc) continue;
      Scenes.walk(npc, [tile.x, tile.y, tile.z]);
      Scenes.later(scene, TRIO_WALK_TICKS, () => Scenes.face(npc, NEY_TRIO_FACE));
    }
  }

  function handleCampsTaskLine({ player }) {
    const stage = stageOf(player);
    if (stage < STAGE_IN_NEY || stage >= STAGE_CAMPS) return;
    quest.setStage(player, STAGE_CAMPS);
  }

  function handleCampsPointLine({ player }) {
    if (stageOf(player) === STAGE_CAMPS_DONE) quest.setStage(player, STAGE_CAMPS_DONE + 1);
  }

  function handleTalismansTaskLine({ player }) {
    if (stageOf(player) === STAGE_CAMPS_DONE + 1) quest.setStage(player, STAGE_CAMPS_DONE + 2);
  }

  /** The paste's continue starts the ritual (startRitual); a conversation resumed at 26 starts it here. */
  function handleRitualBeginsLine(event) {
    const { player } = event;
    if (stageOf(player) !== STAGE_RITUAL - 1) return;
    quest.setStage(player, STAGE_RITUAL);
    whenShown(event, () => playRitualStirs(player));
  }

  /** Rec 1693 tick 2256: the glyph line moves the quest to 28 (the HUD opens) and draws the glyph. */
  function handleGlyphsLine(event) {
    const { player } = event;
    if (stageOf(player) !== STAGE_RITUAL) return;
    whenShown(event, () => {
      if (stageOf(player) !== STAGE_RITUAL) return;
      quest.setStage(player, STAGE_MOONS);
      drawGlyph(player);
    });
  }

  /** Jessamine's "Argh!": the antechamber's Eyatlalli shows from this stage (rec 1693 tick 1972). */
  function handleEyatShakeLine({ player }) {
    if (stageOf(player) === STAGE_EYAT_FOUND) quest.setStage(player, STAGE_EYAT_FOUND + 1);
  }

  function shakeCamera(player) {
    const sender = player.getPacketSender();
    for (const axis of [0, 1, 2]) CameraShake.send(sender, "atmospheric", axis, 8);
    Scenes.later(player, 4, () => player.isRegistered() && player.getPacketSender().sendCameraReset());
  }

  function handleEyatAttalaLine({ player }) {
    if (stageOf(player) === STAGE_EYAT_FOUND + 1) quest.setStage(player, STAGE_EYAT_FOUND + 2);
  }

  function handleEyatZumaLine({ player }) {
    if (stageOf(player) === STAGE_EYAT_FOUND + 2) quest.setStage(player, STAGE_EYAT_FOUND + 3);
  }

  function handleCityInviteLine({ player }) {
    if (stageOf(player) !== STAGE_IN_CITY) return;
    quest.setStage(player, STAGE_IN_NEY);
  }

  function handleInfusedBriefLine({ player }) {
    if (stageOf(player) !== STAGE_INFUSED) return;
    quest.setStage(player, STAGE_LOCATE);
  }

  function handleGatherTaskLine({ player }) {
    if (stageOf(player) < STAGE_EYAT_FOUND || stageOf(player) >= STAGE_GATHER) return;
    quest.setStage(player, STAGE_GATHER);
  }

  /** With all three Moons down, the first finishing line moves 29 to 30 (rec 1693 tick 3483, Jessamine's). */
  function handleFinishFirstLine({ player }) {
    const stage = stageOf(player);
    if (stage >= STAGE_RITUAL && stage < STAGE_MOONS_DONE && allMoonsDead(player)) quest.setStage(player, STAGE_MOONS_DONE);
  }

  function handleFinishJessLine({ player }) {
    finishTalk(player, TRIO_BIT_JESSAMINE);
  }

  function handleFinishAttalaLine({ player }) {
    finishTalk(player, TRIO_BIT_ATTALA);
  }

  function handleFinishZumaLine({ player }) {
    finishTalk(player, TRIO_BIT_ZUMA);
  }

  /** Jessamine's and Zuma's last lines; with both heard, 31 (rec 1693 tick 3495, Zuma's). */
  function finishTalk(player, bit) {
    if (!allMoonsDead(player) || stageOf(player) < STAGE_RITUAL || quest.isComplete(player)) return;
    if (stageOf(player) < STAGE_MOONS_DONE) quest.setStage(player, STAGE_MOONS_DONE);
    addMaskBit(player, TRIO_ATTRIBUTE, bit);
    if ((trioMask(player) & FINISH_TRIO_MASK) === FINISH_TRIO_MASK && stageOf(player) < STAGE_FINISHED) {
      quest.setStage(player, STAGE_FINISHED);
    }
  }

  /**
   * Eyatlalli's "For now though, thank you for your help, iknil.": rec 1693 ticks 3505-3511, after
   * the continue the screen fades out and the minimap goes, four ticks on the fade in, and two ticks
   * after that the quest scroll. Ours sets stage 36 with the scroll (live sends it with the fade in).
   */
  function handleCompleteLine(event) {
    const { player } = event;
    if (stageOf(player) < STAGE_MOONS_DONE || quest.isComplete(player)) return;
    if ((trioMask(player) & FINISH_TRIO_MASK) !== FINISH_TRIO_MASK) return;
    event.after = () => {
      Scenes.fade(player, true);
      Scenes.controls(player, true);
      Scenes.later(player, COMPLETE_FADE_TICKS, () => {
        Scenes.fade(player, false);
        Scenes.controls(player, false);
      });
      Scenes.later(player, COMPLETE_TICKS, () => completeQuest(player));
    };
  }

  function completeQuest(player) {
    if (quest.isComplete(player)) return;
    player.setAttribute(STAGE_SCHEMA_ATTRIBUTE, STAGE_SCHEMA_VERSION);
    if (stageOf(player) < STAGE_FINISHED) quest.setStage(player, STAGE_FINISHED);
    if (!quest.complete(player)) return;
    syncNpcs(player);
    syncSiblingVarbits(player); // the shrine's post-quest Eyatlalli appears now, not at the next login
  }

  // ==========================================================================
  // Items
  // ==========================================================================

  function handleItemAction(event) {
    const { player, itemId, option } = event;
    if (!player || !INFUSED_TALISMAN_ITEM_IDS.has(itemId)) return;
    if (String(option ?? "") !== "Locate") return;
    event.handled = true;
    const stage = stageOf(player);
    if (stage < STAGE_INFUSED || stage >= STAGE_COMPLETE) return;
    if (stage >= STAGE_EYAT_FOUND) return;
    const location = player.getLocation();
    const near =
      Math.abs(location.getX() - LOCATE_TILE.x) <= LOCATE_RADIUS &&
      Math.abs(location.getY() - LOCATE_TILE.y) <= LOCATE_RADIUS &&
      location.getZ() === LOCATE_TILE.z;
    if (!near) {
      locatePull(player, itemId, location);
      return;
    }
    playLocateScene(player);
  }

  /** Rec 1693 tick 1921: Eyatlalli appears and the player is thrown back; she talks two ticks on. */
  function playLocateScene(player) {
    quest.setStage(player, STAGE_LOCATE);
    const eyatlalli = spawnTracked(player, LOCATE_NPC_KEY, {
      id: EYATLALLI_LOCATE_RAW_NPC_ID, ...LOCATE_EYATLALLI_TILE, wanderRadius: 0,
    });
    const to = new Location(LOCATE_KNOCK_TILE.x, LOCATE_KNOCK_TILE.y, LOCATE_KNOCK_TILE.z);
    eyatlalli?.setPositionToFace(to);
    eyatlalli?.performAnimation(new Animation(EYATLALLI_APPEAR_ANIMATION));
    for (const sound of EYATLALLI_APPEAR_SOUNDS) player.getPacketSender().sendSoundEffect(sound, 1, 0);
    knockBack(player, to);
    Scenes.later(player, 2, () => {
      if (eyatlalli) player.setPositionToFace(eyatlalli.getLocation());
      startTranscript(api, player, EYATLALLI_NPC_ID, PAGE, V_LOCATE);
    });
  }

  /**
   * "Give me a moment...": rec 1693 ticks 1764-1804, from the continue. The screen fades and the
   * forge is rebuilt as the player's own copy, its anvils, forge and door swapped for the scene's
   * versions; the player stands at the counter, the camera looks down on the forge from above, and
   * the scene's blacksmith works the talismans at the forge and then the anvil before coming back.
   * Then a fade back to the real map and, two ticks on, the conversation carries on.
   */
  function playSmithCutscene(player, resume) {
    Scenes.controls(player, true, true);
    Scenes.fade(player, true);
    Scenes.later(player, 2, () => {
      const [chunkX, chunkY] = SMITH_INSTANCE.sourceChunk;
      const size = SMITH_INSTANCE.size * 8;
      const scene = Scenes.open(player, SMITH_SCENE, [[chunkX * 8, chunkX * 8 + size - 1, chunkY * 8, chunkY * 8 + size - 1, 1]], {
        beforeEnd: () => {
          Scenes.closeFade(player);
          Scenes.restoreTabs(player);
          player.getPacketSender().sendCameraReset();
        },
      }, { instance: SMITH_INSTANCE, at: SMITH_PLAYER_TILE, exit: SMITH_PLAYER_TILE });
      Scenes.controls(player, true, true);
      Scenes.hideTabs(player);
      for (const [id, x, y, face] of SMITH_SCENE_LOCS) {
        clearTemplateLoc(scene, [x, y, 1]);
        Scenes.loc(scene, { id, x, y, z: 1, face });
      }
      Scenes.face(player, [SMITH_PLAYER_TILE[0], SMITH_PLAYER_TILE[1] + 1]);
      const smith = Scenes.actor(scene, SMITH_SCENE_NPC_ID, SMITH_START_TILE, [SMITH_START_TILE[0], SMITH_START_TILE[1] - 1]);
      Scenes.later(scene, 1, () => Scenes.camera(player, [1448, 9580, 1400], [1448, 9581, 10], { rate: 100, rate2: 100 }));
      Scenes.later(scene, 2, () => Scenes.fade(player, false));
      for (const tick of SMITH_PLAYER_FACE_TICKS) Scenes.later(scene, tick, () => smith && player.setPositionToFace(smith.getLocation()));
      Scenes.later(scene, 5, () => Scenes.walk(smith, SMITH_FORGE_TILE));
      Scenes.later(scene, 9, () => Scenes.face(smith, [SMITH_FORGE_TILE[0] + 1, SMITH_FORGE_TILE[1]]));
      for (const tick of [11, 13]) {
        Scenes.later(scene, tick, () => {
          smith?.performAnimation(new Animation(SMITH_FORGE_ANIMATION));
          player.getPacketSender().sendSoundEffect(SMITH_FORGE_SOUND, 1, 0);
        });
      }
      Scenes.later(scene, 16, () => Scenes.walk(smith, SMITH_ANVIL_TILE));
      Scenes.later(scene, 22, () => Scenes.face(smith, [SMITH_ANVIL_TILE[0], SMITH_ANVIL_TILE[1] + 1]));
      SMITH_HAMMERING.forEach(({ tick, sound, sparks }) => {
        Scenes.later(scene, tick, () => {
          smith?.performAnimation(new Animation(SMITH_ANVIL_ANIMATION));
          player.getPacketSender().sendSoundEffect(sound, 1, 0);
          for (const [x, y, delay] of sparks) {
            player.getPacketSender().sendGraphic(api.core.Graphic.delayed(SMITH_SPARK_GRAPHIC, delay, 0), Scenes.tileFor(scene, [x, y, 1]));
          }
        });
      });
      Scenes.later(scene, 32, () => Scenes.walk(smith, SMITH_START_TILE));
      Scenes.later(scene, 33, () => Scenes.fade(player, true));
      Scenes.later(scene, 35, () => {
        Scenes.end(player, false);
        Scenes.place(player, SMITH_PLAYER_TILE);
        Scenes.controls(player, false);
      });
    });
    Scenes.later(player, 38, () => Scenes.fade(player, false));
    Scenes.later(player, 40, resume);
  }

  function knockBack(player, to) {
    const { ForceMovement, ForceMovementTask, TaskManager } = api.core;
    const from = player.getLocation().clone();
    const offset = new Location(to.getX() - from.getX(), to.getY() - from.getY(), 0);
    const movement = new ForceMovement(from, offset, 0, KNOCK_CYCLES, 0, KNOCKED_ANIMATION);
    TaskManager.submit(landing(new ForceMovementTask(player, 2, movement), player));
  }

  /** She sinks away and is gone two ticks later (rec 1693 ticks 1945-1947). */
  function dismissLocateEyatlalli(player) {
    const eyatlalli = trackedNpcs.get(player)?.get(LOCATE_NPC_KEY);
    if (!eyatlalli) return;
    eyatlalli.performAnimation(new Animation(EYATLALLI_LEAVE_ANIMATION));
    Scenes.later(player, 2, () => removeTracked(player, LOCATE_NPC_KEY));
  }

  /**
   * "The talisman pulls you <direction>." (rec 1693): earth along north-south, water along
   * east-west, toward the target whatever the floor, with one of four pull sounds. A click level
   * with the target on its axis was not captured; it takes the axis's first direction.
   */
  function locatePull(player, itemId, location) {
    const earth = itemId === INFUSED_EARTH_TALISMAN_ITEM_ID;
    const delta = earth ? LOCATE_TILE.y - location.getY() : LOCATE_TILE.x - location.getX();
    const direction = earth ? (delta >= 0 ? "north" : "south") : delta >= 0 ? "east" : "west";
    player.sendMessage(`The talisman pulls you ${direction}.`);
    player.getPacketSender().sendSoundEffect(LOCATE_PULL_SOUNDS[Math.floor(Math.random() * LOCATE_PULL_SOUNDS.length)], 1, 0);
  }

  function handleItemOnNpc(event) {
    const { player, npcId, itemId } = event;
    if (!player) return;
    if (npcId === NAHTA_NPC_ID && BASE_TALISMAN_ITEM_IDS.has(itemId) && stageOf(player) === STAGE_TALISMANS) {
      event.handled = true;
      startTranscript(api, player, NAHTA_NPC_ID, PAGE, V_NAHTA_ITEM);
      return;
    }
    if (npcId === BLACKSMITH_NPC_ID && ENCHANTED_TALISMAN_ITEM_IDS.has(itemId) && stageOf(player) === STAGE_ENCHANTED) {
      event.handled = true;
      startTranscript(api, player, BLACKSMITH_NPC_ID, PAGE, V_BLACKSMITH_ITEM);
    }
  }

  function handleItemOnItem(event) {
    const { player, usedItemId, usedWithItemId } = event;
    if (!player) return;
    const pair = new Set([usedItemId, usedWithItemId]);
    // Grinding grubs into paste is the MoonsOfPeril plugin's (Camps.MoonsOfPeril), for everyone.
    if (pair.has(KNIFE_ITEM_ID) && pair.has(RAW_BREAM_ITEM_ID)) {
      event.handled = true;
      cutWithKnife(player, RAW_BREAM_ITEM_ID, BREAM_SCALES_ITEM_ID, "You cut some scales off the bream.");
      return;
    }
    if (pair.has(KNIFE_ITEM_ID) && pair.has(RAW_MOSS_LIZARD_ITEM_ID)) {
      event.handled = true;
      cutWithKnife(player, RAW_MOSS_LIZARD_ITEM_ID, MOSS_LIZARD_TAIL_ITEM_ID, "You cut the tail off the lizard.");
    }
  }

  /** Rec 1693 ticks 2095 and 2180: the cutting animation, three scrapes of sound and the line. */
  function cutWithKnife(player, fromItemId, toItemId, message) {
    if (!held(player, fromItemId)) return;
    player.getInventory().deleteNumber(fromItemId, 1);
    player.getInventory().adds(toItemId, 1);
    player.performAnimation(new Animation(KNIFE_CUT_ANIMATION));
    for (const delay of KNIFE_CUT_SOUND_DELAYS) player.getPacketSender().sendSoundEffect(KNIFE_CUT_SOUND, 1, delay);
    player.sendMessage(message);
  }

  // ==========================================================================
  // Object interactions
  // ==========================================================================

  /**
   * "Build" on a camp spot, as rec 1693 ticks 1344-1350 and 1454-1460 (from arrival): the build
   * animation, sound and a fade out with the spot gone; the minimap off; two ticks on, the camp's
   * locs; then the fade in, the tea and full run energy, the camp varbit and one camp supplies
   * spent on the sixth tick - with the third camp, stage 12 on that tick too.
   */
  function handleBuildCamp(event) {
    const { player } = event;
    const scene = cavernScene(player);
    const site = CAVERNS.find((cavern) => cavern.camp && scene?.name === CAVERN_SCENE_PREFIX + cavern.key)?.camp;
    if (!scene || !site || !scene.campSpot) return;
    event.handled = true;
    if (!inCampPhase(player) || (campMask(player) & site.bit) !== 0 || scene.building) return;
    if (!held(player, BUILDING_SUPPLIES_ITEM_ID)) {
      // Ours: no capture builds without supplies; this is the transcript's line for exploring without them.
      startTranscript(api, player, JESSAMINE_NPC_ID, PAGE, V_GUARD_NO_SUPPLIES);
      return;
    }
    scene.building = true;
    player.performAnimation(new Animation(BUILD_ANIMATION));
    player.getPacketSender().sendSoundEffect(BUILD_SOUND, 1, 0);
    ObjectManager.deregister(scene.campSpot, true);
    scene.campSpot = null;
    Scenes.fade(player, true);
    Scenes.later(scene, 1, () => Scenes.controls(player, true));
    Scenes.later(scene, 2, () => placeBuiltCamp(player, scene, site));
    Scenes.later(scene, 3, () => {
      Scenes.controls(player, false);
      player.performAnimation(new Animation(-1));
      Scenes.fade(player, false);
    });
    Scenes.later(scene, 4, () => player.performAnimation(new Animation(TEA_PICKUP_ANIMATION)));
    Scenes.later(scene, 6, () => finishCamp(player, scene, site));
  }

  /** The camp's locs over the copied map's (loc_add_change), the unbuilt range swapped in place. */
  function placeBuiltCamp(player, scene, site) {
    const at = sourceTile(player, player.getLocation());
    if (at.z === site.z && site.built.some(([, x, y]) => x === at.x && y === at.y)) {
      Scenes.place(player, [site.stand[0], site.stand[1], site.z]);
    }
    for (const [id, x, y, face] of site.built) {
      const object = new GameObject(id, Scenes.tileFor(scene, [x, y, site.z]), 10, face, scene.area);
      if (id === CAMP_RANGE_OBJECT_ID && scene.campRange) {
        ObjectManager.replaceInPlace(scene.campRange, object);
        scene.campRange = null;
      } else {
        ObjectManager.register(object, true);
      }
      scene.locs.push(object);
    }
  }

  /** The camp stands from the second tick, so it counts even if the supplies were dropped meanwhile. */
  function finishCamp(player, scene, site) {
    scene.building = false;
    player.sendMessage(TEA_MESSAGE);
    addMaskBit(player, CAMPS_ATTRIBUTE, site.bit);
    player.getPacketSender().sendVarbit(site.varbit, 1);
    if (campsBuilt(player) === CAMP_SITES.length) quest.setStage(player, STAGE_CAMPS_DONE);
    player.forceChat(TEA_SAY);
    player.performAnimation(new Animation(TEA_DRINK_ANIMATION));
    if (held(player, BUILDING_SUPPLIES_ITEM_ID)) player.getInventory().deleteNumber(BUILDING_SUPPLIES_ITEM_ID, 1);
    player.getPacketSender().sendSoundEffect(TEA_SOUND, 1, 0);
    player.setRunEnergy(100);
    player.getPacketSender().sendRunEnergy();
  }

  function handleObjectInteraction(event) {
    const { player, objectId } = event;
    const location = sourceTile(player, event.location);
    if (!player || !location) return;
    if (ENTRANCE_OBJECT_IDS.has(objectId)) {
      handleEntranceInteraction(event, location);
      return;
    }
    if (CAMP_SUPPLIES_OBJECT_IDS.includes(objectId)) {
      handleCampSupplies(event);
      return;
    }
    // The supply crates, grubby saplings and river spots are the MoonsOfPeril plugin's from the
    // camps on; the quest only stops them before then (guardGathering).
    if (objectId === GRUBBY_SAPLING_OBJECT_ID) {
      handleGrubbySapling(event);
      return;
    }
    if (objectId === LIZARD_ROCK_OBJECT_ID || objectId === LIZARD_BUSH_OBJECT_ID) {
      handleLizardSpot(event);
      return;
    }
    if (objectId === NEYPOTZLI_FISHING_SPOT_OBJECT_ID) {
      handleFishingSpot(event, location);
    }
  }

  function handleEntranceInteraction(event, location) {
    const { player, objectId } = event;
    const option = String(event.definition?.getInteractions?.()?.[event.clickType - 1] ?? "");
    if (option !== "Pass-through") return;
    const key = `${objectId}:${location.x}:${location.y}:${location.z}`;
    const entrance = ENTRANCES.get(key);
    if (!entrance) return;
    event.handled = true;
    if (entrance.boss) {
      handleBossEntrance(player, entrance);
      return;
    }
    if (entrance.kind === "surface") {
      handleSurfaceEntrance(player);
      return;
    }
    if (entrance.kind === "cam-torum-exit") {
      passThroughGate(player, SURFACE_LANDING);
      return;
    }
    if (entrance.kind === "ney-enter") {
      if (stageOf(player) < STAGE_IN_NEY) {
        startTranscript(api, player, JESSAMINE_NPC_ID, PAGE, V_RUINS_GUARD);
        return;
      }
      enterNeypotzli(player);
      return;
    }
    if (entrance.kind === "ney-exit") {
      passThroughTunnel(player, CAM_TORUM_EXIT, { toCity: true });
      return;
    }
    if (entrance.kind === "cavern-exit") {
      passThroughTunnel(player, entrance.landing);
      return;
    }
    if (entrance.kind === "cavern") {
      handleCavernEntrance(player, entrance, event, location);
      return;
    }
    if (entrance.kind === "tunnel") {
      handleTunnelGate(player, entrance.landing, event, location);
    }
    if (entrance.kind === "blocked") {
      api.core.StatementDialogue.send(player, PASSAGE_BLOCKED, true);
    }
  }

  /**
   * Rec 1693 ticks 1213-1217 (and 1824-1827 later): a fade out, the minimap off, the move (the
   * first time pmoon_quest 7->8 just before the antechamber's copy is built), then the fade in.
   */
  function enterNeypotzli(player) {
    player.getMovementQueue().reset().setBlockMovement(true);
    Scenes.fade(player, true);
    Scenes.later(player, 1, () => Scenes.controls(player, true));
    Scenes.later(player, 2, () => {
      if (died(player)) return;
      if (stageOf(player) === STAGE_IN_NEY) quest.setStage(player, STAGE_TRIO);
      travelTo(player, NEYPOTZLI_LANDING);
      syncNpcs(player);
    });
    Scenes.later(player, 4, () => {
      Scenes.fade(player, false);
      Scenes.controls(player, false);
    });
  }

  /** The long winding tunnels between the caverns (captured fade + message). */
  function handleTunnelGate(player, landing, event, location) {
    const transport = {
      player, objectId: event?.objectId, source: location,
      destination: { x: landing.x, y: landing.y, z: landing.z },
    };
    api.emitCustomEvent("perilous-moons:transport", transport);
    passThroughTunnel(player, transport.destination ?? landing);
  }

  /**
   * Every Neypotzli door and tunnel in rec 1693 (51375-51377; ticks 1301-1303, 1391-1393 and on):
   * a 15-cycle fade out, the next tick the message and the move, the tick after the fade in. The
   * way out to Cam Torum (`toCity`, ticks 1680-1683) fades for 50 cycles, moves two ticks on and
   * fades in a tick after that, with no message.
   */
  function passThroughTunnel(player, destination, { toCity = false } = {}) {
    player.getMovementQueue().reset().setBlockMovement(true);
    const cycles = toCity ? GATE_FADE_CYCLES : TUNNEL_FADE_CYCLES;
    Scenes.fade(player, true, cycles);
    Scenes.later(player, toCity ? 2 : 1, () => {
      if (!died(player)) {
        if (!toCity) player.getPacketSender().sendTypedMessage(api.core.ChatType.SPAM, TUNNEL_MESSAGE);
        travelTo(player, destination);
      }
      Scenes.later(player, 1, () => {
        Scenes.fade(player, false, cycles);
        player.getMovementQueue().setBlockMovement(false);
      });
    });
  }

  function handleSurfaceEntrance(player) {
    if (stageOf(player) < STAGE_CITY_OPEN) {
      startTranscript(api, player, ATTALA_NPC_ID, PAGE, V_PASS_GATE);
      return;
    }
    passThroughGate(player, CAM_TORUM_LANDING, () => handleCamTorumArrival({ player, gate: true }));
  }

  /**
   * The city gate both ways, as rec 2278 ticks 137-142 (from the last step): a fade out, the minimap
   * off, the move, then the fade back in. Our loc handler runs a tick after the last step.
   */
  function passThroughGate(player, landing, arrived) {
    player.getMovementQueue().reset().setBlockMovement(true);
    Scenes.later(player, 1, () => Scenes.fade(player, true));
    Scenes.later(player, 2, () => Scenes.controls(player, true));
    Scenes.later(player, 3, () => {
      if (died(player)) return;
      player.moveTo(new Location(landing.x, landing.y, landing.z));
      arrived?.();
    });
    Scenes.later(player, 4, () => {
      Scenes.fade(player, false);
      Scenes.controls(player, false);
    });
  }

  /** In Cam Torum once the city is open: through the surface entrance, or a calcified moth ("cam-torum:arrived"). */
  function handleCamTorumArrival({ player, gate = false }) {
    const first = stageOf(player) === STAGE_CITY_OPEN;
    if (first) quest.setStage(player, STAGE_IN_CITY);
    syncNpcs(player);
    // Rec 1693 tick 1143: the first time through the gate a builder carries planks up the street
    // ahead of the player, and the city starts jeering.
    if (first && gate) {
      spawnPlankCarrier(player);
      watchJeering(player);
    }
  }

  /** Rec 1693 ticks 1143-1183: 12874 (a builder from stage 6) walks a tile a tick up the main street. */
  function spawnPlankCarrier(player) {
    removeTracked(player, "plank-carrier");
    const carrier = spawnTracked(player, "plank-carrier", { id: PLANK_CARRIER_RAW_NPC_ID, ...PLANK_CARRIER_START, face: 1, wanderRadius: 0 });
    if (!carrier) return;
    Scenes.walk(carrier, [PLANK_CARRIER_END.x, PLANK_CARRIER_END.y, PLANK_CARRIER_END.z]);
    Scenes.later(player, PLANK_CARRIER_TICKS, () => removeTracked(player, "plank-carrier"));
  }

  /**
   * Rec 1693 ticks 1143-1193, the first walk up Cam Torum's main street at stage 6: pmoon_dwarf_jeering
   * marks the street zone the player is in (a bit each, from the rows in JEER_ZONE_ROWS) and a few
   * ticks after each new zone pmoon_jeering_cooldown counts up and someone nearby jeers: the
   * transcript's "walking through Cam Torum" dialogues, said by a citizen or guard close by, who
   * turns to the player. The capture's first count (tick 1156) had nobody jeer; ours jeers whenever
   * someone is close enough and the player is not already talking.
   */
  function watchJeering(player) {
    const state = { zone: 0, count: 0, due: -1, ticks: 0, citizen: 0 };
    const sender = player.getPacketSender();
    sender.sendVarbit(JEERING_ZONE_VARBIT, 0);
    sender.sendVarbit(JEERING_COUNT_VARBIT, 0);
    const step = () => {
      const at = player.getLocation();
      if (stageOf(player) !== STAGE_IN_CITY || !inBox(JEER_STREET, { x: at.getX(), y: at.getY(), z: at.getZ() })) return;
      state.ticks++;
      let row = -1;
      JEER_ZONE_ROWS.forEach((y, index) => { if (at.getY() >= y) row = index; });
      const zone = row >= 0 ? 1 << row : 0;
      if (zone && zone !== state.zone) {
        state.zone = zone;
        sender.sendVarbit(JEERING_ZONE_VARBIT, zone);
        if (row > 0) state.due = state.ticks + JEER_DELAY_TICKS;
      }
      if (state.ticks === state.due) {
        state.count = Math.min(state.count + 1, JEER_COUNT_MAX);
        sender.sendVarbit(JEERING_COUNT_VARBIT, state.count);
        jeer(player, state);
        if (state.count >= JEER_COUNT_MAX) return;
      }
      Scenes.later(player, 1, step);
    };
    Scenes.later(player, 1, step);
  }

  function jeer(player, state) {
    if (player.getDialogueManager?.()?.getCurrent?.()) return;
    const at = player.getLocation();
    let nearest = null, best = Infinity;
    for (const npc of player.getLocalNpcs?.()?.values?.() ?? []) {
      const name = npc.getDefinition?.()?.getName?.();
      if (!JEER_VARIANTS[name] || (npc.isOwnerOnly?.() && npc.getOwner?.() !== player)) continue;
      const where = npc.getLocation();
      if (where.getZ() !== at.getZ()) continue;
      const distance = Math.max(Math.abs(where.getX() - at.getX()), Math.abs(where.getY() - at.getY()));
      if (distance <= JEER_RANGE && distance < best) {
        nearest = npc;
        best = distance;
      }
    }
    if (!nearest) return;
    const name = nearest.getDefinition().getName();
    const variants = JEER_VARIANTS[name];
    const variant = variants[name === "Citizen" ? state.citizen++ % variants.length : 0];
    nearest.setPositionToFace(at);
    startTranscript(api, player, nearest.getId(), PAGE, variant, undefined, nearest);
  }

  function handleCavernEntrance(player, entrance, event, location) {
    const stage = stageOf(player);
    if (stage < STAGE_TRIO) {
      startTranscript(api, player, ATTALA_NPC_ID, PAGE, V_GUARD_NO_TALK);
      return;
    }
    if (stage < STAGE_CAMPS_DONE && campsBuilt(player) < CAMP_SITES.length && !held(player, BUILDING_SUPPLIES_ITEM_ID)) {
      startTranscript(api, player, JESSAMINE_NPC_ID, PAGE, V_GUARD_NO_SUPPLIES);
      return;
    }
    const landing = entrance.landing;
    const transport = {
      player, objectId: event.objectId, source: location,
      destination: { x: landing.x, y: landing.y, z: landing.z },
    };
    api.emitCustomEvent("perilous-moons:transport", transport);
    passThroughTunnel(player, transport.destination ?? landing);
  }

  function handleBossEntrance(player, entrance) {
    const stage = stageOf(player);
    if (stage < STAGE_RITUAL) {
      startTranscript(api, player, EYATLALLI_NPC_ID, PAGE, V_GUARD_BOSS_BEFORE);
      return;
    }
    // The transcript's "attempting to enter the boss chambers" once all three are distracted.
    if (stage < STAGE_COMPLETE && allMoonsDead(player)) {
      startTranscript(api, player, EYATLALLI_NPC_ID, PAGE, V_GUARD_BOSS_MID);
      return;
    }
    travelTo(player, entrance.landing);
    if (stage === STAGE_RITUAL) quest.setStage(player, STAGE_MOONS);
  }

  function handleCampSupplies(event) {
    const { player } = event;
    const option = String(event.definition?.getInteractions?.()?.[event.clickType - 1] ?? "");
    if (option !== "Take-from") return;
    event.handled = true;
    if (!isActive(player)) return;
    startTranscript(api, player, JESSAMINE_NPC_ID, PAGE, V_TAKE_SUPPLIES);
  }

  function handleGrubbySapling(event) {
    const { player } = event;
    const option = String(event.definition?.getInteractions?.()?.[event.clickType - 1] ?? "");
    if (option !== "Collect-from") return;
    if (guardGathering(player)) event.handled = true;
  }

  /** The traps are the Hunter plugin's; the quest only stops them before the camps (guardGathering). */
  function handleLizardSpot(event) {
    const option = String(event.definition?.getInteractions?.()?.[event.clickType - 1] ?? "");
    if (option !== "Trap" && option !== "Rustle") return;
    if (guardGathering(event.player)) event.handled = true;
  }

  /** The tiles of Neypotzli's own river spots: the data's spots with no `method` (a method is another quest's spot, such as Vampyrium's leechfin). */
  const NEYPOTZLI_RIVER_SPOT_TILES = require("../../bosses/data/moons-of-peril.json").river.spots
    .filter((spot) => !spot.method)
    .map((spot) => spot.tile);

  function handleFishingSpot(event, location) {
    // River spot 62193 stands elsewhere too (Vampyrium's leechfin spots); leave those clicks to the river fishing plugin.
    if (!NEYPOTZLI_RIVER_SPOT_TILES.some(([x, y]) => x === location.x && y === location.y)) return;
    const option = String(event.definition?.getInteractions?.()?.[event.clickType - 1] ?? "");
    if (option !== "Fish") return;
    if (guardGathering(event.player)) event.handled = true;
  }

  /** The "don't touch anything yet" guard for gathering before the camps. */
  function guardGathering(player) {
    if (stageOf(player) >= STAGE_CAMPS) return false;
    startTranscript(api, player, JESSAMINE_NPC_ID, PAGE, V_GUARD_GATHER);
    return true;
  }

  // Entrances, keyed by "<objectId>:<x>:<y>:<z>" (placements from yarn dump:loc).
  const ENTRANCES = new Map([
    [`${ENTRANCE_2X2_OBJECT_ID}:1435:3129:0`, { kind: "surface" }],
    [`${ENTRANCE_2X2_OBJECT_ID}:1439:9507:1`, { kind: "cam-torum-exit" }],
    [`${ENTRANCE_2X2_OBJECT_ID}:1439:9600:1`, { kind: "ney-enter" }],
    [`${ENTRANCE_3X3_OBJECT_ID}:1439:9612:1`, { kind: "ney-exit" }],
    [`${ENTRANCE_DIAGONAL_OBJECT_ID}:1421:9613:1`, { kind: "cavern", landing: PRISON_LANDING }],
    [`${ENTRANCE_DIAGONAL_OBJECT_ID}:1421:9650:1`, { kind: "cavern", landing: EARTHBOUND_LANDING }],
    [`${ENTRANCE_DIAGONAL_OBJECT_ID}:1458:9613:1`, { kind: "cavern", landing: STREAMBOUND_LANDING }],
    [`${ENTRANCE_DIAGONAL_OBJECT_ID}:1458:9650:1`, { kind: "cavern", landing: STREAMBOUND_LANDING }],
    [`${ENTRANCE_CAVE_OBJECT_ID}:1389:9674:0`, { kind: "cavern", landing: STREAMBOUND_CAVE_LANDING }],
    [`${ENTRANCE_CAVE_OBJECT_ID}:1521:9720:0`, { kind: "cavern", landing: EARTHBOUND_CAVE_LANDING }],
    [`${ENTRANCE_2X2_OBJECT_ID}:1388:9576:0`, { kind: "cavern-exit", landing: PRISON_EXIT_LANDING }],
    // The Earthbound exit's landing is from rsprox 1693 (rev 226), tick 1503.
    [`${ENTRANCE_2X2_OBJECT_ID}:1404:9716:0`, { kind: "cavern-exit", landing: EARTHBOUND_EXIT_LANDING }],
    [`${ENTRANCE_2X2_OBJECT_ID}:1480:9667:0`, { kind: "cavern-exit", landing: STREAMBOUND_EXIT_LANDING }],
    [`${ENTRANCE_3X3_OBJECT_ID}:1404:9703:0`, { kind: "boss-entrance", boss: "blue", landing: BLUE_ROOM_LANDING }],
    // The Blood Moon's doorway is two locs stacked; either one leads in (rsprox 1693, 2278, 3276).
    [`${ENTRANCE_2X2_OBJECT_ID}:1388:9589:0`, { kind: "boss-entrance", boss: "blood", landing: BLOOD_ROOM_LANDING }],
    [`${ENTRANCE_2X2_OBJECT_ID}:1388:9591:0`, { kind: "boss-entrance", boss: "blood", landing: BLOOD_ROOM_LANDING }],
    [`${ENTRANCE_2X2_OBJECT_ID}:1509:9673:0`, { kind: "boss-entrance", boss: "eclipse", landing: ECLIPSE_ROOM_LANDING }],
    // The 51377 tunnel gates are from capture 1693.
    [`${ENTRANCE_3X3_OBJECT_ID}:1527:9670:0`, { kind: "tunnel", landing: { x: 1513, y: 9596, z: 0 } }],
    [`${ENTRANCE_3X3_OBJECT_ID}:1512:9560:0`, { kind: "tunnel", landing: { x: 1355, y: 9538, z: 0 } }],
    // Inferred return landing from the reciprocal shrine-to-prison tunnel in capture 1693 tick 2430.
    // The 2x2 doorway has two adjacent placements; either half enters the same tunnel.
    [`${ENTRANCE_2X2_OBJECT_ID}:1354:9536:0`, { kind: "tunnel", landing: { x: 1512, y: 9563, z: 0 } }],
    [`${ENTRANCE_2X2_OBJECT_ID}:1356:9536:0`, { kind: "tunnel", landing: { x: 1512, y: 9563, z: 0 } }],
    // The far end of the Streambound's long tunnel (rsprox 1104, 3276).
    [`${ENTRANCE_3X3_OBJECT_ID}:1512:9597:0`, { kind: "tunnel", landing: { x: 1526, y: 9671, z: 0 } }],
    // The Ancient Prison - Earthbound tunnel, both ends (rsprox 1693; 1162, 3128).
    [`${ENTRANCE_2X2_OBJECT_ID}:1345:9590:0`, { kind: "tunnel", landing: { x: 1374, y: 9667, z: 0 } }],
    [`${ENTRANCE_3X3_OBJECT_ID}:1373:9664:0`, { kind: "tunnel", landing: { x: 1347, y: 9590, z: 0 } }],
    // The ways back out of the Moons' rooms (rsprox 1104, 1135, 1137, 1140, 1150).
    [`${ENTRANCE_3X3_OBJECT_ID}:1419:9631:0`, { kind: "tunnel", landing: { x: 1387, y: 9591, z: 0 } }],
    [`${ENTRANCE_3X3_OBJECT_ID}:1439:9650:0`, { kind: "tunnel", landing: { x: 1403, y: 9704, z: 0 } }],
    [`${ENTRANCE_3X3_OBJECT_ID}:1458:9631:0`, { kind: "tunnel", landing: { x: 1510, y: 9675, z: 0 } }],
    // Blocked: rec 1693 ticks 3414-3423 (stage 29), a message box and the player stays put.
    [`${ENTRANCE_3X3_OBJECT_ID}:1493:9579:0`, { kind: "blocked" }],
  ]);
  const PASSAGE_BLOCKED = "You look through the passage and see that it's blocked. There won't be any way for you to get through.";

  // ==========================================================================
  // Bosses
  // ==========================================================================

  /**
   * The statue's way into the Eclipse Moon's arena (moons-of-peril:before-enter): the first
   * time in the quest, the meeting plays and `proceed` takes the player in after it.
   */
  function handleBeforeMoonEnter(request) {
    const { player, moon } = request;
    if (!player || moon !== "eclipse" || stageOf(player) !== STAGE_MOONS) return;
    request.handled = true;
    if (eclipseMeetings.has(player)) return;
    eclipseMeetings.set(player, { proceed: request.proceed });
    Scenes.controls(player, true, true);
    Scenes.fade(player, true);
    Scenes.later(player, 2, () => openEclipseMeeting(player));
  }

  /** Rec 1693 ticks 3152-3167: the copy, the camera on the Moon, and Zuma walking up to it. */
  function openEclipseMeeting(player) {
    const meeting = eclipseMeetings.get(player);
    if (!meeting) return;
    const { x, y, z } = ECLIPSE_ROOM_LANDING;
    const scene = Scenes.open(player, MEETING_SCENE, MEETING_BOUNDS, {
      beforeEnd: () => {
        eclipseMeetings.delete(player);
        Scenes.closeFade(player);
        Scenes.restoreTabs(player);
      },
    }, { instance: MEETING_INSTANCE, at: MEETING_PLAYER_TILE, exit: [x, y, z] });
    meeting.scene = scene;
    Scenes.controls(player, true, true);
    Scenes.hideTabs(player);
    meeting.moon = Scenes.actor(scene, MEETING_MOON_NPC_ID, MEETING_MOON_TILE, [1491, 9632]);
    meeting.zuma = Scenes.actor(scene, MEETING_ZUMA_NPC_ID, MEETING_ZUMA_TILE, [1488, 9632]);
    Scenes.later(scene, 5, () => {
      Scenes.camera(player, [1478, 9632, 875], [1493, 9632, 750], { rate: 100, rate2: 100 });
      player.getPacketSender().sendSoundEffect(MEETING_SOUND, 1, 25);
    });
    Scenes.later(scene, 6, () => Scenes.closeFade(player));
    Scenes.later(scene, 12, () => meetingCamera(player, [1475, 9632], 875, 300));
    Scenes.later(scene, 13, () => Scenes.walk(meeting.zuma, MEETING_ZUMA_APPROACH));
    Scenes.later(scene, 15, () => startTranscript(api, player, ZUMA_NPC_ID, PAGE, V_MOON_ECLIPSE_MEET));
  }

  function meetingCamera(player, [x, y], height, cycles) {
    const at = Scenes.tileFor(player, [x, y, 0]);
    player.getPacketSender().sendCameraMoveTo(at.getX(), at.getY(), height,
      { cycles, easing: "ease_in_out_sine", ignoreTerrain: true });
  }

  /**
   * The meeting walks the player and only its last line ends it. A click that dropped the chat would
   * leave the player in the copy, so none is taken.
   */
  const inMeeting = (player) => eclipseMeetings.has(player);

  /** Quest plugins hear this before FreeMovement (plugins/world): keys do not move the player either. */
  function holdMeetingKeyboard({ player, packet }) {
    if (eclipseMeetings.has(player)) packet.active = false;
  }

  /** "Zuma, no! Step back!": the player runs up after Zuma (rec 1693 ticks 3171-3177). */
  function handleEclipseWarnLine({ player }) {
    if (!eclipseMeetings.get(player)?.scene) return;
    meetingCamera(player, [1473, 9632], 800, 200);
    // A blocked queue takes no checkpoints; it is blocked again once the strike is over.
    player.getMovementQueue().setBlockMovement(false);
    Scenes.walk(player, MEETING_PLAYER_STEP);
  }

  /** Rec 1693 ticks 3173-3179: the Moon strikes Zuma, who flees; then the talk carries on. */
  function playEclipseStrike(player, resume) {
    const { scene, moon, zuma } = eclipseMeetings.get(player);
    meetingCamera(player, [1469, 9632], 1200, 90);
    const look = Scenes.tileFor(player, [1488, 9632, 0]);
    player.getPacketSender().sendCameraLookAt(look.getX(), look.getY(), 0, { rate: 1, rate2: 20 });
    if (moon) Scenes.face(moon, [MEETING_ZUMA_APPROACH[0], MEETING_ZUMA_APPROACH[1]]);
    Scenes.later(scene, 1, () => {
      moon?.performAnimation(new Animation(MOON_STRIKE_ANIMATION, 30));
      zuma?.forceChat("I am Zuma, a loyal ser-");
    });
    Scenes.later(scene, 3, () => {
      for (const sound of MEETING_STRIKE_SOUNDS) player.getPacketSender().sendSoundEffect(sound, 1, 0);
      if (!zuma) return;
      zuma.getMovementQueue().reset();
      zuma.exactMove(Scenes.tileFor(player, MEETING_ZUMA_THROWN), { endCycles: KNOCK_CYCLES, angle: 1536 });
      zuma.performAnimation(new Animation(KNOCKED_ANIMATION));
      zuma.forceChat("Argh!");
    });
    Scenes.later(scene, 4, () => {
      player.forceChat("Zuma!");
      Scenes.walk(zuma, MEETING_ZUMA_FLED);
    });
    Scenes.later(scene, 6, () => {
      player.getMovementQueue().reset().setBlockMovement(true);
      zuma?.forceChat("Ahhh!");
      resume();
    });
  }

  /** The last line: the quest steps on, the screen fades, and the player is taken into the arena. */
  function leaveEclipseMeeting(player) {
    const meeting = eclipseMeetings.get(player);
    if (!meeting?.scene) return;
    if (stageOf(player) === STAGE_MOONS) {
      quest.setStage(player, STAGE_MOONS + 1);
      player.setAttribute(ECLIPSE_SEEN_ATTRIBUTE, true);
    }
    Scenes.fade(player, true);
    Scenes.later(meeting.scene, 2, () => {
      Scenes.end(player, false);
      meeting.proceed?.();
      Scenes.fade(player, false);
    });
  }

  /** From the ritual until all three Moons are down (the stage stays 29 after the last, rec 1693). */
  function isMoonFightActive(player) {
    const stage = stageOf(player);
    return stage >= STAGE_RITUAL && stage < STAGE_COMPLETE && !allMoonsDead(player);
  }

  /** The MoonsOfPeril statues let the player in while the quest needs the Moons fought. */
  function handleCanEnter(request) {
    if (!request?.player || !isMoonFightActive(request.player)) return;
    if (stageOf(request.player) === STAGE_RITUAL) quest.setStage(request.player, STAGE_MOONS);
    request.allow = true;
  }

  /** Neypotzli's camps are the MoonsOfPeril plugin's from the camp stage on (10), Moons done included. */
  function handleCampsOpen(request) {
    // The camps' crates, stoves, saplings and river spots work from the camp stage, not only from
    // the ritual (rec 1693 took every kit at stage 23); before it guardGathering stops the player.
    if (request?.player && stageOf(request.player) >= STAGE_CAMPS) request.open = true;
  }

  /** The Moons' HUD shows in Neypotzli from the glyph line (28) on (rec 1693 ticks 2256-3633). */
  function handleHudOpen(request) {
    if (request?.player && stageOf(request.player) >= STAGE_MOONS) request.open = true;
  }

  function handleNpcDeath(event) {
    const npc = event.npc;
    const player = npc?.getOwner?.() ?? (event.killer?.isPlayer?.() ? event.killer : null);
    if (!player) return;
    if (event.npcId === SULPHUR_NAGUA_NPC_ID) handleNaguaDeath(player);
  }

  function handleNaguaDeath(player) {
    if (stageOf(player) !== STAGE_STARTED) return;
    removeTracked(player, "nagua");
    quest.setStage(player, STAGE_NAGUA_KILLED);
    startTranscript(api, player, ATTALA_NPC_ID, PAGE, V_KILLED_NAGUA);
  }

  // Each Moon's line, as rec 1693 sends it (the Eclipse Moon's is the transcript's, no capture has it first or second).
  const MOON_BY_KEY = {
    blood: { bit: MOON_BLOOD_BIT, say: "Thank you, iknil. The Blood Moon of Peril is sufficiently distracted. You should now proceed on to the next one." },
    blue: { bit: MOON_BLUE_BIT, say: "Thank you, iknil. The Blue Moon of Peril is sufficiently distracted. You should now proceed on to the next one." },
    eclipse: { bit: MOON_ECLIPSE_BIT, say: "Thank you, iknil. Eclipse Moon of Peril is sufficiently distracted. You should now proceed on to the next one." },
  };

  /**
   * A Moon subdued (the MoonsOfPeril plugin has already moved the player to a camp). Rec 1693 ticks
   * 2814, 3046 and 3350: no conversation, two chat lines two ticks after the landing - the
   * transcript's message, then Eyatlalli's line for that Moon, or with all three down her "return
   * to me". The stage stays 29 until the finishing talks (tick 3483).
   */
  function handleMoonKilled({ player, moon: key }) {
    const moon = MOON_BY_KEY[key];
    if (!player || !moon || !isMoonFightActive(player) || moonDead(player, moon.bit)) return;
    addMaskBit(player, MOONS_ATTRIBUTE, moon.bit);
    const say = allMoonsDead(player) ? MOONS_DONE_SAY : moon.say;
    Scenes.later(player, MOON_VOICE_TICKS, () => {
      const sender = player.getPacketSender();
      sender.sendTypedMessage(api.core.ChatType.SPAM, MOON_VOICE_MESSAGE);
      sender.sendTypedMessage(api.core.ChatType.NPC_SAY, say, "Eyatlalli");
    });
  }

  // ==========================================================================
  // Session
  // ==========================================================================

  function handleLogin({ player }) {
    migrateLegacyStage(player);
    syncNpcs(player);
    reopenCavern(player);
    syncSiblingVarbits(player);
    refreshQuestList(player);
  }

  /** Old saves used 31 as completion. Do not replay their rewards. */
  function migrateLegacyStage(player) {
    const stage = stageOf(player);
    if (stage >= STAGE_COMPLETE || attributeMask(player, STAGE_SCHEMA_ATTRIBUTE) >= STAGE_SCHEMA_VERSION) return;
    if (stage === STAGE_FINISHED) {
      quest.setStage(player, STAGE_COMPLETE);
    } else if (stage > 0) {
      player.setAttribute(STAGE_SCHEMA_ATTRIBUTE, STAGE_SCHEMA_VERSION);
    }
  }

  function handleLogout({ player }) {
    if (!player) return;
    Scenes.cancel(player);
    eclipseMeetings.delete(player);
    removeAllTracked(player);
  }

  /** ::quest <name> reset clears the quest-owned bits and spawns. */
  function handleStageChanged({ player, key, stage }) {
    if (!player || key !== "perilous_moons" || stage !== 0) return;
    player.setAttribute(CAMPS_ATTRIBUTE, 0);
    player.setAttribute(MURALS_ATTRIBUTE, 0);
    player.setAttribute(MOONS_ATTRIBUTE, 0);
    player.setAttribute(TRIO_ATTRIBUTE, 0);
    player.setAttribute(ECLIPSE_SEEN_ATTRIBUTE, false);
    player.setAttribute(STAGE_SCHEMA_ATTRIBUTE, 0);
    if (Scenes.get(player)) Scenes.end(player, false);
    Scenes.cancel(player);
    eclipseMeetings.delete(player);
    player.getPacketSender().sendCameraReset();
    Scenes.controls(player, false);
    removeAllTracked(player);
    syncSiblingVarbits(player);
  }

  // ==========================================================================
  // Journal and rewards
  // ==========================================================================

  function campJournalLine(player, site) {
    return (campMask(player) & site.bit) !== 0
      ? `<str>${site.name}</str>`
      : `I still need to establish a camp in the <col=800000>${site.name}</col>.`;
  }

  function moonJournalLine(player, label, bit) {
    return moonDead(player, bit)
      ? `<str>${label}</str>`
      : `I still need to face the <col=800000>${label}</col>.`;
  }

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    const history = [
      "<str>I spoke to Zuma and Attala at the entrance to Cam Torum about the Ruins</str>",
      "<str>beneath the city. A Creature escaped from them, and Attala let me into the</str>",
      "<str>city once I had dealt with it.</str>",
    ];
    if (stage >= STAGE_COMPLETE) {
      return [
        ...history,
        "<str>I joined Jessamine's expedition into Neypotzli, helped build the camps and</str>",
        "<str>had the talismans enchanted and infused.</str>",
        "<str>I gathered the ritual items and distracted all three Moons of Peril while</str>",
        "<str>Eyatlalli repaired the seal.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage >= STAGE_FINISHED) {
      return [
        ...history,
        "<str>I gathered the ritual items and distracted all three Moons of Peril while</str>",
        "<str>Eyatlalli repaired the seal.</str>",
        "",
        "I should finish speaking to <col=800000>Eyatlalli</col>.",
      ];
    }
    // The stage stays 29 after the last kill (rec 1693); the journal moves on with the kills.
    if (stage >= STAGE_MOONS_DONE || (stage >= STAGE_RITUAL && allMoonsDead(player))) {
      return [
        ...history,
        "<str>I gathered the ritual items and distracted all three Moons of Peril while</str>",
        "<str>Eyatlalli repaired the seal.</str>",
        "",
        "I should return to the antechamber and speak to Jessamine and Zuma,",
        "then to <col=800000>Eyatlalli</col>.",
      ];
    }
    if (stage >= STAGE_RITUAL) {
      return [
        ...history,
        "<str>Eyatlalli started the ritual and asked me to distract the Moons of Peril.</str>",
        "",
        moonJournalLine(player, "The Blood Moon", MOON_BLOOD_BIT),
        moonJournalLine(player, "The Blue Moon", MOON_BLUE_BIT),
        moonJournalLine(player, "The Eclipse Moon", MOON_ECLIPSE_BIT),
      ];
    }
    if (stage >= STAGE_GATHER) {
      return [
        ...history,
        "<str>Zuma disturbed the seal and Eyatlalli asked me to gather ritual items.</str>",
        "",
        held(player, BREAM_SCALES_ITEM_ID)
          ? "<str>Bream Scales</str>"
          : "I need <col=800000>Bream Scales</col> from a raw bream.",
        held(player, MOSS_LIZARD_TAIL_ITEM_ID)
          ? "<str>Moss Lizard Tail</str>"
          : "I need a <col=800000>Moss Lizard Tail</col> from a moss lizard.",
        held(player, MOONLIGHT_GRUB_PASTE_ITEM_ID)
          ? "<str>Moonlight Grub Paste</str>"
          : "I need <col=800000>Moonlight Grub Paste</col> from a moonlight grub.",
      ];
    }
    if (stage >= STAGE_EYAT_FOUND) {
      return [
        ...history,
        "<str>I used the talismans and found a nagua named Eyatlalli.</str>",
        "",
        "I should return to the Neypotzli Antechamber and see what happened.",
      ];
    }
    if (stage >= STAGE_LOCATE) {
      return [
        ...history,
        "<str>The blacksmith infused the talismans.</str>",
        "",
        "I should use the infused talismans to find the source of power in Neypotzli.",
      ];
    }
    if (stage >= STAGE_INFUSED) {
      return [
        ...history,
        "<str>Nahta enchanted the talismans.</str>",
        "",
        "I should return to Neypotzli and speak to <col=800000>Attala</col>.",
      ];
    }
    if (stage >= STAGE_ENCHANTED) {
      return [
        ...history,
        "",
        "I should take the enchanted talismans to the <col=800000>blacksmith</col>",
        "in Cam Torum's forge.",
      ];
    }
    if (stage >= STAGE_TALISMANS) {
      return [
        ...history,
        "",
        "I should take the talismans to <col=800000>Nahta</col> in Cam Torum's",
        "magic shop and tell him Attala sent me.",
      ];
    }
    if (stage >= STAGE_CAMPS_DONE) {
      return [
        ...history,
        "",
        "I established camps in all three caverns. I should see what",
        "<col=800000>Jessamine</col> has worked out about the inscription.",
      ];
    }
    if (stage >= STAGE_CAMPS) {
      return [
        ...history,
        "<str>Inside the Ruins, Jessamine asked me to establish camps while she works.</str>",
        "",
        ...CAMP_SITES.map((site) => campJournalLine(player, site)),
      ];
    }
    if (stage >= STAGE_TRIO) {
      return [
        ...history,
        "",
        "I entered the Ruins below Cam Torum. I should talk to",
        "<col=800000>Attala</col>, <col=800000>Zuma</col> and <col=800000>Jessamine</col> inside.",
      ];
    }
    if (stage >= STAGE_IN_NEY) {
      return [
        ...history,
        "",
        "Jessamine invited me to join the expedition. When I am ready I can",
        "enter the Ruins in the north of the city.",
      ];
    }
    if (stage >= STAGE_IN_CITY) {
      return [
        ...history,
        "",
        "I was granted access to Cam Torum. I should speak to",
        "<col=800000>Jessamine</col> in the north of the city.",
      ];
    }
    if (stage >= STAGE_NAGUA_KILLED) {
      return [
        ...history,
        "<str>I dealt with the Creature that had escaped from the Ruins.</str>",
        "",
        "I should return to <col=800000>Attala</col> and let her know.",
      ];
    }
    if (stage >= STAGE_STARTED) {
      return [
        "<str>I spoke to Zuma and Attala at the entrance to Cam Torum. A Creature</str>",
        "<str>escaped from the Ruins beneath the city and Attala asked me to deal with it.</str>",
        "",
        "I can find it by the <col=800000>mountain outflow spring</col>, north east of the",
        "city entrance.",
      ];
    }
    return [
      "I can start this quest by talking to <col=800000>Zuma</col> and",
      "<col=800000>Attala</col> at the entrance to Cam Torum.",
    ];
  }

  function grantReward(player) {
    const skills = player.getSkillManager();
    skills.addExperiences(Skill.SLAYER, 40000);
    skills.addExperiences(Skill.RUNECRAFTING, 5000);
    skills.addExperiences(Skill.HUNTER, 5000);
    skills.addExperiences(Skill.FISHING, 5000);
  }

  // ==========================================================================
  // Registration
  // ==========================================================================

  api.persistAttribute(CAMPS_ATTRIBUTE);
  api.persistAttribute(MURALS_ATTRIBUTE);
  api.persistAttribute(MOONS_ATTRIBUTE);
  api.persistAttribute(TRIO_ATTRIBUTE);
  api.persistAttribute(ECLIPSE_SEEN_ATTRIBUTE);
  api.persistAttribute(BUILDERS_FINAL_DAWN_ATTRIBUTE, false);
  api.persistAttribute(STAGE_SCHEMA_ATTRIBUTE, 0);

  quest = registerQuest(api, {
    key: "perilous_moons",
    name: "Perilous Moons",
    varpId: PMOON_VARP,
    varbitId: PMOON_QUEST_VARBIT,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 2,
    xpRewards: [
      { skillId: Skill.SLAYER.getIndex(), amount: 40000, label: "Slayer" },
      { skillId: Skill.RUNECRAFTING.getIndex(), amount: 5000, label: "Runecraft" },
      { skillId: Skill.HUNTER.getIndex(), amount: 5000, label: "Hunter" },
      { skillId: Skill.FISHING.getIndex(), amount: 5000, label: "Fishing" },
    ],
    otherRewards: ["Access to Neypotzli"],
    rewardOrder: ["other", "xp"], // rsprox 226/1693 tick 3511
    buildJournal,
    onReward: grantReward,
  });

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:hook", handleStartHook);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onCustomEvent("quest:stage-changed", handleStageChanged);
  api.onItemAction(handleItemAction);
  api.onItemOnNpc(handleItemOnNpc);
  api.onItemOnItem(handleItemOnItem);
  api.onObjectInteraction(handleObjectInteraction);
  api.onObjectInteraction("Camp spot", { Build: handleBuildCamp });
  api.onNpcDeath(handleNpcDeath);
  api.onNpcInteraction("Builder", { "Talk-to": talkBuilder });
  api.onNpcInteraction("Zuma", { "Talk-to": talkZuma });
  api.onNpcInteraction("Eyatlalli", { "Talk-to": talkEyatlalli });
  api.onCustomEvent("moons-of-peril:before-enter", handleBeforeMoonEnter);
  holdSceneClicks(api, inMeeting);
  api.onCustomEvent("player:movement-input", holdMeetingKeyboard);
  api.onCustomEvent("moons-of-peril:can-enter", handleCanEnter);
  api.onCustomEvent("moons-of-peril:killed", handleMoonKilled);
  api.onCustomEvent("moons-of-peril:camps-open", handleCampsOpen);
  api.onCustomEvent("moons-of-peril:hud-open", handleHudOpen);
  api.onCustomEvent("cam-torum:arrived", handleCamTorumArrival);
  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(handleLogout);
};
