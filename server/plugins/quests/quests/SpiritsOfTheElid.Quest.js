const { hasKey } = require("../../items/KeyAvailability");
/**
 * Spirits of the Elid (members).
 *
 * The words come from the "Spirits of the Elid" transcript page; this plugin
 * supplies the variant selector for every Nardah NPC in the quest, the start
 * hook, the prose-condition answers (Awusah's 40 Prayer aside, the genie's
 * sole check), the shrine cupboard / torn robes / ancestral key loop, the
 * Water Ravine Dungeon (rope entry, ancestral door, three golem fights, three
 * water channels), the genie's crevice and the statuette hand-in.
 *
 * Stages (varbit 1444 "elidquest", varp 616; rev-227 capture 1788):
 * 10 mayor's plea accepted, 20 Ghaslor's ballad, torn robes and key on the
 * table (the telegrab does not change it), 25 the rope descent's fade (227/01788
 * tick 5036), 27 ancestral door opened, 30 lake door opened after the three
 * channels, 35 spirits told of the statuette, 40 mayor named the crevice,
 * 50 genie deal accepted, 55 sole traded for the statuette, 60 complete.
 * The key and the mayor's shoes are the world's own floor items (ground-items.json), and lost
 * torn robes can be searched for again in the shrine cupboard.
 *
 * The seven side bits live in varbit 1445 "elid_shiratti", 1446-1448
 * "elid_black/white/greygolem", 1449-1451 "elid_mining/thieving/rangingchannel"
 * (all bits of varp 616); they are persisted in a player attribute and
 * mirrored with sendVarbit because registerQuest only owns the stage varbit.
 *
 * Object ids (cache loc dump, all placed in Nardah / the Water Ravine Dungeon
 * at y 9536-9599): 10382/10384 closed cupboards and 10385-10387 search
 * variants, 10399/10396 thieving/mining water-channel multilocs transformed
 * by varbits 1450/1449, the 4763/4765 ranging target for varbit 1451,
 * 10419-10429 dungeon doors, 10416 crevice and 10434 rope, 6382 root above
 * the waterfall, 10438 statuette plinth / 10439 Elidinis Statuette (both
 * absent from the cache map, so the plugin places them itself).
 *
 * Source: https://oldschool.runescape.wiki/w/Spirits_of_the_Elid and its
 * quick guide (33 Magic / 37 Ranged / 37 Mining / 37 Thieving, not needed to start;
 * rewards 2 QP, 8,000 Prayer, 1,000 Thieving, 1,000 Magic XP, Robe of
 * Elidinis and the Nardah shrine). The golem/NPC ids come from the cache.
 *
 * Gaps/approximations:
 *  - Every door is walked through and shuts behind the player (Doors.plugin.js holds their leaves); the ancestral
 *    door needs the key, both robes worn and, before completion, the ballad.
 *  - Golem damage is filtered by the plugin to the captured stab/slash/crush
 *    styles; the monster definitions themselves have no weakness data.
 *  - The mining channel needs a usable pickaxe and 37 Mining, the thieving
 *    channel 37 Thieving and the ranging channel 37 Ranged, boosts counted (Wiki).
 *  - The rope descent plays the captured camera, fade, landing tile and theme.
 *  - The crevice takes the rope along and the climb up gives it back; the cavern is one of
 *    Darkness.plugin.js's dark areas.
 *  - The key is telegrabbed as in OSRS; direct pickup says it is out of reach.
 *  - The plinth/statuette and the clearable channels are world objects, so a
 *    restart restores the cache map until the state is touched again.
 */
module.exports = function registerSpiritsOfTheElidQuest(api) {
  const {
    Animation,
    Equipment,
    GameObject,
    Graphic,
    ItemIdentifiers,
    Location,
    NpcIdentifiers,
    ObjectIdentifiers,
    ObjectManager,
    Ammunition,
    CombatFactory,
    CombatRange,
    CombatSpells,
    CombatType,
    MagicCombatMethod,
    RangedCombatMethod,
    RangedWeapon,
    Skill,
    Sounds,
  } = api.core;
  const { registerQuest, refreshQuestList, startTranscript, giveReward, questStartMessage } = require("../QuestRuntime");
  const { ownsAnywhere } = require("../OwnedItems.Quests");
  const { createQuestScenes, holdSceneClicks } = require("../QuestScenes");
  const mining = require("../../skills/Mining.plugin.js");
  const darkness = require("../../world/Darkness.plugin.js");
  const { aboard, died } = require("../../world/Landing");
  const { stillThere } = require("../../world/LastClick");

  const Scenes = createQuestScenes(api);
  const PAGE = "Spirits of the Elid";
  const CHATHEADS = require("../data/spirits-of-the-elid-chatheads.json");
  const START_HOOK = "quest:spirits-of-the-elid:start";

  const VARP_SPIRITS_OF_THE_ELID = 616;
  const VARBIT_STAGE = 1444; // elidquest
  const VARBIT_SHIRATTI = 1445; // elid_shiratti
  const VARBIT_BLACK_GOLEM = 1446; // elid_blackgolem
  const VARBIT_WHITE_GOLEM = 1447; // elid_whitegolem
  const VARBIT_GREY_GOLEM = 1448; // elid_greygolem
  const VARBIT_MINING_CHANNEL = 1449; // elid_miningchannel
  const VARBIT_THIEVING_CHANNEL = 1450; // elid_thievingchannel
  const VARBIT_RANGING_CHANNEL = 1451; // elid_rangingchannel

  // Native ELIDQUEST varbit values (Quest Helper loadSteps / cache 1444).
  const STAGE_NOT_STARTED = 0;
  const STAGE_STARTED = 10;
  const STAGE_BALLAD = 20;
  const STAGE_KEY = 25;
  const STAGE_DUNGEON = 27;
  const STAGE_CHANNELS = 30;
  const STAGE_SPIRITS = 35;
  const STAGE_MAYOR = 40;
  const STAGE_GENIE_DEAL = 50;
  const STAGE_STATUETTE = 55;
  const STAGE_COMPLETE = 60;

  const AWUSAH_NPC_ID = NpcIdentifiers.AWUSAH_THE_MAYOR; // 4756
  const GHASLOR_NPC_ID = NpcIdentifiers.GHASLOR_THE_ELDER; // 4745
  const SHIRATTI_NPC_ID = NpcIdentifiers.SHIRATTI_THE_CUSTODIAN; // 4760
  const ALI_THE_CARTER_NPC_ID = NpcIdentifiers.ALI_THE_CARTER; // 4746
  const ROKUH_NPC_ID = NpcIdentifiers.ROKUH; // 4761
  const GARAI_NPC_ID = NpcIdentifiers.GARAI; // 4749
  const NKUKU_NPC_ID = NpcIdentifiers.NKUKU; // 4748
  const USI_NPC_ID = NpcIdentifiers.USI; // 4747
  const HABIBAH_NPC_ID = NpcIdentifiers.HABIBAH; // 4750
  const MESKHENET_NPC_ID = NpcIdentifiers.MESKHENET; // 4751
  const ZAHRA_NPC_ID = NpcIdentifiers.ZAHRA; // 4752
  const GENIE_NPC_ID = NpcIdentifiers.GENIE_3; // 4738
  const NIRRIE_NPC_ID = NpcIdentifiers.NIRRIE; // 4739
  const TIRRIE_NPC_ID = NpcIdentifiers.TIRRIE; // 4740
  const HALLAK_NPC_ID = NpcIdentifiers.HALLAK; // 4741
  const BLACK_GOLEM_NPC_ID = NpcIdentifiers.BLACK_GOLEM; // 4742
  const WHITE_GOLEM_NPC_ID = NpcIdentifiers.WHITE_GOLEM; // 4743
  const GREY_GOLEM_NPC_ID = NpcIdentifiers.GREY_GOLEM; // 4744

  const SPIRIT_NPC_IDS = new Set([NIRRIE_NPC_ID, TIRRIE_NPC_ID, HALLAK_NPC_ID]);
  const CHATTER_NPC_IDS = new Set([HABIBAH_NPC_ID, MESKHENET_NPC_ID, ZAHRA_NPC_ID]);
  /** Their own talk outside the quest's asking-around stages: [before the quest, after it] (ids of data/definitions/npc-dialogues.json). */
  const CHATTER_VARIANTS = new Map([
    [HABIBAH_NPC_ID, ["standard-dialogue-before-spirits-of-the-elid", "standard-dialogue-after-the-completion-of-spirits-of-the-elid"]],
    [MESKHENET_NPC_ID, ["standard-dialogue-before-spirits-of-the-elid", "standard-dialogue-after-spirits-of-the-elid"]],
    [ZAHRA_NPC_ID, ["standard-dialogue-prior-to-spirits-of-the-elid", "standard-dialogue-after-completing-spirits-of-the-elid"]],
  ]);
  const ASKING_VARIANTS = new Map([
    [ALI_THE_CARTER_NPC_ID, "asking-around-the-town-ali-the-carter"],
    [ROKUH_NPC_ID, "asking-around-the-town-rokuh"],
    [GARAI_NPC_ID, "asking-around-the-town-garai"],
    [NKUKU_NPC_ID, "asking-around-the-town-nkuku"],
    [USI_NPC_ID, "asking-around-the-town-usi"],
  ]);

  const KNIFE_ITEM_ID = ItemIdentifiers.KNIFE; // 946
  const FLETCHING_KNIFE_ITEM_ID = ItemIdentifiers.FLETCHING_KNIFE; // 31043
  const ROPE_ITEM_ID = ItemIdentifiers.ROPE; // 954
  const NEEDLE_ITEM_ID = ItemIdentifiers.NEEDLE; // 1733
  const THREAD_ITEM_ID = ItemIdentifiers.THREAD; // 1734
  const STATUETTE_ITEM_ID = ItemIdentifiers.STATUETTE_2; // 6785
  const ROBE_TOP_ITEM_ID = ItemIdentifiers.ROBE_OF_ELIDINIS; // 6786
  const ROBE_BOTTOM_ITEM_ID = ItemIdentifiers.ROBE_OF_ELIDINIS_2; // 6787
  const TORN_ROBE_TOP_ITEM_ID = ItemIdentifiers.TORN_ROBE; // 6788
  const TORN_ROBE_BOTTOM_ITEM_ID = ItemIdentifiers.TORN_ROBE_2; // 6789
  const SHOES_ITEM_ID = ItemIdentifiers.SHOES; // 6790
  const SOLE_ITEM_ID = ItemIdentifiers.SOLE; // 6791
  const ANCESTRAL_KEY_ITEM_ID = ItemIdentifiers.ANCESTRAL_KEY; // 6792
  const BALLAD_ITEM_ID = ItemIdentifiers.BALLAD; // 6793

  const ROOT_OBJECT_ID = ObjectIdentifiers.ROOT_3; // 6382, above the waterfall
  /**
   * The rope goes on the root from the river's east bank. The waterfall's tiles leave no
   * standable tile beside the 3x1 root on that bank (Wiki, Spirits of the Elid: follow the
   * river "until you come to a waterfall ... use your rope on the root above the waterfall"),
   * and the Shortest Path plugin's "Use Rope -> Root" transport starts at 3371,3129, three
   * tiles from the root. Walk-to-object can only reach the bank's dead-end pocket, so a click
   * from there is answered on the player's own tile, and so is one from the tiles the recordings use it from (3374,3125 to
   * 3374,3128). From further off the player first walks to 3374,3126, as they click there (ours).
   */
  const ROOT_ROPE_USE_RANGE = 3;
  const ROOT_USE_COLUMN = { x: 3374, fromY: 3125, toY: 3128 };
  const ROOT_APPROACH_TILE = { x: 3374, y: 3126, z: 0 };
  /**
   * From the tick after the use the scene takes the player to 3371,3129: a step a tick, running from the tick before the lasso,
   * which comes a tick later for each tile beyond the first between them and that one. From 3374,3128 the lasso is four ticks after the use (3bcd4d93 t980-984, 79a10e32
   * t3487-3491), from 3374,3126 too, with two steps still to run (090b2699 t3067-3071), from 3372,3129 and 3372,3130 two (227/01788
   * ticks 5027-5029, 231/03019 ticks 53-55), and on the tile itself two as well (231/03019 ticks 571-573).
   */
  const ROOT_LASSO_TILE = new Location(3371, 3129, 0);
  /** From 3374,3125 the way ends short, at 3371,3126, and the rope is thrown there, five ticks on (3b14d17c t8064-8073). */
  const ROOT_SOUTH_TILE = new Location(3374, 3125, 0);
  const ROOT_SOUTH_LASSO_TILE = new Location(3371, 3126, 0);
  /**
   * The lasso (with synth 1258, both 30 cycles in) and, four ticks on, the climb down the rope; the fade
   * starts three ticks after the climb and the move into the cave comes four after that
   * (227/01788 ticks 5029, 5033, 5036, 5040; 231/03019 ticks 55, 59, 62, 66 and 573, 577, 580, 584).
   */
  const ROPE_LASSO_SEQ = "elid_rope_lasso"; // 2910
  const ROPE_CLIMB_SEQ = "elid_climb_rope"; // 2909
  const ROPE_LASSO_SYNTH = 1258;
  const ROPE_LASSO_DELAY_CYCLES = 30;
  const ROPE_CLIMB_DELAY_TICKS = 4;
  const ROPE_FADE_DELAY_TICKS = 3;
  const ROPE_CAVE_DELAY_TICKS = 4;
  /**
   * The climb itself (227/01788 tick 5033, 231/03019 ticks 59 and 577): the player is moved to 3371,3132 with an
   * exactmove from the lasso tile to two tiles north of it (15 and 120 cycles in, facing north), the rope loc
   * elid_climbing_rope_up_3x3 (10392) is added at 3371,3130 (shape 10, rotation 2) and deleted five ticks on
   * (01788 5038, 03019 64), and synth 2482 plays twice.
   */
  const ROPE_CLIMB_TILE = new Location(3371, 3132, 0);
  const ROPE_CLIMB_EXACTMOVE = { dy: 2, startCycles: 15, endCycles: 120, direction: 0 }; // direction 0 is angle 1024
  const ROPE_CLIMB_LOC = "elid_climbing_rope_up_3x3"; // 10392
  const ROPE_CLIMB_LOC_TILE = new Location(3371, 3130, 0);
  const ROPE_CLIMB_LOC_ROTATION = 2;
  const ROPE_CLIMB_LOC_TICKS = 5;
  const ROPE_CLIMB_SYNTH = 2482;
  /** Live sets busy (12393) on the step tick, the one after the use, and clears it at the move into the cave (01788 5028, 5040). */
  const BUSY_VARBIT = "busy";
  const CREVICE_OBJECT_ID = ObjectIdentifiers.CREVICE_9; // 10416, west of Nardah
  const CREVICE_ROPE_OBJECT_ID = ObjectIdentifiers.ROPE_10; // 10434, inside the crevice
  const CAVE_EXIT_OBJECT_ID = ObjectIdentifiers.CAVE_EXIT_18; // 10417
  // Cache multilocs that the client transforms from the channel varbits.
  const THIEVING_CHANNEL_OBJECT_ID = 10399; // elid_waterchannel_thieving_multiloc
  const MINING_CHANNEL_OBJECT_ID = 10396; // elid_waterchannel_mining_multiloc
  // Cache gameval elid_ranging_target (not yet in generated identifiers).
  const RANGING_TARGET_NPC_IDS = new Set([4763, 4765]);
  // The map places the multiloc 10389 at (3426,2930); varbit 1444 resolves it to
  // 10438 while the statuette is missing and 10439 once it is returned.
  const PLINTH_MULTILOC_OBJECT_ID = 10389; // elid_statuette_multiloc
  const PLINTH_OBJECT_ID = ObjectIdentifiers.STATUETTE_PLINTH; // 10438
  const STATUETTE_OBJECT_ID = ObjectIdentifiers.ELIDINIS_STATUETTE; // 10439
  // The client sends the map parent id; keep the resolved children for direct use.
  const PLINTH_OBJECT_IDS = new Set([PLINTH_MULTILOC_OBJECT_ID, PLINTH_OBJECT_ID]);
  const STATUETTE_OBJECT_IDS = new Set([PLINTH_MULTILOC_OBJECT_ID, STATUETTE_OBJECT_ID]);
  const CUPBOARD_SEARCH_IDS = new Set([
    ObjectIdentifiers.CUPBOARD_36, // 10383 opened cupboard
    ObjectIdentifiers.CUPBOARD_38, // 10385 opened cupboard with robes
    ObjectIdentifiers.CUPBOARD_40, // 10387 opened empty cupboard
  ]);
  const CUPBOARD_WITH_ROBES_TILE = new Location(3420, 2930, 0);
  const LAKE_DOOR_IDS = new Set([
    ObjectIdentifiers.DOOR_248, // 10423
    ObjectIdentifiers.DOOR_249, // 10425 (mirror)
  ]);
  const ANCESTRAL_DOOR_IDS = new Set([
    ObjectIdentifiers.DOOR_250, // 10427
    ObjectIdentifiers.DOOR_251, // 10429 (mirror)
  ]);
  // The rows and columns the doors close: whoever stands on the far side of one is on the way out.
  const ANCESTRAL_DOOR_NORTH_Y = 9545;
  const CREVICE_DOOR_ID = ObjectIdentifiers.DOOR_252; // 10431, genie's door
  const CREVICE_DOOR_NORTH_Y = 9313;

  // West of the ancestral door, where the rope lands the player.
  const DUNGEON_ENTRY_TILE = new Location(3349, 9536, 0);
  const WATERFALL_SURFACE_TILE = ROOT_LASSO_TILE;

  // `spawns`: where the recordings place each golem, beside the player at its door.
  const WHITE_GOLEM_ROOM = {
    golemNpcId: WHITE_GOLEM_NPC_ID,
    doorId: ObjectIdentifiers.DOOR_246, // 10420
    isInside: (location) => location.getY() <= 9542,
    spawns: [[3364, 9545], [3365, 9545], [3366, 9545]],
    channelTiles: [new Location(3365, 9538, 0)],
    channelObjectId: THIEVING_CHANNEL_OBJECT_ID,
    channelBit: null, // filled in below
    golemBit: null,
    skill: Skill.THIEVING,
    skillName: "Thieving",
    work: pickSpikes,
  };
  const GREY_GOLEM_ROOM = {
    golemNpcId: GREY_GOLEM_NPC_ID,
    doorId: ObjectIdentifiers.DOOR_247, // 10421
    isInside: (location) => location.getX() >= 3374,
    spawns: [[3371, 9547], [3371, 9549]],
    channelTiles: [new Location(3378, 9547, 0)],
    channelObjectId: MINING_CHANNEL_OBJECT_ID,
    channelBit: null,
    golemBit: null,
    skill: Skill.MINING,
    skillName: "Mining",
    work: mineRocks,
    busyAfterWater: 1, // 3bcd4d93 t1171, t1172; 090b2699 t3502, t3503; 3b14d17c t8239, t8240
  };
  const BLACK_GOLEM_ROOM = {
    golemNpcId: BLACK_GOLEM_NPC_ID,
    doorId: ObjectIdentifiers.DOOR_245, // 10419
    isInside: (location) => location.getX() >= 3372,
    spawns: [[3369, 9555], [3370, 9555], [3370, 9556]],
    channelTiles: [
      new Location(3376, 9554, 0),
      new Location(3376, 9555, 0),
    ],
    channelNpcIds: RANGING_TARGET_NPC_IDS,
    channelBit: null,
    golemBit: null,
    skill: Skill.RANGED,
    skillName: "Ranged",
  };

  const BITS_ATTRIBUTE = "quest.spirits_of_the_elid.bits";
  const BIT_SHIRATTI = 1 << 0;
  const BIT_BLACK_GOLEM = 1 << 1;
  const BIT_WHITE_GOLEM = 1 << 2;
  const BIT_GREY_GOLEM = 1 << 3;
  const BIT_MINING_CHANNEL = 1 << 4;
  const BIT_THIEVING_CHANNEL = 1 << 5;
  const BIT_RANGING_CHANNEL = 1 << 6;
  const BIT_DEAL_ACCEPTED = 1 << 7;
  const BIT_CREVICE_ROPED = 1 << 8;

  WHITE_GOLEM_ROOM.golemBit = BIT_WHITE_GOLEM;
  WHITE_GOLEM_ROOM.channelBit = BIT_THIEVING_CHANNEL;
  GREY_GOLEM_ROOM.golemBit = BIT_GREY_GOLEM;
  GREY_GOLEM_ROOM.channelBit = BIT_MINING_CHANNEL;
  BLACK_GOLEM_ROOM.golemBit = BIT_BLACK_GOLEM;
  BLACK_GOLEM_ROOM.channelBit = BIT_RANGING_CHANNEL;

  const ROOMS = [WHITE_GOLEM_ROOM, GREY_GOLEM_ROOM, BLACK_GOLEM_ROOM];
  // OSRS requires stab/slash/crush (southern/eastern/northern golem).
  // BonusManager melee bonus types (stab 0, slash 1, crush 2).
  const ATTACK_STAB = 0;
  const ATTACK_SLASH = 1;
  const ATTACK_CRUSH = 2;
  const GOLEM_WEAKNESS = new Map([
    [WHITE_GOLEM_NPC_ID, { style: ATTACK_STAB, name: "stab" }],
    [GREY_GOLEM_NPC_ID, { style: ATTACK_SLASH, name: "slash" }],
    [BLACK_GOLEM_NPC_ID, { style: ATTACK_CRUSH, name: "crush" }],
  ]);

  const GOLEM_LEASH = 32;
  const GOLEM_WARNING = "You may not pass!";
  const GOLEM_SPOTANIM = 86;
  const HINT_VARBIT = "current_hint_arrow"; // 14192
  const HINT_NPC = 7;
  const GOLEM_GONE_SOUND = 2400;
  /** From a golem's death animation to its going (rsprox 3bcd4d93 t1080-1082, t1154-1156, t1242-1244). */
  const GOLEM_DEATH_TICKS = 2;

  let quest;
  /** npc -> { player, room, dying }: the golems standing at the doors. */
  const golems = new Map();

  // ==========================================================================
  // Bits / stage helpers
  // ==========================================================================

  function bits(player) {
    return Number(player.getAttribute(BITS_ATTRIBUTE)) || 0;
  }

  function hasBit(player, bit) {
    return (bits(player) & bit) !== 0;
  }

  function setBit(player, bit) {
    player.setAttribute(BITS_ATTRIBUTE, bits(player) | bit);
    syncVarbits(player);
  }

  function clearBit(player, bit) {
    player.setAttribute(BITS_ATTRIBUTE, bits(player) & ~bit);
    syncVarbits(player);
  }

  function syncVarbits(player) {
    const value = bits(player);
    const packet = player.getPacketSender();
    packet.sendVarbit(VARBIT_SHIRATTI, (value & BIT_SHIRATTI) !== 0 ? 1 : 0);
    packet.sendVarbit(VARBIT_BLACK_GOLEM, (value & BIT_BLACK_GOLEM) !== 0 ? 1 : 0);
    packet.sendVarbit(VARBIT_WHITE_GOLEM, (value & BIT_WHITE_GOLEM) !== 0 ? 1 : 0);
    packet.sendVarbit(VARBIT_GREY_GOLEM, (value & BIT_GREY_GOLEM) !== 0 ? 1 : 0);
    packet.sendVarbit(VARBIT_MINING_CHANNEL, (value & BIT_MINING_CHANNEL) !== 0 ? 1 : 0);
    packet.sendVarbit(VARBIT_THIEVING_CHANNEL, (value & BIT_THIEVING_CHANNEL) !== 0 ? 1 : 0);
    packet.sendVarbit(VARBIT_RANGING_CHANNEL, (value & BIT_RANGING_CHANNEL) !== 0 ? 1 : 0);
  }

  function questActive(player) {
    return quest.getStage(player) >= STAGE_STARTED && !quest.isComplete(player);
  }

  const held = (player, itemId, amount = 1) =>
    player.getInventory().getAmount(itemId) >= amount;

  function wearingRobes(player) {
    const top = player.getEquipment().get(Equipment.BODY_SLOT)?.getId?.();
    const bottom = player.getEquipment().get(Equipment.LEG_SLOT)?.getId?.();
    return top === ROBE_TOP_ITEM_ID && bottom === ROBE_BOTTOM_ITEM_ID;
  }

  /** The robe pieces a search still gives: not one the player has, torn or mended, anywhere but on the floor (Wiki: the drop trick). */
  const ROBE_PIECES = [
    { stepId: "K9W0-m", torn: TORN_ROBE_TOP_ITEM_ID, mended: ROBE_TOP_ITEM_ID, sequence: "elid_robetop_crafting" }, // 2913
    { stepId: "ETQ4NU", torn: TORN_ROBE_BOTTOM_ITEM_ID, mended: ROBE_BOTTOM_ITEM_ID, sequence: "elid_robebottoms_crafting" }, // 2914
  ];
  const missingRobes = (player) => ROBE_PIECES.filter(({ torn, mended }) =>
    ![torn, mended].some((id) => ownsAnywhere(api, player, id, { ground: false })));

  /** Banked, or in a grave, it is not lost; dropped, it is: the drop trick gets a second one (Wiki, Statuette). */
  const hasStatuette = (player) => ownsAnywhere(api, player, STATUETTE_ITEM_ID, { ground: false });

  function allChannelsClear(player) {
    return ROOMS.every((room) => hasBit(player, room.channelBit));
  }

  function tileOf(location) {
    return new Location(
      location?.getX?.() ?? location?.x ?? 0,
      location?.getY?.() ?? location?.y ?? 0,
      location?.getZ?.() ?? location?.z ?? 0
    );
  }

  function sameTile(location, tile) {
    const point = tileOf(location);
    return point.getX() === tile.getX() && point.getY() === tile.getY();
  }

  // ==========================================================================
  // Journal
  // ==========================================================================

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>Awusah the Mayor asked me to lift the curse on Nardah.</str>",
        "<str>I found the ancestral key and robes in the shrine, cleared the</str>",
        "<str>three channels of the Water Ravine Dungeon and spoke with the</str>",
        "<str>spirits of the Elid. I recovered the statuette of Elidinis from</str>",
        "<str>the genie and returned it to the shrine.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage >= STAGE_STATUETTE) {
      return [
        "<str>Awusah the Mayor asked me to lift the curse on Nardah.</str>",
        "<str>The spirits of the Elid cursed the town for throwing away their</str>",
        "<str>statuette of Elidinis.</str>",
        "",
        "I traded the mayor's sole to the genie for the statuette.",
        "I should put it back on its <col=800000>plinth</col> in the shrine.",
      ];
    }
    if (stage >= STAGE_MAYOR) {
      return [
        "<str>Awusah the Mayor asked me to lift the curse on Nardah.</str>",
        "<str>The spirits of the Elid cursed the town for throwing away their</str>",
        "<str>statuette of Elidinis.</str>",
        "",
        "Awusah says the statuette was thrown into a crevice west of",
        "Nardah. I should take his <col=800000>shoes</col>, cut out a",
        "<col=800000>sole</col> and give it to the <col=800000>genie</col> in the crevice.",
      ];
    }
    if (stage >= STAGE_SPIRITS) {
      return [
        "<str>Awusah the Mayor asked me to lift the curse on Nardah.</str>",
        "<str>I spoke with the spirits of the Elid at the source of the river.</str>",
        "",
        "The curse will lift when the statuette of Elidinis is returned to",
        "the shrine. I should ask <col=800000>Awusah</col> where it was thrown.",
      ];
    }
    if (stage >= STAGE_CHANNELS) {
      return [
        "<str>Awusah the Mayor asked me to lift the curse on Nardah.</str>",
        "<str>I entered the Water Ravine Dungeon and cleared its channels.</str>",
        "",
        "I should talk to the <col=800000>spirits</col> by the lake in the dungeon.",
      ];
    }
    if (stage >= STAGE_KEY) {
      return [
        "<str>Awusah the Mayor asked me to lift the curse on Nardah.</str>",
        "<str>Ghaslor gave me the ballad of Jareesh and I found the torn robes</str>",
        "<str>and ancestral key in the shrine.</str>",
        "",
        "I repaired the robes with a needle and thread.",
        "I must wear the <col=800000>robes of Elidinis</col> and take the",
        "<col=800000>ancestral key</col> and <col=800000>ballad</col> to the",
        "waterfall north of Nardah.",
      ];
    }
    if (stage >= STAGE_BALLAD) {
      return [
        "<str>Awusah the Mayor asked me to lift the curse on Nardah.</str>",
        "<str>Ghaslor the Elder gave me the ballad of Jareesh.</str>",
        "",
        "I should search the <col=800000>cupboards</col> in the shrine north",
        "of Nardah's fountain for the robes and key.",
      ];
    }
    if (stage >= STAGE_STARTED) {
      return [
        "Awusah the Mayor has asked me to find out why Nardah is cursed.",
        "I should ask the <col=800000>townsfolk</col> about the curse, starting",
        "with <col=800000>Ghaslor the Elder</col> in the north-east of town.",
      ];
    }
    return [
      "I can start this quest by talking to <col=800000>Awusah the Mayor</col>",
      "in <col=800000>Nardah</col>, in the southern Kharidian Desert.",
    ];
  }

  // ==========================================================================
  // Dialogue variant selection
  // ==========================================================================

  function selectVariant({ npcId, player }) {
    const stage = quest.getStage(player);
    if (CHATTER_VARIANTS.has(npcId)) return CHATTER_VARIANTS.get(npcId)[quest.isComplete(player) ? 1 : 0];
    if (npcId === AWUSAH_NPC_ID) {
      if (quest.isComplete(player)) return null; // dedicated after-quest page
      if (stage <= STAGE_NOT_STARTED) return "starting-off";
      if (stage < STAGE_SPIRITS) return "starting-off-talking-to-awusah-after-starting-the-quest";
      if (stage < STAGE_MAYOR) return "the-crevice-talking-to-awusah-the-mayor";
      if (stage < STAGE_GENIE_DEAL) return "the-crevice-talking-to-awusah-the-mayor-again";
      if (stage < STAGE_STATUETTE) return "sole-split-talking-to-the-mayor-again";
      return hasStatuette(player) ? "sole-split-talking-to-the-mayor-with-the-statuette" : "sole-split-talking-to-the-mayor-without-the-statuette";
    }
    if (npcId === GHASLOR_NPC_ID) {
      if (quest.isComplete(player)) return null;
      if (stage >= STAGE_SPIRITS) return "the-crevice-talking-to-ghaslor-the-elder";
      return "starting-off-talking-to-ghaslor-the-elder";
    }
    if (npcId === SHIRATTI_NPC_ID) {
      if (quest.isComplete(player)) return null;
      if (stage >= STAGE_STATUETTE) {
        return hasStatuette(player) ? "sole-split-talking-to-shiratti-with-the-statuette" : "sole-split-talking-to-shiratti-without-the-statuette";
      }
      if (stage >= STAGE_SPIRITS) return "the-crevice-talking-to-shiratti-the-custodian";
      return "starting-off-talking-to-shiratti-the-custodian";
    }
    // After the quest Ali the Carter's own after-completion talk replaces his water pitch.
    if (npcId === ALI_THE_CARTER_NPC_ID && quest.isComplete(player)) {
      return { page: "Ali the Carter", variant: "standard-dialogue-after-completion-of-the-spirits-of-the-elid" };
    }
    if (
      npcId === ALI_THE_CARTER_NPC_ID ||
      npcId === ROKUH_NPC_ID ||
      npcId === GARAI_NPC_ID ||
      npcId === NKUKU_NPC_ID ||
      npcId === USI_NPC_ID
    ) {
      return stage >= STAGE_STARTED && stage < STAGE_SPIRITS ? ASKING_VARIANTS.get(npcId) : null;
    }
    if (npcId === GENIE_NPC_ID) {
      if (stage < STAGE_MAYOR) return null;
      if (stage >= STAGE_STATUETTE) {
        return !quest.isComplete(player) && !hasStatuette(player)
          ? "sole-split-talking-to-the-genie-after-losing-the-statuette"
          : null;
      }
      if (!hasBit(player, BIT_DEAL_ACCEPTED)) return "the-crevice-talking-to-the-genie";
      if (held(player, SOLE_ITEM_ID)) return "sole-split-returning-to-the-genie-with-the-mayor-s-sole";
      return "the-crevice-talking-to-the-genie-again-after-accepting-his-deal";
    }
    if (SPIRIT_NPC_IDS.has(npcId)) {
      if (quest.isComplete(player)) return null;
      if (stage > STAGE_CHANNELS) {
        return "the-waterfall-talking-to-the-spirits-of-the-elid-again-after-learning-about-the-statuette";
      }
      return "the-waterfall-talking-to-the-spirits-of-the-elid";
    }
    return null;
  }

  function answerCondition({ npcId, player, text }) {
    if (npcId === AWUSAH_NPC_ID) {
      const value = String(text).toLowerCase();
      if (value.includes("at least 40 prayer")) {
        return player.getSkillManager().getCurrentLevel(Skill.PRAYER) >= 40;
      }
    }
    if (npcId === GENIE_NPC_ID) {
      const value = String(text).toLowerCase();
      if (value.includes("does not have a sole")) return !held(player, SOLE_ITEM_ID);
      if (value.includes("has a sole")) return held(player, SOLE_ITEM_ID);
    }
    return null;
  }

  // ==========================================================================
  // Dialogue side effects
  // ==========================================================================

  /** The quest's page, and the own pages of the people on it. Ali the Carter's own is his water sale, no part of the quest. */
  const TALK_PAGES = new Set([PAGE, "Awusah the Mayor", "Ghaslor the Elder", "Shiratti the Custodian", "Genie (Spirits of the Elid)", "Nirrie", "Tirrie",
    "Hallak", "Habibah", "Meskhenet", "Zahra", "Garai", "Nkuku", "Usi"]);
  const ours = (event) => TALK_PAGES.has(event.playing?.page);

  /** A talk, by the tile it began on (one object for all its events) -> its player's teleport serial then. */
  const begun = new WeakMap();
  /** Talks that have ended here: whatever they still send does nothing. */
  const ended = new WeakSet();
  /** player -> their last talk's tile, for a menu's event, which has none of its own. */
  const lastTalk = new WeakMap();

  /**
   * Every line, menu, box and change of the quest's talks asks this first: whether the player has left it, moved from the one they
   * talk to (or, with nobody there, as at the cupboard and the doors, been moved at all), or died. The talk then ends, opens
   * nothing and changes nothing.
   */
  function leftTalk(event) {
    const { player, npc, startedOn } = event;
    const from = startedOn ?? lastTalk.get(player) ?? null;
    const serial = player.getTeleportSerial?.();
    if (startedOn) lastTalk.set(player, startedOn);
    if (from && !begun.has(from)) begun.set(from, serial);
    if (!startedOn || !ended.has(startedOn)) {
      const there = npc ? stillThere(player, { npc, from }) : !from || begun.get(from) === serial;
      if (there && !died(player)) return false;
      if (startedOn) ended.add(startedOn);
    }
    event.handled = true;
    event.end = true;
    player.getDialogueManager().reset();
    player.getPacketSender().sendInterfaceRemoval();
    return true;
  }

  /** A line shows only to a player who is still there, and what follows it waits for the same as it is continued. */
  function holdLine(event) {
    if (!ours(event)) return;
    if (leftTalk(event)) {
      event.skip = true;
      return;
    }
    const { after } = event;
    event.after = () => {
      if (!leftTalk(event)) after?.();
    };
  }

  function holdMenu(event) {
    if (ours(event)) leftTalk(event);
  }

  /**
   * The lines on which live moves the quest on (rsprox 3bcd4d93 t1370, t1588), as they show: a talk's lines are prepared
   * ahead, so the change waits in `before`, and one broken off earlier changes nothing.
   */
  function advanceAt(event, from, to) {
    event.before = () => {
      if (quest.getStage(event.player) === from && !leftTalk(event)) quest.setStage(event.player, to);
    };
  }

  /** The quest's page, and the own pages of those whose recorded lines are said there. */
  const HEAD_PAGES = new Set([PAGE, "Ghaslor the Elder", "Genie (Spirits of the Elid)", "Nirrie", "Tirrie", "Hallak", "Habibah"]);

  /** The recorded chat heads of this page's lines, by speaker and words; an unrecorded line keeps the default head. */
  function showRecordedHead(event) {
    if (!HEAD_PAGES.has(event.playing?.page) || event.expression !== undefined) return;
    const { step } = event;
    // Their own pages write a line as { npc: words }, with no speaker.
    event.expression = typeof step.player === "string" ? CHATHEADS.player[step.player]
      : CHATHEADS[step.speaker ?? event.definition?.getName?.()]?.[step.text ?? step.npc];
  }

  function handleDialogueLine(event) {
    const { player, npcId } = event;
    const text = String(event.text ?? "");
    if (npcId === AWUSAH_NPC_ID && text.includes("deep crevice in the desert to the west")) return advanceAt(event, STAGE_SPIRITS, STAGE_MAYOR);
    if (SPIRIT_NPC_IDS.has(npcId) && text.startsWith("Well that's all very interesting")) return advanceAt(event, STAGE_CHANNELS, STAGE_SPIRITS);
    if (npcId === SHIRATTI_NPC_ID && questActive(player) && !hasBit(player, BIT_SHIRATTI)) {
      event.before = () => {
        if (!leftTalk(event)) setBit(player, BIT_SHIRATTI);
      };
    }
  }

  function handleDialogueChoice(event) {
    const { player, npcId, option } = event;
    if (ours(event) && leftTalk(event)) return;
    if (npcId !== GENIE_NPC_ID) return;
    if (String(option).toLowerCase().includes("agree to the deal")) {
      setBit(player, BIT_DEAL_ACCEPTED);
      if (quest.getStage(player) >= STAGE_MAYOR && quest.getStage(player) < STAGE_GENIE_DEAL) {
        quest.setStage(player, STAGE_GENIE_DEAL);
      }
    }
  }

  /** A torn robe with no room for it lies at the player's feet for 200 ticks, and never shows to others (all 15 in 6c40d2b0, t1379-1590). */
  const OWN_DROP = Object.freeze({ goesGlobal: false, despawnDelay: 200 });

  /** Into the pack, or for a full one under the player as {@link OWN_DROP}. */
  function giveOrDrop(player, itemId) {
    if (player.getInventory().getFreeSlots() > 0) return giveReward(player, itemId);
    api.getItemOnGroundManager().registerLocation(player, new api.core.Item(itemId, 1), player.getLocation().clone(), undefined, OWN_DROP);
  }

  const LOCK_STEP = "80XbSZ"; // "The ancestral key seems to fit the lock perfectly, ...", a box (rsprox.net 3023 t13)
  const SOLES_STEP = "nEkjD7"; // "You remove the soles from the shoes."

  function handleDialogueAction(event) {
    const { player, npcId, stepId } = event;
    if (ours(event) && leftTalk(event)) return;
    if (stepId === "4JXIDh" && npcId === GHASLOR_NPC_ID) {
      // "Ghaslor hands you a scroll."
      event.handled = true;
      // One each: not again while one is carried, banked or on the ground. With no room it falls at the player's feet, carried
      // over from the cupboard's robes (6c40d2b0 t1379, t1392); no public recording shows either.
      if (!ownsAnywhere(api, player, BALLAD_ITEM_ID)) {
        event.box = { items: [BALLAD_ITEM_ID] };
        giveOrDrop(player, BALLAD_ITEM_ID);
      }
      if (quest.getStage(player) === STAGE_STARTED) quest.setStage(player, STAGE_BALLAD);
      return;
    }
    const robe = ROBE_PIECES.find((piece) => piece.stepId === stepId);
    if (robe) {
      // Each piece comes with its own box (rsprox 3bcd4d93 t884, t889).
      event.handled = true;
      if (!missingRobes(player).includes(robe)) return;
      event.box = { items: [robe.torn] };
      giveOrDrop(player, robe.torn);
      return;
    }
    if (stepId === SOLES_STEP) {
      event.handled = true;
      event.box = { items: [SOLE_ITEM_ID] };
      return;
    }
    if (stepId === LOCK_STEP) {
      event.handled = true;
      event.box = { statement: true };
      return;
    }
    if (stepId === "CqbO1I" || stepId === "UDr1XL") {
      // "You trade the sole for the statuette." The first deal advances to 55; the recorded lost-statuette
      // conversation trades another sole at 55. No sole, no trade: the talk ends there.
      event.handled = true;
      const stage = quest.getStage(player);
      const firstDeal = stepId === "CqbO1I" && stage === STAGE_GENIE_DEAL;
      const replacement = stepId === "UDr1XL" && stage >= STAGE_STATUETTE &&
        !quest.isComplete(player) && !hasStatuette(player);
      if ((!firstDeal && !replacement) || !held(player, SOLE_ITEM_ID)) {
        event.end = true;
        return;
      }
      player.getInventory().deleteNumber(SOLE_ITEM_ID, 1);
      giveReward(player, STATUETTE_ITEM_ID);
      if (firstDeal) quest.setStage(player, STAGE_STATUETTE);
      event.box = { items: [STATUETTE_ITEM_ID] };
      return;
    }
    if (stepId === "G39MGw") {
      // "Congratulations! Quest complete!" - the statuette lands on its plinth.
      event.handled = true;
      event.end = true;
      if (!quest.isComplete(player) && quest.getStage(player) >= STAGE_STATUETTE) {
        quest.complete(player);
      }
    }
  }

  /** Any level may start it: the quest's four skills are needed only where they are used (Wiki). */
  function handleStartHook(event) {
    const { player, npcId, hook } = event;
    if (npcId !== AWUSAH_NPC_ID || hook !== START_HOOK) return;
    if (quest.getStage(player) !== STAGE_NOT_STARTED || leftTalk(event)) return;
    quest.setStage(player, STAGE_STARTED);
    player.sendMessage(questStartMessage(player, PAGE)); // 3bcd4d93 t784
  }

  /**
   * Habibah, Meskhenet and Zahra share one wiki voice ("Habibah/Meskhenet/Zahra")
   * but their id-index pages only carry the idle dialogues, so the quest lines
   * are played from the shared page directly.
   */
  function talkToChatter(event) {
    const { player, npcId } = event;
    // false: a name hook that returns anything else claims the click, and NpcDialogues never plays their own talk.
    if (!CHATTER_NPC_IDS.has(npcId)) return false;
    const stage = quest.getStage(player);
    if (stage < STAGE_STARTED || quest.isComplete(player)) return false;
    event.handled = true;
    startTranscript(
      api,
      player,
      npcId,
      PAGE,
      stage >= STAGE_SPIRITS
        ? "asking-around-the-town-habibah-meskhenet-and-zahra-after-talking-to-nirrie-and-hallak"
        : "asking-around-the-town-habibah-meskhenet-and-zahra"
    );
  }

  // ==========================================================================
  // Items: robes, shoes, key, crevice, statuette
  // ==========================================================================

  /** The level-up pop-up's "Click here to continue" (levelup_display, 233:3). */
  const LEVEL_UP_CONTINUE = (233 << 16) | 3;
  /**
   * player -> the owner of every box the channel work under way brings by its own experience, from its start to its end: the level-up
   * pop-up it opens, and what follows that one's Continue. No other box has it, one of the same skill's next level included.
   */
  const ownLevelUps = new WeakMap();

  /** Experience a channel gives; a pop-up it opens is the work's own. */
  function award(player, skill, amount) {
    const owner = ownLevelUps.get(player);
    owner.awarding = true;
    player.getPacketSender().withChatboxOwner(owner, () => player.getSkillManager().addExperiences(skill, amount));
    owner.awarding = false;
  }

  /** Runs `act` with each chat it opens, and each dialogue it starts, owned by `owner`: the dialogue's later boxes and redraws keep it. */
  function ownedBy(player, owner, act) {
    const manager = player.getDialogueManager(), own = Object.getOwnPropertyDescriptor(manager, "startDialogues"), start = manager.startDialogues;
    manager.startDialogues = (chain, given) => start.call(manager, chain, given ?? owner);
    try {
      player.getPacketSender().withChatboxOwner(owner, act);
    } finally {
      delete manager.startDialogues;
      if (own) Object.defineProperty(manager, "startDialogues", own);
    }
  }

  /** Continue on the work's own pop-up: SkillLevelUp's next box (what the level unlocks, a second skill, the combat level) is the work's too. */
  function continueOwnLevelUp(event) {
    const { player, packet } = event;
    if (event.handled || packet?.type !== "dialogue_continue" || packet.widgetId !== LEVEL_UP_CONTINUE || !inOwnLevelUp(player)) return;
    event.handled = true;
    const owner = ownLevelUps.get(player);
    owner.continued = true;
    ownedBy(player, owner, () => api.core.PluginManager.emitInterfaceActionClick({
      player, buttonId: LEVEL_UP_CONTINUE, action: packet.childIndex, groupId: LEVEL_UP_CONTINUE >>> 16, childId: LEVEL_UP_CONTINUE & 0xffff, handled: false,
    }));
  }

  /** A level from elsewhere queues behind the work's own pop-up: what Continue brings is then no longer surely the work's. */
  function handleLevelAnnounced({ player }) {
    const owner = ownLevelUps.get(player);
    if (owner && !owner.awarding) owner.mixed = true;
  }

  /** Whether the chat shows the pop-up, or a box after it, of a level the work under way brought itself. */
  function inOwnLevelUp(player) {
    const owner = ownLevelUps.get(player);
    return owner !== undefined && player.getPacketSender().getChatboxOwner() === owner && !(owner.mixed && owner.continued);
  }

  /** Whether anything is in the chatbox: a talk's line, a menu (219), an item box (193) or a lone message (229). */
  const inChat = (player) => Boolean(player.getDialogueManager?.().getCurrent?.()) || player.getPacketSender().getChatboxGroupId?.() >= 0;

  /**
   * No timed step here has a box of its own (the work at a channel, the arrow in the air, the water running, the rope down the root):
   * a chat, whenever it opened, has the player, so none begins behind one, and one under way ends and leaves that chat alone
   * (ours; no public recording shows it). Only the level-up the work itself brings is no other chat.
   */
  const inAnotherChat = (player) => inChat(player) && !inOwnLevelUp(player);

  const MEND_SOUND = 2591;
  const MEND_XP = 4;

  /** The box, the piece's own animation, the sound and 4 Crafting experience on the click's tick (3bcd4d93 t900, t914). */
  function mendRobe(player, { torn, mended, sequence }) {
    if (!held(player, torn)) return;
    if (!held(player, THREAD_ITEM_ID)) {
      player.sendMessage("You need some thread to repair the robe.");
      return;
    }
    const { CacheDefinitions, DialogueChainBuilder, ItemStatementDialogue } = api.core;
    player.getInventory().deleteNumber(torn, 1);
    player.getInventory().adds(mended, 1);
    // Thread wears out as it does on any leather.
    api.emitCustomEvent("crafting:use-thread", { player, needleId: NEEDLE_ITEM_ID });
    player.performAnimation(new Animation(CacheDefinitions.getSeqId(sequence)));
    player.getPacketSender().sendSound(MEND_SOUND, 1, 0);
    player.getSkillManager().addExperiences(Skill.CRAFTING, MEND_XP);
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ItemStatementDialogue(0, mended, "You mend the robes.")));
  }

  function handleItemOnItem(event) {
    const { player, usedItemId, usedWithItemId } = event;
    const ids = [usedItemId, usedWithItemId];
    if (ids.includes(NEEDLE_ITEM_ID)) {
      const robe = ROBE_PIECES.find((piece) => ids.includes(piece.torn));
      if (!robe) return;
      event.handled = true;
      mendRobe(player, robe);
      return;
    }
    if (!ids.includes(SHOES_ITEM_ID)) return;
    if (!ids.includes(KNIFE_ITEM_ID) && !ids.includes(FLETCHING_KNIFE_ITEM_ID)) return;
    event.handled = true;
    if (nearMayor(player)) {
      startTranscript(
        api,
        player,
        AWUSAH_NPC_ID,
        PAGE,
        "sole-split-attempting-to-cut-the-mayor-s-shoes-in-his-presence"
      );
      return;
    }
    player.getInventory().deleteNumber(SHOES_ITEM_ID, 1);
    giveReward(player, SOLE_ITEM_ID);
    giveReward(player, SOLE_ITEM_ID);
    startTranscript(api, player, AWUSAH_NPC_ID, PAGE, "sole-split-cutting-the-mayor-s-shoes");
  }

  function handleItemOnNpc(event) {
    const { player, npcId, itemId } = event;
    if (npcId !== AWUSAH_NPC_ID || (itemId !== KNIFE_ITEM_ID && itemId !== FLETCHING_KNIFE_ITEM_ID)) return;
    if (quest.getStage(player) < STAGE_MAYOR) return;
    event.handled = true;
    startTranscript(api, player, AWUSAH_NPC_ID, PAGE, "sole-split-using-a-knife-on-awusah-the-mayor");
  }

  function handleItemOnObject(event) {
    const { player, itemId, objectId } = event;
    if (useKeyOnAncestralDoor(event)) return;
    if (itemId === ROPE_ITEM_ID && objectId === ROOT_OBJECT_ID) {
      event.handled = true;
      if (!held(player, ROPE_ITEM_ID)) {
        player.sendMessage("You need a rope to climb down here.");
        return;
      }
      // Live keeps the rope: no inventory update follows the descent, and rsprox 231/03019
      // uses the same rope on the root three times with no packet in between.
      // One descent at a time: a second use during the lasso or the fade is ignored. Its click reset
      // the movement queue on arrival, so a step already under way is put back.
      const pending = ropeDescents.get(player);
      if (pending) {
        if (pending.walking && !pending.tile) walkToLasso(player, pending, pending.running);
        return;
      }
      if (inChat(player)) return; // opened on the way here
      // No line: none of the main game's descents has one (231/03019, 243/921893, 923126, 923469, 923860).
      approachRoot(player);
      return;
    }
    if (itemId === ROPE_ITEM_ID && objectId === CREVICE_OBJECT_ID) {
      event.handled = true;
      climbDownCrevice(player, event.object);
      return;
    }
    if (itemId === STATUETTE_ITEM_ID && PLINTH_OBJECT_IDS.has(objectId)) {
      event.handled = true;
      if (!questActive(player) || quest.getStage(player) < STAGE_STATUETTE) return;
      player.getInventory().deleteNumber(STATUETTE_ITEM_ID, 1);
      startTranscript(api, player, AWUSAH_NPC_ID, PAGE, "sole-split-using-the-statuette-on-the-plinth");
    }
  }

  /**
   * The rope descents under way: from the use until the move into the cave. Live holds the player
   * from the step on (busy 12393 set at 227/01788 tick 5028, sent here too); the lasso holds them in place.
   */
  const ropeDescents = new WeakMap();

  /** A walk, or a run that costs no energy and needs none (none of the four recordings drains any), whatever the player's own run setting. */
  function walkToLasso(player, descent, running) {
    descent.walking = true;
    descent.running = running;
    if (player.getLocation().equals(descent.lassoTile)) return;
    player.getMovementQueue().requestWalk(descent.lassoTile.clone(), running);
    player.getMovementQueue().setScriptedRun(running);
  }

  /** The scripted run outlives the walk until it is taken back. */
  const endScriptedRun = (player) => player.getMovementQueue().setScriptedRun?.(false);

  const tilesBetween = (a, b) => Math.max(Math.abs(a.getX() - b.getX()), Math.abs(a.getY() - b.getY()));

  /** From the use to the lasso: the scene's own walk (ROOT_LASSO_TILE). */
  function approachRoot(player) {
    const from = player.getLocation().clone(), serial = player.getTeleportSerial?.();
    const lassoTile = from.equals(ROOT_SOUTH_TILE) ? ROOT_SOUTH_LASSO_TILE : ROOT_LASSO_TILE;
    const lassoAt = Math.max(tilesBetween(from, ROOT_LASSO_TILE), 1) + 1;
    const descent = { lassoTile };
    ropeDescents.set(player, descent);
    player.getMovementQueue().reset();
    // A click made as the rope is used still acts, on the first tick: walking off, dropping the rope or casting a teleport ends it
    // (no public recording).
    const goesOn = () => !descent.left && player.getTeleportSerial?.() === serial && held(player, ROPE_ITEM_ID) && !died(player)
      && !player.isTeleportingReturn?.() && !inChat(player);
    // Two steps at most are left at the lasso, and run on that tick (090b2699 t3071).
    const arrives = () => player.getLocation().equals(lassoTile) || (tilesBetween(player.getLocation(), lassoTile) <= 2
      && player.getMovementQueue().getDestination?.()?.equals(lassoTile) === true);
    const step = (tick) => {
      if (ropeDescents.get(player) !== descent) return;
      if (!goesOn() || (tick === 1 && !player.getLocation().equals(from)) || (tick === lassoAt && !arrives())) return endRopeDescent(player, descent);
      if (tick === lassoAt) return playRopeDescent(player, descent);
      if (tick === 1) setBusy(player, descent, true);
      else descent.held = true;
      const running = tick === lassoAt - 1;
      if (tick === 1 || running) walkToLasso(player, descent, running);
      Scenes.later(player, 1, () => step(tick + 1));
    };
    Scenes.later(player, 1, () => step(1));
  }

  /** A click elsewhere on the first tick leaves the root; one with the rope on it again, or in the bag, does not by itself. */
  function handleRootInput({ player, packet }) {
    const descent = ropeDescents.get(player);
    if (!descent || descent.held || descent.tile) return;
    const target = packet?.type === "inventory_use_on" ? packet.target?.id : packet?.type === "item_on_object" ? packet.objectId : null;
    if (packet?.type !== "inventory_action" && target !== ROOT_OBJECT_ID) descent.left = true;
  }

  function setBusy(player, descent, busy) {
    if (Boolean(descent.busy) === busy) return;
    descent.busy = busy;
    player.getPacketSender().sendVarbit(api.core.CacheDefinitions.getVarbitId(BUSY_VARBIT), busy ? 1 : 0);
  }

  /** Clears the climb's exactmove, which stays set from the climb until the descent ends. */
  function clearClimb(player, descent) {
    if (!descent.climb) return;
    if (player.getForceMovement?.() === descent.climb) player.setForceMovement(null);
    descent.climb = null;
  }

  function endRopeDescent(player, descent) {
    if (ropeDescents.get(player) !== descent) return;
    ropeDescents.delete(player);
    endScriptedRun(player);
    if (descent.walking && !descent.still && !descent.left) player.getMovementQueue().reset(); // the scene's own walk ends with it
    setBusy(player, descent, false);
    clearClimb(player, descent);
    // Only the descent's own hold: a teleport under way keeps the player still itself.
    const queue = player.getMovementQueue();
    if (descent.still && queue.getBlockMovementGeneration?.() === descent.generation) queue.setBlockMovement(false);
  }

  /**
   * The climb's rope loc: there five ticks after each climb, whatever becomes of the descent. One loc stands on the
   * tile, so a climb within another's five ticks keeps it up until the later climb's five are over.
   */
  const climbRope = { object: null, holders: 0 };
  function showClimbRope() {
    const rope = new GameObject(api.core.CacheDefinitions.getLocId(ROPE_CLIMB_LOC), ROPE_CLIMB_LOC_TILE.clone(), 10,
      ROPE_CLIMB_LOC_ROTATION, null);
    ObjectManager.register(rope, true);
    climbRope.object = rope;
    climbRope.holders++;
    api.core.TaskManager.submit(new api.core.CountdownTask(rope, ROPE_CLIMB_LOC_TICKS, () => {
      if (--climbRope.holders > 0) return;
      ObjectManager.deregister(climbRope.object, true);
      climbRope.object = null;
    }));
  }

  /** A teleport or a death on the way: the player stays where that leaves them, with the screen and the camera their own again. */
  function breakOffDescent(player, descent) {
    const climbed = Boolean(descent.climb);
    endRopeDescent(player, descent);
    if (climbed) player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
    Scenes.closeFade(player);
    player.getPacketSender().sendCameraReset();
  }

  /** Nobody can walk off the climb's tile: one left on it, by another chat or a logout, is put back where the rope was thrown. */
  function leaveClimbTile(player) {
    if (player.getLocation().equals(ROPE_CLIMB_TILE)) player.moveTo(ROOT_LASSO_TILE.clone());
  }

  function holdStill(player, descent) {
    const queue = player.getMovementQueue();
    endScriptedRun(player);
    queue.reset().setBlockMovement(true);
    descent.still = true;
    descent.generation = queue.getBlockMovementGeneration?.();
  }

  /** Capture 1788: lasso, descent camera, climb, fade, teleport to (3349,9536), reset and theme. */
  function playRopeDescent(player, descent) {
    if (player.getLocation().equals(descent.lassoTile)) holdStill(player, descent); // else the last steps come first
    player.performAnimation(new Animation(api.core.CacheDefinitions.getSeqId(ROPE_LASSO_SEQ), ROPE_LASSO_DELAY_CYCLES));
    Scenes.camera(player, [3368, 3134, 1175], [3372, 3130, 25], { rate: 1, rate2: 200 });
    player.getPacketSender().sendSound(ROPE_LASSO_SYNTH, 1, ROPE_LASSO_DELAY_CYCLES);
    descent.tile = descent.lassoTile;
    // Still there: a teleport during the descent leaves the player where they went, nothing half-open.
    const stillAtRoot = () => {
      if (ropeDescents.get(player) !== descent) return false;
      const there = player.getLocation().equals(descent.tile);
      if (there && !inChat(player)) return true;
      breakOffDescent(player, descent);
      if (there) leaveClimbTile(player);
      return false;
    };
    const climbAt = ROPE_CLIMB_DELAY_TICKS;
    const fadeAt = climbAt + ROPE_FADE_DELAY_TICKS;
    const caveAt = fadeAt + ROPE_CAVE_DELAY_TICKS;
    // Checked every tick, so a teleport mid-descent closes the fade and the camera at once, not at the next step.
    let ticks = 0;
    const step = () => {
      ticks++;
      if (!stillAtRoot()) return;
      if (!descent.still) holdStill(player, descent);
      if (ticks === climbAt) climb(player, descent);
      else if (ticks === fadeAt) {
        // Live advances the quest here, the key already grabbed, just before the fade (227/01788 tick 5036: elidquest
        // 20 to 25). Only from 20: a descent before the ballad, or after 25, leaves the stage alone.
        if (quest.getStage(player) === STAGE_BALLAD) quest.setStage(player, STAGE_KEY);
        Scenes.fade(player, true);
      }
      else if (ticks === caveAt) {
        endRopeDescent(player, descent);
        player.moveTo(DUNGEON_ENTRY_TILE);
        player.getPacketSender().sendCameraReset().sendSong(462);
        Scenes.fade(player, false);
        Scenes.later(player, 2, () => Scenes.closeFade(player));
        return;
      }
      Scenes.later(player, 1, step);
    };
    Scenes.later(player, 1, step);
  }

  /**
   * The climb (01788 5033): moved to 3371,3132 with the exactmove up the rope. The exactmove stays set until the
   * descent ends, so the client is not walked from its end (3371,3131) to the tile under the player.
   */
  function climb(player, descent) {
    const { dy, startCycles, endCycles, direction } = ROPE_CLIMB_EXACTMOVE;
    const climbSeq = api.core.CacheDefinitions.getSeqId(ROPE_CLIMB_SEQ);
    descent.climb = new api.core.ForceMovement(descent.lassoTile.clone(), new Location(0, dy, 0), startCycles, endCycles,
      direction, climbSeq);
    descent.tile = ROPE_CLIMB_TILE;
    player.moveTo(ROPE_CLIMB_TILE.clone());
    player.setForceMovement(descent.climb);
    player.performAnimation(new Animation(climbSeq));
    showClimbRope();
    const sender = player.getPacketSender();
    sender.sendSound(ROPE_CLIMB_SYNTH, 1, 0);
    sender.sendSound(ROPE_CLIMB_SYNTH, 1, 0);
  }

  /** Logout/death during the rope fade: cancel pending ticks and leave no half-open transition. */
  function handleTransitionInterrupted({ player } = {}) {
    if (!player) return;
    const descent = ropeDescents.get(player);
    if (descent) {
      endScriptedRun(player);
      setBusy(player, descent, false);
      clearClimb(player, descent);
    }
    ropeDescents.delete(player);
    shotAtTarget.delete(player); // Scenes.cancel drops its timer too
    Scenes.cancel(player);
    Scenes.closeFade(player);
    Scenes.controls(player, false);
    player.getPacketSender?.().sendCameraReset?.();
  }

  // The genie's lamp on his table: neither a Take nor a spell gets it, he objects in his own words (rsprox 232/03199 ticks
  // 9215-9217 and 9303, 243/930110 ticks 2884-2887 and 2929).
  const LAMP_ITEM_ID = 6796;
  const LAMP_TILE = { x: 3369, y: 9317, z: 0 };
  const isGenieLamp = (groundItem) => {
    const at = groundItem?.getPosition?.();
    return groundItem?.isStaticSpawn?.() === true && groundItem.getItem().getId() === LAMP_ITEM_ID && Boolean(at)
      && at.getX() === LAMP_TILE.x && at.getY() === LAMP_TILE.y && at.getZ() === LAMP_TILE.z;
  };
  function refuseLampPickup(event) {
    if (event.handled || !isGenieLamp(event.groundItem)) return;
    event.handled = true;
    startTranscript(api, event.player, GENIE_NPC_ID, "Genie (Spirits of the Elid)", "attempting-to-take-the-lamp-on-his-table");
  }
  function refuseLampTelegrab(request) {
    if (request.allow === false || !isGenieLamp(request.groundItem)) return;
    request.allow = false;
    startTranscript(api, request.player, GENIE_NPC_ID, "Genie (Spirits of the Elid)", "attempting-to-cast-any-spell-while-in-the-crevice");
  }

  function handleGroundItemPickup(event) {
    const { player, groundItemId } = event;
    if (groundItemId !== ANCESTRAL_KEY_ITEM_ID || event.source === "telegrab") return;
    // The key sits in the shrine's alcove: OSRS requires Telekinetic Grab.
    event.handled = true;
    player.sendMessage("You can't reach that from here.");
  }

  // ==========================================================================
  // Cupboards
  // ==========================================================================

  const CUPBOARD_EMPTY = "You search the cupboard but find nothing."; // rsprox.net 333 and 3018 (docs/loc-teleports.md)

  function searchCupboard(event) {
    const { player, objectId } = event;
    if (!CUPBOARD_SEARCH_IDS.has(objectId)) return false;
    event.handled = true;
    if (!sameTile(event.location, CUPBOARD_WITH_ROBES_TILE)) {
      player.sendMessage(CUPBOARD_EMPTY);
      return true;
    }
    const missing = missingRobes(player);
    if (missing.length === 0 || quest.getStage(player) < STAGE_STARTED) {
      player.sendMessage(CUPBOARD_EMPTY);
      return true;
    }
    // Only what is missing: with the torn top in the bag a search gives the bottoms alone (79a10e32 t3402). With no room a
    // piece falls at the player's feet, and the next search finds another (6c40d2b0 t1379, t1392).
    startTranscript(api, player, SHIRATTI_NPC_ID, PAGE, "starting-off-searching-the-north-western-cupboard",
      (steps) => steps.filter((step) => missing.some((piece) => piece.stepId === step.id)));
    return true;
  }

  // ==========================================================================
  // Doors (the shared Doors plugin exposes door:toggle first)
  // ==========================================================================

  /** Tiles from `tile` to the loc's footprint, Chebyshev (0 on it). */
  function distanceToFootprint(tile, object, definition) {
    const x = object.getLocation().getX();
    const y = object.getLocation().getY();
    const width = Math.max(1, definition.getSizeX());
    const length = Math.max(1, definition.getSizeY());
    const dx = Math.max(x - tile.x, 0, tile.x - (x + width - 1));
    const dy = Math.max(y - tile.y, 0, tile.y - (y + length - 1));
    return Math.max(dx, dy);
  }

  /** The east bank is two to three tiles from the root and cannot step closer: answered on the player's own tile. */
  function handleObjectRoute(event) {
    const { player, objectId, sourceLocation, object, definition } = event;
    if (objectId !== ROOT_OBJECT_ID || !sourceLocation || !object || !definition) return;
    const distance = distanceToFootprint(sourceLocation, object, definition);
    const { x, y } = sourceLocation;
    const inColumn = x === ROOT_USE_COLUMN.x && y >= ROOT_USE_COLUMN.fromY && y <= ROOT_USE_COLUMN.toY;
    if (inColumn || (distance >= 2 && distance <= ROOT_ROPE_USE_RANGE)) event.destination = { ...sourceLocation };
    else if (distance > ROOT_ROPE_USE_RANGE) event.destination = { ...ROOT_APPROACH_TILE };
  }

  /** Who may walk through each door; Doors.plugin.js then opens it, walks them across and shuts it (rsprox 3bcd4d93). */
  const DOOR_GATES = new Map([
    ...[...ANCESTRAL_DOOR_IDS].map((id) => [id, mayPassAncestralDoor]),
    ...[...LAKE_DOOR_IDS].map((id) => [id, mayPassLakeDoor]),
    ...ROOMS.map((room) => [room.doorId, (player) => mayPassGolemDoor(player, room)]),
    [CREVICE_DOOR_ID, mayPassCreviceDoor],
  ]);

  function handleDoorToggle(event) {
    const mayPass = DOOR_GATES.get(event.objectId);
    if (mayPass && !mayPass(event.player)) event.handled = true;
  }

  /** The key used on the ancestral door opens it as a click does (3bcd4d93 t1010-1012). */
  function useKeyOnAncestralDoor(event) {
    if (event.itemId !== ANCESTRAL_KEY_ITEM_ID || !ANCESTRAL_DOOR_IDS.has(event.objectId)) return false;
    event.handled = true;
    if (mayPassAncestralDoor(event.player)) {
      api.emitCustomEvent("door:open", { player: event.player, object: event.object, handled: false });
    }
    return true;
  }

  /** Going in is the Desert Diary's visit, before any talk (rsprox 227/1788 tick 5434; 3bcd4d93 t1669). */
  function mayPassCreviceDoor(player) {
    if (player.getLocation().getY() < CREVICE_DOOR_NORTH_Y) {
      api.emitCustomEvent("diary:task", { player, diary: "desert", task: "visit-the-genie" });
    }
    return true;
  }

  function mayPassLakeDoor(player) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_CHANNELS) return true;
    if (!allChannelsClear(player)) {
      player.sendMessage("The door is locked.");
      return false;
    }
    quest.setStage(player, STAGE_CHANNELS);
    return true;
  }

  function mayPassAncestralDoor(player) {
    if (player.getLocation().getY() >= ANCESTRAL_DOOR_NORTH_Y) return true;
    if (!hasKey(api, player, ANCESTRAL_KEY_ITEM_ID)) {
      player.sendMessage("The door appears to be locked."); // rsprox.net 3023 t308
      return false;
    }
    if (!wearingRobes(player) || (!quest.isComplete(player) && !held(player, BALLAD_ITEM_ID))) {
      startTranscript(
        api,
        player,
        AWUSAH_NPC_ID,
        PAGE,
        "the-waterfall-attempting-to-open-the-door-without-the-robes-of-elidinis-equipped"
      );
      return false;
    }
    player.sendMessage("You use your ancestral key to unlock the doors.");
    if (quest.getStage(player) < STAGE_DUNGEON) quest.setStage(player, STAGE_DUNGEON);
    return true;
  }

  function golemOf(player, room) {
    for (const [npc, fight] of golems) if (fight.player === player && fight.room === room && !fight.dying) return npc;
    return null;
  }

  /** The golem each player's hint arrow is on. */
  const pointedAt = new WeakMap();

  function hint(player, npc) {
    const sender = player.getPacketSender();
    if (npc) pointedAt.set(player, npc);
    else pointedAt.delete(player);
    sender.sendVarbit(api.core.CacheDefinitions.getVarbitId(HINT_VARBIT), npc ? HINT_NPC : 0);
    if (npc) sender.sendEntityHint(npc);
    else sender.sendEntityHintRemoval(false);
  }

  /** Takes a golem out of the world, and its arrow with it: on to another of the player's that still stands, if there is one. */
  function dismissGolem(npc) {
    const fight = golems.get(npc);
    if (!fight) return;
    golems.delete(npc);
    if (npc.isRegistered?.() !== false) api.removeNpc(npc);
    if (pointedAt.get(fight.player) !== npc || fight.player.isRegistered?.() === false) return;
    const [other] = [...golems].find(([, entry]) => entry.player === fight.player && !entry.dying) ?? [null];
    hint(fight.player, other);
  }

  function dismissGolems({ player }) {
    for (const [npc, fight] of [...golems]) if (fight.player === player) dismissGolem(npc);
  }

  function mayPassGolemDoor(player, room) {
    if (hasBit(player, room.golemBit) || quest.getStage(player) >= STAGE_CHANNELS) return true;
    if (room.isInside(player.getLocation())) return true;
    summonGolem(player, room);
    return false;
  }

  /**
   * The guardian steps in: its warning overhead, a puff and the hint arrow on one tick, and it goes for the player (3bcd4d93
   * t1027, t1111, t1191). A dying one counts for nothing: another comes (Wiki, Spirits of the Elid).
   */
  function summonGolem(player, room) {
    const standing = golemOf(player, room);
    if (standing) {
      standing.forceChat(GOLEM_WARNING);
      standing.getCombat().attack(player);
      return;
    }
    const [x, y] = room.spawns[Math.floor(Math.random() * room.spawns.length)];
    const npc = api.spawnNpc({ id: room.golemNpcId, x, y, z: 0, wanderRadius: 0, owner: player, ownerOnly: true });
    if (!npc) return;
    golems.set(npc, { player, room, dying: false });
    npc.forceChat(GOLEM_WARNING);
    player.getPacketSender().sendGraphic(new Graphic(GOLEM_SPOTANIM), new Location(x, y, 0));
    hint(player, npc);
    npc.getCombat().attack(player);
    Scenes.later(npc, 1, () => watchGolem(npc));
  }

  /** Each tick a golem stands: it goes when its player has left the corridor (a teleport, a death), or is gone itself. */
  function watchGolem(npc) {
    const fight = golems.get(npc);
    if (!fight || fight.dying) return;
    const at = fight.player.getLocation(), from = npc.getLocation();
    const near = Math.max(Math.abs(at.getX() - from.getX()), Math.abs(at.getY() - from.getY())) <= GOLEM_LEASH
      && at.getZ() === from.getZ() && !fight.player.getPrivateArea?.();
    if (npc.isRegistered?.() === false || (!near && npc.getHitpoints() > 0)) return dismissGolem(npc);
    Scenes.later(npc, 1, () => watchGolem(npc));
  }

  // ==========================================================================
  // Water channels
  // ==========================================================================

  const CHANNEL_LEVEL = 37;
  const CHANNEL_XP = 17.5;
  const WATER_SOUND = 1260;
  const WHIRR_TICKS = 3;
  /** Nobody is held whose arrow lands after they have left the room by a teleport. */
  const CHANNEL_REACH = 8;
  const SPIKES_ANIMATION = 832; // human_pickuptable
  const SPIKES_SOUND = 2581;
  const ROCKS_SOUND = 1257;
  /** The pick swings on these ticks of the work, its message on the second (rsprox 090b2699 t3497-3502, 3b14d17c t8232-8239). */
  const PICK_SWING_TICKS = new Set([0, 1, 2, 5]);
  /** The rocks give way 5 to 7 ticks in: 6, 5 and 7 in the three recordings, taken as even chances. */
  const ROCKS_MIN_TICKS = 5, ROCKS_TICK_CHOICES = 3;
  /** A shot at the target counts six ticks on; it has 1 Hitpoint, worth the usual 4 Ranged experience at once. */
  const TARGET_DOWN_TICKS = 6;
  const TARGET_HIT_XP = 4;
  /** Beside it the usual 4/3 Hitpoints a damage (3bcd4d93 t1251, 090b2699 t3278, 3b14d17c t8535). */
  const TARGET_HITPOINTS_XP = TARGET_HIT_XP / 3;
  /** A spell's damage pays the usual 2 Magic a damage beside its base experience. */
  const TARGET_SPELL_XP = 2;

  /** player -> what they are doing at a channel; dropped by a click elsewhere, a step, a teleport, a death or a logout. */
  const channelWork = new WeakMap();

  function stopChannelWork({ player } = {}) {
    if (!player) return;
    // The pick swings on until it is told to stop; a death and a teleport have their own animation.
    if (channelWork.get(player)?.swinging && player.isRegistered?.() !== false && !died(player) && !player.isTeleportingReturn?.()) {
      player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
    }
    channelWork.delete(player);
    ownLevelUps.delete(player);
    release(player);
  }

  /**
   * Players live holds at a channel until the machinery: from the block's line at the spikes, a tick after the water at the rocks,
   * from the water at the target (busy 12393: 3bcd4d93 t1092-1096, t1172-1174, t1257-1260). Their clicks are dropped (t1094-1096: a weapon wielded only on t1097).
   */
  const heldAtChannel = new WeakMap();

  function hold(player) {
    if (heldAtChannel.has(player) || player.isTeleportingReturn?.()) return; // a teleport on its way has its own hold
    const queue = player.getMovementQueue();
    queue.reset().setBlockMovement(true);
    heldAtChannel.set(player, { at: player.getLocation().clone(), generation: queue.getBlockMovementGeneration?.() });
    player.getPacketSender().sendVarbit(api.core.CacheDefinitions.getVarbitId(BUSY_VARBIT), 1);
  }

  function release(player) {
    const held = heldAtChannel.get(player);
    if (!held) return;
    heldAtChannel.delete(player);
    const queue = player.getMovementQueue();
    if (queue.getBlockMovementGeneration?.() === held.generation) queue.setBlockMovement(false);
    player.getPacketSender().sendVarbit(api.core.CacheDefinitions.getVarbitId(BUSY_VARBIT), 0);
  }

  /** A click while held does nothing (holdSceneClicks); one before that ends the work. */
  function handleChannelInput(event) {
    if (!heldAtChannel.has(event.player)) stopChannelWork(event);
  }

  /** Runs `step(tick)` from now, each tick, until it answers true or the player is no longer at it: moved, dead or casting a teleport. */
  function workAtChannel(player, step) {
    const work = { at: player.getLocation().clone() };
    channelWork.set(player, work);
    const run = (tick) => {
      if (channelWork.get(player) !== work) return;
      if (player.getHitpoints() <= 0 || player.isTeleportingReturn?.() || !player.getLocation().equals(work.at)
        || inAnotherChat(player)) return stopChannelWork({ player });
      if (step(tick, work)) return channelWork.delete(player);
      Scenes.later(player, 1, () => run(tick + 1));
    };
    run(0);
  }

  /** The water runs: the line, the bit, the sound and the experience on one tick, the machinery three ticks on. */
  function floodChannel(player, room, message = null) {
    if (!ownLevelUps.has(player)) ownLevelUps.set(player, {}); // a click has dropped the arrow's
    if (message) player.sendMessage(message);
    player.sendMessage("The water flows into the hole.");
    setBit(player, room.channelBit);
    player.getPacketSender().sendSound(WATER_SOUND, 1, 0);
    award(player, room.skill, CHANNEL_XP);
    const at = player.getLocation().clone();
    const besideChannel = room.isInside(at) && at.getZ() === 0
      && room.channelTiles.some((tile) => Math.max(Math.abs(tile.getX() - at.getX()), Math.abs(tile.getY() - at.getY())) <= CHANNEL_REACH);
    const wait = (left) => {
      if (died(player) || inAnotherChat(player)) return stopChannelWork({ player }); // the machinery is not for the dying
      // Moved off by a teleport: let go at once.
      if (!player.getLocation().equals(at)) release(player);
      else if (besideChannel && left === WHIRR_TICKS - (room.busyAfterWater ?? 0)) hold(player);
      if (left > 0) return Scenes.later(player, 1, () => wait(left - 1));
      stopChannelWork({ player });
      player.sendMessage("You hear the whirr of machinery.");
    };
    wait(WHIRR_TICKS);
  }

  /** The spiked block of the southern room (3bcd4d93 t1092-1096). */
  function pickSpikes(player, room) {
    workAtChannel(player, (tick) => {
      if (tick >= 1 && !skilledFor(player, room)) {
        stopChannelWork({ player });
        return true;
      }
      if (tick === 1) {
        hold(player);
        player.sendMessage("You use your Thieving skills to remove the block without triggering the spikes.");
        player.performAnimation(new Animation(SPIKES_ANIMATION, 10));
        player.getPacketSender().sendSound(SPIKES_SOUND, 1, 20);
      }
      if (tick < 2) return false;
      floodChannel(player, room);
      return true;
    });
  }

  /** The rocks of the eastern room. */
  function mineRocks(player, room) {
    const pickaxe = mining.findBestPickaxe(player);
    if (!pickaxe) {
      player.sendMessage("You need a pickaxe to clear this channel.");
      return;
    }
    const { ChatType } = api.core;
    const done = ROCKS_MIN_TICKS + Math.floor(Math.random() * ROCKS_TICK_CHOICES);
    workAtChannel(player, (tick, work) => {
      if (tick === 1) player.getPacketSender().sendTypedMessage(ChatType.SPAM, "You swing your pick at the rock.");
      if (tick < done) {
        if (!PICK_SWING_TICKS.has(tick)) return false;
        player.performAnimation(pickaxe.animation);
        work.swinging = true;
        return false;
      }
      if (!skilledFor(player, room)) {
        stopChannelWork({ player });
        return true;
      }
      player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
      if (!mining.findBestPickaxe(player)) return true; // given up meanwhile
      player.getPacketSender().sendSound(ROCKS_SOUND, 1, 0);
      floodChannel(player, room, "You manage to clear the channel of rocks.");
      return true;
    });
  }

  /** Asked as the work starts and again as it takes effect: a boost can run out in between. */
  function skilledFor(player, room) {
    if (player.getSkillManager().getCurrentLevel(room.skill) >= CHANNEL_LEVEL) return true;
    player.sendMessage(`You need a ${room.skillName} level of at least ${CHANNEL_LEVEL} to clear this channel.`);
    return false;
  }

  function mayClearChannel(player, room) {
    return !hasBit(player, room.channelBit) && hasBit(player, room.golemBit) && skilledFor(player, room);
  }

  function handleChannelClear(event) {
    const { player, objectId, location } = event;
    const room = ROOMS.find(
      (candidate) =>
        candidate.channelObjectId === objectId &&
        candidate.channelTiles.some((tile) => sameTile(location, tile))
    );
    if (!room) return false;
    event.handled = true;
    if (channelWork.has(player) || inChat(player) || !mayClearChannel(player, room)) return true;
    ownLevelUps.set(player, {});
    room.work(player, room);
    return true;
  }

  /** The target is shot across the channel; the default walk-to range 1 never reaches it. */
  function handleRangingTargetRoute(event) {
    if (event.clickType === 0) return;
    const room = ROOMS.find((candidate) => candidate.channelNpcIds?.has(event.npcId));
    if (!room) return;
    event.range = 10;
  }

  /** Players whose shot at the target is in the air. */
  const shotAtTarget = new WeakMap();

  /** The northern room is cleared by shooting the ranging target, not an object. */
  function handleRangingTarget(event) {
    const { player, npcId, npc, clickType } = event;
    const room = ROOMS.find(
      (candidate) => candidate.channelNpcIds?.has(npcId)
    );
    if (!room) return false;
    const action = npc?.getCurrentDefinition?.(player)?.getActions?.()[clickType - 1];
    if (String(action ?? "").toLowerCase() !== "shoot") return false;
    if (!questActive(player) ||
        quest.getStage(player) < STAGE_DUNGEON ||
        quest.getStage(player) >= STAGE_CHANNELS) {
      return false;
    }
    const owner = npc?.getOwner?.();
    if (owner && owner !== player) return false;
    const rangedWeapon = RangedWeapon.getFor(player);
    if (!rangedWeapon) {
      player.sendMessage("You need a ranged weapon to shoot the target.");
      return false;
    }
    player.getCombat().setRangedWeapon(rangedWeapon);
    player.getCombat().setAmmunition(Ammunition.getFor(player));
    const method = new RangedCombatMethod();
    // One arrow is enough, even for a dark bow (RangedCombatMethod.arrowsPerShot).
    if (!CombatFactory.checkAmmo(player, 1, true)) return false;
    if (!CombatRange.canReach(player, method, npc)) {
      player.sendMessage("You can't reach the target.");
      return false;
    }
    event.handled = true;
    if (shotAtTarget.has(player) || inChat(player) || !mayClearChannel(player, room)) return true;
    method.start(player, npc);
    method.finished(player, npc); // pays for the arrow, which drops under the target
    ownLevelUps.set(player, {});
    award(player, Skill.HITPOINTS, TARGET_HITPOINTS_XP);
    award(player, Skill.RANGED, TARGET_HIT_XP);
    bringTargetDown(player, room);
    return true;
  }

  /**
   * Wiki: the target is attacked "with Ranged or Magic", the attack must do damage, and the channel needs 37 Ranged
   * even then. A combat spell that can do damage is one hit on it. Ours, as no recording casts one: it always hits, and
   * the target is down after the arrow's six ticks. Crumble Undead is refused: the target is not undead.
   */
  function handleTargetSpell(event) {
    const { player, npc, npcId, spell } = event;
    const room = ROOMS.find((candidate) => candidate.channelNpcIds?.has(npcId));
    if (!room || !questActive(player) || quest.getStage(player) < STAGE_DUNGEON || quest.getStage(player) >= STAGE_CHANNELS) return;
    if (!(CombatSpells.getCombatSpell(event.spellId)?.maximumHit() > 0)) return;
    event.handled = true;
    if (shotAtTarget.has(player) || inChat(player)) return;
    if (CombatSpells.getCombatSpell(event.spellId) === CombatSpells.CRUMBLE_UNDEAD) {
      player.sendMessage("This spell only affects skeletons, zombies, ghosts and shades."); // Wiki: Crumble Undead
      return;
    }
    if (!mayClearChannel(player, room) || !payForSpell(event)) return;
    const delay = spell.castProjectile(player, npc)?.getTiming().endCycleOffset ?? 0;
    const graphic = spell.endGraphic(), sound = MagicCombatMethod.impactSoundFor(spell), at = npc.getLocation();
    if (graphic) npc.performGraphic(graphic.withDelay(delay));
    if (sound) {
      Sounds.playAreaSound({
        soundId: sound.getId(), source: npc, x: at.getX(), y: at.getY(), level: at.getZ(), delay: delay + sound.getDelay(),
        radius: MagicCombatMethod.IMPACT_SOUND_RADIUS,
      });
    }
    award(player, Skill.HITPOINTS, TARGET_HITPOINTS_XP);
    award(player, Skill.MAGIC, TARGET_SPELL_XP);
    bringTargetDown(player, room);
  }

  /** Takes the runes, which pays the spell's base experience: a level-up from that is the shot's own box, not another chat. */
  function payForSpell({ player, consumeRunes }) {
    const owner = { awarding: true };
    ownLevelUps.set(player, owner);
    let paid = false;
    player.getPacketSender().withChatboxOwner(owner, () => { paid = consumeRunes(); });
    owner.awarding = false;
    if (!paid) ownLevelUps.delete(player);
    return paid;
  }

  /** The arrow or spell is on its way: the target is down six ticks on. */
  function bringTargetDown(player, room) {
    const shot = {};
    shotAtTarget.set(player, shot);
    const fly = (left) => Scenes.later(player, 1, () => {
      if (shotAtTarget.get(player) !== shot) return;
      if (inAnotherChat(player)) {
        shotAtTarget.delete(player);
        ownLevelUps.delete(player);
        return;
      }
      if (left > 1) return fly(left - 1);
      shotAtTarget.delete(player);
      if (questActive(player) && !hasBit(player, room.channelBit) && skilledFor(player, room)) floodChannel(player, room, "You manage to shoot down the target.");
      else ownLevelUps.delete(player);
    });
    fly(TARGET_DOWN_TICKS);
  }

  /** The killing blow lands seven ticks before onPlayerDeath; the arrow takes six and the rope's scenes are as short: all end here. */
  function handleDeathBegan({ player }) {
    const descent = ropeDescents.get(player);
    if (descent) breakOffDescent(player, descent);
    shotAtTarget.delete(player);
    stopChannelWork({ player });
  }

  // ==========================================================================
  // Crevice, dungeon exit and the statuette
  // ==========================================================================

  /** What is left of the quest goes with it: the statuette, the soles and the ballad (3bcd4d93 t1816), banked statuettes too (Wiki). */
  function takeQuestItems(player) {
    const inventory = player.getInventory();
    for (const id of [STATUETTE_ITEM_ID, SOLE_ITEM_ID, BALLAD_ITEM_ID]) {
      const amount = inventory.getAmount(id);
      if (amount > 0) inventory.deleteNumber(id, amount);
    }
    for (const bank of player.getBanks?.() ?? []) {
      const amount = bank?.getAmount(STATUETTE_ITEM_ID) ?? 0;
      if (amount > 0) bank.deleteNumber(STATUETTE_ITEM_ID, amount);
    }
  }

  const CREVICE_FLOOR_TILE = new Location(3374, 9305, 0);
  const CREVICE_WARNING = 17; // cws_warning_17, "Elid Genie Cave" (570)

  /**
   * Down on the player's own rope, from a click or the rope used on the crevice: it hangs there until they climb back up. Without
   * a light the warning screen comes first (rsprox.net 3199 t10383-10386).
   */
  function climbDownCrevice(player, object) {
    if (!held(player, ROPE_ITEM_ID)) {
      const { DialogueChainBuilder, StatementDialogue } = api.core;
      player.getDialogueManager().startDialogues(new DialogueChainBuilder()
        .add(new StatementDialogue(0, "That looks too steep to safely climb down with just your bare hands.")));
      return;
    }
    const mayLand = aboard(player);
    const descend = () => descendOnRope(player, object, mayLand);
    if (!darkness.hasLightSource(player)) {
      const warning = { player, warning: CREVICE_WARNING, proceed: descend };
      api.emitCustomEvent("warning-screen:show", warning);
      if (warning.handled) return;
    }
    descend();
  }

  /** The box, and the player lands as they continue it (3bcd4d93 t1654-1659, 090b2699 t3826-3830, 3b14d17c t8855-8861, 79a10e32 t4321-4326). */
  function descendOnRope(player, object, mayLand) {
    // Asked again after the warning screen, and as the box is continued: they may have left, died or dropped the rope.
    const ready = () => mayLand() && held(player, ROPE_ITEM_ID);
    if (!ready()) return;
    const { ActionDialogue, DialogueChainBuilder, StatementDialogue } = api.core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder()
      .add(new StatementDialogue(0, "You climb down the rope."))
      .add(new ActionDialogue(1, { execute: () => {
        // An action leaves the box before it up; live closes it as the player lands (3bcd4d93 t1659).
        player.getDialogueManager().reset();
        player.getPacketSender().sendInterfaceRemoval();
        if (!ready()) return;
        player.moveTo(CREVICE_FLOOR_TILE.clone());
        if (!player.getLocation().equals(CREVICE_FLOOR_TILE)) return;
        const at = object.getLocation();
        api.emitCustomEvent("loc-teleports:arrived", { player, objectId: CREVICE_OBJECT_ID, location: { x: at.getX(), y: at.getY(), z: at.getZ() } });
      } })));
  }

  /** The rope leaves the bag as the player lands (3bcd4d93 t1659) and is back in it at the top (t1771). LocTeleports plays the climb up. */
  function handleRopeClimbed({ player, objectId }) {
    if (objectId === CREVICE_OBJECT_ID && held(player, ROPE_ITEM_ID)) {
      player.getInventory().deleteNumber(ROPE_ITEM_ID, 1);
      setBit(player, BIT_CREVICE_ROPED);
    } else if (objectId === CREVICE_ROPE_OBJECT_ID && hasBit(player, BIT_CREVICE_ROPED)) {
      clearBit(player, BIT_CREVICE_ROPED);
      giveReward(player, ROPE_ITEM_ID);
    }
  }

  function handleObjectInteraction(event) {
    const { player, objectId, clickType } = event;
    const option = String(event.definition?.getActions?.()?.[clickType - 1] ?? "").toLowerCase();
    if (ROOMS.some((room) => room.channelObjectId === objectId) && option === "clear") {
      handleChannelClear(event);
      return;
    }
    if (objectId === CREVICE_OBJECT_ID && option === "climb-down") {
      event.handled = true;
      climbDownCrevice(player, event.object);
      return;
    }
    if (objectId === CAVE_EXIT_OBJECT_ID && option === "leave") {
      event.handled = true;
      player.moveTo(WATERFALL_SURFACE_TILE);
      return;
    }
    if (STATUETTE_OBJECT_IDS.has(objectId) && option === "pray-at") {
      event.handled = true;
      prayAtStatuette(player);
    }
  }

  const STATUETTE_HITPOINTS_BOOST = 7;

  function prayAtStatuette(player) {
    const { ChatType, CombatSpecial, Sound, Sounds, WorldDefinition } = api.core;
    const skills = player.getSkillManager();
    const sender = player.getPacketSender();
    const prayerBefore = skills.getCurrentLevel(Skill.PRAYER);
    const invigorated = player.getSpecialPercentage() < 100 || player.getRunEnergy() < 100;
    // Messages, animation and sound as rsprox recordings 333 (rev 230), 1023 (rev 235) and 1788 (rev 227) send them;
    // the animation and sound play only when Prayer is recharged.
    if (prayerBefore < skills.getMaxLevel(Skill.PRAYER)) {
      player.performAnimation(new Animation(645));
      Sounds.sendSound(player, Sound.PRAYER_RECHARGE);
      skills.setCurrentLevels(Skill.PRAYER, skills.getMaxLevel(Skill.PRAYER));
      skills.updateSkill(Skill.PRAYER);
      player.setPrayerPointDrain(0); // as other altars (Altars.plugin.js); inferred, not recorded here
      sender.sendTypedMessage(ChatType.SPAM, "You recharge your prayer points.");
    } else {
      player.sendMessage("You already have full prayer points.");
    }
    // The diary's and then the league's task lines come straight after the Prayer line (rsprox 1788 t5542).
    // The Desert Diary's "Pray at the Elidinis statuette in Nardah" needs a prayer to restore (Wiki).
    if (prayerBefore < skills.getMaxLevel(Skill.PRAYER)) {
      api.emitCustomEvent("diary:task", { player, diary: "desert", task: "pray-at-the-elidinis-statuette-in-nardah" });
    }
    api.emitCustomEvent("spirits-of-the-elid:statuette-prayed", { player });
    // Wiki: Hitpoints restored with a +7 boost (a higher boost is kept), but not on a PvP world (15 May 2014).
    const healing = { player, allowed: true };
    api.emitCustomEvent("npc-healing:allowed", healing); // nor for a Deadman character (same page)
    if (healing.allowed && !WorldDefinition.hasGlobalWorldTag("pvp")) {
      const boosted = skills.getMaxLevel(Skill.HITPOINTS) + STATUETTE_HITPOINTS_BOOST;
      skills.setCurrentLevels(Skill.HITPOINTS, Math.max(skills.getCurrentLevel(Skill.HITPOINTS), boosted));
      skills.updateSkill(Skill.HITPOINTS);
      sender.sendTypedMessage(ChatType.SPAM, "You feel much healthier after praying in the shrine.");
    }
    // Wiki: special attack and run energy restored, poison, venom and bleed cured. A new special attack
    // restore replaces any pending one (RestoreSpecialAttackTask).
    player.setSpecialActivated?.(false);
    player.setRecoveringSpecialAttack?.(false);
    player.setSpecialPercentage(100);
    player.getSpecialAttackRestore?.().stop?.();
    CombatSpecial.updateBar(player);
    player.setRunEnergy(100);
    sender.sendRunEnergy();
    player.setPoisonDamage(0);
    player.setVenomed(false);
    api.emitCustomEvent("combat:clear-bleed", { target: player });
    if (invigorated) sender.sendTypedMessage(ChatType.SPAM, "You feel invigorated.");
  }

  // ==========================================================================
  // Golem deaths
  // ==========================================================================

  /** Only the matching melee style can hurt a guardian golem (Wiki). */
  function golemImmune(event) {
    const player = event.attacker?.isPlayer?.() ? event.attacker.getAsPlayer() : null;
    const style = event.combatType === CombatType.MELEE ? player?.getFightType?.()?.getBonusType?.() : null;
    if (style !== GOLEM_WEAKNESS.get(event.npc.getId()).style) event.immune = true;
  }

  /** The hint, as a melee hit that would have hurt lands. */
  function handleGolemHit({ npc, hit }) {
    const weakness = GOLEM_WEAKNESS.get(npc?.getId?.());
    if (!weakness || hit.getCombatType?.() !== CombatType.MELEE || !(hit.getBlockedDamage?.() > 0)) return;
    const attacker = hit.getAttacker?.();
    if (attacker?.isPlayer?.()) attacker.getAsPlayer().sendMessage(`You can only damage this golem with the ${weakness.name} attack style.`);
  }

  /**
   * A golem falls. The door is won by whose golem it was, not by a credited killer: only its own player can see or fight it, and
   * a recoil or poison death has no hitter. A player who teleports or dies as it falls wins it too: ours, no public recording
   * shows either.
   */
  function handleGolemDeath({ npc }) {
    const fight = golems.get(npc);
    if (!fight || fight.dying) return;
    fight.dying = true;
    Scenes.later(npc, GOLEM_DEATH_TICKS, () => {
      if (golems.get(npc) !== fight) return;
      dismissGolem(npc);
      const { player, room } = fight;
      if (player.isRegistered?.() === false || !questActive(player)) return;
      player.sendMessage("You hear a click from one of the doors.");
      player.sendMessage("The Golem disappears, but will be back to defend his door.");
      setBit(player, room.golemBit);
      player.getPacketSender().sendSound(GOLEM_GONE_SOUND, 1, 0);
    });
  }

  // ==========================================================================
  // Mayor's shoes
  // ==========================================================================

  function nearMayor(player) {
    const location = player.getLocation();
    const world = api.getWorld();
    for (const npc of world.getNpcs()) {
      if (npc?.getId?.() !== AWUSAH_NPC_ID) continue;
      const npcLocation = npc.getLocation();
      if (
        Math.abs(npcLocation.getX() - location.getX()) <= 3 &&
        Math.abs(npcLocation.getY() - location.getY()) <= 3
      ) {
        return true;
      }
    }
    return false;
  }

  // ==========================================================================
  // Login / world state
  // ==========================================================================

  /** One-time move from the old fabricated 1..8 scale to native stages. */
  function migrateLegacyStage(player) {
    const stage = quest.getStage(player);
    if (stage <= STAGE_NOT_STARTED || stage >= STAGE_STARTED) return;
    const legacy = new Map([
      [1, STAGE_STARTED],
      [2, STAGE_BALLAD],
      [3, STAGE_BALLAD],
      [4, STAGE_CHANNELS],
      [5, STAGE_SPIRITS],
      [6, STAGE_MAYOR],
      [7, STAGE_STATUETTE],
      [8, STAGE_COMPLETE],
    ]);
    const mapped = legacy.get(stage);
    if (mapped !== undefined) quest.setStage(player, mapped);
  }

  function handleLogin({ player }) {
    migrateLegacyStage(player);
    refreshQuestList(player);
    syncVarbits(player);
    leaveClimbTile(player);
  }

  // ==========================================================================
  // Registration
  // ==========================================================================

  api.persistAttribute(BITS_ATTRIBUTE);

  quest = registerQuest(api, {
    combatNpcIds: () => ROOMS.map(room => room.golemNpcId),
    key: "spirits_of_the_elid",
    name: "Spirits of the Elid",
    varpId: VARP_SPIRITS_OF_THE_ELID,
    varbitId: VARBIT_STAGE,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 2,
    xpRewards: [
      { skillId: Skill.PRAYER.getIndex(), amount: 8000, label: "Prayer" },
      { skillId: Skill.THIEVING.getIndex(), amount: 1000, label: "Thieving" },
      { skillId: Skill.MAGIC.getIndex(), amount: 1000, label: "Magic" },
    ],
    // The scroll and its jingle as rsprox 3bcd4d93 t1816 sends them.
    rewardText: ["2 Quest Points", "8,000 Prayer XP", "1,000 Thieving XP", "1,000 Magic XP", "Access to Nardah's Shrine"],
    scrollItemId: STATUETTE_ITEM_ID,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    completionJingleId: 152,
    completionJingleLengthMs: 6325,
    buildJournal,
    onReward(player) {
      takeQuestItems(player);
      const skills = player.getSkillManager();
      skills.addExperiences(Skill.PRAYER, 8000);
      skills.addExperiences(Skill.THIEVING, 1000);
      skills.addExperiences(Skill.MAGIC, 1000);
    },
  });

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:menu", holdMenu);
  api.onCustomEvent("npc-dialogue:line", handleDialogueLine);
  api.onCustomEvent("npc-dialogue:line", showRecordedHead);
  api.onCustomEvent("npc-dialogue:line", holdLine); // last: it holds what the others set to follow the line
  api.onCustomEvent("npc-dialogue:choice", handleDialogueChoice);
  api.onCustomEvent("npc-dialogue:action", handleDialogueAction);
  api.onCustomEvent("npc-dialogue:hook", handleStartHook);
  api.onCustomEvent("door:toggle", handleDoorToggle);
  api.onCustomEvent("loc-teleports:arrived", handleRopeClimbed);
  api.onItemOnItem(handleItemOnItem);
  api.onItemOnNpc(handleItemOnNpc);
  api.onItemOnObject(handleItemOnObject, { noted: false });
  api.onGroundItemPickup(refuseLampPickup);
  api.onCustomEvent("magic:can-telekinetic-grab", refuseLampTelegrab);
  api.onGroundItemPickup(handleGroundItemPickup);
  api.onObjectRoute(handleObjectRoute);
  api.onObjectInteraction(handleObjectInteraction);
  api.onNpcRoute(handleRangingTargetRoute);
  api.onNpcInteraction(handleRangingTarget);
  api.onSpellOnNpc(handleTargetSpell);
  api.onObjectInteraction("Cupboard", { Search: searchCupboard });
  api.onNpcDeathAnimation(handleGolemDeath);
  api.onNpcImmune([...GOLEM_WEAKNESS.keys()], golemImmune);
  api.onNpcHitModify(handleGolemHit);
  api.onNpcInteraction("Habibah", { "Talk-to": talkToChatter });
  api.onNpcInteraction("Meskhenet", { "Talk-to": talkToChatter });
  api.onNpcInteraction("Zahra", { "Talk-to": talkToChatter });
  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(handleTransitionInterrupted);
  api.onPlayerLogout(dismissGolems);
  api.onPlayerDeath(handleTransitionInterrupted);
  api.onPlayerDeath(dismissGolems);
  api.onCustomEvent("player:death-began", handleDeathBegan);
  api.onPlayerDeath(stopChannelWork);
  api.onPlayerLogout(stopChannelWork);
  api.onCustomEvent("player:world-input", handleChannelInput);
  api.onCustomEvent("player:input", continueOwnLevelUp);
  api.onCustomEvent("level-up:announced", handleLevelAnnounced);
  api.onCustomEvent("player:world-input", handleRootInput);
  // On the rope from the second tick on (approachRoot).
  const onTheRope = (player) => Boolean(ropeDescents.get(player)?.held || ropeDescents.get(player)?.tile);
  holdSceneClicks(api, (player) => heldAtChannel.has(player) || onTheRope(player));
};
