/**
 * Temple of the Eye (members).
 *
 * The words come from the "Temple of the Eye" transcript page
 * (data/definitions/npc-dialogues.json; https://oldschool.runescape.wiki/w/Transcript:Temple_of_the_Eye)
 * and the OSRS Wiki quest page / quick guide. This plugin supplies the per-stage
 * variant selection for Persten, the Mage of Zamorak, the Tea Seller, the Dark
 * Mage, Sedridor, Traiborn and the six apprentice spawns, the prose-condition
 * answers, the hand-ins, the Abyss energy puzzle, the Temple of the Eye tutorial
 * interactions and the completion reward.
 *
 * Stages are the real varbit 13738 "tote" values, cross-checked against RuneLite
 * Quest Helper's step map (pinned commit 06da90f, TempleOfTheEye.java):
 *   0 not started (declining keeps 0)
 *   5 accepted; show the eye amulet to the Mage of Zamorak
 *  10 the Mage appraised the amulet and wants a bucket of water and strong tea
 *  15 the tea is in hand; return to the Mage
 *  20 the Mage drank the tea and offers a one-time Abyss teleport
 *  25 in the Abyss; talk to the Dark Mage
 *  30 the Dark Mage is working on the amulet; the six energies are active
 *  35 work out the energy order
 *  40 the order is solved; claim the incantation
 *  45 take the incantation back to Persten
 *  50 Persten has copied it and asks for the amulet back
 *  55 the amulet is back with Persten
 *  60 head to Archmage Sedridor in the Wizards' Tower basement
 *  65 Sedridor has the incantation; speak to Traiborn
 *  70 Traiborn wants his three apprentices' riddle solved
 *  75 the three riddles have been seen; tell Traiborn the answer
 *  80 Traiborn's fireworks solved the riddle; return to Sedridor
 *  85 Sedridor is ready to attempt the incantation
 *  90 the incantation cutscene has begun
 *  95 the portal to the Temple of the Eye is open
 * 100 explore the temple and speak to the three apprentices
 * 105 speak to Persten about the markings
 * 110 the vision is over; regroup with the others
 * 115 the Great Guardian asks for the cells to be used (tutorial)
 * 120 the rift is sealed and Sedridor's cutscene plays
 * 125 Sedridor's debrief; 130 complete (captured 125 -> 130)
 *
 * The Guardians of the Rift tutorial keeps its own progress attribute so the
 * quest varbit stays at 115 for its whole duration. Live's finer tutorial varbit
 * 13759 is sent from a second attribute that moves as the captured lines show.
 * The third power-up moves the quest to 120 and the closing scene to 125. tote
 * stays 105 through the vision and moves to 110 with the rift scene.
 *
 * Rewards per the OSRS Wiki: 1 Quest Point, 5,000 Runecraft experience (a further
 * 4,210 is gained during the quest; capture 1693 gives it step by step: 30 for each weak cell
 * placed or assembled, 230 and 250 at the altars, 750, 750 and 1,650 for the power-ups, 100 for
 * the medium guardian and 110 for the strengthened barrier. The rev 242 captures 105707, 105815,
 * 106125 and 106181 give only the 3,880 from the altars and power-ups; the Wiki's 4,210 is kept),
 * access to the Guardians of the Rift minigame and a medium pouch
 * (if not already owned).
 *
 * Source: OSRS Wiki (https://oldschool.runescape.wiki/w/Temple_of_the_Eye and
 * /Quick_guide, /Transcript:Temple_of_the_Eye); ids from scripts/lookup-gameval.ts,
 * the cache dumps and the npc/item/object identifier files.
 *
 * Scenes follow captures 105707, 105815, 106125, 106181 (rev 242) and 1693: each cut
 * fades to black, swaps the private instance two ticks later and fades back in. The
 * temple, vision, tutorial and incantation basement are copies of cache template
 * squares; coordinates here are those source tiles.
 *
 * Gaps / approximations:
 * - Enter the Abyss is a real prerequisite. The Mage of Zamorak is left to that
 *   miniquest until it is complete, so legacy saves that started or finished
 *   Temple of the Eye before Enter the Abyss existed can still complete it.
 *   The 10 Runecrafting requirement is enforced through the transcript's own
 *   condition (unboosted level).
 * - The rift tutorial's fight uses the captured casts, paths, sequences and cadence,
 *   but the damage rolls are ranges seen in the captures, not live's formula.
 * - Live also plays its tutorial music inside the two altars; here the altars keep
 *   their own.
 * - The arriving party's southern portal loc and the loc live adds along the temple's
 *   y=5680 while exploring are not placed.
 * - The three apprentice riddles use cache interface 291 (captured if_opensub
 *   id=291, text children 5-16, close child 3); "see the puzzle again" reopens it.
 * - Cut-scene speech is chatbox dialogue with the captured chatheads and camera tracks.
 * - The Dark Mage energy puzzle uses the cache's six multi-loc objects around the
 *   Abyss centre (map ids 43842-43847 at the captured tiles); their per-energy
 *   varbit 13747-13752 selects the base (1) or white (2) transform. A per-player
 *   random order is kept in a persisted attribute, so two players can solve it at
 *   once. A wrong touch resets the marked prefix; all six clear on completion.
 * - Wizard Persten, the tower apprentices, the temple apprentices and the Great
 *   Guardian are owner-only quest spawns standing where capture 1693's varbit-driven
 *   multi-NPCs (11458-11461, tote 70-90 or 85-90) stand. The Mage of Zamorak is the world
 *   spawn (3229, cache child 2582), as captured.
 * - Altar trips use the real Mind/Water Altar maps through the tutorial's opened
 *   Guardian of Mind/Water; crafting guardian essence is handled by this quest
 *   before the Runecrafting plugin's generic altar handler, and the altars' exit
 *   portals return to the temple during the tutorial.
 * - Persten's and Sedridor's post-quest variants are only played while this
 *   quest is complete (the pages are shared with other content). The Mage of
 *   Zamorak's ordinary post-quest talk is his own page's dialogue (Enter the
 *   Abyss owns its selection); this quest only records his incantation topic
 *   being chosen, for Sedridor's tower topic and his first/repeat split there.
 * - The Abyss one-time teleport from the Mage of Zamorak is handled here; the
 *   Runecrafting plugin's Abyss teleport (the "Teleport" option) is left alone.
 * - The six journal objectives are ordered by the canonical stage. Every
 *   state-changing transcript action and hand-in checks that stage and the items
 *   the step consumes, so a skipped or replayed line cannot advance the quest.
 * - A lost eye amulet or Abyssal incantation comes back through the transcript's own
 *   "lost it" branches (Persten, the Dark Mage). Both are destroyed on hand-in, on
 *   completion, and on the next login of a completed save; the tutorial's buckets,
 *   tea and cells are consumed by their steps.
 */
const { died, onTheWay } = require("../../world/Landing");
const CameraShake = require("../../interface/CameraShake.plugin");

module.exports = function registerTempleOfTheEyeQuest(api) {
  const {
    Animation,
    GameObject,
    Graphic,
    Item,
    ItemIdentifiers,
    Location,
    NpcIdentifiers,
    ObjectDefinition,
    ObjectIdentifiers,
    ObjectManager,
    Skill,
    TemplatedInstanceArea,
  } = api.core;
  const { registerQuest, loadTranscripts, startTranscript } = require("../QuestRuntime");
  const { maySetOff, talkMaySetOff, placeOf } = require("../../world/LastClick");
  const { createQuestScenes, standsIn, holdSceneClicks } = require("../QuestScenes");
  const Scenes = createQuestScenes(api, {});
  const CAPTURE_TEMPLATES = require("../data/temple-of-the-eye-templates.json").scenes;
  const ARRIVAL_VARIANT = "enter-the-gate-temple-of-the-eye-cutscene";
  const ARRIVAL_CAMERA_NPC = 716; // capture1693: invisible local-player stand-in
  const ARRIVAL_PORTAL_GRAPHIC = 2066;
  const LOCATOR_ANIMATION = 725;
  const LOCATOR_GRAPHIC = 2068;
  const IGNORE_CLIPPING_FLAG = "movement:ignore-clipping";

  const PAGE = "Temple of the Eye";
  const MAGE_PAGE = "Mage of Zamorak";
  const recordedHead = require("./ChatHeads.TempleOfTheEye");

  // "tote" varbit (varp 3405 bits 0-8); the varp is shared with the other tote_*
  // bits, so the stage must be written as a varbit.
  const VARP_TOTE = 3405;
  const VARBIT_TOTE = 13738;
  const TOWER_PUZZLE_VARBITS = { cordelia: 13744, felix: 13743, tamara: 13742 };
  const TEMPLE_SEEN_VARBITS = { cordelia: 13756, felix: 13755, tamara: 13754 };
  const PUZZLE_GROUP = 291; // captured if_opensub id=291; children 5-16 are the riddle text
  const PUZZLE_CLOSE_UID = (PUZZLE_GROUP << 16) | 3;
  const PUZZLE_LINES = {
    felix: ["", "", "", "Water is six and Mind is eight.", "", "A thingummywut is less than two Body and more than", "two Earth.", "", "What is a thingummywut?", "", "", ""],
    tamara: ["", "", "", "Earth is five and Air is three.", "", "A thingummywut is less than three Fire and more than", "one Mind.", "", "What is a thingummywut?", "", "", ""],
    cordelia: ["", "", "", "Fire is four and Body is seven.", "", "A thingummywut is less than three Water and more", "than three Air.", "", "What is a thingummywut?", "", "", ""],
  };

  const STAGE_STARTED = 5;
  const STAGE_APPRAISED = 10;
  const STAGE_TEA_GIVEN = 15;
  const STAGE_TEA_DRUNK = 20;
  const STAGE_IN_ABYSS = 25;
  const STAGE_DARK_MAGE = 30;
  const STAGE_ENERGY = 35;
  const STAGE_ENERGY_DONE = 40;
  const STAGE_INCANTATION = 45;
  const STAGE_COPIED = 50;
  const STAGE_AMULET_RETURNED = 55;
  const STAGE_TOWER = 60;
  const STAGE_SEDRIDOR = 65;
  const STAGE_TRAIBORN = 70;
  const STAGE_RIDDLE = 75;
  const STAGE_RIDDLE_TOLD = 80;
  const STAGE_RIDDLE_DONE = 85;
  const STAGE_INCANTATION_READY = 90;
  const STAGE_PORTAL_OPEN = 95;
  const STAGE_TEMPLE = 100;
  const STAGE_APPRENTICES = 105;
  const STAGE_VISION = 110;
  const STAGE_GUARDIAN = 115;
  const STAGE_CLOSED = 120;
  const STAGE_FINAL = 125;
  const STAGE_COMPLETE = 130;

  // The six journal objectives, in the only order the stages allow. `at` is the
  // stage on which the objective is complete; the journal strikes it through.
  const OBJECTIVES = [
    { at: STAGE_APPRAISED, text: "Investigate the eye amulet with Wizard Persten." },
    { at: STAGE_TEA_DRUNK, text: "Bring Herbert, the Mage of Zamorak, a bucket of water and a strong cup of tea." },
    { at: STAGE_ENERGY_DONE, text: "Solve the Dark Mage's rune-order puzzle in the Abyss." },
    { at: STAGE_PORTAL_OPEN, text: "Open the Wizards' Tower portal." },
    { at: STAGE_GUARDIAN, text: "Explore the Temple of the Eye." },
    { at: STAGE_COMPLETE, text: "Complete the Guardians of the Rift tutorial to close the rift." },
  ];

  // Transcript message steps that change quest state. They are routed through
  // handleMessageStep even if a caller omits the dialogue runner's `kind`.
  const MESSAGE_STEP_IDS = new Set([
    "MMRv1P", "pNBge3", "wIL3wh", "FJLAsS", "QDRpz2", "L04HOi", "4t9kd_",
    "BOdA6N", "5f9QJZ", "PRt-AR", "qOBPPr", "9mZfyI", "SzAddC", "MZvnSC",
    "VVjWKh", "dFEOfF", "7fimNu", "anGHDo", "LUkI-K",
  ]);

  // Guardians of the Rift tutorial progress (the quest varbit stays at 115).
  const TUTORIAL_ATTRIBUTE = "temple-of-the-eye:tutorial";
  const STAGE_SCHEMA_ATTRIBUTE = "temple-of-the-eye:stage-schema";
  const STAGE_SCHEMA_VERSION = 2;
  const TUTORIAL_VARBIT = 13759; // "GotR tutorial progress", captured in 5s to 115
  const TUTORIAL_START = 0;
  const TUTORIAL_FELIX = 5;
  const TUTORIAL_TAMARA = 10;
  const TUTORIAL_CELL = 15;
  const TUTORIAL_PILE_ONE = 20;
  const TUTORIAL_PILES = 25;
  const TUTORIAL_ESSENCE = 30;
  const TUTORIAL_MIND_STONES = 35;
  const TUTORIAL_REPOWERED = 40;
  const TUTORIAL_POWERED_ONE = 45;
  const TUTORIAL_WATER_STONES = 50;
  const TUTORIAL_POWERED_TWO = 55;
  const TUTORIAL_MEDIUM_GUARDIAN = 60;
  const TUTORIAL_WATER_STONES_TWO = 65;
  const TUTORIAL_MEDIUM_CELL = 70;
  const TUTORIAL_CLOSED = 115;
  const AIR_GUARDIAN_MADE_VARBIT = 13761;
  const MIND_GUARDIAN_MADE_VARBIT = 13760;
  const WORKBENCH_FOUND_VARBIT = 13763;
  const BARRIER_CHAT_VARBIT = 13764;
  // The live step each progress value has reached at the least.
  const PROGRESS_STEPS = {
    [TUTORIAL_FELIX]: 15, [TUTORIAL_TAMARA]: 20, [TUTORIAL_CELL]: 30, [TUTORIAL_PILE_ONE]: 45,
    [TUTORIAL_PILES]: 50, [TUTORIAL_ESSENCE]: 55, [TUTORIAL_MIND_STONES]: 60, [TUTORIAL_REPOWERED]: 70,
    [TUTORIAL_POWERED_ONE]: 75, [TUTORIAL_WATER_STONES]: 80, [TUTORIAL_POWERED_TWO]: 85,
    [TUTORIAL_MEDIUM_GUARDIAN]: 95, [TUTORIAL_WATER_STONES_TWO]: 100, [TUTORIAL_MEDIUM_CELL]: 105,
    [TUTORIAL_CLOSED]: 115,
  };

  // NPC ids.
  const PERSTEN_ALKHARID_NPC_ID = NpcIdentifiers.WIZARD_PERSTEN; // 11436
  const PERSTEN_TOWER_NPC_ID = NpcIdentifiers.WIZARD_PERSTEN_2; // 11437
  const PERSTEN_CUTSCENE_NPC_ID = NpcIdentifiers.WIZARD_PERSTEN_3; // 11438
  const PERSTEN_TEMPLE_NPC_ID = NpcIdentifiers.WIZARD_PERSTEN_4; // 11439
  // The world spawns (cache multi-NPCs; capture 1693 talks to 3229 at the chapel).
  const WILDERNESS_MAGE_PARENT_NPC_ID = 3228;
  const CHAPEL_MAGE_PARENT_NPC_ID = 3229;
  const MAGE_OF_ZAMORAK_NPC_IDS = new Set([
    NpcIdentifiers.MAGE_OF_ZAMORAK, // 2580
    NpcIdentifiers.MAGE_OF_ZAMORAK_2, // 2581
    NpcIdentifiers.MAGE_OF_ZAMORAK_3, // 2582
    NpcIdentifiers.MAGE_OF_ZAMORAK_4, // 4936
    NpcIdentifiers.MAGE_OF_ZAMORAK_5, // 4937
    NpcIdentifiers.MAGE_OF_ZAMORAK_6, // 4938
    WILDERNESS_MAGE_PARENT_NPC_ID,
    CHAPEL_MAGE_PARENT_NPC_ID,
  ]);
  const DARK_MAGE_NPC_ID = NpcIdentifiers.DARK_MAGE; // 2583
  const TEA_SELLER_NPC_ID = NpcIdentifiers.TEA_SELLER; // 8687
  const SEDRIDOR_NPC_IDS = new Set([
    NpcIdentifiers.ARCHMAGE_SEDRIDOR, // 11432
    NpcIdentifiers.ARCHMAGE_SEDRIDOR_2, // 11433
    NpcIdentifiers.ARCHMAGE_SEDRIDOR_3, // 11450
  ]);
  const TRAIBORN_NPC_ID = NpcIdentifiers.WIZARD_TRAIBORN; // 5081
  const TRAIBORN_CUTSCENE_NPC_ID = NpcIdentifiers.WIZARD_TRAIBORN_2; // 11449
  const CORDELIA_TOWER_NPC_ID = NpcIdentifiers.APPRENTICE_CORDELIA; // 11443
  const CORDELIA_CUTSCENE_NPC_ID = NpcIdentifiers.APPRENTICE_CORDELIA_2; // 11444
  const CORDELIA_TEMPLE_NPC_ID = NpcIdentifiers.APPRENTICE_CORDELIA_3; // 11445
  const FELIX_TOWER_NPC_ID = NpcIdentifiers.APPRENTICE_FELIX_2; // 11446
  const FELIX_CUTSCENE_NPC_ID = NpcIdentifiers.APPRENTICE_FELIX_3; // 11447
  const FELIX_TEMPLE_NPC_ID = NpcIdentifiers.APPRENTICE_FELIX_4; // 11448
  const TAMARA_TOWER_NPC_ID = NpcIdentifiers.APPRENTICE_TAMARA; // 11440
  const TAMARA_CUTSCENE_NPC_ID = NpcIdentifiers.APPRENTICE_TAMARA_2; // 11441
  const TAMARA_TEMPLE_NPC_ID = NpcIdentifiers.APPRENTICE_TAMARA_3; // 11442
  const GREAT_GUARDIAN_NPC_ID = NpcIdentifiers.THE_GREAT_GUARDIAN_3; // 11456
  const GREAT_GUARDIAN_SCENE_NPC_ID = 11455; // no ops: the rift scenes' Guardian
  const ZACHARIAH_NPC_ID = 11451; // captured chatheads; the cache names both "Mysterious Voice"
  const ALIYA_NPC_ID = 11452;
  const SCENE_WALKER_NPC_ID = 11454;
  const SCENE_ABYSSAL_GUARDIAN_NPC_ID = 11453;
  const ABYSSAL_LEECH_NPC_ID = 11407;
  const ABYSSAL_WALKER_NPC_ID = 11406;
  const ABYSSAL_GUARDIAN_NPC_ID = 11405;
  const STRONG_BARRIER_NPC_ID = 11421;
  const WEAK_BARRIER_NPC_ID = 11419; // captured under the tutorial's barrier
  const WEAK_ELEMENTAL_GUARDIAN_NPC_ID = NpcIdentifiers.WEAK_ELEMENTAL_GUARDIAN; // 11414
  const WEAK_CATALYTIC_GUARDIAN_NPC_ID = NpcIdentifiers.WEAK_CATALYTIC_GUARDIAN; // 11408
  const MEDIUM_ELEMENTAL_GUARDIAN_NPC_ID = NpcIdentifiers.MEDIUM_ELEMENTAL_GUARDIAN; // 11415

  const MY_NPC_IDS = new Set([
    PERSTEN_ALKHARID_NPC_ID,
    PERSTEN_TOWER_NPC_ID,
    PERSTEN_CUTSCENE_NPC_ID,
    PERSTEN_TEMPLE_NPC_ID,
    ...MAGE_OF_ZAMORAK_NPC_IDS,
    NpcIdentifiers.MAGE_OF_ZAMORAK_2,
    NpcIdentifiers.MAGE_OF_ZAMORAK_3,
    NpcIdentifiers.MAGE_OF_ZAMORAK_4,
    NpcIdentifiers.MAGE_OF_ZAMORAK_5,
    NpcIdentifiers.MAGE_OF_ZAMORAK_6,
    DARK_MAGE_NPC_ID,
    TEA_SELLER_NPC_ID,
    NpcIdentifiers.ARCHMAGE_SEDRIDOR,
    NpcIdentifiers.ARCHMAGE_SEDRIDOR_2,
    NpcIdentifiers.ARCHMAGE_SEDRIDOR_3,
    TRAIBORN_NPC_ID,
    TRAIBORN_CUTSCENE_NPC_ID,
    CORDELIA_TOWER_NPC_ID,
    CORDELIA_CUTSCENE_NPC_ID,
    CORDELIA_TEMPLE_NPC_ID,
    FELIX_TOWER_NPC_ID,
    FELIX_CUTSCENE_NPC_ID,
    FELIX_TEMPLE_NPC_ID,
    TAMARA_TOWER_NPC_ID,
    TAMARA_CUTSCENE_NPC_ID,
    TAMARA_TEMPLE_NPC_ID,
    NpcIdentifiers.THE_GREAT_GUARDIAN,
    NpcIdentifiers.THE_GREAT_GUARDIAN_2,
    GREAT_GUARDIAN_NPC_ID,
  ]);

  // Items.
  const EYE_AMULET_ITEM_ID = ItemIdentifiers.EYE_AMULET; // 26903
  const STRONG_CUP_OF_TEA_ITEM_ID = ItemIdentifiers.STRONG_CUP_OF_TEA; // 26904
  const ABYSSAL_INCANTATION_ITEM_ID = ItemIdentifiers.ABYSSAL_INCANTATION; // 26905
  const BUCKET_OF_WATER_ITEM_ID = ItemIdentifiers.BUCKET_OF_WATER; // 1929
  const GUARDIAN_FRAGMENTS_ITEM_ID = ItemIdentifiers.GUARDIAN_FRAGMENTS; // 26878
  const GUARDIAN_ESSENCE_ITEM_ID = ItemIdentifiers.GUARDIAN_ESSENCE; // 26879
  const CATALYTIC_GUARDIAN_STONE_ITEM_ID = ItemIdentifiers.CATALYTIC_GUARDIAN_STONE; // 26880
  const ELEMENTAL_GUARDIAN_STONE_ITEM_ID = ItemIdentifiers.ELEMENTAL_GUARDIAN_STONE; // 26881
  const UNCHARGED_CELL_ITEM_ID = ItemIdentifiers.UNCHARGED_CELL; // 26882
  const WEAK_CELL_ITEM_ID = ItemIdentifiers.WEAK_CELL; // 26883
  const MEDIUM_CELL_ITEM_ID = ItemIdentifiers.MEDIUM_CELL; // 26884
  const PORTAL_TALISMAN_WATER_ITEM_ID = ItemIdentifiers.PORTAL_TALISMAN_WATER_; // 26888
  const CHISEL_ITEM_ID = ItemIdentifiers.CHISEL; // 1755
  const MEDIUM_POUCH_ITEM_ID = ItemIdentifiers.MEDIUM_POUCH; // 5510
  const MEDIUM_POUCH_ITEM_ID_2 = ItemIdentifiers.MEDIUM_POUCH_2; // 5511
  const MIND_RUNE_ITEM_ID = ItemIdentifiers.MIND_RUNE; // 558
  const WATER_RUNE_ITEM_ID = ItemIdentifiers.WATER_RUNE; // 555

  const TUTORIAL_ITEM_IDS = [
    GUARDIAN_FRAGMENTS_ITEM_ID,
    GUARDIAN_ESSENCE_ITEM_ID,
    CATALYTIC_GUARDIAN_STONE_ITEM_ID,
    ELEMENTAL_GUARDIAN_STONE_ITEM_ID,
    UNCHARGED_CELL_ITEM_ID,
    WEAK_CELL_ITEM_ID,
    MEDIUM_CELL_ITEM_ID,
    PORTAL_TALISMAN_WATER_ITEM_ID,
  ];

  // Objects.
  const CHAOS_ALTAR_OBJECT_ID = ObjectIdentifiers.CHAOS_ALTAR; // the Zamorakian chapel altar
  const ABYSS_CENTRE_RIFT_OBJECT_ID = ObjectIdentifiers.ABYSSAL_RIFT; // Abyss centre
  const TEMPLE_RIFT_OBJECT_IDS = new Set([
    ObjectIdentifiers.ABYSSAL_RIFT_2,
    ObjectIdentifiers.ABYSSAL_RIFT_3,
  ]);
  const ALTAR_MIND_OBJECT_ID = ObjectIdentifiers.ALTAR_34; // 34761
  const ALTAR_WATER_OBJECT_ID = ObjectIdentifiers.ALTAR_35; // 34762
  const ALTAR_EXIT_MIND_OBJECT_ID = ObjectIdentifiers.PORTAL_40; // 34749
  const ALTAR_EXIT_WATER_OBJECT_ID = ObjectIdentifiers.PORTAL_41; // 34750
  const TEMPLE_EXIT_OBJECT_ID = ObjectIdentifiers.PORTAL_101; // 43692
  const BLUE_PORTAL_OBJECT_ID = ObjectIdentifiers.PORTAL_106; // 43767, the cutscene's portal; no ops
  // The basement loc 43841 is a stool until tote passes 90, then this Enter portal (cache).
  const BASEMENT_PORTAL_OBJECT_ID = 43765;
  const BASEMENT_PORTAL_PARENT_OBJECT_ID = 43841;
  const GUARDIAN_OF_MIND_OPEN_OBJECT_ID = 43822;
  const GUARDIAN_OF_MIND_CLOSED_OBJECT_ID = 43813;
  const GUARDIAN_OF_WATER_OPEN_OBJECT_ID = 43821;
  const GUARDIAN_OF_WATER_CLOSED_OBJECT_ID = 43810;
  const WEAK_CELL_TILE_OBJECT_ID = 43740;
  const MEDIUM_CELL_TILE_OBJECT_ID = 43741;
  const WEAK_BARRIER_OBJECT_ID = 43745;
  const MEDIUM_BARRIER_OBJECT_ID = 43747;
  const GUARDIAN_PARTS_OBJECT_IDS = new Set([
    ObjectIdentifiers.GUARDIAN_PARTS, // 43715
    ObjectIdentifiers.GUARDIAN_PARTS_2, // 43716
    ObjectIdentifiers.GUARDIAN_REMAINS, // 43717
    ObjectIdentifiers.GUARDIAN_REMAINS_2, // 43718
    ObjectIdentifiers.LARGE_GUARDIAN_REMAINS, // 43719
    ObjectIdentifiers.HUGE_GUARDIAN_REMAINS, // 43720
  ]);
  const ESSENCE_PILE_ELEMENTAL_OBJECT_ID = ObjectIdentifiers.ESSENCE_PILE_ELEMENTAL_; // 43722
  const ESSENCE_PILE_CATALYTIC_OBJECT_ID = ObjectIdentifiers.ESSENCE_PILE_CATALYTIC_; // 43723
  const UNCHARGED_CELLS_OBJECT_ID = ObjectIdentifiers.UNCHARGED_CELLS; // 43731
  const UNCHARGED_CELLS_OBJECT_ID_2 = ObjectIdentifiers.UNCHARGED_CELLS_2; // 43732
  const WEAK_CELLS_OBJECT_ID = ObjectIdentifiers.WEAK_CELLS; // 43733
  const INACTIVE_CELL_TILE_OBJECT_ID = ObjectIdentifiers.INACTIVE_CELL_TILE; // 43738
  const INACTIVE_CELL_TILE_OBJECT_ID_2 = ObjectIdentifiers.INACTIVE_CELL_TILE_2; // 43739
  const WORKBENCH_OBJECT_ID = ObjectIdentifiers.WORKBENCH_21; // 43754
  const FLOOR_CHISEL_OBJECT_ID = ObjectIdentifiers.COL_FF9040_CHISEL_COL; // 47501

  // The cache places six multi-loc energy objects in the Abyss. The map ids are
  // 43842-43847; their varbit 13747-13752 selects the visible base (43768-43773,
  // value 1) or white (43774-43779, value 2) transform, exactly as captured in
  // 1693 and highlighted by Quest Helper's TOTE_ABYSSAL_ENERGY_*_VIS ids.
  const ENERGY_SPOTS = [
    { name: "earth", id: 43842, varbit: 13747, x: 3040, y: 4834 },
    { name: "cosmic", id: 43843, varbit: 13748, x: 3041, y: 4832 },
    { name: "death", id: 43844, varbit: 13749, x: 3037, y: 4832 },
    { name: "nature", id: 43845, varbit: 13750, x: 3038, y: 4830 },
    { name: "law", id: 43846, varbit: 13751, x: 3038, y: 4834 },
    { name: "fire", id: 43847, varbit: 13752, x: 3040, y: 4830 },
  ];
  const ENERGY_IDS = new Set(ENERGY_SPOTS.map((spot) => spot.id));

  // Tiles.
  const PERSTEN_ALKHARID_TILE = { x: 3284, y: 3231, z: 0 };
  const BASEMENT_PERSTEN_TILE = { x: 3105, y: 9570, z: 0 };
  const BASEMENT_PORTAL_TILE = { x: 3104, y: 9574, z: 0 };
  const INCANTATION_ANIMATION_ID = 1818;
  const INCANTATION_GRAPHIC_ID = 2067;
  const BASEMENT_LANDING_TILE = { x: 3104, y: 9573, z: 0 };
  const INCANTATION_SCENE = [
    { key: "incantation-tamara", id: TAMARA_CUTSCENE_NPC_ID, x: 3103, y: 9572, z: 0 },
    { key: "incantation-felix", id: FELIX_CUTSCENE_NPC_ID, x: 3104, y: 9572, z: 0 },
    { key: "incantation-cordelia", id: CORDELIA_CUTSCENE_NPC_ID, x: 3105, y: 9572, z: 0 },
    { key: "incantation-traiborn", id: TRAIBORN_CUTSCENE_NPC_ID, x: 3106, y: 9570, z: 0 },
    { key: "incantation-sedridor", id: NpcIdentifiers.ARCHMAGE_SEDRIDOR_3, x: 3104, y: 9570, z: 0 },
    { key: "incantation-persten", id: PERSTEN_CUTSCENE_NPC_ID, x: 3106, y: 9573, z: 0 },
  ];
  const TOWER_ENTRANCE_TILE = { x: 3104, y: 3163, z: 0 };
  // Capture 1693 addnpc coords (not Quest Helper's interaction WorldPoints).
  const CORDELIA_TOWER_TILE = { x: 3110, y: 3161, z: 1 };
  const FELIX_TOWER_TILE = { x: 3111, y: 3163, z: 1 };
  const TAMARA_TOWER_TILE = { x: 3113, y: 3163, z: 1 };
  const MIND_ALTAR_TILE = { x: 2793, y: 4828, z: 0 };
  const WATER_ALTAR_TILE = { x: 2726, y: 4832, z: 0 };
  const MINIGAME_LOBBY_TILE = { x: 3615, y: 9470, z: 0 }; // Wiki: in front of the temple's portal

  // The untouched temple (capture 1693 rebased onto its template square).
  const TEMPLE_ARRIVAL_TILE = { x: 2399, y: 5651, z: 0 };
  const TEMPLE_EXPLORE_TILE = { x: 2399, y: 5639, z: 0 };
  const ARRIVAL_PORTAL_TILE = { x: 2400, y: 5630, z: 0 };
  const TEMPLE_ARRIVAL_STOP_TILE = { x: 2400, y: 5637, z: 0 };
  const PERSTEN_TEMPLE_TILE = { x: 2400, y: 5667, z: 0 };
  const FELIX_TEMPLE_TILE = { x: 2401, y: 5644, z: 0 };
  const TAMARA_TEMPLE_TILE = { x: 2384, y: 5657, z: 0 };
  const CORDELIA_TEMPLE_TILE = { x: 2398, y: 5676, z: 0 };
  const VISION_TILE = { x: 2400, y: 5738, z: 0 };
  // Capture 1693: 11 ticks after arriving the player walks seven tiles south to the stone while the
  // camera pans after them; the voices start 24 ticks after arriving.
  const VISION_STONE_TILE = { x: 2400, y: 5731, z: 0 };
  const VISION_WALK_TICKS = 11;
  const VISION_VOICES_TICKS = 24;
  const VISION_VARIANT = "enter-the-gate-talking-to-wizard-persten-after-speaking-with-the-apprentices";
  const RIFT_SCENE_TILE = { x: 2398, y: 5669, z: 0 };
  // Raw capture1693 ticks4483..4499: step out of the southern portal before speaking.
  const ARRIVAL_CAST = [
    { key: "arrival-persten", id: PERSTEN_CUTSCENE_NPC_ID, x: 2398, y: 5637, z: 0, face: 1,
      arrival: { spawn: 15, walk: 20, x: 2398, y: 5630, faceX: 2398, faceY: 5635 } },
    { key: "arrival-felix", id: FELIX_CUTSCENE_NPC_ID, x: 2399, y: 5635, z: 0, face: 1,
      arrival: { spawn: 23, walk: 26, x: 2399, y: 5630, faceX: 2399, faceY: 5635 } },
    { key: "arrival-cordelia", id: CORDELIA_CUTSCENE_NPC_ID, x: 2400, y: 5635, z: 0, face: 1,
      arrival: { spawn: 23, walk: 26, x: 2400, y: 5630, faceX: 2400, faceY: 5635 } },
    { key: "arrival-tamara", id: TAMARA_CUTSCENE_NPC_ID, x: 2398, y: 5635, z: 0, face: 1,
      arrival: { spawn: 25, walk: 27, x: 2398, y: 5630, faceX: 2398, faceY: 5635 } },
  ];
  const RIFT_CAST = [
    { key: "rift-cordelia", id: CORDELIA_CUTSCENE_NPC_ID, x: 2397, y: 5670, z: 0, faceTile: { x: 2398, y: 5671, z: 0 } },
    { key: "rift-persten", id: PERSTEN_CUTSCENE_NPC_ID, x: 2399, y: 5672, z: 0, faceTile: { x: 2399, y: 5671, z: 0 } },
    { key: "rift-tamara", id: TAMARA_CUTSCENE_NPC_ID, x: 2400, y: 5669, z: 0, faceTile: { x: 2400, y: 5670, z: 0 } },
    { key: "rift-felix", id: FELIX_CUTSCENE_NPC_ID, x: 2401, y: 5670, z: 0, faceTile: { x: 2400, y: 5671, z: 0 } },
  ];
  // The six creatures that pour out of the rift, each `delay` ticks after the first, walking south.
  const RIFT_CREATURES = [
    { key: "rift-guardian-1", id: SCENE_ABYSSAL_GUARDIAN_NPC_ID, x: 2400, y: 5685, z: 0, delay: 0 },
    { key: "rift-walker-1", id: SCENE_WALKER_NPC_ID, x: 2398, y: 5685, z: 0, delay: 0 },
    { key: "rift-guardian-2", id: SCENE_ABYSSAL_GUARDIAN_NPC_ID, x: 2397, y: 5685, z: 0, delay: 1 },
    { key: "rift-walker-2", id: SCENE_WALKER_NPC_ID, x: 2399, y: 5685, z: 0, delay: 2 },
    { key: "rift-walker-3", id: SCENE_WALKER_NPC_ID, x: 2401, y: 5685, z: 0, delay: 3 },
    { key: "rift-guardian-3", id: SCENE_ABYSSAL_GUARDIAN_NPC_ID, x: 2398, y: 5685, z: 0, delay: 3 },
  ];
  const RIFT_CREATURE_ROW = 5678;
  const CREATURE_DEATHS = new Map([[SCENE_ABYSSAL_GUARDIAN_NPC_ID, 2189], [SCENE_WALKER_NPC_ID, 2194]]);
  const SCENE_GUARDIAN_TILE = { x: 2397, y: 5661, z: 0 };
  const CLOSING_CAST = [
    { key: "closing-guardian", id: GREAT_GUARDIAN_SCENE_NPC_ID, ...SCENE_GUARDIAN_TILE, face: 1,
      faceTile: { x: 2399, y: 5680, z: 0 } },
    { key: "closing-cordelia", id: CORDELIA_CUTSCENE_NPC_ID, x: 2397, y: 5670, z: 0, face: 6,
      faceTile: { x: 2399, y: 5663, z: 0 } },
    { key: "closing-tamara", id: TAMARA_CUTSCENE_NPC_ID, x: 2400, y: 5669, z: 0, face: 6,
      faceTile: { x: 2399, y: 5663, z: 0 } },
    { key: "closing-felix", id: FELIX_CUTSCENE_NPC_ID, x: 2404, y: 5670, z: 0, face: 3,
      walkTo: { x: 2401, y: 5670, z: 0 }, faceTile: { x: 2401, y: 5670, z: 0 } },
  ];

  // The tutorial's temple.
  const TUTORIAL_ARRIVAL_TILE = { x: 2463, y: 5733, z: 0 };
  const GREAT_GUARDIAN_TILE = { x: 2461, y: 5725, z: 0 };
  const FELIX_TUTORIAL_TILE = { x: 2464, y: 5712, z: 0 };
  const TAMARA_TUTORIAL_TILE = { x: 2462, y: 5734, z: 0 };
  const CORDELIA_TUTORIAL_TILE = { x: 2466, y: 5733, z: 0 };
  const CHISEL_GROUND_TILE = { x: 2465, y: 5708, z: 0 };
  const PICKAXE_GROUND_TILE = { x: 2461, y: 5708, z: 0 };
  const CELL_TILE = { x: 2463, y: 5734, z: 0 };
  const BARRIER_TILE = { x: 2462, y: 5735, z: 0 };
  const CREATURE_SPAWN_TILE = { x: 2463, y: 5746, z: 0 };
  const CREATURE_ATTACK_TILE = { x: 2463, y: 5738, z: 0 };
  const BARRIER_TARGET_TILE = { x: 2463, y: 5736, z: 0 };
  // Where each risen guardian fights from, and the walk from its pile there (captured).
  const GUARDIAN_POSTS = {
    "guardian-elemental": { x: 2464, y: 5738 },
    "guardian-catalytic": { x: 2458, y: 5737 },
    "guardian-medium": { x: 2465, y: 5739 },
  };
  const GUARDIAN_PATHS = {
    "guardian-elemental": [[2466, 5715], [2470, 5715], [2474, 5719], [2474, 5722], [2475, 5723], [2475, 5731],
      [2476, 5732], [2476, 5733], [2471, 5738], [2470, 5739], [2467, 5739], [2466, 5738], [2464, 5738]],
    "guardian-catalytic": [[2459, 5715], [2456, 5715], [2454, 5717], [2454, 5719], [2451, 5722], [2451, 5734],
      [2454, 5737], [2458, 5737]],
    "guardian-medium": [[2466, 5715], [2470, 5715], [2473, 5718], [2473, 5721], [2476, 5724], [2476, 5733],
      [2471, 5738], [2470, 5739], [2469, 5739], [2468, 5738], [2467, 5739], [2466, 5740], [2465, 5739]],
  };
  // The cast live rebuilds after each altar trip: [key, npc, spawn x/y, then walk x/y].
  const RETURN_CASTS = {
    mind: {
      creatures: [["creature-a", ABYSSAL_LEECH_NPC_ID, 2464, 5739, 2464, 5738], ["creature-b", ABYSSAL_LEECH_NPC_ID, 2462, 5739, 2460, 5738]],
      guardians: { "guardian-elemental": [2468, 5737, 2465, 5738], "guardian-catalytic": [2458, 5737, 2458, 5737] },
    },
    water: {
      creatures: [["creature-a", ABYSSAL_WALKER_NPC_ID, 2464, 5739, 2464, 5738], ["creature-b", ABYSSAL_WALKER_NPC_ID, 2462, 5739, 2460, 5738]],
      guardians: { "guardian-elemental": [2468, 5737, 2465, 5738], "guardian-catalytic": [2458, 5737, 2458, 5737] },
    },
    last: {
      creatures: [["creature-a", ABYSSAL_GUARDIAN_NPC_ID, 2464, 5739, 2463, 5738], ["creature-b", ABYSSAL_GUARDIAN_NPC_ID, 2462, 5739, 2461, 5740]],
      guardians: { "guardian-medium": [2468, 5737, 2465, 5738], "guardian-catalytic": [2458, 5737, 2458, 5737] },
    },
  };
  const FIGHT_KEYS = ["creature-a", "creature-b", "guardian-elemental", "guardian-catalytic", "guardian-medium"];
  const ELEMENTAL_PILE_TILE = { x: 2466, y: 5714, z: 0 };
  const CATALYTIC_PILE_TILE = { x: 2459, y: 5714, z: 0 };
  // The hint arrow's captured tile, height and place on the tile (2 centre, 3 west, 4 east, 6 north).
  const HINTS = {
    weakCells: [2466, 5710, 128, 6],
    elementalPile: [2466, 5714, 64, 6],
    catalyticPile: [2460, 5714, 64, 6],
    cellTile: [2463, 5734, 32, 2],
    remains: [2450, 5715, 128, 3],
    workbench: [2460, 5710, 128, 6],
    unchargedCells: [2466, 5712, 128, 4],
    mindPortal: [2460, 5719, 128, 4],
    waterPortal: [2471, 5724, 128, 6],
  };
  const ALTAR_HINTS = {
    mind: { near: [2793, 4828], altar: [2786, 4841, 128], exit: [2793, 4827, 32] },
    water: { near: [2726, 4832], altar: [2716, 4836, 128], exit: [2727, 4832, 32] },
  };
  const MIND_GUARDIAN_LOC = { x: 2460, y: 5718, z: 0, face: 2 };
  const WATER_GUARDIAN_LOC = { x: 2471, y: 5724, z: 0, face: 1 };
  const MIND_RETURN_TILE = { x: 2461, y: 5720, z: 0 };
  const WATER_RETURN_TILE = { x: 2470, y: 5725, z: 0 };

  // Live copies these cache template squares into an instance; standing on the real squares
  // puts the quest's temple, the Stone of Jas vision and the tutorial's arena in sight of one
  // another. Each gets its own copy, so the vision is the stone in a void and the tutorial
  // cannot show the other copies.
  const TEMPLE_SCENE_SOURCE = { x: 2368, y: 5632, widthChunks: 8, heightChunks: 8 };
  const VISION_SCENE_SOURCE = { x: 2368, y: 5696, widthChunks: 8, heightChunks: 8 };
  const TUTORIAL_SCENE_SOURCE = { x: 2432, y: 5696, widthChunks: 8, heightChunks: 8 };
  // "Jas!" puts the player back at the markings, beside Persten (live shows the temple on the
  // vision instance's upper floor).
  const VISION_RETURN_TILE = { x: 2399, y: 5667, z: 0 };
  // The incantation plays in a private copy of the basement (capture 105815's rebuild).
  const INCANTATION_SCENE_SOURCE = { x: 3088, y: 9544, widthChunks: 6, heightChunks: 6 };
  const INCANTATION_PLAYER_TILE = { x: 3102, y: 9570, z: 0 };
  const MARKINGS_TILE = { x: 2399, y: 5667, z: 0 };

  // Captured sequences, sounds and scripts (ids from rsprox 1693 and the minigame's own captures).
  const SEQ_TAKE_FROM_TABLE = 9401;
  const SEQ_PICKUP_FLOOR = 827;
  const SEQ_CARVE_GUARDIAN = 9462;
  const SEQ_GUARDIAN_RISES = 9380;
  const GUARDIAN_RISE_TICKS = 4;
  const RISEN_RESET_DELAY = 95;
  const SEQ_CHISEL_ESSENCE = 9365;
  const SEQ_RUNECRAFT = 791;
  const SEQ_POWER_UP = 9361;
  const SEQ_GUARDIAN_APPEARS = 9376;
  const SEQ_LEECH_ATTACK = 9387;
  const SEQ_RIFT_GUARDIAN_ATTACK = 9383;
  const SEQ_CATALYTIC_GUARDIAN_ATTACK = 9382;
  const BARRIER_HEADBAR = { id: 16, width: 50 };
  const SPLAT_DAMAGE = 17;
  const SPLAT_BLOCKED = 13;
  const SPLAT_HEAL = 6;
  const PROJECTILE_ABYSSAL_SPIT = 2065;
  const SOUND_ABYSSAL_SPIT = 5452;
  // Per fighter: its attack and defend sequences, and the hitpoints live's bars run on.
  const FIGHTERS = new Map([
    [ABYSSAL_LEECH_NPC_ID, { attack: SEQ_LEECH_ATTACK, defend: 9388, hitpoints: 5 }],
    [ABYSSAL_WALKER_NPC_ID, { attack: 9390, defend: 9391, hitpoints: 30, floor: 8 }],
    [ABYSSAL_GUARDIAN_NPC_ID, { attack: 9394, defend: 9395, hitpoints: 50, floor: 8 }],
    [WEAK_ELEMENTAL_GUARDIAN_NPC_ID, { attack: SEQ_RIFT_GUARDIAN_ATTACK, defend: 9384, hitpoints: 10 }],
    [WEAK_CATALYTIC_GUARDIAN_NPC_ID, { attack: SEQ_CATALYTIC_GUARDIAN_ATTACK, defend: 9385, hitpoints: 10, ranged: true }],
    [MEDIUM_ELEMENTAL_GUARDIAN_NPC_ID, { attack: SEQ_RIFT_GUARDIAN_ATTACK, defend: 9384, hitpoints: 20, floor: 15 }],
  ]);
  const GFX_RUNECRAFT = 186;
  const SOUND_TABLE = 2581;
  const SOUND_CELL_PLACED = 5455;
  const SOUND_CELL_RECHARGE = 5428;
  const SOUND_CELL_STRENGTHEN = 5441;
  const SOUND_SCRAPE = 942;
  const SOUND_CARVE = 2586;
  const SOUND_INVENTORY_FULL = 2277;
  const MAX_STACK = 2147483647;
  const SOUND_GUARDIAN_LIVES = 956;
  const SOUND_FRAGMENT = 3600;
  const SOUND_CRAFT = 2710;
  const SOUND_PORTAL = 1098;
  const SOUND_POWER_UP = 5369;
  const SOUND_RIFT_BEAM = 5406;
  const SOUND_RIFT_SEALS = 5474;
  // Temple cutscenes (captures 105707, 105815, 106125, 106181 and 1693).
  const MUSIC_TEMPLE = 719;
  const MUSIC_VISION = 147;
  const MUSIC_PREPARE = 718; // "The Guardians Prepare"
  const MUSIC_GUARDIANS = 720; // "Guardians of the Rift"
  const SCENE_MUSIC = { temple: MUSIC_TEMPLE, vision: MUSIC_VISION, tutorial: MUSIC_GUARDIANS };
  const VISION_TINT = [0, 0, 5461, 170, 80]; // script 948: fade in to a dim blue and stay
  const SOUND_PORTAL_ARRIVAL = 198;
  const SOUND_CAST = 202;
  const SOUND_RUMBLE = 1465;
  const SOUND_DEBRIS = 360;
  const SOUND_RIFT_OPENS = 5349;
  const SOUND_DRAGGED = 1629;
  const SOUND_CORDELIA_CAST = 1659;
  const SOUND_CORDELIA_HITS = [237, 234];
  const SOUND_GUARDIAN_RETURNS = 4497;
  const SOUND_BASEMENT_PORTAL = 5350;
  const SEQ_REVEAL = 725;
  const GFX_REVEAL = 2069;
  const SEQ_DRAGGED = 9398;
  const SEQ_CORDELIA_CAST = 811;
  const GFX_CREATURE_ARRIVES = 409;
  const GFX_CREATURE_STRUCK = 76;
  const SEQ_GUARDIAN_SEALS = 9371;
  const PROJECTILE_DEBRIS = 645;
  const GFX_DEBRIS_LANDS = 305;
  const GFX_BEAM = 2064;
  const GFX_BEAM_END = 157;
  const SEQ_RIFT_CLOSES = 9357;
  const RIFT_LOC = { id: 43713, x: 2396, y: 5686, face: 0 };
  const RIFT_CLOSED_LOC_ID = 29733;
  const RIFT_OPEN_EDGE_ID = 43688;
  const RIFT_EDGE_TILES = [2397, 2398, 2399];
  const RIFT_EDGE_Y = 5684;
  // [ticks after the rumble starts, from x, from y, to x, to y, landing cycle]
  const RUMBLE_DEBRIS = [
    [0, 2403, 5670, 2404, 5671, 23], [0, 2396, 5678, 2397, 5677, 26], [1, 2394, 5671, 2393, 5672, 20],
    [1, 2406, 5676, 2407, 5675, 30], [1, 2398, 5672, 2398, 5673, 16], [2, 2401, 5674, 2402, 5674, 16],
    [2, 2390, 5675, 2391, 5675, 31], [3, 2404, 5677, 2403, 5677, 25], [3, 2395, 5675, 2395, 5676, 25],
  ];
  // Stages 0-95 (captures 105707, 105815, 106125, 106181 and 1693).
  const SOUND_AMULET_APPRAISED = 142;
  const SOUND_TEA_DRUNK = 2401;
  const SOUND_WATER_THROWN = 2496;
  const SOUND_DARK_MAGE_CAST = 144;
  const SOUND_ENERGIES_APPEAR = 5346;
  const SOUND_ENERGY_RIGHT = 4794;
  const SOUND_ENERGY_WRONG = 5348;
  const SOUND_ENERGIES_SOLVED = 5347;
  const SOUND_PERSTEN_CAST = 141;
  const SOUND_INCANTATION = 199;
  const SOUND_INCANTATION_PORTAL = 203;
  const SOUND_FIREWORK = 2396;
  const SOUND_FIREWORK_BURST = 2384;
  const SEQ_FIREWORKS = 818;
  const GFX_FIREWORK = 199;
  // Captured firework pairs, two ticks apart, on the tower's first floor.
  const FIREWORK_TILES = [
    [[3111, 3164], [3112, 3161]],
    [[3110, 3161], [3113, 3163]],
    [[3113, 3161], [3111, 3163]],
  ];
  // The one-time teleports, from the "Yes." click: the cast at +1, the player at +3, arrival at +6.
  const TELEPORT_CAST = { animation: 1818, graphic: 343, sound: 199 };
  const TELEPORT_LEAVE = { animation: 1816, graphic: 342, height: 92, sound: 200 };
  const TELEPORT_LINE = "Veniens! Sallakar! Rinnesset!";
  const ABYSS_ARRIVAL_AREA = { minX: 3039, maxX: 3040, minY: 4836, maxY: 4838 };
  const TOWER_ARRIVAL_AREA = { minX: 3112, maxX: 3114, minY: 3168, maxY: 3169 };
  const EMPTY_BUCKET_ITEM_ID = ItemIdentifiers.BUCKET; // 1925
  const START_PROMPT = "Start the Temple of the Eye quest?";
  const OVERLAY_ATMOSPHERE_UID = (161 << 16) | 1;
  const OVERLAY_INTERFACE = 745; // gotr_overlay
  const OVERLAY_PORTAL_SCRIPT = 5984;
  const FADE_UID = (161 << 16) | 1;
  const FADE_INTERFACE = 174;
  const FADE_SCRIPT = 948;
  const OVERLAY_REMOVE_SCRIPT = 5985;
  const MIND_OVERLAY = [44092, 16293385];
  const WATER_OVERLAY = [44091, 527582];

  const LIVE_TEMPLE = { minX: 3584, maxX: 3647, minY: 9472, maxY: 9535 };
  const FRAGMENTS_A_ROUND = 5;
  const MINING_XP = 5;
  const PILE_CRAFTING_XP = 80;
  const PILE_RESPAWN_TICKS = 6;
  const NPC_VIEW_TILES = 15;

  // Persisted attributes.
  const ASKED_WHO_ATTRIBUTE = "quest.temple_of_the_eye.asked-who";
  const DECLINED_ATTRIBUTE = "temple-of-the-eye:declined";
  const AMULET_GIVEN_ATTRIBUTE = "quest.temple_of_the_eye.amulet-given";
  const INCANTATION_GIVEN_ATTRIBUTE = "quest.temple_of_the_eye.incantation-given";
  const BASEMENT_PORTAL_OPEN_ATTRIBUTE = "temple-of-the-eye:basement-portal-open";
  const TEA_ATTRIBUTE = "quest.temple_of_the_eye.tea"; // 0 none, 1 seller gave, 2 mage drank
  const TELEPORT_ATTRIBUTE = "quest.temple_of_the_eye.teleports"; // bit 1 Abyss, bit 2 tower
  const DARK_MAGE_ATTRIBUTE = "quest.temple_of_the_eye.dark-mage"; // 0 none, 1 puzzle, 2 solved
  const ENERGY_ORDER_ATTRIBUTE = "quest.temple_of_the_eye.energy-order";
  const ENERGY_PROGRESS_ATTRIBUTE = "quest.temple_of_the_eye.energy-progress";
  const TOWER_SEEN_ATTRIBUTE = "quest.temple_of_the_eye.tower-apprentices";
  const TEMPLE_SEEN_ATTRIBUTE = "quest.temple_of_the_eye.temple-apprentices";
  const MIND_BRIEFED_ATTRIBUTE = "quest.temple_of_the_eye.mind-briefed";
  const MAGE_POSTQUEST_ATTRIBUTE = "quest.temple_of_the_eye.mage-postquest";
  const FELIX_CELLS_ATTRIBUTE = "temple-of-the-eye:felix-cells";
  const FELIX_BENCH_ATTRIBUTE = "temple-of-the-eye:felix-bench";
  const TUTORIAL_STEP_ATTRIBUTE = "temple-of-the-eye:tutorial-step"; // live's tote_rift_tutorial
  const WATER_CLOSED_ATTRIBUTE = "temple-of-the-eye:water-portal-closed";

  const ABYSS_TELEPORT_BIT = 1;
  const TOWER_TELEPORT_BIT = 2;
  const CORDELIA_BIT = 1;
  const FELIX_BIT = 2;
  const TAMARA_BIT = 4;

  const RUNECRAFTING_REQUIREMENT = 10;
  const THINGUMMYWUT = 11; // the three cards' answer

  // Per-player quest spawns (owner-only), keyed by player.
  const spawns = new Map();
  const basementPortalByPlayer = new WeakMap();
  const tutorialLocs = new Map();
  const scenePhases = new WeakMap(); // the running temple scene: "vision", "rift" or "rift-open"
  const tutorialActions = new WeakMap();
  const assemblingGuardian = new WeakSet();
  const tutorialFights = new WeakMap();
  const incantationPlaying = new WeakSet();
  const sceneAreas = new Map(); // player -> { temple, vision, tutorial }
  const arrivals = new WeakMap();
  const sceneKinds = new Map(); // player -> "temple" | "vision" | "tutorial"

  /** A private copy of one of the temple's cache squares (live's instance). */
  class TempleSceneArea extends TemplatedInstanceArea {
    constructor(owner, name, source, palette) {
      super(palette?.widthChunks ?? source.widthChunks, palette?.heightChunks ?? source.heightChunks);
      this.owner = owner;
      this.sceneName = name;
      this.playable = source;
      this.sourceX = palette?.x ?? source.x;
      this.sourceY = palette?.y ?? source.y;
      this.sourceWidth = (palette?.widthChunks ?? source.widthChunks) * 8;
      this.sourceHeight = (palette?.heightChunks ?? source.heightChunks) * 8;
      if (palette) {
        for (const [plane, x, y, sourceChunkX, sourceChunkY, sourcePlane, rotation] of palette.chunks) {
          this.setChunk(plane, x, y, { sourceChunkX, sourceChunkY, sourcePlane, rotation });
        }
      } else {
        for (let plane = 0; plane < 4; plane++) {
          for (let x = 0; x < source.widthChunks; x++) for (let y = 0; y < source.heightChunks; y++) {
            this.setChunk(plane, x, y, { sourceChunkX: (source.x >> 3) + x,
              sourceChunkY: (source.y >> 3) + y, sourcePlane: plane, rotation: 0 });
          }
        }
      }
    }
    contains(location) {
      // Extra recorded scenery is visible; ordinary movement retains the original room boundary.
      const x = location.getX() - this.getBaseX() + this.sourceX;
      const y = location.getY() - this.getBaseY() + this.sourceY;
      // The arriving player comes out of the portal six tiles south of the room.
      const south = arrivals.get(this.owner)?.outside ? 4 : 0;
      return x >= this.playable.x && x < this.playable.x + this.playable.widthChunks * 8
        && y >= this.playable.y - south && y < this.playable.y + this.playable.heightChunks * 8
        && location.getZ() >= 0 && location.getZ() < 4;
    }
    process(actor) {
      super.process(actor);
      const arrival = arrivals.get(actor);
      if (actor === this.owner && arrival?.area === this) validArrival(actor, arrival);
    }
    postLeave(actor, logout) {
      const arriving = actor === this.owner && arrivals.get(actor)?.area === this;
      if (arriving) {
        finishArrival(actor);
        for (const member of ARRIVAL_CAST) setSpawn(actor, member.key, null, false);
      }
      super.postLeave(actor, logout);
      // The quest's own moves take the scene's kind off first.
      const kind = actor === this.owner && !logout ? currentSceneKind(actor) : null;
      if ((arriving || kind === "incantation") && kind && sceneAreas.get(actor)?.[kind] === this) movedOut(actor);
    }
    getName() { return this.sceneName; }
    getMusicTrack() { return this.musicTrack ?? null; }
    /** Whether a source-map tile belongs to this copy. */
    coversSource(tile) {
      return tile.x >= this.sourceX && tile.x < this.sourceX + this.sourceWidth
        && tile.y >= this.sourceY && tile.y < this.sourceY + this.sourceHeight;
    }
    sourceTile(x, y, z = 0) { return this.tile(x - this.sourceX, y - this.sourceY, z); }
    canTeleport() { return false; }
  }

  function sceneAreasFor(player) {
    let scenes = sceneAreas.get(player);
    if (!scenes) {
      scenes = {};
      sceneAreas.set(player, scenes);
    }
    return scenes;
  }

  function ensureSceneArea(player, kind) {
    const scenes = sceneAreasFor(player);
    let area = scenes[kind];
    if (!area || area.isDestroyed()) {
      const source = kind === "tutorial" ? TUTORIAL_SCENE_SOURCE
        : kind === "vision" ? VISION_SCENE_SOURCE
        : kind === "incantation" ? INCANTATION_SCENE_SOURCE : TEMPLE_SCENE_SOURCE;
      const name = kind === "tutorial" ? "Temple of the Eye (tutorial)"
        : kind === "incantation" ? "Temple of the Eye (incantation)"
        : kind === "vision" ? "Temple of the Eye (vision)" : "Temple of the Eye";
      area = new TempleSceneArea(player, name, source, CAPTURE_TEMPLATES[kind]);
      scenes[kind] = area;
    }
    return area;
  }

  function currentSceneKind(player) {
    return sceneKinds.get(player) ?? null;
  }

  function currentSceneArea(player) {
    const kind = currentSceneKind(player);
    if (!kind) return null;
    const area = sceneAreas.get(player)?.[kind];
    return area && !area.isDestroyed() && player.getPrivateArea?.() === area ? area : null;
  }

  /** Swaps the player's copy; the caller moves them in afterwards. */
  function setSceneMusic(player, track) {
    const area = currentSceneArea(player);
    if (area) area.musicTrack = track;
  }

  /** A cutscene's client side: no movement or minimap, hidden menus and closed side tabs. */
  const cinematicTabs = new WeakSet();

  function cinematic(player, on) {
    Scenes.controls(player, on, true);
    if (on) {
      cinematicTabs.add(player);
      Scenes.hideTabs?.(player);
    } else if (cinematicTabs.delete(player) && player.getSpellbook) {
      Scenes.restoreTabs?.(player);
    }
  }

  /**
   * A cutscene ends from its own last lines: a click that dropped the chat would leave the player in it, locked,
   * tinted and with the side tabs closed. Only while its chat is up: with none, there is nothing for a click to end.
   */
  const inSceneTalk = (player) => cinematicTabs.has(player) && player.getDialogueManager().isActive();

  /** Live's cut: fade to black, the change two ticks later, then the fade back in. */
  function transition(player, change, then) {
    Scenes.fade?.(player, true);
    Scenes.later(player, 2, () => {
      change();
      Scenes.later(player, 2, () => {
        Scenes.fade?.(player, false);
        then?.();
      });
    });
  }

  function switchScene(player, kind) {
    if (!kind) return leaveScene(player);
    if (currentSceneKind(player) === kind && currentSceneArea(player)) return currentSceneArea(player);
    finishArrival(player);
    clearSpawns(player);
    clearTutorialLocs(player);
    const oldKind = currentSceneKind(player);
    const old = sceneAreas.get(player)?.[oldKind];
    sceneKinds.delete(player);
    if (old && !old.isDestroyed() && player.getPrivateArea?.() === old) old.leave(player, false);
    const area = ensureSceneArea(player, kind);
    area.musicTrack = SCENE_MUSIC[kind];
    area.enter(player);
    sceneKinds.set(player, kind);
    return area;
  }

  function leaveScene(player) {
    finishArrival(player);
    const kind = currentSceneKind(player);
    clearSpawns(player);
    clearTutorialLocs(player);
    const area = sceneAreas.get(player)?.[kind];
    sceneKinds.delete(player);
    if (area && !area.isDestroyed() && player.getPrivateArea?.() === area) area.leave(player, false);
  }

  function destroyScenes(player) {
    clearSpawns(player);
    clearTutorialLocs(player);
    const scenes = sceneAreas.get(player);
    if (scenes) {
      for (const area of Object.values(scenes)) if (area && !area.isDestroyed()) area.destroy();
      sceneAreas.delete(player);
    }
    sceneKinds.delete(player);
  }

  /** A source-map tile in the player's current instance, or the tile unchanged outside one. */
  function sceneLocation(player, tile) {
    const area = currentSceneArea(player);
    if (!area || !area.coversSource(tile)) return new Location(tile.x, tile.y, tile.z ?? 0);
    return area.sourceTile(tile.x, tile.y, tile.z ?? 0);
  }

  let quest = null;
  let transcripts = null;

  // ---------------------------------------------------------------------------
  // Small helpers
  // ---------------------------------------------------------------------------

  const has = (player, itemId, amount = 1) => player.getInventory().getAmount(itemId) >= amount;
  const give = (player, itemId, amount = 1) => player.getInventory().adds(itemId, amount);
  const take = (player, itemId, amount = 1) => player.getInventory().deleteNumber(itemId, amount);

  function stageOf(player) {
    return quest.getStage(player);
  }

  function stageBetween(player, min, max) {
    const stage = stageOf(player);
    return stage >= min && stage < max;
  }

  function meetsStartRequirements(player) {
    const level = player.getSkillManager().getMaxLevel(Skill.RUNECRAFTING);
    return Number(level) >= RUNECRAFTING_REQUIREMENT && hasAbyssAccess(player);
  }

  function takeAll(player, itemId) {
    const amount = player.getInventory().getAmount(itemId);
    if (amount > 0) player.getInventory().deleteNumber(itemId, amount);
  }

  function removeItem(player, itemId) {
    takeAll(player, itemId);
  }

  /** Quest-only items leave the inventory for good once their hand-in is done. */
  function clearConsumedQuestItems(player) {
    const stage = stageOf(player);
    if (stage >= STAGE_AMULET_RETURNED || quest.isComplete(player)) removeItem(player, EYE_AMULET_ITEM_ID);
    if (stage >= STAGE_SEDRIDOR || quest.isComplete(player)) removeItem(player, ABYSSAL_INCANTATION_ITEM_ID);
  }

  function giveQuestItem(player, itemId) {
    if (has(player, itemId)) return false;
    if (freeSlots(player) === 0) {
      player.sendMessage("You need a free inventory space for that.");
      return false;
    }
    give(player, itemId);
    return true;
  }

  function objectiveLines(stage) {
    return OBJECTIVES.map((objective, index) => {
      const done = stage >= objective.at;
      const text = `Objective ${index + 1}: ${objective.text}`;
      return done ? `<str>${text}</str>` : text;
    });
  }

  function setStage(player, value) {
    if (quest.getStage(player) !== value) quest.setStage(player, value);
    player.setAttribute(STAGE_SCHEMA_ATTRIBUTE, STAGE_SCHEMA_VERSION);
    syncSpawns(player);
  }

  /**
   * Older builds tracked this quest on an invented 1-26 scale. Map those saves
   * once onto the real varbit values (and the tutorial's own progress). New
   * saves carry the schema marker as soon as they leave stage 0.
   */
  const LEGACY_STAGES = {
    1: [5],
    2: [10],
    3: [20],
    4: [45],
    5: [60],
    6: [65],
    7: [75],
    8: [85],
    9: [95],
    10: [100],
    11: [115, TUTORIAL_START],
    12: [115, TUTORIAL_FELIX],
    13: [115, TUTORIAL_TAMARA],
    14: [115, TUTORIAL_CELL],
    15: [115, TUTORIAL_PILE_ONE],
    16: [115, TUTORIAL_PILES],
    17: [115, TUTORIAL_ESSENCE],
    18: [115, TUTORIAL_MIND_STONES],
    19: [115, TUTORIAL_REPOWERED],
    20: [115, TUTORIAL_POWERED_ONE],
    21: [115, TUTORIAL_WATER_STONES],
    22: [115, TUTORIAL_POWERED_TWO],
    23: [115, TUTORIAL_MEDIUM_GUARDIAN],
    24: [115, TUTORIAL_WATER_STONES_TWO],
    25: [115, TUTORIAL_MEDIUM_CELL],
    26: [130],
  };

  function migrateLegacyStage(player) {
    const stage = stageOf(player);
    if (stage === 0 || attributeNumber(player, STAGE_SCHEMA_ATTRIBUTE) >= STAGE_SCHEMA_VERSION) return;
    const target = LEGACY_STAGES[stage];
    if (!target) return;
    quest.setStage(player, target[0]);
    if (target[1] !== undefined) setTutorialProgress(player, target[1]);
    player.setAttribute(STAGE_SCHEMA_ATTRIBUTE, STAGE_SCHEMA_VERSION);
    syncSpawns(player);
  }

  function tutorialProgress(player) {
    return attributeNumber(player, TUTORIAL_ATTRIBUTE);
  }

  function setTutorialProgress(player, value) {
    player.setAttribute(TUTORIAL_ATTRIBUTE, value);
    sendTutorialVarbits(player);
    if (inTutorial(player)) {
      syncTutorialScene(player);
      tutorialHint(player);
    }
  }

  /**
   * Live's tote_rift_tutorial counts finer steps than the quest's own progress (most move as a
   * conversation line shows). It is never behind what the progress already proves.
   */
  function tutorialStep(player) {
    const progress = tutorialProgress(player);
    const recorded = attributeNumber(player, TUTORIAL_STEP_ATTRIBUTE);
    // A save from before the steps were recorded already had these portals open.
    const earlier = (progress === TUTORIAL_ESSENCE && flag(player, MIND_BRIEFED_ATTRIBUTE) && 60)
      || (recorded === 0 && progress === TUTORIAL_POWERED_ONE && 80) || 0;
    return Math.max(recorded, PROGRESS_STEPS[progress] ?? 0, earlier);
  }

  function setTutorialStep(player, value) {
    if (!inTutorial(player) || value <= attributeNumber(player, TUTORIAL_STEP_ATTRIBUTE)) return;
    player.setAttribute(TUTORIAL_STEP_ATTRIBUTE, value);
    sendTutorialVarbits(player);
    syncTutorialScene(player);
    tutorialHint(player);
  }

  function sendTutorialVarbits(player) {
    const step = tutorialStep(player);
    const sender = player.getPacketSender();
    sender.sendVarbit(TUTORIAL_VARBIT, step);
    const progress = tutorialProgress(player);
    sender.sendVarbit(AIR_GUARDIAN_MADE_VARBIT, progress >= TUTORIAL_PILE_ONE ? 1 : 0);
    sender.sendVarbit(MIND_GUARDIAN_MADE_VARBIT, progress >= TUTORIAL_PILES ? 1 : 0);
    sender.sendVarbit(WORKBENCH_FOUND_VARBIT, flag(player, FELIX_BENCH_ATTRIBUTE) ? 1 : 0);
    sender.sendVarbit(BARRIER_CHAT_VARBIT, step >= PROGRESS_STEPS[TUTORIAL_MEDIUM_CELL] ? 1 : 0);
  }

  function inTutorial(player) {
    return stageOf(player) === STAGE_GUARDIAN;
  }

  function attributeNumber(player, key) {
    const value = Number(player.getAttribute(key));
    return Number.isFinite(value) ? value : 0;
  }

  function setFlag(player, key, on = true) {
    player.setAttribute(key, on ? 1 : 0);
  }

  function flag(player, key) {
    return attributeNumber(player, key) === 1;
  }

  function bitSet(player, key, bit) {
    return (attributeNumber(player, key) & bit) !== 0;
  }

  function setBit(player, key, bit) {
    player.setAttribute(key, attributeNumber(player, key) | bit);
  }

  function freeSlots(player) {
    const inventory = player.getInventory();
    return typeof inventory.getFreeSlots === "function" ? inventory.getFreeSlots() : inventory.isFull() ? 0 : 1;
  }

  /** Any pickaxe the player can use, as Mining judges them (crystal, infernal, 3rd age... not only bronze to rune). */
  function hasPickaxe(player) {
    const request = { player, pickaxe: null };
    api.emitCustomEvent("mining:best-pickaxe", request);
    return request.pickaxe != null;
  }

  function isQuestComplete(player, key) {
    const request = { player, key };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  /** The real prerequisite: Enter the Abyss (which itself requires Rune Mysteries). */
  function hasAbyssAccess(player) {
    return isQuestComplete(player, "enter_the_abyss");
  }

  function teaState(player) {
    return attributeNumber(player, TEA_ATTRIBUTE);
  }

  function darkMageState(player) {
    return attributeNumber(player, DARK_MAGE_ATTRIBUTE);
  }

  function teleports(player) {
    return attributeNumber(player, TELEPORT_ATTRIBUTE);
  }

  function questPage() {
    if (!transcripts) transcripts = loadTranscripts(api);
    return transcripts?.[PAGE];
  }

  function variantSteps(variant) {
    const steps = questPage()?.variants?.[variant];
    return Array.isArray(steps) ? steps : [];
  }

  /** The NPC a player last talked to, so a step's cast animation lands on the right one. */
  const talkingTo = new WeakMap();

  /** The quest's own spawn under `npcId` if there is one, else the world NPC being talked to. */
  function actorFor(player, npcId) {
    for (const npc of spawns.get(player)?.values() ?? []) {
      if (npc.getId?.() === npcId) return npc;
    }
    return talkingTo.get(player) ?? null;
  }

  function play(player, npcId, variant, select) {
    return startTranscript(api, player, npcId, PAGE, variant, select, null, { scoped: variant === ARRIVAL_VARIANT });
  }

  /** The steps under a menu option, for an item used directly on the NPC offering it. */
  function optionSteps(steps, text) {
    for (const step of steps ?? []) {
      for (const option of step.options ?? []) {
        if (text.test(option.text ?? "")) return option.steps ?? [];
        const nested = optionSteps(option.steps, text);
        if (nested) return nested;
      }
      const inner = optionSteps(step.steps, text);
      if (inner) return inner;
    }
    return null;
  }

  function stepById(steps, id) {
    for (const step of steps ?? []) {
      if (step.id === id) return step;
      const inner = stepById(step.steps, id);
      if (inner) return inner;
      for (const option of step.options ?? []) {
        const nested = stepById(option.steps, id);
        if (nested) return nested;
      }
    }
    return null;
  }

  function moveTo(player, tile) {
    player.moveTo(sceneLocation(player, tile));
  }

  /** The three riddle cards are cache interface 291; no custom interface is needed. */
  function openPuzzle(player, key) {
    const lines = PUZZLE_LINES[key];
    if (!lines) return;
    const sender = player.getPacketSender();
    sender.sendInterface(PUZZLE_GROUP);
    lines.forEach((line, index) => sender.sendString(line, (PUZZLE_GROUP << 16) | (5 + index)));
  }

  const puzzlePending = new WeakMap();

  function openPuzzleLater(player, key) {
    let pending = puzzlePending.get(player);
    if (!pending) {
      pending = new Set();
      puzzlePending.set(player, pending);
    }
    if (pending.has(key)) return;
    pending.add(key);
    const { Task, TaskManager } = api.core;
    TaskManager.submit(new (class extends Task {
      constructor() {
        super(1, null, true);
      }
      execute() {
        this.stop();
        pending.delete(key);
        if (player.isRegistered()) openPuzzle(player, key);
      }
    })());
  }

  function closePuzzle(event) {
    event.player.getPacketSender().sendInterfaceRemoval();
    event.handled = true;
  }

  // ---------------------------------------------------------------------------
  // World setup and per-player spawns
  // ---------------------------------------------------------------------------

  /** The chant's blue portal exists for the incantation scene only; 43767 has no ops of its own. */
  function syncBasementPortal(player) {
    const existing = basementPortalByPlayer.get(player);
    const shouldExist = flag(player, BASEMENT_PORTAL_OPEN_ATTRIBUTE) && stageOf(player) === STAGE_INCANTATION_READY;
    if (!shouldExist) {
      if (existing) ObjectManager.deregister(existing, true);
      basementPortalByPlayer.delete(player);
      if (flag(player, BASEMENT_PORTAL_OPEN_ATTRIBUTE)) player.setAttribute(BASEMENT_PORTAL_OPEN_ATTRIBUTE, false);
      return;
    }
    if (existing) return;
    // In the incantation's private copy when that is where the chant plays.
    const area = player.getPrivateArea?.() ?? null;
    const portal = new GameObject(
      BLUE_PORTAL_OBJECT_ID,
      sceneLocation(player, BASEMENT_PORTAL_TILE),
      10,
      2,
      area
    ).setOwner(player);
    if (area && typeof area.add === "function") area.add(portal);
    ObjectManager.register(portal, true);
    basementPortalByPlayer.set(player, portal);
  }

  function faceIncantationScene(player) {
    const owned = spawns.get(player);
    if (!owned) return;
    const portal = sceneLocation(player, BASEMENT_PORTAL_TILE);
    for (const actor of INCANTATION_SCENE) owned.get(actor.key)?.faceTile?.(portal);
  }

  function hasIncantationCast(player) {
    const owned = spawns.get(player);
    const location = player.getLocation?.();
    if (!owned || !location) return false;
    return INCANTATION_SCENE.every(({ key }) => {
      const actor = owned.get(key);
      return actor?.isRegistered?.() === true
        && actor.isVisible?.() === true
        && actor.isOwnerOnly?.() === true
        && actor.getOwner?.() === player
        && actor.getPrivateArea?.() === (player.getPrivateArea?.() ?? null)
        && actor.getLocation?.()?.getZ?.() === location.getZ();
    });
  }

  function isSceneSourceTile(tile) {
    for (const source of [TEMPLE_SCENE_SOURCE, VISION_SCENE_SOURCE, TUTORIAL_SCENE_SOURCE]) {
      if (tile.x >= source.x && tile.x < source.x + source.widthChunks * 8
        && tile.y >= source.y && tile.y < source.y + source.heightChunks * 8) return true;
    }
    return false;
  }

  function setSpawn(player, key, definition, active) {
    let owned = spawns.get(player);
    if (!owned) {
      owned = new Map();
      spawns.set(player, owned);
    }
    // A scene NPC never stands on the real template map or in another copy: without the
    // instance that owns its tile it would be an orphan only the owner can see.
    if (active && isSceneSourceTile(definition) && !currentSceneArea(player)?.coversSource(definition)) {
      active = false;
    }
    const existing = owned.get(key);
    if (!active) {
      if (existing) {
        existing.removeFlag?.(IGNORE_CLIPPING_FLAG);
        existing.setScriptedMovement?.(false);
        api.removeNpc(existing);
        owned.delete(key);
      }
      return;
    }
    const area = player.getPrivateArea?.() ?? null;
    if (existing && existing.isRegistered?.() !== false) {
      if (area && typeof area.add === "function" && existing.getPrivateArea?.() !== area) area.add(existing);
      return;
    }
    if (existing) owned.delete(key);
    const at = sceneLocation(player, definition);
    const npc = api.spawnNpc({
      ...definition,
      x: at.getX(),
      y: at.getY(),
      z: at.getZ(),
      owner: player,
      ownerOnly: true,
    });
    if (npc) {
      if (area && typeof area.add === "function") area.add(npc);
      if (definition.faceTile) npc.faceTile?.(sceneLocation(player, definition.faceTile));
      if (definition.arrival || definition.walkTo) npc.setScriptedMovement?.(true);
      owned.set(key, npc);
    }
  }

  function clearSpawns(player) {
    const owned = spawns.get(player);
    if (!owned) return;
    for (const npc of owned.values()) {
      npc.removeFlag?.(IGNORE_CLIPPING_FLAG);
      npc.setScriptedMovement?.(false);
      api.removeNpc(npc);
    }
    spawns.delete(player);
  }

  function setCast(player, cast, active) {
    for (const actor of cast) {
      setSpawn(player, actor.key, { ...actor, wanderRadius: 0 }, active);
    }
  }

  /** Keeps the owner-only quest NPCs in step with the player's stage. */
  function syncSpawns(player) {
    const stage = stageOf(player);
    const phase = scenePhases.get(player);
    const inScene = currentSceneArea(player) !== null;
    setSpawn(
      player,
      "persten-alkharid",
      { id: PERSTEN_ALKHARID_NPC_ID, x: PERSTEN_ALKHARID_TILE.x, y: PERSTEN_ALKHARID_TILE.y, z: PERSTEN_ALKHARID_TILE.z, wanderRadius: 1 },
      // Cache multi 11457: she stays at the oasis until tote passes 60.
      stage <= STAGE_TOWER
    );
    setSpawn(
      player,
      "persten-tower",
      { id: PERSTEN_TOWER_NPC_ID, x: BASEMENT_PERSTEN_TILE.x, y: BASEMENT_PERSTEN_TILE.y, z: BASEMENT_PERSTEN_TILE.z, wanderRadius: 1 },
      // 11458: 11437 from tote 85 to 90 (cache), at 3105,9570 (capture 1693).
      stage >= STAGE_RIDDLE_DONE && !flag(player, BASEMENT_PORTAL_OPEN_ATTRIBUTE) && !incantationPlaying.has(player) && stage <= STAGE_INCANTATION_READY
    );
    for (const actor of INCANTATION_SCENE) {
      setSpawn(
        player,
        actor.key,
        { id: actor.id, x: actor.x, y: actor.y, z: actor.z, wanderRadius: 0 },
        stage === STAGE_INCANTATION_READY && incantationPlaying.has(player)
      );
    }
    faceIncantationScene(player);
    syncBasementPortal(player);
    // 11459-11461: the tower apprentices from tote 70 to 90 (cache).
    for (const [key, id, tile] of [
      ["cordelia-tower", CORDELIA_TOWER_NPC_ID, CORDELIA_TOWER_TILE],
      ["felix-tower", FELIX_TOWER_NPC_ID, FELIX_TOWER_TILE],
      ["tamara-tower", TAMARA_TOWER_NPC_ID, TAMARA_TOWER_TILE],
    ]) {
      setSpawn(player, key, { id, x: tile.x, y: tile.y, z: tile.z, wanderRadius: 1 }, stage >= STAGE_TRAIBORN && stage <= STAGE_INCANTATION_READY);
    }
    setCast(player, ARRIVAL_CAST, inScene && stage === STAGE_PORTAL_OPEN && !arrivals.get(player)?.held);
    const exploring = stage === STAGE_TEMPLE || stage === STAGE_APPRENTICES;
    // Persten is back with the player on the markings once the vision ends.
    const afterVision = stage === STAGE_APPRENTICES && phase === "vision-ended";
    setSpawn(
      player,
      "persten-temple",
      { id: PERSTEN_TEMPLE_NPC_ID, x: PERSTEN_TEMPLE_TILE.x, y: PERSTEN_TEMPLE_TILE.y, z: PERSTEN_TEMPLE_TILE.z, wanderRadius: 0 },
      inScene && (exploring || afterVision)
    );
    const felixTile = exploring ? FELIX_TEMPLE_TILE : FELIX_TUTORIAL_TILE;
    const tamaraTile = exploring ? TAMARA_TEMPLE_TILE : TAMARA_TUTORIAL_TILE;
    const cordeliaTile = exploring ? CORDELIA_TEMPLE_TILE : CORDELIA_TUTORIAL_TILE;
    const inTemple = inScene && (exploring || stage === STAGE_GUARDIAN);
    // Keyed by map so the move between the two temples replaces the spawn.
    const place = exploring ? "explore" : "tutorial";
    for (const other of exploring ? ["tutorial"] : ["explore"]) {
      for (const name of ["cordelia", "felix", "tamara"]) setSpawn(player, `${name}-${other}`, null, false);
    }
    setSpawn(player, `cordelia-${place}`, { id: CORDELIA_TEMPLE_NPC_ID, x: cordeliaTile.x, y: cordeliaTile.y, z: 0, wanderRadius: 1 }, inTemple);
    setSpawn(player, `felix-${place}`, { id: FELIX_TEMPLE_NPC_ID, x: felixTile.x, y: felixTile.y, z: 0, wanderRadius: 1 }, inTemple);
    setSpawn(player, `tamara-${place}`, { id: TAMARA_TEMPLE_NPC_ID, x: tamaraTile.x, y: tamaraTile.y, z: 0, wanderRadius: 1 }, inTemple);
    const riftScene = inScene && stage === STAGE_VISION
      && (phase === "rift" || phase === "rift-dragged" || phase === "rift-open" || phase === "rift-cleared");
    // Persten is dragged into the rift; Cordelia then deals with what comes out.
    setCast(player, RIFT_CAST.filter(({ key }) => key !== "rift-persten"), riftScene);
    setCast(player, RIFT_CAST.filter(({ key }) => key === "rift-persten"), riftScene && phase === "rift");
    // The creatures are spawned one by one as they come out; here they only go.
    if (!riftScene || phase !== "rift-open") setCast(player, RIFT_CREATURES, false);
    setCast(player, CLOSING_CAST, inScene && stage === STAGE_CLOSED);
    syncTutorialScene(player);
  }

  // ---------------------------------------------------------------------------
  // Abyss energy puzzle
  // ---------------------------------------------------------------------------

  function energyOrder(player) {
    const raw = String(player.getAttribute(ENERGY_ORDER_ATTRIBUTE) ?? "");
    if (!/^[0-5]{6}$/.test(raw)) {
      const order = [0, 1, 2, 3, 4, 5];
      for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
      }
      player.setAttribute(ENERGY_ORDER_ATTRIBUTE, order.join(""));
      player.setAttribute(ENERGY_PROGRESS_ATTRIBUTE, 0);
      return order;
    }
    return raw.split("").map(Number);
  }

  function energyIndexAt(event) {
    const { location, objectId } = event;
    return ENERGY_SPOTS.findIndex(
      (spot) => spot.id === objectId && spot.x === location.x && spot.y === location.y,
    );
  }

  function setEnergyVarbits(player, values) {
    ENERGY_SPOTS.forEach((spot, index) => {
      player.getPacketSender().sendVarbit(spot.varbit, values[index]);
    });
  }

  function syncEnergyObjects(player) {
    if (stageOf(player) !== STAGE_ENERGY || darkMageState(player) !== 1) {
      setEnergyVarbits(player, [0, 0, 0, 0, 0, 0]);
      return;
    }
    const order = energyOrder(player);
    const progress = attributeNumber(player, ENERGY_PROGRESS_ATTRIBUTE);
    const values = [1, 1, 1, 1, 1, 1];
    for (let index = 0; index < progress; index++) values[order[index]] = 2;
    setEnergyVarbits(player, values);
  }

  function resetEnergyPuzzle(player) {
    player.setAttribute(ENERGY_PROGRESS_ATTRIBUTE, 0);
    setEnergyVarbits(player, [1, 1, 1, 1, 1, 1]);
  }

  function touchEnergy(event) {
    const { player, location } = event;
    if (stageOf(player) !== STAGE_ENERGY) return;
    if (darkMageState(player) !== 1) return;
    const index = energyIndexAt(event);
    if (index < 0) return;
    const spot = ENERGY_SPOTS[index];
    const order = energyOrder(player);
    const progress = attributeNumber(player, ENERGY_PROGRESS_ATTRIBUTE);
    setEnergyVarbits(player, [1, 1, 1, 1, 1, 1]);
    if (order[progress] === index) {
      const nextProgress = progress + 1;
      player.setAttribute(ENERGY_PROGRESS_ATTRIBUTE, nextProgress);
      const values = [1, 1, 1, 1, 1, 1];
      for (let step = 0; step < nextProgress; step++) values[order[step]] = 2;
      setEnergyVarbits(player, values);
      player.sendMessage(`The ${spot.name} energy reacts strangely to your touch.`);
      player.getPacketSender().sendSound(SOUND_ENERGY_RIGHT, 1, 0);
      if (nextProgress >= ENERGY_SPOTS.length) {
        player.setAttribute(DARK_MAGE_ATTRIBUTE, 2);
        setEnergyVarbits(player, [0, 0, 0, 0, 0, 0]);
        setStage(player, STAGE_ENERGY_DONE);
        player.getPacketSender().sendSound(SOUND_ENERGIES_SOLVED, 1, 0);
        Scenes.later(player, 1, () => {
          if (stageOf(player) !== STAGE_ENERGY_DONE) return;
          talkingTo.set(player, null);
          play(player, DARK_MAGE_NPC_ID, "herbert-and-the-dark-mage-obtaining-the-incantation");
        });
      }
    } else {
      player.setAttribute(ENERGY_PROGRESS_ATTRIBUTE, 0);
      player.sendMessage(`The ${spot.name} energy does not respond to your touch.`);
      player.getPacketSender().sendSound(SOUND_ENERGY_WRONG, 1, 0);
    }
    event.handled = true;
  }

  // ---------------------------------------------------------------------------
  // Variant selection
  // ---------------------------------------------------------------------------

  const TOWER_APPRENTICES = new Map([
    [CORDELIA_TOWER_NPC_ID, { key: "cordelia", bit: CORDELIA_BIT }],
    [FELIX_TOWER_NPC_ID, { key: "felix", bit: FELIX_BIT }],
    [TAMARA_TOWER_NPC_ID, { key: "tamara", bit: TAMARA_BIT }],
  ]);

  const TEMPLE_APPRENTICES = new Map([
    [CORDELIA_TEMPLE_NPC_ID, { key: "cordelia", bit: CORDELIA_BIT }],
    [FELIX_TEMPLE_NPC_ID, { key: "felix", bit: FELIX_BIT }],
    [TAMARA_TEMPLE_NPC_ID, { key: "tamara", bit: TAMARA_BIT }],
  ]);

  // The transcript names the exploration repeats "<apprentice>-talking-to-apprentice-
  // <apprentice>-again"; Felix's short "felix-again" key does not exist.
  const TEMPLE_APPRENTICE_REPEATS = {
    cordelia: "enter-the-gate-talking-to-apprentice-cordelia-talking-to-apprentice-cordelia-again",
    felix: "enter-the-gate-talking-to-apprentice-felix-talking-to-apprentice-felix-again",
    tamara: "enter-the-gate-talking-to-apprentice-tamara-talking-to-apprentice-tamara-again",
  };

  function allTowerRiddlesSeen(player) {
    const seen = attributeNumber(player, TOWER_SEEN_ATTRIBUTE);
    return (seen & (CORDELIA_BIT | FELIX_BIT | TAMARA_BIT)) === (CORDELIA_BIT | FELIX_BIT | TAMARA_BIT);
  }

  function allTempleApprenticesSeen(player) {
    const seen = attributeNumber(player, TEMPLE_SEEN_ATTRIBUTE);
    return (seen & (CORDELIA_BIT | FELIX_BIT | TAMARA_BIT)) === (CORDELIA_BIT | FELIX_BIT | TAMARA_BIT);
  }

  function selectPerstenVariant(player, npcId) {
    const stage = stageOf(player);
    if (npcId === PERSTEN_ALKHARID_NPC_ID) {
      if (stage === 0) {
        player.getPacketSender().sendVarbit(13745, 1);
        return flag(player, DECLINED_ATTRIBUTE)
          ? "an-eye-for-a-favour-talking-to-wizard-persten-after-declining-to-start-the-quest"
          : "an-eye-for-a-favour-talking-to-wizard-persten";
      }
      if (stage < STAGE_INCANTATION) {
        return flag(player, AMULET_GIVEN_ATTRIBUTE)
          ? "an-eye-for-a-favour-talking-to-wizard-persten-again"
          : "an-eye-for-a-favour-talking-to-wizard-persten-again-before-getting-the-amulet";
      }
      // Her long copy conversation is the only way to stage 60, so it resumes until then.
      if (stage < STAGE_TOWER) return "help-from-some-wizards-talking-to-wizard-persten";
      if (stage === STAGE_TOWER) {
        return (teleports(player) & TOWER_TELEPORT_BIT) !== 0
          ? "help-from-some-wizards-talking-to-wizard-persten-after-using-the-one-time-teleport"
          : "help-from-some-wizards-talking-to-wizard-persten-again-before-using-the-one-time-teleport";
      }
      return null;
    }
    if (npcId === PERSTEN_TOWER_NPC_ID) {
      if (stage === STAGE_RIDDLE_DONE) return "enter-the-gate-talking-to-sedridor-or-persten";
      if (stage === STAGE_INCANTATION_READY) return "enter-the-gate-after-declining-to-start-the-incantation-talking-to-wizard-persten";
      return null;
    }
    if (npcId === PERSTEN_TEMPLE_NPC_ID) {
      if (stage < STAGE_TEMPLE || stage >= STAGE_GUARDIAN) return null;
      return allTempleApprenticesSeen(player)
        ? VISION_VARIANT
        : "enter-the-gate-talking-to-persten-upon-arrival";
    }
    return null;
  }

  /** Where Persten's copy conversation picks up for a player who closed it part way. */
  function perstenResume(player, npcId) {
    if (npcId !== PERSTEN_ALKHARID_NPC_ID) return undefined;
    const stage = stageOf(player);
    if (stage === STAGE_COPIED) {
      return (raw) => raw.slice(raw.findIndex((step) => step.id === "qOBPPr") + 1);
    }
    if (stage === STAGE_AMULET_RETURNED) {
      return (raw) => raw.slice(raw.findIndex((step) => /give me a moment/.test(step.text ?? step.npc ?? "")));
    }
    return undefined;
  }

  function selectMageVariant(player) {
    const stage = stageOf(player);
    // At completion the Mage's ordinary talk is his own page's after-Enter-the-Abyss
    // dialogue (with the incantation topic's first/repeat split), not this quest's
    // post-quest variant: yield to Enter the Abyss's selector for it. The
    // mage-postquest flag is recorded only when the incantation option is
    // actually chosen (handleChoice), not when his menu merely opens.
    if (stage === STAGE_COMPLETE) return null;
    if (stage >= STAGE_INCANTATION && stage < STAGE_TOWER) {
      return "herbert-and-the-dark-mage-talking-to-the-mage-of-zamorak-after-getting-the-incantation";
    }
    if (stage >= STAGE_TEA_DRUNK && stage < STAGE_INCANTATION) {
      return (teleports(player) & ABYSS_TELEPORT_BIT) !== 0
        ? "herbert-and-the-dark-mage-talking-to-the-mage-of-zamorak-again-after-he-drinks-the-tea-talking-to-the-mage-of-zamorak-again-after-using-the-one-time-teleport"
        : "herbert-and-the-dark-mage-talking-to-the-mage-of-zamorak-again-after-he-drinks-the-tea";
    }
    if (stage >= STAGE_TEA_GIVEN && stage < STAGE_TEA_DRUNK) {
      return has(player, BUCKET_OF_WATER_ITEM_ID) && has(player, STRONG_CUP_OF_TEA_ITEM_ID)
        ? "herbert-and-the-dark-mage-talking-to-the-mage-of-zamorak-after-getting-the-tea"
        : "herbert-and-the-dark-mage-talking-to-the-mage-of-zamorak-talking-to-the-mage-of-zamorak-again";
    }
    if (stage >= STAGE_STARTED && stage < STAGE_TEA_GIVEN) {
      return "herbert-and-the-dark-mage-talking-to-the-mage-of-zamorak";
    }
    return null;
  }

  function selectTeaSellerVariant(player) {
    const stage = stageOf(player);
    if (stage < STAGE_APPRAISED || stage >= STAGE_TEA_DRUNK) return null;
    return teaState(player) === 0
      ? "herbert-and-the-dark-mage-talking-to-the-tea-seller"
      : "herbert-and-the-dark-mage-talking-to-the-tea-seller-talking-to-the-tea-seller-again";
  }

  function selectDarkMageVariant(player) {
    const stage = stageOf(player);
    if (stageBetween(player, STAGE_INCANTATION, STAGE_SEDRIDOR)
      && flag(player, INCANTATION_GIVEN_ATTRIBUTE) && !has(player, ABYSSAL_INCANTATION_ITEM_ID)) {
      return "herbert-and-the-dark-mage-obtaining-the-incantation-reclaiming-the-incantation";
    }
    if (stage < STAGE_IN_ABYSS || stage >= STAGE_INCANTATION) return null;
    const state = darkMageState(player);
    if (state === 2) return "herbert-and-the-dark-mage-obtaining-the-incantation";
    // A talk closed between his spell and his request replays the spell, which raises the energies.
    if (state === 1 && stage === STAGE_ENERGY) {
      return "herbert-and-the-dark-mage-talking-to-the-dark-mage-after-the-energy-spawns";
    }
    if (stage >= STAGE_DARK_MAGE) return "herbert-and-the-dark-mage-talking-to-the-dark-mage-after-using-the-bucket-of-water";
    return "herbert-and-the-dark-mage-talking-to-the-dark-mage";
  }

  function selectSedridorVariant(player) {
    const stage = stageOf(player);
    if (stage === STAGE_COMPLETE) return "post-quest-dialogue-archmage-sedridor";
    if (stage >= STAGE_TOWER && stage < STAGE_SEDRIDOR) {
      return "help-from-some-wizards-talking-to-archmage-sedridor";
    }
    if (stage >= STAGE_SEDRIDOR && stage < STAGE_RIDDLE_DONE) {
      return "help-from-some-wizards-talking-to-archmage-sedridor-talking-to-sedridor-again";
    }
    if (stage === STAGE_RIDDLE_DONE) return "enter-the-gate-talking-to-sedridor-or-persten";
    if (stage === STAGE_INCANTATION_READY) return "enter-the-gate-after-declining-to-start-the-incantation-talking-to-archmage-sedridor";
    if (stage === STAGE_PORTAL_OPEN) return "enter-the-gate-talking-to-sedridor-after-the-portal-is-open";
    if (stage >= STAGE_TEMPLE && stage < STAGE_CLOSED) return "enter-the-gate-talking-to-archmage-sedridor-after-entering-the-portal";
    if (stage === STAGE_CLOSED || stage === STAGE_FINAL) {
      return "guardians-of-the-rift-talking-to-sedridor-after-leaving-the-temple-or-using-the-portal";
    }
    return null;
  }

  function selectTraibornVariant(player) {
    const stage = stageOf(player);
    if (stage >= STAGE_SEDRIDOR && stage < STAGE_RIDDLE) {
      return "help-from-some-wizards-talking-to-wizard-traiborn";
    }
    if (stage >= STAGE_RIDDLE && stage < STAGE_RIDDLE_DONE) {
      return allTowerRiddlesSeen(player)
        ? "help-from-some-wizards-talking-to-traiborn-after-seeing-all-three-riddles"
        : "help-from-some-wizards-talking-to-wizard-traiborn-talking-to-traiborn-again";
    }
    if (stage >= STAGE_RIDDLE_DONE && stage < STAGE_COMPLETE) {
      return "help-from-some-wizards-after-solving-the-riddle-talking-to-traiborn";
    }
    return null;
  }

  function selectTowerApprenticeVariant(player, apprentice) {
    const stage = stageOf(player);
    const name = apprentice.key;
    if (stage < STAGE_SEDRIDOR || stage > STAGE_INCANTATION_READY) return null;
    if (stage >= STAGE_RIDDLE_DONE) return `help-from-some-wizards-after-solving-the-riddle-talking-to-apprentice-${name}`;
    if (stage < STAGE_RIDDLE) {
      return `help-from-some-wizards-talking-to-the-apprentices-before-speaking-to-traiborn-${name}`;
    }
    if (bitSet(player, TOWER_SEEN_ATTRIBUTE, apprentice.bit)) {
      return `help-from-some-wizards-talking-to-the-apprentices-after-speaking-to-traiborn-${name}-talking-to-${name}-again`;
    }
    return `help-from-some-wizards-talking-to-the-apprentices-after-speaking-to-traiborn-${name}`;
  }

  /** Live opens the card once the player continues past "I'll show you the puzzle". */
  function showTowerPuzzle(player, apprentice) {
    openPuzzleLater(player, apprentice.key);
    if (stageOf(player) !== STAGE_RIDDLE) return;
    setBit(player, TOWER_SEEN_ATTRIBUTE, apprentice.bit);
    player.getPacketSender().sendVarbit(TOWER_PUZZLE_VARBITS[apprentice.key], 1);
    if (allTowerRiddlesSeen(player)) setStage(player, STAGE_RIDDLE_TOLD);
  }

  function felixTempleVariant(player) {
    const progress = tutorialProgress(player);
    if (progress === TUTORIAL_START) {
      setTutorialProgress(player, TUTORIAL_FELIX);
      setFlag(player, FELIX_CELLS_ATTRIBUTE);
      return "guardians-of-the-rift-talking-to-felix";
    }
    if (progress === TUTORIAL_FELIX) {
      // An older save can already stand at the Felix step without having heard his
      // explanation; play it once instead of jumping straight to the "see Tamara" repeat.
      if (!flag(player, FELIX_CELLS_ATTRIBUTE)) {
        setFlag(player, FELIX_CELLS_ATTRIBUTE);
        return "guardians-of-the-rift-talking-to-felix";
      }
      return "guardians-of-the-rift-talking-to-felix-talking-to-apprentice-felix-again";
    }
    if (progress <= TUTORIAL_TAMARA) return "guardians-of-the-rift-talking-to-felix-talking-to-apprentice-felix-again";
    if (progress <= TUTORIAL_PILE_ONE) {
      setTutorialStep(player, 45);
      Scenes.later(player, 1, () => player.isRegistered() && tutorialHint(player));
      return "guardians-of-the-rift-talking-to-felix-after-placing-the-weak-cell";
    }
    if (progress === TUTORIAL_PILES) {
      if (player.getInventory().getAmount(GUARDIAN_FRAGMENTS_ITEM_ID) >= FRAGMENTS_A_ROUND) {
        setFlag(player, FELIX_BENCH_ATTRIBUTE);
        Scenes.later(player, 1, () => player.isRegistered() && tutorialHint(player));
        return "guardians-of-the-rift-talking-to-felix-after-getting-guardian-fragments";
      }
      return "guardians-of-the-rift-after-assembling-the-second-essence-pile-talking-to-felix-again";
    }
    if (progress === TUTORIAL_ESSENCE) {
      return flag(player, MIND_BRIEFED_ATTRIBUTE)
        ? "guardians-of-the-rift-talking-to-felix-after-tamara-asks-to-go-to-the-mind-altar"
        : "guardians-of-the-rift-talking-to-felix-after-making-guardian-essence";
    }
    if (progress <= TUTORIAL_POWERED_ONE) return "guardians-of-the-rift-talking-to-felix-before-powering-the-guardian";
    if (progress === TUTORIAL_WATER_STONES) return "guardians-of-the-rift-talking-to-felix-after-returning-from-the-water-altar";
    if (progress <= TUTORIAL_MEDIUM_GUARDIAN) return "guardians-of-the-rift-talking-to-felix-before-making-another-guardian";
    return "guardians-of-the-rift-talking-to-felix-after-returning-from-the-water-altar";
  }

  function selectTempleApprenticeVariant(player, apprentice) {
    const stage = stageOf(player);
    if (stage < STAGE_TEMPLE) return null;
    const name = apprentice.key;
    if (stage === STAGE_GUARDIAN) {
      if (apprentice.bit === FELIX_BIT) return felixTempleVariant(player);
      if (apprentice.bit === TAMARA_BIT) return selectTamaraTempleVariant(player);
      return `enter-the-gate-talking-to-apprentice-${name}-again`;
    }
    if (stage === STAGE_TEMPLE) {
      if (bitSet(player, TEMPLE_SEEN_ATTRIBUTE, apprentice.bit)) {
        return TEMPLE_APPRENTICE_REPEATS[name];
      }
      return `enter-the-gate-talking-to-apprentice-${name}`;
    }
    if (stage < STAGE_GUARDIAN) return TEMPLE_APPRENTICE_REPEATS[name];
    return `enter-the-gate-talking-to-apprentice-${name}-again`;
  }

  function selectTamaraTempleVariant(player) {
    const progress = tutorialProgress(player);
    replaceLostAltarItems(player, progress);
    if (progress === TUTORIAL_START) return "enter-the-gate-talking-to-apprentice-tamara-again";
    if (progress === TUTORIAL_FELIX) {
      if (!has(player, WEAK_CELL_ITEM_ID)) {
        return "guardians-of-the-rift-talking-to-tamara-talking-to-tamara-again";
      }
      setTutorialProgress(player, TUTORIAL_TAMARA);
      return "guardians-of-the-rift-talking-to-tamara";
    }
    if (progress === TUTORIAL_TAMARA) {
      setTutorialStep(player, 25);
      return "guardians-of-the-rift-talking-to-tamara-talking-to-tamara-again";
    }
    if (progress <= TUTORIAL_PILE_ONE) {
      setTutorialStep(player, 40);
      return "guardians-of-the-rift-after-placing-the-weak-cell-in-the-inactive-cell-tile-talking-to-tamara-again";
    }
    if (progress === TUTORIAL_PILES) return "guardians-of-the-rift-talking-to-tamara-after-assembling-both-essence-piles";
    if (progress === TUTORIAL_ESSENCE) return "guardians-of-the-rift-talking-to-tamara-after-making-guardian-essence";
    if (progress === TUTORIAL_MIND_STONES) return "guardians-of-the-rift-talking-to-tamara-after-returning-from-the-mind-altar";
    if (progress === TUTORIAL_REPOWERED) return "guardians-of-the-rift-talking-to-tamara-after-replacing-the-weak-cell";
    if (progress === TUTORIAL_POWERED_ONE) {
      setTutorialStep(player, 80);
      return "guardians-of-the-rift-talking-to-tamara-again-after-getting-essence";
    }
    if (progress === TUTORIAL_WATER_STONES) return "guardians-of-the-rift-talking-to-tamara-after-returning-from-the-water-altar";
    if (progress === TUTORIAL_POWERED_TWO) return "guardians-of-the-rift-talking-to-tamara-after-powering-the-great-guardian";
    if (progress === TUTORIAL_MEDIUM_GUARDIAN) {
      return "guardians-of-the-rift-talking-to-tamara-after-constructing-the-medium-elemental-guardian";
    }
    if (progress === TUTORIAL_WATER_STONES_TWO) {
      return "guardians-of-the-rift-talking-to-tamara-again-after-returning-from-the-water-altar";
    }
    setTutorialStep(player, 110);
    return "guardians-of-the-rift-placing-the-medium-cell-talking-to-tamara-again";
  }

  function selectVariant({ npcId, player }) {
    if (!player || npcId === undefined || npcId === null) return null;
    if (
      npcId === PERSTEN_ALKHARID_NPC_ID ||
      npcId === PERSTEN_TOWER_NPC_ID ||
      npcId === PERSTEN_TEMPLE_NPC_ID
    ) {
      return selectPerstenVariant(player, npcId);
    }
    if (MAGE_OF_ZAMORAK_NPC_IDS.has(npcId)) {
      if (!isQuestComplete(player, "enter_the_abyss")) return null;
      return selectMageVariant(player);
    }
    if (npcId === TEA_SELLER_NPC_ID) return selectTeaSellerVariant(player);
    if (npcId === DARK_MAGE_NPC_ID) return selectDarkMageVariant(player);
    if (SEDRIDOR_NPC_IDS.has(npcId)) return selectSedridorVariant(player);
    if (npcId === TRAIBORN_NPC_ID) return selectTraibornVariant(player);
    const tower = TOWER_APPRENTICES.get(npcId);
    if (tower) return selectTowerApprenticeVariant(player, tower);
    const temple = TEMPLE_APPRENTICES.get(npcId);
    if (temple) {
      if (stageOf(player) < STAGE_TEMPLE) return null;
      return selectTempleApprenticeVariant(player, temple);
    }
    return null;
  }

  // ---------------------------------------------------------------------------
  // Prose conditions
  // ---------------------------------------------------------------------------

  const CONDITIONS = {
    "5x2EJz": (player) => flag(player, ASKED_WHO_ATTRIBUTE),
    xjLZgp: (player) => !flag(player, ASKED_WHO_ATTRIBUTE),
    ueNF9b: (player) => player.getSkillManager().getMaxLevel(Skill.RUNECRAFTING) < RUNECRAFTING_REQUIREMENT,
    "4LUYlb": (player) => !hasAbyssAccess(player),
    UvvJeQ: (player) => isQuestComplete(player, "one_small_favour"),
    "6mjtMT": (player) => !isQuestComplete(player, "one_small_favour"),
    CD4sRJ: (player) => freeSlots(player) > 0,
    m_fZw2: (player) => freeSlots(player) === 0,
    qNbqaf: (player) => freeSlots(player) > 0,
    fx5WtI: (player) => freeSlots(player) === 0,
    dPPZU6: (player) =>
      stageOf(player) >= STAGE_STARTED &&
      stageOf(player) < STAGE_INCANTATION &&
      flag(player, AMULET_GIVEN_ATTRIBUTE) &&
      !has(player, EYE_AMULET_ITEM_ID),
    "9oHLO8": (player) => freeSlots(player) > 0,
    RRx8bv: (player) => freeSlots(player) === 0,
    UXEy6w: (player) => has(player, EYE_AMULET_ITEM_ID),
    M6TKOZ: (player) => !has(player, EYE_AMULET_ITEM_ID),
    BLoucl: (player) => freeSlots(player) > 0,
    RsGuTD: (player) => freeSlots(player) === 0,
    I3wzfP: (player) => teaState(player) === 1 && !has(player, STRONG_CUP_OF_TEA_ITEM_ID),
    MdjtWV: (player) => freeSlots(player) > 0,
    zFi4GX: (player) => freeSlots(player) === 0,
    bz7N1C: (player) => has(player, STRONG_CUP_OF_TEA_ITEM_ID),
    inA5S6: (player) =>
      !(has(player, BUCKET_OF_WATER_ITEM_ID) && has(player, STRONG_CUP_OF_TEA_ITEM_ID)),
    ajMHRn: (player) => !has(player, EYE_AMULET_ITEM_ID),
    AkpGjf: (player) => !has(player, EYE_AMULET_ITEM_ID),
    flsu2v: (player) => !has(player, BUCKET_OF_WATER_ITEM_ID),
    XQqM3d: (player) => has(player, EYE_AMULET_ITEM_ID) && has(player, BUCKET_OF_WATER_ITEM_ID),
    KouyCA: (player) => !has(player, EYE_AMULET_ITEM_ID),
    xfooas: (player) => !has(player, BUCKET_OF_WATER_ITEM_ID),
    ehWaVe: (player) => !has(player, EYE_AMULET_ITEM_ID),
    mSDZJX: (player) => has(player, EYE_AMULET_ITEM_ID),
    c_EtH5: (player) => flag(player, INCANTATION_GIVEN_ATTRIBUTE) && !has(player, ABYSSAL_INCANTATION_ITEM_ID),
    GBgxX8: (player) => has(player, ABYSSAL_INCANTATION_ITEM_ID),
    "HMdE8-": (player) => has(player, EYE_AMULET_ITEM_ID),
    // Not after she has just taken it back: the transcript tests both branches in turn.
    azV7CN: (player) => stageOf(player) < STAGE_AMULET_RETURNED && !has(player, EYE_AMULET_ITEM_ID),
    "9WBjIy": (player) => flag(player, INCANTATION_GIVEN_ATTRIBUTE) && !has(player, ABYSSAL_INCANTATION_ITEM_ID),
    d1t8nh: (player) => has(player, ABYSSAL_INCANTATION_ITEM_ID),
    IZ4en0: (player) => flag(player, INCANTATION_GIVEN_ATTRIBUTE) && !has(player, ABYSSAL_INCANTATION_ITEM_ID),
    zcMwNf: (player) => has(player, ABYSSAL_INCANTATION_ITEM_ID),
    "7OKcvR": (player) => !has(player, ABYSSAL_INCANTATION_ITEM_ID),
    // The riddle's answer is typed (askThingummywut plays these two branches directly).
    ERLp2D: () => false,
    n7mdk3: () => false,
    pwel1s: (player) => has(player, GUARDIAN_FRAGMENTS_ITEM_ID),
    gOiPkU: (player) => !has(player, GUARDIAN_FRAGMENTS_ITEM_ID),
    ISndPO: (player) => !flag(player, MAGE_POSTQUEST_ATTRIBUTE),
    ZaSvlD: (player) => flag(player, MAGE_POSTQUEST_ATTRIBUTE),
    // The same conversation state on the Sedridor page (his tower topic asks
    // whether the player spoke to the Mage about the incantation/Z.M.I.) and
    // the Mage of Zamorak page (its incantation topic's first/not-first split):
    fhNh4z: (player) => !flag(player, MAGE_POSTQUEST_ATTRIBUTE),
    df82K2: (player) => flag(player, MAGE_POSTQUEST_ATTRIBUTE),
    cgNsoN: (player) => !flag(player, MAGE_POSTQUEST_ATTRIBUTE),
    fCO4b_: (player) => flag(player, MAGE_POSTQUEST_ATTRIBUTE),
    // The Mage of Zamorak page's "About that incantation..." (offered after Enter the Abyss).
    wTIyaP: (player) => stageOf(player) >= STAGE_COMPLETE,
    // "After Temple of the Eye:" (the Z.M.I. rifts line), on both the Mage of Zamorak and quest pages.
    MVDEyi: (player) => stageOf(player) >= STAGE_COMPLETE,
  };

  function answerCondition({ player, stepId }) {
    const answer = CONDITIONS[stepId];
    if (!answer || !player) return null;
    return answer(player) === true;
  }

  // ---------------------------------------------------------------------------
  // Choice / chosen-condition / action side effects
  // ---------------------------------------------------------------------------

  const SCENE_LINES = new Map([
    ["Let me cast a locator spell!", (player) => {
      camera(player, [2391, 5641, 720], [2403, 5634, 480]);
    }],
    ["Come, let's look around.", (player) => {
      const persten = spawns.get(player)?.get("arrival-persten");
      persten?.getMovementQueue().addSteps(sceneLocation(player, { x: 2398, y: 5640, z: 0 }));
    }],
    ["Jas!", (player) => {
      if (stageOf(player) !== STAGE_APPRENTICES || scenePhases.get(player) !== "vision") return;
      // The tint lifts and the player is back at the markings, looking at Persten.
      Scenes.closeFade?.(player);
      scenePhases.set(player, "vision-ended");
      switchScene(player, "temple");
      moveTo(player, VISION_RETURN_TILE);
      syncSpawns(player);
      camera(player, [2388, 5670, 879], [2402, 5664, 679]);
    }],
    ["Huh... now that is a problem.", (player) => {
      if (scenePhases.get(player) !== "rift") scene(player, "rift");
    }],
    ["We are safe, for now.", (player) => camera(player, [2386, 5663, 970], [2408, 5667, 170])],
  ]);

  // Speakers the shared index can't name; the cache calls both of the first two "Mysterious Voice".
  const SCENE_SPEAKERS = new Map([
    ["Zachariah", ZACHARIAH_NPC_ID],
    ["First Mysterious Voice", ZACHARIAH_NPC_ID],
    ["Aliya", ALIYA_NPC_ID],
    ["Second Mysterious Voice", ALIYA_NPC_ID],
    ["The Great Guardian", GREAT_GUARDIAN_SCENE_NPC_ID],
    ["Great Guardian", GREAT_GUARDIAN_NPC_ID],
    ["Wizard Persten", PERSTEN_CUTSCENE_NPC_ID],
    ["Apprentice Tamara", TAMARA_CUTSCENE_NPC_ID],
    ["Apprentice Cordelia", CORDELIA_CUTSCENE_NPC_ID],
    ["Apprentice Felix", FELIX_CUTSCENE_NPC_ID],
  ]);

  function scene(player, phase) {
    scenePhases.set(player, phase);
    syncSpawns(player);
  }

  function camera(player, move, look, rates = { rate: 232, rate2: 100 }, lookRates = rates) {
    const area = currentSceneArea(player);
    // Camera points are always source-map tiles. Translate them against the scene origin
    // even when a look target sits just outside the copied square (the arrival camera
    // looks at y=5626, six tiles south of the temple's y=5632 origin); the client still
    // needs an instance coordinate or it waits for unavailable terrain.
    const at = (point) => {
      if (!area) return point;
      const tile = area.sourceTile(point[0], point[1], 0);
      return [tile.getX(), tile.getY(), point[2]];
    };
    const from = at(move);
    const to = at(look);
    player.getPacketSender().sendCameraMoveTo(from[0], from[1], from[2], rates)
      .sendCameraLookAt(to[0], to[1], to[2], lookRates);
  }

  function endScene(player) {
    finishArrival(player);
    player.getPacketSender().sendCameraReset();
    Scenes.controls(player, false);
    cinematic(player, false);
  }

  const TEA_SELLER_LINE = "That's right. The tea seller just north east";

  // Stage changes live makes as a line is shown, keyed by the start of the line.
  const TIMED_LINES = [
    [TEA_SELLER_LINE, (player) => {
      if (stageOf(player) === STAGE_APPRAISED) setStage(player, STAGE_TEA_GIVEN);
    }],
    ["Exactly. Now, are you ready to be teleported?", offerAbyssTeleport],
    ["Are you ready to be teleported there?", offerAbyssTeleport],
    ["Meaning I'll need you to help, you fool!", revealEnergies],
    ["Oh, and whatever you do, don't mention the Z.M.I.", (player) => {
      if (stageBetween(player, STAGE_COPIED, STAGE_TOWER)) setStage(player, STAGE_TOWER);
    }],
    ["However, Traiborn has three new apprentices", handleSedridorBriefLine],
    ["Right... I'll speak to the apprentices.", handleTraibornBriefLine],
    ["Well then what are we waiting for?", (player) => {
      if (stageOf(player) === STAGE_RIDDLE_DONE) setStage(player, STAGE_INCANTATION_READY);
    }],
  ];

  const LINES = {
    "Try making another rune guardian using that cell. In the meantime, I'll see if I can work out what this talisman does.":
      handleTalismanTaken,
  };

  function offerAbyssTeleport(player) {
    if (stageOf(player) === STAGE_TEA_DRUNK) setStage(player, STAGE_IN_ABYSS);
  }

  /** The six energies rise as the Dark Mage asks for help with them. */
  function revealEnergies(player) {
    if (stageOf(player) !== STAGE_DARK_MAGE || darkMageState(player) !== 1) return;
    setStage(player, STAGE_ENERGY);
    syncEnergyObjects(player);
    player.getPacketSender().sendSound(SOUND_ENERGIES_APPEAR, 1, 0);
  }

  const PUZZLE_INTROS = new Map([
    [FELIX_TOWER_NPC_ID, "Okay, I'll show you the puzzle."],
    [TAMARA_TOWER_NPC_ID, "Sure! Just please don't tell the others you helped me."],
    [CORDELIA_TOWER_NPC_ID, "Here it is."],
  ]);

  // The tutorial's steps live moves as a line shows (`before`) or is continued past (`after`):
  // [the NPC whose conversation it is (null: any of the cast), the line's start, when, change].
  const TUTORIAL_LINE_STEPS = [
    [null, "Well don't think I'll be stopping them all again!", "before", (player) => setTutorialStep(player, 10)],
    [null, "Tamara! ", "before", (player) => setTutorialStep(player, 15)],
    [FELIX_TEMPLE_NPC_ID, "Alright, thanks for the warning.", "after", (player) => setTutorialStep(player, 20)],
    [TAMARA_TEMPLE_NPC_ID, "Alright.", "after", (player) => {
      if (tutorialProgress(player) === TUTORIAL_TAMARA) setTutorialStep(player, 25);
    }],
    [TAMARA_TEMPLE_NPC_ID, "And just in time too. Here come more of them!", "before", (player) => setTutorialStep(player, 35)],
    [TAMARA_TEMPLE_NPC_ID, "I'll see if Felix can help.", "after", (player) => setTutorialStep(player, 40)],
    [FELIX_TEMPLE_NPC_ID, "Right, I'll get to work.", "after", (player) => setTutorialStep(player, 45)],
    [TAMARA_TEMPLE_NPC_ID, "Exactly! Hopefully you can find a pickaxe", "after", (player) => setTutorialStep(player, 55)],
    [FELIX_TEMPLE_NPC_ID, "Yes! That would be perfect!", "before", (player) => {
      setFlag(player, FELIX_BENCH_ATTRIBUTE);
      sendTutorialVarbits(player);
    }],
    [TAMARA_TEMPLE_NPC_ID, "Well... I guess that's your answer.", "before", (player) => {
      setFlag(player, MIND_BRIEFED_ATTRIBUTE);
      setTutorialStep(player, 60);
    }],
    [TAMARA_TEMPLE_NPC_ID, "I'll get right on it.", "after", (player) => {
      if (tutorialProgress(player) === TUTORIAL_MIND_STONES) setTutorialStep(player, 65);
    }],
    [GREAT_GUARDIAN_NPC_ID, "Looks like the portal to the Mind Altar has closed.", "before", (player) => setTutorialStep(player, 80)],
    [TAMARA_TEMPLE_NPC_ID, "Try making another rune guardian using that cell.", "before", (player) => setTutorialStep(player, 90)],
    [TAMARA_TEMPLE_NPC_ID, "I must conserve my power.", "before", (player) => {
      setFlag(player, WATER_CLOSED_ATTRIBUTE);
      syncTutorialScene(player);
    }],
    [TAMARA_TEMPLE_NPC_ID, "Now, let's charge the guardian with those stones", "after", (player) => setTutorialStep(player, 110)],
  ];

  function hearTempleApprentice(player, apprentice) {
    if (stageOf(player) !== STAGE_TEMPLE) return;
    setBit(player, TEMPLE_SEEN_ATTRIBUTE, apprentice.bit);
    player.getPacketSender().sendVarbit(TEMPLE_SEEN_VARBITS[apprentice.key], 1);
    if (allTempleApprenticesSeen(player)) setStage(player, STAGE_APPRENTICES);
  }

  /** Live marks an apprentice heard as their last line shows. */
  function timeApprenticeLine(event) {
    const { player, npcId } = event;
    const apprentice = TEMPLE_APPRENTICES.get(npcId);
    if (!apprentice || stageOf(player) !== STAGE_TEMPLE) return false;
    const last = variantSteps(`enter-the-gate-talking-to-apprentice-${apprentice.key}`)
      .filter((step) => step.text ?? step.npc ?? step.player).at(-1);
    if (!last || (event.step?.text ?? event.text) !== (last.text ?? last.npc ?? last.player)) return false;
    event.before = () => hearTempleApprentice(player, apprentice);
    return true;
  }

  function timeTutorialLine(event) {
    const { player, npcId } = event;
    if (!inTutorial(player)) return false;
    const match = TUTORIAL_LINE_STEPS.find(([speaker, start]) =>
      (speaker === null || speaker === npcId) && String(event.text).startsWith(start));
    if (!match) return false;
    const [, , when, change] = match;
    event[when] = () => change(player);
    return true;
  }

  function handleLine(event) {
    const { player, npcId } = event;
    if (!player || !MY_NPC_IDS.has(npcId)) return;
    // The Mage post-quest flag is recorded when the incantation conversation
    // actually reaches its last line (either branch, either page) — not when
    // his menu opens or the option is picked, so the first/repeat split and
    // Sedridor's tower topic judge the state as it was when the talk began.
    if (MAGE_OF_ZAMORAK_NPC_IDS.has(npcId)
      && (event.text?.startsWith("You've been spending too much time with your friends in the Order of Wizards!")
        || event.text?.startsWith("Not to mention that they tried to convince you that we wrote that incantation"))) {
      event.before = () => setFlag(player, MAGE_POSTQUEST_ATTRIBUTE);
      return;
    }
    if (stageOf(player) === STAGE_INCANTATION_READY
      && event.step?.speaker === "Persten and co."
      && event.text === "Saris! Val! Curak! Belito!"
      && event.step?.presentation === "overhead") {
      const owned = spawns.get(player);
      event.actors = [
        owned?.get("incantation-tamara"),
        owned?.get("incantation-felix"),
        owned?.get("incantation-cordelia"),
        owned?.get("incantation-persten"),
      ];
      event.before = () => {
        const location = player.getLocation?.();
        if (!location || !event.actors.every(actor => actor?.isRegistered?.() === true
          && actor.isVisible?.() === true
          && actor.isOwnerOnly?.() === true
          && actor.getOwner?.() === player
          && actor.getPrivateArea?.() === (player.getPrivateArea?.() ?? null)
          && actor.getLocation?.()?.getZ?.() === location.getZ())) return;
        event.actors.forEach(actor => {
          actor.performAnimation(new Animation(INCANTATION_ANIMATION_ID));
          actor.performGraphic(new Graphic(INCANTATION_GRAPHIC_ID));
        });
      };
      return;
    }
    if (PUZZLE_INTROS.get(npcId) === event.text) {
      const apprentice = TOWER_APPRENTICES.get(npcId);
      if (apprentice) event.after = () => showTowerPuzzle(player, apprentice);
      return;
    }
    // The teleport sequence says it, as the cast starts.
    if (event.text === TELEPORT_LINE && MAGE_OF_ZAMORAK_NPC_IDS.has(npcId)) {
      event.skip = true;
      return;
    }
    const speakerId = SCENE_SPEAKERS.get(event.step?.speaker);
    if (speakerId !== undefined && npcId !== speakerId) event.speakerId = speakerId;
    if (npcId === TRAIBORN_NPC_ID && event.text === "Oh? Do tell." && stageOf(player) === STAGE_RIDDLE_TOLD && allTowerRiddlesSeen(player)) {
      event.after = () => askThingummywut(player);
      return;
    }
    // The runner emits a line while it builds its chain: `before` runs when the line is reached.
    // The step's own text: another handler may already have filled in "[player name]".
    const sceneLine = SCENE_LINES.get(event.step?.text ?? event.text);
    if (sceneLine) {
      event.before = () => sceneLine(player);
      return;
    }
    LINES[event.text]?.(player);
    if (timeApprenticeLine(event) || timeTutorialLine(event)) return;
    const timed = TIMED_LINES.find(([prefix]) => String(event.text).startsWith(prefix));
    if (timed) {
      event.before = () => timed[1](player);
      return;
    }
  }

  /** Live's chat head for the line, over the shared lookup's: on this quest's page, and on the Mage's own, which has his Abyss talk. */
  function handleChatHead(event) {
    if (event.playing?.page === PAGE || event.playing?.page === MAGE_PAGE) event.expression = recordedHead(event) ?? event.expression;
  }

  function handleTalismanTaken(player) {
    takeAll(player, PORTAL_TALISMAN_WATER_ITEM_ID);
  }

  /** Capture 1693: Traiborn's "Do tell." is answered in a count dialog, "What is a thingummywut?" */
  function askThingummywut(player) {
    player.getDialogueManager().reset?.();
    player.setEnteredAmountAction({ acceptsZero: true, execute: (count) => answerThingummywut(player, Math.floor(Number(count) || 0)) });
    player.getPacketSender().sendEnterAmountPrompt("What is a thingummywut?");
  }

  function answerThingummywut(player, answer) {
    if (stageOf(player) !== STAGE_RIDDLE_TOLD) return;
    play(player, TRAIBORN_NPC_ID, "help-from-some-wizards-talking-to-traiborn-after-seeing-all-three-riddles", (raw) =>
      (stepById(raw, answer === THINGUMMYWUT ? "ERLp2D" : "n7mdk3")?.steps ?? []).map((step) =>
        step.text === "[number]!" ? { ...step, text: `${answer}!` } : step));
  }

  function handleSedridorBriefLine(player) {
    if (stageOf(player) === STAGE_SEDRIDOR) setStage(player, STAGE_TRAIBORN);
  }

  function handleTraibornBriefLine(player) {
    // STAGE_SEDRIDOR: the player left Sedridor before his line about the apprentices.
    const stage = stageOf(player);
    if (stage === STAGE_SEDRIDOR || stage === STAGE_TRAIBORN) setStage(player, STAGE_RIDDLE);
  }

  function handleChoice(event) {
    const { player, npcId, option } = event;
    if (!player || !MY_NPC_IDS.has(npcId)) return;
    if (npcId === PERSTEN_ALKHARID_NPC_ID) {
      if (option === "Who are you?") {
        setFlag(player, ASKED_WHO_ATTRIBUTE);
      } else if (option === "No." && stageOf(player) === 0) {
        setFlag(player, DECLINED_ATTRIBUTE);
      } else if (option === "Yes." && stageOf(player) === 0) {
        // The wiki's "Same as below" acceptance section is not expanded into the
        // start variant's branch; start the quest here so the next talk reaches
        // Persten's amulet hand-over even if that branch only says "that's a shame".
        if (!meetsStartRequirements(player)) {
          player.sendMessage("You need a Runecrafting level of 10 and must have completed Enter the Abyss to start this quest.");
          return;
        }
        setFlag(player, AMULET_GIVEN_ATTRIBUTE, false);
        setFlag(player, DECLINED_ATTRIBUTE, false);
        setStage(player, STAGE_STARTED);
      } else if (option === "Yes." && stageOf(player) === STAGE_TOWER && has(player, ABYSSAL_INCANTATION_ITEM_ID)) {
        // The transcript's jump leaves this "Yes." empty, so the runner's next menu is closed here.
        Scenes.later(player, 1, () => {
          if (!player.isRegistered()) return;
          player.getDialogueManager().reset?.();
          player.getPacketSender().sendInterfaceRemoval();
        });
        if (maySetOff(player, placeOf(event))) teleportToTower(player);
      }
      return;
    }
    if (npcId === TRAIBORN_NPC_ID) return;
    if ((SEDRIDOR_NPC_IDS.has(npcId) || npcId === PERSTEN_TOWER_NPC_ID) && option === "Not yet.") {
      if (stageOf(player) === STAGE_RIDDLE_DONE) setStage(player, STAGE_INCANTATION_READY);
    }
  }

  const teleporting = new WeakSet();

  function randomTile(area) {
    const pick = (min, max) => min + Math.floor(Math.random() * (max - min + 1));
    return { x: pick(area.minX, area.maxX), y: pick(area.minY, area.maxY), z: 0 };
  }

  /** A one-time teleport as live plays it: cast, the player's teleport animation, then arrival. */
  function castTeleport(player, caster, line, area, bit, varbit) {
    if (teleporting.has(player) || (teleports(player) & bit) !== 0) return;
    teleporting.add(player);
    const onWay = onTheWay(player);
    player.getMovementQueue().reset().setBlockMovement(true);
    const sound = (id) => player.getPacketSender().sendSound(id, 1, 0);
    Scenes.later(player, 1, () => {
      if (line) caster?.forceChat?.(line);
      caster?.performAnimation?.(new Animation(TELEPORT_CAST.animation));
      caster?.performGraphic?.(new Graphic(TELEPORT_CAST.graphic));
      sound(TELEPORT_CAST.sound);
    });
    Scenes.later(player, 3, () => {
      player.performAnimation(new Animation(TELEPORT_LEAVE.animation));
      player.performGraphic(new Graphic(TELEPORT_LEAVE.graphic, 0, TELEPORT_LEAVE.height));
      sound(TELEPORT_LEAVE.sound);
    });
    Scenes.later(player, 6, () => {
      teleporting.delete(player);
      player.getMovementQueue().setBlockMovement(false);
      if (!onWay()) return;
      player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
      player.setAttribute(TELEPORT_ATTRIBUTE, teleports(player) | bit);
      player.getPacketSender().sendVarbit(varbit, 1);
      moveTo(player, randomTile(area));
    });
  }

  function teleportToTower(player) {
    castTeleport(player, actorFor(player, PERSTEN_ALKHARID_NPC_ID), null,
      TOWER_ARRIVAL_AREA, TOWER_TELEPORT_BIT, 13753);
  }

  function teleportToAbyssCentre(player) {
    castTeleport(player, talkingTo.get(player), TELEPORT_LINE, ABYSS_ARRIVAL_AREA, ABYSS_TELEPORT_BIT, 13740);
  }

  /** Live titles the start menu; the transcript's choice has no title of its own. */
  function titleStartMenu(notice) {
    const { player, npcId, options } = notice;
    if (!player || npcId !== PERSTEN_ALKHARID_NPC_ID || stageOf(player) !== 0) return;
    const texts = (options ?? []).map((option) => option.text);
    if (texts.length === 2 && texts.includes("Yes.") && texts.includes("No.")) notice.prompt = START_PROMPT;
  }

  function handleCondition(event) {
    const { player, npcId, stepId } = event;
    if (!player || !MY_NPC_IDS.has(npcId)) return;
    if (
      stepId === "azV7CN" &&
      npcId === PERSTEN_ALKHARID_NPC_ID &&
      stageOf(player) === STAGE_INCANTATION &&
      !has(player, EYE_AMULET_ITEM_ID)
    ) {
      // Persten "finds" the lost amulet and keeps it.
      setStage(player, STAGE_COPIED);
    }
  }

  // The boxes live shows for the transcript's narrated steps: an item, or a statement.
  const EYE_AMULET_BOX = ["vQW58O", "MMRv1P", "pNBge3", "wIL3wh", "ZlYy2B", "FJLAsS", "RUIb_M", "Ip8_hY",
    "5f9QJZ", "PRt-AR", "MZvnSC", "7fimNu"];
  const MESSAGE_BOXES = new Map([
    ...EYE_AMULET_BOX.map((id) => [id, { items: [EYE_AMULET_ITEM_ID] }]),
    ...["QDRpz2", "L04HOi", "4t9kd_"].map((id) => [id, { items: [STRONG_CUP_OF_TEA_ITEM_ID] }]),
    ...["3jxb65", "9mZfyI", "SzAddC", "qOBPPr", "VVjWKh", "dFEOfF", "anGHDo"]
      .map((id) => [id, { items: [ABYSSAL_INCANTATION_ITEM_ID] }]),
    ["BOdA6N", { items: [BUCKET_OF_WATER_ITEM_ID] }],
    ["azT3ne", { items: [WEAK_CELL_ITEM_ID] }],
    ["4BZ1aw", { items: [WEAK_CELL_ITEM_ID] }],
    ["Z3WBoi", { items: [GUARDIAN_ESSENCE_ITEM_ID] }],
    ["cYvP1S", { items: [CATALYTIC_GUARDIAN_STONE_ITEM_ID] }],
    ["UFmstw", { items: [MEDIUM_CELL_ITEM_ID, PORTAL_TALISMAN_WATER_ITEM_ID] }],
    ["LUkI-K", { items: [PORTAL_TALISMAN_WATER_ITEM_ID] }],
    ["DKaEl4", { statement: true }],
    ["hW5ZdH", { statement: true, holdTicks: 3 }],
    ["ocx51_", { items: [MEDIUM_POUCH_ITEM_ID] }],
    ["iIiIu4", { statement: true }],
  ]);
  const FIREWORKS_BOX_STEP = "toe-fireworks";
  const FIREWORKS_HOLD_TICKS = 8;

  /** Three bursts of two, two ticks apart, as Traiborn finishes with a bang. */
  function fireworks(player) {
    const traiborn = actorFor(player, TRAIBORN_NPC_ID);
    FIREWORK_TILES.forEach((tiles, burst) => {
      const fire = () => {
        const sender = player.getPacketSender();
        traiborn?.performAnimation?.(new Animation(SEQ_FIREWORKS));
        sender.sendSound(SOUND_FIREWORK, 1, 0).sendSound(SOUND_FIREWORK_BURST, 1, 25);
        for (const [x, y] of tiles) {
          sender.sendGlobalGraphic?.(new Graphic(GFX_FIREWORK, 0, 62), new Location(x, y, 1));
        }
      };
      if (burst === 0) fire();
      else Scenes.later(player, burst * 2, fire);
    });
  }

  function handleAction(event) {
    const { player, npcId, stepId } = event;
    if (!player || !stepId || !MY_NPC_IDS.has(npcId)) return;
    if (stepId === FIREWORKS_BOX_STEP) {
      event.box = { statement: true, holdTicks: FIREWORKS_HOLD_TICKS };
      fireworks(player);
      return;
    }
    if (event.kind === "message" || MESSAGE_STEP_IDS.has(stepId)) {
      const box = MESSAGE_BOXES.get(stepId);
      if (box) event.box = { ...box };
      handleMessageStep(player, stepId);
      return;
    }
    switch (stepId) {
      case "Dj2PaV": // The captured "A blue portal opens" action follows the overhead chant.
        if (stageOf(player) !== STAGE_INCANTATION_READY || !hasIncantationCast(player)) return;
        player.setAttribute(BASEMENT_PORTAL_OPEN_ATTRIBUTE, true);
        syncBasementPortal(player);
        event.handled = true;
        return;
      case "5SxUiq":
      case "YdNgEz": // the Mage of Zamorak's one-time teleport
        if (!stageBetween(player, STAGE_TEA_DRUNK, STAGE_DARK_MAGE)) return;
        if (!has(player, EYE_AMULET_ITEM_ID) || !has(player, BUCKET_OF_WATER_ITEM_ID)) return;
        if (!talkMaySetOff(event)) return;
        offerAbyssTeleport(player);
        teleportToAbyssCentre(player);
        event.handled = true;
        event.end = true;
        return;
      case "5mu1Ni":
      case "ZOWKkY": // Persten teleports the player to the Wizards' Tower entrance
        if (stageOf(player) !== STAGE_TOWER || !has(player, ABYSSAL_INCANTATION_ITEM_ID)) return;
        if (!talkMaySetOff(event)) return;
        teleportToTower(player);
        event.handled = true;
        event.end = true;
        return;
      case "DLPFdT":
      case "XJ8F74":
      case "itFyK-": // "Incantation cutscene begins below."
        if (stageOf(player) !== STAGE_RIDDLE_DONE && stageOf(player) !== STAGE_INCANTATION_READY) return;
        event.handled = true;
        startIncantation(player, npcId);
        return;
      case "I_aoEy": // "Temple of the Eye cutscene continues below."
        if (stageOf(player) !== STAGE_INCANTATION_READY) return;
        event.handled = true;
        leaveForTemple(player);
        return;
      case "42nlhf": // Recorded two-part pan, held for24 ticks before Tamara speaks.
        if (stageOf(player) !== STAGE_PORTAL_OPEN || !arrivals.has(player)) return;
        event.handled = true;
        holdArrival(player);
        camera(player, [2399, 5645, 550], [2399, 5668, 300], { rate: 2, rate2: 0 });
        { const state = arrivals.get(player);
          Scenes.later(player, 3, () => {
            if (validArrival(player, state)) camera(player, [2399, 5645, 1100], [2399, 5668, 100], { rate: 2, rate2: 0 });
          });
          Scenes.later(player, 24, () => resumeArrival(player, state, "42nlhf"));
        }
        return;
      case "YPA4SV": // Raw1693: Tamara's locator sequence725 and spotanim2068, then3 ticks.
        if (stageOf(player) !== STAGE_PORTAL_OPEN || !arrivals.has(player)) return;
        event.handled = true;
        holdArrival(player);
        spawns.get(player)?.get("arrival-tamara")?.performAnimation(new Animation(LOCATOR_ANIMATION));
        spawns.get(player)?.get("arrival-tamara")?.performGraphic(new Graphic(LOCATOR_GRAPHIC, 0, 92));
        player.getPacketSender().sendSound?.(SOUND_CAST, 1, 25);
        { const state = arrivals.get(player);
          Scenes.later(player, 3, () => resumeArrival(player, state, "YPA4SV"));
        }
        return;
      case "MKvLzs": // "The cutscene ends." (the group is at the temple)
        if (stageOf(player) !== STAGE_PORTAL_OPEN) return;
        event.handled = true;
        // The arrival is over as the dialogue closes; the fade then hides the change.
        finishArrival(player);
        transition(player, () => {
          if (!player.isRegistered() || stageOf(player) !== STAGE_PORTAL_OPEN) return;
          switchScene(player, "temple");
          moveTo(player, TEMPLE_EXPLORE_TILE);
          setStage(player, STAGE_TEMPLE);
          endScene(player);
        });
        return;
      case "Wc3Ys0": // the vision begins
        if (stageOf(player) !== STAGE_APPRENTICES) return;
        event.handled = true;
        scenePhases.set(player, "vision");
        cinematic(player, true);
        Scenes.hold(player);
        Scenes.fade?.(player, true);
        Scenes.later(player, 2, () => {
          if (!player.isRegistered() || stageOf(player) !== STAGE_APPRENTICES) return;
          switchScene(player, "vision");
          moveTo(player, VISION_TILE);
          syncSpawns(player);
          camera(player, [2389, 5734, 760], [2403, 5739, 560]);
          walkToStone(player, npcId);
          Scenes.later(player, 2, () => tintVision(player));
        });
        return;
      case "9R5c1w":
      case "9kzaP8": // "Abyssal rift cutscene continues below."
        if (stageOf(player) !== STAGE_APPRENTICES && stageOf(player) !== STAGE_VISION) return;
        holdScene(event, player, (resume, alive) => {
          setStage(player, STAGE_VISION);
          cinematic(player, true);
          transition(player, () => {
            if (!player.isRegistered()) return;
            switchScene(player, "temple");
            moveTo(player, RIFT_SCENE_TILE);
            setSceneMusic(player, MUSIC_TEMPLE);
            scene(player, "rift");
            camera(player, [2395, 5662, 470], [2401, 5675, 270]);
          }, () => {
            if (alive()) play(player, PERSTEN_CUTSCENE_NPC_ID, "enter-the-gate-abyssal-rift-cutscene");
          });
        });
        return;
      case "dUuNRU": // Persten's revealing spell, and the temple rumbles
        if (stageOf(player) !== STAGE_VISION) return;
        holdScene(event, player, (resume) => revealRift(player, resume));
        return;
      case "A-fHIW": // "An abyssal rift opens."
        if (stageOf(player) !== STAGE_VISION) return;
        holdScene(event, player, (resume) => openRift(player, resume));
        return;
      case "9rf0HU": // "Persten is dragged into the rift."
        if (stageOf(player) !== STAGE_VISION || scenePhases.get(player) !== "rift") return;
        holdScene(event, player, (resume) => dragPersten(player, resume));
        return;
      case "U01fby": // "Abyssal creatures begin coming out of the rift."
        if (stageOf(player) !== STAGE_VISION) return;
        holdScene(event, player, (resume) => releaseCreatures(player, resume));
        return;
      case "OWkr_z": // Cordelia kills them and the Great Guardian appears
        if (stageOf(player) !== STAGE_VISION) return;
        holdScene(event, player, (resume) => repelCreatures(player, resume));
        return;
      case "2OgBfc": // "Great Guardian cutscene continues below."
        if (stageOf(player) !== STAGE_VISION) return;
        holdScene(event, player, (resume, alive) => {
          transition(player, () => {
            if (player.isRegistered() && stageOf(player) === STAGE_VISION) startTutorial(player);
          }, () => {
            if (alive()) play(player, CORDELIA_CUTSCENE_NPC_ID, "enter-the-gate-great-guardian-cutscene");
          });
        });
        return;
      case "PUnmxV": // Traiborn sets off fireworks
        if (stageOf(player) !== STAGE_RIDDLE_TOLD) return;
        event.handled = true;
        setStage(player, STAGE_RIDDLE_DONE);
        event.steps = [{ type: "message", id: FIREWORKS_BOX_STEP, text: event.text ?? event.action }];
        return;
      case "Gs6Qdo": // Cordelia's "see the puzzle again"
        if (!stageBetween(player, STAGE_RIDDLE, STAGE_RIDDLE_DONE)) return;
        event.handled = true;
        openPuzzleLater(player, "cordelia");
        return;
      case "t_zXOj": // Felix's
        if (!stageBetween(player, STAGE_RIDDLE, STAGE_RIDDLE_DONE)) return;
        event.handled = true;
        openPuzzleLater(player, "felix");
        return;
      case "HDrYiF": // Tamara's
        if (!stageBetween(player, STAGE_RIDDLE, STAGE_RIDDLE_DONE)) return;
        event.handled = true;
        openPuzzleLater(player, "tamara");
        return;
      case "9lBe0i": // the Guardian's beam seals the rift
        if (stageOf(player) !== STAGE_CLOSED) return;
        holdScene(event, player, (resume) => sealRift(player, resume));
        return;
      case "wd6dSZ": // "The player returns to the Wizards' Tower."
        if (stageOf(player) !== STAGE_CLOSED) return;
        holdScene(event, player, (resume) => {
          transition(player, () => {
            if (!player.isRegistered() || stageOf(player) !== STAGE_CLOSED) return;
            leaveScene(player);
            moveTo(player, BASEMENT_LANDING_TILE);
            setStage(player, STAGE_FINAL);
            endScene(player);
          }, resume);
        });
        return;
      case "_nVw7q": // "Sedridor cutscene continues below."
      case "m2nPIk":
        if (stageOf(player) !== STAGE_CLOSED && stageOf(player) !== STAGE_FINAL) return;
        event.handled = true;
        if (stageOf(player) === STAGE_CLOSED) setStage(player, STAGE_FINAL);
        event.steps = variantSteps("guardians-of-the-rift-sedridor-cutscene");
        return;
      case "9-Wilv": // "Congratulations! Quest complete!"
        if (stageOf(player) !== STAGE_FINAL) return;
        quest.complete(player);
        syncSpawns(player);
        event.handled = true;
        event.end = true;
        return;
      default:
        return;
    }
  }

  /** The incantation: fade into the private basement copy, then the chant. */
  function startIncantation(player, npcId) {
    Scenes.cancel(player);
    incantationPlaying.add(player);
    setStage(player, STAGE_INCANTATION_READY);
    cinematic(player, true);
    Scenes.hold(player);
    const manager = player.getDialogueManager();
    const held = manager.getCurrent();
    const interfaceId = player.getInterfaceId();
    let area = player.getPrivateArea();
    const stillOurs = () => player.isRegistered() && manager.getCurrent() === held
      && player.getInterfaceId() === interfaceId && player.getPrivateArea() === area
      && stageOf(player) === STAGE_INCANTATION_READY;
    const abandon = () => {
      incantationPlaying.delete(player);
      const ownScene = player.getPrivateArea() === area;
      const inCopy = currentSceneKind(player) === "incantation" && ownScene;
      if (inCopy) leaveIncantation(player);
      syncSpawns(player);
      Scenes.closeFade?.(player);
      if (ownScene) endScene(player);
      else cinematicTabs.delete(player);
    };
    Scenes.fade?.(player, true);
    Scenes.later(player, 2, () => {
      if (!stillOurs()) return abandon();
      switchScene(player, "incantation");
      area = player.getPrivateArea();
      moveTo(player, INCANTATION_PLAYER_TILE);
      syncSpawns(player);
      camera(player, [3107, 9563, 550], [3104, 9573, 250]);
      // Publish the new cast in native NPC sync before queued Continues can reach its overhead chant.
      Scenes.later(player, 2, () => {
        if (!stillOurs()) return abandon();
        Scenes.fade?.(player, false);
        play(player, npcId, "enter-the-gate-incantation-cutscene");
      });
    });
  }

  /** Back to the real basement, on the tile the incantation was watched from. */
  function leaveIncantation(player) {
    leaveScene(player);
    player.moveTo(new Location(INCANTATION_PLAYER_TILE.x, INCANTATION_PLAYER_TILE.y, INCANTATION_PLAYER_TILE.z));
  }

  /**
   * A death in a cutscene drops the chat, and its last lines, which let the player go, never come: it lets go now. The
   * incantation goes with its copy and its timers, to be watched again. Ours: no recording shows it.
   */
  function diedInScene({ player }) {
    if (!player || !cinematicTabs.has(player)) return;
    if (incantationPlaying.delete(player) || currentSceneKind(player) === "incantation") {
      Scenes.cancel(player);
      // A first death has them in Death's Office by now.
      if (currentSceneKind(player) === "incantation" && standsIn(sceneAreasFor(player).incantation, player)) leaveIncantation(player);
      else if (currentSceneKind(player) === "incantation") leaveScene(player);
      syncSpawns(player);
      Scenes.closeFade?.(player);
    }
    endScene(player);
  }

  /** Moved out of the incantation's copy or the arrival's: as above, a tick later, when a scene the player went to holds them itself. */
  function movedOut(player) {
    sceneKinds.delete(player);
    incantationPlaying.delete(player);
    Scenes.cancel(player);
    clearSpawns(player);
    Scenes.later(player, 1, () => {
      syncSpawns(player);
      Scenes.closeFade?.(player);
      if (player.getPrivateArea()) cinematicTabs.delete(player);
      else endScene(player);
    });
  }

  /** "The five of you enter the portal.": fade out, and the temple arrival two ticks later. */
  function leaveForTemple(player) {
    incantationPlaying.delete(player);
    // Without the incantation's copy (a replayed step) there is nothing to fade out of.
    if (currentSceneKind(player) !== "incantation") return startArrival(player);
    Scenes.hold(player);
    const manager = player.getDialogueManager();
    const held = manager.getCurrent();
    Scenes.fade?.(player, true);
    Scenes.later(player, 2, () => {
      if (!player.isRegistered() || manager.getCurrent() !== held || stageOf(player) !== STAGE_INCANTATION_READY) {
        Scenes.closeFade?.(player);
        if (currentSceneKind(player) === "incantation") leaveIncantation(player);
        syncSpawns(player);
        endScene(player);
        return;
      }
      startArrival(player);
      Scenes.later(player, 2, () => Scenes.fade?.(player, false));
    });
  }

  /** Holds the transcript while `scene` plays; it carries on when `scene` calls resume. */
  function holdScene(event, player, scene) {
    event.handled = true;
    event.wait = (resume) => {
      const manager = player.getDialogueManager();
      const waiting = manager.getCurrent();
      // A new conversation or a bank opened meanwhile owns the chat: the transcript stays put.
      const alive = () => player.isRegistered() && (manager.getCurrent() === waiting || !manager.getCurrent());
      scene(() => alive() && resume(), alive);
    };
  }

  function finishArrival(player) {
    const state = arrivals.get(player);
    if (!state) return;
    arrivals.delete(player);
    for (const actor of ARRIVAL_CAST) {
      const npc = spawns.get(player)?.get(actor.key);
      npc?.removeFlag?.(IGNORE_CLIPPING_FLAG);
      npc?.setScriptedMovement?.(false);
    }
    player.removeFlag?.(IGNORE_CLIPPING_FLAG);
    if (player.getNpcTransformationId?.() === ARRIVAL_CAMERA_NPC) player.setNpcTransformationId?.(state.model);
    if (player.getNpcViewDistance?.() === state.viewDistance) player.setNpcViewDistance?.(state.previousViewDistance);
  }

  function validArrival(player, state) {
    if (!state || arrivals.get(player) !== state) return false;
    const sameArea = currentSceneArea(player) === state.area;
    if (player.isRegistered() && stageOf(player) === STAGE_PORTAL_OPEN && sameArea
      && (state.held
        ? player.getDialogueManager().getCurrent() === state.held && player.getInterfaceId() === state.interfaceId
        : player.getDialogueManager().getOwner() === state.dialogueOwner && state.dialogueOwner !== undefined
          && player.getInterfaceId() === state.interfaceId)) return true;
    finishArrival(player);
    if (sameArea) {
      // Interrupted while still out by the portal: back inside the room.
      const south = state.area.sourceTile?.(TEMPLE_SCENE_SOURCE.x, TEMPLE_SCENE_SOURCE.y, 0)?.getY?.();
      if (south !== undefined && player.getLocation().getY() < south) moveTo(player, TEMPLE_ARRIVAL_STOP_TILE);
      for (const actor of ARRIVAL_CAST) setSpawn(player, actor.key, null, false);
      endScene(player);
    } else {
      // Another scene has the player now; its controls are its own.
      cinematicTabs.delete(player);
    }
    return false;
  }

  function holdArrival(player) {
    Scenes.hold(player);
    const state = arrivals.get(player);
    state.held = player.getDialogueManager().getCurrent();
    state.interfaceId = player.getInterfaceId();
  }

  function resumeArrival(player, state, after) {
    if (!validArrival(player, state)) return;
    state.held = null;
    play(player, PERSTEN_CUTSCENE_NPC_ID, ARRIVAL_VARIANT,
      steps => steps.slice(steps.findIndex(step => step.id === after) + 1));
    state.dialogueOwner = player.getDialogueManager().getOwner();
    state.interfaceId = player.getInterfaceId();
  }

  /** Raw1693 tick4468 arrival: camera5, walk-in15..31, first speech33. */
  function startArrival(player) {
    finishArrival(player);
    switchScene(player, "temple");
    moveTo(player, TEMPLE_ARRIVAL_TILE);
    const previousViewDistance = player.getNpcViewDistance();
    // Raw1693: the camera actor at5651 must see the portal party at5630 (21 tiles).
    const state = { area: currentSceneArea(player), model: player.getNpcTransformationId?.() ?? -1, held: null,
      previousViewDistance, viewDistance: Math.max(previousViewDistance, 21) };
    arrivals.set(player, state);
    // Hold before stage publication so syncSpawns does not populate the final cast early.
    holdArrival(player);
    setStage(player, STAGE_PORTAL_OPEN);
    cinematic(player, true);
    player.setNpcTransformationId?.(ARRIVAL_CAMERA_NPC);
    player.setNpcViewDistance(state.viewDistance);
    Scenes.later(player, 5, () => {
      if (!validArrival(player, state)) return;
      camera(player, [2399, 5636, 550], [2399, 5626, 300]);
      camera(player, [2399, 5645, 550], [2399, 5626, 300], { rate: 1, rate2: 0 });
    });
    for (const actor of ARRIVAL_CAST) {
      const cue = actor.arrival;
      Scenes.later(player, cue.spawn, () => {
        if (!validArrival(player, state)) return;
        setSpawn(player, actor.key, { ...actor, x: cue.x, y: cue.y }, true);
        const npc = spawns.get(player)?.get(actor.key);
        npc?.faceTile?.(sceneLocation(player, { x: cue.faceX, y: cue.faceY, z: 0 }));
        npc?.performGraphic(new Graphic(ARRIVAL_PORTAL_GRAPHIC));
        player.getPacketSender().sendSound?.(SOUND_PORTAL_ARRIVAL, 1, 0);
      });
      Scenes.later(player, cue.walk, () => {
        if (!validArrival(player, state)) return;
        const npc = spawns.get(player)?.get(actor.key);
        npc?.setFlag?.(IGNORE_CLIPPING_FLAG);
        npc?.getMovementQueue().addSteps(sceneLocation(player, actor));
      });
      Scenes.later(player, cue.walk + actor.y - cue.y + 1, () => {
        if (validArrival(player, state)) spawns.get(player)?.get(actor.key)?.removeFlag?.(IGNORE_CLIPPING_FLAG);
      });
    }
    // The player too: moved to the portal behind the camera, out of it at +16, and up the steps.
    Scenes.later(player, 3, () => {
      if (!validArrival(player, state)) return;
      state.outside = true;
      moveTo(player, ARRIVAL_PORTAL_TILE);
    });
    Scenes.later(player, 16, () => {
      if (!validArrival(player, state)) return;
      player.setNpcTransformationId?.(state.model);
      player.performGraphic(new Graphic(ARRIVAL_PORTAL_GRAPHIC));
      player.getPacketSender().sendSound?.(SOUND_PORTAL_ARRIVAL, 1, 0);
    });
    Scenes.later(player, 20, () => {
      if (!validArrival(player, state)) return;
      player.setFlag?.(IGNORE_CLIPPING_FLAG);
      player.getMovementQueue().setBlockMovement(false).addSteps(sceneLocation(player, TEMPLE_ARRIVAL_STOP_TILE));
    });
    Scenes.later(player, 28, () => {
      if (!validArrival(player, state)) return;
      state.outside = false;
      player.removeFlag?.(IGNORE_CLIPPING_FLAG);
      player.getMovementQueue().reset().setBlockMovement(true);
    });
    Scenes.later(player, 33, () => resumeArrival(player, state, "lpMRVQ"));
  }

  /**
   * The vision's opening: the chatbox is held while the player walks up to the Mysterious Stone
   * and the camera follows, then the voices pick up the transcript after the vision action.
   */
  function walkToStone(player, npcId) {
    Scenes.hold(player);
    const area = currentSceneArea(player);
    const inVision = () => player.isRegistered() && stageOf(player) === STAGE_APPRENTICES
      && scenePhases.get(player) === "vision" && currentSceneArea(player) === area;
    Scenes.later(player, VISION_WALK_TICKS, () => {
      if (!inVision()) return;
      camera(player, [2389, 5734, 760], [2403, 5728, 560], { rate: 1, rate2: 0 });
      player.getMovementQueue().setBlockMovement(false).requestWalk(sceneLocation(player, VISION_STONE_TILE), false);
    });
    // One tile a tick: the cutscene takes control back once the player reaches the stone.
    const walkTicks = VISION_TILE.y - VISION_STONE_TILE.y;
    Scenes.later(player, VISION_WALK_TICKS + walkTicks, () => {
      if (inVision()) player.getMovementQueue().reset().setBlockMovement(true);
    });
    Scenes.later(player, VISION_VOICES_TICKS, () => {
      if (!inVision()) return;
      play(player, npcId, VISION_VARIANT, (steps) => steps.slice(steps.findIndex((step) => step.id === "Wc3Ys0") + 1));
    });
  }

  function tintVision(player) {
    if (!player.isRegistered() || scenePhases.get(player) !== "vision") return;
    player.getPacketSender().mountSubInterface?.(FADE_UID, FADE_INTERFACE, 1, {
      postScripts: [{ scriptId: FADE_SCRIPT, args: VISION_TINT }],
    });
  }

  /** A temple scene still running for the player, in the copy it started in. */
  function sceneGuard(player) {
    const area = currentSceneArea(player);
    return () => player.isRegistered() && currentSceneArea(player) === area;
  }

  const shake = (player, amplitude) => CameraShake.send(player.getPacketSender(), "atmospheric", 0, amplitude);

  function riftLocs(player, edgeId) {
    setTutorialLoc(player, "rift", { ...RIFT_LOC, z: 0 });
    for (const x of RIFT_EDGE_TILES) {
      setTutorialLoc(player, `rift-edge-${x}`, { id: edgeId, x, y: RIFT_EDGE_Y, z: 0, face: edgeId === RIFT_OPEN_EDGE_ID ? 2 : 0 });
    }
  }

  function revealRift(player, resume) {
    const here = sceneGuard(player);
    const persten = spawns.get(player)?.get("rift-persten");
    const sender = player.getPacketSender();
    persten?.performAnimation(new Animation(SEQ_REVEAL));
    persten?.performGraphic(new Graphic(GFX_REVEAL, 0, 92));
    sender.sendSound?.(SOUND_CAST, 1, 25);
    persten?.getMovementQueue().addSteps(sceneLocation(player, { x: 2399, y: 5676, z: 0 }));
    camera(player, [2399, 5667, 470], [2399, 5684, 270], { rate: 3, rate2: 0 }, { rate: 1, rate2: 0 });
    Scenes.later(player, 3, () => {
      if (!here()) return;
      sender.sendSound?.(SOUND_RUMBLE, 1, 0);
      setSceneMusic(player, MUSIC_PREPARE);
      api.emitCustomEvent("music:unlock-track", { player, trackId: MUSIC_GUARDIANS });
      shake(player, 5);
      for (const [at, fromX, fromY, toX, toY, lands] of RUMBLE_DEBRIS) {
        const fall = () => {
          if (!here()) return;
          const from = sceneLocation(player, { x: fromX, y: fromY, z: 0 });
          const to = sceneLocation(player, { x: toX, y: toY, z: 0 });
          sender.sendProjectile?.(from, to, 0, lands, PROJECTILE_DEBRIS, 225, 6, null, 10, 0, 0);
          sender.sendGlobalGraphic?.(new Graphic(GFX_DEBRIS_LANDS, lands), to);
          sender.sendAreaSound?.(SOUND_DEBRIS, to.getX(), to.getY(), to.getZ(), 1, lands, 10);
        };
        if (at === 0) fall();
        else Scenes.later(player, at, fall);
      }
      Scenes.later(player, 1, () => here() && shake(player, 4));
      Scenes.later(player, 2, () => here() && shake(player, 3));
      Scenes.later(player, 3, () => here() && resume());
    });
  }

  function openRift(player, resume) {
    const here = sceneGuard(player);
    shake(player, 2);
    camera(player, [2399, 5667, 470], [2399, 5684, 270], { rate: 3, rate2: 0 }, { rate: 1, rate2: 0 });
    Scenes.later(player, 1, () => here() && shake(player, 1));
    Scenes.later(player, 2, () => here() && shake(player, 0));
    Scenes.later(player, 6, () => here()
      && camera(player, [2399, 5667, 710], [2399, 5684, 270], { rate: 3, rate2: 0 }, { rate: 1, rate2: 0 }));
    Scenes.later(player, 9, () => {
      if (!here()) return;
      riftLocs(player, RIFT_OPEN_EDGE_ID);
      player.getPacketSender().sendSound?.(SOUND_RIFT_OPENS, 1, 0);
    });
    Scenes.later(player, 11, () => here() && resume());
  }

  function dragPersten(player, resume) {
    const here = sceneGuard(player);
    const persten = spawns.get(player)?.get("rift-persten");
    persten?.performAnimation(new Animation(SEQ_DRAGGED));
    persten?.exactMove?.(sceneLocation(player, { x: 2399, y: 5687, z: 0 }), { startCycles: 0, endCycles: 30 });
    player.getPacketSender().sendSound?.(SOUND_DRAGGED, 1, 0);
    Scenes.later(player, 1, () => {
      if (!here()) return;
      scene(player, "rift-dragged");
      resume();
    });
  }

  function releaseCreatures(player, resume) {
    const here = sceneGuard(player);
    scene(player, "rift-open");
    for (const creature of RIFT_CREATURES) {
      const appear = () => {
        if (!here() || scenePhases.get(player) !== "rift-open") return;
        setSpawn(player, creature.key, { id: creature.id, x: creature.x, y: creature.y, z: 0, wanderRadius: 0 }, true);
        const npc = spawns.get(player)?.get(creature.key);
        npc?.performGraphic(new Graphic(GFX_CREATURE_ARRIVES));
        npc?.setFlag?.(IGNORE_CLIPPING_FLAG);
        npc?.setScriptedMovement?.(true);
        npc?.getMovementQueue().addSteps(sceneLocation(player, { x: creature.x, y: RIFT_CREATURE_ROW, z: 0 }));
        player.getPacketSender().sendSound?.(SOUND_PORTAL_ARRIVAL, 1, 0);
      };
      if (creature.delay === 0) appear();
      else Scenes.later(player, creature.delay, appear);
    }
    camera(player, [2399, 5667, 400], [2399, 5684, 270], { rate: 3, rate2: 0 }, { rate: 1, rate2: 0 });
    Scenes.later(player, 2, () => {
      const cordelia = spawns.get(player)?.get("rift-cordelia");
      if (here()) cordelia?.getMovementQueue().addSteps(sceneLocation(player, { x: 2399, y: 5672, z: 0 }));
    });
    Scenes.later(player, 5, () => here() && resume());
  }

  function repelCreatures(player, resume) {
    const here = sceneGuard(player);
    const sender = player.getPacketSender();
    const creatures = () => RIFT_CREATURES.map(({ key }) => spawns.get(player)?.get(key)).filter(Boolean);
    spawns.get(player)?.get("rift-cordelia")?.performAnimation(new Animation(SEQ_CORDELIA_CAST));
    sender.sendSound?.(SOUND_CORDELIA_CAST, 1, 2);
    Scenes.later(player, 1, () => {
      if (here()) for (const npc of creatures()) npc.performGraphic(new Graphic(GFX_CREATURE_STRUCK, 22, 128));
    });
    Scenes.later(player, 2, () => {
      if (here()) for (const id of SOUND_CORDELIA_HITS) sender.sendSound?.(id, 1, 4);
    });
    Scenes.later(player, 3, () => {
      if (here()) for (const npc of creatures()) npc.performAnimation(new Animation(CREATURE_DEATHS.get(npc.getId())));
    });
    Scenes.later(player, 5, () => here() && scene(player, "rift-cleared"));
    Scenes.later(player, 7, () => here() && camera(player, [2386, 5663, 970], [2408, 5667, 170]));
    Scenes.later(player, 9, () => {
      if (!here()) return;
      setSpawn(player, "scene-guardian", { id: GREAT_GUARDIAN_SCENE_NPC_ID, ...SCENE_GUARDIAN_TILE, wanderRadius: 0, face: 1,
        faceTile: { x: 2397, y: 5662, z: 0 } }, true);
      spawns.get(player)?.get("scene-guardian")?.performAnimation(new Animation(SEQ_GUARDIAN_APPEARS));
      sender.sendSound?.(SOUND_GUARDIAN_RETURNS, 1, 0);
    });
    Scenes.later(player, 12, () => here() && resume());
  }

  /** The closing beam: from the Guardian to the rift a tile at a time, then the rift shrinks away. */
  function sealRift(player, resume) {
    const here = sceneGuard(player);
    const sender = player.getPacketSender();
    spawns.get(player)?.get("closing-guardian")?.performAnimation(new Animation(SEQ_GUARDIAN_SEALS));
    sender.sendSound(SOUND_RIFT_BEAM, 1, 0);
    for (let y = 5667; y <= 5685; y++) {
      const height = y === 5667 ? 122 : y === 5668 ? 182 : 242;
      sender.sendGlobalGraphic?.(new Graphic(GFX_BEAM, 90 + (y - 5667), height), sceneLocation(player, { x: 2399, y, z: 0 }));
    }
    sender.sendGlobalGraphic?.(new Graphic(GFX_BEAM_END, 109, 242), sceneLocation(player, { x: 2399, y: 5686, z: 0 }));
    Scenes.later(player, 2, () => here() && camera(player, [2399, 5667, 820], [2399, 5684, 380]));
    Scenes.later(player, 5, () => {
      if (!here()) return;
      const rift = tutorialLocs.get(player)?.get("rift");
      if (rift) sender.sendObjectAnimation?.(rift, new Animation(SEQ_RIFT_CLOSES));
      sender.sendSound(SOUND_RIFT_SEALS, 1, 0);
    });
    Scenes.later(player, 9, () => {
      if (here()) setTutorialLoc(player, "rift", { ...RIFT_LOC, id: RIFT_CLOSED_LOC_ID, z: 0 });
    });
    Scenes.later(player, 11, () => here() && setSceneMusic(player, MUSIC_TEMPLE));
    Scenes.later(player, 12, () => here() && resume());
  }

  function handleMessageStep(player, stepId) {
    const sound = (id) => player.getPacketSender().sendSound(id, 1, 0);
    switch (stepId) {
      case "hW5ZdH": // the player steps up to the markings
        if (stageOf(player) !== STAGE_APPRENTICES || !currentSceneArea(player)) return;
        player.getMovementQueue().addSteps(sceneLocation(player, MARKINGS_TILE));
        return;
      case "MMRv1P":
      case "pNBge3":
      case "wIL3wh": // Persten hands you the amulet
        if (!stageBetween(player, STAGE_STARTED, STAGE_INCANTATION)) return;
        if (freeSlots(player) === 0 && !has(player, EYE_AMULET_ITEM_ID)) return;
        giveQuestItem(player, EYE_AMULET_ITEM_ID);
        player.getPacketSender().sendVarbit(13739, 1);
        setFlag(player, AMULET_GIVEN_ATTRIBUTE);
        setFlag(player, DECLINED_ATTRIBUTE, false);
        if (stageOf(player) < STAGE_APPRAISED) setStage(player, STAGE_APPRAISED);
        return;
      case "FJLAsS": // the Mage of Zamorak casts a spell on the amulet before asking for tea
        if (stageOf(player) !== STAGE_APPRAISED || !has(player, EYE_AMULET_ITEM_ID)) return;
        sound(SOUND_AMULET_APPRAISED);
        return;
      case "QDRpz2":
      case "L04HOi": // the Tea Seller hands you a strong cup of tea
        if (!stageBetween(player, STAGE_APPRAISED, STAGE_TEA_DRUNK)) return;
        if (freeSlots(player) === 0 && !has(player, STRONG_CUP_OF_TEA_ITEM_ID)) return;
        giveQuestItem(player, STRONG_CUP_OF_TEA_ITEM_ID);
        player.setAttribute(TEA_ATTRIBUTE, 1);
        player.getPacketSender().sendVarbit(13741, 1);
        return;
      case "4t9kd_": // the Mage of Zamorak takes and drinks the tea
        if (stageOf(player) !== STAGE_TEA_GIVEN) return;
        if (!has(player, STRONG_CUP_OF_TEA_ITEM_ID) || !has(player, BUCKET_OF_WATER_ITEM_ID)) return;
        takeAll(player, STRONG_CUP_OF_TEA_ITEM_ID);
        player.setAttribute(TEA_ATTRIBUTE, 2);
        sound(SOUND_TEA_DRUNK);
        setStage(player, STAGE_TEA_DRUNK);
        return;
      case "BOdA6N": // the player throws the bucket of water over the Dark Mage
        if (stageOf(player) !== STAGE_IN_ABYSS) return;
        if (!has(player, BUCKET_OF_WATER_ITEM_ID) || !has(player, EYE_AMULET_ITEM_ID)) return;
        take(player, BUCKET_OF_WATER_ITEM_ID);
        give(player, EMPTY_BUCKET_ITEM_ID);
        sound(SOUND_WATER_THROWN);
        setStage(player, STAGE_DARK_MAGE);
        return;
      case "5f9QJZ":
      case "PRt-AR": // the Dark Mage casts the spell on the amulet
        if (stageOf(player) !== STAGE_DARK_MAGE) return;
        if (!has(player, EYE_AMULET_ITEM_ID)) return;
        player.setAttribute(DARK_MAGE_ATTRIBUTE, 1);
        energyOrder(player);
        sound(SOUND_DARK_MAGE_CAST);
        return;
      case "qOBPPr": // Persten copies the incantation
        if (stageOf(player) !== STAGE_INCANTATION || !has(player, ABYSSAL_INCANTATION_ITEM_ID)) return;
        setFlag(player, INCANTATION_GIVEN_ATTRIBUTE);
        setStage(player, STAGE_COPIED);
        return;
      case "9mZfyI":
      case "SzAddC": // the Dark Mage hands you an incantation
        if (stageOf(player) !== STAGE_ENERGY_DONE) return;
        if (freeSlots(player) === 0 && !has(player, ABYSSAL_INCANTATION_ITEM_ID)) return;
        giveQuestItem(player, ABYSSAL_INCANTATION_ITEM_ID);
        setFlag(player, INCANTATION_GIVEN_ATTRIBUTE);
        player.getPacketSender().sendVarbit(13746, 1);
        setStage(player, STAGE_INCANTATION);
        return;
      case "MZvnSC": // you give the amulet back to Persten
        if (stageOf(player) !== STAGE_COPIED || !has(player, EYE_AMULET_ITEM_ID)) return;
        takeAll(player, EYE_AMULET_ITEM_ID);
        setStage(player, STAGE_AMULET_RETURNED);
        return;
      case "VVjWKh":
      case "dFEOfF": // Persten hands you a copy of the incantation
        if (!stageBetween(player, STAGE_COPIED, STAGE_SEDRIDOR)) return;
        if (freeSlots(player) === 0 && !has(player, ABYSSAL_INCANTATION_ITEM_ID)) return;
        giveQuestItem(player, ABYSSAL_INCANTATION_ITEM_ID);
        setFlag(player, INCANTATION_GIVEN_ATTRIBUTE);
        return;
      case "7fimNu": // Persten casts on the amulet
        if (!stageBetween(player, STAGE_COPIED, STAGE_TOWER)) return;
        sound(SOUND_PERSTEN_CAST);
        return;
      case "anGHDo": // you give the incantation to Sedridor
        if (stageOf(player) !== STAGE_TOWER || !has(player, ABYSSAL_INCANTATION_ITEM_ID)) return;
        takeAll(player, ABYSSAL_INCANTATION_ITEM_ID);
        setStage(player, STAGE_SEDRIDOR);
        return;
      case "LUkI-K": // Tamara hands you the talisman
        if (!inTutorial(player) || tutorialProgress(player) !== TUTORIAL_MEDIUM_GUARDIAN) return;
        if (freeSlots(player) === 0 && !has(player, PORTAL_TALISMAN_WATER_ITEM_ID)) return;
        giveQuestItem(player, PORTAL_TALISMAN_WATER_ITEM_ID);
        setTutorialStep(player, 100);
        return;
      default:
        return;
    }
  }

  // ---------------------------------------------------------------------------
  // Item on NPC / item on object
  // ---------------------------------------------------------------------------

  function handleItemOnNpc(event) {
    const { player, itemId } = event;
    const npcId = event.npcId ?? event.target?.getId?.();
    if (!player || npcId === undefined || npcId === null) return;
    if (itemId === EYE_AMULET_ITEM_ID && MAGE_OF_ZAMORAK_NPC_IDS.has(npcId)) {
      if (!isQuestComplete(player, "enter_the_abyss")) return;
      if (stageOf(player) < STAGE_STARTED || stageOf(player) >= STAGE_TEA_DRUNK) return;
      const variant = selectMageVariant(player);
      if (!variant) return;
      event.handled = true;
      playOption(player, npcId, variant, /amulet/i);
      return;
    }
    if (itemId === EYE_AMULET_ITEM_ID && npcId === DARK_MAGE_NPC_ID) {
      if (stageOf(player) < STAGE_IN_ABYSS || stageOf(player) >= STAGE_DARK_MAGE || darkMageState(player) !== 0) return;
      event.handled = true;
      playOption(player, npcId, "herbert-and-the-dark-mage-talking-to-the-dark-mage", /amulet/i);
      return;
    }
    if (itemId === ABYSSAL_INCANTATION_ITEM_ID && SEDRIDOR_NPC_IDS.has(npcId)) {
      if (stageOf(player) < STAGE_TOWER || stageOf(player) >= STAGE_SEDRIDOR) return;
      event.handled = true;
      playOption(player, npcId, "help-from-some-wizards-talking-to-archmage-sedridor", /incantation/i);
      return;
    }
    if ((itemId === ABYSSAL_INCANTATION_ITEM_ID || itemId === EYE_AMULET_ITEM_ID) && npcId === PERSTEN_ALKHARID_NPC_ID) {
      const variant = stageBetween(player, STAGE_INCANTATION, STAGE_TOWER) ? selectPerstenVariant(player, npcId) : null;
      if (!variant) return;
      event.handled = true;
      play(player, npcId, variant);
    }
  }

  /** An item used on an NPC goes straight to what its menu option would say. */
  function playOption(player, npcId, variant, option) {
    play(player, npcId, variant, (raw) => optionSteps(raw, option) ?? raw);
  }

  function handleItemOnObject(event) {
    const { player, itemId, objectId } = event;
    if (!player) return;
    if (itemId === EYE_AMULET_ITEM_ID && objectId === CHAOS_ALTAR_OBJECT_ID) {
      if (!stageBetween(player, STAGE_STARTED, STAGE_TEA_DRUNK)) return;
      player.sendMessage("The eye carved into the amulet stares back at the chaos altar.");
      event.handled = true;
    }
  }

  /** Capture 1693: Tamara's talisman opens the closed Guardian of Water, and is used up. */
  function useTalismanOnGuardian(event) {
    const { player, objectId } = event;
    if (objectId !== GUARDIAN_OF_WATER_CLOSED_OBJECT_ID && objectId !== GUARDIAN_OF_WATER_OPEN_OBJECT_ID) return false;
    if (!inTutorial(player) || tutorialProgress(player) !== TUTORIAL_MEDIUM_GUARDIAN) return false;
    if (!has(player, PORTAL_TALISMAN_WATER_ITEM_ID)) return false;
    takeAll(player, PORTAL_TALISMAN_WATER_ITEM_ID);
    altarTrip(player, WATER_OVERLAY, WATER_ALTAR_TILE, "You step through the rift and find yourself at the Water Altar.");
    event.handled = true;
    return true;
  }

  function useAmuletOnChapel(event) {
    handleItemOnObject(event);
    return event.handled === true;
  }

  // ---------------------------------------------------------------------------
  // Object interactions
  // ---------------------------------------------------------------------------

  function tutorialLocation(player, tile) {
    return sceneLocation(player, tile);
  }

  /** What only this player sees of the tutorial: the barrier and the Guardians it has opened. */
  function setTutorialLoc(player, key, definition) {
    let locs = tutorialLocs.get(player);
    if (!locs) {
      locs = new Map();
      tutorialLocs.set(player, locs);
    }
    const existing = locs.get(key);
    if (existing && definition && existing.getId() === definition.id) return;
    if (existing) {
      ObjectManager.deregister(existing, true);
      locs.delete(key);
      // A loc over one of the map's own (an opened Guardian) gives that one back.
      if (!definition && existing.__tutorialRestore) player.getPacketSender().sendObject(existing.__tutorialRestore);
    }
    if (!definition) return;
    const area = player.getPrivateArea?.() ?? null;
    const object = new GameObject(definition.id, tutorialLocation(player, definition), definition.type ?? 10, definition.face ?? 0, area).setOwner(player);
    if (area && typeof area.add === "function") area.add(object);
    if (definition.restoreId !== undefined) {
      object.__tutorialRestore = new GameObject(definition.restoreId, tutorialLocation(player, definition), definition.type ?? 10, definition.face ?? 0, area);
    }
    ObjectManager.register(object, true);
    locs.set(key, object);
  }

  function clearTutorialLocs(player) {
    const locs = tutorialLocs.get(player);
    if (!locs) return;
    for (const object of locs.values()) ObjectManager.deregister(object, true);
    tutorialLocs.delete(player);
  }

  // Mind opens on Tamara's "your answer" and closes as Water opens (step 80); Water closes on the
  // Great Guardian's "I must conserve my power".
  function mindGuardianOpen(player) {
    const step = tutorialStep(player);
    return step >= 60 && step < 80;
  }

  function waterGuardianOpen(player) {
    return tutorialStep(player) >= 80 && !flag(player, WATER_CLOSED_ATTRIBUTE)
      && tutorialProgress(player) < TUTORIAL_WATER_STONES_TWO;
  }

  /** The tile, barrier, opened Guardians, rift guardians and tools for the tutorial's progress. */
  function syncTutorialScene(player) {
    if (!inTutorial(player) || !currentSceneArea(player)) {
      // Only the tutorial's own locs: the cutscenes' rift stays (a change of copy clears everything).
      for (const key of ["tile", "barrier", "mind", "water"]) setTutorialLoc(player, key, null);
      for (const key of ["barrier-npc", "great-guardian", ...FIGHT_KEYS]) setSpawn(player, key, null, false);
      setSpawn(player, "scene-guardian", null, false);
      tutorialFights.delete(player);
      return;
    }
    const progress = tutorialProgress(player);
    const placed = progress >= TUTORIAL_CELL;
    const strong = progress >= TUTORIAL_MEDIUM_CELL;
    const tileId = strong ? MEDIUM_CELL_TILE_OBJECT_ID : placed ? WEAK_CELL_TILE_OBJECT_ID : INACTIVE_CELL_TILE_OBJECT_ID_2;
    setTutorialLoc(player, "tile", tutorialStep(player) >= 25 ? { ...CELL_TILE, id: tileId, type: 22 } : null);
    setTutorialLoc(player, "barrier", placed ? { ...BARRIER_TILE, id: strong ? MEDIUM_BARRIER_OBJECT_ID : WEAK_BARRIER_OBJECT_ID } : null);
    setTutorialLoc(player, "mind", mindGuardianOpen(player)
      ? { ...MIND_GUARDIAN_LOC, id: GUARDIAN_OF_MIND_OPEN_OBJECT_ID, restoreId: GUARDIAN_OF_MIND_CLOSED_OBJECT_ID } : null);
    setTutorialLoc(player, "water", waterGuardianOpen(player)
      ? { ...WATER_GUARDIAN_LOC, id: GUARDIAN_OF_WATER_OPEN_OBJECT_ID, restoreId: GUARDIAN_OF_WATER_CLOSED_OBJECT_ID } : null);
    riftLocs(player, RIFT_OPEN_EDGE_ID);
    syncGreatGuardian(player);
    syncFight(player);
    ensureTutorialTools(player);
  }

  /** The Great Guardian has no "Power-up" (11455) until the first altar trip is made. */
  function syncGreatGuardian(player) {
    const id = tutorialProgress(player) >= TUTORIAL_MIND_STONES ? GREAT_GUARDIAN_NPC_ID : GREAT_GUARDIAN_SCENE_NPC_ID;
    const existing = spawns.get(player)?.get("great-guardian");
    if (existing && existing.getId?.() !== id) setSpawn(player, "great-guardian", null, false);
    setSpawn(player, "great-guardian", { id, ...GREAT_GUARDIAN_TILE, wanderRadius: 0, face: 1,
      faceTile: { x: 2463, y: 5744, z: 0 } }, true);
  }

  /** Capture 1693: a chisel and a bronze pickaxe lie by the tables for the taking. */
  function ensureTutorialTools(player) {
    const manager = api.getItemOnGroundManager();
    const tools = [
      [CHISEL_ITEM_ID, CHISEL_GROUND_TILE, () => has(player, CHISEL_ITEM_ID)],
      [ItemIdentifiers.BRONZE_PICKAXE, PICKAXE_GROUND_TILE, () => hasPickaxe(player)],
    ];
    for (const [itemId, tile, held] of tools) {
      if (held()) continue;
      const location = tutorialLocation(player, tile);
      if (manager.getGroundItem(player.getUsername(), itemId, location, player.getPrivateArea?.() ?? null)) continue;
      manager.registerLocation(player, new Item(itemId, 1), location);
    }
  }

  function startTutorial(player) {
    scenePhases.delete(player);
    setSpawn(player, "scene-guardian", null, false);
    switchScene(player, "tutorial");
    moveTo(player, TUTORIAL_ARRIVAL_TILE);
    setFlag(player, FELIX_CELLS_ATTRIBUTE, false);
    setFlag(player, FELIX_BENCH_ATTRIBUTE, false);
    setFlag(player, MIND_BRIEFED_ATTRIBUTE, false);
    setFlag(player, WATER_CLOSED_ATTRIBUTE, false);
    player.setAttribute(TUTORIAL_STEP_ATTRIBUTE, 0);
    setTutorialProgress(player, TUTORIAL_START);
    setStage(player, STAGE_GUARDIAN);
    setTutorialStep(player, 5);
    endScene(player);
  }

  // ---------------------------------------------------------------------------
  // The fight behind the barrier. Nobody dies in the tutorial: live runs a fresh cast after
  // each altar trip, whose hits only move health bars.
  // ---------------------------------------------------------------------------

  function fightRound(player) {
    const progress = tutorialProgress(player);
    if (progress < TUTORIAL_CELL) return null;
    if (progress < TUTORIAL_MIND_STONES) return "first";
    if (progress < TUTORIAL_WATER_STONES) return "mind";
    if (progress < TUTORIAL_WATER_STONES_TWO) return "water";
    return "last";
  }

  /** A scripted fighter or barrier at a source tile: it stays where the script puts it. */
  function spawnFighter(player, key, id, x, y, walkTo) {
    const existing = spawns.get(player)?.get(key);
    if (existing && existing.getId?.() !== id) setSpawn(player, key, null, false);
    if (spawns.get(player)?.has(key)) return spawns.get(player).get(key);
    setSpawn(player, key, { id, x, y, z: 0, wanderRadius: 0 }, true);
    const npc = spawns.get(player)?.get(key);
    if (!npc) return undefined;
    const hitpoints = FIGHTERS.get(id)?.hitpoints;
    npc.setFlag?.("combat:no-regen");
    npc.setFlag?.(IGNORE_CLIPPING_FLAG);
    npc.setScriptedMovement?.(true);
    if (hitpoints) {
      npc.setMaxHitpoints?.(hitpoints);
      npc.setHitpoints?.(hitpoints);
    }
    if (walkTo) walkFighter(player, npc, [walkTo]);
    return npc;
  }

  function walkFighter(player, npc, path) {
    for (const [x, y] of path) npc.getMovementQueue().addSteps(sceneLocation(player, { x, y, z: 0 }));
  }

  /** Which rift guardians the progress has made; each new round puts them where live does. */
  function guardianMade(player, key) {
    const progress = tutorialProgress(player);
    const owned = spawns.get(player)?.has(key) === true;
    if (key === "guardian-medium") return progress >= TUTORIAL_MEDIUM_GUARDIAN || (progress === TUTORIAL_POWERED_TWO && owned);
    if (fightRound(player) === "last" && key === "guardian-elemental") return false;
    if (key === "guardian-catalytic") return progress >= TUTORIAL_PILES || (progress === TUTORIAL_PILE_ONE && owned);
    return progress >= TUTORIAL_PILES || (progress >= TUTORIAL_PILE_ONE && owned);
  }

  const GUARDIAN_NPC_BY_KEY = {
    "guardian-elemental": WEAK_ELEMENTAL_GUARDIAN_NPC_ID,
    "guardian-catalytic": WEAK_CATALYTIC_GUARDIAN_NPC_ID,
    "guardian-medium": MEDIUM_ELEMENTAL_GUARDIAN_NPC_ID,
  };

  function syncFight(player) {
    const round = fightRound(player);
    const previous = tutorialFights.get(player);
    if (!round) {
      for (const key of ["barrier-npc", ...FIGHT_KEYS]) setSpawn(player, key, null, false);
      tutorialFights.delete(player);
      return;
    }
    // A round starts again only when there is no fight: after an altar trip, a login or a re-entry.
    const fight = previous ?? { round, tick: 0, engaged: false, barrierHits: 0, queued: [] };
    fight.round = round;
    const cast = previous ? undefined : RETURN_CASTS[round];
    setupBarrier(player);
    for (const key of ["guardian-elemental", "guardian-catalytic", "guardian-medium"]) {
      if (!guardianMade(player, key)) {
        setSpawn(player, key, null, false);
        continue;
      }
      if (spawns.get(player)?.has(key)) continue;
      const post = GUARDIAN_POSTS[key];
      const [x, y, toX, toY] = cast?.guardians[key] ?? [post.x, post.y, post.x, post.y];
      spawnFighter(player, key, GUARDIAN_NPC_BY_KEY[key], x, y, x === toX && y === toY ? undefined : [toX, toY]);
    }
    if (cast) {
      for (const [key, id, x, y, toX, toY] of cast.creatures) spawnFighter(player, key, id, x, y, [toX, toY]);
    } else if (round === "first" && tutorialStep(player) >= 35) {
      spawnFighter(player, "creature-a", ABYSSAL_LEECH_NPC_ID, CREATURE_SPAWN_TILE.x, CREATURE_SPAWN_TILE.y,
        [CREATURE_ATTACK_TILE.x, CREATURE_ATTACK_TILE.y]);
    }
    if (!previous) startFight(player, fight);
  }

  function setupBarrier(player) {
    const strong = tutorialProgress(player) >= TUTORIAL_MEDIUM_CELL;
    const existing = spawns.get(player)?.get("barrier-npc");
    if (existing) return;
    setSpawn(player, "barrier-npc", { id: strong ? STRONG_BARRIER_NPC_ID : WEAK_BARRIER_NPC_ID, ...BARRIER_TILE, wanderRadius: 0 }, true);
    const barrier = spawns.get(player)?.get("barrier-npc");
    if (!barrier) return;
    barrier.setFlag?.("combat:no-regen");
    barrier.setMaxHitpoints?.(strong ? 100 : 50);
    barrier.setHitpoints?.(strong ? 50 : 20);
    barrier.setHealthBar?.(BARRIER_HEADBAR);
    showBarrierBar(barrier);
  }

  function showBarrierBar(barrier) {
    if (!barrier.getHitpoints) return;
    const max = barrier.getMaxHitpoints?.() || 1;
    barrier.showHeadbar?.(BARRIER_HEADBAR.id, { fill: Math.round((barrier.getHitpoints() * BARRIER_HEADBAR.width) / max) });
  }

  function splat(npc, damage) {
    const { HitDamage, HitMask } = api.core;
    if (!npc?.addTickHit || !HitDamage) return;
    if (!npc.getHitpoints) return;
    const floor = FIGHTERS.get(npc.getId?.())?.floor ?? 1;
    const dealt = npc.getHitpoints() - damage >= floor ? damage : 0;
    const hit = new HitDamage(dealt, dealt > 0 ? HitMask.RED : HitMask.BLUE);
    const type = dealt > 0 ? SPLAT_DAMAGE : SPLAT_BLOCKED;
    hit.setSplatTypes?.(type, type);
    npc.addTickHit(dealt > 0 ? npc.decrementHealth(hit) : hit);
  }

  function healBarrier(player, hitpoints) {
    const barrier = spawns.get(player)?.get("barrier-npc");
    const { HitDamage, HitMask } = api.core;
    if (!barrier?.addTickHit || !barrier.getHitpoints || !HitDamage) return;
    const gain = Math.max(0, hitpoints - barrier.getHitpoints());
    barrier.setHitpoints(hitpoints);
    barrier.addTickHit(new HitDamage(gain, HitMask.GREEN).setSplatTypes(SPLAT_HEAL, SPLAT_HEAL));
  }

  /** The medium cell: the barrier becomes the stronger one, healed to half of 100. */
  function strengthenBarrier(player) {
    const barrier = spawns.get(player)?.get("barrier-npc");
    if (!barrier) return;
    barrier.setNpcTransformationId?.(STRONG_BARRIER_NPC_ID);
    barrier.setMaxHitpoints?.(100);
    healBarrier(player, 50);
  }

  function startFight(player, fight) {
    tutorialFights.set(player, fight);
    const tick = () => {
      if (tutorialFights.get(player) !== fight || !player.isRegistered() || !inTutorial(player)
        || !currentSceneArea(player)) {
        if (tutorialFights.get(player) === fight) tutorialFights.delete(player);
        return;
      }
      stepTutorialFight(player, fight);
      Scenes.later(player, 1, tick);
    };
    Scenes.later(player, 1, tick);
  }

  const walking = (npc) => npc.getMovementQueue?.().hasPendingWork?.() === true;

  function tileGap(a, x, y) {
    const location = a.getLocation();
    return Math.max(Math.abs(location.getX() - x), Math.abs(location.getY() - y));
  }

  /** One attacker's blow: its sequence, the target's flinch, and the splat as it lands. */
  function strike(fight, attacker, target, damage) {
    const mine = FIGHTERS.get(attacker.getId?.());
    const theirs = FIGHTERS.get(target.getId?.());
    if (!mine || !theirs) return;
    attacker.setPositionToFace?.(target.getLocation());
    attacker.performAnimation(new Animation(mine.attack));
    target.performAnimation(new Animation(theirs.defend, mine.ranged ? 60 : 0));
    fight.queued.push({ at: fight.tick + (mine.ranged ? 2 : 1), npc: target, damage });
  }

  const roll = (min, max) => min + Math.floor(Math.random() * (max - min + 1));

  /** Live's damage: nothing lands in the first two rounds, then the later casts take a little. */
  function fightDamage(round, key) {
    if (round === "water") {
      if (key === "creature-b") return roll(1, 3);
      return key === "creature-a" || key === "guardian-medium" ? 1 : 0;
    }
    if (round === "last") {
      if (key === "guardian-medium") return roll(0, 5);
      return key === "creature-a" || key === "creature-b" ? roll(1, 3) : 0;
    }
    return 0;
  }

  function stepTutorialFight(player, fight) {
    const owned = spawns.get(player);
    if (!owned) return;
    fight.tick++;
    for (const hit of fight.queued.filter((entry) => entry.at <= fight.tick)) splat(hit.npc, hit.damage);
    fight.queued = fight.queued.filter((entry) => entry.at > fight.tick);

    const first = owned.get("creature-a");
    const second = owned.get("creature-b");
    const duels = [
      ["creature-a", owned.has("guardian-medium") && fight.round === "last" ? "guardian-medium"
        : owned.has("guardian-elemental") ? "guardian-elemental" : "guardian-medium"],
      [second ? "creature-b" : "creature-a", "guardian-catalytic"],
    ];
    let creatureBusy = new Set();
    for (const [creatureKey, guardianKey] of duels) {
      const creature = owned.get(creatureKey);
      const guardian = owned.get(guardianKey);
      if (!creature || !guardian) continue;
      const range = FIGHTERS.get(guardian.getId?.())?.ranged ? 6 : 2;
      const at = creature.getLocation();
      if (tileGap(guardian, at.getX(), at.getY()) > range || walking(guardian)) continue;
      fight.engaged = true;
      creatureBusy.add(creatureKey);
      if (fight.tick % 4 === 0) strike(fight, creature, guardian, fightDamage(fight.round, guardianKey));
      if (fight.tick % 4 === 2) strike(fight, guardian, creature, fightDamage(fight.round, creatureKey));
    }
    hitBarrier(player, fight, first, second, creatureBusy);
    const barrier = owned.get("barrier-npc");
    if (barrier && fight.tick % 5 === 0) showBarrierBar(barrier);
  }

  /** The creatures' own blows on the barrier, with each round's captured cadence. */
  function hitBarrier(player, fight, first, second, busy) {
    const barrier = spawns.get(player)?.get("barrier-npc");
    if (!barrier || !first) return;
    const strong = tutorialProgress(player) >= TUTORIAL_MEDIUM_CELL;
    if (fight.round === "last") {
      // The second guardian of the Abyss spits at the barrier from behind.
      if (!second || fight.tick < 3 || fight.tick % 4 !== 1) return;
      const from = second.getLocation();
      const to = sceneLocation(player, BARRIER_TARGET_TILE);
      const attack = FIGHTERS.get(second.getId?.())?.attack;
      if (attack) second.performAnimation(new Animation(attack));
      const sender = player.getPacketSender();
      sender.sendProjectile?.(from, to, 0, 60, PROJECTILE_ABYSSAL_SPIT, 25, 36, null, 25, 15, 11);
      sender.sendAreaSound?.(SOUND_ABYSSAL_SPIT, from.getX(), from.getY(), from.getZ(), 1, 25, 8);
      const damage = strong ? (Math.random() < 0.5 ? 0 : 3) : ((barrier.getHitpoints?.() ?? 0) > 8 ? 4 : 0);
      fight.queued.push({ at: fight.tick + 2, npc: barrier, damage });
      return;
    }
    const arrived = !walking(first);
    if (!arrived || busy.has("creature-a") || (fight.round === "first" && fight.engaged)) return;
    if (fight.round !== "first" && fight.barrierHits >= (fight.round === "mind" ? 2 : 1)) return;
    if (fight.tick % 2 !== 0) return;
    const attack = FIGHTERS.get(first.getId?.())?.attack;
    if (attack) first.performAnimation(new Animation(attack));
    fight.barrierHits++;
    splat(barrier, (barrier.getHitpoints?.() ?? 0) > 10 ? 1 : 0);
  }

  /** Where the capture's hint arrow points for the tutorial's progress. */
  function tutorialHint(player) {
    const sender = player.getPacketSender();
    sender.clearHintArrow();
    if (!inTutorial(player)) return;
    if (!currentSceneArea(player)) {
      altarHint(player);
      return;
    }
    const owned = spawns.get(player);
    const npc = (key) => {
      const target = owned?.get(key);
      if (!target) return;
      // An NPC arrow has nothing to draw until the NPC is in view, so a far one points at its tile.
      const at = target.getLocation();
      if (tileGap(player, at.getX(), at.getY()) > NPC_VIEW_TILES) sender.sendPositionalHint(at, 2, 128, at.getZ());
      else sender.sendEntityHint(target);
    };
    const at = (hint) => {
      const [x, y, height, place] = HINTS[hint];
      sender.sendPositionalHint(sceneLocation(player, { x, y, z: 0 }), place, height, 0);
    };
    const step = tutorialStep(player);
    if (step < 15) return;
    // The arrow stays on Tamara until her conversation has said what comes next.
    if ((step >= 30 && step < 40) || (step >= 50 && step < 55 && !has(player, GUARDIAN_FRAGMENTS_ITEM_ID)) || (step >= 75 && step < 80)
      || (step >= 95 && step < 100) || (step >= 105 && step < 110)) return npc("tamara-tutorial");
    const progress = tutorialProgress(player);
    const fragments = player.getInventory().getAmount(GUARDIAN_FRAGMENTS_ITEM_ID);
    const essence = player.getInventory().getAmount(GUARDIAN_ESSENCE_ITEM_ID);
    const weak = has(player, WEAK_CELL_ITEM_ID);
    const uncharged = has(player, UNCHARGED_CELL_ITEM_ID);
    const medium = has(player, MEDIUM_CELL_ITEM_ID);
    const lost = lostAltarItems(player, progress).length > 0;
    const gather = (portal) => {
      if (fragments > 0 && fragments < FRAGMENTS_A_ROUND) return at("remains");
      if (fragments >= FRAGMENTS_A_ROUND) return at("workbench");
      if (essence === 0) return at("remains");
      return uncharged ? at(portal) : at("unchargedCells");
    };
    switch (progress) {
      case TUTORIAL_START: return npc("felix-tutorial");
      case TUTORIAL_FELIX:
        if (step < 20) return npc("felix-tutorial");
        return weak ? npc("tamara-tutorial") : at("weakCells");
      case TUTORIAL_TAMARA: return step < 25 ? npc("tamara-tutorial") : at("cellTile");
      case TUTORIAL_CELL:
        if (step < 45) return npc("felix-tutorial");
        return weak ? at("elementalPile") : at("weakCells");
      case TUTORIAL_PILE_ONE:
        if (!weak) return at("weakCells");
        return at(owned?.has("guardian-elemental") ? "catalyticPile" : "elementalPile");
      case TUTORIAL_PILES:
        if (fragments >= FRAGMENTS_A_ROUND) {
          // Felix explains the workbench first; once he has, the arrow moves to it.
          return flag(player, FELIX_BENCH_ATTRIBUTE) ? at("workbench") : npc("felix-tutorial");
        }
        return at("remains");
      case TUTORIAL_ESSENCE:
        if (essence === 0 && fragments < FRAGMENTS_A_ROUND) return at("remains");
        if (fragments > 0) return at("workbench");
        if (step < 60) return npc("tamara-tutorial");
        return uncharged ? at("mindPortal") : at("unchargedCells");
      case TUTORIAL_MIND_STONES: return weak ? at("cellTile") : npc("tamara-tutorial");
      case TUTORIAL_REPOWERED: return lost ? npc("tamara-tutorial") : npc("great-guardian");
      case TUTORIAL_POWERED_ONE: return gather("waterPortal");
      case TUTORIAL_WATER_STONES: return lost ? npc("tamara-tutorial") : npc("great-guardian");
      case TUTORIAL_POWERED_TWO: return medium ? at("elementalPile") : npc("tamara-tutorial");
      case TUTORIAL_MEDIUM_GUARDIAN:
        if (!has(player, PORTAL_TALISMAN_WATER_ITEM_ID)) return npc("tamara-tutorial");
        return gather("waterPortal");
      case TUTORIAL_WATER_STONES_TWO: return lost ? npc("tamara-tutorial") : at("cellTile");
      case TUTORIAL_MEDIUM_CELL: return lost ? npc("tamara-tutorial") : npc("great-guardian");
      default: return undefined;
    }
  }

  /** Inside an altar: the arrow is on the altar, and on the exit portal once the essence is used. */
  function altarHint(player) {
    const here = player.getLocation();
    for (const hint of Object.values(ALTAR_HINTS)) {
      if (Math.max(Math.abs(here.getX() - hint.near[0]), Math.abs(here.getY() - hint.near[1])) > 32) continue;
      const [x, y, height] = has(player, GUARDIAN_ESSENCE_ITEM_ID) ? hint.altar : hint.exit;
      player.getPacketSender().sendPositionalHint(new Location(x, y, 0), 2, height, 0);
    }
  }

  function stopTutorialAction(player) {
    const action = tutorialActions.get(player);
    if (!action) return;
    action.stopped = true;
    tutorialActions.delete(player);
    player.performAnimation(new Animation(-1));
  }

  /** A repeating skill action: moving away (or another click) ends it. */
  function startTutorialAction(player, step) {
    stopTutorialAction(player);
    const origin = player.getLocation().clone();
    const action = { stopped: false };
    tutorialActions.set(player, action);
    let ticks = 0;
    const tick = () => {
      if (action.stopped || !player.isRegistered()) return;
      if (died(player) || !player.getLocation().equals(origin) || step(++ticks) === false) {
        stopTutorialAction(player);
        return;
      }
      Scenes.later(player, 1, tick);
    };
    Scenes.later(player, 1, tick);
  }

  function takeFloorChisel(event) {
    const { player } = event;
    if (!inTutorial(player) || tutorialProgress(player) < TUTORIAL_CELL) return false;
    if (freeSlots(player) === 0 || has(player, CHISEL_ITEM_ID)) return false;
    give(player, CHISEL_ITEM_ID);
    event.handled = true;
    return true;
  }

  function playerSays(player, text, head) {
    const { DialogueChainBuilder, PlayerDialogue } = api.core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new PlayerDialogue(0, text, head)));
  }

  function spam(player, text) {
    player.getPacketSender().sendTypedMessage(api.core.ChatType.SPAM, text);
  }

  function takeFromTable(player, itemId) {
    if (freeSlots(player) === 0) {
      player.sendMessage("You need a free inventory space for that.");
      return;
    }
    player.performAnimation(new Animation(SEQ_TAKE_FROM_TABLE));
    player.getPacketSender().sendSound(SOUND_TABLE, 1, 0);
    give(player, itemId);
    tutorialHint(player);
  }

  const NO_MORE_CELLS_HEAD = 588; // rsprox.com 758e69e1 t4927

  /** Felix: "Just make sure you don't take more than one!" */
  function takeWeakCell(event) {
    const { player } = event;
    if (!inTutorial(player) || tutorialProgress(player) < TUTORIAL_FELIX) return false;
    event.handled = true;
    if (!has(player, WEAK_CELL_ITEM_ID)) takeFromTable(player, WEAK_CELL_ITEM_ID);
    else playerSays(player, "I don't think I need any more of these right now.", NO_MORE_CELLS_HEAD);
    return true;
  }

  function takeUnchargedCell(event) {
    const { player } = event;
    if (!inTutorial(player) || tutorialProgress(player) < TUTORIAL_ESSENCE) return false;
    event.handled = true;
    if (!has(player, UNCHARGED_CELL_ITEM_ID)) takeFromTable(player, UNCHARGED_CELL_ITEM_ID);
    return true;
  }

  function cellPlaced(player, itemId, sound, xp, message) {
    take(player, itemId);
    player.performAnimation(new Animation(SEQ_PICKUP_FLOOR));
    player.getPacketSender().sendSound(sound, 1, 0);
    player.getSkillManager().addExperiences(Skill.RUNECRAFTING, xp);
    if (message) player.sendMessage(message);
  }

  function placeCell(event) {
    const { player } = event;
    if (!inTutorial(player)) return false;
    const progress = tutorialProgress(player);
    if (progress === TUTORIAL_TAMARA && has(player, WEAK_CELL_ITEM_ID)) {
      cellPlaced(player, WEAK_CELL_ITEM_ID, SOUND_CELL_PLACED, 30);
      setTutorialProgress(player, TUTORIAL_CELL);
      play(player, TAMARA_TEMPLE_NPC_ID, "guardians-of-the-rift-after-placing-the-weak-cell-in-the-inactive-cell-tile");
      event.handled = true;
      return true;
    }
    if (progress === TUTORIAL_MIND_STONES && has(player, WEAK_CELL_ITEM_ID)) {
      cellPlaced(player, WEAK_CELL_ITEM_ID, SOUND_CELL_RECHARGE, 30, "The weak cell is consumed as it <col=ff0000>recharges</col> the barrier.");
      const barrier = spawns.get(player)?.get("barrier-npc");
      if (barrier) healBarrier(player, Math.min(50, (barrier.getHitpoints?.() ?? 0) + 10));
      setTutorialProgress(player, TUTORIAL_REPOWERED);
      event.handled = true;
      return true;
    }
    if (progress === TUTORIAL_WATER_STONES_TWO && has(player, MEDIUM_CELL_ITEM_ID)) {
      cellPlaced(player, MEDIUM_CELL_ITEM_ID, SOUND_CELL_STRENGTHEN, 110, "The medium cell is consumed as it <col=ff0000>strengthens</col> the barrier.");
      setTutorialProgress(player, TUTORIAL_MEDIUM_CELL);
      strengthenBarrier(player);
      play(player, TAMARA_TEMPLE_NPC_ID, "guardians-of-the-rift-placing-the-medium-cell");
      event.handled = true;
      return true;
    }
    if (pointToTamara(event)) return true;
    if (tutorialStep(player) < 25) return false;
    playerSays(player, "I don't think I need to do this right now. I should speak to Tamara.");
    event.handled = true;
    return true;
  }

  /** A guardian rising from a pile (capture 1693): scrape, carve, then the cell's power. */
  function assembleGuardian(player, objectId, cellId, cellName, xp, npcKey, npcId, done) {
    // One at a time: a second click would otherwise spend a cell taken in the meantime.
    if (assemblingGuardian.has(player) || spawns.get(player)?.has(npcKey)) return;
    assemblingGuardian.add(player);
    const progress = tutorialProgress(player);
    const pile = objectId === ESSENCE_PILE_CATALYTIC_OBJECT_ID
      ? { ...CATALYTIC_PILE_TILE, face: 3 }
      : { ...ELEMENTAL_PILE_TILE, face: 0 };
    const sender = player.getPacketSender();
    player.getMovementQueue().reset();
    spam(player, "You scrape together what usable components you can find.");
    player.performAnimation(new Animation(SEQ_PICKUP_FLOOR));
    sender.sendSound(SOUND_SCRAPE, 2, 0);
    Scenes.later(player, 2, () => {
      if (!player.isRegistered()) return;
      spam(player, "You carve out a place for the cell and carefully place it inside the guardian.");
      player.performAnimation(new Animation(SEQ_CARVE_GUARDIAN));
      sender.sendSound(SOUND_CARVE, 2, 0);
    });
    Scenes.later(player, 5, () => {
      if (!player.isRegistered() || !inTutorial(player) || tutorialProgress(player) !== progress
        || spawns.get(player)?.has(npcKey) || !has(player, cellId)) {
        assemblingGuardian.delete(player);
        return;
      }
      take(player, cellId);
      player.sendMessage(`The powers of the ${cellName} cell extend into the essence. A Guardian comes to life.`);
      sender.sendSound(SOUND_GUARDIAN_LIVES, 1, 0);
      player.getSkillManager().addExperiences(Skill.CRAFTING, PILE_CRAFTING_XP);
      player.getSkillManager().addExperiences(Skill.RUNECRAFTING, xp);
      const pileLoc = new GameObject(objectId, tutorialLocation(player, pile), 10, pile.face, player.getPrivateArea?.() ?? null);
      sender.sendObjectRemoval(pileLoc);
      Scenes.later(player, PILE_RESPAWN_TICKS, () => player.isRegistered() && sender.sendObject(pileLoc));
      const risen = spawnFighter(player, npcKey, npcId, pile.x, pile.y);
      risen?.performAnimation(new Animation(SEQ_GUARDIAN_RISES));
      // Four ticks later it stops rising (the client would otherwise hold its steps), walks out,
      // and Felix speaks.
      Scenes.later(player, GUARDIAN_RISE_TICKS, () => {
        assemblingGuardian.delete(player);
        if (!player.isRegistered() || !inTutorial(player) || spawns.get(player)?.get(npcKey) !== risen) return;
        risen?.performAnimation(new Animation(Animation.DEFAULT_RESET_ANIMATION.getId(), RISEN_RESET_DELAY));
        if (risen) walkFighter(player, risen, GUARDIAN_PATHS[npcKey]);
        done();
      });
    });
  }

  function assemblePile(event, objectId) {
    const { player } = event;
    if (!inTutorial(player)) return false;
    if (!has(player, CHISEL_ITEM_ID)) {
      player.sendMessage("You need a chisel to carve the essence into a guardian.");
      event.handled = true;
      return true;
    }
    const progress = tutorialProgress(player);
    const owned = spawns.get(player);
    const key = objectId === ESSENCE_PILE_CATALYTIC_OBJECT_ID ? "guardian-catalytic" : "guardian-elemental";
    const npcId = objectId === ESSENCE_PILE_CATALYTIC_OBJECT_ID ? WEAK_CATALYTIC_GUARDIAN_NPC_ID : WEAK_ELEMENTAL_GUARDIAN_NPC_ID;
    if ((progress === TUTORIAL_CELL || progress === TUTORIAL_PILE_ONE) && has(player, WEAK_CELL_ITEM_ID)) {
      // Felix: "Try creating another one using the other essence pile."
      if (owned?.has(key)) return false;
      const first = progress === TUTORIAL_CELL;
      event.handled = true;
      assembleGuardian(player, objectId, WEAK_CELL_ITEM_ID, "weak", 30, key, npcId, () => {
        setTutorialProgress(player, first ? TUTORIAL_PILE_ONE : TUTORIAL_PILES);
        play(player, FELIX_TEMPLE_NPC_ID, first
          ? "guardians-of-the-rift-after-assembling-the-first-essence-pile"
          : "guardians-of-the-rift-after-assembling-the-second-essence-pile");
      });
      return true;
    }
    if (progress === TUTORIAL_POWERED_TWO && has(player, MEDIUM_CELL_ITEM_ID)) {
      event.handled = true;
      assembleGuardian(player, objectId, MEDIUM_CELL_ITEM_ID, "medium", 100, "guardian-medium", MEDIUM_ELEMENTAL_GUARDIAN_NPC_ID, () => {
        setTutorialProgress(player, TUTORIAL_MEDIUM_GUARDIAN);
        play(player, FELIX_TEMPLE_NPC_ID, "guardians-of-the-rift-constructing-the-medium-elemental-guardian");
      });
      return true;
    }
    return pointToTamara(event);
  }

  /** The Mind altar's step reopens the rock for a player who has lost their essence. */
  function miningOpen(player, progress) {
    if (progress === TUTORIAL_ESSENCE) return !has(player, GUARDIAN_ESSENCE_ITEM_ID);
    return progress === TUTORIAL_PILES || progress === TUTORIAL_POWERED_ONE || progress === TUTORIAL_MEDIUM_GUARDIAN;
  }

  function benchOpen(player, progress) {
    return miningOpen(player, progress) || (progress === TUTORIAL_ESSENCE && has(player, GUARDIAN_FRAGMENTS_ITEM_ID));
  }

  /**
   * The minigame's workbench stops so on a full inventory (rsprox 566 and 1840, rev 227, Leagues V). The last fragment leaves
   * its own slot to the essence (566 t1259-1261).
   */
  function tooFullForEssence(player) {
    if (freeSlots(player) > 0 || player.getInventory().getAmount(GUARDIAN_FRAGMENTS_ITEM_ID) === 1) return false;
    const { DialogueChainBuilder, StatementDialogue } = api.core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder()
      .add(new StatementDialogue(0, "Your inventory is too full to hold any more essence.")));
    player.getPacketSender().sendSound(SOUND_INVENTORY_FULL, 1, 0);
    return true;
  }

  /** Capture 1693: a fragment a tick, with the chisel animation, sound and Crafting XP. */
  function workAtBench(event) {
    const { player } = event;
    if (!inTutorial(player) || !benchOpen(player, tutorialProgress(player))) return false;
    event.handled = true;
    if (!has(player, GUARDIAN_FRAGMENTS_ITEM_ID)) {
      player.sendMessage("You'll need at least one guardian fragment to craft guardian essence.");
      return true;
    }
    if (tooFullForEssence(player)) return true;
    startTutorialAction(player, () => {
      if (!has(player, GUARDIAN_FRAGMENTS_ITEM_ID)) {
        player.sendMessage("You have no more guardian fragments to combine.");
        if (tutorialProgress(player) === TUTORIAL_PILES) setTutorialProgress(player, TUTORIAL_ESSENCE);
        else tutorialHint(player);
        return false;
      }
      if (tooFullForEssence(player)) return false;
      take(player, GUARDIAN_FRAGMENTS_ITEM_ID);
      give(player, GUARDIAN_ESSENCE_ITEM_ID);
      player.performAnimation(new Animation(SEQ_CHISEL_ESSENCE));
      player.getPacketSender().sendSound(SOUND_CARVE, 1, 0);
      const level = player.getSkillManager().getMaxLevel(Skill.CRAFTING);
      player.getSkillManager().addExperiences(Skill.CRAFTING, Math.max(1, Math.min(5, level / 10)));
      return true;
    });
    return true;
  }

  function bestPickaxe(player) {
    const request = { player, pickaxe: null };
    api.emitCustomEvent("mining:best-pickaxe", request);
    return request.pickaxe;
  }

  function pickaxeInterval(pickaxe) {
    const request = { pickaxe, ticks: null };
    api.emitCustomEvent("mining:roll-interval", request);
    return request.ticks ?? pickaxe.attemptIntervalTicks;
  }

  /** Capture 1693: the pick swings until five fragments are held, then the player says so. */
  function mineFragments(event) {
    const { player } = event;
    if (!inTutorial(player)) return false;
    const progress = tutorialProgress(player);
    if (!miningOpen(player, progress)) return false;
    event.handled = true;
    const pickaxe = bestPickaxe(player);
    if (!pickaxe) {
      player.sendMessage("You need a pickaxe to mine this rock. You do not have a pickaxe which you have the Mining level to use.");
      return true;
    }
    if (player.getInventory().getAmount(GUARDIAN_FRAGMENTS_ITEM_ID) >= FRAGMENTS_A_ROUND) {
      enoughFragments(player, progress);
      return true;
    }
    spam(player, "You swing your pick at the rock.");
    player.performAnimation(pickaxe.animation);
    let next = pickaxeInterval(pickaxe);
    startTutorialAction(player, (ticks) => {
      if (ticks < next) return true;
      next = ticks + pickaxeInterval(pickaxe);
      if (freeSlots(player) === 0 && !has(player, GUARDIAN_FRAGMENTS_ITEM_ID)) return false;
      // Live gives one to three at a time, up to the round's five.
      give(player, GUARDIAN_FRAGMENTS_ITEM_ID,
        Math.min(roll(1, 3), FRAGMENTS_A_ROUND - player.getInventory().getAmount(GUARDIAN_FRAGMENTS_ITEM_ID)));
      player.performAnimation(pickaxe.animation);
      spam(player, "You manage to mine some guardian fragments.");
      player.getPacketSender().sendSound(SOUND_FRAGMENT, 1, 0);
      player.getSkillManager().addExperiences(Skill.MINING, MINING_XP);
      if (player.getInventory().getAmount(GUARDIAN_FRAGMENTS_ITEM_ID) < FRAGMENTS_A_ROUND) return true;
      enoughFragments(player, progress);
      return false;
    });
    return true;
  }

  const ENOUGH_FRAGMENTS_HEAD = 588; // 1693 t8523, t8674; rsprox.com bf3f07c4 t7001, t7222

  function enoughFragments(player, progress) {
    tutorialHint(player);
    if (progress === TUTORIAL_PILES) {
      play(player, FELIX_TEMPLE_NPC_ID, "guardians-of-the-rift-after-mining-5-fragments");
      return;
    }
    const { DialogueChainBuilder, PlayerDialogue } = api.core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new PlayerDialogue(0, "I think I have enough fragments for now.", ENOUGH_FRAGMENTS_HEAD)));
  }

  /** Through a rift or portal, with the captured colour fade; the move comes two ticks later. */
  function altarTrip(player, overlay, tile, message) {
    stopTutorialAction(player);
    player.getMovementQueue().reset();
    const sender = player.getPacketSender();
    sender.sendSubInterface(OVERLAY_ATMOSPHERE_UID, OVERLAY_INTERFACE, 1, {
      postScripts: [{ scriptId: OVERLAY_PORTAL_SCRIPT, args: overlay }],
    });
    sender.sendSound(SOUND_PORTAL, 1, 0);
    Scenes.later(player, 2, () => {
      if (!player.isRegistered()) return;
      if (died(player)) return sender.closeSubInterface(OVERLAY_ATMOSPHERE_UID);
      spam(player, message);
      // The altars are real map; the tutorial's copy is re-entered on the way back.
      const source = TUTORIAL_SCENE_SOURCE;
      const returning = tile.x >= source.x && tile.x < source.x + source.widthChunks * 8
        && tile.y >= source.y && tile.y < source.y + source.heightChunks * 8;
      if (returning) switchScene(player, "tutorial");
      else leaveScene(player);
      moveTo(player, tile);
      sender.sendClientScript(OVERLAY_REMOVE_SCRIPT);
      syncSpawns(player);
      tutorialHint(player);
      Scenes.later(player, 1, () => player.isRegistered() && sender.closeSubInterface(OVERLAY_ATMOSPHERE_UID));
    });
  }

  function enterMindAltar(event) {
    const { player, objectId } = event;
    if (objectId !== GUARDIAN_OF_MIND_OPEN_OBJECT_ID || !inTutorial(player) || !mindGuardianOpen(player)) return false;
    altarTrip(player, MIND_OVERLAY, MIND_ALTAR_TILE, "You step through the rift and find yourself at the Mind Altar.");
    event.handled = true;
    return true;
  }

  function enterWaterAltar(event) {
    const { player, objectId } = event;
    if (objectId !== GUARDIAN_OF_WATER_OPEN_OBJECT_ID || !inTutorial(player) || !waterGuardianOpen(player)) return false;
    altarTrip(player, WATER_OVERLAY, WATER_ALTAR_TILE, "You step through the rift and find yourself at the Water Altar.");
    event.handled = true;
    return true;
  }

  function enterTemplePortal(event) {
    const { player } = event;
    if (!player) return;
    if (stageOf(player) < STAGE_PORTAL_OPEN && !quest.isComplete(player)) return;
    leaveScene(player);
    moveTo(player, BASEMENT_LANDING_TILE);
    event.handled = true;
  }

  /** The basement portal: wherever the quest has got to, and the minigame's lobby afterwards. */
  function enterBasementPortal(event) {
    const { player } = event;
    if (!player) return;
    const stage = stageOf(player);
    event.handled = true;
    if (quest.isComplete(player)) {
      leaveScene(player);
      player.getPacketSender().sendSound?.(SOUND_BASEMENT_PORTAL, 1, 0);
      moveTo(player, MINIGAME_LOBBY_TILE);
    } else if (stage === STAGE_PORTAL_OPEN) {
      startArrival(player);
    } else if (stage === STAGE_TEMPLE || stage === STAGE_APPRENTICES) {
      switchScene(player, "temple");
      moveTo(player, TEMPLE_EXPLORE_TILE);
      syncSpawns(player);
    } else if (stage === STAGE_VISION) {
      startTutorial(player);
    } else if (stage === STAGE_GUARDIAN) {
      switchScene(player, "tutorial");
      moveTo(player, TUTORIAL_ARRIVAL_TILE);
      syncSpawns(player);
      tutorialHint(player);
    } else {
      // The quest's own closing line sends the player to Sedridor (the wording is ours).
      player.sendMessage("You should speak to Archmage Sedridor first.");
    }
  }

  /**
   * What this step still needs from an altar trip that has already been made. The trip can't be
   * redone, so stones or a medium cell that were dropped (or a cell never charged) would end the quest.
   */
  function lostAltarItems(player, progress) {
    const needed = {
      // A player who crafted the essence without taking an uncharged cell can't charge
      // the barrier; Tamara replaces the weak cell they never made.
      [TUTORIAL_MIND_STONES]: [CATALYTIC_GUARDIAN_STONE_ITEM_ID, WEAK_CELL_ITEM_ID],
      [TUTORIAL_REPOWERED]: [CATALYTIC_GUARDIAN_STONE_ITEM_ID],
      [TUTORIAL_WATER_STONES]: [ELEMENTAL_GUARDIAN_STONE_ITEM_ID],
      [TUTORIAL_POWERED_TWO]: [MEDIUM_CELL_ITEM_ID],
      [TUTORIAL_WATER_STONES_TWO]: [ELEMENTAL_GUARDIAN_STONE_ITEM_ID, MEDIUM_CELL_ITEM_ID],
      [TUTORIAL_MEDIUM_CELL]: [ELEMENTAL_GUARDIAN_STONE_ITEM_ID],
    }[progress] ?? [];
    return needed.filter((itemId) => !has(player, itemId));
  }

  /** No capture covers this, so the wording is ours. The XP is on the step, so it can't be farmed. */
  function replaceLostAltarItems(player, progress) {
    const replaced = lostAltarItems(player, progress).filter((itemId) => giveQuestItem(player, itemId));
    if (replaced.length === 0) return;
    player.sendMessage("Tamara hands you a replacement for what you've lost.");
    tutorialHint(player);
  }

  function pointToTamara(event) {
    const { player } = event;
    if (lostAltarItems(player, tutorialProgress(player)).length === 0) return false;
    player.sendMessage("You've lost something you made at the altar. Apprentice Tamara can replace it.");
    tutorialHint(player);
    event.handled = true;
    return true;
  }

  /**
   * Every guardian essence becomes runes and a guardian stone at once; one cell charges. With Rune-picking on, the runes go
   * into a pouch that holds them and has room (Wiki: Rune pouch). Ours: without room for all of it nothing is made or
   * spent. The minigame's altars refuse so too, though only for the runes and the stones.
   */
  function craftGuardianEssence(event) {
    const { player, objectId } = event;
    const kind = objectId === ALTAR_MIND_OBJECT_ID ? "mind" : objectId === ALTAR_WATER_OBJECT_ID ? "water" : null;
    if (!kind || !inTutorial(player) || !has(player, GUARDIAN_ESSENCE_ITEM_ID)) return false;
    const progress = tutorialProgress(player);
    const allowed = kind === "mind"
      ? progress === TUTORIAL_ESSENCE
      : progress === TUTORIAL_POWERED_ONE || progress === TUTORIAL_MEDIUM_GUARDIAN;
    if (!allowed) return false;
    const inventory = player.getInventory();
    const essence = inventory.getAmount(GUARDIAN_ESSENCE_ITEM_ID);
    const uncharged = inventory.getAmount(UNCHARGED_CELL_ITEM_ID);
    const rune = kind === "mind" ? MIND_RUNE_ITEM_ID : WATER_RUNE_ITEM_ID;
    const stone = kind === "mind" ? CATALYTIC_GUARDIAN_STONE_ITEM_ID : ELEMENTAL_GUARDIAN_STONE_ITEM_ID;
    const cell = kind === "mind" ? WEAK_CELL_ITEM_ID : MEDIUM_CELL_ITEM_ID;
    const findsTalisman = kind === "water" && progress === TUTORIAL_POWERED_ONE;
    const request = { player, objectId, rune: null };
    api.emitCustomEvent("runecrafting:altar-rune", request);
    const runes = essence * (request.rune?.amount ?? 1);
    // Each essence leaves a slot. A charged cell doesn't stack: it takes the last uncharged cell's slot, or one more.
    const slots = freeSlots(player) + essence - (uncharged > 1 ? 1 : 0);
    const roomFor = (stacks) => stacks.every(([itemId, amount]) => inventory.getAmount(itemId) <= MAX_STACK - amount)
      && stacks.filter(([itemId]) => !has(player, itemId)).length <= slots;
    const others = [[stone, essence], ...(findsTalisman ? [[PORTAL_TALISMAN_WATER_ITEM_ID, 1]] : [])];
    const pouch = { player, itemId: rune, amount: runes, stored: 0, runePicking: true };
    if (roomFor(others)) api.emitCustomEvent("rune-pouch:gather", pouch);
    if (!pouch.stored && !roomFor([[rune, runes], ...others])) {
      inventory.full();
      event.handled = true;
      return true;
    }
    takeAll(player, GUARDIAN_ESSENCE_ITEM_ID);
    if (uncharged > 0) take(player, UNCHARGED_CELL_ITEM_ID);
    if (!pouch.stored) give(player, rune, runes);
    give(player, stone, essence);
    if (uncharged > 0) {
      give(player, cell);
      player.sendMessage(`Your cell absorbs a ${kind === "mind" ? "small" : "moderate"} amount of excess energy.`);
    }
    if (findsTalisman) {
      give(player, PORTAL_TALISMAN_WATER_ITEM_ID);
      player.sendMessage("You discover a strange talisman during the runecrafting process!");
    }
    player.performAnimation(new Animation(SEQ_RUNECRAFT));
    player.performGraphic(new Graphic(GFX_RUNECRAFT, 0, 92));
    player.getPacketSender().sendSound(SOUND_CRAFT, 1, 0);
    player.getSkillManager().addExperiences(Skill.RUNECRAFTING, kind === "mind" ? 230 : 250);
    if (kind === "mind") setTutorialProgress(player, TUTORIAL_MIND_STONES);
    else setTutorialProgress(player, progress === TUTORIAL_POWERED_ONE ? TUTORIAL_WATER_STONES : TUTORIAL_WATER_STONES_TWO);
    event.handled = true;
    return true;
  }

  function leaveAltar(event) {
    const { player, objectId } = event;
    if (!inTutorial(player)) return false;
    if (objectId === ALTAR_EXIT_MIND_OBJECT_ID) {
      altarTrip(player, MIND_OVERLAY, MIND_RETURN_TILE, "You step through the portal and find yourself back in the temple.");
    } else if (objectId === ALTAR_EXIT_WATER_OBJECT_ID) {
      altarTrip(player, WATER_OVERLAY, WATER_RETURN_TILE, "You step through the portal and find yourself back in the temple.");
    } else {
      return false;
    }
    event.handled = true;
    return true;
  }

  /** Capture 1693: the animation at once; a tick later the stones go and the XP lands. */
  function powerUp(player, stoneId, xp, then) {
    player.getMovementQueue().reset();
    player.performAnimation(new Animation(SEQ_POWER_UP));
    player.performGraphic(new Graphic(GFX_RUNECRAFT, 0, 92));
    player.getPacketSender().sendSound(SOUND_POWER_UP, 1, 0);
    Scenes.later(player, 1, () => {
      if (!player.isRegistered() || !has(player, stoneId)) return;
      takeAll(player, stoneId);
      player.getSkillManager().addExperiences(Skill.RUNECRAFTING, xp);
      then();
    });
  }

  function powerUpGreatGuardian(event) {
    const { player, npcId } = event;
    if (npcId !== GREAT_GUARDIAN_NPC_ID || !inTutorial(player)) return false;
    const progress = tutorialProgress(player);
    if (progress === TUTORIAL_REPOWERED && has(player, CATALYTIC_GUARDIAN_STONE_ITEM_ID)) {
      event.handled = true;
      powerUp(player, CATALYTIC_GUARDIAN_STONE_ITEM_ID, 750, () => {
        setTutorialProgress(player, TUTORIAL_POWERED_ONE);
        play(player, GREAT_GUARDIAN_NPC_ID, "guardians-of-the-rift-powering-up-the-great-guardian");
      });
      return true;
    }
    if (progress === TUTORIAL_WATER_STONES && has(player, ELEMENTAL_GUARDIAN_STONE_ITEM_ID)) {
      event.handled = true;
      powerUp(player, ELEMENTAL_GUARDIAN_STONE_ITEM_ID, 750, () => {
        setTutorialProgress(player, TUTORIAL_POWERED_TWO);
        play(player, GREAT_GUARDIAN_NPC_ID, "guardians-of-the-rift-powering-the-guardian-the-second-time");
      });
      return true;
    }
    if (progress === TUTORIAL_MEDIUM_CELL && has(player, ELEMENTAL_GUARDIAN_STONE_ITEM_ID)) {
      event.handled = true;
      powerUp(player, ELEMENTAL_GUARDIAN_STONE_ITEM_ID, 1650, () => startClosingScene(player));
      return true;
    }
    return pointToTamara(event);
  }

  /** The third power-up: tote 120, a fade to the temple's rift and its end. */
  function startClosingScene(player) {
    setTutorialProgress(player, TUTORIAL_CLOSED);
    stopTutorialAction(player);
    cinematic(player, true);
    Scenes.hold(player);
    transition(player, () => {
      if (player.isRegistered() && inTutorial(player)) showClosingScene(player);
    }, () => {
      if (player.isRegistered() && stageOf(player) === STAGE_CLOSED) {
        play(player, GREAT_GUARDIAN_SCENE_NPC_ID, "guardians-of-the-rift-closing-the-rift");
      }
    });
  }

  function showClosingScene(player) {
    switchScene(player, "temple");
    moveTo(player, RIFT_SCENE_TILE);
    setStage(player, STAGE_CLOSED);
    setSceneMusic(player, MUSIC_GUARDIANS);
    riftLocs(player, RIFT_CLOSED_LOC_ID);
    const area = currentSceneArea(player);
    Scenes.later(player, 1, () => {
      if (player.isRegistered() && stageOf(player) === STAGE_CLOSED && currentSceneArea(player) === area) {
        spawns.get(player)?.get("closing-felix")?.getMovementQueue().addSteps(sceneLocation(player, CLOSING_CAST.find(actor => actor.walkTo).walkTo));
      }
    });
    tutorialHint(player);
    camera(player, [2386, 5663, 970], [2408, 5667, 170]);
  }

  function handleObjectInteraction(event) {
    const { player, objectId, clickType } = event;
    if (!player || event.handled) return;
    if (objectId === CHAOS_ALTAR_OBJECT_ID) {
      if (clickType === 1) handleChapelPray(event);
      return;
    }
    if (objectId === ABYSS_CENTRE_RIFT_OBJECT_ID || TEMPLE_RIFT_OBJECT_IDS.has(objectId)) {
      if (clickType === 1) handleAbyssalRift(event);
      return;
    }
    if (objectId === FLOOR_CHISEL_OBJECT_ID) {
      if (clickType === 1) takeFloorChisel(event);
      return;
    }
    if (objectId === WEAK_CELLS_OBJECT_ID) {
      if (clickType === 1) takeWeakCell(event);
      else if (clickType === 2) takeFloorChisel(event);
      return;
    }
    if (objectId === UNCHARGED_CELLS_OBJECT_ID || objectId === UNCHARGED_CELLS_OBJECT_ID_2) {
      if (clickType === 1 || clickType === 2) takeUnchargedCell(event);
      return;
    }
    if (objectId === INACTIVE_CELL_TILE_OBJECT_ID || objectId === INACTIVE_CELL_TILE_OBJECT_ID_2
      || objectId === WEAK_CELL_TILE_OBJECT_ID || objectId === MEDIUM_CELL_TILE_OBJECT_ID) {
      if (clickType === 1) placeCell(event);
      return;
    }
    if (objectId === ESSENCE_PILE_ELEMENTAL_OBJECT_ID || objectId === ESSENCE_PILE_CATALYTIC_OBJECT_ID) {
      if (clickType === 1) assemblePile(event, objectId);
      return;
    }
    if (objectId === WORKBENCH_OBJECT_ID) {
      if (clickType === 1) workAtBench(event);
      return;
    }
    if (GUARDIAN_PARTS_OBJECT_IDS.has(objectId)) {
      if (clickType === 1) mineFragments(event);
      return;
    }
    if (objectId === GUARDIAN_OF_MIND_OPEN_OBJECT_ID) {
      if (clickType === 1) enterMindAltar(event);
      return;
    }
    if (objectId === GUARDIAN_OF_WATER_OPEN_OBJECT_ID) {
      if (clickType === 1) enterWaterAltar(event);
      return;
    }
    if (objectId === TEMPLE_EXIT_OBJECT_ID) {
      if (clickType === 1) enterTemplePortal(event);
      return;
    }
    if (objectId === BASEMENT_PORTAL_OBJECT_ID || objectId === BASEMENT_PORTAL_PARENT_OBJECT_ID) {
      if (clickType === 1) enterBasementPortal(event);
      return;
    }
    if (objectId === ALTAR_MIND_OBJECT_ID || objectId === ALTAR_WATER_OBJECT_ID) {
      if (clickType === 1) craftGuardianEssence(event);
      return;
    }
    if (objectId === ALTAR_EXIT_MIND_OBJECT_ID || objectId === ALTAR_EXIT_WATER_OBJECT_ID) {
      if (clickType === 1) leaveAltar(event);
      return;
    }
    if (ENERGY_IDS.has(objectId)) {
      if (clickType === 1) touchEnergy(event);
    }
  }

  function assembleElementalPile(event) {
    return assemblePile(event, ESSENCE_PILE_ELEMENTAL_OBJECT_ID);
  }

  function assembleCatalyticPile(event) {
    return assemblePile(event, ESSENCE_PILE_CATALYTIC_OBJECT_ID);
  }

  /** Named "Portal" hook for the Wizards' Tower and temple exits. */
  function handleNamedPortal(event) {
    const { objectId } = event;
    if (
      objectId !== TEMPLE_EXIT_OBJECT_ID &&
      objectId !== BASEMENT_PORTAL_OBJECT_ID &&
      objectId !== BASEMENT_PORTAL_PARENT_OBJECT_ID &&
      objectId !== ALTAR_EXIT_MIND_OBJECT_ID &&
      objectId !== ALTAR_EXIT_WATER_OBJECT_ID
    ) {
      return false;
    }
    handleObjectInteraction(event);
    return event.handled === true;
  }

  /** The rift at the centre of the Abyss, and the underwater temple rift. */
  function handleAbyssalRift(event) {
    const { player, objectId } = event;
    if (!player) return false;
    if (objectId === ABYSS_CENTRE_RIFT_OBJECT_ID) {
      if (stageOf(player) !== STAGE_ENERGY) return false;
      player.sendMessage("The rift is the source of the abyssal energy.");
      event.handled = true;
      return true;
    }
    if (!TEMPLE_RIFT_OBJECT_IDS.has(objectId)) return false;
    if (stageOf(player) < STAGE_TEMPLE) return false;
    player.sendMessage(
      stageOf(player) === STAGE_GUARDIAN
        ? "The barrier holds the rift shut."
        : "A cold abyssal wind spills from the rift."
    );
    event.handled = true;
    return true;
  }

  /** Praying at the Zamorakian chapel points a quest player at Herbert. */
  function handleChapelPray(event) {
    const { player } = event;
    if (!player || !stageBetween(player, STAGE_STARTED, STAGE_TEA_DRUNK)) return false;
    player.sendMessage(
      stageBetween(player, STAGE_STARTED, STAGE_APPRAISED)
        ? "The chapel reeks of sulphur. The Mage of Zamorak is here."
        : "The chapel reeks of sulphur. The Mage of Zamorak is waiting for his tea."
    );
    event.handled = true;
    return true;
  }

  // ---------------------------------------------------------------------------
  // Named NPC and item handlers
  // ---------------------------------------------------------------------------

  const PERSTEN_NPC_IDS = new Set([
    PERSTEN_ALKHARID_NPC_ID,
    PERSTEN_TOWER_NPC_ID,
    PERSTEN_CUTSCENE_NPC_ID,
    PERSTEN_TEMPLE_NPC_ID,
  ]);

  function eventNpcId(event) {
    return event.npcId ?? event.definition?.getId?.() ?? event.npc?.getId?.();
  }

  function beginNamedTalk(event, npcId, variant, select) {
    if (!variant || !event.player) return false;
    talkingTo.set(event.player, event.npc ?? event.target ?? null);
    if (!play(event.player, npcId, variant, select)) return false;
    event.handled = true;
    return true;
  }

  function handlePerstenTalk(event) {
    const { player } = event;
    const npcId = eventNpcId(event);
    if (!player || !PERSTEN_NPC_IDS.has(npcId)) return false;
    return beginNamedTalk(event, npcId, selectPerstenVariant(player, npcId), perstenResume(player, npcId));
  }

  function handleMageTalk(event) {
    const { player } = event;
    const npcId = eventNpcId(event);
    if (!player || !MAGE_OF_ZAMORAK_NPC_IDS.has(npcId)) return false;
    // Legacy saves can have started (or finished) this quest before Enter the
    // Abyss existed. Leave the shared mage to that miniquest until it is done.
    if (!isQuestComplete(player, "enter_the_abyss")) return false;
    return beginNamedTalk(event, npcId, selectMageVariant(player));
  }

  function handleTeaSellerTalk(event) {
    const { player } = event;
    const npcId = eventNpcId(event);
    if (!player || npcId !== TEA_SELLER_NPC_ID) return false;
    return beginNamedTalk(event, npcId, selectTeaSellerVariant(player));
  }

  function handleDarkMageTalk(event) {
    const { player } = event;
    const npcId = eventNpcId(event);
    if (!player || npcId !== DARK_MAGE_NPC_ID) return false;
    return beginNamedTalk(event, npcId, selectDarkMageVariant(player));
  }

  function handleSedridorTalk(event) {
    const { player } = event;
    const npcId = eventNpcId(event);
    if (!player || !SEDRIDOR_NPC_IDS.has(npcId)) return false;
    return beginNamedTalk(event, npcId, selectSedridorVariant(player));
  }

  function handleTraibornTalk(event) {
    const { player } = event;
    const npcId = eventNpcId(event);
    if (!player || (npcId !== TRAIBORN_NPC_ID && npcId !== TRAIBORN_CUTSCENE_NPC_ID)) return false;
    return beginNamedTalk(event, npcId, selectTraibornVariant(player));
  }

  function handleApprenticeTalk(event) {
    const { player } = event;
    const npcId = eventNpcId(event);
    if (!player) return false;
    const apprentice = TOWER_APPRENTICES.get(npcId) ?? TEMPLE_APPRENTICES.get(npcId);
    if (!apprentice) return false;
    const stage = stageOf(player);
    if (stage < STAGE_SEDRIDOR || stage >= STAGE_COMPLETE) return false;
    return beginNamedTalk(event, npcId, selectVariant({ player, npcId }));
  }

  function inspectEyeAmulet(event) {
    const { player, itemId } = event;
    if (!player || itemId !== EYE_AMULET_ITEM_ID) return false;
    if (stageOf(player) < STAGE_STARTED || stageOf(player) >= STAGE_COMPLETE) return false;
    player.sendMessage("The amulet is cold to the touch. A slit of abyssal energy shifts behind the eye.");
    if (stageOf(player) >= STAGE_APPRAISED) {
      player.sendMessage("The Mage of Zamorak said its origin could be traced in the Abyss.");
    }
    event.handled = true;
    return true;
  }

  function readAbyssalIncantation(event) {
    const { player, itemId } = event;
    if (!player || itemId !== ABYSSAL_INCANTATION_ITEM_ID) return false;
    if (stageOf(player) < STAGE_INCANTATION || stageOf(player) >= STAGE_SEDRIDOR) return false;
    const text = "You don't understand the incantation. It needs the knowledge of a wizard.";
    const { DialogueChainBuilder, ItemStatementDialogue } = api.core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder()
      .add(new ItemStatementDialogue(0, ABYSSAL_INCANTATION_ITEM_ID, text)));
    player.sendMessage(text);
    event.handled = true;
    return true;
  }

  function handleQuestItemAction(event) {
    const itemId = event?.itemId;
    if (itemId === EYE_AMULET_ITEM_ID && event.option === "Inspect") return inspectEyeAmulet(event);
    if (itemId === ABYSSAL_INCANTATION_ITEM_ID && event.option === "Read") {
      return readAbyssalIncantation(event);
    }
    // Destroy is deliberately left to the default handler; the NPC handlers
    // above are the recovery route for a destroyed quest item.
    return false;
  }

  function handleNpcDeath(event) {
    const npcId = event?.npcId ?? event?.npc?.getId?.();
    if (!event?.killer || !MY_NPC_IDS.has(npcId)) return;
    // The quest's guardians are tutorial props. Their death never advances an
    // objective; the tutorial only uses the Great Guardian's Power-up option.
  }

  // ---------------------------------------------------------------------------
  // Login / logout
  // ---------------------------------------------------------------------------

  function syncTowerPuzzleVarbits(player) {
    for (const apprentice of TOWER_APPRENTICES.values()) {
      const seen = bitSet(player, TOWER_SEEN_ATTRIBUTE, apprentice.bit) ? 1 : 0;
      player.getPacketSender().sendVarbit(TOWER_PUZZLE_VARBITS[apprentice.key], seen);
    }
  }

  /** A scene can't resume after a logout, and older saves stand in the minigame's own temple. */
  function recoverScene(player) {
    destroyScenes(player);
    const location = player.getLocation();
    const stage = stageOf(player);
    const inAllocation = location.getX() >= 8192;
    const inLiveTemple = location.getX() >= LIVE_TEMPLE.minX && location.getX() <= LIVE_TEMPLE.maxX
      && location.getY() >= LIVE_TEMPLE.minY && location.getY() <= LIVE_TEMPLE.maxY;
    if (stage === STAGE_PORTAL_OPEN) {
      switchScene(player, "temple");
      setStage(player, STAGE_TEMPLE);
      moveTo(player, TEMPLE_EXPLORE_TILE);
    } else if (stage === STAGE_VISION) {
      switchScene(player, "tutorial");
      setTutorialProgress(player, TUTORIAL_START);
      setStage(player, STAGE_GUARDIAN);
      moveTo(player, TUTORIAL_ARRIVAL_TILE);
    } else if (stage <= STAGE_INCANTATION_READY && stage >= STAGE_RIDDLE_DONE && inAllocation) {
      player.moveTo(new Location(INCANTATION_PLAYER_TILE.x, INCANTATION_PLAYER_TILE.y, INCANTATION_PLAYER_TILE.z));
    } else if (stage === STAGE_CLOSED) {
      leaveScene(player);
      setStage(player, STAGE_FINAL);
      moveTo(player, BASEMENT_LANDING_TILE);
    } else if (stage >= STAGE_TEMPLE && stage <= STAGE_GUARDIAN && (inAllocation || inLiveTemple)) {
      if (stage === STAGE_GUARDIAN) {
        switchScene(player, "tutorial");
        moveTo(player, TUTORIAL_ARRIVAL_TILE);
      } else {
        switchScene(player, "temple");
        moveTo(player, TEMPLE_EXPLORE_TILE);
      }
    }
  }

  function handleLogin({ player }) {
    migrateLegacyStage(player);
    clearConsumedQuestItems(player);
    recoverScene(player);
    syncSpawns(player);
    tutorialHint(player);
    syncTowerPuzzleVarbits(player);
    syncEnergyObjects(player);
    sendTutorialVarbits(player);
    player.getPacketSender().sendVarbit(13740, (teleports(player) & ABYSS_TELEPORT_BIT) !== 0 ? 1 : 0);
    player.getPacketSender().sendVarbit(13753, (teleports(player) & TOWER_TELEPORT_BIT) !== 0 ? 1 : 0);
    player.getPacketSender().sendVarbit(13746, flag(player, INCANTATION_GIVEN_ATTRIBUTE) ? 1 : 0);
    player.getPacketSender().sendVarbit(13739, flag(player, AMULET_GIVEN_ATTRIBUTE) ? 1 : 0);
    player.getPacketSender().sendVarbit(13741, teaState(player) > 0 ? 1 : 0);
    player.getPacketSender().sendVarbit(13745, stageOf(player) > 0 ? 1 : 0);
    // Mirror the captured completion reward varbit; never re-grant the reward.
    player.getPacketSender().sendVarbit(13757, quest.isComplete(player) ? 1 : 0);
  }

  function handleLogout({ player }) {
    if (!player) return;
    finishArrival(player);
    cinematicTabs.delete(player);
    incantationPlaying.delete(player);
    // The incantation's copy has a real tile to come back to.
    if (currentSceneKind(player) === "incantation" && standsIn(sceneAreasFor(player).incantation, player)) leaveIncantation(player);
    Scenes.cancel(player);
    assemblingGuardian.delete(player);
    stopTutorialAction(player);
    tutorialFights.delete(player);
    clearTutorialLocs(player);
    clearSpawns(player);
    destroyScenes(player);
    const portal = basementPortalByPlayer.get(player);
    if (portal) ObjectManager.deregister(portal, true);
    basementPortalByPlayer.delete(player);
  }

  // ---------------------------------------------------------------------------
  // Journal and reward
  // ---------------------------------------------------------------------------

  function buildJournal(player, handle) {
    const stage = handle.getStage(player);
    const lines = [];
    if (stage === 0) {
      lines.push(
        "I can start this quest by speaking to <col=800000>Wizard Persten</col> north of <col=800000>Al Kharid</col>.",
        "",
        "I will need:",
        "- <col=800000>A Runecrafting level of 10</col>",
        "- Completion of <col=800000>Enter the Abyss</col>"
      );
      return lines;
    }
    if (stage >= STAGE_COMPLETE) {
      lines.push("<col=ff0000>QUEST COMPLETE!</col>");
      return lines;
    }
    lines.push(...objectiveLines(stage), "");
    lines.push("Wizard Persten wants me to trace the origin of an ancient eye amulet.");
    if (stage < STAGE_APPRAISED) {
      lines.push("", "I should show the <col=800000>eye amulet</col> to the <col=800000>Mage of Zamorak</col> in south-east Varrock.");
      return lines;
    }
    lines.push("<str>I showed the amulet to the Mage of Zamorak.</str>");
    if (stage < STAGE_TEA_DRUNK) {
      lines.push(
        "",
        "He wants a <col=800000>bucket of water</col> and a <col=800000>strong cup of tea</col>.",
        "The <col=800000>Tea Seller</col> at the eastern Varrock entrance sells the tea."
      );
      return lines;
    }
    lines.push("<str>The Mage of Zamorak drank the tea and offered a one-time teleport to the Abyss.</str>");
    if (stage < STAGE_IN_ABYSS) {
      lines.push("", "I should take his one-time teleport to the <col=800000>Abyss</col>.");
      return lines;
    }
    if (stage < STAGE_ENERGY) {
      lines.push("", "The <col=800000>Dark Mage</col> can trace the amulet's abyssal energy.");
      return lines;
    }
    if (stage < STAGE_ENERGY_DONE) {
      lines.push("", "I need to work out the order of the <col=800000>abyssal energy</col>.");
      return lines;
    }
    if (stage < STAGE_INCANTATION) {
      lines.push("", "I should ask the <col=800000>Dark Mage</col> for the incantation now the energy is in order.");
      return lines;
    }
    lines.push("<str>The Dark Mage gave me an abyssal incantation.</str>");
    if (stage < STAGE_TOWER) {
      lines.push("", "I should take the <col=800000>abyssal incantation</col> back to <col=800000>Persten</col> in Al Kharid.");
      return lines;
    }
    lines.push("<str>Persten copied the incantation, kept the amulet and sent me to Sedridor.</str>");
    if (stage < STAGE_SEDRIDOR) {
      lines.push("", "I should give the incantation to <col=800000>Archmage Sedridor</col> in the Wizards' Tower basement.");
      return lines;
    }
    lines.push("<str>I gave the incantation to Sedridor.</str>");
    if (stage < STAGE_RIDDLE) {
      lines.push("", "I should speak to <col=800000>Wizard Traiborn</col> about his apprentices helping with it.");
      return lines;
    }
    lines.push("<str>Traiborn agreed to help if his apprentices solve his thingummywut puzzle.</str>");
    if (stage < STAGE_RIDDLE_DONE) {
      lines.push(
        "",
        "I should ask the three <col=800000>apprentices</col> about the puzzle,",
        "then tell <col=800000>Traiborn</col> the answer is 11."
      );
      return lines;
    }
    lines.push("<str>We solved the riddle of the thingummywut.</str>");
    if (stage < STAGE_PORTAL_OPEN) {
      lines.push("", "I should speak to <col=800000>Sedridor</col> so the incantation can be performed.");
      return lines;
    }
    lines.push("<str>The incantation opened a portal in the tower basement.</str>");
    if (stage < STAGE_TEMPLE) {
      lines.push("", "I should enter the <col=800000>portal</col> in the Wizards' Tower basement.");
      return lines;
    }
    lines.push("<str>We reached the Temple of the Eye beneath the sea.</str>");
    if (stage < STAGE_APPRENTICES) {
      lines.push("", "I should talk to the <col=800000>apprentices</col> and then to <col=800000>Persten</col>.");
      return lines;
    }
    if (stage < STAGE_GUARDIAN) {
      lines.push("", "I should look at the markings with <col=800000>Persten</col>.");
      return lines;
    }
    lines.push("<str>Persten was dragged into an abyssal rift; the Great Guardian appeared.</str>");
    const progress = tutorialProgress(player);
    if (progress <= TUTORIAL_TAMARA) {
      lines.push("", "I should speak to <col=800000>Felix</col> and <col=800000>Tamara</col> about the cells.");
      return lines;
    }
    if (progress <= TUTORIAL_CELL) {
      lines.push("", "I should place the <col=800000>weak cell</col> in the inactive cell tile.");
      return lines;
    }
    if (progress <= TUTORIAL_PILES) {
      lines.push("", "I should assemble <col=800000>rune guardians</col> from the essence piles.");
      return lines;
    }
    if (progress === TUTORIAL_ESSENCE) {
      lines.push("", "I should make <col=800000>guardian essence</col> at the workbench.");
      return lines;
    }
    if (progress <= TUTORIAL_MIND_STONES) {
      lines.push("", "I should take the essence and an <col=800000>uncharged cell</col> to the <col=800000>Mind Altar</col>.");
      return lines;
    }
    if (progress === TUTORIAL_REPOWERED) {
      lines.push("", "I should replace the barrier's cell and power up the <col=800000>Great Guardian</col>.");
      return lines;
    }
    if (progress <= TUTORIAL_WATER_STONES) {
      lines.push("", "I need more guardian essence for the <col=800000>Water Altar</col>, then power the guardian again.");
      return lines;
    }
    if (progress === TUTORIAL_POWERED_TWO) {
      lines.push("", "I should make another rune guardian with the <col=800000>medium cell</col>.");
      return lines;
    }
    if (progress === TUTORIAL_MEDIUM_GUARDIAN) {
      lines.push("", "The portal to the Water Altar has closed; Tamara's <col=800000>talisman</col> can return me there.");
      return lines;
    }
    if (progress === TUTORIAL_WATER_STONES_TWO) {
      lines.push("", "I should place the <col=800000>medium cell</col> in the inactive cell tile.");
      return lines;
    }
    lines.push("<str>The medium cell strengthened the barrier.</str>");
    lines.push("", "I should charge the <col=800000>Great Guardian</col> and close the rift!");
    return lines;
  }

  function grantReward(player) {
    clearConsumedQuestItems(player);
    // Live takes the tutorial's items with the instance (the capture leaves with none).
    for (const itemId of TUTORIAL_ITEM_IDS) removeItem(player, itemId);
    player.getPacketSender().sendVarbit(13757, 1);
    player.getSkillManager().addExperiences(Skill.RUNECRAFTING, 5000);
    if (!has(player, MEDIUM_POUCH_ITEM_ID) && !has(player, MEDIUM_POUCH_ITEM_ID_2)) {
      const inventory = player.getInventory();
      if (inventory.isFull()) inventory.forceAdd(player, new Item(MEDIUM_POUCH_ITEM_ID, 1));
      else give(player, MEDIUM_POUCH_ITEM_ID);
    }
  }

  // ---------------------------------------------------------------------------
  // Registration (attach-only)
  // ---------------------------------------------------------------------------

  api.persistAttribute(ASKED_WHO_ATTRIBUTE);
  api.persistAttribute(DECLINED_ATTRIBUTE, false);
  api.persistAttribute(TUTORIAL_ATTRIBUTE, 0);
  api.persistAttribute(STAGE_SCHEMA_ATTRIBUTE, 0);
  api.persistAttribute(AMULET_GIVEN_ATTRIBUTE);
  api.persistAttribute(INCANTATION_GIVEN_ATTRIBUTE);
  api.persistAttribute(BASEMENT_PORTAL_OPEN_ATTRIBUTE, false);
  api.persistAttribute(TEA_ATTRIBUTE);
  api.persistAttribute(TELEPORT_ATTRIBUTE);
  api.persistAttribute(DARK_MAGE_ATTRIBUTE);
  api.persistAttribute(ENERGY_ORDER_ATTRIBUTE);
  api.persistAttribute(ENERGY_PROGRESS_ATTRIBUTE);
  api.persistAttribute(TOWER_SEEN_ATTRIBUTE);
  api.persistAttribute(TEMPLE_SEEN_ATTRIBUTE);
  api.persistAttribute(MIND_BRIEFED_ATTRIBUTE);
  api.persistAttribute(MAGE_POSTQUEST_ATTRIBUTE);
  api.persistAttribute(FELIX_CELLS_ATTRIBUTE, false);
  api.persistAttribute(FELIX_BENCH_ATTRIBUTE, false);
  api.persistAttribute(TUTORIAL_STEP_ATTRIBUTE, 0);
  api.persistAttribute(WATER_CLOSED_ATTRIBUTE, false);

  quest = registerQuest(api, {
    key: "temple_of_the_eye",
    name: "Temple of the Eye",
    varpId: VARP_TOTE,
    varbitId: VARBIT_TOTE,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    completionJingleLengthMs: 9955,
    scrollItemZoom: 400,
    questPoints: 1,
    xpRewards: [{ skillId: Skill.RUNECRAFTING.getIndex(), amount: 5000, label: "Runecraft" }],
    // The scroll, its model and jingle as captured.
    rewardText: ["1 Quest Point", "Temple of the Eye Access", "5,000 Runecraft XP", "A Medium Pouch"],
    scrollItemId: EYE_AMULET_ITEM_ID,
    scrollItemPosition: [78, 126],
    completionJingleId: 153,
    buildJournal,
    onReward: grantReward,
  });

  api.onNpcInteraction("Wizard Persten", { "Talk-to": handlePerstenTalk });
  api.onNpcInteraction("Mage of Zamorak", { "Talk-to": handleMageTalk });
  api.onNpcInteraction("Tea Seller", { "Talk-to": handleTeaSellerTalk });
  api.onNpcInteraction("Dark Mage", { "Talk-to": handleDarkMageTalk });
  api.onNpcInteraction("Archmage Sedridor", { "Talk-to": handleSedridorTalk });
  api.onNpcInteraction("Wizard Traiborn", { "Talk-to": handleTraibornTalk });
  api.onNpcInteraction("Apprentice Cordelia", { "Talk-to": handleApprenticeTalk });
  api.onNpcInteraction("Apprentice Felix", { "Talk-to": handleApprenticeTalk });
  api.onNpcInteraction("Apprentice Tamara", { "Talk-to": handleApprenticeTalk });
  api.onNpcInteraction("The Great Guardian", { "Power-up": powerUpGreatGuardian });
  api.onNpcDeath(handleNpcDeath);

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:choice", handleChoice);
  api.onCustomEvent("npc-dialogue:menu", titleStartMenu);
  holdSceneClicks(api, inSceneTalk);
  api.onCustomEvent("player:died", diedInScene);
  api.onCustomEvent("npc-dialogue:condition", handleCondition);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onCustomEvent("npc-dialogue:line", handleChatHead);
  api.onItemAction("Eye amulet", { Inspect: inspectEyeAmulet });
  api.onItemAction("Abyssal incantation", { Read: readAbyssalIncantation });
  api.onItemAction(handleQuestItemAction);
  api.onItemOnNpc(handleItemOnNpc, { noted: false });
  api.onItemOnObject("Portal talisman (water)", "Guardian of Water", useTalismanOnGuardian, { noted: false });
  api.onItemOnObject("Eye amulet", "Chaos altar", useAmuletOnChapel, { noted: false });
  api.onItemOnObject(handleItemOnObject, { noted: false });
  api.onObjectInteraction("Chaos altar", { "Pray-at": handleChapelPray });
  api.onObjectInteraction("Abyssal Rift", { Enter: handleAbyssalRift, "Pass-through": handleAbyssalRift });
  api.onObjectInteraction("Portal", {
    Enter: handleNamedPortal,
    "Pass-through": handleNamedPortal,
    Use: handleNamedPortal,
  });
  api.onObjectInteraction("Weak cells", { Take: takeWeakCell, "Take-chisel": takeFloorChisel });
  api.onObjectInteraction("Uncharged cells", { Take: takeUnchargedCell });
  api.onObjectInteraction("Inactive cell tile", { "Place-cell": placeCell });
  api.onObjectInteraction("Weak cell tile", { "Place-cell": placeCell });
  api.onObjectInteraction("Medium cell tile", { "Place-cell": placeCell });
  api.onObjectInteraction("Essence pile (elemental)", { Assemble: assembleElementalPile });
  api.onObjectInteraction("Essence pile (catalytic)", { Assemble: assembleCatalyticPile });
  api.onObjectInteraction("Workbench", { "Work-at": workAtBench });
  api.onObjectInteraction("Guardian parts", { Mine: mineFragments });
  api.onObjectInteraction("Guardian remains", { Mine: mineFragments });
  api.onObjectInteraction("Large guardian remains", { Mine: mineFragments });
  api.onObjectInteraction("Huge guardian remains", { Mine: mineFragments });
  api.onObjectInteraction("Fallen guardian", { Mine: mineFragments });
  api.onObjectInteraction("Guardian of Mind", { Enter: enterMindAltar });
  api.onObjectInteraction("Guardian of Water", { Enter: enterWaterAltar });
  api.onObjectInteraction("Altar", { "Craft-rune": craftGuardianEssence });
  api.onObjectInteraction("Chisel", { Take: takeFloorChisel });
  api.onObjectInteraction("<col=ff9040>Chisel</col>", { Take: takeFloorChisel });
  api.onObjectInteraction(handleObjectInteraction);
  api.onInterfaceActionButton(PUZZLE_CLOSE_UID, closePuzzle);
  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(handleLogout);
};
