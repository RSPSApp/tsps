/**
 * Enakhra's Lament (members).
 *
 * The words come from the "Enakhra's Lament" transcript page; this plugin supplies
 * Lazim's variant selector, the wiki prose-condition answers, the sandstone
 * hand-ins, the statue/sigil/limb world wiring, the four element puzzles, the
 * boneguards and the wall.
 *
 * Stages (varbit 1560 "enakh_quest", varp 641 bits 0-6; evidence:
 * `lookup-gameval.ts varbit enakh_quest` -> "1560 enakh_quest varp=641 bits=0-6",
 * siblings enakh_camulet_charge 1574 / enakh_pedestal_multivar 1575):
 *   0 not started, 1 accepted, 2 base block received, 3 base made, 4 base placed,
 *   5 body block received, 6 body made, 7 body placed, 8 statue chiselled (head
 *   choice), 9 head made, 10 in the temple (fell through), 11 Lazim briefed
 *   (limbs/head available), 12 all four limbs taken, 13 four outer doors opened,
 *   14 inner sigil door opened (middle floor), 15 camel head in the pedestal,
 *   16 four globes lit (barrier passable), 17 first boneguard freed,
 *   18 second boneguard agreed to the wall, 19 wall finished, 20 complete.
 * Per-branch progress lives in persisted quest.* attributes (sandstone kg, head
 * choice/made, limb/door/globe/brazier bits, wall stones, camulet unlimited).
 *
 * World wiring:
 *   - The surface statue (10952), fallen statue (10970), wall (11026/11027),
 *     secret entrances (11045-11048), pedestal (10987), braziers (11011-11016),
 *     fountain (11006) and rubble (11040) are cache multilocs driven by
 *     per-player varbits; nothing of the temple's scenery is registered here.
 *   - Middle floor (plane 1): the pedestal (3104,9312), the six braziers
 *     (3114-3118 x 9306/9309), the Furnace grate NPC 3574, Crust of ice NPC 3573
 *     over the fountain, the rubble (3108,9295), the wall multilocs
 *     (3100/3105,9291) and the four secret-entrance sand piles (10950).
 *   - NPCs: the world's own multi NPCs (Lazim 6150-6153 by varbit 1604, the
 *     boneguards 6144 and 12396, Enakhra 6147, Akthanakos 6148, the ice 6145 and
 *     the furnace grate 6146), each showing the form its player's varbits pick;
 *     Pentyn 3568. The quest spawns none of its own.
 *
 * Source: https://oldschool.runescape.wiki/w/Enakhra%27s_Lament and
 * https://oldschool.runescape.wiki/w/Transcript:Enakhra%27s_Lament
 * Rewards per the OSRS Wiki: 2 Quest points, 7,000 Crafting/Mining/Firemaking/
 * Magic XP and the Camulet.
 *
 * Gaps / approximations:
 *   - Ours: the locked limb-door, locked sigil-door and unsolved-barrier
 *     refusals are short invented system messages. No recorded wording exists:
 *     the transcript dump has no refusal lines, and rsprox.com's five Enakhra's
 *     Lament playthroughs (545344de, 7471478c, 835c79e4, 83712eb7, 83b96692),
 *     rsprox.net's temple captures (3021, 1788) and the Wiki transcript and
 *     walkthrough were searched; every playthrough arrives with the limb, sigil
 *     or globes already done, so no refusal is ever shown. The sigil pedestal's
 *     refusal is recorded (rsprox.net 3021, tick 926).
 *   - The transcript dump still marks the Zamorak/Icthlarin granite-chisel
 *     results and the "after choosing a head" variant as missing. Lazim's
 *     carving message comes from capture 105537 and the camel's from the
 *     transcript; no recording anywhere carves the Zamorak or Icthlarin head
 *     (rsprox.com's archive-wide "likeness" and "granite block" event searches
 *     return only the five Lazim carvings), so those two carvings still send
 *     no message. The head menu repeats.
 *   - The cache door names pin each limb to its door (11066 right arm, 11068
 *     left leg, 11064 left arm, 11070 right leg); the transcript names the four
 *     cutscenes by compass direction. Lazim's lost-limb conditions only re-grant
 *     a limb when it is missing from the inventory.
 *   - The four secret entrances are unnamed cache multilocs (11045-11048) with
 *     boulder varbits (N/E/S/W, 1598-1601). The cache does not link tunnel ends;
 *     each pairing follows the room and surface coordinates and the ladder tile.
 *     Tunnel climb-down landings are the recorded loc-teleports tiles; climbing a
 *     sand pile surfaces one tile south of its hole.
 *   - The magic barrier is solid in the map, so its Pass-through walks the player
 *     over it.
 *   - Recording 7471478c (rev 243) lights the candle brazier with an unlit candle;
 *     the Wiki lists a lit one. Both work here.
 */
module.exports = function registerEnakhrasLamentQuest(api) {
  const {
    GameObject,
    ItemIdentifiers,
    Location,
    CombatSpells,
    NpcIdentifiers,
    ObjectIdentifiers,
    ObjectManager,
    PrayerHandler,
    Animation,
    Graphic,
    GraphicHeight,
    Item,
    Skill,
    CountdownTask,
    Direction,
    TaskManager,
  } = api.core;
  const { registerQuest, refreshQuestList, startTranscript, startDialogue, loadTranscripts } = require("../QuestRuntime");
  const { createDoorScenes } = require("../enakhraslament/DoorScenes.EnakhrasLament");
  const CHATHEADS = require("../data/enakhras-lament-chatheads.json");
  const { createDarkRoom } = require("../enakhraslament/DarkRoom.EnakhrasLament");
  const { createBoneguards } = require("../enakhraslament/Boneguards.EnakhrasLament");
  const { createFallScene } = require("../enakhraslament/FallScene.EnakhrasLament");
  const { died, taken, aboard, onTheWay } = require("../../world/Landing.js");
  const { ownsAnywhere } = require("../OwnedItems.Quests");
  const { createTalkGuard, stays } = require("../enakhraslament/Talk.EnakhrasLament");
  const { chatUp } = require("../enakhraslament/SceneChat.EnakhrasLament");

  const PAGE = "Enakhra's Lament";
  const START_YES = "Yes.";
  const START_NO = "No.";
  const Talk = createTalkGuard(new Set([PAGE, "Pentyn"]));
  /** The limb doors' cutscenes, the pedestal's and the last one, as recorded. */
  const doorScenes = createDoorScenes(api, { released: sceneReleased });
  const boneguards = createBoneguards(api, { onSpiritFreed: freeSpirit, onWon: winBoneguard, onAkthanakosFreed: freeAkthanakos });

  const DOOR_OPEN_OFFSETS = Object.freeze([
    [-1, 0],
    [0, 1],
    [1, 0],
    [0, -1],
  ]);
  const DOOR_OPEN_TICKS = 2; // 545344de 3627-3629, 7471478c 4501-4503

  const LIMB_DOOR_CUTSCENE_ACTIONS = new Map([
    ["N9JRk_", "north"],
    ["jo9EhW", "north-west"],
    ["f7ZwRX", "south-west"],
    ["3ytddX", "south-east"],
  ]);
  const PEDESTAL_CUTSCENE_ACTION = "jgyd4R";
  /** "If the player never got the statue's head", in his talk about the pedestal. */
  const PEDESTAL_ANSWER = "iNbY4_";
  /** "If the player lost the statue's head", in the same talk. */
  const PEDESTAL_ANSWER_LOST = "yiasHG";
  /** The second boneguard's answers the transcript joins to another's: where each carries on. */
  const JOINED_ANSWERS = new Map([["Ny920A", "Who's trapped you in this form?"], ["J-O8po", "Of course, I'll help you out."]]);
  const ENDING_CUTSCENE_ACTIONS = new Set(["qyIeWP", "Nbd15u"]);
  /** 545344de: the last scene ends at 4364, the quest completes at 4366. */
  const COMPLETION_DELAY_TICKS = 2;
  const COMPLETION_JINGLE = 152; // quest_complete_1

  const LAZIM_NPC_ID = NpcIdentifiers.LAZIM; // 3580
  const ARISTARCHUS_NPC_ID = 3569; // the desert librarian by the temple entrance; not one of the quest's own NPCs
  const PENTYN_NPC_ID = NpcIdentifiers.PENTYN; // 3568
  const BONEGUARD_NPC_ID = NpcIdentifiers.BONEGUARD; // 3570 (top floor)
  const BONEGUARD2_NPC_ID = NpcIdentifiers.BONEGUARD_2; // 3577 (wall room)
  const ENAKHRA_NPC_ID = NpcIdentifiers.ENAKHRA; // 3575
  const AKTHANAKOS_NPC_ID = NpcIdentifiers.AKTHANAKOS; // 3578
  const CRUST_OF_ICE_NPC_ID = NpcIdentifiers.CRUST_OF_ICE; // 3573
  const FURNACE_GRATE_NPC_ID = NpcIdentifiers.FURNACE_GRATE; // 3574
  const CRUMBLE_UNDEAD_SPELL_ID = CombatSpells.CRUMBLE_UNDEAD.spellId();
  const WIND_BOLT_OR_HIGHER_SPELL_IDS = new Set([
    CombatSpells.WIND_BOLT.spellId(), CombatSpells.WIND_BLAST.spellId(),
    CombatSpells.WIND_WAVE.spellId(), CombatSpells.WIND_SURGE.spellId(),
  ]);
  const FIRE_BOLT_OR_HIGHER_SPELL_IDS = new Set([
    CombatSpells.FIRE_BOLT.spellId(), CombatSpells.FIRE_BLAST.spellId(),
    CombatSpells.FIRE_WAVE.spellId(), CombatSpells.FIRE_SURGE.spellId(),
  ]);
  const OWNED_NPC_IDS = new Set([
    LAZIM_NPC_ID,
    PENTYN_NPC_ID,
    BONEGUARD_NPC_ID,
    BONEGUARD2_NPC_ID,
    ENAKHRA_NPC_ID,
    AKTHANAKOS_NPC_ID,
    CRUST_OF_ICE_NPC_ID,
    FURNACE_GRATE_NPC_ID,
  ]);

  const VARP_ENAKH = 641;
  const VARBIT_ENAKH_QUEST = 1560; // "enakh_quest", varp 641 bits 0-6
  // Cache quest DB row 40 column 19: native QUEST_STATUS_GET (script 4029)
  // reports finished when varbit 1560 >= 70. Internal stages stay 0-20; the
  // wire values are the native milestones Quest Helper keys its loadSteps on
  // (0/10/20/30/40/50/60/70), not the raw internal stage numbers.
  const COMPLETE_VARBIT_VALUE = 70;
  const VARBIT_VALUE_STATUE = 10;
  const VARBIT_VALUE_GROUND_FLOOR = 20;
  const VARBIT_VALUE_PUZZLES = 30;
  const VARBIT_VALUE_TOP_FLOOR = 40;
  const VARBIT_VALUE_BONEGUARD2 = 50;
  const VARBIT_VALUE_WALL = 60;
  const VARBIT_VALUE_LAST_SCENE = 65;

  // Auxiliary native varbits the Quest Helper overlay reads.
  const VARBIT_STATUE_MULTIVAR = 1593;
  const STATUE_WITH_HEAD = 4;
  const VARBIT_STATUE_BASE_BLURB = 1561;
  const VARBIT_LAZIM_CARRYING = 1617; // kg, 0 once he hands the block over
  const VARBIT_STATUE_BODY_BLURB = 1562;
  const VARBIT_STATUE_HEAD_BLURB = 1563;
  const VARBIT_LAZIM_REALLYAMAGE = 1566;
  const VARBIT_SEEN_LARGER_BONEGUARD = 1571;
  const VARBIT_HELPS_AKTHANAKOS = 1572;
  const VARBIT_BLOOD_ROOM = 1576;
  const VARBIT_ICE_ROOM = 1577;
  const VARBIT_SMOKE_ROOM = 1578;
  const VARBIT_SHADOW_ROOM = 1579;
  const VARBIT_BRAZIER_IDS = [1581, 1582, 1583, 1584, 1585, 1586]; // logs, oak, willow, maple, candle, coal
  const VARBIT_FALLEN_STATUE_MULTIVAR = 1587;
  const VARBIT_LEFT_ARM_TAKEN = 1589;
  const VARBIT_RIGHT_ARM_TAKEN = 1590;
  const VARBIT_LEFT_LEG_TAKEN = 1591;
  const VARBIT_RIGHT_LEG_TAKEN = 1592;
  const VARBIT_LARGEWALL_MULTIVAR = 1602;
  const VARBIT_LEFT_ARMLOCK = 1607;
  const VARBIT_RIGHT_ARMLOCK = 1608;
  const VARBIT_LEFT_LEGLOCK = 1609;
  const VARBIT_RIGHT_LEGLOCK = 1610;
  const VARBIT_Z_DOOR = 1611;
  const VARBIT_M_DOOR = 1612;
  const VARBIT_R_DOOR = 1613;
  const VARBIT_K_DOOR = 1614;
  const VARBIT_PEDESTAL_HEAD = 1580;
  const VARBIT_SEEN_PEDESTAL = 1618;
  const VARBIT_LARGEWALL_NEEDS_TRIMMING = 1620;
  const VARBIT_WHERE_IS_LAZIM = 1604;
  const VARBIT_RUBBLE_TAKEN = 8067;
  /** The stones the rubble holds: the cache's sixth form of it has no option left. */
  const RUBBLE_STONES = 5;
  const VARBIT_HEAD_HANDED = 1567;
  const VARBIT_FIRST_TALK_AFTER = 1573;
  const UNLIMITED_PRICE = 1000000;
  const UNLIMITED_SOUND = 327, UNLIMITED_CHIME = 3271;
  const VARBIT_BUSY = 12393;
  const VARBIT_ENAKHRA_FORM = 1605;
  const VARBIT_AKTHANAKOS_FORM = 1606;
  /** The wall's varbit: the stones laid, then what the last scene leaves of it. */
  const WALL_FALLEN = 5;
  // The four secret entrances (the cache's boulder varbits).
  const VARBIT_BOULDER_IDS = { n: 1598, e: 1599, s: 1600, w: 1601 };

  const STAGE_NOT_STARTED = 0;
  const STAGE_STARTED = 1;
  const STAGE_BASE_BLOCK = 2;
  const STAGE_BASE_MADE = 3;
  const STAGE_BASE_PLACED = 4;
  const STAGE_BODY_BLOCK = 5;
  const STAGE_BODY_MADE = 6;
  const STAGE_BODY_PLACED = 7;
  const STAGE_STATUE_CHISELLED = 8;
  const STAGE_HEAD_MADE = 9;
  const STAGE_IN_TEMPLE = 10;
  const STAGE_TEMPLE_BRIEFED = 11;
  const STAGE_LIMBS_TAKEN = 12;
  const STAGE_DOORS_OPEN = 13;
  const STAGE_INNER_OPEN = 14;
  const STAGE_PEDESTAL_DONE = 15;
  const STAGE_ELEMENTS_DONE = 16;
  const STAGE_BONEGUARD1 = 17;
  const STAGE_WALL_AGREED = 18;
  const STAGE_WALL_BUILT = 19;
  const STAGE_COMPLETE = 20;

  // Persisted per-player state.
  const ATTR_BITS = "quest.enakhras_lament.bits";
  const ATTR_BASE_KG = "quest.enakhras_lament.base-kg";
  const ATTR_BODY_KG = "quest.enakhras_lament.body-kg";
  const ATTR_HEAD_CHOICE = "quest.enakhras_lament.head-choice";
  const ATTR_HEAD_MADE = "quest.enakhras_lament.head-made";
  const ATTR_WALL_TAKEN = "quest.enakhras_lament.wall-taken";
  const ATTR_RUBBLE_TAKEN = "quest.enakhras_lament.rubble-taken";
  const ATTR_HEAD_HANDED = "quest.enakhras_lament.head-handed";
  const ATTR_BODY_TOLD = "quest.enakhras_lament.body-told";
  /** The boneguard has told what Enakhra does to it: varbit 1572 (rsprox.com 83b96692, 11957). */
  const ATTR_BONEGUARD_HEARD = "quest.enakhras_lament.boneguard-heard";
  const ATTR_POST_QUEST = "quest.enakhras_lament.post-quest";
  const ATTR_CAMULET_UNLIMITED = "quest.enakhras_lament.camulet-unlimited";
  const UNLIMITED_OPTION = "Okay, here's one million coins.";
  /** Boxes live shows in the talk about the Camulet; the transcript lacks both (rsprox.net 3021, 4807 and 5709). */
  const STEP_EXAMINES = "lazim-examines-camulet", STEP_AUGMENTS = "lazim-augments-camulet";
  const AUGMENTS_TEXT = "Lazim takes your money and augments the enchantment on the Camulet.";
  const ATTR_ENTRANCES = "quest.enakhras_lament.entrances";

  const BIT_LEFT_ARM = 1 << 0;
  const BIT_RIGHT_ARM = 1 << 1;
  const BIT_LEFT_LEG = 1 << 2;
  const BIT_RIGHT_LEG = 1 << 3;
  const BIT_HEAD_TOLD = 1 << 4;
  const BIT_DECLINED = 1 << 5;
  const BIT_TRIED_HEAD = 1 << 6;
  const BIT_MOULD = 1 << 7;
  // One bit per door object, so a save made before the direction fix keeps the
  // doors it had already opened (the object ids, not the compass names, are keyed).
  const BIT_DOOR_RIGHT_LEG = 1 << 8; // 11070 south-east
  const BIT_DOOR_LEFT_ARM = 1 << 9; // 11064 south-west
  const BIT_DOOR_LEFT_LEG = 1 << 10; // 11068 north-west
  const BIT_DOOR_RIGHT_ARM = 1 << 11; // 11066 north
  const BIT_HEAD_PLACED = 1 << 12;
  const BIT_SMOKE = 1 << 13;
  const BIT_SHADOW = 1 << 14;
  const BIT_BLOOD = 1 << 15;
  const BIT_ICE = 1 << 16;
  const BIT_WALL_PLACED = 1 << 17;
  const BIT_BONEGUARD_MET = 1 << 18;
  const BIT_BRAZIER_MAPLE = 1 << 19;
  const BIT_BRAZIER_CANDLE = 1 << 20;
  const BIT_BRAZIER_COAL = 1 << 21;
  const BIT_BRAZIER_LOGS = 1 << 22;
  const BIT_BRAZIER_OAK = 1 << 23;
  const BIT_BRAZIER_WILLOW = 1 << 24;
  const BRAZIER_BITS = [BIT_BRAZIER_LOGS, BIT_BRAZIER_OAK, BIT_BRAZIER_WILLOW, BIT_BRAZIER_MAPLE, BIT_BRAZIER_CANDLE, BIT_BRAZIER_COAL];
  const BIT_Z_DOOR = 1 << 25;
  const BIT_M_DOOR = 1 << 26;
  const BIT_R_DOOR = 1 << 27;
  const BIT_K_DOOR = 1 << 28;
  const BIT_AKTHANAKOS_FREED = 1 << 29;
  const BIT_BASE_TOLD = 1 << 30;
  const BIT_LIMB_DOOR_BITS = BIT_DOOR_RIGHT_ARM | BIT_DOOR_LEFT_ARM | BIT_DOOR_LEFT_LEG | BIT_DOOR_RIGHT_LEG;
  const BIT_BRAZIERS = BIT_BRAZIER_MAPLE | BIT_BRAZIER_CANDLE | BIT_BRAZIER_COAL
    | BIT_BRAZIER_LOGS | BIT_BRAZIER_OAK | BIT_BRAZIER_WILLOW;
  const BIT_GLOBES = BIT_SMOKE | BIT_SHADOW | BIT_BLOOD | BIT_ICE;
  const ALL_LIMB_BITS = BIT_LEFT_ARM | BIT_RIGHT_ARM | BIT_LEFT_LEG | BIT_RIGHT_LEG;

  // Items.
  const CHISEL = ItemIdentifiers.CHISEL; // 1755
  const PICKAXE_NAMES = /pickaxe/i;
  const SANDSTONE_1KG = ItemIdentifiers.SANDSTONE_1KG_; // 6971
  const SANDSTONE_2KG = ItemIdentifiers.SANDSTONE_2KG_; // 6973
  const SANDSTONE_5KG = ItemIdentifiers.SANDSTONE_5KG_; // 6975
  const SANDSTONE_10KG = ItemIdentifiers.SANDSTONE_10KG_; // 6977
  const SANDSTONE_20KG = ItemIdentifiers.SANDSTONE_20KG_; // 6985
  const SANDSTONE_32KG = ItemIdentifiers.SANDSTONE_32KG_; // 6986
  const SANDSTONE_BODY = ItemIdentifiers.SANDSTONE_BODY; // 6987
  const SANDSTONE_BASE = ItemIdentifiers.SANDSTONE_BASE; // 6988
  const HEAD_LAZIM = ItemIdentifiers.STONE_HEAD; // 6989
  const HEAD_ZAMORAK = ItemIdentifiers.STONE_HEAD_2; // 6990
  const HEAD_ICTHLARIN = ItemIdentifiers.STONE_HEAD_3; // 6991
  const HEAD_CAMEL = ItemIdentifiers.STONE_HEAD_4; // 6992
  const HEAD_CAVITY = ItemIdentifiers.STONE_HEAD_5; // 7002
  const Z_SIGIL = ItemIdentifiers.Z_SIGIL; // 6993
  const M_SIGIL = ItemIdentifiers.M_SIGIL; // 6994
  const R_SIGIL = ItemIdentifiers.R_SIGIL; // 6995
  const K_SIGIL = ItemIdentifiers.K_SIGIL; // 6996
  const LEFT_ARM = ItemIdentifiers.STONE_LEFT_ARM; // 6997
  const RIGHT_ARM = ItemIdentifiers.STONE_RIGHT_ARM; // 6998
  const LEFT_LEG = ItemIdentifiers.STONE_LEFT_LEG; // 6999
  const RIGHT_LEG = ItemIdentifiers.STONE_RIGHT_LEG; // 7000
  const CAMEL_MOULD = ItemIdentifiers.CAMEL_MOULD_P_; // 7001
  const CAMEL_MASK = ItemIdentifiers.CAMEL_MASK; // 7003
  const GRANITE_5KG = ItemIdentifiers.GRANITE_5KG_; // 6983
  const SOFT_CLAY = ItemIdentifiers.SOFT_CLAY; // 1761
  const COAL = ItemIdentifiers.COAL; // 453
  const LIT_CANDLE = ItemIdentifiers.LIT_CANDLE; // 33
  const CANDLE = ItemIdentifiers.CANDLE; // 36
  const LOGS = ItemIdentifiers.LOGS; // 1511
  const OAK_LOGS = ItemIdentifiers.OAK_LOGS; // 1521
  const WILLOW_LOGS = ItemIdentifiers.WILLOW_LOGS; // 1519
  const MAPLE_LOGS = ItemIdentifiers.MAPLE_LOGS; // 1517
  const BREAD = ItemIdentifiers.BREAD; // 2309
  const CAMULET = ItemIdentifiers.CAMULET; // 6707
  const COINS = ItemIdentifiers.COINS; // 995
  const SANDSTONE_KG_BY_ITEM = new Map([
    [SANDSTONE_1KG, 1],
    [SANDSTONE_2KG, 2],
    [SANDSTONE_5KG, 5],
    [SANDSTONE_10KG, 10],
  ]);
  const ORIGINAL_HEAD_IDS = new Set([HEAD_LAZIM, HEAD_ZAMORAK, HEAD_ICTHLARIN, HEAD_CAMEL]);
  const HEAD_ITEM_BY_CHOICE = new Map([
    [1, HEAD_LAZIM],
    [2, HEAD_ZAMORAK],
    [3, HEAD_ICTHLARIN],
    [4, HEAD_CAMEL],
  ]);
  const ALL_LIMBS = new Set([LEFT_ARM, RIGHT_ARM, LEFT_LEG, RIGHT_LEG]);
  const LIMB_BITS = new Map([
    [LEFT_ARM, BIT_LEFT_ARM],
    [RIGHT_ARM, BIT_RIGHT_ARM],
    [LEFT_LEG, BIT_LEFT_LEG],
    [RIGHT_LEG, BIT_RIGHT_LEG],
  ]);
  const LIMB_NAMES = new Map([
    [LEFT_ARM, "left arm"],
    [RIGHT_ARM, "right arm"],
    [LEFT_LEG, "left leg"],
    [RIGHT_LEG, "right leg"],
  ]);
  // Capture 105537 (rev 241): limb removal plays 3102, the carving 1248; both play sound 1553.
  const LIMB_REMOVE_ANIMATION = 3102;
  const MAKE_BLOCK_ANIMATION = 713;
  const MAKE_BLOCK_GRAPHIC = 113;
  const MAKE_BLOCK_SOUND = 97;
  const CARVE_HEAD_ANIMATION = 1248;
  const CHISEL_STONE_SOUND = 1553;
  // Recording 7471478c (rev 243): the animation and sound each action sends with its line.
  const BLOCK_CARVE_ANIMATION = 898; // human_smithing
  const PUSH_ANIMATION = 810; // human_push
  const PICK_UP_ANIMATION = 827; // human_pickupfloor
  const STATUE_CHISEL_SOUND = 2586; // chisel
  const ATTACH_SOUND = 1550; // enak_attach
  const PLACE_SIGIL_SOUND = 1558; // enak_place_sigil
  // The two arm doors sound as stone; the leg and sigil doors have their own (rsprox 243/923317, 1796, 1878, 1959, 2062).
  const ARM_DOOR_SOUND = 86; // stone_door
  const TEMPLE_DOOR_SOUND = 1555; // enak_door
  const PICK_SOUND = 2581; // pick
  const CHISEL_WALL_SOUND = 1549; // enak_chisel_wall
  const WIND_SOUND = 1560; // enak_wind
  const HISS_SOUND = 1556; // enak_hiss
  const FIRE_LIT_SOUND = 2596; // fire_lit
  const BARRIER_SOUND = 1551; // enak_barrier
  const LIMB_LOCK = { animation: PUSH_ANIMATION, sound: PLACE_SIGIL_SOUND };
  const BRAZIER_LIT = { sound: FIRE_LIT_SOUND };
  const SIGIL_LOCK_STEP = "EGt0Xb";
  /** The sigil door each player last fitted a sigil to; its box is the same for all four. */
  const sigilDoorClicked = new WeakMap();
  /** By transcript message step. `box`: live shows a message box there, not a chat line. */
  const MESSAGE_FEEDBACK = new Map([
    ["Hxefkx", { animation: BLOCK_CARVE_ANIMATION, sound: CHISEL_STONE_SOUND }], // t3968, the 32 kg block
    ["OhjIoQ", { animation: BLOCK_CARVE_ANIMATION, sound: CHISEL_STONE_SOUND }], // t4086, the 20 kg block
    ["h7fYCS", { sound: PICK_SOUND }], // t4435, a sigil
    ["BdkAa1", LIMB_LOCK], // t4463, t4543 and t4636, the limb locks
    ["GDq0-D", LIMB_LOCK],
    ["Sg9dPc", LIMB_LOCK],
    ["qunwq1", LIMB_LOCK],
    [SIGIL_LOCK_STEP, { ...LIMB_LOCK, box: true }], // t4730, a sigil lock
    ["8nkKls", { animation: PUSH_ANIMATION, box: true }], // t4804, the mould
    ["EkI0FQ", { animation: BLOCK_CARVE_ANIMATION, sound: CHISEL_STONE_SOUND }], // t4816, the granite
    ["3AT6Gx", { ...LIMB_LOCK, box: true }], // t4828, the pedestal head
    ["W5fJ9l", { sound: WIND_SOUND }], // t4949, the furnace
    ["YfKeQ7", { sound: HISS_SOUND }], // t5035, the fountain
    ["jv8UkR", BRAZIER_LIT], // t4972-5011, the braziers
    ["3QPBFQ", BRAZIER_LIT],
    ["Zpy89y", BRAZIER_LIT],
    ["4pN1ww", BRAZIER_LIT],
    ["IwMXgb", BRAZIER_LIT],
    ["5vRDNK", BRAZIER_LIT],
    ["oPHnbo", LIMB_LOCK], // t5290, a stone on the wall
    ["Gh_iu-", { animation: LIMB_REMOVE_ANIMATION, sound: CHISEL_WALL_SOUND }], // t5300, trimming it
  ]);
  // Lazim's carving line is from capture 105537, the camel's from the Wiki transcript.
  // Neither source has the Zamorak or Icthlarin message, so those carve without one.
  const CARVE_MESSAGES = new Map([
    [1, "You carefully chisel the granite block into the likeness of Lazim the sculptor."],
    [4, "You carefully chisel the granite block into the likeness of a camel."],
  ]);
  const BIG_BONES = ItemIdentifiers.BIG_BONES; // 532
  const SPIRIT_BONES_TICKS = 200;
  const FREED_SPIRIT_BONES = 5; // Wiki: five big bones; capture 105537 drops five single stacks.
  const PIZZA_IDS = new Set([2289, 2293, 2297, 2301]);
  const CAKE_IDS = new Set([1891, 1897]);
  const POTATO_TOPPING_IDS = new Set([6703, 6705, 7054, 7056, 7058, 7060]);
  /**
   * The food Pentyn eats, by the cache's item names: the wiki lists "bread, any
   * kind of pie, cake or chocolate cake, any kind of pizza, or a baked potato
   * with topping", and partial and burnt versions do not work. The pie types are
   * the eight the Quest Helper route accepts.
   */
  const FOOD_NAME_PATTERNS = [
    ["bread", /^bread$/i],
    ["pie", /^(apple|redberry|meat|garden|fish|admiral|wild|summer) pie$/i],
    ["pizza", /^(plain|meat|anchovy|pineapple|banana) pizza$/i],
    ["cake", /^(chocolate )?cake$/i],
  ];
  const SANDSTONE_SPLITS = new Map([
    [SANDSTONE_10KG, [[SANDSTONE_5KG, 2]]],
    [SANDSTONE_5KG, [[SANDSTONE_2KG, 2], [SANDSTONE_1KG, 1]]],
    [SANDSTONE_2KG, [[SANDSTONE_1KG, 2]]],
  ]);

  // Objects.
  const FLAT_GROUND = ObjectIdentifiers.FLAT_GROUND; // 10954
  const SURFACE_STATUE_MULTILOC_ID = 10952; // Cache loc; transforms on varbit 1593.
  const HEADLESS_STATUE_1 = ObjectIdentifiers.HEADLESS_STATUE; // 10955
  const HEADLESS_STATUE_2 = ObjectIdentifiers.HEADLESS_STATUE_2; // 10956
  const HEADLESS_STATUE_3 = ObjectIdentifiers.HEADLESS_STATUE_3; // 10957
  const HOLE = ObjectIdentifiers.HOLE_13; // 10953
  const FALLEN_STATUE_MULTILOC_ID = 10970; // Cache loc; transforms on varbit 1587.
  const STATUE_OBJECT_IDS = new Set([SURFACE_STATUE_MULTILOC_ID, FLAT_GROUND, HEADLESS_STATUE_1, HEADLESS_STATUE_2, HEADLESS_STATUE_3, HOLE]);
  const FALLEN_STATUE_IDS = new Set([
    FALLEN_STATUE_MULTILOC_ID,
    ObjectIdentifiers.FALLEN_STATUE,
    ObjectIdentifiers.FALLEN_STATUE_2,
    ObjectIdentifiers.FALLEN_STATUE_3,
    ObjectIdentifiers.FALLEN_STATUE_4,
    ObjectIdentifiers.FALLEN_STATUE_5,
    ObjectIdentifiers.FALLEN_STATUE_6,
    ObjectIdentifiers.FALLEN_STATUE_7,
    ObjectIdentifiers.FALLEN_STATUE_8,
    ObjectIdentifiers.FALLEN_STATUE_9,
    ObjectIdentifiers.FALLEN_STATUE_10,
    ObjectIdentifiers.FALLEN_STATUE_11,
    ObjectIdentifiers.FALLEN_STATUE_12,
    ObjectIdentifiers.FALLEN_STATUE_13,
    ObjectIdentifiers.FALLEN_STATUE_14,
    ObjectIdentifiers.FALLEN_STATUE_15,
    ObjectIdentifiers.FALLEN_STATUE_16,
  ]);
  const PEDESTAL = ObjectIdentifiers.PEDESTAL; // 10988
  const PEDESTAL_LAST = 11004; // The head and all four globes; 10989-11003 are the other mixes.
  /** The cache's multilocs a click names; the player's own varbits decide which form each shows. */
  const MULTILOC_IDS = new Set([SURFACE_STATUE_MULTILOC_ID, 10987, 11040]); // the statue, the pedestal, the rubble
  const BARRIER_X = 3104; // the middle of its three panels
  const BARRIER_Y = 9319;
  const PEDESTAL_TILE = { x: 3104, y: 9312, z: 1 };
  const MAGIC_BARRIER = ObjectIdentifiers.MAGIC_BARRIER; // 11005
  const RUBBLE = new Set([ObjectIdentifiers.RUBBLE_13, ObjectIdentifiers.RUBBLE_14, ObjectIdentifiers.RUBBLE_25]); // smaller as it is taken
  const WALL_MULTILOC_IDS = new Set([11026, 11027]); // Cache locs at 3100/3105, transform on varbit 1602.
  const SECRET_ENTRANCE = ObjectIdentifiers.SECRET_ENTRANCE; // 11050
  const BOULDER_NORTH_MULTILOC_ID = 11045; // Cache loc; transform on varbit 1598.
  const BOULDER_EAST_MULTILOC_ID = 11046; // Cache loc; transform on varbit 1599.
  const BOULDER_SOUTH_MULTILOC_ID = 11047; // Cache loc; transform on varbit 1600.
  const BOULDER_WEST_MULTILOC_ID = 11048; // Cache loc; transform on varbit 1601.
  const WALL_IDS = new Set([
    ...WALL_MULTILOC_IDS,
    ObjectIdentifiers.WALL_29,
    ObjectIdentifiers.WALL_30,
    ObjectIdentifiers.WALL_31,
    ObjectIdentifiers.WALL_32,
    ObjectIdentifiers.WALL_33,
    ObjectIdentifiers.WALL_34,
    ObjectIdentifiers.WALL_35,
    ObjectIdentifiers.WALL_36,
    ObjectIdentifiers.WALL_37,
    ObjectIdentifiers.WALL_38,
    ObjectIdentifiers.WALL_39,
    ObjectIdentifiers.WALL_40,
  ]);
  const SECRET_ENTRANCE_IDS = new Set([
    SECRET_ENTRANCE,
    ObjectIdentifiers.BOULDER_12, // 11049 transformed from cache entrances.
    BOULDER_NORTH_MULTILOC_ID,
    BOULDER_EAST_MULTILOC_ID,
    BOULDER_SOUTH_MULTILOC_ID,
    BOULDER_WEST_MULTILOC_ID,
  ]);

  // The six braziers by tile; the transcript names them NW/N/NE/SW/S/SE.
  const BRAZIERS_BY_TILE = new Map([
    ["3114,9309", { fuel: MAPLE_LOGS, conditionId: "o_UM9j", investigateId: "5LF4Lz", bit: BIT_BRAZIER_MAPLE }],
    ["3116,9309", { fuel: LIT_CANDLE, conditionId: "CM5ebk", investigateId: "XQVYCv", bit: BIT_BRAZIER_CANDLE }],
    ["3118,9309", { fuel: COAL, conditionId: "r4o5Si", investigateId: "btoeYZ", bit: BIT_BRAZIER_COAL }],
    ["3114,9306", { fuel: LOGS, conditionId: "pSGPuU", investigateId: "YbEi3j", bit: BIT_BRAZIER_LOGS }],
    ["3116,9306", { fuel: OAK_LOGS, conditionId: "J2Kv9a", investigateId: "OZeRP4", bit: BIT_BRAZIER_OAK }],
    ["3118,9306", { fuel: WILLOW_LOGS, conditionId: "I6aDlY", investigateId: "oCE3SS", bit: BIT_BRAZIER_WILLOW }],
  ]);
  const BRAZIER_CONDITION_IDS = new Set([...BRAZIERS_BY_TILE.values()].map((entry) => entry.conditionId));
  const BRAZIER_INVESTIGATE_IDS = new Set([...BRAZIERS_BY_TILE.values()].map((entry) => entry.investigateId));

  // Cache names pin each door's limb and the exact item it consumes:
  // 11066 right arm (north), 11068 left leg (north-west), 11064 left arm
  // (south-west), 11070 right leg (south-east).
  const LIMB_DOORS = new Map([
    [ObjectIdentifiers.DOOR_263, { openId: ObjectIdentifiers.DOOR_264, variant: "bottom-floor-of-enakhra-s-temple-open-door-to-the-north", item: RIGHT_ARM, bit: BIT_DOOR_RIGHT_ARM, sound: ARM_DOOR_SOUND }], // 11066 -> 11067
    [ObjectIdentifiers.DOOR_265, { openId: ObjectIdentifiers.DOOR_266, variant: "bottom-floor-of-enakhra-s-temple-open-door-to-the-north-west", item: LEFT_LEG, bit: BIT_DOOR_LEFT_LEG }], // 11068 -> 11069
    [ObjectIdentifiers.DOOR_261, { openId: ObjectIdentifiers.DOOR_262, variant: "bottom-floor-of-enakhra-s-temple-open-door-to-the-south-west", item: LEFT_ARM, bit: BIT_DOOR_LEFT_ARM, sound: ARM_DOOR_SOUND }], // 11064 -> 11065
    [ObjectIdentifiers.DOOR_267, { openId: ObjectIdentifiers.DOOR_268, variant: "bottom-floor-of-enakhra-s-temple-open-door-to-the-south-east", item: RIGHT_LEG, bit: BIT_DOOR_RIGHT_LEG }], // 11070 -> 11071
  ]);
  // Cache names: 11051 Z, 11053 M, 11055 R, 11057 K. Each door consumes its
  // own sigil, not whichever sigil the player happens to be carrying.
  const INNER_DOORS = new Map([
    [ObjectIdentifiers.DOOR_253, { openId: ObjectIdentifiers.DOOR_254, sigil: Z_SIGIL, bit: BIT_Z_DOOR }], // 11051 -> 11052
    [ObjectIdentifiers.DOOR_255, { openId: ObjectIdentifiers.DOOR_256, sigil: M_SIGIL, bit: BIT_M_DOOR }], // 11053 -> 11054
    [ObjectIdentifiers.DOOR_257, { openId: ObjectIdentifiers.DOOR_258, sigil: R_SIGIL, bit: BIT_R_DOOR }], // 11055 -> 11056
    [ObjectIdentifiers.DOOR_259, { openId: ObjectIdentifiers.DOOR_260, sigil: K_SIGIL, bit: BIT_K_DOOR }], // 11057 -> 11058
  ]);
  const SIGIL_PEDESTALS = new Map([
    [ObjectIdentifiers.PEDESTAL_20, M_SIGIL], // 11061 enakh_pedestal_sigil_m
    [ObjectIdentifiers.PEDESTAL_19, Z_SIGIL], // 11060 enakh_pedestal_sigil_z
    [ObjectIdentifiers.PEDESTAL_21, R_SIGIL], // 11062 enakh_pedestal_sigil_r
    [ObjectIdentifiers.PEDESTAL_22, K_SIGIL], // 11063 enakh_pedestal_sigil_k
  ]);
  /** The letter each sigil's door carries (cache door names Z/M/R/K), for the pedestal's refusal line. */
  const SIGIL_DOOR_LETTERS = new Map([
    [Z_SIGIL, "Z"],
    [M_SIGIL, "M"],
    [R_SIGIL, "R"],
    [K_SIGIL, "K"],
  ]);

  const TEMPLE_ARRIVAL_TILE = [3128, 9326, 0];
  const STATUE_TILE = [3190, 2925, 0];
  const LAZIM_STATUE_NPC_ID = 6150; // the cache's multi NPC beside the statue
  const fallScene = createFallScene(api, {
    ground: showHole, landed: landInTemple, arrival: TEMPLE_ARRIVAL_TILE, statue: STATUE_TILE,
  });
  /** Lazim's last words on the statue's head, which comes as they are continued. */
  const HEAD_HANDOVERS = new Set(["Try not to lose it, adventurer.", "This time, try not to drop it."]);
  /** And all he says of it by way of the pedestal: never handed over before, or lost. */
  const HEAD_AT_PEDESTAL = ["Ah, it fell off when", "You didn't get far from here before you mislaid it."];
  /** And his last words on a limb he has found; like the head, it comes as the talk closes. */
  const LIMB_HANDOVERS = new Map([
    ["I suppose I'm useful to have around at these times. I found it when you dropped it around here.", RIGHT_ARM],
    ["It's lucky for you that I notice these things. Here, you managed to drop it in this room.", LEFT_ARM],
    ["Here it is.", LEFT_LEG],
    ["Well, it didn't go far - I found it in here. Take better care of it next time.", RIGHT_LEG],
  ]);
  const HEAD_APPROVALS = new Set([
    "Hmm. I don't think much of your artistic skills, adventurer, but it's a passable likeness.",
    "Hmm. You're not a particularly good sculptor, adventurer, but it's at least recognisable.",
    "You're not much of an artist, but at least you did your research. It'll pass.",
    "Well, it wouldn't fool a camel, but it's close enough for the statue.",
  ]);
  const BONEGUARD1_TILE = { x: 3104, y: 9307, z: 2 };
  /**
   * The four secret entrances. The cache places four unnamed hole objects
   * (11045-11048) at the surface ends of the four tunnels. The room-to-hole
   * pairing below follows north/east/south/west map geometry and the matching
   * ladder positions; the cache itself does not name these locs:
   *   n: sand pile 3087,9333 (north room) -> hole 11045 at 3148,2937
   *   e: sand pile 3124,9329 (centre)     -> hole 11046 at 3194,2925
   *   s: sand pile 3120,9289 (south room) -> hole 11047 at 3189,2888
   *   w: sand pile 3081,9306 (west room)  -> hole 11048 at 3146,2908
   * The room's ladder (11041/11042) sits next to its sand pile.
   * Climb-down inside the unlocked tunnel is left to LocTeleports' captured
   * rows for 11045-11048 (loc-teleports.json: to 3086,9333 / 3124,9328 /
   * 3120,9288 / 3080,9306, with their climb-down animation and delay); this
   * plugin gates it and climbing a sand pile surfaces one tile south of its
   * hole instead of on the blocking entrance/boulder tile.
   */
  const SECRET_ENTRANCES = [
    {
      key: "n", holeId: BOULDER_NORTH_MULTILOC_ID,
      surface: { x: 3148, y: 2937, z: 0 }, surfaceLanding: { x: 3148, y: 2936, z: 0 },
      pile: "3087,9333", ladder: "3087,9336",
    },
    {
      key: "e", holeId: BOULDER_EAST_MULTILOC_ID,
      surface: { x: 3194, y: 2925, z: 0 }, surfaceLanding: { x: 3194, y: 2924, z: 0 },
      pile: "3124,9329", ladder: "3127,9329",
    },
    {
      key: "s", holeId: BOULDER_SOUTH_MULTILOC_ID,
      surface: { x: 3189, y: 2888, z: 0 }, surfaceLanding: { x: 3189, y: 2887, z: 0 },
      pile: "3120,9289", ladder: "3121,9286",
    },
    {
      key: "w", holeId: BOULDER_WEST_MULTILOC_ID,
      surface: { x: 3146, y: 2908, z: 0 }, surfaceLanding: { x: 3146, y: 2907, z: 0 },
      pile: "3081,9306", ladder: "3079,9306",
    },
  ];
  const ENTRANCE_BITS = { n: 1, e: 2, s: 4, w: 8 };
  const east = SECRET_ENTRANCES.find((entry) => entry.key === "e").surface;
  const eastApproach = new api.core.Boundary(east.x - 16, east.x + 16, east.y - 16, east.y + 16, east.z);
  const DARK_ROOM = new api.core.Boundary(3110, 3121, 9305, 9310, 1);
  const SAND_PILE_EXITS = new Map(SECRET_ENTRANCES.map((entrance) => [entrance.pile, entrance]));

  let quest;
  /** Per-player open quest doors: player -> Map(viewKey -> state). */
  const playerDoorStates = new WeakMap();
  /** Transient food/brazier context per player, never persisted. */
  const pentynFood = new WeakMap();
  const brazierContext = new WeakMap();
  /** Who Lazim is telling about the head by way of the pedestal, and by which of its answers: until his next line. */
  const askedAtPedestal = new WeakMap();
  /** Who is asked whether to split a block. */
  const askedToSplit = new WeakSet();
  /** Who has a stone of the rubble coming to them this tick. */
  const takingRubble = new WeakSet();
  /** Left busy by the rubble under a teleport, whose landing ends it. */
  const busyUntilLanding = new WeakSet();

  // ==========================================================================
  // State helpers
  // ==========================================================================

  function bits(player) {
    return Number(player.getAttribute(ATTR_BITS)) || 0;
  }

  function hasBit(player, bit) {
    return (bits(player) & bit) !== 0;
  }

  function setBit(player, bit) {
    player.setAttribute(ATTR_BITS, bits(player) | bit);
    sendAuxVarbits(player);
  }

  function clearBit(player, bit) {
    player.setAttribute(ATTR_BITS, bits(player) & ~bit);
    sendAuxVarbits(player);
  }

  function has(player, itemId, amount = 1) {
    return player.getInventory().getAmount(itemId) >= amount;
  }

  function give(player, itemId, amount = 1) {
    if (player.getInventory().getFreeSlots() <= 0) {
      player.sendMessage("You don't have enough inventory space.");
      return false;
    }
    player.getInventory().adds(itemId, amount);
    return true;
  }

  function take(player, itemId, amount = 1) {
    player.getInventory().deleteNumber(itemId, amount);
  }

  function attrNumber(player, key) {
    const value = Number(player.getAttribute(key));
    return Number.isFinite(value) ? value : 0;
  }

  function setAttrNumber(player, key, value) {
    player.setAttribute(key, value | 0);
    sendAuxVarbits(player);
  }

  /**
   * Mirror the plugin's private stage/bits onto the native auxiliary varbits
   * Quest Helper reads (ENAKH_STATUE_MULTIVAR, the room/brazier/limb/door/wall
   * multivars). Without these the overlay only sees varbit 1560 and its
   * requirement conditions never turn true.
   */
  function sendAuxVarbits(player) {
    const sender = player.getPacketSender?.();
    if (!sender?.sendVarbit) return;
    const stage = quest.getStage(player);
    const bitfield = bits(player);
    const statueMultivar = hasBit(player, BIT_HEAD_PLACED) || stage >= STAGE_IN_TEMPLE ? 28
      : stage >= STAGE_STATUE_CHISELLED ? 3
      : stage >= STAGE_BODY_PLACED ? 2
      : stage >= STAGE_BASE_PLACED ? 1 : 0;
    // Varbits 1587 (fallen statue, bits 16-21) and 1593 (surface statue, bits 13-17)
    // overlap in varp 642: send 1593 last so its bits 16-17 win. Otherwise the
    // fallen statue's fixed top bits (3) turn 0/1/2/3 into 24-27, which has no
    // transform and makes the flat ground/statue vanish into the black 2x2 pit.
    const values = [
      [VARBIT_STATUE_BASE_BLURB, stage >= STAGE_BASE_BLOCK || (bitfield & BIT_BASE_TOLD) !== 0 ? 1 : 0],
      [VARBIT_LAZIM_CARRYING, stage < STAGE_BASE_BLOCK ? attrNumber(player, ATTR_BASE_KG)
        : stage === STAGE_BASE_PLACED ? attrNumber(player, ATTR_BODY_KG) : 0],
      [VARBIT_STATUE_BODY_BLURB, stage >= STAGE_BODY_BLOCK || attrNumber(player, ATTR_BODY_TOLD) > 0 ? 1 : 0],
      [VARBIT_STATUE_HEAD_BLURB, stage >= STAGE_STATUE_CHISELLED ? 1 : 0],
      [VARBIT_LAZIM_REALLYAMAGE, stage >= STAGE_TEMPLE_BRIEFED ? 1 : 0],
      [VARBIT_HEAD_HANDED, headHanded(player) ? 1 : 0],
      [VARBIT_FIRST_TALK_AFTER, attrNumber(player, ATTR_POST_QUEST) > 0 ? 1 : 0],
      [VARBIT_BLOOD_ROOM, hasBit(player, BIT_BLOOD) ? 1 : 0],
      [VARBIT_ICE_ROOM, hasBit(player, BIT_ICE) ? 1 : 0],
      [VARBIT_SMOKE_ROOM, hasBit(player, BIT_SMOKE) ? 1 : 0],
      [VARBIT_SHADOW_ROOM, hasBit(player, BIT_SHADOW) ? 1 : 0],
      [VARBIT_PEDESTAL_HEAD, stage >= STAGE_PEDESTAL_DONE ? 1 : 0],
      ...BRAZIER_BITS.map((bit, index) => [VARBIT_BRAZIER_IDS[index], (bitfield & bit) !== 0 ? 1 : 0]),
      // The cache multivar is 3 + the four taken-limb flags packed into bits 2-5.
      [VARBIT_FALLEN_STATUE_MULTIVAR, 3 | (((bitfield & ALL_LIMB_BITS) >>> 0) << 2)],
      [VARBIT_LEFT_ARM_TAKEN, (bitfield & BIT_LEFT_ARM) !== 0 ? 1 : 0],
      [VARBIT_RIGHT_ARM_TAKEN, (bitfield & BIT_RIGHT_ARM) !== 0 ? 1 : 0],
      [VARBIT_LEFT_LEG_TAKEN, (bitfield & BIT_LEFT_LEG) !== 0 ? 1 : 0],
      [VARBIT_RIGHT_LEG_TAKEN, (bitfield & BIT_RIGHT_LEG) !== 0 ? 1 : 0],
      [VARBIT_LARGEWALL_MULTIVAR, stage >= STAGE_COMPLETE ? WALL_FALLEN
        : Math.min(3, attrNumber(player, ATTR_WALL_TAKEN) + (hasBit(player, BIT_WALL_PLACED) ? 1 : 0))],
      [VARBIT_RUBBLE_TAKEN, Math.min(RUBBLE_STONES, attrNumber(player, ATTR_RUBBLE_TAKEN))],
      [VARBIT_WHERE_IS_LAZIM, lazimPlace(stage)],
      [VARBIT_SEEN_LARGER_BONEGUARD, stage >= STAGE_WALL_AGREED ? 1 : 0],
      [VARBIT_HELPS_AKTHANAKOS, attrNumber(player, ATTR_BONEGUARD_HEARD)],
      [VARBIT_ENAKHRA_FORM, stage >= STAGE_COMPLETE ? 2 : 0],
      [VARBIT_AKTHANAKOS_FORM, stage >= STAGE_COMPLETE ? 3 : hasBit(player, BIT_AKTHANAKOS_FREED) ? 1 : 0],
      [VARBIT_LEFT_ARMLOCK, (bitfield & BIT_DOOR_LEFT_ARM) !== 0 ? 1 : 0],
      [VARBIT_RIGHT_ARMLOCK, (bitfield & BIT_DOOR_RIGHT_ARM) !== 0 ? 1 : 0],
      [VARBIT_LEFT_LEGLOCK, (bitfield & BIT_DOOR_LEFT_LEG) !== 0 ? 1 : 0],
      [VARBIT_RIGHT_LEGLOCK, (bitfield & BIT_DOOR_RIGHT_LEG) !== 0 ? 1 : 0],
      [VARBIT_Z_DOOR, (bitfield & BIT_Z_DOOR) !== 0 ? 1 : 0],
      [VARBIT_M_DOOR, (bitfield & BIT_M_DOOR) !== 0 ? 1 : 0],
      [VARBIT_R_DOOR, (bitfield & BIT_R_DOOR) !== 0 ? 1 : 0],
      [VARBIT_K_DOOR, (bitfield & BIT_K_DOOR) !== 0 ? 1 : 0],
      [VARBIT_SEEN_PEDESTAL, stage >= STAGE_INNER_OPEN ? 1 : 0], // 3890 and 4796, on the way up
      [VARBIT_LARGEWALL_NEEDS_TRIMMING, (bitfield & BIT_WALL_PLACED) !== 0 ? 1 : 0],
      ...Object.entries(VARBIT_BOULDER_IDS).map(([key, id]) => [id, entrances(player) & ENTRANCE_BITS[key] ? 1 : 0]),
      // Must follow VARBIT_FALLEN_STATUE_MULTIVAR: the two varbits share varp 642 bits 16-17.
      [VARBIT_STATUE_MULTIVAR, statueMultivar],
    ];
    for (const [id, value] of values) sender.sendVarbit(id, value | 0);
    // 4304 and 5403: the Camulet's charges come with it.
    if (stage >= STAGE_COMPLETE || (stage >= STAGE_WALL_BUILT && api.core.Bank.owns(player, CAMULET))) {
      api.emitCustomEvent("camulet:send-charges", { player });
    }
  }

  /** 0 by the statue, 1 beside its wreck, 2 at the pedestal, 3 on the top floor (545344de, 3435, 3949 and 4147). */
  function lazimPlace(stage) {
    if (stage >= STAGE_WALL_AGREED) return 3;
    if (stage >= STAGE_PEDESTAL_DONE) return 2;
    return stage >= STAGE_IN_TEMPLE ? 1 : 0;
  }

  /**
   * The east boulder opens with the first limb lock, whether right arm (rsprox
   * 243/923317 tick 1792, 970588 tick 3625) or right leg (971060 tick 4493).
   * Early teleport recovery is inferred: only east leads back to the starting
   * room before those doors open. Offer it on approach without saving an unlock.
   */
  function entrances(player) {
    const unlocked = attrNumber(player, ATTR_ENTRANCES);
    if (quest.getStage(player) < STAGE_IN_TEMPLE) return unlocked;
    if (hasBit(player, BIT_LIMB_DOOR_BITS) || (!unlocked && eastApproach.inside(player.getLocation()))) {
      return unlocked | ENTRANCE_BITS.e;
    }
    return unlocked;
  }

  function refreshEastEntrance(character) {
    if (character.isPlayer() && quest.getStage(character) >= STAGE_IN_TEMPLE) {
      character.getPacketSender().sendVarbit(VARBIT_BOULDER_IDS.e, entrances(character) & ENTRANCE_BITS.e ? 1 : 0);
    }
  }

  class EastEntranceArea extends api.core.Area {
    postEnter(character) { refreshEastEntrance(character); }
    postLeave(character, logout) { if (!logout) refreshEastEntrance(character); }
  }

  function unlockEntrance(player, entrance) {
    const bit = ENTRANCE_BITS[entrance.key];
    const unlocked = attrNumber(player, ATTR_ENTRANCES);
    if (!bit || (unlocked & bit) !== 0) return;
    player.setAttribute(ATTR_ENTRANCES, unlocked | bit);
    sendAuxVarbits(player);
  }

  function sendAuxOnStageChanged({ player }) {
    if (!player) return;
    sendAuxVarbits(player);
  }

  function sendAuxOnBootstrap({ player }) {
    if (player) sendAuxVarbits(player);
  }

  function advanceTo(player, stage) {
    if (quest.getStage(player) < stage) quest.setStage(player, stage);
  }

  function hasAnySandstone(player) {
    for (const id of SANDSTONE_KG_BY_ITEM.keys()) if (has(player, id)) return true;
    return false;
  }

  const carriesCamulet = (player) => has(player, CAMULET) || player.getEquipment().getAmount(CAMULET) > 0;

  /** One dropped, or left in a grave, is still theirs to fetch: no second is handed out. Ours, no public recording shows it. */
  const owns = (player, ...itemIds) => itemIds.some((itemId) => ownsAnywhere(api, player, itemId));

  function hasAnyLimb(player) {
    for (const id of ALL_LIMBS) if (has(player, id)) return true;
    return false;
  }

  /** A limb already cut from the statue but no longer carried can be handed back by Lazim. */
  function hasLostLimb(player) {
    return [...ALL_LIMBS].some((itemId) => isLimbLost(player, itemId));
  }

  /** Cut from the statue, in no lock yet, and nowhere the player still has it. */
  function isLimbLost(player, itemId) {
    const door = [...LIMB_DOORS.values()].find((entry) => entry.item === itemId);
    return hasBit(player, LIMB_BITS.get(itemId)) && !hasBit(player, door.bit) && !owns(player, itemId);
  }

  function hasOriginalHead(player) {
    for (const id of ORIGINAL_HEAD_IDS) if (has(player, id)) return true;
    return false;
  }

  function headChoice(player) {
    return attrNumber(player, ATTR_HEAD_CHOICE);
  }

  const headHanded = (player) => attrNumber(player, ATTR_HEAD_HANDED) > 0 || hasBit(player, BIT_TRIED_HEAD);

  /** Whether the player has neither the statue's head nor the one carved for the pedestal any more. */
  const wantsHead = (player) => !owns(player, ...ORIGINAL_HEAD_IDS, HEAD_CAVITY);

  /** 7471478c 4422: Lazim's words, then the head as the talk closes. */
  function handHead(player) {
    if (quest.getStage(player) < STAGE_TEMPLE_BRIEFED || !wantsHead(player)) return;
    const item = HEAD_ITEM_BY_CHOICE.get(headMade(player));
    if (item !== undefined && give(player, item, 1)) setAttrNumber(player, ATTR_HEAD_HANDED, 1);
  }

  function headMade(player) {
    return attrNumber(player, ATTR_HEAD_MADE);
  }

  function protectFromMelee(player) {
    return player.getPrayerActive?.()?.[PrayerHandler.PROTECT_FROM_MELEE] === true;
  }

  function giantDwarfComplete(player) {
    const request = { player, key: "giant_dwarf", complete: false };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  function variantSteps(variant) {
    const data = loadTranscripts(api);
    const steps = data?.[PAGE]?.variants?.[variant];
    return Array.isArray(steps) ? steps : null;
  }

  function tileKey(location) {
    if (!location) return "";
    const x = location.x ?? location.getX?.();
    const y = location.y ?? location.getY?.();
    return `${x},${y}`;
  }

  // ==========================================================================
  // Journal
  // ==========================================================================

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>I helped Lazim build his statue and fell into Enakhra's Temple.</str>",
        "<str>I freed Akthanakos from Enakhra's magic and they left to fight.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage >= STAGE_BONEGUARD1) {
      return [
        "Lazim's statue fell into <col=800000>Enakhra's Temple</col>.",
        "I freed one boneguard; the other wants me to finish the wall.",
        `Wall loads trimmed: ${Math.min(3, attrNumber(player, ATTR_WALL_TAKEN))}/3.`,
      ];
    }
    if (stage >= STAGE_ELEMENTS_DONE) {
      return [
        "Lazim's statue fell into <col=800000>Enakhra's Temple</col>.",
        "The globes on the pedestal are lit; the magic barrier is open.",
        "I should go through the barrier and up the ladder.",
      ];
    }
    if (stage >= STAGE_PEDESTAL_DONE) {
      return [
        "Lazim's statue fell into <col=800000>Enakhra's Temple</col>.",
        "I placed the new granite head in the pedestal.",
        "I must solve the four rooms' puzzles so the barrier opens.",
      ];
    }
    if (stage >= STAGE_INNER_OPEN) {
      return [
        "Lazim's statue fell into <col=800000>Enakhra's Temple</col>.",
        "I opened the sigil door and reached the middle floor.",
        "I should ask Lazim about the pedestal.",
      ];
    }
    if (stage >= STAGE_DOORS_OPEN) {
      return [
        "Lazim's statue fell into <col=800000>Enakhra's Temple</col>.",
        "I opened the four outer doors and have the sigils.",
        "I should open the inner door in the centre room.",
      ];
    }
    if (stage >= STAGE_TEMPLE_BRIEFED) {
      return [
        "Lazim's statue fell into <col=800000>Enakhra's Temple</col>.",
        "Lazim wants me to use the statue's limbs to open the doors.",
        "I should chisel the fallen statue and search its rooms.",
      ];
    }
    if (stage >= STAGE_IN_TEMPLE) {
      return [
        "<str>I built Lazim's statue in the desert and fell through the ground.</str>",
        "I should talk to <col=800000>Lazim</col> in the temple.",
      ];
    }
    if (stage >= STAGE_HEAD_MADE) {
      return [
        "I agreed to help <col=800000>Lazim</col> build a statue near the quarry.",
        "I have carved the head; I should attach it to the statue.",
      ];
    }
    if (stage >= STAGE_STATUE_CHISELLED) {
      return [
        "I agreed to help <col=800000>Lazim</col> build a statue near the quarry.",
        "Lazim wants a granite head for the statue.",
      ];
    }
    if (stage >= STAGE_BODY_PLACED) {
      return [
        "I agreed to help <col=800000>Lazim</col> build a statue near the quarry.",
        "I should chisel the statue a bit more.",
      ];
    }
    if (stage >= STAGE_BASE_PLACED) {
      return [
        "I agreed to help <col=800000>Lazim</col> build a statue near the quarry.",
        `I have given Lazim ${attrNumber(player, ATTR_BODY_KG)}/20 kg of sandstone for the body.`,
      ];
    }
    if (stage >= STAGE_STARTED) {
      return [
        "I agreed to help <col=800000>Lazim</col> build a statue near the quarry.",
        `I have given Lazim ${attrNumber(player, ATTR_BASE_KG)}/32 kg of sandstone for the base.`,
      ];
    }
    return [
      "I can start this quest by talking to <col=800000>Lazim</col>",
      "at the quarry in the Kharidian Desert.",
    ];
  }

  // ==========================================================================
  // Variant selection
  // ==========================================================================

  function lazimVariant(player) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return attrNumber(player, ATTR_POST_QUEST) > 0
        ? "post-quest-talking-to-lazim-again-after-the-quest"
        : "post-quest-talking-to-lazim-after-the-quest";
    }
    if (stage >= STAGE_IN_TEMPLE) {
      if (stage >= STAGE_WALL_AGREED) return "middle-floor-of-enakhra-s-temple-talking-to-lazim-after-before-building-the-wall";
      if (stage >= STAGE_ELEMENTS_DONE) return "middle-floor-of-enakhra-s-temple-talking-to-lazim-after-unlocking-the-gate";
      if (stage >= STAGE_PEDESTAL_DONE) return "middle-floor-of-enakhra-s-temple-talking-to-lazim-on-the-middle-floor";
      if (stage >= STAGE_INNER_OPEN) {
        return hasBit(player, BIT_TRIED_HEAD)
          ? "middle-floor-of-enakhra-s-temple-talking-to-lazim-after-trying-to-use-the-statue-s-head-on-the-pedestal"
          : "middle-floor-of-enakhra-s-temple-talking-to-lazim-after-going-upstairs";
      }
      if (stage >= STAGE_TEMPLE_BRIEFED) {
        // The lost-limb variant is the only one with the four return conditions.
        if (hasLostLimb(player)) return "bottom-floor-of-enakhra-s-temple-talking-to-lazim-after-losing-the-stone-limbs";
        if (hasAnyLimb(player)) return "bottom-floor-of-enakhra-s-temple-talking-to-lazim-while-holding-the-stone-limbs";
        return headHanded(player)
          ? "bottom-floor-of-enakhra-s-temple-talking-to-lazim-after-getting-the-stone-head-once"
          : "bottom-floor-of-enakhra-s-temple-talking-to-lazim-again";
      }
      // Variant selection can be interrupted before the briefing is seen. The
      // milestone is committed after its final line instead.
      return "bottom-floor-of-enakhra-s-temple-talking-to-lazim-inside-the-temple";
    }
    if (has(player, SANDSTONE_32KG)) return "starting-out-talking-to-lazim-after-getting-the-sandstone-32kg";
    if (has(player, SANDSTONE_BASE)) return "starting-out-talking-to-lazim-with-the-sandstone-base";
    if (has(player, SANDSTONE_BODY)) return "starting-out-talking-to-lazim-while-holding-the-sandstone-body";
    if (has(player, SANDSTONE_20KG)) return "starting-out-talking-to-lazim-while-holding-the-sandstone-20kg";
    if (stage >= STAGE_STATUE_CHISELLED) {
      if (hasOriginalHead(player) || has(player, HEAD_CAVITY)) return "starting-out-talking-to-lazim-after-creating-a-head";
      return "starting-out-talking-to-lazim-after-chiseling-the-statue";
    }
    if (stage >= STAGE_BODY_PLACED) return "starting-out-talking-to-lazim-after-using-the-body-on-the-statue";
    if (stage === STAGE_BODY_MADE) return "starting-out-talking-to-lazim-while-holding-the-sandstone-body";
    if (stage === STAGE_BODY_BLOCK) return "starting-out-talking-to-lazim-while-holding-the-sandstone-20kg";
    if (stage >= STAGE_BASE_PLACED) {
      if (hasAnySandstone(player)) return "starting-out-talking-to-lazim-while-holding-sandstone-for-the-body";
      return "starting-out-talking-to-lazim-after-placing-the-sandstone-base";
    }
    if (stage === STAGE_BASE_MADE) return "starting-out-talking-to-lazim-with-the-sandstone-base";
    if (stage === STAGE_BASE_BLOCK) return "starting-out-talking-to-lazim-after-getting-the-sandstone-32kg";
    if (stage === STAGE_STARTED) {
      if (hasAnySandstone(player)) return "starting-out-talking-to-lazim-while-holding-sandstone-for-the-base";
      return "starting-out-talking-to-lazim-again-before-accepting-the-quest";
    }
    if (stage >= STAGE_STARTED && hasAnySandstone(player)) {
      return "starting-out-talking-to-lazim-while-holding-sandstone-for-the-base";
    }
    return hasBit(player, BIT_DECLINED)
      ? "starting-out-talking-to-lazim-again-before-accepting-the-quest"
      : "starting-out-talking-to-lazim";
  }

  function selectVariant({ npcId, player }) {
    // Aristarchus gives his history talk only once the temple's story is finished; before that he is researching.
    if (npcId === ARISTARCHUS_NPC_ID) {
      return quest.getStage(player) >= STAGE_COMPLETE
        ? { page: "Aristarchus", variant: "standard-dialogue-after-enakhra-s-lament" }
        : null;
    }
    if (!OWNED_NPC_IDS.has(npcId)) return null;
    if (npcId === LAZIM_NPC_ID) return lazimVariant(player);
    if (npcId === PENTYN_NPC_ID) {
      return quest.getStage(player) >= STAGE_COMPLETE
        ? "standard-dialogue-after-completion-of-the-quest"
        : "middle-floor-of-enakhra-s-temple-talking-to-pentyn";
    }
    // After the cutscene Akthanakos and Enakhra are gone; no branch of theirs
    // may play again, so the final reward dialogue cannot be replayed.
    if (quest.getStage(player) >= STAGE_COMPLETE) return null;
    if (npcId === BONEGUARD_NPC_ID) return "middle-floor-of-enakhra-s-temple-talking-to-the-first-boneguard";
    if (npcId === BONEGUARD2_NPC_ID) {
      return quest.getStage(player) >= STAGE_WALL_BUILT && !resumesBoneguardTalk(player)
        ? "middle-floor-of-enakhra-s-temple-talking-to-the-boneguard-after-finishing-the-wall"
        : "middle-floor-of-enakhra-s-temple-talk-to-the-second-boneguard";
    }
    if (npcId === AKTHANAKOS_NPC_ID) return "middle-floor-of-enakhra-s-temple-talking-to-akthanakos-before-finishing-the-cutscene";
    if (npcId === ENAKHRA_NPC_ID) {
      return quest.getStage(player) >= STAGE_WALL_AGREED
        ? "middle-floor-of-enakhra-s-temple-talking-to-enakhra-after-the-second-boneguard"
        : "middle-floor-of-enakhra-s-temple-talking-to-enakhra-before-the-second-boneguard";
    }
    return null;
  }

  // ==========================================================================
  // Condition answers
  // ==========================================================================

  function answerCondition(event) {
    const { npcId, player, stepId, text } = event;
    if (!OWNED_NPC_IDS.has(npcId)) return null;
    const value = String(text ?? "");
    // The reward's "no room" guard is asked of the boneguard and of Akthanakos.
    if (stepId === "yaY72t" || stepId === "tP9pxd") return player.getInventory().getFreeSlots() <= 0;

    if (npcId === LAZIM_NPC_ID) {
      // Sandstone hand-ins: menu option guards carry the option id. Only a block that still fits is offered
      // (545344de 2800 and 2963, 7471478c 3927).
      const baseBlock = itemForBaseChoice(stepId), bodyBlock = itemForBodyChoice(stepId);
      if (baseBlock) return fits(player, baseBlock, true);
      if (bodyBlock) return fits(player, bodyBlock, false);
      if (stepId === "N_f_YA") return attrNumber(player, ATTR_BASE_KG) === 0;
      if (stepId === "P9kkT7") return attrNumber(player, ATTR_BASE_KG) > 0;
      if (stepId === "JCbk8g") return attrNumber(player, ATTR_BASE_KG) < 32;
      if (stepId === "r7_kHr") return attrNumber(player, ATTR_BASE_KG) >= 32;
      if (stepId === "CJoyax") return attrNumber(player, ATTR_BODY_KG) === 0;
      if (stepId === "Fg_7n6") return attrNumber(player, ATTR_BODY_KG) > 0;
      if (stepId === "OuWhWe") return attrNumber(player, ATTR_BODY_KG) < 20;
      if (stepId === "PkYWDq") return attrNumber(player, ATTR_BODY_KG) >= 20;
      // Fallen statue limb option guards.
      if (stepId === "M6XzRN") return !has(player, LEFT_ARM) && !hasBit(player, BIT_LEFT_ARM);
      if (stepId === "arsdof") return !has(player, RIGHT_ARM) && !hasBit(player, BIT_RIGHT_ARM);
      if (stepId === "61YBoM") return !has(player, LEFT_LEG) && !hasBit(player, BIT_LEFT_LEG);
      if (stepId === "osLsmW") return !has(player, RIGHT_LEG) && !hasBit(player, BIT_RIGHT_LEG);
      // Head menus: what the player said they would carve vs what they carved.
      if (stepId === "6IDCcx") return giantDwarfComplete(player);
      if (stepId === "KYhF8k" || stepId === "jkM8AT") return headChoice(player) === 1;
      if (stepId === "pggC4K") return headChoice(player) !== 1;
      if (stepId === "LzHrQ-" || stepId === "GT2oyz") return headChoice(player) === 2;
      if (stepId === "-HBeT_") return headChoice(player) !== 2;
      if (stepId === "-td9Ge" || stepId === "-FLSdZ") return headChoice(player) === 3;
      if (stepId === "29YIki") return headChoice(player) !== 3;
      if (stepId === "FG2oTI" || stepId === "WhFQwT") return headChoice(player) === 4;
      if (stepId === "uY2sZo") return headChoice(player) !== 4;
      // "If the player made something else", nested under what they said: the carved head decides.
      const madeOther = { _TJLa8: 1, WCddst: 2, TrsTIB: 3, JhuK2G: 4 }[stepId];
      if (madeOther !== undefined) return headMade(player) !== madeOther;
      const madePick = { Oxb3xp: 1, "9uAFYa": 2, BT5NXM: 3, QU2D8a: 4 }[stepId];
      if (madePick !== undefined) {
        if (headMade(player) !== madePick) return false;
        setBit(player, BIT_HEAD_TOLD);
        return true;
      }
      // Where is the statue's head.
      // The page's other two answers follow this one, and the head it gives must not call them up.
      if ((stepId === PEDESTAL_ANSWER_LOST || stepId === "Nt6C09") && askedAtPedestal.get(player) === PEDESTAL_ANSWER) return false;
      if (stepId === "jsyT6r" || stepId === PEDESTAL_ANSWER_LOST) {
        const lost = wantsHead(player) && headHanded(player);
        if (lost && stepId === PEDESTAL_ANSWER_LOST) askedAtPedestal.set(player, stepId);
        return lost;
      }
      if (stepId === "GO2zrU" || stepId === "Nt6C09") return hasOriginalHead(player);
      if (stepId === PEDESTAL_ANSWER) {
        const owed = wantsHead(player) && !headHanded(player);
        if (owed) askedAtPedestal.set(player, stepId);
        return owed;
      }
      // Lost limbs (bottom floor).
      if (stepId === "JtVWqW") return isLimbLost(player, RIGHT_ARM);
      if (stepId === "Ucblpq") return isLimbLost(player, LEFT_ARM);
      if (stepId === "RF36nt") return isLimbLost(player, LEFT_LEG);
      if (stepId === "5cAG8a") return isLimbLost(player, RIGHT_LEG);
      // Braziers (played from item-on-object with a transient context).
      if (BRAZIER_CONDITION_IDS.has(stepId)) return brazierContext.get(player)?.conditionId === stepId;
      if (BRAZIER_INVESTIGATE_IDS.has(stepId)) return brazierContext.get(player)?.investigateId === stepId;
      // Post-quest camulet flows.
      if (stepId === "Y-IaPG") return !owns(player, CAMULET);
      if (stepId === "KtrrxI") return player.getInventory().getFreeSlots() <= 0;
      if (stepId === "aOgB3U") return player.getInventory().getFreeSlots() > 0;
      if (stepId === "X4KEXi") return attrNumber(player, ATTR_CAMULET_UNLIMITED) > 0;
      if (stepId === "VvEJ5Q") return !carriesCamulet(player) && owns(player, CAMULET);
      if (stepId === "DSFW44") return carriesCamulet(player);
      if (stepId === "YxdsZN") return !has(player, COINS, UNLIMITED_PRICE);
      if (value.startsWith("If the player has sandstone")) return hasAnySandstone(player);
      return null;
    }

    if (npcId === PENTYN_NPC_ID) {
      const food = pentynFood.get(player);
      const key = food?.key ?? "other";
      // The transcript has no pie branch of its own; a pie is the food the
      // bread branch describes, so it plays that one.
      if (stepId === "aGRJAj") return key === "bread" || key === "pie";
      if (stepId === "52e0HN") return key === "pizza";
      if (stepId === "qZ7QjF") return key === "cake";
      if (stepId === "NdPCmi") return key === "potato";
      if (stepId === "P9T1j0") return key === "potato-topping";
      if (stepId === "M80poM") return key === "cabbage";
      if (stepId === "FgG8o6") return key === "vegetable";
      if (stepId === "a66xwN") return key === "meat";
      if (stepId === "xDeJht") return key === "half-eaten";
      if (stepId === "NuanCj") return key === "gnome";
      if (stepId === "xED9Ci") return key === "other";
      if (stepId === "3nXpnK") return key === "inedible";
      if (stepId === "5KtWbx") return food?.accepted === false;
      if (stepId === "_9qyGz") return food?.accepted === true;
      return null;
    }

    if (npcId === BONEGUARD2_NPC_ID) {
      if (stepId === "GtbjJ2") return !resumesBoneguardTalk(player) && !protectFromMelee(player);
      if (stepId === "EgNB8X") return resumesBoneguardTalk(player) || protectFromMelee(player);
      return null;
    }

    return null;
  }

  // ==========================================================================
  // Dialogue events
  // ==========================================================================

  /**
   * The body hand-in transcript buries the block-size menu inside a 5-option wiki
   * "random" flavour step, so most talks dead-end on a flavour line with no menu.
   * Take the Talk-to over and turn that random into the choice it hides.
   */
  function takeOverBodyHandIn(event) {
    const { player } = event;
    if (quest.getStage(player) !== STAGE_BASE_PLACED || !hasAnySandstone(player)) return false;
    const request = {
      player,
      npc: event.npc,
      npcId: LAZIM_NPC_ID,
      variant: "starting-out-talking-to-lazim-while-holding-sandstone-for-the-body",
      select: bodyHandInSteps,
      handled: false,
    };
    api.emitCustomEvent("npc-dialogue:start", request);
    return request.handled;
  }

  /**
   * A dropped block leaves the quest stuck, and the transcript has Lazim hand
   * the block over again: "Here you are, adventurer. Now, use a chisel to craft
   * it into a base for the statue." (the r7_kHr branch) and "That should be
   * enough to use for the statue's body." (the PkYWDq branch). Those branches
   * are the recovery, so they are the ones that play, and the block comes at
   * their end as it does the first time.
   */
  function takeOverDroppedBlock(event) {
    const { player } = event;
    const recovery = droppedBlockRecovery(player);
    if (!recovery) return false;
    const request = {
      player,
      npc: event.npc,
      npcId: LAZIM_NPC_ID,
      variant: recovery.variant,
      select: (steps) => {
        const found = [];
        const walk = (list) => {
          for (const step of list ?? []) {
            if (!step) continue;
            if (step.id === recovery.conditionId) {
              found.push(step);
              return;
            }
            for (const option of step.options ?? []) walk(option.steps);
            walk(step.steps);
          }
        };
        walk(steps);
        return found;
      },
      handled: false,
    };
    api.emitCustomEvent("npc-dialogue:start", request);
    return request.handled;
  }

  /** The block the player still needs but no longer has, if any. */
  function droppedBlockRecovery(player) {
    const stage = quest.getStage(player);
    if (stage < STAGE_BASE_PLACED
      && attrNumber(player, ATTR_BASE_KG) >= 32
      && !owns(player, SANDSTONE_32KG, SANDSTONE_BASE)) {
      return {
        item: SANDSTONE_32KG,
        variant: "starting-out-talking-to-lazim-while-holding-sandstone-for-the-base",
        conditionId: "r7_kHr",
      };
    }
    if (stage < STAGE_BODY_PLACED
      && attrNumber(player, ATTR_BODY_KG) >= 20
      && !owns(player, SANDSTONE_20KG, SANDSTONE_BODY)) {
      return {
        item: SANDSTONE_20KG,
        variant: "starting-out-talking-to-lazim-while-holding-sandstone-for-the-body",
        conditionId: "PkYWDq",
      };
    }
    return null;
  }

  /** Lazim's talk: hand a dropped block back, or take over the body hand-in. */
  function talkToLazim(event) {
    return takeOverDroppedBlock(event) || takeOverBodyHandIn(event);
  }

  /** The body hand-in variant's 5-option random is Lazim's three ways to ask, then its Yes/No menu. */
  function bodyHandInSteps(steps) {
    return (steps ?? []).flatMap((step) => {
      if (step.type !== "random" || !(step.options ?? []).some((option) => option.text === "Yes, I have more stone.")) return [step];
      const asks = step.options.filter((option) => /^Dialogue \d+$/i.test(String(option.text ?? "").trim()));
      return [{ ...step, options: asks }, { ...step, type: "choice", options: step.options.filter((option) => !asks.includes(option)) }];
    });
  }

  /** After each block but the last, Lazim asks for more (2810-2817): "Continues above from "I need..."". */
  function askForMore(event, variant) {
    startTranscript(api, event.player, LAZIM_NPC_ID, PAGE, variant,
      (steps) => stepsFromAsking(bodyHandInSteps(steps)), event.npc);
  }

  function stepsFromAsking(steps) {
    return steps.slice(steps.findIndex((step) => step.type === "random"));
  }

  /** The steps from this line of the player's on, wherever in a talk it stands. */
  function stepsFrom(steps, line) {
    for (const [i, step] of (steps ?? []).entries()) {
      if (step.player?.startsWith(line)) return steps.slice(i);
      const found = stepsFrom(step.steps, line) ?? (step.options ?? []).map((option) => stepsFrom(option.steps, line)).find(Boolean);
      if (found) return found;
    }
    return null;
  }

  function handleBoneguardLine(request) {
    if (request?.npcId !== BONEGUARD2_NPC_ID || typeof request.text !== "string") return;
    const { player } = request;
    if (resumesBoneguardTalk(player) && BEFORE_ITS_THIRD_BLOW.some((words) => request.text.startsWith(words))) {
      request.skip = true;
      return;
    }
    const strikes = quest.getStage(player) < STAGE_WALL_AGREED;
    request.before = () => {
      if (strikes) boneguards.strikeWith(request);
      boneguards.heard(request);
      if (request.text.startsWith("Enakhra keeps me trapped")) setAttrNumber(player, ATTR_BONEGUARD_HEARD, 1);
    };
  }

  const BEFORE_ITS_THIRD_BLOW = ["Leave this place", "If you value your life", "You should not be here!"];

  /** One who left it before it told what Enakhra does hears it out first, even with the wall built (83b96692, 11814-11980). */
  function resumesBoneguardTalk(player) {
    return quest.getStage(player) >= STAGE_WALL_AGREED && attrNumber(player, ATTR_BONEGUARD_HEARD) === 0;
  }

  /** 545344de 2733 and 7471478c 3793: the offer is a question of its own, and the player's words follow the answer. */
  function askToStart(menu) {
    if (menu.npcId !== LAZIM_NPC_ID || quest.getStage(menu.player) !== STAGE_NOT_STARTED) return;
    if (menu.options[0]?.text !== "Of course!" || menu.options.length !== 2) return;
    menu.prompt = "Start the Enakhra's Lament quest?";
    menu.options = menu.options.map((option, index) => ({ ...option, text: [START_YES, START_NO][index] }));
  }

  /** The recorded chat head of each line; the weights in it do not change it. */
  function animateHead(event) {
    const { playing, step } = event;
    if ((playing?.page !== PAGE && playing?.page !== "Pentyn") || !step || event.expression !== undefined) return;
    const heads = typeof step.player === "string" ? CHATHEADS.player : CHATHEADS.npc;
    event.expression = heads[String(step.player ?? step.text ?? step.npc).replace(/\[1-\d+\]|\b\d+(?= kg)/g, "#")];
  }

  function handleDialogueLine(request) {
    if (request?.npcId !== LAZIM_NPC_ID || typeof request.text !== "string") return;
    if (quest.getStage(request.player) === STAGE_IN_TEMPLE &&
        request.text === "Be thankful they're the statue's limbs and not yours, adventurer.") {
      request.after = () => {
        if (quest.getStage(request.player) === STAGE_IN_TEMPLE) {
          quest.setStage(request.player, STAGE_TEMPLE_BRIEFED);
        }
      };
    }
    const limb = LIMB_HANDOVERS.get(request.text);
    if (limb !== undefined) request.after = () => { if (isLimbLost(request.player, limb)) give(request.player, limb, 1); };
    // Asked by way of the pedestal, one line is all he says, so the head comes with it.
    const atPedestal = askedAtPedestal.has(request.player) && HEAD_AT_PEDESTAL.some((words) => request.text.startsWith(words));
    if (!atPedestal) askedAtPedestal.delete(request.player);
    if (HEAD_HANDOVERS.has(request.text) || atPedestal) {
      request.after = () => handHead(request.player);
    }
    if (request.text === "How do I get further into the temple?") {
      request.before = () => request.player.getPacketSender().sendVarbit(VARBIT_LAZIM_REALLYAMAGE, 1); // 3492 and 4282
    }
    if (request.text.startsWith("Well, then, bring me enough smaller blocks")) {
      request.after = () => setBit(request.player, BIT_BASE_TOLD); // 2765
    }
    // 2980 and 3320: he casts as he hands the block over, and it arrives as the talk closes.
    if (request.text.startsWith("Here you are, adventurer. Now, use a chisel") || request.text.startsWith("All you have to do with it, adventurer")) {
      request.before = () => {
        request.npc?.performAnimation(new Animation(MAKE_BLOCK_ANIMATION));
        request.npc?.performGraphic(Graphic.atHeight(MAKE_BLOCK_GRAPHIC, GraphicHeight.SPELL_CAST));
        request.player.getPacketSender().sendSoundEffect(MAKE_BLOCK_SOUND, 1, 0);
      };
    }
    if (request.text.startsWith("Zamorak only knows why") || request.text.startsWith("All you have to do with it, adventurer")) {
      request.after = () => deliverBlock(request.player);
    }
    if (HEAD_APPROVALS.has(request.text)) request.after = () => fitStatueHead(request.player);
    // Quest Helper sends the player for the 20 kg once enakh_lazim_statue_body_blurb says Lazim has asked for it.
    if (quest.getStage(request.player) === STAGE_BASE_PLACED && request.text.includes("Twenty kilograms should be enough")) {
      request.after = () => {
        setAttrNumber(request.player, ATTR_BODY_TOLD, 1);
        sendAuxVarbits(request.player);
      };
    }
    if (quest.getStage(request.player) >= STAGE_COMPLETE && attrNumber(request.player, ATTR_POST_QUEST) === 0 &&
        [
          "Then you won't be learning any of my spells.", // rsprox.net 3021, 4117
          "You really thought I would teach you my secrets just like that? Ha ha ha! You are a naive fool.",
        ].includes(request.text)) {
      request.before = () => {
        setAttrNumber(request.player, ATTR_POST_QUEST, 1);
        sendAuxVarbits(request.player);
      };
    }
    if (request.text === "Yes, I've got it here.") {
      request.steps = [{ type: "message", id: STEP_EXAMINES, text: "Lazim examines the Camulet." }]; // 4807
    }
    if (request.text === UNLIMITED_OPTION) request.steps = [{ type: "message", id: STEP_AUGMENTS, text: AUGMENTS_TEXT }];
    // "I need [X] kg more" wants what is still missing; the "carrying" flavour wants what was handed in.
    if (request.text.includes("[1-32]")) {
      const base = attrNumber(request.player, ATTR_BASE_KG);
      request.text = request.text.replace("[1-32]", String(/more/i.test(request.text) ? Math.max(0, 32 - base) : base));
    }
    if (request.text.includes("[1-20]")) {
      const body = attrNumber(request.player, ATTR_BODY_KG);
      request.text = request.text.replace("[1-20]", String(/more/i.test(request.text) ? Math.max(0, 20 - body) : body));
    }
  }

  function handleChoice(event) {
    if (Talk.endsAt(event)) return;
    const { player, stepId, option } = event;
    if (event.npcId === LAZIM_NPC_ID) {
      // A started player line must not be replaced by the option's (emptied) remaining steps.
      if (handleLazimChoice(player, stepId, String(option ?? "")) === true) event.end = true;
      return;
    }
    if (event.npcId === BONEGUARD2_NPC_ID) {
      const text = String(option ?? "");
      if (text === "Okay, I'll start building." || text === "Of course, I'll help you out.") {
        if (quest.getStage(player) >= STAGE_BONEGUARD1) advanceTo(player, STAGE_WALL_AGREED);
      }
    }
  }

  // Wiki: 50 Crafting and 43 Prayer are not boostable, 45 Firemaking and 39 Magic are
  // boostable, and none of the four is required to start, so Lazim does not refuse the
  // offer over them. Each is gated at the step that needs it: 50 Crafting (real level) to
  // sculpt the sandstone blocks, 45 Firemaking (current level) to investigate a brazier,
  // and the spells and Protect from Melee prayers themselves (39 Magic for Crumble Undead,
  // 43 Prayer for Protect from Melee) through the spellbook and prayer checks.

  function handleLazimChoice(player, stepId, option) {
    if (stepId === "u5ihBN" || stepId === "0uv69v" || stepId === "D9Ee_i" || stepId === "6LjurH") {
      handInSandstone(player, itemForBaseChoice(stepId), true);
      return;
    }
    if (stepId === "teyOME" || stepId === "kAy4qp" || stepId === "0K-Gyp" || stepId === "pQQspU") {
      handInSandstone(player, itemForBodyChoice(stepId), false);
      return;
    }
    if (stepId === "M6XzRN") return takeLimb(player, LEFT_ARM, BIT_LEFT_ARM);
    if (stepId === "arsdof") return takeLimb(player, RIGHT_ARM, BIT_RIGHT_ARM);
    if (stepId === "61YBoM") return takeLimb(player, LEFT_LEG, BIT_LEFT_LEG);
    if (stepId === "osLsmW") return takeLimb(player, RIGHT_LEG, BIT_RIGHT_LEG);

    if (option === START_YES || option === "Okay, I'll get on with it.") {
      if (quest.getStage(player) === STAGE_NOT_STARTED) {
        quest.setStage(player, STAGE_STARTED);
      }
      clearBit(player, BIT_DECLINED);
      return;
    }
    if (option === START_NO && quest.getStage(player) === STAGE_NOT_STARTED) {
      setBit(player, BIT_DECLINED);
      return;
    }
    const headPicks = new Map([
      ["I think it should have your head.", 1],
      ["The head of Lazim, the sculptor", 1],
      ["I'll use Zamorak's head for the statue.", 2],
      ["The head of the god Zamorak", 2],
      ["I'll use Icthlarin's head for the statue.", 3],
      ["The head of the god Icthlarin", 3],
      ["I think it should have a camel's head.", 4],
      ["The head of a camel", 4],
    ]);
    const pick = headPicks.get(option);
    if (pick !== undefined) {
      // The carving menu picks what gets carved; only Lazim's question records the head
      // the player said they would make, which Lazim checks the carving against later.
      if (!option.startsWith("The head of ")) setAttrNumber(player, ATTR_HEAD_CHOICE, pick);
      if (option.startsWith("The head of ")) {
        // Carving from the granite reminder menu: consume the block and make it.
        if (!has(player, GRANITE_5KG) || !has(player, CHISEL)) return;
        // Carved before Lazim asked: the carving is the choice, as on main.
        if (!headChoice(player)) setAttrNumber(player, ATTR_HEAD_CHOICE, pick);
        const said = headChoice(player);
        take(player, GRANITE_5KG, 1);
        if (give(player, HEAD_ITEM_BY_CHOICE.get(pick), 1)) {
          setAttrNumber(player, ATTR_HEAD_MADE, pick);
          advanceTo(player, STAGE_HEAD_MADE);
          return carveHeadFeedback(player, pick, said);
        }
      }
      return;
    }
  }

  function playFeedback(player, { animation, sound }) {
    if (animation !== undefined) player.performAnimation(new Animation(animation));
    if (sound !== undefined) player.getPacketSender().sendSound(sound, 1, 0);
  }

  /** Capture 105537: message, then the player's line, with anim 1248 and sound 1553. */
  function carveHeadFeedback(player, pick, said) {
    player.performAnimation(new Animation(CARVE_HEAD_ANIMATION));
    player.getPacketSender().sendSound(CHISEL_STONE_SOUND, 1, 0);
    const message = CARVE_MESSAGES.get(pick);
    if (message) player.sendMessage(message);
    // Wiki transcript: the matching head gets "There, that looks good."; the camel
    // branch gives the mismatch line. Other mismatches are not in the transcript.
    const line = said === pick ? "There, that looks good."
      : pick === 4 ? "Was it supposed to look like that?" : null;
    if (!line) return false;
    startDialogue(api, player, { npcId: LAZIM_NPC_ID }, [{ player: [line], expression: CHATHEADS.player[line] }]);
    return true;
  }

  function itemForBaseChoice(stepId) {
    return {
      u5ihBN: SANDSTONE_10KG,
      "0uv69v": SANDSTONE_5KG,
      D9Ee_i: SANDSTONE_2KG,
      "6LjurH": SANDSTONE_1KG,
    }[stepId];
  }

  function itemForBodyChoice(stepId) {
    return {
      teyOME: SANDSTONE_10KG,
      kAy4qp: SANDSTONE_5KG,
      "0K-Gyp": SANDSTONE_2KG,
      pQQspU: SANDSTONE_1KG,
    }[stepId];
  }

  /** Whether the player holds this block and Lazim still has use for all of it. */
  function fits(player, itemId, base) {
    const carried = attrNumber(player, base ? ATTR_BASE_KG : ATTR_BODY_KG);
    return has(player, itemId) && carried + SANDSTONE_KG_BY_ITEM.get(itemId) <= (base ? 32 : 20);
  }

  /** Take one offered sandstone block. The whole one comes at the talk's end, with deliverBlock. */
  function handInSandstone(player, itemId, base) {
    if (quest.getStage(player) < STAGE_STARTED) return;
    if (!itemId || !fits(player, itemId, base)) return;
    if (has(player, base ? SANDSTONE_BASE : SANDSTONE_BODY)) return;
    take(player, itemId, 1);
    const key = base ? ATTR_BASE_KG : ATTR_BODY_KG;
    setAttrNumber(player, key, attrNumber(player, key) + SANDSTONE_KG_BY_ITEM.get(itemId));
  }

  /** The block Lazim owes; one who walks off before it comes gets it at the next talk. */
  function deliverBlock(player) {
    const recovery = droppedBlockRecovery(player);
    if (recovery && !give(player, recovery.item, 1)) return false;
    const stage = quest.getStage(player);
    if (stage === STAGE_STARTED && attrNumber(player, ATTR_BASE_KG) >= 32) quest.setStage(player, STAGE_BASE_BLOCK);
    if (stage === STAGE_BASE_PLACED && attrNumber(player, ATTR_BODY_KG) >= 20) quest.setStage(player, STAGE_BODY_BLOCK);
    return true;
  }

  function takeLimb(player, limbId, bit) {
    if (quest.getStage(player) < STAGE_TEMPLE_BRIEFED) return;
    if (hasBit(player, bit) || has(player, limbId) || !carriesChisel(player)) return;
    if (!give(player, limbId, 1)) return;
    setBit(player, bit);
    // Capture 105537: the message and anim 3102 arrive on the menu pick.
    player.sendMessage(`You carefully remove the statue's ${LIMB_NAMES.get(limbId)}. It's very heavy.`);
    player.performAnimation(new Animation(LIMB_REMOVE_ANIMATION));
    player.getPacketSender().sendSound(CHISEL_STONE_SOUND, 1, 0);
    if ((bits(player) & ALL_LIMB_BITS) === ALL_LIMB_BITS) advanceTo(player, STAGE_LIMBS_TAKEN);
  }

  function handleAction(event) {
    const { player, stepId } = event;
    if (!player || !stepId || Talk.endsAt(event)) return;

    const feedback = event.kind === "message" ? MESSAGE_FEEDBACK.get(stepId) : undefined;
    if (feedback) {
      playFeedback(player, feedback);
      if (feedback.box) event.box = { statement: true };
      if (stepId === SIGIL_LOCK_STEP) {
        const door = sigilDoorClicked.get(player);
        event.after = () => unlockSigilDoor(player, door);
      }
      return;
    }
    if (stepId === "HPMCYO") {
      event.handled = true;
      const steps = variantSteps("starting-out-talking-to-lazim-after-creating-a-head");
      if (steps) event.steps = steps;
      return;
    }
    if (stepId === "AdRB_B" && event.npcId === BONEGUARD_NPC_ID) {
      if (!hasBit(player, BIT_BONEGUARD_MET)) {
        setBit(player, BIT_BONEGUARD_MET);
        return;
      }
      player.sendMessage("You need to cast Crumble Undead on the boneguard.");
      return;
    }
    if (stepId === "tAjTwX") {
      // The talk ends here; Akthanakos is talked to afterwards.
      event.handled = true;
      event.end = true;
      if (event.npc) boneguards.freeAkthanakos(player, event.npc);
      return;
    }
    if (stepId === "QK0brG" || stepId === "Uy2MeT") {
      event.handled = true;
      event.end = true;
      askForMore(event, `starting-out-talking-to-lazim-while-holding-sandstone-for-the-${stepId === "QK0brG" ? "base" : "body"}`);
      return;
    }
    if (JOINED_ANSWERS.has(stepId)) {
      event.steps = stepsFrom(variantSteps("middle-floor-of-enakhra-s-temple-talk-to-the-second-boneguard"), JOINED_ANSWERS.get(stepId));
      return;
    }
    if (ENDING_CUTSCENE_ACTIONS.has(stepId)) {
      event.handled = true;
      event.end = true;
      if (!died(player) && quest.getStage(player) >= STAGE_WALL_BUILT && !quest.isComplete(player) && giveCamulet(player)) {
        player.getPacketSender().sendVarbit(VARBIT_ENAKH_QUEST, VARBIT_VALUE_LAST_SCENE);
        doorScenes.play(player, "ending", () => {
          TaskManager.submit(new CountdownTask(player, COMPLETION_DELAY_TICKS, () => finishQuest(player)));
        });
      }
      return;
    }
    if (stepId === PEDESTAL_CUTSCENE_ACTION) {
      event.handled = true;
      event.end = true;
      if (quest.getStage(player) < STAGE_INNER_OPEN || !has(player, HEAD_CAVITY)) return;
      doorScenes.play(player, "pedestal", () => fitPedestalHead(player));
      return;
    }
    if (stepId === "BNC2HB") {
      if (owns(player, CAMULET) || !give(player, CAMULET, 1)) event.end = true;
      else event.box = { items: [CAMULET] }; // 4633
      return;
    }
    if (stepId === STEP_EXAMINES) {
      if (!carriesCamulet(player)) event.end = true;
      event.box = { items: [CAMULET] };
      return;
    }
    if (stepId === STEP_AUGMENTS) {
      if (!augmentCamulet(player)) event.end = true;
      event.box = { items: [CAMULET] };
      return;
    }
    if (LIMB_DOOR_CUTSCENE_ACTIONS.has(stepId)) {
      event.handled = true;
      // The scene says the rest of the transcript's lines itself.
      event.end = true;
      const side = LIMB_DOOR_CUTSCENE_ACTIONS.get(stepId);
      const door = [...LIMB_DOORS.values()].find((entry) => entry.variant === doorScenes.SCENES[side].variant);
      if (quest.getStage(player) < STAGE_IN_TEMPLE || !has(player, door.item)) return;
      doorScenes.play(player, side, () => unlockLimbDoor(player, door));
      return;
    }
  }

  /** The approved head goes on the statue, and the ground opens (545344de, 3424; 7471478c, 4206). */
  function fitStatueHead(player) {
    const head = HEAD_ITEM_BY_CHOICE.get(headMade(player));
    if (quest.getStage(player) !== STAGE_HEAD_MADE || !head || !has(player, head)) return;
    if (!fallScene.play(player, surfaceLazim())) return;
    take(player, head, 1);
    player.setAttribute(ATTR_BITS, bits(player) | BIT_HEAD_PLACED);
  }

  function surfaceLazim() {
    for (const npc of api.getWorld().getNpcs()) if (npc?.getId?.() === LAZIM_STATUE_NPC_ID) return npc;
    return null;
  }

  /** The hole opens in three steps; the statue's varbit carries the step above its stage (12, 20, 28). */
  function showHole(player, step) {
    player.getPacketSender().sendVarbit(VARBIT_FALLEN_STATUE_MULTIVAR, step);
    player.getPacketSender().sendVarbit(VARBIT_STATUE_MULTIVAR, STATUE_WITH_HEAD | step << 3);
  }

  function landInTemple(player) {
    advanceTo(player, STAGE_IN_TEMPLE);
  }

  /** Akthanakos and Enakhra have left for the north. The scroll waits for a chat the player has got into since. */
  function finishQuest(player) {
    if (!player.isRegistered() || quest.getStage(player) < STAGE_WALL_BUILT || quest.isComplete(player)) return;
    if (doorScenes.isPlaying(player)) return; // seen again, and finished by that
    if (chatUp(player) && !died(player)) {
      TaskManager.submit(new CountdownTask(player, 1, () => finishQuest(player)));
      return;
    }
    // One who died in these two ticks has the scene again from Akthanakos.
    if (died(player)) sendQuestVarbit(player);
    else quest.complete(player);
  }

  /** The last scene has its own value of the quest's varbit; one who leaves it early has their stage's again. */
  function sendQuestVarbit(player) {
    player.getPacketSender().sendVarbit(VARBIT_ENAKH_QUEST, questVarbitValue(quest.getStage(player)));
  }

  /** A door's scene, the pedestal's or the last one is over; `seen`: to its last tick. */
  function sceneReleased(player, seen) {
    sendAuxVarbits(player);
    if (!seen) sendQuestVarbit(player);
  }

  /** The end of the pedestal's scene: the hollow keeps the head (545344de, 3949; 7471478c, 4866). */
  function fitPedestalHead(player) {
    if (quest.getStage(player) < STAGE_INNER_OPEN || !has(player, HEAD_CAVITY)) return;
    take(player, HEAD_CAVITY, 1);
    advanceTo(player, STAGE_PEDESTAL_DONE);
    checkGlobes(player);
  }

  // ==========================================================================
  // Item interactions
  // ==========================================================================

  /** 545344de 2912: the pieces, the animation and the sound on the answer's tick. */
  function splitBlock(player, block, pieces) {
    if (!has(player, block) || !has(player, CHISEL)) return;
    const slots = pieces.reduce((total, [, amount]) => total + amount, 0);
    if (player.getInventory().getFreeSlots() < slots - 1) { // chiselling frees the block's own slot
      player.sendMessage("You don't have enough inventory space.");
      return;
    }
    take(player, block, 1);
    for (const [piece, amount] of pieces) player.getInventory().adds(piece, amount);
    playFeedback(player, { animation: CARVE_HEAD_ANIMATION, sound: CHISEL_STONE_SOUND });
  }

  /** Either answer closes the question before it counts, and so does Escape, a walk, a teleport or a death. */
  function splitQuestionClosed({ player }) {
    if (askedToSplit.delete(player)) player.getPacketSender().sendVarbit(VARBIT_BUSY, 0);
  }

  /**
   * For what the player walks to: the click closes the chat that is up, so one there on arrival has opened on the way. It
   * stays, and nothing is used, taken or begun behind it.
   */
  function chatOnArrival(event) {
    if (!chatUp(event.player)) return false;
    event.handled = true;
    return true;
  }

  /** Wiki: sculpting the sandstone blocks needs 50 Crafting, and the level is not boostable. */
  function canSculpt(player) {
    if (player.getSkillManager().getMaxLevel(Skill.CRAFTING) >= 50) return true;
    player.sendMessage("You need a Crafting level of 50 to sculpt this sandstone.");
    return false;
  }

  function handleItemOnItem(event) {
    const { player } = event;
    const a = event.usedItemId;
    const b = event.usedWithItemId;
    const withChisel = a === CHISEL ? b : b === CHISEL ? a : undefined;
    if (withChisel === undefined) return;
    if (withChisel === SANDSTONE_32KG) {
      event.handled = true;
      if (!has(player, SANDSTONE_32KG)) return;
      if (!canSculpt(player)) return;
      take(player, SANDSTONE_32KG, 1);
      if (give(player, SANDSTONE_BASE, 1)) {
        advanceTo(player, STAGE_BASE_MADE);
        startTranscript(api, player, LAZIM_NPC_ID, PAGE, "starting-out-using-chisel-on-the-sandstone-32kg");
      }
      return;
    }
    if (withChisel === SANDSTONE_20KG) {
      event.handled = true;
      if (!has(player, SANDSTONE_20KG)) return;
      if (!canSculpt(player)) return;
      take(player, SANDSTONE_20KG, 1);
      if (give(player, SANDSTONE_BODY, 1)) {
        advanceTo(player, STAGE_BODY_MADE);
        startTranscript(api, player, LAZIM_NPC_ID, PAGE, "starting-out-using-chisel-on-the-sandstone-20kg");
      }
      return;
    }
    const split = SANDSTONE_SPLITS.get(withChisel);
    if (split) {
      event.handled = true;
      if (!has(player, withChisel)) return;
      const stayed = stays(player);
      api.sendMultiChatboxPrompt(player, "Do you want to split this block into smaller pieces?",
        "Yes.", () => { if (stayed()) splitBlock(player, withChisel, split); },
        "No.", () => {});
      player.getPacketSender().sendVarbit(VARBIT_BUSY, 1);
      askedToSplit.add(player);
      return;
    }
    if (withChisel === GRANITE_5KG) {
      event.handled = true;
      if (!has(player, GRANITE_5KG)) return;
      if (has(player, CAMEL_MOULD)) {
        // Middle-floor pedestal mould: chisel the granite to match the recess.
        take(player, GRANITE_5KG, 1);
        take(player, CAMEL_MOULD, 1);
        if (give(player, HEAD_CAVITY, 1)) {
          startTranscript(api, player, LAZIM_NPC_ID, PAGE, "middle-floor-of-enakhra-s-temple-using-chisel-on-granite-5kg-while-holding-the-mould");
        }
        return;
      }
      if (quest.getStage(player) < STAGE_STATUE_CHISELLED) return;
      // Which head to carve (the option branches are dump gaps; the pick sets it).
      startTranscript(api, player, LAZIM_NPC_ID, PAGE, "starting-out-using-chisel-on-the-granite-5kg", stripOptionSteps);
    }
  }

  /** Blank every choice option's body (the dump has no text for those branches). */
  function stripOptionSteps(steps) {
    if (!Array.isArray(steps)) return steps;
    return steps.map((step) => {
      const copy = { ...step };
      if (Array.isArray(copy.options)) {
        copy.options = copy.options.map((option) => ({ ...option, steps: [] }));
      }
      if (Array.isArray(copy.steps)) copy.steps = stripOptionSteps(copy.steps);
      return copy;
    });
  }

  function handleItemOnObject(event) {
    const { player, objectId, itemId } = event;
    const statueId = shownObject(player, objectId);
    const ours = isStatueObject(statueId) || statueId === FLAT_GROUND || FALLEN_STATUE_IDS.has(objectId) || isPedestal(statueId)
      || WALL_IDS.has(objectId) || BRAZIERS_BY_TILE.has(tileKey(event.location));
    if (ours && chatOnArrival(event)) return;
    if (statueId === FLAT_GROUND && itemId === SANDSTONE_BASE) {
      event.handled = true;
      if (quest.getStage(player) < STAGE_BASE_MADE || !has(player, SANDSTONE_BASE)) return;
      take(player, SANDSTONE_BASE, 1);
      playFeedback(player, { animation: PUSH_ANIMATION, sound: ATTACH_SOUND }); // t3982
      advanceTo(player, STAGE_BASE_PLACED);
      return;
    }
    if ((statueId === HEADLESS_STATUE_1 || statueId === HEADLESS_STATUE_2) && itemId === SANDSTONE_BODY) {
      event.handled = true;
      if (quest.getStage(player) < STAGE_BODY_MADE || !has(player, SANDSTONE_BODY)) return;
      take(player, SANDSTONE_BODY, 1);
      playFeedback(player, { animation: PUSH_ANIMATION, sound: ATTACH_SOUND }); // t4098
      advanceTo(player, STAGE_BODY_PLACED);
      return;
    }
    if (isStatueObject(statueId) && isChiselItem(itemId)) {
      event.handled = true;
      if (quest.getStage(player) !== STAGE_BODY_PLACED) return;
      playFeedback(player, { animation: LIMB_REMOVE_ANIMATION, sound: STATUE_CHISEL_SOUND }); // t4107
      advanceTo(player, STAGE_STATUE_CHISELLED);
      return;
    }
    if (isStatueObject(statueId) && ORIGINAL_HEAD_IDS.has(itemId)) {
      event.handled = true;
      if (quest.getStage(player) < STAGE_HEAD_MADE || !has(player, itemId)) return;
      if (headMade(player) !== headChoice(player) || !hasBit(player, BIT_HEAD_TOLD)) {
        startTranscript(api, player, LAZIM_NPC_ID, PAGE, "starting-out-using-the-head-on-the-statue-before-talking-to-lazim");
        return;
      }
      fitStatueHead(player);
      return;
    }
    if (FALLEN_STATUE_IDS.has(objectId) && isChiselItem(itemId)) {
      event.handled = true;
      if (quest.getStage(player) < STAGE_TEMPLE_BRIEFED) return;
      startTranscript(api, player, LAZIM_NPC_ID, PAGE, "bottom-floor-of-enakhra-s-temple-using-chisel-on-the-fallen-statue", stripOptionSteps);
      return;
    }
    if (isPedestal(shownObject(player, objectId))) {
      handlePedestalItem(event);
      return;
    }
    if (WALL_IDS.has(objectId)) {
      handleWallItem(event);
      return;
    }
    const brazier = BRAZIERS_BY_TILE.get(tileKey(event.location));
    if (brazier) {
      event.handled = true;
      const unlitCandle = itemId === CANDLE && brazier.fuel === LIT_CANDLE;
      if ((brazier.fuel !== itemId && !unlitCandle) || !has(player, itemId) || hasBit(player, brazier.bit)) return;
      take(player, itemId, 1);
      lightBrazier(player, brazier, unlitCandle);
    }
  }

  /** The form of a multiloc this player sees. */
  function shownObject(player, objectId) {
    return MULTILOC_IDS.has(objectId) ? api.core.ObjectDefinition.forPlayer(objectId, player)?.id ?? objectId : objectId;
  }

  function isPedestal(objectId) {
    return objectId >= PEDESTAL && objectId <= PEDESTAL_LAST;
  }

  function isStatueObject(objectId) {
    return objectId === HEADLESS_STATUE_1 || objectId === HEADLESS_STATUE_2 || objectId === HEADLESS_STATUE_3;
  }

  function isChiselItem(itemId) {
    if (itemId === CHISEL) return true;
    const definition = api.core.CacheDefinitions?.getItem?.(itemId);
    return PICKAXE_NAMES.test(String(definition?.name ?? ""));
  }

  const carriesChisel = (player) => player.getInventory().getValidItems().some((item) => isChiselItem(item.getId()));

  function handlePedestalItem(event) {
    const { player, itemId } = event;
    if (itemId === SOFT_CLAY) {
      event.handled = true;
      if (!has(player, SOFT_CLAY)) return;
      if (quest.getStage(player) >= STAGE_PEDESTAL_DONE) {
        take(player, SOFT_CLAY, 1);
        give(player, CAMEL_MASK, 1);
        return;
      }
      if (quest.getStage(player) < STAGE_INNER_OPEN) return;
      take(player, SOFT_CLAY, 1);
      if (!give(player, CAMEL_MOULD, 1)) return;
      setBit(player, BIT_MOULD);
      startTranscript(api, player, LAZIM_NPC_ID, PAGE, "middle-floor-of-enakhra-s-temple-using-soft-clay-on-the-pedestal");
      return;
    }
    if (itemId === HEAD_CAVITY) {
      event.handled = true;
      const stage = quest.getStage(player);
      if (stage < STAGE_INNER_OPEN || stage >= STAGE_PEDESTAL_DONE || !has(player, HEAD_CAVITY)) return;
      startTranscript(api, player, LAZIM_NPC_ID, PAGE, "middle-floor-of-enakhra-s-temple-using-the-stone-head-cavity-on-the-pedestal");
      return;
    }
    if (ORIGINAL_HEAD_IDS.has(itemId)) {
      event.handled = true;
      if (quest.getStage(player) < STAGE_INNER_OPEN) return;
      setBit(player, BIT_TRIED_HEAD);
    }
  }

  function handleWallItem(event) {
    const { player, itemId } = event;
    if (quest.getStage(player) >= STAGE_WALL_BUILT) return; // it takes no more stones
    if (itemId === SANDSTONE_5KG) {
      event.handled = true;
      if (quest.getStage(player) < STAGE_WALL_AGREED || !has(player, SANDSTONE_5KG)) return;
      if (hasBit(player, BIT_WALL_PLACED)) return;
      take(player, SANDSTONE_5KG, 1);
      setBit(player, BIT_WALL_PLACED);
      startTranscript(api, player, LAZIM_NPC_ID, PAGE, "middle-floor-of-enakhra-s-temple-using-sandstone-on-the-wall");
      return;
    }
    if (isChiselItem(itemId)) {
      event.handled = true;
      if (quest.getStage(player) < STAGE_WALL_AGREED || !hasBit(player, BIT_WALL_PLACED)) return;
      clearBit(player, BIT_WALL_PLACED);
      const placed = attrNumber(player, ATTR_WALL_TAKEN) + 1;
      setAttrNumber(player, ATTR_WALL_TAKEN, placed);
      startTranscript(api, player, LAZIM_NPC_ID, PAGE, "middle-floor-of-enakhra-s-temple-using-chisel-on-the-wall");
      if (placed >= 3) {
        advanceTo(player, STAGE_WALL_BUILT);
        // 4255 and 5347: Enakhra cries out the tick after.
        const stillThere = aboard(player), notMoved = onTheWay(player);
        TaskManager.submit(new CountdownTask(player, 1, () => {
          if (!player.isRegistered() || !stillThere() || !notMoved() || chatUp(player)) return;
          startTranscript(api, player, ENAKHRA_NPC_ID, PAGE, "middle-floor-of-enakhra-s-temple-finishing-the-wall");
        }));
      }
    }
  }

  function handleItemOnNpc(event) {
    if (event.npcId !== PENTYN_NPC_ID) return;
    const { player, itemId } = event;
    if (chatOnArrival(event) || quest.getStage(player) < STAGE_INNER_OPEN || hasBit(player, BIT_BLOOD)) return;
    event.handled = true;
    const category = foodCategory(itemId);
    const accepted = category === "bread" || category === "pie" || category === "pizza"
      || category === "cake" || category === "potato-topping";
    pentynFood.set(player, { key: category, accepted });
    if (accepted) {
      take(player, itemId, 1);
      setBit(player, BIT_BLOOD);
      checkGlobes(player);
    }
    startTranscript(api, player, PENTYN_NPC_ID, PAGE, "middle-floor-of-enakhra-s-temple-using-food-on-pentyn");
  }

  function foodCategory(itemId) {
    const name = String(api.core.CacheDefinitions?.getItem?.(itemId)?.name ?? "");
    for (const [category, pattern] of FOOD_NAME_PATTERNS) {
      if (pattern.test(name)) return category;
    }
    if (itemId === BREAD) return "bread";
    if (PIZZA_IDS.has(itemId)) return "pizza";
    if (CAKE_IDS.has(itemId)) return "cake";
    if (itemId === ItemIdentifiers.BAKED_POTATO) return "potato";
    if (POTATO_TOPPING_IDS.has(itemId)) return "potato-topping";
    if (itemId === ItemIdentifiers.CABBAGE) return "cabbage";
    if ([1942, 1957, 1982].includes(itemId)) return "vegetable";
    if ([2140, 2142, 315, 325, 333, 379, 329, 361].includes(itemId)) return "meat";
    if ([1865, 1877, 2112, 2114, 2116, 2118, 2120].includes(itemId)) return "gnome";
    if ([2291, 2295, 2299, 2303, 1893, 1895, 1899, 1901].includes(itemId)) return "half-eaten";
    return "other";
  }

  // ==========================================================================
  // Spells, objects and doors
  // ==========================================================================

  function handleSpellOnNpc(event) {
    const { player, npcId, spellId } = event;
    if (!player) return;
    let action = null;
    if (npcId === BONEGUARD_NPC_ID && spellId === CRUMBLE_UNDEAD_SPELL_ID) action = "boneguard";
    if (npcId === FURNACE_GRATE_NPC_ID && WIND_BOLT_OR_HIGHER_SPELL_IDS.has(spellId)) action = "furnace";
    if (npcId === CRUST_OF_ICE_NPC_ID && FIRE_BOLT_OR_HIGHER_SPELL_IDS.has(spellId)) action = "ice";
    if (!action || quest.getStage(player) < STAGE_INNER_OPEN) return;
    if ((action === "boneguard" && boneguards.isBusy(player)) ||
        (action === "furnace" && hasBit(player, BIT_SMOKE)) ||
        (action === "ice" && hasBit(player, BIT_ICE))) return;
    const { npc, spell } = event;
    if (chatOnArrival(event)) return;
    if (!npc || !event.consumeRunes()) return;
    event.handled = true;
    if (!landSpell(player, npc, spell)) return;
    // 545344de, 3971, 4032, 4102 and 7471478c, 4949, 5035, 5088: what the spell does comes with the cast, not the impact.
    if (action === "boneguard") {
      boneguards.crumble(player, npc);
    } else if (action === "furnace") {
      setBit(player, BIT_SMOKE);
      checkGlobes(player);
      startTranscript(api, player, LAZIM_NPC_ID, PAGE, "middle-floor-of-enakhra-s-temple-casting-wind-bolt-blast-wave-or-surge-on-furnace-grate");
    } else {
      setBit(player, BIT_ICE);
      checkGlobes(player);
      startTranscript(api, player, LAZIM_NPC_ID, PAGE, "middle-floor-of-enakhra-s-temple-cast-fire-bolt-blast-wave-or-surge-on-crust-of-ice");
    }
  }

  /** Rolls the cast and sends its impact, or its splash, with it: drawn and heard as the projectile ends (4096 and 4101). */
  function landSpell(player, npc, spell) {
    const { AccuracyFormulasDpsCalc, CombatType, MagicCombatMethod, Sound, Sounds } = api.core;
    const combat = player.getCombat();
    const previousSpell = combat.getCastSpell();
    combat.setCastSpell(spell);
    let accurate;
    try {
      accurate = AccuracyFormulasDpsCalc.rollAccuracy(player, npc, CombatType.MAGIC);
    } finally {
      combat.setCastSpell(previousSpell);
    }
    const delay = spell.castProjectile(player, npc)?.getTiming().endCycleOffset ?? 0;
    const graphic = accurate ? spell.endGraphic() : MagicCombatMethod.SPLASH_GRAPHIC;
    if (graphic) npc.performGraphic(graphic.withDelay(delay));
    const sound = accurate ? MagicCombatMethod.impactSoundFor(spell) : Sound.SPELL_FAIL_SPLASH;
    if (sound) {
      const at = npc.getLocation();
      Sounds.playAreaSound({
        soundId: sound.getId(), source: npc, x: at.getX(), y: at.getY(), level: at.getZ(), loops: sound.getLoopType(), delay,
        radius: MagicCombatMethod.IMPACT_SOUND_RADIUS,
      });
    }
    return accurate;
  }

  function lightBrazier(player, brazier, unlitCandle) {
    brazierContext.set(player, brazier);
    setBit(player, brazier.bit);
    if ((bits(player) & BIT_BRAZIERS) === BIT_BRAZIERS) {
      setBit(player, BIT_SHADOW);
      checkGlobes(player);
    }
    if (unlitCandle) {
      // t4995; the Wiki's line is the lit candle's.
      playFeedback(player, BRAZIER_LIT);
      player.sendMessage("You place the candle in the brazier, and carefully light it.");
      return;
    }
    startTranscript(api, player, LAZIM_NPC_ID, PAGE, "middle-floor-of-enakhra-s-temple-using-items-on-braziers");
  }

  function checkGlobes(player) {
    if (quest.getStage(player) < STAGE_PEDESTAL_DONE) return;
    if ((bits(player) & BIT_GLOBES) !== BIT_GLOBES) return;
    advanceTo(player, STAGE_ELEMENTS_DONE);
  }

  function takeSigil(event) {
    const sigil = SIGIL_PEDESTALS.get(event.objectId);
    if (sigil === undefined || chatOnArrival(event)) return;
    event.handled = true;
    const { player } = event;
    if (quest.getStage(player) < STAGE_IN_TEMPLE || has(player, sigil)) return;
    const door = [...INNER_DOORS.values()].find((entry) => entry.sigil === sigil);
    if (door && hasBit(player, door.bit)) {
      // rsprox.net 3021 (rev 231) t926: the pedestal refuses a second sigil once its door is unlocked.
      player.sendMessage(`You've already unlocked the ${SIGIL_DOOR_LETTERS.get(sigil)} door; you don't need another sigil.`);
      return;
    }
    if (!give(player, sigil, 1)) return;
    startTranscript(api, player, LAZIM_NPC_ID, PAGE, "bottom-floor-of-enakhra-s-temple-take-sigil-from-pedestal");
  }

  function takeRubble(event) {
    if (!RUBBLE.has(shownObject(event.player, event.objectId)) || chatOnArrival(event)) return;
    event.handled = true;
    const { player } = event;
    if (quest.getStage(player) < STAGE_WALL_AGREED) return;
    if (attrNumber(player, ATTR_RUBBLE_TAKEN) >= RUBBLE_STONES || takingRubble.has(player)) return;
    if (player.getInventory().getFreeSlots() <= 0) {
      give(player, SANDSTONE_5KG, 1); // says there is no room
      return;
    }
    // t5263: the animation; t5264: the stone.
    playFeedback(player, { animation: PICK_UP_ANIMATION });
    player.getPacketSender().sendVarbit(VARBIT_BUSY, 1);
    takingRubble.add(player);
    const stillThere = aboard(player), notMoved = onTheWay(player);
    TaskManager.submit(new CountdownTask(player, 1, () => {
      takingRubble.delete(player);
      if (!player.isRegistered()) return;
      // Busy belongs to a teleport cast, or a screen opened, since the click: each ends it itself, but for the teleports
      // that never send it.
      if (player.isTeleportingReturn()) busyUntilLanding.add(player);
      else if (!player.getPacketSender().isBusyModal()) player.getPacketSender().sendVarbit(VARBIT_BUSY, 0);
      if (taken(player) || !stillThere() || !notMoved()) return;
      if (chatUp(player)) { // another chat: the stone stays
        player.performAnimation(new Animation(-1));
        return;
      }
      const stones = attrNumber(player, ATTR_RUBBLE_TAKEN) + 1;
      if (stones > RUBBLE_STONES || !give(player, SANDSTONE_5KG, 1)) return;
      setAttrNumber(player, ATTR_RUBBLE_TAKEN, stones);
      if (stones === RUBBLE_STONES) player.sendMessage("You take the last block from the rubble."); // rsprox.net 3021, 3406
    }));
  }

  function rubbleTeleportLanded({ player }) {
    if (busyUntilLanding.delete(player)) player.getPacketSender().sendVarbit(VARBIT_BUSY, 0);
  }

  function investigateBrazier(event) {
    const brazier = BRAZIERS_BY_TILE.get(tileKey(event.location));
    if (!brazier || chatOnArrival(event)) return;
    event.handled = true;
    const { player } = event;
    // Wiki: the 45 Firemaking needed to see what a brazier took is boostable, so the
    // current level counts (adding items to guess stays ungated, as live has it).
    if (player.getSkillManager().getCurrentLevel(Skill.FIREMAKING) < 45) return;
    brazierContext.set(player, brazier);
    startTranscript(api, player, LAZIM_NPC_ID, PAGE, "middle-floor-of-enakhra-s-temple-investigating-braziers");
  }

  function passBarrier(event) {
    if (event.objectId !== MAGIC_BARRIER || chatOnArrival(event)) return;
    event.handled = true;
    const { player } = event;
    if (quest.getStage(player) < STAGE_ELEMENTS_DONE) {
      player.sendMessage("The barrier repels you.");
      return;
    }
    const side = Math.sign(BARRIER_Y - player.getLocation().getY());
    if (Math.abs(player.getLocation().getX() - BARRIER_X) > 1 || side === 0) return;
    if (!player.getMovementQueue().getMobility().canMove()) return;
    playFeedback(player, { sound: BARRIER_SOUND });
    startTranscript(api, player, LAZIM_NPC_ID, PAGE, "middle-floor-of-enakhra-s-temple-pass-through-magic-barrier");
    crossBarrier(player, side);
  }

  /**
   * t5050: from (3104,9318) to (3104,9320) in the message's tick, drawn at walk speed whatever the
   * run setting. Two steps in one tick, sent as Doors.plugin.js carryAcrossDiagonal sends them.
   * Ours: the side panels (3103 and 3105, no recording) cross in their own column.
   */
  function crossBarrier(player, side) {
    const queue = player.getMovementQueue();
    const direction = Direction.fromDeltas(0, side);
    const x = player.getLocation().getX();
    const { z } = PEDESTAL_TILE;
    queue.reset();
    player.setLocation(new Location(x, BARRIER_Y, z));
    player.setWalkingDirection(direction);
    player.setLocation(new Location(x, BARRIER_Y + side, z));
    player.setRunningDirection(direction);
    queue.handleRegionChange();
    player.setTemporaryMovementType(1);
  }

  /** Climb a temple sand pile: it unlocks that tunnel's surface entrance. */
  function climbSandPile(event) {
    const entrance = SAND_PILE_EXITS.get(tileKey(event.location));
    if (!entrance || chatOnArrival(event)) return;
    event.handled = true;
    const { player } = event;
    if (quest.getStage(player) < STAGE_IN_TEMPLE) return;
    unlockEntrance(player, entrance);
    player.moveTo(new Location(
      entrance.surfaceLanding.x,
      entrance.surfaceLanding.y,
      entrance.surfaceLanding.z,
    ));
  }

  /** Climb down a secret entrance back into the tunnel it belongs to. */
  function enterTemple(event) {
    if (!SECRET_ENTRANCE_IDS.has(event.objectId)) return;
    const { player } = event;
    const surface = tileKey(event.location);
    const entrance = SECRET_ENTRANCES.find((entry) => tileKey(entry.surface) === surface);
    if (quest.getStage(player) < STAGE_IN_TEMPLE
      || !entrance
      || (entrances(player) & ENTRANCE_BITS[entrance.key]) === 0) {
      event.handled = true;
      return;
    }
    // Unlocked: LocTeleports' captured 11045-11048 row plays the climb-down
    // animation/timing and lands on the recorded tunnel tile. Returning false
    // tells the named-object wrapper not to claim the click.
    return false;
  }

  /**
   * The four temple ladders (11041 up, 11042 down, 11043/11044 stone) sit next
   * to their room's sand pile; using one unlocks that room's surface entrance.
   */
  function handleLadderClimb(event) {
    const { player, object } = event;
    if (!player || !object) return;
    if (quest.getStage(player) < STAGE_IN_TEMPLE) return;
    const tile = tileKey(object.getLocation?.());
    const entrance = SECRET_ENTRANCES.find((entry) => entry.ladder === tile);
    if (!entrance) return;
    unlockEntrance(player, entrance);
  }

  function doorStateKey(closedId, location) {
    return `${closedId}:${location.getX()},${location.getY()},${location.getZ()}`;
  }

  /** The swing pose the generic Doors plugin gives a closed single leaf (type 9 differs). */
  function openLeafPose(object) {
    const at = object.getLocation();
    const type = Number(object.getType?.() ?? object.type ?? 0);
    const rotation = Number(object.getFace?.() ?? object.face ?? 0) & 3;
    const face = (rotation + 1) & 3;
    const offsetIndex = type === 9 ? face : rotation;
    const [dx, dy] = DOOR_OPEN_OFFSETS[offsetIndex] ?? [0, 0];
    return {
      location: new Location(at.getX() + dx, at.getY() + dy, at.getZ()),
      type,
      face,
    };
  }

  /**
   * Opens one quest door for this player alone: hides the shared closed map
   * leaf from them and registers the actionless open leaf as an owner-only
   * object (the same player-local layer RegionManager uses for collision).
   * Bystanders keep the shared closed door and its clipping. The click walks
   * the player one step through it, and it is shut again two ticks later
   * (545344de 3627, 3707, 3785 and 3884; 7471478c 4501, 4592, 4688 and 4739).
   */
  function openDoorForPlayer(player, object, closedId, { openId, sound = TEMPLE_DOOR_SOUND }) {
    if (!object) return;
    const baseLocation = object.getLocation().clone();
    let states = playerDoorStates.get(player);
    if (!states) {
      states = new Map();
      playerDoorStates.set(player, states);
    }
    const key = doorStateKey(closedId, baseLocation);
    if (states.has(key)) return;
    if (!player.getMovementQueue().getMobility().canMove()) return;
    if (!ObjectManager.hideMapObjectFor(player, closedId, baseLocation.clone())) return;
    const pose = openLeafPose(object);
    const openObject = new GameObject(openId, pose.location, pose.type, pose.face, null).setOwner(player);
    ObjectManager.register(openObject, true);
    player.getPacketSender().sendSound(sound, 1, 0);
    stepThroughDoor(player, baseLocation, pose.location);
    const state = { key, closedId, baseLocation, openObject };
    states.set(key, state);
    TaskManager.submit(new CountdownTask(state, DOOR_OPEN_TICKS, () => {
      closeDoorForPlayer(player, state, false);
    }));
  }

  /** One step at walk speed, whatever the run setting, between the door's tile and the one its open leaf stands on. */
  function stepThroughDoor(player, doorTile, beyond) {
    const at = player.getLocation();
    const to = at.equals(doorTile) ? beyond : at.equals(beyond) ? doorTile : null;
    if (!to) return; // the tiles beside every one of these doors are rock
    const queue = player.getMovementQueue();
    queue.reset();
    player.setLocation(to.clone());
    player.setWalkingDirection(Direction.fromDeltas(to.getX() - at.getX(), to.getY() - at.getY()));
    queue.handleRegionChange();
    player.setTemporaryMovementType(1);
  }

  function closeDoorForPlayer(player, state, logout = false) {
    const states = playerDoorStates.get(player);
    if (!states || states.get(state.key) !== state) return;
    states.delete(state.key);
    if (states.size === 0) playerDoorStates.delete(player);
    TaskManager.cancelTasks(state);
    if (state.openObject?.isRegistered?.() !== false) {
      ObjectManager.deregister(state.openObject, true);
    }
    ObjectManager.showMapObjectFor(player, state.closedId, state.baseLocation.clone());
  }

  function closeAllDoorsForPlayer(player, logout = false) {
    const states = playerDoorStates.get(player);
    if (!states) return;
    for (const state of [...states.values()]) closeDoorForPlayer(player, state, logout);
  }

  function messageFirst(steps) {
    return [...steps.filter((step) => step.type === "message"), ...steps.filter((step) => step.type !== "message")];
  }

  /** The end of a limb door's scene: the lock keeps the limb. */
  function unlockLimbDoor(player, door) {
    if (hasBit(player, door.bit) || !has(player, door.item)) return;
    take(player, door.item, 1);
    setBit(player, door.bit);
    if ((bits(player) & BIT_LIMB_DOOR_BITS) === BIT_LIMB_DOOR_BITS) advanceTo(player, STAGE_DOORS_OPEN);
  }

  /** The sigil's box is continued: the lock keeps the sigil (rsprox 243/923317, 2049-2053; 241/911550, 3287-3362). */
  function unlockSigilDoor(player, door) {
    if (!door || hasBit(player, door.bit) || !has(player, door.sigil)) return;
    take(player, door.sigil, 1);
    setBit(player, door.bit);
    advanceTo(player, STAGE_INNER_OPEN);
  }

  function handleDoorToggle(request) {
    const { player, objectId, object } = request;
    if (!player || !object) return;
    const limbDoor = LIMB_DOORS.get(objectId);
    if ((limbDoor || INNER_DOORS.has(objectId)) && chatOnArrival(request)) return;
    if (limbDoor) {
      request.handled = true;
      if (quest.getStage(player) < STAGE_IN_TEMPLE) return;
      if (hasBit(player, limbDoor.bit)) {
        openDoorForPlayer(player, object, objectId, limbDoor);
        return;
      }
      if (!has(player, limbDoor.item)) {
        player.sendMessage("The door has an odd-shaped lock. It looks like it needs a large stone limb.");
        return;
      }
      // The limb is taken and the lock set as the scene ends (rsprox 243/923317, 1792, 1874, 1955 and 2021).
      // t4463: the lock's line and the headache come on the same tick.
      // The door stays shut: the player clicks it again after the scene (rsprox 243/923317, 1796, 1878 and 1959).
      startTranscript(api, player, LAZIM_NPC_ID, PAGE, limbDoor.variant, messageFirst);
      return;
    }
    const innerDoor = INNER_DOORS.get(objectId);
    if (innerDoor === undefined) return;
    request.handled = true;
    if (quest.getStage(player) < STAGE_DOORS_OPEN) return;
    if (hasBit(player, innerDoor.bit)) {
      openDoorForPlayer(player, object, objectId, innerDoor);
      return;
    }
    if (!has(player, innerDoor.sigil)) {
      player.sendMessage("The door has no handle or keyhole. It looks like it needs a sigil.");
      return;
    }
    sigilDoorClicked.set(player, innerDoor);
    // As with the limbs, the door stays shut until it is clicked again (rsprox 243/923317, 2062, 2106 and 2306).
    startTranscript(api, player, LAZIM_NPC_ID, PAGE, "bottom-floor-of-enakhra-s-temple-placing-sigil-in-the-door");
  }

  // ==========================================================================
  // World state
  // ==========================================================================

  /** Five single big bones at the boneguard's tile, the player's: seen by all after 100 ticks, gone after 200 (545344de 4107, 7471478c 5093). */
  function dropFreedSpiritBones(player) {
    const at = new Location(BONEGUARD1_TILE.x, BONEGUARD1_TILE.y, BONEGUARD1_TILE.z);
    for (let i = 0; i < FREED_SPIRIT_BONES; i++) {
      api.getItemOnGroundManager().registerLocation(player, new Item(BIG_BONES, 1), at, player.getPrivateArea(), { despawnDelay: SPIRIT_BONES_TICKS });
    }
  }

  function freeSpirit(player) {
    advanceTo(player, STAGE_BONEGUARD1);
    dropFreedSpiritBones(player);
  }

  function winBoneguard(player) {
    if (quest.getStage(player) >= STAGE_BONEGUARD1) advanceTo(player, STAGE_WALL_AGREED);
  }

  function freeAkthanakos(player) {
    setBit(player, BIT_AKTHANAKOS_FREED);
  }

  function handleLogin({ player }) {
    // The head is fitted and the fall was not seen to its end.
    if (hasBit(player, BIT_HEAD_PLACED) && quest.getStage(player) < STAGE_IN_TEMPLE) fallScene.wakeUp(player);
    sendAuxVarbits(player);
    refreshQuestList(player);
  }

  function cleanupPlayerTemple({ player }) {
    doorScenes.loggedOut(player);
    fallScene.loggedOut(player);
    closeAllDoorsForPlayer(player, true);
    boneguards.loggedOut(player);
  }

  /** 5709: the coins go, the charges are unlimited and both sounds play as the box shows. */
  function augmentCamulet(player) {
    if (attrNumber(player, ATTR_CAMULET_UNLIMITED) > 0 || !carriesCamulet(player) || !has(player, COINS, UNLIMITED_PRICE)) return false;
    take(player, COINS, UNLIMITED_PRICE);
    setAttrNumber(player, ATTR_CAMULET_UNLIMITED, 1); // sends the charges too
    player.getPacketSender().sendSoundEffect(UNLIMITED_SOUND, 1, 0);
    player.getPacketSender().sendSoundEffect(UNLIMITED_CHIME, 1, 10);
    return true;
  }

  /** Akthanakos gives it as his talk ends, before the last scene (545344de, 4304; 7471478c, 5403). */
  function giveCamulet(player) {
    if (!owns(player, CAMULET) && !give(player, CAMULET, 1)) return false;
    sendAuxVarbits(player);
    return true;
  }

  function grantReward(player) {
    giveCamulet(player); // a quest completed without its last scene
    player.getSkillManager().addExperiences(Skill.CRAFTING, 7000);
    player.getSkillManager().addExperiences(Skill.MINING, 7000);
    player.getSkillManager().addExperiences(Skill.FIREMAKING, 7000);
    player.getSkillManager().addExperiences(Skill.MAGIC, 7000);
  }

  // ==========================================================================
  // Registration
  // ==========================================================================

  /** Internal stage -> native milestone Quest Helper expects in varbit 1560. */
  function questVarbitValue(stage) {
    if (stage >= STAGE_COMPLETE) return COMPLETE_VARBIT_VALUE;
    if (stage >= STAGE_WALL_AGREED) return VARBIT_VALUE_WALL;
    if (stage >= STAGE_BONEGUARD1) return VARBIT_VALUE_BONEGUARD2;
    if (stage >= STAGE_ELEMENTS_DONE) return VARBIT_VALUE_TOP_FLOOR;
    if (stage >= STAGE_PEDESTAL_DONE) return VARBIT_VALUE_PUZZLES;
    if (stage >= STAGE_IN_TEMPLE) return VARBIT_VALUE_GROUND_FLOOR;
    if (stage >= STAGE_STARTED) return VARBIT_VALUE_STATUE;
    return 0;
  }

  quest = registerQuest(api, {
    key: "enakhras_lament",
    name: "Enakhra's Lament",
    varpId: VARP_ENAKH,
    varbitId: VARBIT_ENAKH_QUEST,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    varbitValue: questVarbitValue,
    questPoints: 2,
    xpRewards: [
      { skillId: Skill.CRAFTING.getIndex(), amount: 7000, label: "Crafting" },
      { skillId: Skill.MINING.getIndex(), amount: 7000, label: "Mining" },
      { skillId: Skill.FIREMAKING.getIndex(), amount: 7000, label: "Firemaking" },
      { skillId: Skill.MAGIC.getIndex(), amount: 7000, label: "Magic" },
    ],
    scrollItemId: CAMULET,
    // The scroll as recorded (545344de, 4366; 7471478c, 5465).
    rewardText: ["2 Quest Points", "7,000 Crafting XP", "7,000 Magic XP", "7,000 Mining XP", "7,000 Firemaking XP", "A Camulet"],
    scrollItemZoom: 400,
    scrollItemPosition: [77, 128],
    completionJingleId: COMPLETION_JINGLE,
    completionJingleLengthMs: 6325,
    buildJournal,
    onReward: grantReward,
  });

  api.persistAttribute(ATTR_BITS);
  api.persistAttribute(ATTR_BASE_KG);
  api.persistAttribute(ATTR_BODY_KG);
  api.persistAttribute(ATTR_HEAD_CHOICE);
  api.persistAttribute(ATTR_HEAD_MADE);
  api.persistAttribute(ATTR_WALL_TAKEN);
  api.persistAttribute(ATTR_RUBBLE_TAKEN, 0);
  api.persistAttribute(ATTR_HEAD_HANDED, 0);
  api.persistAttribute(ATTR_BODY_TOLD, 0);
  api.persistAttribute(ATTR_POST_QUEST, 0);
  api.persistAttribute(ATTR_BONEGUARD_HEARD, 0);
  api.persistAttribute(ATTR_CAMULET_UNLIMITED);
  api.persistAttribute(ATTR_ENTRANCES, 0);
  api.registerArea(new EastEntranceArea([eastApproach]));
  api.registerArea(createDarkRoom(api, {
    bounds: [DARK_ROOM],
    braziersLit: (player) => BRAZIER_BITS.filter((bit) => hasBit(player, bit)).length,
  }));

  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(cleanupPlayerTemple);
  api.onCustomEvent("quest:stage-changed", sendAuxOnStageChanged);
  api.onCustomEvent("player:bootstrap-complete", sendAuxOnBootstrap);
  api.onCustomEvent("ladders:climb", handleLadderClimb);
  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:line", handleDialogueLine);
  api.onCustomEvent("npc-dialogue:line", animateHead);
  api.onCustomEvent("npc-dialogue:menu", askToStart);
  api.onCustomEvent("npc-dialogue:line", handleBoneguardLine);
  api.onCustomEvent("npc-dialogue:line", Talk.holdLine);
  api.onCustomEvent("npc-dialogue:menu", Talk.holdMenu);
  api.onCustomEvent("npc-dialogue:choice", handleChoice);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:action", Talk.holdBox);
  api.onCustomEvent("door:toggle", handleDoorToggle);
  api.onItemOnItem(handleItemOnItem);
  api.onCustomEvent("interface:closed", splitQuestionClosed);
  api.onCustomEvent("teleport:landed", rubbleTeleportLanded);
  api.onItemOnObject(handleItemOnObject);
  api.onItemOnNpc(handleItemOnNpc);
  api.onSpellOnNpc(handleSpellOnNpc);
  api.onNpcInteraction("Lazim", { "Talk-to": talkToLazim });
  api.onNpcInteraction("Pile of bones", { "Climb-over": boneguards.climbOver });
  api.onObjectInteraction("Pedestal", { "Take-sigil": takeSigil });
  api.onObjectInteraction("Rubble", { "Take-rock": takeRubble });
  api.onObjectInteraction("Brazier", { Investigate: investigateBrazier });
  api.onObjectInteraction("Magic barrier", { "Pass-through": passBarrier });
  api.onObjectInteraction("Sand pile", { Climb: climbSandPile });
  api.onObjectInteraction("Secret entrance", { "Climb-down": enterTemple });
};
