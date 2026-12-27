/**
 * Horror from the Deep (members).
 *
 * Words come from the "Horror from the Deep" transcript page; this plugin supplies
 * the variant selector for Larrissa (4425/4426), Jossik (4423/4424) and Gunnjorn
 * (2153), the prose-condition answers (bookcase space), the start hook, the bridge
 * plank hand-in, the lighthouse door/key, the strange-wall rune/sword/arrow
 * offerings, the lighting-mechanism repairs, and the dagannoth -> dagannoth mother
 * boss progression that completes the quest.
 *
 * Stages (varbit 34, bits 0-10 of varp 351 "deephorror"), as capture HorrorFromTheDeep (rev 243)
 * sets them: 1 started, 2 Larrissa has heard about the key (with the bridge fixed), 3 Larrissa
 * spoken to inside, 4 lighthouse repaired, 5 dagannoth defeated, 10 complete. Cache quest DB
 * row 74 column 19 requires 10, and script 4024 case 74 reads varbit 34. Progress beyond the
 * stage (bridge halves, key, door, tar/glass/light, wall offerings) lives in the persisted
 * "quest.horror_from_the_deep.flags" bitmask.
 *
 * While the quest runs (stages 2-9) the lighthouse is the cache's copy of it a map square west
 * and north (2445,4596 is the copy's doorway), and the strange-wall room and the cave are the
 * copy at 2513-2516,4627 where Jossik (4424) sits. Live builds an instance of those chunks; the
 * capture's de-instanced tiles are the copies' own, so the plugin moves the player between them:
 * the front door into the lighthouse copy, the copy's ground-floor ladder down to the cave
 * copy, its ladder back up, and the real top floor's staircase (where the repair leaves the
 * player) back down into the copy. Once complete, the real lighthouse and basement are used.
 *
 * The mother cycles through its six weaknesses: first 28 ticks after she lands, then every
 * 30 (capture ticks 1592-2190). Damage is gated against the current phase. Her attacks are in
 * ../horrorfromthedeep/Mother.HorrorFromTheDeep.js.
 * Gaps: the salvaged-prayerbook screen and the post-quest bookcase are not simulated. After the
 * casket exchange, his talk opens the Lighthouse Store. Sword and arrow wall offerings are
 * matched by item name rather than the cache weapon category.
 */
module.exports = function registerHorrorFromTheDeepQuest(api) {
  const {
    Skill,
    ItemIdentifiers,
    NpcIdentifiers,
    ObjectIdentifiers,
    ItemDefinition,
    Location,
  } = api.core;
  const { registerQuest, refreshQuestList } = require("../QuestRuntime");
  const createTalks = require("../horrorfromthedeep/Talk.HorrorFromTheDeep");
  const { ownsAnywhere } = require("../OwnedItems.Quests");
  const { taken } = require("../../world/Landing");
  const { setRecordedHead } = require("../horrorfromthedeep/Chatheads.HorrorFromTheDeep");
  const { motherCombat } = require("../horrorfromthedeep/Mother.HorrorFromTheDeep");

  const LARRISSA_NPC_IDS = new Set([NpcIdentifiers.LARRISSA, NpcIdentifiers.LARRISSA_2]);
  const JOSSIK_DUNGEON_ID = NpcIdentifiers.JOSSIK_2; // 4424, seated in the cave during the quest
  const JOSSIK_NPC_IDS = new Set([NpcIdentifiers.JOSSIK, JOSSIK_DUNGEON_ID]);
  const GUNNJORN_NPC_ID = NpcIdentifiers.GUNNJORN;
  // Capture HorrorFromTheDeep ticks 922-930 and 1403-1411: the dagannoth appears as horror_dagannoth_jr1
  // (976), is jr2 (977) 2 ticks later, jr3 (978) at 4 and jr4 (979), the one that fights, at 6.
  const DAGANNOTH_JR_SPAWN_ID = NpcIdentifiers.DAGANNOTH_8; // 976
  const DAGANNOTH_JR_ID = NpcIdentifiers.DAGANNOTH_11; // 979, walkable level-100 Dagannoth
  const DAGANNOTH_JR_FORMS = new Map([
    [2, NpcIdentifiers.DAGANNOTH_9], // 977
    [4, NpcIdentifiers.DAGANNOTH_10], // 978
    [6, DAGANNOTH_JR_ID],
  ]);
  // Where it rises, from six recorded scenes (rsprox captures, rev 243, the player on 2517,4633 each time):
  // local 1002632 ticks 922 and 1403 and 1003149 tick 1514 on 2509,4637, where it stays until it lands;
  // 1002955 tick 14631 on 2506,4643 and 1003193 tick 4063 on 2507,4646, where it walks three tiles east,
  // ashore, on ticks 3, 4 and 6; so it does from 2508,4636 (rsprox.com bddf481588aa420ea6249abd7f2f843b ticks
  // 2037-2045). Ours: which of the four it takes is an even pick.
  const DAGANNOTH_JR_EMERGENCES = [
    { x: 2509, y: 4637, z: 0, walks: false },
    { x: 2506, y: 4643, z: 0, walks: true },
    { x: 2507, y: 4646, z: 0, walks: true },
    { x: 2508, y: 4636, z: 0, walks: true },
  ];
  const DAGANNOTH_JR_WALK_TICKS = new Set([3, 4, 6]);
  const DAGANNOTH_JR_ARRIVAL_TICKS = 8;
  const IGNORE_CLIPPING_FLAG = "movement:ignore-clipping"; // MovementQueue.IGNORE_CLIPPING_FLAG
  // The camera moves over the cave, the mother rises a tick later and lands 8 ticks after that, on 2517,4653 (local
  // 1002632 tick 1592) or 2516,4643 (bddf4815 tick 2166). Three more recordings have her land out of the player's view.
  // Ours: which of the two is an even pick.
  const MOTHER_LANDINGS = [{ x: 2517, y: 4653, z: 0 }, { x: 2516, y: 4643, z: 0 }];
  const MOTHER_RISE_TICK = 1;
  const MOTHER_ARRIVAL_TICKS = MOTHER_RISE_TICK + 8;
  // Before that she climbs out of the water in front of the camera (#7645): she rises on 2506,4642 as
  // horror_dagganoth_aira (980) and walks a tile east with each new form, airb (981) at 2 ticks, airc (982) at
  // 4 and white (983) at 6 (rsprox captures, rev 243: local 1002955 ticks 14759-14767, 1003149 ticks 1639-1647).
  const MOTHER_EMERGE_TILE = { x: 2506, y: 4642, z: 0 };
  const MOTHER_EMERGE_FORMS = new Map([
    [0, NpcIdentifiers.DAGANNOTH_MOTHER], // 980
    [2, NpcIdentifiers.DAGANNOTH_MOTHER_2], // 981
    [4, NpcIdentifiers.DAGANNOTH_MOTHER_3], // 982
    [6, NpcIdentifiers.DAGANNOTH_MOTHER_4], // 983, white
  ]);
  const MOTHER_WALK_TICKS = new Set([2, 4, 6]);
  const DAGANNOTH_ARRIVAL_SOUND = 1618; // dagganoth_chitters
  // Tick 1584: dagganoth_chitters from 2506,4642 as her scene starts; tick 1620 on: dagganoth_changes
  // from her tile on every colour change. Both are area sounds of radius 10.
  const MOTHER_SCENE_SOUND = { id: 1618, x: 2506, y: 4642 };
  const MOTHER_CHANGE_SOUND = 1617;
  const AREA_SOUND_RADIUS = 10;
  // Varbit busy: 1 from the last chat box of each scene until its boss arrives (ticks 921-930, 1583-1592).
  const BUSY_VARBIT = 12393;
  const CAMERA_RATES = { rate: 50, rate2: 10 };
  const MOTHER_FIRST_PHASE_TICKS = 28;
  const MOTHER_PHASE_TICKS = 30;
  /** Both bosses get a hitpoint back every 20 ticks (rsprox.com 5d4fad13f5f447e281cab63cdba12507 ticks 14652-14732,
   * bddf481588aa420ea6249abd7f2f843b ticks 2199-2519; the Wiki says so of the first). */
  const BOSS_REGEN_TICKS = 20;
  /** Wiki (Dagannoth (Horror from the Deep)): "a 10-minute despawn timer where if not killed within that time, it will vanish". */
  const DAGANNOTH_JR_STAYS_TICKS = 1000;
  // Capture ticks 1592-2190: the forms she cycles through (horror_dagganoth_air 983 ... ranged 987).
  // Spell IDs below are CombatSpell.spellId() values.
  // Overheads: Transcript:Horror_from_the_Deep, "When dagannoth mother changes to <colour>", and three rsprox.com
  // recordings; the red one's six k's are theirs (5d4fad13f5f447e281cab63cdba12507 tick 14885), the Wiki has five.
  const MOTHER_PHASES = [
    { colour: "white", weakness: "air", npcId: NpcIdentifiers.DAGANNOTH_MOTHER_4, overhead: "Tktktktktktkt" },
    { colour: "blue", weakness: "water", npcId: NpcIdentifiers.DAGANNOTH_MOTHER_5, overhead: "Krrrrrrk" },
    { colour: "orange", weakness: "melee", npcId: NpcIdentifiers.DAGANNOTH_MOTHER_9, overhead: "Chkhkhkhkhk" },
    { colour: "brown", weakness: "earth", npcId: NpcIdentifiers.DAGANNOTH_MOTHER_7, overhead: "Krrrrrrssssssss" },
    { colour: "red", weakness: "fire", npcId: NpcIdentifiers.DAGANNOTH_MOTHER_6, overhead: "Sssssrrrkkkkkk" },
    { colour: "green", weakness: "ranged", npcId: NpcIdentifiers.DAGANNOTH_MOTHER_8, overhead: "Krkrkrkrkrkrkrkr" },
  ];
  const DAGANNOTH_MOTHER_ID = MOTHER_PHASES[0].npcId; // 983, as she appears
  const MOTHER_IDS = new Set(MOTHER_PHASES.map((phase) => phase.npcId));
  const ELEMENTAL_SPELLS = new Map([
    [1152, "air"], [1160, "air"], [1172, "air"], [1183, "air"], [21876, "air"],
    [1154, "water"], [1163, "water"], [1175, "water"], [1185, "water"], [21877, "water"],
    [1156, "earth"], [1166, "earth"], [1177, "earth"], [1188, "earth"], [21878, "earth"],
    [1158, "fire"], [1169, "fire"], [1181, "fire"], [1189, "fire"], [21879, "fire"],
  ]);

  const LIGHTHOUSE_DOOR_ID = ObjectIdentifiers.DOORWAY_6; // 4577
  const LIGHTHOUSE_DOOR_TILE = { x: 2509, y: 3636, z: 0 };
  const COPY_DOOR_TILE = { x: 2445, y: 4596, z: 0 };
  const BOOKCASE_ID = ObjectIdentifiers.BOOKCASE_15; // 4617
  const BRIDGE_IDS = new Set([ObjectIdentifiers.BROKEN_BRIDGE, ObjectIdentifiers.BROKEN_BRIDGE_2]);
  const LIGHTING_MECHANISM_IDS = new Set([
    ObjectIdentifiers.LIGHTING_MECHANISM,
    ObjectIdentifiers.LIGHTING_MECHANISM_2,
    ObjectIdentifiers.LIGHTING_MECHANISM_3,
    ObjectIdentifiers.LIGHTING_MECHANISM_4,
  ]);
  const STRANGE_WALL_MID_IDS = new Set([
    ObjectIdentifiers.STRANGE_WALL,
    ObjectIdentifiers.STRANGE_WALL_2,
  ]);
  const STRANGE_WALL_FAR_IDS = new Set([
    ObjectIdentifiers.STRANGE_WALL_3,
    ObjectIdentifiers.STRANGE_WALL_4,
  ]);
  /** 4485 (horror_ladder_top2), the cave ladder that has no cache identifier: a multiloc on varbit 34. */
  const CAVE_LADDER_DOWN_ID = 4485;
  const CAVE_LADDER_UP_ID = ObjectIdentifiers.IRON_LADDER_4; // 4413, horror_ladder_base2
  const GROUND_LADDER_IDS = new Set([
    ObjectIdentifiers.IRON_LADDER, // 4380, lighthouse ground floor
    ObjectIdentifiers.IRON_LADDER_2, // 4383
  ]);
  const BASEMENT_LADDER_ID = ObjectIdentifiers.IRON_LADDER_3; // 4412
  const TOP_STAIRCASE_ID = ObjectIdentifiers.STAIRCASE_23; // 4570, the lighthouse's top floor

  // The lighthouse copy the quest uses is the real lighthouse moved by this much (the real doorway
  // 2509,3636 is the copy's 2445,4596).
  const LIGHTHOUSE_COPY = { dx: -64, dy: 960 };
  const inLighthouseCopy = (x, y) => x >= 2432 && x < 2464 && y >= 4588 && y < 4616;
  const toLighthouseCopy = (location) => new Location(location.getX() + LIGHTHOUSE_COPY.dx,
    location.getY() + LIGHTHOUSE_COPY.dy, location.getZ());
  const fromLighthouseCopy = (location) => new Location(location.getX() - LIGHTHOUSE_COPY.dx,
    location.getY() - LIGHTHOUSE_COPY.dy, location.getZ());

  const BASEMENT_LANDING = new Location(2519, 9995, 0);
  // The quest transcript page (npc-dialogues.json "Horror from the Deep") and its variants.
  const PAGE = "Horror from the Deep";
  /** The quest's own talks: its page, and Jossik's about the casket on his. His others, Gunnjorn's and Larrissa's are not. */
  const Talk = createTalks(({ startedOn, playing }) => startedOn != null
    && (playing?.page === PAGE || (playing?.page === "Jossik" && playing.variant === CASKET_VARIANT)));
  /** The talk the quest has for the player's state, with an owner of its own. */
  function openTalk({ player, npc, npcId }) {
    const request = { player, npc, npcId, handled: false };
    api.emitCustomEvent("npc-dialogue:start", request);
    return request.handled;
  }
  /** Plays one of the page's talks that no Talk-to begins, with an owner of its own. */
  const play = (player, npcId, variant, select) =>
    require("../QuestRuntime").startTranscript(api, player, npcId, PAGE, variant, select, null, { scoped: true });
  /** The pages whose lines were recorded: the quest's, and Jossik's with the casket. */
  const HEAD_PAGES = new Set([PAGE, "Jossik"]);
  const CASKET_VARIANT = "initial-dialogue-after-horror-from-the-deep";
  /** What Rewards opens on in place of that talk's two greetings; its own variant in the data is only this line. */
  const REWARDS_LINE = "Ah yes, I wanted to talk to you about the casket you found on that monster's corpse...";
  const GREETINGS = 2;
  /** That talk's conditions "If the player has the rusty casket:" and "If the player dropped it after obtaining it:". */
  const WITH_CASKET_ID = "hD2VgZ";
  const CASKET_DROPPED_ID = "cx3iZU";
  const MOTHER_KILLED_VARIANT = "upon-killing-the-dagannoth-mother";
  const DAGANNOTH_KILLED_VARIANT = "upon-killing-the-dagannoth-or-talking-to-jossik";
  const LADDER_BEFORE_REPAIR_VARIANT = "talking-to-larrissa-inside-the-lighthouse-attempting-to-climb-down-the-iron-ladder-before-fixing-the-lighthouse";
  const BOOKCASE_VARIANT = "talking-to-larrissa-inside-the-lighthouse-searching-the-bookcase-in-the-floornumber-uk-1";
  const BOOKCASE_QUESTION_ID = "dToh2f";
  const WALL_STARTED_VARIANT = "returning-to-larrissa-using-a-valid-sword-on-the-strange-wall-talking-to-larrissa-after-starting-to-put-things-in-the-strange-wall";
  const DOOR_BEFORE_BRIDGE_VARIANT = "getting-the-key-attempting-to-enter-the-lighthouse-before-repairing-the-bridge";
  // Capture tick 994 (and the real basement at 2519,9994 once complete): the basement's ladder
  // lands beside the ground floor's, on the copy's 2446,4604 or the real 2510,3644.
  const LIGHTHOUSE_LANDING = new Location(2510, 3644, 0);
  // Capture tick 746: the copy's ground-floor ladder lands in the cave copy's basement.
  const CAVE_COPY_LANDING = new Location(2518, 4618, 0);
  // Capture tick 682: the real top floor's staircase goes down into the copy's first floor.
  const COPY_FIRST_FLOOR_LANDING = new Location(2442, 4602, 1);
  // Capture tick 2396: the mother's death puts the player in the real basement, south of the strange wall.
  const COMPLETION_LANDING = new Location(2515, 10001, 0);
  // Capture ticks 930 and 1411: with the player on 2517,4633 both times, the dagannoth landed on
  // 2518,4636 and 2513,4634, so it lands on a free tile a few tiles from them.
  const DAGANNOTH_JR_LANDING_RANGE = { min: 2, max: 4 };
  // The cave copy (the real basement 5376 tiles south) is one map square; a boss scene ends if the
  // player is no longer in it.
  const inCaveCopy = (x, y) => x >= 2496 && x < 2560 && y >= 4608 && y < 4672;

  const BRIDGE_NAILS = 30;
  const PLANK_ANIMATION = 898; // human_smithing

  const VARP_HORROR_FROM_THE_DEEP = 351; // "deephorror"
  const VARBIT_HORROR_FROM_THE_DEEP = 34; // bits 0-10; script 4024 reads this for quest 74
  const STAGE_STARTED = 1;
  const STAGE_ENTERED_LIGHTHOUSE = 2;
  const STAGE_SPOKEN_INSIDE = 3;
  const STAGE_REPAIRED_LIGHTHOUSE = 4;
  const STAGE_DEFEATED_DAGANNOTH = 5;
  const STAGE_COMPLETE = 10;

  const LIGHTHOUSE_KEY = ItemIdentifiers.LIGHTHOUSE_KEY;
  const RUSTY_CASKET = ItemIdentifiers.RUSTY_CASKET;
  const PLANK = ItemIdentifiers.PLANK;
  const STEEL_NAILS = ItemIdentifiers.STEEL_NAILS;
  const HAMMER = ItemIdentifiers.HAMMER;
  const SWAMP_TAR = ItemIdentifiers.SWAMP_TAR;
  const MOLTEN_GLASS = ItemIdentifiers.MOLTEN_GLASS;
  const TINDERBOX = ItemIdentifiers.TINDERBOX;
  const MANUAL = ItemIdentifiers.MANUAL;
  const DIARY = ItemIdentifiers.DIARY_3;
  const JOURNAL = ItemIdentifiers.JOURNAL_2;

  const ATTR_FLAGS = "quest.horror_from_the_deep.flags";
  const FLAG_BRIDGE_LEFT = 1 << 0;
  const FLAG_BRIDGE_RIGHT = 1 << 1;
  const FLAG_KEY_GIVEN = 1 << 2;
  const FLAG_DOOR_UNLOCKED = 1 << 3;
  const FLAG_TAR = 1 << 4;
  const FLAG_GLASS = 1 << 5;
  const FLAG_LIGHT = 1 << 6;
  const FLAG_WALL_AIR = 1 << 7;
  const FLAG_WALL_WATER = 1 << 8;
  const FLAG_WALL_EARTH = 1 << 9;
  const FLAG_WALL_FIRE = 1 << 10;
  const FLAG_WALL_SWORD = 1 << 11;
  const FLAG_WALL_ARROW = 1 << 12;
  const FLAG_BOOK_CLAIMED = 1 << 13;
  /** Every step's flag; the post-quest god-book claim is not a step. */
  const COMPLETED_FLAGS = FLAG_BRIDGE_LEFT | FLAG_BRIDGE_RIGHT | FLAG_KEY_GIVEN | FLAG_DOOR_UNLOCKED
    | FLAG_TAR | FLAG_GLASS | FLAG_LIGHT | FLAG_WALL_AIR | FLAG_WALL_WATER | FLAG_WALL_EARTH
    | FLAG_WALL_FIRE | FLAG_WALL_SWORD | FLAG_WALL_ARROW;
  const WALL_BITS = [
    FLAG_WALL_AIR,
    FLAG_WALL_WATER,
    FLAG_WALL_EARTH,
    FLAG_WALL_FIRE,
    FLAG_WALL_SWORD,
    FLAG_WALL_ARROW,
  ];

  const RUNE_VARIANT = "returning-to-larrissa-using-a-fire-water-air-or-earth-rune-on-the-strange-wall";
  const WALL_PLACE_ACTION_ID = "quest:horror-from-the-deep:place-in-wall";
  const WALL_OPENED_SOUND = 1627;
  const METAL_DOOR_INTERFACE = 142; // horror_metaldoor
  // Its slots' models, empty and filled (capture HorrorFromTheDeep ticks 763 with none in, 796 with air and
  // water, 827 with all six). The sword goes in horror_melee and the arrow in horror_ranging.
  const METAL_DOOR_SLOTS = [
    { component: 2, bit: FLAG_WALL_FIRE, empty: 4513, filled: 4514 }, // horror_fire
    { component: 5, bit: FLAG_WALL_WATER, empty: 4520, filled: 4521 }, // horror_water
    { component: 4, bit: FLAG_WALL_EARTH, empty: 4511, filled: 4512 }, // horror_earth
    { component: 3, bit: FLAG_WALL_AIR, empty: 4509, filled: 4510 }, // horror_air
    { component: 7, bit: FLAG_WALL_SWORD, empty: 4516, filled: 4517 }, // horror_melee
    { component: 6, bit: FLAG_WALL_ARROW, empty: 4518, filled: 4519 }, // horror_ranging
  ];
  /** The offering waiting on the player's Yes. */
  const pendingWallPieces = new WeakMap();
  const WALL_RUNES = [
    {
      itemId: ItemIdentifiers.AIR_RUNE,
      bit: FLAG_WALL_AIR,
      variant: RUNE_VARIANT,
      place: "You place an air rune into the slot in the wall.",
      already: "There is no space to put an air rune into the wall.",
    },
    {
      itemId: ItemIdentifiers.WATER_RUNE,
      bit: FLAG_WALL_WATER,
      variant: RUNE_VARIANT,
      place: "You place a water rune into the slot in the wall.",
      already: "There is no space to put a water rune into the wall.",
    },
    {
      itemId: ItemIdentifiers.EARTH_RUNE,
      bit: FLAG_WALL_EARTH,
      variant: RUNE_VARIANT,
      place: "You place an earth rune into the slot in the wall.",
      already: "There is no space to put an earth rune into the wall.",
    },
    {
      itemId: ItemIdentifiers.FIRE_RUNE,
      bit: FLAG_WALL_FIRE,
      variant: RUNE_VARIANT,
      place: "You place a fire rune into the slot in the wall.",
      already: "There is no space to put a fire rune into the wall.",
    },
  ];
  const SWORD_NAME_PATTERN = /(sword|scimitar|dagger|claws?|whip|halberd|spear|mace|battleaxe|\baxe\b|scythe|excalibur|silverlight)/;
  const BOOK_ACTIONS = new Map([
    ["v-MHfA", MANUAL],
    ["LZ1XXE", DIARY],
    ["awYSNR", JOURNAL],
  ]);
  // Jossik's post-quest casket exchange (Transcript:Jossik).
  const GOD_BOOK_ACTIONS = new Map([
    ["wZLOyL", ItemIdentifiers.DAMAGED_BOOK],
    ["UDtF8K", ItemIdentifiers.DAMAGED_BOOK_2],
    ["frpSFr", ItemIdentifiers.DAMAGED_BOOK_3],
  ]);

  const START_HOOK = "quest:horror-from-the-deep:start";
  const KEY_RETURNED_LINE = "Quickly, we must go inside and find out what has happened to my beloved Jossik!";
  const INSIDE_FIRST_LINE = "This is terrible...";
  const SPAWN_DAGANNOTH_ACTION_ID = "fhKQH9";
  const SPAWN_MOTHER_ACTION_ID = "yh8sGI";
  const COMPLETE_ACTION_ID = "a0mVSp";

  let quest;
  const bossesByPlayer = new Map();
  const motherPhasesByPlayer = new Map();
  /** A boss's arrival scene, from Jossik's last line until the camera is given back. */
  const scenesByPlayer = new Map();
  const lighthouseJossikByPlayer = new WeakMap();
  const JOSSIK_LIGHTHOUSE = { x: 2509, y: 3639, z: 1 };
  /** The tiles he was seen on: rsprox.net 4254 ticks 1-15 and 4255 ticks 62-95 (revision 239, one normal world). */
  const JOSSIK_LIGHTHOUSE_WALK = { minX: 2506, minY: 3638, maxX: 2512, maxY: 3642 };

  // A completed account has every step's flag (its login sends varbits 35-48 all as 1,
  // rsprox_transcripts/224/01512.txt), however the quest was completed: a Leagues quest pack or
  // start quest completes it through the runtime without the steps ever being played (#3851).
  const getFlags = (player) => (Number(player.getAttribute(ATTR_FLAGS)) || 0)
    | (quest?.isComplete(player) ? COMPLETED_FLAGS : 0);
  const hasFlag = (player, bit) => (getFlags(player) & bit) !== 0;
  const hasItem = (player, itemId, amount = 1) => player.getInventory().getAmount(itemId) >= amount;

  const VARBIT_BASEMENT_DOOR = 35; // HORRORDOOR
  const AUXILIARY_FLAGS = [
    [36, FLAG_BRIDGE_LEFT], [37, FLAG_BRIDGE_RIGHT], [38, FLAG_KEY_GIVEN],
    [39, FLAG_DOOR_UNLOCKED], // HORRORLIGHTHOUSEENTRANCE, the keyed front door
    [46, FLAG_TAR], [47, FLAG_GLASS], [48, FLAG_LIGHT],
    [43, FLAG_WALL_AIR], [41, FLAG_WALL_WATER], [42, FLAG_WALL_EARTH],
    [40, FLAG_WALL_FIRE], [44, FLAG_WALL_SWORD], [45, FLAG_WALL_ARROW],
  ];

  function syncAuxiliaryState(player) {
    const sender = player.getPacketSender();
    for (const [id, flag] of AUXILIARY_FLAGS) sender.sendVarbit(id, hasFlag(player, flag) ? 1 : 0);
    // HORRORDOOR is the basement puzzle door, not the keyed exterior entrance.
    sender.sendVarbit(VARBIT_BASEMENT_DOOR, wallComplete(player) ? 1 : 0);
  }

  function handleBootstrapComplete({ player }) {
    syncAuxiliaryState(player);
    spawnLighthouseJossik(player);
  }

  // Completion (played through or not) shows the completed flags at once, not at the next login.
  function handleStageChanged({ player, key }) {
    if (key === "horror_from_the_deep" && player) {
      syncAuxiliaryState(player);
      spawnLighthouseJossik(player);
    }
  }

  function setFlag(player, bit, value = true) {
    // The saved flags only: the completed flags getFlags derives are never written back.
    const flags = Number(player.getAttribute(ATTR_FLAGS)) || 0;
    player.setAttribute(ATTR_FLAGS, value ? (flags | bit) : (flags & ~bit));
    syncAuxiliaryState(player);
  }

  function freeSlots(player) {
    const inventory = player.getInventory();
    return typeof inventory.getFreeSlots === "function"
      ? inventory.getFreeSlots()
      : inventory.isFull?.() === true
        ? 0
        : 28;
  }

  const bridgesFixed = (player) => hasFlag(player, FLAG_BRIDGE_LEFT) && hasFlag(player, FLAG_BRIDGE_RIGHT);
  const wallComplete = (player) => WALL_BITS.every((bit) => hasFlag(player, bit));

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>I travelled to the isolated lighthouse north of the</str>",
        "<str>Barbarian Outpost and helped Larrissa find Jossik.</str>",
        "<str>I repaired the lighthouse light and slew the sea</str>",
        "<str>monsters beneath it.</str>",
        "",
        "<str>I can now buy god books from Jossik.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage <= 0) {
      return [
        "I can start this quest by speaking to <col=800000>Larrissa</col>",
        "at the <col=800000>Lighthouse</col> north of the",
        "<col=800000>Barbarian Outpost</col>.",
        "",
        "I need 35 <col=800000>Agility</col> and Alfred Grimhand's Barcrawl.",
      ];
    }
    // Capture HorrorFromTheDeep ticks 250-988 (the journal's rows, wrapped where live wraps them).
    // Stage 5's lines are ours: the capture never opened the journal then.
    const HL = (text) => `<col=800000>${text}</col>`;
    if (stage < STAGE_ENTERED_LIGHTHOUSE) {
      const lines = [
        "Larrissa is very worried about her boyfriend Jossik.",
        bridgesFixed(player)
          ? "<str>I need to repair the bridge leading to Rellekka."
          : `I need to ${HL("repair the bridge")} leading to Rellekka.`,
      ];
      if (hasItem(player, LIGHTHOUSE_KEY) || hasFlag(player, FLAG_KEY_GIVEN)) {
        lines.push("I also need to use the key I got from Gunnjorn to enter the", "lighthouse.");
      } else {
        lines.push(`I also need to get the ${HL("lighthouse key")} from her cousin`, `${HL("Gunnjorn")}.`);
      }
      return lines;
    }
    const lines = [
      "<str>I repaired the bridge leading to Rellekka and got a <str>key from",
      "<str>Gunnjorn so I could enter the lighthouse.",
    ];
    if (stage < STAGE_REPAIRED_LIGHTHOUSE) {
      lines.push(`Now I need to find some way of ${HL("fixing")} the ${HL("lighthouse lamp")}.`);
      return lines;
    }
    lines.push("<str>I managed to repair the lighthouse light with some <str>molten",
      "<str>glass, some swamp tar and a tinderbox.");
    if (stage < STAGE_DEFEATED_DAGANNOTH) {
      lines.push(`I must ${HL("search this place")} and find out what has happened to`,
        `Larrissa's boyfriend ${HL("Jossik")}!`);
      return lines;
    }
    lines.push("<str>I found Jossik in the caves under the lighthouse and killed",
      "<str>the dagannoth that attacked him.",
      `I must defeat the ${HL("dagannoth mother")} to save Jossik!`);
    return lines;
  }

  function grantReward(player) {
    const skills = player.getSkillManager();
    // Wiki: 4,662.5 each; the recording's whole-number gains on tick 2396 were 4,662, 4,663 and 4,663.
    skills.addExperiences(Skill.MAGIC, 4662.5);
    skills.addExperiences(Skill.STRENGTH, 4662.5);
    skills.addExperiences(Skill.RANGED, 4662.5);
  }

  /** Larrissa 4425 stands outside; 4426 is the one inside the lighthouse copy (capture tick 602). */
  function larrissaVariant(player, npcId) {
    const stage = quest.getStage(player);
    const inside = npcId === NpcIdentifiers.LARRISSA_2;
    if (stage >= STAGE_COMPLETE) return "after-horror-from-the-deep";
    if (stage >= STAGE_DEFEATED_DAGANNOTH) {
      return "upon-killing-the-dagannoth-or-talking-to-jossik-talking-to-larrissa-after-killing-the-dagannoth";
    }
    if (stage >= STAGE_REPAIRED_LIGHTHOUSE) {
      if (!inside) return "returning-to-larrissa-talking-to-larrissa-outside";
      // With only some of the offerings in the wall she says less (Transcript:Horror from the Deep).
      const offered = WALL_BITS.filter((bit) => hasFlag(player, bit)).length;
      return offered > 0 && offered < WALL_BITS.length ? WALL_STARTED_VARIANT : "returning-to-larrissa";
    }
    if (stage >= STAGE_SPOKEN_INSIDE) {
      return inside
        ? "talking-to-larrissa-inside-the-lighthouse-talking-to-larrissa-again"
        : "talking-to-larrissa-inside-the-lighthouse-talking-to-larrissa-outside-the-lighthouse-before-repairing-the-lighting-mechanism";
    }
    if (stage >= STAGE_ENTERED_LIGHTHOUSE) {
      return inside
        ? "talking-to-larrissa-inside-the-lighthouse"
        : "returning-with-the-key-or-door-unlocked-and-the-bridge-repaired-talking-to-her-again-before-going-inside";
    }
    if (stage >= STAGE_STARTED) {
      const unlocked = hasFlag(player, FLAG_DOOR_UNLOCKED);
      if (bridgesFixed(player) && (hasItem(player, LIGHTHOUSE_KEY) || unlocked)) {
        return "returning-with-the-key-or-door-unlocked-and-the-bridge-repaired";
      }
      if (bridgesFixed(player)) {
        return "getting-the-key-returning-to-larrissa-after-repairing-the-bridge-but-without-the-key";
      }
      if (hasItem(player, LIGHTHOUSE_KEY)) {
        return "getting-the-key-returning-the-key-to-larrissa-before-repairing-the-bridge";
      }
      return "starting-off-talking-to-her-again";
    }
    return "starting-off";
  }

  /**
   * Capture HorrorFromTheDeep: the stage moves on with Larrissa's lines. Stage 2 is set once the
   * player continues past "Quickly, we must go inside..." with the key and the bridge fixed (tick
   * 597), and stage 3 as Larrissa's talk inside opens (tick 619).
   */
  function handleLarrissaLine(event) {
    const { player, npcId } = event;
    if (!player || !LARRISSA_NPC_IDS.has(npcId)) return;
    const stage = quest.getStage(player);
    // Ours: asked again as the line is continued, for a key dropped while she talks.
    const mayGoIn = () => bridgesFixed(player) && (hasItem(player, LIGHTHOUSE_KEY) || hasFlag(player, FLAG_DOOR_UNLOCKED));
    if (stage === STAGE_STARTED && event.text === KEY_RETURNED_LINE && mayGoIn()) {
      const previous = event.after;
      event.after = () => {
        previous?.();
        if (quest.getStage(player) === STAGE_STARTED && mayGoIn()) quest.setStage(player, STAGE_ENTERED_LIGHTHOUSE);
      };
      return;
    }
    if (stage === STAGE_ENTERED_LIGHTHOUSE && npcId === NpcIdentifiers.LARRISSA_2 && event.text === INSIDE_FIRST_LINE) {
      quest.setStage(player, STAGE_SPOKEN_INSIDE);
    }
  }

  function jossikVariant(player, npcId) {
    const stage = quest.getStage(player);
    // Once complete, Jossik opens with the casket exchange until it has been
    // handed in; afterwards his shop talk opens the Lighthouse Store.
    if (stage >= STAGE_COMPLETE) {
      return hasFlag(player, FLAG_BOOK_CLAIMED) ? "subsequent-dialogue" : CASKET_VARIANT;
    }
    if (npcId !== JOSSIK_DUNGEON_ID) return null;
    if (stage >= STAGE_DEFEATED_DAGANNOTH) return "upon-killing-the-dagannoth-or-talking-to-jossik";
    if (stage >= STAGE_REPAIRED_LIGHTHOUSE) return "talking-to-jossik-in-the-basement";
    return null;
  }

  /**
   * The lighthouse Jossik is missing throughout the quest (the Wiki's started lighthouse is an
   * instance with his smashed furniture; Larrissa asks the player to find him). The map spawn is
   * vetoed for everyone and each completed player gets an owner-only copy upstairs, so a questing
   * player finds the room empty while everyone else keeps the post-quest shop keeper.
   */
  function vetoLighthouseJossik(event) {
    if (event?.npcId === NpcIdentifiers.JOSSIK) event.allow = false;
  }

  function spawnLighthouseJossik(player) {
    if (!player || !quest?.isComplete(player)) return;
    const existing = lighthouseJossikByPlayer.get(player);
    if (existing?.isRegistered?.()) return;
    const npc = api.spawnNpc({
      id: NpcIdentifiers.JOSSIK,
      x: JOSSIK_LIGHTHOUSE.x,
      y: JOSSIK_LIGHTHOUSE.y,
      z: JOSSIK_LIGHTHOUSE.z,
      owner: player,
      ownerOnly: true,
      wanderRadius: 3,
    });
    if (!npc) return;
    npc.getMovementCoordinator?.().setWanderBounds(JOSSIK_LIGHTHOUSE_WALK);
    lighthouseJossikByPlayer.set(player, npc);
  }

  function clearLighthouseJossik(player) {
    const npc = lighthouseJossikByPlayer.get(player);
    if (npc?.isRegistered?.()) api.removeNpc(npc);
    lighthouseJossikByPlayer.delete(player);
  }

  /** The quest mother's table lists a rusty casket; the quest itself hands that out on completion. */
  function filterQuestMotherDrops(event) {
    if (!event?.npc || !Array.isArray(event.drops) || !motherPhaseFor(event.npc)) return;
    for (let index = event.drops.length - 1; index >= 0; index--) {
      if (event.drops[index]?.itemId === RUSTY_CASKET) event.drops.splice(index, 1);
    }
  }

  function gunnjornVariant(player) {
    if (quest.getStage(player) !== STAGE_STARTED) return null;
    // His default page: the key is not lost, only banked or on the ground, or the door no longer needs it.
    if (ownsAnywhere(api, player, LIGHTHOUSE_KEY) || hasFlag(player, FLAG_DOOR_UNLOCKED)) return null;
    return hasFlag(player, FLAG_KEY_GIVEN)
      ? "getting-the-key-after-obtaining-the-key"
      : "getting-the-key";
  }

  function selectVariant({ npcId, player }) {
    if (LARRISSA_NPC_IDS.has(npcId)) return larrissaVariant(player, npcId);
    // Only the dungeon Jossik (4424) runs the basement scenes; either Jossik
    // carries the post-quest casket exchange.
    if (JOSSIK_NPC_IDS.has(npcId)) return jossikVariant(player, npcId);
    if (npcId === GUNNJORN_NPC_ID) return gunnjornVariant(player);
    return null;
  }

  /**
   * Gunnjorn's key transcript carries two prose branches (full inventory /
   * open inventory) as plain action steps, so the first would always play and
   * end the chat. Play the variant ourselves and drop the branch that does not
   * apply, leaving the "Sure. Here you go." hand-out reachable.
   */
  function talkToGunnjorn(event) {
    const { player } = event;
    if (event.npcId !== GUNNJORN_NPC_ID) return false;
    const variant = gunnjornVariant(player);
    if (!variant) return false;
    const roomy = freeSlots(player) >= 1;
    api.emitCustomEvent("npc-dialogue:start", {
      player,
      npcId: GUNNJORN_NPC_ID,
      variant,
      select: (steps) => steps.filter((step) =>
        roomy ? step.id !== "RSeXNc" && step.id !== "zQMARq" : step.id !== "Wh6Z8x" && step.id !== "fpqzrz"),
    });
    return true;
  }

  /** human_reachforladder: live plays it down these ladders too, not human_pickupfloor (rsprox.com
   * 5d4fad13f5f447e281cab63cdba12507 ticks 14475 and 14582, and the other three recordings). */
  const CLIMB_ANIMATION = 828;
  /** The first talk opens on the player's "Hello there.", which the Wiki leaves out (rsprox.com
   * 5d4fad13f5f447e281cab63cdba12507 tick 13605, and the other three recordings). */
  function talkToLarrissa(event) {
    const { player, npc, npcId } = event;
    if (!LARRISSA_NPC_IDS.has(npcId) || quest.isComplete(player)) return false;
    if (quest.isStarted(player)) return openTalk(event);
    api.emitCustomEvent("npc-dialogue:start", { player, npc, npcId, variant: larrissaVariant(player, npcId),
      select: (steps) => [{ player: "Hello there." }, ...steps] });
    return true;
  }

  const inRealLighthouse = (x, y) => x >= 2500 && x <= 2520 && y >= 3630 && y <= 3655;
  const REPAIR_FIRST_MESSAGE = "You must fix the lighthouse before any ships crash!";

  /**
   * Where one of the lighthouse's ladders or staircases takes this player, or null when the object
   * is none of the quest's. `refuse` stops the climb instead: a message, or Larrissa's line.
   * Capture HorrorFromTheDeep: the copy's ground-floor ladder (2445,4604) goes down to the cave
   * copy (tick 746), the cave copy's 4412 back up beside it (tick 866), the cave ladders 4485 and
   * 4413 two tiles north and south (ticks 838, 848), and the real top floor's staircase down into
   * the copy's first floor (tick 682).
   */
  function ladderMove(player, object, clickType) {
    if (!object) return null;
    const id = object.getId();
    const at = object.getLocation();
    const [x, y, z] = [at.getX(), at.getY(), at.getZ()];
    const stage = quest.getStage(player);
    if (GROUND_LADDER_IDS.has(id) && inLighthouseCopy(x, y)) {
      if (stage < STAGE_SPOKEN_INSIDE) return { refuse: REPAIR_FIRST_MESSAGE };
      if (stage < STAGE_REPAIRED_LIGHTHOUSE) return { refuse: LADDER_BEFORE_REPAIR_VARIANT };
      return { destination: CAVE_COPY_LANDING, up: false };
    }
    if (GROUND_LADDER_IDS.has(id) && inRealLighthouse(x, y)) {
      if (stage < STAGE_REPAIRED_LIGHTHOUSE) return { refuse: REPAIR_FIRST_MESSAGE };
      return { destination: BASEMENT_LANDING, up: false };
    }
    if (id === BASEMENT_LADDER_ID) {
      // The real basement goes up to the real lighthouse; the cave copy's to the copy, until complete.
      const destination = y > 9000 || quest.isComplete(player) ? LIGHTHOUSE_LANDING : toLighthouseCopy(LIGHTHOUSE_LANDING);
      return { destination, up: true, leavesCave: true };
    }
    if (id === CAVE_LADDER_DOWN_ID) return { destination: new Location(x, y + 2, z), up: false };
    // Wiki: the player "may choose to simply wait in a safespot (or up the ladder)" while the mother is the
    // wrong colour, or heal; up this ladder she stays as she is. Tick 976: the first dagannoth does not.
    if (id === CAVE_LADDER_UP_ID) return { destination: new Location(x, y - 2, z), up: true, leavesCave: true, keepsMother: true };
    if (id === TOP_STAIRCASE_ID && z === 2 && inRealLighthouse(x, y)
      && stage >= STAGE_ENTERED_LIGHTHOUSE && stage < STAGE_COMPLETE) {
      // Op 2 is Bottom-floor: straight down to the copy's ground floor.
      const destination = clickType === 2
        ? new Location(COPY_FIRST_FLOOR_LANDING.getX(), COPY_FIRST_FLOOR_LANDING.getY(), 0)
        : COPY_FIRST_FLOOR_LANDING;
      return { destination, up: false, staircase: true };
    }
    return null;
  }

  /** Claims the lighthouse's ladders and top staircase from the generic ladder handler. */
  function handleLadderClaim(request) {
    const { player } = request;
    const move = ladderMove(player, request.object, request.clickType);
    if (!move) return;
    request.handled = true;
    // Held while a boss arrives.
    if (scenesByPlayer.get(player)?.held) return;
    if (move.refuse === LADDER_BEFORE_REPAIR_VARIANT) {
      play(player, NpcIdentifiers.LARRISSA_2, move.refuse);
      return;
    }
    if (move.refuse) {
      player.sendMessage(move.refuse);
      return;
    }
    api.emitCustomEvent(move.up ? "ladders:climbUp" : "ladders:climbDown", {
      player,
      destination: move.destination,
      ...(move.staircase ? { animate: false } : { animation: CLIMB_ANIMATION }),
      // Leaving the cave takes the player's dagannoth and its hint arrow with it (capture tick 976).
      ...(move.leavesCave ? { onArrival: () => leaveCave(player, move.keepsMother === true) } : {}),
    });
  }

  function leaveCave(player, keepsMother) {
    if (keepsMother && motherPhasesByPlayer.has(player)) return;
    clearBoss(player);
    player.getPacketSender().sendEntityHintRemoval();
  }

  /** The arrival task has ended during a fight; an ordinary teleport still ends that encounter. */
  function clearBossAfterOwnerExit({ player }) {
    if (!bossesByPlayer.has(player) || staysInScene(player)) return;
    clearBoss(player);
    player.getPacketSender().sendEntityHintRemoval();
  }

  /** Rewards asks about the casket too, until it is handed in (rsprox.com c3e724855b63454b9477ec92b5ecc275 tick 6311). */
  function askForRewards({ player, npc, npcId }) {
    if (npcId !== NpcIdentifiers.JOSSIK || !quest.isComplete(player) || hasFlag(player, FLAG_BOOK_CLAIMED)) return false;
    api.emitCustomEvent("npc-dialogue:start", { player, npc, npcId, variant: CASKET_VARIANT,
      select: (steps) => [{ npc: REWARDS_LINE }, ...confirmedTwice(steps).slice(GREETINGS)] });
    return true;
  }

  function talkToJossik(event) {
    const { player, npc, npcId } = event;
    if (!JOSSIK_NPC_IDS.has(npcId)) return false;
    if (!quest.isComplete(player)) return jossikVariant(player, npcId) !== null && openTalk(event);
    if (hasFlag(player, FLAG_BOOK_CLAIMED)) return false;
    api.emitCustomEvent("npc-dialogue:start", { player, npc, npcId, variant: CASKET_VARIANT, select: confirmedTwice });
    return true;
  }

  /**
   * The casket's words are asked for twice whether or not the player has it. The data's branch without it goes from the
   * first answer straight to the book; its options get the steps of the branch with it here. rsprox.net 90 ticks 4616-4628
   * (revision 227, a Leagues V world) has the second question there too, and the first menu with its fourth option.
   */
  function confirmedTwice(steps) {
    const choiceOf = (list) => list?.find((step) => step.type === "choice");
    const asked = choiceOf(steps.find(({ id }) => id === WITH_CASKET_ID)?.steps);
    if (!asked) return steps;
    const mend = (list) => list.map((step) => {
      if (step.id !== CASKET_DROPPED_ID) return step.steps ? { ...step, steps: mend(step.steps) } : step;
      return { ...step, steps: step.steps.map((inner) => inner.type !== "choice" ? inner : { ...inner,
        options: inner.options.map((option) => asked.options.find(({ text }) => text === option.text) ?? option) }) };
    });
    return mend(steps);
  }

  function prayerbookStatus(request) {
    request.claimed = quest.isComplete(request.player) && hasFlag(request.player, FLAG_BOOK_CLAIMED);
  }

  /**
   * The casket is the player's but not in the pack: in the bank, a grave, at Death's Office or with an item retrieval service.
   * Wiki (Rusty casket): then he asks for it; one on the ground he has picked up himself.
   */
  function casketStored(player) {
    return !hasItem(player, RUSTY_CASKET) && ownsAnywhere(api, player, RUSTY_CASKET, { ground: false });
  }

  const missingBooks = (player) => [MANUAL, DIARY, JOURNAL].filter((book) => !ownsAnywhere(api, player, book));

  /** Answer the bookcase prose conditions; everything else belongs to another plugin. */
  function answerCondition({ player, npcId, text }) {
    if (!JOSSIK_NPC_IDS.has(npcId)) return null;
    const value = String(text).toLowerCase();
    if (value.includes("rusty casket")) {
      const hasCasket = hasItem(player, RUSTY_CASKET);
      const stored = !hasCasket && casketStored(player);
      if (value.includes("stored somewhere")) return stored;
      if (value.includes("does not have")) return !hasCasket && !stored;
      return hasCasket;
    }
    if (value.includes("dropped it after obtaining it")) return !hasItem(player, RUSTY_CASKET);
    if (value.includes("full inventory")) return freeSlots(player) === 0;
    if (!value.includes("inventory space")) return null;
    const slots = freeSlots(player);
    if (value.includes("three open inventory spaces")) return slots < missingBooks(player).length;
    if (value.includes("space for all three")) return slots >= missingBooks(player).length;
    if (value.includes("does not have an open inventory space")) return slots < 1;
    if (value.includes("does have inventory space")) return slots >= 1;
    return null;
  }

  function barcrawlComplete(player) {
    const request = { player, name: "Alfred Grimhand's Barcrawl", complete: false };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  function handleStartHook(event) {
    const { player, npcId, hook } = event;
    if (!LARRISSA_NPC_IDS.has(npcId) || hook !== START_HOOK || Talk.endsAtHook(event)) return;
    if (quest.getStage(player) >= STAGE_STARTED) return;
    if (!barcrawlComplete(player)) {
      event.end = true;
      player.sendMessage("You need to complete Alfred Grimhand's Barcrawl to start this quest.");
      return;
    }
    quest.setStage(player, STAGE_STARTED);
  }

  /** Runs `onTick(tick)` once a game tick, from the next one, until it returns true. */
  function everyTick(key, onTick) {
    let tick = 0;
    const task = new api.core.Task(1, key, false);
    task.execute = () => {
      tick++;
      if (onTick(tick)) task.stop();
    };
    api.core.TaskManager.submit(task);
    return task;
  }

  function spawnOwned(player, id, tile) {
    const npc = api.spawnNpc({ id, x: tile.x, y: tile.y, z: tile.z, wanderRadius: 0, owner: player, ownerOnly: true });
    // Capture ticks 1593-1598: the mother fires from her spawn at a player 11 tiles off, then walks
    // after them. A quest dagannoth hunts its owner across the cave; the open-world leash from the
    // spawn tile would drop a player who stands back from it.
    npc?.setFlag?.("combat:keep-target");
    npc?.setStatRestoreTicks?.(BOSS_REGEN_TICKS);
    return npc;
  }

  /** Whether something else has the player: a death, a teleport or a forced move, from its start to its landing. */
  const away = (player) => taken(player) || player.getForceMovement?.() != null;

  /** Whether the player is still where their scene began: logged in, alive and in the cave copy. */
  function staysInScene(player) {
    if (player.isRegistered?.() === false || player.isDyingReturn?.() === true) return false;
    if ((player.getHitpoints?.() ?? 1) <= 0) return false;
    const at = player.getLocation();
    return inCaveCopy(at.getX(), at.getY());
  }

  /** Holds the player still (no walking, teleports or ladders) and sets varbit busy, or lets them go. */
  function holdPlayer(player, held) {
    player.getMovementQueue?.()?.reset?.()?.setBlockMovement?.(held);
    player.getPacketSender().sendVarbit(BUSY_VARBIT, held ? 1 : 0);
  }

  /**
   * A boss's arrival scene. Live holds the player from Jossik's last line until the boss arrives (varbit busy
   * 1 for ticks 921-930 and 1583-1592, and a Take clicked on tick 1573 waited until 1592), then gives the
   * camera back a tick later. `onTick` runs on each tick before the arrival and `arrive` on tick
   * `arrivalTicks`. The scene, its boss and the hold end at once if the player dies, leaves the cave copy
   * (a teleport, Death's office), is moved or logs out, and when a new scene replaces it.
   */
  function runScene(player, arrivalTicks, { onTick, arrive, engage }) {
    const scene = { held: true, task: null };
    scenesByPlayer.set(player, scene);
    holdPlayer(player, true);
    scene.task = everyTick(scene, (tick) => {
      if (scenesByPlayer.get(player) !== scene) return true;
      if (!staysInScene(player) || away(player)) {
        clearBoss(player);
        player.getPacketSender().sendEntityHintRemoval();
        return true;
      }
      if (tick < arrivalTicks) {
        onTick?.(tick);
        return false;
      }
      if (tick === arrivalTicks) {
        scene.held = false;
        holdPlayer(player, false);
        arrive();
        return false;
      }
      // The boss attacks a tick after it lands (ticks 931 and 1593): the landing's move leaves it awaiting
      // placement for that tick, and combat drops a target taken by an NPC not yet placed.
      engage?.();
      endScene(player);
      return true;
    });
  }

  /**
   * A click on the world does nothing while a boss arrives: Jossik clicked then says nothing (rsprox.com
   * 1a591ab3cbb643cba9f693cd25873639 tick 1640). Ours: the click is dropped, where live keeps it until the player is let
   * go (the same recording, ticks 1521-1522 and 1644-1647). Not the shared holdSceneClicks: the scene has no box of its own
   * for Escape, the tabs and the run orb to break off, so those, prayers and taking worn items off answer at once, as on any tick.
   */
  function holdWorldClicks(event) {
    if (scenesByPlayer.get(event.player)?.held) event.handled = true;
  }

  /** Ends the player's scene, if one is running: its task stops, the hold goes and the camera is given back. */
  function endScene(player) {
    const scene = scenesByPlayer.get(player);
    if (!scene) return;
    scenesByPlayer.delete(player);
    scene.task?.stop?.();
    if (scene.held) holdPlayer(player, false);
    player.getPacketSender().sendCameraReset();
  }

  /**
   * Capture HorrorFromTheDeep ticks 922-931 (and 1403-1412): once Jossik's talk ends a dagannoth
   * (976) rises from the water (DAGANNOTH_JR_EMERGENCES) with a hint arrow and its chittering, and the
   * camera looks at that tile, then a tile further east every 2 ticks, while it walks ashore and takes its
   * next forms (977, 978, then 979 at 6). 8 ticks in it lands near the player and attacks; the camera is
   * given back the tick after.
   */
  function spawnDagannoth(player) {
    // A stale spawn (logged out mid-fight, interrupted conversation) must not
    // leave two dagannoths in the room; replace everything tracked for them.
    clearBoss(player);
    const rises = DAGANNOTH_JR_EMERGENCES[Math.floor(Math.random() * DAGANNOTH_JR_EMERGENCES.length)];
    const npc = spawnOwned(player, DAGANNOTH_JR_ID, rises);
    if (!npc) return;
    setEmerging(npc, true);
    npc.setNpcTransformationId?.(DAGANNOTH_JR_SPAWN_ID);
    bossesByPlayer.set(player, npc);
    const sender = player.getPacketSender();
    sender.sendEntityHint(npc);
    sender.sendSoundEffect(DAGANNOTH_ARRIVAL_SOUND, 1, 0);
    const followCamera = (tick) => sender.sendCameraLookAt(rises.x + tick / 2, rises.y, 10, CAMERA_RATES);
    followCamera(0);
    runScene(player, DAGANNOTH_JR_ARRIVAL_TICKS, {
      onTick(tick) {
        if (rises.walks && DAGANNOTH_JR_WALK_TICKS.has(tick)) stepAshore(npc);
        if (tick % 2 !== 0) return;
        followCamera(tick);
        const form = DAGANNOTH_JR_FORMS.get(tick);
        if (form !== undefined) npc.setNpcTransformationId?.(form);
      },
      arrive() {
        followCamera(DAGANNOTH_JR_ARRIVAL_TICKS);
        // With no free tile near the player it comes ashore where it stands, not left in the scene's hold.
        land(npc, dagannothLanding(player, npc) ?? npc.getLocation());
        watchDagannoth(player, npc);
      },
      engage: () => npc.getCombat?.()?.attack(player),
    });
  }

  /** Lets go of a boss that is no longer in the world though nobody was credited with its death. */
  function forgetBoss(player, npc) {
    if (bossesByPlayer.get(player) !== npc) return;
    clearBoss(player);
    player.getPacketSender().sendEntityHintRemoval();
  }

  /** It leaves after ten minutes; Jossik's talk then begins the fight again. */
  function watchDagannoth(player, npc) {
    everyTick(npc, (tick) => {
      if (bossesByPlayer.get(player) !== npc) return true;
      const gone = npc.isRegistered?.() === false;
      if (!gone && (tick < DAGANNOTH_JR_STAYS_TICKS || (npc.getHitpoints?.() ?? 1) <= 0)) return false;
      forgetBoss(player, npc);
      return true;
    });
  }

  /**
   * Where the dagannoth lands: a free tile 2-4 tiles from the player that it can see them from, picked at
   * random. The two recorded landings were 2518,4636 and 2513,4634 with the player on 2517,4633 both times.
   */
  function dagannothLanding(player, npc) {
    const at = player.getLocation();
    const area = player.getPrivateArea?.() ?? null;
    const size = npc.getSize?.() ?? 1;
    const { RegionManager } = api.core;
    const { min, max } = DAGANNOTH_JR_LANDING_RANGE;
    const free = (x, y) => {
      for (let dx = 0; dx < size; dx++) {
        for (let dy = 0; dy < size; dy++) {
          if (RegionManager.blocked(new Location(x + dx, y + dy, at.getZ()), area)) return false;
        }
      }
      return true;
    };
    const tiles = [];
    for (let dx = -max; dx <= max; dx++) {
      for (let dy = -max; dy <= max; dy++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < min) continue;
        const tile = new Location(at.getX() + dx, at.getY() + dy, at.getZ());
        if (!free(tile.getX(), tile.getY())) continue;
        if (!RegionManager.canProjectileAttackReturn(tile, at, size, area)) continue;
        tiles.push(tile);
      }
    }
    return tiles.length > 0 ? tiles[Math.floor(Math.random() * tiles.length)] : null;
  }

  /**
   * After Jossik's "That was one of its babies..." the camera moves over the cave (2514,4645, height 500). A tick
   * later it looks at 2509,4644, the chittering sounds from 2506,4642 and the hint arrow marks the mother (rsprox.com
   * bddf481588aa420ea6249abd7f2f843b ticks 2157-2167, and three more). She walks out of the water there in her emerge
   * forms (see MOTHER_EMERGE_FORMS), and 8 ticks later lands (MOTHER_LANDINGS), white (983), and attacks; the camera
   * is given back a tick after that.
   */
  function summonMother(player) {
    clearBoss(player);
    const sender = player.getPacketSender();
    sender.sendCameraMoveTo(2514, 4645, 500, CAMERA_RATES);
    let npc = null;
    const rise = () => {
      npc = spawnOwned(player, DAGANNOTH_MOTHER_ID, MOTHER_EMERGE_TILE);
      if (npc) {
        setEmerging(npc, true);
        npc.setNpcTransformationId?.(MOTHER_EMERGE_FORMS.get(0));
        bossesByPlayer.set(player, npc);
        sender.sendEntityHint(npc);
      }
      sender.sendAreaSound(MOTHER_SCENE_SOUND.id, MOTHER_SCENE_SOUND.x, MOTHER_SCENE_SOUND.y, MOTHER_EMERGE_TILE.z, 1, 0, AREA_SOUND_RADIUS);
      sender.sendCameraLookAt(2509, 4644, 100, CAMERA_RATES);
    };
    runScene(player, MOTHER_ARRIVAL_TICKS, {
      onTick(tick) {
        if (tick === MOTHER_RISE_TICK) return rise();
        const risen = tick - MOTHER_RISE_TICK;
        if (npc && MOTHER_WALK_TICKS.has(risen)) stepAshore(npc);
        const form = MOTHER_EMERGE_FORMS.get(risen);
        if (form !== undefined) npc?.setNpcTransformationId?.(form);
      },
      arrive: () => npc && motherArrives(player, npc),
      engage: () => npc?.getCombat?.()?.attack(player),
    });
  }

  function motherArrives(player, npc) {
    const landing = MOTHER_LANDINGS[Math.floor(Math.random() * MOTHER_LANDINGS.length)];
    land(npc, new Location(landing.x, landing.y, landing.z));
    const state = { npc, ticks: 0, next: MOTHER_FIRST_PHASE_TICKS, phase: 0, task: null };
    motherPhasesByPlayer.set(player, state);
    npc.setNpcTransformationId?.(MOTHER_PHASES[state.phase].npcId);
    startMotherPhaseTask(player, state);
  }

  /**
   * While a boss climbs out of the water the scene alone moves it: the map blocks the cave's water to every
   * walker, so its steps ignore collision, and it neither walks home nor fights.
   */
  function setEmerging(npc, emerging) {
    npc.setScriptedMovement?.(emerging);
    if (emerging) npc.setFlag?.(IGNORE_CLIPPING_FLAG, true);
    else npc.removeFlag?.(IGNORE_CLIPPING_FLAG);
  }

  /** One tile east, toward the shore; it goes out with the form set on the same tick, as recorded. */
  function stepAshore(npc) {
    npc.getMovementQueue?.()?.walkStep?.(1, 0);
  }

  /** A boss's landing beside the fight: its spawn tile moves too, so aggression and retreat are measured from there. */
  function land(npc, tile) {
    setEmerging(npc, false);
    npc.moveTo?.(tile);
    npc.setSpawnPosition?.(tile);
  }

  function clearBoss(player) {
    endScene(player);
    // Tracked spawn plus any of ours the map lost (a relog mid-fight leaves the
    // NPC behind): never let two dagannoths share the room. The boss is spawned
    // beside the player and the fight never leaves the room, so the region-indexed
    // near lookup is enough; the old full-world scan ran for every player's death.
    const tracked = bossesByPlayer.get(player);
    if (tracked) api.removeNpc(tracked);
    bossesByPlayer.delete(player);
    motherPhasesByPlayer.get(player)?.task?.stop?.();
    motherPhasesByPlayer.delete(player);
    // A dagannoth only exists once the lighthouse is fixed (both spawn actions
    // require it). The death and logout hooks run for every player, so skip the
    // lookup for the players it can never concern.
    if (quest.getStage(player) < STAGE_REPAIRED_LIGHTHOUSE) return;
    for (const npc of api.core.World.getNpcsNear(player.getLocation(), 32, null)) {
      const npcId = npc?.getId?.();
      if ((npcId === DAGANNOTH_JR_ID || MOTHER_IDS.has(npcId)) && npc.getOwner?.() === player) {
        api.removeNpc(npc);
      }
    }
  }

  /** Gunnjorn's key hand-out, the dagannoth spawns and the terminal completion action. */
  function handleAction(event) {
    const { player, npcId, stepId } = event;
    if (!player) return;
    if (Talk.endsAtStep(event)) return;
    if (npcId === GUNNJORN_NPC_ID && (stepId === "Wh6Z8x" || stepId === "fpqzrz")) {
      if (freeSlots(player) < 1 || ownsAnywhere(api, player, LIGHTHOUSE_KEY)) {
        // Ours: the pack filled up while he talked, or the lost key turned up. No key, and he doesn't say "Here you go."
        event.handled = true;
        event.end = true;
        if (freeSlots(player) < 1) player.getInventory().full?.();
        return;
      }
      player.getInventory().adds(LIGHTHOUSE_KEY, 1);
      setFlag(player, FLAG_KEY_GIVEN, true);
      return;
    }
    if (npcId === JOSSIK_DUNGEON_ID && stepId === SPAWN_DAGANNOTH_ACTION_ID) {
      if (quest.getStage(player) < STAGE_REPAIRED_LIGHTHOUSE) return;
      if (quest.getStage(player) >= STAGE_DEFEATED_DAGANNOTH) return;
      spawnDagannoth(player);
      return;
    }
    if (npcId === JOSSIK_DUNGEON_ID && stepId === SPAWN_MOTHER_ACTION_ID) {
      if (quest.getStage(player) < STAGE_DEFEATED_DAGANNOTH || quest.isComplete(player)) return;
      summonMother(player);
      return;
    }
    if (stepId === BOOKCASE_QUESTION_ID) {
      event.box = { statement: true };
      return;
    }
    if (stepId === WALL_PLACE_ACTION_ID) {
      event.handled = true;
      placeWallPiece(player);
      return;
    }
    if (stepId === COMPLETE_ACTION_ID) {
      if (!quest.isComplete(player)) quest.complete(player);
      return;
    }
    const godBook = GOD_BOOK_ACTIONS.get(stepId);
    if (godBook !== undefined) {
      event.handled = true;
      if (hasFlag(player, FLAG_BOOK_CLAIMED)) return;
      if (casketStored(player)) {
        // Ours: put away while he talked. He says what he says to one who comes without it, and gives nothing.
        event.steps = [{ player: "I have it stored safely." }, { npc: "Well, bring it here and let's take a look at it!" }, { type: "end" }];
        return;
      }
      // The casket is handed over; if it was lost the dialogue says Jossik
      // already picked it up, so nothing is consumed.
      if (hasItem(player, RUSTY_CASKET)) player.getInventory().deleteNumber(RUSTY_CASKET, 1);
      if (freeSlots(player) < 1) {
        player.sendMessage("You need an open inventory space to take the book.");
        event.end = true;
        return;
      }
      player.getInventory().adds(godBook, 1);
      setFlag(player, FLAG_BOOK_CLAIMED, true);
      api.emitCustomEvent("jossik:book-claimed", { player, itemId: godBook });
      return;
    }
    const book = BOOK_ACTIONS.get(stepId);
    if (book === undefined && stepId !== "yT1TRy") return;
    // Ours: a book the player still has anywhere is not handed out again.
    const wanted = missingBooks(player).filter((itemId) => book === undefined || itemId === book);
    if (!wanted.length) player.sendMessage("There is nothing else of interest here.");
    else if (freeSlots(player) >= wanted.length) for (const itemId of wanted) player.getInventory().adds(itemId, 1);
  }

  function handleNpcDeath(event) {
    const player = event.killer;
    if (!player || player.isPlayer?.() === false) return;
    const mother = motherPhaseFor(event.npc);
    if (mother) {
      const owner = event.npc.getOwner?.();
      if (player !== owner || motherPhasesByPlayer.get(owner) !== mother) return;
      mother.task?.stop?.();
      motherPhasesByPlayer.delete(owner);
      if (bossesByPlayer.get(owner) === event.npc) bossesByPlayer.delete(owner);
      if (quest.getStage(owner) >= STAGE_DEFEATED_DAGANNOTH && !quest.isComplete(owner)) {
        quest.complete(owner);
        owner.getPacketSender().sendEntityHintRemoval();
        // Ours: a player who died with her, is leaving by a teleport or is being moved goes where that takes them.
        if (away(owner)) return;
        // Transcript: "(The player is teleported to outside the strange wall.)", then the player and Jossik's
        // lines. Capture tick 2396: the real basement south of the wall, and the hint arrow goes.
        owner.moveTo(COMPLETION_LANDING);
        // The variant's first two steps are the completion and the teleport, done here; the rest is the spoken lines, which
        // come as the scroll closes (rsprox.com bddf481588aa420ea6249abd7f2f843b tick 2614).
        require("../QuestRuntime").afterCompletionScroll(owner, () => !away(owner) && play(owner, JOSSIK_DUNGEON_ID, MOTHER_KILLED_VARIANT,
          (steps) => steps.filter((step) => step.type !== "action")));
      }
      return;
    }
    if (bossesByPlayer.get(player) !== event.npc || event.npc?.getOwner?.() !== player) return;
    bossesByPlayer.delete(player);
    motherPhasesByPlayer.get(player)?.task?.stop?.();
    if (motherPhasesByPlayer.get(player)?.npc === event.npc) motherPhasesByPlayer.delete(player);
    if (event.npcId === DAGANNOTH_JR_ID && quest.getStage(player) === STAGE_REPAIRED_LIGHTHOUSE) {
      // Capture tick 1574: stage 5 as it dies, the hint arrow goes, and the talk with Jossik opens at the
      // player's "Okay, now that the creature's dead..." (the variant's first line ends his basement talk).
      quest.setStage(player, STAGE_DEFEATED_DAGANNOTH);
      player.getPacketSender().sendEntityHintRemoval();
      if (away(player)) return;
      play(player, JOSSIK_DUNGEON_ID, DAGANNOTH_KILLED_VARIANT, (steps) => steps.slice(1));
    }
  }

  function motherPhaseFor(npc) {
    const owner = npc?.getOwner?.();
    const state = motherPhasesByPlayer.get(owner);
    return state?.npc === npc ? state : null;
  }

  /** The style of a hit as the mother's colours name them: "melee", "ranged", a spell's element, or null. */
  function weaknessHitBy(hit, combatType) {
    const { CombatType } = api.core;
    if (combatType === CombatType.MELEE) return "melee";
    if (combatType === CombatType.RANGED) return "ranged";
    if (combatType !== CombatType.MAGIC) return null;
    // While the hit is rolled only its cast has the spell.
    const spell = hit.getSpellContext?.()?.spell ?? hit.getSpell?.();
    return ELEMENTAL_SPELLS.get(spell?.spellId?.()) ?? null;
  }

  /**
   * Only the weakness of the colour she has as a hit is rolled hurts her. rsprox.com bddf481588aa420ea6249abd7f2f843b
   * (rev 243): the wrong spells are 0s that pay their own experience alone (ticks 2197-2302), and what was cast at the
   * right colour still lands in full on the tick she changes (2192-2194, 2312-2314, 2372-2374).
   */
  function motherImmune(event) {
    const state = motherPhaseFor(event.npc);
    if (!state || !event.attacker || event.attacker !== event.npc.getOwner?.()) return;
    if (weaknessHitBy(event.hit, event.combatType) !== MOTHER_PHASES[state.phase].weakness) event.immune = true;
  }

  function startMotherPhaseTask(player, state) {
    class MotherPhaseTask extends api.core.Task {
      constructor() {
        super(1, state, false);
      }
      execute() {
        if (motherPhasesByPlayer.get(player) !== state || quest.getStage(player) >= STAGE_COMPLETE
          || state.npc.getOwner?.() !== player || !state.npc.isRegistered?.()) {
          this.stop();
          if (motherPhasesByPlayer.get(player) === state && !state.npc.isRegistered?.()) forgetBoss(player, state.npc);
          return;
        }
        state.ticks++;
        if (state.ticks < state.next) return;
        state.ticks = 0;
        state.next = MOTHER_PHASE_TICKS;
        state.phase = (state.phase + 1) % MOTHER_PHASES.length;
        state.npc.setNpcTransformationId?.(MOTHER_PHASES[state.phase].npcId);
        state.npc.forceChat?.(MOTHER_PHASES[state.phase].overhead);
        const at = state.npc.getLocation();
        player.getPacketSender().sendAreaSound(MOTHER_CHANGE_SOUND, at.getX(), at.getY(), at.getZ(), 1, 0, AREA_SOUND_RADIUS);
        player.sendMessage(`The Dagannoth changes to ${MOTHER_PHASES[state.phase].colour}...`);
      }
    }
    state.task = new MotherPhaseTask();
    api.core.TaskManager.submit(state.task);
  }

  /**
   * Opens a doorway or strange-wall door through the Doors plugin (door:open), which carries the player
   * across; without it (a test), steps the player onto `crossTo` itself.
   */
  function passThrough(player, object, crossTo) {
    const request = { player, object, handled: false };
    if (object) api.emitCustomEvent("door:open", request);
    if (!request.handled) player.moveTo(crossTo);
  }

  function doorwayAt(tile) {
    return api.core.MapObjects?.get?.(LIGHTHOUSE_DOOR_ID, new Location(tile.x, tile.y, tile.z), null) ?? null;
  }

  /**
   * The key used on the front door (rsprox.com 1a591ab3cbb643cba9f693cd25873639 tick 907): it is used up, the door is
   * unlocked for good, and with the bridge fixed the quest is on stage 2 at once, without a word with Larrissa.
   */
  function unlockLighthouse(player) {
    player.getInventory().deleteNumber(LIGHTHOUSE_KEY, 1);
    setFlag(player, FLAG_DOOR_UNLOCKED, true);
    player.sendMessage("You unlock the Lighthouse front door.");
    if (bridgesFixed(player) && quest.getStage(player) === STAGE_STARTED) quest.setStage(player, STAGE_ENTERED_LIGHTHOUSE);
  }

  function handleLighthouseKey(event) {
    const { player, itemId, location } = event;
    if (itemId !== LIGHTHOUSE_KEY || location?.x !== LIGHTHOUSE_DOOR_TILE.x || location?.y !== LIGHTHOUSE_DOOR_TILE.y) return;
    if (hasFlag(player, FLAG_DOOR_UNLOCKED) || !hasItem(player, LIGHTHOUSE_KEY)) return;
    event.handled = true;
    unlockLighthouse(player);
  }

  /** Whether the player may go in at stage 1, saying why not when they can't. */
  function mayEnterBeforeStage2(player) {
    if (!hasFlag(player, FLAG_DOOR_UNLOCKED)) {
      if (!hasItem(player, LIGHTHOUSE_KEY)) {
        player.sendMessage("This door is locked securely shut.");
        return false;
      }
      // Ours: a click with the key in the pack uses it, as using it on the door does.
      unlockLighthouse(player);
      return false;
    }
    if (!bridgesFixed(player)) {
      play(player, NpcIdentifiers.LARRISSA, DOOR_BEFORE_BRIDGE_VARIANT);
      return false;
    }
    quest.setStage(player, STAGE_ENTERED_LIGHTHOUSE);
    return true;
  }

  /**
   * The lighthouse doorway: the real one (2509,3636) and the copy's (2445,4596). Capture
   * HorrorFromTheDeep ticks 599-615: from stage 2 the real doorway puts the player on the copy's
   * matching tile outside its doorway, and the copy's puts them on the real doorway's inside tile;
   * a tick later that doorway opens and they step through it. Once the quest is complete the
   * real doorway is an ordinary walk-through.
   */
  function handleLighthouseDoor(event) {
    const { player, location } = event;
    const copy = location?.x === COPY_DOOR_TILE.x && location?.y === COPY_DOOR_TILE.y && location?.z === COPY_DOOR_TILE.z;
    const tile = copy ? COPY_DOOR_TILE : LIGHTHOUSE_DOOR_TILE;
    const from = player.getLocation();
    if (location?.x !== tile.x || location?.y !== tile.y || location?.z !== tile.z
      || from.getX() !== tile.x || from.getZ() !== tile.z
      || (from.getY() !== tile.y - 1 && from.getY() !== tile.y)) return;
    event.handled = true;
    const stage = quest.getStage(player);
    if (!copy && stage < STAGE_ENTERED_LIGHTHOUSE && !mayEnterBeforeStage2(player)) return;
    const outside = from.getY() < tile.y;
    const crossTo = (at) => new Location(at.x, outside ? at.y : at.y - 1, at.z);
    const questing = quest.getStage(player) < STAGE_COMPLETE;
    // Out of the copy, or into it while the quest runs: to the other doorway, which then opens.
    if (copy ? !outside : outside && questing) {
      const target = copy ? LIGHTHOUSE_DOOR_TILE : COPY_DOOR_TILE;
      player.moveTo(copy ? fromLighthouseCopy(from) : toLighthouseCopy(from));
      everyTick(player, () => {
        const here = player.getLocation();
        // Ours: the doorway stays shut for a player who has logged out, died or begun a teleport or a forced move since.
        if (player.isRegistered?.() !== false && !away(player) && here.getX() === target.x && here.getZ() === target.z
          && here.getY() === (outside ? target.y - 1 : target.y)) {
          passThrough(player, event.object && doorwayAt(target), crossTo(target));
        }
        return true;
      });
      return;
    }
    passThrough(player, event.object ?? null, crossTo(tile));
  }

  /** The bookcase asks which of its books to take (Transcript:Horror from the Deep). */
  function handleBookcase(event) {
    event.handled = true;
    play(event.player, JOSSIK_DUNGEON_ID, BOOKCASE_VARIANT);
  }

  /**
   * The strange wall's far doors, in the cave copy (y 4627) and the real basement (y 10003). Capture
   * HorrorFromTheDeep ticks 752-987: shut until all six offerings are in; then the far right one
   * (4545) opens only from the south and the far left one (4546) only from the north.
   */
  function handleFarStrangeDoor(event) {
    const { player } = event;
    event.handled = true;
    if (!wallComplete(player)) {
      player.sendMessage("You cannot see any way to move this part of the wall...");
      return;
    }
    const from = player.getLocation();
    const wall = event.location;
    const south = from.getY() < wall.y;
    if (south !== (event.objectId === ObjectIdentifiers.STRANGE_WALL_3)) {
      player.sendMessage("This door cannot be opened from this side.");
      return;
    }
    passThrough(player, event.object ?? null, new Location(wall.x, south ? wall.y : wall.y - 1, from.getZ()));
  }

  // Ladder IDs are reused throughout the world; the shared climb event reaches
  // ladderMove, which scopes this quest's destinations by object and location.
  function handleObjectInteraction(event) {
    if (event.objectId === LIGHTHOUSE_DOOR_ID) return handleLighthouseDoor(event);
    if (STRANGE_WALL_MID_IDS.has(event.objectId)) return studyStrangeWall(event);
    if (event.objectId === BOOKCASE_ID) return handleBookcase(event);
    if (STRANGE_WALL_FAR_IDS.has(event.objectId)) return handleFarStrangeDoor(event);
  }

  function handleBridgePlank(event) {
    const { player } = event;
    event.handled = true;
    if (quest.getStage(player) <= 0) {
      player.sendMessage("You have no reason to do that.");
      return;
    }
    if (event.itemId !== PLANK) {
      mesbox(player, "That won't help fix the bridge.");
      return;
    }
    const side = event.objectId === ObjectIdentifiers.BROKEN_BRIDGE ? FLAG_BRIDGE_LEFT : FLAG_BRIDGE_RIGHT;
    if (hasFlag(player, side)) {
      player.sendMessage("You have already fixed this half of the bridge.");
      return;
    }
    if (!hasItem(player, STEEL_NAILS, BRIDGE_NAILS)) {
      player.sendMessage(`You need ${BRIDGE_NAILS} steel nails to attach the plank with.`);
      return;
    }
    if (!hasItem(player, HAMMER)) {
      player.sendMessage("You need a hammer to hammer the nails in with.");
      return;
    }
    player.getInventory().deleteNumber(PLANK, 1);
    player.getInventory().deleteNumber(STEEL_NAILS, BRIDGE_NAILS);
    setFlag(player, side, true);
    const other = side === FLAG_BRIDGE_LEFT ? FLAG_BRIDGE_RIGHT : FLAG_BRIDGE_LEFT;
    // Capture HorrorFromTheDeep ticks 316 and 337: a message box, with the smithing animation.
    player.performAnimation?.(new api.core.Animation(PLANK_ANIMATION));
    mesbox(player, hasFlag(player, other)
      ? "You have now made a makeshift walkway over the bridge."
      : "You create half a makeshift walkway out of the plank.");
  }

  function mesbox(player, text) {
    player.getDialogueManager().startDialogues(new api.core.DialogueChainBuilder().add(new api.core.StatementDialogue(0, text)));
  }

  /**
   * Capture HorrorFromTheDeep tick 667: with the torch tarred, lit and its lens mended, the message and
   * stage 4, and the player is on the real top floor's matching tile (the lit lamp's).
   */
  function checkLighthouseRepaired(player) {
    if (!hasFlag(player, FLAG_TAR) || !hasFlag(player, FLAG_GLASS) || !hasFlag(player, FLAG_LIGHT)) return;
    player.sendMessage("You have managed to repair the lighthouse torch!");
    if (quest.getStage(player) < STAGE_REPAIRED_LIGHTHOUSE) {
      quest.setStage(player, STAGE_REPAIRED_LIGHTHOUSE);
    }
    const here = player.getLocation();
    if (inLighthouseCopy(here.getX(), here.getY())) player.moveTo(fromLighthouseCopy(here));
  }

  function handleLightingMechanism(event) {
    const { player, itemId } = event;
    if (itemId === SWAMP_TAR) {
      event.handled = true;
      if (hasFlag(player, FLAG_TAR)) {
        player.sendMessage("You have already put tar on the torch.");
        return;
      }
      setFlag(player, FLAG_TAR, true);
      player.getInventory().deleteNumber(SWAMP_TAR, 1);
      player.sendMessage("You use the swamp tar to make the torch flammable again.");
      return;
    }
    if (itemId === TINDERBOX) {
      event.handled = true;
      if (hasFlag(player, FLAG_LIGHT)) {
        player.sendMessage("You have already lit the torch.");
        return;
      }
      if (!hasFlag(player, FLAG_TAR)) {
        player.sendMessage("The torch does not seem to be flammable...");
        return;
      }
      setFlag(player, FLAG_LIGHT, true);
      player.sendMessage("You light the torch with your tinderbox.");
      checkLighthouseRepaired(player);
      return;
    }
    if (itemId === MOLTEN_GLASS) {
      event.handled = true;
      if (hasFlag(player, FLAG_GLASS)) {
        player.sendMessage("You have already repaired the lens.");
        return;
      }
      setFlag(player, FLAG_GLASS, true);
      player.getInventory().deleteNumber(MOLTEN_GLASS, 1);
      player.sendMessage("You use the molten glass to repair the lens.");
      checkLighthouseRepaired(player);
    }
  }

  function wallPieceFor(itemId) {
    for (const rune of WALL_RUNES) {
      if (rune.itemId === itemId) return rune;
    }
    const definition = ItemDefinition.forId(itemId);
    const name = String(definition?.getName?.() ?? "").toLowerCase();
    if (name.endsWith("arrow") && !name.includes("ogre") && !name.includes("training")) {
      return {
        bit: FLAG_WALL_ARROW,
        variant: "returning-to-larrissa-using-a-valid-arrow-on-the-strange-wall",
        place: "You place an arrow into the slot in the wall.",
        already: "There is no space to put an arrow into the wall.",
      };
    }
    if (SWORD_NAME_PATTERN.test(name) && !name.includes("rusty") && !name.includes("prop")) {
      return {
        bit: FLAG_WALL_SWORD,
        variant: "returning-to-larrissa-using-a-valid-sword-on-the-strange-wall",
        place: "You place a sword into the slot in the wall.",
        already: "There is no space to put a weapon into the wall.",
      };
    }
    return null;
  }

  /**
   * An offering for the strange wall's middle doors. Capture HorrorFromTheDeep ticks 779-825: the
   * player's "I don't think I'll get that back if I put it in there.", then "Really place the ...
   * into the door?"; Yes takes one and says so ("slot", where the Wiki's rune lines say "slow"), and
   * the sixth adds "You hear the sound of something moving within the wall.".
   */
  function handleStrangeWall(event) {
    const { player, itemId } = event;
    const piece = wallPieceFor(itemId);
    if (!piece) return;
    event.handled = true;
    if (quest.getStage(player) < STAGE_REPAIRED_LIGHTHOUSE) {
      player.sendMessage("You cannot see any way to move this part of the wall...");
      return;
    }
    if (hasFlag(player, piece.bit)) {
      player.sendMessage(piece.already);
      return;
    }
    pendingWallPieces.set(player, { itemId, piece });
    const placeOnYes = (steps) => steps.map((step) => step.type !== "choice" ? step : {
      ...step,
      options: step.options.map((option) => option.text === "Yes"
        ? { ...option, steps: [{ type: "action", id: WALL_PLACE_ACTION_ID, text: "" }] }
        : option),
    });
    play(player, JOSSIK_DUNGEON_ID, piece.variant, placeOnYes);
  }

  function placeWallPiece(player) {
    const pending = pendingWallPieces.get(player);
    pendingWallPieces.delete(player);
    if (!pending || !hasItem(player, pending.itemId) || hasFlag(player, pending.piece.bit)) return;
    player.getInventory().deleteNumber(pending.itemId, 1);
    setFlag(player, pending.piece.bit, true);
    player.sendMessage(pending.piece.place);
    if (wallComplete(player)) {
      player.sendMessage("You hear the sound of something moving within the wall.");
      player.getPacketSender().sendSoundEffect(WALL_OPENED_SOUND, 1, 0);
    }
  }

  /**
   * Study: the wall's metal door close up (horror_metaldoor). Capture HorrorFromTheDeep ticks 763, 796 and
   * 827: before each open, every slot's model is set, empty until its offering is in (#7645: the cache's
   * own models are the filled ones, so without this every slot showed lit).
   */
  function studyStrangeWall(event) {
    event.handled = true;
    const { player } = event;
    const sender = player.getPacketSender();
    for (const slot of METAL_DOOR_SLOTS) {
      sender.sendInterfaceRawModel((METAL_DOOR_INTERFACE << 16) | slot.component,
        hasFlag(player, slot.bit) ? slot.filled : slot.empty);
    }
    sender.sendInterface(METAL_DOOR_INTERFACE);
  }

  /** Wiki (Rusty casket): dropped, it can't be taken back, by hand or with Telekinetic Grab; Jossik has it. */
  function refuseCasket(event) {
    if (event.groundItemId !== RUSTY_CASKET) return;
    event.handled = true;
    event.player.sendMessage("It is too old and fragile to pick up.");
  }

  function handleItemOnObject(event) {
    if (BRIDGE_IDS.has(event.objectId)) return handleBridgePlank(event);
    if (LIGHTING_MECHANISM_IDS.has(event.objectId)) return handleLightingMechanism(event);
    if (STRANGE_WALL_MID_IDS.has(event.objectId)) return handleStrangeWall(event);
    if (event.objectId === LIGHTHOUSE_DOOR_ID) return handleLighthouseKey(event);
  }

  function handleLogout({ player }) {
    if (player) {
      clearBoss(player);
      clearLighthouseJossik(player);
    }
  }

  function handlePlayerDeath({ player }) {
    if (!player) return;
    if (bossesByPlayer.has(player)) player.getPacketSender().sendEntityHintRemoval();
    clearBoss(player);
  }

  function handleLogin({ player }) {
    syncAuxiliaryState(player);
    spawnLighthouseJossik(player);
    refreshQuestList(player);
  }

  api.persistAttribute(ATTR_FLAGS);

  quest = registerQuest(api, {
    combatNpcIds: () => [DAGANNOTH_JR_ID, ...MOTHER_PHASES.map(form => form.npcId)],
    key: "horror_from_the_deep",
    name: "Horror from the Deep",
    varpId: VARP_HORROR_FROM_THE_DEEP,
    varbitId: VARBIT_HORROR_FROM_THE_DEEP,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 2,
    // The scroll's title, the casket's model with its zoom and place, these lines and the jingle ("quest complete 1"):
    // rsprox.com 5d4fad13f5f447e281cab63cdba12507 tick 15096, and the other three recordings.
    completionJingleId: 152,
    completionJingleLengthMs: 6325,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    scrollTitle: "You have survived the Horror from the Deep!",
    xpRewards: [
      { skillId: Skill.STRENGTH.getIndex(), amount: 4662, label: "Strength" },
      { skillId: Skill.RANGED.getIndex(), amount: 4662, label: "Ranged" },
      { skillId: Skill.MAGIC.getIndex(), amount: 4662, label: "Magic" },
    ],
    rewardItemId: RUSTY_CASKET,
    rewardItemLabel: "A Damaged Book",
    buildJournal,
    onReward: grantReward,
  });

  api.onCustomEvent("player:bootstrap-complete", handleBootstrapComplete);
  api.onCustomEvent("quest:stage-changed", handleStageChanged);
  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onNpcInteraction("Jossik", { "Talk-to": talkToJossik, Rewards: askForRewards });
  api.onNpcInteraction("Gunnjorn", { "Talk-to": talkToGunnjorn });
  api.onNpcInteraction("Larrissa", { "Talk-to": talkToLarrissa });
  api.onCustomEvent("npc-dialogue:hook", handleStartHook);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:choice", Talk.holdChoice);
  api.onCustomEvent("npc-dialogue:menu", Talk.holdMenu);
  api.onCustomEvent("npc-dialogue:line", setRecordedHead.bind(null, HEAD_PAGES));
  api.onCustomEvent("npc-dialogue:line", handleLarrissaLine);
  api.onCustomEvent("npc-dialogue:line", Talk.holdLine); // the last of them: it holds what the others set
  api.onCustomEvent("ladders:climb", handleLadderClaim);
  api.onNpcDeath(handleNpcDeath);
  api.onNpcImmune([...MOTHER_IDS], motherImmune);
  api.registerNpcCombatMethodProvider([...MOTHER_IDS], motherCombat(api.core), { singleton: false });
  api.onObjectInteraction(handleObjectInteraction);
  api.onItemOnObject(handleItemOnObject, { noted: false });
  api.onGroundItemPickup(refuseCasket, { atCast: true });
  api.onPlayerLogout(handleLogout);
  api.onPlayerDeath(handlePlayerDeath);
  api.onPlayerLocationChange(clearBossAfterOwnerExit);
  api.onCustomEvent("player:world-input", holdWorldClicks);
  api.onPlayerLogin(handleLogin);
  api.onCustomEvent("jossik:book-status", prayerbookStatus);
  api.onCanSpawnNpc(vetoLighthouseJossik);
  api.onCustomEvent("npc-drops:roll", filterQuestMotherDrops);

  module.exports._test = {
    filterQuestMotherDrops,
    motherPhasesByPlayer,
    spawnLighthouseJossik,
    clearLighthouseJossik,
    vetoLighthouseJossik,
    JOSSIK_LIGHTHOUSE,
    LIGHTHOUSE_LANDING,
  };
};
