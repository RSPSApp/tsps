const { createCamp } = require("../touristtrap/Camp.TouristTrap");
const { createAna } = require("../touristtrap/Ana.TouristTrap");
const { ownsAnywhere } = require("../OwnedItems.Quests");
const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");
/**
 * The Tourist Trap (members).
 *
 * Quest Helper is the progression reference (pinned 06da90f). The durable
 * stages are ours, and `nativeStage` turns them into live's varp 197: 0 not started, 1 Irena, 2 metal key,
 * 4 entering the camp, 7 slave clothes, 8/9 mining camp guard, 10 Al Shabim's
 * task, 11/12 Captain Siad's plans, 13/15 prototype dart, 16 Tenti pineapple,
 * 17 guard distracted, 18-26 Ana's barrel route, 27 escaped to Shantay Pass and
 * 30 complete (cache DB table 0 column 19 threshold).
 *
 * The words come from the "The Tourist Trap" transcript page. This plugin owns
 * the transcript variant selection, the item hand-outs/consumption, the object
 * and NPC transitions, and the final two-skill XP choice.
 *
 * The cache keeps this quest's characters as transform parents (the camp
 * captain is spawned as 4636, Irena as 6233/6234, the camp slave as 6232, and
 * the winch barrel and the flatback cart as the locs 18963 and 2682). The real
 * character, its options and its transcript only appear once the matching
 * varbit says so, so the plugin drives those varbits from the quest stage.
 */
const STAGE_ANA_ON_CAMP_CART = 25;
const STAGE_ESCAPED = 26;
const DRIVER_BRIBE_COINS = 100;
const DRIVER_INSUFFICIENT_COINS_CONDITION_ID = "UcVjZ2";

// The transcript has separate accepting lines for the riot and the 100-coin offer.
// Commit on continuing the accepting line: this is the server's dialogue timing,
// not a claim about the exact OSRS payment tick.
function handleDriverAgreement(stageOf, advance, driverId, coinsId, event) {
  if (event.npcId !== driverId || stageOf(event.player) !== STAGE_ANA_ON_CAMP_CART) return;
  const riot = event.text === "Oh, right... Okay, you'd better jump in the cart then! Quickly!";
  const bribe = event.text === "Okay, get in the back of the cart then!";
  if (!riot && !bribe) return;
  event.after = () => {
    const player = event.player;
    if (stageOf(player) !== STAGE_ANA_ON_CAMP_CART) return;
    if (bribe) {
      const inventory = player.getInventory();
      if (inventory.getAmount(coinsId) < DRIVER_BRIBE_COINS) {
        player.sendMessage("You no longer have enough coins.");
        return;
      }
      inventory.deleteNumber(coinsId, DRIVER_BRIBE_COINS);
    }
    advance(player, STAGE_ESCAPED);
  };
}

module.exports = function registerTouristTrapQuest(api) {
  const { Skill, Location, Equipment, ItemIdentifiers, NpcIdentifiers, ObjectIdentifiers, DialogueChainBuilder, ItemStatementDialogue } = api.core;
  const CAPTAIN_KEY_LINE = "The mercenary captain drops a metal key on the floor. You quickly grab the key and add it to your inventory.";
  const CAPTAIN_KEY_BOX = "The mercenary captain drops a metal key on the floor.<br>You quickly grab the key and add it to your inventory.";
  const { registerQuest, refreshQuestList, startTranscript, giveReward } = require("../QuestRuntime");

  const IRENA_NPC_IDS = new Set([
    NpcIdentifiers.IRENA,
    NpcIdentifiers.IRENA_2,
    6233, // tourtrap_qip_irena_multi_sad
    6234, // tourtrap_qip_irena_multi_happy
  ]);
  const ANA_NPC_IDS = new Set([NpcIdentifiers.ANA, NpcIdentifiers.ANA_2, NpcIdentifiers.ANA_3, 6230, 6231]);
  const MALE_SLAVE_NPC_IDS = new Set([
    NpcIdentifiers.MALE_SLAVE,
    NpcIdentifiers.MALE_SLAVE_2,
    NpcIdentifiers.MALE_SLAVE_3,
  ]);
  /**
   * The camp slave that walks out in the desert robes. The world spawns his
   * transform parent (6232), which the cache resolves to the male slave (4632)
   * or to the escaping slave (4633) by varbit 2803; the escaped slave owns the
   * "inside-the-camp-talking-to-the-escaping-slave" transcript variant.
   */
  const ESCAPING_SLAVE_NPC_IDS = new Set([NpcIdentifiers.ESCAPING_SLAVE]);
  const FEMALE_SLAVE_NPC_IDS = new Set([
    NpcIdentifiers.FEMALE_SLAVE,
    NpcIdentifiers.FEMALE_SLAVE_2,
    NpcIdentifiers.FEMALE_SLAVE_3,
  ]);
  const FEMALE_SLAVE_PAGE = "Female slave";
  const FEMALE_SLAVE_SPOKEN_VARIANT = "overhead-dialogue-when-spoken-to";
  const MINE_GUARD_NPC_IDS = new Set([4660, 4661, 4662, 4663, 4664, 4665, 4666, 4667, 4668, 4669, 4678]);
  const MERCENARY_CAPTAIN_NPC_ID = NpcIdentifiers.MERCENARY_CAPTAIN;
  const CAPTAIN_ATTACK_ACTION_ID = "elFnbt";
  const MERCENARY_GUARD_NPC_IDS = new Set([4656, 4657, 4658, 4659]);
  const CAPTAIN_SIAD_NPC_ID = NpcIdentifiers.CAPTAIN_SIAD;
  const AL_SHABIM_NPC_ID = NpcIdentifiers.AL_SHABIM;
  const BEDABIN_GUARD_NPC_ID = NpcIdentifiers.BEDABIN_NOMAD_GUARD;
  const MINE_CART_DRIVER_NPC_ID = NpcIdentifiers.MINE_CART_DRIVER;

  /**
   * The cache keeps this quest's NPCs and locs as transform parents: the real
   * character only shows up - with its own name, options and transcript - once
   * the matching varbit (all in varp 907) says so. These are the ids the cache
   * itself uses (CacheDefinitions.resolveNpc / ObjectDefinition.forPlayer).
   */
  const VARBIT_MINE_SLAVE = 2803;        // 0 male slave, 1 escaping slave
  const VARBIT_ANA_STATE = 2805;         // 0 underground Ana, 1 hidden after barrelling
  const VARBIT_IRENA_STATE = 2807;       // 0 sad Irena, 1 happy Irena
  const VARBIT_ANA_WINCH_BARREL = 2808;  // Ana in the barrel west of the winch
  const VARBIT_CART_ANA = 2809;          // 0 empty cart, 1 Ana on it, 2 cart gone

  const VARP_TOURIST_TRAP = 197;
  const STAGE_STARTED = 1;
  const STAGE_METAL_KEY = 2;
  const STAGE_ENTERED_CAMP = 4;
  const STAGE_SLAVE_CLOTHES = 7;
  const STAGE_GUARD_TALKED = 8;
  const STAGE_PINEAPPLE_REQUESTED = 9;
  const STAGE_SHABIM_TASK = 10;
  const STAGE_SEARCHED_BOOKCASE = 11;
  const STAGE_HAS_PLANS = 12;
  const STAGE_DART_TIP = 13;
  const STAGE_PROTOTYPE_DART = 15;
  const STAGE_HAS_PINEAPPLE = 16;
  const STAGE_GUARD_DISTRACTED = 17;
  const STAGE_IN_DEEP_MINE = 18;
  const STAGE_HAS_BARREL = 19;
  const STAGE_EAST_MINE = 20;
  const STAGE_ANA_IN_BARREL = 21;
  const STAGE_ANA_ON_CART = 22;
  const STAGE_ANA_SENT_UP = 23;
  const STAGE_ANA_SURFACE = 24;
  const STAGE_RETURNED = 27;
  const STAGE_COMPLETE = 30;

  const STAGE_VERSION_ATTRIBUTE = "the-tourist-trap:stage-version";
  const LEGACY_STAGE_VERSION_ATTRIBUTE = "quest.the_tourist_trap.stage-version";
  const STAGE_VERSION = 1;
  const SEARCHED_BOOKCASE_ATTRIBUTE = "the-tourist-trap:searched-bookcase";
  const DISTRACTED_SIAD_ATTRIBUTE = "the-tourist-trap:distracted-siad";
  const SLAVE_TRADE_OFFERED_ATTRIBUTE = "the-tourist-trap:slave-trade-offered";
  const TENT_PERMISSION_ATTRIBUTE = "the-tourist-trap:tent-permission";
  const XP_CHOICES_ATTRIBUTE = "the-tourist-trap:xp-choices";
  const CART_ANA_RETRIEVED_ATTRIBUTE = "the-tourist-trap:cart-ana-retrieved";
  /** The escaping slave has been caught and turned back into a male slave. */
  const ESCAPING_SLAVE_ATTRIBUTE = "the-tourist-trap:escaping-slave-turned-back";

  const ANA_BARREL_CHATHEAD = 4630; // cache tourtrap Ana-in-a-barrel NPC; no generated enum for its punctuated name
  const ANA_IN_A_BARREL_ITEM_ID = ItemIdentifiers.ANA_IN_A_BARREL;
  const BARREL_ITEM_ID = ItemIdentifiers.BARREL;
  const METAL_KEY_ITEM_ID = ItemIdentifiers.METAL_KEY;
  const WROUGHT_IRON_KEY_ITEM_ID = ItemIdentifiers.WROUGHT_IRON_KEY;
  const BEDABIN_KEY_ITEM_ID = ItemIdentifiers.BEDABIN_KEY;
  const DESERT_SHIRT_ITEM_ID = ItemIdentifiers.DESERT_SHIRT;
  const DESERT_ROBE_ITEM_ID = ItemIdentifiers.DESERT_ROBE;
  const DESERT_BOOTS_ITEM_ID = ItemIdentifiers.DESERT_BOOTS;
  const SLAVE_SHIRT_ITEM_ID = ItemIdentifiers.SLAVE_SHIRT;
  const SLAVE_ROBE_ITEM_ID = ItemIdentifiers.SLAVE_ROBE;
  const SLAVE_BOOTS_ITEM_ID = ItemIdentifiers.SLAVE_BOOTS;
  const TECHNICAL_PLANS_ITEM_ID = ItemIdentifiers.TECHNICAL_PLANS;
  const PROTOTYPE_DART_TIP_ITEM_ID = ItemIdentifiers.PROTOTYPE_DART_TIP;
  const PROTOTYPE_DART_ITEM_ID = ItemIdentifiers.PROTOTYPE_DART;
  const TENTI_PINEAPPLE_ITEM_ID = ItemIdentifiers.TENTI_PINEAPPLE;
  const BRONZE_BAR_ITEM_ID = ItemIdentifiers.BRONZE_BAR;
  const FEATHER_ITEM_ID = ItemIdentifiers.FEATHER;
  const BRONZE_DART_ITEM_ID = ItemIdentifiers.BRONZE_DART;
  const HAMMER_ITEM_ID = ItemIdentifiers.HAMMER;
  const COINS_ITEM_ID = ItemIdentifiers.COINS;
  // Wiki (The Tourist Trap, Prototype dart tip): one bronze bar.
  const BRONZE_BARS_REQUIRED = 1;
  // Wiki skilling success charts (Mod Ash: "24% - 96% for the Smithing bit. 24% - 99% for the Fletching bit").
  const DART_TIP_CHANCE = { low: 61, high: 245 };
  const DART_CHANCE = { low: 61, high: 254 };
  // Wiki (Prototype dart): "10 Fletching experience is given after attaching the feather."
  const DART_FLETCHING_XP = 10;
  const FEATHERS_REQUIRED = 10;

  const MINE_DOOR_IDS = new Set([2675, 2676, 2690, 2691]);
  const MINE_CAVE_IDS = new Set([ObjectIdentifiers.MINE_CAVE, ObjectIdentifiers.MINE_CAVE_2]);
  const MINE_CAVE_DIVIDER_X = 3282;
  const BOOKCASE_OBJECT_ID = 2678;
  const CHEST_OBJECT_ID = 2677;
  const ANVIL_OBJECT_ID = 2672;
  const ANVIL_USE = "the-quest-for-tenti-s-using-the-experimental-anvil";
  const ANVIL_FORGE = "the-quest-for-tenti-s-using-bronze-bars-on-the-experimental-anvil";
  const forgeResults = new WeakMap();
  const TENT_ENTER_VARIANT = "the-quest-for-tenti-s-walk-through-tent-door-after-getting-permission";
  const TENT_EXIT_VARIANT = "the-quest-for-tenti-s-walk-through-tent-door-to-leave-the-tent";
  const CURTAIN_OPEN_SOUND = 59; // The cloth-door sound used by Doors.plugin.js.
  const TENT_DOOR_OBJECT_ID = ObjectIdentifiers.TENT_DOOR;
  // Active cache placement: south wall of the experimental-anvil tent.
  const TENT_DOOR_TILE = { x: 3169, y: 3046, z: 0 };
  const SHABIM_PERMISSION_LINE = "You have the plans and all the items needed. You should be able to complete the item on your own. Please bring me the item when it is finished.";
  // These are the seven mutually exclusive missing-material branches of the imported transcript.
  const MATERIAL_CONDITIONS = new Map([
    ["if the player is missing the bronze bar, feathers, and hammer:", 7],
    ["if the player is missing the bronze bar and feathers:", 3],
    ["if the player is missing the feathers and hammer:", 6],
    ["if the player is missing the bronze bar and hammer:", 5],
    ["if the player is missing the feathers:", 2],
    ["if the player is missing the bronze bar:", 1],
    ["if the player is missing the hammer:", 4],
  ]);
  const MINE_BARREL_OBJECT_IDS = new Set([2680, 2681]);
  // Configured QuestHelper target; the transcript heading calls this a full barrel.
  const CART_ANA_BARREL_OBJECT_ID = 2681;
  const CART_ANA_BARREL_LOCATION = { x: 3303, y: 9418, z: 0 };
  const CART_ANA_PICKUP_MESSAGE_ID = "8u_7h_";
  const CART_ANA_SEARCH_VARIANT = "the-deeper-mine-searching-the-full-barrel-by-the-mining-cart-after-sending-ana";
  const WINCH_ANA_PICKUP_MESSAGE_ID = "P2hTsY";
  const WINCH_ANA_SEARCH_VARIANT = "returning-to-the-surface-search-barrel-containing-ana";
  /**
   * The barrel the winch hauls up, west of the camp winch. The map places the
   * transform parent 18963; the cache turns it into the searchable barrel 18962
   * when varbit 2808 says Ana is inside.
   */
  const ANA_BARREL_OBJECT_IDS = new Set([18963, 18962]);
  /**
   * The camp's flatback cart. The map places the transform parent 2682, which
   * the cache turns into the wooden cart 18958 (empty) or 18959 (Ana on it) by
   * varbit 2809.
   */
  const CAMP_CART_OBJECT_IDS = new Set([2682, 18958, 18959]);

  const GUARDS_SEARCH = "The guards search you thoroughly as you go through the gates.";
  const MINE_SURFACE_TILE = { x: 3301, y: 3036, z: 0 };
  /** Under the inner doors, which open for the player to step north through them (rsprox.com 8292afa5 t5161-5169, 002fadcb t4070-4077). */
  const MINE_DOOR_TILE = { x: 3278, y: 9426, z: 0 };
  /** The inner doors: closed loc, its tile, and the open loc with its face, one tile north. */
  const INNER_DOORS = [[2690, 3278, 1527, 0], [2691, 3279, 1528, 2]];
  const [MINE_DOOR_SOUND, CAVE_IN_SOUND, CAVE_OUT_SOUND] = [46, 3215, 3219]; // bigdoor_open, tt_down_stairs, tt_up_stairs
  // Both cave IDs appear on both sides of the divider. The landings are from capture 1003211.
  const WEST_CAVE_LANDING = { x: 3278, y: 9415, z: 0 };
  const EAST_CAVE_LANDING = { x: 3286, y: 9415, z: 0 };
  const SHANTAY_PASS_TILE = { x: 3304, y: 3112, z: 0 };

  const START_HOOK = "quest:the-tourist-trap:start";
  /** Ana gives the player the wrought iron key. */
  const GIVE_KEY_MESSAGE_ID = "hY0BOS";
  /** Ana's post-rescue reward branch completes the quest. */
  const COMPLETE_ACTION_ID = "ByiIGp";
  /** Al Shabim gives the Bedabin copy of the gate key. */
  const SHABIM_KEY_MESSAGE_ID = "pdpFAf";
  /** Al Shabim's six bronze darts, for the prototype. */
  const SHABIM_DARTS_MESSAGE_ID = "2qLjHp";
  const DARTS_REWARD = 6;
  /** Al Shabim hands over the Tenti pineapple after the prototype dart. */
  const SHABIM_PINEAPPLE_MESSAGE_ID = "jnIM0w";
  /** Al Shabim replaces a lost Bedabin key. */
  const SHABIM_REPLACEMENT_KEY_MESSAGE_ID = "AgNSAO";
  /** Male slave trades his clothes for the desert outfit. */
  const SLAVE_ROBE_MESSAGE_ID = "Q30ZW_";
  /** The escaping slave is caught and turns back into the male slave. */
  const ESCAPING_SLAVE_TURNED_BACK_MESSAGE_ID = "nxSDg3";
  /** Captain Siad is rambling about sailing and is distracted. */
  const SIAD_DISTRACTED_MESSAGE_ID = "HorYZZ";
  /** Feathers attached to the prototype dart tip. */
  const FEATHERS_ATTACHED_MESSAGE_ID = "XnpHhn";
  /** Canonical handover message shared by Talk-to and item use. */
  const PINEAPPLE_HANDOVER_MESSAGE_ID = "A30Q5M";
  const PINEAPPLE_HANDOVER_VARIANT = "the-quest-for-tenti-s-using-the-tenti-pineapple-on-the-guard-in-the-cave";
  /** First line of the deeper-mine guard conversation. */
  const GUARD_TALKED_MESSAGE_ID = "UW10f3";
  const GUARD_PINEAPPLE_REQUEST_MESSAGE_ID = "CxRIlB";
  /** The two skill choice menus offer the same four skills. */
  const XP_CHOICE_SKILLS = new Map([
    ["fletching.", Skill.FLETCHING],
    ["agility.", Skill.AGILITY],
    ["smithing.", Skill.SMITHING],
    ["thieving", Skill.THIEVING],
    ["thieving.", Skill.THIEVING],
  ]);
  const QUEST_XP = 4650;
  /** Hand-ins and hand-outs live shows in a box with the item (rsprox.com 8292afa5 t5130-5138, t5972-6015, t6173 and t7049). */
  const ITEM_BOXES = new Map([
    [SLAVE_ROBE_MESSAGE_ID, SLAVE_ROBE_ITEM_ID], ["Nfv9MG", SLAVE_SHIRT_ITEM_ID], ["49XR2t", SLAVE_BOOTS_ITEM_ID],
    ["nOCB76", PROTOTYPE_DART_ITEM_ID], [SHABIM_DARTS_MESSAGE_ID, BRONZE_DART_ITEM_ID], ["VHsUQA", PROTOTYPE_DART_ITEM_ID],
    [SHABIM_PINEAPPLE_MESSAGE_ID, TENTI_PINEAPPLE_ITEM_ID], [PINEAPPLE_HANDOVER_MESSAGE_ID, TENTI_PINEAPPLE_ITEM_ID],
    [GIVE_KEY_MESSAGE_ID, WROUGHT_IRON_KEY_ITEM_ID],
  ]);

  let quest;

  const held = (player, itemId, amount = 1) => player.getInventory().getAmount(itemId) >= amount;
  const hasEquipped = (player, slot, itemId) =>
    player.getEquipment?.().get?.(slot)?.getId?.() === itemId;
  const hasSlaveClothes = (player) =>
    [
      [SLAVE_SHIRT_ITEM_ID, Equipment.BODY_SLOT],
      [SLAVE_ROBE_ITEM_ID, Equipment.LEG_SLOT],
      [SLAVE_BOOTS_ITEM_ID, Equipment.FEET_SLOT],
    ].every(([itemId, slot]) => held(player, itemId) || hasEquipped(player, slot, itemId));
  const wearingSlaveClothes = (player) =>
    hasEquipped(player, Equipment.BODY_SLOT, SLAVE_SHIRT_ITEM_ID) &&
    hasEquipped(player, Equipment.LEG_SLOT, SLAVE_ROBE_ITEM_ID) &&
    hasEquipped(player, Equipment.FEET_SLOT, SLAVE_BOOTS_ITEM_ID);
  const hasDesertClothesInInventory = (player) =>
    held(player, DESERT_SHIRT_ITEM_ID) && held(player, DESERT_ROBE_ITEM_ID) && held(player, DESERT_BOOTS_ITEM_ID);
  const hasDesertClothes = (player) =>
    [
      [DESERT_SHIRT_ITEM_ID, Equipment.BODY_SLOT],
      [DESERT_ROBE_ITEM_ID, Equipment.LEG_SLOT],
      [DESERT_BOOTS_ITEM_ID, Equipment.FEET_SLOT],
    ].every(([itemId, slot]) => held(player, itemId) || hasEquipped(player, slot, itemId));
  const skillLevel = (player, skill) =>
    Number(player.getSkillManager?.().getCurrentLevel?.(skill)) || 1;

  function stageOf(player) {
    return quest.getStage(player);
  }

  /**
   * desertrescue (varp 197) as live sends it (rsprox 923978 ticks 4245-7081; 970705, 970707, 923641 and 970021 alike):
   * 1 Irena, 3 the captain approached, 4 his key, 5 through the gate, 8 slave clothes, 9 down the mine, 10 the guard's
   * wink, 11 Al Shabim's key, 12 the plans, 14 the tip, 15 the dart, 16 the pineapple, 17 the guard fed, 18 the deep mine,
   * 19 Ana in the barrel, 20 back over by cart, 21 found again, 22 on the lift, 23 winched up, 24 picked up, 25 on the
   * flatback cart, 26 out, 27 her key, 28 and 29 the two skills. Not sent, having no saved step: 3, 6, 7 and 13.
   */
  function nativeStage(stage, player) {
    const carried = held(player, ANA_IN_A_BARREL_ITEM_ID);
    switch (stage) {
      case STAGE_METAL_KEY: return 4;
      case STAGE_ENTERED_CAMP: return 5;
      case STAGE_SLAVE_CLOTHES: return 8;
      case STAGE_GUARD_TALKED: return 9;
      case STAGE_PINEAPPLE_REQUESTED: return 10;
      case STAGE_SHABIM_TASK: return 11;
      case STAGE_DART_TIP: return 14;
      case STAGE_HAS_BARREL:
      case STAGE_EAST_MINE: return 18;
      case STAGE_ANA_IN_BARREL: return 19;
      case STAGE_ANA_ON_CART: return 20;
      case STAGE_ANA_SENT_UP: return carried ? 21 : player.getAttribute(CART_ANA_RETRIEVED_ATTRIBUTE) ? 22 : 20;
      case STAGE_ANA_SURFACE: return carried ? 24 : 23;
      case STAGE_RETURNED: return 27 + Math.min(2, Number(player.getAttribute(XP_CHOICES_ATTRIBUTE)) || 0);
      default: return stage;
    }
  }

  /**
   * Keeps the cache's transform varbits in step with the quest, so the camp's
   * NPCs and locs show up as themselves: the escaping slave after the trade,
   * Ana's barrel west of the winch once she is in it, the flatback cart with
   * Ana on it, and the happy Irena once Ana is back at the Shantay Pass.
   */
  function applyVarbits(player) {
    const stage = stageOf(player);
    const sender = player.getPacketSender();
    if (sender.getVarp(VARP_TOURIST_TRAP) !== nativeStage(stage, player)) sender.sendConfig(VARP_TOURIST_TRAP, nativeStage(stage, player));
    const escaping = stage >= STAGE_SLAVE_CLOTHES && !player.getAttribute(ESCAPING_SLAVE_ATTRIBUTE);
    const anaInBarrel = held(player, ANA_IN_A_BARREL_ITEM_ID);
    setVarbit(sender, VARBIT_MINE_SLAVE, escaping ? 1 : 0);
    setVarbit(sender, VARBIT_ANA_STATE, stage >= STAGE_ANA_IN_BARREL ? 1 : 0);
    setVarbit(sender, VARBIT_IRENA_STATE, stage >= STAGE_RETURNED ? 1 : 0);
    setVarbit(sender, VARBIT_ANA_WINCH_BARREL,
      stage >= STAGE_ANA_SURFACE && stage < STAGE_ANA_ON_CAMP_CART && !anaInBarrel && !ana.onLift(player) ? 1 : 0);
    setVarbit(sender, VARBIT_CART_ANA,
      stage >= STAGE_RETURNED ? 2 : stage >= STAGE_ANA_ON_CAMP_CART ? 1 : 0);
  }

  function setVarbit(sender, varbitId, value) {
    if (sender.getVarbit(varbitId) === value) return;
    sender.sendVarbit(varbitId, value);
  }

  /** Only Irena starts the quest: whatever else a stranger does in the camp leaves it unstarted. */
  function advance(player, stage) {
    if (stageOf(player) === 0 && stage !== STAGE_STARTED) return false;
    player.setAttribute(STAGE_VERSION_ATTRIBUTE, STAGE_VERSION);
    const changed = stageOf(player) < stage;
    if (changed) quest.setStage(player, stage);
    applyVarbits(player);
    return changed;
  }

  function giveItem(player, itemId, amount = 1) {
    const inventory = player.getInventory();
    const before = inventory.getAmount(itemId);
    if (inventory.getFreeSlots() < 1 && before === 0) {
      player.getInventory().full?.();
      player.sendMessage("Not enough space in your inventory.");
      return false;
    }
    inventory.adds(itemId, amount);
    return inventory.getAmount(itemId) >= before + amount;
  }

  function moveTo(player, tile) {
    if (!Location) return;
    player.moveTo(new Location(tile.x, tile.y, tile.z));
  }

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>I rescued Ana from the desert mining camp.</str>",
        "<str>I returned her safely to Irena.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage >= STAGE_RETURNED) {
      return ["Ana is in a barrel.", "I must return her to <col=800000>Irena</col> south of the Shantay Pass."];
    }
    if (stage >= STAGE_ESCAPED) {
      return ["I escaped the mining camp with Ana.", "I must take her to <col=800000>Irena</col>."];
    }
    if (stage >= STAGE_ANA_ON_CAMP_CART) {
      return ["Ana is on the wooden cart.", "I must escape the camp with the mine cart driver."];
    }
    if (stage >= STAGE_ANA_IN_BARREL) {
      return ["Ana is hidden in a barrel.", "I must get her to the surface and onto the wooden cart."];
    }
    if (stage >= STAGE_HAS_BARREL) {
      return ["I have found a barrel in the deeper mine.", "I need to find <col=800000>Ana</col> and put her in it."];
    }
    if (stage >= STAGE_GUARD_DISTRACTED) {
      return ["The guard is distracted by the Tenti pineapple.", "I should enter the deeper mine."];
    }
    if (stage >= STAGE_HAS_PINEAPPLE) {
      return ["Al Shabim gave me a Tenti pineapple.", "I should use it on the guard by the cave opening."];
    }
    if (stage >= STAGE_PROTOTYPE_DART) {
      return ["I have a prototype dart.", "I should bring it to <col=800000>Al Shabim</col>."];
    }
    if (stage >= STAGE_DART_TIP) {
      return ["I have a prototype dart tip.", "I need to attach 10 feathers to it."];
    }
    if (stage >= STAGE_HAS_PLANS) {
      return ["I have the technical plans.", "I should make a prototype dart on the experimental anvil."];
    }
    if (stage >= STAGE_SHABIM_TASK) {
      return ["Al Shabim wants Captain Siad's technical plans.", "I must search his bookcase, distract him and open his chest."];
    }
    if (stage >= STAGE_SLAVE_CLOTHES) {
      return ["I am disguised as a slave.", "I should talk to the guard in the mine, then report to <col=800000>Al Shabim</col>."];
    }
    if (stage >= STAGE_METAL_KEY) {
      return ["I have the mining camp key.", "I should enter the camp in desert clothes and trade them for slave clothes."];
    }
    if (stage >= STAGE_STARTED) {
      return ["Irena's daughter Ana is imprisoned in the mining camp.", "I should deal with the <col=800000>Mercenary Captain</col>."];
    }
    return [
      "I can start this quest by speaking to <col=800000>Irena</col>",
      "at the Shantay Pass.",
      "It requires 20 Smithing and 10 Fletching.",
    ];
  }

  function grantXp(player, skill) {
    if (!skill) return;
    player.getSkillManager()?.addExperiences?.(skill, QUEST_XP);
  }

  function handleChoice({ player, npcId, option }) {
    const text = String(option ?? "").trim().toLowerCase();
    if (npcId === AL_SHABIM_NPC_ID) {
      if (text !== "i am looking for a pineapple.") return;
      if (stageOf(player) < STAGE_HAS_PINEAPPLE || stageOf(player) >= STAGE_IN_DEEP_MINE) return;
      if (ownsPineapple(player)) return;
      // Transcript: "Drops to ground with full inventory".
      giveReward(player, TENTI_PINEAPPLE_ITEM_ID);
      return;
    }
    if (!IRENA_NPC_IDS.has(npcId) || stageOf(player) < STAGE_RETURNED) return;
    const skill = XP_CHOICE_SKILLS.get(text);
    if (!skill) return;
    const chosen = Number(player.getAttribute(XP_CHOICES_ATTRIBUTE)) || 0;
    if (chosen >= 2) return;
    player.setAttribute(XP_CHOICES_ATTRIBUTE, chosen + 1);
    applyVarbits(player);
    grantXp(player, skill);
    player.sendMessage(`You gain ${QUEST_XP.toLocaleString("en-US")} ${String(option).replace(/\.$/, "")} experience.`);
  }

  /** Transcript: a pineapple "in bank or inventory" is not replaced. */
  const ownsPineapple = (player) => api.core.Bank.owns(player, TENTI_PINEAPPLE_ITEM_ID);

  /** Al Shabim's task, the plans and the prototype dart. */
  function selectVariant({ npcId, player, npc }) {
    const stage = stageOf(player);
    if (IRENA_NPC_IDS.has(npcId)) {
      if (stage === 0) return "starting-off";
      if (stage >= STAGE_RETURNED && stage < STAGE_COMPLETE) {
        const choices = Number(player.getAttribute(XP_CHOICES_ATTRIBUTE)) || 0;
        if (choices > 0) return "finishing-up-talking-to-irena-after-choosing-the-first-skill";
        return held(player, ANA_IN_A_BARREL_ITEM_ID)
          ? "finishing-up-talking-to-irena-while-holding-ana-in-a-barrel"
          : "finishing-up-talking-to-irena-after-rescuing-ana";
      }
      if (stage >= STAGE_COMPLETE) return "standard-dialogue-after-tourist-trap";
      return "starting-off-talking-to-irena-again";
    }
    if (ANA_NPC_IDS.has(npcId)) {
      if (stage >= STAGE_ANA_IN_BARREL) return "the-deeper-mine-talking-to-ana-talking-to-ana-again";
      return "the-deeper-mine-talking-to-ana";
    }
    if (FEMALE_SLAVE_NPC_IDS.has(npcId)) {
      return { page: FEMALE_SLAVE_PAGE, variant: FEMALE_SLAVE_SPOKEN_VARIANT };
    }
    if (ESCAPING_SLAVE_NPC_IDS.has(npcId)) {
      return "inside-the-camp-talking-to-the-escaping-slave";
    }
    if (MALE_SLAVE_NPC_IDS.has(npcId)) {
      if (hasSlaveClothes(player)) return "inside-the-camp-talking-to-the-male-slave-while-wearing-slave-clothes";
      if (stage >= STAGE_SLAVE_CLOTHES) return hasDesertClothes(player)
        ? "inside-the-camp-talking-to-the-male-slave-after-he-offers-to-trade"
        : "inside-the-camp-talking-to-the-male-slave-after-losing-the-slave-clothes";
      if (player.getAttribute(SLAVE_TRADE_OFFERED_ATTRIBUTE)) return "inside-the-camp-talking-to-the-male-slave-after-he-offers-to-trade";
      return "inside-the-camp-talking-to-male-slave-by-the-mine-door-entrance";
    }
    if (isCaveGuard(npc)) {
      if (stage >= STAGE_GUARD_DISTRACTED) {
        return "the-quest-for-tenti-s-talking-to-the-guard-in-the-cave-after-giving-him-the-tenti-pineapple";
      }
      if (stage === STAGE_HAS_PINEAPPLE && held(player, TENTI_PINEAPPLE_ITEM_ID)) {
        return PINEAPPLE_HANDOVER_VARIANT;
      }
      return "getting-a-tenti-pineapple-talking-to-the-guard-by-the-cave-opening";
    }
    if (npcId === AL_SHABIM_NPC_ID) {
      // First: the player keeps the technical plans, which must not hide the pineapple they came back for.
      if (stage >= STAGE_HAS_PINEAPPLE && stage < STAGE_IN_DEEP_MINE) {
        return ownsPineapple(player)
          ? "the-quest-for-tenti-s-talking-to-al-shabim-with-the-pineapple-in-bank-or-inventory"
          : "the-quest-for-tenti-s-talking-to-al-shabim-after-losing-the-pineapple";
      }
      if (held(player, PROTOTYPE_DART_ITEM_ID)) {
        return "the-quest-for-tenti-s-talking-to-al-shabim-while-holding-the-prototype-dart";
      }
      if (held(player, TECHNICAL_PLANS_ITEM_ID)) {
        return "the-quest-for-tenti-s-talking-to-al-shabim-while-holding-the-technical-plans";
      }
      if (stage >= STAGE_SHABIM_TASK && !held(player, BEDABIN_KEY_ITEM_ID) && stage < STAGE_HAS_PLANS) {
        return "the-quest-for-tenti-s-after-losing-the-bedabin-key";
      }
      if (stage >= STAGE_SHABIM_TASK || stage >= STAGE_PINEAPPLE_REQUESTED) {
        return "the-quest-for-tenti-s-talking-to-al-shabim";
      }
      return "getting-into-the-camp-talking-to-al-shabim-after-accepting-to-kill-al-zaba-bhasim";
    }
    if (npcId === MERCENARY_CAPTAIN_NPC_ID) {
      return stage >= STAGE_STARTED
        ? "getting-into-the-camp-talking-to-the-mercenary-captain"
        : "getting-into-the-camp-talking-to-a-mercenary";
    }
    if (npcId === CAPTAIN_SIAD_NPC_ID) {
      if (stage >= STAGE_COMPLETE) return "standard-dialogue-after-the-tourist-trap";
      return "the-quest-for-tenti-s-talking-to-captain-siad";
    }
    if (npcId === MINE_CART_DRIVER_NPC_ID) {
      return stage >= STAGE_ANA_ON_CAMP_CART
        ? "returning-to-the-surface-talking-to-mine-cart-driver"
        : "inside-the-camp-talking-to-the-mine-cart-driver";
    }
    return null;
  }

  /** Answer the page's prose conditions. */
  function answerCondition({ player, npcId, text, stepId, playing }) {
    if (playing?.variant === ANVIL_FORGE) {
      if (stepId === "AEY0vt") return forgeResults.get(player) === true;
      if (stepId === "OCIShc") return forgeResults.get(player) === false;
      if (stepId === "Yi5pU7") return false;
    }
    const known = IRENA_NPC_IDS.has(npcId) || ANA_NPC_IDS.has(npcId) || MALE_SLAVE_NPC_IDS.has(npcId)
      || ESCAPING_SLAVE_NPC_IDS.has(npcId)
      || MINE_GUARD_NPC_IDS.has(npcId)
      || [AL_SHABIM_NPC_ID, MERCENARY_CAPTAIN_NPC_ID, CAPTAIN_SIAD_NPC_ID, MINE_CART_DRIVER_NPC_ID].includes(npcId);
    if (!known) return null;
    const value = String(text).toLowerCase();
    if (npcId === AL_SHABIM_NPC_ID && MATERIAL_CONDITIONS.has(value)) {
      return missingDartMaterials(player) === MATERIAL_CONDITIONS.get(value);
    }
    const has = (itemId, amount = 1) => held(player, itemId, amount);
    // Only the sailing talk is known to distract Siad (the Wiki's quest guide), so the tricks of a dragon, a fire
    // or an escape get the page's failed answers.
    if (npcId === CAPTAIN_SIAD_NPC_ID && /the captain is distracted|captain siad is successfully distracted/.test(value)) return false;
    if (npcId === MINE_CART_DRIVER_NPC_ID && stepId === DRIVER_INSUFFICIENT_COINS_CONDITION_ID) return !has(COINS_ITEM_ID, DRIVER_BRIBE_COINS);
    if (value.includes("does not have 5 coins")) return !has(COINS_ITEM_ID, 5);
    if (value.includes("has any filled waterskins")) return false;
    if (value.includes("already placed a bet")) return true;
    if (value.includes("doesn't have enough gold") || value.includes("does not have enough coins")) return false;
    if (value.includes("not wearing slave clothes")) return !wearingSlaveClothes(player);
    if (value.includes("has the slave clothes")) return hasSlaveClothes(player);
    if (value.includes("lost the slave clothes")) return !hasSlaveClothes(player);
    if (value.includes("does not have the wrought iron key")) return !has(WROUGHT_IRON_KEY_ITEM_ID);
    if (value.includes("does not have the metal key")) return !has(METAL_KEY_ITEM_ID);
    if (value.includes("does not have the bedabin key")) return !has(BEDABIN_KEY_ITEM_ID);
    if (value.includes("does not have the cell door key")) return !has(ItemIdentifiers.CELL_DOOR_KEY);
    if (value.includes("holding the key")) return has(WROUGHT_IRON_KEY_ITEM_ID) || has(METAL_KEY_ITEM_ID);
    if (value.includes("player is holding ana in a barrel")) return has(ANA_IN_A_BARREL_ITEM_ID);
    if (value.includes("already has a barrel")) return has(ANA_IN_A_BARREL_ITEM_ID);
    if (value.includes("has no inventory space")) return player.getInventory().isFull();
    if (value.includes("missing the desert robe, desert shirt, and desert boots")) {
      return ![DESERT_ROBE_ITEM_ID, DESERT_SHIRT_ITEM_ID, DESERT_BOOTS_ITEM_ID].some((itemId) => has(itemId));
    }
    if (value.includes("missing the desert robe and desert shirt")) {
      return !has(DESERT_ROBE_ITEM_ID) && !has(DESERT_SHIRT_ITEM_ID);
    }
    if (value.includes("missing the desert shirt and desert boots")) {
      return !has(DESERT_SHIRT_ITEM_ID) && !has(DESERT_BOOTS_ITEM_ID);
    }
    if (value.includes("missing the desert robe and desert boots")) {
      return !has(DESERT_ROBE_ITEM_ID) && !has(DESERT_BOOTS_ITEM_ID);
    }
    if (value.includes("missing the desert robe")) return !has(DESERT_ROBE_ITEM_ID);
    if (value.includes("missing the desert shirt")) return !has(DESERT_SHIRT_ITEM_ID);
    if (value.includes("missing the desert boots")) return !has(DESERT_BOOTS_ITEM_ID);
    if (value.includes("seen the sailing book")) return !!player.getAttribute(SEARCHED_BOOKCASE_ATTRIBUTE);
    if (value.includes("talked to al shabim about the plans")) return stageOf(player) >= STAGE_SHABIM_TASK;
    if (value.includes("already had the key in the bank")) return false;
    if (value.includes("no inventory space") || value.includes("no free inventory")) {
      return player.getInventory().isFull();
    }
    return null;
  }

  function handleStartHook({ player, npcId, hook }) {
    if (!IRENA_NPC_IDS.has(npcId) || hook !== START_HOOK) return;
    if (stageOf(player) === 0) advance(player, STAGE_STARTED);
  }

  function handleAction(event) {
    const { player, npcId, stepId } = event;
    if (ITEM_BOXES.has(stepId)) event.box = { items: [ITEM_BOXES.get(stepId)] };
    if (event.playing?.variant === ANVIL_FORGE && event.kind === "message") {
      if (stepId === "4C6v3n") {
        if (!canForge(player)) {
          forgeResults.delete(player);
          event.handled = true;
          event.end = true;
          return;
        }
        forgeResults.set(player, succeeds(DART_TIP_CHANCE, skillLevel(player, Skill.SMITHING)));
      } else if (stepId === "Zb3uu7") {
        const success = forgeResults.get(player);
        forgeResults.delete(player);
        if (!success || !canForge(player) || !makeDartTip(player)) event.handled = true;
      }
      return;
    }
    if (npcId === BEDABIN_GUARD_NPC_ID && event.kind === "message" && event.playing?.page === "The Tourist Trap"
      && ((event.playing.variant === TENT_ENTER_VARIANT && stepId === "kmKlpr")
        || (event.playing.variant === TENT_EXIT_VARIANT && stepId === "g5FDvo"))) {
      crossTentDoor(event, event.playing.variant === TENT_EXIT_VARIANT);
      return;
    }
    if (stepId === CAPTAIN_ATTACK_ACTION_ID) {
      if (npcId !== MERCENARY_CAPTAIN_NPC_ID || stageOf(player) < STAGE_STARTED
        || !event.npc?.isRegistered?.()) return;
      event.handled = true;
      event.end = true;
      player.getPacketSender().sendInterfaceRemoval();
      event.npc.getCombat().attack(player);
      return;
    }
    if (stepId === GIVE_KEY_MESSAGE_ID) {
      if (!IRENA_NPC_IDS.has(npcId)) return;
      // Ana is out of the barrel and off, which leaves her slot for the key.
      player.getInventory().deleteNumber(ANA_IN_A_BARREL_ITEM_ID, 1);
      if (!held(player, WROUGHT_IRON_KEY_ITEM_ID)) giveReward(player, WROUGHT_IRON_KEY_ITEM_ID);
      return;
    }
    if (stepId === SHABIM_KEY_MESSAGE_ID) {
      if (npcId !== AL_SHABIM_NPC_ID) return;
      if (held(player, BEDABIN_KEY_ITEM_ID)) {
        advance(player, STAGE_SHABIM_TASK);
        return;
      }
      if (giveItem(player, BEDABIN_KEY_ITEM_ID)) advance(player, STAGE_SHABIM_TASK);
      return;
    }
    if (stepId === SHABIM_REPLACEMENT_KEY_MESSAGE_ID) {
      if (npcId !== AL_SHABIM_NPC_ID) return;
      if (!held(player, BEDABIN_KEY_ITEM_ID)) giveItem(player, BEDABIN_KEY_ITEM_ID);
      return;
    }
    if (stepId === SHABIM_DARTS_MESSAGE_ID) {
      if (npcId !== AL_SHABIM_NPC_ID || stageOf(player) >= STAGE_HAS_PINEAPPLE || !held(player, PROTOTYPE_DART_ITEM_ID)) return;
      // Quest Helper still needs the technical plans for the anvil, so only the prototype dart changes hands. The stage
      // moves with it: walking off now leaves the pineapple to ask for, not a second set of darts.
      player.getInventory().deleteNumber(PROTOTYPE_DART_ITEM_ID, 1);
      giveReward(player, BRONZE_DART_ITEM_ID, DARTS_REWARD);
      advance(player, STAGE_HAS_PINEAPPLE);
      return;
    }
    if (stepId === SHABIM_PINEAPPLE_MESSAGE_ID) {
      if (npcId !== AL_SHABIM_NPC_ID || stageOf(player) !== STAGE_HAS_PINEAPPLE || ownsPineapple(player)) return;
      giveReward(player, TENTI_PINEAPPLE_ITEM_ID);
      return;
    }
    if (stepId === ESCAPING_SLAVE_TURNED_BACK_MESSAGE_ID) {
      if (!ESCAPING_SLAVE_NPC_IDS.has(npcId)) return;
      player.setAttribute(ESCAPING_SLAVE_ATTRIBUTE, true);
      applyVarbits(player);
      return;
    }
    if (stepId === SLAVE_ROBE_MESSAGE_ID) {
      if (!MALE_SLAVE_NPC_IDS.has(npcId)) return;
      tradeForSlaveClothes(player);
      return;
    }
    if (stepId === SIAD_DISTRACTED_MESSAGE_ID) {
      if (npcId !== CAPTAIN_SIAD_NPC_ID) return;
      // The bookcase's recording, tick 5687: a message box, worded and broken as live has it (the Wiki has "The Captain").
      event.text = "The captain starts rambling on about his days as a salty sea dog. He<br>looks quite distracted...";
      event.box = { statement: true };
      if (!player.getAttribute(SEARCHED_BOOKCASE_ATTRIBUTE)) return;
      player.setAttribute(DISTRACTED_SIAD_ATTRIBUTE, true);
      advance(player, STAGE_SEARCHED_BOOKCASE);
      return;
    }
    if (stepId === GUARD_TALKED_MESSAGE_ID) {
      if (!MINE_GUARD_NPC_IDS.has(npcId)) return;
      if (stageOf(player) >= STAGE_SLAVE_CLOTHES) advance(player, STAGE_GUARD_TALKED);
      return;
    }
    // The wink follows the pineapple request, not the player's later choice of exit route.
    if (stepId === GUARD_PINEAPPLE_REQUEST_MESSAGE_ID) {
      if (MINE_GUARD_NPC_IDS.has(npcId) && stageOf(player) >= STAGE_SLAVE_CLOTHES
        && stageOf(player) < STAGE_PINEAPPLE_REQUESTED) advance(player, STAGE_PINEAPPLE_REQUESTED);
      return;
    }
    if (stepId === PINEAPPLE_HANDOVER_MESSAGE_ID) {
      if (!MINE_GUARD_NPC_IDS.has(npcId) || stageOf(player) !== STAGE_HAS_PINEAPPLE) return;
      if (!held(player, TENTI_PINEAPPLE_ITEM_ID)) return;
      player.getInventory().deleteNumber(TENTI_PINEAPPLE_ITEM_ID, 1);
      advance(player, STAGE_GUARD_DISTRACTED);
      return;
    }
    if (stepId === CART_ANA_PICKUP_MESSAGE_ID) {
      if (npcId !== NpcIdentifiers.ANA || !sentUpTrack(player)
        || held(player, ANA_IN_A_BARREL_ITEM_ID) || player.getAttribute(CART_ANA_RETRIEVED_ATTRIBUTE)
        || !giveItem(player, ANA_IN_A_BARREL_ITEM_ID)) {
        event.handled = true;
        return;
      }
      player.setAttribute(CART_ANA_RETRIEVED_ATTRIBUTE, true);
      advance(player, STAGE_ANA_SENT_UP);
      return;
    }
    if (stepId === WINCH_ANA_PICKUP_MESSAGE_ID) {
      if (npcId !== NpcIdentifiers.ANA || !anaByWinch(player) || !giveItem(player, ANA_IN_A_BARREL_ITEM_ID)) event.handled = true;
      else applyVarbits(player);
      return;
    }
    if (stepId === FEATHERS_ATTACHED_MESSAGE_ID) {
      if (!player.getInventory().contains(PROTOTYPE_DART_TIP_ITEM_ID)) return;
      player.getInventory().deleteNumber(PROTOTYPE_DART_TIP_ITEM_ID, 1);
      if (!held(player, PROTOTYPE_DART_ITEM_ID)) player.getInventory().adds(PROTOTYPE_DART_ITEM_ID, 1);
      advance(player, STAGE_PROTOTYPE_DART);
      return;
    }
    if (stepId === COMPLETE_ACTION_ID) {
      if (!IRENA_NPC_IDS.has(npcId)) return;
      if (stageOf(player) < STAGE_RETURNED || quest.isComplete(player)) return;
      player.getInventory().deleteNumber(ANA_IN_A_BARREL_ITEM_ID, 1);
      quest.complete(player);
      event.handled = true;
      event.end = true;
    }
  }

  /**
   * The male slave trades his slave robes for the desert ones. A player who lost
   * the slave robes buys a new desert set at the Shantay Pass and trades again.
   */
  function tradeForSlaveClothes(player) {
    if (hasSlaveClothes(player)) return false;
    if (!hasDesertClothesInInventory(player)) {
      player.sendMessage("I need a desert robe, a desert shirt and desert boots if you want these clothes off me.");
      return false;
    }
    player.getInventory().deleteNumber(DESERT_SHIRT_ITEM_ID, 1);
    player.getInventory().deleteNumber(DESERT_ROBE_ITEM_ID, 1);
    player.getInventory().deleteNumber(DESERT_BOOTS_ITEM_ID, 1);
    for (const clothes of ["robe", "shirt", "boots"]) player.sendMessage(`The slave takes your desert ${clothes}.`);
    player.getInventory().adds(SLAVE_ROBE_ITEM_ID, 1);
    player.getInventory().adds(SLAVE_SHIRT_ITEM_ID, 1);
    player.getInventory().adds(SLAVE_BOOTS_ITEM_ID, 1);
    advance(player, STAGE_SLAVE_CLOTHES);
    return true;
  }

  function grantPlans(player) {
    if (held(player, TECHNICAL_PLANS_ITEM_ID)) return true;
    if (!giveItem(player, TECHNICAL_PLANS_ITEM_ID)) return false;
    advance(player, STAGE_HAS_PLANS);
    return true;
  }

  // Own the automatic reward so its shared drop-table row cannot also leave a ground key.
  function handleDropContext({ player, npcId, context }) {
    if (npcId !== MERCENARY_CAPTAIN_NPC_ID || !player || stageOf(player) < STAGE_STARTED
      || !context?.handledItemIds) return;
    if (held(player, METAL_KEY_ITEM_ID)) {
      context.handledItemIds.add(METAL_KEY_ITEM_ID);
    } else if (giveItem(player, METAL_KEY_ITEM_ID)) {
      context.handledItemIds.add(METAL_KEY_ITEM_ID);
      // rsprox 235/03792.txt tick 14948 (and the Wiki's Mercenary Captain): the line in chat, then
      // the same line in an item box (objectbox, 193) showing the key.
      player.sendMessage(CAPTAIN_KEY_LINE);
      player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
        new ItemStatementDialogue(0, METAL_KEY_ITEM_ID, CAPTAIN_KEY_BOX)));
    }
  }

  function handleNpcDeath(event) {
    const killer = event?.killer?.isPlayer?.() ? event.killer : null;
    if (!killer) return;
    if (MERCENARY_GUARD_NPC_IDS.has(event.npcId)) {
      if (stageOf(killer) < STAGE_METAL_KEY || held(killer, METAL_KEY_ITEM_ID)) return;
      if (!giveItem(killer, METAL_KEY_ITEM_ID)) {
        killer.sendMessage("The guard drops a metal key, but you have no space to pick it up.");
        return;
      }
      killer.sendMessage("The guard drops a metal key. You pick it up.");
      return;
    }
    if (event.npcId !== MERCENARY_CAPTAIN_NPC_ID) return;
    if (stageOf(killer) < STAGE_STARTED) return;
    advance(killer, STAGE_METAL_KEY);
  }

  /** Both inner doors, for everybody near, for two ticks. */
  function openInnerDoors() {
    const { GameObject, MapObjects, TaskManager, TimedObjectReplacementTask } = api.core;
    for (const [closedId, x, openId, face] of INNER_DOORS) {
      const closed = MapObjects.get(closedId, new Location(x, MINE_DOOR_TILE.y, 0), null);
      if (!closed) continue;
      const open = new GameObject(openId, new Location(x, MINE_DOOR_TILE.y + 1, 0), closed.getType(), face, null);
      TaskManager.submit(new TimedObjectReplacementTask(closed, open, 2, true));
    }
  }

  const spot = ({ x, y, z }) => [x, y, z];

  function openMineDoor(event) {
    const { player, objectId } = event;
    if (!MINE_DOOR_IDS.has(objectId)) return false;
    event.handled = true;
    if (ObstacleRunner.isBusy(player)) return;
    const passesAsSlave = wearingSlaveClothes(player) || quest.isComplete(player);
    if (!passesAsSlave) {
      // Transcript: opening the doors, either way, without the slave clothes gets the player caught.
      camp.guards.callOutClothes(player);
      return;
    }
    if (objectId === 2690 || objectId === 2691) {
      if (ana.stopsAtMineDoor(player)) return;
      ObstacleRunner.run({ player }, [
        { run: openInnerDoors }, { sound: MINE_DOOR_SOUND }, { wait: 1 }, { tele: spot(MINE_SURFACE_TILE) },
      ]);
      return;
    }
    // The clothes may have been traded for before Irena asked for help.
    advance(player, STAGE_SLAVE_CLOTHES);
    ObstacleRunner.run({ player }, [
      { msg: ["The doors open with some effort!", GUARDS_SEARCH] },
      { sound: MINE_DOOR_SOUND }, { tele: spot(MINE_DOOR_TILE) }, { wait: 5 },
      { run: openInnerDoors }, { sound: MINE_DOOR_SOUND }, { walk: [[MINE_DOOR_TILE.x, MINE_DOOR_TILE.y + 1]] },
    ]);
  }

  function enterDeepMine(event) {
    const { player, objectId } = event;
    if (!MINE_CAVE_IDS.has(objectId)) return false;
    const leaving = player.getLocation().getX() > MINE_CAVE_DIVIDER_X;
    // The guard minds who goes in, not a prisoner let out on the far side coming back.
    if (!leaving && stageOf(player) < STAGE_GUARD_DISTRACTED) return;
    event.handled = true;
    if (ObstacleRunner.isBusy(player)) return;
    if (!leaving) advance(player, STAGE_IN_DEEP_MINE);
    // rsprox.com 002fadcb t4158-4164 going in, 8292afa5 on the way back.
    ObstacleRunner.run({ player }, [
      { msg: [GUARDS_SEARCH, leaving ? "You walk into the darkness of the cavern..." : "You walk into the dark of the cavern..."] },
      { fade: "out" }, { sound: CAVE_IN_SOUND }, { wait: 3 },
      { tele: spot(leaving ? WEST_CAVE_LANDING : EAST_CAVE_LANDING) }, { sound: CAVE_OUT_SOUND }, { fade: "in" }, { wait: 3 },
      { msg: `${leaving ? "... and" : "And"} emerge in a different part of this huge underground complex.` },
    ]);
  }

  function searchBookcase(event) {
    const { player, objectId } = event;
    if (objectId !== BOOKCASE_OBJECT_ID) return false;
    event.handled = true;
    if (stageOf(player) < STAGE_SHABIM_TASK) return;
    player.setAttribute(SEARCHED_BOOKCASE_ATTRIBUTE, true);
    // rsprox.com 8292afa5a81342a999bd711229848baf (rev 243) tick 5616: an item box with the book.
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
      new ItemStatementDialogue(0, ItemIdentifiers.SAILING_BOOK, "You notice several books on the subject of sailing.")));
  }

  function openChest(event) {
    const { player, objectId } = event;
    if (objectId !== CHEST_OBJECT_ID) return false;
    event.handled = true;
    if (stageOf(player) < STAGE_SHABIM_TASK) return;
    if (!held(player, BEDABIN_KEY_ITEM_ID)) {
      player.sendMessage("This chest needs a key to unlock it.");
      return;
    }
    if (!player.getAttribute(DISTRACTED_SIAD_ATTRIBUTE)) {
      player.sendMessage("The captain spots you before you manage to open the chest...");
      return;
    }
    if (!player.getAttribute(SEARCHED_BOOKCASE_ATTRIBUTE)) {
      player.sendMessage("You have not found anything to talk to the captain about.");
      return;
    }
    if (grantPlans(player)) player.sendMessage("While the Captain's distracted, you quickly unlock the chest and take the plans.");
  }

  function rememberSlaveOffer(event) {
    if (!MALE_SLAVE_NPC_IDS.has(event.npcId)
      || event.text !== "You're either incredibly brave or incredibly stupid. But what would I wear if you take my clothes? Get me some nice desert clothes and I'll think about it?") return;
    event.after = () => event.player.setAttribute(SLAVE_TRADE_OFFERED_ATTRIBUTE, true);
  }

  function readTechnicalPlans({ player }) {
    // Live rev 243 (923641 tick 2052, 923978 tick 5918; both mid-quest, varp 197 = 14): an item box with the
    // plans and this line, not the Wiki's bronze bar/feathers text. Reading changes no milestone or inventory.
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
      new ItemStatementDialogue(0, TECHNICAL_PLANS_ITEM_ID, "Some technical looking plans...")));
  }

  function lookAtAna({ player }) {
    startTranscript(api, player, ANA_BARREL_CHATHEAD, "The Tourist Trap",
      "the-deeper-mine-look-at-ana-in-a-barrel");
  }

  // The static spawn is a transform parent (4636); the visible seated form is Captain Siad.
  const SEATED_CAPTAIN_PARENT = 4636;
  const CHECKPOINT_GUARD_TILE = { x: 3279, y: 9416, z: 0 };
  function isCheckpointGuard(npc) {
    return npc?.isNpc?.() === true && MINE_GUARD_NPC_IDS.has(npc.getId())
      && Location.isSameTile(npc.getSpawnPosition(), CHECKPOINT_GUARD_TILE);
  }
  /** The two guards on the near side of the cave, "the guard by the cave opening"; the others have nothing to do with the pineapple. */
  const CAVE_GUARD_TILES = [CHECKPOINT_GUARD_TILE, { x: 3279, y: 9414, z: 0 }];
  function isCaveGuard(npc) {
    return npc?.isNpc?.() === true && MINE_GUARD_NPC_IDS.has(npc.getId())
      && CAVE_GUARD_TILES.some((tile) => Location.isSameTile(npc.getSpawnPosition(), tile));
  }
  function configureQuestActor(npc) {
    if (!npc?.isNpc?.()) return;
    const at = npc.getSpawnPosition();
    const seated = [SEATED_CAPTAIN_PARENT, CAPTAIN_SIAD_NPC_ID].includes(npc.getRealId?.() ?? npc.getId())
      && at.getZ() === 1 && at.getX() >= 3287 && at.getX() <= 3297 && at.getY() >= 3028 && at.getY() <= 3036;
    if (!seated && !isCheckpointGuard(npc)) return;
    npc.getMovementCoordinator().setRadius(0);
    npc.getMovementQueue().reset();
  }
  function configureQuestActors() {
    for (const npc of api.core.World.getNpcs()) configureQuestActor(npc);
    for (const npc of api.core.World.getAddNPCQueue()) configureQuestActor(npc);
  }
  class QuestActorsArea extends api.core.Area {
    constructor() { super([
      new api.core.Boundary(3287, 3297, 3028, 3036, 1),
      new api.core.Boundary(3277, 3282, 9413, 9419, 0),
    ]); }
    getName() { return "Tourist Trap quest actors"; }
    postEnter(actor) { configureQuestActor(actor); }
  }

  function missingDartMaterials(player) {
    return (held(player, BRONZE_BAR_ITEM_ID, BRONZE_BARS_REQUIRED) ? 0 : 1)
      | (held(player, FEATHER_ITEM_ID, FEATHERS_REQUIRED) ? 0 : 2)
      | (held(player, HAMMER_ITEM_ID) ? 0 : 4);
  }

  function hasTentPermission(player) {
    const stage = stageOf(player);
    // Old saves already holding a prototype reached the workbench before this permission was saved.
    return stage >= STAGE_HAS_PLANS && stage < STAGE_COMPLETE
      && (player.getAttribute(TENT_PERMISSION_ATTRIBUTE) === true || stage >= STAGE_DART_TIP);
  }

  function handleShabimPermission(event) {
    if (event.npcId !== AL_SHABIM_NPC_ID || event.text !== SHABIM_PERMISSION_LINE) return;
    event.after = () => {
      const player = event.player;
      if (stageOf(player) !== STAGE_HAS_PLANS || !held(player, TECHNICAL_PLANS_ITEM_ID)
        || missingDartMaterials(player) !== 0) return;
      player.setAttribute(TENT_PERMISSION_ATTRIBUTE, true);
    };
  }

  function showGuardDialogue(event) {
    const { player } = event;
    const complete = quest.isComplete(player);
    event.handled = complete || stageOf(player) === 0 || hasTentPermission(player)
      ? startTranscript(api, player, BEDABIN_GUARD_NPC_ID, "Bedabin Nomad Guard", complete
        ? "standard-dialogue-if-the-player-has-completed-the-tourist-trap"
        : "standard-dialogue-if-the-player-has-not-completed-the-tourist-trap", undefined, event.npc)
      : startTranscript(api, player, BEDABIN_GUARD_NPC_ID, "The Tourist Trap",
        "the-quest-for-tenti-s-talking-to-bedabin-nomad-guard-without-permission-to-enter-tent", undefined, event.npc);
    return event.handled;
  }

  function atTentDoor(player) {
    const at = player.getLocation();
    return at.getZ() === TENT_DOOR_TILE.z && Math.max(Math.abs(at.getX() - TENT_DOOR_TILE.x),
      Math.abs(at.getY() - TENT_DOOR_TILE.y)) <= 1 && player.getHitpoints() > 0
      && !player.getMovementQueue().isMovementBlocked() && !ObstacleRunner.isBusy(player);
  }

  function approachTentDoor(event) {
    if (event.objectId !== TENT_DOOR_OBJECT_ID || event.clickType !== 1 || !atTentDoor(event.player)) return;
    const loc = event.object.getLocation();
    if (loc.getX() !== TENT_DOOR_TILE.x || loc.getY() !== TENT_DOOR_TILE.y || loc.getZ() !== TENT_DOOR_TILE.z) return;
    const here = event.player.getLocation();
    if (here.getY() === TENT_DOOR_TILE.y)
      event.destination = { x: here.getX(), y: here.getY(), z: here.getZ() };
  }

  function crossTentDoor(event, leaving) {
    const { player } = event;
    if (!atTentDoor(player) || (player.getLocation().getY() >= TENT_DOOR_TILE.y) !== leaving
      || (!leaving && (!hasTentPermission(player) || !held(player, TECHNICAL_PLANS_ITEM_ID)))) {
      event.handled = true;
      return;
    }
    const toY = TENT_DOOR_TILE.y - (leaving ? 1 : 0);
    const { CacheDefinitions, GameObject, MapObjects, ObjectManager, TaskManager, TimedObjectReplacementTask } = api.core;
    const tile = new Location(TENT_DOOR_TILE.x, TENT_DOOR_TILE.y, TENT_DOOR_TILE.z);
    const area = player.getPrivateArea?.() ?? null;
    const openId = CacheDefinitions.getLocId("bedabin_tentdoor_open");
    const closed = MapObjects.get(TENT_DOOR_OBJECT_ID, tile, area);
    if (closed && Number.isInteger(openId)
      && !ObjectManager.objectsAt(tile).some(obj => obj.getId() === openId && obj.getPrivateArea() === area)) {
      const open = new GameObject(openId, tile, closed.getType(), closed.getFace(), area);
      TaskManager.submit(new TimedObjectReplacementTask(closed, open, 2, true));
    }
    ObstacleRunner.run({ player }, [{ sound: CURTAIN_OPEN_SOUND }, { walk: [[TENT_DOOR_TILE.x, toY]] }]);
  }

  function walkThroughTent(event) {
    const { player, objectId, location } = event;
    if (objectId !== TENT_DOOR_OBJECT_ID || location?.x !== TENT_DOOR_TILE.x
      || location?.y !== TENT_DOOR_TILE.y || (location?.z ?? 0) !== TENT_DOOR_TILE.z) return false;
    event.handled = true;
    if (!atTentDoor(player)) return;
    const leaving = player.getLocation().getY() >= TENT_DOOR_TILE.y;
    if (!leaving && quest.isComplete(player)) return showGuardDialogue(event);
    const variant = leaving ? TENT_EXIT_VARIANT
      : hasTentPermission(player) && held(player, TECHNICAL_PLANS_ITEM_ID) ? TENT_ENTER_VARIANT
      : "the-quest-for-tenti-s-walk-through-tent-door-without-permission";
    startTranscript(api, player, BEDABIN_GUARD_NPC_ID, "The Tourist Trap", variant);
  }

  function useAnvil(event) {
    if (event.objectId !== ANVIL_OBJECT_ID) return false;
    event.handled = true;
    startTranscript(api, event.player, AL_SHABIM_NPC_ID, "The Tourist Trap", ANVIL_USE);
  }

  function canForge(player) {
    if (stageOf(player) < STAGE_HAS_PLANS || stageOf(player) >= STAGE_COMPLETE) return false;
    if (!hasTentPermission(player)) {
      player.sendMessage("You need Al Shabim's permission to use the experimental anvil.");
      return false;
    }
    if (held(player, PROTOTYPE_DART_ITEM_ID) || held(player, PROTOTYPE_DART_TIP_ITEM_ID)) {
      player.sendMessage("You have already made the prototype dart.");
      return false;
    }
    if (!held(player, TECHNICAL_PLANS_ITEM_ID) || !held(player, HAMMER_ITEM_ID)
      || !held(player, BRONZE_BAR_ITEM_ID, BRONZE_BARS_REQUIRED)) {
      player.sendMessage("You need the technical plans, a hammer and a bronze bar.");
      return false;
    }
    if (skillLevel(player, Skill.SMITHING) < 20) {
      player.sendMessage("You need a Smithing level of 20 to make the prototype dart tip.");
      return false;
    }
    return true;
  }

  function makeDartTip(player) {
    player.getInventory().deleteNumber(BRONZE_BAR_ITEM_ID, BRONZE_BARS_REQUIRED);
    if (!giveItem(player, PROTOTYPE_DART_TIP_ITEM_ID)) {
      player.getInventory().adds(BRONZE_BAR_ITEM_ID, BRONZE_BARS_REQUIRED);
      return false;
    }
    advance(player, STAGE_DART_TIP);
    return true;
  }

  function lookBarrel(event) {
    const { player, objectId } = event;
    if (ANA_BARREL_OBJECT_IDS.has(objectId)) {
      event.handled = true;
      event.player.sendMessage("You look into the barrel and see Ana.");
      return;
    }
    if (!MINE_BARREL_OBJECT_IDS.has(objectId)) return false;
    event.handled = true;
    event.player.sendMessage("This looks like a mining barrel.");
  }

  /** Down the track, ridden after or not (older saves were put beside the barrel at once). */
  const sentUpTrack = (player) => stageOf(player) === STAGE_ANA_ON_CART || stageOf(player) === STAGE_ANA_SENT_UP;

  /** Hauled up, and not yet fetched from the barrel beside the winch. */
  const anaByWinch = (player) => stageOf(player) === STAGE_ANA_SURFACE && !ana.onLift(player)
    && !ownsAnywhere(api, player, ANA_IN_A_BARREL_ITEM_ID);

  function searchBarrel(event) {
    const { player, objectId } = event;
    if (objectId === CART_ANA_BARREL_OBJECT_ID
      && Location.isSameTile(event.object?.getLocation?.(), CART_ANA_BARREL_LOCATION)
      && sentUpTrack(player)) {
      event.handled = true;
      if (ana.tellsOnLift(player)) return;
      if (held(player, ANA_IN_A_BARREL_ITEM_ID) || player.getAttribute(CART_ANA_RETRIEVED_ATTRIBUTE)) {
        player.sendMessage("The barrel is empty.");
        return;
      }
      // Old stage23 saves cannot distinguish blocked retrieval from prior loading.
      // Permit one recovery; successful credit and bucket consumption persist it.
      startTranscript(api, player, NpcIdentifiers.ANA, "The Tourist Trap", CART_ANA_SEARCH_VARIANT);
      return;
    }
    if (ANA_BARREL_OBJECT_IDS.has(objectId)) {
      event.handled = true;
      if (stageOf(player) < STAGE_ANA_SURFACE || stageOf(player) >= STAGE_ANA_ON_CAMP_CART) {
        player.sendMessage("This looks like an interesting mining barrel.");
        return;
      }
      if (anaByWinch(player)) startTranscript(api, player, NpcIdentifiers.ANA, "The Tourist Trap", WINCH_ANA_SEARCH_VARIANT);
      else player.sendMessage("The barrel is empty.");
      return;
    }
    if (!MINE_BARREL_OBJECT_IDS.has(objectId)) return false;
    event.handled = true;
    if (stageOf(player) < STAGE_IN_DEEP_MINE) return;
    if (held(player, ANA_IN_A_BARREL_ITEM_ID) || held(player, BARREL_ITEM_ID)) {
      player.sendMessage("You can only manage one of these at a time.");
      return;
    }
    if (giveItem(player, BARREL_ITEM_ID)) {
      player.sendMessage("You take the barrel, it's not that heavy, just awkward.");
      advance(player, STAGE_HAS_BARREL);
    }
  }

  function searchWoodenCart(event) {
    const { player, objectId } = event;
    if (!CAMP_CART_OBJECT_IDS.has(objectId)) return false;
    const stage = stageOf(player);
    if (stage === STAGE_ESCAPED) {
      event.handled = true;
      player.sendMessage("You climb onto the cart and escape the camp.");
      if (!held(player, ANA_IN_A_BARREL_ITEM_ID) && !giveItem(player, ANA_IN_A_BARREL_ITEM_ID)) {
        player.sendMessage("You have no space for Ana in the barrel.");
        return;
      }
      advance(player, STAGE_RETURNED);
      moveTo(player, SHANTAY_PASS_TILE);
      return;
    }
    if (stage === STAGE_ANA_SURFACE) {
      if (!held(player, ANA_IN_A_BARREL_ITEM_ID)) return;
      event.handled = true;
      player.getInventory().deleteNumber(ANA_IN_A_BARREL_ITEM_ID, 1);
      player.sendMessage("You place Ana in the barrel carefully on the cart.");
      advance(player, STAGE_ANA_ON_CAMP_CART);
    }
  }

  function handleItemOnNpc(event) {
    const { player, npcId, itemId } = event;
    if (npcId === BEDABIN_GUARD_NPC_ID && itemId === TECHNICAL_PLANS_ITEM_ID) {
      showGuardDialogue(event);
      return;
    }
    // She is out of sight once she is in the barrel, and back when the guards have had her.
    if (itemId === BARREL_ITEM_ID && ANA_NPC_IDS.has(npcId) && stageOf(player) === STAGE_EAST_MINE) {
      event.handled = true;
      ana.squeezeIn(player);
      return;
    }
    if (itemId === TENTI_PINEAPPLE_ITEM_ID && isCaveGuard(event.npc)
      && stageOf(player) >= STAGE_HAS_PINEAPPLE && held(player, TENTI_PINEAPPLE_ITEM_ID)) {
      event.handled = true;
      startTranscript(api, player, npcId, "The Tourist Trap", stageOf(player) >= STAGE_GUARD_DISTRACTED
        ? "the-quest-for-tenti-s-using-a-second-tenti-pineapple-on-the-guard-in-the-cave"
        : PINEAPPLE_HANDOVER_VARIANT, undefined, event.npc);
    }
  }

  function handleItemOnObject(event) {
    const { player, objectId, itemId } = event;
    if (objectId === ANVIL_OBJECT_ID && (itemId === BRONZE_BAR_ITEM_ID || itemId === TECHNICAL_PLANS_ITEM_ID)) {
      event.handled = true;
      forgeResults.delete(player);
      if (canForge(player)) startTranscript(api, player, AL_SHABIM_NPC_ID, "The Tourist Trap", ANVIL_FORGE);
      return;
    }
    if (itemId === ANA_IN_A_BARREL_ITEM_ID && CAMP_CART_OBJECT_IDS.has(objectId)
      && stageOf(player) >= STAGE_ANA_SURFACE && stageOf(player) < STAGE_ANA_ON_CAMP_CART) {
      event.handled = true;
      player.getInventory().deleteNumber(ANA_IN_A_BARREL_ITEM_ID, 1);
      player.sendMessage("You place Ana in the barrel carefully on the cart.");
      advance(player, STAGE_ANA_ON_CAMP_CART);
      return;
    }
  }

  /** OSRS's skilling roll: `low` at level 1 to `high` at 99, out of 256. */
  function succeeds({ low, high }, level) {
    const clamped = Math.min(99, Math.max(1, level));
    const chance = (1 + Math.floor((low * (99 - clamped)) / 98 + (high * (clamped - 1)) / 98 + 0.5)) / 256;
    return Math.random() < chance;
  }

  function handleItemOnItem(event) {
    const { player, usedItemId: itemId, usedWithItemId: otherItemId } = event;
    const isFeather = itemId === FEATHER_ITEM_ID || otherItemId === FEATHER_ITEM_ID;
    const isTip = itemId === PROTOTYPE_DART_TIP_ITEM_ID || otherItemId === PROTOTYPE_DART_TIP_ITEM_ID;
    if (!isFeather || !isTip) return;
    event.handled = true;
    if (!held(player, FEATHER_ITEM_ID, FEATHERS_REQUIRED)) {
      player.sendMessage("You need 10 feathers to fletch the prototype dart.");
      return;
    }
    if (skillLevel(player, Skill.FLETCHING) < 10) {
      player.sendMessage("You need a Fletching level of 10 to attach the feathers.");
      return;
    }
    player.getInventory().deleteNumber(FEATHER_ITEM_ID, FEATHERS_REQUIRED);
    if (!succeeds(DART_CHANCE, skillLevel(player, Skill.FLETCHING))) {
      // Not recorded. The Wiki's guide has "30-50+" feathers brought at low Fletching, so a failure spends the ten.
      player.sendMessage("You fail to attach the feathers to the dart tip.");
      return;
    }
    player.getInventory().deleteNumber(PROTOTYPE_DART_TIP_ITEM_ID, 1);
    player.getInventory().adds(PROTOTYPE_DART_ITEM_ID, 1);
    player.getSkillManager()?.addExperiences?.(Skill.FLETCHING, DART_FLETCHING_XP);
    player.sendMessage("You successfully attach the feathers to the dart tip.");
    advance(player, STAGE_PROTOTYPE_DART);
  }

  function migrateLegacyStage(player) {
    if (player.getAttribute(STAGE_VERSION_ATTRIBUTE) === STAGE_VERSION) return;
    if (player.getAttribute(LEGACY_STAGE_VERSION_ATTRIBUTE) === STAGE_VERSION) {
      player.setAttribute(STAGE_VERSION_ATTRIBUTE, STAGE_VERSION);
      player.setAttribute(LEGACY_STAGE_VERSION_ATTRIBUTE, 0);
      return;
    }
    const legacy = stageOf(player);
    const migrated = ({ 10: STAGE_SLAVE_CLOTHES, 20: STAGE_SHABIM_TASK, 22: STAGE_SHABIM_TASK, 25: STAGE_ANA_IN_BARREL })[legacy] ?? legacy;
    if (migrated !== legacy) quest.setStage(player, migrated | 0);
    player.setAttribute(STAGE_VERSION_ATTRIBUTE, STAGE_VERSION);
  }

  function handleLogin({ player }) {
    migrateLegacyStage(player);
    ana.settle(player);
    applyVarbits(player);
    refreshQuestList(player);
  }

  quest = registerQuest(api, {
    key: "the_tourist_trap",
    name: "The Tourist Trap",
    varpId: VARP_TOURIST_TRAP,
    varpValue: nativeStage,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 2,
    xpRewards: [],
    otherRewards: [
      "4,650 XP in two chosen skills (Agility, Fletching, Smithing or Thieving)",
      "The ability to smith darts",
    ],
    buildJournal,
  });

  const ana = createAna(api, {
    startTranscript, stageOf, advance, applyVarbits,
    setStage: (player, stage) => quest.setStage(player, stage),
    retrievedAttribute: CART_ANA_RETRIEVED_ATTRIBUTE,
    stages: {
      IN_DEEP_MINE: STAGE_IN_DEEP_MINE, EAST_MINE: STAGE_EAST_MINE, ANA_IN_BARREL: STAGE_ANA_IN_BARREL,
      ANA_ON_CART: STAGE_ANA_ON_CART, ANA_SENT_UP: STAGE_ANA_SENT_UP, ANA_SURFACE: STAGE_ANA_SURFACE,
      RETURNED: STAGE_RETURNED, COMPLETE: STAGE_COMPLETE,
    },
  });
  const camp = createCamp(api, {
    ana,
    startTranscript, wearingSlaveClothes,
    isComplete: (player) => quest.isComplete(player),
    isSiadDistracted: (player) => player.getAttribute(DISTRACTED_SIAD_ATTRIBUTE) === true || quest.isComplete(player),
    enteredCamp: (player) => { if (stageOf(player) < STAGE_SHABIM_TASK) advance(player, STAGE_ENTERED_CAMP); },
  });

  api.persistAttribute(STAGE_VERSION_ATTRIBUTE, 0);
  // PlayerSave restores registered keys only; retain this input until old saves migrate.
  api.persistAttribute(LEGACY_STAGE_VERSION_ATTRIBUTE, 0);
  api.persistAttribute(SEARCHED_BOOKCASE_ATTRIBUTE, false);
  api.persistAttribute(DISTRACTED_SIAD_ATTRIBUTE, false);
  api.persistAttribute(SLAVE_TRADE_OFFERED_ATTRIBUTE, false);
  api.persistAttribute(TENT_PERMISSION_ATTRIBUTE, false);
  api.persistAttribute(XP_CHOICES_ATTRIBUTE, 0);
  api.persistAttribute(CART_ANA_RETRIEVED_ATTRIBUTE, false);
  api.persistAttribute(ESCAPING_SLAVE_ATTRIBUTE, false);

  camp.attach();
  ana.attach();
  ObstacleRunner.init(api);
  api.registerArea(new QuestActorsArea());
  api.onServerStartup(configureQuestActors);
  api.onCustomEvent("npc-dialogue:line", rememberSlaveOffer);
  api.onItemAction("Technical plans", { Read: readTechnicalPlans });
  api.onItemAction("Ana in a barrel", { Look: lookAtAna });
  api.onNpcInteraction("Bedabin Nomad Guard", { "Talk-to": showGuardDialogue });
  api.onObjectRoute(approachTentDoor);
  api.onObjectInteraction("Tent door", { "Walk-through": walkThroughTent });
  api.onCustomEvent("npc-dialogue:line", handleShabimPermission);
  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:hook", handleStartHook);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:choice", handleChoice);
  api.onCustomEvent("npc-dialogue:line", handleDriverAgreement.bind(null, stageOf, advance, MINE_CART_DRIVER_NPC_ID, COINS_ITEM_ID));
  api.onNpcDeath(handleNpcDeath);
  api.onCustomEvent("npc-drops:context", handleDropContext);
  api.onObjectInteraction("Mine door entrance", { Open: openMineDoor });
  api.onObjectInteraction("Mine cave", { "Walk through": enterDeepMine });
  api.onObjectInteraction("Bookcase", { Search: searchBookcase });
  api.onObjectInteraction("Chest", { Open: openChest });
  api.onObjectInteraction("An experimental anvil", { Use: useAnvil });
  api.onObjectInteraction("Barrel", { Search: searchBarrel, "Look-in": lookBarrel, "Look in": lookBarrel });
  api.onObjectInteraction("Wooden cart", { Search: searchWoodenCart });
  api.onItemOnNpc(handleItemOnNpc);
  api.onItemOnObject(handleItemOnObject);
  api.onItemOnItem(handleItemOnItem);
  api.onPlayerLogin(handleLogin);
};
