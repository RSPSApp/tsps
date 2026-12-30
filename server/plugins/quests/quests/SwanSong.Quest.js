/**
 * Swan Song (members).
 *
 * The words come from the "Swan Song" transcript page (OSRS Wiki); this plugin
 * supplies the per-stage variant selector for Herman, the Wise Old Man, Franklin,
 * Arnold, Wizard Frumscone, Malignius Mortifer and the master crafters, the prose
 * condition answers, the item hand-ins, the colony wall repair, the fresh-monkfish
 * fishing, the battle spawns and the completion reward.
 *
 * Stages, as saved. The client is sent live's own values for varbit 2098
 * ("swansong", varp 723 bits 0-8; scripts/lookup-gameval.ts), which nativeStage
 * and RECORDED_LINES have, and the cache transforms NPCs by those (2109 -> 2108 in
 * Draynor for 0-29 and 190+, 4300 -> Wise Old Man for 30/40/50/55, 3365 -> Wise
 * Old Man for 65-90, 110-150 and 180):
 *   0 not started; 5 Herman asked (fetch the Wise Old Man); 10 runes requested
 *   (5 blood, 10 lava, 10 mist); 30 back at the colony with the Wise Old Man
 *   waiting outside; 40 sea-troll battle; 55 entered the colony (find Herman);
 *   65 odd jobs (Franklin's walls / Arnold's monkfish); 80 both jobs done;
 *   90 army quest (Wizard Frumscone); 110 Malignius (7 bones / pot + lid);
 *   120 master crafter consulted; 130 bone seeds received (final battle);
 *   140 Sea Troll Queen; 150 queen dead; 190 complete.
 *
 * Source: OSRS Wiki "Swan Song", its quick guide and Transcript:Swan Song; ids
 * from scripts/lookup-gameval.ts, npc-dialogue-index.json and the cache
 * Npc/Item/Object identifier files.
 *
 * Gaps/approximations:
 * - The 100-QP requirement and the two quest prerequisites (One Small Favour,
 *   Garden of Tranquillity) are checked through the "does not meet the quest
 *   requirements" branch at Herman, and a 66-Magic boost is not required to
 *   start (the transcript gates nothing).
 * - Herman's tales of the Wise Old Man and the final battle play as recorded
 *   (Scenes.SwanSong.js). The emote stage directions (Yawn, Wave, Cry,
 *   Headbang) are performed, and the Wise Old Man's teleport stage directions
 *   set the stage varbit to the values live sends (60 as the colony is entered,
 *   65 as he arrives in Herman's office, 190 after his farewell).
 * - The colony map has no metal press (13592-13596) or broken wall (13583-13585)
 *   placements - OSRS instances that area - so they are registered at runtime on
 *   free tiles near the small furnace (press 2334,3674; firebox 2335,3674) and the
 *   west wall (x 2312-2314, y 3665-3673). The Colony gate (12723/12725) is not in
 *   the shared door plugin, so the quest opens it by stepping the player across
 *   it (the tunnel hole next to it is the shared Agility shortcut).
 * - The seven sea trolls outside the gate rise from the sea in turn, as recorded (Trolls.SwanSong.js). The Wise Old Man
 *   fights beside the player as an owner-only actor (swan_wom_ambush 4306, on the battle side of the fence, the shared
 *   multinpc 4300 by the tunnel hidden from that player while it is there). As recorded (RSProx 20261226T164607-dc3eca5
 *   and 976020, see the constants): Saradomin Strike every 5 ticks, splashes that cost no cast, the "has run out of
 *   runes!" message, stones thrown with human_throw, hitsplats 16/12, and that he stays until the player goes in. Wiki:
 *   ten casts (14 landed in our recording), stones hit at most 2, and he takes one blood, air or fire rune each time one
 *   is used on him while trolls remain. Ours: that each rune buys one more cast, the strike's 1-45 roll and splash
 *   chance, his reach, and the battle box he fights in. Trolls he kills count toward the seven.
 * - The Wise Old Man spawns are static, so his teleports are the varbit
 *   values above rather than moves: he is out of Draynor once the runes are
 *   handed over, out of the colony while the queen is fought, and back in
 *   Draynor once the quest is done, as the cache transforms have it.
 * - Fishing the quest spot takes level 62 Fishing, boosted levels counting, and pays 1 Fishing XP a fish (Wiki); the
 *   casts and the trolls they bring are as recorded (Netting.SwanSong.js). Ours: a troll due from a catch that was not
 *   beaten, after a logout, comes again before the next fish, and nothing bites while one is alive.
 *   Cooking the fish is the shared Cooking skill's (level 62, 10 XP, its burn
 *   roll), gated on this quest being under way.
 * - The nested "no hammer" jumps in Franklin's repair dialogue lost their target in
 *   the dump, so Franklin lends the hammer as soon as the sheets branch is chosen;
 *   Malignius takes every bone the player is carrying in one hand-in.
 * - The Sea Troll Queen is fought in the final cutscene's copy of the colony, as recorded (Scenes.SwanSong.js,
 *   Combat.SwanSong.js). Ours: leaving it, by the gate, a teleport, a logout or a death, ends the fight, and Herman's
 *   replay/teleport-to-her choice (Wiki) starts it again with her at full health.
 * - Arnold's bank, trade and collect options and the colony poll booth and
 *   deposit box refuse in character while the quest runs (the transcript's
 *   variants); Malignius has no post-seed variant in the dump, so the standard
 *   page plays once the seeds are handed over.
 * - Placeholder amounts ([amount], [Amount], the Franklin wall/sheet alternatives)
 *   are filled from live counts.
 */
module.exports = function registerSwanSongQuest(api) {
  const createScenes = require("./Scenes.SwanSong");
  const registerQueenCombat = require("./Combat.SwanSong");
  const createTrolls = require("./Trolls.SwanSong");
  const createNetting = require("./Netting.SwanSong");
  const { hammerIds, holdsHammer } = require("../../items/Hammers");
  const { giveReward, questNamed } = require("../QuestRuntime");
  const { maySetOff, talkMaySetOff, tileOf } = require("../../world/LastClick");
  const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");
  const { hole } = require("../../skills/agility/shortcuts/Builders.Agility");
  const {
    Animation,
    CacheDefinitions,
    CountdownTask,
    DialogueChainBuilder,
    Graphic,
    ItemDefinition,
    ItemIdentifiers,
    Location,
    NpcCombatSounds,
    NpcDialogue,
    NpcIdentifiers,
    ObjectIdentifiers,
    PathFinder,
    Skill,
    Task,
    TaskManager,
  } = api.core;
  const {
    registerQuest,
    refreshQuestList,
    loadTranscripts,
    startTranscript,
    QUEST_POINTS_ATTRIBUTE,
  } = require("../QuestRuntime");

  const PAGE = "Swan Song";

  const VARP_SWAN_SONG = 723; // "swansong"
  const VARBIT_SWAN_SONG = 2098; // "swansong", varp 723 bits 0-8
  // Making Friends with My Arm's stages: he is in the coffin, and the wedding talk in Weiss that holds his goodbye.
  const MY_ARM_COFFIN = 135;
  const MY_ARM_WISE_OLD_MAN_LEFT = 185;
  const REQUIRED_QUEST_POINTS = 100;

  const STAGE_STARTED = 5;
  const STAGE_RUNES_WANTED = 10;
  const STAGE_COLONY = 30;
  const STAGE_BATTLE = 40;
  const STAGE_INSIDE = 55;
  const STAGE_JOBS = 65;
  const STAGE_JOBS_DONE = 80;
  const STAGE_ARMY = 90;
  const STAGE_MALIGNIUS = 110;
  const STAGE_CRAFTER = 120;
  const STAGE_SEEDS = 130;
  const STAGE_QUEEN = 140;
  const STAGE_QUEEN_DEAD = 150;
  const STAGE_COMPLETE = 190;

  const HERMAN_NPC_ID = NpcIdentifiers.HERMAN_CARANOS; // 4291
  /** The floor of Herman's house on the near side of his desk. The map blocks every tile round him, so nobody can stand next to him. */
  const HERMANS_ROOM = { minX: 2352, maxX: 2355, minY: 3678, maxY: 3682 };
  const FRANKLIN_NPC_ID = NpcIdentifiers.FRANKLIN_CARANOS; // 4292
  const PAGE_OF_FRANKLIN = "Franklin Caranos";
  const ARNOLD_NPC_ID = NpcIdentifiers.ARNOLD_LYDSPOR; // 4293
  const RAMARA_NPC_ID = NpcIdentifiers.RAMARA_DU_CROISSANT; // 4296
  const MALIGNIUS_NPC_ID = NpcIdentifiers.MALIGNIUS_MORTIFER; // 1783
  const FRUMSCONE_NPC_ID = NpcIdentifiers.WIZARD_FRUMSCONE; // 3246
  const HELPFUL_MASTER_CRAFTER_ID = NpcIdentifiers.MASTER_CRAFTER_3; // 5812, the one with dreadlocks nearest the door (Wiki quick guide)
  const MASTER_CRAFTER_IDS = new Set([
    NpcIdentifiers.MASTER_CRAFTER, // 5810
    NpcIdentifiers.MASTER_CRAFTER_2, // 5811
    NpcIdentifiers.MASTER_CRAFTER_3, // 5812
  ]);
  const WISE_OLD_MAN_CHATHEAD = NpcIdentifiers.WISE_OLD_MAN_4; // 2112, the colony transform
  const WISE_AMBUSH_NPC_ID = NpcIdentifiers.WISE_OLD_MAN_7; // 4306, swan_wom_ambush: the actor that fights the trolls
  const TUNNEL_WISE_OLD_MAN_NPC_ID = 4300; // swan_multioutside, the static spawn by the tunnel hole (no identifier constant)
  const WISE_OLD_MAN_IDS = new Set([
    NpcIdentifiers.WISE_OLD_MAN, // 2108
    NpcIdentifiers.WISE_OLD_MAN_2, // 2110
    NpcIdentifiers.WISE_OLD_MAN_3, // 2111
    NpcIdentifiers.WISE_OLD_MAN_4, // 2112
    NpcIdentifiers.WISE_OLD_MAN_5, // 2113
    WISE_AMBUSH_NPC_ID, // talked to mid-battle
  ]);
  const FISHING_SPOT_NPC_ID = NpcIdentifiers.FISHING_SPOT_55; // 4316
  /** A troll comes on the first cast to bring something after this many fish (recorded). */
  const FISHING_TROLLS = [
    { after: 1, id: NpcIdentifiers.SEA_TROLL_2, message: "Your activity attracts a sea troll!" }, // 4309, level 65
    { after: 3, id: NpcIdentifiers.SEA_TROLL_3, message: "Your activity attracts a bigger sea troll!" }, // 4310, level 87
    { after: 4, id: NpcIdentifiers.SEA_TROLL_4, message: "Your activity attracts an even bigger sea troll!" }, // 4311, level 101
  ];

  const MIST_RUNE_ITEM_ID = ItemIdentifiers.MIST_RUNE; // 4695
  const LAVA_RUNE_ITEM_ID = ItemIdentifiers.LAVA_RUNE; // 4699
  const BLOOD_RUNE_ITEM_ID = ItemIdentifiers.BLOOD_RUNE; // 565
  const BONES_ITEM_ID = ItemIdentifiers.BONES; // 526
  const IRON_BAR_ITEM_ID = ItemIdentifiers.IRON_BAR; // 2351
  const IRON_SHEET_ITEM_ID = ItemIdentifiers.IRON_SHEET; // 7941
  const HAMMER_ITEM_ID = ItemIdentifiers.HAMMER; // 2347
  const LOGS_ITEM_ID = ItemIdentifiers.LOGS; // 1511
  const TINDERBOX_ITEM_ID = ItemIdentifiers.TINDERBOX; // 590
  const FRESH_MONKFISH_ITEM_ID = ItemIdentifiers.FRESH_MONKFISH; // 7942, raw
  const COOKED_MONKFISH_ITEM_ID = ItemIdentifiers.FRESH_MONKFISH_2; // 7943, cooked
  const RAW_MONKFISH_ITEM_ID = ItemIdentifiers.RAW_MONKFISH; // 7944, wrong fish
  const MONKFISH_ITEM_ID = ItemIdentifiers.MONKFISH; // 7946, wrong fish
  const SMALL_FISHING_NET_ITEM_ID = ItemIdentifiers.SMALL_FISHING_NET; // 303
  const BROWN_APRON_ITEM_ID = ItemIdentifiers.BROWN_APRON; // 1757
  const POT_ITEM_ID = ItemIdentifiers.POT; // 1931
  const POT_LID_ITEM_ID = ItemIdentifiers.POT_LID; // 4440
  const AIRTIGHT_POT_ITEM_ID = ItemIdentifiers.AIRTIGHT_POT; // 4436
  const BONE_SEEDS_ITEM_ID = ItemIdentifiers.BONE_SEEDS; // 7950
  const HERMANS_BOOK_ITEM_ID = ItemIdentifiers.HERMANS_BOOK; // 7951
  const COINS_ITEM_ID = ItemIdentifiers.COINS; // 995
  const AIR_RUNE_ITEM_ID = ItemIdentifiers.AIR_RUNE; // 556
  const FIRE_RUNE_ITEM_ID = ItemIdentifiers.FIRE_RUNE; // 554
  /** Runes the player can feed the Wise Old Man mid-battle, one cast each (Wiki). */
  const WOM_RUNE_ITEM_IDS = new Set([BLOOD_RUNE_ITEM_ID, AIR_RUNE_ITEM_ID, FIRE_RUNE_ITEM_ID]);

  const COLONY_GATE_IDS = new Set([
    ObjectIdentifiers.COLONY_GATE, // 12723
    ObjectIdentifiers.COLONY_GATE_2, // 12725
  ]);
  const HERMANS_DESK_OBJECT_ID = ObjectIdentifiers.HERMANS_DESK; // 13607
  // The map holds these as multilocs on the varbits below; a click names the multiloc.
  const METAL_PRESS_OBJECT_ID = 13701; // 2341,3675
  const FIREBOX_OBJECT_ID = 13702; // 2343,3675
  /** The five holes in the west wall (2311,3681-3685), in the order of their varbits. */
  const BROKEN_WALL_OBJECT_IDS = [13612, 13613, 13614, 13699, 13700];
  const FISHING_SPOT_OBJECT_ID = 13477; // 2311,3696: a spot in the water, gone once Arnold has his five fish (varbit 2105 at 6)
  const VARBIT_FRANKLIN = 2099; // swansong_franklin: 1 met, 2 logs in the firebox, 3 lit, 4 walls mended
  const VARBITS_WALLS = [2100, 2101, 2102, 2103, 2104]; // swansong_wall_1-5: 1 mended
  const VARBIT_ARNOLD = 2105; // swansong_arnold: 1 met, then one more for each fish handed in
  /** Recorded; nothing in the cache changes with these four. */
  const VARBIT_FISH = 2106; // swansong_fish: the first five fresh monkfish caught
  const MOST_FISH = 5; // rsprox 243/976020: not sent again for a sixth and seventh fish (ticks 3041 and 3181)
  const VARBIT_FISHING_TROLLS = 2107; // swansong_trolls: the trolls that came for them, beaten
  const VARBIT_BONES = 2108; // swansong_bones: those Malignius has
  const VARBIT_AMBUSH = 2111; // swansong_ambush: the trolls outside the gate, beaten
  const VARBIT_COLONY = 2112; // swansong_colony: 1 past the tunnel, 2 with the queen

  const ONE_SMALL_FAVOUR_KEY = "one_small_favour";
  const GARDEN_OF_TRANQUILLITY_KEY = "garden_of_tranquillity";
  const LEGENDS_QUEST_KEY = "legends_quest";

  const FRANKLIN_MET_ATTRIBUTE = "quest.swan_song.franklin-met";
  const FIREBOX_LOADED_ATTRIBUTE = "quest.swan_song.firebox-loaded";
  const FIREBOX_LIT_ATTRIBUTE = "quest.swan_song.firebox-lit";
  const SHEETS_MADE_ATTRIBUTE = "quest.swan_song.sheets-made";
  const WALL_BITS_ATTRIBUTE = "quest.swan_song.wall-bits";
  const ARNOLD_MET_ATTRIBUTE = "quest.swan_song.arnold-met";
  const MONKFISH_GIVEN_ATTRIBUTE = "quest.swan_song.monkfish-given";
  const CATCH_COUNT_ATTRIBUTE = "quest.swan_song.catch-count";
  /** How many of FISHING_TROLLS are beaten; a save from before it was kept has beaten every one that was due. */
  const FISHING_TROLLS_BEATEN_ATTRIBUTE = "quest.swan_song.fishing-trolls-beaten";
  const MALIGNIUS_MET_ATTRIBUTE = "quest.swan_song.malignius-met";
  const BONES_GIVEN_ATTRIBUTE = "quest.swan_song.bones-given";
  const CRAFTER_TOLD_ATTRIBUTE = "quest.swan_song.crafter-told";
  const FRUMSCONE_TOLD_ATTRIBUTE = "quest.swan_song.frumscone-declined"; // he has told of the necromancer, whatever the player says to it
  const TALES_OWED_ATTRIBUTE = "quest.swan_song.tales-owed"; // started, with Herman's tales still to be heard
  const JOB_ATTRIBUTES = new Set([FRANKLIN_MET_ATTRIBUTE, FIREBOX_LOADED_ATTRIBUTE, FIREBOX_LIT_ATTRIBUTE,
    WALL_BITS_ATTRIBUTE, ARNOLD_MET_ATTRIBUTE, MONKFISH_GIVEN_ATTRIBUTE]);
  const ENTERED_COLONY_ATTRIBUTE = "quest.swan_song.entered-colony";
  const TROLLS_LEFT_ATTRIBUTE = "quest.swan_song.trolls-left";
  const WOM_CASTS_LEFT_ATTRIBUTE = "quest.swan_song.wom-casts-left";

  /** The tunnel's near end, the far one, and where the player walks on to from there (recorded). */
  const TUNNEL = [[2344, 3650], [2344, 3655]];
  const PAST_TUNNEL = [[2344, 3656], [2344, 3657]];
  /** Between the tunnel and the gate, where the sea trolls come ashore. */
  const YARD = { minX: 2339, maxX: 2348, minY: 3655, maxY: 3662, levels: [0] };
  const QUEEN_SHORE_TILE = [2347, 3699, 0]; // Ours: where Herman's choice puts the player in front of her
  const COLONY_LANDING_TILE = { x: 2345, y: 3664, z: 0 };
  const GATE_TILE_SOUTH = { x: 2345, y: 3663, z: 0 }; // inside the colony
  const GATE_TILE_NORTH = { x: 2343, y: 3661, z: 0 }; // outside, by the tunnel hole
  /** The emote stage directions, by cache sequence (emote_wave, emote_yawn, emote_cry, emote_dance_headbang). */
  const EMOTE_ANIMATION_IDS = { wave: 863, yawn: 2111, cry: 860, headbang: 2108 };
  /**
   * The Wise Old Man's fight. Recorded: rsprox_transcripts/243/976020.txt (revision 243, members world 519; values as
   * quoted in the review of PR #10636, transcript not available to us). Wiki: ten casts, then stones hitting at most 2.
   */
  const WOM_TILE = { x: 2343, y: 3657, z: 0 }; // recorded: with the player on the battle side of the fence
  const WOM_WANDER_RADIUS = 5; // recorded: all over the yard
  const WOM_FIRST_CAST = 8; // recorded: ticks from his line
  const WOM_CASTS_AT_START = 10; // Wiki: after 10 casts he runs out of runes
  const WOM_STRIKE_MAX_HIT = 45; // Ours: recorded 37 (tick 1656), Wiki "sometimes over 40"
  const WOM_SPLASH_CHANCE = 3 / 13; // Ours: 3 splashes in the recording's 13 casts (ticks 1624, 1644, 1659)
  const WOM_STONE_MAX_HIT = 2; // Wiki: thrown stones hit at most 2
  const WOM_STRIKE_TICKS = 5; // recorded: casts at ticks 1609, 1614, 1619, ...
  const WOM_HIT_AFTER = 2; // recorded, casts and stones alike
  const WOM_STRIKE_RANGE = 10; // Ours
  /** Ours: outside the gate, on both sides of the tunnel; he fights only while his player stands in it. */
  const BATTLE_AREA = { minX: 2318, maxX: 2352, minY: 3643, maxY: 3662, z: 0 };
  const AMBUSH_VARIANT = "outside-the-colony-right-after-entering-the-tunnel";
  const TUNNEL_WALK_TICKS = 10; // Ours: more than the few steps to the hole take
  const TROLLS_BEATEN_VARIANT = "outside-the-colony-after-defeating-the-sea-trolls";
  const OUT_OF_RUNES_VARIANT = "outside-the-colony-when-the-wise-old-man-runs-out-of-runes";
  const OUT_OF_RUNES_MESSAGE = "The Wise Old Man has run out of runes!"; // recorded, tick 1669
  const WOM_CAST_ANIMATION_ID = 811; // HUMAN_CASTING, Saradomin Strike's cast animation
  const WOM_STRIKE = { gfx: 76, delay: 64, height: 128, sound: 1659 }; // saradomin_lightning, saradomin_strike
  const WOM_SPLASH = { gfx: 85, delay: 64, height: 124, sound: 1656 }; // failedspell_impact
  /** human_throw, swan_stone_throw_launch, dwarf_stone_throw_travel, arrowlaunch2; the heights are 163 and 146 in fours. */
  const WOM_STONE = {
    anim: 385, gfx: 663, delay: 14, sound: 2693,
    projectile: { id: 32, start: 31, endBase: 60, endPerTile: 1, angle: 5, progress: 11, startHeight: 40.75, endHeight: 36.5 },
  };
  const WOM_SOUND_RADIUS = 10;
  /** Recorded on the trolls: hitsplat 16 for his damage, 12 for a zero. */
  const DAMAGE_SPLAT = { mine: 16, others: 16 };
  const BLOCK_SPLAT = { mine: 12, others: 12 };
  const OVER_WATER = "movement:ignore-clipping";
  /** Fresh monkfish: level 62, boosted levels counting, 1 Fishing XP (Wiki). */
  const FRESH_MONKFISH_LEVEL = 62;
  const FRESH_MONKFISH_XP = 1;
  const POLL_BOOTH_OBJECT_ID = 26813; // pollbooth_brown at 2329,3693, by Arnold

  const COLONY_ZONE = { minX: 2311, maxX: 2360, minY: 3663, maxY: 3700, levels: [0] };

  /** Past the tunnel hole: the fenced ground outside the gate, and the colony, which its walls and the sea close. */
  const PAST_THE_TUNNEL = [[2339, 2348, 3654, 3662], [2304, 2360, 3663, 3710]];

  const MALIGNIUS_BONES_VARIANT = "talking-to-malignius-mortifer-giving-bones-to-malignius";
  const STARTING_OUT_VARIANT = "starting-out";
  const FINAL_CUTSCENE_VARIANT = "the-final-battle-final-battle-cutscene";
  /** "Cutscene begins". */
  const FINAL_CUTSCENE_STEP = "3yw1h6";
  /** Varbit 2098 while that cutscene plays; the queen's step follows it. */
  const NATIVE_FINAL_CUTSCENE = 160;

  /** The troll that came for each player's fish, and the Wise Old Man beside them in the battle; both go at logout. */
  const FISHING_TROLL = new Map();
  const BATTLE_WOM = new Map();
  /** Players in the yard whose battle is about to begin. */
  const AWAITED = new Set();

  registerQueenCombat(api);
  const Cinema = createScenes(api, {
    recoveryAttribute: "quest.swan_song.scene",
    queenDies: (player) => { if (quest.getStage(player) === STAGE_QUEEN) quest.setStage(player, STAGE_QUEEN_DEAD); },
    queenBeaten: (player) => play(player, WISE_OLD_MAN_CHATHEAD, "finishing-up-after-killing-the-sea-troll-queen"),
  });

  const Trolls = createTrolls(api);
  const Netting = createNetting(api, { mayNet, landed });

  let quest;

  // ==========================================================================
  // Small helpers
  // ==========================================================================

  const held = (player, itemId, amount = 1) => player.getInventory().getAmount(itemId) >= amount;

  function flag(player, attribute) {
    return Number(player.getAttribute(attribute)) || 0;
  }

  function setFlag(player, attribute, value = 1) {
    player.setAttribute(attribute, value);
    if (JOB_ATTRIBUTES.has(attribute)) sendJobs(player);
  }

  const fishingTrollsDue = (player) => FISHING_TROLLS.filter(({ after }) => flag(player, CATCH_COUNT_ATTRIBUTE) >= after).length;
  const fishingTrollsBeaten = (player) => Number(player.getAttribute(FISHING_TROLLS_BEATEN_ATTRIBUTE) ?? fishingTrollsDue(player));

  /** The fish, the bones and both lots of trolls, those that have changed. */
  function sendCounts(player) {
    const packets = player.getPacketSender(), stage = quest.getStage(player);
    const send = (varbit, value) => { if (packets.getVarbit(varbit) !== value) packets.sendVarbit(varbit, value); };
    send(VARBIT_FISH, Math.min(flag(player, CATCH_COUNT_ATTRIBUTE), MOST_FISH));
    send(VARBIT_FISHING_TROLLS, fishingTrollsBeaten(player));
    send(VARBIT_BONES, flag(player, BONES_GIVEN_ATTRIBUTE));
    const left = stage === STAGE_BATTLE ? Math.min(flag(player, TROLLS_LEFT_ATTRIBUTE), Trolls.TROLLS) : 0;
    send(VARBIT_AMBUSH, stage < STAGE_BATTLE ? 0 : Trolls.TROLLS - left);
  }

  /**
   * How far the two colony jobs are: the press, firebox, walls and fishing spot are drawn from these, and Quest Helper
   * reads its steps from them (SwanSong.java, FixWall.java, FishMonkfish.java). Recording 976020 (rev 243) plays the
   * quest but is not available to us, so the values in between are not checked against it.
   */
  function sendJobs(player) {
    const packets = player.getPacketSender();
    const walls = flag(player, WALL_BITS_ATTRIBUTE);
    let franklin = 0;
    if (franklinDone(player)) franklin = 4;
    else if (flag(player, FIREBOX_LIT_ATTRIBUTE)) franklin = 3;
    else if (flag(player, FIREBOX_LOADED_ATTRIBUTE)) franklin = 2;
    else if (flag(player, FRANKLIN_MET_ATTRIBUTE)) franklin = 1;
    packets.sendVarbit(VARBIT_FRANKLIN, franklin);
    VARBITS_WALLS.forEach((varbit, index) => packets.sendVarbit(varbit, (walls >> index) & 1));
    packets.sendVarbit(VARBIT_ARNOLD, flag(player, ARNOLD_MET_ATTRIBUTE) ? 1 + flag(player, MONKFISH_GIVEN_ATTRIBUTE) : 0);
  }

  function isQuestComplete(player, key) {
    const request = { player, key, complete: false };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  /** Wiki: 66 Magic, 62 Cooking, 62 Fishing, 45 Smithing, 42 Firemaking and 40 Crafting. */
  const REQUIRED_SKILLS = [
    { skill: Skill.MAGIC, level: 66, label: "Magic" },
    { skill: Skill.COOKING, level: 62, label: "Cooking" },
    { skill: Skill.FISHING, level: 62, label: "Fishing" },
    { skill: Skill.SMITHING, level: 45, label: "Smithing" },
    { skill: Skill.FIREMAKING, level: 42, label: "Firemaking" },
    { skill: Skill.CRAFTING, level: 40, label: "Crafting" },
  ];

  function missingSkillRequirements(player) {
    const skills = player.getSkillManager();
    return REQUIRED_SKILLS.filter((requirement) => skills.getMaxLevel(requirement.skill) < requirement.level);
  }

  function notifySkillRequirements(player) {
    for (const requirement of missingSkillRequirements(player)) {
      player.sendMessage(
        `You need a ${requirement.label} level of at least ${requirement.level} to start this quest.`
      );
    }
  }

  function meetsRequirements(player) {
    return (
      (Number(player.getAttribute(QUEST_POINTS_ATTRIBUTE)) || 0) >= REQUIRED_QUEST_POINTS &&
      isQuestComplete(player, ONE_SMALL_FAVOUR_KEY) &&
      isQuestComplete(player, GARDEN_OF_TRANQUILLITY_KEY) &&
      missingSkillRequirements(player).length === 0
    );
  }

  function hasRunes(player) {
    return (
      held(player, BLOOD_RUNE_ITEM_ID, 5) &&
      held(player, LAVA_RUNE_ITEM_ID, 10) &&
      held(player, MIST_RUNE_ITEM_ID, 10)
    );
  }

  function consumeRunes(player) {
    if (!hasRunes(player)) return false;
    const inventory = player.getInventory();
    inventory.deleteNumber(BLOOD_RUNE_ITEM_ID, 5);
    inventory.deleteNumber(LAVA_RUNE_ITEM_ID, 10);
    inventory.deleteNumber(MIST_RUNE_ITEM_ID, 10);
    return true;
  }

  function franklinDone(player) {
    return wallsRepaired(player) >= BROKEN_WALL_OBJECT_IDS.length;
  }

  function arnoldDone(player) {
    return flag(player, MONKFISH_GIVEN_ATTRIBUTE) >= 5;
  }

  function wallsRepaired(player) {
    let bits = flag(player, WALL_BITS_ATTRIBUTE);
    let count = 0;
    while (bits) {
      count += bits & 1;
      bits >>= 1;
    }
    return count;
  }

  function sheetCount(player) {
    return player.getInventory().getAmount(IRON_SHEET_ITEM_ID);
  }

  function freshMonkfishCount(player) {
    return player.getInventory().getAmount(FRESH_MONKFISH_ITEM_ID);
  }

  function cookedMonkfishCount(player) {
    return player.getInventory().getAmount(COOKED_MONKFISH_ITEM_ID);
  }

  function hasWrongFish(player) {
    return held(player, RAW_MONKFISH_ITEM_ID) || held(player, MONKFISH_ITEM_ID);
  }

  /**
   * Bones the "giving-bones" dialogue's action (MpGLgS) will take. The wiki
   * conditions are pre-resolved when the transcript is flattened, before the
   * action runs, so they must count the hand-in to pick the right branch.
   */
  function pendingBoneHandIn(player) {
    return Math.min(
      player.getInventory().getAmount(BONES_ITEM_ID),
      Math.max(0, 7 - flag(player, BONES_GIVEN_ATTRIBUTE))
    );
  }

  function hasPotAndLid(player) {
    return (
      held(player, AIRTIGHT_POT_ITEM_ID) ||
      (held(player, POT_ITEM_ID) && held(player, POT_LID_ITEM_ID))
    );
  }

  function wearingSaradomin(player) {
    const equipment = player.getEquipment();
    for (let slot = 0; slot <= 13; slot++) {
      const item = equipment.get(slot);
      const itemId = item?.getId?.();
      if (!itemId) continue;
      const name = String(ItemDefinition.forId(itemId)?.getName?.() ?? "").toLowerCase();
      if (name.includes("saradomin") && !name.includes("cape")) return true;
    }
    return false;
  }

  function variantSteps(variant) {
    const record = loadTranscripts(api)?.[PAGE];
    const steps = record?.variants?.[variant];
    return Array.isArray(steps) ? steps : [];
  }

  function play(player, npcId, variant) {
    return startTranscript(api, player, npcId, PAGE, variant);
  }

  function bothJobsDone(player) {
    if (quest.getStage(player) !== STAGE_JOBS) return;
    if (franklinDone(player) && arnoldDone(player)) quest.setStage(player, STAGE_JOBS_DONE);
  }

  // ==========================================================================
  // Variant selection
  // ==========================================================================

  function selectVariant({ npcId, player }) {
    const stage = quest.getStage(player);

    if (npcId === HERMAN_NPC_ID) {
      switch (stage) {
        case 0:
          return STARTING_OUT_VARIANT;
        case STAGE_STARTED:
          // Ours: whoever left before his tales were over hears him out from the start.
          return flag(player, TALES_OWED_ATTRIBUTE) ? STARTING_OUT_VARIANT : "starting-out-talking-to-herman-again";
        case STAGE_RUNES_WANTED:
        case STAGE_COLONY:
        case STAGE_BATTLE:
          return "starting-out-talking-to-herman-again";
        case STAGE_INSIDE:
          return "inside-the-colony-talking-to-herman";
        case STAGE_JOBS:
          return "inside-the-colony-talking-to-herman-again";
        case STAGE_JOBS_DONE:
          return "back-to-herman-talking-to-the-herman";
        case STAGE_ARMY:
          return "back-to-herman-talking-to-the-herman-again";
        case STAGE_MALIGNIUS:
        case STAGE_CRAFTER:
          return "talking-to-wizard-frumscone-talking-to-herman-again-before-talking-to-malignius";
        case STAGE_SEEDS:
          return "the-final-battle";
        case STAGE_QUEEN:
          return "the-final-battle-entering-the-colony-without-defeating-the-queen";
        case STAGE_QUEEN_DEAD:
          return "finishing-up-talking-to-herman-one-last-time";
        default:
          return null;
      }
    }

    if (npcId === NpcIdentifiers.DEVIN_MENDELBERG && stage >= STAGE_COMPLETE) {
      return { page: "Devin Mendelberg", variant: "after-swan-song" };
    }

    if (WISE_OLD_MAN_IDS.has(npcId)) {
      if (stage === STAGE_STARTED) return { page: PAGE, variant: "talking-to-the-wise-old-man" };
      if (stage === STAGE_RUNES_WANTED) {
        return {
          page: PAGE,
          variant: "talking-to-the-wise-old-man-talking-to-the-wise-old-man-again-if-the-player-didn-t-bring-the-runes-before",
        };
      }
      if (stage === STAGE_COLONY) return { page: PAGE, variant: "returning-to-the-colony" };
      if (stage === STAGE_BATTLE) {
        return {
          page: PAGE,
          variant: flag(player, TROLLS_LEFT_ATTRIBUTE) > 0
            ? "outside-the-colony-attempting-to-talk-to-him-during-the-battle"
            : "outside-the-colony-speaking-to-the-wise-old-man-after-defeating-the-sea-trolls",
        };
      }
      if (stage === STAGE_INSIDE) {
        return { page: PAGE, variant: "returning-to-the-colony-talking-to-the-wise-old-man-again" };
      }
      if (stage >= STAGE_JOBS && stage < STAGE_COMPLETE) {
        return { page: PAGE, variant: "back-to-herman-talking-to-the-wise-old-man" };
      }
      return null;
    }

    if (npcId === FRANKLIN_NPC_ID) {
      // After the quest he buys iron sheets (Wiki); NpcErrands pays.
      if (stage >= STAGE_COMPLETE && sheetCount(player) > 0) return { page: PAGE_OF_FRANKLIN, variant: "with-one-or-more-iron-sheets-in-inventory" };
      if (stage >= STAGE_ARMY && stage < STAGE_COMPLETE) return "back-to-herman-talking-to-franklin-again";
      if (stage !== STAGE_JOBS && stage !== STAGE_JOBS_DONE) return null;
      if (!flag(player, FRANKLIN_MET_ATTRIBUTE)) return "helping-franklin";
      if (franklinDone(player)) {
        return "helping-franklin-talking-to-franklin-after-fixing-the-wall";
      }
      if (!flag(player, FIREBOX_LIT_ATTRIBUTE)) {
        return "helping-franklin-talking-to-franklin-before-lighting-the-firebox";
      }
      return "helping-franklin-talking-to-franklin-after-lighting-the-firebox-and-before-fixing-the-wall";
    }

    if (npcId === ARNOLD_NPC_ID) {
      if (stage >= STAGE_ARMY && stage < STAGE_COMPLETE) return "back-to-herman-talking-to-arnold-again";
      if (stage !== STAGE_JOBS && stage !== STAGE_JOBS_DONE) return null;
      if (!flag(player, ARNOLD_MET_ATTRIBUTE)) return "helping-arnold";
      if (arnoldDone(player)) {
        return franklinDone(player)
          ? "helping-arnold-talking-to-arnold-after-helping-franklin"
          : "helping-arnold-talking-to-arnold-before-helping-franklin";
      }
      if (freshMonkfishCount(player) > 0 || cookedMonkfishCount(player) > 0) {
        return "helping-arnold-talking-to-arnold-after-fishing";
      }
      return "helping-arnold-talking-to-arnold-again";
    }

    if (npcId === RAMARA_NPC_ID) {
      return stage >= STAGE_SEEDS && stage < STAGE_COMPLETE
        ? "finishing-up-talking-to-ramara-du-croissant"
        : null;
    }

    if (npcId === FRUMSCONE_NPC_ID) {
      if (stage === STAGE_ARMY) {
        return flag(player, FRUMSCONE_TOLD_ATTRIBUTE)
          ? "talking-to-wizard-frumscone-talking-to-frumscone-after-declining-originally"
          : "talking-to-wizard-frumscone";
      }
      if (stage === STAGE_MALIGNIUS && flag(player, BONES_GIVEN_ATTRIBUTE) < 7) {
        return "talking-to-wizard-frumscone-talking-to-frumscone-again";
      }
      return null;
    }

    if (npcId === MALIGNIUS_NPC_ID) {
      if (stage < STAGE_MALIGNIUS || stage >= STAGE_SEEDS) return null;
      if (flag(player, BONES_GIVEN_ATTRIBUTE) >= 7) {
        return {
          page: PAGE,
          variant: flag(player, CRAFTER_TOLD_ATTRIBUTE)
            ? "back-to-malignius-mortifer"
            : "talking-to-malignius-mortifer-talking-to-malignius-again-before-speaking-to-master-crafter",
        };
      }
      if (flag(player, MALIGNIUS_MET_ATTRIBUTE)) {
        return {
          page: PAGE,
          variant: held(player, BONES_ITEM_ID)
            ? "talking-to-malignius-mortifer-giving-bones-to-malignius"
            : "talking-to-malignius-mortifer-talking-to-malignius-again-if-bones-haven-t-been-given-yet",
        };
      }
      return { page: PAGE, variant: "talking-to-malignius-mortifer" };
    }

    if (MASTER_CRAFTER_IDS.has(npcId)) {
      if (stage === STAGE_CRAFTER && npcId === HELPFUL_MASTER_CRAFTER_ID) {
        return "talking-to-a-master-crafter-talking-to-the-master-crafter-near-the-door-again";
      }
      if (stage !== STAGE_MALIGNIUS || flag(player, BONES_GIVEN_ATTRIBUTE) < 7) return null;
      if (npcId !== HELPFUL_MASTER_CRAFTER_ID) {
        return "talking-to-a-master-crafter-talking-to-any-other-master-crafter-including-the-one-with-a-skillcape";
      }
      return "talking-to-a-master-crafter-talking-to-the-non-descript-master-crafter-closest-to-the-door";
    }

    return null;
  }

  // ==========================================================================
  // Prose conditions
  // ==========================================================================

  function answerCondition({ npcId, player, stepId }) {
    switch (stepId) {
      case "5oNrjZ": // If the player does not meet the quest requirements:
        return npcId === HERMAN_NPC_ID ? !meetsRequirements(player) : null;
      case "i58RVR": // If the player has not completed Legends' Quest:
        return npcId === HERMAN_NPC_ID ? !isQuestComplete(player, LEGENDS_QUEST_KEY) : null;
      case "Nh4IiY": // If the player has completed Legends' Quest:
        return npcId === HERMAN_NPC_ID ? isQuestComplete(player, LEGENDS_QUEST_KEY) : null;
      case "FVui5_": // Has spoken to the Wise Old Man before (Garden of Tranquillity is a prerequisite):
        return npcId === HERMAN_NPC_ID ? true : null;
      case "2UtCWp": // Does not know he robbed the bank:
        return npcId === HERMAN_NPC_ID ? false : null;
      case "qGO-sR": // Knows he robbed the bank:
        return npcId === HERMAN_NPC_ID ? true : null;
      case "t-IZuF": // Bypasses the spoken-to condition (impossible with the prerequisite):
        return npcId === HERMAN_NPC_ID ? false : null;
      case "X9X27D": // If player already has them with them:
      case "AfEkRD": // If the player is carrying all the runes:
        return hasRunes(player);
      case "HPERL1": // If the player does not have the required runes:
      case "dLGcYH": // If the player does not have all of the required runes:
        return !hasRunes(player);
      case "G5F32F": // If the player hasn't helped either of them:
        return !franklinDone(player) && !arnoldDone(player);
      case "5w0HRa": // If the player has started helping either of them:
        return franklinDone(player) || arnoldDone(player);
      case "9eQGwY": // If the player is not carrying a tinderbox:
        return !held(player, TINDERBOX_ITEM_ID);
      case "5C-ylb": // If the player has a tinderbox:
        return held(player, TINDERBOX_ITEM_ID);
      case "3mJNZe": // With no sheets in inventory and no repaired walls:
        return wallsRepaired(player) === 0 && sheetCount(player) === 0;
      case "On3BEQ": // If the player doesn't have a hammer:
        return !holdsHammer(api.core, player);
      case "3mtt9Q": // The nested "no hammer" jumps lost their target in the dump; skipped,
      case "xkBhJa": // the hammer is lent when the outer branch is chosen instead.
        return false;
      case "v4BY3N": // After making some sheets or repairing some walls:
        return (
          wallsRepaired(player) > 0 ||
          sheetCount(player) > 0 ||
          flag(player, SHEETS_MADE_ATTRIBUTE) > 0
        );
      case "9KFPTE": // With the correct amount of sheets:
        return wallsRepaired(player) < BROKEN_WALL_OBJECT_IDS.length && sheetCount(player) >= BROKEN_WALL_OBJECT_IDS.length - wallsRepaired(player);
      case "ZkXjEJ": // If the player does not have a net:
        return !held(player, SMALL_FISHING_NET_ITEM_ID);
      case "lQlQDc": // With no fish:
        return freshMonkfishCount(player) === 0 && cookedMonkfishCount(player) === 0;
      case "1ZCW1F": // With the wrong type of fish:
        return hasWrongFish(player);
      case "bahNbb": // Before cooking monkfish:
        return cookedMonkfishCount(player) === 0 && freshMonkfishCount(player) > 0;
      case "H3mchg": // With some cooked monkfish:
        return (
          cookedMonkfishCount(player) > 0 &&
          flag(player, MONKFISH_GIVEN_ATTRIBUTE) + cookedMonkfishCount(player) < 5
        );
      case "QvhCb6": // After giving Arnold all 5 cooked monkfish:
        return (
          flag(player, MONKFISH_GIVEN_ATTRIBUTE) >= 5 ||
          (cookedMonkfishCount(player) > 0 &&
            flag(player, MONKFISH_GIVEN_ATTRIBUTE) + cookedMonkfishCount(player) >= 5)
        );
      case "d9xaQv": // Before helping Franklin:
        return !franklinDone(player);
      case "Of3V37": // After helping Franklin:
        return franklinDone(player);
      case "zzi72z": // If the player is wearing equipment aligned with Saradomin:
      case "DATAJE":
        return npcId === MALIGNIUS_NPC_ID ? wearingSaradomin(player) : null;
      case "XaV7zM": // With no bones in inventory:
        return !held(player, BONES_ITEM_ID);
      case "S5TuMT": // If the player already has the bones:
        return held(player, BONES_ITEM_ID);
      case "g6IK0L": // If Malignius still needs bones:
        return flag(player, BONES_GIVEN_ATTRIBUTE) + pendingBoneHandIn(player) < 7;
      case "s6AEM7": // After giving all seven bones:
        return flag(player, BONES_GIVEN_ATTRIBUTE) + pendingBoneHandIn(player) >= 7;
      case "rk1uo7": // If the player has a brown apron:
        return held(player, BROWN_APRON_ITEM_ID);
      case "7M59Tm": // If the player does not have a brown apron:
        return !held(player, BROWN_APRON_ITEM_ID);
      case "fef4yN": // If the player doesn't have a pot and pot lid:
        return !hasPotAndLid(player);
      case "-ie56h": // If the player has a pot and pot lid:
        return hasPotAndLid(player);
      default:
        return null;
    }
  }

  // ==========================================================================
  // Dialogue events
  // ==========================================================================

  function handleChoice(event) {
    const { player, npcId, option } = event;
    if (npcId === HERMAN_NPC_ID && option === "Yes, I missed it. Show me the battle again.") {
      event.steps = [{ type: "action", id: FINAL_CUTSCENE_STEP }]; // the Wiki's "same as above" has no steps of its own
    }
  }

  /** Fills the wiki's "[amount]" style blanks from live counts. */
  function fillPlaceholders(event, player, npcId) {
    let text = event.text;
    if (typeof text !== "string") return;
    if (npcId === FRANKLIN_NPC_ID) {
      if (text.includes("give you [amount] gp")) text = text.replace("[amount]", String(sheetCount(player) * 20));
      if (text.includes("[the broken sections/")) {
        const remaining = BROKEN_WALL_OBJECT_IDS.length - wallsRepaired(player);
        const label =
          remaining >= BROKEN_WALL_OBJECT_IDS.length
            ? "the broken sections"
            : remaining === 1
              ? "the last piece of wall"
              : `${remaining} more bits of wall`;
        text = text.replace(
          "[the broken sections/[Amount] more bits of wall/the last piece of wall]",
          label
        );
      }
      if (text.includes("[[Amount] more/another]")) {
        const missing = Math.max(1, BROKEN_WALL_OBJECT_IDS.length - wallsRepaired(player) - sheetCount(player));
        const label = missing === 1 ? "another iron sheet" : `${missing} more iron sheets`;
        text = text
          .replace("[[Amount] more/another] iron [sheets/sheet]", label)
          .replace("[[Amount] more/another]", missing === 1 ? "another" : `${missing} more`);
      }
    } else if (npcId === ARNOLD_NPC_ID && text.includes("[amount]")) {
      const remaining = Math.max(
        0,
        5 - flag(player, MONKFISH_GIVEN_ATTRIBUTE) - cookedMonkfishCount(player)
      );
      text = text.replace("[amount]", String(remaining));
    } else if (npcId === MALIGNIUS_NPC_ID && /\[Amount\]/i.test(text)) {
      text = text.replace(/\[Amount\]/i, String(Math.max(0, 7 - flag(player, BONES_GIVEN_ATTRIBUTE))));
    } else if (npcId === HERMAN_NPC_ID) {
      text = text.replace("[amount] Quest Points", `${Number(player.getAttribute(QUEST_POINTS_ATTRIBUTE)) || 0} Quest Points`);
    }
    event.text = text;
  }

  /**
   * The lines the quest moves on with, by who is talked to, as recorded (RSProx 20261226T164607-dc3eca5, by tick): `shown`
   * runs as the line opens and `read` as the player continues past it. A value sent without a stage of its own (15, 40 and
   * 150, and 65 and 190 in handleAction) is not kept, ours: that talk starts over after a login, at the value before it.
   */
  const RECORDED_LINES = [
    { // t2695: 5
      npc: HERMAN_NPC_ID, line: "Ok, the Piscatoris Fishing Colony gratefully accepts your offer of help.", at: 0,
      shown(player) {
        if (!meetsRequirements(player)) return notifySkillRequirements(player);
        setFlag(player, TALES_OWED_ATTRIBUTE);
        quest.setStage(player, STAGE_STARTED);
      },
    },
    { // t2828: 10
      npc: HERMAN_NPC_ID, line: "Right... so you want me to fetch this old man", at: STAGE_STARTED,
      shown(player) {
        setFlag(player, TALES_OWED_ATTRIBUTE, 0);
        sendStage(player);
      },
    },
    { npc: WISE_OLD_MAN_IDS, line: "Yes, I'll do it!", at: STAGE_STARTED, shown: (player) => sendStage(player, 15) }, // t2886
    { npc: WISE_OLD_MAN_IDS, line: "I'm rather short of runes.", at: STAGE_STARTED, shown: (player) => quest.setStage(player, STAGE_RUNES_WANTED) }, // t2894: 20
    { npc: WISE_OLD_MAN_IDS, line: "Are you sure you're ready?", at: STAGE_COLONY, read: (player) => sendStage(player, 40) }, // t2920
    { npc: WISE_OLD_MAN_IDS, line: "Excellent. I think this little tunnel will lead us there...", at: STAGE_COLONY, read: startColonyBattle }, // t2925
    { npc: HERMAN_NPC_ID, line: "Reward? Well...", at: STAGE_INSIDE, shown: (player) => quest.setStage(player, STAGE_JOBS) }, // t3297: 70
    { npc: HERMAN_NPC_ID, line: "In the Wizards' Guild in Yanille,", at: STAGE_JOBS_DONE, shown: (player) => quest.setStage(player, STAGE_ARMY) }, // t4149: 90
    { // t4315: 95
      npc: FRUMSCONE_NPC_ID, line: "Now, you mustn't breathe a word of this", at: STAGE_ARMY,
      shown(player) {
        setFlag(player, FRUMSCONE_TOLD_ATTRIBUTE);
        sendStage(player);
      },
    },
    { npc: FRUMSCONE_NPC_ID, line: "Excellent. His name's Malignius Mortifer.", at: STAGE_ARMY, shown: (player) => quest.setStage(player, STAGE_MALIGNIUS) }, // t4327: 100
    { // t4421: 110
      npc: MALIGNIUS_NPC_ID, line: "Firstly, I need 7 bones", at: STAGE_MALIGNIUS,
      shown(player) {
        setFlag(player, MALIGNIUS_MET_ATTRIBUTE);
        sendStage(player);
      },
    },
    { npc: MALIGNIUS_NPC_ID, line: "You must go to the Crafting Guild", at: STAGE_MALIGNIUS, shown: (player) => sendStage(player) }, // t4427: 120
    { // t4462: 130
      npc: HELPFUL_MASTER_CRAFTER_ID, line: "Yeah, you just need a pot with a lid.", at: STAGE_MALIGNIUS,
      shown(player) {
        setFlag(player, CRAFTER_TOLD_ATTRIBUTE);
        quest.setStage(player, STAGE_CRAFTER);
      },
    },
    { npc: HERMAN_NPC_ID, line: "You can talk about that later!", at: STAGE_SEEDS, shown: (player) => sendStage(player, 150) }, // t4595
  ];

  /** A line's event comes as the talk is built, often several lines ahead of the chatbox, so the step waits for the line. */
  function awaitRecordedLine(event) {
    const { player, npcId, text } = event;
    const step = RECORDED_LINES.find(({ npc, line }) => text.startsWith(line) && (npc === npcId || npc.has?.(npcId)));
    if (!step) return;
    const once = (run) => run && (() => { if (quest.getStage(player) === step.at) run(player); });
    event.before = once(step.shown);
    event.after = once(step.read);
  }

  function handleLine(event) {
    const { player, npcId, text } = event;
    if (typeof text !== "string") return;
    if (npcId === HERMAN_NPC_ID && event.playing?.variant === STARTING_OUT_VARIANT && event.step.presentation === "overhead") {
      event.skip = true; // said in his tales' cutscene
      return;
    }
    fillPlaceholders(event, player, npcId);
    awaitRecordedLine(event);

    if (npcId === FRANKLIN_NPC_ID) {
      // Without a tinderbox he is met as he gives one (0s9YAn), so a chat closed before that keeps the offer.
      if (text.startsWith("Anyway, off you go")) setFlag(player, FRANKLIN_MET_ATTRIBUTE);
      return;
    }

    if (npcId === ARNOLD_NPC_ID) {
      // Without a net he is met as he gives one (49LcQc), so a chat closed before that keeps the offer.
      if (text.includes("You go catch 5 fresh monkfish") && held(player, SMALL_FISHING_NET_ITEM_ID)) setFlag(player, ARNOLD_MET_ATTRIBUTE);
    }
  }

  function handleCondition(event) {
    const { player, stepId } = event;
    // The "no hammer" jumps nested under these branches lost their target in the
    // transcript dump, so Franklin lends his hammer as soon as the branch is taken.
    if ((stepId === "v4BY3N" || stepId === "9KFPTE") && !holdsHammer(api.core, player)) {
      player.getInventory().adds(HAMMER_ITEM_ID, 1);
    }
    if (stepId === "H3mchg" || stepId === "QvhCb6") {
      handInMonkfish(player);
    }
  }

  function handleAction(event) {
    const { player, npcId, stepId } = event;

    switch (stepId) {
      case "u5jAzl": // Herman's tales of the Wise Old Man, where the Wiki has a box missing.
        event.handled = true;
        event.wait = (resume) => Cinema.tales(player, resume);
        return;

      // Stage directions: the shots of Herman's tales, and transcript text only.
      case "hNciWY":
      case "L5g_xg":
      case "rXW_xf":
      case "HgNl4Z":
      case "W04stv":

      case "nhBFeR":
        event.handled = true;
        return;

      // The emote stage directions: the player performs the emote.
      case "SKN5gZ":
        event.handled = true;
        player.performAnimation(new Animation(EMOTE_ANIMATION_IDS.yawn));
        return;
      case "bFjvLe":
        event.handled = true;
        player.performAnimation(new Animation(EMOTE_ANIMATION_IDS.wave));
        return;
      case "7_fNz5":
        event.handled = true;
        player.performAnimation(new Animation(EMOTE_ANIMATION_IDS.cry));
        return;
      case "DtMdnH":
        event.handled = true;
        player.performAnimation(new Animation(EMOTE_ANIMATION_IDS.headbang));
        return;

      // The Wise Old Man's teleports, sent as the varbit values live sends
      // them (the cache hides him at 60 and 190, shows him at 65).
      case "NOSOn4": // He teleports in, in Herman's office (t3294).
        event.handled = true;
        sendStage(player, 65);
        return;
      case "U_qTlY": // He teleports away after the colony entry: gone since the entry's 60.
        event.handled = true;
        return;
      case "L-Xlyw": // He teleports away after his farewell (t4986).
        event.handled = true;
        sendStage(player, 190);
        return;

      case "wRvY4K": // The Wise Old Man teleports away (runes handed over, first meeting).
      case "jATJSI": // The Wise Old Man teleports away (runes handed over, repeat visit).
        if (!WISE_OLD_MAN_IDS.has(npcId)) return;
        event.handled = true;
        if (consumeRunes(player)) quest.setStage(player, STAGE_COLONY);
        return;

      case "Wa5fJu": // Receive Herman's book.
        event.handled = true;
        if (!held(player, HERMANS_BOOK_ITEM_ID)) {
          player.getInventory().adds(HERMANS_BOOK_ITEM_ID, 1);
        }
        return;

      case "0s9YAn": // Receive Tinderbox.
        if (npcId !== FRANKLIN_NPC_ID) return;
        event.handled = true;
        setFlag(player, FRANKLIN_MET_ATTRIBUTE);
        if (!held(player, TINDERBOX_ITEM_ID)) player.getInventory().forceAdd(player, new api.core.Item(TINDERBOX_ITEM_ID, 1));
        return;

      case "OH9j54": // Receive Hammer.
        if (npcId !== FRANKLIN_NPC_ID) return;
        event.handled = true;
        if (!holdsHammer(api.core, player)) player.getInventory().adds(HAMMER_ITEM_ID, 1);
        return;

      case "49LcQc": // Receive Small fishing net.
        if (npcId !== ARNOLD_NPC_ID) return;
        event.handled = true;
        setFlag(player, ARNOLD_MET_ATTRIBUTE);
        if (!held(player, SMALL_FISHING_NET_ITEM_ID)) {
          player.getInventory().forceAdd(player, new api.core.Item(SMALL_FISHING_NET_ITEM_ID, 1));
        }
        return;

      case "MpGLgS": // Give Bones: Malignius takes every bone the player is carrying.
        if (npcId !== MALIGNIUS_NPC_ID) return;
        event.handled = true;
        setFlag(player, MALIGNIUS_MET_ATTRIBUTE);
        {
          const carried = player.getInventory().getAmount(BONES_ITEM_ID);
          const wanted = Math.max(0, 7 - flag(player, BONES_GIVEN_ATTRIBUTE));
          const taken = Math.min(carried, wanted);
          if (taken > 0) {
            player.getInventory().deleteNumber(BONES_ITEM_ID, taken);
            setFlag(player, BONES_GIVEN_ATTRIBUTE, flag(player, BONES_GIVEN_ATTRIBUTE) + taken);
            sendCounts(player);
          }
        }
        return;

      case "KIxcN0": // Receive Brown apron.
        if (npcId !== MALIGNIUS_NPC_ID) return;
        event.handled = true;
        if (!held(player, BROWN_APRON_ITEM_ID)) player.getInventory().adds(BROWN_APRON_ITEM_ID, 1);
        return;

      case "v_BJCt": // Receive Bone seeds.
        if (npcId !== MALIGNIUS_NPC_ID) return;
        event.handled = true;
        giveBoneSeeds(player);
        return;

      case "wy4re3": // Teleported to the Fishing Colony.
        if (npcId !== MALIGNIUS_NPC_ID || !talkMaySetOff(event)) return;
        event.handled = true;
        player.moveTo(
          new Location(COLONY_LANDING_TILE.x, COLONY_LANDING_TILE.y, COLONY_LANDING_TILE.z)
        );
        return;

      case "WrdUdz": // Give Bone seeds.
        event.handled = true;
        if (held(player, BONE_SEEDS_ITEM_ID)) player.getInventory().deleteNumber(BONE_SEEDS_ITEM_ID, 1);
        return;

      case FINAL_CUTSCENE_STEP:
        if (npcId !== HERMAN_NPC_ID) return;
        event.handled = true;
        event.wait = (resume) => playFinalBattle(player, resume);
        return;

      case "JFCRQM": // The player is transported in front of the queen.
        if (npcId !== HERMAN_NPC_ID || !talkMaySetOff(event)) return;
        event.handled = true;
        event.end = true;
        Cinema.queen(player, QUEEN_SHORE_TILE);
        return;

      case "evQhgd": // 25000 Coins: the varbit, the quest points and the coins (t5001), the scroll two lines later (t5003).
        event.handled = true;
        if (npcId === HERMAN_NPC_ID) quest.complete(player, { scroll: false, announce: false });
        return;

      case "RV_XI6": // Congratulations! Quest complete!
        if (npcId !== HERMAN_NPC_ID) return;
        event.handled = true;
        event.end = true;
        quest.announceCompletion(player);
        return;

      case "u8lbvG": // "Continues below": the bone hand-in dialogue.
        event.handled = true;
        event.steps = variantSteps(MALIGNIUS_BONES_VARIANT);
        return;

      default:
        return;
    }
  }

  // ==========================================================================
  // Item hand-ins and colony jobs
  // ==========================================================================

  function handInMonkfish(player) {
    const inventory = player.getInventory();
    const given = flag(player, MONKFISH_GIVEN_ATTRIBUTE);
    const hand = Math.min(cookedMonkfishCount(player), Math.max(0, 5 - given));
    if (hand > 0) inventory.deleteNumber(COOKED_MONKFISH_ITEM_ID, hand);
    setFlag(player, MONKFISH_GIVEN_ATTRIBUTE, Math.min(5, given + hand));
    bothJobsDone(player);
  }

  function giveBoneSeeds(player) {
    const inventory = player.getInventory();
    if (held(player, AIRTIGHT_POT_ITEM_ID)) {
      inventory.deleteNumber(AIRTIGHT_POT_ITEM_ID, 1);
    } else if (hasPotAndLid(player)) {
      inventory.deleteNumber(POT_ITEM_ID, 1);
      inventory.deleteNumber(POT_LID_ITEM_ID, 1);
    } else {
      return;
    }
    inventory.adds(BONE_SEEDS_ITEM_ID, 1);
    if (quest.getStage(player) === STAGE_CRAFTER || quest.getStage(player) === STAGE_MALIGNIUS) {
      quest.setStage(player, STAGE_SEEDS);
    }
  }

  function handleItemOnNpc(event) {
    const { player, npcId, itemId } = event;
    if (npcId === FRANKLIN_NPC_ID && itemId === IRON_SHEET_ITEM_ID) {
      event.handled = true;
      play(player, FRANKLIN_NPC_ID, "helping-franklin-using-iron-sheet-on-franklin");
      return;
    }
    // He takes one blood, air or fire rune each time one is used on him while trolls remain (Wiki); ours: it is one more cast.
    if (quest.getStage(player) !== STAGE_BATTLE || flag(player, TROLLS_LEFT_ATTRIBUTE) <= 0 || !WOM_RUNE_ITEM_IDS.has(itemId)) return;
    if (!WISE_OLD_MAN_IDS.has(npcId) && npcId !== TUNNEL_WISE_OLD_MAN_NPC_ID) return;
    if (!held(player, itemId)) return;
    event.handled = true;
    player.getInventory().deleteNumber(itemId, 1);
    setFlag(player, WOM_CASTS_LEFT_ATTRIBUTE, flag(player, WOM_CASTS_LEFT_ATTRIBUTE) + 1);
  }

  /** Logs/tinderbox/iron bars on the press; iron sheets on the broken walls; cooking. */
  function handleItemOnObject(event) {
    const { player, itemId, objectId } = event;
    const stage = quest.getStage(player);

    if (objectId === FIREBOX_OBJECT_ID) {
      if (stage < STAGE_JOBS || stage >= STAGE_COMPLETE) return;
      event.handled = true;
      if (itemId === LOGS_ITEM_ID) {
        if (flag(player, FIREBOX_LOADED_ATTRIBUTE)) return;
        if (!held(player, LOGS_ITEM_ID)) return;
        player.getInventory().deleteNumber(LOGS_ITEM_ID, 1);
        setFlag(player, FIREBOX_LOADED_ATTRIBUTE);
        play(player, FRANKLIN_NPC_ID, "helping-franklin-using-the-logs-on-the-firebox");
        return;
      }
      if (itemId === TINDERBOX_ITEM_ID) {
        if (flag(player, FIREBOX_LIT_ATTRIBUTE)) {
          play(player, FRANKLIN_NPC_ID, "helping-franklin-using-the-tinderbox-on-the-firebox-again");
          return;
        }
        if (!flag(player, FIREBOX_LOADED_ATTRIBUTE)) {
          player.sendMessage("There is nothing in the firebox to light.");
          return;
        }
        setFlag(player, FIREBOX_LIT_ATTRIBUTE);
        play(player, FRANKLIN_NPC_ID, "helping-franklin-using-the-tinderbox-on-the-firebox");
        return;
      }
      if (itemId === IRON_BAR_ITEM_ID) {
        play(player, FRANKLIN_NPC_ID, "helping-franklin-using-the-iron-bars-on-the-firebox");
        return;
      }
      play(player, FRANKLIN_NPC_ID, "helping-franklin-using-any-other-item-on-the-metal-press-or-firebox");
      return;
    }

    if (objectId === METAL_PRESS_OBJECT_ID) {
      if (stage < STAGE_JOBS || stage >= STAGE_COMPLETE) return;
      event.handled = true;
      if (itemId === IRON_SHEET_ITEM_ID) {
        play(player, FRANKLIN_NPC_ID, "helping-franklin-using-an-iron-sheet-on-the-metal-press");
        return;
      }
      if (itemId === LOGS_ITEM_ID || itemId === TINDERBOX_ITEM_ID) {
        play(player, FRANKLIN_NPC_ID, "helping-franklin-using-the-tinderbox-or-logs-on-the-metal-press");
        return;
      }
      if (itemId === IRON_BAR_ITEM_ID) {
        if (!flag(player, FIREBOX_LIT_ATTRIBUTE)) {
          play(player, FRANKLIN_NPC_ID, "helping-franklin-attempting-to-flatten-iron-bars-before-lighting-the-firebox");
          return;
        }
        player.getInventory().deleteNumber(IRON_BAR_ITEM_ID, 1);
        player.getInventory().adds(IRON_SHEET_ITEM_ID, 1);
        setFlag(player, SHEETS_MADE_ATTRIBUTE, flag(player, SHEETS_MADE_ATTRIBUTE) + 1);
        play(player, FRANKLIN_NPC_ID, "helping-franklin-using-an-iron-bar-on-the-metal-press");
        return;
      }
      play(player, FRANKLIN_NPC_ID, "helping-franklin-using-any-other-item-on-the-metal-press-or-firebox");
      return;
    }

    const index = BROKEN_WALL_OBJECT_IDS.indexOf(objectId);
    if (index !== -1) {
      event.handled = true;
      const repaired = (flag(player, WALL_BITS_ATTRIBUTE) & (1 << index)) !== 0;
      if (itemId === IRON_SHEET_ITEM_ID) {
        if (repaired) {
          play(player, FRANKLIN_NPC_ID, "helping-franklin-using-iron-sheet-on-an-already-repaired-wall");
          return;
        }
        if (stage < STAGE_JOBS || stage >= STAGE_COMPLETE) return;
        if (!held(player, IRON_SHEET_ITEM_ID)) return;
        player.getInventory().deleteNumber(IRON_SHEET_ITEM_ID, 1);
        setFlag(player, WALL_BITS_ATTRIBUTE, flag(player, WALL_BITS_ATTRIBUTE) | (1 << index));
        play(player, FRANKLIN_NPC_ID, "helping-franklin-using-iron-sheet-on-the-broken-wall");
        bothJobsDone(player);
        return;
      }
      if (hammerIds(api.core).includes(itemId)) {
        play(
          player,
          FRANKLIN_NPC_ID,
          repaired
            ? "helping-franklin-using-hammer-on-an-already-repaired-wall"
            : "helping-franklin-using-hammer-on-the-broken-wall"
        );
        return;
      }
      play(player, FRANKLIN_NPC_ID, "helping-franklin-using-any-other-item-on-the-broken-wall");
      return;
    }
  }

  /** Net on the quest's fishing spot. */
  function handleFishingSpot(event) {
    const { npc, npcId, clickType, definition } = event;
    if (npcId !== FISHING_SPOT_NPC_ID) return false;
    if (definition?.getActions?.()[clickType - 1] !== "Net") return false;
    return netFreshMonkfish(event, npc.getLocation());
  }

  const catchingForArnold = (player) => quest.getStage(player) === STAGE_JOBS && flag(player, ARNOLD_MET_ATTRIBUTE) > 0;

  function netFreshMonkfish(event, spot) {
    const { player } = event;
    if (!catchingForArnold(player)) return false;
    event.handled = true;
    Netting.start(player, spot);
    return true;
  }

  /** Whether the player can cast out their net; they are told why not. */
  function mayNet(player) {
    if (!catchingForArnold(player)) return false;
    let refusal = null;
    if (!held(player, SMALL_FISHING_NET_ITEM_ID)) refusal = "You don't have the right tool to fish there.";
    // Wiki: level 62 Fishing to catch fresh monkfish, boosts counting.
    else if (player.getSkillManager().getCurrentLevel(Skill.FISHING) < FRESH_MONKFISH_LEVEL) {
      refusal = `You need a Fishing level of at least ${FRESH_MONKFISH_LEVEL} to do this.`;
    } else if (player.getInventory().getFreeSlots() === 0) refusal = "You don't have enough inventory space.";
    if (refusal) player.sendMessage(refusal);
    return !refusal;
  }

  /** What a cast brought up: the troll that is due, or a fish. */
  function landed(player, spot) {
    if (FISHING_TROLL.has(player)) return;
    const beaten = fishingTrollsBeaten(player);
    if (beaten < fishingTrollsDue(player)) {
      attractTroll(player, FISHING_TROLLS[beaten], spot);
      return;
    }
    player.getInventory().adds(FRESH_MONKFISH_ITEM_ID, 1);
    Netting.spam(player, "You catch a fresh monkfish.");
    player.getSkillManager().addExperiences(Skill.FISHING, FRESH_MONKFISH_XP);
    setFlag(player, FISHING_TROLLS_BEATEN_ATTRIBUTE, beaten); // before the count that makes the next one due
    setFlag(player, CATCH_COUNT_ATTRIBUTE, flag(player, CATCH_COUNT_ATTRIBUTE) + 1);
    sendCounts(player);
  }

  /** It comes up where the net went in, over water the map blocks, and is on the player a tick later. */
  function attractTroll(player, { id, message }, spot) {
    const npc = api.spawnNpc({ id, x: spot.getX(), y: spot.getY(), z: spot.getZ(), wanderRadius: 2, owner: player, ownerOnly: true });
    if (!npc) return;
    FISHING_TROLL.set(player, npc);
    player.sendMessage(message);
    Netting.knockBack(player, spot);
    npc.setFlag(OVER_WATER);
    npc.getCombat().attack(player);
    TaskManager.submit(new CountdownTask({}, 2, () => npc.removeFlag(OVER_WATER)));
  }

  // ==========================================================================
  // Objects, doors and the desk
  // ==========================================================================

  function handleObjectInteraction(event) {
    const { player, objectId, clickType, definition, location } = event;

    if (COLONY_GATE_IDS.has(objectId)) {
      if (definition?.getActions?.()[clickType - 1] !== "Open") return;
      event.handled = true;
      const fromInside = player.getLocation().getY() > location.y;
      const target = fromInside ? GATE_TILE_NORTH : GATE_TILE_SOUTH;
      player.moveTo(new Location(target.x, target.y, target.z));
      return;
    }

    if (objectId === FISHING_SPOT_OBJECT_ID) {
      if (clickType === 1) netFreshMonkfish(event, new Location(location.x, location.y, location.z));
      return;
    }

    if (objectId === HERMANS_DESK_OBJECT_ID) {
      if (definition?.getActions?.()[clickType - 1] !== "Search") return;
      event.handled = true;
      if (quest.getStage(player) < STAGE_INSIDE || quest.getStage(player) >= STAGE_COMPLETE) return;
      if (held(player, HERMANS_BOOK_ITEM_ID)) {
        player.sendMessage("There is nothing else of interest on the desk.");
        return;
      }
      play(player, WISE_OLD_MAN_CHATHEAD, "inside-the-colony-searching-herman-s-desk");
    }
  }

  // ==========================================================================
  // Arnold's bank, trade and collect, and the colony's booth and deposit box
  // ==========================================================================

  /** While the quest runs in the colony, before it is complete (Wiki). */
  function colonyQuestRunning(player) {
    const stage = quest.getStage(player);
    return stage >= STAGE_INSIDE && stage < STAGE_COMPLETE;
  }

  function handleArnoldServices(event) {
    const { player, npcId, clickType, definition } = event;
    if (npcId !== ARNOLD_NPC_ID || !colonyQuestRunning(player)) return;
    const variant = {
      Bank: "inside-the-colony-attempting-bank-with-arnold",
      Trade: "inside-the-colony-attempting-to-trade-with-arnold",
      Collect: "inside-the-colony-attempting-to-collect-from-arnold",
    }[definition?.getActions?.()[clickType - 1]];
    if (!variant) return;
    event.handled = true;
    play(player, ARNOLD_NPC_ID, variant);
  }

  function inColony(x, y) {
    return x >= COLONY_ZONE.minX && x <= COLONY_ZONE.maxX && y >= COLONY_ZONE.minY && y <= COLONY_ZONE.maxY;
  }

  function handleColonyServicesObject(event) {
    const { player, objectId, definition, location } = event;
    if (!colonyQuestRunning(player) || !location || !inColony(location.x, location.y)) return;
    // A real click's option comes from the packet in lower case ("deposit", "use"); the cache spells it "Deposit".
    const option = String(event.option ?? definition?.getActions?.()?.[event.clickType - 1] ?? "").toLowerCase();
    const name = definition?.getName?.();
    if (option === "deposit" && name === "Bank Deposit Box") {
      event.handled = true;
      play(player, ARNOLD_NPC_ID, "inside-the-colony-using-the-deposit-box");
      return;
    }
    if (option === "use" && (name === "Poll booth" || objectId === POLL_BOOTH_OBJECT_ID)) {
      event.handled = true;
      play(player, ARNOLD_NPC_ID, "inside-the-colony-using-the-poll-booth");
    }
  }

  /** "bank:booth-closed": an item used on Arnold while his bank is shut gets the same refusal as its Bank option. */
  function refuseArnoldItems(request) {
    const { player, npc, item } = request;
    if (!item || npc?.getId?.() !== ARNOLD_NPC_ID || !colonyQuestRunning(player)) return;
    request.closed = true;
    request.answered = true;
    play(player, ARNOLD_NPC_ID, "inside-the-colony-attempting-bank-with-arnold");
  }

  /** An item used on the colony's deposit box gets the same refusal as its Deposit option. */
  function handleDepositBoxItem(event) {
    const { player, definition, location } = event;
    if (!colonyQuestRunning(player) || !location || !inColony(location.x, location.y)) return;
    if (definition?.getName?.() !== "Bank Deposit Box") return;
    event.handled = true;
    play(player, ARNOLD_NPC_ID, "inside-the-colony-using-the-deposit-box");
  }

  // ==========================================================================
  // Battles
  // ==========================================================================

  /**
   * What the client is sent for a saved stage, also at login: every value as recorded (RSProx 20261226T164607-dc3eca5), with
   * those in between in RECORDED_LINES. The cache has the colony's Wise Old Man (3365) gone at 95 and 100, when Herman says
   * "He said he'd be back in a minute" (Wiki), and at 160-170, for the queen.
   */
  function nativeStage(stage, player) {
    if (stage >= STAGE_COMPLETE) return afterwards(player);
    switch (stage) {
      case STAGE_STARTED: return flag(player, TALES_OWED_ATTRIBUTE) ? 5 : 10; // the Wise Old Man once the tales are told
      case STAGE_RUNES_WANTED: return 20;
      case STAGE_BATTLE:
        if (flag(player, TROLLS_LEFT_ATTRIBUTE) <= 0) return 55; // in to Herman
        return Trolls.has(player) ? 50 : 40; // the trolls, once the Wise Old Man hears them
      case STAGE_INSIDE: return 60; // Herman, in his office
      case STAGE_JOBS: return 70; // Franklin's and Arnold's jobs
      case STAGE_ARMY: return flag(player, FRUMSCONE_TOLD_ATTRIBUTE) ? 95 : 90; // he has told of the necromancer
      case STAGE_MALIGNIUS:
        if (flag(player, BONES_GIVEN_ATTRIBUTE) >= 7) return 120; // the crafter once he has his bones
        return flag(player, MALIGNIUS_MET_ATTRIBUTE) ? 110 : 100;
      case STAGE_CRAFTER: return 130; // bring the airtight pot
      case STAGE_SEEDS: return 140; // back to Herman
      case STAGE_QUEEN: return 170; // kill the queen
      case STAGE_QUEEN_DEAD: return 180; // Herman, to finish
      default: return stage;
    }
  }

  /**
   * Making Friends with My Arm takes the finished quest's varbit on, as recorded (t15402, t18015): 205 from the Wise Old Man's
   * coffin, which hides him from his house in Draynor (2109), and 210 from his leaving Weiss, which has him home again.
   */
  function afterwards(player) {
    const stage = questNamed("Making Friends with My Arm")?.getStage(player) ?? 0;
    if (stage >= MY_ARM_WISE_OLD_MAN_LEFT) return 210;
    return stage >= MY_ARM_COFFIN ? 205 : 200;
  }

  function handleOtherQuest({ player, key }) {
    if (key === "making_friends_with_my_arm" && quest.isComplete(player)) sendStage(player);
  }

  function sendStage(player, value = nativeStage(quest.getStage(player), player)) {
    player.getPacketSender().sendVarbit(VARBIT_SWAN_SONG, value);
  }

  /**
   * swansong_colony, recorded (RSProx 20261226T164607-dc3eca5): 1 from the way in through the tunnel (t2928, t4562) to a
   * teleport out (t4179), 2 from the Wise Old Man's last line in the battle (t4789) until the player is back from the dead
   * queen (t4948), and 0 in the colony after that. On live 1 and 2 are its own copies of the colony; ours goes by the tile.
   * Ours, not recorded: 0 in the colony before the battle, and 1 for a login inside and for one who has left the queen alive.
   */
  function colonyValue(player) {
    const stage = quest.getStage(player);
    if (stage < STAGE_BATTLE || stage > STAGE_QUEEN_DEAD) return 0;
    if (Cinema.Scenes.get(player)) return player.getPacketSender().getVarbit(VARBIT_SWAN_SONG) === NATIVE_FINAL_CUTSCENE ? 1 : 2;
    if (stage === STAGE_QUEEN_DEAD) return 0;
    const at = player.getLocation(), x = at.getX(), y = at.getY();
    return PAST_THE_TUNNEL.some(([minX, maxX, minY, maxY]) => x >= minX && x <= maxX && y >= minY && y <= maxY) ? 1 : 0;
  }

  function sendColony({ player }) {
    const value = colonyValue(player), packets = player.getPacketSender();
    if (packets.getVarbit(VARBIT_COLONY) !== value) packets.sendVarbit(VARBIT_COLONY, value);
  }

  /** He leads the way: the talk over, the player crawls after him, and the trolls come when they are through. */
  function startColonyBattle(player) {
    setFlag(player, TROLLS_LEFT_ATTRIBUTE, Trolls.TROLLS); // the stage's varbit is read from it
    setFlag(player, WOM_CASTS_LEFT_ATTRIBUTE, WOM_CASTS_AT_START);
    quest.setStage(player, STAGE_BATTLE);
    const from = tileOf(player), [[x, y]] = TUNNEL;
    let walks = 0;
    TaskManager.submit(new (class extends Task {
      execute() {
        if (!player.isRegistered()) return void this.stop();
        if (walks === 0) {
          if (player.getDialogueManager().getCurrent()) return;
          // One who has gone elsewhere takes the tunnel in their own time.
          if (!maySetOff(player, { from })) return void this.stop();
          PathFinder.calculateWalkRoute(player, x, y);
        }
        const at = player.getLocation();
        if (at.getX() === x && at.getY() === y) {
          this.stop();
          if (!player.busy()) crawlThrough(player);
        } else if (++walks > TUNNEL_WALK_TICKS) this.stop();
      }
    })(1, player.getIndex()));
  }

  const crawlThrough = (player) => ObstacleRunner.run({ player }, [...hole(...TUNNEL), { walk: PAST_TUNNEL }], { busyVarbit: true, agility: true });

  /** The battle begins for a player in the yard who has trolls to beat, once they are on their feet there. */
  function awaitBattle(player) {
    if (!battleActive(player) || Trolls.has(player) || AWAITED.has(player)) return;
    AWAITED.add(player);
    TaskManager.submit(new (class extends Task {
      execute() {
        const waits = player.isRegistered() && battleActive(player) && !Trolls.has(player) && inYard(player);
        if (waits && (ObstacleRunner.isBusy(player) || player.busy())) return;
        this.stop();
        AWAITED.delete(player);
        if (waits) openBattle(player);
      }
    })(1, {}));
  }

  function openBattle(player) {
    // A save from when there were eight of them, and all at once.
    setFlag(player, TROLLS_LEFT_ATTRIBUTE, Math.min(flag(player, TROLLS_LEFT_ATTRIBUTE), Trolls.TROLLS));
    const man = ensureBattleWom(player);
    if (!man) return;
    Trolls.open(player, {
      count: flag(player, TROLLS_LEFT_ATTRIBUTE),
      warn: () => {
        const [{ text }] = variantSteps(AMBUSH_VARIANT);
        man.forceChat(text);
        player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new NpcDialogue(0, WISE_AMBUSH_NPC_ID, text)));
        sendStage(player); // t2948: 50
      },
      broken: () => removeBattle(player),
    });
  }

  function removeBattle(player) {
    Trolls.remove(player);
    removeBattleWom(player);
  }

  function inYard(player) {
    const at = player.getLocation();
    return at.getZ() === 0 && at.getX() >= YARD.minX && at.getX() <= YARD.maxX && at.getY() >= YARD.minY && at.getY() <= YARD.maxY;
  }

  /**
   * The Wise Old Man in the sea trolls' battle: he casts Saradomin Strike at the trolls (Wiki; recording 976020 ticks
   * 1609-1669, every 5 ticks), a splash (graphic 85) costs no cast, and once ten have landed he is out of runes and
   * throws stones (Wiki, max hit 2; recording from tick 1674). He is an owner-only actor (swan_wom_ambush) beside the
   * player on the battle side of the fence, as recorded, and the shared multinpc by the tunnel (4300, the Wise Old Man
   * at the battle's varbit) is hidden from his player while he fights, so the player sees one of him.
   */
  function hideSharedWomFrom(viewer) {
    return !BATTLE_WOM.get(viewer)?.isRegistered?.();
  }

  function configureTunnelWom({ npc }) {
    if (npc?.getId?.() !== TUNNEL_WISE_OLD_MAN_NPC_ID || npc.getOwner?.()) return;
    npc.setObserverFilter(hideSharedWomFrom);
  }

  function inBattleArea(player) {
    const at = player.getLocation();
    return at.getZ() === BATTLE_AREA.z && at.getX() >= BATTLE_AREA.minX && at.getX() <= BATTLE_AREA.maxX
      && at.getY() >= BATTLE_AREA.minY && at.getY() <= BATTLE_AREA.maxY;
  }

  function removeBattleWom(player) {
    const wom = BATTLE_WOM.get(player);
    if (!wom) return;
    BATTLE_WOM.delete(player);
    if (wom.isRegistered?.()) api.removeNpc(wom);
  }

  function ensureBattleWom(player) {
    if (BATTLE_WOM.has(player)) return BATTLE_WOM.get(player);
    // A save from before he fought has no count: he starts with his ten (Wiki).
    if (player.getAttribute(WOM_CASTS_LEFT_ATTRIBUTE) == null) setFlag(player, WOM_CASTS_LEFT_ATTRIBUTE, WOM_CASTS_AT_START);
    const npc = api.spawnNpc({
      id: WISE_AMBUSH_NPC_ID,
      x: WOM_TILE.x,
      y: WOM_TILE.y,
      z: WOM_TILE.z,
      wanderRadius: WOM_WANDER_RADIUS,
      owner: player,
      ownerOnly: true,
    });
    if (!npc) return null;
    npc.setPositionToFace(new Location(WOM_TILE.x + 1, WOM_TILE.y, WOM_TILE.z));
    BATTLE_WOM.set(player, npc);
    scheduleWomStrike(player, npc, Trolls.WARNS_AFTER + WOM_FIRST_CAST);
    return npc;
  }

  /** One chain per Wise Old Man: a chain whose man has gone (a relog spawns a new one) ends instead of doubling up. */
  function scheduleWomStrike(player, wom, ticks = WOM_STRIKE_TICKS) {
    TaskManager.submit(new CountdownTask(player, ticks, () => womStrike(player, wom)));
  }

  function battleActive(player) {
    return quest.getStage(player) === STAGE_BATTLE && flag(player, TROLLS_LEFT_ATTRIBUTE) > 0;
  }

  function womStrike(player, wom) {
    if (BATTLE_WOM.get(player) !== wom) return;
    if (!wom.isRegistered?.() || wom.getHitpoints() <= 0) return;
    if (!player.isRegistered?.() || !battleActive(player)) return;
    if (!inBattleArea(player)) {
      scheduleWomStrike(player, wom);
      return;
    }
    const at = wom.getLocation();
    let target = null;
    let nearest = Infinity;
    for (const troll of Trolls.of(player)) {
      if (!troll.isRegistered?.() || troll.getHitpoints() <= 0) continue;
      const tile = troll.getLocation();
      const distance = Math.max(Math.abs(tile.getX() - at.getX()), Math.abs(tile.getY() - at.getY()));
      if (distance <= WOM_STRIKE_RANGE && distance < nearest) {
        nearest = distance;
        target = troll;
      }
    }
    if (target) womAttack(player, wom, target);
    scheduleWomStrike(player, wom);
  }

  function womAttack(player, wom, target) {
    const sender = player.getPacketSender(), at = wom.getLocation(), casts = flag(player, WOM_CASTS_LEFT_ATTRIBUTE);
    const sound = (id) => sender.sendAreaSound(id, at.getX(), at.getY(), at.getZ(), 1, 0, WOM_SOUND_RADIUS);
    wom.setPositionToFace(target.getLocation());
    if (casts <= 0) {
      const { anim, gfx, delay, projectile: flight } = WOM_STONE;
      wom.performAnimation(new Animation(anim, delay));
      wom.performGraphic(Graphic.delayed(gfx, delay));
      const to = target.getLocation(), ends = flight.endBase + flight.endPerTile * at.getDistance(to);
      target.performAnimation(new Animation(target.getBlockAnim(), ends));
      sender.sendProjectile(at, to, 0, ends, flight.id, flight.startHeight, flight.endHeight, target, flight.start, flight.angle, flight.progress, null);
      sound(WOM_STONE.sound);
      strikeTroll(player, target, Math.floor(Math.random() * (WOM_STONE_MAX_HIT + 1)));
      return;
    }
    const splashes = Math.random() < WOM_SPLASH_CHANCE, { gfx, delay, height, sound: heard } = splashes ? WOM_SPLASH : WOM_STRIKE;
    wom.performAnimation(new Animation(WOM_CAST_ANIMATION_ID));
    target.performGraphic(Graphic.delayed(gfx, delay, height));
    sound(heard);
    if (splashes) return;
    strikeTroll(player, target, 1 + Math.floor(Math.random() * WOM_STRIKE_MAX_HIT));
    setFlag(player, WOM_CASTS_LEFT_ATTRIBUTE, casts - 1);
    if (casts > 1) return;
    wom.forceChat(variantSteps(OUT_OF_RUNES_VARIANT)[0].text);
    player.sendMessage(OUT_OF_RUNES_MESSAGE);
  }

  /** The player hears the troll take it, as when they strike it themselves (recorded). */
  function strikeTroll(player, troll, amount) {
    TaskManager.submit(new CountdownTask({}, WOM_HIT_AFTER, () => {
      if (!troll.isRegistered() || troll.getHitpoints() <= 0) return;
      const hitpoints = Math.max(0, troll.getHitpoints() - amount);
      troll.showHitsplat(amount, amount > 0 ? DAMAGE_SPLAT : BLOCK_SPLAT, { current: hitpoints, max: troll.getMaxHitpoints() });
      NpcCombatSounds.hit(troll, player);
      troll.setHitpoints(hitpoints);
    }));
  }

  /** The death of one of a player's trolls, whoever killed it (the Wise Old Man's kills have no player killer). */
  function handleTrollDeath({ npc }) {
    const player = npc?.getOwner?.();
    if (!player) return;
    if (FISHING_TROLL.get(player) === npc) {
      FISHING_TROLL.delete(player);
      setFlag(player, FISHING_TROLLS_BEATEN_ATTRIBUTE, fishingTrollsBeaten(player) + 1);
      sendCounts(player);
      return;
    }
    if (!Trolls.fell(player, npc) || !battleActive(player)) return;
    const left = flag(player, TROLLS_LEFT_ATTRIBUTE) - 1;
    setFlag(player, TROLLS_LEFT_ATTRIBUTE, left);
    sendCounts(player);
    if (left > 0) {
      Trolls.next(player, left);
      return;
    }
    sendStage(player);
    player.forceChat(variantSteps(TROLLS_BEATEN_VARIANT)[0].player);
  }

  /** The final battle's cutscene. The queen is next from its start, so one who leaves it early finds her step at Herman's. */
  function playFinalBattle(player, resume) {
    quest.setStage(player, STAGE_QUEEN);
    const showStage = () => player.getPacketSender().sendVarbit(VARBIT_SWAN_SONG, nativeStage(quest.getStage(player), player));
    player.getPacketSender().sendVarbit(VARBIT_SWAN_SONG, NATIVE_FINAL_CUTSCENE);
    Cinema.battle(player, {
      line: variantSteps(FINAL_CUTSCENE_VARIANT).at(-1).text.replace("[player name]", player.getUsername()),
      lastLine: showStage,
      over: (_, logout) => { if (!logout) showStage(); },
      resume,
    });
  }

  // ==========================================================================
  // Zones, login and logout
  // ==========================================================================

  function handleZoneEnter({ player }) {
    if (quest.getStage(player) !== STAGE_BATTLE) return;
    if (flag(player, TROLLS_LEFT_ATTRIBUTE) > 0) return;
    if (flag(player, ENTERED_COLONY_ATTRIBUTE)) return;
    setFlag(player, ENTERED_COLONY_ATTRIBUTE);
    removeBattle(player); // the Wise Old Man goes in with them
    quest.setStage(player, STAGE_INSIDE); // t3271: 60, the tick before his line about Herman
    play(player, WISE_OLD_MAN_CHATHEAD, "inside-the-colony-after-entering-the-colony");
  }

  function removeTracked(player) {
    removeBattle(player);
    const troll = FISHING_TROLL.get(player);
    if (troll) api.removeNpc(troll);
    FISHING_TROLL.delete(player);
  }

  function handleLogin({ player }) {
    refreshQuestList(player);
    sendJobs(player);
    sendCounts(player);
    if (inYard(player)) awaitBattle(player);
    sendColony({ player });
  }

  function handleLogout({ player }) {
    removeTracked(player);
  }

  // ==========================================================================
  // Journal and rewards
  // ==========================================================================

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>Herman Caranos asked me to bring the Wise Old Man to the</str>",
        "<str>Piscatoris Fishing Colony to save it from sea trolls.</str>",
        "<str>I fought the trolls, helped repair the Colony, raised an army</str>",
        "<str>of skeleton magi with Malignius Mortifer, and slew the</str>",
        "<str>Sea Troll Queen.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage === 0) {
      return [
        "I can start this quest by talking to <col=800000>Herman Caranos</col>",
        "at the <col=800000>Piscatoris Fishing Colony</col>.",
        "",
        "I need to have completed <col=800000>One Small Favour</col> and",
        "<col=800000>Garden of Tranquillity</col>.",
      ];
    }
    if (stage === STAGE_STARTED) {
      return [
        "Herman Caranos asked me to fetch the <col=800000>Wise Old Man</col>",
        "from Draynor Village to save the Colony from sea trolls.",
      ];
    }
    if (stage === STAGE_RUNES_WANTED) {
      return [
        "The <col=800000>Wise Old Man</col> will help, but he needs",
        "<col=800000>5 blood runes</col>, <col=800000>10 lava runes</col> and",
        "<col=800000>10 mist runes</col> first.",
      ];
    }
    if (stage === STAGE_COLONY) {
      return [
        "The <col=800000>Wise Old Man</col> is waiting outside the Colony.",
        "",
        "I should talk to him and get ready to fight the sea trolls.",
      ];
    }
    if (stage === STAGE_BATTLE) {
      const left = flag(player, TROLLS_LEFT_ATTRIBUTE);
      return left > 0
        ? [`I am fighting the sea trolls outside the Colony. ${left} are still alive.`]
        : ["The sea trolls are dead. I should talk to the", "<col=800000>Wise Old Man</col> and enter the Colony."];
    }
    if (stage === STAGE_INSIDE) {
      return [
        "I entered the Colony. The <col=800000>Wise Old Man</col> asked me",
        "to find <col=800000>Herman Caranos</col> in his office in the",
        "eastern building.",
      ];
    }
    if (stage === STAGE_JOBS) {
      const lines = [
        "Herman asked me to make myself useful around the Colony.",
        "",
      ];
      lines.push(
        franklinDone(player)
          ? "<str>I repaired the Colony's western wall with iron sheets.</str>"
          : `I should help <col=800000>Franklin</col> repair the western wall (${wallsRepaired(player)}/5 sections).`
      );
      lines.push(
        arnoldDone(player)
          ? "<str>I gave Arnold the five cooked fresh monkfish.</str>"
          : `I should bring <col=800000>Arnold</col> five cooked fresh monkfish (${flag(player, MONKFISH_GIVEN_ATTRIBUTE)}/5).`
      );
      return lines;
    }
    if (stage === STAGE_JOBS_DONE) {
      return [
        "I helped both <col=800000>Franklin</col> and <col=800000>Arnold</col>.",
        "",
        "I should report back to <col=800000>Herman Caranos</col>.",
      ];
    }
    if (stage === STAGE_ARMY) {
      return [
        "The Wise Old Man needs an army to wipe out the trolls.",
        "",
        "I should ask <col=800000>Wizard Frumscone</col> in the basement of",
        "the Wizards' Guild in Yanille for help.",
      ];
    }
    if (stage === STAGE_MALIGNIUS) {
      return [
        "Wizard Frumscone sent me to the necromancer",
        "<col=800000>Malignius Mortifer</col>, south of Falador.",
        "",
        `He needs 7 normal bones (${flag(player, BONES_GIVEN_ATTRIBUTE)}/7) and I`,
        "must ask the <col=800000>master crafters</col> in the Crafting Guild",
        "how to carry his bone seeds.",
      ];
    }
    if (stage === STAGE_CRAFTER) {
      return [
        "The master crafter said the bone seeds must be carried in a",
        "<col=800000>pot with a pot lid</col>.",
        "",
        "I should take an airtight pot back to <col=800000>Malignius Mortifer</col>.",
      ];
    }
    if (stage === STAGE_SEEDS) {
      return [
        "Malignius Mortifer gave me the <col=800000>bone seeds</col> and",
        "teleported me back to the Colony.",
        "",
        "I should talk to <col=800000>Herman Caranos</col> and open the pot.",
      ];
    }
    if (stage === STAGE_QUEEN) {
      return [
        "The skeleton magi defeated the trolls, but the",
        "<col=800000>Sea Troll Queen</col> struck down the Wise Old Man.",
        "",
        "I must defeat her myself.",
      ];
    }
    if (stage === STAGE_QUEEN_DEAD) {
      return [
        "I defeated the <col=800000>Sea Troll Queen</col>!",
        "",
        "I should talk to <col=800000>Herman Caranos</col> for my reward.",
      ];
    }
    return [];
  }

  function grantReward(player) {
    // registerQuest adds one coin from rewardItemId; top the stack up to 25,000.
    giveReward(player, COINS_ITEM_ID, 24999);
    const skills = player.getSkillManager();
    skills.addExperiences(Skill.MAGIC, 15000);
    skills.addExperiences(Skill.PRAYER, 10000);
    skills.addExperiences(Skill.FISHING, 50000);
  }

  // ==========================================================================
  // Registration
  // ==========================================================================

  api.persistAttribute(FRANKLIN_MET_ATTRIBUTE);
  api.persistAttribute(FIREBOX_LOADED_ATTRIBUTE);
  api.persistAttribute(FIREBOX_LIT_ATTRIBUTE);
  api.persistAttribute(SHEETS_MADE_ATTRIBUTE);
  api.persistAttribute(WALL_BITS_ATTRIBUTE);
  api.persistAttribute(ARNOLD_MET_ATTRIBUTE);
  api.persistAttribute(MONKFISH_GIVEN_ATTRIBUTE);
  api.persistAttribute(CATCH_COUNT_ATTRIBUTE);
  api.persistAttribute(FISHING_TROLLS_BEATEN_ATTRIBUTE);
  api.persistAttribute(MALIGNIUS_MET_ATTRIBUTE);
  api.persistAttribute(BONES_GIVEN_ATTRIBUTE);
  api.persistAttribute(CRAFTER_TOLD_ATTRIBUTE);
  api.persistAttribute(FRUMSCONE_TOLD_ATTRIBUTE);
  api.persistAttribute(TALES_OWED_ATTRIBUTE);
  api.persistAttribute(ENTERED_COLONY_ATTRIBUTE);
  api.persistAttribute(TROLLS_LEFT_ATTRIBUTE);
  api.persistAttribute(WOM_CASTS_LEFT_ATTRIBUTE);

  quest = registerQuest(api, {
    key: "swan_song",
    name: "Swan Song",
    varpId: VARP_SWAN_SONG,
    varbitId: VARBIT_SWAN_SONG,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    varpValue: nativeStage,
    questPoints: 2,
    xpRewards: [
      { skillId: Skill.MAGIC.getIndex(), amount: 15000, label: "Magic" },
      { skillId: Skill.PRAYER.getIndex(), amount: 10000, label: "Prayer" },
      { skillId: Skill.FISHING.getIndex(), amount: 50000, label: "Fishing" },
    ],
    rewardItemId: COINS_ITEM_ID,
    rewardItemLabel: "25,000 Coins",
    otherRewards: [
      "Access to the Piscatoris Fishing Colony",
      "Ability to fish monkfish",
      "Free passage on Kathy Corkat's boat",
    ],
    buildJournal,
    onReward: grantReward,
  });

  // Inside his house Herman is spoken to across the desk; the nearest free tile would be outside, behind the wall.
  api.onNpcRoute((event) => {
    const at = event.npcId === HERMAN_NPC_ID ? event.player.getLocation() : null;
    if (!at || at.getZ() !== 0 || at.getX() < HERMANS_ROOM.minX || at.getX() > HERMANS_ROOM.maxX
      || at.getY() < HERMANS_ROOM.minY || at.getY() > HERMANS_ROOM.maxY) return;
    event.range = 5;
    event.ignoreProjectileClip = true;
  });
  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:choice", handleChoice);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onCustomEvent("npc-dialogue:condition", handleCondition);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onItemOnObject(handleItemOnObject, { noted: false });
  api.onItemOnObject(handleDepositBoxItem, { before: true });
  api.onItemOnNpc(handleItemOnNpc);
  api.onNpcInteraction("Fishing spot", { Net: handleFishingSpot });
  api.onNpcDeathAnimation(handleTrollDeath);
  api.onObjectInteraction(handleObjectInteraction);
  api.onBeforeNpcInteraction(handleArnoldServices);
  api.onCustomEvent("bank:booth-closed", refuseArnoldItems);
  api.onBeforeObjectInteraction(handleColonyServicesObject);
  api.onCustomEvent("npc:added", configureTunnelWom);
  api.onZoneEnter(COLONY_ZONE, handleZoneEnter);
  api.onZoneEnter(YARD, ({ player }) => awaitBattle(player));
  api.onCustomEvent("quest:stage-changed", handleOtherQuest);
  api.onPlayerProcess(sendColony);
  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(handleLogout);
};
