/**
 * Olaf's Quest (members).
 *
 * The words come from the "Olaf's Quest" transcript page. What each step does, when, and with which
 * ids comes from these rsprox recordings, cited below by tick:
 *   OA https://rsprox.com/recordings/5c233a3a07df4e2fa5e7d38ec2bddf4c
 *   OB https://rsprox.com/recordings/262fc23ac5d74db8bb3016c683aefb16
 *   OL https://rsprox.com/recordings/9834b296c050474f88565f5f718f2e42
 *   OE https://rsprox.com/recordings/e8d95320d9fb458fa9a45d11a81be8ae
 * "Ours" marks what none of them shows. The cavern itself is in olafsquest/Cavern.OlafsQuest.js.
 *
 * Stages (varbit 3534 "olaf_quest_var"): 10 asked for logs, 20 carvings made, 30 both presents
 * delivered, 40 damp planks given, 50 fire lit, 60 Sven's map given, 70 inside the Brine Rat Cavern,
 * 80 complete.
 */
module.exports = function registerOlafsQuestQuest(api) {
  const {
    Animation,
    ChatType,
    CountdownTask,
    Graphic,
    Item,
    ItemIdentifiers,
    Location,
    NpcIdentifiers,
    ObjectDefinition,
    ObjectIdentifiers,
    Skill,
    TaskManager,
  } = api.core;
  const { registerQuest, refreshQuestList, questStartMessage } = require("../QuestRuntime");
  const createScenes = require("../olafsquest/Scenes.OlafsQuest");
  const createCavern = require("../olafsquest/Cavern.OlafsQuest");
  const createChats = require("../olafsquest/Chat.OlafsQuest");
  const { ownsAnywhere } = require("../OwnedItems.Quests");
  const { ignoreInputWhenDue } = require("../../objects/ArriveDelay");
  const { isFoodItem } = require("../../items/Food.plugin.js");
  const woodcutting = require("../../skills/Woodcutting.plugin.js");

  const OLAF_NPC_ID = NpcIdentifiers.OLAF_HRADSON; // 4488
  const PAGE = "Olaf's Quest";
  const VOLF_NPC_ID = NpcIdentifiers.VOLF_OLAFSON; // 4489
  const INGRID_NPC_ID = NpcIdentifiers.INGRID_HRADSON; // 4490

  const WINDSWEPT_TREE_OBJECT_ID = ObjectIdentifiers.WINDSWEPT_TREE_2; // 18137
  const FIRE_OBJECT_ID = ObjectIdentifiers.FIRE_14; // 14169
  const OLAF_FIRE_BASE_OBJECT_ID = 14170; // fire pit, "Use-Logs" (no identifier)
  const EMBERS_OBJECT_ID = ObjectIdentifiers.EMBERS; // 14171
  const OLAF_MULTI_FIRE_OBJECT_ID = 14172; // multi-loc, no identifier
  const FIRE_OBJECT_IDS = new Set([
    FIRE_OBJECT_ID,
    OLAF_FIRE_BASE_OBJECT_ID,
    EMBERS_OBJECT_ID,
    OLAF_MULTI_FIRE_OBJECT_ID,
  ]);
  const CAVE_EXIT_OBJECT_IDS = new Set([
    ObjectIdentifiers.CAVE_37, // 23157
    ObjectIdentifiers.CAVE_38, // 23158
  ]);

  const DAMP_PLANKS_ITEM_ID = ItemIdentifiers.DAMP_PLANKS; // 11031
  const CRUDE_CARVING_ITEM_ID = ItemIdentifiers.CRUDE_CARVING; // 11032
  const CRUDER_CARVING_ITEM_ID = ItemIdentifiers.CRUDER_CARVING; // 11033
  const SVENS_LAST_MAP_ITEM_ID = ItemIdentifiers.SVENS_LAST_MAP; // 11034
  const WINDSWEPT_LOGS_ITEM_ID = ItemIdentifiers.WINDSWEPT_LOGS; // 11035
  const TINDERBOX_ITEM_ID = ItemIdentifiers.TINDERBOX; // 590
  const SPADE_ITEM_ID = ItemIdentifiers.SPADE; // 952
  const BREAD_ITEM_ID = ItemIdentifiers.BREAD; // 2309
  const SHARK_ITEM_ID = ItemIdentifiers.SHARK; // 385
  const COINS_ITEM_ID = ItemIdentifiers.COINS; // 995
  const RUBY_ITEM_ID = ItemIdentifiers.RUBY; // 1603

  const OLAF_STAGE_VARBIT = 3534; // varp 994 bits 0-10
  const OLAF_VOLF_VARBIT = 3535; // 1 handed over, 2 thanked
  const OLAF_INGRID_VARBIT = 3536; // 1 handed over, 2 thanked
  const OLAF_EMBERS_VARBIT = 3537; // 1 embers, 0 fire

  // Stage values (Quest Helper step keys 10..70; cache completion threshold 80).
  const STAGE_STARTED = 10;
  const STAGE_LOGS_GIVEN = 20;
  const STAGE_PRESENTS_DELIVERED = 30;
  const STAGE_PLANKS_GIVEN = 40;
  const STAGE_FIRE_LIT = 50;
  const STAGE_MAP_GIVEN = 60;
  const STAGE_IN_CAVE = 70;
  const STAGE_COMPLETE = 80;

  const WINDSWEPT_TREE_TILE = { x: 2748, y: 3734 };
  /** The pit's floor: the recordings land within a tile of this (OA t2421, OB t11145, OE t8242). */
  const CAVE_LANDING_TILE = { x: 2697, y: 10120 };
  /** Ours: no recording leaves by the cave mouth. */
  const CAVE_EXIT_TILE = { x: 2726, y: 3731 };

  const CHOP_TICKS = 4;
  const LANDING_GRAPHIC_ID = 245;
  const LANDING_SOUND = 3553;
  const FIRE_ANIMATION_ID = 733;
  const FIRE_SOUND = 2596;

  const POST_VARIANT = "standard-dialogue-after-the-graveyard"; // his own page, after the quest
  const TRIALS_INCOMPLETE_VARIANT = "starting-off-if-the-fremennik-trials-has-not-been-completed";
  const START_VARIANT = "starting-off-if-the-fremennik-trials-has-been-completed";
  const NO_LOGS_VARIANT = "starting-off-talking-to-olaf-again-without-the-windswept-logs";
  const LOGS_VARIANT = "starting-off-talking-to-olaf-with-the-windswept-logs";
  const DELIVERING_VARIANT = "delivering-the-presents-talking-to-olaf-again";
  const INGRID_DELIVER_VARIANT = "delivering-the-presents-ingrid-s-present";
  const INGRID_AGAIN_VARIANT = "delivering-the-presents-ingrid-s-present-talking-to-ingrid-again";
  const VOLF_DELIVER_VARIANT = "delivering-the-presents-volf-s-present";
  const VOLF_AGAIN_VARIANT = "delivering-the-presents-volf-s-present-talking-to-volf-again";
  const PLANS_VARIANT = "talking-to-olaf-after-the-presents-have-been-delivered";
  const COLD_VARIANT =
    "talking-to-olaf-after-the-presents-have-been-delivered-talking-to-olaf-again-if-the-fire-has-not-lighten-up";
  const AFTERWARDS_VARIANT =
    "talking-to-olaf-after-the-presents-have-been-delivered-talking-to-olaf-afterwards";
  const AFTER_MAP_VARIANT =
    "talking-to-olaf-after-the-presents-have-been-delivered-talking-to-olaf-again-after-getting-sven-s-last-map";
  const RECLAIM_MAP_VARIANT =
    "talking-to-olaf-after-the-presents-have-been-delivered-talking-to-olaf-again-after-getting-sven-s-last-map-reclaiming-back-the-map-if-lost";
  // Condition step ids on the delivering-the-presents page. A run of conditions plays only its first true one, so the
  // talk is put together here (selectSteps): Ingrid's half, then Volf's.
  const INGRID_NOT_DELIVERED_CONDITION_ID = "F3uj3T";
  const INGRID_DELIVERED_CONDITION_ID = "2OfZ4k";
  const VOLF_NOT_DELIVERED_CONDITION_ID = "5JJakl";
  const VOLF_DELIVERED_CONDITION_ID = "EObsHe";

  // Action/message step ids.
  const CARVE_ACTION_ID = "-sunJY"; // "Olaf carves furiously." -> carvings
  const BREAD_RECEIVE_ACTION_ID = "cWJG2g"; // Ingrid's present thank-you
  const SHARK_RECEIVE_ACTION_ID = "sQYWRb"; // Volf's present thank-you
  const PLANKS_RECEIVE_ACTION_ID = "X7TD0c"; // damp planks for the fire
  const MAP_HANDOVER_ACTION_ID = "C8kt_f"; // "Olaf hands you the map."
  const MAP_RECLAIM_ACTION_ID = "ScOeTx"; // Sven's last map, reclaimed

  // The lines on which live hands things over, takes them and moves the quest along.
  const START_LINE =
    "Wow, you must have pretty good eyes to be able to see a single tree from the water during a heavy storm.";
  const CARVED_LINE = "Done!";
  const GIVE_INGRID_LINE = "Certainly! Here it is. He sends his best wishes along with it.";
  const INGRID_THANKS_LINE =
    "Well, since you have come such a long way, you can have this. I baked it this morning, so it's still nice and fresh.";
  const GIVE_VOLF_LINE = "Right here. Enjoy!";
  const VOLF_THANKS_LINE =
    "Wait! Here, take this. I was going to have it for my lunch, but I suppose you can have it in payment.";
  const PLANKS_LINE = "Well, at least give me the map like you promised!";
  /**
   * Lines the transcript spaces otherwise than live does since revision 243 (OA t1791-2330, OB, OE). In revision 242
   * (b2614bb21a4d4a9c917e44aaf5e3671b t21165-21653) they had no space after the dots, as the transcript.
   */
  const RECORDED_WORDS = new Map([
    ["I've been sitting here ever since, trying to think of a way to make my family proud, and if you will help me...I think I have a way.",
      "I've been sitting here ever since, trying to think of a way to make my family proud, and if you will help me... I think I have a way."],
    ["...accident.", "... accident."],
    ["Yes...great eyes...they run in the family.", "Yes... great eyes... they run in the family."],
    ["Thanks! Enjoy your new...thing!", "Thanks! Enjoy your new... thing!"],
    ["So...cold...need...fire.", "So... cold... need... fire."],
    ["I won't...go...anywhere. I don't...care if I...freeze.", "I won't... go... anywhere. I don't... care if I... freeze."],
    ["I'd rather...die...than suffer...the shame.", "I'd rather... die... than suffer... the shame."],
    ["Just get the...fire burning. Use...these.", "Just get the... fire burning. Use... these."],
    ["Too...cold...to...hear...whining.", "Too... cold... to... hear... whining."],
    ["Well, okay...but could I have a little of that food first? I've had nothing but seaweed and biscuits for the past week.",
      "Well, okay... but could I have a little of that food first? I've had nothing but seaweed and biscuits for the past week."],
  ]);
  /** Volf's first line between the Trials and this quest, on his own page (8178bcaa8c4b4d9f9894032732487ada t3598). */
  const VOLF_GREETING = "Hello there. Enjoying the view?";
  const VOLF_GREETING_HEAD = 588;
  /** The player's head on the food option (OA t2338). */
  const FOOD_OPTION_HEAD = 588;
  const FOOD_OPTION_TEXT = "Alright, here, have some food. Now give me the map.";
  const REFUSE_OPTION_TEXT = "Not a chance.";
  const ATE_LINE = "Oh... That was a banquet compared to the stuff I've been living off.";
  const MAP_CONFESSION_LINE =
    "Well, regardless, you've more than earned this map. It was the last one my grandfather, Sven the Helmsman, ever made.";

  const BITS_ATTRIBUTE = "quest.olafs_quest.bits";
  const BIT_INGRID_DELIVERED = 1 << 0;
  const BIT_VOLF_DELIVERED = 1 << 1;
  const BIT_WALKWAY_1 = 1 << 2;
  const BIT_WALKWAY_2 = 1 << 3;
  const BIT_WALL_OPEN = 1 << 4;
  // 1 << 5 marked an opened gate and 1 << 6 a started fight in older saves.
  const BIT_ULFRIC_KILLED = 1 << 7;

  /** The carving is handed over and the food for it is still to come. */
  const BIT_INGRID_OWES = 1 << 8;
  const BIT_VOLF_OWES = 1 << 9;

  let quest;

  function bitsOf(player) {
    return Number(player.getAttribute(BITS_ATTRIBUTE)) || 0;
  }

  function hasBit(player, bit) {
    return (bitsOf(player) & bit) !== 0;
  }

  function setBit(player, bit) {
    player.setAttribute(BITS_ATTRIBUTE, bitsOf(player) | bit);
  }

  function clearBit(player, bit) {
    player.setAttribute(BITS_ATTRIBUTE, bitsOf(player) & ~bit);
  }

  const held = (player, itemId, amount = 1) =>
    player.getInventory().getAmount(itemId) >= amount;

  const owned = (player, itemId) => ownsAnywhere(api, player, itemId);

  /** Gives an item the player has no copy of, under them if the bag is full. */
  function giveOnce(player, itemId) {
    if (owned(player, itemId)) return;
    player.getInventory().forceAdd(player, new Item(itemId, 1));
  }

  function skillLevel(player, skill) {
    return Number(player.getSkillManager().getCurrentLevel(skill)) || 0;
  }

  function sendVarbit(player, varbitId, value) {
    player.getPacketSender().sendVarbit(varbitId, value | 0);
  }

  function near(player, tile, radius) {
    const location = player.getLocation();
    return Math.abs(location.getX() - tile.x) <= radius && Math.abs(location.getY() - tile.y) <= radius;
  }

  /** Waits for the F2P quest registry's answer (first boolean wins). */
  function fremennikTrialsComplete(player) {
    const request = { player, key: "fremennik_trials", complete: null };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  /**
   * The player-resolved id: placed multi-locs (the Olaf fire) report their raw id,
   * but the client and the object's actions use the varbit child (Embers/Fire).
   */
  function resolvedObjectId(event) {
    if (event.definition?.id != null) return event.definition.id;
    if (event.object) {
      const definition = ObjectDefinition.forPlayer(event.object.getId(), event.player);
      if (definition) return definition.id;
    }
    return event.objectId;
  }

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>Olaf Hradson asked me to help him win back his family's</str>",
        "<str>respect after his shipwreck near Rellekka.</str>",
        "<str>I delivered his carvings, lit his fire and took up the map</str>",
        "<str>of his grandfather, Sven the Helmsman.</str>",
        "<str>In the Brine Rat Cavern I solved the picture wall, crossed</str>",
        "<str>the walkway and defeated the undead captain Ulfric, claiming</str>",
        "<str>Sven's treasure.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage <= 0) {
      return [
        "I can start this quest by speaking to <col=800000>Olaf Hradson</col>",
        "north-east of <col=800000>Rellekka</col>.",
        "",
        "I must have completed <col=800000>The Fremennik Trials</col>.",
      ];
    }
    const lines = [
      "<str>Olaf Hradson asked me to help him win back his family's</str>",
      "<str>respect after his shipwreck near Rellekka.</str>",
      "",
    ];
    if (stage < STAGE_PRESENTS_DELIVERED) {
      lines.push("I need to chop <col=800000>windswept logs</col> from the tree east of Olaf");
      lines.push("and take the carvings to his wife and son in Rellekka.");
    } else if (stage < STAGE_PLANKS_GIVEN) {
      lines.push("I delivered the carvings and should return to <col=800000>Olaf</col>.");
    } else if (stage < STAGE_FIRE_LIT) {
      lines.push("Olaf gave me <col=800000>damp planks</col>; I should use them on his");
      lines.push("<col=800000>embers</col> and light the fire with a tinderbox.");
    } else if (stage < STAGE_MAP_GIVEN) {
      lines.push("The fire is lit; I should talk to <col=800000>Olaf</col> and claim his map.");
    } else if (stage < STAGE_IN_CAVE) {
      lines.push("I have <col=800000>Sven's last map</col>; I should dig beside the");
      lines.push("<col=800000>windswept tree</col> to enter the cavern.");
    } else {
      lines.push("In the <col=800000>Brine Rat Cavern</col> I must solve the picture wall,");
      lines.push("repair the walkway, open the gate and claim Sven's treasure.");
    }
    return lines;
  }

  /** The coins, then the rubies one by one; what does not fit lands under the player (OA t2774). */
  function grantReward(player) {
    player.getSkillManager().addExperiences(Skill.DEFENCE, 12000);
    const inventory = player.getInventory();
    inventory.forceAdd(player, new Item(COINS_ITEM_ID, 20000));
    for (let index = 0; index < 4; index++) inventory.forceAdd(player, new Item(RUBY_ITEM_ID, 1));
  }

  function selectOlafVariant(player) {
    if (quest.isComplete(player)) return POST_VARIANT;
    const stage = quest.getStage(player);
    if (stage <= 0) {
      return fremennikTrialsComplete(player) ? START_VARIANT : TRIALS_INCOMPLETE_VARIANT;
    }
    if (stage < STAGE_LOGS_GIVEN) {
      return held(player, WINDSWEPT_LOGS_ITEM_ID) ? LOGS_VARIANT : NO_LOGS_VARIANT;
    }
    if (stage < STAGE_PRESENTS_DELIVERED) return DELIVERING_VARIANT;
    if (stage < STAGE_PLANKS_GIVEN) return PLANS_VARIANT;
    if (stage < STAGE_FIRE_LIT) return COLD_VARIANT;
    if (stage < STAGE_MAP_GIVEN) return AFTERWARDS_VARIANT;
    if (!owned(player, SVENS_LAST_MAP_ITEM_ID) && stage < STAGE_IN_CAVE) {
      return RECLAIM_MAP_VARIANT;
    }
    return AFTER_MAP_VARIANT;
  }

  /**
   * The item pages document that destroyed carvings/planks are replaced by Olaf
   * ("you will need to see Olaf Hradson to get another/some more"). Reissue only
   * the present that has not been delivered yet, so a delivered present is not
   * duplicated. The transcript has no dedicated replacement branch, so this
   * happens when the next Olaf conversation begins.
   */
  function restoreLostQuestItems(player) {
    const stage = quest.getStage(player);
    if (stage === STAGE_LOGS_GIVEN) {
      if (!hasBit(player, BIT_INGRID_DELIVERED)) giveOnce(player, CRUDE_CARVING_ITEM_ID);
      if (!hasBit(player, BIT_VOLF_DELIVERED)) giveOnce(player, CRUDER_CARVING_ITEM_ID);
    } else if (stage === STAGE_PLANKS_GIVEN) {
      giveOnce(player, DAMP_PLANKS_ITEM_ID);
    }
  }

  /** A ::quest reset leaves the second-varp bits behind; drop them once the stage is back to 0. */
  function forgetIfReset(player) {
    if (quest.getStage(player) > 0) return;
    if (bitsOf(player) !== 0) player.setAttribute(BITS_ATTRIBUTE, 0);
    cavern.reset(player);
  }

  /**
   * Whether the quest has a talk for its three with this player: always with Olaf, with his wife and son while there is a
   * carving to hand over and after it. Without it they are the villagers they were (ours: no public recording).
   */
  function hasTalk(player, npcId) {
    if (npcId === OLAF_NPC_ID) return true;
    const present = {
      [INGRID_NPC_ID]: [BIT_INGRID_DELIVERED, CRUDE_CARVING_ITEM_ID],
      [VOLF_NPC_ID]: [BIT_VOLF_DELIVERED, CRUDER_CARVING_ITEM_ID],
    }[npcId];
    const stage = quest.getStage(player);
    if (!present || stage < STAGE_LOGS_GIVEN || quest.isComplete(player)) return false;
    return stage > STAGE_LOGS_GIVEN || hasBit(player, present[0]) || held(player, present[1]);
  }

  /** Which transcript variant each speaker plays, by quest stage. */
  function selectVariant({ npcId, player }) {
    forgetIfReset(player);
    if (npcId === OLAF_NPC_ID) {
      restoreLostQuestItems(player);
      return selectOlafVariant(player);
    }
    const stage = quest.getStage(player);
    if (npcId === INGRID_NPC_ID) {
      if (quest.isComplete(player)) return "after-olaf-s-quest";
      if (!hasTalk(player, npcId)) {
        return fremennikTrialsComplete(player)
          ? "after-the-fremennik-trials-but-before-olaf-s-quest"
          : "before-and-during-the-fremennik-trials";
      }
      const delivering = hasBit(player, BIT_INGRID_DELIVERED)
        ? hasBit(player, BIT_INGRID_OWES)
        : stage === STAGE_LOGS_GIVEN && held(player, CRUDE_CARVING_ITEM_ID);
      return delivering ? INGRID_DELIVER_VARIANT : INGRID_AGAIN_VARIANT;
    }
    if (npcId === VOLF_NPC_ID) {
      if (quest.isComplete(player)) return "after-olaf-s-quest";
      if (!hasTalk(player, npcId)) {
        return fremennikTrialsComplete(player)
          ? "after-the-fremennik-trials-but-before-olaf-s-quest"
          : "before-the-fremennik-trials";
      }
      const delivering = hasBit(player, BIT_VOLF_DELIVERED)
        ? hasBit(player, BIT_VOLF_OWES)
        : stage === STAGE_LOGS_GIVEN && held(player, CRUDER_CARVING_ITEM_ID);
      return delivering ? VOLF_DELIVER_VARIANT : VOLF_AGAIN_VARIANT;
    }
    return null;
  }

  /** Answer the present-delivery prose conditions on Olaf's delivering variant. */
  function answerCondition({ npcId, player, stepId }) {
    if (npcId !== OLAF_NPC_ID) return null;
    if (stepId === INGRID_NOT_DELIVERED_CONDITION_ID) return !hasBit(player, BIT_INGRID_DELIVERED);
    if (stepId === INGRID_DELIVERED_CONDITION_ID) return hasBit(player, BIT_INGRID_DELIVERED);
    if (stepId === VOLF_NOT_DELIVERED_CONDITION_ID) return !hasBit(player, BIT_VOLF_DELIVERED);
    if (stepId === VOLF_DELIVERED_CONDITION_ID) return hasBit(player, BIT_VOLF_DELIVERED);
    return null;
  }

  /** Both halves of "So, how did my wife like her carving?", each as its present stands. */
  function selectSteps(player, steps) {
    const halves = steps.filter((step) => step.type === "condition" && answerCondition({ npcId: OLAF_NPC_ID, player, stepId: step.id }) !== null);
    if (!halves.length) return steps;
    return [
      ...steps.slice(0, steps.indexOf(halves[0])),
      ...halves.filter((step) => answerCondition({ npcId: OLAF_NPC_ID, player, stepId: step.id })).flatMap((step) => step.steps),
    ];
  }

  /** Their other talks are left to whoever has them. */
  function talkTo(event) {
    const { player } = event;
    const npcId = event.npcId ?? event.npc?.getId();
    if (!hasTalk(player, npcId)) return false;
    return chats.talk({ player, npc: event.npc, npcId }, (steps) => selectSteps(player, steps));
  }

  /**
   * The food option says its own words, then carries on below the refusal's "you've more than earned
   * this map" (OA t2338-2391). The page writes that as a jump, which would play the refusal as well.
   */
  function handleMenu(event) {
    if (event.npcId !== OLAF_NPC_ID || !Array.isArray(event.options)) return;
    const food = event.options.find((option) => option.text === FOOD_OPTION_TEXT);
    const refusal = event.options.find((option) => option.text === REFUSE_OPTION_TEXT);
    const shared = refusal?.steps.findIndex((step) => step.text === MAP_CONFESSION_LINE) ?? -1;
    if (!food || shared < 0) return;
    event.options = event.options.map((option) => option !== food ? option : {
      ...food,
      steps: [
        { player: FOOD_OPTION_TEXT, expression: FOOD_OPTION_HEAD },
        ...food.steps.filter((step) => step.type !== "jump"),
        ...refusal.steps.slice(shared + 1),
      ],
    });
  }

  /** Ours: the last food in the pack, which is what OA t2342 takes (slot 16, past bread and a shark). */
  function takeFood(player) {
    const inventory = player.getInventory();
    const slot = inventory.getItems().findLastIndex((item) => isFoodItem(item?.getId()));
    if (slot >= 0) inventory.deleteAtSlot(slot, 1); // without food he still gives the map
  }

  /** False when the carving is no longer there to give. */
  function giveCarving(player, itemId, bit, owesBit, varbitId) {
    if (hasBit(player, bit)) return true;
    if (!held(player, itemId)) return false;
    player.getInventory().deleteNumber(itemId, 1);
    setBit(player, bit | owesBit);
    sendVarbit(player, varbitId, 1);
    markPresentDelivered(player);
    return true;
  }

  function thank(player, owesBit, varbitId, itemId) {
    if (!hasBit(player, owesBit)) return;
    clearBit(player, owesBit);
    sendVarbit(player, varbitId, 2);
    player.getInventory().forceAdd(player, new Item(itemId, 1));
  }

  /**
   * What happens as each line shows, and only for the speaker whose page it is on. False ends the talk there, before the
   * line: what it hands over is gone.
   */
  const LINE_EFFECTS = {
    [OLAF_NPC_ID]: {
      // OA t1843, OB t10522, OE t7746, b2614bb21a4d4a9c917e44aaf5e3671b t21212
      [START_LINE]: (player) => {
        if (quest.getStage(player) >= STAGE_STARTED) return;
        quest.setStage(player, STAGE_STARTED);
        player.sendMessage(questStartMessage(player, "Olaf's Quest"));
      },
      // OA t1921
      [CARVED_LINE]: (player) => {
        if (quest.getStage(player) !== STAGE_STARTED || !held(player, WINDSWEPT_LOGS_ITEM_ID)) return false;
        player.getInventory().deleteNumber(WINDSWEPT_LOGS_ITEM_ID, 1);
        player.getInventory().forceAdd(player, new Item(CRUDE_CARVING_ITEM_ID, 1));
        player.getInventory().forceAdd(player, new Item(CRUDER_CARVING_ITEM_ID, 1));
        quest.setStage(player, STAGE_LOGS_GIVEN);
        return true;
      },
      // OA t2282, OE t8133: with the player's own line.
      [PLANKS_LINE]: (player) => {
        if (quest.getStage(player) !== STAGE_PRESENTS_DELIVERED) return;
        quest.setStage(player, STAGE_PLANKS_GIVEN);
        player.getInventory().forceAdd(player, new Item(DAMP_PLANKS_ITEM_ID, 1));
      },
      // OA t2342
      [ATE_LINE]: takeFood,
    },
    [INGRID_NPC_ID]: {
      // OA t2040, t2052
      [GIVE_INGRID_LINE]: (player) =>
        giveCarving(player, CRUDE_CARVING_ITEM_ID, BIT_INGRID_DELIVERED, BIT_INGRID_OWES, OLAF_INGRID_VARBIT),
      [INGRID_THANKS_LINE]: (player) =>
        thank(player, BIT_INGRID_OWES, OLAF_INGRID_VARBIT, BREAD_ITEM_ID),
    },
    [VOLF_NPC_ID]: {
      // The carving, the stage and then the embers: Olaf's fire dies down as his son takes it (OA t2100, OB t10879, OE t8025).
      [GIVE_VOLF_LINE]: (player) => {
        if (hasBit(player, BIT_VOLF_DELIVERED)) return true;
        if (!held(player, CRUDER_CARVING_ITEM_ID)) return false;
        giveCarving(player, CRUDER_CARVING_ITEM_ID, BIT_VOLF_DELIVERED, BIT_VOLF_OWES, OLAF_VOLF_VARBIT);
        sendVarbit(player, OLAF_EMBERS_VARBIT, 1);
        return true;
      },
      [VOLF_THANKS_LINE]: (player) =>
        thank(player, BIT_VOLF_OWES, OLAF_VOLF_VARBIT, SHARK_ITEM_ID),
    },
  };

  function handleLine(event) {
    if (event.npcId === VOLF_NPC_ID && event.text === VOLF_GREETING) event.expression = VOLF_GREETING_HEAD;
    if (event.playing?.page !== PAGE) return;
    const effect = LINE_EFFECTS[event.npcId]?.[event.text];
    if (effect) event.before = () => effect(event.player);
    event.text = RECORDED_WORDS.get(event.text) ?? event.text;
  }

  function markPresentDelivered(player) {
    if (
      hasBit(player, BIT_INGRID_DELIVERED) &&
      hasBit(player, BIT_VOLF_DELIVERED) &&
      quest.getStage(player) < STAGE_PRESENTS_DELIVERED
    ) {
      quest.setStage(player, STAGE_PRESENTS_DELIVERED);
    }
  }

  /** The page's boxes, and the hand-overs the lines above already did. */
  function handleAction(event) {
    const { player, stepId } = event;
    if (stepId === CARVE_ACTION_ID) {
      event.box = { statement: true };
    } else if (stepId === BREAD_RECEIVE_ACTION_ID || stepId === SHARK_RECEIVE_ACTION_ID || stepId === PLANKS_RECEIVE_ACTION_ID) {
      event.handled = true;
    } else if (stepId === MAP_HANDOVER_ACTION_ID) {
      event.box = { items: [SVENS_LAST_MAP_ITEM_ID] };
      if (quest.getStage(player) !== STAGE_FIRE_LIT) return;
      giveOnce(player, SVENS_LAST_MAP_ITEM_ID);
      quest.setStage(player, STAGE_MAP_GIVEN);
    } else if (stepId === MAP_RECLAIM_ACTION_ID) {
      event.handled = true;
      giveOnce(player, SVENS_LAST_MAP_ITEM_ID);
    }
  }

  function handleCaveExit(event) {
    const { player } = event;
    if (!CAVE_EXIT_OBJECT_IDS.has(event.objectId) && !CAVE_EXIT_OBJECT_IDS.has(event.definition?.id)) {
      return false;
    }
    if (quest.getStage(player) < STAGE_IN_CAVE) return false;
    player.moveTo(new Location(CAVE_EXIT_TILE.x, CAVE_EXIT_TILE.y, 0));
    return true;
  }

  /** The axe to chop with, or null with the reason said. */
  function choppingAxe(player) {
    const refuse = (text) => {
      player.sendMessage(text);
      return null;
    };
    const axe = woodcutting.findBestUsableAxe(player);
    if (!axe) return refuse("You need an axe to chop down this tree.");
    if (skillLevel(player, Skill.WOODCUTTING) < 50) return refuse("You need a Woodcutting level of 50 to chop this tree.");
    if (held(player, WINDSWEPT_LOGS_ITEM_ID)) return refuse("You already have some windswept logs.");
    if (player.getInventory().getFreeSlots() <= 0) return refuse("Your inventory is too full to hold any more logs."); // ours
    return axe;
  }

  /** OA t1876-1880, OB t10571-10575, OE t7780-7784. */
  function chop(player) {
    const axe = choppingAxe(player);
    if (!axe) return;
    const place = chats.placeOf(player);
    player.performAnimation(new Animation(axe.animationId));
    player.getPacketSender().sendTypedMessage(ChatType.SPAM, "You swing your axe at the tree.");
    // Keyed to the player's action: walking away stops the chop.
    TaskManager.submit(new CountdownTask(player.getIndex(), CHOP_TICKS, () => {
      if (chats.gone(player, place)) return;
      scenes.stopAnimation(player);
      if (!choppingAxe(player)) return; // a boost ran out, or the axe or the room is gone
      player.getInventory().adds(WINDSWEPT_LOGS_ITEM_ID, 1);
      player.sendMessage("You get some logs from the windswept tree.");
    }));
  }

  function handleChop(event) {
    const { player } = event;
    if (event.objectId !== WINDSWEPT_TREE_OBJECT_ID && event.definition?.id !== WINDSWEPT_TREE_OBJECT_ID) {
      return false;
    }
    if (quest.getStage(player) < STAGE_STARTED) return false;
    // Two ticks after the last step too, and nothing else (rsprox.net 711 t8156-8164).
    if (quest.isComplete(player)) chats.arrive(player, () => player.sendMessage("Olaf Hradson has all the logs he needs for now."));
    else if (choppingAxe(player)) chats.arrive(player, () => chop(player));
    return true;
  }

  /** Spade "Dig" beside the windswept tree drops into the cavern. */
  function handleDig(event) {
    const { player } = event;
    if (event.itemId !== SPADE_ITEM_ID) return false;
    if (!near(player, WINDSWEPT_TREE_TILE, 8)) return false;
    if (quest.getStage(player) < STAGE_MAP_GIVEN) {
      player.sendMessage("You shovel some snow. Congratulations!");
      return true;
    }
    if (scenes.isPlaying(player)) return true;
    // OA t2414-2425, OB t11138-11149. Spade.plugin.js has played the dig and its sound already.
    let landed = false;
    const reachCave = () => {
      if (quest.getStage(player) < STAGE_IN_CAVE) quest.setStage(player, STAGE_IN_CAVE);
    };
    scenes.play(player, {
      2: () => player.sendMessage("You dig a hole..."),
      3: () => scenes.fade(player, true),
      6: () => {
        const offset = () => Math.floor(Math.random() * 3) - 1;
        player.moveTo(new Location(CAVE_LANDING_TILE.x + offset(), CAVE_LANDING_TILE.y + offset(), 0));
        landed = true;
      },
      7: () => {
        player.sendMessage("...and fall into a dark and slimy pit!");
        reachCave();
        player.performGraphic(Graphic.delayed(LANDING_GRAPHIC_ID, 20, 124));
        scenes.sound(player, LANDING_SOUND);
        scenes.fade(player, false);
      },
      10: () => scenes.closeFade(player),
    }, {
      busy: [0, 10], // OE t8236-8246
      music: true, // the cavern's song starts as the screen is back (OA t2425, OB t11149, OE t8246)
      cancel: () => {
        scenes.closeFade(player);
        if (landed) reachCave(); // leaving the tick after landing must not lose the way out
      },
    });
    return true;
  }

  /** Whether the player can light the fire, saying why not. */
  function canLightFire(player) {
    const stage = quest.getStage(player);
    let refusal = null;
    if (stage < STAGE_PLANKS_GIVEN || stage >= STAGE_FIRE_LIT) refusal = "You have no reason to do that.";
    else if (!held(player, TINDERBOX_ITEM_ID)) refusal = "You need a tinderbox to light the fire.";
    else if (skillLevel(player, Skill.FIREMAKING) < 40) refusal = "You need a Firemaking level of 40 to light this fire.";
    if (refusal) player.sendMessage(refusal);
    return !refusal;
  }

  function lightOlafFire(player, slot) {
    const inventory = player.getInventory();
    if (inventory.getItems()[slot]?.getId() !== DAMP_PLANKS_ITEM_ID || !canLightFire(player)) return;
    // OA t2304-2306. A relog between the two ticks leaves the planks gone; Olaf has more.
    scenes.play(player, {
      0: () => {
        inventory.deleteAtSlot(slot, 1);
        scenes.animate(player, FIRE_ANIMATION_ID);
      },
      2: () => {
        scenes.stopAnimation(player);
        if (!canLightFire(player)) { // ours: a boost ran out
          giveOnce(player, DAMP_PLANKS_ITEM_ID);
          return;
        }
        sendVarbit(player, OLAF_EMBERS_VARBIT, 0);
        quest.setStage(player, STAGE_FIRE_LIT);
        scenes.sound(player, FIRE_SOUND);
        chats.textBox(player, "You managed to get the fire going!");
      },
    }, { cancel: () => scenes.stopAnimation(player) });
  }

  function handleItemOnObject(event) {
    const { player, itemId } = event;
    const objectId = resolvedObjectId(event);
    if (itemId === DAMP_PLANKS_ITEM_ID && FIRE_OBJECT_IDS.has(objectId)) {
      event.handled = true;
      if (canLightFire(player)) chats.arrive(player, () => lightOlafFire(player, event.itemSlot)); // walked up to: OB t11042-11044, OE t8145-8147
      return;
    }
    cavern.itemOnObject(event, objectId);
  }

  function handleLogout({ player }) {
    scenes.cancel(player, true);
    cavern.logout(player);
  }

  function handleLogin({ player }) {
    forgetIfReset(player);
    refreshQuestList(player);
  }

  /** Re-send the sibling varbits the stage sync does not carry after the login bootstrap. */
  function syncExtraVarbits({ player }) {
    const stage = quest.getStage(player);
    const embers = stage >= STAGE_PRESENTS_DELIVERED
      ? stage < STAGE_FIRE_LIT
      : hasBit(player, BIT_VOLF_DELIVERED);
    sendVarbit(player, OLAF_EMBERS_VARBIT, embers ? 1 : 0);
    if (hasBit(player, BIT_INGRID_DELIVERED)) {
      sendVarbit(player, OLAF_INGRID_VARBIT, hasBit(player, BIT_INGRID_OWES) ? 1 : 2);
    }
    if (hasBit(player, BIT_VOLF_DELIVERED)) {
      sendVarbit(player, OLAF_VOLF_VARBIT, hasBit(player, BIT_VOLF_OWES) ? 1 : 2);
    }
    cavern.syncVarbits(player);
  }

  api.persistAttribute(BITS_ATTRIBUTE, 0);
  const scenes = createScenes(api);
  const chats = createChats(api, { page: PAGE, scenes });
  const cavern = createCavern(api, {
    quest: () => quest,
    scenes,
    chats,
    stages: { IN_CAVE: STAGE_IN_CAVE },
    bits: {
      has: hasBit,
      set: setBit,
      owns: owned,
      WALKWAY_1: BIT_WALKWAY_1,
      WALKWAY_2: BIT_WALKWAY_2,
      WALL_OPEN: BIT_WALL_OPEN,
      ULFRIC_KILLED: BIT_ULFRIC_KILLED,
    },
  });

  quest = registerQuest(api, {
    combatNpcIds: () => [cavern.ULFRIC_ID],
    key: "olafs_quest",
    name: "Olaf's Quest",
    varpId: 994,
    varbitId: OLAF_STAGE_VARBIT,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 1,
    xpRewards: [{ skillId: Skill.DEFENCE.getIndex(), amount: 12000, label: "Defence" }],
    // OA t2774, OB t11879, OL t916, OE t8978.
    rewardText: ["1 Quest Point", "12,000 Defence XP", "20,000 Coins", "4 Rubies", "Brine Rat Cavern Access"],
    scrollItemId: ItemIdentifiers.KEY_12, // 11039
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    completionJingleId: 152,
    completionJingleLengthMs: 6325,
    buildJournal,
    onReward: grantReward,
  });

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  chats.listen("npc-dialogue:action", handleAction);
  chats.listen("npc-dialogue:menu", handleMenu);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  chats.attach();
  for (const name of ["Olaf Hradson", "Ingrid Hradson", "Volf Olafson"]) api.onNpcInteraction(name, { "Talk-to": talkTo });
  ignoreInputWhenDue(api);
  api.onObjectInteraction("Windswept tree", { "Chop down": handleChop });
  api.onObjectInteraction("Cave", { Exit: handleCaveExit });
  api.onItemAction("Spade", { Dig: handleDig });
  api.onItemOnObject(handleItemOnObject, { noted: false });
  api.onPlayerLogout(handleLogout);
  api.onPlayerLogin(handleLogin);
  api.onCustomEvent("player:bootstrap-complete", syncExtraVarbits);
};
