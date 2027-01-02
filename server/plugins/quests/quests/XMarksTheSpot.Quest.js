/**
 * X Marks the Spot. Capture evidence: docs/quests/x-marks-the-spot/README.md and
 * docs/f2p-coastal-parity.md (rsprox 20260815T221841 rev 240, 20261016T092607 and
 * 20261022T184907 rev 241).
 */
const { rewardSlot } = require("../../interface/RewardItem");

module.exports = function registerXMarksTheSpotQuest(api) {
  const { giveReward } = require("../QuestRuntime");
  const { Animation, ItemIdentifiers, NpcIdentifiers, WorldDefinition, ItemStatementDialogue, DialogueChainBuilder, Sound, Sounds } = api.core;
  const { registerQuest, refreshQuestList, startTranscript, getRegisteredQuests, questStartMessage } = require("../QuestRuntime");

  const VEOS_NPC_ID = NpcIdentifiers.VEOS; // 8484, "veos_visible"
  /** Veos in each form his varbits show, in Lumbridge and Port Sarim: travel options and the amulet. */
  const SARIM_VEOS_NPC_IDS = new Set([
    VEOS_NPC_ID,
    NpcIdentifiers.VEOS_3, // 8630, "veos_visible_travel"
    NpcIdentifiers.VEOS_4, // 10723, "veos_visible_amulet"
    NpcIdentifiers.VEOS_5, // 10724, "veos_visible_travel_amulet"
  ]);

  const LUMBRIDGE_VISIBILITY = 12151;
  const SARIM_VISIBILITY = 12148;
  const PISCARILIUS_VISIBILITY = 12146;
  const PREVIOUS_DISTANCE_VARBIT = 8064;
  const PREVIOUS_COORD_VARP = 3697;
  const CLUE_TEXT_INTERFACE = 203;
  const MAP_INTERFACE = 267;
  const HOT_COLD_SCRIPT = 6473;
  const COIN_REWARD_VARBIT = 8065;
  const LAMP_REWARD_VARBIT = 8066;
  const CLUE_REWARD_VARBIT = 8258;
  const VARP_X_MARKS = 2111; // "cluequest_main"
  const VARBIT_X_MARKS = 8063; // "cluequest", bits 0-5
  const ZEAH_VISITED_VARBIT = 4897; // "zeah_playerhasvisited"
  const AMULET_VARBIT = 12150; // "veos_amulet"
  const ALREADY_MET_VARBIT = 12152; // "cluequest_veos_already_met"
  const KOUREND_ROUTES = new Set(["kourend-piscarilius", "kourend-landsend", "kourend-sarim"]);
  // The Wiki places Veos' departure at Fuggy's earthquake, when AKD reaches 12.
  // Both dock Herbert parents show from 12; completed Sarim captures confirm Veos is gone.
  // No recording establishes the midquest departure tick at Piscarilius.
  const AKD_KEY = "a_kingdom_divided";
  const AKD_HERBERT_STAGE = 12;

  const STAGE_FIRST_CLUE = 1;
  const STAGE_SECOND_CLUE = 2;
  const STAGE_THIRD_CLUE = 3;
  const STAGE_FOURTH_CLUE = 4;
  const STAGE_CASKET = 5;
  const STAGE_COMPLETE = 6;

  const TREASURE_SCROLL_1 = ItemIdentifiers.TREASURE_SCROLL; // 23067
  const TREASURE_SCROLL_2 = ItemIdentifiers.TREASURE_SCROLL_2; // 23068
  const MYSTERIOUS_ORB = ItemIdentifiers.MYSTERIOUS_ORB_2; // 23069
  const TREASURE_SCROLL_3 = ItemIdentifiers.TREASURE_SCROLL_3; // 23070
  const ANCIENT_CASKET = ItemIdentifiers.ANCIENT_CASKET; // 23071
  const ANTIQUE_LAMP = ItemIdentifiers.ANTIQUE_LAMP_21; // 23072
  const BEGINNER_SCROLL_BOX = ItemIdentifiers.SCROLL_BOX_BEGINNER_; // 24361
  const SPADE = ItemIdentifiers.SPADE; // 952
  const COINS = ItemIdentifiers.COINS; // 995

  const LAMP_XP = 300;
  const DIG_ANIMATION = 830;
  const DIG_SOUND = 1470;
  /** The item box each dig shows. The third one shows the second scroll's model (all three captures). */
  const DIG_BOX_ITEMS = new Map([
    [STAGE_FIRST_CLUE, TREASURE_SCROLL_2],
    [STAGE_SECOND_CLUE, MYSTERIOUS_ORB],
    [STAGE_THIRD_CLUE, TREASURE_SCROLL_2],
  ]);
  /**
   * "You show the ... to Veos." boxes by transcript step id. The first clue's shows the third
   * scroll's model (rsprox 20260815T221841 tick 468); the others show what the player carries.
   */
  const SHOW_BOX_ITEMS = new Map([
    ["LwCVJ0", TREASURE_SCROLL_3],
    ["o1ZFeh", TREASURE_SCROLL_2],
    ["lPfEU9", MYSTERIOUS_ORB],
    ["J70ben", TREASURE_SCROLL_3],
  ]);
  /** The orb's synth by temperature, the history_key sounds the clue scroll devices also play. */
  const ORB_SOUNDS = new Map([
    ["incredibly hot", 1197], ["very hot", 1200], ["hot", 1200], ["warm", 1202],
    ["cold", 1198], ["very cold", 1199], ["incredibly cold", 1199],
  ]);

  /** Chat head animations on the captured lines, by what is said. */
  const CHATHEAD_ANIMATIONS = new Map([
    ["Hello there.", 567],
    ["The name's Veos. I'm a treasure hunter from the wonderous Kingdom of Great Kourend.", 589],
    ["Across the sea to the far west. It is a truly magnificent place.", 589],
    ["I am here on a bit of a hunt. The hunt for treasure. Back in my home of Great Kourend I came across a scroll. I believe it will lead me to something of great value.", 591],
    ["I'm here on a bit of a treasure hunt. Back in Kourend I came across a scroll. I believe it will lead me to something of great value.", 590],
    ["Alas, I've hit a bit of a blocker. The scroll has led me here but as I don't really know the area, I'm not sure what to do next.", 590],
    ["Hmmm. Maybe you can. You probably know this area better than I do. You might be able to work the scroll out. I'll be able to reward you if you help.", 590],
    ["Take this scroll. It should lead you to the treasure I seek. Once you've found it, meet me at my ship. It's docked at the northernmost pier in Port Sarim.", 590],
    ["You'll probably want a spade, I find they're pretty much always needed when it comes to hunting treasure. Check the general store if you don't have one.", 590],
    ["I'll be sticking around here a little longer before heading back to my ship. If you need extra guidance with anything, just let me know and I'll see what I can do.", 590],
    ["Good luck.", 567],
    ["How's the treasure hunt going?", 554],
    ["This is the scroll I gave you. I don't know how to solve it I'm afraid. Maybe look for someone called Bob?", 589],
    ["Ready to help with this treasure hunt?", 554],
    ["Excellent. I'll take it off your hands now.", 567],
    ["Brilliant. This is just what I was looking for. Thank you so much for your help.", 568],
    ["Oh err... nothing important. Just something that might be of use to me back in Great Kourend.", 593],
    ["Anyway, as promised, a reward for you.", 567],
    ["Anyway, I'd best be getting back to Great Kourend. I'm sure I'll be back here before long though, there's always more treasure to be found.", 569],
    ["If you ever fancy visiting the kingdom, come find me here. I'm more than happy to take you there. Consider it an extra thank you for your help.", 569],
    // The player's.
    ["Who are you?", 554],
    ["Great Kourend? Where's that?", 554],
    ["Interesting. So what brings you to Lumbridge?", 554],
    ["Can I help?", 554],
    ["Sounds good, what should I do?", 567],
    ["Awesome. Anything else I should know?", 554],
    ["Okay, thanks Veos.", 567],
    ["Hello Veos.", 567],
    ["Let's talk about my quest.", 588],
    ["I could do with some extra help.", 588],
    ["Hello Veos. What brings you to Lumbridge?", 554],
    ["What do you need me to do?", 554],
    ["I found the treasure!", 567],
    ["No problem. So what is this treasure anyway?", 554],
    ["If you say so...", 575],
    ["Sounds great, thanks Veos.", 567],
    ["Hmm... Must have been the wind.", 575],
    ["Anyway, this must be the treasure that Veos is after. I should take it to him. If I remember right, he's docked at the northernmost pier in Port Sarim.", 569],
    ["I don't think Veos would want me to open his treasure. I should take it to him. If I remember right, he's docked at the northernmost pier in Port Sarim.", 590],
  ]);

  const PAGE = "X Marks the Spot";
  const FIRST_CLUE_TEXT =
    "Within the town of Lumbridge lives a man named Bob. He walks out of his door and takes 1 step east, 7 steps north, 5 steps west and 1 step south. Once he arrives, he digs a hole and buries his treasure.";
  const CIPHER_TEXT = "ESBZOPS QJH QFO";

  const START_VARIANT_NOT_VISITED = "starting-off-if-the-player-has-not-visited-great-kourend-before";
  const START_VARIANT_VISITED = "starting-off-if-the-player-has-visited-great-kourend-before";
  const RETAKE_SCROLL_VARIANT =
    "starting-off-talking-to-veos-again-if-the-player-previously-did-not-have-inventory-space-for-the-treasure-scroll";
  const LOST_ITEM_VARIANT = "talking-to-veos-after-losing-an-item";
  // "finishing-up" is also a variant on the "Client of Kourend",
  // "Client of Kourend/Historical" and "Dragon Slayer II" pages, all of which the
  // Veos id index lists before X Marks, so it must name its page.
  const FINISHING_VARIANT = { page: PAGE, variant: "finishing-up" };
  /** Port Sarim's own talk, before the quest for a player Veos has not sailed, and after it. */
  const SARIM_FIRST_VARIANT = "standard-dialogue-at-port-sarim-first-time";
  const POST_QUEST_VARIANT = "standard-dialogue-at-port-sarim-subsequent-dialogue";
  const CASKET_REFUSAL_VARIANT = "attempting-to-open-the-ancient-casket";
  const LAST_DIG_VARIANT = "digging-the-last-clue";

  const CLUE_VARIANT_BY_STAGE = new Map([
    [STAGE_FIRST_CLUE, "talking-to-veos-after-receiving-the-first-clue"],
    [STAGE_SECOND_CLUE, "talking-to-veos-after-receiving-the-second-clue"],
    [STAGE_THIRD_CLUE, "talking-to-veos-after-receiving-the-third-clue"],
    [STAGE_FOURTH_CLUE, "talking-to-veos-after-receiving-the-fourth-clue"],
  ]);
  const CLUE_ITEM_BY_STAGE = new Map([
    [STAGE_FIRST_CLUE, TREASURE_SCROLL_1],
    [STAGE_SECOND_CLUE, TREASURE_SCROLL_2],
    [STAGE_THIRD_CLUE, MYSTERIOUS_ORB],
    [STAGE_FOURTH_CLUE, TREASURE_SCROLL_3],
  ]);

  // Condition step ids on the "X Marks the Spot" page.
  const NO_SPACE_CONDITION_IDS = new Set(["eWfCON", "mr8wL6", "72KzXR"]);
  // Action/message step ids.
  const RECEIVE_SCROLL_ACTION_ID = "vNA0zu";
  const RECEIVE_SCROLL_MESSAGE_ID = "6c4VUj";
  const LOST_ITEM_MESSAGE_ID = "dwNSh0";
  const HAND_IN_CASKET_MESSAGE_ID = "HSuTNF";
  const COMPLETE_ACTION_ID = "03vD77";
  const LAST_DIG_MESSAGE_ID = "TS1Ekm";

  const AWAITING_SCROLL_ATTRIBUTE = "x-marks-the-spot:awaiting-scroll";
  const ACCEPTED_ATTRIBUTE = "x-marks-the-spot:accepted";
  const HANDED_CASKET_ATTRIBUTE = "x-marks-the-spot:handed-casket";
  const PREVIOUS_DISTANCE_ATTRIBUTE = "x-marks-the-spot:previous-distance";
  const PREVIOUS_COORD_ATTRIBUTE = "x-marks-the-spot:previous-coord";
  const LAMP_USED_ATTRIBUTE = "x-marks-the-spot:lamp-used";
  const CLUE_BOX_STATE_ATTRIBUTE = "x-marks-the-spot:clue-box-state";
  const CLUE_BOX_PENDING = 1;
  const CLUE_BOX_CLAIMED = 2;
  /** Live's veos_amulet: set by the first sail to or from Kourend after the quest. */
  const AMULET_ATTRIBUTE = "x-marks-the-spot:amulet";
  /** Live's cluequest_veos_already_met: the player knew Kourend when they accepted. */
  const ALREADY_MET_ATTRIBUTE = "x-marks-the-spot:already-met";
  /** Either of the two above before it is first written, and so in saves from before they were kept. */
  const UNRECORDED = -1;

  // Wiki Map:X Marks the Spot pins, each dug from the tiles next to it. The third is the
  // Wiki's 3108,3264 moved one south: captures dig it from both 3108,3262 and 3109,3264.
  const DIG_SPOTS = new Map([
    [STAGE_FIRST_CLUE, { x: 3230, y: 3210 }],
    [STAGE_SECOND_CLUE, { x: 3203, y: 3212 }],
    [STAGE_THIRD_CLUE, { x: 3108, y: 3263 }],
    [STAGE_FOURTH_CLUE, { x: 3077, y: 3260 }],
  ]);
  const CASKET_DIG_SPOT = { x: 3077, y: 3260 };

  const lampPending = new WeakMap();
  const endings = new WeakSet();

  let quest;

  const held = (player, itemId) => player.getInventory().getAmount(itemId) > 0;
  const banked = (player, itemId) =>
    (player.getBanks?.() ?? []).some((bank) => Number(bank?.getAmount?.(itemId)) > 0);
  const ownsItem = (player, itemId) => held(player, itemId) || banked(player, itemId);
  const clueBoxState = (player) => Number(player.getAttribute(CLUE_BOX_STATE_ATTRIBUTE)) || 0;
  const atPortSarim = (location) => Boolean(location) && location.z === 0 &&
    location.x >= 2950 && location.x <= 3120 && location.y >= 3150 && location.y <= 3350;

  function setClueBoxState(player, state) {
    player.setAttribute(CLUE_BOX_STATE_ATTRIBUTE, state);
    player.getPacketSender().sendVarbit(CLUE_REWARD_VARBIT, state === CLUE_BOX_CLAIMED ? 1 : 0);
  }

  /** Give the beginner box only when the player does not already own one. */
  function grantClueBox(player) {
    const inventory = player.getInventory();
    const before = inventory.getAmount(BEGINNER_SCROLL_BOX);
    if (before > 0 || banked(player, BEGINNER_SCROLL_BOX) || inventory.getFreeSlots() < 1) return false;
    inventory.adds(BEGINNER_SCROLL_BOX, 1);
    return inventory.getAmount(BEGINNER_SCROLL_BOX) > before;
  }

  /** Grant once, or defer until Veos is spoken to again. Claimed is set only on a real grant. */
  function settleClueBox(player) {
    if (clueBoxState(player) === CLUE_BOX_CLAIMED) return false;
    if (grantClueBox(player)) {
      setClueBoxState(player, CLUE_BOX_CLAIMED);
      return true;
    }
    if (clueBoxState(player) !== CLUE_BOX_PENDING) setClueBoxState(player, CLUE_BOX_PENDING);
    return false;
  }

  /** The persisted attribute is authoritative; 8066 is only a mirror. */
  function mirrorLampState(player) {
    const used = Number(player.getAttribute(LAMP_USED_ATTRIBUTE)) === 1;
    player.getPacketSender().sendVarbit(LAMP_REWARD_VARBIT, used ? 1 : 0);
    return used;
  }

  /** A completed save with no state predates this state and was always marked claimed. */
  function syncClueBoxState(player) {
    let state = clueBoxState(player);
    if (state === 0) {
      state = CLUE_BOX_CLAIMED;
      player.setAttribute(CLUE_BOX_STATE_ATTRIBUTE, state);
    }
    player.getPacketSender().sendVarbit(CLUE_REWARD_VARBIT, state === CLUE_BOX_CLAIMED ? 1 : 0);
    return state;
  }

  /** Port Sarim Veos Talk-to after completion: reclaim an unused lamp and settle a pending box. */
  function recoverVeosRewards(player) {
    const used = mirrorLampState(player);
    const inventory = player.getInventory();
    // No lamp to reclaim after a completion without experience (a league quest pack).
    if (!used && !quest.experienceWithheld(player) && !ownsItem(player, ANTIQUE_LAMP) && inventory.getFreeSlots() >= 1) {
      const before = inventory.getAmount(ANTIQUE_LAMP);
      inventory.adds(ANTIQUE_LAMP, 1);
      if (inventory.getAmount(ANTIQUE_LAMP) <= before) return;
    }
    if (syncClueBoxState(player) === CLUE_BOX_PENDING) settleClueBox(player);
  }

  function handleVeosTalk(event) {
    const location = event.location ?? event.npc?.getLocation?.();
    if (event.clickType !== 1 || !atPortSarim(location)) return;
    if (!SARIM_VEOS_NPC_IDS.has(event.npcId)) return;
    if (quest.getStage(event.player) < STAGE_COMPLETE) return;
    recoverVeosRewards(event.player);
  }

  const onTile = (player, tile) => {
    const location = player.getLocation();
    return Math.abs(location.getX() - tile.x) <= 1 && Math.abs(location.getY() - tile.y) <= 1 && location.getZ() === 0;
  };

  function awaitingScroll(player) {
    return Number(player.getAttribute(AWAITING_SCROLL_ATTRIBUTE)) === 1;
  }

  function hasVisitedKourend(player) {
    return (player.getPacketSender().getVarbit?.(ZEAH_VISITED_VARBIT) ?? 0) > 0;
  }

  function isLumbridgeNpc(npc) {
    const location = npc?.getLocation?.();
    return location ? location.getX() >= 3150 : null;
  }

  const accepted = (player) => Number(player.getAttribute(ACCEPTED_ATTRIBUTE)) === 1;
  /** Live starts the quest on "Yes.", a stage before the scroll: its journal opens from there. */
  const startedFromYes = (player) => quest.getStage(player) >= STAGE_FIRST_CLUE || accepted(player);

  function wireStage(stage, player) {
    if (stage >= STAGE_COMPLETE) return 8;
    if (stage === STAGE_CASKET) return player.getAttribute(HANDED_CASKET_ATTRIBUTE) ? 7 : 6;
    return stage > 0 ? stage + 1 : player.getAttribute(ACCEPTED_ATTRIBUTE) ? 1 : 0;
  }

  function herbertTookOver(player) {
    const akd = getRegisteredQuests().find((entry) => entry.key === AKD_KEY);
    return (akd?.getStage(player) ?? 0) >= AKD_HERBERT_STAGE;
  }

  function ensureVeos(player) {
    const stage = quest.getStage(player);
    const sender = player.getPacketSender();
    const departed = herbertTookOver(player);
    sender.sendVarbit(LUMBRIDGE_VISIBILITY, stage < STAGE_CASKET ? 2 : 0);
    // Veos wears the casket's amulet (Wiki), but not on completion: live keeps him plain until he
    // next sails the player to or from Kourend (20261016T092607 tick 3759, 20261022T184907 tick
    // 5223), and completed accounts that never sailed log in with him plain.
    const amulet = stage >= STAGE_COMPLETE && Number(player.getAttribute(AMULET_ATTRIBUTE)) === 1;
    sender.sendVarbit(AMULET_VARBIT, amulet ? 1 : 0);
    // Parent 1063: 1 amulet, 3 plain, Talk-to only; 2 and 4 add Port Piscarilius and Land's End once
    // the player has sailed to Kourend (cache multinpc; rsprox local 1001445 logs in visited with 4,
    // then 2 after this quest; 1001998 and 1002104 with 2).
    const travel = hasVisitedKourend(player) ? 1 : 0;
    sender.sendVarbit(SARIM_VISIBILITY, departed ? 0 : (amulet ? 1 : 3) + travel);
    // Parent 2147 resolves 1 to the amulet form, 2 to the plain form, and 0 to no NPC.
    sender.sendVarbit(PISCARILIUS_VISIBILITY, departed ? 0 : amulet ? 1 : 2);
  }

  /** A completed player Veos has sailed sees the amulet from then on. */
  function wearAmulet(player) {
    if (quest.getStage(player) >= STAGE_COMPLETE) player.setAttribute(AMULET_ATTRIBUTE, 1);
  }

  function handleVisibilityStageChanged({ player, key }) {
    if (player && (key === AKD_KEY || key === "x_marks_the_spot")) ensureVeos(player);
  }

  /**
   * Client of Kourend's first sail there, or any login of a player who has made it, so it is no
   * sail after the quest. It only gives the amulet to a completion saved before the amulet was
   * kept, which already showed it; later completions wait for `ferries:arrived`.
   */
  function handleKourendVisited({ player }) {
    if (!player) return;
    if (Number(player.getAttribute(AMULET_ATTRIBUTE)) === UNRECORDED) wearAmulet(player);
    ensureVeos(player);
  }

  function handleShipArrived({ player, route }) {
    if (!player || !KOUREND_ROUTES.has(route)) return;
    wearAmulet(player);
    ensureVeos(player);
  }

  // ==========================================================================
  // Stage / item flow
  // ==========================================================================

  function recordAlreadyMet(player) {
    player.setAttribute(ALREADY_MET_ATTRIBUTE, hasVisitedKourend(player) ? 1 : 0);
  }

  function sendAlreadyMet(player) {
    if (Number(player.getAttribute(ALREADY_MET_ATTRIBUTE)) === 1) player.getPacketSender().sendVarbit(ALREADY_MET_VARBIT, 1);
  }

  /** "Yes." to the start prompt: the quest is on before the scroll changes hands. */
  function acceptQuest(player) {
    if (accepted(player)) return;
    player.setAttribute(ACCEPTED_ATTRIBUTE, 1);
    player.getPacketSender().sendVarbit(VARBIT_X_MARKS, 1);
    recordAlreadyMet(player);
    sendAlreadyMet(player);
    player.sendMessage(questStartMessage(player, "X Marks the Spot"));
    refreshQuestList(player);
  }

  function giveStartScroll(player) {
    if (quest.getStage(player) > 0) return;
    if (player.getInventory().getFreeSlots() < 1) return;
    player.getInventory().adds(TREASURE_SCROLL_1, 1);
    player.setAttribute(AWAITING_SCROLL_ATTRIBUTE, 0);
    quest.setStage(player, STAGE_FIRST_CLUE);
    ensureVeos(player);
  }

  /** The scroll/orb Veos hands back for the stage the player is on. */
  function lostItemId(player) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_CASKET) return TREASURE_SCROLL_3;
    return CLUE_ITEM_BY_STAGE.get(stage) ?? TREASURE_SCROLL_1;
  }

  function handleAction(event) {
    const { player, npcId, stepId } = event;
    if (!SARIM_VEOS_NPC_IDS.has(npcId)) return;
    if (stepId === RECEIVE_SCROLL_ACTION_ID) {
      giveStartScroll(player);
      event.text = "Veos has given you a scroll.";
      event.box = { items: [TREASURE_SCROLL_1] };
      return;
    }
    if (stepId === RECEIVE_SCROLL_MESSAGE_ID) {
      giveStartScroll(player);
      event.box = { items: [TREASURE_SCROLL_1] };
      return;
    }
    if (stepId === LOST_ITEM_MESSAGE_ID) {
      const itemId = lostItemId(player);
      const name = itemId === MYSTERIOUS_ORB ? "a mysterious orb" : "a treasure scroll";
      if (!held(player, itemId) && player.getInventory().getFreeSlots() >= 1) {
        player.getInventory().adds(itemId, 1);
      }
      event.text = `Veos has given you ${name}.`;
      event.box = { items: [itemId] };
      return;
    }
    if (stepId === HAND_IN_CASKET_MESSAGE_ID) {
      if (!held(player, ANCIENT_CASKET)) {
        if (player.getAttribute(HANDED_CASKET_ATTRIBUTE)) { event.handled = true; return; }
        event.handled = true; event.end = true; return;
      }
      player.getInventory().deleteNumber(ANCIENT_CASKET, 1);
      player.setAttribute(HANDED_CASKET_ATTRIBUTE, 1);
      quest.setStage(player, STAGE_CASKET);
      event.box = { items: [ANCIENT_CASKET] };
      return;
    }
    if (stepId === LAST_DIG_MESSAGE_ID) { event.box = { items: [ANCIENT_CASKET] }; return; }
    const shown = SHOW_BOX_ITEMS.get(stepId);
    if (shown !== undefined) { event.box = { items: [shown] }; return; }
    if (stepId === COMPLETE_ACTION_ID) {
      event.handled = true;
      if (quest.getStage(player) === STAGE_CASKET && player.getAttribute(HANDED_CASKET_ATTRIBUTE)) {
        endings.add(player);
        quest.complete(player);
        ensureVeos(player);
        event.end = true;
      }
      return;
    }
  }

  /** Remember a turned-away start so Veos offers the scroll again next time. */
  function handleCondition({ player, npcId, stepId }) {
    if (!SARIM_VEOS_NPC_IDS.has(npcId)) return;
    if (NO_SPACE_CONDITION_IDS.has(stepId)) {
      player.setAttribute(AWAITING_SCROLL_ATTRIBUTE, 1);
    }
  }

  // ==========================================================================
  // Dialogue
  // ==========================================================================

  function selectVariant({ npcId, npc, player }) {
    if (!SARIM_VEOS_NPC_IDS.has(npcId)) return null;
    const stage = quest.getStage(player);
    if (stage >= STAGE_COMPLETE) return POST_QUEST_VARIANT;
    if (stage >= STAGE_CASKET) {
      if (player.getAttribute(HANDED_CASKET_ATTRIBUTE) || held(player, ANCIENT_CASKET)) return FINISHING_VARIANT;
      // A lost casket is re-dug at the fourth clue; Veos only replaces scrolls and orbs.
      return CLUE_VARIANT_BY_STAGE.get(STAGE_FOURTH_CLUE);
    }
    if (stage <= 0) {
      // Accepted, but the scroll was never handed over (no space, or the chat was closed).
      if (awaitingScroll(player) || accepted(player)) return RETAKE_SCROLL_VARIANT;
      // The quest starts in Lumbridge. At the docks he only talks of sailing (rsprox
      // 20261012 and 20261024 captures of players who had not started it).
      if (isLumbridgeNpc(npc) === false) return hasVisitedKourend(player) ? POST_QUEST_VARIANT : SARIM_FIRST_VARIANT;
      return hasVisitedKourend(player) ? START_VARIANT_VISITED : START_VARIANT_NOT_VISITED;
    }
    const clueItem = CLUE_ITEM_BY_STAGE.get(stage);
    if (clueItem !== undefined && !held(player, clueItem)) return LOST_ITEM_VARIANT;
    return CLUE_VARIANT_BY_STAGE.get(stage) ?? null;
  }

  function answerCondition({ npcId, npc, player, text }) {
    if (!SARIM_VEOS_NPC_IDS.has(npcId)) return null;
    const value = String(text).toLowerCase();
    if (value.includes("does not have any free inventory space")) {
      return player.getInventory().getFreeSlots() <= 0;
    }
    if (value.includes("has a free inventory space")) {
      return player.getInventory().getFreeSlots() >= 1;
    }
    if (value.includes("talks to veos in lumbridge")) return isLumbridgeNpc(npc);
    if (value.includes("talks to veos in port sarim")) {
      const lumbridge = isLumbridgeNpc(npc);
      return lumbridge === null ? null : !lumbridge;
    }
    if (value.includes("free-to-play world")) return !WorldDefinition.isMembersWorld();
    if (value.includes("members' world")) return WorldDefinition.isMembersWorld();
    // The docks' first talk names the Trailblazer leagues, which this world is not.
    if (value.includes("trailblazer")) return false;
    return null;
  }

  /** Fill the wiki's "[player name]" / "[scroll/orb]" placeholders. */
  function fillTranscriptBlanks(request) {
    if (!request?.player || typeof request.text !== "string") return;
    if (!SARIM_VEOS_NPC_IDS.has(request.npcId)) return;
    const expression = CHATHEAD_ANIMATIONS.get(request.text);
    if (expression !== undefined) request.expression = expression;
    if (request.text === "Sounds good, what should I do?" && quest.getStage(request.player) === 0) {
      request.before = () => acceptQuest(request.player);
    }
    if (request.text.startsWith("Take this scroll.") && quest.getStage(request.player) === 0) request.before = () => giveStartScroll(request.player);
    let text = request.text;
    if (text.includes("[player name]")) {
      text = text.replace(/\[player name\]/gi, String(request.player.getDisplayName()));
    }
    if (text.includes("[scroll/orb]")) {
      text = text.replace(
        /\[scroll\/orb\]/gi,
        lostItemId(request.player) === MYSTERIOUS_ORB ? "orb" : "scroll"
      );
    }
    if (text !== request.text) request.text = text;
  }

  // ==========================================================================
  // Interactions
  // ==========================================================================

  /** The quest claims the click, so it plays the sequence and synth the spade otherwise would. */
  function playDig(player) {
    player.performAnimation(new Animation(DIG_ANIMATION));
    Sounds.sendSound(player, new Sound(DIG_SOUND, 1, 0, 0));
  }

  /** Spade right-click Dig on the four wiki spots. */
  function handleDig(event) {
    if (event.itemId !== SPADE) return false;
    const { player } = event;
    const stage = quest.getStage(player);
    if (stage < STAGE_FIRST_CLUE || quest.isComplete(player)) return false;

    const spot = DIG_SPOTS.get(stage);
    if (spot && onTile(player, spot) && held(player, CLUE_ITEM_BY_STAGE.get(stage))) {
      event.handled = true;
      playDig(player);
      player.getInventory().deleteNumber(CLUE_ITEM_BY_STAGE.get(stage), 1);
      if (stage < STAGE_FOURTH_CLUE) {
        player.getInventory().adds(CLUE_ITEM_BY_STAGE.get(stage + 1), 1);
        quest.setStage(player, stage + 1);
        ensureVeos(player);
        player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ItemStatementDialogue(0, DIG_BOX_ITEMS.get(stage), stage === STAGE_SECOND_CLUE ? "You dig up a Mysterious Orb." : "You dig up a Treasure Scroll.")));
        return true;
      }
      player.getInventory().adds(ANCIENT_CASKET, 1);
      quest.setStage(player, STAGE_CASKET);
      ensureVeos(player);
      startTranscript(api, player, VEOS_NPC_ID, PAGE, LAST_DIG_VARIANT);
      return true;
    }
    // Lost casket: dig the pig pen again.
    if (stage === STAGE_CASKET && onTile(player, CASKET_DIG_SPOT) && !held(player, ANCIENT_CASKET)) {
      event.handled = true;
      playDig(player);
      if (player.getInventory().isFull()) { player.sendMessage("You need more inventory space."); return true; }
      player.getInventory().adds(ANCIENT_CASKET, 1);
      startTranscript(api, player, VEOS_NPC_ID, PAGE, LAST_DIG_VARIANT);
      return true;
    }
    return false;
  }

  function claimDig(event) {
    if (event.itemId === SPADE && /dig/i.test(String(event.option)) && handleDig(event)) event.allow = false;
  }

  function handleReadScroll(event) {
    if (![TREASURE_SCROLL_1, TREASURE_SCROLL_2, TREASURE_SCROLL_3].includes(event.itemId) || !held(event.player, event.itemId)) return false;
    const sender = event.player.getPacketSender();
    if (event.itemId === TREASURE_SCROLL_2) sender.sendInterface(MAP_INTERFACE);
    else {
      sender.sendInterface(CLUE_TEXT_INTERFACE);
      sender.sendString(event.itemId === TREASURE_SCROLL_1 ? FIRST_CLUE_TEXT : `The cipher reveals<br>where to dig next:<br><br>${CIPHER_TEXT}`, (CLUE_TEXT_INTERFACE << 16) | 2);
    }
    return true;
  }

  function closeMap({ player }) {
    player.getPacketSender().sendInterfaceRemoval();
  }

  function feelOrb({ player, itemId }) {
    if (itemId !== MYSTERIOUS_ORB || !held(player, MYSTERIOUS_ORB)) return false;
    const location = player.getLocation(), target = DIG_SPOTS.get(STAGE_THIRD_CLUE);
    const distance = Math.max(Math.abs(location.getX() - target.x), Math.abs(location.getY() - target.y));
    const previous = Number(player.getAttribute(PREVIOUS_DISTANCE_ATTRIBUTE)) || 0;
    const previousCoord = Number(player.getAttribute(PREVIOUS_COORD_ATTRIBUTE)) || -1;
    const coord = location.getZ() << 28 | location.getX() << 14 | location.getY();
    // shortcut: unobserved category boundaries follow the standard orb bands; verify with boundary captures.
    const temperature = distance <= 4 ? "incredibly hot" : distance <= 25 ? "very hot" : distance <= 50 ? "hot" : distance <= 90 ? "warm" : distance <= 150 ? "cold" : distance <= 500 ? "very cold" : "incredibly cold";
    const comparison = previousCoord === -1 ? "" : distance < previous ? ", and warmer than last time" : distance > previous ? ", but colder than last time" : ", and the same temperature as last time";
    player.setAttribute(PREVIOUS_DISTANCE_ATTRIBUTE, distance);
    player.setAttribute(PREVIOUS_COORD_ATTRIBUTE, coord);
    // Live's order: the two vars, the message, the synth, then the helper script.
    player.getPacketSender().sendVarbit(PREVIOUS_DISTANCE_VARBIT, distance).sendConfig(PREVIOUS_COORD_VARP, coord);
    player.sendMessage(`The orb is ${temperature}${comparison}.`);
    Sounds.sendSound(player, new Sound(ORB_SOUNDS.get(temperature), 1, 0, 0));
    player.getPacketSender().sendClientScript(HOT_COLD_SCRIPT, coord, previousCoord, distance, previous);
    return true;
  }

  /** A variant's steps from the one with this id, or from `offset` after it. */
  const fromStep = (id, offset = 0) => (steps) => steps.slice(steps.findIndex((step) => step.id === id) + offset);

  function resumeHandIn(event) {
    const { player, npcId } = event;
    if (!SARIM_VEOS_NPC_IDS.has(npcId) || quest.getStage(player) !== STAGE_CASKET || !player.getAttribute(HANDED_CASKET_ATTRIBUTE)) return;
    event.handled = true;
    startTranscript(api, player, npcId, PAGE, "finishing-up", fromStep(HAND_IN_CASKET_MESSAGE_ID, 1), event.npc);
  }

  /** The casket used on him skips the greeting: straight to the hand-over (20261022T184907 tick 5161). */
  function handleCasketOnVeos(event) {
    const { player, npcId, target, itemId } = event;
    if (itemId !== ANCIENT_CASKET || !SARIM_VEOS_NPC_IDS.has(npcId) || !atPortSarim(target.getLocation())) return;
    if (quest.getStage(player) !== STAGE_CASKET || player.getAttribute(HANDED_CASKET_ATTRIBUTE)) return;
    event.handled = true;
    startTranscript(api, player, npcId, PAGE, "finishing-up", fromStep(HAND_IN_CASKET_MESSAGE_ID), target);
  }

  function handleOpenCasket(event) {
    if (event.itemId !== ANCIENT_CASKET) return false;
    const { player } = event;
    if (quest.getStage(player) < STAGE_CASKET || quest.isComplete(player)) return false;
    startTranscript(api, player, VEOS_NPC_ID, PAGE, CASKET_REFUSAL_VARIANT);
    return true;
  }

  /** The quest lamp (23072) rubs through the shared xpreward interface. */
  function handleLampRub(event) {
    if (event.itemId !== ANTIQUE_LAMP) return false;
    const { player, item } = event;
    if (!held(player, ANTIQUE_LAMP) || player.getAttribute(LAMP_USED_ATTRIBUTE)) return false;
    lampPending.set(player, item);
    api.emitCustomEvent("xpreward:open", {
      player,
      title: "Choose the stat you wish to be advanced!",
      onConfirm: (skill, name) => confirmLamp(player, item, skill, name),
    });
    return true;
  }

  function confirmLamp(player, item, skill, name) {
    if (lampPending.get(player) !== item) return null;
    lampPending.delete(player);
    const inventory = player.getInventory();
    const slot = rewardSlot(player, item, ANTIQUE_LAMP);
    if (slot < 0) return null;
    const manager = player.getSkillManager();
    const before = manager.getExperience(skill);
    manager.addExperience(skill, LAMP_XP, true);
    if (manager.getExperience(skill) === before) return null;
    inventory.deleteAtSlot(slot, 1);
    player.setAttribute(LAMP_USED_ATTRIBUTE, 1);
    player.getPacketSender().sendVarbit(LAMP_REWARD_VARBIT, 1);
    return `<col=0000ff>Your wish has been granted!</col> You have been awarded ${LAMP_XP} ${name ?? skill.getName()} experience!`;
  }

  // ==========================================================================
  // Login / logout / journal / rewards
  // ==========================================================================

  function handleLogin({ player }) {
    ensureVeos(player);
    // A save already under way from before this was kept: go by whether they have visited now.
    // Client of Kourend's login, which sends that varbit, runs before this one.
    if (startedFromYes(player) && Number(player.getAttribute(ALREADY_MET_ATTRIBUTE)) === UNRECORDED) recordAlreadyMet(player);
    sendAlreadyMet(player);
    if (quest.getStage(player) >= STAGE_COMPLETE) {
      // Login bootstrap re-sends the stage as varbit 8063 and clobbers the reward
      // bits in the same varp. Live completed accounts log in with 8065 (coins)
      // set, so restore every captured reward flag here, not only on the hand-in.
      player.getPacketSender().sendVarbit(COIN_REWARD_VARBIT, 1);
      mirrorLampState(player);
      syncClueBoxState(player);
    }
    refreshQuestList(player);
    player.getPacketSender().sendVarbit(PREVIOUS_DISTANCE_VARBIT, Number(player.getAttribute(PREVIOUS_DISTANCE_ATTRIBUTE)) || 0).sendConfig(PREVIOUS_COORD_VARP, Number(player.getAttribute(PREVIOUS_COORD_ATTRIBUTE)) || -1);
  }

  function handleLogout({ player }) {
    endings.delete(player);
    lampPending.delete(player);
  }

  function completedScrollClosed({ player, interfaceId }) {
    if (interfaceId !== 153 || !endings.has(player)) return;
    endings.delete(player);
    startTranscript(api, player, VEOS_NPC_ID, PAGE, "finishing-up", fromStep(COMPLETE_ACTION_ID, 1));
  }

  // The journal as live sends it, line for line. The intro differs for a player who already
  // knew Kourend (cluequest_veos_already_met): rsprox 20261016T092607 against 20260815T221841.
  // Not captured, so worded after their neighbours: the unfinished intro of a player who did
  // not know Kourend, and the line while the third treasure scroll is held.
  const JOURNAL_INTRO = {
    met: {
      open: [
        "<col=000080>I spoke to <col=800000>Veos<col=000080> in the <col=800000>Sheared Ram Pub<col=000080> in <col=800000>Lumbridge<col=000080>. He told",
        "<col=000080>me that he had come to <col=800000>Lumbridge<col=000080> in search of treasure. He",
        "<col=000080>asked me to help him find this treasure. I should talk to him",
        "<col=000080>again to get started.",
      ],
      done: [
        "<str>I spoke to Veos in the Sheared Ram Pub in Lumbridge. He told",
        "<str>me that he had come to Lumbridge in search of treasure. He",
        "<str>asked me to help him find this treasure.",
      ],
    },
    unmet: {
      open: [
        "<col=000080>I spoke to <col=800000>Veos<col=000080> in the <col=800000>Sheared Ram Pub<col=000080> in <col=800000>Lumbridge<col=000080>. He told",
        "<col=000080>me that he was a traveller from a land to the far west known",
        "<col=000080>as <col=800000>Great Kourend<col=000080> and that he had come to <col=800000>Lumbridge<col=000080> in",
        "<col=000080>search of treasure. He asked me to help him find this",
        "<col=000080>treasure. I should talk to him again to get started.",
      ],
      done: [
        "<str>I spoke to Veos in the Sheared Ram Pub in Lumbridge. He told",
        "<str>me that he was a traveller from a land to the far west known",
        "<str>as Great Kourend and that he had come to Lumbridge in",
        "<str>search of treasure. He asked me to help him find this",
        "<str>treasure.",
      ],
    },
  };
  /** One entry per held clue, then the casket, then the casket handed in: while open, and once done. */
  const JOURNAL_STEPS = [
    {
      open: [
        "<col=800000>Veos<col=000080> gave me a <col=800000>Treasure Scroll<col=000080>. I should use it to find the",
        "<col=000080>treasure. If I get stuck, <col=800000>Veos<col=000080> might be able to give me some",
        "<col=000080>extra guidance.",
      ],
      done: [],
    },
    {
      open: [
        "<col=800000>Veos<col=000080> gave me a <col=800000>Treasure Scroll<col=000080> which I used to help me find a",
        "<col=000080>second <col=800000>Treasure Scroll<col=000080>. I should see if the second scroll leads",
        "<col=000080>me to the treasure. If I get stuck, <col=800000>Veos<col=000080> might be able to give",
        "<col=000080>me some extra guidance.",
      ],
      done: [
        "<str>Veos gave me a Treasure Scroll which I used to help me find a",
        "<str>second Treasure Scroll.",
      ],
    },
    {
      open: [
        "<col=000080>Using the second <col=800000>Treasure Scroll<col=000080>, I managed to find a",
        "<col=000080><col=800000>Mysterious Orb<col=000080>. I should see if I can use the orb to find the",
        "<col=000080>treasure. If I get stuck, <col=800000>Veos<col=000080> might be able to give me some",
        "<col=000080>extra guidance.",
      ],
      done: [
        "<str>Using the second Treasure Scroll, I managed to find a",
        "<str>Mysterious Orb.",
      ],
    },
    {
      open: [
        "<col=000080>The <col=800000>Mysterious Orb<col=000080> led me to a third <col=800000>Treasure Scroll<col=000080>. I should see",
        "<col=000080>if the third scroll leads me to the treasure. If I get stuck,",
        "<col=000080><col=800000>Veos<col=000080> might be able to give me some extra guidance.",
      ],
      done: ["<str>The Mysterious Orb led me to a third Treasure Scroll."],
    },
    {
      open: [
        "<col=000080>By using the third <col=800000>Treasure Scroll<col=000080>, I managed to find an",
        "<col=000080><col=800000>Ancient Casket<col=000080>. I should take it to <col=800000>Veos<col=000080> at his ship on the",
        "<col=000080>northernmost dock in <col=800000>Port Sarim<col=000080>.",
      ],
      done: [
        "<str>By using the third Treasure Scroll, I managed to find an",
        "<str>Ancient Casket.",
      ],
    },
    {
      open: [
        "<col=000080>I took the <col=800000>Ancient Casket<col=000080> to <col=800000>Veos<col=000080> at his ship in <col=800000>Port Sarim<col=000080>. I",
        "<col=000080>should speak to him again to get my reward.",
      ],
      done: [
        "<str>I took the Ancient Casket to Veos at his ship in Port Sarim. He",
        "<str>thanked me for my help and rewarded me.",
      ],
    },
  ];
  /** Live's start sentence for the quest overview. */
  const JOURNAL_NOT_STARTED = [
    "I can start this quest by talking to <col=800000>Veos<col=000080> in the <col=800000>Sheared Ram Pub<col=000080> in <col=800000>Lumbridge<col=000080>.",
  ];

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage <= 0 && !accepted(player)) return JOURNAL_NOT_STARTED;
    const intro = JOURNAL_INTRO[Number(player.getAttribute(ALREADY_MET_ATTRIBUTE)) === 1 ? "met" : "unmet"];
    if (stage <= 0) return intro.open;
    if (stage >= STAGE_COMPLETE) {
      return [...intro.done, ...JOURNAL_STEPS.flatMap((step) => step.done), "", "<col=ff0000>QUEST COMPLETE!"];
    }
    // The held clue is stages 1-4; the casket is 5, and one entry on once Veos has taken it.
    const current = stage - 1 + (stage === STAGE_CASKET && player.getAttribute(HANDED_CASKET_ATTRIBUTE) ? 1 : 0);
    return [...intro.done, ...JOURNAL_STEPS.slice(0, current).flatMap((step) => step.done), ...JOURNAL_STEPS[current].open];
  }

  function grantReward(player) {
    // Plain until Veos next sails them.
    player.setAttribute(AMULET_ATTRIBUTE, 0);
    // Live's order: the lamp takes the casket's slot, then the box, then the coins.
    if (!ownsItem(player, ANTIQUE_LAMP)) giveReward(player, ANTIQUE_LAMP, 1);
    settleClueBox(player);
    player.getPacketSender().sendVarbit(COIN_REWARD_VARBIT, 1);
    giveReward(player, COINS, 200);
  }

  api.persistAttribute(AWAITING_SCROLL_ATTRIBUTE, 0);
  api.persistAttribute(ACCEPTED_ATTRIBUTE, 0);
  api.persistAttribute(HANDED_CASKET_ATTRIBUTE, 0);
  api.persistAttribute(PREVIOUS_DISTANCE_ATTRIBUTE, 0);
  api.persistAttribute(PREVIOUS_COORD_ATTRIBUTE, -1);
  api.persistAttribute(LAMP_USED_ATTRIBUTE, 0);
  api.persistAttribute(CLUE_BOX_STATE_ATTRIBUTE, 0);
  api.persistAttribute(AMULET_ATTRIBUTE, UNRECORDED);
  api.persistAttribute(ALREADY_MET_ATTRIBUTE, UNRECORDED);

  quest = registerQuest(api, {
    key: "x_marks_the_spot",
    name: "X Marks the Spot",
    varpId: VARP_X_MARKS,
    varbitId: VARBIT_X_MARKS,
    varpValue: wireStage,
    startedValue: STAGE_FIRST_CLUE,
    completionValue: STAGE_COMPLETE,
    completionJingleId: 154,
    completionJingleLengthMs: 5869,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    questPoints: 1,
    scrollItemId: ANCIENT_CASKET,
    otherRewards: ["An Antique Lamp", "200 Coins", "Ability to receive Clue Scroll", "Boxes", "A Beginner Clue Scroll Box"],
    buildJournal,
    journalAsSent: true,
    onReward: grantReward,
  });
  quest.isStarted = startedFromYes;

  api.onNpcInteraction(resumeHandIn);
  api.onNpcInteraction(handleVeosTalk);
  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:line", fillTranscriptBlanks);
  api.onCustomEvent("interface:closed", completedScrollClosed);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:condition", handleCondition);
  api.onCanUseItem(claimDig);
  api.onItemAction("Treasure scroll", { Read: handleReadScroll });
  api.onItemAction("Mysterious orb", { Feel: feelOrb });
  api.onInterfaceActionButton((MAP_INTERFACE << 16) | 6, closeMap);
  api.onItemAction("Ancient casket", { Open: handleOpenCasket });
  api.onItemAction("Antique lamp", { Rub: handleLampRub });
  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(handleLogout);
  api.onCustomEvent("quest:stage-changed", handleVisibilityStageChanged);
  api.onCustomEvent("kourend:visited", handleKourendVisited);
  api.onCustomEvent("ferries:arrived", handleShipArrived);
  api.onItemOnNpc(handleCasketOnVeos);
};
