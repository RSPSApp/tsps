const { createCamp } = require("../touristtrap/Camp.TouristTrap");
const { createAna, ANA_NPC_IDS } = require("../touristtrap/Ana.TouristTrap");
const { ownsAnywhere } = require("../OwnedItems.Quests");
const { createCaptain } = require("../touristtrap/Captain.TouristTrap");
const { createSlave, MALE_SLAVE_NPC_IDS } = require("../touristtrap/Slave.TouristTrap");
const { createDart } = require("../touristtrap/Dart.TouristTrap");
const { createTenti } = require("../touristtrap/Tenti.TouristTrap");
const { createBarrels } = require("../touristtrap/Barrels.TouristTrap");
const { createWoodenCart } = require("../touristtrap/WoodenCart.TouristTrap");
const { createMineDoor } = require("../touristtrap/MineDoor.TouristTrap");
const { Stage } = require("../touristtrap/Stages.TouristTrap");
const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");
/**
 * The Tourist Trap (members).
 *
 * The stages are varp 197's as a recording shows them (Stages.TouristTrap): 1 Irena, 4 metal key, 5 in the camp, 8 slave
 * clothes, 9 in the mine, 11 Al Shabim's task, 12 the plans, 14-15 the prototype dart, 16 the Tenti pineapple, 17 guard
 * distracted, 18-25 Ana's barrel route, 26-27 out with the cart and 30 complete.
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
module.exports = function registerTouristTrapQuest(api) {
  const { Skill, Location, Equipment, ItemIdentifiers, NpcIdentifiers, ObjectIdentifiers, DialogueChainBuilder, ItemStatementDialogue } = api.core;
  const { registerQuest, refreshQuestList, startTranscript, giveReward } = require("../QuestRuntime");

  const IRENA_NPC_IDS = new Set([
    NpcIdentifiers.IRENA,
    NpcIdentifiers.IRENA_2,
    6233, // tourtrap_qip_irena_multi_sad
    6234, // tourtrap_qip_irena_multi_happy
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
  const VARBIT_CART_ANA = 2809;          // 0 empty cart, 1 Ana on it

  const VARP_TOURIST_TRAP = 197;

  const STAGE_VERSION_ATTRIBUTE = "the-tourist-trap:stage-version";
  const LEGACY_STAGE_VERSION_ATTRIBUTE = "quest.the_tourist_trap.stage-version";
  const STAGE_VERSION = 2;
  /**
   * What each stage of a save made before the live numbering (version 1) means now. From the plans on they are the same;
   * the bookcase had a stage of its own, live has none (the search and the captain's ramble are attributes).
   */
  const VERSION_1_STAGES = Object.freeze({
    2: Stage.METAL_KEY, 4: Stage.ENTERED_CAMP, 7: Stage.SLAVE_CLOTHES, 8: Stage.ENTERED_MINE, 9: Stage.PINEAPPLE_REQUESTED,
    10: Stage.SHABIM_TASK, 13: Stage.DART_TIP, 18: Stage.GUARD_DISTRACTED, 19: Stage.GUARD_DISTRACTED, 20: Stage.IN_EAST_MINE,
    21: Stage.ANA_IN_BARREL, 22: Stage.ANA_ON_CART, 23: Stage.ANA_ON_CART, 24: Stage.ANA_HAULED_UP, 26: Stage.ANA_ON_CAMP_CART,
  });
  const UNVERSIONED_STAGES = Object.freeze({
    10: Stage.SLAVE_CLOTHES, 20: Stage.SHABIM_TASK, 22: Stage.SHABIM_TASK, 25: Stage.ANA_IN_BARREL,
  });
  const VERSION_1_CART_ARRIVED = 23;
  const VERSION_1_SURFACE = 24;
  const VERSION_1_DRIVER_AGREED = 26;
  const VERSION_1_RETURNED = 27;
  /** Only read, from older saves (migrateLegacyStage). */
  const SLAVE_TRADE_OFFERED_ATTRIBUTE = "the-tourist-trap:slave-trade-offered";
  /** Only read, from older saves (migrateLegacyStage). */
  const TENT_PERMISSION_ATTRIBUTE = "the-tourist-trap:tent-permission";
  const XP_CHOICES_ATTRIBUTE = "the-tourist-trap:xp-choices";
  /** Only read, from older saves (barrelRouteStage). */
  const CART_ANA_RETRIEVED_ATTRIBUTE = "the-tourist-trap:cart-ana-retrieved";
  /** Only read, from older saves (barrelRouteStage). */
  const ANA_ON_LIFT_ATTRIBUTE = "the-tourist-trap:ana-on-lift";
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
  const PROTOTYPE_DART_ITEM_ID = ItemIdentifiers.PROTOTYPE_DART;
  const TENTI_PINEAPPLE_ITEM_ID = ItemIdentifiers.TENTI_PINEAPPLE;

  const MINE_CAVE_IDS = new Set([ObjectIdentifiers.MINE_CAVE, ObjectIdentifiers.MINE_CAVE_2]);
  const MINE_CAVE_DIVIDER_X = 3282;
  const TENT_ENTER_VARIANT = "the-quest-for-tenti-s-walk-through-tent-door-after-getting-permission";
  const TENT_EXIT_VARIANT = "the-quest-for-tenti-s-walk-through-tent-door-to-leave-the-tent";
  const CURTAIN_OPEN_SOUND = 59; // The cloth-door sound used by Doors.plugin.js.
  const TENT_DOOR_OBJECT_ID = ObjectIdentifiers.TENT_DOOR;
  // Active cache placement: south wall of the experimental-anvil tent.
  const TENT_DOOR_TILE = { x: 3169, y: 3046, z: 0 };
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
  const GUARDS_SEARCH = "The guards search you thoroughly as you go through the gates.";
  const [CAVE_IN_SOUND, CAVE_OUT_SOUND] = [3215, 3219]; // tt_down_stairs, tt_up_stairs
  // Both cave IDs appear on both sides of the divider. The landings are from capture 1003211.
  const WEST_CAVE_LANDING = { x: 3278, y: 9415, z: 0 };
  const EAST_CAVE_LANDING = { x: 3286, y: 9415, z: 0 };

  const START_HOOK = "quest:the-tourist-trap:start";
  /** Ana gives the player the wrought iron key. */
  const GIVE_KEY_MESSAGE_ID = "hY0BOS";
  /** Ana's post-rescue reward branch completes the quest. */
  const COMPLETE_ACTION_ID = "ByiIGp";
  /** Al Shabim replaces a lost Bedabin key. */
  const SHABIM_REPLACEMENT_KEY_MESSAGE_ID = "AgNSAO";
  /** The escaping slave is caught and turns back into the male slave. */
  const ESCAPING_SLAVE_TURNED_BACK_MESSAGE_ID = "nxSDg3";
  /** Canonical handover message shared by Talk-to and item use. */
  const PINEAPPLE_HANDOVER_MESSAGE_ID = "A30Q5M";
  const PINEAPPLE_HANDOVER_VARIANT = "the-quest-for-tenti-s-using-the-tenti-pineapple-on-the-guard-in-the-cave";
  /** First line of the deeper-mine guard conversation. */
  const GUARD_TALKED_MESSAGE_ID = "UW10f3";
  /** The two skill choice menus offer the same four skills. */
  const XP_CHOICE_SKILLS = new Map([
    ["fletching.", Skill.FLETCHING],
    ["agility.", Skill.AGILITY],
    ["smithing.", Skill.SMITHING],
    ["thieving", Skill.THIEVING],
    ["thieving.", Skill.THIEVING],
  ]);
  const QUEST_XP = 4650;
  /** Hand-ins and hand-outs live shows in a box with the item (rsprox.com 8292afa5 t6173 and t7049). */
  const ITEM_BOXES = new Map([
    [PINEAPPLE_HANDOVER_MESSAGE_ID, TENTI_PINEAPPLE_ITEM_ID],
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
  const hasDesertClothes = (player) =>
    [
      [DESERT_SHIRT_ITEM_ID, Equipment.BODY_SLOT],
      [DESERT_ROBE_ITEM_ID, Equipment.LEG_SLOT],
      [DESERT_BOOTS_ITEM_ID, Equipment.FEET_SLOT],
    ].every(([itemId, slot]) => held(player, itemId) || hasEquipped(player, slot, itemId));

  function stageOf(player) {
    return quest.getStage(player);
  }

  /** The saved stage, and after Ana's key live's 28 and 29 for the two skills. */
  function nativeStage(stage, player) {
    const chosen = stage === Stage.ESCAPED ? Math.min(2, Number(player.getAttribute(XP_CHOICES_ATTRIBUTE)) || 0) : 0;
    return chosen ? 27 + chosen : stage;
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
    const escaping = stage >= Stage.SLAVE_CLOTHES && !player.getAttribute(ESCAPING_SLAVE_ATTRIBUTE);
    setVarbit(sender, VARBIT_MINE_SLAVE, escaping ? 1 : 0);
    setVarbit(sender, VARBIT_ANA_STATE, anaIsGone(stage) ? 1 : 0);
    setVarbit(sender, VARBIT_IRENA_STATE, stage >= Stage.ESCAPED ? 1 : 0);
    setVarbit(sender, VARBIT_ANA_WINCH_BARREL, stage >= Stage.ANA_HAULED_UP ? 1 : 0);
    setVarbit(sender, VARBIT_CART_ANA, stage === Stage.ANA_ON_CAMP_CART ? 1 : 0);
  }

  /** Recorded: gone from the mine once she is in the barrel, back while it is carried from the cart to the lift. */
  const anaIsGone = (stage) => stage >= Stage.ANA_IN_BARREL && stage !== Stage.ANA_COLLECTED;

  function setVarbit(sender, varbitId, value) {
    if (sender.getVarbit(varbitId) === value) return;
    sender.sendVarbit(varbitId, value);
  }

  /** Only Irena starts the quest: whatever else a stranger does in the camp leaves it unstarted. */
  function advance(player, stage) {
    if (stageOf(player) === 0 && stage !== Stage.STARTED) return false;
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
      inventory.full();
      return false;
    }
    inventory.adds(itemId, amount);
    return inventory.getAmount(itemId) >= before + amount;
  }

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= Stage.COMPLETE) {
      return [
        "<str>I rescued Ana from the desert mining camp.</str>",
        "<str>I returned her safely to Irena.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage >= Stage.ESCAPED) {
      return ["I escaped the mining camp with Ana in a barrel.", "I must return her to <col=800000>Irena</col> south of the Shantay Pass."];
    }
    if (stage >= Stage.ANA_ON_CAMP_CART) {
      return ["Ana is on the wooden cart.", "I must escape the camp with the mine cart driver."];
    }
    if (stage >= Stage.ANA_IN_BARREL) {
      return ["Ana is hidden in a barrel.", "I must get her to the surface and onto the wooden cart."];
    }
    if (stage >= Stage.IN_EAST_MINE) {
      return ["The mine cart took me to the deeper mine.", "I need to find <col=800000>Ana</col> and put her in a barrel."];
    }
    if (stage >= Stage.GUARD_DISTRACTED) {
      return ["The guard is distracted by the Tenti pineapple.", "I should enter the deeper mine."];
    }
    if (stage >= Stage.HAS_PINEAPPLE) {
      return ["Al Shabim gave me a Tenti pineapple.", "I should use it on the guard by the cave opening."];
    }
    if (stage >= Stage.PROTOTYPE_DART) {
      return ["I have a prototype dart.", "I should bring it to <col=800000>Al Shabim</col>."];
    }
    if (stage >= Stage.DART_TIP) {
      return ["I have a prototype dart tip.", "I need to attach 10 feathers to it."];
    }
    if (stage >= Stage.HAS_PLANS) {
      return ["I have the technical plans.", "I should make a prototype dart on the experimental anvil."];
    }
    if (stage >= Stage.SHABIM_TASK) {
      return ["Al Shabim wants Captain Siad's technical plans.", "I must search his bookcase, distract him and open his chest."];
    }
    if (stage >= Stage.SLAVE_CLOTHES && (hasSlaveClothes(player) || !slave.tradeOpen(player))) {
      return ["I am disguised as a slave.", "I should talk to the guard in the mine, then report to <col=800000>Al Shabim</col>."];
    }
    if (stage >= Stage.METAL_KEY) {
      return ["I have the mining camp key.", "I should enter the camp in desert clothes and trade them for slave clothes."];
    }
    if (stage >= Stage.STARTED) {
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
      if (stageOf(player) < Stage.HAS_PINEAPPLE || stageOf(player) >= Stage.IN_EAST_MINE) return;
      if (ownsPineapple(player)) return;
      // Transcript: "Drops to ground with full inventory".
      giveReward(player, TENTI_PINEAPPLE_ITEM_ID);
      return;
    }
    if (!IRENA_NPC_IDS.has(npcId) || stageOf(player) < Stage.ESCAPED) return;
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
      if (stage >= Stage.ESCAPED && stage < Stage.COMPLETE) {
        const choices = Number(player.getAttribute(XP_CHOICES_ATTRIBUTE)) || 0;
        if (choices > 0) return "finishing-up-talking-to-irena-after-choosing-the-first-skill";
        return held(player, ANA_IN_A_BARREL_ITEM_ID)
          ? "finishing-up-talking-to-irena-while-holding-ana-in-a-barrel"
          : "finishing-up-talking-to-irena-after-rescuing-ana";
      }
      if (stage >= Stage.COMPLETE) return "standard-dialogue-after-tourist-trap";
      return "starting-off-talking-to-irena-again";
    }
    if (ANA_NPC_IDS.has(npcId)) {
      if (stage >= Stage.ANA_IN_BARREL) return "the-deeper-mine-talking-to-ana-talking-to-ana-again";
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
      if (slave.tradeOpen(player)) return "inside-the-camp-talking-to-the-male-slave-after-he-offers-to-trade";
      if (stage >= Stage.SLAVE_CLOTHES) return hasDesertClothes(player)
        ? "inside-the-camp-talking-to-the-male-slave-after-he-offers-to-trade"
        : "inside-the-camp-talking-to-the-male-slave-after-losing-the-slave-clothes";
      if (stage >= Stage.LOCK_PICKED) return "inside-the-camp-talking-to-the-male-slave-after-he-offers-to-trade";
      if (stage >= Stage.LOCK_OFFERED) return "inside-the-camp-talking-to-the-male-slave-after-he-mentions-the-handcuffs";
      return "inside-the-camp-talking-to-male-slave-by-the-mine-door-entrance";
    }
    if (isCaveGuard(npc)) {
      if (stage >= Stage.GUARD_DISTRACTED) {
        return "the-quest-for-tenti-s-talking-to-the-guard-in-the-cave-after-giving-him-the-tenti-pineapple";
      }
      if (stage === Stage.HAS_PINEAPPLE && held(player, TENTI_PINEAPPLE_ITEM_ID)) {
        return PINEAPPLE_HANDOVER_VARIANT;
      }
      return "getting-a-tenti-pineapple-talking-to-the-guard-by-the-cave-opening";
    }
    if (npcId === AL_SHABIM_NPC_ID) {
      // First: the player keeps the technical plans, which must not hide the pineapple they came back for.
      if (stage >= Stage.HAS_PINEAPPLE && stage < Stage.IN_EAST_MINE) {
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
      if (stage >= Stage.SHABIM_TASK && !held(player, BEDABIN_KEY_ITEM_ID) && stage < Stage.HAS_PLANS) {
        return "the-quest-for-tenti-s-after-losing-the-bedabin-key";
      }
      if (stage >= Stage.SHABIM_TASK || stage >= Stage.PINEAPPLE_REQUESTED) {
        return "the-quest-for-tenti-s-talking-to-al-shabim";
      }
      return "getting-into-the-camp-talking-to-al-shabim-after-accepting-to-kill-al-zaba-bhasim";
    }
    if (npcId === MERCENARY_CAPTAIN_NPC_ID) {
      return stage >= Stage.STARTED
        ? "getting-into-the-camp-talking-to-the-mercenary-captain"
        : "getting-into-the-camp-talking-to-a-mercenary";
    }
    if (npcId === CAPTAIN_SIAD_NPC_ID) {
      if (stage >= Stage.COMPLETE) return "standard-dialogue-after-the-tourist-trap";
      return "the-quest-for-tenti-s-talking-to-captain-siad";
    }
    if (npcId === MINE_CART_DRIVER_NPC_ID) return woodenCart.driverVariant(player);
    return null;
  }

  /** Answer the page's prose conditions. */
  function answerCondition({ player, npcId, text }) {
    const known = IRENA_NPC_IDS.has(npcId) || ANA_NPC_IDS.has(npcId) || MALE_SLAVE_NPC_IDS.has(npcId)
      || ESCAPING_SLAVE_NPC_IDS.has(npcId)
      || MINE_GUARD_NPC_IDS.has(npcId)
      || [AL_SHABIM_NPC_ID, MERCENARY_CAPTAIN_NPC_ID, CAPTAIN_SIAD_NPC_ID, MINE_CART_DRIVER_NPC_ID].includes(npcId);
    if (!known) return null;
    const value = String(text).toLowerCase();
    if (npcId === AL_SHABIM_NPC_ID && MATERIAL_CONDITIONS.has(value)) {
      return dart.missingMaterials(player) === MATERIAL_CONDITIONS.get(value);
    }
    const has = (itemId, amount = 1) => held(player, itemId, amount);
    // Only the sailing talk is known to distract Siad (the Wiki's quest guide), so the tricks of a dragon, a fire
    // or an escape get the page's failed answers.
    if (npcId === CAPTAIN_SIAD_NPC_ID && /the captain is distracted|captain siad is successfully distracted/.test(value)) return false;
    if (value.includes("does not have 5 coins")) return !has(ItemIdentifiers.COINS, 5);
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
    if (value.includes("already has a barrel")) return has(ItemIdentifiers.BARREL);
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
    if (value.includes("seen the sailing book")) return tenti.seenBookcase(player);
    if (value.includes("talked to al shabim about the plans")) return stageOf(player) >= Stage.SHABIM_TASK;
    if (value.includes("already had the key in the bank")) return false;
    if (value.includes("no inventory space") || value.includes("no free inventory")) {
      return player.getInventory().isFull();
    }
    return null;
  }

  function handleStartHook({ player, npcId, hook }) {
    if (!IRENA_NPC_IDS.has(npcId) || hook !== START_HOOK) return;
    if (stageOf(player) === 0) advance(player, Stage.STARTED);
  }

  function handleAction(event) {
    const { player, npcId, stepId } = event;
    if (ITEM_BOXES.has(stepId)) event.box = { items: [ITEM_BOXES.get(stepId)] };
    if (npcId === BEDABIN_GUARD_NPC_ID && event.kind === "message" && event.playing?.page === "The Tourist Trap"
      && ((event.playing.variant === TENT_ENTER_VARIANT && stepId === "kmKlpr")
        || (event.playing.variant === TENT_EXIT_VARIANT && stepId === "g5FDvo"))) {
      crossTentDoor(event, event.playing.variant === TENT_EXIT_VARIANT);
      return;
    }
    if (stepId === SHABIM_REPLACEMENT_KEY_MESSAGE_ID) {
      if (npcId !== AL_SHABIM_NPC_ID) return;
      // With no room for it, nor is he said to give it.
      if (!held(player, BEDABIN_KEY_ITEM_ID) && !giveItem(player, BEDABIN_KEY_ITEM_ID)) {
        event.handled = true;
        event.end = true;
      }
      return;
    }
    if (stepId === GIVE_KEY_MESSAGE_ID) {
      if (!IRENA_NPC_IDS.has(npcId)) return;
      // Ana is out of the barrel and off, which leaves her slot for the key.
      player.getInventory().deleteNumber(ANA_IN_A_BARREL_ITEM_ID, 1);
      if (!held(player, WROUGHT_IRON_KEY_ITEM_ID)) giveReward(player, WROUGHT_IRON_KEY_ITEM_ID);
      return;
    }
    if (stepId === ESCAPING_SLAVE_TURNED_BACK_MESSAGE_ID) {
      if (!ESCAPING_SLAVE_NPC_IDS.has(npcId)) return;
      player.setAttribute(ESCAPING_SLAVE_ATTRIBUTE, true);
      applyVarbits(player);
      return;
    }
    if (stepId === GUARD_TALKED_MESSAGE_ID) {
      if (!MINE_GUARD_NPC_IDS.has(npcId)) return;
      if (stageOf(player) >= Stage.SLAVE_CLOTHES) advance(player, Stage.ENTERED_MINE);
      return;
    }
    if (stepId === PINEAPPLE_HANDOVER_MESSAGE_ID) {
      if (!MINE_GUARD_NPC_IDS.has(npcId) || stageOf(player) !== Stage.HAS_PINEAPPLE) return;
      if (!held(player, TENTI_PINEAPPLE_ITEM_ID)) return;
      player.getInventory().deleteNumber(TENTI_PINEAPPLE_ITEM_ID, 1);
      advance(player, Stage.GUARD_DISTRACTED);
      return;
    }
    if (stepId === COMPLETE_ACTION_ID) {
      if (!IRENA_NPC_IDS.has(npcId)) return;
      if (stageOf(player) < Stage.ESCAPED || quest.isComplete(player)) return;
      player.getInventory().deleteNumber(ANA_IN_A_BARREL_ITEM_ID, 1);
      quest.complete(player);
      event.handled = true;
      event.end = true;
    }
  }

  function handleNpcDeath(event) {
    const killer = event?.killer?.isPlayer?.() ? event.killer : null;
    if (!killer) return;
    if (MERCENARY_GUARD_NPC_IDS.has(event.npcId)) {
      if (stageOf(killer) < Stage.METAL_KEY || held(killer, METAL_KEY_ITEM_ID)) return;
      if (!giveItem(killer, METAL_KEY_ITEM_ID)) {
        killer.sendMessage("The guard drops a metal key, but you have no space to pick it up.");
        return;
      }
      killer.sendMessage("The guard drops a metal key. You pick it up.");
      return;
    }
  }

  const spot = ({ x, y, z }) => [x, y, z];

  function enterDeepMine(event) {
    const { player, objectId } = event;
    if (!MINE_CAVE_IDS.has(objectId)) return false;
    const leaving = player.getLocation().getX() > MINE_CAVE_DIVIDER_X;
    // The guard minds who goes in, not a prisoner let out on the far side coming back.
    if (!leaving && stageOf(player) < Stage.GUARD_DISTRACTED) return;
    event.handled = true;
    if (ObstacleRunner.isBusy(player)) return;
    // rsprox.com 002fadcb t4158-4164 going in, 8292afa5 on the way back.
    ObstacleRunner.run({ player }, [
      { msg: [GUARDS_SEARCH, leaving ? "You walk into the darkness of the cavern..." : "You walk into the dark of the cavern..."] },
      { fade: "out" }, { sound: CAVE_IN_SOUND }, { wait: 3 },
      { tele: spot(leaving ? WEST_CAVE_LANDING : EAST_CAVE_LANDING) }, { sound: CAVE_OUT_SOUND }, { fade: "in" }, { wait: 3 },
      { msg: `${leaving ? "... and" : "And"} emerge in a different part of this huge underground complex.` },
    ]);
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

  function showGuardDialogue(event) {
    const { player } = event;
    const complete = quest.isComplete(player);
    event.handled = complete || stageOf(player) === 0 || dart.mayEnterTent(player)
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
      || (!leaving && (!dart.mayEnterTent(player) || !held(player, TECHNICAL_PLANS_ITEM_ID)))) {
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
      : dart.mayEnterTent(player) && held(player, TECHNICAL_PLANS_ITEM_ID) ? TENT_ENTER_VARIANT
      : "the-quest-for-tenti-s-walk-through-tent-door-without-permission";
    startTranscript(api, player, BEDABIN_GUARD_NPC_ID, "The Tourist Trap", variant);
  }

  function handleItemOnNpc(event) {
    const { player, npcId, itemId } = event;
    if (npcId === BEDABIN_GUARD_NPC_ID && itemId === TECHNICAL_PLANS_ITEM_ID) {
      showGuardDialogue(event);
      return;
    }
    // She is out of sight once she is in the barrel, and back when the guards have had her.
    if (itemId === BARREL_ITEM_ID && ANA_NPC_IDS.has(npcId) && stageOf(player) === Stage.IN_EAST_MINE) {
      event.handled = true;
      ana.squeezeIn(player);
      return;
    }
    if (itemId === TENTI_PINEAPPLE_ITEM_ID && isCaveGuard(event.npc)
      && stageOf(player) >= Stage.HAS_PINEAPPLE && held(player, TENTI_PINEAPPLE_ITEM_ID)) {
      event.handled = true;
      startTranscript(api, player, npcId, "The Tourist Trap", stageOf(player) >= Stage.GUARD_DISTRACTED
        ? "the-quest-for-tenti-s-using-a-second-tenti-pineapple-on-the-guard-in-the-cave"
        : PINEAPPLE_HANDOVER_VARIANT, undefined, event.npc);
    }
  }

  /** OSRS's skilling roll: `low` at level 1 to `high` at 99, out of 256. */
  function succeeds({ low, high }, level) {
    const clamped = Math.min(99, Math.max(1, level));
    const chance = (1 + Math.floor((low * (99 - clamped)) / 98 + (high * (clamped - 1)) / 98 + 0.5)) / 256;
    return Math.random() < chance;
  }

  /** Saves made before the live stage values: version 1's own numbers, or the older ones without a version. */
  function migrateLegacyStage(player) {
    if ((Number(player.getAttribute(STAGE_VERSION_ATTRIBUTE)) || 0) >= STAGE_VERSION) return;
    const versioned = player.getAttribute(STAGE_VERSION_ATTRIBUTE) === 1 || player.getAttribute(LEGACY_STAGE_VERSION_ATTRIBUTE) === 1;
    const saved = stageOf(player);
    let stage = (versioned ? undefined : UNVERSIONED_STAGES[saved]) ?? barrelRouteStage(player, saved) ?? VERSION_1_STAGES[saved] ?? saved;
    // The slave used to offer the trade without his chains picked.
    if (stage === Stage.ENTERED_CAMP && player.getAttribute(SLAVE_TRADE_OFFERED_ATTRIBUTE) === true) stage = Stage.LOCK_PICKED;
    // The tent's permission was an attribute; live gives it a stage.
    if (stage === Stage.HAS_PLANS && player.getAttribute(TENT_PERMISSION_ATTRIBUTE) === true) stage = Stage.DART_AGREED;
    if (stage !== saved) quest.setStage(player, stage);
    player.setAttribute(LEGACY_STAGE_VERSION_ATTRIBUTE, 0);
    player.setAttribute(STAGE_VERSION_ATTRIBUTE, STAGE_VERSION);
  }

  /** The barrel route's old stages: whether the cart's barrel was searched used to be an attribute. */
  function barrelRouteStage(player, saved) {
    const carrying = ownsAnywhere(api, player, ANA_IN_A_BARREL_ITEM_ID);
    if (player.getAttribute(ANA_ON_LIFT_ATTRIBUTE) === true && (saved === VERSION_1_CART_ARRIVED || saved === VERSION_1_SURFACE)) return Stage.ANA_ON_LIFT;
    if (saved === VERSION_1_CART_ARRIVED && player.getAttribute(CART_ANA_RETRIEVED_ATTRIBUTE) === true) return carrying ? Stage.ANA_COLLECTED : Stage.ANA_ON_LIFT;
    if (saved === VERSION_1_SURFACE && carrying) return Stage.ANA_PICKED_UP;
    if (saved === VERSION_1_DRIVER_AGREED) woodenCart.agree(player);
    if (saved === VERSION_1_RETURNED) return Stage.ESCAPED;
    return undefined;
  }

  function handleLogin({ player }) {
    migrateLegacyStage(player);
    ana.settle(player);
    applyVarbits(player);
    slave.showAttempts(player);
    refreshQuestList(player);
  }

  quest = registerQuest(api, {
    key: "the_tourist_trap",
    name: "The Tourist Trap",
    varpId: VARP_TOURIST_TRAP,
    varpValue: nativeStage,
    startedValue: Stage.STARTED,
    completionValue: Stage.COMPLETE,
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
  });
  const tenti = createTenti(api, { startTranscript, stageOf, advance, giveItem });
  const camp = createCamp(api, {
    ana,
    startTranscript, wearingSlaveClothes,
    isComplete: (player) => quest.isComplete(player),
    isSiadDistracted: (player) => tenti.siadDistracted(player) || quest.isComplete(player),
    enteredCamp: (player) => { if (stageOf(player) < Stage.SHABIM_TASK) advance(player, Stage.ENTERED_CAMP); },
  });

  const captain = createCaptain(api, { stageOf, advance });
  const slave = createSlave(api, {
    startTranscript, stageOf, advance, succeeds, guards: camp.guards,
    setEscaping: (player, escaping) => { player.setAttribute(ESCAPING_SLAVE_ATTRIBUTE, !escaping); applyVarbits(player); },
  });
  const dart = createDart(api, { startTranscript, stageOf, advance, succeeds, giveItem, ownsPineapple });
  const barrels = createBarrels(api, { startTranscript, stageOf, advance, giveItem });
  const woodenCart = createWoodenCart(api, { startTranscript, stageOf, advance, giveItem });
  const mineDoor = createMineDoor(api, {
    stageOf, advance, guards: camp.guards,
    passesAsSlave: (player) => wearingSlaveClothes(player) || quest.isComplete(player),
    stopsWithAna: ana.stopsAtMineDoor,
  });

  api.persistAttribute(STAGE_VERSION_ATTRIBUTE, 0);
  // PlayerSave restores registered keys only; retain this input until old saves migrate.
  api.persistAttribute(LEGACY_STAGE_VERSION_ATTRIBUTE, 0);
  api.persistAttribute(SLAVE_TRADE_OFFERED_ATTRIBUTE, false);
  api.persistAttribute(TENT_PERMISSION_ATTRIBUTE, false);
  api.persistAttribute(XP_CHOICES_ATTRIBUTE, 0);
  api.persistAttribute(CART_ANA_RETRIEVED_ATTRIBUTE, false);
  api.persistAttribute(ANA_ON_LIFT_ATTRIBUTE, false);
  api.persistAttribute(ESCAPING_SLAVE_ATTRIBUTE, false);

  camp.attach();
  ana.attach();
  captain.attach();
  slave.attach();
  mineDoor.attach();
  tenti.attach();
  barrels.attach();
  woodenCart.attach();
  dart.attach();
  ObstacleRunner.init(api);
  api.registerArea(new QuestActorsArea());
  api.onServerStartup(configureQuestActors);
  api.onItemAction("Technical plans", { Read: readTechnicalPlans });
  api.onItemAction("Ana in a barrel", { Look: lookAtAna });
  api.onNpcInteraction("Bedabin Nomad Guard", { "Talk-to": showGuardDialogue });
  api.onObjectRoute(approachTentDoor);
  api.onObjectInteraction("Tent door", { "Walk-through": walkThroughTent });
  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:hook", handleStartHook);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:choice", handleChoice);
  api.onNpcDeath(handleNpcDeath);
  api.onObjectInteraction("Mine cave", { "Walk through": enterDeepMine });
  api.onItemOnNpc(handleItemOnNpc);
  api.onPlayerLogin(handleLogin);
};
