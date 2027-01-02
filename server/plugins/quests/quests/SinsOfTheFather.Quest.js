/**
 * Sins of the Father (members, Myreque #5).
 *
 * The words come from the "Sins of the Father" transcript page; this plugin
 * supplies the variant selection for the quest's cast, the prose-condition
 * answers, the start hook, the Slepe Sleeper Plague investigation (Hameln,
 * Carl's barrel, the eavesdrop and the Kroy fight), the Paterdomus/Haunted
 * Woods meeting, the Ivan escort, the Icyene Graveyard mausoleum puzzle, the
 * Myreque convincing, the Meiyerditch laboratory (mutated bloodveld and
 * Haemalchemy volume 2), the vyre noble disguise chain (Trader Sven, Polmafi,
 * Damien Leucurte), Darkmeyer (Desmodus, Mordan Nikazsi, the Gadderanks prison
 * scene), the Blisterwood Arboretum valve/logs puzzle, the blisterwood weapon
 * crafting and the Vanstrom Klause finale, plus the completion reward and
 * post-quest unlocks (boat travel, tome recovery, the medallion's Darkmeyer
 * destination once this quest is done, and the XP tome's six chapters).
 *
 * Stages are varbit 7255 "myq5" (varp 2712, bits 0-8): every even value 0..138 as live sends it,
 * in Stages.SinsOfTheFather.js. Stages and flags that live writes on a dialogue line are the table
 * in StageLines.SinsOfTheFather.js; cutscenes use Scene.SinsOfTheFather.js. Slepe (barrel, follow,
 * eavesdrop, Kroy, tables) is Slepe.SinsOfTheFather.js, the Haunted Woods meeting
 * Woods.SinsOfTheFather.js, Burgh de Rott to the weapons plan (the graveyard cutscene included)
 * Graveyard.SinsOfTheFather.js and the laboratory Lab.SinsOfTheFather.js. Damien's confrontation,
 * fight and death are Manor.SinsOfTheFather.js; the cracked wall and the prison cutscene are
 * Darkmeyer.SinsOfTheFather.js; the Arboretum and the new weapons Blisterwood.SinsOfTheFather.js.
 * Safalaan's return, Castle Drakan and the escape are Castle.SinsOfTheFather.js, the fight
 * Vanstrom.SinsOfTheFather.js, a death in it Retrieval.SinsOfTheFather.js and the ending
 * Hideout.SinsOfTheFather.js. The boats are the ferries' (world/ferries/Morytania.Ferries.js),
 * from stage 42.
 *
 * The cast stands where the cache's world multinpcs put them (npc-spawns.json), shown per player
 * from the stage and the sub-varbits `syncVisuals` sends: 10347-10351 convinced, 10352 Veliaf's
 * place, 10353/10354 Kroy tables, 10358 Veliaf's graveyard talk, 10359 Trader Sven, 10365 puzzle,
 * 15468 Veliaf at Paterdomus (15467, Ivan in the hideout, is The Blood Moon Rises'). Their ids
 * reach plugins as the resolved child. The hideout's Vertida and Kael are A Taste of Hope's own
 * copies, so 10356/10357 are not sent. Only fighters, followers and scene actors are owner-only.
 * Capture 1637 keeps 13719 ("myq5_lab_sc_unlocked") at 0 for the whole run, so it is not sent.
 * The quest's own sub-bits live in the attribute "quest.sins_of_the_father.bits".
 *
 * Source: OSRS Wiki "Sins of the Father", its Quick guide and
 * Transcript:Sins of the Father; the cache for every id, varbit and
 * placement (lookup-gameval.ts / dump:loc); the wiki location infoboxes for
 * NPC tiles.
 *
 * Gaps / approximations:
 * - The skill requirements (62 Woodcutting, 60 Fletching, 56 Crafting,
 *   52 Agility, 50 Attack, 50 Slayer, 49 Magic) gate the start, plus A Taste
 *   of Hope completion; the warning for a low combat level is computed from
 *   the skill levels.
 * - Carl's follow, the eavesdrop and the fight play in private copies. Kroy's vial draws no puddle
 *   and what it weakens is ours (no stat packets are captured). Tables are the cache's multilocs.
 * - The Ivan escort is the captured four-event Temple Trekking journey, each event
 *   in its own copy of the Trekking map: Trek.SinsOfTheFather.js.
 * - The mausoleum lock is the real cache Kakurasu interface 665: it opens
 *   after the briefing, shows captured row/column sums and accepts OP1 clicks
 *   on buttons 0-24; only a matching grid advances the quest.
 * - Darkmeyer's newcomer bank/shop/attack rules are Access.SinsOfTheFather.js. The
 *   Daeyalt mine and Hallowed Sepulchre entrances sit in their own plugins (both need
 *   this quest done); their during-quest refusal line is still theirs to play.
 * - Damien's magical fires (cast, Stamp-out, damage reduction) are
 *   Fires.SinsOfTheFather.js. The medallion's destination UI belongs to A
 *   Taste of Hope; this plugin only answers the medallion once this quest is
 *   complete.
 */
const { rewardSlot } = require("../../interface/RewardItem");

module.exports = function registerSinsOfTheFatherQuest(api) {
  const {
    Skill,
    Location,
    Equipment,
    ItemIdentifiers,
    NpcIdentifiers,
    ObjectManager,
    MapObjects,
    GameObject,
  } = api.core;
  const { registerQuest, startTranscript, startDialogue, refreshQuestList, loadTranscripts } = require("../QuestRuntime");
  const STAGE = require("./Stages.SinsOfTheFather");
  const createStageLines = require("./StageLines.SinsOfTheFather");
  // Scene.SinsOfTheFather.js, made after the quest's login hook (see the end of this file), so a
  // player saved inside a copy is put out only once their stage has loaded.
  let cutscenes = null;
  let trek = null;
  let slepe = null;
  let lab = null;
  let blisterwood = null;
  let castle = null;
  let vanstrom = null;
  let retrieval = null;
  let hideout = null;

  const PAGE = "Sins of the Father";
  const START_HOOK = "quest:sins-of-the-father:start";
  const PREREQUISITE_KEY = "taste_of_hope";
  const BLOOD_MOON_KEY = "the_blood_moon_rises";
  const BITS_ATTRIBUTE = "quest.sins_of_the_father.bits";
  const TOME_USES_ATTRIBUTE = "quest.sins_of_the_father.tome-chapters";
  const VAMPYRE_NAME_ATTRIBUTE = "quest.sins_of_the_father.vampyre-name";
  const SCHEMA_ATTRIBUTE = "sins-of-the-father:schema";
  const SCHEMA_VERSION = 3;
  const FLAGS_ATTRIBUTE = "sins-of-the-father:flags";
  const TOME_MAX_CHAPTERS = 6;

  // Vanescula gives the player a fake vyre name (OSRS Wiki "Vampyric name") used
  // by the wiki's "[vampyre name]" transcript blanks.
  const VAMPYRE_FIRST_NAMES = [
    "Anaric", "Balnar", "Carnivar", "Dracona", "Epsenti", "Haemar", "Kaerin", "Leardin",
    "Molark", "Morytan", "Noctil", "Remian", "Rumelo", "Sanguinak", "Vanpyrus", "Varniprus",
  ];
  const VAMPYRE_LAST_NAMES = [
    "Caermoran", "Caernivus", "Constantine", "Diaemus", "Draskarin", "Helsing", "Jargarin",
    "Kardava", "Lasarin", "Lugosi", "Mortabel", "Nightshade", "Rasputin", "Sanguine",
    "von Pitt", "von Tyn",
  ];

  // Cache sub-varbits of varp 2712 mirrored so the cache's own scripts follow.
  const VARBIT_KAEL_CONVINCED = 10347;
  const VARBIT_VERTIDA_CONVINCED = 10348;
  const VARBIT_IVAN_CONVINCED = 10349;
  const VARBIT_POLMAFI_CONVINCED = 10350;
  const VARBIT_RADIGAD_CONVINCED = 10351;
  // 0: the Burgh de Rott hideout (8277); 1: Slepe, outside the church (8278); 3: neither.
  const VARBIT_VELIAF_LOCATION = 10352;
  const VARBIT_VELIAF_GRAVEYARD_CHAT = 10358;
  const VARBIT_VELIAF_PATERDOMUS = 15468; // varp 5618; 1 shows 9515 in the temple
  const VARBIT_KROY_TABLE_1 = 10353;
  const VARBIT_KROY_TABLE_2 = 10354;
  const VARBIT_TRADER_SVEN_MET = 10359;
  const VARBIT_PUZZLE_COMPLETED = 10365;

  const BIT_KAEL = 1 << 0;
  const BIT_VERTIDA = 1 << 1;
  const BIT_IVAN = 1 << 2;
  const BIT_POLMAFI = 1 << 3;
  const BIT_RADIGAD = 1 << 4;
  const BIT_VELIAF_ASKED = 1 << 5;
  const BIT_TABLE_1 = 1 << 7;
  const BIT_TABLE_2 = 1 << 8;
  const BIT_TRAIL = 1 << 9; // following Carl / Kroy fight started
  // Bits 10 and 11 are free, though saves may hold them.
  const FLAG_POLMAFI_ASKED = 1 << 0; // in FLAGS_ATTRIBUTE: 10350 reads 1 until he is convinced
  const CONVINCED_MASK = BIT_KAEL | BIT_VERTIDA | BIT_IVAN | BIT_POLMAFI | BIT_RADIGAD;
  // Bits 20-31 are the Arboretum's valve and gallon fields (Blisterwood.SinsOfTheFather.js).

  // ---------------------------------------------------------------------------
  // NPCs
  // ---------------------------------------------------------------------------

  // Each set holds the ids a click can resolve to, the world multinpcs' children included.
  const VELIAF_IDS = new Set([
    NpcIdentifiers.VELIAF_HURTZ, // 989
    NpcIdentifiers.VELIAF_HURTZ_2, // 5048
    15879,
    15885,
    9489, // Slepe, Paterdomus, woods, boathouse, graveyard
    9521, // graveyard during the Castle fight (Talk-to, Collect)
    9522, // hideout after the escape
    9523, // Crombwick Manor after Damien
    9529, // cutscene, after the Damien fight
  ]);
  const SAFALAAN_IDS = new Set([
    NpcIdentifiers.SAFALAAN_HALLOW, // 3775
    NpcIdentifiers.SAFALAAN_HALLOW_2, // 8216
    NpcIdentifiers.SAFALAAN_HALLOW_5, // 8219
    15893,
    15894,
    9537, // graveyard, laboratory, walk
  ]);
  const VANESCULA_IDS = new Set([
    NpcIdentifiers.VANESCULA_DRAKAN, // 3740
    9574, // myq5 human, Talk-to
  ]);
  const VERTIDA_IDS = new Set([
    NpcIdentifiers.VERTIDA_SEFALATIS, // 8220
    NpcIdentifiers.VERTIDA_SEFALATIS_3, // 8222
    9547, // graveyard
  ]);
  const KAEL_IDS = new Set([NpcIdentifiers.KAEL_FORSHAW, NpcIdentifiers.KAEL_FORSHAW_2, 9543]); // 8230/8231, graveyard
  const RADIGAD_IDS = new Set([NpcIdentifiers.RADIGAD_PONFIT, 9551]); // 5051, graveyard and hideout
  const POLMAFI_IDS = new Set([NpcIdentifiers.POLMAFI_FERDYGRIS, 9554]); // 5052, graveyard and hideout
  const IVAN_IDS = new Set([
    NpcIdentifiers.IVAN_STROM, // 4440
    NpcIdentifiers.IVAN_STROM_2, // 4441
    NpcIdentifiers.IVAN_STROM_3, // 5053
    NpcIdentifiers.IVAN_STROM_5, // 9531
    NpcIdentifiers.IVAN_STROM_10, // 9536 (escort)
    9530, // woods, Paterdomus, Burgh de Rott, graveyard
    9532, // hideout, Trade
    15835,
  ]);
  /** Ivan in the Meiyerditch hideout once the quest is done. */
  const HIDEOUT_IVAN_IDS = new Set([NpcIdentifiers.IVAN_STROM, NpcIdentifiers.IVAN_STROM_5, 9532, 15835]);
  const DREZEL_IDS = new Set([NpcIdentifiers.DREZEL]); // 9636
  const HAMELN_IDS = new Set([NpcIdentifiers.HAMELN_THE_JESTER_2]); // 9505 (Talk-to)
  const CARL_IDS = new Set([9767]); // slepe Carl with Talk-to
  const MARIA_IDS = new Set([NpcIdentifiers.MARIA_GADDERANKS]); // 9594
  const RON_IDS = new Set([9596]); // the world multinpc's child
  const PRISON_GUARD_IDS = new Set([9590, 15836]); // Lord Jovkai's, not Darkmeyer's other vyrewatch
  const VELIAF_MANOR_IDS = new Set([9523, 9529]); // in the manor after Damien: the world one, the scene's
  const DESMODUS_IDS = new Set([NpcIdentifiers.DESMODUS_LASIURUS]); // 9588 (world)
  const MORDAN_IDS = new Set([NpcIdentifiers.MORDAN_NIKAZSI]); // 9589 (world)

  // The cast's world spawns that wander in the captures, or that none shows. Many of their talks open
  // with the player, so they are held from then. The ones that stand still have wanderRadius 0.
  const HELD_CAST_SPAWNS = new Set([
    5047, 8281, 8282, 8284, 8289, // graveyard: Ivan, Kael, Vertida, Radigad, Polmafi
    1034, 5049, 8285, 8290, // Meiyerditch hideout: Veliaf, Ivan, Radigad, Polmafi
    9515, 9805, // under Paterdomus: Veliaf, Drezel
    8279, 6160, // Safalaan, in and below the laboratory
    1033, // Veliaf at Crombwick Manor
    8293, 8294, 9589, // Darkmeyer: Maria, Ron, Mordan
  ]);

  function holdCastWhenSpokenTo({ npc }) {
    if (HELD_CAST_SPAWNS.has(npc.getId())) npc.setFlag(api.core.NPC.HELD_WHEN_SPOKEN_TO_FLAG);
  }

  const SAFALAAN_ID = NpcIdentifiers.SAFALAAN_HALLOW_2; // 8216
  const VANESCULA_ID = 9574;
  const IVAN_ID = NpcIdentifiers.IVAN_STROM; // 4440
  const IVAN_ESCORT_ID = NpcIdentifiers.IVAN_STROM_10; // 9536
  const KROY_FIGHT_ID = NpcIdentifiers.KROY_2; // 9560 (lvl 133)
  const DAMIEN_FIGHT_ID = NpcIdentifiers.DAMIEN_LEUCURTE_4; // 9564 (lvl 204)
  const VANSTROM_FIGHT_ID = NpcIdentifiers.VANSTROM_KLAUSE_15; // 9569 (lvl 459)
  const VANSTROM_ENRAGE_ID = NpcIdentifiers.VANSTROM_KLAUSE_17; // 9571 phase two
  const SONG_KROY_DEAD = 664;
  const ACIDIC_BLOODVELD_ID = 9573;
  const BLOODVELD_ID = 9611; // myq5 mutated bloodveld
  const LAB_STAIRS_SAFALAAN_ID = 9537; // owner-only, while the bloodveld lives (Lab.SinsOfTheFather.js)

  // Every NPC this quest spawns owner-only: used to sweep ghosts left by an
  // unclean disconnect, where the old player object (same username) never ran
  // the logout hook and its owner-only spawns stayed in the world unseen.
  const SPAWNED_NPC_IDS = new Set([IVAN_ID, DAMIEN_FIGHT_ID, BLOODVELD_ID, LAB_STAIRS_SAFALAAN_ID]);

  // ---------------------------------------------------------------------------
  // Items
  // ---------------------------------------------------------------------------

  const DRAKANS_MEDALLION_ITEM_ID = ItemIdentifiers.DRAKANS_MEDALLION; // 22400
  const KNIFE_ITEM_ID = ItemIdentifiers.KNIFE; // 946
  const VYREWATCH_ITEM_IDS = [
    ItemIdentifiers.VYREWATCH_TOP, // 9634
    ItemIdentifiers.VYREWATCH_LEGS, // 9636
    ItemIdentifiers.VYREWATCH_SHOES, // 9638
  ];
  const VYRE_NOBLE_UNSCENTED_IDS = [
    ItemIdentifiers.VYRE_NOBLE_TOP_UNSCENTED_, // 24673
    ItemIdentifiers.VYRE_NOBLE_LEGS_UNSCENTED_, // 24674
    ItemIdentifiers.VYRE_NOBLE_SHOES_UNSCENTED_, // 24675
  ];
  const VYRE_NOBLE_SCENTED_IDS = [
    ItemIdentifiers.VYRE_NOBLE_TOP, // 24676
    ItemIdentifiers.VYRE_NOBLE_LEGS, // 24678
    ItemIdentifiers.VYRE_NOBLE_SHOES, // 24680
  ];
  const DISGUISE_EXAMINES = {
    [VYRE_NOBLE_UNSCENTED_IDS[0]]: "The top of a vyre noble disguise. It needs to be scented with vampyre blood before it can be used.",
    [VYRE_NOBLE_UNSCENTED_IDS[1]]: "The legs of a vyre noble disguise. They need to be scented with vampyre blood before they can be used.",
    [VYRE_NOBLE_UNSCENTED_IDS[2]]: "The shoes of a vyre noble disguise. They need to be scented with vampyre blood before they can be used.",
  };
  const HAEMALCHEMY_VOL_2_ITEM_ID = ItemIdentifiers.HAEMALCHEMY_VOLUME_2; // 24672
  const BLISTERWOOD_LOGS_ITEM_ID = ItemIdentifiers.BLISTERWOOD_LOGS; // 24691
  const RUBY_SICKLE_ITEM_ID = ItemIdentifiers.RUBY_SICKLE_B_; // 24693
  const BLISTERWOOD_SICKLE_ITEM_ID = ItemIdentifiers.BLISTERWOOD_SICKLE; // 24697
  const BLISTERWOOD_FLAIL_ITEM_ID = ItemIdentifiers.BLISTERWOOD_FLAIL; // 24699
  const TOME_ITEM_ID = 24690; // myq5 xp tome
  // Capture 1637: the first three chapters raise myq5_xp_reward 1-3, the last
  // three raise myq5_bonus_xp_reward 1-3; completion leaves both at 0.
  const TOME_XP_REWARD_VARBIT = 10346; // myq5_xp_reward, varp 2712 bits 9-10
  const TOME_BONUS_XP_REWARD_VARBIT = 14611; // myq5_bonus_xp_reward, varp 3055 bits 21-22

  // ---------------------------------------------------------------------------
  // Objects (cache ids; names are the cache's own)
  // ---------------------------------------------------------------------------

  const BARREL_OBJECT_ID = 37980; // "Barrel" Inspect (installed over 39515 at Slepe)
  const MAUSOLEUM_DOOR_BASE_OBJECT_ID = 39519; // "Mausoleum door" Unlock (map loc)
  const MAUSOLEUM_DOOR_UNLOCK_OBJECT_ID = 38070; // legacy transform, still handled
  const MAUSOLEUM_DOOR_OPEN_OBJECT_ID = 38071; // legacy transform, still handled
  const MAUSOLEUM_DOOR_UNLOCKED_OBJECT_ID = 38072; // captured after the puzzle
  const ARBORETUM_DOOR_IDS = new Set([39251, 39253]); // "Large door" Open
  const DISGUISE_CHEST_CLOSED_ID = 37986; // "Closed Chest" Open
  const DISGUISE_CHEST_OPEN_ID = 37987; // "Open Chest" Search/Shut
  const DISGUISE_CHEST_TILE = { x: 3600, y: 9617, z: 0 };
  const LAB_ESCAPE_GATE_ID = 37992; // "Gate" Escape (Kroy's lab)

  // ---------------------------------------------------------------------------
  // Captured scenes
  // ---------------------------------------------------------------------------

  // Capture 102 ticks 1936-1971: with a follower, Ivan answers "I'm ready." with this and stays.
  const IVAN_DEPARTS_LINE = "Then let us depart.";
  const IVAN_FOLLOWER_LINE = "Hmmm, it seems that you have a follower. I think it may get lost on this journey if it's left to "
    + "wander on its own. Let's leave when your follower is safe.";
  /**
   * The cutscene after the mausoleum lock (rsprox capture 1637, ticks 3690-3752; tick 0 here is
   * the solving click's response): fade out, cutscene state at +2, a copy of the graveyard
   * (13 x 13 chunks from 3656,3144) at +3 with the door open, Safalaan and Vanescula's
   * cutscene NPCs and the camera at +4, fade in and the walk into the tomb at +5, "Well?" at
   * +16. Two ticks after the last line's fade out the player is back on the real map at 3704,3188.
   */
  const MAUSOLEUM_SCENE = {
    name: "mausoleum",
    instance: { sourceChunk: [457, 393], size: 13 },
    bounds: [[3656, 3759, 3144, 3247, 0]],
    at: [3704, 3188, 0],
    exit: [3704, 3188, 0],
    faceNorth: [3704, 3189],
    door: { id: 38072, x: 3704, y: 3190, type: 0, face: 3 }, // ig_mausoleum_door_unlocked
    safalaan: { id: 9539, at: [3703, 3188, 0], to: [3703, 3191] }, // myq5_safalaan_cutscene
    vanescula: { id: 9575, at: [3705, 3188, 0], to: [3705, 3191] }, // myq5_vanescula_human_cutscene
    doorway: [3704, 3190], // the one tile into the tomb
    inside: [3704, 3191], // they step north through the doorway before turning (capture 1637)
    actorsFace: [3704, 3194],
    playerTo: [3704, 3192],
    camera: [[3704, 3195, 790], [3704, 3192, 90]],
    sound: 2419,
    song: 665, // Lament for the Hallowed
    // The player steps 3704,3189..3192 at +4..+7 (walkSteps), from the tick the NPCs appear;
    // Safalaan steps at +7..+10 and Vanescula at +9..+12, one after the other through the doorway.
    // exit: fade out (3750) to the real map (3752); returnFadeIn: the real map to its fade in and
    // the empty chatbox's close (3755). chatGone: ticks the talk may be shut before the scene ends.
    ticks: { cutscene: 2, copy: 3, actors: 4, fadeIn: 5, walkSteps: 4, safalaanWalk: 7, vanesculaWalk: 9, talk: 16, exit: 2,
      returnFadeIn: 3, chatGone: 2 },
  };
  // ---------------------------------------------------------------------------
  // Tiles
  // ---------------------------------------------------------------------------

  const VELIAF_SLEPE_TILE = { x: 3729, y: 3318, z: 0 };
  const BARREL_TILE = { x: 3749, y: 3291, z: 0 };
  const MAUSOLEUM_DOOR_TILE = { x: 3704, y: 3190, z: 0, rotation: 3 };
  const MAUSOLEUM_INSIDE = { x: 3704, y: 3191, z: 0 };
  const MAUSOLEUM_OUTSIDE = { x: 3704, y: 3189, z: 0 }; // the door's own tile and north of it are the tomb

  // Kakurasu lock (capture: interface 665, col sums 19-23, row sums 26-30,
  // dynamic OP1 buttons 0-24 under component 32).
  const TOMB_PUZZLE_GROUP = 665;
  const SCRIPT_MAINMODAL_OPEN = 2524; // toplevel_mainmodal_open
  const TOMB_PUZZLE_OVERLAY = (161 << 16) | 16; // captured modal target
  const TOMB_PUZZLE_BUTTONS = (TOMB_PUZZLE_GROUP << 16) | 32;
  const TOMB_PUZZLE_COLUMNS = [19, 20, 21, 22, 23];
  const TOMB_PUZZLE_ROWS = [26, 27, 28, 29, 30];
  const TOMB_PUZZLE_SIZE = 5;
  // Cache clientscripts 3437/3438/3439: a click cycles a tile blank -> marked
  // (star, varp 2715) -> flagged (varp 2716) -> blank, and only marked tiles
  // count toward the sums. The client predicts each click locally; live sends
  // both varps back on the click tick (rsprox captures 102, 1637, local 1000270,
  // 1000414, 1001302). myq5_puzzle_completed (10365) is bit 30 of varp 2715.
  const VARP_TOMB_PUZZLE_MARKED = 2715; // myq5_puzzle_tile_marked
  const VARP_TOMB_PUZZLE_FLAGGED = 2716; // myq5_puzzle_tile_flagged
  const HIDEOUT_VERTIDA_TILE = { x: 3599, y: 9611, z: 0 };
  // Where Ivan stands in the Meiyerditch hideout while only the ending is left.
  const ENDING_IVAN_TILE = { x: 3600, y: 9614, z: 0 };
  // Where the medallion lands (rsprox recordings 396, 411, 1636, 1637: op4 lands at 3592,3337).
  const DARKMEYER_MEDALLION_TILE = { x: 3592, y: 3337, z: 0 };

  // ---------------------------------------------------------------------------
  // Persisted state helpers
  // ---------------------------------------------------------------------------

  let quest;
  const spawnedByPlayer = new Map();
  const damienFires = require("./Fires.SinsOfTheFather")(api);
  const tombPuzzleByPlayer = new WeakMap();
  const personalObjects = new WeakMap();

  const held = (player, itemId, amount = 1) => player.getInventory().getAmount(itemId) >= amount;

  function freeSlots(player) {
    const inventory = player.getInventory();
    return typeof inventory.getFreeSlots === "function" ? inventory.getFreeSlots() : inventory.isFull() ? 0 : 28;
  }

  function give(player, itemId, amount = 1) {
    if (amount <= 0) return true;
    if (freeSlots(player) < 1) {
      player.sendMessage("You don't have enough inventory space.");
      return false;
    }
    player.getInventory().adds(itemId, amount);
    return true;
  }

  function bits(player) {
    return Number(player.getAttribute(BITS_ATTRIBUTE)) || 0;
  }

  function hasBit(player, bit) {
    return (bits(player) & bit) !== 0;
  }

  function setBit(player, bit) {
    if (hasBit(player, bit)) return;
    player.setAttribute(BITS_ATTRIBUTE, bits(player) | bit);
  }

  function field(player, shift, width = 2) {
    return (bits(player) >> shift) & ((1 << width) - 1);
  }

  function setField(player, shift, width, value) {
    const mask = ((1 << width) - 1) << shift;
    player.setAttribute(BITS_ATTRIBUTE, (bits(player) & ~mask) | ((value & ((1 << width) - 1)) << shift));
  }

  function convincedMask(player) {
    return bits(player) & CONVINCED_MASK;
  }

  const hasFlag = (player, flag) => ((Number(player.getAttribute(FLAGS_ATTRIBUTE)) || 0) & flag) !== 0;

  function setFlag(player, flag) {
    if (hasFlag(player, flag)) return;
    player.setAttribute(FLAGS_ATTRIBUTE, (Number(player.getAttribute(FLAGS_ATTRIBUTE)) || 0) | flag);
    syncVisuals(player);
  }

  /** Sets a Myreque member's convinced bit and re-sends its cache varbit mirror. */
  function setConvinced(player, bit) {
    setBit(player, bit);
    syncVisuals(player);
  }

  const allConvinced = (player) => convincedMask(player) === CONVINCED_MASK;

  function near(player, spot, radius = 8) {
    const location = player.getLocation();
    return Math.max(Math.abs(location.getX() - spot.x), Math.abs(location.getY() - spot.y)) <= radius;
  }

  function teleport(player, tile) {
    player.moveTo(new Location(tile.x, tile.y, tile.z));
  }

  function hasFollower(player) {
    for (const npc of api.getWorld?.()?.getNpcs?.() ?? []) {
      if (npc?.isPet?.() === true && npc.getOwner?.() === player) return true;
    }
    return false;
  }

  /** Ivan will not set off with a pet: his refusal takes the place of the departure, and the talk ends there. */
  function ivanFollowerLine(event) {
    const { player } = event;
    if (event.text !== IVAN_DEPARTS_LINE || !IVAN_IDS.has(event.npcId)) return;
    const stage = quest.getStage(player);
    if (stage < STAGE.MEETING_DONE || stage >= STAGE.ESCORT_DONE || !hasFollower(player)) return;
    event.text = IVAN_FOLLOWER_LINE;
    event.after = () => {
      player.getDialogueManager().reset();
      player.getPacketSender().sendInterfaceRemoval();
    };
  }

  /** A standalone transcript replay can lead with a wiki navigation jump; skip it. */
  function withoutLeadingJumps(steps) {
    if (!Array.isArray(steps)) return steps;
    let start = 0;
    while (start < steps.length && steps[start]?.type === "jump") start++;
    return start > 0 ? steps.slice(start) : steps;
  }

  function play(player, npcId, variant, npc = null) {
    return startTranscript(api, player, npcId, PAGE, variant, withoutLeadingJumps, npc);
  }

  function say(player, npcId, text) {
    startDialogue(api, player, { npcId }, [{ npc: [text] }]);
  }

  // The wiki transcript leaves three blanks the data export kept literal.
  function vampyreName(player) {
    const stored = player.getAttribute(VAMPYRE_NAME_ATTRIBUTE);
    if (typeof stored === "string" && stored.length > 0) return stored;
    const pick = (list) => list[Math.floor(Math.random() * list.length)];
    const name = `${pick(VAMPYRE_FIRST_NAMES)} ${pick(VAMPYRE_LAST_NAMES)}`;
    player.setAttribute(VAMPYRE_NAME_ATTRIBUTE, name);
    return name;
  }

  function fillTranscriptText(event) {
    const { player } = event;
    if (!player || typeof event.text !== "string") return;
    let text = event.text;
    if (/\[vampyre name\]/i.test(text)) {
      text = text.replace(/\[vampyre name\]/gi, vampyreName(player));
    }
    if (text.includes("[does he/does she/do they]")) {
      const male = player.getAppearance?.()?.isMale?.() !== false;
      text = text.replace(/\[does he\/does she\/do they\]/gi, male ? "does he" : "does she");
    }
    if (text.includes("[He/She/They]")) {
      const male = player.getAppearance?.()?.isMale?.() !== false;
      text = text.replace(/\[He\/She\/They\]/g, male ? "He" : "She");
    }
    event.text = text;
  }

  // ---------------------------------------------------------------------------
  // Requirements
  // ---------------------------------------------------------------------------

  const REQUIRED_QUESTS = [
    { key: "vampyre_slayer", name: "Vampyre Slayer" },
    { key: PREREQUISITE_KEY, name: "A Taste of Hope" },
  ];
  const REQUIRED_SKILLS = [
    { skill: Skill.WOODCUTTING, level: 62, label: "Woodcutting" },
    { skill: Skill.FLETCHING, level: 60, label: "Fletching" },
    { skill: Skill.CRAFTING, level: 56, label: "Crafting" },
    { skill: Skill.AGILITY, level: 52, label: "Agility" },
    { skill: Skill.ATTACK, level: 50, label: "Attack" },
    { skill: Skill.SLAYER, level: 50, label: "Slayer" },
    { skill: Skill.MAGIC, level: 49, label: "Magic" },
  ];

  function questComplete(player, key) {
    const request = { player, key, complete: null };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  function questStarted(player, key) {
    const request = { player, key, started: false };
    api.emitCustomEvent("quest:is-started", request);
    return request.started === true;
  }

  /**
   * A Taste of Hope owns the old-base Vertida's post-quest flail reclaim, and
   * it answers this question through "taste-of-hope:flail-reclaim". Sins
   * keeps its own Vertida conversation while the crafting steps (the logs and
   * the flail handover) still need it, then yields the talk so a completed
   * Taste player can still buy a replacement flail during the quest.
   */
  function tasteFlailReclaimDue(player, npc) {
    const request = { player, npc, needed: false };
    api.emitCustomEvent("taste-of-hope:flail-reclaim", request);
    if (!request.needed) return false;
    if (quest.getStage(player) < STAGE.SAFALAAN_WALK) return false;
    const spot = npc?.getLocation?.() ?? player.getLocation?.();
    if (!spot) return false;
    return Math.max(Math.abs(spot.getX() - HIDEOUT_VERTIDA_TILE.x),
      Math.abs(spot.getY() - HIDEOUT_VERTIDA_TILE.y)) <= 3;
  }

  function meetsRequirements(player) {
    if (!REQUIRED_QUESTS.every((requirement) => questComplete(player, requirement.key))) return false;
    const skills = player.getSkillManager();
    return REQUIRED_SKILLS.every((entry) => skills.getMaxLevel(entry.skill) >= entry.level);
  }

  function requirementsMessage(player) {
    for (const requirement of REQUIRED_QUESTS) {
      if (!questComplete(player, requirement.key)) {
        player.sendMessage(`You must have completed ${requirement.name} to start this quest.`);
      }
    }
    const skills = player.getSkillManager();
    for (const entry of REQUIRED_SKILLS) {
      if (skills.getMaxLevel(entry.skill) < entry.level) {
        player.sendMessage(`You need ${entry.level} ${entry.label} to start this quest.`);
      }
    }
  }

  function combatLevel(player) {
    const skills = player.getSkillManager();
    const level = (skill) => skills.getMaxLevel(skill);
    const base = 0.25 * (level(Skill.DEFENCE) + level(Skill.HITPOINTS) + Math.floor(level(Skill.PRAYER) / 2));
    const melee = 0.325 * (level(Skill.ATTACK) + level(Skill.STRENGTH));
    const ranged = 0.325 * Math.floor(level(Skill.RANGED) * 1.5);
    const magic = 0.325 * Math.floor(level(Skill.MAGIC) * 1.5);
    return Math.floor(base + Math.max(melee, ranged, magic));
  }

  // ---------------------------------------------------------------------------
  // Inventory helpers
  // ---------------------------------------------------------------------------

  const hasVyreNoble = (player) =>
    VYRE_NOBLE_UNSCENTED_IDS.every((id) => held(player, id)) || VYRE_NOBLE_SCENTED_IDS.every((id) => held(player, id));
  const wears = (player, itemId) => (player.getEquipment?.().getItems?.() ?? []).some((item) => item?.getId?.() === itemId);
  const wearsScented = (player) => VYRE_NOBLE_SCENTED_IDS.every((id) => wears(player, id));
  /** Carried or worn. */
  const hasScented = (player) => VYRE_NOBLE_SCENTED_IDS.every((id) => held(player, id) || wears(player, id));
  const hasVyrewatchOutfit = (player) => VYREWATCH_ITEM_IDS.every((id) => held(player, id));
  /** Bought from Veliaf in this conversation: the next menu's "Let's go." is the jump option. */
  const flailJustBought = new WeakSet();
  const FLAIL_LEFT_BEHIND = "You need your blisterwood flail with you."; // Ours (not captured).
  /** Carried: in the pack or in the hand, as the fight needs. */
  const hasBlisterwoodFlail = (player) => held(player, BLISTERWOOD_FLAIL_ITEM_ID)
    || (player.getEquipment?.().getItems?.() ?? []).some((item) => item?.getId?.() === BLISTERWOOD_FLAIL_ITEM_ID);
  /** Not lost: carried or banked, so not for sale again. */
  const ownsBlisterwoodFlail = (player) => hasBlisterwoodFlail(player)
    || (player.getBanks?.() ?? []).some((bank) => Number(bank?.getAmount?.(BLISTERWOOD_FLAIL_ITEM_ID) ?? 0) > 0);
  /**
   * Veliaf's page with the 40,000 coin flail (Wiki, Blisterwood flail: lost before completion it is
   * reclaimed from him). The transcript gives it to a player leaving the fight and a death reclaim to
   * one who died. Nothing here records a reclaim, and that page's interface has no handler, so every
   * player goes to this page. That, and offering it from the crafted flail on, not only at the fight,
   * is ours.
   */
  const VELIAF_FLAIL_SALE = "a-bloody-show-vanstrom-during-the-fight-talking-to-veliaf-after-leaving-the-fight";
  const flailLostFromVeliaf = (player, stage) =>
    stage >= STAGE.FLAIL && stage < STAGE.VANSTROM_DEAD && !ownsBlisterwoodFlail(player);
  /** A tome with chapters left that is neither carried nor banked: Ivan gives it back. */
  const tomeLost = (player) => (Number(player.getAttribute(TOME_USES_ATTRIBUTE)) || 0) < TOME_MAX_CHAPTERS
    && !quest.experienceWithheld(player) && !held(player, TOME_ITEM_ID)
    && !(player.getBanks?.() ?? []).some((bank) => Number(bank?.getAmount?.(TOME_ITEM_ID) ?? 0) > 0);
  const logCount = (player) => player.getInventory().getAmount(BLISTERWOOD_LOGS_ITEM_ID);

  function hasKnife(player) {
    return held(player, KNIFE_ITEM_ID) ||
      player.getEquipment().get(Equipment.WEAPON_SLOT)?.getId?.() === KNIFE_ITEM_ID;
  }

  /** Damien's blood: each unscented piece in the pack becomes its scented one (spares are in Polmafi's chest). */
  function scentDisguise(player) {
    const inventory = player.getInventory();
    VYRE_NOBLE_UNSCENTED_IDS.forEach((id, index) => {
      if (!held(player, id)) return;
      inventory.deleteNumber(id, 1);
      inventory.adds(VYRE_NOBLE_SCENTED_IDS[index], 1);
    });
  }

  /** "You give Polmafi the vyrewatch disguise." (76), in an item box. */
  function handOverVyrewatch(event) {
    const { player } = event;
    if (quest.getStage(player) < STAGE.DISGUISE_GIVEN) {
      // Dropped or banked since the talk began: nothing to hand over.
      if (!hasVyrewatchOutfit(player)) {
        event.end = true;
        return;
      }
      for (const id of VYREWATCH_ITEM_IDS) player.getInventory().deleteNumber(id, 1);
      advance(player, STAGE.DISGUISE_GIVEN);
    }
    event.box = { items: VYREWATCH_ITEM_IDS.slice(0, 2) };
  }

  /** "Polmafi gives you a finished vyre noble disguise." (78). A full pack leaves it at 76, to ask again. */
  function receiveNobleDisguise(event) {
    const { player } = event;
    const missing = VYRE_NOBLE_UNSCENTED_IDS.filter((id) => !held(player, id));
    if (freeSlots(player) < missing.length) {
      player.sendMessage("You don't have enough inventory space.");
      event.end = true;
      return;
    }
    for (const id of missing) player.getInventory().adds(id, 1);
    if (quest.getStage(player) < STAGE.DISGUISE_MADE) advance(player, STAGE.DISGUISE_MADE);
    event.box = { items: VYRE_NOBLE_UNSCENTED_IDS.slice(0, 2) };
  }

  /** The unscented pieces' "Inspect" (capture 1140 ticks 20327-20330). */
  function inspectDisguise({ player, itemId }) {
    const text = DISGUISE_EXAMINES[itemId];
    if (!text) return false;
    const { DialogueChainBuilder, ItemStatementDialogue } = api.core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ItemStatementDialogue(0, itemId, text)));
    return true;
  }

  // ---------------------------------------------------------------------------
  // Owner-only spawns
  // ---------------------------------------------------------------------------

  function spawnKey(player, key, npcId, tile) {
    if (!player) return;
    let map = spawnedByPlayer.get(player);
    if (!map) {
      map = new Map();
      spawnedByPlayer.set(player, map);
    }
    const existing = map.get(key);
    if (existing) {
      if (
        existing.getId?.() === npcId &&
        existing.getLocation?.().equals?.(new Location(tile.x, tile.y, tile.z))
      ) {
        return;
      }
      api.removeNpc(existing);
      map.delete(key);
    }
    const npc = api.spawnNpc({
      id: npcId,
      x: tile.x,
      y: tile.y,
      z: tile.z,
      wanderRadius: 0,
      owner: player,
      ownerOnly: true,
    });
    if (npc) map.set(key, npc);
    return npc;
  }

  function despawnKey(player, key) {
    const map = spawnedByPlayer.get(player);
    const npc = map?.get(key);
    if (!npc) return;
    api.removeNpc(npc);
    map.delete(key);
  }

  function despawnAll(player) {
    const map = spawnedByPlayer.get(player);
    if (!map) return;
    for (const npc of map.values()) api.removeNpc(npc);
    map.clear();
    spawnedByPlayer.delete(player);
  }

  /**
   * A force-dropped session never runs the logout hook, so its owner-only spawns
   * survive into the next login as invisible-duplicate NPCs for the same account.
   * Login sweeps any of this quest's owner-only NPCs held by another object with
   * the same username before respawning.
   */
  function sweepStaleOwnedNpcs(player) {
    const username = String(player.getUsername?.() ?? "").toLowerCase();
    if (!username) return;
    const World = api.core.World;
    if (typeof World?.getNpcs !== "function") return;
    for (const npc of World.getNpcs()) {
      if (!npc || npc.isOwnerOnly?.() !== true || !SPAWNED_NPC_IDS.has(npc.getId?.())) continue;
      const owner = npc.getOwner?.();
      if (!owner || owner === player) continue;
      if (String(owner.getUsername?.() ?? "").toLowerCase() !== username) continue;
      api.removeNpc(npc);
    }
  }

  function spawnAt(player, key, npcId, tile, from, to) {
    const stage = quest.getStage(player);
    if (stage >= from && stage < to) spawnKey(player, key, npcId, tile);
    else despawnKey(player, key);
  }

  /**
   * The owner-only NPCs the stage needs: the laboratory's stairs Safalaan and the ending's Ivan.
   * The talking cast are the cache's world multinpcs (syncVisuals).
   */
  function applyStageSpawns(player) {
    if (!player) return;
    // Once Ivan has asked to be alone, he waits in the hideout to play the ending again.
    spawnAt(player, "ivan_ending", IVAN_ID, ENDING_IVAN_TILE, STAGE.LAST_WORDS, STAGE.COMPLETE);
    // Fighters belong to their copies: Slepe, Manor and Vanstrom.SinsOfTheFather.js.
    lab?.syncSafalaan(player);
  }

  // ---------------------------------------------------------------------------
  // Runtime quest objects
  // ---------------------------------------------------------------------------

  // Stage-dependent route objects are personal overlays. The cache/map object stays
  // as the shared collision anchor; the overlay is sent only to its owner and is also
  // what MapObjects.getPrivateArea returns for that player's click validation.
  function personalObjectsFor(player) {
    let objects = personalObjects.get(player);
    if (!objects) personalObjects.set(player, objects = new Map());
    return objects;
  }

  function personalKey(tile) {
    return `${tile.x},${tile.y},${tile.z}`;
  }

  function hasBaseObject(objectId, tile) {
    if (!MapObjects?.get) return false;
    try {
      return MapObjects.get(objectId, new Location(tile.x, tile.y, tile.z), null) != null;
    } catch {
      return false;
    }
  }

  function clearPersonalObject(player, tile) {
    const objects = personalObjectsFor(player);
    const key = personalKey(tile);
    const existing = objects.get(key);
    if (!existing) return;
    objects.delete(key);
    ObjectManager.deregister(existing, true);
  }

  function syncPersonalObject(player, tile, objectId, type = 10, rotation = tile.rotation ?? 0) {
    const objects = personalObjectsFor(player);
    const key = personalKey(tile);
    const existing = objects.get(key);
    // The map object is already the correct visible/collidable anchor for base states.
    if (objectId == null || hasBaseObject(objectId, tile)) {
      clearPersonalObject(player, tile);
      return;
    }
    if (existing?.getId() === objectId && existing.getType() === type && existing.getFace() === rotation) return;
    clearPersonalObject(player, tile);
    const object = new GameObject(objectId, new Location(tile.x, tile.y, tile.z), type, rotation, null).setOwner(player);
    ObjectManager.register(object, true);
    objects.set(key, object);
  }

  function clearPersonalObjects(player) {
    const objects = personalObjects.get(player);
    if (!objects) return;
    personalObjects.delete(player);
    for (const object of objects.values()) ObjectManager.deregister(object, true);
  }

  function syncQuestObjects(player) {
    const stage = quest.getStage(player);
    // Login-installed anchors are personal overlays too, so a later region load
    // cannot replace them with the cache's noop/no-option base object.
    if (stage >= STAGE.CARL_ASKED && stage < STAGE.CARL_DONE) {
      syncPersonalObject(player, BARREL_TILE, BARREL_OBJECT_ID);
    } else {
      clearPersonalObject(player, BARREL_TILE);
    }
    // The cache's base 39519 is a no-action transform parent; install the
    // actionable owner variant (Unlock before the grid, Open after it).
    syncPersonalObject(
      player,
      MAUSOLEUM_DOOR_TILE,
      stage >= STAGE.PUZZLE_DONE ? MAUSOLEUM_DOOR_OPEN_OBJECT_ID : MAUSOLEUM_DOOR_UNLOCK_OBJECT_ID,
      0,
      MAUSOLEUM_DOOR_TILE.rotation
    );
  }

  // ---------------------------------------------------------------------------
  // Cache sub-varbit mirrors
  // ---------------------------------------------------------------------------

  /**
   * myq5_veliaf_location: Slepe until the Paterdomus briefing and again for Damien, as captured;
   * before the quest only once A Taste of Hope is done, so earlier quests keep him in Burgh de Rott.
   */
  function veliafLocation(player, stage) {
    if (stage === STAGE.UNSTARTED && !questComplete(player, PREREQUISITE_KEY)) return 0;
    const slepe = stage < STAGE.PATERDOMUS || (stage >= STAGE.DISGUISE_READY && stage < STAGE.DAMIEN_DONE);
    return slepe ? 1 : 3;
  }

  function syncVisuals(player) {
    const sender = player.getPacketSender();
    const stage = quest.getStage(player);
    sender.sendVarbit(VARBIT_KAEL_CONVINCED, hasBit(player, BIT_KAEL) ? 1 : 0);
    sender.sendVarbit(VARBIT_VERTIDA_CONVINCED, hasBit(player, BIT_VERTIDA) ? 1 : 0);
    sender.sendVarbit(VARBIT_IVAN_CONVINCED, hasBit(player, BIT_IVAN) ? 1 : 0);
    sender.sendVarbit(VARBIT_POLMAFI_CONVINCED,
      hasBit(player, BIT_POLMAFI) ? 2 : hasFlag(player, FLAG_POLMAFI_ASKED) ? 1 : 0);
    sender.sendVarbit(VARBIT_RADIGAD_CONVINCED, hasBit(player, BIT_RADIGAD) ? 1 : 0);
    sender.sendVarbit(VARBIT_VELIAF_LOCATION, veliafLocation(player, stage));
    // At Paterdomus from "meet me there" until he shows in the woods (ours: no capture has 15468).
    sender.sendVarbit(VARBIT_VELIAF_PATERDOMUS,
      stage >= STAGE.VELIAF_REPORTED && stage < STAGE.VANESCULA_OFFER ? 1 : 0);
    sender.sendVarbit(VARBIT_VELIAF_GRAVEYARD_CHAT,
      hasBit(player, BIT_VELIAF_ASKED) || stage >= STAGE.CONVINCED ? 1 : 0);
    // Live 226: both tables read 1 when Kroy dies and 2 once each is smashed.
    const tableState = (bit) => (hasBit(player, bit) ? 2 : stage >= STAGE.KROY_DEAD ? 1 : 0);
    sender.sendVarbit(VARBIT_KROY_TABLE_1, tableState(BIT_TABLE_1));
    sender.sendVarbit(VARBIT_KROY_TABLE_2, tableState(BIT_TABLE_2));
    // Live sets it with the disguise briefing, before Sven is ever visited.
    sender.sendVarbit(VARBIT_TRADER_SVEN_MET, stage >= STAGE.DISGUISE_BRIEF ? 1 : 0);
    sender.sendVarbit(VARBIT_PUZZLE_COMPLETED, stage >= STAGE.PUZZLE_DONE ? 1 : 0);
    sendTomeVarbits(player);
  }

  /** Capture 1637: the tome's first three reads and last three reads are counted separately. */
  function sendTomeVarbits(player) {
    const used = Math.max(0, Math.min(TOME_MAX_CHAPTERS, Number(player.getAttribute(TOME_USES_ATTRIBUTE)) || 0));
    const sender = player.getPacketSender();
    sender.sendVarbit(TOME_XP_REWARD_VARBIT, Math.min(used, 3));
    sender.sendVarbit(TOME_BONUS_XP_REWARD_VARBIT, Math.max(0, used - 3));
  }

  // ---------------------------------------------------------------------------
  // Journal and rewards
  // ---------------------------------------------------------------------------

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE.COMPLETE) {
      return [
        "<str>I found the source of the Sleeper Plague in Slepe: vampyres had</str>",
        "<str>dosed the Bloody Bracers, and I put a stop to Kroy's work.</str>",
        "<str>Vanescula Drakan offered the Myreque a chance to kill her brother,</str>",
        "<str>and Safalaan learned the truth of his icyene heritage.</str>",
        "<str>I infiltrated Darkmeyer, cut blisterwood from the Arboretum and</str>",
        "<str>helped forge weapons for the final battle at Castle Drakan.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage >= STAGE.VANSTROM_DEAD && stage < STAGE.ESCAPED) {
      return [
        "Vanstrom Klause has fallen.",
        "",
        "We need to get out of Castle Drakan. <col=800000>Veliaf</col> at the Icyene Graveyard",
        "can take me back.",
      ];
    }
    if (stage >= STAGE.ESCAPED) {
      return [
        "Vanstrom Klause has fallen. Ivan teleported us out of Castle Drakan,",
        "but Safalaan was left behind.",
        "",
        "I should return to the <col=800000>Meiyerditch hideout</col>.",
      ];
    }
    if (stage >= STAGE.CASTLE_ARRIVAL) {
      return [
        "Vanescula has taken us to Castle Drakan as her prisoners.",
        "",
        "I must face <col=800000>Vanstrom Klause</col>. <col=800000>Veliaf</col> at the Icyene Graveyard",
        "can take me back.",
      ];
    }
    if (stage >= STAGE.SAFALAAN_BACK) {
      return [
        "Safalaan is back and the weapons are made.",
        "",
        "I should tell <col=800000>Vanescula</col> when I am ready.",
      ];
    }
    if (stage >= STAGE.SAFALAAN_WALK) {
      return [
        "Safalaan has gone for a walk north of the Icyene Graveyard.",
        "",
        "I should find him, then tell <col=800000>Vanescula</col> we are ready.",
      ];
    }
    if (stage >= STAGE.FLAIL) {
      return [
        "I have a <col=800000>blisterwood flail</col>.",
        "",
        "I should return to the <col=800000>Icyene Graveyard</col>.",
      ];
    }
    if (stage >= STAGE.VERTIDA_LOGS) {
      return [
        "Vertida told me how to make the new weapons: embed a ruby in a",
        "blessed silver sickle, enchant it, add a blisterwood log, then attach",
        "the blisterwood sickle to my Ivandis flail.",
      ];
    }
    if (stage >= STAGE.LOGS_GIVEN) {
      return [
        "Vanescula took the blisterwood logs and sent me to",
        "<col=800000>Vertida</col> in the Meiyerditch hideout.",
      ];
    }
    if (stage >= STAGE.TREE_WEAKENED && logCount(player) >= 8) {
      return [
        "I have cut eight <col=800000>blisterwood logs</col>.",
        "",
        "I should return to <col=800000>Vanescula</col> at the Icyene Graveyard.",
      ];
    }
    if (stage >= STAGE.ARBORETUM) {
      return [
        "Desmodus has let me into the Arboretum.",
        "",
        "I should search the shelves, read the old note, set the valves to the",
        "required flow and chop eight logs from the Blisterwood tree.",
      ];
    }
    if (stage >= STAGE.SLAVES_RETURNED) {
      return [
        "I found the Gadderanks in Lord Jovkai's prison. Vanstrom nearly",
        "recognised me, but Sarius Guile intervened.",
        "",
        "The slaves will be returned. I should tell <col=800000>Desmodus</col>",
        "so he lets me into the Arboretum.",
      ];
    }
    if (stage >= STAGE.MORDAN_FOUND) {
      return [
        "Mordan Nikazsi sold Desmodus' slaves to Lord Alexei Jovkai.",
        "",
        "I should find them in <col=800000>Lord Jovkai's prison</col> north of the",
        "Arboretum.",
      ];
    }
    if (stage >= STAGE.DARKMEYER_ENTERED) {
      return [
        "I entered <col=800000>Darkmeyer</col> through the cracked wall.",
        "",
        "I need to get into the Arboretum. Its guard, Desmodus Lasiurus,",
        "wants a juvinate called Mordan Nikazsi found first.",
      ];
    }
    if (stage >= STAGE.DARKMEYER_PLAN) {
      return [
        "Vanescula says the only Blisterwood tree is in Efaritay's Arboretum,",
        "in the middle of Darkmeyer.",
        "",
        "I can enter the city through a <col=800000>crack in the southern wall</col> of",
        "Meiyerditch, north of the daeyalt mine.",
      ];
    }
    if (stage >= STAGE.DAMIEN_DONE) {
      return [
        "Damien Leucurte is dead and I scented my disguise with his blood.",
        "",
        "I should return to <col=800000>Vanescula</col> at the Icyene Graveyard.",
      ];
    }
    if (stage >= STAGE.DISGUISE_READY) {
      return [
        "Vanescula wants Damien Leucurte dead so I can use his noble blood to",
        "scent the disguise.",
        "",
        "I should meet <col=800000>Veliaf</col> outside the church in Slepe.",
      ];
    }
    if (stage >= STAGE.DISGUISE_BRIEF) {
      return [
        "I need a <col=800000>vyre noble disguise</col>: buy a vyrewatch outfit from",
        "Trader Sven in Meiyerditch, have Polmafi adapt it at the hideout,",
        "then return to Vanescula.",
      ];
    }
    if (stage >= STAGE.BOOK_GIVEN) {
      return [
        "Safalaan has Haemalchemy volume 2.",
        "",
        "I should return to the <col=800000>Icyene Graveyard</col>.",
      ];
    }
    if (stage >= STAGE.BOOK_FOUND) {
      return [
        "I found <col=800000>Haemalchemy volume 2</col> in the laboratory.",
        "",
        "I should give it to <col=800000>Safalaan</col>.",
      ];
    }
    if (stage >= STAGE.BLOODVELD_DEAD) {
      return [
        "Safalaan killed one mutated bloodveld with his powers and I killed",
        "another. He is still weak.",
        "",
        "I should search the laboratory for more haemalchemy research.",
      ];
    }
    if (stage >= STAGE.BLOODVELD) {
      return [
        "A <col=800000>mutated bloodveld</col> attacked us in the laboratory.",
        "",
        "I must kill it.",
      ];
    }
    if (stage >= STAGE.LAB_PLAN) {
      return [
        "Vanescula believes the Meiyerditch laboratory holds the secret to",
        "upgrading the Ivandis flail.",
        "",
        "Safalaan is meeting me at the laboratory in sector six of Meiyerditch.",
      ];
    }
    if (stage >= STAGE.CONVINCED) {
      return [
        "The Myreque have agreed to Vanescula's plan.",
        "",
        "I should speak to <col=800000>Vanescula</col> at the Icyene Graveyard.",
      ];
    }
    if (stage >= STAGE.CONVINCING) {
      const convinced = [];
      if (hasBit(player, BIT_VERTIDA)) convinced.push("Vertida");
      if (hasBit(player, BIT_KAEL)) convinced.push("Kael");
      if (hasBit(player, BIT_RADIGAD)) convinced.push("Radigad");
      if (hasBit(player, BIT_POLMAFI)) convinced.push("Polmafi");
      if (hasBit(player, BIT_IVAN)) convinced.push("Ivan");
      return [
        "Safalaan wants to work with Vanescula to kill her brother.",
        "",
        "I must convince the Myreque. So far:",
        convinced.length ? `Agreed: ${convinced.join(", ")}.` : "No one has agreed yet.",
        "Then I should speak to <col=800000>Veliaf</col>.",
      ];
    }
    if (stage >= STAGE.PUZZLE_DONE) {
      return [
        "Safalaan is the half-icyene son of Queen Efaritay and King Ascertes",
        "Hallow, and Vanstrom Klause is his father.",
        "",
        "He has agreed to work with Vanescula. I should convince the Myreque.",
      ];
    }
    if (stage >= STAGE.MEETING_OVER) {
      return [
        "Vanescula wants to speak with Safalaan at the large mausoleum.",
        "",
        "I should open the <col=800000>Mausoleum door</col> and solve its lock.",
      ];
    }
    if (stage >= STAGE.GRAVEYARD) {
      return [
        "We have arrived at the <col=800000>Icyene Graveyard</col>.",
        "",
        "I should speak to <col=800000>Veliaf</col>.",
      ];
    }
    if (stage >= STAGE.BOAT_READY) {
      return [
        "Everything is ready. I should board the boat at the Burgh de Rott",
        "boathouse and sail to the <col=800000>Icyene Graveyard</col>.",
      ];
    }
    if (stage >= STAGE.ESCORT_DONE) {
      return [
        "I escorted Ivan through Mort Myre to <col=800000>Burgh de Rott</col>.",
        "",
        "I should meet him and Veliaf at the boathouse on the southern coast.",
      ];
    }
    if (stage >= STAGE.ESCORT) {
      return [
        "I am escorting Ivan Strom through the swamp to Burgh de Rott.",
        "",
        "We must deal with the bog crossing, nail beasts and vampyre",
        "juvinates along the way.",
      ];
    }
    if (stage >= STAGE.MEETING_DONE) {
      return [
        "Vanescula Drakan ambushed us at the Haunted Woods meeting.",
        "",
        "She wants the whole Myreque at the <col=800000>Icyene Graveyard</col>.",
        "I should escort <col=800000>Ivan</col> down to Burgh de Rott first.",
      ];
    }
    if (stage >= STAGE.FIND_IVAN) {
      return [
        "Drezel told us Ivan is the last descendant of Ivandis Seergaze, and",
        "that he has gone to spy on a meeting in the Haunted Woods.",
        "",
        "I should meet Veliaf and Ivan south of Fenkenstrain's Castle.",
      ];
    }
    if (stage >= STAGE.VELIAF_REPORTED) {
      return [
        "Veliaf wants to check in with Drezel and Ivan at",
        "<col=800000>Paterdomus</col> before investigating the werewolves.",
      ];
    }
    if (stage >= STAGE.LAB_DESTROYED) {
      return [
        "Kroy is dead and his laboratory is destroyed.",
        "",
        "I should report back to <col=800000>Veliaf</col> in Slepe.",
      ];
    }
    if (stage >= STAGE.KROY_DEAD) {
      return [
        "Kroy is dead.",
        "",
        "I should destroy both of his <col=800000>lab tables</col>.",
      ];
    }
    if (stage >= STAGE.KROY_FIGHT) {
      return ["Kroy is behind the Sleeper Plague.", "", "I must kill <col=800000>Kroy</col>."];
    }
    if (stage >= STAGE.FOLLOWING && stage < STAGE.CARL_DONE) {
      return [
        "Carl is out of Bloody Bracers and has gone to his supplier.",
        "",
        "I should <col=800000>follow him</col> without being seen.",
      ];
    }
    if (stage >= STAGE.CARL_DONE) {
      return [
        "Carl is out of Bloody Bracers and has gone to his supplier.",
        "",
        "I followed him into the dungeon beneath Slepe and overheard",
        "vampyres discussing the Sleeper Plague.",
      ];
    }
    if (stage >= STAGE.CARL_ASKED) {
      return [
        "<col=800000>Carl</col> would not say who supplies the Bloody Bracers.",
        "",
        "I should look around the <col=800000>Rat & Bat</col>.",
      ];
    }
    if (stage >= STAGE.HAMELN) {
      return [
        "Hameln says Hanchen fell ill after drinking Bloody Bracers at",
        "the <col=800000>Rat & Bat</col>.",
        "",
        "I should question <col=800000>Carl</col> the barkeep.",
      ];
    }
    if (stage >= STAGE.STARTED) {
      return [
        "Veliaf asked me to find the source of the Sleeper Plague while he",
        "investigates the vampyres at Crombwick Manor.",
        "",
        "The victims are in the <col=800000>church</col> in Slepe.",
      ];
    }
    return [
      "I can start this quest by talking to <col=800000>Veliaf Hurtz</col> outside",
      "the church in <col=800000>Slepe</col>.",
      "",
      "I need to have completed <col=800000>A Taste of Hope</col>.",
    ];
  }

  function grantReward(player) {
    markSchema(player);
    player.setAttribute(TOME_USES_ATTRIBUTE, 0);
    applyStageSpawns(player);
    syncVisuals(player);
  }

  // ---------------------------------------------------------------------------
  // Prose conditions
  // ---------------------------------------------------------------------------

  function answerCondition(event) {
    const { player, stepId } = event;
    switch (stepId) {
      case "7D8z_N": // requirements, missing
        return !meetsRequirements(player);
      case "S4umqc": // requirements, met
        return meetsRequirements(player);
      case "SGj1He": // combat, below recommended
        return combatLevel(player) < 95;
      case "Y7Eh4F": // vyre disguise, present
        return hasVyreNoble(player);
      case "CIrOJv": // vyre disguise, missing
        return !hasVyreNoble(player);
      case "kqP6AE": // blisterwood flail, present (none is needed to go back for the escape)
        return hasBlisterwoodFlail(player) || quest.getStage(player) === STAGE.VANSTROM_DEAD;
      case "pl5f2L": // blisterwood flail, missing
        if (quest.getStage(player) === STAGE.VANSTROM_DEAD) return false;
        if (!hasBlisterwoodFlail(player) && ownsBlisterwoodFlail(player)) player.sendMessage(FLAIL_LEFT_BEHIND);
        return !ownsBlisterwoodFlail(player);
      case "svlKBi": // 40,000 coins, missing
        return !held(player, ItemIdentifiers.COINS, 40000);
      case "z2xhAs": // 40,000 coins, present
        return held(player, ItemIdentifiers.COINS, 40000);
      case "IPJxpr": // less than 99 coins (a Bloody Bracer from Carl)
        return !held(player, ItemIdentifiers.COINS, 99);
      case "J1jJ6j": // at least 99 coins
        return held(player, ItemIdentifiers.COINS, 99);
      default:
        return null;
    }
  }

  // ---------------------------------------------------------------------------
  // Transcript action handling
  // ---------------------------------------------------------------------------

  function handleDialogueAction(event) {
    const { player, stepId } = event;
    if (!player || !stepId) return;
    switch (stepId) {
      case "_popnC": // You escort Ivan through the swamp...
        // The trek draws this box itself, held while the screen is faded.
        event.handled = true;
        if (quest.getStage(player) < STAGE.ESCORT) advance(player, STAGE.ESCORT);
        else applyStageSpawns(player);
        trek.depart(player, 0);
        return;
      case "DW1fI1": // You give Polmafi the vyrewatch disguise.
        handOverVyrewatch(event);
        return;
      case "YuGfYA": // Polmafi hands back the finished noble disguise.
        receiveNobleDisguise(event);
        return;
      case "sM_w-r": // You give seven blisterwood logs to Vertida.
        player.getInventory().deleteNumber(BLISTERWOOD_LOGS_ITEM_ID, 7);
        if (quest.getStage(player) < STAGE.VERTIDA_LOGS) advance(player, STAGE.VERTIDA_LOGS);
        event.box = { items: [BLISTERWOOD_LOGS_ITEM_ID] };
        return;
      case "VkGiX9": // Veliaf gives you a Blisterwood Flail.
        // One came to hand during the conversation: nothing to sell.
        if (hasBlisterwoodFlail(player)) {
          event.end = true;
          return;
        }
        // Paying exactly the price frees the coins' slot. No capture of a full bag: the refusal is ours.
        if (freeSlots(player) < 1 && player.getInventory().getAmount(ItemIdentifiers.COINS) > 40000) {
          player.sendMessage("You don't have enough inventory space.");
          event.end = true;
          return;
        }
        player.getInventory().deleteNumber(ItemIdentifiers.COINS, 40000);
        give(player, BLISTERWOOD_FLAIL_ITEM_ID, 1);
        flailJustBought.add(player);
        // Before the fight there is nowhere for "Let's go." to take the player: ours, as above.
        if (quest.getStage(player) < STAGE.CASTLE_FIGHT) {
          player.sendMessage("Veliaf gives you a Blisterwood Flail.");
          event.end = true;
        }
        return;
      case "UPl9kU": // recovering a lost tome from Ivan (none after a completion without experience)
        if (tomeLost(player)) give(player, TOME_ITEM_ID, 1);
        return;
      case "4aL_8b": // Mordan hands you a severed leg (after Blood Moon Rises)
        if (!MORDAN_IDS.has(event.npcId)) return;
        if (freeSlots(player) < 1) {
          player.sendMessage("You don't have enough inventory space.");
          event.end = true;
          return;
        }
        give(player, ItemIdentifiers.SEVERED_LEG_2, 1); // 24792
        return;
      case "ZoWCuH": // Ivan's post-Sins Drakan's medallion reclaim interface
      case "R8U1L0":
        if (!IVAN_IDS.has(event.npcId) || !quest.isComplete(player)) return;
        if (held(player, DRAKANS_MEDALLION_ITEM_ID)) {
          player.sendMessage("You already have a Drakan's medallion.");
          return;
        }
        if (freeSlots(player) < 1) {
          player.sendMessage("You need an empty inventory slot to reclaim a Drakan's medallion.");
          return;
        }
        give(player, DRAKANS_MEDALLION_ITEM_ID, 1);
        return;
      default:
        return;
    }
  }

  const flailMissing = (player) => player.sendMessage(FLAIL_LEFT_BEHIND);

  /** The walk talk's own "I'm ready." branch: four lines, then Castle Drakan. */
  function readySteps(steps) {
    const choice = steps.find((step) => step.type === "choice" && step.options?.some((entry) => entry.text === "I'm ready."));
    return choice?.options.find((entry) => entry.text === "I'm ready.").steps ?? [];
  }

  function handleDialogueChoice(event) {
    const { player, option, npcId } = event;
    if (!player) return;
    // These two options are "same as above" jumps, which the dialogue runner resolves by text across
    // the whole page: to the Ivan escort's "I'm ready." and the laboratory's "Let's go.". So they run here.
    if (option === "I'm ready." && VANESCULA_IDS.has(npcId) && quest.getStage(player) >= STAGE.READY) {
      event.end = true;
      if (hasBlisterwoodFlail(player)) startTranscript(api, player, npcId, PAGE, SAFALAAN_RETURN.variant, readySteps);
      else flailMissing(player);
      return;
    }
    // In the quest's talk with Hameln this option runs on into his own page's talk for after starting the quest
    // (rsprox 227/910303); the quest's page has no lines for it.
    if (HAMELN_IDS.has(npcId) && option === "You don't look like locals." && hamelnChoice(player)) {
      event.end = true;
      startTranscript(api, player, npcId, "Hameln the Jester", "standard-dialogue-after-starting-sins-of-the-father",
        (steps) => steps.find((step) => step.type === "choice").options.find((entry) => entry.text === option).steps);
      return;
    }
    if (VELIAF_IDS.has(npcId) && flailJustBought.delete(player) && option === "Let's go.") {
      event.end = true;
      castle.resume(player);
      return;
    }
    // The wiki only carries the start hook on the low-combat branch of the
    // opening offer; the normal "Yes." needs starting here.
    if (
      option === "Yes." &&
      VELIAF_IDS.has(npcId) &&
      quest.getStage(player) === STAGE.UNSTARTED &&
      near(player, VELIAF_SLEPE_TILE, 12) &&
      meetsRequirements(player)
    ) {
      advance(player, STAGE.STARTED);
    }
  }

  function handleStartHook(event) {
    const { player, npcId, hook } = event;
    if (hook !== START_HOOK || !VELIAF_IDS.has(npcId)) return;
    if (quest.getStage(player) !== STAGE.UNSTARTED) return;
    if (!meetsRequirements(player)) {
      requirementsMessage(player);
      return;
    }
    advance(player, STAGE.STARTED);
  }

  // ---------------------------------------------------------------------------
  // Stage advancement
  // ---------------------------------------------------------------------------

  function advance(player, stage) {
    markSchema(player);
    if (quest.getStage(player) >= stage) return;
    quest.setStage(player, stage);
    applyStageSpawns(player);
    syncVisuals(player);
    syncQuestObjects(player);
  }

  function handleStageChanged(event) {
    if (!event.player) return;
    // Veliaf moves to Slepe once A Taste of Hope is done.
    if (event.key === PREREQUISITE_KEY) {
      syncVisuals(event.player);
      return;
    }
    if (event.key !== "sins_of_the_father") return;
    markSchema(event.player);
    applyStageSpawns(event.player);
    syncVisuals(event.player);
    syncQuestObjects(event.player);
  }

  // ---------------------------------------------------------------------------
  // Which part of the transcript each of the cast has for the player, for Talk-to and the generic
  // variant selector. A choice is a variant name, { variant, from } (that variant from the line
  // matching `from` on), { variant, select } (its steps reshaped), { say } (a line outside the
  // quest's variants) or null.
  // ---------------------------------------------------------------------------

  const GRAVEYARD_MEETING = "a-nice-and-simple-plan-meeting-at-the-icyene-graveyard";
  const WOODS_MEETING = "an-unwelcome-surprise-meeting-at-the-haunted-woods";
  const PATERDOMUS_BRIEFING = "an-unwelcome-surprise-checking-in-at-paterdomus";
  const MAUSOLEUM_TALK = "a-nice-and-simple-plan-the-secret-of-safalaan-hallow-part-1";
  const BEFORE_UNLOCKING = `${MAUSOLEUM_TALK}-speaking-to-the-myreque-before-unlocking-the-door-talking-to-`;
  const WEAPONS_PLAN = "a-nice-and-simple-plan-weapons-upgrade";
  const DISGUISE_BRIEFING = "a-vyre-ry-noble-disguise-talking-to-veliaf-safalaan-or-vanescula";
  const PRISON_TALK = "the-branches-of-darkmeyer-infiltrating-darkmeyer-lord-jovkai-s-prison-talking-to-maria-gadderanks";
  const VERTIDA_LOGS_TALK = "the-final-preparations-talking-to-vertida-with-eight-blisterwood-logs";
  const POLMAFI_HIDEOUT = "a-vyre-ry-noble-disguise-meiyerditch-hideout-talking-to-polmafi-if-the-player-";
  const FLAIL_TALK = "the-final-preparations-calm-before-the-storm-talking-to-veliaf-with";
  const VELIAF_AFTER_DEATH = "a-bloody-show-vanstrom-during-the-fight-talking-to-veliaf-after-dying-during-the-fight";
  // After the escape (134-136) whoever is left in the hideout plays the ending again.
  const PLAY_ENDING = { run: (player) => hideout.start(player) };
  // The end of Safalaan's walk talk, for a talk shut after "You and Safalaan return to the graveyard."
  const SAFALAAN_RETURN = {
    variant: "the-final-preparations-calm-before-the-storm-talking-to-safalaan",
    from: /^Well it looks like everything is ready\./,
  };

  /**
   * A first talk that live runs straight on into the "again" one: `variant` without its closing
   * line, then `next` from its first line matching `from` (all five captures).
   */
  function chainedTalk(variant, next, from) {
    return {
      variant,
      select: (steps) => {
        const more = loadTranscripts(api)?.[PAGE]?.variants?.[next] ?? [];
        const start = more.findIndex((step) => from.test(step.player ?? step.text ?? ""));
        return start < 0 ? steps : [...steps.slice(0, -1), ...more.slice(start)];
      },
    };
  }

  /** Two Veliafs and two Safalaans are about at some stages: where the player stands says which. */
  const playerY = (player) => {
    // In a cutscene's copy, the tile it stands for.
    const location = cutscenes?.get(player) ? cutscenes.Scenes.toSource(player) : player.getLocation?.();
    return location?.getY?.() ?? 0;
  };
  const underground = (player) => playerY(player) > 6400;
  const inSlepe = (player) => playerY(player) >= 3250 && playerY(player) < 3450;

  function veliafChoice(player, event) {
    const stage = quest.getStage(player);
    const slepe = "a-vyre-ry-noble-disguise-going-back-to-slepe-talking-to-veliaf";
    // In the manor once Damien is dead, whether in the scene or after leaving it.
    if (VELIAF_MANOR_IDS.has(event?.npcId) && stage >= STAGE.DAMIEN_DONE && stage < STAGE.DARKMEYER) {
      return stage < STAGE.DARKMEYER_PLAN ? `${slepe}-2` : `${slepe}-talking-to-veliaf-again-2`;
    }
    // Only the Slepe Veliaf is ours before the start: the Burgh de Rott one belongs to earlier quests.
    if (stage === STAGE.UNSTARTED) {
      return near(player, VELIAF_SLEPE_TILE, 12) ? "slepe-s-sleeper-plague-talking-to-veliaf" : null;
    }
    if (stage >= STAGE.COMPLETE) return null;
    if (stage < STAGE.HAMELN) return "slepe-s-sleeper-plague-talking-to-veliaf-talking-to-veliaf-again";
    if (stage < STAGE.FOLLOWING) return "slepe-s-sleeper-plague-talking-to-hameln-report-back-to-veliaf";
    // Ours: no capture talks to him while Carl is being dealt with.
    if (stage < STAGE.LAB_DESTROYED) return "slepe-s-sleeper-plague-talking-to-veliaf-talking-to-veliaf-again";
    if (stage < STAGE.VELIAF_REPORTED) return "an-unwelcome-surprise-reporting-back-to-veliaf";
    if (stage < STAGE.FIND_IVAN) {
      // Still outside the church after "meet me at Paterdomus" (ours: his line again).
      if (stage < STAGE.PATERDOMUS && inSlepe(player)) {
        return { say: "Meet me at Paterdomus friend. We will check in with Drezel and Ivan, before continuing our investigation." };
      }
      return PATERDOMUS_BRIEFING;
    }
    if (stage < STAGE.MEETING_DONE) {
      return underground(player) ? `${PATERDOMUS_BRIEFING}-talking-to-veliaf-again` : WOODS_MEETING;
    }
    if (stage < STAGE.ESCORT_DONE) return null;
    if (stage < STAGE.BOAT_READY) return "an-unwelcome-surprise-talking-to-veliaf-at-burgh-de-rott";
    if (stage < STAGE.GRAVEYARD) return "an-unwelcome-surprise-talking-to-veliaf-at-burgh-de-rott-talking-to-veliaf-again";
    if (stage < STAGE.MEETING_OVER) return GRAVEYARD_MEETING;
    if (stage < STAGE.CONVINCING) return `${BEFORE_UNLOCKING}veliaf`;
    if (stage < STAGE.CONVINCED) {
      const talk = "a-nice-and-simple-plan-convincing-the-myreque-talking-to-veliaf";
      const asked = hasBit(player, BIT_VELIAF_ASKED);
      if (allConvinced(player)) {
        const last = `${talk}-talking-to-veliaf-again-after-convincing-everyone-else`;
        return asked ? last : chainedTalk(talk, last, /^You know, all the others/);
      }
      return asked ? `${talk}-talking-to-veliaf-again-before-convincing-everyone-else` : talk;
    }
    if (stage < STAGE.LAB_PLAN) return WEAPONS_PLAN;
    if (stage < STAGE.BOOK_GIVEN) return `${WEAPONS_PLAN}-talking-to-veliaf`;
    if (stage < STAGE.DISGUISE_BRIEF) return DISGUISE_BRIEFING;
    if (stage < STAGE.DISGUISE_READY) return `${DISGUISE_BRIEFING}-talking-to-veliaf-again`;
    if (stage < STAGE.DAMIEN_DONE) {
      // At 80 he is still in the graveyard too.
      if (!inSlepe(player)) return "a-vyre-ry-noble-disguise-kill-two-birds-with-one-stone-talking-to-veliaf-again";
      return stage < STAGE.DAMIEN_READY ? slepe : `${slepe}-talking-to-veliaf-again`;
    }
    if (stage < STAGE.DARKMEYER_PLAN) return `${slepe}-2`;
    if (stage < STAGE.DARKMEYER && inSlepe(player)) return `${slepe}-talking-to-veliaf-again-2`;
    if (stage < STAGE.LOGS_GIVEN) return "the-branches-of-darkmeyer-talking-to-vanescula-with-the-scented-disguise-talking-to-veliaf-again";
    if (stage < STAGE.FLAIL) return `${FLAIL_TALK}out-a-blisterwood-flail`;
    if (stage >= STAGE.CASTLE_ARRIVAL && stage <= STAGE.VANSTROM_DEAD && retrieval.held(player)) return VELIAF_AFTER_DEATH;
    if (flailLostFromVeliaf(player, stage)) return VELIAF_FLAIL_SALE;
    if (stage < STAGE.SAFALAAN_WALK) return `${FLAIL_TALK}-a-blisterwood-flail`;
    if (stage >= STAGE.SAFALAAN_BACK && stage < STAGE.READY) return SAFALAAN_RETURN;
    if (stage < STAGE.CASTLE_ARRIVAL) return `${FLAIL_TALK}-a-blisterwood-flail-talking-to-veliaf-again`;
    // From the arrival to the escape he takes the player back (unless he holds a death's items, above).
    if (stage <= STAGE.VANSTROM_DEAD) return VELIAF_FLAIL_SALE;
    return underground(player) ? PLAY_ENDING : null;
  }

  function safalaanChoice(player) {
    const stage = quest.getStage(player);
    const atLab = underground(player);
    if (stage < STAGE.GRAVEYARD || stage >= STAGE.VANSTROM_DEAD) return null;
    if (stage < STAGE.MEETING_OVER) return GRAVEYARD_MEETING;
    if (stage < STAGE.CONVINCING) return `${BEFORE_UNLOCKING}safalaan`;
    if (stage < STAGE.CONVINCED) return null;
    if (stage < STAGE.LAB_PLAN) return WEAPONS_PLAN;
    if (stage < STAGE.LAB_READY) {
      return atLab ? "a-nice-and-simple-plan-the-meiyerditch-laboratories" : `${WEAPONS_PLAN}-talking-to-safalaan`;
    }
    // Still before the fight at 62: the player left it, and this takes them back in.
    if (stage < STAGE.BLOODVELD_DEAD) {
      return atLab ? "a-nice-and-simple-plan-the-meiyerditch-laboratories-talking-to-safalaan-before-being-ready"
        : `${WEAPONS_PLAN}-talking-to-safalaan`;
    }
    const afterFight = "a-nice-and-simple-plan-after-defeating-the-mutated-bloodveld";
    if (stage < STAGE.RESEARCH_HUNT) return afterFight;
    const afterBook = "a-nice-and-simple-plan-talking-to-safalaan-after-getting-the-book";
    if (stage < STAGE.BOOK_GIVEN) {
      return held(player, HAEMALCHEMY_VOL_2_ITEM_ID) ? afterBook : `${afterFight}-talking-to-safalaan-again`;
    }
    if (stage < STAGE.DISGUISE_BRIEF) {
      return atLab ? `${afterBook}-talking-to-safalaan-after-giving-the-book` : DISGUISE_BRIEFING;
    }
    if (stage >= STAGE.DISGUISE_READY && stage < STAGE.DARKMEYER) {
      return "a-vyre-ry-noble-disguise-kill-two-birds-with-one-stone-talking-to-safalaan-again";
    }
    if (stage >= STAGE.DARKMEYER && stage < STAGE.LOGS_GIVEN) {
      return "the-branches-of-darkmeyer-talking-to-vanescula-with-the-scented-disguise-talking-to-safalaan-again";
    }
    if (stage < STAGE.SAFALAAN_WALK) return `${DISGUISE_BRIEFING}-talking-to-safalaan-again`;
    if (stage < STAGE.SAFALAAN_BACK) return "the-final-preparations-calm-before-the-storm-talking-to-safalaan";
    if (stage < STAGE.CASTLE_FIGHT) return SAFALAAN_RETURN;
    return null;
  }

  function vanesculaChoice(player) {
    const stage = quest.getStage(player);
    if (stage < STAGE.MEETING_OVER || stage >= STAGE.CASTLE_FIGHT) return null;
    if (stage < STAGE.PUZZLE_READY) return MAUSOLEUM_TALK;
    if (stage < STAGE.CONVINCING) return `${BEFORE_UNLOCKING}vanescula`;
    if (stage < STAGE.CONVINCED) return "a-nice-and-simple-plan-convincing-the-myreque-talking-to-vanescula";
    if (stage < STAGE.LAB_PLAN) return WEAPONS_PLAN;
    if (stage < STAGE.BOOK_GIVEN) return `${WEAPONS_PLAN}-talking-to-vanescula`;
    if (stage < STAGE.DISGUISE_BRIEF) return DISGUISE_BRIEFING;
    const damienPlan = "a-vyre-ry-noble-disguise-kill-two-birds-with-one-stone-talking-to-vanescula";
    if (stage < STAGE.DISGUISE_READY) {
      return `${damienPlan}-${hasVyreNoble(player) ? "after" : "before"}-getting-a-vyre-noble-disguise`;
    }
    if (stage < STAGE.DAMIEN_DONE) return `${damienPlan}-again`;
    const darkmeyer = "the-branches-of-darkmeyer-talking-to-vanescula-with-the-scented-disguise";
    if (stage < STAGE.DARKMEYER) {
      return hasScented(player) ? darkmeyer : "the-branches-of-darkmeyer-talking-to-vanescula-without-the-scented-disguise";
    }
    if (stage < STAGE.TREE_WEAKENED) return `${darkmeyer}-talking-to-vanescula-again`;
    if (stage < STAGE.LOGS_GIVEN) {
      return `the-final-preparations-talking-to-vanescula-with${logCount(player) >= 8 ? "" : "out"}-eight-blisterwood-logs`;
    }
    if (stage < STAGE.FLAIL) return "the-final-preparations-talking-to-vanescula-with-eight-blisterwood-logs-talking-to-vanescula-again";
    // All captures speak to Vanescula once the flail is made; Veliaf answers in the same talk.
    if (stage < STAGE.SAFALAAN_WALK) {
      return hasBlisterwoodFlail(player) ? `${FLAIL_TALK}-a-blisterwood-flail` : `${FLAIL_TALK}out-a-blisterwood-flail`;
    }
    if (stage < STAGE.SAFALAAN_BACK) return `${FLAIL_TALK}-a-blisterwood-flail-talking-to-vanescula-again`;
    if (stage < STAGE.READY) return SAFALAAN_RETURN;
    return "the-final-preparations-calm-before-the-storm-talking-to-vanescula-after-safalaan-returns";
  }

  function vertidaChoice(player, event) {
    // The completed A Taste of Hope reclaim owns the old-base Vertida while
    // the player has no flail to hand.
    if (tasteFlailReclaimDue(player, event.npc)) return null;
    const stage = quest.getStage(player);
    if (stage < STAGE.GRAVEYARD || stage >= STAGE.VANSTROM_DEAD) return null;
    if (stage < STAGE.MEETING_OVER) return "a-nice-and-simple-plan-speaking-to-the-myreque-talking-to-vertida";
    if (stage < STAGE.CONVINCING) return `${BEFORE_UNLOCKING}vertida`;
    if (stage < STAGE.CONVINCED) {
      const talk = "a-nice-and-simple-plan-convincing-the-myreque-talking-to-vertida";
      return hasBit(player, BIT_VERTIDA) ? `${talk}-talking-to-vertida-again` : talk;
    }
    if (stage < STAGE.DARKMEYER) return `${WEAPONS_PLAN}-talking-to-vertida`;
    if (stage < STAGE.LOGS_GIVEN) return "the-final-preparations-talking-to-vertida-without-eight-blisterwood-logs";
    if (stage < STAGE.VERTIDA_LOGS) {
      return logCount(player) >= 8 ? VERTIDA_LOGS_TALK : "the-final-preparations-talking-to-vertida-without-eight-blisterwood-logs";
    }
    if (stage < STAGE.FLAIL) return `${VERTIDA_LOGS_TALK}-talking-to-vertida-again`;
    if (stage < STAGE.SAFALAAN_WALK) return `${VERTIDA_LOGS_TALK}-talking-to-vertida-with-a-blisterwood-flail`;
    return { say: "Myreque prevail, friend." };
  }

  /** Kael and Radigad: the same shape of talks. */
  function memberChoice(player, name, bit, idle) {
    const stage = quest.getStage(player);
    if (stage < STAGE.GRAVEYARD || stage >= STAGE.CASTLE_FIGHT) return null;
    if (stage < STAGE.MEETING_OVER) return `a-nice-and-simple-plan-speaking-to-the-myreque-talking-to-${name}`;
    if (stage < STAGE.CONVINCING) return `${BEFORE_UNLOCKING}${name}`;
    if (stage < STAGE.CONVINCED) {
      const talk = `a-nice-and-simple-plan-convincing-the-myreque-talking-to-${name}`;
      return hasBit(player, bit) ? `${talk}-talking-to-${name}-again-after-convincing-him` : talk;
    }
    if (stage < STAGE.LOGS_GIVEN) return `${WEAPONS_PLAN}-talking-to-${name}`;
    return { say: idle };
  }

  const kaelChoice = (player) => memberChoice(player, "kael", BIT_KAEL, "Good to see you, friend.");
  const radigadChoice = (player) => memberChoice(player, "radigad", BIT_RADIGAD, "Well met, friend.");

  function polmafiChoice(player) {
    const stage = quest.getStage(player);
    if (stage < STAGE.GRAVEYARD || stage >= STAGE.VANSTROM_DEAD) return null;
    if (stage < STAGE.MEETING_OVER) return "a-nice-and-simple-plan-speaking-to-the-myreque-talking-to-polmafi";
    if (stage < STAGE.CONVINCING) return `${BEFORE_UNLOCKING}polmafi`;
    if (stage < STAGE.CONVINCED) {
      const talk = "a-nice-and-simple-plan-convincing-the-myreque-talking-to-polmafi";
      if (hasBit(player, BIT_POLMAFI)) return `${talk}-talking-to-polmafi-again-after-convincing-him`;
      const again = `${talk}-talking-to-polmafi-again-`;
      // "Again" means Polmafi himself has been asked, whoever else has been seen.
      if (hasFlag(player, FLAG_POLMAFI_ASKED)) {
        return `${again}${hasBit(player, BIT_RADIGAD) ? "after" : "before"}-talking-to-radigad`;
      }
      return hasBit(player, BIT_RADIGAD) ? chainedTalk(talk, `${again}after-talking-to-radigad`, /^Well maybe/) : talk;
    }
    if (stage < STAGE.DISGUISE_BRIEF) return `${WEAPONS_PLAN}-talking-to-polmafi`;
    const has = `${POLMAFI_HIDEOUT}already-have-a-vyrewatch-outfit`;
    const hasNot = `${POLMAFI_HIDEOUT}does-not-already-have-a-vyrewatch-outfit`;
    const outfit = hasVyrewatchOutfit(player);
    if (stage < STAGE.DISGUISE_ASKED) {
      // Carrying it already: the same opening, then straight to the hand-over (capture 102).
      return outfit ? { variant: hasNot, select: (steps) => openingThenHandOver(steps, has) } : hasNot;
    }
    if (stage < STAGE.DISGUISE_GIVEN) {
      return `${hasNot}-talking-to-polmafi-again-${outfit ? "after" : "without"}-getting-a-vyrewatch-outfit`;
    }
    // Ours (not captured): shut after the hand-over, he finishes it; once made, he points at the spares.
    if (stage < STAGE.DISGUISE_MADE) {
      return { variant: has, select: (steps) => handOverFrom(steps, /^Here's your finished disguise/) };
    }
    if (stage < STAGE.LOGS_GIVEN) return { variant: has, select: (steps) => handOverFrom(steps, /^There was enough material/) };
    return { say: "Be careful out there, friend." };
  }

  /** The first talk up to what the player needs, then the already-have talk from Polmafi's answer. */
  function openingThenHandOver(steps, has) {
    const handOver = loadTranscripts(api)?.[PAGE]?.variants?.[has] ?? [];
    const asked = steps.findIndex((step) => /^I need to look like/.test(step.player ?? ""));
    return asked < 0 || !handOver.length ? steps : [...steps.slice(0, asked + 1), ...handOver.slice(1)];
  }

  /** The "Here you go." option's steps from the line matching `from`. */
  function handOverFrom(steps, from) {
    const option = steps.find((step) => step.type === "choice")?.options?.find((entry) => entry.text === "Here you go.");
    const start = option?.steps.findIndex((step) => from.test(step.text ?? "")) ?? -1;
    return start < 0 ? steps : option.steps.slice(start);
  }

  function ivanChoice(player, event) {
    const stage = quest.getStage(player);
    if (stage >= STAGE.VANSTROM_DEAD) {
      return stage >= STAGE.ESCAPED && stage < STAGE.COMPLETE && underground(player) ? PLAY_ENDING : null;
    }
    if (stage < STAGE.FIND_IVAN) return null;
    if (stage < STAGE.MEETING_DONE) return WOODS_MEETING;
    const escorting = "an-unwelcome-surprise-escorting-ivan-again";
    if (stage < STAGE.ESCORT_DONE) {
      // Off the trek (it was abandoned), Ivan offers to set off again.
      return trek.trekking(player) ? `${escorting}-talking-to-ivan-during-temple-trekking` : escorting;
    }
    if (stage < STAGE.BOATHOUSE) return `${escorting}-finishing-temple-trekking`;
    if (stage < STAGE.GRAVEYARD) return "an-unwelcome-surprise-talking-to-veliaf-at-burgh-de-rott-talking-to-ivan-again";
    if (stage < STAGE.MEETING_OVER) return "a-nice-and-simple-plan-speaking-to-the-myreque-talking-to-ivan";
    if (stage < STAGE.CONVINCING) return `${BEFORE_UNLOCKING}ivan`;
    if (stage < STAGE.CONVINCED) {
      const talk = "a-nice-and-simple-plan-convincing-the-myreque-talking-to-ivan";
      return hasBit(player, BIT_IVAN) ? `${talk}-talking-to-ivan-again-after-convincing-him` : talk;
    }
    if (stage < STAGE.DISGUISE_BRIEF) return `${WEAPONS_PLAN}-talking-to-ivan`;
    if (stage < STAGE.SAFALAAN_WALK && event.npcId !== IVAN_ESCORT_ID) {
      return stage < STAGE.FLAIL ? "a-vyre-ry-noble-disguise-talking-to-ivan"
        : "the-final-preparations-calm-before-the-storm-talking-to-ivan";
    }
    return null;
  }

  function hamelnChoice(player) {
    const stage = quest.getStage(player);
    if (stage < STAGE.STARTED || stage >= STAGE.FOLLOWING) return null;
    return stage < STAGE.HAMELN
      ? "slepe-s-sleeper-plague-talking-to-hameln"
      : "slepe-s-sleeper-plague-talking-to-hameln-talking-to-hameln-again";
  }

  function carlChoice(player) {
    const stage = quest.getStage(player);
    if (stage < STAGE.HAMELN || stage >= STAGE.LAB_DESTROYED) return null;
    return stage >= STAGE.CARL_ASKED ? "plague-s-end-talking-to-carl-talking-to-carl-again" : "plague-s-end-talking-to-carl";
  }

  function drezelChoice(player) {
    const stage = quest.getStage(player);
    if (stage < STAGE.VELIAF_REPORTED || stage >= STAGE.ESCORT) return null;
    // Ours: before the briefing is done, talking to Drezel plays it too.
    if (stage < STAGE.FIND_IVAN) return PATERDOMUS_BRIEFING;
    return stage < STAGE.MEETING_DONE
      ? `${PATERDOMUS_BRIEFING}-talking-to-drezel-again`
      : "an-unwelcome-surprise-talking-to-drezel-after-attending-the-meeting";
  }

  function mariaChoice(player) {
    const stage = quest.getStage(player);
    if (stage < STAGE.MORDAN_FOUND || stage >= STAGE.ARBORETUM) return null;
    return stage < STAGE.SLAVES_RETURNED
      ? PRISON_TALK
      : "the-branches-of-darkmeyer-infiltrating-darkmeyer-lord-jovkai-s-prison-talking-to-maria-afterwards";
  }

  function guardChoice(player, event) {
    const stage = quest.getStage(player);
    if (!PRISON_GUARD_IDS.has(event.npcId) || stage < STAGE.MORDAN_FOUND || stage >= STAGE.ARBORETUM) return null;
    const talk = "the-branches-of-darkmeyer-infiltrating-darkmeyer-lord-jovkai-s-prison-talking-to-the-vyrewatch-guard";
    return stage < STAGE.SLAVES_RETURNED ? talk : `${talk}-afterwards`;
  }

  function ronChoice(player) {
    const stage = quest.getStage(player);
    if (stage < STAGE.MORDAN_FOUND || stage >= STAGE.ARBORETUM) return null;
    return "the-branches-of-darkmeyer-infiltrating-darkmeyer-lord-jovkai-s-prison-talking-to-ron-gadderanks";
  }

  function mordanChoice(player) {
    const stage = quest.getStage(player);
    if (stage >= STAGE.COMPLETE && questComplete(player, BLOOD_MOON_KEY)) {
      return { page: "Mordan Nikazsi", variant: "after-completion-of-the-blood-moon-rises" };
    }
    if (stage < STAGE.DARKMEYER || stage >= STAGE.COMPLETE) return null;
    const talk = "the-branches-of-darkmeyer-infiltrating-darkmeyer-talking-to-mordan";
    if (stage < STAGE.DESMODUS_TASK) return `${talk}-before-talking-to-desmodus`;
    if (stage < STAGE.MORDAN_FOUND) return talk;
    return `${talk}-talking-to-mordan-again-${stage < STAGE.SLAVES_RETURNED ? "before" : "after"}-finding-desmodus-slaves`;
  }

  function desmodusChoice(player) {
    const stage = quest.getStage(player);
    if (stage < STAGE.DARKMEYER || stage >= STAGE.LOGS_GIVEN) return null;
    const infiltrating = "the-branches-of-darkmeyer-infiltrating-darkmeyer-";
    if (stage < STAGE.DESMODUS_TASK) return `${infiltrating}talking-to-desmodus-lasiurus-before-attempting-to-enter-the-arboretum`;
    const refused = `${infiltrating}attempting-to-enter-the-arboretum-talking-to-desmodus-`;
    if (stage < STAGE.MORDAN_FOUND) return `${refused}again-before-finding-mordan`;
    if (stage < STAGE.SLAVES_RETURNED) return `${refused}after-finding-mordan-but-before-getting-the-slaves-back`;
    const retrieved = `${infiltrating}talking-to-desmodus-after-retrieving-the-slaves`;
    return stage < STAGE.ARBORETUM ? retrieved : `${retrieved}-talking-to-desmodus-again`;
  }

  // ---------------------------------------------------------------------------
  // Talk-to handlers
  // ---------------------------------------------------------------------------

  /** Plays a cast member's choice; false leaves the talk to others. */
  function playChoice(event, ids, choose) {
    if (!ids.has(event.npcId)) return false;
    const { player, npcId } = event;
    const choice = choose(player, event);
    if (!choice) return false;
    if (choice.run) {
      choice.run(player);
    } else if (choice.page) {
      startTranscript(api, player, npcId, choice.page, choice.variant, undefined, event.npc);
    } else if (choice.say) {
      say(player, npcId, choice.say);
    } else if (choice.from) {
      startTranscript(api, player, npcId, PAGE, choice.variant,
        (steps) => steps.slice(Math.max(0, steps.findIndex((step) => choice.from.test(step.text ?? step.player ?? "")))));
    } else if (choice.select) {
      startTranscript(api, player, npcId, PAGE, choice.variant, choice.select);
    } else {
      play(player, npcId, choice);
    }
    return true;
  }

  const talkVeliaf = (event) => playChoice(event, VELIAF_IDS, veliafChoice);
  const collectFromVeliaf = (event) => retrieval.collect(event);
  const talkSafalaan = (event) => playChoice(event, SAFALAAN_IDS, safalaanChoice);
  const talkVanescula = (event) => playChoice(event, VANESCULA_IDS, vanesculaChoice);
  const talkVertida = (event) => playChoice(event, VERTIDA_IDS, vertidaChoice);
  const talkKael = (event) => playChoice(event, KAEL_IDS, kaelChoice);
  const talkRadigad = (event) => playChoice(event, RADIGAD_IDS, radigadChoice);
  const talkPolmafi = (event) => playChoice(event, POLMAFI_IDS, polmafiChoice);
  const talkDrezel = (event) => playChoice(event, DREZEL_IDS, drezelChoice);
  const talkHameln = (event) => playChoice(event, HAMELN_IDS, hamelnChoice);
  const talkCarl = (event) => playChoice(event, CARL_IDS, carlChoice);
  const talkMaria = (event) => playChoice(event, MARIA_IDS, mariaChoice);
  const talkMordan = (event) => playChoice(event, MORDAN_IDS, mordanChoice);
  const talkDesmodus = (event) => playChoice(event, DESMODUS_IDS, desmodusChoice);
  const talkGuard = (event) => playChoice(event, PRISON_GUARD_IDS, guardChoice);
  const talkRon = (event) => playChoice(event, RON_IDS, ronChoice);

  function talkIvan(event) {
    const { player, npcId } = event;
    if (!IVAN_IDS.has(npcId)) return false;
    if (quest.isComplete(player)) {
      if (tomeLost(player) && npcId !== IVAN_ESCORT_ID) {
        play(player, npcId, "shattered-after-escaping-from-castle-drakan-recovering-a-lost-tome-of-experience-from-ivan");
        return true;
      }
      return false;
    }
    return playChoice(event, IVAN_IDS, ivanChoice);
  }

  // ---------------------------------------------------------------------------
  // Generic variant selector (the generic Talk-to path and the dialogue tests)
  // ---------------------------------------------------------------------------

  const CAST_CHOICES = [
    [VELIAF_IDS, veliafChoice], [SAFALAAN_IDS, safalaanChoice], [HAMELN_IDS, hamelnChoice], [CARL_IDS, carlChoice],
    [DREZEL_IDS, drezelChoice], [IVAN_IDS, ivanChoice], [VERTIDA_IDS, vertidaChoice], [KAEL_IDS, kaelChoice],
    [RADIGAD_IDS, radigadChoice], [POLMAFI_IDS, polmafiChoice], [VANESCULA_IDS, vanesculaChoice],
    [MARIA_IDS, mariaChoice], [MORDAN_IDS, mordanChoice], [DESMODUS_IDS, desmodusChoice],
    [PRISON_GUARD_IDS, guardChoice], [RON_IDS, ronChoice],
  ];

  function selectVariant(event) {
    const { player, npcId } = event;
    if (!player || !npcId) return null;
    if (HAMELN_IDS.has(npcId) && !hamelnChoice(player) && quest.getStage(player) !== STAGE.UNSTARTED) {
      // His own page has a talk for after the quest's lines with him and one for after the quest.
      return `standard-dialogue-after-${quest.isComplete(player) ? "completing" : "starting"}-sins-of-the-father`;
    }
    if (quest.isComplete(player)) {
      // Post-Sins Ivan keeps the canonical transcript with the medallion reclaim
      // option. Blood Moon owns Ivan while it is in progress (and after it is
      // complete); its earlier variant hook supplies that page instead.
      const bloodMoonOwned = questStarted(player, BLOOD_MOON_KEY) || questComplete(player, BLOOD_MOON_KEY);
      if (HIDEOUT_IVAN_IDS.has(npcId) && !bloodMoonOwned) {
        return "standard-dialogue-after-completing-sins-of-the-father";
      }
      if (npcId === NpcIdentifiers.DREZEL && !bloodMoonOwned) {
        return { page: "Drezel", variant: "standard-dialogue-after-priest-in-peril-after-sins-of-the-father" };
      }
      if (npcId === NpcIdentifiers.OLD_MAN_RAL || npcId === NpcIdentifiers.OLD_MAN_RAL_2) {
        return { page: "Old Man Ral", variant: "standard-dialogue-after-sins-of-the-father" };
      }
      return null;
    }
    if (quest.getStage(player) === STAGE.UNSTARTED && !(VELIAF_IDS.has(npcId) && meetsRequirements(player))) return null;
    const choice = CAST_CHOICES.find(([ids]) => ids.has(npcId))?.[1](player, event);
    if (!choice) return null;
    return typeof choice === "string" ? choice : choice.variant ?? null;
  }

  // ---------------------------------------------------------------------------
  // NPC deaths
  // ---------------------------------------------------------------------------

  function handleNpcDeath(event) {
    const killer = event.killer;
    if (!killer || killer.isPlayer?.() !== true) return;
    const player = killer;
    const stage = quest.getStage(player);
    if (stage === STAGE.ESCORT && trek.handleNpcDeath(event)) return;
    if (event.npcId === KROY_FIGHT_ID && stage >= STAGE.KROY_FIGHT && stage < STAGE.KROY_DEAD) {
      advance(player, STAGE.KROY_DEAD);
      player.getPacketSender().sendSong(SONG_KROY_DEAD);
      play(player, KROY_FIGHT_ID, "plague-s-end-after-killing-kroy");
      return;
    }
    if (event.npcId === BLOODVELD_ID && stage === STAGE.BLOODVELD) {
      lab.bloodveldDied(player);
    }
  }

  // ---------------------------------------------------------------------------
  // Object interactions
  // ---------------------------------------------------------------------------

  function ownsNoblePiece(player, itemId) {
    if (held(player, itemId)) return true;
    if ((player.getEquipment().getItems() || []).some((item) => item?.getId?.() === itemId)) return true;
    return (player.getBanks?.() ?? []).some((bank) => Number(bank?.getAmount?.(itemId) ?? 0) > 0);
  }

  function disguiseChestEvent(event, objectId) {
    if (!event?.player || event.objectId !== objectId) return false;
    const location = event.location ?? event.object?.getLocation?.();
    const x = location?.x ?? location?.getX?.();
    const y = location?.y ?? location?.getY?.();
    const z = location?.z ?? location?.getZ?.() ?? 0;
    return x === DISGUISE_CHEST_TILE.x && y === DISGUISE_CHEST_TILE.y && z === DISGUISE_CHEST_TILE.z;
  }

  function hasOpenDisguiseChest(player) {
    const object = personalObjects.get(player)?.get(personalKey(DISGUISE_CHEST_TILE));
    return object?.getId?.() === DISGUISE_CHEST_OPEN_ID;
  }

  function openDisguiseChest(event) {
    if (quest.getStage(event.player) < STAGE.DISGUISE_MADE) return false;
    if (!disguiseChestEvent(event, DISGUISE_CHEST_CLOSED_ID)) return false;
    event.handled = true;
    syncPersonalObject(event.player, DISGUISE_CHEST_TILE, DISGUISE_CHEST_OPEN_ID, 10, 2);
    return true;
  }

  function searchDisguiseChest(event) {
    const { player } = event;
    if (quest.getStage(player) < STAGE.DISGUISE_MADE) return false;
    if (!disguiseChestEvent(event, DISGUISE_CHEST_OPEN_ID) || !hasOpenDisguiseChest(player)) return false;
    event.handled = true;
    // Polmafi's spares are the noble disguise; after Damien's blood the set is scented.
    const pieces = quest.getStage(player) >= STAGE.DAMIEN_DONE ? VYRE_NOBLE_SCENTED_IDS : VYRE_NOBLE_UNSCENTED_IDS;
    for (const itemId of pieces) {
      if (ownsNoblePiece(player, itemId)) continue;
      if (!give(player, itemId, 1)) break;
    }
    return true;
  }

  function shutDisguiseChest(event) {
    if (quest.getStage(event.player) < STAGE.DISGUISE_MADE) return false;
    if (!disguiseChestEvent(event, DISGUISE_CHEST_OPEN_ID) || !hasOpenDisguiseChest(event.player)) return false;
    event.handled = true;
    clearPersonalObject(event.player, DISGUISE_CHEST_TILE);
    return true;
  }

  function handleObjectInteraction(event) {
    const { player, objectId } = event;
    if (!player || event.handled) return;
    if (trek.handleObject(event)) {
      event.handled = true;
      return;
    }
    if (objectId === BARREL_OBJECT_ID) {
      slepe.handleBarrel(event);
      return;
    }
    if (blisterwood.searchCrate(event)) return;
    if (objectId === LAB_ESCAPE_GATE_ID) {
      if (quest.getStage(player) < STAGE.KROY_DEAD) return;
      event.handled = true;
      teleport(player, { x: 3726, y: 3356, z: 0 });
      return;
    }
  }

  /** The Arboretum door: Desmodus stops the player until he is satisfied; going through is 104. */
  function handleDoorToggle(request) {
    if (request.handled || !request.player) return;
    if (!ARBORETUM_DOOR_IDS.has(request.objectId)) return;
    const { player } = request;
    const stage = quest.getStage(player);
    if (stage < STAGE.DARKMEYER) return;
    if (stage >= STAGE.ARBORETUM) {
      if (stage < STAGE.ARBORETUM_ENTERED) advance(player, STAGE.ARBORETUM_ENTERED);
      return;
    }
    request.handled = true;
    play(player, NpcIdentifiers.DESMODUS_LASIURUS, stage < STAGE.DESMODUS_TASK
      ? "the-branches-of-darkmeyer-infiltrating-darkmeyer-attempting-to-enter-the-arboretum"
      : desmodusChoice(player));
  }

  function unlockMausoleum(event) {
    const { player } = event;
    if (!near(player, MAUSOLEUM_DOOR_TILE, 6)) return false;
    const stage = quest.getStage(player);
    if (stage < STAGE.MEETING_OVER || stage >= STAGE.PUZZLE_DONE) return false;
    event.handled = true;
    // The lock opens once "I bet I can get it open." has been said.
    if (stage < STAGE.PUZZLE_READY) {
      play(player, VANESCULA_ID, MAUSOLEUM_TALK);
      return true;
    }
    openTombPuzzle(player);
    return true;
  }

  function tombPuzzleFor(player) {
    let puzzle = tombPuzzleByPlayer.get(player);
    if (puzzle) return puzzle;
    let cells;
    do {
      cells = 0;
      for (let index = 0; index < TOMB_PUZZLE_SIZE * TOMB_PUZZLE_SIZE; index++) {
        if (Math.random() < 0.45) cells |= 1 << index;
      }
    } while (!cells);
    const rowSums = [], colSums = [];
    for (let row = 0; row < TOMB_PUZZLE_SIZE; row++) {
      let sum = 0;
      for (let col = 0; col < TOMB_PUZZLE_SIZE; col++) {
        if (cells & (1 << (row * TOMB_PUZZLE_SIZE + col))) sum += col + 1;
      }
      rowSums.push(sum);
    }
    for (let col = 0; col < TOMB_PUZZLE_SIZE; col++) {
      let sum = 0;
      for (let row = 0; row < TOMB_PUZZLE_SIZE; row++) {
        if (cells & (1 << (row * TOMB_PUZZLE_SIZE + col))) sum += row + 1;
      }
      colSums.push(sum);
    }
    puzzle = { marked: 0, flagged: 0, rowSums, colSums };
    tombPuzzleByPlayer.set(player, puzzle);
    return puzzle;
  }

  function openTombPuzzle(player) {
    const puzzle = tombPuzzleFor(player);
    const sender = player.getPacketSender();
    sender.sendInterfaceScript(SCRIPT_MAINMODAL_OPEN, [-1, -1]);
    sender.sendSubInterface(TOMB_PUZZLE_OVERLAY, TOMB_PUZZLE_GROUP, 0);
    // Capture 1637: if_setevents 665:32 slots 0-24 OP1. Without it the real
    // client (RuneLite) toggles tiles locally but never sends the clicks.
    sender.sendInterfaceFlagsRange(TOMB_PUZZLE_BUTTONS, 0, TOMB_PUZZLE_SIZE * TOMB_PUZZLE_SIZE - 1, 1 << 1);
    TOMB_PUZZLE_COLUMNS.forEach((component, index) =>
      sender.sendString(String(puzzle.colSums[index]), (TOMB_PUZZLE_GROUP << 16) | component));
    TOMB_PUZZLE_ROWS.forEach((component, index) =>
      sender.sendString(String(puzzle.rowSums[index]), (TOMB_PUZZLE_GROUP << 16) | component));
    sendTombPuzzleTiles(player, puzzle);
  }

  function sendTombPuzzleTiles(player, puzzle) {
    const sender = player.getPacketSender();
    sender.sendConfig(VARP_TOMB_PUZZLE_MARKED, puzzle.marked);
    sender.sendConfig(VARP_TOMB_PUZZLE_FLAGGED, puzzle.flagged);
  }

  /** Clientscript 3437: blank -> marked -> flagged -> blank. */
  function cycleTombPuzzleTile(puzzle, slot) {
    const bit = 1 << slot;
    if (puzzle.marked & bit) {
      puzzle.marked &= ~bit;
      puzzle.flagged |= bit;
    } else if (puzzle.flagged & bit) {
      puzzle.flagged &= ~bit;
    } else {
      puzzle.marked |= bit;
    }
  }

  function tombPuzzleSolved(puzzle) {
    for (let row = 0; row < TOMB_PUZZLE_SIZE; row++) {
      let sum = 0;
      for (let col = 0; col < TOMB_PUZZLE_SIZE; col++) {
        if (puzzle.marked & (1 << (row * TOMB_PUZZLE_SIZE + col))) sum += col + 1;
      }
      if (sum !== puzzle.rowSums[row]) return false;
    }
    for (let col = 0; col < TOMB_PUZZLE_SIZE; col++) {
      let sum = 0;
      for (let row = 0; row < TOMB_PUZZLE_SIZE; row++) {
        if (puzzle.marked & (1 << (row * TOMB_PUZZLE_SIZE + col))) sum += row + 1;
      }
      if (sum !== puzzle.colSums[col]) return false;
    }
    return true;
  }

  function handleTombPuzzleButton(event) {
    const { player } = event;
    const puzzle = tombPuzzleByPlayer.get(player);
    if (!puzzle) return;
    const slot = Number.isInteger(event.slot) ? event.slot : event.childId;
    if (!Number.isInteger(slot) || slot < 0 || slot >= TOMB_PUZZLE_SIZE * TOMB_PUZZLE_SIZE) return;
    event.handled = true;
    cycleTombPuzzleTile(puzzle, slot);
    sendTombPuzzleTiles(player, puzzle);
    if (!tombPuzzleSolved(puzzle)) return;
    tombPuzzleByPlayer.delete(player);
    player.getPacketSender().sendVarbit(VARBIT_PUZZLE_COMPLETED, 1);
    player.getPacketSender().closeSubInterface(TOMB_PUZZLE_OVERLAY);
    advance(player, STAGE.PUZZLE_DONE);
    syncQuestObjects(player);
    playMausoleumScene(player);
  }

  function playMausoleumScene(player) {
    const S = MAUSOLEUM_SCENE;
    player.getPacketSender().sendSound(S.sound, 255, 0);
    const cut = cutscenes.start(player, { name: S.name, exit: S.exit,
      speakers: { "Safalaan Hallow": S.safalaan.id, "Vanescula Drakan": S.vanescula.id } });
    cut.blackout({ box: false });
    cut.hold();
    player.getMovementQueue().reset().setBlockMovement(true);
    cut.later(S.ticks.cutscene, () => cut.state(true, { song: S.song }));
    cut.later(S.ticks.copy, () => {
      const scene = cut.open({ instance: S.instance, bounds: S.bounds, at: S.at });
      cut.face(player, S.faceNorth);
      // The copy's closed door (39519) blocks the way in; live swaps it for the open one (loc_add_change).
      const closed = scene.area?.getTemplateObject?.(cut.tile([S.door.x, S.door.y, 0]), S.door.type);
      if (closed) ObjectManager.deregister(closed, true);
      cut.loc(S.door);
      cut.later(S.ticks.actors - S.ticks.copy, () => {
        const safalaan = cut.actor(S.safalaan.id, S.safalaan.at, S.actorsFace);
        const vanescula = cut.actor(S.vanescula.id, S.vanescula.at, S.actorsFace);
        cut.camera(...S.camera);
        // A walk, not a run, whatever the player's toggle (one tile a tick in the capture).
        cut.walkPlayer([S.playerTo[0], S.playerTo[1], 0], S.ticks.walkSteps);
        cut.later(S.ticks.fadeIn - S.ticks.actors, () => cut.fadeIn());
        for (const [npc, spec, at] of [[safalaan, S.safalaan, S.ticks.safalaanWalk], [vanescula, S.vanescula, S.ticks.vanesculaWalk]]) {
          if (!npc) continue;
          cut.later(at - S.ticks.actors, () => cut.walk(npc, S.doorway, S.inside, spec.to));
        }
      });
      cut.later(S.ticks.talk - S.ticks.copy, () => {
        play(player, SAFALAAN_ID, "a-nice-and-simple-plan-the-secret-of-safalaan-hallow-part-2");
        // A talk shut early ends the scene as its last line would; stage 52 stays and the door plays it again.
        cut.watch(() => finishMausoleumScene(player));
      });
    });
  }

  /** After the last line: fade out, back on the real map two ticks later, fade in three after that (capture 1637). */
  function finishMausoleumScene(player) {
    const { exit, faceNorth, ticks } = MAUSOLEUM_SCENE;
    cutscenes.get(player, MAUSOLEUM_SCENE.name)?.leave({
      to: exit, face: faceNorth, backAt: ticks.exit, fadeInAfter: ticks.returnFadeIn,
    });
  }

  function mausoleumSceneLine(event) {
    const { player } = event;
    if (!player || !cutscenes.get(player, MAUSOLEUM_SCENE.name)) return;
    if (!/both of you leave/i.test(String(event.text ?? ""))) return;
    event.after = () => finishMausoleumScene(player);
  }

  function openMausoleum(event) {
    const { player } = event;
    if (!near(player, MAUSOLEUM_DOOR_TILE, 6)) return false;
    const stage = quest.getStage(player);
    if (stage < STAGE.PUZZLE_DONE) return false;
    event.handled = true;
    // Ours: a cutscene cut short (a logout) is played again from the open door; no capture shows it.
    if (stage === STAGE.PUZZLE_DONE) playMausoleumScene(player);
    else if (player.getLocation().getY() >= MAUSOLEUM_DOOR_TILE.y) teleport(player, MAUSOLEUM_OUTSIDE);
    else teleport(player, MAUSOLEUM_INSIDE);
    return true;
  }

  // ---------------------------------------------------------------------------
  // Item handlers
  // ---------------------------------------------------------------------------

  function handleItemOnObject(event) {
    const { player } = event;
    if (!player) return;
    if (trek.handleItemOnObject(event)) event.handled = true;
  }

  /** The ruby on a silver sickle (b) (Crafting's gem sickles) is made between Vertida's logs and the flail. */
  function allowRubySickle(request) {
    if (request.product !== RUBY_SICKLE_ITEM_ID) return;
    const stage = quest.getStage(request.player);
    if (stage >= STAGE.LOGS_GIVEN && stage < STAGE.FLAIL) request.allowed = true;
  }

  function handleItemOnItem(event) {
    if (event.player && trek.handleItemOnItem(event)) event.handled = true;
  }

  function readTome(event) {
    const { player, itemId, item, slot } = event;
    if (itemId !== TOME_ITEM_ID) return false;
    if (!quest.isComplete(player)) return false;
    if (player.getInventory().get(slot) !== item) return false;
    const chapters = Number(player.getAttribute(TOME_USES_ATTRIBUTE)) || 0;
    if (chapters >= TOME_MAX_CHAPTERS) return true;
    api.emitCustomEvent("xpreward:open", {
      player,
      minLevel: 60,
      title: "Choose the stat you wish to be advanced!",
      onConfirm: (skill, name) => {
        const now = rewardSlot(player, item, TOME_ITEM_ID);
        if (now < 0) return null;
        // A chapter is only spent when its XP lands (an XP lock or an area's gate keeps the tome as it was).
        const skills = player.getSkillManager();
        const before = skills.getExperience(skill);
        skills.addExperience(skill, 15000, true);
        if (skills.getExperience(skill) === before) return null;
        const used = (Number(player.getAttribute(TOME_USES_ATTRIBUTE)) || 0) + 1;
        player.setAttribute(TOME_USES_ATTRIBUTE, used);
        if (used >= TOME_MAX_CHAPTERS) player.getInventory().deleteAtSlot(now, 1);
        sendTomeVarbits(player);
        // rsprox 226/01637.txt:137520-137521 and 138011-138012 (ticks 7398, 7424): the award line in chat,
        // the box's mesbox line (its <br> a space, sent by the xpreward plugin), then the box; the last
        // chapter adds the crumble to all three.
        const award = `You have been awarded 15,000 ${name} experience!`;
        const crumbles = used >= TOME_MAX_CHAPTERS ? "<br>The book crumbles into a dust cloud of knowledge." : "";
        const box = `You read a fascinating chapter and earn some experience!<br>${award}${crumbles}`;
        player.sendMessage(award + crumbles);
        return box;
      },
    });
    return true;
  }

  /** Darkmeyer joins the medallion's destinations once the quest is done (Wiki: Drakan's medallion). */
  // A separate read-only catalogue includes the canonical landing without quest/player checks.
  function describeDarkmeyerMedallionDestination({ destinations }) {
    destinations.push({ label: "Darkmeyer", tile: { ...DARKMEYER_MEDALLION_TILE } });
  }

  function addDarkmeyerMedallionDestination(event) {
    if (!event?.player || !Array.isArray(event.destinations) || !quest.isComplete(event.player)) return;
    event.destinations.push({ label: "Darkmeyer", tile: DARKMEYER_MEDALLION_TILE });
  }

  // ---------------------------------------------------------------------------
  // Login / relog
  // ---------------------------------------------------------------------------

  // The pre-change ladder (10..300). Its values overlap the native ones, so a
  // save is only interpreted through this map once, before the schema marker is
  // written. Every native transition writes the marker (handleStageChanged).
  const LEGACY_STAGE_MAP = {
    10: 2, 20: 6, 30: 12, 40: 16, 50: 18, 60: 20, 70: 22, 80: 24, 90: 34,
    100: 36, 110: 38, 115: 40, 120: 44, 125: 48, 127: 52, 130: 54, 140: 56,
    145: 58, 150: 62, 152: 64, 155: 66, 160: 68, 165: 72, 170: 80, 180: 86,
    185: 88, 190: 90, 195: 92, 200: 94, 205: 98, 210: 100, 220: 112, 230: 114,
    240: 116, 245: 118, 250: 120, 260: 122, 265: 126, 270: 130, 280: 132, 300: 138,
  };

  // Schema 2 used these values for what live reaches one or more writes later.
  const SCHEMA_2_STAGE_MAP = { 40: 42, 64: 66, 66: 68, 68: 70, 92: 94, 94: 96, 98: 100, 100: 102 };

  function markSchema(player) {
    if (Number(player.getAttribute(SCHEMA_ATTRIBUTE)) === SCHEMA_VERSION) return;
    player.setAttribute(SCHEMA_ATTRIBUTE, SCHEMA_VERSION);
  }

  function migrateLegacyStage(player) {
    const schema = Number(player.getAttribute(SCHEMA_ATTRIBUTE)) || 0;
    if (schema === SCHEMA_VERSION) return;
    const saved = quest.getStage(player);
    const native = schema < 2 ? LEGACY_STAGE_MAP[saved] ?? saved : saved;
    const stage = SCHEMA_2_STAGE_MAP[native] ?? native;
    markSchema(player); // first: the stage change below must not be read as an old save again
    if (stage !== saved) quest.setStage(player, stage);
  }

  /** Re-sync personal anchors after a real map load (login may precede it). */
  function handleRegionLoaded() {
    for (const player of api.core.World?.getPlayers?.() ?? []) {
      if (!player) continue;
      if (quest.getStage(player) > STAGE.UNSTARTED || personalObjects.has(player)) {
        syncQuestObjects(player);
      }
    }
  }

  function handleLogin({ player }) {
    migrateLegacyStage(player);
    sweepStaleOwnedNpcs(player);
    applyStageSpawns(player);
    syncVisuals(player);
    syncQuestObjects(player);
    refreshQuestList(player);
  }

  /** A logout ends a cutscene, its copy saved at the exit. */
  function handleSceneLogout({ player }) {
    cutscenes?.end(player, true);
  }

  function handleLogout({ player }) {
    damienFires.stop(player);
    clearPersonalObjects(player);
    despawnAll(player);
  }

  /** The sub-varbits live sets on a dialogue line (StageLines.SinsOfTheFather.js). */
  const STAGE_FLAGS = {
    vertidaConvinced: (player) => setConvinced(player, BIT_VERTIDA),
    kaelConvinced: (player) => setConvinced(player, BIT_KAEL),
    radigadConvinced: (player) => setConvinced(player, BIT_RADIGAD),
    ivanConvinced: (player) => setConvinced(player, BIT_IVAN),
    polmafiAsked: (player) => setFlag(player, FLAG_POLMAFI_ASKED),
    polmafiConvinced: (player) => setConvinced(player, BIT_POLMAFI),
    veliafAsked: (player) => setConvinced(player, BIT_VELIAF_ASKED),
  };

  // ---------------------------------------------------------------------------
  // Registration
  // ---------------------------------------------------------------------------

  api.persistAttribute(BITS_ATTRIBUTE);
  api.persistAttribute(TOME_USES_ATTRIBUTE);
  api.persistAttribute(VAMPYRE_NAME_ATTRIBUTE);
  api.persistAttribute(SCHEMA_ATTRIBUTE, 0);
  api.persistAttribute(FLAGS_ATTRIBUTE, 0);

  quest = registerQuest(api, {
    combatNpcIds: () => [KROY_FIGHT_ID, DAMIEN_FIGHT_ID, VANSTROM_FIGHT_ID, VANSTROM_ENRAGE_ID, BLOODVELD_ID, ACIDIC_BLOODVELD_ID, ...(trek?.foeIds ?? [])],
    key: "sins_of_the_father",
    name: "Sins of the Father",
    varpId: 2712, // myq5
    varbitId: 7255, // myq5 (bits 0-8)
    startedValue: STAGE.STARTED,
    completionValue: STAGE.COMPLETE,
    questPoints: 2,
    rewardItemId: TOME_ITEM_ID,
    rewardItemLabel: "Tome of Experience",
    // All five captures: the sickle's model at 78,128, these lines and jingle 278.
    scrollItemId: BLISTERWOOD_SICKLE_ITEM_ID,
    scrollItemPosition: [78, 128],
    completionJingleId: 278,
    rewardText: [
      "2 Quest Points",
      "Access to Darkmeyer",
      "A Tome of Experience",
      "Access to Blisterwood",
      "Equipment",
      "Drakan's Medallion Darkmeyer",
      "Teleport",
    ],
    buildJournal,
    onReward: grantReward,
  });

  api.onCustomEvent("npc:added", holdCastWhenSpokenTo);
  api.onCustomEvent("npc-dialogue:hook", handleStartHook);
  api.onCustomEvent("npc-dialogue:action", handleDialogueAction);
  api.onCustomEvent("npc-dialogue:choice", handleDialogueChoice);
  api.onCustomEvent("npc-dialogue:line", fillTranscriptText);
  api.onCustomEvent("npc-dialogue:line", mausoleumSceneLine);
  api.onCustomEvent("npc-dialogue:line", ivanFollowerLine);
  api.onCustomEvent("quest:stage-changed", handleStageChanged);
  api.onCustomEvent("door:toggle", handleDoorToggle);
  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onNpcInteraction("Veliaf Hurtz", { "Talk-to": talkVeliaf, Collect: collectFromVeliaf });
  api.onNpcInteraction("Safalaan Hallow", { "Talk-to": talkSafalaan });
  api.onNpcInteraction("Vanescula Drakan", { "Talk-to": talkVanescula });
  api.onNpcInteraction("Vertida Sefalatis", { "Talk-to": talkVertida });
  api.onNpcInteraction("Kael Forshaw", { "Talk-to": talkKael });
  api.onNpcInteraction("Radigad Ponfit", { "Talk-to": talkRadigad });
  api.onNpcInteraction("Polmafi Ferdygris", { "Talk-to": talkPolmafi });
  api.onNpcInteraction("Ivan Strom", { "Talk-to": talkIvan });
  api.onNpcInteraction("Drezel", { "Talk-to": talkDrezel });
  api.onNpcInteraction("Hameln the Jester", { "Talk-to": talkHameln });
  api.onNpcInteraction("Carl", { "Talk-to": talkCarl });
  api.onNpcInteraction("Maria Gadderanks", { "Talk-to": talkMaria });
  api.onNpcInteraction("Mordan Nikazsi", { "Talk-to": talkMordan });
  api.onNpcInteraction("Desmodus Lasiurus", { "Talk-to": talkDesmodus });
  api.onNpcInteraction("Vyrewatch", { "Talk-to": talkGuard });
  api.onNpcInteraction("Ron Gadderanks", { "Talk-to": talkRon });
  api.onObjectInteraction("Closed Chest", { Open: openDisguiseChest });
  api.onObjectInteraction("Open Chest", { Search: searchDisguiseChest, Shut: shutDisguiseChest });
  api.onObjectInteraction("Magical Fire", { "Stamp-out": damienFires.stampOut });
  api.onCombatHitDamage(damienFires.reduceDamage);
  api.onObjectInteraction("Mausoleum door", { Unlock: unlockMausoleum, Open: openMausoleum });
  api.onObjectInteraction([MAUSOLEUM_DOOR_BASE_OBJECT_ID, MAUSOLEUM_DOOR_UNLOCK_OBJECT_ID,
    MAUSOLEUM_DOOR_OPEN_OBJECT_ID, MAUSOLEUM_DOOR_UNLOCKED_OBJECT_ID],
  { Unlock: unlockMausoleum, Open: openMausoleum });
  api.onInterfaceActionButton(TOMB_PUZZLE_BUTTONS, handleTombPuzzleButton);
  api.onObjectInteraction(handleObjectInteraction);
  api.onItemOnObject(handleItemOnObject, { noted: false });
  api.onItemOnItem(handleItemOnItem);
  api.onCustomEvent("crafting:gem-sickle-allowed", allowRubySickle);
  api.onItemAction("Tome of Experience", { Read: readTome });
  api.onItemAction("Vyre noble top (unscented)", { Inspect: inspectDisguise });
  api.onItemAction("Vyre noble legs (unscented)", { Inspect: inspectDisguise });
  api.onItemAction("Vyre noble shoes (unscented)", { Inspect: inspectDisguise });
  api.onCustomEvent("drakan-medallion:destinations", addDarkmeyerMedallionDestination);
  api.onCustomEvent("drakan-medallion:catalogue", describeDarkmeyerMedallionDestination);
  api.onNpcDeath(handleNpcDeath);
  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(handleLogout);
  cutscenes = require("./Scene.SinsOfTheFather")(api);
  api.onPlayerLogout(handleSceneLogout);
  api.onCustomEvent("npc-dialogue:line", cutscenes.handleLine);
  const stageOf = (player) => quest.getStage(player);
  blisterwood = require("./Blisterwood.SinsOfTheFather")(api, { stageOf, advance, held, give, field, setField });
  vanstrom = require("./Vanstrom.SinsOfTheFather")(api, { cutscenes, stageOf, advance, STAGE });
  retrieval = require("./Retrieval.SinsOfTheFather")(api, {
    inCastle: (player) => castle.inCastle(player), play, veliafIds: VELIAF_IDS,
  });
  hideout = require("./Hideout.SinsOfTheFather")(api, {
    cutscenes, play, complete: (player) => { if (!quest.isComplete(player)) quest.complete(player); },
  });
  castle = require("./Castle.SinsOfTheFather")(api, {
    cutscenes, stageOf, advance, play, vanstrom, hideout, flailMissing, hasFlail: hasBlisterwoodFlail,
  });
  slepe = require("./Slepe.SinsOfTheFather")(api, {
    cutscenes, stageOf: (player) => quest.getStage(player), advance, play, hasBit, setBit, syncVisuals,
    trailBit: BIT_TRAIL, tableBits: [BIT_TABLE_1, BIT_TABLE_2],
  });
  api.onObjectInteraction("Barrel", { Inspect: slepe.handleBarrel });
  api.onObjectInteraction("Lab table", { Destroy: slepe.destroyLabTable });
  require("./Woods.SinsOfTheFather")(api, { cutscenes, stageOf: (player) => quest.getStage(player), advance });
  require("./Graveyard.SinsOfTheFather")(api, { cutscenes, stageOf: (player) => quest.getStage(player), advance, play });
  lab = require("./Lab.SinsOfTheFather")(api, {
    cutscenes, stageOf: (player) => quest.getStage(player), advance, play, held, give, spawnKey, despawnKey,
  });
  api.onObjectInteraction("Bookshelf", { Search: lab.searchBookshelf });
  require("./Manor.SinsOfTheFather")(api, {
    cutscenes, stageOf: (player) => quest.getStage(player), advance, play, fires: damienFires, scent: scentDisguise,
  });
  const darkmeyer = require("./Darkmeyer.SinsOfTheFather")(api, {
    cutscenes, stageOf: (player) => quest.getStage(player), advance, wearsDisguise: wearsScented,
  });
  api.onObjectInteraction("Cracked wall", { Enter: darkmeyer.enterCrack });
  api.onCustomEvent("door:toggle", darkmeyer.talkThroughDoor);
  require("./Access.SinsOfTheFather")(api, {
    stageOf: (player) => quest.getStage(player), play,
  });
  // After every other line handler, so its writes follow theirs on the same line.
  const stageLines = createStageLines({ stageOf: (player) => quest.getStage(player), advance, flags: STAGE_FLAGS });
  api.onCustomEvent("npc-dialogue:line", stageLines.handleLine);
  api.onCustomEvent("npc-dialogue:action", stageLines.handleMessage);
  trek = require("./Trek.SinsOfTheFather")(api, {
    stageIs: (player) => quest.getStage(player),
    advance, play, give, held, hasKnife, STAGE_ESCORT: STAGE.ESCORT, STAGE_ESCORT_DONE: STAGE.ESCORT_DONE,
  });
  api.onCustomEvent("combat:damage-apply", trek.handleDamage);
  api.onNpcBeforeDeath(trek.handleBeforeDeath);
  api.onCustomEvent("vampyres:guthix-balance", trek.handleGuthixBalance);
  api.onPlayerDisconnect(handleLogout);
  api.onRegionLoaded(handleRegionLoaded);
};
